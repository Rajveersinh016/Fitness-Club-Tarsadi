# 02 — Security Audit

**Scope:** authentication, session management, authorization, input handling, output encoding, secret handling, deployment exposure, transport security.
**Evidence basis:** static code reading, `vercel.json`, `.gitignore`/tracking state, and 8 read-only HTTP GET probes against the live deployment.
**Constraint honoured:** no secret value is reproduced in this report. Secrets are identified by file and line only.

---

## Findings index

| ID | Title | Severity | Status |
|---|---|---|---|
| SEC-01 | Static host serves backend source, scripts and tests | Critical | Confirmed |
| SEC-02 | Production admin password committed in a publicly served file | Critical | Confirmed |
| SEC-03 | Environment/credential documentation publicly served | High | Confirmed |
| SEC-04 | Admin console pages served without server-side authentication | High | Confirmed |
| SEC-05 | JWT signing key derived from configuration when `SESSION_SECRET` is absent | Medium | Potential Risk |
| SEC-06 | Sessions survive deactivation and password change | High | Confirmed |
| SEC-07 | Mass assignment on member/payment updates bypasses financial reconciliation | Medium | Confirmed |
| SEC-08 | Stored XSS via unescaped member name in admin tables and toasts | Medium | Confirmed |
| SEC-09 | Toast renderer writes message text as HTML | Medium | Confirmed |
| SEC-10 | `/api/email/send` accepts arbitrary subject, HTML and recipient | Medium | Confirmed |
| SEC-11 | `/api/email/bulk` has no recipient cap or dedicated rate limit | Medium | Confirmed |
| SEC-12 | Database backup exports `AdminUsers` including password hashes | Medium | Confirmed |
| SEC-13 | CSV export is vulnerable to formula injection | Low | Confirmed |
| SEC-14 | `SESSION_SECRET` minimum length is 16 characters | Low | Confirmed |
| SEC-15 | No CSRF token; relies on `SameSite=Lax` only | Low | Potential Risk |
| SEC-16 | CSP permits `unsafe-inline`; 35 inline event handlers | Informational | Confirmed |
| SEC-17 | Login lockout and rate limits are per-instance memory | Low | Confirmed |
| SEC-18 | Tool metadata and QA screenshots are tracked and served | Informational | Confirmed |
| SEC-19 | Raw exception messages returned to API clients | Low | Confirmed |

---

## SEC-01 — Static host serves backend source, scripts and tests

- **Category:** Deployment exposure / information disclosure
- **Severity:** Critical
- **Status:** Confirmed
- **File / location:** `vercel.json` (no `outputDirectory`, no deny rules), repository root, absence of `.vercelignore`
- **Evidence:** read-only GET against the live deployment returned **HTTP 200** with `Content-Length` equal to the on-disk size for `GET /server/server.js` (12.3 KB, 350 lines), `GET /server/tests/test-suite.js` (15.5 KB, 335 lines) and `GET /scripts/create-admin.js`. `GET /ENVIRONMENT_VARIABLES.md` also returned 200. By contrast `GET /data/db.json`, `GET /package.json` and `GET /server/config/google-service-account.json` returned **404**, confirming the boundary is "whatever is tracked in git", not "whatever Express allows".
- **Expected:** Only the public marketing site and `/admin/*.html` are reachable as static assets. Backend code, test suites, operational scripts and internal documentation are not downloadable.
- **Actual:** The whole repository root is the web root. Every tracked file is a public asset.
- **Root cause:** Vercel answers static requests before any function runs. Therefore `express.static`, the secret-path blocklist and the `/admin` guard inside `server/server.js` are never executed for static paths. The project was designed for a single Node process (`node server/server.js`) but deployed as static + serverless, and the hosting layer was never re-constrained.
- **Business impact:** Attackers obtain the full API surface, route list, validation logic, error shapes, ID formats and the deployment runbook without authenticating. This converts every other finding in this report from "theoretical" to "documented in the attacker's notes", and it is the delivery mechanism for SEC-02.
- **Recommended solution:** Introduce an explicit public root instead of the repository root — move the six marketing pages, `css/`, `js/`, `assets/`, `admin/` into `public/` and set `"outputDirectory": "public"` in `vercel.json`. Do **not** simply add `server/` to `.vercelignore`: the serverless function at `api/index.js` requires `../server/server`, and excluding it breaks the API. As an interim mitigation, add `headers`/`routes` rules that deny `/server/*`, `/scripts/*`, `/data/*`, `/*.md` before the static handler.
- **Effort:** 1–2 hours (configuration) + 30 minutes verification; the `public/` restructure is ~half a day because all relative paths in 16 HTML files must be re-checked.
- **Regression risk:** Medium — path changes can break asset loading on both the public site and admin console. Verify every page after the move.
- **Required verification:** For each blocked path (`/server/server.js`, `/server/tests/test-suite.js`, `/scripts/create-admin.js`, `/ENVIRONMENT_VARIABLES.md`, `/README.md`) expect 404/403 on the production URL; for each page in the site map expect 200 and correct CSS/JS/image loading; confirm `/api/health` still returns `HEALTHY`.

