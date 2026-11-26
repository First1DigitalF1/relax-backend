import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Roles } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiValidationError } from '../common/swagger.js';
import { Trim } from '../common/validation.js';
import { CUSTOMERS_MAX_PAGE_SIZE, CustomersService, type CustomerPageDto } from './customers.service.js';
import { Permissions } from '../rbac/permissions.decorator.js';

export class CustomerListQueryDto {
  /** Searches name, email and phone (case-insensitive, partial match). */
  @IsOptional() @Trim() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(CUSTOMERS_MAX_PAGE_SIZE) pageSize?: number;
}

/** Batch E: customer (CLIENT) directory for admins. Read-only, ADMIN only, newest first, paginated. */
@ApiTags('customers')
@Roles('ADMIN')
@ApiAuthErrors()
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Permissions('clients:read')
  @Get()
  @ApiOkResponse({ description: '{ items, total, page, pageSize }; never contains passwords, hashes or tokens' })
  @ApiValidationError()
  list(@Query() query: CustomerListQueryDto): Promise<CustomerPageDto> {
    return this.customers.list(query);
  }
}
