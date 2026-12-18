import React from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  AlertTriangle,
  Plus,
  RefreshCw,
} from 'lucide-react';
import type { CurrencyCode, DashboardPayload } from '../types/finance.ts';
import { formatDateShort, formatMoney, formatRate } from '../utils/format.ts';
import {
  CashFlowTrendChart,
  CurrencyDistributionChart,
  MonthlyIncomeExpensesChart,
} from './Charts.tsx';

interface DashboardViewProps {
  data: DashboardPayload | null;
  loading: boolean;
  displayCurrency: CurrencyCode;
  onNavigate: (tab: string) => void;
  onRefresh: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  data,
  loading,
  displayCurrency,
  onNavigate,
  onRefresh,
}) => {
  if (loading && !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="h-28 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            />
          ))}
        </div>
        <div className="h-72 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800" />
      </div>
    );
  }

  if (!data) return null;

  const { kpis, charts, recentTransactions, latestExchangeRate } = data;

  const pickVal = (usd: number, uzs: number) =>
    displayCurrency === 'USD' ? formatMoney(usd, 'USD') : formatMoney(uzs, 'UZS');

  const kpiCards = [
    {
      label: 'Total Company Balance',
      value: pickVal(kpis.totalCompanyBalanceUsd, kpis.totalCompanyBalanceUzs),
      sub: `USD ${formatMoney(kpis.usdBalance, 'USD')} · UZS ${formatMoney(kpis.uzsBalance, 'UZS', true)}`,
      tone: 'primary',
    },
    {
      label: 'Total Money Received',
      value: pickVal(kpis.totalReceivedUsd, kpis.totalReceivedUzs),
      sub: `Today: ${pickVal(kpis.todayIncomeUsd, kpis.todayIncomeUzs)}`,
      tone: 'positive',
    },
    {
      label: 'Total Money Paid',
      value: pickVal(kpis.totalPaidUsd, kpis.totalPaidUzs),
      sub: `Today: ${pickVal(kpis.todayExpensesUsd, kpis.todayExpensesUzs)}`,
      tone: 'neutral',
    },
    {
      label: 'Monthly Profit & Loss',
      value: pickVal(kpis.monthlyProfitLossUsd, kpis.monthlyProfitLossUzs),
      sub: kpis.monthlyProfitLossUsd >= 0 ? 'Net positive operating margin' : 'Operating deficit',
      tone: kpis.monthlyProfitLossUsd >= 0 ? 'positive' : 'danger',
    },
    {
      label: 'Accounts Receivable',
      value: pickVal(kpis.totalReceivablesUsd, kpis.totalReceivablesUzs),
      sub: 'Open balances owed to company',
      tone: 'neutral',
      onClick: () => onNavigate('receivables'),
    },
    {
      label: 'Accounts Payable',
      value: pickVal(kpis.totalPayablesUsd, kpis.totalPayablesUzs),
      sub: 'Open balances company owes',
      tone: 'neutral',
      onClick: () => onNavigate('payables'),
    },
    {
      label: 'Overdue Debts',
      value: pickVal(kpis.overdueDebtsUsd, kpis.overdueDebtsUzs),
      sub: `${kpis.overdueCount} active overdue obligations`,
      tone: kpis.overdueCount > 0 ? 'danger' : 'positive',
      onClick: () => onNavigate('notifications'),
    },
    {
      label: 'Cash Flow Position',
      value: pickVal(kpis.cashFlowUsd, kpis.cashFlowUzs),
      sub: `FX Reference: 1 USD = ${formatRate(latestExchangeRate.rate)} UZS`,
      tone: 'neutral',
      onClick: () => onNavigate('currencies'),
    },
  ];

  const debtStatRows = [
    {
      label: 'Paid',
      count: charts.debtStats.paid.count,
      usd: charts.debtStats.paid.usd,
      barClass: 'bg-emerald-600 dark:bg-emerald-500',
    },
    {
      label: 'Partially Paid',
      count: charts.debtStats.partially_paid.count,
      usd: charts.debtStats.partially_paid.usd,
      barClass: 'bg-amber-500',
    },
    {
      label: 'Unpaid',
      count: charts.debtStats.unpaid.count,
      usd: charts.debtStats.unpaid.usd,
      barClass: 'bg-[#0F294A] dark:bg-blue-500',
    },
    {
      label: 'Overdue',
      count: charts.debtStats.overdue.count,
      usd: charts.debtStats.overdue.usd,
      barClass: 'bg-red-600 dark:bg-red-500',
    },
  ];
  const maxDebtStatUsd = Math.max(1, ...debtStatRows.map((d) => d.usd));

  const maxDebtorUsd = Math.max(1, ...charts.topDebtors.map((d) => d.remainingUsd));
  const maxCreditorUsd = Math.max(1, ...charts.topCreditors.map((c) => c.remainingUsd));

  return (
    <div className="space-y-6">
      {/* Executive Header Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Financial Overview
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Consolidated multi-currency treasury, receivables, payables, and operating cash flow.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={onRefresh}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            onClick={() => onNavigate('receivables')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Transaction
          </button>
        </div>
      </div>

      {/* Overdue Alert Banner if active */}
      {kpis.overdueCount > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-lg bg-red-50/80 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
            <p className="text-sm text-red-900 dark:text-red-200">
              <span className="font-semibold">{kpis.overdueCount} overdue debt record(s)</span>{' '}
              totaling{' '}
              <span className="font-mono tabular-nums font-semibold">
                {formatMoney(kpis.overdueDebtsUsd, 'USD')}
              </span>{' '}
              require immediate follow-up.
            </p>
          </div>
          <button
            onClick={() => onNavigate('notifications')}
            className="text-xs font-semibold text-red-700 dark:text-red-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer text-left"
          >
            Review Alerts
          </button>
        </div>
      )}

      {/* Dual Currency Dedicated Balances + Today Snapshot */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg bg-[#0A1628] text-white border border-slate-800">
          <p className="text-xs text-slate-300">USD Treasury Balance</p>
          <p className="text-xl font-semibold font-mono tabular-nums mt-1.5">
            {formatMoney(kpis.usdBalance, 'USD')}
          </p>
          <p className="text-xs text-slate-400 mt-2 font-mono tabular-nums">
            Today In: {formatMoney(kpis.todayIncomeUsd, 'USD')}
          </p>
        </div>
        <div className="p-4 rounded-lg bg-[#0F2442] text-white border border-slate-800">
          <p className="text-xs text-slate-300">UZS Treasury Balance</p>
          <p className="text-xl font-semibold font-mono tabular-nums mt-1.5">
            {formatMoney(kpis.uzsBalance, 'UZS')}
          </p>
          <p className="text-xs text-slate-400 mt-2 font-mono tabular-nums">
            Today Out: {formatMoney(kpis.todayExpensesUzs, 'UZS')}
          </p>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Today’s Income</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1.5">
            {pickVal(kpis.todayIncomeUsd, kpis.todayIncomeUzs)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            Verified settled inflows today
          </p>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Today’s Expenses</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-1.5">
            {pickVal(kpis.todayExpensesUsd, kpis.todayExpensesUzs)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            Operating & vendor outflows today
          </p>
        </div>
      </div>

      {/* 8-Card Enterprise Financial Matrix */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            onClick={card.onClick}
            className={`p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ${
              card.onClick ? 'cursor-pointer hover:border-slate-300 dark:hover:border-slate-700 transition-colors' : ''
            }`}
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{card.label}</p>
            <p
              className={`text-xl font-semibold font-mono tabular-nums mt-1.5 ${
                card.tone === 'danger'
                  ? 'text-red-600 dark:text-red-400'
                  : card.tone === 'positive'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-900 dark:text-white'
              }`}
            >
              {card.value}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 truncate">{card.sub}</p>
          </div>
        ))}
      </div>

      {/* Charts Row 1: Monthly Income & Expenses + Cash Flow Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Monthly Income & Expenses
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                6-month inflow vs outflow (historical transaction FX locked)
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#0F294A] dark:bg-blue-500" />
                Inflow
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-400 dark:bg-slate-600" />
                Outflow
              </span>
            </div>
          </div>
          <MonthlyIncomeExpensesChart data={charts.monthlySeries} />
        </div>

        <div className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Cash Flow Trend
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Monthly net liquidity trajectory in USD equivalent
              </p>
            </div>
          </div>
          <CashFlowTrendChart data={charts.monthlySeries} />
        </div>
      </div>

      {/* Charts Row 2: Debt Statistics + Currency Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Receivable Debt Statistics
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Portfolio breakdown by settlement status
            </p>
          </div>
          <div className="space-y-3.5">
            {debtStatRows.map((row) => (
              <div key={row.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    {row.label} ({row.count})
                  </span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatMoney(row.usd, 'USD')}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${row.barClass}`}
                    style={{ width: `${Math.max(4, (row.usd / maxDebtStatUsd) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Currency Distribution
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              USD vs UZS settlement volume across ledger entries
            </p>
          </div>
          <CurrencyDistributionChart {...charts.currencyDistribution} />
        </div>
      </div>

      {/* Top Debtors & Top Creditors */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Top Debtors</h2>
            <button
              onClick={() => onNavigate('receivables')}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
            >
              View All Receivables
            </button>
          </div>
          {charts.topDebtors.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
              No outstanding client receivables.
            </p>
          ) : (
            <div className="space-y-3">
              {charts.topDebtors.map((d) => (
                <div key={d.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate pr-3">
                      {d.name}
                    </span>
                    <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-white shrink-0">
                      {formatMoney(d.remainingUsd, 'USD')}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-[#0F294A] dark:bg-blue-500"
                      style={{ width: `${Math.max(6, (d.remainingUsd / maxDebtorUsd) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Top Creditors</h2>
            <button
              onClick={() => onNavigate('payables')}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
            >
              View All Payables
            </button>
          </div>
          {charts.topCreditors.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
              No outstanding vendor payables.
            </p>
          ) : (
            <div className="space-y-3">
              {charts.topCreditors.map((c) => (
                <div key={c.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate pr-3">
                      {c.name}
                    </span>
                    <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-white shrink-0">
                      {formatMoney(c.remainingUsd, 'USD')}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-amber-600 dark:bg-amber-500"
                      style={{ width: `${Math.max(6, (c.remainingUsd / maxCreditorUsd) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Transactions Table */}
      <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent Financial Transactions
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Immutable ledger entries preserving original currency and transaction-date FX rate
            </p>
          </div>
          <button
            onClick={() => onNavigate('transactions')}
            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Full Ledger
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                <th className="py-2.5 px-4">Reference</th>
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4">Counterparty</th>
                <th className="py-2.5 px-4">Category</th>
                <th className="py-2.5 px-4">Description</th>
                <th className="py-2.5 px-4 text-right">Amount</th>
                <th className="py-2.5 px-4 text-right">FX Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {recentTransactions.map((tx) => (
                <tr
                  key={tx.id}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <td className="py-3 px-4 font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {tx.referenceCode}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {formatDateShort(tx.date)}
                  </td>
                  <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {tx.counterpartyName || '—'}
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {tx.category}
                  </td>
                  <td className="py-3 px-4 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                    {tx.description}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        tx.direction === 'inflow'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : tx.direction === 'outflow'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {tx.direction === 'inflow' && <ArrowDownLeft className="w-3 h-3" />}
                      {tx.direction === 'outflow' && <ArrowUpRight className="w-3 h-3" />}
                      {formatMoney(tx.amount, tx.currency)}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {formatRate(tx.exchangeRate)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
