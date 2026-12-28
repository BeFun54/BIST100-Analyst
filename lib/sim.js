'use strict';

/**
 * AI Portfoy — sanal (paper) islem simulasyonu.
 *
 * - Baslangic: 5.000 TL, long-only, komisyonsuz.
 * - Karar: BIST seansinda saat basi (10:05–17:05, Istanbul).
 * - Fiyat: /api/overview anlik fiyatlari (Yahoo, gecikmeli olabilir).
 * - Hafta: Pazartesi–Cuma; Cuma 18:30'da haftalik rapor kapanir, pozisyonlar
 *   devam eder (bütce sifirlanmaz).
 * - Sadece hesap kullanicilari; AI anahtari hesaba kayitli olmali (veya
 *   sunucu varsayilani).
 */

const crypto = require('crypto');
const db = require('./db');
const ai = require('./ai');
const yahoo = require('./yahoo');
const news = require('./news');
const teknik = require('./teknik');
const { bySymbol } = require('../data/bist100');

const INITIAL_CASH = 5000;
const DEFAULT_INTERVAL = 60;
const ALLOWED_INTERVALS = [15, 30, 60, 120, 240];
const MIN_BUDGET = 1000;
const MAX_BUDGET = 1000000;
const MARKET_OPEN_MIN = 10 * 60 + 5; // 10:05
const MARKET_LAST_MIN = 17 * 60 + 55; // 17:55
const WEEK_CLOSE_MIN = 18 * 60 + 30; // Cuma 18:30
const MAX_ACTIONS = 8;
const NEWS_MAX_SYMBOLS = 14;
const NEWS_PER_SYMBOL = 3;
const TIME_ZONE = 'Europe/Istanbul';
const ISTANBUL_OFFSET_MIN = 180; // UTC+3 (yaz saati yok)

let deps = {
  getOverview: null,
  getFormations: null,
  getAiOverrides: null
};

const runningUsers = new Set();
let schedulerTimer = null;
let ticking = false;
let marketCache = { at: 0, date: null, open: false, state: null, quoteTime: null };
let indexCache = { at: 0, data: null };
const newsCache = new Map();

/* ---------------------- yarı otomatik güvenlik ---------------------- */

const NEGATIVE_NEWS_RE =
  /soruşturma|inceleme başlat|dava|ceza|iflas|konkordato|zarar|düşüş|gerileme|kayıp|hedef fiyat indir|hedef fiyat düşür|not indir|not düşür|bedelli|seyreltme|istifa|uyarı|iptal|fesih|haciz|borç yapılandır|satış baskısı|kriz|çöküş|olumsuz|düşürdü|indirdi/;
const POSITIVE_NEWS_RE =
  /kâr|kar açıkl|kârını|kârı|artış|yükseliş|rekor|hedef fiyat yükselt|hedef fiyat artır|al tavsiye|ihale|anlaşma|yatırım|temettü|geri alım|güçlü|olumlu|büyüme|ihracat|sipariş/;

const SEMI_MARKET_DAY_MIN = -1.2;
const SEMI_MIN_TECH_SCORE = 70;
const SEMI_MAX_DIST_SMA20 = 6;
const SEMI_MIN_RR = 1.5;
const SEMI_MIN_CONFIDENCE = 70;
const SEMI_MIN_UP_PROB = 60;
const SEMI_MAX_DOWN_PROB = 35;

function clampPct(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!isFinite(n)) return null;
  return Math.round(Math.max(0, Math.min(100, n)));
}

/** Başlıklardan sembol bazlı kaba haber riski çıkarır (yarı otomatik kapı için). */
function newsRiskScan(items) {
  const map = new Map();
  for (const it of items || []) {
    const symbol = String((it && it.symbol) || '').toUpperCase().trim();
    if (!symbol) continue;
    if (!map.has(symbol)) {
      map.set(symbol, { negativeHits: 0, positiveHits: 0, hits: [] });
    }
    const row = map.get(symbol);
    const title = String((it && it.title) || '').trim();
    const lower = title.toLocaleLowerCase('tr');
    if (NEGATIVE_NEWS_RE.test(lower)) {
      row.negativeHits++;
      if (row.hits.length < 3) row.hits.push(title.slice(0, 90));
    } else if (POSITIVE_NEWS_RE.test(lower)) {
      row.positiveHits++;
    }
  }
  return map;
}

function semiContextFromInput(input) {
  const technicals = input && input.technicals ? input.technicals : null;
  return {
    market: technicals && technicals.market ? technicals.market : null,
    breadth: (input && input.breadth) || {},
    newsBySymbol: newsRiskScan((input && input.news) || [])
  };
}

/**
 * Bir alım/satım işleminin "yarı otomatik" kapsamına girip girmediğini
 * nesnel kriterlerle değerlendirir. Amaç: yalnızca piyasa desteği varken,
 * trend/momentum/hacim/risk-ödül teyidi güçlü, aşırı uzanmamış ve haber
 * riski düşük alımları öne çıkarmak. Son onay her zaman kullanıcıdadır.
 */
