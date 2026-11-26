import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../App.jsx';
import api from '../utils/api.js';
import { sicherungEinspielen } from '../utils/sicherung.js';

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [form, setForm] = useState({ benutzername: '', passwort: '' });
  const [neu, setNeu] = useState({ name: '', benutzername: '', passwort: '', passwort2: '' });
  const [einrichtung, setEinrichtung] = useState(null); // null = lädt, true = erster Start, false = Anmeldung
  const [fehler, setFehler] = useState('');
  const [hinweis, setHinweis] = useState('');
  const [laden, setLaden] = useState(false);
  const dateiRef = useRef(null);

  const grund = searchParams.get('grund');
  const sitzungAbgelaufen = grund === 'sitzung-abgelaufen';

  const pruefeEinrichtung = async () => {
    try {
      const { data } = await api.get('/setup/status');
      setEinrichtung(!!data.braucht_einrichtung);
    } catch (err) {
      setEinrichtung(false);
      setFehler(err.response?.data?.fehler || 'Die Daten konnten in diesem Browser nicht geladen werden.');
    }
  };

  useEffect(() => {
    pruefeEinrichtung();
    if (grund === 'sicherung') setHinweis('Sicherung eingespielt. Bitte mit dem Zugang aus der Sicherung anmelden.');
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFehler('');
    setLaden(true);
    try {
      const { data } = await api.post('/auth/login', form);
      login(data.token, { name: data.name, benutzername: form.benutzername, rolle: data.rolle || 'admin' });
      navigate('/');
    } catch (err) {
      if (!err.response) {
        setFehler('Die Daten konnten in diesem Browser nicht geladen werden.');
      } else if (err.response.status === 401) {
        setFehler('Ungültige Anmeldedaten. Bitte Benutzername und Passwort prüfen.');
      } else {
        setFehler(err.response.data?.fehler || `Fehler: ${err.response.status}`);
      }
    } finally {
      setLaden(false);
    }
  };

  const zugangAnlegen = async (e) => {
    e.preventDefault();
    setFehler('');
    if (neu.passwort !== neu.passwort2) {
      setFehler('Die Passwörter stimmen nicht überein.');
      return;
    }
    if (neu.passwort.length < 8) {
      setFehler('Das Passwort muss mindestens 8 Zeichen lang sein.');
      return;
    }
    setLaden(true);
    try {
      const { data } = await api.post('/setup', { name: neu.name, benutzername: neu.benutzername, passwort: neu.passwort });
      login(data.token, { name: data.name, benutzername: neu.benutzername.trim(), rolle: data.rolle || 'admin' });
      navigate('/');
    } catch (err) {
      setFehler(err.response?.data?.fehler || 'Der Zugang konnte nicht angelegt werden.');
      if (err.response?.status === 409) setEinrichtung(false);
    } finally {
      setLaden(false);
    }
  };

  const sicherungGewaehlt = async (e) => {
    const datei = e.target.files?.[0];
    e.target.value = '';
    if (!datei) return;
    setFehler('');
    setHinweis('');
    setLaden(true);
    try {
      await sicherungEinspielen(datei);
      const { data } = await api.get('/setup/status');
      if (data.braucht_einrichtung) {
        setHinweis('Daten eingespielt. Lege jetzt noch deinen Zugang an.');
        setEinrichtung(true);
      } else {
        setHinweis('Sicherung eingespielt. Bitte mit dem Zugang aus der Sicherung anmelden.');
        setEinrichtung(false);
      }
    } catch (err) {
      setFehler(err?.message || 'Die Sicherung konnte nicht eingespielt werden.');
    } finally {
      setLaden(false);
    }
  };

  return (
    <div className="min-h-screen bg-yellow-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {sitzungAbgelaufen && (
          <div className="bg-amber-50 border border-amber-300 text-amber-800 px-4 py-3 rounded-lg text-sm mb-6 text-center">
            Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an.
          </div>
        )}

        {/* Logo/Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-20 h-20 bg-yellow-400 rounded-2xl shadow-lg mb-4">
            <span className="text-4xl font-black text-white">R</span>
          </div>
          <h1 className="text-2xl font-bold text-gray-900">Rayon-Verwaltung</h1>
          <p className="text-gray-500 mt-1">
            {einrichtung ? 'Erster Start: Zugang anlegen' : 'Anmeldung für Standortleiter'}
          </p>
        </div>

        {hinweis && (
          <div className="bg-green-50 border border-green-200 text-green-800 px-4 py-3 rounded-lg text-sm mb-4 text-center">
            {hinweis}
          </div>
        )}

        {einrichtung === null ? (
          <div className="card text-center text-gray-400 py-10">Laden...</div>
        ) : einrichtung ? (
          <div className="card">
            <form onSubmit={zugangAnlegen} className="space-y-4">
              <div>
                <label className="label">Dein Name</label>
                <input
                  type="text"
                  className="input"
                  value={neu.name}
                  onChange={(e) => setNeu({ ...neu, name: e.target.value })}
                  required
                  autoFocus
                />
              </div>
              <div>
                <label className="label">Benutzername</label>
                <input
                  type="text"
                  className="input"
                  value={neu.benutzername}
                  onChange={(e) => setNeu({ ...neu, benutzername: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="label">Passwort <span className="text-gray-400 font-normal">(min. 8 Zeichen)</span></label>
                <input
                  type="password"
                  className="input"
                  value={neu.passwort}
                  onChange={(e) => setNeu({ ...neu, passwort: e.target.value })}
                  required
                  minLength={8}
                  autoComplete="new-password"
                />
              </div>
              <div>
                <label className="label">Passwort wiederholen</label>
                <input
                  type="password"
                  className="input"
                  value={neu.passwort2}
                  onChange={(e) => setNeu({ ...neu, passwort2: e.target.value })}
                  required
                  autoComplete="new-password"
                />
              </div>

              {fehler && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{fehler}</div>
              )}

              <button type="submit" disabled={laden} className="btn-primary w-full py-3 text-base">
                {laden ? 'Bitte warten...' : 'Zugang anlegen'}
              </button>
            </form>

            <div className="mt-4 pt-4 border-t border-gray-100 text-center">
              <input ref={dateiRef} type="file" className="hidden" onChange={sicherungGewaehlt} />
              <button
                type="button"
                onClick={() => dateiRef.current?.click()}
                disabled={laden}
                className="text-sm text-yellow-700 hover:text-yellow-800 font-medium"
              >
                Ich habe eine Sicherungsdatei
              </button>
            </div>
          </div>
        ) : (
          <div className="card">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="label">Benutzername</label>
                <input
                  type="text"
                  className="input"
                  value={form.benutzername}
                  onChange={(e) => setForm({ ...form, benutzername: e.target.value })}
                  required
                  autoFocus
                  autoComplete="off"
                />
              </div>
              <div>
                <label className="label">Passwort</label>
                <input
                  type="password"
                  className="input"
                  value={form.passwort}
                  onChange={(e) => setForm({ ...form, passwort: e.target.value })}
                  placeholder="••••••••"
                  required
                  autoComplete="current-password"
                />
              </div>

              {fehler && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
                  {fehler}
                </div>
              )}

              <button type="submit" disabled={laden} className="btn-primary w-full py-3 text-base">
                {laden ? 'Anmelden...' : 'Anmelden'}
              </button>
            </form>

            <div className="mt-4 pt-4 border-t border-gray-100 text-center text-xs text-gray-400">
              Bei Problemen wenden Sie sich an Ihren Administrator.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
