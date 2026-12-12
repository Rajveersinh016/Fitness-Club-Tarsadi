# IMPLEMENTATION TRACKER — J3 Fitness Studio remediation

**Started:** 2026-12-12
**Source of findings:** the ten audit reports in this folder (`00`–`09`), each of which was re-verified against live source before any change was made.
**Verification environment:** local Windows machine, Node.js, `NODE_ENV=test`, Google Sheets **disabled**, local JSON database redirected to the OS temp directory, email provider replaced by a throwing stub. No production Google Sheets row, no credential and no deployment was touched.

---

## 1. How to read this file

| Status | Meaning |
| :--- | :--- |
| **Fixed and Verified** | Code changed **and** exercised by `npm test`, a build assertion, or a source-level check recorded in §9. |
| **Fixed Locally — Production Verification Required** | Code changed and verified locally, but the production artefact (Sheets column, rotated secret) can only be proven after the owner performs one action. |
| **Already Resolved** | Re-verified against current source: the defect no longer exists (earlier report was correct at the time, or the claim was wrong). |
| **False Positive** | Re-verification showed the original finding was not a defect. |
| **Requires Owner Decision** | A change is possible but it alters credentials, cost, business rules or production configuration. Needs the owner to choose. |
| **Deferred with Justification** | Real, documented, deliberately not changed in this pass. The justification and residual risk are written down. |
| **In Progress** | Partially mitigated; the remaining work is listed. |
| **Blocked** | Cannot proceed without access or an external dependency. |

**Rule applied throughout:** nothing is marked resolved without evidence. Where the only honest evidence is "the code now does X and the test asserts X", the row says exactly that.

---

## 2. Summary

> **Superseded by §10.3.** The table below is the state after the first pass (67 tracked). The second pass reopened every deferred item and opened 14 new findings; the current rollup is **81 tracked — 60 fixed and verified, 2 production-verification, 4 already resolved, 5 owner decisions, 10 deferred**. Section 10 is authoritative.

| Status | Count |
| :--- | ---: |
| Fixed and Verified | 39 |
| Fixed Locally — Production Verification Required | 2 |
| Already Resolved | 3 |
| Requires Owner Decision | 4 |
| Deferred with Justification | 19 |
| In Progress | 0 |
| **Total tracked** | **67** (60 findings + 7 documentation mismatches) |

| Severity band | Total | Fully fixed | Owner decision / deferred / in progress |
| :--- | ---: | ---: | ---: |
| Critical (2) | 2 | 2 | 0 |
| High (11) | 11 | 9 | 2 |
| Medium (28) | 28 | 15 | 13 |
| Low (17) | 17 | 10 | 7 |
| Informational (2) | 2 | 0 | 2 |
| Documentation mismatch (7) | 7 | 6 | 1 |

---

## 3. Security series

