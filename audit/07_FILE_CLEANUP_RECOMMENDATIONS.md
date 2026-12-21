# 07 — File Cleanup Recommendations

**Important:** this report **recommends**; it does not perform. No file was deleted, moved, renamed or ignored during this audit. Every item below is a proposal for the owner to approve.

The governing insight is that **cleanup here is not primarily about disk space — it is about what the deployment publishes.** `server/`, `scripts/`, `docs/` and the 24 root markdown reports are all inside the public web root today (SEC-01/SEC-03). Removing them from the *repository* or from the *web root* is a security fix; shrinking the repository is a secondary benefit.

Working-tree size excluding `node_modules`: roughly **1.3 MB of code and content** (now ~11 MB including the untracked `screenshots/` and the new `audit/`). There is no meaningful storage problem here. There is an exposure problem.

---

## 1. Current state, verified

| Path | In `git HEAD`? | Reachable on the live site? | Notes |
|---|---|---|---|
| `server/**` (39 files) | Yes | **Yes — HTTP 200 verified** | Application backend |
| `scripts/**` (14 files) | Yes | **Yes — HTTP 200 verified** | Operational CLIs |
| `docs/GMAIL_SMTP_SETUP.md` | Yes | **Yes — HTTP 200 verified** | Setup guide |
| Root `*.md` (24 files, ~350 KB) | Yes | **Yes — `ENVIRONMENT_VARIABLES.md` verified 200** | Historical reports |
| `data/test-users.example.json` | Yes | **Yes — HTTP 200 verified** | Placeholder content only, no credentials |
| `data/db.json`, `data/sessions.json`, migration backups | No (gitignored) | **No — 404 verified** | Local only |
| `.qoder/**` (128 files) | **No** (staged only) | No | Would publish on the next commit |
| `screenshots/**` (118 PNG, 5.8 MB) | No (gitignored, untracked) | No | Local QA evidence |
| `.env` | No | No | Correct |
| `server/config/google-service-account.json` | No | **No — 404 verified** | Correct |
| `audit/**` (10 files) | No (new) | No | Created by this audit |

---

## 2. Tier 0 — Remove from the published web root (highest value, no data loss)

These are **not deletions**. They are "stop serving this" actions. Nothing is lost; the files stay in the repository for development.

| Path | Rationale | Risk if left | Recommended action |
|---|---|---|---|
| `server/**` | Backend source, including `tests/test-suite.js` with a production credential | **Critical** (SEC-01, SEC-02) | Excluded by hosting config, or by moving the public site into `public/` and setting `outputDirectory` |
| `scripts/**` | 14 CLIs including `clean-database.js`, `create-admin.js`, `prepare-client-demo.js` | **High** — invites misuse and reveals internal operations | Same as above |
| `docs/**` | Setup guide naming the gym's mailbox and infrastructure | Medium | Same, or fold the content into the Settings page (FT-07) |
| 24 root `*.md` | Project history, `ENVIRONMENT_VARIABLES.md` with real IDs (SEC-03) | **High** for the env doc; Low for the rest | Same, and consolidate into `README.md` + `audit/` |
| `data/test-users.example.json` | Placeholder data, but proves the "everything is public" boundary | Low | Move under `server/` or exclude |

**Acceptance criterion for Tier 0:** `GET /server/server.js`, `/scripts/create-admin.js`, `/docs/GMAIL_SMTP_SETUP.md`, `/ENVIRONMENT_VARIABLES.md` all return 404 while `/api/health` still returns `HEALTHY` and every page still loads its CSS/JS.

---

## 3. Tier 1 — Safe deletions from the repository

Each item was checked for inbound references during this audit. "Safe" means *no runtime code depends on it*; the owner should still confirm the documents have no personal value.

| # | Path | Size | Evidence it is unreferenced | Recommendation | Risk |
|---|---|---|---|---|---|
| 1 | `docs/GMAIL_SMTP_SETUP.md` | 3 KB | Read in full; content duplicated by `README.md` §11 and `audit/06` §4. Only inbound link is the dead link in `admin/settings.html` (FT-07) | Delete the file **and** fix the Settings link (or inline the guide) | **None** |
| 2 | 24 root `*.md` reports | ~350 KB | `README.md` (the current handbook) supersedes them; no HTML/JS references any of them; several make claims contradicted by this audit (`PROJECT_AUDIT_REPORT.md`, `FINAL_PRODUCTION_READINESS.md`, `PRE_LAUNCH_CHECKLIST.md`, `TESTING_REPORT.md`) | Delete, **except** `README.md`. Keep `MASTER_PROJECT_DOCUMENTATION.md` only if you want a second long-form doc — otherwise its content is in `README.md` | Low |
| 3 | `data/test-users.example.json` | 1 KB | Not read by any script (the seed scripts define their own fixtures) | Delete, or move to `server/tests/fixtures/` | None |
| 4 | `scripts/remove-attendance-sheet.js` | 3.1 KB | One-shot migration; attendance was removed from the system (no `attendance.html`, no attendance route, no attendance sheet in `constants.js`) | Delete — the job is done and cannot recur | None |
| 5 | `scripts/prepare-client-demo.js` | 14.9 KB | Demo-data seeding against a live spreadsheet; no caller | **Quarantine, do not delete** — move to `scripts/archive/` and add a loud header explaining it writes to production | Medium (it is genuinely dangerous, but it may still be wanted) |
| 6 | `scripts/clean-database.js` | 8.2 KB | Destructive maintenance CLI; no caller | **Quarantine** in `scripts/archive/` with a confirmation-prompt guard. Do not delete: it may be the only recovery tool after a bad import | High if ever run by mistake |
| 7 | `screenshots/**` | 5.8 MB | gitignored and untracked; used as *historical* evidence in `05` §A.3 | Optional: keep locally, or delete once you have re-run the responsive capture. It is not deployed either way | None |
| 8 | `.qoder/**` | 128 files | Staged only, not in `HEAD` | `git rm -r --cached .qoder` + add to `.gitignore` (keep on disk) | None |

