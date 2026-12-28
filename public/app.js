'use strict';

/* ==================================================================
 *  BIST100 Analist V2 - istemci mantigi
 *  - Anlik fiyat listesi (alfabetik)
 *  - Genisleyen satirlarda klasik mum grafigi (5y/1y/6mo/1mo/bugun)
 *  - Bugunun trendleri (haftalik en hareketliler)
 *  - Sag panelde son 7 gunun haberleri
 *  - Favoriler (localStorage)
 * ================================================================== */

const RANGES = [
  { key: '5y', label: '5 Yil' },
  { key: '1y', label: '1 Yil' },
  { key: '6mo', label: '6 Ay' },
  { key: '1mo', label: '1 Ay' },
  { key: '1d', label: 'Bugun' }
];

const FAV_KEY = 'bist100_favorites';
const ASSET_KEY = 'bist100_assets';
const ALERT_KEY = 'bist100_notifications';
const ALERT_SETTINGS_KEY = 'bist100_alert_settings';
const AI_WATCH_KEY = 'bist100_ai_watch';
const SIM_TICKET_NOTIFY_KEY = 'bist100_sim_ticket_notice';
const TICKET_REMINDER_KEY = 'bist100_ticket_reminder';
const TICKET_REMINDER_AT_KEY = 'bist100_ticket_reminder_at';

const ALERT_DEFAULTS = {
  enabled: true,
  aiEnabled: true,
  intervalMin: 15,
  nearPct: 90,
  sharpDropPct: 5,
  aiRiskLevel: 'high'
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const val = JSON.parse(raw);
    return val == null ? fallback : val;
  } catch (_) {
    return fallback;
  }
}

const state = {
  items: [],
  bySymbol: {},
  favorites: new Set(JSON.parse(localStorage.getItem(FAV_KEY) || '[]')),
  assets: JSON.parse(localStorage.getItem(ASSET_KEY) || '[]'),
  patternResults: [], // son formasyon taramasi sonuclari (varlik beklentisi icin)
  patternDir: 'bullish', // 'bullish' | 'bearish' | 'all'
  aiConfig: { configured: false, provider: '', apiBase: '', model: '', source: 'browser' },
  user: null,
  authAvailable: true,
  accountMode: 'login',
  notifications: readJson(ALERT_KEY, []),
  alertSettings: { ...ALERT_DEFAULTS, ...(readJson(ALERT_SETTINGS_KEY, {}) || {}) },
  aiWatch: {},
  aiWatchAt: null,
  aiWatchError: null,
  aiWatchBusy: false,
  aiWatchRetryAt: 0,
  aiWatchTimer: null,
  sim: null,
  ticketDecisionId: null,
  ticketReminderEnabled: localStorage.getItem(TICKET_REMINDER_KEY) !== '0',
  ticketReminderAt: Number(localStorage.getItem(TICKET_REMINDER_AT_KEY) || 0),
  ticketStaleBeeped: new Set(),
  baseTitle: null,
  ticketTitleTimer: null,
  simPortfolioView: 'approved',
  simTechnicals: null,
  simTechLoading: false,
  openSymbol: null,
  range: '1y',
  favOnly: false,
  search: '',
  chartCache: new Map(),
  updatedAt: null,
  aiMarketSummary: null,
  aiStockSummaries: {}
};

/* ------------------------- bicimlendirme ------------------------- */

const nf2 = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});
const nf0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });

function fmtPrice(v) {
  if (v == null || !isFinite(v)) return '—';
  return nf2.format(v);
}
function fmtPct(v) {
  if (v == null || !isFinite(v)) return '—';
  const s = (v > 0 ? '+' : '') + nf2.format(v) + '%';
  return s;
}
function fmtSigned(v) {
  if (v == null || !isFinite(v)) return '—';
  return (v > 0 ? '+' : '') + nf2.format(v);
}
function fmtVolume(v) {
  if (v == null) return '—';
  if (v >= 1e9) return (v / 1e9).toFixed(2) + ' mr';
  if (v >= 1e6) return (v / 1e6).toFixed(2) + ' mn';
  if (v >= 1e3) return (v / 1e3).toFixed(1) + ' bn';
  return String(v);
}
function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return d.toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}
function fmtRelative(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const diff = Date.now() - d.getTime();
  const h = Math.floor(diff / 3600000);
  if (h < 1) return 'az once';
  if (h < 24) return h + ' saat once';
  const day = Math.floor(h / 24);
  return day + ' gun once';
}

function cls(v) {
  if (v == null || !isFinite(v) || v === 0) return 'flat';
  return v > 0 ? 'up' : 'down';
}

/* ------------------------- favoriler ------------------------- */

function saveFavs() {
  localStorage.setItem(FAV_KEY, JSON.stringify([...state.favorites]));
  updateFavCount();
}
function isFav(sym) {
  return state.favorites.has(sym);
}
async function toggleFav(sym) {
  const next = !state.favorites.has(sym);
  if (state.user) {
    try {
      const res = await fetch('/api/favorites', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ symbol: sym, favorite: next })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Favori güncellenemedi');
      state.favorites = new Set(data.favorites || []);
      saveFavs();
    } catch (e) {
      console.error(e);
      return;
    }
  } else {
    if (next) state.favorites.add(sym);
    else state.favorites.delete(sym);
    saveFavs();
  }
  const star = document.querySelector(
    '.stock-row[data-symbol="' + sym + '"] .fav-star'
  );
  if (star) star.classList.toggle('on', isFav(sym));
  updateFavCount();
  if (state.favOnly) applyFilter();
}
function updateFavCount() {
  const el = document.getElementById('favCount');
  if (el) el.textContent = String(state.favorites.size);
}

/* ==================================================================
 *  Varliklarim (portfoy) - localStorage
 *  Her varlik: { id, symbol, qty, buyPrice, buyDate, patternName,
 *               upsidePct, eta }  (son iki alan formasyon eklemesinde dolar)
 * ================================================================== */

function saveAssetsLocal() {
  localStorage.setItem(ASSET_KEY, JSON.stringify(state.assets));
}

function refreshAssetsUI() {
  updateAssetCount();
  renderAssets();
}

function updateAssetCount() {
  const elBtn = document.getElementById('assetCount');
  if (elBtn) elBtn.textContent = String(state.assets.length);
}

/** Varligin bagli oldugu guncel YUKSELIS formasyon sinyali (varsa). */
function currentPatternFor(symbol) {
  for (const r of state.patternResults) {
    if (r.symbol === symbol && r.direction !== 'bearish' && r.upsidePct != null) return r;
  }
  return null;
}

/** Varligin formasyon beklentisi: once varliga kaydedilen, yoksa guncel tarama. */
function assetExpectation(a) {
  if (a.upsidePct != null) {
    return { upsidePct: a.upsidePct, patternName: a.patternName || 'Formasyon', eta: a.eta || '' };
  }
  const r = currentPatternFor(a.symbol);
  if (r) return { upsidePct: r.upsidePct, patternName: r.patternName, eta: r.eta || '' };
  return null;
}

/** Tahmini satis (hedef) fiyati: alis + formasyon beklentisi %'si. */
function assetTarget(a) {
  const exp = assetExpectation(a);
  if (!exp || !exp.upsidePct || !a.buyPrice) return null;
  return a.buyPrice * (1 + exp.upsidePct / 100);
}

async function addAsset(opts) {
  const payload = {
    symbol: opts.symbol,
    qty: Number(opts.qty),
    buyPrice: Number(opts.buyPrice),
    buyDate: opts.buyDate || new Date().toISOString().slice(0, 10),
    patternName: opts.pattern ? opts.pattern.patternName : null,
    upsidePct: opts.pattern ? opts.pattern.upsidePct : null,
    eta: opts.pattern ? opts.pattern.eta || null : null
  };
  if (state.user) {
    const res = await fetch('/api/assets', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Varlık kaydedilemedi');
    state.assets.push(data.asset);
  } else {
    state.assets.push(
      Object.assign(
        {
          id: Date.now() + '-' + Math.random().toString(36).slice(2, 7)
        },
        payload
      )
    );
    saveAssetsLocal();
  }
  refreshAssetsUI();
  evaluatePriceAlerts();
  maybeRunAiWatch();
  return true;
}

async function removeAsset(id) {
  if (state.user) {
    const res = await fetch('/api/assets/' + encodeURIComponent(id), {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Varlık silinemedi');
    }
  }
  state.assets = state.assets.filter((a) => a.id !== id);
  pruneAiWatch();
  if (!state.user) saveAssetsLocal();
  refreshAssetsUI();
}

function openAssetsModal() {
  document.getElementById('assetsModal').classList.remove('hidden');
  populateAssetSymbolSelect();
  renderAssets();
}

function closeAssetsModal() {
  document.getElementById('assetsModal').classList.add('hidden');
}

function populateAssetSymbolSelect() {
  const sel = document.getElementById('assetSymbol');
  if (!sel || sel.options.length) return;
  for (const it of state.items) {
    const opt = document.createElement('option');
    opt.value = it.symbol;
    opt.textContent = it.symbol + ' · ' + (it.name || '');
    sel.appendChild(opt);
  }
  sel.addEventListener('change', () => {
    const it = state.bySymbol[sel.value];
    const priceInput = document.getElementById('assetPrice');
    if (it && it.price != null && !priceInput.value) {
      priceInput.value = String(it.price);
    }
  });
}

function renderAssets() {
  const listEl = document.getElementById('assetsList');
  const sumEl = document.getElementById('assetsSummary');
  if (!listEl) return;

  if (!state.assets.length) {
    listEl.innerHTML =
      '<div class="assets-empty">Henüz varlık eklemediniz.<br>' +
      '<span class="muted">Aşağıdaki formdan veya Formasyon Analizi ekranından ekleyebilirsiniz.</span></div>';
    sumEl.innerHTML = '';
    return;
  }

  let totalCost = 0;
  let totalValue = 0;
  listEl.innerHTML = '';

  const head = el('div', 'asset-row asset-head');
  ['Hisse', 'Adet', 'Alış', 'Anlık', 'Değer', 'K/Z', 'Formasyon Beklentisi', 'Tahmini Satış', ''].forEach((h) =>
    head.appendChild(el('span', '', h))
  );
  listEl.appendChild(head);

  for (const a of state.assets) {
    const item = state.bySymbol[a.symbol];
    const cur = item ? item.price : null;
    const cost = a.qty * a.buyPrice;
    const value = cur != null ? a.qty * cur : null;
    const pl = value != null ? value - cost : null;
    const plPct = value != null && cost > 0 ? ((value - cost) / cost) * 100 : null;

    totalCost += cost;
    if (value != null) totalValue += value;

    const exp = assetExpectation(a);
    const target = effectiveAssetTarget(a);
    const aiSig = state.aiWatch && state.aiWatch[a.symbol];
    const aiTarget =
      aiSig && aiSig.aiTarget != null && isFinite(Number(aiSig.aiTarget))
        ? Number(aiSig.aiTarget)
        : null;
    const progress =
      target && cur != null && target > a.buyPrice
        ? Math.max(0, Math.min(100, ((cur - a.buyPrice) / (target - a.buyPrice)) * 100))
        : null;

    const row = el('div', 'asset-row');

    const symCell = el('div', 'asset-sym');
    symCell.appendChild(el('span', 'asset-symbol', a.symbol));
    symCell.appendChild(
      el('span', 'asset-sub', fmtDate(a.buyDate) + (item ? ' · ' + (item.name || '') : ''))
    );
    if (aiSig && (aiSig.risk === 'high' || aiSig.action === 'take_profit' || aiSig.action === 'reduce')) {
      symCell.appendChild(
        el(
          'span',
          'asset-risk ' + (aiSig.risk === 'high' ? 'high' : 'medium'),
          aiSig.risk === 'high' ? '⚠ yüksek risk' : '⚠ risk'
        )
      );
    }
    row.appendChild(symCell);

    row.appendChild(el('span', 'col-num', nf2.format(a.qty)));
    row.appendChild(el('span', 'col-num', fmtPrice(a.buyPrice) + ' ₺'));
    row.appendChild(el('span', 'col-num', fmtPrice(cur) + ' ₺'));
    row.appendChild(el('span', 'col-num', value != null ? nf2.format(value) + ' ₺' : '—'));

    const plCell = el('span', 'col-num asset-pl ' + cls(plPct));
    plCell.innerHTML =
      (pl != null ? (pl > 0 ? '+' : '') + nf2.format(pl) + ' ₺' : '—') +
      (plPct != null ? '<small> (' + fmtPct(plPct) + ')</small>' : '');
    row.appendChild(plCell);

    const expCell = el('span', 'col-num asset-exp');
    expCell.innerHTML = exp
      ? '<b class="up">%' + nf2.format(exp.upsidePct) + '</b><small>' +
        (exp.patternName || '') + (exp.eta ? ' · ' + exp.eta : '') + '</small>'
      : '<small>—</small>';
    row.appendChild(expCell);

    const tgtCell = el('span', 'col-num asset-target');
    tgtCell.innerHTML = target
      ? '<b>' + fmtPrice(target) + ' ₺</b>' +
        (progress != null ? '<small>hedefin %' + nf0.format(progress) + 'i</small>' : '') +
        (aiTarget != null && Math.abs(aiTarget - target) > 0.009
          ? '<small class="ai-target">AI: ' + fmtPrice(aiTarget) + ' ₺</small>'
          : '')
      : aiTarget != null
      ? '<b>' + fmtPrice(aiTarget) + ' ₺</b><small>AI hedefi</small>'
      : '<small>—</small>';
    row.appendChild(tgtCell);

    const del = el('button', 'asset-del', '✕');
    del.title = 'Varlığı sil';
    del.addEventListener('click', () => {
      removeAsset(a.id).catch((e) => {
        console.error(e);
        alert('Varlık silinemedi: ' + e.message);
      });
    });
    row.appendChild(del);

    listEl.appendChild(row);
  }

  const totalPl = totalValue - totalCost;
  sumEl.innerHTML =
    '<span>Toplam Maliyet: <b>' + nf2.format(totalCost) + ' ₺</b></span>' +
    '<span>Güncel Değer: <b>' + nf2.format(totalValue) + ' ₺</b></span>' +
    '<span>Kar/Zarar: <b class="' + cls(totalPl) + '">' +
    (totalPl > 0 ? '+' : '') + nf2.format(totalPl) + ' ₺ (' +
    fmtPct(totalCost > 0 ? (totalPl / totalCost) * 100 : null) + ')</b></span>';
}

/* ==================================================================
 *  Takip & Bildirimler
 *  - Fiyat hedefe yaklasinca / ulasinca uyari
 *  - Sert dususte uyari
 *  - AI portfoy kontrolu (varsayilan 15 dk, ayarlanabilir)
 *  - Misafirde localStorage, hesapta sunucu senkronu
 * ================================================================== */

const NOTIFY_ICONS = {
  near_target: '🎯',
  target_reached: '✅',
  sharp_drop: '📉',
  ai_risk: '⚠️',
  info: '🔔'
};

function escHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeAlertSettings(raw) {
  const s = Object.assign({}, ALERT_DEFAULTS, raw && typeof raw === 'object' ? raw : {});
  s.enabled = s.enabled !== false;
  s.aiEnabled = s.aiEnabled !== false;
  s.intervalMin = [5, 10, 15, 30, 60].includes(Number(s.intervalMin))
    ? Number(s.intervalMin)
    : 15;
  s.nearPct = [80, 85, 90, 95].includes(Number(s.nearPct)) ? Number(s.nearPct) : 90;
  s.sharpDropPct = [0, 3, 5, 8].includes(Number(s.sharpDropPct))
    ? Number(s.sharpDropPct)
    : 5;
  s.aiRiskLevel = s.aiRiskLevel === 'medium' ? 'medium' : 'high';
  return s;
}

function saveAlertSettingsLocal() {
  try {
    localStorage.setItem(ALERT_SETTINGS_KEY, JSON.stringify(state.alertSettings));
  } catch (_) {
    /* yoksay */
  }
}

async function loadAlertSettings() {
  let remoteHadSettings = false;
  if (state.user) {
    try {
      const res = await fetch('/api/notification-settings', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.settings) {
          state.alertSettings = normalizeAlertSettings(data.settings);
          remoteHadSettings = true;
        }
      }
    } catch (_) {
      /* yerel ayarla devam */
    }
  }
  state.alertSettings = normalizeAlertSettings(state.alertSettings);
  saveAlertSettingsLocal();
  if (state.user && !remoteHadSettings) {
    try {
      await fetch('/api/notification-settings', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ settings: state.alertSettings })
      });
    } catch (_) {
      /* yoksay */
    }
  }
  applyAlertSettingsUI();
  scheduleAiWatch();
}

function applyAlertSettingsUI() {
  const s = state.alertSettings || ALERT_DEFAULTS;
  const chk = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.checked = !!v;
  };
  const val = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = String(v);
  };
  chk('notifyEnabled', s.enabled);
  chk('notifyAiEnabled', s.aiEnabled);
  val('notifyInterval', s.intervalMin);
  val('notifyNear', s.nearPct);
  val('notifyDrop', s.sharpDropPct);
  val('notifyRisk', s.aiRiskLevel);
}

function showNotifyMessage(text, kind) {
  const el = document.getElementById('notifySettingsMessage');
  if (!el) return;
  el.textContent = text;
  el.className = 'ai-config-message ' + (kind === 'ok' ? 'ok' : 'err');
  el.style.display = 'block';
}

function updateAiWatchStatus() {
  const el = document.getElementById('notifyStatus');
  if (!el) return;
  const s = state.alertSettings || ALERT_DEFAULTS;
  if (state.aiWatchBusy) {
    el.textContent = 'AI portföyü kontrol ediyor…';
    return;
  }
  if (state.aiWatchError && state.aiWatchRetryAt > Date.now()) {
    const mins = Math.max(1, Math.ceil((state.aiWatchRetryAt - Date.now()) / 60000));
    el.textContent = 'AI kontrolü başarısız (' + state.aiWatchError + '). ' + mins + ' dk sonra yeniden denenecek.';
    return;
  }
  if (!s.enabled) {
    el.textContent = 'Takip kapalı. Açtığınızda hedef ve risk uyarıları üretilir.';
    return;
  }
  if (!s.aiEnabled) {
    el.textContent = 'AI kontrolü kapalı; yalnızca fiyat hedefi ve sert düşüş izleniyor.';
    return;
  }
  if (!isBistMarketHours()) {
    el.textContent =
      'Piyasa kapalı. Otomatik AI kontrolü iş günleri 10:00–18:00 arasında çalışır; manuel kontrol yapılabilir.';
    return;
  }
  if (state.aiWatchAt) {
    const d = new Date(state.aiWatchAt);
    el.textContent =
      'Son AI kontrolü: ' +
      d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) +
      ' · sıklık: ' +
      s.intervalMin +
      ' dk';
  } else {
    el.textContent = 'Henüz AI kontrolü yapılmadı. Sıklık: ' + s.intervalMin + ' dk.';
  }
}

function refreshNotifyBadge() {
  const btn = document.getElementById('notifyBtn');
  const badge = document.getElementById('notifyBadge');
  if (!btn || !badge) return;
  const unread = state.notifications.filter((n) => !n.readAt).length;
  badge.hidden = unread === 0;
  badge.textContent = unread > 99 ? '99+' : String(unread);
  btn.classList.toggle('has-unread', unread > 0);
  btn.title = unread > 0 ? unread + ' yeni bildirim' : 'Takip ve bildirimler';
}

function fmtNotifyTime(ts) {
  const d = new Date(Number(ts) || Date.now());
  if (isNaN(d)) return '';
  const diff = Date.now() - d.getTime();
  if (diff < 60000) return 'az önce';
  if (diff < 3600000) return Math.floor(diff / 60000) + ' dk önce';
  if (diff < 86400000) return Math.floor(diff / 3600000) + ' sa önce';
  return (
    d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' }) +
    ' ' +
    d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
  );
}

function renderNotifications() {
  const list = document.getElementById('notifyList');
  if (!list) return;
  if (!state.notifications.length) {
    list.innerHTML =
      '<div class="notify-empty"><b>Henüz bildirim yok.</b><br>' +
      'Varlıklarınız tahmini zirveye yaklaştığında, sert düştüğünde veya AI düşüş riski gördüğünde burada görünür.</div>';
    return;
  }
  list.innerHTML = state.notifications
    .map((n) => {
      const sev = n.severity === 'high' ? 'high' : n.severity === 'medium' ? 'medium' : 'info';
      const unread = n.readAt ? '' : ' unread';
      const icon = NOTIFY_ICONS[n.type] || '🔔';
      const sym = n.symbol
        ? '<span class="notify-sym">' + escHtml(n.symbol) + '</span>'
        : '';
      return (
        '<div class="notify-item ' +
        sev +
        unread +
        '" data-id="' +
        escHtml(n.id) +
        '"' +
        (n.symbol ? ' data-symbol="' + escHtml(n.symbol) + '"' : '') +
        '>' +
        '<span class="notify-icon">' +
        icon +
        '</span>' +
        '<div class="notify-main"><div class="notify-title">' +
        sym +
        '<span>' +
        escHtml(n.title) +
        '</span></div>' +
        '<div class="notify-text">' +
        escHtml(n.body) +
        '</div></div>' +
        '<span class="notify-time">' +
        fmtNotifyTime(n.createdAt) +
        '</span></div>'
      );
    })
    .join('');

  list.querySelectorAll('.notify-item').forEach((item) => {
    item.addEventListener('click', () => {
      item.classList.remove('unread');
      markNotificationRead(item.dataset.id);
      const sym = item.dataset.symbol;
      if (sym) {
        closeNotifyModal();
        openModal(sym);
      }
    });
  });
}

function saveNotificationsLocal() {
  try {
    localStorage.setItem(ALERT_KEY, JSON.stringify(state.notifications.slice(0, 100)));
  } catch (_) {
    /* yoksay */
  }
}

async function loadNotifications() {
  if (state.user) {
    try {
      const res = await fetch('/api/notifications', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
      if (res.ok) {
        const data = await res.json();
        state.notifications = Array.isArray(data.items) ? data.items : [];
      }
    } catch (_) {
      /* sessiz gec */
    }
  } else {
    state.notifications = readJson(ALERT_KEY, []);
  }
  if (!Array.isArray(state.notifications)) state.notifications = [];
  refreshNotifyBadge();
  renderNotifications();
}

function openNotifyModal() {
  const modal = document.getElementById('notifyModal');
  if (!modal) return;
  modal.classList.remove('hidden');
  renderNotifications();
  updateAiWatchStatus();
  if (state.notifications.some((n) => !n.readAt)) markAllNotificationsRead();
}

function closeNotifyModal() {
  const modal = document.getElementById('notifyModal');
  if (modal) modal.classList.add('hidden');
}

function toggleNotifySettings() {
  const panel = document.getElementById('notifySettings');
  if (!panel) return;
  const show = panel.style.display === 'none' || !panel.style.display;
  panel.style.display = show ? 'flex' : 'none';
  if (show) {
    applyAlertSettingsUI();
    updateAiWatchStatus();
  }
}

async function markAllNotificationsRead() {
  const now = Date.now();
  state.notifications.forEach((n) => {
    if (!n.readAt) n.readAt = now;
  });
  if (!state.user) saveNotificationsLocal();
  refreshNotifyBadge();
  renderNotifications();
  if (state.user) {
    try {
      const res = await fetch('/api/notifications/read', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: '{}'
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.items)) state.notifications = data.items;
        refreshNotifyBadge();
        renderNotifications();
      }
    } catch (_) {
      /* yerel isaretleme yeterli */
    }
  }
}

async function markNotificationRead(id) {
  const n = state.notifications.find((x) => x.id === id);
  if (!n || n.readAt) return;
  n.readAt = Date.now();
  if (!state.user) saveNotificationsLocal();
  refreshNotifyBadge();
  if (state.user) {
    try {
      await fetch('/api/notifications/read', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ ids: [id] })
      });
    } catch (_) {
      /* yoksay */
    }
  }
}

async function clearNotifications() {
  if (!state.notifications.length) return;
  if (!confirm('Tüm bildirimler silinsin mi?')) return;
  state.notifications = [];
  if (!state.user) saveNotificationsLocal();
  refreshNotifyBadge();
  renderNotifications();
  if (state.user) {
    try {
      await fetch('/api/notifications', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
    } catch (_) {
      /* yoksay */
    }
  }
}

async function saveAlertSettingsFromUI() {
  state.alertSettings = normalizeAlertSettings({
    enabled: (document.getElementById('notifyEnabled') || {}).checked,
    aiEnabled: (document.getElementById('notifyAiEnabled') || {}).checked,
    intervalMin: (document.getElementById('notifyInterval') || {}).value,
    nearPct: (document.getElementById('notifyNear') || {}).value,
    sharpDropPct: (document.getElementById('notifyDrop') || {}).value,
    aiRiskLevel: (document.getElementById('notifyRisk') || {}).value
  });
  saveAlertSettingsLocal();
  if (state.user) {
    try {
      const res = await fetch('/api/notification-settings', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ settings: state.alertSettings })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Ayarlar kaydedilemedi');
      }
    } catch (e) {
      showNotifyMessage('Ayarlar kaydedilemedi: ' + e.message, 'err');
      return;
    }
  }
  scheduleAiWatch();
  updateAiWatchStatus();
  showNotifyMessage(
    'Ayarlar kaydedildi. AI kontrolü her ' + state.alertSettings.intervalMin + ' dakikada bir yapılır.',
    'ok'
  );
}

/* ------------------------- AI izleme onbellegi ---------------------- */

function loadAiWatchCache() {
  const cached = readJson(AI_WATCH_KEY, null);
  if (cached && typeof cached === 'object') {
    state.aiWatch =
      cached.signals && typeof cached.signals === 'object' ? cached.signals : {};
    state.aiWatchAt = Number(cached.updatedAt) || null;
  }
}

function saveAiWatchCache() {
  try {
    localStorage.setItem(
      AI_WATCH_KEY,
      JSON.stringify({ signals: state.aiWatch, updatedAt: state.aiWatchAt })
    );
  } catch (_) {
    /* yoksay */
  }
}

function pruneAiWatch() {
  const symbols = new Set(state.assets.map((a) => a.symbol));
  let changed = false;
  for (const sym of Object.keys(state.aiWatch)) {
    if (!symbols.has(sym)) {
      delete state.aiWatch[sym];
      changed = true;
    }
  }
  if (changed) saveAiWatchCache();
}

/** Varlik icin gecerli zirve hedefi: AI hedefi varsa o, yoksa formasyon hedefi. */
function effectiveAssetTarget(a) {
  const sig = state.aiWatch && state.aiWatch[a.symbol];
  if (sig && sig.aiTarget != null && isFinite(Number(sig.aiTarget))) {
    return Number(sig.aiTarget);
  }
  return assetTarget(a);
}

function alertDay(ts) {
  const d = new Date(Number(ts) || Date.now());
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}

