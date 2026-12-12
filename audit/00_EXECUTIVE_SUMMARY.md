# 00 — Executive Summary

**Project:** J3 Fitness Studio — Gym Management System (`G:\Fitness Club Gym`)
**Live deployment audited read-only:** `https://fitness-club-tarsadi.vercel.app`
**Audit date:** 2026-12-12
**Audit type:** Static code review + configuration review + read-only HTTP probes
**Auditor constraint set:** audit-only, no source modification, no deletion, no dependency/env changes, no deployment, no git operations, no writes to production Google Sheets, no real emails/SMS.

---

## 1. Scope Statement

This audit inspected the repository working tree, the Express backend, the vanilla-JS frontend, the Google Sheets data layer, the email/reminder subsystems, and the Vercel deployment configuration. Every finding below is traceable to a file, a line, or an HTTP response recorded in `09_TEST_EXECUTION_LOG.md`.

**Nothing was changed.** No application file, environment variable, dependency, deployment, or production data row was modified. The only files created are the ten reports in `audit/`.

---

## 2. Verdict

> **The system is functionally usable as a single-gym operations tool, but it is not ready to be trusted as an authoritative financial record, and it currently leaks internal source files and a production admin credential from the public deployment.**

Three independent problems drive that verdict:

1. **Deployment exposure.** The Vercel project publishes the repository root as static files. Express security middleware never runs for static requests, so `/server/**`, `/scripts/**`, root `*.md` documents and `/admin/*.html` are all downloadable without authentication. One of those files (`server/tests/test-suite.js`) contains a plaintext production administrator password.
2. **Financial integrity.** Overpayments are accepted and then silently discarded (`advanceCredit` has no column in the `Members` sheet). A payment is written to the member balance **before** the receipt row is created, so a mid-flight failure produces a member who appears paid with no receipt. Membership renewals accumulate lifetime totals instead of creating per-cycle ledgers.
3. **Operational blind spots.** Membership expiry reminders are documented and coded but unreachable from the UI. The "Reminder Thresholds" setting on the Settings page writes a key that no code reads. Public marketing pages never load data from the database, so plan prices edited in the admin console never reach the public website.

---

## 3. Assessed Risk Level by Area

| Area | Level | Basis |
|---|---|---|
| Public deployment exposure | **Critical** | Source, tests and credential-bearing file served with HTTP 200 |
| Credential hygiene | **Critical** | Plaintext production admin password inside a publicly downloadable file |
| Authentication design | High | Solid JWT/bcrypt/lockout design, but no server-side page guard and no session invalidation on deactivate/password-change |
| Authorization (RBAC) | High | Roles exist and are enforced on routers, but mass-assignment lets a manager edit `paidAmount`/`feeStatus` directly |
| Data layer correctness | High | Row blanking, lost updates, cross-instance ID collisions, 10 000-row ceiling |
| Financial correctness | High | `advanceCredit` dropped, write-ordering, cumulative renewals |
| Functional completeness | Medium | Core CRUD works; expiry reminders, public site data binding, gallery uniqueness are incomplete |
| Performance | Medium | Full-sheet sync per admin page load; 2.3 MB unoptimized images; no minification; immutable 1-year cache without hashes |
| Documentation accuracy | Medium | 7 documented claims contradicted by the code (see `01`, section 9) |
| Test safety | Medium | The only test suite writes to production Sheets and hard-codes a production password |

*Levels are auditor judgement derived from the evidence in this report set. No numeric "score" is asserted, because no controlled test environment exists to measure one.*

---

## 4. Findings Count

| Severity | Count |
|---|---|
| Critical | 2 |
| High | 11 |
| Medium | 28 |
| Low | 17 |
| Informational | 2 |
| **Total unique findings** | **60** |

By evidence status:

| Status | Count |
|---|---|
| Confirmed (code/config/HTTP evidence) | 56 |
| Potential Risk (condition-dependent) | 4 — SEC-05, SEC-15, PERF-01, DEP-06 |
| Documentation Mismatch (separate series) | 7 — DM-01 … DM-07 |
| Not Tested | see `04_FUNCTIONAL_TEST_REPORT.md`, section 5 |

---

## 5. Top Five Issues

