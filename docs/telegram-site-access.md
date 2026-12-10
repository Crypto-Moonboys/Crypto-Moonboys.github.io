# Telegram access for Crypto Moonboys

The public homepage and its presentation assets are available to everyone. Any active
Telegram website session can load the other pages and their private assets. Group
membership plays no part in this check. Individual games and services still enforce
their own existing eligibility rules.

The homepage opens a dismissible sign-in dialog for guests. A deep link opens a
sign-in screen at the same URL. After Telegram redirects back, the screen exchanges
the existing website credential and reloads the requested URL. The apex host holds
only a host-scoped HttpOnly cookie. Verification uses the existing session's idle
and absolute expiry, revocation and account block. Site credentials share the
existing expiry index and cleanup. They are distinct from API credentials and
require no migration.

Telegram sign-in requests `openid profile`. The API keeps the verified Telegram ID
and account mapping, profile name, username when present, sign-in activity and
hashed session credentials. Sign-in does not request a Telegram password, phone
number or message access. Gameplay and other optional features can keep their own
account records.

## Release

The Deploy GitHub Pages workflow still runs both existing compatibility checks. The
access Worker and restricted GitHub origin are opt-in through the repository variable
`MOONBOYS_SITE_GATE_LIVE=true`. The normal Pages publication remains in effect while
the variable is unset. The protected `cloudflare-production` environment retains
deployment approval. The release token needs permission to update the site's
Worker and its two routes as well as access the existing session database binding.

1. Review and merge the PR. Keep the current homepage-only Cloudflare redirect
   enabled while setting up the release. Confirm the merged Moonboys API release
   shipped the authorised site reader. Configure the same random 32-byte
   lowercase hex `MOONBOYS_SITE_READER_TOKEN` as a Moonboys API Worker secret, as
   a secret in the `cloudflare-production` GitHub environment, and for the
   Brain mirror workflow after its reader update. The site release installs the
   secret on `moonboys-site` automatically. Keep the value out of source and logs.
2. Add a Cloudflare cache-bypass rule after Cache Everything for the apex and
   www hostnames before enabling the Worker. The gate independently sends
   `private, no-store` and `Cloudflare-CDN-Cache-Control: no-store` for session
   responses and protected assets. Keep the existing API routes and cache rules.
3. Set the repository variable and run Deploy GitHub Pages on `main`. Verify the
   `release-site` job deployed `moonboys-site` to both site hostnames and
   the GitHub Pages job deployed only the origin fallback. The more specific
   `/api/waxonedge/*` Cloudflare route stays on `moonboys-api`.
4. Disable the single redirect named **Crypto Moonboys homepage only during
   construction**. Verify the apex homepage, the www redirect, a logged-out direct
   wiki URL and a game asset URL. Complete real Telegram sign-in with an account
   outside the group, open that wiki URL and a game, sign out, then check the direct
   links again. Check the GitHub Pages origin serves only the fallback. Workers.dev
   and preview URLs are disabled. Verify SWARMSY lookup and Telegram portrait
   input reads and confirm that the Brain mirror receives the published snapshot.
5. If the sign-in or routing check fails, restore the homepage-only redirect. Site
   assets live behind Cloudflare until the rollout is accepted. The public source
   repository and any independent copies remain publicly readable.

Private HTML, wiki JSON and search data request a session. An authenticated
server-only reader covers published lore inputs and avatar layers without
opening them to anonymous website visitors.
