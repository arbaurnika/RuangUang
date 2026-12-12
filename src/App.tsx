import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";

type TransactionType = "income" | "expense";
type AuthMode = "login" | "register";
type AuthStatus = "checking" | "authenticated" | "unauthenticated";
type TransactionFilter = "all" | TransactionType;
type NavSection = "dashboard" | "transaksi" | "akun" | "anggaran";
type IconName = "wallet" | "dashboard" | "transactions" | "budget" | "lock" | "plus" | "income" | "expense" | "search" | "export" | "edit" | "delete" | "empty" | "transfer";

interface Transaction {
  id: string;
  accountId: string;
  account: string;
  type: TransactionType;
  amount: number;
  category: string;
  date: string;
  description: string;
  note?: string;
  createdAt?: number;
}

interface LegacyTransaction extends Omit<Transaction, "accountId" | "account"> {
  accountId?: string;
  account?: string;
}

interface Wallet {
  id: string;
  name: string;
  balance: number;
}

interface Transfer {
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

interface Budget {
  month: string;
  amount: number;
}

function isTransactionFilter(value: string): value is TransactionFilter {
  return value === "all" || value === "income" || value === "expense";
}

interface TransactionForm {
  amount: string;
  category: string;
  date: string;
  description: string;
  accountId: string;
  note: string;
}

interface TransferForm {
  fromAccountId: string;
  toAccountId: string;
  amount: string;
  date: string;
  note: string;
}

interface AuthUser {
  id: string;
  email: string;
}

interface AuthCredentials {
  email: string;
  password: string;
}

interface ApiRequestError extends Error {
  status?: number;
}

interface AuthScreenProps {
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  onSubmit: (credentials: AuthCredentials) => void;
  busy: boolean;
  error: string;
}

interface TransactionDialogProps {
  open: boolean;
  transaction: Transaction | null;
  accounts: Wallet[];
  onClose: () => void;
  onSave: (transaction: Transaction) => void;
}

interface WalletDialogProps {
  open: boolean;
  wallet: Wallet | null;
  onClose: () => void;
  onSave: (name: string) => void;
}

interface TransferDialogProps {
  open: boolean;
  accounts: Wallet[];
  onClose: () => void;
  onSave: (transfer: Omit<TransferForm, "amount"> & { amount: number }) => void;
}

interface WalletManagementProps {
  accounts: Wallet[];
  transfers: Transfer[];
  onAdd: () => void;
  onRename: (wallet: Wallet) => void;
  onDelete: (wallet: Wallet) => void;
  onTransfer: () => void;
}

interface BudgetManagementProps {
  month: string;
  budget: Budget | null | undefined;
  spending: number;
  loading: boolean;
  onMonthChange: (month: string) => void;
  onSave: (month: string, amount: number) => Promise<void>;
}

interface BudgetSummaryProps {
  budget: Budget | null | undefined;
  spending: number;
  month: string;
  onManage: () => void;
}
const CATEGORIES: Record<TransactionType, string[]> = {
  expense: ["Makanan", "Transportasi", "Belanja", "Tagihan", "Hiburan", "Kesehatan", "Pendidikan", "Lainnya"],
  income: ["Gaji", "Freelance", "Investasi", "Hadiah", "Lainnya"]
};
const LEGACY_STORAGE_KEY = "ruanguang.transactions.v1";
const CATEGORY_COLORS = ["#83b99a", "#e4b18a", "#a3a6d8", "#e29c9c", "#70b8ad", "#d0ad72", "#8eafd0", "#b5a2c9"];
const currencyFormatter = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0
});
const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric"
});
const monthFormatter = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" });

function localDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function currentMonthKey(): string {
  return localDateString().slice(0, 7);
}

function formatCurrency(value: number): string {
  return currencyFormatter.format(value).replace(/\u00a0/g, " ");
}

function formatDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return dateFormatter.format(new Date(year, month - 1, day));
}

function formatMonth(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  return monthFormatter.format(new Date(year, month - 1, 1));
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function errorStatus(error: unknown): number | undefined {
  return error instanceof Error && "status" in error && typeof error.status === "number"
    ? error.status
    : undefined;
}

function requirePayload<T>(payload: T | null): T {
  if (payload === null) throw new Error("Respons backend kosong.");
  return payload;
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T | null> {
  let response: Response;
  try {
    const headers = new Headers(options.headers);
    if (options.body) headers.set("Content-Type", "application/json");
    response = await fetch(path, {
      ...options,
      credentials: "same-origin",
      headers
    });
  } catch (error) {
    console.error("Backend tidak dapat dihubungi:", error);
    throw new Error("Backend tidak dapat dihubungi. Pastikan server berjalan dengan npm run dev.");
  }
  if (response.status === 204) return null;
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = {};
  }
  if (!response.ok) {
    const message = payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
      ? payload.error
      : "Permintaan gagal diproses.";
    const error = new Error(message) as ApiRequestError;
    error.status = response.status;
    throw error;
  }
  return payload as T;
}

function isTransaction(value: unknown): value is LegacyTransaction {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === "string" &&
    (item.type === "income" || item.type === "expense") &&
    Number.isSafeInteger(item.amount) &&
    typeof item.amount === "number" &&
    item.amount > 0 &&
    typeof item.category === "string" &&
    typeof item.date === "string" &&
    typeof item.description === "string" &&
    (item.accountId === undefined || typeof item.accountId === "string") &&
    (item.account === undefined || typeof item.account === "string") &&
    (item.note === undefined || typeof item.note === "string") &&
    (item.createdAt === undefined || typeof item.createdAt === "number");
}

function readLegacyTransactions(): LegacyTransaction[] {
  const saved = localStorage.getItem(LEGACY_STORAGE_KEY);
  if (!saved) return [];
  const parsed: unknown = JSON.parse(saved);
  if (!Array.isArray(parsed)) throw new Error("Format data lama tidak valid.");
  const transactions = parsed.filter(isTransaction);
  if (transactions.length !== parsed.length) {
    throw new Error("Sebagian data lama tidak valid; data lokal tetap disimpan.");
  }
  return transactions;
}

function sortTransactions(items: Transaction[]): Transaction[] {
  return [...items].sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));
}

function monthlyExpenseFor(items: Transaction[], month: string): number {
  return items
    .filter((item) => item.type === "expense" && item.date.startsWith(month))
    .reduce((sum, item) => sum + item.amount, 0);
}

