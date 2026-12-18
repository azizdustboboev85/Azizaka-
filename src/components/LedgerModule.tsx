import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Edit3,
  FileText,
  Paperclip,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  AttachmentMeta,
  ContactRecord,
  CurrencyCode,
  LedgerEntry,
  TeamMember,
  TransactionRecord,
} from '../types/finance.ts';
import { formatDateShort, formatMoney, formatRate, todayIso } from '../utils/format.ts';

interface LedgerModuleProps {
  mode: 'income' | 'expense' | 'transactions';
  incomeRows: LedgerEntry[];
  expenseRows: LedgerEntry[];
  allTransactions: TransactionRecord[];
  clients: ContactRecord[];
  suppliers: ContactRecord[];
  team: TeamMember[];
  latestRate: number;
  canManageIncome: boolean;
  canManageExpenses: boolean;
  initialSearch?: string;
  onRefresh: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const INCOME_CATEGORIES = [
  'Enterprise Contracts',
  'Export Sales',
  'Logistics Services',
  'Hardware Supply',
  'Hospitality Services',
  'Consulting & Advisory',
  'Other Revenue',
];

const EXPENSE_CATEGORIES = [
  'Freight & Customs',
  'Energy & Utilities',
  'Cloud & IT',
  'Raw Materials',
  'Payroll & Operations',
  'Rent & Facilities',
  'Legal & Audit',
  'Operations',
];

export const LedgerModule: React.FC<LedgerModuleProps> = ({
  mode,
  incomeRows,
  expenseRows,
  allTransactions,
  clients,
  suppliers,
  team,
  latestRate,
  canManageIncome,
  canManageExpenses,
  initialSearch = '',
  onRefresh,
  onToast,
}) => {
  const [search, setSearch] = useState(initialSearch);
  const [currencyFilter, setCurrencyFilter] = useState<'all' | 'USD' | 'UZS'>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editingEntry, setEditingEntry] = useState<LedgerEntry | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [attachmentTarget, setAttachmentTarget] = useState<LedgerEntry | null>(null);
  const [attachmentList, setAttachmentList] = useState<AttachmentMeta[]>([]);

