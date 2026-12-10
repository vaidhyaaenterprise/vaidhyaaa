import { Test } from '@nestjs/testing';
import { parseApiEnv } from '@vaidya/config';
import { describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module';
import { API_ENV } from '../src/config/api-config.module';
import { DATABASE_CONNECTION } from '../src/modules/database/database.module';
import { EmailService } from '../src/modules/email/email.service';
import { NotificationDeliveryService } from '../src/modules/notification/notification-delivery.service';
import { AppointmentWhatsAppService } from '../src/modules/notification/appointment-whatsapp.service';
import { NotificationSchedulerService } from '../src/modules/notification/notification-scheduler.service';
import { AppAnnouncementsService } from '../src/modules/notification/app-announcements.service';
import { UserManagementEmailService } from '../src/modules/notification/user-management-email.service';
import { PortalMajorUpdateService } from '../src/modules/notification/portal-major-update.service';
import { PortalMajorUpdateInterceptor } from '../src/modules/notification/portal-major-update.interceptor';

describe('application email module wiring', () => {
  it.each(['BREVO_API_KEY', 'Brevo_apikey'])(
    'resolves verification and notification email services with %s',
    async (keyName) => {
      const env = parseApiEnv({
        NODE_ENV: 'test',
        APP_ENV: 'local',
        AUTH_MODE: 'dev',
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/vaidya_test',
        JWT_SECRET: 'email-wiring-test-secret',
        [keyName]: 'fake-api-key',
        EMAIL_FROM: 'Vaidhyaa <sender@example.test>',
      });
      const app = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(API_ENV)
        .useValue(env)
        .overrideProvider(DATABASE_CONNECTION)
        .useValue({ db: {}, client: { end: async () => undefined } })
        .compile();
      try {
        expect(app.get(EmailService).providerConfigured).toBe(true);
        expect(app.get(NotificationDeliveryService)).toBeInstanceOf(NotificationDeliveryService);
        expect(app.get(AppointmentWhatsAppService)).toBeInstanceOf(AppointmentWhatsAppService);
        expect(app.get(NotificationSchedulerService)).toBeInstanceOf(NotificationSchedulerService);
        expect(app.get(AppAnnouncementsService)).toBeInstanceOf(AppAnnouncementsService);
        expect(app.get(UserManagementEmailService)).toBeInstanceOf(UserManagementEmailService);
        expect(() => app.get(PortalMajorUpdateService)).toThrow();
        expect(() => app.get(PortalMajorUpdateInterceptor)).toThrow();
      } finally {
        await app.close();
      }
    },
  );
});
