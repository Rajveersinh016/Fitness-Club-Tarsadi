# 03 — Database and Financial Audit

**Scope:** Google Sheets as the system of record, the adapter that mediates it, the financial model (fees, payments, renewals, dues), and the consistency guarantees around money.
**Constraint honoured:** no writes of any kind were issued to production Sheets. All analysis is from code plus previously-existing row shapes inferred from the code's own headers.

---

## Part A — Data model as it exists in code

Eight worksheets, header-defined schema (`server/config/constants.js` lines 18–49). Column order is the schema; there is no migration mechanism — a header inserted in the middle of the array would silently shift every row's meaning.

| Sheet | ID prefix | Key columns | Notes |
|---|---|---|---|
| `Members` | `GYM` | id, memberId, name, phone, email, gender, age, bloodGroup, address, emergencyContact, planId, membership, joinDate, expiryDate, feeAmount, paidAmount, pendingAmount, feeStatus, feeDueDate, status, notes, createdAt, updatedAt | Denormalised: the member row *is* the fee ledger |
| `Memberships` | `PLN` | id, name, durationMonths, price, feeAmount, features, createdAt, updatedAt | `features` serialised as JSON text |
| `Payments` | `RCP` | id, memberId, memberName, amount, date, method, reference, plan, status, dueDate, notes, createdAt, updatedAt | `memberName` duplicated from Members |
| `Inquiries` | `INQ` | id, name, phone, email, plan, message, date, status, convertedMemberId, notes, createdAt, updatedAt | Public write path |
| `Reminders` | `REM` | id, memberId, reminderType, channel, targetDate, campaignId, status, sentAt | Dedupe key = memberId + type + targetDate + channel |
| `Messages` | `MSG` | id, recipient, subject, template, channel, status, provider, providerId, errorDetails, sentAt | Email audit log |
| `Settings` | (key) | key, value, updatedAt | Arbitrary key/value, no schema |
| `AdminUsers` | `USR` | id, username, passwordHash, role, fullName, email, status, lastLogin, createdAt, updatedAt | Contains credential material |

**Critical schema observation:** `Members` has **no** `advanceCredit` column, although `payment.controller.js` line 158 writes exactly that field. The adapter maps writes through `SHEET_HEADERS`, so the field is discarded without error (see DB-01).

---

## Part B — Database findings

| ID | Title | Severity | Status |
|---|---|---|---|
| DB-01 | `advanceCredit` is written but has no column — overpayments are silently discarded | High | Confirmed |
| DB-02 | Deletes blank rows instead of removing them; reads cap at 10 000 rows | High | Confirmed |
| DB-03 | ID generation is a read-then-increment with no locking | High | Confirmed |
| DB-04 | Row update is a full read-modify-write with no optimistic concurrency control | High | Confirmed |
| DB-05 | 2-second read cache on serverless instances can serve stale data | Medium | Confirmed |
| DB-06 | Internal `_rowNumber` field is returned to API clients | Medium | Confirmed |
| DB-07 | Restore upserts without a transaction and without validation of field types | Medium | Confirmed |
| DB-08 | No duplicate-member detection | Medium | Confirmed |
| DB-09 | Member `status` never transitions to `Expired` automatically | Medium | Confirmed |
| DB-10 | Reminder threshold setting is written but never read | Low | Confirmed |
| DB-11 | Client ships hard-coded fallback plans that can diverge from the sheet | Low | Confirmed |

---

### DB-01 — `advanceCredit` is written but has no column

- **Category:** Data loss / financial integrity
- **Severity:** High
- **Status:** Confirmed
- **File / line:** `server/controllers/payment.controller.js` line **158**; `server/config/constants.js` lines **19–24** (`SHEET_HEADERS[Members]`)
- **Evidence:**
  ```js
  // payment.controller.js:155-161
  const updatedMember = await db.update(WORKSHEETS.MEMBERS, member.id, {
    paidAmount: updatedPaid,
    pendingAmount: updatedPending,
    advanceCredit: advanceCredit > 0 ? (Number(member.advanceCredit || 0) + advanceCredit) : (member.advanceCredit || 0),
    feeStatus: newFeeStatus,
    updatedAt: now.toISOString()
  });
  ```
  `SHEET_HEADERS[WORKSHEETS.MEMBERS]` lists 23 keys and does not include `advanceCredit`. The adapter's `create` and `update` build row values with `headers.map(key => record[key])`, so a key absent from `headers` is never written and produces no error.
