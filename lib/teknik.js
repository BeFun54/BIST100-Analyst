'use strict';

/**
 * Hisse Seven tarzi teknik tarama motoru.
 *
 * Kanalin videolarinda tekrar eden cerceve:
 *  - Trend: fiyat / SMA5-10-20-50-100-200 hiyerarsisi
 *  - Momentum: RSI, MACD histogram, StochRSI, Aroon
 *  - Trend gucu: ADX ve +DI/-DI
 *  - Hacim: hacim orani (son seans / 20 gun ortalamasi), MFI, OBV
 *  - Volatilite: ATR%, Bollinger genisligi/konumu
 *  - Seviyeler: pivot, S1/R1, 20 gunluk zirve/dip, destek/direnc
 *  - Istatistik: lineer regresyon egimi, R2, denge tahmini
 *  - Senaryo: bogа / notr / ayi olasiligi, tetikleyici, hedef, stop
 *
 * Bu modul yatirim tavsiyesi uretmez; yalnizca AI karar promptunu ve
 * arayuzdeki tarama tablosunu besleyen objektif bir teknik ozet uretir.
 */

const { BIST100, bySymbol } = require('../data/bist100');
const yahoo = require('./yahoo');
const patterns = require('./patterns');

const CACHE_TTL = 10 * 60 * 1000;
const SHORTLIST = 18;
const CHART_RANGE = '1y';
const FETCH_CONCURRENCY = 5;
const MAX_CANDIDATES = 12;

let cache = {
  at: 0,
  snapshots: new Map(),
  preMap: new Map(),
  shortlist: [],
  market: null,
  scanSize: 0
};
let inflight = null;

function round(v, d) {
  if (v == null || !isFinite(Number(v))) return null;
  const f = Math.pow(10, d == null ? 2 : d);
  return Math.round(Number(v) * f) / f;
}

function avg(values) {
  if (!values || !values.length) return null;
  let sum = 0;
  let cnt = 0;
  for (const v of values) {
    if (v != null && isFinite(Number(v))) {
      sum += Number(v);
      cnt++;
    }
  }
  return cnt ? sum / cnt : null;
}

function smaAt(values, period, end) {
  const start = end - period + 1;
  if (start < 0) return null;
  let sum = 0;
  for (let i = start; i <= end; i++) sum += Number(values[i]);
  return sum / period;
}

function emaSeries(values, period) {
  const out = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = 0;
  for (let i = 0; i < period; i++) prev += Number(values[i]) || 0;
  prev /= period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    const v = Number(values[i]) || 0;
    prev = v * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function stdev(values) {
  const m = avg(values);
  if (m == null) return null;
  let sum = 0;
  for (const v of values) {
    const d = Number(v) - m;
    sum += d * d;
  }
  return Math.sqrt(sum / values.length);
}

function linreg(values) {
  const n = values.length;
  if (n < 10) return null;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const y = Number(values[i]);
    sx += i;
    sy += y;
    sxx += i * i;
    sxy += i * y;
    syy += y * y;
  }
  const den = n * sxx - sx * sx;
  if (!den) return null;
  const slope = (n * sxy - sx * sy) / den;
  const intercept = (sy - slope * sx) / n;
  const corrDen = (n * sxx - sx * sx) * (n * syy - sy * sy);
  const r2 = corrDen > 0 ? Math.pow(n * sxy - sx * sy, 2) / corrDen : 0;
  return {
    slope,
    intercept,
    r2,
    estimate: intercept + slope * (n - 1)
  };
}

/** Wilder ATR; high/low yoksa null doner. */
function atrAt(candles, period) {
  const n = candles.length;
  if (n < period + 1) return null;
  const trs = [];
  for (let i = 1; i < n; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    if (c.h == null || c.l == null || p.c == null) return null;
    trs.push(
      Math.max(
        Number(c.h) - Number(c.l),
        Math.abs(Number(c.h) - Number(p.c)),
        Math.abs(Number(c.l) - Number(p.c))
      )
    );
  }
  let atr = avg(trs.slice(0, period));
  for (let i = period; i < trs.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
  }
  return atr;
}

