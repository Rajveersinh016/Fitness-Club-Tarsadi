# 01 — Complete Project Audit

**Project:** J3 Fitness Studio — Gym Management System
**Repository root:** `G:\Fitness Club Gym`
**Audit date:** 2026-12-12
**Method:** full working-tree read, static analysis, configuration review, read-only HTTP probes against the live deployment

---

## 1. Method

| Activity | Detail |
|---|---|
| Files read in full | `server/server.js`, `server/middleware/auth.middleware.js`, `server/config/constants.js`, `server/services/database/google-sheets.service.js`, `server/services/database/index.js`, `server/controllers/{auth,member,payment,inquiry,membership,settings}.controller.js`, `server/routes/{auth,email,sms,system,member,payment,inquiry,membership,settings}.routes.js`, `js/{db,data,admin,main,members,plans,reminder-engine,email-client,navigation,sidebar}.js`, `vercel.json`, `api/index.js`, `server/tests/test-suite.js`, `scripts/sync-vercel-env.js`, `admin/settings.html` and the inline scripts of the remaining admin pages |
| Files sampled by targeted search | all 10 admin pages, 6 public pages, 3 stylesheets, 24 root markdown reports |
| Commands executed | file inventory, `git status`, `npm ls` (root and `server`), reference-integrity scan, `node --check`, module load test — all recorded in `09` |
| HTTP probes (read-only GET) | 8 endpoints on `https://fitness-club-tarsadi.vercel.app` |
| Not executed | any POST/PUT/DELETE, the test suite, any script under `scripts/`, any email send |

---

## 2. Repository Inventory

### 2.1 Working tree (excluding `node_modules`)

| Location | Files | Approx. size | Nature |
|---|---|---|---|
| `server/**` | ~39 | ~250 KB | Express backend, 9 route files, 6 controllers, services, tests |
| `js/**` | 10 | ~115 KB | Shared browser modules (GymDB, data helpers, admin shell, reminder engine) |
| `admin/**` | 10 | ~185 KB | Admin console pages with large inline scripts |
| root `*.html` | 6 | ~77 KB | Public marketing site |
| `css/**` | 3 | ~86 KB | `admin.css` 50.6 KB, `style.css` 21.2 KB, `responsive.css` 14.7 KB |
| `assets/images/**` | 3 | 2.31 MB | Three PNGs only (`hero_gym_studio`, `facility_heavy_weights`, `facility_cardio_suite`) |
| `scripts/**` | 14 | ~90 KB | Operational utilities (create-admin, seed, backup, verify, browser tests) |
| root `*.md` | 24 | ~350 KB | Historical project reports |
| `screenshots/**` | 118 PNG | ~5.8 MB | Prior responsive-QA output; gitignored and untracked |
| `.qoder/**` | 128 | — | Tool metadata; staged only, not in `HEAD` (SEC-18) |
| `docs/**` | 1 | 3 KB | `GMAIL_SMTP_SETUP.md`; in `HEAD`, therefore publicly served |
| `audit/**` | 10 | — | Created by this audit |

### 2.2 Git state at audit time

- Branch `main`, last commit `f5f1750` (2026-12-11) — *“fix(deploy): make Vercel production fully functional (auth, data, reports, contact form)”*.
- 128 paths staged (all under `.qoder/`), 5 unstaged, 7 untracked.
- Remote: `github.com/Rajveersinh016/Fitness-Club-Tarsadi`.
- **In `HEAD` and therefore publicly reachable:** 39 `server/**` (including `tests/test-suite.js`), 14 `scripts/**`, `docs/GMAIL_SMTP_SETUP.md`, all 24 root `*.md` documents, `data/test-users.example.json` (placeholder content only).
- **Not in `HEAD`:** `.qoder/**` (staged only), `screenshots/**` (gitignored and untracked), `audit/**` (created by this audit), `node_modules/**`, `.env` (only `.env.example` is tracked), `server/config/google-service-account.json` (confirmed 404 live).
- **No `.vercelignore` exists, and `vercel.json` defines no `outputDirectory`.**

### 2.3 Reference integrity

A full scan of local `src`/`href`/`url()` references against the filesystem found **2 unresolved references, both dynamic** — `${item.image}` template literals inside `gallery.html`. Static references are intact. This means the earlier cleanup (removal of `backup_pre_migration/`, `scratch/`, `docs/`, and the dead `data.routes.js` / `file-db.js` / `seed.js`) did not orphan anything in code.

