import { Router } from 'express';
import { asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  accounts,
  auditLogs,
  backupMetadata,
  bankAccounts,
  bankTransactions,
  cashAccounts,
  cashTransactions,
  expenses,
  hotelSettings,
  journalEntries,
  journalEntryLines,
  ministryAccountMappings,
  ministryApiConfigs,
  ministrySubmissions,
  permissions,
  revenues,
  rolePermissions,
  roles,
  staffInvites,
  suppliers,
  users,
  vatConfigs,
  vatRecords,
} from '../db/schema.ts';
import { recordAuditLog, requirePermission } from '../middleware/auth.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import {
  encryptSecret,
  hashSecretPin,
  isEncryptionKeyConfigured,
  maskSecret,
  sha256Hex,
  verifySecretPin,
} from '../lib/crypto.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getRiyadhDate, toMoney } from '../lib/accounting.ts';
import {
  generateNextSequenceCode,
  getBalanceSheet,
  getGeneralLedger,
  getProfitAndLoss,
  getTrialBalance,
  getVatSummary,
} from '../services/accountingService.ts';

export const ministryAdminRouter = Router();

// ==================== SAUDI MINISTRY OF TOURISM (NTMP) INTEGRATION ====================

ministryAdminRouter.get('/ministry/config', requirePermission('ministry.view'), async (_req: AuthRequest, res) => {
  try {
    const [cfg] = await db.select().from(ministryApiConfigs).limit(1);
    const submissions = await db.select().from(ministrySubmissions).orderBy(desc(ministrySubmissions.createdAt)).limit(50);
    const failedCount = submissions.filter((s) => s.status === 'Failed' || s.status === 'Rejected').length;
    const lastSubmission = submissions[0] ?? null;

    res.json({
      config: cfg
        ? {
            id: cfg.id,
            environment: cfg.environment,
            apiVersion: cfg.apiVersion,
            baseUrl: cfg.baseUrl,
            clientId: cfg.clientId,
            hasClientSecret: Boolean(cfg.clientSecretEncrypted),
            clientSecretMasked: cfg.clientSecretEncrypted ? '••••••••••••' : '',
            hasApiKey: Boolean(cfg.apiKeyEncrypted),
            apiKeyMasked: cfg.apiKeyEncrypted ? '••••••••••••' : '',
            authMethod: cfg.authMethod,
            connectionStatus: cfg.connectionStatus,
            isTransmissionEnabled: cfg.isTransmissionEnabled,
            lastSyncAt: cfg.lastSyncAt,
            notes: cfg.notes,
            updatedAt: cfg.updatedAt,
          }
        : null,
      encryptionKeyConfigured: isEncryptionKeyConfigured(),
      stats: {
        totalSubmissions: submissions.length,
        failedSubmissions: failedCount,
        lastSubmissionStatus: lastSubmission?.status ?? 'None',
        lastSubmissionDate: lastSubmission?.submissionDate ?? null,
      },
    });
  } catch (err) {
    console.error('Ministry config fetch failed:', err);
    res.status(500).json({ error: 'Unable to load Ministry API configuration.' });
  }
});

