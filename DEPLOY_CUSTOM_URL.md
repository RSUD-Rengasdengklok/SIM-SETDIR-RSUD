# Panduan Mengubah Alamat Deploy ke `simsetdir.github.io` & Domain Custom (`CNAME`)

Aplikasi **SIM-SETDIR RSUD** sudah dikonfigurasi dengan jalur aset relatif (`base: './'`), penanda `.nojekyll`, `404.html`, dan dukungan `CNAME` otomatis sehingga dapat langsung dijalankan di alamat root `https://simsetdir.github.io/` maupun domain rumah sakit sendiri tanpa mengubah kode sumber.

---

## Opsi 1 (Gratis & Paling Cepat): Mengubah `chandmdk` Menjadi `simsetdir` di GitHub Pages

Di GitHub Pages, bagian depan URL (`chandmdk.github.io`) adalah **nama akun atau GitHub Organization**. Agar akun pribadi `chandmdk` tetap aman dan alamat berubah menjadi **`https://simsetdir.github.io/`** (atau **`https://simsetdir-rsud.github.io/`** jika nama `simsetdir` sudah terpakai):

1. **Buat GitHub Organization Gratis**
   - Masuk ke GitHub → klik ikon **`+`** di pojok kanan atas → pilih **New organization**.
   - Pilih paket **Free**, lalu isi **Organization account name** dengan `simsetdir` (atau `simsetdir-rsud`).
2. **Buat Repositori Root Pages**
   - Di dalam Organization tersebut, buat repositori **Public** baru dengan nama persis sama dengan nama Organization + `.github.io`:
     - Jika Organization = `simsetdir` → nama repo = **`simsetdir.github.io`**
     - Jika Organization = `simsetdir-rsud` → nama repo = **`simsetdir-rsud.github.io`**
   - Kirim (*push*) seluruh kode proyek ini (termasuk `firebase-applet-config.json`) ke cabang `main` repositori baru tersebut.
3. **Aktifkan GitHub Pages**
   - Buka repositori baru → **Settings → Pages → Build and deployment → Source** → pilih **GitHub Actions**.
   - Setelah workflow hijau, aplikasi langsung aktif di **`https://simsetdir.github.io/`** (HTTPS otomatis, tanpa akhiran `/SIM-SETDIR-RSUD/`).
4. **Wajib — Daftarkan Domain Baru di Firebase Console**
   - Buka Firebase Console proyek **`friendly-reality-9v0ns`** → **Authentication → Settings → Authorized domains → Add domain**.
   - Tambahkan **`simsetdir.github.io`** (atau `simsetdir-rsud.github.io` sesuai langkah 2) agar login Google Super Admin berjalan normal.

---

## Opsi 2 (Domain Mandiri RSUD via `CNAME` Otomatis)

Jika suatu saat RSUD ingin memakai domain resmi sendiri (contoh: `simsetdir.rsudanda.go.id` atau `simsetdir.my.id`):

1. **Atur DNS di Panel Domain Anda**
   - Tambahkan record **CNAME**:
     - **Host / Name**: `simsetdir` (atau subdomain yang diinginkan)
     - **Target / Value**: `simsetdir.github.io` (atau `chandmdk.github.io` sesuai pemilik repo)
2. **Isi Variabel `CUSTOM_DOMAIN` di GitHub**
   - Buka repositori GitHub → **Settings → Secrets and variables → Actions → tab Variables → New repository variable**.
   - **Name**: `CUSTOM_DOMAIN`
   - **Value**: `simsetdir.rsudanda.go.id` (tanpa `https://`)
   - Workflow deploy otomatis membuat berkas `dist/CNAME` setiap kali deploy.
3. **Aktifkan HTTPS & Daftarkan di Firebase**
   - Di **Settings → Pages**, pastikan **Enforce HTTPS** aktif setelah DNS terverifikasi.
   - Tambahkan `simsetdir.rsudanda.go.id` ke **Firebase Console → Authentication → Settings → Authorized domains**.