/** Istanbul saatine gore BIST seans penceresi (is gunleri 10:00-18:00). */
function istanbulNowParts() {
  try {
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Istanbul',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    });
    const parts = {};
    for (const p of fmt.formatToParts(new Date())) parts[p.type] = p.value;
    return {
      weekday: parts.weekday,
      hour: Number(parts.hour),
      minute: Number(parts.minute)
    };
  } catch (_) {
    const d = new Date();
    return {
      weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()],
      hour: d.getHours(),
      minute: d.getMinutes()
    };
  }
}

function isBistMarketHours() {
  const p = istanbulNowParts();
  if (!['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].includes(p.weekday)) return false;
  const mins = p.hour * 60 + p.minute;
  if (mins < 10 * 60 || mins > 18 * 60) return false;

  // Tatil / bayat veri kontrolu: en az bir hissenin kotasyon tarihi bugun olmali.
  const today = istanbulDateString(Date.now());
  const items = state.items || [];
  if (!items.length) return false;
  return items.some((it) => {
    if (!it.marketTime) return false;
    return istanbulDateString(Number(it.marketTime) * 1000) === today;
  });
}

function istanbulDateString(ms) {
  const d = new Date(Number(ms));
  if (isNaN(d)) return null;
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Istanbul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
  } catch (_) {
    return null;
  }
}

/* --------------------------- fiyat uyarilari ------------------------ */

function evaluatePriceAlerts() {
  if (!state.alertSettings.enabled) return;
  const now = Date.now();
  const day = alertDay(now);
  const near = Number(state.alertSettings.nearPct) || 90;
  const dropLimit = Number(state.alertSettings.sharpDropPct);

  for (const a of state.assets) {
    const item = state.bySymbol[a.symbol];
    if (!item || item.price == null) continue;
    const cur = Number(item.price);
    const buy = Number(a.buyPrice);
    if (!isFinite(cur) || !isFinite(buy) || buy <= 0) continue;

    const target = effectiveAssetTarget(a);
    if (target != null && isFinite(target) && target > buy) {
      const rounded = Math.round(target * 100) / 100;
      const progress = ((cur - buy) / (target - buy)) * 100;
      if (cur >= target) {
        pushAlert({
          symbol: a.symbol,
          type: 'target_reached',
          severity: 'high',
          title: a.symbol + ' tahmini zirveye ulaştı',
          body:
            'Fiyat ' +
            fmtPrice(cur) +
            ' ₺, hedef ' +
            fmtPrice(target) +
            ' ₺. Kâr realizasyonu değerlendirilebilir; yatırım tavsiyesi değildir.',
          dedupeKey: a.symbol + ':target_reached:' + rounded + ':' + day
        });
      } else if (progress >= near) {
        pushAlert({
          symbol: a.symbol,
          type: 'near_target',
          severity: 'info',
          title: a.symbol + ' hedefe yaklaşıyor',
          body:
            'Fiyat ' +
            fmtPrice(cur) +
            ' ₺; tahmini satış hedefinin %' +
            Math.min(99, Math.round(progress)) +
            "'ine ulaştı. Hedef: " +
            fmtPrice(target) +
            ' ₺.',
          dedupeKey: a.symbol + ':near_target:' + rounded + ':' + day
        });
      }
    }

    if (dropLimit > 0 && item.changePercent != null) {
      const chg = Number(item.changePercent);
      if (isFinite(chg) && chg <= -dropLimit) {
        pushAlert({
          symbol: a.symbol,
          type: 'sharp_drop',
          severity: 'high',
          title: a.symbol + ' bugün %' + fmtPrice(Math.abs(chg)) + ' düştü',
          body:
            'Günlük değişim ' +
            fmtPct(chg) +
            '. Destek seviyelerini ve haber akışını kontrol edin.',
          dedupeKey: a.symbol + ':sharp_drop:' + day
        });
      }
    }
  }
}

async function pushAlert(alert) {
  if (!state.alertSettings.enabled) return;
  if (!alert || !alert.dedupeKey) return;
  if (state.notifications.some((n) => n.dedupeKey === alert.dedupeKey)) return;

  const payload = {
    symbol: alert.symbol || null,
    type: alert.type,
    severity: alert.severity || 'info',
    title: alert.title,
    body: alert.body || '',
    dedupeKey: alert.dedupeKey,
    createdAt: Date.now()
  };

  if (state.user) {
    try {
      const res = await fetch('/api/notifications', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Bildirim kaydedilemedi');
      if (!data.created) return;
      state.notifications.unshift(data.notification);
      state.notifications = state.notifications.slice(0, 100);
    } catch (_) {
      addLocalNotification(payload);
    }
  } else {
    addLocalNotification(payload);
  }

  refreshNotifyBadge();
  renderNotifications();
  showToast(payload);
}

function addLocalNotification(payload) {
  const n = Object.assign(
    {
      id: 'n-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      readAt: null
    },
    payload
  );
  state.notifications.unshift(n);
  state.notifications = state.notifications.slice(0, 100);
  if (!state.user) saveNotificationsLocal();
}

function showToast(n, onClick) {
  const wrap = document.getElementById('toastWrap');
  if (!wrap) return;
  const t = document.createElement('div');
  t.className = 'toast ' + (n.severity || 'info');
  t.innerHTML =
    '<span class="toast-icon">' +
    (NOTIFY_ICONS[n.type] || '🔔') +
    '</span><div class="toast-main"><div class="toast-title">' +
    escHtml(n.title) +
    '</div><div class="toast-text">' +
    escHtml(n.body) +
    '</div></div>';
  t.addEventListener('click', () => {
    t.remove();
    if (typeof onClick === 'function') onClick();
    else openNotifyModal();
  });
  wrap.appendChild(t);
  setTimeout(() => {
    t.classList.add('out');
    setTimeout(() => t.remove(), 280);
  }, 7000);
  while (wrap.children.length > 3) wrap.firstChild.remove();
}

/* --------------------------- AI uyarilari --------------------------- */

function applyAiSignals(signals) {
  const list = Array.isArray(signals) ? signals : [];
  for (const s of list) {
    const sym = String(s.symbol || '').toUpperCase();
    if (!sym) continue;
    state.aiWatch[sym] = s;
  }
  saveAiWatchCache();

  const minRisk = state.alertSettings.aiRiskLevel === 'medium' ? 'medium' : 'high';
  for (const s of list) {
    const sym = String(s.symbol || '').toUpperCase();
    if (!sym) continue;
    const risk = s.risk === 'high' ? 'high' : s.risk === 'medium' ? 'medium' : 'low';
    const actionable = s.action === 'take_profit' || s.action === 'reduce';
    const risky =
      risk === 'high' ||
      actionable ||
      (minRisk === 'medium' && risk === 'medium');
    if (!risky) continue;

    let title;
    if (s.action === 'take_profit') {
      title = sym + ': zirve bölgesi, kâr realizasyonu uyarısı';
    } else if (s.action === 'reduce') {
      title = sym + ': düşüş riski, pozisyon azaltma uyarısı';
    } else {
      title = sym + ': düşüş riski ' + (risk === 'high' ? 'yüksek' : 'orta');
    }

    const parts = [];
    if (s.reason) parts.push(String(s.reason).trim());
    if (s.aiTarget != null && isFinite(Number(s.aiTarget))) {
      parts.push('AI zirve tahmini: ' + fmtPrice(s.aiTarget) + ' ₺');
    }
    parts.push('Güven: %' + Math.round(Number(s.confidence) || 0));
    if (actionable) parts.push('Kâr realizasyonu düşünülebilir');

    pushAlert({
      symbol: sym,
      type: 'ai_risk',
      severity: risk === 'high' ? 'high' : 'medium',
      title,
      body: parts.join(' · ') + '. Yatırım tavsiyesi değildir.',
      dedupeKey:
        sym + ':ai:' + risk + ':' + String(s.action || 'hold') + ':' + alertDay()
    });
  }

  renderAssets();
  updateAiWatchStatus();
}

async function runAiWatch(manual) {
  const s = state.alertSettings;
  if (!manual && (!s.enabled || !s.aiEnabled)) return null;
  if (!state.assets.length) {
    if (manual) showNotifyMessage('Önce Varlıklarım bölümüne hisse ekleyin.', 'err');
    return null;
  }
  if (!state.aiConfig || !state.aiConfig.configured) {
    if (manual) showNotifyMessage('AI kontrolü için önce 🔑 API anahtarını girin.', 'err');
    return null;
  }
  if (state.aiWatchBusy) return null;
  state.aiWatchBusy = true;
  updateAiWatchStatus();

  try {
    const uniq = new Map();
    for (const a of state.assets) {
      const item = state.bySymbol[a.symbol] || {};
      const formationTarget = assetTarget(a);
      const entry = uniq.get(a.symbol);
      if (!entry) {
        uniq.set(a.symbol, {
          symbol: a.symbol,
          name: item.name || a.symbol,
          qty: Number(a.qty) || 0,
          buyPrice: Number(a.buyPrice) || 0,
          target: formationTarget,
          patternName: a.patternName || null
        });
      } else {
        const qty = entry.qty + (Number(a.qty) || 0);
        entry.buyPrice =
          qty > 0
            ? (entry.buyPrice * entry.qty + (Number(a.buyPrice) || 0) * (Number(a.qty) || 0)) / qty
            : entry.buyPrice;
        entry.qty = qty;
        if (!entry.target && formationTarget) entry.target = formationTarget;
      }
    }

    const list = [...uniq.values()];
    const chunks = [];
    for (let i = 0; i < list.length; i += 10) chunks.push(list.slice(i, i + 10));
    const allSignals = [];
    const missing = [];
    let updatedAt = 0;

    for (const chunk of chunks) {
      const res = await fetch('/api/ai-portfolio-watch', {
        method: 'POST',
        credentials: 'same-origin',
        headers: aiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ items: chunk, fresh: manual === true })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || data.error || 'AI kontrolü başarısız');
      }
      allSignals.push(...(data.signals || []));
      missing.push(...(data.missing || []));
      updatedAt = Math.max(updatedAt, Number(data.updatedAt) || 0);
    }

    state.aiWatchAt = updatedAt || Date.now();
    state.aiWatchError = null;
    state.aiWatchRetryAt = 0;
    applyAiSignals(allSignals);
    saveAiWatchCache();
    if (manual) {
      showNotifyMessage(
        'AI kontrolü tamamlandı: ' + allSignals.length + ' hisse değerlendirildi.',
        'ok'
      );
    }
    return { signals: allSignals, missing, updatedAt: state.aiWatchAt };
  } catch (e) {
    state.aiWatchError = e.message;
    const waitMin = Math.max(5, Number(state.alertSettings.intervalMin) || 15);
    state.aiWatchRetryAt = Date.now() + waitMin * 60000;
    updateAiWatchStatus();
    if (manual) showNotifyMessage('AI kontrolü başarısız: ' + e.message, 'err');
    return null;
  } finally {
    state.aiWatchBusy = false;
    updateAiWatchStatus();
  }
}

function maybeRunAiWatch() {
  const s = state.alertSettings;
  if (!s.enabled || !s.aiEnabled) return;
  if (!isBistMarketHours()) return;
  if (!state.assets.length) return;
  if (!state.aiConfig || !state.aiConfig.configured) return;
  if (state.aiWatchBusy) return;
  if (state.aiWatchRetryAt && Date.now() < state.aiWatchRetryAt) return;
  const intervalMs = (Number(s.intervalMin) || 15) * 60000;
  if (state.aiWatchAt && Date.now() - state.aiWatchAt < intervalMs) return;
  runAiWatch(false);
}

function scheduleAiWatch() {
  if (state.aiWatchTimer) clearInterval(state.aiWatchTimer);
  state.aiWatchTimer = setInterval(maybeRunAiWatch, 60000);
}

/* ==================================================================
 *  AI Portfoy - sanal islem simulasyonu
 * ================================================================== */

function fmtSimDate(ms) {
  if (!ms) return '—';
  const d = new Date(Number(ms));
  if (isNaN(d)) return '—';
  return d.toLocaleString('tr-TR', {
    timeZone: 'Europe/Istanbul',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function fmtSimSlot(label) {
  if (!label) return '—';
  const m = String(label).match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})$/);
  if (!m) return label;
  const d = new Date(m[1] + '-' + m[2] + '-' + m[3] + 'T00:00:00+03:00');
  if (isNaN(d)) return label;
  const day = d.toLocaleDateString('tr-TR', {
    weekday: 'short',
    day: '2-digit',
    month: 'short'
  });
  return day + ' ' + m[4];
}

function fmtSimWeekRange(start) {
  if (!start) return '—';
  const d = new Date(start + 'T00:00:00+03:00');
  if (isNaN(d)) return start;
  const end = new Date(d);
  end.setDate(end.getDate() + 4);
  const f = (x) =>
    x.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' });
  return f(d) + ' – ' + f(end);
}

function signedPrice(v) {
  if (v == null || !isFinite(v)) return '—';
  return (v > 0 ? '+' : '') + nf2.format(v);
}

function ticketQty(a) {
  return Number(a && (a.qty != null ? a.qty : a.requestedQty));
}

function isSemiReadyAction(a) {
  if (!a || a.status !== 'executed' || a.side !== 'buy') return false;
  if (!a.symbol || a.price == null || !isFinite(Number(a.price))) return false;
  const q = ticketQty(a);
  return isFinite(q) && q > 0 && !!(a.semi && a.semi.eligible === true);
}

let ticketAudioCtx = null;
function playTicketBeep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!ticketAudioCtx) ticketAudioCtx = new Ctx();
    if (ticketAudioCtx.state === 'suspended') {
      ticketAudioCtx.resume().catch(() => {});
    }
    const now = ticketAudioCtx.currentTime;
    [0, 0.18].forEach((offset, i) => {
      const osc = ticketAudioCtx.createOscillator();
      const gain = ticketAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = i === 0 ? 880 : 1175;
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.11, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.14);
      osc.connect(gain);
      gain.connect(ticketAudioCtx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.16);
    });
  } catch (_) {
    /* ses calinamazsa sessiz devam */
  }
}

function resetTicketTitle() {
  if (state.baseTitle) document.title = state.baseTitle;
  if (state.ticketTitleTimer) {
    clearTimeout(state.ticketTitleTimer);
    state.ticketTitleTimer = null;
  }
}

function setTicketTitle(summary) {
  if (!state.baseTitle) state.baseTitle = document.title;
  document.title = '🔔 Yeni emir fişi · ' + String(summary || '').slice(0, 48);
  if (state.ticketTitleTimer) clearTimeout(state.ticketTitleTimer);
  state.ticketTitleTimer = setTimeout(resetTicketTitle, 60 * 1000);
}

function openTicketTabForDecision(decisionId) {
  resetTicketTitle();
  if (decisionId) state.ticketDecisionId = decisionId;
  openSimModal();
  switchSimTab('sim-tickets');
}

function maybeNotifyNewSimDecision(s) {
  if (!state.user || !s) return;
  const latest = (s.decisions || [])[0];
  if (!latest) return;
  const key = SIM_TICKET_NOTIFY_KEY + ':' + state.user.id;
  let prev = null;
  try {
    prev = localStorage.getItem(key);
  } catch (_) {
    prev = null;
  }
  if (!prev) {
    try {
      localStorage.setItem(key, latest.id);
    } catch (_) {
      /* yoksay */
    }
    return;
  }
  if (prev === latest.id) return;
  try {
    localStorage.setItem(key, latest.id);
  } catch (_) {
    /* yoksay */
  }
  if (latest.status !== 'ok') return;
  const ready = (latest.actions || []).filter(isSemiReadyAction);
  if (!ready.length) return;
  const summary = ready
    .slice(0, 4)
    .map((a) => a.symbol + ' ' + nf0.format(ticketQty(a)) + ' adet')
    .join(' · ');
  const extra = ready.length > 4 ? ' +' + (ready.length - 4) + ' fiş' : '';
  const openFn = () => openTicketTabForDecision(latest.id);
  showToast(
    {
      type: 'ticket',
      severity: 'medium',
      title: '🤖 Yeni yarı otomatik emir fişi',
      body: summary + extra + ' · Onay için Emir Fişi sekmesine gidin.'
    },
    openFn
  );
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      const n = new Notification('BIST100 · Yarı otomatik emir fişi hazır', {
        body: summary + extra + ' · Onay sizde.',
        tag: 'bist100-ticket-' + latest.id
      });
      n.onclick = () => {
        try {
          window.focus();
        } catch (_) {
          /* yoksay */
        }
        openFn();
        n.close();
      };
    } catch (_) {
      /* bildirim gosterilemezse toast yeterli */
    }
  }
  playTicketBeep();
  setTicketTitle(summary + extra);
}

function maybeRemindPendingTickets(s) {
  if (!state.user || !s || !s.started) return;
  if (state.ticketReminderEnabled === false) return;
  const hour = new Date().getHours();
  if (hour < 9 || hour >= 19) return;
  const marks = new Set(
    (s.ticketMarks || []).map((m) => m.decisionId + ':' + m.actionIndex)
  );
  let target = null;
  for (const d of (s.decisions || []).slice(0, 8)) {
    if (!d || d.status !== 'ok') continue;
    const ready = (d.actions || [])
      .map((a, index) => ({ a, index }))
      .filter(({ a, index }) => isSemiReadyAction(a) && !marks.has(d.id + ':' + index));
    if (ready.length) {
      target = { d, ready };
      break;
    }
  }
  if (!target) return;
  const ageMs = Date.now() - Number(target.d.createdAt || 0);
  if (ageMs < 10 * 60 * 1000) return;
  const now = Date.now();
  if (now - Number(state.ticketReminderAt || 0) < 15 * 60 * 1000) return;
  state.ticketReminderAt = now;
  try {
    localStorage.setItem(TICKET_REMINDER_AT_KEY, String(now));
  } catch (_) {
    /* yoksay */
  }
  const symbols = target.ready
    .slice(0, 3)
    .map(({ a }) => a.symbol)
    .join(', ');
  const body =
    symbols +
    (target.ready.length > 3 ? ' +' + (target.ready.length - 3) : '') +
    ' · ' +
    target.ready.length +
    ' fiş onay bekliyor.';
  const openFn = () => openTicketTabForDecision(target.d.id);
  showToast(
    {
      type: 'ticket',
      severity: 'medium',
      title: '⏰ Bekleyen emir fişi',
      body
    },
    openFn
  );
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      const n = new Notification('BIST100 · Bekleyen emir fişi', {
        body,
        tag: 'bist100-remind-' + target.d.id
      });
      n.onclick = () => {
        try {
          window.focus();
        } catch (_) {
          /* yoksay */
        }
        openFn();
        n.close();
      };
    } catch (_) {
      /* yoksay */
    }
  }
  playTicketBeep();
}

function updateSimBadge() {
  const badge = document.getElementById('simPnlBadge');
  if (!badge) return;
  const s = state.sim;
  if (!s || !s.started) {
    badge.hidden = true;
    badge.textContent = '0%';
    badge.className = 'badge sim-pnl-badge';
    return;
  }
  const pct = Number(s.totalPnlPct) || 0;
  badge.hidden = false;
  badge.textContent = (pct > 0 ? '+' : '') + nf2.format(pct) + '%';
  badge.className =
    'badge sim-pnl-badge ' + (pct > 0 ? 'up' : pct < 0 ? 'down' : '');
}

async function loadSimState(silent) {
  if (!state.user) {
    state.sim = null;
    updateSimBadge();
    if (!silent) renderSim();
    return null;
  }
  try {
    const res = await fetch('/api/sim', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.detail || 'Sanal portföy alınamadı');
    state.sim = data;
    maybeNotifyNewSimDecision(data);
    maybeRemindPendingTickets(data);
  } catch (e) {
    if (!state.sim) {
      state.sim = {
        started: false,
        initialCash: 5000,
        positions: [],
        trades: [],
        decisions: [],
        weeks: [],
        loadError: e.message
      };
    }
    state.sim.loadError = e.message;
    updateSimBadge();
    const modal = document.getElementById('simModal');
    if (!silent || (modal && !modal.classList.contains('hidden'))) renderSim();
    return null;
  }
  updateSimBadge();
  const simModal = document.getElementById('simModal');
  if (!silent || (simModal && !simModal.classList.contains('hidden'))) renderSim();
  return state.sim;
}

function openSimModal() {
  const modal = document.getElementById('simModal');
  if (!modal) return;
  modal.classList.remove('hidden');
  renderSim();
  loadSimState(false);
}

function closeSimModal() {
  const modal = document.getElementById('simModal');
  if (modal) modal.classList.add('hidden');
}

function switchSimTab(tabId) {
  document.querySelectorAll('.sim-tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.simTab === tabId);
  });
  document.querySelectorAll('.sim-tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === tabId);
  });
  if (tabId === 'sim-technicals') loadSimTechnicals();
  if (tabId === 'sim-tickets') resetTicketTitle();
}

function renderSim() {
  const guest = document.getElementById('simGuest');
  const content = document.getElementById('simContent');
  if (!guest || !content) return;

  if (!state.user) {
    guest.style.display = 'flex';
    content.style.display = 'none';
    const note = guest.querySelector('.muted');
    if (note) {
      note.textContent = state.authAvailable
        ? 'Sanal portföy hesabınıza bağlıdır ve sunucu tarafında çalışır.'
        : 'Bu sunucuda hesaplar ve AI Portföy için Node.js 22.5+ gerekir.';
    }
    const loginBtn = document.getElementById('simLoginBtn');
    if (loginBtn) loginBtn.style.display = state.authAvailable ? '' : 'none';
    return;
  }
  guest.style.display = 'none';
  content.style.display = 'flex';

  const s = state.sim;
  const statusEl = document.getElementById('simStatusBar');
  const intro = document.getElementById('simIntro');
  const statsEl = document.getElementById('simStats');
  const tabsEl = document.getElementById('simTabs');
  const controls = document.getElementById('simControls');
  const keyNotice = document.getElementById('simKeyNotice');

  if (!s) {
    statusEl.textContent = 'Sanal portföy yükleniyor…';
    intro.style.display = 'none';
    tabsEl.style.display = 'none';
    statsEl.innerHTML = '';
    controls.innerHTML = '';
    document
      .querySelectorAll('.sim-tab-panel')
      .forEach((p) => (p.innerHTML = ''));
    keyNotice.style.display = 'none';
    return;
  }

  if (s.loadError && !s.started) {
    statusEl.innerHTML =
      '<span class="sim-status-item sim-status-error">⚠ ' +
      escHtml(s.loadError) +
      '</span>';
  }

  if (!s.started) {
    intro.style.display = 'flex';
    tabsEl.style.display = 'none';
    statsEl.innerHTML = '';
    controls.innerHTML = '';
    document
      .querySelectorAll('.sim-tab-panel')
      .forEach((p) => (p.innerHTML = ''));
    statusEl.innerHTML =
      '<span class="sim-status-item"><span class="sim-status-dot"></span>Henüz başlatılmadı</span>' +
      '<span class="sim-status-item">İlk karar: <b>' +
      escHtml(fmtSimSlot(s.nextRun ? s.nextRun.label : '')) +
      '</b></span>';

    if (s.ai && !s.ai.configured) {
      keyNotice.style.display = 'flex';
      keyNotice.innerHTML =
        '<span>Sunucu otomatik çalışması için AI anahtarı hesabınıza kayıtlı olmalı. ' +
        'Uygulama kapalıyken de karar verebilmesi için <b>🔑 API → Hesabıma kaydet</b>.</span>' +
        '<button id="simKeyBtn" class="btn btn-small" type="button">Anahtar Ayarları</button>';
      const keyBtn = document.getElementById('simKeyBtn');
      if (keyBtn) {
        keyBtn.addEventListener('click', () => {
          closeSimModal();
          openAiConfigModal(true);
        });
      }
    } else {
      keyNotice.style.display = 'none';
      keyNotice.innerHTML = '';
    }
    return;
  }

  intro.style.display = 'none';
  tabsEl.style.display = 'flex';

  const aiLabel =
    s.ai && s.ai.configured
      ? (s.ai.provider || 'AI') + (s.ai.model ? ' · ' + s.ai.model : '')
      : 'anahtar yok';
  const lastDecisionAt =
    s.lastRunAt || (s.decisions && s.decisions[0] ? s.decisions[0].createdAt : null);
  const statusItems = [
    '<span class="sim-status-item"><span class="sim-status-dot ' +
      (s.enabled ? 'on' : '') +
      '"></span>' +
      (s.enabled ? 'Otomatik çalışıyor' : 'Duraklatıldı') +
      '</span>',
    '<span class="sim-status-item">Başlangıç: <b>' +
      fmtPrice(s.initialCash) +
      ' ₺</b></span>',
    '<span class="sim-status-item">Sıklık: <b>' +
      (Number(s.intervalMin) || 60) +
      ' dk</b></span>',
    '<span class="sim-status-item">Son karar: <b>' +
      escHtml(fmtSimDate(lastDecisionAt)) +
      '</b></span>',
    '<span class="sim-status-item">Sıradaki: <b>' +
      escHtml(fmtSimSlot(s.nextRun ? s.nextRun.label : '')) +
      '</b></span>',
    '<span class="sim-status-item">AI: <b>' + escHtml(aiLabel) + '</b></span>'
  ];
  if (s.lastError) {
    statusItems.push(
      '<span class="sim-status-item sim-status-error">⚠ ' +
        escHtml(s.lastError) +
        '</span>'
    );
  }
  statusEl.innerHTML = statusItems.join('');

  if (s.ai && !s.ai.configured) {
    keyNotice.style.display = 'flex';
    keyNotice.innerHTML =
      '<span>Sunucu otomatik karar veremiyor: hesaba kayıtlı AI anahtarı yok. ' +
      '<b>🔑 API → Hesabıma kaydet</b> ile ekleyin.</span>' +
      '<button id="simKeyBtn" class="btn btn-small" type="button">Anahtar Ayarları</button>';
    const keyBtn = document.getElementById('simKeyBtn');
    if (keyBtn) {
      keyBtn.addEventListener('click', () => {
        closeSimModal();
        openAiConfigModal(true);
      });
    }
  } else {
    keyNotice.style.display = 'none';
    keyNotice.innerHTML = '';
  }

  renderSimStats(s);
  renderSimPositions(s);
  renderSimApproved(s);
  renderSimTrades(s);
  renderSimDecisions(s);
  renderSimTickets(s);
  renderSimWeeks(s);
  renderSimPortfolioView();
  renderSimControls(s);
}