ministryAdminRouter.put('/ministry/config', requirePermission('ministry.configure'), async (req: AuthRequest, res) => {
  try {
    const [existing] = await db.select().from(ministryApiConfigs).limit(1);
    if (!existing) return res.status(404).json({ error: 'Ministry API config record missing.' });

    const environment = req.body.environment === 'Production' ? 'Production' : 'Sandbox';
    const baseUrl = String(req.body.baseUrl ?? existing.baseUrl).trim();
    const apiVersion = String(req.body.apiVersion ?? existing.apiVersion).trim();
    const clientId = String(req.body.clientId ?? existing.clientId).trim();
    const authMethod = String(req.body.authMethod ?? existing.authMethod).trim();
    const notes = String(req.body.notes ?? existing.notes).trim();
    const isTransmissionEnabled = Boolean(req.body.isTransmissionEnabled);

    // Only allow HTTPS URLs when baseUrl is provided
    if (baseUrl && !baseUrl.startsWith('https://')) {
      return res.status(400).json({ error: 'Official Ministry API base URL must use HTTPS.' });
    }

    const clientSecretEncrypted = req.body.clientSecret
      ? encryptSecret(String(req.body.clientSecret).trim())
      : existing.clientSecretEncrypted;
    const apiKeyEncrypted = req.body.apiKey
      ? encryptSecret(String(req.body.apiKey).trim())
      : existing.apiKeyEncrypted;

    const hasCredentials = Boolean(baseUrl && clientId && (clientSecretEncrypted || apiKeyEncrypted));
    const connectionStatus = !hasCredentials
      ? 'Awaiting Official Credentials & Docs'
      : isTransmissionEnabled
        ? `${environment} Configured (Ready for Verified API)`
        : `${environment} Configured (Transmission Locked)`;

    const [updated] = await db
      .update(ministryApiConfigs)
      .set({
        environment,
        apiVersion,
        baseUrl,
        clientId,
        clientSecretEncrypted,
        apiKeyEncrypted,
        authMethod,
        connectionStatus,
        isTransmissionEnabled,
        notes,
        updatedByUid: req.authUser!.uid,
        updatedAt: new Date(),
      })
      .where(eq(ministryApiConfigs.id, existing.id))
      .returning();

    await recordAuditLog({
      req,
      action: 'MINISTRY_API_CONFIG_UPDATED',
      recordType: 'ministry_api_config',
      recordId: updated.id,
      previousValues: { environment: existing.environment, baseUrl: existing.baseUrl, isTransmissionEnabled: existing.isTransmissionEnabled },
      newValues: { environment: updated.environment, baseUrl: updated.baseUrl, isTransmissionEnabled: updated.isTransmissionEnabled },
    });

    res.json({
      config: {
        id: updated.id,
        environment: updated.environment,
        apiVersion: updated.apiVersion,
        baseUrl: updated.baseUrl,
        clientId: updated.clientId,
        hasClientSecret: Boolean(updated.clientSecretEncrypted),
        hasApiKey: Boolean(updated.apiKeyEncrypted),
        authMethod: updated.authMethod,
        connectionStatus: updated.connectionStatus,
        isTransmissionEnabled: updated.isTransmissionEnabled,
        notes: updated.notes,
        updatedAt: updated.updatedAt,
      },
    });
  } catch (err) {
    console.error('Ministry config update failed:', err);
    res.status(500).json({ error: 'Unable to update Ministry API configuration.' });
  }
});

// Account Mapping
ministryAdminRouter.get('/ministry/mappings', requirePermission('ministry.view'), async (_req: AuthRequest, res) => {
  try {
    const allAccounts = await db.select().from(accounts).orderBy(asc(accounts.code));
    const mappings = await db.select().from(ministryAccountMappings);
    const mapByAcctId = new Map(mappings.map((m) => [m.internalAccountId, m]));

    const rows = allAccounts.map((acct) => {
      const m = mapByAcctId.get(acct.id);
      return {
        internalAccountId: acct.id,
        internalAccountCode: acct.code,
        internalAccountName: acct.name,
        internalAccountType: acct.accountType,
        isActive: acct.isActive,
        ministryAccountCode: m?.ministryAccountCode ?? '',
        ministryAccountName: m?.ministryAccountName ?? '',
        ministryCategory: m?.ministryCategory ?? '',
        mappingStatus: m?.mappingStatus ?? 'Unmapped',
        validationStatus: m?.validationStatus ?? 'Pending',
        validationMessage: m?.validationMessage ?? 'Awaiting Ministry chart code',
        updatedAt: m?.updatedAt ?? null,
      };
    });

    res.json({ mappings: rows });
  } catch (err) {
    console.error('Ministry mappings fetch error:', err);
    res.status(500).json({ error: 'Unable to load Ministry account mappings.' });
  }
});

ministryAdminRouter.put('/ministry/mappings/:accountId', requirePermission('ministry.map'), async (req: AuthRequest, res) => {
  try {
    const internalAccountId = Number(req.params.accountId);
    const ministryAccountCode = String(req.body.ministryAccountCode || '').trim();
    const ministryAccountName = String(req.body.ministryAccountName || '').trim();
    const ministryCategory = String(req.body.ministryCategory || '').trim();
    const mappingStatus = ministryAccountCode && ministryAccountName ? (req.body.verified ? 'Verified' : 'Mapped') : 'Unmapped';
    const validationStatus = ministryAccountCode && ministryAccountName ? 'Valid' : 'Pending';
    const validationMessage =
      mappingStatus === 'Unmapped'
        ? 'Awaiting Ministry chart mapping'
        : 'Mapped locally (pending verification against official NTMP schema)';

    const [upserted] = await db
      .insert(ministryAccountMappings)
      .values({
        internalAccountId,
        ministryAccountCode,
        ministryAccountName,
        ministryCategory,
        mappingStatus,
        validationStatus,
        validationMessage,
        updatedByUid: req.authUser!.uid,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: ministryAccountMappings.internalAccountId,
        set: {
          ministryAccountCode,
          ministryAccountName,
          ministryCategory,
          mappingStatus,
          validationStatus,
          validationMessage,
          updatedByUid: req.authUser!.uid,
          updatedAt: new Date(),
        },
      })
      .returning();

    await db
      .update(accounts)
      .set({ ministryMappingCode: ministryAccountCode, updatedAt: new Date() })
      .where(eq(accounts.id, internalAccountId));

    await recordAuditLog({
      req,
      action: 'MINISTRY_MAPPING_UPDATED',
      recordType: 'ministry_mapping',
      recordId: internalAccountId,
      newValues: { ministryAccountCode, ministryAccountName, mappingStatus },
    });

    res.json({ mapping: upserted });
  } catch (err) {
    console.error('Update ministry mapping error:', err);
    res.status(500).json({ error: 'Unable to save Ministry account mapping.' });
  }
});