---

## SEC-02 — Production admin password committed in a publicly served file

- **Category:** Credential exposure
- **Severity:** Critical
- **Status:** Confirmed
- **File / location:** `server/tests/test-suite.js`, lines **141** and **151** (two occurrences, a login assertion and a re-login assertion). Delivered publicly via SEC-01 (`GET /server/tests/test-suite.js` → 200).
- **Evidence:** the file contains a literal administrator username and a literal plaintext password used to assert "valid admin login succeeds"; the file is downloadable without authentication. The password value is deliberately not reproduced here.
- **Expected:** Test credentials come from environment variables (e.g. `TEST_ADMIN_USER`, `TEST_ADMIN_PASSWORD`) or a git-ignored fixture, and are never committed.
- **Actual:** A working production credential for the live deployment exists in plaintext in the repository and on the public internet.
- **Root cause:** The integration suite was written to run against the real production deployment for convenience, so the real credential was embedded rather than configured.
- **Business impact:** Complete loss of confidentiality, integrity and availability: full admin access to member PII (name, phone, email, address, blood group, emergency contact), financial records, backup export (which includes password hashes — SEC-12) and data restore. This is the single highest-impact item in the audit.
- **Recommended solution:** (1) **Rotate the administrator password now** via `scripts/reset-admin-password.js`. (2) Replace both literals with `process.env.TEST_ADMIN_PASSWORD` and skip the suite when unset. (3) Purge the value from git history only after rotation (rotation is what removes the exposure; history rewriting is secondary). (4) Close SEC-01.
- **Effort:** 15 minutes to rotate; 30 minutes to remove the literals; 1 hour for history purge and force-push coordination.
- **Regression risk:** Low for the code change; **zero tolerance** for skipping rotation.
- **Required verification:** Log in with the old password → must fail. Log in with the new password → must succeed. Confirm `GET /server/tests/test-suite.js` no longer returns 200. Confirm no occurrence of the literal remains in the working tree (`grep`), then in history.

---

## SEC-03 — Environment/credential documentation publicly served

- **Category:** Information disclosure
- **Severity:** High
- **Status:** Confirmed
- **File / location:** `ENVIRONMENT_VARIABLES.md` (repository root, tracked), also `VERCEL_DEPLOYMENT_GUIDE.md`
- **Evidence:** `GET /ENVIRONMENT_VARIABLES.md` → **200**. The document lists the real Google Sheets spreadsheet ID and the real service-account email address, and contains an illustrative `SESSION_SECRET` string. `VERCEL_DEPLOYMENT_GUIDE.md` contains an administrator username and, in its verification steps, a plaintext password (not reproduced).
- **Expected:** Deployment and credential documentation lives outside the published web root, or is redacted.
- **Actual:** Internal infrastructure identifiers and an example signing key are public.
- **Root cause:** Same as SEC-01 — repository root is the web root; markdown docs were never excluded.
- **Business impact:** Lowers the effort required to attack the Sheets integration (the spreadsheet ID and service-account email are two of the three inputs to the derived JWT key in SEC-05) and hands the attacker a login credential.
- **Recommended solution:** Remove both files from the published set (they are developer documentation, not site content) and redact identifiers in the repository copies. Rotate the administrator password referenced in the deployment guide (overlaps SEC-02).
- **Effort:** 15 minutes plus redeploy.
- **Regression risk:** Low.
- **Required verification:** `GET /ENVIRONMENT_VARIABLES.md` and `GET /VERCEL_DEPLOYMENT_GUIDE.md` return 404/403 on production; repository copies contain no real IDs, emails or passwords.

---

## SEC-04 — Admin console pages served without server-side authentication

