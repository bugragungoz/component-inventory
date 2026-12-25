# Component Inventory 1.0.0-beta.9

Temalar, kendi başlık çubuğu ve uygulama içinden güncelleme geldi. Önceki sürümün üzerine kurun; verileriniz yerinde kalır.

**Kurulum:** aşağıdan birini seçin.

- `Component.Inventory_1.0.0-beta.9_x64-setup.exe`: yalnızca sizin kullanıcınıza, yönetici izni istemez.
- `Component.Inventory_1.0.0-beta.9_x64_tr-TR.msi` / `_en-US.msi`: bilgisayarın tamamına, yönetici onayı ister.

**Tarayıcı eklentisi:** Uygulamayla birlikte kuruluyor. Tarayıcıya bir kez tanıtın: uygulamada
**Ayarlar** > **Tarayıcı eklentisi** adımları ve klasörün yolunu gösterir. Eski sürümden kalan eklentiyi
tarayıcının eklentiler sayfasından kaldırın. İsterseniz `component-inventory-extension-1.0.0-beta.9.zip`
dosyasını kendiniz de açıp yükleyebilirsiniz.

**Bu sürümde:**

- 33 tema: Ayarlar'da küçük pencereler olarak görünür, seçince uygulama hemen değişir.
- Pencerenin kendi başlık çubuğu var; menü, sayfalar, arama ve ayarlar tek satırda. Ayarlar'dan Windows'un
  çubuğuna dönülebilir.
- Ctrl+K komutları, ayarları ve temaları adıyla bulur. F11 tam ekran, Ctrl ile + ve - arayüz boyutu.
- Bundan sonraki sürümler uygulamanın içinden iner ve kurulur; siz istemeden bir şey inmez. Bu sürümü son
  kez elle kurun. Bu yolu gerçek bir güncellemeyle henüz denemedim.
- Silinen parça ya da proje soru sormadan silinir ve Ctrl+Z ile geri gelir.

Bütün değişiklikler `CHANGELOG.md` dosyasında.

**Bilinen:** Beta.6 ya da daha eski bir sürümden geçiyorsanız veritabanı ilk açılışta yeni biçime geçer;
eski halinin kopyası `backups` klasöründedir ve eski sürümler yeni veritabanını açamaz. Kurulum dosyaları
imzasız; SmartScreen sorarsa **Ek bilgi** > **Yine de çalıştır**.
