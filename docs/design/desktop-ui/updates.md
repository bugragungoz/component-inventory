# Program içinden güncelleme

Yeni sürüm programın içinde görünür, oradan indirilir ve kurulur. Kullanan kişi GitHub sayfasını açıp dosya seçmek zorunda kalmaz.

## Ne görünür

1. **Durum çubuğu.** Sürümün yanında bir cümle: "v0.4.2, 0.4.3 is available". `accent-ink` renkte, tıklanınca Ayarlar > About açılır. Açılış penceresi, rozet ya da bildirim yok.
2. **About.** Kimliğin hemen altında tek bir bölüm; her an yalnızca bir durumdadır:

| Durum | Yazı | Düğme |
|---|---|---|
| Sorulmadı | - | Look for a new version |
| Güncel | This is the newest version (asked at 14:05) | Look for a new version |
| Yeni sürüm var | HUSBB 0.4.3 is available, from 2027-01-10 ve yenilikler | **Download the update**, Its page |
| İniyor | Downloading HUSBB 0.4.3: 4.1 MB of 10.3 MB ve çizgi | Cancel |
| Hazır | ... is downloaded and checked; ne olacağını söyleyen cümle | **Close and update**, Its page |
| Hata | ne olduğu ve ne yapılacağı | Try again, All versions |

3. **Anahtar.** "Look for a new version at the start". Açılışta yalnızca sorulur; indirme ve kurma her zaman kişinin tıklamasıyla olur. Bağlantı yoksa açılıştaki soru sessizce geçer.
4. Komut arama (Ctrl+K) "Look for a new version" komutunu bulur.

## Akış

1. Açılışta arka planda `https://api.github.com/repos/<sahip>/<depo>/releases/latest` sorulur. Kimlik, bilgisayar adı ya da sayaç gönderilmez; User-Agent yalnızca programın adıdır.
2. Sürüm numaraları sayı olarak karşılaştırılır (0.4.10, 0.4.9'dan yenidir). Eski sürüme dönülmez.
3. Yenilikler o etiketteki `CHANGELOG.md`'den, çalışan sürümden sonrakilerin tümü olarak gösterilir.
4. Dosya programın veri klasörüne `.part` adıyla iner. Bitince **SHA-256** özeti GitHub'ın verdiği `digest` ile karşılaştırılır; tutmazsa kullanılmaz. Yalnızca https ve yalnızca kendi deponun adresi kabul edilir.
5. Kayıt ya da ölçüm sürüyorsa güncelleme bekler ve nedenini söyler. Açık iş kaydedilir.
6. Program kapanır, yeni sürüm yerine geçer ve açılır. Ayarlar durur.

## Kurulu ve taşınabilir kopya

| Kopya | Nasıl anlaşılır | Güncelleme |
|---|---|---|
| Kurulu | kurulumun koyduğu dosya yanında (HUSBB: `LICENSE.txt`) | Programın geçici bir kopyası kilidin bırakılmasını bekler, `msiexec /i yeni.msi /passive` çalıştırır, yeni sürümü açar. Windows izin sorar |
| Taşınabilir | o dosya yok | Çalışan exe yeniden adlandırılır (Windows buna izin verir), yenisi yerine kopyalanır. Eskisi `Ad-0.4.2.exe` olarak yanında kalır |

Kurulum başarısız olur ya da iptal edilirse eski sürüm olduğu gibi açılır ve bir cümleyle söylenir. Tek kopya kilidi varken yeni sürüm eskisinin kapanmasını bekler (`--after-update`), yoksa kendini ikinci kopya sanıp kapanır.

## Deponun uyması gerekenler

- Etiket `vX.Y.Z`, sürüm dosyaları sabit adlı: `Ad-X.Y.Z-x64.msi`, `Ad-X.Y.Z.exe`. Program bu adları arar.
- Sürüm "latest" olmalı. Pre-release işaretliyse programlar onu görmez; deneme sürümü için bu işe yarar.
- Depo herkese açık olmalı. Kapalı depoya erişmek için programa anahtar gömülmez.
- `CHANGELOG.md` başlıkları `## [X.Y.Z] - tarih`.

## Araçlar

| Araç | Yol |
|---|---|
| Rust + egui | HUSBB'deki `src/update.rs` ve `src/ui/updates.rs`; indirme Windows'un kendi `curl.exe`'siyle, ek ağ kütüphanesi yok |
| Tauri | `tauri-plugin-updater`; `latest.json` ve imza anahtarı gerekir, arayüz yine bu sayfadaki gibi |
| Electron | `electron-updater`, `autoDownload: false` |
| Python (PyInstaller) | aynı akış; exe'yi yeniden adlandırma yolu |

## Neyi korumaz

SHA-256 bozuk ya da yarım inen dosyayı yakalar. GitHub hesabının kendisi ele geçirilirse korumaz; onun için kod imzası gerekir.
