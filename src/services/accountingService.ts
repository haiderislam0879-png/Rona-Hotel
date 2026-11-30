import { and, asc, desc, eq, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  accounts,
  bankAccounts,
  bankTransactions,
  cashAccounts,
  cashTransactions,
  expenses,
  journalEntries,
  journalEntryLines,
  revenues,
  vatRecords,
} from '../db/schema.ts';
import {
  formatMoney,
  toMoney,
  validateBalancedJournalLines,
} from '../lib/accounting.ts';
import type { JournalLineInput } from '../lib/accounting.ts';

export async function generateNextSequenceCode(prefix: string, table: 'revenue' | 'expense' | 'journal' | 'ministry' | 'backup'): Promise<string> {
  const year = new Date().getFullYear();
  const stamp = Date.now().toString().slice(-4);
  const rand = Math.floor(100 + Math.random() * 900);
  if (table === 'revenue') {
    const [{ cnt }] = await db.select({ cnt: sql<number>`count(*)::int` }).from(revenues);
    return `${prefix}-${year}-${String(cnt + 1).padStart(4, '0')}-${rand}`;
  }
  if (table === 'expense') {
    const [{ cnt }] = await db.select({ cnt: sql<number>`count(*)::int` }).from(expenses);
    return `${prefix}-${year}-${String(cnt + 1).padStart(4, '0')}-${rand}`;
  }
  if (table === 'journal') {
    const [{ cnt }] = await db.select({ cnt: sql<number>`count(*)::int` }).from(journalEntries);
    return `${prefix}-${year}-${String(cnt + 1).padStart(4, '0')}-${stamp}`;
  }
  return `${prefix}-${year}-${stamp}-${rand}`;
}

export async function createJournalEntryTx(
  tx: any,
  params: {
    postingDate: string;
    description: string;
    sourceType: string;
    sourceId?: number | null;
    reversedEntryId?: number | null;
    status: 'Draft' | 'Posted';
    lines: JournalLineInput[];
    createdByUid: string;
    createdByName: string;
    isDemoData?: boolean;
  },
) {
  const validation = validateBalancedJournalLines(params.lines);
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid double-entry journal lines.');
  }

  const [{ cnt }] = await tx.select({ cnt: sql<number>`count(*)::int` }).from(journalEntries);
  const entryNumber = `JE-${params.postingDate.slice(0, 4)}-${String(cnt + 1).padStart(5, '0')}-${Math.floor(10 + Math.random() * 89)}`;

  const [entry] = await tx
    .insert(journalEntries)
    .values({
      entryNumber,
      postingDate: params.postingDate,
      description: params.description,
      sourceType: params.sourceType,
      sourceId: params.sourceId ?? null,
      reversedEntryId: params.reversedEntryId ?? null,
      status: params.status,
      totalDebit: formatMoney(validation.totalDebit),
      totalCredit: formatMoney(validation.totalCredit),
      isDemoData: Boolean(params.isDemoData),
      createdByUid: params.createdByUid,
      createdByName: params.createdByName,
      postedAt: params.status === 'Posted' ? new Date() : null,
    })
    .returning();

  await tx.insert(journalEntryLines).values(
    params.lines.map((line, index) => ({
      journalEntryId: entry.id,
      accountId: line.accountId,
      description: line.description || params.description,
      debit: formatMoney(line.debit),
      credit: formatMoney(line.credit),
      lineOrder: index + 1,
    })),
  );

  return entry;
}

export async function reverseJournalEntryTx(
  tx: any,
  params: {
    originalEntryId: number;
    reversalDate: string;
    reason: string;
    userUid: string;
    userName: string;
  },
) {
  const [original] = await tx.select().from(journalEntries).where(eq(journalEntries.id, params.originalEntryId));
  if (!original) {
    throw new Error('Original journal entry not found.');
  }
  if (original.status === 'Draft') {
    throw new Error('Draft journal entries cannot be reversed; post or discard them instead.');
  }
  if (original.status === 'Reversed') {
    throw new Error('This journal entry has already been reversed.');
  }

  const origLines = await tx
    .select()
    .from(journalEntryLines)
    .where(eq(journalEntryLines.journalEntryId, original.id))
    .orderBy(asc(journalEntryLines.lineOrder));

  const reversedLines: JournalLineInput[] = origLines.map((l: any) => ({
    accountId: l.accountId,
    description: `Reversal of ${original.entryNumber}: ${l.description}`,
    debit: toMoney(l.credit),
    credit: toMoney(l.debit),
  }));

  const reversalEntry = await createJournalEntryTx(tx, {
    postingDate: params.reversalDate,
    description: `Reversal of ${original.entryNumber} (${params.reason})`,
    sourceType: 'reversal',
    sourceId: original.id,
    reversedEntryId: original.id,
    status: 'Posted',
    lines: reversedLines,
    createdByUid: params.userUid,
    createdByName: params.userName,
    isDemoData: original.isDemoData,
  });

  await tx.update(journalEntries).set({ status: 'Reversed' }).where(eq(journalEntries.id, original.id));

  return reversalEntry;
}

