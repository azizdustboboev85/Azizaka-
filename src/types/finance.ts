export type CurrencyCode = 'USD' | 'UZS';
export type DebtStatus = 'paid' | 'partially_paid' | 'unpaid' | 'overdue';
export type RoleSlug = 'super_admin' | 'director' | 'accountant' | 'manager' | 'employee';

export interface AuthUser {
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

export interface TeamMember {
  id: number;
  fullName: string;
  email: string;
  roleSlug: string;
  department: string;
  isActive: boolean;
}

export interface RoleRecord {
  id: number;
  name: string;
  slug: RoleSlug;
  description: string;
  permissions: string[];
  isSystem: boolean;
}

export interface CompanySettings {
  id: number;
  companyName: string;
  legalName: string;
  taxId: string;
  phone: string;
  email: string;
  address: string;
  website: string;
  logoDataUrl: string;
  defaultCurrency: CurrencyCode;
  autoSyncExchangeRate: boolean;
  manualUsdUzsRate: string;
  notify3DaysBefore: boolean;
  notify2DaysBefore: boolean;
  notify1DayBefore: boolean;
  notifyOnDeadline: boolean;
  notifyOverdue: boolean;
  telegramEnabled: boolean;
  telegramBotUsername: string;
  telegramChatId: string;
  themePreference: 'light' | 'dark';
}

export interface ExchangeRateInfo {
  rate: number;
  effectiveDate: string;
  source: string;
}

export interface ExchangeRateRecord {
  id: number;
  baseCurrency: string;
  quoteCurrency: string;
  rate: string;
  source: string;
  effectiveDate: string;
  notes: string;
  createdAt: string;
}

export interface PaymentRecord {
  id: number;
  referenceCode: string;
  debtType: 'receivable' | 'payable';
  receivableId: number | null;
  payableId: number | null;
  paymentDate: string;
  amount: string;
  currency: CurrencyCode;
  exchangeRate: string;
  amountUsd: string;
  amountUzs: string;
  paymentMethod: string;
  notes: string;
  createdAt: string;
}

export interface AttachmentMeta {
  id: number;
  entityType: string;
  entityId: number;
  fileName: string;
  mimeType: string;
  fileSize: number;
  fileDataUrl?: string;
  createdAt: string;
}

export interface DebtRecord {
  id: number;
  referenceCode: string;
  clientId?: number;
  supplierId?: number;
  contactName: string;
  contactPhone: string;
  description: string;
  transactionDate: string;
  debtAmount: string;
  currency: CurrencyCode;
  exchangeRate: string;
  amountUsd: string;
  amountUzs: string;
  paidAmount: string;
  remainingAmount: string;
  paymentDeadline: string;
  status: DebtStatus;
  responsibleEmployeeId: number | null;
  notes: string;
  payments: PaymentRecord[];
  attachments: AttachmentMeta[];
}

export interface ContactRecord {
  id: number;
  name: string;
  companyName: string;
  phone: string;
  email: string;
  address: string;
  contactPerson: string;
  assignedEmployeeId: number | null;
  notes: string;
  totalDebtUsd: number;
  totalPaidUsd: number;
  remainingBalanceUsd: number;
  activeReceivablesCount?: number;
  activePayablesCount?: number;
}

export interface LedgerEntry {
  id: number;
  referenceCode: string;
  date: string;
  amount: string;
  currency: CurrencyCode;
  exchangeRate: string;
  amountUsd: string;
  amountUzs: string;
  category: string;
  description: string;
  paymentMethod: string;
  clientId?: number | null;
  supplierId?: number | null;
  clientName?: string;
  supplierName?: string;
  responsibleEmployeeId: number | null;
  notes: string;
  isEdited: boolean;
  attachments: AttachmentMeta[];
}

export interface TransactionRecord {
  id: number;
  referenceCode: string;
  type: string;
  direction: 'inflow' | 'outflow' | 'neutral';
  date: string;
  amount: string;
  currency: CurrencyCode;
  exchangeRate: string;
  amountUsd: string;
  amountUzs: string;
  category: string;
  description: string;
  paymentMethod: string;
  counterpartyName: string;
  createdAt: string;
}

export interface NotificationRecord {
  id: number;
  dedupeKey: string;
  debtType: 'receivable' | 'payable';
  receivableId: number | null;
  payableId: number | null;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical';
  triggerStage: string;
  dueDate: string;
  isRead: boolean;
  telegramSent: boolean;
  createdAt: string;
}

export interface AuditLogRecord {
  id: number;
  userEmail: string;
  userName: string;
  userRole: string;
  action: string;
  entityType: string;
  entityId: number | null;
  summary: string;
  previousData: unknown;
  newData: unknown;
  createdAt: string;
}

export interface DashboardPayload {
  kpis: {
    totalCompanyBalanceUsd: number;
    totalCompanyBalanceUzs: number;
    totalReceivedUsd: number;
    totalReceivedUzs: number;
    totalPaidUsd: number;
    totalPaidUzs: number;
    totalReceivablesUsd: number;
    totalReceivablesUzs: number;
    totalPayablesUsd: number;
    totalPayablesUzs: number;
    overdueDebtsUsd: number;
    overdueDebtsUzs: number;
    overdueCount: number;
    todayIncomeUsd: number;
    todayIncomeUzs: number;
    todayExpensesUsd: number;
    todayExpensesUzs: number;
    monthlyProfitLossUsd: number;
    monthlyProfitLossUzs: number;
    cashFlowUsd: number;
    cashFlowUzs: number;
    usdBalance: number;
    uzsBalance: number;
    unreadAlerts: number;
  };
  charts: {
    monthlySeries: Array<{
      month: string;
      incomeUsd: number;
      expensesUsd: number;
      netCashFlowUsd: number;
    }>;
    debtStats: {
      paid: { count: number; usd: number };
      partially_paid: { count: number; usd: number };
      unpaid: { count: number; usd: number };
      overdue: { count: number; usd: number };
    };
    currencyDistribution: {
      usdVolumeUsd: number;
      uzsVolumeUsd: number;
      usdSharePct: number;
      uzsSharePct: number;
    };
    topDebtors: Array<{ id: number; name: string; remainingUsd: number }>;
    topCreditors: Array<{ id: number; name: string; remainingUsd: number }>;
  };
  recentTransactions: TransactionRecord[];
  latestExchangeRate: ExchangeRateInfo;
}
