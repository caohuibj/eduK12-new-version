BEGIN;
-- Keep the existing native source, signed profile/variant, and teacher/student checks at the consumer.
-- Admit the five Step 6 examiner protocols only at their exact frozen content and report version.
DO $migration$
DECLARE body text; old_scope text; new_scope text; old_identity text; new_identity text;
BEGIN
 body := pg_get_functiondef('education_native_composition_unit(text,text,text,text,jsonb,integer,jsonb)'::regprocedure);
 old_scope := $s$AND oral.test_type='hanziwordreading'
 ) THEN$s$;
 new_scope := $s$AND oral.test_type IN ('hanziwordreading', 'picturenarration', 'picturewriting', 'alternativeuses', 'creativerevision', 'rapidnaming')
 ) THEN$s$;
 old_identity := $s$AND oral.test_type='hanziwordreading' AND oral.engine_version='1.0.0' AND oral.scoring_version='1.0.0'
         AND oral.config->>'gradeBand' IN ('g1-2','g3-4','g5-6') AND oral.config->>'form' IN ('A','B')
         AND oral.config->>'bankVersion'='mandarin-oral-word-identification-r1'
         AND oral.config_version='1.0.0-'||(oral.config->>'gradeBand')||'-'||lower(oral.config->>'form')$s$;
 new_identity := $s$AND oral.engine_version='1.0.0' AND oral.scoring_version='1.0.0' AND (
        (oral.test_type='hanziwordreading' AND oral.config->>'gradeBand' IN ('g1-2','g3-4','g5-6') AND oral.config->>'form' IN ('A','B')
         AND oral.config->>'bankVersion'='mandarin-oral-word-identification-r1'
         AND oral.config_version='1.0.0-'||(oral.config->>'gradeBand')||'-'||lower(oral.config->>'form'))
        OR (oral.test_type IN ('picturenarration', 'picturewriting', 'alternativeuses', 'creativerevision', 'rapidnaming') AND oral.config_version='1.0.0' AND (oral.config->'totalTrials') IN ('1'::jsonb,'2'::jsonb,'3'::jsonb)
         AND oral.config = jsonb_build_object('totalTrials',oral.config->'totalTrials',
           'stimulusSetVersion',CASE oral.test_type WHEN 'picturenarration' THEN 'picturenarration-mandarin-work-v1'
             WHEN 'picturewriting' THEN 'picturewriting-mandarin-work-v1'
             WHEN 'alternativeuses' THEN 'alternativeuses-mandarin-work-v1'
             WHEN 'creativerevision' THEN 'creativerevision-mandarin-work-v1'
             WHEN 'rapidnaming' THEN 'rapidnaming-familiar-icons-v1' END,
           'report',jsonb_build_object('reportVersion','3.0.0','referenceMode','none')))
       )$s$;
 IF length(body)-length(replace(body,old_scope,''))<>length(old_scope)
   OR length(body)-length(replace(body,old_identity,''))<>length(old_identity) THEN
   RAISE EXCEPTION 'Unexpected examiner composition validator predecessor';
 END IF;
 EXECUTE replace(replace(body,old_scope,new_scope),old_identity,new_identity);
END $migration$;
COMMIT;
