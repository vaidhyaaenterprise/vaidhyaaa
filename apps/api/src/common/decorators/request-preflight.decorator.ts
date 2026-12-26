import { SetMetadata } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

export const REQUEST_PREFLIGHT = Symbol('requestPreflight');
export type RequestPreflightHandler = (request: FastifyRequest) => Record<string, unknown> | null;

/** Run local input validation after authentication and before the database request window. */
export const RequestPreflight = (validate: RequestPreflightHandler) =>
  SetMetadata(REQUEST_PREFLIGHT, validate);
