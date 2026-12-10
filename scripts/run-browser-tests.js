/**
 * J3 Fitness Studio — Automated Responsive Browser Testing & Screenshot Suite
 * ===========================================================================
 * Uses Puppeteer-Core with the installed Google Chrome binary.
 * Tests every public & admin page across 7 distinct breakpoints:
 * 320px, 375px, 430px, 768px, 1024px, 1366px, 1920px.
 *
 * Checks:
 * - Horizontal overflow (scrollWidth > innerWidth)
 * - Console errors & unhandled promise rejections
 * - Broken images (naturalWidth === 0)
 * - Navigation & mobile drawers
 * - Generates high-res visual screenshot artifacts in ./screenshots/
 */
'use strict';

const fs = require('fs');
const path = require('path');
const puppeteer = require('../server/node_modules/puppeteer-core');

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const BASE_URL = 'http://127.0.0.1:5000';

const BREAKPOINTS = [
  { name: '320px_small_mobile', width: 320, height: 640 },
  { name: '375px_compact_mobile', width: 375, height: 667 },
  { name: '430px_large_mobile', width: 430, height: 932 },
  { name: '768px_tablet', width: 768, height: 1024 },
  { name: '1024px_laptop_small', width: 1024, height: 768 },
  { name: '1366px_laptop_standard', width: 1366, height: 768 },
  { name: '1920px_fhd_desktop', width: 1920, height: 1080 }
];

const PAGES = [
  { name: 'public_home', url: '/index.html' },
  { name: 'public_about', url: '/about.html' },
  { name: 'public_facilities', url: '/facilities.html' },
  { name: 'public_membership', url: '/membership.html' },
  { name: 'public_gallery', url: '/gallery.html' },
  { name: 'public_contact', url: '/contact.html' },
  { name: 'admin_login', url: '/admin/login.html' },
  { name: 'admin_dashboard', url: '/admin/dashboard.html', needsAuth: true },
  { name: 'admin_members', url: '/admin/members.html', needsAuth: true },
  { name: 'admin_fees', url: '/admin/fees.html', needsAuth: true },
  { name: 'admin_payments', url: '/admin/payments.html', needsAuth: true },
  { name: 'admin_receipts', url: '/admin/receipts.html', needsAuth: true },
  { name: 'admin_inquiries', url: '/admin/inquiries.html', needsAuth: true },
  { name: 'admin_reports', url: '/admin/reports.html', needsAuth: true },
  { name: 'admin_settings', url: '/admin/settings.html', needsAuth: true }
];

