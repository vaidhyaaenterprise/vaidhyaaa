import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestApp } from './test-app';

describe('notification preference route registration', () => {
  let app: NestFastifyApplication;
  let previousAuthMode: string | undefined;

  beforeAll(async () => {
    previousAuthMode = process.env.AUTH_MODE;
    process.env.AUTH_MODE = 'jwt';
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
    if (previousAuthMode === undefined) delete process.env.AUTH_MODE;
    else process.env.AUTH_MODE = previousAuthMode;
  });

  it.each(['', '/appointments'])(
    'registers GET /v1/clinics/:clinicId/notification-preferences%s',
    async (suffix) => {
      const response = await app.inject({
        method: 'GET',
        url: `/v1/clinics/8f64a579-f674-4afc-932a-ab5b54f6b3ec/notification-preferences${suffix}`,
      });

      // A protected registered route rejects the missing JWT before its handler runs.
      // An unregistered route would instead return Fastify's 404 "Cannot GET" response.
      expect(response.statusCode).toBe(401);
      expect(response.body).not.toContain('Cannot GET');
    },
  );
});
