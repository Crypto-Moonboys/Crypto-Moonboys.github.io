# Chain Maze terrain

Seven approved sheets, 36 tiles each (252 total). The first two generated sheets
are deliberately excluded; sheet 01 is the corrected square replacement.
`sources.json` records the original filenames and unchanged master SHA-256 values.

Each six-level block uses one sheet: 1–6 sheet 01, 7–12 sheet 02, 13–18 sheet 03,
19–24 sheet 04, 25–30 sheet 05, 31–36 sheet 06, 37–42 sheet 07. Level 43 starts
the visual cycle again. Theme order: brick, concrete, steel, cyber, ruins, basalt.

Brick levels use approximately 85% plain brick/asphalt from sheet 07, with 15%
accents from the current sheet. The final block is entirely clean brick.
All approved variants remain reachable. Selection is stable per level and cell
and does not consume gameplay random numbers.

`js/arcade/games/pac-chain/terrain.js` samples 168×168 interior squares from the
original unevenly spaced sheets. This avoids stretching and sheet gutters. The
full masters remain unchanged. Only pipeline-generated lossless runtime WebPs
are loaded by the game, on demand. Floors are darkened for pickup/actor contrast.
The cached terrain repaints when assets load, level/size changes, or walls change;
pellets and actors are drawn separately. Missing art retains plain playable tiles.
Collision, scoring, enemy behavior, auth and leaderboard logic are untouched.

Checks: `node --test scripts/chain-maze-terrain.test.mjs`,
`npm run images:runtime:check`, and the focused runtime image policy tests.
