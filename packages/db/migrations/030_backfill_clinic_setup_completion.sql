-- The setup guide is a first-use aid, not a live readiness check. Preserve any
-- historical evidence that each setup step was configured, including rows that
-- were later deactivated or expired.
INSERT INTO clinic_onboarding_checklist (clinic_id)
SELECT id
FROM clinics
ON CONFLICT (clinic_id) DO NOTHING;

WITH inferred AS (
  SELECT
    clinic.id AS clinic_id,
    EXISTS (
      SELECT 1 FROM clinic_hours AS hours WHERE hours.clinic_id = clinic.id
    ) AS clinic_hours_done,
    EXISTS (
      SELECT 1 FROM doctors AS doctor WHERE doctor.clinic_id = clinic.id
    ) AS doctors_done,
    EXISTS (
      SELECT 1 FROM clinic_services AS service WHERE service.clinic_id = clinic.id
    ) AS services_done,
    EXISTS (
      SELECT 1 FROM doctor_services AS mapping WHERE mapping.clinic_id = clinic.id
    ) AS doctor_service_mapping_done,
    EXISTS (
      SELECT 1 FROM doctor_schedules AS schedule WHERE schedule.clinic_id = clinic.id
    ) AS doctor_schedules_done,
    EXISTS (
      SELECT 1
      FROM doctor_service_booking_rules AS rule
      WHERE rule.clinic_id = clinic.id
    ) AS booking_rules_done
  FROM clinics AS clinic
)
UPDATE clinic_onboarding_checklist AS checklist
SET
  clinic_hours_done = checklist.clinic_hours_done OR inferred.clinic_hours_done,
  doctors_done = checklist.doctors_done OR inferred.doctors_done,
  services_done = checklist.services_done OR inferred.services_done,
  doctor_service_mapping_done =
    checklist.doctor_service_mapping_done OR inferred.doctor_service_mapping_done,
  doctor_schedules_done = checklist.doctor_schedules_done OR inferred.doctor_schedules_done,
  booking_rules_done = checklist.booking_rules_done OR inferred.booking_rules_done,
  updated_at = now()
FROM inferred
WHERE checklist.clinic_id = inferred.clinic_id
  AND (
    (NOT checklist.clinic_hours_done AND inferred.clinic_hours_done)
    OR (NOT checklist.doctors_done AND inferred.doctors_done)
    OR (NOT checklist.services_done AND inferred.services_done)
    OR (
      NOT checklist.doctor_service_mapping_done
      AND inferred.doctor_service_mapping_done
    )
    OR (NOT checklist.doctor_schedules_done AND inferred.doctor_schedules_done)
    OR (NOT checklist.booking_rules_done AND inferred.booking_rules_done)
  );
