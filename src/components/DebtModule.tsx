import React, { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  CreditCard,
  Eye,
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
  DebtRecord,
  TeamMember,
} from '../types/finance.ts';
import {
  formatDateShort,
  formatMoney,
  formatRate,
  statusColorClass,
  statusLabel,
  todayIso,
} from '../utils/format.ts';

interface DebtModuleProps {
  mode: 'receivable' | 'payable';
  records: DebtRecord[];
  contacts: ContactRecord[];
  team: TeamMember[];
  latestRate: number;
  canManage: boolean;
  canRecordPayment: boolean;
  onRefresh: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const DebtModule: React.FC<DebtModuleProps> = ({
  mode,
  records,
  contacts,
  team,
  latestRate,
  canManage,
  canRecordPayment,
  onRefresh,
  onToast,
}) => {
  const isReceivable = mode === 'receivable';
  const title = isReceivable ? 'Accounts Receivable' : 'Accounts Payable';
  const subtitle = isReceivable
    ? 'Money owed to our company — track client invoices, partial settlements, and due dates.'
    : 'Money our company owes — track vendor obligations, payment schedules, and clearing history.';
  const counterpartyLabel = isReceivable ? 'Client' : 'Supplier';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [currencyFilter, setCurrencyFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'deadline' | 'remaining' | 'date'>('deadline');
  const [sortAsc, setSortAsc] = useState(true);

  const [showCreate, setShowCreate] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<DebtRecord | null>(null);
  const [detailTarget, setDetailTarget] = useState<DebtRecord | null>(null);
  const [detailAttachments, setDetailAttachments] = useState<AttachmentMeta[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Create form state
  const [contactId, setContactId] = useState<string>('');
  const [description, setDescription] = useState('');
  const [transactionDate, setTransactionDate] = useState(todayIso());
  const [debtAmount, setDebtAmount] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [exchangeRate, setExchangeRate] = useState(String(latestRate));
  const [paymentDeadline, setPaymentDeadline] = useState('');
  const [responsibleEmployeeId, setResponsibleEmployeeId] = useState('');
  const [notes, setNotes] = useState('');

  // Payment form state
  const [payAmount, setPayAmount] = useState('');
  const [payCurrency, setPayCurrency] = useState<CurrencyCode>('USD');
  const [payRate, setPayRate] = useState(String(latestRate));
  const [payDate, setPayDate] = useState(todayIso());
  const [payMethod, setPayMethod] = useState('Bank Transfer');
  const [payNotes, setPayNotes] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = records.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (currencyFilter !== 'all' && r.currency !== currencyFilter) return false;
      if (q) {
        const hay = [
          r.referenceCode,
          r.contactName,
          r.contactPhone,
          r.description,
          r.debtAmount,
          r.paymentDeadline,
          r.status,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'deadline') {
        cmp = a.paymentDeadline.localeCompare(b.paymentDeadline);
      } else if (sortBy === 'remaining') {
        cmp = Number(a.remainingAmount) - Number(b.remainingAmount);
      } else {
        cmp = a.transactionDate.localeCompare(b.transactionDate);
      }
      return sortAsc ? cmp : -cmp;
    });

    return list;
  }, [records, search, statusFilter, currencyFilter, sortBy, sortAsc]);

  const totals = useMemo(() => {
    let totalRemainingUsd = 0;
    let totalOverdueUsd = 0;
    let totalPaidCount = 0;
    let totalOverdueCount = 0;
    for (const r of records) {
      const ratio =
        Number(r.debtAmount) > 0 ? Number(r.remainingAmount) / Number(r.debtAmount) : 0;
      const remUsd = Number(r.amountUsd) * ratio;
      totalRemainingUsd += remUsd;
      if (r.status === 'overdue') {
        totalOverdueUsd += remUsd;
        totalOverdueCount += 1;
      }
      if (r.status === 'paid') totalPaidCount += 1;
    }
    return { totalRemainingUsd, totalOverdueUsd, totalPaidCount, totalOverdueCount };
  }, [records]);