export async function syncSubledgerMovementTx(
  tx: any,
  params: {
    accountId: number;
    date: string;
    direction: 'in' | 'out';
    amount: number;
    referenceNumber: string;
    description: string;
    sourceType: string;
    sourceId: number;
    journalEntryId: number;
    userUid: string;
    isDemoData?: boolean;
  },
) {
  const absAmt = toMoney(params.amount);
  if (absAmt <= 0) return;

  // Check if accountId maps to a Cash Account
  const [cashAcct] = await tx.select().from(cashAccounts).where(eq(cashAccounts.accountId, params.accountId));
  if (cashAcct) {
    const newBalance =
      params.direction === 'in'
        ? toMoney(Number(cashAcct.currentBalance) + absAmt)
        : toMoney(Number(cashAcct.currentBalance) - absAmt);
    await tx.update(cashAccounts).set({ currentBalance: formatMoney(newBalance) }).where(eq(cashAccounts.id, cashAcct.id));
    await tx.insert(cashTransactions).values({
      cashAccountId: cashAcct.id,
      transactionDate: params.date,
      type: params.direction === 'in' ? 'Receipt' : 'Payment',
      referenceNumber: params.referenceNumber,
      description: params.description,
      amount: formatMoney(absAmt),
      balanceAfter: formatMoney(newBalance),
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      journalEntryId: params.journalEntryId,
      createdByUid: params.userUid,
      isDemoData: Boolean(params.isDemoData),
    });
    return;
  }

  // Check if accountId maps to a Bank Account
  const [bankAcct] = await tx.select().from(bankAccounts).where(eq(bankAccounts.accountId, params.accountId));
  if (bankAcct) {
    const newBalance =
      params.direction === 'in'
        ? toMoney(Number(bankAcct.currentBalance) + absAmt)
        : toMoney(Number(bankAcct.currentBalance) - absAmt);
    await tx.update(bankAccounts).set({ currentBalance: formatMoney(newBalance) }).where(eq(bankAccounts.id, bankAcct.id));
    await tx.insert(bankTransactions).values({
      bankAccountId: bankAcct.id,
      transactionDate: params.date,
      type: params.direction === 'in' ? 'Deposit' : 'Withdrawal',
      referenceNumber: params.referenceNumber,
      description: params.description,
      amount: formatMoney(absAmt),
      balanceAfter: formatMoney(newBalance),
      isReconciled: false,
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      journalEntryId: params.journalEntryId,
      createdByUid: params.userUid,
      isDemoData: Boolean(params.isDemoData),
    });
  }
}

export async function getTrialBalance(dateFrom?: string, dateTo?: string, accountIdFilter?: number) {
  const allAccounts = await db.select().from(accounts).orderBy(asc(accounts.code));
  const conditions = [ne(journalEntries.status, 'Draft')];
  if (dateFrom) conditions.push(gte(journalEntries.postingDate, dateFrom));
  if (dateTo) conditions.push(lte(journalEntries.postingDate, dateTo));
  if (accountIdFilter) conditions.push(eq(journalEntryLines.accountId, accountIdFilter));

  const rows = await db
    .select({
      accountId: journalEntryLines.accountId,
      totalDebit: sql<string>`coalesce(sum(${journalEntryLines.debit}), 0)`,
      totalCredit: sql<string>`coalesce(sum(${journalEntryLines.credit}), 0)`,
    })
    .from(journalEntryLines)
    .innerJoin(journalEntries, eq(journalEntryLines.journalEntryId, journalEntries.id))
    .where(and(...conditions))
    .groupBy(journalEntryLines.accountId);

  const sumsByAcct = new Map(rows.map((r) => [r.accountId, { debit: toMoney(r.totalDebit), credit: toMoney(r.totalCredit) }]));

  const items = allAccounts
    .filter((a) => !accountIdFilter || a.id === accountIdFilter)
    .map((acct) => {
      const sums = sumsByAcct.get(acct.id) || { debit: 0, credit: 0 };
      const netDebit = toMoney(sums.debit - sums.credit);
      const debitBalance = netDebit > 0 ? netDebit : 0;
      const creditBalance = netDebit < 0 ? Math.abs(netDebit) : 0;
      return {
        accountId: acct.id,
        code: acct.code,
        name: acct.name,
        accountType: acct.accountType,
        normalBalance: acct.normalBalance,
        periodDebit: sums.debit,
        periodCredit: sums.credit,
        debitBalance,
        creditBalance,
      };
    });

  const totals = items.reduce(
    (acc, item) => ({
      periodDebit: toMoney(acc.periodDebit + item.periodDebit),
      periodCredit: toMoney(acc.periodCredit + item.periodCredit),
      debitBalance: toMoney(acc.debitBalance + item.debitBalance),
      creditBalance: toMoney(acc.creditBalance + item.creditBalance),
    }),
    { periodDebit: 0, periodCredit: 0, debitBalance: 0, creditBalance: 0 },
  );

  return {
    items,
    totals,
    isBalanced: Math.abs(totals.debitBalance - totals.creditBalance) < 0.01,
  };
}

