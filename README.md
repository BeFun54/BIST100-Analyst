# BIST100 Analist V2.11

BIST100 hisselerini canlı olarak izleyebileceğiniz; klasik mum (candlestick)
grafikleri, son 7 günün haberleri, altın fiyatları, gelişmiş teknik formasyon
taraması, akıllı portföy takibi, **AI portföy simülasyonu**, **Midas manuel emir
fişi ve fiş takibi**, **onayladığınız fişlerden oluşan portföy**, **Hisse Seven
tarzı çoklu teyitli teknik tarama**, **yarı otomatik yüksek güvenli emir fişi
akışı**, **şifre değiştirme**, **planlı sunucu açma/kapama ve gece uykusu** ve
haber destekli **yapay zeka analizlerini** tek ekranda birleştiren web
uygulaması.

**Son sürüm:** [v2.11.0 — Yarı Otomatik Emir Fişi ve Yüksek Güven Filtresi](https://github.com/BeFun54/BIST100-Analyst/releases/tag/v2.11.0)

## V2.11 yenilikleri

- **Yarı otomatik emir fişi akışı**: Yalnızca güvenlik kriterlerini geçen
  yüksek güvenli alımlar “🤖 Yarı otomatik hazır” olarak işaretlenir ve
  Emir Fişi sekmesinde öne alınır. Diğer fişler “🔒 Manuel” etiketiyle kalır;
  satışlar her zaman manueldir.
- **Yüksek güven filtresi**: Piyasa rejimi (XU100 risk-on), endeks günü ve
  genişlik, SMA20/SMA50/SMA200 trendi, teknik skor ≥ 70, RSI 50–69, MACD,
  ADX/+DI/-DI, hacim teyidi, aşırı uzanmama, 20 günlük zirve bölgesinden uzak
  olma, R/R ≥ 1.5, AI güveni ≥ %70, yükseliş olasılığı ≥ %60, düşüş olasılığı
  ≤ %35 ve olumsuz haber bulunmaması birlikte aranır.
- **Haber ve olasılık odaklı AI**: AI kararlarında her alım için `upProb`
  (yükseliş %) ve `downProb` (düşüş %) ile `newsRisk` (low/medium/high) ve kısa
  haber notu ister. Prompt; haber başlıklarını olumlu/olumsuz/risk olarak
  yorumlamayı, tepe avcılığından ve risk-off piyasada alımdan kaçınmayı,
  boğa/yatay/ayı senaryosunu olasılıklarla özetlemeyi zorunlu kılar.
- **Haber kapsamı genişledi**: Açık pozisyonlar, en hareketli hisseler ve
  teknik adayların son 7 günkü haberleri AI’ya daha ayrıntılı verilir.
- **Sert alım guardrail’leri**: Risk-off piyasada normalde alım reddedilir
  (istisna: skor ≥ 80 hacimli kırılım), olumsuz haber veya yüksek haber
  riskinde alım reddedilir, düşüş olasılığı %40 üzeri veya yükseliş olasılığı
  %55 altındaki alımlar engellenir; 20 günlük zirvede RSI ≥ 68 olan hissede
  alım yapılmaz.
- **Yeni karar alarmı**: Yarı otomatik hazır fiş oluşunca uygulama içi toast,
  masaüstü bildirimi (izin verilirse), sesli uyarı ve sekme başlığı uyarısı
  verilir; bildirime tıklayınca Emir Fişi sekmesi ve ilgili karar açılır.
- **Hızlı hazırla**: “🚀 Midas’ı aç + kopyala” Midas Atlas’ı yeni sekmede açar
  ve fiş metnini panoya kopyalar. Ayrıca **Sembol**, **Adet**, **Limit fiyat**,
  **Yön** ve gerektiğinde **Güncel fiyat** alanları tek tek kopyalanabilir.
  Midas’a yapıştırma ve emir onayı tamamen sizde kalır.
- **Sıra takibi**: Yarı otomatik fişler “Sıradaki 2/4” gibi numaralandırılır;
  aynen/farklı/yapmadım işaretledikçe sıradaki fişe otomatik geçilir. Kartlarda
  güvenlik kriteri kontrol listesi, AI güveni, yükseliş/düşüş olasılıkları,
  haber riski, teknik skor ve R/R görünür.
- **Fiyat tazeliği ve hatırlatma**: Güncel fiyat karar fiyatından %2+ saparsa
  görsel ve sesli uyarı çıkar ve güncel fiyatı kopyalama düğmesi gösterilir.
  Bekleyen yarı otomatik fişler için varsayılan 15 dakikalık hatırlatıcı
  açılıp kapatılabilir; masaüstü bildirimi izni düğmeyle verilir.
- **Sınır**: Uygulama Midas’a giriş yapmaz, tıklamaz, yapıştırmaz, DOM’una
  müdahale etmez ve emir göndermez. Midas API/otomasyonu ancak Midas’ın yazılı
  izni veya MatriksIQ/kurumsal API ile mümkündür. Yatırım tavsiyesi değildir.

## V2.10 yenilikleri

- **Planlı sunucu**: Windows Görev Zamanlayıcı ile hafta içi **09:50**'de sunucu
  başlar, **18:40**'ta durur. (Cuma 18:30 haftalık kapanışı kaçmasın diye duruş
  18:40.)
- **Uyandırarak başlatma**: Başlatma görevi `WakeToRun` ile bilgisayarı uyku
  modundan uyandırır ve sunucuyu arka planda (gizli) çalıştırır.
- **Gece uykusu**: Her gün **23:00–08:00** arasında bilgisayarda 30 dakika
  hareketsizlik olursa uykuya geçer. Gündüz veya sunucu aktif saatlerinde uyku
  tetiklenmez.
- **Değiştirilebilir plan**: `sunucu-plan.json` ile saatler, günler, gece
  penceresi ve hareketsizlik süresi ayarlanır. `Sunucu Plani.bat` (veya
  `sunucu-zamanla.ps1`) planı Görev Zamanlayıcı'ya uygular.
- **Manuel kontrol**: `sunucu-baslat.ps1` / `sunucu-durdur.ps1`; Görev
  Zamanlayıcı'yı kaldırmak için `sunucu-zamanla.ps1 -Remove`.
- **Akıllı başlatıcı**: `BIST100 Baslat.bat`, sunucu zaten açıksa ikinci kez
  başlatmaz; yalnızca tarayıcıyı açar.

