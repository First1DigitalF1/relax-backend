import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { UserRole } from '../generated/prisma/enums.js';
import type { AdminAccess } from '../rbac/access.js';

export const IS_PUBLIC_KEY = 'isPublic';
/** Opt a route out of the global JWT guard (all routes require auth by default). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const ROLES_KEY = 'roles';
/** Restrict a route to the given roles (checked after authentication). */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

export const ALLOW_PENDING_PASSWORD_KEY = 'allowPendingPassword';
/**
 * W2: routes a user may call while their account still has a temporary password (mustChangePassword).
 * Every other protected route answers 403 PASSWORD_CHANGE_REQUIRED until the password is changed.
 */
export const AllowPendingPasswordChange = () => SetMetadata(ALLOW_PENDING_PASSWORD_KEY, true);

export interface AuthUser {
  id: string;
  role: UserRole;
  /** W2-F4: ADMIN accounts on @Permissions routes: resolved roles (set by the PermissionGuard). */
  access?: AdminAccess;
}

/** The authenticated user. On @Public() routes it is `undefined` unless a valid token was sent. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest<{ user: AuthUser }>().user;
});