  const openCreateModal = () => {
    setContactId(contacts[0] ? String(contacts[0].id) : '');
    setDescription('');
    setTransactionDate(todayIso());
    setDebtAmount('');
    setCurrency('USD');
    setExchangeRate(String(latestRate));
    const d = new Date();
    d.setDate(d.getDate() + 14);
    setPaymentDeadline(d.toISOString().slice(0, 10));
    setResponsibleEmployeeId(team[0] ? String(team[0].id) : '');
    setNotes('');
    setShowCreate(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactId || !description.trim() || !debtAmount || !paymentDeadline) {
      onToast('Please complete all required debt fields.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const endpoint = isReceivable ? '/api/receivables' : '/api/payables';
      const bodyPayload = isReceivable
        ? {
            clientId: Number(contactId),
            description,
            transactionDate,
            debtAmount: Number(debtAmount),
            currency,
            exchangeRate: Number(exchangeRate),
            paymentDeadline,
            responsibleEmployeeId: responsibleEmployeeId ? Number(responsibleEmployeeId) : undefined,
            notes,
          }
        : {
            supplierId: Number(contactId),
            description,
            transactionDate,
            debtAmount: Number(debtAmount),
            currency,
            exchangeRate: Number(exchangeRate),
            paymentDeadline,
            responsibleEmployeeId: responsibleEmployeeId ? Number(responsibleEmployeeId) : undefined,
            notes,
          };

      const resp = await authFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(bodyPayload),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to save debt record.');

      onToast(`${title} record created (${json.receivable?.referenceCode || json.payable?.referenceCode}).`);
      setShowCreate(false);
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Creation failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openPaymentModal = (rec: DebtRecord) => {
    setPaymentTarget(rec);
    setPayAmount(rec.remainingAmount);
    setPayCurrency(rec.currency);
    setPayRate(String(latestRate));
    setPayDate(todayIso());
    setPayMethod('Bank Transfer');
    setPayNotes('');
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTarget) return;
    const amt = Number(payAmount);
    if (!amt || amt <= 0) {
      onToast('Enter a valid positive payment amount.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const endpoint = isReceivable
        ? `/api/receivables/${paymentTarget.id}/payments`
        : `/api/payables/${paymentTarget.id}/payments`;
      const resp = await authFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          amount: amt,
          currency: payCurrency,
          exchangeRate: Number(payRate),
          paymentDate: payDate,
          paymentMethod: payMethod,
          notes: payNotes,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Payment failed.');

      onToast(`Payment ${json.payment?.referenceCode} recorded successfully.`);
      setPaymentTarget(null);
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Payment error.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openDetails = async (rec: DebtRecord) => {
    setDetailTarget(rec);
    try {
      const resp = await authFetch(`/api/attachments/${mode}/${rec.id}`);
      if (resp.ok) {
        const json = await resp.json();
        setDetailAttachments(json.attachments ?? []);
      }
    } catch {
      setDetailAttachments([]);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!detailTarget || !e.target.files?.[0]) return;
    const file = e.target.files[0];
    if (file.size > 2_000_000) {
      onToast('File must be under 2 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const resp = await authFetch('/api/attachments', {
          method: 'POST',
          body: JSON.stringify({
            entityType: mode,
            entityId: detailTarget.id,
            fileName: file.name,
            mimeType: file.type,
            fileSize: file.size,
            fileDataUrl: reader.result,
          }),
        });
        const json = await resp.json();
        if (!resp.ok) throw new Error(json.error || 'Upload failed.');
        setDetailAttachments((prev) => [json.attachment, ...prev]);
        onToast(`Attached ${file.name}.`);
        onRefresh();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleSort = (field: 'deadline' | 'remaining' | 'date') => {
    if (sortBy === field) setSortAsc(!sortAsc);
    else {
      setSortBy(field);
      setSortAsc(true);
    }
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
        {canManage && (
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Register {isReceivable ? 'Receivable' : 'Payable'}
          </button>
        )}
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Total Remaining {isReceivable ? 'Receivables' : 'Payables'}
          </p>
          <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {formatMoney(totals.totalRemainingUsd, 'USD')}
          </p>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Overdue Exposure</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-red-600 dark:text-red-400 mt-1">
            {formatMoney(totals.totalOverdueUsd, 'USD')}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {totals.totalOverdueCount} overdue record(s)
          </p>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Completed Settlements</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {totals.totalPaidCount} / {records.length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Fully cleared accounts
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${counterpartyLabel.toLowerCase()}, phone, reference ID, or amount...`}
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto">
            {[
              { id: 'all', label: 'All' },
              { id: 'unpaid', label: 'Unpaid' },
              { id: 'partially_paid', label: 'Partial' },
              { id: 'overdue', label: 'Overdue' },
              { id: 'paid', label: 'Paid' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            value={currencyFilter}
            onChange={(e) => setCurrencyFilter(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
          >
            <option value="all">All Currencies</option>
            <option value="USD">USD Only</option>
            <option value="UZS">UZS Only</option>
          </select>
        </div>
      </div>

      {/* Data Table */}
      <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                <th className="py-3 px-4">Ref / {counterpartyLabel}</th>
                <th className="py-3 px-4">Description</th>
                <th className="py-3 px-4">
                  <button
                    onClick={() => toggleSort('date')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Issued <ArrowDownUp className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-4">
                  <button
                    onClick={() => toggleSort('deadline')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Deadline <ArrowDownUp className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-4 text-right">Total Debt</th>
                <th className="py-3 px-4 text-right">Paid</th>
                <th className="py-3 px-4 text-right">
                  <button
                    onClick={() => toggleSort('remaining')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Remaining <ArrowDownUp className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-500 dark:text-slate-400">
                    No matching debt records found. Adjust filters or register a new account.
                  </td>
                </tr>
              ) : (
                filtered.map((rec) => (
                  <tr
                    key={rec.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                        {rec.referenceCode}
                      </div>
                      <div className="text-slate-700 dark:text-slate-300 font-medium">
                        {rec.contactName}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                        {rec.contactPhone}
                      </div>
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <p className="text-slate-800 dark:text-slate-200 truncate">{rec.description}</p>
                      <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                        Locked FX: {formatRate(rec.exchangeRate)} · {rec.payments.length} payment(s)
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatDateShort(rec.transactionDate)}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatDateShort(rec.paymentDeadline)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatMoney(rec.debtAmount, rec.currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      {formatMoney(rec.paidAmount, rec.currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {formatMoney(rec.remainingAmount, rec.currency)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={statusColorClass(rec.status)}>{statusLabel(rec.status)}</span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {canRecordPayment && rec.status !== 'paid' && (
                          <button
                            onClick={() => openPaymentModal(rec)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors cursor-pointer"
                          >
                            <CreditCard className="w-3 h-3" />
                            Pay
                          </button>
                        )}
                        <button
                          onClick={() => openDetails(rec)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          History
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Receivable/Payable Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Register {isReceivable ? 'Account Receivable' : 'Account Payable'}
              </h2>
              <button
                onClick={() => setShowCreate(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {counterpartyLabel} *
                  </label>
                  <select
                    value={contactId}
                    onChange={(e) => setContactId(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Select {counterpartyLabel}...</option>
                    {contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.companyName || c.name} ({c.phone})
                      </option>
                    ))}
                  </select>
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
                        {u.fullName} ({u.roleSlug})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Description / Contract Reference *
                </label>
                <input
                  type="text"
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Q1 Equipment Supply Invoice #1042"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Debt Amount *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={debtAmount}
                    onChange={(e) => setDebtAmount(e.target.value)}
                    placeholder="0.00"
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
                    <option value="USD">USD ($)</option>
                    <option value="UZS">UZS (Som)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Locked FX (USD/UZS)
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Transaction Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={transactionDate}
                    onChange={(e) => setTransactionDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Payment Deadline *
                  </label>
                  <input
                    type="date"
                    required
                    value={paymentDeadline}
                    onChange={(e) => setPaymentDeadline(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contract terms or settlement instructions..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Saving...' : 'Save Debt Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Partial / Full Payment Modal */}
      {paymentTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Record Payment ({paymentTarget.referenceCode})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {paymentTarget.contactName} · Remaining:{' '}
                  <span className="font-mono tabular-nums font-semibold">
                    {formatMoney(paymentTarget.remainingAmount, paymentTarget.currency)}
                  </span>
                </p>
              </div>
              <button
                onClick={() => setPaymentTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleRecordPayment} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Payment Amount *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Payment Currency
                  </label>
                  <select
                    value={payCurrency}
                    onChange={(e) => setPayCurrency(e.target.value as CurrencyCode)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="USD">USD</option>
                    <option value="UZS">UZS</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Payment Date
                  </label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    FX Rate (USD/UZS)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1000"
                    required
                    value={payRate}
                    onChange={(e) => setPayRate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Payment Method
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="SWIFT Wire">SWIFT Wire</option>
                  <option value="Cash Treasury">Cash Treasury</option>
                  <option value="Corporate Card">Corporate Card</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Settlement Notes
                </label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="Receipt # or wire reference"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setPaymentTarget(null)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Processing...' : 'Confirm Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail History & Attachments Modal */}
      {detailTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  {detailTarget.referenceCode} — {detailTarget.contactName}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {detailTarget.description} · Deadline {formatDateShort(detailTarget.paymentDeadline)}
                </p>
              </div>
              <button
                onClick={() => setDetailTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-3 gap-3 p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
                <div>
                  <span className="text-slate-500">Original Debt</span>
                  <p className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatMoney(detailTarget.debtAmount, detailTarget.currency)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Paid to Date</span>
                  <p className="text-sm font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {formatMoney(detailTarget.paidAmount, detailTarget.currency)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Remaining</span>
                  <p className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatMoney(detailTarget.remainingAmount, detailTarget.currency)}
                  </p>
                </div>
              </div>

              {detailTarget.notes && (
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">Notes: </span>
                  {detailTarget.notes}
                </div>
              )}

              <div>
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2.5">
                  Payment History ({detailTarget.payments.length})
                </h3>
                {detailTarget.payments.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-center">
                    No payments recorded yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                    {detailTarget.payments.map((pmt) => (
                      <div
                        key={pmt.id}
                        className="flex items-center justify-between px-4 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-mono font-medium text-slate-900 dark:text-white">
                            {pmt.referenceCode} · {pmt.paymentMethod}
                          </p>
                          <p className="text-slate-500 dark:text-slate-400">
                            {formatDateShort(pmt.paymentDate)}
                            {pmt.notes ? ` · ${pmt.notes}` : ''}
                          </p>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                            {formatMoney(pmt.amount, pmt.currency)}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            FX {formatRate(pmt.exchangeRate)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5" />
                    Supporting Documents ({detailAttachments.length})
                  </h3>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Attach File
                    <input type="file" className="hidden" onChange={handleFileUpload} />
                  </label>
                </div>

                {detailAttachments.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-center">
                    No contracts or receipts attached.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {detailAttachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs"
                      >
                        <span className="inline-flex items-center gap-2 truncate text-slate-800 dark:text-slate-200">
                          <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          {att.fileName}
                        </span>
                        {att.fileDataUrl && (
                          <a
                            href={att.fileDataUrl}
                            download={att.fileName}
                            className="text-blue-700 dark:text-blue-400 font-medium hover:underline shrink-0 ml-3"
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
        </div>
      )}
    </div>
  );
};