/** Wilder ADX / +DI / -DI; high/low yoksa null alanlar. */
function adxAt(candles, period) {
  const n = candles.length;
  if (n < period * 2 + 1) return { adx: null, plusDI: null, minusDI: null };
  const trs = [];
  const plusDm = [];
  const minusDm = [];
  for (let i = 1; i < n; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    if (c.h == null || c.l == null || p.c == null) {
      return { adx: null, plusDI: null, minusDI: null };
    }
    const up = Number(c.h) - Number(p.h);
    const down = Number(p.l) - Number(c.l);
    plusDm.push(up > down && up > 0 ? up : 0);
    minusDm.push(down > up && down > 0 ? down : 0);
    trs.push(
      Math.max(
        Number(c.h) - Number(c.l),
        Math.abs(Number(c.h) - Number(p.c)),
        Math.abs(Number(c.l) - Number(p.c))
      )
    );
  }
  if (trs.length < period * 2) return { adx: null, plusDI: null, minusDI: null };
  let trS = 0;
  let pS = 0;
  let mS = 0;
  for (let i = 0; i < period; i++) {
    trS += trs[i];
    pS += plusDm[i];
    mS += minusDm[i];
  }
  const dxs = [];
  let pDI = 0;
  let mDI = 0;
  for (let i = period; i < trs.length; i++) {
    trS = trS - trS / period + trs[i];
    pS = pS - pS / period + plusDm[i];
    mS = mS - mS / period + minusDm[i];
    pDI = trS > 0 ? (100 * pS) / trS : 0;
    mDI = trS > 0 ? (100 * mS) / trS : 0;
    const sum = pDI + mDI;
    dxs.push(sum > 0 ? (100 * Math.abs(pDI - mDI)) / sum : 0);
  }
  if (dxs.length < period) return { adx: null, plusDI: null, minusDI: null };
  let adx = avg(dxs.slice(0, period));
  for (let i = period; i < dxs.length; i++) {
    adx = (adx * (period - 1) + dxs[i]) / period;
  }
  return { adx, plusDI: pDI, minusDI: mDI };
}

function mfiAt(candles, period) {
  const n = candles.length;
  if (n < period + 1) return null;
  let pos = 0;
  let neg = 0;
  for (let i = n - period; i < n; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    if (c.h == null || c.l == null || c.v == null || p.h == null || p.l == null) {
      return null;
    }
    const tp = (Number(c.h) + Number(c.l) + Number(c.c)) / 3;
    const prevTp = (Number(p.h) + Number(p.l) + Number(p.c)) / 3;
    const flow = tp * Number(c.v || 0);
    if (tp > prevTp) pos += flow;
    else if (tp < prevTp) neg += flow;
  }
  if (pos + neg === 0) return null;
  if (neg === 0) return 100;
  return 100 - 100 / (1 + pos / neg);
}

function obvTrend(candles, look) {
  const n = candles.length;
  if (n < 2) return { up: null, value: null };
  let obv = 0;
  const vals = [0];
  for (let i = 1; i < n; i++) {
    const v = Number(candles[i].v || 0);
    if (Number(candles[i].c) > Number(candles[i - 1].c)) obv += v;
    else if (Number(candles[i].c) < Number(candles[i - 1].c)) obv -= v;
    vals.push(obv);
  }
  const back = Math.max(0, n - 1 - (look || 20));
  return { up: vals[n - 1] > vals[back], value: obv };
}

function aroonAt(candles, period) {
  const n = candles.length;
  if (n < period) return { up: null, down: null };
  const win = candles.slice(-period);
  let hiIdx = 0;
  let loIdx = 0;
  for (let i = 1; i < win.length; i++) {
    const h = win[i].h != null ? Number(win[i].h) : Number(win[i].c);
    const hPrev = win[hiIdx].h != null ? Number(win[hiIdx].h) : Number(win[hiIdx].c);
    if (h > hPrev) hiIdx = i;
    const l = win[i].l != null ? Number(win[i].l) : Number(win[i].c);
    const lPrev = win[loIdx].l != null ? Number(win[loIdx].l) : Number(win[loIdx].c);
    if (l < lPrev) loIdx = i;
  }
  const daysSinceHigh = win.length - 1 - hiIdx;
  const daysSinceLow = win.length - 1 - loIdx;
  return {
    up: ((period - daysSinceHigh) / period) * 100,
    down: ((period - daysSinceLow) / period) * 100
  };
}

