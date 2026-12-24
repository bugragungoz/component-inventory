# Component Inventory 1.0.0-beta.7

Adetlerin ve verilerin doğruluğuna odaklanan büyük bir düzeltme sürümü. Önceki sürümün üzerine kurun.

**Önemli:** İlk açılışta veritabanı yeni biçime geçer; eski halinin bir kopyası `backups` klasörüne
alınır. Bundan sonra eski bir sürüm bu veritabanını açamaz.

**Kurulum:** aşağıdan birini seçin.

- `Component.Inventory_1.0.0-beta.7_x64-setup.exe`: yalnızca sizin kullanıcınıza, yönetici izni istemez.
- `Component.Inventory_1.0.0-beta.7_x64_tr-TR.msi` / `_en-US.msi`: bilgisayarın tamamına, yönetici onayı ister.

**Tarayıcı eklentisi:** `component-inventory-extension-1.0.0-beta.7.zip` dosyasını sabit kalacağı bir
klasöre açın; Brave, Chrome ya da Edge'de eklentiler sayfasında **Geliştirici modu** > **Paketlenmemiş
öğe yükle** ile bu klasörü seçin. Önceki sürümün klasörü varsa içeriğini bununla değiştirip eklentiyi
yenilemeniz yeterli.

**Bu sürümde:**

- PDF siparişler çok daha güvenilir okunuyor. Taranmış (görüntü olan) PDF'ler de okunuyor; bunlarda her
  satırı kâğıtla karşılaştırın.
- İçe aktarma ekranı her satırın şimdiki ve sonraki stoğunu, okunmayan sütunları ve silinecek parçaları
  önceden gösteriyor. Aynı sipariş iki kez işlenemiyor.
- İçe aktarmayı geri almak, sonradan elle yaptığınız değişiklikleri artık bozmuyor.
- Toplu işlemlerin her biri tek yedek ve tek "Geri al" ile çalışıyor.
- Projeler birden çok kart için planlanabiliyor, parçaları tek adımda stoktan düşülebiliyor.
- Virgüllü sayılar ("4,7") doğru okunuyor. Belirsiz bir adet tahmin edilmiyor, soruluyor.
- Arama, sıralama, etiketler, KiCad şemaları ve küçük pencereler için çok sayıda düzeltme.
- Güvenlik: açığı bilinen paketler güncellendi.

Bütün değişiklikler `CHANGELOG.md` dosyasında.

**Bilinen:** Kurulum dosyaları imzasız; SmartScreen sorarsa **Ek bilgi** > **Yine de çalıştır**.
Etiket sayfasının ölçüleri kâğıtta denenmedi; önce düz kâğıda bir sayfa basın.
