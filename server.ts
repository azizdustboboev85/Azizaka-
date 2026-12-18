import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import { and, desc, eq, gte, lte, or, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  attachments,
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
} from './src/db/schema.ts';
import {
  ensureSystemRoles,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  createSessionToken,
  hashPassword,
  verifyPassword,
} from './src/lib/local-auth.ts';
import { PERMISSIONS, type RoleSlug } from './src/lib/permissions.ts';
import {
  addDaysIsoDate,
  computeCurrencyAmounts,
  computeDebtStatus,
  fetchLiveUsdUzsRate,
  getLatestExchangeRate,
  makeRefCode,
  round2,
  round4,
  seedDatabaseIfEmpty,
  sendTelegramMessage,
  syncDeadlineNotifications,
  todayIsoDate,
  writeAuditLog,
  type CurrencyCode,
} from './src/services/finance-engine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

function parsePositiveNumber(val: unknown): number | null {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

function parseCurrency(val: unknown): CurrencyCode | null {
  if (val === 'USD' || val === 'UZS') return val;
  return null;
}

function isValidIsoDate(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function sanitizeErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message && !err.message.includes('SQL') && !err.message.includes('relation')) {
    return err.message;
  }
  return fallback;
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'FINCORE' });
});

// Local PostgreSQL Authentication (Register, Login, Change Password)
app.post('/api/auth/register', async (req, res) => {
  try {
    await ensureSystemRoles();

    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!fullName || fullName.length < 2) {
      res.status(400).json({ error: 'Full name is required (at least 2 characters).' });
      return;
    }
    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Valid email address is required.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const passwordHash = hashPassword(password);
    const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    if (existing) {
      if (existing.passwordHash) {
        res.status(409).json({ error: 'This email is already registered. Please sign in.' });
        return;
      }
      if (!existing.isActive) {
        res.status(403).json({ error: 'Account deactivated. Contact your Super Admin.' });
        return;
      }

      const [activated] = await db
        .update(users)
        .set({
          fullName,
          passwordHash,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.id))
        .returning({
          id: users.id,
          uid: users.uid,
          email: users.email,
          fullName: users.fullName,
          roleSlug: users.roleSlug,
        });

      const token = createSessionToken(activated.uid, activated.email);
      res.status(200).json({ token, user: activated });
      return;
    }

    const countRes = await db.select({ count: sql<number>`count(*)::int` }).from(users);
    const existingCount = countRes[0]?.count ?? 0;
    const assignedSlug: RoleSlug = existingCount === 0 ? 'super_admin' : 'employee';

    const [roleRow] = await db.select().from(roles).where(eq(roles.slug, assignedSlug)).limit(1);
    const uid = `local_${crypto.randomUUID()}`;

    const [created] = await db
      .insert(users)
      .values({
        uid,
        email,
        passwordHash,
        fullName,
        roleId: roleRow?.id ?? null,
        roleSlug: assignedSlug,
        isActive: true,
        lastLoginAt: new Date(),
      })
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        fullName: users.fullName,
        roleSlug: users.roleSlug,
      });

    const token = createSessionToken(created.uid, created.email);
    res.status(201).json({ token, user: created });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Unable to register account.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    await ensureSystemRoles();

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const [userRow] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!userRow) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (!userRow.passwordHash) {
      res.status(401).json({
        error: 'Account is invited but has no password yet. Use Create Account to set your password.',
      });
      return;
    }

    if (!verifyPassword(password, userRow.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (!userRow.isActive) {
      res.status(403).json({ error: 'Account deactivated. Contact your Super Admin.' });
      return;
    }

    await db
      .update(users)
      .set({ lastLoginAt: new Date() })
      .where(eq(users.id, userRow.id));

    const token = createSessionToken(userRow.uid, userRow.email);
    res.json({
      token,
      user: {
        id: userRow.id,
        uid: userRow.uid,
        email: userRow.email,
        fullName: userRow.fullName,
        roleSlug: userRow.roleSlug,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Unable to sign in.' });
  }
});

app.post('/api/auth/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }

    const [userRow] = await db.select().from(users).where(eq(users.id, dbUser.id)).limit(1);
    if (!userRow || !verifyPassword(currentPassword, userRow.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }

    await db
      .update(users)
      .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
      .where(eq(users.id, dbUser.id));

    res.json({ status: 'ok' });
  } catch (error) {
    console.error('Password change error:', error);
    res.status(500).json({ error: 'Unable to update password.' });
  }
});

// Auth & current session context
app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    await seedDatabaseIfEmpty(dbUser);
    await syncDeadlineNotifications();

    const [settingsRow] = await db.select().from(companySettings).limit(1);
    const latestRate = await getLatestExchangeRate();
    const teamList = await db
      .select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
        roleSlug: users.roleSlug,
        department: users.department,
        isActive: users.isActive,
      })
      .from(users)
      .orderBy(users.fullName);

    const roleRows = await db.select().from(roles).orderBy(roles.id);

    res.json({
      user: dbUser,
      settings: settingsRow ?? null,
      latestExchangeRate: latestRate,
      team: teamList,
      roles: roleRows,
      telegramConfigured: Boolean(process.env['TELEGRAM_BOT_TOKEN']),
    });
  } catch (error) {
    console.error('Error in /api/auth/me:', error);
    res.status(500).json({ error: 'Unable to load workspace session.' });
  }
});

app.patch('/api/auth/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : dbUser.phone;
    const department =
      typeof req.body?.department === 'string' ? req.body.department.trim() : dbUser.department;

    if (!fullName || fullName.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ fullName, phone, department, updatedAt: new Date() })
      .where(eq(users.id, dbUser.id))
      .returning();

    await writeAuditLog({
      user: dbUser,
      action: 'update',
      entityType: 'user_profile',
      entityId: dbUser.id,
      summary: `Updated profile details for ${updated.email}`,
      previousData: { fullName: dbUser.fullName, phone: dbUser.phone, department: dbUser.department },
      newData: { fullName: updated.fullName, phone: updated.phone, department: updated.department },
    });

    res.json({ user: updated });
  } catch (error) {
    console.error('Profile update failed:', error);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

// Dashboard KPIs & Charts
app.get(
  '/api/dashboard',
  requireAuth,
  requirePermission(PERMISSIONS.DASHBOARD_VIEW),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const today = todayIsoDate();
      const monthPrefix = today.slice(0, 7);
      const latestRate = await getLatestExchangeRate();

      const [allTx, allRec, allPay, allClients, allSuppliers, allNotifs] = await Promise.all([
        db.select().from(transactions).orderBy(desc(transactions.date), desc(transactions.id)),
        db.select().from(receivables).orderBy(desc(receivables.id)),
        db.select().from(payables).orderBy(desc(payables.id)),
        db.select().from(clients),
        db.select().from(suppliers),
        db.select().from(notifications).where(eq(notifications.isRead, false)),
      ]);

      // Role scoping for Manager/Employee if applicable
      const isRestrictedScope =
        dbUser.roleSlug === 'employee' || dbUser.roleSlug === 'manager';

      const visibleReceivables = isRestrictedScope
        ? allRec.filter(
            (r) => r.responsibleEmployeeId === dbUser.id || r.createdById === dbUser.id,
          )
        : allRec;
      const visiblePayables = isRestrictedScope
        ? allPay.filter(
            (p) => p.responsibleEmployeeId === dbUser.id || p.createdById === dbUser.id,
          )
        : allPay;

      let totalReceivedUsd = 0;
      let totalReceivedUzs = 0;
      let totalPaidUsd = 0;
      let totalPaidUzs = 0;
      let todayIncomeUsd = 0;
      let todayIncomeUzs = 0;
      let todayExpensesUsd = 0;
      let todayExpensesUzs = 0;
      let monthIncomeUsd = 0;
      let monthIncomeUzs = 0;
      let monthExpensesUsd = 0;
      let monthExpensesUzs = 0;
      let usdBalance = 0;
      let uzsBalance = 0;

      // Monthly buckets for last 6 months
      const monthBuckets = new Map<string, { incomeUsd: number; expensesUsd: number }>();
      for (let i = 5; i >= 0; i--) {
        const d = new Date(`${today}T00:00:00Z`);
        d.setUTCMonth(d.getUTCMonth() - i);
        const key = d.toISOString().slice(0, 7);
        monthBuckets.set(key, { incomeUsd: 0, expensesUsd: 0 });
      }

      for (const tx of allTx) {
        const amt = Number(tx.amount);
        const usd = Number(tx.amountUsd);
        const uzs = Number(tx.amountUzs);

        if (tx.direction === 'inflow') {
          totalReceivedUsd += usd;
          totalReceivedUzs += uzs;
          if (tx.currency === 'USD') usdBalance += amt;
          else uzsBalance += amt;

          if (tx.date === today) {
            todayIncomeUsd += usd;
            todayIncomeUzs += uzs;
          }
          if (tx.date.startsWith(monthPrefix)) {
            monthIncomeUsd += usd;
            monthIncomeUzs += uzs;
          }
          const b = monthBuckets.get(tx.date.slice(0, 7));
          if (b) b.incomeUsd += usd;
        } else if (tx.direction === 'outflow') {
          totalPaidUsd += usd;
          totalPaidUzs += uzs;
          if (tx.currency === 'USD') usdBalance -= amt;
          else uzsBalance -= amt;

          if (tx.date === today) {
            todayExpensesUsd += usd;
            todayExpensesUzs += uzs;
          }
          if (tx.date.startsWith(monthPrefix)) {
            monthExpensesUsd += usd;
            monthExpensesUzs += uzs;
          }
          const b = monthBuckets.get(tx.date.slice(0, 7));
          if (b) b.expensesUsd += usd;
        }
      }

      const totalCompanyBalanceUsd = round2(totalReceivedUsd - totalPaidUsd);
      const totalCompanyBalanceUzs = round2(totalReceivedUzs - totalPaidUzs);

      // Receivables & Payables summaries
      let totalReceivablesUsd = 0;
      let totalReceivablesUzs = 0;
      let overdueDebtsUsd = 0;
      let overdueDebtsUzs = 0;
      let overdueCount = 0;

      const debtStats = {
        paid: { count: 0, usd: 0 },
        partially_paid: { count: 0, usd: 0 },
        unpaid: { count: 0, usd: 0 },
        overdue: { count: 0, usd: 0 },
      };

      const debtorTotals = new Map<number, { name: string; usd: number; originalDisplay: string }>();

      for (const r of visibleReceivables) {
        const rem = Number(r.remainingAmount);
        const rate = Number(r.exchangeRate);
        const { amountUsd: remUsdStr, amountUzs: remUzsStr } = computeCurrencyAmounts(
          rem,
          r.currency as CurrencyCode,
          rate,
        );
        const remUsd = Number(remUsdStr);
        const remUzs = Number(remUzsStr);

        if (r.status !== 'paid') {
          totalReceivablesUsd += remUsd;
          totalReceivablesUzs += remUzs;
        }

        const { status } = computeDebtStatus(
          Number(r.debtAmount),
          Number(r.paidAmount),
          r.paymentDeadline,
          today,
        );

        const debtUsd = Number(r.amountUsd);
        if (status === 'paid') {
          debtStats.paid.count += 1;
          debtStats.paid.usd += debtUsd;
        } else if (status === 'partially_paid') {
          debtStats.partially_paid.count += 1;
          debtStats.partially_paid.usd += remUsd;
        } else if (status === 'overdue') {
          debtStats.overdue.count += 1;
          debtStats.overdue.usd += remUsd;
          overdueDebtsUsd += remUsd;
          overdueDebtsUzs += remUzs;
          overdueCount += 1;
        } else {
          debtStats.unpaid.count += 1;
          debtStats.unpaid.usd += remUsd;
        }

        if (rem > 0) {
          const prev = debtorTotals.get(r.clientId);
          const clientObj = allClients.find((c) => c.id === r.clientId);
          const name = clientObj?.companyName || clientObj?.name || r.contactName;
          debtorTotals.set(r.clientId, {
            name,
            usd: round2((prev?.usd ?? 0) + remUsd),
            originalDisplay:
              r.currency === 'USD'
                ? `$${round2((prev?.usd ?? 0) + remUsd).toLocaleString('en-US')}`
                : `${rem.toLocaleString('en-US')} UZS`,
          });
        }
      }

      let totalPayablesUsd = 0;
      let totalPayablesUzs = 0;
      const creditorTotals = new Map<number, { name: string; usd: number }>();

      for (const p of visiblePayables) {
        const rem = Number(p.remainingAmount);
        const rate = Number(p.exchangeRate);
        const { amountUsd: remUsdStr, amountUzs: remUzsStr } = computeCurrencyAmounts(
          rem,
          p.currency as CurrencyCode,
          rate,
        );
        const remUsd = Number(remUsdStr);
        const remUzs = Number(remUzsStr);

        if (p.status !== 'paid') {
          totalPayablesUsd += remUsd;
          totalPayablesUzs += remUzs;
        }

        const { status } = computeDebtStatus(
          Number(p.debtAmount),
          Number(p.paidAmount),
          p.paymentDeadline,
          today,
        );
        if (status === 'overdue' && rem > 0) {
          overdueDebtsUsd += remUsd;
          overdueDebtsUzs += remUzs;
          overdueCount += 1;
        }

        if (rem > 0) {
          const prev = creditorTotals.get(p.supplierId);
          const supObj = allSuppliers.find((s) => s.id === p.supplierId);
          const name = supObj?.companyName || supObj?.name || p.contactName;
          creditorTotals.set(p.supplierId, {
            name,
            usd: round2((prev?.usd ?? 0) + remUsd),
          });
        }
      }

      // Currency distribution across all inflow/outflow transactions
      let usdVolumeInUsd = 0;
      let uzsVolumeInUsd = 0;
      for (const tx of allTx) {
        if (tx.direction === 'neutral') continue;
        if (tx.currency === 'USD') usdVolumeInUsd += Number(tx.amountUsd);
        else uzsVolumeInUsd += Number(tx.amountUsd);
      }
      const totalVol = usdVolumeInUsd + uzsVolumeInUsd;

      const monthlySeries = Array.from(monthBuckets.entries()).map(([month, v]) => ({
        month,
        incomeUsd: round2(v.incomeUsd),
        expensesUsd: round2(v.expensesUsd),
        netCashFlowUsd: round2(v.incomeUsd - v.expensesUsd),
      }));

      const topDebtors = Array.from(debtorTotals.entries())
        .map(([id, v]) => ({ id, name: v.name, remainingUsd: round2(v.usd) }))
        .sort((a, b) => b.remainingUsd - a.remainingUsd)
        .slice(0, 5);

      const topCreditors = Array.from(creditorTotals.entries())
        .map(([id, v]) => ({ id, name: v.name, remainingUsd: round2(v.usd) }))
        .sort((a, b) => b.remainingUsd - a.remainingUsd)
        .slice(0, 5);

      res.json({
        kpis: {
          totalCompanyBalanceUsd,
          totalCompanyBalanceUzs,
          totalReceivedUsd: round2(totalReceivedUsd),
          totalReceivedUzs: round2(totalReceivedUzs),
          totalPaidUsd: round2(totalPaidUsd),
          totalPaidUzs: round2(totalPaidUzs),
          totalReceivablesUsd: round2(totalReceivablesUsd),
          totalReceivablesUzs: round2(totalReceivablesUzs),
          totalPayablesUsd: round2(totalPayablesUsd),
          totalPayablesUzs: round2(totalPayablesUzs),
          overdueDebtsUsd: round2(overdueDebtsUsd),
          overdueDebtsUzs: round2(overdueDebtsUzs),
          overdueCount,
          todayIncomeUsd: round2(todayIncomeUsd),
          todayIncomeUzs: round2(todayIncomeUzs),
          todayExpensesUsd: round2(todayExpensesUsd),
          todayExpensesUzs: round2(todayExpensesUzs),
          monthlyProfitLossUsd: round2(monthIncomeUsd - monthExpensesUsd),
          monthlyProfitLossUzs: round2(monthIncomeUzs - monthExpensesUzs),
          cashFlowUsd: round2(totalReceivedUsd - totalPaidUsd),
          cashFlowUzs: round2(totalReceivedUzs - totalPaidUzs),
          usdBalance: round2(usdBalance),
          uzsBalance: round2(uzsBalance),
          unreadAlerts: allNotifs.length,
        },
        charts: {
          monthlySeries,
          debtStats,
          currencyDistribution: {
            usdVolumeUsd: round2(usdVolumeInUsd),
            uzsVolumeUsd: round2(uzsVolumeInUsd),
            usdSharePct: totalVol > 0 ? round2((usdVolumeInUsd / totalVol) * 100) : 50,
            uzsSharePct: totalVol > 0 ? round2((uzsVolumeInUsd / totalVol) * 100) : 50,
          },
          topDebtors,
          topCreditors,
        },
        recentTransactions: allTx.slice(0, 10),
        latestExchangeRate: latestRate,
      });
    } catch (error) {
      console.error('Dashboard fetch error:', error);
      res.status(500).json({ error: 'Failed to load financial dashboard.' });
    }
  },
);

