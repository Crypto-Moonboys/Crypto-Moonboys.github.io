# Meme Swarm popup frames

The two preserved PNG masters supply 18 reusable text backings. Runtime loads
only the registered lossless WebPs; alpha and visible RGB match the masters.

| Sheet | Master and runtime dimensions | Frames |
| --- | --- | --- |
| notifications | 1536 × 1024 | wave, boss, warning, event, modifier, combo, score, emp, panic |
| panels | 1254 × 1254 | milestone, start, pause, gameOver, summary, upgrade, upgradeCard, risk, riskCard |

These generated sheets are **not uniform sprite grids**. `popup-ui.js` declares
an individual crop and an opaque text-safe rectangle for every design. Do not
slice them into equal cells. Nine-slicing extends the empty centre and rim;
central crests keep their proportions. Nothing is resized into a square atlas.

The renderer measures actual font widths on every message layout. Messages grow
and wrap inside the safe rectangle, including long unbroken numbers. Text is
not baked into the artwork and is never ellipsised. The fallback uses the same
text geometry if an image is loading, fails, or reports unexpected dimensions.

At the game's 540 × 660 logical canvas, upgrade cards are about 163 × 330 and
risk cards 243 × 280. Their separate label, description, level and selection
areas are inside the artwork's safe region. Mobile CSS scales this same canvas.
The text-fit test also checks 320-pixel logical layouts with conservative font
metrics. Six summary milestones fit between the stats panel and restart hint.

Notification inventory: 6 boss warnings, 11 wave modifiers, 10 surprise events,
9 fixed status messages, 9 faction messages and 6 milestone entries (51 total;
not 51 unique literal strings). Dynamic wave, combo and score values reuse the
same frames. Start/pause/game-over, summary and selection panels use the second
sheet. Existing powerup pills and permanent HUD counters are separate UI.

Validation:

- `node games/invaders-3008/tests/popup-ui.test.mjs`
- `npm run images:runtime:check`
- `node games/invaders-3008/tests/invaders-sanity.test.mjs`
- `node games/invaders-3008/tests/boss-sprites.test.mjs`
- `node games/invaders-3008/tests/frog-fleet.test.mjs`

Browser QA exercised the actual renderer for start, pause, simultaneous battle
notices, upgrade cards, risk choices and a large-value summary with six milestone
badges, with both fallback and loaded Share Tech Mono fonts. No ranked run,
production deployment or score submission was performed.
