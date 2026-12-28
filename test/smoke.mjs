// Run with npm run smoke after installing the release assets and Playwright.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { grids, images } from '../tools/assets.mjs';
import { launchBrowser } from '../tools/headless.mjs';
import { serveSite } from '../tools/site.mjs';
import { checkMobile } from './mobile.mjs';

const server = createServer(serveSite).listen(0, '0.0.0.0');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  for (const [file, size] of grids) {
    const res = await fetch(base + '/volumes/' + file, { headers: { 'Accept-Encoding': 'gzip' } });
    assert.equal(res.status, 200, file);
    assert.equal(res.headers.get('content-encoding'), 'gzip');
    assert.equal((await res.arrayBuffer()).byteLength, size, file);
  }
  browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 450, height: 800 } });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(res.url());
  });
  await page.goto(base + '/?t=12.5&paused');
  await page.locator('#intro').waitFor({ state: 'hidden' });
  await page.locator('#wipe').waitFor();
  assert.ok(await page.locator('#flight').isVisible());
  assert.equal(await page.locator('#items button').count(), 6);
  const error = await page.evaluate(() =>
    document.getElementById('flight').getContext('webgl2').getError()
  );
  assert.equal(error, 0);
  await page.keyboard.press('h');
  assert.ok(await page.locator('body.clean').count());
  await page.keyboard.press('h');
  // Shortcuts still work while the timeline has focus. Arrows move the slider.
  const timeline = page.locator('#timeline');
  await timeline.focus();
  await page.keyboard.press('c');
  await page.locator('#compare[aria-pressed="true"]').waitFor();
  await page.keyboard.press('c');
  await page.locator('#compare[aria-pressed="false"]').waitFor();
  await page.keyboard.press('ArrowRight');
  assert.equal(Number(await timeline.inputValue()), 12.51);
  await page.evaluate(
    async (files) => {
      await Promise.all(
        files.map(async (file) => {
          const img = new Image();
          img.src = 'volumes/' + file;
          await img.decode();
        })
      );
    },
    [...images]
  );
  await page.goto(base + '/process/');
  const edges = page.locator('#edges-compare');
  await edges.press('End');
  assert.equal(await edges.getAttribute('aria-valuetext'), '100 percent earlier field');
  assert.equal(
    await page.locator('#field .pair').evaluate((el) => el.style.getPropertyValue('--seam')),
    '100%'
  );
  assert.equal(await page.locator('#compare').inputValue(), '43');
  const links = await page
    .locator('a.source:not([href^="https"])')
    .evaluateAll((items) => items.map((item) => item.href));
  for (const url of links) {
    const res = await fetch(url, { method: 'HEAD' });
    assert.equal(res.status, 200, new URL(url).pathname);
  }
  await page.goto(base + '/compare/');
  for (let i = 0; i < 4; i++) {
    await page.click('[data-index="' + i + '"]');
    await page.locator('#stage[aria-busy="false"]').waitFor();
    assert.ok(await page.locator('#loading').isHidden());
    await page.click('[data-view="diff"]');
    await page.selectOption('#scope', 'hybrid');
    await page.locator('#stage[aria-busy="false"]').waitFor();
    assert.match(await page.getAttribute('#downloadReference', 'href'), /-hybrid\.webp$/);
    await page.selectOption('#scope', 'full');
    await page.locator('#stage[aria-busy="false"]').waitFor();
  }
  assert.deepEqual(errors, []);
  await checkMobile(browser, base);
  console.log('Verified WebGL playback controls, demo assets, source links and all four comparisons.');
} finally {
  await browser?.close();
  server.close();
}