// Clients CRUD & Profile
app.get(
  '/api/clients',
  requireAuth,
  requirePermission(PERMISSIONS.CLIENTS_VIEW),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const allClients = await db.select().from(clients).orderBy(desc(clients.id));
      const allRec = await db.select().from(receivables);

      const filteredClients =
        dbUser.roleSlug === 'employee'
          ? allClients.filter(
              (c) => c.assignedEmployeeId === dbUser.id || c.createdById === dbUser.id,
            )
          : allClients;

      const enriched = filteredClients.map((c) => {
        const recs = allRec.filter((r) => r.clientId === c.id);
        let totalDebtUsd = 0;
        let totalPaidUsd = 0;
        let remainingUsd = 0;
        for (const r of recs) {
          totalDebtUsd += Number(r.amountUsd);
          const ratio = Number(r.debtAmount) > 0 ? Number(r.paidAmount) / Number(r.debtAmount) : 0;
          totalPaidUsd += Number(r.amountUsd) * ratio;
          remainingUsd += Number(r.amountUsd) * (1 - ratio);
        }
        return {
          ...c,
          totalDebtUsd: round2(totalDebtUsd),
          totalPaidUsd: round2(totalPaidUsd),
          remainingBalanceUsd: round2(remainingUsd),
          activeReceivablesCount: recs.filter((r) => r.status !== 'paid').length,
        };
      });

      res.json({ clients: enriched });
    } catch (error) {
      console.error('Clients fetch error:', error);
      res.status(500).json({ error: 'Failed to fetch clients.' });
    }
  },
);

app.get(
  '/api/clients/:id',
  requireAuth,
  requirePermission(PERMISSIONS.CLIENTS_VIEW),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid client ID.' });
        return;
      }
      const [client] = await db.select().from(clients).where(eq(clients.id, id)).limit(1);
      if (!client) {
        res.status(404).json({ error: 'Client not found.' });
        return;
      }
      const clientRecs = await db
        .select()
        .from(receivables)
        .where(eq(receivables.clientId, id))
        .orderBy(desc(receivables.id));
      const clientTx = await db
        .select()
        .from(transactions)
        .where(eq(transactions.clientId, id))
        .orderBy(desc(transactions.date), desc(transactions.id));
      const clientDocs = await db
        .select()
        .from(attachments)
        .where(and(eq(attachments.entityType, 'client'), eq(attachments.entityId, id)))
        .orderBy(desc(attachments.id));

      res.json({ client, receivables: clientRecs, transactions: clientTx, attachments: clientDocs });
    } catch (error) {
      console.error('Client detail error:', error);
      res.status(500).json({ error: 'Failed to load client profile.' });
    }
  },
);

app.post(
  '/api/clients',
  requireAuth,
  requirePermission(PERMISSIONS.CLIENTS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const companyName =
        typeof req.body?.companyName === 'string' ? req.body.companyName.trim() : '';
      const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
      const address = typeof req.body?.address === 'string' ? req.body.address.trim() : '';
      const contactPerson =
        typeof req.body?.contactPerson === 'string' ? req.body.contactPerson.trim() : '';
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
      const assignedEmployeeId = req.body?.assignedEmployeeId
        ? Number(req.body.assignedEmployeeId)
        : dbUser.id;

      if (!name || !phone) {
        res.status(400).json({ error: 'Client name and phone number are required.' });
        return;
      }

      const [created] = await db
        .insert(clients)
        .values({
          name,
          companyName,
          phone,
          email,
          address,
          contactPerson,
          assignedEmployeeId,
          notes,
          createdById: dbUser.id,
        })
        .returning();

      await writeAuditLog({
        user: dbUser,
        action: 'create',
        entityType: 'client',
        entityId: created.id,
        summary: `Created client profile: ${created.companyName || created.name}`,
        newData: created,
      });

      res.status(201).json({ client: created });
    } catch (error) {
      console.error('Create client error:', error);
      res.status(500).json({ error: 'Failed to create client.' });
    }
  },
);

app.patch(
  '/api/clients/:id',
  requireAuth,
  requirePermission(PERMISSIONS.CLIENTS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const id = Number(req.params.id);
      const [existing] = await db.select().from(clients).where(eq(clients.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Client not found.' });
        return;
      }

      const [updated] = await db
        .update(clients)
        .set({
          name: typeof req.body?.name === 'string' ? req.body.name.trim() : existing.name,
          companyName:
            typeof req.body?.companyName === 'string'
              ? req.body.companyName.trim()
              : existing.companyName,
          phone: typeof req.body?.phone === 'string' ? req.body.phone.trim() : existing.phone,
          email: typeof req.body?.email === 'string' ? req.body.email.trim() : existing.email,
          address:
            typeof req.body?.address === 'string' ? req.body.address.trim() : existing.address,
          contactPerson:
            typeof req.body?.contactPerson === 'string'
              ? req.body.contactPerson.trim()
              : existing.contactPerson,
          notes: typeof req.body?.notes === 'string' ? req.body.notes.trim() : existing.notes,
          assignedEmployeeId: req.body?.assignedEmployeeId
            ? Number(req.body.assignedEmployeeId)
            : existing.assignedEmployeeId,
          updatedAt: new Date(),
        })
        .where(eq(clients.id, id))
        .returning();

      await writeAuditLog({
        user: dbUser,
        action: 'update',
        entityType: 'client',
        entityId: id,
        summary: `Updated client profile: ${updated.companyName || updated.name}`,
        previousData: existing,
        newData: updated,
      });

      res.json({ client: updated });
    } catch (error) {
      console.error('Update client error:', error);
      res.status(500).json({ error: 'Failed to update client.' });
    }
  },
);

