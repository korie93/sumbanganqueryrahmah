# Audit popup SQR

21 November 2026 · Laporan sebelum pembaikan

Dua masalah Saved patut dibaiki dahulu. Kedua-duanya menjejaskan kawalan yang diperlukan semasa bekerja. Kod aplikasi tidak diubah dalam audit ini.

[Galeri bergambar](./checkup-report.html) · [Inventori sumber](./popup-inventory.csv) · [Bukti mengikut viewport](./popup-browser-evidence.csv)

## Dapatan

### P1 · Saved · Kalendar tarikh terpotong di bahagian atas

**Bukti.** Halaman sebenar, data rekaan. Pada 320 × 480, tepi atas kalendar berada pada y = −95 px. Butang bulan sebelumnya berada pada y = −89 px. Percubaan klik Playwright gagal walaupun selepas skrol automatik. Pada 667 × 320, tepi atas berada pada −119 px dan butangnya pada −109 px. Ujian yang sama lulus pada 375 × 812 dan 1280 × 720.

**Kesan.** Pengguna dalam tetingkap rendah kehilangan tajuk bulan dan kawalan untuk kembali ke bulan sebelumnya.

**Pembaikan dicadangkan.** Hadkan tinggi kalendar kepada ruang yang benar-benar tersedia di sisi pencetus. Benarkan skrol menegak dalam kandungan apabila ruang sempit. Uji klik bulan sebelumnya dan seterusnya selepas skrol serta selepas putaran skrin.

[client/src/components/ui/date-picker-field.tsx:112](<C:/Users/Administrator/Desktop/SQR/sumbanganqueryrahmah/client/src/components/ui/date-picker-field.tsx:112>) · [client/src/pages/saved/SavedFiltersBar.tsx:127](<C:/Users/Administrator/Desktop/SQR/sumbanganqueryrahmah/client/src/pages/saved/SavedFiltersBar.tsx:127>)

### P1 · Saved · Nama fail panjang menolak medan dan butang keluar

**Bukti.** Halaman sebenar, data rekaan. Dengan nama fail rekaan 81 aksara termasuk sambungan, Rename Import, Delete Data dan Configure Collection Source masing-masing menggunakan 603 px dalam ruang dalaman 302 px pada 320 × 480. Medan nama dan butang Save/Cancel berakhir di x = 596 px sedangkan tepi dialog di x = 312 px. Masalah berulang pada 375 × 812, 667 × 320 dan 1280 × 720. Pada desktop, dialog Rename/Delete memerlukan 619 px dalam ruang dalaman 446 px.

**Kesan.** Nama, tajuk dan label tindakan terpotong. Pengguna perlu menatal ke sisi untuk membaca serta mengesahkan tindakan, termasuk tindakan padam.

**Pembaikan dicadangkan.** Benarkan lajur grid mengecil dengan minmax(0, 1fr) dan min-width: 0 pada kandungan berkaitan. Balut nama fail tanpa ruang dengan overflow-wrap: anywhere. Pastikan footer mengikut lebar panel. Elakkan menyembunyikan limpahan yang masih mengandungi butang.

[client/src/pages/saved/SavedDialogs.tsx:78](<C:/Users/Administrator/Desktop/SQR/sumbanganqueryrahmah/client/src/pages/saved/SavedDialogs.tsx:78>) · [client/src/pages/saved/SavedDialogs.tsx:150](<C:/Users/Administrator/Desktop/SQR/sumbanganqueryrahmah/client/src/pages/saved/SavedDialogs.tsx:150>) · [client/src/pages/saved/SavedSourceConfigDialog.tsx:124](<C:/Users/Administrator/Desktop/SQR/sumbanganqueryrahmah/client/src/pages/saved/SavedSourceConfigDialog.tsx:124>)

### P2 · Manage Nickname · Pemilih ketua menolak Batal dan Simpan keluar

**Bukti.** Halaman sebenar /collection/nicknames dan komponen berasingan, data rekaan. Pada Tambah Admin Group dan Tukar Leader Group, nickname rekaan 56 aksara menghasilkan kandungan selebar 584 px dalam ruang 302 px pada 320 × 480. Pada 1280 × 720, kandungan menggunakan 592 px dalam ruang 446 px. Kedua-dua butang ikut membesar.

**Kesan.** Nama ketua sukar dibaca dan tindakan pengesahan berganjak apabila nickname panjang dipilih.

**Pembaikan dicadangkan.** Hadkan lebar pencetus pilihan, benarkan labelnya mengecil dan sediakan nama penuh dalam senarai pilihan. Pastikan kepala dan kaki dialog mempunyai saiz bebas daripada panjang nama ketua.

