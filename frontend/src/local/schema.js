// Datenbank-Schema und Migrationen – unverändert aus backend/database.js übernommen.
// Echte Mitarbeiter-/Fahrzeugdaten werden hier bewusst NICHT angelegt:
// die Seite ist öffentlich erreichbar, die Daten kommen per Sicherungsdatei.

export function initSchema(db) {
  db.exec(`
    -- Mitarbeiter
    CREATE TABLE IF NOT EXISTS mitarbeiter (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      personalnummer TEXT UNIQUE NOT NULL,
      telefon TEXT,
      email TEXT,
      stamm_rayon_id INTEGER,
      mitnahme_modus TEXT NOT NULL DEFAULT 'normal' CHECK(mitnahme_modus IN ('normal', 'teilweise', 'keine')),
      aktiv INTEGER DEFAULT 1,
      erstellt_am TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (stamm_rayon_id) REFERENCES rayone(id)
    );

    -- Rayone (Zustellbezirke)
    CREATE TABLE IF NOT EXISTS rayone (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nummer INTEGER UNIQUE NOT NULL,
      bezeichnung TEXT NOT NULL,
      gebiet TEXT,
      priorität TEXT NOT NULL DEFAULT 'normal',
      aktiv INTEGER DEFAULT 1
    );

    -- Kompetenzen: Welche Mitarbeiter können welche Rayone
    CREATE TABLE IF NOT EXISTS kompetenzen (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mitarbeiter_id INTEGER NOT NULL,
      rayon_id INTEGER NOT NULL,
      level INTEGER NOT NULL CHECK(level IN (1, 2, 3)),
      UNIQUE(mitarbeiter_id, rayon_id),
      FOREIGN KEY (mitarbeiter_id) REFERENCES mitarbeiter(id) ON DELETE CASCADE,
      FOREIGN KEY (rayon_id) REFERENCES rayone(id) ON DELETE CASCADE
    );

    -- Monatliche Rayon-Zuteilungen
    CREATE TABLE IF NOT EXISTS monatszuteilungen (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monat TEXT NOT NULL,
      mitarbeiter_id INTEGER NOT NULL,
      rayon_id INTEGER NOT NULL,
      ist_teilzuteilung INTEGER DEFAULT 0,
      UNIQUE(monat, mitarbeiter_id),
      FOREIGN KEY (mitarbeiter_id) REFERENCES mitarbeiter(id) ON DELETE CASCADE,
      FOREIGN KEY (rayon_id) REFERENCES rayone(id) ON DELETE CASCADE
    );

    -- Abwesenheiten / Verfügbarkeit
    CREATE TABLE IF NOT EXISTS abwesenheiten (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mitarbeiter_id INTEGER NOT NULL,
      datum TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('anwesend', 'krank', 'urlaub', 'frei', 'kur', 'sonstige')),
      bemerkung TEXT,
      UNIQUE(mitarbeiter_id, datum),
      FOREIGN KEY (mitarbeiter_id) REFERENCES mitarbeiter(id) ON DELETE CASCADE
    );

    -- Tagespläne: Welcher Mitarbeiter besetzt welchen Rayon an welchem Tag
    CREATE TABLE IF NOT EXISTS tagespläne (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      datum TEXT NOT NULL,
      rayon_id INTEGER NOT NULL,
      mitarbeiter_id INTEGER,
      ist_vertretung INTEGER DEFAULT 0,
      ist_teilbesetzung INTEGER DEFAULT 0,
      vertritt_mitarbeiter_id INTEGER,
      bestätigt INTEGER DEFAULT 0,
      UNIQUE(datum, rayon_id),
      FOREIGN KEY (rayon_id) REFERENCES rayone(id),
      FOREIGN KEY (mitarbeiter_id) REFERENCES mitarbeiter(id),
      FOREIGN KEY (vertritt_mitarbeiter_id) REFERENCES mitarbeiter(id)
    );

    -- Mehrere Teilmitnahmen pro Rayon und Tag
    CREATE TABLE IF NOT EXISTS tagesplan_teilmitnahmen (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      datum TEXT NOT NULL,
      rayon_id INTEGER NOT NULL,
      mitarbeiter_id INTEGER NOT NULL,
      UNIQUE(datum, rayon_id, mitarbeiter_id),
      FOREIGN KEY (rayon_id) REFERENCES rayone(id) ON DELETE CASCADE,
      FOREIGN KEY (mitarbeiter_id) REFERENCES mitarbeiter(id) ON DELETE CASCADE
    );

    -- Mitnahmeeinsätze für Fairness-Tracking
    CREATE TABLE IF NOT EXISTS vertretungseinsätze (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mitarbeiter_id INTEGER NOT NULL,
      datum TEXT NOT NULL,
      rayon_id INTEGER NOT NULL,
      FOREIGN KEY (mitarbeiter_id) REFERENCES mitarbeiter(id),
      FOREIGN KEY (rayon_id) REFERENCES rayone(id)
    );

    -- Einsatzfahrzeuge
    CREATE TABLE IF NOT EXISTS fahrzeuge (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kennzeichen TEXT UNIQUE NOT NULL,
      marke TEXT NOT NULL,
      modell TEXT,
      antrieb TEXT NOT NULL CHECK(antrieb IN ('Elektro', 'Diesel')),
      typ TEXT NOT NULL DEFAULT 'Zustellfahrzeug',
      status TEXT NOT NULL DEFAULT 'verfügbar' CHECK(status IN ('verfügbar', 'im_einsatz', 'werkstatt', 'ausser_betrieb')),
      mitarbeiter_id INTEGER,
      bemerkung TEXT,
      erstzulassung TEXT,
      letzte_vorführung TEXT,
      aktiv INTEGER DEFAULT 1,
      erstellt_am TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (mitarbeiter_id) REFERENCES mitarbeiter(id)
    );

    -- Admin-Benutzer für Login
    CREATE TABLE IF NOT EXISTS benutzer (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      benutzername TEXT UNIQUE NOT NULL,
      passwort_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      rolle TEXT NOT NULL DEFAULT 'admin',
      erstellt_am TEXT DEFAULT (datetime('now'))
    );

    -- Audit-Log: Wer hat wann was geändert
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      zeitstempel TEXT DEFAULT (datetime('now')),
      benutzer_id INTEGER,
      benutzername TEXT NOT NULL,
      methode TEXT NOT NULL,
      pfad TEXT NOT NULL,
      details TEXT
    );
  `);

  // Migrations: Spalten hinzufügen falls nicht vorhanden (für bestehende DBs)
  try { db.exec("ALTER TABLE mitarbeiter ADD COLUMN mitnahme_modus TEXT NOT NULL DEFAULT 'normal'"); } catch {}
  try { db.exec("ALTER TABLE rayone ADD COLUMN priorität INTEGER NOT NULL DEFAULT 5"); } catch {}
  try { db.exec("ALTER TABLE tagespläne ADD COLUMN ist_teilbesetzung INTEGER DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE fahrzeuge ADD COLUMN mitarbeiter_id INTEGER REFERENCES mitarbeiter(id)"); } catch {}
  // Rayon-Priorität: alte Zahlenwerte in Modi umwandeln
  try { db.exec("UPDATE rayone SET priorität = 'normal' WHERE typeof(priorität) = 'integer' OR (priorität NOT IN ('wenig', 'normal', 'hoch'))"); } catch {}
  // Rayon-Bezeichnungen: feste "Rayon X"-Bezeichnung durch beschreibenden Gebietsnamen ersetzen
  try { db.exec("UPDATE rayone SET bezeichnung = gebiet WHERE bezeichnung = ('Rayon ' || CAST(nummer AS TEXT)) AND gebiet IS NOT NULL AND gebiet != ''"); } catch {}

  // Migration: fahrzeuge Tabelle neu aufbauen ohne marke CHECK-Constraint (erweiterte Marken)
  try {
    const tbl = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='fahrzeuge'").get();
    if (tbl && tbl.sql && tbl.sql.includes("CHECK(marke IN")) {
      db.exec(`PRAGMA foreign_keys = OFF`);
      db.exec(`CREATE TABLE fahrzeuge_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kennzeichen TEXT UNIQUE NOT NULL,
        marke TEXT NOT NULL,
        modell TEXT,
        antrieb TEXT NOT NULL CHECK(antrieb IN ('Elektro', 'Diesel')),
        typ TEXT NOT NULL DEFAULT 'Zustellfahrzeug',
        status TEXT NOT NULL DEFAULT 'verfügbar' CHECK(status IN ('verfügbar', 'im_einsatz', 'werkstatt', 'ausser_betrieb')),
        mitarbeiter_id INTEGER,
        bemerkung TEXT,
        erstzulassung TEXT,
        letzte_vorführung TEXT,
        aktiv INTEGER DEFAULT 1,
        erstellt_am TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (mitarbeiter_id) REFERENCES mitarbeiter(id)
      )`);
      db.exec(`INSERT INTO fahrzeuge_new (id, kennzeichen, marke, modell, antrieb, typ, status, mitarbeiter_id, bemerkung, aktiv, erstellt_am)
               SELECT id, kennzeichen, marke, modell, antrieb, typ, status, mitarbeiter_id, bemerkung, aktiv, erstellt_am FROM fahrzeuge`);
      db.exec(`DROP TABLE fahrzeuge`);
      db.exec(`ALTER TABLE fahrzeuge_new RENAME TO fahrzeuge`);
      db.exec(`PRAGMA foreign_keys = ON`);
    }
  } catch (e) { console.error('Migration fahrzeuge rebuild:', e.message); }

  // Migration: neue Spalten für Fahrzeuge (falls Rebuild nicht erfolgt ist)
  try { db.exec("ALTER TABLE fahrzeuge ADD COLUMN erstzulassung TEXT"); } catch {}
  try { db.exec("ALTER TABLE fahrzeuge ADD COLUMN letzte_vorführung TEXT"); } catch {}
  try { db.exec("ALTER TABLE benutzer ADD COLUMN rolle TEXT NOT NULL DEFAULT 'admin'"); } catch {}

  // Migration: abwesenheiten CHECK constraint um 'kur' erweitern
  try {
    const tbl = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='abwesenheiten'").get();
    if (tbl && tbl.sql && !tbl.sql.includes("'kur'")) {
      db.exec(`PRAGMA foreign_keys = OFF`);
      db.exec(`CREATE TABLE abwesenheiten_mig (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        mitarbeiter_id INTEGER NOT NULL,
        datum TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('anwesend', 'krank', 'urlaub', 'frei', 'kur', 'sonstige')),
        bemerkung TEXT,
        UNIQUE(mitarbeiter_id, datum),
        FOREIGN KEY (mitarbeiter_id) REFERENCES mitarbeiter(id) ON DELETE CASCADE
      )`);
      db.exec('INSERT OR IGNORE INTO abwesenheiten_mig SELECT * FROM abwesenheiten');
      db.exec('DROP TABLE abwesenheiten');
      db.exec('ALTER TABLE abwesenheiten_mig RENAME TO abwesenheiten');
      db.exec(`PRAGMA foreign_keys = ON`);
    }
  } catch (e) { console.error('Migration abwesenheiten kur:', e.message); }

  // Migration: UNIQUE(monat, mitarbeiter_id) → UNIQUE(monat, mitarbeiter_id, rayon_id)
  // Ermöglicht 1 Ganzmitnahme + max. 2 Teilmitnahmen pro Mitarbeiter pro Monat
  try {
    const tbl = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='monatszuteilungen'").get();
    if (tbl && tbl.sql && !tbl.sql.includes('mitarbeiter_id, rayon_id')) {
      db.exec(`CREATE TABLE monatszuteilungen_mig (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        monat TEXT NOT NULL,
        mitarbeiter_id INTEGER NOT NULL,
        rayon_id INTEGER NOT NULL,
        ist_teilzuteilung INTEGER DEFAULT 0,
        UNIQUE(monat, mitarbeiter_id, rayon_id),
        FOREIGN KEY (mitarbeiter_id) REFERENCES mitarbeiter(id) ON DELETE CASCADE,
        FOREIGN KEY (rayon_id) REFERENCES rayone(id) ON DELETE CASCADE
      )`);
      db.exec('INSERT OR IGNORE INTO monatszuteilungen_mig SELECT * FROM monatszuteilungen');
      db.exec('DROP TABLE monatszuteilungen');
      db.exec('ALTER TABLE monatszuteilungen_mig RENAME TO monatszuteilungen');
    }
  } catch (e) { console.error('Migration monatszuteilungen fehlgeschlagen:', e.message); }

  // Platzhalter-Rayone entfernen falls noch nicht genutzt
  const placeholderGebiete = [
    'Stadtmitte Nord', 'Stadtmitte Süd', 'Westend', 'Ostend', 'Nordstadt', 'Südstadt',
    'Altstadt', 'Neustadt', 'Industriegebiet West', 'Industriegebiet Ost',
    'Wohngebiet A', 'Wohngebiet B', 'Wohngebiet C', 'Gewerbegebiet', 'Bahnhofsviertel',
    'Universitätsviertel', 'Krankenhaus-Umgebung', 'Einkaufszentrum', 'Stadtpark-Umgebung',
    'Vorort Nord', 'Vorort Süd', 'Vorort West', 'Vorort Ost',
    'Dorf A', 'Dorf B', 'Dorf C', 'Dorf D',
    'Außenbezirk 1', 'Außenbezirk 2', 'Außenbezirk 3', 'Außenbezirk 4', 'Außenbezirk 5',
    'Außenbezirk 6', 'Außenbezirk 7', 'Außenbezirk 8', 'Außenbezirk 9', 'Außenbezirk 10',
  ];
  try {
    const placeholders = db.prepare(
      `SELECT id FROM rayone WHERE gebiet IN (${placeholderGebiete.map(() => '?').join(',')})
       AND NOT EXISTS (SELECT 1 FROM kompetenzen WHERE rayon_id = rayone.id)
       AND NOT EXISTS (SELECT 1 FROM monatszuteilungen WHERE rayon_id = rayone.id)
       AND NOT EXISTS (SELECT 1 FROM tagespläne WHERE rayon_id = rayone.id)
       AND NOT EXISTS (SELECT 1 FROM mitarbeiter WHERE stamm_rayon_id = rayone.id)`
    ).all(...placeholderGebiete);
    for (const r of placeholders) {
      db.prepare('DELETE FROM rayone WHERE id = ?').run(r.id);
    }
  } catch (e) { console.error('Cleanup placeholder Rayone:', e.message); }
}
