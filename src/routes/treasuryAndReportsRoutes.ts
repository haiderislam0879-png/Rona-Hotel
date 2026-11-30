import { Router } from 'express';
import { and, asc, desc, eq, gte, lte } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  accounts,
  bankAccounts,
  bankReconciliations,
  bankTransactions,
  cashAccounts,
  cashReconciliations,
  cashTransactions,
  expenses,
  revenues,
  vatConfigs,
} from '../db/schema.ts';
import { recordAuditLog, requirePermission } from '../middleware/auth.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import { formatMoney, getRiyadhDate, toMoney } from '../lib/accounting.ts';
import {
  createJournalEntryTx,
  getBalanceSheet,
  getCashFlowReport,
  getGeneralLedger,
  getProfitAndLoss,
  getTrialBalance,
  getVatSummary,
} from '../services/accountingService.ts';

export const treasuryReportsRouter = Router();

// ==================== CASH MANAGEMENT ====================

treasuryReportsRouter.get('/cash/overview', requirePermission('cash.view'), async (req: AuthRequest, res) => {
  try {
    const accountId = req.query.cashAccountId ? Number(req.query.cashAccountId) : null;
    const dateFrom = req.query.dateFrom ? String(req.query.dateFrom) : '';
    const dateTo = req.query.dateTo ? String(req.query.dateTo) : '';

    const accts = await db.select().from(cashAccounts).orderBy(asc(cashAccounts.code));
    const txConds: any[] = [];
    if (accountId) txConds.push(eq(cashTransactions.cashAccountId, accountId));
    if (dateFrom) txConds.push(gte(cashTransactions.transactionDate, dateFrom));
    if (dateTo) txConds.push(lte(cashTransactions.transactionDate, dateTo));

    const txs = await db
      .select()
      .from(cashTransactions)
      .where(txConds.length > 0 ? and(...txConds) : undefined)
      .orderBy(desc(cashTransactions.transactionDate), desc(cashTransactions.id))
      .limit(200);

    const recs = await db
      .select()
      .from(cashReconciliations)
      .orderBy(desc(cashReconciliations.reconciliationDate), desc(cashReconciliations.id))
      .limit(50);

    res.json({
      cashAccounts: accts.map((a) => ({
        ...a,
        openingBalance: toMoney(a.openingBalance),
        currentBalance: toMoney(a.currentBalance),
      })),
      transactions: txs.map((t) => ({
        ...t,
        amount: toMoney(t.amount),
        balanceAfter: toMoney(t.balanceAfter),
      })),
      reconciliations: recs.map((r) => ({
        ...r,
        openingBalance: toMoney(r.openingBalance),
        totalReceipts: toMoney(r.totalReceipts),
        totalPayments: toMoney(r.totalPayments),
        totalAdjustments: toMoney(r.totalAdjustments),
        expectedClosingBalance: toMoney(r.expectedClosingBalance),
        actualCountedBalance: toMoney(r.actualCountedBalance),
        difference: toMoney(r.difference),
      })),
    });
  } catch (err) {
    console.error('Cash overview error:', err);
    res.status(500).json({ error: 'Unable to load cash management records.' });
  }
});

