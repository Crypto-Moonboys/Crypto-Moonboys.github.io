ALTER TABLE moonpet_devices
  ADD COLUMN account_access INTEGER NOT NULL DEFAULT 0 CHECK (account_access IN (0, 1));
