# 08 — Prioritized Fix Roadmap

**Purpose:** convert 60 findings into an ordered, decision-complete work plan.
**Rule of ordering:** a fix moves earlier if it (a) removes an active exposure, (b) prevents money from being recorded wrongly, or (c) is a prerequisite for a later fix. Effort and risk are always worth stating; severity alone is not an ordering.
**Nothing in this document has been implemented.** Every item requires the owner's approval.

---

## 1. The four phases at a glance

| Phase | Theme | Wall-clock | Findings closed | Gate to proceed |
|---|---|---|---|---|
| **P0 — Bleed stop** | The live site publishes a working admin password | 2–3 hours | 3 (2 Critical + 1 High) | Old password fails; blocked paths return 404; `/api/health` healthy |
| **P1 — Trust the numbers** | Money can be recorded wrongly and sessions outlive offboarding | 1.5–2 days | 6 High + 2 Medium | Payment write order inverted; no ledger drift on a test copy; deactivated user gets 401 |
| **P2 — Correctness & exposure** | Data layer races, XSS, RBAC, feature gaps | 4–6 days | 8 High/Medium clusters | Test spreadsheet exists; reconciliation report clean; XSS payload inert |
| **P3 — Hardening & polish** | Performance, SEO, docs, CI, a11y | ongoing | remainder | none — ship incrementally |

---

## 2. Phase P0 — Bleed stop (do today)

| Order | ID | Action | Effort | Risk | Verification |
|---|---|---|---|---|---|
| 1 | **SEC-02** | Rotate the production administrator password with `scripts/reset-admin-password.js`; replace the two literals in `server/tests/test-suite.js` with `process.env.TEST_ADMIN_PASSWORD` and skip when unset | 30 min | None | Old password rejected at `/api/auth/login`; new password accepted; `grep` finds no literal |
| 2 | **SEC-01** | Stop serving `server/`, `scripts/`, `docs/`, `*.md`, `data/` — via hosting deny rules now, `public/` + `outputDirectory` as the durable fix | 1–2 h | Medium (paths) | All blocked paths 404; all 16 pages still load CSS/JS/images; `/api/health` healthy |
| 3 | **SEC-03** | Remove `ENVIRONMENT_VARIABLES.md` and `VERCEL_DEPLOYMENT_GUIDE.md` from the published set; redact the real spreadsheet ID / service-account email / any password in the repository copies | 20 min | None | Both URLs 404; repository copies contain no real identifiers |

**Why this ordering inside P0:** rotation is independent of hosting and protects the credential even if the hosting change is delayed by a day. Do not bundle the two — a failed deploy must not delay the password change.

**P0 also recommended, 5 minutes:** `git rm -r --cached .qoder` + add `.qoder/` to `.gitignore` (SEC-18). It costs nothing and prevents the exposure widening on the next commit.

**Do not do in P0:** restructure the whole repository. Deny rules close the hole; the `public/` migration can happen in P2 with proper testing. Do not delete the old `.md` reports here either — that is 07's Tier 1, and deleting documentation mid-incident removes context.

---

## 3. Phase P1 — Trust the numbers (this week)

### 3.1 Financial integrity (highest value in the audit)

| Order | ID | Action | Effort | Risk | Verification |
|---|---|---|---|---|---|
| 4 | **DB-01 + FIN-02** | Add `advanceCredit` to `SHEET_HEADERS[Members]` (append, never insert) and to the numeric-coercion list; consume it on renewal; OR reject overpayment outright | 3 h | Medium | Overpayment persists after reload; renewal consumes the credit |
| 5 | **FIN-01** | Invert the write order: create the payment row first, then update the member; on second-step failure mark `Unapplied` and retry; add an idempotency key | 5 h | Medium | Simulated failure leaves the balance unchanged; a retry does not double-count |
| 6 | **FIN-06** | Change the reminder filter from status enumeration to `pendingAmount > 0` | 20 min | Low | A `Partial` member appears in the eligible list; dedupe still holds |
| 7 | **DB-10** | Either implement threshold evaluation or remove the Settings control | 2 h | Low | Setting has an observable effect, or no longer exists |
| 8 | **FIN-04** | Bucket outstanding dues by due-date month and feed the revenue chart | 2 h | Low | Chart pending is non-zero when an Overdue member exists |

