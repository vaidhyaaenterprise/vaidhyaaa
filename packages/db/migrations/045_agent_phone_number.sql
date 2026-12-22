ALTER TABLE public.clinic_settings
  ADD COLUMN IF NOT EXISTS agent_phone_number text
    CHECK (agent_phone_number IS NULL OR (
      agent_phone_number ~ '^\+[1-9][0-9]{7,14}$'
      AND (agent_phone_number NOT LIKE '+91%' OR agent_phone_number ~ '^\+91[1-9][0-9]{9}$')
    )),
  ADD COLUMN IF NOT EXISTS agent_number_requested_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS clinic_settings_agent_phone_number_key
  ON public.clinic_settings (agent_phone_number);

COMMENT ON COLUMN public.clinic_settings.agent_phone_number IS
  'Vaidhyaa-assigned Sarvam inbound phone number in E.164 format.';
