import React, { useMemo, useState } from 'react';
import {
  Building2,
  Edit3,
  FileText,
  Mail,
  MapPin,
  Paperclip,
  Phone,
  Plus,
  Search,
  Upload,
  User,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  AttachmentMeta,
  ContactRecord,
  DebtRecord,
  TeamMember,
  TransactionRecord,
} from '../types/finance.ts';
import { formatDateShort, formatMoney, statusColorClass, statusLabel } from '../utils/format.ts';

interface ContactsModuleProps {
  mode: 'client' | 'supplier';
  contacts: ContactRecord[];
  team: TeamMember[];
  canManage: boolean;
  onRefresh: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const ContactsModule: React.FC<ContactsModuleProps> = ({
  mode,
  contacts,
  team,
  canManage,
  onRefresh,
  onToast,
}) => {
  const isClient = mode === 'client';
  const title = isClient ? 'Clients Directory' : 'Suppliers Directory';
  const subtitle = isClient
    ? 'Manage corporate clients, assigned account managers, credit exposure, and receivable history.'
    : 'Manage vendor profiles, payment obligations, contracts, and supplier settlement logs.';

  const [search, setSearch] = useState('');
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'open'>('all');
  const [sortBy, setSortBy] = useState<'name' | 'remaining'>('remaining');

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<ContactRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [profileData, setProfileData] = useState<{
    contact: ContactRecord;
    debts: DebtRecord[];
    transactions: TransactionRecord[];
    attachments: AttachmentMeta[];
  } | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [assignedEmployeeId, setAssignedEmployeeId] = useState('');
  const [notes, setNotes] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = contacts.filter((c) => {
      if (balanceFilter === 'open' && c.remainingBalanceUsd <= 0) return false;
      if (q) {
        const hay = [c.name, c.companyName, c.phone, c.contactPerson, c.email, c.address]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    list.sort((a, b) =>
      sortBy === 'remaining'
        ? b.remainingBalanceUsd - a.remainingBalanceUsd
        : (a.companyName || a.name).localeCompare(b.companyName || b.name),
    );
    return list;
  }, [contacts, search, balanceFilter, sortBy]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setCompanyName('');
    setPhone('');
    setEmail('');
    setAddress('');
    setContactPerson('');
    setAssignedEmployeeId(team[0] ? String(team[0].id) : '');
    setNotes('');
    setShowModal(true);
  };

  const openEdit = (c: ContactRecord) => {
    setEditing(c);
    setName(c.name);
    setCompanyName(c.companyName);
    setPhone(c.phone);
    setEmail(c.email);
    setAddress(c.address);
    setContactPerson(c.contactPerson);
    setAssignedEmployeeId(c.assignedEmployeeId ? String(c.assignedEmployeeId) : '');
    setNotes(c.notes);
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) {
      onToast('Name and phone number are required.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const base = isClient ? '/api/clients' : '/api/suppliers';
      const url = editing ? `${base}/${editing.id}` : base;
      const method = editing ? 'PATCH' : 'POST';
      const resp = await authFetch(url, {
        method,
        body: JSON.stringify({
          name,
          companyName,
          phone,
          email,
          address,
          contactPerson,
          assignedEmployeeId: assignedEmployeeId ? Number(assignedEmployeeId) : undefined,
          notes,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Operation failed.');
      onToast(editing ? 'Profile updated.' : `${isClient ? 'Client' : 'Supplier'} created.`);
      setShowModal(false);
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openProfile = async (c: ContactRecord) => {
    try {
      const url = isClient ? `/api/clients/${c.id}` : `/api/suppliers/${c.id}`;
      const resp = await authFetch(url);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to load profile.');
      setProfileData({
        contact: c,
        debts: (isClient ? json.receivables : json.payables) ?? [],
        transactions: json.transactions ?? [],
        attachments: json.attachments ?? [],
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load profile.', 'error');
    }
  };

  const handleProfileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!profileData || !e.target.files?.[0]) return;
    const file = e.target.files[0];
    if (file.size > 2_000_000) {
      onToast('Document must be under 2 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const resp = await authFetch('/api/attachments', {
          method: 'POST',
          body: JSON.stringify({
            entityType: mode,
            entityId: profileData.contact.id,
            fileName: file.name,
            mimeType: file.type,
            fileSize: file.size,
            fileDataUrl: reader.result,
          }),
        });
        const json = await resp.json();
        if (!resp.ok) throw new Error(json.error || 'Upload failed.');
        setProfileData((prev) =>
          prev ? { ...prev, attachments: [json.attachment, ...prev.attachments] } : prev,
        );
        onToast(`Attached ${file.name}.`);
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
        {canManage && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add {isClient ? 'Client' : 'Supplier'}
          </button>
        )}
      </div>

      {/* Search & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, company, contact person, phone, or address..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setBalanceFilter(balanceFilter === 'all' ? 'open' : 'all')}
            className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              balanceFilter === 'open'
                ? 'bg-[#0A192F] text-white border-[#0A192F] dark:bg-blue-600 dark:border-blue-600'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            {balanceFilter === 'open' ? 'Open Balances Only' : 'All Accounts'}
          </button>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'name' | 'remaining')}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
          >
            <option value="remaining">Sort by Balance</option>
            <option value="name">Sort by Name</option>
          </select>
        </div>
      </div>

      {/* Directory Grid */}
      {filtered.length === 0 ? (
        <div className="p-12 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No {isClient ? 'clients' : 'suppliers'} match your current filter.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((c) => (
            <div
              key={c.id}
              className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {c.companyName || c.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {c.contactPerson || c.name}
                    </p>
                  </div>
                  {canManage && (
                    <button
                      onClick={() => openEdit(c)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                      title="Edit profile"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="mt-3 space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                  <p className="flex items-center gap-2 font-mono tabular-nums">
                    <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    {c.phone}
                  </p>
                  {c.email && (
                    <p className="flex items-center gap-2 truncate">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {c.email}
                    </p>
                  )}
                  {c.address && (
                    <p className="flex items-center gap-2 truncate">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {c.address}
                    </p>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="text-[11px] text-slate-400">Total Debt</span>
                    <p className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      {formatMoney(c.totalDebtUsd, 'USD', true)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-400">Paid</span>
                    <p className="font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                      {formatMoney(c.totalPaidUsd, 'USD', true)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-400">Remaining</span>
                    <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                      {formatMoney(c.remainingBalanceUsd, 'USD', true)}
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => openProfile(c)}
                  className="w-full py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Open Financial Profile
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {editing ? `Edit ${isClient ? 'Client' : 'Supplier'}` : `New ${isClient ? 'Client' : 'Supplier'}`}
              </h2>
              <button
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Full Name / Short Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Atlas Trading"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Company Legal Name
                  </label>
                  <input
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="e.g. Atlas Trading Group LLC"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Phone Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+998 90 123 45 67"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="accounts@company.uz"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Contact Person
                  </label>
                  <input
                    type="text"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    placeholder="CFO / Account Lead"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Assigned Account Manager
                  </label>
                  <select
                    value={assignedEmployeeId}
                    onChange={(e) => setAssignedEmployeeId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    {team.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Business Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street, City, Country"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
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
                  {submitting ? 'Saving...' : editing ? 'Save Changes' : 'Create Profile'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Full Profile Modal */}
      {profileData && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-4 bg-[#0A1628] text-white">
              <div className="flex items-center gap-3">
                <Building2 className="w-5 h-5 text-blue-300" />
                <div>
                  <h2 className="text-base font-semibold">
                    {profileData.contact.companyName || profileData.contact.name}
                  </h2>
                  <p className="text-xs text-slate-300">
                    {profileData.contact.contactPerson || profileData.contact.name} ·{' '}
                    {profileData.contact.phone}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setProfileData(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <span className="text-xs text-slate-500">Total Debt Volume</span>
                  <p className="text-lg font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatMoney(profileData.contact.totalDebtUsd, 'USD')}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <span className="text-xs text-slate-500">Total Payments</span>
                  <p className="text-lg font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {formatMoney(profileData.contact.totalPaidUsd, 'USD')}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <span className="text-xs text-slate-500">Remaining Balance</span>
                  <p className="text-lg font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatMoney(profileData.contact.remainingBalanceUsd, 'USD')}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-slate-600 dark:text-slate-300">
                <p className="flex items-center gap-2">
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  Contact: {profileData.contact.contactPerson || '—'}
                </p>
                <p className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-slate-400" />
                  Email: {profileData.contact.email || '—'}
                </p>
                <p className="flex items-center gap-2 sm:col-span-2">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  Address: {profileData.contact.address || '—'}
                </p>
                {profileData.contact.notes && (
                  <p className="sm:col-span-2 text-slate-500 dark:text-slate-400">
                    Notes: {profileData.contact.notes}
                  </p>
                )}
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white mb-2">
                  {isClient ? 'Receivables' : 'Payables'} ({profileData.debts.length})
                </h3>
                <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                      <tr>
                        <th className="py-2 px-3">Ref</th>
                        <th className="py-2 px-3">Description</th>
                        <th className="py-2 px-3">Deadline</th>
                        <th className="py-2 px-3 text-right">Remaining</th>
                        <th className="py-2 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {profileData.debts.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-4 text-center text-slate-400">
                            No debt records.
                          </td>
                        </tr>
                      ) : (
                        profileData.debts.map((d) => (
                          <tr key={d.id}>
                            <td className="py-2 px-3 font-mono">{d.referenceCode}</td>
                            <td className="py-2 px-3">{d.description}</td>
                            <td className="py-2 px-3 font-mono">{formatDateShort(d.paymentDeadline)}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">
                              {formatMoney(d.remainingAmount, d.currency)}
                            </td>
                            <td className={`py-2 px-3 ${statusColorClass(d.status)}`}>
                              {statusLabel(d.status)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white mb-2">
                  Transaction History ({profileData.transactions.length})
                </h3>
                <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                      <tr>
                        <th className="py-2 px-3">Ref</th>
                        <th className="py-2 px-3">Date</th>
                        <th className="py-2 px-3">Category</th>
                        <th className="py-2 px-3 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {profileData.transactions.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-4 text-center text-slate-400">
                            No transactions logged yet.
                          </td>
                        </tr>
                      ) : (
                        profileData.transactions.map((t) => (
                          <tr key={t.id}>
                            <td className="py-2 px-3 font-mono">{t.referenceCode}</td>
                            <td className="py-2 px-3 font-mono">{formatDateShort(t.date)}</td>
                            <td className="py-2 px-3">{t.category}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">
                              {formatMoney(t.amount, t.currency)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5" />
                    Documents ({profileData.attachments.length})
                  </h3>
                  {canManage && (
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                      <Upload className="w-3.5 h-3.5" />
                      Upload Contract
                      <input type="file" className="hidden" onChange={handleProfileUpload} />
                    </label>
                  )}
                </div>
                {profileData.attachments.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                    No attached contracts or KYC documents.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {profileData.attachments.map((att) => (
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
        </div>
      )}
    </div>
  );
};
