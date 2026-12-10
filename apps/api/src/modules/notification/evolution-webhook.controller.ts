import { Body, Controller, Headers, HttpCode, Inject, Post } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import {
  EvolutionWebhookService,
  EVOLUTION_WEBHOOK_SECRET_HEADER,
} from './evolution-webhook.service';

@Controller('webhooks/evolution')
export class EvolutionWebhookController {
  constructor(@Inject(EvolutionWebhookService) private readonly webhook: EvolutionWebhookService) {}

  @Post()
  @HttpCode(200)
  @Public()
  receive(@Body() body: unknown, @Headers(EVOLUTION_WEBHOOK_SECRET_HEADER) secret?: string) {
    return this.webhook.handle(body, secret);
  }
}