**Do not delete** the old reports until you have read `README.md` once from top to bottom — the reports contain the *reasoning* behind some decisions (e.g. why attendance was removed, why MSG91 is paused) that the README only summarises.

---

## 4. Tier 2 — Code-level review candidates (do not delete without per-item verification)

| # | Item | Finding of this audit | Recommendation |
|---|---|---|---|
| 1 | `js/members.js` (23.7 KB) | Loaded by exactly one page (`admin/members.html`) — that is by design, not dead code | **Keep.** Candidate for lazy loading only if PERF-02 is addressed |
| 2 | `js/plans.js` (16.0 KB) | Loaded by 2 pages | **Keep** |
| 3 | `js/navigation.js`, `js/sidebar.js` | 5 and 2 references | **Keep**, and use `sidebar.js` to remove the duplicated markup (UI-03) |
| 4 | `js/reminder-engine.js` | 4 references; contains the unreachable `MEMBERSHIP_EXPIRY` path (FT-03) | **Keep the file; decide the fate of the expiry path** (wire or remove) |
| 5 | `scripts/test-advanced-security.js`, `test-audit.js`, `verify-all-security.js`, `verify-live-crud.js` | All POST against the live API — they are the reason `scripts/` is dangerous to publish | **Keep, move to `scripts/verify/`**, and require an explicit `--target` argument that refuses the production origin |
| 6 | `scripts/run-browser-tests.js` | Produces `screenshots/responsive-summary.json` — the evidence base for `05` §A.3 | **Keep**; it is the only way to repeat the responsive verification |
| 7 | All 10 `admin/*.html` | Every page is referenced by the sidebar (0 orphan pages; `attendance.html` no longer exists) | **Keep** — no orphans found |
| 8 | All 3 CSS files | `responsive.css` is referenced by all pages | **Keep** |
| 9 | `api/index.js` + `vercel.json` | Both essential | **Keep** |

**Verified absent (good):** no `attendance` page, route, sheet header or sidebar entry survives anywhere; no orphan admin page; no JS file with zero references; no broken static `src`/`href`.

---

## 5. Tier 3 — Files that must never be removed

Listed explicitly so that a future cleanup pass does not repeat the near-miss of deleting `docs/` and leaving an inbound link:

- `server/**` — every file (routes are all mounted; the three dead modules were already removed in the previous cleanup and the tree now has 9 route files, all wired)
- `js/**` — all 10 files are referenced
- `css/**` — all 3 files are referenced
- `admin/**` — all 10 pages are referenced by the sidebar
- `*.html` at root — the six public pages
- `assets/images/**` — the only three images that exist; deleting one breaks the hero or the gallery
- `api/index.js`, `vercel.json`, `package.json`, `package-lock.json`
- `.env.example`

---

## 6. Recommended execution order

| Step | Action | Time | Why first |
|---|---|---|---|
| 1 | `git rm -r --cached .qoder` + add `.qoder/` to `.gitignore` | 5 min | Prevents the exposure getting worse on the next commit |
| 2 | Exclude `server/`, `scripts/`, `docs/`, `*.md`, `data/` from the web root (Tier 0) | 1–2 h | Removes both Critical findings (SEC-01, SEC-02 delivery) |
| 3 | Rotate the admin password and remove the literals from `test-suite.js` | 30 min | Independent of step 2 and cannot wait |
| 4 | Delete Tier 1 items 1, 3, 4 and fix the `docs/` link in Settings | 30 min | Low risk, immediately reduces confusion |
| 5 | Delete the 20 superseded root `.md` reports | 15 min | Reduces the deployed surface and the chance of an operator trusting a stale report |
| 6 | Quarantine items 5 and 6 into `scripts/archive/` with guards | 30 min | Reduces the chance of an accidental destructive run |
| 7 | Delete `screenshots/` **after** re-running `scripts/run-browser-tests.js` | 20 min | Keeps the responsive evidence current |

**Total: approximately 4 hours**, of which only step 3 is urgent and only steps 2–3 touch security.

---

## 7. What cleanup will *not* fix

Worth stating plainly, because file hygiene can feel like progress:

- Deleting files does not fix FIN-01 (write ordering), DB-01 (`advanceCredit`), DB-03 (ID races) or DB-04 (lost updates). Those are code changes in `02`/`03`.
- Excluding `server/` from the web root does not fix SEC-04 if the admin pages remain client-side gated.
- Deleting the 24 reports does not fix DM-01…DM-07; the wrong claims live in `README.md`, `admin/settings.html` and `ENVIRONMENT_VARIABLES.md` and must be *corrected*, not just deleted.

Cleanup removes the single most embarrassing class of finding (a public source tree with a password in it) in about two hours. It does not make the system financially trustworthy.
