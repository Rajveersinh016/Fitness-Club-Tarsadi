/**
 * Fitness Club Tarsadi — Transactional Email Templates
 * ============================================================
 * Provides clean, branded, responsive HTML & plaintext email templates.
 * Matches approved theme: Dark background (#0E100F), lime accent (#C8F536).
 * Escapes dynamic placeholder parameters to prevent HTML injection.
 */

'use strict';

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

const BASE_STYLES = `
  body { margin: 0; padding: 0; background-color: #0E100F; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #FFFFFF; }
  .wrapper { width: 100%; max-width: 600px; margin: 0 auto; background-color: #141715; border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; overflow: hidden; }
  .header { padding: 32px 24px; background: linear-gradient(180deg, #1C221D 0%, #141715 100%); text-align: center; border-bottom: 2px solid #C8F536; }
  .logo-title { font-size: 24px; font-weight: 800; letter-spacing: 2px; color: #FFFFFF; margin: 0; }
  .logo-title span { color: #C8F536; }
  .tagline { font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #A1A1AA; margin-top: 4px; }
  .content { padding: 32px 24px; }
  .greeting { font-size: 18px; font-weight: 700; color: #FFFFFF; margin-bottom: 16px; }
  .body-text { font-size: 14px; line-height: 1.6; color: #D4D4D8; margin-bottom: 24px; }
  .highlight-card { background: rgba(200, 245, 54, 0.05); border: 1px solid rgba(200, 245, 54, 0.25); border-radius: 8px; padding: 20px; margin-bottom: 24px; }
  .highlight-row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px dashed rgba(255,255,255,0.08); font-size: 13px; }
  .highlight-row:last-child { border-bottom: none; }
  .highlight-label { color: #A1A1AA; }
  .highlight-value { font-weight: 700; color: #FFFFFF; }
  .amount-val { color: #C8F536; font-size: 16px; font-weight: 800; }
  .cta-btn { display: inline-block; background-color: #C8F536; color: #0E100F; font-size: 14px; font-weight: 700; text-decoration: none; padding: 12px 28px; border-radius: 6px; text-transform: uppercase; letter-spacing: 0.5px; text-align: center; }
  .footer { padding: 24px; background-color: #0A0C0B; border-top: 1px solid rgba(255,255,255,0.06); text-align: center; font-size: 12px; color: #71717A; line-height: 1.6; }
  .footer-address { margin-top: 8px; font-size: 11px; color: #52525B; }
`;

function wrapTemplate(title, bodyContent) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <style>${BASE_STYLES}</style>
</head>
<body style="margin:0; padding:24px 12px; background-color:#0E100F;">
  <div class="wrapper" style="max-width:600px; margin:0 auto; background-color:#141715; border-radius:12px; overflow:hidden; border:1px solid rgba(255,255,255,0.08);">
    <div class="header" style="padding:28px 24px; background-color:#1C221D; text-align:center; border-bottom:2px solid #C8F536;">
      <h1 class="logo-title" style="margin:0; font-size:22px; font-weight:800; letter-spacing:2px; color:#FFFFFF;">
        FITNESS CLUB <span style="color:#C8F536;">TARSADI</span>
      </h1>
      <div class="tagline" style="font-size:11px; text-transform:uppercase; letter-spacing:1.5px; color:#A1A1AA; margin-top:4px;">
        Strength · Conditioning · Excellence
      </div>
    </div>
    <div class="content" style="padding:28px 24px; color:#FFFFFF;">
      ${bodyContent}
    </div>
    <div class="footer" style="padding:20px; background-color:#0A0C0B; text-align:center; font-size:12px; color:#71717A;">
      <p style="margin:0 0 6px 0;"><strong>Fitness Club Tarsadi</strong> — Tarsadi, Kosamba</p>
      <p class="footer-address" style="margin:0; font-size:11px; color:#52525B;">
        Pgp Township, Kim - Kosamba Rd, Opp. Vaibhav Bungalows, Tarsadi, Gujarat 394120<br>
        Phone: +91 99999 00000 · Mon–Sat 6:00 AM – 9:30 PM
      </p>
    </div>
  </div>