function evaluateSemiAuto(args) {
  const o = args || {};
  const side = String(o.side || '').toLowerCase();
  const snap = o.snap || null;
  const market = o.market || null;
  const breadth = o.breadth || {};
  const newsScan = o.newsScan || { negativeHits: 0, positiveHits: 0, hits: [] };
  const confidence = Number.isFinite(Number(o.confidence)) ? Number(o.confidence) : null;
  const price = Number(o.price);
  const stop = o.stop != null && isFinite(Number(o.stop)) ? Number(o.stop) : null;
  const target = o.target != null && isFinite(Number(o.target)) ? Number(o.target) : null;
  const newsRisk = ['low', 'medium', 'high'].includes(String(o.newsRisk || ''))
    ? String(o.newsRisk)
    : null;

  const upProvided = clampPct(o.upProb);
  const downProvided = clampPct(o.downProb);
  const derived = upProvided == null || downProvided == null;
  const techScore = snap && snap.score != null ? Number(snap.score) : null;
  const rr = snap && snap.rr != null ? Number(snap.rr) : null;
  const confForDerive = confidence == null ? 60 : confidence;
  const derivedUp = Math.max(
    30,
    Math.min(
      85,
      Math.round(
        45 +
          ((techScore == null ? 50 : techScore) - 50) * 0.7 +
          ((rr == null ? 1 : rr) - 1) * 8 +
          (confForDerive - 60) * 0.2
      )
    )
  );
  const derivedDown = Math.max(10, Math.min(60, 100 - derivedUp - 15));
  const upProb = upProvided == null ? derivedUp : upProvided;
  const downProb = downProvided == null ? derivedDown : downProvided;

  if (side === 'sell') {
    return {
      eligible: false,
      grade: 'kapsam_disi',
      score: 0,
      side: 'sell',
      checks: [],
      blockers: ['Satış emri — yarı otomatik kapsam dışı, manuel onay'],
      upProb,
      downProb,
      probabilitySource: derived ? 'teknik' : 'ai',
      newsRisk: newsRisk || 'unknown',
      techScore,
      rr,
      setup: snap ? snap.setup : null
    };
  }

  const checks = [];
  const add = (key, label, pass, detail) => {
    checks.push({ key, label, pass: !!pass, detail: detail || '' });
  };

  if (side !== 'buy') {
    return {
      eligible: false,
      grade: 'riskli',
      score: 0,
      side,
      checks: [],
      blockers: ['Geçersiz yön'],
      upProb,
      downProb,
      probabilitySource: derived ? 'teknik' : 'ai',
      newsRisk: newsRisk || 'unknown',
      techScore,
      rr,
      setup: snap ? snap.setup : null
    };
  }

  if (!snap) {
    return {
      eligible: false,
      grade: 'riskli',
      score: 0,
      side,
      checks: [],
      blockers: ['Teknik veri yok — yarı otomatik kapsam dışı'],
      upProb,
      downProb,
      probabilitySource: derived ? 'teknik' : 'ai',
      newsRisk: newsRisk || 'unknown',
      techScore: null,
      rr: null,
      setup: null
    };
  }

  // 1) Piyasa rejimi ve iştah
  add(
    'marketRegime',
    'Piyasa rejimi risk-on',
    !!market && market.regime === 'risk-on',
    market ? 'XU100 ' + (market.regime || '-') : 'endeks verisi yok'
  );
  add(
    'marketDay',
    'Endeks günü sert düşüşte değil',
    !!market &&
      market.dayChangePct != null &&
      Number(market.dayChangePct) > SEMI_MARKET_DAY_MIN,
    market && market.dayChangePct != null
      ? 'XU100 günlük %' + round(market.dayChangePct, 2)
      : 'veri yok'
  );
  const upCount = Number(breadth.up) || 0;
  const downCount = Number(breadth.down) || 0;
  add(
    'breadth',
    'Piyasa genişliği olumlu',
    upCount + downCount > 0 && upCount >= downCount,
    upCount + ' yükselen / ' + downCount + ' düşen'
  );

  // 2) Hisse trendi ve momentumu
  add(
    'trend',
    'SMA20 > SMA50 ve fiyat SMA20 üzeri',
    snap.sma20 != null &&
      snap.sma50 != null &&
      snap.price > snap.sma20 &&
      snap.sma20 > snap.sma50,
    'fiyat ' + round(snap.price, 2) + ' · SMA20 ' + round(snap.sma20, 2) + ' · SMA50 ' + round(snap.sma50, 2)
  );
  add(
    'longTrend',
    'SMA200 üzerinde',
    snap.sma200 == null || snap.price > snap.sma200,
    snap.sma200 == null ? 'SMA200 verisi yok' : 'SMA200 ' + round(snap.sma200, 2)
  );
  add(
    'score',
    'Teknik skor ≥ ' + SEMI_MIN_TECH_SCORE,
    snap.score != null && snap.score >= SEMI_MIN_TECH_SCORE,
    'skor ' + (snap.score == null ? '-' : snap.score)
  );
  add(
    'rsi',
    'RSI 50-69 (aşırı alım değil)',
    snap.rsi14 != null && snap.rsi14 >= 50 && snap.rsi14 <= 69,
    snap.rsi14 == null ? 'veri yok' : 'RSI ' + snap.rsi14
  );
  add(
    'macd',
    'MACD histogram pozitif',
    snap.macdHist != null && snap.macdHist > 0,
    snap.macdHist == null ? 'veri yok' : 'hist ' + round(snap.macdHist, 3)
  );
  add(
    'adx',
    'ADX ≥ 20 ve +DI > -DI',
    snap.adx14 != null &&
      snap.adx14 >= 20 &&
      snap.plusDI != null &&
      snap.minusDI != null &&
      snap.plusDI > snap.minusDI,
    snap.adx14 == null
      ? 'veri yok'
      : 'ADX ' + snap.adx14 + ' · +DI ' + snap.plusDI + ' / -DI ' + snap.minusDI
  );
  add(
    'volume',
    'Hacim teyidi (x1.15+)',
    (snap.volRatio != null && snap.volRatio >= 1.15) || snap.volumeConfirmed === true,
    snap.volRatio == null ? 'veri yok' : 'hacim x' + snap.volRatio
  );
  add(
    'notOverextended',
    'Aşırı uzanmamış (SMA20 +%6 altı)',
    !snap.overextended &&
      snap.distSma20 != null &&
      snap.distSma20 <= (snap.breakout ? 8 : SEMI_MAX_DIST_SMA20),
    snap.distSma20 == null ? 'veri yok' : 'SMA20 farkı %' + round(snap.distSma20, 2)
  );
  add(
    'notPeak',
    '20 günlük zirve bölgesinde değil',
    !(snap.pos20 != null && snap.pos20 >= 88 && !snap.breakout),
    snap.pos20 == null ? 'veri yok' : '20g konum %' + round(snap.pos20, 1)
  );
  add(
    'momentum',
    'Kısa vadede aşırı prim yok',
    snap.momentum5 == null || snap.momentum5 <= 9 || snap.breakout === true,
    snap.momentum5 == null ? 'veri yok' : '5g %' + round(snap.momentum5, 2)
  );

  // 3) Risk/ödül ve seviyeler
  add(
    'rr',
    'Risk/ödül ≥ ' + SEMI_MIN_RR,
    rr != null && rr >= SEMI_MIN_RR,
    rr == null ? 'veri yok' : 'R/R ' + round(rr, 2)
  );
  add(
    'levels',
    'Stop ve hedef tutarlı (hedef +%3 üzeri)',
    stop != null &&
      target != null &&
      price > 0 &&
      stop < price &&
      target > price &&
      ((target - price) / price) * 100 >= 3,
    stop != null && target != null
      ? 'stop ' + stop + ' · hedef ' + target
      : 'stop/hedef eksik'
  );

  // 4) AI güveni, olasılıklar ve haber riski
  add(
    'confidence',
    'AI güveni ≥ %' + SEMI_MIN_CONFIDENCE,
    confidence != null && confidence >= SEMI_MIN_CONFIDENCE,
    confidence == null ? 'belirtilmedi' : '%' + confidence
  );
  add(
    'probabilities',
    'Yükseliş olasılığı ≥ %' +
      SEMI_MIN_UP_PROB +
      ', düşüş ≤ %' +
      SEMI_MAX_DOWN_PROB,
    upProb >= SEMI_MIN_UP_PROB && downProb <= SEMI_MAX_DOWN_PROB && upProb > downProb,
    'yükseliş %' +
      upProb +
      ' / düşüş %' +
      downProb +
      (derived ? ' (teknik türetim)' : ' (AI)')
  );
  add(
    'news',
    'Haber riski düşük/orta',
    newsRisk !== 'high' && newsScan.negativeHits === 0,
    newsScan.negativeHits > 0
      ? newsScan.negativeHits + ' olumsuz başlık'
      : newsRisk
      ? 'AI haber riski: ' + newsRisk
      : 'belirgin olumsuz haber yok'
  );

  const passed = checks.filter((c) => c.pass).length;
  const eligible = passed === checks.length;
  const blockers = checks
    .filter((c) => !c.pass)
    .map((c) => c.label + (c.detail ? ' (' + c.detail + ')' : ''));
  const score = checks.length ? Math.round((passed / checks.length) * 100) : 0;
  let grade = 'riskli';
  if (eligible) grade = 'hazir';
  else if (score >= 70) grade = 'izle';

  return {
    eligible,
    grade,
    score,
    side,
    checks,
    blockers,
    upProb,
    downProb,
    probabilitySource: derived ? 'teknik' : 'ai',
    newsRisk: newsRisk || 'unknown',
    newsHits: newsScan.hits || [],
    techScore,
    rr,
    setup: snap.setup || null
  };
}

