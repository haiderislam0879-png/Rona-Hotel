import { Router } from 'express';
import { and, asc, desc, eq, gte, lte, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  accounts,
  bankAccounts,
  cashAccounts,
  expenses,
  hotelSettings,
  journalEntries,
  journalEntryLines,
  ministryApiConfigs,
  ministrySubmissions,
  revenues,
  suppliers,
  vatConfigs,
  vatRecords,
} from '../db/schema.ts';
import { recordAuditLog, requirePermission } from '../middleware/auth.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import {
  addDaysRiyadh,
  formatMoney,
  getRiyadhDate,
  getRiyadhMonth,
  toMoney,
} from '../lib/accounting.ts';
import type { JournalLineInput } from '../lib/accounting.ts';
import {
  createJournalEntryTx,
  generateNextSequenceCode,
  getTrialBalance,
  reverseJournalEntryTx,
  syncSubledgerMovementTx,
} from '../services/accountingService.ts';

export const coreRouter = Router();

// Helper for dashboard date range resolution in Asia/Riyadh
function resolveDateRange(range: string, customStart?: string, customEnd?: string) {
  const today = getRiyadhDate();
  const [y, m] = today.split('-').map(Number);

  switch (range) {
    case 'today':
      return { start: today, end: today, label: 'Today' };
    case 'yesterday': {
      const yest = addDaysRiyadh(today, -1);
      return { start: yest, end: yest, label: 'Yesterday' };
    }
    case 'week': {
      const start = addDaysRiyadh(today, -6);
      return { start, end: today, label: 'This Week (7 Days)' };
    }
    case 'last_month': {
      const prevMonthDate = new Date(Date.UTC(y, m - 2, 1));
      const py = prevMonthDate.getUTCFullYear();
      const pm = prevMonthDate.getUTCMonth() + 1;
      const lastDay = new Date(Date.UTC(py, pm, 0)).getUTCDate();
      const ym = `${py}-${String(pm).padStart(2, '0')}`;
      return { start: `${ym}-01`, end: `${ym}-${String(lastDay).padStart(2, '0')}`, label: 'Last Month' };
    }
    case 'year':
      return { start: `${y}-01-01`, end: today, label: 'This Year' };
    case 'custom':
      if (customStart && customEnd) {
        return { start: customStart, end: customEnd, label: `${customStart} to ${customEnd}` };
      }
      return { start: `${today.slice(0, 7)}-01`, end: today, label: 'This Month' };
    case 'month':
    default:
      return { start: `${today.slice(0, 7)}-01`, end: today, label: 'This Month' };
  }
}

// 1. Current user profile & hotel context
coreRouter.get('/me', async (req: AuthRequest, res) => {
  try {
    const [settings] = await db.select().from(hotelSettings).limit(1);
    res.json({
      user: req.authUser,
      settings: settings ?? null,
    });
  } catch (err) {
    console.error('Failed to load user profile:', err);
    res.status(500).json({ error: 'Unable to load user profile.' });
  }
});