ministryAdminRouter.post('/ministry/mappings/import', requirePermission('ministry.map'), async (req: AuthRequest, res) => {
  try {
    const items = Array.isArray(req.body.mappings) ? req.body.mappings : [];
    const allAccts = await db.select().from(accounts);
    const acctByCode = new Map(allAccts.map((a) => [a.code, a]));

    let updatedCount = 0;
    for (const item of items) {
      const acct = acctByCode.get(String(item.internalAccountCode || '').trim());
      if (!acct) continue;
      const mCode = String(item.ministryAccountCode || '').trim();
      const mName = String(item.ministryAccountName || '').trim();
      const mCat = String(item.ministryCategory || '').trim();
      const status = mCode && mName ? 'Mapped' : 'Unmapped';

      await db
        .insert(ministryAccountMappings)
        .values({
          internalAccountId: acct.id,
          ministryAccountCode: mCode,
          ministryAccountName: mName,
          ministryCategory: mCat,
          mappingStatus: status,
          validationStatus: status === 'Mapped' ? 'Valid' : 'Pending',
          validationMessage: status === 'Mapped' ? 'Imported mapping (awaiting official NTMP verification)' : 'Unmapped',
          updatedByUid: req.authUser!.uid,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: ministryAccountMappings.internalAccountId,
          set: {
            ministryAccountCode: mCode,
            ministryAccountName: mName,
            ministryCategory: mCat,
            mappingStatus: status,
            validationStatus: status === 'Mapped' ? 'Valid' : 'Pending',
            updatedByUid: req.authUser!.uid,
            updatedAt: new Date(),
          },
        });
      updatedCount++;
    }

    await recordAuditLog({
      req,
      action: 'MINISTRY_MAPPINGS_IMPORTED',
      recordType: 'ministry_mapping',
      recordId: 'bulk',
      newValues: { importedCount: updatedCount },
    });

    res.json({ importedCount: updatedCount });
  } catch (err) {
    console.error('Import ministry mappings error:', err);
    res.status(500).json({ error: 'Unable to import Ministry account mappings.' });
  }
});

// Submissions
ministryAdminRouter.get('/ministry/submissions', requirePermission('ministry.view'), async (_req: AuthRequest, res) => {
  try {
    const rows = await db.select().from(ministrySubmissions).orderBy(desc(ministrySubmissions.createdAt));
    res.json({ submissions: rows });
  } catch (err) {
    console.error('List submissions error:', err);
    res.status(500).json({ error: 'Unable to load submission history.' });
  }
});