function scoreSnapshot(s) {
  let trend = 0;
  if (s.price != null && s.sma20 != null && s.price > s.sma20) trend += 6;
  if (s.sma20 != null && s.sma50 != null && s.sma20 > s.sma50) trend += 6;
  if (s.sma50 != null && s.sma200 != null && s.sma50 > s.sma200) trend += 6;
  if (s.sma200 != null && s.price > s.sma200) trend += 4;
  if (s.maAlignment != null && s.maAlignment >= 2) trend += 3;
  trend = Math.min(trend, 25);

  let mom = 0;
  if (s.rsi14 != null) {
    if (s.rsi14 >= 50 && s.rsi14 <= 68) mom += 8;
    else if (s.rsi14 >= 45 && s.rsi14 < 50) mom += 5;
    else if (s.rsi14 > 68 && s.rsi14 <= 75) mom += 3;
  }
  if (s.macdHist != null && s.macdHist > 0) mom += 8;
  if (s.macdHist != null && s.macdHistPrev != null && s.macdHist > s.macdHistPrev) mom += 4;
  if (s.macdLine != null && s.macdSignal != null && s.macdLine > s.macdSignal) mom += 5;
  if (
    s.sma5Cross &&
    ((s.volRatio != null && s.volRatio >= 1.2) ||
      (s.volRatioPrev != null && s.volRatioPrev >= 1.2))
  ) {
    mom += 3;
  }
  mom = Math.min(mom, 25);

  let vol = 0;
  const vr =
    s.volRatio != null || s.volRatioPrev != null
      ? Math.max(
          s.volRatio == null ? 0 : s.volRatio,
          s.volRatioPrev == null ? 0 : s.volRatioPrev
        )
      : null;
  if (vr != null) {
    if (vr >= 1.5) vol += 12;
    else if (vr >= 1.2) vol += 9;
    else if (vr >= 1.0) vol += 6;
    else if (vr >= 0.8) vol += 3;
  } else {
    vol += 4;
  }
  if (s.mfi14 != null && s.mfi14 >= 55) vol += 5;
  else if (s.mfi14 != null && s.mfi14 >= 50) vol += 3;
  if (s.obvUp === true) vol += 3;
  vol = Math.min(vol, 20);

  let risk = 0;
  if (s.distSma20 != null) {
    if (s.distSma20 >= 0 && s.distSma20 <= 3) risk += 6;
    else if (s.distSma20 > 3 && s.distSma20 <= 6) risk += 4;
    else if (s.distSma20 >= -3 && s.distSma20 < 0) risk += 5;
  }
  if (s.rr != null) {
    if (s.rr >= 2) risk += 8;
    else if (s.rr >= 1.5) risk += 6;
    else if (s.rr >= 1) risk += 3;
  }
  if (s.distSupport != null && s.distSupport <= 2) risk += 6;
  risk = Math.min(risk, 20);

  let volat = 5;
  if (s.atrPct != null) {
    if (s.atrPct >= 1.2 && s.atrPct <= 4.5) volat = 10;
    else if (s.atrPct > 4.5 && s.atrPct <= 6) volat = 7;
    else if (s.atrPct > 6 && s.atrPct <= 8) volat = 4;
    else if (s.atrPct > 8) volat = 0;
    else volat = 5;
  }

  let score = trend + mom + vol + risk + volat;
  if (s.rsi14 != null && s.rsi14 > 75) score -= 10;
  if (s.distSma20 != null && s.distSma20 > 10) score -= 10;
  if (s.adx14 != null && s.adx14 >= 25 && s.minusDI != null && s.plusDI != null && s.minusDI > s.plusDI) {
    score -= 8;
  }
  if (s.sma50 != null && s.price < s.sma50) score -= 4;
  if (s.adx14 != null && s.adx14 < 20) score -= 6;
  if (s.volRatio != null && s.volRatio < 0.7 && !(s.volRatioPrev != null && s.volRatioPrev >= 1.0)) {
    score -= 5;
  }

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    parts: { trend, mom, vol, risk, volat }
  };
}

