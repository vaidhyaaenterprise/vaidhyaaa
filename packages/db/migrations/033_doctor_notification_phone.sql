-- Authentication identifiers in users.phone are unique. WhatsApp delivery
-- destinations are membership settings and may intentionally be shared.
ALTER TABLE clinic_users
  ADD COLUMN IF NOT EXISTS notification_phone text;

WITH phone_candidates AS (
  SELECT
    membership.id,
    regexp_replace(coalesce(membership.notification_phone, ''), '[^0-9]', '', 'g')
      AS membership_digits,
    regexp_replace(coalesce(doctor_user.phone, ''), '[^0-9]', '', 'g') AS user_digits
  FROM clinic_users AS membership
  JOIN users AS doctor_user ON doctor_user.id = membership.user_id
  WHERE membership.role = 'doctor'
    AND membership.active = true
    AND membership.deleted_at IS NULL
    AND doctor_user.active = true
), desired_phones AS (
  SELECT
    id,
    CASE
      WHEN membership_digits ~ '^[0-9]{10}$' THEN membership_digits
      WHEN membership_digits ~ '^91[0-9]{10}$' THEN right(membership_digits, 10)
      WHEN user_digits ~ '^[0-9]{10}$' THEN user_digits
      WHEN user_digits ~ '^91[0-9]{10}$' THEN right(user_digits, 10)
      ELSE '8778758463'
    END AS notification_phone
  FROM phone_candidates
)
UPDATE clinic_users AS membership
SET
  notification_phone = desired.notification_phone,
  updated_at = now()
FROM desired_phones AS desired
WHERE membership.id = desired.id
  AND membership.notification_phone IS DISTINCT FROM desired.notification_phone;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'clinic_users'::regclass
      AND conname = 'clinic_users_notification_phone_format_check'
  ) THEN
    ALTER TABLE clinic_users
      ADD CONSTRAINT clinic_users_notification_phone_format_check
      CHECK (notification_phone IS NULL OR notification_phone ~ '^[0-9]{10}$')
      NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM clinic_users
    WHERE notification_phone IS NOT NULL
      AND notification_phone !~ '^[0-9]{10}$'
  ) THEN
    ALTER TABLE clinic_users
      VALIDATE CONSTRAINT clinic_users_notification_phone_format_check;
  END IF;
END $$;

COMMENT ON COLUMN clinic_users.notification_phone IS
  '10-digit Indian mobile number used for clinic membership WhatsApp notifications; not an authentication identifier.';