- **Expected:** An accepted overpayment becomes a recoverable balance (`advanceCredit`) that reduces the next renewal's dues.
- **Actual:** The credit vanishes. `pendingAmount` is clamped by `Math.max(0, totalFee - updatedPaid)`, so the member shows `paidAmount > feeAmount`, `pendingAmount = 0`, `feeStatus = Paid`, and the excess cash is represented nowhere. On renewal, `newTotalFee = oldFee + renewalFee` and `newTotalPaid = oldPaid + renewalPaid` — the arithmetic partially self-corrects at that point, but until then the ledger overstates revenue collected against dues.
- **Root cause:** The credit concept was added to the controller without a schema change; the adapter fails open on unknown keys.
- **Business impact:** Cash in the drawer does not reconcile with the member's balance. A member who pays ₹5 000 against ₹1 500 dues is recorded as having paid ₹5 000 with nothing owed, so the ₹3 500 advance is untraceable if the member asks for a refund, transfers the balance to a sibling, or disputes the renewal amount.
- **Recommended solution:** Add `advanceCredit` to `SHEET_HEADERS[Members]` (append at the end, never insert), add it to the numeric-coercion list, and consume it during renewal (`renewalPending = max(0, renewalFee - advanceCredit)` with the remainder carried forward). Alternatively reject overpayment outright and require a separate credit record — simpler and safer.
- **Effort:** 2–3 hours including a data audit of existing rows for unnoticed overpayments.
- **Regression risk:** Medium — appending a column is safe, but past overpayments are already lost; the reconciling report must be run manually.
- **Required verification:** Record a ₹5 000 payment against ₹1 500 dues with `allowCredit: true` → the Members row contains `advanceCredit = 3500` after reload from the sheet (not just in the API response). Renew that member → the credit reduces the new pending amount. `GET /api/members` → `advanceCredit` present and numeric.

---

### DB-02 — Deletes blank rows instead of removing them; reads cap at 10 000 rows

- **Category:** Storage growth / silent truncation
- **Severity:** High
- **Status:** Confirmed
- **File / line:** `server/services/database/google-sheets.service.js` `delete()` around lines **493–520** (blank-row overwrite at 509–513); `getAll` range at line **231**; `batchGetAll` ranges at line **284**; blank-row filter at line **261**
- **Evidence:** `delete` locates the row, then writes an all-empty array over it:
  ```js
  const blankRow = headers.map(() => '');
  await sheets.spreadsheets.values.update({
    range: `${sheetName}!A${rowNumber}:${endCol}${rowNumber}`,
    valueInputOption: 'RAW',
    requestBody: { values: [blankRow] }
  });
  ```
  Reads use a hard-coded range `A2:Z10000` and then drop rows without an `id`/`key` (`filter(item => Boolean(item.id || item.key))`).
- **Expected:** A deleted record stops occupying space, or at minimum the system refuses to operate beyond its readable ceiling.
- **Actual:** Deleted members, payments and inquiries leave permanent holes. The usable record count is bounded by 9 999 physical rows **including** all historical deletions, and rows beyond row 10000 are invisible with no warning.
- **Root cause:** Deleting physical rows shifts `_rowNumber` mapping for every subsequent record, so blanking was chosen to keep row indices stable. That is a legitimate constraint, but it was not paired with compaction or a ceiling guard.
- **Business impact:** For a single gym this is a slow fuse: at roughly 10 payments/day plus deletions, the Payments sheet approaches row 10 000 inside a few years. When it does, new receipts are written *below* the read range and simply stop appearing — members pay, no receipt exists, and there is no error anywhere. Deletions also inflate the sheet's size, slowing every read.
- **Recommended solution:** (1) Raise the range to cover the sheet's actual last row (`spreadsheets.values.get` with no bound, or `sheets.spreadsheets.get` to read grid properties). (2) Add a guard that logs and alerts when a sheet exceeds a configured threshold (e.g. 8 000 rows). (3) Provide a compaction script that rewrites a sheet without blank rows and verifies the row count before and after. (4) Long term, archive completed years to a separate spreadsheet.
- **Effort:** 4–6 hours for (1)+(2); 1 day for a safe compaction utility.
- **Regression risk:** High for compaction (it rewrites the whole sheet), Low for widening the read range. Compaction must be dry-run first and must run with no concurrent writers.
- **Required verification:** Create and delete a member in a test sheet, then confirm the physical row count increased while `getAll` still returns only live records. Temporarily append a record at row 10 001 and confirm it is returned after the range fix.

---

### DB-03 — ID generation is a read-then-increment with no locking

