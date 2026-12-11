import { signInPrompt, signInScript } from './sign-in.mjs';
import { timingSafeEqual } from 'node:crypto';
import { publicDocument } from '../moonboys-api/shared/published-lore-text.mjs';

const SITE_ORIGIN = 'https://cryptomoonboys.com';
const COOKIE = '__Host-moonboys_site';
const IDLE_SECONDS = 1800;
const publicFiles = new Set([
  '/', '/index.html', '/favicon.ico', '/favicon.png', '/CRYPTO-MOONBOYS-BITCOIN-LOGO.png',
  '/img/CRYPTO-MOONBOYS-BITCOIN-LOGO.png', '/SPARKY%20FLOATING%20CLIP.png', '/art/telegram6uty.png',
  '/art/responsive/shell-moonboys-logo-72.png', '/art/responsive/shell-moonboys-logo-144.png',
  '/art/responsive/shell-sparky-72.png', '/art/responsive/shell-sparky-144.png',
  '/img/homepage/top-hazard-strip.jpg', '/css/wiki.css', '/css/wax-market-ticker.css', '/css/site-icons.css',
  '/js/api-config.js', '/js/identity-gate.js', '/js/site-shell.js', '/js/site-stats.json',
  '/js/arcade/core/global-event-bus.js', '/js/core/moonboys-state.js', '/js/core/daily-loop-state.js',
  '/js/components/connection-status-panel.js', '/js/components/global-player-header.js',
  '/js/components/live-activity-summary.js', '/js/wax-market-caps.js', '/js/player-action-sync.js',
  '/js/site-icons.js', '/js/nbg-roamer.js', '/game/assets/asset-manifest.json',
  '/game/assets/player/nbg-runner-animation-manifest.json',
  '/img/Neon%20GKNIFTYHEADS%20Tag-Run%20Launch.jpg',
]);

// Restrict the public asset prefixes to simple paths and the formats used on the homepage.
const homeMedia = /^\/(?:img\/home|art\/icons|game\/assets)\/(?:[\w-]+\/)*[\w.-]+\.(?:png|webp|jpg|jpeg|gif|avif|svg|ogg|mp3|wav)$/i;
const petBotMedia = /^\/img\/pets\/CRYPTO%20MOONBOYS%20(?:PET%20)?[A-Z]+(?:%20[A-Z]+)*\.jpg$/;
const proofFormat = /^s1_[A-Za-z0-9_-]{43}$/;
const cookieFormat = /^g1_[A-Za-z0-9_-]{43}$/;
const exactServerInputs = new Set([
  '/brain-feed/index.json', '/sitemap.xml', '/js/wiki-index.json',
  '/js/leader-lore-sources.json', '/js/waterfront-deterministic-knowledge.json',
  '/data/avatar-builder-manifest.json', '/community-wikis/device-index.json',
]);

function canReadServerInput(request, env, pathname) {
  const supplied = request.headers.get('X-Moonboys-Site-Reader') || '';
  const secret = env.MOONBOYS_SITE_READER_TOKEN || '';
  if (!/^[a-f0-9]{64}$/.test(secret) || !/^[a-f0-9]{64}$/.test(supplied)) return false;
  const encode = new TextEncoder();
  if (!timingSafeEqual(encode.encode(secret), encode.encode(supplied))) return false;
  return exactServerInputs.has(pathname) || publicDocument(pathname) ||
    /^\/brain-feed\/records\/[a-f0-9]{64}\.json$/.test(pathname) ||
    /^\/community-wikis\/answers\/[a-z0-9]+(?:-[a-z0-9]+)*\.json$/u.test(pathname) ||
    /^\/data\/[a-z0-9.]+\/(?:template-rarity|template-stats|live-template-supply|trait-exposure|holder-leaderboard|asset-rarity-leaderboard|live-asset-rarity|sync-status|market-analytics)\.json$/.test(pathname) ||
    /^\/img\/avatar-builder\/layers\/(?:[\w-]+\/)*[\w.-]+\.webp$/.test(pathname);
}

const activeCredential = `
  FROM telegram_website_credentials c
  JOIN telegram_website_sessions s ON s.session_hash = c.session_hash
  LEFT JOIN telegram_anticheat_state a ON a.telegram_id = s.telegram_id
  WHERE c.token_hash = ? AND c.expires_at > ? AND s.revoked_at IS NULL
    AND s.expires_at > ? AND s.last_seen_at > ? AND COALESCE(a.is_blocked, 0) <> 1`;

function headers(contentType) {
  return {
    'Content-Type': contentType,
    'Cache-Control': 'private, no-store',
    'Cloudflare-CDN-Cache-Control': 'no-store',
    'Referrer-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
  };
}

async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function siteCookie(request) {
  const values = (request.headers.get('Cookie') ?? '').split(';').map(part => part.trim())
    .filter(part => part.startsWith(COOKIE + '=')).map(part => part.slice(COOKIE.length + 1));
  return values.length === 1 && cookieFormat.test(values[0]) ? values[0] : null;
}

async function sessionFor(db, token, now) {
  return db.prepare('SELECT s.session_hash, s.expires_at ' + activeCredential)
    .bind(await digest(token), now, now, now - IDLE_SECONDS).first();
}

