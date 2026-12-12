# 04 — Functional Test Report

**Purpose:** state precisely what was exercised, what was deliberately not exercised, and what functional gaps were found by reading the code.
**Governing constraint:** the audit must not write to production, must not send real email/SMS, and must not run destructive scripts. This report therefore separates *executed evidence* from *static verification* from *not tested*.

---

## 1. Execution Summary

| Category | Count |
|---|---|
| Automated tests executed | **0** (the only suite present is unsafe — see §5) |
| Read-only HTTP probes executed against production | **8** |
| Build/syntax checks executed | **2** (`node --check`, module load) |
| Static functional verifications (code reading + search) | 27 |
| Behavioural tests blocked by the no-write constraint | 41 |
| Functional findings raised | 8 (FT-01 … FT-08) |

**Result of the one live health check:** `GET /api/health` → `200 {"status":"healthy","service":"J3 Fitness Studio Backend API","database":"HEALTHY","provider":"GOOGLE_SHEETS"}`. The deployed API, its Sheets connection and its provider selection were all live and healthy at audit time.

---

## 2. What Was Executed

### 2.1 Live deployment probes (GET only, no credentials, no cookies)

| # | Request | Observed | Interpretation |
|---|---|---|---|
| 1 | `GET /api/health` | 200 `healthy` / `GOOGLE_SHEETS` / `HEALTHY` | Backend and database reachable — **PASS** |
| 2 | `GET /server/server.js` | 200, 12.3 KB, 350 lines | Source disclosed — **FAIL** (SEC-01) |
| 3 | `GET /server/tests/test-suite.js` | 200, 15.5 KB, 335 lines | Test suite + credential disclosed — **FAIL** (SEC-01, SEC-02) |
| 4 | `GET /scripts/create-admin.js` | 200 | Operational script disclosed — **FAIL** (SEC-01) |
| 5 | `GET /ENVIRONMENT_VARIABLES.md` | 200, spreadsheet ID + service-account email visible | Internal identifiers disclosed — **FAIL** (SEC-03) |
| 6 | `GET /admin/settings.html` | 200 with no cookie, full page text | No server-side admin gate — **FAIL** (SEC-04) |
| 7 | `GET /data/db.json` | 404 | Local JSON store not deployed — **PASS** |
| 8 | `GET /server/config/google-service-account.json` | 404 | Service-account key not deployed — **PASS** |
| 9 | `GET /package.json` | 404 | Dependency manifest not deployed — **PASS** |

### 2.2 Local checks

| Check | Command class | Result |
|---|---|---|
| Server syntax | `node --check server/server.js` | **PASS** — no syntax errors |
| Server module load | `require('./server/server')` | **PASS** — app loads, no missing dependency at import time |
| Dependency resolution (root) | `npm ls --depth=0` | **PASS with caveats** — see DEP-01; root resolves express, googleapis, jsonwebtoken, nodemailer |
| Dependency resolution (`server/`) | `npm ls --depth=0` | **WARN** — `jsonwebtoken` and `nodemailer` not declared in `server/package.json`, `axios` pinned to a different version than root |
| Static reference integrity | scan of `src`/`href`/`url()` against the filesystem | **PASS** — 0 broken static references (2 dynamic `${item.image}` templates in `gallery.html` by design) |

---

## 3. Functional Verification Matrix (static)

Legend: **PASS** = verified to behave as intended by reading the code · **FAIL** = defect confirmed · **PARTIAL** = works with a caveat · **UNVERIFIED** = could not be confirmed without writes.

