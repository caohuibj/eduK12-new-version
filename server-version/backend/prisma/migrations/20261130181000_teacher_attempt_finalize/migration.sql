BEGIN;
CREATE TABLE teacher_report_jobs (
  id uuid PRIMARY KEY,
  teacher_attempt_id uuid NOT NULL UNIQUE REFERENCES teacher_attempts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  submitted_revision integer NOT NULL CHECK (submitted_revision > 1),
  finalize_request_hash text NOT NULL CHECK (finalize_request_hash ~ '^[0-9a-f]{64}$'),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  snapshot_hash text NOT NULL CHECK (snapshot_hash ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'PENDING',
  created_at timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- The worker may update delivery status. The receipt set and its parent identity stay frozen.
CREATE FUNCTION preserve_teacher_report_input() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    PERFORM a.id FROM teacher_attempts a WHERE a.id=NEW.teacher_attempt_id AND a.state='SUBMITTED'
      AND a.submitted_at IS NOT NULL AND a.snapshot_hash=NEW.snapshot_hash AND a.revision=NEW.submitted_revision FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Teacher report requires a sealed parent' USING ERRCODE='23514'; END IF;
  ELSIF (NEW.id,NEW.teacher_attempt_id,NEW.submitted_revision,NEW.finalize_request_hash,NEW.snapshot,NEW.snapshot_hash,NEW.created_at)
    IS DISTINCT FROM (OLD.id,OLD.teacher_attempt_id,OLD.submitted_revision,OLD.finalize_request_hash,OLD.snapshot,OLD.snapshot_hash,OLD.created_at) THEN
    RAISE EXCEPTION 'Teacher report input is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER teacher_report_input_guard BEFORE INSERT OR UPDATE ON teacher_report_jobs
FOR EACH ROW EXECUTE FUNCTION preserve_teacher_report_input();

CREATE FUNCTION preserve_teacher_attempt_seal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.submitted_at IS DISTINCT FROM OLD.submitted_at OR NEW.snapshot_hash IS DISTINCT FROM OLD.snapshot_hash
    OR NEW.state IN ('CREATED','IN_PROGRESS','PAUSED') THEN
    RAISE EXCEPTION 'Submitted teacher visit cannot be reopened' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER teacher_attempt_seal_guard BEFORE UPDATE ON teacher_attempts
FOR EACH ROW WHEN (OLD.submitted_at IS NOT NULL) EXECUTE FUNCTION preserve_teacher_attempt_seal();
-- Serialize late native writes with the parent seal, including started but unfinished modules.
CREATE FUNCTION require_open_teacher_parent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM id FROM teacher_attempts WHERE id=NEW.teacher_attempt_id AND submitted_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Teacher visit is sealed' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER teacher_child_open_parent BEFORE INSERT OR UPDATE ON situational_attempts
FOR EACH ROW WHEN (NEW.teacher_attempt_id IS NOT NULL) EXECUTE FUNCTION require_open_teacher_parent();
CREATE TRIGGER teacher_receipt_open_parent BEFORE INSERT ON teacher_module_receipts
FOR EACH ROW EXECUTE FUNCTION require_open_teacher_parent();
COMMIT;
