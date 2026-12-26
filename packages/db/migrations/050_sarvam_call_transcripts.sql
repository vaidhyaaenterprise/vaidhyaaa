ALTER TABLE public.calls
  ADD COLUMN IF NOT EXISTS sarvam_interaction_id text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_calls_clinic_sarvam_interaction
  ON public.calls (clinic_id, sarvam_interaction_id)
  WHERE sarvam_interaction_id IS NOT NULL;

ALTER TABLE public.call_transcripts
  ADD COLUMN IF NOT EXISTS turn_index integer;

CREATE UNIQUE INDEX IF NOT EXISTS idx_call_transcripts_ordered_turn
  ON public.call_transcripts (clinic_id, call_id, turn_index)
  WHERE turn_index IS NOT NULL;
