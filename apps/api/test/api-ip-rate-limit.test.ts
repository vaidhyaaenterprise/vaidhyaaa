import { Controller, Get, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { parseApiEnv } from '@vaidya/config';
import { DatabaseService } from '@vaidya/db';
import { AppError } from '@vaidya/shared';
import { REQUEST_SOURCE_HEADER, signRequestSource } from '@vaidya/shared/server/request-source';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module';
import { Public } from '../src/common/decorators/public.decorator';
import { API_ENV } from '../src/config/api-config.module';
import { AuthService } from '../src/modules/auth/auth.service';
import { DATABASE_CONNECTION } from '../src/modules/database/database.module';

const proxySecret = 'login-rate-limit-proxy-test-secret';
const requestId = 'req_api_rate_limit';

@Controller('rate-limit-fixture')
class RateLimitFixtureController {
  @Public()
  @Get('items/:id')
  getItem() {
    return { ok: true };
  }

  @Public()
  @Post('items/:id')
  updateItem() {
    return { ok: true };
  }
}

describe('API IP rate limit', () => {
  let app: NestFastifyApplication;
  const counters = new Map<string, { count: number; expiresAt: number }>();
  const claim = vi.fn(async (key: string, windowMs = 1_000, maxRequests = 1) => {
    const now = Date.now();
    const existing = counters.get(key);
    const window =
      existing && existing.expiresAt > now ? existing : { count: 0, expiresAt: now + windowMs };
    if (window.count >= maxRequests) return false;
    window.count++;
    counters.set(key, window);
    return true;
  });
  const login = vi.fn(async () => {
    throw new AppError('UNAUTHORIZED', 'Invalid username or password.');
  });

  beforeEach(async () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('VERCEL_ENV', '');
    vi.stubEnv('VERCEL_URL', '');
    counters.clear();
    claim.mockClear();
    login.mockClear();
    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [RateLimitFixtureController],
    })
      .overrideProvider(API_ENV)
      .useValue(
        parseApiEnv({
          NODE_ENV: 'test',
          APP_ENV: 'local',
          AUTH_MODE: 'jwt',
          JWT_SECRET: 'test-jwt-secret',
          DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/vaidya_test',
          PORTAL_LOGIN_PROXY_SECRET: proxySecret,
        }),
      )
      .overrideProvider(AuthService)
      .useValue({
        loginWithUsernamePassword: login,
        verifyOtp: async () => ({ access_token: 'otp-token' }),
      })
      .overrideProvider(DATABASE_CONNECTION)
      .useValue({ db: {}, client: { end: async () => undefined } })
      .overrideProvider(DatabaseService)
      .useValue({ claimApiRequest: claim, getApiRequestRetryAfterSeconds: async () => 42 })
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
      logger: false,
    });
    app.setGlobalPrefix('v1');
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  function passwordRequest(headers: Record<string, string>, index = 0) {
    return app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { 'x-request-id': requestId, ...headers },
      payload: {
        username: `missing-${index}@example.test`,
        password: 'test-password',
        role: index % 2 === 0 ? 'clinic_admin' : 'doctor',
      },
    });
  }

  it('shares the quota between direct and portal sign-in across usernames and roles', async () => {
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('VERCEL_ENV', 'preview');
    const direct = { 'x-vercel-forwarded-for': '::ffff:192.0.2.10' };
    const portal = {
      'x-vercel-forwarded-for': '192.0.2.99',
      [REQUEST_SOURCE_HEADER]: signRequestSource('192.0.2.10', requestId, proxySecret),
    };

    const firstTen = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        passwordRequest(index % 2 === 0 ? direct : portal, index),
      ),
    );
    expect(firstTen.map((response) => response.statusCode)).toEqual(Array(10).fill(401));
    const rejected = await passwordRequest(portal, 10);
    expect(rejected.statusCode).toBe(429);
    expect(rejected.headers).toMatchObject({ 'retry-after': '42', 'cache-control': 'no-store' });
    expect(rejected.json()).toMatchObject({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many sign-in attempts. Try again in 42 seconds.',
        details: { retry_after_seconds: 42 },
      },
    });
    expect(login).toHaveBeenCalledTimes(10);
    expect(claim).toHaveBeenCalledWith(
      expect.stringMatching(/^password-login:[a-f0-9]{64}$/),
      60_000,
      10,
    );
    expect(counters.size).toBe(1);

    const otherIp = await passwordRequest({ 'x-vercel-forwarded-for': '192.0.2.11' });
    expect(otherIp.statusCode).toBe(401);
    expect(login).toHaveBeenCalledTimes(11);

    const otp = await app.inject({
      method: 'POST',
      url: '/v1/auth/verify-otp',
      headers: direct,
      payload: { challenge_id: 'ff5578e6-e224-4537-95a4-842db334745d', otp: '123456' },
    });
    expect(otp.statusCode).toBe(201);
    expect(claim).toHaveBeenCalledTimes(13);
    expect(claim).toHaveBeenLastCalledWith(
      expect.stringMatching(/^api-ip:[a-f0-9]{64}$/),
      1_000,
      2,
    );
  });

  it('uses the socket on ordinary hosts and rejects an invalid proxy signature', async () => {
    await passwordRequest({ 'x-forwarded-for': '192.0.2.10' });
    await passwordRequest({ 'x-vercel-forwarded-for': '192.0.2.11' });
    expect(counters.size).toBe(1);

    const source = signRequestSource('192.0.2.10', requestId, proxySecret);
    const rejected = await passwordRequest({
      [REQUEST_SOURCE_HEADER]: source,
      'x-request-id': 'req_changed',
    });
    expect(rejected.statusCode).toBe(403);
    expect(claim).toHaveBeenCalledTimes(2);
    expect(login).toHaveBeenCalledTimes(2);
  });

  it('limits each method and route to two requests per IP across IDs and query strings', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('VERCEL_ENV', 'preview');
    const endpoint = '/v1/rate-limit-fixture/items';
    const direct = { 'x-vercel-forwarded-for': '192.0.2.10' };
    const portal = {
      'x-vercel-forwarded-for': '192.0.2.99',
      'x-request-id': requestId,
      [REQUEST_SOURCE_HEADER]: signRequestSource('192.0.2.10', requestId, proxySecret),
    };
    const responses = await Promise.all([
      app.inject({ method: 'GET', url: `${endpoint}/1`, headers: direct }),
      app.inject({ method: 'GET', url: `${endpoint}/2?filter=recent`, headers: portal }),
      app.inject({ method: 'GET', url: `${endpoint}/3?filter=all`, headers: direct }),
    ]);
    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 200, 429]);
    const rejected = responses.find((response) => response.statusCode === 429)!;
    expect(rejected.headers).toMatchObject({ 'retry-after': '1', 'cache-control': 'no-store' });
    expect(rejected.json()).toMatchObject({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Try again in 1 second.',
        details: { reason: 'ip_rate_limit', retry_after_seconds: 1 },
      },
    });

    expect(
      (await app.inject({ method: 'POST', url: `${endpoint}/3`, headers: direct })).statusCode,
    ).toBe(201);
    expect(
      (await app.inject({ method: 'GET', url: '/v1/health', headers: direct })).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${endpoint}/3`,
          headers: {
            'x-vercel-forwarded-for': '192.0.2.11',
          },
        })
      ).statusCode,
    ).toBe(200);

    clock.mockReturnValue(1_800_000_001_000);
    expect(
      (await app.inject({ method: 'GET', url: `${endpoint}/3`, headers: direct })).statusCode,
    ).toBe(200);
  });

  it('counts unauthenticated calls before they reach authentication', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    for (const status of [401, 401, 429]) {
      const request = await app.inject({ method: 'GET', url: '/v1/me' });
      expect(request.statusCode).toBe(status);
    }
  });
});
