-- AlterTable
ALTER TABLE "teacher_project_scopes" ADD COLUMN     "allows_declared_adult" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "teacher_participant_eligibility" (
    "id" UUID NOT NULL,
    "participant_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "evidence_ref" TEXT NOT NULL,
    "synthetic" BOOLEAN NOT NULL DEFAULT false,
    "adult_status" TEXT NOT NULL,
    "teaching_status" TEXT NOT NULL,
    "reads_chinese" BOOLEAN NOT NULL,
    "ordinary_k12" BOOLEAN NOT NULL,
    "currently_teaching" BOOLEAN NOT NULL,
    "taught_in_last_year" BOOLEAN NOT NULL,
    "teaching_months" INTEGER,
    "verified_at" TIMESTAMPTZ(6) NOT NULL,
    "valid_until" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_participant_eligibility_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teacher_enrollments" (
    "id" UUID NOT NULL,
    "study_id" UUID NOT NULL,
    "project_id" TEXT NOT NULL,
    "existing_identity_ref" TEXT NOT NULL,
    "participant_pseudonym" UUID NOT NULL,
    "adult_evidence" TEXT NOT NULL,
    "teaching_status" TEXT NOT NULL,
    "synthetic" BOOLEAN NOT NULL,
    "eligibility_digest" TEXT NOT NULL,
    "consent_at" TIMESTAMPTZ(6) NOT NULL,
    "consent_version" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "withdrawn_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "teacher_participant_eligibility_participant_id_project_id_key" ON "teacher_participant_eligibility"("participant_id", "project_id");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_enrollments_participant_pseudonym_key" ON "teacher_enrollments"("participant_pseudonym");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_enrollments_study_id_existing_identity_ref_key" ON "teacher_enrollments"("study_id", "existing_identity_ref");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_studies_id_project_id_key" ON "teacher_studies"("id", "project_id");

-- AddForeignKey
ALTER TABLE "teacher_participant_eligibility" ADD CONSTRAINT "teacher_participant_eligibility_participant_id_project_id_fkey" FOREIGN KEY ("participant_id", "project_id") REFERENCES "survey_participants"("id", "project_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "teacher_enrollments" ADD CONSTRAINT "teacher_enrollments_study_id_project_id_fkey" FOREIGN KEY ("study_id", "project_id") REFERENCES "teacher_studies"("id", "project_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "teacher_enrollments" ADD CONSTRAINT "teacher_enrollments_existing_identity_ref_project_id_fkey" FOREIGN KEY ("existing_identity_ref", "project_id") REFERENCES "survey_participants"("id", "project_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE teacher_participant_eligibility ADD CONSTRAINT teacher_eligibility_facts_ck CHECK (
  btrim(evidence_ref) <> '' AND adult_status IN ('ADULT','MINOR','UNKNOWN') AND
  teaching_status IN ('PRE_SERVICE','APPLICANT','NEW_TEACHER','IN_SERVICE') AND
  (teaching_months IS NULL OR teaching_months >= 0) AND (synthetic OR valid_until IS NOT NULL) AND (valid_until IS NULL OR valid_until > verified_at)
);
ALTER TABLE teacher_enrollments ADD CONSTRAINT teacher_enrollment_state_ck CHECK (
  revision >= 1 AND adult_evidence IN ('VERIFIED','DECLARED') AND
  teaching_status IN ('PRE_SERVICE','APPLICANT','NEW_TEACHER','IN_SERVICE') AND
  eligibility_digest ~ '^[a-f0-9]{64}$' AND btrim(consent_version) <> ''
);
