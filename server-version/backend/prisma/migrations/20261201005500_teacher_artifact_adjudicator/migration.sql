BEGIN;
ALTER TABLE teacher_artifact_rating_assignments DROP CONSTRAINT teacher_artifact_rating_assignments_seat_check;
ALTER TABLE teacher_artifact_rating_assignments ADD CONSTRAINT teacher_artifact_rating_assignments_seat_check
  CHECK (seat IN ('FIRST','SECOND','ADJUDICATOR'));
COMMIT;