- **Category:** Broken authentication boundary
- **Severity:** High
- **Status:** Confirmed
- **File / location:** `admin/*.html` (10 files), `js/admin.js` (`checkAuthSession`), `vercel.json` (`no-store` header for `/admin/*.html` only)
- **Evidence:** `GET /admin/settings.html` returned **200** with full page content to an unauthenticated client. The rendered text includes the database provider name, sheet names, endpoint paths, "server-side session stores", "data/db.json" and an "AI Security Firewall" claim. All ten admin pages begin with an `#auth-shield` overlay that `js/admin.js` removes only after `GET /api/auth/me` succeeds; on failure it wipes the DOM and calls `window.location.replace('login.html')`.
- **Expected:** Unauthenticated requests for admin pages are redirected to the login page before any admin markup is transmitted.
- **Actual:** Admin markup, field names, element IDs, inline script logic and security copy are transmitted to anyone. The control that stops a human from using the page is JavaScript that runs *after* download. It does not stop a script, a crawler, or a `view-source`.
- **Root cause:** The `/admin` guard exists only inside Express (`server.js`), and SEC-01 means Express never handles static paths. Authentication was implemented as a UI affordance rather than an access control.
- **Business impact:** Reconnaissance is free: an attacker learns every endpoint, field and workflow without an account. Data confidentiality is preserved only because the API is separately authenticated — meaning the blast radius today is information, not records. That margin disappears the moment any page embeds data server-side.
- **Recommended solution:** Two acceptable options. **(a) Preferred:** route admin pages through a Vercel function that verifies the `gym_session` cookie and returns 302 to `login.html` when absent, serving page bodies only on success. **(b) Pragmatic:** accept public markup but remove all sensitive copy (provider names, file paths, security claims) and ensure no admin page ever contains server-rendered data; treat the pages as public templates. Do not describe option (b) to the operator as authentication.
- **Effort:** Option (a): 4–6 hours (one function + `vercel.json` rewrites for `/admin/*`). Option (b): 1 hour.
- **Regression risk:** Option (a) is Medium — a cookie-auth function in front of static pages must preserve deep links and must not block the login page itself; exclude `login.html` explicitly.
- **Required verification:** Unauthenticated `GET /admin/members.html` → redirect to `login.html` (option a) with no member markup in the body; authenticated request → 200; direct deep link works after login; `login.html` remains reachable while logged out.

---

## SEC-05 — JWT signing key derived from configuration when `SESSION_SECRET` is absent

- **Category:** Cryptographic weakness / configuration
- **Severity:** Medium
- **Status:** **Potential Risk** (condition-dependent; not exploitable in the current production configuration as far as could be observed)
- **File / location:** `server/middleware/auth.middleware.js` lines **23–37**
- **Evidence:** `getJwtSecret()` returns `process.env.SESSION_SECRET` only when it is at least 16 characters; otherwise it SHA-256 hashes the concatenation of `GOOGLE_PRIVATE_KEY`, `GOOGLE_SHEETS_SPREADSHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL` and the literal string `j3-fitness-studio-jwt-key-v2`, and logs a warning. `scripts/sync-vercel-env.js` line 83 always pushes a `SESSION_SECRET` (env value or 32 random bytes), which suggests production has an explicit secret.
- **Expected:** A signing key is always supplied explicitly, or the app refuses to start.
- **Actual:** A deterministic key is derived silently. Two of its four inputs (spreadsheet ID, service-account email) are published in `ENVIRONMENT_VARIABLES.md` (SEC-03). The one non-public input is `GOOGLE_PRIVATE_KEY` — which must be present for the database to work at all, so in practice the derived key remains unguessable.
- **Root cause:** Convenience fallback that trades a hard, loud failure for a silent one.
- **Business impact:** If `GOOGLE_PRIVATE_KEY` were ever unset together with `SESSION_SECRET`, the signing key becomes computable from public information and any attacker could mint a `SUPER_ADMIN` token. Because the Sheets layer refuses to start without the private key in production, this is a defence-in-depth issue rather than a live compromise.
- **Recommended solution:** Make `SESSION_SECRET` mandatory: throw at startup in production when it is missing or shorter than 32 characters, and delete the derivation branch. Add `SESSION_SECRET` to `.env.example` (also DM-07).
- **Effort:** 20 minutes.
- **Regression risk:** Low locally; Medium on Vercel if the variable is unexpectedly absent — deployment would fail loudly, which is the intent. Verify the variable exists in the Vercel project **before** shipping.
- **Required verification:** Start the app with `SESSION_SECRET` removed in `NODE_ENV=production` → must refuse to boot. Start with a 40-character secret → boots, and tokens verify. Confirm the Vercel project contains a `SESSION_SECRET` entry before deploying.

---

## SEC-06 — Sessions survive deactivation and password change

