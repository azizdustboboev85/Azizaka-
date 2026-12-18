import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, RefreshCw, ShieldCheck } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { CurrencyCode, ExchangeRateInfo, ExchangeRateRecord } from '../types/finance.ts';
import { formatDateShort, formatMoney, formatRate, todayIso } from '../utils/format.ts';

interface CurrencyModuleProps {
  rates: ExchangeRateRecord[];
  latest: ExchangeRateInfo;
  canManage: boolean;
  onRefresh: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const CurrencyModule: React.FC<CurrencyModuleProps> = ({
  rates,
  latest,
  canManage,
  onRefresh,
  onToast,
}) => {
  const [manualRate, setManualRate] = useState(String(latest.rate));
  const [effectiveDate, setEffectiveDate] = useState(todayIso());
  const [notes, setNotes] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [saving, setSaving] = useState(false);

  // Conversion Calculator state
  const [calcAmount, setCalcAmount] = useState('10000');
  const [calcFrom, setCalcFrom] = useState<CurrencyCode>('USD');
  const [selectedRateId, setSelectedRateId] = useState<string>('latest');

  const activeCalcRate = useMemo(() => {
    if (selectedRateId === 'latest') return latest.rate;
    const found = rates.find((r) => String(r.id) === selectedRateId);
    return found ? Number(found.rate) : latest.rate;
  }, [selectedRateId, rates, latest.rate]);

  const convertedValue = useMemo(() => {
    const amt = Number(calcAmount);
    if (!Number.isFinite(amt) || amt <= 0) return 0;
    return calcFrom === 'USD' ? amt * activeCalcRate : amt / activeCalcRate;
  }, [calcAmount, calcFrom, activeCalcRate]);

  const handleSyncLive = async () => {
    setSyncing(true);
    try {
      const resp = await authFetch('/api/exchange-rates/sync', { method: 'POST' });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'FX sync failed.');
      onToast(
        json.fetchedLive
          ? `Live USD/UZS rate synced: ${formatRate(json.exchangeRate.rate)} UZS.`
          : `Live FX feed unreachable; retained verified rate ${formatRate(json.exchangeRate.rate)} UZS.`,
      );
      setManualRate(String(Number(json.exchangeRate.rate)));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Sync failed.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleManualSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const resp = await authFetch('/api/exchange-rates', {
        method: 'POST',
        body: JSON.stringify({
          rate: Number(manualRate),
          effectiveDate,
          notes,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to save exchange rate.');
      onToast(`Saved USD/UZS treasury rate: ${formatRate(json.exchangeRate.rate)}.`);
      setNotes('');
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Currency & Exchange Rates (USD / UZS)
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Live Central Bank sync, manual treasury rate overrides, conversion desk, and immutable FX audit history.
          </p>
        </div>
        {canManage && (
          <button
            onClick={handleSyncLive}
            disabled={syncing}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing FX Feed...' : 'Sync Live USD/UZS Rate'}
          </button>
        )}
      </div>

      {/* Integrity Banner */}
      <div className="flex items-start gap-3 p-4 rounded-lg bg-slate-100/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
        <ShieldCheck className="w-4 h-4 text-[#0F294A] dark:text-blue-400 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold text-slate-900 dark:text-white">
            Historical Rate Lock Guarantee:{' '}
          </span>
          Every receivable, payable, payment, income, and expense permanently stores its transaction-date exchange rate. Updating today’s rate never alters historical financial statements.
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Currency Conversion Calculator */}
        <div className="p-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Currency Conversion Calculator
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Convert between US Dollar and Uzbekistani Som using live or historical rates
            </p>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Amount
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={calcAmount}
                  onChange={(e) => setCalcAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Reference Rate Date
                </label>
                <select
                  value={selectedRateId}
                  onChange={(e) => setSelectedRateId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="latest">
                    Current Active ({formatRate(latest.rate)} UZS)
                  </option>
                  {rates.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.effectiveDate} — {formatRate(r.rate)} ({r.source})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 p-4 rounded-lg bg-[#0A1628] text-white">
              <div>
                <p className="text-xs text-slate-300">
                  {calcFrom === 'USD' ? 'USD → UZS Equivalent' : 'UZS → USD Equivalent'}
                </p>
                <p className="text-xl font-semibold font-mono tabular-nums mt-1">
                  {calcFrom === 'USD'
                    ? formatMoney(convertedValue, 'UZS')
                    : formatMoney(convertedValue, 'USD')}
                </p>
                <p className="text-[11px] text-slate-400 font-mono tabular-nums mt-1">
                  1 USD = {formatRate(activeCalcRate)} UZS
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCalcFrom(calcFrom === 'USD' ? 'UZS' : 'USD')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                Swap ({calcFrom})
              </button>
            </div>
          </div>
        </div>

        {/* Manual Rate Entry */}
        <div className="p-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Manual Treasury Rate Entry
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Active spot rate: 1 USD ={' '}
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {formatRate(latest.rate)} UZS
                </span>
              </p>
            </div>
          </div>

          <form onSubmit={handleManualSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  USD to UZS Rate *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1000"
                  required
                  disabled={!canManage}
                  value={manualRate}
                  onChange={(e) => setManualRate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Effective Date *
                </label>
                <input
                  type="date"
                  required
                  disabled={!canManage}
                  value={effectiveDate}
                  onChange={(e) => setEffectiveDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Treasury Note
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Commercial bank settlement desk rate"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>

            {canManage ? (
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Recording Rate...' : 'Publish Treasury Exchange Rate'}
              </button>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Read-only mode: Accountant or Super Admin permissions required to publish FX rates.
              </p>
            )}
          </form>
        </div>
      </div>

      {/* Historical Exchange Rates Table */}
      <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Historical Exchange Rate Registry
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                <th className="py-3 px-4">Effective Date</th>
                <th className="py-3 px-4">Pair</th>
                <th className="py-3 px-4 text-right">Rate (UZS per 1 USD)</th>
                <th className="py-3 px-4">Source</th>
                <th className="py-3 px-4">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {rates.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30">
                  <td className="py-3 px-4 font-mono tabular-nums font-medium text-slate-900 dark:text-white whitespace-nowrap">
                    {formatDateShort(r.effectiveDate)}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">
                    {r.baseCurrency}/{r.quoteCurrency}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                    {formatRate(r.rate)} UZS
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {r.source}
                  </td>
                  <td className="py-3 px-4 text-slate-500 dark:text-slate-400">{r.notes || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
