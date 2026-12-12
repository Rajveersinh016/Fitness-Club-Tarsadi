# J3 FITNESS STUDIO — ENVIRONMENT VARIABLES SPECIFICATION

**Target Environments:** Local Development (`.env`), Production Hosting (`Vercel Project Settings`)  
**Date:** November 14, 2026  

---

## 1. Environment Variable Reference Matrix

| Variable Name | Required | Default | Scope | Description |
| :--- | :---: | :---: | :---: | :--- |
| `NODE_ENV` | Yes | `development` | System | `development` for local testing; `production` for live hosting (enforces HTTPS secure cookies) |
| `PORT` | No | `5000` | Server | HTTP port for local backend listener (automatically assigned by Vercel in serverless) |
| `SESSION_SECRET` | Yes | — | Security | High-entropy secret key for encrypting Express session cookies |
| `GOOGLE_SHEETS_SPREADSHEET_ID` | Yes | — | Database | The Google Spreadsheet ID from the URL: `1At55CqEB6mpcalNf0XjdomU7uEMBY_3ES67EZz-vQJk` |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Yes | — | Database | Google Cloud IAM service account email: `j3-fitness-backend@j3-fitness-studio.iam.gserviceaccount.com` |
| `GOOGLE_PRIVATE_KEY` | Yes | — | Database | Google Cloud service account private key (including `-----BEGIN PRIVATE KEY-----` and `-----END PRIVATE KEY-----`) |
| `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` | Optional | — | Database | Local filepath to service account JSON (e.g., `server/config/google-service-account.json`) |
| `SHEETS_CACHE_TTL_MS` | No | `10000` | Database | Read memory cache TTL in milliseconds (10s prevents hitting Google 60 req/min quota) |
| `SMTP_HOST` | No | `smtp.gmail.com` | Email | SMTP host for outgoing digital receipts & notifications |
| `SMTP_PORT` | No | `465` | Email | SMTP port (465 for SSL, 587 for TLS) |
| `SMTP_SECURE` | No | `true` | Email | `true` for port 465, `false` for port 587 |
| `SMTP_USER` | No | — | Email | Gym Gmail address, e.g., `j3fitnessstudio@gmail.com` |
| `SMTP_PASS` | No | — | Email | 16-character Google App Password (not your personal Google account password) |
| `SENDER_EMAIL` | No | — | Email | From email address displayed on sent emails |
| `SENDER_NAME` | No | `J3 Fitness Studio` | Email | Display name shown in email client inbox |
| `MSG91_AUTH_KEY` | Optional | — | SMS | MSG91 authentication key for automated SMS/WhatsApp alerts |
| `MSG91_SENDER_ID` | Optional | — | SMS | Approved 6-character DLT sender ID |

---

## 2. Example `.env` File (Local Development)

```ini
# Environment
NODE_ENV=development
PORT=5000
SESSION_SECRET=j3_fitness_studio_super_secret_session_key_2026

# Google Sheets Database (Primary Cloud Engine)
GOOGLE_SHEETS_SPREADSHEET_ID=1At55CqEB6mpcalNf0XjdomU7uEMBY_3ES67EZz-vQJk
GOOGLE_SERVICE_ACCOUNT_EMAIL=j3-fitness-backend@j3-fitness-studio.iam.gserviceaccount.com
GOOGLE_SERVICE_ACCOUNT_KEY_FILE=server/config/google-service-account.json
SHEETS_CACHE_TTL_MS=10000

# Gmail SMTP Email Notifications
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=j3fitnessstudio@gmail.com
SMTP_PASS=your_gmail_app_password_here
SENDER_EMAIL=j3fitnessstudio@gmail.com
SENDER_NAME=J3 Fitness Studio
```

---

## 3. Formatting Google Private Key for Vercel

When adding `GOOGLE_PRIVATE_KEY` in Vercel's Environment Variables dashboard:
1. You can paste the raw private key including newlines, or
2. Replace actual newlines with literal `\n`:
```
"-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC6...\n-----END PRIVATE KEY-----\n"
```
The application backend automatically normalizes both literal `\n` and real newlines.