- **Category:** Concurrency / uniqueness
- **Severity:** High
- **Status:** Confirmed
- **File / line:** `server/services/database/google-sheets.service.js` `generateUniqueId()` lines **352–371**
- **Evidence:** the method calls `getAll`, scans for the highest numeric suffix matching `^PREFIX[-_]?0*(\d+)$`, and returns `max + 1`. There is no reservation, no atomic counter and no uniqueness constraint in Sheets. The `WriteQueue` at line ~? serialises writes **within one process instance** only.
- **Expected:** Identifiers are collision-free regardless of how many instances handle requests.
- **Actual:** Two concurrent requests in different serverless instances (or in the same instance if `generateUniqueId` is awaited outside the write queue, as in `payment.controller.js` line 137 followed by `db.create` at 164) read the same maximum and produce the same ID.
- **Root cause:** Generating IDs by observing current data is only safe under a single writer with a synchronous read-write.
- **Business impact:** A duplicate `GYM-000123` or `RCP-000456` breaks `getById` (first match wins), makes receipts ambiguous, and can route a payment update to the wrong member's record. Duplicate receipt IDs are exactly the failure the "receipt uniqueness" test asserts against.
- **Recommended solution:** Stop deriving IDs from data. Use a random, collision-resistant suffix (`GYM-` + 8 chars of `crypto.randomUUID()`), or maintain a counter row in the `Settings` sheet updated inside the same write queue with a read-back retry. Random IDs remove the race entirely at the cost of losing human-friendly sequence numbers; if sequencing matters, keep the number for display and add an internal UUID as the true key.
- **Effort:** 2–3 hours plus a migration decision for existing IDs.
- **Regression risk:** Medium — any code that parses or sorts IDs numerically (CSV exports, reports) must be checked.
- **Required verification:** Fire 20 concurrent member creations against a test sheet → 20 distinct IDs. Confirm `getById` returns exactly one record per ID. Confirm receipts still sort sensibly in the UI.

---

### DB-04 — Row update is a full read-modify-write with no optimistic concurrency control

- **Category:** Lost update
- **Severity:** High
- **Status:** Confirmed
- **File / line:** `server/services/database/google-sheets.service.js` `update()` lines **452–491** (row write at 482)
- **Evidence:** `update` reads the whole sheet, merges `updateData` into the located record, rebuilds the **entire row** from `SHEET_HEADERS` order, and writes it with `valueInputOption: 'USER_ENTERED'`. No ETag, no `If-Match`, no version column, no read-back verification.
- **Expected:** A write either wins cleanly or fails with a conflict the caller can retry.
- **Actual:** Last writer wins for the whole row. A payment landing while a profile edit is open silently reverts the payment's `paidAmount` (or the profile change), because the second writer's snapshot predates the first.
- **Root cause:** Spreadsheets offer no row-level transactions; the adapter emulates update without emulating isolation.
- **Business impact:** A member pays and, seconds later, the same member's plan is edited on another tab — the payment disappears from the balance while the `Payments` row still exists. The resulting state is not merely stale, it is contradictory, and there is no audit trail showing which write won.
- **Recommended solution:** Add an `updatedAt` (or `rev`) precondition: read the row, then re-read just that row immediately before writing and abort with 409 if it changed. Enable Google Sheets' own optimistic control if available on the plan. Never write the full row — write only changed cells (`A1`-notation per column) so unrelated columns are untouched.
- **Effort:** 4–6 hours.
- **Regression risk:** Medium — partial-cell writes must recompute the end column correctly (`String.fromCharCode(64 + headers.length)` currently breaks past column Z, i.e. beyond 26 columns).
- **Required verification:** With two clients, open the same member; save a plan change in A and a payment in B within one second → one succeeds, the other receives 409 (or both succeed without losing either field). Confirm `paidAmount` and `membership` both persist.

---

### DB-05 — 2-second read cache on serverless instances

- **Category:** Consistency window
- **Severity:** Medium
- **Status:** Confirmed
- **File / line:** `server/services/database/google-sheets.service.js` constructor (`CACHE_TTL_MS`: 60 000 locally, ~2 000 on Vercel), `clearCache` on every write
- **Evidence:** cache TTL is environment-dependent; writes clear the cache **for the writing instance only**. A second instance keeps serving its 2-second-old snapshot, and `/api/sync/all` (60/min limit) can serve a cached payload.
- **Expected:** A client that has just written sees its own write on the next read.
- **Actual:** Read-your-own-write holds only when the read lands on the same instance that performed the write.
- **Root cause:** Per-process cache with no shared invalidation.
- **Business impact:** Within a 2-second window, the duplicate-payment guard (which reads the Payments sheet) can miss a simultaneous payment, and the admin table can momentarily show pre-payment balances. Low frequency, high annoyance, and it weakens the duplicate guards that exist elsewhere.
- **Recommended solution:** Do not cache `Payments` and `Members` for the write path; or key the cache by a global version stamp stored in `Settings` and compare it before serving. Alternatively accept the window but bypass the cache for the duplicate-guard reads.
- **Effort:** 1–2 hours.
- **Regression risk:** Low; may increase Sheets quota consumption slightly.
- **Required verification:** Two instances (local + tunnel) record payments on the same member within 1 second → both are rejected/accepted consistently and the final `paidAmount` equals the sum.

