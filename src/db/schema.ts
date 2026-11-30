import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Roles & Permissions (RBAC)
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(), // Administrator, Manager, Accountant, Read-only user
  description: text('description').notNull().default(''),
  isSystem: boolean('is_system').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const permissions = pgTable('permissions', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  module: text('module').notNull(),
  description: text('description').notNull().default(''),
});

export const rolePermissions = pgTable(
  'role_permissions',
  {
    id: serial('id').primaryKey(),
    roleId: integer('role_id')
      .references(() => roles.id, { onDelete: 'cascade' })
      .notNull(),
    permissionId: integer('permission_id')
      .references(() => permissions.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (table) => [uniqueIndex('role_perm_unique_idx').on(table.roleId, table.permissionId)],
);

// 2. Users & Staff Invitations
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase Auth UID
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull().default(''),
  department: text('department').notNull().default('Finance & Accounting'),
  roleId: integer('role_id')
    .references(() => roles.id)
    .notNull(),
  isActive: boolean('is_active').notNull().default(true),
  approvalPinHash: text('approval_pin_hash'),
  sessionVersion: integer('session_version').notNull().default(1),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const staffInvites = pgTable('staff_invites', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull().default(''),
  department: text('department').notNull().default('Finance & Accounting'),
  roleId: integer('role_id')
    .references(() => roles.id)
    .notNull(),
  invitedByUid: text('invited_by_uid').notNull(),
  accepted: boolean('accepted').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 3. Chart of Accounts
export const accounts = pgTable('accounts', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  nameAr: text('name_ar').notNull().default(''),
  accountType: text('account_type').notNull(), // Asset | Liability | Equity | Revenue | Expense
  parentAccountId: integer('parent_account_id'),
  normalBalance: text('normal_balance').notNull().default('Debit'), // Debit | Credit
  isActive: boolean('is_active').notNull().default(true),
  isSystem: boolean('is_system').notNull().default(false),
  description: text('description').notNull().default(''),
  ministryMappingCode: text('ministry_mapping_code').notNull().default(''),
  isDemoData: boolean('is_demo_data').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 4. Suppliers
export const suppliers = pgTable('suppliers', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  nameAr: text('name_ar').notNull().default(''),
  vatNumber: text('vat_number').notNull().default(''),
  category: text('category').notNull().default('General'),
  contactPerson: text('contact_person').notNull().default(''),
  phone: text('phone').notNull().default(''),
  email: text('email').notNull().default(''),
  address: text('address').notNull().default(''),
  paymentTerms: text('payment_terms').notNull().default('Net 30'),
  isActive: boolean('is_active').notNull().default(true),
  isDemoData: boolean('is_demo_data').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 5. Configurable Saudi VAT Rates & Classifications
export const vatConfigs = pgTable('vat_configs', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  ratePercent: numeric('rate_percent', { precision: 5, scale: 2 }).notNull().default('15.00'),
  classification: text('classification').notNull(), // Standard Rated | Zero Rated | Exempt | Out of Scope
  appliesTo: text('applies_to').notNull().default('Both'), // Both | Revenue | Expense
  isDefault: boolean('is_default').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  description: text('description').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 6. Double-Entry Journal Entries & Lines
export const journalEntries = pgTable('journal_entries', {
  id: serial('id').primaryKey(),
  entryNumber: text('entry_number').notNull().unique(),
  postingDate: text('posting_date').notNull(), // YYYY-MM-DD (Asia/Riyadh)
  description: text('description').notNull(),
  sourceType: text('source_type').notNull(), // revenue | expense | cash_adjustment | bank_transfer | manual | reversal
  sourceId: integer('source_id'),
  reversedEntryId: integer('reversed_entry_id'),
  status: text('status').notNull().default('Draft'), // Draft | Posted | Reversed
  totalDebit: numeric('total_debit', { precision: 14, scale: 2 }).notNull().default('0.00'),
  totalCredit: numeric('total_credit', { precision: 14, scale: 2 }).notNull().default('0.00'),
  isDemoData: boolean('is_demo_data').notNull().default(false),
  createdByUid: text('created_by_uid').notNull(),
  createdByName: text('created_by_name').notNull().default(''),
  postedAt: timestamp('posted_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const journalEntryLines = pgTable('journal_entry_lines', {
  id: serial('id').primaryKey(),
  journalEntryId: integer('journal_entry_id')
    .references(() => journalEntries.id, { onDelete: 'cascade' })
    .notNull(),
  accountId: integer('account_id')
    .references(() => accounts.id)
    .notNull(),
  description: text('description').notNull().default(''),
  debit: numeric('debit', { precision: 14, scale: 2 }).notNull().default('0.00'),
  credit: numeric('credit', { precision: 14, scale: 2 }).notNull().default('0.00'),
  lineOrder: integer('line_order').notNull().default(1),
});

// 7. Revenues
export const revenues = pgTable('revenues', {
  id: serial('id').primaryKey(),
  transactionCode: text('transaction_code').notNull().unique(),
  transactionDate: text('transaction_date').notNull(), // YYYY-MM-DD
  category: text('category').notNull(),
  description: text('description').notNull(),
  amountBeforeVat: numeric('amount_before_vat', { precision: 14, scale: 2 }).notNull(),
  vatConfigId: integer('vat_config_id').references(() => vatConfigs.id),
  vatRate: numeric('vat_rate', { precision: 5, scale: 2 }).notNull().default('15.00'),
  vatAmount: numeric('vat_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
  totalAmount: numeric('total_amount', { precision: 14, scale: 2 }).notNull(),
  paymentMethod: text('payment_method').notNull(), // Cash | Bank transfer | Card | Other
  referenceNumber: text('reference_number').notNull().default(''),
  notes: text('notes').notNull().default(''),
  status: text('status').notNull().default('Posted'), // Draft | Posted | Reversed
  accountId: integer('account_id')
    .references(() => accounts.id)
    .notNull(),
  depositAccountId: integer('deposit_account_id')
    .references(() => accounts.id)
    .notNull(),
  journalEntryId: integer('journal_entry_id').references(() => journalEntries.id),
  isDemoData: boolean('is_demo_data').notNull().default(false),
  createdByUid: text('created_by_uid').notNull(),
  createdByName: text('created_by_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 8. Expenses
export const expenses = pgTable('expenses', {
  id: serial('id').primaryKey(),
  expenseCode: text('expense_code').notNull().unique(),
  expenseDate: text('expense_date').notNull(), // YYYY-MM-DD
  category: text('category').notNull(),
  supplierId: integer('supplier_id').references(() => suppliers.id),
  supplierName: text('supplier_name').notNull().default(''),
  invoiceNumber: text('invoice_number').notNull().default(''),
  description: text('description').notNull(),
  amountExclVat: numeric('amount_excl_vat', { precision: 14, scale: 2 }).notNull(),
  vatConfigId: integer('vat_config_id').references(() => vatConfigs.id),
  vatRate: numeric('vat_rate', { precision: 5, scale: 2 }).notNull().default('15.00'),
  vatAmount: numeric('vat_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
  totalAmount: numeric('total_amount', { precision: 14, scale: 2 }).notNull(),
  paymentMethod: text('payment_method').notNull(),
  status: text('status').notNull().default('Pending Approval'), // Draft | Pending Approval | Approved | Posted | Rejected | Reversed
  attachmentName: text('attachment_name'),
  attachmentMime: text('attachment_mime'),
  notes: text('notes').notNull().default(''),
  accountId: integer('account_id')
    .references(() => accounts.id)
    .notNull(),
  paymentAccountId: integer('payment_account_id')
    .references(() => accounts.id)
    .notNull(),
  journalEntryId: integer('journal_entry_id').references(() => journalEntries.id),
  approvedByUid: text('approved_by_uid'),
  approvedByName: text('approved_by_name'),
  approvedAt: timestamp('approved_at'),
  isDemoData: boolean('is_demo_data').notNull().default(false),
  createdByUid: text('created_by_uid').notNull(),
  createdByName: text('created_by_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 9. Cash Management
export const cashAccounts = pgTable('cash_accounts', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  location: text('location').notNull().default('Front Desk'),
  accountId: integer('account_id')
    .references(() => accounts.id)
    .notNull(),
  currency: text('currency').notNull().default('SAR'),
  openingBalance: numeric('opening_balance', { precision: 14, scale: 2 }).notNull().default('0.00'),
  currentBalance: numeric('current_balance', { precision: 14, scale: 2 }).notNull().default('0.00'),
  isActive: boolean('is_active').notNull().default(true),
  isDemoData: boolean('is_demo_data').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const cashTransactions = pgTable('cash_transactions', {
  id: serial('id').primaryKey(),
  cashAccountId: integer('cash_account_id')
    .references(() => cashAccounts.id)
    .notNull(),
  transactionDate: text('transaction_date').notNull(), // YYYY-MM-DD
  type: text('type').notNull(), // Receipt | Payment | Adjustment | Opening
  referenceNumber: text('reference_number').notNull().default(''),
  description: text('description').notNull(),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  balanceAfter: numeric('balance_after', { precision: 14, scale: 2 }).notNull(),
  sourceType: text('source_type'),
  sourceId: integer('source_id'),
  journalEntryId: integer('journal_entry_id').references(() => journalEntries.id),
  createdByUid: text('created_by_uid').notNull(),
  isDemoData: boolean('is_demo_data').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const cashReconciliations = pgTable('cash_reconciliations', {
  id: serial('id').primaryKey(),
  cashAccountId: integer('cash_account_id')
    .references(() => cashAccounts.id)
    .notNull(),
  reconciliationDate: text('reconciliation_date').notNull(),
  openingBalance: numeric('opening_balance', { precision: 14, scale: 2 }).notNull(),
  totalReceipts: numeric('total_receipts', { precision: 14, scale: 2 }).notNull(),
  totalPayments: numeric('total_payments', { precision: 14, scale: 2 }).notNull(),
  totalAdjustments: numeric('total_adjustments', { precision: 14, scale: 2 }).notNull(),
  expectedClosingBalance: numeric('expected_closing_balance', { precision: 14, scale: 2 }).notNull(),
  actualCountedBalance: numeric('actual_counted_balance', { precision: 14, scale: 2 }).notNull(),
  difference: numeric('difference', { precision: 14, scale: 2 }).notNull(),
  status: text('status').notNull(), // Balanced | Variance | Approved
  notes: text('notes').notNull().default(''),
  reconciledByUid: text('reconciled_by_uid').notNull(),
  reconciledByName: text('reconciled_by_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 10. Bank Management (never stores banking credentials)
export const bankAccounts = pgTable('bank_accounts', {
  id: serial('id').primaryKey(),
  bankName: text('bank_name').notNull(),
  accountName: text('account_name').notNull(),
  ibanMasked: text('iban_masked').notNull(),
  accountNumberMasked: text('account_number_masked').notNull(),
  accountId: integer('account_id')
    .references(() => accounts.id)
    .notNull(),
  currency: text('currency').notNull().default('SAR'),
  openingBalance: numeric('opening_balance', { precision: 14, scale: 2 }).notNull().default('0.00'),
  currentBalance: numeric('current_balance', { precision: 14, scale: 2 }).notNull().default('0.00'),
  isActive: boolean('is_active').notNull().default(true),
  isDemoData: boolean('is_demo_data').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const bankTransactions = pgTable('bank_transactions', {
  id: serial('id').primaryKey(),
  bankAccountId: integer('bank_account_id')
    .references(() => bankAccounts.id)
    .notNull(),
  transactionDate: text('transaction_date').notNull(),
  type: text('type').notNull(), // Deposit | Withdrawal | Transfer In | Transfer Out
  referenceNumber: text('reference_number').notNull().default(''),
  description: text('description').notNull(),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  balanceAfter: numeric('balance_after', { precision: 14, scale: 2 }).notNull(),
  isReconciled: boolean('is_reconciled').notNull().default(false),
  reconciledAt: timestamp('reconciled_at'),
  sourceType: text('source_type'),
  sourceId: integer('source_id'),
  journalEntryId: integer('journal_entry_id').references(() => journalEntries.id),
  createdByUid: text('created_by_uid').notNull(),
  isDemoData: boolean('is_demo_data').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const bankReconciliations = pgTable('bank_reconciliations', {
  id: serial('id').primaryKey(),
  bankAccountId: integer('bank_account_id')
    .references(() => bankAccounts.id)
    .notNull(),
  statementDate: text('statement_date').notNull(),
  openingBalance: numeric('opening_balance', { precision: 14, scale: 2 }).notNull(),
  statementClosingBalance: numeric('statement_closing_balance', { precision: 14, scale: 2 }).notNull(),
  bookClosingBalance: numeric('book_closing_balance', { precision: 14, scale: 2 }).notNull(),
  difference: numeric('difference', { precision: 14, scale: 2 }).notNull(),
  status: text('status').notNull(), // Reconciled | Discrepancy
  notes: text('notes').notNull().default(''),
  reconciledByUid: text('reconciled_by_uid').notNull(),
  reconciledByName: text('reconciled_by_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 11. VAT Records
export const vatRecords = pgTable('vat_records', {
  id: serial('id').primaryKey(),
  period: text('period').notNull(), // YYYY-MM
  recordDate: text('record_date').notNull(), // YYYY-MM-DD
  direction: text('direction').notNull(), // Output VAT | Input VAT
  taxClassification: text('tax_classification').notNull(),
  vatRate: numeric('vat_rate', { precision: 5, scale: 2 }).notNull(),
  taxableAmount: numeric('taxable_amount', { precision: 14, scale: 2 }).notNull(),
  vatAmount: numeric('vat_amount', { precision: 14, scale: 2 }).notNull(),
  sourceType: text('source_type').notNull(), // revenue | expense
  sourceId: integer('source_id').notNull(),
  journalEntryId: integer('journal_entry_id').references(() => journalEntries.id),
  referenceNumber: text('reference_number').notNull().default(''),
  isDemoData: boolean('is_demo_data').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 12. Immutable Audit Logs
export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid').notNull(),
  userEmail: text('user_email').notNull().default(''),
  userName: text('user_name').notNull().default(''),
  action: text('action').notNull(),
  recordType: text('record_type').notNull(),
  recordId: text('record_id').notNull(),
  previousValues: jsonb('previous_values'),
  newValues: jsonb('new_values'),
  ipAddress: text('ip_address'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 13. Saudi Ministry of Tourism (NTMP Financial API) Architecture
export const ministryAccountMappings = pgTable('ministry_account_mappings', {
  id: serial('id').primaryKey(),
  internalAccountId: integer('internal_account_id')
    .references(() => accounts.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  ministryAccountCode: text('ministry_account_code').notNull().default(''),
  ministryAccountName: text('ministry_account_name').notNull().default(''),
  ministryCategory: text('ministry_category').notNull().default(''),
  mappingStatus: text('mapping_status').notNull().default('Unmapped'), // Unmapped | Mapped | Verified
  validationStatus: text('validation_status').notNull().default('Pending'), // Pending | Valid | Warning | Invalid
  validationMessage: text('validation_message').notNull().default(''),
  updatedByUid: text('updated_by_uid').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const ministryApiConfigs = pgTable('ministry_api_configs', {
  id: serial('id').primaryKey(),
  environment: text('environment').notNull().default('Sandbox'), // Sandbox | Production
  apiVersion: text('api_version').notNull().default('Pending Official NTMP Specification'),
  baseUrl: text('base_url').notNull().default(''),
  clientId: text('client_id').notNull().default(''),
  clientSecretEncrypted: text('client_secret_encrypted').notNull().default(''),
  apiKeyEncrypted: text('api_key_encrypted').notNull().default(''),
  authMethod: text('auth_method').notNull().default('Pending Official Documentation'),
  connectionStatus: text('connection_status').notNull().default('Awaiting Official Credentials & Docs'),
  isTransmissionEnabled: boolean('is_transmission_enabled').notNull().default(false),
  lastSyncAt: timestamp('last_sync_at'),
  notes: text('notes').notNull().default(''),
  updatedByUid: text('updated_by_uid').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const ministrySubmissions = pgTable('ministry_submissions', {
  id: serial('id').primaryKey(),
  submissionCode: text('submission_code').notNull().unique(),
  reportingPeriod: text('reporting_period').notNull(), // YYYY-MM
  submissionDate: timestamp('submission_date'),
  dataType: text('data_type').notNull(), // Financial Summary | General Ledger | Trial Balance | Revenue & Occupancy
  environment: text('environment').notNull().default('Sandbox'),
  status: text('status').notNull().default('Draft'), // Draft | Ready for validation | Validated | Pending submission | Submitted | Accepted | Rejected | Failed
  payloadPreview: jsonb('payload_preview').notNull(),
  apiResponse: jsonb('api_response'),
  errorDetails: text('error_details'),
  retryCount: integer('retry_count').notNull().default(0),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  submittedByUid: text('submitted_by_uid').notNull(),
  submittedByName: text('submitted_by_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 14. Backup Metadata & Hotel Settings
export const backupMetadata = pgTable('backup_metadata', {
  id: serial('id').primaryKey(),
  backupCode: text('backup_code').notNull().unique(),
  backupType: text('backup_type').notNull(),
  recordCounts: jsonb('record_counts').notNull(),
  checksumSha256: text('checksum_sha256').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  status: text('status').notNull().default('Completed'),
  createdByUid: text('created_by_uid').notNull(),
  createdByName: text('created_by_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const hotelSettings = pgTable('hotel_settings', {
  id: serial('id').primaryKey(),
  hotelName: text('hotel_name').notNull().default('Hotel Rona'),
  city: text('city').notNull().default('Al Khobar'),
  country: text('country').notNull().default('Saudi Arabia'),
  currency: text('currency').notNull().default('SAR'),
  timezone: text('timezone').notNull().default('Asia/Riyadh'),
  fiscalYearStartMonth: integer('fiscal_year_start_month').notNull().default(1),
  defaultVatRate: numeric('default_vat_rate', { precision: 5, scale: 2 }).notNull().default('15.00'),
  vatRegistrationNumber: text('vat_registration_number').notNull().default(''),
  ntmpLicenseNumber: text('ntmp_license_number').notNull().default(''),
  languagePreference: text('language_preference').notNull().default('en'),
  rtlReady: boolean('rtl_ready').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Relations
export const rolesRelations = relations(roles, ({ many }) => ({
  users: many(users),
  rolePermissions: many(rolePermissions),
}));

export const usersRelations = relations(users, ({ one }) => ({
  role: one(roles, {
    fields: [users.roleId],
    references: [roles.id],
  }),
}));

export const journalEntriesRelations = relations(journalEntries, ({ many }) => ({
  lines: many(journalEntryLines),
}));

export const journalEntryLinesRelations = relations(journalEntryLines, ({ one }) => ({
  entry: one(journalEntries, {
    fields: [journalEntryLines.journalEntryId],
    references: [journalEntries.id],
  }),
  account: one(accounts, {
    fields: [journalEntryLines.accountId],
    references: [accounts.id],
  }),
}));
