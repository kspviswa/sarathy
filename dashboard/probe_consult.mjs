import { chromium } from 'playwright';
const TOKEN = 'TfkIklsl8jfyg16JomGPUZdp0KRXAv85VGMdi8_joPs';
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript((t) => { localStorage.setItem('sarathy_token', t); }, TOKEN);
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://127.0.0.1:18790/?section=consult', { waitUntil: 'networkidle' });
await page.waitForTimeout(3000);
const thread = await page.$('[data-testid="consult-thread"]');
if (thread) { await thread.click(); await page.waitForTimeout(3500); }
const txt = await page.evaluate(() => {
  const el = document.querySelector('[data-testid="consult-view"]');
  return el ? el.innerText : 'NO CONSULT VIEW';
});
console.log('=== CONSULT VIEW TEXT (first 3000) ===');
console.log(txt.slice(0, 3000));
console.log('=== errors ===', errors.slice(0,5));
await page.screenshot({ path: '/tmp/consult.png', fullPage: false });
console.log('screenshot saved');
await browser.close();