- **Category:** Session management
- **Severity:** High
- **Status:** Confirmed
- **File / location:** `server/middleware/auth.middleware.js` (`getSession`, `destroySession`), `server/controllers/auth.controller.js` (`login` checks `status`; `changePassword` updates the hash only)
- **Evidence:** `getSession()` verifies the JWT signature and checks the in-memory `REVOKED_TOKENS` map, then returns the decoded claims. It performs **no** database lookup, so `AdminUsers.status` is never consulted after login. `changePassword` writes a new bcrypt hash and returns success without revoking issued JTIs. `status: 'Inactive'` is checked only inside `login`.
- **Expected:** Deactivating an account or changing its password invalidates existing sessions within seconds.
- **Actual:** A token issued before deactivation or password change remains fully valid for the remainder of its 2-hour lifetime, including a rolling refresh that extends it while in use.
- **Root cause:** Stateless sessions plus a revocation mechanism that is only wired to explicit logout.
- **Business impact:** Offboarding a staff member does not revoke their access. If a password is compromised and changed as a remediation, the attacker's existing session is unaffected — a classic and often-fatal incident-response gap.
- **Recommended solution:** Add a `tokenVersion` (or `passwordChangedAt`) column to `AdminUsers`, embed it in the JWT payload, and reject tokens whose version/issue time predates the stored value. Reuse the existing `REVOKED_TOKENS` pattern by revoking all JTIs for a user on password change and on deactivation. Because the revocation map is per-instance (SEC-17), the version check in the database is the durable fix.
- **Effort:** 3–4 hours including the Sheets column addition and migration of existing rows.
- **Regression risk:** Medium — a bug here logs everybody out, including the operator. Ship with a clear "all users must sign in again" note.
- **Required verification:** Log in twice (two clients). Change the password in client A → client B's next API call returns 401. Set `status=Inactive` → the deactivated user's next call returns 401 while another admin remains unaffected.

---

## SEC-07 — Mass assignment on member/payment updates bypasses financial reconciliation

- **Category:** Authorization / business-logic bypass
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** `server/controllers/member.controller.js` line **231** (`const updates = { ...req.body }`, only `id`/`memberId` deleted); `server/controllers/payment.controller.js` line **242** (`const updates = { ...req.body }`, only `id` deleted); also `inquiry.controller.js:107`, `membership.controller.js:59`
- **Evidence:** `member.update` spreads the entire request body into the record. The reconciliation block that recomputes `pendingAmount`/`feeStatus` runs **only when `feeAmount` is present in the payload** (line 236). Therefore `PUT /api/members/:id` with `{ "paidAmount": 0 }` or `{ "feeStatus": "Paid" }` writes the value directly with no recalculation and no receipt row. `payment.update` additionally permits changing `memberId`, which reassigns a receipt to a different member while the reconciliation block continues to operate on the *original* member (`existing.memberId`).
- **Expected:** Financial columns (`paidAmount`, `pendingAmount`, `feeStatus`, `advanceCredit`) and identity columns (`id`, `memberId`) are writable only by the payment/renewal workflow, never by a generic patch.
- **Actual:** Any authenticated user with write access can set any financial field to any value, and can move a receipt between members.
- **Root cause:** No field allow-list on update; the reconciliation is conditional on a field rather than being the only path to those columns.
- **Business impact:** A staff or manager account can silently mark dues as paid, zero out balances, or reassign revenue without leaving a payment trail. Financial statements become non-auditable. (Distinct from FIN-01, which is a failure-consistency defect, not an authorization one.)
- **Recommended solution:** Define per-controller allow-lists. Member: profile fields + `planId`/`membership`/`expiryDate`/`status` + `notes`. Financial fields only via `/api/payments` and `/api/members/:id/renew`. Payment: allow `amount`/`method`/`reference`/`plan`/`notes`/`status` only, never `memberId`, and always run reconciliation when `amount` changes. Reject unknown keys with 400.
- **Effort:** 2–3 hours plus tests.
- **Regression risk:** Medium — the admin edit form currently posts the full member object, so a strict allow-list can break saving until the form is trimmed. Coordinate the frontend change.
- **Required verification:** `PUT /api/members/:id {"paidAmount":0}` → 400 (or field ignored) and the stored value unchanged. Editing a member's name/phone/plan still saves. `PUT /api/payments/:id {"memberId":"GYM-0002"}` → rejected. Changing a payment's amount still reconciles the correct member.

---

## SEC-08 — Stored XSS via unescaped member name

