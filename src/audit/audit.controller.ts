import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Roles } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiValidationError } from '../common/swagger.js';
import { AuditService, type AuditLogDto } from './audit.service.js';
import { Permissions } from '../rbac/permissions.decorator.js';

export class AuditLogQueryDto {
  @IsOptional() @IsIn(['STAFF', 'USER', 'HOLIDAY']) entityType?: string;
  @IsOptional() @IsString() @MaxLength(64) entityId?: string;
  @IsOptional() @IsString() @MaxLength(64) actorUserId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) take?: number;
  /** Cursor: id of the last entry already received. */
  @IsOptional() @IsString() @MaxLength(64) before?: string;
}

/** W2: the audit log is ADMIN-only; staff never see it (they get in-app notifications instead). */
@ApiTags('audit')
@Roles('ADMIN')
@ApiAuthErrors()
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Permissions('audit-log:read')
  @Get()
  @ApiOkResponse({ description: 'Newest first; never contains passwords or hashes' })
  @ApiValidationError()
  list(@Query() query: AuditLogQueryDto): Promise<AuditLogDto[]> {
    return this.audit.list(query);
  }
}
