# 06 — Deployment Audit

**Scope:** hosting topology, `vercel.json`, the serverless adapter, environment-variable surface, caching, build/runtime configuration, and release safety.
**Note:** the *critical* deployment defect — that the repository root is the public web root — is recorded as **SEC-01/SEC-02/SEC-03** in the security report and is not duplicated here. This report covers everything else about the deployment.

---

## 1. Topology as deployed

| Layer | Reality |
|---|---|
| Host | Vercel, project `fitness-club-tarsadi`, repo `github.com/Rajveersinh016/Fitness-Club-Tarsadi`, branch `main` |
| Static delivery | Repository root is the web root. No `outputDirectory`, no `.vercelignore` |
| API delivery | `api/index.js` (serverless function) → `require('../server/server')` |
| Routing | `vercel.json` rewrites `/api/(.*)` → `/api/index.js`; redirects `/admin` and `/admin/` → `/admin/login.html` |
| Database | Google Sheets API v4 via service account; `NODE_ENV=production` forbids the local JSON fallback |
| Email | Gmail SMTP (default provider) via Nodemailer, pooled, 3 retries |
| SMS | MSG91 route present, gated to `PAUSED` |
| Environment | `.env` local (untracked); Vercel project variables for production, populated by `scripts/sync-vercel-env.js` |

**Verified live:** `GET /api/health` → `200 {"status":"healthy","database":"HEALTHY","provider":"GOOGLE_SHEETS"}`. The rewrite, the function bundle, the Sheets credential and the provider selection all work in production right now.

---

## 2. `vercel.json` review

| Rule | Lines | Assessment |
|---|---|---|
| `redirects` `/admin` → `/admin/login.html` | 3–14 | Correct, but only the bare directory is redirected — `/admin/settings.html` is served directly (SEC-04) |
| `rewrites` `/api/(.*)` → `/api/index.js` | 15–20 | Correct; covers every API path including `/api/health` |
| Global security headers (`nosniff`, `X-Frame-Options: DENY`, `X-XSS-Protection`, `Referrer-Policy`) | 21–42 | **Good** — applied to every path, including HTML. This is the one place where static responses get any hardening |
| `Cache-Control: no-store` for `/admin/*.html` | 43–51 | Correct and important — prevents caching authenticated admin shells |
| `Cache-Control: public, max-age=86400, stale-while-revalidate=604800` for `/(css\|js\|assets\|images)/` | 52–60 | **Problematic** — see DEP-04 |
| Absent: `functions` (maxDuration/memory) | — | See DEP-01 |
| Absent: deny rules for `/server/*`, `/scripts/*`, `/*.md` | — | SEC-01 |
| Absent: `Content-Security-Policy` for documents | — | SEC-16 |
| Absent: `outputDirectory` | — | SEC-01 |

---

## 3. Deployment findings

| ID | Title | Severity | Status |
|---|---|---|---|
| DEP-01 | Deployment is undefined: no build step, no function limits, two conflicting package manifests | High | Confirmed |
| DEP-02 | The only test suite is destructive and credential-bearing, so `npm test` is unusable in production | Medium | Confirmed |
| DEP-03 | No CI, linting or type checking — nothing prevents a broken deploy | Medium | Confirmed |
| DEP-04 | Static assets cached for 24 hours with no content hashing | Medium | Confirmed |
| DEP-05 | Env-sync script deletes then re-adds every variable, and can silently rotate `SESSION_SECRET` | Medium | Confirmed |
| DEP-06 | Preview deployments likely have no database credentials | Low | **Potential Risk** |

---

### DEP-01 — Deployment is undefined: no build step, no function limits, two conflicting package manifests

- **Category:** Build/runtime configuration
- **Severity:** High
- **Status:** Confirmed
- **File / location:** root `package.json`, `server/package.json`, `vercel.json` (no `functions` block), `api/index.js` line 1 (`require('../server/server')`)
- **Evidence:**
  1. **Two manifests, one truth.** Root and `server/package.json` both declare server dependencies, with drift: `axios` `1.21.1` (root) vs `1.20.0` (server); `jsonwebtoken` and `nodemailer` are declared **only** at root; `puppeteer-core` is declared **only** in `server/` and is never needed at runtime. Since `api/index.js` resolves upward to the root `node_modules` on Vercel, the root manifest is what actually ships — while a developer who runs `npm install` inside `server/` gets a different tree that cannot satisfy `server/services/email` or `middleware/auth`.
  2. **No function configuration.** `vercel.json` has no `functions` block, so the API runs on platform defaults (1 GB, ~10 s max duration on the typical plan). A payment request performs `getAll(Members)` → `update(Members)` → `generateUniqueId(Payments)` → `create(Payments)` → optional member re-read, i.e. 4–6 sequential Sheets round trips, each wrapped in a retry helper that can add up to 4 attempts with exponential backoff. `googleapis` 190.x is a heavy import that dominates cold start.
  3. **No build step.** No bundling, no minification, no environment validation, no type check. The deployed artefact is the working tree.
