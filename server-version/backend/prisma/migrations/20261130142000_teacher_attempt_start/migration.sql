-- AlterTable
ALTER TABLE "teacher_enrollments" ADD COLUMN     "first_exposure_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "teacher_start_counters" (
    "study_id" UUID NOT NULL,
    "starts" INTEGER NOT NULL,

    CONSTRAINT "teacher_start_counters_pkey" PRIMARY KEY ("study_id")
);

-- CreateTable
CREATE TABLE "teacher_early_wave_approvals" (
    "enrollment_id" UUID NOT NULL,
    "wave" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "approved_at" TIMESTAMPTZ(6) NOT NULL,
    "valid_until" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "teacher_early_wave_approvals_pkey" PRIMARY KEY ("enrollment_id","wave")
);

-- CreateTable
CREATE TABLE "teacher_attempts" (
    "id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "study_id" UUID NOT NULL,
    "manifest_id" UUID NOT NULL,
    "wave" TEXT NOT NULL,
    "form_id" TEXT,
    "form_sequence_row" INTEGER,
    "order_condition" TEXT,
    "attempt_epoch" INTEGER NOT NULL DEFAULT 1,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "state" TEXT NOT NULL DEFAULT 'CREATED',
    "report_state" TEXT NOT NULL DEFAULT 'NOT_READY',
    "module_order" TEXT[],
    "window_snapshot" JSONB NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "submitted_at" TIMESTAMPTZ(3),
    "snapshot_hash" TEXT,

    CONSTRAINT "teacher_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "teacher_attempts_enrollment_id_wave_attempt_epoch_key" ON "teacher_attempts"("enrollment_id", "wave", "attempt_epoch");

-- AddForeignKey
ALTER TABLE "teacher_start_counters" ADD CONSTRAINT "teacher_start_counters_study_id_fkey" FOREIGN KEY ("study_id") REFERENCES "teacher_studies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "teacher_early_wave_approvals" ADD CONSTRAINT "teacher_early_wave_approvals_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "teacher_enrollments"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "teacher_attempts" ADD CONSTRAINT "teacher_attempts_enrollment_id_study_id_fkey" FOREIGN KEY ("enrollment_id", "study_id") REFERENCES "teacher_enrollments"("id", "study_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "teacher_attempts" ADD CONSTRAINT "teacher_attempts_study_id_manifest_id_fkey" FOREIGN KEY ("study_id", "manifest_id") REFERENCES "teacher_manifests"("study_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE teacher_start_counters ADD CHECK (starts>0);
ALTER TABLE teacher_early_wave_approvals ADD CHECK (
  wave IN ('T0','T1','T2','T3') AND length(btrim(reason)) BETWEEN 1 AND 2000 AND approved_at<valid_until
);
ALTER TABLE teacher_attempts ALTER COLUMN module_order SET NOT NULL;
ALTER TABLE teacher_attempts ADD CHECK (
  revision>0 AND attempt_epoch>0 AND state IN ('CREATED','IN_PROGRESS','PAUSED','SUBMITTED','SCORING_PENDING','REPORT_READY','INVALIDATED')
  AND cardinality(module_order)>0 AND array_position(module_order,NULL) IS NULL AND jsonb_typeof(window_snapshot)='object'
  AND ((wave='SINGLE' AND form_id IS NULL AND form_sequence_row IS NULL AND order_condition IS NOT NULL
       AND order_condition IN ('A-ORDER1','A-ORDER2','B-ORDER1','B-ORDER2')) OR
       (wave IN ('T0','T1','T2','T3') AND form_id IS NOT NULL AND form_id IN ('A','B','C','D')
       AND form_sequence_row IS NOT NULL AND form_sequence_row BETWEEN 0 AND 3 AND order_condition IS NULL))
  AND (snapshot_hash IS NULL OR snapshot_hash ~ '^[0-9a-f]{64}$')
);
CREATE FUNCTION preserve_teacher_attempt_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id,NEW.enrollment_id,NEW.study_id,NEW.manifest_id,NEW.wave,NEW.form_id,NEW.form_sequence_row,
      NEW.order_condition,NEW.attempt_epoch,NEW.module_order,NEW.window_snapshot,NEW.started_at)
    IS DISTINCT FROM (OLD.id,OLD.enrollment_id,OLD.study_id,OLD.manifest_id,OLD.wave,OLD.form_id,OLD.form_sequence_row,
      OLD.order_condition,OLD.attempt_epoch,OLD.module_order,OLD.window_snapshot,OLD.started_at) THEN
    RAISE EXCEPTION 'Teacher attempt identity and initial assignment are immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER teacher_attempt_identity_immutable BEFORE UPDATE ON teacher_attempts
FOR EACH ROW EXECUTE FUNCTION preserve_teacher_attempt_identity();
