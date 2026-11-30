CREATE TABLE "math_support_episodes" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "subject_student_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "period_id" TEXT NOT NULL,
    "retention_policy_id" TEXT NOT NULL,
    "responsible_actor_id" TEXT NOT NULL,
    "grade_label" TEXT NOT NULL,
    "band" TEXT NOT NULL,
    "form" TEXT NOT NULL,
    "form_algorithm" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "kit_version" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "snapshot" JSONB,
    "snapshot_hash" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "math_support_episodes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "math_support_episodes_school_id_period_id_fkey"
        FOREIGN KEY ("school_id", "period_id") REFERENCES "math_support_periods"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "math_support_episodes_school_id_retention_policy_id_fkey"
        FOREIGN KEY ("school_id", "retention_policy_id") REFERENCES "math_support_retention_policies"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "math_support_episodes_class_scope_fkey"
        FOREIGN KEY ("school_id", "class_id") REFERENCES "organization_units"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "math_support_episodes_subject_fkey"
        FOREIGN KEY ("subject_student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "math_support_episodes_responsible_actor_fkey"
        FOREIGN KEY ("responsible_actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "math_support_episodes_band_check" CHECK ("band" IN ('K', 'P1', 'P2', 'P3', 'J', 'H')),
    CONSTRAINT "math_support_episodes_form_check" CHECK ("form" IN ('A', 'B')),
    CONSTRAINT "math_support_episodes_purpose_check" CHECK ("purpose" IN ('COMPREHENSIVE', 'TARGETED', 'CLASS_SUPPORT')),
    CONSTRAINT "math_support_episodes_snapshot_check"
        CHECK (("snapshot" IS NULL AND "snapshot_hash" IS NULL)
            OR ("snapshot" IS NOT NULL AND "snapshot_hash" IS NOT NULL AND "snapshot_hash" ~ '^[0-9a-f]{64}$'))
);
CREATE INDEX "math_support_episodes_school_id_class_id_status_idx" ON "math_support_episodes"("school_id", "class_id", "status");
CREATE INDEX "math_support_episodes_subject_student_id_status_idx" ON "math_support_episodes"("subject_student_id", "status");