treasuryReportsRouter.post('/cash/transactions', requirePermission('cash.manage'), async (req: AuthRequest, res) => {
  try {
    const cashAccountId = Number(req.body.cashAccountId);
    const transactionDate = String(req.body.transactionDate || getRiyadhDate());
    const type = String(req.body.type || 'Adjustment'); // Receipt | Payment | Adjustment
    const offsetAccountId = Number(req.body.offsetAccountId);
    const amount = toMoney(req.body.amount);
    const referenceNumber = String(req.body.referenceNumber || '').trim();
    const description = String(req.body.description || '').trim();
    const adjustmentDirection = req.body.adjustmentDirection === 'decrease' ? 'decrease' : 'increase';

    if (!cashAccountId || !offsetAccountId || amount <= 0 || !description) {
      return res.status(400).json({ error: 'Cash register, offset GL account, positive amount, and description are required.' });
    }

    const created = await db.transaction(async (tx) => {
      const [cashAcct] = await tx.select().from(cashAccounts).where(eq(cashAccounts.id, cashAccountId));
      if (!cashAcct) throw new Error('Cash account not found.');

      const isIncrease = type === 'Receipt' || (type === 'Adjustment' && adjustmentDirection === 'increase');
      const newBalance = isIncrease
        ? toMoney(Number(cashAcct.currentBalance) + amount)
        : toMoney(Number(cashAcct.currentBalance) - amount);

      const jeLines = isIncrease
        ? [
            { accountId: cashAcct.accountId, description, debit: amount, credit: 0 },
            { accountId: offsetAccountId, description, debit: 0, credit: amount },
          ]
        : [
            { accountId: offsetAccountId, description, debit: amount, credit: 0 },
            { accountId: cashAcct.accountId, description, debit: 0, credit: amount },
          ];

      const je = await createJournalEntryTx(tx, {
        postingDate: transactionDate,
        description: `Cash ${type} (${cashAcct.code}): ${description}`,
        sourceType: 'cash_adjustment',
        status: 'Posted',
        lines: jeLines,
        createdByUid: req.authUser!.uid,
        createdByName: req.authUser!.fullName,
      });

      await tx.update(cashAccounts).set({ currentBalance: formatMoney(newBalance) }).where(eq(cashAccounts.id, cashAccountId));

      const [cashTx] = await tx
        .insert(cashTransactions)
        .values({
          cashAccountId,
          transactionDate,
          type,
          referenceNumber: referenceNumber || je.entryNumber,
          description,
          amount: formatMoney(isIncrease ? amount : -amount),
          balanceAfter: formatMoney(newBalance),
          sourceType: 'manual',
          sourceId: je.id,
          journalEntryId: je.id,
          createdByUid: req.authUser!.uid,
          isDemoData: false,
        })
        .returning();

      return cashTx;
    });

    await recordAuditLog({
      req,
      action: 'CASH_TRANSACTION_RECORDED',
      recordType: 'cash_transaction',
      recordId: created.id,
      newValues: { type, amount, cashAccountId },
    });

    res.status(201).json({ transaction: created });
  } catch (err: any) {
    console.error('Cash transaction failed:', err);
    res.status(400).json({ error: err.message || 'Unable to record cash transaction.' });
  }
});

treasuryReportsRouter.post('/cash/reconciliations', requirePermission('cash.manage'), async (req: AuthRequest, res) => {
  try {
    const cashAccountId = Number(req.body.cashAccountId);
    const reconciliationDate = String(req.body.reconciliationDate || getRiyadhDate());
    const actualCountedBalance = toMoney(req.body.actualCountedBalance);
    const notes = String(req.body.notes || '').trim();

    if (!cashAccountId) return res.status(400).json({ error: 'Cash account is required.' });
    const [cashAcct] = await db.select().from(cashAccounts).where(eq(cashAccounts.id, cashAccountId));
    if (!cashAcct) return res.status(404).json({ error: 'Cash account not found.' });

    const priorTxs = await db
      .select()
      .from(cashTransactions)
      .where(and(eq(cashTransactions.cashAccountId, cashAccountId), lte(cashTransactions.transactionDate, reconciliationDate)));

    let openingBalance = toMoney(cashAcct.openingBalance);
    let dayReceipts = 0;
    let dayPayments = 0;
    let dayAdjustments = 0;

    for (const t of priorTxs) {
      const amt = toMoney(t.amount);
      if (t.transactionDate < reconciliationDate) {
        if (t.type === 'Receipt') openingBalance = toMoney(openingBalance + Math.abs(amt));
        else if (t.type === 'Payment') openingBalance = toMoney(openingBalance - Math.abs(amt));
        else openingBalance = toMoney(openingBalance + amt);
      } else if (t.transactionDate === reconciliationDate) {
        if (t.type === 'Receipt') dayReceipts = toMoney(dayReceipts + Math.abs(amt));
        else if (t.type === 'Payment') dayPayments = toMoney(dayPayments + Math.abs(amt));
        else dayAdjustments = toMoney(dayAdjustments + amt);
      }
    }

    const expectedClosing = toMoney(openingBalance + dayReceipts - dayPayments + dayAdjustments);
    const difference = toMoney(actualCountedBalance - expectedClosing);
    const status = Math.abs(difference) < 0.01 ? 'Balanced' : 'Variance';

    const [rec] = await db
      .insert(cashReconciliations)
      .values({
        cashAccountId,
        reconciliationDate,
        openingBalance: formatMoney(openingBalance),
        totalReceipts: formatMoney(dayReceipts),
        totalPayments: formatMoney(dayPayments),
        totalAdjustments: formatMoney(dayAdjustments),
        expectedClosingBalance: formatMoney(expectedClosing),
        actualCountedBalance: formatMoney(actualCountedBalance),
        difference: formatMoney(difference),
        status,
        notes,
        reconciledByUid: req.authUser!.uid,
        reconciledByName: req.authUser!.fullName,
      })
      .returning();

    await recordAuditLog({
      req,
      action: 'CASH_RECONCILIATION_RECORDED',
      recordType: 'cash_reconciliation',
      recordId: rec.id,
      newValues: { reconciliationDate, expectedClosing, actualCountedBalance, difference, status },
    });

    res.status(201).json({ reconciliation: rec });
  } catch (err) {
    console.error('Cash reconciliation error:', err);
    res.status(500).json({ error: 'Unable to save cash reconciliation.' });
  }
});

