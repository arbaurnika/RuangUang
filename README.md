# RuangUang

Aplikasi catatan keuangan dengan TypeScript, React, Vite, Express, dan PGlite (PostgreSQL tertanam).

## Menjalankan secara lokal

```bash
npm install
npm run dev
```

Buka `http://localhost:5173`, lalu buat akun. Perintah tersebut menjalankan frontend Vite dan API Express. Saat backend pertama kali menyala, skema database dibuat otomatis. Kode frontend dan backend menggunakan TypeScript dengan pemeriksaan tipe ketat.

Jalankan `npm run typecheck` untuk memeriksa tipe tanpa membuat build.

Database tersimpan persisten di `.data/postgres`. Pada mode development, secret sesi dibuat otomatis di `.data/session-secret`. Kedua lokasi ini diabaikan oleh Git. Jangan menghapus `.data` jika ingin mempertahankan database.

Jika sebelumnya ada transaksi di `localStorage` browser, aplikasi akan mencoba memindahkannya ke database setelah akun masuk. Data lokal hanya dihapus setelah proses impor dan pembacaan ulang berhasil.

### Deploy gratis ke Railway

1. Push project ke GitHub, lalu buat project Railway dari repository tersebut.
2. Pada service aplikasi, atur build command `npm run build` dan start command `npm start`.
3. Tambahkan volume dengan mount path `/data`.
4. Tambahkan variable `NODE_ENV=production`, `DATABASE_PATH=/data/postgres`, dan `SESSION_SECRET` acak minimal 32 karakter. Buat secret secara lokal dengan:

   ```bash
   node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
   ```

5. Deploy, lalu aktifkan public domain pada pengaturan Networking. Railway menyediakan `PORT` otomatis; backend memakai nilai tersebut dan mempertahankan `API_PORT` untuk development lokal.
6. Periksa `https://<domain>/api/health`, lalu daftarkan akun.

Volume menyimpan database agar tetap ada setelah restart/deploy. Database lokal di `.data/postgres` tidak ikut terunggah otomatis; siapkan migrasi data terlebih dahulu jika ingin membawa akun dan transaksi yang sudah ada. Paket gratis memiliki batas resource dan volume, serta service dapat tidur saat tidak aktif. Jangan simpan secret di Git.

## Inspector komponen (development)

Saat menjalankan `npm run dev`, tahan `Alt` + `Ctrl` + `Shift` lalu arahkan kursor ke bagian UI. Inspector menampilkan nama komponen, lokasi file, dan cuplikan sumbernya. Lepaskan tombol modifier atau tekan `Esc` untuk menutupnya. Inspector dan kode sumbernya tidak disertakan dalam build production.

## Backend

Endpoint utama:

- `POST /api/auth/register` dan `POST /api/auth/login`
- `POST /api/auth/logout` dan `GET /api/auth/me`
- `GET /api/accounts`, `POST /api/accounts`, `PUT /api/accounts/:id`, `DELETE /api/accounts/:id`
- `GET /api/transfers` dan `POST /api/transfers`
- `GET /api/budgets/:month` dan `PUT /api/budgets/:month` untuk anggaran bulanan (`YYYY-MM`)
- `GET /api/transactions`
- `POST /api/transactions/import` untuk migrasi data lokal lama
- `POST /api/transactions`, `PUT /api/transactions/:id`, `DELETE /api/transactions/:id`
- `GET /api/health`

Kata sandi di-hash dengan bcrypt. Sesi memakai cookie `HttpOnly`, transaksi dibatasi ke pemilik akun, dan endpoint masuk/daftar diberi rate limit.

Setiap akun baru dimulai dengan saldo Rp 0. Pemasukan dan pengeluaran dicatat ke akun yang dipilih; saldo akun dihitung dari transaksi tersebut. Transfer disimpan terpisah sebagai perpindahan saldo, sehingga tidak dihitung sebagai pemasukan atau pengeluaran dan tidak mengubah total saldo gabungan. Transfer melebihi saldo yang tersedia ditolak. Saat akun dihapus, seluruh transaksi dan transfer terkait ikut dihapus permanen. Transaksi akun lama otomatis dikaitkan ke akun dengan nama yang sama saat database diperbarui.

Anggaran disimpan terpisah untuk setiap pengguna dan bulan. Penggunaan dihitung dari transaksi pengeluaran; halaman Anggaran menampilkan persentase pemakaian dan sisa batas, memberi peringatan mulai 80%, serta notifikasi saat transaksi membuat pengeluaran melewati batas.

## Production

Jalankan `npm run build`, lalu set `NODE_ENV=production` dan `SESSION_SECRET` acak minimal 32 karakter sebelum `npm start`. Build menghasilkan frontend di `dist` dan backend JavaScript terkompilasi di `server-dist`. Gunakan HTTPS agar cookie sesi aman. PGlite menyimpan database pada filesystem lokal, jadi hosting harus menyediakan disk persisten dan menjalankan satu instance backend. Untuk beberapa instance atau database terkelola, pindahkan database ke PostgreSQL server terpisah.
