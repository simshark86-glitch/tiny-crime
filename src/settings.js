// ============================================================================
// IMPOSTAZIONI E STATISTICHE — salvate nel browser (localStorage). Se il
// browser non le conserva (finestra privata, dati bloccati), valgono solo
// per la partita in corso.
// ============================================================================

(function () {
  const KEY = "tinycrime.impostazioni";
  const STATS_KEY = "tinycrime.statistiche";

  const DEFAULTS = {
    audio: { enabled: true, master: 0.6, engine: 0.7, tires: 0.6, effects: 0.6, city: 0.3 },
    assists: { manual: false, abs: true, traction: true, counterSteer: 0.3 },
    look: { modelId: "utilitaria", color: "#c8161b", plate: "TC 001 AB", finish: "lucida", rims: "3 razze", livery: { stripes: "nessuna", number: "", sticker: false } },
    setup: { springs: 0.5, arb: 0.5, height: 0.5, lsd: 0.5 },
    hud: { speedo: "digitale", compass: true, minimap: true, newRoads: true, hints: true, minimapNorth: false, minimapSize: "normale", reduceMotion: false, screenFx: true, view: "terza" },
    world: { timeMode: "reale", hour: 12, weather: "sereno", traffic: 0.5, pedestrians: 0.5, police: true, fuel: true, damage: "leggeri" },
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

  const stats = load(STATS_KEY, STATS_DEFAULTS);

  window.GameSettings = {
    settings,
    stats,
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
