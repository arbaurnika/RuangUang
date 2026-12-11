import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import express from "express";
import jwt from "jsonwebtoken";
import { rateLimit } from "express-rate-limit";
import path from "node:path";
import { serializeTransaction, transactionColumns } from "./database.js";

const COOKIE_NAME = "ruanguang_session";
const COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cookieOptions(production) {
  return {
    httpOnly: true,
    secure: production,
    sameSite: "lax",
    path: "/api",
    maxAge: COOKIE_MAX_AGE
  };
}

function createSessionToken(user, secret) {
  return jwt.sign({ email: user.email }, secret, {
    subject: user.id,
    expiresIn: "7d"
  });
}

function authRequired(secret) {
  return (req, res, next) => {
    const token = req.cookies?.[COOKIE_NAME];
    if (!token) return res.status(401).json({ error: "Silakan masuk terlebih dahulu." });
    try {
      const payload = jwt.verify(token, secret);
      if (typeof payload !== "object" || typeof payload.sub !== "string" || typeof payload.email !== "string") {
        return res.status(401).json({ error: "Sesi tidak valid. Silakan masuk kembali." });
      }
      req.user = { id: payload.sub, email: payload.email };
      return next();
    } catch {
      return res.status(401).json({ error: "Sesi berakhir. Silakan masuk kembali." });
    }
  };
}

function validateTransaction(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "Data transaksi tidak valid.";
  if (body.type !== "income" && body.type !== "expense") return "Jenis transaksi tidak valid.";
  if (!Number.isSafeInteger(body.amount) || body.amount <= 0) return "Jumlah harus berupa angka bulat lebih besar dari 0.";
  if (typeof body.category !== "string" || !body.category.trim() || body.category.trim().length > 40) return "Kategori wajib diisi (maksimal 40 karakter).";
  if (typeof body.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) return "Tanggal transaksi tidak valid.";
  const [year, month, day] = body.date.split("-").map(Number);
  const parsedDate = new Date(Date.UTC(year, month - 1, day));
  if (parsedDate.toISOString().slice(0, 10) !== body.date) return "Tanggal transaksi tidak valid.";
  if (typeof body.description !== "string" || !body.description.trim() || body.description.trim().length > 80) return "Nama transaksi wajib diisi (maksimal 80 karakter).";
  if (body.account !== undefined && (typeof body.account !== "string" || !body.account.trim() || body.account.trim().length > 40)) return "Nama akun tidak valid.";
  if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 180)) return "Catatan maksimal 180 karakter.";
  return null;
}

function transactionValues(body) {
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

export function createApp({ database, sessionSecret, production = false }) {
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
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = req.body?.password;
    if (!EMAIL_PATTERN.test(email) || email.length > 254) {
      return res.status(400).json({ error: "Masukkan alamat email yang valid." });
    }
    if (typeof password !== "string" || password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({ error: "Kata sandi minimal 8 karakter dan maksimal 72 byte UTF-8." });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    try {
      const result = await database.query(
        "INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email",
        [email, passwordHash]
      );
      const user = result.rows[0];
      res.cookie(COOKIE_NAME, createSessionToken(user, sessionSecret), cookieOptions(production));
      return res.status(201).json({ user });
    } catch (error) {
      if (error.code === "23505") return res.status(409).json({ error: "Email tersebut sudah terdaftar." });
      throw error;
    }
  });

  app.post("/api/auth/login", authLimiter, async (req, res) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = req.body?.password;
    if (!EMAIL_PATTERN.test(email) || typeof password !== "string") {
      return res.status(400).json({ error: "Email atau kata sandi tidak valid." });
    }
    const result = await database.query(
      "SELECT id, email, password_hash FROM users WHERE email = $1",
      [email]
    );
    const user = result.rows[0];
    const passwordMatches = user ? await bcrypt.compare(password, user.password_hash) : false;
    if (!passwordMatches) return res.status(401).json({ error: "Email atau kata sandi salah." });
    res.cookie(COOKIE_NAME, createSessionToken(user, sessionSecret), cookieOptions(production));
    return res.json({ user: { id: user.id, email: user.email } });
  });

  app.post("/api/auth/logout", (_req, res) => {
    res.clearCookie(COOKIE_NAME, { ...cookieOptions(production), maxAge: undefined });
    res.status(204).end();
  });

  app.get("/api/auth/me", requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  app.get("/api/transactions", requireAuth, async (req, res) => {
    const result = await database.query(
      `SELECT ${transactionColumns} FROM transactions WHERE user_id = $1 ORDER BY date DESC, created_at DESC`,
      [req.user.id]
    );
    res.json({ transactions: result.rows.map(serializeTransaction) });
  });

  app.post("/api/transactions", requireAuth, async (req, res) => {
    const validationError = validateTransaction(req.body);
    if (validationError) return res.status(400).json({ error: validationError });
    const result = await database.query(
      `INSERT INTO transactions (user_id, type, amount, category, date, description, account, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${transactionColumns}`,
      [req.user.id, ...transactionValues(req.body)]
    );
    return res.status(201).json({ transaction: serializeTransaction(result.rows[0]) });
  });

  app.post("/api/transactions/import", requireAuth, async (req, res) => {
    const items = req.body?.transactions;
    if (!Array.isArray(items) || items.length > 500) {
      return res.status(400).json({ error: "Data impor harus berupa daftar maksimal 500 transaksi." });
    }
    for (const item of items) {
      const validationError = validateTransaction(item);
      if (validationError) return res.status(400).json({ error: validationError });
      if (typeof item.id !== "string" || item.id.length < 1 || item.id.length > 80) {
        return res.status(400).json({ error: "ID transaksi lama tidak valid." });
      }
    }

    let imported = 0;
    for (const item of items) {
      const result = await database.query(
        `INSERT INTO transactions (user_id, legacy_id, type, amount, category, date, description, account, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (user_id, legacy_id) WHERE legacy_id IS NOT NULL DO NOTHING
         RETURNING id`,
        [req.user.id, item.id, ...transactionValues(item)]
      );
      imported += result.rows.length;
    }
    return res.json({ imported });
  });

  app.put("/api/transactions/:id", requireAuth, async (req, res) => {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "ID transaksi tidak valid." });
    const validationError = validateTransaction(req.body);
    if (validationError) return res.status(400).json({ error: validationError });
    const result = await database.query(
      `UPDATE transactions
       SET type = $1, amount = $2, category = $3, date = $4, description = $5, account = $6, note = $7, updated_at = NOW()
       WHERE id = $8 AND user_id = $9
       RETURNING ${transactionColumns}`,
      [...transactionValues(req.body), req.params.id, req.user.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: "Transaksi tidak ditemukan." });
    return res.json({ transaction: serializeTransaction(result.rows[0]) });
  });

  app.delete("/api/transactions/:id", requireAuth, async (req, res) => {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "ID transaksi tidak valid." });
    const result = await database.query(
      "DELETE FROM transactions WHERE id = $1 AND user_id = $2 RETURNING id",
      [req.params.id, req.user.id]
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

  app.use((error, _req, res, _next) => {
    console.error("API error:", error);
    if (res.headersSent) return;
    const status = error.status || 500;
    res.status(status).json({
      error: status >= 500 ? "Terjadi kesalahan pada server." : error.message
    });
  });

  return app;
}