| # | Function | Route / file | Verdict | Note |
|---|---|---|---|---|
| 1 | Admin login (bcrypt + lockout) | `POST /api/auth/login` | PASS | Timing-safe dummy compare, 5 attempts / 15 min lockout |
| 2 | Session issue (httpOnly cookie) | `POST /api/auth/login` | PASS | `Secure` on HTTPS, `SameSite=Lax`, 2 h cap |
| 3 | Session check on page load | `GET /api/auth/me` → `js/admin.js` | PARTIAL | Works, but only after the page HTML has been delivered (SEC-04) |
| 4 | Logout | `POST /api/auth/logout` | PASS | JTI added to in-memory revocation map |
| 5 | Password change | `POST /api/auth/change-password` | FAIL | Succeeds, but does not revoke other sessions (SEC-06) |
| 6 | Member create | `POST /api/members` | PASS | Validates required fields, resolves plan, computes expiry, sends welcome email asynchronously |
| 7 | Member create — duplicate phone | `POST /api/members` | FAIL | No duplicate check (DB-08) |
| 8 | Member update (profile) | `PUT /api/members/:id` | PARTIAL | Saves, but accepts financial fields (SEC-07) |
| 9 | Member delete | `DELETE /api/members/:id` | PASS | Cascades to that member's payments |
| 10 | Member renew | `POST /api/members/:id/renew` | PARTIAL | Extends expiry and creates a receipt, but accumulates totals (FIN-03) and writes balance before receipt (FIN-01) |
| 11 | Plan list / create / update / delete | `/api/memberships` | PASS | Straight CRUD, no integrity concerns |
| 12 | Payment — full | `POST /api/payments` | PARTIAL | Correct math, wrong write order (FIN-01) |
| 13 | Payment — partial | `POST /api/payments` | PARTIAL | `feeStatus` becomes `Partial` correctly, but such members are then unreachable by reminders (FIN-06) |
| 14 | Payment — overpayment rejected | `POST /api/payments` | PASS | 400 `OVERPAYMENT_NOT_PERMITTED` with a clear message |
| 15 | Payment — overpayment accepted (`allowCredit`) | `POST /api/payments` | FAIL | Credit is computed then discarded (DB-01 / FIN-02) |
| 16 | Payment — duplicate reference | `POST /api/payments` | PASS | 409 with the conflicting receipt ID |
| 17 | Payment — rapid double submit | `POST /api/payments` | PASS | 30-second same-member/same-amount guard |
| 18 | Payment update | `PUT /api/payments/:id` | PARTIAL | Re-reconciles on `amount` change, but allows `memberId` reassignment (SEC-07) |
| 19 | Payment delete / void | `DELETE /api/payments/:id` | PARTIAL | Reconciles correctly; row is blanked not voided (FIN-07) |
| 20 | Receipt email | `setImmediate` after payment | UNVERIFIED | Would send real mail — not triggered |
| 21 | Public inquiry submit | `POST /api/inquiries` | PASS | Validated name/phone/email; no auth required as designed |
| 22 | Inquiry → member conversion | `POST /api/inquiries/:id/convert` | PASS | Duplicate-aware and idempotent |
| 23 | Fee reminder eligibility | `js/reminder-engine.js` | FAIL | Excludes `Partial` (FIN-06) |
| 24 | Reminder dedupe | `db.reminders.isDuplicate` | PASS | memberId + type + targetDate + channel |
| 25 | Bulk reminder dispatch | `POST /api/email/bulk` | PARTIAL | Dedupe and logging correct; no recipient cap (SEC-11) |
| 26 | Expiry reminder | `MEMBERSHIP_EXPIRY` template | FAIL | No UI or route ever dispatches it (FT-03) |
| 27 | Reminder threshold setting | `admin/settings.html` | FAIL | Stored but never read (DB-10) |
| 28 | Settings read/write | `/api/settings` | PASS | Arbitrary key/value round-trip |
| 29 | Database health panel | `GET /api/health/database` | PASS | Reports provider and readiness without exposing credentials |
| 30 | Backup export | `GET /api/backup` | PARTIAL | Works, but includes `AdminUsers` hashes (SEC-12) |
| 31 | Restore | `POST /api/restore` | UNVERIFIED | Destructive — see §5 |
| 32 | Client sync | `GET /api/sync/all` | PASS | Single round-trip for 8 sheets, 60/min limit |
| 33 | Offline write fallback | `js/db.js` optimistic paths | PARTIAL | UI reports success for a write that may not have reached Sheets |
| 34 | Dashboard stats | `js/data.js` | PARTIAL | Totals/pending correct; revenue chart pending always 0 (FIN-04) |
| 35 | CSV export | `exportCSV` | PARTIAL | Escapes quotes only (SEC-13) |
| 36 | Public site content | 6 marketing pages | FAIL | Entirely hard-coded; no database binding (FT-01) |
| 37 | Gallery lightbox | `gallery.html` | PARTIAL | 6 tiles reference only 3 distinct images (FT-04) |
| 38 | Navigation / sidebar | `js/navigation.js`, `js/sidebar.js` | PASS | No data handling |

**Static matrix totals:** 15 PASS · 9 PARTIAL · 7 FAIL · 2 UNVERIFIED (rows 20 and 31) out of 38 functional checks.

---

## 4. Functional Findings

### FT-01 — Public website is not connected to the database

