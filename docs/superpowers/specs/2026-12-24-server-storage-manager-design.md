# Desain: Server Storage Manager

Tanggal: 2026-12-24
Target server: `10.122.130.202` — **Microsoft Windows Server 2019 Standard** (`10.0.17763 Build 17763`, x64, VMware, hostname `S016EGSSKMPR`, 4 vCPU, 8 GB RAM, Locale Indonesia / `SE Asia Standard Time`, **offline / tanpa koneksi internet**)
Status: Disetujui pengguna — lanjut ke rencana implementasi

## 1. Tujuan & Alasan

Membangun aplikasi web bergaya Google Drive bernama **Server Storage Manager** untuk dijalankan di server Windows lokal pada IP `10.122.130.202` dan diakses oleh pengguna internal satu jaringan (LAN/Wi-Fi/VPN) tanpa login. Aplikasi memungkinkan pengguna melihat **seluruh drive** (`C:\`, `D:\`, `E:\`, dst.) beserta **semua folder server**, sekaligus mengelola file (upload, download, preview, cari, pindah, salin, hapus/pulihkan) lewat browser.

Karena server tujuan masih benar-benar kosong (tanpa Laragon, Apache, Nginx, MySQL, atau Node.js), hasil build dikemas menjadi **1 folder portable siap tempel** yang bisa langsung dijalankan di server Windows dengan klik `start.bat`.

## 2. Target (Goals), Non-Goals, & Anti-Goals

### Goals
- Menampilkan seluruh drive lokal Windows yang tersedia lengkap dengan label volume, tipe filesystem, total kapasitas, terpakai, dan sisa ruang.
- Navigasi semua folder di server dengan tampilan ala Google Drive (sidebar, breadcrumb, tampilan Grid & List, sort, multi-select).
- Upload file dan folder (drag & drop maupun file/folder picker) secara **streaming** ke disk tanpa membebani RAM, disertai progress bar, pembatalan, dan pilihan saat nama bentrok (lewati / timpa / ganti nama otomatis).
- Download file tunggal (mendukung HTTP `Range` untuk seek video/audio) dan download folder atau banyak item sekaligus sebagai **streaming ZIP**.
- Operasi manajemen: buat folder baru, ganti nama, salin, pindah, hapus ke **Sampah (Trash)** dengan opsi pulihkan atau hapus permanen.
- Preview langsung di browser untuk gambar, video, audio, PDF, dan file teks/kode/log/JSON/CSV/Markdown (dibatasi ukuran agar ringan).
- Pencarian file/folder di dalam drive atau folder saat ini (dengan batas kedalaman/hasil dan pembatalan agar server tidak macet).
- Favorit (Starred), file terbaru yang diakses/diubah lewat aplikasi, dan **Log Aktivitas** tersimpan di database lokal SQLite.
- Kemasan **1 folder portable** Windows Server 2019 x64 (`start.bat`, `stop.bat`, `allow-firewall.bat`, `install-autostart.bat`, `uninstall-autostart.bat`, `config.json`, runtime `node.exe` bawaan).

### Non-Goals
- Sistem akun, login, registrasi, atau pembatasan hak akses per user (diputuskan pengguna: tanpa login karena murni jaringan internal).
- Ekspos ke internet publik, setup HTTPS/TLS otomatis, atau reverse proxy.
- Kolaborasi edit dokumen real-time (seperti Google Docs/Sheets).
- Pengelolaan permission NTFS/ACL Windows.
- Background indexing daemon yang memindai seluruh harddisk secara terus-menerus.

### Anti-Goals (Hal yang Harus Dihindari)
- **Menghapus atau merusak folder aplikasi sendiri** (`runtime/`, `server/`, `public/`, `data/ssm.db`, `config.json`) lewat UI.
- **Salah hapus folder sistem Windows secara tidak sengaja** (`C:\Windows`, `C:\Program Files`, `C:\Program Files (x86)`, `C:\ProgramData`, `C:\System Volume Information`, `C:\$Recycle.Bin`, serta root drive `X:\`) tanpa penandaan jelas dan konfirmasi ganda.
- **Crash atau macet saat membaca folder terkunci/junction rusak** (`EPERM`, `EACCES`, `EBUSY`, `ENOENT`) — server harus melewati item yang gagal di-stat dan tetap menampilkan isi folder lainnya.
- **Boros RAM saat upload/download file besar** — seluruh transfer harus streaming langsung ke/dari disk.

> **Catatan keamanan:** Karena aplikasi sengaja berjalan **tanpa login**, siapa pun yang terhubung ke jaringan lokal dan membuka `http://10.122.130.202:<port>` memiliki akses penuh ke seluruh drive server. **Jangan** lakukan port-forwarding port ini ke internet publik.

## 3. Batasan & Asumsi Lingkungan

- **OS target:** Microsoft Windows Server 2019 Standard (`10.0.17763 Build 17763`, x64, 4 vCPU, 8 GB RAM — ~5,28 GB tersedia, VMware, Locale Indonesia / WIB).
- **Konektivitas:** **100% offline (tanpa internet)** — hanya jaringan internal LAN. Tidak boleh ada CDN eksternal, Google Fonts CDN, telemetry, atau `npm install` di server tujuan. Seluruh aset (JS, CSS, ikon `lucide-react`, font sistem/lokal) dan `node_modules` produksi wajib ter-bundel di dalam folder portable.
- **Auto-start wajib:** server harus otomatis menyala kembali saat Windows restart tanpa perlu login RDP (Task Scheduler `ONSTART` melalui `install-autostart.bat`, dilengkapi retry/restart otomatis jika proses berhenti).
- **IP & jaringan:** `10.122.130.202` di jaringan internal. Aplikasi bind ke `0.0.0.0:<port>`.
- **Port default:** `3000` (`http://10.122.130.202:3000`; menghindari bentrok default port `80`/HTTP.sys/IIS di Windows Server 2019 dan tidak butuh hak Administrator hanya untuk start). Pengguna dapat mengubahnya ke `80` di `config.json` jika port `80` kosong.
- **Runtime:** Node.js v24.x (`v24.22.1` x64 di mesin pengembang; didukung di Windows Server 2019 Build 17763) menggunakan modul bawaan `node:sqlite` (`DatabaseSync`) — tanpa addon native C++ sehingga aman untuk portable Windows.
- **Catatan runtime VC++:** `node.exe` resmi Windows x64 bersifat self-contained untuk Windows Server 2019; saat deploy awal tetap diverifikasi di `README-DEPLOY.txt` dengan membuka `start.bat` langsung.
- **Bahasa UI & format lokal:** Bahasa Indonesia (`id-ID`, WIB).

## 4. Pendekatan Teknis (Approaches)

| Opsi | Deskripsi | Trade-off | Status |
|---|---|---|---|
| **1. Node.js + SQLite (`node:sqlite`) + React/Vite (Portable)** | Satu proses Node.js menyajikan API + hasil build frontend statis; SQLite bawaan Node 24; dikemas bersama `node.exe` dan `start.bat`. | Ada langkah build frontend saat development, tapi hasil akhirnya 1 folder portable tanpa install apa pun di server Windows kosong dan sangat kuat untuk streaming file besar. | **Dipilih** |
| 2. PHP + MySQL/SQLite (Laragon/Apache) | Mengandalkan Laragon/Apache/PHP di server tujuan. | Server tujuan kosong sehingga harus install/konfigurasi web server + batas `upload_max_filesize`/`post_max_size`/timeout PHP. | Tidak dipilih |
| 3. Python (FastAPI) + SQLite | Backend Python menyajikan API + frontend build. | Memerlukan setup environment/paket Python di server kosong; kurang praktis untuk paket folder siap tempel di Windows. | Tidak dipilih |

## 5. Rancangan Arsitektur

### Struktur Folder Source (Development)
```text
ServerStorageManager/
├── server/
│   ├── src/
│   │   ├── index.js            # Entrypoint Express, bind 0.0.0.0, static UI + SPA fallback
│   │   ├── config.js           # Load config.json & env override
│   │   ├── db.js               # Init node:sqlite (data/ssm.db) + schema migrations
│   │   ├── paths.js            # Normalisasi path Windows, deteksi protected/system path
│   │   ├── drives.js           # Enumerasi drive Windows (Get-CimInstance + fallback fs.statfs)
│   │   ├── trash.js            # Logika pindah/pulihkan/hapus permanen (.ssm-trash per drive)
│   │   ├── search.js           # Pencarian terbatas & ter-stream/abortable
│   │   └── routes/
│   │       ├── drives.js       # GET /api/drives
│   │       ├── files.js        # List, info, mkdir, rename, copy, move, delete, preview, raw, upload, zip
│   │       ├── search.js       # GET /api/search
│   │       ├── trash.js        # GET /api/trash, restore, delete, empty
│   │       ├── favorites.js    # GET/POST/DELETE /api/favorites
│   │       └── activity.js     # GET /api/activity
│   └── test/                   # Unit & integration test (node:test)
├── web/
│   ├── src/
│   │   ├── components/         # Sidebar, TopBar, DriveCard, FileGrid, FileList, PreviewModal, UploadDrawer, MoveCopyModal, ConfirmDialog
│   │   ├── lib/api.js          # Fetch & XHR upload with progress/cancel
│   │   ├── lib/format.js       # Format ukuran, tanggal, ekstensi/ikon
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── index.html
│   └── vite.config.js
├── scripts/
│   └── package-portable.mjs    # Build web + salin server, node_modules prod, runtime node.exe, script .bat
├── config.json
├── package.json
└── docs/
```

### Struktur Folder Hasil Paket (`dist-portable/ServerStorageManager/`)
```text
ServerStorageManager/
├── runtime/node.exe            # Node.js v24 Windows x64 (disalin dari mesin build)
├── server/                     # Kode backend + node_modules produksi
├── public/                     # Hasil build frontend React/Vite
├── data/                       # Dibuat otomatis saat pertama kali jalan (ssm.db)
├── config.json                 # { "host": "0.0.0.0", "port": 3000, "maxSearchResults": 500, ... }
├── start.bat                   # Menjalankan server (mode standar), menampilkan URL akses LAN (IP:port), PID & log file
├── stop.bat                    # Menghentikan proses server yang berjalan via data/server.pid
├── allow-firewall.bat          # (Run as Admin) Membuka port di Windows Defender Firewall
├── install-autostart.bat       # (Run as Admin) Opsional: daftar Task Scheduler agar otomatis jalan saat boot (background)
├── uninstall-autostart.bat     # (Run as Admin) Menghapus Task Scheduler auto-start
└── README-DEPLOY.txt           # Panduan tempel & jalankan singkat di Windows Server 2019 (10.122.130.202)
```

### Deteksi Drive Windows (`drives.js`)
- Utama: menjalankan PowerShell dengan `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,VolumeName,DriveType,Size,FreeSpace,FileSystem | ConvertTo-Json -Compress` (dicache 15 detik, timeout 5 detik, JSON tidak terpengaruh pemisah desimal lokal Indonesia). `wmic` tidak dipakai karena sudah deprecated/dihapus pada Windows terbaru.
- Filter jenis drive:
  - `DriveType=3` (Local Fixed Disk) dan `DriveType=2` (Removable/USB) selalu ditampilkan.
  - `DriveType=4` (Mapped Network Drive) ditampilkan dengan badge `Jaringan` hanya jika dapat diakses cepat (timeout pendek agar drive offline tidak menggantung).
  - `DriveType=5` (Optical/CD/DVD) ditampilkan sebagai `Read-only` (aksi tulis & Trash dinonaktifkan).
- Fallback jika PowerShell gagal/timeout: mengecek huruf drive `A:\`–`Z:\` menggunakan `fs.access` dan mengambil `total`/`free` via `fs.statfs` bawaan Node 24.

### Perlindungan Path, Konflik, & Sampah (Trash)
- **Normalisasi:** semua path input dinormalisasi dengan `path.win32.resolve`, menolak null byte (`\0`) dan format device path berbahaya (seperti `\\.\`).
- **Protected App Root:** folder tempat `ServerStorageManager` berjalan (`appRoot`, termasuk `data/`, `runtime/`, `server/`, `public/`, `config.json`) ditandai `isProtected: true`; API menolak operasi tulis, hapus, pindah, atau ganti nama pada folder tersebut dan isinya.
- **System Warning (`isSystem`):**
  - Pada drive OS (`process.env.SystemDrive`, default `C:`): `Windows`, `Program Files`, `Program Files (x86)`, `ProgramData`, `System Volume Information`, `$Recycle.Bin`, `Recovery`.
  - Pada semua drive: `System Volume Information`, `$Recycle.Bin`, serta root drive `X:\` itu sendiri.
  - Aksi tulis/upload/mkdir/rename/move/copy-ke-dalam/delete yang menyentuh path `isSystem` (baik sumber maupun tujuan) tetap diizinkan **hanya jika** flag `confirmSystem: true` dikirim setelah pengguna mengonfirmasi ganda di UI.
- **Hak akses proses:** secara default `start.bat` berjalan pada user Windows aktif (tanpa wajib elevation); error `EPERM`/`EACCES`/`EBUSY` ditangani ramah di UI ("Akses ditolak oleh izin Windows"). Jika admin membutuhkan akses penuh ke folder terbatas, cukup jalankan `start.bat` atau `install-autostart.bat` dengan **Run as administrator**.
- **Aturan konflik folder (`overwrite`):** pada operasi upload/move/copy, konflik folder **selalu menggabungkan isi (merge)** dan menerapkan kebijakan `overwrite | rename | skip` per file di dalamnya — tidak pernah menghapus file lain di folder tujuan yang tidak bentrok.
- **Transfer & operasi besar:**
  - Upload memakai single-request streaming `busboy` langsung ke file sementara lalu dipindahkan ke tujuan (dan file sementara dibersihkan otomatis bila koneksi putus/dibatalkan), cocok untuk LAN internal yang stabil dan hemat RAM di server 8 GB.
  - Operasi `copy`, `move` (terutama lintas drive), dan `delete` permanen pada folder besar dapat berjalan sebagai **background job ringan** (in-memory job map dengan polling progress & tombol batal) agar request browser tidak timeout.
- **Sampah per-drive (menghindari error `EXDEV`):** di Windows, memindahkan file lintas drive gagal jika memakai `rename`. Karena itu file yang dihapus ke Sampah dipindahkan ke `<Drive>:\.ssm-trash\<id>` pada drive yang sama (instan bahkan untuk file puluhan GB), sementara metadata lokasi asal disimpan di SQLite (`trash_items`). Folder `.ssm-trash` disembunyikan dari daftar folder biasa agar tidak mengganggu, namun tetap dapat dilihat/dipulihkan/dikosongkan lewat menu **Sampah**. Jika suatu drive tidak mengizinkan pembuatan `.ssm-trash` (misal read-only/optical/izin terbatas), API mengembalikan pesan jelas dan UI menawarkan opsi hapus permanen.
- **Preview aman & format non-native:** endpoint download memakai `Content-Disposition: attachment` dan header `X-Content-Type-Options: nosniff`. File `.html`/`.htm`/`.svg` tidak dirender inline aktif di origin utama (SVG ditampilkan via `<img src=...>` dan HTML ditampilkan sebagai teks kode di viewer). Format non-native browser (`.mkv`, `.avi`, HEVC, `.docx`, `.xlsx`, `.pptx`, HEIC) menampilkan fallback bersih ke tombol **Download** (tanpa membundel `ffmpeg`/LibreOffice).

### Skema Database SQLite (`data/ssm.db`)
- `favorites`: `(path TEXT PRIMARY KEY, name TEXT, is_dir INTEGER, created_at TEXT)`
- `trash_items`: `(id TEXT PRIMARY KEY, original_path TEXT, trash_path TEXT, name TEXT, is_dir INTEGER, size INTEGER, drive TEXT, deleted_at TEXT)`
- `activity_logs`: `(id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT, path TEXT, detail TEXT, client_ip TEXT, created_at TEXT)`
- `recent_items`: `(path TEXT PRIMARY KEY, name TEXT, is_dir INTEGER, last_action TEXT, accessed_at TEXT)`

### Kontrak API Utama
- `GET /api/drives` — daftar drive & kapasitas + info server (`hostname`, `ip`, `port`, `appRoot`, `platform`).
- `GET /api/files?path=<p>&sort=<k>&dir=<asc|desc>&showHidden=<0|1>` — isi folder + metadata (`isDir`, `size`, `mtime`, `ext`, `isSystem`, `isProtected`, `isFavorite`, `error`).
- `GET /api/files/info?path=<p>` — detail satu item (termasuk jumlah isi untuk folder jika diminta).
- `POST /api/files/folder` — buat folder baru `{ parentPath, name, confirmSystem? }`.
- `POST /api/files/upload?targetPath=<p>&conflict=<rename|overwrite|skip>&confirmSystem=<0|1>` — streaming multipart upload (`busboy`), mendukung relative path untuk upload folder.
- `GET /api/files/download?path=<p>` — streaming file dengan `Range` support.
- `POST /api/files/download-zip` — `{ paths: [...] }` streaming ZIP (`archiver`).
- `GET /api/files/preview?path=<p>` — stream inline media/PDF/text preview (file teks dibatasi 2 MB).
- `POST /api/files/rename` — `{ path, newName, confirmSystem? }`.
- `POST /api/files/move` — `{ paths: [...], destinationDir, conflict, confirmSystem? }` (otomatis async job jika lintas drive / banyak item, mengembalikan `{ jobId }` atau hasil langsung).
- `POST /api/files/copy` — `{ paths: [...], destinationDir, conflict, confirmSystem? }` (mendukung async job `{ jobId }`).
- `POST /api/files/delete` — `{ paths: [...], permanent: boolean, confirmSystem?: boolean }` (mendukung async job untuk hapus permanen besar).
- `GET /api/jobs` | `GET /api/jobs/:id` | `POST /api/jobs/:id/cancel` — memantau & membatalkan background job copy/move/delete besar.
- `GET /api/search?root=<p>&q=<query>&maxResults=200` — pencarian nama file/folder dengan abort support saat client memutus koneksi.
- `GET /api/trash` | `POST /api/trash/restore` | `POST /api/trash/delete` | `POST /api/trash/empty`.
- `GET /api/favorites` | `POST /api/favorites` | `DELETE /api/favorites`.
- `GET /api/recent` — daftar item terbaru.
- `GET /api/activity?limit=100` — log aktivitas (dengan IP client LAN).
- Deep link frontend: `/?path=<encodedPath>` sehingga URL folder bisa langsung disalin dan dibagikan lewat chat internal.

### Desain UI (Bergaya Google Drive)
- Tampilan bersih & modern (mendukung mode terang default dan toggle mode gelap).
- **Sidebar kiri:** logo *Server Storage Manager*, tombol **+ Baru** (Buat Folder, Upload File, Upload Folder), menu **Beranda (Semua Drive)**, daftar drive cepat dengan bar kapasitas, **Terbaru**, **Favorit**, **Sampah**, **Aktivitas**.
- **Top bar:** kotak pencarian (lingkup drive/folder saat ini), tombol toggle tampilan Grid/List, tombol tampilkan file tersembunyi, refresh, toggle tema.
- **Area utama:** breadcrumb yang bisa diklik, toolbar aksi kontekstual saat item dipilih (Download/ZIP, Salin, Pindah, Ganti Nama, Favorit, Hapus), area drag-and-drop full-screen untuk upload, dan status panel upload mengambang di pojok kanan bawah.
- **Modal:** Preview file (dengan navigasi sebelumnya/berikutnya untuk gambar), Dialog Pilih Folder Tujuan (untuk Pindah/Salin), Dialog Konfirmasi Hapus / Sistem.

## 6. Keputusan Default yang Diambil (Bisa Diubah Jika Perlu)

- **Hak akses `start.bat`:** default berjalan sebagai user Windows biasa agar lebih aman; opsi *Run as administrator* tersedia bagi yang butuh akses penuh ke folder terbatas.
- **Auto-start & background (diputuskan pengguna):** aplikasi otomatis menyala saat server restart via `install-autostart.bat` (Windows Task Scheduler `ONSTART` berjalan di background sebagai `SYSTEM` atau akun Administrator tanpa perlu login RDP, dengan auto-restart saat gagal dan log ke `data/server.log`). `start.bat` / `stop.bat` tetap disertakan untuk uji coba/restart manual.
- **Mode offline penuh (diputuskan pengguna):** 100% bebas ketergantungan internet saat deploy maupun runtime (font sistem `"Segoe UI", system-ui, sans-serif`, semua JS/CSS/ikon di-bundle Vite, semua `node_modules` produksi dan `runtime/node.exe` sudah ikut di paket portable).
- **Drive yang ditampilkan:** Fixed Disk + USB/Removable + Mapped Network aktif (timeout pendek, badge `Jaringan`) + Optical (`Read-only`).
- **Konflik folder (`overwrite`):** selalu *merge* isi folder (bukan hapus seluruh folder tujuan).
- **Format preview non-native:** fallback ke tombol Download (tanpa `ffmpeg`/LibreOffice).
- **Path `isSystem`:** boleh diakses & diubah dengan konfirmasi ganda (`confirmSystem: true`); folder aplikasi sendiri (`isProtected`) selalu terkunci.
- **Upload:** single-request streaming `busboy` (cukup & ringan untuk LAN internal); operasi copy/move lintas drive & hapus permanen besar memakai async background job dengan progress bar & batal.

## 7. Yang Diserahkan ke Builder

- Detail visual akhir (palet warna netral + aksen biru bersih, ikon `lucide-react`, layout responsif untuk HP/tablet di Wi-Fi).
- Pilihan dependency npm ringan & stabil: `express`, `busboy`, `archiver` di backend; `react`, `vite`, `lucide-react` (dan Tailwind CSS v4) di frontend.
- Pengaturan CORS/caching aset statis hasil build Vite.
- Struktur test integrasi menggunakan `node:test` pada direktori sementara (tanpa menyentuh folder sistem asli selama pengujian).
- Detail kecil skrip `start.bat` (auto-detect & cetak alamat IP LAN lokal, log ke `data/server.log`, simpan `data/server.pid`, pesan jelas jika port sudah terpakai), `allow-firewall.bat` (`netsh advfirewall firewall add rule`), dan `install-autostart.bat` (`schtasks /Create`).