---

### DB-06 — Internal `_rowNumber` field returned to clients

- **Category:** Internal detail leakage
- **Severity:** Medium
- **Status:** Confirmed
- **File / line:** `google-sheets.service.js` line **236** (`const item = { _rowNumber: index + 2 }`)
- **Evidence:** `_rowNumber` is attached to every record and included in the JSON returned by `getAll` and `batchGetAll`, therefore by `/api/sync/all` and every list endpoint.
- **Expected:** Physical storage offsets are an implementation detail.
- **Actual:** Every client receives the exact spreadsheet row of every record, and the field is also persisted into `_store` and can be echoed back in writes (where it is silently dropped, since it is not a header).
- **Root cause:** Convenience for the update path, never stripped on the way out.
- **Business impact:** Reveals record counts including deletions (gaps in numbering), reveals that the store is a spreadsheet, and invites client code to depend on an internal.
- **Recommended solution:** Strip `_rowNumber` in the API layer, or use a non-enumerable symbol internally.
- **Effort:** 30 minutes.
- **Regression risk:** Low — but verify no admin page reads `_rowNumber`. (A grep shows none does.)
- **Required verification:** `GET /api/members` → no `_rowNumber` key anywhere in the payload; all admin tables still render.

---

### DB-07 — Restore upserts without a transaction or type validation

- **Category:** Data integrity / recovery
- **Severity:** Medium
- **Status:** Confirmed
- **File / line:** `server/routes/system.routes.js` `POST /restore` lines **99–140**
- **Evidence:** the handler validates only that the payload is an object keyed by worksheet name (`validSheets` set), then iterates and upserts each item by `id`/`key`, counting successes. There is no pre-validation of field types, no dry run, no snapshot-before-restore and no rollback on mid-way failure.
- **Expected:** Restore is all-or-nothing, or at least reversible.
- **Actual:** A malformed or truncated backup partially overwrites live data and leaves the system in a mixed state with a success message that reports only per-sheet counts.
- **Root cause:** Restore was written as a convenience for the operator, not as a disaster-recovery procedure.
- **Business impact:** The one tool the operator will reach for after a mistake is itself the most dangerous operation in the system. A partial restore can resurrect deleted members while leaving payments half-applied.
- **Recommended solution:** Before writing, always export the current state to a timestamped file (automatic safety backup). Validate every row against `SHEET_HEADERS` types. Write to a staging range or a temporary copy of the spreadsheet, verify counts, then swap. Require an explicit confirmation token in the request body.
- **Effort:** 1 day.
- **Regression risk:** High — this is the recovery path; it must be rehearsed on a copy before it is trusted.
- **Required verification:** Rehearse on a duplicate spreadsheet: restore a known backup, confirm row counts per sheet, confirm a deliberately corrupted row is rejected before any write occurs, and confirm the automatic pre-restore snapshot exists.

---

### DB-08 — No duplicate-member detection

- **Category:** Data quality
- **Severity:** Medium
- **Status:** Confirmed
- **File / line:** `server/controllers/member.controller.js` `create` (lines ~80–190); no uniqueness check on `phone` or `email`
- **Evidence:** creation validates field formats and resolves a plan, then inserts. Nothing queries for an existing member with the same phone. `inquiry.convert` does perform a duplicate check, which proves the pattern exists elsewhere but was not applied to direct creation.
- **Expected:** Phone is a natural key in a single-gym context; a second member with the same number should at least prompt confirmation.
- **Actual:** Double-clicking "Save", retrying after a timeout, or a member re-registering produces two records with distinct IDs and split payment history.
- **Root cause:** No unique constraint possible in Sheets and no application-level guard.
- **Business impact:** Dues are recorded against a member who is not the one paying; reminders go to a stale record; reports double-count. Front-desk staff are likely to hit this on a slow connection.
- **Recommended solution:** Warn-and-confirm on same phone (return 409 with `code: 'POSSIBLE_DUPLICATE'` and require `confirmDuplicate: true`), plus a "merge members" utility that moves payments and deletes the loser.
- **Effort:** 2 hours for the guard; 1 day for merge.
- **Regression risk:** Low for the guard; High for merge.
- **Required verification:** Create two members with the same phone → second returns 409 unless confirmed. Confirmed creation succeeds. Merge moves all `Payments` rows and leaves one member.

---

### DB-09 — Member `status` never transitions to `Expired`

