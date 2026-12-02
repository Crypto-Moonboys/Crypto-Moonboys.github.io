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

## Bot sprites

Ten transparent 1536×1024 sheets replace the player and enemy bodies. Each has
24 square 256×256 frames: six movement poses per row, facing up/down/left/right.
The revised yellow sheet is the player. Red covers chasers and elites; green
covers patrol, splitter and healer; blue covers hunter, ambusher, random and glitch.
Elite health, mutation badges, player shield and frightened effects remain
separate overlays. Animation freezes while paused or stationary.

`bot-sprites.js` loads the lossless runtime WebPs on demand. `bot-frames.js`
records centers measured from each frame's visible alpha bounds, with one scale
per sheet to avoid generation-induced drift. Original masters remain unchanged.
Missing/loading sheets retain the existing body rendering. Sprite size follows
maze cell size without changing collision, speed, scoring or respawn placement.

Checks: `node --test scripts/chain-maze-bots.test.mjs`. All 240 frames are checked
for square crops, visible subjects and unclipped transparent margins.

Six additional sheets: rainbow (glitch), camo (patrol), pink tattoo (splitter),
molten (elite level 5), glacier (elite level 10), void (elite level 15).
Elite appearances repeat every three boss encounters. Existing red, green and
blue bots remain in use. All ten sheets use 24 square frames with measured
alpha-bound anchors. Boss scale and hitboxes retain their existing values.

## Pickups, effects and interface art

Eleven additional masters provide five animated pickups/traps, five effect types,
five interface frames, sixteen upgrade/modifier icons and seven 16-frame upgrade
animations. `game-art-data.js` records explicit pixel rectangles for these uneven
atlases and their visible centres; the renderer preserves source aspect ratios.
Only lossless runtime WebPs are loaded, lazily as needed. Missing art retains
playable shapes/text; animated upgrade cards fall back to their static icons.

World pickups/status art pause with the game. Upgrade cards and interface lighting
continue during selection. Power cells, rare cores, traps and status effects have
restrained local glow; ordinary chips stay small. Hover/focus highlights cards.
Reduced-motion preference freezes looping sprite frames and pulsing brightness.
Hit/death bursts are bounded visual effects; they do not alter damage or scoring.
All listeners/assets/widgets are disposed with the game. Canvas icons are decorative;
upgrade names, descriptions and actual buttons stay accessible DOM content.

Rainbow/camo/pink enemies and three rotating bosses are included in this update.
Checks: `node --test scripts/chain-maze-art.test.mjs` plus existing bot, movement,
respawn, terrain and arcade protection checks, and runtime image policy validation.

## Modular shell frames and boost controls

Six frame colours are packed into 48 independent pieces: top-left, top-right,
bottom-left and bottom-right corners, plus top/bottom/left/right straight rails.
`shell-frame-source-master.png` preserves the generated original. Run
`node scripts/pack-chain-maze-frame-parts.mjs` to reproduce the parts master by
copying RGBA pixels exactly, without resampling or alpha compositing. Runtime
parts use an 8-column × 6-row atlas; `modular-frames.js` records each crop.

Corners keep a fixed size for each surface. Rails repeat at that same uniform
scale; the last rail is cropped to fit. No entire frame or edge is stretched.
This applies to canvas HUD/boss/start/game-over frames and local banners as well
as the shared DOM Game Over dialog, notifications, stats, drawers and boost cards.
The original five-frame sheet remains preserved, but runtime panels now use the
modular parts. Text, score values and buttons stay live and retain their handlers.

The second new sheet supplies 24 transparent icons: eight Arcade modifiers,
toolbar controls, locked/selected badges, menu and radio symbols. Unsupported
modifiers remain disabled; only Score Surge, Slow Chaos and Golden Chance are
supported by this adapter. Art never changes modifier unlocks or selections.

`shell-art.js` decorates only Chain Maze/its legacy Pac Chain route and handles
late-created/replaced popups, resize and changing audio/pause states. Panels are
painted at their exact measured size and cached; CSS adds restrained pulse/glow
without a permanent canvas repaint loop. Reduced-motion users get static lights.
Observers, icon nodes and image callbacks are cleaned up on game destruction.

Generation direction: six hollow square industrial gunmetal frames with cyan,
gold, purple, red, green and silver signal lamps; and a 6×4 atlas of matching
transparent boost/control symbols. No wording is baked into panel art. Source
filenames, hashes and grid information are recorded in `shell-sources.json`.

Checks: `node --test scripts/chain-maze-shell-art.test.mjs` verifies non-stretch
geometry, all 48 packed parts against source pixels, all 24 icon crops, loading
fallbacks, disposal and control states. Existing gameplay/protection checks apply.
