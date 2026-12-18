import { desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  clients,
  companySettings,
  exchangeRates,
  expenses,
  income,
  notifications,
  payables,
  payments,
  receivables,
  roles,
  suppliers,
  transactions,
  users,
} from '../db/schema.ts';
import type { AuthenticatedDbUser } from '../middleware/auth.ts';

export type CurrencyCode = 'USD' | 'UZS';
export type DebtStatus = 'paid' | 'partially_paid' | 'unpaid' | 'overdue';

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function round4(val: number): number {
  return Math.round((val + Number.EPSILON) * 10000) / 10000;
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysIsoDate(baseIso: string, deltaDays: number): string {
  const d = new Date(`${baseIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function diffIsoDays(targetIso: string, baseIso: string): number {
  const t = new Date(`${targetIso}T00:00:00Z`).getTime();
  const b = new Date(`${baseIso}T00:00:00Z`).getTime();
  return Math.round((t - b) / 86400000);
}

export function computeCurrencyAmounts(
  amount: number,
  currency: CurrencyCode,
  exchangeRate: number,
): { amountUsd: string; amountUzs: string } {
  const safeRate = exchangeRate > 0 ? exchangeRate : 12850;
  if (currency === 'USD') {
    const usd = round2(amount);
    const uzs = round2(usd * safeRate);
    return { amountUsd: usd.toFixed(2), amountUzs: uzs.toFixed(2) };
  }
  const uzs = round2(amount);
  const usd = round2(uzs / safeRate);
  return { amountUsd: usd.toFixed(2), amountUzs: uzs.toFixed(2) };
}

export function computeDebtStatus(
  debtAmount: number,
  paidAmount: number,
  paymentDeadline: string,
  todayStr = todayIsoDate(),
): { remainingAmount: number; status: DebtStatus } {
  const remaining = round2(Math.max(0, debtAmount - paidAmount));
  if (remaining <= 0.005) {
    return { remainingAmount: 0, status: 'paid' };
  }
  if (paymentDeadline < todayStr) {
    return { remainingAmount: remaining, status: 'overdue' };
  }
  if (paidAmount > 0.005) {
    return { remainingAmount: remaining, status: 'partially_paid' };
  }
  return { remainingAmount: remaining, status: 'unpaid' };
}

export function makeRefCode(prefix: string): string {
  const datePart = todayIsoDate().replace(/-/g, '').slice(2);
  const randPart = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${datePart}-${randPart}`;
}

export async function getLatestExchangeRate(): Promise<{
  rate: number;
  effectiveDate: string;
  source: string;
}> {
  try {
    const rows = await db
      .select()
      .from(exchangeRates)
      .orderBy(desc(exchangeRates.effectiveDate), desc(exchangeRates.id))
      .limit(1);
    if (rows[0]) {
      return {
        rate: Number(rows[0].rate),
        effectiveDate: rows[0].effectiveDate,
        source: rows[0].source,
      };
    }
    const settingsRows = await db.select().from(companySettings).limit(1);
    const fallbackRate = settingsRows[0] ? Number(settingsRows[0].manualUsdUzsRate) : 12850;
    return { rate: fallbackRate, effectiveDate: todayIsoDate(), source: 'settings' };
  } catch (error) {
    console.error('Failed to read latest exchange rate:', error);
    return { rate: 12850, effectiveDate: todayIsoDate(), source: 'fallback' };
  }
}

export async function fetchLiveUsdUzsRate(): Promise<{
  rate: number;
  source: string;
  fetchedLive: boolean;
}> {
  // Try Central Bank of Uzbekistan (CBU) public JSON API first, then open.er-api.com
  const tryUrl = async (url: string, parser: (data: unknown) => number | null): Promise<number | null> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) return null;
      const json: unknown = await resp.json();
      const parsed = parser(json);
      if (parsed && Number.isFinite(parsed) && parsed > 5000 && parsed < 50000) {
        return round4(parsed);
      }
      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  };

  const cbuRate = await tryUrl('https://cbu.uz/ru/arkhiv-kursov-valyut/json/USD/', (data) => {
    if (Array.isArray(data) && data[0] && typeof data[0] === 'object' && 'Rate' in data[0]) {
      return Number((data[0] as { Rate: string }).Rate);
    }
    return null;
  });

  if (cbuRate) {
    return { rate: cbuRate, source: 'Central Bank of Uzbekistan (CBU)', fetchedLive: true };
  }

  const erRate = await tryUrl('https://open.er-api.com/v6/latest/USD', (data) => {
    if (
      data &&
      typeof data === 'object' &&
      'rates' in data &&
      data.rates &&
      typeof data.rates === 'object' &&
      'UZS' in data.rates
    ) {
      return Number((data.rates as { UZS: number }).UZS);
    }
    return null;
  });

  if (erRate) {
    return { rate: erRate, source: 'ExchangeRate Open API', fetchedLive: true };
  }

  const latest = await getLatestExchangeRate();
  return { rate: latest.rate, source: `Cached (${latest.source})`, fetchedLive: false };
}

