import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Inject,
  Post,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

import { Public } from '../../common/decorators/public.decorator';
import { SarvamCallWebhookService } from './sarvam-call-webhook.service';

@Controller('webhooks/sarvam')
export class SarvamCallWebhookController {
  constructor(
    @Inject(SarvamCallWebhookService) private readonly webhook: SarvamCallWebhookService,
  ) {}

  @Post('call-completed')
  @Public()
  @HttpCode(200)
  receive(
    @Req() request: RawBodyRequest<FastifyRequest>,
    @Body() body: unknown,
    @Headers('sarvam-signature') signature: unknown,
    @Headers('sarvam-timestamp') timestamp: unknown,
  ) {
    return this.webhook.receive({ rawBody: request.rawBody, body, signature, timestamp });
  }
}
