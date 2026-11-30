BEGIN;
-- Extend the existing teacher-observed native unit while preserving its exact source/profile and relationship checks.
DO $migration$
DECLARE body text; source_list text; kit_list text; version_arm text;
BEGIN
 body := pg_get_functiondef('education_native_composition_unit(text,text,text,text,jsonb,integer,jsonb)'::regprocedure);
 source_list := $s$'picturenarration', 'picturewriting', 'alternativeuses', 'creativerevision', 'rapidnaming')$s$;
 kit_list := $s$'picturenarration', 'picturewriting', 'alternativeuses', 'creativerevision', 'rapidnaming', 'gratingorientation', 'smelltasteid', 'gestureimitation', 'endstategrip', 'nineholepeg', 'timeorientation', 'placeorientation', 'personorientation', 'modelconstruction')$s$;
 version_arm := $s$WHEN 'rapidnaming' THEN 'rapidnaming-familiar-icons-v1' END$s$;
 IF (length(body)-length(replace(body,source_list,'')))<>2*length(source_list)
 OR (length(body)-length(replace(body,version_arm,'')))<>length(version_arm) THEN
   RAISE EXCEPTION 'ONSITE_EXAMINER_PREDECESSOR_MISMATCH';
 END IF;
 body := replace(body,source_list,kit_list);
 body := replace(body,version_arm,$s$WHEN 'rapidnaming' THEN 'rapidnaming-familiar-icons-v1'
             ELSE oral.test_type||'-onsite-v1' END$s$);
 body := replace(body,$s$AND oral.config = jsonb_build_object('totalTrials'$s$,
   $s$AND (oral.test_type NOT IN ('nineholepeg', 'timeorientation', 'placeorientation', 'personorientation') OR oral.config->'totalTrials'='1'::jsonb)
         AND oral.config = jsonb_build_object('totalTrials'$s$);
 EXECUTE body;
END
$migration$;
COMMIT;
