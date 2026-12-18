import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  description: text('description').notNull(),
  permissions: jsonb('permissions').$type<string[]>().notNull(),
  isSystem: boolean('is_system').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').default('').notNull(),
    fullName: text('full_name').notNull(),
    phone: text('phone').default('').notNull(),
    department: text('department').default('Finance').notNull(),
    roleId: integer('role_id').references(() => roles.id),
    roleSlug: text('role_slug').default('employee').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('users_role_slug_idx').on(table.roleSlug)],
);

export const clients = pgTable(
  'clients',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    companyName: text('company_name').default('').notNull(),
    phone: text('phone').notNull(),
    email: text('email').default('').notNull(),
    address: text('address').default('').notNull(),
    contactPerson: text('contact_person').default('').notNull(),
    assignedEmployeeId: integer('assigned_employee_id').references(() => users.id),
    notes: text('notes').default('').notNull(),
    createdById: integer('created_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('clients_name_idx').on(table.name),
    index('clients_phone_idx').on(table.phone),
  ],
);

export const suppliers = pgTable(
  'suppliers',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    companyName: text('company_name').default('').notNull(),
    phone: text('phone').notNull(),
    email: text('email').default('').notNull(),
    address: text('address').default('').notNull(),
    contactPerson: text('contact_person').default('').notNull(),
    assignedEmployeeId: integer('assigned_employee_id').references(() => users.id),
    notes: text('notes').default('').notNull(),
    createdById: integer('created_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('suppliers_name_idx').on(table.name),
    index('suppliers_phone_idx').on(table.phone),
  ],
);

export const exchangeRates = pgTable(
  'exchange_rates',
  {
    id: serial('id').primaryKey(),
    baseCurrency: text('base_currency').default('USD').notNull(),
    quoteCurrency: text('quote_currency').default('UZS').notNull(),
    rate: numeric('rate', { precision: 18, scale: 4 }).notNull(),
    source: text('source').default('manual').notNull(),
    effectiveDate: text('effective_date').notNull(), // YYYY-MM-DD
    notes: text('notes').default('').notNull(),
    recordedById: integer('recorded_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('exchange_rates_date_idx').on(table.effectiveDate)],
);

export const receivables = pgTable(
  'receivables',
  {
    id: serial('id').primaryKey(),
    referenceCode: text('reference_code').notNull().unique(),
    clientId: integer('client_id')
      .references(() => clients.id)
      .notNull(),
    contactName: text('contact_name').notNull(),
    contactPhone: text('contact_phone').notNull(),
    description: text('description').notNull(),
    transactionDate: text('transaction_date').notNull(), // YYYY-MM-DD
    debtAmount: numeric('debt_amount', { precision: 18, scale: 2 }).notNull(),
    currency: text('currency').notNull(), // USD | UZS
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 4 }).notNull(),
    amountUsd: numeric('amount_usd', { precision: 18, scale: 2 }).notNull(),
    amountUzs: numeric('amount_uzs', { precision: 20, scale: 2 }).notNull(),
    paidAmount: numeric('paid_amount', { precision: 18, scale: 2 }).default('0.00').notNull(),
    remainingAmount: numeric('remaining_amount', { precision: 18, scale: 2 }).notNull(),
    paymentDeadline: text('payment_deadline').notNull(), // YYYY-MM-DD
    status: text('status').default('unpaid').notNull(), // paid | partially_paid | unpaid | overdue
    responsibleEmployeeId: integer('responsible_employee_id').references(() => users.id),
    notes: text('notes').default('').notNull(),
    createdById: integer('created_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('receivables_client_idx').on(table.clientId),
    index('receivables_status_idx').on(table.status),
    index('receivables_deadline_idx').on(table.paymentDeadline),
  ],
);

export const payables = pgTable(
  'payables',
  {
    id: serial('id').primaryKey(),
    referenceCode: text('reference_code').notNull().unique(),
    supplierId: integer('supplier_id')
      .references(() => suppliers.id)
      .notNull(),
    contactName: text('contact_name').notNull(),
    contactPhone: text('contact_phone').notNull(),
    description: text('description').notNull(),
    transactionDate: text('transaction_date').notNull(), // YYYY-MM-DD
    debtAmount: numeric('debt_amount', { precision: 18, scale: 2 }).notNull(),
    currency: text('currency').notNull(), // USD | UZS
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 4 }).notNull(),
    amountUsd: numeric('amount_usd', { precision: 18, scale: 2 }).notNull(),
    amountUzs: numeric('amount_uzs', { precision: 20, scale: 2 }).notNull(),
    paidAmount: numeric('paid_amount', { precision: 18, scale: 2 }).default('0.00').notNull(),
    remainingAmount: numeric('remaining_amount', { precision: 18, scale: 2 }).notNull(),
    paymentDeadline: text('payment_deadline').notNull(), // YYYY-MM-DD
    status: text('status').default('unpaid').notNull(), // paid | partially_paid | unpaid | overdue
    responsibleEmployeeId: integer('responsible_employee_id').references(() => users.id),
    notes: text('notes').default('').notNull(),
    createdById: integer('created_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('payables_supplier_idx').on(table.supplierId),
    index('payables_status_idx').on(table.status),
    index('payables_deadline_idx').on(table.paymentDeadline),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    referenceCode: text('reference_code').notNull().unique(),
    debtType: text('debt_type').notNull(), // receivable | payable
    receivableId: integer('receivable_id').references(() => receivables.id),
    payableId: integer('payable_id').references(() => payables.id),
    paymentDate: text('payment_date').notNull(), // YYYY-MM-DD
    amount: numeric('amount', { precision: 18, scale: 2 }).notNull(),
    currency: text('currency').notNull(),
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 4 }).notNull(),
    amountUsd: numeric('amount_usd', { precision: 18, scale: 2 }).notNull(),
    amountUzs: numeric('amount_uzs', { precision: 20, scale: 2 }).notNull(),
    paymentMethod: text('payment_method').default('Bank Transfer').notNull(),
    notes: text('notes').default('').notNull(),
    recordedById: integer('recorded_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('payments_receivable_idx').on(table.receivableId),
    index('payments_payable_idx').on(table.payableId),
    index('payments_date_idx').on(table.paymentDate),
  ],
);

