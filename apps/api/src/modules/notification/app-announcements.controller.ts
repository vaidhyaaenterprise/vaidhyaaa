import { Body, Controller, Get, Inject, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { AuthContext } from '@vaidya/shared';

import { PlatformAdmin } from '../../common/decorators/platform-admin.decorator';
import { AUTH_CONTEXT_KEY, getAuthContext } from '../../common/guards/auth.guard';
import { AppAnnouncementsService } from './app-announcements.service';

@Controller('internal/platform/announcements')
@PlatformAdmin()
export class AppAnnouncementsController {
  constructor(
    @Inject(AppAnnouncementsService) private readonly announcements: AppAnnouncementsService,
  ) {}

  @Get()
  list(@Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext }) {
    return this.announcements.list(getAuthContext(request));
  }

  @Post()
  publish(
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    return this.announcements.publish(getAuthContext(request), body);
  }
}
