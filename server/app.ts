import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import express from "express";
import jwt from "jsonwebtoken";
import { rateLimit } from "express-rate-limit";
import path from "node:path";
import { serializeTransaction, transactionColumns } from "./database.js";
import type { Transaction, TransactionRow } from "./database.js";
import type { ErrorRequestHandler, Request, RequestHandler } from "express";
import type { PGlite } from "@electric-sql/pglite";
import type { AuthenticatedUser } from "./types.js";

type TransactionInput = Omit<Transaction, "id" | "createdAt">;

interface UserRecord extends AuthenticatedUser {
  password_hash: string;
}

type TransactionValidation =
  | { ok: true; value: TransactionInput }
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

function validateTransaction(body: unknown): TransactionValidation {
  if (!isRecord(body)) return { ok: false, error: "Data transaksi tidak valid." };
  if (body.type !== "income" && body.type !== "expense") return { ok: false, error: "Jenis transaksi tidak valid." };
  if (typeof body.amount !== "number" || !Number.isSafeInteger(body.amount) || body.amount <= 0) {
    return { ok: false, error: "Jumlah harus berupa angka bulat lebih besar dari 0." };
  }
  if (typeof body.category !== "string" || !body.category.trim() || body.category.trim().length > 40) {
    return { ok: false, error: "Kategori wajib diisi (maksimal 40 karakter)." };
  }
  if (typeof body.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
    return { ok: false, error: "Tanggal transaksi tidak valid." };
  }
  const [year, month, day] = body.date.split("-").map(Number);
  const parsedDate = new Date(Date.UTC(year, month - 1, day));
  if (parsedDate.toISOString().slice(0, 10) !== body.date) {
    return { ok: false, error: "Tanggal transaksi tidak valid." };
  }
  if (typeof body.description !== "string" || !body.description.trim() || body.description.trim().length > 80) {
    return { ok: false, error: "Nama transaksi wajib diisi (maksimal 80 karakter)." };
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
      amount: body.amount,
      category: body.category,
      date: body.date,
      description: body.description,
      account: typeof body.account === "string" ? body.account : "Tunai",
      note: typeof body.note === "string" ? body.note : ""
    }
  };
}

function transactionValues(body: TransactionInput): [string, number, string, string, string, string, string] {
  return [
    body.type,
    body.amount,
    body.category.trim(),
    body.date,
    body.description.trim(),
    (body.account || "Tunai").trim(),
    (body.note || "").trim()
  ];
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
    const result = await database.query<TransactionRow>(
      `INSERT INTO transactions (user_id, type, amount, category, date, description, account, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${transactionColumns}`,
      [authenticatedUser(req).id, ...transactionValues(validation.value)]
    );
    return res.status(201).json({ transaction: serializeTransaction(result.rows[0]) });
  });

  app.post("/api/transactions/import", requireAuth, async (req, res) => {
    const requestBody: unknown = req.body;
    const items = isRecord(requestBody) ? requestBody.transactions : undefined;
    if (!isUnknownArray(items) || items.length > 500) {
      return res.status(400).json({ error: "Data impor harus berupa daftar maksimal 500 transaksi." });
    }
    const validatedItems: Array<{ id: string; transaction: TransactionInput }> = [];
    for (const item of items) {
      const validation = validateTransaction(item);
      if (!validation.ok) return res.status(400).json({ error: validation.error });
      if (!isRecord(item) || typeof item.id !== "string" || item.id.length < 1 || item.id.length > 80) {
        return res.status(400).json({ error: "ID transaksi lama tidak valid." });
      }
      validatedItems.push({ id: item.id, transaction: validation.value });
    }

    let imported = 0;
    for (const item of validatedItems) {
      const result = await database.query(
        `INSERT INTO transactions (user_id, legacy_id, type, amount, category, date, description, account, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (user_id, legacy_id) WHERE legacy_id IS NOT NULL DO NOTHING
         RETURNING id`,
        [authenticatedUser(req).id, item.id, ...transactionValues(item.transaction)]
      );
      imported += result.rows.length;
    }
    return res.json({ imported });
  });

  app.put("/api/transactions/:id", requireAuth, async (req, res) => {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "ID transaksi tidak valid." });
    const validation = validateTransaction(req.body);
    if (!validation.ok) return res.status(400).json({ error: validation.error });
    const result = await database.query<TransactionRow>(
      `UPDATE transactions
       SET type = $1, amount = $2, category = $3, date = $4, description = $5, account = $6, note = $7, updated_at = NOW()
       WHERE id = $8 AND user_id = $9
       RETURNING ${transactionColumns}`,
      [...transactionValues(validation.value), req.params.id, authenticatedUser(req).id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: "Transaksi tidak ditemukan." });
    return res.json({ transaction: serializeTransaction(result.rows[0]) });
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
