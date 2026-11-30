import { Controller, Get, Req } from '@nestjs/common';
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

  /** TEMPORARY probe (removed in the same slice): which client address the API sees, for the caller only. */
  @Public()
  @Get('client')
  client(@Req() req: { ip?: string; headers: Record<string, unknown> }): Record<string, unknown> {
    const h = req.headers;
    return { ip: req.ip, xff: h['x-forwarded-for'], xRealIp: h['x-real-ip'], xVercelFwd: h['x-vercel-forwarded-for'], host: h['host'], via: h['x-vercel-proxied-for'] };
  }
}
