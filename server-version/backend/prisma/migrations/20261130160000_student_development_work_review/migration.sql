-- Human rubric decisions supplement an immutable Whole FINAL.
CREATE TABLE student_development_work_reviews (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  attempt_id text NOT NULL REFERENCES composite_assessment_attempts(id) ON DELETE RESTRICT,
  attempt_epoch integer NOT NULL CHECK (attempt_epoch > 0),
  slot_key text NOT NULL,
  item_id text NOT NULL,
  raw_hash text NOT NULL CHECK (raw_hash ~ '^[a-f0-9]{64}$'),
  artifact_digest text NOT NULL CHECK (artifact_digest ~ '^[a-f0-9]{64}$'),
  rubric_version text NOT NULL,
  artifact_cipher text NOT NULL,
  first_rater_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  second_rater_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  adjudicator_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_by_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT student_dev_review_distinct_raters CHECK (
    first_rater_id <> second_rater_id AND first_rater_id <> adjudicator_id AND second_rater_id <> adjudicator_id
    AND assigned_by_id NOT IN (first_rater_id, second_rater_id, adjudicator_id)
  ),
  CONSTRAINT student_dev_review_exact_artifact UNIQUE (attempt_id, attempt_epoch, slot_key, item_id, artifact_digest)
);
CREATE INDEX student_dev_review_first_actor_idx ON student_development_work_reviews(first_rater_id, created_at);
CREATE INDEX student_dev_review_second_actor_idx ON student_development_work_reviews(second_rater_id, created_at);
CREATE INDEX student_dev_review_third_actor_idx ON student_development_work_reviews(adjudicator_id, created_at);

CREATE TABLE student_development_work_ratings (
  review_id text NOT NULL REFERENCES student_development_work_reviews(id) ON DELETE RESTRICT,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 3),
  actor_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  rating_digest text NOT NULL CHECK (rating_digest ~ '^[a-f0-9]{64}$'),
  rating_cipher text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (review_id, position),
  CONSTRAINT student_dev_review_unique_rating_actor UNIQUE (review_id, actor_id)
);