// Suppliers CRUD & Profile
app.get(
  '/api/suppliers',
  requireAuth,
  requirePermission(PERMISSIONS.SUPPLIERS_VIEW),
  async (_req: AuthRequest, res) => {
    try {
      const allSuppliers = await db.select().from(suppliers).orderBy(desc(suppliers.id));
      const allPay = await db.select().from(payables);

      const enriched = allSuppliers.map((s) => {
        const pays = allPay.filter((p) => p.supplierId === s.id);
        let totalDebtUsd = 0;
        let totalPaidUsd = 0;
        let remainingUsd = 0;
        for (const p of pays) {
          totalDebtUsd += Number(p.amountUsd);
          const ratio = Number(p.debtAmount) > 0 ? Number(p.paidAmount) / Number(p.debtAmount) : 0;
          totalPaidUsd += Number(p.amountUsd) * ratio;
          remainingUsd += Number(p.amountUsd) * (1 - ratio);
        }
        return {
          ...s,
          totalDebtUsd: round2(totalDebtUsd),
          totalPaidUsd: round2(totalPaidUsd),
          remainingBalanceUsd: round2(remainingUsd),
          activePayablesCount: pays.filter((p) => p.status !== 'paid').length,
        };
      });

      res.json({ suppliers: enriched });
    } catch (error) {
      console.error('Suppliers fetch error:', error);
      res.status(500).json({ error: 'Failed to fetch suppliers.' });
    }
  },
);

app.get(
  '/api/suppliers/:id',
  requireAuth,
  requirePermission(PERMISSIONS.SUPPLIERS_VIEW),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const [supplier] = await db.select().from(suppliers).where(eq(suppliers.id, id)).limit(1);
      if (!supplier) {
        res.status(404).json({ error: 'Supplier not found.' });
        return;
      }
      const supplierPays = await db
        .select()
        .from(payables)
        .where(eq(payables.supplierId, id))
        .orderBy(desc(payables.id));
      const supplierTx = await db
        .select()
        .from(transactions)
        .where(eq(transactions.supplierId, id))
        .orderBy(desc(transactions.date), desc(transactions.id));
      const supplierDocs = await db
        .select()
        .from(attachments)
        .where(and(eq(attachments.entityType, 'supplier'), eq(attachments.entityId, id)))
        .orderBy(desc(attachments.id));

      res.json({
        supplier,
        payables: supplierPays,
        transactions: supplierTx,
        attachments: supplierDocs,
      });
    } catch (error) {
      console.error('Supplier detail error:', error);
      res.status(500).json({ error: 'Failed to load supplier profile.' });
    }
  },
);

app.post(
  '/api/suppliers',
  requireAuth,
  requirePermission(PERMISSIONS.SUPPLIERS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const companyName =
        typeof req.body?.companyName === 'string' ? req.body.companyName.trim() : '';
      const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
      const address = typeof req.body?.address === 'string' ? req.body.address.trim() : '';
      const contactPerson =
        typeof req.body?.contactPerson === 'string' ? req.body.contactPerson.trim() : '';
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
      const assignedEmployeeId = req.body?.assignedEmployeeId
        ? Number(req.body.assignedEmployeeId)
        : dbUser.id;

      if (!name || !phone) {
        res.status(400).json({ error: 'Supplier name and phone number are required.' });
        return;
      }

      const [created] = await db
        .insert(suppliers)
        .values({
          name,
          companyName,
          phone,
          email,
          address,
          contactPerson,
          assignedEmployeeId,
          notes,
          createdById: dbUser.id,
        })
        .returning();

      await writeAuditLog({
        user: dbUser,
        action: 'create',
        entityType: 'supplier',
        entityId: created.id,
        summary: `Created supplier profile: ${created.companyName || created.name}`,
        newData: created,
      });

      res.status(201).json({ supplier: created });
    } catch (error) {
      console.error('Create supplier error:', error);
      res.status(500).json({ error: 'Failed to create supplier.' });
    }
  },
);

app.patch(
  '/api/suppliers/:id',
  requireAuth,
  requirePermission(PERMISSIONS.SUPPLIERS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const id = Number(req.params.id);
      const [existing] = await db.select().from(suppliers).where(eq(suppliers.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Supplier not found.' });
        return;
      }

      const [updated] = await db
        .update(suppliers)
        .set({
          name: typeof req.body?.name === 'string' ? req.body.name.trim() : existing.name,
          companyName:
            typeof req.body?.companyName === 'string'
              ? req.body.companyName.trim()
              : existing.companyName,
          phone: typeof req.body?.phone === 'string' ? req.body.phone.trim() : existing.phone,
          email: typeof req.body?.email === 'string' ? req.body.email.trim() : existing.email,
          address:
            typeof req.body?.address === 'string' ? req.body.address.trim() : existing.address,
          contactPerson:
            typeof req.body?.contactPerson === 'string'
              ? req.body.contactPerson.trim()
              : existing.contactPerson,
          notes: typeof req.body?.notes === 'string' ? req.body.notes.trim() : existing.notes,
          updatedAt: new Date(),
        })
        .where(eq(suppliers.id, id))
        .returning();

      await writeAuditLog({
        user: dbUser,
        action: 'update',
        entityType: 'supplier',
        entityId: id,
        summary: `Updated supplier profile: ${updated.companyName || updated.name}`,
        previousData: existing,
        newData: updated,
      });

      res.json({ supplier: updated });
    } catch (error) {
      console.error('Update supplier error:', error);
      res.status(500).json({ error: 'Failed to update supplier.' });
    }
  },
);

// Accounts Receivable
app.get(
  '/api/receivables',
  requireAuth,
  requirePermission(PERMISSIONS.RECEIVABLES_VIEW),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const today = todayIsoDate();
      const rows = await db.select().from(receivables).orderBy(desc(receivables.id));
      const allPayments = await db
        .select()
        .from(payments)
        .where(eq(payments.debtType, 'receivable'))
        .orderBy(desc(payments.paymentDate), desc(payments.id));
      const allDocs = await db
        .select({
          id: attachments.id,
          entityId: attachments.entityId,
          fileName: attachments.fileName,
          mimeType: attachments.mimeType,
          fileSize: attachments.fileSize,
          createdAt: attachments.createdAt,
        })
        .from(attachments)
        .where(eq(attachments.entityType, 'receivable'));

      const scoped =
        dbUser.roleSlug === 'employee'
          ? rows.filter(
              (r) => r.responsibleEmployeeId === dbUser.id || r.createdById === dbUser.id,
            )
          : rows;

      const enriched = scoped.map((r) => {
        const computed = computeDebtStatus(
          Number(r.debtAmount),
          Number(r.paidAmount),
          r.paymentDeadline,
          today,
        );
        return {
          ...r,
          status: computed.status,
          remainingAmount: computed.remainingAmount.toFixed(2),
          payments: allPayments.filter((p) => p.receivableId === r.id),
          attachments: allDocs.filter((a) => a.entityId === r.id),
        };
      });

      res.json({ receivables: enriched });
    } catch (error) {
      console.error('Receivables fetch error:', error);
      res.status(500).json({ error: 'Failed to fetch accounts receivable.' });
    }
  },
);

app.post(
  '/api/receivables',
  requireAuth,
  requirePermission(PERMISSIONS.RECEIVABLES_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const clientId = Number(req.body?.clientId);
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const transactionDate = isValidIsoDate(req.body?.transactionDate)
        ? req.body.transactionDate
        : todayIsoDate();
      const paymentDeadline = isValidIsoDate(req.body?.paymentDeadline)
        ? req.body.paymentDeadline
        : '';
      const debtAmount = parsePositiveNumber(req.body?.debtAmount);
      const currency = parseCurrency(req.body?.currency);
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
      const responsibleEmployeeId = req.body?.responsibleEmployeeId
        ? Number(req.body.responsibleEmployeeId)
        : dbUser.id;

      if (!Number.isInteger(clientId) || clientId <= 0) {
        res.status(400).json({ error: 'Please select a valid client.' });
        return;
      }
      if (!description || !paymentDeadline || !debtAmount || !currency) {
        res.status(400).json({
          error: 'Description, positive debt amount, currency (USD/UZS), and payment deadline are required.',
        });
        return;
      }

      const [client] = await db.select().from(clients).where(eq(clients.id, clientId)).limit(1);
      if (!client) {
        res.status(404).json({ error: 'Selected client does not exist.' });
        return;
      }

      const latestRate = await getLatestExchangeRate();
      const exchangeRate = parsePositiveNumber(req.body?.exchangeRate) ?? latestRate.rate;
      const { amountUsd, amountUzs } = computeCurrencyAmounts(debtAmount, currency, exchangeRate);
      const { remainingAmount, status } = computeDebtStatus(debtAmount, 0, paymentDeadline);
      const refCode = makeRefCode('AR');

      const created = await db.transaction(async (tx) => {
        const [rec] = await tx
          .insert(receivables)
          .values({
            referenceCode: refCode,
            clientId: client.id,
            contactName: client.companyName || client.name,
            contactPhone: client.phone,
            description,
            transactionDate,
            debtAmount: debtAmount.toFixed(2),
            currency,
            exchangeRate: round4(exchangeRate).toFixed(4),
            amountUsd,
            amountUzs,
            paidAmount: '0.00',
            remainingAmount: remainingAmount.toFixed(2),
            paymentDeadline,
            status,
            responsibleEmployeeId,
            notes,
            createdById: dbUser.id,
          })
          .returning();

        await tx.insert(transactions).values({
          referenceCode: `TX-${refCode}`,
          type: 'receivable_created',
          direction: 'neutral',
          date: transactionDate,
          amount: debtAmount.toFixed(2),
          currency,
          exchangeRate: round4(exchangeRate).toFixed(4),
          amountUsd,
          amountUzs,
          category: 'Accounts Receivable',
          description,
          paymentMethod: 'Invoice',
          counterpartyName: client.companyName || client.name,
          clientId: client.id,
          receivableId: rec.id,
          responsibleEmployeeId,
          createdById: dbUser.id,
        });

        return rec;
      });

      await writeAuditLog({
        user: dbUser,
        action: 'create',
        entityType: 'receivable',
        entityId: created.id,
        summary: `Registered receivable ${created.referenceCode} (${created.debtAmount} ${created.currency}) for ${created.contactName}`,
        newData: created,
      });

      await syncDeadlineNotifications();
      res.status(201).json({ receivable: created });
    } catch (error) {
      console.error('Create receivable error:', error);
      res.status(500).json({ error: sanitizeErrorMessage(error, 'Failed to register receivable.') });
    }
  },
);