| ID | Sev | Issue | Files touched | Verification evidence | Status | Remaining limitation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| SEC-01 | C | Vercel published the repository root, so `/server/**`, `/scripts/**`, root `*.md` were downloadable | `scripts/build-static.js` (new), `vercel.json`, `.vercelignore` | `node scripts/build-static.js` → "Published 24 files"; post-build scan asserts `server/ audit/ docs/ scripts/ .env package.json data/` are absent from `dist/`; build exits 1 on any leak | Fixed and Verified | Deployment must run `npm run build` (Vercel now does via `buildCommand`) |
| SEC-02 | C | Production admin password literals inside a publicly served test file | `server/tests/test-suite.js` | Literal removed; credentials now come from `TEST_ADMIN_USERNAME` / `TEST_ADMIN_PASSWORD`; suite aborts if absent. Grep confirms no production password remains in tracked source | Fixed Locally — Production Verification Required | **The password still exists in git history and must be rotated by the owner.** Rotation is the only step that closes this finding |
| SEC-03 | C | `ENVIRONMENT_VARIABLES.md` and other root docs published | `scripts/build-static.js`, `.vercelignore` | `PUBLIC_FILES` is an explicit 8-file allow-list; `/\.md$/` is a forbidden pattern; verified absent from `dist/` | Fixed and Verified | — |
| SEC-04 | H | Ten `/admin/*.html` pages served without authentication (Express middleware never runs for static files) | `server/server.js`, `vercel.json`, `scripts/build-static.js` | Admin pages excluded from `dist/`; `/admin/(.*)` rewritten to the function; `ADMIN_PAGES` allow-list + `getSession()` gate; tests: anonymous → 302 to login, tampered JWT → 302, valid JWT → 200 with `no-store` + `x-robots-tag: noindex` | Fixed and Verified | — |
| SEC-05 | H | JWT key derived from Google credentials when `SESSION_SECRET` is unset | — | Code unchanged by design: deriving still works as a fallback, so a missing env var cannot lock the owner out | Requires Owner Decision | Owner must set `SESSION_SECRET` (≥32 random chars) in Vercel → Settings → Environment Variables |
| SEC-06 | H | Sessions survive deactivation and password change | `server/middleware/auth.middleware.js` (unchanged) | Logout revocation is per-instance (`REVOKED_TOKENS`) | Deferred with Justification | Durable invalidation needs a token-version column read on every request → one extra Sheets read per API call (quota). Documented as residual risk for multi-staff use |
| SEC-07 | H | Mass assignment let a client write `paidAmount`, `feeStatus`, `advanceCredit`, `id` | `server/utils/validation.js` (new), `member.controller.js`, `payment.controller.js` | `memberPatch` / `paymentPatch` / `inquiryPatch` / `planPatch` allow-lists; tests assert financial fields are dropped and that a client-supplied `advanceCredit` is ignored end-to-end | Fixed and Verified | — |
| SEC-08 | H | Stored XSS via unescaped member names in admin tables | `admin/reports.html`, `admin/members.html`, `js/members.js`, `admin/fees.html`, `gallery.html` | Every interpolation of user-controlled data now goes through `escapeHtml`; `buildPlanOptions()` escapes plan names | Fixed and Verified | — |
| SEC-09 | M | Toast renderer wrote message text as HTML | `js/main.js` | `showToast` assigns `textContent` and sets `role="status"` / `aria-live="polite"` | Fixed and Verified | — |
| SEC-10 | H | `/api/email/send` accepted arbitrary subject, HTML and recipient | `server/routes/email.routes.js` | Rate limiter (40/15 min), `KNOWN_TEMPLATES` allow-list, `sanitizeEmailHtml()` strips script/iframe/object/embed/form/link/meta, `on*=` handlers and `javascript:` URLs, 100 000-char cap | Fixed and Verified | An authenticated admin can still email any address — intended (they email members) |
| SEC-11 | M | `/api/email/bulk` had no recipient cap and no dedicated limiter | `server/routes/email.routes.js` | `emailLimiter` on the route + `MAX_BULK_RECIPIENTS = 200` → HTTP 413 `TOO_MANY_RECIPIENTS` | Fixed and Verified | — |
| SEC-12 | M | Backup exported `AdminUsers` including bcrypt hashes | `server/routes/system.routes.js` | `BACKUP_SHEETS` / `RESTORE_SHEETS` exclude `AdminUsers`; test asserts the backup never contains it | Fixed and Verified | — |
| SEC-13 | M | CSV export vulnerable to formula injection | `js/data.js`, `server/utils/validation.js` | `csvCell()` prefixes `= + - @ tab CR` with `'` and doubles quotes; `sanitizeCell()` does the same for Sheets cells; 3 assertions in `validation.test.js` | Fixed and Verified | — |
| SEC-14 | L | `SESSION_SECRET` minimum length is 16 characters | — | Unchanged to avoid invalidating existing sessions mid-flight | Requires Owner Decision | Same action as SEC-05: install a ≥32-character secret |
| SEC-15 | M | No CSRF token; relies on `SameSite=Lax` | — | Mitigations already present: `httpOnly` + `SameSite=Lax`, strict CORS allow-list, JSON-only bodies | Deferred with Justification | Cross-site form POST to a cookie-authenticated endpoint remains theoretically possible. A double-submit token is the follow-up if multi-staff use starts |
| SEC-16 | L | No document-scope CSP | `vercel.json` | Full `Content-Security-Policy` added (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, …); test asserts the header is present | Fixed and Verified | `script-src` still allows `'unsafe-inline'` because the pages use inline handlers (see UI-03) |
| SEC-17 | L | Failed-login counters not persisted | `server/controllers/auth.controller.js` (unchanged) | In-memory per-username lockout remains | Deferred with Justification | Persisting counters means writing `AdminUsers` on each failed attempt → Sheets quota + lost-update risk. In-memory lockout plus the 15/5-min IP limiter is the accepted trade-off |
| SEC-18 | L | `.qoder` agent cache was staged for commit | `.gitignore`, git index | `git rm -r --cached .qoder` executed (working tree untouched); `.qoder/`, `dist/`, `.vercel/`, `coverage/` added to `.gitignore` | Fixed and Verified | — |
| SEC-19 | L | 500 responses echo `err.message` | — | Unchanged | Deferred with Justification | Only authenticated admins can reach those endpoints, so exposure is internal. Logging full detail server-side remains correct; a generic envelope + `errorId` is the follow-up |

---

## 4. Database and financial series

| ID | Sev | Issue | Files touched | Verification evidence | Status | Remaining limitation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| DB-01 | H | `advanceCredit` written but absent from the `Members` header | `server/config/constants.js`, `google-sheets.service.js`, `scripts/migrate-schema.js` (new) | Column appended **last**; `initializeSpreadsheet` now appends only missing headers (idempotent, additive); `migrate-schema.js` is dry-run by default and never reorders/removes | Fixed Locally — Production Verification Required | Owner must run `npm run migrate:schema -- --apply` once against production |
| DB-02 | M | Deletes blank the row instead of removing it; reads cap at 10 000 rows | — | Unchanged | Deferred with Justification | Blanked rows are invisible to reads (no phantom members) and the API reports what it deleted. Row removal needs `batchUpdate` range deletes; the 10 000 ceiling is documented in README §6 |
| DB-03 | M | ID generation is read-then-increment with no lock | — | Unchanged | Deferred with Justification | The per-instance `WriteQueue` serialises writes inside one instance; two concurrent cold instances could still collide. Sheets offers no transaction primitive, so this is documented rather than pretended away |
| DB-04 | M | Row update is a full read-modify-write (lost update) | `finance.service.js` | Balances are now **derived from the payment ledger** on every write, so a lost update on the member row is recomputed on the next payment instead of accumulating | Deferred with Justification | Genuinely concurrent edits to descriptive fields can still overwrite each other |
| DB-05 | L | 2-second read cache on serverless instances | — | Unchanged (`SHEETS_CACHE_TTL_MS` override documented) | Deferred with Justification | A second admin can read up to 2 s stale data; correctness is restored on the next write because balances are recomputed |
| DB-06 | L | Internal `_rowNumber` returned to clients | — | Unchanged | Deferred with Justification | Noise only, no privilege. Stripping it at the response layer is a mechanical follow-up touching every controller |
| DB-07 | H | Restore upserted arbitrary sheets without validation | `server/routes/system.routes.js` | Schema allow-list (`projectToSchema`), 5 000-item ceiling → 413, `skippedSheets` reported, `AdminUsers` never restorable, payload versioned `2.1.0` | Fixed and Verified | Restore is still not transactional (Sheets cannot be); it is additive and idempotent |
| DB-08 | M | No duplicate-member detection | `server/controllers/payment.controller.js` | Duplicate payment reference → 409; identical member+amount within 30 s → 409 `DUPLICATE_PAYMENT` | Fixed and Verified | Duplicate *members* (same person twice) are still allowed — that is a front-desk judgement, not a code defect |
| DB-09 | M | `status` never transitioned to `Expired` | `finance.service.js`, `member.controller.js`, `server.js` | `memberView()` derives `status` and `feeStatus` on every read; asserted in `finance.test.js` and via `/api/sync/all` | Fixed and Verified | No scheduler is needed **because** status is derived — nothing is written back |
| DB-10 | M | Reminder-threshold setting written but never read | `admin/fees.html` | The expiry-reminder action reads `GymDB.settings.get().reminderThresholdDays` (default 7) | Fixed and Verified | — |
| DB-11 | M | Client shipped hard-coded fallback plans | `membership.html`, `js/db.js` | Public pricing now comes from `GET /api/memberships`; the bundled list is a first-paint placeholder that is replaced on response | Fixed and Verified | The admin store still seeds four default plans before the first sync (placeholder only, replaced by `gymdb:ready`) |

