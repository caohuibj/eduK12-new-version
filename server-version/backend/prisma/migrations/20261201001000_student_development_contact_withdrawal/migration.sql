ALTER TABLE student_development_support_events
  DROP CONSTRAINT student_development_support_events_event_kind_check,
  ADD CONSTRAINT student_development_support_events_event_kind_check CHECK (
    event_kind IN ('OPEN','ACKNOWLEDGED','IN_PROGRESS','CLOSED','TRANSFERRED','BACKUP_DUE','WITHDRAWAL_REQUESTED')
  );
ALTER TABLE student_development_support_cases
  ADD COLUMN withdrawal_requested_at timestamptz,
  ADD CHECK (withdrawal_requested_at IS NULL OR (plan_key = 'H_A' AND opened_at IS NOT NULL AND withdrawal_requested_at >= opened_at));