function renderSimStats(s) {
  const elStats = document.getElementById('simStats');
  if (!elStats) return;

  if (state.simPortfolioView === 'approved') {
    const ap = s.approvedPortfolio || {
      cost: 0,
      value: 0,
      pnl: 0,
      pnlPct: 0,
      realizedPnl: 0,
      count: 0
    };
    const items = [
      { label: 'Onaylanan Maliyet', value: fmtPrice(ap.cost) + ' ₺', cls: '' },
      { label: 'Güncel Değer', value: fmtPrice(ap.value) + ' ₺', cls: '' },
      {
        label: 'Açık K/Z',
        value: signedPrice(ap.pnl) + ' ₺',
        sub: fmtPct(ap.pnlPct),
        cls: cls(ap.pnl)
      },
      {
        label: 'Gerçekleşen K/Z',
        value: signedPrice(ap.realizedPnl) + ' ₺',
        cls: cls(ap.realizedPnl)
      },
      { label: 'Onaylı İşlem', value: nf0.format(ap.count || 0), cls: '' }
    ];
    elStats.innerHTML = items
      .map(
        (it) =>
          '<div class="sim-stat"><span class="sim-stat-label">' +
          it.label +
          '</span><span class="sim-stat-value ' +
          (it.cls || '') +
          '">' +
          it.value +
          '</span>' +
          (it.sub
            ? '<span class="sim-stat-sub ' + (it.cls || '') + '">' + it.sub + '</span>'
            : '') +
          '</div>'
      )
      .join('');
    return;
  }

  const week = s.currentWeek || {};
  const items = [
    { label: 'Toplam Varlık', value: fmtPrice(s.equity) + ' ₺', cls: '' },
    { label: 'Nakit', value: fmtPrice(s.cash) + ' ₺', cls: '' },
    { label: 'Yatırımda', value: fmtPrice(s.invested) + ' ₺', cls: '' },
    {
      label: 'Toplam K/Z',
      value: signedPrice(s.totalPnl) + ' ₺',
      sub: fmtPct(s.totalPnlPct),
      cls: cls(s.totalPnl)
    },
    {
      label: 'Bu Hafta',
      value: signedPrice(week.pnl) + ' ₺',
      sub: fmtPct(week.pnlPct),
      cls: cls(week.pnl)
    }
  ];
  elStats.innerHTML = items
    .map(
      (it) =>
        '<div class="sim-stat"><span class="sim-stat-label">' +
        it.label +
        '</span><span class="sim-stat-value ' +
        (it.cls || '') +
        '">' +
        it.value +
        '</span>' +
        (it.sub
          ? '<span class="sim-stat-sub ' + (it.cls || '') + '">' + it.sub + '</span>'
          : '') +
        '</div>'
    )
    .join('');
}

function renderSimPositions(s) {
  const el = document.getElementById('simPaperView');
  if (!el) return;
  if (!s.positions || !s.positions.length) {
    el.innerHTML =
      '<div class="sim-empty"><b>Henüz pozisyon yok.</b><br>' +
      'AI ilk alım kararını verdiğinde burada görünecek. Nakit: ' +
      fmtPrice(s.cash) +
      ' ₺.</div>';
    return;
  }
  const rows = s.positions
    .map(
      (p) =>
        '<tr>' +
        '<td><span class="sim-sym" title="' +
        escHtml(p.name || '') +
        '">' +
        escHtml(p.symbol) +
        '</span></td>' +
        '<td class="num">' +
        nf0.format(p.qty) +
        '</td>' +
        '<td class="num">' +
        fmtPrice(p.avgCost) +
        ' ₺</td>' +
        '<td class="num">' +
        fmtPrice(p.price) +
        ' ₺</td>' +
        '<td class="num">' +
        fmtPrice(p.value) +
        ' ₺</td>' +
        '<td class="num sim-pnl ' +
        cls(p.pnl) +
        '">' +
        signedPrice(p.pnl) +
        ' ₺<br><small>' +
        fmtPct(p.pnlPct) +
        '</small></td>' +
        '<td class="num sim-pnl ' +
        cls(p.dayChangePercent) +
        '">' +
        fmtPct(p.dayChangePercent) +
        '</td>' +
        '</tr>'
    )
    .join('');
  el.innerHTML =
    '<div class="sim-table-wrap"><table class="sim-table">' +
    '<thead><tr><th>Hisse</th><th class="num">Adet</th><th class="num">Ort. Maliyet</th>' +
    '<th class="num">Güncel</th><th class="num">Değer</th><th class="num">K/Z</th>' +
    '<th class="num">Günlük</th></tr></thead><tbody>' +
    rows +
    '</tbody></table></div>';
}

function renderSimApproved(s) {
  const el = document.getElementById('simApprovedView');
  if (!el) return;
  const ap =
    s.approvedPortfolio ||
    { positions: [], trades: [], cost: 0, value: 0, pnl: 0, pnlPct: 0, realizedPnl: 0, count: 0 };

  if (!ap.positions.length && !ap.trades.length) {
    el.innerHTML =
      '<div class="sim-empty"><b>Henüz onayladığınız fiş yok.</b><br>' +
      'Emir Fişi sekmesinde “✓ Aynen yapıldı” veya “≈ Farklı fiyat/adet” işaretlediğiniz fişler burada portföy olarak görünür.<br>' +
      'AI’nın sanal portföyü için “AI Sanal” görünümüne geçin.</div>';
    return;
  }

  const posRows = ap.positions.length
    ? ap.positions
        .map(
          (p) =>
            '<tr>' +
            '<td><span class="sim-sym" title="' +
            escHtml(p.name || '') +
            '">' +
            escHtml(p.symbol) +
            '</span></td>' +
            '<td class="num">' +
            nf0.format(p.qty) +
            '</td>' +
            '<td class="num">' +
            fmtPrice(p.avgCost) +
            ' ₺</td>' +
            '<td class="num">' +
            fmtPrice(p.price) +
            ' ₺</td>' +
            '<td class="num">' +
            fmtPrice(p.value) +
            ' ₺</td>' +
            '<td class="num sim-pnl ' +
            cls(p.pnl) +
            '">' +
            signedPrice(p.pnl) +
            ' ₺<br><small>' +
            fmtPct(p.pnlPct) +
            '</small></td>' +
            '<td class="num sim-pnl ' +
            cls(p.dayChangePercent) +
            '">' +
            fmtPct(p.dayChangePercent) +
            '</td>' +
            '</tr>'
        )
        .join('')
    : '<tr><td colspan="7" class="sim-empty">Açık pozisyon yok.</td></tr>';

  const tradeRows = ap.trades
    .map(
      (t) =>
        '<tr>' +
        '<td>' +
        fmtSimDate(t.createdAt) +
        '</td>' +
        '<td><span class="sim-side ' +
        (t.side === 'sell' ? 'sell' : 'buy') +
        '">' +
        (t.side === 'sell' ? 'SAT' : 'AL') +
        '</span></td>' +
        '<td><span class="sim-sym">' +
        escHtml(t.symbol) +
        '</span></td>' +
        '<td class="num">' +
        nf0.format(t.qty) +
        '</td>' +
        '<td class="num">' +
        fmtPrice(t.price) +
        ' ₺</td>' +
        '<td class="num">' +
        fmtPrice(t.amount) +
        ' ₺</td>' +
        '<td class="num sim-pnl ' +
        cls(t.realizedPnl) +
        '">' +
        (t.realizedPnl == null ? '—' : signedPrice(t.realizedPnl) + ' ₺') +
        '</td>' +
        '<td><span class="sim-reason" title="' +
        escHtml(t.note || '') +
        '">' +
        escHtml(t.note || '') +
        '</span></td>' +
        '</tr>'
    )
    .join('');

  el.innerHTML =
    '<div class="sim-approved-note">Yalnızca <b>“Aynen yapıldı”</b> ve <b>“Farklı fiyat/adet”</b> işaretlediğiniz fişler. Midas hesabınızın tamamı değildir; onayladığınız fiyatlar esas alınır.</div>' +
    '<div class="sim-section-title">Pozisyonlar</div>' +
    '<div class="sim-table-wrap"><table class="sim-table">' +
    '<thead><tr><th>Hisse</th><th class="num">Net Adet</th><th class="num">Onay Ort.</th>' +
    '<th class="num">Güncel</th><th class="num">Değer</th><th class="num">K/Z</th>' +
    '<th class="num">Günlük</th></tr></thead><tbody>' +
    posRows +
    '</tbody></table></div>' +
    '<div class="sim-section-title">Onaylı İşlemler</div>' +
    (ap.trades.length
      ? '<div class="sim-table-wrap"><table class="sim-table">' +
        '<thead><tr><th>Zaman</th><th>İşlem</th><th>Hisse</th><th class="num">Adet</th>' +
        '<th class="num">Onay Fiyatı</th><th class="num">Tutar</th><th class="num">K/Z</th>' +
        '<th>Not</th></tr></thead><tbody>' +
        tradeRows +
        '</tbody></table></div>'
      : '<div class="sim-empty">Henüz onaylı işlem yok.</div>');
}

function renderSimPortfolioView() {
  const approved = document.getElementById('simApprovedView');
  const paper = document.getElementById('simPaperView');
  const isApproved = state.simPortfolioView !== 'paper';
  if (approved) approved.style.display = isApproved ? 'block' : 'none';
  if (paper) paper.style.display = isApproved ? 'none' : 'block';
  document.querySelectorAll('.sim-view-btn').forEach((btn) => {
    btn.classList.toggle(
      'active',
      btn.dataset.simView === (isApproved ? 'approved' : 'paper')
    );
  });
  if (state.sim) renderSimStats(state.sim);
}

function renderSimTrades(s) {
  const el = document.getElementById('sim-trades');
  if (!el) return;
  if (!s.trades || !s.trades.length) {
    el.innerHTML =
      '<div class="sim-empty"><b>Henüz işlem yok.</b><br>AI’nın ilk alım/satım kararı burada listelenecek.</div>';
    return;
  }
  const rows = s.trades
    .map(
      (t) =>
        '<tr>' +
        '<td>' +
        fmtSimDate(t.createdAt) +
        '</td>' +
        '<td><span class="sim-side ' +
        (t.side === 'sell' ? 'sell' : 'buy') +
        '">' +
        (t.side === 'sell' ? 'SAT' : 'AL') +
        '</span></td>' +
        '<td><span class="sim-sym">' +
        escHtml(t.symbol) +
        '</span></td>' +
        '<td class="num">' +
        nf0.format(t.qty) +
        '</td>' +
        '<td class="num">' +
        fmtPrice(t.price) +
        ' ₺</td>' +
        '<td class="num">' +
        fmtPrice(t.amount) +
        ' ₺</td>' +
        '<td class="num sim-pnl ' +
        cls(t.realizedPnl) +
        '">' +
        (t.realizedPnl == null ? '—' : signedPrice(t.realizedPnl) + ' ₺') +
        '</td>' +
        '<td><span class="sim-reason" title="' +
        escHtml(t.reason || '') +
        '">' +
        escHtml(t.reason || '') +
        '</span></td>' +
        '</tr>'
    )
    .join('');
  el.innerHTML =
    '<div class="sim-table-wrap"><table class="sim-table">' +
    '<thead><tr><th>Zaman</th><th>İşlem</th><th>Hisse</th><th class="num">Adet</th>' +
    '<th class="num">Fiyat</th><th class="num">Tutar</th><th class="num">K/Z</th>' +
    '<th>Gerekçe</th></tr></thead><tbody>' +
    rows +
    '</tbody></table></div>';
}

async function loadSimTechnicals(force) {
  const el = document.getElementById('sim-technicals');
  if (!el) return;
  if (!state.user) {
    el.innerHTML =
      '<div class="sim-empty">Teknik tarama için hesabınıza giriş yapın.</div>';
    return;
  }
  if (state.simTechLoading) return;
  if (state.simTechnicals && !force) {
    renderSimTechnicals();
    return;
  }
  state.simTechLoading = true;
  el.innerHTML =
    '<div class="sim-empty">Teknik tarama hazırlanıyor…<br><span class="muted">BIST100 günlük verileri taranıyor; ilk yükleme birkaç saniye sürebilir.</span></div>';
  try {
    const res = await fetch('/api/sim/technicals', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.detail || 'Teknik tarama alınamadı');
    state.simTechnicals = data;
    renderSimTechnicals();
  } catch (e) {
    el.innerHTML =
      '<div class="sim-empty"><b>Teknik tarama alınamadı.</b><br>' +
      escHtml(e.message || '') +
      '<br><button class="btn btn-small" type="button" data-tech-retry="1">Tekrar dene</button></div>';
    const retry = el.querySelector('[data-tech-retry]');
    if (retry) retry.addEventListener('click', () => loadSimTechnicals(true));
  } finally {
    state.simTechLoading = false;
  }
}

function techScoreClass(score) {
  if (score >= 70) return 'high';
  if (score >= 50) return 'mid';
  return 'low';
}

function renderSimTechnicals() {
  const el = document.getElementById('sim-technicals');
  const data = state.simTechnicals;
  if (!el || !data) return;

  const market = data.market || null;
  const regime = market && market.regime ? market.regime : 'bilinmiyor';
  const regimeCls =
    regime === 'risk-on' ? 'risk-on' : regime === 'risk-off' ? 'risk-off' : 'neutral';
  const marketLine = market
    ? '<div class="tech-regime ' +
      regimeCls +
      '"><b>XU100 ' +
      fmtPrice(market.price) +
      '</b> · günlük ' +
      fmtPct(market.dayChangePct) +
      ' · SMA50 ' +
      fmtPrice(market.sma50) +
      ' · RSI ' +
      (market.rsi14 == null ? '—' : nf0.format(market.rsi14)) +
      ' · rejim <b>' +
      escHtml(regime) +
      '</b></div>'
    : '';

  const rows = (data.candidates || [])
    .map((s) => {
      const adx =
        s.adx14 == null
          ? '—'
          : nf0.format(s.adx14) +
            (s.plusDI != null && s.minusDI != null ? (s.plusDI > s.minusDI ? ' ↑' : ' ↓') : '');
      const vol = s.volRatio == null ? '—' : 'x' + nf2.format(s.volRatio);
      const rr = s.rr == null ? '—' : nf2.format(s.rr);
      const flags = (s.flags || []).join(' · ');
      return (
        '<tr>' +
        '<td><b>' +
        escHtml(s.symbol) +
        '</b>' +
        (s.name ? '<br><small class="muted">' + escHtml(s.name) + '</small>' : '') +
        '</td>' +
        '<td class="num"><span class="tech-score ' +
        techScoreClass(s.score) +
        '">' +
        s.score +
        '</span></td>' +
        '<td>' +
        escHtml(s.setup || '—') +
        (flags ? '<br><small class="muted">' + escHtml(flags) + '</small>' : '') +
        '</td>' +
        '<td>' +
        escHtml(s.trend || '—') +
        '</td>' +
        '<td class="num">' +
        (s.rsi14 == null ? '—' : nf0.format(s.rsi14)) +
        '</td>' +
        '<td class="num">' +
        vol +
        '</td>' +
        '<td class="num">' +
        adx +
        '</td>' +
        '<td class="num">' +
        (s.atrPct == null ? '—' : '%' + nf2.format(s.atrPct)) +
        '</td>' +
        '<td class="num ' +
        cls(s.distSma20) +
        '">' +
        (s.distSma20 == null ? '—' : fmtSigned(s.distSma20) + '%') +
        '</td>' +
        '<td class="num">' +
        rr +
        '</td>' +
        '<td class="num">' +
        (s.stop == null ? '—' : fmtPrice(s.stop) + ' ₺') +
        '</td>' +
        '<td class="num">' +
        (s.target == null ? '—' : fmtPrice(s.target) + ' ₺') +
        '</td>' +
        '</tr>'
      );
    })
    .join('');

  const heldRows = (data.holdings || [])
    .map(
      (s) =>
        '<tr>' +
        '<td><b>' +
        escHtml(s.symbol) +
        '</b></td>' +
        '<td class="num"><span class="tech-score ' +
        techScoreClass(s.score) +
        '">' +
        s.score +
        '</span></td>' +
        '<td>' +
        escHtml(s.setup || '—') +
        '</td>' +
        '<td>' +
        escHtml(s.trend || '—') +
        '</td>' +
        '<td class="num">' +
        (s.rsi14 == null ? '—' : nf0.format(s.rsi14)) +
        '</td>' +
        '<td class="num">' +
        (s.volRatio == null ? '—' : 'x' + nf2.format(s.volRatio)) +
        '</td>' +
        '<td class="num">' +
        (s.adx14 == null ? '—' : nf0.format(s.adx14)) +
        '</td>' +
        '<td class="num">' +
        (s.atrPct == null ? '—' : '%' + nf2.format(s.atrPct)) +
        '</td>' +
        '<td class="num ' +
        cls(s.distSma20) +
        '">' +
        (s.distSma20 == null ? '—' : fmtSigned(s.distSma20) + '%') +
        '</td>' +
        '<td class="num">' +
        (s.rr == null ? '—' : nf2.format(s.rr)) +
        '</td>' +
        '<td class="num">' +
        (s.stop == null ? '—' : fmtPrice(s.stop) + ' ₺') +
        '</td>' +
        '<td class="num">' +
        (s.target == null ? '—' : fmtPrice(s.target) + ' ₺') +
        '</td>' +
        '</tr>'
    )
    .join('');

  el.innerHTML =
    '<div class="tech-head">' +
    '<div><b>Hisse Seven tarzı teknik tarama</b>' +
    '<span class="muted">Trend + momentum + hacim + risk/ödül. Skor 0-100; ' +
    (data.scanSize || 0) +
    ' hisse tarandı.</span></div>' +
    '<button id="simTechRefresh" class="btn btn-small" type="button">↻ Yenile</button>' +
    '</div>' +
    marketLine +
    '<div class="sim-table-wrap"><table class="sim-table tech-table">' +
    '<thead><tr><th>Hisse</th><th class="num">Skor</th><th>Kurulum</th><th>Trend</th>' +
    '<th class="num">RSI</th><th class="num">Hacim</th><th class="num">ADX/DI</th>' +
    '<th class="num">ATR%</th><th class="num">SMA20</th><th class="num">R/R</th>' +
    '<th class="num">Stop</th><th class="num">Hedef</th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="12" class="sim-empty">Aday bulunamadı.</td></tr>') +
    '</tbody></table></div>' +
    (heldRows
      ? '<div class="sim-section-title">Açık pozisyonlar</div>' +
        '<div class="sim-table-wrap"><table class="sim-table tech-table">' +
        '<thead><tr><th>Hisse</th><th class="num">Skor</th><th>Kurulum</th><th>Trend</th>' +
        '<th class="num">RSI</th><th class="num">Hacim</th><th class="num">ADX/DI</th>' +
        '<th class="num">ATR%</th><th class="num">SMA20</th><th class="num">R/R</th>' +
        '<th class="num">Stop</th><th class="num">Hedef</th></tr></thead><tbody>' +
        heldRows +
        '</tbody></table></div>'
      : '') +
    '<div class="tech-note">Bu tablo AI kararının gördüğü teknik özettir; yatırım tavsiyesi değildir. ' +
    'Veriler günlük mumlardan hesaplanır ve 10 dakika önbelleklenir. Skor bir olasılık değil, ' +
    'trend/momentum/hacim/risk uyumudur.</div>';

  const btn = document.getElementById('simTechRefresh');
  if (btn) btn.addEventListener('click', () => loadSimTechnicals(true));
}

function renderSimDecisions(s) {
  const el = document.getElementById('sim-decisions');
  if (!el) return;
  if (!s.decisions || !s.decisions.length) {
    el.innerHTML =
      '<div class="sim-empty"><b>Henüz AI kararı yok.</b><br>' +
      'İlk karar ' +
      escHtml(fmtSimSlot(s.nextRun ? s.nextRun.label : '')) +
      ' için planlandı. “Şimdi Karar Ver” ile elle de çalıştırabilirsiniz.</div>';
    return;
  }
  el.innerHTML = s.decisions
    .map((d) => {
      const actions = (d.actions || [])
        .map((a) => {
          const rejected = a.status !== 'executed';
          const sideLabel = a.side === 'sell' ? 'SAT' : 'AL';
          const qty = a.qty != null ? a.qty : a.requestedQty != null ? a.requestedQty : 0;
          return (
            '<div class="sim-action-row ' +
            (rejected ? 'rejected' : '') +
            '">' +
            '<span class="sim-side ' +
            (a.side === 'sell' ? 'sell' : 'buy') +
            '">' +
            sideLabel +
            '</span>' +
            '<b>' +
            escHtml(a.symbol) +
            '</b>' +
            '<span>' +
            nf0.format(qty) +
            ' adet</span>' +
            (a.price != null ? '<span>' + fmtPrice(a.price) + ' ₺</span>' : '') +
            (a.stop != null
              ? '<span class="sim-action-level">Stop ' + fmtPrice(a.stop) + ' ₺</span>'
              : '') +
            (a.target != null
              ? '<span class="sim-action-level">Hedef ' + fmtPrice(a.target) + ' ₺</span>'
              : '') +
            (a.realizedPnl != null
              ? '<span class="sim-pnl ' +
                cls(a.realizedPnl) +
                '">' +
                signedPrice(a.realizedPnl) +
                ' ₺</span>'
              : '') +
            '<span class="sim-action-status">' +
            (rejected ? 'reddedildi' : a.trimmed ? 'kısmi' : 'gerçekleşti') +
            '</span>' +
            '<span class="sim-reason">' +
            escHtml(a.reason || '') +
            (a.error ? ' · ' + escHtml(a.error) : '') +
            '</span>' +
            '</div>'
          );
        })
        .join('');
      return (
        '<div class="sim-decision ' +
        (d.status === 'error' ? 'error' : '') +
        '">' +
        '<div class="sim-decision-head">' +
        '<b>' +
        fmtSimDate(d.createdAt) +
        '</b>' +
        (d.provider || d.model
          ? '<span>' + escHtml((d.provider || '') + (d.model ? ' · ' + d.model : '')) + '</span>'
          : '') +
        (d.equity != null ? '<span>Varlık: ' + fmtPrice(d.equity) + ' ₺</span>' : '') +
        '</div>' +
        '<div class="sim-decision-summary">' +
        escHtml(d.summary || (d.status === 'error' ? 'Karar alınamadı.' : 'İşlem yok; bekle.')) +
        '</div>' +
        actions +
        (d.error ? '<div class="sim-decision-error">' + escHtml(d.error) + '</div>' : '') +
        '</div>'
      );
    })
    .join('');
}

function ticketRowsFor(decision) {
  return (decision.actions || [])
    .map((a, index) => ({ a, index }))
    .filter(({ a }) => {
      if (!a || !a.symbol || !state.bySymbol[a.symbol]) return false;
      const qty = Number(a.qty != null ? a.qty : a.requestedQty);
      if (!isFinite(qty) || qty <= 0) return false;
      return a.price != null && isFinite(Number(a.price));
    });
}

function semiCardBadge(a) {
  if (!a || a.status !== 'executed' || !a.semi) return '';
  if (isSemiReadyAction(a)) {
    return (
      '<span class="ticket-semi-badge ready">🤖 Yarı otomatik hazır · %' +
      Math.round(Number(a.semi.score) || 0) +
      '</span>'
    );
  }
  if (a.side === 'sell') {
    return '<span class="ticket-semi-badge manual">🔒 Manuel · satış</span>';
  }
  if (a.side === 'buy') {
    const blockers = Array.isArray(a.semi.blockers) ? a.semi.blockers : [];
    const first = blockers[0] || 'kriter dışı';
    const short = first.length > 52 ? first.slice(0, 50) + '…' : first;
    return (
      '<span class="ticket-semi-badge manual" title="' +
      escHtml(blockers.join(' | ')) +
      '">🔒 Manuel · ' +
      escHtml(short) +
      '</span>'
    );
  }
  return '';
}

function renderSemiChecks(semi) {
  if (!semi || !Array.isArray(semi.checks) || !semi.checks.length) return '';
  return (
    '<div class="semi-checks">' +
    semi.checks
      .map(
        (c) =>
          '<span class="semi-check ' +
          (c.pass ? 'pass' : 'fail') +
          '" title="' +
          escHtml(c.detail || '') +
          '">' +
          (c.pass ? '✓' : '✗') +
          ' ' +
          escHtml(c.label) +
          (c.detail ? ' <i>' + escHtml(c.detail) + '</i>' : '') +
          '</span>'
      )
      .join('') +
    '</div>'
  );
}

function ticketFieldValue(a, field) {
  const qty = ticketQty(a);
  const price = Number(a.price);
  const curItem = state.bySymbol[a.symbol] || {};
  const cur = curItem.price != null ? Number(curItem.price) : null;
  if (field === 'symbol') return String(a.symbol || '');
  if (field === 'qty') return isFinite(qty) ? String(Math.round(qty * 100) / 100) : '';
  if (field === 'price') return isFinite(price) ? price.toFixed(2).replace('.', ',') : '';
  if (field === 'side') return a.side === 'sell' ? 'SATIŞ' : 'ALIŞ';
  if (field === 'current') {
    return cur != null && isFinite(cur) ? cur.toFixed(2).replace('.', ',') : '';
  }
  return '';
}

function ticketFieldPreview(a, field) {
  if (field === 'side') return a.side === 'sell' ? 'SATIŞ · Limit' : 'ALIŞ · Limit';
  const v = ticketFieldValue(a, field);
  return v || '—';
}

function ticketFieldButtons(a, index, currentOpt) {
  const fields = [
    ['symbol', 'Sembol'],
    ['qty', 'Adet'],
    ['price', 'Limit fiyat'],
    ['side', 'Yön']
  ];
  let html = '<div class="ticket-copy-fields"><span class="muted">Alan kopyala:</span>';
  for (const [field, label] of fields) {
    html +=
      '<button class="btn ticket-field-btn" type="button" data-ticket-field="' +
      field +
      '" data-index="' +
      index +
      '" title="' +
      escHtml(label + ': ' + ticketFieldPreview(a, field)) +
      '">📋 ' +
      label +
      '</button>';
  }
  if (currentOpt) {
    html +=
      '<button class="btn ticket-field-btn ticket-field-current" type="button" data-ticket-field="current" data-index="' +
      index +
      '" title="Güncel fiyatı kopyala">📋 Güncel fiyat</button>';
  }
  html += '</div>';
  return html;
}

function ticketMarkBlock(d, a, index, mark, formTarget) {
  const qty = ticketQty(a);
  const price = Number(a.price);
  return (
    '<div class="ticket-mark-actions">' +
    '<button class="btn" type="button" data-ticket-mark="done" data-decision="' +
    escHtml(d.id) +
    '" data-index="' +
    index +
    '">✓ Aynen yapıldı</button>' +
    '<button class="btn" type="button" data-ticket-mark="different" data-decision="' +
    escHtml(d.id) +
    '" data-index="' +
    index +
    '" data-form-target="' +
    escHtml(formTarget) +
    '">≈ Farklı fiyat/adet</button>' +
    '<button class="btn" type="button" data-ticket-mark="skipped" data-decision="' +
    escHtml(d.id) +
    '" data-index="' +
    index +
    '">✗ Yapılmadı</button>' +
    (mark
      ? '<button class="btn" type="button" data-ticket-mark="pending" data-decision="' +
        escHtml(d.id) +
        '" data-index="' +
        index +
        '">Sıfırla</button>'
      : '') +
    '</div>' +
    '<div class="ticket-mark-form" data-ticket-form="' +
    escHtml(formTarget) +
    '" style="display:none;">' +
    '<label>Gerçek fiyat<input type="number" step="any" min="0" data-ticket-price value="' +
    (mark && mark.actualPrice != null ? mark.actualPrice : price) +
    '"></label>' +
    '<label>Gerçek adet<input type="number" step="any" min="0" data-ticket-qty value="' +
    (mark && mark.actualQty != null ? mark.actualQty : qty) +
    '"></label>' +
    '<label>Not<input type="text" maxlength="120" data-ticket-note value="' +
    escHtml(mark && mark.note ? mark.note : '') +
    '"></label>' +
    '<button class="btn btn-ai" type="button" data-ticket-save="1" data-decision="' +
    escHtml(d.id) +
    '" data-index="' +
    index +
    '">Kaydet</button>' +
    '<button class="btn" type="button" data-ticket-cancel="1" data-index="' +
    index +
    '">Vazgeç</button>' +
    '</div>'
  );
}

