BEGIN;
ALTER TABLE survey_tool_policies DROP CONSTRAINT tool_policy_product;
ALTER TABLE survey_tool_policies ADD CONSTRAINT tool_policy_product CHECK (
 product IN ('TRAINING','SURVEY') OR product IN ('SCHOOL','TEACHER') AND (
  resource_key ~ '^standard-release:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$'
  OR resource_key ~ '^cognitive-profile:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}:(experience|standard|research)$'
 ) OR (product='TEACHER' AND resource_key ~ '^governed-release:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$')
);

-- This education product admits only an exact marked Form through this identity.
CREATE FUNCTION check_teacher_governed_form_admission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.product='TEACHER' AND NEW.resource_key LIKE 'governed-release:%' AND
    NOT EXISTS (SELECT 1 FROM survey_governed_tools tool WHERE tool.id=split_part(NEW.resource_key,':',2)
      AND tool.family='FORM' AND tool.snapshot_hash=NEW.fingerprint AND
      tool.snapshot#>>'{reference,metadata,annotations,teachingEvaluationRole}' IN ('STUDENT','SELF','PEER','EXPERT'))
  THEN RAISE EXCEPTION 'Teacher governed admission requires a frozen teaching evaluation Form'; END IF;
  IF NEW.product <> 'TEACHER' AND NEW.decision='APPROVED' AND EXISTS (
    SELECT 1 FROM survey_governed_tools tool WHERE tool.id=split_part(NEW.resource_key,':',2)
      AND tool.snapshot_hash=NEW.fingerprint AND tool.snapshot#>'{reference,metadata,annotations}' ? 'teachingEvaluationRole')
  THEN RAISE EXCEPTION 'Teaching evaluation Forms only admit the Teacher product'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER teacher_governed_form_admission BEFORE INSERT OR UPDATE ON survey_tool_policies
FOR EACH ROW WHEN (NEW.resource_key LIKE 'governed-release:%')
EXECUTE FUNCTION check_teacher_governed_form_admission();

COMMIT;
