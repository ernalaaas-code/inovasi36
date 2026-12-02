# Panduan Hosting Gratis di PythonAnywhere (Flask + MySQL)

Ikuti langkah berikut untuk memublikasikan dashboard **Inventarisasi Inovasi BPS se-Banten** secara gratis ke internet di `https://<username>.pythonanywhere.com`.

## 1. Upload Proyek ke GitHub
Pastikan seluruh file proyek (kecuali `.env`, `__pycache__/`, dan `*.xlsx`) sudah diunggah ke repository GitHub Anda, termasuk `wsgi.py` dan `seed_data.sql`.

## 2. Buat Akun & Database MySQL di PythonAnywhere
1. Daftar akun gratis (*Create a Beginner account*) di [pythonanywhere.com](https://www.pythonanywhere.com/).
2. Masuk ke tab **Databases**.
3. Di bagian **MySQL**, atur **MySQL password** Anda (catat password ini), lalu klik **Initialize MySQL**.
4. Di bagian **Create a database**, ketik `inovasi36` lalu klik **Create**.
   - Nama database lengkap Anda akan menjadi: `<username>$inovasi36`
   - Host MySQL Anda: `<username>.mysql.pythonanywhere-services.com`

## 3. Clone Repo & Instal Dependensi (Bash Console)
1. Buka tab **Consoles** → klik **Bash**.
2. Jalankan perintah berikut (ganti `<github-user>` dan `<nama-repo>`):
   ```bash
   git clone https://github.com/<github-user>/<nama-repo>.git inovasi
   cd inovasi
   python3.11 -m venv venv
   source venv/bin/activate
   pip install -r requirements.txt
   ```

## 4. Buat File `.env` di PythonAnywhere
Masih di dalam folder `~/inovasi` pada Bash Console, jalankan perintah berikut (ganti `<username>` dan `<password-mysql>`):
```bash
SECRET=$(python -c "import secrets; print(secrets.token_hex(32))")
cat > .env << EOF
DB_HOST=<username>.mysql.pythonanywhere-services.com
DB_PORT=3306
DB_USER=<username>
DB_PASSWORD=<password-mysql>
DB_NAME=<username>\$inovasi36
FLASK_SECRET_KEY=$SECRET
FLASK_COOKIE_SECURE=true
EOF
```

## 5. Impor Skema & 24 Data Inovasi ke MySQL
Masih di Bash Console dalam folder `~/inovasi`, jalankan:
```bash
mysql -u <username> -h <username>.mysql.pythonanywhere-services.com -p '<username>$inovasi36' < seed_data.sql
```
Masukkan password MySQL Anda saat diminta. Tabel `inventarisasi_inovasi` (berisi 24 data) dan tabel `user` akan otomatis dibuat.

## 6. Konfigurasi Web App (Tab Web)
1. Buka tab **Web** → klik **Add a new web app** → pilih **Manual configuration** → pilih **Python 3.11**.
2. Di bagian **Virtualenv**, isi path virtualenv:
   ```text
   /home/<username>/inovasi/venv
   ```
3. Di bagian **Code** → klik link file **WSGI configuration file** (`/var/www/<username>_pythonanywhere_com_wsgi.py`), hapus seluruh isi lamanya, lalu ganti dengan:
   ```python
   import sys
   path = '/home/<username>/inovasi'
   if path not in sys.path:
       sys.path.insert(0, path)

   from wsgi import application
   ```
   Klik **Save**.
4. Di bagian **Static files**, tambahkan:
   - **URL**: `/static/`
   - **Directory**: `/home/<username>/inovasi/static`
5. Di bagian **Security**, aktifkan **Force HTTPS** (Enabled).
6. Klik tombol hijau **Reload `<username>.pythonanywhere.com`** di bagian atas.

## 7. Selesai & Keamanan Akun
- Buka `https://<username>.pythonanywhere.com` di browser — dashboard langsung tampil secara publik tanpa login.
- Saat pertama kali dimuat, `wsgi.py` otomatis membuat 9 akun (`admin3600`–`admin3674`) dengan password awal `123456`.
- **Segera login** dengan masing-masing akun dan ganti password melalui menu **Pengaturan Akun**.
- Untuk update kode di kemudian hari, cukup jalankan `cd ~/inovasi && git pull` di Bash Console lalu klik **Reload** di tab **Web**.