**Ordering note:** DB-01 before FIN-01 because the credit column changes the shape of the member write that FIN-01 reorders. Doing them together in one change is acceptable and probably faster — but write the reconciliation report first (§3.3).

### 3.2 Session and authorization

| Order | ID | Action | Effort | Risk | Verification |
|---|---|---|---|---|---|
| 9 | **SEC-06** | Add `tokenVersion` (or `passwordChangedAt`) to `AdminUsers`; embed it in the JWT; reject stale tokens; bump on password change and deactivation | 4 h | Medium (logs everyone out) | Client B gets 401 after client A changes the password; a deactivated user gets 401 |
| 10 | **SEC-07** | Per-controller field allow-lists; financial columns writable only by the payment/renewal workflow; reject `memberId` on payment update | 3 h | Medium (forms post full objects) | `{"paidAmount":0}` rejected/ignored; normal edits still save; `memberId` reassignment rejected |
| 11 | **SEC-12** | Exclude `AdminUsers` from `/api/backup`, or project only non-secret columns | 30 min | Low | Backup JSON contains no `passwordHash` |

### 3.3 Prerequisites that make everything else verifiable

| Order | ID | Action | Effort | Risk |
|---|---|---|---|---|
| 12 | **DEP-02** | Create a duplicate spreadsheet; add a `TEST_` spreadsheet-ID override that refuses to run against the production ID; externalise test credentials | 1 day | Low |
| 13 | **new** | Write a reconciliation report script: for every member, recompute `paidAmount` from `Payments` and list drift. **Run it before and after P1.** | 3 h | Low |

**Gate for P1:** the reconciliation report shows zero drift on the test copy after a full create → pay → partial → overpay → renew → void cycle, and `/api/health` is healthy in production.

---

## 4. Phase P2 — Correctness and exposure (next sprint)

### 4.1 Data layer

| ID | Action | Effort | Risk |
|---|---|---|---|
| **DB-02** | Remove the `A2:Z10000` ceiling (read the actual last row); add a row-count alert; provide an optional compaction utility with a dry run | 1 day | High for compaction |
| **DB-03** | Replace max-scan ID generation with a random/UUID suffix or a counter row under a lock | 4 h | Medium |
| **DB-04** | Write only changed cells; add a re-read precondition and return 409 on conflict; fix the `String.fromCharCode` end-column for >26 columns | 6 h | Medium |
| **DB-05** | Bypass the cache for duplicate-guard reads; or version the cache | 2 h | Low |
| **DB-06** | Strip `_rowNumber` from API responses | 30 min | Low |
| **DB-07** | Automatic pre-restore snapshot, field validation, confirmation token, rehearsal on a copy | 1 day | High |
| **DB-08** | Same-phone duplicate warning with `confirmDuplicate`; optional merge utility | 2 h + 1 day | Low / High for merge |
| **DB-09** | Normalise `status` against `expiryDate` on read, plus a daily scheduled normaliser | 3 h | Medium |
| **DB-11** | Remove client-side seed plans; rely on `Memberships` + the empty state | 1 h | Low |

### 4.2 Security hardening

| ID | Action | Effort | Risk |
|---|---|---|---|
| **SEC-04** | Edge gate for `/admin/*` (preferred) or strip sensitive copy and stop calling it authentication | 6 h / 1 h | Medium |
| **SEC-08 + SEC-09** | Escape the three sites; rebuild `showToast` on `textContent` | 2 h | Low |
| **SEC-10** | Server-rendered templates on `/api/email/send`; single-recipient limit; per-actor quota | 4 h | Medium |
| **SEC-11** | Cap bulk recipients at 100; add a dedicated limiter and a daily counter; add `preview: true` | 2 h | Low |
| **SEC-05 + SEC-14** | Mandatory `SESSION_SECRET` ≥ 32 chars; delete the derivation branch; add to `.env.example` | 30 min | Medium on deploy |
| **SEC-13** | Neutralise `= + - @` in CSV cells | 20 min | Low |
| **SEC-15** | Document the CSRF decision (or add double-submit tokens if subdomains appear) | 10 min | Low |
| **SEC-17** | Persist failed-attempt counters on the `AdminUsers` row | 3 h | Medium |
| **SEC-19** | Generic error messages + `errorId`; full detail to logs only | 2 h | Low |
| **SEC-16** | Add a document-scope CSP to `vercel.json` | 1 h | Low |
| **SEC-18** | Unstage `.qoder` | 5 min | None |