// 2. Dashboard (100% derived from database records)
coreRouter.get('/dashboard', requirePermission('dashboard.view'), async (req: AuthRequest, res) => {
  try {
    const range = String(req.query.range || 'month');
    const customStart = req.query.start ? String(req.query.start) : undefined;
    const customEnd = req.query.end ? String(req.query.end) : undefined;
    const resolved = resolveDateRange(range, customStart, customEnd);

    const today = getRiyadhDate();
    const monthStart = `${today.slice(0, 7)}-01`;

    // Posted revenues & expenses in selected range
    const rangeRevs = await db
      .select()
      .from(revenues)
      .where(and(eq(revenues.status, 'Posted'), gte(revenues.transactionDate, resolved.start), lte(revenues.transactionDate, resolved.end)));

    const rangeExps = await db
      .select()
      .from(expenses)
      .where(and(eq(expenses.status, 'Posted'), gte(expenses.expenseDate, resolved.start), lte(expenses.expenseDate, resolved.end)));

    // Today KPIs
    const todayRevs = await db
      .select()
      .from(revenues)
      .where(and(eq(revenues.status, 'Posted'), eq(revenues.transactionDate, today)));
    const todayExps = await db
      .select()
      .from(expenses)
      .where(and(eq(expenses.status, 'Posted'), eq(expenses.expenseDate, today)));

    // Month-to-date KPIs
    const mtdRevs = await db
      .select()
      .from(revenues)
      .where(and(eq(revenues.status, 'Posted'), gte(revenues.transactionDate, monthStart), lte(revenues.transactionDate, today)));
    const mtdExps = await db
      .select()
      .from(expenses)
      .where(and(eq(expenses.status, 'Posted'), gte(expenses.expenseDate, monthStart), lte(expenses.expenseDate, today)));

    const sumRev = (arr: typeof rangeRevs) => toMoney(arr.reduce((s, r) => s + Number(r.amountBeforeVat), 0));
    const sumRevGross = (arr: typeof rangeRevs) => toMoney(arr.reduce((s, r) => s + Number(r.totalAmount), 0));
    const sumExp = (arr: typeof rangeExps) => toMoney(arr.reduce((s, e) => s + Number(e.amountExclVat), 0));
    const sumExpGross = (arr: typeof rangeExps) => toMoney(arr.reduce((s, e) => s + Number(e.totalAmount), 0));

    // Cash & Bank live balances
    const cashList = await db.select().from(cashAccounts).where(eq(cashAccounts.isActive, true));
    const bankList = await db.select().from(bankAccounts).where(eq(bankAccounts.isActive, true));
    const totalCashBalance = toMoney(cashList.reduce((s, c) => s + Number(c.currentBalance), 0));
    const totalBankBalance = toMoney(bankList.reduce((s, b) => s + Number(b.currentBalance), 0));

    // Category Breakdowns for selected filter range
    const revByCatMap = new Map<string, number>();
    for (const r of rangeRevs) {
      revByCatMap.set(r.category, toMoney((revByCatMap.get(r.category) ?? 0) + Number(r.amountBeforeVat)));
    }
    const expByCatMap = new Map<string, number>();
    for (const e of rangeExps) {
      expByCatMap.set(e.category, toMoney((expByCatMap.get(e.category) ?? 0) + Number(e.amountExclVat)));
    }

    // Monthly Financial Trends (last 6 months from posted revenues & expenses)
    const allPostedRevs = await db.select().from(revenues).where(eq(revenues.status, 'Posted'));
    const allPostedExps = await db.select().from(expenses).where(eq(expenses.status, 'Posted'));

    const monthKeys: string[] = [];
    const [curY, curM] = today.split('-').map(Number);
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(curY, curM - 1 - i, 1));
      monthKeys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    }
    const monthlyTrends = monthKeys.map((ym) => {
      const rev = toMoney(allPostedRevs.filter((r) => r.transactionDate.startsWith(ym)).reduce((s, r) => s + Number(r.amountBeforeVat), 0));
      const exp = toMoney(allPostedExps.filter((e) => e.expenseDate.startsWith(ym)).reduce((s, e) => s + Number(e.amountExclVat), 0));
      return { month: ym, revenue: rev, expenses: exp, netProfit: toMoney(rev - exp) };
    });

    // Pending financial entries
    const pendingExpenses = await db
      .select()
      .from(expenses)
      .where(sql`${expenses.status} IN ('Draft', 'Pending Approval', 'Approved')`)
      .orderBy(desc(expenses.expenseDate));
    const draftRevenues = await db.select().from(revenues).where(eq(revenues.status, 'Draft'));
    const draftJournals = await db.select().from(journalEntries).where(eq(journalEntries.status, 'Draft'));

    // Ministry Integration Status
    const [ministryConfig] = await db.select().from(ministryApiConfigs).limit(1);
    const recentSubmissions = await db.select().from(ministrySubmissions).orderBy(desc(ministrySubmissions.createdAt)).limit(5);

    // Recent transactions (combined revenues & expenses)
    const latestRevs = await db.select().from(revenues).orderBy(desc(revenues.transactionDate), desc(revenues.id)).limit(6);
    const latestExps = await db.select().from(expenses).orderBy(desc(expenses.expenseDate), desc(expenses.id)).limit(6);
    const recentTransactions = [
      ...latestRevs.map((r) => ({
        id: `rev-${r.id}`,
        code: r.transactionCode,
        date: r.transactionDate,
        type: 'Revenue' as const,
        category: r.category,
        description: r.description,
        totalAmount: toMoney(r.totalAmount),
        status: r.status,
        paymentMethod: r.paymentMethod,
        isDemoData: r.isDemoData,
      })),
      ...latestExps.map((e) => ({
        id: `exp-${e.id}`,
        code: e.expenseCode,
        date: e.expenseDate,
        type: 'Expense' as const,
        category: e.category,
        description: e.description,
        totalAmount: toMoney(e.totalAmount),
        status: e.status,
        paymentMethod: e.paymentMethod,
        isDemoData: e.isDemoData,
      })),
    ]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 8);

    const [{ demoCount }] = await db
      .select({ demoCount: sql<number>`count(*)::int` })
      .from(revenues)
      .where(eq(revenues.isDemoData, true));

    const filteredRev = sumRev(rangeRevs);
    const filteredExp = sumExp(rangeExps);

    res.json({
      dateRange: resolved,
      kpis: {
        todayRevenue: sumRev(todayRevs),
        todayExpenses: sumExp(todayExps),
        todayCashFlow: toMoney(sumRevGross(todayRevs) - sumExpGross(todayExps)),
        mtdRevenue: sumRev(mtdRevs),
        mtdExpenses: sumExp(mtdExps),
        mtdNetProfit: toMoney(sumRev(mtdRevs) - sumExp(mtdExps)),
        filteredRevenue: filteredRev,
        filteredExpenses: filteredExp,
        filteredNetProfit: toMoney(filteredRev - filteredExp),
        filteredNetCashFlow: toMoney(sumRevGross(rangeRevs) - sumExpGross(rangeExps)),
        cashBalance: totalCashBalance,
        bankBalance: totalBankBalance,
      },
      revenueByCategory: Array.from(revByCatMap.entries()).map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
      expenseByCategory: Array.from(expByCatMap.entries()).map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
      monthlyTrends,
      pendingSummary: {
        pendingExpensesCount: pendingExpenses.length,
        draftRevenuesCount: draftRevenues.length,
        draftJournalsCount: draftJournals.length,
        items: pendingExpenses.slice(0, 5).map((e) => ({
          id: e.id,
          code: e.expenseCode,
          date: e.expenseDate,
          description: e.description,
          amount: toMoney(e.totalAmount),
          status: e.status,
        })),
      },
      ministryStatus: {
        environment: ministryConfig?.environment ?? 'Sandbox',
        connectionStatus: ministryConfig?.connectionStatus ?? 'Awaiting Official Credentials & Docs',
        isTransmissionEnabled: ministryConfig?.isTransmissionEnabled ?? false,
        lastSyncAt: ministryConfig?.lastSyncAt ?? null,
        recentSubmissions,
      },
      recentTransactions,
      hasDemoData: demoCount > 0,
    });
  } catch (err) {
    console.error('Dashboard error:', err);
    res.status(500).json({ error: 'Unable to calculate dashboard metrics.' });
  }
});

// 3. Revenues Module
coreRouter.get('/revenues', requirePermission('revenue.view'), async (req: AuthRequest, res) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();
    const category = String(req.query.category || '');
    const paymentMethod = String(req.query.paymentMethod || '');
    const status = String(req.query.status || '');
    const dateFrom = req.query.dateFrom ? String(req.query.dateFrom) : '';
    const dateTo = req.query.dateTo ? String(req.query.dateTo) : '';

    const conditions: any[] = [];
    if (category) conditions.push(eq(revenues.category, category));
    if (paymentMethod) conditions.push(eq(revenues.paymentMethod, paymentMethod));
    if (status) conditions.push(eq(revenues.status, status));
    if (dateFrom) conditions.push(gte(revenues.transactionDate, dateFrom));
    if (dateTo) conditions.push(lte(revenues.transactionDate, dateTo));

    const rows = await db
      .select()
      .from(revenues)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(revenues.transactionDate), desc(revenues.id));

    const filtered = search
      ? rows.filter(
          (r) =>
            r.transactionCode.toLowerCase().includes(search) ||
            r.description.toLowerCase().includes(search) ||
            r.referenceNumber.toLowerCase().includes(search) ||
            r.category.toLowerCase().includes(search),
        )
      : rows;

    res.json({
      revenues: filtered.map((r) => ({
        ...r,
        amountBeforeVat: toMoney(r.amountBeforeVat),
        vatRate: toMoney(r.vatRate),
        vatAmount: toMoney(r.vatAmount),
        totalAmount: toMoney(r.totalAmount),
      })),
    });
  } catch (err) {
    console.error('Failed to list revenues:', err);
    res.status(500).json({ error: 'Unable to fetch revenue transactions.' });
  }
});

