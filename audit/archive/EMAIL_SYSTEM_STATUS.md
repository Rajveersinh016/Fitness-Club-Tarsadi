# J3 Fitness Studio - Email System Status

## Architecture
The J3 Fitness Studio Email System is designed to replace local mailto protocols with a fully integrated, scalable backend delivery service. It uses an Express backend acting as a middleware between the frontend (Vanilla JS) and email providers (Gmail SMTP or Resend). 

- **Frontend:** Communicates exclusively via `js/email-client.js` and `js/reminder-engine.js` without exposing credentials.
- **Backend:** `server/routes/email.routes.js` receives payloads and routes them through `server/services/email/provider.factory.js`.
- **Providers:** Dynamically selects `GmailSMTPProvider` or `ResendProvider` based on environment configuration (`.env`).
- **Data Persistence:** Emails are logged in `server/data/db.json` (under `messages`, `reminders`, `audit_log`).

## Features
- **Seamless Provider Fallback:** Can switch between Gmail SMTP and Resend using `.env`.
- **Deduplication:** Automatic reminder engine (`js/reminder-engine.js`) prevents spamming the same reminder type on the same day.
- **Manual Bypass:** Administrators can send custom, manual emails that deliberately bypass deduplication.
- **Centralized Templates:** System uses pre-defined templates (Welcome, Receipt, Expiry, Overdue, Fee Due) for consistency.
- **Bulk Dispatch:** Supports batched sending with proper chunking, error handling, and personalization per member.

## Files Changed
During Phase 1, the following files were updated to fully remove `mailto:` and integrate the Email Client:
- `js/main.js`: Replaced `mailto:` in `sendEmailNotice` with `EmailClient.send()`.
- `admin/inquiries.html`: Removed `mailto:` and connected `openInqEmail()` to `EmailClient`. Included `email-client.js`.
- `admin/member-profile.html`: Replaced blank `onclick=""` handlers for the Manual Email and Email Receipt buttons, hooking them into `openEmailReminder` and `emailCurrentReceipt` respectively.

## API Endpoints
- `GET /api/email/status`: Returns current provider status and connection health.
- `POST /api/email/test`: Dispatches a generic test verification email.
- `POST /api/email/send`: Dispatches a transactional email (single recipient). Supports rendering predefined templates.
- `POST /api/email/bulk`: Coordinates bulk batch dispatch, validating recipients, removing duplicates, and managing idempotency.

## Templates
1. **FEE_REMINDER**: Gentle notification for pending fees.
2. **FEE_OVERDUE**: Escalated notification for missed payment deadlines.
3. **MEMBERSHIP_EXPIRY / MEMBERSHIP_EXPIRING**: Notice of upcoming membership expiration.
4. **MEMBERSHIP_EXPIRED**: Notice that the membership has expired.
5. **WELCOME**: Welcome onboarding email for new members.
6. **PAYMENT_RECEIPT**: Payment confirmation and digital receipt.
7. **CUSTOM**: Free-form manual emails written by the admin.

## Workflow
1. **Action:** An admin clicks "Email Receipt" or the Reminder Engine fires a scheduled job.
2. **Client:** `EmailClient.send()` packages the payload and sends it to `/api/email/send`.
3. **Validation:** Backend verifies recipient syntax, builds the HTML via the template engine, and hands off to the active provider.
4. **Delivery:** The provider (e.g., Gmail SMTP) attempts delivery. If a transient error occurs (like rate limiting), it retries with exponential backoff.
5. **Logging:** On success, the dispatch is written to `messages` and `audit_log` in the local flat-file database.

## Deduplication
Managed by `js/reminder-engine.js` (for automated and bulk dispatches) and the backend logging system.
- Checks `db.reminders` for matching `memberId`, `reminderType`, and `targetDate`.
- If a match is found, the dispatch is silently skipped to avoid spam.
- **Exception:** Manual Custom emails (e.g., triggered directly from `admin/member-profile.html` via `EmailClient`) completely bypass this check to ensure the admin retains full communication control.

## Configuration
Requires the following variables in `.env`:
```env
# Email Provider Selection ('gmail' or 'resend')
EMAIL_PROVIDER=gmail

# Gmail SMTP Details
GMAIL_SMTP_USER=your_email@gmail.com
GMAIL_SMTP_APP_PASSWORD=your_16_char_app_password
GMAIL_SMTP_HOST=smtp.gmail.com
GMAIL_SMTP_PORT=465
GMAIL_SMTP_SECURE=true

# Sender Metadata
EMAIL_FROM_NAME="J3 Fitness Studio"
```

## Testing Table
| Scenario | Status | Notes / Real-World Verification |
|----------|--------|---------------------------------|
| **Manual (Custom)** | PENDING | Awaiting real email address for inbox verification. |
| **Receipt Email** | PENDING | Awaiting real email address for inbox verification. |
| **Fee Reminder** | PENDING | Awaiting real email address for inbox verification. |
| **Membership Expiry** | PENDING | Awaiting real email address for inbox verification. |
| **Bulk Dispatch** | PENDING | Awaiting real email address for inbox verification. |

## Known Issues
- Currently, if the backend server is down, the frontend alerts the user with a network error instead of queuing the email for later dispatch.
- Gmail SMTP daily limits (~500 emails/day) apply. Extremely large bulk actions might hit this limit. 

## Next Steps
1. Perform real-world inbox verification for all scenarios with the provided test email.
2. Finalize testing results in this document.
3. Once Phase 1 is fully signed off, proceed to the next architectural phase.
