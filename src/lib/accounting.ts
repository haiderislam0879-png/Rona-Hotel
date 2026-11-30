export function toMoney(value: number | string | null | undefined): number {
  const num = typeof value === 'string' ? parseFloat(value) : Number(value ?? 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function formatMoney(value: number | string | null | undefined): string {
  return toMoney(value).toFixed(2);
}

export function getRiyadhDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function getRiyadhMonth(date: Date = new Date()): string {
  return getRiyadhDate(date).slice(0, 7);
}

export function addDaysRiyadh(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export interface JournalLineInput {
  accountId: number;
  description?: string;
  debit: number;
  credit: number;
}

export function validateBalancedJournalLines(lines: JournalLineInput[]): {
  valid: boolean;
  totalDebit: number;
  totalCredit: number;
  error?: string;
} {
  if (!Array.isArray(lines) || lines.length < 2) {
    return {
      valid: false,
      totalDebit: 0,
      totalCredit: 0,
      error: 'A double-entry journal must contain at least 2 lines.',
    };
  }

  let totalDebit = 0;
  let totalCredit = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const debit = toMoney(line.debit);
    const credit = toMoney(line.credit);
    if (!line.accountId || !Number.isInteger(line.accountId)) {
      return {
        valid: false,
        totalDebit: 0,
        totalCredit: 0,
        error: `Line ${i + 1} is missing a valid account reference.`,
      };
    }
    if (debit < 0 || credit < 0) {
      return {
        valid: false,
        totalDebit: 0,
        totalCredit: 0,
        error: `Line ${i + 1} cannot have negative debit or credit values.`,
      };
    }
    if (debit > 0 && credit > 0) {
      return {
        valid: false,
        totalDebit: 0,
        totalCredit: 0,
        error: `Line ${i + 1} cannot have both debit and credit amounts simultaneously.`,
      };
    }
    if (debit === 0 && credit === 0) {
      return {
        valid: false,
        totalDebit: 0,
        totalCredit: 0,
        error: `Line ${i + 1} must have either a debit or credit amount greater than 0.`,
      };
    }
    totalDebit = toMoney(totalDebit + debit);
    totalCredit = toMoney(totalCredit + credit);
  }

  if (totalDebit <= 0) {
    return {
      valid: false,
      totalDebit,
      totalCredit,
      error: 'Journal entry total must be greater than zero.',
    };
  }

  if (Math.abs(totalDebit - totalCredit) >= 0.005) {
    return {
      valid: false,
      totalDebit,
      totalCredit,
      error: `Double-entry imbalance: Total Debit (${totalDebit.toFixed(2)} SAR) must equal Total Credit (${totalCredit.toFixed(2)} SAR).`,
    };
  }

  return { valid: true, totalDebit, totalCredit };
}
