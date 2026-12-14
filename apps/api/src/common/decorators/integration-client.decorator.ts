import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';

import {
  INTEGRATION_SURFACE,
  IntegrationTokenGuard,
  type IntegrationSurface,
} from '../guards/integration-token.guard';
import { Public } from './public.decorator';

/** Replaces user JWT auth with a required server integration token on these routes. */
export const IntegrationClient = (surface: IntegrationSurface) =>
  applyDecorators(
    Public(),
    SetMetadata(INTEGRATION_SURFACE, surface),
    UseGuards(IntegrationTokenGuard),
  );
