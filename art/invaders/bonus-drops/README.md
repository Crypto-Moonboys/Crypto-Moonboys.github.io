# Animated bonus drops

The original generated sheet is packed into a uniform 8-column × 5-row atlas.
Each PNG master cell is 200 × 200 with centred artwork within 160 × 160 and
20px transparent padding. The registered lossless runtime is 800 × 500:
100px cells, 80px artwork and 10px padding. All 40 frames are isolated.

| Row | Game type | Symbol |
| --- | --- | --- |
| 0 | rapid | Gold lightning |
| 1 | spread | Cyan spreading bullets |
| 2 | shield | Green shield |
| 3 | multiplier | Pink x2 |
| 4 | slow | Purple hourglass |

`bonus-sprites.js` maps existing powerup IDs to rows and animates at 8 fps from
game elapsed time. Reduced motion uses frame zero. Pausing gameplay freezes the
animation. The renderer draws a 24px orb, keeping the existing radius-10 pickup
hitbox, movement, drop rates and effects unchanged. No new powerup logic exists
in the sprite module. Missing/loading/invalid images retain the old circle and
letter fallback. Runtime loads the WebP once, when a drop is first encountered.

Validation: `node games/invaders-3008/tests/bonus-sprites.test.mjs` covers all five
IDs, all 40 crops, lossless alpha/colour preservation, reduced motion, failed
images and actual renderer calls with immutable pickup state. Browser QA shows
all five falling orbs at actual game size and verifies frozen animation.