app.post(
  '/api/receivables/:id/payments',
  requireAuth,
  requirePermission(PERMISSIONS.PAYMENTS_RECORD),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const id = Number(req.params.id);
      const amount = parsePositiveNumber(req.body?.amount);
      const paymentDate = isValidIsoDate(req.body?.paymentDate)
        ? req.body.paymentDate
        : todayIsoDate();
      const paymentMethod =
        typeof req.body?.paymentMethod === 'string' && req.body.paymentMethod.trim()
          ? req.body.paymentMethod.trim()
          : 'Bank Transfer';
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

      if (!Number.isInteger(id) || id <= 0 || !amount) {
        res.status(400).json({ error: 'Valid receivable ID and positive payment amount required.' });
        return;
      }

      const result = await db.transaction(async (tx) => {
        const [rec] = await tx.select().from(receivables).where(eq(receivables.id, id)).limit(1);
        if (!rec) {
          throw new Error('Receivable record not found.');
        }

        const latestRate = await getLatestExchangeRate();
        const paymentCurrency = parseCurrency(req.body?.currency) ?? (rec.currency as CurrencyCode);
        const exchangeRate = parsePositiveNumber(req.body?.exchangeRate) ?? latestRate.rate;

        // Credit amount in the debt's native currency
        let creditInDebtCurrency = amount;
        if (paymentCurrency !== rec.currency) {
          creditInDebtCurrency =
            rec.currency === 'USD' ? round2(amount / exchangeRate) : round2(amount * exchangeRate);
        }

        const currentPaid = Number(rec.paidAmount);
        const totalDebt = Number(rec.debtAmount);
        const currentRemaining = round2(totalDebt - currentPaid);

        if (currentRemaining <= 0.005) {
          throw new Error('This receivable is already fully paid.');
        }
        if (creditInDebtCurrency > currentRemaining + 0.05) {
          throw new Error(
            `Payment exceeds remaining balance (${currentRemaining.toFixed(2)} ${rec.currency}).`,
          );
        }

        const clampedCredit = Math.min(creditInDebtCurrency, currentRemaining);
        const newPaid = round2(currentPaid + clampedCredit);
        const { remainingAmount, status } = computeDebtStatus(
          totalDebt,
          newPaid,
          rec.paymentDeadline,
        );

        const { amountUsd, amountUzs } = computeCurrencyAmounts(
          amount,
          paymentCurrency,
          exchangeRate,
        );
        const pmtRef = makeRefCode('PMT');

        const [pmt] = await tx
          .insert(payments)
          .values({
            referenceCode: pmtRef,
            debtType: 'receivable',
            receivableId: rec.id,
            paymentDate,
            amount: amount.toFixed(2),
            currency: paymentCurrency,
            exchangeRate: round4(exchangeRate).toFixed(4),
            amountUsd,
            amountUzs,
            paymentMethod,
            notes,
            recordedById: dbUser.id,
          })
          .returning();

        const [updatedRec] = await tx
          .update(receivables)
          .set({
            paidAmount: newPaid.toFixed(2),
            remainingAmount: remainingAmount.toFixed(2),
            status,
            updatedAt: new Date(),
          })
          .where(eq(receivables.id, rec.id))
          .returning();

        await tx.insert(transactions).values({
          referenceCode: `TX-${pmtRef}`,
          type: 'receivable_payment',
          direction: 'inflow',
          date: paymentDate,
          amount: amount.toFixed(2),
          currency: paymentCurrency,
          exchangeRate: round4(exchangeRate).toFixed(4),
          amountUsd,
          amountUzs,
          category: 'Receivable Collection',
          description: `Payment for ${rec.referenceCode}: ${rec.description}`,
          paymentMethod,
          counterpartyName: rec.contactName,
          clientId: rec.clientId,
          receivableId: rec.id,
          paymentId: pmt.id,
          responsibleEmployeeId: rec.responsibleEmployeeId ?? dbUser.id,
          createdById: dbUser.id,
        });

        return { previous: rec, updated: updatedRec, payment: pmt };
      });

      await writeAuditLog({
        user: dbUser,
        action: 'payment',
        entityType: 'receivable',
        entityId: id,
        summary: `Recorded payment ${result.payment.referenceCode} of ${result.payment.amount} ${result.payment.currency} on ${result.updated.referenceCode}. Remaining: ${result.updated.remainingAmount} ${result.updated.currency}`,
        previousData: {
          paidAmount: result.previous.paidAmount,
          remainingAmount: result.previous.remainingAmount,
          status: result.previous.status,
        },
        newData: {
          paidAmount: result.updated.paidAmount,
          remainingAmount: result.updated.remainingAmount,
          status: result.updated.status,
          paymentId: result.payment.id,
        },
      });

      res.status(201).json({
        receivable: result.updated,
        payment: result.payment,
      });
    } catch (error) {
      console.error('Receivable payment error:', error);
      const msg = sanitizeErrorMessage(error, 'Failed to record payment.');
      res.status(400).json({ error: msg });
    }
  },
);

// Accounts Payable
app.get(
  '/api/payables',
  requireAuth,
  requirePermission(PERMISSIONS.PAYABLES_VIEW),
  async (_req: AuthRequest, res) => {
    try {
      const today = todayIsoDate();
      const rows = await db.select().from(payables).orderBy(desc(payables.id));
      const allPayments = await db
        .select()
        .from(payments)
        .where(eq(payments.debtType, 'payable'))
        .orderBy(desc(payments.paymentDate), desc(payments.id));
      const allDocs = await db
        .select({
          id: attachments.id,
          entityId: attachments.entityId,
          fileName: attachments.fileName,
          mimeType: attachments.mimeType,
          fileSize: attachments.fileSize,
          createdAt: attachments.createdAt,
        })
        .from(attachments)
        .where(eq(attachments.entityType, 'payable'));

      const enriched = rows.map((p) => {
        const computed = computeDebtStatus(
          Number(p.debtAmount),
          Number(p.paidAmount),
          p.paymentDeadline,
          today,
        );
        return {
          ...p,
          status: computed.status,
          remainingAmount: computed.remainingAmount.toFixed(2),
          payments: allPayments.filter((pm) => pm.payableId === p.id),
          attachments: allDocs.filter((a) => a.entityId === p.id),
        };
      });

      res.json({ payables: enriched });
    } catch (error) {
      console.error('Payables fetch error:', error);
      res.status(500).json({ error: 'Failed to fetch accounts payable.' });
    }
  },
);

app.post(
  '/api/payables',
  requireAuth,
  requirePermission(PERMISSIONS.PAYABLES_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const supplierId = Number(req.body?.supplierId);
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const transactionDate = isValidIsoDate(req.body?.transactionDate)
        ? req.body.transactionDate
        : todayIsoDate();
      const paymentDeadline = isValidIsoDate(req.body?.paymentDeadline)
        ? req.body.paymentDeadline
        : '';
      const debtAmount = parsePositiveNumber(req.body?.debtAmount);
      const currency = parseCurrency(req.body?.currency);
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
      const responsibleEmployeeId = req.body?.responsibleEmployeeId
        ? Number(req.body.responsibleEmployeeId)
        : dbUser.id;

      if (!Number.isInteger(supplierId) || supplierId <= 0) {
        res.status(400).json({ error: 'Please select a valid supplier.' });
        return;
      }
      if (!description || !paymentDeadline || !debtAmount || !currency) {
        res.status(400).json({
          error: 'Description, positive amount, currency (USD/UZS), and deadline are required.',
        });
        return;
      }

      const [supplier] = await db
        .select()
        .from(suppliers)
        .where(eq(suppliers.id, supplierId))
        .limit(1);
      if (!supplier) {
        res.status(404).json({ error: 'Selected supplier does not exist.' });
        return;
      }

      const latestRate = await getLatestExchangeRate();
      const exchangeRate = parsePositiveNumber(req.body?.exchangeRate) ?? latestRate.rate;
      const { amountUsd, amountUzs } = computeCurrencyAmounts(debtAmount, currency, exchangeRate);
      const { remainingAmount, status } = computeDebtStatus(debtAmount, 0, paymentDeadline);
      const refCode = makeRefCode('AP');

      const created = await db.transaction(async (tx) => {
        const [pay] = await tx
          .insert(payables)
          .values({
            referenceCode: refCode,
            supplierId: supplier.id,
            contactName: supplier.companyName || supplier.name,
            contactPhone: supplier.phone,
            description,
            transactionDate,
            debtAmount: debtAmount.toFixed(2),
            currency,
            exchangeRate: round4(exchangeRate).toFixed(4),
            amountUsd,
            amountUzs,
            paidAmount: '0.00',
            remainingAmount: remainingAmount.toFixed(2),
            paymentDeadline,
            status,
            responsibleEmployeeId,
            notes,
            createdById: dbUser.id,
          })
          .returning();

        await tx.insert(transactions).values({
          referenceCode: `TX-${refCode}`,
          type: 'payable_created',
          direction: 'neutral',
          date: transactionDate,
          amount: debtAmount.toFixed(2),
          currency,
          exchangeRate: round4(exchangeRate).toFixed(4),
          amountUsd,
          amountUzs,
          category: 'Accounts Payable',
          description,
          paymentMethod: 'Vendor Invoice',
          counterpartyName: supplier.companyName || supplier.name,
          supplierId: supplier.id,
          payableId: pay.id,
          responsibleEmployeeId,
          createdById: dbUser.id,
        });

        return pay;
      });

      await writeAuditLog({
        user: dbUser,
        action: 'create',
        entityType: 'payable',
        entityId: created.id,
        summary: `Registered payable ${created.referenceCode} (${created.debtAmount} ${created.currency}) to ${created.contactName}`,
        newData: created,
      });

      await syncDeadlineNotifications();
      res.status(201).json({ payable: created });
    } catch (error) {
      console.error('Create payable error:', error);
      res.status(500).json({ error: sanitizeErrorMessage(error, 'Failed to register payable.') });
    }
  },
);

app.post(
  '/api/payables/:id/payments',
  requireAuth,
  requirePermission(PERMISSIONS.PAYMENTS_RECORD),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const id = Number(req.params.id);
      const amount = parsePositiveNumber(req.body?.amount);
      const paymentDate = isValidIsoDate(req.body?.paymentDate)
        ? req.body.paymentDate
        : todayIsoDate();
      const paymentMethod =
        typeof req.body?.paymentMethod === 'string' && req.body.paymentMethod.trim()
          ? req.body.paymentMethod.trim()
          : 'Corporate Treasury Wire';
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

      if (!Number.isInteger(id) || id <= 0 || !amount) {
        res.status(400).json({ error: 'Valid payable ID and positive payment amount required.' });
        return;
      }

      const result = await db.transaction(async (tx) => {
        const [pay] = await tx.select().from(payables).where(eq(payables.id, id)).limit(1);
        if (!pay) {
          throw new Error('Payable record not found.');
        }

        const latestRate = await getLatestExchangeRate();
        const paymentCurrency = parseCurrency(req.body?.currency) ?? (pay.currency as CurrencyCode);
        const exchangeRate = parsePositiveNumber(req.body?.exchangeRate) ?? latestRate.rate;

        let creditInDebtCurrency = amount;
        if (paymentCurrency !== pay.currency) {
          creditInDebtCurrency =
            pay.currency === 'USD' ? round2(amount / exchangeRate) : round2(amount * exchangeRate);
        }

        const currentPaid = Number(pay.paidAmount);
        const totalDebt = Number(pay.debtAmount);
        const currentRemaining = round2(totalDebt - currentPaid);

        if (currentRemaining <= 0.005) {
          throw new Error('This payable is already settled in full.');
        }
        if (creditInDebtCurrency > currentRemaining + 0.05) {
          throw new Error(
            `Payment exceeds remaining balance (${currentRemaining.toFixed(2)} ${pay.currency}).`,
          );
        }

        const clampedCredit = Math.min(creditInDebtCurrency, currentRemaining);
        const newPaid = round2(currentPaid + clampedCredit);
        const { remainingAmount, status } = computeDebtStatus(
          totalDebt,
          newPaid,
          pay.paymentDeadline,
        );

        const { amountUsd, amountUzs } = computeCurrencyAmounts(
          amount,
          paymentCurrency,
          exchangeRate,
        );
        const pmtRef = makeRefCode('PMT');

        const [pmt] = await tx
          .insert(payments)
          .values({
            referenceCode: pmtRef,
            debtType: 'payable',
            payableId: pay.id,
            paymentDate,
            amount: amount.toFixed(2),
            currency: paymentCurrency,
            exchangeRate: round4(exchangeRate).toFixed(4),
            amountUsd,
            amountUzs,
            paymentMethod,
            notes,
            recordedById: dbUser.id,
          })
          .returning();

        const [updatedPay] = await tx
          .update(payables)
          .set({
            paidAmount: newPaid.toFixed(2),
            remainingAmount: remainingAmount.toFixed(2),
            status,
            updatedAt: new Date(),
          })
          .where(eq(payables.id, pay.id))
          .returning();

        await tx.insert(transactions).values({
          referenceCode: `TX-${pmtRef}`,
          type: 'payable_payment',
          direction: 'outflow',
          date: paymentDate,
          amount: amount.toFixed(2),
          currency: paymentCurrency,
          exchangeRate: round4(exchangeRate).toFixed(4),
          amountUsd,
          amountUzs,
          category: 'Payable Settlement',
          description: `Vendor payment for ${pay.referenceCode}: ${pay.description}`,
          paymentMethod,
          counterpartyName: pay.contactName,
          supplierId: pay.supplierId,
          payableId: pay.id,
          paymentId: pmt.id,
          responsibleEmployeeId: pay.responsibleEmployeeId ?? dbUser.id,
          createdById: dbUser.id,
        });

        return { previous: pay, updated: updatedPay, payment: pmt };
      });

      await writeAuditLog({
        user: dbUser,
        action: 'payment',
        entityType: 'payable',
        entityId: id,
        summary: `Recorded vendor payment ${result.payment.referenceCode} of ${result.payment.amount} ${result.payment.currency} on ${result.updated.referenceCode}. Remaining: ${result.updated.remainingAmount} ${result.updated.currency}`,
        previousData: {
          paidAmount: result.previous.paidAmount,
          remainingAmount: result.previous.remainingAmount,
          status: result.previous.status,
        },
        newData: {
          paidAmount: result.updated.paidAmount,
          remainingAmount: result.updated.remainingAmount,
          status: result.updated.status,
          paymentId: result.payment.id,
        },
      });

      res.status(201).json({ payable: result.updated, payment: result.payment });
    } catch (error) {
      console.error('Payable payment error:', error);
      res.status(400).json({ error: sanitizeErrorMessage(error, 'Failed to record payment.') });
    }
  },
);