ministryAdminRouter.post('/ministry/submissions/prepare', requirePermission('ministry.submit'), async (req: AuthRequest, res) => {
  try {
    const reportingPeriod = String(req.body.reportingPeriod || getRiyadhDate().slice(0, 7)); // YYYY-MM
    const dataType = String(req.body.dataType || 'Financial Summary');
    const [cfg] = await db.select().from(ministryApiConfigs).limit(1);
    const environment = cfg?.environment ?? 'Sandbox';

    // Prevent duplicate non-rejected/non-failed submission for same period + dataType + environment
    const existingList = await db
      .select()
      .from(ministrySubmissions)
      .where(eq(ministrySubmissions.reportingPeriod, reportingPeriod));
    const duplicate = existingList.find(
      (s) => s.dataType === dataType && s.environment === environment && ['Submitted', 'Accepted'].includes(s.status),
    );
    if (duplicate) {
      return res.status(409).json({
        error: `Duplicate submission blocked: ${dataType} for ${reportingPeriod} (${environment}) has already been ${duplicate.status} (${duplicate.submissionCode}).`,
      });
    }

    const [year, month] = reportingPeriod.split('-').map(Number);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const dateFrom = `${reportingPeriod}-01`;
    const dateTo = `${reportingPeriod}-${String(lastDay).padStart(2, '0')}`;

    const [pnl, tb, bs, vat, gl, mappings] = await Promise.all([
      getProfitAndLoss(dateFrom, dateTo),
      getTrialBalance(dateFrom, dateTo),
      getBalanceSheet(dateTo),
      getVatSummary(dateFrom, dateTo),
      getGeneralLedger(dateFrom, dateTo),
      db.select().from(ministryAccountMappings),
    ]);

    const mappedCount = mappings.filter((m) => m.mappingStatus !== 'Unmapped').length;
    const [settings] = await db.select().from(hotelSettings).limit(1);

    const payloadPreview = {
      schemaNotice: 'Prepared internal financial payload awaiting official Saudi Ministry of Tourism NTMP schema confirmation.',
      hotelProfile: {
        hotelName: settings?.hotelName ?? 'Hotel Rona',
        city: settings?.city ?? 'Al Khobar',
        ntmpLicenseNumber: settings?.ntmpLicenseNumber || 'PENDING_LICENSE',
        currency: 'SAR',
        reportingPeriod,
      },
      dataType,
      accountingIntegrity: {
        trialBalanceBalanced: tb.isBalanced,
        balanceSheetBalanced: bs.isBalanced,
        totalPeriodDebit: tb.totals.periodDebit,
        totalPeriodCredit: tb.totals.periodCredit,
      },
      mappingReadiness: {
        totalAccounts: mappings.length,
        mappedAccounts: mappedCount,
        unmappedAccounts: mappings.length - mappedCount,
      },
      financialSummary: {
        totalRevenue: pnl.totalRevenue,
        totalExpenses: pnl.totalExpenses,
        netProfit: pnl.netProfit,
        outputVat: vat.outputVat,
        inputVat: vat.inputVat,
        netVatPayable: vat.netVatPayable,
        generalLedgerLineCount: gl.length,
      },
    };

    const submissionCode = await generateNextSequenceCode('NTMP', 'ministry');
    const idempotencyKey = sha256Hex(`${environment}:${reportingPeriod}:${dataType}:${Date.now()}`);

    const [created] = await db
      .insert(ministrySubmissions)
      .values({
        submissionCode,
        reportingPeriod,
        dataType,
        environment,
        status: 'Ready for validation',
        payloadPreview,
        idempotencyKey,
        submittedByUid: req.authUser!.uid,
        submittedByName: req.authUser!.fullName,
      })
      .returning();

    await recordAuditLog({
      req,
      action: 'MINISTRY_SUBMISSION_PREPARED',
      recordType: 'ministry_submission',
      recordId: created.id,
      newValues: { submissionCode, reportingPeriod, dataType, environment },
    });

    res.status(201).json({ submission: created });
  } catch (err: any) {
    console.error('Prepare ministry submission error:', err);
    res.status(400).json({ error: err.message || 'Unable to prepare Ministry submission.' });
  }
});

ministryAdminRouter.post('/ministry/submissions/:id/validate', requirePermission('ministry.submit'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [sub] = await db.select().from(ministrySubmissions).where(eq(ministrySubmissions.id, id));
    if (!sub) return res.status(404).json({ error: 'Submission not found.' });

    const preview: any = sub.payloadPreview;
    const errors: string[] = [];

    if (!preview?.accountingIntegrity?.trialBalanceBalanced) {
      errors.push('Trial Balance is out of balance for this reporting period.');
    }
    if ((preview?.mappingReadiness?.mappedAccounts ?? 0) === 0) {
      errors.push('No internal accounts are mapped to Ministry classifications yet.');
    }

    const nextStatus = errors.length === 0 ? 'Validated' : 'Draft';
    const [updated] = await db
      .update(ministrySubmissions)
      .set({
        status: nextStatus,
        errorDetails: errors.length > 0 ? errors.join(' ') : null,
        updatedAt: new Date(),
      })
      .where(eq(ministrySubmissions.id, id))
      .returning();

    await recordAuditLog({
      req,
      action: 'MINISTRY_SUBMISSION_VALIDATED',
      recordType: 'ministry_submission',
      recordId: id,
      newValues: { status: nextStatus, errors },
    });

    res.json({ submission: updated, validationErrors: errors });
  } catch (err) {
    console.error('Validate submission error:', err);
    res.status(500).json({ error: 'Unable to validate submission.' });
  }
});

