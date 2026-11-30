BEGIN;

CREATE OR REPLACE FUNCTION teacher_artifact_rating_assignment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE subject record;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF (NEW.id,NEW.artifact_id,NEW.actor_user_id,NEW.seat,NEW.source_hash,NEW.authority_ref)
       IS DISTINCT FROM (OLD.id,OLD.artifact_id,OLD.actor_user_id,OLD.seat,OLD.source_hash,OLD.authority_ref)
    THEN RAISE EXCEPTION 'Rating assignments bind one reviewer, seat and sealed work'; END IF;
    RETURN NEW;
  END IF;
  SELECT en.id AS enrollment_id,en.project_id,en.existing_identity_ref,a.id AS attempt_id INTO subject
    FROM teacher_evidence_artifacts ev JOIN teacher_attempts a ON a.id=ev.teacher_attempt_id
    JOIN teacher_enrollments en ON en.id=a.enrollment_id WHERE ev.id=NEW.artifact_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rating requires existing sealed work'; END IF;
  -- Acquisition follows the participant withdrawal order before touching any descendant of this enrollment.
  PERFORM id FROM survey_projects WHERE id=subject.project_id FOR KEY SHARE;
  PERFORM id FROM survey_participants WHERE id=subject.existing_identity_ref AND project_id=subject.project_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rating requires its linked participant'; END IF;
  PERFORM id FROM teacher_enrollments WHERE id=subject.enrollment_id AND withdrawn_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rating requires its active enrollment'; END IF;
  PERFORM id FROM teacher_attempts WHERE id=subject.attempt_id AND enrollment_id=subject.enrollment_id AND state<>'INVALIDATED' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rating requires its current attempt'; END IF;
  PERFORM ev.id FROM teacher_evidence_artifacts ev JOIN teacher_attempts a ON a.id=ev.teacher_attempt_id
    JOIN teacher_enrollments en ON en.id=a.enrollment_id
    WHERE ev.id=NEW.artifact_id AND ev.state='SEALED' AND ev.source_hash=NEW.source_hash
      AND ev.source_type IN ('INTERVIEW_LOG','MICROTEACH_LOG') AND a.state<>'INVALIDATED' AND en.withdrawn_at IS NULL
      AND en.existing_identity_ref<>NEW.actor_user_id AND (ev.author_ref<>'survey-user:'||NEW.actor_user_id
        OR (ev.source_type='INTERVIEW_LOG' AND NEW.seat='FIRST')) FOR SHARE OF ev;
  IF NOT FOUND THEN RAISE EXCEPTION 'Review requires an independent reviewer and sealed source'; END IF;
  RETURN NEW;
END $$;

COMMIT;
