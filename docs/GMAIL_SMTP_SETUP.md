# J3 Fitness Studio — Gmail SMTP Setup Guide
============================================================

This guide explains how to set up Gmail SMTP for sending transactional emails (fee reminders, expiry notices, payment receipts, and member emails) directly from the J3 Fitness Studio Gym Management System.

---

## Important Security Requirements

> [!WARNING]
> **NEVER use your regular Google Account password.**
> Google disables standard password authentication for third-party SMTP. You **must** generate a 16-character **Google App Password**.

> [!IMPORTANT]
> **Zero Credential Exposure:**
> The Gmail App Password must **only** reside in server environment variables (`.env` locally, or Vercel Environment Variables in production). It must **never** be entered into frontend JavaScript, HTML, localStorage, or committed to Git.

---

## Step-by-Step Google Account Setup

### Step 1: Prepare or Log In to Your Google Account
Use your gym's official Gmail account (e.g. `j3fitnessstudio@gmail.com`).

### Step 2: Enable 2-Step Verification (2FA)
1. Navigate to [Google Account Security](https://myaccount.google.com/security).
2. Under the **"How you sign in to Google"** section, select **2-Step Verification**.
3. Follow Google's prompts to enable 2-Step Verification using your phone number or Google Authenticator.

### Step 3: Generate an App Password
1. Once 2-Step Verification is active, go directly to:
   👉 [https://myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords)
   *(Or search "App passwords" in the Google Account search bar).*
2. In the **App name** field, type: `J3 Fitness Gym System`
3. Click **Create**.
4. Google will display a 16-character password in a yellow box (e.g., `abcd efgh ijkl mnop`).
5. Copy this 16-character string. *(Spaces can be omitted or included; the backend automatically sanitizes them).*

---

## Step 4: Configure Local Environment (`.env`)

Add the following environment variables to your local `.env` file in the root of the project:

```env
# Email Provider Selection
EMAIL_PROVIDER=gmail

# Gmail SMTP Configuration
GMAIL_SMTP_HOST=smtp.gmail.com
GMAIL_SMTP_PORT=465
GMAIL_SMTP_SECURE=true
GMAIL_SMTP_USER=your-gym-email@gmail.com
GMAIL_SMTP_APP_PASSWORD=your-16-char-app-password

# Sender Display Name
EMAIL_FROM_NAME=J3 Fitness Studio

# Optional: Reply-To Email (Defaults to GMAIL_SMTP_USER)
EMAIL_REPLY_TO=your-gym-email@gmail.com
```

> [!NOTE]
> Do NOT share this file or commit it to GitHub. The project's `.gitignore` already ignores `.env`.

---

## Step 5: Test Locally

1. Start your local server:
   ```bash
   node server/server.js
   ```
2. Open your browser and navigate to:
   `http://localhost:5000/admin/settings.html`
3. Scroll to the **Email Integration** card:
   - Click **Check Email Status**.
   - Verify the status shows **`CONFIGURED`** with Provider: **`GMAIL SMTP`**.
4. In the **Send Test Email** section:
   - Enter your personal test email.
   - Click **Send Test Email**.
   - Verify real email delivery in your inbox.

---

## Step 6: Configure Vercel Production Environment

When deploying to Vercel:

1. Open your project in the [Vercel Dashboard](https://vercel.com).
2. Go to **Settings** → **Environment Variables**.
3. Add each variable:
   - `EMAIL_PROVIDER` = `gmail`
   - `GMAIL_SMTP_HOST` = `smtp.gmail.com`
   - `GMAIL_SMTP_PORT` = `465`
   - `GMAIL_SMTP_SECURE` = `true`
   - `GMAIL_SMTP_USER` = `your-gym-email@gmail.com`
   - `GMAIL_SMTP_APP_PASSWORD` = `your-16-char-app-password`
   - `EMAIL_FROM_NAME` = `J3 Fitness Studio`
   - `EMAIL_REPLY_TO` = `your-gym-email@gmail.com`
4. Trigger a **Redeploy** on Vercel so the serverless functions receive the new environment variables.
5. In your production admin panel, test sending a single email to confirm delivery.

---

## Gmail Sending Limits & Architecture

### Sending Quotas
- **Standard consumer Gmail accounts** (`@gmail.com`): Approximately **500 emails per 24 hours**.
- **Google Workspace accounts** (custom domain via Google): Approximately **2,000 emails per 24 hours**.

### Bulk Sending Design
- The J3 Fitness Studio system uses **controlled concurrency** (3 to 5 simultaneous SMTP connections) with **staggered queues** to comply with Gmail's anti-abuse rate limits.
- **Individual Emails:** Every member receives their own separate email. No member emails are combined in CC or BCC.
- **Retry Logic:** Temporary connection drops or transient rejections are automatically retried up to 3 times with exponential backoff.
- **Suitability:** Gmail SMTP is ideal for small-to-medium gym operations (fee notices, expiry alerts, receipts). It is not designed as a bulk marketing platform for sending tens of thousands of cold marketing emails per hour.

---

## Switching Between Providers

The system architecture supports dual email providers:

- To use **Gmail SMTP**:
  ```env
  EMAIL_PROVIDER=gmail
  ```
- To switch back to **Resend**:
  ```env
  EMAIL_PROVIDER=resend
  ```

No frontend code or database schema changes are required to switch providers.
