import type { Prisma } from '../generated/prisma/client.js';
import { LEGACY_ACCESS, type AdminAccess } from './access.js';

type Db = Prisma.TransactionClient;

/**
 * Resolves an ADMIN account's role assignments to permission keys. No assignment = legacy full administrator.
 * Plain queries (no nested includes) so the same code runs on the in-memory test fake.
 */
export async function loadAdminAccess(db: Db, userId: string): Promise<AdminAccess> {
  const rows = await db.roleAssignment.findMany({ where: { userId }, select: { roleId: true, branchId: true } });
  if (rows.length === 0) return LEGACY_ACCESS;
  const roleIds = [...new Set(rows.map((r) => r.roleId))];
  const [roles, links] = await Promise.all([
    db.role.findMany({ where: { id: { in: roleIds } }, select: { id: true, key: true } }),
    db.rolePermission.findMany({ where: { roleId: { in: roleIds } }, select: { roleId: true, permissionId: true } }),
  ]);
  const permissions = await db.permission.findMany({
    where: { id: { in: [...new Set(links.map((l) => l.permissionId))] } },
    select: { id: true, key: true },
  });
  const keyOf = new Map(permissions.map((p) => [p.id, p.key]));
  const roleKey = new Map(roles.map((r) => [r.id, r.key]));
  const byRole = new Map<string, Set<string>>();
  for (const l of links) {
    const key = keyOf.get(l.permissionId);
    if (!key) continue;
    const set = byRole.get(l.roleId) ?? new Set<string>();
    set.add(key);
    byRole.set(l.roleId, set);
  }
  return {
    legacy: false,
    grants: rows.map((r) => ({ roleKey: roleKey.get(r.roleId) ?? '', branchId: r.branchId, permissions: byRole.get(r.roleId) ?? new Set() })),
  };
}
