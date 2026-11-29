# View Rekod Collection desktop

Matlamat pada 29 November 2026 ialah memaparkan jumlah bayaran dan nickname staf dengan lengkap pada satu baris, menggunakan tulisan yang sedikit lebih kecil. Skop meliputi jadual Ringkas, Lengkap dan View All.

Cawangan kerja ialah `codex/collection-desktop-readable-values`. Untuk menyambung melalui akaun lain, buka folder kerja yang mengandungi perubahan ini dan semak `git status`.

## Susulan terkini pada 29 November 2026

- Dalam bekas jadual selebar 58rem ke bawah, lajur Tindakan bergerak bersama baris. No. dan Nama kekal di kiri. Tajuk tarikh boleh menggunakan dua baris pada laptop supaya butang resit dan garis fokusnya muat sepenuhnya. Ukuran ini berdasarkan lebar jadual selepas mengambil kira sidebar.
- Popup butiran mengikut pilihan BM atau English untuk medan bayaran, sumber, status, nilai kosong, navigasi dan label penutup. Perbandingan resit yang dibuka daripadanya juga menggunakan bahasa pilihan. Label operasi CP, OSP dan nilai rekod dikekalkan.
- Klik Jumlah atau Tarikh bayaran dalam Ringkas, Lengkap atau View All untuk menyusun keputusan yang ditapis. Medan baharu bermula dengan nilai terbesar atau tarikh terkini. Klik sekali lagi untuk membalikkan susunan. API senarai sedia ada menyusun sebelum memilih halaman. Jadual utama kembali ke halaman pertama dan masih menunjukkan susunan terakhir yang berjaya jika permintaan gagal. View All mewarisi penapis ketika dibuka dan mempunyai susunan sendiri sepanjang popup itu dibuka.

Komponen utama ialah `CollectionRecordsDesktopTable.css`, `CollectionSortHeading.tsx`, `CollectionAmountHeading.tsx`, `useCollectionRecordsController.ts`, `useCollectionViewAllRecords.ts` dan `CollectionRecordName.tsx` di `client/src/pages/collection-records/`. Teks diterjemahkan di `client/src/locales/{ms,en}/common.json`.

Semakan browser menggunakan binaan Vite, pelayan statik di 127.0.0.1 dan rekod rekaan. Untuk mengulang dengan Chromium Playwright projek, jalankan dari akar repositori.

```sh
node scripts/run-client-build.mjs
npm run test:visual:built -- --workers=1 --grep "Collection header sort|desktop actions leave|pins identity/actions|desktop keeps the whole payment readable|headings follow the saved|Collection names open|Collection popup navigation|Customer name opens collection details|Receipt breakdown for|Receipt comparison preserves"
```

Bukti kerja ini berada dalam `artifacts/collection-desktop-sort-qa/`. Fail `unit-final.log` meliputi kontrak jadual, penapis, cache, dialog dan smoke. Fail `service-isolated.log` meliputi penapisan dan skop akses peranan menggunakan storan rekaan. Larian UI dalam `final/` menyimpan tangkapan skrin dan `final.log` menyenaraikan keputusan setiap senario. Artifak ini setempat dan boleh dijana semula daripada ujian.

Keputusan akhir untuk susulan ini ialah **26/26 Playwright**, **71/71 ujian komponen dan kontrak**, serta **10/10 ujian servis**. Binaan Vite, TypeScript berskop dan ESLint bagi fail aplikasi yang berubah lulus. Ujian papan kekunci 1100 px memeriksa seluruh butang resit bersama margin fokus 4 px dalam BM/cerah dan English/gelap. Lokasi screenshot boleh dicari di bawah `final/` dengan nama `compact-actions.png`, `amount-descending.png` dan `record-details-1366.png`. Pengesahan menggunakan data rekaan setempat.

## Susulan pada cawangan yang sama

Dalam Ringkas, Lengkap dan View All, jumlah penuh berpindah secara visual ke bawah nama pelanggan apabila lajur jumlah terlindung. Apabila lajur dapat dibaca semula, salinan di bawah nama disembunyikan. Pembaca skrin mendapat nilai daripada sel jumlah asal. Ukuran sempadan dikongsi oleh semua baris melalui `CollectionAmountHeading.tsx`.

Kad dan akaun kini menggunakan dua baris berlabel dalam Ringkas. `CollectionReceiptCountButton.tsx` memaparkan bilangan resit yang boleh dibuka dan menyebut nama pelanggan dalam label pembaca skrin. Kedua-dua bahasa menggunakan fail terjemahan sedia ada.

Ujian utama dalam `tests/visual/collection-polish.spec.ts` bernama `Collection desktop keeps the whole payment readable when scrolling past its column`. Ia meliputi skrol pergi/balik, tinggi baris dan tiga mod jadual. Log dan tangkapan skrin untuk perubahan susulan berada dalam `artifacts/collection-desktop-scanning/`. Folder ini diabaikan oleh Git dan boleh dijana semula menggunakan ujian tersebut.

Pengesahan lokal selesai. Dua larian Chromium lulus (21 dan 9 ujian, termasuk dua senario berulang). Kesemua 33 ujian komponen/kontrak, build klien, ESLint komponen dan TypeScript berskop turut lulus. `chrome.log` dan `final.log` menyenaraikan ujian browser. Kerja susulan masih berada dalam folder kerja pada cawangan ini.

## Punca dan pembetulan

Dalam binaan asal `925e02d7`, susun atur jadual Ringkas menetapkan lebar lajur lebih awal. Jumlah dan nickname membenarkan pemisahan pada sebarang aksara. Pada 1024 px, nickname rekaan terpecah kepada enam baris.

Jadual Ringkas kini menggunakan saiz lajur berdasarkan kandungan. `CollectionRecordsDesktopTable.css` menetapkan tulisan 0.8125rem dan satu baris bagi jumlah dan nickname. Jadual utama dan `ViewAllRecordsDesktopTable.tsx` berkongsi aturan ini. Lajur kad/akaun Ringkas mempunyai lebar minimum 13rem supaya nombor masih boleh dibaca. Jika perlu, pengguna boleh menatal ke sisi di dalam jadual.

## Ulang semakan

Dengan dependency repositori dan Chromium Playwright tersedia, jalankan dari akar projek:

```sh
node scripts/run-client-build.mjs
npm run test:visual:built -- --workers=1 --grep "Collection desktop amount and nickname"
```

Ujian menggunakan rekod rekaan, mengukur kotak teks dalam ketiga-tiga paparan dan menyemak pembesaran tulisan pada 1920 px. Bukti lokal bagi semakan ini berada dalam `artifacts/collection-desktop-readable-values/`.

## Keputusan akhir

- Pembaikan siap dan disahkan dalam checkout lokal. Build klien, ESLint bagi komponen yang disentuh dan 20 ujian komponen/kontrak lulus.
- 19 ujian Playwright lulus. Jumlah `RM 999,999,999,999.99` dan nickname 27 aksara muat sebaris dalam Ringkas, Lengkap dan View All pada 1024, 1366 dan 1920 px. Ujian regresi juga meliputi kad telefon, lajur terkunci dan tarikh bayaran.
- Log akhir ialah `verified.log`, `unit.log` dan `build.log` dalam direktori bukti. Gambar dengan data yang sama terdapat dalam subfolder `before/` dan `verified/`. CI dan penerbitan belum dijalankan.
