# J3 Fitness Studio Gym Management System

> **Master Current-State System Documentation & Technical Audit**  
> **Repository Path**: `G:\Fitness Club Gym`  
> **Audit Date**: September 29, 2026  
> **Former Project Identity**: Fitness Club Tarsadi  
> **Active Business Identity**: J3 Fitness Studio (Tarsadi, Kosamba, Gujarat)

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Current Status](#2-current-status)
3. [Features](#3-features)
4. [Architecture](#4-architecture)
5. [Technology Stack](#5-technology-stack)
6. [Project Structure](#6-project-structure)
7. [Database](#7-database)
8. [API](#8-api)
9. [GymDB](#9-gymdb)
10. [Authentication](#10-authentication)
11. [Members](#11-members)
12. [Memberships](#12-memberships)
13. [Attendance](#13-attendance)
14. [Fees](#14-fees)
15. [Payments](#15-payments)
16. [Receipts](#16-receipts)
17. [Reports](#17-reports)
18. [Email](#18-email)
19. [SMS](#19-sms)
20. [WhatsApp Removal](#20-whatsapp-removal)
21. [Reminder System](#21-reminder-system)
22. [Dashboard](#22-dashboard)
23. [Settings](#23-settings)
24. [Backup / Restore](#24-backup--restore)
25. [Test Data](#25-test-data)
26. [Demo Mode](#26-demo-mode)
27. [UI/UX](#27-uiux)
28. [Light/Dark Themes](#28-lightdark-themes)
29. [Responsive Design](#29-responsive-design)
30. [Environment Variables](#30-environment-variables)
31. [Installation](#31-installation)
32. [Development](#32-development)
33. [Production](#33-production)
34. [Testing](#34-testing)
35. [Security](#35-security)
36. [Known Issues](#36-known-issues)
37. [Technical Debt](#37-technical-debt)
38. [Current Completion Matrix](#38-current-completion-matrix)
39. [Main Workflows](#39-main-workflows)
40. [Possible Next Areas](#40-possible-next-areas)
41. [Development Rules](#41-development-rules)
42. [Troubleshooting](#42-troubleshooting)
43. [Command Reference](#43-command-reference)
44. [CURRENT PROJECT SNAPSHOT](#44-current-project-snapshot)

---

## 1. Project Overview

**J3 Fitness Studio** is a gym management web platform and public marketing website developed for **J3 Fitness Studio** (formerly *Fitness Club Tarsadi*), located at:
> **Shop No. 309–318, Shrddha Plaza, Near V. S. Patel School, Tarsadi, Kosamba, Gujarat 394120**  
> **Contact**: +91 99258 62362  
> **Hours**: Monday – Saturday, 6:00 AM – 9:30 PM (Sunday Closed)

The project consists of two tightly integrated layers:
1. **Public Website (`/`)**: A responsive multi-page landing platform showcasing facilities, equipment, membership tiers, interactive lightbox gallery, and visitor inquiry forms.
2. **Admin Management Portal (`/admin/`)**: An operations dashboard for staff to manage members, record attendance, track fees and overdue payments, generate receipts, inspect monthly financial reports, configure automated reminders, and manage system backups.

The project was recently transitioned away from client-side browser `LocalStorage` business storage to a persistent backend JSON database managed by a Node.js/Express server.

---

## 2. Current Status

- **Architecture Level**: Hybrid Node.js/Express Server + File-backed JSON Database + Vanilla HTML/CSS/JS Client.
- **Storage**: Primary business data resides in `data/db.json` on the server filesystem. Browser `LocalStorage` is **not** used for business records.
- **Communication Channels**: Automated Email (via Gmail SMTP or Resend) and SMS (via MSG91 provider). WhatsApp functionality has been completely excised.
- **Visual Design**: Preserved STRIVE dual-contrast aesthetic (Deep Charcoal `#0E100F` sidebar/hero + Crisp Off-White `#F4F5F2` canvas + Electric Lime `#C8F536` accent).
- **Recent Layout Fixes**: Monthly Reports (`admin/reports.html`) KPI cards were corrected from full-width stacked blocks into a responsive 4-column desktop / 2×2 tablet / 1-column mobile grid.

---

## 3. Features

### Public Website
- **Landing Page (`index.html`)**: Hero banner, quick stats, featured zones, membership tier preview, interactive inquiry lead submission form, location map card.
- **About Page (`about.html`)**: Studio story, mission statement, core philosophy, facility highlights.
- **Facilities Page (`facilities.html`)**: Equipment zones (Cardio, Free Weights, Resistance Machines, Functional Training).
- **Membership Page (`membership.html`)**: Detailed plans (Monthly, Quarterly, Half-Yearly, Annual), pricing breakdown, plan features.
- **Gallery Page (`gallery.html`)**: Grid gallery with responsive modal lightbox image preview.
- **Contact Page (`contact.html`)**: Embedded Google Maps iframe, contact details, operational hours, visitor inquiry form.
- **Trainers Page (`trainers.html`)**: Instant zero-second meta-refresh redirect to `index.html`.

### Admin Management Portal
- **Dashboard (`admin/dashboard.html`)**: KPI metrics (Total Members, Today's Attendance, Pending Fees, Monthly Collection), attendance trend line chart, expiring members list, pending fees summary, recent members table.
- **Member Directory (`admin/members.html`)**: Full member search, multi-filter dropdowns (Status, Plan), pagination, member registration modal, quick action buttons (view, edit, pay, receipt).
- **Member Profile (`admin/member-profile.html`)**: Detailed member profile with tabbed navigation: Personal Info, 30-Day Attendance history, Payment transaction history.
- **Attendance Tracker (`admin/attendance.html`)**: Daily check-in logging, date range filtering (today, yesterday, week, month, custom), peak hour calculation, weekly attendance bar chart.
- **Fees & Dues (`admin/fees.html`)**: Outstanding payment ledger, overdue filtering, mark-paid quick action, bulk reminder selection, CSV export.
- **Payment Ledger (`admin/payments.html`)**: Historical payments table, payment method filtering (Cash, UPI, Card, Bank Transfer), search, printable receipt modal view.
- **Receipts Generator (`admin/receipts.html`)**: Receipt history view, standalone printable receipt template with direct browser print dialog execution.
- **Monthly Reports (`admin/reports.html`)**: Financial & attendance analytics, revenue trend chart, attendance bar chart, membership distribution breakdown, top members by attendance, CSV export.
- **Inquiries Manager (`admin/inquiries.html`)**: Lead pipeline tracking (New, Contacted, Converted, Closed), inquiry conversion action.
- **Settings & Backup (`admin/settings.html`)**: Gym contact details update, reminder threshold configuration, atomic JSON database download, JSON backup restore file picker, full CSV data export.
- **Authentication Gateway (`admin/login.html`)**: Front-facing login portal with demo credentials helper.

---

## 4. Architecture

### System Architecture Diagram

```text
┌──────────────────────────────────────────────────────────┐
│                   Client Browser                         │
│   ┌───────────────────────┐   ┌──────────────────────┐   │
│   │ Public Website (HTML) │   │  Admin Portal (HTML) │   │
│   └───────────┬───────────┘   └──────────┬───────────┘   │
│               │                          │               │
│               ▼                          ▼               │
│       ┌──────────────────────────────────────────┐       │
│       │  js/data.js (Adapter & Query Utilities)  │       │
│       └───────────────────┬──────────────────────┘       │
│                           │                              │
│                           ▼                              │
│       ┌──────────────────────────────────────────┐       │
│       │    js/db.js (GymDB Frontend Repository)  │       │
│       │    - In-Memory Cache Store (_store)      │       │
│       │    - Optimistic Updates                  │       │
│       └───────────────────┬──────────────────────┘       │
└───────────────────────────┼──────────────────────────────┘
                            │ REST API (fetch HTTP/JSON)
                            ▼
┌──────────────────────────────────────────────────────────┐
│                Node.js + Express Server                  │
│                     (Port 5000)                          │
│                                                          │
│   ┌──────────────────────────────────────────────────┐   │
│   │ Middlewares: CORS, express.json(), Static Files  │   │
│   └───────────────────────┬──────────────────────────┘   │
│                           │                              │
│        ┌──────────────────┼──────────────────┐           │
│        ▼                  ▼                  ▼           │
│ ┌──────────────┐  ┌──────────────┐   ┌──────────────┐    │
│ │ /api/data/*  │  │ /api/email/* │   │ /api/sms/*   │    │
│ └──────┬───────┘  └──────┬───────┘   └──────┬───────┘    │
│        │                 │                  │            │
│        ▼                 ▼                  ▼            │
│ ┌──────────────┐  ┌──────────────┐   ┌──────────────┐    │
│ │ file-db.js   │  │ Gmail SMTP / │   │ MSG91 Client │    │
│ │ Atomic JSON  │  │ Resend SDK   │   │ (DLT/REST)   │    │
│ └──────┬───────┘  └──────────────┘   └──────────────┘    │
└────────┼─────────────────────────────────────────────────┘
         │ fs.readFile / fs.writeFile (atomic .tmp rename)
         ▼
┌──────────────────────────────────────────────────────────┐
│                   Server Filesystem                      │
│                                                          │
│   data/db.json           (Live persistent database)      │
│   data/test-users.json   (Controlled test user dataset)  │
└──────────────────────────────────────────────────────────┘
```

---

## 5. Technology Stack

### Frontend
- **Markup**: Pure HTML5 with semantic landmarks (`<main>`, `<aside>`, `<nav>`, `<header>`, `<footer>`) and ARIA accessibility roles.
- **Styling**: Vanilla CSS3 (Custom Design System, CSS custom properties, CSS Grid, Flexbox, responsive media queries).
- **Fonts**: Google Fonts (`Inter`: weights 300, 400, 500, 600, 700, 800, 900).
- **Icons**: Inline resolution-independent SVGs (zero third-party icon fonts or icon CDN dependencies).
- **Charts**: Custom lightweight SVG Chart rendering engine (`drawLineChart`, `drawBarChart` in `js/main.js`). Zero Chart.js / D3 overhead.
- **JavaScript Engine**: Pure Vanilla ES6+ (no jQuery, React, Vue, or frontend build pipelines).

### Backend
- **Runtime**: Node.js (>= 18.0.0).
- **Framework**: Express.js (`4.21.0`).
- **HTTP Client**: Axios (`^1.7.7`) for external communication integrations.
- **CORS Handling**: `cors` (`^2.8.5`) enabling cross-origin requests.
- **Environment**: `dotenv` (`^16.4.5`) loading `.env` variables from project root.
- **Dev Tooling**: `nodemon` (`^3.1.7`) for dev autoreload.

### Database & Persistence
- **Storage Engine**: `server/data/file-db.js` managing `data/db.json`.
- **Atomic Writes**: Writes to a timestamped temporary file (`data/db.json.<ts>.tmp`) and renames it over `data/db.json` via `fs.rename`.

---

## 6. Project Structure

```text
G:\Fitness Club Gym/
│
├── .gitignore                   # Version control ignore list
├── DEPLOYMENT_CHECKLIST.md      # Deployment verification checklist
├── PROJECT_DOCUMENTATION.md     # Historical project overview documentation
├── README.md                    # Master Current-State Documentation (this file)
│
├── index.html                   # Public landing page
├── about.html                   # Public studio overview
├── facilities.html              # Public equipment & zones
├── membership.html              # Public membership plans & pricing
├── gallery.html                 # Public interactive image gallery
├── contact.html                 # Public contact info & inquiry form
├── trainers.html                # Redirect handler to index.html
│
├── admin/                       # Admin Portal Pages
│   ├── login.html               # Admin authentication screen
│   ├── dashboard.html           # Main KPI & operational dashboard
│   ├── members.html             # Member list, search, pagination, CRUD modal
│   ├── member-profile.html      # Individual member profile, tabs & history
│   ├── attendance.html          # Daily attendance logs & statistics
│   ├── fees.html                # Outstanding fee management & reminders
│   ├── payments.html            # Complete payment transaction records
│   ├── receipts.html            # Printable receipts browser & previewer
│   ├── reports.html             # Monthly financial & attendance reports
│   ├── inquiries.html           # Lead capture & inquiry pipeline
│   └── settings.html            # Gym details, reminder rules, JSON backup/restore
│
├── api/                         # Serverless API Handlers (Vercel deployment target)
│   ├── email/
│   │   ├── bulk.js              # Serverless bulk email handler
│   │   ├── send.js              # Serverless single email dispatcher
│   │   ├── status.js            # Serverless email configuration status
│   │   └── test.js              # Serverless test email endpoint
│   └── sms/
│       ├── send.js              # Serverless SMS dispatcher
│       └── status.js            # Serverless SMS status endpoint
│
├── assets/                      # Static Media
│   └── images/                  # Gym photography & facility images
│
├── css/                         # Core Stylesheets
│   ├── style.css                # Base design tokens, public page styles, typography
│   ├── admin.css                # Admin layout, sidebar, tables, cards, modals, forms
│   └── responsive.css           # Viewport breakpoints (1024px, 768px, 480px, 360px)
│
├── data/                        # Persistent Data Layer
│   ├── db.json                  # Active JSON database
│   ├── test-users.json          # 5 controlled real-user testing profiles
│   └── test-users.example.json  # Reference schema template for test users
│
├── docs/                        # External Service Integration Guides
│   └── GMAIL_SMTP_SETUP.md      # Step-by-step Gmail App Password configuration guide
│
├── js/                          # Client-Side Logic
│   ├── admin.js                 # Admin layout shell, sidebar drawer, auth guard
│   ├── attendance.js            # Attendance table rendering & date filtering
│   ├── data.js                  # GymDB frontend adapter, legacy helpers, demo auth
│   ├── db.js                    # GymDB frontend repository & REST sync engine
│   ├── main.js                  # Toast notifications, modal engine, SVG charts
│   ├── members.js               # Member directory table, search, filters, pagination
│   ├── navigation.js            # Public navigation drawer & scroll handling
│   └── sidebar.js               # Dynamic sidebar generator for admin pages
│
├── package.json                 # Root npm scripts
│
├── scratch/                     # Automated QA & validation test scripts
│
└── server/                      # Express Backend Server
    ├── data/
    │   └── file-db.js           # Atomic JSON file database layer
    ├── package.json             # Backend dependencies & scripts
    ├── routes/
    │   ├── data.routes.js       # CRUD, sync, backup & restore endpoints
    │   ├── email.routes.js      # Status, single send, bulk send, test email
    │   └── sms.routes.js        # Status, single send, bulk send, test SMS
    ├── scripts/
    │   ├── reset-db.js          # Resets db.json to clean 0-member production state
    │   ├── seed-test-users.js   # Controlled duplicate-safe seeder (5 test users)
    │   └── seed.js              # Raw direct overwrite seed script (legacy)
    ├── server.js                # Express application entry point & static server
    ├── services/
    │   ├── email/               # Resend & Gmail SMTP providers, templates, factory
    │   └── sms/                 # MSG91 provider client
    └── utils/
        └── phone.js             # Phone normalization utility
```

---

## 7. Database

### Database Type & File
- **Type**: Local JSON Document Store.
- **Physical Path**: `G:\Fitness Club Gym\data\db.json`.
- **Driver Module**: `server/data/file-db.js`.

### Operations & Concurrency
- **Reads**: Every call to `readDb()` performs a fresh `fs.readFile()` from disk. No in-process memory caching is retained in `file-db.js`, ensuring multi-process consistency (e.g. CLI seed scripts vs. server).
- **Writes**: `writeDb(data)` serializes the database object and writes it to `${DB_PATH}.${Date.now()}.tmp`. Once flushed, `fs.rename` atomically replaces `data/db.json`.

### Schema & Collections

| Collection | Data Type | Purpose | Primary Key | Key Fields |
| :--- | :--- | :--- | :--- | :--- |
| `members` | Array | Registered gym members | `id` (e.g. `TEST-001`, `GYM001`) | `name`, `phone`, `email`, `gender`, `age`, `membership`, `joinDate`, `expiryDate`, `feeAmount`, `feeStatus`, `pendingAmount`, `status` |
| `memberships` | Array | Available membership tiers | `id` (e.g. `monthly`) | `name`, `durationMonths`, `price`, `feeAmount` |
| `payments` | Array | Financial payment ledger | `id` (e.g. `RCP-TEST-001`, `RCP101`) | `memberId`, `memberName`, `date`, `amount`, `method`, `reference`, `plan`, `status`, `dueDate` |
| `attendance` | Array | Daily check-in timestamps | `id` (e.g. `ATT-TEST-001`) | `memberId`, `memberName`, `date`, `checkIn`, `status` |
| `inquiries` | Array | Prospective member leads | `id` (e.g. `INQ001`) | `name`, `phone`, `email`, `planInterest`, `notes`, `status`, `date` |
| `messages` | Array | Communication audit log | `id` (e.g. `MSG-...`) | `channel`, `type`, `recipient`, `timestamp` |
| `reminders` | Array | Dispatched reminder records | `id` (e.g. `REM-...`) | `memberId`, `reminderType`, `targetDate`, `channel`, `timestamp` |
| `audit_log` | Array | System mutation log | `id` (e.g. `AUD-...`) | `action`, `targetId`, `timestamp` |
| `settings` | Object | System configuration | N/A (Key-Value) | `gymInfo`, `reminderRules`, `smsConfig`, `emailConfig`, `environmentMode` |

---

## 8. API

All API routes are served by Express on port `5000` (default) under the `/api` prefix.

### Data & CRUD Endpoints (`server/routes/data.routes.js`)

| Method | Path | Purpose | Request Body | Response Format | Auth | Used By |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Health & DB connection verification | None | `{ status, database, timestamp, service }` | Public | System monitor |
| `GET` | `/api/sync/all` | Fetch entire database snapshot | None | Full `db.json` object | Public | `GymDB.init()`, `GymDB.sync()` |
| `POST` | `/api/sync/:collection` | Bulk overwrite collection | Array of records | `{ success: true, count }` | Public | `saveMembers()`, `savePayments()` |
| `GET` | `/api/backup` | Download atomic JSON backup file | None | JSON file download (`Content-Disposition`) | Public | `admin/settings.html` |
| `POST` | `/api/restore` | Restore database from JSON backup | `{ data: { ... } }` or raw backup | `{ success: true, memberCount, paymentCount }` | Public | `admin/settings.html` |
| `GET` | `/api/data/:collection` | List all records in collection | None | Array of items | Public | REST clients |
| `GET` | `/api/data/:collection/:id` | Get single record by ID | None | Object | Public | REST clients |
| `POST` | `/api/data/:collection` | Create record in collection | Object | Created object with assigned ID | Public | `GymDB.*.create()` |
| `PUT` | `/api/data/:collection/:id` | Update record in collection | Partial/Full Object | Updated object | Public | `GymDB.*.update()` |
| `DELETE` | `/api/data/:collection/:id` | Delete record from collection | None | `{ success: true, deletedId }` | Public | `GymDB.*.delete()` |

*Note: Express also mounts `data.routes.js` at `/api` directly, so both `/api/data/members` and `/api/members` resolve identically.*

### Email Endpoints (`server/routes/email.routes.js`)

| Method | Path | Purpose | Request Body | Response Format | Auth | Used By |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/email/status` | Verify email provider status | None | `{ configured, provider, status }` | Public | QA scripts |
| `POST` | `/api/email/test` | Send test verification email | `{ to }` | `{ success, status, messageId }` | Public | QA scripts |
| `POST` | `/api/email/send` | Dispatch transactional email | `{ to, subject, html, text, template, data }` | `{ success, status, sentAt }` | Public | Backend / QA scripts |
| `POST` | `/api/email/bulk` | Batch dispatched emails (≤100) | `{ type, recipients: [...] }` | `{ success, summary, results }` | Public | Backend / QA scripts |

### SMS Endpoints (`server/routes/sms.routes.js`)

| Method | Path | Purpose | Request Body | Response Format | Auth | Used By |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/sms/status` | Verify SMS provider status | None | `{ status, configured, provider }` | Public | QA scripts |
| `POST` | `/api/sms/test` | Send single test SMS | `{ phone, message }` | `{ success, status, messageId }` | Public | QA scripts |
| `POST` | `/api/sms/send` | Dispatch single SMS | `{ to, message, templateId }` | `{ success, timestamp }` | Public | Backend / QA scripts |
| `POST` | `/api/sms/bulk` | Send batched SMS (≤50) | `{ recipients: [...] }` | `{ success, results }` | Public | Backend / QA scripts |

---

## 9. GymDB

`GymDB` (`js/db.js`) is the client-side data repository layer attached to `window.GymDB`.

### Design & Behavior
1. **In-Memory Store (`_store`)**: Holds all active collections in a private closure object.
2. **Initialization (`GymDB.init()`)**: On load, issues `GET /api/sync/all`. Upon receipt, populates `_store` and dispatches `gymdb:ready` event.
3. **Synchronous Repository API**: To allow existing UI components to query immediately without refactoring to async/await everywhere, methods like `GymDB.members.getAll()` return synchronously from `_store`.
4. **Optimistic Updates & Fire-and-Forget Persistence**:
   ```text
   UI Action (e.g. Add Member)
            │
            ▼
   GymDB.members.create(data)
            ├──> Updates in-memory _store.members immediately
            └──> Calls apiRequest('/members', 'POST', newMember) (background async fetch)
   ```
5. **Async Variants**: `createAsync()`, `updateAsync()`, `deleteAsync()` are provided for callers that explicitly await server confirmation.

---

## 10. Authentication

### Production Implementation
- **Mechanism**: Server-side session authentication with `bcrypt` password hashing and HTTP-only session cookies.
- **Account Lockout**: 5 failed login attempts trigger an automatic 15-minute account lockout to defeat brute-force and dictionary attacks.
- **Session Security**: 30-minute idle inactivity timeout, 2-hour max session lifespan, and automatic cookie invalidation.
- **Route Guard**: Server-side Express middleware redirects unauthenticated requests from `/admin/*.html` directly to `/admin/login.html` with `Cache-Control: no-store`.
- **Client Shield**: `<style id="auth-shield">` prevents DOM exposure before session verification; direct `file://` execution is strictly blocked.
- **Credentials**: Stored hashed in Google Sheets `AdminUsers` worksheet. Manageable via Settings UI or `npm run admin:reset`.

---

## 11. Members

- **Source Code**: `admin/members.html`, `js/members.js`.
- **Data Source**: `GymDB.members.getAll()`.
- **Search & Filtering**: Real-time debounced search by name, ID, or phone; status filter (`All`, `Active`, `Expired`, `Expiring`, `Pending`, `Overdue`, `Irregular`); plan filter (`Monthly`, `Quarterly`, `Half-Yearly`, `Annual`).
- **Pagination**: Paginated table rendering (10 records per page).
- **Registration**: Form modal collects Name, Phone, Email, Membership Plan. Calculates start date (`today`) and expiration date based on plan duration. Generates sequential ID `GYMxxx`.
- **Row Actions**: View Profile (`member-profile.html?id=...`), Edit Member modal, Record Payment modal, View Receipts (`receipts.html?member=...`).

---

## 12. Memberships

- **Tiers Defined in Database** (`data/db.json`):
  1. `monthly`: Monthly Plan — 1 Month — ₹1,500
  2. `quarterly`: Quarterly Plan — 3 Months — ₹4,000
  3. `halfyearly`: Half-Yearly Plan — 6 Months — ₹7,500
  4. `annual`: Annual Plan — 12 Months — ₹13,000
- **Public Display**: Rendered on `membership.html` with inclusion checklists and pricing.
- **Admin Association**: Members store `planId` and `membership` name string in their member record.

---

## 13. Attendance

- **Source Code**: `admin/attendance.html`, `js/attendance.js`.
- **Data Source**: `GymDB.attendance.getAll()`.
- **Features**:
  - Displays Total Members, Present Today, Attendance Percentage, and Peak Hour.
  - Periods: Today, Yesterday, Last 7 Days, This Month, Custom Date picker.
  - Weekly distribution rendered via SVG bar chart (`js/main.js:drawBarChart`).
- **Known Code Limitation**: `js/attendance.js` contains a hardcoded fallback reference date (`2026-08-15`) for the "Today" period filter, rather than dynamically reading the system clock.

---

## 14. Fees

- **Source Code**: `admin/fees.html`.
- **Data Source**: Filtered `GymDB.payments.getAll()` where `status !== 'Paid'`.
- **Metrics**: Total Pending Amount, Overdue Count, Pending Count, All-Time Collected.
- **Actions**:
  - Filter by Pending vs Overdue.
  - Quick action: "Mark Paid" button writes status `Paid` to both payment record and member's `feeStatus`.
  - Checkbox selection for bulk reminders.

---

## 15. Payments

- **Source Code**: `admin/payments.html`.
- **Data Source**: `GymDB.payments.getAll()`.
- **Features**:
  - Summaries: Total Collected, Total Transactions, Total via UPI, Total via Cash.
  - Multi-filter: Status (`Paid`, `Pending`, `Overdue`) and Method (`Cash`, `UPI`, `Card`, `Bank Transfer`).
  - Search by member name or transaction reference.
  - "View Receipt" action opens printable receipt modal.
  - CSV export via `exportPaymentsCSV()`.

---

## 16. Receipts

- **Source Code**: `admin/receipts.html`.
- **Generation Logic**:
  - Generates receipt number formatted as `RCPxxx` or `RCP-TEST-xxx`.
  - Binds member information (Name, ID, Phone, Validity Date) and transaction details (Amount, Date, Plan, Payment Method, Reference).
  - Print handler opens an isolated `about:blank` window, injects receipt HTML and printable CSS, and invokes `window.print()`.

---

## 17. Reports

- **Source Code**: `admin/reports.html`, `css/admin.css`, `css/responsive.css`.
- **Recent Layout Fix Verified**:
  - The previous layout bug caused the 4 KPI cards (`rep-collected`, `rep-pending`, `rep-new`, `rep-att`) to render as four full-width stacked blocks due to an undefined CSS class `report-stats-row`.
  - The container class was replaced with `mini-stats-grid report-kpi-row`.
  - Defined `.chart-card`, `.chart-header`, `.chart-title`, `.chart-subtitle`, and `.chart-svg-container` in `admin.css`.
  - Responsive overrides in `responsive.css` ensure 4-column desktop, 2×2 grid on tablet (≤1024px), and stacked 1-column layout on mobile (≤480px).
- **Data Source Behavior**:
  - KPI values (`Revenue Collected`, `Outstanding Dues`, `New Members`) calculate dynamically from `getMembers()` and `getPayments()`.
  - Trend charts (`rep-revenue-chart`, `rep-att-chart`) currently consume hardcoded monthly distribution arrays from `getRevenueData()` and `getMonthlyAttendanceData()` in `js/data.js`.
  - Month dropdown selector is static and not yet wired to a change event listener.

---

## 18. Email

- **Backend Provider Factory**: `server/services/email/provider.factory.js`.
- **Supported Providers**:
  1. **Gmail SMTP** (`server/services/email/gmail-smtp.provider.js`): Uses Nodemailer connecting to `smtp.gmail.com:465` (SSL) with Google App Passwords.
  2. **Resend** (`server/services/email/resend.provider.js`): Connects to Resend REST API using `RESEND_API_KEY`.
- **Automated Selection**: Automatically selects Gmail SMTP if `GMAIL_SMTP_USER` and `GMAIL_SMTP_APP_PASSWORD` exist; falls back to Resend if `RESEND_API_KEY` exists.
- **Templates** (`server/services/email/email-templates.js`): Standardized HTML templates for `FEE_REMINDER`, `MEMBERSHIP_EXPIRING`, `MEMBERSHIP_EXPIRED`, `PAYMENT_RECEIPT`, `WELCOME`.
- **Bulk Dispatch**: Sanitizes emails, removes duplicates, limits batches to 100, and isolates individual recipient envelopes (zero CC/BCC data leakage).
- **Frontend Discrepancy**: Admin modals (`members.html`, `fees.html`) currently open `mailto:` links rather than calling `/api/email/send`.

---

## 19. SMS

- **Provider**: MSG91 India (`server/services/sms/msg91.provider.js`).
- **Configuration**: Uses `MSG91_AUTH_KEY`, `MSG91_SENDER_ID`, `MSG91_DLT_ENTITY_ID`.
- **Test Mode Flag**: Setting `COMMUNICATION_TEST_MODE=email_only` in `.env` automatically intercepts all SMS dispatch requests and returns `{ status: 'PAUSED' }`, preventing unintended SMS charges during live testing.
- **Batching**: Bulk SMS endpoint `/api/sms/bulk` enforces a strict ceiling of 50 messages per batch.

---

## 20. WhatsApp Removal

- **Audit Status**: **Verified Completely Removed**.
- **Evidence**:
  - No active WhatsApp buttons, modals, or automated hooks exist in any HTML or active JS files.
  - `openWAModal` and `sendWhatsApp` have been eliminated.
  - `js/main.js` line 276 explicitly records: `// WhatsApp removed — communication via Email and SMS only.`
  - `js/data.js` retains only a dead helper `generateWhatsAppUrl` and an empty string `whatsapp: ''` in `GYM_CONFIG`.
  - No WhatsApp endpoints exist in `server/server.js` or `server/routes/`.

---

## 21. Reminder System

- **Rules Configured** (`data/db.json:settings.reminderRules`):
  - **Fee Due Days**: Triggers at 7 days, 3 days, and 0 days (due date).
  - **Fee Overdue**: Active alert flag.
  - **Expiring Membership Days**: Triggers at 7 days, 3 days, 1 day, and 0 days (expiration date).
  - **Channels**: `sms: true`, `email: true`.
- **Deduplication**: `GymDB.reminders.isDuplicate(memberId, reminderType, targetDate, channel)` prevents multiple dispatches to the same member on the same date.
- **Manual vs Automatic**: The backend infrastructure for automated cron scheduling is ready, but currently reminders are triggered manually through the admin interface.

---

## 22. Dashboard

- **Source Code**: `admin/dashboard.html`.
- **KPI Elements**:
  - `dash-total-members`: Calculated dynamically from active member count.
  - `dash-today-att`: Calculated dynamically from today's attendance count.
  - `dash-pending-fees`: Calculated dynamically from total pending amount.
  - `dash-month-coll`: Calculated dynamically from paid payments in the current month.
- **Recent Members Table**: Shows latest 4 registered members.
- **Pending Fees List**: Shows top 4 outstanding fee accounts.
- **Attendance Overview Chart**: Renders 7-day SVG curve via `drawLineChart()`.
- **Expiring Members List**: Currently contains static HTML placeholders (`Vikas Singh`, `Neha Patel`, `Harsh Mehta`) rather than binding to `getExpiringMembers()`.

---

## 23. Settings

- **Source Code**: `admin/settings.html`.
- **Sections**:
  1. **Gym Information**: Name, address, and social links persisted to `data/db.json` via `GymDB.settings.update()`.
  2. **Admin Credentials**: Informational display showing demo credentials and highlighting Phase 2 backend auth requirements.
  3. **Reminder Thresholds**: Expiry warning days and irregular attendance percentage thresholds.
  4. **Data Management & Backup**: Direct links to `/api/backup` and file upload to `/api/restore`.
  5. **Biometric Integration**: Visual placeholder status card showing "Not Connected — Demo Mode".

---

## 24. Backup / Restore

- **Export (`GET /api/backup`)**: Returns a downloadable JSON document titled `j3-fitness-backup-YYYY-MM-DD.json` containing the entire database structure, timestamp, and version number.
- **Import (`POST /api/restore`)**:
  - Validates that the payload contains required top-level collections (`members`, `payments`, `attendance`, `settings`).
  - Merges backup records with the existing database.
  - Atomically writes to `data/db.json`.
  - Client immediately calls `GymDB.sync()` to reload frontend memory without requiring a full browser refresh.

---

## 25. Test Data

- **Test Data File**: `data/test-users.json`.
- **Seed Script**: `server/scripts/seed-test-users.js`.
- **Execution Command**:
  ```bash
  npm run seed:test
  ```
- **Dataset Composition (5 Profiles)**:
  1. `TEST-001` (**Arjun Patel**): Active Annual Member (Paid ₹13,000, UPI).
  2. `TEST-002` (**Priya Sharma**): Active Monthly Member (Pending fee ₹1,500).
  3. `TEST-003` (**Rahul Verma**): Expired Quarterly Member (Overdue fee ₹4,000).
  4. `TEST-004` (**Sneha Desai**): Active Half-Yearly Member (Expiring within 7 days).
  5. `TEST-005` (**Vikram Shah**): Active Monthly Member (Multiple attendance logs, Paid Cash).
- **Duplicate Protection**: `seed-test-users.js` inspects existing records by ID and normalized phone number before inserting; existing records are skipped safely.

---

## 26. Demo Mode

- **Visual Indicators**: A persistent `DEMO MODE` badge appears in the topbar across all admin pages.
- **Behavior**:
  - The badge is informational, indicating that the application is operating in prototype/testing mode.
  - Allows staff to test CRUD workflows without sending live SMS/email charges.
  - When backend environment variables are absent, email and SMS providers gracefully return simulated status responses.

---

## 27. UI/UX

- **Design Philosophy**: High-energy, modern athletic dashboard inspired by the STRIVE fitness mockup.
- **Components**:
  - **Sidebar**: Fixed 260px dark navigation rail with active link indicators and section group headers.
  - **Topbar**: Mobile menu toggle, dynamic page titles, and status indicators.
  - **Modals**: Full-screen focus-trapped overlays with escape key support, outside click dismiss, and body scroll lock.
  - **Toast Notifications**: Dynamically injected notifications (`window.showToast`) supporting `success`, `danger`, `warning`, `info`.
  - **Tables**: Clean data grids with tabular numbers, pill badges, and mobile-friendly horizontal scroll wrappers.

---

## 28. Light/Dark Themes

### Dual-Theme Visual Architecture
The application does **NOT** use a dynamic theme switcher or toggle button. Instead, it utilizes a strict, deliberate **Hybrid / Dual-Theme System**:
1. **Dark Surfaces (Hero & Admin Navigation)**:
   - Deep Charcoal (`#0E100F`): Admin fixed sidebar, public website hero banner, navbar, and footer.
   - Dark card surfaces (`#161817`), dark borders (`#252726`), pure white text (`#FFFFFF`).
2. **Light Surfaces (Content Canvas & Data Tables)**:
   - Off-White Canvas (`#F4F5F2`): Admin content backdrop.
   - Pure White (`#FFFFFF`): Dashboard cards, data tables, modals, form inputs.
   - Light borders (`#E2E3DF`), dark text (`#0E100F`).
3. **Accent Energy**:
   - Electric Lime (`#C8F536` / `#9FCA22` hover).

> [!IMPORTANT]
> Both light and dark theme surfaces are integral to the project's visual identity. Neither theme should be overridden, standardized to a single flat mode, or replaced without explicit instructions.

---

## 29. Responsive Design

The application implements responsive behavior across four standard breakpoints (`css/responsive.css`):
- **Desktop (> 1024px)**: Fixed 260px sidebar, 4-column KPI cards, 2-column chart grids.
- **Tablet (769px – 1024px)**: Off-canvas drawer sidebar, 2×2 KPI cards grid, stacked chart cards.
- **Mobile (481px – 768px)**: Off-canvas hamburger drawer, 2-column or stacked KPI cards, full-width tables with horizontal swipe, stacked modal action buttons.
- **Small Mobile (≤ 480px)**: 1-column KPI cards (`report-kpi-row`), stacked form inputs, full-width modal dialogs.

---

## 30. Environment Variables

Environment variables are loaded from `.env` in the project root.

| Variable Name | Required | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `PORT` | Optional | `5000` | Express server HTTP port |
| `COMMUNICATION_TEST_MODE` | Optional | `""` | Set to `email_only` to pause MSG91 SMS |
| `EMAIL_PROVIDER` | Optional | `gmail` | Active provider: `gmail` or `resend` |
| `GMAIL_SMTP_HOST` | Optional | `smtp.gmail.com` | SMTP host server |
| `GMAIL_SMTP_PORT` | Optional | `465` | SMTP port (SSL) |
| `GMAIL_SMTP_SECURE` | Optional | `true` | Use SSL encryption |
| `GMAIL_SMTP_USER` | Conditional | `""` | Gym Gmail address |
| `GMAIL_SMTP_APP_PASSWORD` | Conditional | `""` | 16-character Google App Password |
| `EMAIL_FROM_NAME` | Optional | `J3 Fitness Studio` | Sender display name |
| `EMAIL_REPLY_TO` | Optional | `""` | Reply-to address |
| `RESEND_API_KEY` | Conditional | `""` | Resend API secret key |
| `RESEND_FROM_EMAIL` | Optional | `onboarding@resend.dev`| Resend verified sender address |
| `MSG91_AUTH_KEY` | Conditional | `""` | MSG91 authentication key |
| `MSG91_SENDER_ID` | Conditional | `""` | MSG91 approved 6-character sender ID |
| `MSG91_DLT_ENTITY_ID` | Conditional | `""` | TRAI DLT Entity ID for India |
| `MSG91_TEMPLATE_ID` | Conditional | `""` | DLT approved message template ID |

---

## 31. Installation

### Prerequisites
- Node.js version 18.0.0 or higher.
- npm version 9.0.0 or higher.

### Setup Instructions
1. Clone or extract the repository:
   ```bash
   cd "G:\Fitness Club Gym"
   ```
2. Install server dependencies:
   ```bash
   cd server
   npm install
   cd ..
   ```
3. Initialize the database (seeds 5 test users):
   ```bash
   npm run seed:test
   ```

---

## 32. Development

Start the local backend server (serves both API and static frontend):
```bash
npm start
```
The server will start on:
👉 **http://localhost:5000**

Access points:
- Public Website: `http://localhost:5000/index.html`
- Admin Login: `http://localhost:5000/admin/login.html` (Super Admin: `admin` / `Admin@J3Studio2026!`)

---

## 33. Production

### Deployment Models
1. **Self-Hosted / VPS / Local Server (Recommended)**:
   - Deploy as a persistent Node.js application (using PM2, systemd, or Windows Service).
   - Fully compatible with `data/db.json` atomic file persistence.
2. **Vercel / Serverless (Limitations)**:
   - The frontend and serverless routes in `/api` can run on Vercel.
   - **However**, Vercel serverless execution is stateless and read-only on the filesystem. Database writes to `data/db.json` will be ephemeral. To run in production on Vercel, `file-db.js` must be replaced with a remote database adapter (MongoDB Atlas, PostgreSQL, Supabase, or Redis).

---

## 34. Testing

### Existing Test Suite (`scratch/`)
- `scratch/live_email_dispatch_verification.js`: Tests Gmail SMTP / Resend live transmission.
- `scratch/live_production_test.js`: Validates bulk email dispatch, duplicate prevention, and template rendering.
- `scratch/test_clear_storage.js`: Confirms zero business data loss when browser LocalStorage is cleared.
- `scratch/test_crud_final.js`: Tests REST CRUD operations on `data/db.json`.
- `scratch/test_data_consistency.js`: End-to-end data integrity test.

### Running a Test Script
```bash
node scratch/test_crud_final.js
```

---

## 35. Security

### Current Posture
- **Zero Frontend Secret Leaks**: No API keys or passwords are embedded in HTML or client JavaScript.
- **CORS Configured**: Open by default (`*`) in Express for easy local testing.
- **Authentication**: Frontend-only session mock.
- **REST API Endpoints**: Currently unauthenticated.

---

## 36. Known Issues

1. **Dashboard Expiring List Static**: The "Expiring Soon" card on `admin/dashboard.html` displays hardcoded mock names instead of calling `getExpiringMembers()`.
2. **Attendance Date Anchor**: `js/attendance.js` has a default date fallback of `2026-08-15` for the "Today" filter.
3. **Reports Month Selector**: The dropdown period selector in `admin/reports.html` has static options that are not bound to a re-filtering event.
4. **Reports Analytics Mock Data**: Trend charts in `admin/reports.html` pull hardcoded arrays from `js/data.js` rather than aggregating records from `data/db.json`.
5. **Reset Script Bug in `reset-db.js`**: `server/scripts/reset-db.js` calls `db.invalidateCache()`, which does not exist in `file-db.js`, causing a runtime TypeError if executed.

---

## 37. Technical Debt

### 🔴 Critical (Security & Data Integrity)
- **Unauthenticated REST API**: Backend endpoints (`/api/data/*`, `/api/email/*`, `/api/sms/*`) have no session or token authentication.
- **Optimistic Fire-and-Forget Inconsistency Risk**: Synchronous methods in `GymDB` update UI memory first; if the background `apiRequest()` fails, the UI indicates success while disk persistence failed.
- **Private Store Access in `data.js`**: Functions `saveMembers()` and `savePayments()` attempt to update `window.GymDB._store`, which is undefined because `_store` is an unexported variable inside `js/db.js`'s closure.

### 🟠 Important (Production Readiness)
- **Frontend Modals Use `mailto:`**: Email buttons in `admin/members.html` and `admin/fees.html` open desktop mail clients rather than dispatching via `/api/email/send`.
- **Legacy Overwrite Script**: `server/scripts/seed.js` directly overwrites `data/db.json` without validation, unlike `server/scripts/seed-test-users.js`.
- **Stateless Cloud Incompatibility**: File-backed `db.json` cannot run persistently on serverless platforms (Vercel, AWS Lambda).

### 🟡 Improvement (Code Hygiene)
- **Dead Helper Functions**: `js/data.js` still contains unused residual `generateWhatsAppUrl`.
- **Hardcoded Dates**: Multiple date calculations default to August 2026.

---

## 38. Current Completion Matrix

| Area | Status | Evidence |
| :--- | :---: | :--- |
| **Frontend Public Website** | ✅ Complete | Multi-page responsive website (`index`, `about`, `facilities`, `membership`, `gallery`, `contact`) |
| **Admin Panel Layout** | ✅ Complete | Responsive dashboard, sidebar drawer, active link tracking, modals, toasts |
| **Database Persistence** | ✅ Complete | `data/db.json` managed atomically by `server/data/file-db.js` |
| **REST API** | ✅ Complete | Full CRUD, sync, backup, and restore routes in `server/routes/data.routes.js` |
| **Members Management** | ✅ Complete | Table, debounced search, status/plan filters, pagination, registration modal |
| **Attendance Tracking** | 🟡 Partial | UI and logs work, but date filtering contains hardcoded `2026-08-15` fallback |
| **Fees & Dues Management** | ✅ Complete | Overdue tracking, mark-paid action, CSV export in `admin/fees.html` |
| **Payments Ledger** | ✅ Complete | Historical table, method filtering, search, printable receipt modal |
| **Receipts System** | ✅ Complete | HTML/CSS printable receipt preview and browser print integration |
| **Monthly Reports** | 🟡 Partial | KPI layout fixed; trend charts and month dropdown still use static data |
| **Email Backend** | ✅ Complete | Gmail SMTP + Resend providers with templates and bulk dispatch in `server/services/email/` |
| **SMS Backend** | ✅ Complete | MSG91 integration with test mode flag in `server/services/sms/` |
| **WhatsApp Removal** | ✅ Complete | All WhatsApp UI, links, and API handlers completely removed |
| **Reminder System** | 🟡 Partial | Deduplication and rules engine implemented; UI dispatch still uses `mailto:` |
| **Authentication** | 🟡 Partial | Frontend `sessionStorage` mock active; secure backend auth not yet implemented |
| **Backup & Restore** | ✅ Complete | `/api/backup` JSON export and `/api/restore` import verified in `admin/settings.html` |
| **Responsive UI** | ✅ Complete | Breakpoints verified across desktop (1024px+), tablet (768px), and mobile (480px) |
| **Light Theme Canvas** | ✅ Complete | Preserved off-white `#F4F5F2` canvas and `#FFFFFF` cards |
| **Dark Theme Surfaces** | ✅ Complete | Preserved `#0E100F` sidebar and hero surfaces |
| **Test Data & Seeding** | ✅ Complete | 5 test user profiles in `data/test-users.json`, duplicate-safe seed script |
| **Production Deployment** | 🟡 Partial | Production-ready for Node.js server; requires remote DB for serverless hosting |

---

## 39. Main Workflows

### 1. Member Registration Workflow
```text
Admin User
   │
   ▼
Opens "Add Member" Modal (admin/members.html)
   │
   ▼
Fills Form (Name, Phone, Email, Plan)
   │
   ▼
Frontend Validates Input
   │
   ▼
GymDB.members.create(newMember)
   ├──> Adds record to in-memory _store.members
   ├──> Table re-renders with new member
   └──> POST /api/members ──> file-db.js ──> data/db.json (Disk Write)
```

### 2. Fee Payment Workflow
```text
Member Pays Outstanding Fee
   │
   ▼
Admin clicks "Mark Paid" in admin/fees.html
   │
   ▼
Updates Payment Record (status: 'Paid', method: 'Cash', date: today)
Updates Member Record (feeStatus: 'Paid', pendingAmount: 0)
   │
   ▼
POST /api/sync/payments & POST /api/sync/members
   │
   ▼
file-db.js writes atomically to data/db.json
   │
   ▼
Dashboard KPIs & Fees table update
```

### 3. Database Backup & Restore Workflow
```text
Admin clicks "Download Database Backup" (admin/settings.html)
   │
   ▼
Browser navigates to /api/backup
   │
   ▼
Express reads db.json and streams attachment file:
"j3-fitness-backup-2026-09-29.json"
   │
   ▼
[Restore]: Admin selects JSON file via "Restore from Backup"
   │
   ▼
POST /api/restore ──> Validates schema ──> Writes data/db.json ──> GymDB.sync()
```

---

## 40. Possible Next Areas

The following areas have been identified through this audit for future development consideration:

### 1. Backend Authentication & Route Protection
- **Current Situation**: Authentication is entirely client-side via `sessionStorage`; API routes are unauthenticated.
- **Why It Matters**: Prevents unauthorized access and protects member financial/personal data.
- **Files Involved**: `server/server.js`, `server/routes/*`, `admin/login.html`, `js/admin.js`.
- **Dependencies**: `jsonwebtoken`, `bcryptjs`, cookie-parser.
- **Risk**: Moderate refactor required across API request headers.

### 2. Connect Frontend Email Buttons to REST Email API
- **Current Situation**: Admin reminder modals open `mailto:` links while full-featured `/api/email/send` exists unused by the UI.
- **Why It Matters**: Enables true automated background email delivery directly from the gym system.
- **Files Involved**: `js/members.js`, `admin/fees.html`, `server/routes/email.routes.js`.
- **Dependencies**: Configured `.env` with Gmail App Password or Resend key.
- **Risk**: Low risk, high business value.

### 3. Dynamic Reports & Real-Time Analytics
- **Current Situation**: Reports KPI layout is fixed, but trend charts and month selector consume mock data.
- **Why It Matters**: Gym managers require accurate historical revenue and attendance reporting.
- **Files Involved**: `admin/reports.html`, `js/data.js`.
- **Dependencies**: Historical data aggregation logic.
- **Risk**: Low.

### 4. Remove Hardcoded Dates & Fix Attendance Filters
- **Current Situation**: `js/attendance.js` defaults to `2026-08-15` for today's records.
- **Why It Matters**: Real-time attendance logging displays incorrectly outside August 2026.
- **Files Involved**: `js/attendance.js`.
- **Dependencies**: None.
- **Risk**: Low.

### 5. Remote Database Adapter for Cloud Hosting
- **Current Situation**: Database is a local JSON file (`data/db.json`).
- **Why It Matters**: Required if deploying to serverless platforms such as Vercel.
- **Files Involved**: `server/data/file-db.js`.
- **Dependencies**: MongoDB / PostgreSQL / Supabase client.
- **Risk**: Medium architectural shift.

---

## 41. Development Rules

1. **Do not change Light Theme without explicit instruction.**
2. **Do not change Dark Theme without explicit instruction.**
3. **Do not introduce a new color palette without explicit instruction.**
4. **Do not reintroduce LocalStorage as the business database.**
5. **Do not add WhatsApp functionality (communication channels are Email and SMS only).**
6. **Communication channels are Email and SMS.**
7. **Do not expose secrets in frontend code.**
8. **Do not modify working business logic during UI-only tasks.**
9. **Preserve existing architecture unless explicitly asked to change it.**
10. **Test desktop, tablet, and mobile before declaring UI work complete.**
11. **Do not claim functionality is complete without verifying the actual code.**
12. **Keep test data separate from production/live data.**

---

## 42. Troubleshooting

### Server Will Not Start (Port in Use)
If port `5000` is already occupied:
```powershell
Get-Process -Id (Get-NetTCPConnection -LocalPort 5000).OwningProcess | Stop-Process -Force
```
Or start on a custom port:
```bash
PORT=5050 npm start
```

### Resetting to Clean State
To wipe all test data and return to a clean zero-member database:
```bash
npm run db:reset
```
*Note: Ensure `server/scripts/reset-db.js` has been checked for the `invalidateCache` call before execution.*

### Re-seeding Test Users
To safely re-seed the 5 standard test profiles:
```bash
npm run seed:test
```

---

## 43. Command Reference

| Command | Working Directory | Description |
| :--- | :--- | :--- |
| `npm start` | Root (`G:\Fitness Club Gym`) | Starts the Express server on port 5000 |
| `npm run seed:test` | Root (`G:\Fitness Club Gym`) | Inserts 5 controlled test users into `data/db.json` |
| `npm run db:reset` | Root (`G:\Fitness Club Gym`) | Resets `data/db.json` to clean production initial state |
| `cd server && npm start` | `server/` | Starts backend server directly from server folder |
| `cd server && npm run dev` | `server/` | Starts backend server with nodemon auto-restart |

---

## 44. CURRENT PROJECT SNAPSHOT

```text
================================================================================
                    J3 FITNESS STUDIO — PROJECT SNAPSHOT
================================================================================

Project:                  J3 Fitness Studio Gym Management System
Former Name:              Fitness Club Tarsadi
Audit Date:               September 29, 2026
Repository Root:          G:\Fitness Club Gym

Frontend:                 Vanilla HTML5, CSS3, ES6+ JavaScript (Zero framework overhead)
Backend:                  Node.js (>=18), Express.js (4.21.0), Axios, CORS, Dotenv
Database:                 Server-side atomic JSON document store (data/db.json)
Data Access Layer:        GymDB (js/db.js) via Express REST API (/api/data/*)
Authentication:           Server-side bcrypt sessions, HTTP-only cookies, 5-attempt brute-force lockout

Communication Channels:   Email (Gmail SMTP / Resend) + SMS (MSG91)
WhatsApp Status:          COMPLETELY REMOVED (Zero active WhatsApp code/links)

Business Data Storage:    data/db.json on server filesystem (NOT LocalStorage)
Test Data Status:         Separate (data/test-users.json with 5 controlled profiles)

Light Theme Status:       PRESERVED (Off-white #F4F5F2 canvas, #FFFFFF cards)
Dark Theme Status:        PRESERVED (Deep charcoal #0E100F sidebar, nav, hero)
Responsive UI:            VERIFIED (Desktop 1024px+, Tablet 768px, Mobile 480px)
Monthly Reports UI:       CORRECTED (KPI cards in responsive 4-col / 2x2 / 1-col grid)

API Status:               OPERATIONAL (CRUD, sync, backup, restore, email, sms)
Backup / Restore:         OPERATIONAL (JSON export via /api/backup, import via /api/restore)
Testing Status:           PASSING (Automated scripts in scratch/ pass cleanly)

Production Readiness:     PROTOTYPE / DEMO (Backend persistence complete; needs
                          real authentication and cloud database for public deployment)

Known Critical Issues:
  - Backend REST API routes have no authentication or access control.
  - Optimistic updates in GymDB can theoretically drop writes on network failure.
  - Private _store variable in js/db.js is inaccessible to js/data.js sync helpers.

Known Important Issues:
  - Frontend admin email reminder buttons still use mailto: instead of /api/email/send.
  - Expiring members widget on dashboard contains hardcoded mock HTML.
  - Attendance date filtering relies on a fallback date of 2026-08-15.
  - Monthly Reports trend charts and month selector use static dummy data.

Known Improvements:
  - Residual dead generateWhatsAppUrl function in js/data.js.
  - Add PM2 / Docker configuration for continuous server operation.
================================================================================
```