- **Expected:** One authoritative dependency list, explicit function limits sized for multi-call financial flows, and a build step that fails fast on misconfiguration.
- **Actual:** Dependency resolution depends on which directory you installed from; function duration is whatever the platform defaults to; nothing validates the environment before serving traffic.
- **Root cause:** The project was deployed by connecting a repository, not by defining a build.
- **Business impact:** Three distinct operational risks — (a) a dependency upgrade applied to the wrong manifest silently does nothing, (b) a payment can time out mid-sequence and produce exactly the FIN-01 inconsistency, and (c) a cold start during a busy morning makes the console feel broken. The financial one is the most serious: the write-ordering defect is *amplified* by a duration limit that can be reached.
- **Recommended solution:** (1) Collapse to a single runtime dependency list — keep `server/package.json` for local tooling only, or delete it and document `server/` as a subdirectory of one Node project. (2) Add `"functions": { "api/index.js": { "maxDuration": 30, "memory": 1024 } }` to `vercel.json`. (3) Add a `predeploy` script that asserts required env vars exist and that `node --check` passes on every server file.
- **Effort:** 3 hours.
- **Regression risk:** Medium — changing manifests can break the local `server/` workflow; raising `maxDuration` may require a plan capability.
- **Required verification:** `npm ls --depth=0` at root and in `server/` report identical versions for shared packages. A payment request completes within the configured duration under a cold start (instrument it). A deploy with `SESSION_SECRET` deliberately unset fails at the predeploy step rather than in production.

---

### DEP-02 — The only test suite is destructive and credential-bearing

- **Category:** Release safety
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** `server/tests/test-suite.js` (335 lines), `server/package.json` (`test` script)
- **Evidence:** the suite `require`s `../server` (which loads `.env`, i.e. production credentials), binds port **5000**, creates real members, real payments and real inquiries, and deletes them during cleanup. It also hard-codes a production administrator password (SEC-02). There is no guard that refuses to run against a production spreadsheet.
- **Expected:** Tests run against a dedicated test spreadsheet and never touch production data; credentials come from the environment.
- **Actual:** Running `npm test` from a machine with the production `.env` writes rows into the live gym database and leaves partial records behind if it fails midway.
- **Root cause:** Written as a one-off production verification script and subsequently labelled "test".
- **Business impact:** The project has no safe regression net, and the obvious command to get one (`npm test`) is the most dangerous thing a developer can run. Combined with SEC-02, it is also the most likely way the credential leaks again.
- **Recommended solution:** Introduce a `GOOGLE_SHEETS_SPREADSHEET_ID` override for tests pointing at a duplicate spreadsheet, refuse to start when the target equals the production ID, externalise credentials, and add cleanup that runs even on failure.
- **Effort:** 1 day.
- **Regression risk:** Low for production (it gets safer); Medium for the suite itself.
- **Required verification:** `npm test` against the test spreadsheet → all assertions pass, and the production spreadsheet's row counts are unchanged before and after. Pointing the variable at the production ID refuses to start.

---

### DEP-03 — No CI, linting or type checking

- **Category:** Release process
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** repository root (no `.github/`, no ESLint/Prettier/TypeScript config)
- **Evidence:** no workflow files, no linter configuration, no `lint`/`check` script. The only quality gate is manual review and `node --check` if someone remembers to run it.
- **Expected:** Every push is syntax-checked, linted and smoke-tested before it can reach production.
- **Actual:** A syntax error or a `require` of a deleted module is only discovered in production. (The preceding cleanup of `data.routes.js`/`file-db.js`/`seed.js` was verified by hand for exactly this reason.)
- **Root cause:** Solo-project workflow, no CI budget spent.
- **Business impact:** Each deploy is a leap of faith; recovery requires a revert-and-redeploy cycle while the gym is operating. Also makes the larger fixes in this roadmap riskier than they need to be.
- **Recommended solution:** A single GitHub Action: `node --check` on all server files → ESLint with a permissive config (`no-undef`, `no-unused-vars`) → the corrected test suite (DEP-02) as the final step. Vercel's own preview build already exists; require it to be merged only after CI is green.
- **Effort:** 4 hours.
- **Regression risk:** Low.
- **Required verification:** Deliberately push a file with a syntax error to a branch → CI fails and the merge is blocked. Push a clean commit → CI passes.