/* ----------------------------- zaman ------------------------------- */

function pad(n) {
  return String(n).padStart(2, '0');
}

function istanbulParts(date) {
  const d = date instanceof Date ? date : new Date();
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false
  });
  const parts = {};
  for (const p of fmt.formatToParts(d)) parts[p.type] = p.value;
  const hour = Number(parts.hour);
  const minute = Number(parts.minute);
  return {
    date: parts.year + '-' + parts.month + '-' + parts.day,
    hour,
    minute,
    minutes: hour * 60 + minute,
    weekday: parts.weekday
  };
}

function weekdayFromDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 Pazar
}

function isWeekdayDate(dateStr) {
  const d = weekdayFromDate(dateStr);
  return d >= 1 && d <= 5;
}

function isWeekdayName(name) {
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].includes(name);
}

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

function mondayOf(dateStr) {
  const dow = weekdayFromDate(dateStr);
  const diff = dow === 0 ? -6 : 1 - dow;
  return addDays(dateStr, diff);
}

/** Hafta anahtari: hafta ici bu haftanin Pazartesi'si, hafta sonu gelecek Pazartesi. */
function weekStartFor(parts) {
  if (isWeekdayName(parts.weekday)) return mondayOf(parts.date);
  let d = parts.date;
  do {
    d = addDays(d, 1);
  } while (!isWeekdayDate(d));
  return d;
}

/** Istanbul yerel saatini epoch ms'e cevirir (UTC+3 sabit). */
function slotEpoch(dateStr, hour, minute) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d, hour, minute, 0, 0) - ISTANBUL_OFFSET_MIN * 60000;
}

function weekStartEpoch(weekStart) {
  return slotEpoch(weekStart, 0, 0);
}

function nextWeekdayStart(parts) {
  let d = parts.date;
  do {
    d = addDays(d, 1);
  } while (!isWeekdayDate(d));
  return { at: slotEpoch(d, 10, 5), label: d + ' 10:05' };
}

/**
 * Sanal portfoy icin bir sonraki karar zamani.
 * intervalMin: hesabin karar sikligi; lastRunAt: son karar epoch ms.
 */
function nextRunInfo(parts, intervalMin, lastRunAt, nowMs) {
  const interval = Number(intervalMin) || DEFAULT_INTERVAL;
  const now = Number(nowMs) || Date.now();
  if (!isWeekdayName(parts.weekday)) return nextWeekdayStart(parts);

  const todayStart = slotEpoch(parts.date, 10, 5);
  const todayEnd = slotEpoch(parts.date, 17, 55);

  if (now < todayStart) {
    return { at: todayStart, label: parts.date + ' 10:05' };
  }
  if (now > todayEnd) return nextWeekdayStart(parts);

  let due;
  const last = Number(lastRunAt) || 0;
  if (last < todayStart) {
    // Gunun ilk karari: 10:05 (gun icinde basladiysa hemen).
    due = todayStart;
  } else {
    due = last + interval * 60000;
  }
  if (due <= now) due = now;
  if (due > todayEnd) return nextWeekdayStart(parts);
  return { at: due, label: timeLabel(due) };
}

function timeLabel(ms) {
  const p = istanbulParts(new Date(Number(ms) || Date.now()));
  return p.date + ' ' + pad(p.hour) + ':' + pad(p.minute);
}

/* ----------------------------- piyasa ------------------------------ */

async function getMarketStatus() {
  const now = Date.now();
  const parts = istanbulParts();
  if (now - marketCache.at < 60 * 1000 && marketCache.date === parts.date) {
    return marketCache;
  }

  let open =
    isWeekdayName(parts.weekday) &&
    parts.minutes >= 10 * 60 &&
    parts.minutes <= 18 * 60;
  let state = null;
  let quoteTime = null;

  try {
    const quotes = await yahoo.getQuotes(['XU100.IS']);
    const q = quotes['XU100.IS'] || {};
    state = q.marketState || null;
    if (q.regularMarketTime) {
      quoteTime = new Date(q.regularMarketTime * 1000);
      const qp = istanbulParts(quoteTime);
      // Tatil veya eski kotasyon: gun farkliysa kapali say.
      if (qp.date !== parts.date) {
        open = false;
      } else if (
        open &&
        parts.hour === 10 &&
        parts.minute >= 5 &&
        qp.minutes < 10 * 60
      ) {
        // 10:00 oncesi kotasyonla ilk saatte islem yapma.
        open = false;
      } else if (open && Date.now() - quoteTime.getTime() > 45 * 60 * 1000) {
        // Veri 45 dakikadan eskiyse guvenli tarafta kal.
        open = false;
      }
    } else {
      // Kotasyon zamani yoksa (tatil/veri sorunu) AI cagrisi yapma.
      open = false;
    }
  } catch (_) {
    // Kota alinamazsa guvenli tarafta kal; sonraki denemede tekrar bakar.
    open = false;
  }

  marketCache = {
    at: now,
    date: parts.date,
    open,
    state,
    quoteTime: quoteTime ? quoteTime.toISOString() : null
  };
  return marketCache;
}

async function getIndexData() {
  if (Date.now() - indexCache.at < 60 * 1000) return indexCache.data;
  let data = null;
  try {
    const quotes = await yahoo.getQuotes(['XU100.IS']);
    const q = quotes['XU100.IS'] || {};
    if (q.regularMarketPrice != null) {
      data = {
        price: round(q.regularMarketPrice, 2),
        changePercent:
          q.regularMarketChangePercent != null
            ? round(q.regularMarketChangePercent, 2)
            : null,
        weekChangePercent: null
      };
    }
  } catch (_) {
    data = null;
  }
  indexCache = { at: Date.now(), data };
  return data;
}

async function getSimNews(symbols) {
  const unique = [...new Set(symbols)].slice(0, NEWS_MAX_SYMBOLS);
  const out = [];
  for (const sym of unique) {
    const cached = newsCache.get(sym);
    if (cached && Date.now() - cached.at < 10 * 60 * 1000) {
      out.push(...cached.items);
      continue;
    }
    try {
      const stock = bySymbol[sym];
      const query = stock ? '"' + stock.name + '" OR ' + sym : sym;
      const items = await news.getNews(query, { days: 7, limit: NEWS_PER_SYMBOL });
      const mapped = (items || []).slice(0, NEWS_PER_SYMBOL).map((n) => ({
        symbol: sym,
        title: n.title,
        source: n.source,
        publishedAt: n.publishedAt
      }));
      newsCache.set(sym, { at: Date.now(), items: mapped });
      out.push(...mapped);
    } catch (_) {
      /* haber alinamazsa devam */
    }
  }
  return out.slice(0, NEWS_MAX_SYMBOLS * NEWS_PER_SYMBOL);
}

