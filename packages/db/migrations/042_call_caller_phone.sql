-- Ensure the caller ID source exists when applying this migration to an older database.
ALTER TABLE public.conversation_sessions
  ADD COLUMN IF NOT EXISTS verified_caller_phone text;

ALTER TABLE public.calls ADD COLUMN IF NOT EXISTS caller_phone text;

UPDATE public.calls AS call_record
SET caller_phone = source_session.verified_caller_phone
FROM public.conversation_sessions AS source_session
WHERE call_record.clinic_id = source_session.clinic_id
  AND call_record.session_id = source_session.id
  AND source_session.channel = 'voice_call'
  AND nullif(btrim(source_session.verified_caller_phone), '') IS NOT NULL
  AND call_record.caller_phone IS NULL;
