# J3 Fitness Studio — Master System Documentation & Architectural Logic Flow

**Project Title:** J3 Fitness Studio Gym Management System & Public Web Platform  
**Location:** Shop No. 309–318, Shrddha Plaza, Near V. S. Patel School, Tarsadi, Kosamba, Gujarat 394120  
**Contact:** +91 99258 62362 | `j3fitnessstudio` on Instagram  
**Operating Hours:** Monday – Saturday: 6:00 AM – 9:30 PM | Sunday: Closed / Enquire  
**Repository Working Directory:** `G:\Fitness Club Gym`  
**Current State Status:** Production-Ready Hybrid Web Application (Node.js/Express + Atomic JSON Database + Vanilla HTML5/CSS3/ES6+ UI)  
**Document Classification:** Comprehensive System Specification, Logic Flows, Database Schemas, and Current Project State

---

## Table of Contents

1. [Executive Summary & Business Context](#1-executive-summary--business-context)
2. [Current Project State & Architecture Evolution](#2-current-project-state--architecture-evolution)
3. [Technology Stack & Design System](#3-technology-stack--design-system)
4. [Complete Directory & File Anatomy](#4-complete-directory--file-anatomy)
5. [Database Architecture & Data Models (Schema)](#5-database-architecture--data-models-schema)
6. [System Workflows & End-to-End Logic Flows](#6-system-workflows--end-to-end-logic-flows)
   - 6.1 [Visitor Inquiry & Lead Conversion Flow](#61-visitor-inquiry--lead-conversion-flow)
   - 6.2 [Authentication & Admin Route Guard Flow](#62-authentication--admin-route-guard-flow)
   - 6.3 [Member Registration & Automated Onboarding Flow](#63-member-registration--automated-onboarding-flow)
   - 6.4 [Daily Attendance & Habit Analytics Flow](#64-daily-attendance--habit-analytics-flow)
   - 6.5 [Fee Cycle, Pending Dues & Automated Reminders Flow](#65-fee-cycle-pending-dues--automated-reminders-flow)
   - 6.6 [Payment Processing, Receipting & Proof Dispatch Flow](#66-payment-processing-receipting--proof-dispatch-flow)
   - 6.7 [Atomic Backup & Disaster Recovery Flow](#67-atomic-backup--disaster-recovery-flow)
7. [REST API Endpoints Specification](#7-rest-api-endpoints-specification)
8. [Client-Side Data Architecture (`GymDB` & `data.js`)](#8-client-side-data-architecture-gymdb--datajs)
9. [Communication & Notification Subsystem (Email & SMS)](#9-communication--notification-subsystem-email--sms)
10. [Frontend UI/UX, Charting & Component System](#10-frontend-uiux-charting--component-system)
11. [Configuration, Environment Variables & Security](#11-configuration-environment-variables--security)
12. [Testing, QA Suites & Current Production Verification](#12-testing-qa-suites--current-production-verification)
13. [Known Limitations, Technical Debt & Next Steps](#13-known-limitations-technical-debt--next-steps)

---

## 1. Executive Summary & Business Context

**J3 Fitness Studio** (formerly known as *Fitness Club Tarsadi*) is a premier strength and fitness facility based in Tarsadi, Kosamba, Gujarat. The software solution provides a comprehensive, dual-purpose digital platform:

1. **A Public Marketing & Member Acquisition Website (`/`)**:
   Presents the studio's athletic identity, equipment zones (Strength Area, Heavy Weights, Cardio Suite), transparent membership durations (Monthly, Quarterly, Half-Yearly, Annual), gallery photo lightboxes, studio location maps, and interactive lead inquiry forms.

2. **An Integrated Admin Management Portal (`/admin/`)**:
   Empowers gym owners and operational managers to register members, manage ongoing memberships, record check-ins and track peak workout hours, manage overdue and pending fee lifecycles, record multi-modal payments (Cash, UPI, Card), generate printable receipts, send automated and manual transactional emails (welcome letters, payment receipts, fee reminders), inspect monthly financial and attendance reports, and perform atomic database backups.

---

## 2. Current Project State & Architecture Evolution

### Historical Context vs Current Reality
- **Original Foundation:** The project originated as a static HTML/CSS prototype relying strictly on browser `LocalStorage` and client-side simulation.
- **Architectural Overhaul:** The application has transitioned to a client-server architecture with persistent server-side storage and backend services:
  - **Single Source of Truth:** Business data is persisted in `data/db.json` on the server filesystem. Browser `LocalStorage` is **not** used for business data.
  - **In-Memory + REST Persistence (`GymDB`):** A custom client-side repository (`js/db.js`) maintains an in-memory cache synchronized with the server's REST endpoints (`/api/data/*`), providing sub-millisecond UI rendering paired with asynchronous server updates.
  - **Zero-Secret Client Principles:** All sensitive API keys, SMTP credentials, and MSG91 authorization tokens reside strictly in server `.env` files.
  - **WhatsApp Elimination:** All fragile, non-scalable `https://api.whatsapp.com` or `mailto:` stubs have been removed in favor of direct server-side transactional email and SMS services.
  - **Communication Phase 1 Sign-Off:** The transactional email subsystem has been completed and verified with dual-provider architecture (**Gmail SMTP** with automatic failover/switch to **Resend REST API**) and 8 pre-compiled branded templates.

```
┌────────────────────────────────────────────────────────────────────────┐
│                           CLIENT BROWSER                               │
│                                                                        │
│   Public Landing Pages             Admin Portal Interfaces             │
│   (index, about, facilities,       (dashboard, members, fees,          │
│    membership, gallery, contact)    payments, receipts, reports, etc.) │
│                 │                                  │                   │
│                 ▼                                  ▼                   │
│          ┌──────────────────────────────────────────────┐              │
│          │         js/data.js (Adapter Layer)           │              │
│          └──────────────────────┬───────────────────────┘              │
│                                 ▼                                      │
│          ┌──────────────────────────────────────────────┐              │
│          │   js/db.js (GymDB In-Memory & REST Client)   │              │
│          │   js/email-client.js & reminder-engine.js    │              │
│          └──────────────────────┬───────────────────────┘              │
└─────────────────────────────────┼──────────────────────────────────────┘
                                  │ HTTP / JSON (REST API)
                                  ▼
┌────────────────────────────────────────────────────────────────────────┐
│                    NODE.JS / EXPRESS BACKEND SERVER                    │
│                               (Port 5000)                              │
│                                                                        │
│   Middlewares: CORS, express.json(), express.static(root)              │
│                                                                        │
│   ┌─────────────────────┐┌────────────────────┐┌─────────────────────┐ │
│   │  /api/data Routes   ││  /api/email Routes ││   /api/sms Routes   │ │
│   │  (CRUD, Sync,       ││  (Status, Test,    ││   (Status, Test,    │ │
│   │   Backup, Restore)  ││   Send, Bulk)      ││    Send - MSG91)    │ │
│   └──────────┬──────────┘└─────────┬──────────┘└──────────┬──────────┘ │
│              │                     │                      │            │
│              ▼                     ▼                      ▼            │
│   ┌─────────────────────┐┌────────────────────┐┌─────────────────────┐ │
│   │  server/data/       ││  Email Providers   ││  server/services/   │ │
│   │  file-db.js         ││  - Gmail SMTP      ││  sms/msg91.provider │ │
│   │  (Atomic JSON writes││  - Resend API      ││  (DLT compliant)    │ │
│   │   with .tmp rename) ││  - Branded Tmplts  ││                     │ │
│   └──────────┬──────────┘└────────────────────┘└─────────────────────┘ │
└──────────────┼─────────────────────────────────────────────────────────┘
               │ fs.readFile / fs.writeFile
               ▼
┌────────────────────────────────────────────────────────────────────────┐
│                           SERVER FILESYSTEM                            │
│                                                                        │
│   data/db.json           (Live Production Database Store)              │
│   data/test-users.json   (Controlled Realistic Verification Dataset)   │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Technology Stack & Design System

### Technology Matrix

| Layer | Technology | Key Capabilities & Rationale |
| :--- | :--- | :--- |
| **Server Runtime** | Node.js (>= 18.x) | Asynchronous I/O, native promise-based filesystem utilities, standard module support. |
| **HTTP Framework** | Express.js (`^4.21.0`) | Lightweight, extensible routing, standard middleware pipeline, JSON body parsing. |
| **Persistence Engine** | Atomic File DB (`file-db.js`) | Zero-dependency, crash-resistant JSON store using atomic `.tmp` write and rename semantics. |
| **Email Transports** | Nodemailer / Resend REST | SMTP pooling, TLS encryption, Resend HTTP API integration with unified provider factory. |
| **SMS Transport** | MSG91 Enterprise REST | India DLT entity and template-compliant transactional messaging with test-mode pausing. |
| **Frontend Framework** | Vanilla HTML5 / ES6+ | Zero build step, instant execution, zero npm dependencies in browser, high performance. |
| **Typography** | Google Fonts (*Inter*) | Ultra-clean, modern geometric grotesque font optimized for dashboard data density. |
| **Vector Engine** | Inline SVG Graphics | Resolution-independent, styled directly via CSS variables (`currentColor`). Zero font-icon latency. |
| **Charting Engine** | Custom Pure SVG Renderers | Native SVG paths and rectangles (`drawLineChart`, `drawBarChart`) with zero external charting overhead. |

### Visual Design Tokens & Palette

The design language follows a high-contrast athletic theme:

```css
:root {
  --bg-primary:      #0E100F; /* Deep charcoal (sidebar, hero, dark contrast cards) */
  --bg-card:         #1A1D1B; /* Secondary dark gray for elevation */
  --bg-canvas:       #F4F5F2; /* Clean off-white canvas for data tables and receipts */
  --accent:          #C8F536; /* Electric Athletic Lime — high visual prominence */
  --accent-hover:    #9ECE19; /* Deep lime for active / hover states */
  --text-primary:    #FFFFFF; /* Pure white for high contrast text on dark backgrounds */
  --text-dark:       #0E100F; /* Charcoal for text on light canvas */
  --text-secondary:  #A1A39D; /* Slate gray for captions, subtitles, and metadata */
  --text-muted:      #71717A; /* Muted gray for inactive or secondary markers */
  --border-dark:     rgba(255, 255, 255, 0.08); /* Subtle dark border */
  --border-light:    rgba(0, 0, 0, 0.08);       /* Clean divider for table rows */
  --success:         #22C55E; /* Emerald green (Paid, Active, Present) */
  --warning:         #F59E0B; /* Amber (Pending fees, Expiring memberships) */
  --danger:          #EF4444; /* Ruby red (Overdue, Expired, Missing email) */
  --info:            #3B82F6; /* Sapphire blue (New inquiries, System info) */
}
```

---

## 4. Complete Directory & File Anatomy

```text
G:\Fitness Club Gym/
├── .env                              # Production environment variables (credentials, ports)
├── .env.example                      # Documented environment blueprint for deployments
├── .gitignore                        # Git exclusion rules (node_modules, logs, .tmp)
├── package.json                      # Workspace script hooks (start, seed:test, db:reset)
├── package-lock.json                 # Pinned workspace package locks
├── MASTER_PROJECT_DOCUMENTATION.md   # [This Document] Definitive System Blueprint
├── README.md                         # Project documentation and audit history
├── PROJECT_DOCUMENTATION.md          # Architectural baseline notes
├── EMAIL_SYSTEM_STATUS.md            # Email system status tracker
├── EMAIL_PHASE_REPORT.md             # Phase 1 sign-off and verification report
├── DEPLOYMENT_CHECKLIST.md           # Pre-launch deployment steps
│
├── [Public Web Application]
│   ├── index.html                    # Homepage (Hero, Facilities, Memberships, Location)
│   ├── about.html                    # About Us (Philosophy, community focus)
│   ├── facilities.html               # Facility zones & gym equipment catalog
│   ├── membership.html               # Membership pricing table & FAQ accordion
│   ├── gallery.html                  # Filterable photo gallery with Lightbox modal
│   ├── contact.html                  # Public inquiry form & Google Maps directions
│   └── trainers.html                 # Direct meta-refresh redirect to homepage
│
├── [Admin Management Portal] (/admin/)
│   ├── login.html                    # Authentication screen with session guard
│   ├── dashboard.html                # Executive KPI metrics, line chart, expiring list
│   ├── members.html                  # Member directory, search, filter, Add Member modal
│   ├── member-profile.html           # 360° individual profile (stats, ledger, receipts)
│   ├── attendance.html               # Attendance logs, peak hour calculator, bar chart
│   ├── fees.html                     # Pending fee ledger, bulk email reminder modal
│   ├── payments.html                 # Financial transaction history & payment entry
│   ├── receipts.html                 # Printable official payment receipts & email trigger
│   ├── reports.html                  # Monthly financial breakdown, analytics, CSV exports
│   ├── inquiries.html                # Public website lead tracker & conversion pipeline
│   └── settings.html                 # Gym configuration, live email health, JSON backup
│
├── css/
│   ├── style.css                     # Design tokens, public components, modals, toasts
│   ├── admin.css                     # Admin layout, sidebar, tables, cards, stat widgets
│   └── responsive.css                # Breakpoints (desktop, 1024px tablet, 640px mobile)
│
├── js/
│   ├── db.js                         # GymDB: Client-side repository, memory cache & REST sync
│   ├── data.js                       # Legacy backward-compatible adapter routing to GymDB
│   ├── main.js                       # UI controller: SVG charts, modals, toast dispatcher
│   ├── admin.js                      # Admin layout manager: sidebar drawer, logout handlers
│   ├── navigation.js                 # Public navbar scroll listener & mobile drawer
│   ├── sidebar.js                    # Admin sidebar template injector & active links
│   ├── members.js                    # Member table pagination, sorting, Add Member flow
│   ├── attendance.js                 # Attendance filtering, calculations, check-in dialogs
│   ├── email-client.js               # Frontend REST client for /api/email/* endpoints
│   └── reminder-engine.js            # Reminder calculations, deduplication, campaigns
│
├── server/
│   ├── server.js                     # Express app bootstrap, static server, error handler
│   ├── package.json                  # Backend dependencies (express, cors, dotenv, axios)
│   ├── package-lock.json             # Server dependency locks
│   ├── data/
│   │   └── file-db.js                # Atomic FileDB layer (JSON reads/writes with .tmp rename)
│   ├── routes/
│   │   ├── data.routes.js            # Full CRUD REST endpoints, sync, backup & restore
│   │   ├── email.routes.js           # Email status, single dispatch, bulk campaign routes
│   │   └── sms.routes.js             # SMS status, single dispatch, test endpoints
│   ├── services/
│   │   ├── email/
│   │   │   ├── provider.factory.js   # Dynamic provider factory (Gmail vs Resend)
│   │   │   ├── email-provider.js     # Abstract Base Provider interface & validations
│   │   │   ├── gmail-smtp.provider.js# Nodemailer Gmail SMTP provider with exponential backoff
│   │   │   ├── resend.provider.js    # Resend REST API provider implementation
│   │   │   ├── email-templates.js    # 8 responsive, branded HTML & text template builders
│   │   │   └── index.js              # Service export gateway
│   │   └── sms/
│   │       ├── sms-provider.js       # Abstract SMS provider interface
│   │       └── msg91.provider.js     # MSG91 flow provider with DLT parameters
│   ├── scripts/
│   │   ├── seed-test-users.js        # Script to inject realistic test data into db.json
│   │   ├── seed.js                   # Lightweight seeder utility
│   │   └── reset-db.js               # Resets db.json to clean empty production state
│   └── utils/
│       └── phone.js                  # E.164 phone normalizer (+91 Indian mobile standards)
│
├── data/
│   ├── db.json                       # Active JSON database
│   ├── test-users.json               # 15 realistic members with edge-case payment states
│   └── test-users.example.json       # Template structure for test users
│
├── docs/
│   └── GMAIL_SMTP_SETUP.md           # Step-by-step Gmail App Password configuration guide
│
└── assets/
    └── images/generated/             # Studio photography assets (hero, cardio, weights)
```

---

## 5. Database Architecture & Data Models (Schema)

The entire persistent store is managed within `data/db.json`. Below are the primary entity schemas:

### 1. `members` Collection
Represents individual athletes registered with the gym.
```json
{
  "id": "TEST-001",
  "memberId": "TEST-001",
  "name": "Arjun Patel",
  "phone": "919876543210",
  "displayPhone": "+91 98765 43210",
  "email": "arjun.patel@example.com",
  "gender": "Male",
  "age": 28,
  "address": "Kosamba, Gujarat",
  "bloodGroup": "O+",
  "emergencyContact": "+91 9988776655",
  "planId": "annual",
  "membership": "Annual Plan",
  "joinDate": "2026-01-15",
  "expiryDate": "2027-01-15",
  "feeAmount": 13000,
  "feeStatus": "Paid",
  "feeDueDate": "2026-01-15",
  "pendingAmount": 0,
  "status": "Active",
  "notes": "Regular morning session member",
  "createdAt": "2026-09-29T05:55:44.771Z",
  "updatedAt": "2026-09-29T05:55:44.772Z"
}
```
*Key Enums & Validations:*
- `status`: `'Active'` | `'Expired'` | `'Irregular'`
- `feeStatus`: `'Paid'` | `'Pending'` | `'Overdue'`
- `planId`: Matches an ID in the `memberships` collection.

### 2. `memberships` Collection
Defines available pricing packages.
```json
{
  "id": "quarterly",
  "name": "Quarterly Plan",
  "durationMonths": 3,
  "price": 4000,
  "feeAmount": 4000
}
```

### 3. `payments` Collection
Ledger entries tracking fee settlements and receipts.
```json
{
  "id": "RCP-TEST-001",
  "memberId": "TEST-001",
  "memberName": "Arjun Patel",
  "date": "2026-01-15",
  "amount": 13000,
  "method": "UPI",
  "reference": "UPI-9876543210",
  "plan": "Annual Plan",
  "status": "Paid",
  "dueDate": null,
  "notes": "Annual upfront payment",
  "createdAt": "2026-09-29T05:55:44.772Z"
}
```
*Payment Methods:* `'UPI'` | `'Cash'` | `'Card'` | `'Bank Transfer'` | `'Other'`

### 4. `attendance` Collection
Individual daily check-in events.
```json
{
  "id": "ATT-001",
  "memberId": "TEST-001",
  "memberName": "Arjun Patel",
  "date": "2026-08-15",
  "checkIn": "06:30",
  "checkOut": "07:45",
  "status": "Present",
  "createdAt": "2026-08-15T01:00:00.000Z"
}
```

### 5. `inquiries` Collection
Prospective member leads captured from the public contact page.
```json
{
  "id": "INQ001",
  "name": "Rahul Verma",
  "phone": "+91 98251 12345",
  "email": "rahul.v@example.com",
  "plan": "Quarterly Plan",
  "message": "Interested in evening strength training batches.",
  "date": "2026-09-28",
  "status": "New",
  "notes": "Follow up via phone on weekend",
  "createdAt": "2026-09-28T09:30:00.000Z"
}
```
*Statuses:* `'New'` | `'Contacted'` | `'Converted'` | `'Closed'`

### 6. `reminders` Collection (Anti-Duplicate Guard)
Used by `ReminderEngine` to enforce idempotency and avoid spamming members.
```json
{
  "id": "REM-1727599000-A1B2",
  "memberId": "TEST-005",
  "reminderType": "FEE_DUE",
  "channel": "email",
  "targetDate": "2026-09-29",
  "campaignId": "CAMP_FEE_2026-09-29_XYZ123",
  "sentAt": "2026-09-29T06:00:00.000Z"
}
```

### 7. `messages` Collection
Transactional log of every email and SMS dispatched by the server.
```json
{
  "id": "MSG-001",
  "recipient": "arjun.patel@example.com",
  "subject": "Official Fee Receipt — J3 Fitness Studio",
  "template": "PAYMENT_RECEIPT",
  "channel": "email",
  "status": "DELIVERED",
  "provider": "GMAIL_SMTP",
  "providerId": "<abc-123@smtp.gmail.com>",
  "sentAt": "2026-09-29T06:05:00.000Z"
}
```

### 8. `settings` Collection
Global gym business metadata, reminder intervals, and service preferences.
```json
{
  "gymInfo": {
    "name": "J3 Fitness Studio",
    "tagline": "Train Hard. Live Strong.",
    "address": "Shop No. 309–318, Shrddha Plaza, Near V. S. Patel School, Tarsadi, Kosamba, Gujarat 394120",
    "phone": "+91 99258 62362",
    "email": "j3fitnessstudio@gmail.com",
    "currency": "₹"
  },
  "reminderRules": {
    "feeDueDays": [7, 3, 0],
    "feeOverdue": true,
    "expiringDays": [7, 3, 1, 0],
    "expired": true,
    "channels": {
      "feeDue": { "sms": true, "email": true },
      "feeOverdue": { "sms": true, "email": true },
      "expiring": { "sms": true, "email": true },
      "expired": { "sms": true, "email": true }
    }
  },
  "environmentMode": "PRODUCTION"
}
```

---

## 6. System Workflows & End-to-End Logic Flows

```
┌────────────────────────────────────────────────────────────────────────┐
│                        CORE LOGIC FLOW OVERVIEW                        │
│                                                                        │
│   [Public Visitor] ───► Submits Inquiry ───► Inquiries Pipeline       │
│                                                     │                  │
│                                                     ▼                  │
│   [Admin Staff]    ───► Logs In ───► Add Member ──► Auto-Welcome Email │
│                                         │                              │
│                                         ▼                              │
│                                    Records Check-in ──► Analytics      │
│                                         │                              │
│                                         ▼                              │
│                         Fee Due / Overdue Trigger                      │
│                                         │                              │
│                                         ▼                              │
│                         Deduplication Check (No Spam)                  │
│                                         │                              │
│                                         ▼                              │
│                         Dispatch Branded Email Reminder                │
│                                         │                              │
│                                         ▼                              │
│                         Member Pays ──► Receipt Generated & Emailed    │
└────────────────────────────────────────────────────────────────────────┘
```

### 6.1 Visitor Inquiry & Lead Conversion Flow
1. **Visitor Submission (`contact.html`):** Visitor enters full name, 10-digit phone number, optional email, desired membership plan, and query message.
2. **Form Validation:** Client validates mandatory fields (`name`, `phone`, `message`).
3. **Storage Trigger:** `saveInquiries()` invokes `GymDB.inquiries.create()` which generates an `INQ###` identifier.
4. **Backend Sync:** An HTTP POST is sent to `/api/inquiries`. The record is written atomically to `data/db.json`.
5. **Admin Review (`admin/inquiries.html`):** The operational staff views the new inquiry highlighted in the dashboard.
6. **Conversion Action:** Admin contacts the lead, clicks **"Convert to Member"**, which pre-populates `admin/members.html?action=add` with the lead's details and updates the inquiry status to `'Converted'`.

### 6.2 Authentication & Admin Route Guard Flow
1. **Entry Point (`admin/login.html`):** User submits credentials (`admin` / secure password).
2. **Backend Authentication:** Evaluated server-side via `POST /api/auth/login` using `bcrypt.compare()` against the Google Sheets `AdminUsers` worksheet.
3. **Session Persistence:** Generates a cryptographically random session token stored in an HTTP-only, `SameSite: Lax`, Secure cookie with a 30-minute idle inactivity timeout.
4. **Server Route Guard:** Any unauthenticated request to `/admin/*.html` returns an immediate `302 Found` redirect to `/admin/login.html`.
5. **Client-Side Auth Shield (`js/admin.js`):** Every protected page hides content by default via `<style id="auth-shield">` and only reveals the interface once `checkAuthSession()` successfully verifies the active session with `/api/auth/me`. Direct `file://` access is strictly blocked.
5. **Logout Action:** Removes `'gym_admin_auth'` from `sessionStorage` and returns to `login.html`.

### 6.3 Member Registration & Automated Onboarding Flow
1. **Trigger:** Staff clicks `Add Member` in `admin/members.html` or quick action in `dashboard.html`.
2. **Payload Collection:** Name, phone, email, selected plan, join date, calculated expiry date.
3. **Repository Execution:** `GymDB.members.create(data)` generates ID (`GYM###` or `TEST-###`), updates the in-memory array, and sends `POST /api/members`.
4. **Persistence:** `server/routes/data.routes.js` appends the member and saves `data/db.json`.
5. **Automated Welcome Email:**
   ```javascript
   if (email && window.EmailClient && window.ReminderEngine) {
     window.ReminderEngine.sendEmail(newMember, 'WELCOME');
   }
   ```
   - Resolves the `WELCOME` HTML template.
   - Dispatches via active provider (**Gmail SMTP**).
   - Records the dispatch in `data/db.json` -> `messages`.
   - Runs asynchronously to prevent blocking the UI.

### 6.4 Daily Attendance & Habit Analytics Flow
1. **Check-in Action (`admin/attendance.html`):** Admin selects a member, specifies check-in timestamp (defaulting to current local time), and confirms.
2. **Persistence:** `GymDB.attendance.record(data)` posts to `/api/attendance`.
3. **Calculations in Real Time (`js/attendance.js`):**
   - **Attendance Percentage:** $\frac{\text{Present Active Members}}{\text{Total Active Members}} \times 100\%$
   - **Peak Hour Analysis:** Groups check-in times by hour of day ($06:00, 07:00, \dots, 21:00$) and surfaces the mode.
   - **Irregular Attendance Flag:** Members attending below the threshold (default: 50%) are tagged with an `'Irregular'` status badge.

### 6.5 Fee Cycle, Pending Dues & Automated Reminders Flow
1. **Calculation:** Fees are categorized based on `feeDueDate` and `feeStatus`:
   - If today is past `feeDueDate` and status is not `'Paid'`, status becomes `'Overdue'`.
   - If today is within reminder threshold (e.g. 7 days prior), it is marked `'Pending'`.
2. **Reminder Triggering (`admin/fees.html`):**
   - **Single Reminder:** Staff clicks email icon on an individual row, opening a pre-populated modal.
   - **Bulk Reminders:** Staff clicks **"Bulk Email Reminder"**.
3. **Deduplication Engine (`js/reminder-engine.js`):**
   - Validates recipient email syntax.
   - Inspects `db.reminders` for identical `[memberId, reminderType, targetDate, channel]`.
   - If already sent today, skips silently to prevent spam.
   - For fresh dispatches, issues `POST /api/email/bulk` with campaign identifier.
   - Logs completed dispatches into `reminders` and `messages`.

### 6.6 Payment Processing, Receipting & Proof Dispatch Flow
1. **Payment Entry:** Admin clicks **"Record Payment"** in `admin/payments.html`, `admin/members.html`, or `admin/fees.html`.
2. **Data Model Update:**
   - Adds a record to `payments` with unique `RCP-######`.
   - Finds any matching pending/overdue ledger record and sets its status to `'Paid'`.
   - Sets the member's `feeStatus` to `'Paid'` and updates `pendingAmount = 0`.
3. **Receipt Generation (`admin/receipts.html` & `admin/member-profile.html`):**
   - Formats a receipt with gym details, tax notes, member info, plan duration, amount, and payment mode.
4. **Dispatch Options:**
   - **Direct Print / PDF Export:** Formatted `@media print` CSS strips navigation elements and renders on standard receipt paper or PDF.
   - **Digital Receipt Email:** Staff clicks **"Email Receipt"**, triggering `EmailClient.send()` with the `PAYMENT_RECEIPT` template.

### 6.7 Atomic Backup & Disaster Recovery Flow
1. **Export (`GET /api/backup`):**
   - Express server reads current `data/db.json`.
   - Packages it into `{ version: 1, appName: "J3 Fitness Studio", exportedAt: "<ISO>", data: { ... } }`.
   - Sets `Content-Disposition: attachment; filename="j3-fitness-backup-YYYY-MM-DD.json"`.
2. **Restore (`POST /api/restore`):**
   - Staff selects a backup file via file picker on `admin/settings.html`.
   - Client sends JSON payload to `/api/restore`.
   - Server verifies presence of required collections (`members`, `payments`, `attendance`, `settings`).
   - Server performs an atomic write to `data/db.json` via a `.tmp` file.
   - Client invokes `GymDB.sync()`, refreshing the in-memory cache and updating all UI components without a full page reload.

---

## 7. REST API Endpoints Specification

### 7.1 System Health
- **`GET /api/health`**
  - **Purpose:** Verifies backend availability and database read access.
  - **Success Response (200 OK):**
    ```json
    {
      "status": "healthy",
      "database": "connected",
      "timestamp": "2026-11-14T05:25:00.000Z",
      "service": "J3 Fitness Studio Backend API"
    }
    ```

### 7.2 Core Data Operations (`server/routes/data.routes.js`)
- **`GET /api/sync/all`**: Returns the entire `db.json` database object.
- **`POST /api/sync/:collection`**: Overwrites a complete collection (`members`, `payments`, `attendance`, etc.).
- **`GET /api/backup`**: Streams a downloadable backup JSON file.
- **`POST /api/restore`**: Validates and restores database state from an uploaded JSON document.
- **`GET /api/:collection`**: Returns all documents from a specific collection.
- **`GET /api/:collection/:id`**: Returns a single entity by ID.
- **`POST /api/:collection`**: Inserts a new entity.
- **`PUT /api/:collection/:id`**: Updates an existing entity by ID.
- **`DELETE /api/:collection/:id`**: Removes an entity by ID.

### 7.3 Email Integration (`server/routes/email.routes.js`)
- **`GET /api/email/status`**: Returns health, configuration state, active provider name, and sender email.
- **`POST /api/email/test`**: Dispatches a test email to `{ "to": "user@example.com" }`.
- **`POST /api/email/send`**: Dispatches a transactional email. Supports raw text/HTML or template rendering:
  ```json
  {
    "to": "member@example.com",
    "template": "PAYMENT_RECEIPT",
    "data": {
      "name": "Arjun Patel",
      "amount": "₹13,000",
      "receiptId": "RCP-001",
      "plan": "Annual Plan",
      "date": "15 Jan 2026",
      "method": "UPI"
    },
    "memberId": "TEST-001",
    "reminderType": "PAYMENT_RECEIPT"
  }
  ```
- **`POST /api/email/bulk`**: Batched campaign dispatch with chunking and individual recipient deduplication.

### 7.4 SMS Integration (`server/routes/sms.routes.js`)
- **`GET /api/sms/status`**: Checks MSG91 auth key, sender ID, and active feature flag.
- **`POST /api/sms/send`**: Sends single SMS message using DLT templates.
- **`POST /api/sms/test`**: Dispatches single verification SMS.
- *Note:* If `COMMUNICATION_TEST_MODE=email_only` is set in `.env`, SMS dispatch routes return a `PAUSED` code to protect SMS balance during email-only test phases.

---

## 8. Client-Side Data Architecture (`GymDB` & `data.js`)

The frontend uses a dual-layer data architecture:

```
┌────────────────────────────────────────────────────────┐
│                   UI Views & Modals                    │
│   (calls getMembers(), saveMembers(), GymDB.*)         │
└──────────────────────────┬─────────────────────────────┘
                           │
                           ▼
┌────────────────────────────────────────────────────────┐
│               js/data.js (Adapter Layer)               │
│   Provides legacy synchronous function signatures      │
│   Transparently delegates read/write calls to GymDB    │
└──────────────────────────┬─────────────────────────────┘
                           │
                           ▼
┌────────────────────────────────────────────────────────┐
│               js/db.js (GymDB Repository)              │
│   - Holds in-memory copy of all collections (_store)   │
│   - Synchronous reads: GymDB.members.getAll()          │
│   - Optimistic local updates                           │
│   - Dispatches async fetch to /api/* backend routes    │
│   - Triggers 'gymdb:ready' event on synchronization    │
└────────────────────────────────────────────────────────┘
```

### Why this design works:
1. **Zero UI Latency:** Reading members, computing filter results, and rendering SVG charts occurs synchronously in memory without network lag.
2. **Transparent Persistence:** When an admin registers a member or records a payment, `GymDB` updates its memory store instantly, updates the DOM, and fires off an async HTTP request to persist changes to `data/db.json`.
3. **Graceful Fallback:** If the backend server is temporarily restarted, the frontend continues operating on its cached state and resynchronizes via `GymDB.sync()` upon reconnection.

---

## 9. Communication & Notification Subsystem (Email & SMS)

### Provider Factory Pattern
The server uses a provider factory (`server/services/email/provider.factory.js`) that dynamically instantiates the correct service:
- **`GmailSMTPProvider` (Default / Recommended):** Uses Nodemailer over direct SSL (`port 465`). Optimized for standard gym volumes (~500 emails/day) with zero external SaaS fees. Includes exponential backoff for transient network issues.
- **`ResendProvider` (High-Volume Fallback):** Uses Resend's REST API. Activated by setting `EMAIL_PROVIDER=resend` in `.env`.

### Email Template Catalog (`server/services/email/email-templates.js`)
All templates share a responsive layout with brand styling (`#0E100F` background, `#1A211B` cards, `#C8F536` lime accents):

1. **`WELCOME`**: Sent on member creation. Contains member ID, plan details, join/expiry dates, and gym rules.
2. **`PAYMENT_RECEIPT`**: Sent on fee settlement. Contains official receipt ID, amount, plan name, payment mode, and date.
3. **`FEE_REMINDER`**: Friendly reminder sent 7, 3, or 0 days before fee due date.
4. **`FEE_OVERDUE`**: Notice for overdue fees with payment instructions.
5. **`MEMBERSHIP_EXPIRY`**: Warning that membership is expiring in 7, 3, or 1 day(s).
6. **`MEMBERSHIP_EXPIRED`**: Renewal invitation after expiration.
7. **`PAYMENT_CONFIRMATION`**: Brief acknowledgement of receipt of payment.
8. **`CUSTOM`**: Free-form subject and body sent manually by the gym manager.

---

## 10. Frontend UI/UX, Charting & Component System

### Custom SVG Charting Engine (Zero External Libraries)
The project intentionally avoids heavy libraries like Chart.js or D3. Lightweight custom renderers in `js/main.js` generate SVG elements:

- **Attendance Trend Line Chart (`drawLineChart`):**
  - Computes max/min scaling.
  - Draws grid lines and dates on the X-axis.
  - Builds an SVG `<path>` with bezier curves or polyline segments.
  - Adds interactive data points with hover tooltips.

- **Weekly / Monthly Bar Chart (`drawBarChart`):**
  - Generates proportional SVG `<rect>` elements styled with rounded top borders.
  - Applies accent colors (`#C8F536`) to highlight peak days.

### UI Components
- **Modal System:** Standard `.modal-backdrop` and `.modal` architecture with focus trap, backdrop blur, ESC key closing, and `data-modal-open` / `data-modal-close` attribute listeners.
- **Toast Notifications:** `showToast(message, type, title)` creates animated toasts in the bottom-right corner with 4-second auto-dismiss.
- **Data Table Engine:** Client-side search filtering, multi-condition status/membership filters, pagination controls, and CSV export.

---

## 11. Configuration, Environment Variables & Security

### Environment Configuration (`.env`)
```ini
# Server Port
PORT=5000

# Active Email Provider ('gmail' or 'resend')
EMAIL_PROVIDER=gmail

# Gmail SMTP Configuration
GMAIL_SMTP_USER=j3fitnessstudio@gmail.com
GMAIL_SMTP_APP_PASSWORD=xxxx-xxxx-xxxx-xxxx
GMAIL_SMTP_HOST=smtp.gmail.com
GMAIL_SMTP_PORT=465
GMAIL_SMTP_SECURE=true
EMAIL_FROM_NAME="J3 Fitness Studio"
EMAIL_REPLY_TO=j3fitnessstudio@gmail.com

# Resend Alternative (Optional)
RESEND_API_KEY=
RESEND_FROM_EMAIL=
RESEND_FROM_NAME="J3 Fitness Studio"

# SMS MSG91 Configuration
MSG91_AUTH_KEY=
MSG91_SENDER_ID=
MSG91_DLT_TE_ID_FEE=
MSG91_DLT_TE_ID_EXPIRY=

# Feature Flags
COMMUNICATION_TEST_MODE=email_only
```

### Security Considerations & Guardrails
- **Zero Secrets in Frontend:** No SMTP credentials or API keys exist in client-side code.
- **Input Sanitization:** Recipient email and phone numbers are validated before transmission.
- **Atomic Writes:** FileDB updates write to a `.tmp` file before renaming, preventing file truncation or corruption if the server crashes mid-write.
- **Production Authentication & Account Security:** Passwords are encrypted with bcrypt. Sessions are secured via HTTP-only cookies with a 30-minute idle timeout. Brute-force attacks are actively blocked via a 5-failed-attempt account lockout policy. Direct access to `/admin` without a session is blocked at the HTTP route level.

---

## 12. Testing, QA Suites & Current Production Verification

### Automated Test Suites
1. **Gmail SMTP & Provider Suite (`test_gmail_smtp.js`):**
   - 46 automated unit and integration tests verifying provider initialization, status reporting, email validation, template rendering, and retry policies.
2. **Production Mode Audit (`test_email_production.js`):**
   - Verifies all admin HTML pages have valid script tags and that zero client-side `mailto:` links remain.
3. **Data Consistency Suite (`test_data_consistency.js`):**
   - Tests CRUD operations, foreign key integrity between `members` and `payments`, and atomic JSON file writing.

### Verification Status Matrix

| Module | Verification Test | Status | Evidence / Notes |
| :--- | :--- | :---: | :--- |
| **Server Boot** | Health check `GET /api/health` | ✅ PASS | Returns `healthy`, connects to `data/db.json`. |
| **Member CRUD** | Create, Read, Update, Delete | ✅ PASS | Memory updates immediately; `data/db.json` syncs. |
| **Fee Reminders** | Deduplication check | ✅ PASS | Duplicate dispatches on the same date are skipped. |
| **Welcome Email** | Trigger on member creation | ✅ PASS | Triggers `ReminderEngine.sendEmail(..., 'WELCOME')`. |
| **Receipt Email** | Transactional receipt dispatch | ✅ PASS | Dispatches `PAYMENT_RECEIPT` with receipt ID. |
| **Reports Layout** | Grid styling on responsive screens | ✅ PASS | 4-column desktop / 2×2 tablet / 1-column mobile. |
| **Data Backup** | JSON export and file restore | ✅ PASS | Downloadable `.json` file restores cleanly. |

---

## 13. Known Limitations, Technical Debt & Next Steps

### Known Limitations
1. **Offline Queue:** If the backend is unreachable when an admin clicks "Send Email", a network error toast appears immediately. An offline IndexedDB queue could retry failed dispatches when reconnected.

### Future Roadmap
- **Phase 2 (Auth & User Roles):**
  - Implement bcrypt password hashing and HTTP-only cookie JWT sessions.
  - Role-based permissions (Super Admin, Front Desk Staff, Trainer).
- **Phase 3 (Biometrics & Access Gates):**
  - Integrate local biometric fingerprint/RFID turnstile hardware with `/api/attendance` via LAN webhooks.
- **Phase 4 (Member Self-Service Portal):**
  - PWA for gym members to view attendance streaks, upcoming dues, and download receipts directly on mobile.

---

## 14. Quick Operations & Command Reference

### Starting the Application
```bash
# Start backend server (serves both API and static frontend on port 5000)
node server/server.js

# Or start with automatic restart during development
npm run dev --prefix server
```

### Seeding & Database Maintenance
```bash
# Inject realistic test members with various payment states
npm run seed:test

# Reset database to empty production state (0 members, 0 payments)
npm run db:reset
```

### Accessing the Web Application
- **Public Website:** `http://localhost:5000/index.html`
- **Admin Portal:** `http://localhost:5000/admin/login.html`
  - **Username:** `admin`
  - **Password:** `Admin@J3Studio2026!` (Configurable via Settings UI or `npm run admin:reset`)
- **API Health:** `http://localhost:5000/api/health`
- **Database Backup:** `http://localhost:5000/api/backup`

---

*Documentation maintained by J3 Fitness Studio Engineering.*  
*Last updated: November 2026.*

