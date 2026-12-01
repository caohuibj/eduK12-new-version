BEGIN;

ALTER TABLE survey_tool_policies DROP CONSTRAINT tool_policy_product;
ALTER TABLE survey_tool_policies ADD CONSTRAINT tool_policy_product CHECK (
 product IN ('TRAINING','SURVEY') OR product IN ('SCHOOL','TEACHER') AND (
  resource_key ~ '^standard-release:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$'
  OR resource_key ~ '^cognitive-profile:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}:(experience|standard|research)$'
  OR resource_key ~ '^bundle-release:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$'
 ) OR (product='TEACHER' AND resource_key ~ '^governed-release:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$')
);

CREATE FUNCTION check_bundle_entry_admission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM bundle_package_releases release
    WHERE release.id = split_part(NEW.resource_key, ':', 2) AND release."contentHash" = NEW.fingerprint
      AND (NEW.decision <> 'APPROVED' OR (
        release.status = 'PUBLISHED' AND release.review ->> 'source' = 'SYSTEM_GIT_RELEASE'
        AND (release.review -> 'entries') ? NEW.product
      ))
  ) THEN
    RAISE EXCEPTION 'Bundle entry admission requires a matching published release and declared scope';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER exact_bundle_entry_admission BEFORE INSERT OR UPDATE ON survey_tool_policies
FOR EACH ROW WHEN (NEW.resource_key LIKE 'bundle-release:%') EXECUTE FUNCTION check_bundle_entry_admission();

COMMIT;
