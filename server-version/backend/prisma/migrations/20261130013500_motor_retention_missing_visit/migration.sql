ALTER TABLE cognitive_motor_visit_clocks ADD COLUMN omission_digest text
 CHECK (omission_digest IS NULL OR (omission_digest ~ '^[0-9a-f]{64}$' AND return_digest IS NULL));
