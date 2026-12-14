ALTER TABLE public.users ADD COLUMN IF NOT EXISTS session_version integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.auth_revoked_sessions (
  token_hash text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_revoked_sessions_expiry
  ON public.auth_revoked_sessions(expires_at);

CREATE TABLE IF NOT EXISTS public.auth_login_limits (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  attempts integer NOT NULL CHECK (attempts > 0),
  expires_at timestamptz NOT NULL
);

ALTER TABLE public.auth_revoked_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_login_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auth_revoked_sessions, public.auth_login_limits FROM PUBLIC;
DO $$
DECLARE
  data_api_role text;
BEGIN
  FOREACH data_api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF to_regrole(data_api_role) IS NOT NULL THEN
      EXECUTE format(
        'REVOKE ALL ON TABLE public.auth_revoked_sessions, public.auth_login_limits FROM %I',
        data_api_role
      );
    END IF;
  END LOOP;
END
$$;
