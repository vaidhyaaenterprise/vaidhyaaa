import { createHmac } from 'node:crypto';
import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyReply, FastifyRequest } from 'fastify';

import type { ApiEnv } from '@vaidya/config';
import { DatabaseService } from '@vaidya/db';
import { AppError, REQUEST_ID_HEADER } from '@vaidya/shared';
import {
  normalizeClientIp,
  REQUEST_SOURCE_HEADER,
  VERCEL_CLIENT_IP_HEADER,
  verifyRequestSource,
} from '@vaidya/shared/server/request-source';

import { API_ENV } from '../../config/api-config.module';

export const PASSWORD_LOGIN_LIMIT = Symbol('PASSWORD_LOGIN_LIMIT');

@Injectable()
export class ApiIpRateLimitGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const ip = this.clientIp(request);
    if (!ip) throw new AppError('INTERNAL_ERROR', 'API request source is unavailable.', {}, 503);

    const passwordLogin = this.reflector.get<boolean>(PASSWORD_LOGIN_LIMIT, context.getHandler());
    const environment = `${this.env.APP_ENV}:${process.env.VERCEL_ENV ?? 'local'}`;
    const namespace = passwordLogin ? 'password-login' : 'api-ip';
    // Match the registered route pattern so IDs, query strings, and credential changes
    // all share the same quota for this method and endpoint.
    const scope = passwordLogin
      ? `${environment}:${ip}`
      : JSON.stringify([environment, ip, request.method, request.routeOptions.url]);
    const key = `${namespace}:${createHmac('sha256', this.env.JWT_SECRET)
      .update(`${namespace}:${scope}`)
      .digest('hex')}`;

    const windowMs = passwordLogin ? 60_000 : 1_000;
    const limit = passwordLogin ? 10 : 2;
    if (await this.db.claimApiRequest(key, windowMs, limit)) return true;

    const seconds = passwordLogin ? await this.db.getApiRequestRetryAfterSeconds(key) : 1;
    http
      .getResponse<FastifyReply>()
      .header('Retry-After', String(seconds))
      .header('Cache-Control', 'no-store');
    throw new AppError(
      'RATE_LIMITED',
      `Too many ${passwordLogin ? 'sign-in attempts' : 'requests'}. Try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`,
      { reason: 'ip_rate_limit', retry_after_seconds: seconds },
    );
  }

  private clientIp(request: FastifyRequest): string | null {
    const source = request.headers[REQUEST_SOURCE_HEADER];
    if (source !== undefined) {
      const requestId = request.headers[REQUEST_ID_HEADER];
      const secret = this.env.PORTAL_LOGIN_PROXY_SECRET;
      const ip =
        typeof source === 'string' && typeof requestId === 'string' && secret
          ? verifyRequestSource(source, requestId, secret)
          : null;
      if (!ip) throw new AppError('FORBIDDEN', 'Invalid API request source.');
      return ip;
    }

    if (process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_URL) {
      const address =
        request.headers[VERCEL_CLIENT_IP_HEADER] ?? request.headers['x-forwarded-for'];
      return typeof address === 'string' ? normalizeClientIp(address) : null;
    }

    // Fastify's local socket is authoritative; never trust forwarded IPs on a direct connection.
    return normalizeClientIp(request.raw.socket.remoteAddress);
  }
}
