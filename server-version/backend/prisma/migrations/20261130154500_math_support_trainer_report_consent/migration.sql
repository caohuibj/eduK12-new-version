CREATE TABLE "math_support_trainer_decisions" (
  "id" TEXT PRIMARY KEY,
  "run_id" TEXT NOT NULL REFERENCES "math_support_self_runs"("id") ON DELETE CASCADE,
  "trainer_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "command_key" TEXT NOT NULL,
  "disclosure_hash" TEXT NOT NULL CHECK ("disclosure_hash" ~ '^[a-f0-9]{64}$'),
  "allowed" BOOLEAN NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "math_support_trainer_decisions_revision_key" UNIQUE ("run_id", "revision"),
  CONSTRAINT "math_support_trainer_decisions_command_key" UNIQUE ("run_id", "command_key")
);
CREATE INDEX "math_support_trainer_decisions_scope_idx" ON "math_support_trainer_decisions"("trainer_id", "run_id");