// Income Module
app.get(
  '/api/income',
  requireAuth,
  requirePermission(PERMISSIONS.INCOME_VIEW),
  async (_req: AuthRequest, res) => {
    try {
      const rows = await db.select().from(income).orderBy(desc(income.date), desc(income.id));
      const allClients = await db.select().from(clients);
      const docs = await db
        .select({
          id: attachments.id,
          entityId: attachments.entityId,
          fileName: attachments.fileName,
          mimeType: attachments.mimeType,
          fileSize: attachments.fileSize,
        })
        .from(attachments)
        .where(eq(attachments.entityType, 'income'));

      const enriched = rows.map((row) => ({
        ...row,
        clientName:
          allClients.find((c) => c.id === row.clientId)?.companyName ||
          allClients.find((c) => c.id === row.clientId)?.name ||
          'Direct Revenue',
        attachments: docs.filter((d) => d.entityId === row.id),
      }));

      res.json({ income: enriched });
    } catch (error) {
      console.error('Income fetch error:', error);
      res.status(500).json({ error: 'Failed to load income ledger.' });
    }
  },
);

app.post(
  '/api/income',
  requireAuth,
  requirePermission(PERMISSIONS.INCOME_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const date = isValidIsoDate(req.body?.date) ? req.body.date : todayIsoDate();
      const amount = parsePositiveNumber(req.body?.amount);
      const currency = parseCurrency(req.body?.currency);
      const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const paymentMethod =
        typeof req.body?.paymentMethod === 'string' && req.body.paymentMethod.trim()
          ? req.body.paymentMethod.trim()
          : 'Bank Transfer';
      const clientId = req.body?.clientId ? Number(req.body.clientId) : null;
      const responsibleEmployeeId = req.body?.responsibleEmployeeId
        ? Number(req.body.responsibleEmployeeId)
        : dbUser.id;
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

      if (!amount || !currency || !category || !description) {
        res.status(400).json({
          error: 'Amount, currency (USD/UZS), category, and description are required.',
        });
        return;
      }

      let counterpartyName = 'Direct Revenue';
      if (clientId) {
        const [cl] = await db.select().from(clients).where(eq(clients.id, clientId)).limit(1);
        if (cl) counterpartyName = cl.companyName || cl.name;
      }

      const latestRate = await getLatestExchangeRate();
      const exchangeRate = parsePositiveNumber(req.body?.exchangeRate) ?? latestRate.rate;
      const { amountUsd, amountUzs } = computeCurrencyAmounts(amount, currency, exchangeRate);
      const refCode = makeRefCode('INC');

      const created = await db.transaction(async (tx) => {
        const [inc] = await tx
          .insert(income)
          .values({
            referenceCode: refCode,
            date,
            amount: amount.toFixed(2),
            currency,
            exchangeRate: round4(exchangeRate).toFixed(4),
            amountUsd,
            amountUzs,
            category,
            description,
            paymentMethod,
            clientId,
            responsibleEmployeeId,
            notes,
            createdById: dbUser.id,
          })
          .returning();

        await tx.insert(transactions).values({
          referenceCode: `TX-${refCode}`,
          type: 'income',
          direction: 'inflow',
          date,
          amount: amount.toFixed(2),
          currency,
          exchangeRate: round4(exchangeRate).toFixed(4),
          amountUsd,
          amountUzs,
          category,
          description,
          paymentMethod,
          counterpartyName,
          clientId,
          incomeId: inc.id,
          responsibleEmployeeId,
          createdById: dbUser.id,
        });

        return inc;
      });

      await writeAuditLog({
        user: dbUser,
        action: 'create',
        entityType: 'income',
        entityId: created.id,
        summary: `Recorded income ${created.referenceCode}: ${created.amount} ${created.currency} (${created.category})`,
        newData: created,
      });

      res.status(201).json({ income: created });
    } catch (error) {
      console.error('Create income error:', error);
      res.status(500).json({ error: 'Failed to record income.' });
    }
  },
);

app.patch(
  '/api/income/:id',
  requireAuth,
  requirePermission(PERMISSIONS.INCOME_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const id = Number(req.params.id);
      const [existing] = await db.select().from(income).where(eq(income.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Income record not found.' });
        return;
      }

      const amount = parsePositiveNumber(req.body?.amount) ?? Number(existing.amount);
      const currency = parseCurrency(req.body?.currency) ?? (existing.currency as CurrencyCode);
      const exchangeRate =
        parsePositiveNumber(req.body?.exchangeRate) ?? Number(existing.exchangeRate);
      const date = isValidIsoDate(req.body?.date) ? req.body.date : existing.date;
      const category =
        typeof req.body?.category === 'string' && req.body.category.trim()
          ? req.body.category.trim()
          : existing.category;
      const description =
        typeof req.body?.description === 'string' && req.body.description.trim()
          ? req.body.description.trim()
          : existing.description;
      const paymentMethod =
        typeof req.body?.paymentMethod === 'string' && req.body.paymentMethod.trim()
          ? req.body.paymentMethod.trim()
          : existing.paymentMethod;
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : existing.notes;
      const { amountUsd, amountUzs } = computeCurrencyAmounts(amount, currency, exchangeRate);

      const updated = await db.transaction(async (tx) => {
        const [inc] = await tx
          .update(income)
          .set({
            date,
            amount: amount.toFixed(2),
            currency,
            exchangeRate: round4(exchangeRate).toFixed(4),
            amountUsd,
            amountUzs,
            category,
            description,
            paymentMethod,
            notes,
            isEdited: true,
            updatedAt: new Date(),
          })
          .where(eq(income.id, id))
          .returning();

        await tx
          .update(transactions)
          .set({
            date,
            amount: amount.toFixed(2),
            currency,
            exchangeRate: round4(exchangeRate).toFixed(4),
            amountUsd,
            amountUzs,
            category,
            description,
            paymentMethod,
          })
          .where(eq(transactions.incomeId, id));

        return inc;
      });

      await writeAuditLog({
        user: dbUser,
        action: 'update',
        entityType: 'income',
        entityId: id,
        summary: `Edited income ${updated.referenceCode} (audit trail preserved)`,
        previousData: existing,
        newData: updated,
      });

      res.json({ income: updated });
    } catch (error) {
      console.error('Update income error:', error);
      res.status(500).json({ error: 'Failed to update income.' });
    }
  },
);

// Expenses Module
app.get(
  '/api/expenses',
  requireAuth,
  requirePermission(PERMISSIONS.EXPENSES_VIEW),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const rows = await db.select().from(expenses).orderBy(desc(expenses.date), desc(expenses.id));
      const allSuppliers = await db.select().from(suppliers);
      const docs = await db
        .select({
          id: attachments.id,
          entityId: attachments.entityId,
          fileName: attachments.fileName,
          mimeType: attachments.mimeType,
          fileSize: attachments.fileSize,
        })
        .from(attachments)
        .where(eq(attachments.entityType, 'expense'));

      const scoped =
        dbUser.roleSlug === 'employee'
          ? rows.filter(
              (r) => r.responsibleEmployeeId === dbUser.id || r.createdById === dbUser.id,
            )
          : rows;

      const enriched = scoped.map((row) => ({
        ...row,
        supplierName:
          allSuppliers.find((s) => s.id === row.supplierId)?.companyName ||
          allSuppliers.find((s) => s.id === row.supplierId)?.name ||
          'General Operating Expense',
        attachments: docs.filter((d) => d.entityId === row.id),
      }));

      res.json({ expenses: enriched });
    } catch (error) {
      console.error('Expenses fetch error:', error);
      res.status(500).json({ error: 'Failed to load expenses.' });
    }
  },
);

app.post(
  '/api/expenses',
  requireAuth,
  requirePermission(PERMISSIONS.EXPENSES_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const date = isValidIsoDate(req.body?.date) ? req.body.date : todayIsoDate();
      const amount = parsePositiveNumber(req.body?.amount);
      const currency = parseCurrency(req.body?.currency);
      const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const paymentMethod =
        typeof req.body?.paymentMethod === 'string' && req.body.paymentMethod.trim()
          ? req.body.paymentMethod.trim()
          : 'Bank Transfer';
      const supplierId = req.body?.supplierId ? Number(req.body.supplierId) : null;
      const responsibleEmployeeId = req.body?.responsibleEmployeeId
        ? Number(req.body.responsibleEmployeeId)
        : dbUser.id;
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

      if (!amount || !currency || !category || !description) {
        res.status(400).json({
          error: 'Amount, currency (USD/UZS), category, and description are required.',
        });
        return;
      }

      let counterpartyName = 'General Operating Expense';
      if (supplierId) {
        const [sup] = await db
          .select()
          .from(suppliers)
          .where(eq(suppliers.id, supplierId))
          .limit(1);
        if (sup) counterpartyName = sup.companyName || sup.name;
      }

      const latestRate = await getLatestExchangeRate();
      const exchangeRate = parsePositiveNumber(req.body?.exchangeRate) ?? latestRate.rate;
      const { amountUsd, amountUzs } = computeCurrencyAmounts(amount, currency, exchangeRate);
      const refCode = makeRefCode('EXP');

      const created = await db.transaction(async (tx) => {
        const [exp] = await tx
          .insert(expenses)
          .values({
            referenceCode: refCode,
            date,
            amount: amount.toFixed(2),
            currency,
            exchangeRate: round4(exchangeRate).toFixed(4),
            amountUsd,
            amountUzs,
            category,
            description,
            paymentMethod,
            supplierId,
            responsibleEmployeeId,
            notes,
            createdById: dbUser.id,
          })
          .returning();

        await tx.insert(transactions).values({
          referenceCode: `TX-${refCode}`,
          type: 'expense',
          direction: 'outflow',
          date,
          amount: amount.toFixed(2),
          currency,
          exchangeRate: round4(exchangeRate).toFixed(4),
          amountUsd,
          amountUzs,
          category,
          description,
          paymentMethod,
          counterpartyName,
          supplierId,
          expenseId: exp.id,
          responsibleEmployeeId,
          createdById: dbUser.id,
        });

        return exp;
      });

      await writeAuditLog({
        user: dbUser,
        action: 'create',
        entityType: 'expense',
        entityId: created.id,
        summary: `Recorded expense ${created.referenceCode}: ${created.amount} ${created.currency} (${created.category})`,
        newData: created,
      });

      res.status(201).json({ expense: created });
    } catch (error) {
      console.error('Create expense error:', error);
      res.status(500).json({ error: 'Failed to record expense.' });
    }
  },
);