export const income = pgTable(
  'income',
  {
    id: serial('id').primaryKey(),
    referenceCode: text('reference_code').notNull().unique(),
    date: text('date').notNull(), // YYYY-MM-DD
    amount: numeric('amount', { precision: 18, scale: 2 }).notNull(),
    currency: text('currency').notNull(),
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 4 }).notNull(),
    amountUsd: numeric('amount_usd', { precision: 18, scale: 2 }).notNull(),
    amountUzs: numeric('amount_uzs', { precision: 20, scale: 2 }).notNull(),
    category: text('category').notNull(),
    description: text('description').notNull(),
    paymentMethod: text('payment_method').default('Bank Transfer').notNull(),
    clientId: integer('client_id').references(() => clients.id),
    receivableId: integer('receivable_id').references(() => receivables.id),
    responsibleEmployeeId: integer('responsible_employee_id').references(() => users.id),
    notes: text('notes').default('').notNull(),
    isEdited: boolean('is_edited').default(false).notNull(),
    createdById: integer('created_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('income_date_idx').on(table.date),
    index('income_client_idx').on(table.clientId),
  ],
);

export const expenses = pgTable(
  'expenses',
  {
    id: serial('id').primaryKey(),
    referenceCode: text('reference_code').notNull().unique(),
    date: text('date').notNull(), // YYYY-MM-DD
    amount: numeric('amount', { precision: 18, scale: 2 }).notNull(),
    currency: text('currency').notNull(),
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 4 }).notNull(),
    amountUsd: numeric('amount_usd', { precision: 18, scale: 2 }).notNull(),
    amountUzs: numeric('amount_uzs', { precision: 20, scale: 2 }).notNull(),
    category: text('category').notNull(),
    description: text('description').notNull(),
    paymentMethod: text('payment_method').default('Bank Transfer').notNull(),
    supplierId: integer('supplier_id').references(() => suppliers.id),
    payableId: integer('payable_id').references(() => payables.id),
    responsibleEmployeeId: integer('responsible_employee_id').references(() => users.id),
    notes: text('notes').default('').notNull(),
    isEdited: boolean('is_edited').default(false).notNull(),
    createdById: integer('created_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('expenses_date_idx').on(table.date),
    index('expenses_supplier_idx').on(table.supplierId),
  ],
);

