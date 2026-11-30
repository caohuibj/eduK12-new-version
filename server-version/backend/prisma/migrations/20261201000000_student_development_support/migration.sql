-- Ordinary, explicit contact requests. No clinical score or diagnosis is stored.
CREATE TABLE student_development_support_policies (
  organization_id text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  school_year_id text NOT NULL,
  begins_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  policy_hash text NOT NULL CHECK (policy_hash ~ '^[a-f0-9]{64}$'),
  policy_cipher text NOT NULL,
  prepared_by_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > begins_at),
  PRIMARY KEY (organization_id, school_year_id)
);

CREATE TABLE student_development_support_cases (
  episode_id text PRIMARY KEY REFERENCES assessment_episodes(id) ON DELETE RESTRICT,
  organization_id text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  student_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  publication_hash text NOT NULL CHECK (publication_hash ~ '^[a-f0-9]{64}$'),
  plan_key text NOT NULL CHECK (plan_key IN ('H_A','H_C_T','H_C_P','H_C_REVIEW')),
  plan_version text NOT NULL,
  school_year_id text NOT NULL,
  policy_hash text NOT NULL CHECK (policy_hash ~ '^[a-f0-9]{64}$'),
  authority_cipher text NOT NULL,
  owner_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  backup_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  delivery_state text CHECK (delivery_state IN ('OPEN','ACKNOWLEDGED','IN_PROGRESS','CLOSED','TRANSFERRED')),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  opened_at timestamptz,
  ack_due_at timestamptz,
  contact_due_at timestamptz,
  backup_due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, school_year_id) REFERENCES student_development_support_policies(organization_id, school_year_id) ON DELETE RESTRICT,
  CHECK (owner_id <> backup_id AND owner_id <> student_id AND backup_id <> student_id),
  CHECK ((delivery_state IS NULL AND revision=0 AND opened_at IS NULL AND ack_due_at IS NULL AND contact_due_at IS NULL)
    OR (delivery_state IS NOT NULL AND revision>0 AND opened_at IS NOT NULL AND ack_due_at IS NOT NULL AND contact_due_at IS NOT NULL))
);
CREATE INDEX student_dev_support_owner_idx ON student_development_support_cases(organization_id, owner_id, opened_at);
CREATE INDEX student_dev_support_backup_idx ON student_development_support_cases(organization_id, backup_id, ack_due_at);

CREATE TABLE student_development_support_events (
  episode_id text NOT NULL REFERENCES student_development_support_cases(episode_id) ON DELETE RESTRICT,
  request_id text NOT NULL,
  actor_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  event_kind text NOT NULL CHECK (event_kind IN ('OPEN','ACKNOWLEDGED','IN_PROGRESS','CLOSED','TRANSFERRED','BACKUP_DUE')),
  revision integer NOT NULL CHECK (revision > 0),
  command_hash text NOT NULL CHECK (command_hash ~ '^[a-f0-9]{64}$'),
  data_cipher text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (episode_id, request_id)
);