/* --------------------------- hesaplama ----------------------------- */

function round(n, d = 2) {
  const f = Math.pow(10, d);
  return Math.round(Number(n) * f) / f;
}

function priceMapFromOverview(overview) {
  const map = new Map();
  for (const it of (overview && overview.items) || []) {
    if (it.price != null && isFinite(Number(it.price))) {
      map.set(it.symbol, Number(it.price));
    }
  }
  return map;
}

function computeEquity(cash, positions, priceMap) {
  let total = Number(cash) || 0;
  for (const p of positions || []) {
    const price = priceMap.get(p.symbol);
    const value = price != null && isFinite(price) ? price : Number(p.avgCost) || 0;
    total += value * (Number(p.qty) || 0);
  }
  return round(total, 2);
}

function computeUnrealized(positions, priceMap) {
  let total = 0;
  for (const p of positions || []) {
    const price = priceMap.get(p.symbol);
    const cur = price != null && isFinite(price) ? price : Number(p.avgCost) || 0;
    total += (cur - (Number(p.avgCost) || 0)) * (Number(p.qty) || 0);
  }
  return round(total, 2);
}

/* --------------------------- AI girdisi ---------------------------- */

async function buildDecisionInput(userId, account, positions, overview) {
  const parts = istanbulParts();
  const items = (overview && overview.items) || [];
  const byItem = new Map(items.map((it) => [it.symbol, it]));
  const priceMap = priceMapFromOverview(overview);

  const pos = positions.map((p) => {
    const item = byItem.get(p.symbol) || {};
    const price = priceMap.has(p.symbol) ? priceMap.get(p.symbol) : null;
    const pnlPct =
      price != null && p.avgCost > 0 ? ((price - p.avgCost) / p.avgCost) * 100 : null;
    return {
      symbol: p.symbol,
      qty: p.qty,
      avgCost: round(p.avgCost, 2),
      price: price == null ? null : round(price, 2),
      pnlPct: pnlPct == null ? null : round(pnlPct, 2),
      dayChangePercent: item.changePercent == null ? null : item.changePercent,
      weekChangePercent: item.weekChangePercent == null ? null : item.weekChangePercent,
      openedAt: p.openedAt
    };
  });

  const stocks = items
    .filter((it) => it.price != null)
    .map((it) => ({
      symbol: it.symbol,
      price: round(it.price, 2),
      day: it.changePercent == null ? 0 : it.changePercent,
      week: it.weekChangePercent == null ? 0 : it.weekChangePercent,
      month: it.monthChangePercent == null ? 0 : it.monthChangePercent
    }));

  let formations = [];
  try {
    const all = deps.getFormations ? await deps.getFormations() : null;
    if (all) {
      for (const dir of ['bullish', 'bearish']) {
        for (const f of all[dir] || []) {
          formations.push({
            symbol: f.symbol,
            patternName: f.patternName,
            direction: f.direction || dir,
            upsidePct: f.upsidePct,
            targetPrice: f.targetPrice,
            confidence: f.confidence,
            eta: f.eta
          });
        }
      }
      formations.sort((a, b) => (b.confidence || 0) - (a.confidence || 0));
      formations = formations.slice(0, 24);
    }
  } catch (_) {
    formations = [];
  }

  let up = 0;
  let down = 0;
  let flat = 0;
  for (const it of items) {
    const c = Number(it.changePercent);
    if (!isFinite(c)) continue;
    if (c > 0.1) up++;
    else if (c < -0.1) down++;
    else flat++;
  }

  let technicals = null;
  try {
    technicals = await teknik.getTechnicals({
      holdings: positions.map((p) => p.symbol)
    });
  } catch (e) {
    technicals = null;
  }

  // Haber kapsamı: açık pozisyonlar + en hareketli hisseler + teknik adaylar.
  // Böylece AI, alım kararı verebileceği adayların haberlerini de görür.
  const newsSymbols = pos.map((p) => p.symbol);
  stocks
    .slice()
    .sort((a, b) => Math.abs(b.week || 0) - Math.abs(a.week || 0))
    .slice(0, 4)
    .forEach((s) => newsSymbols.push(s.symbol));
  if (technicals && Array.isArray(technicals.candidates)) {
    technicals.candidates.slice(0, 6).forEach((c) => {
      if (c && c.symbol) newsSymbols.push(c.symbol);
    });
  }
  const newsItems = await getSimNews(newsSymbols);

  const lastDecisions = db.listSimDecisions(userId, 4).map((d) => ({
    time: timeLabel(d.createdAt).slice(11),
    summary: d.summary,
    actions: (d.actions || []).map((a) => ({
      side: a.side,
      symbol: a.symbol,
      qty: a.qty || a.requestedQty || 0,
      status: a.status
    }))
  }));

  return {
    date: parts.date,
    time: pad(parts.hour) + ':' + pad(parts.minute),
    initialCash: account.initialCash,
    cash: round(account.cash, 2),
    equity: computeEquity(account.cash, positions, priceMap),
    weekStart: weekStartFor(parts),
    positions: pos,
    stocks,
    formations,
    news: newsItems,
    technicals,
    index: await getIndexData(),
    breadth: { up, down, flat },
    lastDecisions
  };
}

/* --------------------------- islem motoru -------------------------- */