- **Category:** State management
- **Severity:** Medium
- **Status:** Confirmed
- **File / line:** `server/controllers/member.controller.js` (`status` set only at create/renew), `js/data.js` `getDashboardStats` and `getDaysUntilExpiry`
- **Evidence:** `status` is written as `Active` on create and on renew, and can be set by the update endpoint (SEC-07). No job, cron or request path changes it when `expiryDate` passes. The dashboard derives "expired" from the date at render time; the stored field stays `Active`.
- **Expected:** Stored status reflects reality, so exports, filters and API consumers see the truth.
- **Actual:** Only the dashboard and a few UI badges compute expiry on the fly. CSV exports, the members filter (`status=Active`) and any future integration report expired members as active.
- **Root cause:** Derived state stored redundantly and then not maintained.
- **Business impact:** The owner's exported member list overstates the active base — directly relevant to decisions about capacity, plan pricing and follow-up campaigns.
- **Recommended solution:** Either make `status` derived everywhere (remove the stored field from filters) or add a lazily-triggered reconciliation on read (`getAll` for Members normalises status against `expiryDate` before returning) plus a daily scheduled function.
- **Effort:** 3 hours.
- **Regression risk:** Medium — a wrong normalisation could expire the whole roster; test on a copy.
- **Required verification:** Set a member's `expiryDate` to yesterday → after any read, `status` is `Expired` and `GET /api/members?status=Active` excludes them; a CSV export agrees with the dashboard count.

---

### DB-10 — Reminder threshold setting is written but never read

- **Category:** Dead configuration
- **Severity:** Low
- **Status:** Confirmed
- **File / line:** `admin/settings.html` line **319** (`GymDB.settings.update({ reminderThresholdDays: Number(remDays) })`); `js/reminder-engine.js` (no threshold logic at all)
- **Evidence:** a project-wide search for `reminderThresholdDays` returns exactly **one** occurrence — the write. `reminderRules`, `feeDueDays` and `expiringDays` appear **nowhere**. `calculateEligibleFeeReminders` filters purely on `feeStatus === 'Pending' || 'Overdue'` (line 42).
- **Expected:** The value saved on the Settings page governs when reminders are considered due.
- **Actual:** The setting is stored in the `Settings` sheet and has no effect. Reminders are "due" whenever the fee status is Pending/Overdue, with no day logic.
- **Root cause:** The settings UI was built ahead of the engine logic and never connected.
- **Business impact:** The operator sets "remind 7 days before due" and nothing changes — a silent product failure that erodes trust in the reminder feature.
- **Recommended solution:** Implement threshold evaluation in the engine (`daysUntilDue <= threshold`), or remove the control from the Settings page and state the actual behaviour ("reminders are generated for any member with Pending or Overdue fees").
- **Effort:** 2 hours either way.
- **Regression risk:** Low.
- **Required verification:** Set the threshold to 3 → the eligible list contains only members due within 3 days. Or, if removed, the Settings page no longer shows the control and the reminder screen explains its rule.

---

### DB-11 — Client ships hard-coded fallback plans

- **Category:** Data consistency
- **Severity:** Low
- **Status:** Confirmed
- **File / line:** `js/db.js` lines **21–26**
- **Evidence:** `_store.memberships` is pre-populated with Monthly ₹1 500 / Quarterly ₹4 000 / Half-Yearly ₹7 500 / Annual ₹13 000 using ids `monthly`, `quarterly`, `halfyearly`, `annual`.
- **Expected:** Plans come from the database only.
- **Actual:** Before the first successful sync, and permanently if the `Memberships` sheet is empty, the UI shows these four plans. If the sheet contains different plans, the fallback is replaced — but if the sheet is empty because initialization failed, the operator sees plausible prices that are not stored anywhere.
- **Root cause:** Seeding convenience inside the client.
- **Business impact:** A new member can be registered against a plan that does not exist in the database, producing a `planId` that later fails to resolve, and an expiry computed from a hard-coded duration.
- **Recommended solution:** Move seed data to `scripts/initialize-google-sheet.js` (it already exists) and start the client with an empty array plus an explicit "no plans configured" state (`plans.js` already renders one).
- **Effort:** 1 hour.
- **Regression risk:** Low.
- **Required verification:** Empty the Memberships sheet → the admin shows "No Membership Plans Configured" and member creation requires a plan before saving.

---

## Part C — Financial findings

