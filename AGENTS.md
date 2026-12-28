# BIST100 Analist V2.11 — agent instructions

## Repo at a glance
BIST100 canli takip: hisse listesi, mum grafikleri, haberler, gelismis teknik
formasyon taramasi, Hisse Seven tarzi coklu teyitli teknik tarama, haber
destekli AI analizi ve ayarlanabilir butceli sanal AI portfoy simulasyonu
(paper trading).
Iki ayni islevdeki sunucu vardir: Node.js (`server.js`, primary) ve Python
stdlib (`server.py`, fallback). Hic npm bagimliligi yoktur.

## Git
- Remote: `https://github.com/BeFun54/BIST100-Analyst.git`
- Branch: `main`
- Zaten izlenmeyenler (`.gitignore`): `__pycache__/`, `*.pyc`, `.env`, `.env.local`, `node_modules/`, `*.log`, `data/*.db`, `data/*.db-*`, `data/.secret`, `data/yedek-*/`

## Commands
- Baslat (Node): `node server.js`  (port: `PORT` env degiskeni, default `3010`)
- Baslat (Python, Node yoksa): `py server.py`  (ayni port)
- Windows baslatici: `BIST100 Baslat.bat`  (Node sunucusunu acar ve tarayiciyi baslatir;
  port 3010 zaten dinleniyorsa ikinci sunucu acmaz, sadece tarayiciyi acar)
- Windows zamanlama: `Sunucu Plani.bat` / `sunucu-zamanla.ps1` (Gorev Zamanlayici),
  `sunucu-plan.json` (plan), `sunucu-baslat.ps1`, `sunucu-durdur.ps1`,
  `gece-uyku.ps1`; gorev adlari `BIST100-Sunucu-Baslat`,
  `BIST100-Sunucu-Durdur`, `BIST100-Gece-Uyku`; loglar `logs/` (gitignore `*.log`)
- Test / lint / typecheck / formatter: **yok**
- Hizli sozdizimi kontrolu: `node --check server.js`, `py -m py_compile server.py`

## Environment (opsiyonel)
- Anahtar oncelikli olarak **uygulama icinden** (`🔑 API Ayarlari`) girilir ve
  tarayicida (`localStorage: bist100_ai_config`) saklanir. AI isteklerinde
  `X-AI-Key`, `X-AI-Base`, `X-AI-Model`, `X-AI-Provider` basliklariyla sunucuya
  gonderilir; sunucu anahtari kalici saklamaz.
- Sunucu geneli varsayilan icin `.env` (otomatik yuklenir):
  - `AI_API_KEY` — EVREN (`evren_llm_...`) veya NVIDIA (`nvapi-...`) anahtari
  - `AI_API_BASE` — default: `https://integrate.api.nvidia.com/v1/chat/completions`
  - `AI_MODEL` — default: `nvidia/nemotron-3.5-super-vl-120b-a12b`
- **EVREN**: `https://evren-llmapi.ssyz.org.tr/v1/chat/completions`, model `auto`
  (veya `glm-5.3`, `deepseek-v4.1-flash`, `mimo-v2.6-pro`, `qwen3.8-flash-next`,
  `gemma-4-31b`, `qwen3-vl-30b`).
- EVREN'in zorunlu kullanim sartlari akisi `lib/ai.js` icinde otomatik yonetilir:
  `/v1/terms/status` -> `/v1/terms/accept`; 403 `terms_not_accepted` alinirsa
  bir kez onaylanip istek tekrarlanir.
- Reasoning modellerinde (`deepseek-v4.1-flash`, `glm-5.3`, nemotron vb.)
  `max_tokens` dusuk verilirse `message.content` bos kalir; analizlerde 8000,
  testte 2048 kullanilir. `extractText` reasoning fallback'i icerir.
- `.env` (gercek anahtar) asla commit edilmez. Internet erisimi zorunludur.
- Hesaplar/senkron icin **Node.js 22.5+** gerekir (yerlesik `node:sqlite`).
  Node 18'de uygulama misafir modunda calisir. Veritabani: `data/bist100.db`.
- Hesapta saklanan AI anahtari AES-256-GCM ile sifrelenir. Sirlar:
  `APP_SECRET` env degiskeni veya otomatik `data/.secret` (gitignore).
  `.secret` kaybolursa kayitli AI anahtarlari cozulemez.