// ==================== BANK MANAGEMENT ====================

treasuryReportsRouter.get('/banks/overview', requirePermission('bank.view'), async (req: AuthRequest, res) => {
  try {
    const bankAccountId = req.query.bankAccountId ? Number(req.query.bankAccountId) : null;
    const accts = await db.select().from(bankAccounts).orderBy(asc(bankAccounts.bankName));
    const txs = await db
      .select()
      .from(bankTransactions)
      .where(bankAccountId ? eq(bankTransactions.bankAccountId, bankAccountId) : undefined)
      .orderBy(desc(bankTransactions.transactionDate), desc(bankTransactions.id))
      .limit(200);
    const recs = await db
      .select()
      .from(bankReconciliations)
      .orderBy(desc(bankReconciliations.statementDate), desc(bankReconciliations.id))
      .limit(50);

    res.json({
      bankAccounts: accts.map((a) => ({
        ...a,
        openingBalance: toMoney(a.openingBalance),
        currentBalance: toMoney(a.currentBalance),
      })),
      transactions: txs.map((t) => ({
        ...t,
        amount: toMoney(t.amount),
        balanceAfter: toMoney(t.balanceAfter),
      })),
      reconciliations: recs.map((r) => ({
        ...r,
        openingBalance: toMoney(r.openingBalance),
        statementClosingBalance: toMoney(r.statementClosingBalance),
        bookClosingBalance: toMoney(r.bookClosingBalance),
        difference: toMoney(r.difference),
      })),
    });
  } catch (err) {
    console.error('Bank overview error:', err);
    res.status(500).json({ error: 'Unable to load bank accounts and transactions.' });
  }
});

treasuryReportsRouter.post('/banks/accounts', requirePermission('bank.manage'), async (req: AuthRequest, res) => {
  try {
    const bankName = String(req.body.bankName || '').trim();
    const accountName = String(req.body.accountName || '').trim();
    const last4 = String(req.body.last4Digits || '').replace(/\D/g, '').slice(-4).padStart(4, '0');
    const accountId = Number(req.body.accountId);
    const openingBalance = toMoney(req.body.openingBalance ?? 0);

    if (!bankName || !accountName || !accountId) {
      return res.status(400).json({ error: 'Bank name, account title, and linked GL asset account are required.' });
    }

    const [created] = await db
      .insert(bankAccounts)
      .values({
        bankName,
        accountName,
        ibanMasked: `SA•• •••• •••• •••• ${last4}`,
        accountNumberMasked: `••••••${last4}`,
        accountId,
        currency: 'SAR',
        openingBalance: formatMoney(openingBalance),
        currentBalance: formatMoney(openingBalance),
        isDemoData: false,
      })
      .returning();

    await recordAuditLog({
      req,
      action: 'BANK_ACCOUNT_ADDED',
      recordType: 'bank_account',
      recordId: created.id,
      newValues: { bankName, accountName, ibanMasked: created.ibanMasked },
    });

    res.status(201).json({ bankAccount: created });
  } catch (err) {
    console.error('Add bank account failed:', err);
    res.status(500).json({ error: 'Unable to add bank account.' });
  }
});