### 4.3 Feature gaps

| ID | Action | Effort | Risk |
|---|---|---|---|
| **FT-01** | Public pages read plans/settings from a public endpoint (or publish `GET /api/public/plans`); static markup becomes the fallback | 4 h | Medium |
| **FT-02 + FT-03** | Wire `MEMBERSHIP_EXPIRY` to a "send renewal reminders" action on the expiring list; or delete the templates | 3 h | Low |
| **FIN-03** | Per-cycle ledger (`cycleId`, reset counters on renewal, archive the previous cycle) | 1 day | High |
| **FIN-05** | Timezone-correct date formatting (`Asia/Kolkata`) and day-clamped month addition | 4 h | Medium |
| **FT-04** | Replace gallery placeholders with real photographs | 2 h + photography | Low |

### 4.4 Deployment

| ID | Action | Effort | Risk |
|---|---|---|---|
| **DEP-01** | Single dependency list; `functions.maxDuration`; predeploy validation script | 3 h | Medium |
| **DEP-03** | One CI workflow: `node --check` → ESLint → test suite | 4 h | Low |
| **DEP-04** | Reduce static `max-age` to 300 + `must-revalidate` (or hash filenames) | 30 min | Low |
| **DEP-05** | Idempotent env sync; never auto-generate `SESSION_SECRET`; `--dry-run` | 2 h | Low |
| **DEP-06** | Preview-scope credentials pointing at the copy spreadsheet | 1 h | Low |

---

## 5. Phase P3 — Hardening and polish (backlog, incrementally)

| ID | Action | Effort |
|---|---|---|
| **PERF-01** | Per-page sync scopes; instrument duration before/after | 1 day |
| **PERF-02** | Minify CSS/JS at deploy time (no framework) | 3 h |
| **PERF-03** | Convert the three PNGs to WebP at 2–3 sizes | 2 h |
| **PERF-04** | `srcset`, `loading="lazy"`, intrinsic dimensions | 1 h |
| **PERF-05** | Self-host fonts, or `preconnect` + `swap` | 1 h |
| **UI-01** | Auth-check timeout so a failed fetch never freezes the shield | 30 min |
| **UI-02** | Populate identity from `/api/auth/me`; document that `sessionStorage` never gates | 30 min |
| **UI-03** | Inject sidebar/header from one partial; move inline styles into `admin.css` | 1 day |
| **FT-05** | `og:`/`twitter:` tags, `robots.txt`, `sitemap.xml`, `LocalBusiness` JSON-LD | 2 h |
| **FT-06** | Replace 35 inline handlers with delegated listeners (enables a real CSP) | 2 days |
| **FT-07** | Restore or inline the Gmail setup guide | 1 h |
| **FT-08** | Correct the SMS documentation | 30 min |
| **FIN-07** | Void instead of blank; populate `dueDate` | 2 h |
| **FIN-08** | Add `taxRate`/`taxAmount`/`invoiceNo` columns (empty for now) | 1 h |
| **DB-10/11** | see P1/P2 | — |

### Documentation mismatch corrections (do alongside the related fix, not before)

| ID | Correction |
|---|---|
| DM-01 | `README.md` §19.8 — public pages do **not** call `/api/sync/all`; correct after FT-01 |
| DM-02 | `admin/settings.html` — remove "server-side session stores"; sessions are JWTs (fix in P2 with SEC-06) |
| DM-03 | `admin/settings.html` — the database is Google Sheets, not `data/db.json` |
| DM-04 | `admin/settings.html` — remove "Biometric Integration — Connected"; no such integration exists |
| DM-05 | `README.md` — expiry reminders are unreachable until FT-02/FT-03 are done |
| DM-06 | `admin/settings.html` — dead link to `docs/GMAIL_SMTP_SETUP.md` |
| DM-07 | `.env.example` — add `SESSION_SECRET` and `GOOGLE_PRIVATE_KEY` |

