import { Body, Controller, Get, Inject, Param, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

import {
  AppError,
  createConversationSessionSchema,
  sendConversationMessageSchema,
} from '@vaidya/shared';

import { IntegrationClient } from '../../common/decorators/integration-client.decorator';
import {
  assertIntegrationClinic,
  integrationClinicIds,
} from '../../common/guards/integration-token.guard';

import { ConversationService } from './conversation.service';

@IntegrationClient('conversations')
@Controller('conversations')
export class ConversationController {
  constructor(
    @Inject(ConversationService) private readonly conversationService: ConversationService,
  ) {}

  @Post()
  async createSession(@Body() body: unknown, @Req() request: FastifyRequest) {
    const parsed = createConversationSessionSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid conversation session payload.');
    }

    assertIntegrationClinic(parsed.data.clinic_id, integrationClinicIds(request));
    const session = await this.conversationService.createSession(parsed.data);
    return { session };
  }

  @Get(':sessionId')
  getSession(@Param('sessionId') sessionId: string, @Req() request: FastifyRequest) {
    return this.conversationService.getSession(sessionId, integrationClinicIds(request));
  }

  @Post(':sessionId/messages')
  async sendMessage(
    @Param('sessionId') sessionId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    const parsed = sendConversationMessageSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid conversation message payload.');
    }

    return this.conversationService.sendMessage(
      sessionId,
      parsed.data,
      integrationClinicIds(request),
    );
  }
}
