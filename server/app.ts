import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import express from "express";
import jwt from "jsonwebtoken";
import { rateLimit } from "express-rate-limit";
import path from "node:path";
import {
  serializeBudget,
  serializeTransaction,
  serializeTransfer,
  serializeWallet,
  transactionColumns,
  transferColumns,
  walletColumns
} from "./database.js";
import type {
  BudgetRow,
  Transaction,
  TransactionRow,
  Transfer,
  TransferRow,
  Wallet,
  WalletRow
} from "./database.js";
import type { ErrorRequestHandler, Request, RequestHandler } from "express";
import type { PGlite, Transaction as DatabaseTransaction } from "@electric-sql/pglite";
import type { AuthenticatedUser } from "./types.js";

type TransactionInput = Omit<Transaction, "id" | "createdAt" | "account">;

interface ValidatedTransaction extends Omit<TransactionInput, "accountId"> {
  accountId?: string;
  legacyAccountName?: string;
}

interface TransferInput {
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  date: string;
  note: string;
}

interface UserRecord extends AuthenticatedUser {
  password_hash: string;
}

type TransactionValidation =
  | { ok: true; value: ValidatedTransaction }
  | { ok: false; error: string };

interface CreateAppOptions {
  database: PGlite;
  sessionSecret: string;
  production?: boolean;
}

const COOKIE_NAME = "ruanguang_session";
const COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cookieOptions(production: boolean) {
  return {
    httpOnly: true,
    secure: production,
    sameSite: "lax" as const,
    path: "/api",
    maxAge: COOKIE_MAX_AGE
  };
}

function createSessionToken(user: AuthenticatedUser, secret: string): string {
  return jwt.sign({ email: user.email }, secret, {
    subject: user.id,
    expiresIn: "7d"
  });
}

function authRequired(secret: string): RequestHandler {
  return (req, res, next) => {
    const token: unknown = req.cookies?.[COOKIE_NAME];
    if (typeof token !== "string") {
      res.status(401).json({ error: "Silakan masuk terlebih dahulu." });
      return;
    }
    try {
      const payload = jwt.verify(token, secret);
      if (typeof payload !== "object" || typeof payload.sub !== "string" || typeof payload.email !== "string") {
        res.status(401).json({ error: "Sesi tidak valid. Silakan masuk kembali." });
        return;
      }
      req.user = { id: payload.sub, email: payload.email };
      next();
      return;
    } catch {
      res.status(401).json({ error: "Sesi berakhir. Silakan masuk kembali." });
    }
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function validateDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === value;
}

function validateMonth(value: unknown): value is string {
  return typeof value === "string" &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(value) &&
    Number(value.slice(0, 4)) > 0;
}

function validateTransaction(body: unknown, allowLegacyAccount = false): TransactionValidation {
  if (!isRecord(body)) return { ok: false, error: "Data transaksi tidak valid." };
  if (body.type !== "income" && body.type !== "expense") return { ok: false, error: "Jenis transaksi tidak valid." };
  if (typeof body.amount !== "number" || !Number.isSafeInteger(body.amount) || body.amount <= 0) {
    return { ok: false, error: "Jumlah harus berupa angka bulat lebih besar dari 0." };
  }
  if (typeof body.category !== "string" || !body.category.trim() || body.category.trim().length > 40) {
    return { ok: false, error: "Kategori wajib diisi (maksimal 40 karakter)." };
  }
  if (!validateDate(body.date)) {
    return { ok: false, error: "Tanggal transaksi tidak valid." };
  }
  if (typeof body.description !== "string" || !body.description.trim() || body.description.trim().length > 80) {
    return { ok: false, error: "Nama transaksi wajib diisi (maksimal 80 karakter)." };
  }
  const hasAccountId = typeof body.accountId === "string" && UUID_PATTERN.test(body.accountId);
  if (!hasAccountId && (!allowLegacyAccount || typeof body.accountId !== "undefined")) {
    return { ok: false, error: "Pilih akun yang valid." };
  }
  if (body.account !== undefined && (typeof body.account !== "string" || !body.account.trim() || body.account.trim().length > 40)) {
    return { ok: false, error: "Nama akun tidak valid." };
  }
  if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 180)) {
    return { ok: false, error: "Catatan maksimal 180 karakter." };
  }
  return {
    ok: true,
    value: {
      type: body.type,
      accountId: hasAccountId ? body.accountId as string : undefined,
      ...(allowLegacyAccount && !hasAccountId
        ? { legacyAccountName: typeof body.account === "string" ? body.account.trim() : "Tunai" }
        : {}),
      amount: body.amount,
      category: body.category,
      date: body.date,
      description: body.description,
      note: typeof body.note === "string" ? body.note : ""
    }
  };
}