treasuryReportsRouter.post('/banks/transactions', requirePermission('bank.manage'), async (req: AuthRequest, res) => {
  try {
    const bankAccountId = Number(req.body.bankAccountId);
    const type = String(req.body.type || 'Deposit'); // Deposit | Withdrawal | Transfer
    const targetBankAccountId = req.body.targetBankAccountId ? Number(req.body.targetBankAccountId) : null;
    const offsetAccountId = req.body.offsetAccountId ? Number(req.body.offsetAccountId) : null;
    const transactionDate = String(req.body.transactionDate || getRiyadhDate());
    const amount = toMoney(req.body.amount);
    const referenceNumber = String(req.body.referenceNumber || '').trim();
    const description = String(req.body.description || '').trim();

    if (!bankAccountId || amount <= 0 || !description) {
      return res.status(400).json({ error: 'Bank account, positive amount, and description are required.' });
    }

    const result = await db.transaction(async (tx) => {
      const [srcBank] = await tx.select().from(bankAccounts).where(eq(bankAccounts.id, bankAccountId));
      if (!srcBank) throw new Error('Source bank account not found.');

      if (type === 'Transfer') {
        if (!targetBankAccountId || targetBankAccountId === bankAccountId) {
          throw new Error('Select a different destination bank account for transfer.');
        }
        const [dstBank] = await tx.select().from(bankAccounts).where(eq(bankAccounts.id, targetBankAccountId));
        if (!dstBank) throw new Error('Destination bank account not found.');

        const je = await createJournalEntryTx(tx, {
          postingDate: transactionDate,
          description: `Bank Transfer: ${srcBank.bankName} -> ${dstBank.bankName}: ${description}`,
          sourceType: 'bank_transfer',
          status: 'Posted',
          lines: [
            { accountId: dstBank.accountId, description, debit: amount, credit: 0 },
            { accountId: srcBank.accountId, description, debit: 0, credit: amount },
          ],
          createdByUid: req.authUser!.uid,
          createdByName: req.authUser!.fullName,
        });

        const srcNewBal = toMoney(Number(srcBank.currentBalance) - amount);
        const dstNewBal = toMoney(Number(dstBank.currentBalance) + amount);
        await tx.update(bankAccounts).set({ currentBalance: formatMoney(srcNewBal) }).where(eq(bankAccounts.id, srcBank.id));
        await tx.update(bankAccounts).set({ currentBalance: formatMoney(dstNewBal) }).where(eq(bankAccounts.id, dstBank.id));

        const [txOut] = await tx
          .insert(bankTransactions)
          .values({
            bankAccountId: srcBank.id,
            transactionDate,
            type: 'Transfer Out',
            referenceNumber: referenceNumber || je.entryNumber,
            description: `Transfer to ${dstBank.accountName}: ${description}`,
            amount: formatMoney(amount),
            balanceAfter: formatMoney(srcNewBal),
            journalEntryId: je.id,
            createdByUid: req.authUser!.uid,
          })
          .returning();

        await tx.insert(bankTransactions).values({
          bankAccountId: dstBank.id,
          transactionDate,
          type: 'Transfer In',
          referenceNumber: referenceNumber || je.entryNumber,
          description: `Transfer from ${srcBank.accountName}: ${description}`,
          amount: formatMoney(amount),
          balanceAfter: formatMoney(dstNewBal),
          journalEntryId: je.id,
          createdByUid: req.authUser!.uid,
        });

        return txOut;
      }

      if (!offsetAccountId) throw new Error('Offset GL account is required for bank deposit or withdrawal.');
      const isDeposit = type === 'Deposit';
      const newBal = isDeposit
        ? toMoney(Number(srcBank.currentBalance) + amount)
        : toMoney(Number(srcBank.currentBalance) - amount);

      const je = await createJournalEntryTx(tx, {
        postingDate: transactionDate,
        description: `Bank ${type} (${srcBank.bankName}): ${description}`,
        sourceType: 'bank_transfer',
        status: 'Posted',
        lines: isDeposit
          ? [
              { accountId: srcBank.accountId, description, debit: amount, credit: 0 },
              { accountId: offsetAccountId, description, debit: 0, credit: amount },
            ]
          : [
              { accountId: offsetAccountId, description, debit: amount, credit: 0 },
              { accountId: srcBank.accountId, description, debit: 0, credit: amount },
            ],
        createdByUid: req.authUser!.uid,
        createdByName: req.authUser!.fullName,
      });

      await tx.update(bankAccounts).set({ currentBalance: formatMoney(newBal) }).where(eq(bankAccounts.id, srcBank.id));

      const [bankTx] = await tx
        .insert(bankTransactions)
        .values({
          bankAccountId: srcBank.id,
          transactionDate,
          type: isDeposit ? 'Deposit' : 'Withdrawal',
          referenceNumber: referenceNumber || je.entryNumber,
          description,
          amount: formatMoney(amount),
          balanceAfter: formatMoney(newBal),
          journalEntryId: je.id,
          createdByUid: req.authUser!.uid,
        })
        .returning();

      return bankTx;
    });

    await recordAuditLog({
      req,
      action: 'BANK_TRANSACTION_RECORDED',
      recordType: 'bank_transaction',
      recordId: result.id,
      newValues: { type, amount, bankAccountId },
    });

    res.status(201).json({ transaction: result });
  } catch (err: any) {
    console.error('Bank transaction error:', err);
    res.status(400).json({ error: err.message || 'Unable to record bank transaction.' });
  }
});

