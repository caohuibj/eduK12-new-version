BEGIN;

CREATE TABLE teacher_artifact_rating_supervisors (
  id uuid PRIMARY KEY,
  artifact_id uuid NOT NULL REFERENCES teacher_evidence_artifacts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  actor_user_id text NOT NULL REFERENCES survey_accounts(user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  source_hash text NOT NULL CHECK (source_hash ~ '^[a-f0-9]{64}$'),
  authority_ref text NOT NULL CHECK (length(btrim(authority_ref))>0),
  valid_from timestamptz(6) NOT NULL,
  valid_until timestamptz(6) NOT NULL,
  revoked_at timestamptz(6),
  CHECK (isfinite(valid_from) AND isfinite(valid_until) AND valid_from<valid_until),
  CONSTRAINT teacher_rating_supervisor_work UNIQUE (artifact_id,actor_user_id)
);
CREATE FUNCTION teacher_rating_supervisor_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id,NEW.artifact_id,NEW.actor_user_id,NEW.source_hash,NEW.authority_ref) IS DISTINCT FROM
    (OLD.id,OLD.artifact_id,OLD.actor_user_id,OLD.source_hash,OLD.authority_ref)
  THEN RAISE EXCEPTION 'Provision a separate grant for a different supervisor or work'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER teacher_rating_supervisor_identity BEFORE UPDATE ON teacher_artifact_rating_supervisors
  FOR EACH ROW EXECUTE FUNCTION teacher_rating_supervisor_identity();
CREATE FUNCTION teacher_rating_grant_erasure() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM teacher_evidence_artifacts WHERE id=OLD.artifact_id) THEN
    RAISE EXCEPTION 'Revoke the grant to preserve rating history'; END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER teacher_rating_assignment_erasure BEFORE DELETE ON teacher_artifact_rating_assignments
  FOR EACH ROW EXECUTE FUNCTION teacher_rating_grant_erasure();
CREATE TRIGGER teacher_rating_supervisor_erasure BEFORE DELETE ON teacher_artifact_rating_supervisors
  FOR EACH ROW EXECUTE FUNCTION teacher_rating_grant_erasure();