- **Category:** Output encoding
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** `admin/reports.html` line **299** (`${m.name}`, `${m.id}` inside `innerHTML`), `admin/members.html` line **382** (`<option value="${m.id}">${m.name} …`), `js/members.js` line **401** (`showToast(\`${data.member.name} registered successfully…\`)`)
- **Evidence:** these three sites interpolate member-controlled strings into HTML without `escapeHtml`, while sibling code in the same files does escape (e.g. `js/members.js` lines 281–292 use `escapeHtml` throughout its table, and `admin/payments.html` lines 199–211 escape every field). The inconsistency is the proof that these three are omissions, not a design decision.
- **Expected:** All member-originated strings are HTML-escaped before insertion.
- **Actual:** A member saved with a name containing markup is rendered as markup in the expiring-memberships report, in the member filter `<select>`, and in the success toast shown at registration.
- **Root cause:** Manual string concatenation into `innerHTML` with no shared rendering helper.
- **Business impact:** An attacker who can create a member record — via the public inquiry form plus staff conversion, or via any staff account — can execute script in an administrator's browser session and perform actions with the admin's cookies (export backup, change password, read all members). The HTTP-only cookie prevents token theft but does not prevent action-on-behalf.
- **Recommended solution:** Escape at all three sites. Longer term, standardise on `textContent` + `document.createElement`, or a single `html` tagged template that escapes by default. Remove `escapeHtml` from `onclick` attributes (`plans.js` lines 156/159, `payments.html` line 214) because HTML-escaping inside a JS string literal in an attribute is not a correct escape for that context — use `dataset` + `addEventListener`.
- **Effort:** 1–2 hours for the three defects; 1 day for the systematic refactor.
- **Regression risk:** Low for the escape fixes; Medium for the `onclick` refactor (touches 35 handlers).
- **Required verification:** Save a member named `<img src=x onerror=alert(1)>X`. Open Reports → expiring list: the literal text is displayed, no alert fires. Open Members → filter dropdown: literal text. Register a member with the same name: toast shows literal text, no alert.

---

## SEC-09 — Toast renderer writes message text as HTML

- **Category:** Output encoding (amplifier)
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** `js/main.js` lines **51–58** (`toast.innerHTML = ... ${toastTitle} ... ${message} ...`)
- **Evidence:** `showToast()` is called throughout the admin console with interpolated data (e.g. `members.js:401`, `plans.js:271/358/387`, `inquiries.html:292` which passes `err.message`).
- **Expected:** A notification component renders plain text.
- **Actual:** Every toast payload is parsed as HTML, so any caller that passes unescaped data creates an injection point — today three call sites do (SEC-08).
- **Root cause:** Single global helper that opted for `innerHTML` to embed icons.
- **Business impact:** One unsafe shared primitive means each new `showToast` call is a latent XSS. It also converts server error text into markup.
- **Recommended solution:** Build the toast with `document.createElement`, set `textContent` for title and message, and keep icons as a separate static element.
- **Effort:** 30 minutes.
- **Regression risk:** Low — visuals unchanged; verify the icon glyph still renders for all four toast types.
- **Required verification:** Call `showToast('<b>x</b>')` from the console → renders the literal characters `<b>x</b>` and no bold text appears.

---

## SEC-10 — `/api/email/send` accepts arbitrary subject, HTML and recipient