treasuryReportsRouter.post('/banks/transactions/:id/toggle-reconcile', requirePermission('bank.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(bankTransactions).where(eq(bankTransactions.id, id));
    if (!existing) return res.status(404).json({ error: 'Bank transaction not found.' });

    const nextState = !existing.isReconciled;
    const [updated] = await db
      .update(bankTransactions)
      .set({ isReconciled: nextState, reconciledAt: nextState ? new Date() : null })
      .where(eq(bankTransactions.id, id))
      .returning();

    res.json({ transaction: updated });
  } catch (err) {
    console.error('Toggle bank reconcile error:', err);
    res.status(500).json({ error: 'Unable to update reconciliation status.' });
  }
});

treasuryReportsRouter.post('/banks/reconciliations', requirePermission('bank.manage'), async (req: AuthRequest, res) => {
  try {
    const bankAccountId = Number(req.body.bankAccountId);
    const statementDate = String(req.body.statementDate || getRiyadhDate());
    const statementClosingBalance = toMoney(req.body.statementClosingBalance);
    const notes = String(req.body.notes || '').trim();

    const [bankAcct] = await db.select().from(bankAccounts).where(eq(bankAccounts.id, bankAccountId));
    if (!bankAcct) return res.status(404).json({ error: 'Bank account not found.' });

    const bookClosingBalance = toMoney(bankAcct.currentBalance);
    const difference = toMoney(statementClosingBalance - bookClosingBalance);
    const status = Math.abs(difference) < 0.01 ? 'Reconciled' : 'Discrepancy';

    const [rec] = await db
      .insert(bankReconciliations)
      .values({
        bankAccountId,
        statementDate,
        openingBalance: bankAcct.openingBalance,
        statementClosingBalance: formatMoney(statementClosingBalance),
        bookClosingBalance: formatMoney(bookClosingBalance),
        difference: formatMoney(difference),
        status,
        notes,
        reconciledByUid: req.authUser!.uid,
        reconciledByName: req.authUser!.fullName,
      })
      .returning();

    await recordAuditLog({
      req,
      action: 'BANK_RECONCILIATION_SAVED',
      recordType: 'bank_reconciliation',
      recordId: rec.id,
      newValues: { statementDate, statementClosingBalance, bookClosingBalance, difference, status },
    });

    res.status(201).json({ reconciliation: rec });
  } catch (err) {
    console.error('Bank reconciliation error:', err);
    res.status(500).json({ error: 'Unable to save bank reconciliation.' });
  }
});

// ==================== SAUDI VAT MODULE ====================

treasuryReportsRouter.get('/vat/configs', requirePermission('vat.view'), async (_req: AuthRequest, res) => {
  try {
    const configs = await db.select().from(vatConfigs).orderBy(asc(vatConfigs.id));
    res.json({
      configs: configs.map((c) => ({ ...c, ratePercent: toMoney(c.ratePercent) })),
    });
  } catch (err) {
    console.error('VAT configs error:', err);
    res.status(500).json({ error: 'Unable to load VAT configurations.' });
  }
});

treasuryReportsRouter.post('/vat/configs', requirePermission('vat.manage'), async (req: AuthRequest, res) => {
  try {
    const code = String(req.body.code || '').trim().toUpperCase();
    const name = String(req.body.name || '').trim();
    const ratePercent = toMoney(req.body.ratePercent);
    const classification = String(req.body.classification || 'Standard Rated');
    const appliesTo = String(req.body.appliesTo || 'Both');
    const description = String(req.body.description || '');

    if (!code || !name || ratePercent < 0 || ratePercent > 100) {
      return res.status(400).json({ error: 'Valid VAT code, name, and rate (0-100%) are required.' });
    }

    const [created] = await db
      .insert(vatConfigs)
      .values({
        code,
        name,
        ratePercent: formatMoney(ratePercent),
        classification,
        appliesTo,
        isDefault: Boolean(req.body.isDefault),
        isActive: true,
        description,
      })
      .returning();

    await recordAuditLog({
      req,
      action: 'VAT_CONFIG_CREATED',
      recordType: 'vat_config',
      recordId: created.id,
      newValues: created,
    });

    res.status(201).json({ config: created });
  } catch (err: any) {
    console.error('Create VAT config error:', err);
    res.status(400).json({ error: err.message || 'Unable to create VAT configuration.' });
  }
});