CREATE TABLE teacher_artifact_rating_corrections (
  id uuid PRIMARY KEY,
  supervisor_id uuid NOT NULL REFERENCES teacher_artifact_rating_supervisors(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  previous_rating_id uuid NOT NULL UNIQUE REFERENCES teacher_artifact_ratings(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  replacement_rating_id uuid NOT NULL UNIQUE REFERENCES teacher_artifact_ratings(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  reason_cipher text NOT NULL,
  created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION teacher_rating_correction_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' AND NOT EXISTS (SELECT 1 FROM teacher_artifact_rating_supervisors s
    JOIN teacher_evidence_artifacts e ON e.id=s.artifact_id WHERE s.id=OLD.supervisor_id) THEN RETURN OLD; END IF;
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Rating corrections are immutable'; END IF;
  IF NOT EXISTS (SELECT 1 FROM teacher_artifact_rating_supervisors s
    JOIN teacher_artifact_rating_assignments a ON a.artifact_id=s.artifact_id
    JOIN teacher_artifact_ratings p ON p.assignment_id=a.id JOIN teacher_artifact_ratings n ON n.supersedes_id=p.id
    JOIN teacher_evidence_artifacts e ON e.id=s.artifact_id
    WHERE s.id=NEW.supervisor_id AND p.id=NEW.previous_rating_id AND p.state='SUBMITTED'
      AND n.id=NEW.replacement_rating_id AND n.assignment_id=a.id AND s.source_hash=e.source_hash
      AND s.revoked_at IS NULL AND s.valid_from<=clock_timestamp() AND s.valid_until>clock_timestamp())
  THEN RAISE EXCEPTION 'Correction does not match the supervisor, source and rating lineage'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER teacher_rating_correction_guard BEFORE INSERT OR UPDATE OR DELETE ON teacher_artifact_rating_corrections
  FOR EACH ROW EXECUTE FUNCTION teacher_rating_correction_guard();

CREATE TABLE teacher_artifact_result_supersessions (
  result_id uuid NOT NULL REFERENCES teacher_artifact_rating_results(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  correction_id uuid NOT NULL REFERENCES teacher_artifact_rating_corrections(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  PRIMARY KEY(result_id,correction_id)
);
CREATE FUNCTION teacher_result_supersession_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' AND NOT EXISTS (SELECT 1 FROM teacher_artifact_rating_results r
    JOIN teacher_evidence_artifacts e ON e.id=r.artifact_id WHERE r.id=OLD.result_id) THEN RETURN OLD; END IF;
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Superseded results retain their correction history'; END IF;
  IF NOT EXISTS (SELECT 1 FROM teacher_artifact_rating_results r JOIN teacher_artifact_rating_supervisors s ON s.artifact_id=r.artifact_id
      JOIN teacher_artifact_rating_corrections c ON c.supervisor_id=s.id WHERE r.id=NEW.result_id AND c.id=NEW.correction_id)
  THEN RAISE EXCEPTION 'Result correction belongs to a different work'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER teacher_result_supersession_guard BEFORE INSERT OR UPDATE OR DELETE ON teacher_artifact_result_supersessions
  FOR EACH ROW EXECUTE FUNCTION teacher_result_supersession_guard();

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
    WHEN 'public.teacher_artifact_rating_assignments'::regclass THEN
      PERFORM 1 FROM public.teacher_artifact_rating_assignments WHERE ctid=observed_tid AND xmin=observed_xmin FOR SHARE;
    WHEN 'public.teacher_artifact_rating_supervisors'::regclass THEN
      PERFORM 1 FROM public.teacher_artifact_rating_supervisors WHERE ctid=observed_tid AND xmin=observed_xmin FOR SHARE;
    ELSE RETURN false;
  END CASE;
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION teacher_artifact_rating_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF EXISTS (SELECT 1 FROM teacher_artifact_rating_assignments WHERE id=OLD.assignment_id) THEN
      RAISE EXCEPTION 'Rating history follows its assignment'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP='UPDATE' THEN
    IF EXISTS (SELECT 1 FROM teacher_artifact_ratings WHERE supersedes_id=OLD.id) OR OLD.state<>'DRAFT' OR NEW.revision<>OLD.revision+1 OR
       (NEW.id,NEW.assignment_id,NEW.supersedes_id,NEW.generation,NEW.response_snapshot_hash,NEW.rubric_version)
       IS DISTINCT FROM (OLD.id,OLD.assignment_id,OLD.supersedes_id,OLD.generation,OLD.response_snapshot_hash,OLD.rubric_version)
       OR (NEW.state='SUBMITTED' AND NEW.marks_cipher<>OLD.marks_cipher)
    THEN RAISE EXCEPTION 'Submitted rating revisions are immutable'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.state<>'DRAFT' OR (NEW.generation=1 AND
      (NEW.id<>NEW.assignment_id OR NEW.supersedes_id IS NOT NULL OR NEW.revision<>2))
    OR (NEW.generation>1 AND NOT EXISTS (SELECT 1 FROM teacher_artifact_ratings p WHERE p.id=NEW.supersedes_id
      AND p.assignment_id=NEW.assignment_id AND p.generation=NEW.generation-1 AND (p.state='SUBMITTED' OR EXISTS (SELECT 1 FROM teacher_artifact_rating_assignments g WHERE g.id=p.assignment_id AND g.seat='ADJUDICATOR'))
      AND p.response_snapshot_hash=NEW.response_snapshot_hash AND p.rubric_version=NEW.rubric_version AND NEW.revision=p.revision+1))
  THEN RAISE EXCEPTION 'Invalid rating revision lineage'; END IF;
  RETURN NEW;
END $$;

COMMIT;
