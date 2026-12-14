-- Keep provider caller identity separate from the contact number collected
-- during booking. Existing call history remains readable.
ALTER TABLE public.conversation_sessions
  ADD COLUMN IF NOT EXISTS verified_caller_phone text;