[client/src/pages/collection-nicknames/CollectionNicknameGroupFormDialogs.tsx:58](<C:/Users/Administrator/Desktop/SQR/sumbanganqueryrahmah/client/src/pages/collection-nicknames/CollectionNicknameGroupFormDialogs.tsx:58>) · [client/src/pages/collection-nicknames/CollectionNicknameGroupFormDialogs.tsx:102](<C:/Users/Administrator/Desktop/SQR/sumbanganqueryrahmah/client/src/pages/collection-nicknames/CollectionNicknameGroupFormDialogs.tsx:102>)

### P2 · Local Mail Outbox · Alamat panjang memotong penerima

**Bukti.** Komponen sebenar secara berasingan, CSS aplikasi. Dengan e-mel sintetik yang panjang pada 320 px, Delete Local Email Preview memerlukan 461 px dalam lebar dalaman 302 px. Butang Delete dan Cancel ikut melimpah. Dalam Local Email Preview, teks kepala memerlukan 429 px dalam lebar 320 px. Butang footer pratonton kekal dalam bingkai.

**Kesan.** Operator sukar menyemak alamat penuh sebelum memadam pratonton. Isu ini melibatkan fungsi peti keluar lokal apabila diaktifkan.

**Pembaikan dicadangkan.** Benarkan e-mel membalut secara selamat dalam tajuk kecil dan penerangan. Kekalkan tindakan pemadaman selebar dialog, dengan susunan menegak pada telefon.

[client/src/pages/settings/account-management/LocalMailOutboxDialogs.tsx:54](<C:/Users/Administrator/Desktop/SQR/sumbanganqueryrahmah/client/src/pages/settings/account-management/LocalMailOutboxDialogs.tsx:54>) · [client/src/pages/settings/account-management/LocalMailOutboxDialogs.tsx:100](<C:/Users/Administrator/Desktop/SQR/sumbanganqueryrahmah/client/src/pages/settings/account-management/LocalMailOutboxDialogs.tsx:100>) · [client/src/components/dialogs/UrlPreviewDialog.tsx:60](<C:/Users/Administrator/Desktop/SQR/sumbanganqueryrahmah/client/src/components/dialogs/UrlPreviewDialog.tsx:60>)

### P3 · Navigasi dan Advanced Search · Kawasan sentuhan butang tutup terlalu kecil

**Bukti.** Halaman sebenar, data rekaan. Pada 375 × 812, butang Close dalam navigasi tepi dan Advanced Search masing-masing mempunyai kotak klik sebenar 16 × 16 px. Dialog masih boleh ditutup dengan Escape. Butang penapis lain pada paparan yang sama setinggi 44 px.

**Kesan.** Butang × lebih sukar disentuh dengan tepat. Kesan ini paling ketara pada telefon.

**Pembaikan dicadangkan.** Besarkan kawasan klik kepada 40–44 px sambil mengekalkan saiz simbol sedia ada. Sediakan ruang di sisi tajuk dan semak fokus serta pertindihan selepas perubahan.

[client/src/components/ui/sheet.tsx:84](<C:/Users/Administrator/Desktop/SQR/sumbanganqueryrahmah/client/src/components/ui/sheet.tsx:84>) · [client/src/components/NavbarMobileNavigation.tsx:51](<C:/Users/Administrator/Desktop/SQR/sumbanganqueryrahmah/client/src/components/NavbarMobileNavigation.tsx:51>) · [client/src/pages/general-search/GeneralSearchMobileControls.tsx:232](<C:/Users/Administrator/Desktop/SQR/sumbanganqueryrahmah/client/src/pages/general-search/GeneralSearchMobileControls.tsx:232>)

## Skop yang diperiksa

**Collection.** Butiran pelanggan, PDF dan gambar resit, perbandingan dua rekod, editor dan amaran perubahan, senarai penuh, penapis, kalendar Daily, trend Monthly, pilih nickname, reset borang dan OSP. Bagi OSP, cipta, sunting, padam sasaran dan butiran hari dibuka pada 320 × 480 dan 1280 × 720.

**Saved dan Viewer.** Menu fail, tukar nama, padam, butiran fail, konfigurasi sumber, batalkan konfigurasi dan kalendar. Dalam Viewer, butiran rekod, pilihan lajur, menu tindakan, eksport, penapis dan pilihan operator.

