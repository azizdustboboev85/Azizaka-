import React, { useState } from 'react';
import {
  Download,
  KeyRound,
  Plus,
  Save,
  Send,
  Shield,
  Upload,
} from 'lucide-react';
import { authFetch, changePassword } from '../lib/firebase.ts';
import { ALL_PERMISSION_KEYS } from '../lib/permissions.ts';
import type {
  AuditLogRecord,
  AuthUser,
  CompanySettings,
  CurrencyCode,
  RoleRecord,
  RoleSlug,
} from '../types/finance.ts';

interface SettingsModuleProps {
  currentUser: AuthUser;
  settings: CompanySettings | null;
  usersList: Array<{
    id: number;
    email: string;
    fullName: string;
    phone: string;
    department: string;
    roleSlug: RoleSlug;
    isActive: boolean;
  }>;
  rolesList: RoleRecord[];
  auditLogs: AuditLogRecord[];
  telegramConfigured: boolean;
  theme: 'light' | 'dark';
  onToggleTheme: (next: 'light' | 'dark') => void;
  onRefresh: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const SettingsModule: React.FC<SettingsModuleProps> = ({
  currentUser,
  settings,
  usersList,
  rolesList,
  auditLogs,
  telegramConfigured,
  theme,
  onToggleTheme,
  onRefresh,
  onToast,
}) => {
  const canManageSettings = currentUser.permissions.includes('settings:manage');
  const canManageUsers = currentUser.permissions.includes('users:manage');
  const canViewAudit = currentUser.permissions.includes('audit:view');

  const [tab, setTab] = useState<'profile' | 'company' | 'notifications' | 'users' | 'audit'>(
    canManageSettings ? 'company' : 'profile',
  );

  // Profile state
  const [profName, setProfName] = useState(currentUser.fullName);
  const [profPhone, setProfPhone] = useState(currentUser.phone);
  const [profDept, setProfDept] = useState(currentUser.department);

  // Company state
  const [compName, setCompName] = useState(settings?.companyName ?? 'FINCORE Holdings LLC');
  const [legalName, setLegalName] = useState(settings?.legalName ?? '');
  const [taxId, setTaxId] = useState(settings?.taxId ?? '');
  const [compPhone, setCompPhone] = useState(settings?.phone ?? '');
  const [compEmail, setCompEmail] = useState(settings?.email ?? '');
  const [compAddress, setCompAddress] = useState(settings?.address ?? '');
  const [logoDataUrl, setLogoDataUrl] = useState(settings?.logoDataUrl ?? '');
  const [defaultCurrency, setDefaultCurrency] = useState<CurrencyCode>(
    settings?.defaultCurrency ?? 'USD',
  );
  const [autoSyncFx, setAutoSyncFx] = useState(settings?.autoSyncExchangeRate ?? true);

  // Notification preferences
  const [n3, setN3] = useState(settings?.notify3DaysBefore ?? true);
  const [n2, setN2] = useState(settings?.notify2DaysBefore ?? true);
  const [n1, setN1] = useState(settings?.notify1DayBefore ?? true);
  const [nDue, setNDue] = useState(settings?.notifyOnDeadline ?? true);
  const [nOverdue, setNOverdue] = useState(settings?.notifyOverdue ?? true);
  const [tgEnabled, setTgEnabled] = useState(settings?.telegramEnabled ?? false);
  const [tgBotUser, setTgBotUser] = useState(settings?.telegramBotUsername ?? '');
  const [tgChatId, setTgChatId] = useState(settings?.telegramChatId ?? '');

  // Invite user state
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newDept, setNewDept] = useState('Finance');
  const [newRoleSlug, setNewRoleSlug] = useState<RoleSlug>('accountant');
  const [newPassword, setNewPassword] = useState('');

  const [showPwdForm, setShowPwdForm] = useState(false);
  const [currentPwd, setCurrentPwd] = useState('');
  const [nextPwd, setNextPwd] = useState('');

