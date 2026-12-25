<p align="center"><img src="src-tauri/icons/128x128@2x.png" alt="Component Inventory simgesi" width="96"></p>

<h1 align="center">Component Inventory</h1>

<p align="center"><b>Elektronik parçalarınızın envanterini bilgisayarınızda tutan Windows uygulaması.</b></p>

<p align="center"><a href="README.md">English</a> · Türkçe</p>
<p align="center"><a href="https://github.com/bugragungoz/component-inventory/releases/latest">İndir</a> · <a href="docs/GUIDE.tr.md">Kılavuz</a> · <a href="CHANGELOG.md">Değişiklikler</a> · <a href="CONTRIBUTING.md">Katkı</a></p>

![Envanter, koyu tema](docs/screenshots/inventory-dark.png)

## Ne yapar

Elinizdeki parçaları, hangi kutularda durduklarını ve projelerinizin neye ihtiyaç duyduğunu tutar. Türk
elektronik mağazalarındaki siparişler tarayıcı eklentisiyle, dosyalar içe aktarma ekranıyla gelir; eklenmeden
önce her satırı siz görürsünüz. Veriler bilgisayarınızda kalır: hesap yok, telemetri yok.

## Özellikler

- **Tablo:** 100.000 parçada da sayfasız; `direnc` yazınca `DİRENÇ` bulunur; azalan stok işaretlenir.
- **İçe aktarma:** eklenti, Excel, CSV, PDF ve taranmış PDF; adedin nereden geldiği yazar ("10 birim x 10'lu paket = 100 adet"); sonradan geri alınır.
- **Saklama yerleri:** masanızdaki kutu ve çekmecelerle aynı adlar.
- **Projeler:** eksikleri gösteren parça listesi, yanında şema (PDF, görsel ya da KiCad).
- **Etiket ve dışa aktarma:** QR etiketleri; Excel, CSV, JSON ve PDF liste.
- **Yedekler:** her toplu işlemden önce; istenirse Google Drive klasörüne de kopya, telefondan bakmak için.
- **33 tema:** başlık çubuğu dahil bütün pencere temaya uyar; Ctrl+K komutları ve ayarları adıyla bulur.
- **Güncelleme:** uygulamanın içinden, siz isteyince.

![Ctrl+K ile tema değiştirme ve silinen parçayı geri alma](docs/demo-themes.gif)

| İçe aktarma incelemesi | Proje parça listesi |
|---|---|
| ![Bir siparişin satırları, adetleri ve yeni stok](docs/screenshots/import-review-tr.png) | ![Bir projenin parçaları ve eksikleri](docs/screenshots/projects-dark.png) |

## Kurulum

Windows 10 ve 11, 64 bit. Pencere ve kurulum Windows 11'de denendi; Windows 10'da denenmedi.

1. [Son sürümden](https://github.com/bugragungoz/component-inventory/releases/latest) **birini** indirin:
   `Component.Inventory_<sürüm>_x64-setup.exe` yalnızca sizin kullanıcınıza kurulur, yönetici izni istemez
   (önerilen); `Component.Inventory_<sürüm>_x64_tr-TR.msi` bilgisayarın tamamına kurulur.
2. Çalıştırın. Dosyalar imzalı değil: SmartScreen sorarsa **Ek bilgi** > **Yine de çalıştır**.
3. Eski sürüm varsa aynı türden kurulumla üzerine kurun. Veritabanının biçimi değişecekse önce bir kopyası `backups` klasörüne alınır.
4. Mağaza siparişleri için eklentiyi tarayıcıya bir kez tanıtın: **Ayarlar** > **Tarayıcı eklentisi**
   ([adımlar](docs/GUIDE.tr.md#tarayıcı-eklentisi)).

## Nasıl yapıldı

Rust, [Tauri](https://tauri.app), [Preact](https://preactjs.com) ve SQLite ile. Kodu bir yapay zekâ yardımcısı
yazdı; ne yapılacağına bugra karar verdi. Bazı temaların renkleri Nord, Catppuccin, Gruvbox gibi açık kaynak
projelerden gelir; hepsinin adı uygulamada **Ayarlar** > **Hakkında** bölümünde yazar. Siparişlerini okuduğu
mağaza ve markalarla bağlantısı yoktur.

## Lisans

[MIT](LICENSE)

---

Coded with Opus 5.5.