---

## 6. Master finding register (all 60, with phase assignment)

| ID | Severity | Status | Phase | Owner action |
|---|---|---|---|---|
| SEC-01 | Critical | Confirmed | P0 | Deny public access to source tree |
| SEC-02 | Critical | Confirmed | P0 | Rotate password; remove literals |
| SEC-03 | High | Confirmed | P0 | Unpublish env/deploy docs |
| SEC-04 | High | Confirmed | P2 | Edge gate or accept + harden |
| SEC-05 | Medium | Potential Risk | P2 | Mandatory `SESSION_SECRET` |
| SEC-06 | High | Confirmed | P1 | Token versioning |
| SEC-07 | Medium | Confirmed | P1 | Field allow-lists |
| SEC-08 | Medium | Confirmed | P2 | Escape 3 sites |
| SEC-09 | Medium | Confirmed | P2 | `textContent` toast |
| SEC-10 | Medium | Confirmed | P2 | Server-owned email body |
| SEC-11 | Medium | Confirmed | P2 | Recipient cap + limiter |
| SEC-12 | Medium | Confirmed | P1 | Exclude hashes from backup |
| SEC-13 | Low | Confirmed | P2 | CSV formula guard |
| SEC-14 | Low | Confirmed | P2 | 32-char minimum |
| SEC-15 | Low | Potential Risk | P2 | Document CSRF decision |
| SEC-16 | Info | Confirmed | P3 | Document-scope CSP |
| SEC-17 | Low | Confirmed | P2 | Persist attempt counters |
| SEC-18 | Info | Confirmed | P0 | Unstage `.qoder` |
| SEC-19 | Low | Confirmed | P2 | Generic errors + `errorId` |
| DB-01 | High | Confirmed | P1 | Add `advanceCredit` column |
| DB-02 | High | Confirmed | P2 | Remove row ceiling; compaction |
| DB-03 | High | Confirmed | P2 | Race-free IDs |
| DB-04 | High | Confirmed | P2 | Optimistic concurrency |
| DB-05 | Medium | Confirmed | P2 | Bypass cache for guards |
| DB-06 | Medium | Confirmed | P2 | Strip `_rowNumber` |
| DB-07 | Medium | Confirmed | P2 | Safe restore |
| DB-08 | Medium | Confirmed | P2 | Duplicate warn + merge |
| DB-09 | Medium | Confirmed | P2 | Normalise status |
| DB-10 | Low | Confirmed | P1 | Threshold read or remove |
| DB-11 | Low | Confirmed | P2 | Remove client seeds |
| FIN-01 | High | Confirmed | P1 | Invert write order + idempotency |
| FIN-02 | High | Confirmed | P1 | Persist credit |
| FIN-03 | Medium | Confirmed | P2 | Per-cycle ledger |
| FIN-04 | Medium | Confirmed | P1 | Real pending series |
| FIN-05 | Medium | Confirmed | P2 | Timezone + month clamp |
| FIN-06 | Medium | Confirmed | P1 | `pendingAmount > 0` |
| FIN-07 | Low | Confirmed | P3 | Void semantics |
| FIN-08 | Low | Confirmed | P3 | Tax columns placeholder |
| FT-01 | High | Confirmed | P2 | Public reads plans |
| FT-02 | Medium | Confirmed | P2 | Expiry reminder action |
| FT-03 | Medium | Confirmed | P2 | Wire or delete expiry templates |
| FT-04 | Medium | Confirmed | P2 | Real gallery images |
| FT-05 | Low | Confirmed | P3 | OG/robots/sitemap/JSON-LD |
| FT-06 | Low | Confirmed | P3 | Delegated handlers |
| FT-07 | Low | Confirmed | P3 | Fix dead doc link |
| FT-08 | Low | Confirmed | P3 | Correct SMS docs |
| DEP-01 | High | Confirmed | P2 | One manifest + function limits |
| DEP-02 | Medium | Confirmed | P1 | Safe test suite |
| DEP-03 | Medium | Confirmed | P2 | CI pipeline |
| DEP-04 | Medium | Confirmed | P2 | Cache correctness |
| DEP-05 | Medium | Confirmed | P2 | Idempotent env sync |
| DEP-06 | Low | Potential Risk | P2 | Preview env parity |
| PERF-01 | Medium | Potential Risk | P3 | Per-page sync |
| PERF-02 | Medium | Confirmed | P3 | Minify assets |
| PERF-03 | Medium | Confirmed | P3 | Convert images |
| PERF-04 | Low | Confirmed | P3 | Responsive images |
| PERF-05 | Low | Confirmed | P3 | Font strategy |
| UI-01 | Medium | Confirmed | P3 | Auth timeout |
| UI-02 | Low | Confirmed | P3 | Identity from server |
| UI-03 | Low | Confirmed | P3 | Single sidebar partial |

