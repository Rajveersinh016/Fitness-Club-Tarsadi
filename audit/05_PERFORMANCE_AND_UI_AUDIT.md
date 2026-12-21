# 05 — Performance and UI Audit

**Scope:** payload weight, request patterns, caching behaviour, rendering strategy, responsive integrity, accessibility, and UI/UX consistency.
**Honest limitation up front:** this audit did not run Lighthouse, WebPageTest or a mobile throttled profile, and did not capture fresh screenshots. Performance statements are derived from **measured file sizes** and from the **code path each page executes**, not from field measurements. Where a claim would require measurement, the finding is marked **Potential Risk** and the missing measurement is stated explicitly.

---

## Part A — Measured payload

### A.1 First-party assets (on disk, uncompressed)

| Asset | Size | Note |
|---|---|---|
| `css/admin.css` | 50.6 KB | Loaded by all 10 admin pages |
| `css/style.css` | 21.2 KB | Loaded by all 6 public pages |
| `css/responsive.css` | 14.7 KB | Media queries, separate request |
| `js/main.js` | 22.9 KB | Loaded everywhere |
| `js/db.js` | 12.1 KB | Admin only |
| `js/members.js` | 23.7 KB | Members page only |
| `js/plans.js` | 16.0 KB | Plans page only |
| `js/data.js` | 10.6 KB | Shared helpers |
| `js/reminder-engine.js` | 11.8 KB | Email/reminder pages |
| `admin/settings.html` | 30.6 KB | Includes a large inline script |
| `admin/receipts.html` | 23.0 KB | Inline script |
| `admin/member-profile.html` | 22.3 KB | Inline script |
| `admin/dashboard.html` | 21.6 KB | Inline script |
| `index.html` | 29.9 KB | Public homepage with inline styles/scripts |
| **Three images total** | **2.31 MB** | `hero_gym_studio.png` 811 KB, `facility_heavy_weights.png` 900 KB, `facility_cardio_suite.png` 781 KB |

Typical admin page first load is therefore roughly **150–200 KB of first-party CSS/JS/HTML** plus images, before any API response. On a 4G connection that is acceptable; on the 3G-class links common in smaller Indian towns it is 1–3 seconds of transfer alone. No minification, no bundling, no compression step is configured.

### A.2 Third-party

Google Fonts is the only external origin and is loaded render-blocking in the document head on every page.

### A.3 Prior responsive evidence (historical, not re-run in this audit)

`screenshots/responsive-summary.json` records a completed run of **105 checks** — 15 pages × 7 breakpoints (320, 375, 430, 768, 1024, 1366, 1920 px) — with **105 PASS, 0 horizontal overflow, 0 broken images, 0 console errors**. The corresponding 118 screenshots exist on disk.

This is genuinely good news and should be reported as such: **the responsive layout is verified and holds at 320 px**, which is unusual for a hand-written CSS project. The caveat is that the run predates the current working tree and was not repeated here.

---

## Part B — Performance findings

| ID | Title | Severity | Status |
|---|---|---|---|
| PERF-01 | Every admin page load fetches all eight worksheets | Medium | **Potential Risk** |
| PERF-02 | No minification, bundling or compression; 86 KB of CSS and 100 KB of JS served raw | Medium | Confirmed |
| PERF-03 | Three uncompressed PNGs totalling 2.31 MB on the public landing path | Medium | Confirmed |
| PERF-04 | No `srcset`, no lazy loading, no explicit image dimensions | Low | Confirmed |
| PERF-05 | Render-blocking Google Fonts request with no `preconnect` fallback strategy | Low | Confirmed |

---

### PERF-01 — Every admin page load fetches all eight worksheets

