'use strict';

/**
 * Hesap veritabani (Node yerlesik node:sqlite).
 *
 * Node 22.5+ gerekir. Desteklenmiyorsa uygulama misafir modunda calismaya
 * devam eder; hesap/senkron rotalari 503 dondurur.
 *
 * Veritabani: data/bist100.db (gitignore'da)
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let DatabaseSync = null;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch (_) {
  DatabaseSync = null;
}

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'bist100.db');

let db = null;
let available = false;

function init() {
  if (db) return true;
  if (!DatabaseSync) {
    available = false;
    return false;
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    db = new DatabaseSync(DB_PATH);
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        ai_key_enc TEXT,
        ai_provider TEXT,
        ai_base TEXT,
        ai_model TEXT,
        ai_updated_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        user_agent TEXT,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

      CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        symbol TEXT NOT NULL,
        qty REAL NOT NULL,
        buy_price REAL NOT NULL,
        buy_date TEXT NOT NULL,
        pattern_name TEXT,
        upside_pct REAL,
        eta TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_assets_user ON assets(user_id);

      CREATE TABLE IF NOT EXISTS favorites (
        user_id TEXT NOT NULL,
        symbol TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, symbol),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        symbol TEXT,
        type TEXT NOT NULL,
        severity TEXT,
        title TEXT,
        body TEXT,
        dedupe_key TEXT,
        created_at INTEGER NOT NULL,
        read_at INTEGER,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe
        ON notifications(user_id, dedupe_key);
      CREATE INDEX IF NOT EXISTS idx_notifications_user
        ON notifications(user_id, created_at);

      CREATE TABLE IF NOT EXISTS user_settings (
        user_id TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS sim_accounts (
        user_id TEXT PRIMARY KEY,
        initial_cash REAL NOT NULL,
        cash REAL NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 0,
        interval_min INTEGER NOT NULL DEFAULT 60,
        started_at INTEGER,
        last_run_key TEXT,
        last_run_at INTEGER,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS sim_positions (
        user_id TEXT NOT NULL,
        symbol TEXT NOT NULL,
        qty REAL NOT NULL,
        avg_cost REAL NOT NULL,
        opened_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, symbol),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS sim_trades (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        symbol TEXT NOT NULL,
        side TEXT NOT NULL,
        qty REAL NOT NULL,
        price REAL NOT NULL,
        amount REAL NOT NULL,
        realized_pnl REAL,
        reason TEXT,
        confidence INTEGER,
        decision_id TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_sim_trades_user
        ON sim_trades(user_id, created_at);

      CREATE TABLE IF NOT EXISTS sim_decisions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        summary TEXT,
        actions_json TEXT,
        provider TEXT,
        model TEXT,
        status TEXT,
        error TEXT,
        equity REAL,
        cash REAL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_sim_decisions_user
        ON sim_decisions(user_id, created_at);

      CREATE TABLE IF NOT EXISTS sim_weeks (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        week_start TEXT NOT NULL,
        start_equity REAL NOT NULL,
        end_equity REAL,
        realized_pnl REAL DEFAULT 0,
        unrealized_pnl REAL,
        trades_count INTEGER DEFAULT 0,
        status TEXT DEFAULT 'open',
        snapshot_json TEXT,
        created_at INTEGER NOT NULL,
        closed_at INTEGER,
        UNIQUE(user_id, week_start),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_sim_weeks_user
        ON sim_weeks(user_id, week_start);

      CREATE TABLE IF NOT EXISTS sim_ticket_marks (
        user_id TEXT NOT NULL,
        decision_id TEXT NOT NULL,
        action_index INTEGER NOT NULL,
        status TEXT NOT NULL,
        actual_price REAL,
        actual_qty REAL,
        note TEXT,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, decision_id, action_index),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `);
    // Eski veritabanlari icin sanal portfoy karar sikligi kolonu.
    try {
      const simCols = db
        .prepare("SELECT name FROM pragma_table_info('sim_accounts')")
        .all();
      if (!simCols.some((c) => c.name === 'interval_min')) {
        db.exec(
          'ALTER TABLE sim_accounts ADD COLUMN interval_min INTEGER NOT NULL DEFAULT 60'
        );
      }
    } catch (e) {
      console.error('[db] sim interval migration:', e.message);
    }
    available = true;
    return true;
  } catch (e) {
    available = false;
    console.error('[db] Veritabani baslatilamadi:', e.message);
    return false;
  }
}

function ensure() {
  if (!db && !init()) {
    throw new Error('Hesap veritabani kullanilamiyor (Node.js 22.5+ gerekli)');
  }
  return db;
}

function isAvailable() {
  if (!db) init();
  return available;
}

function round(n, d = 2) {
  if (n == null || !isFinite(n)) return null;
  const f = Math.pow(10, d);
  return Math.round(n * f) / f;
}

function mapUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    createdAt: row.created_at,
    aiConfigured: !!row.ai_key_enc,
    aiProvider: row.ai_provider || null,
    aiBase: row.ai_base || null,
    aiModel: row.ai_model || null,
    aiUpdatedAt: row.ai_updated_at || null
  };
}

function mapAsset(row) {
  if (!row) return null;
  return {
    id: row.id,
    symbol: row.symbol,
    qty: row.qty,
    buyPrice: row.buy_price,
    buyDate: row.buy_date,
    patternName: row.pattern_name || null,
    upsidePct: row.upside_pct == null ? null : row.upside_pct,
    eta: row.eta || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

/* ------------------------------- users ------------------------------- */

