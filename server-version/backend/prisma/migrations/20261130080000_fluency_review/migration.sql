CREATE TABLE cognitive_fluency_reviews (
  session_id text NOT NULL REFERENCES cognitive_sessions(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  author_id text NOT NULL,
  decisions_encrypted text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, revision)
);
