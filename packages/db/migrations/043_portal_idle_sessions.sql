CREATE TABLE IF NOT EXISTS public.auth_portal_sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_portal_sessions_expiry
  ON public.auth_portal_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_auth_portal_sessions_user
  ON public.auth_portal_sessions(user_id);

ALTER TABLE public.auth_portal_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auth_portal_sessions FROM PUBLIC;
DO $$
DECLARE
  data_api_role text;
BEGIN
  FOREACH data_api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF to_regrole(data_api_role) IS NOT NULL THEN
      EXECUTE format(
        'REVOKE ALL ON TABLE public.auth_portal_sessions FROM %I',
        data_api_role
      );
    END IF;
  END LOOP;
END
$$;