  // Form state
  const [date, setDate] = useState(todayIso());
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [exchangeRate, setExchangeRate] = useState(String(latestRate));
  const [category, setCategory] = useState(
    mode === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0],
  );
  const [description, setDescription] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Bank Transfer');
  const [partyId, setPartyId] = useState('');
  const [responsibleEmployeeId, setResponsibleEmployeeId] = useState('');
  const [notes, setNotes] = useState('');

  const isGlobal = mode === 'transactions';
  const isIncome = mode === 'income';
  const canCreate = isIncome ? canManageIncome : mode === 'expense' ? canManageExpenses : false;

  const title = isGlobal
    ? 'Global Financial Ledger'
    : isIncome
      ? 'Income Management'
      : 'Expense Management';

  const subtitle = isGlobal
    ? 'Search and filter every transaction by client, supplier, reference ID, amount, date, or currency.'
    : isIncome
      ? 'Record and audit all incoming company revenues with locked historical exchange rates.'
      : 'Track operating expenses, supplier disbursements, and attached payment receipts.';

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = isIncome ? incomeRows : expenseRows;
    return list.filter((row) => {
      if (currencyFilter !== 'all' && row.currency !== currencyFilter) return false;
      if (fromDate && row.date < fromDate) return false;
      if (toDate && row.date > toDate) return false;
      if (q) {
        const hay = [
          row.referenceCode,
          row.category,
          row.description,
          row.amount,
          row.date,
          row.currency,
          row.clientName ?? '',
          row.supplierName ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [isIncome, incomeRows, expenseRows, search, currencyFilter, fromDate, toDate]);

  const filteredGlobal = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allTransactions.filter((t) => {
      if (currencyFilter !== 'all' && t.currency !== currencyFilter) return false;
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;
      if (fromDate && t.date < fromDate) return false;
      if (toDate && t.date > toDate) return false;
      if (q) {
        const hay = [
          t.referenceCode,
          t.counterpartyName,
          t.category,
          t.description,
          t.amount,
          t.date,
          t.currency,
          t.type,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allTransactions, search, currencyFilter, typeFilter, fromDate, toDate]);

  const openCreate = () => {
    setEditingEntry(null);
    setDate(todayIso());
    setAmount('');
    setCurrency('USD');
    setExchangeRate(String(latestRate));
    setCategory(isIncome ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0]);
    setDescription('');
    setPaymentMethod('Bank Transfer');
    setPartyId('');
    setResponsibleEmployeeId(team[0] ? String(team[0].id) : '');
    setNotes('');
    setShowModal(true);
  };

  const openEdit = (entry: LedgerEntry) => {
    setEditingEntry(entry);
    setDate(entry.date);
    setAmount(entry.amount);
    setCurrency(entry.currency);
    setExchangeRate(entry.exchangeRate);
    setCategory(entry.category);
    setDescription(entry.description);
    setPaymentMethod(entry.paymentMethod);
    setPartyId(String((isIncome ? entry.clientId : entry.supplierId) ?? ''));
    setResponsibleEmployeeId(String(entry.responsibleEmployeeId ?? ''));
    setNotes(entry.notes);
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || Number(amount) <= 0 || !description.trim()) {
      onToast('Enter a valid positive amount and description.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const base = isIncome ? '/api/income' : '/api/expenses';
      const url = editingEntry ? `${base}/${editingEntry.id}` : base;
      const method = editingEntry ? 'PATCH' : 'POST';
      const payload: Record<string, unknown> = {
        date,
        amount: Number(amount),
        currency,
        exchangeRate: Number(exchangeRate),
        category,
        description,
        paymentMethod,
        responsibleEmployeeId: responsibleEmployeeId ? Number(responsibleEmployeeId) : undefined,
        notes,
      };
      if (isIncome) payload.clientId = partyId ? Number(partyId) : null;
      else payload.supplierId = partyId ? Number(partyId) : null;

      const resp = await authFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to save entry.');

      onToast(
        editingEntry
          ? 'Record updated and previous version logged to audit trail.'
          : `${isIncome ? 'Income' : 'Expense'} recorded.`,
      );
      setShowModal(false);
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openAttachments = async (entry: LedgerEntry) => {
    setAttachmentTarget(entry);
    try {
      const resp = await authFetch(`/api/attachments/${mode}/${entry.id}`);
      if (resp.ok) {
        const json = await resp.json();
        setAttachmentList(json.attachments ?? []);
      }
    } catch {
      setAttachmentList([]);
    }
  };

  const handleUploadReceipt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!attachmentTarget || !e.target.files?.[0]) return;
    const file = e.target.files[0];
    if (file.size > 2_000_000) {
      onToast('Receipt file must be under 2 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const resp = await authFetch('/api/attachments', {
          method: 'POST',
          body: JSON.stringify({
            entityType: mode,
            entityId: attachmentTarget.id,
            fileName: file.name,
            mimeType: file.type,
            fileSize: file.size,
            fileDataUrl: reader.result,
          }),
        });
        const json = await resp.json();
        if (!resp.ok) throw new Error(json.error || 'Upload failed.');
        setAttachmentList((prev) => [json.attachment, ...prev]);
        onToast(`Receipt ${file.name} uploaded.`);
        onRefresh();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            {title}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
        </div>
        {canCreate && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Record {isIncome ? 'Income' : 'Expense'}
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3 p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by reference ID, counterparty, category, amount, or date..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={currencyFilter}
            onChange={(e) => setCurrencyFilter(e.target.value as 'all' | 'USD' | 'UZS')}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
          >
            <option value="all">All Currencies</option>
            <option value="USD">USD</option>
            <option value="UZS">UZS</option>
          </select>

          {isGlobal && (
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
            >
              <option value="all">All Types</option>
              <option value="income">Income</option>
              <option value="expense">Expense</option>
              <option value="receivable_payment">Receivable Collection</option>
              <option value="payable_payment">Payable Settlement</option>
              <option value="receivable_created">Receivable Issued</option>
              <option value="payable_created">Payable Issued</option>
            </select>
          )}

          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label="From date"
            className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="To date"
            className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
          />
        </div>
      </div>

      {/* Table */}
      <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          {isGlobal ? (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Type / Category</th>
                  <th className="py-3 px-4">Counterparty</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4 text-right">Locked FX</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {filteredGlobal.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      No matching ledger records found.
                    </td>
                  </tr>
                ) : (
                  filteredGlobal.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {t.referenceCode}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatDateShort(t.date)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {t.category}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                        {t.counterpartyName || '—'}
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                        {t.description}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            t.direction === 'inflow'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : t.direction === 'outflow'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {t.direction === 'inflow' && <ArrowDownLeft className="w-3 h-3" />}
                          {t.direction === 'outflow' && <ArrowUpRight className="w-3 h-3" />}
                          {formatMoney(t.amount, t.currency)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatRate(t.exchangeRate)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">{isIncome ? 'Client' : 'Supplier'}</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {filteredEntries.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      No {isIncome ? 'income' : 'expense'} records match your filter.
                    </td>
                  </tr>
                ) : (
                  filteredEntries.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {row.referenceCode}
                        {row.isEdited && (
                          <span className="ml-1.5 text-[10px] font-sans font-normal text-amber-600 dark:text-amber-400">
                            (Edited)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatDateShort(row.date)}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {isIncome ? row.clientName : row.supplierName}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {row.category}
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                        {row.description}
                      </td>
                      <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                        {row.paymentMethod}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          isIncome
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {formatMoney(row.amount, row.currency)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => openAttachments(row)}
                            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            title="Receipts & Attachments"
                          >
                            <Paperclip className="w-3.5 h-3.5" />
                          </button>
                          {canCreate && (
                            <button
                              onClick={() => openEdit(row)}
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                              title="Edit with audit trail"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Create / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {editingEntry
                  ? `Edit ${isIncome ? 'Income' : 'Expense'} (${editingEntry.referenceCode})`
                  : `Record New ${isIncome ? 'Income' : 'Expense'}`}
              </h2>
              <button
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Amount *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Currency *
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="USD">USD</option>
                    <option value="UZS">UZS</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Category *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    {(isIncome ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Payment Method
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="SWIFT Wire">SWIFT Wire</option>
                    <option value="Corporate Card">Corporate Card</option>
                    <option value="Cash Treasury">Cash Treasury</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Related {isIncome ? 'Client' : 'Supplier'}
                  </label>
                  <select
                    value={partyId}
                    onChange={(e) => setPartyId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Direct / Unassigned</option>
                    {(isIncome ? clients : suppliers).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.companyName || p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Locked FX Rate (USD/UZS)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1000"
                    required
                    value={exchangeRate}
                    onChange={(e) => setExchangeRate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Description *
                </label>
                <input
                  type="text"
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Purpose of transaction"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Responsible Employee
                </label>
                <select
                  value={responsibleEmployeeId}
                  onChange={(e) => setResponsibleEmployeeId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {team.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Saving...' : editingEntry ? 'Save Edit' : 'Record Entry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receipt Attachments Modal */}
      {attachmentTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Receipts — {attachmentTarget.referenceCode}
              </h2>
              <button
                onClick={() => setAttachmentTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              {canCreate && (
                <label className="flex items-center justify-center gap-2 w-full py-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  Upload Receipt or Invoice (max 2 MB)
                  <input type="file" className="hidden" onChange={handleUploadReceipt} />
                </label>
              )}

              {attachmentList.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-4">
                  No documents attached to this entry.
                </p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {attachmentList.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs"
                    >
                      <span className="inline-flex items-center gap-2 truncate">
                        <FileText className="w-3.5 h-3.5 text-slate-400" />
                        {att.fileName}
                      </span>
                      {att.fileDataUrl && (
                        <a
                          href={att.fileDataUrl}
                          download={att.fileName}
                          className="text-blue-700 dark:text-blue-400 font-medium hover:underline"
                        >
                          Download
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