## Kod yapisi
- `server.js` — Node HTTP sunucu, tek giris noktasi. API rotalari `/api/` altinda.
- `server.py` — Python karsiligi (temel API, stdlib only). Gelismis formasyon
  motoru, hesap/senkron ve PWA destegi yoktur; temel/AI ozellikleri sunar.
- `lib/ai.js` — AI istemcisi: saglayici algilama, EVREN terms akisi, per-request
  anahtar, model listesi, formasyon dogrulama, haber destekli promptlar, sanal
  portfoy al/sat karari.
- `lib/db.js` — SQLite hesap katmani (node:sqlite): kullanici, oturum, varlik,
  favori, bildirim, kullanici ayari, sifreli AI anahtari, sifre guncelleme, sanal
  portfoy hesap/pozisyon/islem/karar/hafta ve emir fisi isaret tablolari.
- `lib/auth.js` — sifre hash (scrypt), oturum cerezi, CSRF/hiz siniri yardimlari,
  AES-256-GCM sifreleme.
- `lib/sim.js` — AI sanal portfoy motoru: ayarlanabilir baslangic butcesi,
  long-only emir dogrulama, nakit/pozisyon yonetimi, saatlik zamanlayici,
  haftalik kapanis, teknik tarama girdisi ve FOMO/downtrend/agirlik guardrail'leri.
- `lib/teknik.js` — Hisse Seven tarzi teknik tarama: SMA5/20/50/200, RSI, MACD,
  ADX/+DI/-DI, hacim orani, ATR, Bollinger, Aroon, MFI, OBV, lineer regresyon,
  destek/direnc, stop/hedef, 0-100 skor ve XU100 rejimi. 10 dk onbellek.
- `lib/patterns.js` — v2 formasyon motoru: trend/geometri/ kirilim tazeligi
  kontrolleri, bayrak/kama duzeltmeleri, RSI/SMA/ATR gostergeleri.
- `lib/yahoo.js` — Yahoo Finance proxy. `lib/gold.js` — Altin kaynagi:
  Truncgil Finans `today.json` (dogrudan gram/ceyrek/tam TL, ons USD) +
  Yahoo `GC=F`/`TRY=X` yedek hesaplamasi.
  `lib/news.js` — Google Haberler RSS.
- `data/bist100.js` — **Tek kaynak**: BIST100 sembol listesi.
- `public/index.html` — Arayuz; `styles.css` temel tema, `glass.css`
  Glassmorphism katmani (yerlesimi degistirmez).
- `public/app.js` — Istemci: liste/grafik/haber/portfoy, tarayici bazli API
  anahtari, AI pencereleri, grafikten varlik ekleme, hesap/senkron, takip
  bildirimleri, AI portfoy kontrolu, sanal islem penceresi ve Midas manuel
  emir fisi.
- `public/manifest.webmanifest`, `public/sw.js`, `public/icons/` — PWA.
  Service worker cache adi (`bist100-analist-v2-13`) degisince artirilmalidir.
- `Veritabani Aktar.bat`, `veritabani-aktar.ps1` — hesap veritabanini
  (`bist100.db` + `-wal`/`-shm` + `.secret`) baska bilgisayara tasima araci;
  mevcut veriyi `data/yedek-<tarih>` altina yedekler.

## API rotalari (sunucu calisirken)
- `GET /api/overview` — Tum BIST100 ozet (60 sn)
- `GET /api/formations?dir=bullish|bearish|all` — Formasyon taramasi (15 dk)
- `GET /api/gold` — Altin: Truncgil Finans dogrudan fiyatlar (60 sn)
- `GET /api/ai-formations?dir=...&fresh=1` — AI dogrulama/karsilastirma
  (30 dk, anahtar imzasina gore onbellek)
- `GET /api/chart?symbol=X&range=1y` — Mum grafigi (5 dk)
- `GET /api/news?symbol=X` — Google Haberler (10 dk)
- `POST /api/auth/register` — Hesap olustur (e-posta/sifre, scrypt)
- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `POST /api/auth/change-password` — Girisli kullanici sifresini degistirir;
  mevcut sifreyi dogrular, tum oturumlari silip bu cihazda yeni oturum acar.
- `PUT/DELETE /api/auth/ai-key` — Hesapta AES-256-GCM sifreli AI anahtari
- `GET/POST /api/assets`, `POST /api/assets/import`, `DELETE /api/assets/:id`
- `GET/POST /api/favorites`
- `GET/POST/DELETE /api/notifications`, `POST /api/notifications/read` —
  Kullanici bazli takip bildirimleri
