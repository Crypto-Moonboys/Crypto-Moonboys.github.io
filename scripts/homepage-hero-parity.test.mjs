import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const homepageContract = JSON.parse(await readFile(path.join(root, 'scripts/fixtures/homepage-approved-contract.json'), 'utf8'));
const output = process.env.HERO_SCREENSHOT_DIR || path.join(root, 'test-artifacts', 'homepage-hero-verification');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    assert.ok(file.startsWith(root + path.sep));
    const content = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(content);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({ headless: true });
  await mkdir(output, { recursive: true });
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    // Keep real local scripts, CSS and artwork; avoid third-party video/API traffic.
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto(origin + '/join-us-on-the-wax-blockchain.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#build-moonboy').waitFor();
    await page.evaluate(() => document.fonts.ready);
    const heroImage = page.locator('main > .home-neon-cityscape img');
    await heroImage.waitFor();
    await heroImage.evaluate(image => image.decode());
    assert.equal(await page.locator('iframe[data-src*="pyvZa_USoNc"]').count(), 0,
      'The removed featured player must not return');
    // Load lazy artwork through its normal viewport trigger before checking
    // natural dimensions; decode alone does not start an offscreen lazy load.
    for (const image of await page.locator('#home-top-message > img').all()) {
      await image.scrollIntoViewIfNeeded();
      await image.evaluate(image => image.decode());
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    for (const reducedMotion of ['no-preference', 'reduce']) {
      await page.emulateMedia({ reducedMotion });
      const result = await page.evaluate(() => {
        const duplicate = document.getElementById('home-top-message');
        const builder = document.getElementById('build-moonboy');
        const mission = document.getElementById('how-it-works');
        const props = ['font-family', 'font-size', 'font-weight', 'line-height', 'color', 'background', 'text-shadow', 'animation', 'padding', 'margin', 'border', 'border-radius', 'outline', 'box-shadow', 'letter-spacing', 'text-transform', 'text-align', 'width', 'max-width', 'opacity', 'display', 'visibility'];
        // Sample both animations at the same phase without changing their CSS.
        document.querySelectorAll('.hero-pulse-line').forEach(e => e.getAnimations().forEach(a => { a.pause(); a.currentTime = 2250; }));
        const styles = section => [section, section.firstElementChild, section.querySelector('h1'), section.querySelector('.hero-secondary-heading'), section.querySelector('p')].map(e => Object.fromEntries(props.map(p => [p, getComputedStyle(e).getPropertyValue(p)])));
        const hero = document.querySelector('main > .home-neon-cityscape');
        const heroImage = hero.querySelector('img');
        const gallery = document.querySelector('main > .home-art-strip');
        const gallerySets = [...gallery.querySelectorAll('.home-art-strip-set')];
        const heroRect = heroImage.getBoundingClientRect();
        const artwork = [...duplicate.querySelectorAll(':scope > img')];
        const fontPx = selector => {
          const element = document.querySelector(selector);
          return element ? Number.parseFloat(getComputedStyle(element).fontSize) : NaN;
        };
        const typography = {
          hero: fontPx('#home-top-message > .simple-wrap:first-child > h1'),
          secondary: fontPx('#home-top-message .hero-secondary-heading'),
          pulse: fontPx('#home-top-message > .simple-wrap:first-child > .hero-pulse-line'),
          missionTitle: fontPx('#home-core-mission-title'),
          missionBody: fontPx('.home-core-mission > p'),
          sectionTitle: fontPx('#open-creative-academy-title'),
          sectionBody: fontPx('#open-creative-academy .history-blurb p:not(.history-lead)'),
          sectionLead: fontPx('#open-creative-academy .history-lead'),
          subsection: fontPx('.history-blurb h3'),
          finalTitle: fontPx('.simple-final h2'),
        };
        return {
          topStyles: styles(duplicate),
          typography,
          messages: {
            topHeading: duplicate.firstElementChild.querySelector('h1').textContent,
            topPulse: duplicate.firstElementChild.querySelector('p').textContent,
            secondaryHeading: duplicate.firstElementChild.querySelector('.hero-secondary-heading').textContent,
          },
          first: document.querySelector('main').firstElementChild === hero,
          followsHero: duplicate.previousElementSibling === hero,
          heroFullWidth: heroRect.width === innerWidth && heroImage.naturalWidth > 0 &&
            Math.abs(heroRect.height - heroRect.width * heroImage.naturalHeight / heroImage.naturalWidth) < 1,
          heroSource: heroImage.getAttribute('src'),
          heroStatic: !hero.querySelector('iframe,button,video') &&
            heroImage.loading === 'eager' && heroImage.getAttribute('fetchpriority') === 'high',
          unloadedPlayers: [...document.querySelectorAll('iframe[data-src]')].length === 5 &&
            [...document.querySelectorAll('iframe[data-src]')].every(f => f.hidden && !f.hasAttribute('src')),
          nativeMp4Unloaded: document.querySelector('video.history-video[hidden] source[data-src]') !== null &&
            document.querySelector('video.history-video source').getAttribute('src') === null &&
            getComputedStyle(document.querySelector('video.history-video')).display === 'none',
          videoPlaceholderVisible: (() => {
            const placeholder = document.querySelector('.history-video-wrap button[data-video-activate]');
            return placeholder && getComputedStyle(placeholder).display !== 'none' &&
              placeholder.getBoundingClientRect().width > 0;
          })(),
          builderFollowsMissionText: duplicate.nextElementSibling === gallery && gallery.nextElementSibling === builder,
          galleryLoop: gallerySets.length === 2 && gallerySets[1].getAttribute('aria-hidden') === 'true' &&
            gallerySets.every(set => set.querySelectorAll('img').length === 9) &&
            JSON.stringify([...gallerySets[0].querySelectorAll('img')].map(img => img.getAttribute('src'))) ===
              JSON.stringify([...gallerySets[1].querySelectorAll('img')].map(img => img.getAttribute('src'))),
          builderBeforeAcademy: builder?.nextElementSibling === mission,
          directHomepage: !document.querySelector('.build-moonboy-hero') &&
            !document.querySelector('a[href="/enter.html"]') &&
            !document.querySelector('#cm-bad-days-intro') &&
            !document.querySelector('script[src*="first-visit-intro"]'),
          noObsoleteCta: !document.querySelector('.homepage-build-cta'),
          noRemovedCopy: !document.body.textContent.includes('GET READY #PLAYERONE') &&
            !document.body.textContent.includes('We Collaborate We Create We Inspire'),
          inlineStyles: duplicate.firstElementChild.querySelectorAll('[style]').length + Number(duplicate.hasAttribute('style')),
          noOverflow: document.documentElement.scrollWidth === innerWidth && [duplicate].every(s => [...s.querySelectorAll('h1,p')].every(e => e.scrollWidth <= e.clientWidth)),
          artworkSources: artwork.map(image => image.getAttribute('src')),
          artworkNaturalHeight: artwork.length === 2 && artwork.every(image => {
            const r = image.getBoundingClientRect();
            return image.naturalWidth > 0 && r.width === innerWidth && Math.abs(r.height - r.width * image.naturalHeight / image.naturalWidth) < 1;
          }),
        };
      });
      const text = html => html.replace(/<[^>]*>/g, '');
      assert.deepEqual(result.messages, {
        topHeading: text(homepageContract.top_heading_html), topPulse: text(homepageContract.top_pulse_html),
        secondaryHeading: text(homepageContract.top_secondary_heading_html),
      }, width + 'px distinct approved messages');
      for (const key of ['first', 'followsHero', 'heroFullWidth', 'builderFollowsMissionText', 'builderBeforeAcademy', 'directHomepage', 'noObsoleteCta', 'noRemovedCopy', 'noOverflow', 'galleryLoop', 'artworkNaturalHeight', 'heroStatic', 'unloadedPlayers', 'nativeMp4Unloaded', 'videoPlaceholderVisible']) assert.equal(result[key], true, width + 'px ' + key);
      assert.equal(result.heroSource, '/img/homepage/Crypto%20Moonboys%20WAXP%20Neon%20Cityscape222.jpg');
      assert.deepEqual(result.artworkSources, ['/art/WAXP%20Pop%20Culture%20vs%20Meme%20Mayhem.jpg', '/img/BUILD%20A%20CRYPTO%20MOONBOY%20ONLINE.jpg']);
      assert.equal(result.inlineStyles, 0);
      assert.equal(result.topStyles[0].background.startsWith('rgba(0, 0, 0, 0)'), true, 'No section panel');
      assert.equal(result.topStyles[2].background.startsWith('rgba(0, 0, 0, 0)'), true, 'No heading panel');
      assert.equal(result.topStyles[2].border.startsWith('0px'), true, 'No heading border');
      assert.equal(result.topStyles[3].color, 'rgb(243, 189, 37)', 'Second headline stays gold');
      const type = result.typography;
      assert(Object.values(type).every(Number.isFinite), width + 'px typography selectors must resolve');
      assert(type.hero > type.secondary && type.secondary > type.sectionTitle,
        width + 'px hero > supporting headline > section title');
      assert(Math.abs(type.missionTitle - type.sectionTitle) < 0.5 &&
        Math.abs(type.sectionTitle - type.finalTitle) < 0.5,
        width + 'px all main section headings must share one responsive size');
      assert(Math.abs(type.missionBody - type.sectionBody) < 0.5,
        width + 'px body copy must match across mission and academy');
      assert(type.sectionTitle > type.subsection && type.subsection > type.sectionLead &&
        type.sectionLead >= type.missionBody && type.pulse > type.missionBody,
        width + 'px headings, lead copy, animated line and body copy form a clear hierarchy');
      assert(type.missionBody >= 18 && type.sectionBody >= 18,
        width + 'px main content must remain comfortably readable');
      assert.ok(result.topStyles[4].animation.includes(reducedMotion === 'reduce' ? 'none' : 'heroPulse'));
      if (reducedMotion === 'no-preference') {
        for (const [name, selector] of [['top', '#home-top-message']]) {
          await page.locator(selector).screenshot({ path: path.join(output, width + '-' + name + '.png') });
        }
      }
      console.log(width + 'px / ' + reducedMotion + ': style, text, placement, visibility, overflow and image checks passed');
    }

    // Explicit activation is the only path that sets a network video src.
    const button = page.locator('button[data-media-activate]').first();
    const player = button.locator('..');
    assert.equal(await player.locator('iframe').getAttribute('src'), null, 'No YouTube player request before Play');
    await player.locator('button[data-media-activate]').click();
    await page.waitForFunction(() => {
      const frame = document.querySelector('iframe[data-src]');
      return frame && frame.src.includes('autoplay=1') && frame.hidden === false;
    });
    assert.equal(await player.locator('button[data-media-activate]').isHidden(), true);
    const otherFrames = await page.locator('iframe[data-src]').evaluateAll(frames => frames.slice(1).every(frame => frame.hidden && !frame.hasAttribute('src')));
    assert.equal(otherFrames, true, 'Only the clicked video loads; other players remain deferred');
    await page.close();
  }
  // First and returning visitors land on the homepage directly. The old
  // splash URL is a noindex redirect, not a separate artwork experience.
  const visitorContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const visitor = await visitorContext.newPage();
  await visitor.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await visitor.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  assert.equal(visitor.url(), origin + '/', 'First-time visitor arrives at homepage');
  assert.equal(await visitor.locator('#build-moonboy').count(), 0, 'Lightweight homepage does not mount the heavy avatar builder');
  assert.equal(await visitor.locator('iframe,video,.home-art-strip').count(), 0, 'Lightweight homepage does not load embeds, video or gallery');
  assert.match(await visitor.locator('main h1').textContent(), /YEAR 3008/);
  await visitor.goto(origin + '/claim-moonboy.html', { waitUntil: 'domcontentloaded' });
  assert.equal(await visitor.locator('a[href="/join-us-on-the-wax-blockchain.html"]').count(), 1, 'Claim Moonboy has one clear WAX entry link');
  await visitor.locator('a[href="/join-us-on-the-wax-blockchain.html"]').click();
  await visitor.waitForURL(origin + '/join-us-on-the-wax-blockchain.html');
  assert.equal(await visitor.locator('#build-moonboy').count(), 1, 'WAX experience retains the original builder');
  await visitor.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  assert.equal(await visitor.locator('#cm-bad-days-intro').count(), 0, 'No automatic splash overlay');
  await visitor.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await visitor.locator('#cm-bad-days-intro').count(), 0, 'Returning visitor still sees homepage');
  await visitor.goto(origin + '/enter.html', { waitUntil: 'domcontentloaded' });
  await visitor.waitForURL(origin + '/');
  assert.equal(await visitor.locator('.build-moonboy-hero').count(), 0, 'Legacy splash never renders artwork');
  await visitor.goto(origin + '/my-moonboy.html', { waitUntil: 'domcontentloaded' });
  const badDaysPanels = visitor.locator('#bad-days-artwork img');
  assert.equal(await badDaysPanels.count(), 5, 'Five panels now live on My Moonboy');
  // Images are intentionally lazy below the mission ledger. Their intrinsic
  // height is unknown until loaded, so scroll and decode each before measuring
  // rather than sampling offscreen placeholders after DOMContentLoaded.
  for (const [index, panel] of (await badDaysPanels.all()).entries()) {
    // Lazy images may be cancelled and restarted while scrolling to the next
    // panel. Wait for a completed, decoded image instead of immediately
    // calling decode() during an in-flight lazy request.
    await panel.scrollIntoViewIfNeeded();
    await panel.evaluate(image => { image.loading = 'eager'; });
    try {
      await panel.evaluate(async image => {
        if (!image.complete) {
          await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('image load timeout')), 15000);
            const finish = () => { clearTimeout(timeout); resolve(); };
            const fail = () => { clearTimeout(timeout); reject(new Error('image load failed')); };
            image.addEventListener('load', finish, { once: true });
            image.addEventListener('error', fail, { once: true });
            if (image.complete) finish();
          });
        }
        if (!image.naturalWidth || !image.naturalHeight) {
          throw new Error('image completed without valid intrinsic dimensions');
        }
        await image.decode();
      });
    } catch (error) {
      const details = await panel.evaluate(image => ({
        src: image.currentSrc || image.src, complete: image.complete,
        naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight
      }));
      throw new Error('Bad Days panel ' + (index + 1) +
        ' failed to load/decode: ' + JSON.stringify(details), { cause: error });
    }
  }
  const panels = await badDaysPanels.evaluateAll(images => images.map(image => {
    const rect = image.getBoundingClientRect();
    return { width: rect.width, height: rect.height, alt: image.alt, source: image.getAttribute('src') };
  }));
  assert.ok(panels.every((panel, index) =>
    Math.abs(panel.width - 390) <= 1 && panel.height > 0 &&
    panel.alt.includes((index + 1) + ' of 5') &&
    panel.source.endsWith('V' + (index + 1) + '.jpg')
  ), 'Five panels retain order, accessibility labels and full 390px viewport width');
  await visitorContext.close();
  console.log('First visit, return visit, legacy redirect and moved artwork checks passed');
  console.log('Screenshots: ' + output);
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
