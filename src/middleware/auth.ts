import type { NextFunction, Request, Response } from 'express';
import { count, eq } from 'drizzle-orm';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import {
  auditLogs,
  permissions,
  rolePermissions,
  roles,
  staffInvites,
  users,
} from '../db/schema.ts';
import { ensureBaseSeedData } from '../db/seed.ts';

export interface AuthUserContext {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  department: string;
  roleId: number;
  roleName: string;
  permissions: string[];
}

export interface AuthRequest extends Request {
  decodedToken?: DecodedIdToken;
  authUser?: AuthUserContext;
}

async function getOrCreateUserContext(decoded: DecodedIdToken): Promise<AuthUserContext> {
  await ensureBaseSeedData();

  const email = (decoded.email ?? `${decoded.uid}@hotelrona.local`).toLowerCase();
  const displayName = decoded.name || email.split('@')[0];

  // Check if user already exists by uid or email
  let [existing] = await db.select().from(users).where(eq(users.uid, decoded.uid));
  if (!existing && decoded.email) {
    [existing] = await db.select().from(users).where(eq(users.email, email));
  }

  let userRecord = existing;

  if (!userRecord) {
    // Determine initial role:
    // 1. Check staff_invites by email
    // 2. If first user in DB, assign Administrator
    // 3. Otherwise default to Read-only user until promoted
    const [invite] = await db.select().from(staffInvites).where(eq(staffInvites.email, email));
    const [{ value: userCount }] = await db.select({ value: count() }).from(users);

    let assignedRoleId: number;
    let department = 'Finance & Accounting';
    let fullName = displayName;

    if (invite) {
      assignedRoleId = invite.roleId;
      department = invite.department || department;
      fullName = invite.fullName || fullName;
      await db.update(staffInvites).set({ accepted: true }).where(eq(staffInvites.id, invite.id));
    } else if (userCount === 0) {
      const [adminRole] = await db.select().from(roles).where(eq(roles.name, 'Administrator'));
      assignedRoleId = adminRole.id;
    } else {
      const [readOnlyRole] = await db.select().from(roles).where(eq(roles.name, 'Read-only user'));
      assignedRoleId = readOnlyRole.id;
    }

    const upserted = await db
      .insert(users)
      .values({
        uid: decoded.uid,
        email,
        fullName,
        department,
        roleId: assignedRoleId,
        isActive: true,
        lastLoginAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        },
      })
      .returning();

    userRecord = upserted[0];

    await db.insert(auditLogs).values({
      userUid: userRecord.uid,
      userEmail: userRecord.email,
      userName: userRecord.fullName,
      action: 'USER_PROVISIONED',
      recordType: 'user',
      recordId: String(userRecord.id),
      newValues: { email: userRecord.email, roleId: userRecord.roleId },
    });
  } else {
    // Sync UID if matched by email and update lastLoginAt
    await db
      .update(users)
      .set({
        uid: decoded.uid,
        lastLoginAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, userRecord.id));
  }

  if (!userRecord.isActive) {
    throw new Error('ACCOUNT_DISABLED');
  }

  const [role] = await db.select().from(roles).where(eq(roles.id, userRecord.roleId));
  const perms = await db
    .select({ code: permissions.code })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(rolePermissions.roleId, userRecord.roleId));

  return {
    id: userRecord.id,
    uid: decoded.uid,
    email: userRecord.email,
    fullName: userRecord.fullName || displayName,
    department: userRecord.department,
    roleId: userRecord.roleId,
    roleName: role?.name ?? 'Read-only user',
    permissions: perms.map((p) => p.code),
  };
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (err: any) {
    console.error('Token verification error:', err);
    return res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }

  try {
    req.decodedToken = decoded;
    req.authUser = await getOrCreateUserContext(decoded);
    return next();
  } catch (err: any) {
    if (err?.message === 'ACCOUNT_DISABLED') {
      return res.status(403).json({ error: 'Your user account has been deactivated by an Administrator.' });
    }
    console.error('User profile sync error:', err);
    return res.status(503).json({ error: 'Unable to sync staff profile with the database. Please retry.' });
  }
};

export const requirePermission = (permissionCode: string) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const user = req.authUser;
    if (!user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (user.roleName === 'Administrator' || user.permissions.includes(permissionCode)) {
      return next();
    }
    return res.status(403).json({
      error: `Access denied. Required permission: ${permissionCode}. Your role (${user.roleName}) is not authorized for this action.`,
    });
  };
};

export async function recordAuditLog(params: {
  req: AuthRequest;
  action: string;
  recordType: string;
  recordId: string | number;
  previousValues?: unknown;
  newValues?: unknown;
}) {
  const user = params.req.authUser;
  const ip =
    (params.req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    params.req.socket?.remoteAddress ||
    'unknown';

  await db.insert(auditLogs).values({
    userUid: user?.uid ?? 'system',
    userEmail: user?.email ?? '',
    userName: user?.fullName ?? 'System',
    action: params.action,
    recordType: params.recordType,
    recordId: String(params.recordId),
    previousValues: params.previousValues ?? null,
    newValues: params.newValues ?? null,
    ipAddress: ip,
  });
}
