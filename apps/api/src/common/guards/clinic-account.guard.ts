import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DatabaseService } from '@vaidya/db';
import { AppError, type AuthContext, uuidSchema } from '@vaidya/shared';

import { AUTH_CONTEXT_KEY } from './auth.guard';
import { CLINIC_SCOPED_KEY } from '../decorators/clinic-scoped.decorator';

@Injectable()
export class ClinicAccountGuard implements CanActivate {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      params?: { clinicId?: string };
      [AUTH_CONTEXT_KEY]?: AuthContext;
    }>();
    // Clinic users are already checked against active memberships when authorizing.
    // Platform and support identities bypass membership checks on scoped routes.
    const auth = request[AUTH_CONTEXT_KEY];
    if (!auth?.platformRole) return true;
    const clinicScoped = this.reflector.getAllAndOverride<boolean>(CLINIC_SCOPED_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const clinicId = request.params?.clinicId ?? (clinicScoped ? auth.clinicId : undefined);
    if (
      clinicId &&
      uuidSchema.safeParse(clinicId).success &&
      (await this.db.isClinicDeleted(clinicId))
    ) {
      throw new AppError('CLINIC_NOT_FOUND', 'Clinic not found.');
    }
    return true;
  }
}
