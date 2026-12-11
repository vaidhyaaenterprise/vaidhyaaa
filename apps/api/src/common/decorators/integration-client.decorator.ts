import { applyDecorators, UseGuards } from '@nestjs/common';

import { IntegrationTokenGuard } from '../guards/integration-token.guard';
import { Public } from './public.decorator';

/** Replaces user JWT auth with a required server integration token on these routes. */
export const IntegrationClient = () => applyDecorators(Public(), UseGuards(IntegrationTokenGuard));
