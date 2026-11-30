-- A rating supplements a verified immutable WHOLE_V2 FINAL, with no changes to the original trial or score.
CREATE TABLE cognitive_ability_reasoning_reviews (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  attempt_id text NOT NULL REFERENCES composite_assessment_attempts(id) ON DELETE RESTRICT,
  attempt_epoch integer NOT NULL CHECK (attempt_epoch > 0),
  slot_key text NOT NULL,
  item_id text NOT NULL,
  task_id text NOT NULL CHECK (task_id IN ('T01', 'T02', 'T03', 'T04')),
  raw_hash text NOT NULL CHECK (raw_hash ~ '^[a-f0-9]{64}$'),
  binding_hash text NOT NULL CHECK (binding_hash ~ '^[a-f0-9]{64}$'),
  artifact_digest text NOT NULL CHECK (artifact_digest ~ '^[a-f0-9]{64}$'),
  artifact_cipher text NOT NULL,
  rubric_version text NOT NULL,
  first_rater_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  second_rater_id text REFERENCES users(id) ON DELETE RESTRICT,
  adjudicator_id text REFERENCES users(id) ON DELETE RESTRICT,
  assigned_by_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cognitive_reasoning_review_personnel CHECK (
    assigned_by_id <> first_rater_id AND (
      (task_id = 'T03' AND second_rater_id IS NULL AND adjudicator_id IS NULL)
      OR (
        task_id <> 'T03' AND second_rater_id IS NOT NULL AND adjudicator_id IS NOT NULL
        AND first_rater_id <> second_rater_id AND first_rater_id <> adjudicator_id AND second_rater_id <> adjudicator_id
        AND assigned_by_id <> second_rater_id AND assigned_by_id <> adjudicator_id
      )
    )
  ),
  CONSTRAINT cognitive_reasoning_review_item UNIQUE (attempt_id, attempt_epoch, slot_key, item_id)
);

CREATE INDEX cognitive_reasoning_review_first_queue ON cognitive_ability_reasoning_reviews(organization_id, first_rater_id, created_at);
CREATE INDEX cognitive_reasoning_review_second_queue ON cognitive_ability_reasoning_reviews(organization_id, second_rater_id, created_at);
CREATE INDEX cognitive_reasoning_review_third_queue ON cognitive_ability_reasoning_reviews(organization_id, adjudicator_id, created_at);

CREATE TABLE cognitive_ability_reasoning_ratings (
  review_id text NOT NULL REFERENCES cognitive_ability_reasoning_reviews(id) ON DELETE RESTRICT,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 3),
  actor_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  rating_digest text NOT NULL CHECK (rating_digest ~ '^[a-f0-9]{64}$'),
  rating_cipher text NOT NULL,
  rated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (review_id, position),
  UNIQUE (review_id, actor_id)
);