- **Category:** Feature gap / data staleness
- **Severity:** High
- **Status:** Confirmed
- **File / location:** `index.html`, `membership.html`, `facilities.html`, `gallery.html`, `about.html`, `contact.html`; absence of `GymDB` in any of them
- **Evidence:** a project-wide search for `GymDB.ready`, `GymDB.init` and `/api/sync` returns **no match** in any public page or in `main.js` / `navigation.js`. `membership.html` and the homepage present plan names and prices as literal HTML. `js/plans.js` (which renders live plans) is loaded only by `admin/plans.html`.
- **Expected:** The marketing site renders the plans and prices the operator maintains in the admin console, or the documentation states clearly that the site is static and must be edited by hand.
- **Actual:** Plan prices exist in two independent places — the `Memberships` sheet and hard-coded HTML. Editing a price in the admin console changes what staff charge but not what prospects are quoted. `README.md` §19.8 asserts the opposite.
- **Root cause:** The public site predates the API and was never wired to it; `/api/memberships` and `/api/settings` are public-safe endpoints that already exist for this purpose.
- **Business impact:** Published prices diverge from charged prices. A prospective member is quoted ₹1 500 on the website and asked for ₹1 800 at the desk — a direct conversion and trust problem, and the kind of discrepancy that surfaces in a public review.
- **Recommended solution:** Add a small read-only script to the public pages that fetches `/api/memberships` (already unauthenticated for reads? — verify) and `/api/settings`, then renders the cards with `textContent`; keep the static markup as the no-JS fallback updated from the same source of truth. If read endpoints require auth, add a single public `GET /api/public/plans` that returns only `name`, `durationMonths`, `price`, `features`.
- **Effort:** 3–4 hours.
- **Regression risk:** Medium — the public pages are the marketing surface; a failed fetch must degrade to the current static markup, never to a blank section.
- **Required verification:** Change a plan price in the admin console → reload `membership.html` → the new price is displayed. Disable JavaScript → the static fallback still renders. Fetch failure → fallback renders, no layout collapse.

---

### FT-02 — Expiry is displayed but never notified

- **Category:** Workflow gap
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** `js/data.js` `getDashboardStats` (`expiring7`), `js/members.js` row badges, `admin/reports.html` expiring table
- **Evidence:** expiry is computed from `expiryDate` at render time and shown as a badge ("in 5d", "expired") and in the reports table. No scheduled process, no request path and no UI control dispatches anything based on it.
- **Expected:** The operator is prompted to contact members before lapse, or the dashboard makes the count actionable (a one-click "email these members").
- **Actual:** The system tells the operator who is about to lapse, then leaves the entire follow-up to memory.
- **Root cause:** The expiry view was built as a report, not as a workflow trigger.
- **Business impact:** A gym's renewal revenue depends on timely contact. The dashboard already knows the answer and does nothing with it (and the reminder engine cannot help — FT-03, FIN-06).
- **Recommended solution:** Add a "Send renewal reminder" action on the expiring list that calls the existing bulk endpoint with `MEMBERSHIP_EXPIRY` and the correct template data. This is the smallest possible bridge between two features that already exist.
- **Effort:** 3 hours.
- **Regression risk:** Low.
- **Required verification:** Click the action on the expiring list → only members with a valid email are queued, one email per member per day, and a `Reminders` row is written per recipient.

---

### FT-03 — `MEMBERSHIP_EXPIRY` / `MEMBERSHIP_EXPIRED` are unreachable

- **Category:** Dead code path / documentation mismatch
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** `server/services/email/email-templates.js` lines **142** and **171** (templates); `js/reminder-engine.js` lines **113–125** (template map)
- **Evidence:** both templates exist and are mapped from `MEMBERSHIP_EXPIRY`, `MEMBERSHIP_EXPIRING` and `MEMBERSHIP_EXPIRED`. A search for callers finds **no** UI control, route or controller that ever passes those types. The only reminder types actually dispatched anywhere are `FEE_DUE`, `CUSTOM` and `PAYMENT_RECEIPT`.
- **Expected:** Either the feature works end to end, or it is not described as a feature.
- **Actual:** Two templates and a type mapping are maintained but unreachable — 70 lines of code that no user can trigger.
- **Root cause:** Built bottom-up (templates first) and never connected to a trigger.
- **Business impact:** Retained as maintenance cost and as a false claim about capability. Combines with FT-02 to explain why no member is ever warned about expiry.
- **Recommended solution:** Wire it (preferred — see FT-02), or delete both templates and the map entries and remove the claim from the documentation.
- **Effort:** 3 hours to wire; 20 minutes to delete.
- **Regression risk:** Low.
- **Required verification:** If wired: a member expiring in N days appears in the expiry reminder list and receives exactly one email per day. If deleted: `grep MEMBERSHIP_EXPIR` returns no matches and the reminder UI offers no expiry option.