- `GET/PUT /api/notification-settings` — Takip/AI kontrol ayarlari
- `GET /api/sim` — Sanal portfoy durumu (pozisyon/islem/karar/hafta) +
  `ticketMarks` + `approvedPortfolio`
- `GET /api/sim/technicals` — BIST100 teknik tarama (adaylar, skor, stop/hedef,
  XU100 rejimi; 10 dk onbellek)
- `POST /api/sim/start` — Ayarlanabilir butceyle (1.000–1.000.000 TL) sanal
  portfoyu baslat
- `POST /api/sim/settings` — Karar sikligini degistir (15/30/60/120/240 dk)
- `POST /api/sim/reset` — Sanal gecmisi silip yeni butce/siklikla baslat
- `POST /api/sim/ticket` — Emir fisi durumu (aynen/farkli/yapilmadi/bekliyor)
- `POST /api/sim/toggle` — Sanal portfoyu duraklat/devam ettir
- `POST /api/sim/run` — Manuel AI al/sat karari (rate limit 30 sn)
- `GET /api/ai-analysis` — Piyasa analizi (10 dk, anahtar bazli)
- `GET /api/ai-analysis-stock?symbol=X&horizon=all|short|long` — Hisse analizi
- `POST /api/ai-portfolio-watch` — Portfoy zirve/dusus riski, JSON sinyaller
  (4 dk; anahtar + portfoy imzasina gore onbellek)
- `GET /api/ai-models` — Hesaba tanimli modeller (`/v1/models`)
- `GET /api/ai-config` — Sunucu varsayilan ayar durumu (anahtar gizli)
- `POST /api/ai-test` — Baglanti testi (anahtar basliklardan veya govdeden)

## Notalar / gotcha'lar
- Formasyon taramasi icin gunluk kapanis serisi en az 60 nokta ister; Golden/Death
  Cross 210 nokta ister.
- AI anahtari yoksa `/api/ai-*` rotalari `400 {code:"ai_key_missing"}` doner;
  arayuz kural tabanli formasyon sonuclarini koruyup anahtar penceresini acar.
- AI yanitlari anahtar + base + model imzasina gore onbelleklenir; farkli
  kullanicilarin sonuclari karismaz. `fresh=1` onbellegi atlar.
- Portfoy izleme onbellegi ayrica varlik (sembol/adet/alis/hedef) imzasini
  icerir; boylece bir kullanicinin portfoyu digerine sizmaz.
- Takip bildirimleri: hedefe yaklasma (varsayilan %90), hedefe ulasma, gunluk
  sert dusus (varsayilan -%5) ve AI risk sinyali. `dedupe_key` ile ayni uyari
  tekrar eklenmez; hesapta bildirimler/ayarlar cihazlar arasi senkron.
- AI portfoy kontrolu istemci zamanlayicisiyla calisir (varsayilan 15 dk,
  ayarlanabilir 5-60 dk) ve yalnizca uygulama acikken calisir. Otomatik kontrol
  **is gunleri 10:00-18:00** ve taze kotasyon (`marketTime` bugun) varsa calisir;
  gece/tatilde AI cagrisi yapmaz. Manuel kontrol her zaman calisir.
- Sanal portfoy (`lib/sim.js`) sunucu zamanlayicisiyla 10:05–17:55 arasi,
  hesabin `interval_min` degerine gore karar verir (15/30/60/120/240 dk;
  varsayilan 60). Gunun ilk karari 10:05; sonraki kararlar son karar + interval.
  Gun ici baslatilirsa ilk tick'te, seans disinda ise sonraki is gunu 10:05'te
  calisir. Uygulama kapaliyken de sunucu aciksa devam eder.
- Sanal butce baslangicta veya `POST /api/sim/reset` ile 1.000–1.000.000 TL
  arasinda secilebilir; reset sim pozisyon/islem/karar/hafta verisini siler.
  Otomatik kararlar icin AI anahtari **hesaba kayitli** olmalidir; tarayici
  anahtari yalnizca manuel `/api/sim/run` icin yeterlidir.
- Simulasyon karari icin XU100 kotasyon tarihi bugun ve 45 dk'dan taze olmali;
  aksi halde (tatil/veri sorunu) AI cagrisi yapilmaz, sonraki tick beklenir.