app.patch(
  '/api/expenses/:id',
  requireAuth,
  requirePermission(PERMISSIONS.EXPENSES_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const id = Number(req.params.id);
      const [existing] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Expense record not found.' });
        return;
      }

      const amount = parsePositiveNumber(req.body?.amount) ?? Number(existing.amount);
      const currency = parseCurrency(req.body?.currency) ?? (existing.currency as CurrencyCode);
      const exchangeRate =
        parsePositiveNumber(req.body?.exchangeRate) ?? Number(existing.exchangeRate);
      const date = isValidIsoDate(req.body?.date) ? req.body.date : existing.date;
      const category =
        typeof req.body?.category === 'string' && req.body.category.trim()
          ? req.body.category.trim()
          : existing.category;
      const description =
        typeof req.body?.description === 'string' && req.body.description.trim()
          ? req.body.description.trim()
          : existing.description;
      const paymentMethod =
        typeof req.body?.paymentMethod === 'string' && req.body.paymentMethod.trim()
          ? req.body.paymentMethod.trim()
          : existing.paymentMethod;
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : existing.notes;
      const { amountUsd, amountUzs } = computeCurrencyAmounts(amount, currency, exchangeRate);

      const updated = await db.transaction(async (tx) => {
        const [exp] = await tx
          .update(expenses)
          .set({
            date,
            amount: amount.toFixed(2),
            currency,
            exchangeRate: round4(exchangeRate).toFixed(4),
            amountUsd,
            amountUzs,
            category,
            description,
            paymentMethod,
            notes,
            isEdited: true,
            updatedAt: new Date(),
          })
          .where(eq(expenses.id, id))
          .returning();

        await tx
          .update(transactions)
          .set({
            date,
            amount: amount.toFixed(2),
            currency,
            exchangeRate: round4(exchangeRate).toFixed(4),
            amountUsd,
            amountUzs,
            category,
            description,
            paymentMethod,
          })
          .where(eq(transactions.expenseId, id));

        return exp;
      });

      await writeAuditLog({
        user: dbUser,
        action: 'update',
        entityType: 'expense',
        entityId: id,
        summary: `Edited expense ${updated.referenceCode} (audit trail preserved)`,
        previousData: existing,
        newData: updated,
      });

      res.json({ expense: updated });
    } catch (error) {
      console.error('Update expense error:', error);
      res.status(500).json({ error: 'Failed to update expense.' });
    }
  },
);

// Global Transactions & Search
app.get(
  '/api/transactions',
  requireAuth,
  requirePermission(PERMISSIONS.DASHBOARD_VIEW),
  async (req: AuthRequest, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const currencyFilter = parseCurrency(req.query.currency);
      const typeFilter = typeof req.query.type === 'string' ? req.query.type : '';
      const fromDate = isValidIsoDate(req.query.from) ? req.query.from : '';
      const toDate = isValidIsoDate(req.query.to) ? req.query.to : '';

      const allTx = await db
        .select()
        .from(transactions)
        .orderBy(desc(transactions.date), desc(transactions.id));

      const filtered = allTx.filter((t) => {
        if (currencyFilter && t.currency !== currencyFilter) return false;
        if (typeFilter && t.type !== typeFilter) return false;
        if (fromDate && t.date < fromDate) return false;
        if (toDate && t.date > toDate) return false;
        if (q) {
          const hay = [
            t.referenceCode,
            t.counterpartyName,
            t.description,
            t.category,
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

      res.json({ transactions: filtered });
    } catch (error) {
      console.error('Transactions search error:', error);
      res.status(500).json({ error: 'Failed to query transactions.' });
    }
  },
);

// Currency & Exchange Rates
app.get(
  '/api/exchange-rates',
  requireAuth,
  requirePermission(PERMISSIONS.CURRENCIES_VIEW),
  async (_req: AuthRequest, res) => {
    try {
      const rates = await db
        .select()
        .from(exchangeRates)
        .orderBy(desc(exchangeRates.effectiveDate), desc(exchangeRates.id));
      const latest = await getLatestExchangeRate();
      res.json({ rates, latest });
    } catch (error) {
      console.error('Exchange rates fetch error:', error);
      res.status(500).json({ error: 'Failed to load exchange rates.' });
    }
  },
);

app.post(
  '/api/exchange-rates',
  requireAuth,
  requirePermission(PERMISSIONS.CURRENCIES_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const rate = parsePositiveNumber(req.body?.rate);
      const effectiveDate = isValidIsoDate(req.body?.effectiveDate)
        ? req.body.effectiveDate
        : todayIsoDate();
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : 'Manual treasury update';

      if (!rate || rate < 1000 || rate > 100000) {
        res.status(400).json({ error: 'Enter a valid USD/UZS rate (1,000 – 100,000).' });
        return;
      }

      const [created] = await db
        .insert(exchangeRates)
        .values({
          baseCurrency: 'USD',
          quoteCurrency: 'UZS',
          rate: round4(rate).toFixed(4),
          source: 'Manual Treasury Entry',
          effectiveDate,
          notes,
          recordedById: dbUser.id,
        })
        .returning();

      await db
        .update(companySettings)
        .set({ manualUsdUzsRate: round4(rate).toFixed(4), updatedAt: new Date() });

      await writeAuditLog({
        user: dbUser,
        action: 'create',
        entityType: 'exchange_rate',
        entityId: created.id,
        summary: `Updated USD/UZS rate to ${created.rate} effective ${effectiveDate}`,
        newData: created,
      });

      res.status(201).json({ exchangeRate: created });
    } catch (error) {
      console.error('Create exchange rate error:', error);
      res.status(500).json({ error: 'Failed to save exchange rate.' });
    }
  },
);

app.post(
  '/api/exchange-rates/sync',
  requireAuth,
  requirePermission(PERMISSIONS.CURRENCIES_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const live = await fetchLiveUsdUzsRate();
      const today = todayIsoDate();

      const [created] = await db
        .insert(exchangeRates)
        .values({
          baseCurrency: 'USD',
          quoteCurrency: 'UZS',
          rate: round4(live.rate).toFixed(4),
          source: live.source,
          effectiveDate: today,
          notes: live.fetchedLive
            ? 'Synced from live FX market feed'
            : 'Market feed unavailable; retained latest verified rate',
          recordedById: dbUser.id,
        })
        .returning();

      await writeAuditLog({
        user: dbUser,
        action: 'sync',
        entityType: 'exchange_rate',
        entityId: created.id,
        summary: `Synced USD/UZS rate: ${created.rate} (${live.source})`,
        newData: created,
      });

      res.json({ exchangeRate: created, fetchedLive: live.fetchedLive });
    } catch (error) {
      console.error('Sync exchange rate error:', error);
      res.status(500).json({ error: 'Failed to sync live USD/UZS rate.' });
    }
  },
);

// Notifications & Reminders
app.get(
  '/api/notifications',
  requireAuth,
  requirePermission(PERMISSIONS.NOTIFICATIONS_VIEW),
  async (_req: AuthRequest, res) => {
    try {
      const list = await db
        .select()
        .from(notifications)
        .orderBy(desc(notifications.createdAt), desc(notifications.id));
      res.json({ notifications: list });
    } catch (error) {
      console.error('Notifications fetch error:', error);
      res.status(500).json({ error: 'Failed to load notifications.' });
    }
  },
);

app.post(
  '/api/notifications/run-check',
  requireAuth,
  requirePermission(PERMISSIONS.NOTIFICATIONS_VIEW),
  async (_req: AuthRequest, res) => {
    try {
      const result = await syncDeadlineNotifications();
      const list = await db
        .select()
        .from(notifications)
        .orderBy(desc(notifications.createdAt), desc(notifications.id));
      res.json({ createdCount: result.createdCount, notifications: list });
    } catch (error) {
      console.error('Run notification check error:', error);
      res.status(500).json({ error: 'Failed to run deadline check.' });
    }
  },
);

app.patch(
  '/api/notifications/:id/read',
  requireAuth,
  requirePermission(PERMISSIONS.NOTIFICATIONS_VIEW),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const [updated] = await db
        .update(notifications)
        .set({ isRead: true })
        .where(eq(notifications.id, id))
        .returning();
      res.json({ notification: updated });
    } catch (error) {
      console.error('Mark notification read error:', error);
      res.status(500).json({ error: 'Failed to update notification.' });
    }
  },
);

app.post(
  '/api/notifications/mark-all-read',
  requireAuth,
  requirePermission(PERMISSIONS.NOTIFICATIONS_VIEW),
  async (_req: AuthRequest, res) => {
    try {
      await db.update(notifications).set({ isRead: true });
      res.json({ ok: true });
    } catch (error) {
      console.error('Mark all notifications read error:', error);
      res.status(500).json({ error: 'Failed to mark notifications as read.' });
    }
  },
);

app.post(
  '/api/notifications/test-telegram',
  requireAuth,
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const [settingsRow] = await db.select().from(companySettings).limit(1);
      const chatId =
        (typeof req.body?.chatId === 'string' && req.body.chatId.trim()) ||
        settingsRow?.telegramChatId ||
        process.env['TELEGRAM_CHAT_ID'] ||
        '';
      if (!process.env['TELEGRAM_BOT_TOKEN']) {
        res.status(400).json({
          error:
            'TELEGRAM_BOT_TOKEN is not configured in server secrets. Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in Settings -> Secrets.',
        });
        return;
      }
      if (!chatId) {
        res.status(400).json({ error: 'Please specify a Telegram Chat ID first.' });
        return;
      }
      const ok = await sendTelegramMessage(
        chatId,
        '<b>FINCORE Enterprise</b>\nTelegram automatic deadline alert test succeeded.',
      );
      if (!ok) {
        res.status(502).json({ error: 'Telegram API rejected the test message. Verify bot token and chat ID.' });
        return;
      }
      res.json({ ok: true, message: 'Test alert delivered to Telegram.' });
    } catch (error) {
      console.error('Telegram test error:', error);
      res.status(500).json({ error: 'Telegram test dispatch failed.' });
    }
  },
);

// Attachments (Receipts & Contracts)
app.get('/api/attachments/:entityType/:entityId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const entityType = req.params.entityType;
    const entityId = Number(req.params.entityId);
    const list = await db
      .select()
      .from(attachments)
      .where(and(eq(attachments.entityType, entityType), eq(attachments.entityId, entityId)))
      .orderBy(desc(attachments.id));
    res.json({ attachments: list });
  } catch (error) {
    console.error('Attachments load error:', error);
    res.status(500).json({ error: 'Failed to load attachments.' });
  }
});

