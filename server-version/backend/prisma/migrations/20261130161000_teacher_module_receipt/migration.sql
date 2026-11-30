BEGIN;
CREATE TABLE teacher_module_receipts (
  id uuid PRIMARY KEY,
  teacher_attempt_id uuid NOT NULL REFERENCES teacher_attempts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  module_id text NOT NULL,
  native_attempt_id text NOT NULL REFERENCES situational_attempts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  native_submission_id uuid NOT NULL,
  native_payload_hash text NOT NULL CHECK (native_payload_hash ~ '^[0-9a-f]{64}$'),
  definition_hash text NOT NULL,
  compiled_runtime_hash text NOT NULL,
  scoring_version text NOT NULL,
  accepted_at timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(teacher_attempt_id,module_id),
  UNIQUE(native_attempt_id,native_submission_id)
);
CREATE FUNCTION guard_teacher_module_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    RAISE EXCEPTION 'Teacher module receipt is immutable' USING ERRCODE='23514';
  END IF;
  PERFORM c.id FROM situational_attempts c
    JOIN teacher_attempts a ON a.id=c.teacher_attempt_id AND a.attempt_epoch=c.attempt_epoch
    JOIN situational_raw_submissions r ON r.attempt_id=c.id AND r.attempt_epoch=c.attempt_epoch
    WHERE c.id=NEW.native_attempt_id AND c.teacher_attempt_id=NEW.teacher_attempt_id AND c.teacher_module_id=NEW.module_id
      AND c.status='COMPLETED' AND c.submission_id=NEW.native_submission_id::text AND c.submitted_at IS NOT NULL
      AND c.submission_payload_hash=NEW.native_payload_hash AND r.payload_hash=NEW.native_payload_hash
      AND c.canonical_result_encrypted IS NOT NULL AND length(r.payload_encrypted)>0
      AND c.definition_hash=NEW.definition_hash AND c.compiled_runtime_hash=NEW.compiled_runtime_hash AND c.scoring_version=NEW.scoring_version
    FOR SHARE OF a,c,r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Teacher receipt requires matching completed native facts' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER teacher_module_receipt_guard BEFORE INSERT OR UPDATE ON teacher_module_receipts
FOR EACH ROW EXECUTE FUNCTION guard_teacher_module_receipt();
COMMIT;