function computeSnapshot(inputCandles) {
  const candles = (inputCandles || []).filter(
    (c) => c && c.c != null && isFinite(Number(c.c))
  );
  const n = candles.length;
  if (n < 30) return null;

  const closes = candles.map((c) => Number(c.c));
  const highs = candles.map((c) =>
    c.h != null && isFinite(Number(c.h)) ? Number(c.h) : Number(c.c)
  );
  const lows = candles.map((c) =>
    c.l != null && isFinite(Number(c.l)) ? Number(c.l) : Number(c.c)
  );
  const volumes = candles.map((c) =>
    c.v != null && isFinite(Number(c.v)) ? Number(c.v) : 0
  );

  const price = closes[n - 1];
  const prevClose = closes[n - 2];
  const base = patterns.computeIndicators(candles) || {};

  const sma5 = smaAt(closes, 5, n - 1);
  const sma5Prev = n >= 6 ? smaAt(closes, 5, n - 2) : null;
  const sma10 = smaAt(closes, 10, n - 1);
  const sma20 = smaAt(closes, 20, n - 1);
  const sma50 = smaAt(closes, 50, n - 1);
  const sma100 = smaAt(closes, 100, n - 1);
  const sma200 = smaAt(closes, 200, n - 1);

  let macdLine = null;
  let macdSignal = null;
  let macdHist = null;
  let macdHistPrev = null;
  if (n >= 35) {
    const e12 = emaSeries(closes, 12);
    const e26 = emaSeries(closes, 26);
    const macdVals = [];
    for (let i = 25; i < n; i++) macdVals.push(e12[i] - e26[i]);
    const sig = emaSeries(macdVals, 9);
    const hist = macdVals.map((m, i) => (sig[i] == null ? null : m - sig[i]));
    const last = hist.length - 1;
    macdLine = macdVals[last];
    macdSignal = sig[last];
    macdHist = hist[last];
    macdHistPrev = hist[last - 1];
  }

  const adxObj = adxAt(candles, 14);
  const atrAbs = atrAt(candles, 14);

  let bbMid = null;
  let bbUpper = null;
  let bbLower = null;
  let bbWidth = null;
  let bbPos = null;
  if (n >= 20) {
    const win = closes.slice(-20);
    bbMid = avg(win);
    const sd = stdev(win);
    if (bbMid != null && sd != null) {
      bbUpper = bbMid + 2 * sd;
      bbLower = bbMid - 2 * sd;
      bbWidth = bbMid > 0 ? ((bbUpper - bbLower) / bbMid) * 100 : null;
      bbPos = bbUpper > bbLower ? ((price - bbLower) / (bbUpper - bbLower)) * 100 : null;
    }
  }

  // Hacim orani: son seans ve bir onceki seans, kendi 20 gunluk ortalamalarina gore.
  const lastVol = volumes[n - 1];
  const prevVol = n >= 2 ? volumes[n - 2] : lastVol;
  const volAvg20 = avg(volumes.slice(Math.max(0, n - 21), Math.max(0, n - 1)));
  const volAvgPrev = avg(volumes.slice(Math.max(0, n - 22), Math.max(0, n - 2)));
  const volRatio = volAvg20 && volAvg20 > 0 ? lastVol / volAvg20 : null;
  const volRatioPrev = volAvgPrev && volAvgPrev > 0 ? prevVol / volAvgPrev : null;
  const volumeConfirmed =
    (volRatio != null && volRatio >= 1.3) ||
    (volRatioPrev != null && volRatioPrev >= 1.3);

  const atrPct =
    atrAbs != null && price > 0
      ? (atrAbs / price) * 100
      : base.atrPct != null
      ? base.atrPct
      : null;
  const atr = atrAbs != null ? atrAbs : atrPct != null ? (atrPct / 100) * price : price * 0.02;

  const priorHighs = highs.slice(Math.max(0, n - 21), Math.max(0, n - 1));
  const priorLows = lows.slice(Math.max(0, n - 21), Math.max(0, n - 1));
  const high20 = priorHighs.length ? Math.max.apply(null, priorHighs) : Math.max.apply(null, highs.slice(-20));
  const low20 = priorLows.length ? Math.min.apply(null, priorLows) : Math.min.apply(null, lows.slice(-20));

  const pivot = (highs[n - 1] + lows[n - 1] + closes[n - 1]) / 3;
  const s1 = 2 * pivot - highs[n - 1];
  const r1 = 2 * pivot - lows[n - 1];

  const supportCandidates = [s1, sma20, sma50, sma100, sma200, low20].filter(
    (v) => v != null && isFinite(v) && v < price * 0.999
  );
  const support = supportCandidates.length
    ? Math.max.apply(null, supportCandidates)
    : price - 1.5 * atr;
  const resistanceCandidates = [r1, high20, bbUpper, sma20, sma50, sma100, sma200].filter(
    (v) => v != null && isFinite(v) && v > price * 1.005
  );
  const resistance =
    high20 != null && price > high20 * 1.001
      ? price + 2.5 * atr
      : resistanceCandidates.length
      ? Math.min.apply(null, resistanceCandidates)
      : price + 2.5 * atr;

  let stop = support < price ? support - 0.25 * atr : price - 1.5 * atr;
  stop = Math.min(stop, price - 0.8 * atr);
  stop = Math.max(stop, price - 3 * atr);
  const target = resistance > price * 1.01 ? resistance : price + 2.5 * atr;
  const rr = stop < price ? (target - price) / (price - stop) : null;

  const distSma20 = sma20 ? ((price - sma20) / sma20) * 100 : null;
  const distSupport = ((price - support) / price) * 100;
  const distResistance = ((resistance - price) / price) * 100;

  let maAlignment = 0;
  const pairs = [
    [price, sma5],
    [sma5, sma20],
    [sma20, sma50],
    [sma50, sma200]
  ];
  for (const [a, b] of pairs) {
    if (a == null || b == null) continue;
    maAlignment += a > b ? 1 : -1;
  }

  const downtrend =
    (sma50 != null && price < sma50 && sma20 != null && sma20 < sma50) ||
    (adxObj.adx != null &&
      adxObj.adx >= 25 &&
      adxObj.minusDI != null &&
      adxObj.plusDI != null &&
      adxObj.minusDI > adxObj.plusDI &&
      sma20 != null &&
      price < sma20);

  const overextended =
    (distSma20 != null && distSma20 > 8) ||
    (base.rsi14 != null && base.rsi14 >= 78 && distSma20 != null && distSma20 > 3);

  const breakout =
    high20 != null && price > high20 * 1.001 && volumeConfirmed;
  const sma5Cross =
    sma5 != null &&
    sma5Prev != null &&
    price > sma5 &&
    prevClose <= sma5Prev;

  const nearSupport = distSupport <= 2;
  const nearResistance = distResistance <= 1.5;

  const mfi14 = mfiAt(candles, 14);
  const obv = obvTrend(candles, 20);
  const aroon = aroonAt(candles, 25);
  const lr = linreg(closes.slice(-60));

  let trend = base.trend || 'karışık';
  if (trend === 'karışık' && sma20 != null && sma50 != null) {
    if (price > sma20 && sma20 > sma50) trend = 'yükseliş eğilimi';
    else if (price < sma20 && sma20 < sma50) trend = 'düşüş eğilimi';
  }

  let setup = 'kararsız';
  const adxStrong = adxObj.adx != null && adxObj.adx >= 20;
  if (overextended) setup = 'aşırı uzanmış';
  else if (downtrend && adxObj.adx != null && adxObj.adx >= 25) setup = 'düşüş trendi';
  else if (breakout) setup = 'hacimli kırılım';
  else if (sma5Cross && volumeConfirmed) setup = 'SMA5 kırılımı';
  else if (
    price > sma20 &&
    sma20 > sma50 &&
    adxStrong &&
    base.rsi14 != null &&
    base.rsi14 >= 48 &&
    base.rsi14 <= 70 &&
    macdHist != null &&
    macdHist > 0
  ) {
    setup = 'trend takibi';
  } else if (
    nearSupport &&
    base.rsi14 != null &&
    base.rsi14 >= 40 &&
    base.rsi14 <= 58 &&
    macdHist != null &&
    macdHistPrev != null &&
    macdHist > macdHistPrev
  ) {
    setup = 'destekten dönüş';
  } else if (
    base.rsi14 != null &&
    base.rsi14 < 35 &&
    macdHist != null &&
    macdHistPrev != null &&
    macdHist > macdHistPrev
  ) {
    setup = 'aşırı satım tepkisi';
  } else if (price > sma20 && macdHist != null && macdHist > 0) {
    setup = 'toparlanma';
  }

  const snap = {
    price: round(price, 2),
    prevClose: round(prevClose, 2),
    dayChangePct: prevClose ? round(((price - prevClose) / prevClose) * 100, 2) : null,
    momentum5:
      n > 5 ? round(((price - closes[n - 6]) / closes[n - 6]) * 100, 2) : null,
    momentum20:
      n > 20 ? round(((price - closes[n - 21]) / closes[n - 21]) * 100, 2) : null,
    sma5: round(sma5, 2),
    sma10: round(sma10, 2),
    sma20: round(sma20, 2),
    sma50: round(sma50, 2),
    sma100: round(sma100, 2),
    sma200: round(sma200, 2),
    maAlignment,
    trend,
    rsi14: base.rsi14 != null ? round(base.rsi14, 1) : null,
    macdLine: round(macdLine, 3),
    macdSignal: round(macdSignal, 3),
    macdHist: round(macdHist, 3),
    macdHistPrev: round(macdHistPrev, 3),
    adx14: adxObj.adx != null ? round(adxObj.adx, 1) : null,
    plusDI: adxObj.plusDI != null ? round(adxObj.plusDI, 1) : null,
    minusDI: adxObj.minusDI != null ? round(adxObj.minusDI, 1) : null,
    atrPct: atrPct != null ? round(atrPct, 2) : null,
    bbMid: round(bbMid, 2),
    bbUpper: round(bbUpper, 2),
    bbLower: round(bbLower, 2),
    bbWidth: bbWidth != null ? round(bbWidth, 2) : null,
    bbPos: bbPos != null ? round(bbPos, 1) : null,
    vol: lastVol,
    volPrev: prevVol,
    volAvg20: volAvg20 != null ? Math.round(volAvg20) : null,
    volRatio: volRatio != null ? round(volRatio, 2) : null,
    volRatioPrev: volRatioPrev != null ? round(volRatioPrev, 2) : null,
    volumeConfirmed,
    mfi14: mfi14 != null ? round(mfi14, 1) : null,
    obvUp: obv.up,
    aroonUp: aroon.up != null ? round(aroon.up, 0) : null,
    aroonDown: aroon.down != null ? round(aroon.down, 0) : null,
    high20: round(high20, 2),
    low20: round(low20, 2),
    pos20: high20 > low20 ? round(((price - low20) / (high20 - low20)) * 100, 1) : null,
    pivot: round(pivot, 2),
    s1: round(s1, 2),
    r1: round(r1, 2),
    support: round(support, 2),
    resistance: round(resistance, 2),
    stop: round(stop, 2),
    target: round(target, 2),
    rr: rr != null ? round(rr, 2) : null,
    distSma20: distSma20 != null ? round(distSma20, 2) : null,
    distSupport: round(distSupport, 2),
    distResistance: round(distResistance, 2),
    linSlopePct: lr ? round((lr.slope / price) * 100, 2) : null,
    linR2: lr ? round(lr.r2, 2) : null,
    linEstimate: lr ? round(lr.estimate, 2) : null,
    breakout,
    sma5Cross,
    overextended,
    downtrend,
    nearSupport,
    nearResistance,
    setup
  };

  const scored = scoreSnapshot(snap);
  snap.score = scored.score;
  snap.scoreParts = scored.parts;

  const flags = [];
  if (volumeConfirmed) flags.push('Hacim onayı');
  else if (
    volRatio != null &&
    volRatio < 0.8 &&
    !(volRatioPrev != null && volRatioPrev >= 1.0)
  ) {
    flags.push('Hacim zayıf');
  }
  if (sma5Cross && volumeConfirmed) flags.push('SMA5 kırılımı');
  if (macdHist != null && macdHist > 0) flags.push('MACD pozitif');
  if (adxObj.adx != null && adxObj.adx >= 25 && adxObj.plusDI > adxObj.minusDI) {
    flags.push('Trend güçlü');
  }
  if (base.rsi14 != null && base.rsi14 >= 70) flags.push('Aşırı alım');
  if (distSma20 != null && distSma20 > 8) flags.push('SMA20 uzak');
  if (downtrend) flags.push('Düşüş trendi');
  if (nearSupport) flags.push('Destek yakını');
  if (nearResistance) flags.push('Direnç yakını');
  if (atrPct != null && atrPct > 7) flags.push('Volatilite yüksek');
  if (bbWidth != null && bbWidth < 4) flags.push('Bollinger sıkışması');
  if (adxObj.adx != null && adxObj.adx < 20) flags.push('ADX zayıf');
  snap.flags = flags;

  if ((atrPct != null && atrPct > 7) || snap.score < 40) snap.riskLevel = 'yüksek';
  else if ((atrPct != null && atrPct > 4.5) || snap.score < 55) snap.riskLevel = 'orta';
  else snap.riskLevel = 'düşük';

  const reasonBits = [];
  if (snap.setup) reasonBits.push(snap.setup);
  if (snap.trend) reasonBits.push(snap.trend);
  if (snap.volRatio != null || snap.volRatioPrev != null) {
    const v = Math.max(snap.volRatio || 0, snap.volRatioPrev || 0);
    if (v > 0) reasonBits.push('hacim x' + v.toFixed(2));
  }
  if (snap.rsi14 != null) reasonBits.push('RSI ' + snap.rsi14.toFixed(0));
  if (snap.rr != null) reasonBits.push('R/R ' + snap.rr.toFixed(2));
  snap.reason = reasonBits.join(' · ');

  return snap;
}

