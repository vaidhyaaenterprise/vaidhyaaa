import { pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { clinics } from './clinics';

export const SARVAM_DEPLOYMENT_STATES = [
  'not_created',
  'creating',
  'active',
  'paused',
  'pausing',
  'resuming',
  'uncertain',
] as const;
export type SarvamDeploymentState = (typeof SARVAM_DEPLOYMENT_STATES)[number];

/** Remote identity is durable; operations are owned by expiring CAS tokens. */
export const clinicAgentDeployments = pgTable(
  'clinic_agent_deployments',
  {
    clinicId: uuid('clinic_id')
      .primaryKey()
      .references(() => clinics.id, { onDelete: 'restrict' }),
    deploymentId: text('deployment_id'),
    orgId: text('org_id').notNull(),
    workspaceId: text('workspace_id').notNull(),
    state: text('state').$type<SarvamDeploymentState>().notNull().default('not_created'),
    operationToken: uuid('operation_token'),
    operationExpiresAt: timestamp('operation_expires_at', { withTimezone: true }),
    lastErrorCode: text('last_error_code'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    deploymentIdentityUnique: unique('clinic_agent_deployments_remote_identity_key').on(
      table.orgId,
      table.workspaceId,
      table.deploymentId,
    ),
  }),
).enableRLS();
