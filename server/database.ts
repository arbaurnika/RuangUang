import { mkdir } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

export interface Transaction {
  id: string;
  type: "income" | "expense";
  amount: number;
  category: string;
  date: string;
  description: string;
  account: string;
  note: string;
  createdAt: number;
}

export interface TransactionRow extends Record<string, unknown> {
  id: string;
  type: "income" | "expense";
  amount: string | number;
  category: string;
  date: string;
  description: string;
  account: string;
  note: string;
  createdAt: string | number | bigint;
}

const schema = `
  CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
    amount BIGINT NOT NULL CHECK (amount > 0),
    category VARCHAR(40) NOT NULL,
    date DATE NOT NULL,
    description VARCHAR(80) NOT NULL,
    account VARCHAR(40) NOT NULL DEFAULT 'Tunai',
    note VARCHAR(180) NOT NULL DEFAULT '',
    legacy_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  ALTER TABLE transactions ADD COLUMN IF NOT EXISTS legacy_id TEXT;

  CREATE INDEX IF NOT EXISTS transactions_user_date_idx
    ON transactions (user_id, date DESC, created_at DESC);

  CREATE UNIQUE INDEX IF NOT EXISTS transactions_user_legacy_id_idx
    ON transactions (user_id, legacy_id) WHERE legacy_id IS NOT NULL;
`;

export async function openDatabase(): Promise<PGlite> {
  const dataPath = path.resolve(process.env.DATABASE_PATH || ".data/postgres");
  await mkdir(path.dirname(dataPath), { recursive: true });
  const database = new PGlite(dataPath);
  await database.waitReady;
  await database.exec(schema);
  return database;
}

export const transactionColumns = `
  id,
  type,
  amount::text AS amount,
  category,
  to_char(date, 'YYYY-MM-DD') AS date,
  description,
  account,
  note,
  (extract(epoch from created_at) * 1000)::bigint AS "createdAt"
`;

export function serializeTransaction(row: TransactionRow): Transaction {
  return {
    ...row,
    amount: Number(row.amount),
    createdAt: Number(row.createdAt)
  };
}
