import { Controller, Get, HttpStatus, Inject, Res } from '@nestjs/common';
import { FastifyReply } from 'fastify';

import { Public } from '../../common/decorators/public.decorator';
import { IntegrationClient } from '../../common/decorators/integration-client.decorator';
import { apiDatabasePoolLimit } from '../database/database.module';

import { HealthService } from './health.service';

@Controller('health')
export class HealthController {
  constructor(@Inject(HealthService) private readonly healthService: HealthService) {}

  @Public()
  @Get()
  getHealth() {
    const databasePoolLimit = apiDatabasePoolLimit(process.env);
    return {
      status: 'ok',
      service: 'vaidya-api',
      // Lets Preview smoke tests confirm the web proxy reached this deployment.
      ...(process.env.VERCEL_ENV === 'preview' && databasePoolLimit === 10
        ? { database_pool_limit: databasePoolLimit }
        : {}),
    };
  }

  @IntegrationClient('health')
  @Get('infra')
  async getInfraHealth(@Res({ passthrough: true }) response: FastifyReply) {
    const status = await this.healthService.getInfraStatus();
    const healthy = status.database === 'ok' && status.redis_connected !== false;

    if (!healthy) {
      response.status(HttpStatus.SERVICE_UNAVAILABLE);
    }

    return status;
  }
}
