import { Inject, Injectable } from '@nestjs/common';
import {
  createRepositories,
  type AppointmentNotificationPatch,
  type DatabaseConnection,
  type Repositories,
} from '@vaidya/db';
import { AppError, type AuthContext } from '@vaidya/shared';

import { DATABASE_CONNECTION } from '../database/database.module';

@Injectable()
export class NotificationPreferencesService {
  private readonly repos: Repositories;

  constructor(@Inject(DATABASE_CONNECTION) connection: DatabaseConnection) {
    this.repos = createRepositories(connection.db);
  }

  private async assertMember(clinicId: string, auth: AuthContext) {
    if (auth.clinicId !== clinicId || !['clinic_admin', 'doctor'].includes(auth.clinicRole ?? '')) {
      throw new AppError(
        'FORBIDDEN',
        'Only your own clinic notification preferences are available.',
      );
    }
    const [[membership], [user]] = await Promise.all([
      this.repos.auth.findClinicMembership(auth.userId, clinicId),
      this.repos.auth.findUserById(auth.userId),
    ]);
    if (
      !membership?.active ||
      membership.deletedAt ||
      !user?.active ||
      membership.role !== auth.clinicRole ||
      (auth.clinicRole === 'doctor' && membership.doctorId !== auth.doctorId)
    ) {
      throw new AppError('FORBIDDEN', 'An active clinic membership is required.');
    }
    return { user, membership };
  }

  async get(clinicId: string, auth: AuthContext) {
    const { user, membership } = await this.assertMember(clinicId, auth);
    const preferences = await this.repos.whatsappNotifications.getUserPreferences(
      clinicId,
      auth.userId,
    );
    if (!preferences) throw new AppError('FORBIDDEN', 'An active clinic membership is required.');
    return this.contactPreferences(user, membership);
  }

  async update(clinicId: string, auth: AuthContext, optIn: boolean) {
    const { user, membership } = await this.assertMember(clinicId, auth);
    if (optIn) {
      throw new AppError('VALIDATION_ERROR', 'WhatsApp app updates are currently disabled.');
    }
    const preferences = await this.repos.whatsappNotifications.setUserMajorUpdatesOptIn(
      clinicId,
      auth.userId,
      optIn,
    );
    if (!preferences) throw new AppError('FORBIDDEN', 'An active clinic membership is required.');
    return this.contactPreferences(user, membership);
  }

  private contactPreferences(
    user: { phone: string | null; phoneVerifiedAt: Date | null },
    membership: { role: string; notificationPhone: string | null; notificationPhoneVerifiedAt: Date | null },
  ) {
    const doctor = membership.role === 'doctor';
    return {
      major_updates_opt_in: false,
      whatsapp_phone: doctor ? (membership.notificationPhone ?? user.phone) : user.phone,
      whatsapp_phone_verified: doctor
        ? Boolean(membership.notificationPhone?.trim() && membership.notificationPhoneVerifiedAt)
        : Boolean(user.phone?.trim() && user.phoneVerifiedAt),
    };
  }

  private async assertAppointmentPolicyAdmin(clinicId: string, auth: AuthContext) {
    if (auth.clinicRole !== 'clinic_admin') {
      throw new AppError(
        'FORBIDDEN',
        'Only clinic administrators can manage appointment notification settings.',
      );
    }
    await this.assertMember(clinicId, auth);
  }

  async getAppointmentPreferences(clinicId: string, auth: AuthContext) {
    await this.assertAppointmentPolicyAdmin(clinicId, auth);
    return {
      appointment_notifications:
        await this.repos.whatsappNotifications.getAppointmentNotificationPolicies(clinicId),
    };
  }

  async updateAppointmentPreferences(
    clinicId: string,
    auth: AuthContext,
    patch: AppointmentNotificationPatch,
  ) {
    await this.assertAppointmentPolicyAdmin(clinicId, auth);
    return {
      appointment_notifications:
        await this.repos.whatsappNotifications.setAppointmentNotificationPolicies(
          clinicId,
          auth.userId,
          patch,
        ),
    };
  }
}
