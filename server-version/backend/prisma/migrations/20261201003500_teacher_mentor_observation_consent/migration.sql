BEGIN;

ALTER TABLE teacher_evidence_author_assignments ADD COLUMN mentor_label text;
ALTER TABLE teacher_evidence_author_assignments DROP CONSTRAINT teacher_evidence_author_assignments_check1;
ALTER TABLE teacher_evidence_author_assignments ADD CONSTRAINT teacher_evidence_assignment_kind CHECK (
  (seat='HOST' AND ((source_type='INTERVIEW_LOG' AND item_id ~ '^A-I0[1-6]$') OR (source_type='MICROTEACH_LOG' AND item_id='A-T01')))
  OR (seat IN ('FIRST_OBSERVER','SECOND_OBSERVER') AND source_type='PRACTICE_OBSERVER' AND item_id='C-PRACTICE-OBSERVER')
  OR (seat='COACH' AND source_type='PRACTICE_MENTOR' AND item_id='C-PRACTICE-MENTOR'));
ALTER TABLE teacher_evidence_author_assignments ADD CONSTRAINT teacher_evidence_mentor_label CHECK (
  (seat='COACH' AND mentor_label IS NOT NULL AND length(btrim(mentor_label)) BETWEEN 1 AND 100) OR (seat<>'COACH' AND mentor_label IS NULL));

CREATE FUNCTION teacher_mentor_label_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.mentor_label IS DISTINCT FROM OLD.mentor_label THEN RAISE EXCEPTION 'Consent is bound to the identified mentor'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER teacher_mentor_label_guard BEFORE UPDATE OF mentor_label ON teacher_evidence_author_assignments
  FOR EACH ROW EXECUTE FUNCTION teacher_mentor_label_guard();

