export type RoleSlug = 'super_admin' | 'director' | 'accountant' | 'manager' | 'employee';

export const PERMISSIONS = {
  DASHBOARD_VIEW: 'dashboard:view',
  RECEIVABLES_VIEW: 'receivables:view',
  RECEIVABLES_MANAGE: 'receivables:manage',
  PAYABLES_VIEW: 'payables:view',
  PAYABLES_MANAGE: 'payables:manage',
  PAYMENTS_RECORD: 'payments:record',
  INCOME_VIEW: 'income:view',
  INCOME_MANAGE: 'income:manage',
  EXPENSES_VIEW: 'expenses:view',
  EXPENSES_MANAGE: 'expenses:manage',
  CLIENTS_VIEW: 'clients:view',
  CLIENTS_MANAGE: 'clients:manage',
  SUPPLIERS_VIEW: 'suppliers:view',
  SUPPLIERS_MANAGE: 'suppliers:manage',
  CURRENCIES_VIEW: 'currencies:view',
  CURRENCIES_MANAGE: 'currencies:manage',
  REPORTS_VIEW: 'reports:view',
  REPORTS_EXPORT: 'reports:export',
  NOTIFICATIONS_VIEW: 'notifications:view',
  NOTIFICATIONS_MANAGE: 'notifications:manage',
  AUDIT_VIEW: 'audit:view',
  USERS_MANAGE: 'users:manage',
  SETTINGS_MANAGE: 'settings:manage',
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSION_KEYS: PermissionKey[] = Object.values(PERMISSIONS);

export const DEFAULT_ROLE_DEFINITIONS: Array<{
  name: string;
  slug: RoleSlug;
  description: string;
  permissions: PermissionKey[];
}> = [
  {
    name: 'Super Admin',
    slug: 'super_admin',
    description: 'Full unrestricted control over financials, users, permissions, security, and backups.',
    permissions: ALL_PERMISSION_KEYS,
  },
  {
    name: 'Director',
    slug: 'director',
    description: 'Executive visibility across all financial statements, debt portfolios, reports, and audit logs.',
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW,
      PERMISSIONS.RECEIVABLES_VIEW,
      PERMISSIONS.PAYABLES_VIEW,
      PERMISSIONS.INCOME_VIEW,
      PERMISSIONS.EXPENSES_VIEW,
      PERMISSIONS.CLIENTS_VIEW,
      PERMISSIONS.SUPPLIERS_VIEW,
      PERMISSIONS.CURRENCIES_VIEW,
      PERMISSIONS.REPORTS_VIEW,
      PERMISSIONS.REPORTS_EXPORT,
      PERMISSIONS.NOTIFICATIONS_VIEW,
      PERMISSIONS.AUDIT_VIEW,
    ],
  },
  {
    name: 'Accountant',
    slug: 'accountant',
    description: 'Manage daily income, expenses, receivables, payables, debt settlements, and FX rates.',
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW,
      PERMISSIONS.RECEIVABLES_VIEW,
      PERMISSIONS.RECEIVABLES_MANAGE,
      PERMISSIONS.PAYABLES_VIEW,
      PERMISSIONS.PAYABLES_MANAGE,
      PERMISSIONS.PAYMENTS_RECORD,
      PERMISSIONS.INCOME_VIEW,
      PERMISSIONS.INCOME_MANAGE,
      PERMISSIONS.EXPENSES_VIEW,
      PERMISSIONS.EXPENSES_MANAGE,
      PERMISSIONS.CLIENTS_VIEW,
      PERMISSIONS.CLIENTS_MANAGE,
      PERMISSIONS.SUPPLIERS_VIEW,
      PERMISSIONS.SUPPLIERS_MANAGE,
      PERMISSIONS.CURRENCIES_VIEW,
      PERMISSIONS.CURRENCIES_MANAGE,
      PERMISSIONS.REPORTS_VIEW,
      PERMISSIONS.REPORTS_EXPORT,
      PERMISSIONS.NOTIFICATIONS_VIEW,
      PERMISSIONS.NOTIFICATIONS_MANAGE,
    ],
  },
  {
    name: 'Manager',
    slug: 'manager',
    description: 'Manage assigned clients, suppliers, receivables, payables, and collect partial payments.',
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW,
      PERMISSIONS.RECEIVABLES_VIEW,
      PERMISSIONS.RECEIVABLES_MANAGE,
      PERMISSIONS.PAYABLES_VIEW,
      PERMISSIONS.PAYABLES_MANAGE,
      PERMISSIONS.PAYMENTS_RECORD,
      PERMISSIONS.CLIENTS_VIEW,
      PERMISSIONS.CLIENTS_MANAGE,
      PERMISSIONS.SUPPLIERS_VIEW,
      PERMISSIONS.SUPPLIERS_MANAGE,
      PERMISSIONS.CURRENCIES_VIEW,
      PERMISSIONS.REPORTS_VIEW,
      PERMISSIONS.NOTIFICATIONS_VIEW,
    ],
  },
  {
    name: 'Employee',
    slug: 'employee',
    description: 'Permitted operational access to assigned clients, debt reminders, and expense submissions.',
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW,
      PERMISSIONS.RECEIVABLES_VIEW,
      PERMISSIONS.CLIENTS_VIEW,
      PERMISSIONS.EXPENSES_VIEW,
      PERMISSIONS.EXPENSES_MANAGE,
      PERMISSIONS.CURRENCIES_VIEW,
      PERMISSIONS.NOTIFICATIONS_VIEW,
    ],
  },
];

export function hasPermission(permissions: string[] | undefined, required: PermissionKey): boolean {
  if (!permissions) return false;
  return permissions.includes(required);
}
