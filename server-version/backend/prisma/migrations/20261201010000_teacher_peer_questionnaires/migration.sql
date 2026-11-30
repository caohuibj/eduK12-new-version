BEGIN;

-- The role is derived from exact, immutable governed sources only at binding.
-- Missing role declarations retain the established expert-only contract.
CREATE FUNCTION huiteacher_field_source_role(composite_id text)
RETURNS text LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN count(*)>0 AND bool_and(role='EXPERT') THEN 'EXPERT'
             WHEN count(*)>0 AND bool_and(role='PEER' AND target='PERSON') THEN 'PEER' END
 FROM (
  SELECT c.training_content_snapshot#>>'{educationBinding,origin,targetKind}' AS target,
   CASE WHEN leaf->>'sourceProvider'<>'PUBLIC_FORM' THEN 'EXPERT'
        WHEN f.id IS NULL THEN 'INVALID'
        WHEN f.snapshot#>>'{reference,metadata,annotations,teachingEvaluationRole}'='PEER' THEN
         CASE WHEN f.snapshot#>>'{reference,metadata,annotations,fieldObserverRole}'='PEER'
               AND jsonb_typeof(f.snapshot#>'{unit,provenance,formRelease}')='object' THEN 'PEER' ELSE 'INVALID' END
        ELSE 'EXPERT' END AS role
  FROM composite_assessments c
  CROSS JOIN LATERAL jsonb_array_elements(c.training_content_snapshot#>'{educationBinding,manifest}') leaf
  LEFT JOIN survey_governed_tools f ON leaf->>'sourceProvider'='PUBLIC_FORM' AND leaf->>'kind'='FORM'
   AND f.id=leaf->>'versionId' AND f.snapshot_hash=leaf->>'contentHash' AND f.family='FORM'
  WHERE c.id=composite_id AND c.training_content_snapshot#>>'{educationBinding,origin,variantKey}'='TEACHER:EXPERT_REPORT'
 ) roles
$$;

CREATE FUNCTION huiteacher_current_peer_teacher(org_id text,actor_id text)
RETURNS boolean LANGUAGE sql VOLATILE AS $$
 SELECT EXISTS(SELECT 1 FROM organization_memberships m
  JOIN organization_persona_grants p ON p.organization_id=m.organization_id AND p.membership_id=m.id
   AND p.persona='TEACHER' AND p.revoked_at IS NULL
  WHERE m.organization_id=org_id AND m.user_id=actor_id AND m.valid_from<=clock_timestamp()
   AND (m.valid_until IS NULL OR m.valid_until>clock_timestamp())
  FOR SHARE OF m,p)
$$;

-- Add the observer-role predicate without replacing newer FINAL/identity guards.
DO $migration$
DECLARE fn regprocedure; body text; old_text text; new_text text;
BEGIN
 FOR fn,old_text,new_text IN SELECT * FROM (VALUES
  ('guard_teacher_field_form_binding()'::regprocedure,
   $old$AND (NEW.assessment_ref-ARRAY['schemaVersion','kind','compositeId','resourceKey','resourceVersion','manifestHash','origin'])='{}'::jsonb$old$,
   $new$AND (NEW.assessment_ref-ARRAY['schemaVersion','kind','compositeId','resourceKey','resourceVersion','manifestHash','origin','observerRole'])='{}'::jsonb
   AND (NOT (NEW.assessment_ref ? 'observerRole') OR NEW.assessment_ref->>'observerRole'='PEER')
   AND COALESCE(NEW.assessment_ref->>'observerRole','EXPERT')=huiteacher_field_source_role(c.id)$new$),
  ('protect_huiteacher_field_parent()'::regprocedure,
   $old$AND g.role='EXPERT' AND g.status='ACCEPTED'$old$,
   $new$AND g.role=COALESCE(binding.assessment_ref->>'observerRole','EXPERT')
    AND (g.role='EXPERT' OR (g.role='PEER' AND target.kind='PERSON'
     AND huiteacher_current_peer_teacher(binding.organization_id,g.observer_user_id))) AND g.status='ACCEPTED'$new$),
  ('protect_huiteacher_field_form_evidence()'::regprocedure,
   $old$AND g.role='EXPERT' AND g.status='ACCEPTED'$old$,
   $new$AND g.role=COALESCE(binding.assessment_ref->>'observerRole','EXPERT')
    AND (g.role='EXPERT' OR (g.role='PEER' AND target.kind='PERSON'
     AND huiteacher_current_peer_teacher(binding.organization_id,g.observer_user_id))) AND g.status='ACCEPTED'$new$)
 ) changes(fn,old_text,new_text) LOOP
  body:=pg_get_functiondef(fn);
  IF length(body)-length(replace(body,old_text,''))<>length(old_text) THEN
   RAISE EXCEPTION 'Unexpected field observer guard predecessor: %',fn;
  END IF;
  EXECUTE replace(body,old_text,new_text);
 END LOOP;
END $migration$;
COMMIT;
