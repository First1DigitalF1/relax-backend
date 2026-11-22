import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/auth.decorators.js';

export class HealthDto {
  @ApiProperty({ example: 'ok' }) status!: 'ok';
}

/**
 * Liveness for the hosting platform: GET /api/v1/health -> 200 { status: "ok" }.
 * Public (no token) and covered by the global rate limiter like other public routes. It reports nothing else (no
 * version, environment, database or host details). The app only starts serving after Prisma has connected, so a
 * 200 means the process booted with a database connection.
 */
@ApiTags('health')
@Controller('health')
export class HealthController {
  @Public()
  @Get()
  @ApiOkResponse({ type: HealthDto })
  check(): HealthDto {
    return { status: 'ok' };
  }
}
