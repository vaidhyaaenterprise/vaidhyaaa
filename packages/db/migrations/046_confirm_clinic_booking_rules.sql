ALTER TABLE public.clinic_onboarding_checklist
  ADD COLUMN IF NOT EXISTS booking_rules_confirmed_at timestamptz;

-- Use prior admin saves and existing agent deployments as evidence of setup.
-- Automatically provisioned rules and old checklist flags do not count.
WITH confirmed AS (
  SELECT clinic_id, created_at AS confirmed_at
  FROM public.portal_activity_logs
  WHERE actor_role = 'clinic_admin'
    AND action = 'booking_rules_updated'
    AND source = 'automatic'
  UNION ALL
  SELECT clinic_id, created_at
  FROM public.clinic_agent_deployments
  WHERE deployment_id IS NOT NULL
  UNION ALL
  SELECT clinic_id, updated_at
  FROM public.clinic_settings
  WHERE agent_enabled
)
INSERT INTO public.clinic_onboarding_checklist (clinic_id, booking_rules_confirmed_at)
SELECT clinic_id, min(confirmed_at)
FROM confirmed
GROUP BY clinic_id
ON CONFLICT (clinic_id) DO UPDATE
SET booking_rules_confirmed_at = EXCLUDED.booking_rules_confirmed_at
WHERE clinic_onboarding_checklist.booking_rules_confirmed_at IS NULL;