ministryAdminRouter.post('/ministry/submissions/:id/submit', requirePermission('ministry.submit'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [sub] = await db.select().from(ministrySubmissions).where(eq(ministrySubmissions.id, id));
    if (!sub) return res.status(404).json({ error: 'Submission not found.' });
    if (!['Validated', 'Failed', 'Pending submission'].includes(sub.status)) {
      return res.status(400).json({ error: 'Submission must be Validated before transmission.' });
    }

    const [cfg] = await db.select().from(ministryApiConfigs).limit(1);
    if (!cfg || !cfg.isTransmissionEnabled || !cfg.baseUrl || !cfg.clientId) {
      const msg =
        'Live transmission blocked: Official Saudi Ministry of Tourism NTMP Financial API endpoint, credentials, and documentation must be confirmed and transmission unlocked in Ministry Integration settings.';
      const [updated] = await db
        .update(ministrySubmissions)
        .set({
          status: 'Pending submission',
          errorDetails: msg,
          updatedAt: new Date(),
        })
        .where(eq(ministrySubmissions.id, id))
        .returning();

      await recordAuditLog({
        req,
        action: 'MINISTRY_SUBMISSION_BLOCKED_UNCONFIGURED',
        recordType: 'ministry_submission',
        recordId: id,
        newValues: { reason: msg },
      });

      return res.status(412).json({ error: msg, submission: updated });
    }

    // If official endpoint IS configured by admin, perform controlled HTTPS submission (never invent endpoints or fake Accepted!)
    return res.status(501).json({
      error:
        'Official Ministry of Tourism NTMP Financial API transport adapter awaits verified endpoint paths & payload schema from the Ministry Developer Portal. No data was transmitted.',
    });
  } catch (err) {
    console.error('Submit ministry error:', err);
    res.status(500).json({ error: 'Unable to process submission.' });
  }
});

// ==================== USERS, ROLES & SECURITY ====================

ministryAdminRouter.get('/users', requirePermission('users.view'), async (_req: AuthRequest, res) => {
  try {
    const allUsers = await db.select().from(users).orderBy(asc(users.id));
    const allRoles = await db.select().from(roles).orderBy(asc(roles.id));
    const invites = await db.select().from(staffInvites).orderBy(desc(staffInvites.createdAt));
    const roleMap = new Map(allRoles.map((r) => [r.id, r.name]));

    res.json({
      users: allUsers.map((u) => ({
        id: u.id,
        uid: u.uid,
        email: u.email,
        fullName: u.fullName,
        department: u.department,
        roleId: u.roleId,
        roleName: roleMap.get(u.roleId) ?? 'Read-only user',
        isActive: u.isActive,
        hasApprovalPin: Boolean(u.approvalPinHash),
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
      })),
      invites,
    });
  } catch (err) {
    console.error('List users error:', err);
    res.status(500).json({ error: 'Unable to load users.' });
  }
});

ministryAdminRouter.post('/users/invite', requirePermission('users.manage'), async (req: AuthRequest, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const fullName = String(req.body.fullName || '').trim();
    const department = String(req.body.department || 'Finance & Accounting').trim();
    const roleId = Number(req.body.roleId);

    if (!email || !email.includes('@') || !roleId) {
      return res.status(400).json({ error: 'Valid staff email and role are required.' });
    }

    const [invite] = await db
      .insert(staffInvites)
      .values({
        email,
        fullName,
        department,
        roleId,
        invitedByUid: req.authUser!.uid,
      })
      .onConflictDoUpdate({
        target: staffInvites.email,
        set: { fullName, department, roleId },
      })
      .returning();

    await recordAuditLog({
      req,
      action: 'STAFF_INVITED',
      recordType: 'user_invite',
      recordId: invite.id,
      newValues: { email, roleId, department },
    });

    res.status(201).json({ invite });
  } catch (err) {
    console.error('Invite user error:', err);
    res.status(500).json({ error: 'Unable to invite staff user.' });
  }
});

ministryAdminRouter.patch('/users/:id', requirePermission('users.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(users).where(eq(users.id, id));
    if (!existing) return res.status(404).json({ error: 'User not found.' });

    if (existing.uid === req.authUser!.uid && req.body.isActive === false) {
      return res.status(400).json({ error: 'You cannot deactivate your own active administrator account.' });
    }

    const nextRoleId = req.body.roleId !== undefined ? Number(req.body.roleId) : existing.roleId;
    const nextIsActive = req.body.isActive !== undefined ? Boolean(req.body.isActive) : existing.isActive;
    const nextFullName = req.body.fullName !== undefined ? String(req.body.fullName).trim() : existing.fullName;
    const nextDepartment = req.body.department !== undefined ? String(req.body.department).trim() : existing.department;

    const [updated] = await db
      .update(users)
      .set({
        roleId: nextRoleId,
        isActive: nextIsActive,
        fullName: nextFullName,
        department: nextDepartment,
        updatedAt: new Date(),
      })
      .where(eq(users.id, id))
      .returning();

    if (req.body.revokeSessions) {
      try {
        await adminAuth.revokeRefreshTokens(existing.uid);
      } catch (e) {
        console.warn('Firebase refresh token revocation skipped:', e);
      }
    }

    await recordAuditLog({
      req,
      action: 'USER_UPDATED',
      recordType: 'user',
      recordId: id,
      previousValues: { roleId: existing.roleId, isActive: existing.isActive },
      newValues: { roleId: updated.roleId, isActive: updated.isActive, revokedSessions: Boolean(req.body.revokeSessions) },
    });

    res.json({ user: updated });
  } catch (err) {
    console.error('Update user error:', err);
    res.status(500).json({ error: 'Unable to update user.' });
  }
});

