# Davranış

## Hiçbir şey kendiliğinden kımıldamaz

- Boş ekran, bağlantı ekranı ve pencereler, içlerindeki yazı değişse de yerinde kalır. Yükseklik yalnızca büyür, içerik yeniden ortalanmaz.
- Görünüm değişince ilk kare yeni düzenle çizilir. Eski panelin yeriyle çizilen tek kare bile göze zıplama olarak görünür (egui: `request_discard`).
- Kartlar tam piksele oturur. Boş ekrandaki yazı sürükleyince işaretlenmez, tekerlek onu kaydırmaz.

## İlk açılış ve boş ekran

- Boş ekran ne işe yaradığını bir cümlede söyler ve tek ana düğmeyle başlatır; ikinci yol yanında durur.
- İlk açılışta en çok üç ipucu olan bir kart çıkar, "Got it" ile bir daha gelmez. Tur, adım adım balon yok.

## Geri alma sorudan iyidir

Silme ve değiştirme hemen olur, altta "Removed Frequency  Undo" bildirimi çıkar. Soru yalnızca geri alınamayan işte sorulur. Bildirim denetimlerin üstünü örtmez, odak çalmaz, 5 saniyede gider.

## Ortak tuşlar

| Tuş | İş |
|---|---|
| Ctrl+K | Komut ara |
| Ctrl+, | Ayarlar |
| Ctrl+O, Ctrl+S | Aç, kaydet |
| Ctrl+E | Dışa aktar |
| Ctrl+Z, Ctrl+Y | Geri al, yinele |
| Ctrl +, Ctrl -, Ctrl 0 | Arayüz boyutu |
| F1 | Tüm tuşlar |
| Esc | En üstteki pencereyi kapat |

## Menüler

Logodaki menü dosya işlerini, yardımı ve çıkışı toplar. Nesneye sağ tıklayınca yalnızca o nesneyle ilgili komutlar gelir. Her komutun tuşu sağında yazar. Kullanılamayan komut soluk durur ve ipucunda nedenini söyler.

## Klavye ve okunabilirlik

Her denetime Tab ile ulaşılır, odak `focus-ring` ile görünür. Yazı en az 4.5:1, denetim çerçevesi en az 3:1. Arayüz 150 %'de taşmaz.
