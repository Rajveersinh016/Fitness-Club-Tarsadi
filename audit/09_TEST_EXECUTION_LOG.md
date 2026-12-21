# 09 — Test Execution Log

**Purpose:** a complete, reproducible record of what was run during this audit, in order, with outcomes. Anything claimed as evidence in `00`–`08` should be traceable to a line here or to a file/line citation.
**Session date:** 2026-12-12
**Environment:** Windows, PowerShell 5.1, Node v24.12.0, npm 11.6.2, repository `G:\Fitness Club Gym`, branch `main` at `f5f1750`.

---

## Phase A — Repository and environment inventory

| # | Command (abridged) | Result |
|---|---|---|
| A1 | `git status --short` | 128 paths staged (all `.qoder/**`, added), 5 unstaged, 7 untracked |
| A2 | `git log -1 --format='%h %ad %s' --date=short` | `f5f1750 2026-12-11 fix(deploy): make Vercel production fully functional (auth, data, reports, contact form)` |
| A3 | `node -v` / `npm -v` | `v24.12.0` / `11.6.2` |
| A4 | `npm ls --depth=0` (root) | express 4.22.2, googleapis 190.0.0, jsonwebtoken 9.0.3, nodemailer 10.6.1, axios 1.21.1, bcryptjs 3.0.3, helmet 8.3.0, express-rate-limit 8.7.4, cookie-parser 1.4.7, cors 2.8.6, dotenv 16.6.1 |
| A5 | `npm ls --depth=0` (`server/`) | axios 1.20.0 (**drift** vs root), nodemon 3.1.14, puppeteer-core 25.17.0; **`jsonwebtoken` and `nodemailer` not declared** |
| A6 | `node --check server/server.js` | PASS — no syntax errors |
| A7 | `require('./server/server')` | PASS — app loads without missing modules |
| A8 | `Get-ChildItem -File *.md \| Sort Length` | 24 root markdown reports, largest `README.md` 54 KB, `MASTER_PROJECT_DOCUMENTATION.md` 44 KB; total ≈350 KB |
| A9 | `Get-ChildItem css,js,*.html,admin\*.html \| Sort Length -Desc` | `admin.css` 50.6 KB, `settings.html` 30.6 KB, `index.html` 29.9 KB, `members.js` 23.7 KB, `main.js` 22.9 KB — full table in `05` §A.1 |
| A10 | image inventory | **3 files only**: `hero_gym_studio.png` 811 KB, `facility_heavy_weights.png` 900 KB, `facility_cardio_suite.png` 781 KB = 2.31 MB |
| A11 | `git ls-files \| group by top dir` | `.qoder` 128 (staged), `server` 39, `scripts` 14, `admin` 11, `js` 10, `assets` 3, `css` 3; total tracked in index 246 |
| A12 | `git ls-files screenshots data .vercel node_modules docs backup_pre_migration` | screenshots **0**, data **1**, `.vercel` 0, node_modules 0, docs **1**, backup_pre_migration 0 |
| A13 | `git cat-file -e HEAD:<path>` for 5 paths | IN HEAD: `server/tests/test-suite.js`, `docs/GMAIL_SMTP_SETUP.md`, `ENVIRONMENT_VARIABLES.md`, `scripts/create-admin.js`; NOT IN HEAD: `.qoder/repowiki/en/_index.yaml` |
| A14 | `Get-Content data\test-users.example.json` | placeholder only (`user1@example.com`, `919999900001`, no credentials) |

**Consequence for the audit:** the deployed surface is the set of files in `HEAD`, not the working tree. `.qoder` is *not* deployed today; `docs/`, `ENVIRONMENT_VARIABLES.md`, `server/` and `scripts/` *are*. This corrected an earlier assumption and is reflected in SEC-18 and `07` §1.

---

## Phase B — Reference integrity

