ALTER TABLE "math_support_episodes"
  ADD COLUMN "previous_attempt_id" TEXT,
  ADD COLUMN "retest_use" TEXT,
  ADD CONSTRAINT "math_support_retest_use_check"
    CHECK (("retest_use" IS NULL OR "retest_use" IN ('MEASUREMENT', 'PRACTICE'))
      AND ("previous_attempt_id" IS NULL OR "retest_use" IS NOT NULL)),
  ADD CONSTRAINT "math_support_episodes_previous_attempt_id_fkey"
    FOREIGN KEY ("previous_attempt_id") REFERENCES "composite_assessment_attempts"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "math_support_episodes_previous_attempt_id_idx"
  ON "math_support_episodes"("previous_attempt_id");
