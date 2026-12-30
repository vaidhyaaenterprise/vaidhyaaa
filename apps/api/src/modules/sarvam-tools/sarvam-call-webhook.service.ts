import { Inject, Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

import type { ApiEnv } from '@vaidya/config';
import { createRepositories, type DatabaseConnection } from '@vaidya/db';
import { AppError, CALL_HISTORY_RETENTION_DAYS, timestamptzSchema } from '@vaidya/shared';
import { API_ENV } from '../../config/api-config.module';
import { scheduleBackgroundWork } from '../../common/jobs/background-work';
import { ClinicAgentDeploymentService } from '../clinic-setup/clinic-agent-deployment.service';
import { DATABASE_CONNECTION } from '../database/database.module';
import { SARVAM_INTERACTION_ID_PATTERN } from './sarvam-tool-headers';

const SIGNATURE_WINDOW_SECONDS = 5 * 60;
const DAY_MS = 86_400_000;

const sarvamCallSchema = z.object({
  deployment_id: z
    .string()
    .min(1)
    .max(256)
    .regex(/^[^\s\p{Cc}]+$/u),
  interaction_id: z.string().regex(SARVAM_INTERACTION_ID_PATTERN),
  start_datetime: timestamptzSchema.nullish(),
  end_datetime: timestamptzSchema.nullish(),
  interaction_transcript: z
    .array(
      z.object({
        role: z.enum(['agent', 'user']),
        en_text: z.string(),
        indic_text: z.string().nullish(),
      }),
    )
    .nullish(),
});

function verifySignature(
  secret: string,
  rawBody: Buffer | undefined,
  signature: unknown,
  timestamp: unknown,
) {
  if (
    !rawBody ||
    typeof signature !== 'string' ||
    !/^sha256=[0-9a-f]{64}$/i.test(signature) ||
    typeof timestamp !== 'string' ||
    !/^\d{1,12}$/.test(timestamp) ||
    Math.abs(Date.now() / 1_000 - Number(timestamp)) > SIGNATURE_WINDOW_SECONDS
  ) {
    return false;
  }

  const expected = createHmac('sha256', secret)
    .update(timestamp)
    .update('.')
    .update(rawBody)
    .digest();
  return timingSafeEqual(expected, Buffer.from(signature.slice('sha256='.length), 'hex'));
}

@Injectable()
export class SarvamCallWebhookService {
  private readonly repos;
  private readonly logger = new Logger(SarvamCallWebhookService.name);

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(ClinicAgentDeploymentService)
    private readonly agentDeployment: ClinicAgentDeploymentService,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async receive(input: {
    rawBody?: Buffer | undefined;
    body: unknown;
    signature: unknown;
    timestamp: unknown;
  }) {
    const {
      SARVAM_WEBHOOK_SIGNING_SECRET: secret,
      sarvam_org_id: org,
      sarvam_workspace_id: workspace,
    } = this.env;
    if (!secret || !org || !workspace) {
      throw new AppError('PROVIDER_FAILURE', 'Sarvam call webhook is not configured.');
    }
    if (!verifySignature(secret, input.rawBody, input.signature, input.timestamp)) {
      throw new AppError('UNAUTHORIZED', 'Invalid Sarvam webhook signature.');
    }

    const parsed = sarvamCallSchema.safeParse(input.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid Sarvam call completion payload.');
    }
    const { deployment_id, interaction_id, interaction_transcript, start_datetime, end_datetime } =
      parsed.data;
    const clinic = await this.repos.sarvamDeployments.findClinicForDeployment(
      org,
      workspace,
      deployment_id,
    );
    if (!clinic) throw new AppError('NOT_FOUND', 'Sarvam deployment is not linked to a clinic.');

    scheduleBackgroundWork(async () => {
      try {
        await this.agentDeployment.syncVoiceUsage(clinic.id, true);
      } catch {
        this.logger.warn('Could not refresh the clinic voice usage after a Sarvam call.');
      }
    });

    const turns = (interaction_transcript ?? []).flatMap((turn, turnIndex) => {
      const transcriptText =
        turn.indic_text?.replaceAll('\u0000', '').trim() ||
        turn.en_text.replaceAll('\u0000', '').trim();
      return transcriptText
        ? [
            {
              turnIndex,
              transcriptText,
              speaker: turn.role === 'agent' ? 'assistant' : 'patient',
            } as const,
          ]
        : [];
    });
    if (turns.length === 0) return { received: true };

    await this.repos.voice.withSarvamInteraction(clinic.id, interaction_id, async (tx) => {
      const { voice, conversationSessions } = createRepositories(tx);
      const [session] = await conversationSessions.findBySarvamInteractionId(
        clinic.id,
        interaction_id,
      );
      const [existing] = await voice.findSarvamCall(clinic.id, interaction_id, session?.id);
      if (existing && (await voice.hasSarvamTranscript(clinic.id, existing.id))) return;

      const retentionDays = Math.min(
        clinic.transcriptRetentionDays ?? this.env.DEFAULT_TRANSCRIPT_RETENTION_DAYS,
        CALL_HISTORY_RETENTION_DAYS,
      );
      const callEndedAt = end_datetime ?? start_datetime;
      const now = Date.now();
      const reference = callEndedAt
        ? Date.parse(callEndedAt)
        : (existing?.createdAt.getTime() ?? now);
      const expiresAt = new Date(
        Math.min(
          Math.min(reference, now) + retentionDays * DAY_MS,
          existing?.transcriptExpiresAt?.getTime() ?? Number.POSITIVE_INFINITY,
        ),
      );
      if (expiresAt.getTime() <= now) return;

      const link = {
        clinicId: clinic.id,
        sarvamInteractionId: interaction_id,
        transcriptExpiresAt: expiresAt,
        ...(session && !existing?.sessionId ? { sessionId: session.id } : {}),
      };
      const [call] = existing
        ? await voice.updateCall(clinic.id, existing.id, link)
        : await voice.createCall(link);
      if (!call) throw new AppError('INTERNAL_ERROR', 'Could not attach the call transcript.');

      await voice.insertSarvamTranscript(
        turns.map((turn) => ({ ...turn, clinicId: clinic.id, callId: call.id })),
      );
    });
    return { received: true };
  }
}
