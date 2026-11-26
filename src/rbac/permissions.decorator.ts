import { SetMetadata } from '@nestjs/common';
import type { PermissionKey } from './permissions.js';

export const PERMISSIONS_KEY = 'permissions';

/**
 * W2-F4: permissions an ADMIN account needs for the route (ANY of them is enough). Checked by the PermissionGuard
 * after the AuthGuard has enforced @Roles('ADMIN'). Has no effect on STAFF / CLIENT routes.
 */
export const Permissions = (...permissions: PermissionKey[]) => SetMetadata(PERMISSIONS_KEY, permissions);
