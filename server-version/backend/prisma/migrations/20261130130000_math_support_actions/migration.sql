CREATE TABLE "math_support_actions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "episode_id" TEXT NOT NULL REFERENCES "math_support_episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "action_key" TEXT NOT NULL CHECK ("action_key" ~ '^math_[a-z0-9_]+$'),
    "action_version" TEXT NOT NULL,
    "source_evidence_refs" JSONB NOT NULL CHECK (jsonb_typeof("source_evidence_refs") = 'array'),
    "proposer_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "owner_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "owner_role" TEXT NOT NULL CHECK ("owner_role" IN ('STUDENT', 'PARENT', 'TEACHER')),
    "reviewer_id" TEXT REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "accepted_by" TEXT REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PROPOSED' CHECK ("status" IN ('PROPOSED', 'ACCEPTED', 'IN_PROGRESS', 'REVIEWED', 'DECLINED', 'CANCELLED')),
    "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision" > 0),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "math_support_actions_acceptance_check" CHECK (
        ("accepted_by" IS NULL OR "accepted_by" = "owner_id")
        AND ("status" NOT IN ('ACCEPTED', 'IN_PROGRESS', 'REVIEWED') OR "accepted_by" IS NOT NULL)
        AND ("status" <> 'PROPOSED' OR "accepted_by" IS NULL)),
    CONSTRAINT "math_support_actions_reviewer_check" CHECK ("reviewer_id" IS NULL OR "reviewer_id" <> "owner_id")
);
CREATE INDEX "math_support_actions_episode_status_idx" ON "math_support_actions"("episode_id", "status");

CREATE TABLE "math_support_followups" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "action_id" TEXT NOT NULL REFERENCES "math_support_actions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "action_revision" INTEGER NOT NULL CHECK ("action_revision" > 0),
    "author_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "done_count" INTEGER NOT NULL CHECK ("done_count" BETWEEN 0 AND 100),
    "notes_cipher" TEXT NOT NULL,
    "next_choice" TEXT NOT NULL CHECK ("next_choice" IN ('continue', 'change', 'stop')),
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotency_key" TEXT NOT NULL,
    CONSTRAINT "math_support_followups_command_key" UNIQUE ("action_id", "author_id", "idempotency_key")
);
CREATE INDEX "math_support_followups_action_time_idx" ON "math_support_followups"("action_id", "recorded_at");