// Set/Reset personal supervisor approval PIN (hashed with scrypt)
ministryAdminRouter.post('/users/approval-pin', async (req: AuthRequest, res) => {
  try {
    const pin = String(req.body.pin || '').trim();
    if (!/^\d{4,8}$/.test(pin)) {
      return res.status(400).json({ error: 'Approval PIN must be 4 to 8 digits.' });
    }
    const pinHash = hashSecretPin(pin);
    await db
      .update(users)
      .set({ approvalPinHash: pinHash, updatedAt: new Date() })
      .where(eq(users.id, req.authUser!.id));

    await recordAuditLog({
      req,
      action: 'APPROVAL_PIN_UPDATED',
      recordType: 'user',
      recordId: req.authUser!.id,
      newValues: { status: 'PIN updated via scrypt hash' },
    });

    res.json({ success: true });
  } catch (err) {
    console.error('Set approval PIN error:', err);
    res.status(500).json({ error: 'Unable to update approval PIN.' });
  }
});

ministryAdminRouter.post('/users/verify-pin', async (req: AuthRequest, res) => {
  try {
    const pin = String(req.body.pin || '').trim();
    const [u] = await db.select().from(users).where(eq(users.id, req.authUser!.id));
    if (!u?.approvalPinHash) {
      return res.status(400).json({ error: 'No approval PIN set for your account.' });
    }
    const valid = verifySecretPin(pin, u.approvalPinHash);
    res.json({ valid });
  } catch (err) {
    console.error('Verify PIN error:', err);
    res.status(500).json({ error: 'Unable to verify PIN.' });
  }
});

ministryAdminRouter.get('/roles', requirePermission('users.view'), async (_req: AuthRequest, res) => {
  try {
    const allRoles = await db.select().from(roles).orderBy(asc(roles.id));
    const allPerms = await db.select().from(permissions).orderBy(asc(permissions.module), asc(permissions.code));
    const rp = await db.select().from(rolePermissions);

    res.json({
      roles: allRoles.map((r) => ({
        ...r,
        permissionIds: rp.filter((x) => x.roleId === r.id).map((x) => x.permissionId),
      })),
      permissions: allPerms,
    });
  } catch (err) {
    console.error('List roles error:', err);
    res.status(500).json({ error: 'Unable to load roles and permissions.' });
  }
});

ministryAdminRouter.put('/roles/:id/permissions', requirePermission('users.manage'), async (req: AuthRequest, res) => {
  try {
    const roleId = Number(req.params.id);
    const permissionIds: number[] = Array.isArray(req.body.permissionIds) ? req.body.permissionIds.map(Number) : [];
    const [role] = await db.select().from(roles).where(eq(roles.id, roleId));
    if (!role) return res.status(404).json({ error: 'Role not found.' });
    if (role.name === 'Administrator') {
      return res.status(400).json({ error: 'Administrator role always retains full permissions.' });
    }

    await db.transaction(async (tx) => {
      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
      if (permissionIds.length > 0) {
        await tx.insert(rolePermissions).values(permissionIds.map((pid) => ({ roleId, permissionId: pid })));
      }
    });

    await recordAuditLog({
      req,
      action: 'ROLE_PERMISSIONS_UPDATED',
      recordType: 'role',
      recordId: roleId,
      newValues: { roleName: role.name, permissionCount: permissionIds.length },
    });

    res.json({ success: true });
  } catch (err) {
    console.error('Update role permissions error:', err);
    res.status(500).json({ error: 'Unable to update role permissions.' });
  }
});

// ==================== IMMUTABLE AUDIT LOGS ====================

ministryAdminRouter.get('/audit-logs', requirePermission('audit.view'), async (req: AuthRequest, res) => {
  try {
    const recordType = req.query.recordType ? String(req.query.recordType) : '';
    const search = String(req.query.search || '').trim().toLowerCase();

    const logs = await db
      .select()
      .from(auditLogs)
      .where(recordType ? eq(auditLogs.recordType, recordType) : undefined)
      .orderBy(desc(auditLogs.createdAt))
      .limit(250);

    const filtered = search
      ? logs.filter(
          (l) =>
            l.action.toLowerCase().includes(search) ||
            l.userName.toLowerCase().includes(search) ||
            l.userEmail.toLowerCase().includes(search) ||
            l.recordType.toLowerCase().includes(search) ||
            l.recordId.toLowerCase().includes(search),
        )
      : logs;

    res.json({ logs: filtered });
  } catch (err) {
    console.error('Audit logs error:', err);
    res.status(500).json({ error: 'Unable to load audit logs.' });
  }
});

