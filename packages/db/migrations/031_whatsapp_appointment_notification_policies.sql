CREATE TABLE IF NOT EXISTS whatsapp_appointment_notification_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES clinics(id),
  recipient_role text NOT NULL CHECK (recipient_role IN ('clinic_admin', 'doctor')),
  event_key text NOT NULL CHECK (event_key IN (
    'pending_appointment',
    'confirmed_appointment',
    'cancelled_appointment',
    'missed_appointment_actions',
    'visited_appointment',
    'reschedule_cancel_requests'
  )),
  enabled boolean NOT NULL,
  updated_by_user_id uuid NOT NULL REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_appointment_policy_unique_idx
  ON whatsapp_appointment_notification_policies (clinic_id, recipient_role, event_key);

ALTER TABLE whatsapp_appointment_notification_policies ENABLE ROW LEVEL SECURITY;
