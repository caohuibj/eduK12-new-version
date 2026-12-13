BEGIN;

-- Preserve the encrypted source of participant process evidence, including observation display modes and frames.
CREATE FUNCTION guard_sealed_teacher_native_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.status,NEW.started_at,NEW.completed_at,NEW.submitted_at,NEW.submission_id,NEW.submission_payload_hash,
      NEW.teacher_draft_revision,NEW.teacher_draft_cipher,NEW.result_encrypted,NEW.canonical_result_encrypted)
    IS DISTINCT FROM
     (OLD.status,OLD.started_at,OLD.completed_at,OLD.submitted_at,OLD.submission_id,OLD.submission_payload_hash,
      OLD.teacher_draft_revision,OLD.teacher_draft_cipher,OLD.result_encrypted,OLD.canonical_result_encrypted) THEN
    RAISE EXCEPTION 'Sealed teacher native evidence is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER sealed_teacher_native_evidence BEFORE UPDATE ON situational_attempts
FOR EACH ROW WHEN (OLD.teacher_attempt_id IS NOT NULL AND OLD.status='COMPLETED')
EXECUTE FUNCTION guard_sealed_teacher_native_evidence();

COMMIT;
