ALTER TABLE public.clinic_subscriptions
  ADD COLUMN IF NOT EXISTS subscription_plan text,
  ADD COLUMN IF NOT EXISTS doctor_login_limit integer,
  ADD COLUMN IF NOT EXISTS daily_agent_minutes_limit integer,
  ADD COLUMN IF NOT EXISTS activity_log_visible_days integer,
  ADD COLUMN IF NOT EXISTS current_agent_minutes double precision NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS agent_usage_on date,
  ADD COLUMN IF NOT EXISTS agent_usage_deployment_id text,
  ADD COLUMN IF NOT EXISTS agent_usage_checked_at timestamptz;

ALTER TABLE public.clinic_subscriptions
  DROP CONSTRAINT IF EXISTS clinic_subscription_plan_check,
  DROP CONSTRAINT IF EXISTS clinic_subscription_limits_check;

ALTER TABLE public.clinic_subscriptions
  ADD CONSTRAINT clinic_subscription_plan_check
    CHECK (subscription_plan IN ('basic', 'pro', 'custom')),
  ADD CONSTRAINT clinic_subscription_limits_check CHECK (
    (doctor_login_limit IS NULL OR doctor_login_limit >= 0)
    AND (daily_agent_minutes_limit IS NULL OR daily_agent_minutes_limit >= 0)
    AND (activity_log_visible_days IS NULL OR activity_log_visible_days BETWEEN 1 AND 60)
    AND (
      (subscription_plan IS NULL AND doctor_login_limit IS NULL
        AND daily_agent_minutes_limit IS NULL AND activity_log_visible_days IS NULL)
      OR (subscription_plan IS NOT NULL AND doctor_login_limit IS NOT NULL
        AND daily_agent_minutes_limit IS NOT NULL AND activity_log_visible_days IS NOT NULL)
    )
    AND current_agent_minutes >= 0 AND current_agent_minutes < 'Infinity'::double precision
  );

CREATE INDEX IF NOT EXISTS clinic_subscriptions_current_idx
  ON public.clinic_subscriptions (clinic_id, created_at DESC, id DESC);

CREATE OR REPLACE FUNCTION public.apply_clinic_subscription_limits()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.subscription_plan := lower(btrim(NEW.subscription_plan));
  IF NEW.subscription_plan IS NOT NULL THEN
    -- Use the same clinic lock as doctor seat creation when assigning limits.
    PERFORM id FROM public.clinics WHERE id = NEW.clinic_id FOR UPDATE;
  END IF;
  CASE NEW.subscription_plan
    WHEN 'basic' THEN
      NEW.doctor_login_limit := 2;
      NEW.daily_agent_minutes_limit := 30;
      NEW.activity_log_visible_days := 30;
    WHEN 'pro' THEN
      NEW.doctor_login_limit := 5;
      NEW.daily_agent_minutes_limit := 60;
      NEW.activity_log_visible_days := 60;
    ELSE
      NULL;
  END CASE;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS clinic_subscription_limits_defaults ON public.clinic_subscriptions;
CREATE TRIGGER clinic_subscription_limits_defaults
  BEFORE INSERT OR UPDATE OF
    subscription_plan, doctor_login_limit, daily_agent_minutes_limit, activity_log_visible_days
  ON public.clinic_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.apply_clinic_subscription_limits();

CREATE INDEX IF NOT EXISTS clinic_users_doctor_login_seats_idx
  ON public.clinic_users (clinic_id)
  WHERE role = 'doctor' AND deleted_at IS NULL;

CREATE OR REPLACE FUNCTION public.enforce_clinic_doctor_login_limit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  seat_limit integer;
  seats_used bigint;
BEGIN
  IF NEW.role <> 'doctor' OR NEW.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.role = 'doctor'
     AND OLD.deleted_at IS NULL AND OLD.clinic_id = NEW.clinic_id THEN
    RETURN NEW;
  END IF;

  -- Serialize new seats for this clinic, including requests from separate API instances.
  PERFORM id FROM public.clinics WHERE id = NEW.clinic_id FOR UPDATE;

  SELECT doctor_login_limit INTO seat_limit
  FROM public.clinic_subscriptions
  WHERE clinic_id = NEW.clinic_id
  ORDER BY created_at DESC, id DESC
  LIMIT 1;

  IF seat_limit IS NOT NULL THEN
    SELECT count(*) INTO seats_used
    FROM public.clinic_users
    WHERE clinic_id = NEW.clinic_id AND role = 'doctor' AND deleted_at IS NULL;

    IF seats_used >= seat_limit THEN
      RAISE check_violation USING
        CONSTRAINT = 'clinic_doctor_login_limit',
        MESSAGE = 'Doctor login limit reached. Upgrade your plan or revoke a doctor login.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS clinic_doctor_login_limit ON public.clinic_users;
CREATE TRIGGER clinic_doctor_login_limit
  BEFORE INSERT OR UPDATE OF clinic_id, role, deleted_at
  ON public.clinic_users
  FOR EACH ROW EXECUTE FUNCTION public.enforce_clinic_doctor_login_limit();