Ayrıntılar: [Sunucu zamanlama ve gece uykusu](#sunucu-zamanlama-ve-gece-uykusu)

## V2.9 yenilikleri

- **Şifre değiştirme**: Hesap penceresinde **🔑 Şifre Değiştir** bölümü. Mevcut
  şifre, yeni şifre ve yeni şifre tekrarı girilir; yeni şifre en az 8 karakter
  olmalıdır.
- **Güvenli oturum yenileme**: Şifre değişince diğer cihazlardaki oturumlar
  kapatılır, bu cihaz yeni oturumla açık kalır.
- **Doğrulama**: Mevcut şifre yanlışsa, yeni şifre kısaysa veya mevcut şifreyle
  aynıysa işlem reddedilir. Denemeler hız sınırına tabidir.
- **Şifreler görülemez**: `scrypt` ile tek yönlü hashlenir; düz metin saklanmaz.
  Şifre unutulursa görüntülenemez, sıfırlanması gerekir.
- **Tek kullanıcı akışı**: “Şifremi unuttum” e-postası yoktur; bu uygulama yerel
  ve kişisel kullanım içindir.

## V2.8 yenilikleri

- **Hisse Seven tarzı teknik tarama**: BIST100'ün tamamı günlük verilerle
  taranır; SMA5/20/50/200, RSI, MACD, ADX/+DI/-DI, hacim oranı, ATR, Bollinger,
  Aroon, MFI, lineer regresyon ve destek/direnç seviyeleri tek bir teknik skorda
  birleştirilir.
- **AI Portföy → Teknik sekmesi**: Taranan ilk 12 aday, skor, kurulum tipi,
  trend, RSI, hacim, ADX/DI, ATR%, SMA20 farkı, risk/ödül, stop ve hedef
  sütunlarıyla görünür. XU100 rejimi (risk-on / risk-off) üstte gösterilir.
- **AI kararına teknik girdi**: AI artık fiyat listesinin yanında her adayın
  teknik özetini, açık pozisyonların teknik durumunu ve stop/hedef seviyelerini
  görür.
- **Çoklu teyit kuralları**: Alım için trend + momentum + hacim + risk/ödül
  teyidi; SMA5 üzerine hacimli geçiş, MACD pozitifliği, RSI 45-68, ADX>=20 ve
  +DI>-DI, hacim oranı >=1.2 gibi koşullar prompta açıkça yazılır.
- **FOMO ve düşen bıçak filtresi**: SMA20'den %8+ uzaklaşan, aşırı alım
  bölgesindeki veya güçlü düşüş trendindeki hisselerde yeni alım reddedilir.
- **Pozisyon disiplini**: Yeni alımda hisse başına en fazla %25 portföy ağırlığı
  ve en fazla 6 hisse sınırı uygulanır; aşan emirler kısmi uygulanır veya
  reddedilir.
- **Stop ve hedef**: AI her alım için stop ve hedef üretir; bunlar Kararlar,
  Emir Fişi ve kopyalanan emir metninde görünür.
- **Senaryo özeti**: AI karar özetinde boğa / nötr / ayı senaryosunu ve yaklaşık
  olasılığını belirtir; işlem yalnızca en olası senaryoya göre yapılır.
- **Not**: Bu çerçeve teknik teyit ve risk yönetimini güçlendirir; isabet veya
  kâr garantisi değildir. Yatırım tavsiyesi değildir.

## V2.7 yenilikleri

- **Onayladığım portföy**: AI Portföy → Portföy sekmesinde artık iki görünüm
  var: **Onayladıklarım** ve **AI Sanal**. Varsayılan görünüm, yalnızca Emir
  Fişi’nde **“✓ Aynen yapıldı”** veya **“≈ Farklı fiyat/adet”** işaretlediğiniz
  fişlerden oluşur.
- **Onaylanan fiyatlar esas alınır**: “Aynen yapıldı” fişteki fiyat/adetle,
  “Farklı fiyat/adet” ise girdiğiniz gerçek fiyat/adetle hesaba katılır.
- **Fiyat bilgileri**: Her pozisyon için onaylanan ortalama maliyet, güncel
  fiyat, güncel değer, açık K/Z, yüzde ve günlük değişim gösterilir.
- **Onaylı işlemler**: Yalnızca onayladığınız alım/satımlar; tarih, adet, onay
  fiyatı, tutar, gerçekleşen K/Z ve notunuz.
- **Satışlar**: Onayladığınız satışlar izlenen pozisyondan düşülür; gerçekleşen
  K/Z hesaplanır. Pozisyon yoksa işlem “izlenen pozisyon yok” notuyla listelenir.
- **AI Sanal ayrı**: AI’nın kendi sanal portföyü, işlemleri ve haftalık özeti
  “AI Sanal” görünümünde değişmeden durur.
- **Kapsam**: Bu portföy Midas hesabınızın tamamı değildir; yalnızca bu
  uygulamada onayladığınız fişleri temsil eder. Yatırım tavsiyesi değildir.

## V2.6 yenilikleri

- **Fiş takibi**: Her Midas emir fişini **“✓ Aynen yapıldı”**, **“≈ Farklı
  fiyat/adet”** veya **“✗ Yapılmadı”** olarak işaretleyebilirsiniz.
- **Farklı fiyat/adet**: Gerçekleşen fiyat, adet ve not girilir; fiş kartında
  “Gerçekleşen” satırı olarak görünür.
- **Karar seçici**: Emir Fişi sekmesinde son kararlar arasında geçiş yapılır;
  eski fişlerin durumları da görünür. “En son” düğmesi en güncel karara döner.
- **Özet**: Seçili karar için kaç fişin aynen/farklı/yapılmadı/bekliyor olduğu
  üstte gösterilir.
- **Hesapta saklanır**: İşaretler SQLite’ta kullanıcı hesabına bağlıdır; sayfa
  yenilense veya başka cihazda girilse de korunur. Simülasyon sıfırlanınca
  işaretler de silinir.
- **Zorunlu değil**: Fişler AI’nın sanal portföy önerisidir; adet/fiyatı kendi
  Midas hesabınıza göre değiştirebilirsiniz. İşaretler yalnızca takip amaçlıdır;
  sanal portföyü değiştirmez.

## V2.5 yenilikleri

- **Midas Emir Fişi**: AI Portföy’ün son kararındaki alış/satışları, Midas’ta
  manuel olarak girilebilecek kopyalanabilir emir fişlerine çevirir. API, şifre
  veya otomatik emir kullanmaz; emri Midas’ta siz onaylarsınız.
- **Emir Fişi sekmesi**: Sembol, işlem yönü, adet, karar fiyatı, güncel fiyat,
  tutar ve AI gerekçesi; “Fişi kopyala” ve “Midas’ı aç” düğmeleri.
- **Fiyat farkı uyarısı**: Karar fiyatı ile güncel fiyat %2’den fazla ayrılırsa
  sinyalin eskiyebileceği belirtilir.
- **Sanal/gerçek ayrımı**: Fişlerin sanal portföy kararı olduğu ve gerçek Midas
  hesabındaki adet/nakit ile birebir aynı olmayabileceği açıkça yazılır.

## V2.4 yenilikleri

- **Ayarlanabilir sanal bütçe**: 1.000–1.000.000 TL arası (varsayılan 5.000).
  “Yeni Simülasyon” ile bütçe değiştirilebilir; mevcut sanal geçmiş sıfırlanır.
- **Dinamik karar sıklığı**: 15 / 30 / 60 / 120 / 240 dakika; varsayılan 60.
  Simülasyon penceresinden anında değiştirilebilir; sonraki AI kararı yeni
  sıklığa göre planlanır.
- **Üst çubuk yeniden düzenlendi**: arama → favoriler → varlıklar → formasyon →
  AI analiz → AI portföy → takip → API → hesap → yenile.
- **Token tasarrufu**: Otomatik AI kontrolleri yalnızca iş günleri ve taze piyasa
  verisi varken çalışır. Gece, hafta sonu ve tatilde AI çağrısı yapılmaz.
- **Veritabanı taşıma aracı**: `Veritabani Aktar.bat` ile hesap veritabanı ve
  şifreli AI anahtarı başka bilgisayara güvenle taşınır; mevcut veri yedeklenir.

## V2.3 yenilikleri

- **AI Portföy (sanal işlem)**: ayarlanabilir sanal bütçeyle, long-only ve
  komisyonsuz olarak AI'nın kendi kararlarıyla alıp sattığı deney penceresi.
  Seçilen sıklıkta karar, işlem geçmişi, karar gerekçeleri ve haftalık kâr/zarar
  raporu.
- **Sürekli birleşik bütçe**: kâr/zarar haftalar arasında taşınır; Cuma raporu
  alınır, pozisyonlar satılmaz. Gerçek emir gönderilmez.

## V2 yenilikleri

- **OpenAI uyumlu çoklu sağlayıcı desteği**: NVIDIA NIM, OpenAI, OpenRouter,
  Groq, DeepSeek, EVREN (SSB) ve özel adresler; kullanıcı bazlı API anahtarı.
- Sağlayıcı seçildiğinde Base URL ve model listesinin otomatik dolması,
  hesaptaki modellerin çekilmesi ve bağlantı testi. Sağlayıcıya özel kullanım
  şartları (ör. EVREN) otomatik yönetilir.
- **Hesaplar ve cihazlar arası senkron**: e-posta/şifre ile giriş; Varlıklarım ve
  favoriler hesaba bağlı, başka cihazda aynı hesapla görünür.
- **PWA**: mobilde ana ekrana eklenebilir; aynı hesap ve API ile çalışır.
- **Şifreli AI anahtarı**: hesaba kaydedilen anahtar AES-256-GCM ile saklanır;
  düz metin tutulmaz.
- **Akıllı takip ve bildirimler**: Varlıklarım'daki hisseler tahmini zirveye
  yaklaşınca/ulaşınca, sert düşünce ve AI düşüş riski gördüğünde uygulama içi
  uyarı; AI kontrolü varsayılan 15 dakika, ayarlanabilir.
- **Gelişmiş formasyon motoru**: trend, geometri, kırılım tazeliği ve ihlal
  kontrolleri; RSI/SMA/ATR bağlamı.
- Formasyonların haber ve fiyat serisiyle **AI doğrulaması**; onay, düzeltme,
  eleme ve iki yön karşılaştırması.
- Haberleri kullanarak **yakın (1-4 hafta) ve uzak (3-12 ay) vadeli** AI tahmini.
- Grafikten doğrudan **Varlıklarıma Ekle**.
- **Glassmorphism** teması.
- Altın fiyatlarının hesaplanmadan **Truncgil Finans**’tan doğrudan çekilmesi.

## Öne çıkanlar

- **Tüm BIST100 hisseleri** alfabetik olarak listelenir; son fiyat, günlük ve
  haftalık değişim renkli gösterilir. Fiyatlar 60 saniyede bir yenilenir.
- **Hisseye tıklayınca** satır genişler; hacimli mum grafiği açılır.
  **5 Yıl / 1 Yıl / 6 Ay / 1 Ay / Bugün** aralıkları, `⛶ Büyüt` ve OHLC
  tooltip'i korunmuştur.
- **Grafikten doğrudan Varlıklarıma Ekle**: İster ana ekrandaki genişleyen
  grafikten ister büyütülmüş grafik penceresinden, güncel fiyat ve tarih ön
  doldurulmuş mini formla hisse portföye eklenebilir.
- **Bugünün Trendleri + Altın** aynı görünümde: haftanın en hareketli 8 hissesi
  sparkline'larla, hemen yanında **Truncgil Finans'tan doğrudan** Gram/Çeyrek/Tam
  (TL) ve Ons (USD) altın fiyatları.
- **Haberler** aynı sağ panelde: seçili hissenin son 1 haftası; hisse seçili
  değilse piyasa gündemi (Google Haberler).
- **Varlıklarım**: hisse, adet, alış fiyatı ve alış tarihi ile portföy kaydı;
  formasyon beklentisi, tahmini satış hedefi, kâr/zarar takibi (localStorage).
- **🔔 Takip ve bildirim merkezi**: Varlıklarım'daki her hisse için hedefe
  yaklaşma/ulaşma, sert düşüş ve AI düşüş riski uyarıları; okunmamış rozeti,
  geçmiş listesi ve ayarlar paneli. Bildirimler misafirde yerel, hesapta
  cihazlar arası senkron.
- **Gelişmiş formasyon motoru**: Çift Dip/Zirve, TOBO/OBO, Yükselen/Düşen
  Üçgen, Fincan-Kulp, Boğa/Ayı Bayrağı, Düşen/Yükselen Kama, Altın/Ölüm
  Kesişimi, Yuvarlak Dip/Tepe. Önceki trend, geometri, kırılım tazeliği ve
  formasyon ihlali kontrolleriyle hatalı sinyaller ayıklanır.
- **AI formasyon doğrulaması**: Kural tabanlı adaylar, gerçek fiyat serisi,
  RSI/SMA ve haber bağlamıyla yapay zekâ tarafından onaylanır, düzeltilir veya
  elenir. AI'ye ulaşılamazsa kural tabanlı sonuçlar kaybolmaz.
- **Haber destekli yakın/uzak vade analizi**: Piyasa ve tek hisse analizleri;
  haberlerin olası etkisi, teknik görünüm, **1-4 hafta** ve **3-12 ay** vadeli
  senaryolar, destek/direnç bantları ve riskler.
- **Çoklu sağlayıcı + çok kullanıcılı API anahtarı**: OpenAI uyumlu tüm
  sağlayıcılar (NVIDIA NIM, OpenAI, OpenRouter, Groq, DeepSeek, EVREN ve özel
  adresler); her kullanıcı kendi anahtarını tarayıcısında saklar.
- **Hesap ve cihazlar arası senkron**: 👤 Giriş/Kayıt ile Varlıklarım ve
  favoriler hesaba bağlanır; başka cihazda aynı hesapla görünür.
- **PWA**: manifest + service worker ile telefonda uygulama gibi açılır.
- **Glassmorphism teması**: Buzlu cam paneller, ışık kırılmalı kenarlıklar
  ve dinamik ortam ışığı (yerleşim birebir korunmuştur).

## Altın fiyatları

- **Gram / Çeyrek / Tam altın**: [Truncgil Finans](https://finans.truncgil.com/today.json)
  JSON servisinden **doğrudan satış fiyatı** olarak alınır (TL).
- **Ons altın**: aynı kaynaktan **USD/ons** olarak alınır; TL'ye çevrilmez.
- Veri **60 saniye** önbelleklenir; kaynak saat bilgisi panelde gösterilir.
- Truncgil'e erişilemezse Yahoo Finance (`GC=F` + `TRY=X`) yedek hesaplaması
  devreye girer ve panelde **"Yedek kaynak · Hesaplanan değerler"** yazar.
- Fiyatlar bilgi amaçlıdır; kuyumcu alış/satış farkı ve yerel fiyatlar farklı
  olabilir.

## Hesaplar, cihazlar arası senkron ve PWA

- Sağ üstteki **👤 Giriş** ile e-posta/şifre hesabı oluşturulur.
- **Varlıklarım** ve favoriler hesaba bağlanır; aynı hesapla başka bir cihazda
  giriş yapınca otomatik görünür.
- İlk girişte bu cihazdaki yerel varlıklar için **“Aktar / Boş başla”** sorulur;
  aynı sembol/adet/fiyat/tarih kayıtları tekrar eklenmez.
- AI anahtarınızı **🔑 API → Hesabıma kaydet** ile **AES-256-GCM** şifreli olarak
  hesaba kaydedebilirsiniz; cihazlar arasında taşınır. Sunucu anahtarı düz metin
  saklamaz.
- Şifreleme anahtarı `APP_SECRET` ortam değişkeninden veya otomatik oluşturulan
  `data/.secret` dosyasından gelir. **`data/.secret` dosyasını yedekleyin**;
  kaybolursa hesaptaki AI anahtarları çözülemez.
- Hesaplar **Node.js 22.5+** (yerleşik `node:sqlite`) gerektirir. Node 18'de
  uygulama misafir modunda çalışır; Python yedeğinde hesap/senkron yoktur.
- Veritabanı: `data/bist100.db` (gitignore'da).

### Şifre değiştirme

Giriş yaptıktan sonra **👤 Hesap → 🔑 Şifre Değiştir** bölümünü açın:

- Mevcut şifrenizi ve yeni şifrenizi (en az 8 karakter, iki kez) girin.
- Mevcut şifre yanlışsa, yeni şifre kısaysa veya mevcut şifreyle aynıysa işlem yapılmaz.
- Şifre değişince **diğer cihazlardaki oturumlar kapatılır**; bu cihaz açık kalır.
- Şifreler `scrypt` ile tek yönlü hashlenir; düz metin saklanmaz ve görüntülenemez.
  Şifre unutulursa sıfırlanması gerekir; “şifremi unuttum” akışı yoktur.

### Cihazlar arası kullanım

Sunucunun diğer cihazlardan erişilebilir olması gerekir:

- **Kalıcı:** VPS/cloud sunucu + HTTPS reverse proxy (Caddy/Nginx).
- **Hızlı test:** `cloudflared tunnel --url http://localhost:3010` ile geçici
  HTTPS adresi; bu adresi telefonda açıp **“Ana ekrana ekle”** ile PWA olarak
  yükleyin.

> **Önemli:** İki bilgisayarda ayrı ayrı `localhost:3010` açmak iki ayrı
> veritabanı oluşturur; hesaplar birbirini görmez. Aynı hesap için **tek bir
> sunucu** çalıştırın, diğer cihazlardan `http://<sunucu-ip>:3010` adresini
> kullanın.

### Veritabanını başka bilgisayara taşıma

Hesap veritabanı `data/bist100.db`, AI anahtarı şifreleme sırrı `data/.secret`
dosyasındadır. Taşımak için:

1. Kaynak bilgisayarda sunucuyu durdurun (dosyalar kilitliyken kopyalamayın).
2. Proje kökündeki **`data`** klasörünü komple hedef bilgisayara kopyalayın
   (`bist100.db`, `bist100.db-wal`, `bist100.db-shm`, `.secret`).
3. Hedef bilgisayarda **`Veritabani Aktar.bat`** dosyasını çalıştırın; araç
   mevcut veriyi `data/yedek-<tarih>` olarak yedekler, gelen veritabanını ve
   `.secret` dosyasını yerleştirir, kullanıcı sayısını doğrular ve sunucuyu
   başlatır.
4. Aktarımdan sonra yalnızca hedef bilgisayar sunucu olsun; diğer cihazlar
   `http://<hedef-ip>:3010` adresini kullansın. İki ayrı sunucu çalıştırmayın.

> Güvenlik: güçlü şifre kullanın, uygulamayı HTTPS ile yayınlayın, ortak
> cihazlarda çıkış yapın ve `data/.secret` ile `data/bist100.db` dosyalarını
> yedekleyin.

## Sunucu zamanlama ve gece uykusu

Windows Görev Zamanlayıcı ile sunucu ve dizüstü uyku planı kurulabilir.
Varsayılan plan (`sunucu-plan.json`):

| Görev | Zaman | Ne yapar |
|---|---|---|
| `BIST100-Sunucu-Baslat` | Hafta içi **09:50** | Bilgisayarı uyandırır (`WakeToRun`), sunucuyu arka planda başlatır |
| `BIST100-Sunucu-Durdur` | Hafta içi **18:40** | 3010 portundaki sunucuyu durdurur |
| `BIST100-Gece-Uyku` | Her gün **23:00** | 23:00–08:00 arası 30 dk hareketsizlikte bilgisayarı uyutur |

- Duruş saati **18:40** seçildi; Cuma 18:30 haftalık kapanış raporu kaçmasın.
  Başlangıç saati **09:50**; ilk AI kararı 10:05'ten önce sunucu hazır olsun.
- Gece uykusu **sadece 23:00–08:00** arasında ve **30 dakika** kullanıcı girdisi
  olmadığında tetiklenir. Sunucu aktif saatlerinde veya gündüz uyku tetiklenmez.
- Bilgisayar tamamen kapatılmışsa uyandırılmaz; uyku/Modern Standby'dan
  uyandırılır. Kullanıcı oturumu açık olmalıdır (kilit ekranı sorun değil).
- Uyandırma için RTC wake zamanlayıcıları AC ve DC'de etkinleştirilir
  (`powercfg`). Yine de pilde uyandırma donanıma bağlıdır; güvenilir uyandırma
  için bilgisayar **fişe takılı** olsun.
- Sunucu görevleri kullanıcı hesabında, yönetici yetkisi gerektirmeden
  oluşturulur. Görevler makineye özeldir; scriptler `sunucu-*.ps1`,
  `gece-uyku.ps1` ve `sunucu-plan.json` projededir.

### Planı değiştirme

`sunucu-plan.json` içindeki değerleri düzenleyin:

```json
{
  "serverStart": "09:50",
  "serverStop": "18:40",
  "serverDays": ["Mon", "Tue", "Wed", "Thu", "Fri"],
  "nightSleep": true,
  "nightStart": "23:00",
  "nightEnd": "08:00",
  "idleMinutes": 30,
  "serverPort": 3010
}
```

Sonra **`Sunucu Plani.bat`** dosyasına çift tıklayın (veya terminalde):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\sunucu-zamanla.ps1
```

- Durum: `powershell -NoProfile -ExecutionPolicy Bypass -File .\sunucu-zamanla.ps1 -Status`
- Kaldırma: `powershell -NoProfile -ExecutionPolicy Bypass -File .\sunucu-zamanla.ps1 -Remove`
- Hafta sonu da açık olsun isterseniz `serverDays` listesine `Sat`, `Sun` ekleyin.
- Gece uykusunu kapatmak için `nightSleep: false` yapın.
- `BIST100 Baslat.bat` sunucu zaten çalışıyorsa ikinci kez başlatmaz, yalnızca tarayıcıyı açar.
- Manuel kontrol: `sunucu-baslat.ps1` / `sunucu-durdur.ps1`.
- Loglar: `logs/sunucu-plan.log`, `logs/gece-uyku.log`,
  `logs/server-auto.out.log`, `logs/server-auto.err.log`.
- Test: `gece-uyku.ps1 -DryRun` uykuya geçmeden kararı loglar.

## Akıllı takip ve bildirimler

Üst çubuktaki **🔔 Takip** düğmesi portföy uyarılarını açar:

![Takip ve bildirim merkezi](docs/takip-bildirimleri.png)

- **Hedefe yaklaşma**: fiyat, tahmini satış hedefinin seçilen eşiğine (varsayılan
  %90) ulaştığında uyarı.
- **Hedefe ulaşma**: fiyat tahmini zirveye ulaştığında/aştığında “kâr
  realizasyonu değerlendirilebilir” uyarısı.
- **Sert düşüş**: günlük değişim seçilen eşiği (varsayılan -%5) geçtiğinde uyarı.
- **AI düşüş riski**: portföydeki hisseler AI ile düzenli kontrol edilir; yüksek
  risk, zirve bölgesi veya pozisyon azaltma sinyalinde gerekçeli uyarı verilir.

Hedef fiyat olarak önce **AI zirve tahmini**, yoksa kayıtlı formasyon beklentisi
kullanılır. AI kontrolü varsayılan **15 dakikada** birdir; ayarlardan 5/10/15/30/60
dakika seçilebilir, kapatılabilir veya **“Şimdi AI kontrolü yap”** ile elle
çalıştırılabilir. Otomatik AI kontrolü yalnızca **iş günleri 10:00–18:00** arasında
ve taze piyasa verisi varken çalışır; gece/tatilde token harcamaz. Fiyat hedefi ve
sert düşüş kontrolleri AI kotası harcamaz (60 saniyede bir).

> Uyarılar bilgilendirme amaçlıdır; yatırım tavsiyesi değildir. Sinyaller geçmiş
> fiyat/haber verisine dayanır ve geleceği garanti etmez.

## AI Portföy — sanal işlem deneyi

Üst çubuktaki **🤖 AI Portföy** düğmesi, gerçek emir göndermeyen bir paper
trading deneyi açar:

- **Ayarlanabilir sanal bütçe**: 1.000–1.000.000 TL arası (varsayılan 5.000),
  long-only, komisyonsuz, tam sayı lot. Açığa satış ve kaldıraç yoktur. AI, tüm
  BIST100 içinden istediği hisseyi seçebilir.
- **Dinamik karar sıklığı**: 15 / 30 / 60 / 120 / 240 dakika (varsayılan 60).
  Borsa açıkken 10:05–17:55 arasında seçilen sıklıkta karar verir. AI her kararda
  alır, satar veya nakit tutar; gerekçesini ve güvenini yazar.
- **Yeni Simülasyon**: Mevcut sanal portföyü, işlemleri ve haftalık geçmişi
  sıfırlayıp farklı bir başlangıç bütçesiyle yeniden başlatır.
- **Sürekli birleşik bütçe**: kâr/zarar haftalar arasında taşınır. Cuma 18:30'da
  haftalık rapor kapanır; pozisyonlar satılmaz, sonraki haftaya devam eder.
- **Ayrı pencere**: Portföy, İşlemler, Kararlar, **Emir Fişi** ve Haftalık
  sekmeleri. Her işlemin adedi, fiyatı, tutarı, gerçekleşen K/Z'si ve AI
  gerekçesi görünür.
- **Onayladığım portföy**: Portföy sekmesinde **Onayladıklarım** ve **AI Sanal**
  görünümleri arasında geçiş yapılır. Varsayılan **Onayladıklarım**, yalnızca
  Emir Fişi’nde “✓ Aynen yapıldı” veya “≈ Farklı fiyat/adet” işaretlediğiniz
  fişlerden oluşur; onaylanan ortalama maliyet, güncel fiyat/değer, açık K/Z,
  günlük değişim ve onaylı işlem geçmişi gösterilir. Midas hesabınızın tamamı
  değildir, yalnızca burada onayladığınız işlemleri temsil eder.
- **Midas Emir Fişi**: Son AI kararındaki geçerli alış/satışları, Midas’ta
  manuel girilecek kopyalanabilir fişlere çevirir. Fişte sembol, yön, adet,
  karar/güncel fiyat, tutar ve gerekçe bulunur. Midas API’si, şifresi veya
  otomatik emri kullanılmaz; emri Midas’ta siz onaylarsınız.
- **Fiş takibi**: Her fişi “✓ Aynen yapıldı”, “≈ Farklı fiyat/adet” veya
  “✗ Yapılmadı” olarak işaretleyebilirsiniz. Farklı seçilirse gerçek fiyat, adet
  ve not girilir. İşaretler hesaba bağlı saklanır; sayfa yenilense de korunur.
- **Karar seçici**: Emir Fişi sekmesinde son kararlar arasında gezinilir; eski
  fişlerin durumları görünür. “En son” düğmesi güncel karara döner.
- **Zorunlu değil**: Fişler AI’nın sanal portföy önerisidir; adet/fiyatı kendi
  Midas hesabınıza göre değiştirebilirsiniz. İşaretler sanal portföyü değiştirmez.
- **Sunucu otomatik**: uygulama kapalıyken de karar verir; ancak `node server.js`
  çalışıyor olmalıdır. Bunun için AI anahtarı **hesaba kayıtlı** olmalıdır:
  **🔑 API → “Hesabıma kaydet”**. Tarayıcıdaki anahtar yalnızca manuel
  “Şimdi Karar Ver” için yeterlidir.
- **Manuel kontrol**: “⚡ Şimdi Karar Ver” ile istediğiniz an tek karar
  çalıştırabilirsiniz. Duraklat/Devam Et ile otomatik kararları durdurabilirsiniz.

### Hisse Seven tarzı teknik çerçeve

YouTube’daki **Hisse Seven** kanalının videolarında tekrar eden yaklaşım
incelenerek AI Portföy karar motoruna uyarlandı:

- **Çoklu teyit**: Tek göstergeyle karar verilmez; trend (SMA5/20/50/200),
  momentum (RSI, MACD), trend gücü (ADX, +DI/-DI), hacim (hacim oranı, MFI, OBV)
  ve risk/ödül birlikte değerlendirilir.
- **Ön tarama**: Fiyatın SMA5 üzerine hacimli geçişi, MACD histogramının pozitif
  olması ve RSI’nın 45-68 bandında kalması aranır. Hacimsiz kırılım şüpheli sayılır.
- **FOMO filtresi**: SMA20’den %8’den fazla uzaklaşan, RSI’sı aşırı alım
  bölgesinde olan veya direncin hemen altında olan hisselerde yeni alım açılmaz.
- **Düşen bıçak filtresi**: Fiyat SMA50 altında, -DI +DI’dan güçlü ve ADX>=25 ise
  alım yapılmaz.
- **Senaryo**: Boğa / nötr / ayı senaryoları ve yaklaşık olasılıkları yazılır;
  işlem yalnızca en olası senaryoya göre yapılır.
- **Stop ve hedef**: Her alımda ATR bazlı stop (yaklaşık 1-1.5 ATR) ve hedef
  belirlenir; risk/ödül 1.5’in altındaysa işlem yapılmaz.
- **Pozisyon disiplini**: Hisse başına en fazla %25 portföy, en fazla 6 hisse;
  risk-off piyasada skor eşiği yükseltilir ve pozisyon küçültülür.

**Teknik** sekmesi, AI’nın gördüğü taramayı gösterir: ilk 12 aday, skor, kurulum,
trend, RSI, hacim, ADX/DI, ATR%, SMA20 farkı, risk/ödül, stop ve hedef. Veriler
günlük Yahoo Finance mumlarından hesaplanır ve 10 dakika önbelleklenir.

> Bu çerçeve teknik teyit ve risk yönetimini güçlendirir; **isabet veya kâr
> garantisi değildir**. Kanalın geçmiş performansı geleceği garanti etmez.
> Yatırım tavsiyesi değildir.

> Tamamen sanal işlemdir; gerçek emir gönderilmez. Fiyatlar Yahoo Finance'ten
> gecikmeli gelebilir. Sonuçlar bilgilendirme amaçlıdır, yatırım tavsiyesi
> değildir.

### Midas ile gerçek emir ve otomasyon sınırı

- Midas’ın herkese açık resmî alım-satım API’si/MCP’si yoktur. Genel Çerçeve
  Sözleşmesi’nin Elektronik İşlem Platformu’na ilişkin 9.1.11 maddesi, Midas’tan
  izin alınmadan üçüncü şahısların platforma müdahalesine izin vermez.
- **Emir Fişi** yalnızca manuel emir için kopyalanabilir metin üretir; hesap
  bilgisi, şifre veya oturum istemez. Emri Midas uygulamasında/Atlas’ta siz
  girip onaylarsınız.
- Tam otomatik gerçek emir için Midas’tan yazılı izin veya API/MatriksIQ veren
  lisanslı bir aracı kurum gerekir. Üçüncü taraf otomasyon kullanmadan önce
  Midas destekten yazılı görüş alın.

## Hızlı başlangıç

İki sunucu da temel API'yi sunar. Hesap/senkron ve gelişmiş formasyon taraması
**Node.js 22.5+** gerektirir. Harici npm/pip bağımlılığı yoktur.

### Seçenek A — Node.js (22.5+ hesaplar için önerilen; 18+ misafir mod)

```bash
node server.js
```

### Seçenek B — Python (3.8+) — Node.js yoksa

```bash
py server.py
```

Ardından tarayıcıda:

```
http://localhost:3010
```

Windows kısayolu: `BIST100 Baslat.bat` (Node sunucusunu açar ve tarayıcıyı
başlatır).

> Varsayılan port **3010**'dur. 3000 portu başka bir uygulama tarafından
> kullanılıyorsa çakışmayı önlemek için bu port seçilmiştir. Farklı bir port
> için `PORT` ortam değişkenini kullanın (örn. PowerShell:
> `$env:PORT=8080; node server.js`).
>
> Hesap ve cihazlar arası senkron için **Node.js 22.5+** gerekir.

## AI API anahtarı (OpenAI uyumlu sağlayıcılar)

Uygulama, **OpenAI uyumlu `/v1/chat/completions` API'si sunan tüm sağlayıcılarla**
çalışır. Anahtar uygulama içindeki **🔑 API** penceresinden girilir; normalde
yalnızca tarayıcıda (`localStorage`) saklanır ve AI isteklerinde `X-AI-Key` /
`X-AI-Base` / `X-AI-Model` başlıklarıyla sunucuya iletilir. Giriş yaptıysanız
**“Hesabıma kaydet”** seçeneğiyle anahtar **AES-256-GCM** şifreli olarak hesaba
kaydedilir ve cihazlar arasında kullanılır. Sunucu anahtarı düz metin saklamaz.

### Desteklenen sağlayıcılar

| Sağlayıcı | Base URL | Anahtar örneği |
| --- | --- | --- |
| NVIDIA NIM | `https://integrate.api.nvidia.com/v1/chat/completions` | `nvapi-...` |
| OpenAI | `https://api.openai.com/v1/chat/completions` | `sk-...` |
| OpenRouter | `https://openrouter.ai/api/v1/chat/completions` | `sk-or-...` |
| Groq | `https://api.groq.com/openai/v1/chat/completions` | `gsk_...` |
| DeepSeek | `https://api.deepseek.com/chat/completions` | `sk-...` |
| EVREN (SSB) | `https://evren-llmapi.ssyz.org.tr/v1/chat/completions` | `evren_llm_...` |
| Özel / Diğer | OpenAI uyumlu adres | — |

Sağlayıcı seçildiğinde Base URL ve önerilen modeller otomatik dolar.
**↻ Modelleri Getir** ile hesabınıza tanımlı modelleri çekebilir, **Özel model
kimliği** ile farklı bir model girebilirsiniz. **Bağlantıyı Test Et** →
**Kaydet & Etkinleştir** adımlarıyla ayarı doğrulayabilirsiniz.

> **EVREN (SSB) notu:** [evren.ssyz.org.tr](https://evren.ssyz.org.tr) üzerinden
> e-Devlet ile `evren_llm_...` anahtarı oluşturulabilir. Kullanım şartları ilk
> istekte otomatik onaylanır; modeller **↻ Modelleri Getir** ile çekilir.
> EVREN, desteklenen sağlayıcılardan yalnızca biridir.

### Sunucu varsayılanı (opsiyonel)

`.env` dosyası oluşturup sunucu geneli varsayılan anahtar tanımlayabilirsiniz.
Tarayıcıda kayıtlı anahtar yoksa bu varsayılan kullanılır:

```
AI_API_KEY=...
AI_API_BASE=https://integrate.api.nvidia.com/v1/chat/completions
AI_MODEL=nvidia/nemotron-3.5-super-vl-120b-a12b

# Hesapta AI anahtari sifrelemesi icin (opsiyonel; yoksa data/.secret uretilir)
APP_SECRET=uzun-rastgele-bir-anahtar
```

> EVREN örneği: `AI_API_BASE=https://evren-llmapi.ssyz.org.tr/v1/chat/completions`,
> `AI_MODEL=auto`. Aynı yöntem OpenAI uyumlu diğer sağlayıcılarda da geçerlidir.
> `.env` dosyası `.gitignore` ile hariç tutulur; gerçek anahtar commit edilmez.
> Çok kullanıcılı kullanımda `.env` yerine her kullanıcının kendi anahtarını
> arayüzden girmesi önerilir.

## API rotaları

| Endpoint | Açıklama | Önbellek |
| --- | --- | --- |
| `GET /api/overview` | Tüm BIST100 özet verisi | 60 sn |
| `GET /api/formations?dir=bullish\|bearish\|all` | Gelişmiş formasyon taraması | 15 dk |
| `GET /api/ai-formations?dir=...` | Formasyon + AI doğrulama/karşılaştırma | 30 dk (anahtar bazlı) |
| `GET /api/gold` | Gram/Çeyrek/Tam (TL) + Ons (USD) — Truncgil Finans | 60 sn |
| `GET /api/chart?symbol=X&range=1y` | Mum grafiği | 5 dk |
| `GET /api/news?symbol=X` | Google Haberler | 10 dk |
| `POST /api/auth/register` | Hesap oluştur (e-posta/şifre) | — |
| `POST /api/auth/login` | Giriş / oturum çerezi | — |
| `POST /api/auth/logout` | Çıkış | - |
| `POST /api/auth/change-password` | Oturum açıkken şifre değiştir; diğer oturumları kapat | - |
| `GET /api/auth/me` | Oturum bilgisi | - |
| `PUT/DELETE /api/auth/ai-key` | Hesapta şifreli AI anahtarı | — |
| `GET/POST /api/assets` | Kullanıcı varlıkları | — |
| `POST /api/assets/import` | Yerel varlıkları hesaba aktar | — |
| `DELETE /api/assets/:id` | Varlık sil | — |
| `GET/POST /api/favorites` | Kullanıcı favorileri | — |
| `GET/POST/DELETE /api/notifications` | Takip bildirimleri (kullanıcı bazlı) | — |
| `POST /api/notifications/read` | Bildirimleri okundu işaretle | — |
| `GET/PUT /api/notification-settings` | Takip/AI kontrol ayarları | — |
| `GET /api/sim` | Sanal portföy durumu, işlemler, kararlar, haftalık rapor | — |
| `GET /api/sim/technicals` | BIST100 teknik tarama: adaylar, skor, stop/hedef, rejim | — |
| `POST /api/sim/start` | Ayarlanabilir bütçeyle sanal simülasyonu başlat | — |
| `POST /api/sim/settings` | Karar sıklığını değiştir (15/30/60/120/240 dk) | — |
| `POST /api/sim/reset` | Yeni bütçeyle simülasyonu sıfırla | — |
| `POST /api/sim/ticket` | Emir fişi durumunu kaydet (aynen/farklı/yapılmadı) | — |
| `POST /api/sim/toggle` | Simülasyonu duraklat / devam ettir | — |
| `POST /api/sim/run` | Manuel AI al/sat kararı | — |
| `GET /api/ai-analysis` | Haber + formasyon destekli piyasa analizi | 10 dk (anahtar bazlı) |
| `GET /api/ai-analysis-stock?symbol=X&horizon=all` | Tek hisse, yakın/uzak vade | 10 dk (anahtar bazlı) |
| `POST /api/ai-portfolio-watch` | Portföy zirve/düşüş riski (JSON) | 4 dk (anahtar + portföy bazlı) |
| `GET /api/ai-models` | Hesaba tanımlı modeller | — |
| `GET /api/ai-config` | Sunucu varsayılan ayar durumu | — |
| `POST /api/ai-test` | Bağlantı testi | — |

AI rotaları anahtarı istek başlıklarından okur; `?fresh=1` önbelleği atlar.

## Proje yapısı

```
server.js            HTTP sunucusu + API proxy + önbellek (Node, birincil)
server.py            Temel API'nin Python stdlib sürümü (yedek; hesap/senkron yok)
lib/env.js           Bağımlılıksız .env yükleyici
lib/db.js            Hesap veritabanı (node:sqlite; kullanıcı/oturum/varlık/favori/
                     bildirim/ayar + sanal portföy tabloları)
lib/auth.js          Şifre hash, oturum çerezi, AES-256-GCM AI anahtarı
lib/sim.js           AI sanal portföy motoru + saatlik zamanlayıcı + haftalık rapor
lib/ai.js            AI istemcisi (OpenAI uyumlu tüm sağlayıcılar; terms akışı)
lib/yahoo.js         Yahoo Finance istemcisi
lib/gold.js          Altın kaynağı (Truncgil Finans + Yahoo yedek)
lib/news.js          Google Haberler RSS istemcisi
lib/patterns.js      Gelişmiş formasyon tespit motoru + göstergeler
data/bist100.js      BIST100 sembol listesi (tek kaynak)
public/index.html    Arayüz iskeleti
public/styles.css    Temel karanlık tema
public/glass.css     Glassmorphism tema katmanı
public/app.js        İstemci mantığı + canvas mum grafiği + AI/portföy + takip + simülasyon
public/manifest.webmanifest  PWA manifesti
public/sw.js         Service worker (uygulama kabuğu önbelleği)
public/icons/        PWA ikonları (192/512 PNG)
docs/                Ekran görüntüleri (README)
Veritabani Aktar.bat Veritabanı taşıma aracı (Windows başlatıcı)
veritabani-aktar.ps1 Veritabanı taşıma betiği (yedek + doğrulama + sunucu)
```

## Veri kaynakları

- **Fiyat / grafik**: Yahoo Finance (BIST sembolleri `.IS` uzantılı).
- **Altın**: Truncgil Finans `today.json` (doğrudan gram/çeyrek/tam TL, ons USD);
  erişilemezse yedek olarak Yahoo Finance `GC=F` + `TRY=X` hesaplaması.
- **Haberler**: Google Haberler RSS (Türkçe, son 7 gün).
- **AI**: OpenAI uyumlu her sağlayıcı (NVIDIA NIM, OpenAI, OpenRouter, Groq,
  DeepSeek, EVREN/SSB ve özel adresler).

## Notlar

- Fiyatlar 15 dakika gecikmeli olabilir; Yahoo Finance verileri bilgi amaçlıdır.
- Bu uygulama **yatırım tavsiyesi değildir**. AI yorumları analiz amaçlıdır.
- Python yedek sunucusu temel özellikleri ve AI analizini sunar; gelişmiş
  formasyon taraması Node.js sunucusunda (`lib/patterns.js`) çalışır.
- BIST100 bileşimi değişebilir; `data/bist100.js` dosyasından güncellenir.
- Hesap veritabanı `data/bist100.db`, AI anahtarı şifreleme sırrı
  `data/.secret` (veya `APP_SECRET`). İkisini de yedekleyin; git'e eklemeyin.
- Python yedeğinde hesap/senkron yoktur; Node.js 22.5+ ile tam özellikler.
- Takip bildirimleri hedefe yaklaşma/ulaşma, sert düşüş ve AI risk sinyaline
  dayanır; geçmiş veriye dayalı tahmindir, kesin satış garantisi vermez.
- AI portföy kontrolü varsayılan 15 dakikada birdir ve API kotası harcar;
  ayarlardan sıklık değiştirilebilir veya kapatılabilir. **Otomatik kontrol
  yalnızca iş günleri 10:00–18:00 arasında ve taze kotasyon varken çalışır**;
  gece/tatilde token harcamaz. Manuel kontrol her zaman yapılabilir.
- **AI Portföy simülasyonu** varsayılan 5.000 TL ile başlar; bütçe 1.000–1.000.000
  TL arasında seçilebilir ve “Yeni Simülasyon” ile değiştirilebilir. Kâr/zarar
  birleşir; Cuma 18:30'da haftalık rapor kapanır, pozisyonlar devam eder.
- Simülasyon borsa açıkken 10:05–17:55 arasında **seçilen sıklıkta** karar verir
  (15/30/60/120/240 dk; varsayılan 60). Sıklaştıkça AI kotası artar. Sunucu
  otomatik çalışması için `node server.js` açık ve AI anahtarı **hesaba kayıtlı**
  olmalıdır; tarayıcı anahtarı yalnızca manuel karar için yeterlidir.
- Midas emir fişi işaretleri `sim_ticket_marks` tablosunda kullanıcı hesabına
  bağlı saklanır; simülasyon sıfırlanınca silinir. İşaretler yalnızca takip
  amaçlıdır, sanal portföyü veya gerçek Midas hesabını değiştirmez.
- Simülasyon long-only ve komisyonsuzdur; gerçek emir göndermez. Sanal işlem ve
  haftalık sonuçlar yatırım tavsiyesi değildir.
- AI API çağrıları için internet erişimi zorunludur.
- Uygulamayı başka kullanıcılara açarken **HTTPS** kullanın; API anahtarı AI
  isteklerinde başlık olarak taşınır ve sunucuda kalıcı saklanmaz.
