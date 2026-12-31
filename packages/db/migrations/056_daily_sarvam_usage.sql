ALTER TABLE public.clinic_subscriptions
  ADD COLUMN IF NOT EXISTS current_agent_call_count integer
    CHECK (current_agent_call_count >= 0),
  ADD COLUMN IF NOT EXISTS agent_usage_app_id text,
  ADD COLUMN IF NOT EXISTS agent_usage_sync_after timestamptz;
