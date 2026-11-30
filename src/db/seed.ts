import { count, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  accounts,
  auditLogs,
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
  permissions,
  revenues,
  rolePermissions,
  roles,
  suppliers,
  vatConfigs,
  vatRecords,
} from './schema.ts';
import { addDaysRiyadh, formatMoney, getRiyadhDate, toMoney } from '../lib/accounting.ts';

let seedPromise: Promise<void> | null = null;

export const PERMISSION_DEFINITIONS = [
  { code: 'dashboard.view', module: 'Dashboard', description: 'View financial dashboard and KPIs' },
  { code: 'revenue.view', module: 'Revenue', description: 'View hotel revenue entries' },
  { code: 'revenue.create', module: 'Revenue', description: 'Record new revenue transactions' },
  { code: 'revenue.edit', module: 'Revenue', description: 'Edit draft revenue transactions' },
  { code: 'revenue.reverse', module: 'Revenue', description: 'Reverse posted revenue transactions' },
  { code: 'expense.view', module: 'Expenses', description: 'View hotel expense entries' },
  { code: 'expense.create', module: 'Expenses', description: 'Create and submit expense vouchers' },
  { code: 'expense.approve', module: 'Expenses', description: 'Approve or reject pending expenses' },
  { code: 'expense.post', module: 'Expenses', description: 'Post approved expenses to General Ledger' },
  { code: 'expense.reverse', module: 'Expenses', description: 'Reverse posted expense entries' },
  { code: 'accounting.view', module: 'Accounting', description: 'View chart of accounts and journal entries' },
  { code: 'accounting.manage', module: 'Accounting', description: 'Manage chart of accounts and post manual journals' },
  { code: 'cash.view', module: 'Cash Management', description: 'View cash registers and balances' },
  { code: 'cash.manage', module: 'Cash Management', description: 'Record cash adjustments and daily reconciliations' },
  { code: 'bank.view', module: 'Bank Management', description: 'View bank accounts and transactions' },
  { code: 'bank.manage', module: 'Bank Management', description: 'Record bank movements and reconciliations' },
  { code: 'vat.view', module: 'VAT', description: 'View Saudi VAT ledger and summaries' },
  { code: 'vat.manage', module: 'VAT', description: 'Configure VAT rates and classifications' },
  { code: 'reports.view', module: 'Financial Reports', description: 'Generate financial statements and reports' },
  { code: 'reports.export', module: 'Financial Reports', description: 'Export financial reports to CSV/PDF' },
  { code: 'ministry.view', module: 'Ministry Integration', description: 'View NTMP integration status and submission history' },
  { code: 'ministry.map', module: 'Ministry Integration', description: 'Configure Ministry account mappings' },
  { code: 'ministry.configure', module: 'Ministry Integration', description: 'Configure NTMP API environment and credentials' },
  { code: 'ministry.submit', module: 'Ministry Integration', description: 'Prepare, validate, and submit Ministry filings' },
  { code: 'users.view', module: 'Users & Security', description: 'View users and role assignments' },
  { code: 'users.manage', module: 'Users & Security', description: 'Invite users, manage roles, and update permissions' },
  { code: 'audit.view', module: 'Audit Logs', description: 'Inspect immutable financial audit logs' },
  { code: 'backup.manage', module: 'Backup & Settings', description: 'Create/restore backups and update hotel settings' },
];

export async function ensureBaseSeedData(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeed().catch((err) => {
    seedPromise = null;
    throw err;
  });
  return seedPromise;
}