coreRouter.post('/revenues', requirePermission('revenue.create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const transactionDate = String(body.transactionDate || getRiyadhDate());
    const category = String(body.category || '').trim();
    const description = String(body.description || '').trim();
    const amountBeforeVat = toMoney(body.amountBeforeVat);
    const paymentMethod = String(body.paymentMethod || 'Cash');
    const referenceNumber = String(body.referenceNumber || '').trim();
    const notes = String(body.notes || '').trim();
    const status: 'Draft' | 'Posted' = body.status === 'Draft' ? 'Draft' : 'Posted';
    const accountId = Number(body.accountId);
    const depositAccountId = Number(body.depositAccountId);
    const vatConfigId = body.vatConfigId ? Number(body.vatConfigId) : null;

    if (!category || !description || amountBeforeVat <= 0 || !accountId || !depositAccountId) {
      return res.status(400).json({ error: 'Category, description, positive amount, revenue account, and deposit account are required.' });
    }

    let vatRate = toMoney(body.vatRate ?? 15);
    let vatClassification = 'Standard Rated';
    if (vatConfigId) {
      const [vc] = await db.select().from(vatConfigs).where(eq(vatConfigs.id, vatConfigId));
      if (vc) {
        vatRate = toMoney(vc.ratePercent);
        vatClassification = vc.classification;
      }
    }
    const vatAmount = toMoney(amountBeforeVat * (vatRate / 100));
    const totalAmount = toMoney(amountBeforeVat + vatAmount);
    const transactionCode = await generateNextSequenceCode('REV', 'revenue');

    const created = await db.transaction(async (tx) => {
      let journalEntryId: number | null = null;
      if (status === 'Posted') {
        const [outputVatAcct] = await tx.select().from(accounts).where(eq(accounts.code, '2210'));
        if (!outputVatAcct && vatAmount > 0) {
          throw new Error('Output VAT Payable account (2210) is missing from Chart of Accounts.');
        }

        const lines: JournalLineInput[] = [
          { accountId: depositAccountId, description: `Receipt (${paymentMethod}): ${transactionCode}`, debit: totalAmount, credit: 0 },
          { accountId, description: `${category}: ${description}`, debit: 0, credit: amountBeforeVat },
        ];
        if (vatAmount > 0 && outputVatAcct) {
          lines.push({ accountId: outputVatAcct.id, description: `Output VAT ${vatRate}% (${transactionCode})`, debit: 0, credit: vatAmount });
        }

        const je = await createJournalEntryTx(tx, {
          postingDate: transactionDate,
          description: `Revenue ${transactionCode} - ${description}`,
          sourceType: 'revenue',
          status: 'Posted',
          lines,
          createdByUid: req.authUser!.uid,
          createdByName: req.authUser!.fullName,
        });
        journalEntryId = je.id;
      }

      const [rev] = await tx
        .insert(revenues)
        .values({
          transactionCode,
          transactionDate,
          category,
          description,
          amountBeforeVat: formatMoney(amountBeforeVat),
          vatConfigId,
          vatRate: formatMoney(vatRate),
          vatAmount: formatMoney(vatAmount),
          totalAmount: formatMoney(totalAmount),
          paymentMethod,
          referenceNumber,
          notes,
          status,
          accountId,
          depositAccountId,
          journalEntryId,
          isDemoData: false,
          createdByUid: req.authUser!.uid,
          createdByName: req.authUser!.fullName,
        })
        .returning();

      if (status === 'Posted' && journalEntryId) {
        await tx.update(journalEntries).set({ sourceId: rev.id }).where(eq(journalEntries.id, journalEntryId));
        await tx.insert(vatRecords).values({
          period: transactionDate.slice(0, 7),
          recordDate: transactionDate,
          direction: 'Output VAT',
          taxClassification: vatClassification,
          vatRate: formatMoney(vatRate),
          taxableAmount: formatMoney(amountBeforeVat),
          vatAmount: formatMoney(vatAmount),
          sourceType: 'revenue',
          sourceId: rev.id,
          journalEntryId,
          referenceNumber: rev.transactionCode,
          isDemoData: false,
        });
        await syncSubledgerMovementTx(tx, {
          accountId: depositAccountId,
          date: transactionDate,
          direction: 'in',
          amount: totalAmount,
          referenceNumber: referenceNumber || rev.transactionCode,
          description: `${category}: ${description}`,
          sourceType: 'revenue',
          sourceId: rev.id,
          journalEntryId,
          userUid: req.authUser!.uid,
          isDemoData: false,
        });
      }

      return rev;
    });

    await recordAuditLog({
      req,
      action: status === 'Posted' ? 'REVENUE_CREATED_AND_POSTED' : 'REVENUE_DRAFT_CREATED',
      recordType: 'revenue',
      recordId: created.id,
      newValues: { transactionCode: created.transactionCode, totalAmount: created.totalAmount, status: created.status },
    });

    res.status(201).json({ revenue: created });
  } catch (err: any) {
    console.error('Create revenue failed:', err);
    res.status(400).json({ error: err.message || 'Unable to create revenue transaction.' });
  }
});

coreRouter.patch('/revenues/:id', requirePermission('revenue.edit'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(revenues).where(eq(revenues.id, id));
    if (!existing) return res.status(404).json({ error: 'Revenue record not found.' });
    if (existing.status !== 'Draft') {
      return res.status(400).json({ error: 'Posted or reversed transactions cannot be silently modified. Use Reversal instead.' });
    }

    const amountBeforeVat = toMoney(req.body.amountBeforeVat ?? existing.amountBeforeVat);
    const vatRate = toMoney(req.body.vatRate ?? existing.vatRate);
    const vatAmount = toMoney(amountBeforeVat * (vatRate / 100));
    const totalAmount = toMoney(amountBeforeVat + vatAmount);

    const [updated] = await db
      .update(revenues)
      .set({
        transactionDate: req.body.transactionDate ?? existing.transactionDate,
        category: req.body.category ?? existing.category,
        description: req.body.description ?? existing.description,
        amountBeforeVat: formatMoney(amountBeforeVat),
        vatRate: formatMoney(vatRate),
        vatAmount: formatMoney(vatAmount),
        totalAmount: formatMoney(totalAmount),
        paymentMethod: req.body.paymentMethod ?? existing.paymentMethod,
        referenceNumber: req.body.referenceNumber ?? existing.referenceNumber,
        notes: req.body.notes ?? existing.notes,
        updatedAt: new Date(),
      })
      .where(eq(revenues.id, id))
      .returning();

    await recordAuditLog({
      req,
      action: 'REVENUE_DRAFT_UPDATED',
      recordType: 'revenue',
      recordId: id,
      previousValues: existing,
      newValues: updated,
    });

    res.json({ revenue: updated });
  } catch (err) {
    console.error('Update revenue failed:', err);
    res.status(500).json({ error: 'Unable to update draft revenue.' });
  }
});

