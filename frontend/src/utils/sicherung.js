// Datensicherung: alle Daten als Datei herunterladen oder wieder einspielen.
import { exportiereDatenbank, importiereDatenbank } from '../local/sqlite.js';

const SCHLUESSEL = 'letzteSicherung';

export function letzteSicherung() {
  try {
    const wert = localStorage.getItem(SCHLUESSEL);
    return wert ? new Date(wert) : null;
  } catch {
    return null;
  }
}

// Tage seit der letzten Sicherung (null = noch nie)
export function tageSeitSicherung() {
  const d = letzteSicherung();
  if (!d) return null;
  const heute = new Date();
  heute.setHours(0, 0, 0, 0);
  const tag = new Date(d);
  tag.setHours(0, 0, 0, 0);
  return Math.round((heute - tag) / 86400000);
}

export function sicherungText() {
  const tage = tageSeitSicherung();
  if (tage === null) return 'noch keine';
  if (tage <= 0) return 'heute';
  if (tage === 1) return 'gestern';
  return `vor ${tage} Tagen`;
}

export async function sicherungHerunterladen() {
  const bytes = await exportiereDatenbank();
  const datum = new Date().toISOString().split('T')[0];
  const blob = new Blob([bytes], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `vertretungsplaner-sicherung-${datum}.db`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  try { localStorage.setItem(SCHLUESSEL, new Date().toISOString()); } catch {}
  window.dispatchEvent(new Event('sicherung-geaendert'));
}

export async function sicherungEinspielen(datei) {
  const bytes = await datei.arrayBuffer();
  return importiereDatenbank(bytes);
}
