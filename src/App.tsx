import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  Building2,
  CreditCard,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  Sun,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import {
  auth,
  authFetch,
  getPreviewRoleHeader,
  logOut,
  setPreviewRoleHeader,
} from './lib/firebase.ts';
import { PERMISSIONS } from './lib/permissions.ts';
import type {
  AuditLogRecord,
  AuthUser,
  CompanySettings,
  ContactRecord,
  CurrencyCode,
  DashboardPayload,
  DebtRecord,
  ExchangeRateInfo,
  ExchangeRateRecord,
  LedgerEntry,
  NotificationRecord,
  RoleRecord,
  RoleSlug,
  TeamMember,
  TransactionRecord,
} from './types/finance.ts';
import { formatRate } from './utils/format.ts';
import { AuthView } from './components/AuthView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { DebtModule } from './components/DebtModule.tsx';
import { ContactsModule } from './components/ContactsModule.tsx';
import { LedgerModule } from './components/LedgerModule.tsx';
import { CurrencyModule } from './components/CurrencyModule.tsx';
import { ReportsModule } from './components/ReportsModule.tsx';
import { NotificationsModule } from './components/NotificationsModule.tsx';
import { SettingsModule } from './components/SettingsModule.tsx';

export default function App() {
  const [firebaseReady, setFirebaseReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<CompanySettings | null>(null);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [rolesList, setRolesList] = useState<RoleRecord[]>([]);
  const [latestRate, setLatestRate] = useState<ExchangeRateInfo>({
    rate: 12850,
    effectiveDate: '',
    source: 'CBU',
  });
  const [telegramConfigured, setTelegramConfigured] = useState(false);

  // Module datasets
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [receivables, setReceivables] = useState<DebtRecord[]>([]);
  const [payables, setPayables] = useState<DebtRecord[]>([]);
  const [clients, setClients] = useState<ContactRecord[]>([]);
  const [suppliers, setSuppliers] = useState<ContactRecord[]>([]);
  const [incomeRows, setIncomeRows] = useState<LedgerEntry[]>([]);
  const [expenseRows, setExpenseRows] = useState<LedgerEntry[]>([]);
  const [allTransactions, setAllTransactions] = useState<TransactionRecord[]>([]);
  const [ratesHistory, setRatesHistory] = useState<ExchangeRateRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [usersList, setUsersList] = useState<
    Array<{
      id: number;
      email: string;
      fullName: string;
      phone: string;
      department: string;
      roleSlug: RoleSlug;
      isActive: boolean;
    }>
  >([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);

  // UI state
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [displayCurrency, setDisplayCurrency] = useState<CurrencyCode>('USD');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [globalSearch, setGlobalSearch] = useState('');
  const [loadingData, setLoadingData] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const showToast = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4500);
  }, []);

  const applyTheme = useCallback((next: 'light' | 'dark') => {
    setTheme(next);
    if (next === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, []);

  const loadAllWorkspaceData = useCallback(async () => {
    setLoadingData(true);
    try {
      const meResp = await authFetch('/api/auth/me');
      if (!meResp.ok) {
        const errJson = await meResp.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to authenticate workspace session.');
      }
      const meJson = await meResp.json();
      const user: AuthUser = meJson.user;
      setCurrentUser(user);
      setSettings(meJson.settings);
      setTeam(meJson.team ?? []);
      setRolesList(meJson.roles ?? []);
      setLatestRate(meJson.latestExchangeRate);
      setTelegramConfigured(Boolean(meJson.telegramConfigured));

      if (meJson.settings?.defaultCurrency) {
        setDisplayCurrency(meJson.settings.defaultCurrency);
      }

      const perms: string[] = user.permissions ?? [];
      const fetches: Array<Promise<void>> = [];

      const safeGet = async (url: string, onSuccess: (data: any) => void) => {
        try {
          const r = await authFetch(url);
          if (r.ok) {
            const j = await r.json();
            onSuccess(j);
          }
        } catch {
          // ignore individual section fetch failure
        }
      };

      if (perms.includes(PERMISSIONS.DASHBOARD_VIEW)) {
        fetches.push(safeGet('/api/dashboard', (d) => setDashboard(d)));
        fetches.push(safeGet('/api/transactions', (d) => setAllTransactions(d.transactions ?? [])));
      }
      if (perms.includes(PERMISSIONS.RECEIVABLES_VIEW)) {
        fetches.push(safeGet('/api/receivables', (d) => setReceivables(d.receivables ?? [])));
      }
      if (perms.includes(PERMISSIONS.PAYABLES_VIEW)) {
        fetches.push(safeGet('/api/payables', (d) => setPayables(d.payables ?? [])));
      }
      if (perms.includes(PERMISSIONS.CLIENTS_VIEW)) {
        fetches.push(safeGet('/api/clients', (d) => setClients(d.clients ?? [])));
      }
      if (perms.includes(PERMISSIONS.SUPPLIERS_VIEW)) {
        fetches.push(safeGet('/api/suppliers', (d) => setSuppliers(d.suppliers ?? [])));
      }
      if (perms.includes(PERMISSIONS.INCOME_VIEW)) {
        fetches.push(safeGet('/api/income', (d) => setIncomeRows(d.income ?? [])));
      }
      if (perms.includes(PERMISSIONS.EXPENSES_VIEW)) {
        fetches.push(safeGet('/api/expenses', (d) => setExpenseRows(d.expenses ?? [])));
      }
      if (perms.includes(PERMISSIONS.CURRENCIES_VIEW)) {
        fetches.push(safeGet('/api/exchange-rates', (d) => setRatesHistory(d.rates ?? [])));
      }
      if (perms.includes(PERMISSIONS.NOTIFICATIONS_VIEW)) {
        fetches.push(safeGet('/api/notifications', (d) => setNotifications(d.notifications ?? [])));
      }
      if (perms.includes(PERMISSIONS.USERS_MANAGE)) {
        fetches.push(safeGet('/api/users', (d) => setUsersList(d.users ?? [])));
      }
      if (perms.includes(PERMISSIONS.AUDIT_VIEW)) {
        fetches.push(safeGet('/api/audit-logs', (d) => setAuditLogs(d.logs ?? [])));
      }

      await Promise.all(fetches);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Workspace sync error.', 'error');
    } finally {
      setLoadingData(false);
    }
  }, [showToast]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseReady(true);
      if (fbUser) {
        setSignedIn(true);
        loadAllWorkspaceData();
      } else {
        setSignedIn(false);
        setCurrentUser(null);
      }
    });
    return () => unsub();
  }, [loadAllWorkspaceData]);

  const handleGlobalSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveTab('transactions');
  };

  const handleRolePreviewChange = async (nextSlug: string) => {
    setPreviewRoleHeader(nextSlug === currentUser?.actualRoleSlug ? null : nextSlug);
    await loadAllWorkspaceData();
    setActiveTab('dashboard');
    showToast(`Switched preview perspective to ${nextSlug.replace('_', ' ')}.`);
  };

  const handleSignOut = async () => {
    await logOut();
    setSignedIn(false);
    setCurrentUser(null);
    setDashboard(null);
  };

  if (!firebaseReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#070D1A]">
        <div className="text-sm text-slate-500 dark:text-slate-400">Initializing FINCORE...</div>
      </div>
    );
  }

  if (!signedIn) {
    return <AuthView onSuccess={() => setSignedIn(true)} />;
  }

  const perms = currentUser?.permissions ?? [];
  const can = (p: string) => perms.includes(p);
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, show: can(PERMISSIONS.DASHBOARD_VIEW) },
    { id: 'receivables', label: 'Receivables', icon: ArrowDownLeft, show: can(PERMISSIONS.RECEIVABLES_VIEW) },
    { id: 'payables', label: 'Payables', icon: ArrowUpRight, show: can(PERMISSIONS.PAYABLES_VIEW) },
    { id: 'income', label: 'Income', icon: Wallet, show: can(PERMISSIONS.INCOME_VIEW) },
    { id: 'expenses', label: 'Expenses', icon: CreditCard, show: can(PERMISSIONS.EXPENSES_VIEW) },
    { id: 'transactions', label: 'Ledger Search', icon: ListOrdered, show: can(PERMISSIONS.DASHBOARD_VIEW) },
    { id: 'clients', label: 'Clients', icon: Building2, show: can(PERMISSIONS.CLIENTS_VIEW) },
    { id: 'suppliers', label: 'Suppliers', icon: Truck, show: can(PERMISSIONS.SUPPLIERS_VIEW) },
    { id: 'currencies', label: 'FX & Currency', icon: ArrowLeftRight, show: can(PERMISSIONS.CURRENCIES_VIEW) },
    { id: 'reports', label: 'Reports', icon: BarChart3, show: can(PERMISSIONS.REPORTS_VIEW) },
    { id: 'notifications', label: 'Reminders', icon: Bell, show: can(PERMISSIONS.NOTIFICATIONS_VIEW), badge: unreadCount },
    { id: 'settings', label: 'Settings', icon: Settings, show: true },
  ].filter((item) => item.show);

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#0A1628] text-slate-200 select-none">
      {/* Brand Lockup */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {settings?.logoDataUrl ? (
            <img
              src={settings.logoDataUrl}
              alt="Company logo"
              className="w-7 h-7 rounded object-cover shrink-0"
              referrerPolicy="no-referrer"
            />
          ) : (
            <svg
              width="28"
              height="28"
              viewBox="0 0 32 32"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="shrink-0"
            >
              <rect width="32" height="32" rx="6" fill="#1D4ED8" />
              <path d="M9 10H23V13H12.5V15.5H20.5V18.5H12.5V23H9V10Z" fill="#FFFFFF" />
            </svg>
          )}
          <span className="font-display font-bold text-base tracking-tight text-white truncate">
            FINCORE
          </span>
        </div>
        <button
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                setActiveTab(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                isActive
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 whitespace-nowrap">
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className="font-mono tabular-nums text-[11px] font-semibold text-amber-300">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom FX & User Info */}
      <div className="p-4 border-t border-white/10 space-y-3 shrink-0">
        <div className="px-3 py-2 rounded-lg bg-white/5 text-[11px]">
          <p className="text-slate-400">Active USD/UZS Rate</p>
          <p className="font-mono tabular-nums font-semibold text-white mt-0.5">
            1 USD = {formatRate(latestRate.rate)} UZS
          </p>
        </div>

        <div className="flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <p className="text-xs font-medium text-white truncate">
              {currentUser?.fullName}
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              {currentUser?.roleName}
            </p>
          </div>
          <button
            onClick={handleSignOut}
            title="Sign Out"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#070D1A] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">{renderSidebarContent()}</div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-white/95 dark:bg-[#0A1322]/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>

            <form onSubmit={handleGlobalSearchSubmit} className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Global search: client, ref ID, amount, date..."
                className="w-full pl-9 pr-3 py-1.5 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
              />
            </form>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Super Admin Role Preview Switcher */}
            {currentUser?.actualRoleSlug === 'super_admin' && (
              <select
                value={getPreviewRoleHeader() || currentUser.roleSlug}
                onChange={(e) => handleRolePreviewChange(e.target.value)}
                title="Preview Role Access"
                className="hidden md:block px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200"
              >
                <option value="super_admin">Role: Super Admin</option>
                <option value="director">Role: Director</option>
                <option value="accountant">Role: Accountant</option>
                <option value="manager">Role: Manager</option>
                <option value="employee">Role: Employee</option>
              </select>
            )}

            {/* Display Currency Toggle */}
            <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(['USD', 'UZS'] as CurrencyCode[]).map((cur) => (
                <button
                  key={cur}
                  onClick={() => setDisplayCurrency(cur)}
                  className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors cursor-pointer ${
                    displayCurrency === cur
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {cur}
                </button>
              ))}
            </div>

            {/* Theme Switch */}
            <button
              onClick={() => applyTheme(theme === 'light' ? 'dark' : 'light')}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Toggle Light/Dark theme"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            {/* Notifications Bell */}
            {can(PERMISSIONS.NOTIFICATIONS_VIEW) && (
              <button
                onClick={() => setActiveTab('notifications')}
                className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Deadline Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 px-1.5 min-w-[18px] h-[18px] rounded-full bg-red-600 text-white text-[10px] font-mono flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>
            )}
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              data={dashboard}
              loading={loadingData}
              displayCurrency={displayCurrency}
              onNavigate={setActiveTab}
              onRefresh={loadAllWorkspaceData}
            />
          )}

          {activeTab === 'receivables' && (
            <DebtModule
              mode="receivable"
              records={receivables}
              contacts={clients}
              team={team}
              latestRate={latestRate.rate}
              canManage={can(PERMISSIONS.RECEIVABLES_MANAGE)}
              canRecordPayment={can(PERMISSIONS.PAYMENTS_RECORD)}
              onRefresh={loadAllWorkspaceData}
              onToast={showToast}
            />
          )}

          {activeTab === 'payables' && (
            <DebtModule
              mode="payable"
              records={payables}
              contacts={suppliers}
              team={team}
              latestRate={latestRate.rate}
              canManage={can(PERMISSIONS.PAYABLES_MANAGE)}
              canRecordPayment={can(PERMISSIONS.PAYMENTS_RECORD)}
              onRefresh={loadAllWorkspaceData}
              onToast={showToast}
            />
          )}

          {activeTab === 'income' && (
            <LedgerModule
              mode="income"
              incomeRows={incomeRows}
              expenseRows={expenseRows}
              allTransactions={allTransactions}
              clients={clients}
              suppliers={suppliers}
              team={team}
              latestRate={latestRate.rate}
              canManageIncome={can(PERMISSIONS.INCOME_MANAGE)}
              canManageExpenses={can(PERMISSIONS.EXPENSES_MANAGE)}
              onRefresh={loadAllWorkspaceData}
              onToast={showToast}
            />
          )}

          {activeTab === 'expenses' && (
            <LedgerModule
              mode="expense"
              incomeRows={incomeRows}
              expenseRows={expenseRows}
              allTransactions={allTransactions}
              clients={clients}
              suppliers={suppliers}
              team={team}
              latestRate={latestRate.rate}
              canManageIncome={can(PERMISSIONS.INCOME_MANAGE)}
              canManageExpenses={can(PERMISSIONS.EXPENSES_MANAGE)}
              onRefresh={loadAllWorkspaceData}
              onToast={showToast}
            />
          )}

          {activeTab === 'transactions' && (
            <LedgerModule
              mode="transactions"
              incomeRows={incomeRows}
              expenseRows={expenseRows}
              allTransactions={allTransactions}
              clients={clients}
              suppliers={suppliers}
              team={team}
              latestRate={latestRate.rate}
              canManageIncome={can(PERMISSIONS.INCOME_MANAGE)}
              canManageExpenses={can(PERMISSIONS.EXPENSES_MANAGE)}
              initialSearch={globalSearch}
              onRefresh={loadAllWorkspaceData}
              onToast={showToast}
            />
          )}

          {activeTab === 'clients' && (
            <ContactsModule
              mode="client"
              contacts={clients}
              team={team}
              canManage={can(PERMISSIONS.CLIENTS_MANAGE)}
              onRefresh={loadAllWorkspaceData}
              onToast={showToast}
            />
          )}

          {activeTab === 'suppliers' && (
            <ContactsModule
              mode="supplier"
              contacts={suppliers}
              team={team}
              canManage={can(PERMISSIONS.SUPPLIERS_MANAGE)}
              onRefresh={loadAllWorkspaceData}
              onToast={showToast}
            />
          )}

          {activeTab === 'currencies' && (
            <CurrencyModule
              rates={ratesHistory}
              latest={latestRate}
              canManage={can(PERMISSIONS.CURRENCIES_MANAGE)}
              onRefresh={loadAllWorkspaceData}
              onToast={showToast}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsModule
              canExport={can(PERMISSIONS.REPORTS_EXPORT)}
              onToast={showToast}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationsModule
              notifications={notifications}
              telegramConfigured={telegramConfigured}
              telegramEnabled={Boolean(settings?.telegramEnabled)}
              canManageSettings={can(PERMISSIONS.SETTINGS_MANAGE)}
              onRefresh={loadAllWorkspaceData}
              onNavigateSettings={() => setActiveTab('settings')}
              onToast={showToast}
            />
          )}

          {activeTab === 'settings' && currentUser && (
            <SettingsModule
              currentUser={currentUser}
              settings={settings}
              usersList={usersList}
              rolesList={rolesList}
              auditLogs={auditLogs}
              telegramConfigured={telegramConfigured}
              theme={theme}
              onToggleTheme={applyTheme}
              onRefresh={loadAllWorkspaceData}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {/* Toast Feedback */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-lg shadow-lg border text-xs font-medium ${
            toast.type === 'error'
              ? 'bg-red-950 text-red-100 border-red-800'
              : 'bg-[#0A1628] text-white border-slate-700'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