function applyDecision(userId, account, positions, decision, priceMap, technicals, input) {
  const decisionId = crypto.randomUUID();
  const actionsLog = [];
  const posMap = new Map(positions.map((p) => [p.symbol, { ...p }]));
  let cash = Number(account.cash) || 0;
  const equityBefore = computeEquity(cash, positions, priceMap);
  const techBySymbol = (technicals && technicals.bySymbol) || {};
  const semiCtx = semiContextFromInput(input);
  const MAX_POSITIONS = 6;
  const MAX_WEIGHT = 0.25;

  const rawActions = Array.isArray(decision.actions)
    ? decision.actions.slice(0, MAX_ACTIONS)
    : [];
  const ordered = [];
  for (const side of ['sell', 'buy']) {
    for (const a of rawActions) {
      if (String((a && a.side) || '').toLowerCase() === side) ordered.push(a);
    }
  }
  for (const a of rawActions) {
    const side = String((a && a.side) || '').toLowerCase();
    if (side !== 'sell' && side !== 'buy') ordered.push(a);
  }

  const result = db.withTransaction(() => {
    for (const raw of ordered) {
      const side = String((raw && raw.side) || '').toLowerCase();
      const symbol = String((raw && raw.symbol) || '').toUpperCase().trim();
      const reason = String((raw && raw.reason) || '').slice(0, 180);
      const confidenceRaw = Number(raw && raw.confidence);
      const confidence = isFinite(confidenceRaw)
        ? Math.max(0, Math.min(100, Math.round(confidenceRaw)))
        : null;
      const requestedQty = Math.floor(Number(raw && raw.qty));
      const price = priceMap.has(symbol) ? Number(priceMap.get(symbol)) : null;
      const snap = techBySymbol[symbol] || null;
      const rawStop = Number(raw && raw.stop);
      const rawTarget = Number(raw && raw.target);
      const stop =
        side === 'buy'
          ? isFinite(rawStop) && rawStop > 0 && price != null && rawStop < price
            ? round(rawStop, 2)
            : snap && snap.stop != null && snap.stop < price
            ? snap.stop
            : null
          : null;
      const target =
        side === 'buy'
          ? isFinite(rawTarget) && rawTarget > 0 && price != null && rawTarget > price
            ? round(rawTarget, 2)
            : snap && snap.target != null && snap.target > price
            ? snap.target
            : null
          : null;
      const upProb = clampPct(raw && raw.upProb);
      const downProb = clampPct(raw && raw.downProb);
      const newsRiskRaw = String((raw && raw.newsRisk) || '').toLowerCase();
      const newsRisk = ['low', 'medium', 'high'].includes(newsRiskRaw)
        ? newsRiskRaw
        : null;
      const newsNote = String((raw && raw.newsNote) || '').slice(0, 160);
      const newsScan = semiCtx.newsBySymbol.get(symbol) || {
        negativeHits: 0,
        positiveHits: 0,
        hits: []
      };
      const semi = evaluateSemiAuto({
        side,
        confidence,
        upProb,
        downProb,
        newsRisk,
        snap,
        market: semiCtx.market,
        breadth: semiCtx.breadth,
        newsScan,
        price,
        stop,
        target
      });
      const base = {
        side,
        symbol,
        requestedQty: isFinite(requestedQty) ? requestedQty : null,
        price: price == null ? null : round(price, 2),
        stop,
        target,
        setup: snap ? snap.setup : null,
        reason,
        confidence,
        upProb,
        downProb,
        newsRisk,
        newsNote,
        semi
      };

      if (side !== 'buy' && side !== 'sell') {
        actionsLog.push({ ...base, status: 'rejected', error: 'Geçersiz yön' });
        continue;
      }
      if (!bySymbol[symbol]) {
        actionsLog.push({ ...base, status: 'rejected', error: 'Bilinmeyen sembol' });
        continue;
      }
      if (price == null || !isFinite(price) || price <= 0) {
        actionsLog.push({ ...base, status: 'rejected', error: 'Fiyat bulunamadı' });
        continue;
      }
      if (!requestedQty || requestedQty <= 0) {
        actionsLog.push({ ...base, status: 'rejected', error: 'Adet geçersiz' });
        continue;
      }

      if (side === 'sell') {
        const pos = posMap.get(symbol);
        if (!pos || pos.qty < 1) {
          actionsLog.push({ ...base, status: 'rejected', error: 'Elde bu hisse yok' });
          continue;
        }
        const qty = Math.min(requestedQty, Math.floor(pos.qty));
        if (qty <= 0) {
          actionsLog.push({ ...base, status: 'rejected', error: 'Satılabilir adet yok' });
          continue;
        }
        const amount = round(price * qty, 2);
        const realized = round((price - pos.avgCost) * qty, 2);
        cash = round(cash + amount, 2);
        db.insertSimTrade(userId, {
          symbol,
          side: 'sell',
          qty,
          price: round(price, 2),
          amount,
          realizedPnl: realized,
          reason,
          confidence,
          decisionId,
          createdAt: Date.now()
        });
        const remaining = Math.floor(pos.qty) - qty;
        if (remaining <= 0) {
          posMap.delete(symbol);
          db.deleteSimPosition(userId, symbol);
        } else {
          pos.qty = remaining;
          db.upsertSimPosition(userId, symbol, remaining, pos.avgCost, pos.openedAt);
        }
        actionsLog.push({
          ...base,
          qty,
          amount,
          realizedPnl: realized,
          status: 'executed'
        });
      } else {
        const prev = posMap.get(symbol);
        if (snap) {
          if (snap.overextended && !snap.breakout) {
            const bits = [];
            if (snap.rsi14 != null) bits.push('RSI ' + snap.rsi14);
            if (snap.distSma20 != null) bits.push('SMA20 +%' + snap.distSma20);
            actionsLog.push({
              ...base,
              status: 'rejected',
              error:
                'Teknik filtre: aşırı uzanmış' +
                (bits.length ? ' (' + bits.join(', ') + ')' : '')
            });
            continue;
          }
          if (
            snap.downtrend &&
            snap.adx14 != null &&
            snap.adx14 >= 25 &&
            snap.minusDI != null &&
            snap.plusDI != null &&
            snap.minusDI > snap.plusDI
          ) {
            actionsLog.push({
              ...base,
              status: 'rejected',
              error: 'Teknik filtre: güçlü düşüş trendi'
            });
            continue;
          }
        }
        if (
          semiCtx.market &&
          semiCtx.market.regime === 'risk-off' &&
          !(snap && snap.breakout && snap.score >= 80)
        ) {
          actionsLog.push({
            ...base,
            status: 'rejected',
            error: 'Piyasa filtresi: XU100 risk-off'
          });
          continue;
        }
        if (newsRisk === 'high' || newsScan.negativeHits > 0) {
          actionsLog.push({
            ...base,
            status: 'rejected',
            error: 'Haber filtresi: olumsuz haber riski'
          });
          continue;
        }
        if (
          snap &&
          snap.pos20 != null &&
          snap.pos20 >= 88 &&
          !snap.breakout &&
          snap.rsi14 != null &&
          snap.rsi14 >= 68
        ) {
          actionsLog.push({
            ...base,
            status: 'rejected',
            error: 'Teknik filtre: 20 günlük zirve bölgesi'
          });
          continue;
        }
        if (upProb != null && downProb != null && (upProb < 55 || downProb > 40)) {
          actionsLog.push({
            ...base,
            status: 'rejected',
            error: 'AI olasılık filtresi: düşüş riski yüksek'
          });
          continue;
        }
        if (!prev && posMap.size >= MAX_POSITIONS) {
          actionsLog.push({
            ...base,
            status: 'rejected',
            error: 'Portföyde en fazla ' + MAX_POSITIONS + ' hisse'
          });
          continue;
        }
        const existingValue = prev && prev.qty > 0 ? prev.qty * price : 0;
        const allowedByWeight = Math.floor(
          (equityBefore * MAX_WEIGHT - existingValue) / price
        );
        if (allowedByWeight <= 0) {
          actionsLog.push({
            ...base,
            status: 'rejected',
            error: 'Portföy ağırlık sınırı (%' + Math.round(MAX_WEIGHT * 100) + ')'
          });
          continue;
        }
        const maxQty = Math.floor((cash + 0.000001) / price);
        if (maxQty <= 0) {
          actionsLog.push({ ...base, status: 'rejected', error: 'Nakit yetersiz' });
          continue;
        }
        const qty = Math.min(requestedQty, maxQty, allowedByWeight);
        const trimmed = qty < requestedQty;
        const amount = round(price * qty, 2);
        cash = round(cash - amount, 2);
        if (cash < 0) cash = 0;
        let newQty;
        let newAvg;
        let openedAt;
        if (prev && prev.qty > 0) {
          newQty = prev.qty + qty;
          newAvg = round((prev.avgCost * prev.qty + price * qty) / newQty, 4);
          openedAt = prev.openedAt;
        } else {
          newQty = qty;
          newAvg = round(price, 4);
          openedAt = Date.now();
        }
        posMap.set(symbol, {
          symbol,
          qty: newQty,
          avgCost: newAvg,
          openedAt,
          updatedAt: Date.now()
        });
        db.upsertSimPosition(userId, symbol, newQty, newAvg, openedAt);
        db.insertSimTrade(userId, {
          symbol,
          side: 'buy',
          qty,
          price: round(price, 2),
          amount,
          realizedPnl: null,
          reason,
          confidence,
          decisionId,
          createdAt: Date.now()
        });
        actionsLog.push({
          ...base,
          qty,
          amount,
          status: 'executed',
          ...(trimmed ? { trimmed: true } : {}),
          weightPct:
            equityBefore > 0 ? round(((existingValue + amount) / equityBefore) * 100, 1) : null
        });
      }
    }

    for (const a of actionsLog) {
      if (a.status !== 'executed' && a.semi) {
        a.semi = Object.assign({}, a.semi, {
          eligible: false,
          grade: a.semi.grade === 'kapsam_disi' ? 'kapsam_disi' : 'riskli',
          blockers: ['Sanal işlem gerçekleşmedi'].concat(a.semi.blockers || [])
        });
      }
    }
    db.updateSimCash(userId, cash);
    const positionsAfter = [...posMap.values()];
    const equity = computeEquity(cash, positionsAfter, priceMap);
    db.insertSimDecision(userId, {
      id: decisionId,
      summary: decision.summary || '',
      actions: actionsLog,
      provider: decision.provider || null,
      model: decision.model || null,
      status: 'ok',
      equity,
      cash,
      createdAt: Date.now()
    });
    return { cash, positions: positionsAfter, actions: actionsLog, equity, decisionId };
  });

  return result;
}