function validateTransfer(body: unknown): { ok: true; value: TransferInput } | { ok: false; error: string } {
  if (!isRecord(body)) return { ok: false, error: "Data transfer tidak valid." };
  if (typeof body.fromAccountId !== "string" || !UUID_PATTERN.test(body.fromAccountId) ||
      typeof body.toAccountId !== "string" || !UUID_PATTERN.test(body.toAccountId)) {
    return { ok: false, error: "Pilih akun asal dan tujuan yang valid." };
  }
  if (body.fromAccountId === body.toAccountId) {
    return { ok: false, error: "Akun asal dan tujuan harus berbeda." };
  }
  if (typeof body.amount !== "number" || !Number.isSafeInteger(body.amount) || body.amount <= 0) {
    return { ok: false, error: "Jumlah transfer harus berupa angka bulat lebih besar dari 0." };
  }
  if (!validateDate(body.date)) return { ok: false, error: "Tanggal transfer tidak valid." };
  if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 180)) {
    return { ok: false, error: "Catatan maksimal 180 karakter." };
  }
  return {
    ok: true,
    value: {
      fromAccountId: body.fromAccountId,
      toAccountId: body.toAccountId,
      amount: body.amount,
      date: body.date,
      note: typeof body.note === "string" ? body.note.trim() : ""
    }
  };
}

function transactionValues(body: TransactionInput): [string, string, number, string, string, string, string] {
  return [
    body.accountId,
    body.type,
    body.amount,
    body.category.trim(),
    body.date,
    body.description.trim(),
    (body.note || "").trim()
  ];
}

async function accountBelongsToUser(
  database: PGlite | DatabaseTransaction,
  accountId: string,
  userId: string
): Promise<boolean> {
  const result = await database.query<{ id: string }>(
    "SELECT id FROM accounts WHERE id = $1 AND user_id = $2",
    [accountId, userId]
  );
  return result.rows.length > 0;
}

async function getOrCreateLegacyAccount(database: PGlite, name: string, userId: string): Promise<string> {
  await database.query(
    "INSERT INTO accounts (user_id, name) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [userId, name.slice(0, 40)]
  );
  const result = await database.query<{ id: string }>(
    "SELECT id FROM accounts WHERE user_id = $1 AND lower(name) = lower($2)",
    [userId, name.slice(0, 40)]
  );
  const account = result.rows[0];
  if (!account) throw new Error("Akun untuk transaksi lama tidak dapat dibuat.");
  return account.id;
}

function authenticatedUser(req: Request): AuthenticatedUser {
  if (!req.user) throw Object.assign(new Error("Sesi pengguna tidak tersedia."), { status: 401 });
  return req.user;
}

function hasErrorCode(error: unknown): error is { code: string } {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string";
}

