import type { CurrencyCode, DebtStatus } from '../types/finance.ts';

export function formatMoney(
  value: number | string,
  currency: CurrencyCode = 'USD',
  compact = false,
): string {
  const num = typeof value === 'string' ? Number(value) : value;
  const safe = Number.isFinite(num) ? num : 0;

  if (currency === 'USD') {
    if (compact && Math.abs(safe) >= 1_000_000) {
      return `$${(safe / 1_000_000).toFixed(2)}M`;
    }
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  }

  if (compact && Math.abs(safe) >= 1_000_000_000) {
    return `${(safe / 1_000_000_000).toFixed(2)}B UZS`;
  }
  if (compact && Math.abs(safe) >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(1)}M UZS`;
  }
  return `${new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(safe))} UZS`;
}

export function formatRate(rate: number | string): string {
  const num = typeof rate === 'string' ? Number(rate) : rate;
  if (!Number.isFinite(num)) return '12,850.00';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatDateShort(iso: string): string {
  if (!iso) return '—';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  const mIdx = Number(parts[1]) - 1;
  return `${months[mIdx] ?? parts[1]} ${Number(parts[2])}, ${parts[0]}`;
}

export function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[Number(m) - 1] ?? m} '${(y ?? '').slice(2)}`;
}

export function statusLabel(status: DebtStatus | string): string {
  switch (status) {
    case 'paid':
      return 'Paid';
    case 'partially_paid':
      return 'Partially Paid';
    case 'unpaid':
      return 'Unpaid';
    case 'overdue':
      return 'Overdue';
    default:
      return status;
  }
}

export function statusColorClass(status: DebtStatus | string): string {
  switch (status) {
    case 'paid':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'partially_paid':
      return 'text-amber-700 dark:text-amber-400';
    case 'unpaid':
      return 'text-slate-700 dark:text-slate-300';
    case 'overdue':
      return 'text-red-700 dark:text-red-400 font-semibold';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
