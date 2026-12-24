# Pencere

Başlık çubuğunun kendisi `titlebar.md` dosyasındadır.

## Açılış ve boyut

- İlk açılışta ekranı kaplar. "Fill the screen at the start" kapatılırsa son boyut ve yer kullanılır.
- Kaplı pencere küçültülünce kullanışlı bir boyut gelir: 1440 x 880, ekran küçükse ekranın yüzde 85'i.
- En küçük boyutta hiçbir düğme kaybolmaz ve üst üste binmez. 1280 x 720'de her şey sığar.
- Son yer artık olmayan bir ekrandaysa pencere ana ekranda açılır.

## Tam ekran (F11)

- F11 bütün ekranı örter, görev çubuğu da altında kalır; yeniden F11 ya da eski boyut düğmesi önceki hali, kaplıysa kaplı olarak geri getirir.
- Kaplı pencereden doğrudan tam ekrana geçme. Windows, çerçevesiz ve kaplı bir pencerenin çizim alanını görev çubuğuna kadar tutar; altta siyah şerit kalır. Önce kaplamayı bitir, sonra tam ekran yap; çıkarken ters sırayla.
- Bunu tek bir işlev yapar; F11, menü, komut arama ve düğme onu çağırır.

| Araç | Tam ekrana geçiş |
|---|---|
| Rust + egui | `Maximized(false)`, sonra `Fullscreen(true)`; çıkışta `Fullscreen(false)`, sonra `Maximized(true)` |
| Tauri (çerçevesiz) | `unmaximize()`, sonra `setFullscreen(true)`; çıkışta tersi |
| Electron | `setFullScreen(true)`; kaplı pencereden de dene |

## Tek kopya

- İkinci başlatma çalışan pencereyi öne getirir, küçültülmüşse geri açar, verilen dosyaları ona devreder ve çıkış kodu 0 ile kapanır.
- Kilit kullanıcı başınadır. Program çökerse kilidi işletim sistemi bırakır; "zaten çalışıyor" diye takılı kalmaz.
- Çalışan kopya yanıt vermiyorsa bunu söyleyen bir pencere çıkar, sessizce kapanmaz.
- Windows'ta odak hakkı ikinci süreçtedir: çıkmadan önce `AllowSetForegroundWindow` ile çalışana verilir.

| Araç | Başlık çubuğu | Tek kopya |
|---|---|---|
| Rust + egui | `with_decorations(false)`, `ViewportCommand::StartDrag`, `BeginResize` | kilit dosyası + 127.0.0.1 üzerinde anahtarlı bağlantı |
| Tauri | `decorations: false`, `data-tauri-drag-region` | `tauri-plugin-single-instance` |
| Electron | `frame: false`, `-webkit-app-region: drag` | `app.requestSingleInstanceLock()` |

## Durum çubuğu

Yükseklik `status-h`. Solda ne olduğu ("Demo - simulated DSO2D15"), ortada hız ya da ilerleme, sağda sürüm ve proje bağlantısı. Uyarı kutusu gerektirmeyen her haber burada durur.
