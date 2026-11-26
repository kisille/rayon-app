// Kleiner Express-Ersatz: dieselben Routen (app.get/post/put/delete), aber ohne Server.
// Wählt bei mehreren passenden Routen die genaueste (feste Pfadteile vor Platzhaltern).

function kompiliere(pfad) {
  const teile = pfad.split('/').filter(Boolean);
  const namen = [];
  let feste = 0;
  const muster = teile.map((teil) => {
    if (teil.startsWith(':')) {
      namen.push(teil.slice(1));
      return '([^/]+)';
    }
    feste++;
    return teil.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });
  return { regex: new RegExp('^/' + muster.join('/') + '/?$'), namen, feste };
}

function neueAntwort() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    fertig: false,
    weiterleitung: null,
    status(code) { this.statusCode = code; return this; },
    setHeader(name, wert) { this.headers[String(name).toLowerCase()] = wert; return this; },
    set(name, wert) { return this.setHeader(name, wert); },
    json(obj) {
      if (!this.headers['content-type']) this.headers['content-type'] = 'application/json';
      // Wie beim echten Server: Daten einmal als JSON serialisieren
      this.body = obj === undefined ? undefined : JSON.parse(JSON.stringify(obj));
      this.fertig = true;
      return this;
    },
    send(inhalt) { this.body = inhalt; this.fertig = true; return this; },
    sendStatus(code) { this.statusCode = code; this.body = ''; this.fertig = true; return this; },
    end() { this.fertig = true; return this; },
    redirect(code, url) {
      if (typeof code === 'string') { url = code; code = 302; }
      this.weiterleitung = { code, url };
      this.fertig = true;
      return this;
    },
  };
}

export function createApp() {
  const routen = [];

  const app = {
    use() {},
    listen() { return {}; },
  };

  for (const methode of ['get', 'post', 'put', 'delete', 'patch']) {
    app[methode] = (pfad, ...handler) => {
      if (typeof pfad !== 'string') return; // Regex-Routen (Datei-Auslieferung) werden nicht gebraucht
      routen.push({ methode: methode.toUpperCase(), pfad, handler, ...kompiliere(pfad) });
    };
  }

  function finde(methode, pfad) {
    let beste = null;
    for (const r of routen) {
      if (r.methode !== methode) continue;
      const treffer = r.regex.exec(pfad);
      if (!treffer) continue;
      if (!beste || r.feste > beste.route.feste) {
        const params = {};
        r.namen.forEach((n, i) => { params[n] = decodeURIComponent(treffer[i + 1]); });
        beste = { route: r, params };
      }
    }
    return beste;
  }

  // Führt eine Anfrage synchron aus und gibt { statusCode, headers, body } zurück
  app.handle = function handle(anfrage, tiefe = 0) {
    const res = neueAntwort();
    const treffer = finde(anfrage.method, anfrage.path);
    if (!treffer) {
      return res.status(404).json({ fehler: 'Nicht gefunden' });
    }
    const req = {
      method: anfrage.method,
      path: anfrage.path,
      url: anfrage.path,
      originalUrl: anfrage.path,
      query: anfrage.query || {},
      params: treffer.params,
      body: anfrage.body ?? {},
      headers: anfrage.headers || {},
      ip: '127.0.0.1',
      get(name) { return this.headers[String(name).toLowerCase()]; },
    };
    const handler = treffer.route.handler;
    let i = 0;
    let fehler = null;
    // Wie Express: Fehler eines Handlers werden abgefangen und als 500 gemeldet,
    // nicht vom vorherigen Middleware-try/catch (sonst würde daraus z. B. ein 401).
    const next = (err) => {
      if (err) { fehler = fehler || err; return; }
      const h = handler[i++];
      if (!h || res.fertig) return;
      try {
        h(req, res, next);
      } catch (e) {
        fehler = fehler || e;
      }
    };
    next();

    if (fehler) {
      if (!res.fertig) throw fehler;
      console.error('[Fehler nach Antwort]', fehler);
    }

    if (res.weiterleitung && tiefe < 3) {
      return handle({ ...anfrage, path: res.weiterleitung.url }, tiefe + 1);
    }
    return res;
  };

  return app;
}