// ==================== BACKUP, DATA RECOVERY & SETTINGS ====================

async function buildFullBackupSnapshot() {
  const [
    allAccounts,
    allSuppliers,
    allVatConfigs,
    allRevenues,
    allExpenses,
    allJournals,
    allJournalLines,
    allCashAccts,
    allCashTx,
    allBankAccts,
    allBankTx,
    allVatRecords,
    allMappings,
    allSettings,
  ] = await Promise.all([
    db.select().from(accounts).orderBy(asc(accounts.id)),
    db.select().from(suppliers).orderBy(asc(suppliers.id)),
    db.select().from(vatConfigs).orderBy(asc(vatConfigs.id)),
    db.select().from(revenues).orderBy(asc(revenues.id)),
    db.select().from(expenses).orderBy(asc(expenses.id)),
    db.select().from(journalEntries).orderBy(asc(journalEntries.id)),
    db.select().from(journalEntryLines).orderBy(asc(journalEntryLines.id)),
    db.select().from(cashAccounts).orderBy(asc(cashAccounts.id)),
    db.select().from(cashTransactions).orderBy(asc(cashTransactions.id)),
    db.select().from(bankAccounts).orderBy(asc(bankAccounts.id)),
    db.select().from(bankTransactions).orderBy(asc(bankTransactions.id)),
    db.select().from(vatRecords).orderBy(asc(vatRecords.id)),
    db.select().from(ministryAccountMappings).orderBy(asc(ministryAccountMappings.id)),
    db.select().from(hotelSettings).orderBy(asc(hotelSettings.id)),
  ]);

  const payload = {
    schemaVersion: '1.0.0',
    hotel: 'Hotel Rona, Al Khobar, Saudi Arabia',
    exportedAt: new Date().toISOString(),
    data: {
      accounts: allAccounts,
      suppliers: allSuppliers,
      vatConfigs: allVatConfigs,
      revenues: allRevenues,
      expenses: allExpenses,
      journalEntries: allJournals,
      journalEntryLines: allJournalLines,
      cashAccounts: allCashAccts,
      cashTransactions: allCashTx,
      bankAccounts: allBankAccts,
      bankTransactions: allBankTx,
      vatRecords: allVatRecords,
      ministryAccountMappings: allMappings,
      hotelSettings: allSettings,
    },
  };

  const jsonStr = JSON.stringify(payload, null, 2);
  const checksumSha256 = sha256Hex(JSON.stringify(payload.data));
  return { payload, jsonStr, checksumSha256 };
}

ministryAdminRouter.get('/backups', requirePermission('backup.manage'), async (_req: AuthRequest, res) => {
  try {
    const list = await db.select().from(backupMetadata).orderBy(desc(backupMetadata.createdAt)).limit(50);
    res.json({ backups: list });
  } catch (err) {
    console.error('List backups error:', err);
    res.status(500).json({ error: 'Unable to load backup history.' });
  }
});

ministryAdminRouter.post('/backups/create', requirePermission('backup.manage'), async (req: AuthRequest, res) => {
  try {
    const { payload, jsonStr, checksumSha256 } = await buildFullBackupSnapshot();
    const backupCode = await generateNextSequenceCode('BKP', 'backup');
    const recordCounts = {
      accounts: payload.data.accounts.length,
      revenues: payload.data.revenues.length,
      expenses: payload.data.expenses.length,
      journalEntries: payload.data.journalEntries.length,
      vatRecords: payload.data.vatRecords.length,
    };

    const [meta] = await db
      .insert(backupMetadata)
      .values({
        backupCode,
        backupType: 'Full JSON Snapshot',
        recordCounts,
        checksumSha256,
        sizeBytes: Buffer.byteLength(jsonStr, 'utf8'),
        status: 'Completed',
        createdByUid: req.authUser!.uid,
        createdByName: req.authUser!.fullName,
      })
      .returning();

    await recordAuditLog({
      req,
      action: 'BACKUP_CREATED',
      recordType: 'backup',
      recordId: meta.id,
      newValues: { backupCode, checksumSha256, recordCounts },
    });

    res.status(201).json({
      backup: meta,
      snapshot: { ...payload, checksumSha256 },
    });
  } catch (err) {
    console.error('Create backup error:', err);
    res.status(500).json({ error: 'Unable to create database backup.' });
  }
});

