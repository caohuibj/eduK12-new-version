BEGIN;

CREATE TABLE teacher_evidence_artifacts (
  id uuid PRIMARY KEY,
  teacher_attempt_id uuid NOT NULL REFERENCES teacher_attempts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  item_id text NOT NULL,
  source_type text NOT NULL,
  author_ref text NOT NULL,
  observation_unit_id uuid NOT NULL,
  content_hash text NOT NULL CHECK (content_hash ~ '^[a-f0-9]{64}$'),
  source_hash text NOT NULL CHECK (source_hash ~ '^[a-f0-9]{64}$'),
  payload_cipher text NOT NULL CHECK (length(payload_cipher)>0),
  revision integer NOT NULL CHECK (revision>0),
  state text NOT NULL CHECK (state IN ('DRAFT','SEALED')),
  sealed_at timestamptz(6),
  CONSTRAINT teacher_evidence_state CHECK ((state='SEALED')=(sealed_at IS NOT NULL)),
  CONSTRAINT teacher_evidence_author_unit UNIQUE (teacher_attempt_id,item_id,observation_unit_id,author_ref)
);

CREATE FUNCTION teacher_evidence_artifact_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF EXISTS (SELECT 1 FROM teacher_attempts WHERE id=OLD.teacher_attempt_id) THEN
      RAISE EXCEPTION 'Evidence follows its parent withdrawal';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.state<>'DRAFT' OR NEW.revision<>1 THEN RAISE EXCEPTION 'Evidence must begin in draft'; END IF;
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
    IF OLD.state<>'DRAFT' OR NEW.revision<>OLD.revision+1 OR
       (NEW.id,NEW.teacher_attempt_id,NEW.item_id,NEW.source_type,NEW.author_ref,NEW.observation_unit_id,NEW.content_hash)
       IS DISTINCT FROM (OLD.id,OLD.teacher_attempt_id,OLD.item_id,OLD.source_type,OLD.author_ref,OLD.observation_unit_id,OLD.content_hash)
    THEN RAISE EXCEPTION 'Evidence identity and sealed revisions are immutable'; END IF;
    IF NEW.state='SEALED' AND (NEW.payload_cipher,NEW.source_hash) IS DISTINCT FROM (OLD.payload_cipher,OLD.source_hash)
    THEN RAISE EXCEPTION 'Sealing cannot replace the observed evidence'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER teacher_evidence_artifact_guard BEFORE INSERT OR UPDATE OR DELETE ON teacher_evidence_artifacts
  FOR EACH ROW EXECUTE FUNCTION teacher_evidence_artifact_guard();
COMMIT;