function publicSnapshot(s) {
  if (!s) return null;
  return {
    symbol: s.symbol,
    name: s.name,
    price: s.price,
    dayChangePct: s.dayChangePct,
    momentum5: s.momentum5,
    momentum20: s.momentum20,
    sma5: s.sma5,
    sma20: s.sma20,
    sma50: s.sma50,
    sma200: s.sma200,
    score: s.score,
    setup: s.setup,
    trend: s.trend,
    rsi14: s.rsi14,
    macdHist: s.macdHist,
    macdLine: s.macdLine,
    macdSignal: s.macdSignal,
    adx14: s.adx14,
    plusDI: s.plusDI,
    minusDI: s.minusDI,
    volRatio: s.volRatio,
    volRatioPrev: s.volRatioPrev,
    volumeConfirmed: s.volumeConfirmed,
    atrPct: s.atrPct,
    bbWidth: s.bbWidth,
    bbPos: s.bbPos,
    mfi14: s.mfi14,
    aroonUp: s.aroonUp,
    aroonDown: s.aroonDown,
    high20: s.high20,
    low20: s.low20,
    pos20: s.pos20,
    support: s.support,
    resistance: s.resistance,
    stop: s.stop,
    target: s.target,
    rr: s.rr,
    distSma20: s.distSma20,
    distSupport: s.distSupport,
    distResistance: s.distResistance,
    linSlopePct: s.linSlopePct,
    linR2: s.linR2,
    linEstimate: s.linEstimate,
    breakout: s.breakout,
    sma5Cross: s.sma5Cross,
    overextended: s.overextended,
    downtrend: s.downtrend,
    nearSupport: s.nearSupport,
    nearResistance: s.nearResistance,
    riskLevel: s.riskLevel,
    flags: s.flags,
    reason: s.reason
  };
}