One documentation-only orphan remains: `admin/settings.html` still links to the removed `docs/GMAIL_SMTP_SETUP.md` (see DM-06).

---

## 3. Runtime Topology

### 3.1 Two servers, one deployment

```
Browser
  │
  ├── GET /                      → Vercel STATIC (repo root as web root)
  │                                 express.static is bypassed entirely
  │                                 /admin/*.html  /server/**  /scripts/**  *.md  all served
  │
  └── GET /api/...               → rewrite → api/index.js → server/server.js (one Express app)
                                    helmet, CORS, cookies, JWT, rate limits,
                                    routers, /api/sync/all, JSON cache, Google Sheets
```

The critical architectural fact: **outbound static responses never execute Express.** Every security control in `server/server.js` — the path blocklist, the `/admin` guard, helmet, CORS, rate limiting — applies only to `/api/*`. The `express.static` call at the end of `server.js` is dead code in production because Vercel answers static requests first.

### 3.2 Middleware order (`server/server.js`)

`dotenv` → `trust proxy` + HTTPS redirect → `helmet` (CSP with `unsafe-inline`, HSTS) → CORS allow-list → `cookie-parser` → `express.json({limit:'2mb'})` → `authenticate` (cookie → `req.user`) → global `apiLimiter` (300/min) → `no-store` headers → 8 routers → `/api/sync/all` (60/min) → favicon → secret-path blocklist → `/admin` guard → `express.static` → 404 → error handler.

The order is sound for `/api/*`. The global limiter placed after `authenticate` means unauthenticated flood traffic is limited before reaching controllers — good.

### 3.3 Data path

`GymDB.init()` → `GET /api/sync/all` → all 8 worksheets in one `batchGetAll` → `_store` in memory → `gymdb:ready` event → page renders from `_store`. Writes go straight to `/api/...` and, on network failure, several repositories fall back to mutating `_store` optimistically (`members.create`, `members.update`, `payments.create`, `inquiries.create`). That optimistic path means the UI can report success for a write that never reached Sheets.

---

## 4. Dependency Analysis

### 4.1 Two `package.json` files

| Package | Root | `server/package.json` | Conflict |
|---|---|---|---|
| `axios` | 1.21.1 | 1.20.0 | **version drift** |
| `jsonwebtoken` | 9.0.3 | *declared? no* | root-only |
| `nodemailer` | 10.6.1 | *not declared* | root-only |
| `googleapis` | 190.0.0 | (present) | |
| `puppeteer-core` | *not declared* | 25.17.0 | server-only, dev tool |
| `nodemon` | — | 3.1.14 | dev only |

`api/index.js` does `require('../server/server')`, so resolution walks up to the **root** `node_modules` on Vercel. The `server/package.json` dependency list is therefore largely decorative in production and actively misleading for local `server/`-scoped installs. Runtime Node is v24.12.0, npm 11.6.2.

### 4.2 Observations

- `express-rate-limit` 8.7.4 and `helmet` 8.3.0 are current and correctly configured.
- `googleapis` 190.x is a very heavy dependency for eight worksheet reads/writes; it dominates cold-start time.
- No lockfile mismatch detected, but `server/package-lock.json` and the root lockfile can drift independently.

---

## 5. Backend Module Review