export async function getProfitAndLoss(dateFrom?: string, dateTo?: string) {
  const tb = await getTrialBalance(dateFrom, dateTo);
  const revenueItems = tb.items
    .filter((i) => i.accountType === 'Revenue')
    .map((i) => ({ ...i, amount: toMoney(i.periodCredit - i.periodDebit) }));
  const expenseItems = tb.items
    .filter((i) => i.accountType === 'Expense')
    .map((i) => ({ ...i, amount: toMoney(i.periodDebit - i.periodCredit) }));

  const totalRevenue = toMoney(revenueItems.reduce((s, r) => s + r.amount, 0));
  const totalExpenses = toMoney(expenseItems.reduce((s, e) => s + e.amount, 0));
  const netProfit = toMoney(totalRevenue - totalExpenses);

  return {
    revenueItems,
    expenseItems,
    totalRevenue,
    totalExpenses,
    netProfit,
    profitMarginPercent: totalRevenue > 0 ? toMoney((netProfit / totalRevenue) * 100) : 0,
  };
}

export async function getBalanceSheet(asOfDate?: string) {
  const tb = await getTrialBalance(undefined, asOfDate);
  const assets = tb.items
    .filter((i) => i.accountType === 'Asset')
    .map((i) => ({ ...i, balance: toMoney(i.periodDebit - i.periodCredit) }));
  const liabilities = tb.items
    .filter((i) => i.accountType === 'Liability')
    .map((i) => ({ ...i, balance: toMoney(i.periodCredit - i.periodDebit) }));
  const equityAccounts = tb.items
    .filter((i) => i.accountType === 'Equity')
    .map((i) => ({ ...i, balance: toMoney(i.periodCredit - i.periodDebit) }));

  const pnl = await getProfitAndLoss(undefined, asOfDate);
  const totalAssets = toMoney(assets.reduce((s, a) => s + a.balance, 0));
  const totalLiabilities = toMoney(liabilities.reduce((s, l) => s + l.balance, 0));
  const totalEquityBeforeCurrent = toMoney(equityAccounts.reduce((s, e) => s + e.balance, 0));
  const totalEquity = toMoney(totalEquityBeforeCurrent + pnl.netProfit);
  const totalLiabilitiesAndEquity = toMoney(totalLiabilities + totalEquity);

  return {
    assets,
    liabilities,
    equityAccounts,
    currentPeriodNetProfit: pnl.netProfit,
    totalAssets,
    totalLiabilities,
    totalEquity,
    totalLiabilitiesAndEquity,
    isBalanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) < 0.02,
  };
}

export async function getGeneralLedger(dateFrom?: string, dateTo?: string, accountIdFilter?: number) {
  const conditions = [ne(journalEntries.status, 'Draft')];
  if (dateFrom) conditions.push(gte(journalEntries.postingDate, dateFrom));
  if (dateTo) conditions.push(lte(journalEntries.postingDate, dateTo));
  if (accountIdFilter) conditions.push(eq(journalEntryLines.accountId, accountIdFilter));

  const lines = await db
    .select({
      lineId: journalEntryLines.id,
      journalEntryId: journalEntries.id,
      entryNumber: journalEntries.entryNumber,
      postingDate: journalEntries.postingDate,
      entryStatus: journalEntries.status,
      sourceType: journalEntries.sourceType,
      accountId: accounts.id,
      accountCode: accounts.code,
      accountName: accounts.name,
      accountType: accounts.accountType,
      normalBalance: accounts.normalBalance,
      description: journalEntryLines.description,
      debit: journalEntryLines.debit,
      credit: journalEntryLines.credit,
    })
    .from(journalEntryLines)
    .innerJoin(journalEntries, eq(journalEntryLines.journalEntryId, journalEntries.id))
    .innerJoin(accounts, eq(journalEntryLines.accountId, accounts.id))
    .where(and(...conditions))
    .orderBy(asc(accounts.code), asc(journalEntries.postingDate), asc(journalEntries.id), asc(journalEntryLines.lineOrder));

  return lines.map((l) => ({
    ...l,
    debit: toMoney(l.debit),
    credit: toMoney(l.credit),
  }));
}

