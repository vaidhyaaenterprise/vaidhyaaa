-- Short-lived doctor portal activity; clinical records and appointment events
-- keep their existing retention policies. Original activity entries are append-only.
CREATE TABLE IF NOT EXISTS doctor_activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  doctor_id uuid NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (char_length(action) BETWEEN 1 AND 100),
  source text NOT NULL CHECK (source IN ('automatic', 'manual')),
  summary text NOT NULL CHECK (char_length(btrim(summary)) BETWEEN 1 AND 1000),
  target_type text,
  target_id text,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT doctor_activity_logs_doctor_clinic_fk
    FOREIGN KEY (clinic_id, doctor_id) REFERENCES doctors(clinic_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_doctor_activity_logs_owner_time
  ON doctor_activity_logs (clinic_id, doctor_id, actor_user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_doctor_activity_logs_retention
  ON doctor_activity_logs (created_at, id);

-- Access is through authenticated server endpoints, never the public Data API.
ALTER TABLE doctor_activity_logs ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION prevent_doctor_activity_log_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Doctor activity entries cannot be edited.' USING ERRCODE = '23514';
END;
$$;

DROP TRIGGER IF EXISTS doctor_activity_logs_immutable ON doctor_activity_logs;
CREATE TRIGGER doctor_activity_logs_immutable
  BEFORE UPDATE ON doctor_activity_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_doctor_activity_log_update();
