-- PostgreSQL row locking normally requires UPDATE privileges. Lock only a visible
-- version of one authority record for the transaction. A concurrent replacement
-- invalidates that version, so the calling admission query must fail closed.
CREATE FUNCTION public.teacher_lock_authority_row(source_table regclass, observed_tid tid, observed_xmin xid)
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
    ELSE RETURN false;
  END CASE;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.teacher_lock_authority_row(regclass,tid,xid) FROM PUBLIC;
