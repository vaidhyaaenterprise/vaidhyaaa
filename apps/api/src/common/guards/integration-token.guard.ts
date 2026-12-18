import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiEnv } from '@vaidya/config';
import { Reflector } from '@nestjs/core';

import { API_ENV } from '../../config/api-config.module';

const TOKEN_FORMAT = /^[A-Za-z0-9_-]{32,256}$/;
export const INTEGRATION_SURFACE = 'integrationSurface';
export type IntegrationSurface = 'tools' | 'conversations' | 'voice' | 'health';

/** Trusted server integration credentials never grant portal/user permissions. */
@Injectable()
export class IntegrationTokenGuard implements CanActivate {
  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly reflector: Reflector = new Reflector(),
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    http.getResponse<FastifyReply>().header('Cache-Control', 'no-store, private');

    // Only headers are credentials. Query strings, JSON bodies, origins and
    // forwarded headers must never authenticate a caller.
    const apiKey = request.headers['x-api-key'];
    const authorization = request.headers.authorization;
    const token =
      apiKey !== undefined
        ? apiKey
        : typeof authorization === 'string'
          ? /^Bearer ([A-Za-z0-9_-]{32,256})$/i.exec(authorization)?.[1]
          : undefined;

    const current = this.env.INTEGRATION_API_TOKEN;
    if (
      !current ||
      !TOKEN_FORMAT.test(current) ||
      typeof token !== 'string' ||
      !TOKEN_FORMAT.test(token)
    ) {
      throw new UnauthorizedException('A valid integration API token is required.');
    }

    const suppliedHash = createHash('sha256').update(token).digest();
    let matches = false;
    for (const expected of [current, this.env.INTEGRATION_API_TOKEN_PREVIOUS]) {
      if (!expected || !TOKEN_FORMAT.test(expected)) continue;
      const expectedHash = createHash('sha256').update(expected).digest();
      matches = timingSafeEqual(suppliedHash, expectedHash) || matches;
    }
    if (!matches) {
      throw new UnauthorizedException('A valid integration API token is required.');
    }
    const hosted = this.env.APP_ENV && this.env.APP_ENV !== 'local';
    const scopes =
      this.env.INTEGRATION_API_SCOPES ??
      (hosted ? (['tools:read', 'tools:write', 'health'] as const) : undefined);
    if (scopes) {
      const surface = this.reflector.getAllAndOverride<IntegrationSurface>(INTEGRATION_SURFACE, [
        context.getHandler(),
        context.getClass(),
      ]);
      const scope =
        surface === 'tools'
          ? request.method === 'GET' || request.method === 'HEAD'
            ? 'tools:read'
            : 'tools:write'
          : surface;
      if (!scope || !scopes.some((allowed) => allowed === scope)) {
        throw new ForbiddenException('The integration is not authorized for this operation.');
      }
    }
    return true;
  }
}
