# J3 FITNESS STUDIO — ADMINISTRATOR USER MANUAL & OPERATIONS GUIDE

**Audience:** Gym Owners, Managers & Front-Desk Staff  
**System:** J3 Fitness Studio Management Platform  
**Live Portal:** `https://<your-domain>/admin/login.html`  
**Date:** November 14, 2026  

---

## 1. System Access & Authentication

### 1.1 Logging In
1. Open your browser and navigate to `/admin/login.html`.
2. Enter your credentials:
   - **Username**: `admin`
   - **Password**: Provided securely during onboarding (e.g., `Admin@J3Studio2026!`).
3. Click **Sign In**.
4. Upon successful login, you are directed to the **Admin Dashboard**.

### 1.2 Changing Your Password
1. Navigate to **Settings** (`settings.html`) in the left navigation sidebar.
2. Locate the **Change Admin Password** section.
3. Enter your current password and specify a strong new password (minimum 8 characters, combination of uppercase, lowercase, numbers, and symbols).
4. Click **Update Password**.

---

## 2. Navigating the Dashboard

The dashboard provides real-time visibility into the studio's operations:
- **Total Members KPI**: Total registered members in the gym.
- **Active Inquiries KPI**: Unconverted leads submitted via the public contact forms.
- **Pending Fees KPI**: Total outstanding unpaid fees across all active members.
- **This Month's Collection KPI**: Sum of all payments received in the current calendar month.
- **Membership Plans Overview**: Visual cards displaying enrollment counts across Monthly, Quarterly, Half-Yearly, and Annual plans.
- **Pending Fees Quick List**: Top accounts with overdue payments and quick payment shortcuts.

---

## 3. Member Management

### 3.1 Registering a New Member
1. Click **Members** in the sidebar (`members.html`).
2. Click the **+ Add Member** button in the top right.
3. Complete the registration form:
   - **Full Name**: e.g., *Suresh Patel*
   - **Phone**: Primary contact number (used for WhatsApp/SMS notifications)
   - **Email**: Optional (used for automated digital PDF receipts)
   - **Membership Plan**: Select *Monthly*, *Quarterly*, *Half-Yearly*, or *Annual*
   - **Join Date**: Defaults to today
   - **Fee Amount**: Pre-fills based on selected plan; adjust if discount applies
   - **Initial Payment**: Enter payment amount if paid immediately, or leave ₹0 for pending balance
4. Click **Save Member**.
5. The system automatically assigns a monotonic Member ID (`GYM-000001`, `GYM-000002`, etc.) and synchronizes the record to Google Sheets.

### 3.2 Viewing Member Profiles & History
1. In the **Members** list, click the 👁 (**View Profile**) icon.
2. The **Member Profile** (`member-profile.html`) displays:
   - Personal details (Age, Gender, Blood Group, Emergency Contact)
   - Membership expiry badge with countdown days
   - Complete financial payment history and receipts
3. Use the **Edit Member** form to update contact information or personal notes.

---

## 4. Financial Management & Fee Collection

### 4.1 Recording a Payment
1. Navigate to **Fees & Pending** (`fees.html`) or **Payments** (`payments.html`).
2. Click **Record Payment** or the 💳 icon next to any member with dues.
3. Enter the transaction details:
   - **Member**: Select member from list
   - **Amount**: Enter the installment amount in ₹
   - **Payment Method**: Select *Cash*, *UPI*, *Card*, or *Bank Transfer*
   - **Transaction Reference**: UPI UTR or receipt reference number (prevents duplicate entries)
   - **Notes**: Optional remarks
4. Click **Submit Payment**.
5. The system:
   - Generates a unique receipt ID (`RCP-000001`).
   - Deducts the payment from the member's `pendingAmount`.
   - Transitions `feeStatus` (`Partial` if balance remains, `Paid` if fully cleared).
   - Automatically emails an HTML digital payment receipt if the member has an email address configured.

### 4.2 Membership Renewals
1. When a member's cycle ends, open their profile or click **Renew** in the Members list.
2. Select the renewal plan (e.g., *Annual Plan*).
3. The expiry date automatically extends from the current expiry date (or today if already expired).
4. Enter renewal payment details and confirm.

---

## 5. Website Inquiries & Lead Conversion

1. Visitors submitting forms on the public website automatically appear in **Inquiries** (`inquiries.html`).
2. Review prospect details, preferred plan, and message.
3. Click **Convert to Member**:
   - The system opens the member creation modal with the prospect's name, phone, and email pre-filled.
   - Assign a plan and confirm.
   - The inquiry status transitions to `Converted` and links directly to the new gym member.

---

## 6. Reports & Data Export

1. Navigate to **Monthly Reports** (`reports.html`).
2. Review:
   - Revenue collection trend chart
   - Plan enrollment distribution
   - Members expiring in the next 30 days
3. Click **Export CSV** to download a spreadsheet copy of any data table for accounting or offline review.

