# J3 FITNESS STUDIO — VERCEL DEPLOYMENT & PRODUCTION OPERATIONS GUIDE

**Author:** Senior DevSecOps Engineer & Cloud Architect  
**Target Platform:** Vercel (Edge Network + Serverless Functions)  
**Database:** Google Sheets API v4  
**Date:** November 14, 2026  

---

## 1. Overview of Vercel Architecture

J3 Fitness Studio is structured to deploy on Vercel using a hybrid **Static Edge + Serverless Function** pattern:
- **Static Assets & Public HTML**: Served directly by Vercel's global CDN edge network for sub-10ms delivery.
- **REST Backend (`/api/*`)**: Handled by a stateless Node.js serverless function defined in `api/index.js` executing our Express application.
- **Database Engine**: Google Sheets API v4 over HTTPS TLS, authenticated via Google Cloud Service Account credentials passed as Vercel Environment Variables.

---

## 2. Pre-Deployment Configuration Files

### 2.1 `vercel.json` (Root Configuration)
```json
{
  "version": 2,
  "rewrites": [
    {
      "source": "/api/(.*)",
      "destination": "/api/index.js"
    }
  ],
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "X-Content-Type-Options", "value": "nosniff" },
        { "key": "X-Frame-Options", "value": "DENY" },
        { "key": "X-XSS-Protection", "value": "1; mode=block" },
        { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" }
      ]
    },
    {
      "source": "/(css|js|assets|images)/(.*)",
      "headers": [
        { "key": "Cache-Control", "value": "public, max-age=86400, stale-while-revalidate=604800" }
      ]
    }
  ]
}
```

### 2.2 `api/index.js` (Serverless Entrypoint)
```javascript
'use strict';
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const app = require('../server/server');
module.exports = app;
```

---

## 3. Step-by-Step Vercel Deployment

### Step 1: Push Code to GitHub
Ensure all code is committed to your repository:
```bash
git add .
git commit -m "feat: production-ready J3 Fitness Studio with Google Sheets and Vercel support"
git push origin main
```
*Note: Service account keys and `.env` are git-ignored and will not be pushed to GitHub.*

### Step 2: Import Project in Vercel
1. Log in to [vercel.com](https://vercel.com).
2. Click **Add New...** -> **Project**.
3. Select your repository `Fitness Club Gym` (or `j3-fitness-studio`).
4. Framework Preset: Leave as **Other**.
5. Root Directory: `./` (leave default).

### Step 3: Configure Environment Variables in Vercel
In the Vercel Project Settings, add the following variables:

| Variable Name | Required Value | Notes |
| :--- | :--- | :--- |
| `NODE_ENV` | `production` | Enables secure HTTPS cookies and optimized caching |
| `PORT` | `5000` | Fallback port |
| `SESSION_SECRET` | `j3_prod_sec_8f93e2a7b4c10698d5e1...` | 64+ char random string |
| `GOOGLE_SHEETS_SPREADSHEET_ID` | `1At55CqEB6mpcalNf0XjdomU7uEMBY_3ES67EZz-vQJk` | Production Google Sheet ID |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | `j3-fitness-backend@j3-fitness-studio.iam.gserviceaccount.com` | Service account email |
| `GOOGLE_PRIVATE_KEY` | `"-----BEGIN PRIVATE KEY-----\nMIIEvgI...\n-----END PRIVATE KEY-----\n"` | Paste the full private key including headers. Replace literal newlines with `\n` or paste verbatim. |
| `SMTP_HOST` | `smtp.gmail.com` | Gmail SMTP host |
| `SMTP_PORT` | `465` | SSL Port |
| `SMTP_SECURE` | `true` | SSL enabled |
| `SMTP_USER` | `j3fitnessstudio@gmail.com` | Gym Gmail address |
| `SMTP_PASS` | `xxxx xxxx xxxx xxxx` | Gmail 16-character App Password |

### Step 4: Deploy and Verify
1. Click **Deploy**. Vercel will build the project and deploy the edge routes and serverless functions.
2. Upon deployment, verify the live health endpoint:
   `https://<your-vercel-domain>.vercel.app/api/health/database`
   Expected response:
   ```json
   {
     "success": true,
     "provider": "GOOGLE_SHEETS",
     "status": "HEALTHY",
     "connected": true,
     "isProductionReady": true
   }
   ```
3. Test public pages and log in to the admin panel at:
   `https://<your-vercel-domain>.vercel.app/admin/login.html`
   (Username: `admin`, Password: `Admin@J3Studio2026!`).

---

## 4. Custom Domain Setup (Optional)
To attach `j3fitnessstudio.com`:
1. In Vercel Project Dashboard, navigate to **Settings** -> **Domains**.
2. Enter your domain: `j3fitnessstudio.com`.
3. Add the provided `A` or `CNAME` records at your DNS registrar (GoDaddy, Namecheap, Cloudflare).
4. Vercel automatically provisions and auto-renews free SSL/TLS certificates.

