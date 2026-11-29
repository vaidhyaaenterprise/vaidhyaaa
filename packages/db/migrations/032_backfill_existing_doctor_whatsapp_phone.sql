-- Doctor WhatsApp notifications resolve the recipient from the linked portal user.
-- Preserve every real phone already saved and only repair active doctor accounts
-- that still have no usable phone number.
UPDATE users AS doctor_user
SET
  phone = '8778758463',
  updated_at = now()
WHERE nullif(btrim(doctor_user.phone), '') IS NULL
  AND doctor_user.active = true
  AND EXISTS (
    SELECT 1
    FROM clinic_users AS membership
    WHERE membership.user_id = doctor_user.id
      AND membership.role = 'doctor'
      AND membership.active = true
      AND membership.deleted_at IS NULL
  );
