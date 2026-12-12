-- Explorer presence is a separate opt-in from the companion's appearance.
ALTER TABLE waterfront_companion_presence ADD COLUMN explorer_x INTEGER;
ALTER TABLE waterfront_companion_presence ADD COLUMN explorer_y INTEGER;
ALTER TABLE waterfront_companion_presence ADD COLUMN explorer_facing INTEGER;
ALTER TABLE waterfront_companion_presence ADD COLUMN explorer_avatar INTEGER;