| ID | Title | Severity | Status |
|---|---|---|---|
| FIN-01 | Member balance is written before the receipt row | High | Confirmed |
| FIN-02 | Accepted overpayment credit is not persisted (see DB-01) | High | Confirmed |
| FIN-03 | Renewal accumulates lifetime totals instead of per-cycle ledgers | Medium | Confirmed |
| FIN-04 | Dashboard revenue chart always reports zero pending | Medium | Confirmed |
| FIN-05 | Month-end expiry overflow and UTC date shift | Medium | Confirmed |
| FIN-06 | Partial payments are excluded from fee reminders | Medium | Confirmed |
| FIN-07 | Voided payment leaves reusable reference and stale `dueDate` | Low | Confirmed |
| FIN-08 | No tax, invoice number or per-cycle due date in the payments ledger | Low | Confirmed |

---

### FIN-01 — Member balance is written before the receipt row

- **Category:** Transactional consistency
- **Severity:** High
- **Status:** Confirmed
- **File / line:** `server/controllers/payment.controller.js` lines **155–161** (member update) then **164–177** (`db.create` payment); the same ordering exists in `member.controller.js` lines **300–310** then **316–329** for renewals
- **Evidence:**
  ```js
  // 4. Update member record in database
  const updatedMember = await db.update(WORKSHEETS.MEMBERS, member.id, { paidAmount: ... });
  // 3. Create payment record        <-- numbering also out of order
  const newPayment = await db.create(WORKSHEETS.PAYMENTS, { ... });
  ```
  Two sequential network calls to the Sheets API with no compensation on failure.
- **Expected:** Either the receipt exists and the balance reflects it, or neither happened.
- **Actual:** If `db.create` fails (quota, 429, network, validation) after the member update succeeded, the member's balance is permanently incremented with no receipt. A retry then increments it again. The reverse (receipt without balance) cannot occur, so the failure is always in the direction of "member thinks they are paid, ledger shows more money than receipts".
- **Root cause:** No idempotency key, no compensation/rollback, and the write order chosen so the visible balance updates first.
- **Business impact:** This is the most likely money bug in the system because it needs only a transient Google API failure on the second call. The owner's totals will exceed the sum of receipts, with no record of which transactions caused it. It also makes the duplicate guards unreliable, since a retry looks like a new payment.
- **Recommended solution:** Invert the order — create the payment row first (with the receipt ID already reserved), then update the member balance, and on failure of the second step mark the payment `status: 'Unapplied'` and retry reconciliation. Add an `idempotencyKey` derived from `memberId + amount + clientTimestamp` and reject repeats. Add a reconciliation job that recomputes `paidAmount` from the `Payments` sheet and reports drift.
- **Effort:** 4–6 hours plus a one-time reconciliation report.
- **Regression risk:** Medium — reconciliation changes what the UI shows for historical members; run it in report-only mode first.
- **Required verification:** Simulate a failure on the payment write (stub or network block) → the member balance must be unchanged. Then record a normal payment → both rows exist and `paidAmount` equals the sum of that member's payments. Run reconciliation → zero drift across all members.

---

### FIN-02 — Accepted overpayment credit is not persisted

- **Category:** Receivable loss
- **Severity:** High
- **Status:** Confirmed
- **File / line:** as DB-01
- **Evidence / expected / actual / root cause / impact / solution / effort / risk:** see DB-01. Recorded here separately because the *control* consequence differs: DB-01 is a schema gap, FIN-02 is the resulting accounting error. `allowCredit: true` returns 201 to the client and the excess is gone.
- **Verification:** identical to DB-01.

---

### FIN-03 — Renewal accumulates lifetime totals instead of per-cycle ledgers

- **Category:** Financial reporting
- **Severity:** Medium
- **Status:** Confirmed
- **File / line:** `server/controllers/member.controller.js` lines **291–293**
- **Evidence:**
  ```js
  const newTotalFee = (Number(member.feeAmount) || 0) + renewalFee;
  const newTotalPaid = (Number(member.paidAmount) || 0) + renewalPaid;
  const newPending = Math.max(0, newTotalFee - newTotalPaid);
  ```
  Every renewal adds to the member's `feeAmount` and `paidAmount`. They are lifetime counters, not cycle balances.
- **Expected:** Each membership cycle carries its own fee, amount paid and due date; the current cycle's balance is what the dashboard reports.
- **Actual:** After three annual renewals, a member shows `feeAmount = 39 000` and `paidAmount = 39 000`. The dashboard's pending total for that member is 0 — correct — but any question of the form "what did this member owe in 2026 and did they pay it?" cannot be answered from the member row. The `Payments` rows do hold the truth, but nothing reconciles them to the member row, and FIN-01 can make the two disagree.
- **Root cause:** Denormalising the ledger onto the member row with cumulative semantics.
- **Business impact:** Year-over-year revenue reporting is unreliable; a partially paid renewal is indistinguishable from a fully paid previous cycle that carried a shortfall; the owner cannot tell whether a member is "paid up" or "paid up in aggregate".
- **Recommended solution:** Keep `feeAmount`/`paidAmount` as *current cycle* values; on renewal, archive the previous cycle into a `MembershipCycles` sheet (or rely on `Payments` grouped by `cycleId`) and reset the counters. Add `cycleStart`/`cycleEnd` to Members and `cycleId` to Payments.
- **Effort:** 1 day plus a backfill decision for existing members.
- **Regression risk:** High — every screen that shows fees reads these fields; ship with a migration that preserves current displayed values.
- **Required verification:** Renew a fully paid member → `feeAmount` resets to the new plan price and `paidAmount` starts at the new payment. The archived cycle row exists. The dashboard "pending" for that member is unchanged before and after renewal if fully paid.

