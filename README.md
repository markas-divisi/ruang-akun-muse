# Ruang Akun Muse

Aplikasi desktop lokal untuk mengelola beberapa akun Muse dalam satu jendela, tanpa bolak-balik logout-login. Daftar akun di sebelah kiri, room chat akun terpilih di sebelah kanan, mirip sistem WhatsApp Web tetapi dengan wajah sendiri.

Dibuat dengan Electron (mesin Chromium yang sama dengan Chrome) untuk Linux.

## Fitur

- Banyak akun Muse dalam satu jendela, klik nama akun untuk berpindah room.
- Sesi login tiap akun terpisah dan tersimpan lokal, jadi tidak perlu login berulang.
- Status tiap akun: siap, sedang bekerja, selesai, atau menunggu persetujuan.
- Lencana kuning tanda seru untuk akun yang menunggu persetujuan, lencana hijau angka untuk hasil baru yang belum dilihat. Akun yang menunggu persetujuan naik ke posisi teratas.
- Notifikasi desktop saat akun menunggu persetujuan atau selesai bekerja; klik notifikasi langsung membuka akun tersebut.
- Monitor kuota dan waktu reset yang dibaca dari tampilan muse.ai.
- Broadcast satu tugas ke beberapa akun sekaligus, dengan pratinjau akun tujuan. Teks ditulis ke kotak pesan tiap akun; pengguna tetap memeriksa sebelum pesan terkirim.
- Edit nama, ikon, dan warna akun lewat klik kanan; zoom per akun; tema panel terang/gelap.
- Izin kamera, mikrofon, dan lokasi ditanyakan seperti di Chrome (sekali ini, selalu untuk akun ini, atau jangan sekarang), dan izin yang sudah diberikan bisa dicabut lagi.
- Ekspor/impor cadangan pengaturan (daftar akun, nama, ikon, warna) tanpa sesi login.
- Pintasan desktop dan menu aplikasi.
- Jendela bisa di-maximize dan diubah ukurannya; ukuran terakhir diingat.
- Pembaruan otomatis dari GitHub Releases.

## Keamanan

- **Login hanya terjadi di halaman resmi [muse.ai](https://muse.ai).** Aplikasi ini tidak pernah melihat, membaca, atau menyimpan kata sandi pengguna.
- **Sesi login tiap akun terpisah dan hanya tersimpan lokal** di komputer pengguna (folder data aplikasi, kira-kira `~/.config/ruang-akun-muse`). Sesi itu tidak pernah diunggah ke mana pun.
- **Tanpa server perantara.** Tidak ada database online, akun aplikasi, atau telemetri. Aplikasi hanya berkomunikasi dengan muse.ai, dan memeriksa pembaruan ke GitHub Releases repo ini.
- Isi chat, memori, file proyek, dan side chat tetap berada di komputer virtual tiap akun Muse; yang lokal hanya sesi login dan pengaturan aplikasi.
- Persetujuan di dalam Muse tetap diklik sendiri oleh pengguna. Aplikasi ini tidak pernah menyetujui apa pun atas nama pengguna (tidak ada auto-approve).
- Tautan di luar Muse/Meta dibuka di browser bawaan sistem.
- File pembaruan diverifikasi checksum-nya sebelum dipasang; pembaruan yang tidak cocok ditolak.

Batas yang perlu diketahui: siapa pun yang dapat membuka komputer dalam keadaan tidak terkunci dapat membuka akun-akun yang sudah login, sama seperti Chrome yang sudah login. Kunci layar komputer adalah pengaman utamanya. Status, kuota, reset, dan lencana dibaca dari tampilan muse.ai, jadi ketepatannya mengikuti tampilan situs tersebut.

## Cara pasang (Linux)

1. Unduh file `Ruang-Akun-Muse-<versi>.AppImage` dari halaman [Releases](https://github.com/markas-divisi/ruang-akun-muse/releases).
2. Pindahkan ke folder pilihanmu, misalnya `~/Aplikasi`.
3. Beri izin eksekusi: klik kanan file, Properti, tab Izin, centang "Eksekusi berkas sebagai program", atau jalankan `chmod +x Ruang-Akun-Muse-<versi>.AppImage`.
4. Klik dua kali file-nya. Pilih satu akun di sebelah kiri, lalu login di halaman resmi muse.ai yang tampil.
5. Opsional: klik tombol "Pintasan desktop" di dalam aplikasi agar ada pintasan di desktop dan menu aplikasi.

## Pembaruan otomatis

Mulai versi 0.3.0, aplikasi memeriksa pembaruan sendiri ke GitHub Releases repo ini setiap kali dibuka (dan berkala selama aplikasi berjalan). Bila ada versi baru, file-nya diunduh otomatis di latar belakang, lalu muncul banner kecil dengan tombol **"Mulai ulang untuk memperbarui"**. Sekali klik, aplikasi tertutup, terpasang versi baru, dan terbuka lagi dengan semua akun tetap login. Tidak perlu lagi mengunduh manual atau menghapus file lama. Akun, sesi login, dan pengaturan tidak disentuh proses pembaruan.

## Membangun dari kode sumber

```bash
npm install
npm start          # menjalankan aplikasi dalam mode pengembangan
npm run dist       # membangun AppImage Linux di folder dist/
npm run dist:deb   # membangun paket .deb lokal (tidak diterbitkan)
```

## Lisensi

MIT. Lihat file [LICENSE](LICENSE).