export async function writeAuditLog(params: {
  user?: AuthenticatedDbUser | null;
  action: string;
  entityType: string;
  entityId?: number | null;
  summary: string;
  previousData?: unknown;
  newData?: unknown;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      userId: params.user?.id ?? null,
      userEmail: params.user?.email ?? 'system@fincore.enterprise',
      userName: params.user?.fullName ?? 'FINCORE Engine',
      userRole: params.user?.roleSlug ?? 'system',
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId ?? null,
      summary: params.summary,
      previousData: params.previousData ?? null,
      newData: params.newData ?? null,
    });
  } catch (error) {
    console.error('Audit log insert failed:', error);
  }
}

export async function sendTelegramMessage(chatId: string, text: string): Promise<boolean> {
  const token = process.env['TELEGRAM_BOT_TOKEN'];
  if (!token || !chatId) return false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
      }),
      signal: controller.signal,
    });
    return resp.ok;
  } catch (error) {
    console.error('Telegram notification error:', error);
    return false;
  }
}

export async function syncDeadlineNotifications(): Promise<{ createdCount: number }> {
  const today = todayIsoDate();
  const settingsList = await db.select().from(companySettings).limit(1);
  const settings = settingsList[0];

  const enable3 = settings?.notify3DaysBefore ?? true;
  const enable2 = settings?.notify2DaysBefore ?? true;
  const enable1 = settings?.notify1DayBefore ?? true;
  const enableDue = settings?.notifyOnDeadline ?? true;
  const enableOverdue = settings?.notifyOverdue ?? true;

  const activeReceivables = await db.select().from(receivables);
  const activePayables = await db.select().from(payables);

  let createdCount = 0;

  const processDebt = async (
    debtType: 'receivable' | 'payable',
    row: {
      id: number;
      referenceCode: string;
      contactName: string;
      remainingAmount: string;
      debtAmount: string;
      paidAmount: string;
      currency: string;
      paymentDeadline: string;
      status: string;
      responsibleEmployeeId: number | null;
    },
  ) => {
    const remaining = Number(row.remainingAmount);
    if (remaining <= 0.005 || row.status === 'paid') return;

    // Keep DB status synced when deadline passes
    const { status: computedStatus } = computeDebtStatus(
      Number(row.debtAmount),
      Number(row.paidAmount),
      row.paymentDeadline,
      today,
    );
    if (computedStatus !== row.status) {
      if (debtType === 'receivable') {
        await db
          .update(receivables)
          .set({ status: computedStatus, updatedAt: new Date() })
          .where(eq(receivables.id, row.id));
      } else {
        await db
          .update(payables)
          .set({ status: computedStatus, updatedAt: new Date() })
          .where(eq(payables.id, row.id));
      }
    }

    const diff = diffIsoDays(row.paymentDeadline, today);
    let triggerStage: string | null = null;
    let severity: 'info' | 'warning' | 'critical' = 'warning';
    let label = '';

    if (diff === 3 && enable3) {
      triggerStage = '3_days';
      severity = 'info';
      label = 'Due in 3 days';
    } else if (diff === 2 && enable2) {
      triggerStage = '2_days';
      severity = 'info';
      label = 'Due in 2 days';
    } else if (diff === 1 && enable1) {
      triggerStage = '1_day';
      severity = 'warning';
      label = 'Due tomorrow';
    } else if (diff === 0 && enableDue) {
      triggerStage = 'due_today';
      severity = 'warning';
      label = 'Due today';
    } else if (diff < 0 && enableOverdue) {
      triggerStage = 'overdue';
      severity = 'critical';
      label = `Overdue by ${Math.abs(diff)} day${Math.abs(diff) === 1 ? '' : 's'}`;
    }

    if (!triggerStage) return;

    const dedupeKey =
      triggerStage === 'overdue'
        ? `${debtType}:${row.id}:overdue:${today}`
        : `${debtType}:${row.id}:${triggerStage}:${row.paymentDeadline}`;

    const directionLabel = debtType === 'receivable' ? 'Receivable Collection' : 'Payable Settlement';
    const formattedAmount =
      row.currency === 'USD'
        ? `$${remaining.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
        : `${remaining.toLocaleString('en-US', { minimumFractionDigits: 0 })} UZS`;

    const title = `${directionLabel}: ${label} (${row.referenceCode})`;
    const message = `${row.contactName} — Remaining balance of ${formattedAmount} (Deadline: ${row.paymentDeadline}).`;

    const inserted = await db
      .insert(notifications)
      .values({
        dedupeKey,
        debtType,
        receivableId: debtType === 'receivable' ? row.id : null,
        payableId: debtType === 'payable' ? row.id : null,
        recipientUserId: row.responsibleEmployeeId,
        title,
        message,
        severity,
        triggerStage,
        dueDate: row.paymentDeadline,
        isRead: false,
      })
      .onConflictDoNothing({ target: notifications.dedupeKey })
      .returning();

    if (inserted[0]) {
      createdCount += 1;
      const chatId = settings?.telegramChatId || process.env['TELEGRAM_CHAT_ID'] || '';
      if (settings?.telegramEnabled && chatId && process.env['TELEGRAM_BOT_TOKEN']) {
        const sent = await sendTelegramMessage(
          chatId,
          `<b>FINCORE Alert</b>\n${title}\n${message}`,
        );
        if (sent) {
          await db
            .update(notifications)
            .set({ telegramSent: true, telegramSentAt: new Date() })
            .where(eq(notifications.id, inserted[0].id));
        }
      }
    }
  };

  for (const r of activeReceivables) {
    await processDebt('receivable', r);
  }
  for (const p of activePayables) {
    await processDebt('payable', p);
  }

  return { createdCount };
}

let seedChecked = false;

export async function seedDatabaseIfEmpty(ownerUser: AuthenticatedDbUser): Promise<void> {
  if (seedChecked) return;
  try {
    const clientCountRes = await db.select({ count: sql<number>`count(*)::int` }).from(clients);
    if ((clientCountRes[0]?.count ?? 0) > 0) {
      seedChecked = true;
      return;
    }

    const today = todayIsoDate();

    // 1. Company Settings
    const existingSettings = await db.select().from(companySettings).limit(1);
    if (!existingSettings[0]) {
      await db.insert(companySettings).values({
        companyName: 'FINCORE Holdings LLC',
        legalName: 'FINCORE Enterprise Financial Group LLC',
        taxId: '309481205',
        phone: '+998 71 200 45 00',
        email: 'treasury@fincore.uz',
        address: '14 Amir Temur Avenue, Tashkent 100000, Uzbekistan',
        website: 'https://fincore.enterprise',
        defaultCurrency: 'USD',
        autoSyncExchangeRate: true,
        manualUsdUzsRate: '12850.0000',
        notify3DaysBefore: true,
        notify2DaysBefore: true,
        notify1DayBefore: true,
        notifyOnDeadline: true,
        notifyOverdue: true,
        telegramEnabled: false,
        themePreference: 'light',
        updatedById: ownerUser.id,
      });
    }

    // 2. Seed Enterprise Team Accounts (role records already ensured by auth middleware)
    const allRoles = await db.select().from(roles);
    const roleMap = new Map(allRoles.map((r) => [r.slug, r.id]));

    const teamSeed = [
      {
        uid: 'seed_director_01',
        email: 'director@fincore.uz',
        fullName: 'Timur Alimov',
        phone: '+998 90 120 44 10',
        department: 'Executive Board',
        roleSlug: 'director',
      },
      {
        uid: 'seed_accountant_02',
        email: 'accountant@fincore.uz',
        fullName: 'Madina Karimova',
        phone: '+998 90 345 88 21',
        department: 'Treasury & Accounting',
        roleSlug: 'accountant',
      },
      {
        uid: 'seed_manager_03',
        email: 'manager@fincore.uz',
        fullName: 'Jasur Rakhimov',
        phone: '+998 93 512 19 04',
        department: 'Commercial Operations',
        roleSlug: 'manager',
      },
      {
        uid: 'seed_employee_04',
        email: 'analyst@fincore.uz',
        fullName: 'Dilnoza Umarova',
        phone: '+998 97 701 33 89',
        department: 'Client Relations',
        roleSlug: 'employee',
      },
    ];

    const teamUsers: Array<{ id: number; fullName: string; roleSlug: string }> = [
      { id: ownerUser.id, fullName: ownerUser.fullName, roleSlug: ownerUser.roleSlug },
    ];

    for (const member of teamSeed) {
      const inserted = await db
        .insert(users)
        .values({
          uid: member.uid,
          email: member.email,
          fullName: member.fullName,
          phone: member.phone,
          department: member.department,
          roleId: roleMap.get(member.roleSlug) ?? null,
          roleSlug: member.roleSlug,
          isActive: true,
        })
        .onConflictDoNothing({ target: users.email })
        .returning();
      if (inserted[0]) {
        teamUsers.push({
          id: inserted[0].id,
          fullName: inserted[0].fullName,
          roleSlug: inserted[0].roleSlug,
        });
      }
    }

    const managerId = teamUsers.find((u) => u.roleSlug === 'manager')?.id ?? ownerUser.id;
    const accountantId = teamUsers.find((u) => u.roleSlug === 'accountant')?.id ?? ownerUser.id;
    const analystId = teamUsers.find((u) => u.roleSlug === 'employee')?.id ?? ownerUser.id;

    // 3. Historical Exchange Rates (USD -> UZS)
    const rateHistory = [
      { effectiveDate: addDaysIsoDate(today, -150), rate: '12580.0000', source: 'CBU Official', notes: '5-month historical rate' },
      { effectiveDate: addDaysIsoDate(today, -120), rate: '12640.0000', source: 'CBU Official', notes: '4-month historical rate' },
      { effectiveDate: addDaysIsoDate(today, -90), rate: '12710.0000', source: 'CBU Official', notes: 'Quarterly closing rate' },
      { effectiveDate: addDaysIsoDate(today, -60), rate: '12775.0000', source: 'CBU Official', notes: 'Mid-quarter benchmark' },
      { effectiveDate: addDaysIsoDate(today, -30), rate: '12820.0000', source: 'CBU Official', notes: 'Prior month closing' },
      { effectiveDate: today, rate: '12850.0000', source: 'CBU Official', notes: 'Current active treasury rate' },
    ];
    for (const r of rateHistory) {
      await db.insert(exchangeRates).values({
        baseCurrency: 'USD',
        quoteCurrency: 'UZS',
        rate: r.rate,
        source: r.source,
        effectiveDate: r.effectiveDate,
        notes: r.notes,
        recordedById: accountantId,
      });
    }

    // 4. Clients
    const insertedClients = await db
      .insert(clients)
      .values([
        {
          name: 'Samarkand Textile Group',
          companyName: 'Samarkand Textile Group LLC',
          phone: '+998 66 234 11 90',
          email: 'finance@samtextile.uz',
          address: '82 Registan Industrial Zone, Samarkand',
          contactPerson: 'Azizbek Tursunov',
          assignedEmployeeId: managerId,
          notes: 'Primary export apparel partner; Net-30 settlement terms.',
          createdById: ownerUser.id,
        },
        {
          name: 'Tashkent Logistics Hub',
          companyName: 'Tashkent Logistics Hub JSC',
          phone: '+998 71 299 80 40',
          email: 'ap@tashlogistics.uz',
          address: '45 Sergeli Freight Corridor, Tashkent',
          contactPerson: 'Sardorbek Mirzayev',
          assignedEmployeeId: managerId,
          notes: 'Warehousing & customs distribution contract.',
          createdById: ownerUser.id,
        },
        {
          name: 'Silk Road Agro Exports',
          companyName: 'Silk Road Agro Exports LLC',
          phone: '+998 73 541 22 08',
          email: 'billing@silkroadagro.uz',
          address: '19 Margilan Street, Fergana',
          contactPerson: 'Kamola Nazarova',
          assignedEmployeeId: analystId,
          notes: 'Seasonal agricultural equipment & cold-chain supply.',
          createdById: ownerUser.id,
        },
        {
          name: 'Navoi Industrial Minerals',
          companyName: 'Navoi Industrial Minerals Corp',
          phone: '+998 79 220 14 55',
          email: 'treasury@navoiminerals.uz',
          address: '3 Karmana Industrial Park, Navoi',
          contactPerson: 'Rustam Khasanov',
          assignedEmployeeId: ownerUser.id,
          notes: 'High-volume USD denominated quarterly supply agreements.',
          createdById: ownerUser.id,
        },
        {
          name: 'Bukhara Hospitality Group',
          companyName: 'Bukhara Hospitality Group LLC',
          phone: '+998 65 224 77 12',
          email: 'accounts@bukharahotels.uz',
          address: '11 Bahouddin Naqshband Street, Bukhara',
          contactPerson: 'Nigora Saidova',
          assignedEmployeeId: analystId,
          notes: 'UZS local procurement & service contract.',
          createdById: ownerUser.id,
        },
      ])
      .returning();

    // 5. Suppliers
    const insertedSuppliers = await db
      .insert(suppliers)
      .values([
        {
          name: 'Central Asia Energy Corp',
          companyName: 'Central Asia Energy Corp',
          phone: '+998 71 215 90 11',
          email: 'settlements@caenergy.uz',
          address: '108 Mustaqillik Avenue, Tashkent',
          contactPerson: 'Otabek Yusupov',
          assignedEmployeeId: accountantId,
          notes: 'Enterprise facility power and industrial generator lease.',
          createdById: ownerUser.id,
        },
        {
          name: 'Almaty Freight Partners',
          companyName: 'Almaty Freight Partners LLP',
          phone: '+7 727 311 45 80',
          email: 'dispatch@almatyfreight.kz',
          address: '54 Dostyk Avenue, Almaty',
          contactPerson: 'Daniyar Akhmetov',
          assignedEmployeeId: managerId,
          notes: 'Cross-border USD container logistics provider.',
          createdById: ownerUser.id,
        },
        {
          name: 'Eurasian Cloud Systems',
          companyName: 'Eurasian Cloud Systems LLC',
          phone: '+998 78 140 62 00',
          email: 'billing@eurasiancloud.io',
          address: 'IT Park Building 4, Tashkent',
          contactPerson: 'Bobur Ismoilov',
          assignedEmployeeId: accountantId,
          notes: 'Enterprise ERP infrastructure and security licensing.',
          createdById: ownerUser.id,
        },
        {
          name: 'Tashkent Steel Works',
          companyName: 'Tashkent Steel Works JSC',
          phone: '+998 71 288 31 09',
          email: 'sales@tashsteel.uz',
          address: 'Bektemir Industrial District, Tashkent',
          contactPerson: 'Farrukh Kadyrov',
          assignedEmployeeId: managerId,
          notes: 'Raw structural materials supplier (UZS invoicing).',
          createdById: ownerUser.id,
        },
      ])
      .returning();

    // Helper to create receivable + optional partial payment + ledger
    const createSeedReceivable = async (cfg: {
      ref: string;
      clientIdx: number;
      description: string;
      txDate: string;
      debtAmount: number;
      currency: CurrencyCode;
      rate: number;
      paidAmount: number;
      deadline: string;
      empId: number;
      notes: string;
    }) => {
      const client = insertedClients[cfg.clientIdx];
      const { amountUsd, amountUzs } = computeCurrencyAmounts(cfg.debtAmount, cfg.currency, cfg.rate);
      const { remainingAmount, status } = computeDebtStatus(
        cfg.debtAmount,
        cfg.paidAmount,
        cfg.deadline,
        today,
      );

      const [rec] = await db
        .insert(receivables)
        .values({
          referenceCode: cfg.ref,
          clientId: client.id,
          contactName: client.companyName || client.name,
          contactPhone: client.phone,
          description: cfg.description,
          transactionDate: cfg.txDate,
          debtAmount: cfg.debtAmount.toFixed(2),
          currency: cfg.currency,
          exchangeRate: cfg.rate.toFixed(4),
          amountUsd,
          amountUzs,
          paidAmount: cfg.paidAmount.toFixed(2),
          remainingAmount: remainingAmount.toFixed(2),
          paymentDeadline: cfg.deadline,
          status,
          responsibleEmployeeId: cfg.empId,
          notes: cfg.notes,
          createdById: ownerUser.id,
        })
        .returning();

      await db.insert(transactions).values({
        referenceCode: `TX-${cfg.ref}`,
        type: 'receivable_created',
        direction: 'neutral',
        date: cfg.txDate,
        amount: cfg.debtAmount.toFixed(2),
        currency: cfg.currency,
        exchangeRate: cfg.rate.toFixed(4),
        amountUsd,
        amountUzs,
        category: 'Accounts Receivable',
        description: cfg.description,
        paymentMethod: 'Invoice',
        counterpartyName: client.companyName || client.name,
        clientId: client.id,
        receivableId: rec.id,
        responsibleEmployeeId: cfg.empId,
        createdById: ownerUser.id,
      });

      if (cfg.paidAmount > 0) {
        const payAmts = computeCurrencyAmounts(cfg.paidAmount, cfg.currency, cfg.rate);
        const payDate = addDaysIsoDate(cfg.txDate, 5) <= today ? addDaysIsoDate(cfg.txDate, 5) : today;
        const [pmt] = await db
          .insert(payments)
          .values({
            referenceCode: `PMT-${cfg.ref}`,
            debtType: 'receivable',
            receivableId: rec.id,
            paymentDate: payDate,
            amount: cfg.paidAmount.toFixed(2),
            currency: cfg.currency,
            exchangeRate: cfg.rate.toFixed(4),
            amountUsd: payAmts.amountUsd,
            amountUzs: payAmts.amountUzs,
            paymentMethod: 'Bank Wire',
            notes: 'Recorded settlement installment',
            recordedById: accountantId,
          })
          .returning();

        await db.insert(transactions).values({
          referenceCode: `TX-PMT-${cfg.ref}`,
          type: 'receivable_payment',
          direction: 'inflow',
          date: payDate,
          amount: cfg.paidAmount.toFixed(2),
          currency: cfg.currency,
          exchangeRate: cfg.rate.toFixed(4),
          amountUsd: payAmts.amountUsd,
          amountUzs: payAmts.amountUzs,
          category: 'Receivable Collection',
          description: `Payment for ${cfg.ref}: ${cfg.description}`,
          paymentMethod: 'Bank Wire',
          counterpartyName: client.companyName || client.name,
          clientId: client.id,
          receivableId: rec.id,
          paymentId: pmt.id,
          responsibleEmployeeId: cfg.empId,
          createdById: accountantId,
        });
      }
    };

    // 6. Seed Receivables (Overdue, Due Today, +1d, +2d, +3d, Paid)
    await createSeedReceivable({
      ref: 'AR-2601',
      clientIdx: 0,
      description: 'Q4 Cotton Yarn Export Lot #44',
      txDate: addDaysIsoDate(today, -35),
      debtAmount: 42000,
      currency: 'USD',
      rate: 12790,
      paidAmount: 15000,
      deadline: addDaysIsoDate(today, -4), // Overdue
      empId: managerId,
      notes: 'Partial wire received; remaining $27,000 overdue by 4 days.',
    });
    await createSeedReceivable({
      ref: 'AR-2602',
      clientIdx: 1,
      description: 'Customs Terminal Lease & Handling',
      txDate: addDaysIsoDate(today, -22),
      debtAmount: 185000000,
      currency: 'UZS',
      rate: 12820,
      paidAmount: 85000000,
      deadline: today, // Due Today
      empId: managerId,
      notes: 'UZS installment plan; final tranche due today.',
    });
    await createSeedReceivable({
      ref: 'AR-2603',
      clientIdx: 2,
      description: 'Cold-Chain Packaging Equipment Delivery',
      txDate: addDaysIsoDate(today, -18),
      debtAmount: 18500,
      currency: 'USD',
      rate: 12820,
      paidAmount: 0,
      deadline: addDaysIsoDate(today, 1), // Due in 1 day
      empId: analystId,
      notes: 'Invoice approved by client CFO; wire scheduled tomorrow.',
    });
    await createSeedReceivable({
      ref: 'AR-2604',
      clientIdx: 3,
      description: 'Industrial Sensor Hardware Batch',
      txDate: addDaysIsoDate(today, -15),
      debtAmount: 64000,
      currency: 'USD',
      rate: 12835,
      paidAmount: 32000,
      deadline: addDaysIsoDate(today, 2), // Due in 2 days
      empId: ownerUser.id,
      notes: '50% advance paid; balance due upon commissioning.',
    });
    await createSeedReceivable({
      ref: 'AR-2605',
      clientIdx: 4,
      description: 'Annual Maintenance & Facility Automation',
      txDate: addDaysIsoDate(today, -12),
      debtAmount: 96000000,
      currency: 'UZS',
      rate: 12850,
      paidAmount: 0,
      deadline: addDaysIsoDate(today, 3), // Due in 3 days
      empId: analystId,
      notes: 'Reminder active for 3-day pre-deadline notification.',
    });
    await createSeedReceivable({
      ref: 'AR-2606',
      clientIdx: 0,
      description: 'November Textile Logistics Retainer',
      txDate: addDaysIsoDate(today, -45),
      debtAmount: 28000,
      currency: 'USD',
      rate: 12775,
      paidAmount: 28000,
      deadline: addDaysIsoDate(today, -15), // Fully Paid
      empId: managerId,
      notes: 'Settled in full ahead of schedule.',
    });

    // 7. Seed Payables
    const createSeedPayable = async (cfg: {
      ref: string;
      supplierIdx: number;
      description: string;
      txDate: string;
      debtAmount: number;
      currency: CurrencyCode;
      rate: number;
      paidAmount: number;
      deadline: string;
      empId: number;
      notes: string;
    }) => {
      const supplier = insertedSuppliers[cfg.supplierIdx];
      const { amountUsd, amountUzs } = computeCurrencyAmounts(cfg.debtAmount, cfg.currency, cfg.rate);
      const { remainingAmount, status } = computeDebtStatus(
        cfg.debtAmount,
        cfg.paidAmount,
        cfg.deadline,
        today,
      );

      const [pay] = await db
        .insert(payables)
        .values({
          referenceCode: cfg.ref,
          supplierId: supplier.id,
          contactName: supplier.companyName || supplier.name,
          contactPhone: supplier.phone,
          description: cfg.description,
          transactionDate: cfg.txDate,
          debtAmount: cfg.debtAmount.toFixed(2),
          currency: cfg.currency,
          exchangeRate: cfg.rate.toFixed(4),
          amountUsd,
          amountUzs,
          paidAmount: cfg.paidAmount.toFixed(2),
          remainingAmount: remainingAmount.toFixed(2),
          paymentDeadline: cfg.deadline,
          status,
          responsibleEmployeeId: cfg.empId,
          notes: cfg.notes,
          createdById: ownerUser.id,
        })
        .returning();

      await db.insert(transactions).values({
        referenceCode: `TX-${cfg.ref}`,
        type: 'payable_created',
        direction: 'neutral',
        date: cfg.txDate,
        amount: cfg.debtAmount.toFixed(2),
        currency: cfg.currency,
        exchangeRate: cfg.rate.toFixed(4),
        amountUsd,
        amountUzs,
        category: 'Accounts Payable',
        description: cfg.description,
        paymentMethod: 'Vendor Invoice',
        counterpartyName: supplier.companyName || supplier.name,
        supplierId: supplier.id,
        payableId: pay.id,
        responsibleEmployeeId: cfg.empId,
        createdById: ownerUser.id,
      });

      if (cfg.paidAmount > 0) {
        const payAmts = computeCurrencyAmounts(cfg.paidAmount, cfg.currency, cfg.rate);
        const payDate = addDaysIsoDate(cfg.txDate, 4) <= today ? addDaysIsoDate(cfg.txDate, 4) : today;
        const [pmt] = await db
          .insert(payments)
          .values({
            referenceCode: `PMT-${cfg.ref}`,
            debtType: 'payable',
            payableId: pay.id,
            paymentDate: payDate,
            amount: cfg.paidAmount.toFixed(2),
            currency: cfg.currency,
            exchangeRate: cfg.rate.toFixed(4),
            amountUsd: payAmts.amountUsd,
            amountUzs: payAmts.amountUzs,
            paymentMethod: 'Corporate Treasury Wire',
            notes: 'Partial vendor settlement',
            recordedById: accountantId,
          })
          .returning();

        await db.insert(transactions).values({
          referenceCode: `TX-PMT-${cfg.ref}`,
          type: 'payable_payment',
          direction: 'outflow',
          date: payDate,
          amount: cfg.paidAmount.toFixed(2),
          currency: cfg.currency,
          exchangeRate: cfg.rate.toFixed(4),
          amountUsd: payAmts.amountUsd,
          amountUzs: payAmts.amountUzs,
          category: 'Payable Settlement',
          description: `Vendor payment for ${cfg.ref}: ${cfg.description}`,
          paymentMethod: 'Corporate Treasury Wire',
          counterpartyName: supplier.companyName || supplier.name,
          supplierId: supplier.id,
          payableId: pay.id,
          paymentId: pmt.id,
          responsibleEmployeeId: cfg.empId,
          createdById: accountantId,
        });
      }
    };

    await createSeedPayable({
      ref: 'AP-3101',
      supplierIdx: 1,
      description: 'Cross-border Freight Fleet Charter',
      txDate: addDaysIsoDate(today, -28),
      debtAmount: 24500,
      currency: 'USD',
      rate: 12810,
      paidAmount: 10000,
      deadline: addDaysIsoDate(today, -2), // Overdue
      empId: managerId,
      notes: 'Requires customs clearance sign-off before final $14,500 wire.',
    });
    await createSeedPayable({
      ref: 'AP-3102',
      supplierIdx: 0,
      description: 'Warehouse Power Grid & Backup Substation',
      txDate: addDaysIsoDate(today, -14),
      debtAmount: 112000000,
      currency: 'UZS',
      rate: 12840,
      paidAmount: 0,
      deadline: addDaysIsoDate(today, 2), // Due in 2 days
      empId: accountantId,
      notes: 'Scheduled for treasury batch transfer.',
    });
    await createSeedPayable({
      ref: 'AP-3103',
      supplierIdx: 2,
      description: 'Annual Cloud Security & Audit License',
      txDate: addDaysIsoDate(today, -10),
      debtAmount: 9800,
      currency: 'USD',
      rate: 12850,
      paidAmount: 0,
      deadline: addDaysIsoDate(today, 9),
      empId: accountantId,
      notes: 'Annual SaaS enterprise renewal.',
    });
    await createSeedPayable({
      ref: 'AP-3104',
      supplierIdx: 3,
      description: 'Structural Steel Reinforcement Order',
      txDate: addDaysIsoDate(today, -30),
      debtAmount: 145000000,
      currency: 'UZS',
      rate: 12800,
      paidAmount: 145000000,
      deadline: addDaysIsoDate(today, -5), // Paid
      empId: managerId,
      notes: 'Settled in full via local bank clearing.',
    });

    // 8. Seed 6-month Income & Expense ledger entries + Today's entries
    const incomeSeed = [
      { ref: 'INC-2601', daysAgo: 140, amt: 52000, cur: 'USD' as CurrencyCode, rate: 12580, cat: 'Enterprise Contracts', desc: 'Q3 Textile Supply Retainer', method: 'SWIFT Wire', cIdx: 0 },
      { ref: 'INC-2602', daysAgo: 110, amt: 380000000, cur: 'UZS' as CurrencyCode, rate: 12640, cat: 'Logistics Services', desc: 'Regional Distribution Fee', method: 'Bank Transfer', cIdx: 1 },
      { ref: 'INC-2603', daysAgo: 80, amt: 47500, cur: 'USD' as CurrencyCode, rate: 12710, cat: 'Export Sales', desc: 'Agro Cold-Chain Milestone 1', method: 'SWIFT Wire', cIdx: 2 },
      { ref: 'INC-2604', daysAgo: 50, amt: 61000, cur: 'USD' as CurrencyCode, rate: 12775, cat: 'Hardware Supply', desc: 'Navoi Industrial Sensor Phase 1', method: 'SWIFT Wire', cIdx: 3 },
      { ref: 'INC-2605', daysAgo: 20, amt: 410000000, cur: 'UZS' as CurrencyCode, rate: 12820, cat: 'Hospitality Services', desc: 'Bukhara Resort Management Fee', method: 'Bank Transfer', cIdx: 4 },
      { ref: 'INC-2606', daysAgo: 0, amt: 14250, cur: 'USD' as CurrencyCode, rate: 12850, cat: 'Enterprise Contracts', desc: 'Today Clearing — Export Settlement Batch', method: 'SWIFT Wire', cIdx: 0 },
      { ref: 'INC-2607', daysAgo: 0, amt: 68500000, cur: 'UZS' as CurrencyCode, rate: 12850, cat: 'Logistics Services', desc: 'Today Clearing — Tashkent Terminal Fees', method: 'Bank Transfer', cIdx: 1 },
    ];

    for (const item of incomeSeed) {
      const dt = addDaysIsoDate(today, -item.daysAgo);
      const client = insertedClients[item.cIdx];
      const { amountUsd, amountUzs } = computeCurrencyAmounts(item.amt, item.cur, item.rate);
      const [inc] = await db
        .insert(income)
        .values({
          referenceCode: item.ref,
          date: dt,
          amount: item.amt.toFixed(2),
          currency: item.cur,
          exchangeRate: item.rate.toFixed(4),
          amountUsd,
          amountUzs,
          category: item.cat,
          description: item.desc,
          paymentMethod: item.method,
          clientId: client.id,
          responsibleEmployeeId: accountantId,
          createdById: ownerUser.id,
        })
        .returning();

      await db.insert(transactions).values({
        referenceCode: `TX-${item.ref}`,
        type: 'income',
        direction: 'inflow',
        date: dt,
        amount: item.amt.toFixed(2),
        currency: item.cur,
        exchangeRate: item.rate.toFixed(4),
        amountUsd,
        amountUzs,
        category: item.cat,
        description: item.desc,
        paymentMethod: item.method,
        counterpartyName: client.companyName || client.name,
        clientId: client.id,
        incomeId: inc.id,
        responsibleEmployeeId: accountantId,
        createdById: ownerUser.id,
      });
    }

    const expenseSeed = [
      { ref: 'EXP-2601', daysAgo: 135, amt: 21000, cur: 'USD' as CurrencyCode, rate: 12580, cat: 'Freight & Customs', desc: 'International Container Charter', method: 'SWIFT Wire', sIdx: 1 },
      { ref: 'EXP-2602', daysAgo: 105, amt: 195000000, cur: 'UZS' as CurrencyCode, rate: 12640, cat: 'Energy & Utilities', desc: 'Regional Warehouse Power Supply', method: 'Bank Transfer', sIdx: 0 },
      { ref: 'EXP-2603', daysAgo: 75, amt: 18400, cur: 'USD' as CurrencyCode, rate: 12710, cat: 'Cloud & IT', desc: 'Enterprise ERP Infrastructure', method: 'Corporate Card', sIdx: 2 },
      { ref: 'EXP-2604', daysAgo: 45, amt: 230000000, cur: 'UZS' as CurrencyCode, rate: 12775, cat: 'Raw Materials', desc: 'Tashkent Warehouse Structural Steel', method: 'Bank Transfer', sIdx: 3 },
      { ref: 'EXP-2605', daysAgo: 15, amt: 16200, cur: 'USD' as CurrencyCode, rate: 12835, cat: 'Payroll & Operations', desc: 'Executive & Engineering Monthly Payroll', method: 'Bank Transfer', sIdx: 0 },
      { ref: 'EXP-2606', daysAgo: 0, amt: 4200, cur: 'USD' as CurrencyCode, rate: 12850, cat: 'Freight & Customs', desc: 'Today Customs Brokerage Fee', method: 'Corporate Card', sIdx: 1 },
      { ref: 'EXP-2607', daysAgo: 0, amt: 24500000, cur: 'UZS' as CurrencyCode, rate: 12850, cat: 'Operations', desc: 'Today Office & Fleet Operations', method: 'Bank Transfer', sIdx: 0 },
    ];

    for (const item of expenseSeed) {
      const dt = addDaysIsoDate(today, -item.daysAgo);
      const supplier = insertedSuppliers[item.sIdx];
      const { amountUsd, amountUzs } = computeCurrencyAmounts(item.amt, item.cur, item.rate);
      const [exp] = await db
        .insert(expenses)
        .values({
          referenceCode: item.ref,
          date: dt,
          amount: item.amt.toFixed(2),
          currency: item.cur,
          exchangeRate: item.rate.toFixed(4),
          amountUsd,
          amountUzs,
          category: item.cat,
          description: item.desc,
          paymentMethod: item.method,
          supplierId: supplier.id,
          responsibleEmployeeId: accountantId,
          createdById: ownerUser.id,
        })
        .returning();

      await db.insert(transactions).values({
        referenceCode: `TX-${item.ref}`,
        type: 'expense',
        direction: 'outflow',
        date: dt,
        amount: item.amt.toFixed(2),
        currency: item.cur,
        exchangeRate: item.rate.toFixed(4),
        amountUsd,
        amountUzs,
        category: item.cat,
        description: item.desc,
        paymentMethod: item.method,
        counterpartyName: supplier.companyName || supplier.name,
        supplierId: supplier.id,
        expenseId: exp.id,
        responsibleEmployeeId: accountantId,
        createdById: ownerUser.id,
      });
    }

    await writeAuditLog({
      user: ownerUser,
      action: 'sync',
      entityType: 'system',
      summary: 'Initialized FINCORE enterprise database with multi-currency ledger, clients, suppliers, receivables, and payables.',
    });

    await syncDeadlineNotifications();
    seedChecked = true;
  } catch (error) {
    console.error('Database seeding failed:', error);
    throw new Error('Failed to initialize workspace records.', { cause: error });
  }
}
