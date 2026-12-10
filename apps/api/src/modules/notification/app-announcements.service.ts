import { Inject, Injectable } from '@nestjs/common';
import { createRepositories, type DatabaseConnection, type Repositories } from '@vaidya/db';
import { AppError, type AuthContext } from '@vaidya/shared';

import { DATABASE_CONNECTION } from '../database/database.module';

@Injectable()
export class AppAnnouncementsService {
  private readonly repos: Repositories;

  constructor(@Inject(DATABASE_CONNECTION) connection: DatabaseConnection) {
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

  async publish(auth: AuthContext, _body: unknown) {
    this.assertAdmin(auth);
    throw new AppError('VALIDATION_ERROR', 'WhatsApp app updates are currently disabled.');
  }
}