| # | ID | Issue | Why it matters now |
|---|---|---|---|
| 1 | **SEC-01** | Vercel serves the repository root; `/server/server.js`, `/server/tests/test-suite.js`, `/scripts/create-admin.js`, `/ENVIRONMENT_VARIABLES.md` return HTTP 200 without auth | Anyone with the URL can read the backend source, the test suite and the deployment runbook |
| 2 | **SEC-02** | `server/tests/test-suite.js` lines 141 and 151 contain a plaintext production administrator password, and that file is publicly downloadable (SEC-01) | Full administrative takeover of the live system, including member PII and financial records |
| 3 | **SEC-04** | All ten `/admin/*.html` pages are served before any authentication; auth is enforced only in client-side JavaScript | Page structure, field names, internal paths and security copy are exposed; the `auth-shield` is cosmetic, not a control |
| 4 | **FIN-01 / DB-01** | Payment flow writes the member balance update before the receipt row, and the accepted overpayment field has no column in the `Members` sheet | Two independent ways for cash received to disagree with the ledger |
| 5 | **FT-01 / FT-03** | Public pages render hard-coded plan data, and the expiry-reminder path (`MEMBERSHIP_EXPIRY`) has no UI or route trigger | The marketing site can show stale prices; no member is ever warned before their membership lapses |

---

## 6. Recommended Implementation Order

| Phase | Window | Content |
|---|---|---|
| **P0 — Same day** | 1–2 hours | SEC-02 (rotate password, purge literal), SEC-01 (`.vercelignore` / hosting boundary), SEC-03 (unpublish env doc) |
| **P1 — This week** | 1–2 days | SEC-04 (server-side admin gate or accept + harden), SEC-06 (session invalidation), DB-01 + FIN-01 (financial write order), SEC-12 (exclude hashes from backup) |
| **P2 — Next sprint** | 3–5 days | DB-02/03/04 (delete, ID generation, lost update), FIN-02/03/04, SEC-07/08/10/11, DB-09, FT-01/FT-03 |
| **P3 — Backlog** | as capacity allows | PERF series, SEO/a11y (FT-05/06), DEP-03 CI, DB-10/11, DM corrections |

Full sequenced roadmap with effort and regression risk: `08_PRIORITIZED_FIX_ROADMAP.md`.

---

## 7. Production Readiness Assessment

**Ready for:** daily front-desk operation by a single trusted operator — member registration, plan management, payment capture, receipt email, inquiry conversion, CSV export.

**Not ready for:**
- Acting as the book of record for money (FIN-01, FIN-02, FIN-03, DB-01).
- Exposure to the public internet in its current form (SEC-01 … SEC-04).
- Multi-staff use with differentiated trust (SEC-06, SEC-07).
- Any promise of reliable renewal/expiry communication (FT-02, FT-03).

**Evidence for this assessment:** live `/api/health` returned `{"status":"healthy","database":"HEALTHY","provider":"GOOGLE_SHEETS"}` at audit time, and the backend loads cleanly (`node --check` on `server/server.js`, `require('./server/server')` succeeded). The system genuinely runs; the risk is in what it exposes and how it records money, not in whether it boots.

---

## 8. Constraint Compliance

| Constraint | Status |
|---|---|
| No source modification | Complied — 0 files edited |
| No files deleted/renamed/moved | Complied |
| No dependency changes | Complied — no install/uninstall |
| No environment changes | Complied |
| No deployment | Complied |
| No git operations | Complied |
| No production Sheets writes | Complied — read-only GET requests only |
| No real email/SMS | Complied — email endpoints never invoked |
| No destructive scripts run | Complied — `server/tests/test-suite.js` deliberately **not** executed |
| Credentials never reproduced in reports | Complied — secrets referenced by location, never by value |
| Files created only inside `audit/` | Complied — 10 files |
| Findings not fabricated | Complied — every finding has a file/line or HTTP citation |

---

## 9. Report Index

| File | Contents |
|---|---|
| `00_EXECUTIVE_SUMMARY.md` | This document |
| `01_COMPLETE_PROJECT_AUDIT.md` | Architecture, module-by-module review, documentation mismatches |
| `02_SECURITY_AUDIT.md` | SEC-01 … SEC-19 |
| `03_DATABASE_AND_FINANCIAL_AUDIT.md` | DB-01 … DB-11, FIN-01 … FIN-08 |
| `04_FUNCTIONAL_TEST_REPORT.md` | Test matrix, what ran, what was intentionally skipped |
| `05_PERFORMANCE_AND_UI_AUDIT.md` | PERF-01 … PERF-05, UI-01 … UI-03 |
| `06_DEPLOYMENT_AUDIT.md` | DEP-01 … DEP-06, hosting topology, env surface |
| `07_FILE_CLEANUP_RECOMMENDATIONS.md` | Deletion candidates with risk levels (nothing deleted) |
| `08_PRIORITIZED_FIX_ROADMAP.md` | Sequenced fix plan with effort and verification |
| `09_TEST_EXECUTION_LOG.md` | Every command and probe executed, with raw outcomes |

---

**Status: audit complete. No fixes applied. Awaiting approval before any change is made.**