treasuryReportsRouter.patch('/vat/configs/:id', requirePermission('vat.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(vatConfigs).where(eq(vatConfigs.id, id));
    if (!existing) return res.status(404).json({ error: 'VAT configuration not found.' });

    const [updated] = await db
      .update(vatConfigs)
      .set({
        name: req.body.name ?? existing.name,
        ratePercent: req.body.ratePercent !== undefined ? formatMoney(req.body.ratePercent) : existing.ratePercent,
        classification: req.body.classification ?? existing.classification,
        isActive: req.body.isActive !== undefined ? Boolean(req.body.isActive) : existing.isActive,
        description: req.body.description ?? existing.description,
        updatedAt: new Date(),
      })
      .where(eq(vatConfigs.id, id))
      .returning();

    await recordAuditLog({
      req,
      action: 'VAT_CONFIG_UPDATED',
      recordType: 'vat_config',
      recordId: id,
      previousValues: existing,
      newValues: updated,
    });

    res.json({ config: updated });
  } catch (err) {
    console.error('Update VAT config error:', err);
    res.status(500).json({ error: 'Unable to update VAT configuration.' });
  }
});

treasuryReportsRouter.get('/vat/summary', requirePermission('vat.view'), async (req: AuthRequest, res) => {
  try {
    const dateFrom = req.query.dateFrom ? String(req.query.dateFrom) : undefined;
    const dateTo = req.query.dateTo ? String(req.query.dateTo) : undefined;
    const period = req.query.period ? String(req.query.period) : undefined;
    const summary = await getVatSummary(dateFrom, dateTo, period);
    res.json(summary);
  } catch (err) {
    console.error('VAT summary error:', err);
    res.status(500).json({ error: 'Unable to compute Saudi VAT summary.' });
  }
});

// ==================== FINANCIAL REPORTS ====================