app.post('/api/attachments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const entityType = typeof req.body?.entityType === 'string' ? req.body.entityType : '';
    const entityId = Number(req.body?.entityId);
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : '';
    const fileSize = Number(req.body?.fileSize ?? 0);
    const fileDataUrl = typeof req.body?.fileDataUrl === 'string' ? req.body.fileDataUrl : '';

    const allowedEntities = ['receivable', 'payable', 'income', 'expense', 'client', 'supplier'];
    if (!allowedEntities.includes(entityType) || !Number.isInteger(entityId) || entityId <= 0) {
      res.status(400).json({ error: 'Invalid attachment target.' });
      return;
    }
    if (!fileName || !fileDataUrl.startsWith('data:') || fileSize > 2_500_000) {
      res.status(400).json({ error: 'Valid file under 2.5 MB is required.' });
      return;
    }

    const [created] = await db
      .insert(attachments)
      .values({
        entityType,
        entityId,
        fileName,
        mimeType: mimeType || 'application/octet-stream',
        fileSize,
        fileDataUrl,
        uploadedById: dbUser.id,
      })
      .returning();

    await writeAuditLog({
      user: dbUser,
      action: 'create',
      entityType: 'attachment',
      entityId: created.id,
      summary: `Uploaded attachment "${fileName}" to ${entityType} #${entityId}`,
    });

    res.status(201).json({ attachment: created });
  } catch (error) {
    console.error('Upload attachment error:', error);
    res.status(500).json({ error: 'Failed to save attachment.' });
  }
});

// Reporting Center (14 Reports, Preserves Historical Exchange Rates)
app.get(
  '/api/reports',
  requireAuth,
  requirePermission(PERMISSIONS.REPORTS_VIEW),
  async (req: AuthRequest, res) => {
    try {
      const today = todayIsoDate();
      const reportType =
        typeof req.query.type === 'string' ? req.query.type : 'monthly';
      let fromDate = isValidIsoDate(req.query.from) ? req.query.from : '';
      let toDate = isValidIsoDate(req.query.to) ? req.query.to : today;

      if (!fromDate) {
        if (reportType === 'daily') fromDate = today;
        else if (reportType === 'weekly') fromDate = addDaysIsoDate(today, -7);
        else if (reportType === 'monthly') fromDate = `${today.slice(0, 7)}-01`;
        else if (reportType === 'annual') fromDate = `${today.slice(0, 4)}-01-01`;
        else fromDate = addDaysIsoDate(today, -365);
      }

      const [allTx, allRec, allPay, allLogs, allUsers] = await Promise.all([
        db.select().from(transactions).orderBy(desc(transactions.date), desc(transactions.id)),
        db.select().from(receivables).orderBy(desc(receivables.transactionDate)),
        db.select().from(payables).orderBy(desc(payables.transactionDate)),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(250),
        db.select().from(users),
      ]);

      const txInRange = allTx.filter((t) => t.date >= fromDate && t.date <= toDate);

      let rows: Array<Record<string, unknown>> = [];
      let summary = {
        totalInflowUsd: 0,
        totalOutflowUsd: 0,
        netUsd: 0,
        totalInflowUzs: 0,
        totalOutflowUzs: 0,
        netUzs: 0,
        recordCount: 0,
      };

      const summarizeTx = (list: typeof txInRange) => {
        for (const t of list) {
          if (t.direction === 'inflow') {
            summary.totalInflowUsd += Number(t.amountUsd);
            summary.totalInflowUzs += Number(t.amountUzs);
          } else if (t.direction === 'outflow') {
            summary.totalOutflowUsd += Number(t.amountUsd);
            summary.totalOutflowUzs += Number(t.amountUzs);
          }
        }
        summary.totalInflowUsd = round2(summary.totalInflowUsd);
        summary.totalOutflowUsd = round2(summary.totalOutflowUsd);
        summary.netUsd = round2(summary.totalInflowUsd - summary.totalOutflowUsd);
        summary.totalInflowUzs = round2(summary.totalInflowUzs);
        summary.totalOutflowUzs = round2(summary.totalOutflowUzs);
        summary.netUzs = round2(summary.totalInflowUzs - summary.totalOutflowUzs);
        summary.recordCount = list.length;
      };

      if (['daily', 'weekly', 'monthly', 'annual', 'pnl', 'cash_flow'].includes(reportType)) {
        const list = txInRange.filter((t) => t.direction !== 'neutral');
        summarizeTx(list);
        rows = list.map((t) => ({
          referenceCode: t.referenceCode,
          date: t.date,
          type: t.type,
          direction: t.direction,
          category: t.category,
          counterparty: t.counterpartyName,
          description: t.description,
          originalAmount: `${Number(t.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })} ${t.currency}`,
          lockedRate: Number(t.exchangeRate),
          amountUsd: Number(t.amountUsd),
          amountUzs: Number(t.amountUzs),
          paymentMethod: t.paymentMethod,
        }));
      } else if (reportType === 'income') {
        const list = txInRange.filter((t) => t.direction === 'inflow');
        summarizeTx(list);
        rows = list.map((t) => ({
          referenceCode: t.referenceCode,
          date: t.date,
          category: t.category,
          counterparty: t.counterpartyName,
          description: t.description,
          originalAmount: `${Number(t.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })} ${t.currency}`,
          lockedRate: Number(t.exchangeRate),
          amountUsd: Number(t.amountUsd),
          amountUzs: Number(t.amountUzs),
        }));
      } else if (reportType === 'expense') {
        const list = txInRange.filter((t) => t.direction === 'outflow');
        summarizeTx(list);
        rows = list.map((t) => ({
          referenceCode: t.referenceCode,
          date: t.date,
          category: t.category,
          counterparty: t.counterpartyName,
          description: t.description,
          originalAmount: `${Number(t.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })} ${t.currency}`,
          lockedRate: Number(t.exchangeRate),
          amountUsd: Number(t.amountUsd),
          amountUzs: Number(t.amountUzs),
        }));
      } else if (reportType === 'usd' || reportType === 'uzs') {
        const targetCur = reportType.toUpperCase();
        const list = txInRange.filter(
          (t) => t.currency === targetCur && t.direction !== 'neutral',
        );
        summarizeTx(list);
        rows = list.map((t) => ({
          referenceCode: t.referenceCode,
          date: t.date,
          direction: t.direction,
          category: t.category,
          counterparty: t.counterpartyName,
          description: t.description,
          originalAmount: `${Number(t.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })} ${t.currency}`,
          lockedRate: Number(t.exchangeRate),
          amountUsd: Number(t.amountUsd),
          amountUzs: Number(t.amountUzs),
        }));
      } else if (reportType === 'receivables') {
        const list = allRec.filter(
          (r) => r.transactionDate >= fromDate && r.transactionDate <= toDate,
        );
        rows = list.map((r) => {
          const st = computeDebtStatus(
            Number(r.debtAmount),
            Number(r.paidAmount),
            r.paymentDeadline,
            today,
          );
          const remConv = computeCurrencyAmounts(
            st.remainingAmount,
            r.currency as CurrencyCode,
            Number(r.exchangeRate),
          );
          summary.totalInflowUsd += Number(remConv.amountUsd);
          summary.totalInflowUzs += Number(remConv.amountUzs);
          return {
            referenceCode: r.referenceCode,
            date: r.transactionDate,
            deadline: r.paymentDeadline,
            client: r.contactName,
            description: r.description,
            currency: r.currency,
            debtAmount: Number(r.debtAmount),
            paidAmount: Number(r.paidAmount),
            remainingAmount: st.remainingAmount,
            lockedRate: Number(r.exchangeRate),
            status: st.status,
          };
        });
        summary.recordCount = rows.length;
        summary.totalInflowUsd = round2(summary.totalInflowUsd);
        summary.totalInflowUzs = round2(summary.totalInflowUzs);
      } else if (reportType === 'payables') {
        const list = allPay.filter(
          (p) => p.transactionDate >= fromDate && p.transactionDate <= toDate,
        );
        rows = list.map((p) => {
          const st = computeDebtStatus(
            Number(p.debtAmount),
            Number(p.paidAmount),
            p.paymentDeadline,
            today,
          );
          const remConv = computeCurrencyAmounts(
            st.remainingAmount,
            p.currency as CurrencyCode,
            Number(p.exchangeRate),
          );
          summary.totalOutflowUsd += Number(remConv.amountUsd);
          summary.totalOutflowUzs += Number(remConv.amountUzs);
          return {
            referenceCode: p.referenceCode,
            date: p.transactionDate,
            deadline: p.paymentDeadline,
            supplier: p.contactName,
            description: p.description,
            currency: p.currency,
            debtAmount: Number(p.debtAmount),
            paidAmount: Number(p.paidAmount),
            remainingAmount: st.remainingAmount,
            lockedRate: Number(p.exchangeRate),
            status: st.status,
          };
        });
        summary.recordCount = rows.length;
        summary.totalOutflowUsd = round2(summary.totalOutflowUsd);
        summary.totalOutflowUzs = round2(summary.totalOutflowUzs);
      } else if (reportType === 'overdue') {
        const overdueRec = allRec
          .map((r) => ({
            type: 'Receivable',
            row: r,
            st: computeDebtStatus(
              Number(r.debtAmount),
              Number(r.paidAmount),
              r.paymentDeadline,
              today,
            ),
          }))
          .filter((x) => x.st.status === 'overdue');

        const overduePay = allPay
          .map((p) => ({
            type: 'Payable',
            row: p,
            st: computeDebtStatus(
              Number(p.debtAmount),
              Number(p.paidAmount),
              p.paymentDeadline,
              today,
            ),
          }))
          .filter((x) => x.st.status === 'overdue');

        rows = [...overdueRec, ...overduePay].map((x) => {
          const conv = computeCurrencyAmounts(
            x.st.remainingAmount,
            x.row.currency as CurrencyCode,
            Number(x.row.exchangeRate),
          );
          if (x.type === 'Receivable') {
            summary.totalInflowUsd += Number(conv.amountUsd);
          } else {
            summary.totalOutflowUsd += Number(conv.amountUsd);
          }
          return {
            referenceCode: x.row.referenceCode,
            debtType: x.type,
            counterparty: x.row.contactName,
            phone: x.row.contactPhone,
            deadline: x.row.paymentDeadline,
            currency: x.row.currency,
            remainingAmount: x.st.remainingAmount,
            amountUsd: Number(conv.amountUsd),
            status: 'overdue',
          };
        });
        summary.recordCount = rows.length;
        summary.totalInflowUsd = round2(summary.totalInflowUsd);
        summary.totalOutflowUsd = round2(summary.totalOutflowUsd);
      } else if (reportType === 'employee_activity') {
        const grouped = new Map<
          string,
          { userName: string; role: string; actions: number; lastActionAt: string }
        >();
        for (const u of allUsers) {
          grouped.set(u.email, {
            userName: u.fullName,
            role: u.roleSlug,
            actions: 0,
            lastActionAt: '-',
          });
        }
        for (const log of allLogs) {
          const cur = grouped.get(log.userEmail) ?? {
            userName: log.userName,
            role: log.userRole,
            actions: 0,
            lastActionAt: '-',
          };
          cur.actions += 1;
          const ts = new Date(log.createdAt).toISOString().slice(0, 16).replace('T', ' ');
          if (cur.lastActionAt === '-' || ts > cur.lastActionAt) {
            cur.lastActionAt = ts;
          }
          grouped.set(log.userEmail, cur);
        }
        rows = Array.from(grouped.entries()).map(([email, v]) => ({
          email,
          ...v,
        }));
        summary.recordCount = rows.length;
      }

      res.json({
        reportType,
        fromDate,
        toDate,
        summary,
        rows,
      });
    } catch (error) {
      console.error('Report generation error:', error);
      res.status(500).json({ error: 'Failed to generate report.' });
    }
  },
);

// Audit Logs
app.get(
  '/api/audit-logs',
  requireAuth,
  requirePermission(PERMISSIONS.AUDIT_VIEW),
  async (_req: AuthRequest, res) => {
    try {
      const logs = await db
        .select()
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
        .limit(200);
      res.json({ logs });
    } catch (error) {
      console.error('Audit logs fetch error:', error);
      res.status(500).json({ error: 'Failed to fetch audit logs.' });
    }
  },
);

