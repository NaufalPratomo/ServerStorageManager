========================================================================
  SERVER STORAGE MANAGER - PANDUAN DEPLOYMENT WINDOWS SERVER 2019
  Mode: 100% Offline | Target: S016EGSSKMPR (10.122.130.202)
========================================================================

PERSYARATAN:
- Windows Server 2019 Standard x64 (Build 17763) atau lebih baru.
- TIDAK perlu install Node.js.
- TIDAK perlu koneksi internet atau npm install.

LANGKAH INSTALASI:
1. Copy atau ekstrak seluruh folder "ServerStorageManager" ke drive server.
   Contoh lokasi:
     C:\ServerStorageManager
     atau
     D:\ServerStorageManager

2. Klik kanan file "install-autostart.bat" -> pilih "Run as administrator".
   Script ini otomatis melakukan:
   - Membuka port di Windows Firewall (default: TCP 3000, sesuai config.json).
   - Mendaftarkan auto-start di Task Scheduler ("ServerStorageManager")
     agar berjalan otomatis saat server menyala / restart tanpa perlu login
     (berjalan headless sebagai SYSTEM dengan auto-restart jika crash).
   - Langsung menjalankan server di latar belakang.

3. Buka dari browser PC atau HP lain di jaringan lokal (LAN):
     http://10.122.130.202:3000
   (Dari server sendiri juga bisa dibuka lewat http://localhost:3000)

------------------------------------------------------------------------
CATATAN PENTING
------------------------------------------------------------------------

* MENJALANKAN / MENGHENTIKAN MANUAL:
  - Foreground (lihat log langsung): double-click "start.bat"
  - Background (tanpa jendela)     : jalankan "start.bat --bg"
  - Menghentikan server            : klik kanan "stop.bat" ->
                                     "Run as administrator"

* CARA MENGUBAH PORT (contoh ke port 80):
  1. Buka "config.json" dengan Notepad.
  2. Ubah baris: "port": 3000  menjadi  "port": 80
  3. Simpan file.
  4. Klik kanan "install-autostart.bat" -> "Run as administrator" lagi.
     (Aturan Firewall otomatis diperbarui dan server direstart.)
  5. Pastikan port 80 tidak sedang dipakai IIS atau aplikasi lain.

* LOG SERVER:
  - Lokasi log: data\server.log
  - Rotasi otomatis: jika ukuran melebihi 5 MB, log lama dipindahkan ke
    data\server.log.old agar tidak memenuhi kapasitas disk server.

* BACKUP DATA:
  - Cukup salin file:
      data\ssm.db   (favorit, riwayat, log aktivitas, metadata trash)
      config.json   (jika konfigurasi pernah diubah)

* UNINSTALL AUTO-START:
  - Klik kanan "uninstall-autostart.bat" -> "Run as administrator".
  - Untuk ikut menghapus aturan Firewall (opsional, Command Prompt Admin):
      netsh advfirewall firewall delete rule name="Server Storage Manager"

* PERINGATAN KEAMANAN:
  Aplikasi ini dirancang KHUSUS untuk jaringan LAN internal offline dan
  TIDAK memiliki sistem login/autentikasi.
  JANGAN melakukan port-forwarding atau membuka port aplikasi ini ke
  internet publik.
========================================================================
