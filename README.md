# SmartBK Admin

Panel web untuk **Guru BK** yang mengelola asesmen, siswa, dan hasil bimbingan konseling di SmartBK. Panel ini bekerja berdampingan dengan aplikasi Android siswa (`smartbk-app`) dan memakai database Supabase yang sama.

## Fitur

- **Dashboard**: ringkasan jumlah siswa, asesmen, dan hasil yang masuk.
- **Kelola Asesmen**: membuat asesmen, menentukan tingkat kelas (X, XI, XII) yang boleh mengerjakan, dan mengatur dimensi penilaian.
- **Form Builder / Kelola Soal**: menambah, mengubah, dan mengurutkan soal serta opsi jawaban untuk tiap asesmen.
- **Hasil Asesmen**: melihat hasil per siswa dan per kelas, serta mengunduh hasil dalam bentuk PDF.
- **Kelola Siswa**: tambah dan ubah data siswa, import data siswa lewat Excel, dan proses naik kelas.
- **Akun**: login admin, lupa password, dan ganti password.
- **Mode gelap** dan tampilan responsif (desktop dan HP).

## Teknologi

| Bagian | Teknologi |
| --- | --- |
| Framework | Next.js (App Router) |
| Styling | Tailwind CSS |
| Ikon | lucide-react |
| Backend dan database | Supabase (Auth, PostgreSQL, Row Level Security) |
| Deploy | Vercel |

## Struktur Folder

```
src/
├── app/
│   ├── layout.tsx          # layout utama dan metadata (judul, ikon tab)
│   ├── login/              # halaman login admin
│   └── admin/
│       ├── layout.tsx      # sidebar, navigasi, dan perlindungan sesi admin
│       ├── page.tsx        # dashboard
│       ├── assessments/    # kelola asesmen
│       ├── questions/      # kelola soal
│       ├── results/        # hasil asesmen
│       └── students/       # kelola siswa
└── lib/
    └── useAdminAuth.ts     # hook pengecekan sesi dan peran admin
public/
└── logo.png                # logo SmartBK
```

## Menjalankan di Komputer Sendiri

1. Pastikan Node.js 18 atau lebih baru sudah terpasang.
2. Pasang dependensi:

   ```bash
   npm install
   ```

3. Buat file `.env.local` di root project:

   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=isi_anon_key_supabase
   ```

4. Jalankan server pengembangan:

   ```bash
   npm run dev
   ```

5. Buka `http://localhost:3000` di browser.

## Skrip

| Perintah | Fungsi |
| --- | --- |
| `npm run dev` | Menjalankan mode pengembangan |
| `npm run build` | Membuat build produksi |
| `npm run start` | Menjalankan hasil build |
| `npm run lint` | Memeriksa kode dengan ESLint |

## Hak Akses

Hanya akun dengan peran `admin` (Guru BK) di tabel `profiles` yang dapat membuka halaman `/admin`. Akun siswa dialihkan ke halaman login. Pembatasan data di sisi database dijaga oleh Row Level Security di Supabase.

## Deploy

Project ini dideploy ke Vercel. Setiap push ke branch utama memicu deploy otomatis. Isi environment variable yang sama dengan `.env.local` di pengaturan project Vercel.

## Keamanan

- Jangan pernah meng-commit `.env.local` atau service role key Supabase.
- Hanya anon key yang boleh dipakai di sisi klien.

## Proyek Terkait

- **smartbk-app**: aplikasi Android siswa (Expo React Native) untuk mengerjakan asesmen dan melihat hasil.

## Pengembang

Gusnaldi Rayhan Putra Hidayat, XII RPL 2.