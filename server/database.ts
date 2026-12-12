import { mkdir } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

export interface Transaction {
  id: string;
  accountId: string;
  account: string;
  type: "income" | "expense";
  amount: number;
  category: string;
  date: string;
  description: string;
  note: string;
  createdAt: number;
}

export interface TransactionRow extends Record<string, unknown> {
  id: string;
  accountId: string;
  account: string;
  type: "income" | "expense";
  amount: string | number;
  category: string;
  date: string;
  description: string;
  note: string;
  createdAt: string | number | bigint;
}

export interface Wallet {
  id: string;
  name: string;
  balance: number;
}

export interface WalletRow extends Record<string, unknown> {
  id: string;
  name: string;
  balance: string | number;
}

export interface Transfer {
  id: string;
  fromAccountId: string;
  fromAccount: string;
  toAccountId: string;
  toAccount: string;
  amount: number;
  date: string;
  note: string;
  createdAt: number;
}

export interface TransferRow extends Record<string, unknown> {
  id: string;
  fromAccountId: string;
  fromAccount: string;
  toAccountId: string;
  toAccount: string;
  amount: string | number;
  date: string;
  note: string;
  createdAt: string | number | bigint;
}

export interface Budget {
  month: string;
  amount: number;
}

export interface BudgetRow extends Record<string, unknown> {
  month: string;
  amount: string | number;
}

const schema = `
  CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(40) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, name)
  );

  CREATE UNIQUE INDEX IF NOT EXISTS accounts_user_name_ci_idx
    ON accounts (user_id, lower(name));

  CREATE TABLE IF NOT EXISTS transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
    amount BIGINT NOT NULL CHECK (amount > 0),
    category VARCHAR(40) NOT NULL,
    date DATE NOT NULL,
    description VARCHAR(80) NOT NULL,
    account VARCHAR(40) NOT NULL DEFAULT 'Tunai',
    account_id UUID REFERENCES accounts(id) ON DELETE CASCADE,
    note VARCHAR(180) NOT NULL DEFAULT '',
    legacy_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  ALTER TABLE transactions ADD COLUMN IF NOT EXISTS legacy_id TEXT;
  ALTER TABLE transactions ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES accounts(id) ON DELETE CASCADE;
`;

const legacyAccountMigration = `
  INSERT INTO accounts (user_id, name)
    SELECT DISTINCT ON (user_id, lower(COALESCE(NULLIF(BTRIM(account), ''), 'Tunai')))
      user_id, COALESCE(NULLIF(BTRIM(account), ''), 'Tunai')
    FROM transactions
    WHERE account_id IS NULL
    ORDER BY user_id, lower(COALESCE(NULLIF(BTRIM(account), ''), 'Tunai')), COALESCE(NULLIF(BTRIM(account), ''), 'Tunai')
    ON CONFLICT DO NOTHING;

  UPDATE transactions AS transaction
    SET account_id = account.id
    FROM accounts AS account
    WHERE transaction.account_id IS NULL
      AND account.user_id = transaction.user_id
      AND lower(account.name) = lower(COALESCE(NULLIF(BTRIM(transaction.account), ''), 'Tunai'));
`;

const schemaFinalization = `
  ALTER TABLE transactions ALTER COLUMN account_id SET NOT NULL;

  CREATE INDEX IF NOT EXISTS transactions_user_date_idx
    ON transactions (user_id, date DESC, created_at DESC);

  CREATE UNIQUE INDEX IF NOT EXISTS transactions_user_legacy_id_idx
    ON transactions (user_id, legacy_id) WHERE legacy_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS transfers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    from_account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    to_account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    amount BIGINT NOT NULL CHECK (amount > 0),
    date DATE NOT NULL,
    note VARCHAR(180) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (from_account_id <> to_account_id)
  );

  CREATE INDEX IF NOT EXISTS transfers_user_date_idx
    ON transfers (user_id, date DESC, created_at DESC);

  CREATE TABLE IF NOT EXISTS budgets (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    month CHAR(7) NOT NULL CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    amount BIGINT NOT NULL CHECK (amount > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, month)
  );
`;

export async function openDatabase(): Promise<PGlite> {
  const dataPath = path.resolve(process.env.DATABASE_PATH || ".data/postgres");
  await mkdir(path.dirname(dataPath), { recursive: true });
  const database = new PGlite(dataPath);
  await database.waitReady;
  try {
    await database.exec(schema);
    const legacyColumn = await database.query<{ exists: boolean }>(
      `SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'transactions'
          AND column_name = 'account'
      ) AS exists`
    );
    if (legacyColumn.rows[0]?.exists) {
      await database.exec(legacyAccountMigration);
    }

    const unmappedTransactions = await database.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM transactions WHERE account_id IS NULL"
    );
    if (Number(unmappedTransactions.rows[0]?.count || 0) > 0) {
      throw new Error("Migrasi akun gagal: ada transaksi yang belum terhubung ke akun.");
    }
    await database.exec(schemaFinalization);
  } catch (error) {
    await database.close();
    throw error;
  }
  return database;
}

export const transactionColumns = `
  transactions.id,
  transactions.account_id AS "accountId",
  (SELECT name FROM accounts WHERE id = transactions.account_id) AS account,
  transactions.type,
  transactions.amount::text AS amount,
  transactions.category,
  to_char(transactions.date, 'YYYY-MM-DD') AS date,
  transactions.description,
  transactions.note,
  (extract(epoch from transactions.created_at) * 1000)::bigint AS "createdAt"
`;

export function serializeTransaction(row: TransactionRow): Transaction {
  return {
    ...row,
    amount: Number(row.amount),
    createdAt: Number(row.createdAt)
  };
}

export const walletColumns = `
  accounts.id,
  accounts.name,
  (
    COALESCE((SELECT SUM(CASE WHEN type = 'income' THEN amount ELSE -amount END)
      FROM transactions WHERE account_id = accounts.id), 0)
    + COALESCE((SELECT SUM(amount) FROM transfers WHERE to_account_id = accounts.id), 0)
    - COALESCE((SELECT SUM(amount) FROM transfers WHERE from_account_id = accounts.id), 0)
  )::text AS balance
`;

export function serializeWallet(row: WalletRow): Wallet {
  return { ...row, balance: Number(row.balance) };
}

export const transferColumns = `
  transfers.id,
  transfers.from_account_id AS "fromAccountId",
  (SELECT name FROM accounts WHERE id = transfers.from_account_id) AS "fromAccount",
  transfers.to_account_id AS "toAccountId",
  (SELECT name FROM accounts WHERE id = transfers.to_account_id) AS "toAccount",
  transfers.amount::text AS amount,
  to_char(transfers.date, 'YYYY-MM-DD') AS date,
  transfers.note,
  (extract(epoch from transfers.created_at) * 1000)::bigint AS "createdAt"
`;

export function serializeTransfer(row: TransferRow): Transfer {
  return {
    ...row,
    amount: Number(row.amount),
    createdAt: Number(row.createdAt)
  };
}

export function serializeBudget(row: BudgetRow): Budget {
  return { month: row.month.trim(), amount: Number(row.amount) };
}
