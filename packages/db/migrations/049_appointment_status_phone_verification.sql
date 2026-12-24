ALTER TABLE public.otp_challenges
  DROP CONSTRAINT IF EXISTS otp_challenges_purpose_check;

ALTER TABLE public.otp_challenges
  ADD CONSTRAINT otp_challenges_purpose_check CHECK (
    purpose IN ('login', 'invite_accept', 'passwordless_login')
    OR purpose ~ '^(phone_verify|login|appointment_status):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  );
