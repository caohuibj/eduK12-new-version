ALTER TABLE "bundle_analyses"
  ADD COLUMN "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "lease_token" TEXT,
  ADD COLUMN "lease_until" TIMESTAMP(3);

CREATE INDEX "bundle_analyses_purpose_status_next_attempt_at_idx"
  ON "bundle_analyses" ("purpose", "status", "next_attempt_at");
