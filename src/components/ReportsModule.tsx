import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText, RefreshCw } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatMoney, todayIso } from '../utils/format.ts';
import { exportReportToCsv, exportReportToExcel, exportReportToPdf } from '../utils/export.ts';

interface ReportsModuleProps {
  canExport: boolean;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const REPORT_TYPES = [
  { id: 'daily', label: 'Daily Financial Report' },
  { id: 'weekly', label: 'Weekly Financial Report' },
  { id: 'monthly', label: 'Monthly Financial Report' },
  { id: 'annual', label: 'Annual Financial Report' },
  { id: 'receivables', label: 'Receivables Report' },
  { id: 'payables', label: 'Payables Report' },
  { id: 'overdue', label: 'Overdue Debts Report' },
  { id: 'income', label: 'Income Report' },
  { id: 'expense', label: 'Expense Report' },
  { id: 'pnl', label: 'Profit & Loss Report' },
  { id: 'cash_flow', label: 'Cash Flow Report' },
  { id: 'usd', label: 'USD Currency Report' },
  { id: 'uzs', label: 'UZS Currency Report' },
  { id: 'employee_activity', label: 'Employee Activity Report' },
];

export const ReportsModule: React.FC<ReportsModuleProps> = ({ canExport, onToast }) => {
  const today = todayIso();
  const [reportType, setReportType] = useState('monthly');
  const [fromDate, setFromDate] = useState(`${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);
  const [loading, setLoading] = useState(false);

  const [reportData, setReportData] = useState<{
    reportType: string;
    fromDate: string;
    toDate: string;
    summary: {
      totalInflowUsd: number;
      totalOutflowUsd: number;
      netUsd: number;
      totalInflowUzs: number;
      totalOutflowUzs: number;
      netUzs: number;
      recordCount: number;
    };
    rows: Array<Record<string, unknown>>;
  } | null>(null);

  const loadReport = async (type = reportType, from = fromDate, to = toDate) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ type });
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const resp = await authFetch(`/api/reports?${params.toString()}`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to generate report.');
      setReportData(json);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Report error.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport(reportType, fromDate, toDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportType]);

  const handleSelectReportType = (nextType: string) => {
    setReportType(nextType);
    const t = todayIso();
    if (nextType === 'daily') {
      setFromDate(t);
      setToDate(t);
    } else if (nextType === 'weekly') {
      const d = new Date();
      d.setDate(d.getDate() - 7);
      setFromDate(d.toISOString().slice(0, 10));
      setToDate(t);
    } else if (nextType === 'monthly') {
      setFromDate(`${t.slice(0, 7)}-01`);
      setToDate(t);
    } else if (nextType === 'annual') {
      setFromDate(`${t.slice(0, 4)}-01-01`);
      setToDate(t);
    } else {
      const d = new Date();
      d.setDate(d.getDate() - 365);
      setFromDate(d.toISOString().slice(0, 10));
      setToDate(t);
    }
  };

  const activeLabel = REPORT_TYPES.find((r) => r.id === reportType)?.label ?? 'Financial Report';

  const columns = reportData?.rows[0] ? Object.keys(reportData.rows[0]) : [];

  const formatColHeader = (key: string) =>
    key
      .replace(/([A-Z])/g, ' $1')
      .replace(/^./, (s) => s.toUpperCase())
      .trim();

  const buildExportPayload = () => {
    if (!reportData || reportData.rows.length === 0) return null;
    const headers = columns.map(formatColHeader);
    const rows = reportData.rows.map((r) =>
      columns.map((c) => {
        const val = r[c];
        if (typeof val === 'number') return val;
        return String(val ?? '—');
      }),
    );
    const filename = `fincore_${reportType}_${fromDate}_to_${toDate}`;
    const subtitle = `Period: ${reportData.fromDate} to ${reportData.toDate} | Records: ${reportData.summary.recordCount}`;
    const summaryLines = [
      `Inflow / Receivable Exposure: ${formatMoney(reportData.summary.totalInflowUsd, 'USD')} (${formatMoney(reportData.summary.totalInflowUzs, 'UZS')})`,
      `Outflow / Payable Exposure: ${formatMoney(reportData.summary.totalOutflowUsd, 'USD')} (${formatMoney(reportData.summary.totalOutflowUzs, 'UZS')})`,
      `Net Position: ${formatMoney(reportData.summary.netUsd, 'USD')}`,
    ];
    return { headers, rows, filename, subtitle, summaryLines };
  };

  const handleExportCsv = () => {
    const p = buildExportPayload();
    if (!p) {
      onToast('No rows available to export.', 'error');
      return;
    }
    exportReportToCsv(`${activeLabel} (${p.subtitle})`, p.headers, p.rows, p.filename);
    onToast('CSV report exported.');
  };

  const handleExportExcel = () => {
    const p = buildExportPayload();
    if (!p) {
      onToast('No rows available to export.', 'error');
      return;
    }
    exportReportToExcel(activeLabel, p.subtitle, p.headers, p.rows, p.filename);
    onToast('Excel report exported.');
  };

  const handleExportPdf = () => {
    const p = buildExportPayload();
    if (!p) {
      onToast('No rows available to export.', 'error');
      return;
    }
    exportReportToPdf(activeLabel, p.subtitle, p.summaryLines, p.headers, p.rows, p.filename);
    onToast('PDF report exported.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Reporting & Analytics Center
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Audit-grade financial reports preserving transaction-date exchange rates.
          </p>
        </div>

        {canExport && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Export PDF
            </button>
            <button
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Export Excel
            </button>
            <button
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        )}
      </div>

      {/* Report Selector & Date Controls */}
      <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {REPORT_TYPES.map((rt) => (
            <button
              key={rt.id}
              onClick={() => handleSelectReportType(rt.id)}
              className={`px-2.5 py-2 text-xs font-medium rounded-lg border text-left truncate transition-colors cursor-pointer ${
                reportType === rt.id
                  ? 'bg-[#0A192F] text-white border-[#0A192F] dark:bg-blue-600 dark:border-blue-600'
                  : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
              title={rt.label}
            >
              {rt.label.replace(' Report', '')}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">From Date</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">To Date</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
          <button
            onClick={() => loadReport(reportType, fromDate, toDate)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-100 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Generate
          </button>
        </div>
      </div>

      {/* Report Summary */}
      {reportData && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">Inflow / Receivable Value</p>
            <p className="text-lg font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 mt-1">
              {formatMoney(reportData.summary.totalInflowUsd, 'USD')}
            </p>
            <p className="text-xs font-mono tabular-nums text-slate-400 mt-0.5">
              {formatMoney(reportData.summary.totalInflowUzs, 'UZS')}
            </p>
          </div>
          <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">Outflow / Payable Value</p>
            <p className="text-lg font-mono tabular-nums font-semibold text-red-600 dark:text-red-400 mt-1">
              {formatMoney(reportData.summary.totalOutflowUsd, 'USD')}
            </p>
            <p className="text-xs font-mono tabular-nums text-slate-400 mt-0.5">
              {formatMoney(reportData.summary.totalOutflowUzs, 'UZS')}
            </p>
          </div>
          <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">Net Period Result</p>
            <p className="text-lg font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-1">
              {formatMoney(reportData.summary.netUsd, 'USD')}
            </p>
            <p className="text-xs text-slate-400 mt-0.5">
              {reportData.summary.recordCount} matching record(s)
            </p>
          </div>
        </div>
      )}

      {/* Report Data Table */}
      <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">{activeLabel}</h2>
          {reportData && (
            <span className="text-xs font-mono text-slate-500">
              {reportData.fromDate} → {reportData.toDate}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          {!reportData || reportData.rows.length === 0 ? (
            <p className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              No records found for this report and date range.
            </p>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                  {columns.map((c) => (
                    <th key={c} className="py-2.5 px-4 whitespace-nowrap">
                      {formatColHeader(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {reportData.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30">
                    {columns.map((c) => {
                      const val = row[c];
                      const isNum = typeof val === 'number';
                      return (
                        <td
                          key={c}
                          className={`py-2.5 px-4 whitespace-nowrap ${
                            isNum
                              ? 'font-mono tabular-nums text-slate-900 dark:text-slate-100'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {isNum
                            ? c.toLowerCase().includes('uzs')
                              ? formatMoney(val, 'UZS')
                              : c.toLowerCase().includes('usd')
                                ? formatMoney(val, 'USD')
                                : val.toLocaleString('en-US')
                            : String(val ?? '—')}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
