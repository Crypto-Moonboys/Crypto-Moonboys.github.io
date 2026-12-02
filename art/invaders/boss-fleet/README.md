# Meme Swarm boss sprites

Six approved boss ships, 16 frames each. The archetype ID selects the artwork;
there is no random skin swap and no change to gameplay or boss selection.

| Boss | Archetype | File stem | Existing body/hitbox |
| --- | --- | --- | --- |
| CYBER TROLL | `theWall` | `cyber-troll` | 120 × 54 |
| CORRUPT APE | `theSplitter` | `corrupt-ape` | 80 × 44 |
| LASER CAT | `theSniper` | `laser-cat` | 80 × 44 |
| SHIBA WARLORD | `theSwarmKing` | `shiba-warlord` | 80 × 44 |
| GLITCH UNICORN | `theGlitchCore` | `glitch-unicorn` | 80 × 44 |
| SHIBA DOOM RIDER | `theBomber` | `shiba-doom-rider` | 80 × 44 |

Masters are 2048 × 2048 PNGs with a 4 × 4 grid of 512px cells. The required
runtime pipeline generates 1024 × 1024 lossless WebPs with 256px cells and
nearest-neighbour scaling. All six runtime sheets total 2,521,796 bytes
(2.40 MiB). A decoded sheet is approximately 4 MiB of RGBA pixel
data, excluding browser overhead. Sheets load once, on first encounter.

Frames run left to right then top to bottom at 8 fps, using elapsed gameplay
time. Reduced motion uses frame zero. Each boss has one fixed crop covering
all its frames, fits proportionally inside its existing body and stays centred.
Damage flashes use the same crop and placement; firing briefly brightens the
sprite. HP bars, names and phase labels remain in the renderer.

Missing, failed or incorrectly sized sheets retain the original procedural
boss. No artwork is fetched from AutoSprite, Google or another external host.

Rebuild and check from the repository root:

```sh
npm run images:runtime
npm run images:runtime:check
node games/invaders-3008/tests/boss-sprites.test.mjs
node games/invaders-3008/tests/frog-fleet.test.mjs
node games/invaders-3008/tests/invaders-sanity.test.mjs
npm run test:invaders-ship
```

The boss test verifies all 96 frames against actual source/derivative pixels,
checks archetype coverage, crop bounds and transparency, then exercises the
real renderer through every boss and phase, damage/firing flashes, labels,
health bars, reduced motion and load failure without mutating boss state.
