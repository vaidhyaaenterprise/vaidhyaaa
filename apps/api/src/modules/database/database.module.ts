import { Global, Module } from '@nestjs/common';

import { type ApiEnv } from '@vaidya/config';
import {
  createDatabaseConnection,
  createRepositories,
  DatabaseService,
  type DatabaseConnection,
} from '@vaidya/db';

import { API_ENV } from '../../config/api-config.module';
import { DatabaseLifecycleService } from './database-lifecycle.service';

export const DATABASE_CONNECTION = Symbol('DATABASE_CONNECTION');

export function apiDatabasePoolLimit(environment: NodeJS.ProcessEnv): 1 | 10 {
  if (environment.VERCEL_ENV === 'production') {
    return 10;
  }

  return environment.VERCEL_ENV === 'preview' &&
    environment.VERCEL_GIT_COMMIT_REF === 'develop_prem'
    ? 10
    : 1;
}

@Global()
@Module({
  providers: [
    {
      provide: DATABASE_CONNECTION,
      useFactory: (env: ApiEnv): DatabaseConnection =>
        createDatabaseConnection(env.DATABASE_URL, apiDatabasePoolLimit(process.env)),
      inject: [API_ENV],
    },
    {
      provide: DatabaseLifecycleService,
      useFactory: (connection: DatabaseConnection) => new DatabaseLifecycleService(connection),
      inject: [DATABASE_CONNECTION],
    },
    {
      provide: DatabaseService,
      useFactory: (connection: DatabaseConnection) => new DatabaseService(connection.db),
      inject: [DATABASE_CONNECTION],
    },
    {
      provide: 'REPOSITORIES',
      useFactory: (connection: DatabaseConnection) => createRepositories(connection.db),
      inject: [DATABASE_CONNECTION],
    },
  ],
  exports: [DATABASE_CONNECTION, DatabaseService, 'REPOSITORIES'],
})
export class DatabaseModule {}
