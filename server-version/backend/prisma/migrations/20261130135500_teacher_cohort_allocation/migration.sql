-- AlterTable
ALTER TABLE "teacher_project_scopes" ADD COLUMN     "cohort_plan" JSONB;

-- AlterTable
ALTER TABLE "teacher_studies" ADD COLUMN     "allocation_key_cipher" TEXT;

-- AlterTable
ALTER TABLE "teacher_participant_eligibility" ADD COLUMN     "cohort_code" TEXT;

-- CreateTable
CREATE TABLE "teacher_allocation_cohorts" (
    "study_id" UUID NOT NULL,
    "cohort_code" TEXT NOT NULL,
    "group_counts" INTEGER[] DEFAULT ARRAY[0, 0, 0, 0]::INTEGER[],

    CONSTRAINT "teacher_allocation_cohorts_pkey" PRIMARY KEY ("study_id","cohort_code")
);

-- CreateTable
CREATE TABLE "teacher_form_assignments" (
    "enrollment_id" UUID NOT NULL,
    "study_id" UUID NOT NULL,
    "cohort_code" TEXT NOT NULL,
    "allocation_version" TEXT NOT NULL,
    "group_index" INTEGER NOT NULL,
    "forms_by_wave" JSONB NOT NULL,
    "learning_condition" JSONB NOT NULL,
    "seed_digest" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_form_assignments_pkey" PRIMARY KEY ("enrollment_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "teacher_form_assignments_enrollment_id_study_id_key" ON "teacher_form_assignments"("enrollment_id", "study_id");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_enrollments_id_study_id_key" ON "teacher_enrollments"("id", "study_id");

-- AddForeignKey
ALTER TABLE "teacher_allocation_cohorts" ADD CONSTRAINT "teacher_allocation_cohorts_study_id_fkey" FOREIGN KEY ("study_id") REFERENCES "teacher_studies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "teacher_form_assignments" ADD CONSTRAINT "teacher_form_assignments_enrollment_id_study_id_fkey" FOREIGN KEY ("enrollment_id", "study_id") REFERENCES "teacher_enrollments"("id", "study_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "teacher_form_assignments" ADD CONSTRAINT "teacher_form_assignments_study_id_cohort_code_fkey" FOREIGN KEY ("study_id", "cohort_code") REFERENCES "teacher_allocation_cohorts"("study_id", "cohort_code") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE teacher_allocation_cohorts ALTER COLUMN group_counts SET NOT NULL;
ALTER TABLE teacher_allocation_cohorts ADD CHECK (
  length(btrim(cohort_code)) BETWEEN 1 AND 80 AND array_ndims(group_counts)=1
  AND array_lower(group_counts,1)=1 AND cardinality(group_counts)=4
  AND array_position(group_counts,NULL) IS NULL AND 0<=ALL(group_counts)
);
ALTER TABLE teacher_form_assignments ADD CHECK (
  group_index BETWEEN 0 AND 3 AND seed_digest ~ '^[0-9a-f]{64}$' AND btrim(allocation_version)<>''
  AND jsonb_typeof(forms_by_wave)='object' AND forms_by_wave ?& ARRAY['T0','T1','T2','T3']
  AND jsonb_typeof(learning_condition)='object' AND learning_condition ?& ARRAY['order','SELF','ASSIGNED']
);
CREATE FUNCTION prevent_teacher_assignment_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Frozen teacher form assignment cannot be updated';
END;
$$;
CREATE TRIGGER teacher_assignment_immutable BEFORE UPDATE ON teacher_form_assignments
FOR EACH ROW EXECUTE FUNCTION prevent_teacher_assignment_update();