- Iki bilgisayarda ayri `localhost:3010` = ayri `data/bist100.db`. Ayni hesap
  icin tek sunucu; diger cihazlar `http://<sunucu-ip>:3010` kullanmali.
- Midas Emir Fisi sekmesi yalnizca **kopyalanabilir manuel emir metni** ve
  Atlas linki uretir; Midas API'si, sifresi veya otomatik emri kullanmaz. Midas
  Genel Cerceve 9.1.11 ucuncu taraf mudahalesi icin Midas izni ister; tam
  otomatik gercek emir icin yazili izin veya API/MatriksIQ veren kurum gerekir.
- Emir fisi durumlari `sim_ticket_marks` tablosunda `(user_id, decision_id,
  action_index)` anahtariyla saklanir; `status` done/skipped/different/pending.
  Farkli fiyat icin `actual_price` ve `actual_qty` zorunlu. Isaretler takip
  amaclidir; sanal portfoyu degistirmez. `deleteSimData` bu tabloyu da temizler.
- Fisi kararlari arasinda gezinme istemci tarafinda `state.ticketDecisionId` ile
  yapilir; secili karar yoksa en yeni gecerli karar secilir.
- AI Portfoy > Portfoy sekmesi iki gorunumludur: **Onayladiklarim** (varsayilan)
  ve **AI Sanal**. Onayladiklarim `sim_ticket_marks` icindeki `done`/`different`
  isaretlerinden `lib/sim.js: buildApprovedPortfolio` ile uretilir; aynen
  isaretlerde fis fiyat/adedi, farkli isaretlerde `actual_price`/`actual_qty`
  kullanilir. Midas hesabinin tamami degildir; sanal portfoyu degistirmez.
  `state.simPortfolioView` istemcide secili gorunumu tutar.
- Teknik tarama `lib/teknik.js` icinde; `buildDecisionInput` her kararda
  `teknik.getTechnicals({holdings})` cagirir ve AI promptuna ilk 12 aday +
  pozisyonlarin teknik durumunu ekler. `applyDecision` guardrail'leri:
  - `overextended && !breakout` -> alim reddi (SMA20 +%8 / RSI cok yuksek)
  - `downtrend && ADX>=25 && -DI>+DI` -> alim reddi
  - yeni pozisyon basina en fazla %25 portfoy, en fazla 6 hisse; asan emir
    kismi uygulanir veya reddedilir.
  AI JSON'unda `stop`/`target` alanlari opsiyonel; yoksa `teknik` snapshot'indan
  doldurulur. Kararlar/Emir Fisi ve kopya metni bu seviyeleri gosterir.
  `GET /api/sim/technicals` Teknik sekmesini besler; `state.simTechnicals`
  istemcide 10 dk onbellek gibi tutulur, "Yenile" ile tazelenir.
- V2.11 yari otomatik emir fisi: `lib/sim.js` icindeki `evaluateSemiAuto` her
  aksiyon icin objektif `semi` nesnesi uretir (`eligible`, `grade`
  hazir/izle/riskli/kapsam_disi, `score`, `checks`, `blockers`, `upProb`,
  `downProb`, `newsRisk`, `newsHits`, `techScore`, `rr`). Yalnizca `executed`
  alimlar ve tum kriterleri gecenler `eligible=true` olur; satislar ve
  reddedilen islemler manueldir. Kriterler: XU100 risk-on, endeks gunu
  > -%1.2, genislik up>=down, fiyat SMA20/SMA50/SMA200 ustu ve SMA20>SMA50,
  teknik skor >= 70, RSI 50–69, MACD hist > 0, ADX >= 20 ve +DI>-DI, hacim
  teyidi (>=1.15x veya volumeConfirmed), SMA20 farki <= %6 (kirilimda %8),
  pos20 < 88 (kirilim haric), 5 gunluk prim <= %9 (kirilim haric), R/R >= 1.5,
  stop < fiyat < hedef ve hedef >= +%3, AI guveni >= 70, upProb >= 60,
  downProb <= 35, newsRisk != high ve sembolde olumsuz haber yok.
  `applyDecision` ayrica risk-off'ta alimi (skor>=80 hacimli kirilim haric),
  olumsuz/yuksek haber riskini, 20 gun zirvede RSI>=68'i ve upProb<55 veya
  downProb>40 alimini reddeder. AI JSON'unda alimlar `upProb`, `downProb`,
  `newsRisk`, `newsNote` alanlarini doldurur; prompt haber basliklarini
  yorumlamayi ve tepe avciligindan kacinmayi ister. `buildDecisionInput`
  haberleri acik pozisyon + en hareketli 4 + teknik ilk 6 aday icin toplar
  (14 sembol x 3 baslik). Eski kararlarda `semi` alani yoktur; UI bunlari
  manuel kabul eder.
