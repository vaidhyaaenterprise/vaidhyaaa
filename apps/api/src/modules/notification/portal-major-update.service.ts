import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { createRepositories, type DatabaseConnection, type Repositories } from '@vaidya/db';
import type { AuthContext } from '@vaidya/shared';
import { z } from 'zod';

import { DATABASE_CONNECTION } from '../database/database.module';
import { EmailService } from '../email/email.service';
import { NotificationOutboxService } from './notification-outbox.service';

// Deliberately excludes reads, previews, authentication and patient/clinical data.
const MAJOR_UPDATES: Record<string, Record<string, string>> = {
  ClinicProfileController: { patchProfile: 'Clinic details were updated.' },
  ClinicSettingsController: { patchSettings: 'Clinic settings were updated.' },
  DoctorsController: {
    createDoctor: 'A doctor was added.',
    updateDoctor: 'Doctor details were updated.',
    linkDoctorLogin: 'A doctor login was linked.',
  },
  ClinicUsersController: {
    inviteUser: 'A clinic user was invited.',
    createLogin: 'A portal login was created.',
    updateLogin: 'A portal login was updated.',
    revokeLogin: 'A portal login was removed.',
    disableUser: 'A portal login was disabled.',
    enableUser: 'A portal login was enabled.',
  },
  ClinicUsersLegacyController: {
    inviteUser: 'A clinic user was invited.',
    disableUser: 'A portal login was disabled.',
    enableUser: 'A portal login was enabled.',
  },
  ClinicClinicalController: {
    replaceHours: 'Clinic working hours were updated.',
    replaceAllDoctorSchedules: 'Working hours for all doctors were updated.',
    replaceDoctorSchedules: 'Doctor working hours were updated.',
    createHoliday: 'A holiday was added.',
    patchHoliday: 'A holiday was updated.',
    patchBookingRule: 'Booking rules were updated.',
    patchDoctorService: 'A doctor service assignment or fee was updated.',
    createDoctorService: 'A service was assigned to a doctor.',
  },
};

export function portalMajorUpdateSummary(controller: string, handler: string): string | null {
  if (!Object.hasOwn(MAJOR_UPDATES, controller)) return null;
  const handlers = MAJOR_UPDATES[controller]!;
  return Object.hasOwn(handlers, handler) ? handlers[handler]! : null;
}

export type PortalMajorUpdateInput = {
  auth: AuthContext;
  clinicId: string;
  requestId: string;
  controller: string;
  handler: string;
};

const emailSchema = z.string().email().max(254);

@Injectable()
export class PortalMajorUpdateService {
  private readonly repos: Repositories;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(EmailService) private readonly email: EmailService,
    @Inject(NotificationOutboxService) private readonly outbox: NotificationOutboxService,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async enqueue(input: PortalMajorUpdateInput): Promise<void> {
    const { auth, clinicId, controller, handler, requestId } = input;
    const summary = portalMajorUpdateSummary(controller, handler);
    if (
      !this.email.providerConfigured ||
      !summary ||
      !auth.userId ||
      !auth.clinicId ||
      auth.clinicId !== clinicId ||
      !['clinic_admin', 'doctor'].includes(auth.clinicRole ?? '') ||
      !requestId.trim()
    )
      return;

    const [[clinic], rows] = await Promise.all([
      this.repos.clinics.findClinicById(clinicId),
      this.repos.auth.listClinicUsers(clinicId),
    ]);
    if (!clinic || clinic.id !== clinicId) return;

    const activeMembers = rows.filter(
      ({ membership, user }) =>
        membership.clinicId === clinicId &&
        membership.userId === user.id &&
        membership.active &&
        membership.deletedAt === null &&
        user.active,
    );
    const actor = activeMembers.find(
      ({ membership, user }) =>
        user.id === auth.userId &&
        membership.role === auth.clinicRole &&
        (auth.clinicRole !== 'doctor' || membership.doctorId === auth.doctorId),
    );
    if (!actor) return;

    const recipients = new Set<string>();
    for (const { membership, user } of activeMembers) {
      if (membership.role !== 'clinic_admin') continue;
      const address = user.email?.trim().toLowerCase();
      if (address && emailSchema.safeParse(address).success) recipients.add(address);
    }

    const payload = {
      clinicName: clinic.name,
      actorName:
        actor.user.name?.trim() || (auth.clinicRole === 'doctor' ? 'Doctor' : 'Clinic admin'),
      actorRole: auth.clinicRole,
      summary,
      occurredAt: new Date().toISOString(),
    };
    let enqueueFailed = false;
    for (const recipientEmail of recipients) {
      const digest = createHash('sha256')
        .update(
          JSON.stringify([
            clinicId,
            requestId,
            auth.userId,
            auth.clinicRole,
            controller,
            handler,
            recipientEmail,
          ]),
        )
        .digest('hex');
      try {
        await this.outbox.enqueue({
          clinicId,
          eventType: 'portal.major_update',
          recipientType: 'clinic_admin',
          recipientEmail,
          channel: 'email',
          templateKey: 'portal.major_update',
          payload,
          deduplicationKey: `portal.major_update:${digest}`,
        });
      } catch {
        // Attempt every administrator even when one outbox/queue write fails.
        enqueueFailed = true;
      }
    }
    if (enqueueFailed) throw new Error('Clinic update email enqueue failed.');
  }
}
