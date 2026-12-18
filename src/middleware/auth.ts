import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq, sql } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { roles, users } from '../db/schema.ts';
import {
  DEFAULT_ROLE_DEFINITIONS,
  hasPermission,
  type PermissionKey,
  type RoleSlug,
} from '../lib/permissions.ts';

export interface AuthenticatedDbUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string;
  department: string;
  roleSlug: RoleSlug;
  actualRoleSlug: RoleSlug;
  roleName: string;
  permissions: string[];
  isActive: boolean;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  dbUser?: AuthenticatedDbUser;
}

let rolesEnsured = false;

export async function ensureSystemRoles(): Promise<void> {
  if (rolesEnsured) return;
  try {
    for (const def of DEFAULT_ROLE_DEFINITIONS) {
      await db
        .insert(roles)
        .values({
          name: def.name,
          slug: def.slug,
          description: def.description,
          permissions: def.permissions,
          isSystem: true,
        })
        .onConflictDoNothing({ target: roles.slug });
    }
    rolesEnsured = true;
  } catch (error) {
    console.error('Failed to ensure system roles:', error);
    throw new Error('Authentication setup failed.', { cause: error });
  }
}

async function syncAndLoadUser(decoded: DecodedIdToken, previewRoleHeader?: string): Promise<AuthenticatedDbUser> {
  await ensureSystemRoles();

  const uid = decoded.uid;
  const email = (decoded.email ?? `${uid}@fincore.local`).toLowerCase();
  const displayName = decoded.name || email.split('@')[0] || 'FINCORE User';

  // Check if user exists by uid or pre-invited email
  const existingByUid = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
  let userRow = existingByUid[0];

  if (!userRow) {
    const existingByEmail = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existingByEmail[0]) {
      const updated = await db
        .update(users)
        .set({
          uid,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, existingByEmail[0].id))
        .returning();
      userRow = updated[0];
    } else {
      // Determine if this is the very first real user -> Super Admin
      const countRes = await db.select({ count: sql<number>`count(*)::int` }).from(users);
      const existingCount = countRes[0]?.count ?? 0;
      const assignedSlug: RoleSlug = existingCount === 0 ? 'super_admin' : 'employee';

      const roleRows = await db.select().from(roles).where(eq(roles.slug, assignedSlug)).limit(1);
      const roleId = roleRows[0]?.id ?? null;

      const inserted = await db
        .insert(users)
        .values({
          uid,
          email,
          fullName: displayName,
          roleId,
          roleSlug: assignedSlug,
          isActive: true,
          lastLoginAt: new Date(),
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: { lastLoginAt: new Date(), updatedAt: new Date() },
        })
        .returning();
      userRow = inserted[0];
    }
  } else {
    await db
      .update(users)
      .set({ lastLoginAt: new Date() })
      .where(eq(users.id, userRow.id));
  }

  const actualRoleSlug = (userRow.roleSlug as RoleSlug) || 'employee';
  let effectiveSlug: RoleSlug = actualRoleSlug;

  // Only an authentic Super Admin in DB may preview another role via X-Preview-Role
  if (
    actualRoleSlug === 'super_admin' &&
    previewRoleHeader &&
    ['super_admin', 'director', 'accountant', 'manager', 'employee'].includes(previewRoleHeader)
  ) {
    effectiveSlug = previewRoleHeader as RoleSlug;
  }

  const roleList = await db.select().from(roles).where(eq(roles.slug, effectiveSlug)).limit(1);
  const roleRecord = roleList[0];

  return {
    id: userRow.id,
    uid: userRow.uid,
    email: userRow.email,
    fullName: userRow.fullName,
    phone: userRow.phone,
    department: userRow.department,
    roleSlug: effectiveSlug,
    actualRoleSlug,
    roleName: roleRecord?.name ?? effectiveSlug,
    permissions: roleRecord?.permissions ?? [],
    isActive: userRow.isActive,
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const previewHeader = req.headers['x-preview-role'];
    const previewRole = typeof previewHeader === 'string' ? previewHeader : undefined;
    const dbUser = await syncAndLoadUser(decoded, previewRole);

    if (!dbUser.isActive) {
      res.status(403).json({ error: 'Account deactivated. Contact your Super Admin.' });
      return;
    }

    req.firebaseUser = decoded;
    req.dbUser = dbUser;
    next();
  } catch (error) {
    console.error('Authentication error:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session token' });
  }
};

export const requirePermission = (permission: PermissionKey) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.dbUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!hasPermission(req.dbUser.permissions, permission)) {
      res.status(403).json({
        error: `Access denied: ${req.dbUser.roleName} role lacks permission (${permission}).`,
      });
      return;
    }
    next();
  };
};
