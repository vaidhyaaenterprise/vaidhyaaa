import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  ADAPTER_TOKENS,
  AppError,
  type MessagingProvider,
  type NotificationProvider,
  type NotificationSendInput,
} from '@vaidya/shared';

/** Use the selected messaging provider rather than injecting the test adapter directly. */
@Injectable()
export class MessagingNotificationProviderAdapter implements NotificationProvider {
  constructor(
    @Inject(ADAPTER_TOKENS.MessagingProvider) private readonly messaging: MessagingProvider,
  ) {}
  async send(input: NotificationSendInput): Promise<{ providerMessageId: string }> {
    const message = {
      recipient: input.recipient,
      templateKey: input.templateKey,
      payload: input.payload,
    };
    if (input.channel === 'whatsapp') return this.messaging.sendWhatsApp(message);
    if (input.channel === 'sms') return this.messaging.sendSms(message);
    if (input.channel === 'dashboard') return { providerMessageId: `dashboard_${randomUUID()}` };
    throw new AppError(
      'VALIDATION_ERROR',
      'This notification channel requires its configured delivery service.',
    );
  }
}
