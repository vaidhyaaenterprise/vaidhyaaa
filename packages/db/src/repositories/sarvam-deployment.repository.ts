import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '../client';
import { clinicAgentDeployments, clinics, clinicSettings } from '../schema';

export type SarvamDeploymentRow = typeof clinicAgentDeployments.$inferSelect;
export type SarvamDeploymentOperation = 'create' | 'pause' | 'resume';
export type SarvamDeploymentClaim = {
  clinicId: string;
  orgId: string;
  workspaceId: string;
  operation: SarvamDeploymentOperation;
  token: string;
  expiresAt: Date;
};

const selection = sql`
  clinic_id AS "clinicId", deployment_id AS "deploymentId", org_id AS "orgId",
  workspace_id AS "workspaceId", state, operation_token AS "operationToken",
  operation_expires_at AS "operationExpiresAt", last_error_code AS "lastErrorCode",
  created_at AS "createdAt", updated_at AS "updatedAt"
`;

function first(rows: readonly SarvamDeploymentRow[]): SarvamDeploymentRow | null {
  const row = rows[0];
  if (!row) return null;
  // Raw SQL bypasses Drizzle's column decoders. Keep the public row contract
  // stable for both postgres.js Date values and timestamp strings in adapters.
  return {
    ...row,
    operationExpiresAt: row.operationExpiresAt ? new Date(row.operationExpiresAt) : null,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}

export class SarvamDeploymentRepository {
  constructor(private readonly db: Database) {}

  async find(clinicId: string): Promise<SarvamDeploymentRow | null> {
    return first(
      await this.db.execute<SarvamDeploymentRow>(sql`
      SELECT ${selection} FROM clinic_agent_deployments WHERE clinic_id = ${clinicId}::uuid LIMIT 1
    `),
    );
  }

  async findClinicForDeployment(orgId: string, workspaceId: string, deploymentId: string) {
    const [clinic] = await this.db
      .select({
        id: clinicAgentDeployments.clinicId,
        transcriptRetentionDays: clinicSettings.transcriptRetentionDays,
      })
      .from(clinicAgentDeployments)
      .innerJoin(clinics, eq(clinics.id, clinicAgentDeployments.clinicId))
      .leftJoin(clinicSettings, eq(clinicSettings.clinicId, clinics.id))
      .where(
        and(
          eq(clinicAgentDeployments.orgId, orgId),
          eq(clinicAgentDeployments.workspaceId, workspaceId),
          eq(clinicAgentDeployments.deploymentId, deploymentId),
          eq(clinics.active, true),
          isNull(clinics.deletedAt),
        ),
      )
      .limit(1);
    return clinic;
  }

  async claim(input: SarvamDeploymentClaim): Promise<SarvamDeploymentRow | null> {
    if (input.operation === 'create') {
      // No read-before-write race: the primary key and ON CONFLICT predicate
      // arbitrate competing first requests. A timed-out create without an ID
      // deliberately remains blocked, even after its operation lease expires.
      return first(
        await this.db.execute<SarvamDeploymentRow>(sql`
        INSERT INTO clinic_agent_deployments AS deployment
          (clinic_id, org_id, workspace_id, state, operation_token, operation_expires_at)
        VALUES (${input.clinicId}::uuid, ${input.orgId}, ${input.workspaceId}, 'creating',
          ${input.token}::uuid, ${input.expiresAt.toISOString()}::timestamptz)
        ON CONFLICT (clinic_id) DO UPDATE SET
          org_id = EXCLUDED.org_id, workspace_id = EXCLUDED.workspace_id,
          state = 'creating', operation_token = EXCLUDED.operation_token,
          operation_expires_at = EXCLUDED.operation_expires_at,
          last_error_code = NULL, updated_at = now()
        WHERE deployment.deployment_id IS NULL AND deployment.state = 'not_created'
          AND (deployment.operation_token IS NULL OR deployment.operation_expires_at <= now())
        RETURNING ${selection}
      `),
      );
    }
    const state = input.operation === 'pause' ? 'pausing' : 'resuming';
    // Known identities can safely reconcile status after an expired/uncertain
    // request. Replacing the token invalidates every late write by its old owner.
    return first(
      await this.db.execute<SarvamDeploymentRow>(sql`
      UPDATE clinic_agent_deployments SET state = ${state}, operation_token = ${input.token}::uuid,
        operation_expires_at = ${input.expiresAt.toISOString()}::timestamptz,
        last_error_code = NULL, updated_at = now()
      WHERE clinic_id = ${input.clinicId}::uuid AND org_id = ${input.orgId}
        AND workspace_id = ${input.workspaceId} AND deployment_id IS NOT NULL
        AND (operation_token IS NULL OR operation_expires_at <= now())
      RETURNING ${selection}
    `),
    );
  }

  async recordCreated(input: {
    clinicId: string;
    token: string;
    deploymentId: string;
  }): Promise<SarvamDeploymentRow | null> {
    return first(
      await this.db.execute<SarvamDeploymentRow>(sql`
      UPDATE clinic_agent_deployments SET deployment_id = ${input.deploymentId}, updated_at = now()
      WHERE clinic_id = ${input.clinicId}::uuid AND operation_token = ${input.token}::uuid
        AND state = 'creating' AND (deployment_id IS NULL OR deployment_id = ${input.deploymentId})
      RETURNING ${selection}
    `),
    );
  }

  async complete(
    input: { clinicId: string; token: string; state: 'active' | 'paused' },
    db: Database = this.db,
  ): Promise<SarvamDeploymentRow | null> {
    return first(
      await db.execute<SarvamDeploymentRow>(sql`
      UPDATE clinic_agent_deployments SET state = ${input.state}, operation_token = NULL,
        operation_expires_at = NULL, last_error_code = NULL, updated_at = now()
      WHERE clinic_id = ${input.clinicId}::uuid AND operation_token = ${input.token}::uuid
        AND deployment_id IS NOT NULL AND state IN ('creating', 'pausing', 'resuming')
      RETURNING ${selection}
    `),
    );
  }

  async fail(input: {
    clinicId: string;
    token: string;
    uncertain: boolean;
    reason: string;
    previousState: 'not_created' | 'active' | 'paused';
  }): Promise<SarvamDeploymentRow | null> {
    const reason = /^[a-z][a-z0-9_]{0,79}$/i.test(input.reason) ? input.reason : 'operation_failed';
    return first(
      await this.db.execute<SarvamDeploymentRow>(sql`
      UPDATE clinic_agent_deployments SET state = ${input.uncertain ? 'uncertain' : input.previousState},
        operation_token = NULL, operation_expires_at = NULL, last_error_code = ${reason}, updated_at = now()
      WHERE clinic_id = ${input.clinicId}::uuid AND operation_token = ${input.token}::uuid
        AND state IN ('creating', 'pausing', 'resuming')
      RETURNING ${selection}
    `),
    );
  }
}
