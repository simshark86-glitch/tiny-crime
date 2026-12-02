// ============================================================================
// CARRIERA — soldi del gioco, livello del pilota con gli sblocchi del
// garage, danni al motore, benzina, cartoline dei monumenti, strade già
// percorse, record delle zone di velocità e il punto in cui si era rimasti.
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

  const TANK_L = { utilitaria: 40, sportiva: 60, furgone: 70, fuoristrada: 75, moto: 15 };
  const FUEL_PRICE = 1.9; // € del gioco al litro

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || "null");
      return Object.assign({}, DEFAULTS, raw || {});
    } catch (e) {
      return Object.assign({}, DEFAULTS);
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
