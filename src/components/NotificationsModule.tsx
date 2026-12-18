import React, { useMemo, useState } from 'react';
import { Bell, CheckCheck, RefreshCw, Send } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { NotificationRecord } from '../types/finance.ts';
import { formatDateShort } from '../utils/format.ts';

interface NotificationsModuleProps {
  notifications: NotificationRecord[];
  telegramConfigured: boolean;
  telegramEnabled: boolean;
  canManageSettings: boolean;
  onRefresh: () => void;
  onNavigateSettings: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const NotificationsModule: React.FC<NotificationsModuleProps> = ({
  notifications,
  telegramConfigured,
  telegramEnabled,
  canManageSettings,
  onRefresh,
  onNavigateSettings,
  onToast,
}) => {
  const [filter, setFilter] = useState<'all' | 'unread' | 'overdue'>('all');
  const [checking, setChecking] = useState(false);

  const filtered = useMemo(() => {
    return notifications.filter((n) => {
      if (filter === 'unread' && n.isRead) return false;
      if (filter === 'overdue' && n.triggerStage !== 'overdue') return false;
      return true;
    });
  }, [notifications, filter]);

  const handleRunCheck = async () => {
    setChecking(true);
    try {
      const resp = await authFetch('/api/notifications/run-check', { method: 'POST' });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Deadline check failed.');
      onToast(
        json.createdCount > 0
          ? `Generated ${json.createdCount} new deadline reminder(s).`
          : 'All deadline reminders are already up to date (duplicates prevented).',
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Check failed.', 'error');
    } finally {
      setChecking(false);
    }
  };

  const handleMarkRead = async (id: number) => {
    try {
      await authFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      onRefresh();
    } catch {
      onToast('Failed to mark read.', 'error');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await authFetch('/api/notifications/mark-all-read', { method: 'POST' });
      onToast('All notifications marked as read.');
      onRefresh();
    } catch {
      onToast('Failed to mark all as read.', 'error');
    }
  };

  const stageLabel = (stage: string) => {
    switch (stage) {
      case '3_days':
        return '3 Days Before Deadline';
      case '2_days':
        return '2 Days Before Deadline';
      case '1_day':
        return '1 Day Before Deadline';
      case 'due_today':
        return 'Payment Deadline Today';
      case 'overdue':
        return 'Overdue Unpaid Debt';
      default:
        return stage;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Automatic Deadline Reminders
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Automated alerts at 3 days, 2 days, 1 day before due date, on deadline, and overdue — with deduplication.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleRunCheck}
            disabled={checking}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            Run Deadline Scan
          </button>
          <button
            onClick={handleMarkAllRead}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            Mark All Read
          </button>
        </div>
      </div>

      {/* Telegram Integration Status Card */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="flex items-start gap-3">
          <Send className="w-4 h-4 text-[#0F294A] dark:text-blue-400 mt-0.5 shrink-0" />
          <div className="text-xs">
            <p className="font-semibold text-slate-900 dark:text-white">
              Telegram Bot Reminder Channel:{' '}
              {telegramEnabled && telegramConfigured ? 'Active' : 'Ready for Credentials'}
            </p>
            <p className="text-slate-500 dark:text-slate-400 mt-0.5">
              {telegramConfigured
                ? 'Server TELEGRAM_BOT_TOKEN is detected. Configure recipient Chat ID and toggle triggers in Settings.'
                : 'To enable automatic Telegram alerts, set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in server secrets and enable Telegram in Settings.'}
            </p>
          </div>
        </div>
        {canManageSettings && (
          <button
            onClick={onNavigateSettings}
            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer text-left"
          >
            Configure Preferences
          </button>
        )}
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
        {[
          { id: 'all', label: `All (${notifications.length})` },
          { id: 'unread', label: `Unread (${notifications.filter((n) => !n.isRead).length})` },
          {
            id: 'overdue',
            label: `Overdue (${notifications.filter((n) => n.triggerStage === 'overdue').length})`,
          },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setFilter(tab.id as 'all' | 'unread' | 'overdue')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              filter === tab.id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Notifications List */}
      <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            <Bell className="w-6 h-6 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
            No notifications in this view.
          </div>
        ) : (
          filtered.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                n.isRead ? 'opacity-75' : 'bg-slate-50/70 dark:bg-slate-800/30'
              }`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`font-semibold ${
                      n.severity === 'critical'
                        ? 'text-red-600 dark:text-red-400'
                        : n.severity === 'warning'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-blue-700 dark:text-blue-400'
                    }`}
                  >
                    {stageLabel(n.triggerStage)}
                  </span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                    ·
                  </span>
                  <span className="font-mono text-slate-500 dark:text-slate-400">
                    Due {formatDateShort(n.dueDate)}
                  </span>
                  {n.telegramSent && (
                    <>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                        ·
                      </span>
                      <span className="text-emerald-700 dark:text-emerald-400">Telegram Sent</span>
                    </>
                  )}
                </div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">{n.title}</p>
                <p className="text-xs text-slate-600 dark:text-slate-400">{n.message}</p>
              </div>

              {!n.isRead && (
                <button
                  onClick={() => handleMarkRead(n.id)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
                >
                  Mark Read
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
