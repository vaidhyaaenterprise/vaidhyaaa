ALTER TABLE public.api_request_windows
  ADD COLUMN IF NOT EXISTS request_count integer NOT NULL DEFAULT 1;