- **Category:** Scalability / latency
- **Severity:** Medium
- **Status:** **Potential Risk** — the pattern is confirmed in code; the resulting latency was **not measured** because `/api/sync/all` requires an authenticated cookie and this audit did not authenticate.
- **File / location:** `server/server.js` (`/api/sync/all`, 60/min), `server/services/database/google-sheets.service.js` `batchGetAll` (ranges `A2:Z10000` per sheet), `js/db.js` `init()`
- **Evidence (verified):** every admin page calls `GymDB.init()`, which issues one `GET /api/sync/all` that performs a `batchGetAll` over all eight worksheets with full-row ranges. The result is cached per instance for ~2 s on Vercel, then re-fetched. Nothing is paginated, nothing is filtered by page.
- **Evidence (not measured):** the actual wall-clock time of this call in production.
- **Expected:** A page fetches what it renders. The members list needs members and plans; the payments page needs payments and members; settings needs settings.
- **Actual:** All pages pull members, memberships, payments, inquiries, reminders, messages, settings and (via the same mechanism) everything else. Cost grows linearly with the gym's entire history, and every navigation between admin pages pays it again once the cache expires.
- **Root cause:** A single "load everything into memory" convenience designed when the data set was tiny.
- **Business impact:** Over time the admin console slows for everyone, and the slowest moment is the one that matters most — opening the console at the start of a shift. It also multiplies Sheets API quota consumption by the number of page navigations.
- **Recommended solution:** Add per-page sync scopes (`?include=members,memberships`) so each page requests only its sheets; keep the full sync for the dashboard only. Serve the list from the cache with a short TTL and an explicit "Refreshing…" state instead of blocking render.
- **Effort:** 1 day (server query parameter + `js/db.js` scope map + page-level declarations).
- **Regression risk:** Medium — a page that forgets to declare a dependency will render empty; the fallback must be "fetch everything" rather than "show nothing".
- **Required verification:** Instrument `/api/sync/all` with a duration log and record the baseline **before** changing anything. After the change, the members page response contains only `members` and `memberships`; every page still renders complete data; dashboard parity is confirmed by comparing counts.

---

### PERF-02 — No minification, bundling or compression

- **Category:** Transfer efficiency
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** `vercel.json` (static headers only), all sources
- **Evidence:** `admin.css` 50.6 KB, `style.css` 21.2 KB, `responsive.css` 14.7 KB and ~100 KB of JS are served verbatim. Vercel applies Brotli/Gzip at the edge, which helps, but minification and concatenation remain absent, and every page issues 5–8 separate script/style requests.
- **Expected:** Production assets are minified; related files are consolidated.
- **Actual:** Full source, with comments, served to every visitor.
- **Root cause:** No build step by deliberate design (no bundler).
- **Business impact:** Roughly 25–35 % of text-asset bytes are comments and whitespace. Combined with 6–8 round trips per page, this is the difference between a snappy console on a phone hotspot and a sluggish one.
- **Recommended solution:** You do not need a bundler. Add a one-command pre-deploy step (`npx esbuild css/*.css js/*.js --minify --outdir=dist` or `npx lightningcss`) and reference the minified files, or enable a Vercel build command that does the same. Do not introduce a framework.
- **Effort:** 3 hours.
- **Regression risk:** Low — but verify no script relies on its own filename or on declaration-order globals.
- **Required verification:** Byte counts drop by ≥20 %; every admin page loads with no console errors; the member table, plans grid and charts render identically.

---

### PERF-03 — Three uncompressed PNGs totalling 2.31 MB

- **Category:** Largest Contentful Paint
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** `assets/images/generated/hero_gym_studio.png` (811 KB), `facility_heavy_weights.png` (900 KB), `facility_cardio_suite.png` (781 KB)
- **Evidence:** measured sizes; all three are PNG, all are used as large hero/section imagery, and the gallery reuses the same three files six times.
- **Expected:** Photographic imagery is served as WebP/AVIF at the display size, typically 80–150 KB each.
- **Actual:** ~2.3 MB of PNG for three images. On a 3 MB/s connection that alone is ~0.8 s of pure transfer for the hero, before CSS, fonts and JS.
- **Root cause:** Renders were exported as PNG and never optimised.
- **Business impact:** The hero image is the first thing a prospective member sees on a phone. This is the single largest, cheapest performance win available, and it also improves the gallery (FT-04).
- **Recommended solution:** Convert to WebP at 2–3 sizes (480/960/1600 px) with `<picture>`/`srcset`, keep a JPEG fallback. Target ≤150 KB for the hero at mobile width.
- **Effort:** 2 hours.
- **Regression risk:** Low.
- **Required verification:** Chrome DevTools on a throttled "Fast 3G" profile records LCP under 2.5 s on the homepage; visual comparison at 1440 px shows no visible degradation; the gallery still displays all tiles.

---

### PERF-04 — No `srcset`, no lazy loading, no intrinsic dimensions