function renderSimTickets(s) {
  const el = document.getElementById('sim-tickets');
  if (!el) return;

  const decisions = (s.decisions || [])
    .map((d) => ({ d, rows: ticketRowsFor(d) }))
    .filter((x) => x.rows.length);

  if (!decisions.length) {
    const latest = s.decisions && s.decisions[0];
    if (latest && latest.status === 'error') {
      el.innerHTML =
        '<div class="sim-empty"><b>Son karar alınamadı.</b><br>' +
        escHtml(latest.error || 'Bilinmeyen hata') +
        '</div>';
    } else {
      el.innerHTML =
        '<div class="sim-empty"><b>Henüz geçerli emir fişi yok.</b><br>' +
        'AI karar ürettiğinde burada Midas için kopyalanabilir fişler oluşur.<br>' +
        'Sıradaki karar: ' +
        escHtml(fmtSimSlot(s.nextRun ? s.nextRun.label : '')) +
        '</div>';
    }
    return;
  }

  let selected = decisions.find((x) => x.d.id === state.ticketDecisionId);
  if (!selected) {
    selected = decisions[0];
    state.ticketDecisionId = selected.d.id;
  }
  const d = selected.d;
  const rows = selected.rows;
  const marks = new Map(
    (s.ticketMarks || []).map((m) => [m.decisionId + ':' + m.actionIndex, m])
  );

  const counts = { done: 0, skipped: 0, different: 0, pending: 0 };
  for (const { index } of rows) {
    const mark = marks.get(d.id + ':' + index);
    counts[mark ? mark.status : 'pending']++;
  }

  const eligibleRows = rows.filter(({ a }) => isSemiReadyAction(a));
  const pendingEligible = eligibleRows.filter(
    ({ index }) => !marks.get(d.id + ':' + index)
  );
  const focusRow = pendingEligible[0] || null;
  const eligibleMarked = eligibleRows.length - pendingEligible.length;

  const options = decisions
    .map(({ d: x, rows: r }) => {
      const ready = r.filter(({ a }) => isSemiReadyAction(a)).length;
      return (
        '<option value="' +
        escHtml(x.id) +
        '"' +
        (x.id === d.id ? ' selected' : '') +
        '>' +
        escHtml(fmtSimDate(x.createdAt)) +
        ' · ' +
        r.length +
        ' işlem' +
        (ready ? ' · ' + ready + ' hazır' : '') +
        '</option>'
      );
    })
    .join('');

  const texts = rows.map(({ a }) => buildTicketText(a, d));

  const notifySupported = typeof Notification !== 'undefined';
  const permission = notifySupported ? Notification.permission : 'unsupported';
  const notifyLabel =
    permission === 'granted'
      ? '🔔 Bildirim açık'
      : permission === 'denied'
      ? '🔔 Bildirim kapalı'
      : permission === 'unsupported'
      ? '🔔 Bildirim yok'
      : '🔔 Bildirim izni';
  const remindOn = state.ticketReminderEnabled !== false;

  let focusHtml = '';
  if (!eligibleRows.length) {
    focusHtml =
      '<div class="semi-panel">' +
      '<div class="semi-panel-head"><div><b>🤖 Yarı otomatik emir akışı</b>' +
      '<span class="muted">Yalnızca yüksek güvenli, düşüş riski düşük alımlar.</span></div></div>' +
      '<div class="semi-empty">Bu kararda yarı otomatik kapsama uygun alım yok. ' +
      'Tüm fişler manuel onaylıdır; nedeni kartlardaki “Manuel” etiketinde yazar.</div>' +
      '</div>';
  } else if (!focusRow) {
    focusHtml =
      '<div class="semi-panel">' +
      '<div class="semi-panel-head"><div><b>🤖 Yarı otomatik emir akışı</b>' +
      '<span class="muted">Yalnızca yüksek güvenli, düşüş riski düşük alımlar.</span></div>' +
      '<span class="semi-progress">' +
      eligibleMarked +
      '/' +
      eligibleRows.length +
      ' tamamlandı</span></div>' +
      '<div class="semi-done">✓ Bu karardaki yarı otomatik fişler tamamlandı.</div>' +
      '</div>';
  } else {
    const { a, index } = focusRow;
    const semi = a.semi || {};
    const qty = ticketQty(a);
    const price = Number(a.price);
    const curItem = state.bySymbol[a.symbol] || {};
    const cur = curItem.price != null ? Number(curItem.price) : null;
    const diffPct = cur != null && price > 0 ? ((cur - price) / price) * 100 : null;
    const stale = diffPct != null && Math.abs(diffPct) >= 2;
    const staleKey = d.id + ':' + index;
    if (stale && !state.ticketStaleBeeped.has(staleKey)) {
      state.ticketStaleBeeped.add(staleKey);
      playTicketBeep();
    }
    const curText = cur == null ? '—' : fmtPrice(cur) + ' ₺';
    const diffText =
      diffPct == null
        ? '—'
        : (diffPct > 0 ? '+' : '') + nf2.format(diffPct) + '%';
    const diffCls =
      diffPct == null || diffPct === 0 ? '' : diffPct > 0 ? 'up' : 'down';
    const queueNo = eligibleRows.findIndex((r) => r.index === index) + 1;
    const chanceLabel = (v) =>
      v == null || !isFinite(Number(v)) ? '—' : '%' + Math.round(Number(v));
    const newsLabel =
      semi.newsRisk === 'low'
        ? 'düşük'
        : semi.newsRisk === 'medium'
        ? 'orta'
        : semi.newsRisk === 'high'
        ? 'yüksek'
        : '—';
    const staleWarn = stale
      ? '<div class="ticket-price-warn">⚠ Güncel fiyat karar fiyatından %' +
        nf2.format(diffPct) +
        ' farklı. Sinyal eskiyebilir; limit fiyatı güncel piyasaya göre güncelleyin. ' +
        (cur != null
          ? '<button class="btn ticket-field-btn" type="button" data-ticket-field="current" data-index="' +
            index +
            '">📋 Güncel fiyatı kopyala</button>'
          : '') +
        '</div>'
      : '';
    const passCount = Array.isArray(semi.checks)
      ? semi.checks.filter((c) => c.pass).length
      : 0;
    const totalChecks = Array.isArray(semi.checks) ? semi.checks.length : 0;
    focusHtml =
      '<div class="semi-panel">' +
      '<div class="semi-panel-head">' +
      '<div><b>🤖 Yarı otomatik emir akışı</b>' +
      '<span class="muted">Sadece yüksek güvenli, düşüş riski düşük alımlar. Son onay Midas’ta sizde.</span></div>' +
      '<span class="semi-progress">Sıradaki: ' +
      queueNo +
      '/' +
      eligibleRows.length +
      ' · kalan ' +
      pendingEligible.length +
      '</span>' +
      '</div>' +
      '<div class="semi-card">' +
      '<div class="ticket-head">' +
      '<span class="sim-side buy">ALIŞ</span>' +
      '<b>' +
      escHtml(a.symbol) +
      '</b>' +
      '<span class="ticket-semi-badge ready">🤖 Kriter skoru %' +
      Math.round(Number(semi.score) || 0) +
      '</span>' +
      '<span class="muted">' +
      fmtSimDate(d.createdAt) +
      '</span>' +
      '</div>' +
      '<div class="ticket-grid semi-grid">' +
      '<span>Adet<b>' +
      nf0.format(qty) +
      '</b></span>' +
      '<span>Karar fiyatı<b>' +
      fmtPrice(price) +
      ' ₺</b></span>' +
      '<span>Güncel<b>' +
      curText +
      '</b></span>' +
      '<span>Fark<b class="' +
      diffCls +
      '">' +
      diffText +
      '</b></span>' +
      '<span>Stop<b>' +
      (a.stop == null ? '—' : fmtPrice(a.stop) + ' ₺') +
      '</b></span>' +
      '<span>Hedef<b>' +
      (a.target == null ? '—' : fmtPrice(a.target) + ' ₺') +
      '</b></span>' +
      '<span>AI güven<b>' +
      (a.confidence == null ? '—' : '%' + a.confidence) +
      '</b></span>' +
      '<span>Risk/ödül<b>' +
      (semi.rr == null ? '—' : nf2.format(semi.rr)) +
      '</b></span>' +
      '<span>Yükseliş olasılığı<b>' +
      chanceLabel(semi.upProb) +
      (semi.probabilitySource === 'teknik'
        ? ' <i class="muted">(teknik)</i>'
        : '') +
      '</b></span>' +
      '<span>Düşüş olasılığı<b>' +
      chanceLabel(semi.downProb) +
      '</b></span>' +
      '<span>Haber riski<b>' +
      escHtml(newsLabel) +
      '</b></span>' +
      '<span>Teknik skor<b>' +
      (semi.techScore == null ? '—' : semi.techScore) +
      '</b></span>' +
      '</div>' +
      '<div class="ticket-reason"><b>Gerekçe:</b> ' +
      escHtml(a.reason || 'Belirtilmedi.') +
      (a.newsNote
        ? ' <span class="muted">Haber: ' + escHtml(a.newsNote) + '</span>'
        : '') +
      '</div>' +
      staleWarn +
      (semi.newsHits && semi.newsHits.length
        ? '<div class="ticket-price-warn">Olumsuz haber başlığı: ' +
          escHtml(semi.newsHits.join(' · ')) +
          '</div>'
        : '') +
      '<div class="semi-checks-title">Güvenlik kriterleri (' +
      passCount +
      '/' +
      totalChecks +
      ')</div>' +
      renderSemiChecks(semi) +
      '<div class="ticket-actions semi-actions">' +
      '<button class="btn btn-ai" type="button" data-ticket-prep="' +
      index +
      '" data-decision="' +
      escHtml(d.id) +
      '">🚀 Midas’ı aç + kopyala</button>' +
      '<button class="btn" type="button" data-ticket-copy="' +
      index +
      '">📋 Fişi kopyala</button>' +
      '<a class="btn ticket-open" href="https://atlas.getmidas.com/" target="_blank" rel="noopener">Midas’ı aç ↗</a>' +
      '</div>' +
      ticketFieldButtons(a, index, stale && cur != null) +
      ticketMarkBlock(d, a, index, marks.get(d.id + ':' + index), 'focus-' + index) +
      '</div>' +
      '</div>';
  }

  const cards = rows
    .map(({ a, index }) => {
      const qty = ticketQty(a);
      const price = Number(a.price);
      const curItem = state.bySymbol[a.symbol] || {};
      const cur = curItem.price != null ? Number(curItem.price) : null;
      const diffPct =
        cur != null && price > 0 ? ((cur - price) / price) * 100 : null;
      const stale = diffPct != null && Math.abs(diffPct) >= 2;
      const staleHtml = stale
        ? '<div class="ticket-price-warn">Güncel fiyat karar fiyatından %' +
          nf2.format(diffPct) +
          ' farklı. Sinyal eskiyebilir; emri güncel fiyata göre değerlendirin.' +
          (cur != null
            ? ' <button class="btn ticket-field-btn" type="button" data-ticket-field="current" data-index="' +
              index +
              '">📋 Güncel fiyatı kopyala</button>'
            : '') +
          '</div>'
        : '';
      const mark = marks.get(d.id + ':' + index);
      const statusText =
        a.status === 'executed'
          ? 'sanal: gerçekleşti'
          : 'sanal: reddedildi' + (a.error ? ' · ' + a.error : '');
      let markBadge = '';
      let actualLine = '';
      if (mark) {
        const label =
          mark.status === 'done'
            ? '✓ Aynen yapıldı'
            : mark.status === 'different'
            ? '≈ Farklı fiyat/adet'
            : '✗ Yapılmadı';
        markBadge =
          '<span class="ticket-mark ' + mark.status + '">' + label + '</span>';
        if (mark.status === 'different' || mark.status === 'done') {
          if (mark.actualPrice != null || mark.actualQty != null) {
            actualLine =
              '<div class="ticket-actual">Gerçekleşen: ' +
              (mark.actualQty != null ? nf0.format(mark.actualQty) + ' adet' : '—') +
              ' · ' +
              (mark.actualPrice != null ? fmtPrice(mark.actualPrice) + ' ₺' : '—') +
              (mark.note ? ' · ' + escHtml(mark.note) : '') +
              '</div>';
          }
        }
      }
      return (
        '<div class="ticket-card">' +
        '<div class="ticket-head">' +
        '<span class="sim-side ' +
        (a.side === 'sell' ? 'sell' : 'buy') +
        '">' +
        (a.side === 'sell' ? 'SATIŞ' : 'ALIŞ') +
        '</span>' +
        '<b>' +
        escHtml(a.symbol) +
        '</b>' +
        '<span class="ticket-status">' +
        escHtml(statusText) +
        '</span>' +
        semiCardBadge(a) +
        markBadge +
        '<span class="muted">' +
        fmtSimDate(d.createdAt) +
        '</span>' +
        '</div>' +
        '<div class="ticket-grid">' +
        '<span>Adet<b>' +
        nf0.format(qty) +
        '</b></span>' +
        '<span>Karar fiyatı<b>' +
        fmtPrice(price) +
        ' ₺</b></span>' +
        '<span>Güncel<b>' +
        (cur == null ? '—' : fmtPrice(cur) + ' ₺') +
        '</b></span>' +
        '<span>Tutar<b>' +
        fmtPrice(qty * price) +
        ' ₺</b></span>' +
        (a.stop != null || a.target != null
          ? '<span>Stop<b>' +
            (a.stop == null ? '—' : fmtPrice(a.stop) + ' ₺') +
            '</b></span>' +
            '<span>Hedef<b>' +
            (a.target == null ? '—' : fmtPrice(a.target) + ' ₺') +
            '</b></span>'
          : '') +
        '</div>' +
        '<div class="ticket-reason">' +
        escHtml(a.reason || 'Gerekçe belirtilmedi.') +
        '</div>' +
        staleHtml +
        actualLine +
        '<div class="ticket-actions">' +
        '<button class="btn" type="button" data-ticket-copy="' +
        index +
        '">📋 Fişi kopyala</button>' +
        '<button class="btn" type="button" data-ticket-prep="' +
        index +
        '" data-decision="' +
        escHtml(d.id) +
        '">🚀 Midas’ı aç + kopyala</button>' +
        '<a class="btn ticket-open" href="https://atlas.getmidas.com/" target="_blank" rel="noopener">Midas’ı aç ↗</a>' +
        '</div>' +
        ticketFieldButtons(a, index, stale && cur != null) +
        ticketMarkBlock(d, a, index, mark, String(index)) +
        '</div>'
      );
    })
    .join('');

  el.innerHTML =
    '<div class="ticket-header">' +
    '<div><b>Emir Fişleri</b><span class="muted">Yarı otomatik hazır fişler önce gelir; yaptığınız/yapmadığınız fişleri işaretleyin.</span></div>' +
    '<span class="ticket-header-actions">' +
    '<button id="simTicketNotifyBtn" class="btn btn-small" type="button">' +
    escHtml(notifyLabel) +
    '</button>' +
    '<button id="simTicketRemindBtn" class="btn btn-small" type="button">' +
    (remindOn ? '⏰ Hatırlatma açık' : '⏰ Hatırlatma kapalı') +
    '</button>' +
    '<button id="simCopyAllTickets" class="btn" type="button">📋 Tümünü kopyala</button>' +
    '</span>' +
    '</div>' +
    focusHtml +
    '<div class="ticket-select-row">' +
    '<label>Karar<select id="simTicketDecision">' +
    options +
    '</select></label>' +
    '<button id="simTicketLatest" class="btn btn-small" type="button">En son</button>' +
    '<span class="ticket-summary">' +
    counts.done +
    ' aynen · ' +
    counts.different +
    ' farklı · ' +
    counts.skipped +
    ' yapılmadı · ' +
    counts.pending +
    ' bekliyor</span>' +
    '</div>' +
    '<div class="ticket-warning">Bu fişler yalnızca <b>manuel emir</b> içindir; Midas API’si, otomatik giriş veya otomatik emir kullanılmaz. <b>Yarı otomatik hazır</b> fişler yalnızca güvenlik kriterlerini geçen alımlardır; kopyalama bu uygulamada yapılır, Midas’ta alanları siz yapıştırır ve emri siz onaylarsınız. Diğer fişler manuel onaylıdır. Yatırım tavsiyesi değildir.</div>' +
    '<div class="ticket-list">' +
    cards +
    '</div>' +
    '<div class="ticket-note">İşaretler yalnızca takip amaçlıdır; sanal portföyü değiştirmez. “Midas’ı aç” Atlas’ı yeni sekmede açar. Yatırım tavsiyesi değildir.</div>';

  el.querySelectorAll('[data-ticket-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const rowNo = rows.findIndex((r) => r.index === Number(btn.dataset.ticketCopy));
      if (rowNo < 0) return;
      const ok = await copyToClipboard(texts[rowNo]);
      flashTicketButton(btn, ok);
      if (!ok) showManualCopy(el, texts[rowNo]);
    });
  });

  el.querySelectorAll('[data-ticket-prep]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const rowNo = rows.findIndex((r) => r.index === Number(btn.dataset.ticketPrep));
      if (rowNo < 0) return;
      try {
        window.open('https://atlas.getmidas.com/', '_blank', 'noopener');
      } catch (_) {
        /* tarayici engellerse baglanti butonu yine var */
      }
      const ok = await copyToClipboard(texts[rowNo]);
      flashTicketButton(btn, ok);
      if (!ok) showManualCopy(el, texts[rowNo]);
    });
  });

  el.querySelectorAll('[data-ticket-field]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const row = rows.find((r) => r.index === Number(btn.dataset.index));
      if (!row) return;
      const value = ticketFieldValue(row.a, btn.dataset.ticketField);
      if (!value) {
        flashTicketButton(btn, false);
        return;
      }
      const ok = await copyToClipboard(value);
      flashTicketButton(btn, ok);
      if (!ok) showManualCopy(el, value);
    });
  });

  const allBtn = document.getElementById('simCopyAllTickets');
  if (allBtn) {
    allBtn.addEventListener('click', async () => {
      const text = texts.join('\n\n---\n\n');
      const ok = await copyToClipboard(text);
      flashTicketButton(allBtn, ok);
      if (!ok) showManualCopy(el, text);
    });
  }

  const notifyBtn = document.getElementById('simTicketNotifyBtn');
  if (notifyBtn) {
    notifyBtn.addEventListener('click', async () => {
      if (typeof Notification === 'undefined') {
        alert('Bu tarayıcı masaüstü bildirimi desteklemiyor.');
        return;
      }
      if (Notification.permission === 'granted') {
        alert('Masaüstü bildirimleri açık.');
        return;
      }
      if (Notification.permission === 'denied') {
        alert(
          'Bildirim izni tarayıcı ayarlarında engellenmiş. Adres çubuğundaki site ayarlarından izin verebilirsiniz.'
        );
        return;
      }
      try {
        const perm = await Notification.requestPermission();
        if (perm === 'granted') playTicketBeep();
      } catch (_) {
        /* yoksay */
      }
      renderSim();
    });
  }

  const remindBtn = document.getElementById('simTicketRemindBtn');
  if (remindBtn) {
    remindBtn.addEventListener('click', () => {
      state.ticketReminderEnabled = !(state.ticketReminderEnabled !== false);
      try {
        localStorage.setItem(
          TICKET_REMINDER_KEY,
          state.ticketReminderEnabled ? '1' : '0'
        );
      } catch (_) {
        /* yoksay */
      }
      renderSim();
    });
  }

  const select = document.getElementById('simTicketDecision');
  if (select) {
    select.addEventListener('change', () => {
      state.ticketDecisionId = select.value;
      renderSim();
    });
  }

  const latestBtn = document.getElementById('simTicketLatest');
  if (latestBtn) {
    latestBtn.addEventListener('click', () => {
      state.ticketDecisionId = decisions[0].d.id;
      renderSim();
    });
  }

  el.querySelectorAll('[data-ticket-mark]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const status = btn.dataset.ticketMark;
      const decisionId = btn.dataset.decision;
      const index = Number(btn.dataset.index);
      if (status === 'different') {
        const target = btn.dataset.formTarget || String(index);
        const form = el.querySelector('[data-ticket-form="' + target + '"]');
        if (form) {
          form.style.display =
            form.style.display === 'none' || !form.style.display ? 'flex' : 'none';
        }
        return;
      }
      const row = rows.find((r) => r.index === index);
      if (!row) return;
      const qty = ticketQty(row.a);
      const price = Number(row.a.price);
      saveTicketMark(decisionId, index, {
        status,
        actualPrice: status === 'done' ? price : null,
        actualQty: status === 'done' ? qty : null
      });
    });
  });

  el.querySelectorAll('[data-ticket-save]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const form = btn.closest('.ticket-mark-form');
      if (!form) return;
      const priceInput = form.querySelector('[data-ticket-price]');
      const qtyInput = form.querySelector('[data-ticket-qty]');
      const noteInput = form.querySelector('[data-ticket-note]');
      const price = Number(priceInput ? priceInput.value : 0);
      const qty = Number(qtyInput ? qtyInput.value : 0);
      if (!isFinite(price) || price <= 0 || !isFinite(qty) || qty <= 0) {
        alert('Gerçek fiyat ve adet sıfırdan büyük olmalı.');
        return;
      }
      saveTicketMark(btn.dataset.decision, Number(btn.dataset.index), {
        status: 'different',
        actualPrice: price,
        actualQty: qty,
        note: noteInput ? noteInput.value : ''
      });
    });
  });

  el.querySelectorAll('[data-ticket-cancel]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const form = btn.closest('.ticket-mark-form');
      if (form) form.style.display = 'none';
    });
  });
}

