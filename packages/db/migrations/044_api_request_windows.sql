CREATE TABLE IF NOT EXISTS public.api_request_windows (
  request_key text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_api_request_windows_expiry
  ON public.api_request_windows (expires_at);

ALTER TABLE public.api_request_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.api_request_windows FROM PUBLIC;

DO $$
DECLARE
  data_api_role text;
BEGIN
  FOREACH data_api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF to_regrole(data_api_role) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON TABLE public.api_request_windows FROM %I', data_api_role);
    END IF;
  END LOOP;
END
$$;
