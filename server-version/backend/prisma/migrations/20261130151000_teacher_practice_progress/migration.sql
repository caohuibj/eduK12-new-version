-- AlterTable
ALTER TABLE "teacher_attempts" ADD COLUMN     "navigation" JSONB,
ADD COLUMN     "practice_state" JSONB;

ALTER TABLE teacher_attempts ADD CHECK (practice_state IS NULL OR jsonb_typeof(practice_state)='object');
ALTER TABLE teacher_attempts ADD CHECK (navigation IS NULL OR jsonb_typeof(navigation)='object');
