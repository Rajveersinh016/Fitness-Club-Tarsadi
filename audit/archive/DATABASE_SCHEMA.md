# J3 FITNESS STUDIO — DATABASE SCHEMA SPECIFICATION

**Primary Database Engine:** Google Sheets API v4 (Single Source of Truth)  
**Total Production Worksheets:** 8 (Attendance permanently eradicated)  
**ID Generation Strategy:** Monotonic zero-padded sequential IDs with entity prefix  
**Date of Specification:** November 14, 2026  

---

## 1. Relational Entity Overview

```
 ┌─────────────────┐             ┌─────────────────┐
 │   Memberships   │             │   AdminUsers    │
 ├─────────────────┤             ├─────────────────┤
 │ id (PK)         │             │ id (PK)         │
 │ name            │             │ username        │
 │ durationMonths  │             │ passwordHash    │
 │ price           │             │ role            │
 └────────┬────────┘             └─────────────────┘
          │ (1:N)
          ▼
 ┌─────────────────┐             ┌─────────────────┐
 │     Members     │             │    Inquiries    │
 ├─────────────────┤             ├─────────────────┤
 │ id (PK)         │◄──(1:1)─────┤ id (PK)         │
 │ name            │  (Convert)  │ name            │
 │ phone           │             │ phone           │
 │ email           │             │ status          │
 │ planId (FK)     │             └─────────────────┘
 │ feeAmount       │
 │ paidAmount      │
 │ pendingAmount   │
 └────────┬────────┘
          │ (1:N)
          ▼
 ┌─────────────────┐             ┌─────────────────┐
 │    Payments     │             │    Settings     │
 ├─────────────────┤             ├─────────────────┤
 │ id (PK)         │             │ key (PK)        │
 │ memberId (FK)   │             │ value           │
 │ amount          │             │ updatedAt       │
 │ method          │             └─────────────────┘
 │ reference       │
 └─────────────────┘
```

---

## 2. Worksheet Column Definitions

### 2.1 `Members` Worksheet
- **Range**: `Members!A1:U`
- **Primary Key**: `id` / `memberId` (`GYM-000001` format)

| Col # | Field Name | Type | Constraints / Description |
| :---: | :--- | :--- | :--- |
| A | `id` | String | Unique ID, e.g., `GYM-000001` |
| B | `memberId` | String | Mirror of `id` for backward compatibility |
| C | `name` | String | Member's full legal name |
| D | `phone` | String | Phone number with country code, e.g., `+91 99258 62362` |
| E | `email` | String | Optional email address |
| F | `gender` | String | `Male`, `Female`, `Other` |
| G | `age` | Integer | Member age in years |
| H | `bloodGroup` | String | `A+`, `B+`, `O+`, `AB+`, etc. |
| I | `address` | String | Street address / residential location |
| J | `emergencyContact` | String | Emergency phone number |
| K | `planId` | String | Foreign key to `Memberships.id` |
| L | `membership` | String | Human readable plan name, e.g., `Monthly Plan` |
| M | `joinDate` | Date (YYYY-MM-DD) | Date membership started |
| N | `expiryDate` | Date (YYYY-MM-DD) | Calculated expiry date |
| O | `feeAmount` | Number | Total agreed membership fee in ₹ |
| P | `paidAmount` | Number | Total amount paid to date in ₹ |
| Q | `pendingAmount` | Number | Outstanding dues in ₹ (`feeAmount - paidAmount`) |
| R | `feeStatus` | String | Enum: `Paid`, `Partial`, `Pending`, `Overdue` |
| S | `feeDueDate` | Date (YYYY-MM-DD) | Date balance is due |
| T | `status` | String | Enum: `Active`, `Expired`, `Inactive` |
| U | `notes` | String | Administrative notes |
| V | `createdAt` | ISO-8601 | Timestamp row created |
| W | `updatedAt` | ISO-8601 | Timestamp row last updated |

---

### 2.2 `Memberships` Worksheet
- **Range**: `Memberships!A1:G`
- **Primary Key**: `id`

