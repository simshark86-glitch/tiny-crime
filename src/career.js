// ============================================================================
// CARRIERA — soldi del gioco, livello del pilota con gli sblocchi del
// garage, danni al motore, benzina, cartoline dei monumenti, strade già
// percorse, record delle zone di velocità e il punto in cui si era rimasti.
// 1.1.0: classifica locale, trofei di guida, patente a punti, monete in auto,
// sfide del giorno in auto, fantasmi migliori e gare disegnate, storia.
// Tutto salvato nel browser (localStorage), come le statistiche.
// I soldi sono solo del gioco: non c'entrano soldi veri.
// ============================================================================

(function () {
  const KEY = "tinycrime.carriera";
  const DEFAULTS = {
    money: 50,
    xp: 0,
    damage: 0, // 0..1 (1 = auto distrutta)
    fuel: 1, // 0..1 del serbatoio
    postcards: {}, // chiave → { name, at }
    zones: {}, // chiave della zona → miglior media km/h
    visited: [], // celle di 10 m già percorse
    resume: null, // { lng, lat, heading, mission }
    bonusDay: "", // ultimo giorno (AAAA-MM-GG) in cui si è preso il premio del giorno
    // 1.1.0: modalità di gioco
    board: {}, // classifica locale: categoria → [{ v, at, label }] (i 10 migliori)
    trophies: {}, // trofei di guida: id → data in ms
    license: { points: 20, cleanM: 0, lost: 0, zeroed: 0 }, // patente a punti
    coins: 0, // monete raccolte in auto
    dailyCar: null, // sfide del giorno in auto: { day, picks, base, done, streak, lastDay }
    ghosts: {}, // fantasma migliore per percorso: chiave → { t, g, p0 } (p0 = [lng, lat] del primo punto)
    tracks: [], // gare create con l'editor: { name, p: [[lng, lat]...], best }
    story: { chapter: 0, done: false }, // storia a capitoli
    flags: {}, // traguardi delle modalità (esame superato, prova 0-100...)
  };

  // Livelli: XP che servono per arrivarci e cosa si sblocca nel garage.
  const LEVELS = [
    { xp: 0, unlock: null },
    { xp: 400, unlock: { type: "rims", value: "5 razze", label: "cerchi a 5 razze" } },
    { xp: 1100, unlock: { type: "finish", value: "metallizzata", label: "vernice metallizzata" } },
    { xp: 2100, unlock: { type: "stripes", value: "centrali", label: "strisce centrali" } },
    { xp: 3400, unlock: { type: "rims", value: "multirazze", label: "cerchi multirazze" } },
    { xp: 5000, unlock: { type: "number", value: true, label: "numero di gara" } },
    { xp: 7000, unlock: { type: "finish", value: "opaca", label: "vernice opaca" } },
    { xp: 9400, unlock: { type: "sticker", value: true, label: "adesivo Tiny Crime" } },
    { xp: 12200, unlock: { type: "rims", value: "pieni", label: "cerchi pieni" } },
    { xp: 15500, unlock: { type: "stripes", value: "laterali", label: "strisce laterali" } },
  ];

  // --- 1.1.0: classifica locale, trofei, patente, sfide del giorno in auto ---
  // Categorie fisse della classifica (le gare dell'editor usano "tappe:<chiave>").
  const BOARD_CATS = {
    giro: { name: "Giro di circuito", unit: "s", low: true },
    circuito: { name: "Circuito (2 giri)", unit: "s", low: true },
    gara: { name: "Gara (vinta)", unit: "s", low: true },
    parcheggio: { name: "Parcheggio", unit: "s", low: true },
    zero100: { name: "0-100 km/h", unit: "s", low: true },
    m400: { name: "400 m da fermo", unit: "s", low: true },
    esame: { name: "Esame di guida", unit: "s", low: true },
    demolizione: { name: "Demolizione", unit: "punti", low: false },
  };
  const BOARD_MAX = 10;
  const LICENSE_MAX = 20; // punti della patente
  const LICENSE_RECOVER_M = 2000; // metri di guida pulita per riavere un punto

  const TROPHIES = [
    { id: "derapata", name: "Prima derapata", test: (s) => s.drifts >= 1 },
    { id: "derapata5", name: "Derapata di 5 secondi", test: (s) => s.bestDriftS >= 5 },
    { id: "km10", name: "10 km percorsi", test: (s) => s.distanceM >= 10000 },
    { id: "km100", name: "100 km percorsi", test: (s) => s.distanceM >= 100000 },
    { id: "km1000", name: "1000 km percorsi", test: (s) => s.distanceM >= 1000000 },
    { id: "v150", name: "150 km/h", test: (s) => s.topSpeedKmh >= 150 },
    { id: "v200", name: "200 km/h", test: (s) => s.topSpeedKmh >= 200 },
    { id: "consegna", name: "Prima consegna", test: (s) => s.deliveries >= 1 },
    { id: "taxi10", name: "Dieci corse in taxi", test: (s) => s.taxiRides >= 10 },
    { id: "missioni10", name: "Dieci missioni riuscite", test: (s) => s.missionsOk >= 10 },
    { id: "missioni50", name: "Cinquanta missioni riuscite", test: (s) => s.missionsOk >= 50 },
    { id: "pelo25", name: "25 sorpassi al pelo", test: (s) => (s.nearMisses || 0) >= 25 },
    { id: "combo1000", name: "Combo da 1000 punti", test: (s) => (s.bestCombo || 0) >= 1000 },
    { id: "parcheggio10", name: "Parcheggio in 10 secondi", test: (s) => s.bestParkingS > 0 && s.bestParkingS <= 10 },
    { id: "monete50", name: "50 monete raccolte", test: (s, d) => d.coins >= 50 },
    { id: "monete250", name: "250 monete raccolte", test: (s, d) => d.coins >= 250 },
    { id: "zero100", name: "0-100 in meno di 8 secondi", test: (s, d) => bestOf(d, "zero100") > 0 && bestOf(d, "zero100") < 8 },
    { id: "esame", name: "Patente di guida", test: (s, d) => !!d.flags.esame },
    { id: "demolizione", name: "Demolitore: 1000 punti", test: (s, d) => bestOf(d, "demolizione") >= 1000 },
    { id: "storia", name: "Storia finita", test: (s, d) => !!(d.story && d.story.done) },
    { id: "editor", name: "Prima gara disegnata", test: (s, d) => (d.tracks || []).length >= 1 },
    { id: "fantasma", name: "Fantasma battuto", test: (s, d) => !!d.flags.ghostBeaten },
    { id: "duello", name: "Sfida a turni giocata", test: (s, d) => !!d.flags.duel },
    { id: "puliti", name: "50 km senza urti né infrazioni", test: (s, d) => (d.flags.cleanTot || 0) >= 50000 },
    { id: "sfide3", name: "Tutte le sfide del giorno in auto", test: (s, d) => !!d.flags.dailyAll },
  ];

  // Sfide del giorno in auto (quelle a piedi sono in piedi.js). Il valore viene
  // dalle statistiche (s) o dai contatori della carriera (d).
  const DAILY_CAR = [
    { key: "distanceM", n: 5000, text: "Percorri 5 km in auto", km: true },
    { key: "drifts", n: 3, text: "Fai 3 derapate" },
    { key: "nearMisses", n: 5, text: "Passa di fianco a 5 auto, veloce e senza toccarle" },
    { key: "deliveries", n: 1, text: "Completa una consegna" },
    { key: "taxiRides", n: 1, text: "Porta un cliente in taxi" },
    { key: "missionsOk", n: 2, text: "Completa 2 missioni" },
    { key: "routes", n: 1, text: "Arriva a una meta col navigatore" },
    { key: "coins", n: 10, text: "Raccogli 10 monete in auto" },
    { key: "cleanTot", n: 3000, text: "Guida 3 km senza urti né infrazioni", km: true },
    { key: "accelRuns", n: 1, text: "Fai una prova di accelerazione" },
  ];

  function dayKey(d) {
    const x = d || new Date();
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  }
  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function seeded(seed) {
    let a = seed || 1;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function dailyValue(s, d, key) {
    if (key === "coins") return d.coins || 0;
    if (s && typeof s[key] === "number") return s[key];
    return (d.flags && d.flags[key]) || 0;
  }
  function bestOf(d, cat) {
    const l = d.board && d.board[cat];
    return l && l.length ? l[0].v : 0;
  }

  const TANK_L = { utilitaria: 40, sportiva: 60, furgone: 70, fuoristrada: 75, moto: 15 };
  const FUEL_PRICE = 1.9; // € del gioco al litro

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || "null");
      // copia profonda: i valori predefiniti (oggetti) non vanno mai modificati
      return Object.assign(JSON.parse(JSON.stringify(DEFAULTS)), raw || {});
    } catch (e) {
      return JSON.parse(JSON.stringify(DEFAULTS));
    }
  }

  const data = load();
  let visitedSet = new Set(data.visited);
  let dirty = false;
  const listeners = [];

  function save() {
    data.visited = [...visitedSet].slice(-60000);
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch (e) {}
    dirty = false;
  }

  function levelOf(xp) {
    let l = 1;
    for (let i = 0; i < LEVELS.length; i++) if (xp >= LEVELS[i].xp) l = i + 1;
    return l;
  }

  function emit(ev) {
    for (const fn of listeners) fn(ev);
  }

  const Career = {
    data,
    LEVELS,
    TANK_L,
    FUEL_PRICE,
    on(fn) {
      listeners.push(fn);
    },
    save,
    get money() {
      return data.money;
    },
    get level() {
      return levelOf(data.xp);
    },
    // 0..1 verso il livello successivo
    get levelProgress() {
      const l = levelOf(data.xp);
      if (l >= LEVELS.length) return 1;
      const a = LEVELS[l - 1].xp;
      const b = LEVELS[l].xp;
      return (data.xp - a) / (b - a);
    },
    addMoney(amount, reason) {
      data.money = Math.round((data.money + amount) * 100) / 100;
      dirty = true;
      emit({ type: "money", amount, reason });
    },
    // Toglie soldi se bastano; altrimenti false.
    spend(amount) {
      if (data.money < amount) return false;
      data.money = Math.round((data.money - amount) * 100) / 100;
      dirty = true;
      emit({ type: "money", amount: -amount });
      return true;
    },
    // Multa: si paga anche andando sotto zero.
    fine(amount, reason) {
      data.money = Math.round((data.money - amount) * 100) / 100;
      dirty = true;
      emit({ type: "money", amount: -amount, reason });
    },
    // Premio del giorno: la prima partita di ogni giorno vale 50 € del gioco.
    // Restituisce i soldi dati (0 se oggi è già stato preso).
    dailyBonus() {
      const d = new Date();
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (data.bonusDay === day) return 0;
      data.bonusDay = day;
      this.addMoney(50, "premio del giorno");
      save();
      return 50;
    },
    addXp(n, reason) {
      const before = levelOf(data.xp);
      data.xp += Math.round(n);
      dirty = true;
      const after = levelOf(data.xp);
      emit({ type: "xp", amount: n, reason });
      if (after > before) {
        const u = LEVELS[after - 1].unlock;
        emit({ type: "level", level: after, unlock: u });
      }
    },
    // Ricompensa di una missione: col buio o col brutto tempo vale di più.
    reward(base, xp, conditions) {
      const k = conditions && (conditions.night || conditions.badWeather) ? 1.5 : 1;
      this.addMoney(Math.round(base * k), "missione");
      this.addXp(xp * k, "missione");
      return { money: Math.round(base * k), bonus: k > 1 };
    },
    // Cosa è sbloccato per il garage.
    unlocked(type, value) {
      const l = levelOf(data.xp);
      if (type === "rims" && value === "3 razze") return true;
      if (type === "finish" && value === "lucida") return true;
      if (type === "stripes" && value === "nessuna") return true;
      for (let i = 0; i < l; i++) {
        const u = LEVELS[i].unlock;
        if (u && u.type === type && u.value === value) return true;
      }
      return false;
    },
    unlockLevel(type, value) {
      for (let i = 0; i < LEVELS.length; i++) {
        const u = LEVELS[i].unlock;
        if (u && u.type === type && u.value === value) return i + 1;
      }
      return 1;
    },
    get damage() {
      return data.damage;
    },
    set damage(v) {
      data.damage = Math.max(0, Math.min(1, v));
      dirty = true;
    },
    get fuel() {
      return data.fuel;
    },
    set fuel(v) {
      data.fuel = Math.max(0, Math.min(1, v));
      dirty = true;
    },
    tankLiters(modelId) {
      return TANK_L[modelId] || 40;
    },
    addPostcard(key, name) {
      if (data.postcards[key]) return false;
      data.postcards[key] = { name, at: Date.now() };
      dirty = true;
      return true;
    },
    hasPostcard(key) {
      return !!data.postcards[key];
    },
    // Media di una zona di velocità; restituisce il record di prima.
    recordZone(key, kmh) {
      const before = data.zones[key] || 0;
      if (kmh > before) data.zones[key] = Math.round(kmh);
      dirty = true;
      return before;
    },
    // Celle di 10 m: strade percorse
    visit(x, y, origin) {
      const ll = origin.toLngLat(x, y);
      // chiave in coordinate geografiche: resta valida anche ripartendo altrove
      const k = `${Math.round(ll[0] * 9000)},${Math.round(ll[1] * 9000)}`;
      if (!visitedSet.has(k)) {
        visitedSet.add(k);
        dirty = true;
      }
    },
    visited(x, y, origin) {
      const ll = origin.toLngLat(x, y);
      const kx = Math.round(ll[0] * 9000);
      const ky = Math.round(ll[1] * 9000);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (visitedSet.has(`${kx + dx},${ky + dy}`)) return true;
      return false;
    },
    setResume(r) {
      data.resume = r;
      dirty = true;
    },
    // --- Classifica locale ---
    BOARD_CATS,
    // Aggiunge un risultato; restituisce la posizione (1..10) o 0 se fuori.
    boardAdd(cat, value, label) {
      if (!isFinite(value) || value <= 0) return 0;
      const def = BOARD_CATS[cat] || { low: true };
      const list = (data.board[cat] = data.board[cat] || []);
      const row = { v: Math.round(value * 100) / 100, at: Date.now() };
      if (label) row.label = String(label).slice(0, 40);
      list.push(row);
      list.sort((a, b) => (def.low ? a.v - b.v : b.v - a.v) || a.at - b.at);
      list.length = Math.min(list.length, BOARD_MAX);
      dirty = true;
      return list.indexOf(row) + 1;
    },
    boardList(cat) {
      return (data.board[cat] || []).slice();
    },
    boardBest(cat) {
      return bestOf(data, cat);
    },
    // --- Trofei di guida ---
    TROPHIES,
    // Controlla i trofei con le statistiche: restituisce quelli appena presi.
    checkTrophies(stats) {
      const out = [];
      for (const t of TROPHIES) {
        if (data.trophies[t.id]) continue;
        let ok = false;
        try {
          ok = !!t.test(stats || {}, data);
        } catch (e) {}
        if (!ok) continue;
        data.trophies[t.id] = Date.now();
        dirty = true;
        out.push(t);
        emit({ type: "trophy", trophy: t });
      }
      if (out.length) this.addXp(out.length * 100, "trofeo");
      return out;
    },
    setFlag(k, v) {
      data.flags[k] = v === undefined ? true : v;
      dirty = true;
    },
    addFlag(k, n) {
      data.flags[k] = (data.flags[k] || 0) + n;
      dirty = true;
    },
    // --- Patente a punti (mai frustrante: si recupera guidando bene) ---
    LICENSE_MAX,
    get licensePoints() {
      return data.license.points;
    },
    // Infrazione vista: 2 punti per stella. A zero: corso di recupero, si
    // riparte da 10 punti (il gioco manda una pattuglia a controllare).
    licenseLose(stars) {
      const L = data.license;
      const lost = Math.max(1, Math.round(stars) * 2);
      L.points = Math.max(0, L.points - lost);
      L.cleanM = 0;
      L.lost += lost;
      dirty = true;
      let zero = false;
      if (L.points === 0) {
        zero = true;
        L.zeroed += 1;
        L.points = 10;
      }
      return { points: L.points, lost, zero };
    },
    // Metri guidati: clean = senza urti, sotto il limite e non ricercati.
    // Restituisce i punti recuperati.
    licenseDrive(m, clean) {
      const L = data.license;
      if (!clean) {
        L.cleanM = 0;
        return 0;
      }
      data.flags.cleanTot = (data.flags.cleanTot || 0) + m;
      dirty = true;
      if (L.points >= LICENSE_MAX) {
        L.cleanM = 0;
        return 0;
      }
      L.cleanM += m;
      let got = 0;
      while (L.cleanM >= LICENSE_RECOVER_M && L.points < LICENSE_MAX) {
        L.cleanM -= LICENSE_RECOVER_M;
        L.points += 1;
        got += 1;
      }
      return got;
    },
    // --- Monete raccolte in auto ---
    addCoin(n) {
      data.coins = (data.coins || 0) + (n || 1);
      dirty = true;
      return data.coins;
    },
    // --- Sfide del giorno in auto ---
    DAILY_CAR,
    today: dayKey,
    dailyCar(stats, now) {
      const day = dayKey(now);
      let dl = data.dailyCar;
      if (!dl || dl.day !== day) {
        const rnd = seeded(hashStr(`auto:${day}`));
        const picks = [];
        while (picks.length < 3) {
          const i = Math.floor(rnd() * DAILY_CAR.length);
          if (!picks.includes(i)) picks.push(i);
        }
        const base = {};
        for (const c of DAILY_CAR) base[c.key] = dailyValue(stats, data, c.key);
        const prev = dl || {};
        dl = data.dailyCar = { day, picks, base, done: [false, false, false], streak: prev.streak || 0, lastDay: prev.lastDay || "" };
        dirty = true;
      }
      return dl;
    },
    // Progresso della sfida i (0..2): { c, have, done }
    dailyCarProgress(stats, i, now) {
      const dl = this.dailyCar(stats, now);
      const c = DAILY_CAR[dl.picks[i]];
      const have = Math.max(0, Math.min(c.n, dailyValue(stats, data, c.key) - (dl.base[c.key] || 0)));
      return { c, have, done: dl.done[i] };
    },
    // Segna come fatte le sfide completate: restituisce quelle nuove.
    dailyCarCheck(stats, now) {
      const dl = this.dailyCar(stats, now);
      const out = [];
      for (let i = 0; i < 3; i++) {
        if (dl.done[i]) continue;
        const p = this.dailyCarProgress(stats, i, now);
        if (p.have < p.c.n) continue;
        dl.done[i] = true;
        dirty = true;
        out.push(p.c);
        if (dl.lastDay !== dl.day) {
          const y = new Date(now || Date.now());
          y.setDate(y.getDate() - 1);
          dl.streak = dl.lastDay === dayKey(y) ? (dl.streak || 0) + 1 : 1;
          dl.lastDay = dl.day;
        }
      }
      if (out.length && dl.done.every(Boolean)) data.flags.dailyAll = true;
      return out;
    },
    // --- Fantasmi e gare disegnate ---
    // Chiave di un percorso: le tappe arrotondate a ~10 m.
    trackKey(p) {
      return "k" + hashStr(p.map((q) => `${Math.round(q[0] * 1e4)},${Math.round(q[1] * 1e4)}`).join(";")).toString(36);
    },
    ghostFor(key) {
      return data.ghosts[key] || null;
    },
    // Salva il fantasma se è il tempo migliore; true se salvato.
    saveGhost(key, t, g, p0) {
      const old = data.ghosts[key];
      if (old && old.t <= t) return false;
      data.ghosts[key] = { t: Math.round(t * 100) / 100, g, p0 };
      // al massimo 30 fantasmi (si tengono gli ultimi)
      const keys = Object.keys(data.ghosts);
      if (keys.length > 30) delete data.ghosts[keys[0]];
      dirty = true;
      return true;
    },
    addTrack(name, p) {
      data.tracks.push({ name: String(name).slice(0, 40), p });
      if (data.tracks.length > 20) data.tracks.shift();
      dirty = true;
      return data.tracks.length - 1;
    },
    removeTrack(i) {
      data.tracks.splice(i, 1);
      dirty = true;
    },
    // Salvataggio ogni tanto (lo chiama il gioco).
    tick() {
      if (dirty) save();
    },
    reset() {
      Object.assign(data, JSON.parse(JSON.stringify(DEFAULTS)));
      visitedSet = new Set();
      save();
    },
  };

  window.addEventListener("pagehide", () => save());
  window.Career = Career;
})();
