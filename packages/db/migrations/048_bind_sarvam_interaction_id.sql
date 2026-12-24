ALTER TABLE public.conversation_sessions
  ADD COLUMN IF NOT EXISTS sarvam_interaction_id text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversation_sessions_sarvam_interaction
  ON public.conversation_sessions (clinic_id, sarvam_interaction_id)
  WHERE sarvam_interaction_id IS NOT NULL;
