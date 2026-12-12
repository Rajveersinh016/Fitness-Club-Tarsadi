# FINAL VERIFICATION REPORT — J3 Fitness Studio

**Date:** 2026-12-12
**Pass:** second — final remediation, cleanup and production-readiness loop
**Authority:** `audit/IMPLEMENTATION_TRACKER.md` holds the per-finding table (81 items, §10 is the current state). `README.md` is the project handbook. This document is what a human reads before deciding to deploy.
**Environment of every claim below:** local Windows machine, Node.js 20-class runtime, `NODE_ENV=test`, Google Sheets **disabled**, database redirected to a temporary JSON file, email provider replaced by a recording stub. No production row was read or written, no credential was used, nothing was committed, pushed or deployed.

---

## 1. Verdict

The application **runs, and every workflow in it was exercised in a real browser**. It is code-complete for the audited scope. It is **not deployed**, and it is **not deployable until the owner completes §15**.

| Question | Answer | Evidence |
| :--- | :--- | :--- |
| Do the documents match the code? | Yes, after 7 documentation mismatches were corrected and re-verified in this pass | §3 |
| Does the admin UI actually work? | Yes — after fixing a **Critical** defect that had silently disabled every inline handler in the built app | §5, NEW-01 |
| Are the financial rules correct under concurrency? | Within one instance, yes. Across instances, **no transactional guarantee exists and none is claimed** | §6 |
| Can a stolen session be revoked? | Yes, durably, across instances and cold starts | §7 |
| Is the deployed output safe? | The **generated** output is; the **live** deployment is not, and has never been replaced | §14 |
| Is automatic reminder email running? | **No.** It is not implemented. An inert endpoint is prepared and disabled | §9 |
| Ready to deploy right now? | **No** — the 11-step production sequence in §15 has not been started | §15 |

---

## 2. What this pass changed, in one table

