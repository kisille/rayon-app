// Axios-Adapter: Anfragen an /api gehen nicht ins Netz, sondern an die Server-Logik im Browser.
import { AxiosError, AxiosHeaders } from 'axios';
import { bereit, persist, offeneTransaktionAbbrechen } from './sqlite.js';
import { app } from './server.js';

function verstaendlicherFehler(e) {
  const text = String(e?.message || e);
  if (text.includes('UNIQUE constraint failed: mitarbeiter.personalnummer')) return 'Diese Personalnummer gibt es schon.';
  if (text.includes('UNIQUE constraint failed: fahrzeuge.kennzeichen')) return 'Dieses Kennzeichen gibt es schon.';
  if (text.includes('UNIQUE constraint failed: rayone.nummer')) return 'Diese Rayon-Nummer gibt es schon.';
  if (text.includes('UNIQUE constraint failed: benutzer.benutzername')) return 'Diesen Benutzernamen gibt es schon.';
  if (text.includes('UNIQUE constraint failed')) return 'Diesen Eintrag gibt es schon.';
  if (text.includes('NOT NULL constraint failed')) return 'Bitte alle Pflichtfelder ausfüllen.';
  if (text.includes('FOREIGN KEY constraint failed')) return 'Das geht nicht, weil der Eintrag noch woanders verwendet wird.';
  return 'Fehler: ' + text;
}

function baueAnfrage(config) {
  let url = config.url || '';
  if (!/^\/api(\/|$|\?)/.test(url)) {
    url = (config.baseURL || '/api').replace(/\/$/, '') + '/' + url.replace(/^\//, '');
  }
  const u = new URL(url, 'http://lokal');
  const query = {};
  for (const [k, v] of u.searchParams.entries()) query[k] = v;
  if (config.params) {
    for (const [k, v] of Object.entries(config.params)) {
      if (v === undefined || v === null) continue;
      query[k] = Array.isArray(v) ? v.map(String) : String(v);
    }
  }
  const headers = {};
  for (const [k, v] of Object.entries(AxiosHeaders.from(config.headers).toJSON())) {
    headers[k.toLowerCase()] = v;
  }
  let body = config.data;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { /* kein JSON */ }
  }
  return {
    method: (config.method || 'get').toUpperCase(),
    path: u.pathname,
    query,
    headers,
    body: body ?? {},
  };
}

export default async function lokalerAdapter(config) {
  const anfrage = baueAnfrage(config);
  let ergebnis;
  try {
    await bereit();
    try {
      ergebnis = app.handle(anfrage);
    } catch (e) {
      offeneTransaktionAbbrechen();
      console.error('[Fehler]', e);
      ergebnis = { statusCode: 500, headers: {}, body: { fehler: verstaendlicherFehler(e) } };
    }
    if (anfrage.method !== 'GET' && anfrage.method !== 'HEAD') {
      await persist();
    }
  } catch (e) {
    console.error('[Speicher]', e);
    ergebnis = {
      statusCode: 500,
      headers: {},
      body: { fehler: 'Die Daten konnten in diesem Browser nicht gespeichert werden. ' + (e?.message || '') },
    };
  }

  let data = ergebnis.body;
  if (config.responseType === 'blob' && !(data instanceof Blob)) {
    const typ = ergebnis.headers['content-type'] || 'application/octet-stream';
    data = new Blob([typeof data === 'string' ? data : JSON.stringify(data)], { type: typ });
  }

  const response = {
    data,
    status: ergebnis.statusCode,
    statusText: String(ergebnis.statusCode),
    headers: AxiosHeaders.from(ergebnis.headers),
    config,
    request: {},
  };

  const gueltig = config.validateStatus;
  if (!gueltig || gueltig(response.status)) return response;
  throw new AxiosError(
    'Request failed with status code ' + response.status,
    response.status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST,
    config,
    response.request,
    response
  );
}