CREATE TABLE teacher_mentor_observation_decisions (
  id uuid PRIMARY KEY,
  assignment_id uuid NOT NULL REFERENCES teacher_evidence_author_assignments(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  revision integer NOT NULL CHECK (revision>0),
  allowed boolean NOT NULL,
  decided_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT teacher_mentor_decision_revision UNIQUE (assignment_id,revision)
);
CREATE FUNCTION teacher_mentor_decision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' AND NOT EXISTS (SELECT 1 FROM teacher_evidence_author_assignments WHERE id=OLD.assignment_id) THEN RETURN OLD; END IF;
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Mentor consent decisions are append-only'; END IF;
  IF NOT EXISTS (SELECT 1 FROM teacher_evidence_author_assignments g WHERE g.id=NEW.assignment_id AND g.seat='COACH')
    OR NEW.revision<>1+COALESCE((SELECT MAX(revision) FROM teacher_mentor_observation_decisions WHERE assignment_id=NEW.assignment_id),0)
  THEN RAISE EXCEPTION 'Invalid mentor consent revision'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER teacher_mentor_decision_guard BEFORE INSERT OR UPDATE OR DELETE ON teacher_mentor_observation_decisions
  FOR EACH ROW EXECUTE FUNCTION teacher_mentor_decision_guard();

ALTER TABLE teacher_evidence_artifacts ADD COLUMN mentor_consent_id uuid REFERENCES teacher_mentor_observation_decisions(id)
  ON DELETE NO ACTION ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE OR REPLACE FUNCTION teacher_evidence_artifact_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF EXISTS (SELECT 1 FROM teacher_attempts WHERE id=OLD.teacher_attempt_id) THEN
      RAISE EXCEPTION 'Evidence follows its parent withdrawal';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.state<>'DRAFT' OR NEW.revision<>1 THEN RAISE EXCEPTION 'Evidence must begin in draft'; END IF;
    IF (NEW.source_type='PRACTICE_MENTOR') IS DISTINCT FROM (NEW.mentor_consent_id IS NOT NULL)
    THEN RAISE EXCEPTION 'Mentor evidence requires the participant consent used at creation'; END IF;
    IF NEW.author_assignment_id IS NULL THEN
      PERFORM a.id FROM teacher_attempts a
      JOIN teacher_enrollments e ON e.id=a.enrollment_id
      JOIN teacher_manifests m ON m.id=a.manifest_id AND m.study_id=a.study_id
      WHERE a.id=NEW.teacher_attempt_id AND a.session_key='CORE' AND a.wave IN ('T2','T3')
        AND a.state<>'INVALIDATED' AND e.withdrawn_at IS NULL AND m.payload->>'scenario'='C'
        AND NEW.source_type='PRACTICE_SELF' AND NEW.item_id='C-PRACTICE-SELF'
        AND NEW.author_ref='survey-participant:'||e.existing_identity_ref
        AND 'C-PRACTICE'=ANY(a.module_order) AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(m.payload->'moduleBindings') b
          WHERE b->>'moduleId'='C-PRACTICE' AND b->>'kind'='HUMAN_EVIDENCE' AND (b->'itemIds') ? NEW.item_id
        ) FOR SHARE OF a,e,m;
      IF NOT FOUND THEN RAISE EXCEPTION 'Evidence must match its authorized observation slot'; END IF;
    ELSE
      PERFORM g.id FROM teacher_evidence_author_assignments g
        JOIN teacher_attempts a ON a.id=g.teacher_attempt_id
        JOIN teacher_enrollments e ON e.id=a.enrollment_id
        JOIN teacher_manifests m ON m.id=a.manifest_id AND m.study_id=a.study_id
        WHERE g.id=NEW.author_assignment_id AND a.id=NEW.teacher_attempt_id AND a.session_key='CORE'
          AND a.state<>'INVALIDATED' AND e.withdrawn_at IS NULL AND e.existing_identity_ref<>g.actor_user_id
          AND NEW.author_ref='survey-user:'||g.actor_user_id AND g.item_id=NEW.item_id AND g.source_type=NEW.source_type
          AND g.content_hash=NEW.content_hash AND g.observation_unit_id=NEW.observation_unit_id
          AND g.revoked_at IS NULL AND g.valid_from<=clock_timestamp() AND g.valid_until>clock_timestamp()
          AND public.teacher_lock_authority_row(g.tableoid,g.ctid,g.xmin)
          AND ((g.seat='HOST' AND a.wave='SINGLE' AND m.payload->>'scenario'='A')
            OR (g.seat IN ('FIRST_OBSERVER','SECOND_OBSERVER','COACH') AND a.wave IN ('T2','T3') AND m.payload->>'scenario'='C'))
          AND (g.seat<>'COACH' OR EXISTS (
            SELECT 1 FROM teacher_mentor_observation_decisions d
            WHERE d.id=NEW.mentor_consent_id AND d.assignment_id=g.id AND d.allowed
              AND d.revision=(SELECT max(r.revision) FROM teacher_mentor_observation_decisions r WHERE r.assignment_id=g.id)))
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(m.payload->'moduleBindings') b
            WHERE b->>'kind'='HUMAN_EVIDENCE' AND b->>'moduleId'=ANY(a.module_order) AND (b->'itemIds') ? NEW.item_id)
        FOR SHARE OF a,e,m;
      IF NOT FOUND THEN RAISE EXCEPTION 'Evidence requires its own current author assignment'; END IF;
    END IF;
  ELSE
    IF (NEW.author_assignment_id,NEW.mentor_consent_id) IS DISTINCT FROM (OLD.author_assignment_id,OLD.mentor_consent_id) OR OLD.state<>'DRAFT' OR NEW.revision<>OLD.revision+1 OR
       (NEW.id,NEW.teacher_attempt_id,NEW.item_id,NEW.source_type,NEW.author_ref,NEW.observation_unit_id,NEW.content_hash)
       IS DISTINCT FROM (OLD.id,OLD.teacher_attempt_id,OLD.item_id,OLD.source_type,OLD.author_ref,OLD.observation_unit_id,OLD.content_hash)
    THEN RAISE EXCEPTION 'Evidence identity and sealed revisions are immutable'; END IF;
    IF NEW.state='SEALED' AND (NEW.payload_cipher,NEW.source_hash) IS DISTINCT FROM (OLD.payload_cipher,OLD.source_hash)
    THEN RAISE EXCEPTION 'Sealing cannot replace the observed evidence'; END IF;
  END IF;
  RETURN NEW;
END $$;


COMMIT;
