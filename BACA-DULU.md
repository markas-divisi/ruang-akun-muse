# Ruang Akun Muse — versi laptop Linux

Aplikasi buatan sendiri untuk mengelola banyak akun Muse dalam satu jendela.
Tidak ada server perantara, tidak ada telemetri, tidak ada akun aplikasi.
Data proyek tetap di komputer virtual tiap akun Muse; yang tersimpan lokal
hanya sesi login tiap akun, di folder profil aplikasi ini di laptopmu.

## Cara mencoba
1. Unduh file `Ruang Akun Muse-0.1.0.AppImage`.
2. Klik kanan file itu, Properties, Permissions, centang "Allow executing".
   Atau lewat terminal: `chmod +x "Ruang Akun Muse-0.1.0.AppImage"`
3. Klik dua kali untuk membuka. Tidak perlu install.
4. Di samping kiri sudah ada 4 akun contoh: Hub Hesoyam, Divisi,
   Thehunter, Kuliahonline. Klik satu, login seperti biasa di halaman
   muse.ai resmi. Ulangi untuk akun lain. Sesudah itu pindah akun
   tinggal klik nama di samping, tanpa logout-login.
5. Tombol + Tambah akun untuk akun baru, ikon pensil untuk ganti nama,
   ikon silang untuk menghapus akun dari aplikasi (sesi loginnya di
   aplikasi ikut dihapus; akun Muse dan datanya tidak terpengaruh).

## Keamanan
- Kata sandi tidak pernah disimpan aplikasi; login terjadi di muse.ai.
- Sesi tiap akun terpisah total, tidak tercampur.
- Izin kamera, mikrofon, dan lokasi ditolak secara bawaan.
- Tautan ke luar Muse/Meta dibuka di browser bawaan laptopmu.
- Kode sumbernya ada di folder `src/`, bisa diperiksa siapa pun.

## Catatan
- Ini versi 0.1.0 untuk dicoba. Belum ada monitor kuota dan broadcast.
- Kalau laptop hilang dalam keadaan terbuka, sesi login bisa dibuka orang
  lain, sama seperti profil Chrome. Pakai kunci layar.
