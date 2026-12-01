# Meme Swarm frog fleet

32 approved frog ships, each with a 16-frame facial animation: **512 frames**.
All variants enter the normal enemy selection pool; they do not change enemy
health, hitboxes, movement, rewards or wave progression.

- Masters: 2048 × 2048 PNG, four rows and four columns of 512 × 512 cells.
- Runtime: 512 × 512 lossless WebP, four rows and four columns of 128 × 128 cells.
- Frames run left to right, then top to bottom, at 8 fps (two-second loop).
- Transparent pixels have alpha 0; visible pixels have alpha 255.
- Each ship uses a single crop covering all its frames, with stable placement.
- Reduced-motion users see frame 0. Frozen gameplay time freezes the animation.
- Sheets load on first encounter and fall back to procedural art on load errors.
- All runtime sheets total 4,119,422 bytes (3.93 MiB). Decoding all 32
  uses approximately 32 MiB of RGBA pixel data, excluding browser overhead.

The original green and first turquoise sheets were centred and padded to the
same 2048px master grid as the 30 corrected sheets. Full-resolution masters
remain here for future exports; the browser requests only runtime WebPs.

Variant IDs and fixed source crops are in
`js/arcade/games/invaders/frog-fleet.js`; the current art inventory is in
`art/invaders/swarm-art-manifest.json`.

Rebuild and verify from the repository root:

```sh
npm run images:runtime
npm run images:runtime:check
node games/invaders-3008/tests/frog-fleet.test.mjs
node games/invaders-3008/tests/invaders-sanity.test.mjs
npm run test:invaders-ship
```

The fleet test checks every frame's actual pixels and bounds, alpha and lossless
colour preservation, loading failures, reduced motion, stable placement and
cropped hit flashes through the real renderer.
