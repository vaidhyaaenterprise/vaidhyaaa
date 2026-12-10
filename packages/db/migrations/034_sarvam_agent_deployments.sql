-- Server-owned deployment identity and operation leases. Never store API keys,
-- prompts, credentials or provider response bodies in this table.
CREATE TABLE IF NOT EXISTS clinic_agent_deployments (
  clinic_id uuid PRIMARY KEY REFERENCES clinics(id) ON DELETE RESTRICT,
  deployment_id text CHECK (deployment_id IS NULL OR length(btrim(deployment_id)) > 0),
  org_id text NOT NULL CHECK (length(btrim(org_id)) > 0),
  workspace_id text NOT NULL CHECK (length(btrim(workspace_id)) > 0),
  state text NOT NULL DEFAULT 'not_created' CHECK (
    state IN ('not_created', 'creating', 'active', 'paused', 'pausing', 'resuming', 'uncertain')
  ),
  operation_token uuid,
  operation_expires_at timestamptz,
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT clinic_agent_deployments_lease_pair_check CHECK (
    (operation_token IS NULL) = (operation_expires_at IS NULL)
  )
);

-- NULL identities do not conflict; a known deployment must belong to one clinic.
CREATE UNIQUE INDEX IF NOT EXISTS clinic_agent_deployments_remote_identity_key
  ON clinic_agent_deployments (org_id, workspace_id, deployment_id);

ALTER TABLE clinic_agent_deployments ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE clinic_agent_deployments IS
  'Backend-only Sarvam deployment identity; token-guarded leases prevent duplicate creation and stale updates.';
