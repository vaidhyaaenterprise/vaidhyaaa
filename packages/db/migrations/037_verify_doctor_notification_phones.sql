ALTER TABLE public.clinic_users
  ADD COLUMN IF NOT EXISTS notification_phone_verified_at timestamptz;

-- Migrations 032 and 033 used this shared fallback for missing doctor phones.
-- Preserve an account's own recorded number and any number already verified.
UPDATE public.clinic_users AS membership
SET notification_phone = NULL, updated_at = now()
FROM public.users AS doctor_user
WHERE membership.user_id = doctor_user.id
  AND membership.role = 'doctor'
  AND membership.notification_phone_verified_at IS NULL
  AND regexp_replace(coalesce(membership.notification_phone, ''), '[^0-9]', '', 'g')
    IN ('8778758463', '918778758463')
  AND regexp_replace(coalesce(doctor_user.phone, ''), '[^0-9]', '', 'g')
    NOT IN ('8778758463', '918778758463');
