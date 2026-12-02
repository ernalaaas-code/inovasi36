# Dashboard Inventarisasi Inovasi BPS se-Banten

Aplikasi web fullstack **Flask + MariaDB** bertema **BPS Official Modern** untuk memantau, mengelola, menganalisis, dan mengekspor data inventarisasi inovasi BPS Provinsi Banten serta 8 BPS Kabupaten/Kota se-Provinsi Banten.

## Fitur Utama

- **Dashboard Analitik 1 Halaman**: Visualisasi interaktif (*click-to-filter*) untuk sebaran inovasi per satuan kerja, proporsi kategori (*Aplikasi/SI* vs *Non-Aplikasi*), tren bulan mulai pemberlakuan (Jan–Des), serta sorotan daftar inovasi.
- **Akses Publik + Login Khusus CRUD**: Pengunjung dapat langsung melihat dashboard, katalog, detail inovasi, dan ekspor data **tanpa login**. Login hanya diperlukan untuk menambah, mengubah, atau menghapus data.
- **Kontrol Akses 2 Role Berbasis Wilayah**:
  - **Admin Provinsi (`admin3600`)**: Akses penuh CRUD ke seluruh 9 satuan kerja serta **Manajemen Pengguna**.
  - **Admin Kabupaten/Kota (`admin3601`–`admin3674`)**: Dapat melihat seluruh inovasi, namun CRUD dibatasi hanya pada satuan kerjanya masing-masing.
- **Pengaturan Akun (Ubah Password)**: Setiap pengguna yang login dapat mengganti password sendiri secara aman (hash `scrypt` via Werkzeug).
- **Katalog Lengkap & Ekspor Data**: Pencarian teks penuh, filter multi-kriteria, sorting kolom, pagination, tampilan tabel/kartu, serta ekspor **Excel (`.xlsx`)** dan **CSV**.
- **Siap Intranet / Offline**: Tailwind CSS v4 dan ikon SVG sudah dibundel lokal di folder `static/`.

## Struktur Proyek

```text
├── app.py                     # Server Flask, sesi autentikasi, RBAC, ekspor CSV/Excel, REST API
├── db.py                      # Koneksi MariaDB, inisialisasi skema, seeding 9 akun awal, hashing password
├── schema.sql                 # Skema SQL MariaDB/MySQL (database inovasi36, tabel inventarisasi_inovasi & user)
├── requirements.txt           # Dependensi Python
├── .env.example               # Template konfigurasi lingkungan (salin menjadi .env)
├── .gitignore                 # Mengecualikan .env, __pycache__, dan file Excel mentah
├── templates/
│   └── index.html             # Antarmuka dashboard, katalog, manajemen pengguna, dan login
└── static/
    ├── favicon.svg            # Favicon tri-warna BPS
    ├── css/styles.css         # Gaya tambahan dan utilitas tampilan
    └── js/
        ├── app.js             # Logika frontend & grafik SVG interaktif
        └── tailwindcss-browser.js  # Tailwind CSS v4 lokal
```

## Instalasi & Menjalankan Lokal

1. **Siapkan Database MariaDB / MySQL**:
   - Buat database `inovasi36` (bisa melalui HeidiSQL atau menjalankan [schema.sql](schema.sql)):
     ```sql
     CREATE DATABASE IF NOT EXISTS inovasi36 CHARACTER SET utf8mb4 COLLATE utf8mb4_uca1400_ai_ci;
     ```
2. **Instal Dependensi Python (Python 3.10+)**:
   ```bash
   pip install -r requirements.txt
   ```
3. **Konfigurasi Lingkungan**:
   - Salin `.env.example` menjadi `.env`, lalu isi kredensial MariaDB serta `FLASK_SECRET_KEY` acak:
     ```bash
     cp .env.example .env
     ```
4. **Jalankan Aplikasi**:
   ```bash
   python app.py
   ```
   Saat pertama kali dijalankan, `db.init_db()` otomatis memastikan tabel tersedia dan membuat 9 akun awal jika tabel `user` masih kosong.
5. Buka browser ke `http://127.0.0.1:5000`.

## Daftar 9 Akun Awal (`inovasi36.user`)

Password awal seluruh akun: **`123456`** *(segera ubah melalui menu **Pengaturan Akun** setelah login)*.

| Username | Role | Satuan Kerja |
|---|---|---|
| `admin3600` | `Admin Provinsi` | BPS Provinsi Banten (Semua 9 Satker) |
| `admin3601` | `Admin Kabupaten/Kota` | BPS Kab. Pandeglang |
| `admin3602` | `Admin Kabupaten/Kota` | BPS Kab. Lebak |
| `admin3603` | `Admin Kabupaten/Kota` | BPS Kab. Tangerang |
| `admin3604` | `Admin Kabupaten/Kota` | BPS Kab. Serang |
| `admin3671` | `Admin Kabupaten/Kota` | BPS Kota Tangerang |
| `admin3672` | `Admin Kabupaten/Kota` | BPS Kota Cilegon |
| `admin3673` | `Admin Kabupaten/Kota` | BPS Kota Serang |
| `admin3674` | `Admin Kabupaten/Kota` | BPS Kota Tangerang Selatan |

## Ringkasan Endpoint API

- `GET /api/auth/me` — Status sesi & ringkasan jumlah inovasi
- `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/change-password` — Autentikasi & ubah password akun sendiri
- `GET /api/innovations` — Daftar inovasi (publik, tanpa login)
- `POST /api/innovations`, `PUT /api/innovations/<id>`, `DELETE /api/innovations/<id>` — CRUD inovasi (login + pembatasan satker)
- `GET /api/innovations/export` & `GET /api/innovations/export.xlsx` — Ekspor CSV & Excel sesuai filter
- `GET /api/users`, `POST /api/users`, `PUT /api/users/<username>`, `DELETE /api/users/<username>` — Manajemen pengguna (khusus `Admin Provinsi`)
