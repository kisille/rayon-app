// Ersatz für jsonwebtoken: Die Anmeldung gilt nur in diesem Browser.
// Rolle und Name werden bei jeder Anfrage frisch aus der Datenbank gelesen.
import { getDb } from './sqlite.js';

function zuBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function ausBase64(b64) {
  const s = atob(b64);
  return new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0)));
}

function dauerInSekunden(dauer) {
  if (typeof dauer === 'number') return dauer;
  const m = /^(\d+)\s*([smhd])$/.exec(String(dauer || ''));
  if (!m) return 8 * 3600;
  return Number(m[1]) * { s: 1, m: 60, h: 3600, d: 86400 }[m[2]];
}

export default {
  sign(payload, _geheimnis, optionen = {}) {
    const jetzt = Math.floor(Date.now() / 1000);
    const inhalt = { ...payload, iat: jetzt, exp: jetzt + dauerInSekunden(optionen.expiresIn) };
    return `${zuBase64(JSON.stringify({ typ: 'lokal' }))}.${zuBase64(JSON.stringify(inhalt))}.lokal`;
  },

  verify(token) {
    const inhalt = JSON.parse(ausBase64(String(token).split('.')[1]));
    if (!inhalt.exp || Date.now() / 1000 > inhalt.exp) throw new Error('Anmeldung abgelaufen');
    const benutzer = getDb()
      .prepare('SELECT id, benutzername, name, rolle FROM benutzer WHERE id = ?')
      .get(inhalt.id);
    if (!benutzer || benutzer.benutzername !== inhalt.benutzername) throw new Error('Zugang unbekannt');
    return { ...benutzer, rolle: benutzer.rolle || 'admin', iat: inhalt.iat, exp: inhalt.exp };
  },
};
