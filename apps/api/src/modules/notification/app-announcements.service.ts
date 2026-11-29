import { Inject, Injectable } from '@nestjs/common';
import { createRepositories, type DatabaseConnection, type Repositories } from '@vaidya/db';
import { AppError, type AuthContext } from '@vaidya/shared';
import { z } from 'zod';
import type { ApiEnv } from '@vaidya/config';
import { API_ENV } from '../../config/api-config.module';

import { DATABASE_CONNECTION } from '../database/database.module';

export const createAppAnnouncementSchema = z
  .object({
    category: z.enum([
      'app_release',
      'new_feature',
      'policy_change',
      'terms_change',
      'scheduled_maintenance',
      'downtime_notice',
    ]),
    title: z.string().trim().min(1).max(120),
    message: z.string().trim().min(1).max(2000),
    clinic_id: z.string().uuid().optional(),
  })
  .strict();

@Injectable()
export class AppAnnouncementsService {
  private readonly repos: Repositories;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {
    this.repos = createRepositories(connection.db);
  }

  private assertAdmin(auth: AuthContext) {
    if (auth.platformRole !== 'platform_admin')
      throw new AppError('FORBIDDEN', 'Platform admin access is required.');
  }

  async list(auth: AuthContext) {
    this.assertAdmin(auth);
    return { announcements: await this.repos.whatsappNotifications.listAnnouncements(30) };
  }

  async publish(auth: AuthContext, body: unknown) {
    this.assertAdmin(auth);
    if (!this.env.EVOLUTION_ENABLED)
      throw new AppError(
        'PROVIDER_FAILURE',
        'Enable WhatsApp messaging before publishing an app announcement.',
        { channel: 'whatsapp', provider: 'evolution', reason: 'provider_disabled' },
      );
    const parsed = createAppAnnouncementSchema.safeParse(body);
    if (!parsed.success)
      throw new AppError(
        'VALIDATION_ERROR',
        'Choose a supported app update category and enter its title and message.',
      );
    const announcement = await this.repos.whatsappNotifications.createAnnouncement({
      category: parsed.data.category,
      title: parsed.data.title,
      message: parsed.data.message,
      createdByUserId: auth.userId,
      ...(parsed.data.clinic_id ? { clinicId: parsed.data.clinic_id } : {}),
    });
    return {
      announcement,
      delivery_status: 'pending',
      message: 'Announcement saved. Delivery to opted-in recipients is pending.',
    };
  }
}
