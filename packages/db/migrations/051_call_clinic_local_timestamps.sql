ALTER TABLE public.calls
  ADD COLUMN IF NOT EXISTS started_at_local timestamp without time zone,
  ADD COLUMN IF NOT EXISTS ended_at_local timestamp without time zone;

COMMENT ON COLUMN public.calls.started_at_local IS 'Call start on the clinic wall clock. Null for legacy calls or an unknown start.';
COMMENT ON COLUMN public.calls.ended_at_local IS 'Call end on the clinic wall clock. Null for legacy calls or an unknown end.';