// User & Role Management
app.get(
  '/api/users',
  requireAuth,
  requirePermission(PERMISSIONS.USERS_MANAGE),
  async (_req: AuthRequest, res) => {
    try {
      const allUsers = await db
        .select({
          id: users.id,
          uid: users.uid,
          email: users.email,
          fullName: users.fullName,
          phone: users.phone,
          department: users.department,
          roleId: users.roleId,
          roleSlug: users.roleSlug,
          isActive: users.isActive,
          lastLoginAt: users.lastLoginAt,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        })
        .from(users)
        .orderBy(users.id);
      const allRoles = await db.select().from(roles).orderBy(roles.id);
      res.json({ users: allUsers, roles: allRoles });
    } catch (error) {
      console.error('Users fetch error:', error);
      res.status(500).json({ error: 'Failed to load user directory.' });
    }
  },
);

app.post(
  '/api/users',
  requireAuth,
  requirePermission(PERMISSIONS.USERS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const email =
        typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
      const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
      const department =
        typeof req.body?.department === 'string' ? req.body.department.trim() : 'Finance';
      const roleSlug = typeof req.body?.roleSlug === 'string' ? req.body.roleSlug : 'employee';
      const initialPassword = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !email.includes('@') || !fullName) {
        res.status(400).json({ error: 'Valid email address and full name are required.' });
        return;
      }
      if (initialPassword && initialPassword.length < 6) {
        res.status(400).json({ error: 'Initial password must be at least 6 characters.' });
        return;
      }

      const [roleRow] = await db.select().from(roles).where(eq(roles.slug, roleSlug)).limit(1);
      if (!roleRow) {
        res.status(400).json({ error: 'Invalid role selected.' });
        return;
      }

      const [created] = await db
        .insert(users)
        .values({
          uid: `invited_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          email,
          passwordHash: initialPassword ? hashPassword(initialPassword) : '',
          fullName,
          phone,
          department,
          roleId: roleRow.id,
          roleSlug: roleRow.slug,
          isActive: true,
        })
        .returning({
          id: users.id,
          uid: users.uid,
          email: users.email,
          fullName: users.fullName,
          phone: users.phone,
          department: users.department,
          roleId: users.roleId,
          roleSlug: users.roleSlug,
          isActive: users.isActive,
          lastLoginAt: users.lastLoginAt,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        });

      await writeAuditLog({
        user: dbUser,
        action: 'create',
        entityType: 'user',
        entityId: created.id,
        summary: `Provisioned team member ${created.email} with role ${roleRow.name}`,
        newData: created,
      });

      res.status(201).json({ user: created });
    } catch (error) {
      console.error('Create user error:', error);
      res.status(400).json({ error: 'Email is already registered or invalid input.' });
    }
  },
);

app.patch(
  '/api/users/:id',
  requireAuth,
  requirePermission(PERMISSIONS.USERS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const id = Number(req.params.id);
      const [existing] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      const nextRoleSlug =
        typeof req.body?.roleSlug === 'string' ? req.body.roleSlug : existing.roleSlug;
      const [roleRow] = await db.select().from(roles).where(eq(roles.slug, nextRoleSlug)).limit(1);
      if (!roleRow) {
        res.status(400).json({ error: 'Invalid role.' });
        return;
      }

      const isActive =
        typeof req.body?.isActive === 'boolean' ? req.body.isActive : existing.isActive;
      if (existing.id === dbUser.id && !isActive) {
        res.status(400).json({ error: 'You cannot deactivate your own Super Admin account.' });
        return;
      }

      const [updated] = await db
        .update(users)
        .set({
          fullName:
            typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : existing.fullName,
          phone: typeof req.body?.phone === 'string' ? req.body.phone.trim() : existing.phone,
          department:
            typeof req.body?.department === 'string'
              ? req.body.department.trim()
              : existing.department,
          roleId: roleRow.id,
          roleSlug: roleRow.slug,
          isActive,
          updatedAt: new Date(),
        })
        .where(eq(users.id, id))
        .returning({
          id: users.id,
          uid: users.uid,
          email: users.email,
          fullName: users.fullName,
          phone: users.phone,
          department: users.department,
          roleId: users.roleId,
          roleSlug: users.roleSlug,
          isActive: users.isActive,
          lastLoginAt: users.lastLoginAt,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        });

      await writeAuditLog({
        user: dbUser,
        action: 'update',
        entityType: 'user',
        entityId: id,
        summary: `Updated user ${updated.email} (Role: ${roleRow.name}, Active: ${updated.isActive})`,
        previousData: existing,
        newData: updated,
      });

      res.json({ user: updated });
    } catch (error) {
      console.error('Update user error:', error);
      res.status(500).json({ error: 'Failed to update user.' });
    }
  },
);

app.patch(
  '/api/roles/:id',
  requireAuth,
  requirePermission(PERMISSIONS.USERS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const id = Number(req.params.id);
      const [existing] = await db.select().from(roles).where(eq(roles.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Role not found.' });
        return;
      }
      if (existing.slug === 'super_admin') {
        res.status(400).json({ error: 'Super Admin role permissions cannot be restricted.' });
        return;
      }
      const permissions = Array.isArray(req.body?.permissions)
        ? req.body.permissions.filter((p: unknown): p is string => typeof p === 'string')
        : existing.permissions;

      const [updated] = await db
        .update(roles)
        .set({ permissions })
        .where(eq(roles.id, id))
        .returning();

      await writeAuditLog({
        user: dbUser,
        action: 'settings',
        entityType: 'role',
        entityId: id,
        summary: `Updated permissions matrix for role ${updated.name}`,
        previousData: existing.permissions,
        newData: updated.permissions,
      });

      res.json({ role: updated });
    } catch (error) {
      console.error('Role update error:', error);
      res.status(500).json({ error: 'Failed to update role permissions.' });
    }
  },
);

// Company Settings & Full Backup
app.get('/api/settings', requireAuth, async (_req: AuthRequest, res) => {
  try {
    const [settingsRow] = await db.select().from(companySettings).limit(1);
    res.json({
      settings: settingsRow ?? null,
      telegramBotTokenConfigured: Boolean(process.env['TELEGRAM_BOT_TOKEN']),
    });
  } catch (error) {
    console.error('Settings load error:', error);
    res.status(500).json({ error: 'Failed to load company settings.' });
  }
});

app.patch(
  '/api/settings',
  requireAuth,
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const [existing] = await db.select().from(companySettings).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Company settings not initialized.' });
        return;
      }

      const payload = {
        companyName:
          typeof req.body?.companyName === 'string' && req.body.companyName.trim()
            ? req.body.companyName.trim()
            : existing.companyName,
        legalName:
          typeof req.body?.legalName === 'string' ? req.body.legalName.trim() : existing.legalName,
        taxId: typeof req.body?.taxId === 'string' ? req.body.taxId.trim() : existing.taxId,
        phone: typeof req.body?.phone === 'string' ? req.body.phone.trim() : existing.phone,
        email: typeof req.body?.email === 'string' ? req.body.email.trim() : existing.email,
        address: typeof req.body?.address === 'string' ? req.body.address.trim() : existing.address,
        website: typeof req.body?.website === 'string' ? req.body.website.trim() : existing.website,
        logoDataUrl:
          typeof req.body?.logoDataUrl === 'string' ? req.body.logoDataUrl : existing.logoDataUrl,
        defaultCurrency:
          parseCurrency(req.body?.defaultCurrency) ?? existing.defaultCurrency,
        autoSyncExchangeRate:
          typeof req.body?.autoSyncExchangeRate === 'boolean'
            ? req.body.autoSyncExchangeRate
            : existing.autoSyncExchangeRate,
        manualUsdUzsRate:
          parsePositiveNumber(req.body?.manualUsdUzsRate)
            ? round4(Number(req.body.manualUsdUzsRate)).toFixed(4)
            : existing.manualUsdUzsRate,
        notify3DaysBefore:
          typeof req.body?.notify3DaysBefore === 'boolean'
            ? req.body.notify3DaysBefore
            : existing.notify3DaysBefore,
        notify2DaysBefore:
          typeof req.body?.notify2DaysBefore === 'boolean'
            ? req.body.notify2DaysBefore
            : existing.notify2DaysBefore,
        notify1DayBefore:
          typeof req.body?.notify1DayBefore === 'boolean'
            ? req.body.notify1DayBefore
            : existing.notify1DayBefore,
        notifyOnDeadline:
          typeof req.body?.notifyOnDeadline === 'boolean'
            ? req.body.notifyOnDeadline
            : existing.notifyOnDeadline,
        notifyOverdue:
          typeof req.body?.notifyOverdue === 'boolean'
            ? req.body.notifyOverdue
            : existing.notifyOverdue,
        telegramEnabled:
          typeof req.body?.telegramEnabled === 'boolean'
            ? req.body.telegramEnabled
            : existing.telegramEnabled,
        telegramBotUsername:
          typeof req.body?.telegramBotUsername === 'string'
            ? req.body.telegramBotUsername.trim()
            : existing.telegramBotUsername,
        telegramChatId:
          typeof req.body?.telegramChatId === 'string'
            ? req.body.telegramChatId.trim()
            : existing.telegramChatId,
        themePreference:
          req.body?.themePreference === 'dark' || req.body?.themePreference === 'light'
            ? req.body.themePreference
            : existing.themePreference,
        updatedById: dbUser.id,
        updatedAt: new Date(),
      };

      const [updated] = await db
        .update(companySettings)
        .set(payload)
        .where(eq(companySettings.id, existing.id))
        .returning();

      await writeAuditLog({
        user: dbUser,
        action: 'settings',
        entityType: 'company_settings',
        entityId: updated.id,
        summary: `Updated FINCORE company & notification settings`,
      });

      res.json({ settings: updated });
    } catch (error) {
      console.error('Update settings error:', error);
      res.status(500).json({ error: 'Failed to update company settings.' });
    }
  },
);

app.get(
  '/api/backup/export',
  requireAuth,
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const dbUser = req.dbUser!;
      const [
        allClients,
        allSuppliers,
        allReceivables,
        allPayables,
        allPayments,
        allIncome,
        allExpenses,
        allTransactions,
        allRates,
        allSettings,
      ] = await Promise.all([
        db.select().from(clients),
        db.select().from(suppliers),
        db.select().from(receivables),
        db.select().from(payables),
        db.select().from(payments),
        db.select().from(income),
        db.select().from(expenses),
        db.select().from(transactions),
        db.select().from(exchangeRates),
        db.select().from(companySettings),
      ]);

      await writeAuditLog({
        user: dbUser,
        action: 'export',
        entityType: 'database_backup',
        summary: 'Generated full enterprise JSON backup snapshot',
      });

      res.json({
        exportedAt: new Date().toISOString(),
        exportedBy: dbUser.email,
        data: {
          companySettings: allSettings,
          exchangeRates: allRates,
          clients: allClients,
          suppliers: allSuppliers,
          receivables: allReceivables,
          payables: allPayables,
          payments: allPayments,
          income: allIncome,
          expenses: allExpenses,
          transactions: allTransactions,
        },
      });
    } catch (error) {
      console.error('Backup export error:', error);
      res.status(500).json({ error: 'Failed to generate database backup.' });
    }
  },
);

// Start Vite middleware in dev or serve static dist in production
async function startServer() {
  const PORT = Number(process.env['PORT'] || 3000);

  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FINCORE server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
