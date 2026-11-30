CREATE TABLE "math_support_case_report_revisions" (
  "id" TEXT PRIMARY KEY,
  "recipient_assignment_id" TEXT NOT NULL REFERENCES "math_support_role_links"("id") ON DELETE CASCADE,
  "audience" TEXT NOT NULL CHECK ("audience" IN ('PARENT', 'TEACHER_CASE')),
  "revision" INTEGER NOT NULL CHECK ("revision" >= 2),
  "source_set_hash" TEXT NOT NULL CHECK ("source_set_hash" ~ '^[a-f0-9]{64}$'),
  "body_hash" TEXT NOT NULL CHECK ("body_hash" ~ '^[a-f0-9]{64}$'),
  "source_bindings" JSONB NOT NULL CHECK (jsonb_typeof("source_bindings") = 'array'),
  "report_cipher" TEXT NOT NULL,
  "generated_at" TIMESTAMPTZ(6) NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL CHECK ("expires_at" > "generated_at"),
  CONSTRAINT "math_support_case_report_revision_key" UNIQUE ("recipient_assignment_id", "revision")
);
CREATE INDEX "math_support_case_report_expiry_idx" ON "math_support_case_report_revisions"("expires_at");