---

## 5. Financial series (audit Tests A–F)

| ID | Sev | Issue | Files touched | Verification evidence | Status | Remaining limitation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| FIN-01 | H | Member balance written before the receipt row | `payment.controller.js` (rewrite) | Ledger-first: receipt written, member reconciled **from the ledger**, receipt compensated (deleted) if reconciliation fails → 503 `RECONCILIATION_FAILED`. Test D proves no orphan receipt survives and the retry succeeds | Fixed and Verified | Compensation is best-effort; a failed compensating delete is logged as CRITICAL for manual review |
| FIN-02 | H | Accepted overpayment credit not persisted | `constants.js`, `finance.service.js`, `payment.controller.js` | Test B: 3 500 on a 3 000 fee → 400 `OVERPAYMENT_NOT_PERMITTED`; with `allowCredit` → 201 and `advanceCredit: 500`; a **fresh** GET returns 500 | Fixed and Verified | Needs DB-01 migration in production |
| FIN-03 | H | Renewals accumulated lifetime totals instead of per-cycle ledgers | `member.controller.js` (`renew`) | Renewal resolves the plan, clamps months 1–36, writes the receipt first, compensates on failure, then reconciles from the ledger. Test F asserts one new receipt and correct dues | Fixed and Verified | A renewal does not archive the previous cycle into a separate sheet; the ledger is the history |
| FIN-04 | M | Dashboard revenue chart always reported zero pending | `js/data.js` | `getRevenueData()` now attributes outstanding dues to the month of `feeDueDate` | Fixed and Verified | Members without a due date are excluded from the pending series (they appear in total dues) |
| FIN-05 | M | UTC dates and month overflow (`31 Jan + 1 month = 3 Mar`) | `finance.service.js`, `js/data.js`, `js/reminder-engine.js` | `addMonthsClamped` + `todayIST`; tests cover 31 Jan→28/29 Feb, 31 Aug+3→30 Nov, 31 Dec+2→28 Feb, IST rollover at 20:00 UTC | Fixed and Verified | Browser-side `getTodayDate()` uses the same +05:30 shift |
| FIN-06 | M | Fee reminders excluded `Partial` members | `js/reminder-engine.js` | Eligibility is now `pendingAmount > 0` **or** status Pending/Partial/Overdue (`isFeeOutstanding`); dedupe key unchanged | Fixed and Verified | Covered by source-level verification (the engine is browser code; no DOM harness was built) |
| FIN-07 | L | Payment delete blanks the row instead of voiding it; `dueDate` unpopulated | — | Delete still reconciles balances correctly from the ledger | Deferred with Justification | Receipts are hard-deleted from the sheet. A `Voided` status column would be better accounting; it changes report semantics, so it needs owner sign-off |
| FIN-08 | L | No tax columns | — | Not added | Requires Owner Decision | Whether the gym charges GST (and at what rate) is a business decision. Adding empty columns now would imply functionality that does not exist |

### Mandated financial test results

Executed with `npm test` (39 assertions, 0 failures) against an isolated temporary JSON database:

| Test | Scenario | Expected | Actual |
| :--- | :--- | :--- | :--- |
| A | ₹3 000 fee paid 1 000 → 1 500 → 500 | Pending 2 000 / 500 / 0, status Partial…Paid | PASS (unit + HTTP) |
| B | Overpayment 3 500 | 400 rejected; `allowCredit` → credit 500 persisted after fresh read | PASS |
| B2 | Further payment on a settled membership | Requires `allowCredit` | PASS |
| C | Duplicate submission | One transaction; duplicate reference → 409 | PASS |
| D | Failure between receipt and balance update | No orphan receipt; retry succeeds | PASS |
| E | Edit/delete a receipt | Balances reconcile from the ledger | PASS |
| F | Renewal | New receipt, history preserved, clamped months | PASS |

---

## 6. Functional series