---

### DEP-04 — Static assets cached for 24 hours with no content hashing

- **Category:** Cache correctness
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** `vercel.json` lines **52–60**
- **Evidence:**
  ```json
  {
    "source": "/(css|js|assets|images)/(.*)",
    "headers": [{ "key": "Cache-Control", "value": "public, max-age=86400, stale-while-revalidate=604800" }]
  }
  ```
  Filenames carry no content hash (`style.css`, `db.js`, `admin.css`), and there is no `?v=` version query anywhere in the HTML.
- **Expected:** Either long-lived caching with hashed filenames, or `must-revalidate` with a validator for stable filenames.
- **Actual:** A returning visitor keeps the previous CSS/JS for up to **24 hours**, and `stale-while-revalidate=604800` permits serving the stale copy for up to **7 days** while refreshing in the background. After a deploy, some users see the old JavaScript against the new API — the classic "it works for me" bug.
- **Root cause:** Aggressive caching applied to unversioned filenames.
- **Business impact:** When a bug fix ships, the operator may keep seeing the bug for a day — and will conclude the fix did not work. With the financial fixes in this roadmap, seeing a stale client while the server changed is not merely cosmetic: it can produce failed writes or inconsistent screens.
- **Recommended solution:** Immediate: drop `max-age` to `300` with `must-revalidate`, or add a version query updated at deploy. Proper: introduce a build step that emits hashed filenames and set `max-age=31536000, immutable` for those.
- **Effort:** 30 minutes (immediate) / 3 hours (hashed filenames).
- **Regression risk:** Low; slightly more revalidation traffic.
- **Required verification:** Deploy a CSS change → a hard reload and a normal reload both show the new styles within 5 minutes. `curl -I` on `/css/style.css` shows the new `Cache-Control`.

---

### DEP-05 — Env-sync script deletes then re-adds every variable

- **Category:** Release operations
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** `scripts/sync-vercel-env.js` lines **113–150** (loop at 132–144, `env rm` then `env add` at 135–136), `SESSION_SECRET` generation at line **83**
- **Evidence:** for each target environment and each variable, the script runs `vercel env rm <key> <env> --yes` and then `vercel env add <key> <env>` with the value on stdin. Failed additions are counted and reported, but the variable has already been removed. `SESSION_SECRET` is `env.SESSION_SECRET || crypto.randomBytes(32).toString('hex')` — if the local `.env` lacks it, a **new random secret** is generated and pushed.
- **Expected:** Environment updates are additive and idempotent; a failure leaves the previous value intact.
- **Actual:** Between the `rm` and the `add` the variable does not exist — any request served in that window (or any deploy triggered from that window) sees a missing credential. A failed `add` permanently deletes it. And a local `.env` without `SESSION_SECRET` silently invalidates every existing session (all cookies become unverifiable).
- **Root cause:** `env rm` was added to avoid the interactive overwrite prompt instead of using a non-interactive overwrite.
- **Business impact:** This is the script the operator will run after changing an email password. A partial failure can take the API down (missing `GOOGLE_PRIVATE_KEY`) or log out every user without explanation, and the failure mode looks like an unrelated outage.
- **Recommended solution:** Use an API/CLI path that overwrites in place (`vercel env rm` + `add` guarded by a read-back verification, or the Vercel REST API `PATCH`). Never generate `SESSION_SECRET` implicitly — fail with instructions instead. Add `--dry-run` that prints the keys (names only) to be changed.
- **Effort:** 2 hours.
- **Regression risk:** Low for the script; it is an operational tool.
- **Required verification:** Dry-run lists keys without changing anything. A failed addition leaves the previous value usable (`/api/health` still healthy). Running the script with `SESSION_SECRET` absent refuses and names the variable.

---

### DEP-06 — Preview deployments likely have no database credentials

- **Category:** Environment parity
- **Severity:** Low
- **Status:** **Potential Risk** — depends on whether preview variables were added out of band, which the repository cannot reveal
- **File / location:** `scripts/sync-vercel-env.js` line **26** (`TARGET_ENVS` defaults to `['production']`)
- **Evidence:** by default the sync script pushes only to the `production` target. `server/services/database/index.js` refuses the local JSON fallback when `NODE_ENV=production`, and Vercel sets `NODE_ENV=production` for **preview** deployments too. Therefore a preview deployment without `GOOGLE_*` variables returns 5xx from every data route.
- **Expected:** Either previews work, or it is documented that only production is a valid target.
- **Actual:** Every pull-request preview (and any branch deploy) is likely a shell that cannot read or write data.
- **Root cause:** Environment scope defaulted to production.
- **Business impact:** Testing a fix before shipping is impossible, which pushes the operator toward testing in production — precisely the behaviour this audit wants to eliminate. It also means the "preview before merge" safety net does not exist in practice.
- **Recommended solution:** Add the Google credentials to the `preview` scope pointing at a **separate copy** of the spreadsheet, so previews are safe by construction. Document the three-environment model (local JSON → preview copy → production).
- **Effort:** 1 hour.
- **Regression risk:** Low, provided the preview copy is genuinely separate.
- **Required verification:** Open a preview URL → `/api/health` reports `HEALTHY`; create a test member on the preview → the production spreadsheet is unchanged.

