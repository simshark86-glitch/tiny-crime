// ============================================================================
// NAVIGAZIONE IN PIÙ — tutto quello che sta intorno al percorso GPS:
//  - voce del navigatore (sintesi vocale del browser, in italiano, bassa,
//    solo prima delle svolte; si spegne dal pannello della mappa)
//  - segnale d'arrivo morbido
//  - tappe intermedie, percorso consigliato / più veloce / più breve
//  - mete preferite e ultime mete (salvate nel browser)
//  - luoghi famosi qui vicino (dai punti d'interesse della mappa): scheda,
//    percorso, tappa, punto di partenza, visita guidata in auto
//  - traccia del viaggio (minimappa e mappa), esportazione GPX
//  - stili della mappa (opzione "theme" di Mapbox Standard, satellite) e
//    traffico reale di Mapbox come strato facoltativo, solo sulla mappa (M)
//  - link da condividere con la meta nell'indirizzo
// Nessuna richiesta a Mapbox in più: i percorsi passano da RouteGuide (con la
// sua cache); satellite e traffico sono tessere caricate dalla mappa già
// aperta, solo quando chi gioca li accende.
// ============================================================================

(function () {
  const STORE_KEY = "tinycrime.nav";

  // Icone Maki dei punti d'interesse che contano come luoghi famosi (le
  // stesse delle cartoline) e come chiamarle in italiano.
  const LANDMARK_MAKI = {
    monument: "Monumento",
    castle: "Castello",
    attraction: "Attrazione",
    museum: "Museo",
    "religious-christian": "Chiesa o luogo di culto",
    theatre: "Teatro",
    "town-hall": "Municipio",
    viewpoint: "Punto panoramico",
  };

  // Stili della mappa: valori dell'opzione "theme" di Mapbox Standard
  // (documentati: default, faded, monochrome) più il satellite, che è un
  // tileset raster di Mapbox (mapbox://mapbox.satellite) messo sotto strade
  // ed edifici.
  const MAP_STYLES = [
    { id: "standard", label: "Standard", theme: "default" },
    { id: "tenue", label: "Tenue", theme: "faded" },
    { id: "monocromatica", label: "Monocromatica", theme: "monochrome" },
    { id: "satellite", label: "Satellite con strade", theme: "default", satellite: true },
  ];

  // --- Funzioni pure (provate in node) ---------------------------------------

  function escapeXml(s) {
    return String(s).replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]);
  }

  // File GPX 1.1 con una traccia. points: [{ lng, lat, t }] (t in ms dal 1970).
  function toGPX(points, name) {
    const nm = escapeXml(name || "Viaggio in Tiny Crime");
    const pts = (points || []).filter((p) => isFinite(p.lng) && isFinite(p.lat));
    const t0 = pts.length && isFinite(pts[0].t) ? `\n  <metadata><name>${nm}</name><time>${new Date(pts[0].t).toISOString()}</time></metadata>` : `\n  <metadata><name>${nm}</name></metadata>`;
    const seg = pts
      .map((p) => `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">` + (isFinite(p.t) ? `<time>${new Date(p.t).toISOString()}</time>` : "") + "</trkpt>")
      .join("\n");
    return (
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<gpx version="1.1" creator="Tiny Crime" xmlns="http://www.topografix.com/GPX/1/1">' +
      t0 +
      `\n  <trk>\n    <name>${nm}</name>\n    <trkseg>\n${seg}${seg ? "\n" : ""}    </trkseg>\n  </trk>\n</gpx>\n`
    );
  }

  const fix5 = (v) => Number(v).toFixed(5);

  // Link con la meta: ?meta=lng,lat&nome=…&tappe=lng,lat;lng,lat&mezzo=auto
  // Gli altri parametri dell'indirizzo restano com'erano.
  function shareUrl(href, s) {
    const u = new URL(href);
    for (const k of ["meta", "nome", "tappe", "mezzo"]) u.searchParams.delete(k);
    u.hash = "";
    u.searchParams.set("meta", `${fix5(s.lngLat[0])},${fix5(s.lngLat[1])}`);
    if (s.name) u.searchParams.set("nome", String(s.name).slice(0, 80));
    if (s.waypoints && s.waypoints.length) u.searchParams.set("tappe", s.waypoints.map((w) => `${fix5(w.lngLat[0])},${fix5(w.lngLat[1])}`).join(";"));
    if (s.profile && s.profile !== "auto") u.searchParams.set("mezzo", s.profile);
    return u.toString();
  }

  function parsePair(txt) {
    const m = String(txt || "").split(",").map(Number);
    if (m.length !== 2 || !m.every(isFinite)) return null;
    const [lng, lat] = m;
    if (Math.abs(lng) > 180 || Math.abs(lat) > 90) return null;
    return [lng, lat];
  }

  // Legge il link: { lngLat, name, waypoints, profile } oppure null.
  function parseShare(search) {
    const q = new URLSearchParams(search || "");
    const lngLat = parsePair(q.get("meta"));
    if (!lngLat) return null;
    const waypoints = (q.get("tappe") || "")
      .split(";")
      .map(parsePair)
      .filter(Boolean)
      .slice(0, 8)
      .map((ll) => ({ lngLat: ll, name: "" }));
    const profile = ["auto", "piedi", "bici"].includes(q.get("mezzo")) ? q.get("mezzo") : "auto";
    return { lngLat, name: (q.get("nome") || "").slice(0, 80), waypoints, profile };
  }

  // Distanza in metri tra due [lng, lat].
  function distM(a, b) {
    const R = 6371000;
    const r = Math.PI / 180;
    const dLat = (b[1] - a[1]) * r;
    const dLng = (b[0] - a[0]) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // Ultime mete: la più recente in cima, niente doppioni entro 40 m.
  function addHistory(list, item, max) {
    const out = (list || []).filter((h) => distM(h.lngLat, item.lngLat) > 40);
    out.unshift({ lngLat: [item.lngLat[0], item.lngLat[1]], name: item.name || "", t: item.t || Date.now() });
    return out.slice(0, max || 8);
  }

  // Aggiunge o toglie una meta preferita (stessa meta = entro 40 m).
  function toggleFavorite(list, item, max) {
    const l = list || [];
    const i = l.findIndex((f) => distM(f.lngLat, item.lngLat) <= 40);
    if (i >= 0) return { list: l.filter((_, k) => k !== i), added: false };
    if (l.length >= (max || 20)) return { list: l, added: false, full: true };
    return { list: l.concat([{ lngLat: [item.lngLat[0], item.lngLat[1]], name: item.name || "" }]), added: true };
  }

  function isFavorite(list, lngLat) {
    return (list || []).some((f) => distM(f.lngLat, lngLat) <= 40);
  }

  // Luoghi famosi dai punti d'interesse della mappa (metri locali), il più
  // vicino per nome, ordinati per distanza.
  function nearbyLandmarks(pois, x, y, max) {
    const byName = new Map();
    for (const p of pois || []) {
      if (!p || !p.name || !LANDMARK_MAKI[p.maki]) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      const old = byName.get(p.name);
      if (!old || d < old.d) byName.set(p.name, { name: p.name, maki: p.maki, kind: LANDMARK_MAKI[p.maki], x: p.x, y: p.y, d });
    }
    return [...byName.values()].sort((a, b) => a.d - b.d).slice(0, max || 8);
  }

  // Visita guidata: fino a n luoghi, ognuno il più vicino al precedente.
  function tourOrder(list, x, y, n) {
    const left = (list || []).slice();
    const out = [];
    let cx = x;
    let cy = y;
    while (left.length && out.length < (n || 5)) {
      let bi = 0;
      for (let i = 1; i < left.length; i++) if (Math.hypot(left[i].x - cx, left[i].y - cy) < Math.hypot(left[bi].x - cx, left[bi].y - cy)) bi = i;
      const p = left.splice(bi, 1)[0];
      out.push(p);
      cx = p.x;
      cy = p.y;
    }
    return out;
  }

  // Distanza a cui la voce annuncia la svolta: circa 9 secondi prima, tra 70
  // e 300 m.
  function announceDistance(speedKmh) {
    return Math.max(70, Math.min(300, ((speedKmh || 0) / 3.6) * 9));
  }

  function spokenDistance(m) {
    if (m >= 1000) return `${(Math.round(m / 100) / 10).toString().replace(".", ",")} chilometri`;
    const r = m < 100 ? Math.max(10, Math.round(m / 10) * 10) : Math.round(m / 50) * 50;
    return `${r} metri`;
  }

  // Frase della voce: "Tra 150 metri, svolta a destra in Via Roma".
  function voiceText(instruction, distanceM) {
    const ins = String(instruction || "").trim();
    if (!ins) return "";
    return `Tra ${spokenDistance(distanceM)}, ${ins.charAt(0).toLowerCase()}${ins.slice(1)}`;
  }

  // Traccia del viaggio: un punto ogni `step` metri (in metri locali e in
  // lng/lat), al massimo `max` punti (poi si dimezza tenendo un punto su due).
  function createTrack(step, max) {
    const STEP = step || 8;
    const MAX = max || 20000;
    const t = {
      points: [], // { x, y, lng, lat, t }
      length: 0,
      add(x, y, lng, lat, time) {
        const last = this.points[this.points.length - 1];
        if (last) {
          const d = Math.hypot(x - last.x, y - last.y);
          if (d < STEP) return false;
          // salti (teletrasporto, riavvio dalla partenza): la traccia riparte
          if (d > 400) this.points.push({ x, y, lng, lat, t: time, gap: true });
          else {
            this.length += d;
            this.points.push({ x, y, lng, lat, t: time });
          }
        } else {
          this.points.push({ x, y, lng, lat, t: time });
        }
        if (this.points.length > MAX) this.points = this.points.filter((p, i) => i % 2 === 0 || p.gap);
        return true;
      },
      // tratti continui (spezzati ai salti) a partire dall'indice `from`
      segments(from) {
        const out = [];
        let cur = [];
        for (let i = from || 0; i < this.points.length; i++) {
          const p = this.points[i];
          if (p.gap && cur.length) {
            out.push(cur);
            cur = [];
          }
          cur.push(p);
        }
        if (cur.length) out.push(cur);
        return out;
      },
    };
    return t;
  }

  // --- Parte nel browser ----------------------------------------------------

  function loadPrefs() {
    const base = { voice: true, preference: "consigliato", style: "standard", traffic: false, showTrack: true, favorites: [], history: [] };
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (raw && typeof raw === "object") return Object.assign(base, raw);
    } catch (e) {}
    return base;
  }

  function savePrefs(p) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(p));
    } catch (e) {}
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function button(text, fn, cls) {
    const b = el("button", cls || "nav-btn", text);
    b.type = "button";
    b.addEventListener("click", (ev) => {
      b.blur();
      fn(ev);
    });
    return b;
  }

  // opts: { map, origin, guide, audio: () => carAudio, hooks }
  // hooks: goTo(lngLat, name), teleport(lngLat, name), setStart(lngLat, name),
  //   routeChanged(), openMap(), pois(), here() -> { x, y }, status(text),
  //   toast(text)
  function create(opts) {
    const { map, origin, guide } = opts;
    const hooks = opts.hooks || {};
    const audio = opts.audio || (() => null);
    const prefs = loadPrefs();
    const track = createTrack(8, 20000);
    let tripFrom = 0; // indice della traccia all'inizio del viaggio
    let destName = "";
    let mapMode = false;
    let addingWaypoint = false;
    let tour = null; // { total, names }
    let spokenFor = null; // manovra già annunciata
    let root = null;
    let themeNow = "default";
    let openCard = null; // nome del luogo con la scheda aperta
    guide.preference = prefs.preference;

    const say = (t) => hooks.status && hooks.status(t);
    const toast = (t) => hooks.toast && hooks.toast(t);
    const destNow = () => (guide.destination ? { lngLat: guide.destination, name: destName || "Meta scelta sulla mappa" } : null);

    // --- Voce ---------------------------------------------------------------
    let itVoice = null;
    function pickVoice() {
      try {
        const vs = window.speechSynthesis ? speechSynthesis.getVoices() : [];
        itVoice = vs.find((v) => /^it(-|_|$)/i.test(v.lang)) || null;
      } catch (e) {
        itVoice = null;
      }
    }
    if (window.speechSynthesis) {
      pickVoice();
      try {
        speechSynthesis.addEventListener("voiceschanged", pickVoice);
      } catch (e) {}
    }
    function stopVoice() {
      try {
        if (window.speechSynthesis) speechSynthesis.cancel();
      } catch (e) {}
    }
    function speak(text) {
      if (!text || !prefs.voice || !window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") return;
      const a = audio();
      if (a && a.enabled === false) return; // audio spento dal gioco: niente voce
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = "it-IT";
        if (itVoice) u.voice = itVoice;
        u.volume = 0.35; // bassa, sotto i suoni del gioco
        u.rate = 1;
        speechSynthesis.cancel();
        speechSynthesis.speak(u);
      } catch (e) {}
    }

    // --- Segnale d'arrivo: tre note basse e morbide ---------------------------
    function playArrive() {
      const a = audio();
      if (!a) return;
      if (typeof a.playArrive === "function") return a.playArrive();
      if (!a.started || !a.enabled || a.paused || !a.ctx || !a.bus || !a.bus.effects) return;
      const ctx = a.ctx;
      const t = ctx.currentTime;
      [[392, 0], [494, 0.16], [587, 0.32]].forEach(([fr, st]) => {
        const o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.value = fr;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t + st);
        g.gain.linearRampToValueAtTime(0.05, t + st + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0005, t + st + 0.9);
        o.connect(g).connect(a.bus.effects);
        o.start(t + st);
        o.stop(t + st + 0.95);
      });
    }

    // --- Strati della mappa: stile, satellite, traffico, traccia --------------
    function setTheme(theme) {
      if (theme === themeNow) return;
      try {
        map.setConfigProperty("basemap", "theme", theme);
        themeNow = theme;
      } catch (e) {}
    }

    function firstRouteLayer() {
      return ["gps-route-alt", "gps-route-casing", "gps-route-line"].find((id) => map.getLayer(id));
    }

    function ensureSatellite() {
      if (map.getLayer("nav-satellite")) return;
      if (!map.getSource("nav-satellite")) map.addSource("nav-satellite", { type: "raster", url: "mapbox://mapbox.satellite", tileSize: 256 });
      map.addLayer({ id: "nav-satellite", type: "raster", source: "nav-satellite", slot: "bottom", layout: { visibility: "none" } });
    }

    // Traffico reale: tileset vettoriale Mapbox Traffic v1, campo "congestion".
    // Scostato di lato perché le due direzioni non si coprano (consiglio della
    // documentazione del tileset).
    function ensureTraffic() {
      if (map.getLayer("nav-traffic")) return;
      if (!map.getSource("nav-traffic")) map.addSource("nav-traffic", { type: "vector", url: "mapbox://mapbox.mapbox-traffic-v1" });
      map.addLayer(
        {
          id: "nav-traffic",
          type: "line",
          source: "nav-traffic",
          "source-layer": "traffic",
          slot: "middle",
          layout: { visibility: "none", "line-join": "round" },
          paint: {
            "line-color": ["match", ["get", "congestion"], "low", "#2fa84f", "moderate", "#f0a400", "heavy", "#e0452b", "severe", "#8b1414", "#2fa84f"],
            "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1, 14, 2.5, 18, 5],
            "line-offset": ["interpolate", ["linear"], ["zoom"], 10, 1, 14, 2, 18, 4],
            "line-opacity": 0.85,
            "line-emissive-strength": 1,
          },
        },
        firstRouteLayer()
      );
    }

    function ensureTrackLayer() {
      if (map.getLayer("nav-track")) return;
      if (!map.getSource("nav-track")) map.addSource("nav-track", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer(
        {
          id: "nav-track",
          type: "line",
          source: "nav-track",
          slot: "middle",
          layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#f08c00", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2, 16, 3.5, 20, 5], "line-opacity": 0.85, "line-dasharray": [1.5, 1.5], "line-emissive-strength": 1 },
        },
        firstRouteLayer()
      );
    }

    function trackGeoJSON(from) {
      return {
        type: "FeatureCollection",
        features: track
          .segments(from)
          .filter((s) => s.length > 1)
          .map((s) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: s.map((p) => [p.lng, p.lat]) } })),
      };
    }

    function setVis(id, on) {
      try {
        if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      } catch (e) {}
    }

    // Lo stile scelto vale solo sulla mappa (M): guidando resta lo Standard.
    function applyMapLayers(trackFrom) {
      const st = MAP_STYLES.find((s) => s.id === prefs.style) || MAP_STYLES[0];
      setTheme(mapMode ? st.theme : "default");
      try {
        if (mapMode && st.satellite) ensureSatellite();
        setVis("nav-satellite", mapMode && !!st.satellite);
        if (mapMode && prefs.traffic) ensureTraffic();
        setVis("nav-traffic", mapMode && prefs.traffic);
        if (mapMode && prefs.showTrack) {
          ensureTrackLayer();
          map.getSource("nav-track").setData(trackGeoJSON(trackFrom || 0));
        }
        setVis("nav-track", mapMode && prefs.showTrack);
      } catch (e) {}
    }

    // --- Pannello nella mappa ------------------------------------------------
    function mountPanel(container) {
      root = container;
      render();
    }

    function section(title, open) {
      const d = el("details", "nav-sec");
      if (open) d.open = true;
      d.append(el("summary", "", title));
      root.append(d);
      return d;
    }

    function landmarkKey(p) {
      const ll = origin.toLngLat(p.x, p.y);
      return `${p.name}|${ll[0].toFixed(3)},${ll[1].toFixed(3)}`;
    }

    function fmtDist(m) {
      return window.RouteFormat ? window.RouteFormat.formatDistance(m) : `${Math.round(m)} m`;
    }

    function render() {
      if (!root) return;
      // si ricordano le sezioni aperte
      const openSecs = new Set([...root.querySelectorAll("details.nav-sec[open] > summary")].map((s) => s.textContent));
      const first = !root.childElementCount;
      const wasOpen = (t, dflt) => (first ? dflt : openSecs.has(t));
      root.innerHTML = "";
      const d = destNow();

      // Percorso: tipo, tappe, preferiti, condivisione
      const sp = section("Percorso", wasOpen("Percorso", true));
      const pref = el("div", "nav-seg");
      pref.setAttribute("role", "group");
      pref.setAttribute("aria-label", "Tipo di percorso");
      for (const [id, label] of [["consigliato", "Consigliato"], ["veloce", "Più veloce"], ["breve", "Più breve"]]) {
        const b = button(label, () => {
          prefs.preference = id;
          savePrefs(prefs);
          guide.setPreference(id);
          if (guide.route && hooks.routeChanged) hooks.routeChanged();
          if (guide.routes.length === 1 && id !== "consigliato") say("Per questa meta Mapbox ha dato un solo percorso.");
          render();
        });
        b.setAttribute("aria-pressed", prefs.preference === id ? "true" : "false");
        pref.append(b);
      }
      sp.append(pref);

      if (d) {
        const row = el("div", "nav-row");
        row.append(el("span", "nav-dest", d.name));
        const fav = isFavorite(prefs.favorites, d.lngLat);
        row.append(
          button(fav ? "★ Preferita" : "☆ Salva", () => {
            const r = toggleFavorite(prefs.favorites, d);
            prefs.favorites = r.list;
            savePrefs(prefs);
            if (r.full) say("Troppe mete preferite: togline una.");
            render();
          }, "nav-btn nav-small")
        );
        sp.append(row);
        // tappe
        guide.waypoints.forEach((w, i) => {
          const r = el("div", "nav-row");
          r.append(el("span", "nav-wp", `Tappa ${i + 1}: ${w.name || "punto sulla mappa"}`));
          r.append(
            button("Togli", () => {
              guide.removeWaypoint(i);
              replan();
            }, "nav-btn nav-small")
          );
          sp.append(r);
        });
        const acts = el("div", "nav-row");
        acts.append(
          button(addingWaypoint ? "Clicca sulla mappa…" : "Aggiungi una tappa", () => {
            addingWaypoint = !addingWaypoint;
            say(addingWaypoint ? "Clicca sulla mappa il punto della tappa." : "Tappa annullata.");
            render();
          })
        );
        acts.append(button("Condividi la meta", shareDestination));
        sp.append(acts);
      } else {
        sp.append(el("div", "nav-note", "Scegli una meta per aggiungere tappe, salvarla o condividerla."));
      }
      const shareBox = el("input", "nav-share");
      shareBox.readOnly = true;
      shareBox.hidden = true;
      shareBox.id = "nav-share-link";
      shareBox.setAttribute("aria-label", "Link della meta");
      // nel campo i tasti servono a copiare, non a guidare
      shareBox.addEventListener("keydown", (e) => e.stopPropagation());
      shareBox.addEventListener("keyup", (e) => e.stopPropagation());
      sp.append(shareBox);

      // Mete preferite e ultime mete
      const placeRow = (p, sec, removable) => {
        const r = el("div", "nav-row");
        r.append(el("span", "nav-place", p.name || `${p.lngLat[1].toFixed(4)}, ${p.lngLat[0].toFixed(4)}`));
        r.append(button("Vai", () => goTo(p.lngLat, p.name), "nav-btn nav-small"));
        if (removable)
          r.append(
            button("Togli", () => {
              prefs.favorites = toggleFavorite(prefs.favorites, p).list;
              savePrefs(prefs);
              render();
            }, "nav-btn nav-small")
          );
        sec.append(r);
      };
      const sf = section("Mete preferite", wasOpen("Mete preferite", false));
      if (!prefs.favorites.length) sf.append(el("div", "nav-note", "Nessuna: scegli una meta e premi ☆ Salva."));
      prefs.favorites.forEach((p) => placeRow(p, sf, true));
      const sh = section("Ultime mete", wasOpen("Ultime mete", false));
      if (!prefs.history.length) sh.append(el("div", "nav-note", "Ancora nessuna meta."));
      prefs.history.forEach((p) => placeRow(p, sh, false));

      // Luoghi famosi qui vicino
      const sl = section("Luoghi famosi qui vicino", wasOpen("Luoghi famosi qui vicino", false));
      const here = hooks.here ? hooks.here() : { x: 0, y: 0 };
      const list = nearbyLandmarks(hooks.pois ? hooks.pois() : [], here.x, here.y, 8);
      if (!list.length) {
        sl.append(el("div", "nav-note", "Nessun monumento, museo o chiesa nei dati della mappa qui intorno. Cerca un luogo col campo in alto."));
      } else {
        sl.append(button("Visita guidata in auto (fino a 5 luoghi)", () => startTour(list, here)));
        for (const p of list) {
          const item = el("div", "nav-lm");
          const head = el("div", "nav-row");
          head.append(el("span", "nav-place", `${p.name} · ${fmtDist(p.d)}`));
          head.append(
            button(openCard === p.name ? "Chiudi" : "Scheda", () => {
              openCard = openCard === p.name ? null : p.name;
              render();
            }, "nav-btn nav-small")
          );
          item.append(head);
          if (openCard === p.name) item.append(card(p));
          sl.append(item);
        }
      }

      // Mappa: stile, traffico, traccia
      const sm = section("Aspetto della mappa", wasOpen("Aspetto della mappa", false));
      const lab = el("label", "nav-field", "Stile ");
      const sel = el("select");
      for (const s of MAP_STYLES) {
        const o = el("option", "", s.label);
        o.value = s.id;
        if (s.id === prefs.style) o.selected = true;
        sel.append(o);
      }
      sel.addEventListener("change", () => {
        prefs.style = sel.value;
        savePrefs(prefs);
        applyMapLayers(0);
      });
      sel.addEventListener("keydown", (e) => e.stopPropagation());
      lab.append(sel);
      sm.append(lab);
      sm.append(check("Traffico reale (Mapbox)", "traffic", () => applyMapLayers(0)));
      sm.append(check("Traccia del viaggio", "showTrack", () => applyMapLayers(0)));
      sm.append(el("div", "nav-note", "Lo stile vale sulla mappa (M); guidando resta lo Standard."));

      // Navigatore e viaggio
      const sn = section("Navigatore e viaggio", wasOpen("Navigatore e viaggio", false));
      sn.append(check("Voce del navigatore", "voice", () => (prefs.voice ? speak("Voce del navigatore accesa") : stopVoice())));
      if (!window.speechSynthesis) sn.append(el("div", "nav-note", "Questo browser non ha la sintesi vocale."));
      sn.append(el("div", "nav-note", `Strada registrata: ${fmtDist(track.length)}`));
      const vr = el("div", "nav-row");
      vr.append(button("Esporta il viaggio (GPX)", () => exportGPX(0)));
      vr.append(
        button("Cancella la traccia", () => {
          track.points = [];
          track.length = 0;
          tripFrom = 0;
          applyMapLayers(0);
          render();
        })
      );
      sn.append(vr);
    }

    function check(label, key, after) {
      const l = el("label", "nav-check");
      const c = el("input");
      c.type = "checkbox";
      c.checked = !!prefs[key];
      c.addEventListener("change", () => {
        prefs[key] = c.checked;
        savePrefs(prefs);
        c.blur();
        if (after) after();
      });
      l.append(c, document.createTextNode(" " + label));
      return l;
    }

    // Scheda di un luogo famoso: solo dati veri della mappa (nome, tipo,
    // distanza) e la cartolina del gioco.
    function card(p) {
      const c = el("div", "nav-card");
      c.append(el("div", "nav-card-title", p.name));
      c.append(el("div", "nav-card-kind", `${p.kind} · a ${fmtDist(p.d)} in linea d'aria`));
      const C = window.Career;
      if (C && C.hasPostcard) c.append(el("div", "nav-note", C.hasPostcard(landmarkKey(p)) ? "Cartolina già presa" : "Cartolina da prendere: fermati qui vicino"));
      const ll = origin.toLngLat(p.x, p.y);
      const r = el("div", "nav-row");
      r.append(button("Percorso fin qui", () => goTo(ll, p.name), "nav-btn nav-small"));
      if (guide.destination)
        r.append(
          button("Come tappa", () => {
            if (guide.addWaypoint(ll, p.name)) replan();
          }, "nav-btn nav-small")
        );
      r.append(button("Parti da qui", () => hooks.setStart && hooks.setStart(ll, p.name), "nav-btn nav-small"));
      r.append(
        button("Mostra", () => {
          try {
            map.easeTo({ center: ll, zoom: 17, duration: 700 });
          } catch (e) {}
        }, "nav-btn nav-small")
      );
      c.append(r);
      return c;
    }

    function goTo(lngLat, name) {
      if (hooks.goTo) hooks.goTo(lngLat, name || "");
    }

    function replan() {
      render();
      if (guide.destination) goTo(guide.destination, destName);
    }

    function startTour(list, here) {
      const stops = tourOrder(list, here.x, here.y, 5);
      if (stops.length < 2) {
        say("Troppo pochi luoghi famosi qui intorno per una visita: avvicinati al centro.");
        return;
      }
      const ll = stops.map((p) => ({ lngLat: origin.toLngLat(p.x, p.y), name: p.name, kind: p.kind }));
      guide.waypoints = ll.slice(0, -1).map((w) => ({ lngLat: w.lngLat, name: w.name }));
      tour = { total: ll.length, stops: ll, seen: 0 };
      const last = ll[ll.length - 1];
      say(`Visita guidata: ${ll.map((s) => s.name).join(", ")}.`);
      goTo(last.lngLat, last.name);
    }

    function shareDestination() {
      const d = destNow();
      if (!d) return;
      const url = shareUrl(location.href, { lngLat: d.lngLat, name: destName, waypoints: guide.waypoints, profile: guide.profile });
      const box = root && root.querySelector("#nav-share-link");
      if (box) {
        box.value = url;
        box.hidden = false;
        box.select();
      }
      const done = () => say("Link copiato: chi lo apre parte con questa meta.");
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => say("Copia il link qui sotto."));
        else say("Copia il link qui sotto.");
      } catch (e) {
        say("Copia il link qui sotto.");
      }
    }

    function exportGPX(from) {
      const pts = track.points.slice(from || 0);
      if (pts.length < 2) {
        say("Viaggio troppo corto da esportare.");
        toast("Viaggio troppo corto da esportare");
        return;
      }
      const day = new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "");
      const gpx = toGPX(pts, destName ? `Tiny Crime: verso ${destName}` : "Viaggio in Tiny Crime");
      const blob = new Blob([gpx], { type: "application/gpx+xml" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `tiny-crime-${day}.gpx`;
      document.body.append(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 1000);
    }

    // --- Interfaccia per game.js ----------------------------------------------
    const api = {
      prefs,
      track,
      mountPanel,
      render,

      // Un clic sulla mappa: se si sta scegliendo una tappa lo usa e
      // restituisce true (il gioco allora non cambia la meta).
      handleMapClick(lngLat) {
        if (!addingWaypoint || !guide.destination) return false;
        addingWaypoint = false;
        if (guide.addWaypoint(lngLat, "")) replan();
        else say("Al massimo 8 tappe.");
        return true;
      },

      // Meta scelta (clic, ricerca, preferita, link): nelle ultime mete.
      onDestination(lngLat, name) {
        const sameDest = guide.destination && destName && distM(guide.destination, lngLat) < 40;
        if (!sameDest) destName = name || "";
        else if (name) destName = name;
        if (!sameDest && tour && distM(tour.stops[tour.stops.length - 1].lngLat, lngLat) > 40) tour = null;
        prefs.history = addHistory(prefs.history, { lngLat, name: destName || "Punto sulla mappa" }, 8);
        savePrefs(prefs);
        spokenFor = null;
        render();
      },

      // Percorso cancellato dal gioco.
      onClear() {
        destName = "";
        tour = null;
        addingWaypoint = false;
        spokenFor = null;
        stopVoice();
        render();
      },

      setMapMode(on) {
        mapMode = !!on;
        stopVoice();
        if (!mapMode) addingWaypoint = false;
        applyMapLayers(0);
        if (mapMode) render();
      },

      startTrip() {
        tripFrom = track.points.length;
      },

      // Ogni fotogramma di guida. s: { x, y, speedKmh, progress, time }
      update(dt, s) {
        const ll = origin.toLngLat(s.x, s.y);
        track.add(s.x, s.y, ll[0], ll[1], Date.now());
        for (const w of guide.takeReached()) {
          if (tour) {
            tour.seen += 1;
            const st = tour.stops.find((t) => distM(t.lngLat, w.lngLat) < 5);
            toast(`Visita guidata ${tour.seen}/${tour.total}: ${w.name}${st ? ` · ${st.kind}` : ""}`);
          } else {
            toast(`Tappa raggiunta${w.name ? `: ${w.name}` : ""}`);
          }
        }
        const p = s.progress;
        if (!p || p.arrived || !p.joined || p.offRoute || !p.next) return;
        if (p.next.type === "arrive" || p.next.type === "depart") return;
        if (spokenFor === p.next) return;
        if (p.nextDistance <= announceDistance(s.speedKmh) && p.nextDistance > 12) {
          spokenFor = p.next;
          speak(voiceText(p.next.instruction, p.nextDistance));
        }
      },

      // La voce sostituisce il "ding" se accesa.
      voiceOn() {
        return !!(prefs.voice && window.speechSynthesis);
      },

      stopVoice,

      // Arrivo alla meta: suono, fine della visita, pulsanti nel riepilogo.
      onArrive() {
        stopVoice();
        playArrive();
        if (tour) {
          if (tour.seen >= tour.total - 1) {
            toast(`Visita guidata finita: ${tour.total} luoghi`);
            if (window.Career && window.Career.addXp) window.Career.addXp(80, "visita guidata");
          }
          tour = null;
        }
        const box = document.getElementById("trip-summary");
        const btns = box && box.querySelector(".map-buttons");
        if (btns && !btns.querySelector(".nav-trip-btn")) {
          btns.append(button("Viaggio sulla mappa", () => api.showTripMap(), "nav-trip-btn"));
          btns.append(button("Esporta GPX", () => exportGPX(tripFrom), "nav-trip-btn"));
        }
      },

      // Mappa intera col viaggio appena fatto (traccia e percorso).
      showTripMap() {
        const box = document.getElementById("trip-summary");
        if (box) box.hidden = true;
        if (!mapMode && hooks.openMap) hooks.openMap();
        const pts = track.points.slice(tripFrom);
        prefs.showTrack = true;
        applyMapLayers(tripFrom);
        if (pts.length < 2) return;
        try {
          const b = new mapboxgl.LngLatBounds();
          for (const p of pts) b.extend([p.lng, p.lat]);
          if (guide.route) for (const c of guide.route.coords) b.extend(c);
          setTimeout(() => map.fitBounds(b, { padding: 70, duration: 800, maxZoom: 17 }), 750);
        } catch (e) {}
        say(`Il viaggio: ${fmtDist(track.length)} registrati in tutto; in arancione la strada fatta.`);
      },

      // Link condiviso: imposta mezzo e tappe e restituisce la meta (una
      // volta sola; poi l'indirizzo torna pulito).
      takeShareLink() {
        const s = parseShare(location.search);
        if (!s) return null;
        try {
          const u = new URL(location.href);
          for (const k of ["meta", "nome", "tappe", "mezzo"]) u.searchParams.delete(k);
          history.replaceState(null, "", u.toString());
        } catch (e) {}
        guide.profile = s.profile;
        document.querySelectorAll(".map-profiles button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.profile === s.profile ? "true" : "false"));
        guide.waypoints = s.waypoints;
        return { lngLat: s.lngLat, name: s.name || "Meta condivisa" };
      },

      // Per la minimappa: ultimi punti della traccia (metri locali).
      minimapTrack() {
        if (!prefs.showTrack) return null;
        const out = [];
        const n = track.points.length;
        for (let i = Math.max(0, n - 300); i < n; i++) {
          if (track.points[i].gap) out.length = 0;
          out.push([track.points[i].x, track.points[i].y]);
        }
        return out;
      },

      // Per la minimappa: le tappe come quadratini azzurri (restano sul bordo).
      minimapDots() {
        return guide.waypoints.map((w) => {
          const [x, y] = origin.toLocal(w.lngLat[0], w.lngLat[1]);
          return { x, y, color: "#6fa8ff", r: 3.5, square: true, edge: true };
        });
      },
    };
    return api;
  }

  window.Nav = {
    create,
    LANDMARK_MAKI,
    MAP_STYLES,
    toGPX,
    shareUrl,
    parseShare,
    distM,
    addHistory,
    toggleFavorite,
    isFavorite,
    nearbyLandmarks,
    tourOrder,
    announceDistance,
    voiceText,
    createTrack,
  };
})();