| # | Check | Result |
|---|---|---|
| B1 | Extract every local `src="..."`, `href="..."`, `url(...)` from 16 HTML files and test each path | **2 unresolved**, both dynamic `${item.image}` template literals in `gallery.html` (expected; resolved at runtime from a static array) |
| B2 | `Get-ChildItem -Recurse -Filter robots.txt` / `sitemap*` | **none exist** |
| B3 | `Select-String '*.html' -Pattern 'og:title\|twitter:card\|application/ld\+json'` | **0 matches** — no social or structured metadata |
| B4 | `Select-String '*.html' -Pattern '<img'` | 2 `<img>` tags total, both in `gallery.html`, both with `alt` |
| B5 | `Select-String '*.html' -Pattern 'onclick='` | 35 inline handlers |
| B6 | JS usage counts (`Select-String` per filename across all HTML/JS) | `admin.js` 10, `data.js` 17, `db.js` 18, `email-client.js` 6, `main.js` 17, `members.js` 1, `navigation.js` 5, `plans.js` 2, `reminder-engine.js` 4, `sidebar.js` 2 — **no orphan JS file** |
| B7 | Admin page reference counts | dashboard 12, members 16, plans 11, fees 12, payments 11, receipts 10, inquiries 11, reports 12, settings 10, login 10, member-profile 1; **`attendance.html` 0 references and does not exist** |

---

## Phase C — Source review (targeted searches)

| # | Query | Result / finding |
|---|---|---|
| C1 | `innerHTML` in `js/members.js` | 9 sites at lines 142, 155, 168, 223, 231, 253, 260, 274, 343 |
| C2 | `escapeHtml` vs `innerHTML` ratios | members.js 17/9, plans.js 10/7, main.js 3/8, admin.js 0/1, sidebar.js 0/1, data.js 3/0 |
| C3 | `innerHTML` with template literal in `admin/*.html` | fees 202, inquiries 173/210, member-profile 156/175/391, payments 188/224/256, receipts 231/333, reports (see C5), settings 462/470/476 |
| C4 | `${m.name}` / `${member.name}` inside admin HTML | fees 305 (prompt, not HTML), member-profile 173 (**`document.title`**, not HTML), member-profile 313/321 (plain text), **members 382 (`<option>` — XSS)**, **reports 299 (`innerHTML` — XSS)** |
| C5 | `admin/reports.html` lines 292–310 read in full | confirmed unescaped `${getInitials(m.name)}`, `${m.name}`, `${m.id}`, `${m.membership}`, `${m.feeStatus}` inside a `<tr>` template |
| C6 | `admin/payments.html` lines 186–215 read in full | **correct** — every field escaped; proves C4 is omission, not policy |
| C7 | `showToast(` with template literal | `members.js:401` (member name), `plans.js:271/358/387` (operator-typed name) |
| C8 | `showToast(err.` | `inquiries.html:292` |
| C9 | `js/main.js` lines 35–80 read in full | `toast.innerHTML` at line 51 interpolates `toastTitle` and `message` unescaped |
| C10 | `...req.body` in controllers | member 231, payment 242, inquiry 107, membership 59 — all spread the full body |
| C11 | `member.controller.js` 225–258 read in full | only `id`/`memberId` deleted; reconciliation runs **only** when `feeAmount` present |
| C12 | `payment.controller.js` 120–200 read in full | member updated at 155, payment created at 164; `advanceCredit` computed 133–135, written 158 |
| C13 | `payment.controller.js` 232–250 read in full | `updates = {...req.body}`; only `id` deleted → `memberId` reassignable |
| C14 | `member.controller.js` 276–334 read in full | `newTotalFee = old + renewalFee`, `newTotalPaid = old + renewalPaid`; member written at 300, receipt at 316 |
| C15 | `member.controller.js` expiry lines | `setMonth` at 126/130/132/134; `toISOString().split('T')[0]` at 102/136/280/288 |
| C16 | `SHEET_HEADERS` (constants.js 18–50) read in full | 23 Members columns, **no `advanceCredit`** |
| C17 | `google-sheets.service.js` 230–278 read in full | range `A2:Z10000`; `_rowNumber` injected line 236; blank-row filter line 261 |
| C18 | `google-sheets.service.js` `delete()` region | rows blanked in place lines 509–513 |
| C19 | `google-sheets.service.js` `generateUniqueId` 352–371 read in full | `max + 1`, no reservation |
| C20 | `formatCellForSheet` lines 19–32 | escapes only leading `+` and `=` (and leading-date values) |
| C21 | `auth.middleware.js` 60–130 read in full | `getSession` verifies JWT + `REVOKED_TOKENS` only; **no DB/status lookup** |
| C22 | `getJwtSecret` lines 23–37 | derived SHA-256 fallback with hard-coded salt string |
| C23 | `system.routes.js` backup/restore | backup loops `Object.values(WORKSHEETS)` at line 74 → includes `AdminUsers`; restore upserts at 112–126 |
| C24 | `reminder-engine.js` 28–115 read in full | filter `feeStatus === 'Pending' \|\| 'Overdue'` at line 42; dedupe at 54 |
| C25 | `reminderRules` / `feeDueDays` / `expiringDays` project search | **0 matches** anywhere |
| C26 | `reminderThresholdDays` project search | **1 match** — `admin/settings.html:319` (write only) |
| C27 | `MEMBERSHIP_EXPIRY\|MEMBERSHIP_EXPIRED` callers | only the template map in `reminder-engine.js:117–119` and template definitions at `email-templates.js:142/171` — **no dispatcher** |
| C28 | `sendSMS\|SMS` in UI and engine | `reminder-engine.js:341` stub returns `NOT_IMPLEMENTED`; no UI control |
| C29 | `GymDB.ready\|GymDB.init\|/api/sync` in public pages and `main.js`/`navigation.js` | **0 matches** → public site is static (FT-01) |
| C30 | Distinct API paths referenced by admin | `/api/auth/{login,logout,me,change-password}`, `/api/backup`, `/api/restore`, `/api/health/database`, `/api/members`, `/api/memberships`, `/api/payments`, `/api/inquiries`, `/api/email/send` (+ `/sync/all` via `js/db.js`) |
| C31 | `js/db.js` 20–45 read in full | hard-coded fallback plans (₹1500/4000/7500/13000) at lines 21–26 |
| C32 | `data.js` `exportCSV` 263–267 read in full | quotes-only escaping |
| C33 | `screenshots/responsive-summary.json` parsed | **105 entries, 105 PASS**, 15 pages × 7 breakpoints, 0 overflow, 0 broken images, 0 console errors |
| C34 | `vercel.json` read in full (63 lines) | redirects `/admin`→login; rewrite `/api/(.*)`→`/api/index.js`; global `nosniff`/`X-Frame-Options: DENY`/`X-XSS-Protection`/`Referrer-Policy`; `no-store` for `/admin/*.html`; `max-age=86400, stale-while-revalidate=604800` for assets; **no `Content-Security-Policy`, no `functions`, no `outputDirectory`, no deny rules** |
| C35 | `scripts/` file survey (14 files with first lines) | classified in `07` §3/§4 |
| C36 | `scripts/sync-vercel-env.js` read in full (154 lines) | `env rm` then `env add` at 135–136; `SESSION_SECRET` fallback at 83; `TARGET_ENVS` default `production` at 26 |

