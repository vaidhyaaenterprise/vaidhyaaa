import { Inject, Injectable } from '@nestjs/common';
import { DatabaseService } from '@vaidya/db';
import { type JobHandler, type JobRegistry } from '@vaidya/shared';

@Injectable()
export class JobRegistryService implements JobRegistry {
  private readonly handlers = new Map<string, JobHandler>();

  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  register(jobType: string, handler: JobHandler): void {
    this.handlers.set(jobType, async (payload, context) => {
      const clinicId = typeof payload.clinic_id === 'string' ? payload.clinic_id : context.clinicId;
      if (clinicId && (await this.db.isClinicDeleted(clinicId))) return;
      await handler(payload, context);
    });
  }

  getHandler(jobType: string): JobHandler | undefined {
    return this.handlers.get(jobType);
  }

  getRegisteredJobTypes(): string[] {
    return [...this.handlers.keys()];
  }
}