- **Category:** Image delivery
- **Severity:** Low
- **Status:** Confirmed
- **File / location:** `gallery.html` (the only page with `<img>` elements — 2 tags), hero sections that use CSS backgrounds
- **Evidence:** only two `<img>` tags exist project-wide and neither declares `width`/`height`, `loading="lazy"` or `srcset`. Hero imagery is applied via CSS, so it cannot be responsive-selected.
- **Expected:** Explicit dimensions to prevent layout shift; lazy loading below the fold; responsive sources.
- **Actual:** A full-size image is always downloaded and the layout can shift while it decodes.
- **Root cause:** Same as PERF-03 — images handled as decoration, not as content.
- **Business impact:** Cumulative Layout Shift on the marketing pages, which affects both perceived quality and search ranking.
- **Recommended solution:** Add `width`/`height`, `loading="lazy"` (except the hero), `decoding="async"`, and `srcset` once PERF-03 is done.
- **Effort:** 1 hour.
- **Regression risk:** Low.
- **Required verification:** Lighthouse CLS < 0.1 on the homepage and gallery; below-the-fold images are not requested until scrolled.

---

### PERF-05 — Render-blocking Google Fonts

- **Category:** Render path
- **Severity:** Low
- **Status:** Confirmed
- **File / location:** all HTML pages (font `<link>` in `<head>`)
- **Evidence:** Google Fonts is referenced in the document head without `preconnect` hints and without `font-display: swap` control on the stylesheet load, and it is the only cross-origin dependency.
- **Expected:** Font loading does not block first paint.
- **Actual:** The browser must resolve and fetch a third-party stylesheet before text renders, adding a DNS + TLS + request chain to first paint.
- **Root cause:** Standard copy-paste font embed.
- **Business impact:** Small but permanent penalty on every page view; most visible on mobile data.
- **Recommended solution:** Add `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>`, self-host the two weights actually used, and add `font-display: swap` (self-hosting removes the third-party dependency entirely and is the better fix).
- **Effort:** 1 hour.
- **Regression risk:** Low.
- **Required verification:** No third-party request in the network panel after self-hosting; first paint occurs before any network font request completes (text visible in the fallback face).

---

## Part C — UI findings

| ID | Title | Severity | Status |
|---|---|---|---|
| UI-01 | Admin page content arrives before the auth check runs | Medium | Confirmed |
| UI-02 | `sessionStorage` is treated as a source of truth for identity | Low | Confirmed |
| UI-03 | Inline styles and duplicated markup across admin pages | Low | Confirmed |

---

### UI-01 — Admin page content arrives before the auth check runs

- **Category:** Perceived security / UX
- **Severity:** Medium
- **Status:** Confirmed
- **File / location:** all 10 `admin/*.html` (`#auth-shield` element), `js/admin.js` `checkAuthSession()`
- **Evidence:** each admin page ships its full markup with an `#auth-shield` overlay. `js/admin.js` calls `GET /api/auth/me`; only on success does it remove the shield. On failure it wipes the DOM (`document.body.innerHTML = ''`) and calls `window.location.replace('login.html')`. There is also a `pageshow` handler that reloads on back-forward cache restores, and a logout handler.
- **Expected:** Unauthenticated visitors never receive admin markup (see SEC-04 for the security framing).
- **Actual:** Two visible consequences. First, the page text is present in `view-source` for anyone. Second, on a slow connection an authenticated operator sees a shield-then-reveal flip on every navigation, and on failure a flash of admin chrome before the redirect — which reads as a bug.
- **Root cause:** Authentication implemented as a client-side gate over a fully-delivered document.
- **Business impact:** Cosmetic to the operator, but it makes the login boundary feel unreliable, and it means the guard's correctness depends on a script that a network failure can prevent from running (leaving the shield permanently up, which looks like a frozen page rather than a redirect).
- **Recommended solution:** Gate at the edge (SEC-04 option a). If that is not done, add a 3-second timeout to the auth check that redirects to login with `?next=` on failure, so a failed fetch never yields a frozen shield.
- **Effort:** 6 hours (edge gate) or 30 minutes (timeout fallback).
- **Regression risk:** Low for the timeout; Medium for the edge gate.
- **Required verification:** With the API blocked in DevTools, open `admin/members.html` → within 3 seconds the browser is on `login.html` with a working message. With a valid session and throttled network, no shield flicker after the first load.

---

### UI-02 — `sessionStorage` is treated as a source of truth for identity

