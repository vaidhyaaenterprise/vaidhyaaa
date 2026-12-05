import { Injectable, NestMiddleware } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { REQUEST_ID_HEADER } from '@vaidya/shared';
import { withLogContext } from '@vaidya/logging';

import { REQUEST_ID_CONTEXT_KEY } from '../constants';
import { safeRequestId } from '../logger/request-logging';

type RawRequestWithId = IncomingMessage & { [REQUEST_ID_CONTEXT_KEY]?: string };

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: RawRequestWithId, res: ServerResponse, next: () => void): void {
    const requestId = req[REQUEST_ID_CONTEXT_KEY] ?? safeRequestId(req.headers[REQUEST_ID_HEADER]);

    req[REQUEST_ID_CONTEXT_KEY] = requestId;
    res.setHeader(REQUEST_ID_HEADER, requestId);
    withLogContext({ request_id: requestId, method: req.method }, next);
  }
}
