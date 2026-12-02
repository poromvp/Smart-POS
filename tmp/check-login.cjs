const { chromium } = require('../e2e/node_modules/@playwright/test');
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [username, route] of [
      ['admin', '/admin'], ['admin02', '/admin'],
      ['manager01', '/admin'], ['manager02', '/admin'],
      ['chef01', '/kds'], ['chef02', '/kds'],
      ['cashier01', '/pos'], ['cashier02', '/pos'],
      ['waiter01', '/order-taking'], ['waiter02', '/order-taking'],
    ]) {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto('http://localhost/login');
      await page.locator('#login-username').fill(username);
      await page.locator('#login-password').fill('12345678');
      await page.locator('button[type=submit]').click();
      await page.waitForURL('http://localhost' + route, { timeout: 15000 });
      const meResponse = page.waitForResponse(r => r.url().endsWith('/api/auth/me'), { timeout: 15000 });
      await page.reload();
      const me = await meResponse;
      if (me.status() !== 200) throw new Error(username + ' session failed: ' + me.status());
      console.log(username + ': login + reload PASS (' + route + ')');
      await context.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