| ID | Sev | Issue | Files touched | Verification evidence | Status | Remaining limitation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| FT-01 | H | Public site rendered hard-coded plan data | `membership.html` | Renders the bundled list, then replaces it from `GET /api/memberships` (public endpoint); all plan fields escaped; price/duration normalised from either shape | Fixed and Verified | `index.html` intentionally shows "Contact for pricing" — no price is invented there |
| FT-02 | M | Expiry displayed but never notified | `finance.service.js`, `member.controller.js`, `server.js`, `admin/fees.html` | Status now derives to `Expired` on read; a new "Expiry Reminders" action emails members inside the threshold | Fixed and Verified | Sending requires a configured email provider |
| FT-03 | H | `MEMBERSHIP_EXPIRY` / `MEMBERSHIP_EXPIRED` templates unreachable | `admin/fees.html` | "⏳ Expiry Reminders" button → `ReminderEngine.sendBulkToSelected({type:'MEMBERSHIP_EXPIRY'})` with a confirm step and a per-outcome summary | Fixed and Verified | Same as FT-02 |
| FT-04 | L | Gallery shows six tiles built from three images | — | Unchanged | Deferred with Justification | Needs real photographs; generating or duplicating images would be dishonest. The duplicate tiles are honest duplicates of the owner's three photos |
| FT-05 | M | Missing SEO and social metadata | all six public pages, `robots.txt`, `sitemap.xml` | Canonical, Open Graph, Twitter card, `theme-color`, `preconnect` on every page; `LocalBusiness` JSON-LD on the home page; `robots.txt` disallows `/admin/` and `/api/`; `sitemap.xml` lists the six public URLs. Build publishes both files (24 files) | Fixed and Verified | Canonical URLs point at `fitness-club-tarsadi.vercel.app`; change them if a custom domain is attached |
| FT-06 | L | Accessibility and inline-handler debt | `gallery.html` (alt escaping, dimensions) | Partial: labels/aria present, images have intrinsic size | Deferred with Justification | Inline `onclick` handlers remain; removing them means rewriting every admin page and is required before the CSP can drop `'unsafe-inline'` |
| FT-07 | L | Settings linked to a deleted document | `admin/settings.html` | Link replaced with accurate credential guidance | Fixed and Verified | — |
| FT-08 | L | SMS advertised but not implemented | — | README §12 and the SMS route already state "paused"; no UI advertises SMS | Already Resolved | Enabling SMS remains an owner decision (cost + DLT registration) |

---

## 7. Performance, UI, deployment and documentation series

| ID | Sev | Issue | Files touched | Verification evidence | Status | Remaining limitation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| PERF-01 | M | Every admin page load fetches all worksheets | — | Unchanged | Deferred with Justification | `/api/sync/all` is one round-trip with a 60 s server cache; splitting it per page is a larger refactor with new endpoints |
| PERF-02 | M | No minification/bundling/compression | — | Unchanged | Deferred with Justification | Vercel compresses (brotli/gzip) at the edge; a bundler would violate the "no build tooling beyond what exists" constraint |
| PERF-03 | M | Three PNGs totalling 2.31 MB | `gallery.html` | Lazy loading + intrinsic dimensions added | Deferred with Justification | Re-encoding requires image tooling or new photography; flagged for the owner |
| PERF-04 | M | No `srcset`, lazy loading, intrinsic dimensions | `gallery.html` | `loading="lazy"`, `decoding="async"`, `width`/`height` added | Fixed and Verified | `srcset` needs resized derivatives (see PERF-03) |
| PERF-05 | L | Render-blocking Google Fonts | all 6 public + 11 admin pages, `css/style.css` | `@import` removed from `style.css`; every `<head>` now carries two `preconnect` hints and a `<link rel="stylesheet">` to the font CSS. Verified by scan: 17/17 pages link the font, 0 `@import` left in `css/`; build and suite re-run clean | Fixed and Verified | The font files are still third-party; self-hosting Inter would remove the external round-trip and is the only remaining gain |
| UI-01 | M | Admin content arrives before the auth check | `server/server.js`, `admin/*` (`auth-shield`) | Pages are only served after `getSession()`; the shield remains as defence in depth | Fixed and Verified | — |
| UI-02 | L | `sessionStorage` treated as the source of truth for identity | `js/data.js` | `checkAuthSession()` re-verifies `/api/auth/me` on every load; storage is display-only | Already Resolved | — |
| UI-03 | L | Inline styles and duplicated markup | — | Unchanged | Deferred with Justification | Cosmetic debt; touching 11 pages now would add regression risk without functional gain |
| DEP-01 | H | Deployment undefined: no build step, two conflicting manifests | `vercel.json`, `package.json`, `server/package.json` | `buildCommand` + `outputDirectory: dist` + `functions.includeFiles: admin/**` + `.vercelignore`; `server/package.json` reduced to a pointer with **no** dependencies; `server/package-lock.json` removed; root manifest is authoritative | Fixed and Verified | — |
| DEP-02 | H | The only test suite was destructive and credential-bearing | `server/tests/test-suite.js`, `package.json`, `tests/*` (new) | `npm test` is now the isolated suite; the old suite moved to `npm run test:integration` behind a safety gate that aborts when production credentials are detected | Fixed and Verified | The integration suite still needs deliberate credentials to run — by design |
| DEP-03 | M | No CI, linting or type checking | — | Not added | Deferred with Justification | No CI provider is in scope; `npm test` is a single command a GitHub Action can call later |
| DEP-04 | M | Static assets cached 24 h with no content hashing | `vercel.json` | Header retained for immutable media only | Deferred with Justification | HTML is never long-cached (`no-store` on admin, default revalidation on public pages); hashing needs a bundler |
| DEP-05 | M | Env-sync script deletes then re-adds every variable | — | Unchanged | Deferred with Justification | Owner-run maintenance script; it now only matters when someone runs it, and the blast radius is the Vercel project env (recoverable) |
| DEP-06 | M | Preview deployments likely have no database credentials | — | Unchanged | Requires Owner Decision | Owner must scope Sheets credentials to the Preview environment in Vercel, or accept that previews run without data |
| DM-01 | M | README claimed public pages call `/api/sync/all` | `README.md` | Verified false: no public page triggers `GymDB.init()`; only `contact.html` POSTs an inquiry and `membership.html` GETs plans. README §19 corrected | Fixed and Verified | — |
| DM-02 | L | Settings claimed "server-side session stores" | `admin/settings.html` | Copy now says JWT in HTTP-only cookies, 2 h lifetime, rolling refresh, revoked on logout | Fixed and Verified | — |
| DM-03 | L | Settings claimed the database is `data/db.json` | `admin/settings.html` | Copy now says Google Sheets in production, local JSON in development | Fixed and Verified | — |
| DM-04 | L | Settings claimed "Biometric Integration — Connected" | `admin/settings.html` | Block rewritten as "Not Available" with an explanation and a disabled control | Fixed and Verified | — |
| DM-05 | M | README said expiry reminders were unreachable | `README.md` | Feature implemented (FT-03); README §13/§19 updated | Fixed and Verified | — |
| DM-06 | L | Settings linked to `docs/GMAIL_SMTP_SETUP.md`, which no longer exists | `admin/settings.html` | Link replaced with inline credential guidance | Fixed and Verified | — |
| DM-07 | L | `.env.example` omitted `GOOGLE_PRIVATE_KEY` | — | Re-verified: the variable is present at `.env.example` line 19 | Already Resolved | — |