async function saveTicketMark(decisionId, actionIndex, payload) {
  try {
    const res = await fetch('/api/sim/ticket', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(Object.assign({ decisionId, actionIndex }, payload))
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Fiş durumu kaydedilemedi');
    if (Array.isArray(data.ticketMarks)) state.sim.ticketMarks = data.ticketMarks;
    renderSim();
  } catch (e) {
    alert('Fiş durumu kaydedilemedi: ' + e.message);
  }
}

function buildTicketText(a, d) {
  const side = a.side === 'sell' ? 'SATIŞ' : 'ALIŞ';
  const qty = Number(a.qty != null ? a.qty : a.requestedQty);
  const price = Number(a.price);
  const curItem = state.bySymbol[a.symbol] || {};
  const cur = curItem.price != null ? Number(curItem.price) : null;
  const lines = [
    'MİDAS EMİR FİŞİ',
    'Zaman: ' + fmtSimDate(d.createdAt),
    'İşlem: ' + side,
    'Hisse: ' + a.symbol,
    'Adet: ' + nf0.format(qty),
    'Emir tipi: Limit (önerilen) veya Piyasa',
    'Önerilen limit: ' + fmtPrice(price) + ' TL',
    'Tutar: ' + fmtPrice(qty * price) + ' TL',
    'Gerekçe: ' + (a.reason || '—')
  ];
  if (a.stop != null) lines.push('Stop: ' + fmtPrice(a.stop) + ' TL');
  if (a.target != null) lines.push('Hedef: ' + fmtPrice(a.target) + ' TL');
  if (cur != null) lines.push('Güncel fiyat (bilgi): ' + fmtPrice(cur) + ' TL');
  lines.push('');
  lines.push('Not: AI Portföy sanal kararıdır; Midas’ta manuel onaylayın.');
  lines.push('Sanal portföydeki adet/nakit gerçek Midas hesabınızdan farklı olabilir.');
  lines.push('Yatırım tavsiyesi değildir.');
  return lines.join('\n');
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {
    /* fallback */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (_) {
    return false;
  }
}

function flashTicketButton(btn, ok) {
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = ok ? '✓ Kopyalandı' : 'Kopyalanamadı';
  setTimeout(() => {
    btn.disabled = false;
    btn.textContent = old;
  }, 1400);
}

function showManualCopy(container, text) {
  let wrap = document.getElementById('simManualCopyWrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'simManualCopyWrap';
    wrap.className = 'sim-manual-copy-wrap';
    wrap.innerHTML =
      '<div class="sim-manual-copy-hint">Otomatik kopyalama tarayıcı tarafından engellendi. Metin seçildi; <b>Ctrl + C</b> ile kopyalayın.</div>' +
      '<textarea id="simManualCopy" class="sim-manual-copy" readonly></textarea>';
    const list = container.querySelector('.ticket-list');
    if (list) container.insertBefore(wrap, list);
    else container.appendChild(wrap);
  }
  wrap.style.display = 'block';
  const ta = document.getElementById('simManualCopy');
  if (!ta) return;
  ta.value = text;
  ta.focus();
  ta.select();
  ta.scrollTop = 0;
  wrap.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function renderSimWeeks(s) {
  const el = document.getElementById('sim-weeks');
  if (!el) return;
  const current = s.currentWeek || {};
  const currentCard =
    '<div class="sim-week-current">' +
    '<span>Bu hafta: <b>' +
    fmtSimWeekRange(current.weekStart) +
    '</b></span>' +
    '<span>Başlangıç: <b>' +
    (current.startEquity == null ? '—' : fmtPrice(current.startEquity) + ' ₺') +
    '</b></span>' +
    '<span>Güncel: <b>' +
    fmtPrice(s.equity) +
    ' ₺</b></span>' +
    '<span>K/Z: <b class="' +
    cls(current.pnl) +
    '">' +
    signedPrice(current.pnl) +
    ' ₺ (' +
    fmtPct(current.pnlPct) +
    ')</b></span>' +
    '<span>İşlem: <b>' +
    nf0.format(current.tradesCount || 0) +
    '</b></span>' +
    '</div>';

  if (!s.weeks || !s.weeks.length) {
    el.innerHTML =
      currentCard +
      '<div class="sim-empty">Haftalık kayıt hafta başında oluşur. Cuma 18:30’da rapor kapanır; pozisyonlar devam eder.</div>';
    return;
  }

  const rows = s.weeks
    .map((w) => {
      const isOpen = w.status !== 'closed';
      const end = isOpen ? s.equity : w.endEquity;
      const pnl = end != null && w.startEquity != null ? end - w.startEquity : null;
      const pct =
        pnl != null && w.startEquity > 0 ? (pnl / w.startEquity) * 100 : null;
      return (
        '<tr>' +
        '<td>' +
        fmtSimWeekRange(w.weekStart) +
        (isOpen ? ' <small class="muted">(açık)</small>' : '') +
        '</td>' +
        '<td class="num">' +
        fmtPrice(w.startEquity) +
        ' ₺</td>' +
        '<td class="num">' +
        (end == null ? '—' : fmtPrice(end) + ' ₺') +
        '</td>' +
        '<td class="num sim-pnl ' +
        cls(pnl) +
        '">' +
        (pnl == null ? '—' : signedPrice(pnl) + ' ₺') +
        '</td>' +
        '<td class="num sim-pnl ' +
        cls(pnl) +
        '">' +
        fmtPct(pct) +
        '</td>' +
        '<td class="num">' +
        nf0.format(w.tradesCount || 0) +
        '</td>' +
        '</tr>'
      );
    })
    .join('');

  el.innerHTML =
    currentCard +
    '<div class="sim-table-wrap"><table class="sim-table">' +
    '<thead><tr><th>Hafta</th><th class="num">Başlangıç</th><th class="num">Kapanış / Güncel</th>' +
    '<th class="num">K/Z</th><th class="num">%</th><th class="num">İşlem</th></tr></thead><tbody>' +
    rows +
    '</tbody></table></div>' +
    '<div class="sim-disclaimer">Haftalık K/Z, hafta başı varlık değerine göre hesaplanır. ' +
    'Pozisyonlar Cuma kapanışında satılmaz; ertesi hafta taşınır.</div>';
}

function renderSimControls(s) {
  const el = document.getElementById('simControls');
  if (!el) return;
  if (!s.started) {
    el.innerHTML = '';
    return;
  }
  const interval = Number(s.intervalMin) || 60;
  const intervalOptions = [
    [15, '15 dakika'],
    [30, '30 dakika'],
    [60, '1 saat'],
    [120, '2 saat'],
    [240, '4 saat']
  ]
    .map(
      ([value, label]) =>
        '<option value="' +
        value +
        '"' +
        (value === interval ? ' selected' : '') +
        '>' +
        label +
        '</option>'
    )
    .join('');

  el.innerHTML =
    '<div class="sim-settings-row">' +
    '<label class="sim-setting">Karar sıklığı<select id="simInterval">' +
    intervalOptions +
    '</select></label>' +
    '<span class="sim-budget-info">Başlangıç bütçesi: <b>' +
    fmtPrice(s.initialCash) +
    ' ₺</b></span>' +
    '<button id="simResetBtn" class="btn" type="button">Yeni Simülasyon</button>' +
    '</div>' +
    '<div class="sim-actions" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">' +
    '<button id="simToggleBtn" class="btn" type="button">' +
    (s.enabled ? '⏸ Duraklat' : '▶ Devam Et') +
    '</button>' +
    '<button id="simRunBtn" class="btn btn-ai" type="button">⚡ Şimdi Karar Ver</button>' +
    '</div>' +
    '<span class="muted" style="display:block;margin-top:6px;">Otomatik: iş günleri 10:05–17:55, seçilen sıklıkta · Cuma 18:30 haftalık rapor · sıklaştıkça AI kotası artar</span>';

  const toggle = document.getElementById('simToggleBtn');
  const run = document.getElementById('simRunBtn');
  const intervalSelect = document.getElementById('simInterval');
  const reset = document.getElementById('simResetBtn');
  if (toggle) toggle.addEventListener('click', simToggle);
  if (run) run.addEventListener('click', simRunNow);
  if (intervalSelect) {
    intervalSelect.addEventListener('change', () =>
      simSetInterval(Number(intervalSelect.value))
    );
  }
  if (reset) reset.addEventListener('click', simReset);
}

async function simSetInterval(intervalMin) {
  const s = state.sim;
  if (!s) return;
  try {
    const res = await fetch('/api/sim/settings', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ intervalMin })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Karar sıklığı güncellenemedi');
    state.sim = data.state || state.sim;
    renderSim();
  } catch (e) {
    alert('Karar sıklığı güncellenemedi: ' + e.message);
    renderSim();
  }
}

async function simReset() {
  const s = state.sim;
  if (!s) return;
  const current = Math.round(Number(s.initialCash) || 5000);
  const input = window.prompt(
    'Yeni başlangıç bütçesi (tam sayı TL, 1.000–1.000.000):',
    String(current)
  );
  if (input == null) return;
  const cash = Number(String(input).replace(/[^\d]/g, ''));
  if (!isFinite(cash) || cash < 1000 || cash > 1000000) {
    alert('Bütçe 1.000 ile 1.000.000 TL arasında olmalı.');
    return;
  }
  const ok = window.confirm(
    'Mevcut sanal portföy, tüm işlemler ve haftalık geçmiş silinecek.\n\n' +
      nf2.format(cash) +
      ' ₺ ile yeni simülasyon başlatılsın mı?'
  );
  if (!ok) return;
  try {
    const res = await fetch('/api/sim/reset', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ initialCash: cash, intervalMin: s.intervalMin })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Simülasyon sıfırlanamadı');
    state.sim = data.state || state.sim;
    state.simTechnicals = null;
    updateSimBadge();
    renderSim();
  } catch (e) {
    alert('Yeni simülasyon başlatılamadı: ' + e.message);
  }
}

async function simStart() {
  const btn = document.getElementById('simStartBtn');
  const budgetInput = document.getElementById('simBudget');
  const cash = Number(budgetInput ? budgetInput.value : 5000);
  if (!isFinite(cash) || cash < 1000 || cash > 1000000) {
    alert('Başlangıç bütçesi 1.000 ile 1.000.000 TL arasında olmalı.');
    return;
  }
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Başlatılıyor…';
  }
  try {
    const res = await fetch('/api/sim/start', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ initialCash: cash })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Simülasyon başlatılamadı');
    state.sim = data.state || data;
    updateSimBadge();
    renderSim();
  } catch (e) {
    alert('Simülasyon başlatılamadı: ' + e.message);
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Simülasyonu Başlat';
    }
  }
}

async function simToggle() {
  const s = state.sim;
  if (!s) return;
  const btn = document.getElementById('simToggleBtn');
  if (btn) btn.disabled = true;
  try {
    const res = await fetch('/api/sim/toggle', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ enabled: !s.enabled })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Durum değiştirilemedi');
    state.sim = data.state || state.sim;
    updateSimBadge();
    renderSim();
  } catch (e) {
    alert('İşlem başarısız: ' + e.message);
    if (btn) btn.disabled = false;
  }
}

async function simRunNow() {
  if (!confirm('AI şimdi karar verecek ve API kotanızdan kullanacak. Devam?')) return;
  const btn = document.getElementById('simRunBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'AI karar veriyor…';
  }
  try {
    const res = await fetch('/api/sim/run', {
      method: 'POST',
      credentials: 'same-origin',
      headers: aiHeaders({ 'Content-Type': 'application/json' }),
      body: '{}'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || data.error || 'AI kararı alınamadı');
    state.sim = data.state || state.sim;
    updateSimBadge();
    renderSim();
  } catch (e) {
    alert('AI kararı alınamadı: ' + e.message);
    if (btn && btn.isConnected) {
      btn.disabled = false;
      btn.textContent = '⚡ Şimdi Karar Ver';
    }
  }
}

/* ==================================================================
 *  Hesap / cihazlar arasi senkron
 * ================================================================== */

let accountPromptResolver = null;

function updateAccountState() {
  const btn = document.getElementById('accountBtn');
  const label = document.getElementById('accountLabel');
  if (!btn) return;
  btn.classList.toggle('logged', !!state.user);
  if (state.user) {
    if (label) label.textContent = 'Hesabım';
    btn.title = state.user.email || 'Hesabım';
  } else {
    if (label) label.textContent = state.authAvailable ? 'Giriş' : 'Hesap';
    btn.title = state.authAvailable
      ? 'Hesap / giriş'
      : 'Hesap özellikleri için Node.js 22.5+ gerekli';
  }
}

async function loadAuth() {
  try {
    const res = await fetch('/api/auth/me', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' }
    });
    if (res.status === 401) {
      state.user = null;
      state.authAvailable = true;
    } else if (res.status === 503) {
      state.user = null;
      state.authAvailable = false;
    } else if (res.ok) {
      const data = await res.json();
      state.user = data.user || null;
      state.authAvailable = data.accounts !== false;
    } else {
      state.user = null;
      state.authAvailable = false;
    }
  } catch (_) {
    state.user = null;
    state.authAvailable = false;
  }
  updateAccountState();
  return state.user;
}

function clearAccountMessages() {
  ['accountMessage', 'accountLoggedMessage'].forEach((id) => {
    const elMsg = document.getElementById(id);
    if (elMsg) {
      elMsg.style.display = 'none';
      elMsg.textContent = '';
    }
  });
}

function showAccountMessage(text, kind) {
  const elMsg = document.getElementById('accountMessage');
  if (!elMsg) return;
  elMsg.textContent = text;
  elMsg.className = 'ai-config-message ' + (kind === 'ok' ? 'ok' : 'err');
  elMsg.style.display = 'block';
}

function showAccountLoggedMessage(text, kind) {
  const elMsg = document.getElementById('accountLoggedMessage');
  if (!elMsg) return;
  elMsg.textContent = text;
  elMsg.className = 'ai-config-message ' + (kind === 'ok' ? 'ok' : 'err');
  elMsg.style.display = 'block';
}

function resetAccountPasswordForm() {
  const form = document.getElementById('accountPassForm');
  const msg = document.getElementById('accountPassMessage');
  if (form) form.style.display = 'none';
  ['accountCurrentPassword', 'accountNewPassword', 'accountNewPassword2'].forEach((id) => {
    const inp = document.getElementById(id);
    if (inp) inp.value = '';
  });
  if (msg) {
    msg.style.display = 'none';
    msg.textContent = '';
  }
}

function showAccountPassMessage(text, kind) {
  const elMsg = document.getElementById('accountPassMessage');
  if (!elMsg) return;
  elMsg.textContent = text;
  elMsg.className = 'ai-config-message ' + (kind === 'ok' ? 'ok' : 'err');
  elMsg.style.display = 'block';
}

async function changeAccountPassword() {
  const curEl = document.getElementById('accountCurrentPassword');
  const newEl = document.getElementById('accountNewPassword');
  const new2El = document.getElementById('accountNewPassword2');
  const currentPassword = curEl ? curEl.value : '';
  const newPassword = newEl ? newEl.value : '';
  const newPassword2 = new2El ? new2El.value : '';
  if (!currentPassword) {
    showAccountPassMessage('Mevcut şifrenizi girin.', 'err');
    return;
  }
  if (!newPassword || newPassword.length < 8) {
    showAccountPassMessage('Yeni şifre en az 8 karakter olmalı.', 'err');
    return;
  }
  if (newPassword !== newPassword2) {
    showAccountPassMessage('Yeni şifreler eşleşmiyor.', 'err');
    return;
  }
  if (currentPassword === newPassword) {
    showAccountPassMessage('Yeni şifre mevcut şifreyle aynı olamaz.', 'err');
    return;
  }
  const btn = document.getElementById('accountPassSave');
  if (btn) btn.disabled = true;
  try {
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Şifre güncellenemedi');
    resetAccountPasswordForm();
    showAccountLoggedMessage(
      'Şifre güncellendi. Diğer cihazlardaki oturumlar kapatıldı.',
      'ok'
    );
  } catch (e) {
    showAccountPassMessage(e.message || 'Şifre güncellenemedi', 'err');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function showAccountGuestView() {
  resetAccountPasswordForm();
  const guest = document.getElementById('accountGuest');
  const logged = document.getElementById('accountLogged');
  const unavailable = document.getElementById('accountUnavailable');
  if (guest) guest.style.display = 'flex';
  if (logged) logged.style.display = 'none';
  if (unavailable) unavailable.style.display = 'none';
}

function showAccountLoggedView() {
  resetAccountPasswordForm();
  const guest = document.getElementById('accountGuest');
  const logged = document.getElementById('accountLogged');
  const unavailable = document.getElementById('accountUnavailable');
  const email = document.getElementById('accountEmailShow');
  if (guest) guest.style.display = 'none';
  if (logged) logged.style.display = 'flex';
  if (unavailable) unavailable.style.display = 'none';
  if (email) email.textContent = state.user ? state.user.email : '';
  const prompt = document.getElementById('accountImportPrompt');
  if (prompt) prompt.style.display = 'none';
}

function setAccountMode(mode) {
  state.accountMode = mode === 'register' ? 'register' : 'login';
  document.querySelectorAll('.account-tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.mode === state.accountMode);
  });
  const wrap = document.getElementById('accountPassword2Wrap');
  const submit = document.getElementById('accountSubmit');
  const pass = document.getElementById('accountPassword');
  if (wrap) wrap.style.display = state.accountMode === 'register' ? 'block' : 'none';
  if (submit) submit.textContent = state.accountMode === 'register' ? 'Kayıt Ol' : 'Giriş Yap';
  if (pass) {
    pass.autocomplete = state.accountMode === 'register' ? 'new-password' : 'current-password';
  }
  clearAccountMessages();
}

function openAccountModal() {
  const modal = document.getElementById('accountModal');
  if (!modal) return;
  modal.classList.remove('hidden');
  clearAccountMessages();
  if (!state.authAvailable) {
    const guest = document.getElementById('accountGuest');
    const logged = document.getElementById('accountLogged');
    const unavailable = document.getElementById('accountUnavailable');
    if (guest) guest.style.display = 'none';
    if (logged) logged.style.display = 'none';
    if (unavailable) unavailable.style.display = 'flex';
    return;
  }
  if (state.user) {
    showAccountLoggedView();
  } else {
    showAccountGuestView();
    setAccountMode('login');
    const email = document.getElementById('accountEmail');
    const pass = document.getElementById('accountPassword');
    const pass2 = document.getElementById('accountPassword2');
    if (email) email.value = '';
    if (pass) pass.value = '';
    if (pass2) pass2.value = '';
  }
}

function closeAccountModal() {
  const modal = document.getElementById('accountModal');
  if (modal) modal.classList.add('hidden');
  resetAccountPasswordForm();
  if (accountPromptResolver) {
    const resolve = accountPromptResolver;
    accountPromptResolver = null;
    const prompt = document.getElementById('accountImportPrompt');
    if (prompt) prompt.style.display = 'none';
    resolve(false);
  }
}

function showAccountImportPrompt(localAssets) {
  return new Promise((resolve) => {
    accountPromptResolver = resolve;
    const prompt = document.getElementById('accountImportPrompt');
    const text = document.getElementById('accountImportText');
    if (text) {
      text.textContent =
        'Bu cihazda ' +
        localAssets.length +
        ' varlık var. Hesabınıza aktarılsın mı? Aynı kayıtlar tekrar eklenmez.';
    }
    if (prompt) prompt.style.display = 'flex';
  });
}

function resolveAccountImportPrompt(importNow) {
  const resolve = accountPromptResolver;
  accountPromptResolver = null;
  const prompt = document.getElementById('accountImportPrompt');
  if (prompt) prompt.style.display = 'none';
  if (resolve) resolve(!!importNow);
}

async function syncAccountData(promptImport) {
  if (!state.user) return;
  const localFav = new Set(state.favorites);
  const localAssets = Array.isArray(state.assets) ? state.assets.slice() : [];

  const [assetsRes, favRes] = await Promise.all([
    fetch('/api/assets', { credentials: 'same-origin', headers: { Accept: 'application/json' } }),
    fetch('/api/favorites', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
  ]);
  if (!assetsRes.ok || !favRes.ok) {
    throw new Error('Hesap verileri alınamadı');
  }
  const assetsData = await assetsRes.json();
  const favData = await favRes.json();
  const serverAssets = assetsData.assets || [];
  const serverFav = new Set(favData.favorites || []);

  const toAdd = [...localFav].filter((sym) => !serverFav.has(sym));
  if (toAdd.length) {
    await Promise.allSettled(
      toAdd.map((symbol) =>
        fetch('/api/favorites', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ symbol, favorite: true })
        })
      )
    );
    for (const sym of toAdd) serverFav.add(sym);
  }
  state.favorites = serverFav;
  saveFavs();

  if (promptImport && serverAssets.length === 0 && localAssets.length > 0) {
    const importNow = await showAccountImportPrompt(localAssets);
    if (importNow) {
      const res = await fetch('/api/assets/import', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ assets: localAssets })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Varlıklar aktarılamadı');
      state.assets = data.assets || [];
      showAccountLoggedMessage(
        (data.imported || 0) + ' varlık aktarıldı, ' + (data.skipped || 0) + ' kayıt atlandı.',
        'ok'
      );
    } else {
      state.assets = serverAssets;
    }
  } else {
    state.assets = serverAssets;
    if (promptImport && localAssets.length && serverAssets.length) {
      showAccountLoggedMessage(
        'Hesabınızda ' +
          serverAssets.length +
          ' varlık var. Bu cihazdaki ' +
          localAssets.length +
          ' varlığı aktarmak için aşağıdaki butonu kullanabilirsiniz.',
        'ok'
      );
    }
  }

  refreshAssetsUI();
  updateFavCount();
  document.querySelectorAll('.stock-row').forEach((row) => {
    const star = row.querySelector('.fav-star');
    if (star) star.classList.toggle('on', state.favorites.has(row.dataset.symbol));
  });
  if (state.favOnly) applyFilter();
  const msgEl = document.getElementById('accountLoggedMessage');
  if (msgEl && /senkronize ediliyor/i.test(msgEl.textContent || '')) {
    showAccountLoggedMessage(
      'Senkronizasyon tamamlandı: ' +
        state.assets.length +
        ' varlık, ' +
        state.favorites.size +
        ' favori.',
      'ok'
    );
  }
  pruneAiWatch();
  await loadAlertSettings();
  await loadNotifications();
  scheduleAiWatch();
  await loadAiConfig();
  loadSimState(true);
}

async function submitAccount() {
  if (!state.authAvailable) return;
  const email = (document.getElementById('accountEmail') || {}).value || '';
  const password = (document.getElementById('accountPassword') || {}).value || '';
  const password2 = (document.getElementById('accountPassword2') || {}).value || '';
  clearAccountMessages();
  if (!email.trim() || !password) {
    showAccountMessage('E-posta ve şifre gerekli.', 'err');
    return;
  }
  if (state.accountMode === 'register' && password !== password2) {
    showAccountMessage('Şifreler eşleşmiyor.', 'err');
    return;
  }
  if (state.accountMode === 'register' && password.length < 8) {
    showAccountMessage('Şifre en az 8 karakter olmalıdır.', 'err');
    return;
  }
  const btn = document.getElementById('accountSubmit');
  const orig = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = state.accountMode === 'register' ? 'Kayıt olunuyor…' : 'Giriş yapılıyor…';
  }
  try {
    const path = state.accountMode === 'register' ? '/api/auth/register' : '/api/auth/login';
    const res = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email: email.trim(), password })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'İşlem başarısız');
    state.user = data.user || null;
    state.authAvailable = true;
    updateAccountState();
    showAccountLoggedView();
    showAccountLoggedMessage('Giriş başarılı. Veriler senkronize ediliyor…', 'ok');
    await syncAccountData(true);
    const pass = document.getElementById('accountPassword');
    const pass2 = document.getElementById('accountPassword2');
    if (pass) pass.value = '';
    if (pass2) pass2.value = '';
  } catch (e) {
    if (state.user) showAccountLoggedMessage(e.message, 'err');
    else showAccountMessage(e.message, 'err');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = orig;
    }
  }
}

async function logoutAccount() {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      body: '{}'
    });
  } catch (_) {
    /* yoksay */
  }
  state.user = null;
  state.authAvailable = true;
  state.assets = JSON.parse(localStorage.getItem(ASSET_KEY) || '[]');
  state.favorites = new Set(JSON.parse(localStorage.getItem(FAV_KEY) || '[]'));
  refreshAssetsUI();
  updateFavCount();
  document.querySelectorAll('.stock-row').forEach((row) => {
    const star = row.querySelector('.fav-star');
    if (star) star.classList.toggle('on', state.favorites.has(row.dataset.symbol));
  });
  if (state.favOnly) applyFilter();
  await loadAiConfig();
  pruneAiWatch();
  await loadAlertSettings();
  await loadNotifications();
  scheduleAiWatch();
  state.sim = null;
  state.simTechnicals = null;
  updateSimBadge();
  renderSim();
  updateAccountState();
  closeAccountModal();
}

async function importLocalAssets() {
  const local = JSON.parse(localStorage.getItem(ASSET_KEY) || '[]');
  if (!Array.isArray(local) || !local.length) {
    showAccountLoggedMessage('Bu cihazda aktarılacak varlık yok.', 'err');
    return;
  }
  try {
    const res = await fetch('/api/assets/import', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ assets: local })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Varlıklar aktarılamadı');
    state.assets = data.assets || [];
    refreshAssetsUI();
    showAccountLoggedMessage(
      (data.imported || 0) + ' varlık aktarıldı, ' + (data.skipped || 0) + ' kayıt atlandı.',
      'ok'
    );
  } catch (e) {
    showAccountLoggedMessage(e.message, 'err');
  }
}

async function api(path) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) {
    let detail = '';
    try {
      detail = (await res.json()).detail || '';
    } catch (e) {}
    throw new Error('API ' + res.status + (detail ? ': ' + detail : ''));
  }
  return res.json();
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/* ==================================================================
 *  Klasik mum grafigi (canvas, bagimliliksiz)
 * ================================================================== */

const UP = '#1fd286';
const DOWN = '#ff5c6c';
const GRID = '#232c3a';
const TEXT = '#8a97a8';

class CandleChart {
  constructor(container) {
    this.container = container;
    this.candles = [];
    this.currency = 'TRY';
    this.hover = -1;

    this.canvas = el('canvas');
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');

    this.tooltip = el('div', 'chart-tooltip');
    this.tooltip.style.display = 'none';
    container.appendChild(this.tooltip);

    this._onMove = this._onMove.bind(this);
    this._onLeave = this._onLeave.bind(this);
    this.canvas.addEventListener('mousemove', this._onMove);
    this.canvas.addEventListener('mouseleave', this._onLeave);

    if (window.ResizeObserver) {
      this._ro = new ResizeObserver(() => this.draw());
      this._ro.observe(container);
    }
    window.addEventListener('resize', () => this.draw());
  }

  destroy() {
    if (this._ro) this._ro.disconnect();
    this.canvas.removeEventListener('mousemove', this._onMove);
    this.canvas.removeEventListener('mouseleave', this._onLeave);
    this.container.innerHTML = '';
  }

  setData(payload) {
    this.candles = (payload && payload.candles) || [];
    this.currency = (payload && payload.currency) || 'TRY';
    this.hover = -1;
    this.draw();
  }

  _layout() {
    const w = this.container.clientWidth || 600;
    const h = this.container.clientHeight || 300;
    const dpr = window.devicePixelRatio || 1;

    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const padR = 58;
    const padL = 8;
    const padT = 12;
    const padB = 24;
    const priceH = Math.max(40, (h - padT - padB) * 0.76);
    const volTop = padT + priceH + 8;
    const volH = Math.max(20, h - padB - volTop - 6);

    return { w, h, padL, padR, padT, padB, priceH, volTop, volH };
  }

  draw() {
    const ctx = this.ctx;
    const L = this._layout();
    const { w, h, padL, padR, padT, padB, priceH, volTop, volH } = L;

    ctx.clearRect(0, 0, w, h);

    const n = this.candles.length;
    if (!n) {
      ctx.fillStyle = TEXT;
      ctx.font = '13px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Veri yok', w / 2, h / 2);
      return;
    }

    const plotL = padL;
    const plotR = w - padR;
    const plotW = plotR - plotL;

    let min = Infinity;
    let max = -Infinity;
    let vmax = 0;
    for (const c of this.candles) {
      if (c.l < min) min = c.l;
      if (c.h > max) max = c.h;
      if (c.v > vmax) vmax = c.v;
    }
    if (min === max) {
      min -= 1;
      max += 1;
    }
    const pad = (max - min) * 0.06;
    min -= pad;
    max += pad;

    const yOf = (v) => padT + priceH - ((v - min) / (max - min)) * priceH;
    const vyOf = (v) => volTop + volH - (vmax ? (v / vmax) * volH : 0);

    const step = plotW / n;
    const cw = Math.max(1, Math.min(step * 0.7, 18));

    // Yatay izgara + fiyat etiketleri (sagda)
    ctx.strokeStyle = GRID;
    ctx.fillStyle = TEXT;
    ctx.lineWidth = 1;
    ctx.font = '11px Segoe UI, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const gridLines = 5;
    for (let i = 0; i <= gridLines; i++) {
      const val = max - ((max - min) / gridLines) * i;
      const y = Math.round(yOf(val)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(plotL, y);
      ctx.lineTo(plotR, y);
      ctx.stroke();
      ctx.fillText(fmtPrice(val), plotR + 6, y);
    }

    // Mumlar + hacim
    for (let i = 0; i < n; i++) {
      const c = this.candles[i];
      const cx = plotL + i * step + step / 2;
      const up = c.c >= c.o;
      const color = up ? UP : DOWN;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;

      ctx.beginPath();
      ctx.moveTo(cx, yOf(c.h));
      ctx.lineTo(cx, yOf(c.l));
      ctx.stroke();

      const yo = yOf(c.o);
      const yc = yOf(c.c);
      const top = Math.min(yo, yc);
      const bh = Math.max(1, Math.abs(yc - yo));
      ctx.fillRect(cx - cw / 2, top, cw, bh);

      if (vmax > 0) {
        const vh = (c.v / vmax) * volH;
        ctx.globalAlpha = 0.45;
        ctx.fillRect(cx - cw / 2, volTop + volH - vh, cw, vh);
        ctx.globalAlpha = 1;
      }
    }

    // Tarih etiketleri (altta)
    ctx.fillStyle = TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const labelCount = Math.max(2, Math.min(6, Math.floor(plotW / 90)));
    for (let i = 0; i <= labelCount; i++) {
      const idx = Math.round((n - 1) * (i / labelCount));
      const c = this.candles[idx];
      const cx = plotL + idx * step + step / 2;
      const d = new Date(c.t);
      const lbl =
        n > 120
          ? d.toLocaleDateString('tr-TR', { month: 'short', year: '2-digit' })
          : d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' });
      ctx.fillText(
        lbl,
        Math.min(Math.max(cx, padL + 18), plotR - 12),
        h - padB + 6
      );
    }

    // Crosshair
    if (this.hover >= 0 && this.hover < n) {
      const c = this.candles[this.hover];
      const cx = plotL + this.hover * step + step / 2;
      ctx.strokeStyle = '#5a6b85';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, volTop + volH);
      ctx.stroke();
      ctx.setLineDash([]);

      const yc = yOf(c.c);
      ctx.beginPath();
      ctx.moveTo(plotL, yc);
      ctx.lineTo(plotR, yc);
      ctx.stroke();

      const pct = c.o ? ((c.c - c.o) / c.o) * 100 : 0;
      const d = new Date(c.t);
      this.tooltip.innerHTML =
        '<div class="tt-date">' + fmtDate(d.toISOString()) + '</div>' +
        'A: ' + fmtPrice(c.o) + '  Y: ' + fmtPrice(c.h) + '<br>' +
        'D: ' + fmtPrice(c.l) + '  K: ' + fmtPrice(c.c) + '<br>' +
        '<span class="' + (pct >= 0 ? 'up' : 'down') + '">' +
        (pct >= 0 ? '+' : '') + nf2.format(pct) + '%</span>  ·  Hacim ' +
        fmtVolume(c.v);
      this.tooltip.style.display = 'block';
      const tw = this.tooltip.offsetWidth;
      let tx = cx + 14;
      if (tx + tw > w) tx = cx - tw - 14;
      this.tooltip.style.left = Math.max(4, tx) + 'px';
      this.tooltip.style.top = Math.max(4, padT + 6) + 'px';
    } else {
      this.tooltip.style.display = 'none';
    }
  }

  _onMove(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const L = this._layout();
    const plotW = L.w - L.padR - L.padL;
    const n = this.candles.length;
    if (!n) return;
    const step = plotW / n;
    const idx = Math.floor((x - L.padL) / step);
    this.hover = idx >= 0 && idx < n ? idx : -1;
    this.draw();
  }

  _onLeave() {
    this.hover = -1;
    this.draw();
  }
}