function Icon({ name }: { name: IconName }) {
  let shape: ReactNode;
  switch (name) {
    case "wallet":
      shape = <><path d="M4.5 7.5h15v11h-15z" /><path d="M4.5 9V6.8c0-.7.5-1.3 1.2-1.4l11.6-1.8c.9-.1 1.7.5 1.7 1.4v2.5M15.5 13h4M7.5 12.5h.01" /></>;
      break;
    case "dashboard":
      shape = <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="5" rx="1.5" /><rect x="13.5" y="12.5" width="7" height="8" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /></>;
      break;
    case "transactions":
      shape = <><path d="M4 7h16M4 12h16M4 17h10" /><circle cx="18" cy="17" r="2.5" /></>;
      break;
    case "budget":
      shape = <><path d="M4 19V5m0 14h16M7 15l4-4 3 2 5-6" /><path d="M16 7h3v3" /></>;
      break;
    case "lock":
      shape = <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" /></>;
      break;
    case "plus":
      shape = <path d="M12 5v14M5 12h14" />;
      break;
    case "income":
      shape = <path d="M7 17 17 7M7 7h10v10" />;
      break;
    case "expense":
      shape = <path d="M7 7 17 17M17 7v10H7" />;
      break;
    case "search":
      shape = <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></>;
      break;
    case "export":
      shape = <path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3" />;
      break;
    case "edit":
      shape = <path d="m14 5 5 5M4 20l4.5-1 10.8-10.8a2.1 2.1 0 0 0-3-3L5.5 16 4 20Z" />;
      break;
    case "delete":
      shape = <path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 13h11l1-13M9 7V4h6v3" />;
      break;
    case "empty":
      shape = <><path d="M5 5h14v14H5z" /><path d="M8 9h8M8 13h5" /></>;
      break;
    case "transfer":
      shape = <><path d="M4 7h15m0 0-3-3m3 3-3 3M20 17H5m0 0 3 3m-3-3 3-3" /></>;
      break;
    default:
      shape = null;
  }
  return <svg viewBox="0 0 24 24" aria-hidden="true">{shape}</svg>;
}

function TransactionIcon({ type }: { type: TransactionType }) {
  return <span className={`transaction-icon ${type}`} aria-hidden="true"><Icon name={type} /></span>;
}

function SummaryCard({ label, value, icon, iconClass, className = "", footnote }: {
  label: string;
  value: string;
  icon: IconName;
  iconClass: string;
  className?: string;
  footnote: ReactNode;
}) {
  return (
    <article className={`summary-card ${className}`}>
      <div className="card-topline">
        <span className="summary-label">{label}</span>
        <span className={`summary-icon ${iconClass}`}><Icon name={icon} /></span>
      </div>
      <p className="summary-value">{value}</p>
      <p className="summary-footnote">{footnote}</p>
    </article>
  );
}

function AuthScreen({ mode, onModeChange, onSubmit, busy, error }: AuthScreenProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit({ email, password });
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <a className="brand auth-brand" href="#dashboard" aria-label="RuangUang">
          <span className="brand-mark"><Icon name="wallet" /></span>
          <span>ruang<span className="brand-light">uang</span></span>
        </a>
        <p className="eyebrow">CATATAN KEUANGAN PRIBADI</p>
        <h1>{mode === "register" ? "Buat akunmu." : "Selamat datang kembali."}</h1>
        <p className="auth-description">Masuk untuk melihat dan mengelola transaksi keuanganmu.</p>
        <div className="auth-tabs" role="tablist" aria-label="Akses akun">
          <button type="button" className={mode === "login" ? "selected" : ""} onClick={() => onModeChange("login")}>Masuk</button>
          <button type="button" className={mode === "register" ? "selected" : ""} onClick={() => onModeChange("register")}>Daftar</button>
        </div>
        <form onSubmit={submit}>
          <label className="field-group">
            <span className="field-label">Email</span>
            <input type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nama@email.com" required />
          </label>
          <label className="field-group">
            <span className="field-label">Kata sandi</span>
            <input type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={8} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Minimal 8 karakter" required />
          </label>
          {error && <p className="form-error auth-error" role="alert">{error}</p>}
          <button className="button button-primary auth-submit" type="submit" disabled={busy}>
            {busy ? "Memproses..." : mode === "register" ? "Buat akun" : "Masuk"}
          </button>
        </form>
        <p className="auth-privacy"><Icon name="lock" /> Data transaksi disimpan pada database backend.</p>
      </section>
    </main>
  );
}

