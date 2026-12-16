import { Body, Controller, Inject, Param, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

import {
  AppError,
  voiceCallEventSchema,
  voiceIncomingCallSchema,
  voiceRecordingReadySchema,
  voiceTranscriptTurnSchema,
} from '@vaidya/shared';

import { IntegrationClient } from '../../common/decorators/integration-client.decorator';
import { integrationClinicIds } from '../../common/guards/integration-token.guard';

import { VoiceCallSessionServiceImpl } from './voice-call-session.service';

@IntegrationClient('voice')
@Controller('voice/calls')
export class VoiceController {
  constructor(
    @Inject(VoiceCallSessionServiceImpl)
    private readonly voiceCallSession: VoiceCallSessionServiceImpl,
  ) {}

  @Post('incoming')
  async incoming(@Body() body: unknown, @Req() request: FastifyRequest) {
    const parsed = voiceIncomingCallSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid incoming voice call payload.');
    }

    const result = await this.voiceCallSession.handleIncomingCall(
      parsed.data,
      integrationClinicIds(request),
    );
    return result;
  }

  @Post(':callId/transcript-turn')
  async transcriptTurn(
    @Param('callId') callId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    const parsed = voiceTranscriptTurnSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid voice transcript turn payload.');
    }

    return this.voiceCallSession.processTranscriptTurn(
      callId,
      parsed.data,
      integrationClinicIds(request),
    );
  }

  @Post(':callId/events')
  async callEvent(
    @Param('callId') callId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    const parsed = voiceCallEventSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid voice call event payload.');
    }

    return this.voiceCallSession.processCallEvent(
      callId,
      parsed.data,
      integrationClinicIds(request),
    );
  }

  @Post(':callId/recording-ready')
  async recordingReady(
    @Param('callId') callId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    const parsed = voiceRecordingReadySchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid recording-ready payload.');
    }

    return this.voiceCallSession.handleRecordingReady(
      callId,
      parsed.data,
      integrationClinicIds(request),
    );
  }
}
