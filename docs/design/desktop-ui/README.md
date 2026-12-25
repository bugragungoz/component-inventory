desktopUI, bugra'nın masaüstü programlarının ortak pencere düzenidir: kendi başlık çubuğu, tek çalışan kopya, aynı Ayarlar ve aynı Hakkında. HUSBB'nin arayüzünden çıkarıldı (0.4.2); Ayarlar ve Hakkında'nın ölçüleri onun kodundan alındı, kalan değerler aynı ölçekten seçildi. Rust + egui, Tauri ya da başka bir araçla yapılan programlar aynı kurallara uyar.

## Her programda bulunan yedi şey

1. **Kendi başlık çubuğu.** Araç çubuğu aynı zamanda başlık çubuğudur ve temanın renklerindedir (`bg`, `ink`). Windows'un çubuğu görünmez. Bütün programlarda aynı sıra ve ölçüler: `titlebar.md`.
2. **Tam ekran başlangıç.** Pencere ilk açılışta ekranı kaplar; görev çubuğu görünür kalır. Ayarlardan kapatılır.
3. **Tek kopya.** İkinci kez açılınca yeni pencere gelmez, çalışan öne gelir ve verilen dosyayı açar.
4. **Ayarlar penceresi.** Solda bölümler, sağda ayarlar, sağ altta Done. Kaydet düğmesi yok.
5. **Hakkında.** Ayarların son bölümüdür: logo, sürüm, güncelleme, ne yaptığı, bugra, bağlantılar, tuşlar.
6. **Program içinden güncelleme.** Yeni sürüm programda görünür, oradan indirilir ve kurulur: `updates.md`.
7. **Temalar.** Hepsi aynı renk adlarını kullanır. Daha fazlası "Temalar" artifact'ında.

Ayrıntılar: `titlebar.md`, `window.md`, `updates.md`, `settings-and-about.md`, `behaviour.md`. Yeni programa başlarken `checklist.md`.

## Content fundamentals

- Arayüz İngilizce, kılavuz İngilizce ve Türkçedir. Cümle düzeni kullanılır: "Fill the screen at the start".
- Düğme eylemi söyler: "Copy example", "Open...", "Done". "OK" ve "Submit" kullanılmaz.
- Ayar adı bir iştir, altındaki satır kapalıyken ne olduğunu söyler: "Off: the size and place it had last".
- Hata ne olduğunu ve ne yapılacağını yazar: "The port is in use. Choose another one."
- Aynı komut iki yerde durmaz. Bir şey sık kullanılıyorsa araç çubuğunda, seyrekse logodaki menüde, bir kez ayarlanıyorsa Ayarlar'dadır.
- Emoji, ünlem ve övgü yok.

## Visual foundations

- Zemin `bg`, üstüne gelen her şey `surface`. Ayrım gölgeyle değil `line` çizgisiyle yapılır; gölge yalnızca pencere ve menüde (`shadow-dialog`, `shadow-menu`).
- Bir ekranda bir dolu düğme (`accent` üstünde `on-accent`). Diğerleri `line-strong` çerçeveli.
- Yeşil bir yazı ya da simgeyse `accent-ink`; açık temalarda `accent` yazı olarak okunmaz.
- Alan ve anahtar çerçevesi `border-control`. `faint` okunması gereken yazıda kullanılmaz.
- Yazı 13px, açıklama 11.5px, sayı `mono`. Değişen sayılar eş genişlikte rakamla yazılır ki satır oynamasın.
- Köşe: pencere `radius-box`, alan ve satır `radius-ctl`, düğme `pill`.
- Hareket yok denecek kadar az: `dur-hover`, `dur-switch`. Sistem hareketi azaltıyorsa sıfır.
- Renk tek başına durum anlatmaz; `ok`, `warn`, `caution`, `info` yanında sözcük olur.

## Iconography

Simgeler 24px ızgarada tek çizgi, 1.6px kalınlık, yuvarlak uçlardır; 17px çizilir. Durgunken `muted`, seçiliyken `accent-ink`. Logo program başına ayrıdır, `selected` karo üzerinde 56px durur; buradaki dalga HUSBB'nin işaretidir, yeni program kendi işaretini koyar.

## "Bugra" ile ilişkisi

"Bugra" web, belge ve telefon dahil genel dildir; desktopUI onun masaüstü penceresidir. Ortak renk adları aynı değerleri taşır (Bugra temaları). desktopUI denetimleri daha sıktır: 28px, çünkü fare ile kullanılır.

## Geliştirme

Bir programda daha iyi bir çözüm bulununca önce buraya yazılır, sonra diğer programlara taşınır. Kural değişince `checklist.md` de değişir.