coreRouter.post('/revenues/:id/post', requirePermission('revenue.create'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(revenues).where(eq(revenues.id, id));
    if (!existing) return res.status(404).json({ error: 'Revenue record not found.' });
    if (existing.status !== 'Draft') return res.status(400).json({ error: 'Only Draft revenues can be posted.' });

    const updated = await db.transaction(async (tx) => {
      const [outputVatAcct] = await tx.select().from(accounts).where(eq(accounts.code, '2210'));
      const amountBeforeVat = toMoney(existing.amountBeforeVat);
      const vatAmount = toMoney(existing.vatAmount);
      const totalAmount = toMoney(existing.totalAmount);

      const lines: JournalLineInput[] = [
        { accountId: existing.depositAccountId, description: `Receipt (${existing.paymentMethod}): ${existing.transactionCode}`, debit: totalAmount, credit: 0 },
        { accountId: existing.accountId, description: `${existing.category}: ${existing.description}`, debit: 0, credit: amountBeforeVat },
      ];
      if (vatAmount > 0 && outputVatAcct) {
        lines.push({ accountId: outputVatAcct.id, description: `Output VAT ${existing.vatRate}%`, debit: 0, credit: vatAmount });
      }

      const je = await createJournalEntryTx(tx, {
        postingDate: existing.transactionDate,
        description: `Revenue ${existing.transactionCode} - ${existing.description}`,
        sourceType: 'revenue',
        sourceId: existing.id,
        status: 'Posted',
        lines,
        createdByUid: req.authUser!.uid,
        createdByName: req.authUser!.fullName,
        isDemoData: existing.isDemoData,
      });

      const [rev] = await tx
        .update(revenues)
        .set({ status: 'Posted', journalEntryId: je.id, updatedAt: new Date() })
        .where(eq(revenues.id, id))
        .returning();

      await tx.insert(vatRecords).values({
        period: existing.transactionDate.slice(0, 7),
        recordDate: existing.transactionDate,
        direction: 'Output VAT',
        taxClassification: toMoney(existing.vatRate) > 0 ? 'Standard Rated' : 'Zero Rated',
        vatRate: existing.vatRate,
        taxableAmount: existing.amountBeforeVat,
        vatAmount: existing.vatAmount,
        sourceType: 'revenue',
        sourceId: existing.id,
        journalEntryId: je.id,
        referenceNumber: existing.transactionCode,
        isDemoData: existing.isDemoData,
      });

      await syncSubledgerMovementTx(tx, {
        accountId: existing.depositAccountId,
        date: existing.transactionDate,
        direction: 'in',
        amount: totalAmount,
        referenceNumber: existing.referenceNumber || existing.transactionCode,
        description: `${existing.category}: ${existing.description}`,
        sourceType: 'revenue',
        sourceId: existing.id,
        journalEntryId: je.id,
        userUid: req.authUser!.uid,
        isDemoData: existing.isDemoData,
      });

      return rev;
    });

    await recordAuditLog({
      req,
      action: 'REVENUE_POSTED',
      recordType: 'revenue',
      recordId: id,
      newValues: { status: 'Posted', journalEntryId: updated.journalEntryId },
    });

    res.json({ revenue: updated });
  } catch (err: any) {
    console.error('Post revenue failed:', err);
    res.status(400).json({ error: err.message || 'Unable to post revenue.' });
  }
});

coreRouter.post('/revenues/:id/reverse', requirePermission('revenue.reverse'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const reason = String(req.body.reason || 'Correction / Cancellation').trim();
    const [existing] = await db.select().from(revenues).where(eq(revenues.id, id));
    if (!existing) return res.status(404).json({ error: 'Revenue record not found.' });
    if (existing.status !== 'Posted' || !existing.journalEntryId) {
      return res.status(400).json({ error: 'Only Posted revenues can be reversed.' });
    }

    const today = getRiyadhDate();
    const result = await db.transaction(async (tx) => {
      const reversalJe = await reverseJournalEntryTx(tx, {
        originalEntryId: existing.journalEntryId!,
        reversalDate: today,
        reason,
        userUid: req.authUser!.uid,
        userName: req.authUser!.fullName,
      });

      const [updated] = await tx
        .update(revenues)
        .set({ status: 'Reversed', updatedAt: new Date() })
        .where(eq(revenues.id, id))
        .returning();

      await tx.insert(vatRecords).values({
        period: today.slice(0, 7),
        recordDate: today,
        direction: 'Output VAT',
        taxClassification: 'Reversal Adjustment',
        vatRate: existing.vatRate,
        taxableAmount: formatMoney(-toMoney(existing.amountBeforeVat)),
        vatAmount: formatMoney(-toMoney(existing.vatAmount)),
        sourceType: 'revenue',
        sourceId: existing.id,
        journalEntryId: reversalJe.id,
        referenceNumber: `REV-REVERSAL-${existing.transactionCode}`,
        isDemoData: existing.isDemoData,
      });

      await syncSubledgerMovementTx(tx, {
        accountId: existing.depositAccountId,
        date: today,
        direction: 'out',
        amount: toMoney(existing.totalAmount),
        referenceNumber: `REV-${existing.transactionCode}`,
        description: `Reversal of ${existing.transactionCode}: ${reason}`,
        sourceType: 'revenue',
        sourceId: existing.id,
        journalEntryId: reversalJe.id,
        userUid: req.authUser!.uid,
        isDemoData: existing.isDemoData,
      });

      return { updated, reversalJe };
    });

    await recordAuditLog({
      req,
      action: 'REVENUE_REVERSED',
      recordType: 'revenue',
      recordId: id,
      previousValues: { status: 'Posted' },
      newValues: { status: 'Reversed', reason, reversalEntryNumber: result.reversalJe.entryNumber },
    });

    res.json({ revenue: result.updated, reversalJournalEntry: result.reversalJe });
  } catch (err: any) {
    console.error('Reverse revenue failed:', err);
    res.status(400).json({ error: err.message || 'Unable to reverse revenue.' });
  }
});

