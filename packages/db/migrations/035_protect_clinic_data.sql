-- The Nest API is the access boundary for these application-owned relations.
-- Keep its direct database connection working through the owning server role.
DO $$
DECLARE
  relation_name text;
  relation_kind "char";
  data_api_role text;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY[
    'clinics', 'clinic_settings', 'clinic_onboarding_checklist', 'clinic_telephony_settings',
    'users', 'clinic_users', 'otp_challenges', 'otp_tokens', 'subscription_plans',
    'clinic_subscriptions', 'clinic_usage_monthly', 'subscription_events',
    'supported_languages', 'clinic_languages', 'message_templates', 'language_packs',
    'doctors', 'clinic_services', 'doctor_services', 'doctor_service_booking_rules',
    'clinic_hours', 'clinic_holidays', 'clinic_holiday_doctors', 'doctor_schedules',
    'doctor_blocked_slots', 'generated_slot_batches', 'appointment_slots', 'slot_holds',
    'patients', 'appointment_requests', 'appointment_action_requests', 'appointment_events',
    'patient_visits', 'conversation_sessions', 'conversation_messages', 'message_idempotency_keys',
    'calls', 'call_transcripts', 'callback_requests', 'emergency_incidents', 'knowledge_files',
    'clinic_knowledge_base', 'clinic_knowledge_translations', 'clinic_knowledge_sections',
    'notification_events', 'audit_logs', 'background_jobs', 'nlu_review_items',
    'reviewed_examples', 'hospitals', 'doctor_working_hours', 'doctor_leaves',
    'blocked_dates', 'slot_generation_logs', 'doctor_activity_logs', 'portal_activity_logs',
    'whatsapp_notification_preferences', 'whatsapp_announcements', 'whatsapp_announcement_recipients',
    'whatsapp_provider_receipts', 'whatsapp_appointment_notification_policies',
    'clinic_agent_deployments', 'vaidya_schema_migrations'
  ] LOOP
    SELECT relkind INTO relation_kind
    FROM pg_class
    WHERE oid = to_regclass(format('public.%I', relation_name));
    IF relation_kind IS NULL THEN
      CONTINUE;
    END IF;
    IF relation_kind IN ('r', 'p') THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', relation_name);
    END IF;
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', relation_name);
    FOREACH data_api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF to_regrole(data_api_role) IS NOT NULL THEN
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', relation_name, data_api_role);
      END IF;
    END LOOP;
  END LOOP;

  -- The browser refreshes Knowledge Base through authenticated API requests.
  IF EXISTS (
    SELECT 1 FROM pg_publication_rel AS membership
    JOIN pg_publication AS publication ON publication.oid = membership.prpubid
    WHERE publication.pubname = 'supabase_realtime'
      AND membership.prrelid = 'public.clinic_knowledge_base'::regclass
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.clinic_knowledge_base;
  END IF;
END
$$;

-- Keep historical records intact while requiring valid bounds on new writes.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.appointment_slots'::regclass
      AND conname = 'appointment_slots_time_order_check'
  ) THEN
    ALTER TABLE public.appointment_slots ADD CONSTRAINT appointment_slots_time_order_check
      CHECK (end_time > start_time) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.appointment_requests'::regclass
      AND conname = 'appointment_requests_time_order_check'
  ) THEN
    ALTER TABLE public.appointment_requests ADD CONSTRAINT appointment_requests_time_order_check
      CHECK (appointment_end > appointment_start) NOT VALID;
  END IF;
END
$$;