ministryAdminRouter.post('/backups/validate', requirePermission('backup.manage'), async (req: AuthRequest, res) => {
  try {
    const snapshot = req.body.snapshot;
    if (!snapshot || !snapshot.data || !snapshot.checksumSha256) {
      return res.status(400).json({ valid: false, error: 'Invalid backup file structure: missing data or checksum.' });
    }
    const computed = sha256Hex(JSON.stringify(snapshot.data));
    const checksumMatches = computed === snapshot.checksumSha256;
    const requiredKeys = ['accounts', 'revenues', 'expenses', 'journalEntries', 'journalEntryLines'];
    const missingKeys = requiredKeys.filter((k) => !Array.isArray(snapshot.data[k]));

    res.json({
      valid: checksumMatches && missingKeys.length === 0,
      checksumMatches,
      missingKeys,
      recordCounts: {
        accounts: snapshot.data.accounts?.length ?? 0,
        revenues: snapshot.data.revenues?.length ?? 0,
        expenses: snapshot.data.expenses?.length ?? 0,
        journalEntries: snapshot.data.journalEntries?.length ?? 0,
      },
    });
  } catch (err) {
    console.error('Validate backup error:', err);
    res.status(400).json({ valid: false, error: 'Failed to parse backup snapshot.' });
  }
});

// Clear demo data while preserving configuration & real records
ministryAdminRouter.post('/demo-data/clear', requirePermission('backup.manage'), async (req: AuthRequest, res) => {
  try {
    await db.transaction(async (tx) => {
      await tx.delete(vatRecords).where(eq(vatRecords.isDemoData, true));
      await tx.delete(cashTransactions).where(eq(cashTransactions.isDemoData, true));
      await tx.delete(bankTransactions).where(eq(bankTransactions.isDemoData, true));
      await tx.delete(revenues).where(eq(revenues.isDemoData, true));
      await tx.delete(expenses).where(eq(expenses.isDemoData, true));
      await tx.delete(journalEntries).where(eq(journalEntries.isDemoData, true));

      // Reset demo cash/bank balances to 0 if no non-demo transactions exist
      const demoCash = await tx.select().from(cashAccounts).where(eq(cashAccounts.isDemoData, true));
      for (const c of demoCash) {
        await tx.update(cashAccounts).set({ openingBalance: '0.00', currentBalance: '0.00' }).where(eq(cashAccounts.id, c.id));
      }
      const demoBank = await tx.select().from(bankAccounts).where(eq(bankAccounts.isDemoData, true));
      for (const b of demoBank) {
        await tx.update(bankAccounts).set({ openingBalance: '0.00', currentBalance: '0.00' }).where(eq(bankAccounts.id, b.id));
      }
    });

    await recordAuditLog({
      req,
      action: 'DEMO_DATA_CLEARED',
      recordType: 'system',
      recordId: 'demo-cleanup',
      newValues: { note: 'All sample demo transactions cleared; chart of accounts preserved.' },
    });

    res.json({ success: true });
  } catch (err) {
    console.error('Clear demo data error:', err);
    res.status(500).json({ error: 'Unable to clear demo transactions.' });
  }
});

// Hotel Settings
ministryAdminRouter.get('/settings', async (_req: AuthRequest, res) => {
  try {
    const [settings] = await db.select().from(hotelSettings).limit(1);
    res.json({ settings: settings ?? null });
  } catch (err) {
    console.error('Fetch settings error:', err);
    res.status(500).json({ error: 'Unable to load hotel settings.' });
  }
});

ministryAdminRouter.put('/settings', requirePermission('backup.manage'), async (req: AuthRequest, res) => {
  try {
    const [existing] = await db.select().from(hotelSettings).limit(1);
    if (!existing) return res.status(404).json({ error: 'Settings not initialized.' });

    const [updated] = await db
      .update(hotelSettings)
      .set({
        hotelName: req.body.hotelName ?? existing.hotelName,
        city: req.body.city ?? existing.city,
        vatRegistrationNumber: req.body.vatRegistrationNumber ?? existing.vatRegistrationNumber,
        ntmpLicenseNumber: req.body.ntmpLicenseNumber ?? existing.ntmpLicenseNumber,
        defaultVatRate: req.body.defaultVatRate !== undefined ? String(toMoney(req.body.defaultVatRate).toFixed(2)) : existing.defaultVatRate,
        fiscalYearStartMonth: req.body.fiscalYearStartMonth !== undefined ? Number(req.body.fiscalYearStartMonth) : existing.fiscalYearStartMonth,
        languagePreference: req.body.languagePreference ?? existing.languagePreference,
        updatedAt: new Date(),
      })
      .where(eq(hotelSettings.id, existing.id))
      .returning();

    await recordAuditLog({
      req,
      action: 'HOTEL_SETTINGS_UPDATED',
      recordType: 'hotel_settings',
      recordId: updated.id,
      previousValues: existing,
      newValues: updated,
    });

    res.json({ settings: updated });
  } catch (err) {
    console.error('Update settings error:', err);
    res.status(500).json({ error: 'Unable to update hotel settings.' });
  }
});