---

## Phase D — Live deployment probes (read-only GET, no cookies, no credentials)

Base URL: `https://fitness-club-tarsadi.vercel.app`

| # | Path | HTTP | Outcome | Used by |
|---|---|---|---|---|
| D1 | `/api/health` | 200 | `{"status":"healthy","service":"J3 Fitness Studio Backend API","database":"HEALTHY","provider":"GOOGLE_SHEETS"}` | `00` §7, `04` §2.1 |
| D2 | `/server/server.js` | **200** | 12.3 KB, 350 lines of Express source | SEC-01 |
| D3 | `/server/tests/test-suite.js` | **200** | 15.5 KB, 335 lines; contains a plaintext production admin password at lines 141 and 151 (value not recorded) | SEC-01, SEC-02 |
| D4 | `/scripts/create-admin.js` | **200** | operational CLI source | SEC-01 |
| D5 | `/ENVIRONMENT_VARIABLES.md` | **200** | real spreadsheet ID and service-account email visible; illustrative `SESSION_SECRET` present | SEC-03 |
| D6 | `/admin/settings.html` | **200** | full page text to an unauthenticated client; reveals provider name, sheet names, endpoint paths, "server-side session stores", "data/db.json", biometric "Connected" | SEC-04, DM-02/03/04 |
| D7 | `/data/db.json` | 404 | local store not deployed | positive control |
| D8 | `/server/config/google-service-account.json` | 404 | key file not deployed | positive control |
| D9 | `/package.json` | 404 | manifest not deployed | positive control |
| D10 | `/docs/GMAIL_SMTP_SETUP.md` | **200** | full setup guide readable; confirms `docs/` is in `HEAD` and published | SEC-01, `07` §1 |
| D11 | `/data/test-users.example.json` | **200** | placeholder content only; confirms the whole tracked tree is public | `07` §1 |