  const [saving, setSaving] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const resp = await authFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName: profName, phone: profPhone, department: profDept }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Profile update failed.');
      onToast('Profile updated.');
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await changePassword(currentPwd, nextPwd);
      onToast('Password updated successfully.');
      setCurrentPwd('');
      setNextPwd('');
      setShowPwdForm(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update password.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const resp = await authFetch('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          companyName: compName,
          legalName,
          taxId,
          phone: compPhone,
          email: compEmail,
          address: compAddress,
          logoDataUrl,
          defaultCurrency,
          autoSyncExchangeRate: autoSyncFx,
          notify3DaysBefore: n3,
          notify2DaysBefore: n2,
          notify1DayBefore: n1,
          notifyOnDeadline: nDue,
          notifyOverdue: nOverdue,
          telegramEnabled: tgEnabled,
          telegramBotUsername: tgBotUser,
          telegramChatId: tgChatId,
          themePreference: theme,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Settings save failed.');
      onToast('Company & system settings saved.');
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_000_000) {
      onToast('Logo image must be under 1 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setLogoDataUrl(String(reader.result ?? ''));
    reader.readAsDataURL(file);
  };

  const handleTestTelegram = async () => {
    try {
      const resp = await authFetch('/api/notifications/test-telegram', {
        method: 'POST',
        body: JSON.stringify({ chatId: tgChatId }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Telegram test failed.');
      onToast(json.message);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Telegram error.', 'error');
    }
  };

  const handleInviteUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim() || !newName.trim()) {
      onToast('Email and full name are required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const resp = await authFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          email: newEmail,
          fullName: newName,
          department: newDept,
          roleSlug: newRoleSlug,
          password: newPassword || undefined,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to add user.');
      onToast(`Team member ${json.user.email} provisioned.`);
      setNewEmail('');
      setNewName('');
      setNewPassword('');
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'User creation failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleChangeUserRole = async (userId: number, roleSlug: RoleSlug, isActive: boolean) => {
    try {
      const resp = await authFetch(`/api/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ roleSlug, isActive }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to update user.');
      onToast('User role/status updated.');
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const handleToggleRolePerm = async (role: RoleRecord, perm: string) => {
    if (role.slug === 'super_admin') return;
    const exists = role.permissions.includes(perm);
    const nextPerms = exists
      ? role.permissions.filter((p) => p !== perm)
      : [...role.permissions, perm];
    try {
      const resp = await authFetch(`/api/roles/${role.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ permissions: nextPerms }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to update role.');
      onToast(`Updated ${role.name} permission.`);
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const handleBackupDownload = async () => {
    try {
      const resp = await authFetch('/api/backup/export');
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Backup failed.');
      const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fincore_backup_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onToast('Full PostgreSQL JSON backup downloaded.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Backup failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Enterprise Settings & Security
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          Manage company profile, RBAC user roles, deadline alert schedules, backups, and audit logs.
        </p>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
        <button
          onClick={() => setTab('profile')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
            tab === 'profile'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          My Profile
        </button>
        {canManageSettings && (
          <button
            onClick={() => setTab('company')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'company'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Company & Currency
          </button>
        )}
        {canManageSettings && (
          <button
            onClick={() => setTab('notifications')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'notifications'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Alerts & Telegram
          </button>
        )}
        {canManageUsers && (
          <button
            onClick={() => setTab('users')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'users'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Users & Roles
          </button>
        )}
        {canViewAudit && (
          <button
            onClick={() => setTab('audit')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'audit'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Audit Logs ({auditLogs.length})
          </button>
        )}
      </div>

      {/* My Profile */}
      {tab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleSaveProfile}
            className="p-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Account Profile
            </h2>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Email</label>
              <input
                type="text"
                disabled
                value={currentUser.email}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Full Name
              </label>
              <input
                type="text"
                required
                value={profName}
                onChange={(e) => setProfName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Phone
                </label>
                <input
                  type="text"
                  value={profPhone}
                  onChange={(e) => setProfPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Department
                </label>
                <input
                  type="text"
                  value={profDept}
                  onChange={(e) => setProfDept(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 text-white cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Save Profile
            </button>
          </form>

          <div className="p-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Security, Theme & Session
            </h2>
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2">
              <p>
                Assigned Role:{' '}
                <span className="font-semibold text-slate-900 dark:text-white">
                  {currentUser.roleName}
                </span>
              </p>
              <p>
                Granted Permissions:{' '}
                <span className="font-mono">{currentUser.permissions.length} capabilities</span>
              </p>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowPwdForm((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {showPwdForm ? 'Hide Password Form' : 'Change Password'}
              </button>
              <button
                type="button"
                onClick={() => onToggleTheme(theme === 'light' ? 'dark' : 'light')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Switch to {theme === 'light' ? 'Dark' : 'Light'} Mode
              </button>
            </div>

            {showPwdForm && (
              <form onSubmit={handlePasswordChange} className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Current Password
                  </label>
                  <input
                    type="password"
                    required
                    value={currentPwd}
                    onChange={(e) => setCurrentPwd(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    New Password (min 6 characters)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={nextPwd}
                    onChange={(e) => setNextPwd(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 text-white cursor-pointer"
                >
                  Update Password
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Company & Currency Settings */}
      {tab === 'company' && canManageSettings && (
        <form
          onSubmit={handleSaveSettings}
          className="p-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Company Identity & Backup
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Corporate details appear on PDF & Excel reports.
              </p>
            </div>
            <button
              type="button"
              onClick={handleBackupDownload}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download Full DB Backup (JSON)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Company Name
              </label>
              <input
                type="text"
                value={compName}
                onChange={(e) => setCompName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Legal Entity Name
              </label>
              <input
                type="text"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tax ID / INN
              </label>
              <input
                type="text"
                value={taxId}
                onChange={(e) => setTaxId(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Treasury Phone
              </label>
              <input
                type="text"
                value={compPhone}
                onChange={(e) => setCompPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Corporate Email
              </label>
              <input
                type="email"
                value={compEmail}
                onChange={(e) => setCompEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Default Display Currency
              </label>
              <select
                value={defaultCurrency}
                onChange={(e) => setDefaultCurrency(e.target.value as CurrencyCode)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="USD">US Dollar (USD)</option>
                <option value="UZS">Uzbekistani Som (UZS)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Headquarters Address
            </label>
            <input
              type="text"
              value={compAddress}
              onChange={(e) => setCompAddress(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSyncFx}
                onChange={(e) => setAutoSyncFx(e.target.checked)}
                className="rounded"
              />
              Enable automatic USD/UZS FX rate sync
            </label>

            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
              <Upload className="w-3.5 h-3.5" />
              Upload Company Logo
              <input type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
            </label>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 text-white cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Save Company Settings
            </button>
          </div>
        </form>
      )}

      {/* Notifications & Telegram */}
      {tab === 'notifications' && canManageSettings && (
        <form
          onSubmit={handleSaveSettings}
          className="p-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Automated Reminder Schedule & Telegram Bot
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs text-slate-700 dark:text-slate-300">
            <label className="flex items-center gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input type="checkbox" checked={n3} onChange={(e) => setN3(e.target.checked)} />
              3 days before payment deadline
            </label>
            <label className="flex items-center gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input type="checkbox" checked={n2} onChange={(e) => setN2(e.target.checked)} />
              2 days before payment deadline
            </label>
            <label className="flex items-center gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input type="checkbox" checked={n1} onChange={(e) => setN1(e.target.checked)} />
              1 day before payment deadline
            </label>
            <label className="flex items-center gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input type="checkbox" checked={nDue} onChange={(e) => setNDue(e.target.checked)} />
              On payment deadline day
            </label>
            <label className="flex items-center gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={nOverdue}
                onChange={(e) => setNOverdue(e.target.checked)}
              />
              Daily alert while overdue
            </label>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                  Telegram Bot Dispatch
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Requires server secret <code className="font-mono">TELEGRAM_BOT_TOKEN</code> from
                  @BotFather. Status:{' '}
                  <span className="font-medium">
                    {telegramConfigured ? 'Token Configured' : 'Token Not Set in Secrets'}
                  </span>
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={tgEnabled}
                  onChange={(e) => setTgEnabled(e.target.checked)}
                />
                Enable Telegram
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Telegram Bot Username
                </label>
                <input
                  type="text"
                  value={tgBotUser}
                  onChange={(e) => setTgBotUser(e.target.value)}
                  placeholder="@fincore_alerts_bot"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Target Telegram Chat / Channel ID
                </label>
                <input
                  type="text"
                  value={tgChatId}
                  onChange={(e) => setTgChatId(e.target.value)}
                  placeholder="-1001234567890"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 text-white cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save Notification Settings
              </button>
              <button
                type="button"
                onClick={handleTestTelegram}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Send Test Telegram Alert
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Users & Role Permissions */}
      {tab === 'users' && canManageUsers && (
        <div className="space-y-6">
          <form
            onSubmit={handleInviteUser}
            className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
              Provision Team Member
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="Work email"
                className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Full name"
                className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={newDept}
                onChange={(e) => setNewDept(e.target.value)}
                placeholder="Department"
                className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <input
                type="password"
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Password (optional)"
                className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <select
                value={newRoleSlug}
                onChange={(e) => setNewRoleSlug(e.target.value as RoleSlug)}
                className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {rolesList.map((r) => (
                  <option key={r.id} value={r.slug}>
                    {r.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add User
              </button>
            </div>
          </form>

          <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Authorized Users Directory
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4">Name</th>
                    <th className="py-2.5 px-4">Email</th>
                    <th className="py-2.5 px-4">Department</th>
                    <th className="py-2.5 px-4">Role</th>
                    <th className="py-2.5 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {usersList.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-white">
                        {u.fullName}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300">
                        {u.email}
                      </td>
                      <td className="py-2.5 px-4 text-slate-500">{u.department}</td>
                      <td className="py-2.5 px-4">
                        <select
                          value={u.roleSlug}
                          onChange={(e) =>
                            handleChangeUserRole(u.id, e.target.value as RoleSlug, u.isActive)
                          }
                          className="px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
                        >
                          {rolesList.map((r) => (
                            <option key={r.id} value={r.slug}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-4">
                        <button
                          onClick={() => handleChangeUserRole(u.id, u.roleSlug, !u.isActive)}
                          className={`text-xs font-medium cursor-pointer ${
                            u.isActive
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {u.isActive ? 'Active' : 'Suspended'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#0F294A] dark:text-blue-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Role-Based Access Control (RBAC) Matrix
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4">Permission</th>
                    {rolesList.map((r) => (
                      <th key={r.id} className="py-2.5 px-3 text-center whitespace-nowrap">
                        {r.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {ALL_PERMISSION_KEYS.map((perm) => (
                    <tr key={perm}>
                      <td className="py-2 px-4 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {perm}
                      </td>
                      {rolesList.map((role) => (
                        <td key={role.id} className="py-2 px-3 text-center">
                          <input
                            type="checkbox"
                            disabled={role.slug === 'super_admin'}
                            checked={role.permissions.includes(perm)}
                            onChange={() => handleToggleRolePerm(role, perm)}
                            className="cursor-pointer disabled:opacity-60"
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Audit Logs */}
      {tab === 'audit' && canViewAudit && (
        <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Immutable Security & Financial Audit Trail
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                <tr>
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">User</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(log.createdAt).toISOString().slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                      {log.userName}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                      {log.userRole}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-blue-700 dark:text-blue-400 whitespace-nowrap">
                      {log.action} · {log.entityType}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">
                      {log.summary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