- **Category:** Abuse of authenticated service / phishing
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** `server/routes/email.routes.js` (`POST /send`), `js/email-client.js` line 79
- **Evidence:** the endpoint forwards client-supplied `to`, `subject`, `html` and `text` to the configured SMTP provider. The only throttle is the global 300 requests/minute limiter; there is no recipient allow-list, no per-user quota and no template enforcement.
- **Expected:** Transactional email endpoints accept a template name plus data, and the server owns the sender identity and body.
- **Actual:** Any authenticated user can send arbitrary HTML from the gym's own verified Gmail address to any address on the internet.
- **Root cause:** The client composes the final message; the server is a pass-through.
- **Business impact:** Reputational and deliverability damage (the gym's domain/mailbox gets flagged as a spam source), and plausible phishing that appears to originate from the studio's own address — which is the worst possible sender for the gym's own customers. Gmail's ~500/day cap can also be exhausted, silently breaking receipts.
- **Recommended solution:** Restrict `/send` to `template` + `data` (server renders), or permit raw HTML only for `CUSTOM` with `to` restricted to a member on record. Add a per-actor limit (e.g. 60/hour) and cap `to` at one address for `/send`.
- **Effort:** 3–4 hours.
- **Regression risk:** Medium — the member-profile "custom message" feature and the receipts page both rely on the current contract; update both callers in the same change.
- **Required verification:** `/api/email/send` with `to: external@example.com` and a hand-written HTML body → rejected. Sending a receipt from the payments flow → still delivered. Sending a custom message from a member profile → still delivered. 61st request within an hour → 429.

---

## SEC-11 — `/api/email/bulk` has no recipient cap or dedicated rate limit

- **Category:** Resource exhaustion
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** `server/routes/email.routes.js` (`POST /bulk`), `js/reminder-engine.js` (`sendBulkToSelected`)
- **Evidence:** the handler iterates the submitted recipient list, deduplicates on `memberId+type+targetDate+channel`, writes `Messages` and `Reminders` rows for each recipient, and returns results. No cap on array length, no per-route limiter, no confirmation step. The Gmail adapter documents a 500/day personal / 2 000/day Workspace ceiling.
- **Expected:** Bulk dispatch is bounded and rate-limited, with a preview count before dispatch.
- **Actual:** A single request can attempt the entire member list, and repeated requests can exceed the provider's daily quota — at which point receipt emails also start failing.
- **Root cause:** No server-side guard; the UI's checkbox selection is treated as the only limit.
- **Business impact:** One mis-click or a retry loop can silently disable transaction email for the rest of the day. Recovery requires waiting for Gmail's quota window, during which members stop receiving receipts.
- **Recommended solution:** Cap the array (e.g. 100 per request), add a dedicated limiter (e.g. 6 bulk requests/hour), track a daily counter, and return a dry-run count when `preview: true` is passed.
- **Effort:** 2 hours.
- **Regression risk:** Low.
- **Required verification:** 101 recipients → 400 with a clear message. Preview returns counts without sending. Sending 100 succeeds and logs `Messages` rows with a campaign ID.

---

## SEC-12 — Database backup exports `AdminUsers` including password hashes

- **Category:** Sensitive data export
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** `server/routes/system.routes.js` lines **69–92**, specifically the loop at line **74** over `Object.values(WORKSHEETS)`
- **Evidence:** `GET /api/backup` is restricted to `SUPER_ADMIN` with a 10-per-15-minute limiter, then serialises every worksheet. `WORKSHEETS` includes `ADMIN_USERS`, whose schema (`constants.js` line 47) contains `passwordHash`.
- **Expected:** Credential material is excluded from operational exports, or the export is encrypted.
- **Actual:** The downloaded JSON contains bcrypt hashes for every administrator, next to the full member database.
- **Root cause:** "Back up everything" implemented literally, with no field classification.
- **Business impact:** A backup file emailed to an accountant, left in a Downloads folder, or intercepted becomes an offline cracking target; bcrypt slows but does not prevent recovery of weak passwords. Combined with SEC-02 (a known plaintext password) it also confirms which hash belongs to whom.
- **Recommended solution:** Exclude `ADMIN_USERS` from `/backup` (administrators are re-created with `scripts/create-admin.js`), or project only `id, username, role, fullName, email, status`. Warn in the UI that the file contains personal data.
- **Effort:** 30 minutes.
- **Regression risk:** Low, unless the operator relies on backup/restore to move administrators between environments — in which case document the alternative.
- **Required verification:** Download a backup as Super Admin → the JSON contains no `passwordHash` key and no `AdminUsers` array. Restore still works for the remaining sheets.

---

## SEC-13 — CSV export is vulnerable to formula injection

- **Category:** Data export / client-side injection
- **Severity:** Low
- **Status:** Confirmed
- **File / location:** `js/data.js` lines **263–267**
- **Evidence:** `exportCSV` quoted-escapes only double quotes: `` `"${String(cell || '').replace(/"/g, '""')}"` ``. Cells beginning with `=`, `+`, `-` or `@` are written verbatim.
- **Expected:** Cells whose first character is a formula trigger are prefixed (typically with `'`) or the value is quoted with a tab prefix.
- **Actual:** A member named `=HYPERLINK("http://evil","click")` produces a live formula in Excel/LibreOffice.
- **Root cause:** RFC-4180 compliance was implemented without spreadsheet-formula defence.
- **Business impact:** Low-to-medium: CSV exports are opened by the owner/accountant on desktop Excel. A crafted member name could exfiltrate other cells or trigger a prompt-based attack in older Excel versions.
- **Recommended solution:** Prefix `= + - @` (and tab/CR) with `'` before quoting; or emit `.xlsx` with string-typed cells.
- **Effort:** 20 minutes.
- **Regression risk:** Low — legitimate leading-`-` numbers (e.g. negative amounts) must be preserved; test with a negative value.
- **Required verification:** Export a member named `=1+1` → the CSV cell contains `'=1+1`; opening it shows text, not `2`. A negative amount cell `-500` still displays as `-500`.

---

## SEC-14 — `SESSION_SECRET` minimum length is 16 characters

- **Category:** Configuration validation
- **Severity:** Low
- **Status:** Confirmed
- **File / location:** `server/middleware/auth.middleware.js` line **24**
- **Evidence:** the guard is `process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16`.
- **Expected:** 32+ characters (or 256 bits of entropy) for an HS256 key.
- **Actual:** A 16-character human-chosen string is accepted silently.
- **Root cause:** Threshold chosen for convenience.
- **Business impact:** A weak operator-chosen secret is offline-brute-forceable from a single captured token.
- **Recommended solution:** Merged into the SEC-05 fix — require 32+ characters and fail fast.
- **Effort:** Included in SEC-05.
- **Regression risk:** Low.
- **Required verification:** 16-character secret in production → startup error naming `SESSION_SECRET`.

---

## SEC-15 — No CSRF token; relies on `SameSite=Lax` only

- **Category:** Cross-site request forgery
- **Severity:** Low
- **Status:** **Potential Risk**
- **File / location:** `server/middleware/auth.middleware.js` (`getCookieOptions`: `httpOnly: true`, `sameSite: 'lax'`, `secure` on HTTPS), `server/server.js` (CORS allow-list)
- **Evidence:** no CSRF token is issued or verified anywhere. `authenticate` also accepts `Authorization: Bearer <token>`, which sidesteps cookie policy entirely for API clients.
- **Expected:** Either a CSRF token on state-changing routes, or an explicit, documented decision that `SameSite=Lax` + JSON-only bodies + CORS allow-list is sufficient.
- **Actual:** Protection rests on `SameSite=Lax`, which blocks cross-site `POST` cookie attachment in current browsers — so the residual risk is limited to same-site subdomain compromise, legacy browsers, and any future top-level-navigation GET that mutates state (none found today).
- **Root cause:** Deliberate simplification with no recorded rationale.
- **Business impact:** Low while the deployment remains a single origin with no subdomains. It becomes real if the gym ever adds a marketing subdomain, a third-party widget, or a GET-based mutation.
- **Recommended solution:** Document the decision. If the system later gains subdomains, add a double-submit CSRF token (`__Host-csrf` cookie + `X-CSRF-Token` header) for non-GET API calls.
- **Effort:** 10 minutes to document; 2 hours to implement.
- **Regression risk:** Low.
- **Required verification:** A cross-origin form POST to `/api/members` from a different origin is rejected with 403 and does not create a member.

---

## SEC-16 — CSP permits `unsafe-inline`; 35 inline event handlers

- **Category:** Defence in depth
- **Severity:** Informational
- **Status:** Confirmed
- **File / location:** `server/server.js` (helmet CSP, API scope only), `vercel.json` lines **21–42** (global headers), `admin/*.html` and root pages (`onclick=` attributes — 35 occurrences project-wide)
- **Evidence:** the helmet CSP includes `'unsafe-inline'` for scripts and styles, which the current architecture requires (inline `<script>` blocks and `onclick` attributes). That CSP is emitted on **API responses only**. For static HTML, `vercel.json` already sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `X-XSS-Protection` and `Referrer-Policy: strict-origin-when-cross-origin` on `/(.*)` — but **no `Content-Security-Policy`**.
- **Expected:** Every document response carries a policy that at least restricts framing and script origins.
- **Actual:** HTML documents have framing and MIME protection but no script policy; the CSP that exists never reaches a document response.
- **Root cause:** The CSP was configured inside Express, which (per SEC-01) does not handle static responses.
- **Business impact:** None today beyond removing a mitigation layer for SEC-08/SEC-09. Recorded so that future fix work does not assume a CSP is protecting the HTML.
- **Recommended solution:** Add a `Content-Security-Policy` entry to `vercel.json` for `/(.*)\.html` and `/(.*)/`. If nonces are not yet possible, ship a permissive-but-useful policy now (`default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'`) and tighten it after the inline handlers are replaced (FT-06).
- **Effort:** 1 hour for the headers-only step.
- **Regression risk:** Low for headers-only — a policy that omits `fonts.googleapis.com`/`fonts.gstatic.com` will silently break typography, so allow them explicitly until the fonts are self-hosted (PERF-05).
- **Required verification:** `GET /index.html` response headers contain `Content-Security-Policy` and `frame-ancestors`; the site renders with correct fonts; DevTools console shows no CSP violations on any of the 16 pages.

---

## SEC-17 — Login lockout and rate limits are per-instance memory

- **Category:** Brute-force resistance
- **Severity:** Low
- **Status:** Confirmed
- **File / location:** `server/controllers/auth.controller.js` (in-memory lockout map), `server/server.js` (`apiLimiter`, login limiter)
- **Evidence:** counters live in module scope. On Vercel each cold start resets them, and concurrent instances do not share them.
- **Expected:** Attempt counters persist across instances (shared store) or the lockout is enforced per-account in the database.
- **Actual:** An attacker who keeps requests spread across instances effectively gets more attempts than the configured 5-per-15-minutes.
- **Root cause:** Stateless serverless hosting with in-process state.
- **Business impact:** Low-to-medium: password guessing is slower than a naive reading of the configuration suggests. Bcrypt cost and the complexity policy remain the real defences.
- **Recommended solution:** Record `failedAttempts` and `lockedUntil` on the `AdminUsers` row; keep the in-memory fast path. Add a Vercel KV/Upstash rate-limit store if available.
- **Effort:** 2–3 hours.
- **Regression risk:** Medium — a bug can lock out the legitimate operator; include a reset path via `scripts/reset-admin-password.js`.
- **Required verification:** Six failed logins in a row (possibly across two instances) → the account reports a lockout with a countdown; a successful login before the threshold clears the counter.

---

## SEC-18 — 128 tool-metadata files are staged for the next commit

- **Category:** Repository hygiene / pending disclosure
- **Severity:** Informational
- **Status:** Confirmed
- **File / location:** `.qoder/**` — 128 files currently **staged** (`git status` shows them as `A`), absent from `HEAD` (`git cat-file -e HEAD:.qoder/repowiki/en/_index.yaml` fails)
- **Evidence:** the staging area contains 128 `.qoder` paths (repo-wiki content describing the architecture, endpoints and middleware by name). They are **not** in commit `f5f1750`, therefore **not** currently deployed. `.gitignore` has no `.qoder` entry, so the next `git commit` would publish them — and by SEC-01, publishing means serving them at `/.qoder/...`.
- **Expected:** Agent/editor metadata is ignored, never staged.
- **Actual:** One commit away from being served alongside `server/` and `scripts/`.
- **Root cause:** The tool writes into the repository and `.gitignore` was not updated.
- **Business impact:** None today. It would materially widen SEC-01 on the next commit by adding a second, prose description of the backend.
- **Recommended solution:** Add `.qoder/` to `.gitignore` and `git rm -r --cached .qoder` before the next commit. (Note: `screenshots/` is already gitignored **and** untracked, so it is correctly excluded from the deployment.)
- **Effort:** 5 minutes.
- **Regression risk:** None.
- **Required verification:** `git status --short | grep -c '^.qoder'` → 0; `GET /.qoder/repowiki/en/_index.yaml` → 404 after the next deploy.

---

## SEC-19 — Raw exception messages returned to API clients

- **Category:** Error handling / information leakage
- **Severity:** Low
- **Status:** Confirmed
- **File / location:** `server/controllers/member.controller.js` line **256** (`error: err.message`) and the same pattern in the other controllers
- **Evidence:** catch blocks return the underlying exception text. Google Sheets API errors include the spreadsheet ID, sheet name, A1 range and the service account identity; filesystem fallback errors include absolute paths.
- **Expected:** Clients receive a generic message plus a correlation ID; details go to the server log.
- **Actual:** Internal identifiers are disclosed to any authenticated caller and can be surfaced directly in the UI through `showToast(err.message)` (`inquiries.html` line 292).
- **Root cause:** Development ergonomics left in place.
- **Business impact:** Complements SEC-01/SEC-03 in mapping the backend. Low severity on its own.
- **Recommended solution:** Map known error classes to safe messages; log the full error server-side with a generated `errorId` returned to the client.
- **Effort:** 1–2 hours across controllers.
- **Regression risk:** Low, but operators lose the convenience of seeing the real error in a toast — keep the detail in server logs and in the UI's browser console.
- **Required verification:** Force a Sheets failure (invalid range in a test sheet) → the API returns a generic message plus `errorId`; the server log contains the full stack and identifiers.

---

## Positive controls worth preserving

The following are implemented correctly and any remediation must not regress them:

1. Passwords hashed with bcrypt; login uses a dummy hash comparison to equalise timing.
2. JWT in an `httpOnly` cookie, `SameSite=Lax`, `Secure` on HTTPS/Vercel, 2-hour cap, refresh only after 10 minutes.
3. Three-layered duplicate-payment prevention with structured 409 responses.
4. `helmet` with HSTS and a CSP on API responses; CORS restricted to an explicit allow-list.
5. Rate limiting on login (15/5 min), backup/restore (10/15 min) and sync (60/min).
6. Secret-path blocklist and a production guard for the local JSON fallback.
7. Email adapter never returns the SMTP credential; `getStatus` reports configuration without exposing values.
8. No credentials are present in client-side JavaScript; all provider calls are server-mediated.
9. `.env` is not tracked; the Google service-account key file returns 404 on the live host.

---

**End of security audit — 19 findings (2 Critical, 3 High, 8 Medium, 4 Low, 2 Informational).**