async function runSeed(): Promise<void> {
  // 1. Seed Roles & Permissions idempotently
  const [{ value: roleCount }] = await db.select({ value: count() }).from(roles);
  if (roleCount === 0) {
    const insertedRoles = await db
      .insert(roles)
      .values([
        {
          name: 'Administrator',
          description: 'Full financial, security, user management, backup, and Ministry API configuration authority.',
          isSystem: true,
        },
        {
          name: 'Manager',
          description: 'Hotel general & finance manager with expense approval, reporting, and Ministry review access.',
          isSystem: true,
        },
        {
          name: 'Accountant',
          description: 'Daily hotel accounting operations, journal posting, cash/bank reconciliation, VAT, and NTMP mapping.',
          isSystem: true,
        },
        {
          name: 'Read-only user',
          description: 'Auditor or executive read-only access to dashboards, ledgers, and financial reports.',
          isSystem: true,
        },
      ])
      .returning();

    const insertedPerms = await db.insert(permissions).values(PERMISSION_DEFINITIONS).returning();
    const permByCode = new Map(insertedPerms.map((p) => [p.code, p.id]));
    const roleByName = new Map(insertedRoles.map((r) => [r.name, r.id]));

    const managerCodes = [
      'dashboard.view', 'revenue.view', 'revenue.create', 'revenue.edit', 'revenue.reverse',
      'expense.view', 'expense.create', 'expense.approve', 'expense.post', 'expense.reverse',
      'accounting.view', 'accounting.manage', 'cash.view', 'cash.manage',
      'bank.view', 'bank.manage', 'vat.view', 'reports.view', 'reports.export',
      'ministry.view', 'ministry.map', 'ministry.submit', 'users.view', 'audit.view',
    ];
    const accountantCodes = [
      'dashboard.view', 'revenue.view', 'revenue.create', 'revenue.edit',
      'expense.view', 'expense.create', 'expense.post',
      'accounting.view', 'accounting.manage', 'cash.view', 'cash.manage',
      'bank.view', 'bank.manage', 'vat.view', 'reports.view', 'reports.export',
      'ministry.view', 'ministry.map',
    ];
    const readOnlyCodes = [
      'dashboard.view', 'revenue.view', 'expense.view', 'accounting.view',
      'cash.view', 'bank.view', 'vat.view', 'reports.view', 'ministry.view',
    ];

    const rpRows: { roleId: number; permissionId: number }[] = [];
    const adminId = roleByName.get('Administrator')!;
    for (const p of insertedPerms) {
      rpRows.push({ roleId: adminId, permissionId: p.id });
    }
    for (const code of managerCodes) {
      const pid = permByCode.get(code);
      if (pid) rpRows.push({ roleId: roleByName.get('Manager')!, permissionId: pid });
    }
    for (const code of accountantCodes) {
      const pid = permByCode.get(code);
      if (pid) rpRows.push({ roleId: roleByName.get('Accountant')!, permissionId: pid });
    }
    for (const code of readOnlyCodes) {
      const pid = permByCode.get(code);
      if (pid) rpRows.push({ roleId: roleByName.get('Read-only user')!, permissionId: pid });
    }
    await db.insert(rolePermissions).values(rpRows).onConflictDoNothing();
  }

  // 2. Hotel Settings
  const [{ value: settingsCount }] = await db.select({ value: count() }).from(hotelSettings);
  if (settingsCount === 0) {
    await db.insert(hotelSettings).values({
      hotelName: 'Hotel Rona',
      city: 'Al Khobar',
      country: 'Saudi Arabia',
      currency: 'SAR',
      timezone: 'Asia/Riyadh',
      fiscalYearStartMonth: 1,
      defaultVatRate: '15.00',
      vatRegistrationNumber: '',
      ntmpLicenseNumber: '',
      languagePreference: 'en',
      rtlReady: true,
    });
  }

  // 3. Saudi VAT Configurations
  const [{ value: vatCount }] = await db.select({ value: count() }).from(vatConfigs);
  let stdVatId: number;
  if (vatCount === 0) {
    const insertedVat = await db
      .insert(vatConfigs)
      .values([
        {
          code: 'VAT-STD-15',
          name: 'Saudi Standard VAT (15%)',
          ratePercent: '15.00',
          classification: 'Standard Rated',
          appliesTo: 'Both',
          isDefault: true,
          isActive: true,
          description: 'Standard rate applicable to hotel accommodation, F&B, and hospitality services in KSA.',
        },
        {
          code: 'VAT-ZERO-0',
          name: 'Zero-Rated Supply (0%)',
          ratePercent: '0.00',
          classification: 'Zero Rated',
          appliesTo: 'Both',
          isDefault: false,
          isActive: true,
          description: 'Qualifying zero-rated supplies subject to 0% VAT.',
        },
        {
          code: 'VAT-EXEMPT',
          name: 'VAT Exempt Supply',
          ratePercent: '0.00',
          classification: 'Exempt',
          appliesTo: 'Both',
          isDefault: false,
          isActive: true,
          description: 'Supplies exempt from VAT under Saudi VAT implementing regulations (e.g. qualifying residential lease).',
        },
        {
          code: 'VAT-OOS',
          name: 'Out of Scope (Non-Taxable)',
          ratePercent: '0.00',
          classification: 'Out of Scope',
          appliesTo: 'Expense',
          isDefault: false,
          isActive: true,
          description: 'Payroll, salaries, government statutory fees, and non-VAT disbursements.',
        },
      ])
      .returning();
    stdVatId = insertedVat[0].id;
  } else {
    const [existing] = await db.select().from(vatConfigs).where(eq(vatConfigs.code, 'VAT-STD-15'));
    stdVatId = existing?.id ?? 1;
  }

  // 4. Ministry API Default Configuration
  const [{ value: ministryConfigCount }] = await db.select({ value: count() }).from(ministryApiConfigs);
  if (ministryConfigCount === 0) {
    await db.insert(ministryApiConfigs).values({
      environment: 'Sandbox',
      apiVersion: 'Pending Official NTMP Specification',
      baseUrl: '',
      clientId: '',
      clientSecretEncrypted: '',
      apiKeyEncrypted: '',
      authMethod: 'Pending Official Documentation',
      connectionStatus: 'Awaiting Official Credentials & Docs',
      isTransmissionEnabled: false,
      notes: 'Live transmission is disabled until official Saudi Ministry of Tourism NTMP Financial API specifications and credentials are verified.',
      updatedByUid: 'system',
    });
  }

  // 5. Chart of Accounts & Demo Data (if accounts table is empty)
  const [{ value: acctCount }] = await db.select({ value: count() }).from(accounts);
  if (acctCount === 0) {
    await seedSampleChartAndDemoTransactions(stdVatId);
  }
}