| Module | Responsibility | Assessment |
|---|---|---|
`server/server.js` | app assembly, CORS, static, error handling | Correct for `/api`; static blocklist is inert on Vercel (SEC-01) |
`middleware/auth.middleware.js` | JWT issue/verify, cookie policy, JTI revocation | Good design (httpOnly, Secure on HTTPS, SameSite=Lax, rolling refresh, 2 h TTL). Two gaps: derived fallback secret (SEC-05), and no session invalidation after deactivate/password change (SEC-06) |
`middleware/rateLimit` (inline in server.js) | 300/min global, 15/5 min login | Sound, but in-memory per instance (SEC-17) |
`controllers/auth.controller.js` | login, me, logout, change-password | bcrypt + timing-safe dummy compare + lockout map. `changePassword` does not revoke issued tokens |
`controllers/member.controller.js` | create/update/delete/renew | Plan resolution by id then fuzzy name; expiry via `setMonth` (FIN-05); UTC dates; mass assignment (SEC-07); `delete` cascades payments |
`controllers/payment.controller.js` | create/update/delete | Three duplicate guards (reference, 30 s window, receipt uniqueness). Write ordering defect (FIN-01). Credit path writes an unmapped field (DB-01) |
`controllers/inquiry.controller.js` | public submit, convert | Validates name/phone/email length and format; no cap on `message`/`plan`; UTC date; conversion is idempotent |
`controllers/membership.controller.js` | plan CRUD | Thin, correct |
`controllers/settings.controller.js` | key/value settings | Stores arbitrary keys; no schema (DB-10 consequence) |
`services/database/google-sheets.service.js` | Sheets adapter | 548 lines. Batch read, retry with backoff, write queue, TTL cache, ID generation. Defects: row blanking (DB-02), ID race (DB-03), lost update (DB-04), `_rowNumber` leak (DB-06), 10 000-row ceiling (DB-02) |
`services/database/index.js` | provider selection | Correctly refuses local fallback in production |
`services/email/*` | Gmail SMTP / Resend adapters | Solid: pooled transporter, config-hash invalidation, 3 retries with backoff, concurrency cap, no credential exposure in `getStatus` |
`services/email/email-templates.js` | 8 templates | `MEMBERSHIP_EXPIRY` and `MEMBERSHIP_EXPIRED` are defined and mapped but never triggered (FT-03) |
`routes/system.routes.js` | health, health/database, backup, restore | Backup exports **all** worksheets including `AdminUsers.passwordHash` (SEC-12). Restore upserts without transaction (DB-07) |
`routes/email.routes.js` | status, test, send, bulk | Client-controlled subject/HTML (SEC-10); no recipient cap on bulk (SEC-11) |
`routes/sms.routes.js` | MSG91 | Correctly gated: returns `200 {status:'PAUSED'}` under `email_only` |
`tests/test-suite.js` | 335-line integration suite | **Not run.** Writes to production Sheets (port 5000, live `.env`) and hard-codes a production password (SEC-02, DEP-02) |

---

## 6. Frontend Module Review

| Module | Responsibility | Assessment |
|---|---|---|
`js/db.js` | `GymDB` façade over REST + `_store` | Correct `credentials:'include'` and `cache:'no-store'`. Optimistic fallbacks mean silent divergence between UI and Sheets on network failure |
`js/data.js` | formatting, stats, CSV | `escapeHtml` exists and is widely used; `getTodayDate`/`getDaysUntilExpiry` use UTC and local-midnight respectively, so they disagree near midnight (FIN-05); `exportCSV` has no formula-injection guard (SEC-13); `getRevenueData` hardcodes pending 0 (FIN-04) |
`js/admin.js` | auth guard, sidebar, bfcache | Guard calls `/api/auth/me`, wipes DOM, redirects. It is the *only* admin access control (SEC-04) |
`js/main.js` | toast, modal, charts, nav | `showToast` writes message text through `innerHTML` (SEC-09) — the amplifier for SEC-08. Chart rendering uses direct SVG innerHTML with numeric-only data |
`js/members.js` | member table, add/edit, row actions | 9 `innerHTML` sites, 17 `escapeHtml` uses — the table escapes correctly; the **toast** at line 401 does not (SEC-08) |
`js/plans.js` | plan cards, pricing calculator | 7 `innerHTML`, 10 `escapeHtml`; card rendering escapes name/features/ids correctly |
`js/reminder-engine.js` | fee reminders, campaigns, dedupe | Filters `Pending` and `Overdue` only — `Partial` excluded (FIN-06). No threshold logic at all (DB-10). `MEMBERSHIP_EXPIRY` mapped but unreachable (FT-03) |
`js/email-client.js` | client for `/api/email/*` | Thin, consistent |
`js/navigation.js`, `js/sidebar.js` | nav state, mobile drawer | No data handling, no risk |

### 6.1 Public pages

All six public pages (`index`, `about`, `facilities`, `gallery`, `membership`, `contact`) are **static**. A project-wide search found no `GymDB.ready`, `GymDB.init`, or `/api/sync` reference in any public page or in `main.js`/`navigation.js`. Membership plans, facilities and statistics on the public site are hard-coded markup, not database reads (FT-01).

