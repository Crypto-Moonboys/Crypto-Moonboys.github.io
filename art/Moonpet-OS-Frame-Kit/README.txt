MOONPET OS FRAME KIT

Six level palettes. Each has nine RGBA PNG masters and matching lossless
WebP files. Use the -runtime.webp versions when wiring the game.

Use the four corner PNGs on their own for open-sided stat tiles.
For a complete resizeable frame, place the corners and repeat the rails
between them at a fixed scale. Clip the final repeat to fill the gap.

Source canvas sizes
  Corner sprites    184 x 168 px
  Horizontal rail    32 x 48 px
  Vertical rail      48 x 32 px

Rail orientation
  Top     Use rail-horizontal-runtime.webp as supplied.
  Bottom  Flip rail-horizontal-runtime.webp top to bottom.
  Left    Use rail-vertical-runtime.webp as supplied.
  Right   Flip rail-vertical-runtime.webp left to right.

Keep the full PNG canvases and align their outside edges with the frame.
Apply the same uniform scale to all six pieces for a smaller UI frame.
The two full-frame PNGs are ready for fixed-size cards and buttons.
Each crest-overlay-runtime.webp is a separate asset for optional placement.
