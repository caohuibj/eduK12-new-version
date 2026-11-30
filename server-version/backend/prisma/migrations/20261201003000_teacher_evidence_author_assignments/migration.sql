BEGIN;

CREATE TABLE teacher_evidence_author_assignments (
  id uuid PRIMARY KEY,
  teacher_attempt_id uuid NOT NULL REFERENCES teacher_attempts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  actor_user_id text NOT NULL REFERENCES survey_accounts(user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  item_id text NOT NULL,
  source_type text NOT NULL,
  observation_unit_id uuid NOT NULL,
  seat text NOT NULL,
  content_hash text NOT NULL CHECK (content_hash ~ '^[a-f0-9]{64}$'),
  authority_ref text NOT NULL CHECK (length(btrim(authority_ref))>0),
  valid_from timestamptz(6) NOT NULL,
  valid_until timestamptz(6) NOT NULL,
  revoked_at timestamptz(6),
  CHECK (isfinite(valid_from) AND isfinite(valid_until) AND valid_until>valid_from),
  CHECK ((seat='HOST' AND ((source_type='INTERVIEW_LOG' AND item_id ~ '^A-I0[1-6]$')
       OR (source_type='MICROTEACH_LOG' AND item_id='A-T01')))
       OR (seat IN ('FIRST_OBSERVER','SECOND_OBSERVER') AND source_type='PRACTICE_OBSERVER' AND item_id='C-PRACTICE-OBSERVER')),
  CONSTRAINT teacher_evidence_assignment_author UNIQUE (teacher_attempt_id,item_id,observation_unit_id,actor_user_id)
);
CREATE UNIQUE INDEX teacher_evidence_assignment_current_seat ON teacher_evidence_author_assignments
  (teacher_attempt_id,item_id,observation_unit_id,seat) WHERE revoked_at IS NULL;
CREATE INDEX teacher_evidence_assignment_inbox ON teacher_evidence_author_assignments(actor_user_id,id);

CREATE FUNCTION teacher_evidence_assignment_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id,NEW.teacher_attempt_id,NEW.actor_user_id,NEW.item_id,NEW.source_type,NEW.observation_unit_id,NEW.seat,NEW.content_hash,NEW.authority_ref)
     IS DISTINCT FROM (OLD.id,OLD.teacher_attempt_id,OLD.actor_user_id,OLD.item_id,OLD.source_type,OLD.observation_unit_id,OLD.seat,OLD.content_hash,OLD.authority_ref)
  THEN RAISE EXCEPTION 'Provision a separate assignment for a different observation or author'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER teacher_evidence_assignment_identity BEFORE UPDATE ON teacher_evidence_author_assignments
  FOR EACH ROW EXECUTE FUNCTION teacher_evidence_assignment_identity();

ALTER TABLE teacher_evidence_artifacts ADD COLUMN author_assignment_id uuid REFERENCES teacher_evidence_author_assignments(id)
  ON DELETE CASCADE ON UPDATE RESTRICT;
ALTER TABLE teacher_study_commands ADD COLUMN evidence_artifact_id uuid REFERENCES teacher_evidence_artifacts(id)
  ON DELETE CASCADE ON UPDATE RESTRICT;
CREATE INDEX teacher_command_evidence_ref ON teacher_study_commands(evidence_artifact_id);

CREATE OR REPLACE FUNCTION public.teacher_lock_authority_row(source_table regclass, observed_tid tid, observed_xmin xid)
RETURNS boolean LANGUAGE plpgsql VOLATILE STRICT SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  CASE source_table
    WHEN 'public.teacher_project_scopes'::regclass THEN
      PERFORM 1 FROM public.teacher_project_scopes WHERE ctid=observed_tid AND xmin=observed_xmin FOR SHARE;
    WHEN 'public.teacher_study_approvals'::regclass THEN
      PERFORM 1 FROM public.teacher_study_approvals WHERE ctid=observed_tid AND xmin=observed_xmin FOR SHARE;
    WHEN 'public.teacher_participant_eligibility'::regclass THEN
      PERFORM 1 FROM public.teacher_participant_eligibility WHERE ctid=observed_tid AND xmin=observed_xmin FOR SHARE;
    WHEN 'public.teacher_early_wave_approvals'::regclass THEN
      PERFORM 1 FROM public.teacher_early_wave_approvals WHERE ctid=observed_tid AND xmin=observed_xmin FOR SHARE;
    WHEN 'public.teacher_evidence_author_assignments'::regclass THEN
      PERFORM 1 FROM public.teacher_evidence_author_assignments WHERE ctid=observed_tid AND xmin=observed_xmin FOR SHARE;
    ELSE RETURN false;
  END CASE;
  RETURN FOUND;
END;
$$;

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
            OR (g.seat IN ('FIRST_OBSERVER','SECOND_OBSERVER') AND a.wave IN ('T2','T3') AND m.payload->>'scenario'='C'))
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(m.payload->'moduleBindings') b
            WHERE b->>'kind'='HUMAN_EVIDENCE' AND b->>'moduleId'=ANY(a.module_order) AND (b->'itemIds') ? NEW.item_id)
        FOR SHARE OF a,e,m;
      IF NOT FOUND THEN RAISE EXCEPTION 'Evidence requires its own current author assignment'; END IF;
    END IF;
  ELSE
    IF NEW.author_assignment_id IS DISTINCT FROM OLD.author_assignment_id OR OLD.state<>'DRAFT' OR NEW.revision<>OLD.revision+1 OR
       (NEW.id,NEW.teacher_attempt_id,NEW.item_id,NEW.source_type,NEW.author_ref,NEW.observation_unit_id,NEW.content_hash)
       IS DISTINCT FROM (OLD.id,OLD.teacher_attempt_id,OLD.item_id,OLD.source_type,OLD.author_ref,OLD.observation_unit_id,OLD.content_hash)
    THEN RAISE EXCEPTION 'Evidence identity and sealed revisions are immutable'; END IF;
    IF NEW.state='SEALED' AND (NEW.payload_cipher,NEW.source_hash) IS DISTINCT FROM (OLD.payload_cipher,OLD.source_hash)
    THEN RAISE EXCEPTION 'Sealing cannot replace the observed evidence'; END IF;
  END IF;
  RETURN NEW;
END $$;

COMMIT;