// 4. Expenses & Suppliers Module
coreRouter.get('/expenses', requirePermission('expense.view'), async (req: AuthRequest, res) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();
    const category = String(req.query.category || '');
    const status = String(req.query.status || '');
    const supplierId = req.query.supplierId ? Number(req.query.supplierId) : null;
    const dateFrom = req.query.dateFrom ? String(req.query.dateFrom) : '';
    const dateTo = req.query.dateTo ? String(req.query.dateTo) : '';

    const conditions: any[] = [];
    if (category) conditions.push(eq(expenses.category, category));
    if (status) conditions.push(eq(expenses.status, status));
    if (supplierId) conditions.push(eq(expenses.supplierId, supplierId));
    if (dateFrom) conditions.push(gte(expenses.expenseDate, dateFrom));
    if (dateTo) conditions.push(lte(expenses.expenseDate, dateTo));

    const rows = await db
      .select()
      .from(expenses)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(expenses.expenseDate), desc(expenses.id));

    const filtered = search
      ? rows.filter(
          (e) =>
            e.expenseCode.toLowerCase().includes(search) ||
            e.description.toLowerCase().includes(search) ||
            e.supplierName.toLowerCase().includes(search) ||
            e.invoiceNumber.toLowerCase().includes(search),
        )
      : rows;

    // Monthly & Supplier summaries from posted/approved expenses
    const monthlyMap = new Map<string, { month: string; totalExclVat: number; vatAmount: number; totalAmount: number; count: number }>();
    const supplierMap = new Map<string, { supplierName: string; totalExclVat: number; vatAmount: number; totalAmount: number; count: number }>();

    for (const e of filtered.filter((x) => x.status === 'Posted')) {
      const ym = e.expenseDate.slice(0, 7);
      const mEntry = monthlyMap.get(ym) ?? { month: ym, totalExclVat: 0, vatAmount: 0, totalAmount: 0, count: 0 };
      mEntry.totalExclVat = toMoney(mEntry.totalExclVat + Number(e.amountExclVat));
      mEntry.vatAmount = toMoney(mEntry.vatAmount + Number(e.vatAmount));
      mEntry.totalAmount = toMoney(mEntry.totalAmount + Number(e.totalAmount));
      mEntry.count += 1;
      monthlyMap.set(ym, mEntry);

      const sKey = e.supplierName || 'Internal / Unassigned';
      const sEntry = supplierMap.get(sKey) ?? { supplierName: sKey, totalExclVat: 0, vatAmount: 0, totalAmount: 0, count: 0 };
      sEntry.totalExclVat = toMoney(sEntry.totalExclVat + Number(e.amountExclVat));
      sEntry.vatAmount = toMoney(sEntry.vatAmount + Number(e.vatAmount));
      sEntry.totalAmount = toMoney(sEntry.totalAmount + Number(e.totalAmount));
      sEntry.count += 1;
      supplierMap.set(sKey, sEntry);
    }

    res.json({
      expenses: filtered.map((e) => ({
        ...e,
        amountExclVat: toMoney(e.amountExclVat),
        vatRate: toMoney(e.vatRate),
        vatAmount: toMoney(e.vatAmount),
        totalAmount: toMoney(e.totalAmount),
      })),
      monthlySummary: Array.from(monthlyMap.values()).sort((a, b) => b.month.localeCompare(a.month)),
      supplierSummary: Array.from(supplierMap.values()).sort((a, b) => b.totalAmount - a.totalAmount),
    });
  } catch (err) {
    console.error('Failed to list expenses:', err);
    res.status(500).json({ error: 'Unable to fetch expenses.' });
  }
});

coreRouter.post('/expenses', requirePermission('expense.create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const expenseDate = String(body.expenseDate || getRiyadhDate());
    const category = String(body.category || '').trim();
    const supplierId = body.supplierId ? Number(body.supplierId) : null;
    let supplierName = String(body.supplierName || '').trim();
    const invoiceNumber = String(body.invoiceNumber || '').trim();
    const description = String(body.description || '').trim();
    const amountExclVat = toMoney(body.amountExclVat);
    const paymentMethod = String(body.paymentMethod || 'Bank transfer');
    const notes = String(body.notes || '').trim();
    const attachmentName = body.attachmentName ? String(body.attachmentName).slice(0, 200) : null;
    const accountId = Number(body.accountId);
    const paymentAccountId = Number(body.paymentAccountId);
    const vatConfigId = body.vatConfigId ? Number(body.vatConfigId) : null;
    const initialStatus = body.submitForApproval === false ? 'Draft' : 'Pending Approval';

    if (!category || !description || amountExclVat <= 0 || !accountId || !paymentAccountId) {
      return res.status(400).json({ error: 'Category, description, positive amount, expense account, and payment account are required.' });
    }

    if (supplierId && !supplierName) {
      const [sup] = await db.select().from(suppliers).where(eq(suppliers.id, supplierId));
      if (sup) supplierName = sup.name;
    }

    let vatRate = toMoney(body.vatRate ?? 15);
    if (vatConfigId) {
      const [vc] = await db.select().from(vatConfigs).where(eq(vatConfigs.id, vatConfigId));
      if (vc) vatRate = toMoney(vc.ratePercent);
    }
    const vatAmount = toMoney(amountExclVat * (vatRate / 100));
    const totalAmount = toMoney(amountExclVat + vatAmount);
    const expenseCode = await generateNextSequenceCode('EXP', 'expense');

    const [created] = await db
      .insert(expenses)
      .values({
        expenseCode,
        expenseDate,
        category,
        supplierId,
        supplierName: supplierName || 'Unspecified Vendor',
        invoiceNumber,
        description,
        amountExclVat: formatMoney(amountExclVat),
        vatConfigId,
        vatRate: formatMoney(vatRate),
        vatAmount: formatMoney(vatAmount),
        totalAmount: formatMoney(totalAmount),
        paymentMethod,
        status: initialStatus,
        attachmentName,
        notes,
        accountId,
        paymentAccountId,
        isDemoData: false,
        createdByUid: req.authUser!.uid,
        createdByName: req.authUser!.fullName,
      })
      .returning();

    await recordAuditLog({
      req,
      action: 'EXPENSE_CREATED',
      recordType: 'expense',
      recordId: created.id,
      newValues: { expenseCode: created.expenseCode, totalAmount: created.totalAmount, status: created.status },
    });

    res.status(201).json({ expense: created });
  } catch (err: any) {
    console.error('Create expense failed:', err);
    res.status(400).json({ error: err.message || 'Unable to create expense voucher.' });
  }
});

coreRouter.post('/expenses/:id/approve', requirePermission('expense.approve'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(expenses).where(eq(expenses.id, id));
    if (!existing) return res.status(404).json({ error: 'Expense not found.' });
    if (!['Draft', 'Pending Approval'].includes(existing.status)) {
      return res.status(400).json({ error: `Expense in status '${existing.status}' cannot be approved.` });
    }

    const [updated] = await db
      .update(expenses)
      .set({
        status: 'Approved',
        approvedByUid: req.authUser!.uid,
        approvedByName: req.authUser!.fullName,
        approvedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(expenses.id, id))
      .returning();

    await recordAuditLog({
      req,
      action: 'EXPENSE_APPROVED',
      recordType: 'expense',
      recordId: id,
      previousValues: { status: existing.status },
      newValues: { status: 'Approved', approvedBy: req.authUser!.fullName },
    });

    res.json({ expense: updated });
  } catch (err) {
    console.error('Approve expense failed:', err);
    res.status(500).json({ error: 'Unable to approve expense.' });
  }
});

