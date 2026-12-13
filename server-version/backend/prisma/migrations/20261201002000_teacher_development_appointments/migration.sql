BEGIN;

ALTER TABLE teacher_attempts
  ADD COLUMN session_key text NOT NULL DEFAULT 'CORE',
  ADD COLUMN core_attempt_id uuid REFERENCES teacher_attempts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  ADD COLUMN t1_native_id text REFERENCES situational_attempts(id) ON DELETE CASCADE ON UPDATE RESTRICT;

CREATE UNIQUE INDEX teacher_attempt_session_identity ON teacher_attempts(enrollment_id,wave,attempt_epoch,session_key);
DROP INDEX teacher_attempts_enrollment_id_wave_attempt_epoch_key;
CREATE INDEX teacher_attempt_core_ref ON teacher_attempts(core_attempt_id);
CREATE INDEX teacher_attempt_t1_native_ref ON teacher_attempts(t1_native_id);

ALTER TABLE teacher_attempts DROP CONSTRAINT teacher_attempts_check;
ALTER TABLE teacher_attempts ADD CONSTRAINT teacher_attempts_check CHECK (
  revision>0 AND attempt_epoch>0 AND state IN ('CREATED','IN_PROGRESS','PAUSED','SUBMITTED','SCORING_PENDING','REPORT_READY','INVALIDATED')
  AND cardinality(module_order)>0 AND array_position(module_order,NULL) IS NULL AND jsonb_typeof(window_snapshot)='object'
  AND (snapshot_hash IS NULL OR snapshot_hash ~ '^[0-9a-f]{64}$')
  AND ((session_key='CORE' AND core_attempt_id IS NULL AND t1_native_id IS NULL AND (
        (wave='SINGLE' AND form_id IS NULL AND form_sequence_row IS NULL AND order_condition IS NOT NULL
         AND order_condition IN ('A-ORDER1','A-ORDER2','B-ORDER1','B-ORDER2')) OR
        (wave IN ('T0','T1','T2','T3') AND form_id IS NOT NULL AND form_id IN ('A','B','C','D')
         AND form_sequence_row IS NOT NULL AND form_sequence_row BETWEEN 0 AND 3 AND order_condition IS NULL)))
    OR (session_key IN ('C-L01','C-L02') AND wave IN ('T1','T2') AND core_attempt_id IS NOT NULL
        AND (wave='T2')=(t1_native_id IS NOT NULL) AND module_order=ARRAY[session_key]
        AND form_id IS NULL AND form_sequence_row IS NULL AND order_condition IS NULL))
);

CREATE FUNCTION check_teacher_lesson_appointment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF (NEW.session_key,NEW.core_attempt_id,NEW.t1_native_id) IS DISTINCT FROM
       (OLD.session_key,OLD.core_attempt_id,OLD.t1_native_id) THEN
      RAISE EXCEPTION 'Teacher appointment identity is immutable';
    END IF;
  ELSIF NEW.session_key<>'CORE' THEN
    IF (NEW.window_snapshot #>> '{development,attemptId}',NEW.window_snapshot #>> '{development,enrollmentId}',
        NEW.window_snapshot #>> '{development,caseId}',NEW.window_snapshot #>> '{development,wave}',
        NEW.window_snapshot #>> '{development,attemptEpoch}')
      IS DISTINCT FROM (NEW.id::text,NEW.enrollment_id::text,NEW.session_key,NEW.wave,NEW.attempt_epoch::text) THEN
      RAISE EXCEPTION 'Teacher appointment does not match its frozen identity';
    END IF;
    PERFORM m.id FROM teacher_manifests m JOIN teacher_form_assignments a ON a.study_id=m.study_id,
      LATERAL jsonb_array_elements(m.payload->'moduleBindings') b
      WHERE m.id=NEW.manifest_id AND a.enrollment_id=NEW.enrollment_id AND m.payload->>'scenario'='C'
        AND b->>'moduleId'=NEW.session_key AND b->>'instrumentKey'=NEW.session_key AND b->>'kind'='PARTICIPANT_RUNTIME'
        AND b->>'definitionHash' ~ '^[0-9a-f]{64}$' AND b->>'compiledRuntimeHash' ~ '^[0-9a-f]{64}$'
        AND NEW.window_snapshot #>> '{development,condition}' IN ('SELF','ASSIGNED')
        AND a.learning_condition->>(NEW.window_snapshot #>> '{development,condition}')=NEW.session_key;
    IF NOT FOUND THEN RAISE EXCEPTION 'Teacher lesson requires its published case and original condition'; END IF;
    PERFORM c.id FROM teacher_attempts c
      WHERE c.id=NEW.core_attempt_id AND c.session_key='CORE' AND c.enrollment_id=NEW.enrollment_id
        AND c.study_id=NEW.study_id AND c.manifest_id=NEW.manifest_id AND c.attempt_epoch=NEW.attempt_epoch AND c.wave=NEW.wave
        AND c.state<>'INVALIDATED' AND (NEW.wave='T2' OR c.submitted_at IS NOT NULL) FOR SHARE OF c;
    IF NOT FOUND THEN RAISE EXCEPTION 'Teacher lesson requires its own eligible core visit'; END IF;
    IF NEW.wave='T2' THEN
      PERFORM s.id FROM situational_attempts s JOIN teacher_attempts p ON p.id=s.teacher_attempt_id
        WHERE s.id=NEW.t1_native_id AND p.session_key=NEW.session_key AND p.wave='T1' AND p.enrollment_id=NEW.enrollment_id
          AND p.study_id=NEW.study_id AND p.manifest_id=NEW.manifest_id AND p.state<>'INVALIDATED'
          AND NEW.window_snapshot #>> '{development,t1Start,attemptId}'=p.id::text
          AND NEW.window_snapshot #>> '{development,t1Start,contentHash}'=p.window_snapshot #>> '{development,contentHash}'
          AND s.teacher_module_id=NEW.session_key AND p.attempt_epoch=NEW.attempt_epoch AND s.attempt_epoch=p.attempt_epoch
          AND s.status IN ('IN_PROGRESS','COMPLETED') FOR SHARE OF p,s;
      IF NOT FOUND THEN RAISE EXCEPTION 'Teacher delayed lesson requires its own T1 native start'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER teacher_lesson_appointment_binding BEFORE INSERT OR UPDATE OF session_key,core_attempt_id,t1_native_id ON teacher_attempts
FOR EACH ROW EXECUTE FUNCTION check_teacher_lesson_appointment();

COMMIT;
