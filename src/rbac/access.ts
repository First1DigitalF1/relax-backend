import { HttpStatus } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import type { Prisma } from '../generated/prisma/client.js';
import { SYSTEM_ADMIN, type PermissionKey } from './permissions.js';

/** One role assignment of an ADMIN account, resolved to its permission keys. */
export interface AccessGrant {
  roleKey: string;
  /** null = all branches. */
  branchId: string | null;
  permissions: ReadonlySet<string>;
}

/**
 * The resolved access of an ADMIN account, attached to the request by the PermissionGuard.
 * `legacy` = no role assignment at all: a full administrator (SYSTEM_ADMIN), as before RBAC.
 */
export interface AdminAccess {
  legacy: boolean;
  grants: readonly AccessGrant[];
}

/** 'ALL' = no branch filter; otherwise the branch ids the caller may act on (may be empty). */
export type BranchScope = 'ALL' | readonly string[];

export const LEGACY_ACCESS: AdminAccess = { legacy: true, grants: [] };

export function hasPermission(access: AdminAccess | undefined, permission: PermissionKey): boolean {
  if (!access || access.legacy) return true;
  return access.grants.some((g) => g.permissions.has(permission));
}

export function isSystemAdmin(access: AdminAccess | undefined): boolean {
  return !access || access.legacy || access.grants.some((g) => g.roleKey === SYSTEM_ADMIN && g.branchId === null);
}

/**
 * Branch scope for one permission: the assignments that grant it decide. An assignment without a branch is global
 * (all branches); assignments with a branch limit the caller to those branches. No access info (non-ADMIN callers,
 * legacy admins) = all branches.
 */
export function branchScope(access: AdminAccess | undefined, permission: PermissionKey): BranchScope {
  if (!access || access.legacy) return 'ALL';
  const granting = access.grants.filter((g) => g.permissions.has(permission));
  if (granting.some((g) => g.branchId === null)) return 'ALL';
  return [...new Set(granting.map((g) => g.branchId!))];
}

export function inScope(scope: BranchScope | undefined, branchId: string | null | undefined): boolean {
  if (scope === undefined || scope === 'ALL') return true;
  return branchId != null && scope.includes(branchId);
}

/** 403 for an action on another branch's record. */
export function assertInScope(scope: BranchScope | undefined, branchId: string | null | undefined): void {
  if (!inScope(scope, branchId)) throw new AppException(ErrorCode.BRANCH_SCOPE_FORBIDDEN, HttpStatus.FORBIDDEN);
}

/** Prisma filter on a branchId column: the requested branch (if any) intersected with the scope. */
export function scopedBranchFilter(scope: BranchScope | undefined, requested?: string): string | Prisma.StringFilter | undefined {
  if (scope === undefined || scope === 'ALL') return requested;
  if (requested !== undefined) return scope.includes(requested) ? requested : { in: [] };
  return { in: [...scope] };
}
