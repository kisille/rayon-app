// Datenbank im Browser: SQLite (sql.js) statt eigenem Server.
// Die Daten werden im IndexedDB des Browsers gespeichert und bleiben auf diesem Gerät.
// Die API ahmt node:sqlite (DatabaseSync) nach, damit die Server-Logik unverändert laufen kann.

import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { initSchema } from './schema.js';

const IDB_NAME = 'vertretungsplaner';
const IDB_STORE = 'daten';
const IDB_KEY = 'datenbank';

let SQL = null;
let rawDb = null;
let readyPromise = null;
let dirty = false;
let inTransaction = false;
let saveChain = Promise.resolve();
let idbVerfuegbar = true;

const tabId = Math.random().toString(36).slice(2);
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('vertretungsplaner-db') : null;

// ─── IndexedDB ───────────────────────────────────────────────────────────────
function idbOpen() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet() {
  const idb = await idbOpen();
  try {
    return await new Promise((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } finally {
    idb.close();
  }
}

async function idbPut(bytes) {
  const idb = await idbOpen();
  try {
    await new Promise((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(bytes, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    idb.close();
  }
}

// ─── node:sqlite-kompatible Hülle ────────────────────────────────────────────
function wert(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'bigint') return Number(v);
  return v;
}

function binde(stmt, params) {
  if (params.length === 1 && params[0] !== null && typeof params[0] === 'object'
      && !Array.isArray(params[0]) && !(params[0] instanceof Uint8Array)) {
    const named = {};
    for (const [k, v] of Object.entries(params[0])) {
      if (/^[:@$]/.test(k)) named[k] = wert(v);
      else { named[':' + k] = wert(v); named['@' + k] = wert(v); named['$' + k] = wert(v); }
    }
    stmt.bind(named);
  } else if (params.length) {
    stmt.bind(params.map(wert));
  }
}

function istLesend(sql) {
  return /^\s*(select|pragma\s+\w+\s*(\(|$)|with\s)/i.test(sql) && !/^\s*pragma\s+\w+\s*=/i.test(sql);
}

class Statement {
  constructor(sql) { this.sql = sql; }

  _vorbereiten(params) {
    const stmt = rawDb.prepare(this.sql);
    try {
      binde(stmt, params);
    } catch (e) {
      stmt.free();
      throw e;
    }
    return stmt;
  }

  get(...params) {
    const stmt = this._vorbereiten(params);
    try {
      return stmt.step() ? stmt.getAsObject() : undefined;
    } finally {
      stmt.free();
    }
  }

  all(...params) {
    const stmt = this._vorbereiten(params);
    try {
      const zeilen = [];
      while (stmt.step()) zeilen.push(stmt.getAsObject());
      return zeilen;
    } finally {
      stmt.free();
    }
  }

  run(...params) {
    const stmt = this._vorbereiten(params);
    try {
      stmt.step();
    } finally {
      stmt.free();
    }
    const changes = rawDb.getRowsModified();
    if (!istLesend(this.sql)) dirty = true;
    const lastInsertRowid = rawDb.exec('SELECT last_insert_rowid() AS id')[0]?.values?.[0]?.[0] ?? 0;
    return { changes, lastInsertRowid };
  }
}

const datenbank = {
  prepare(sql) {
    return new Statement(sql);
  },
  exec(sql) {
    const s = sql.trim().toUpperCase();
    if (s.startsWith('BEGIN')) inTransaction = true;
    rawDb.exec(sql);
    if (s.startsWith('COMMIT') || s.startsWith('END') || s.startsWith('ROLLBACK')) inTransaction = false;
    if (!istLesend(sql)) dirty = true;
  },
};

export function getDb() {
  if (!rawDb) throw new Error('Datenbank ist noch nicht bereit');
  return datenbank;
}

// Nach einem Fehler mitten in einer Transaktion aufräumen
export function offeneTransaktionAbbrechen() {
  if (inTransaction) {
    try { rawDb.exec('ROLLBACK'); } catch {}
    inTransaction = false;
  }
}

// ─── Start ───────────────────────────────────────────────────────────────────
function oeffne(bytes) {
  const db = bytes ? new SQL.Database(bytes) : new SQL.Database();
  db.exec('PRAGMA foreign_keys = ON');
  return db;
}

async function laden() {
  SQL = await initSqlJs({ locateFile: () => wasmUrl });
  let bytes = null;
  try {
    bytes = await idbGet();
  } catch (e) {
    console.error('[Speicher] IndexedDB nicht verfügbar:', e);
    idbVerfuegbar = false;
  }
  rawDb = oeffne(bytes);
  initSchema(datenbank);
  // Erst speichern, wenn wirklich etwas eingetragen wird
  dirty = false;

  channel?.addEventListener('message', (ev) => {
    if (ev.data?.typ === 'gespeichert' && ev.data.von !== tabId) {
      // Anderer Tab hat gespeichert → aktuellen Stand übernehmen
      saveChain = saveChain.catch(() => {}).then(async () => {
        if (dirty) return;
        const neu = await idbGet();
        if (neu) {
          rawDb.close();
          rawDb = oeffne(neu);
        }
      });
    }
  });
}

export function bereit() {
  if (!readyPromise) {
    readyPromise = laden().catch((e) => {
      readyPromise = null;
      throw e;
    });
  }
  return readyPromise;
}

export function speicherVerfuegbar() {
  return idbVerfuegbar;
}

// ─── Speichern ───────────────────────────────────────────────────────────────
function exportiereRoh() {
  const bytes = rawDb.export();
  // export() öffnet die Datenbank neu → Pragmas wieder setzen
  rawDb.exec('PRAGMA foreign_keys = ON');
  return bytes;
}

export function persist() {
  saveChain = saveChain.catch(() => {}).then(async () => {
    if (!dirty || !idbVerfuegbar) return;
    dirty = false;
    try {
      await idbPut(exportiereRoh());
    } catch (e) {
      dirty = true;
      throw e;
    }
    channel?.postMessage({ typ: 'gespeichert', von: tabId });
    // Browser bitten, die Daten nicht automatisch zu löschen
    try { navigator.storage?.persist?.(); } catch {}
  });
  return saveChain;
}

// ─── Sicherung ───────────────────────────────────────────────────────────────
export async function exportiereDatenbank() {
  await bereit();
  await persist();
  return exportiereRoh();
}

const SQLITE_KOPF = 'SQLite format 3\u0000';

export async function importiereDatenbank(bytes) {
  await bereit();
  const daten = new Uint8Array(bytes);
  const kopf = new TextDecoder('latin1').decode(daten.slice(0, 16));
  if (kopf !== SQLITE_KOPF) {
    throw new Error('Das ist keine Sicherungsdatei vom Vertretungsplaner.');
  }
  // Dateien aus dem alten Server (WAL-Modus) auf normalen Modus umstellen
  if (daten[18] === 2) daten[18] = 1;
  if (daten[19] === 2) daten[19] = 1;

  let neu;
  try {
    neu = oeffne(daten);
    const pruefung = neu.exec('PRAGMA integrity_check')[0]?.values?.[0]?.[0];
    if (pruefung !== 'ok') throw new Error('beschädigt');
  } catch {
    try { neu?.close(); } catch {}
    throw new Error('Die Datei ist beschädigt oder keine Sicherung vom Vertretungsplaner.');
  }

  const tabellen = new Set((neu.exec("SELECT name FROM sqlite_master WHERE type='table'")[0]?.values || []).map(r => r[0]));
  if (!tabellen.has('mitarbeiter') || !tabellen.has('rayone')) {
    neu.close();
    throw new Error('Das ist keine Sicherungsdatei vom Vertretungsplaner.');
  }

  // Alte Datenbank ersetzen und auf den aktuellen Stand bringen
  const alt = rawDb;
  rawDb = neu;
  try {
    initSchema(datenbank);
    // Enthält die Sicherung keine Zugänge, bleiben die bisherigen erhalten
    const anzahl = rawDb.exec('SELECT COUNT(*) FROM benutzer')[0].values[0][0];
    let zugaengeUebernommen = false;
    if (anzahl === 0) {
      const res = alt.exec('SELECT id, benutzername, passwort_hash, name, rolle, erstellt_am FROM benutzer');
      const zeilen = res[0]?.values || [];
      for (const z of zeilen) {
        rawDb.run('INSERT INTO benutzer (id, benutzername, passwort_hash, name, rolle, erstellt_am) VALUES (?, ?, ?, ?, ?, ?)', z);
      }
      zugaengeUebernommen = zeilen.length > 0;
    }
    alt.close();
    dirty = true;
    await persist();
    return { zugaengeUebernommen };
  } catch (e) {
    rawDb = alt;
    try { neu.close(); } catch {}
    throw e;
  }
}

export function anzahlZugaenge() {
  return rawDb ? rawDb.exec('SELECT COUNT(*) FROM benutzer')[0].values[0][0] : 0;
}
