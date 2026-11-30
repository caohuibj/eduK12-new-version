BEGIN;

CREATE TABLE teacher_artifact_rating_assignments (
  id uuid PRIMARY KEY,
  artifact_id uuid NOT NULL REFERENCES teacher_evidence_artifacts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  actor_user_id text NOT NULL REFERENCES survey_accounts(user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  seat text NOT NULL CHECK (seat IN ('FIRST','SECOND')),
  source_hash text NOT NULL CHECK (source_hash ~ '^[0-9a-f]{64}$'),
  authority_ref text NOT NULL CHECK (length(btrim(authority_ref))>0),
  valid_from timestamptz(6) NOT NULL,
  valid_until timestamptz(6) NOT NULL,
  revoked_at timestamptz(6),
  CHECK (isfinite(valid_from) AND isfinite(valid_until) AND valid_from<valid_until),
  CONSTRAINT teacher_artifact_rating_reviewer UNIQUE (artifact_id,actor_user_id)
);
CREATE UNIQUE INDEX teacher_artifact_rating_active_seat ON teacher_artifact_rating_assignments (artifact_id,seat) WHERE revoked_at IS NULL;
CREATE INDEX teacher_artifact_rating_inbox ON teacher_artifact_rating_assignments (actor_user_id,id);

CREATE FUNCTION teacher_artifact_rating_assignment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF (NEW.id,NEW.artifact_id,NEW.actor_user_id,NEW.seat,NEW.source_hash,NEW.authority_ref)
       IS DISTINCT FROM (OLD.id,OLD.artifact_id,OLD.actor_user_id,OLD.seat,OLD.source_hash,OLD.authority_ref)
    THEN RAISE EXCEPTION 'Rating assignments bind one reviewer, seat and sealed work'; END IF;
    RETURN NEW;
  END IF;
  PERFORM ev.id FROM teacher_evidence_artifacts ev JOIN teacher_attempts a ON a.id=ev.teacher_attempt_id
    JOIN teacher_enrollments en ON en.id=a.enrollment_id
    WHERE ev.id=NEW.artifact_id AND ev.state='SEALED' AND ev.source_hash=NEW.source_hash
      AND ev.source_type IN ('INTERVIEW_LOG','MICROTEACH_LOG') AND a.state<>'INVALIDATED' AND en.withdrawn_at IS NULL
      AND en.existing_identity_ref<>NEW.actor_user_id AND (ev.author_ref<>'survey-user:'||NEW.actor_user_id
        OR (ev.source_type='INTERVIEW_LOG' AND NEW.seat='FIRST')) FOR SHARE OF ev,a,en;
  IF NOT FOUND THEN RAISE EXCEPTION 'Review requires an independent reviewer and sealed source'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER teacher_artifact_rating_assignment_guard BEFORE INSERT OR UPDATE ON teacher_artifact_rating_assignments
  FOR EACH ROW EXECUTE FUNCTION teacher_artifact_rating_assignment_guard();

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
    ELSE RETURN false;
  END CASE;
  RETURN FOUND;
END;
$$;

COMMIT;