coreRouter.post('/expenses/:id/reject', requirePermission('expense.approve'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const reason = String(req.body.reason || 'Rejected by management').trim();
    const [existing] = await db.select().from(expenses).where(eq(expenses.id, id));
    if (!existing) return res.status(404).json({ error: 'Expense not found.' });
    if (!['Draft', 'Pending Approval', 'Approved'].includes(existing.status)) {
      return res.status(400).json({ error: 'Posted or reversed expenses cannot be rejected.' });
    }

    const [updated] = await db
      .update(expenses)
      .set({
        status: 'Rejected',
        notes: existing.notes ? `${existing.notes}\nRejection reason: ${reason}` : `Rejection reason: ${reason}`,
        updatedAt: new Date(),
      })
      .where(eq(expenses.id, id))
      .returning();

    await recordAuditLog({
      req,
      action: 'EXPENSE_REJECTED',
      recordType: 'expense',
      recordId: id,
      previousValues: { status: existing.status },
      newValues: { status: 'Rejected', reason },
    });

    res.json({ expense: updated });
  } catch (err) {
    console.error('Reject expense failed:', err);
    res.status(500).json({ error: 'Unable to reject expense.' });
  }
});

coreRouter.post('/expenses/:id/post', requirePermission('expense.post'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(expenses).where(eq(expenses.id, id));
    if (!existing) return res.status(404).json({ error: 'Expense not found.' });
    if (existing.status !== 'Approved') {
      return res.status(400).json({ error: 'Expense must be Approved before posting to the General Ledger.' });
    }

    const updated = await db.transaction(async (tx) => {
      const [inputVatAcct] = await tx.select().from(accounts).where(eq(accounts.code, '1310'));
      const net = toMoney(existing.amountExclVat);
      const vat = toMoney(existing.vatAmount);
      const total = toMoney(existing.totalAmount);

      const lines: JournalLineInput[] = [
        { accountId: existing.accountId, description: `${existing.category}: ${existing.description}`, debit: net, credit: 0 },
      ];
      if (vat > 0) {
        if (!inputVatAcct) throw new Error('Input VAT Receivable account (1310) not found.');
        lines.push({ accountId: inputVatAcct.id, description: `Input VAT ${existing.vatRate}% (${existing.invoiceNumber || existing.expenseCode})`, debit: vat, credit: 0 });
      }
      lines.push({ accountId: existing.paymentAccountId, description: `Payment (${existing.paymentMethod}): ${existing.supplierName}`, debit: 0, credit: total });

      const je = await createJournalEntryTx(tx, {
        postingDate: existing.expenseDate,
        description: `Expense ${existing.expenseCode} - ${existing.supplierName}: ${existing.description}`,
        sourceType: 'expense',
        sourceId: existing.id,
        status: 'Posted',
        lines,
        createdByUid: req.authUser!.uid,
        createdByName: req.authUser!.fullName,
        isDemoData: existing.isDemoData,
      });

      const [exp] = await tx
        .update(expenses)
        .set({ status: 'Posted', journalEntryId: je.id, updatedAt: new Date() })
        .where(eq(expenses.id, id))
        .returning();

      if (vat > 0 || toMoney(existing.vatRate) === 0) {
        let classification = 'Standard Rated';
        if (existing.vatConfigId) {
          const [vc] = await tx.select().from(vatConfigs).where(eq(vatConfigs.id, existing.vatConfigId));
          if (vc) classification = vc.classification;
        } else if (vat === 0) {
          classification = 'Out of Scope';
        }
        await tx.insert(vatRecords).values({
          period: existing.expenseDate.slice(0, 7),
          recordDate: existing.expenseDate,
          direction: 'Input VAT',
          taxClassification: classification,
          vatRate: existing.vatRate,
          taxableAmount: existing.amountExclVat,
          vatAmount: existing.vatAmount,
          sourceType: 'expense',
          sourceId: existing.id,
          journalEntryId: je.id,
          referenceNumber: existing.invoiceNumber || existing.expenseCode,
          isDemoData: existing.isDemoData,
        });
      }

      await syncSubledgerMovementTx(tx, {
        accountId: existing.paymentAccountId,
        date: existing.expenseDate,
        direction: 'out',
        amount: total,
        referenceNumber: existing.invoiceNumber || existing.expenseCode,
        description: `${existing.supplierName}: ${existing.description}`,
        sourceType: 'expense',
        sourceId: existing.id,
        journalEntryId: je.id,
        userUid: req.authUser!.uid,
        isDemoData: existing.isDemoData,
      });

      return exp;
    });

    await recordAuditLog({
      req,
      action: 'EXPENSE_POSTED',
      recordType: 'expense',
      recordId: id,
      newValues: { status: 'Posted', journalEntryId: updated.journalEntryId },
    });

    res.json({ expense: updated });
  } catch (err: any) {
    console.error('Post expense failed:', err);
    res.status(400).json({ error: err.message || 'Unable to post expense.' });
  }
});

coreRouter.post('/expenses/:id/reverse', requirePermission('expense.reverse'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const reason = String(req.body.reason || 'Expense correction / credit note').trim();
    const [existing] = await db.select().from(expenses).where(eq(expenses.id, id));
    if (!existing) return res.status(404).json({ error: 'Expense not found.' });
    if (existing.status !== 'Posted' || !existing.journalEntryId) {
      return res.status(400).json({ error: 'Only Posted expenses can be reversed.' });
    }

    const today = getRiyadhDate();
    const result = await db.transaction(async (tx) => {
      const reversalJe = await reverseJournalEntryTx(tx, {
        originalEntryId: existing.journalEntryId!,
        reversalDate: today,
        reason,
        userUid: req.authUser!.uid,
        userName: req.authUser!.fullName,
      });

      const [updated] = await tx
        .update(expenses)
        .set({ status: 'Reversed', updatedAt: new Date() })
        .where(eq(expenses.id, id))
        .returning();

      if (toMoney(existing.vatAmount) > 0) {
        await tx.insert(vatRecords).values({
          period: today.slice(0, 7),
          recordDate: today,
          direction: 'Input VAT',
          taxClassification: 'Reversal Adjustment',
          vatRate: existing.vatRate,
          taxableAmount: formatMoney(-toMoney(existing.amountExclVat)),
          vatAmount: formatMoney(-toMoney(existing.vatAmount)),
          sourceType: 'expense',
          sourceId: existing.id,
          journalEntryId: reversalJe.id,
          referenceNumber: `EXP-REVERSAL-${existing.expenseCode}`,
          isDemoData: existing.isDemoData,
        });
      }

      await syncSubledgerMovementTx(tx, {
        accountId: existing.paymentAccountId,
        date: today,
        direction: 'in',
        amount: toMoney(existing.totalAmount),
        referenceNumber: `REV-${existing.expenseCode}`,
        description: `Reversal of ${existing.expenseCode}: ${reason}`,
        sourceType: 'expense',
        sourceId: existing.id,
        journalEntryId: reversalJe.id,
        userUid: req.authUser!.uid,
        isDemoData: existing.isDemoData,
      });

      return { updated, reversalJe };
    });

    await recordAuditLog({
      req,
      action: 'EXPENSE_REVERSED',
      recordType: 'expense',
      recordId: id,
      previousValues: { status: 'Posted' },
      newValues: { status: 'Reversed', reason, reversalEntryNumber: result.reversalJe.entryNumber },
    });

    res.json({ expense: result.updated, reversalJournalEntry: result.reversalJe });
  } catch (err: any) {
    console.error('Reverse expense failed:', err);
    res.status(400).json({ error: err.message || 'Unable to reverse expense.' });
  }
});

