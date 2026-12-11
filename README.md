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

## Inspector komponen (development)

Saat menjalankan `npm run dev`, tahan `Alt` + `Ctrl` + `Shift` lalu arahkan kursor ke bagian UI. Inspector menampilkan nama komponen, lokasi file, dan cuplikan sumbernya. Lepaskan tombol modifier atau tekan `Esc` untuk menutupnya. Inspector dan kode sumbernya tidak disertakan dalam build production.

## Backend

Endpoint utama:

- `POST /api/auth/register` dan `POST /api/auth/login`
- `POST /api/auth/logout` dan `GET /api/auth/me`
- `GET /api/transactions`
- `POST /api/transactions/import` untuk migrasi data lokal lama
- `POST /api/transactions`, `PUT /api/transactions/:id`, `DELETE /api/transactions/:id`
- `GET /api/health`

Kata sandi di-hash dengan bcrypt. Sesi memakai cookie `HttpOnly`, transaksi dibatasi ke pemilik akun, dan endpoint masuk/daftar diberi rate limit.

## Production

Jalankan `npm run build`, lalu set `NODE_ENV=production` dan `SESSION_SECRET` acak minimal 32 karakter sebelum `npm start`. Build menghasilkan frontend di `dist` dan backend JavaScript terkompilasi di `server-dist`. Gunakan HTTPS agar cookie sesi aman. PGlite menyimpan database pada filesystem lokal, jadi hosting harus menyediakan disk persisten dan menjalankan satu instance backend. Untuk beberapa instance atau database terkelola, pindahkan database ke PostgreSQL server terpisah.