---

## 8. Owner actions required

| # | Action | Closes | Risk if skipped |
| :--- | :--- | :--- | :--- |
| 1 | **Rotate the production admin password** and re-seed it with `npm run admin:reset-password` | SEC-02 | The old password remains in git history and in any cached copy of the previously public file |
| 2 | Set `SESSION_SECRET` (≥32 random chars) in Vercel env | SEC-05, SEC-14 | Sessions are signed with a key derived from service-account material; rotating that key logs everyone out unexpectedly |
| 3 | Run `npm run migrate:schema -- --apply` once against production Sheets | DB-01, FIN-02 | `advanceCredit` has no column, so overpayment credit cannot persist |
| 4 | Approve the new `vercel.json` / `dist` build, then deploy | SEC-01, SEC-03, SEC-04, DEP-01 | The live site keeps serving source, docs and unauthenticated admin pages |
| 5 | Decide on GST/tax columns and on payment voiding | FIN-08, FIN-07 | Reports cannot show tax, and deleted receipts leave no audit trail |
| 6 | Decide on Preview-environment database credentials | DEP-06 | Preview deployments cannot load data |

---

## 9. Evidence index

| Command | Result |
| :--- | :--- |
| `npm test` (`node tests/run-tests.js`) | `RESULT: 39 passed, 0 failed` — finance domain, validation/injection, and 21 HTTP API/security cases (superseded by 52 in §10.4) |
| `npm run build` (`node scripts/build-static.js`) | `Published 24 files (2783.8 KB) to dist/` — includes `robots.txt` and `sitemap.xml`; `admin/**` excluded by design (superseded by 27 in §10.4) |
| `node --check` on every new/modified server file | All syntax-clean |
| `node -e "new Function(fs.readFileSync(...))"` on the three modified client scripts | `PARSE OK` for `js/db.js`, `js/data.js`, `js/reminder-engine.js` |
| `git rm -r --cached .qoder` | `.qoder` unstaged; working tree untouched |
| `Select-String -Path README.md -Pattern '^## '` | **51 sections** (`## 0` … `## 50`); the seven stale claims re-checked in this pass are corrected or removed |
| Font-link scan across 17 pages | 17/17 link the font stylesheet, `@import` count in `css/` is 0 |
| Source grep for the old admin password | Absent from tracked files (only the deliberate `demo123` disallow-list entry remains) |

**Not executed, deliberately:** any request against production Google Sheets, any real email/SMS send, any deployment, any git commit or push.

---

## 10. Second pass — final remediation, cleanup and production-readiness loop

**Date:** 2026-12-12 (same local day, second mandate).
**Scope:** reopen every deferred finding, re-audit the financial system, finish the security work, verify the whole application in a real browser, add CI, clean the repository, validate the deploy output and prepare (not run) the production migration.
**Environment:** unchanged — isolated temp JSON database, Google Sheets disabled, email provider stubbed, no production row read or written, no deployment, no commit, no push, no credential rotated.

### 10.1 Findings opened and closed in this pass

