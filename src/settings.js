// ============================================================================
// IMPOSTAZIONI E STATISTICHE — salvate nel browser (localStorage). Se il
// browser non le conserva (finestra privata, dati bloccati), valgono solo
// per la partita in corso.
// Qui ci sono anche: il registro degli errori (window.ErrorLog), il conteggio
// delle richieste verso Mapbox viste dal browser (window.MapboxTraffic), le
// unità di misura (window.Units) e i livelli della qualità grafica
// (window.GraphicsQuality). Il file si carica presto, così il registro
// raccoglie anche gli errori dei file che vengono dopo.
// ============================================================================

(function () {
  const KEY = "tinycrime.impostazioni";
  const STATS_KEY = "tinycrime.statistiche";

  // --- Registro degli errori ------------------------------------------------
  // Raccoglie gli errori del gioco (script, risorse che non si caricano,
  // promesse rifiutate) e quelli segnalati dagli altri moduli con add().
  const errorList = [];
  const errorListeners = [];
  const ErrorLog = {
    list: errorList,
    // source: da dove viene ("Mappa", "Percorso", "Script"…); message: testo
    add(source, message, detail) {
      const msg = String(message || "errore senza descrizione").slice(0, 400);
      const last = errorList[errorList.length - 1];
      if (last && last.source === source && last.message === msg) {
        last.count += 1;
        last.at = Date.now();
      } else {
        errorList.push({ at: Date.now(), source: String(source || "Gioco"), message: msg, detail: detail ? String(detail).slice(0, 600) : "", count: 1 });
        if (errorList.length > 100) errorList.shift();
      }
      for (const fn of errorListeners) {
        try {
          fn(errorList[errorList.length - 1]);
        } catch (e) {}
      }
    },
    onAdd(fn) {
      errorListeners.push(fn);
    },
    clear() {
      errorList.length = 0;
    },
    // testo da copiare: una riga per errore, con l'ora
    text() {
      return errorList
        .map((e) => {
          const d = new Date(e.at);
          const hh = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
          return `[${hh}] ${e.source}: ${e.message}${e.count > 1 ? ` (×${e.count})` : ""}${e.detail ? `\n    ${e.detail.replace(/\n/g, "\n    ")}` : ""}`;
        })
        .join("\n");
    },
  };
  window.ErrorLog = ErrorLog;
  if (typeof window.addEventListener === "function") {
    // capture: prende anche le risorse (script, immagini) che non si caricano
    window.addEventListener(
      "error",
      (e) => {
        const tg = e && e.target;
        if (tg && tg !== window && (tg.src || tg.href)) {
          ErrorLog.add("Risorsa", `non caricata: ${tg.src || tg.href}`);
          return;
        }
        const where = e && e.filename ? `${String(e.filename).split("/").pop()}:${e.lineno || 0}` : "";
        ErrorLog.add("Script", (e && e.message) || "errore", [where, e && e.error && e.error.stack ? e.error.stack.split("\n").slice(0, 4).join("\n") : ""].filter(Boolean).join("\n"));
      },
      true
    );
    window.addEventListener("unhandledrejection", (e) => {
      const r = e && e.reason;
      ErrorLog.add("Promessa", r && r.message ? r.message : String(r), r && r.stack ? r.stack.split("\n").slice(0, 4).join("\n") : "");
    });
  }

  // --- Richieste verso Mapbox viste dal browser -----------------------------
  // Conta le richieste ai server di Mapbox per tipo (tessere, stile, caratteri,
  // immagini, percorsi, ricerca, altro). Si basa sull'elenco delle risorse del
  // browser (Resource Timing): conta anche quelle servite dalla cache.
  const MapboxTraffic = { total: 0, byType: {}, since: Date.now() };
  function mapboxType(url) {
    let u;
    try {
      u = new URL(url);
    } catch (e) {
      return null;
    }
    if (!/(^|\.)mapbox\.com$/.test(u.hostname)) return null;
    const p = u.pathname;
    if (u.hostname.startsWith("events.")) return "eventi";
    if (/\/directions|\/directions-matrix|\/matching|\/optimized-trips/.test(p)) return "percorsi";
    if (/\/search\/|\/geocoding\//.test(p)) return "ricerca";
    if (/\/fonts\//.test(p)) return "caratteri";
    if (/sprite/.test(p)) return "immagini";
    if (/\/styles\//.test(p) && !/\/tiles\//.test(p)) return "stile";
    if (/\/v4\/|\/tiles\/|\.pbf|\.mvt|\.vector|\/rasterarrays\/|\/3dtiles\/|\.png|\.jpg|\.webp|\.glb/.test(p)) return "tessere";
    return "altro";
  }
  MapboxTraffic.classify = mapboxType;
  MapboxTraffic.count = function (url) {
    const t = mapboxType(url);
    if (!t) return;
    MapboxTraffic.total += 1;
    MapboxTraffic.byType[t] = (MapboxTraffic.byType[t] || 0) + 1;
  };
  window.MapboxTraffic = MapboxTraffic;
  try {
    if (typeof performance !== "undefined" && performance.setResourceTimingBufferSize) performance.setResourceTimingBufferSize(5000);
    if (typeof PerformanceObserver !== "undefined") {
      const po = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) MapboxTraffic.count(e.name);
      });
      po.observe({ type: "resource", buffered: true });
    }
  } catch (e) {}

  // --- Unità di misura della velocità -----------------------------------------
  const KMH_PER_MPH = 1.609344;
  const Units = {
    mph() {
      return !!(window.GameSettings && window.GameSettings.settings.hud.units === "mph");
    },
    // velocità da km/h all'unità scelta
    speed(kmh) {
      return Units.mph() ? kmh / KMH_PER_MPH : kmh;
    },
    // dall'unità scelta a km/h (per i comandi del regolatore)
    toKmh(v) {
      return Units.mph() ? v * KMH_PER_MPH : v;
    },
    label() {
      return Units.mph() ? "mph" : "km/h";
    },
    // testo pronto: "50 km/h" o "31 mph"
    fmt(kmh) {
      return `${Math.round(Units.speed(kmh))} ${Units.label()}`;
    },
  };
  window.Units = Units;

  // --- Qualità grafica ---------------------------------------------------------
  // Valori suggeriti per ogni livello; li applica il gioco.
  const QUALITY = {
    bassa: { pixelRatio: 1, shadows: false, antialias: false, trafficScale: 0.6, pedestrianScale: 0.6, propsRadius: 120, buildingsDetail: false, screenFx: false, fogNear: 0.8 },
    media: { pixelRatio: 1.5, shadows: false, antialias: true, trafficScale: 0.85, pedestrianScale: 0.85, propsRadius: 200, buildingsDetail: true, screenFx: true, fogNear: 1 },
    alta: { pixelRatio: 2, shadows: true, antialias: true, trafficScale: 1, pedestrianScale: 1, propsRadius: 300, buildingsDetail: true, screenFx: true, fogNear: 1 },
  };
  const GraphicsQuality = {
    LEVELS: QUALITY,
    get level() {
      const l = window.GameSettings && window.GameSettings.settings.graphics.quality;
      return QUALITY[l] ? l : "alta";
    },
    params(level) {
      const p = QUALITY[level || GraphicsQuality.level] || QUALITY.alta;
      const dpr = (typeof window.devicePixelRatio === "number" && window.devicePixelRatio) || 1;
      return Object.assign({}, p, { pixelRatio: Math.min(p.pixelRatio, dpr) });
    },
  };
  window.GraphicsQuality = GraphicsQuality;

  const DEFAULTS = {
    // radio: volume 0..1; radioStation: 0 = spenta, 1.. = stazione
    // engineType: "auto" (secondo il mezzo), "4cil", "6cil", "v8", "elettrico"
    audio: { enabled: true, master: 0.6, engine: 0.7, tires: 0.6, effects: 0.6, city: 0.3, radio: 0.35, radioStation: 0, engineType: "auto", turbo: true, uiSounds: true },
    // esc: controllo di stabilità (fisica); spento di serie, così la guida resta com'era
    assists: { manual: false, abs: true, traction: true, counterSteer: 0.3, esc: false },
    look: { modelId: "utilitaria", color: "#c8161b", plate: "TC 001 AB", finish: "lucida", rims: "3 razze", livery: { stripes: "nessuna", number: "", sticker: false } },
    // nomi letti dalla fisica (physics.js): drive "serie" | "fwd" | "rwd" | "awd";
    // brakeBias 0..1 (0 tutta davanti, 0,5 di serie, 1 tutta dietro);
    // gears 0..1 (0 corti, 0,5 di serie, 1 lunghi); cargo 0..1 del carico massimo
    setup: { springs: 0.5, arb: 0.5, height: 0.5, lsd: 0.5, drive: "serie", brakeBias: 0.5, gears: 0.5, cargo: 0 },
    hud: {
      speedo: "digitale", compass: true, minimap: true, newRoads: true, hints: true, minimapNorth: false, minimapSize: "normale", reduceMotion: false, screenFx: true, view: "terza",
      units: "kmh", // "kmh" | "mph"
      fps: false, // contatore dei fotogrammi al secondo
      highContrast: false, // contrasto alto
      bigText: false, // testo più grande
      driftMeter: true, // angolo della derapata a schermo
      impactMsg: true, // velocità dell'urto a schermo
      camLag: 0.5, // terza persona: 0 telecamera incollata, 1 molto morbida
      thirdPitch: 70, // terza persona: inclinazione (gradi)
      topPitch: 58, // visuale dall'alto: inclinazione (gradi)
      thirdZoom: 0, // terza persona: distanza (rotella), livelli di zoom in più
    },
    // policeLevel: "facile" | "normale" | "difficile"
    world: { timeMode: "reale", hour: 12, weather: "sereno", traffic: 0.5, pedestrians: 0.5, police: true, fuel: true, damage: "leggeri", policeLevel: "normale" },
    // keys: tasti scelti da chi gioca, [[azione, codice, codice?], …]
    // tilt: sterzo inclinando il telefono; tiltSens 0..1
    controls: { keys: [], tilt: false, tiltSens: 0.5 },
    // quality: "bassa" | "media" | "alta"
    graphics: { quality: "alta" },
    // lingua: "auto" (quella del browser), "it", "en"
    lang: "auto",
    resume: true,
    // punto predefinito, usato solo se il browser non dà la posizione
    start: { name: "Duomo di Milano", lng: 9.19, lat: 45.4642, heading: 0, user: false },
    geoAsked: false, // posizione già chiesta al browser (una volta sola)
  };

  const STATS_DEFAULTS = {
    distanceM: 0,
    driveTimeS: 0,
    topSpeedKmh: 0,
    crashes: 0,
    drifts: 0,
    bestDriftS: 0,
    nearMisses: 0,
    bestCombo: 0,
    deliveries: 0,
    taxiRides: 0,
    escapes: 0,
    arrests: 0,
    bestParkingS: 0,
    bestLapS: 0,
    missionsOk: 0,
    missionsKo: 0,
    races: 0,
    routes: 0,
    bestRouteTimes: {},
  };

  function merge(base, saved) {
    const out = {};
    for (const k of Object.keys(base)) {
      const b = base[k];
      const s = saved ? saved[k] : undefined;
      if (b && typeof b === "object" && !Array.isArray(b)) out[k] = merge(b, s);
      else out[k] = s === undefined ? b : s;
    }
    return out;
  }

  function load(key, defaults) {
    try {
      const raw = localStorage.getItem(key);
      return merge(defaults, raw ? JSON.parse(raw) : null);
    } catch (e) {
      return merge(defaults, null);
    }
  }

  function save(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      // senza memoria del browser vale solo per questa partita
    }
  }

  // La scelta audio già salvata prima di questa versione resta valida.
  const settings = load(KEY, DEFAULTS);
  try {
    if (localStorage.getItem("tinycrime.audio") === "off") settings.audio.enabled = false;
  } catch (e) {}
  // i tasti salvati devono essere una lista
  if (!Array.isArray(settings.controls.keys)) settings.controls.keys = [];

  const stats = load(STATS_KEY, STATS_DEFAULTS);

  window.GameSettings = {
    settings,
    stats,
    DEFAULTS,
    merge,
    save() {
      save(KEY, settings);
    },
    saveStats() {
      save(STATS_KEY, stats);
    },
    resetStats() {
      Object.assign(stats, merge(STATS_DEFAULTS, null));
      save(STATS_KEY, stats);
    },
  };
})();