**Settings, Account dan Security.** Ujian khusus meliputi butiran dan sunting akaun, reset, ban, unban, padam, pautan nickname Dashboard, lihat dan sunting foto profil. Aliran kata laluan dan persediaan 2FA diuji melalui skrin sebenar.

**Backup, Activity dan Audit.** Buka dialog cipta, pulih dan padam sandaran, menu Activity, kick, ban, padam dan siasatan. Butiran audit, unban dan pemadaman berkelompok turut dirender secara berasingan.

**Navigasi, General Search dan AI.** Menu profil, notifikasi, carian arahan desktop dan telefon, navigasi tepi, butiran hasil carian, Advanced Search, eksport, bilangan baris, panel AI dan pengesahan mulakan sembang baharu.

**Komponen dengan tindakan sensitif.** 26 keadaan dipasang berasingan pada dua viewport, termasuk pengesahan nickname dan kumpulan, purge rekod, tindakan e-mel lokal, pengesahan tetapan kritikal dan siasatan login. Pengesahan ini menilai paparan komponen.

## Kaedah, keputusan ujian dan batas liputan

Build frontend setempat pada asas Git 552fc3dd, dengan perubahan Saved yang telah ada dalam checkout. Chromium menggunakan hos loopback dan respons API sintetik. Audit ini tidak membuat transaksi production.

Inventori menyenaraikan 218 rujukan JSX dalam 139 fail termasuk dialog, menu, helaian sisi/bawah, tooltip, pemilih natif dan panggilan komponen bersama. Satu popup boleh mempunyai beberapa rujukan, dan satu rujukan boleh digunakan di beberapa halaman.

Lampiran bukti mengandungi 288 pemerhatian unik mengikut permukaan, label, viewport dan tema. Bukti daripada pengujian komponen ditandakan berasingan. Bilangan ini bukan bilangan fungsi atau kes ujian yang lulus.

Liputan setiap popup berbeza. Pengesahan belum menyeluruh untuk setiap peranan, semua keadaan memuat/gagal, setiap tooltip carta, semua kombinasi Analysis dan Monitor, laporan sejarah kalendar penuh, semua pilihan bersarang serta pemilih asli sistem operasi. Pengesahan tidak merangkumi Safari, Firefox, papan kekunci maya sebenar atau zum OS.

Sebanyak 12/12 ujian tambahan untuk akaun, editor, tetapan, sandaran dan aliran berkaitan lulus. Ulangan Collection dengan pemerhati tangkapan skrin memberikan 5/6 lulus. Kes pertukaran penapis dari desktop ke telefon dan kembali lulus 3/3 apabila dijalankan semula tanpa pemerhati. Kekalkan sebagai risiko ujian masa dan fokus sehingga dapat dihasilkan semula secara stabil. Satu worker dalam percubaan awal terhenti. Jumlah keseluruhan CI tidak dinilai.

Pada View Resit, Open PDF, Download Original dan Close berada di dalam bingkai serta boleh diklik dalam tema cerah dan gelap pada 768 × 320, 768 × 480, 1024 × 370, 1280 × 720, 1366 × 768 dan 1920 × 1080, dengan butiran dibuka dan ditutup. Jalur pemilih resit dan jadual lebar OSP mempunyai kawasan skrol tersendiri. Skrol dalaman semata-mata tidak dikira sebagai kecacatan.

Viewport yang mempunyai bukti render, dalam piksel CSS. 320 × 480, 320 × 568, 320 × 640, 320 × 740, 320 × 780, 320 × 800, 320 × 844, 320 × 900, 375 × 812, 390 × 844, 390 × 900, 667 × 320, 740 × 360, 768 × 320, 768 × 480, 768 × 1024, 1024 × 370, 1280 × 720, 1280 × 900, 1366 × 740, 1366 × 768, 1366 × 780, 1366 × 844, 1366 × 900, 1366 × 1000, 1440 × 1000, 1920 × 1080.

## Turutan pembaikan

1. Baiki dua isu Saved dahulu. Tambah ujian kalendar pada ketinggian 320 dan 480 px serta nama fail panjang pada telefon dan desktop. Ukur sempadan setiap kawalan dan uji klik sebenar.
2. Kemudian baiki dua dialog kumpulan nickname dan teks alamat e-mel lokal. Uji nama biasa dan maksimum, kedua-dua tema, Enter, Escape serta pemulangan fokus kepada pencetus.
3. Akhir sekali, besarkan sasaran tutup pada helaian yang terjejas. Ulang ujian footer PDF, sheet bertingkat dan perpindahan penapis antara telefon/desktop sebelum pelepasan.
