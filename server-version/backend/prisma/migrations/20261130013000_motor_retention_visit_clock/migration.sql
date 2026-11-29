CREATE TABLE cognitive_motor_visit_clocks (
 session_id text PRIMARY KEY REFERENCES cognitive_sessions(id) ON DELETE CASCADE,
 training_digest text NOT NULL CHECK (training_digest ~ '^[0-9a-f]{64}$'),
 sealed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 opened_at timestamptz,
 return_digest text CHECK (return_digest ~ '^[0-9a-f]{64}$'),
 closed_at timestamptz,
 CHECK ((return_digest IS NULL) = (closed_at IS NULL)),
 CHECK (opened_at IS NULL OR opened_at BETWEEN sealed_at + interval '20 hours' AND sealed_at + interval '36 hours'),
 CHECK (closed_at IS NULL OR (opened_at IS NOT NULL AND closed_at >= opened_at AND closed_at <= opened_at + interval '1 hour'))
);
