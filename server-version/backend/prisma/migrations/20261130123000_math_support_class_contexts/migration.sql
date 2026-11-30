CREATE TABLE "math_support_class_contexts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "school_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "period_id" TEXT NOT NULL,
    "band" TEXT NOT NULL CHECK ("band" IN ('K', 'P1', 'P2', 'P3', 'J', 'H')),
    "teacher_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "retention_policy_id" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL CHECK (jsonb_typeof("snapshot") = 'object'),
    "snapshot_hash" TEXT NOT NULL CHECK ("snapshot_hash" ~ '^[0-9a-f]{64}$'),
    "composite_id" TEXT NOT NULL REFERENCES "composite_assessments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "publication_hash" TEXT NOT NULL CHECK ("publication_hash" ~ '^[0-9a-f]{64}$'),
    "attempt_id" TEXT UNIQUE REFERENCES "composite_assessment_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "source_final_epoch" INTEGER,
    "source_hash" TEXT,
    "coverage" JSONB NOT NULL CHECK (jsonb_typeof("coverage") = 'array'),
    "status" TEXT NOT NULL DEFAULT 'INVITED' CHECK ("status" IN ('INVITED', 'STARTED', 'FINAL', 'DECLINED', 'REVOKED', 'EXPIRED')),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "math_support_class_contexts_teacher_scope_key" UNIQUE ("school_id", "class_id", "period_id", "band", "teacher_id"),
    CONSTRAINT "math_support_class_contexts_episode_scope_key" UNIQUE ("school_id", "class_id", "period_id", "band", "id"),
    CONSTRAINT "math_support_class_contexts_class_fkey" FOREIGN KEY ("school_id", "class_id")
        REFERENCES "organization_units"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "math_support_class_contexts_school_id_period_id_fkey" FOREIGN KEY ("school_id", "period_id")
        REFERENCES "math_support_periods"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "math_support_class_contexts_school_id_retention_policy_id_fkey" FOREIGN KEY ("school_id", "retention_policy_id")
        REFERENCES "math_support_retention_policies"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "math_support_class_contexts_final_fkey" FOREIGN KEY ("attempt_id", "source_final_epoch")
        REFERENCES "composite_attempt_finals"("attempt_id", "attempt_epoch") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "math_support_class_contexts_final_state_check" CHECK (
        ("status" = 'FINAL' AND "attempt_id" IS NOT NULL AND "source_final_epoch" > 0
          AND "source_final_epoch" IS NOT NULL AND "source_hash" IS NOT NULL AND "source_hash" ~ '^[0-9a-f]{64}$')
        OR ("status" <> 'FINAL' AND "source_final_epoch" IS NULL AND "source_hash" IS NULL)),
    CONSTRAINT "math_support_class_contexts_start_state_check"
        CHECK (("status" NOT IN ('STARTED', 'FINAL') OR "attempt_id" IS NOT NULL) AND ("status" <> 'INVITED' OR "attempt_id" IS NULL))
);
CREATE INDEX "math_support_class_contexts_teacher_status_idx" ON "math_support_class_contexts"("teacher_id", "status");

ALTER TABLE "math_support_episodes" ADD COLUMN "class_context_id" TEXT;
ALTER TABLE "math_support_episodes" ADD CONSTRAINT "math_support_episodes_class_context_fkey"
    FOREIGN KEY ("school_id", "class_id", "period_id", "band", "class_context_id")
    REFERENCES "math_support_class_contexts"("school_id", "class_id", "period_id", "band", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "math_support_episodes_class_context_idx" ON "math_support_episodes"("class_context_id");