function marketRegime(s) {
  if (!s) return 'bilinmiyor';
  const above50 = s.sma50 != null && s.price >= s.sma50;
  const above200 = s.sma200 != null && s.price >= s.sma200;
  const rsi = s.rsi14;
  if (above50 && above200 && (rsi == null || rsi >= 45)) return 'risk-on';
  if (!above50 && (rsi == null || rsi < 45)) return 'risk-off';
  return 'kararsız';
}

function publicMarket(s) {
  if (!s) return null;
  return {
    symbol: 'XU100',
    price: s.price,
    dayChangePct: s.dayChangePct,
    momentum5: s.momentum5,
    momentum20: s.momentum20,
    sma20: s.sma20,
    sma50: s.sma50,
    sma200: s.sma200,
    rsi14: s.rsi14,
    adx14: s.adx14,
    plusDI: s.plusDI,
    minusDI: s.minusDI,
    pos20: s.pos20,
    distSma20: s.distSma20,
    trend: s.trend,
    regime: marketRegime(s)
  };
}

function applySymbol(s, stock) {
  if (!s || !stock) return s;
  s.symbol = stock.symbol;
  s.name = stock.name;
  s.yahoo = stock.yahoo;
  return s;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  const workers = [];
  const count = Math.min(limit, items.length);
  for (let w = 0; w < count; w++) {
    workers.push(
      (async () => {
        while (cursor < items.length) {
          const idx = cursor++;
          out[idx] = await fn(items[idx], idx);
        }
      })()
    );
  }
  await Promise.all(workers);
  return out;
}