function createUser({ id, email, passwordHash, passwordSalt }) {
  const d = ensure();
  d.prepare(
    'INSERT INTO users (id, email, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(id, email, passwordHash, passwordSalt, Date.now());
  return findUserById(id);
}

function findUserByEmail(email) {
  const d = ensure();
  return d.prepare('SELECT * FROM users WHERE email = ?').get(String(email).toLowerCase());
}

function findUserById(id) {
  const d = ensure();
  return d.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

function updateUserPassword(userId, passwordHash, passwordSalt) {
  const d = ensure();
  d.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?').run(
    passwordHash,
    passwordSalt,
    userId
  );
  return findUserById(userId);
}

/* ------------------------------ sessions ----------------------------- */

function createSession({ tokenHash, userId, expiresAt, userAgent }) {
  const d = ensure();
  d.prepare(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)'
  ).run(tokenHash, userId, Date.now(), expiresAt, userAgent || null);
}

function findSession(tokenHash) {
  const d = ensure();
  const row = d
    .prepare(
      'SELECT s.token_hash, s.user_id, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?'
    )
    .get(tokenHash);
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    d.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return { user: mapUser(row), expiresAt: row.expires_at };
}

function deleteSession(tokenHash) {
  const d = ensure();
  d.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

function deleteUserSessions(userId) {
  const d = ensure();
  d.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

function purgeExpiredSessions() {
  const d = ensure();
  d.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
}

/* ------------------------------- assets ------------------------------ */

function listAssets(userId) {
  const d = ensure();
  return d
    .prepare('SELECT * FROM assets WHERE user_id = ? ORDER BY created_at ASC')
    .all(userId)
    .map(mapAsset);
}

function insertAsset(userId, input) {
  const d = ensure();
  const id = crypto.randomUUID();
  const now = Date.now();
  d.prepare(
    `INSERT INTO assets
      (id, user_id, symbol, qty, buy_price, buy_date, pattern_name, upside_pct, eta, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    userId,
    String(input.symbol || '').toUpperCase(),
    Number(input.qty) || 0,
    Number(input.buyPrice) || 0,
    String(input.buyDate || ''),
    input.patternName ? String(input.patternName) : null,
    input.upsidePct == null ? null : Number(input.upsidePct),
    input.eta ? String(input.eta) : null,
    now,
    now
  );
  return mapAsset(d.prepare('SELECT * FROM assets WHERE id = ?').get(id));
}

function deleteAsset(userId, id) {
  const d = ensure();
  const info = d.prepare('DELETE FROM assets WHERE id = ? AND user_id = ?').run(id, userId);
  return info.changes > 0;
}

/**
 * Bu cihazdaki varliklari hesaba aktarir; ayni sembol/adet/fiyat/tarih
 * kombinasyonu zaten varsa atlar.
 */
function importAssets(userId, assets) {
  const d = ensure();
  let imported = 0;
  let skipped = 0;
  const find = d.prepare(
    'SELECT id FROM assets WHERE user_id = ? AND symbol = ? AND qty = ? AND buy_price = ? AND buy_date = ?'
  );
  for (const a of assets || []) {
    const symbol = String(a.symbol || '').toUpperCase();
    const qty = Number(a.qty) || 0;
    const buyPrice = Number(a.buyPrice) || 0;
    const buyDate = String(a.buyDate || '');
    if (!symbol || qty <= 0 || buyPrice <= 0) {
      skipped++;
      continue;
    }
    const existing = find.get(userId, symbol, qty, buyPrice, buyDate);
    if (existing) {
      skipped++;
      continue;
    }
    insertAsset(userId, {
      symbol,
      qty,
      buyPrice,
      buyDate,
      patternName: a.patternName,
      upsidePct: a.upsidePct,
      eta: a.eta
    });
    imported++;
  }
  return { imported, skipped, assets: listAssets(userId) };
}

/* ----------------------------- favorites ----------------------------- */

function listFavorites(userId) {
  const d = ensure();
  return d
    .prepare('SELECT symbol FROM favorites WHERE user_id = ? ORDER BY created_at ASC')
    .all(userId)
    .map((r) => r.symbol);
}

function setFavorite(userId, symbol, favorite) {
  const d = ensure();
  const sym = String(symbol || '').toUpperCase();
  if (!sym) return listFavorites(userId);
  if (favorite) {
    d.prepare('INSERT OR IGNORE INTO favorites (user_id, symbol, created_at) VALUES (?, ?, ?)').run(
      userId,
      sym,
      Date.now()
    );
  } else {
    d.prepare('DELETE FROM favorites WHERE user_id = ? AND symbol = ?').run(userId, sym);
  }
  return listFavorites(userId);
}

/* ---------------------------- bildirimler ---------------------------- */

function mapNotification(row) {
  if (!row) return null;
  return {
    id: row.id,
    symbol: row.symbol || null,
    type: row.type,
    severity: row.severity || 'info',
    title: row.title || '',
    body: row.body || '',
    dedupeKey: row.dedupe_key || null,
    createdAt: row.created_at,
    readAt: row.read_at || null
  };
}

function listNotifications(userId, limit) {
  const d = ensure();
  const lim = Math.min(Math.max(Number(limit) || 100, 1), 200);
  return d
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(userId, lim)
    .map(mapNotification);
}

function countUnreadNotifications(userId) {
  const d = ensure();
  return d
    .prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read_at IS NULL')
    .get(userId).c;
}

/**
 * Bildirim ekler. dedupe_key ayni ise tekrar eklemez (INSERT OR IGNORE).
 * Donus: { created, notification }
 */
function insertNotification(userId, input) {
  const d = ensure();
  const n = input || {};
  const id = crypto.randomUUID();
  const dedupeKey = n.dedupeKey ? String(n.dedupeKey).slice(0, 200) : null;
  const createdAt = Number(n.createdAt) || Date.now();
  const info = d
    .prepare(
      `INSERT OR IGNORE INTO notifications
        (id, user_id, symbol, type, severity, title, body, dedupe_key, created_at, read_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
    )
    .run(
      id,
      userId,
      n.symbol ? String(n.symbol).toUpperCase().slice(0, 12) : null,
      String(n.type || 'info').slice(0, 40),
      String(n.severity || 'info').slice(0, 16),
      String(n.title || '').slice(0, 160),
      String(n.body || '').slice(0, 600),
      dedupeKey,
      createdAt
    );

  if (!info.changes) {
    const existing = dedupeKey
      ? d
          .prepare('SELECT * FROM notifications WHERE user_id = ? AND dedupe_key = ?')
          .get(userId, dedupeKey)
      : null;
    return { created: false, notification: mapNotification(existing) };
  }
  const row = d.prepare('SELECT * FROM notifications WHERE id = ?').get(id);
  // Kullanici basina en yeni 200 bildirimi tut.
  d.prepare(
    `DELETE FROM notifications
     WHERE user_id = ? AND id NOT IN (
       SELECT id FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 200
     )`
  ).run(userId, userId);
  return { created: true, notification: mapNotification(row) };
}

function markNotificationsRead(userId, ids) {
  const d = ensure();
  const now = Date.now();
  if (Array.isArray(ids) && ids.length) {
    const stmt = d.prepare(
      'UPDATE notifications SET read_at = ? WHERE user_id = ? AND id = ? AND read_at IS NULL'
    );
    for (const id of ids.slice(0, 200)) stmt.run(now, userId, String(id));
  } else {
    d.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(
      now,
      userId
    );
  }
  return countUnreadNotifications(userId);
}

function clearNotifications(userId) {
  const d = ensure();
  d.prepare('DELETE FROM notifications WHERE user_id = ?').run(userId);
}

/* ---------------------------- kullanici ayarlari -------------------- */

function getUserSettings(userId) {
  const d = ensure();
  const row = d.prepare('SELECT data FROM user_settings WHERE user_id = ?').get(userId);
  if (!row) return null;
  try {
    return JSON.parse(row.data);
  } catch (_) {
    return null;
  }
}

function saveUserSettings(userId, data) {
  const d = ensure();
  const json = JSON.stringify(data && typeof data === 'object' ? data : {});
  d.prepare(
    `INSERT INTO user_settings (user_id, data, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
  ).run(userId, json, Date.now());
  return data || {};
}

/* --------------------------- sanal portfoy -------------------------- */

function mapSimAccount(row) {
  if (!row) return null;
  return {
    userId: row.user_id,
    initialCash: row.initial_cash,
    cash: row.cash,
    enabled: !!row.enabled,
    intervalMin: row.interval_min == null ? 60 : Number(row.interval_min),
    startedAt: row.started_at,
    lastRunKey: row.last_run_key || null,
    lastRunAt: row.last_run_at || null,
    lastError: row.last_error || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapSimPosition(row) {
  if (!row) return null;
  return {
    symbol: row.symbol,
    qty: row.qty,
    avgCost: row.avg_cost,
    openedAt: row.opened_at,
    updatedAt: row.updated_at
  };
}

function mapSimTrade(row) {
  if (!row) return null;
  return {
    id: row.id,
    symbol: row.symbol,
    side: row.side,
    qty: row.qty,
    price: row.price,
    amount: row.amount,
    realizedPnl: row.realized_pnl,
    reason: row.reason || '',
    confidence: row.confidence,
    decisionId: row.decision_id || null,
    createdAt: row.created_at
  };
}

function mapSimDecision(row) {
  if (!row) return null;
  let actions = [];
  try {
    actions = JSON.parse(row.actions_json || '[]');
  } catch (_) {
    actions = [];
  }
  return {
    id: row.id,
    summary: row.summary || '',
    actions: Array.isArray(actions) ? actions : [],
    provider: row.provider || null,
    model: row.model || null,
    status: row.status || 'ok',
    error: row.error || null,
    equity: row.equity,
    cash: row.cash,
    createdAt: row.created_at
  };
}

function mapSimWeek(row) {
  if (!row) return null;
  let snapshot = null;
  try {
    snapshot = row.snapshot_json ? JSON.parse(row.snapshot_json) : null;
  } catch (_) {
    snapshot = null;
  }
  return {
    id: row.id,
    weekStart: row.week_start,
    startEquity: row.start_equity,
    endEquity: row.end_equity,
    realizedPnl: row.realized_pnl,
    unrealizedPnl: row.unrealized_pnl,
    tradesCount: row.trades_count,
    status: row.status,
    snapshot,
    createdAt: row.created_at,
    closedAt: row.closed_at || null
  };
}

function getSimAccount(userId) {
  const d = ensure();
  return mapSimAccount(d.prepare('SELECT * FROM sim_accounts WHERE user_id = ?').get(userId));
}

function createSimAccount(userId, initialCash, intervalMin) {
  const d = ensure();
  const cash = Number(initialCash) > 0 ? Number(initialCash) : 5000;
  const interval = Number(intervalMin) > 0 ? Math.round(Number(intervalMin)) : 60;
  const now = Date.now();
  d.prepare(
    `INSERT OR IGNORE INTO sim_accounts
      (user_id, initial_cash, cash, enabled, interval_min, started_at, created_at, updated_at)
     VALUES (?, ?, ?, 1, ?, ?, ?, ?)`
  ).run(userId, cash, cash, interval, now, now, now);
  return getSimAccount(userId);
}

function setSimInterval(userId, intervalMin) {
  const d = ensure();
  d.prepare('UPDATE sim_accounts SET interval_min = ?, updated_at = ? WHERE user_id = ?').run(
    Number(intervalMin) || 60,
    Date.now(),
    userId
  );
  return getSimAccount(userId);
}

function deleteSimData(userId) {
  const d = ensure();
  d.exec('BEGIN IMMEDIATE');
  try {
    for (const table of ['sim_trades', 'sim_decisions', 'sim_weeks', 'sim_positions', 'sim_ticket_marks']) {
      d.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId);
    }
    d.prepare('DELETE FROM sim_accounts WHERE user_id = ?').run(userId);
    d.exec('COMMIT');
  } catch (e) {
    try {
      d.exec('ROLLBACK');
    } catch (_) {
      /* yoksay */
    }
    throw e;
  }
}

function setSimEnabled(userId, enabled) {
  const d = ensure();
  d.prepare('UPDATE sim_accounts SET enabled = ?, updated_at = ? WHERE user_id = ?').run(
    enabled ? 1 : 0,
    Date.now(),
    userId
  );
  return getSimAccount(userId);
}

function setSimRunStatus(userId, runKey, error) {
  const d = ensure();
  d.prepare(
    'UPDATE sim_accounts SET last_run_key = ?, last_run_at = ?, last_error = ?, updated_at = ? WHERE user_id = ?'
  ).run(runKey || null, Date.now(), error ? String(error).slice(0, 500) : null, Date.now(), userId);
  return getSimAccount(userId);
}

function touchSimRun(userId) {
  const d = ensure();
  const now = Date.now();
  d.prepare('UPDATE sim_accounts SET last_run_at = ?, updated_at = ? WHERE user_id = ?').run(
    now,
    now,
    userId
  );
}

function listSimEnabledUsers() {
  const d = ensure();
  return d
    .prepare('SELECT * FROM sim_accounts WHERE enabled = 1')
    .all()
    .map(mapSimAccount);
}

function listSimAccounts() {
  const d = ensure();
  return d.prepare('SELECT * FROM sim_accounts').all().map(mapSimAccount);
}

function listSimPositions(userId) {
  const d = ensure();
  return d
    .prepare('SELECT * FROM sim_positions WHERE user_id = ? ORDER BY symbol ASC')
    .all(userId)
    .map(mapSimPosition);
}

function upsertSimPosition(userId, symbol, qty, avgCost, openedAt) {
  const d = ensure();
  const now = Date.now();
  d.prepare(
    `INSERT INTO sim_positions (user_id, symbol, qty, avg_cost, opened_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, symbol) DO UPDATE SET
       qty = excluded.qty,
       avg_cost = excluded.avg_cost,
       updated_at = excluded.updated_at`
  ).run(
    userId,
    String(symbol || '').toUpperCase(),
    Number(qty) || 0,
    Number(avgCost) || 0,
    openedAt || now,
    now
  );
}

function deleteSimPosition(userId, symbol) {
  const d = ensure();
  d.prepare('DELETE FROM sim_positions WHERE user_id = ? AND symbol = ?').run(
    userId,
    String(symbol || '').toUpperCase()
  );
}

function updateSimCash(userId, cash) {
  const d = ensure();
  d.prepare('UPDATE sim_accounts SET cash = ?, updated_at = ? WHERE user_id = ?').run(
    Number(cash) || 0,
    Date.now(),
    userId
  );
}

function insertSimTrade(userId, trade) {
  const d = ensure();
  const id = trade.id || crypto.randomUUID();
  d.prepare(
    `INSERT INTO sim_trades
      (id, user_id, symbol, side, qty, price, amount, realized_pnl, reason, confidence, decision_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    userId,
    String(trade.symbol || '').toUpperCase(),
    String(trade.side || 'buy'),
    Number(trade.qty) || 0,
    Number(trade.price) || 0,
    Number(trade.amount) || 0,
    trade.realizedPnl == null ? null : Number(trade.realizedPnl),
    trade.reason ? String(trade.reason).slice(0, 500) : null,
    trade.confidence == null ? null : Math.round(Number(trade.confidence)),
    trade.decisionId || null,
    Number(trade.createdAt) || Date.now()
  );
  return id;
}

function listSimTrades(userId, limit) {
  const d = ensure();
  const lim = Math.min(Math.max(Number(limit) || 100, 1), 500);
  return d
    .prepare('SELECT * FROM sim_trades WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(userId, lim)
    .map(mapSimTrade);
}

function insertSimDecision(userId, decision) {
  const d = ensure();
  const id = decision.id || crypto.randomUUID();
  d.prepare(
    `INSERT INTO sim_decisions
      (id, user_id, summary, actions_json, provider, model, status, error, equity, cash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    userId,
    decision.summary ? String(decision.summary).slice(0, 800) : null,
    JSON.stringify(decision.actions || []),
    decision.provider || null,
    decision.model || null,
    decision.status || 'ok',
    decision.error ? String(decision.error).slice(0, 500) : null,
    decision.equity == null ? null : Number(decision.equity),
    decision.cash == null ? null : Number(decision.cash),
    Number(decision.createdAt) || Date.now()
  );
  return id;
}

function listSimDecisions(userId, limit) {
  const d = ensure();
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return d
    .prepare('SELECT * FROM sim_decisions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(userId, lim)
    .map(mapSimDecision);
}

function getLastSimDecisionBefore(userId, timestamp) {
  const d = ensure();
  return mapSimDecision(
    d
      .prepare(
        'SELECT * FROM sim_decisions WHERE user_id = ? AND created_at <= ? ORDER BY created_at DESC LIMIT 1'
      )
      .get(userId, Number(timestamp) || Date.now())
  );
}

function getSimDecision(userId, decisionId) {
  const d = ensure();
  return mapSimDecision(
    d
      .prepare('SELECT * FROM sim_decisions WHERE user_id = ? AND id = ?')
      .get(userId, String(decisionId || ''))
  );
}

function mapSimTicketMark(row) {
  if (!row) return null;
  return {
    decisionId: row.decision_id,
    actionIndex: row.action_index,
    status: row.status,
    actualPrice: row.actual_price,
    actualQty: row.actual_qty,
    note: row.note || '',
    updatedAt: row.updated_at
  };
}

function listSimTicketMarks(userId, limit) {
  const d = ensure();
  const lim = Math.min(Math.max(Number(limit) || 500, 1), 2000);
  return d
    .prepare(
      'SELECT * FROM sim_ticket_marks WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?'
    )
    .all(userId, lim)
    .map(mapSimTicketMark);
}

/**
 * Onaylanan (aynen/farkli) fisleri karar aksiyonlariyla birlikte getirir.
 * Kronolojik sirada; portfoy hesabi icin kullanilir.
 */
function listSimApprovedMarks(userId) {
  const d = ensure();
  return d
    .prepare(
      `SELECT m.decision_id, m.action_index, m.status, m.actual_price, m.actual_qty,
              m.note, m.updated_at, d.actions_json, d.created_at AS decision_created_at
       FROM sim_ticket_marks m
       JOIN sim_decisions d ON d.id = m.decision_id AND d.user_id = m.user_id
       WHERE m.user_id = ? AND m.status IN ('done', 'different')
       ORDER BY d.created_at ASC, m.action_index ASC`
    )
    .all(userId)
    .map((r) => ({
      decisionId: r.decision_id,
      actionIndex: r.action_index,
      status: r.status,
      actualPrice: r.actual_price,
      actualQty: r.actual_qty,
      note: r.note || '',
      updatedAt: r.updated_at,
      actionsJson: r.actions_json,
      decisionCreatedAt: r.decision_created_at
    }));
}

function upsertSimTicketMark(userId, mark) {
  const d = ensure();
  const decisionId = String(mark.decisionId || '');
  const actionIndex = Math.max(0, Math.floor(Number(mark.actionIndex) || 0));
  const status = String(mark.status || 'pending');
  if (status === 'pending') {
    d.prepare(
      'DELETE FROM sim_ticket_marks WHERE user_id = ? AND decision_id = ? AND action_index = ?'
    ).run(userId, decisionId, actionIndex);
    return null;
  }
  const actualPrice =
    mark.actualPrice == null || !isFinite(Number(mark.actualPrice))
      ? null
      : Number(mark.actualPrice);
  const actualQty =
    mark.actualQty == null || !isFinite(Number(mark.actualQty))
      ? null
      : Number(mark.actualQty);
  d.prepare(
    `INSERT INTO sim_ticket_marks
      (user_id, decision_id, action_index, status, actual_price, actual_qty, note, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, decision_id, action_index) DO UPDATE SET
       status = excluded.status,
       actual_price = excluded.actual_price,
       actual_qty = excluded.actual_qty,
       note = excluded.note,
       updated_at = excluded.updated_at`
  ).run(
    userId,
    decisionId,
    actionIndex,
    status,
    actualPrice,
    actualQty,
    mark.note ? String(mark.note).slice(0, 240) : null,
    Date.now()
  );
  return mapSimTicketMark(
    d
      .prepare(
        'SELECT * FROM sim_ticket_marks WHERE user_id = ? AND decision_id = ? AND action_index = ?'
      )
      .get(userId, decisionId, actionIndex)
  );
}

function getSimWeek(userId, weekStart) {
  const d = ensure();
  return mapSimWeek(
    d
      .prepare('SELECT * FROM sim_weeks WHERE user_id = ? AND week_start = ?')
      .get(userId, weekStart)
  );
}

function createSimWeek(userId, weekStart, startEquity) {
  const d = ensure();
  d.prepare(
    `INSERT OR IGNORE INTO sim_weeks
      (id, user_id, week_start, start_equity, status, created_at)
     VALUES (?, ?, ?, ?, 'open', ?)`
  ).run(crypto.randomUUID(), userId, weekStart, Number(startEquity) || 0, Date.now());
  return getSimWeek(userId, weekStart);
}

function closeSimWeek(userId, weekStart, data) {
  const d = ensure();
  d.prepare(
    `UPDATE sim_weeks SET
       end_equity = ?, realized_pnl = ?, unrealized_pnl = ?, trades_count = ?,
       status = 'closed', snapshot_json = ?, closed_at = ?
     WHERE user_id = ? AND week_start = ?`
  ).run(
    Number(data.endEquity) || 0,
    Number(data.realizedPnl) || 0,
    Number(data.unrealizedPnl) || 0,
    Number(data.tradesCount) || 0,
    JSON.stringify(data.snapshot || {}),
    Date.now(),
    userId,
    weekStart
  );
  return getSimWeek(userId, weekStart);
}

function listSimWeeks(userId, limit) {
  const d = ensure();
  const lim = Math.min(Math.max(Number(limit) || 12, 1), 52);
  return d
    .prepare('SELECT * FROM sim_weeks WHERE user_id = ? ORDER BY week_start DESC LIMIT ?')
    .all(userId, lim)
    .map(mapSimWeek);
}

function sumSimRealized(userId, from, to) {
  const d = ensure();
  return (
    d
      .prepare(
        'SELECT COALESCE(SUM(realized_pnl), 0) AS s FROM sim_trades WHERE user_id = ? AND created_at >= ? AND created_at <= ?'
      )
      .get(userId, from, to).s || 0
  );
}

function countSimTrades(userId, from, to) {
  const d = ensure();
  return d
    .prepare(
      'SELECT COUNT(*) AS c FROM sim_trades WHERE user_id = ? AND created_at >= ? AND created_at <= ?'
    )
    .get(userId, from, to).c;
}

function withTransaction(fn) {
  const d = ensure();
  d.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    d.exec('COMMIT');
    return result;
  } catch (e) {
    try {
      d.exec('ROLLBACK');
    } catch (_) {
      /* yoksay */
    }
    throw e;
  }
}

/* ------------------------------ AI key ------------------------------- */

function setUserAiConfig(userId, { apiKeyEnc, provider, apiBase, model }) {
  const d = ensure();
  d.prepare(
    'UPDATE users SET ai_key_enc = ?, ai_provider = ?, ai_base = ?, ai_model = ?, ai_updated_at = ? WHERE id = ?'
  ).run(apiKeyEnc || null, provider || null, apiBase || null, model || null, Date.now(), userId);
  return mapUser(findUserById(userId));
}

function getUserAiConfig(userId) {
  const d = ensure();
  const row = d
    .prepare('SELECT ai_key_enc, ai_provider, ai_base, ai_model, ai_updated_at FROM users WHERE id = ?')
    .get(userId);
  if (!row) return null;
  return {
    apiKeyEnc: row.ai_key_enc || null,
    provider: row.ai_provider || null,
    apiBase: row.ai_base || null,
    model: row.ai_model || null,
    updatedAt: row.ai_updated_at || null
  };
}

function clearUserAiConfig(userId) {
  const d = ensure();
  d.prepare(
    'UPDATE users SET ai_key_enc = NULL, ai_provider = NULL, ai_base = NULL, ai_model = NULL, ai_updated_at = ? WHERE id = ?'
  ).run(Date.now(), userId);
  return mapUser(findUserById(userId));
}

module.exports = {
  DB_PATH,
  init,
  isAvailable,
  mapUser,
  createUser,
  findUserByEmail,
  findUserById,
  updateUserPassword,
  createSession,
  findSession,
  deleteSession,
  deleteUserSessions,
  purgeExpiredSessions,
  listAssets,
  insertAsset,
  deleteAsset,
  importAssets,
  listFavorites,
  setFavorite,
  listNotifications,
  countUnreadNotifications,
  insertNotification,
  markNotificationsRead,
  clearNotifications,
  getUserSettings,
  saveUserSettings,
  getSimAccount,
  createSimAccount,
  setSimEnabled,
  setSimInterval,
  deleteSimData,
  setSimRunStatus,
  touchSimRun,
  listSimEnabledUsers,
  listSimAccounts,
  listSimPositions,
  upsertSimPosition,
  deleteSimPosition,
  updateSimCash,
  insertSimTrade,
  listSimTrades,
  insertSimDecision,
  listSimDecisions,
  getLastSimDecisionBefore,
  getSimDecision,
  listSimTicketMarks,
  listSimApprovedMarks,
  upsertSimTicketMark,
  getSimWeek,
  createSimWeek,
  closeSimWeek,
  listSimWeeks,
  sumSimRealized,
  countSimTrades,
  withTransaction,
  setUserAiConfig,
  getUserAiConfig,
  clearUserAiConfig
};