`gallery.html` builds its lightbox with unescaped `${item.image}` / `${item.label}` from a static six-item array, but that array points at only **three** distinct files under `assets/images/generated/` (FT-04).

---

## 7. Structural Observations (working as intended)

- JWT cookie is `httpOnly`, `SameSite=Lax`, `Secure` on HTTPS/Vercel, 2 h TTL, refreshed only after 10 minutes of age.
- Password policy is real (10+ chars, mixed case, digit, symbol, blocklist) and login is rate-limited with an account lockout.
- Duplicate payment prevention is genuinely three-layered and returns structured 409s.
- `helmet` CSP, HSTS, `no-store` on API responses, CORS allow-list (no wildcard), and secret-path blocklisting are all present for the API surface.
- The Sheets service retries 429/5xx/408/ECONNRESET with exponential backoff and serialises writes.
- The email adapter never returns the SMTP password to the client and validates sender configuration.
- Deleting a member cascades to that member's payment rows.
- `server/services/database/index.js` refuses to silently degrade to a local JSON file when `NODE_ENV=production`.

These are the reasons the system is usable today; they should be preserved by any fix work.

---

## 8. Documentation Mismatch Register

| ID | Claim | Location | Reality | Severity of mismatch |
|---|---|---|---|---|
| DM-01 | "Public pages call `/api/sync/all` on load" | `README.md` §19.8 | No public page or shared public script references `GymDB` or `/api/sync` | Medium — misleads performance reasoning |
| DM-02 | "Server-side session stores" | `admin/settings.html` security panel | Sessions are stateless JWTs in cookies; the only server state is an in-memory revocation map lost on redeploy | High — operator believes sessions are centrally revocable |
| DM-03 | Database is `data/db.json` | `admin/settings.html` | Production uses Google Sheets; the JSON file is a dev-only fallback | High — operator may believe a local backup exists |
| DM-04 | "Biometric Integration — Connected (Production)" | `admin/settings.html` | No biometric code, route, table or dependency exists anywhere in the repo | High — false operational status |
| DM-05 | Expiry reminders are a working feature | `README.md`, `admin/*`, reminder engine docs | Template and type mapping exist, but no UI control or route ever dispatches `MEMBERSHIP_EXPIRY` | Medium |
| DM-06 | Setup guide at `docs/GMAIL_SMTP_SETUP.md` | `admin/settings.html` | `docs/` was removed in the preceding cleanup; the link is dead | Low |
| DM-07 | `SESSION_SECRET` is a documented requirement | `ENVIRONMENT_VARIABLES.md` | `.env.example` does not list `SESSION_SECRET` or `GOOGLE_PRIVATE_KEY`, yet code and `scripts/sync-vercel-env.js` depend on both | Medium — a fresh environment silently falls back to the derived secret |

Documentation mismatches are **not** counted in the 60-issue severity totals; they are listed separately because they misinform decisions rather than break behaviour.

---

## 9. Areas Not Inspected

| Area | Why |
|---|---|
| Runtime behaviour of Google Sheets API under load | Would require authenticated write traffic — prohibited |
| Email deliverability / SPF-DKIM-DMARC | Would require sending real mail — prohibited |
| Actual payment gateway behaviour | **No payment gateway is integrated**; payments are recorded manually. Nothing to test |
| Real browser interaction across breakpoints | `screenshots/` from a prior QA run were inspected as prior evidence; a fresh capture was not performed in this audit |
| Cross-browser CSS correctness | Out of scope for a code audit without a rendering environment |
| Google Sheets sharing/permission configuration | Not visible from the repository; assumed via service-account auth |
| Vercel project settings (env var values, regions, build command) | Requires dashboard access; `.vercel/repo.json` only reveals the project link |
| Backup/restore round-trip | Restore mutates production — prohibited |
| Legacy `backup_pre_migration/` code | Directory no longer exists (removed in the preceding cleanup) |

---

## 10. Summary

The codebase is coherent, readable and deliberately conservative: one Express app, one browser façade over REST, one spreadsheet as the database. The design decisions are defensible for a single-gym business. The failures found in this audit are not architectural incompetence — they are the predictable consequences of (a) treating a static host as if it applied the same boundaries as the Express app, and (b) modelling money as denormalised fields on a spreadsheet row instead of a transactional ledger. Both are fixable without changing the stack.