async function fetchFullSnapshot(symbol, fallback) {
  const stock = bySymbol[symbol];
  if (!stock) return fallback || null;
  try {
    const chart = await yahoo.getChart(stock.yahoo, CHART_RANGE);
    const snap = computeSnapshot(chart.candles);
    if (snap) return applySymbol(snap, stock);
  } catch (_) {
    /* yedek: kapanis bazli on tarama */
  }
  return fallback || null;
}

async function refresh(holdings) {
  const spark = await yahoo.getSpark(
    BIST100.map((s) => s.yahoo),
    '1y',
    '1d'
  );
  const preMap = new Map();
  const ranked = [];
  for (const stock of BIST100) {
    const sp = spark[stock.yahoo];
    if (!sp || !sp.points || sp.points.length < 60) continue;
    const candles = sp.points.map((p) => ({ t: p.t, c: p.c }));
    const snap = computeSnapshot(candles);
    if (!snap) continue;
    applySymbol(snap, stock);
    preMap.set(stock.symbol, snap);
    ranked.push(snap);
  }
  ranked.sort((a, b) => b.score - a.score);
  const shortlist = ranked.slice(0, SHORTLIST).map((s) => s.symbol);
  const targets = Array.from(new Set(shortlist.concat(holdings))).filter((s) => bySymbol[s]);

  const full = await mapLimit(targets, FETCH_CONCURRENCY, async (sym) => {
    const snap = await fetchFullSnapshot(sym, preMap.get(sym));
    return [sym, snap];
  });
  const snapshots = new Map();
  for (const [sym, snap] of full) {
    if (snap) snapshots.set(sym, snap);
  }

  let market = null;
  try {
    const idx = await yahoo.getChart('XU100.IS', CHART_RANGE);
    const m = computeSnapshot(idx.candles);
    if (m) {
      m.symbol = 'XU100';
      m.name = 'BIST100 Endeksi';
      market = m;
    }
  } catch (_) {
    market = null;
  }

  cache = {
    at: Date.now(),
    snapshots,
    preMap,
    shortlist,
    market,
    scanSize: preMap.size
  };
}

