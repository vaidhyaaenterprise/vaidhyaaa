ALTER TABLE clinics
  ADD COLUMN deleted_at timestamptz,
  ADD COLUMN deleted_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD CONSTRAINT clinics_deleted_account_inactive_check
    CHECK (deleted_at IS NULL OR active = false);