export const transactions = pgTable(
  'transactions',
  {
    id: serial('id').primaryKey(),
    referenceCode: text('reference_code').notNull().unique(),
    type: text('type').notNull(), // income | expense | receivable_created | payable_created | receivable_payment | payable_payment
    direction: text('direction').notNull(), // inflow | outflow | neutral
    date: text('date').notNull(),
    amount: numeric('amount', { precision: 18, scale: 2 }).notNull(),
    currency: text('currency').notNull(),
    exchangeRate: numeric('exchange_rate', { precision: 18, scale: 4 }).notNull(),
    amountUsd: numeric('amount_usd', { precision: 18, scale: 2 }).notNull(),
    amountUzs: numeric('amount_uzs', { precision: 20, scale: 2 }).notNull(),
    category: text('category').notNull(),
    description: text('description').notNull(),
    paymentMethod: text('payment_method').default('Bank Transfer').notNull(),
    counterpartyName: text('counterparty_name').default('').notNull(),
    clientId: integer('client_id').references(() => clients.id),
    supplierId: integer('supplier_id').references(() => suppliers.id),
    receivableId: integer('receivable_id').references(() => receivables.id),
    payableId: integer('payable_id').references(() => payables.id),
    incomeId: integer('income_id').references(() => income.id),
    expenseId: integer('expense_id').references(() => expenses.id),
    paymentId: integer('payment_id').references(() => payments.id),
    responsibleEmployeeId: integer('responsible_employee_id').references(() => users.id),
    createdById: integer('created_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('transactions_date_idx').on(table.date),
    index('transactions_type_idx').on(table.type),
    index('transactions_currency_idx').on(table.currency),
  ],
);

export const attachments = pgTable(
  'attachments',
  {
    id: serial('id').primaryKey(),
    entityType: text('entity_type').notNull(), // receivable | payable | income | expense | client | supplier
    entityId: integer('entity_id').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull(),
    fileDataUrl: text('file_data_url').notNull(),
    uploadedById: integer('uploaded_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('attachments_entity_idx').on(table.entityType, table.entityId)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    dedupeKey: text('dedupe_key').notNull().unique(),
    debtType: text('debt_type').notNull(), // receivable | payable
    receivableId: integer('receivable_id').references(() => receivables.id),
    payableId: integer('payable_id').references(() => payables.id),
    recipientUserId: integer('recipient_user_id').references(() => users.id),
    title: text('title').notNull(),
    message: text('message').notNull(),
    severity: text('severity').default('warning').notNull(), // info | warning | critical
    triggerStage: text('trigger_stage').notNull(), // 3_days | 2_days | 1_day | due_today | overdue
    dueDate: text('due_date').notNull(),
    isRead: boolean('is_read').default(false).notNull(),
    telegramSent: boolean('telegram_sent').default(false).notNull(),
    telegramSentAt: timestamp('telegram_sent_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('notifications_read_idx').on(table.isRead),
    index('notifications_due_idx').on(table.dueDate),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id),
    userEmail: text('user_email').notNull(),
    userName: text('user_name').notNull(),
    userRole: text('user_role').notNull(),
    action: text('action').notNull(), // create | update | payment | login | settings | export | sync
    entityType: text('entity_type').notNull(),
    entityId: integer('entity_id'),
    summary: text('summary').notNull(),
    previousData: jsonb('previous_data'),
    newData: jsonb('new_data'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('audit_logs_entity_idx').on(table.entityType, table.entityId),
    index('audit_logs_created_idx').on(table.createdAt),
  ],
);

export const companySettings = pgTable('company_settings', {
  id: serial('id').primaryKey(),
  companyName: text('company_name').default('FINCORE Holdings LLC').notNull(),
  legalName: text('legal_name').default('FINCORE Enterprise Financial Group LLC').notNull(),
  taxId: text('tax_id').default('309481205').notNull(),
  phone: text('phone').default('+998 71 200 45 00').notNull(),
  email: text('email').default('treasury@fincore.uz').notNull(),
  address: text('address').default('14 Amir Temur Avenue, Tashkent 100000, Uzbekistan').notNull(),
  website: text('website').default('https://fincore.enterprise').notNull(),
  logoDataUrl: text('logo_data_url').default('').notNull(),
  defaultCurrency: text('default_currency').default('USD').notNull(),
  autoSyncExchangeRate: boolean('auto_sync_exchange_rate').default(true).notNull(),
  manualUsdUzsRate: numeric('manual_usd_uzs_rate', { precision: 18, scale: 4 })
    .default('12850.0000')
    .notNull(),
  notify3DaysBefore: boolean('notify_3_days_before').default(true).notNull(),
  notify2DaysBefore: boolean('notify_2_days_before').default(true).notNull(),
  notify1DayBefore: boolean('notify_1_day_before').default(true).notNull(),
  notifyOnDeadline: boolean('notify_on_deadline').default(true).notNull(),
  notifyOverdue: boolean('notify_overdue').default(true).notNull(),
  telegramEnabled: boolean('telegram_enabled').default(false).notNull(),
  telegramBotUsername: text('telegram_bot_username').default('').notNull(),
  telegramChatId: text('telegram_chat_id').default('').notNull(),
  themePreference: text('theme_preference').default('light').notNull(),
  updatedById: integer('updated_by_id').references(() => users.id),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const rolesRelations = relations(roles, ({ many }) => ({
  users: many(users),
}));

export const usersRelations = relations(users, ({ one }) => ({
  role: one(roles, {
    fields: [users.roleId],
    references: [roles.id],
  }),
}));

export const clientsRelations = relations(clients, ({ many }) => ({
  receivables: many(receivables),
  income: many(income),
}));

export const suppliersRelations = relations(suppliers, ({ many }) => ({
  payables: many(payables),
  expenses: many(expenses),
}));

export const receivablesRelations = relations(receivables, ({ one, many }) => ({
  client: one(clients, {
    fields: [receivables.clientId],
    references: [clients.id],
  }),
  payments: many(payments),
}));

export const payablesRelations = relations(payables, ({ one, many }) => ({
  supplier: one(suppliers, {
    fields: [payables.supplierId],
    references: [suppliers.id],
  }),
  payments: many(payments),
}));
