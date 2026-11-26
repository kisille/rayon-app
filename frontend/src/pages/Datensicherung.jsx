import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDownTrayIcon, ArrowUpTrayIcon, CircleStackIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../App.jsx';
import { useToast } from '../components/Toast.jsx';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import { sicherungEinspielen, sicherungHerunterladen, sicherungText, tageSeitSicherung } from '../utils/sicherung.js';

export default function Datensicherung() {
  const { auth, logout } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const dateiRef = useRef(null);
  const [laeuft, setLaeuft] = useState(false);
  const [stand, setStand] = useState(sicherungText());
  const istAdmin = auth?.benutzer?.rolle === 'admin';

  useEffect(() => {
    const aktualisieren = () => setStand(sicherungText());
    window.addEventListener('sicherung-geaendert', aktualisieren);
    return () => window.removeEventListener('sicherung-geaendert', aktualisieren);
  }, []);

  const herunterladen = async () => {
    setLaeuft(true);
    try {
      await sicherungHerunterladen();
      toast('Sicherung heruntergeladen.', 'success');
    } catch (e) {
      toast('Sicherung fehlgeschlagen: ' + (e?.message || e), 'error', 6000);
    } finally {
      setLaeuft(false);
    }
  };

  const dateiGewaehlt = async (e) => {
    const datei = e.target.files?.[0];
    e.target.value = '';
    if (!datei) return;
    const ok = await confirm(
      `Alle Daten in diesem Browser werden durch „${datei.name}“ ersetzt. Weiter?`,
      { bestaetigen: 'Ersetzen' }
    );
    if (!ok) return;
    setLaeuft(true);
    try {
      const { zugaengeUebernommen } = await sicherungEinspielen(datei);
      if (zugaengeUebernommen) {
        // Sicherung ohne Zugänge: eigener Zugang bleibt, Seite neu laden
        window.location.href = '/';
      } else {
        logout();
        navigate('/login?grund=sicherung');
      }
    } catch (err) {
      toast(err?.message || 'Die Sicherung konnte nicht eingespielt werden.', 'error', 7000);
      setLaeuft(false);
    }
  };

  const tage = tageSeitSicherung();
  const ueberfaellig = tage === null || tage > 7;

  return (
    <div className="max-w-2xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Datensicherung</h1>
        <p className="text-gray-500 mt-1">Die Daten sind nur in diesem Browser gespeichert.</p>
      </div>

      <div className="card mb-4">
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 bg-yellow-100 rounded-lg flex items-center justify-center shrink-0">
            <ArrowDownTrayIcon className="w-5 h-5 text-yellow-700" />
          </div>
          <div className="flex-1">
            <h2 className="font-semibold text-gray-900">Sicherung herunterladen</h2>
            <p className="text-sm text-gray-500 mt-1">Am besten einmal pro Woche.</p>
            <p className={`text-sm mt-2 ${ueberfaellig ? 'text-amber-700 font-medium' : 'text-gray-600'}`}>
              Letzte Sicherung: {stand}
            </p>
            <button onClick={herunterladen} disabled={laeuft} className="btn-primary mt-4 flex items-center gap-2">
              <ArrowDownTrayIcon className="w-4 h-4" />
              Sicherung herunterladen
            </button>
          </div>
        </div>
      </div>

      {istAdmin && (
        <div className="card">
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 bg-gray-100 rounded-lg flex items-center justify-center shrink-0">
              <ArrowUpTrayIcon className="w-5 h-5 text-gray-600" />
            </div>
            <div className="flex-1">
              <h2 className="font-semibold text-gray-900">Sicherung einspielen</h2>
              <p className="text-sm text-gray-500 mt-1">
                Ersetzt alle Daten in diesem Browser durch die Datei. So kommen die Daten auch auf ein anderes Gerät.
              </p>
              <input ref={dateiRef} type="file" className="hidden" onChange={dateiGewaehlt} />
              <button
                onClick={() => dateiRef.current?.click()}
                disabled={laeuft}
                className="btn-secondary mt-4 flex items-center gap-2"
              >
                <CircleStackIcon className="w-4 h-4" />
                Datei auswählen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
