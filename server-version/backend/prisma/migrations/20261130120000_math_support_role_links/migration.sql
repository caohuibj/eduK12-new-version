CREATE TABLE "math_support_role_links" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "episode_id" TEXT NOT NULL REFERENCES "math_support_episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "role" TEXT NOT NULL CHECK ("role" IN ('STUDENT', 'PARENT', 'TEACHER_OBSERVER')),
    "respondent_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "relationship_id" TEXT REFERENCES "parent_student_relationships"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "composite_id" TEXT NOT NULL REFERENCES "composite_assessments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "publication_hash" TEXT NOT NULL CHECK ("publication_hash" ~ '^[0-9a-f]{64}$'),
    "attempt_id" TEXT UNIQUE REFERENCES "composite_assessment_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "source_final_epoch" INTEGER,
    "source_hash" TEXT,
    "coverage" JSONB NOT NULL CHECK (jsonb_typeof("coverage") = 'array'),
    "status" TEXT NOT NULL DEFAULT 'INVITED' CHECK ("status" IN ('INVITED', 'STARTED', 'FINAL', 'DECLINED', 'REVOKED', 'EXPIRED')),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "math_support_role_links_scope_key" UNIQUE ("episode_id", "role", "respondent_id"),
    CONSTRAINT "math_support_role_links_parent_scope_check" CHECK (("role" = 'PARENT') = ("relationship_id" IS NOT NULL)),
    CONSTRAINT "math_support_role_links_final_fkey" FOREIGN KEY ("attempt_id", "source_final_epoch")
        REFERENCES "composite_attempt_finals"("attempt_id", "attempt_epoch") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "math_support_role_links_final_state_check" CHECK (
      ("status" = 'FINAL' AND "attempt_id" IS NOT NULL AND "source_final_epoch" IS NOT NULL AND "source_hash" IS NOT NULL
        AND "source_final_epoch" > 0 AND "source_hash" ~ '^[0-9a-f]{64}$')
      OR ("status" <> 'FINAL' AND "source_final_epoch" IS NULL AND "source_hash" IS NULL)),
    CONSTRAINT "math_support_role_links_start_state_check"
      CHECK (("status" NOT IN ('STARTED', 'FINAL') OR "attempt_id" IS NOT NULL) AND ("status" <> 'INVITED' OR "attempt_id" IS NULL))
);
CREATE UNIQUE INDEX "math_support_role_links_one_student_idx" ON "math_support_role_links"("episode_id") WHERE "role" = 'STUDENT';
CREATE INDEX "math_support_role_links_respondent_status_idx" ON "math_support_role_links"("respondent_id", "status");
