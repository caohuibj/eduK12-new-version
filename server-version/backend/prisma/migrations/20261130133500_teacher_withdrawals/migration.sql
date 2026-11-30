-- CreateTable
CREATE TABLE "teacher_withdrawal_keys" (
    "project_id" TEXT NOT NULL,
    "key_cipher" TEXT NOT NULL,

    CONSTRAINT "teacher_withdrawal_keys_pkey" PRIMARY KEY ("project_id")
);

-- CreateTable
CREATE TABLE "teacher_withdrawal_receipts" (
    "id" UUID NOT NULL,
    "study_id" UUID NOT NULL,
    "enrollment_digest" TEXT NOT NULL,
    "subject_digest" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "project_id" TEXT NOT NULL,

    CONSTRAINT "teacher_withdrawal_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "teacher_withdrawal_receipts_enrollment_digest_scope_key" ON "teacher_withdrawal_receipts"("enrollment_digest", "scope");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_withdrawal_receipts_study_id_subject_digest_scope_key" ON "teacher_withdrawal_receipts"("study_id", "subject_digest", "scope");

-- AddForeignKey
ALTER TABLE "teacher_withdrawal_keys" ADD CONSTRAINT "teacher_withdrawal_keys_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "survey_projects"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "teacher_withdrawal_receipts" ADD CONSTRAINT "teacher_withdrawal_receipts_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "teacher_withdrawal_keys"("project_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "teacher_withdrawal_receipts" ADD CONSTRAINT "teacher_withdrawal_receipts_study_id_project_id_fkey" FOREIGN KEY ("study_id", "project_id") REFERENCES "teacher_studies"("id", "project_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE teacher_withdrawal_receipts ADD CONSTRAINT teacher_withdrawal_receipt_valid CHECK (
  scope IN ('STOP_FUTURE','DELETE_IDENTIFIABLE') AND revision >= 2 AND
  enrollment_digest ~ '^[a-f0-9]{64}$' AND subject_digest ~ '^[a-f0-9]{64}$'
);