async function ensureSymbols(symbols) {
  const missing = symbols.filter((s) => s && bySymbol[s] && !cache.snapshots.has(s));
  if (!missing.length) return;
  const results = await mapLimit(missing, 3, async (sym) => {
    const snap = await fetchFullSnapshot(sym, cache.preMap.get(sym));
    return [sym, snap];
  });
  for (const [sym, snap] of results) {
    if (snap) cache.snapshots.set(sym, snap);
  }
}

function buildResult(holdings) {
  const candidateSnaps = [];
  for (const sym of cache.shortlist) {
    const snap = cache.snapshots.get(sym);
    if (snap) candidateSnaps.push(snap);
  }
  candidateSnaps.sort((a, b) => b.score - a.score);

  const candidates = candidateSnaps.slice(0, MAX_CANDIDATES).map(publicSnapshot);
  const held = [];
  for (const sym of holdings) {
    const snap = cache.snapshots.get(sym);
    if (snap) held.push(publicSnapshot(snap));
  }

  const bySymbol = {};
  for (const [sym, snap] of cache.preMap) bySymbol[sym] = publicSnapshot(snap);
  for (const [sym, snap] of cache.snapshots) bySymbol[sym] = publicSnapshot(snap);

  return {
    updatedAt: cache.at,
    scanSize: cache.scanSize,
    market: publicMarket(cache.market),
    candidates,
    holdings: held,
    bySymbol
  };
}

/**
 * BIST100 teknik taramasi. Sonuc 10 dakika onbelleklenir; tum kullanicilar
 * ayni piyasa verisini paylasir. Hata durumunda bos liste doner.
 */
async function getTechnicals(options) {
  const opts = options || {};
  const holdings = Array.from(
    new Set((opts.holdings || []).map((s) => String(s || '').toUpperCase()))
  ).filter((s) => bySymbol[s]);

  const stale = !cache.snapshots.size || Date.now() - cache.at > CACHE_TTL;
  if (stale) {
    if (!inflight) {
      inflight = refresh(holdings)
        .catch((e) => {
          console.error('[teknik] tarama hatasi:', e.message);
          if (!cache.snapshots.size) throw e;
        })
        .finally(() => {
          inflight = null;
        });
    }
    await inflight;
  }
  await ensureSymbols(holdings);
  return buildResult(holdings);
}

function clearCache() {
  cache = {
    at: 0,
    snapshots: new Map(),
    preMap: new Map(),
    shortlist: [],
    market: null,
    scanSize: 0
  };
}

module.exports = {
  computeSnapshot,
  scoreSnapshot,
  getTechnicals,
  clearCache
};