- Yari otomatik istemci akisi (`public/app.js`): yeni karar alarmi
  (`maybeNotifyNewSimDecision`; son gorulen karar localStorage'da
  `bist100_sim_ticket_notice:<userId>` altinda), uygulama ici toast, masaustu
  Notification (izin istenince), WebAudio bip ve sekme basligi uyarisi;
  “Midas'ı aç + kopyala” Atlas'i yeni sekmede acar ve fis metnini panoya
  kopyalar; Sembol/Adet/Limit fiyat/Yön/Guncel fiyat alan kopyalama
  dugmeleri; “Siradaki N/M” kuyrugu ve isaretlemede otomatik ilerleme;
  %2+ fiyat sapmasi görsel/sesli uyari; 15 dk'lik bekleyen fis hatirlaticisi
  (`bist100_ticket_reminder`, `bist100_ticket_reminder_at`). Tum kopyalama
  uygulama icindedir; Midas'a yapistirma ve onay kullanicidadir. Midas
  sayfasina otomatik giris/tiklama/yapistirma/DOM mudahalesi/otomatik emir
  yoktur; Midas API/otomasyonu ancak yazili izin veya MatriksIQ ile mumkundur.
- Sanal portfoy varsayilan 5.000 TL ile baslar (1.000–1.000.000 TL ayarlanabilir),
  haftalik sifirlanmaz; Cuma 18:30'da haftalik rapor kapanir, pozisyonlar tasinir.
  Long-only, komisyonsuz, tam sayi lot; gecersiz/nakit ustu emirler reddedilir
  veya kismi uygulanir.
- Sifreler `scrypt` ile hashlenir (`lib/auth.js`); duz metin saklanmaz ve
  goruntulenemez. "Sifremi unuttum" akisi bilerek yoktur; tek kullanicili yerel
  kurulumda sifre kaybi `data/bist100.db` uzerinden sifirlanir.
- Sifre degistirme (`POST /api/auth/change-password`) giris ister, mevcut sifreyi
  dogrular, yeni sifre en az 8 karakter ve eskisinden farkli olmalidir; basarida
  `db.deleteUserSessions` + `auth.createUserSession` ile diger cihaz oturumlari
  kapatilir. `lib/db.js: updateUserPassword` kullanilir. UI: Hesap penceresinde
  "Sifre Degistir" formu (`accountPassToggle`, `accountPassForm`).
- Windows sunucu plani (`sunucu-plan.json`): varsayilan hafta ici 09:50 baslat
  (WakeToRun + RTCWAKE AC/DC=1), 18:40 durdur (Cuma 18:30 haftalik kapanis
  kacmasin diye), her gun 23:00-08:00 arasi 30 dk kullanici girisi yoksa
  `SetSuspendState` ile uyku. Sunucu aktif saatlerinde veya gunduz uyku yok.
  Gece watcher `GetLastInputInfo` kullanir; `-DryRun` uykuya gecmeden loglar.
  Gorevler kullanici bazli `InteractiveToken`/`Limited`; yonetici gerekmez.
  Bilgisayar tamamen kapaliysa veya oturum kapaliysa uyandirmaz; Modern Standby
  (S0) sistemde pilde uyandirma donanima bagli. `BIST100 Baslat.bat` port 3010
  dinleniyorsa ikinci node baslatmaz.
- Ayni kullanici icin es zamanli iki AI karari engellenir (`runningUsers`);
  zamanlayici 30 sn'de bir kontrol eder, `last_run_key` ile saat basina tek karar.
- Grafikten varlik ekleme formu `buildChartAddForm` ile ana listede ve buyutme
  modalinda aynidir; alis fiyati guncel fiyatla on dolar.
- Tema `public/glass.css` icinde; yeni bilesen eklerken once buradaki cam
  degiskenlerini kullanin.
- Altin `/api/gold` 60 sn onbellekli; birincil kaynak Truncgil Finans
  `today.json`, yedek Yahoo `GC=F`/`TRY=X`. Ons degeri USD/ons'tur, TL'ye
  cevrilmez; panelde "$" ile gosterilir.
