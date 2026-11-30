-- Temporary server-owned matrix progress. Survey cognitive FINAL remains in its
-- existing immutable result table.
CREATE TABLE survey_cognitive_ability_matrix_checkpoints (
  session_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  wave_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  publication_id TEXT NOT NULL,
  slot_key TEXT NOT NULL,
  epoch INTEGER NOT NULL CHECK (epoch = 1),
  measurement_digest TEXT NOT NULL CHECK (measurement_digest ~ '^[0-9a-f]{64}$'),
  binding_hash TEXT NOT NULL CHECK (binding_hash ~ '^[0-9a-f]{64}$'),
  state_hash TEXT NOT NULL CHECK (state_hash ~ '^[0-9a-f]{64}$'),
  state_cipher TEXT NOT NULL CHECK (octet_length(state_cipher) BETWEEN 1 AND 65536),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 43),
  expires_at TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT survey_cognitive_ability_matrix_checkpoint_session_fk
    FOREIGN KEY (session_id, project_id, wave_id, attempt_id, publication_id, slot_key, epoch)
    REFERENCES survey_cognitive_sessions(id, project_id, wave_id, attempt_id, publication_id, slot_key, epoch)
    ON DELETE CASCADE
);

CREATE INDEX survey_cognitive_ability_matrix_checkpoint_expiry_idx
  ON survey_cognitive_ability_matrix_checkpoints(expires_at, session_id);