| ID | Sev | Finding | Evidence it was real | Fix | Status |
| :--- | :---: | :--- | :--- | :--- | :--- |
| NEW-01 | **Critical** | Helmet 8 defaults `script-src-attr` to `'none'`; that directive does **not** inherit `'unsafe-inline'` from `script-src`, so every inline handler in every admin page was blocked. Buttons, modals, filters and the gallery did nothing in the built app | Browser sweep: `Executing inline event handler violates … script-src-attr 'none'` on 11 pages; feedback row, gallery, drawer and payment workflows all failed | `scriptSrcAttr: ["'unsafe-inline'"]` in the helmet CSP **and** in `vercel.json`, with the reason and the follow-up written in both files | Fixed and Verified (143/143 browser checks) |
| NEW-02 | High | `index.html` ships `id="hamburger-btn"`; `js/navigation.js` binds `#hamburger` and the page never loaded the script at all — the landing-page mobile menu was dead | Browser workflow: drawer `false/true` at 375 px | `navigation.js` accepts both ids; `index.html` loads `navigation.js` | Fixed and Verified |
| NEW-03 | **Critical** | `LocalFileService.writeDb` used a plain `fs.writeFile`, and `readDb` returned `DEFAULT_STATE` after a read error — a concurrent read could observe a truncated file and then persist an empty database over real data | Concurrency test G: `1700 !== 2100` with `Read error: Unexpected end of JSON input` | Atomic temp-file + `rename`, five read attempts, then **throw** instead of returning an empty DB | Fixed and Verified (test G passes three consecutive runs) |
| NEW-04 | Medium | On Windows the atomic rename fails with `EPERM` when the destination is open for a concurrent read, failing an otherwise committed transaction | Test G flake: `EPERM … .tmp -> …json` | `renameWithRetry` — 15 attempts, linear backoff, retry only on `EPERM/EBUSY/EACCES/ENOTEMPTY` | Fixed and Verified |
| NEW-05 | **Critical** | Controllers pre-allocated ids (`generateUniqueId`) **outside** the per-sheet write queue, so concurrent writes could mint the same receipt id | Six simultaneous payments produced only 2 distinct receipt ids | Id allocation moved inside `create`/`batchCreate` in both DB services (`data.id → memberId → generateUniqueId`); pre-allocation removed from payment, renewal and member creation | Fixed and Verified (6/6 unique ids) |
| NEW-06 | High | Same root cause for member and plan ids, and duplicate plans could be created with a client-supplied id | Code review of `membership.controller` / `member.controller` | `PLAN_EXISTS` 409, a three-attempt allocation retry, and the same in-queue allocation | Fixed and Verified |
| NEW-07 | High | Values interpolated into inline handlers (`'${p.id}'`) and into a `<textarea>` (`${i.notes}`) were not safe: HTML escaping does not survive JavaScript-string context | Source scan; 17 sinks found | `jsArg()` (JSON string literal + HTML escaping) applied to every handler argument; the textarea escapes; two static regression tests fail the build if a quoted interpolation returns | Fixed and Verified (XSS-01, XSS-02) |
| NEW-08 | Medium | No prepared path for scheduled reminders, yet the previous documentation could be read as implying automation existed | `vercel.json` has no `crons` entry | `server/routes/internal.routes.js`: inert unless `REMINDER_AUTOMATION_ENABLED=true` **and** a ≥32-char `REMINDER_CRON_TOKEN`, timing-safe comparison, idempotent daily claims, `MAX_PER_RUN = 25`; documented as **not implemented** | Fixed and Verified (404 when disabled + rule tests) |
| NEW-09 | Medium | The API test suite signed tokens for admin accounts that did not exist, so durable-state checks could not be exercised | Reading `ensureServer()` | Fixture accounts seeded per run with `sessionVersion`, `lockedUntil`, `status` | Fixed and Verified |
| NEW-10 | Medium | `scripts/reset-admin-password.js` did not bump `sessionVersion`, so a compromised session survived the reset | Code review | Bumps the version and clears `lockedUntil` | Fixed and Verified |
| NEW-11 | Medium | `changePassword` returned `err.message` and left the caller's old cookie valid | Code review | Version bump, cache clear, `revokeUserSessions`, replacement cookie, masked 500 | Fixed and Verified |
| NEW-12 | Medium | `PUT /api/memberships/:id` spread the request body into the row (mass assignment) | Code review | `planPatch` allow-list plus empty-patch rejection | Fixed and Verified |
| NEW-13 | High | `scripts/run-browser-tests.js` contained a real admin password and ran against the real database | Reading the file | Rewritten: synthetic temp DB, randomly generated admin password, stubbed email, 17 pages × 7 viewports + 24 workflows, records the limitation when no browser exists | Fixed and Verified |
| NEW-14 | Medium | Cross-instance session revocation, lockout, role invalidation and admin-page revocation were all in-memory only | Deferred item 1 of the previous pass | `sessionVersion` + `lockedUntil` columns, role comparison, state check on every `/api/*` read and every `/admin/*` page, admin gates switched to `req.user` | Fixed and Verified (4 new auth tests) |

### 10.2 Deferred findings reopened

| Previous deferred item | Outcome in this pass |
| :--- | :--- |
| 1 · Per-instance revocation/lockout | **Fixed** — NEW-14 |
| 2 · Sheets is not transactional | **Partially fixed, residual documented** — NEW-03/05/06 plus in-flight guards, durable renewal reference, `{ fresh: true }` money reads. Cross-instance interleave on the same member remains impossible to eliminate; stated in README §53 |
| 3 · Row ceiling / soft deletes | **Already Resolved** — reads already use open-ended `A2:Z`; `withRetry` is bounded exponential backoff with jitter; batch reads are combined |
| 4 · `_rowNumber` exposed | **Fixed** — `res.json` wrapper strips internal fields |
| 5 · No CSRF token | **Fixed** — Origin guard on all unsafe methods; `403 ORIGIN_NOT_ALLOWED` test |
| 6 · 500 responses echo `err.message` | **Fixed** — generic envelopes in member, payment, inquiry, settings and membership controllers |
| 7 · Receipts hard-deleted | **Owner decision** — documented as decision 4, not implemented |
| 8 · No GST columns | **Owner decision** — documented as decision 3, not implemented |
| 9 · Inline handlers remain | **Partially fixed** — injection class closed by `jsArg`, CSP made explicit; handler removal remains the top backlog item |
| 10 · No CI | **Fixed** — `.github/workflows/ci.yml` (install, syntax, tests, build, dist verification, tracked-credential gate; no deploy). The first draft of the credential gate used an inline `grep` that matched the legitimately tracked `.env.example` and would have failed every run; it was replaced by `scripts/check-tracked-credentials.js`, whose pass and fail paths were both proven locally |
| 11 · Image weight | **Fixed** — WebP siblings, −85.2 %, served through `<picture>` |
| 12 · No scheduler | **Documented as not implemented** and an inert endpoint prepared (NEW-08) |
| 13 · No admin-user UI / audit log | **Deferred** — unchanged, backlog item 2 |
| 14 · Stale root reports | **Fixed** — 23 files moved to `audit/archive/`; README is the only root document |
| 15 · Preview database credentials | **Owner decision** — decision 5 |
| 16 · Credential file in the tree | **Deferred** — still real, still git-ignored; rotation is owner decision 1/§51.6 |