async function computeReportData(reportType: string, dateFrom?: string, dateTo?: string, accountId?: number) {
  switch (reportType) {
    case 'pnl':
      return await getProfitAndLoss(dateFrom, dateTo);
    case 'trial-balance':
      return await getTrialBalance(dateFrom, dateTo, accountId);
    case 'general-ledger':
      return { lines: await getGeneralLedger(dateFrom, dateTo, accountId) };
    case 'cash-flow':
      return await getCashFlowReport(dateFrom, dateTo);
    case 'balance-sheet':
      return await getBalanceSheet(dateTo);
    case 'vat-summary':
      return await getVatSummary(dateFrom, dateTo);
    case 'daily-revenue': {
      const conds = [eq(revenues.status, 'Posted')];
      if (dateFrom) conds.push(gte(revenues.transactionDate, dateFrom));
      if (dateTo) conds.push(lte(revenues.transactionDate, dateTo));
      const rows = await db.select().from(revenues).where(and(...conds)).orderBy(desc(revenues.transactionDate));
      return {
        rows: rows.map((r) => ({
          date: r.transactionDate,
          code: r.transactionCode,
          category: r.category,
          description: r.description,
          paymentMethod: r.paymentMethod,
          netAmount: toMoney(r.amountBeforeVat),
          vatAmount: toMoney(r.vatAmount),
          totalAmount: toMoney(r.totalAmount),
        })),
      };
    }
    case 'monthly-revenue': {
      const conds = [eq(revenues.status, 'Posted')];
      if (dateFrom) conds.push(gte(revenues.transactionDate, dateFrom));
      if (dateTo) conds.push(lte(revenues.transactionDate, dateTo));
      const rows = await db.select().from(revenues).where(and(...conds));
      const byMonth = new Map<string, { month: string; netAmount: number; vatAmount: number; totalAmount: number; count: number }>();
      for (const r of rows) {
        const m = r.transactionDate.slice(0, 7);
        const cur = byMonth.get(m) ?? { month: m, netAmount: 0, vatAmount: 0, totalAmount: 0, count: 0 };
        cur.netAmount = toMoney(cur.netAmount + Number(r.amountBeforeVat));
        cur.vatAmount = toMoney(cur.vatAmount + Number(r.vatAmount));
        cur.totalAmount = toMoney(cur.totalAmount + Number(r.totalAmount));
        cur.count += 1;
        byMonth.set(m, cur);
      }
      return { rows: Array.from(byMonth.values()).sort((a, b) => b.month.localeCompare(a.month)) };
    }
    case 'daily-expense': {
      const conds = [eq(expenses.status, 'Posted')];
      if (dateFrom) conds.push(gte(expenses.expenseDate, dateFrom));
      if (dateTo) conds.push(lte(expenses.expenseDate, dateTo));
      const rows = await db.select().from(expenses).where(and(...conds)).orderBy(desc(expenses.expenseDate));
      return {
        rows: rows.map((e) => ({
          date: e.expenseDate,
          code: e.expenseCode,
          category: e.category,
          supplier: e.supplierName,
          invoiceNumber: e.invoiceNumber,
          netAmount: toMoney(e.amountExclVat),
          vatAmount: toMoney(e.vatAmount),
          totalAmount: toMoney(e.totalAmount),
        })),
      };
    }
    case 'monthly-expense': {
      const conds = [eq(expenses.status, 'Posted')];
      if (dateFrom) conds.push(gte(expenses.expenseDate, dateFrom));
      if (dateTo) conds.push(lte(expenses.expenseDate, dateTo));
      const rows = await db.select().from(expenses).where(and(...conds));
      const byMonth = new Map<string, { month: string; netAmount: number; vatAmount: number; totalAmount: number; count: number }>();
      for (const e of rows) {
        const m = e.expenseDate.slice(0, 7);
        const cur = byMonth.get(m) ?? { month: m, netAmount: 0, vatAmount: 0, totalAmount: 0, count: 0 };
        cur.netAmount = toMoney(cur.netAmount + Number(e.amountExclVat));
        cur.vatAmount = toMoney(cur.vatAmount + Number(e.vatAmount));
        cur.totalAmount = toMoney(cur.totalAmount + Number(e.totalAmount));
        cur.count += 1;
        byMonth.set(m, cur);
      }
      return { rows: Array.from(byMonth.values()).sort((a, b) => b.month.localeCompare(a.month)) };
    }
    case 'cash-report': {
      const accts = await db.select().from(cashAccounts);
      const conds: any[] = [];
      if (dateFrom) conds.push(gte(cashTransactions.transactionDate, dateFrom));
      if (dateTo) conds.push(lte(cashTransactions.transactionDate, dateTo));
      const txs = await db
        .select()
        .from(cashTransactions)
        .where(conds.length > 0 ? and(...conds) : undefined)
        .orderBy(desc(cashTransactions.transactionDate), desc(cashTransactions.id));
      return {
        accounts: accts.map((a) => ({ ...a, currentBalance: toMoney(a.currentBalance) })),
        rows: txs.map((t) => ({ ...t, amount: toMoney(t.amount), balanceAfter: toMoney(t.balanceAfter) })),
      };
    }
    case 'bank-report': {
      const accts = await db.select().from(bankAccounts);
      const conds: any[] = [];
      if (dateFrom) conds.push(gte(bankTransactions.transactionDate, dateFrom));
      if (dateTo) conds.push(lte(bankTransactions.transactionDate, dateTo));
      const txs = await db
        .select()
        .from(bankTransactions)
        .where(conds.length > 0 ? and(...conds) : undefined)
        .orderBy(desc(bankTransactions.transactionDate), desc(bankTransactions.id));
      return {
        accounts: accts.map((a) => ({ ...a, currentBalance: toMoney(a.currentBalance) })),
        rows: txs.map((t) => ({ ...t, amount: toMoney(t.amount), balanceAfter: toMoney(t.balanceAfter) })),
      };
    }
    default:
      throw new Error(`Unknown report type: ${reportType}`);
  }
}

treasuryReportsRouter.get('/reports/:reportType', requirePermission('reports.view'), async (req: AuthRequest, res) => {
  try {
    const reportType = String(req.params.reportType);
    const dateFrom = req.query.dateFrom ? String(req.query.dateFrom) : undefined;
    const dateTo = req.query.dateTo ? String(req.query.dateTo) : undefined;
    const accountId = req.query.accountId ? Number(req.query.accountId) : undefined;

    const data = await computeReportData(reportType, dateFrom, dateTo, accountId);

    await recordAuditLog({
      req,
      action: 'REPORT_GENERATED',
      recordType: 'report',
      recordId: reportType,
      newValues: { dateFrom, dateTo, accountId },
    });

    res.json({ reportType, dateFrom: dateFrom ?? null, dateTo: dateTo ?? null, data });
  } catch (err: any) {
    console.error('Report generation error:', err);
    res.status(400).json({ error: err.message || 'Unable to generate report.' });
  }
});

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