/* ------------------------- sparkline (trend karti) ------------------------- */

function drawSparkline(canvas, values, positive) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 160;
  const h = canvas.clientHeight || 34;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  if (!values || values.length < 2) return;
  let min = Math.min.apply(null, values);
  let max = Math.max.apply(null, values);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const step = w / (values.length - 1);
  const yOf = (v) => h - 3 - ((v - min) / (max - min)) * (h - 6);

  const color = positive ? UP : DOWN;
  ctx.beginPath();
  values.forEach((v, i) => {
    const x = i * step;
    const y = yOf(v);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fillStyle = positive ? 'rgba(31,210,134,.12)' : 'rgba(255,92,108,.12)';
  ctx.fill();
}

/* ==================================================================
 *  Veri yukleme
 * ================================================================== */

state.rowEls = {};

async function loadOverview() {
  const statusEl = document.getElementById('lastUpdate');
  statusEl.textContent = 'Veriler yenileniyor…';
  try {
    const data = await api('/api/overview');
    state.items = data.items || [];
    state.bySymbol = {};
    for (const it of state.items) state.bySymbol[it.symbol] = it;
    state.updatedAt = data.updatedAt;

    if (!Object.keys(state.rowEls).length) renderList();
    else updateListNumbers();

    populateAssetSymbolSelect();
    renderTrends();
    renderGold(); // guncel altin fiyati
    renderAssets(); // varlik penceresi aciksa guncel fiyatlarla tazele
    evaluatePriceAlerts();
    maybeRunAiWatch();
    statusEl.innerHTML =
      '<span class="ok">● Canli</span> · Guncelleme: ' +
      new Date(state.updatedAt).toLocaleTimeString('tr-TR');
  } catch (e) {
    statusEl.innerHTML =
      '<span class="err">● Baglanti hatasi</span> · ' + e.message;
  }
}

/* ==================================================================
 *  Hisse listesi
 * ================================================================== */

function renderList() {
  const wrap = document.getElementById('stockList');
  wrap.innerHTML = '';
  state.rowEls = {};

  const items = state.items
    .slice()
    .sort((a, b) => a.symbol.localeCompare(b.symbol, 'tr'));

  for (const item of items) {
    const row = buildRow(item);
    state.rowEls[item.symbol] = row;
    wrap.appendChild(row);
  }
  applyFilter();
}

function buildRow(item) {
  const row = el('div', 'stock-row');
  row.dataset.symbol = item.symbol;

  const summary = el('div', 'stock-summary');

  const main = el('div', 's-main');
  const star = el('button', 'fav-star' + (isFav(item.symbol) ? ' on' : ''), '★');
  star.title = 'Favorilere ekle / cikar';
  star.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleFav(item.symbol);
  });

  const sym = el('span', 's-sym', item.symbol);
  const name = el('span', 's-name', item.name);
  main.appendChild(star);
  main.appendChild(sym);
  main.appendChild(name);

  const price = el('span', 'num');
  const chg = el('span', 'pct');
  const wk = el('span', 'pct');

  summary.appendChild(main);
  summary.appendChild(price);
  summary.appendChild(chg);
  summary.appendChild(wk);

  summary.addEventListener('click', () => toggleDetail(row));

  row.appendChild(summary);
  row._price = price;
  row._chg = chg;
  row._wk = wk;
  updateRowValues(row, item);
  return row;
}

function updateRowValues(row, item) {
  row._price.textContent = fmtPrice(item.price);
  row._chg.textContent = fmtPct(item.changePercent);
  row._chg.className = 'pct ' + cls(item.changePercent);
  row._wk.textContent = fmtPct(item.weekChangePercent);
  row._wk.className = 'pct ' + cls(item.weekChangePercent);
}

function updateListNumbers() {
  for (const sym in state.rowEls) {
    const item = state.bySymbol[sym];
    if (item) updateRowValues(state.rowEls[sym], item);
  }
}

function applyFilter() {
  const q = state.search.trim().toLocaleLowerCase('tr');
  let visible = 0;
  for (const sym in state.rowEls) {
    const row = state.rowEls[sym];
    const item = state.bySymbol[sym];
    if (!item) continue;
    let show = true;
    if (state.favOnly && !isFav(sym)) show = false;
    if (show && q) {
      show =
        sym.toLocaleLowerCase('tr').includes(q) ||
        (item.name || '').toLocaleLowerCase('tr').includes(q);
    }
    row.classList.toggle('hidden', !show);
    if (show) visible++;
  }
  const countEl = document.getElementById('listCount');
  if (countEl)
    countEl.textContent =
      visible + (state.favOnly ? ' favori hisse' : ' hisse');
}

/* ==================================================================
 *  Genisleyen detay + grafik
 * ================================================================== */

function closeDetail() {
  if (state.openSymbol && state.rowEls[state.openSymbol]) {
    const row = state.rowEls[state.openSymbol];
    row.classList.remove('open');
    const d = row.querySelector('.stock-detail');
    if (d) {
      if (d._chart) d._chart.destroy();
      d.remove();
    }
  }
  state.openSymbol = null;
}

function toggleDetail(row) {
  const sym = row.dataset.symbol;
  if (state.openSymbol === sym) {
    closeDetail();
    loadNews(null);
    return;
  }
  closeDetail();

  state.openSymbol = sym;
  row.classList.add('open');

  const detail = buildDetail(sym);
  row.appendChild(detail);

  loadChartInto(detail.querySelector('.chart-wrap'), sym, state.range, detail);
  loadNews(sym);

  row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function buildDetail(sym) {
  const item = state.bySymbol[sym];
  const detail = el('div', 'stock-detail');

  const top = el('div', 'detail-top');

  const meta = el('div', 'detail-meta');
  meta.innerHTML =
    '<span>Fiyat: <b>' + fmtPrice(item.price) + '</b></span>' +
    '<span>Gunluk: <b class="' + cls(item.changePercent) + '">' +
    fmtPct(item.changePercent) + '</b></span>' +
    '<span>Haftalik: <b class="' + cls(item.weekChangePercent) + '">' +
    fmtPct(item.weekChangePercent) + '</b></span>' +
    '<span>Aylik: <b class="' + cls(item.monthChangePercent) + '">' +
    fmtPct(item.monthChangePercent) + '</b></span>' +
    '<span>Hacim: <b>' + fmtVolume(item.volume) + '</b></span>';

  const controls = el('div', 'range-buttons');

  const rangeWrap = el('div', 'range-buttons');
  for (const r of RANGES) {
    const b = el(
      'button',
      'range-btn' + (r.key === state.range ? ' active' : ''),
      r.label
    );
    b.dataset.range = r.key;
    b.addEventListener('click', () => {
      state.range = r.key;
      detail
        .querySelectorAll('.range-btn')
        .forEach((x) => x.classList.toggle('active', x.dataset.range === r.key));
      loadChartInto(detail.querySelector('.chart-wrap'), sym, r.key, detail);
    });
    rangeWrap.appendChild(b);
  }

  const expand = el('button', 'expand-btn', '⛶ Buyut');
  expand.addEventListener('click', () => openModal(sym));

  const addBtn = el('button', 'expand-btn add-asset-btn', '➕ Varlıklarıma Ekle');
  addBtn.title = sym + ' hissesini portföyüme ekle';
  const addWrap = el('div', 'chart-add-wrap');
  addBtn.addEventListener('click', () => {
    const existing = addWrap.querySelector('.chart-add-form');
    if (existing) {
      existing.remove();
      addBtn.classList.remove('active');
      return;
    }
    addBtn.classList.add('active');
    const form = buildChartAddForm(sym, () => {
      form.remove();
      addBtn.classList.remove('active');
    });
    addWrap.appendChild(form);
  });

  controls.appendChild(rangeWrap);
  controls.appendChild(expand);
  controls.appendChild(addBtn);

  top.appendChild(meta);
  top.appendChild(controls);

  const chartWrap = el('div', 'chart-wrap');
  const loading = el('div', 'chart-loading', 'Grafik yukleniyor…');
  chartWrap.appendChild(loading);

  detail.appendChild(top);
  detail.appendChild(chartWrap);
  detail.appendChild(addWrap);
  detail.dataset.symbol = sym;
  return detail;
}

async function loadChartInto(wrapEl, sym, range, detail) {
  const key = sym + ':' + range;
  const overlay =
    wrapEl.querySelector('.chart-loading') ||
    wrapEl.querySelector('.chart-error');
  if (overlay) {
    overlay.className = 'chart-loading';
    overlay.textContent = 'Grafik yukleniyor…';
  }

  try {
    let payload = state.chartCache.get(key);
    if (!payload) {
      payload = await api(
        '/api/chart?symbol=' + encodeURIComponent(sym) + '&range=' + range
      );
      state.chartCache.set(key, payload);
    }
    const ov = wrapEl.querySelector('.chart-loading, .chart-error');
    if (ov) ov.remove();
    if (detail && detail._chart) detail._chart.destroy();
    const chart = new CandleChart(wrapEl);
    chart.setData(payload);
    if (detail) detail._chart = chart;
    if (state.modalChart && state.modalSymbol === sym) {
      state.modalChart.setData(payload);
    }
  } catch (e) {
    const ov = wrapEl.querySelector('.chart-loading, .chart-error');
    if (ov) {
      ov.className = 'chart-error';
      ov.textContent = 'Grafik alinamadi: ' + e.message;
    } else {
      wrapEl.appendChild(
        el('div', 'chart-error', 'Grafik alinamadi: ' + e.message)
      );
    }
  }
}

/* ------------------------- buyutme (modal) ------------------------- */

function openModal(sym) {
  const item = state.bySymbol[sym];
  const modal = document.getElementById('modal');
  document.getElementById('modalTitle').textContent =
    sym + ' · ' + (item ? item.name : '');
  document.getElementById('modalPrice').innerHTML = item
    ? fmtPrice(item.price) +
      '  <span class="' + cls(item.changePercent) + '">' +
      fmtPct(item.changePercent) + '</span>'
    : '';
  modal.classList.remove('hidden');

  const wrap = document.getElementById('modalChartWrap');
  wrap.innerHTML = '';
  const chartWrap = el('div', 'chart-wrap');
  const loading = el('div', 'chart-loading', 'Grafik yukleniyor…');
  chartWrap.appendChild(loading);
  wrap.appendChild(chartWrap);

  state.modalSymbol = sym;
  if (state.modalChart) {
    state.modalChart.destroy();
    state.modalChart = null;
  }

  const key = sym + ':' + state.range;
  const cached = state.chartCache.get(key);
  const chart = new CandleChart(chartWrap);
  state.modalChart = chart;
  if (cached) {
    loading.remove();
    chart.setData(cached);
  } else {
    api('/api/chart?symbol=' + encodeURIComponent(sym) + '&range=' + state.range)
      .then((payload) => {
        state.chartCache.set(key, payload);
        loading.remove();
        chart.setData(payload);
      })
      .catch((e) => {
        loading.className = 'chart-error';
        loading.textContent = 'Grafik alinamadi: ' + e.message;
      });
  }

  const addWrap = document.getElementById('modalAddWrap');
  if (addWrap) {
    addWrap.innerHTML = '';
    const addBtn = el('button', 'btn btn-small add-asset-btn', '➕ Varlıklarıma Ekle');
    addBtn.title = sym + ' hissesini portföyüme ekle';
    addBtn.addEventListener('click', () => {
      const existing = addWrap.querySelector('.chart-add-form');
      if (existing) {
        existing.remove();
        addBtn.classList.remove('active');
        return;
      }
      addBtn.classList.add('active');
      const form = buildChartAddForm(sym, () => {
        form.remove();
        addBtn.classList.remove('active');
      });
      addWrap.appendChild(form);
    });
    addWrap.appendChild(addBtn);
  }
}

function closeModal() {
  document.getElementById('modal').classList.add('hidden');
  if (state.modalChart) {
    state.modalChart.destroy();
    state.modalChart = null;
  }
  state.modalSymbol = null;
  document.getElementById('modalChartWrap').innerHTML = '';
  const addWrap = document.getElementById('modalAddWrap');
  if (addWrap) addWrap.innerHTML = '';
}

/* ==================================================================
 *  Bugunun trendleri (son 1 haftanin en hareketli hisseleri)
 * ================================================================== */

function renderTrends() {
  const wrap = document.getElementById('trends');
  const movers = state.items
    .filter((it) => it.weekChangePercent != null)
    .sort(
      (a, b) =>
        Math.abs(b.weekChangePercent) - Math.abs(a.weekChangePercent)
    )
    .slice(0, 8);

  if (!movers.length) {
    wrap.innerHTML = '<div class="news-empty">Trend verisi yok</div>';
    return;
  }

  wrap.innerHTML = '';
  for (const it of movers) {
    const card = el('div', 'trend-card');
    card.dataset.symbol = it.symbol;

    card.appendChild(el('div', 't-sym', it.symbol));
    card.appendChild(el('div', 't-name', it.name));

    const row = el('div', 't-row');
    row.appendChild(el('span', 'muted', 'Haftalik'));
    row.appendChild(
      el('span', 't-pct ' + cls(it.weekChangePercent), fmtPct(it.weekChangePercent))
    );
    card.appendChild(row);

    const row2 = el('div', 't-row');
    row2.appendChild(el('span', 'muted', 'Bugun'));
    const daily = el('span', cls(it.changePercent), fmtPct(it.changePercent));
    row2.appendChild(daily);
    card.appendChild(row2);

    const canvas = el('canvas');
    card.appendChild(canvas);

    card.addEventListener('click', () => {
      const rowEl = state.rowEls[it.symbol];
      if (state.favOnly || state.search) {
        state.favOnly = false;
        state.search = '';
        document.getElementById('search').value = '';
        document.getElementById('favFilterBtn').classList.remove('active');
        applyFilter();
      }
      document
        .getElementById('stockList')
        .scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (rowEl) toggleDetail(rowEl);
    });

    wrap.appendChild(card);
    // sparkline cizimi (yerlesim sonrasi)
    requestAnimationFrame(() =>
      drawSparkline(canvas, it.sparkline, (it.weekChangePercent || 0) >= 0)
    );
  }
}

/* ==================================================================
 *  Altin fiyati (GC=F)
 * ================================================================== */

function goldRow(label, value, suffix, clsName, prefix) {
  const row = el('div', 'gold-row');
  row.appendChild(el('span', 'gold-label', label));
  const text =
    value != null ? (prefix || '') + fmtPrice(value) + (suffix || '') : '—';
  const v = el('span', 'gold-value ' + (clsName || ''), text);
  row.appendChild(v);
  return row;
}

async function renderGold() {
  const wrap = document.getElementById('gold-content');
  try {
    const data = await api('/api/gold');
    wrap.innerHTML = '';
    wrap.appendChild(goldRow('Gram Altin', data.gram, ' TL'));
    wrap.appendChild(goldRow('Ceyrek Altin', data.ceyrek, ' TL'));
    wrap.appendChild(goldRow('Tam Altin', data.tam, ' TL'));

    const ons = data.onsUsd != null ? data.onsUsd : data.ons;
    if (ons != null) {
      wrap.appendChild(goldRow('Ons Altin ($)', ons, '', '', '$'));
    } else {
      wrap.appendChild(goldRow('Ons Altin', data.onsTry, ' TL'));
    }

    const source =
      data.sourceLabel ||
      (data.source === 'yahoo' ? 'Yahoo Finance (yedek)' : 'Truncgil Finans');
    const note =
      data.source === 'yahoo'
        ? 'Yedek kaynak · Hesaplanan değerler'
        : 'Satış fiyatları';
    const time = data.sourceTime
      ? data.sourceTime
      : new Date(data.updatedAt).toLocaleTimeString('tr-TR');
    const stale = data.stale ? ' · Son bilinen veri' : '';
    wrap.appendChild(
      el(
        'div',
        'gold-sub',
        'Kaynak: ' +
          source +
          ' · ' +
          note +
          ' · Güncelleme: ' +
          time +
          stale
      )
    );
  } catch (e) {
    wrap.innerHTML = '<div class="gold-error">Altin verisi yuklenemedi</div>';
  }
}

/* ==================================================================
 *  Haberler (sag panel, son 7 gun)
 * ================================================================== */

async function loadNews(symbol) {
  const listEl = document.getElementById('newsList');
  const titleEl = document.getElementById('newsTitle');
  const subEl = document.getElementById('newsSub');

  listEl.innerHTML = '<div class="news-loading">Haberler yukleniyor…</div>';
  const qs = symbol ? '?symbol=' + encodeURIComponent(symbol) : '?q=BIST100';
  try {
    const data = await api('/api/news' + qs);
    titleEl.textContent = symbol ? '📰 ' + symbol + ' Haberleri' : '📰 Piyasa Haberleri';
    subEl.textContent = (data.name || '') + ' · son 7 gun';

    if (!data.items || !data.items.length) {
      listEl.innerHTML =
        '<div class="news-empty">Son 7 gunde haber bulunamadi.</div>';
      return;
    }
    listEl.innerHTML = '';
    for (const n of data.items) {
      const a = el('a', 'news-item');
      a.href = n.link;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';

      a.appendChild(el('div', 'n-title', n.title));

      const meta = el('div', 'n-meta');
      if (n.source) meta.appendChild(el('span', 'n-source', n.source));
      meta.appendChild(el('span', '', fmtRelative(n.publishedAt)));
      a.appendChild(meta);

      listEl.appendChild(a);
    }
  } catch (e) {
    listEl.innerHTML =
      '<div class="news-empty">Haberler alinamadi: ' + e.message + '</div>';
  }
}

/* ==================================================================
 *  Formasyon analizi (boga / yukselis sinyalleri)
 * ================================================================== */

let patternLoaded = false;
let patternRequestToken = 0;

function openPatternModal() {
  document.getElementById('patternModal').classList.remove('hidden');
  loadPatterns(state.patternDir);
}

function closePatternModal() {
  document.getElementById('patternModal').classList.add('hidden');
}

function showPatternAiNotice(kind, text, actionLabel, action) {
  const box = document.getElementById('patternAiNotice');
  if (!box) return;
  box.className = 'pattern-ai-notice ' + (kind || 'info');
  box.innerHTML = '';
  box.appendChild(el('span', 'pai-text', text));
  if (actionLabel && action) {
    const btn = el('button', 'btn btn-small', actionLabel);
    btn.type = 'button';
    btn.addEventListener('click', action);
    box.appendChild(btn);
  }
  box.style.display = 'flex';
}

function hidePatternAiNotice() {
  const box = document.getElementById('patternAiNotice');
  if (!box) return;
  box.style.display = 'none';
  box.innerHTML = '';
}

async function loadPatterns(dir, force) {
  const token = ++patternRequestToken;
  state.patternDir = dir;
  patternLoaded = true;
  const listEl = document.getElementById('patternList');
  const subEl = document.getElementById('patternSub');
  const sumEl = document.getElementById('patternAiSummary');
  if (sumEl) {
    sumEl.style.display = 'none';
    sumEl.innerHTML = '';
  }
  hidePatternAiNotice();
  updatePatternHeader(dir);
  listEl.innerHTML =
    '<div class="pattern-loading">📐 BIST100 hisseleri formasyonlarla karşılaştırılıyor… (10-20 sn)</div>';

  let base = null;
  try {
    // 1) Kural tabanli ham sonuclari hemen goster.
    base = await api('/api/formations?dir=' + encodeURIComponent(dir));
    if (token !== patternRequestToken) return;
    renderPatternList(base, base);

    // 2) AI anahtari yoksa kural tabanli sonuclar korunur; kullaniciya bilgi verilir.
    if (!state.aiConfig || !state.aiConfig.configured) {
      subEl.textContent = patternSubtitle(base, 'AI doğrulaması için API anahtarı gerekli');
      showPatternAiNotice(
        'warn',
        '🤖 Formasyonları haber ve gerçek fiyat serisiyle doğrulamak için API anahtarınızı girin.',
        '🔑 API Anahtarı Gir',
        () => openAiConfigModal(true)
      );
      return;
    }

    subEl.textContent = patternSubtitle(base, '🤖 AI doğrulaması yapılıyor…');
    showPatternAiNotice(
      'info',
      '🤖 AI formasyonları gerçek fiyat serisi ve göstergelerle doğruluyor… (30-120 sn)'
    );

    try {
      const aiData = await aiFetch(
        '/api/ai-formations?dir=' + encodeURIComponent(dir) + (force ? '&fresh=1' : '')
      );
      if (token !== patternRequestToken) return;
      hidePatternAiNotice();
      renderPatternList(aiData, base);

      const errParts = [];
      if (aiData.aiError) errParts.push(aiData.aiError);
      if (aiData.dir === 'all') {
        if (aiData.bullish && aiData.bullish.aiError) errParts.push(aiData.bullish.aiError);
        if (aiData.bearish && aiData.bearish.aiError) errParts.push(aiData.bearish.aiError);
      }
      if (errParts.length) {
        const noneValidated =
          aiData.aiValidated === false &&
          (!aiData.bullish || aiData.bullish.aiValidated === false) &&
          (!aiData.bearish || aiData.bearish.aiValidated === false);
        showPatternAiNotice(
          'warn',
          (noneValidated
            ? '⚠️ AI doğrulaması alınamadı; kural tabanlı sonuçlar gösteriliyor. '
            : '⚠️ AI doğrulaması kısmen alındı; doğrulanamayan adaylar kural tabanlı olarak korundu. ') +
            errParts[0],
          '↻ Tekrar Dene',
          () => loadPatterns(dir, true)
        );
      }
    } catch (e) {
      if (token !== patternRequestToken) return;
      if (e.code === 'ai_key_missing') {
        openAiConfigModal(true);
        return;
      }
      subEl.textContent = patternSubtitle(base, 'AI doğrulaması alınamadı');
      showPatternAiNotice(
        'warn',
        '⚠️ AI doğrulaması alınamadı; kural tabanlı sonuçlar gösteriliyor. ' + e.message,
        '↻ Tekrar Dene',
        () => loadPatterns(dir, true)
      );
    }
  } catch (e) {
    if (token !== patternRequestToken) return;
    patternLoaded = false;
    if (/API 404/.test(e.message)) {
      listEl.innerHTML =
        '<div class="pattern-loading">⚠️ Sunucu eski sürümde çalışıyor (rota bulunamadı).<br>' +
        '<span class="muted">Terminalde Ctrl+C ile durdurup "npm start" ile yeniden başlatın.</span></div>';
    } else {
      listEl.innerHTML =
        '<div class="pattern-loading">Tarama başarısız: ' + e.message + '</div>';
    }
  }
}

/** Modul basligini ve aciklamasini secili yona gore gunceller. */
function updatePatternHeader(dir) {
  const title = document.getElementById('patternTitle');
  const legend = document.getElementById('patternLegend');
  if (title) {
    if (dir === 'bullish') title.textContent = '📐 Yükseliş Formasyonları';
    else if (dir === 'bearish') title.textContent = '📐 Düşüş Formasyonları';
    else title.textContent = '📐 Formasyon Karşılaştırması (Yükseliş vs Düşüş)';
  }
  if (legend) {
    if (dir === 'bullish') {
      legend.innerHTML = 'Klasik teknik analiz formasyonlarıyla taranır. Sadece <b>artış beklenen</b> (boğa) sinyalleri listelenir. Sonuçlar <b>🤖 yapay zeka</b> tarafından doğrulanır, düzeltilir veya elenir. Yatırım tavsiyesi değildir.';
    } else if (dir === 'bearish') {
      legend.innerHTML = 'Klasik teknik analiz formasyonlarıyla taranır. Sadece <b>düşüş beklenen</b> (ayış) sinyalleri listelenir. Sonuçlar <b>🤖 yapay zeka</b> tarafından doğrulanır, düzeltilir veya elenir. Yatırım tavsiyesi değildir.';
    } else {
      legend.innerHTML = 'Hem <b>artış</b> (boğa) hem <b>düşüş</b> (ayış) beklenen formasyonlar yan yana listelenir. Altaki AI karşılaştırma özeti iki yönü karşılaştırır. Yatırım tavsiyesi değildir.';
    }
  }
}

/**
 * Formasyon listesini cizer.
 * data: /api/ai-formations (veya /api/formations) cavabi.
 * base: ham /api/formations cavabi (sub basligi icin).
 */
function renderPatternList(data, base) {
  const listEl = document.getElementById('patternList');
  const subEl = document.getElementById('patternSub');
  const sumEl = document.getElementById('patternAiSummary');
  if (!data || !listEl) return;

  // Tek yon (bullish / bearish): klasik tek liste davranisi.
  if (data.dir !== 'all') {
    state.patternResults = data.results || [];
    const st = data.stats || {};
    const dirLabel = data.dir === 'bearish' ? 'düşüş sinyali' : 'yükseliş sinyali';
    let s = 'BIST100 · ' + (st.scanned || data.scanned || 0) + ' hisse tarandı · ' +
      (st.withData != null ? st.withData + ' hissede yeterli veri · ' : '') +
      (data.count != null ? data.count : (data.results || []).length) + ' ' + dirLabel;
    if (data.aiError) s += ' · AI doğrulaması alınamadı';
    subEl.textContent = s;
    if (sumEl) { sumEl.style.display = 'none'; sumEl.innerHTML = ''; }

    listEl.innerHTML = '';
    if (!data.results || !data.results.length) {
      const emptyMsg = data.dir === 'bearish'
        ? '📉 Şu anda düşüş beklenen hisse yok.<br><span class="muted">Tarama tamamlandı; onaylı kırılımlı düşüş sinyali bulunamadı.</span>'
        : '📉 Şu anda artış beklenen hisse yok.<br><span class="muted">Tarama tamamlandı; onaylı kırılımlı yükseliş sinyali bulunamadı.</span>';
      listEl.innerHTML = '<div class="pattern-loading">' + emptyMsg + '</div>';
      return;
    }
    listEl.innerHTML = '';
    for (const r of data.results) listEl.appendChild(patternCard(r));
    showAiSummary(data);
    return;
  }

  // data.dir === 'all': iki yon yan yana + AI karsilastirma.
  const bull = data.bullish || {};
  const bear = data.bearish || {};
  const bStats = bull.stats || {};
  const aStats = bear.stats || {};
  subEl.textContent = 'BIST100 · ' +
    (bStats.scanned || aStats.scanned || 0) + ' hisse tarandı · ' +
    (bull.count || 0) + ' yükseliş · ' + (bear.count || 0) + ' düşüş sinyali';

  // AI ozet banner (iki yon birlikte).
  if (sumEl) {
    if (bull.aiValidated || bear.aiValidated) {
      sumEl.style.display = 'flex';
      sumEl.innerHTML = '';
      sumEl.appendChild(el('span', 'ai-sum-title', '🤖 AI karşılaştırması'));
      const bSum = bull.aiSummary || {};
      const aSum = bear.aiSummary || {};
      sumEl.appendChild(
        el(
          'span',
          '',
          'Yükseliş: ' +
            (bSum.approved || 0) +
            ' onay / ' +
            (bSum.adjusted || 0) +
            ' düzeltme / ' +
            (bSum.rejected || 0) +
            ' red'
        )
      );
      sumEl.appendChild(
        el(
          'span',
          '',
          'Düşüş: ' +
            (aSum.approved || 0) +
            ' onay / ' +
            (aSum.adjusted || 0) +
            ' düzeltme / ' +
            (aSum.rejected || 0) +
            ' red'
        )
      );
      if (data.comparison) {
        const comp = el('div', 'ai-comparison', '💬 ' + data.comparison);
        comp.style.marginTop = '6px';
        comp.style.fontSize = '12.5px';
        sumEl.appendChild(comp);
      }
    } else {
      sumEl.style.display = 'none';
      sumEl.innerHTML = '';
    }
  }

  // AI doğrulaması olmayan adaylar da listede kalır (kural tabanlı sonuç kaybolmaz).
  const bullResults = bull.results || [];
  const bearResults = bear.results || [];

  state.patternResults = [...bullResults, ...bearResults];
  listEl.innerHTML = '';

  subEl.textContent =
    'BIST100 · ' +
    (bStats.scanned || 0) +
    ' hisse tarandı · ' +
    bullResults.length +
    ' yükseliş · ' +
    bearResults.length +
    ' düşüş sinyali' +
    (bull.aiValidated || bear.aiValidated ? ' · AI doğrulandı' : ' · Kural tabanlı');

  if (bullResults.length) {
    listEl.appendChild(
      el(
        'div',
        'pattern-section',
        '📈 Yükseliş Beklenen' +
          (bull.aiValidated ? ' · AI doğrulamalı' : ' · Kural Tabanlı') +
          ' (' +
          bullResults.length +
          ')'
      )
    );
    for (const r of bullResults) listEl.appendChild(patternCard(r));
  } else {
    listEl.appendChild(
      el('div', 'pattern-empty', '📈 Tamamlanmış yükseliş formasyonu bulunamadı.')
    );
  }

  if (bearResults.length) {
    listEl.appendChild(
      el(
        'div',
        'pattern-section',
        '📉 Düşüş Beklenen' +
          (bear.aiValidated ? ' · AI doğrulamalı' : ' · Kural Tabanlı') +
          ' (' +
          bearResults.length +
          ')'
      )
    );
    for (const r of bearResults) listEl.appendChild(patternCard(r));
  } else {
    listEl.appendChild(
      el('div', 'pattern-empty', '📉 Tamamlanmış düşüş formasyonu bulunamadı.')
    );
  }
}

/** Formasyon alt basligini uretir; aiState verilirse sonuna eklenir. */
function patternSubtitle(data, aiState) {
  const st = data.stats || {};
  let s;
  if (data.dir === 'all') {
    const bStats = (data.bullish && data.bullish.stats) || st;
    s =
      'BIST100 · ' +
      (bStats.scanned || data.scanned || 0) +
      ' hisse tarandı · ' +
      (bStats.withData != null ? bStats.withData + ' hissede yeterli veri · ' : '') +
      'çift yönlü tarama';
  } else {
    s = 'BIST100 · ' + (st.scanned || data.scanned || 0) + ' hisse tarandı · ' +
      (st.withData != null ? st.withData + ' hissede yeterli veri · ' : '') +
      (data.count != null ? data.count : (data.results || []).length) +
      (data.dir === 'bearish' ? ' düşüş sinyali' : ' yükseliş sinyali');
  }
  if (aiState) s += ' · ' + aiState;
  return s;
}

/** AI dogrulama ozet banner'ini gunceller. */
function showAiSummary(data) {
  const box = document.getElementById('patternAiSummary');
  if (!box) return;
  const s = data.aiSummary;
  if (!data.aiValidated || !s) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }
  box.innerHTML = '';
  box.appendChild(el('span', 'ai-sum-title', '🤖 Yapay zeka doğrulaması'));
  box.appendChild(el('span', 'ai-sum-ok', '✓ ' + s.approved + ' onaylandı'));
  box.appendChild(el('span', 'ai-sum-fix', '✎ ' + s.adjusted + ' düzeltildi'));
  box.appendChild(el('span', 'ai-sum-rej', '✕ ' + s.rejected + ' elendi'));
  if (s.unvalidated) {
    box.appendChild(el('span', 'ai-sum-total', s.unvalidated + ' aday AI dışı bırakıldı'));
  }
  if (s.scanned != null) {
    box.appendChild(el('span', 'ai-sum-total', '(' + s.scanned + ' aday incelendi)'));
  }
  box.style.display = 'flex';
}

