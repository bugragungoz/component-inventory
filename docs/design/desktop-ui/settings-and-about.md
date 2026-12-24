# Ayarlar ve Hakkında

## Ayarlar penceresi

- Dişliyle ya da Ctrl+, ile açılır; programın üstünde bir penceredir, ayrı pencere değildir. Esc, Done ve dışına tıklama kapatır.
- Boyutu ekrandan alır, bölüm değişince boyutu değişmez. En çok `settings-w` x `settings-h`.
- Solda `nav-w` genişliğinde `surface` sütun: başlık, bölümler (`nav-item-h`), altta program adı ve sürüm.
- Seçili bölüm: `selected` zemin, solda 3px `accent-ink` çubuk, simge `accent-ink`, yazı 600.
- Sağda bölümün adı, bir cümlelik açıklaması ve gruplar. Gövde kayar; başlık ile alttaki satır yerinde kalır.
- Bir bölüm her açılışında en üstten başlar; önceki kaydırma yeri hatırlanmaz.
- Alttaki satır: solda "Saved as you go", sağda Done. Her değişiklik hemen uygulanır ve saklanır.

## Bölümlerin sırası

Appearance, programa özgü bölümler (en çok beş), Remote control (varsa), About. Her ayar tek bölümdedir. Komut arama (Ctrl+K) ayarları da bulur ve doğru bölümü açar.

## Appearance

Her programda aynı sırayla: Theme (küçük resimli seçici), Interface size (90, 100, 110, 125, 150 %), Window (own title bar, fill the screen at the start), sonra programa özgü görünüm ayarları.

## Ad ve bağlantı

Dışa aktarılan her görselde üstte programın adı (başlık bandı), altta imza ("bugra", "github.com/bugragungoz") ve dosyanın içinde bilgiler (EXIF, XMP: kim, program, başlık, tarih) bulunur. Yalnızca **imza** kapatılabilir; başlık bandı ile dosya bilgilerinin anahtarı yoktur ve bölümde bir cümleyle söylenir. Yazı alanı yoktur: kullanan kişi oraya başka ad yazamaz. E-posta hiçbir dosyaya yazılmaz.

## Açıklama gerektiren özellik

Remote control gibi, adı kendini anlatmayan bölümler şu düzeni kullanır:

1. İki cümle: ne olduğu ve kimin için olduğu.
2. Durumuyla birlikte anahtar: "On, listening on port 5025".
3. "What it is good for": iki ya da üç gerçek kullanım.
4. "Try it": kopyalanacak, çalışan kısa örnek; ne yazdıracağı söylenir.
5. Bağlantı ayrıntıları ve sınırlar: neye erişemediği.

## About

Yukarıdan aşağı: 56px logo karosu; `app-name` ile ad, yanında `muted` uzun ad; `version` ile "Version 0.4.2 - MIT license"; güncelleme bölümü (`updates.md`); bir cümlede ne yaptığı; "Made by bugra"; github.com/bugragungoz ve proje düğmeleri; kılavuz düğmeleri; en çok dokuz tuş; son satırda neyle yapıldığı ve bağlı olunmayan markalar ("Not affiliated with ..."). Tema başkasınınsa adı burada anılır.