**No POST, PUT, PATCH or DELETE was issued to any host. No email, SMS or Sheets write was triggered.**

---

## Phase E — Checks deliberately not run

| Item | Reason |
|---|---|
| `npm test` / `node server/tests/test-suite.js` | Writes to production Google Sheets and contains a production credential (DEP-02, SEC-02) |
| Any authenticated API call | The only available credential is the compromised one; using it would add access-log noise without adding audit value |
| `GET /api/backup` | Returns `AdminUsers` password hashes; downloading it would create a second copy of credential material |
| `POST /api/restore` | Destructive to production |
| Any `scripts/*.js` | Several write to or delete from production data (`clean-database`, `prepare-client-demo`, `migrate-existing-data`, seed scripts) |
| Any email send (`/api/email/send`, `/api/email/bulk`, `/api/email/test`) | Prohibited by the audit brief |
| Lighthouse / WebPageTest / browser capture | Not requested; the prior `screenshots/` run was used as historical evidence and labelled as such |
| `npm install` / `npm audit fix` | Prohibited — no dependency changes |

---

## Phase F — Observed anomalies and how they were resolved

| # | Anomaly | Resolution |
|---|---|---|
| F1 | A PowerShell invocation containing a regex with both quote types (`'([^']+)'` inside a double-quoted string) left the shell in continuation (`>>`) state across four terminal sessions | Resolved by starting a fresh shell with an `is_background: true` command; subsequent commands ran normally. Lesson applied: avoid nested-quote one-liners, use simpler patterns or dedicated search tools |
| F2 | `Select-String -SimpleMatch` returned 0 matches when counting script references | Wrong approach; replaced with a regex match on `\.js` filenames and per-file counting, which produced C6/B6 |
| F3 | Initial assumption that `screenshots/` and `.qoder/` are deployed | Disproved by A12/A13: `screenshots/` is gitignored/untracked; `.qoder` is staged but absent from `HEAD`. Corrected in SEC-18 and `07` §1 |
| F4 | Initial assumption that `.vercel.json` cached assets for one year | Corrected by C34: `max-age=86400` with 7-day stale-while-revalidate. DEP-04 rewritten accordingly |
| F5 | Initial assumption that `reminderRules`/`feeDueDays` were the live settings keys | Disproved by C25/C26: those keys do not exist; only a write-only `reminderThresholdDays` exists. DB-10 written to match the evidence |
| F6 | `git show --stat HEAD -- docs` returned no output while `git cat-file -e HEAD:docs/GMAIL_SMTP_SETUP.md` succeeded | Trusted `cat-file` (authoritative) and confirmed with the live probe D10 |

These corrections are logged because the audit brief forbids presenting an assumption as a finding. Each one changed a claim in the final reports.

---

## Phase G — Verification of audit hygiene

| # | Check | Result |
|---|---|---|
| G1 | Files created outside `audit/` | **0** |
| G2 | Application files modified | **0** |
| G3 | Files deleted / moved / renamed | **0** |
| G4 | `package.json` / lockfiles changed | **0** |
| G5 | Environment variables changed | **0** |
| G6 | Deployments or git operations | **0** |
| G7 | Credentials reproduced in `audit/` | **0** (referenced by file+line only) |
| G8 | Production Sheets rows written | **0** |
| G9 | Emails or SMS sent | **0** |

---

## Phase H — Reproduction recipe

To re-verify the Critical findings in under five minutes, on any machine:

1. `curl -s -o /dev/null -w "%{http_code}" https://fitness-club-tarsadi.vercel.app/server/tests/test-suite.js` → expect `404` after the P0 fix (currently `200`).
2. `curl -s -o /dev/null -w "%{http_code}" https://fitness-club-tarsadi.vercel.app/admin/settings.html` → currently `200` without a cookie.
3. `curl -s -o /dev/null -w "%{http_code}" https://fitness-club-tarsadi.vercel.app/ENVIRONMENT_VARIABLES.md` → expect `404` after the P0 fix (currently `200`).
4. `curl -s https://fitness-club-tarsadi.vercel.app/api/health` → must remain `200` with `"database":"HEALTHY"` after every change in this roadmap.

If step 1 or 3 returns `200`, the P0 work is not done.

---

**End of log.** Totals: 36 source-review checks, 11 live probes, 14 inventory commands, 9 hygiene checks, 6 anomalies resolved. 0 destructive operations performed.
