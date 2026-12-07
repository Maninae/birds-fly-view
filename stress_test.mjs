// Stress test for birds-fly-view lifecycle.
import { chromium } from 'playwright';

const URL = 'http://localhost:5191/birds-fly-view/';
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

const errors = [];
const consoleLogs = [];

async function waitLoadingGone(page, timeout = 15000) {
  try {
    await page.waitForFunction(
      () => {
        const el = document.querySelector('.bfv-loading');
        return !el || el.style.display === 'none';
      },
      { timeout },
    );
  } catch (e) {
    console.log('[warn] loading veil did not close within', timeout);
  }
}

async function main() {
  const browser = await chromium.launch({ args, headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('console', (msg) => consoleLogs.push({ type: msg.type(), text: msg.text() }));
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('dialog', (d) => {
    consoleLogs.push({ type: 'ALERT!', text: 'alert(): ' + d.message() });
    d.dismiss();
  });

  try {
    await page.goto(URL, { waitUntil: 'load', timeout: 20000 });
    console.log('[step] loaded');
    await page.waitForTimeout(1500);

    // 1) XSS in address field.
    console.log('[step] XSS in address');
    const input = page.locator('.bfv-search input');
    await input.fill('<img src=x onerror=alert(1)> Street');
    await page.locator('.bfv-search button[type="submit"]').click();
    await page.waitForTimeout(3500);
    await waitLoadingGone(page);
    console.log('[result] alerts logged:', consoleLogs.filter(l => l.type === 'ALERT!').length);

    // Escape any takeoff to return to title.
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(300);
    await input.fill('');

    // 2) Rapid double click on preset — race two takeoffs.
    console.log('[step] rapid double-click preset');
    const preset = page.locator('.bfv-preset').first();
    await preset.click({ force: true });
    await page.waitForTimeout(60);
    await preset.click({ force: true });
    await waitLoadingGone(page, 20000);
    console.log('[result] errors after double-click:', errors.length);

    const heapMB = async () => {
      const h = await page.evaluate(() => performance.memory ? performance.memory.usedJSHeapSize : 0);
      return (h / 1024 / 1024).toFixed(1);
    };
    console.log('[heap] after first takeoff:', await heapMB());

    // 3) Escape mid-flight, pick a different preset.
    console.log('[step] Escape + switch preset');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const presets = await page.locator('.bfv-preset').all();
    if (presets.length >= 2) {
      await presets[1].click({ force: true });
      await waitLoadingGone(page, 20000);
    }
    console.log('[heap] after second takeoff:', await heapMB());

    // 4) Re-takeoff loop.
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const ps = await page.locator('.bfv-preset').all();
      const idx = (i + 2) % ps.length;
      await ps[idx].click({ force: true });
      await waitLoadingGone(page, 20000);
      console.log(`[heap] re-takeoff #${i + 3}:`, await heapMB());
    }

    // 5) photoreal modal without key.
    console.log('[step] open photoreal modal, save empty, cancel');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await page.locator('button[data-bfv-photoreal]').click({ force: true }).catch(() => {});
    await page.waitForTimeout(500);
    await page.locator('button[data-bfv-key-save]').click({ force: true }).catch(() => {});
    await page.waitForTimeout(400);
    await page.locator('button[data-bfv-key-cancel]').click({ force: true }).catch(() => {});
    await page.waitForTimeout(500);

    // 6) DEV hook check.
    const hasDevHook = await page.evaluate(() => !!window.__bfvBird);
    console.log('[check] __bfvBird in prod build (expect false):', hasDevHook);

    await page.screenshot({ path: '/tmp/bfv_shot.png' });
    console.log('[screenshot] /tmp/bfv_shot.png');

  } catch (err) {
    console.error('[fatal]', err);
  } finally {
    console.log('\n== last 40 console logs ==');
    for (const l of consoleLogs.slice(-40)) console.log(`  [${l.type}] ${l.text}`);
    console.log('\n== page errors ==');
    for (const e of errors) console.log(`  ${e}`);
    console.log('\n== TOTAL errors:', errors.length);
    await browser.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
