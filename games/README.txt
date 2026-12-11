Moonboys games shell pack

What this is:
- updated /games/index.html
- snake.html rebuilt inside the main site shell

Important:
- /index.html in the repo root is your main homepage
- /games/index.html is the arcade landing page
- /games/ on the live site automatically serves /games/index.html

Game links (GK, 11 December 2026)
- Playable pages load /js/arcade/core/game-links.js. Ordinary HTTP(S) links, including dynamically generated NPC and menu links, use a separate browser tab/window with noopener.
- Same-page anchors, downloads, disabled links, non-web protocols and explicit Telegram login/logout controls retain their original behavior. The arcade catalogue, Telegram launcher, legacy redirects and deliberate game-exit buttons are not navigation links inside a running game.
- Add the shared deferred script to new game entry pages as part of the game build.