// Suppliers
coreRouter.get('/suppliers', requirePermission('expense.view'), async (_req: AuthRequest, res) => {
  try {
    const rows = await db.select().from(suppliers).orderBy(asc(suppliers.name));
    res.json({ suppliers: rows });
  } catch (err) {
    console.error('Failed to list suppliers:', err);
    res.status(500).json({ error: 'Unable to load suppliers.' });
  }
});

coreRouter.post('/suppliers', requirePermission('expense.create'), async (req: AuthRequest, res) => {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Supplier name is required.' });
    const [{ cnt }] = await db.select({ cnt: sql<number>`count(*)::int` }).from(suppliers);
    const code = String(req.body.code || `SUP-${String(cnt + 1).padStart(3, '0')}`).trim();

    const [created] = await db
      .insert(suppliers)
      .values({
        code,
        name,
        nameAr: String(req.body.nameAr || ''),
        vatNumber: String(req.body.vatNumber || ''),
        category: String(req.body.category || 'General'),
        contactPerson: String(req.body.contactPerson || ''),
        phone: String(req.body.phone || ''),
        email: String(req.body.email || ''),
        address: String(req.body.address || ''),
        paymentTerms: String(req.body.paymentTerms || 'Net 30'),
        isDemoData: false,
      })
      .returning();

    await recordAuditLog({
      req,
      action: 'SUPPLIER_CREATED',
      recordType: 'supplier',
      recordId: created.id,
      newValues: { code: created.code, name: created.name },
    });

    res.status(201).json({ supplier: created });
  } catch (err: any) {
    console.error('Create supplier failed:', err);
    res.status(400).json({ error: err.message || 'Unable to create supplier.' });
  }
});

// 5. Chart of Accounts
coreRouter.get('/accounts', requirePermission('accounting.view'), async (_req: AuthRequest, res) => {
  try {
    const all = await db.select().from(accounts).orderBy(asc(accounts.code));
    const tb = await getTrialBalance();
    const balanceMap = new Map(tb.items.map((i) => [i.accountId, { debit: i.debitBalance, credit: i.creditBalance }]));

    res.json({
      accounts: all.map((a) => {
        const bal = balanceMap.get(a.id) ?? { debit: 0, credit: 0 };
        const netBalance = a.normalBalance === 'Debit' ? toMoney(bal.debit - bal.credit) : toMoney(bal.credit - bal.debit);
        return { ...a, liveBalance: netBalance };
      }),
    });
  } catch (err) {
    console.error('Failed to list accounts:', err);
    res.status(500).json({ error: 'Unable to load chart of accounts.' });
  }
});

coreRouter.post('/accounts', requirePermission('accounting.manage'), async (req: AuthRequest, res) => {
  try {
    const code = String(req.body.code || '').trim();
    const name = String(req.body.name || '').trim();
    const accountType = String(req.body.accountType || '').trim();
    const normalBalance = ['Revenue', 'Liability', 'Equity'].includes(accountType) ? 'Credit' : 'Debit';

    if (!code || !name || !['Asset', 'Liability', 'Equity', 'Revenue', 'Expense'].includes(accountType)) {
      return res.status(400).json({ error: 'Valid account code, name, and type (Asset/Liability/Equity/Revenue/Expense) are required.' });
    }

    const [created] = await db
      .insert(accounts)
      .values({
        code,
        name,
        nameAr: String(req.body.nameAr || ''),
        accountType,
        parentAccountId: req.body.parentAccountId ? Number(req.body.parentAccountId) : null,
        normalBalance: req.body.normalBalance || normalBalance,
        isActive: req.body.isActive !== false,
        isSystem: false,
        description: String(req.body.description || ''),
        ministryMappingCode: String(req.body.ministryMappingCode || ''),
        isDemoData: false,
      })
      .returning();

    await recordAuditLog({
      req,
      action: 'ACCOUNT_CREATED',
      recordType: 'account',
      recordId: created.id,
      newValues: { code: created.code, name: created.name, accountType: created.accountType },
    });

    res.status(201).json({ account: created });
  } catch (err: any) {
    console.error('Create account failed:', err);
    res.status(400).json({ error: err.message || 'Unable to create account (code may already exist).' });
  }
});

coreRouter.patch('/accounts/:id', requirePermission('accounting.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(accounts).where(eq(accounts.id, id));
    if (!existing) return res.status(404).json({ error: 'Account not found.' });

    const [updated] = await db
      .update(accounts)
      .set({
        name: req.body.name ?? existing.name,
        nameAr: req.body.nameAr ?? existing.nameAr,
        description: req.body.description ?? existing.description,
        isActive: req.body.isActive !== undefined ? Boolean(req.body.isActive) : existing.isActive,
        ministryMappingCode: req.body.ministryMappingCode ?? existing.ministryMappingCode,
        parentAccountId: req.body.parentAccountId !== undefined ? (req.body.parentAccountId ? Number(req.body.parentAccountId) : null) : existing.parentAccountId,
        updatedAt: new Date(),
      })
      .where(eq(accounts.id, id))
      .returning();

    await recordAuditLog({
      req,
      action: 'ACCOUNT_UPDATED',
      recordType: 'account',
      recordId: id,
      previousValues: existing,
      newValues: updated,
    });

    res.json({ account: updated });
  } catch (err) {
    console.error('Update account failed:', err);
    res.status(500).json({ error: 'Unable to update account.' });
  }
});

