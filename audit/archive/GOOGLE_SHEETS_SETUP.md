# J3 FITNESS STUDIO — GOOGLE SHEETS SETUP & CONFIGURATION MANUAL

**Database Engine:** Google Sheets API v4  
**Author:** Senior Database Engineer  
**Spreadsheet:** `J3 Fitness Studio - Production Database`  
**Spreadsheet ID:** `1At55CqEB6mpcalNf0XjdomU7uEMBY_3ES67EZz-vQJk`  
**Service Account:** `j3-fitness-backend@j3-fitness-studio.iam.gserviceaccount.com`  
**Status:** Live & Connected (Verified)  

---

## 1. Overview

Google Sheets serves as the primary relational-style production database for J3 Fitness Studio. It provides zero-cost cloud hosting, real-time visual inspection for gym management, automatic version history, and native data export capabilities.

---

## 2. Google Cloud Platform (GCP) Configuration

### Step 1: GCP Project & API Activation
1. Create a project in [Google Cloud Console](https://console.cloud.google.com/) named `j3-fitness-studio`.
2. Enable the **Google Sheets API**:
   - Navigate to **APIs & Services** -> **Library**.
   - Search for **Google Sheets API** and click **Enable**.

### Step 2: Service Account Creation
1. Go to **APIs & Services** -> **Credentials**.
2. Click **Create Credentials** -> **Service Account**.
   - Service account name: `j3-fitness-backend`
   - Service account ID: `j3-fitness-backend@j3-fitness-studio.iam.gserviceaccount.com`
3. Click **Create and Continue**, then click **Done**.

### Step 3: Key Generation
1. In the Service Accounts list, click on `j3-fitness-backend`.
2. Navigate to the **Keys** tab.
3. Click **Add Key** -> **Create new key** -> Select **JSON**.
4. Save the downloaded JSON file.
5. In your local development environment, store this file securely at:
   `server/config/google-service-account.json` (Ensure this path is listed in `.gitignore`).

### Step 4: Share Spreadsheet with Service Account
1. Open your Google Spreadsheet:
   `https://docs.google.com/spreadsheets/d/1At55CqEB6mpcalNf0XjdomU7uEMBY_3ES67EZz-vQJk/edit`
2. Click the **Share** button in the top right.
3. Add the service account email:
   `j3-fitness-backend@j3-fitness-studio.iam.gserviceaccount.com`
4. Set permission role to **Editor**.
5. Uncheck "Notify people" and click **Share**.

---

## 3. Active Worksheets Schema

The production spreadsheet consists of exactly 8 worksheets (Attendance has been dropped):

| Sheet # | Worksheet Title | Primary Key | Description |
| :---: | :--- | :--- | :--- |
| 1 | `Members` | `id` (`GYM-000001`) | Full member profiles, plans, and financial status |
| 2 | `Memberships` | `id` (`monthly`) | Available membership plans, duration, pricing |
| 3 | `Payments` | `id` (`RCP-000001`) | Financial transaction ledger and receipts |
| 4 | `Inquiries` | `id` (`INQ-000001`) | Public visitor inquiries and sales leads |
| 5 | `Reminders` | `id` (`REM-000001`) | Expiry and fee reminder notifications log |
| 6 | `Messages` | `id` (`MSG-000001`) | Email dispatch audit log |
| 7 | `Settings` | `key` (`gymInfo`) | Gym branding, business rules, and system config |
| 8 | `AdminUsers` | `id` (`ADM-000001`) | Administrative users with bcrypt password hashes |

---

## 4. Verification and Health Diagnostic Commands

To verify Google Sheets connectivity at any time:

```bash
# 1. Run live Google Sheets diagnostic verification
node scripts/verify-google-sheets.js

# 2. Run full CRUD roundtrip test
node scripts/verify-live-crud.js

# 3. Check health status via API
curl http://localhost:5000/api/health/database
```

