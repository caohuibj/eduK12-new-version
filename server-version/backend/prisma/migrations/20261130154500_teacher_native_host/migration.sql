BEGIN;

-- AlterTable
ALTER TABLE "situational_attempts" ADD COLUMN     "teacher_attempt_id" UUID,
ADD COLUMN     "teacher_draft_cipher" TEXT,
ADD COLUMN     "teacher_draft_revision" INTEGER,
ADD COLUMN     "teacher_module_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "situational_attempts_teacher_module_epoch_key" ON "situational_attempts"("teacher_attempt_id", "teacher_module_id", "attempt_epoch");

-- AddForeignKey
ALTER TABLE "situational_attempts" ADD CONSTRAINT "situational_attempts_teacher_attempt_id_fkey" FOREIGN KEY ("teacher_attempt_id") REFERENCES "teacher_attempts"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE situational_attempts ADD CHECK (
  num_nonnulls(teacher_attempt_id,teacher_module_id,teacher_draft_revision,teacher_draft_cipher)=0 OR (
    num_nonnulls(teacher_attempt_id,teacher_module_id,teacher_draft_revision,teacher_draft_cipher)=4
    AND teacher_draft_revision>0 AND length(teacher_draft_cipher)>0 AND length(teacher_module_id)>0
    AND user_id IS NULL AND composite_attempt_id IS NULL AND composite_item_id IS NULL AND composite_slot_key IS NULL
    AND survey_attempt_id IS NULL AND survey_publication_id IS NULL AND survey_slot_key IS NULL
    AND delivery_mode='FINAL_ONLY' AND runtime_generation='UNIFIED_V1'
  )
);

DROP INDEX situational_attempts_standalone_identity_key;
CREATE UNIQUE INDEX situational_attempts_standalone_identity_key
  ON situational_attempts(instrument_key,instrument_version,participant_key,attempt_no)
  WHERE composite_attempt_id IS NULL AND survey_attempt_id IS NULL AND teacher_attempt_id IS NULL;
DROP INDEX situational_attempts_active_participant_key;
CREATE UNIQUE INDEX situational_attempts_active_participant_key
  ON situational_attempts(instrument_key,instrument_version,participant_key)
  WHERE status='IN_PROGRESS' AND composite_attempt_id IS NULL AND survey_attempt_id IS NULL AND teacher_attempt_id IS NULL;

CREATE FUNCTION guard_teacher_native_host() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF (NEW.teacher_attempt_id,NEW.teacher_module_id) IS DISTINCT FROM (OLD.teacher_attempt_id,OLD.teacher_module_id) OR
       (OLD.teacher_attempt_id IS NOT NULL AND (NEW.id,NEW.attempt_epoch,NEW.participant_key,NEW.instrument_key,NEW.instrument_version,
        NEW.definition_hash,NEW.compiled_runtime_hash,NEW.scorer_key,NEW.scoring_version,NEW.runtime_snapshot_encrypted,NEW.frozen_at)
        IS DISTINCT FROM (OLD.id,OLD.attempt_epoch,OLD.participant_key,OLD.instrument_key,OLD.instrument_version,
        OLD.definition_hash,OLD.compiled_runtime_hash,OLD.scorer_key,OLD.scoring_version,OLD.runtime_snapshot_encrypted,OLD.frozen_at)) THEN
      RAISE EXCEPTION 'Teacher native attempt identity is immutable' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.teacher_attempt_id IS NOT NULL THEN
    PERFORM a.id FROM teacher_attempts a JOIN teacher_manifests m ON m.id=a.manifest_id AND m.study_id=a.study_id
      WHERE a.id=NEW.teacher_attempt_id AND a.attempt_epoch=NEW.attempt_epoch AND NEW.teacher_module_id=ANY(a.module_order)
      AND EXISTS(SELECT 1 FROM jsonb_array_elements(m.payload->'moduleBindings') b
        WHERE b->>'kind'='PARTICIPANT_RUNTIME' AND b->>'moduleId'=NEW.teacher_module_id
        AND b->>'instrumentKey'=NEW.instrument_key AND b->>'instrumentVersion'=NEW.instrument_version
        AND b->>'definitionHash'=NEW.definition_hash AND b->>'compiledRuntimeHash'=NEW.compiled_runtime_hash)
      FOR KEY SHARE OF a;
    IF NOT FOUND THEN RAISE EXCEPTION 'Unbound teacher native module' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER teacher_native_host_guard BEFORE INSERT OR UPDATE ON situational_attempts
FOR EACH ROW EXECUTE FUNCTION guard_teacher_native_host();
COMMIT;