---

### FIN-04 — Dashboard revenue chart always reports zero pending

- **Category:** Reporting accuracy
- **Severity:** Medium
- **Status:** Confirmed
- **File / line:** `js/data.js` `getRevenueData` (pending value hard-coded to 0 per month bucket)
- **Evidence:** the function builds monthly collected amounts from payments and assigns `pending: 0` unconditionally. `getDashboardStats` separately computes a real `pendingAmount`, so the KPI card and the chart disagree.
- **Expected:** The chart's pending series reflects outstanding dues.
- **Actual:** The chart shows a flat zero pending series even when the KPI card above it shows a large outstanding balance.
- **Root cause:** Pending dues are not time-bucketed anywhere, so the series had no source.
- **Business impact:** The most visible financial visual in the product systematically understates receivables. An owner reading the chart concludes collections are perfect.
- **Recommended solution:** Bucket outstanding dues by `feeDueDate` month (including overdue in the current bucket) and feed the series; label it clearly as "outstanding as of".
- **Effort:** 2 hours.
- **Regression risk:** Low.
- **Required verification:** With at least one Overdue member, the chart's pending bar for the current month is non-zero and equals the sum of that member's pending amount.

---

### FIN-05 — Month-end expiry overflow and UTC date shift

- **Category:** Date arithmetic
- **Severity:** Medium
- **Status:** Confirmed
- **File / line:** `server/controllers/member.controller.js` lines **121–136** (creation) and **283–288** (renewal); `js/data.js` `getTodayDate` (`toISOString`) vs `getDaysUntilExpiry` (local midnight)
- **Evidence (two distinct defects):**
  1. **Month overflow.** `new Date('2026-01-31')` parses as UTC midnight, then `d.setMonth(d.getMonth() + 1)` rolls 31 January into 3 March (February has no 31st). A monthly plan joined on 31 January therefore expires on 3 March — three days of free membership and a shifted renewal anchor that persists for every subsequent cycle.
  2. **UTC day boundary.** `now.toISOString().split('T')[0]` yields the **UTC** date. In IST (UTC+5:30) any join, payment, renewal or reminder issued between 00:00 and 05:29 local time is stamped with the previous calendar day. `getDaysUntilExpiry` meanwhile computes from local midnight, so "days left" and "expiry date" disagree around the boundary.
- **Expected:** Expiry lands on the same day-of-month (or the last valid day of the target month), and all business dates use one timezone — the gym's.
- **Actual:** Expiry drifts forward on month-end and dates are one day behind for the first five and a half hours of every IST day.
- **Root cause:** `setMonth` overflow is unchecked, and `toISOString()` was used as a cheap "today" formatter without considering timezone.
- **Business impact:** Direct revenue leakage (free days per month-end member), incorrect "expired today" states, and payment dates that do not match the cash register at opening time — which matters when reconciling a day's takings.
- **Recommended solution:** Centralise date helpers on the server: format using `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' })` (yields `YYYY-MM-DD`), and add months by clamping the day (`day = Math.min(day, daysInTargetMonth)`). Reuse one helper on the client instead of two different implementations.
- **Effort:** 3–4 hours including a scan for all `toISOString().split('T')[0]` occurrences.
- **Regression risk:** Medium — existing expiry dates are already drifted; do not recompute history, only apply correct logic going forward.
- **Required verification:** Join a member on 31 Jan with a 1-month plan → expiry is 28/29 Feb, not 3 March. Create a payment at 02:00 IST → `date` equals the local calendar date. A member expiring today shows `0 days` and `Expired` consistently in the table, the badge and the CSV.

---

### FIN-06 — Partial payments are excluded from fee reminders