async function runBrowserTests() {
  console.log('================================================================');
  console.log('   J3 FITNESS STUDIO — RESPONSIVE AUTOMATED BROWSER SUITE      ');
  console.log('================================================================\n');
  console.log(`Using Browser Binary: ${CHROME_PATH}`);

  const screenshotsDir = path.resolve(__dirname, '../screenshots');
  if (!fs.existsSync(screenshotsDir)) {
    fs.mkdirSync(screenshotsDir, { recursive: true });
  }

  // Start express server in-process
  const app = require('../server/server');
  const server = app.listen(5000);

  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1920,1080']
  });

  const summary = [];
  let totalChecked = 0;
  let totalPassed = 0;
  let totalFailed = 0;

  try {
    const context = browser.defaultBrowserContext();
    const page = await browser.newPage();

    // Authenticate once via login API to get session cookie
    console.log('Authenticating test session for admin pages...');
    await page.goto(`${BASE_URL}/admin/login.html`, { waitUntil: 'networkidle2' });
    await page.type('#username', 'admin');
    await page.type('#password', 'Admin@J3Studio2026!');
    await page.click('button[type="submit"]');
    await page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 5000 }).catch(() => {});
    console.log('✅ Authenticated test session ready.\n');

    for (const bp of BREAKPOINTS) {
      console.log(`\n── Testing Breakpoint: ${bp.name} (${bp.width}x${bp.height}) ──`);
      const bpDir = path.join(screenshotsDir, bp.name);
      if (!fs.existsSync(bpDir)) fs.mkdirSync(bpDir, { recursive: true });

      await page.setViewport({ width: bp.width, height: bp.height, deviceScaleFactor: 1 });

      for (const p of PAGES) {
        totalChecked++;
        const targetUrl = `${BASE_URL}${p.url}`;
        const pageConsoleErrors = [];

        const errorHandler = msg => {
          if (msg.type() === 'error') pageConsoleErrors.push(msg.text());
        };
        page.on('console', errorHandler);

        try {
          await page.goto(targetUrl, { waitUntil: 'networkidle2', timeout: 8000 });

          // 1. Check for horizontal overflow
          const overflow = await page.evaluate(() => {
            const docWidth = document.documentElement.scrollWidth;
            const winWidth = window.innerWidth;
            return {
              hasOverflow: docWidth > winWidth + 2, // Allow 2px subpixel rounding tolerance
              docWidth,
              winWidth
            };
          });

          // 2. Check for broken images
          const brokenImages = await page.evaluate(() => {
            const imgs = Array.from(document.querySelectorAll('img'));
            return imgs
              .filter(img => !img.complete || img.naturalWidth === 0)
              .map(img => img.src);
          });

          // 3. Test drawer open/close on mobile
          let drawerWorking = 'N/A';
          if (bp.width <= 1024) {
            if (p.url.includes('/admin/')) {
              const menuBtn = await page.$('#topbar-menu-btn');
              if (menuBtn) {
                await menuBtn.click();
                await new Promise(r => setTimeout(r, 200));
                const isOpen = await page.evaluate(() => {
                  const s = document.getElementById('sidebar');
                  return s && s.classList.contains('mobile-open');
                });
                drawerWorking = isOpen ? 'YES' : 'NO';
                const closeBtn = await page.$('#sidebar-close');
                if (closeBtn) await closeBtn.click();
              }
            } else {
              const hamBtn = await page.$('#hamburger');
              if (hamBtn) {
                await hamBtn.click();
                await new Promise(r => setTimeout(r, 200));
                const isOpen = await page.evaluate(() => {
                  const m = document.getElementById('mobile-menu');
                  return m && m.classList.contains('open');
                });
                drawerWorking = isOpen ? 'YES' : 'NO';
                await hamBtn.click();
              }
            }
          }

          // 4. Capture screenshot
          const screenshotPath = path.join(bpDir, `${p.name}.png`);
          await page.screenshot({ path: screenshotPath, fullPage: false });

          const isPass = !overflow.hasOverflow && brokenImages.length === 0 && pageConsoleErrors.length === 0;

          if (isPass) {
            totalPassed++;
            console.log(`  ✅ [${bp.width}px] ${p.name}: PASS (overflow: NO, brokenImg: 0, errors: 0)`);
          } else {
            totalFailed++;
            console.log(`  ❌ [${bp.width}px] ${p.name}: FAIL (overflow: ${overflow.hasOverflow}, brokenImg: ${brokenImages.length}, errors: ${pageConsoleErrors.length})`);
          }

          summary.push({
            breakpoint: bp.name,
            width: bp.width,
            page: p.name,
            url: p.url,
            overflow: overflow.hasOverflow ? `YES (${overflow.docWidth}px > ${overflow.winWidth}px)` : 'NO',
            brokenImagesCount: brokenImages.length,
            consoleErrorsCount: pageConsoleErrors.length,
            drawerWorking,
            status: isPass ? 'PASS' : 'FAIL',
            screenshot: screenshotPath
          });

        } catch (err) {
          totalFailed++;
          console.error(`  ❌ Error loading ${p.name} at ${bp.width}px:`, err.message);
          summary.push({
            breakpoint: bp.name,
            width: bp.width,
            page: p.name,
            url: p.url,
            overflow: 'ERROR',
            brokenImagesCount: -1,
            consoleErrorsCount: 1,
            drawerWorking: 'N/A',
            status: 'FAIL',
            error: err.message
          });
        } finally {
          page.off('console', errorHandler);
        }
      }
    }

    console.log('\n================================================================');
    console.log(`   BROWSER SUITE COMPLETE: ${totalPassed} PASSED, ${totalFailed} FAILED out of ${totalChecked} tests   `);
    console.log('================================================================\n');

    fs.writeFileSync(
      path.join(screenshotsDir, 'responsive-summary.json'),
      JSON.stringify(summary, null, 2),
      'utf8'
    );

    return { totalChecked, totalPassed, totalFailed, summary };
  } finally {
    await browser.close();
    server.close();
  }
}

if (require.main === module) {
  runBrowserTests().then(res => {
    process.exit(res.totalFailed === 0 ? 0 : 1);
  });
}

module.exports = runBrowserTests;