/** Kural-tabanli sonuclari AI ile dogrular ve arayuzu gunceller. */

function patternCard(r) {
  const card = el('div', 'pattern-card');
  card.dataset.symbol = r.symbol;
  const isBearish = r.direction === 'bearish';
  card.classList.add(isBearish ? 'pattern-bearish' : 'pattern-bullish');

  const head = el('div', 'pc-head');
  const symWrap = el('div', 'pc-sym');
  symWrap.appendChild(el('span', 'pc-symbol', r.symbol));
  symWrap.appendChild(el('span', 'pc-name', r.name));
  head.appendChild(symWrap);
  const sign = isBearish ? '−' : '+';
  const pctEl = el('span', 'pc-upside', sign + r.upsidePct + '%');
  pctEl.style.color = isBearish ? 'var(--down)' : 'var(--up)';
  head.appendChild(pctEl);
  card.appendChild(head);

  const verb = isBearish ? 'düşeceğini düşünüyorum.' : 'artacağını düşünüyorum.';
  const verdict = el('div', 'pc-verdict',
    r.patternName + ' formasyonundan faydalanarak ' + r.symbol +
    ' hissesinin ' + verb
  );
  verdict.style.color = isBearish ? 'var(--down)' : 'var(--up)';
  card.appendChild(verdict);

  card.appendChild(el('div', 'pc-detail', r.detail));
  card.appendChild(el('div', 'pc-desc', r.description));

  // AI dogrulama rozeti ve gerekcesi
  if (r.aiVerdict) {
    const labels = { approve: '🤖 AI onayladı', adjust: '🤖 AI düzeltti' };
    card.appendChild(el('span', 'pc-ai-badge pc-ai-' + r.aiVerdict,
      labels[r.aiVerdict] || '🤖 AI'));
    if (r.aiComment) {
      card.appendChild(el('div', 'pc-ai-comment', '🤖 ' + r.aiComment));
    }
  }

  const meta = el('div', 'pc-meta');
  meta.appendChild(el('span', '', 'Fiyat: ' + fmtPrice(r.lastClose) + ' ₺'));
  meta.appendChild(el('span', '', 'Güven: %' + r.confidence));
  meta.appendChild(el('span', '', r.type + ' · Güvenilirlik: ' + r.reliability));
  meta.appendChild(el('span', 'pc-eta',
    '⏳ Tahmini hareket zamanı: ' + (r.eta || r.timeframe || 'belirsiz')));
  card.appendChild(meta);

  if (r.origUpsidePct != null || r.origConfidence != null) {
    const parts = [];
    if (r.origUpsidePct != null) parts.push('hedef %' + r.origUpsidePct + ' → %' + r.upsidePct);
    if (r.origConfidence != null) parts.push('güven %' + r.origConfidence + ' → %' + r.confidence);
    card.appendChild(el('div', 'pc-ai-note', '🤖 AI düzeltmesi: ' + parts.join(' · ')));
  }

  const bar = el('div', 'pc-conf-bar');
  const fill = el('div', 'pc-conf-fill');
  fill.style.width = Math.min(100, r.confidence) + '%';
  bar.appendChild(fill);
  card.appendChild(bar);

  // "Varliklarima ekle" butonu + mini form
  const addBtn = el('button', 'pc-add-btn', '➕ Varlıklarıma Ekle');
  addBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const existing = card.querySelector('.pc-add-form');
    if (existing) {
      existing.remove();
      addBtn.classList.remove('active');
      return;
    }
    addBtn.classList.add('active');
    const form = buildPatternAddForm(r, () => {
      form.remove();
      addBtn.classList.remove('active');
    });
    card.appendChild(form);
  });
  card.appendChild(addBtn);

  // "Varliklarima ekle" yaninda: secili hissenin AI analizini direkt baslatir
  const aiBtn = el('button', 'pc-ai-btn', '🤖 AI Analiz');
  aiBtn.title = r.symbol + ' hissesine AI analiz baslat';
  aiBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const existing = card.querySelector('.pc-add-form');
    if (existing) {
      existing.remove();
      addBtn.classList.remove('active');
    }
    addBtn.classList.remove('active');
    openAIStockAnalysis(r.symbol);
  });
  card.appendChild(aiBtn);

  card.addEventListener('click', () => {
    closePatternModal();
    openModal(r.symbol);
  });
  return card;
}

/** Formasyon kartindan varlik ekleme mini formu uretir. */
function buildPatternAddForm(r, onDone) {
  const form = el('form', 'pc-add-form');
  form.addEventListener('click', (e) => e.stopPropagation());

  form.appendChild(el('span', 'pc-add-title',
    r.symbol + ' · ' + r.patternName + ' · ' + r.lastClose + ' ₺'));

  const qtyInput = el('input');
  qtyInput.type = 'number';
  qtyInput.min = '0.000001';
  qtyInput.step = 'any';
  qtyInput.required = true;
  qtyInput.placeholder = 'Adet (örn. 100)';
  form.appendChild(qtyInput);

  const priceInput = el('input');
  priceInput.type = 'number';
  priceInput.min = '0.01';
  priceInput.step = 'any';
  priceInput.required = true;
  priceInput.value = r.lastClose;
  priceInput.title = 'Alış fiyatı (formasyon fiyatı ile öndolduruldu)';
  form.appendChild(priceInput);

  const dateInput = el('input');
  dateInput.type = 'date';
  dateInput.required = true;
  dateInput.value = new Date().toISOString().slice(0, 10);
  form.appendChild(dateInput);

  const save = el('button', 'pc-add-save', 'Kaydet');
  form.appendChild(save);

  const msg = el('span', 'pc-add-msg');
  form.appendChild(msg);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!qtyInput.value || !priceInput.value) return;
    msg.classList.remove('ok');
    msg.textContent = 'Kaydediliyor…';
    try {
      await addAsset({
        symbol: r.symbol,
        qty: qtyInput.value,
        buyPrice: priceInput.value,
        buyDate: dateInput.value,
        pattern: {
          patternName: r.patternName,
          upsidePct: r.upsidePct,
          eta: r.eta || r.timeframe || null
        }
      });
      msg.textContent = '✓ Eklendi';
      msg.classList.add('ok');
      setTimeout(onDone, 900);
    } catch (err) {
      msg.textContent = '✕ ' + err.message;
    }
  });

  return form;
}

/** Grafik ekranindan (ana liste veya buyutme) hizli varlik ekleme formu. */
function buildChartAddForm(sym, onDone) {
  const item = state.bySymbol[sym] || {};
  const form = el('form', 'chart-add-form');
  form.addEventListener('click', (e) => e.stopPropagation());

  const title = el(
    'span',
    'chart-add-title',
    sym + ' · ' + (item.name || '') + ' · Güncel: ' + fmtPrice(item.price) + ' ₺'
  );
  form.appendChild(title);

  const label = (text, input) => {
    const wrap = el('label', 'chart-add-label');
    wrap.appendChild(el('span', '', text));
    wrap.appendChild(input);
    return wrap;
  };

  const qtyInput = document.createElement('input');
  qtyInput.type = 'number';
  qtyInput.min = '0.000001';
  qtyInput.step = 'any';
  qtyInput.required = true;
  qtyInput.placeholder = 'örn. 100';
  form.appendChild(label('Adet', qtyInput));

  const priceInput = document.createElement('input');
  priceInput.type = 'number';
  priceInput.min = '0.01';
  priceInput.step = 'any';
  priceInput.required = true;
  if (item.price != null && isFinite(item.price)) priceInput.value = String(item.price);
  priceInput.title = 'Alış fiyatı (güncel fiyatla ön dolduruldu)';
  form.appendChild(label('Alış Fiyatı (₺)', priceInput));

  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.required = true;
  dateInput.value = new Date().toISOString().slice(0, 10);
  form.appendChild(label('Alış Tarihi', dateInput));

  const save = el('button', 'pc-add-save', 'Kaydet');
  save.type = 'submit';
  form.appendChild(save);

  const msg = el('span', 'pc-add-msg');
  form.appendChild(msg);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!qtyInput.value || !priceInput.value) return;
    const pattern = currentPatternFor(sym);
    msg.classList.remove('ok');
    msg.textContent = 'Kaydediliyor…';
    try {
      await addAsset({
        symbol: sym,
        qty: qtyInput.value,
        buyPrice: priceInput.value,
        buyDate: dateInput.value,
        pattern: pattern
          ? {
              patternName: pattern.patternName,
              upsidePct: pattern.upsidePct,
              eta: pattern.eta || pattern.timeframe || null
            }
          : null
      });
      msg.textContent = '✓ Eklendi';
      msg.classList.add('ok');
      setTimeout(onDone, 900);
    } catch (err) {
      msg.textContent = '✕ ' + err.message;
    }
  });

  return form;
}

/* ==================================================================
 *  AI Analiz
 * ================================================================== */

const AI_CFG_KEY = 'bist100_ai_config';

const AI_PROVIDERS = {
  evren: {
    label: 'EVREN (SSB)',
    base: 'https://evren-llmapi.ssyz.org.tr/v1/chat/completions',
    model: 'auto',
    hint: 'evren_llm_...',
    models: [
      'auto',
      'glm-5.3',
      'deepseek-v4.1-flash',
      'mimo-v2.6-pro',
      'qwen3.8-flash-next',
      'gemma-4-31b',
      'qwen3-vl-30b'
    ]
  },
  nvidia: {
    label: 'NVIDIA NIM',
    base: 'https://integrate.api.nvidia.com/v1/chat/completions',
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    hint: 'nvapi-...',
    models: [
      'nvidia/nemotron-3.5-super-vl-120b-a12b',
      'nvidia/llama-3.1-nemotron-70b-instruct'
    ]
  },
  openai: {
    label: 'OpenAI',
    base: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o',
    hint: 'sk-...',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1-mini', 'o3-mini']
  },
  openrouter: {
    label: 'OpenRouter',
    base: 'https://openrouter.ai/api/v1/chat/completions',
    model: 'openai/gpt-4o',
    hint: 'sk-or-...',
    models: ['openai/gpt-4o', 'anthropic/claude-3.5-sonnet', 'google/gemini-pro-1.5']
  },
  groq: {
    label: 'Groq',
    base: 'https://api.groq.com/openai/v1/chat/completions',
    model: 'llama-3.1-405b-instruct',
    hint: 'gsk_...',
    models: ['llama-3.1-405b-instruct', 'mixtral-8x7b-32768']
  },
  deepseek: {
    label: 'DeepSeek',
    base: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-chat',
    hint: 'sk-...',
    models: ['deepseek-chat', 'deepseek-reasoner']
  },
  custom: {
    label: 'Özel',
    base: '',
    model: '',
    hint: 'API anahtarı',
    models: []
  }
};

function readLocalAiConfig() {
  try {
    const raw = localStorage.getItem(AI_CFG_KEY);
    if (!raw) return null;
    const cfg = JSON.parse(raw);
    if (!cfg || !cfg.apiKey) return null;
    return cfg;
  } catch (_) {
    return null;
  }
}

function saveLocalAiConfig(cfg) {
  localStorage.setItem(AI_CFG_KEY, JSON.stringify(cfg));
}

function clearLocalAiConfig() {
  localStorage.removeItem(AI_CFG_KEY);
}

function providerPreset(provider) {
  return AI_PROVIDERS[provider] || AI_PROVIDERS.custom;
}

function detectProviderFromKey(key, fallback) {
  const k = String(key || '').trim().toLowerCase();
  if (k.startsWith('evren_llm_')) return 'evren';
  if (k.startsWith('nvapi-')) return 'nvidia';
  if (k.startsWith('gsk_')) return 'groq';
  if (k.startsWith('sk-or-')) return 'openrouter';
  return fallback || 'evren';
}

/** AI isteklerine kullanici bazli anahtar basliklarini ekler. */
function aiHeaders(extra) {
  const headers = Object.assign({ Accept: 'application/json' }, extra || {});
  const cfg = state.aiConfig || {};
  if (cfg.apiKey && cfg.source !== 'account') {
    headers['X-AI-Key'] = cfg.apiKey;
    if (cfg.apiBase) headers['X-AI-Base'] = cfg.apiBase;
    if (cfg.model) headers['X-AI-Model'] = cfg.model;
    if (cfg.provider) headers['X-AI-Provider'] = cfg.provider;
  }
  return headers;
}

async function aiFetch(path, options) {
  const opts = options || {};
  const res = await fetch(path, {
    ...opts,
    credentials: 'same-origin',
    headers: aiHeaders(opts.headers)
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const e = new Error(err.detail || err.error || 'Sunucu hatası (' + res.status + ')');
    e.code = err.code;
    e.status = res.status;
    throw e;
  }
  return res.json();
}

function updateApiKeyState() {
  const dot = document.getElementById('apiKeyDot');
  const btn = document.getElementById('apiKeyBtn');
  const cfg = state.aiConfig || {};
  if (dot) {
    dot.classList.toggle('on', !!cfg.configured);
    dot.classList.toggle('server', !!cfg.configured && cfg.source === 'server');
    dot.title = cfg.configured ? 'API anahtarı aktif' : 'API anahtarı girilmedi';
  }
  if (btn) {
    const provider = cfg.provider ? providerPreset(cfg.provider).label : '';
    btn.title = cfg.configured
      ? 'API anahtarı aktif' +
        (cfg.source === 'account'
          ? ' (hesapta şifreli)'
          : cfg.source === 'server'
          ? ' (sunucu varsayılanı)'
          : provider
          ? ' · ' + provider
          : '')
      : 'AI API anahtarı ayarları';
  }
}

/** AI yanitindaki basit Markdown'i guvenli HTML'e cevirir. */
function renderAiMarkdown(text) {
  if (!text) return '';
  const esc = (s) =>
    String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  let html = '';
  let inList = false;
  let paragraph = [];

  const flushParagraph = () => {
    if (!paragraph.length) return;
    html += '<p>' + paragraph.join('<br>') + '</p>';
    paragraph = [];
  };
  const closeList = () => {
    if (inList) {
      html += '</ul>';
      inList = false;
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushParagraph();
      closeList();
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      flushParagraph();
      closeList();
      const level = Math.min(4, heading[1].length + 2); // h3..h6
      html += '<h' + level + '>' + inline(heading[2]) + '</h' + level + '>';
      continue;
    }
    if (/^[-*•]\s+/.test(line)) {
      flushParagraph();
      if (!inList) {
        html += '<ul>';
        inList = true;
      }
      html += '<li>' + inline(line.replace(/^[-*•]\s+/, '')) + '</li>';
      continue;
    }
    closeList();
    paragraph.push(inline(line));
  }
  flushParagraph();
  closeList();
  return html;

  function inline(s) {
    return esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`(.+?)`/g, '<code>$1</code>');
  }
}

function setAiContent(container, text) {
  if (!container) return;
  container.innerHTML = renderAiMarkdown(text);
  container.classList.add('ai-markdown');
}

function closeAIModal() {
  const modal = document.getElementById('aiModal');
  if (modal) modal.classList.add('hidden');
}

/* Formasyon kartindan direk bir hissenin AI analizini acar ve baslatir. */
async function openAIStockAnalysis(symbol) {
  const cfg = await loadAiConfig();
  if (!cfg || !cfg.configured) {
    const notice = document.getElementById('aiConfigNotice');
    if (notice) {
      notice.style.display = 'block';
      notice.textContent = 'AI analizi için önce API anahtarınızı girin.';
    }
    openAiConfigModal(true);
    return;
  }
  const modal = document.getElementById('aiModal');
  if (modal) modal.classList.remove('hidden');
  switchAITab('ai-stock');
  populateAIStockSelect();
  const sel = document.getElementById('aiStockSelect');
  if (sel) sel.value = symbol;
  const horizonSel = document.getElementById('aiHorizon');
  loadAIStock(symbol, horizonSel ? horizonSel.value : 'all');
  if (!state.aiMarketSummary) loadAIOverview();
}

const AI_MODEL_LABELS = {
  auto: 'auto — otomatik yönlendirme (önerilen)',
  'glm-5.3': 'glm-5.3 — Z.ai GLM (amiral model)',
  'deepseek-v4.1-flash': 'deepseek-v4.1-flash — DeepSeek (hızlı)',
  'deepseek-v4-flash': 'deepseek-v4-flash — DeepSeek',
  'mimo-v2.6-pro': 'mimo-v2.6-pro — Xiaomi (büyük bağlam)',
  'qwen3.8-flash-next': 'qwen3.8-flash-next — Qwen',
  'gemma-4-31b': 'gemma-4-31b — Google Gemma',
  'qwen3-vl-30b': 'qwen3-vl-30b — Qwen görsel',
  'nvidia/nemotron-3.5-super-vl-120b-a12b': 'Nemotron 3.5 Super 120B (NVIDIA)',
  'nvidia/llama-3.1-nemotron-70b-instruct': 'Nemotron 70B (NVIDIA)',
  'gpt-4o': 'GPT-4o (OpenAI)',
  'gpt-4o-mini': 'GPT-4o mini (OpenAI)',
  'gpt-4.1-mini': 'GPT-4.1 mini (OpenAI)',
  'o3-mini': 'o3-mini (OpenAI)',
  'deepseek-chat': 'deepseek-chat',
  'deepseek-reasoner': 'deepseek-reasoner'
};

function modelLabel(id) {
  return AI_MODEL_LABELS[id] || id;
}

async function loadAiConfig() {
  if (state.user) {
    try {
      const res = await fetch('/api/ai-config', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
      const cfg = res.ok ? await res.json() : {};
      if (cfg && cfg.source === 'account') {
        if (cfg.configured) {
          state.aiConfig = {
            configured: true,
            provider: cfg.provider || 'evren',
            apiKey: '',
            apiBase: cfg.apiBase || AI_PROVIDERS.evren.base,
            model: cfg.model || AI_PROVIDERS.evren.model,
            source: 'account'
          };
          updateApiKeyState();
          return state.aiConfig;
        }
        const local = readLocalAiConfig();
        if (local) {
          state.aiConfig = { ...local, configured: true, source: 'browser' };
          updateApiKeyState();
          return state.aiConfig;
        }
        state.aiConfig = {
          configured: false,
          provider: cfg.provider || 'nvidia',
          apiKey: '',
          apiBase: cfg.apiBase || AI_PROVIDERS.nvidia.base,
          model: cfg.model || AI_PROVIDERS.nvidia.model,
          source: 'account'
        };
        updateApiKeyState();
        return state.aiConfig;
      }
      const local = readLocalAiConfig();
      if (local) {
        state.aiConfig = { ...local, configured: true, source: 'browser' };
      } else {
        state.aiConfig = {
          configured: !!cfg.configured,
          provider: cfg.provider || 'nvidia',
          apiKey: '',
          apiBase: cfg.apiBase || AI_PROVIDERS.nvidia.base,
          model: cfg.model || AI_PROVIDERS.nvidia.model,
          source: cfg.source || 'server'
        };
      }
      updateApiKeyState();
      return state.aiConfig;
    } catch (_) {
      /* yerel ayara dus */
    }
  }

  const local = readLocalAiConfig();
  if (local) {
    state.aiConfig = {
      ...local,
      configured: true,
      source: 'browser'
    };
    updateApiKeyState();
    return state.aiConfig;
  }

  try {
    const res = await fetch('/api/ai-config', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' }
    });
    const cfg = res.ok ? await res.json() : {};
    state.aiConfig = {
      configured: !!cfg.configured,
      provider: cfg.provider || 'nvidia',
      apiKey: '',
      apiBase: cfg.apiBase || AI_PROVIDERS.nvidia.base,
      model: cfg.model || AI_PROVIDERS.nvidia.model,
      source: cfg.source || 'server'
    };
  } catch (_) {
    state.aiConfig = {
      configured: false,
      provider: 'nvidia',
      apiKey: '',
      apiBase: AI_PROVIDERS.nvidia.base,
      model: AI_PROVIDERS.nvidia.model,
      source: 'browser'
    };
  }
  updateApiKeyState();
  return state.aiConfig;
}

function showAiConfigMessage(text, kind) {
  const elMsg = document.getElementById('aiConfigMessage');
  if (!elMsg) return;
  elMsg.textContent = text;
  elMsg.className = 'ai-config-message ' + (kind === 'ok' ? 'ok' : 'err');
  elMsg.style.display = 'block';
}

function clearAiConfigMessage() {
  const elMsg = document.getElementById('aiConfigMessage');
  if (elMsg) {
    elMsg.style.display = 'none';
    elMsg.textContent = '';
  }
}

function fillModelOptions(provider, currentModel) {
  const sel = document.getElementById('aiConfigModel');
  const custom = document.getElementById('aiConfigModelCustom');
  if (!sel) return;
  const preset = providerPreset(provider);
  const models = (preset.models || []).slice();
  const current = String(currentModel || '').trim();
  if (current && !models.includes(current)) models.unshift(current);

  sel.innerHTML = '';
  for (const id of models) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = modelLabel(id);
    sel.appendChild(opt);
  }
  const customOpt = document.createElement('option');
  customOpt.value = '__custom__';
  customOpt.textContent = 'Özel model kimliği …';
  sel.appendChild(customOpt);

  if (custom) {
    if (current && !models.includes(current)) {
      sel.value = '__custom__';
      custom.value = current;
      custom.style.display = 'block';
    } else {
      sel.value = current || models[0] || '__custom__';
      custom.value = '';
      custom.style.display = sel.value === '__custom__' ? 'block' : 'none';
    }
  }
}

function applyProviderToForm(provider) {
  const preset = providerPreset(provider);
  const baseInput = document.getElementById('aiConfigBaseUrl');
  const keyInput = document.getElementById('aiConfigKey');
  const hint = document.getElementById('aiConfigKeyHint');
  if (baseInput && preset.base) baseInput.value = preset.base;
  if (keyInput) keyInput.placeholder = preset.hint + ' anahtarınızı girin';
  if (hint) hint.textContent = '(' + preset.hint + ')';
  fillModelOptions(provider, preset.model);
}