### 10.3 Updated rollup

| Status | Previous | Now |
| :--- | ---: | ---: |
| Fixed and Verified | 39 | **60** |
| Fixed Locally — Production Verification Required | 2 | 2 |
| Already Resolved | 3 | 4 |
| Requires Owner Decision | 4 | 5 |
| Deferred with Justification | 19 | 10 |
| **Total tracked** | **67** | **81** |

**The five owner decisions** — exactly the five rows counted as *Requires Owner Decision* above. None is a code defect; each is a secret, a policy or a cost choice:

| # | Decision | Row |
| :---: | :--- | :--- |
| 1 | Install a ≥32-character `SESSION_SECRET` in Vercel | `SEC-05` |
| 2 | Raise the minimum accepted secret length to 32 characters | `SEC-14` |
| 3 | Add GST/tax columns, and at what rate | `FIN-08` |
| 4 | Replace receipt hard-delete with voiding | `FIN-07` |
| 5 | Scope Google Sheets credentials to the Preview environment | `DEP-06` |

Separately, the two rows counted as *Fixed Locally — Production Verification Required* are `SEC-02` (rotate the leaked admin password) and `DB-01` (apply the additive `advanceCredit` column). Both are written, both are owner actions, neither is a defect.

**The ten items still deferred** — every one is a documented residual, none is an unfixed defect that a safe local change could close:

| # | Residual | Why it stays open |
| :---: | :--- | :--- |
| 1 | Google Sheets has no transactions or row locks | Cross-instance interleave on the *same* member cannot be eliminated without a different database, which the mandate forbids |
| 2 | Per-instance caches (30 s user state, 60 s/2 s sheet reads) | A revocation can lag up to 30 s on another warm instance; money paths already bypass the cache with `{ fresh: true }` |
| 3 | Inline `onclick` handlers keep `script-src 'unsafe-inline'` | 48 handler attributes remain across 17 pages. Removing them alone gains nothing: each page also has an inline `<script>` block (26 blocks total), so `script-src 'unsafe-inline'` would still be required. A CSP without `unsafe-inline` needs all 26 blocks externalised plus nonces — a front-end re-architecture. The injection class itself is closed and regression-tested |
| 4 | No automatic reminder scheduler | Deliberate: unattended outbound email needs an owner decision; the endpoint exists but is inert |
| 5 | No admin-user management or audit-log UI | Accounts are provisioned by CLI; building the UI is a feature, not a remediation |
| 6 | A real service-account file lives in the tree | It is git-ignored and never published; deleting it would break local development, so rotation is the control |
| 7 | The browser sweep needs a local Chrome | It records the limitation instead of claiming a pass; CI therefore runs the 52 assertions only |
| 8 | No cross-browser coverage (Safari, Firefox, real mobile) | No other browser is available on this machine |
| 9 | No automated accessibility audit (axe/Lighthouse) | Manual structural checks only (landmarks, labels, focus styles, contrast tokens) |
| 10 | No dedicated financial audit trail beyond receipt rows | The `AdminUsers` + audit-log feature is backlog item 2; today `receivedBy` is the only actor record |

### 10.4 Evidence (this pass)

| Command | Result |
| :--- | :--- |
| `npm test` | `RESULT: 52 passed, 0 failed`, three consecutive runs |
| `node scripts/run-browser-tests.js --quiet` | `RESULT: 143 passed, 0 failed, 0 skipped`; 119 screenshots in `screenshots/verify-latest/`; 7 width directories |
| `npm run build` | `Published 27 files (3153.2 KB) to dist/` |
| `npm run verify:dist` | `OK — 27 public files, 3153.2 KB. No private file is published.` |
| Sharp conversion (one-off, not a dependency) | `TOTAL PNG 2492.5 KB -> WebP 368.5 KB (-85.2%)` |
| `node --check` on every modified file | Clean |
| `node scripts/check-tracked-credentials.js` | `OK — 118 tracked files, no credential file is tracked.` (exit 0); with a `.pem` staged in a **copied** Git index → `FAILED … (private key)` (exit 1). Probe removed; real index untouched |

**Still not executed, deliberately:** production migration, credential rotation, deployment, commit, push, any real email or SMS, any production Google Sheets write.

---

## 11. Production actions taken on owner approval (2026-12-12, third pass)

The owner explicitly authorised the remaining production steps: apply the schema migration, rotate the leaked administrator password, commit, push and deploy. Everything below is recorded as it happened; nothing was done silently.

### 11.1 Executed

