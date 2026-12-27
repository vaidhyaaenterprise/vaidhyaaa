ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS password_change_required boolean NOT NULL DEFAULT false;

-- Only mark existing Clinic Setup doctor logins that have never signed in.
UPDATE public.users AS u
SET password_change_required = true
FROM public.clinic_users AS membership
WHERE membership.user_id = u.id
  AND membership.role = 'doctor'
  AND membership.doctor_id IS NOT NULL
  AND membership.deleted_at IS NULL
  AND u.last_login_at IS NULL
  AND u.email IS NULL AND u.phone IS NULL AND u.auth_provider_id IS NULL
  AND coalesce(u.platform_role, 'none') = 'none'
  AND u.username IS NOT NULL AND u.password_hash IS NOT NULL AND u.password_salt IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.audit_logs AS audit
    WHERE audit.clinic_id = membership.clinic_id
      AND audit.entity_id = membership.id
      AND audit.entity_type = 'clinic_user'
      AND audit.event_type = 'clinic.user.login_created'
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.clinic_users AS other
    WHERE other.user_id = u.id AND other.id <> membership.id AND other.deleted_at IS NULL
  );

ALTER TABLE public.otp_challenges
  DROP CONSTRAINT IF EXISTS otp_challenges_purpose_check;

ALTER TABLE public.otp_challenges
  ADD CONSTRAINT otp_challenges_purpose_check CHECK (
    purpose IN ('login', 'invite_accept', 'passwordless_login')
    OR purpose ~ '^(phone_verify|login|appointment_status|doctor_password_reset):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  );