- **Category:** Collection workflow
- **Severity:** Medium
- **Status:** Confirmed
- **File / line:** `js/reminder-engine.js` line **42**
- **Evidence:** `allMembers.filter(m => m.feeStatus === 'Pending' || m.feeStatus === 'Overdue')` — `Partial` is not included. `getPendingFees` in `js/data.js` *does* include Partial, so the two views disagree.
- **Expected:** Anyone with an outstanding balance is a reminder candidate.
- **Actual:** A member who paid ₹1 000 of ₹4 000 appears in the pending-fees report but is never emailed a reminder, because their status is `Partial`.
- **Root cause:** The filter enumerates two of the three unpaid statuses.
- **Business impact:** The largest outstanding balances (partially paid plans) are exactly the ones the reminder system cannot reach. This is the single cheapest revenue-recovery fix in the audit.
- **Recommended solution:** Filter on `pendingAmount > 0` rather than on status enumeration, so future statuses are covered automatically.
- **Effort:** 20 minutes.
- **Regression risk:** Low — the eligible list grows; test that dedupe still prevents double-sends.
- **Required verification:** A member with `feeStatus = Partial` and `pendingAmount > 0` appears in the eligible list and receives one email; a second run on the same day is deduped as `alreadySent`.

---

### FIN-07 — Voided payment leaves a reusable reference and stale `dueDate`

- **Category:** Ledger hygiene
- **Severity:** Low
- **Status:** Confirmed
- **File / line:** `server/controllers/payment.controller.js` `delete` (lines ~300–330) and `create` duplicate guards (lines 93–121); `dueDate` column exists in `SHEET_HEADERS[Payments]` but is never populated by `create`
- **Evidence:** deleting a payment blanks the row, so its `reference` is no longer visible to the reference-duplicate guard. The `dueDate` column is declared but `create` never sets it, so per-installment due dates cannot be recorded.
- **Expected:** Reference uniqueness survives deletion (or the reference is archived), and the ledger can express "this payment was for dues due on date X".
- **Actual:** A deleted receipt's reference can be re-entered freely, and there is no per-payment due date to age receivables against.
- **Root cause:** Void-by-blanking plus an unused schema column.
- **Business impact:** Low today; it blocks ageing reports (0–30/31–60/60+ days overdue) that a gym owner will eventually want.
- **Recommended solution:** Mark payments `status: 'Void'` instead of blanking, keep the reference in the guard's scan, and set `dueDate` from the member's `feeDueDate` at creation.
- **Effort:** 2 hours.
- **Regression risk:** Low; the payments list must hide or label Void rows.
- **Required verification:** Delete a payment → the row remains with `status = Void`, totals exclude it, and re-entering its reference is rejected with 409.

---

### FIN-08 — No tax, invoice number or per-cycle due date

- **Category:** Compliance readiness
- **Severity:** Low
- **Status:** Confirmed
- **File / line:** `server/config/constants.js` lines 28–31 (Payments schema)
- **Evidence:** the Payments schema has `id` (RCP-…), `amount`, `method`, `reference`, `plan`, `status`, `dueDate`, `notes`. There is no GST rate, tax amount, invoice series, place of supply or customer tax identifier.
- **Expected:** For a gym in Gujarat, receipts are typically enough below the GST threshold — but if turnover crosses the registration limit, invoices must carry GSTIN and tax breakdown.
- **Actual:** The ledger cannot produce a compliant tax invoice without recomputation.
- **Root cause:** The product models a receipt, not an invoice.
- **Business impact:** No impact today at typical single-gym turnover; it becomes a blocking issue at the ₹20 lakh services threshold, at which point historical data cannot be retrofitted with tax breakdowns.
- **Recommended solution:** Record intent now: add `taxRate`/`taxAmount`/`invoiceNo` columns (append-only) even if always 0/blank, so future activation does not require a schema shift.
- **Effort:** 1 hour (schema only).
- **Regression risk:** Low.
- **Required verification:** A new payment row contains the new columns (blank or 0) and existing receipts still render.

---

## Part D — Data-integrity summary

| Question | Answer from evidence |
|---|---|
| Can the same receipt ID exist twice? | Yes, under concurrent creation (DB-03) |
| Can a member's balance disagree with their receipts? | Yes, three ways: FIN-01 (ordering), FIN-02 (credit dropped), SEC-07 (direct field edit) |
| Is there a single source of truth for money? | Intended: `Payments`. Actual: `Members.paidAmount` is displayed and exported, and nothing reconciles the two |
| Can data be silently lost? | Yes: over 10 000 physical rows (DB-02), and via lost updates (DB-04) |
| Is deletion reversible? | No — rows are blanked in place with no archive |
| Is there any audit trail of edits? | Only `updatedAt` on the row being written; no before/after values, no actor recorded |

The last row is worth emphasis: **no write records who performed it.** With multiple staff accounts (roles exist), no action can be attributed. If accountability matters to the owner, an `AuditLog` worksheet (actor, action, sheet, recordId, before, after, at) is a prerequisite, and it is cheap to add at the controller boundary.
