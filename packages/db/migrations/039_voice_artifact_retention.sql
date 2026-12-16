-- Support voice artifact expiry without removing conversation source references.
CREATE INDEX IF NOT EXISTS idx_calls_clinic_session
  ON calls (clinic_id, session_id) WHERE session_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_message_idempotency_keys_clinic_session
  ON message_idempotency_keys (clinic_id, session_id) WHERE session_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_voice_conversation_sessions_created
  ON conversation_sessions (created_at, clinic_id, id) WHERE channel = 'voice_call';

CREATE INDEX IF NOT EXISTS idx_audit_logs_agent_session
  ON audit_logs (clinic_id, (event_data_json->>'session_id'))
  WHERE actor_type = 'agent' AND source IN ('conversation_orchestrator', 'receptionist_agent');
