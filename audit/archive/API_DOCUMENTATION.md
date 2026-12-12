# J3 FITNESS STUDIO — REST API SPECIFICATION
**Document Reference:** `API_DOCUMENTATION.md`  
**Base URL:** `http://localhost:5000/api` (or production domain)  
**Security Standard:** HTTP-Only Secure Cookies, CSRF/CORS Protection, Rate Limiting, Role-Based Access Control (RBAC)  
**Data Format:** JSON (`application/json`)  
**Single Source of Truth:** Google Sheets Database Service / Fallback Engine

---

## 1. Authentication & Security Endpoints

### 1.1 Admin Login
- **Endpoint:** `POST /api/auth/login`
- **Rate Limit:** 15 requests per 5 minutes per IP address.
- **Request Headers:** `Content-Type: application/json`
- **Request Body:**
  ```json
  {
    "username": "admin",
    "password": "your_password"
  }
  ```
- **Response Headers:** `Set-Cookie: gym_session=<token>; Path=/; HttpOnly; SameSite=Lax`
- **Success Response (200 OK):**
  ```json
  {
    "success": true,
    "message": "Authentication successful.",
    "token": "4a7b9c...",
    "user": {
      "id": "USR-000001",
      "username": "admin",
      "role": "Super Admin",
      "fullName": "Gym Manager",
      "email": "j3fitnessstudio@gmail.com"
    }
  }
  ```
- **Error Responses:**
  - `400 Bad Request`: `{ "success": false, "error": "Username and password are required." }`
  - `401 Unauthorized`: `{ "success": false, "error": "Invalid username or password." }`
  - `429 Too Many Requests`: `{ "success": false, "error": "Too many login attempts. Please try again after 5 minutes." }`

### 1.2 Session Status
- **Endpoint:** `GET /api/auth/me`
- **Description:** Verifies active session without throwing unhandled exceptions.
- **Success (Authenticated - 200 OK):**
  ```json
  {
    "success": true,
    "authenticated": true,
    "user": {
      "userId": "USR-000001",
      "username": "admin",
      "role": "Super Admin",
      "fullName": "Gym Manager"
    }
  }
  ```
- **Success (Not Authenticated - 200 OK):**
  ```json
  {
    "success": true,
    "authenticated": false,
    "user": null
  }
  ```

### 1.3 Admin Logout
- **Endpoint:** `POST /api/auth/logout`
- **Success Response (200 OK):**
  ```json
  {
    "success": true,
    "message": "Logged out successfully."
  }
  ```

---

## 2. Health & System Endpoints

### 2.1 System Health
- **Endpoint:** `GET /api/health`
- **Success (200 OK):**
  ```json
  {
    "status": "healthy",
    "timestamp": "2026-08-15T12:00:00.000Z",
    "uptime": 124.5,
    "environment": "production"
  }
  ```

### 2.2 Database Health
- **Endpoint:** `GET /api/health/database`
- **Success (200 OK):**
  ```json
  {
    "success": true,
    "provider": "google-sheets",
    "status": "connected",
    "spreadsheetId": "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms",
    "worksheets": ["Members", "Memberships", "Payments", "Attendance", "Inquiries", "Reminders", "Messages", "Settings", "AdminUsers"]
  }
  ```

### 2.3 Download Database Backup
- **Endpoint:** `GET /api/backup`
- **Auth Required:** Yes (`Super Admin`, `Manager`)
- **Returns:** Downloadable JSON file containing all worksheets.

### 2.4 Restore Database
- **Endpoint:** `POST /api/restore`
- **Auth Required:** Yes (`Super Admin`)
- **Request Body:** JSON payload from previously exported backup.

---

## 3. Members Module

### 3.1 Get All Members
- **Endpoint:** `GET /api/members`
- **Auth Required:** Yes
- **Query Params:**
  - `status`: `Active` | `Expired` | `Inactive`
  - `feeStatus`: `Paid` | `Partial` | `Pending` | `Overdue`
  - `search`: string (matches name, phone, email, ID)
- **Response (200 OK):**
  ```json
  {
    "success": true,
    "count": 15,
    "members": [
      {
        "id": "GYM-000001",
        "name": "Rahul Sharma",
        "phone": "+91 98765 43210",
        "email": "rahul.sharma@gmail.com",
        "gender": "Male",
        "age": 28,
        "membership": "Monthly Plan",
        "joinDate": "2026-08-01",
        "expiryDate": "2026-09-01",
        "feeAmount": 1500,
        "paidAmount": 1500,
        "pendingAmount": 0,
        "feeStatus": "Paid",
        "status": "Active"
      }
    ]
  }
  ```

### 3.2 Register Member
- **Endpoint:** `POST /api/members`
- **Auth Required:** Yes
- **Request Body:**
  ```json
  {
    "name": "Vikram Rajput",
    "phone": "+91 98987 12345",
    "email": "vikram@example.com",
    "gender": "Male",
    "age": 29,
    "bloodGroup": "B+",
    "address": "Kosamba",
    "planId": "monthly",
    "feeAmount": 1500,
    "joinDate": "2026-08-15"
  }
  ```
