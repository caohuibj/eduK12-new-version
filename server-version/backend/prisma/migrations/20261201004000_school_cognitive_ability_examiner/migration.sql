BEGIN;

-- Keep the existing sealed source, selected profile, ownership and measurement
-- guards. Permit only the recognized private archive formats on the assigned
-- School examiner branch. Existing self and observed tasks retain their paths.
DO $migration$
DECLARE body text; previous text; revised text;
BEGIN
 body := pg_get_functiondef('education_native_composition_unit(text,text,text,text,jsonb,integer,jsonb)'::regprocedure);
 previous := $old$ ELSIF variant NOT IN ('STUDENT:SELF','TEACHER:SELF') THEN
   RAISE EXCEPTION 'EDUCATION_NATIVE_SELF_REQUIRED';$old$;
 revised := $new$ ELSIF entry_kind='SCHOOL' AND variant='STUDENT:TEACHER_REPORT'
   AND block#>>'{source,provider}'='COGNITIVE_CONFIG'
   AND block#>>'{source,kind}'='COGNITIVE'
   AND block#>>'{source,artifactHash}' ~ '^[0-9a-f]{64}$'
   AND jsonb_typeof(block#>'{source,selectedBinding}')='object'
   AND EXISTS (
     SELECT 1 FROM cognitive_test_configs ability
     JOIN (VALUES
       ('ecab_conceptabstraction','REASONING'), ('ecab_expressivevocabulary','REASONING'),
       ('ecab_factrecall','REASONING'), ('ecab_practicalreasoning','REASONING'),
       ('ecab_patternconstruction','REASONING'), ('ecab_visualassembly','REASONING'),
       ('ecab_figuralbalance','REASONING'), ('ecab_figuralconcept','REASONING'),
       ('ecab_oralarithmetic','REASONING'), ('ecab_setrelations','REASONING'),
       ('ecab_auditorydigitpair','MEMORY_SPEED'), ('ecab_digitforward','MEMORY_SPEED'),
       ('ecab_digitbackward','MEMORY_SPEED'), ('ecab_digitsequence','MEMORY_SPEED'),
       ('ecab_letternumberreorder','MEMORY_SPEED'), ('ecab_runningdigits','MEMORY_SPEED'),
       ('ecab_visualsequence','MEMORY_SPEED'), ('ecab_spatialintegration','MEMORY_SPEED'),
       ('ecab_symbolcoding','MEMORY_SPEED'), ('ecab_symbolsearch','MEMORY_SPEED'),
       ('ecab_cancellation','MEMORY_SPEED'), ('ecab_quantitynaming','MEMORY_SPEED'),
       ('ecab_rapidnaming','MEMORY_SPEED'), ('ecab_symbolmeaninglink','MEMORY_SPEED'),
       ('ecab_matrix','MATRIX'), ('enmr_choice','MATRIX'), ('enmr_construction','MATRIX')
     ) AS protocol(test_type, kind) ON protocol.test_type=ability.test_type
     WHERE ability.id=block#>>'{source,versionId}' AND ability.engine_version='1.0.0' AND ability.scoring_version='1.0.0'
       AND jsonb_typeof(ability.config->'materialSha256')='string' AND ability.config->>'materialSha256' ~ '^[0-9a-f]{64}$'
       AND CASE WHEN jsonb_typeof(ability.config->'plannedCount')='number' THEN
         (ability.config->>'plannedCount')::numeric = trunc((ability.config->>'plannedCount')::numeric)
         AND (ability.config->>'plannedCount')::numeric BETWEEN
           (CASE WHEN protocol.kind='MATRIX' THEN 8 ELSE 1 END) AND
           (CASE WHEN protocol.kind='MEMORY_SPEED' THEN 500 ELSE 30 END)
       ELSE false END
       AND (protocol.kind='MATRIX' OR (
         jsonb_typeof(ability.config->'formSha256')='string' AND ability.config->>'formSha256' ~ '^[0-9a-f]{64}$'))
       AND (protocol.kind='REASONING' OR (
         jsonb_typeof(ability.config->'originalFormHash')='string' AND ability.config->>'originalFormHash' ~ '^[0-9a-f]{64}$'))
       AND (ability.config - ARRAY['materialSha256','plannedCount']
         - (CASE WHEN protocol.kind='MATRIX' THEN ARRAY[]::text[] ELSE ARRAY['formSha256'] END)
         - (CASE WHEN protocol.kind='REASONING' THEN ARRAY[]::text[] ELSE ARRAY['originalFormHash'] END)
       ) = '{"report":{"reportVersion":"1.0.0","referenceMode":"none"}}'::jsonb
   ) THEN
   NULL;
 ELSIF variant NOT IN ('STUDENT:SELF','TEACHER:SELF') THEN
   RAISE EXCEPTION 'EDUCATION_NATIVE_SELF_REQUIRED';$new$;
 IF length(body)-length(replace(body,previous,''))<>length(previous) THEN
   RAISE EXCEPTION 'Unexpected native cognitive ability examiner seal predecessor';
 END IF;
 EXECUTE replace(body,previous,revised);
END $migration$;

COMMIT;