export function createApp({ database, sessionSecret, production = false }: CreateAppOptions) {
  const app = express();
  const requireAuth = authRequired(sessionSecret);
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Terlalu banyak percobaan. Coba lagi dalam beberapa menit." }
  });

  app.disable("x-powered-by");
  app.use(express.json({ limit: "512kb" }));
  app.use(cookieParser());

  app.get("/api/health", async (_req, res) => {
    await database.query("SELECT 1");
    res.json({ status: "ok" });
  });

  app.post("/api/auth/register", authLimiter, async (req, res) => {
    const body: unknown = req.body;
    const email = isRecord(body) && typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = isRecord(body) ? body.password : undefined;
    if (!EMAIL_PATTERN.test(email) || email.length > 254) {
      return res.status(400).json({ error: "Masukkan alamat email yang valid." });
    }
    if (typeof password !== "string" || password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({ error: "Kata sandi minimal 8 karakter dan maksimal 72 byte UTF-8." });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    try {
      const result = await database.query<AuthenticatedUser>(
        "INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email",
        [email, passwordHash]
      );
      const user = result.rows[0];
      if (!user) throw new Error("Pembuatan pengguna tidak mengembalikan data.");
      res.cookie(COOKIE_NAME, createSessionToken(user, sessionSecret), cookieOptions(production));
      return res.status(201).json({ user });
    } catch (error) {
      if (hasErrorCode(error) && error.code === "23505") return res.status(409).json({ error: "Email tersebut sudah terdaftar." });
      throw error;
    }
  });

  app.post("/api/auth/login", authLimiter, async (req, res) => {
    const body: unknown = req.body;
    const email = isRecord(body) && typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = isRecord(body) ? body.password : undefined;
    if (!EMAIL_PATTERN.test(email) || typeof password !== "string") {
      return res.status(400).json({ error: "Email atau kata sandi tidak valid." });
    }
    const result = await database.query<UserRecord>(
      "SELECT id, email, password_hash FROM users WHERE email = $1",
      [email]
    );
    const user = result.rows[0];
    if (!user) return res.status(401).json({ error: "Email atau kata sandi salah." });
    const passwordMatches = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatches) return res.status(401).json({ error: "Email atau kata sandi salah." });
    res.cookie(COOKIE_NAME, createSessionToken(user, sessionSecret), cookieOptions(production));
    return res.json({ user: { id: user.id, email: user.email } });
  });

  app.post("/api/auth/logout", (_req, res) => {
    res.clearCookie(COOKIE_NAME, { ...cookieOptions(production), maxAge: undefined });
    res.status(204).end();
  });

  app.get("/api/auth/me", requireAuth, (req, res) => {
    res.json({ user: authenticatedUser(req) });
  });

  app.get("/api/budgets/:month", requireAuth, async (req, res) => {
    if (!validateMonth(req.params.month)) {
      return res.status(400).json({ error: "Bulan anggaran tidak valid." });
    }
    const result = await database.query<BudgetRow>(
      `SELECT month, amount::text AS amount
       FROM budgets
       WHERE user_id = $1 AND month = $2`,
      [authenticatedUser(req).id, req.params.month]
    );
    const row = result.rows[0];
    return res.json({ budget: row ? serializeBudget(row) : null });
  });

  app.put("/api/budgets/:month", requireAuth, async (req, res) => {
    if (!validateMonth(req.params.month)) {
      return res.status(400).json({ error: "Bulan anggaran tidak valid." });
    }
    const body: unknown = req.body;
    const amount = isRecord(body) ? body.amount : undefined;
    if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount <= 0) {
      return res.status(400).json({ error: "Anggaran harus berupa angka bulat lebih besar dari 0." });
    }
    const result = await database.query<BudgetRow>(
      `INSERT INTO budgets (user_id, month, amount)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, month) DO UPDATE
       SET amount = EXCLUDED.amount, updated_at = NOW()
       RETURNING month, amount::text AS amount`,
      [authenticatedUser(req).id, req.params.month, amount]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Penyimpanan anggaran tidak mengembalikan data.");
    return res.json({ budget: serializeBudget(row) });
  });

  app.get("/api/accounts", requireAuth, async (req, res) => {
    const result = await database.query<WalletRow>(
      `SELECT ${walletColumns} FROM accounts
       WHERE accounts.user_id = $1
       ORDER BY accounts.created_at, accounts.name`,
      [authenticatedUser(req).id]
    );
    res.json({ accounts: result.rows.map(serializeWallet) });
  });

  app.post("/api/accounts", requireAuth, async (req, res) => {
    const body: unknown = req.body;
    const name = isRecord(body) && typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 40) {
      return res.status(400).json({ error: "Nama akun wajib diisi (maksimal 40 karakter)." });
    }
    try {
      const result = await database.query<{ id: string; name: string }>(
        "INSERT INTO accounts (user_id, name) VALUES ($1, $2) RETURNING id, name",
        [authenticatedUser(req).id, name]
      );
      const account = result.rows[0];
      if (!account) throw new Error("Pembuatan akun tidak mengembalikan data.");
      return res.status(201).json({ account: { ...account, balance: 0 } satisfies Wallet });
    } catch (error) {
      if (hasErrorCode(error) && error.code === "23505") {
        return res.status(409).json({ error: "Nama akun tersebut sudah digunakan." });
      }
      throw error;
    }
  });

  app.put("/api/accounts/:id", requireAuth, async (req, res) => {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "ID akun tidak valid." });
    const body: unknown = req.body;
    const name = isRecord(body) && typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 40) {
      return res.status(400).json({ error: "Nama akun wajib diisi (maksimal 40 karakter)." });
    }
    try {
      const result = await database.query<{ id: string; name: string }>(
        "UPDATE accounts SET name = $1 WHERE id = $2 AND user_id = $3 RETURNING id, name",
        [name, req.params.id, authenticatedUser(req).id]
      );
      const account = result.rows[0];
      if (!account) return res.status(404).json({ error: "Akun tidak ditemukan." });
      return res.json({ account });
    } catch (error) {
      if (hasErrorCode(error) && error.code === "23505") {
        return res.status(409).json({ error: "Nama akun tersebut sudah digunakan." });
      }
      throw error;
    }
  });

  app.delete("/api/accounts/:id", requireAuth, async (req, res) => {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "ID akun tidak valid." });
    const result = await database.query<{ id: string }>(
      "DELETE FROM accounts WHERE id = $1 AND user_id = $2 RETURNING id",
      [req.params.id, authenticatedUser(req).id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: "Akun tidak ditemukan." });
    return res.status(204).end();
  });

  app.get("/api/transactions", requireAuth, async (req, res) => {
    const result = await database.query<TransactionRow>(
      `SELECT ${transactionColumns} FROM transactions WHERE user_id = $1 ORDER BY date DESC, created_at DESC`,
      [authenticatedUser(req).id]
    );
    res.json({ transactions: result.rows.map(serializeTransaction) });
  });

  app.post("/api/transactions", requireAuth, async (req, res) => {
    const validation = validateTransaction(req.body);
    if (!validation.ok) return res.status(400).json({ error: validation.error });
    const accountId = validation.value.accountId;
    if (!accountId || !await accountBelongsToUser(database, accountId, authenticatedUser(req).id)) {
      return res.status(400).json({ error: "Akun transaksi tidak valid." });
    }
    const transaction: TransactionInput = { ...validation.value, accountId };
    const result = await database.query<TransactionRow>(
      `INSERT INTO transactions (user_id, account_id, type, amount, category, date, description, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${transactionColumns}`,
      [authenticatedUser(req).id, ...transactionValues(transaction)]
    );
    return res.status(201).json({ transaction: serializeTransaction(result.rows[0]) });
  });

  app.post("/api/transactions/import", requireAuth, async (req, res) => {
    const requestBody: unknown = req.body;
    const items = isRecord(requestBody) ? requestBody.transactions : undefined;
    if (!isUnknownArray(items) || items.length > 500) {
      return res.status(400).json({ error: "Data impor harus berupa daftar maksimal 500 transaksi." });
    }
    const validatedItems: Array<{ id: string; transaction: ValidatedTransaction }> = [];
    for (const item of items) {
      const validation = validateTransaction(item, true);
      if (!validation.ok) return res.status(400).json({ error: validation.error });
      if (!isRecord(item) || typeof item.id !== "string" || item.id.length < 1 || item.id.length > 80) {
        return res.status(400).json({ error: "ID transaksi lama tidak valid." });
      }
      validatedItems.push({ id: item.id, transaction: validation.value });
    }

    let imported = 0;
    for (const item of validatedItems) {
      const accountId = item.transaction.accountId
        ? item.transaction.accountId
        : await getOrCreateLegacyAccount(
          database,
          item.transaction.legacyAccountName || "Tunai",
          authenticatedUser(req).id
        );
      if (!await accountBelongsToUser(database, accountId, authenticatedUser(req).id)) {
        return res.status(400).json({ error: "Akun transaksi lama tidak valid." });
      }
      const transaction: TransactionInput = {
        ...item.transaction,
        accountId
      };
      const result = await database.query(
        `INSERT INTO transactions (user_id, legacy_id, account_id, type, amount, category, date, description, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (user_id, legacy_id) WHERE legacy_id IS NOT NULL DO NOTHING
         RETURNING id`,
        [authenticatedUser(req).id, item.id, ...transactionValues(transaction)]
      );
      imported += result.rows.length;
    }
    return res.json({ imported });
  });

  app.put("/api/transactions/:id", requireAuth, async (req, res) => {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "ID transaksi tidak valid." });
    const validation = validateTransaction(req.body);
    if (!validation.ok) return res.status(400).json({ error: validation.error });
    const accountId = validation.value.accountId;
    if (!accountId || !await accountBelongsToUser(database, accountId, authenticatedUser(req).id)) {
      return res.status(400).json({ error: "Akun transaksi tidak valid." });
    }
    const transaction: TransactionInput = { ...validation.value, accountId };
    const result = await database.query<TransactionRow>(
      `UPDATE transactions
       SET account_id = $1, type = $2, amount = $3, category = $4, date = $5, description = $6, note = $7, updated_at = NOW()
       WHERE id = $8 AND user_id = $9
       RETURNING ${transactionColumns}`,
      [...transactionValues(transaction), req.params.id, authenticatedUser(req).id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: "Transaksi tidak ditemukan." });
    return res.json({ transaction: serializeTransaction(result.rows[0]) });
  });

  app.get("/api/transfers", requireAuth, async (req, res) => {
    const result = await database.query<TransferRow>(
      `SELECT ${transferColumns} FROM transfers
       WHERE transfers.user_id = $1
       ORDER BY transfers.date DESC, transfers.created_at DESC`,
      [authenticatedUser(req).id]
    );
    res.json({ transfers: result.rows.map(serializeTransfer) });
  });

  app.post("/api/transfers", requireAuth, async (req, res) => {
    const validation = validateTransfer(req.body);
    if (!validation.ok) return res.status(400).json({ error: validation.error });
    const userId = authenticatedUser(req).id;
    const transfer = await database.transaction(async (tx) => {
      const lockedAccounts = await tx.query<{ id: string }>(
        `SELECT id FROM accounts
         WHERE user_id = $1 AND id IN ($2, $3)
         ORDER BY id
         FOR UPDATE`,
        [userId, validation.value.fromAccountId, validation.value.toAccountId]
      );
      if (lockedAccounts.rows.length !== 2) return { error: "Akun asal atau tujuan tidak ditemukan." } as const;

      const sourceResult = await tx.query<WalletRow>(
        `SELECT ${walletColumns} FROM accounts
         WHERE accounts.user_id = $1 AND accounts.id = $2`,
        [userId, validation.value.fromAccountId]
      );
      const source = sourceResult.rows[0];
      if (!source) return { error: "Akun asal tidak ditemukan." } as const;
      if (Number(source.balance) < validation.value.amount) {
        return { error: "Saldo akun asal tidak mencukupi." } as const;
      }

      const result = await tx.query<TransferRow>(
        `INSERT INTO transfers (user_id, from_account_id, to_account_id, amount, date, note)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING ${transferColumns}`,
        [
          userId,
          validation.value.fromAccountId,
          validation.value.toAccountId,
          validation.value.amount,
          validation.value.date,
          validation.value.note
        ]
      );
      const savedTransfer = result.rows[0];
      if (!savedTransfer) throw new Error("Pencatatan transfer tidak mengembalikan data.");
      const response: { transfer: Transfer } = { transfer: serializeTransfer(savedTransfer) };
      return response;
    });
    if ("error" in transfer) return res.status(400).json({ error: transfer.error });
    return res.status(201).json(transfer);
  });

  app.delete("/api/transactions/:id", requireAuth, async (req, res) => {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "ID transaksi tidak valid." });
    const result = await database.query(
      "DELETE FROM transactions WHERE id = $1 AND user_id = $2 RETURNING id",
      [req.params.id, authenticatedUser(req).id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: "Transaksi tidak ditemukan." });
    return res.status(204).end();
  });

  app.use("/api", (_req, res) => res.status(404).json({ error: "Endpoint API tidak ditemukan." }));

  if (production) {
    const webRoot = path.resolve("dist");
    app.use(express.static(webRoot));
    app.get("/{*path}", (_req, res) => res.sendFile(path.join(webRoot, "index.html")));
  }

  const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    console.error("API error:", error);
    if (res.headersSent) {
      next(error);
      return;
    }
    const status = typeof error === "object" && error !== null && "status" in error &&
      typeof error.status === "number" ? error.status : 500;
    res.status(status).json({
      error: status >= 500 ? "Terjadi kesalahan pada server." : error instanceof Error ? error.message : "Permintaan gagal."
    });
  };
  app.use(errorHandler);

  return app;
}