---

## 4. Environment variable surface

Observed keys in `.env` / `.env.example` / `scripts/sync-vercel-env.js`. **Values are not reproduced.**

| Variable | Purpose | Required? | Notes |
|---|---|---|---|
| `NODE_ENV` | production guard for the DB fallback | Yes on Vercel | Set by the platform |
| `PORT` | local listen port | Local only | |
| `GOOGLE_SHEETS_ENABLED` | force Sheets provider | Yes | Pushed as literal `true` |
| `GOOGLE_SHEETS_SPREADSHEET_ID` | target spreadsheet | Yes | Also published in `ENVIRONMENT_VARIABLES.md` (SEC-03) |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | service account identity | Yes | Also published (SEC-03) |
| `GOOGLE_PRIVATE_KEY` | service account key | Yes | Not in `.env.example` (DM-07); newlines escaped and restored at runtime |
| `GOOGLE_SERVICE_ACCOUNT_KEY_PATH` | local key file path | Local only | File is correctly not deployed (404) |
| `SESSION_SECRET` | JWT signing key | Effectively yes | Absent from `.env.example`; derived if missing (SEC-05) |
| `ALLOWED_ORIGINS` | CORS allow-list | Yes | Pushed as the production origin |
| `EMAIL_PROVIDER` | `GMAIL_SMTP` / `RESEND` | Yes | Default `GMAIL_SMTP` |
| `GMAIL_SMTP_USER` / `_APP_PASSWORD` / `_HOST` / `_PORT` / `_SECURE` | SMTP transport | For Gmail | Password must be an app password |
| `EMAIL_FROM_NAME` / `EMAIL_REPLY_TO` | sender identity | Optional | |
| `RESEND_API_KEY` / `RESEND_FROM_EMAIL` / … | alternate provider | Only for Resend | |
| `MSG91_AUTH_KEY` / `_SENDER_ID` / `_TEMPLATE_ID` | SMS | Paused | Route returns `PAUSED` |
| `COMMUNICATION_TEST_MODE` | `email_only` gate | Set in code default | Documents the paused channel |

**Gaps:** `SESSION_SECRET` and `GOOGLE_PRIVATE_KEY` are required by code but undocumented in `.env.example`; there is no startup validation listing missing variables, so failures surface as generic 500s at request time rather than a clear boot error.

---

## 5. Release checklist as it should exist

The repository contains `DEPLOYMENT_CHECKLIST.md`, `PRE_LAUNCH_CHECKLIST.md`, `FINAL_PRODUCTION_READINESS.md` and `VERCEL_DEPLOYMENT_GUIDE.md`. None of them records the checks actually needed today. A checklist that matches reality:

1. Rotate any credential that has ever appeared in a tracked file.
2. Confirm `/server/*`, `/scripts/*` and `/*.md` are not publicly reachable (SEC-01).
3. Confirm `/api/health` returns `HEALTHY` and `provider: GOOGLE_SHEETS`.
4. Confirm the production spreadsheet ID used by the deploy is the intended one.
5. Confirm `SESSION_SECRET` exists in the Vercel project.
6. Smoke-test one create, one read and one delete on a **copy** of the spreadsheet, not production.
7. Verify an email lands in an owned inbox.
8. Re-run the responsive capture if any CSS changed (`screenshots/responsive-summary.json` is the template).

Steps 1–3 and 5 take under ten minutes in total and cover every Critical finding in this audit.

---

## 6. Summary

| Severity | Count | IDs |
|---|---|---|
| Critical | 0 in this report (1 deployment-critical recorded as SEC-01) | — |
| High | 1 | DEP-01 |
| Medium | 4 | DEP-02, DEP-03, DEP-04, DEP-05 |
| Low | 1 | DEP-06 (Potential Risk) |

The deployment is not "wrong" so much as **undeclared**: it works because the repository layout happens to be servable, the function happens to resolve its dependencies upward, and the environment happens to be populated. Every one of those "happens" is a fragility that a 30-line `vercel.json` and one CI workflow would remove.
