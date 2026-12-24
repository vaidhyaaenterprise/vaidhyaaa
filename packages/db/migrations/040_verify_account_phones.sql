ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS phone_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS phone_invite_redeemed_at timestamptz,
  ADD COLUMN IF NOT EXISTS otp_factor_version integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.guard_account_otp_factors()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.phone IS DISTINCT FROM OLD.phone
     AND NEW.phone_verified_at IS NOT DISTINCT FROM OLD.phone_verified_at THEN
    NEW.phone_verified_at := NULL;
  END IF;

  IF NEW.phone IS DISTINCT FROM OLD.phone
     OR NEW.phone_verified_at IS DISTINCT FROM OLD.phone_verified_at
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.active IS DISTINCT FROM OLD.active THEN
    NEW.otp_factor_version := OLD.otp_factor_version + 1;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_guard_account_otp_factors ON public.users;
CREATE TRIGGER users_guard_account_otp_factors
  BEFORE UPDATE OF phone, phone_verified_at, email, active ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.guard_account_otp_factors();