- **Category:** Client-side state
- **Severity:** Low
- **Status:** Confirmed
- **File / location:** `admin/login.html` (stores the user object), `js/data.js` (`getCurrentUser`, `isAuthenticated`), `js/admin.js`
- **Evidence:** on successful login the page writes a user object to `sessionStorage`; several UI decisions (showing the user's name/role) read from it. The authoritative check is still `GET /api/auth/me` in `checkAuthSession()`, so this is display state, not access control.
- **Expected:** Identity shown in the UI comes from the server, or from a copy that is refreshed and never trusted.
- **Actual:** A user can edit `sessionStorage` in DevTools and change the displayed name/role. Because nothing authorises on it, this is a cosmetic forgery, not an escalation.
- **Root cause:** Avoiding an extra request for the display name.
- **Business impact:** Only if a future feature begins trusting the stored role client-side — a realistic drift risk. Worth recording so that the boundary is explicit.
- **Recommended solution:** Populate the header from the `/api/auth/me` response that the guard already fetches, and treat `sessionStorage` as a cache of display strings only. Add a comment stating that it must never gate a feature.
- **Effort:** 30 minutes.
- **Regression risk:** Low.
- **Required verification:** Edit `sessionStorage` role to `super_admin` → the UI still hides super-admin-only actions (backup/restore) because they are driven by the server response.

---

### UI-03 — Inline styles and duplicated markup across admin pages

- **Category:** Maintainability
- **Severity:** Low
- **Status:** Confirmed
- **File / location:** all `admin/*.html` (inline `<style>` and repeated sidebar/header blocks), `js/members.js`/`plans.js` (style attributes inside template strings)
- **Evidence:** the sidebar and header markup are repeated in all 10 admin pages rather than injected by `js/sidebar.js`, which exists. Table cells carry inline `style="font-size:var(--font-xs)…"` attributes. `admin.css` is 50.6 KB partly because page-specific rules live in it while page-specific overrides live inline.
- **Expected:** Shared chrome is defined once; styling lives in the stylesheet.
- **Actual:** A change to navigation (a new item, a renamed label) must be applied in ten files, and inline styles use the design tokens inconsistently — the tokens exist and are used, which makes the exceptions harder to find.
- **Root cause:** Each page was authored independently.
- **Business impact:** Every navigation change is a 10-file edit with 10 chances to miss one, which is how sidebar inconsistency accumulated in the first place. It also inflates each page's HTML by 3–6 KB.
- **Recommended solution:** Inject the sidebar/header from a single JS partial (the `sidebar.js` loader already knows the DOM structure), and move inline styling into `admin.css` in a second pass. Do not introduce a templating engine.
- **Effort:** 1 day.
- **Regression risk:** Medium — the sidebar is the primary navigation; a partial-injection bug can leave the operator without navigation. Ship with the current markup retained as a no-JS fallback.
- **Required verification:** All 10 admin pages show an identical sidebar; adding a nav item requires editing one file; active-state highlighting and the mobile drawer still work at 375 px.

---

## Part D — Responsive and visual integrity

| Dimension | Assessment | Evidence |
|---|---|---|
| Horizontal overflow at 320 px | **Pass** | `responsive-summary.json`: 0 overflow across 105 checks |
| Broken images | **Pass** | 0 across 105 checks |
| Console errors at load | **Pass** | 0 across 105 checks |
| Mobile drawer (hamburger) | **Pass** | Recorded `drawerWorking: YES` on the pages that have it |
| Breakpoint coverage | **Strong** | 320/375/430/768/1024/1366/1920 tested |
| Visual freshness | Not re-verified | Screenshots predate the current working tree |

**Caution on interpreting this table:** these are results from a *previous* run, stored in the repository. They are credible because the artefacts (118 PNGs + a JSON report) exist and are internally consistent, but they are not a live measurement from this audit. After any CSS change, the run must be repeated.

---

## Part E — Findings summary

| Severity | Count | IDs |
|---|---|---|
| Critical | 0 | — |
| High | 0 | — |
| Medium | 4 | PERF-01 (Potential Risk), PERF-02, PERF-03, UI-01 |
| Low | 4 | PERF-04, PERF-05, UI-02, UI-03 |
| Informational | 0 | — |

Total performance/UI findings: **8** (`PERF-01…05` + `UI-01…03`).

A note on why nothing here is rated High: performance defects slow the operator down and shrink conversion, but they do not corrupt records or expose data. The serious consequences of this codebase live in `02` (exposure) and `03` (financial integrity).

**The good news worth restating:** the layout work is genuinely solid — 105/105 responsive checks passing at seven widths, with no overflow or broken assets, in a project with no CSS framework. The performance work is the opposite: nothing has ever been optimised, and the cheapest wins (image conversion, minification, per-page data scoping) have never been taken.