// 6. Double-Entry Journal Entries
coreRouter.get('/journal-entries', requirePermission('accounting.view'), async (req: AuthRequest, res) => {
  try {
    const status = req.query.status ? String(req.query.status) : '';
    const entries = await db
      .select()
      .from(journalEntries)
      .where(status ? eq(journalEntries.status, status) : undefined)
      .orderBy(desc(journalEntries.postingDate), desc(journalEntries.id))
      .limit(200);

    const allAccounts = await db.select().from(accounts);
    const acctMap = new Map(allAccounts.map((a) => [a.id, a]));

    const entryIds = entries.map((e) => e.id);
    const lines =
      entryIds.length > 0
        ? await db
            .select()
            .from(journalEntryLines)
            .where(sql`${journalEntryLines.journalEntryId} IN (${sql.join(entryIds.map((id) => sql`${id}`), sql`, `)})`)
            .orderBy(asc(journalEntryLines.lineOrder))
        : [];

    const linesByEntry = new Map<number, any[]>();
    for (const l of lines) {
      const acct = acctMap.get(l.accountId);
      const list = linesByEntry.get(l.journalEntryId) ?? [];
      list.push({
        ...l,
        debit: toMoney(l.debit),
        credit: toMoney(l.credit),
        accountCode: acct?.code ?? '',
        accountName: acct?.name ?? '',
      });
      linesByEntry.set(l.journalEntryId, list);
    }

    res.json({
      entries: entries.map((e) => ({
        ...e,
        totalDebit: toMoney(e.totalDebit),
        totalCredit: toMoney(e.totalCredit),
        lines: linesByEntry.get(e.id) ?? [],
      })),
    });
  } catch (err) {
    console.error('Failed to load journal entries:', err);
    res.status(500).json({ error: 'Unable to load journal entries.' });
  }
});

coreRouter.post('/journal-entries', requirePermission('accounting.manage'), async (req: AuthRequest, res) => {
  try {
    const postingDate = String(req.body.postingDate || getRiyadhDate());
    const description = String(req.body.description || '').trim();
    const status: 'Draft' | 'Posted' = req.body.status === 'Draft' ? 'Draft' : 'Posted';
    const lines: JournalLineInput[] = Array.isArray(req.body.lines) ? req.body.lines : [];

    if (!description) return res.status(400).json({ error: 'Journal description is required.' });

    const created = await db.transaction(async (tx) => {
      const je = await createJournalEntryTx(tx, {
        postingDate,
        description,
        sourceType: 'manual',
        status,
        lines,
        createdByUid: req.authUser!.uid,
        createdByName: req.authUser!.fullName,
      });

      if (status === 'Posted') {
        for (const l of lines) {
          if (toMoney(l.debit) > 0) {
            await syncSubledgerMovementTx(tx, {
              accountId: l.accountId,
              date: postingDate,
              direction: 'in',
              amount: toMoney(l.debit),
              referenceNumber: je.entryNumber,
              description: l.description || description,
              sourceType: 'manual',
              sourceId: je.id,
              journalEntryId: je.id,
              userUid: req.authUser!.uid,
            });
          } else if (toMoney(l.credit) > 0) {
            await syncSubledgerMovementTx(tx, {
              accountId: l.accountId,
              date: postingDate,
              direction: 'out',
              amount: toMoney(l.credit),
              referenceNumber: je.entryNumber,
              description: l.description || description,
              sourceType: 'manual',
              sourceId: je.id,
              journalEntryId: je.id,
              userUid: req.authUser!.uid,
            });
          }
        }
      }
      return je;
    });

    await recordAuditLog({
      req,
      action: status === 'Posted' ? 'JOURNAL_POSTED' : 'JOURNAL_DRAFT_CREATED',
      recordType: 'journal_entry',
      recordId: created.id,
      newValues: { entryNumber: created.entryNumber, totalDebit: created.totalDebit, status: created.status },
    });

    res.status(201).json({ entry: created });
  } catch (err: any) {
    console.error('Create journal entry failed:', err);
    res.status(400).json({ error: err.message || 'Unable to create journal entry.' });
  }
});

coreRouter.post('/journal-entries/:id/post', requirePermission('accounting.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(journalEntries).where(eq(journalEntries.id, id));
    if (!existing) return res.status(404).json({ error: 'Journal entry not found.' });
    if (existing.status !== 'Draft') return res.status(400).json({ error: 'Only Draft journal entries can be posted.' });

    const lines = await db.select().from(journalEntryLines).where(eq(journalEntryLines.journalEntryId, id));
    const updated = await db.transaction(async (tx) => {
      const [je] = await tx
        .update(journalEntries)
        .set({ status: 'Posted', postedAt: new Date() })
        .where(eq(journalEntries.id, id))
        .returning();

      for (const l of lines) {
        if (toMoney(l.debit) > 0) {
          await syncSubledgerMovementTx(tx, {
            accountId: l.accountId,
            date: existing.postingDate,
            direction: 'in',
            amount: toMoney(l.debit),
            referenceNumber: existing.entryNumber,
            description: l.description || existing.description,
            sourceType: 'manual',
            sourceId: id,
            journalEntryId: id,
            userUid: req.authUser!.uid,
          });
        } else if (toMoney(l.credit) > 0) {
          await syncSubledgerMovementTx(tx, {
            accountId: l.accountId,
            date: existing.postingDate,
            direction: 'out',
            amount: toMoney(l.credit),
            referenceNumber: existing.entryNumber,
            description: l.description || existing.description,
            sourceType: 'manual',
            sourceId: id,
            journalEntryId: id,
            userUid: req.authUser!.uid,
          });
        }
      }
      return je;
    });

    await recordAuditLog({
      req,
      action: 'JOURNAL_POSTED',
      recordType: 'journal_entry',
      recordId: id,
      newValues: { entryNumber: updated.entryNumber, status: 'Posted' },
    });

    res.json({ entry: updated });
  } catch (err: any) {
    console.error('Post journal entry failed:', err);
    res.status(400).json({ error: err.message || 'Unable to post journal entry.' });
  }
});

coreRouter.post('/journal-entries/:id/reverse', requirePermission('accounting.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const reason = String(req.body.reason || 'Accounting adjustment reversal').trim();
    const today = getRiyadhDate();

    const reversal = await db.transaction(async (tx) => {
      return await reverseJournalEntryTx(tx, {
        originalEntryId: id,
        reversalDate: today,
        reason,
        userUid: req.authUser!.uid,
        userName: req.authUser!.fullName,
      });
    });

    await recordAuditLog({
      req,
      action: 'JOURNAL_REVERSED',
      recordType: 'journal_entry',
      recordId: id,
      newValues: { reversalEntryNumber: reversal.entryNumber, reason },
    });

    res.json({ reversalEntry: reversal });
  } catch (err: any) {
    console.error('Reverse journal entry failed:', err);
    res.status(400).json({ error: err.message || 'Unable to reverse journal entry.' });
  }
});
