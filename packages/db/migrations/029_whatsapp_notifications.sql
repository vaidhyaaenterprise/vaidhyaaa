-- Preserve historical notifications and their existing deduplication keys.
ALTER TABLE notification_events ADD COLUMN IF NOT EXISTS delivery_lease_token uuid;
ALTER TABLE notification_events ADD COLUMN IF NOT EXISTS delivery_lease_expires_at timestamptz;
ALTER TABLE notification_events ADD COLUMN IF NOT EXISTS provider_message_id text;
ALTER TABLE notification_events ADD COLUMN IF NOT EXISTS provider_status text;
ALTER TABLE notification_events ADD COLUMN IF NOT EXISTS provider_updated_at timestamptz;
ALTER TABLE notification_events DROP CONSTRAINT IF EXISTS notification_events_status_check;
ALTER TABLE notification_events ADD CONSTRAINT notification_events_status_check
  CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'cancelled', 'uncertain'));
-- This partial unique index has existed since the baseline. Never delete history
-- to build it: an installation missing it with duplicates must be repaired first.
CREATE UNIQUE INDEX IF NOT EXISTS notification_events_dedup_idx
  ON notification_events (clinic_id, deduplication_key) WHERE deduplication_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS notification_events_whatsapp_provider_id_idx
  ON notification_events (provider_message_id)
  WHERE channel = 'whatsapp' AND provider_message_id IS NOT NULL;

-- Bind login/phone verification challenges to the actual authenticated user.
-- Retain all legacy purposes for existing invitations/passwordless flows.
ALTER TABLE otp_challenges DROP CONSTRAINT IF EXISTS otp_challenges_purpose_check;
ALTER TABLE otp_challenges ADD CONSTRAINT otp_challenges_purpose_check CHECK (
  purpose IN ('login', 'invite_accept', 'passwordless_login')
  OR purpose ~ '^(phone_verify|login):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
);

CREATE TABLE IF NOT EXISTS whatsapp_notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES clinics(id),
  recipient_type text NOT NULL CHECK (recipient_type IN ('user', 'patient')),
  recipient_id uuid NOT NULL,
  major_updates_opt_in boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_preferences_recipient_idx
  ON whatsapp_notification_preferences (clinic_id, recipient_type, recipient_id);

CREATE TABLE IF NOT EXISTS whatsapp_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid REFERENCES clinics(id),
  category text NOT NULL CHECK (category IN ('app_release', 'new_feature', 'policy_change', 'terms_change', 'scheduled_maintenance', 'downtime_notice')),
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  message text NOT NULL CHECK (length(btrim(message)) > 0),
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'completed')),
  created_by_user_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TABLE IF NOT EXISTS whatsapp_announcement_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  announcement_id uuid NOT NULL REFERENCES whatsapp_announcements(id),
  clinic_id uuid NOT NULL REFERENCES clinics(id),
  recipient_type text NOT NULL CHECK (recipient_type IN ('user', 'patient')),
  recipient_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('clinic_admin', 'doctor', 'patient')),
  name text,
  phone text NOT NULL,
  notification_event_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (clinic_id, notification_event_id) REFERENCES notification_events(clinic_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_announcement_recipients_unique_idx
  ON whatsapp_announcement_recipients (announcement_id, clinic_id, recipient_type, recipient_id);
CREATE INDEX IF NOT EXISTS whatsapp_announcement_pending_idx
  ON whatsapp_announcement_recipients (announcement_id, id) WHERE notification_event_id IS NULL;

-- Server repositories enforce membership/recipient scope. No browser policies.
-- Only opaque provider IDs, normalized delivery states and timestamps are retained.
CREATE TABLE IF NOT EXISTS whatsapp_provider_receipts (
  provider_message_id varchar(500) PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('accepted', 'sent', 'delivered', 'read', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE whatsapp_provider_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_announcement_recipients ENABLE ROW LEVEL SECURITY;
