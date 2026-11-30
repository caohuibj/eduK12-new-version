BEGIN;

CREATE TABLE teacher_artifact_ratings (
  id uuid PRIMARY KEY,
  assignment_id uuid NOT NULL REFERENCES teacher_artifact_rating_assignments(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  supersedes_id uuid UNIQUE REFERENCES teacher_artifact_ratings(id) ON DELETE NO ACTION ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  generation integer NOT NULL CHECK (generation>0),
  revision integer NOT NULL CHECK (revision>0),
  state text NOT NULL CHECK (state IN ('DRAFT','SUBMITTED')),
  response_snapshot_hash text NOT NULL CHECK (response_snapshot_hash ~ '^[a-f0-9]{64}$'),
  rubric_version text NOT NULL CHECK (rubric_version='1.0.0'),
  marks_cipher text NOT NULL,
  submitted_at timestamptz(6),
  CHECK ((state='SUBMITTED')=(submitted_at IS NOT NULL)),
  CONSTRAINT teacher_artifact_rating_generation UNIQUE (assignment_id,generation)
);
CREATE FUNCTION teacher_artifact_rating_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF EXISTS (SELECT 1 FROM teacher_artifact_rating_assignments WHERE id=OLD.assignment_id) THEN
      RAISE EXCEPTION 'Rating history follows its assignment'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.state<>'DRAFT' OR NEW.revision<>OLD.revision+1 OR
       (NEW.id,NEW.assignment_id,NEW.supersedes_id,NEW.generation,NEW.response_snapshot_hash,NEW.rubric_version)
       IS DISTINCT FROM (OLD.id,OLD.assignment_id,OLD.supersedes_id,OLD.generation,OLD.response_snapshot_hash,OLD.rubric_version)
       OR (NEW.state='SUBMITTED' AND NEW.marks_cipher<>OLD.marks_cipher)
    THEN RAISE EXCEPTION 'Submitted rating revisions are immutable'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.state<>'DRAFT' OR (NEW.generation=1 AND
      (NEW.id<>NEW.assignment_id OR NEW.supersedes_id IS NOT NULL OR NEW.revision<>2))
    OR (NEW.generation>1 AND NOT EXISTS (SELECT 1 FROM teacher_artifact_ratings p WHERE p.id=NEW.supersedes_id
      AND p.assignment_id=NEW.assignment_id AND p.generation=NEW.generation-1 AND p.state='SUBMITTED'
      AND p.response_snapshot_hash=NEW.response_snapshot_hash AND p.rubric_version=NEW.rubric_version AND NEW.revision=p.revision+1))
  THEN RAISE EXCEPTION 'Invalid rating revision lineage'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER teacher_artifact_rating_guard BEFORE INSERT OR UPDATE OR DELETE ON teacher_artifact_ratings
  FOR EACH ROW EXECUTE FUNCTION teacher_artifact_rating_guard();

CREATE TABLE teacher_artifact_rating_results (
  id uuid PRIMARY KEY,
  artifact_id uuid NOT NULL REFERENCES teacher_evidence_artifacts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  input_hash text NOT NULL CHECK (input_hash ~ '^[a-f0-9]{64}$'),
  state text NOT NULL CHECK (state IN ('RATING_PENDING','ADJUDICATION_PENDING','FINAL')),
  facts_cipher text NOT NULL,
  computed_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT teacher_rating_result_input UNIQUE (artifact_id,input_hash)
);
CREATE FUNCTION teacher_artifact_rating_result_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' AND NOT EXISTS (SELECT 1 FROM teacher_evidence_artifacts WHERE id=OLD.artifact_id) THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Rating result snapshots are immutable';
END $$;
CREATE TRIGGER teacher_artifact_rating_result_guard BEFORE UPDATE OR DELETE ON teacher_artifact_rating_results
  FOR EACH ROW EXECUTE FUNCTION teacher_artifact_rating_result_guard();
COMMIT;
