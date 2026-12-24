import { Controller, Get, Headers, Inject } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import {
  APPOINTMENT_DAY_BEFORE_REMINDER_HOURS,
  APPOINTMENT_REMINDER_HOURS,
  AppError,
} from '@vaidya/shared';

import { Public } from '../../common/decorators/public.decorator';
import { NotificationSchedulerService } from './notification-scheduler.service';

@Controller('internal/jobs/notifications')
export class NotificationSchedulerController {
  constructor(
    @Inject(NotificationSchedulerService) private readonly scheduler: NotificationSchedulerService,
  ) {}

  @Get()
  @Public()
  run(@Headers('authorization') authorization?: string) {
    const expected = process.env.CRON_SECRET ? `Bearer ${process.env.CRON_SECRET}` : '';
    if (
      !expected ||
      !authorization ||
      Buffer.byteLength(authorization) !== Buffer.byteLength(expected) ||
      !timingSafeEqual(Buffer.from(authorization), Buffer.from(expected))
    ) {
      throw new AppError('UNAUTHORIZED', 'A valid cron secret is required.');
    }
    return this.scheduler.run().then((result) => ({
      ...result,
      reminderLeadHours: APPOINTMENT_REMINDER_HOURS,
      dayBeforeReminderLeadHours: APPOINTMENT_DAY_BEFORE_REMINDER_HOURS,
    }));
  }
}