export async function seedSampleChartAndDemoTransactions(stdVatId: number): Promise<void> {
  const [oosVat] = await db.select().from(vatConfigs).where(eq(vatConfigs.code, 'VAT-OOS'));
  const oosVatId = oosVat?.id ?? stdVatId;

  const sampleAccounts = [
    // Assets
    { code: '1010', name: 'Cash on Hand - Front Desk', nameAr: 'النقدية بالصندوق - الاستقبال', accountType: 'Asset', normalBalance: 'Debit', isSystem: true, description: 'Front desk cash drawer and daily safe receipts (Sample Account)', isDemoData: true },
    { code: '1020', name: 'Petty Cash Safe', nameAr: 'العهدة النقدية', accountType: 'Asset', normalBalance: 'Debit', isSystem: false, description: 'Back-office petty cash for small hotel disbursements (Sample Account)', isDemoData: true },
    { code: '1110', name: 'Al Rajhi Bank - Operating', nameAr: 'مصرف الراجحي - الحساب التشغيلي', accountType: 'Asset', normalBalance: 'Debit', isSystem: true, description: 'Primary hotel operating SAR bank account (Sample Account)', isDemoData: true },
    { code: '1120', name: 'Riyad Bank - Mada & Card Settlement', nameAr: 'بنك الرياض - تسوية نقاط البيع', accountType: 'Asset', normalBalance: 'Debit', isSystem: true, description: 'POS / Mada / Visa / Mastercard settlement account (Sample Account)', isDemoData: true },
    { code: '1210', name: 'Accounts Receivable - Corporate & OTA', nameAr: 'ذمم مدينة - شركات ووكالات', accountType: 'Asset', normalBalance: 'Debit', isSystem: false, description: 'Corporate contracts and OTA receivables (Sample Account)', isDemoData: true },
    { code: '1310', name: 'Input VAT Receivable (Recoverable)', nameAr: 'ضريبة المدخلات القابلة للاسترداد', accountType: 'Asset', normalBalance: 'Debit', isSystem: true, description: 'Recoverable Saudi VAT paid on hotel supplier purchases (Sample Account)', isDemoData: true },
    // Liabilities
    { code: '2110', name: 'Accounts Payable - Suppliers', nameAr: 'ذمم دائنة - الموردون', accountType: 'Liability', normalBalance: 'Credit', isSystem: true, description: 'Unpaid supplier invoices awaiting settlement (Sample Account)', isDemoData: true },
    { code: '2210', name: 'Output VAT Payable', nameAr: 'ضريبة المخرجات المستحقة', accountType: 'Liability', normalBalance: 'Credit', isSystem: true, description: 'Saudi VAT collected on hotel rooms, F&B, and guest services (Sample Account)', isDemoData: true },
    { code: '2310', name: 'Accrued Payroll & GOSI Payable', nameAr: 'رواتب ومستحقات التأمينات', accountType: 'Liability', normalBalance: 'Credit', isSystem: false, description: 'Accrued monthly hotel payroll liabilities (Sample Account)', isDemoData: true },
    // Equity
    { code: '3100', name: "Owner's Capital - Hotel Rona", nameAr: 'رأس المال', accountType: 'Equity', normalBalance: 'Credit', isSystem: true, description: 'Initial capital contribution for Hotel Rona Al Khobar (Sample Account)', isDemoData: true },
    { code: '3200', name: 'Retained Earnings', nameAr: 'الأرباح المبقاة', accountType: 'Equity', normalBalance: 'Credit', isSystem: true, description: 'Accumulated hotel earnings (Sample Account)', isDemoData: true },
    // Revenue
    { code: '4100', name: 'Room Revenue', nameAr: 'إيرادات الغرف', accountType: 'Revenue', normalBalance: 'Credit', isSystem: true, description: 'Transient, corporate, and group room accommodation revenue (Sample Account)', isDemoData: true },
    { code: '4200', name: 'Restaurant & Food Revenue', nameAr: 'إيرادات المطعم والأغذية', accountType: 'Revenue', normalBalance: 'Credit', isSystem: true, description: 'All-day dining, breakfast buffet, and banquet food sales (Sample Account)', isDemoData: true },
    { code: '4300', name: 'Beverage Revenue', nameAr: 'إيرادات المشروبات', accountType: 'Revenue', normalBalance: 'Credit', isSystem: true, description: 'Cafe, lobby lounge, and dining beverage sales (Sample Account)', isDemoData: true },
    { code: '4400', name: 'Laundry Revenue', nameAr: 'إيرادات المغسلة', accountType: 'Revenue', normalBalance: 'Credit', isSystem: true, description: 'Guest laundry and dry-cleaning services (Sample Account)', isDemoData: true },
    { code: '4500', name: 'Room Service Revenue', nameAr: 'إيرادات خدمة الغرف', accountType: 'Revenue', normalBalance: 'Credit', isSystem: true, description: 'In-room dining service revenue (Sample Account)', isDemoData: true },
    { code: '4600', name: 'Additional Hotel Services', nameAr: 'خدمات فندقية إضافية', accountType: 'Revenue', normalBalance: 'Credit', isSystem: true, description: 'Airport transfers, meeting room hire, late check-out fees (Sample Account)', isDemoData: true },
    { code: '4900', name: 'Other Revenue', nameAr: 'إيرادات أخرى', accountType: 'Revenue', normalBalance: 'Credit', isSystem: true, description: 'Miscellaneous hotel operating income (Sample Account)', isDemoData: true },
    // Expenses
    { code: '5100', name: 'Salaries & Staff Benefits', nameAr: 'الرواتب والأجور', accountType: 'Expense', normalBalance: 'Debit', isSystem: true, description: 'Hotel staff payroll, allowances, and GOSI contributions (Sample Account)', isDemoData: true },
    { code: '5200', name: 'Utilities (SEC Electricity & Water)', nameAr: 'المرافق والكهرباء والمياه', accountType: 'Expense', normalBalance: 'Debit', isSystem: true, description: 'Saudi Electricity Company & National Water Company bills (Sample Account)', isDemoData: true },
    { code: '5300', name: 'Maintenance & Engineering', nameAr: 'الصيانة والهندسة', accountType: 'Expense', normalBalance: 'Debit', isSystem: true, description: 'HVAC, elevator, plumbing, and preventive maintenance (Sample Account)', isDemoData: true },
    { code: '5400', name: 'Supplies & Guest Amenities', nameAr: 'المستلزمات ولوازم الضيوف', accountType: 'Expense', normalBalance: 'Debit', isSystem: true, description: 'Housekeeping consumables and guest room amenities (Sample Account)', isDemoData: true },
    { code: '5500', name: 'Food Purchases', nameAr: 'مشتريات الأغذية', accountType: 'Expense', normalBalance: 'Debit', isSystem: true, description: 'Kitchen ingredients and wholesale food procurement (Sample Account)', isDemoData: true },
    { code: '5600', name: 'Beverage Purchases', nameAr: 'مشتريات المشروبات', accountType: 'Expense', normalBalance: 'Debit', isSystem: true, description: 'Coffee, tea, juices, and bottled water stock (Sample Account)', isDemoData: true },
    { code: '5700', name: 'Laundry Expenses', nameAr: 'مصروفات الغسيل والبياضات', accountType: 'Expense', normalBalance: 'Debit', isSystem: true, description: 'External linen cleaning and laundry chemicals (Sample Account)', isDemoData: true },
    { code: '5800', name: 'Marketing & OTA Commissions', nameAr: 'التسويق وعمولات الحجز', accountType: 'Expense', normalBalance: 'Debit', isSystem: true, description: 'Digital marketing and booking channel commissions (Sample Account)', isDemoData: true },
    { code: '5900', name: 'Administrative Expenses', nameAr: 'مصروفات إدارية', accountType: 'Expense', normalBalance: 'Debit', isSystem: true, description: 'Office supplies, telecom, PMS software, and audit fees (Sample Account)', isDemoData: true },
    { code: '6100', name: 'Rent Expense', nameAr: 'مصروف الإيجار', accountType: 'Expense', normalBalance: 'Debit', isSystem: true, description: 'Property lease and staff housing rent (Sample Account)', isDemoData: true },
    { code: '6200', name: 'Insurance Expense', nameAr: 'مصروف التأمين', accountType: 'Expense', normalBalance: 'Debit', isSystem: true, description: 'Property liability and employee medical insurance (Sample Account)', isDemoData: true },
    { code: '6300', name: 'Government & Municipal Fees', nameAr: 'الرسوم الحكومية والبلدية', accountType: 'Expense', normalBalance: 'Debit', isSystem: true, description: 'Municipality, civil defense, and commercial licensing fees (Sample Account)', isDemoData: true },
    { code: '6900', name: 'Other Expenses', nameAr: 'مصروفات أخرى', accountType: 'Expense', normalBalance: 'Debit', isSystem: true, description: 'Miscellaneous operating expenses (Sample Account)', isDemoData: true },
  ];

  const insertedAccounts = await db.insert(accounts).values(sampleAccounts).returning();
  const acctByCode = new Map(insertedAccounts.map((a) => [a.code, a.id]));

  // Initialize Ministry mapping slots (Unmapped by default - never assume Ministry-approved)
  await db.insert(ministryAccountMappings).values(
    insertedAccounts.map((acct) => ({
      internalAccountId: acct.id,
      ministryAccountCode: '',
      ministryAccountName: '',
      ministryCategory: '',
      mappingStatus: 'Unmapped',
      validationStatus: 'Pending',
      validationMessage: 'Awaiting official Ministry of Tourism NTMP chart mapping',
      updatedByUid: 'system',
    })),
  );

  // Suppliers (Al Khobar / Eastern Province demo vendors)
  const insertedSuppliers = await db
    .insert(suppliers)
    .values([
      {
        code: 'SUP-001',
        name: 'Eastern Province Fresh Foods Co.',
        nameAr: 'شركة الأغذية الطازجة بالمنطقة الشرقية',
        vatNumber: '310482910400003',
        category: 'Food purchases',
        contactPerson: 'Khalid Al-Dosari',
        phone: '+966 13 882 4100',
        email: 'billing@epfresh.example.sa',
        address: 'King Fahd Road, Al Khobar 34424',
        paymentTerms: 'Net 15',
        isDemoData: true,
      },
      {
        code: 'SUP-002',
        name: 'Saudi Electricity Company (SEC)',
        nameAr: 'الشركة السعودية للكهرباء',
        vatNumber: '300000493200003',
        category: 'Utilities',
        contactPerson: 'Commercial Accounts',
        phone: '920001100',
        email: 'corporate@se.example.sa',
        address: 'Eastern Operating Area, Dammam',
        paymentTerms: 'Due on Receipt',
        isDemoData: true,
      },
      {
        code: 'SUP-003',
        name: 'Khobar Hospitality Linen & Amenities',
        nameAr: 'مؤسسة ضيافة الخبر للبياضات',
        vatNumber: '311209481100003',
        category: 'Supplies',
        contactPerson: 'Faisal Al-Qahtani',
        phone: '+966 13 864 2290',
        email: 'orders@khobarlinen.example.sa',
        address: 'Al Thuqbah Industrial, Al Khobar',
        paymentTerms: 'Net 30',
        isDemoData: true,
      },
      {
        code: 'SUP-004',
        name: 'Gulf HVAC & MEP Maintenance Est.',
        nameAr: 'مؤسسة الخليج لصيانة التكييف والمباني',
        vatNumber: '300894120500003',
        category: 'Maintenance',
        contactPerson: 'Tariq Al-Harbi',
        phone: '+966 13 895 7731',
        email: 'service@gulfmep.example.sa',
        address: 'Al Rakah District, Al Khobar',
        paymentTerms: 'Net 15',
        isDemoData: true,
      },
    ])
    .returning();

  const today = getRiyadhDate();
  const prevMonthDate = addDaysRiyadh(today, -32);
  const weekAgoDate = addDaysRiyadh(today, -6);
  const threeDaysAgo = addDaysRiyadh(today, -3);
  const yesterday = addDaysRiyadh(today, -1);

  // Cash & Bank Accounts with opening capital entry
  const [cashFrontDesk] = await db
    .insert(cashAccounts)
    .values([
      {
        code: 'CASH-FD',
        name: 'Front Desk Cash Register',
        location: 'Hotel Rona Lobby Reception',
        accountId: acctByCode.get('1010')!,
        currency: 'SAR',
        openingBalance: '15000.00',
        currentBalance: '15000.00',
        isDemoData: true,
      },
      {
        code: 'CASH-PC',
        name: 'Back-Office Petty Cash Safe',
        location: 'Accounting Office Vault',
        accountId: acctByCode.get('1020')!,
        currency: 'SAR',
        openingBalance: '5000.00',
        currentBalance: '5000.00',
        isDemoData: true,
      },
    ])
    .returning();

  const [alRajhiBank, riyadBank] = await db
    .insert(bankAccounts)
    .values([
      {
        bankName: 'Al Rajhi Bank',
        accountName: 'Hotel Rona Operating Account',
        ibanMasked: 'SA•• •••• •••• •••• 4821',
        accountNumberMasked: '••••••4821',
        accountId: acctByCode.get('1110')!,
        currency: 'SAR',
        openingBalance: '280000.00',
        currentBalance: '280000.00',
        isDemoData: true,
      },
      {
        bankName: 'Riyad Bank',
        accountName: 'Mada & Credit Card Settlement',
        ibanMasked: 'SA•• •••• •••• •••• 9104',
        accountNumberMasked: '••••••9104',
        accountId: acctByCode.get('1120')!,
        currency: 'SAR',
        openingBalance: '95000.00',
        currentBalance: '95000.00',
        isDemoData: true,
      },
    ])
    .returning();

  // Opening Capital Double-Entry Journal Entry (395,000 SAR balanced)
  const [openingJe] = await db
    .insert(journalEntries)
    .values({
      entryNumber: 'JE-DEMO-0001',
      postingDate: prevMonthDate,
      description: 'Opening Cash, Bank & Equity Balances (Demo Dataset)',
      sourceType: 'manual',
      status: 'Posted',
      totalDebit: '395000.00',
      totalCredit: '395000.00',
      isDemoData: true,
      createdByUid: 'system',
      createdByName: 'System Seed (Demo)',
      postedAt: new Date(),
    })
    .returning();

  await db.insert(journalEntryLines).values([
    { journalEntryId: openingJe.id, accountId: acctByCode.get('1010')!, description: 'Opening Front Desk Cash', debit: '15000.00', credit: '0.00', lineOrder: 1 },
    { journalEntryId: openingJe.id, accountId: acctByCode.get('1020')!, description: 'Opening Petty Cash', debit: '5000.00', credit: '0.00', lineOrder: 2 },
    { journalEntryId: openingJe.id, accountId: acctByCode.get('1110')!, description: 'Opening Al Rajhi Bank', debit: '280000.00', credit: '0.00', lineOrder: 3 },
    { journalEntryId: openingJe.id, accountId: acctByCode.get('1120')!, description: 'Opening Riyad Bank POS', debit: '95000.00', credit: '0.00', lineOrder: 4 },
    { journalEntryId: openingJe.id, accountId: acctByCode.get('3100')!, description: "Owner's Capital Opening Balance", debit: '0.00', credit: '395000.00', lineOrder: 5 },
  ]);

  let fdCashBal = 15000;
  let rajhiBal = 280000;
  let riyadBal = 95000;
  let jeSeq = 2;

  // Helper to insert balanced Demo Revenue
  const demoRevenues = [
    { code: 'REV-DEMO-0001', date: prevMonthDate, category: 'Room revenue', desc: 'Corporate Group Block - Aramco Contractor Stay (18 Nights)', net: 24000, method: 'Bank transfer', ref: 'TRF-88321', acctCode: '4100', depCode: '1110' },
    { code: 'REV-DEMO-0002', date: weekAgoDate, category: 'Room revenue', desc: 'Weekend Corniche Deluxe Suites & Executive Rooms', net: 18500, method: 'Card', ref: 'MADA-99210', acctCode: '4100', depCode: '1120' },
    { code: 'REV-DEMO-0003', date: threeDaysAgo, category: 'Restaurant and food revenue', desc: 'Al Khobar Pearl Restaurant - Breakfast & Dinner Buffet', net: 6200, method: 'Card', ref: 'POS-44102', acctCode: '4200', depCode: '1120' },
    { code: 'REV-DEMO-0004', date: yesterday, category: 'Room revenue', desc: 'Daily Front Desk Room Check-ins (Cash & Walk-in)', net: 4800, method: 'Cash', ref: 'FD-RCV-109', acctCode: '4100', depCode: '1010' },
    { code: 'REV-DEMO-0005', date: yesterday, category: 'Beverage revenue', desc: 'Lobby Cafe & Specialty Coffee Bar Sales', net: 1400, method: 'Cash', ref: 'FD-CAFE-41', acctCode: '4300', depCode: '1010' },
    { code: 'REV-DEMO-0006', date: today, category: 'Room revenue', desc: 'Today Room Check-ins & Corporate Reservations', net: 9600, method: 'Card', ref: 'MADA-10421', acctCode: '4100', depCode: '1120' },
    { code: 'REV-DEMO-0007', date: today, category: 'Room service', desc: 'In-Room Dining & Executive Lounge Orders', net: 1850, method: 'Cash', ref: 'RS-3019', acctCode: '4500', depCode: '1010' },
    { code: 'REV-DEMO-0008', date: today, category: 'Laundry', desc: 'Guest Express Laundry & Pressing Services', net: 640, method: 'Cash', ref: 'LND-218', acctCode: '4400', depCode: '1010' },
  ];

  for (const r of demoRevenues) {
    const vatAmt = toMoney(r.net * 0.15);
    const totalAmt = toMoney(r.net + vatAmt);
    const jeNum = `JE-DEMO-${String(jeSeq++).padStart(4, '0')}`;
    const [je] = await db
      .insert(journalEntries)
      .values({
        entryNumber: jeNum,
        postingDate: r.date,
        description: `${r.category}: ${r.desc}`,
        sourceType: 'revenue',
        status: 'Posted',
        totalDebit: formatMoney(totalAmt),
        totalCredit: formatMoney(totalAmt),
        isDemoData: true,
        createdByUid: 'system',
        createdByName: 'Demo Front Office',
        postedAt: new Date(),
      })
      .returning();

    await db.insert(journalEntryLines).values([
      { journalEntryId: je.id, accountId: acctByCode.get(r.depCode)!, description: `Receipt via ${r.method}`, debit: formatMoney(totalAmt), credit: '0.00', lineOrder: 1 },
      { journalEntryId: je.id, accountId: acctByCode.get(r.acctCode)!, description: r.desc, debit: '0.00', credit: formatMoney(r.net), lineOrder: 2 },
      { journalEntryId: je.id, accountId: acctByCode.get('2210')!, description: 'Saudi Output VAT 15%', debit: '0.00', credit: formatMoney(vatAmt), lineOrder: 3 },
    ]);

    const [revRow] = await db
      .insert(revenues)
      .values({
        transactionCode: r.code,
        transactionDate: r.date,
        category: r.category,
        description: r.desc,
        amountBeforeVat: formatMoney(r.net),
        vatConfigId: stdVatId,
        vatRate: '15.00',
        vatAmount: formatMoney(vatAmt),
        totalAmount: formatMoney(totalAmt),
        paymentMethod: r.method,
        referenceNumber: r.ref,
        notes: 'Sample hotel revenue record (Demo Data)',
        status: 'Posted',
        accountId: acctByCode.get(r.acctCode)!,
        depositAccountId: acctByCode.get(r.depCode)!,
        journalEntryId: je.id,
        isDemoData: true,
        createdByUid: 'system',
        createdByName: 'Demo Front Office',
      })
      .returning();

    await db.update(journalEntries).set({ sourceId: revRow.id }).where(eq(journalEntries.id, je.id));

    await db.insert(vatRecords).values({
      period: r.date.slice(0, 7),
      recordDate: r.date,
      direction: 'Output VAT',
      taxClassification: 'Standard Rated',
      vatRate: '15.00',
      taxableAmount: formatMoney(r.net),
      vatAmount: formatMoney(vatAmt),
      sourceType: 'revenue',
      sourceId: revRow.id,
      journalEntryId: je.id,
      referenceNumber: r.code,
      isDemoData: true,
    });

    if (r.depCode === '1010') {
      fdCashBal = toMoney(fdCashBal + totalAmt);
      await db.insert(cashTransactions).values({
        cashAccountId: cashFrontDesk.id,
        transactionDate: r.date,
        type: 'Receipt',
        referenceNumber: r.ref,
        description: r.desc,
        amount: formatMoney(totalAmt),
        balanceAfter: formatMoney(fdCashBal),
        sourceType: 'revenue',
        sourceId: revRow.id,
        journalEntryId: je.id,
        createdByUid: 'system',
        isDemoData: true,
      });
    } else if (r.depCode === '1110') {
      rajhiBal = toMoney(rajhiBal + totalAmt);
      await db.insert(bankTransactions).values({
        bankAccountId: alRajhiBank.id,
        transactionDate: r.date,
        type: 'Deposit',
        referenceNumber: r.ref,
        description: r.desc,
        amount: formatMoney(totalAmt),
        balanceAfter: formatMoney(rajhiBal),
        isReconciled: true,
        reconciledAt: new Date(),
        sourceType: 'revenue',
        sourceId: revRow.id,
        journalEntryId: je.id,
        createdByUid: 'system',
        isDemoData: true,
      });
    } else if (r.depCode === '1120') {
      riyadBal = toMoney(riyadBal + totalAmt);
      await db.insert(bankTransactions).values({
        bankAccountId: riyadBank.id,
        transactionDate: r.date,
        type: 'Deposit',
        referenceNumber: r.ref,
        description: r.desc,
        amount: formatMoney(totalAmt),
        balanceAfter: formatMoney(riyadBal),
        isReconciled: false,
        sourceType: 'revenue',
        sourceId: revRow.id,
        journalEntryId: je.id,
        createdByUid: 'system',
        isDemoData: true,
      });
    }
  }

  // Helper to insert Demo Expenses (some Posted, one Pending Approval for workflow testing)
  const demoExpenses = [
    {
      code: 'EXP-DEMO-0001',
      date: prevMonthDate,
      category: 'Utilities',
      supplier: insertedSuppliers[1],
      inv: 'SEC-2026-88412',
      desc: 'Al Khobar Hotel Building Monthly Electricity Bill',
      net: 8400,
      vatRate: 15,
      vatId: stdVatId,
      method: 'Bank transfer',
      status: 'Posted',
      acctCode: '5200',
      payCode: '1110',
    },
    {
      code: 'EXP-DEMO-0002',
      date: weekAgoDate,
      category: 'Food purchases',
      supplier: insertedSuppliers[0],
      inv: 'EPF-11092',
      desc: 'Weekly Kitchen Provisions, Seafood & Produce',
      net: 4600,
      vatRate: 15,
      vatId: stdVatId,
      method: 'Bank transfer',
      status: 'Posted',
      acctCode: '5500',
      payCode: '1110',
    },
    {
      code: 'EXP-DEMO-0003',
      date: threeDaysAgo,
      category: 'Salaries',
      supplier: null,
      inv: 'PAY-NOV-2026',
      desc: 'Hotel Staff Monthly Payroll & Allowances (Exempt from VAT)',
      net: 22500,
      vatRate: 0,
      vatId: oosVatId,
      method: 'Bank transfer',
      status: 'Posted',
      acctCode: '5100',
      payCode: '1110',
    },
    {
      code: 'EXP-DEMO-0004',
      date: yesterday,
      category: 'Supplies',
      supplier: insertedSuppliers[2],
      inv: 'KHL-5521',
      desc: 'Guest Bathroom Amenities & Housekeeping Supplies',
      net: 1200,
      vatRate: 15,
      vatId: stdVatId,
      method: 'Cash',
      status: 'Posted',
      acctCode: '5400',
      payCode: '1010',
    },
    {
      code: 'EXP-DEMO-0005',
      date: today,
      category: 'Maintenance',
      supplier: insertedSuppliers[3],
      inv: 'GULF-9012',
      desc: 'Chiller Compressor Preventive Servicing & Filter Replacement',
      net: 2800,
      vatRate: 15,
      vatId: stdVatId,
      method: 'Bank transfer',
      status: 'Pending Approval',
      acctCode: '5300',
      payCode: '1110',
    },
  ];

  for (const e of demoExpenses) {
    const vatAmt = toMoney(e.net * (e.vatRate / 100));
    const totalAmt = toMoney(e.net + vatAmt);
    let jeId: number | null = null;

    if (e.status === 'Posted') {
      const jeNum = `JE-DEMO-${String(jeSeq++).padStart(4, '0')}`;
      const [je] = await db
        .insert(journalEntries)
        .values({
          entryNumber: jeNum,
          postingDate: e.date,
          description: `${e.category}: ${e.desc}`,
          sourceType: 'expense',
          status: 'Posted',
          totalDebit: formatMoney(totalAmt),
          totalCredit: formatMoney(totalAmt),
          isDemoData: true,
          createdByUid: 'system',
          createdByName: 'Demo Accountant',
          postedAt: new Date(),
        })
        .returning();
      jeId = je.id;

      const lines: any[] = [
        { journalEntryId: je.id, accountId: acctByCode.get(e.acctCode)!, description: e.desc, debit: formatMoney(e.net), credit: '0.00', lineOrder: 1 },
      ];
      if (vatAmt > 0) {
        lines.push({ journalEntryId: je.id, accountId: acctByCode.get('1310')!, description: 'Input VAT Recoverable 15%', debit: formatMoney(vatAmt), credit: '0.00', lineOrder: 2 });
      }
      lines.push({ journalEntryId: je.id, accountId: acctByCode.get(e.payCode)!, description: `Paid via ${e.method}`, debit: '0.00', credit: formatMoney(totalAmt), lineOrder: lines.length + 1 });
      await db.insert(journalEntryLines).values(lines);
    }

    const [expRow] = await db
      .insert(expenses)
      .values({
        expenseCode: e.code,
        expenseDate: e.date,
        category: e.category,
        supplierId: e.supplier?.id ?? null,
        supplierName: e.supplier?.name ?? 'Internal Payroll',
        invoiceNumber: e.inv,
        description: e.desc,
        amountExclVat: formatMoney(e.net),
        vatConfigId: e.vatId,
        vatRate: formatMoney(e.vatRate),
        vatAmount: formatMoney(vatAmt),
        totalAmount: formatMoney(totalAmt),
        paymentMethod: e.method,
        status: e.status,
        notes: 'Sample hotel expense record (Demo Data)',
        accountId: acctByCode.get(e.acctCode)!,
        paymentAccountId: acctByCode.get(e.payCode)!,
        journalEntryId: jeId,
        approvedByUid: e.status === 'Posted' ? 'system' : null,
        approvedByName: e.status === 'Posted' ? 'Demo Manager' : null,
        approvedAt: e.status === 'Posted' ? new Date() : null,
        isDemoData: true,
        createdByUid: 'system',
        createdByName: 'Demo Accountant',
      })
      .returning();

    if (jeId) {
      await db.update(journalEntries).set({ sourceId: expRow.id }).where(eq(journalEntries.id, jeId));

      if (vatAmt > 0) {
        await db.insert(vatRecords).values({
          period: e.date.slice(0, 7),
          recordDate: e.date,
          direction: 'Input VAT',
          taxClassification: 'Standard Rated',
          vatRate: formatMoney(e.vatRate),
          taxableAmount: formatMoney(e.net),
          vatAmount: formatMoney(vatAmt),
          sourceType: 'expense',
          sourceId: expRow.id,
          journalEntryId: jeId,
          referenceNumber: e.inv,
          isDemoData: true,
        });
      }

      if (e.payCode === '1010') {
        fdCashBal = toMoney(fdCashBal - totalAmt);
        await db.insert(cashTransactions).values({
          cashAccountId: cashFrontDesk.id,
          transactionDate: e.date,
          type: 'Payment',
          referenceNumber: e.inv,
          description: e.desc,
          amount: formatMoney(totalAmt),
          balanceAfter: formatMoney(fdCashBal),
          sourceType: 'expense',
          sourceId: expRow.id,
          journalEntryId: jeId,
          createdByUid: 'system',
          isDemoData: true,
        });
      } else if (e.payCode === '1110') {
        rajhiBal = toMoney(rajhiBal - totalAmt);
        await db.insert(bankTransactions).values({
          bankAccountId: alRajhiBank.id,
          transactionDate: e.date,
          type: 'Withdrawal',
          referenceNumber: e.inv,
          description: e.desc,
          amount: formatMoney(totalAmt),
          balanceAfter: formatMoney(rajhiBal),
          isReconciled: true,
          reconciledAt: new Date(),
          sourceType: 'expense',
          sourceId: expRow.id,
          journalEntryId: jeId,
          createdByUid: 'system',
          isDemoData: true,
        });
      }
    }
  }

  // Update live cash & bank balances
  await db.update(cashAccounts).set({ currentBalance: formatMoney(fdCashBal) }).where(eq(cashAccounts.id, cashFrontDesk.id));
  await db.update(bankAccounts).set({ currentBalance: formatMoney(rajhiBal) }).where(eq(bankAccounts.id, alRajhiBank.id));
  await db.update(bankAccounts).set({ currentBalance: formatMoney(riyadBal) }).where(eq(bankAccounts.id, riyadBank.id));

  await db.insert(auditLogs).values({
    userUid: 'system',
    userEmail: 'system@hotelrona.sa',
    userName: 'System Bootstrap',
    action: 'SEED_DEMO_DATA',
    recordType: 'system',
    recordId: 'demo-seed',
    newValues: { note: 'Initial sample hotel chart of accounts and balanced demo dataset initialized.' },
    ipAddress: '127.0.0.1',
  });
}