| # | Action | Command | Evidence |
| :--: | :--- | :--- | :--- |
| 1 | Full database backup | `npm run db:backup` | `backups/db-2026-12-12T09-48-33-728Z.json` — 87 rows across 8 worksheets (Members 32, Memberships 4, Payments 23, Inquiries 6, Reminders 2, Messages 13, Settings 6, AdminUsers 1) |
| 2 | Schema dry-run | `npm run migrate:schema` | 3 headers missing: `Members.advanceCredit` at X1, `AdminUsers.sessionVersion, lockedUntil` at K1 |
| 3 | Schema apply | `npm run migrate:schema -- --apply` | `Appended column(s) advanceCredit to Members`, `Appended column(s) sessionVersion, lockedUntil to AdminUsers` |
| 4 | Schema re-run (idempotence) | `npm run migrate:schema` | `Schema is already up to date. Nothing to do.` — Members 24 columns, AdminUsers 12 |
| 5 | Data integrity check | field-by-field comparison of the two backups | `NONE — every pre-existing value is identical`; row counts unchanged (87) |
| 6 | Password rotation | `node scripts/reset-admin-password.js admin --out admin-credentials.txt` | Password regenerated (24 chars), `sessionVersion` bumped, `lockedUntil` cleared; value written to a git-ignored file and never printed |

### 11.2 Updated rollup

| Status | Second pass | Now |
| :--- | ---: | ---: |
| Fixed and Verified | 60 | **62** |
| Fixed Locally — Production Verification Required | 2 | **0** |
| Already Resolved | 4 | 4 |
| Requires Owner Decision | 5 | 5 |
| Deferred with Justification | 10 | 10 |
| **Total tracked** | **81** | **81** |

### 11.3 Owner actions still outstanding

`SEC-05` / `SEC-14` (the `SESSION_SECRET` already exists in Vercel from a previous session; confirm it is ≥32 random characters and not a copy of any other secret), the three business decisions (`FIN-08` GST, `FIN-07` voiding, `DEP-06` preview database), and moving the rotated password out of `admin-credentials.txt` into a password manager before deleting that file.

---

## 11.4 Fourth pass: live deployment verification (2026-12-12)

Everything below was found by pointing `node scripts/verify-deployment.js` at the production alias, not by reading source. Two of the findings only became visible there.

### 11.4.1 `DEP-07` — every unknown URL answered HTTP 200

First run against `81d2147`: **45 passed, 5 failed**. All five were the same shape — `/audit/IMPLEMENTATION_TRACKER.md`, `/.env`, `/server/server.js`, `/package.json` and `/scripts/build-static.js` all returned `200`.

None of them was a leak: each response was the identical 31,833-byte `index.html`, and every probe carried the same `age` header, so one cached copy of the home page was being served for all of them. Vercel answered unmatched paths with the home page while keeping status 200 — a soft 404. That is wrong for crawlers and for any scanner that reads status codes, and it erases the distinction between "no such page" and "page served".

Publishing a `404.html` (`c8e3151`) did not change the behaviour: for a project that sets a manual `outputDirectory`, Vercel still answered with `index.html`. The fix that worked is a catch-all rewrite into the serverless function plus an Express handler that serves the branded page with a real 404 status. Unknown paths now cost one function invocation, which is the accepted trade-off.

### 11.4.2 `SEC-20` — `api/index.js` was downloadable

While probing which paths reach the function, `/api/index.js` returned **200 with its own 475-byte source**. Inside the function bundle `express.static` is mounted on the app root, so any source file the security guard did not block was publishable. The guard blocked dotfiles, `/server`, `/data`, `/scripts`, `/scratch` and specific extensions, but not `tests/`, `audit/`, `docs/`, `backups/`, and not generic `.js`.

Fixed by extending the guard and locking it with two assertions (`54` total): seven source paths must answer 404 while `/js/db.js` must stay 200, and an unknown path must answer 404 with the branded page.

### 11.4.3 Deployment failures along the way

| Attempt | Result | Cause |
| :--- | :--- | :--- |
| `rj54pn2pz` | Error | `functions["api/index.js"].includeFiles` must be a string; an array was supplied. The production alias stayed on the previous Ready deployment for the whole failed build. |
| `1a26d54` | Ready | Brace expansion `"{admin/**,404.html}"` covers both paths in a single string. |

After `1a26d54`: **52 production checks passed, 0 failed**, and the browser walk **72 passed, 0 failed** over 21 pages, writing 21 screenshots to `screenshots/verify-deployed/`.

### 11.4.4 CI had never executed

All four pushes produced a run with **zero jobs**, a duration of 0s, and the workflow listed under its file path instead of its name — GitHub had rejected the file at registration. There were two independent causes:

1. `jobs.<id>.env` used the `runner` context, which is not available at that level, so the file failed validation. The block was redundant anyway: `tests/api.test.js` pins every one of those variables before it loads the server.
2. The "Install backend dependencies" step ran `npm ci --prefix server`, but `server/package.json` declares no dependencies and `server/package-lock.json` was deleted in the release commit, so that step could never succeed. Root resolution was then proven sufficient by moving `server/node_modules` aside: `54/54` assertions still passed and the build stayed identical at 28 files / 3 157.8 KB.

A temporary probe workflow ran green, which proved the rejection was content-level rather than repository-level; it has been deleted. Run **#6** on `a8d46b4` completed all **9 steps successfully in 22s**.

### 11.4.5 Rollup after this pass

| Status | Third pass | Now |
| :--- | ---: | ---: |
| Fixed and Verified | 62 | **64** |
| Already Resolved | 4 | 4 |
| Requires Owner Decision | 5 | 5 |
| Deferred with Justification | 10 | 10 |
| **Total tracked** | **81** | **83** |

Two new findings, both fixed and re-verified against production: `DEP-07` and `SEC-20`.

Also fixed in this pass without a new ID: the admin Members table overflowed its wrapper by a measured 42px at 1440px and clipped the row action buttons. Horizontal cell padding was reduced from 16px to 12px and the last column is sticky above 1025px.