treasuryReportsRouter.get('/reports/:reportType/export.csv', requirePermission('reports.export'), async (req: AuthRequest, res) => {
  try {
    const reportType = String(req.params.reportType);
    const dateFrom = req.query.dateFrom ? String(req.query.dateFrom) : undefined;
    const dateTo = req.query.dateTo ? String(req.query.dateTo) : undefined;
    const accountId = req.query.accountId ? Number(req.query.accountId) : undefined;

    const data: any = await computeReportData(reportType, dateFrom, dateTo, accountId);

    let headers: string[] = [];
    let csvRows: unknown[][] = [];

    if (reportType === 'trial-balance') {
      headers = ['Account Code', 'Account Name', 'Type', 'Period Debit (SAR)', 'Period Credit (SAR)', 'Debit Balance (SAR)', 'Credit Balance (SAR)'];
      csvRows = data.items.map((i: any) => [i.code, i.name, i.accountType, i.periodDebit, i.periodCredit, i.debitBalance, i.creditBalance]);
    } else if (reportType === 'pnl') {
      headers = ['Section', 'Account Code', 'Account Name', 'Amount (SAR)'];
      csvRows = [
        ...data.revenueItems.map((r: any) => ['Revenue', r.code, r.name, r.amount]),
        ['Subtotal', '', 'Total Revenue', data.totalRevenue],
        ...data.expenseItems.map((e: any) => ['Expense', e.code, e.name, e.amount]),
        ['Subtotal', '', 'Total Expenses', data.totalExpenses],
        ['Summary', '', 'Net Profit', data.netProfit],
      ];
    } else if (reportType === 'balance-sheet') {
      headers = ['Section', 'Account Code', 'Account Name', 'Balance (SAR)'];
      csvRows = [
        ...data.assets.map((a: any) => ['Asset', a.code, a.name, a.balance]),
        ['Subtotal', '', 'Total Assets', data.totalAssets],
        ...data.liabilities.map((l: any) => ['Liability', l.code, l.name, l.balance]),
        ['Subtotal', '', 'Total Liabilities', data.totalLiabilities],
        ...data.equityAccounts.map((e: any) => ['Equity', e.code, e.name, e.balance]),
        ['Equity', '', 'Current Period Net Profit', data.currentPeriodNetProfit],
        ['Summary', '', 'Total Liabilities & Equity', data.totalLiabilitiesAndEquity],
      ];
    } else if (reportType === 'general-ledger') {
      headers = ['Entry #', 'Date', 'Account Code', 'Account Name', 'Description', 'Debit (SAR)', 'Credit (SAR)', 'Status'];
      csvRows = data.lines.map((l: any) => [l.entryNumber, l.postingDate, l.accountCode, l.accountName, l.description, l.debit, l.credit, l.entryStatus]);
    } else if (reportType === 'vat-summary') {
      headers = ['Period', 'Date', 'Direction', 'Classification', 'Rate %', 'Taxable Amount (SAR)', 'VAT Amount (SAR)', 'Reference'];
      csvRows = data.records.map((r: any) => [r.period, r.recordDate, r.direction, r.taxClassification, r.vatRate, r.taxableAmount, r.vatAmount, r.referenceNumber]);
    } else if (reportType === 'cash-flow') {
      headers = ['Type', 'Date', 'Entry #', 'Account', 'Description', 'Amount (SAR)'];
      csvRows = [
        ...data.inflows.map((i: any) => ['Inflow', i.date, i.entryNumber, `${i.accountCode} ${i.accountName}`, i.description, i.amount]),
        ...data.outflows.map((o: any) => ['Outflow', o.date, o.entryNumber, `${o.accountCode} ${o.accountName}`, o.description, o.amount]),
      ];
    } else if (Array.isArray(data.rows)) {
      const keys = data.rows.length > 0 ? Object.keys(data.rows[0]) : ['Info'];
      headers = keys;
      csvRows = data.rows.map((r: any) => keys.map((k) => r[k]));
    }

    const csv = [headers.map(escapeCsvCell).join(','), ...csvRows.map((row) => row.map(escapeCsvCell).join(','))].join('\n');

    await recordAuditLog({
      req,
      action: 'REPORT_EXPORTED_CSV',
      recordType: 'report',
      recordId: reportType,
      newValues: { dateFrom, dateTo, rowCount: csvRows.length },
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="hotel-rona-${reportType}-${getRiyadhDate()}.csv"`);
    res.send('\uFEFF' + csv);
  } catch (err: any) {
    console.error('CSV export error:', err);
    res.status(400).json({ error: err.message || 'Unable to export CSV.' });
  }
});
