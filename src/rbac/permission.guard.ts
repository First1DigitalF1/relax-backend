import { HttpStatus, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY, ROLES_KEY, type AuthUser } from '../auth/auth.decorators.js';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import type { UserRole } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { hasPermission, isSystemAdmin } from './access.js';
import { loadAdminAccess } from './access-loader.js';
import { PERMISSIONS_KEY } from './permissions.decorator.js';
import type { PermissionKey } from './permissions.js';

/**
 * W2-F4 global guard, registered right after the AuthGuard (which has already verified the token, the live account
 * and @Roles). Only ADMIN accounts are checked here; STAFF and CLIENT routes are untouched.
 * - @Permissions(...): the account needs ANY of them. Legacy admins (no role assignment) have all permissions.
 * - An ADMIN-only route WITHOUT @Permissions is allowed only for full administrators (deny by default), so a new
 *   admin route can never be opened to limited roles by forgetting the decorator.
 * The resolved access is attached as `req.user.access` for branch-scoped services.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const required = this.reflector.getAllAndOverride<PermissionKey[] | undefined>(PERMISSIONS_KEY, targets);
    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES_KEY, targets);
    const adminOnly = Array.isArray(roles) && roles.length === 1 && roles[0] === 'ADMIN';
    if (!required?.length && !adminOnly) return true; // public, STAFF, CLIENT or any-authenticated routes

    const req = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    const user = req.user;
    if (!user) {
      // Fail closed: a permission route must have passed the AuthGuard first.
      if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;
      throw new AppException(ErrorCode.UNAUTHENTICATED, HttpStatus.UNAUTHORIZED);
    }
    if (user.role !== 'ADMIN') return true; // @Roles (AuthGuard) decides for other account types

    const access = await loadAdminAccess(this.prisma, user.id);
    user.access = access;
    const allowed = required?.length ? required.some((p) => hasPermission(access, p)) : isSystemAdmin(access);
    if (!allowed) throw new AppException(ErrorCode.FORBIDDEN, HttpStatus.FORBIDDEN, { required: required ?? ['SYSTEM_ADMIN'] });
    return true;
  }
}
