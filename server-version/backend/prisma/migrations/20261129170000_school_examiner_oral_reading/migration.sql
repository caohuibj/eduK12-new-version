BEGIN;
-- Extend the existing sealed native-unit validator only for the reviewed oral
-- rubric. The downstream native descriptor, exact profile artifact, actor
-- grant, product, frozen configuration and measurement checks all still apply.
DO $migration$
DECLARE body text; previous text; revised text;
BEGIN
 body := pg_get_functiondef('education_native_composition_unit(text,text,text,text,jsonb,integer,jsonb)'::regprocedure);
 previous := $old$IF variant NOT IN ('STUDENT:SELF','TEACHER:SELF') THEN RAISE EXCEPTION 'EDUCATION_NATIVE_SELF_REQUIRED'; END IF;$old$;
 revised := $new$IF EXISTS (
   SELECT 1 FROM cognitive_test_configs oral
   WHERE block#>>'{source,provider}'='COGNITIVE_CONFIG' AND oral.id=block#>>'{source,versionId}' AND oral.test_type='hanziwordreading'
 ) THEN
   IF (entry_kind='SCHOOL' AND variant='STUDENT:TEACHER_REPORT'
     AND block#>>'{source,kind}'='COGNITIVE' AND block#>>'{source,artifactHash}' ~ '^[0-9a-f]{64}$'
     AND jsonb_typeof(block#>'{source,selectedBinding}')='object' AND EXISTS (
       SELECT 1 FROM cognitive_test_configs oral WHERE oral.id=block#>>'{source,versionId}'
         AND oral.test_type='hanziwordreading' AND oral.engine_version='1.0.0' AND oral.scoring_version='1.0.0'
         AND oral.config->>'gradeBand' IN ('g1-2','g3-4','g5-6') AND oral.config->>'form' IN ('A','B')
         AND oral.config->>'bankVersion'='mandarin-oral-word-identification-r1'
         AND oral.config_version='1.0.0-'||(oral.config->>'gradeBand')||'-'||lower(oral.config->>'form')
     )) IS NOT TRUE THEN RAISE EXCEPTION 'EDUCATION_ORAL_EXAMINER_PROFILE_REQUIRED'; END IF;
 ELSIF variant NOT IN ('STUDENT:SELF','TEACHER:SELF') THEN
   RAISE EXCEPTION 'EDUCATION_NATIVE_SELF_REQUIRED';
 END IF;$new$;
 IF length(body)-length(replace(body,previous,''))<>length(previous) THEN
   RAISE EXCEPTION 'Unexpected native composition unit validator predecessor';
 END IF;
 EXECUTE replace(body,previous,revised);
END $migration$;
COMMIT;