function TransactionDialog({ open, transaction, accounts, onClose, onSave }: TransactionDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [type, setType] = useState<TransactionType>("expense");
  const [form, setForm] = useState<TransactionForm>({
    amount: "",
    category: CATEGORIES.expense[0],
    date: localDateString(),
    description: "",
    accountId: "",
    note: ""
  });
  const [error, setError] = useState<string>("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const nextType = transaction?.type || "expense";
    setType(nextType);
    setForm({
      amount: transaction ? String(transaction.amount) : "",
      category: transaction?.category || CATEGORIES[nextType][0],
      date: transaction?.date || localDateString(),
      description: transaction?.description || "",
      accountId: transaction?.accountId || accounts[0]?.id || "",
      note: transaction?.note || ""
    });
    setError("");
  }, [open, transaction]);

  const categories = CATEGORIES[type].includes(form.category)
    ? CATEGORIES[type]
    : [form.category, ...CATEGORIES[type]];

  function updateField(event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  function changeType(nextType: TransactionType) {
    setType(nextType);
    setForm((current) => ({ ...current, category: CATEGORIES[nextType][0] }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(form.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      setError("Jumlah harus berupa angka bulat lebih besar dari 0.");
      return;
    }
    const [year, month, day] = form.date.split("-").map(Number);
    if (!form.date || localDateString(new Date(year, month - 1, day)) !== form.date) {
      setError("Pilih tanggal transaksi yang valid.");
      return;
    }
    const description = form.description.trim();
    if (!description) {
      setError("Nama transaksi wajib diisi.");
      return;
    }
    if (!form.accountId) {
      setError("Pilih akun atau dompet transaksi.");
      return;
    }
    const savedTransaction: Transaction = {
      id: transaction?.id || (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`),
      accountId: form.accountId,
      account: accounts.find((account) => account.id === form.accountId)?.name || "",
      type,
      amount,
      category: form.category,
      date: form.date,
      description,
      note: form.note.trim(),
      createdAt: transaction?.createdAt || Date.now()
    };
    onSave(savedTransaction);
  }

  return (
    <dialog
      className="transaction-dialog"
      ref={dialogRef}
      aria-labelledby="dialog-title"
      onClose={onClose}
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
    >
      <form onSubmit={submit}>
        <div className="dialog-heading">
          <div><p className="eyebrow">CATAT KEUANGAN</p><h2 id="dialog-title">{transaction ? "Ubah transaksi" : "Transaksi baru"}</h2></div>
          <button className="icon-button dialog-close" type="button" aria-label="Tutup" onClick={onClose}>×</button>
        </div>
        <div className="type-toggle" role="group" aria-label="Jenis transaksi">
          <button className={`type-option ${type === "expense" ? "selected" : ""}`} type="button" aria-pressed={type === "expense"} onClick={() => changeType("expense")}>Pengeluaran</button>
          <button className={`type-option ${type === "income" ? "selected" : ""}`} type="button" aria-pressed={type === "income"} onClick={() => changeType("income")}>Pemasukan</button>
        </div>
        <label className="field-label" htmlFor="amount-input">Jumlah</label>
        <div className="amount-input-wrap"><span>Rp</span><input id="amount-input" name="amount" type="number" min="1" step="1" inputMode="numeric" placeholder="0" value={form.amount} onChange={updateField} required /></div>
        <div className="form-grid">
          <label className="field-group"><span className="field-label">Kategori</span><select name="category" value={form.category} onChange={updateField} required>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
          <label className="field-group"><span className="field-label">Tanggal</span><input name="date" type="date" value={form.date} onChange={updateField} required /></label>
        </div>
        <label className="field-group"><span className="field-label">Nama transaksi</span><input name="description" type="text" maxLength={80} placeholder="Contoh: Belanja mingguan" value={form.description} onChange={updateField} required /></label>
        <label className="field-group"><span className="field-label">Akun / dompet</span><select name="accountId" value={form.accountId} onChange={updateField} required><option value="">Pilih akun</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
        <label className="field-group"><span className="field-label">Catatan <span className="optional">(opsional)</span></span><textarea name="note" rows={2} maxLength={180} placeholder="Tambahkan detail jika perlu" value={form.note} onChange={updateField} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button className="button button-secondary" type="button" onClick={onClose}>Batal</button>
          <button className="button button-primary" type="submit">{transaction ? "Simpan perubahan" : "Simpan transaksi"}</button>
        </div>
      </form>
    </dialog>
  );
}

function WalletDialog({ open, wallet, onClose, onSave }: WalletDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (open) setName(wallet?.name || "");
  }, [open, wallet]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (trimmedName) onSave(trimmedName);
  }

  return (
    <dialog
      className="transaction-dialog"
      ref={dialogRef}
      aria-labelledby="wallet-dialog-title"
      onClose={onClose}
      onCancel={onClose}
    >
      <form onSubmit={submit}>
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">MANAJEMEN AKUN</p>
            <h2 id="wallet-dialog-title">{wallet ? "Ubah nama akun" : "Tambah akun"}</h2>
          </div>
          <button className="icon-button dialog-close" type="button" aria-label="Tutup" onClick={onClose}>×</button>
        </div>
        <label className="field-group">
          <span className="field-label">Nama bank atau dompet</span>
          <input
            type="text"
            maxLength={40}
            autoFocus
            placeholder="Contoh: BCA, GoPay, Tunai"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </label>
        {!wallet && <p className="wallet-dialog-note">Saldo akun baru dimulai dari Rp 0. Catat transaksi untuk memperbarui saldonya.</p>}
        <div className="dialog-actions">
          <button className="button button-secondary" type="button" onClick={onClose}>Batal</button>
          <button className="button button-primary" type="submit">{wallet ? "Simpan nama" : "Tambah akun"}</button>
        </div>
      </form>
    </dialog>
  );
}

function TransferDialog({ open, accounts, onClose, onSave }: TransferDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [form, setForm] = useState<TransferForm>({
    fromAccountId: "",
    toAccountId: "",
    amount: "",
    date: localDateString(),
    note: ""
  });
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setForm({
      fromAccountId: accounts[0]?.id || "",
      toAccountId: accounts[1]?.id || "",
      amount: "",
      date: localDateString(),
      note: ""
    });
    setError("");
  }, [open, accounts]);

  function updateField(event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(form.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      setError("Jumlah harus berupa angka bulat lebih besar dari 0.");
      return;
    }
    if (!form.fromAccountId || !form.toAccountId || form.fromAccountId === form.toAccountId) {
      setError("Pilih akun asal dan tujuan yang berbeda.");
      return;
    }
    onSave({ ...form, amount });
  }

  return (
    <dialog
      className="transaction-dialog"
      ref={dialogRef}
      aria-labelledby="transfer-dialog-title"
      onClose={onClose}
      onCancel={onClose}
    >
      <form onSubmit={submit}>
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">PINDAH SALDO</p>
            <h2 id="transfer-dialog-title">Transfer antar akun</h2>
          </div>
          <button className="icon-button dialog-close" type="button" aria-label="Tutup" onClick={onClose}>×</button>
        </div>
        <p className="wallet-dialog-note">Transfer hanya memindahkan saldo. Tidak dicatat sebagai pemasukan atau pengeluaran.</p>
        <div className="form-grid">
          <label className="field-group">
            <span className="field-label">Dari akun</span>
            <select name="fromAccountId" value={form.fromAccountId} onChange={updateField} required>
              <option value="">Pilih akun</option>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.name} — {formatCurrency(account.balance)}</option>)}
            </select>
          </label>
          <label className="field-group">
            <span className="field-label">Ke akun</span>
            <select name="toAccountId" value={form.toAccountId} onChange={updateField} required>
              <option value="">Pilih akun</option>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </select>
          </label>
        </div>
        <div className="amount-input-wrap"><span>Rp</span><input name="amount" type="number" min="1" step="1" inputMode="numeric" placeholder="0" value={form.amount} onChange={updateField} required /></div>
        <label className="field-group">
          <span className="field-label">Tanggal</span>
          <input name="date" type="date" value={form.date} onChange={updateField} required />
        </label>
        <label className="field-group">
          <span className="field-label">Catatan <span className="optional">(opsional)</span></span>
          <textarea name="note" rows={2} maxLength={180} placeholder="Contoh: Isi saldo e-wallet" value={form.note} onChange={updateField} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button className="button button-secondary" type="button" onClick={onClose}>Batal</button>
          <button className="button button-primary" type="submit">Pindahkan saldo</button>
        </div>
      </form>
    </dialog>
  );
}

function WalletManagement({ accounts, transfers, onAdd, onRename, onDelete, onTransfer }: WalletManagementProps) {
  const totalBalance = accounts.reduce((total, account) => total + account.balance, 0);

  return (
    <section className="wallet-management" id="akun">
      <div className="wallet-page-heading">
        <div>
          <p className="eyebrow">SALDO TERPISAH</p>
          <h1>Akun &amp; dompet</h1>
          <p className="welcome-subtitle">Pantau uangmu di bank, tunai, dan e-wallet.</p>
        </div>
        <div className="wallet-page-actions">
          <button className="button button-secondary" type="button" onClick={onTransfer} disabled={accounts.length < 2}>
            <Icon name="transfer" />Transfer
          </button>
          <button className="button button-primary" type="button" onClick={onAdd}>
            <Icon name="plus" />Tambah akun
          </button>
        </div>
      </div>

      <div className="wallet-total panel">
        <div>
          <p className="eyebrow">TOTAL SALDO SEMUA AKUN</p>
          <strong>{formatCurrency(totalBalance)}</strong>
        </div>
        <span className="wallet-total-count">{accounts.length} akun</span>
      </div>

      {accounts.length === 0 ? (
        <div className="panel wallet-empty">
          <span className="empty-icon"><Icon name="wallet" /></span>
          <strong>Belum ada akun atau dompet</strong>
          <p>Tambahkan rekening atau dompet pertamamu. Saldo awal akun baru adalah Rp 0.</p>
          <button className="button button-primary button-small" type="button" onClick={onAdd}>Tambah akun</button>
        </div>
      ) : (
        <div className="wallet-grid">
          {accounts.map((account) => (
            <article className="panel wallet-card" key={account.id}>
              <div className="wallet-card-heading">
                <span className="wallet-card-icon"><Icon name="wallet" /></span>
                <div className="wallet-card-actions">
                  <button className="icon-button" type="button" aria-label={`Ubah nama ${account.name}`} title="Ubah nama" onClick={() => onRename(account)}><Icon name="edit" /></button>
                  <button className="icon-button delete-button" type="button" aria-label={`Hapus ${account.name}`} title="Hapus akun" onClick={() => onDelete(account)}><Icon name="delete" /></button>
                </div>
              </div>
              <span className="wallet-card-label">SALDO AKUN</span>
              <strong className="wallet-card-balance">{formatCurrency(account.balance)}</strong>
              <span className="wallet-card-name">{account.name}</span>
            </article>
          ))}
        </div>
      )}

      <section className="panel transfer-history">
        <div className="panel-heading">
          <div><p className="eyebrow">RIWAYAT PERPINDAHAN</p><h2>Transfer antar akun</h2></div>
        </div>
        <p className="transfer-history-note">Transfer tidak mengubah total saldo keseluruhan dan tidak masuk ke laporan pemasukan atau pengeluaran.</p>
        {transfers.length === 0 ? (
          <p className="breakdown-empty">Belum ada transfer yang dicatat.</p>
        ) : (
          <div className="transfer-history-list">
            {transfers.map((transfer) => (
              <div className="transfer-history-row" key={transfer.id}>
                <span className="transfer-history-icon"><Icon name="transfer" /></span>
                <div className="transfer-history-copy">
                  <strong>{transfer.fromAccount} <span>→</span> {transfer.toAccount}</strong>
                  <small>{formatDate(transfer.date)}{transfer.note ? ` · ${transfer.note}` : ""}</small>
                </div>
                <strong className="transfer-history-amount">{formatCurrency(transfer.amount)}</strong>
              </div>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}

function BudgetSummary({ budget, spending, month, onManage }: BudgetSummaryProps) {
  const percentage = budget ? Math.round((spending / budget.amount) * 100) : 0;
  const overBudget = Boolean(budget && spending > budget.amount);
  const nearLimit = Boolean(budget && !overBudget && percentage >= 80);

  return (
    <section className={`panel budget-summary ${overBudget ? "over-budget" : nearLimit ? "near-budget" : ""}`} aria-label="Anggaran bulan ini">
      <div className="budget-summary-copy">
        <p className="eyebrow">ANGGARAN BULANAN</p>
        <h2>{budget ? formatCurrency(budget.amount) : "Belum diatur"}</h2>
        <p>
          {!budget
            ? `Tentukan batas pengeluaran untuk ${formatMonth(month)}.`
            : overBudget
              ? `Pengeluaran melewati batas sebesar ${formatCurrency(spending - budget.amount)}.`
              : nearLimit
                ? `Anggaran hampir habis — tersisa ${formatCurrency(budget.amount - spending)}.`
                : `${formatCurrency(Math.max(budget.amount - spending, 0))} tersisa dari anggaran bulan ini.`}
        </p>
      </div>
      {budget && (
        <div className="budget-summary-progress">
          <div className="budget-summary-progress-label">
            <span>Terpakai</span><strong>{formatCurrency(spending)} · {percentage}%</strong>
          </div>
          <div className="budget-progress-track" role="progressbar" aria-label="Penggunaan anggaran bulan ini" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(percentage, 100)}>
            <div className="budget-progress-fill" style={{ width: `${Math.min(percentage, 100)}%` }} />
            <span className="budget-warning-mark" aria-hidden="true" />
          </div>
        </div>
      )}
      <button className="button button-secondary budget-summary-action" type="button" onClick={onManage}>
        {budget ? "Kelola anggaran" : "Atur anggaran"}
      </button>
    </section>
  );
}

function BudgetManagement({ month, budget, spending, loading, onMonthChange, onSave }: BudgetManagementProps) {
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const percentage = budget ? Math.round((spending / budget.amount) * 100) : 0;
  const overBudget = Boolean(budget && spending > budget.amount);
  const nearLimit = Boolean(budget && !overBudget && percentage >= 80);
  const remaining = budget ? Math.max(budget.amount - spending, 0) : 0;

  useEffect(() => {
    setAmount(budget ? String(budget.amount) : "");
    setError("");
  }, [month, budget]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedAmount = Number(amount);
    if (!Number.isSafeInteger(parsedAmount) || parsedAmount <= 0) {
      setError("Anggaran harus berupa angka bulat lebih besar dari 0.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave(month, parsedAmount);
    } catch (saveError) {
      setError(errorMessage(saveError, "Anggaran tidak dapat disimpan."));
    } finally {
      setSaving(false);
    }
  }

  const statusMessage = loading
    ? "Memuat anggaran bulan ini..."
    : !budget
      ? "Anggaran belum diatur untuk bulan ini."
      : overBudget
        ? `Batas terlampaui sebesar ${formatCurrency(spending - budget.amount)}. Pertimbangkan untuk meninjau pengeluaranmu.`
        : nearLimit
          ? `Kamu telah menggunakan ${percentage}% anggaran. Sisa ${formatCurrency(remaining)}.`
          : `Pengeluaran masih dalam batas aman. Sisa ${formatCurrency(remaining)}.`;

  return (
    <section className="budget-management">
      <div className="budget-page-heading">
        <div>
          <p className="eyebrow">RENCANA PENGELUARAN</p>
          <h1>Anggaran bulanan</h1>
          <p className="welcome-subtitle">Tetapkan batas pengeluaran dan pantau pemakaiannya setiap bulan.</p>
        </div>
        <label className="budget-month-field">
          <span>Bulan anggaran</span>
          <input type="month" value={month} onChange={(event) => {
            if (event.target.value) onMonthChange(event.target.value);
          }} />
        </label>
      </div>

      <article className={`panel budget-panel ${overBudget ? "over-budget" : nearLimit ? "near-budget" : ""}`}>
        <div className="budget-panel-heading">
          <div>
            <p className="eyebrow">RINGKASAN · {formatMonth(month).toLocaleUpperCase("id-ID")}</p>
            <h2>{budget ? formatCurrency(budget.amount) : "Belum ada batas anggaran"}</h2>
          </div>
          {budget && <span className={`budget-percent ${overBudget ? "danger" : nearLimit ? "warning" : ""}`}>{percentage}% terpakai</span>}
        </div>

        {budget ? (
          <>
            <div className="budget-progress-track budget-large-track" role="progressbar" aria-label={`Penggunaan anggaran ${formatMonth(month)}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(percentage, 100)}>
              <div className="budget-progress-fill" style={{ width: `${Math.min(percentage, 100)}%` }} />
              <span className="budget-warning-mark" aria-hidden="true" />
            </div>
            <div className="budget-stats">
              <div><span>Sudah digunakan</span><strong>{formatCurrency(spending)}</strong></div>
              <div><span>Sisa anggaran</span><strong>{formatCurrency(remaining)}</strong></div>
              <div><span>Batas bulanan</span><strong>{formatCurrency(budget.amount)}</strong></div>
            </div>
          </>
        ) : (
          <p className="budget-empty-note">
            {spending > 0
              ? `Pengeluaran bulan ini ${formatCurrency(spending)}. Tentukan batas untuk mulai memantau pemakaian.`
              : "Tetapkan batas pengeluaran untuk mulai memantau pemakaian anggaranmu."}
          </p>
        )}

        <p className={`budget-status-message ${overBudget ? "danger" : nearLimit ? "warning" : ""}`} role={overBudget ? "alert" : "status"} aria-live="polite">
          <span className="budget-status-dot" aria-hidden="true" />{statusMessage}
        </p>

        <form className="budget-form" onSubmit={submit}>
          <label className="budget-form-field">
            <span className="field-label">{budget ? "Ubah batas anggaran" : "Tentukan batas anggaran"}</span>
            <span className="budget-amount-input">
              <span>Rp</span>
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="Contoh: 5000000"
                aria-label={`Batas anggaran ${formatMonth(month)}`}
                required
              />
            </span>
          </label>
          <button className="button button-primary" type="submit" disabled={saving || loading}>
            {saving ? "Menyimpan..." : budget ? "Simpan perubahan" : "Simpan anggaran"}
          </button>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
        <p className="budget-threshold-note">Peringatan akan muncul saat penggunaan mencapai 80%. Pengeluaran di luar bulan terpilih tidak dihitung.</p>
      </article>
    </section>
  );
}

function App() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Wallet[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [budgets, setBudgets] = useState<Record<string, Budget | null>>({});
  const [budgetMonth, setBudgetMonth] = useState(currentMonthKey());
  const [budgetLoadingMonth, setBudgetLoadingMonth] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [authStatus, setAuthStatus] = useState<AuthStatus>("checking");
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<TransactionFilter>("all");
  const [monthFilter, setMonthFilter] = useState("");
  const [activeNav, setActiveNav] = useState<NavSection>("dashboard");
  const [walletDialogOpen, setWalletDialogOpen] = useState(false);
  const [editingWallet, setEditingWallet] = useState<Wallet | null>(null);
  const [transferDialogOpen, setTransferDialogOpen] = useState(false);
  const currentMonth = currentMonthKey();
  const todayLabel = new Intl.DateTimeFormat("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric"
  }).format(new Date());

  async function loadAccountTransactions(): Promise<Transaction[]> {
    const { transactions: savedTransactions } = requirePayload(
      await apiRequest<{ transactions: Transaction[] }>("/api/transactions")
    );
    let legacyTransactions;
    try {
      legacyTransactions = readLegacyTransactions();
    } catch (error) {
      console.error("Gagal membaca transaksi lama:", error);
      showToast(errorMessage(error, "Data lama tidak dapat dibaca."));
      return savedTransactions;
    }
    if (legacyTransactions.length === 0) return savedTransactions;

    const result = requirePayload(await apiRequest<{ imported: number }>("/api/transactions/import", {
      method: "POST",
      body: JSON.stringify({ transactions: legacyTransactions })
    }));
    const { transactions } = requirePayload(
      await apiRequest<{ transactions: Transaction[] }>("/api/transactions")
    );
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch (error) {
      console.error("Transaksi sudah diimpor, tetapi data lokal lama belum dapat dihapus:", error);
    }
    if (result.imported > 0) showToast(`${result.imported} transaksi lama dipindahkan ke database.`);
    return transactions;
  }

  async function loadWallets(): Promise<Wallet[]> {
    const { accounts: savedAccounts } = requirePayload(
      await apiRequest<{ accounts: Wallet[] }>("/api/accounts")
    );
    return savedAccounts;
  }

  async function loadTransfers(): Promise<Transfer[]> {
    const { transfers: savedTransfers } = requirePayload(
      await apiRequest<{ transfers: Transfer[] }>("/api/transfers")
    );
    return savedTransfers;
  }

  async function loadBudget(month: string): Promise<Budget | null> {
    const { budget } = requirePayload(
      await apiRequest<{ budget: Budget | null }>(`/api/budgets/${month}`)
    );
    return budget;
  }

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      try {
        const { user: currentUser } = requirePayload(
          await apiRequest<{ user: AuthUser }>("/api/auth/me")
        );
        const savedTransactions = await loadAccountTransactions();
        const [savedAccounts, savedTransfers, savedBudget] = await Promise.all([
          loadWallets(),
          loadTransfers(),
          loadBudget(currentMonth)
        ]);
        if (!active) return;
        setUser(currentUser);
        setTransactions(savedTransactions);
        setAccounts(savedAccounts);
        setTransfers(savedTransfers);
        setBudgets({ [currentMonth]: savedBudget });
        if (savedAccounts.length === 0) setActiveNav("akun");
        setAuthStatus("authenticated");
      } catch (error) {
        if (!active) return;
        if (errorStatus(error) !== 401) setAuthError(errorMessage(error, "Gagal memulihkan sesi."));
        setAuthStatus("unauthenticated");
      }
    }
    restoreSession();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (authStatus !== "authenticated" || Object.prototype.hasOwnProperty.call(budgets, budgetMonth)) return;
    let active = true;
    setBudgetLoadingMonth(budgetMonth);
    async function fetchBudget() {
      try {
        const savedBudget = await loadBudget(budgetMonth);
        if (active) setBudgets((current) => ({ ...current, [budgetMonth]: savedBudget }));
      } catch (error) {
        if (active) showToast(errorMessage(error, "Anggaran tidak dapat dimuat."));
      } finally {
        if (active) setBudgetLoadingMonth(null);
      }
    }
    void fetchBudget();
    return () => { active = false; };
  }, [authStatus, budgetMonth, budgets]);

  useEffect(() => {
    if (!toast) return undefined;
    const timeout = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const monthlyTransactions = transactions.filter((item) => item.date.startsWith(currentMonth));
  const monthlyIncome = monthlyTransactions
    .filter((item) => item.type === "income")
    .reduce((sum, item) => sum + item.amount, 0);
  const monthlyExpense = monthlyTransactions
    .filter((item) => item.type === "expense")
    .reduce((sum, item) => sum + item.amount, 0);
  const balance = accounts.reduce((sum, account) => sum + account.balance, 0);

  const visibleTransactions = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase("id-ID");
    return [...transactions]
      .filter((item) => typeFilter === "all" || item.type === typeFilter)
      .filter((item) => !monthFilter || item.date.startsWith(monthFilter))
      .filter((item) => {
        if (!normalizedSearch) return true;
        return [item.description, item.category, item.account, item.note]
          .some((value) => String(value || "").toLocaleLowerCase("id-ID").includes(normalizedSearch));
      })
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));
  }, [transactions, typeFilter, monthFilter, search]);

  const spendingByCategory = useMemo(() => {
    const totals = new Map<string, number>();
    monthlyTransactions
      .filter((item) => item.type === "expense")
      .forEach((item) => totals.set(item.category, (totals.get(item.category) || 0) + item.amount));
    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
  }, [monthlyTransactions]);

  function showToast(message: string) {
    setToast(message);
  }

  async function submitAuth({ email, password }: AuthCredentials) {
    setAuthBusy(true);
    setAuthError("");
    try {
      const { user: currentUser } = requirePayload(
        await apiRequest<{ user: AuthUser }>(`/api/auth/${authMode === "register" ? "register" : "login"}`, {
        method: "POST",
        body: JSON.stringify({ email, password })
        })
      );
      const savedTransactions = await loadAccountTransactions();
      const [savedAccounts, savedTransfers, savedBudget] = await Promise.all([
        loadWallets(),
        loadTransfers(),
        loadBudget(currentMonth)
      ]);
      setUser(currentUser);
      setTransactions(savedTransactions);
      setAccounts(savedAccounts);
      setTransfers(savedTransfers);
      setBudgets({ [currentMonth]: savedBudget });
      if (savedAccounts.length === 0) setActiveNav("akun");
      setAuthStatus("authenticated");
      setAuthError("");
      setToast(authMode === "register" ? "Akun berhasil dibuat." : "");
    } catch (error) {
      setAuthError(errorMessage(error, "Permintaan autentikasi gagal."));
    } finally {
      setAuthBusy(false);
    }
  }

  async function logout() {
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
      setUser(null);
      setTransactions([]);
      setAccounts([]);
      setTransfers([]);
      setBudgets({});
      setAuthStatus("unauthenticated");
      setAuthMode("login");
    } catch (error) {
      showToast(errorMessage(error, "Tidak dapat keluar dari akun."));
    }
  }

  function openDialog(transaction: Transaction | null = null) {
    if (accounts.length === 0) {
      setActiveNav("akun");
      showToast("Tambahkan akun atau dompet terlebih dahulu.");
      return;
    }
    setEditingTransaction(transaction);
    setDialogOpen(true);
  }

  function closeDialog(): void {
    setDialogOpen(false);
    setEditingTransaction(null);
  }

  async function saveTransaction(transaction: Transaction): Promise<void> {
    const transactionId = editingTransaction?.id;
    const isEditing = transactionId !== undefined;
    const affectedMonths = new Set([
      ...(editingTransaction ? [editingTransaction.date.slice(0, 7)] : []),
      transaction.date.slice(0, 7)
    ]);
    let knownBudgets = budgets;
    let budgetCheckError = "";
    const missingBudgetMonths = [...affectedMonths].filter(
      (month) => !Object.prototype.hasOwnProperty.call(knownBudgets, month)
    );
    if (missingBudgetMonths.length > 0) {
      try {
        const loadedBudgets = await Promise.all(
          missingBudgetMonths.map(async (month) => [month, await loadBudget(month)] as const)
        );
        for (const [month, monthBudget] of loadedBudgets) {
          knownBudgets = { ...knownBudgets, [month]: monthBudget };
        }
        setBudgets(knownBudgets);
      } catch (error) {
        budgetCheckError = errorMessage(error, "Status anggaran tidak dapat diperiksa.");
        console.error("Gagal memuat anggaran sebelum menyimpan transaksi:", error);
      }
    }
    try {
      const saved = requirePayload(await apiRequest<{ transaction: Transaction }>(
        isEditing ? `/api/transactions/${transactionId}` : "/api/transactions",
        {
          method: isEditing ? "PUT" : "POST",
          body: JSON.stringify(transaction)
        }
      ));
      setTransactions((current) => sortTransactions(
        isEditing
          ? current.map((item) => item.id === transactionId ? saved.transaction : item)
          : [...current, saved.transaction]
      ));
      setAccounts(await loadWallets());
      setDialogOpen(false);
      setEditingTransaction(null);
      const budgetAlert = [...affectedMonths].map((month) => {
        const monthBudget = knownBudgets[month];
        if (!monthBudget) return "";
        const previousSpending = monthlyExpenseFor(transactions, month);
        const oldExpense = editingTransaction?.type === "expense" && editingTransaction.date.startsWith(month)
          ? editingTransaction.amount
          : 0;
        const newExpense = transaction.type === "expense" && transaction.date.startsWith(month)
          ? transaction.amount
          : 0;
        const nextSpending = previousSpending - oldExpense + newExpense;
        if (nextSpending <= previousSpending) return "";
        if (previousSpending <= monthBudget.amount && nextSpending > monthBudget.amount) {
          return `Anggaran ${formatMonth(month)} terlampaui. Pengeluaran sudah ${formatCurrency(nextSpending)}.`;
        }
        if (previousSpending < monthBudget.amount * 0.8 && nextSpending >= monthBudget.amount * 0.8) {
          return `Peringatan: penggunaan anggaran ${formatMonth(month)} sudah mencapai ${Math.round((nextSpending / monthBudget.amount) * 100)}%.`;
        }
        return "";
      }).find(Boolean);
      const savedMessage = isEditing ? "Perubahan transaksi tersimpan." : "Transaksi berhasil dicatat.";
      showToast(
        budgetAlert ||
          (budgetCheckError ? `${savedMessage} Status anggaran tidak dapat diperiksa: ${budgetCheckError}` : savedMessage)
      );
    } catch (error) {
      showToast(errorMessage(error, "Transaksi tidak dapat disimpan."));
    }
  }

  async function deleteTransaction(transaction: Transaction): Promise<void> {
    if (!window.confirm(`Hapus transaksi "${transaction.description}"?`)) return;
    try {
      await apiRequest<unknown>(`/api/transactions/${transaction.id}`, { method: "DELETE" });
      setTransactions((current) => current.filter((item) => item.id !== transaction.id));
      setAccounts(await loadWallets());
      showToast("Transaksi berhasil dihapus.");
    } catch (error) {
      showToast(errorMessage(error, "Transaksi tidak dapat dihapus."));
    }
  }

  function exportCsv(): void {
    if (transactions.length === 0) {
      showToast("Belum ada transaksi untuk diekspor.");
      return;
    }
    const headers = ["Tanggal", "Jenis", "Nama transaksi", "Kategori", "Akun", "Jumlah", "Catatan"];
    const rows = [...transactions]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((item) => [
        item.date,
        item.type === "income" ? "Pemasukan" : "Pengeluaran",
        item.description,
        item.category,
        item.account || "Tunai",
        String(item.amount),
        item.note || ""
      ]);
    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ruanguang-transaksi-${localDateString()}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast("File CSV berhasil diunduh.");
  }

  function clearFilters(): void {
    setSearch("");
    setTypeFilter("all");
    setMonthFilter("");
  }

  function openWalletDialog(wallet: Wallet | null = null): void {
    setEditingWallet(wallet);
    setWalletDialogOpen(true);
  }

  function closeWalletDialog(): void {
    setWalletDialogOpen(false);
    setEditingWallet(null);
  }

  async function saveWallet(name: string): Promise<void> {
    const isEditing = editingWallet !== null;
    try {
      if (editingWallet) {
        await apiRequest<{ account: Wallet }>(`/api/accounts/${editingWallet.id}`, {
          method: "PUT",
          body: JSON.stringify({ name })
        });
      } else {
        await apiRequest<{ account: Wallet }>("/api/accounts", {
          method: "POST",
          body: JSON.stringify({ name })
        });
      }
      setAccounts(await loadWallets());
      if (isEditing) setTransactions(await requirePayload(
        await apiRequest<{ transactions: Transaction[] }>("/api/transactions")
      ).transactions);
      closeWalletDialog();
      showToast(isEditing ? "Nama akun berhasil diperbarui." : "Akun berhasil ditambahkan dengan saldo Rp 0.");
    } catch (error) {
      showToast(errorMessage(error, "Akun tidak dapat disimpan."));
    }
  }

  async function saveBudget(month: string, amount: number): Promise<void> {
    const { budget: savedBudget } = requirePayload(
      await apiRequest<{ budget: Budget }>(`/api/budgets/${month}`, {
        method: "PUT",
        body: JSON.stringify({ amount })
      })
    );
    setBudgets((current) => ({ ...current, [month]: savedBudget }));
    showToast(`Anggaran ${formatMonth(month)} berhasil disimpan.`);
  }

  async function deleteWallet(wallet: Wallet): Promise<void> {
    const confirmed = window.confirm(
      `Hapus akun "${wallet.name}"? Semua transaksi dan transfer terkait akan dihapus permanen.`
    );
    if (!confirmed) return;
    try {
      await apiRequest<unknown>(`/api/accounts/${wallet.id}`, { method: "DELETE" });
      const [savedTransactions, savedAccounts, savedTransfers] = await Promise.all([
        apiRequest<{ transactions: Transaction[] }>("/api/transactions"),
        loadWallets(),
        loadTransfers()
      ]);
      setTransactions(requirePayload(savedTransactions).transactions);
      setAccounts(savedAccounts);
      setTransfers(savedTransfers);
      showToast(`Akun "${wallet.name}" dan riwayat terkait telah dihapus.`);
    } catch (error) {
      showToast(errorMessage(error, "Akun tidak dapat dihapus."));
    }
  }

  async function saveTransfer(transfer: Omit<TransferForm, "amount"> & { amount: number }): Promise<void> {
    try {
      await apiRequest<{ transfer: Transfer }>("/api/transfers", {
        method: "POST",
        body: JSON.stringify(transfer)
      });
      const [savedAccounts, savedTransfers] = await Promise.all([loadWallets(), loadTransfers()]);
      setAccounts(savedAccounts);
      setTransfers(savedTransfers);
      setTransferDialogOpen(false);
      showToast("Saldo berhasil dipindahkan. Transfer tidak mengubah pemasukan atau pengeluaran.");
    } catch (error) {
      showToast(errorMessage(error, "Transfer tidak dapat diproses."));
    }
  }

  const topCategory = spendingByCategory[0];
  const topCategoryShare = topCategory && monthlyExpense
    ? Math.round((topCategory[1] / monthlyExpense) * 100)
    : 0;
  const currentBudget = budgets[currentMonth];
  const selectedBudget = budgets[budgetMonth];
  const selectedBudgetLoading = budgetLoadingMonth === budgetMonth;
  const selectedMonthExpense = monthlyExpenseFor(transactions, budgetMonth);
  const hasFilters = Boolean(search || typeFilter !== "all" || monthFilter);

  if (authStatus === "checking") {
    return <main className="auth-page"><p className="auth-loading">Menghubungkan ke backend...</p></main>;
  }

  if (authStatus === "unauthenticated") {
    return (
      <AuthScreen
        mode={authMode}
        onModeChange={(mode) => { setAuthMode(mode); setAuthError(""); }}
        onSubmit={submitAuth}
        busy={authBusy}
        error={authError}
      />
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#dashboard" aria-label="RuangUang beranda" onClick={() => setActiveNav("dashboard")}>
          <span className="brand-mark"><Icon name="wallet" /></span>
          <span>ruang<span className="brand-light">uang</span></span>
        </a>
        <p className="nav-caption">MENU UTAMA</p>
        <nav className="main-nav" aria-label="Navigasi utama">
          <a className={`nav-link ${activeNav === "dashboard" ? "active" : ""}`} href="#dashboard" aria-current={activeNav === "dashboard" ? "page" : undefined} onClick={() => setActiveNav("dashboard")}>
            <Icon name="dashboard" /><span>Dashboard</span>
          </a>
          <a className={`nav-link ${activeNav === "transaksi" ? "active" : ""}`} href="#transaksi" aria-current={activeNav === "transaksi" ? "page" : undefined} onClick={() => setActiveNav("transaksi")}>
            <Icon name="transactions" /><span>Transaksi</span>
          </a>
          <a className={`nav-link ${activeNav === "akun" ? "active" : ""}`} href="#akun" aria-current={activeNav === "akun" ? "page" : undefined} onClick={() => setActiveNav("akun")}>
            <Icon name="wallet" /><span>Akun</span>
          </a>
          <a className={`nav-link ${activeNav === "anggaran" ? "active" : ""}`} href="#anggaran" aria-current={activeNav === "anggaran" ? "page" : undefined} onClick={() => setActiveNav("anggaran")}>
            <Icon name="budget" /><span>Anggaran</span>
          </a>
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-card">
            <span className="privacy-icon"><Icon name="lock" /></span>
            <strong>Data tetap privat</strong>
            <p>Transaksimu terlindungi di database.</p>
          </div>
          <div className="profile">
            <span className="avatar">RU</span>
            <span className="profile-copy"><strong>Keuangan saya</strong><small>{user?.email}</small></span>
            <button className="text-button logout-button" type="button" onClick={logout}>Keluar</button>
          </div>
        </div>
      </aside>

      <main className="main-content" id="dashboard">
        <header className="topbar">
          <div className="breadcrumb"><span>RuangUang</span><span className="breadcrumb-slash">/</span><strong>{activeNav === "akun" ? "Akun & dompet" : activeNav === "anggaran" ? "Anggaran" : activeNav === "transaksi" ? "Transaksi" : "Dashboard"}</strong></div>
          <div className="topbar-right">
            <span className="today-label">{todayLabel}</span>
            <span className="top-avatar" aria-hidden="true">RU</span>
            <button className="button button-quiet top-logout" type="button" onClick={logout}>Keluar</button>
          </div>
        </header>
        <div className="page-content">
          {activeNav === "akun" ? (
            <WalletManagement
              accounts={accounts}
              transfers={transfers}
              onAdd={() => openWalletDialog()}
              onRename={(wallet) => openWalletDialog(wallet)}
              onDelete={deleteWallet}
              onTransfer={() => setTransferDialogOpen(true)}
            />
          ) : activeNav === "anggaran" ? (
            <BudgetManagement
              month={budgetMonth}
              budget={selectedBudget}
              spending={selectedMonthExpense}
              loading={selectedBudgetLoading}
              onMonthChange={setBudgetMonth}
              onSave={saveBudget}
            />
          ) : (
            <>
          <section className="welcome-row">
            <div>
              <p className="eyebrow">IKHTISAR</p>
              <h1>Ringkasan keuangan</h1>
              <p className="welcome-subtitle">Pantau saldo dan arus kas bulanan dalam satu tempat</p>
            </div>
            <button className="button button-primary" type="button" onClick={() => openDialog()}><Icon name="plus" />Catat transaksi</button>
          </section>

          <section className="summary-grid" aria-label="Ringkasan keuangan">
            <SummaryCard
              label="Total saldo"
              value={formatCurrency(balance)}
              icon="wallet"
              iconClass="mint-icon"
              className="balance-card"
              footnote={<><span className="footnote-dot" />Saldo dari semua transaksi</>}
            />
            <SummaryCard
              label="Pemasukan bulan ini"
              value={formatCurrency(monthlyIncome)}
              icon="income"
              iconClass="income-icon"
              footnote={<>Untuk {formatMonth(currentMonth)}</>}
            />
            <SummaryCard
              label="Pengeluaran bulan ini"
              value={formatCurrency(monthlyExpense)}
              icon="expense"
              iconClass="expense-icon"
              footnote={<>Untuk {formatMonth(currentMonth)}</>}
            />
          </section>

          <BudgetSummary
            budget={currentBudget}
            spending={monthlyExpense}
            month={currentMonth}
            onManage={() => {
              setBudgetMonth(currentMonth);
              setActiveNav("anggaran");
            }}
          />

          <section className="content-grid">
            <article className="panel transactions-panel" id="transaksi">
              <div className="panel-heading">
                <div><p className="eyebrow">AKTIVITAS TERBARU</p><h2>Transaksi</h2></div>
                <button className="button button-quiet" type="button" onClick={exportCsv}><Icon name="export" />Ekspor CSV</button>
              </div>
              <div className="toolbar">
                <label className="search-box">
                  <Icon name="search" />
                  <input type="search" placeholder="Cari transaksi..." aria-label="Cari transaksi" value={search} onChange={(event) => setSearch(event.target.value)} />
                </label>
                <label className="select-wrap">
                  <span className="sr-only">Filter jenis transaksi</span>
                  <select value={typeFilter} onChange={(event) => {
                    if (isTransactionFilter(event.target.value)) setTypeFilter(event.target.value);
                  }}>
                    <option value="all">Semua jenis</option><option value="income">Pemasukan</option><option value="expense">Pengeluaran</option>
                  </select>
                </label>
                <label className="select-wrap month-filter-wrap">
                  <span className="sr-only">Filter bulan</span>
                  <input type="month" aria-label="Filter bulan" value={monthFilter} onChange={(event) => setMonthFilter(event.target.value)} />
                </label>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>TRANSAKSI</th><th>KATEGORI</th><th>TANGGAL</th><th>JUMLAH</th><th><span className="sr-only">Aksi</span></th></tr></thead>
                  <tbody>
                    {visibleTransactions.map((transaction) => (
                      <tr key={transaction.id} className="transaction-row">
                        <td>
                          <div className="transaction-name">
                            <TransactionIcon type={transaction.type} />
                            <div className="transaction-copy"><strong>{transaction.description}</strong><span>{transaction.account || "Tunai"}</span></div>
                          </div>
                        </td>
                        <td><span className="category-cell"><span className="category-dot" />{transaction.category}</span></td>
                        <td>{formatDate(transaction.date)}</td>
                        <td><span className={`amount ${transaction.type}`}>{transaction.type === "income" ? "+" : "−"} {formatCurrency(transaction.amount)}</span></td>
                        <td>
                          <div className="row-actions">
                            <button className="icon-button" type="button" aria-label="Ubah transaksi" title="Ubah transaksi" onClick={() => openDialog(transaction)}><Icon name="edit" /></button>
                            <button className="icon-button delete-button" type="button" aria-label="Hapus transaksi" title="Hapus transaksi" onClick={() => deleteTransaction(transaction)}><Icon name="delete" /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {visibleTransactions.length === 0 && (
                  <div className="empty-state">
                    <span className="empty-icon"><Icon name="empty" /></span>
                    <strong>{hasFilters ? "Transaksi tidak ditemukan" : "Belum ada transaksi"}</strong>
                    <p>{hasFilters ? "Coba ubah kata kunci atau hapus filter yang dipilih." : "Mulai catat pemasukan atau pengeluaran pertamamu."}</p>
                    {!hasFilters && <button className="button button-primary button-small" type="button" onClick={() => openDialog()}>Catat transaksi</button>}
                  </div>
                )}
              </div>
              <div className="table-footer">
                <span>{visibleTransactions.length} transaksi</span>
                <button className="text-button" type="button" onClick={clearFilters}>Hapus filter</button>
              </div>
            </article>

            <aside className="panel insight-panel">
              <div className="panel-heading insight-heading">
                <div><p className="eyebrow">SOROTAN</p><h2>Pengeluaran</h2></div>
                <span className="month-pill">{formatMonth(currentMonth)}</span>
              </div>
              <div className="spending-total"><span>Total bulan ini</span><strong>{formatCurrency(monthlyExpense)}</strong></div>
              <div className="category-list">
                {spendingByCategory.length === 0
                  ? <p className="breakdown-empty">Belum ada pengeluaran bulan ini.</p>
                  : spendingByCategory.slice(0, 5).map(([category, amount], index) => (
                    <div className="category-row" key={category}>
                      <div className="category-meta"><span>{category}</span><strong>{formatCurrency(amount)}</strong></div>
                      <div className="category-track"><div className="category-bar" style={{ width: `${Math.max(3, (amount / monthlyExpense) * 100)}%`, backgroundColor: CATEGORY_COLORS[index % CATEGORY_COLORS.length] }} /></div>
                    </div>
                  ))}
              </div>
              <div className="insight-note">
                <span className="note-sparkle">✳</span>
                <p>{topCategory ? `${topCategory[0]} menjadi pengeluaran terbesarmu bulan ini (${topCategoryShare}% dari total).` : "Catat transaksimu untuk melihat ringkasan pengeluaran."}</p>
              </div>
            </aside>
          </section>
          <footer className="page-footer">
            <span>RuangUang {new Date().getFullYear()}</span><span>Dibuat untuk mengelola keuangan dengan lebih sadar.</span>
          </footer>
            </>
          )}
        </div>
      </main>
      <TransactionDialog
        open={dialogOpen}
        transaction={editingTransaction}
        accounts={accounts}
        onClose={closeDialog}
        onSave={saveTransaction}
      />
      <WalletDialog
        open={walletDialogOpen}
        wallet={editingWallet}
        onClose={closeWalletDialog}
        onSave={saveWallet}
      />
      <TransferDialog
        open={transferDialogOpen}
        accounts={accounts}
        onClose={() => setTransferDialogOpen(false)}
        onSave={saveTransfer}
      />
      {toast && <div className="toast visible" role="status" aria-live="polite">{toast}</div>}
    </div>
  );
}

export default App;