async function grantSiteAccess(request, db, now) {
  if (request.method !== 'POST' || request.headers.get('Origin') !== SITE_ORIGIN) {
    return new Response(null, { status: 403, headers: headers('text/plain') });
  }
  const input = await request.json().catch(() => null);
  if (typeof input?.proof !== 'string' || !proofFormat.test(input.proof)) {
    return new Response(null, { status: 401, headers: headers('text/plain') });
  }
  // A given short-lived API proof can mint only one distinct site credential.
  // The site prefix is rejected by the API's existing website proof verifier.
  const session = await sessionFor(db, input.proof, now);
  if (!session) return new Response(null, { status: 401, headers: headers('text/plain') });
  const token = 'g1_' + await digest('site-session:' + input.proof);
  const result = await db.prepare(`
    INSERT OR IGNORE INTO telegram_website_credentials (token_hash, session_hash, expires_at)
      SELECT ?, s.session_hash, s.expires_at ${activeCredential}`)
    .bind(await digest(token), await digest(input.proof), now, now, now - IDLE_SECONDS).run();
  if (result.success !== true) throw new Error('site_session_write_failed');
  if (!await sessionFor(db, token, now)) {
    return new Response(null, { status: 401, headers: headers('text/plain') });
  }
  return new Response(null, {
    status: 204,
    headers: { ...headers('text/plain'),
      'Set-Cookie': `${COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${session.expires_at - now}` },
  });
}

function guestPage(request) {
  const responseHeaders = {
    ...headers('text/html; charset=utf-8'),
    'X-Robots-Tag': 'noindex',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self' https://api.cryptomoonboys.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  };
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Log in for full access · Crypto Moonboys</title></head>
<body style="background:#090a10;color:#f7f4ed;font-family:system-ui">${signInPrompt(false)}</body></html>`;
  return new Response(request.method === 'HEAD' ? null : body, { status: 401, headers: responseHeaders });
}

function lockCache(response, privatePage = true) {
  const result = new Response(response.body, response);
  result.headers.set('Cache-Control', 'private, no-store');
  result.headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
  if (privatePage) result.headers.set('X-Robots-Tag', 'noindex');
  return result;
}

function assetRequest(request, url) {
  if (!url.pathname.endsWith('/')) return request;
  const index = new URL(url);
  index.pathname += 'index.html';
  return new Request(index, request);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname === 'www.cryptomoonboys.com') {
      return Response.redirect(SITE_ORIGIN + url.pathname + url.search, 308);
    }
    if (url.origin !== SITE_ORIGIN) return new Response(null, { status: 404 });
    const now = Math.floor(Date.now() / 1000);
    try {
      if (url.pathname === '/_site-access/session') return await grantSiteAccess(request, env.DB, now);
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
      if (url.pathname === '/_site-access/prompt.js') {
        return new Response(request.method === 'GET' ? signInScript : null, { headers: headers('text/javascript; charset=utf-8') });
      }
      const homepage = url.pathname === '/' || url.pathname === '/index.html';
      if (canReadServerInput(request, env, url.pathname)) {
        const siteRequest = new Request(request);
        siteRequest.headers.delete('X-Moonboys-Site-Reader');
        return lockCache(await env.ASSETS.fetch(assetRequest(siteRequest, url)), false);
      }
      if (!homepage && (publicFiles.has(url.pathname) || homeMedia.test(url.pathname) || petBotMedia.test(url.pathname))) {
        return env.ASSETS.fetch(request);
      }
      if (url.pathname === '/robots.txt') {
        return new Response(request.method === 'GET' ? 'User-agent: *\nDisallow: /\nAllow: /$\n' : null,
          { headers: headers('text/plain; charset=utf-8') });
      }
      const token = siteCookie(request);
      const signedIn = !!(token && await sessionFor(env.DB, token, now).catch(error => {
        if (!homepage) throw error;
        return null;
      }));
      if (homepage) {
        const page = await env.ASSETS.fetch(assetRequest(request, url));
        if (request.method === 'HEAD' || signedIn || !page.ok) {
          return lockCache(page, false);
        }
        const withPrompt = lockCache(new HTMLRewriter().on('body', {
          element(body) { body.append(signInPrompt(true), { html: true }); },
        }).transform(page), false);
        withPrompt.headers.delete('ETag');
        return withPrompt;
      }
      if (signedIn) {
        const response = await env.ASSETS.fetch(assetRequest(request, url));
        if (response.status === 404 && !url.pathname.endsWith('/') && !url.pathname.split('/').at(-1).includes('.')) {
          const directory = new URL(url);
          directory.pathname += '/';
          const index = await env.ASSETS.fetch(assetRequest(request, directory));
          if (index.ok) return lockCache(Response.redirect(directory, 308));
        }
        return lockCache(response);
      }
      if (request.headers.get('Sec-Fetch-Mode') === 'navigate' || request.headers.get('Accept')?.includes('text/html')) return guestPage(request);
      return new Response(null, { status: 401, headers: headers('text/plain') });
    } catch {
      return new Response('Site sign-in is temporarily unavailable.', { status: 503, headers: headers('text/plain') });
    }
  },
};