/* ---------------------------- haftalar ----------------------------- */

function closeWeeks(userId, parts, overview) {
  const account = db.getSimAccount(userId);
  if (!account) return;
  const openWeeks = db.listSimWeeks(userId, 52).filter((w) => w.status === 'open');
  if (!openWeeks.length) return;

  const positions = db.listSimPositions(userId);
  const priceMap = priceMapFromOverview(overview);
  const equityNow = computeEquity(account.cash, positions, priceMap);
  const targetWeek = weekStartFor(parts);

  for (const week of openWeeks) {
    const friday = addDays(week.weekStart, 4);
    const isPast =
      week.weekStart < targetWeek ||
      (week.weekStart === targetWeek &&
        (parts.date > friday ||
          (parts.date === friday && parts.minutes >= WEEK_CLOSE_MIN)));
    if (!isPast) continue;

    const from = weekStartEpoch(week.weekStart);
    const fridayEnd = slotEpoch(friday, 23, 59) + 59 * 1000;
    const to = Math.min(Date.now(), fridayEnd);

    // Sunucu Cuma kapanisinda kapaliysa: hafta sonu guncel fiyat (Cuma kapanisi),
    // hafta ici gec kapatmada son karar anindaki deger kullanilir.
    let endEquity = equityNow;
    const delayed = week.weekStart < targetWeek || parts.date > friday;
    if (delayed) {
      const saturday = addDays(friday, 1);
      const sunday = addDays(friday, 2);
      const weekend = parts.date === saturday || parts.date === sunday;
      if (!weekend) {
        const last = db.getLastSimDecisionBefore(userId, fridayEnd);
        if (last && last.equity != null && isFinite(Number(last.equity))) {
          endEquity = Number(last.equity);
        }
      }
    }

    const realized = db.sumSimRealized(userId, from, to);
    const tradesCount = db.countSimTrades(userId, from, to);
    const unrealized = computeUnrealized(positions, priceMap);
    db.closeSimWeek(userId, week.weekStart, {
      endEquity: round(endEquity, 2),
      realizedPnl: round(realized, 2),
      unrealizedPnl: round(unrealized, 2),
      tradesCount,
      snapshot: {
        cash: round(account.cash, 2),
        positions,
        equity: round(endEquity, 2),
        capturedAt: Date.now()
      }
    });
    console.log('[sim] hafta kapandi', userId, week.weekStart, round(endEquity, 2));
  }
}

function closeWeeksAll(parts, overview) {
  for (const acc of db.listSimAccounts()) {
    try {
      closeWeeks(acc.userId, parts, overview);
    } catch (e) {
      console.error('[sim] hafta kapatma hatasi', acc.userId, e.message);
    }
  }
}

/* ----------------------------- calistir ---------------------------- */

async function runForUser(userId, options) {
  const opts = options || {};
  const account = db.getSimAccount(userId);
  if (!account) throw new Error('Simülasyon başlatılmamış');
  if (!opts.manual && !account.enabled) return null;
  if (runningUsers.has(userId)) {
    throw new Error('Zaten devam eden bir AI kararı var');
  }
  runningUsers.add(userId);

  try {
    const overview = opts.overview || (await deps.getOverview());
    const parts = istanbulParts();
    closeWeeks(userId, parts, overview);

    const positions = db.listSimPositions(userId);
    const priceMap = priceMapFromOverview(overview);
    const equityBefore = computeEquity(account.cash, positions, priceMap);

    const weekStart = weekStartFor(parts);
    if (!db.getSimWeek(userId, weekStart)) {
      let startEquity = equityBefore;
      try {
        const previous = db
          .listSimWeeks(userId, 2)
          .find(
            (w) => w.weekStart < weekStart && w.status === 'closed' && w.endEquity != null
          );
        if (previous) startEquity = previous.endEquity;
      } catch (_) {
        /* onceki hafta yoksa mevcut varlik */
      }
      db.createSimWeek(userId, weekStart, startEquity);
    }

    const input = await buildDecisionInput(userId, account, positions, overview);
    const cfg = ai.resolveConfig(opts.overrides || {});

    let decision;
    try {
      decision = await ai.decideSimulation(input, opts.overrides || {});
    } catch (e) {
      db.insertSimDecision(userId, {
        summary: '',
        actions: [],
        provider: cfg.provider,
        model: cfg.model,
        status: 'error',
        error: e.message,
        equity: equityBefore,
        cash: account.cash,
        createdAt: Date.now()
      });
      throw e;
    }

    decision.provider = cfg.provider;
    decision.model = cfg.model;

    const result = applyDecision(
      userId,
      account,
      positions,
      decision,
      priceMap,
      input.technicals,
      input
    );
    db.touchSimRun(userId);
    const state = await getState(userId, overview);
    return {
      ok: true,
      summary: decision.summary,
      actions: result.actions,
      cash: result.cash,
      equity: result.equity,
      decisionId: result.decisionId,
      state
    };
  } finally {
    runningUsers.delete(userId);
  }
}

/* ----------------------------- durum ------------------------------- */

/**
 * Kullanicinin yalnizca onayladigi (done/different) fislerden olusan
 * manuel portfoy. Sanal portfoyden bagimsizdir; gercek Midas hesabinin
 * tamamini degil, bu uygulamada isaretlenen islemleri temsil eder.
 */