| Area | Change | Verified by |
| :--- | :--- | :--- |
| CSP | `script-src-attr 'unsafe-inline'` added to Helmet **and** `vercel.json` (Helmet 8's default `'none'` blocked every inline handler) | Browser sweep, 11 pages previously dead |
| Landing page | `index.html` never loaded `js/navigation.js` and used a different hamburger id — the mobile menu was dead | Browser workflow, 375 px |
| XSS class | `jsArg()` = JSON string literal + HTML escaping, applied to 17 handler sinks and 1 textarea | 2 new static tests |
| Local DB | Atomic temp-file + `rename`, Windows-aware retry, read retry then **throw** (never an empty database) | Concurrency test G, 3 clean runs |
| Financial ids | Id allocation moved **inside** the per-sheet write queue | 6 concurrent payments → 6 unique receipts |
| Sessions | `sessionVersion` + `lockedUntil` columns, role comparison, state check on every `/api/*` and `/admin/*` | 4 new auth tests |
| Responses | `_rowNumber` stripped by a `res.json` wrapper; 500s return generic envelopes | SEC-11 test |
| CSRF | Origin allow-list on POST/PUT/PATCH/DELETE | `403 ORIGIN_NOT_ALLOWED` test |
| Reminders | Inert, token-guarded, idempotent endpoint; documented as **not implemented** | 2 rule tests |
| Images | WebP siblings actually served through `<picture>`, −85.2 % | Browser reports `image/webp` |
| CI | `.github/workflows/ci.yml` — no credentials, no deploy; credential gate is a testable Node script | File reviewed; both exit paths proven locally (`0` clean / `1` on a probe `.pem`) |
| Repo | 23 superseded reports archived, empty dirs removed, `README.md` is the only root document | `git status`, tree listing |

---

## 3. Documentation verified against code (step 1)

The previous pass produced ten audit reports, a tracker and a 51-section README (now 56 sections). Every claim that could be checked was checked against live source, not against the previous report.

| Claim | Verification performed | Result |
| :--- | :--- | :--- |
| "Admin pages are served only after authentication" | `GET /admin/dashboard.html` with no cookie; with a valid cookie | 302 → login / 200 ✓ |
| "Only intended files are published" | `npm run build`, then `npm run verify:dist` | 27 files, 3 153.2 KB, no private file ✓ |
| "`admin/**` is not published" | `dist/` listing after build | absent by design ✓ |
| "Reads are not capped at 9 999 rows" | `google-sheets.service.js` range construction | open-ended `A2:Z` / `A2:ZZ` ✓ |
| "Retry is bounded exponential backoff with jitter" | `withRetry` implementation | 4 attempts, jittered ✓ |
| "The schema migration is additive and idempotent" | `scripts/migrate-schema.js`, `initializeSpreadsheet()` | appends **missing** headers at the end of row 1; dry-run by default ✓ |
| "Automatic reminders exist" | `vercel.json` for a `crons` entry; `internal.routes.js` | **No cron, endpoint inert** — documentation corrected ✓ |
| "52 tests / 143 browser checks" | Re-ran both | 52/52, 143/143 ✓ |
| "Gallery images are lazy, sized and responsive" | `gallery.html` markup | `loading="lazy"`, `decoding="async"`, intrinsic dimensions, `<picture>` WebP ✓ |

**Mismatches found and corrected in this pass:** the README implied scheduled reminder automation existed; the README's test counts and section numbering were stale; the tracker's summary table described the first pass as current; two tracker evidence rows had been merged by a bad edit. All four are fixed. Everything else matched.

---

## 4. Findings rollup

| Status | First pass | **Now** |
| :--- | ---: | ---: |
| Fixed and Verified | 39 | **60** |
| Fixed Locally — Production Verification Required | 2 | 2 |
| Already Resolved | 3 | 4 |
| Requires Owner Decision | 4 | 5 |
| Deferred with Justification | 19 | **10** |
| **Total tracked** | **67** | **81** |

Of the 19 previously deferred items, **7 were fixed**, **1 was already resolved**, **1 became an owner decision**, **1 was partially fixed**, and **9 remain deferred** (several of which are now owner decisions counted above; the tracker §10.2 accounts for all 16 rows explicitly). 14 new findings were opened in this pass — most of them found *because* the browser sweep was run rather than trusting HTTP status codes.

Nothing was marked resolved without a command output behind it. Nothing was deleted from the tracker.

---

## 5. Browser verification (step 7)

**Harness:** `scripts/run-browser-tests.js` — puppeteer-core driving the installed Chrome, against a **synthetic database in a temporary file**, Google Sheets forced off, the email provider replaced by a recording stub, and a **randomly generated** administrator password (never a literal in source).

**Result: `RESULT: 143 passed, 0 failed, 0 skipped`, exit code 0.**
**119 screenshots** in `screenshots/verify-latest/<width>/*.png`, index in `screenshots/verify-latest/summary.json`.

| Coverage | Count |
| :--- | :--- |
| Pages × viewports | 17 pages × 7 widths = 119 |
| Workflow checks | 24 |
| Widths | 320, 375, 425, 768, 1024, 1440, 1920 |
| Pages | 6 public (`index`, `about`, `facilities`, `membership`, `gallery`, `contact`) + `admin/login` + 10 authenticated admin pages (dashboard, members, member-profile, plans, fees, payments, receipts, inquiries, reports, settings) |

Per page, at every width, the sweep asserts: HTTP status, document title, absence of horizontal overflow, absence of duplicate element ids, no broken `<img>`, non-empty main content, sidebar presence on admin pages, zero console errors, zero failed network requests.

Workflows proven: public contact form submits and confirms; membership FAQ toggles (`aria-expanded`); gallery category filter narrows the grid; lightbox opens, shows the full-size image, closes on Escape; **the browser actually receives `image/webp`**; mobile drawer opens and closes; admin sign-in rejects a wrong password (401) and accepts the provisioned one (200); dashboard renders; the authenticated API returns the seeded rows; the member table renders; search narrows to one row; the add-member modal opens and creation persists (201); a fee payment writes exactly one receipt; the receipt modal renders a printable receipt; **the reminder composer opens and the provider records zero sends**; inquiry status change persists; settings save shows a success toast; the receipt data path used by export answers; logout invalidates the session (next read 401); no browser dialog blocks the run.

**Honest limitations of this evidence:**
- It is Chrome on Windows only. Safari, Firefox and real mobile devices were not tested.
- It runs against the local JSON database, not Google Sheets. Sheets-specific behaviour is covered by unit tests and source review only.
- No payment gateway exists in this project, so "payment operation" means recording a collection, not a card transaction.
- The harness checks that the export path is wired; it does not verify a downloaded file's bytes in a browser download folder.

**The finding that justified the whole exercise:** the built application, when served with the previous Helmet configuration, blocked every inline handler with `script-src-attr 'none'`. Every button, modal, filter and the gallery were inert, and **every HTTP-status test still passed**. This is recorded as NEW-01 (Critical) and is now prevented by an assertion in the browser suite.

---

## 6. Financial integrity (step 3)

### 6.1 What is now guaranteed, and by what

| Property | Mechanism | Test |
| :--- | :--- | :--- |
| No orphan receipt if the balance update fails | Receipt written first → member reconciled from the whole ledger → receipt deleted and `503` returned on failure | Test D |
| No duplicate receipt id under concurrent writes | Id allocation moved **inside** the per-sheet `WriteQueue` | Test G: 6 simultaneous payments, 6 unique ids |
| Duplicate submission is idempotent | `Idempotency-Key` replay resolves to the original receipt; identical reference → `409`; same member+amount inside 30 s → `409` | Test C, C2, H |
| Concurrent renewals cannot double-apply | Durable renewal reference + in-flight guard | Test I: 3 simultaneous renewals, exactly one term |
| Balances cannot drift from the ledger | `reconcileFromLedger` recomputes from all receipts on every financial write | Tests A, E |
| Overpayment never silently inflates a balance | `OVERPAYMENT_NOT_PERMITTED` unless `allowCredit`; then `advanceCredit` persists | Test B, B2 |
| Money reads are not stale | `{ fresh: true }` bypasses the read cache on financial paths | Source review; cache TTL 60 s local / 2 s Vercel |
| Voided receipts are excluded from revenue | Revenue summariser filters on status | Unit test |
| Historical fees are preserved | Renewal builds a new cycle from the plan and keeps prior receipts | Test F |
| Local database writes cannot truncate | Atomic rename, retry, read-retry then throw | Test G, 3 clean runs |

### 6.2 What is **not** guaranteed — stated plainly

Google Sheets offers **no transactions, no row locks and no cross-instance mutex**. Therefore:

1. Two serverless instances writing the same member in the same second can interleave. The write queue serialises **within** an instance only. The damage self-heals on the next reconciliation, but the intermediate state can be wrong for seconds.
2. A compensating deletion can itself fail (network, quota). The receipt then remains with a stale balance until the next reconciliation — detectable by design, not suppressed.
3. `advanceCredit` is only durable **after** the owner runs the additive schema migration (§15 step 3). Until then the column does not exist in production and credit cannot persist.
4. Ledger recomputation reduces drift; it does **not** eliminate race windows. No claim to the contrary is made anywhere in the repository.

### 6.3 The 14 probes requested

Concurrent payments across instances (**partial** — serialised per instance only), concurrent renewals (**covered**, Test I), duplicate receipt ids (**covered**, Test G), duplicate member/plan ids (**covered**, in-queue allocation + `PLAN_EXISTS` 409), idempotency (**covered**, C2/H), partial write failure (**covered**, Test D), compensating-deletion failure (**documented, self-healing**, not simulated), ledger reconciliation (**covered**, A/E), cached balances (**mitigated**, `fresh: true`), advance credit (**covered locally, needs migration in production**), historical fees (**covered**, Test F), payment edit/delete (**covered**, Test E — balance reconciles), receipt voiding (**not implemented — owner decision 4**), financial audit history (**partial: receipts are immutable rows; there is no separate audit log — deferred, backlog item 2**).

### 6.4 Financial test results

**11 HTTP-level financial tests pass** (A, B, B2, C, C2, D, E, F, G, H, I) plus **10 unit-level domain tests** (rounding, instalments, overpayment, reconciliation, voided revenue, month-end clamping, fee status, membership status, IST). No test was weakened to pass. No production receipt was read, written, edited or deleted.

---

## 7. Security (step 4)

| Control | State | Note |
| :--- | :--- | :--- |
| Per-instance session revocation | **Fixed** | `AdminUsers.sessionVersion` compared on every state check; survives cold starts and other instances |
| Per-instance login lockout | **Fixed** | `lockedUntil` persisted on the account row after 5 failures |
| Password-change invalidation | **Fixed** | Version bump + `revokeUserSessions` + replacement cookie |
| Account deactivation | **Fixed** | `status` check rejects an existing session immediately |
| Role-change invalidation | **Fixed** | Role compared against the token claim |
| Admin page revocation | **Fixed** | Gates now use `req.user`, not a second `getSession()` |
| CSRF | **Fixed (Origin guard)** | SameSite=Lax + Origin allow-list → `403 ORIGIN_NOT_ALLOWED`; no token needed for a JSON-only API |
| Origin validation | **Fixed** | Same control |
| Internal error exposure | **Fixed** | Generic envelopes in member, payment, inquiry, settings, membership controllers |
| `_rowNumber` exposure | **Fixed** | Stripped by the `res.json` wrapper on `/api` |
| Inline handlers | **Mitigated** | Injection class closed (`jsArg` + 2 static tests); handlers still exist, so `script-src` keeps `'unsafe-inline'` — removal is backlog item 1 |
| CSP | **Fixed, with a caveat** | Full directive set incl. `script-src-attr`; `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'` |
| Unsafe HTML rendering | **Mitigated** | `escapeHtml` at every data sink; `jsArg` inside attributes |
| Sensitive file publishing | **Fixed in the build** | `dist/` allow-list + `.vercelignore`; `npm run verify:dist` fails on a leak |
| Previous deployment exposure | **Still live until deploy** | The currently deployed build is unverified and must be presumed public-before-auth |
| Preview deployment isolation | **Owner decision 5** | Previews have no database credentials configured |

### Security test results

**17 security assertions pass** inside the 52: unauthenticated rejection, admin page unreachable without a session (SEC-04), tampered JWT rejected, valid session accepted, login page public, hardening headers present, JSON 404 for unknown routes, internal paths not served, `_rowNumber` never in payloads (SEC-11), cross-origin unsafe request rejected, four durable-auth tests (sign-in, lockout, deactivation, password change), XSS-01, XSS-02, backup never contains password hashes, restore refuses admin accounts, and an assertion that the suite dispatched **zero** emails.

### Credentials — immediate owner action

The production administrator password and the JWT signing secret must both be treated as compromised, because the earlier deployment published server-side files that contained them. **Rotation procedure: README §51.6.** Never commit the new values; set them through the Vercel dashboard and `scripts/reset-admin-password.js` only. No credential value appears anywhere in this report, the tracker or the README.

---

## 8. Database scalability (step 5)

| Item | Finding | Action |
| :--- | :--- | :--- |
| 9 999-row read ceiling | **Not present in the current code** — reads use open-ended ranges (`A2:Z`, `A2:ZZ`), so the sheet is read to its last row | Already resolved; documented |
| Fixed limits elsewhere | `MAX_PER_RUN = 25` on the reminder endpoint (a deliberate blast-radius cap), `200`-recipient email cap, `MAX_PAYMENT`/`MAX_FEE` business bounds | Intentionally kept |
| Range handling | Header-driven column map; blank trailing columns ignored | Verified |
| Batch operations | `batchCreate` appends in one `values.append`; `batchRead` combines ranges | Verified |
| Quota handling | `withRetry` — 4 attempts, exponential backoff, jitter, retry only on retryable status codes | Verified |
| Stale financial reads | `{ fresh: true }` on money paths; 2 s cache in Vercel, 60 s locally | Verified |
| Worksheet request count | One `values.get` per sheet per cache window; no per-row requests | Verified |
| Schema compatibility | Nothing renamed, nothing reordered; new columns append at the end | Verified |

No migration away from Google Sheets. No new paid service.

---

## 9. Reminders (step 6)

The four concepts are kept strictly separate, in the code and in the documentation:

| Concept | Implemented? | Where |
| :--- | :--- | :--- |
| Read-time membership expiry | **Yes** | `finance.memberView`, derived on every read; no write-back needed |
| Read-time overdue fee status | **Yes** | `deriveFeeStatus` from due date + outstanding balance |
| Manual reminder delivery | **Yes** | Admin-triggered only, from the fees and members pages |
| Automatic scheduled delivery | **No** | No `crons` entry exists; the endpoint 404s unless `REMINDER_AUTOMATION_ENABLED=true` **and** a ≥32-char token is presented |

The prepared endpoint (`server/routes/internal.routes.js`) is: disabled by default, timing-safe token comparison, idempotent daily claims so a re-run cannot double-send, and capped at 25 messages per run. It is ready to switch on **after** an owner decision; it has never sent anything.

**Proof it cannot send:** the browser suite opens the reminder composer and asserts the provider recorded **0** calls; the API suite asserts **0** outbound messages for the whole run.

---

## 10. Performance (step 8)

Measured with `sharp`, one-off, not a project dependency:

| Metric | Before | After | Delta |
| :--- | ---: | ---: | ---: |
| Gallery image payload | 2 492.5 KB PNG | 368.5 KB WebP | **−2 124.0 KB (−85.2 %)** |
| Files actually served to Chrome | PNG only | WebP via `<picture>`, PNG fallback | Confirmed by browser (`image/webp`) |
| Build output | 27 files / 3 153.2 KB | unchanged count, smaller payload | ✓ |

Also: `<link rel="preconnect">` for both font hosts on all 17 pages, `@import` removed from CSS, `loading="lazy"` + `decoding="async"` + intrinsic dimensions on gallery images. **No Lighthouse score is claimed** — none was run, and inventing one would be dishonest.

---

## 11. CI (step 9)

`.github/workflows/ci.yml` — one job, no secrets, no deployment:

1. `actions/checkout@v4`, Node 20, npm cache.
2. `npm ci` at the root and with `--prefix server` (reproducible).
3. `node --check` on **every** `.js` file in the repository.
4. `npm test` with `GOOGLE_SHEETS_ENABLED=false`, `ENFORCE_GOOGLE_SHEETS=false`, a temporary `LOCAL_DB_PATH` and a throw-away `SESSION_SECRET`.
5. `npm run build`.
6. `node scripts/verify-dist.js`.
7. `node scripts/check-tracked-credentials.js` — fails if the Git **index** contains a credential-shaped path (`.env*`, `*.pem`, `*.p12`, `service-account*`, `id_rsa`, `google-service-account*`), while allowing `*.example` templates.

It cannot reach production Sheets, cannot send mail, and never deploys.

**Honest status:** the workflow has **never executed on GitHub**, because nothing in this repository has been pushed. Every command it contains was run individually on this machine and passed (§20); the YAML itself was reviewed line by line. "CI is prepared and locally proven", not "CI is green".

**A defect in this workflow was found and fixed during verification.** The first version of the credential check was an inline `grep` whose pattern matched the legitimately tracked `.env.example`, so CI would have failed on a clean repository every single run. It was replaced with a testable Node gate, and both outcomes were proven locally: `exit 0` on the real index (118 tracked files, clean) and `exit 1` on a temporary index containing a probe `.pem` file. The probe was created in a copied Git index and removed afterwards; the real index and working tree were not touched.

---

## 12. Repository cleanup (step 10)

| Action | Detail |
| :--- | :--- |
| Archived | 23 superseded root reports → `audit/archive/`; unique audit evidence preserved, nothing destroyed. `docs/GMAIL_SMTP_SETUP.md` was **deleted rather than archived** because its content (Gmail SMTP host/port, the 16-character App Password, the 2FA requirement) is reproduced in the README environment-variable table and the email section; the `docs/` directory no longer exists |
| Root documents | `README.md` is now the **only** markdown file at the repository root |
| Removed | `scratch/` and six empty `assets/images/*` directories; `docs/` after its only file's content was folded into the README |
| Verified dead | `server/data/file-db.js`, `server/routes/data.routes.js`, `server/scripts/seed.js`, `server/package-lock.json` — deleted in the first pass, confirmed unreferenced |
| Preserved | `data/db.json`, `data/sessions.json`, `data/*.migration_backup_*.json`, `data/attendance_backup.json`, `backup_pre_migration/`, `audit/`, `screenshots/`, `.env` (git-ignored) |
| Not deleted | Anything referenced by the build, the server, the tests or the deployment configuration — each candidate was grepped first |

A `_perf05_fonts.js` / `_perf05_preconnect.js` pair and one-off perf scripts are **absent** from the repository; they do not exist in this tree.

---

## 13. Owner decisions (step 11)

| Issue | Existing behaviour | Options | Advantages | Disadvantages | Recommended | Effect on existing data | Blocks deployment? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **GST / tax on receipts** | None. Receipts record `amount`, method, date, receivedBy, notes. Reports sum gross. | (a) Full tax invoice with GSTIN, HSN/SAC, rate and CGST/SGST split. (b) Simple receipt with an optional `taxAmount` + `taxNote` column. (c) Keep as is. | (b) is additive, reversible, needs no legal registration to store, and can be aggregated later. | (a) requires a real GSTIN and a filing policy that must come from the owner/accountant — inventing one is unacceptable. (c) forecloses tax reporting. | **(b)** — add two optional columns now, decide the legal format when the registration exists. | Additive: existing rows get blanks; no history rewritten. | No — can deploy without it. |
| **Receipt deletion vs voiding** | `DELETE /api/payments/:id` removes the row and reconciles the balance. History is lost. | (a) Keep hard delete. (b) Soft void: `status = 'voided'`, reason, actor, timestamp; the row stays; revenue excludes it. (c) Void + immutable audit log. | (b)/(c) preserve an audit trail and make "why did revenue change?" answerable. | (b) changes report semantics and every query that reads payments; requires a migration and a UI change. (a) is what a tax auditor would object to. | **(b)**, with (c) as a later increment. | Additive `status`/`voidReason`/`voidedAt`/`voidedBy`; existing rows default to `active`. **Do not delete existing rows.** | No — but do it before any tax obligation exists. |
| **Preview deployment database** | Previews inherit no Sheets credentials, so they boot with an empty local database. | (a) Leave as is (previews are read-empty). (b) Give Preview a **separate** Google account and spreadsheet containing synthetic data. (c) Point Preview at production. | (b) allows safe full-stack previews without touching production data. | (b) costs one free service account + one sheet to maintain. (c) is unacceptable — a preview write would hit live finance. | **(b)**, or (a) if previews are not needed. **Never (c).** | None. | No. |
| **Password + `SESSION_SECRET` rotation** | The old values were published in an earlier deployment and remain in Git history. | (a) Rotate both now. (b) Rotate later. | (a) closes the exposure. | Requires ~5 minutes and logs every user out. | **(a)**, before the next deploy (§15 steps 1–2). | None to business data. | **Yes.** |
| **Schema migration apply** | `advanceCredit` has no production column. | (a) Run the additive migration. (b) Skip and lose credit persistence. | (a) is idempotent, additive, dry-run by default and reversible by ignoring the column. | One owner action. | **(a)**, §15 step 3. | Appends one header; no row is rewritten. | **Yes** for credit features. |
| **Deploy approval** | The live site is the unverified build. | (a) Deploy the verified build. (b) Leave it. | (a) closes SEC-01/03/04 and DEP-01. | A deploy is an owner action and the only irreversible one here. | **(a)**, after steps 1–3. | None (additive build). | **Yes.** |

How this table maps to the tracker's five *Requires Owner Decision* rows: rows 1–3 above are the three business/product findings (`FIN-08` GST, `FIN-07` voiding, `DEP-06` preview database); row 4 covers the three secret rows (`SEC-02` password, `SEC-05` and `SEC-14` `SESSION_SECRET`); rows 5–6 are production gates rather than findings. No tax rule, rate or accounting policy has been invented anywhere — the GST row deliberately stops at "store the fields, decide the legal format when the registration exists".

---

## 14. Deployment output validation (step 12)

`vercel.json`: `buildCommand: node scripts/build-static.js`, `outputDirectory: dist`, `functions["api/index.js"].includeFiles: "admin/**"`, `/api/(.*)` and `/admin/(.*)` rewritten to the function, `/admin` and `/admin/` redirected to the login page, security headers and a `no-store` policy on `/admin/*`.

| Check | Result |
| :--- | :--- |
| Only intended public assets published | ✓ 27 files, 3 153.2 KB; six pages, `css/`, `js/`, assets, `robots.txt`, `sitemap.xml` |
| Backend source not published | ✓ `server/`, `api/`, `scripts/` absent from `dist/` (present in the function bundle only) |
| Internal documents not published | ✓ `audit/`, `*.md`, `docs/` excluded by the allow-list *and* `.vercelignore` |
| Test scripts not published | ✓ `tests/`, `server/tests/` excluded |
| Credentials not published | ✓ `.env*`, `*.pem`, `google-service-account.json` in `.vercelignore`; `verify:dist` fails on any leak |
| Admin pages gated | ✓ 302 to login without a session; `admin/**` is not in `dist/` at all |
| Login publicly reachable | ✓ HTTP 200 without a session |
| Public pages functional | ✓ 6 pages × 7 widths in a real browser |
| API routing functional | ✓ `/api/health`, auth, members, payments, inquiries, memberships, settings, email, sms (paused), internal (inert) all mounted; unknown routes return a JSON 404 |
| Server modules available to the function | ✓ `api/index.js` loads `../server/server.js`; `includeFiles` ships `admin/**`; the function's own `node_modules` come from the root install |

**This is a build-output validation, not a deployment.** No Vercel build was run in this pass; the live deployment is unchanged and must be presumed to still expose what the audit found.

---

## 15. Exact production sequence (step 12/13) — owner actions

Order matters: secrets first, schema second, deploy last.

| # | Action | Command / place | Why |
| :--: | :--- | :--- | :--- |
| 0 | **Backup** | Google Sheets → File → Make a copy ("prod-backup-YYYYMMDD"); `git tag pre-deploy-YYYYMMDD` | Single recovery point; nothing in this plan is destructive, but a backup precedes every production step |
| 1 | **Rotate the admin password** | `npm run admin:reset-password -- <username>` (prints a generated password once; store it in a manager) | The old password was published |
| 2 | **Rotate `SESSION_SECRET`** | Vercel → Project → Settings → Environment Variables → set a ≥32-char random value (all environments) | Sessions were signed with service-account-derived material |
| 3 | **Schema dry-run** | `npm run migrate:schema` | Reads the header row only; prints the planned append |
| 4 | **Schema apply** | `npm run migrate:schema -- --apply` | Idempotent append of `advanceCredit` (and any other missing column) at the end of row 1 |
| 5 | **Verify the schema** | Open the Members sheet; confirm the header now ends with `advanceCredit` and that **no data row changed** | Proves additivity |
| 6 | **Re-verify locally** | `npm test` → 52/52; `npm run build` → 27 files; `npm run verify:dist` → OK | The artefact about to ship is the artefact that was tested |
| 7 | **Deploy** | Vercel → Deployments → promote the build from `main`, or `vercel --prod` | The only irreversible action in this list |
| 8 | **Post-deploy security checks** | `GET /api/health` → 200 JSON; `GET /admin/login.html` → 200; `GET /admin/dashboard.html` → 302; `GET /admin/` → login; `GET /audit/` → 404; `GET /.env` → 404; `GET /server/server.js` → 404; response carries the CSP with `script-src-attr 'unsafe-inline'`; sign in and confirm the dashboard renders | Proves the deploy closed SEC-01/03/04 and did not break login |
| 9 | **Smoke the money path** | Record one ₹1 test collection on a synthetic member, confirm the receipt, then **void or delete it per the owner's decision** | Proves the ledger write path works against the real sheet |
| 10 | **Rollback, if needed** | Vercel → previous deployment → Promote. Ignore the new column: every migration here is additive, so the older build runs unchanged | Recovery without data surgery |

**Data recovery (only if a write is ever wrong):** restore from the step-0 copy, then follow README §48 (backup → inspect → repair → verify). Never repair production rows by hand without a fresh backup.

---

## 16. Manual actions required from the owner

1. Rotate the production admin password (step 1) — **do not reuse any previous value**.
2. Set `SESSION_SECRET` to ≥32 random characters in Vercel, all environments (step 2).
3. Run the schema dry-run and apply (steps 3–5).
4. Decide the three business questions in §13: GST columns, deletion vs voiding, preview database. Nothing is blocked while you decide, except the corresponding reporting features.
5. Approve and perform the deployment (step 7) — **this assistant will not deploy**.
6. Decide whether to enable automatic reminder sending. If yes, set `REMINDER_AUTOMATION_ENABLED=true` + `REMINDER_CRON_TOKEN` (≥32 chars) **and** add a `crons` entry; until then automatic email stays off.
7. Confirm that SMS stays paused and that attendance/WhatsApp stay removed.
8. Supply a separate spreadsheet for previews if you want full-stack preview environments.

---

## 17. Files

**Modified (46), created (17), deleted (28) — 91 uncommitted paths, nothing staged, nothing committed, nothing pushed.**

| Category | Files |
| :--- | :--- |
| Created (source/tooling) | `server/services/finance.service.js`, `server/services/notification.service.js`, `server/utils/validation.js`, `server/routes/internal.routes.js`, `scripts/build-static.js`, `scripts/verify-dist.js`, `scripts/migrate-schema.js`, `scripts/check-tracked-credentials.js`, `tests/` (4 files), `.github/workflows/ci.yml`, `.vercelignore`, `robots.txt`, `sitemap.xml`, 3 WebP images, `audit/` |
| Modified (server) | `server/server.js`, `server/config/constants.js`, 6 controllers, `auth.middleware.js`, `email.routes.js`, `system.routes.js`, `google-sheets.service.js`, `local-file.service.js`, `server/package.json`, `server/tests/test-suite.js` |
| Modified (client) | 11 `admin/*.html`, 6 public `*.html`, `js/{main,db,data,members,plans,navigation,reminder-engine}.js`, `css/style.css` |
| Modified (project) | `README.md`, `package.json`, `vercel.json`, `.gitignore`, `scripts/{reset-admin-password,run-browser-tests}.js` |
| Deleted | 23 superseded root reports, `docs/GMAIL_SMTP_SETUP.md`, `server/data/file-db.js`, `server/routes/data.routes.js`, `server/scripts/seed.js`, `server/package-lock.json` |

Also removed from the working tree (untracked, so not in `git status`): `scratch/`, six empty `assets/images/*` directories, `docs/`.

---

## 18. Remaining risk (accepted and documented)

| # | Risk | Impact | Why it remains |
| :--: | :--- | :--- | :--- |
| 1 | No cross-instance mutual exclusion on Sheets | A simultaneous write to the same member can interleave | Google Sheets cannot lock rows; only a different database could fix this, which the mandate forbids |
| 2 | Inline `onclick` handlers, so `script-src-attr` stays `'unsafe-inline'` | A future unescaped sink would be exploitable | 48 handler attributes remain, but removing them alone buys nothing: all 17 pages also carry inline `<script>` blocks (26 total) that require `script-src 'unsafe-inline'`. Externalising those blocks and moving to nonces is a front-end re-architecture. The injection **class** is closed by `jsArg()` + 2 regression tests |
| 3 | No GST columns | Reports cannot show tax | Business decision |
| 4 | Receipts are hard-deleted | A reversal leaves no audit trail | Business decision (voiding changes report semantics) |
| 5 | No dedicated financial audit log | "Who changed this row?" is not answerable beyond `receivedBy` | Backlog; `AdminUsers` UI + audit log is item 2 |
| 6 | No admin-user management UI | Adding an administrator requires a script | Backlog item 2 |
| 7 | Single-instance write queue only | Throughput ceiling | Acceptable for one gym |
| 8 | Chrome-only browser evidence | Unproven on Safari/Firefox/mobile | No other browser available locally |
| 9 | Preview environments have no data | Previews are empty shells | Owner decision 5 |
| 10 | The live deployment is still the audited (unsafe) build | Public source/docs and unauthenticated admin pages until the deploy | Owner approval required |

---

## 19. Deliberately not done

- No deployment, no `git commit`, no `git push`, no branch operation.
- No production Google Sheets read, write or migration.
- No credential rotated — the procedure is written, not executed.
- No real email or SMS sent; the suites assert zero dispatch.
- No new paid service, framework, bundler or database engine.
- No attendance, WhatsApp or SMS reappearance.
- No test weakened, skipped or deleted to make a result green. Where a fix failed, the cause was found and fixed; nothing was papered over.

---

## 20. Reproducing this verification

```bash
npm ci                                   # root, reproducible
npm ci --prefix server
npm test                                 # 52 assertions, temp DB, stubbed email
npm run verify:tracked                   # no credential-shaped path in the Git index
npm run build                            # 27 files → dist/
npm run verify:dist                      # allow-list + leak assertion
node scripts/run-browser-tests.js        # 143 checks, 119 screenshots (needs Chrome)
```

`npm run migrate:schema` is documented in §15 as an **owner** step: without `--apply` it only reads the production header row, and that read was deliberately not performed here.

**Not executed, deliberately:** any production read or write, any real notification, any deployment, any commit or push, any credential rotation.