function openAiConfigModal(showNotice) {
  const modal = document.getElementById('aiConfigModal');
  if (modal) modal.classList.remove('hidden');
  clearAiConfigMessage();

  const cfg = state.aiConfig || {};
  // Anahtar yoksa notr varsayilan NVIDIA'dir; kullanici istedigi saglayiciyi secer.
  const provider = AI_PROVIDERS[cfg.provider] ? cfg.provider : 'nvidia';
  const preset = providerPreset(provider);
  const effectiveBase = cfg.configured ? cfg.apiBase || preset.base : preset.base;
  const effectiveModel = cfg.configured ? cfg.model || preset.model : preset.model;

  const providerSel = document.getElementById('aiConfigProvider');
  if (providerSel) providerSel.value = provider;

  const keyInput = document.getElementById('aiConfigKey');
  if (keyInput) {
    const saved = readLocalAiConfig();
    const accountKey =
      state.user && cfg.source === 'account' && cfg.configured;
    keyInput.value = '';
    keyInput.type = 'password';
    keyInput.placeholder = accountKey
      ? 'Hesabınızda kayıtlı anahtar kullanılacak (değiştirmek için yazın)'
      : saved
      ? 'Kayıtlı anahtar kullanılacak (değiştirmek için yazın)'
      : preset.hint + ' anahtarınızı girin';
  }
  const hint = document.getElementById('aiConfigKeyHint');
  if (hint) hint.textContent = '(' + preset.hint + ')';
  const toggle = document.getElementById('aiConfigKeyToggle');
  if (toggle) toggle.textContent = '👁️';

  const storeWrap = document.getElementById('aiConfigStoreAccountWrap');
  const storeCheck = document.getElementById('aiConfigStoreAccount');
  if (storeWrap) storeWrap.style.display = state.user ? 'flex' : 'none';
  if (storeCheck) storeCheck.checked = !!state.user;

  const baseInput = document.getElementById('aiConfigBaseUrl');
  if (baseInput) baseInput.value = effectiveBase;
  fillModelOptions(provider, effectiveModel);

  const notice = document.getElementById('aiConfigNotice');
  if (notice) {
    notice.style.display = showNotice ? 'block' : 'none';
    if (showNotice) notice.textContent = 'API anahtarı girilmeden AI özellikleri kullanılamaz.';
  }
}

function closeAiConfigModal() {
  const modal = document.getElementById('aiConfigModal');
  if (modal) modal.classList.add('hidden');
}

function formAiConfig() {
  const providerSel = document.getElementById('aiConfigProvider');
  const provider = providerSel ? providerSel.value : 'evren';
  const keyInput = document.getElementById('aiConfigKey');
  const saved = readLocalAiConfig();
  const apiKey = keyInput && keyInput.value.trim()
    ? keyInput.value.trim()
    : saved
    ? saved.apiKey
    : '';
  const baseInput = document.getElementById('aiConfigBaseUrl');
  const apiBase = baseInput ? baseInput.value.trim() : '';
  const modelSel = document.getElementById('aiConfigModel');
  let model = modelSel ? modelSel.value : '';
  if (model === '__custom__') {
    const custom = document.getElementById('aiConfigModelCustom');
    model = custom ? custom.value.trim() : '';
  }
  return { provider, apiKey, apiBase, model };
}

function configHeaders(cfg) {
  const headers = { Accept: 'application/json' };
  if (cfg.apiKey) headers['X-AI-Key'] = cfg.apiKey;
  if (cfg.apiBase) headers['X-AI-Base'] = cfg.apiBase;
  if (cfg.model) headers['X-AI-Model'] = cfg.model;
  if (cfg.provider) headers['X-AI-Provider'] = cfg.provider;
  return headers;
}

function hasAccountAiKey() {
  return !!(
    state.user &&
    state.aiConfig &&
    state.aiConfig.source === 'account' &&
    state.aiConfig.configured
  );
}

async function testAiConfigFromForm() {
  const cfg = formAiConfig();
  if (!cfg.apiKey && !hasAccountAiKey()) {
    showAiConfigMessage('API anahtarı girilmesi zorunludur.', 'err');
    return;
  }
  if (!cfg.apiBase) {
    showAiConfigMessage('Sunucu adresi girilmesi zorunludur.', 'err');
    return;
  }
  if (!cfg.model) {
    showAiConfigMessage('Model seçilmelidir.', 'err');
    return;
  }

  const btn = document.getElementById('aiConfigTestBtn');
  const orig = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Test ediliyor…';
  }
  clearAiConfigMessage();
  try {
    const data = await (async () => {
      const res = await fetch('/api/ai-test', {
        method: 'POST',
        headers: { ...configHeaders(cfg), 'Content-Type': 'application/json' },
        body: '{}'
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || err.error || 'Bağlantı testi başarısız');
      }
      return res.json();
    })();
    showAiConfigMessage(
      'Bağlantı başarılı · ' +
        providerPreset(data.provider || cfg.provider).label +
        ' · ' +
        (data.model || cfg.model) +
        (data.modelCount ? ' · ' + data.modelCount + ' model' : ''),
      'ok'
    );
  } catch (e) {
    showAiConfigMessage('Bağlantı hatası: ' + e.message, 'err');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = orig;
    }
  }
}

async function fetchAiModelsFromForm() {
  const cfg = formAiConfig();
  if (!cfg.apiKey && !hasAccountAiKey()) {
    showAiConfigMessage('Model listesi için API anahtarı girin.', 'err');
    return;
  }
  const btn = document.getElementById('aiConfigFetchModels');
  const orig = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Getiriliyor…';
  }
  clearAiConfigMessage();
  try {
    const res = await fetch('/api/ai-models', { headers: configHeaders(cfg) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || data.error || 'Model listesi alınamadı');
    const models = data.models || [];
    const sel = document.getElementById('aiConfigModel');
    const custom = document.getElementById('aiConfigModelCustom');
    if (sel) {
      sel.innerHTML = '';
      for (const m of models) {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = m.label || m.id;
        sel.appendChild(opt);
      }
      if (!models.length) {
        const opt = document.createElement('option');
        opt.value = cfg.model;
        opt.textContent = modelLabel(cfg.model);
        sel.appendChild(opt);
      }
      const customOpt = document.createElement('option');
      customOpt.value = '__custom__';
      customOpt.textContent = 'Özel model kimliği …';
      sel.appendChild(customOpt);
      sel.value = models.some((m) => m.id === cfg.model)
        ? cfg.model
        : models[0]
        ? models[0].id
        : '__custom__';
      if (custom) {
        custom.style.display = sel.value === '__custom__' ? 'block' : 'none';
        custom.value = sel.value === '__custom__' ? cfg.model : '';
      }
    }
    showAiConfigMessage(models.length + ' model bulundu.', 'ok');
  } catch (e) {
    showAiConfigMessage('Model listesi alınamadı: ' + e.message, 'err');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = orig;
    }
  }
}

async function saveAiConfigFromForm() {
  const cfg = formAiConfig();
  if (!cfg.apiKey) {
    showAiConfigMessage('API anahtarı girilmesi zorunludur.', 'err');
    return;
  }
  if (!cfg.apiBase) {
    showAiConfigMessage('Sunucu adresi girilmesi zorunludur.', 'err');
    return;
  }
  if (!cfg.model) {
    showAiConfigMessage('Model seçilmelidir.', 'err');
    return;
  }

  const storeCheck = document.getElementById('aiConfigStoreAccount');
  const storeAccount = !!(state.user && storeCheck && storeCheck.checked);
  state.aiMarketSummary = null;
  state.aiStockSummaries = {};

  if (storeAccount) {
    try {
      const res = await fetch('/api/auth/ai-key', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(cfg)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Anahtar hesaba kaydedilemedi');
      clearLocalAiConfig();
      state.aiConfig = {
        configured: true,
        provider: cfg.provider,
        apiBase: cfg.apiBase,
        model: cfg.model,
        apiKey: '',
        source: 'account'
      };
      updateApiKeyState();
      showAiConfigMessage('Anahtar hesabınıza şifreli kaydedildi. Bağlantı test ediliyor…', 'ok');
      try {
        const test = await fetch('/api/ai-test', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: '{}'
        });
        const testData = await test.json().catch(() => ({}));
        if (!test.ok) {
          throw new Error(testData.detail || testData.error || 'Bağlantı testi başarısız');
        }
        showAiConfigMessage(
          'Hesabınıza kaydedildi ve bağlantı başarılı · ' +
            providerPreset(testData.provider || cfg.provider).label +
            ' · ' +
            (testData.model || cfg.model),
          'ok'
        );
      } catch (e) {
        showAiConfigMessage('Hesabınıza kaydedildi ancak bağlantı hatası: ' + e.message, 'err');
      }
    } catch (e) {
      showAiConfigMessage('Kayıt başarısız: ' + e.message, 'err');
      return;
    }
  } else {
    saveLocalAiConfig(cfg);
    state.aiConfig = { ...cfg, configured: true, source: 'browser' };
    updateApiKeyState();
    showAiConfigMessage('Ayarlar bu tarayıcıya kaydedildi. Bağlantı test ediliyor…', 'ok');
    try {
      const res = await fetch('/api/ai-test', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { ...configHeaders(cfg), 'Content-Type': 'application/json' },
        body: '{}'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || data.error || 'Bağlantı testi başarısız');
      showAiConfigMessage(
        'Kaydedildi ve bağlantı başarılı · ' +
          providerPreset(data.provider || cfg.provider).label +
          ' · ' +
          (data.model || cfg.model),
        'ok'
      );
    } catch (e) {
      showAiConfigMessage('Kaydedildi ancak bağlantı hatası: ' + e.message, 'err');
    }
  }

  // Acik AI pencerelerini tazele.
  const patternModal = document.getElementById('patternModal');
  if (patternModal && !patternModal.classList.contains('hidden')) {
    loadPatterns(state.patternDir);
  }
  const aiModal = document.getElementById('aiModal');
  if (aiModal && !aiModal.classList.contains('hidden')) {
    state.aiMarketSummary = null;
    loadAIOverview(true);
    const sel = document.getElementById('aiStockSelect');
    if (sel && sel.value) {
      const h = document.getElementById('aiHorizon');
      loadAIStock(sel.value, h ? h.value : 'all', true);
    }
  }
}

async function clearAiConfigFromForm() {
  const isAccount =
    state.user && state.aiConfig && state.aiConfig.source === 'account';
  clearLocalAiConfig();
  if (isAccount) {
    try {
      await fetch('/api/auth/ai-key', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
    } catch (_) {
      /* yoksay */
    }
  }
  state.aiMarketSummary = null;
  state.aiStockSummaries = {};
  await loadAiConfig();
  clearAiConfigMessage();
  if (isAccount) {
    showAiConfigMessage('Hesabınızdaki AI anahtarı silindi.', 'ok');
  } else if (state.aiConfig.configured) {
    showAiConfigMessage('Tarayıcıdaki anahtar silindi; sunucu varsayılanı kullanılacak.', 'ok');
  } else {
    showAiConfigMessage('API anahtarı silindi. AI özellikleri için yeniden anahtar girin.', 'err');
  }
  const notice = document.getElementById('aiConfigNotice');
  if (notice && !state.aiConfig.configured) notice.style.display = 'block';
}

/* AI analizi acilmeden once: api key var mi? yoksa ayar ekranini acar. */
async function openAIModal() {
  await loadAiConfig();
  if (!state.aiConfig || !state.aiConfig.configured) {
    openAiConfigModal(true);
    return;
  }
  const modal = document.getElementById('aiModal');
  if (modal) modal.classList.remove('hidden');
  const content = document.getElementById('ai-market-content');
  if (!state.aiMarketSummary) {
    loadAIOverview();
  } else if (content && !content.innerHTML.trim()) {
    setAiContent(content, state.aiMarketSummary);
  }
  populateAIStockSelect();
}

let aiMarketToken = 0;
let aiStockToken = 0;

async function loadAIOverview(force) {
  const token = ++aiMarketToken;
  const content = document.getElementById('ai-market-content');
  const loading = document.querySelector('#ai-market .ai-loading');
  if (!state.aiConfig || !state.aiConfig.configured) {
    openAiConfigModal(true);
    return;
  }
  if (loading) {
    loading.style.display = 'block';
    loading.textContent = 'Piyasa analizi hazırlanıyor… (haberler ve formasyonlar inceleniyor)';
  }
  if (content) content.innerHTML = '';

  try {
    const data = await aiFetch('/api/ai-analysis' + (force ? '?fresh=1' : ''));
    if (token !== aiMarketToken) return;
    state.aiMarketSummary = data.summary || '';
    setAiContent(content, data.summary || 'AI analizi boş döndü.');
    const sub = document.getElementById('aiSub');
    if (sub && data.updatedAt) {
      sub.textContent =
        'Piyasa analizi · ' +
        new Date(data.updatedAt).toLocaleString('tr-TR') +
        (data.model ? ' · ' + data.model : '');
    }
  } catch (e) {
    if (token !== aiMarketToken) return;
    if (e.code === 'ai_key_missing') {
      openAiConfigModal(true);
      return;
    }
    if (content) {
      content.classList.remove('ai-markdown');
      content.textContent = 'AI piyasa analizi yüklenemedi: ' + e.message;
    }
  } finally {
    if (token === aiMarketToken && loading) loading.style.display = 'none';
  }
}

async function loadAIStock(symbol, horizon, force) {
  const token = ++aiStockToken;
  const content = document.getElementById('ai-stock-content');
  const loading = document.getElementById('aiStockLoading');
  if (!symbol) return;
  if (!state.aiConfig || !state.aiConfig.configured) {
    openAiConfigModal(true);
    return;
  }
  const horizonSel = document.getElementById('aiHorizon');
  const h = horizon || (horizonSel ? horizonSel.value : 'all') || 'all';
  const cacheKey = symbol + '|' + h;

  if (loading) {
    loading.style.display = 'block';
    loading.textContent = 'Hisse analizi hazırlanıyor… (haberler, formasyonlar ve göstergeler inceleniyor)';
  }
  if (content) content.innerHTML = '';

  if (!force && state.aiStockSummaries[cacheKey]) {
    setAiContent(content, state.aiStockSummaries[cacheKey]);
    if (loading) loading.style.display = 'none';
    return;
  }

  try {
    const data = await aiFetch(
      '/api/ai-analysis-stock?symbol=' +
        encodeURIComponent(symbol) +
        '&range=1y&horizon=' +
        encodeURIComponent(h) +
        (force ? '&fresh=1' : '')
    );
    if (token !== aiStockToken) return;
    state.aiStockSummaries[cacheKey] = data.summary || '';
    setAiContent(content, data.summary || 'AI analizi boş döndü.');
    const sub = document.getElementById('aiSub');
    if (sub && data.updatedAt) {
      sub.textContent =
        data.symbol +
        ' · ' +
        new Date(data.updatedAt).toLocaleString('tr-TR') +
        (data.model ? ' · ' + data.model : '');
    }
  } catch (e) {
    if (token !== aiStockToken) return;
    if (e.code === 'ai_key_missing') {
      openAiConfigModal(true);
      return;
    }
    if (content) {
      content.classList.remove('ai-markdown');
      content.textContent = 'AI hisse analizi yüklenemedi: ' + e.message;
    }
  } finally {
    if (token === aiStockToken && loading) loading.style.display = 'none';
  }
}

function populateAIStockSelect() {
  const select = document.getElementById('aiStockSelect');
  if (!select) return;
  select.innerHTML = '<option value="">-- Hisse secin --</option>';
  for (const s of state.items) {
    const opt = document.createElement('option');
    opt.value = s.symbol;
    opt.textContent = s.symbol + ' - ' + s.name;
    select.appendChild(opt);
  }
}

function switchAITab(tabId) {
  document.querySelectorAll('.ai-tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.tab === tabId);
  });
  document.querySelectorAll('.ai-tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === tabId);
  });
}

/* ==================================================================
 *  Baslatma
 * ================================================================== */

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const register = () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

async function init() {
  updateFavCount();
  updateSimBadge();
  registerServiceWorker();

  // Hesap oturumunu ve AI ayar durumunu kontrol et
  await loadAuth();
  await loadAiConfig();
  loadAiWatchCache();
  await loadAlertSettings();
  await loadNotifications();
  if (state.user) {
    try {
      await syncAccountData(false);
    } catch (e) {
      console.error(e);
    }
  }

  const search = document.getElementById('search');
  search.addEventListener('input', () => {
    state.search = search.value;
    applyFilter();
  });

  const favBtn = document.getElementById('favFilterBtn');
  favBtn.addEventListener('click', () => {
    state.favOnly = !state.favOnly;
    favBtn.classList.toggle('active', state.favOnly);
    applyFilter();
  });

  document.getElementById('refreshBtn').addEventListener('click', () => {
    state.chartCache.clear();
    loadOverview();
    loadNews(state.openSymbol || null);
  });

  document.getElementById('modalClose').addEventListener('click', closeModal);
  document.getElementById('modal').addEventListener('click', (e) => {
    if (e.target.id === 'modal') closeModal();
  });
  document.getElementById('patternBtn').addEventListener('click', openPatternModal);
  document.getElementById('patternClose').addEventListener('click', closePatternModal);
  // Formasyon yonu toggle butonlari (yukselis / dusus / karsilastirma)
  document.querySelectorAll('.pt-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.pt-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      loadPatterns(btn.dataset.dir);
    });
  });
  document.getElementById('patternModal').addEventListener('click', (e) => {
    if (e.target.id === 'patternModal') closePatternModal();
  });

  // Varliklarim
  updateAssetCount();
  document.getElementById('assetsBtn').addEventListener('click', openAssetsModal);
  document.getElementById('assetsClose').addEventListener('click', closeAssetsModal);
  document.getElementById('assetsModal').addEventListener('click', (e) => {
    if (e.target.id === 'assetsModal') closeAssetsModal();
  });
  document.getElementById('assetAddForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const sym = document.getElementById('assetSymbol').value;
    const qty = document.getElementById('assetQty').value;
    const price = document.getElementById('assetPrice').value;
    const date = document.getElementById('assetDate').value;
    if (!sym || !qty || !price) return;
    try {
      await addAsset({ symbol: sym, qty, buyPrice: price, buyDate: date });
      e.target.reset();
    } catch (err) {
      alert('Varlık eklenemedi: ' + err.message);
    }
  });

  // Hesap / cihazlar arasi senkron
  document.getElementById('accountBtn').addEventListener('click', openAccountModal);
  document.getElementById('accountClose').addEventListener('click', closeAccountModal);
  document.getElementById('accountModal').addEventListener('click', (e) => {
    if (e.target.id === 'accountModal') closeAccountModal();
  });
  document.querySelectorAll('.account-tab').forEach((tab) => {
    tab.addEventListener('click', () => setAccountMode(tab.dataset.mode));
  });
  document.getElementById('accountSubmit').addEventListener('click', submitAccount);
  ['accountEmail', 'accountPassword', 'accountPassword2'].forEach((id) => {
    const inp = document.getElementById(id);
    if (inp) {
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submitAccount();
        }
      });
    }
  });
  document.getElementById('accountLogoutBtn').addEventListener('click', logoutAccount);
  const passToggle = document.getElementById('accountPassToggle');
  if (passToggle) {
    passToggle.addEventListener('click', () => {
      const form = document.getElementById('accountPassForm');
      if (!form) return;
      const open = form.style.display === 'none' || !form.style.display;
      if (open) {
        form.style.display = 'flex';
        const cur = document.getElementById('accountCurrentPassword');
        if (cur) cur.focus();
      } else {
        resetAccountPasswordForm();
      }
    });
  }
  const passCancel = document.getElementById('accountPassCancel');
  if (passCancel) passCancel.addEventListener('click', resetAccountPasswordForm);
  const passSave = document.getElementById('accountPassSave');
  if (passSave) passSave.addEventListener('click', changeAccountPassword);
  ['accountCurrentPassword', 'accountNewPassword', 'accountNewPassword2'].forEach((id) => {
    const inp = document.getElementById(id);
    if (inp) {
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          changeAccountPassword();
        }
      });
    }
  });
  document.getElementById('accountImportBtn').addEventListener('click', importLocalAssets);
  document.getElementById('accountImportYes').addEventListener('click', () => resolveAccountImportPrompt(true));
  document.getElementById('accountImportNo').addEventListener('click', () => resolveAccountImportPrompt(false));

  // Takip / bildirimler
  document.getElementById('notifyBtn').addEventListener('click', openNotifyModal);
  document.getElementById('notifyClose').addEventListener('click', closeNotifyModal);
  document.getElementById('notifyModal').addEventListener('click', (e) => {
    if (e.target.id === 'notifyModal') closeNotifyModal();
  });
  document.getElementById('notifySettingsBtn').addEventListener('click', toggleNotifySettings);
  document.getElementById('notifyReadBtn').addEventListener('click', markAllNotificationsRead);
  document.getElementById('notifyClearBtn').addEventListener('click', clearNotifications);
  document.getElementById('notifySaveBtn').addEventListener('click', saveAlertSettingsFromUI);
  document.getElementById('notifyCheckBtn').addEventListener('click', () => runAiWatch(true));

  // AI Portfoy (sanal islem simulasyonu)
  document.getElementById('simBtn').addEventListener('click', openSimModal);
  document.getElementById('simClose').addEventListener('click', closeSimModal);
  document.getElementById('simModal').addEventListener('click', (e) => {
    if (e.target.id === 'simModal') closeSimModal();
  });
  document.getElementById('simRefreshBtn').addEventListener('click', () => loadSimState(false));
  document.getElementById('simLoginBtn').addEventListener('click', () => {
    closeSimModal();
    openAccountModal();
  });
  document.getElementById('simStartBtn').addEventListener('click', simStart);
  document.querySelectorAll('.sim-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchSimTab(tab.dataset.simTab));
  });
  document.querySelectorAll('.sim-view-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.simPortfolioView = btn.dataset.simView === 'paper' ? 'paper' : 'approved';
      renderSimPortfolioView();
    });
  });

  // AI Analiz butonu
  document.getElementById('aiBtn').addEventListener('click', openAIModal);
  document.getElementById('aiClose').addEventListener('click', closeAIModal);
  document.getElementById('aiModal').addEventListener('click', (e) => {
    if (e.target.id === 'aiModal') closeAIModal();
  });
  document.getElementById('apiKeyBtn').addEventListener('click', () => {
    openAiConfigModal(!state.aiConfig.configured);
  });
  document.getElementById('aiConfigBtn').addEventListener('click', () => {
    openAiConfigModal(!state.aiConfig.configured);
  });

  // AI ayarlari modal
  document.getElementById('aiConfigClose').addEventListener('click', closeAiConfigModal);
  document.getElementById('aiConfigModal').addEventListener('click', (e) => {
    if (e.target.id === 'aiConfigModal') closeAiConfigModal();
  });

  // Sifre goster/gizle
  document.getElementById('aiConfigKeyToggle').addEventListener('click', function () {
    const inp = document.getElementById('aiConfigKey');
    if (inp.type === 'password') {
      inp.type = 'text';
      this.textContent = '🙈';
    } else {
      inp.type = 'password';
      this.textContent = '👁️';
    }
  });

  // Saglayici secimi: base URL ve model listesini guncelle
  document.getElementById('aiConfigProvider').addEventListener('change', function () {
    applyProviderToForm(this.value);
  });

  // Anahtar yapistirilinca saglayiciyi otomatik algila (EVREN / NVIDIA / Groq / OpenRouter)
  const aiKeyInput = document.getElementById('aiConfigKey');
  aiKeyInput.addEventListener('input', () => {
    const key = aiKeyInput.value.trim();
    if (!/^(evren_llm_|nvapi-|gsk_|sk-or-)/i.test(key)) return;
    const detected = detectProviderFromKey(key, null);
    const providerSel = document.getElementById('aiConfigProvider');
    if (detected && providerSel && providerSel.value !== detected) {
      providerSel.value = detected;
      applyProviderToForm(detected);
    }
  });

  // Model secimi: ozel model girisi
  document.getElementById('aiConfigModel').addEventListener('change', function () {
    const custom = document.getElementById('aiConfigModelCustom');
    if (!custom) return;
    if (this.value === '__custom__') {
      custom.style.display = 'block';
      custom.focus();
    } else {
      custom.style.display = 'none';
      custom.value = '';
    }
  });

  document.getElementById('aiConfigFetchModels').addEventListener('click', fetchAiModelsFromForm);
  document.getElementById('aiConfigTestBtn').addEventListener('click', testAiConfigFromForm);
  document.getElementById('aiConfigSaveBtn').addEventListener('click', saveAiConfigFromForm);
  document.getElementById('aiConfigClearBtn').addEventListener('click', clearAiConfigFromForm);

  // AI analizini yenile
  document.getElementById('aiRefreshBtn').addEventListener('click', () => {
    const activeTab = document.querySelector('.ai-tab.active');
    if (activeTab && activeTab.dataset.tab === 'ai-stock') {
      const sel = document.getElementById('aiStockSelect');
      const h = document.getElementById('aiHorizon');
      if (sel && sel.value) loadAIStock(sel.value, h ? h.value : 'all', true);
    } else {
      state.aiMarketSummary = null;
      loadAIOverview(true);
    }
  });

  // AI sekmeleri
  document.querySelectorAll('.ai-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      switchAITab(tab.dataset.tab);
      if (tab.dataset.tab === 'ai-stock') {
        const sel = document.getElementById('aiStockSelect');
        const h = document.getElementById('aiHorizon');
        if (sel && sel.value) loadAIStock(sel.value, h ? h.value : 'all');
      }
    });
  });

  // Hisse analiz butonu
  document.getElementById('aiAnalyzeStockBtn').addEventListener('click', () => {
    const sel = document.getElementById('aiStockSelect');
    const h = document.getElementById('aiHorizon');
    if (sel && sel.value) loadAIStock(sel.value, h ? h.value : 'all');
  });

  // Vade degisimi: secili hisse varsa yeni vadeyle analiz et
  document.getElementById('aiHorizon').addEventListener('change', () => {
    const sel = document.getElementById('aiStockSelect');
    const h = document.getElementById('aiHorizon');
    if (sel && sel.value) loadAIStock(sel.value, h ? h.value : 'all');
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal();
      closePatternModal();
      closeAssetsModal();
      closeAIModal();
      closeAiConfigModal();
      closeAccountModal();
      closeNotifyModal();
      closeSimModal();
    }
  });

  window.addEventListener('focus', resetTicketTitle);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) resetTicketTitle();
  });

  loadOverview();
  loadNews(null);

  // AI analizi yalnizca kullanici AI penceresini actiginda calisir (kota tasarrufu).

  // Anlik guncelleme: her 60 saniyede bir fiyatlari yenile
  setInterval(() => {
    loadOverview();
    if (state.user) {
      loadNotifications();
      loadSimState(true);
    }
    document.getElementById('autoRefreshInfo').textContent =
      'Otomatik yenileme: 60 sn';
  }, 60 * 1000);
  document.getElementById('autoRefreshInfo').textContent =
    'Otomatik yenileme: 60 sn';

  // Takip motoru: fiyat uyarilari loadOverview icinde, AI kontrolu ayri zamanlayici
  scheduleAiWatch();
  refreshNotifyBadge();
  renderNotifications();
  updateAiWatchStatus();
}

document.addEventListener('DOMContentLoaded', init);