export async function getCashFlowReport(dateFrom?: string, dateTo?: string) {
  const cashAndBankAccounts = await db
    .select()
    .from(accounts)
    .where(inArray(accounts.code, ['1010', '1020', '1110', '1120']));
  const cashAccountIds = cashAndBankAccounts.map((a) => a.id);

  if (cashAccountIds.length === 0) {
    return { inflows: [], outflows: [], totalInflows: 0, totalOutflows: 0, netCashFlow: 0 };
  }

  const conditions = [
    ne(journalEntries.status, 'Draft'),
    inArray(journalEntryLines.accountId, cashAccountIds),
  ];
  if (dateFrom) conditions.push(gte(journalEntries.postingDate, dateFrom));
  if (dateTo) conditions.push(lte(journalEntries.postingDate, dateTo));

  const movements = await db
    .select({
      date: journalEntries.postingDate,
      entryNumber: journalEntries.entryNumber,
      sourceType: journalEntries.sourceType,
      accountCode: accounts.code,
      accountName: accounts.name,
      description: journalEntryLines.description,
      debit: journalEntryLines.debit,
      credit: journalEntryLines.credit,
    })
    .from(journalEntryLines)
    .innerJoin(journalEntries, eq(journalEntryLines.journalEntryId, journalEntries.id))
    .innerJoin(accounts, eq(journalEntryLines.accountId, accounts.id))
    .where(and(...conditions))
    .orderBy(desc(journalEntries.postingDate), desc(journalEntries.id));

  const inflows = movements
    .filter((m) => toMoney(m.debit) > 0)
    .map((m) => ({ ...m, amount: toMoney(m.debit) }));
  const outflows = movements
    .filter((m) => toMoney(m.credit) > 0)
    .map((m) => ({ ...m, amount: toMoney(m.credit) }));

  const totalInflows = toMoney(inflows.reduce((s, r) => s + r.amount, 0));
  const totalOutflows = toMoney(outflows.reduce((s, r) => s + r.amount, 0));

  return {
    inflows,
    outflows,
    totalInflows,
    totalOutflows,
    netCashFlow: toMoney(totalInflows - totalOutflows),
  };
}

export async function getVatSummary(dateFrom?: string, dateTo?: string, period?: string) {
  const conditions: any[] = [];
  if (period) conditions.push(eq(vatRecords.period, period));
  if (dateFrom) conditions.push(gte(vatRecords.recordDate, dateFrom));
  if (dateTo) conditions.push(lte(vatRecords.recordDate, dateTo));

  const records = await db
    .select()
    .from(vatRecords)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(vatRecords.recordDate), desc(vatRecords.id));

  let taxableRevenue = 0;
  let outputVat = 0;
  let taxableExpenses = 0;
  let inputVat = 0;

  const byClassification: Record<string, { taxableRevenue: number; outputVat: number; taxableExpenses: number; inputVat: number }> = {};

  for (const r of records) {
    const taxable = toMoney(r.taxableAmount);
    const vat = toMoney(r.vatAmount);
    if (!byClassification[r.taxClassification]) {
      byClassification[r.taxClassification] = { taxableRevenue: 0, outputVat: 0, taxableExpenses: 0, inputVat: 0 };
    }
    if (r.direction === 'Output VAT') {
      taxableRevenue = toMoney(taxableRevenue + taxable);
      outputVat = toMoney(outputVat + vat);
      byClassification[r.taxClassification].taxableRevenue = toMoney(byClassification[r.taxClassification].taxableRevenue + taxable);
      byClassification[r.taxClassification].outputVat = toMoney(byClassification[r.taxClassification].outputVat + vat);
    } else {
      taxableExpenses = toMoney(taxableExpenses + taxable);
      inputVat = toMoney(inputVat + vat);
      byClassification[r.taxClassification].taxableExpenses = toMoney(byClassification[r.taxClassification].taxableExpenses + taxable);
      byClassification[r.taxClassification].inputVat = toMoney(byClassification[r.taxClassification].inputVat + vat);
    }
  }

  return {
    taxableRevenue,
    outputVat,
    taxableExpenses,
    inputVat,
    netVatPayable: toMoney(outputVat - inputVat),
    byClassification: Object.entries(byClassification).map(([classification, totals]) => ({
      classification,
      ...totals,
    })),
    records: records.map((r) => ({
      ...r,
      vatRate: toMoney(r.vatRate),
      taxableAmount: toMoney(r.taxableAmount),
      vatAmount: toMoney(r.vatAmount),
    })),
  };
}
