-- Remove only automatically captured reads, navigation and tab-local actions.
-- Saved changes, sign-in/sign-out records and historical manual entries remain.
BEGIN;
-- Prevent an older deployment from inserting another duplicate between cleanup
-- and index creation. Reading the log remains available during this migration.
LOCK TABLE public.portal_activity_logs IN SHARE ROW EXCLUSIVE MODE;

DELETE FROM public.portal_activity_logs
WHERE source = 'automatic'
  AND action IN (
    'portal_page_viewed',
    'patient_history_viewed',
    'patient_history_searched',
    'appointment_viewed',
    'call_viewed',
    'inbox_item_viewed',
    'consultation_started',
    'consultation_skipped',
    'consultation_draft_saved'
  );

-- A retried sign-in request must not create a duplicate activity entry.
-- If the API was deployed first, retain the earliest entry for each exact
-- request scope. Different actual sign-ins have different target request IDs.
DELETE FROM public.portal_activity_logs AS duplicate
USING (
  SELECT id, row_number() OVER (
    PARTITION BY clinic_id, actor_user_id, actor_role, action, target_type, target_id
    ORDER BY created_at, id
  ) AS request_position
  FROM public.portal_activity_logs
  WHERE source = 'automatic'
    AND action = 'portal_signed_in'
    AND target_type = 'auth_request'
    AND target_id IS NOT NULL
) AS ranked
WHERE duplicate.id = ranked.id AND ranked.request_position > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_portal_activity_logs_auth_request_unique
  ON public.portal_activity_logs (clinic_id, actor_user_id, actor_role, action, target_type, target_id)
  WHERE source = 'automatic'
    AND action = 'portal_signed_in'
    AND target_type = 'auth_request'
    AND target_id IS NOT NULL;

-- Apply the policy to every writer, including an older deployment using the
-- doctor compatibility view. Suppress obsolete inserts without changing any
-- historical manual rows or rejecting unrelated clinical/configuration saves.
CREATE OR REPLACE FUNCTION public.enforce_portal_activity_saved_changes()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source = 'manual' OR NEW.action = 'manual_activity_added' OR NEW.action IN (
    'portal_page_viewed',
    'patient_history_viewed',
    'patient_history_searched',
    'appointment_viewed',
    'call_viewed',
    'inbox_item_viewed',
    'consultation_started',
    'consultation_skipped',
    'consultation_draft_saved'
  ) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS portal_activity_logs_saved_changes_only ON public.portal_activity_logs;
CREATE TRIGGER portal_activity_logs_saved_changes_only
  BEFORE INSERT ON public.portal_activity_logs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_portal_activity_saved_changes();

COMMIT;