- **Response (201 Created):**
  ```json
  {
    "success": true,
    "message": "Member registered successfully.",
    "member": {
      "id": "GYM-000016",
      "name": "Vikram Rajput",
      "pendingAmount": 1500,
      "feeStatus": "Pending"
    }
  }
  ```

### 3.3 Get Member Details
- **Endpoint:** `GET /api/members/:id`
- **Auth Required:** Yes

### 3.4 Update Member
- **Endpoint:** `PUT /api/members/:id`
- **Auth Required:** Yes

### 3.5 Delete Member
- **Endpoint:** `DELETE /api/members/:id`
- **Auth Required:** Yes (`Super Admin` only)

---

## 4. Payments Module (With Partial Payment Logic)

### 4.1 Get All Payments
- **Endpoint:** `GET /api/payments`
- **Auth Required:** Yes
- **Query Params:** `memberId`, `status`, `method`, `startDate`, `endDate`

### 4.2 Record Payment / Installment
- **Endpoint:** `POST /api/payments`
- **Auth Required:** Yes
- **Request Body:**
  ```json
  {
    "memberId": "GYM-000001",
    "amount": 500,
    "method": "UPI",
    "reference": "UPI/987654321/SETTLE",
    "notes": "First partial installment"
  }
  ```
- **Financial Auto-Reconciliation:**
  - Recalculates `paidAmount` = `existingPaid + 500`
  - Recalculates `pendingAmount` = `max(0, feeAmount - newPaid)`
  - Updates member `feeStatus`:
    - `Paid` if `pendingAmount === 0`
    - `Partial` if `pendingAmount > 0 && newPaid > 0`
    - `Pending` if `newPaid === 0`
- **Response (201 Created):**
  ```json
  {
    "success": true,
    "message": "Partial payment of ₹500 recorded. Remaining pending balance: ₹1,000.",
    "payment": {
      "id": "RCP-000015",
      "memberId": "GYM-000001",
      "amount": 500,
      "method": "UPI",
      "status": "Paid"
    },
    "member": {
      "id": "GYM-000001",
      "paidAmount": 500,
      "pendingAmount": 1000,
      "feeStatus": "Partial"
    }
  }
  ```

---

## 5. Attendance Module (With Duplicate Prevention)

### 5.1 Get Attendance Records
- **Endpoint:** `GET /api/attendance`
- **Auth Required:** Yes
- **Query Params:** `memberId`, `period` (`today`, `yesterday`, `week`, `month`)

### 5.2 Record Check-In
- **Endpoint:** `POST /api/attendance`
- **Auth Required:** Yes
- **Request Body:**
  ```json
  {
    "memberId": "GYM-000001",
    "date": "2026-08-15",
    "checkIn": "07:00 AM",
    "checkOut": "08:30 AM"
  }
  ```
- **Duplicate Prevention Response (409 Conflict):**
  If member was already checked in on the target date:
  ```json
  {
    "success": false,
    "isDuplicate": true,
    "code": "DUPLICATE_CHECKIN",
    "error": "Member \"Rahul Sharma\" is already checked in for today (2026-08-15) at 06:30 AM.",
    "existingRecord": {
      "id": "ATT-000001",
      "checkIn": "06:30 AM"
    }
  }
  ```

---

## 6. Inquiries & Lead Conversion Module

### 6.1 Submit Visitor Inquiry (Public)
- **Endpoint:** `POST /api/inquiries`
- **Auth Required:** None (Public)
- **Request Body:**
  ```json
  {
    "name": "Amit Patel",
    "phone": "+91 99000 11223",
    "email": "amit@example.com",
    "plan": "Quarterly Plan",
    "message": "Enquiring about gym facilities and fees."
  }
  ```
- **Response (201 Created):**
  ```json
  {
    "success": true,
    "message": "Your enquiry has been received. Our team will contact you shortly.",
    "inquiry": {
      "id": "INQ-000001",
      "name": "Amit Patel",
      "status": "New"
    }
  }
  ```

### 6.2 Convert Lead to Member
- **Endpoint:** `POST /api/inquiries/:id/convert`
- **Auth Required:** Yes
- **Description:** Checks for duplicates against existing phone/email, creates new member record with monotonic `GYM-xxxxxx` ID, links `convertedMemberId`, and updates inquiry status to `Converted`.

---

## 7. Email & Communication Endpoints

### 7.1 Email Service Status
- **Endpoint:** `GET /api/email/status`

### 7.2 Send Test Email
- **Endpoint:** `POST /api/email/test`
- **Auth Required:** Yes
- **Request Body:** `{ "to": "recipient@example.com" }`

### 7.3 Send Direct / Bulk Email
- **Endpoint:** `POST /api/email/send`
- **Endpoint:** `POST /api/email/bulk`
- **Auth Required:** Yes
- **Templates:** `PAYMENT_RECEIPT`, `FEE_DUE`, `FEE_OVERDUE`, `MEMBERSHIP_EXPIRING`, `WELCOME_MEMBER`, `CUSTOM`

