CREATE TABLE "math_support_self_runs" (
  "id" TEXT PRIMARY KEY,
  "realm" TEXT NOT NULL CHECK ("realm" IN ('TEACHER', 'TRAINING')),
  "respondent_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "course_id" TEXT REFERENCES "courses"("id") ON DELETE RESTRICT,
  "band" TEXT NOT NULL CHECK ("band" IN ('K', 'P1', 'P2', 'P3', 'J', 'H')),
  "grant_id" TEXT NOT NULL,
  "command_key" TEXT NOT NULL,
  "grant_hash" TEXT NOT NULL CHECK ("grant_hash" ~ '^[a-f0-9]{64}$'),
  "snapshot" JSONB NOT NULL,
  "snapshot_hash" TEXT NOT NULL CHECK ("snapshot_hash" ~ '^[a-f0-9]{64}$'),
  "composite_id" TEXT NOT NULL UNIQUE REFERENCES "composite_assessments"("id") ON DELETE RESTRICT,
  "publication_hash" TEXT NOT NULL CHECK ("publication_hash" ~ '^[a-f0-9]{64}$'),
  "attempt_id" TEXT NOT NULL UNIQUE REFERENCES "composite_assessment_attempts"("id") ON DELETE RESTRICT,
  "source_final_epoch" INTEGER,
  "source_hash" TEXT,
  "status" TEXT NOT NULL DEFAULT 'STARTED' CHECK ("status" IN ('STARTED', 'FINAL')),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "math_support_self_runs_scope_key" UNIQUE ("realm", "respondent_id", "grant_id"),
  CONSTRAINT "math_support_self_runs_command_key" UNIQUE ("realm", "respondent_id", "command_key"),
  CONSTRAINT "math_support_self_runs_course_scope" CHECK (("realm" = 'TRAINING') = ("course_id" IS NOT NULL)),
  CONSTRAINT "math_support_self_runs_final_scope" CHECK (
    ("status" = 'STARTED' AND "source_final_epoch" IS NULL AND "source_hash" IS NULL)
    OR ("status" = 'FINAL' AND "source_final_epoch" IS NOT NULL AND "source_final_epoch" > 0 AND "source_hash" IS NOT NULL AND "source_hash" ~ '^[a-f0-9]{64}$')
  )
);
CREATE INDEX "math_support_self_runs_respondent_idx" ON "math_support_self_runs"("respondent_id", "status");