function buildApprovedPortfolio(userId, byItem, priceMap) {
  const rows = db.listSimApprovedMarks(userId);
  const posMap = new Map();
  const trades = [];
  let realizedPnl = 0;

  for (const m of rows) {
    let actions = [];
    try {
      actions = JSON.parse(m.actionsJson || '[]');
    } catch (_) {
      actions = [];
    }
    const a = actions[m.actionIndex];
    if (!a || !a.symbol || !bySymbol[a.symbol]) continue;
    const symbol = String(a.symbol).toUpperCase();
    const side = String(a.side || '').toLowerCase();
    if (side !== 'buy' && side !== 'sell') continue;

    const qty = Number(
      m.actualQty != null ? m.actualQty : a.qty != null ? a.qty : a.requestedQty
    );
    const price = Number(m.actualPrice != null ? m.actualPrice : a.price);
    if (!isFinite(qty) || qty <= 0 || !isFinite(price) || price <= 0) continue;

    const createdAt = m.decisionCreatedAt || m.updatedAt || Date.now();
    const amount = round(price * qty, 2);
    const note = m.note || '';

    if (side === 'buy') {
      const prev = posMap.get(symbol);
      const newQty = (prev ? prev.qty : 0) + qty;
      const newAvg = prev
        ? (prev.avgCost * prev.qty + price * qty) / newQty
        : price;
      posMap.set(symbol, {
        symbol,
        qty: newQty,
        avgCost: newAvg,
        openedAt: prev ? prev.openedAt : createdAt
      });
      trades.push({
        symbol,
        side,
        qty,
        price: round(price, 2),
        amount,
        realizedPnl: null,
        createdAt,
        status: m.status,
        note
      });
    } else {
      const pos = posMap.get(symbol);
      if (!pos || pos.qty <= 0) {
        const noteParts = [];
        if (note) noteParts.push(note);
        noteParts.push('izlenen pozisyon yok');
        trades.push({
          symbol,
          side,
          qty,
          price: round(price, 2),
          amount,
          realizedPnl: null,
          createdAt,
          status: m.status,
          note: noteParts.join(' · ')
        });
        continue;
      }
      const sellQty = Math.min(qty, pos.qty);
      const realized = round((price - pos.avgCost) * sellQty, 2);
      realizedPnl = round(realizedPnl + realized, 2);
      const remaining = pos.qty - sellQty;
      if (remaining <= 0) posMap.delete(symbol);
      else posMap.set(symbol, Object.assign({}, pos, { qty: remaining }));
      const sellNoteParts = [];
      if (note) sellNoteParts.push(note);
      if (sellQty < qty) sellNoteParts.push('izlenen adet kadar');
      trades.push({
        symbol,
        side,
        qty: sellQty,
        price: round(price, 2),
        amount: round(price * sellQty, 2),
        realizedPnl: realized,
        createdAt,
        status: m.status,
        note: sellNoteParts.join(' · ')
      });
    }
  }

  const positions = [...posMap.values()]
    .map((p) => {
      const item = byItem.get(p.symbol) || {};
      const cur = priceMap.has(p.symbol) ? priceMap.get(p.symbol) : null;
      const price = cur != null ? cur : p.avgCost;
      const value = price * p.qty;
      const pnl = (price - p.avgCost) * p.qty;
      const pnlPct =
        p.avgCost > 0 ? ((price - p.avgCost) / p.avgCost) * 100 : null;
      return {
        symbol: p.symbol,
        name:
          item.name ||
          (bySymbol[p.symbol] ? bySymbol[p.symbol].name : p.symbol),
        qty: p.qty,
        avgCost: round(p.avgCost, 2),
        price: round(price, 2),
        value: round(value, 2),
        pnl: round(pnl, 2),
        pnlPct: pnlPct == null ? null : round(pnlPct, 2),
        dayChangePercent:
          item.changePercent == null ? null : item.changePercent
      };
    })
    .sort((a, b) => a.symbol.localeCompare(b.symbol, 'tr'));

  const cost = round(
    positions.reduce((sum, p) => sum + p.qty * p.avgCost, 0),
    2
  );
  const value = round(
    positions.reduce((sum, p) => sum + p.value, 0),
    2
  );
  const pnl = round(value - cost, 2);
  const pnlPct = cost > 0 ? round((pnl / cost) * 100, 2) : 0;

  trades.sort((a, b) => b.createdAt - a.createdAt);
  return {
    positions,
    trades,
    cost,
    value,
    pnl,
    pnlPct,
    realizedPnl,
    count: trades.length
  };
}

async function getState(userId, overview) {
  const parts = istanbulParts();
  const account = db.getSimAccount(userId);
  const intervalMin = account ? account.intervalMin : DEFAULT_INTERVAL;
  const next = nextRunInfo(
    parts,
    intervalMin,
    account ? account.lastRunAt : null,
    Date.now()
  );

  if (!account) {
    return {
      started: false,
      enabled: false,
      initialCash: INITIAL_CASH,
      cash: INITIAL_CASH,
      equity: INITIAL_CASH,
      invested: 0,
      totalPnl: 0,
      totalPnlPct: 0,
      intervalMin: DEFAULT_INTERVAL,
      positions: [],
      trades: [],
      decisions: [],
      ticketMarks: [],
      approvedPortfolio: {
        positions: [],
        trades: [],
        cost: 0,
        value: 0,
        pnl: 0,
        pnlPct: 0,
        realizedPnl: 0,
        count: 0
      },
      weeks: [],
      currentWeek: null,
      lastRunAt: null,
      lastError: null,
      nextRun: next,
      serverNow: Date.now(),
      weekStart: weekStartFor(parts),
      initialCashDefault: INITIAL_CASH
    };
  }

  const ov = overview || (await deps.getOverview());
  const items = (ov && ov.items) || [];
  const byItem = new Map(items.map((it) => [it.symbol, it]));
  const priceMap = priceMapFromOverview(ov);
  const approvedPortfolio = buildApprovedPortfolio(userId, byItem, priceMap);

  const positions = db.listSimPositions(userId).map((p) => {
    const item = byItem.get(p.symbol) || {};
    const price = priceMap.has(p.symbol) ? priceMap.get(p.symbol) : null;
    const value = price == null ? p.avgCost * p.qty : price * p.qty;
    const pnl = price == null ? 0 : (price - p.avgCost) * p.qty;
    const pnlPct =
      price != null && p.avgCost > 0 ? ((price - p.avgCost) / p.avgCost) * 100 : null;
    return {
      symbol: p.symbol,
      name: item.name || (bySymbol[p.symbol] ? bySymbol[p.symbol].name : p.symbol),
      qty: p.qty,
      avgCost: round(p.avgCost, 2),
      price: price == null ? null : round(price, 2),
      value: round(value, 2),
      pnl: round(pnl, 2),
      pnlPct: pnlPct == null ? null : round(pnlPct, 2),
      dayChangePercent: item.changePercent == null ? null : item.changePercent,
      weekChangePercent:
        item.weekChangePercent == null ? null : item.weekChangePercent,
      openedAt: p.openedAt
    };
  });

  const invested = round(
    positions.reduce((sum, p) => sum + p.value, 0),
    2
  );
  const cash = round(account.cash, 2);
  const equity = round(cash + invested, 2);
  const totalPnl = round(equity - account.initialCash, 2);
  const totalPnlPct =
    account.initialCash > 0 ? round((totalPnl / account.initialCash) * 100, 2) : 0;

  const weekStart = weekStartFor(parts);
  const weekRow = db.getSimWeek(userId, weekStart);
  const weekFrom = weekStartEpoch(weekStart);
  const weekTrades = db.countSimTrades(userId, weekFrom, Date.now());
  const currentWeek = weekRow
    ? {
        weekStart: weekRow.weekStart,
        startEquity: weekRow.startEquity,
        equity,
        pnl: round(equity - weekRow.startEquity, 2),
        pnlPct:
          weekRow.startEquity > 0
            ? round(((equity - weekRow.startEquity) / weekRow.startEquity) * 100, 2)
            : 0,
        tradesCount: weekTrades,
        status: weekRow.status
      }
    : {
        weekStart,
        startEquity: null,
        equity,
        pnl: 0,
        pnlPct: 0,
        tradesCount: weekTrades,
        status: 'not_started'
      };

  return {
    started: true,
    enabled: account.enabled,
    initialCash: account.initialCash,
    cash,
    equity,
    invested,
    totalPnl,
    totalPnlPct,
    intervalMin: account.intervalMin,
    positions,
    trades: db.listSimTrades(userId, 100),
    decisions: db.listSimDecisions(userId, 50),
    ticketMarks: db.listSimTicketMarks(userId),
    approvedPortfolio,
    weeks: db.listSimWeeks(userId, 12),
    currentWeek,
    lastRunAt: account.lastRunAt,
    lastRunKey: account.lastRunKey,
    lastError: account.lastError,
    nextRun: next,
    serverNow: Date.now(),
    weekStart,
    startedAt: account.startedAt
  };
}

