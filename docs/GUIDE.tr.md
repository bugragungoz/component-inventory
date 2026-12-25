# Kılavuz

[English](GUIDE.md)

## İlk adımlar

- **Parça ekle** (Ctrl+N) tek parça ekler. **İçe aktar** (Ctrl+I) bir siparişi ya da listeyi okur: Excel, CSV, PDF
  ya da tarayıcı eklentisinin kaydettiği dosya. İnceleme ekranında her satır eklenmeden önce değiştirilebilir.
- Ctrl+K komutları ve ayarları adıyla bulur. F1 tuşları listeler.
- Silinen, **Geri al** ya da Ctrl+Z ile geri gelir. İçe aktarmalar içe aktarma sayfasından, envanterin tamamı
  **Yedekler** sayfasından geri alınır.

## Tarayıcı eklentisi

Brave, Chrome ve Edge için. Eklenti uygulamayla birlikte kurulur; tarayıcıya bir kez tanıtılır. **Ayarlar** >
**Tarayıcı eklentisi** adımları ve klasörün yolunu gösterir.

1. Adres çubuğuna `brave://extensions` (ya da `chrome://extensions`, `edge://extensions`) yazın, **Geliştirici
   modu**nu açın. Eklentinin eski bir kopyası listedeyse kaldırın.
2. **Paketlenmemiş öğe yükle**'ye basın, Ayarlar'dan kopyaladığınız yolu yapıştırıp klasörü seçin.
3. Desteklenen bir mağazanın sipariş sayfasını açın. Sağ alttaki panel kaç satır bulduğunu yazar. **Uygulamaya
   aktar** uygulamada inceleme ekranını açar; tarayıcı uygulamayı açmak için sorarsa izin verin.

Tarayıcıdaki eklenti düğmesi paneli tamamen ya da tek bir mağazada kapatır. Eklentiden gelen listeleri uygulamanın
ayarları da kapatabilir. Uygulama açılmazsa panelde **Dosya olarak kaydet**'e basın ve inen `.cinv.json`
dosyasını içe aktarma sayfasına bırakın. Uygulama güncellenince eklenti de yenilenir; tarayıcı yenisini bir sonraki
açılışında alır.

## Taranmış siparişler

Taranmış PDF'lerdeki metni Windows tanır, sizin bilgisayarınızda. Satır atlayabilir, 0 ile O gibi karakterleri
karıştırabilir: inceleme ekranında her satırı kâğıtla karşılaştırın.

## Güncelleme

Uygulama açılışta GitHub'a yeni sürüm olup olmadığını sorar; **Ayarlar** > **Hakkında** bölümündeki anahtar bunu
kapatır. Yeni sürüm durum çubuğunda yazar. Yalnızca siz isteyince iner ve kurulur; dosya, GitHub'ın onun için
verdiği sağlama toplamıyla karşılaştırılır. Kurulum dosyasıyla kurulmamış bir kopya kendini güncelleyemez; uygulama
o zaman sürümün sayfasını gösterir.

## Veriler ve gizlilik

Parçalarınız, projeleriniz, ayarlarınız ve yedekleriniz `%APPDATA%\com.bugragungoz.component-inventory`
klasöründedir (**Ayarlar** > **Hakkında** bölümünde de yazar). `%LOCALAPPDATA%` içindeki aynı adlı klasörde yalnızca
pencerenin yeri, inen güncelleme ve sayfa görünümünün dosyaları durur. Uygulama yalnızca GitHub'a yeni sürümü sormak ve
onu indirmek için internete çıkar; GitHub'a adını söyler, sürümünü söylemez. Drive kopyasını açarsanız,
bilgisayarınızdaki Google Drive programının eşitlediği bir klasöre dosya yazar. Eklenti sayfadan ürün adlarını, kodlarını
ve adetleri okur; bunları mağazanın adı ve sayfanın adresiyle birlikte yalnızca bu bilgisayardaki uygulamaya gönderir.

## Diller

Türkçe ve İngilizce tamam. Almanca, Rusça, Basitleştirilmiş Çince ve Arapça çevrildi ama ana dili olan biri henüz
okumadı; uygulama bunları "henüz gözden geçirilmedi" diye işaretler. Nasıl düzeltilir: [CONTRIBUTING.md](../CONTRIBUTING.md#translations).