</body>
</html>`;
}

const TEMPLATES = {
  // 1. Fee Reminder
  FEE_REMINDER: {
    subject: 'Membership Fee Due Reminder — Fitness Club Tarsadi',
    render(data) {
      const name = escapeHtml(data.name || 'Member');
      const amount = escapeHtml(data.amount || '1,500');
      const date = escapeHtml(data.date || 'Today');
      const membership = escapeHtml(data.membership || 'Gym Membership');

      const html = wrapTemplate('Fee Due Reminder', `
        <div class="greeting" style="font-size:18px; font-weight:700; margin-bottom:12px;">Hello ${name} 👋,</div>
        <p class="body-text" style="color:#D4D4D8; line-height:1.6; margin-bottom:20px;">
          This is a friendly reminder that your gym membership fee for <strong>${membership}</strong> is due for payment on <strong>${date}</strong>.
        </p>
        <div class="highlight-card" style="background:#1A211B; border:1px solid rgba(200,245,54,0.3); border-radius:8px; padding:16px; margin-bottom:20px;">
          <table style="width:100%; border-collapse:collapse; font-size:13px; color:#FFFFFF;">
            <tr><td style="padding:6px 0; color:#A1A1AA;">Member Name:</td><td style="padding:6px 0; text-align:right; font-weight:600;">${name}</td></tr>
            <tr><td style="padding:6px 0; color:#A1A1AA;">Plan:</td><td style="padding:6px 0; text-align:right; font-weight:600;">${membership}</td></tr>
            <tr><td style="padding:6px 0; color:#A1A1AA;">Due Date:</td><td style="padding:6px 0; text-align:right; font-weight:600;">${date}</td></tr>
            <tr style="border-top:1px solid rgba(255,255,255,0.1);"><td style="padding:10px 0 0 0; color:#A1A1AA; font-weight:700;">Amount Due:</td><td style="padding:10px 0 0 0; text-align:right; color:#C8F536; font-size:18px; font-weight:800;">₹${amount}</td></tr>
          </table>
        </div>
        <p class="body-text" style="color:#D4D4D8; line-height:1.6; margin-bottom:24px;">
          Please clear your dues at the gym front desk via UPI, Cash, or Card to ensure uninterrupted floor and trainer access.
        </p>
      `);

      const text = `Hello ${data.name || 'Member'},\n\nThis is a friendly reminder that your gym fee for ${data.membership || 'Gym Membership'} of ₹${data.amount || '1,500'} is due on ${data.date || 'Today'}.\n\nPlease clear your dues at the gym desk.\n\n— Fitness Club Tarsadi (+91 99999 00000)`;
      return { subject: this.subject, html, text };
    }
  },

  // 2. Overdue Fee Reminder
  FEE_OVERDUE: {
    subject: 'Urgent: Overdue Membership Fee Notice — Fitness Club Tarsadi',
    render(data) {
      const name = escapeHtml(data.name || 'Member');
      const amount = escapeHtml(data.amount || '1,500');
      const date = escapeHtml(data.date || 'Overdue');
      const membership = escapeHtml(data.membership || 'Gym Membership');

      const html = wrapTemplate('Overdue Fee Notice', `
        <div class="greeting" style="font-size:18px; font-weight:700; color:#EF4444; margin-bottom:12px;">Important Notice: Fee Overdue</div>
        <p class="body-text" style="color:#D4D4D8; line-height:1.6; margin-bottom:20px;">
          Dear ${name}, our records indicate that your membership fee of <strong>₹${amount}</strong> for <strong>${membership}</strong> remains overdue.
        </p>
        <div class="highlight-card" style="background:#221516; border:1px solid rgba(239,68,68,0.3); border-radius:8px; padding:16px; margin-bottom:20px;">
          <table style="width:100%; border-collapse:collapse; font-size:13px; color:#FFFFFF;">
            <tr><td style="padding:6px 0; color:#A1A1AA;">Member:</td><td style="padding:6px 0; text-align:right; font-weight:600;">${name}</td></tr>
            <tr><td style="padding:6px 0; color:#A1A1AA;">Plan:</td><td style="padding:6px 0; text-align:right; font-weight:600;">${membership}</td></tr>
            <tr><td style="padding:6px 0; color:#A1A1AA;">Status:</td><td style="padding:6px 0; text-align:right; font-weight:700; color:#EF4444;">OVERDUE</td></tr>
            <tr style="border-top:1px solid rgba(255,255,255,0.1);"><td style="padding:10px 0 0 0; color:#A1A1AA; font-weight:700;">Outstanding:</td><td style="padding:10px 0 0 0; text-align:right; color:#EF4444; font-size:18px; font-weight:800;">₹${amount}</td></tr>
          </table>
        </div>
        <p class="body-text" style="color:#D4D4D8; line-height:1.6; margin-bottom:24px;">
          To avoid temporary deactivation of biometric access, please settle the outstanding balance at the front desk promptly.
        </p>
      `);

      const text = `Dear ${data.name || 'Member'},\n\nYour membership fee of ₹${data.amount || '1,500'} for ${data.membership || 'Gym Membership'} is overdue.\n\nPlease clear the balance promptly at the front desk.\n\n— Fitness Club Tarsadi (+91 99999 00000)`;
      return { subject: this.subject, html, text };
    }
  },

  // 3. Membership Expiry Reminder
  MEMBERSHIP_EXPIRY: {
    subject: 'Your Fitness Club Tarsadi Membership is Expiring Soon',
    render(data) {
      const name = escapeHtml(data.name || 'Member');
      const date = escapeHtml(data.date || 'Soon');
      const membership = escapeHtml(data.membership || 'Gym Membership');

      const html = wrapTemplate('Membership Expiring Soon', `
        <div class="greeting" style="font-size:18px; font-weight:700; margin-bottom:12px;">Hello ${name} 💪,</div>
        <p class="body-text" style="color:#D4D4D8; line-height:1.6; margin-bottom:20px;">
          Great job staying committed to your fitness journey! This is a reminder that your <strong>${membership}</strong> is set to expire on <strong>${date}</strong>.
        </p>
        <div class="highlight-card" style="background:#1A211B; border:1px solid rgba(200,245,54,0.3); border-radius:8px; padding:16px; margin-bottom:20px;">
          <table style="width:100%; border-collapse:collapse; font-size:13px; color:#FFFFFF;">
            <tr><td style="padding:6px 0; color:#A1A1AA;">Current Plan:</td><td style="padding:6px 0; text-align:right; font-weight:600;">${membership}</td></tr>
            <tr><td style="padding:6px 0; color:#A1A1AA;">Expiry Date:</td><td style="padding:6px 0; text-align:right; font-weight:700; color:#C8F536;">${date}</td></tr>
          </table>
        </div>
        <p class="body-text" style="color:#D4D4D8; line-height:1.6; margin-bottom:24px;">
          Renew early to maintain your workout momentum, lock in your membership rate, and avoid workout interruptions.
        </p>
      `);

      const text = `Hello ${data.name || 'Member'},\n\nYour ${data.membership || 'Gym Membership'} at Fitness Club Tarsadi is expiring on ${data.date || 'Soon'}.\n\nRenew your plan at the front desk to keep your workout streak going!\n\n— Fitness Club Tarsadi (+91 99999 00000)`;
      return { subject: this.subject, html, text };
    }
  },

  // 4. Membership Expired Notice
  MEMBERSHIP_EXPIRED: {
    subject: 'Membership Expired — Renew Today at Fitness Club Tarsadi',
    render(data) {
      const name = escapeHtml(data.name || 'Member');
      const date = escapeHtml(data.date || 'Recently');
      const membership = escapeHtml(data.membership || 'Gym Membership');

      const html = wrapTemplate('Membership Expired', `
        <div class="greeting" style="font-size:18px; font-weight:700; margin-bottom:12px;">We miss you, ${name}!</div>
        <p class="body-text" style="color:#D4D4D8; line-height:1.6; margin-bottom:20px;">
          Your <strong>${membership}</strong> expired on <strong>${date}</strong>. Your fitness journey doesn't have to pause here.
        </p>
        <div class="highlight-card" style="background:#1E1C15; border:1px solid rgba(245,158,11,0.3); border-radius:8px; padding:16px; margin-bottom:20px;">
          <table style="width:100%; border-collapse:collapse; font-size:13px; color:#FFFFFF;">
            <tr><td style="padding:6px 0; color:#A1A1AA;">Expired Plan:</td><td style="padding:6px 0; text-align:right; font-weight:600;">${membership}</td></tr>
            <tr><td style="padding:6px 0; color:#A1A1AA;">Expired On:</td><td style="padding:6px 0; text-align:right; font-weight:700; color:#F59E0B;">${date}</td></tr>
          </table>
        </div>
        <p class="body-text" style="color:#D4D4D8; line-height:1.6; margin-bottom:24px;">
          Visit the gym desk to renew your membership and get back to your workout routine. Our trainers are ready for you!
        </p>
      `);

      const text = `Hello ${data.name || 'Member'},\n\nYour ${data.membership || 'Gym Membership'} at Fitness Club Tarsadi expired on ${data.date || 'Recently'}.\n\nRenew your plan today at the front desk to resume training!\n\n— Fitness Club Tarsadi (+91 99999 00000)`;
      return { subject: this.subject, html, text };
    }
  },

  // 5. Payment Confirmation
  PAYMENT_CONFIRMATION: {
    subject: 'Payment Received — Fitness Club Tarsadi',
    render(data) {
      const name = escapeHtml(data.name || 'Member');
      const amount = escapeHtml(data.amount || '0');
      const date = escapeHtml(data.date || 'Today');
      const receiptId = escapeHtml(data.receiptId || 'RCP-N/A');
      const membership = escapeHtml(data.membership || 'Gym Membership');

      const html = wrapTemplate('Payment Received', `
        <div class="greeting" style="font-size:18px; font-weight:700; color:#C8F536; margin-bottom:12px;">Payment Confirmed! ✅</div>
        <p class="body-text" style="color:#D4D4D8; line-height:1.6; margin-bottom:20px;">
          Thank you, ${name}. We have successfully received your payment. Details are summarized below:
        </p>
        <div class="highlight-card" style="background:#1A211B; border:1px solid rgba(200,245,54,0.3); border-radius:8px; padding:16px; margin-bottom:20px;">
          <table style="width:100%; border-collapse:collapse; font-size:13px; color:#FFFFFF;">
            <tr><td style="padding:6px 0; color:#A1A1AA;">Receipt No:</td><td style="padding:6px 0; text-align:right; font-weight:700;">${receiptId}</td></tr>
            <tr><td style="padding:6px 0; color:#A1A1AA;">Plan:</td><td style="padding:6px 0; text-align:right; font-weight:600;">${membership}</td></tr>
            <tr><td style="padding:6px 0; color:#A1A1AA;">Date:</td><td style="padding:6px 0; text-align:right; font-weight:600;">${date}</td></tr>
            <tr style="border-top:1px solid rgba(255,255,255,0.1);"><td style="padding:10px 0 0 0; color:#A1A1AA; font-weight:700;">Amount Paid:</td><td style="padding:10px 0 0 0; text-align:right; color:#C8F536; font-size:18px; font-weight:800;">₹${amount}</td></tr>
          </table>
        </div>
        <p class="body-text" style="color:#D4D4D8; line-height:1.6; margin-bottom:24px;">
          Thank you for choosing Fitness Club Tarsadi. Train hard and achieve your goals!
        </p>
      `);

      const text = `Hello ${data.name || 'Member'},\n\nPayment Received! Thank you for your payment at Fitness Club Tarsadi.\n\nAmount: ₹${data.amount || '0'}\nReceipt No: ${data.receiptId || 'N/A'}\nDate: ${data.date || 'Today'}\n\nThank you for choosing Fitness Club Tarsadi!`;
      return { subject: this.subject, html, text };
    }
  },

  // 6. Receipt Email
  RECEIPT_EMAIL: {
    subject: 'Official Fee Receipt — Fitness Club Tarsadi',
    render(data) {
      const name = escapeHtml(data.name || 'Member');
      const amount = escapeHtml(data.amount || '0');
      const date = escapeHtml(data.date || 'Today');
      const receiptId = escapeHtml(data.receiptId || 'RCP-N/A');
      const membership = escapeHtml(data.membership || 'Gym Membership');
      const method = escapeHtml(data.method || 'UPI');
      const memberId = escapeHtml(data.memberId || 'GYM-N/A');

      const html = wrapTemplate('Payment Receipt', `
        <div class="greeting" style="font-size:18px; font-weight:700; margin-bottom:12px;">Official Payment Receipt 🧾</div>
        <p class="body-text" style="color:#D4D4D8; line-height:1.6; margin-bottom:20px;">
          Dear ${name}, here is your official fee receipt for your records:
        </p>
        <div class="highlight-card" style="background:#141715; border:1px solid rgba(255,255,255,0.15); border-radius:8px; padding:20px; margin-bottom:20px;">
          <div style="border-bottom:1px solid rgba(200,245,54,0.3); padding-bottom:10px; margin-bottom:12px; display:flex; justify-content:space-between;">
            <span style="font-size:12px; text-transform:uppercase; letter-spacing:1px; color:#C8F536; font-weight:700;">Receipt #${receiptId}</span>
            <span style="font-size:12px; color:#A1A1AA;">${date}</span>
          </div>
          <table style="width:100%; border-collapse:collapse; font-size:13px; color:#FFFFFF;">
            <tr><td style="padding:6px 0; color:#A1A1AA;">Member Name:</td><td style="padding:6px 0; text-align:right; font-weight:600;">${name} (${memberId})</td></tr>
            <tr><td style="padding:6px 0; color:#A1A1AA;">Membership Plan:</td><td style="padding:6px 0; text-align:right; font-weight:600;">${membership}</td></tr>
            <tr><td style="padding:6px 0; color:#A1A1AA;">Payment Method:</td><td style="padding:6px 0; text-align:right; font-weight:600;">${method}</td></tr>
            <tr><td style="padding:6px 0; color:#A1A1AA;">Status:</td><td style="padding:6px 0; text-align:right; font-weight:700; color:#C8F536;">PAID</td></tr>
            <tr style="border-top:1px solid rgba(255,255,255,0.1);"><td style="padding:12px 0 0 0; color:#A1A1AA; font-weight:700;">Total Paid:</td><td style="padding:12px 0 0 0; text-align:right; color:#C8F536; font-size:20px; font-weight:800;">₹${amount}</td></tr>
          </table>
        </div>
        <p class="body-text" style="font-size:12px; color:#A1A1AA; line-height:1.6; margin-bottom:24px;">
          This electronic receipt was generated by Fitness Club Tarsadi gym management system. Please retain this email for your accounting records.
        </p>
      `);

      const text = `FITNESS CLUB TARSADI — RECEIPT\nReceipt No: ${data.receiptId || 'N/A'}\nDate: ${data.date || 'Today'}\nMember: ${data.name} (${data.memberId})\nPlan: ${data.membership}\nAmount: ₹${data.amount}\nMethod: ${data.method || 'Cash'}\nStatus: Paid\n\nThank you for choosing Fitness Club Tarsadi!`;
      return { subject: this.subject, html, text };
    }
  },

  // 7. Welcome Email
  WELCOME: {
    subject: 'Welcome to Fitness Club Tarsadi! 🏋️',
    render(data) {
      const name = escapeHtml(data.name || 'Member');
      const membership = escapeHtml(data.membership || data.plan || 'Gym Membership');
      const joinDate = escapeHtml(data.joinDate || data.startDate || 'Today');
      const expiryDate = escapeHtml(data.expiryDate || 'N/A');
      const memberId = escapeHtml(data.memberId || data.id || '');

      const html = wrapTemplate('Welcome to Fitness Club Tarsadi', `
        <div class="greeting" style="font-size:18px; font-weight:700; color:#C8F536; margin-bottom:12px;">Welcome to the Family, ${name}! 🎉</div>
        <p class="body-text" style="color:#D4D4D8; line-height:1.6; margin-bottom:20px;">
          We are thrilled to welcome you to <strong>Fitness Club Tarsadi</strong>. Your membership is now officially active. Our certified trainers and modern equipment are here to support your fitness transformation every step of the way.
        </p>
        <div class="highlight-card" style="background:#1A211B; border:1px solid rgba(200,245,54,0.3); border-radius:8px; padding:16px; margin-bottom:20px;">
          <table style="width:100%; border-collapse:collapse; font-size:13px; color:#FFFFFF;">
            ${memberId ? `<tr><td style="padding:6px 0; color:#A1A1AA;">Member ID:</td><td style="padding:6px 0; text-align:right; font-weight:700; color:#C8F536;">${memberId}</td></tr>` : ''}
            <tr><td style="padding:6px 0; color:#A1A1AA;">Membership Plan:</td><td style="padding:6px 0; text-align:right; font-weight:600;">${membership}</td></tr>
            <tr><td style="padding:6px 0; color:#A1A1AA;">Start Date:</td><td style="padding:6px 0; text-align:right; font-weight:600;">${joinDate}</td></tr>
            <tr><td style="padding:6px 0; color:#A1A1AA;">Valid Until:</td><td style="padding:6px 0; text-align:right; font-weight:600;">${expiryDate}</td></tr>
          </table>
        </div>
        <p class="body-text" style="color:#D4D4D8; line-height:1.6; margin-bottom:16px;">
          <strong>Gym Highlights & Hours:</strong><br>
          • Operating Hours: Mon–Sat 6:00 AM – 9:30 PM (Sunday Closed)<br>
          • Location: Pgp Township, Kim - Kosamba Rd, Opp. Vaibhav Bungalows, Tarsadi, Kosamba<br>
          • Phone: +91 99999 00000
        </p>
        <p class="body-text" style="color:#D4D4D8; line-height:1.6; margin-bottom:24px;">
          Please remember to check in at the front desk before each session. Train hard, stay consistent, and achieve your goals!
        </p>
      `);

      const text = `Welcome to Fitness Club Tarsadi, ${data.name || 'Member'}!\n\nYour membership (${data.membership || 'Gym Membership'}) is active.\nMember ID: ${data.memberId || data.id || 'N/A'}\nValid Until: ${data.expiryDate || 'N/A'}\n\nHours: Mon–Sat 6:00 AM – 9:30 PM\nLocation: Pgp Township, Kim - Kosamba Rd, Opp. Vaibhav Bungalows, Tarsadi, Kosamba\nPhone: +91 99999 00000\n\nTrain Hard. Live Strong!`;
      return { subject: this.subject, html, text };
    }
  },

  // 8. Custom Email
  CUSTOM: {
    subject: 'Update from Fitness Club Tarsadi',
    render(data) {
      const name = escapeHtml(data.name || 'Member');
      let customSubject = data.subject || data.customSubject || this.subject;
      let rawMsg = data.message || data.customMessage || 'Thank you for training with Fitness Club Tarsadi.';

      // Dynamic placeholder replacement: {{name}}, {{amount}}, {{date}}, {{membership}}
      customSubject = customSubject
        .replace(/\{\{name\}\}/gi, data.name || 'Member')
        .replace(/\{\{amount\}\}/gi, data.amount ? `₹${data.amount}` : '')
        .replace(/\{\{date\}\}/gi, data.date || '')
        .replace(/\{\{membership\}\}/gi, data.membership || '');

      rawMsg = rawMsg
        .replace(/\{\{name\}\}/gi, data.name || 'Member')
        .replace(/\{\{amount\}\}/gi, data.amount ? `₹${data.amount}` : '')
        .replace(/\{\{date\}\}/gi, data.date || '')
        .replace(/\{\{membership\}\}/gi, data.membership || '');

      const escapedLines = rawMsg.split('\n').map(l => escapeHtml(l)).join('<br>');
      const html = wrapTemplate(customSubject, `
        <div class="greeting" style="font-size:18px; font-weight:700; margin-bottom:12px;">Hello ${name} 👋,</div>
        <div class="body-text" style="color:#D4D4D8; line-height:1.7; margin-bottom:24px; font-size:14px;">
          ${escapedLines}
        </div>
      `);

      const text = `Hello ${data.name || 'Member'},\n\n${rawMsg}\n\n— Fitness Club Tarsadi (+91 99999 00000)`;
      return { subject: customSubject, html, text };
    }
  }
};

// Aliases for template name variations
TEMPLATES.PAYMENT_RECEIPT = TEMPLATES.RECEIPT_EMAIL;
TEMPLATES.MEMBERSHIP_EXPIRING = TEMPLATES.MEMBERSHIP_EXPIRY;
TEMPLATES.FEE_DUE = TEMPLATES.FEE_REMINDER;

function renderTemplate(templateKey, data = {}) {
  const rawKey = String(templateKey || '').toUpperCase().replace(/[\s-]/g, '_');
  const normalizedKey = rawKey === 'MEMBERSHIP_EXPIRING' ? 'MEMBERSHIP_EXPIRY'
    : (rawKey === 'PAYMENT_RECEIPT' || rawKey === 'RECEIPT') ? 'RECEIPT_EMAIL'
    : (rawKey === 'FEE_DUE') ? 'FEE_REMINDER'
    : rawKey;

  const tpl = TEMPLATES[normalizedKey] || TEMPLATES[rawKey] || TEMPLATES.CUSTOM;
  return tpl.render(data);
}

module.exports = {
  TEMPLATES,
  renderTemplate,
  escapeHtml
};
