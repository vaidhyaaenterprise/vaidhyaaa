-- Upgrade the doctor log without losing existing activity or extending retention.
DO $$ BEGIN
  IF to_regclass('public.portal_activity_logs') IS NULL THEN
    ALTER TABLE doctor_activity_logs RENAME TO portal_activity_logs;
  END IF;
END $$;
ALTER TABLE portal_activity_logs ALTER COLUMN doctor_id DROP NOT NULL;
ALTER TABLE portal_activity_logs ADD COLUMN IF NOT EXISTS actor_role text NOT NULL DEFAULT 'doctor';
ALTER TABLE portal_activity_logs DROP CONSTRAINT IF EXISTS portal_activity_logs_actor_role_check;
ALTER TABLE portal_activity_logs ADD CONSTRAINT portal_activity_logs_actor_role_check CHECK (
  (actor_role = 'doctor' AND doctor_id IS NOT NULL) OR
  (actor_role = 'clinic_admin' AND doctor_id IS NULL)
);

CREATE INDEX IF NOT EXISTS idx_portal_activity_logs_clinic_time
  ON portal_activity_logs (clinic_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_portal_activity_logs_clinic_role_time
  ON portal_activity_logs (clinic_id, actor_role, created_at DESC, id DESC);

-- The existing immutability trigger, RLS, foreign keys and retention index
-- survive the table rename and cover both administrator and doctor entries.

-- Keep the previously deployed doctor API working during a rolling upgrade.
-- This simple view remains auto-updatable: inserts use the base table's doctor
-- role default, updates retain its immutability trigger, and legacy cleanup
-- can delete only doctor entries. Invoker security preserves base-table RLS.
CREATE OR REPLACE VIEW doctor_activity_logs
  WITH (security_invoker = true)
AS
  SELECT id, clinic_id, doctor_id, actor_user_id, action, source, summary,
         target_type, target_id, created_at
  FROM portal_activity_logs
  WHERE actor_role = 'doctor'
WITH LOCAL CHECK OPTION;
