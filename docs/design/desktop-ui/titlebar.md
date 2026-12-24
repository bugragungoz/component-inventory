# Başlık çubuğu standardı

Programların ortak yüzü budur: hangi program açılırsa açılsın üst satır aynı yerdedir, aynı ölçüdedir ve aynı davranır. Araç çubuğu ile Windows'un başlık çubuğu tek satırdır.

## Yerleşim

Soldan sağa altı bölge. Sıra değişmez; programda olmayan bölge boş bırakılmaz, kalkar.

| Bölge | İçinde ne var | Kural |
|---|---|---|
| 1. Kimlik | logo 20px, ad 14px 600, yanında `muted` model ya da dosya adı, ok | Tek düğmedir, uygulama menüsünü açar |
| 2. Ana eylemler | en çok üç düğme | Çalışan tek eylem yeşil çerçeveli ya da dolu; diğerleri çerçeveli |
| 3. Görünümler | tek parçalı seçici | Programın sayfaları; sekme çubuğu ayrıca yapılmaz |
| 4. Durum | nokta + sözcük, varsa anahtar | Renk tek başına anlatmaz |
| 5. Araçlar | dışa aktarma, Ayarlar dişlisi | Dişli her zaman pencere düğmelerinden hemen öncedir |
| 6. Pencere | küçült, kapla ya da eski boyut, kapat | Her zaman görünür |

Bölge 2 ile 3 ve 4 ile 5 arasında 1px `line`, 24px yüksekliğinde ayraç olur. Boşluğun tamamı 4. bölgenin solunda toplanır; orası pencereyi sürükler.

## Ölçüler

- Yükseklik `titlebar-h` (46px). İçindeki her düğme `control-h` (28px) ve ortalanmış; alt kenarda 1px `line`.
- Sol boşluk 12px, düğmeler arası 8px, bölgeler arası 16px.
- Pencere düğmeleri `winbtn-w` (42px) x 46px; aralarında boşluk, köşelerinde yuvarlama yok, sağ üst köşeye bitişik. Fare köşeye itilince kapat düğmesine denk gelir.
- Simgeler 17px, tek çizgi 1.6px. Kaplıyken orta düğme iki kareye (eski boyut) döner.

## Renk

- Zemin `bg`, yazı `ink`, durgun simge `muted`. Çubuk ayrı bir renkte değildir; pencerenin devamıdır.
- Üzerine gelince `surface-2`; kapat düğmesinde zemin `warn`, çizgi `bg`.
- Pencere odakta değilken ad ve simgeler `muted` olur, yeşil kalmaz.
- Tema değişince çubuk aynı anda değişir. İlk karede sistemin beyaz çubuğu görünmez.

## Davranış

- Boş yerden sürüklenir. Düğmenin üstünde başlayan sürükleme pencereyi oynatmaz.
- Çift tıklama kaplar ya da eski boyuta döndürür. Kaplıyken sürüklenince pencere farenin altında eski boyutuna döner.
- Kenarlar `resize-edge` (5px) genişliğinde boyutlandırır; kaplıyken ve tam ekranda boyutlandırmaz.
- Windows'un kenara yaslama ve Win + ok tuşları çalışmaya devam eder.
- Tam ekranda çubuk kalır; ortadaki düğme tam ekrandan çıkarır.
- Üç düğmenin ipucu vardır: Minimize, Maximize / Restore, Close. Ekran okuyucu adları da aynıdır.
- Kapat, kaydedilmemiş iş varsa bir kez sorar; yoksa hemen kapanır.

## Dar pencere

Sırayla: görünüm ve eylem adları simgeye döner, model adı kalkar, durum yalnız noktaya iner (sözcük ipucunda), seyrek eylemler menüye girer. Kimlik, dişli ve pencere düğmeleri hiç kaybolmaz. 1280 x 720'de her şey sığar.

## Çıkış yolu

Ayarlar > Appearance > Window: "own title bar" kapatılınca sistemin çubuğu gelir, araç çubuğu üç düğmesi olmadan altında kalır. macOS'ta sistemin düğmeleri solda kalır ve kimlik onların sağından başlar.

## Araçlar

| Araç | Nasıl |
|---|---|
| Rust + egui | `with_decorations(false)`, `ViewportCommand::StartDrag`, `BeginResize`, `Maximized` |
| Tauri | `decorations: false`, `data-tauri-drag-region`; pencere izinleri `core:window:allow-*` |
| Electron | `frame: false`, `-webkit-app-region: drag`, düğmelerde `no-drag` |