function validateBudget(value) {
  const n = Number(value);
  if (!isFinite(n) || n < MIN_BUDGET || n > MAX_BUDGET) {
    throw new Error(
      'Butce ' + MIN_BUDGET + ' - ' + MAX_BUDGET + ' TL arasinda olmalidir.'
    );
  }
  return Math.round(n * 100) / 100;
}

function validateInterval(value) {
  const n = Number(value);
  if (!ALLOWED_INTERVALS.includes(n)) {
    throw new Error('Gecersiz karar sikligi. 15/30/60/120/240 dk secin.');
  }
  return n;
}

function startSim(userId, initialCash, intervalMin) {
  const existing = db.getSimAccount(userId);
  if (existing) return db.setSimEnabled(userId, true);
  const cash = validateBudget(initialCash == null ? INITIAL_CASH : initialCash);
  const interval =
    intervalMin == null ? DEFAULT_INTERVAL : validateInterval(intervalMin);
  return db.createSimAccount(userId, cash, interval);
}

function setSimInterval(userId, intervalMin) {
  const interval = validateInterval(intervalMin);
  const account = db.getSimAccount(userId);
  if (!account) throw new Error('Simulasyon baslatilmamis.');
  return db.setSimInterval(userId, interval);
}

function resetSim(userId, initialCash, intervalMin) {
  if (runningUsers.has(userId)) {
    throw new Error('Devam eden bir AI karari var; bitmesini bekleyin.');
  }
  const cash = validateBudget(initialCash == null ? INITIAL_CASH : initialCash);
  const interval =
    intervalMin == null ? DEFAULT_INTERVAL : validateInterval(intervalMin);
  db.deleteSimData(userId);
  return db.createSimAccount(userId, cash, interval);
}

function setSimEnabled(userId, enabled) {
  return db.setSimEnabled(userId, enabled);
}

/* --------------------------- zamanlayici --------------------------- */

async function tick() {
  if (ticking || !deps.getOverview) return;
  ticking = true;
  try {
    const parts = istanbulParts();
    let overview = null;
    try {
      overview = await deps.getOverview();
    } catch (_) {
      overview = null;
    }
    if (overview) closeWeeksAll(parts, overview);

    const market = await getMarketStatus();
    if (!market.open) return;
    if (!isWeekdayName(parts.weekday)) return;
    if (parts.minutes < MARKET_OPEN_MIN) return;
    if (parts.minutes > MARKET_LAST_MIN) return;

    const now = Date.now();
    const todayStart = slotEpoch(parts.date, 10, 5);
    const runKey = parts.date + ' ' + pad(parts.hour) + ':' + pad(parts.minute);

    for (const acc of db.listSimEnabledUsers()) {
      if (runningUsers.has(acc.userId)) continue;

      const intervalMs = (Number(acc.intervalMin) || DEFAULT_INTERVAL) * 60000;
      const last = Number(acc.lastRunAt) || 0;
      // Gunun ilk karari 10:05; sonrasinda secilen siklik kadar bekle.
      if (last >= todayStart && now - last < intervalMs) continue;

      let overrides = {};
      try {
        overrides = deps.getAiOverrides ? deps.getAiOverrides(acc.userId) : {};
      } catch (_) {
        overrides = {};
      }
      if (!ai.resolveConfig(overrides).apiKey) {
        db.setSimRunStatus(
          acc.userId,
          runKey,
          'AI anahtarı hesaba kayıtlı değil. 🔑 API → Hesabıma kaydet.'
        );
        continue;
      }

      try {
        await runForUser(acc.userId, { overrides, manual: false, overview });
        db.setSimRunStatus(acc.userId, runKey, null);
        console.log('[sim] karar tamam', acc.userId, runKey);
      } catch (e) {
        db.setSimRunStatus(acc.userId, runKey, e.message || String(e));
        console.error('[sim] karar hatasi', acc.userId, e.message);
      }
    }
  } finally {
    ticking = false;
  }
}

function initScheduler(options) {
  if (options) deps = Object.assign(deps, options);
  if (schedulerTimer) clearInterval(schedulerTimer);
  schedulerTimer = setInterval(() => {
    tick().catch((e) => console.error('[sim] zamanlayici', e.message));
  }, 30 * 1000);
  setTimeout(() => {
    tick().catch((e) => console.error('[sim] ilk kontrol', e.message));
  }, 5000);
  console.log(
    '[sim] AI portfoy zamanlayicisi hazir (10:05-17:55, dinamik siklik, Europe/Istanbul)'
  );
}

module.exports = {
  INITIAL_CASH,
  DEFAULT_INTERVAL,
  ALLOWED_INTERVALS,
  MIN_BUDGET,
  MAX_BUDGET,
  initScheduler,
  getState,
  startSim,
  setSimEnabled,
  setSimInterval,
  resetSim,
  runForUser,
  nextRun: (intervalMin) =>
    nextRunInfo(istanbulParts(), intervalMin || DEFAULT_INTERVAL, null, Date.now()),
  _test: {
    istanbulParts,
    mondayOf,
    weekStartFor,
    nextRunInfo,
    slotEpoch,
    getMarketStatus,
    closeWeeks,
    applyDecision,
    buildDecisionInput,
    evaluateSemiAuto,
    newsRiskScan
  }
};