| Col # | Field Name | Type | Description |
| :---: | :--- | :--- | :--- |
| A | `id` | String | Plan code: `monthly`, `quarterly`, `halfyearly`, `annual` |
| B | `name` | String | Display name, e.g., `Quarterly Plan` |
| C | `durationMonths` | Integer | Duration in calendar months (1, 3, 6, 12) |
| D | `price` | Number | Base cost in ₹ |
| E | `feeAmount` | Number | Active fee amount in ₹ |
| F | `features` | String | Comma-separated list of included gym perks |
| G | `updatedAt` | ISO-8601 | Timestamp row last updated |

---

### 2.3 `Payments` Worksheet
- **Range**: `Payments!A1:L`
- **Primary Key**: `id` (`RCP-000001` format)

| Col # | Field Name | Type | Description |
| :---: | :--- | :--- | :--- |
| A | `id` | String | Unique receipt ID, e.g., `RCP-000001` |
| B | `memberId` | String | Foreign key to `Members.id` |
| C | `memberName` | String | Member name snapshot |
| D | `amount` | Number | Amount paid in ₹ |
| E | `date` | Date (YYYY-MM-DD) | Payment transaction date |
| F | `method` | String | Enum: `Cash`, `UPI`, `Card`, `NetBanking`, `Cheque` |
| G | `reference` | String | Transaction ref / UPI UTR number (Uniqueness enforced) |
| H | `plan` | String | Membership plan associated with payment |
| I | `status` | String | `Paid`, `Void`, `Refunded` |
| J | `notes` | String | Payment remarks |
| K | `createdAt` | ISO-8601 | Transaction creation timestamp |
| L | `updatedAt` | ISO-8601 | Last updated timestamp |

---

### 2.4 `Inquiries` Worksheet
- **Range**: `Inquiries!A1:K`
- **Primary Key**: `id` (`INQ-000001` format)

| Col # | Field Name | Type | Description |
| :---: | :--- | :--- | :--- |
| A | `id` | String | Unique lead ID, e.g., `INQ-000001` |
| B | `name` | String | Visitor/Prospect name |
| C | `phone` | String | Phone number |
| D | `email` | String | Visitor email address |
| E | `plan` | String | Preferred membership plan |
| F | `message` | String | Visitor inquiry text |
| G | `status` | String | Enum: `New`, `Contacted`, `Converted`, `Closed` |
| H | `convertedMemberId` | String | Foreign key to `Members.id` once converted |
| I | `date` | Date (YYYY-MM-DD) | Inquiry submission date |
| J | `createdAt` | ISO-8601 | Submission timestamp |
| K | `updatedAt` | ISO-8601 | Last updated timestamp |

---

### 2.5 `Settings` Worksheet
- **Range**: `Settings!A1:C`
- **Primary Key**: `key`

| Col # | Field Name | Type | Description |
| :---: | :--- | :--- | :--- |
| A | `key` | String | Setting key (`gymInfo`, `reminderRules`, etc.) |
| B | `value` | String / JSON | Serialized JSON string of the setting payload |
| C | `updatedAt` | ISO-8601 | Last updated timestamp |

---

### 2.6 `AdminUsers` Worksheet
- **Range**: `AdminUsers!A1:I`
- **Primary Key**: `id` (`ADM-000001` format)

| Col # | Field Name | Type | Description |
| :---: | :--- | :--- | :--- |
| A | `id` | String | Administrator ID, e.g., `ADM-000001` |
| B | `username` | String | Unique login username, e.g., `admin` |
| C | `name` | String | Full name of administrator (`Raj Desai`) |
| D | `email` | String | Email address |
| E | `passwordHash` | String | 60-character bcrypt hash (Never plaintext) |
| F | `role` | String | Role: `admin` |
| G | `isActive` | Boolean | Account status flag |
| H | `lastLogin` | ISO-8601 | Last successful login timestamp |
| I | `updatedAt` | ISO-8601 | Last profile update timestamp |

---

### 2.7 `Reminders` & `Messages` Worksheets
- `Reminders`: `['id', 'memberId', 'memberName', 'reminderType', 'targetDate', 'channel', 'status', 'sentAt', 'createdAt']`
- `Messages`: `['id', 'recipient', 'subject', 'template', 'channel', 'status', 'provider', 'createdAt']`