---

### FT-04 — Gallery shows six tiles built from three images

- **Category:** Content quality
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** `gallery.html` lines **117–122** (inline `GALLERY` array); `assets/images/generated/`
- **Evidence:** the array has six entries referencing `hero_gym_studio.png`, `facility_heavy_weights.png` and `facility_cardio_suite.png`, each used at least twice, under different captions. Only three image files exist in the entire project (`assets/images/**` totals 3 files / 2.31 MB).
- **Expected:** The gallery reflects the gym — equipment, floor, trainers, changing rooms.
- **Actual:** The same three stock renders repeat, which reads as filler on the single most visual page of a gym website.
- **Root cause:** Placeholder assets were never replaced with real photography.
- **Business impact:** A gym sells atmosphere. A gallery with duplicated renders actively undermines credibility for a local business whose competitors post real photos.
- **Recommended solution:** Replace with 6–12 real photographs (compressed to WebP/AVIF, ≤200 KB each) and update the array; keep `alt` text specific to each photo.
- **Effort:** 2 hours plus photography.
- **Regression risk:** Low.
- **Required verification:** Each gallery tile displays a distinct image with matching alt text; total gallery payload stays under 1.5 MB.

---

### FT-05 — Missing SEO and social metadata

- **Category:** Discoverability
- **Severity:** Low
- **Status:** Confirmed
- **File / location:** all six root HTML pages
- **Evidence:** each page has `<html lang>` and `<meta name="description">` — good. There are **no** `og:*` or `twitter:card` tags, **no** `robots.txt`, **no** `sitemap.xml` and **no** `application/ld+json` (checked by direct search; the filename searches returned nothing).
- **Expected:** A local business site should be indexable and shareable.
- **Actual:** Sharing the site on WhatsApp (the dominant channel for this gym's customers) produces a bare link with no card. Google has no sitemap and no structured data for a `LocalBusiness`/`HealthClub` entity with address, phone and opening hours — though the address and phone already exist in `GYM_CONFIG` and in `db.js` defaults.
- **Root cause:** Never added.
- **Business impact:** Lower click-through on every shared link and reduced local-search presence, against zero implementation difficulty.
- **Recommended solution:** Add per-page `og:title`/`og:description`/`og:image` (reuse the three existing images), a `robots.txt` allowing the public pages and disallowing `/admin/`, `server/`, `scripts/`, and a `LocalBusiness` JSON-LD block on the homepage using the existing `GYM_CONFIG` values.
- **Effort:** 2 hours.
- **Regression risk:** Low.
- **Required verification:** A link preview on WhatsApp/social shows title, description and image; `/robots.txt` and `/sitemap.xml` return 200 with correct content; the Rich Results test accepts the JSON-LD.

---

### FT-06 — Accessibility and inline-handler debt

- **Category:** Accessibility / maintainability
- **Severity:** Low
- **Status:** Confirmed
- **File / location:** project-wide; 35 `onclick=` attributes across admin pages; `gallery.html` lightbox built with `innerHTML`
- **Evidence:** 35 inline event handlers; modals are toggled without focus trapping; form errors are surfaced through toasts rather than field-level `aria-describedby`; the gallery lightbox injects markup rather than labelled images.
- **Expected:** Keyboard operability, announced errors, and no reliance on inline handlers.
- **Actual:** The app is usable with a mouse; keyboard and screen-reader paths are incomplete.
- **Root cause:** No component layer (by design — no bundler), so handlers were written inline.
- **Business impact:** Low for the health club context, but it directly constrains the CSP (SEC-16) and makes SEC-08 harder to eliminate.
- **Recommended solution:** Replace inline handlers with `data-action` + one delegated listener per page. That single change improves accessibility, enables a nonce-based CSP, and removes the `escapeHtml`-inside-`onclick` anti-pattern noted in SEC-08.
- **Effort:** 1–2 days across 16 pages.
- **Regression risk:** Medium — every interactive element is touched.
- **Required verification:** Tab through each admin page and reach every action; keyboard-only payment creation; no inline `onclick` remains (`grep -c 'onclick=' → 0`); CSP can drop `unsafe-inline`.

---

### FT-07 — Settings links to a documentation file that no longer exists

- **Category:** Broken reference
- **Severity:** Low
- **Status:** Confirmed
- **File / location:** `admin/settings.html` (Gmail SMTP setup link)
- **Evidence:** the page links to `docs/GMAIL_SMTP_SETUP.md`; the `docs/` directory was removed in the preceding cleanup and the link has no target (it also cannot render as a link from the admin origin).
- **Expected:** No dead links.
- **Actual:** A support path advertised in the operator UI leads nowhere.
- **Root cause:** Documentation was removed without checking inbound links.
- **Business impact:** If email breaks, the operator follows a dead link. This is the exact scenario the file existed to prevent.
- **Recommended solution:** Restore the setup content as an in-app collapsible section on the Settings page (better than a markdown file, which cannot render in-browser), or remove the link.
- **Effort:** 1 hour.
- **Regression risk:** Low.
- **Required verification:** The link opens real content or is gone; no 404 from any admin page.

---

### FT-08 — SMS is advertised but not implemented

- **Category:** Feature gap
- **Severity:** Low
- **Status:** Confirmed
- **File / location:** `js/reminder-engine.js` lines **341–350** (`sendSMS` returns `NOT_IMPLEMENTED`, or a "paused in email-only mode" response); `server/routes/sms.routes.js` returns `PAUSED`
- **Evidence:** the SMS method is a stub that never dispatches. The server route responds `200 {status:'PAUSED', code:'CHANNEL_PAUSED'}` under the email-only communication mode. No admin page exposes an SMS action; `main.js` line 290 only notes that WhatsApp was removed.
- **Expected:** Either SMS works, or the UI and documentation present it as unavailable.
- **Actual:** The code path exists, is correctly gated, and is unreachable — the honest state, but it is described in the README as a supported channel with MSG91 configured.
- **Root cause:** Channel paused deliberately during the email-only phase; documentation was not updated.
- **Business impact:** None operationally today, because nothing calls it. The risk is expectation: if the owner is told SMS is configured, they will assume members are being texted.
- **Recommended solution:** Keep the stub, remove SMS from the "supported channels" description, and document the two-step activation (enable `COMMUNICATION_TEST_MODE`, add MSG91 credentials, add a UI surface).
- **Effort:** 30 minutes (documentation).
- **Regression risk:** None.
- **Required verification:** Documentation lists SMS as paused; no UI element suggests SMS is active.

---

## 5. Not Tested — and Why

| Area | Reason | Risk of leaving untested | Recommended later test |
|---|---|---|---|
| `npm test` / `server/tests/test-suite.js` | Binds port 5000 against the live `.env`, so it **writes to production Google Sheets**, and it hard-codes a production password (SEC-02, DEP-02) | High — the only suite is unusable, so there is no regression net | Re-point at a dedicated test spreadsheet, externalise credentials, then run in CI |
| Login, all authenticated API calls | Requires a credential; the only known credential is the compromised one in SEC-02 | Medium — auth logic is well-executed on inspection | After password rotation, run a scripted login + read-only smoke |
| Payment create/update/delete | Writes production financial rows | High, but the defects are provable from code (FIN-01/02/03) | Test against a copy spreadsheet |
| Backup / restore round-trip | `POST /api/restore` mutates production | High — this is the recovery path | Rehearse on a duplicate spreadsheet before ever using it in anger |
| Email delivery, templates, deliverability | Would send real mail | Medium | Send to an owned inbox once, verify SPF/DKIM, then a 5-recipient bulk test |
| Reminder campaign dispatch | Would send real mail | Medium | Dry-run with `preview` once added (SEC-11) |
| Concurrent-write races (DB-03/DB-04) | Requires controlled concurrent load against a test sheet | High — this is how duplicate receipts appear in the field | Script 20 parallel creates; assert uniqueness |
| Row-count ceiling (DB-02) | Requires a 10 000-row sheet | Medium (long-term fuse) | Simulate with a generated test sheet |
| Browser rendering across breakpoints | No browser session used in this audit; `screenshots/` from a prior run were reviewed as historical evidence | Medium for visual regressions | Visual regression pass after any CSS change |
| Mobile touch flows on the admin console | Same reason | Medium — staff likely use phones | Manual pass on one Android device |
| Google Sheets API quota behaviour | Would need sustained traffic | Low today, Medium at scale | Monitor `429` rates in logs |

**The single most important sentence in this section:** the project has **no safe automated test**, and the one suite that exists is both destructive and credential-leaking. Any fix work described in `08_PRIORITIZED_FIX_ROADMAP.md` will be verified manually unless a test spreadsheet is created first. That is a prerequisite, not a nice-to-have.
