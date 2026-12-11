import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const html = read('ai-user.html').replace(/<script\b[^>]*\bsrc="\/js\/[^"]+"[^>]*><\/script>/gi, '');
const resources = new Map([
  ['/ai-user.html', { body: html, contentType: 'text/html' }],
  ...['studio-core.js', 'launcher.js'].map(file => [
    '/creator-studio/' + file,
    { body: read('creator-studio/' + file), contentType: 'text/javascript' },
  ]),
  ['/css/wiki.css', { body: read('css/wiki.css'), contentType: 'text/css' }],
  ['/css/page-hero-art.css', { body: read('css/page-hero-art.css'), contentType: 'text/css' }],
]);

const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 960 } });
    const errors = [];
    await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const resource = resources.get(new URL(route.request().url()).pathname);
      return resource ? route.fulfill(resource) : route.abort();
    });
    await page.goto('http://creator.test/ai-user.html');
    const cta = page.getByRole('button', { name: 'Copy SPARKY starter' });
    assert.equal(await cta.count(), 1, 'exactly one starter copy button');
    assert.equal(await cta.isVisible(), true);
    await cta.click();
    const prompt = await page.getByRole('textbox', { name: 'SPARKY starter to copy' }).inputValue();
    assert.match(prompt, /upload ONE GK Moonboy \/ Fly Girl/);
    assert.match(prompt, /guides\/sparky\/creator-campaign\.md/);
    assert.match(await page.locator('#status').textContent(), /Press Ctrl\+C/);
    await page.getByRole('button', { name: /My own art or brand/ }).click();
    await cta.click();
    assert.match(await page.getByRole('textbox', { name: 'SPARKY starter to copy' }).inputValue(), /Do not require a Moonboy or NFT/);
    await page.getByLabel('Choose your AI assistant').selectOption('gemini');
    assert.equal(await page.getByRole('link', { name: 'Open Gemini' }).getAttribute('href'), 'https://gemini.google.com/app');
    assert.equal(await page.locator('.gpt-group, #creator-memory-studio').count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'horizontal overflow at ' + width);
    assert.deepEqual(errors, [], 'browser errors at ' + width);
    await page.close();
  }
} finally {
  await browser.close();
}
