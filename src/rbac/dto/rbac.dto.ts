import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class AssignRoleDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(64) roleId!: string;
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Limit the role to one branch (null / absent = all branches)' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  branchId?: string | null;
}

export class UpdateRoleAssignmentDto {
  @ApiPropertyOptional({ type: String, nullable: true, description: 'New branch scope (null = all branches)' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  branchId?: string | null;
}

export class RoleDto {
  @ApiProperty() id!: string;
  @ApiProperty() key!: string;
  @ApiProperty() nameAr!: string;
  @ApiProperty() system!: boolean;
  @ApiProperty({ type: [String] }) permissions!: string[];
}

export class PermissionDto {
  @ApiProperty() key!: string;
  @ApiProperty() descriptionAr!: string;
}

export class PermissionGroupDto {
  @ApiProperty() resource!: string;
  @ApiProperty({ type: [PermissionDto] }) permissions!: PermissionDto[];
}

export class RoleAssignmentDto {
  @ApiProperty() id!: string;
  @ApiProperty() userId!: string;
  @ApiProperty() roleId!: string;
  @ApiProperty() roleKey!: string;
  @ApiProperty() roleNameAr!: string;
  @ApiProperty({ type: String, nullable: true }) branchId!: string | null;
  @ApiProperty({ type: String, nullable: true }) branchNameAr!: string | null;
  @ApiProperty({ type: String, nullable: true }) assignedByUserId!: string | null;
  @ApiProperty() createdAt!: string;
}

/** The user's assignments; `legacyFullAccess` = no assignment, i.e. a full administrator as before RBAC. */
export class UserRolesDto {
  @ApiProperty() userId!: string;
  @ApiProperty() legacyFullAccess!: boolean;
  @ApiProperty({ type: [RoleAssignmentDto] }) assignments!: RoleAssignmentDto[];
}
