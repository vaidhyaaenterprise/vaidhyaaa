CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_appointments_clinic_created_at
  ON appointment_requests (clinic_id, created_at);