**Reconciliation:** 2 Critical + 11 High + 28 Medium + 17 Low + 2 Informational = **60**. All 60 appear exactly once above.

---

## 7. Effort roll-up

| Phase | Engineering effort | Calendar (one part-time developer) |
|---|---|---|
| P0 | 3–4 h | Same day |
| P1 | 2.5–3 days (including the reconciliation script and the test-spreadsheet setup) | 1 week |
| P2 | 9–12 days | 3–4 weeks |
| P3 | 8–10 days | opportunistic |
| **Total** | **≈ 4–5 weeks of focused work** | |

The P0+P1 slice — about **three days** — removes both Critical findings and the two mechanisms most likely to destroy financial trust. If nothing else is done, do that.

---

## 8. Explicitly not recommended (avoid these temptations)

| Temptation | Why it is the wrong move right now |
|---|---|
| Migrate to PostgreSQL/MySQL | The data layer's problems are *usage* problems (row blanking, no concurrency control, no ledger), not storage-engine problems. A migration first would reproduce the same bugs on a slower timeline while doubling the work |
| Add a payment gateway (Razorpay/UPI) | Automating a ledger that can silently lose a credit (DB-01) and double-count a retry (FIN-01) multiplies the error rate. Fix the ledger first |
| Reintroduce attendance tracking | Deliberately removed; there is no remaining trace in code, routes, headers or navigation. Adding it back is a product decision, not a fix |
| Reintroduce WhatsApp | Explicitly removed. Email is the only live channel and it is not fully hardened yet (SEC-10, SEC-11) |
| Introduce React/Vue/a bundler | The vanilla architecture is not the source of any finding in this audit. A rewrite would discard working behaviour and reintroduce these same defects in a new shape |
| Rewrite the Google Sheets layer entirely | The adapter is competent. DB-02/03/04 are four focused fixes inside it, not a rewrite |
| Delete the old reports before rotating the password | The password is in a *deployed, publicly readable* file. Cleanup that does not touch deployment changes nothing about exposure |

---

## 9. Definition of done, per phase

**P0 done when:** the old admin password is rejected; `/server/tests/test-suite.js`, `/scripts/create-admin.js`, `/ENVIRONMENT_VARIABLES.md`, `/docs/GMAIL_SMTP_SETUP.md` all return 404 on the production URL; `/api/health` returns `HEALTHY`; all 16 pages load with correct CSS/JS/images.

**P1 done when:** an overpayment survives a reload as `advanceCredit`; a simulated failure on the receipt write leaves the member balance untouched; a retry does not double-count; a `Partial` member receives a reminder; a deactivated user's next API call returns 401; the reconciliation report is clean on a full test cycle.

**P2 done when:** 20 concurrent creations produce 20 unique IDs; two simultaneous writers cannot lose each other's fields; a `<img onerror>` member name renders as inert text in reports/members/toast; a backup contains no password hash; the public site shows the price set in the admin console; `/admin/members.html` is not reachable without a session (or the sensitive copy is gone and the decision is documented).

**P3 done when:** it is done — these are improvements, not obligations.
