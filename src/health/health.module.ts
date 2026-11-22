import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';

/** Public liveness endpoint (GET /api/v1/health). */
@Module({ controllers: [HealthController] })
export class HealthModule {}
