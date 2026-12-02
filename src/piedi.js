// ============================================================================
// COSE DA FARE A PIEDI — 100 attività per chi scende dall'auto (tasto V).
//
// CONTRATTO PER L'INTEGRAZIONE
//   const footAct = window.FootActivities.create(ctx)
//   ctx = {
//     foot,            // l'oggetto di window.OnFoot.create (onfoot.js 1.1)
//     car,             // l'auto del giocatore ({ x, y, theta })
//     world,           // window.World.create(...) (data.roads, data.pois, data.grass,
//                      //   data.obstacles, hour(), night, weather, sunElevation, season)
//     props,           // window.Props.create(...) (items, benches(), places())
//     traffic,         // window.Traffic.create(...) (vehicles, peds, wanted, setWanted)
//     career,          // window.Career (addMoney, spend, fine, addXp, fuel, tankLiters, hasPostcard)
//     origin,          // toLngLat(x, y), toLocal(lng, lat)
//     toast(text),     // messaggio grande
//     flash(text),     // messaggio breve
//     getCar3d(),      // per la scena three (x est, y su, z nord; posizione = mondo − pose)
//     buildingsNear(bbox),
//     missionActive(), // true se c'è una missione in corso (allora F resta alle missioni)
//     fade(fn),        // dissolvenza al nero (fx.fade), facoltativa
//     fuelOn(),        // consumo di benzina acceso nelle impostazioni, facoltativa
//     carModel(),      // modello dell'auto (per il serbatoio), facoltativa
//     bringCar(x, y, headingRad), // sposta l'auto del giocatore lì, facoltativa
//   }
//   Restituisce { update(dt), onKey(code, down) → true se il tasto è usato,
//                 minimapDots() → [{ x, y, color, r, edge? }], reset(), hidden, THINGS }
//
// Tasti (solo a piedi): F interagisce (se non c'è una missione), U interagisce
// sempre, O apre e chiude il taccuino, 1–9 scelgono nel pannello, 0 o
// Backspace chiudono il pannello. V esce dal modo speciale (panchina, bus,
// bici, portone) invece di risalire in auto.
//
// I soldi sono sempre quelli del gioco (window.Career). Gli oggetti fissi
// (monete, adesivi, forziere...) stanno sui marciapiedi, fuori da ogni
// carreggiata (stesse mezze larghezze di props.js, margine 0,6 m), e si
// creano solo a più di 40 m da chi gioca (o subito dopo una dissolvenza).
// ============================================================================

(function () {
  const STORE_KEY = "tinycrime.piedi.v1";
  const CURB = 0.6;
  const SHOW_MIN = 40; // gli oggetti nascono solo oltre questa distanza
  const DROP_AT = 190;

  // --- Le 100 cose, raggruppate per sistema -------------------------------
  const THINGS = [
    // Corpo e movimento
    ["cammina", "Corpo", "Camminare (W/S avanti e indietro, A/D gira)"],
    ["corri", "Corpo", "Correre con Maiuscole finché c'è fiato"],
    ["salta", "Corpo", "Saltare con Spazio"],
    ["paletti", "Corpo", "Scavalcare con un salto paletti, coni, idranti o cestini"],
    ["ringhiere", "Corpo", "Scavalcare ringhiere, fioriere o panchine (salto con rincorsa)"],
    ["fiato", "Corpo", "Restare senza fiato e riprenderlo tutto"],
    // Gesti
    ["saluta", "Gesti", "Salutare"],
    ["esulta", "Gesti", "Esultare"],
    ["telefona", "Gesti", "Fare una telefonata"],
    ["orologio", "Gesti", "Guardare l'orologio"],
    ["stretching", "Gesti", "Fare stretching (il fiato torna il doppio più in fretta)"],
    // Panchine
    ["siediti", "Panchine", "Sedersi su una panchina"],
    ["riposa", "Panchine", "Riprendere tutto il fiato seduti"],
    ["leggi", "Panchine", "Leggere il giornale seduti"],
    ["mangia", "Panchine", "Mangiare qualcosa seduti su una panchina"],
    ["osserva", "Panchine", "Guardare passare 10 passanti da seduti"],
    ["tramonto", "Panchine", "Vedere il tramonto o l'alba da una panchina"],
    // Piccioni
    ["briciole", "Piccioni", "Lanciare briciole ai piccioni"],
    ["stormo", "Piccioni", "Radunare almeno 8 piccioni"],
    ["volano", "Piccioni", "Far volare via i piccioni correndo"],
    ["piccionipanchina", "Piccioni", "Dare da mangiare ai piccioni dalla panchina"],
    // Negozi e bar
    ["caffe", "Negozi", "Bere un caffè al bar (un minuto di corsa senza fatica)"],
    ["cornetto", "Negozi", "Comprare un cornetto"],
    ["acqua", "Negozi", "Comprare una bottiglietta d'acqua"],
    ["panino", "Negozi", "Prendere un panino o una pizza da asporto"],
    ["gelato", "Negozi", "Prendere un gelato"],
    ["focaccia", "Negozi", "Comprare la focaccia in panetteria"],
    ["fiori", "Negozi", "Comprare un mazzo di fiori"],
    ["giornale", "Negozi", "Comprare il giornale"],
    ["cartina", "Negozi", "Comprare la cartina della zona (mostra i negozi)"],
    ["biglietto", "Negozi", "Comprare un biglietto per bus e tram"],
    ["mangime", "Negozi", "Comprare il mangime per i piccioni"],
    ["giacca", "Negozi", "Comprare una giacca nuova e cambiarsi"],
    // Spesa
    ["lista", "Spesa", "Prendere una lista della spesa"],
    ["spesafatta", "Spesa", "Finire la spesa entro il tempo"],
    ["bagagliaio", "Spesa", "Caricare la spesa nel bagagliaio"],
    // Benzina a piedi
    ["tanica", "Benzina", "Comprare una tanica di benzina al distributore"],
    ["portatanica", "Benzina", "Portare la tanica a piedi per almeno 50 m"],
    ["versa", "Benzina", "Versare la tanica nel serbatoio"],
    ["secco", "Benzina", "Con l'auto a secco, trovare un distributore a piedi"],
    // Oggetti da trovare
    ["moneta", "Oggetti", "Trovare una moneta per terra"],
    ["adesivo", "Oggetti", "Trovare un adesivo"],
    ["album10", "Oggetti", "Avere 10 adesivi diversi nell'album"],
    ["chiavi", "Oggetti", "Riportare delle chiavi perse a un negozio"],
    ["portafoglio", "Oggetti", "Riportare un portafoglio smarrito a un negozio"],
    ["quadrifoglio", "Oggetti", "Trovare un quadrifoglio in un prato"],
    // Pulizia
    ["cartaccia", "Pulizia", "Buttare una cartaccia in un cestino"],
    ["vetro", "Pulizia", "Buttare una bottiglia nella campana del vetro"],
    // Foto
    ["selfie", "Foto", "Farsi un selfie davanti a un monumento"],
    ["selfienotte", "Foto", "Farsi un selfie di notte"],
    // Caccia al tesoro
    ["caccia", "Caccia al tesoro", "Cominciare una caccia al tesoro"],
    ["forziere", "Caccia al tesoro", "Trovare il forziere"],
    ["cacciaveloce", "Caccia al tesoro", "Finire la caccia in meno di 6 minuti"],
    // Corse
    ["corsa", "Corse", "Vincere una corsa a tempo verso un posto"],
    ["record", "Corse", "Battere il proprio record su un percorso"],
    ["tappe", "Corse", "Finire una corsa a tappe (3 traguardi)"],
    ["corsanotte", "Corse", "Vincere una corsa col buio"],
    ["chilometro", "Corse", "Correre 1 km di fila senza fermarsi"],
    // Allenamento
    ["anello", "Allenamento", "Fare il giro di jogging ad anello"],
    ["ripetute", "Allenamento", "Fare 5 scatti da 50 m"],
    ["dieci", "Allenamento", "Fare 10 salti in 30 secondi"],
    ["tregiorni", "Allenamento", "Allenarsi in tre giorni diversi"],
    // Passanti
    ["indicazioni", "Passanti", "Dare l'indicazione giusta a un passante"],
    ["regalafiori", "Passanti", "Regalare dei fiori a un passante"],
    ["chiacchiere", "Passanti", "Fare due chiacchiere con un passante"],
    ["volantini", "Passanti", "Distribuire 10 volantini"],
    // Consegne
    ["pacco", "Consegne", "Consegnare un pacco a piedi"],
    ["pizza", "Consegne", "Consegnare una pizza ancora calda"],
    ["fragile", "Consegne", "Consegnare un pacco fragile intatto"],
    ["tredifila", "Consegne", "Fare tre consegne di fila senza sbagliare"],
    // Trasporti
    ["autobus", "Trasporti", "Salire su un autobus fermo"],
    ["tram", "Trasporti", "Salire su un tram fermo"],
    ["scendi", "Trasporti", "Scendere dopo almeno 200 m di viaggio"],
    ["oblitera", "Trasporti", "Obliterare il biglietto a bordo"],
    ["fischia", "Trasporti", "Fischiare per chiamare un taxi"],
    ["taxi", "Trasporti", "Farsi portare in taxi a un posto"],
    ["noleggia", "Trasporti", "Noleggiare una bici a una rastrelliera"],
    ["pedala", "Trasporti", "Pedalare per 500 m"],
    ["riconsegna", "Trasporti", "Riconsegnare la bici a una rastrelliera"],
    // Auto
    ["portaauto", "Auto", "Farsi portare l'auto dove si è"],
    ["ritrova", "Auto", "Tornare a piedi all'auto da più di 300 m"],
    // Nascondersi
    ["portone", "Nascondersi", "Infilarsi in un portone"],
    ["semina", "Nascondersi", "Far perdere le tracce alla polizia a piedi"],
    ["travestimento", "Nascondersi", "Cambiarsi la giacca da ricercati senza pattuglie vicine"],
    // Punti alti
    ["alto", "Punti alti", "Guardare la città dall'alto da un punto panoramico"],
    ["scopri", "Punti alti", "Scoprire dall'alto un oggetto da trovare"],
    // Ora e meteo
    ["meteo", "Ora e meteo", "Controllare ora e meteo nel taccuino"],
    ["riparo", "Ora e meteo", "Ripararsi sotto una pensilina mentre piove o nevica"],
    ["pioggia", "Ora e meteo", "Camminare 200 m sotto la pioggia o la neve"],
    // Sfide del giorno
    ["sfida", "Sfide del giorno", "Completare una sfida del giorno"],
    ["tresfide", "Sfide del giorno", "Completare tutte e tre le sfide del giorno"],
    ["serie", "Sfide del giorno", "Fare le sfide due giorni di fila"],
    // Contapassi
    ["mille", "Contapassi", "Fare 1000 passi in una sola uscita"],
    ["diecimila", "Contapassi", "Arrivare a 10.000 passi in tutto"],
    ["cinquekm", "Contapassi", "Arrivare a 5 km a piedi in tutto"],
    ["dieci_monete", "Contapassi", "Raccogliere 10 monete in tutto"],
    // Esplorare
    ["parco", "Esplorare", "Camminare 200 m su un prato o in un parco"],
    ["tour", "Esplorare", "Fare un giro turistico di 5 posti"],
    ["cinquanta", "Esplorare", "Conoscere 50 posti diversi"],
    ["notte", "Esplorare", "Passeggiare 500 m col buio"],
  ];
  const THING_INDEX = new Map(THINGS.map((t, i) => [t[0], i]));

  // --- Merci dei negozi (soldi del gioco) ----------------------------------
  const GOODS = {
    caffe: { name: "caffè", price: 1.2 },
    cornetto: { name: "cornetto", price: 1.5, food: 0.5 },
    acqua: { name: "bottiglietta d'acqua", price: 1, drink: 0.5 },
    panino: { name: "panino", price: 5, food: 1 },
    pizza: { name: "pizza da asporto", price: 7, food: 1, thing: "panino" },
    gelato: { name: "gelato", price: 2.5, food: 0.4 },
    focaccia: { name: "focaccia", price: 2, food: 0.7, crumbs: true },
    pane: { name: "pane", price: 1.5, crumbs: true, grocery: true },
    latte: { name: "latte", price: 1.3, grocery: true },
    frutta: { name: "frutta", price: 2.4, grocery: true },
    pasta: { name: "pasta", price: 1.1, grocery: true },
    fiori: { name: "mazzo di fiori", price: 8 },
    giornale: { name: "giornale", price: 1.8 },
    cartina: { name: "cartina della zona", price: 3 },
    biglietto: { name: "biglietto bus e tram", price: 2 },
    mangime: { name: "mangime per piccioni", price: 1.5, crumbs: true },
    giacca: { name: "giacca nuova", price: 25 },
    tanica: { name: "tanica da 10 L piena", price: 0 }, // prezzo dal distributore
  };
  const SHOPS = {
    bar: { label: "Bar", goods: ["caffe", "cornetto", "acqua", "biglietto"] },
    gelateria: { label: "Gelateria", goods: ["gelato", "acqua"] },
    panetteria: { label: "Panetteria", goods: ["focaccia", "pane", "cornetto"] },
    ristorante: { label: "Ristorante", goods: ["panino", "pizza", "acqua"] },
    alimentari: { label: "Alimentari", goods: ["pane", "latte", "frutta", "pasta", "acqua", "mangime"] },
    fioraio: { label: "Fioraio", goods: ["fiori"] },
    farmacia: { label: "Farmacia", goods: ["acqua"] },
    abbigliamento: { label: "Abbigliamento", goods: ["giacca"] },
    negozio: { label: "Negozio", goods: ["acqua", "latte", "pasta", "mangime", "fiori", "giornale", "cartina", "giacca"] },
    edicola: { label: "Edicola", goods: ["giornale", "cartina", "biglietto", "acqua"] },
    benzina: { label: "Distributore", goods: ["tanica", "acqua", "giornale"] },
  };
  const SHIRTS = [0x8a1c2b, 0x1f6f4a, 0xd9a400, 0x3b3b8f, 0x5a5a5a, 0xc75b12, 0x0f4c75];
  const STICKERS = ["Gatto", "Razzo", "Fulmine", "Stella", "Cactus", "Pizza", "Luna", "Ancora", "Gufo", "Arcobaleno", "Drago", "Chitarra", "Faro", "Balena", "Mongolfiera", "Robot", "Tartaruga", "Vespa", "Cometa", "Volpe"];
  const PANORAMA = new Set(["viewpoint", "attraction", "castle", "monument", "tower"]);
  const POSTCARD_MAKI = new Set(["monument", "castle", "attraction", "museum", "religious-christian", "theatre", "town-hall", "viewpoint"]);
  // ostacoli bassi a piedi (altezza in metri); gli altri sono troppo alti
  const OBST_H = { paletto: 0.8, cono: 0.5, idrante: 0.7, cestino: 0.9, bidone: 1.1, fioriera: 0.6, panchina: 0.85, ringhiera: 1.0, tavolino: 0.75, rastrelliera: 0.8, edicola: 2.6, pensilina: 2.5, campane: 1.6, cassonetto: 1.4, parchimetro: 1.5 };
  const LOW_KINDS = new Set(["paletto", "cono", "idrante", "cestino"]);
  const HIGH_KINDS = new Set(["ringhiera", "fioriera", "panchina", "tavolino", "bidone", "rastrelliera"]);
  const DIRS = ["nord", "nord-est", "est", "sud-est", "sud", "sud-ovest", "ovest", "nord-ovest"];
  const DAILY = [
    { key: "steps", n: 800, text: "Fai 800 passi" },
    { key: "coffee", n: 1, text: "Bevi un caffè al bar" },
    { key: "coins", n: 2, text: "Trova 2 monete" },
    { key: "sits", n: 1, text: "Siediti su una panchina" },
    { key: "feeds", n: 1, text: "Dai da mangiare ai piccioni" },
    { key: "deliveries", n: 1, text: "Fai una consegna a piedi" },
    { key: "races", n: 1, text: "Vinci una corsa a piedi" },
    { key: "helps", n: 1, text: "Aiuta un passante" },
    { key: "rides", n: 1, text: "Prendi un mezzo pubblico" },
    { key: "runM", n: 400, text: "Corri 400 m" },
    { key: "litter", n: 2, text: "Butta 2 rifiuti" },
    { key: "buys", n: 3, text: "Fai 3 acquisti" },
    { key: "jumps", n: 15, text: "Fai 15 salti" },
  ];

  // --- Utilità ---------------------------------------------------------------
  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function seeded(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const eur = (n) => `${(Math.round(n * 100) / 100).toFixed(2).replace(".", ",")} €`;
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const yesterday = () => {
    const d = new Date(Date.now() - 86400000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  function segDist(x, y, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 1e-9 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return { d: Math.hypot(x - ax - dx * t, y - ay - dy * t), t };
  }
  function pip(x, y, ring) {
    if (window.World && window.World.pointInPolygon) return window.World.pointInPolygon(x, y, ring);
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0];
      const yi = ring[i][1];
      const xj = ring[j][0];
      const yj = ring[j][1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function dirName(dx, dy) {
    const a = (Math.atan2(dx, dy) * 180) / Math.PI;
    return DIRS[Math.round(((a + 360) % 360) / 45) % 8];
  }
  function distText(d) {
    return d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1).replace(".", ",")} km`;
  }

  function create(ctx) {
    const C = ctx.career || window.Career;
    const foot = ctx.foot;
    const world = ctx.world;
    const origin = ctx.origin;
    const HALF = (window.Props && window.Props.HALF_WIDTH) || {};
    const CLEAR_HW = Object.assign({}, HALF, { pedestrian: 2.5, track: 2 });
    const toast = (t) => ctx.toast && ctx.toast(t);
    const flash = (t) => ctx.flash && ctx.flash(t);
    const missionOn = () => !!(ctx.missionActive && ctx.missionActive());

    // --- Salvataggio ----------------------------------------------------------
    const BLANK = () => ({
      done: {}, // id → volte
      stats: { steps: 0, walkM: 0, runM: 0, bikeM: 0, coins: 0, coffee: 0, sits: 0, feeds: 0, deliveries: 0, races: 0, helps: 0, rides: 0, litter: 0, buys: 0, jumps: 0, selfies: 0 },
      inv: {},
      stickers: {},
      found: {},
      best: {},
      selfies: {},
      known: {},
      trainDays: [],
      daily: null,
      streakDeliveries: 0,
      shirt: null,
    });
    let store = BLANK();
    try {
      const raw = typeof localStorage !== "undefined" ? JSON.parse(localStorage.getItem(STORE_KEY) || "null") : null;
      if (raw && typeof raw === "object") {
        store = Object.assign(BLANK(), raw);
        store.stats = Object.assign(BLANK().stats, raw.stats || {});
      }
    } catch (e) {}
    let dirty = false;
    let saveT = 0;
    function save() {
      dirty = false;
      try {
        if (typeof localStorage !== "undefined") localStorage.setItem(STORE_KEY, JSON.stringify(store));
      } catch (e) {}
    }
    const inv = (k) => store.inv[k] || 0;
    function invAdd(k, n) {
      store.inv[k] = Math.max(0, inv(k) + n);
      if (!store.inv[k]) delete store.inv[k];
      dirty = true;
    }
    function stat(k, n) {
      store.stats[k] = (store.stats[k] || 0) + n;
      dirty = true;
    }
    const doneCount = () => THINGS.reduce((a, t) => a + (store.done[t[0]] ? 1 : 0), 0);
    function did(id) {
      if (!THING_INDEX.has(id)) return;
      const first = !store.done[id];
      store.done[id] = (store.done[id] || 0) + 1;
      dirty = true;
      if (first) {
        const t = THINGS[THING_INDEX.get(id)];
        C.addXp(15, "a piedi");
        toast(`A piedi ${doneCount()}/100: ${t[2]}`);
      }
    }
    function earn(amount, reason) {
      if (amount > 0) C.addMoney(Math.round(amount * 100) / 100, reason || "a piedi");
    }
    function pay(amount) {
      if (!(amount > 0)) return true;
      if (C.spend(Math.round(amount * 100) / 100)) return true;
      flash(`Servono ${eur(amount)} (ne hai ${eur(C.money)})`);
      return false;
    }

    // --- Mondo: strade, palazzi, marciapiedi ----------------------------------
    const roads = () => (world && world.data && world.data.roads) || [];
    const pois = () => (world && world.data && world.data.pois) || [];
    function inCarriageway(x, y, extra) {
      for (const r of roads()) {
        const hw = CLEAR_HW[r.cls];
        if (!hw || !r.pts || r.pts.length < 2) continue;
        const reach = hw + CURB + (extra || 0);
        const b = r.bbox;
        if (b && (x < b.minX - reach || x > b.maxX + reach || y < b.minY - reach || y > b.maxY + reach)) continue;
        for (let i = 0; i < r.pts.length - 1; i++) {
          if (segDist(x, y, r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1]).d < reach) return true;
        }
      }
      return false;
    }
    function inBuilding(x, y, pad) {
      if (!ctx.buildingsNear) return false;
      const p = pad || 0;
      for (const b of ctx.buildingsNear({ minX: x - 0.5 - p, minY: y - 0.5 - p, maxX: x + 0.5 + p, maxY: y + 0.5 + p })) {
        if (b && b.ring && pip(x, y, b.ring)) return true;
      }
      return false;
    }
    function inObstacle(x, y) {
      for (const ob of (world && world.data && world.data.obstacles) || []) {
        const b = ob.bbox;
        if (!b || !ob.ring || x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) continue;
        if (pip(x, y, ob.ring)) return true;
      }
      return false;
    }
    function inGrass(x, y) {
      for (const g of (world && world.data && world.data.grass) || []) {
        const b = g.bbox;
        if (!b || !g.ring || x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) continue;
        if (pip(x, y, g.ring)) return true;
      }
      return false;
    }
    // Posto per un oggetto fisso: fuori dalle carreggiate (con 0,3 m in più
    // del margine), dai palazzi (anche a 0,5 m) e da muri e acqua.
    function spotOk(x, y) {
      if (!isFinite(x) || !isFinite(y)) return false;
      if (inCarriageway(x, y, 0.3)) return false;
      if (inBuilding(x, y) || inBuilding(x + 0.5, y) || inBuilding(x - 0.5, y) || inBuilding(x, y + 0.5) || inBuilding(x, y - 0.5)) return false;
      return !inObstacle(x, y);
    }
    // Strada percorribile più vicina: punto, direzione e mezza larghezza.
    function nearestDrivable(x, y, maxD) {
      let best = null;
      for (const r of roads()) {
        const hw = HALF[r.cls];
        if (!hw || !r.pts || r.pts.length < 2 || r.structure === "tunnel") continue;
        const b = r.bbox;
        if (b && (x < b.minX - maxD || x > b.maxX + maxD || y < b.minY - maxD || y > b.maxY + maxD)) continue;
        for (let i = 0; i < r.pts.length - 1; i++) {
          const [ax, ay] = r.pts[i];
          const [bx, by] = r.pts[i + 1];
          const s = segDist(x, y, ax, ay, bx, by);
          if (s.d < maxD && (!best || s.d < best.d)) {
            const l = Math.hypot(bx - ax, by - ay) || 1;
            best = { d: s.d, x: ax + (bx - ax) * s.t, y: ay + (by - ay) * s.t, dx: (bx - ax) / l, dy: (by - ay) / l, hw, oneway: !!r.oneway };
          }
        }
      }
      return best;
    }
    // Un posto sul marciapiede entro R da (cx, cy): accanto a una strada
    // percorribile, appena fuori dalla carreggiata.
    function sidewalkSpot(cx, cy, R, rnd) {
      rnd = rnd || Math.random;
      const list = roads().filter((r) => HALF[r.cls] && r.pts && r.pts.length > 1 && (!r.bbox || (r.bbox.minX < cx + R && r.bbox.maxX > cx - R && r.bbox.minY < cy + R && r.bbox.maxY > cy - R)));
      if (!list.length) return null;
      for (let k = 0; k < 24; k++) {
        const r = list[Math.floor(rnd() * list.length)];
        const i = Math.floor(rnd() * (r.pts.length - 1));
        const [ax, ay] = r.pts[i];
        const [bx, by] = r.pts[i + 1];
        const l = Math.hypot(bx - ax, by - ay);
        if (!(l > 2)) continue;
        // vicino alla proiezione del centro sul pezzo di strada (le strade
        // lunghe hanno pezzi di centinaia di metri)
        const pr = segDist(cx, cy, ax, ay, bx, by);
        if (pr.d > R) continue;
        const t = Math.max(0, Math.min(1, pr.t + ((rnd() * 2 - 1) * R) / l));
        const side = rnd() < 0.5 ? -1 : 1;
        const off = HALF[r.cls] + CURB + 1.1 + rnd() * 1.6;
        const x = ax + (bx - ax) * t + ((by - ay) / l) * off * side;
        const y = ay + (by - ay) * t - ((bx - ax) / l) * off * side;
        if (Math.hypot(x - cx, y - cy) > R) continue;
        if (spotOk(x, y)) return { x, y, h: Math.atan2(bx - ax, by - ay) };
      }
      return null;
    }
    function grassSpot(cx, cy, R, rnd) {
      const gs = ((world && world.data && world.data.grass) || []).filter((g) => g.bbox && g.bbox.minX < cx + R && g.bbox.maxX > cx - R && g.bbox.minY < cy + R && g.bbox.maxY > cy - R);
      if (!gs.length) return null;
      for (let k = 0; k < 16; k++) {
        const g = gs[Math.floor(rnd() * gs.length)];
        const x = g.bbox.minX + rnd() * (g.bbox.maxX - g.bbox.minX);
        const y = g.bbox.minY + rnd() * (g.bbox.maxY - g.bbox.minY);
        if (Math.hypot(x - cx, y - cy) < R && pip(x, y, g.ring) && spotOk(x, y)) return { x, y, h: 0 };
      }
      return null;
    }
    // Apertura nel palazzo vicino (portone): un punto a 0,9 m dentro un palazzo.
    function doorwayNear(x, y) {
      if (inBuilding(x, y)) return null;
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const px = x + Math.sin(a) * 0.9;
        const py = y + Math.cos(a) * 0.9;
        if (inBuilding(px, py)) return { x: px, y: py, a };
      }
      return null;
    }

    // --- Posti conosciuti (i punti d'interesse letti si ricordano) ------------
    const known = new Map(); // chiave → { key, name, maki, cls, cat, x, y, spot }
    function catOf(p) {
      const m = p.maki || "";
      const c = p.cls || "";
      if (m === "cafe" || m === "bar" || m === "beer") return "bar";
      if (/ice-cream/.test(m)) return "gelateria";
      if (/bakery|confection/.test(m)) return "panetteria";
      if (/restaurant|fast-food|pizza/.test(m)) return "ristorante";
      if (/grocery|convenience|supermarket/.test(m)) return "alimentari";
      if (/florist|garden/.test(m)) return "fioraio";
      if (m === "pharmacy") return "farmacia";
      if (/clothing|shoe|fashion/.test(m)) return "abbigliamento";
      if (m === "fuel") return "benzina";
      if (/shop|store/.test(m) || /store|shop/.test(c)) return "negozio";
      if (/food_and_drink/.test(c)) return "bar";
      return null;
    }
    function geoKey(p) {
      const ll = origin.toLngLat(p.x, p.y);
      return `${p.name}|${ll[0].toFixed(4)},${ll[1].toFixed(4)}`;
    }
    function postcardKey(p) {
      const ll = origin.toLngLat(p.x, p.y);
      return `${p.name}|${ll[0].toFixed(3)},${ll[1].toFixed(3)}`;
    }
    let knownAge = 99;
    let spotQueue = [];
    function learnPois() {
      for (const p of pois()) {
        if (!p || !p.name || !isFinite(p.x) || !isFinite(p.y)) continue;
        const k = geoKey(p);
        if (known.has(k)) continue;
        const e = { key: k, name: p.name, maki: p.maki, cls: p.cls, cat: catOf(p), x: p.x, y: p.y, spot: null };
        known.set(k, e);
        spotQueue.push(e);
        if (!store.known[k]) {
          store.known[k] = 1;
          dirty = true;
        }
      }
      // il posto sul marciapiede davanti a ogni punto (per traguardi e taxi)
      for (let n = 0; n < 4 && spotQueue.length; n++) {
        const e = spotQueue.shift();
        e.spot = sidewalkSpot(e.x, e.y, 30, seeded(hashStr(e.key)));
      }
      const nk = Object.keys(store.known).length;
      if (nk > 3000) store.known = {};
      if (nk >= 50 && !store.done.cinquanta) did("cinquanta");
    }
    function knownWithin(x, y, minD, maxD, filter) {
      const out = [];
      for (const e of known.values()) {
        const d = Math.hypot(e.x - x, e.y - y);
        if (d >= minD && d <= maxD && (!filter || filter(e))) out.push(Object.assign({ d }, e));
      }
      return out.sort((a, b) => a.d - b.d);
    }
    // traguardo davanti a un posto: il marciapiede, altrimenti il punto stesso
    const goalOf = (e) => (e.spot ? { x: e.spot.x, y: e.spot.y } : { x: e.x, y: e.y });

    // --- Scena 3D: oggetti propri --------------------------------------------
    const visuals = new Set(); // { root, x, y, h, spin, bob, anim }
    let hooked = false;
    function scene() {
      const c3 = ctx.getCar3d && ctx.getCar3d();
      return c3 && c3.scene ? c3.scene() : null;
    }
    function hook() {
      if (hooked) return;
      const c3 = ctx.getCar3d && ctx.getCar3d();
      if (!c3 || !c3.scene || !c3.scene() || !c3.addUpdater) return;
      hooked = true;
      let t = 0;
      c3.addUpdater((dt, pose) => {
        t += dt || 0;
        for (const v of visuals) {
          if (!v.root) continue;
          v.root.visible = !!(foot && foot.active) || v.always;
          v.root.position.set(v.x - pose.x, (v.h || 0) + (v.bob ? Math.sin(t * 2 + v.x) * v.bob : 0), v.y - pose.y);
          if (v.spin) v.root.rotation.y += v.spin * (dt || 0);
          else if (isFinite(v.heading)) v.root.rotation.y = v.heading;
          if (v.anim) v.anim(dt || 0, v);
        }
      });
    }
    function addVisual(v) {
      hook();
      const sc = scene();
      if (sc && v.root) sc.add(v.root);
      visuals.add(v);
      return v;
    }
    function dropVisual(v) {
      if (!v) return;
      if (v.root && v.root.parent) v.root.parent.remove(v.root);
      visuals.delete(v);
    }
    const T = () => (typeof THREE !== "undefined" ? THREE : null);
    function mat(color, extra) {
      const three = T();
      return new three.MeshLambertMaterial(Object.assign({ color }, extra || {}));
    }
    // Oggetti piccoli e in proporzione (una moneta è 2,5 cm: la si fa vedere
    // con un dischetto di luce a terra, tenue).
    function makeThing(type) {
      const three = T();
      if (!three) return null;
      const g = new three.Group();
      const halo = new three.Mesh(new three.CircleGeometry(0.32, 16), new three.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.28, depthWrite: false }));
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.02;
      g.add(halo);
      let m;
      if (type === "moneta") {
        m = new three.Mesh(new three.CylinderGeometry(0.05, 0.05, 0.012, 16), mat(0xd4af37, { emissive: 0x3a2a00 }));
        m.rotation.z = Math.PI / 2;
        m.position.y = 0.12;
      } else if (type === "adesivo") {
        m = new three.Mesh(new three.BoxGeometry(0.09, 0.004, 0.09), mat(0xff4f9a, { emissive: 0x330011 }));
        m.position.y = 0.01;
      } else if (type === "chiavi") {
        m = new three.Mesh(new three.TorusGeometry(0.025, 0.006, 6, 12), mat(0xc0c4c8));
        m.rotation.x = -Math.PI / 2;
        m.position.y = 0.01;
      } else if (type === "portafoglio") {
        m = new three.Mesh(new three.BoxGeometry(0.11, 0.02, 0.09), mat(0x5a3418));
        m.position.y = 0.01;
      } else if (type === "quadrifoglio") {
        m = new three.Group();
        for (let i = 0; i < 4; i++) {
          const leaf = new three.Mesh(new three.SphereGeometry(0.018, 6, 4), mat(0x2f9e3a));
          leaf.position.set(Math.sin((i * Math.PI) / 2) * 0.02, 0.06, Math.cos((i * Math.PI) / 2) * 0.02);
          leaf.scale.set(1, 0.3, 1);
          m.add(leaf);
        }
      } else if (type === "bottiglia") {
        m = new three.Mesh(new three.CylinderGeometry(0.035, 0.035, 0.25, 10), mat(0x2e7d32, { transparent: true, opacity: 0.85 }));
        m.rotation.z = Math.PI / 2;
        m.position.y = 0.035;
      } else if (type === "forziere") {
        m = new three.Group();
        const box = new three.Mesh(new three.BoxGeometry(0.5, 0.3, 0.34), mat(0x7a4a1e));
        box.position.y = 0.15;
        const lid = new three.Mesh(new three.BoxGeometry(0.52, 0.08, 0.36), mat(0xb8860b, { emissive: 0x221500 }));
        lid.position.y = 0.34;
        m.add(box, lid);
      } else {
        // cartaccia: carta appallottolata
        m = new three.Mesh(new three.IcosahedronGeometry(0.04, 0), mat(0xeeeeee));
        m.position.y = 0.04;
      }
      g.add(m);
      return g;
    }
    function makeRing(color) {
      if (window.Meshes && window.Meshes.placeMarker) {
        const pm = window.Meshes.placeMarker("piedi");
        if (pm && pm.root) return pm.root;
      }
      const three = T();
      if (!three) return null;
      const ring = new three.Mesh(new three.RingGeometry(2.4, 2.9, 32), new three.MeshBasicMaterial({ color: color || 0xffd23f, transparent: true, opacity: 0.7, side: three.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.05;
      const g = new three.Group();
      g.add(ring);
      return g;
    }

    // --- Oggetti da trovare (celle geografiche fisse) -------------------------
    const cells = new Map(); // chiave cella → [{ key, type, x, y, vis }]
    let revealUntil = 0; // vista dall'alto / cartina: puntini in minimappa
    let clock = 0;
    let fadeGrace = 0; // dopo una dissolvenza gli oggetti possono nascere vicini
    let cellBudget = 3; // celle nuove calcolate per fotogramma (niente scatti)
    function cellItems(lngI, latI) {
      const ck = `${lngI}:${latI}`;
      if (cells.has(ck)) return cells.get(ck);
      if (!origin.toLocal || roads().length < 3 || cellBudget <= 0) return null;
      cellBudget--;
      const center = origin.toLocal((lngI + 0.5) / 1000, (latI + 0.5) / 1000);
      if (!center || !isFinite(center[0])) return null;
      const rnd = seeded(hashStr(`piedi:${ck}`));
      const out = [];
      const n = Math.floor(rnd() * 3); // 0, 1 o 2 oggetti per cella
      for (let i = 0; i < n; i++) {
        const r = rnd();
        const type = r < 0.34 ? "moneta" : r < 0.54 ? "adesivo" : r < 0.68 ? "cartaccia" : r < 0.8 ? "bottiglia" : r < 0.86 ? "chiavi" : r < 0.91 ? "portafoglio" : "quadrifoglio";
        const key = `${type}:${ck}:${i}`;
        const sticker = STICKERS[Math.floor(rnd() * STICKERS.length)];
        const spot = type === "quadrifoglio" ? grassSpot(center[0], center[1], 55, rnd) : sidewalkSpot(center[0], center[1], 55, rnd);
        if (!spot || store.found[key]) continue;
        out.push({ key, type, x: spot.x, y: spot.y, sticker, vis: null });
      }
      cells.set(ck, out);
      return out;
    }
    function activeItems(x, y, R) {
      const out = [];
      if (!origin.toLngLat) return out;
      const ll = origin.toLngLat(x, y);
      const li = Math.floor(ll[0] * 1000);
      const ai = Math.floor(ll[1] * 1000);
      for (let dx = -2; dx <= 2; dx++) {
        for (let dy = -2; dy <= 2; dy++) {
          const list = cellItems(li + dx, ai + dy);
          if (!list) continue;
          for (const it of list) if (!it.taken && Math.abs(it.x - x) < R && Math.abs(it.y - y) < R) out.push(it);
        }
      }
      return out;
    }
    function updateItems(me) {
      for (const it of activeItems(me.x, me.y, DROP_AT)) {
        const d = Math.hypot(it.x - me.x, it.y - me.y);
        if (!it.vis && d < DROP_AT - 20 && (d >= SHOW_MIN || fadeGrace > 0)) {
          const root = makeThing(it.type);
          it.vis = addVisual({ root, x: it.x, y: it.y, h: 0, spin: it.type === "moneta" ? 2.5 : 0, heading: hashStr(it.key) % 6 });
        }
        if (it.vis && d < 1.3 && !foot.airborne && foot.mode !== "passeggero") pickUp(it);
      }
      // via gli oggetti lontani
      for (const list of cells.values()) {
        for (const it of list) {
          if (it.vis && (it.taken || Math.hypot(it.x - me.x, it.y - me.y) > DROP_AT)) {
            dropVisual(it.vis);
            it.vis = null;
          }
        }
      }
      if (cells.size > 400) {
        for (const [k, list] of cells) {
          if (list.some((it) => it.vis)) continue;
          cells.delete(k);
          if (cells.size < 300) break;
        }
      }
    }
    function pickUp(it) {
      it.taken = true;
      store.found[it.key] = 1;
      if (Object.keys(store.found).length > 6000) store.found = {};
      dropVisual(it.vis);
      it.vis = null;
      dirty = true;
      if (it.type === "moneta") {
        earn(1, "moneta");
        stat("coins", 1);
        did("moneta");
        if (store.stats.coins >= 10) did("dieci_monete");
        flash("Una moneta: +1 € (soldi del gioco)");
      } else if (it.type === "adesivo") {
        store.stickers[it.sticker] = (store.stickers[it.sticker] || 0) + 1;
        did("adesivo");
        const n = Object.keys(store.stickers).length;
        if (n >= 10) did("album10");
        toast(`Adesivo «${it.sticker}» nell'album (${n}/${STICKERS.length})`);
      } else if (it.type === "chiavi" || it.type === "portafoglio") {
        invAdd(it.type, 1);
        toast(it.type === "chiavi" ? "Chiavi perse: riportale a un negozio (F davanti al negozio)" : "Un portafoglio smarrito: riportalo a un negozio (F davanti al negozio)");
      } else if (it.type === "quadrifoglio") {
        did("quadrifoglio");
        C.addXp(50, "quadrifoglio");
        toast("Un quadrifoglio! +50 punti esperienza");
      } else {
        invAdd(it.type, 1);
        flash(it.type === "bottiglia" ? "Bottiglia raccolta: va nella campana del vetro" : "Cartaccia raccolta: va in un cestino");
      }
    }

    // --- Piccioni --------------------------------------------------------------
    const birds = [];
    function throwCrumbs(me) {
      if (birds.length) {
        flash("I piccioni stanno già mangiando");
        return false;
      }
      const n = 7 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) {
        // arrivano in volo da lontano e dall'alto (a 80 m un piccione è un
        // puntino: non si vede comparire)
        const a = Math.random() * Math.PI * 2;
        const land = Math.random() * Math.PI * 2;
        const lr = 1.2 + Math.random() * 1.8;
        const far = 75 + Math.random() * 15;
        const b = { x: me.x + Math.sin(a) * far, y: me.y + Math.cos(a) * far, h: 25 + Math.random() * 10, tx: me.x + Math.sin(land) * lr, ty: me.y + Math.cos(land) * lr, state: "arriva", t: 0, life: 45, heading: 0 };
        let mesh = null;
        if (window.Meshes && window.Meshes.pigeon && scene()) mesh = window.Meshes.pigeon();
        b.vis = addVisual({ root: mesh ? mesh.root : null, x: b.x, y: b.y, h: b.h, heading: 0, anim: mesh ? (dt) => mesh.anim(dt, b.state !== "becca") : null });
        birds.push(b);
      }
      stat("feeds", 1);
      did("briciole");
      if (foot.mode === "seduto") did("piccionipanchina");
      return true;
    }
    function updateBirds(dt, me) {
      let landed = 0;
      for (const b of birds.slice()) {
        b.t += dt;
        if (b.state === "arriva") {
          const dx = b.tx - b.x;
          const dy = b.ty - b.y;
          const d = Math.hypot(dx, dy);
          const sp = 9;
          if (d < 0.3 && b.h < 0.2) {
            b.state = "becca";
            b.h = 0;
          } else {
            const k = Math.min(1, (sp * dt) / Math.max(0.01, d));
            b.x += dx * k;
            b.y += dy * k;
            b.h = Math.max(0, b.h - Math.max(b.h * 0.9, 2) * dt * (d < 6 ? 1.5 : 0.6));
            b.heading = Math.atan2(dx, dy);
          }
        } else if (b.state === "becca") {
          landed++;
          b.life -= dt;
          if (Math.random() < dt * 0.6) b.heading += (Math.random() - 0.5) * 2;
          const near = Math.hypot(b.x - me.x, b.y - me.y) < 2.6 && Math.abs(foot.pos.speed) > 2.5;
          if (near || b.life <= 0 || !foot.active) {
            b.state = "vola";
            const a = Math.atan2(b.x - me.x, b.y - me.y) + (Math.random() - 0.5);
            b.vx = Math.sin(a) * 6;
            b.vy = Math.cos(a) * 6;
            b.heading = a;
            if (near && !b.scared) {
              b.scared = true;
              if (!birds.scaredDone) {
                birds.scaredDone = true;
                did("volano");
              }
            }
          }
        } else {
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.h += 4 * dt;
          // spariscono solo lontani e in alto, dove non si vedono più
          if (b.h > 60 || Math.hypot(b.x - me.x, b.y - me.y) > 120) {
            dropVisual(b.vis);
            birds.splice(birds.indexOf(b), 1);
            continue;
          }
        }
        if (b.vis) {
          b.vis.x = b.x;
          b.vis.y = b.y;
          b.vis.h = b.h;
          b.vis.heading = b.heading;
        }
      }
      if (landed >= 8 && !birds.flockDone) {
        birds.flockDone = true;
        did("stormo");
      }
      if (!birds.length) {
        birds.flockDone = false;
        birds.scaredDone = false;
      }
    }

    // --- Interfaccia (piedi.css) ----------------------------------------------
    const hasDom = typeof document !== "undefined" && document.createElement;
    let root = null;
    let elHud = null;
    let elHint = null;
    let elPanel = null;
    if (hasDom) {
      root = document.createElement("div");
      root.id = "piedi";
      root.innerHTML = '<div class="pd-hud"></div><div class="pd-hint"></div><div class="pd-panel"></div>';
      if (document.body) document.body.appendChild(root);
      elHud = root.querySelector ? root.querySelector(".pd-hud") : null;
      elHint = root.querySelector ? root.querySelector(".pd-hint") : null;
      elPanel = root.querySelector ? root.querySelector(".pd-panel") : null;
    }
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    let panel = null; // { title, lines, opts: [{ label, fn }], at, page }
    function openPanel(p) {
      panel = p;
      if (p && !p.at && foot.active) p.at = { x: foot.pos.x, y: foot.pos.y };
      renderPanel();
    }
    function closePanel() {
      panel = null;
      renderPanel();
    }
    function renderPanel() {
      if (!elPanel) return;
      if (!panel) {
        elPanel.className = "pd-panel";
        elPanel.innerHTML = "";
        return;
      }
      const opts = (panel.opts || []).slice(0, 9);
      elPanel.className = "pd-panel on";
      elPanel.innerHTML =
        `<div class="pd-title">${esc(panel.title)}</div>` +
        (panel.lines || []).map((l) => `<div class="pd-line">${esc(l)}</div>`).join("") +
        opts.map((o, i) => `<div class="pd-opt${o.off ? " off" : ""}"><b>${i + 1}</b>${esc(o.label)}</div>`).join("") +
        `<div class="pd-foot">${opts.length ? "1–9 sceglie · " : ""}0 chiude · O taccuino</div>`;
    }
    let hudAge = 0;
    function renderHud(me) {
      if (!root) return;
      const on = foot.active;
      if (root.classList) root.classList.toggle("on", on);
      if (!on || !elHud) return;
      const st = Math.max(0, Math.min(1, foot.stamina));
      const outing = Math.round(foot.odometer.steps - outingBase);
      let line = job ? job.label() : ride ? ride.label() : bike ? `In bici · ${Math.floor(bike.t / 60)} min · F a una rastrelliera per riconsegnarla` : "";
      if (!line && ctx.fuelOn && ctx.fuelOn() && C.fuel <= 0.02) {
        const f = nearestFuel(me);
        line = f ? `Auto a secco: distributore a ${distText(f.d)} verso ${dirName(f.x - me.x, f.y - me.y)}` : "Auto a secco: cerca un distributore a piedi";
      }
      if (taxiCall) line = taxiCall.t > 0 ? `Taxi in arrivo: ${Math.ceil(taxiCall.t)} s` : "Il taxi è qui: scegli dove andare";
      const tank = inv("tanica") ? " · tanica" : "";
      elHud.innerHTML =
        `<div class="pd-row"><span class="pd-lbl">Fiato</span><span class="pd-bar${foot.winded ? " low" : ""}${foot.boost > 0 ? " boost" : ""}"><i style="width:${Math.round(st * 100)}%"></i></span></div>` +
        `<div class="pd-row pd-small">${outing.toLocaleString("it-IT")} passi · ${doneCount()}/100 cose${tank}</div>` +
        (line ? `<div class="pd-row pd-job">${esc(line)}</div>` : "");
    }
    function renderHint(text) {
      if (!elHint) return;
      elHint.className = text ? "pd-hint on" : "pd-hint";
      elHint.textContent = text || "";
    }

    // --- Stato delle attività ---------------------------------------------------
    let job = null; // attività in corso: { type, label(), update(dt, me), dots(), end(ok) }
    let ride = null; // a bordo di un bus o di un tram
    let bike = null; // bici a noleggio
    let seat = null; // panchina
    let hide = null; // portone
    let lookout = null; // vista dall'alto
    let taxiCall = null;
    let request = null; // un passante chiede un'indicazione
    let requestT = 60 + Math.random() * 60;
    let interact = null; // la cosa più vicina con cui interagire
    let scanT = 0;
    const talked = new WeakSet();
    const flyered = new WeakSet();
    const watched = new WeakSet();
    let watchCount = 0;
    let wasWinded = false;
    let farFromCar = false;
    let runStreak = 0;
    let stillRun = 0;
    let rainM = 0;
    let grassM = 0;
    let nightM = 0;
    let shelterT = 0;
    let lastOdo = { walk: 0, run: 0, bike: 0, steps: 0 };
    let lastJumps = 0;
    let outingBase = 0; // passi all'inizio dell'uscita a piedi
    let wasActive = false;
    let regenT = 0;
    let carry = null; // tanica: { from: {x, y}, dist }
    let spesa = null; // { list: [id], got: Set, t, loaded }

    function nearestFuel(me) {
      let best = null;
      const places = ctx.props && ctx.props.places ? ctx.props.places() : [];
      for (const p of places) if (p.kind === "benzina") {
        const d = Math.hypot(p.x - me.x, p.y - me.y);
        if (!best || d < best.d) best = { x: p.x, y: p.y, d };
      }
      for (const e of known.values()) if (e.cat === "benzina") {
        const d = Math.hypot(e.x - me.x, e.y - me.y);
        if (!best || d < best.d) best = { x: e.x, y: e.y, d };
      }
      return best;
    }
    function propsItems() {
      const items = ctx.props && ctx.props.items;
      if (!items) return [];
      return typeof items.values === "function" ? Array.from(items.values()) : Array.isArray(items) ? items : [];
    }
    // ostacoli bassi per onfoot.js (cerchi, anche le parti di panchine e ringhiere)
    let obstCache = [];
    let obstAt = null;
    function obstaclesNear() {
      if (!foot.active) return [];
      const me = foot.pos;
      if (obstAt && Math.abs(obstAt[0] - me.x) < 2 && Math.abs(obstAt[1] - me.y) < 2 && clock - obstAt[2] < 0.5) return obstCache;
      obstAt = [me.x, me.y, clock];
      const out = [];
      for (const o of propsItems()) {
        if (!o || !isFinite(o.x) || !isFinite(o.y)) continue;
        if (Math.abs(o.x - me.x) > 6 || Math.abs(o.y - me.y) > 6) continue;
        if (o.fallen || o.broken) continue;
        const h = o.tipped ? 0.4 : OBST_H[o.kind];
        if (!h) continue;
        if (seat && seat.bench === o) continue;
        if (o.parts) {
          const c = Math.cos(o.heading || 0);
          const s = Math.sin(o.heading || 0);
          for (const p of o.parts) out.push({ x: o.x + p[0] * c + p[1] * s, y: o.y - p[0] * s + p[1] * c, r: p[2], h, kind: o.kind });
        } else {
          out.push({ x: o.x, y: o.y, r: Math.max(0.12, Math.min(0.6, o.radius || 0.3)), h, kind: o.kind });
        }
      }
      obstCache = out;
      return out;
    }
    if (foot && foot.setObstacles) foot.setObstacles(obstaclesNear);
    if (foot && foot.setShirt && store.shirt) foot.setShirt(store.shirt);

    // --- Interazioni vicine -----------------------------------------------------
    function nearestShop(me) {
      let best = null;
      for (const e of known.values()) {
        if (!e.cat) continue;
        const d = Math.hypot(e.x - me.x, e.y - me.y);
        if (d < 16 && (!best || d < best.d)) best = { d, name: e.name, cat: e.cat, x: e.x, y: e.y, key: e.key };
      }
      for (const o of propsItems()) {
        if (o.kind !== "edicola") continue;
        const d = Math.hypot(o.x - me.x, o.y - me.y);
        if (d < 3.5 && (!best || d < best.d)) best = { d, name: "Edicola", cat: "edicola", x: o.x, y: o.y, key: "edicola" };
      }
      const places = ctx.props && ctx.props.places ? ctx.props.places() : [];
      for (const p of places) {
        if (p.kind !== "benzina") continue;
        const d = Math.hypot(p.x - me.x, p.y - me.y);
        if (d < 14 && (!best || d < best.d)) best = { d, name: p.name || "Distributore", cat: "benzina", x: p.x, y: p.y, key: "benzina" };
      }
      return best;
    }
    function nearestItem(kinds, me, R) {
      let best = null;
      for (const o of propsItems()) {
        if (!kinds.has(o.kind)) continue;
        const d = Math.hypot(o.x - me.x, o.y - me.y);
        if (d < R && (!best || d < best.d)) best = { o, d };
      }
      return best;
    }
    function nearestPed(me, R) {
      let best = null;
      const peds = (ctx.traffic && ctx.traffic.peds) || [];
      for (const p of peds) {
        if (!p || p.fallen || p.dead || p.board || !isFinite(p.x)) continue;
        const d = Math.hypot(p.x - me.x, p.y - me.y);
        if (d < R && (!best || d < best.d)) best = { p, d };
      }
      return best;
    }
    function stoppedTransit(me) {
      let best = null;
      for (const v of (ctx.traffic && ctx.traffic.vehicles) || []) {
        if (v.kind !== "bus" && v.kind !== "tram") continue;
        if (!(Math.abs(v.speed || 0) < 0.4)) continue;
        const d = Math.hypot(v.x - me.x, v.y - me.y) - (v.len || 10) / 2;
        if (d < 3 && (!best || d < best.d)) best = { v, d };
      }
      return best;
    }
    function panoramaNear(me) {
      for (const e of known.values()) if (PANORAMA.has(e.maki) && Math.hypot(e.x - me.x, e.y - me.y) < 25) return e;
      return null;
    }
    function postcardNear(me) {
      for (const p of pois()) if (POSTCARD_MAKI.has(p.maki) && p.name && Math.hypot(p.x - me.x, p.y - me.y) < 30) return p;
      return null;
    }
    const RACK = new Set(["rastrelliera"]);
    const BINS = new Set(["cestino", "bidone"]);
    const GLASS = new Set(["campane"]);
    const SHELTER = new Set(["pensilina"]);
    function rackNear(me) {
      const r = nearestItem(RACK, me, 3.5);
      if (r) return r;
      for (const e of known.values()) if (e.maki === "bicycle" && Math.hypot(e.x - me.x, e.y - me.y) < 12) return { o: e, d: Math.hypot(e.x - me.x, e.y - me.y) };
      return null;
    }
    // Sceglie l'azione per F/U (in ordine di importanza).
    function findInteract(me) {
      if (taxiCall && taxiCall.t <= 0) return { label: "Scegli dove andare in taxi", fn: taxiMenu };
      if (ride) return Math.abs(ride.v.speed || 0) < 0.5 ? { label: "Scendi alla fermata", fn: getOff } : { label: "Aspetta che si fermi per scendere", fn: () => flash("Si scende quando il mezzo è fermo") };
      if (seat) return { label: "Alzati dalla panchina", fn: standUp };
      if (hide) return { label: "Esci dal portone", fn: unhide };
      if (bike) {
        const r = rackNear(me);
        return r ? { label: "Riconsegna la bici", fn: () => returnBike(true) } : null;
      }
      if (request) return { label: "Rispondi al passante", fn: showRequest };
      if (job && job.interact) {
        const a = job.interact(me);
        if (a) return a;
      }
      const car = ctx.car;
      const dCar = car ? Math.hypot(car.x - me.x, car.y - me.y) : 99;
      if (dCar < 3.8 && inv("tanica")) return { label: "Versa la tanica nel serbatoio", fn: pourFuel };
      if (dCar < 3.8 && spesa && spesa.done && !spesa.loaded) return { label: "Carica la spesa nel bagagliaio", fn: loadShopping };
      const tr = stoppedTransit(me);
      if (tr) return { label: tr.v.kind === "tram" ? "Sali sul tram" : "Sali sull'autobus", fn: () => board(tr.v) };
      const bin = (inv("cartaccia") || inv("bottiglia")) && nearestItem(BINS, me, 2.2);
      if (bin && inv("cartaccia")) return { label: "Butta la cartaccia nel cestino", fn: () => throwAway("cartaccia") };
      const glass = inv("bottiglia") && nearestItem(GLASS, me, 3);
      if (glass) return { label: "Butta la bottiglia nella campana del vetro", fn: () => throwAway("bottiglia") };
      const shop = nearestShop(me);
      if (shop) return { label: `Entra: ${shop.name}`, fn: () => shopMenu(shop) };
      const benches = ctx.props && ctx.props.benches ? ctx.props.benches() : [];
      for (const b of benches) {
        if (!b.taken && Math.hypot(b.x - me.x, b.y - me.y) < 1.8) return { label: "Siediti sulla panchina", fn: () => sitDown(b) };
      }
      const rack = rackNear(me);
      if (rack) return { label: `Noleggia una bici (${eur(1)} + ${eur(0.2)} al minuto)`, fn: rentBike };
      const pano = panoramaNear(me);
      if (pano) return { label: `Guarda la città dall'alto (${pano.name})`, fn: () => lookFromAbove(pano) };
      const pc = postcardNear(me);
      if (pc) return { label: `Selfie con ${pc.name}`, fn: () => selfie(pc) };
      const ped = nearestPed(me, 2.4);
      if (ped) return { label: "Parla con il passante", fn: () => pedMenu(ped.p) };
      const door = doorwayNear(me.x, me.y);
      if (door && ctx.traffic && ctx.traffic.wanted > 0) return { label: "Infilati nel portone", fn: () => hideIn(door) };
      if (door) return { label: "Entra nel portone", fn: () => hideIn(door) };
      return null;
    }

    // --- Negozi ---------------------------------------------------------------
    function shopMenu(shop) {
      const sh = SHOPS[shop.cat] || SHOPS.negozio;
      const fuelPrice = 10 * (C.FUEL_PRICE || 1.9);
      const opts = sh.goods.map((g) => {
        const price = g === "tanica" ? fuelPrice + (store.tank ? 0 : 5) : GOODS[g].price;
        const label = g === "tanica" ? `Tanica da 10 L piena — ${eur(price)}${store.tank ? "" : " (tanica compresa)"}` : `${GOODS[g].name[0].toUpperCase()}${GOODS[g].name.slice(1)} — ${eur(price)}`;
        return { label, fn: () => buy(g, price, shop) };
      });
      if (inv("chiavi")) opts.push({ label: "Lascia le chiavi perse al negoziante", fn: () => giveLost("chiavi") });
      if (inv("portafoglio")) opts.push({ label: "Lascia il portafoglio smarrito al negoziante", fn: () => giveLost("portafoglio") });
      const lines = [`${sh.label} · hai ${eur(C.money)}`];
      if (spesa && !spesa.done) lines.push(`Lista: ${spesa.list.map((g) => (spesa.got.has(g) ? "✓ " : "") + GOODS[g].name).join(", ")}`);
      openPanel({ title: shop.name, lines, opts });
    }
    function buy(g, price, shop) {
      if (g === "tanica" && inv("tanica")) {
        flash("Hai già una tanica piena");
        return;
      }
      if (!pay(price)) return;
      stat("buys", 1);
      const G = GOODS[g];
      if (g === "caffe") {
        stat("coffee", 1);
        foot.boostStamina(60);
        did("caffe");
        flash("Caffè al banco: per un minuto la corsa non stanca");
      } else if (g === "giacca") {
        const color = SHIRTS[Math.floor(Math.random() * SHIRTS.length)];
        store.shirt = color;
        if (foot.setShirt) foot.setShirt(color);
        did("giacca");
        const w = ctx.traffic ? ctx.traffic.wanted : 0;
        if (w > 0) {
          if (policeWithin(foot.pos, 80)) flash("Giacca nuova, ma una pattuglia ti ha visto entrare");
          else {
            ctx.traffic.setWanted(w - 1);
            did("travestimento");
            toast("Giacca nuova: non ti riconoscono più (una stella in meno)");
          }
        } else flash("Giacca nuova!");
      } else if (g === "tanica") {
        store.tank = true;
        invAdd("tanica", 1);
        carry = { from: { x: foot.pos.x, y: foot.pos.y }, dist: 0 };
        foot.setSpeedMul(0.8);
        did("tanica");
        toast("Tanica da 10 L: portala all'auto (ci si muove più piano)");
      } else {
        invAdd(g, 1);
        did(G.thing || g);
        flash(`Preso: ${G.name}`);
      }
      if (spesa && !spesa.done && spesa.list.includes(g)) {
        spesa.got.add(g);
        if (spesa.list.every((x) => spesa.got.has(x))) {
          spesa.done = true;
          if (spesa.t > 0) did("spesafatta");
          toast(spesa.t > 0 ? "Spesa finita in tempo: portala al bagagliaio dell'auto" : "Spesa finita (fuori tempo): portala all'auto");
        }
      }
      if (shop) shopMenu(shop);
    }
    function giveLost(type) {
      invAdd(type, -1);
      const r = type === "portafoglio" ? 8 : 5;
      earn(r, "oggetto riportato");
      C.addXp(40, "oggetto riportato");
      stat("helps", 1);
      did(type);
      toast(`Il negoziante lo terrà per chi l'ha perso: mancia di ${eur(r)}`);
      closePanel();
    }
    function throwAway(type) {
      invAdd(type, -1);
      stat("litter", 1);
      C.addXp(10, "rifiuti");
      did(type === "bottiglia" ? "vetro" : "cartaccia");
      flash(type === "bottiglia" ? "Bottiglia nella campana del vetro" : "Cartaccia nel cestino");
    }
    function policeWithin(me, R) {
      return ((ctx.traffic && ctx.traffic.vehicles) || []).some((v) => v.kind === "polizia" && Math.hypot(v.x - me.x, v.y - me.y) < R);
    }

    // --- Panchine ---------------------------------------------------------------
    function sitDown(b) {
      if (foot.setMode) foot.setMode("seduto");
      foot.place(b.x, b.y, b.heading || 0);
      seat = { bench: b, t: 0 };
      b.taken = true;
      watchCount = 0;
      stat("sits", 1);
      did("siediti");
      flash("Seduto: F per alzarsi, O per il taccuino (mangia, leggi...)");
    }
    function standUp() {
      if (!seat) return;
      const b = seat.bench;
      b.taken = false;
      const h = b.heading || 0;
      foot.place(b.x + Math.sin(h) * 0.8, b.y + Math.cos(h) * 0.8, h);
      seat = null;
      foot.setMode("cammina");
      closePanel();
    }
    function updateSeat(dt, me) {
      seat.t += dt;
      if (foot.stamina >= 0.999 && seat.t > 2) did("riposa");
      // passanti che passano davanti
      for (const p of (ctx.traffic && ctx.traffic.peds) || []) {
        if (!p || watched.has(p) || !isFinite(p.x)) continue;
        if (Math.hypot(p.x - me.x, p.y - me.y) < 9) {
          watched.add(p);
          watchCount++;
          if (watchCount === 10) did("osserva");
        }
      }
      const el = world ? world.sunElevation : undefined;
      if (typeof el === "number" && el > -0.06 && el < 0.1 && seat.t > 5) did("tramonto");
    }

    // --- Zaino: mangiare, bere, leggere ----------------------------------------
    function useItem(g) {
      const G = GOODS[g];
      if (!inv(g)) return;
      if (G.crumbs && g !== "focaccia" && g !== "pane") {
        if (throwCrumbs(foot.pos)) invAdd(g, -1);
      } else if (g === "pane" || g === "focaccia") {
        // pane e focaccia: si mangiano o si sbriciolano ai piccioni
        openPanel({ title: G.name, lines: [], opts: [{ label: "Mangiala", fn: () => eat(g) }, { label: "Sbriciolala ai piccioni", fn: () => { if (throwCrumbs(foot.pos)) invAdd(g, -1); closePanel(); } }] });
        return;
      } else if (G.food) eat(g);
      else if (G.drink) {
        invAdd(g, -1);
        foot.stamina = foot.stamina + G.drink;
        flash("Acqua: fiato ripreso");
      } else if (g === "giornale") readPaper();
      else if (g === "cartina") {
        invAdd(g, -1);
        revealUntil = clock + 180;
        flash("Cartina aperta: per 3 minuti negozi e oggetti in minimappa");
      } else if (g === "fiori") {
        const ped = nearestPed(foot.pos, 3);
        if (ped) giveFlowers(ped.p);
        else flash("Avvicinati a un passante per regalare i fiori");
      } else flash(`${G.name}: tienilo per quando serve`);
      backpack();
    }
    function eat(g) {
      invAdd(g, -1);
      foot.stamina = 1;
      if (seat) did("mangia");
      flash(seat ? `Mangiato con calma: ${GOODS[g].name}` : `Mangiato in piedi: ${GOODS[g].name}`);
      backpack();
    }
    function readPaper() {
      invAdd("giornale", -1);
      const lines = [];
      const w = world ? world.weather : "sereno";
      lines.push(`Meteo: ${w === "sereno" ? "bel tempo" : w}.`);
      const wanted = ctx.traffic ? ctx.traffic.wanted : 0;
      lines.push(wanted > 0 ? `Cronaca: la polizia cerca qualcuno in zona (${wanted} stelle).` : "Cronaca: giornata tranquilla in città.");
      lines.push(`Cartoline raccolte da chi legge: ${Object.keys((C.data && C.data.postcards) || {}).length}.`);
      lines.push(`Posti conosciuti a piedi: ${Object.keys(store.known).length}.`);
      if (seat) did("leggi");
      C.addXp(10, "giornale");
      openPanel({ title: "Il giornale", lines, opts: [] });
    }
    function backpack() {
      const ids = Object.keys(store.inv).filter((k) => store.inv[k] > 0);
      const names = { chiavi: "chiavi perse", portafoglio: "portafoglio smarrito", cartaccia: "cartacce", bottiglia: "bottiglie", tanica: "tanica piena" };
      const opts = ids.filter((k) => GOODS[k] && k !== "tanica" && k !== "biglietto").map((k) => ({ label: `${GOODS[k].name} ×${store.inv[k]}`, fn: () => useItem(k) }));
      const lines = ids.filter((k) => !GOODS[k] || k === "tanica" || k === "biglietto").map((k) => `${names[k] || GOODS[k].name} ×${store.inv[k]}`);
      if (!ids.length) lines.push("Lo zaino è vuoto: compra qualcosa nei negozi (F davanti all'ingresso).");
      openPanel({ title: "Zaino", lines, opts, page: "zaino" });
    }

    // --- Passanti ---------------------------------------------------------------
    function pedMenu(p) {
      const opts = [{ label: "Fai due chiacchiere", fn: () => chat(p) }];
      if (inv("fiori")) opts.push({ label: "Regala i fiori", fn: () => giveFlowers(p) });
      if (job && job.type === "volantini") opts.push({ label: "Dai un volantino", fn: () => job.give(p) });
      openPanel({ title: "Un passante", lines: [], opts });
    }
    function chat(p) {
      const me = foot.pos;
      const lines = [];
      if (!talked.has(p)) {
        talked.add(p);
        did("chiacchiere");
      }
      const items = activeItems(me.x, me.y, 180).filter((it) => !it.taken);
      if (items.length && Math.random() < 0.75) {
        items.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y));
        const it = items[0];
        const what = { moneta: "una moneta", adesivo: "un adesivo", cartaccia: "una cartaccia", bottiglia: "una bottiglia", chiavi: "delle chiavi", portafoglio: "un portafoglio", quadrifoglio: "un quadrifoglio" }[it.type];
        lines.push(`«Ho visto ${what} per terra, verso ${dirName(it.x - me.x, it.y - me.y)}, a circa ${distText(Math.hypot(it.x - me.x, it.y - me.y))}.»`);
      } else {
        const w = world ? world.weather : "sereno";
        lines.push(w === "pioggia" ? "«Che pioggia oggi, eh?»" : w === "neve" ? "«Con questa neve si scivola!»" : w === "nebbia" ? "«Non si vede a un palmo dal naso.»" : "«Bella giornata per camminare.»");
      }
      openPanel({ title: "Due chiacchiere", lines, opts: [] });
    }
    function giveFlowers(p) {
      invAdd("fiori", -1);
      stat("helps", 1);
      did("regalafiori");
      C.addXp(30, "fiori");
      if (p) talked.add(p);
      toast("Fiori regalati: un sorriso e +30 punti esperienza");
      closePanel();
    }
    function maybeRequest(dt, me) {
      if (request) {
        request.t -= dt;
        if (request.t <= 0 || Math.hypot(request.ped.x - me.x, request.ped.y - me.y) > 12) {
          request = null;
          if (panel && panel.page === "richiesta") closePanel();
        }
        return;
      }
      if (panel || job || ride || bike || seat || hide || foot.mode !== "cammina") return;
      requestT -= dt;
      if (requestT > 0) return;
      requestT = 70 + Math.random() * 80;
      const ped = nearestPed(me, 6);
      if (!ped) return;
      const target = knownWithin(me.x, me.y, 50, 450, (e) => !!e.cat || PANORAMA.has(e.maki));
      if (!target.length) return;
      const t = target[Math.floor(Math.random() * Math.min(6, target.length))];
      request = { ped: ped.p, target: t, t: 30 };
      flash(`Un passante ti chiede la strada (${missionOn() ? "U" : "F"})`);
    }
    function showRequest() {
      if (!request) return;
      const r = request;
      const answer = (k) => {
        const me = foot.pos;
        const a = Math.atan2(r.target.x - me.x, r.target.y - me.y) - me.heading;
        const rel = Math.atan2(Math.sin(a), Math.cos(a));
        const q = Math.abs(rel) < Math.PI / 4 ? 1 : Math.abs(rel) > (3 * Math.PI) / 4 ? 3 : rel > 0 ? 2 : 4;
        request = null;
        closePanel();
        if (k === q) {
          earn(3, "indicazioni");
          C.addXp(20, "indicazioni");
          stat("helps", 1);
          did("indicazioni");
          toast(`«Grazie mille!» Indicazione giusta: +${eur(3)}`);
        } else flash("«Grazie...» (ma non era di là)");
      };
      openPanel({
        title: "Un passante chiede",
        page: "richiesta",
        lines: [`«Scusi, per ${r.target.name}?»`, "Guarda la minimappa e indica la direzione:"],
        opts: [{ label: "Sempre dritto, davanti a te", fn: () => answer(1) }, { label: "Di là, a destra", fn: () => answer(2) }, { label: "Indietro, alle tue spalle", fn: () => answer(3) }, { label: "Di là, a sinistra", fn: () => answer(4) }],
      });
    }

    // --- Trasporti --------------------------------------------------------------
    function board(v) {
      foot.setMode("passeggero");
      ride = {
        v,
        dist: 0,
        last: { x: v.x, y: v.y },
        checkT: 20 + Math.random() * 40,
        ticket: false,
        label() {
          return `A bordo ${v.kind === "tram" ? "del tram" : "dell'autobus"} · ${distText(this.dist)} · F per scendere quando è fermo`;
        },
      };
      if (inv("biglietto")) {
        invAdd("biglietto", -1);
        ride.ticket = true;
        did("oblitera");
        flash("Biglietto obliterato");
      } else flash("Senza biglietto: attento al controllore");
      stat("rides", 1);
      did(v.kind === "tram" ? "tram" : "autobus");
    }
    function updateRide(dt) {
      const v = ride.v;
      const vehicles = (ctx.traffic && ctx.traffic.vehicles) || [];
      if (!vehicles.includes(v) || !isFinite(v.x)) {
        // il mezzo è finito al capolinea: si scende dove si era
        getOff(true);
        return;
      }
      ride.dist += Math.min(20, Math.hypot(v.x - ride.last.x, v.y - ride.last.y));
      ride.last = { x: v.x, y: v.y };
      foot.place(v.x, v.y, Math.atan2(v.hx || 0, v.hy || 1));
      ride.checkT -= dt;
      if (ride.checkT <= 0 && !ride.checked) {
        ride.checked = true;
        if (!ride.ticket && Math.random() < 0.25) {
          C.fine(10, "controllore");
          toast("Il controllore: senza biglietto, multa di 10 € (soldi del gioco)");
        } else if (ride.ticket) flash("Il controllore guarda il biglietto: tutto a posto");
      }
    }
    function getOff(forced) {
      if (!ride) return;
      const v = ride.v;
      const hx = v.hx || 0;
      const hy = v.hy || 1;
      const w = (v.width || 2.5) / 2;
      let spot = null;
      // si scende dal lato destro (marciapiede), altrimenti dall'altro
      for (const side of [1, -1]) {
        for (const off of [1.6, 2.4, 3.4]) {
          const x = v.x + hy * (w + off) * side;
          const y = v.y - hx * (w + off) * side;
          if (!inBuilding(x, y)) {
            spot = { x, y };
            break;
          }
        }
        if (spot) break;
      }
      if (!spot) spot = { x: v.x + hy * (w + 1.6), y: v.y - hx * (w + 1.6) };
      foot.setMode("cammina");
      foot.place(spot.x, spot.y, Math.atan2(hx, hy));
      if (ride.dist >= 200) did("scendi");
      flash(forced ? "Capolinea: si scende" : `Sceso dopo ${distText(ride.dist)}`);
      ride = null;
    }
    function rentBike() {
      if (!pay(1)) return;
      bike = { t: 0, m: 0 };
      foot.setMode("bici");
      did("noleggia");
      flash("Bici sbloccata: W pedala, Maiuscole più forte, F a una rastrelliera per riconsegnarla");
    }
    function returnBike(atRack) {
      if (!bike) return;
      const cost = atRack ? Math.ceil(bike.t / 60) * 0.2 : 5;
      C.fine(cost, "bici");
      if (atRack) did("riconsegna");
      flash(atRack ? `Bici riconsegnata: ${eur(cost)} per ${Math.max(1, Math.ceil(bike.t / 60))} min` : `Bici lasciata qui: ${eur(5)} per il recupero`);
      bike = null;
      foot.setMode("cammina");
      closePanel();
    }
    function transportMenu() {
      const opts = [];
      opts.push({ label: taxiCall ? "Taxi già chiamato" : "Fischia per chiamare un taxi", fn: whistleTaxi });
      opts.push({ label: `Fatti portare qui l'auto (${eur(15)})`, fn: callCar, off: !ctx.bringCar });
      const car = ctx.car;
      const me = foot.pos;
      const lines = [];
      if (car) {
        const d = Math.hypot(car.x - me.x, car.y - me.y);
        lines.push(`La tua auto: ${distText(d)} verso ${dirName(car.x - me.x, car.y - me.y)}`);
      }
      lines.push(inv("biglietto") ? `Biglietti: ${inv("biglietto")}` : "Nessun biglietto (si comprano al bar, all'edicola o in negozio)");
      lines.push("Autobus e tram: avvicinati a uno fermo e premi F");
      openPanel({ title: "Trasporti", lines, opts });
    }
    function whistleTaxi() {
      if (taxiCall) return;
      const me = foot.pos;
      const road = nearestDrivable(me.x, me.y, 18);
      if (!road) {
        flash("Avvicinati a una strada per fischiare a un taxi");
        return;
      }
      foot.gesture({ cheer: true }, 1.5);
      taxiCall = { t: 12 + Math.random() * 14, road };
      did("fischia");
      flash("Hai fischiato: un taxi arriva tra poco");
      closePanel();
    }
    function taxiMenu() {
      const me = foot.pos;
      const dests = knownWithin(me.x, me.y, 250, 1500, (e) => !!e.spot).slice(0, 40);
      // posti diversi e sparsi: uno ogni tanto della lista
      const pickList = [];
      for (let i = 0; i < dests.length && pickList.length < 7; i += Math.max(1, Math.floor(dests.length / 7))) pickList.push(dests[i]);
      if (!pickList.length) {
        flash("Il tassista non conosce posti più lontani: cammina un po' per scoprirne");
        taxiCall = null;
        closePanel();
        return;
      }
      const opts = pickList.map((e) => {
        const fare = 3.5 + (e.d * 1.3 * 1.25) / 1000;
        return { label: `${e.name} · ${distText(e.d)} · ${eur(fare)}`, fn: () => takeTaxi(e, fare) };
      });
      opts.push({ label: "Lascia perdere", fn: () => { taxiCall = null; closePanel(); } });
      openPanel({ title: "Taxi: dove andiamo?", lines: ["Prezzo stimato (soldi del gioco)"], opts });
    }
    function takeTaxi(e, fare) {
      if (!pay(fare)) return;
      taxiCall = null;
      closePanel();
      const go = () => {
        const s = e.spot || { x: e.x, y: e.y };
        foot.place(s.x, s.y, Math.atan2(e.x - s.x, e.y - s.y));
        if (foot.snapCamera) foot.snapCamera();
        fadeGrace = 1.5;
        did("taxi");
        toast(`Arrivato in taxi: ${e.name}`);
      };
      if (ctx.fade) ctx.fade(go);
      else go();
    }
    function callCar() {
      if (!ctx.bringCar) {
        flash("Non disponibile");
        return;
      }
      const me = foot.pos;
      const road = nearestDrivable(me.x, me.y, 25);
      if (!road) {
        flash("Avvicinati a una strada percorribile");
        return;
      }
      // sulla corsia di destra, nel verso della strada
      const off = road.oneway ? 0 : Math.min(road.hw * 0.5, 1.75);
      const x = road.x + road.dy * off;
      const y = road.y - road.dx * off;
      if (!pay(15)) return;
      closePanel();
      const go = () => {
        ctx.bringCar(x, y, Math.atan2(road.dx, road.dy));
        did("portaauto");
        toast("L'auto è qui (servizio di consegna: 15 €)");
      };
      if (ctx.fade) ctx.fade(go);
      else go();
    }
    function pourFuel() {
      if (!inv("tanica")) return;
      if (ctx.fuelOn && !ctx.fuelOn()) {
        flash("Il consumo di benzina è spento nelle impostazioni");
      }
      const tank = C.tankLiters ? C.tankLiters(ctx.carModel ? ctx.carModel() : "utilitaria") : 40;
      C.fuel = Math.min(1, C.fuel + 10 / tank);
      invAdd("tanica", -1);
      if (carry && carry.dist >= 50) did("portatanica");
      carry = null;
      foot.setSpeedMul(job && job.fragile ? 0.9 : 1);
      did("versa");
      toast(`10 L nel serbatoio (${Math.round(C.fuel * 100)}%)`);
    }
    function loadShopping() {
      spesa.loaded = true;
      did("bagagliaio");
      C.addXp(60, "spesa");
      earn(4, "spesa");
      toast(`Spesa nel bagagliaio: +60 punti e un buono di ${eur(4)}`);
      spesa = null;
    }

    // --- Nascondersi e vista dall'alto ------------------------------------------
    function hideIn(door) {
      foot.setMode("nascosto");
      hide = { t: 0, wanted0: ctx.traffic ? ctx.traffic.wanted : 0, safeT: 0 };
      did("portone");
      flash(hide.wanted0 > 0 ? "Nel portone: resta qui finché le pattuglie si allontanano" : "Nel portone (F per uscire)");
    }
    function unhide() {
      hide = null;
      foot.setMode("cammina");
    }
    function updateHide(dt, me) {
      hide.t += dt;
      const w = ctx.traffic ? ctx.traffic.wanted : 0;
      if (hide.wanted0 > 0) {
        if (w === 0) {
          did("semina");
          toast("Hanno perso le tue tracce");
          hide.wanted0 = 0;
          return;
        }
        if (policeWithin(me, 60)) hide.safeT = 0;
        else hide.safeT += dt;
        if (hide.safeT >= 8) {
          ctx.traffic.setWanted(0);
        }
      }
    }
    function lookFromAbove(pano) {
      foot.setCamera("alto");
      foot.gesture({ wait: true }, 12);
      lookout = { t: 12 };
      did("alto");
      const me = foot.pos;
      const found = activeItems(me.x, me.y, 220).filter((it) => !it.taken);
      revealUntil = clock + 90;
      if (found.length) {
        did("scopri");
        flash(`Dall'alto: ${found.length} oggetti da trovare segnati in minimappa`);
      } else flash(`Dall'alto da ${pano.name}: niente da trovare qui intorno`);
    }
    function selfie(p) {
      const k = postcardKey(p);
      foot.gesture({ phone: true }, 2.5);
      const night = !!(world && world.night);
      const k2 = night ? k + "|notte" : k;
      if (store.selfies[k2]) {
        flash("Un altro selfie: già nell'album");
        return;
      }
      store.selfies[k2] = Date.now();
      stat("selfies", 1);
      did("selfie");
      if (night) did("selfienotte");
      C.addXp(25, "selfie");
      toast(`Selfie con ${p.name}${night ? " (di notte)" : ""}: +25 punti`);
    }

    // --- Attività (una alla volta) ----------------------------------------------
    function marker(x, y) {
      return addVisual({ root: makeRing(), x, y, h: 0, always: false });
    }
    function endJob(ok, text) {
      if (!job) return;
      if (job.vis) for (const v of job.vis) dropVisual(v);
      const fragile = job.fragile;
      job = null;
      if (fragile) foot.setSpeedMul(carry ? 0.8 : 1);
      if (text) (ok ? toast : flash)(text);
    }
    function trainDay() {
      const d = today();
      if (!store.trainDays.includes(d)) store.trainDays.push(d);
      if (store.trainDays.length > 30) store.trainDays.shift();
      if (store.trainDays.length >= 3) did("tregiorni");
      dirty = true;
    }
    // corsa verso uno o più traguardi
    function startRace(stages) {
      if (job) endJob(false, "Attività precedente abbandonata");
      const me = foot.pos;
      const cands = knownWithin(me.x, me.y, 100, 320, (e) => !!e.spot);
      if (cands.length < stages) {
        flash("Pochi posti conosciuti qui: cammina un po' e riprova");
        return;
      }
      const goals = [];
      let from = { x: me.x, y: me.y };
      let total = 0;
      const pool = cands.slice();
      for (let s = 0; s < stages; s++) {
        pool.sort((a, b) => Math.abs(Math.hypot(a.x - from.x, a.y - from.y) - 180) - Math.abs(Math.hypot(b.x - from.x, b.y - from.y) - 180));
        const e = pool.shift();
        if (!e) break;
        const g = goalOf(e);
        total += Math.hypot(g.x - from.x, g.y - from.y);
        goals.push({ name: e.name, key: e.key, x: g.x, y: g.y });
        from = g;
      }
      if (goals.length < stages) return;
      const limit = Math.round((total * 1.45) / 4.4 + 12);
      const key = `corsa:${stages}:${goals.map((g) => g.key).join(">")}`;
      job = {
        type: stages > 1 ? "tappe" : "corsa",
        goals,
        i: 0,
        t: -3,
        limit,
        key,
        vis: [marker(goals[0].x, goals[0].y)],
        label() {
          if (this.t < 0) return `Pronti... ${Math.ceil(-this.t)}`;
          const g = this.goals[this.i];
          const d = Math.hypot(g.x - foot.pos.x, g.y - foot.pos.y);
          return `Corsa${stages > 1 ? ` ${this.i + 1}/${stages}` : ""}: ${g.name} · ${distText(d)} ${dirName(g.x - foot.pos.x, g.y - foot.pos.y)} · ${Math.max(0, Math.ceil(this.limit - this.t))} s`;
        },
        update(dt, me) {
          const was = this.t;
          this.t += dt;
          if (was < 0 && this.t >= 0) flash("Via!");
          if (this.t < 0) return;
          if (this.t > this.limit) return endJob(false, "Tempo scaduto: corsa persa");
          const g = this.goals[this.i];
          if (Math.hypot(g.x - me.x, g.y - me.y) < 4) {
            this.i++;
            dropVisual(this.vis.pop());
            if (this.i < this.goals.length) {
              this.vis.push(marker(this.goals[this.i].x, this.goals[this.i].y));
              flash(`Traguardo ${this.i}/${stages}`);
              return;
            }
            const secs = Math.round(this.t * 10) / 10;
            const prev = store.best[this.key];
            if (!prev || secs < prev) store.best[this.key] = secs;
            dirty = true;
            stat("races", 1);
            did(stages > 1 ? "tappe" : "corsa");
            if (prev && secs < prev) did("record");
            if (world && world.night) did("corsanotte");
            const prize = Math.round(3 + total / 60);
            earn(prize, "corsa");
            C.addXp(40 + stages * 10, "corsa");
            trainDay();
            endJob(true, `Arrivato in ${secs.toFixed(1).replace(".", ",")} s${prev ? (secs < prev ? " · nuovo record!" : ` · record ${String(prev).replace(".", ",")} s`) : ""} · +${eur(prize)}`);
          }
        },
        dots() {
          const g = this.goals[this.i];
          return g ? [{ x: g.x, y: g.y, color: "#ffd23f", r: 4.5, edge: true }] : [];
        },
      };
      closePanel();
      flash(`Corsa: arriva entro ${limit} s`);
    }
    function startLoop() {
      if (job) endJob(false, "Attività precedente abbandonata");
      const me = foot.pos;
      const pts = [];
      for (let k = 0; k < 4; k++) {
        const a = foot.pos.heading + (k * Math.PI) / 2;
        let s = null;
        for (const r of [80, 60, 100]) {
          s = sidewalkSpot(me.x + Math.sin(a) * r, me.y + Math.cos(a) * r, 35);
          if (s) break;
        }
        if (!s) {
          flash("Qui non c'è un giro adatto: prova vicino a più strade");
          return;
        }
        pts.push(s);
      }
      pts.push({ x: me.x, y: me.y });
      job = {
        type: "anello",
        pts,
        i: 0,
        t: 0,
        vis: [marker(pts[0].x, pts[0].y)],
        label() {
          const g = this.pts[this.i];
          return `Giro di jogging ${this.i + 1}/5 · ${distText(Math.hypot(g.x - foot.pos.x, g.y - foot.pos.y))} · ${Math.floor(this.t)} s`;
        },
        update(dt, me) {
          this.t += dt;
          if (this.t > 600) return endJob(false, "Giro di jogging abbandonato");
          const g = this.pts[this.i];
          if (Math.hypot(g.x - me.x, g.y - me.y) < 4) {
            this.i++;
            dropVisual(this.vis.pop());
            if (this.i >= this.pts.length) {
              did("anello");
              trainDay();
              C.addXp(70, "allenamento");
              return endJob(true, `Giro di jogging finito in ${Math.round(this.t)} s: +70 punti`);
            }
            this.vis.push(marker(this.pts[this.i].x, this.pts[this.i].y));
          }
        },
        dots() {
          const g = this.pts[this.i];
          return g ? [{ x: g.x, y: g.y, color: "#ffd23f", r: 4.5, edge: true }] : [];
        },
      };
      closePanel();
      flash("Giro di jogging: 4 punti intorno e ritorno qui");
    }
    function startSprints() {
      if (job) endJob(false, "Attività precedente abbandonata");
      job = {
        type: "ripetute",
        n: 0,
        cur: 0,
        t: 0,
        label() {
          return `Ripetute ${this.n}/5 · scatto attuale ${Math.round(Math.max(0, this.cur))}/50 m · ${Math.max(0, Math.ceil(300 - this.t))} s`;
        },
        update(dt, me, dRun) {
          this.t += dt;
          if (this.t > 300) return endJob(false, "Ripetute: tempo finito");
          if (foot.running && dRun > 0) this.cur += dRun;
          else if (!foot.running) this.cur = 0;
          if (this.cur >= 50 && foot.running) {
            this.n++;
            this.cur = -9999; // aspetta di fermarsi
            flash(`Scatto ${this.n}/5: rallenta e riparti`);
          }
          if (this.n >= 5) {
            did("ripetute");
            trainDay();
            C.addXp(60, "allenamento");
            endJob(true, "Ripetute finite: +60 punti");
          }
        },
        dots: () => [],
      };
      closePanel();
      flash("Ripetute: 5 scatti da 50 m (Maiuscole), tra uno e l'altro rallenta");
    }
    function startJumps() {
      if (job) endJob(false, "Attività precedente abbandonata");
      job = {
        type: "salti",
        n0: foot.jumps,
        t: 0,
        label() {
          return `Salti ${foot.jumps - this.n0}/10 · ${Math.max(0, Math.ceil(30 - this.t))} s (Spazio)`;
        },
        update(dt) {
          this.t += dt;
          if (foot.jumps - this.n0 >= 10) {
            did("dieci");
            trainDay();
            C.addXp(40, "allenamento");
            return endJob(true, `10 salti in ${Math.round(this.t)} s`);
          }
          if (this.t > 30) endJob(false, "Salti: tempo finito");
        },
        dots: () => [],
      };
      closePanel();
    }
    function startDelivery(kind) {
      if (job) endJob(false, "Attività precedente abbandonata");
      const me = foot.pos;
      const shops = knownWithin(me.x, me.y, 0, 200, (e) => (kind === "pizza" ? e.cat === "ristorante" || e.cat === "bar" : !!e.cat) && !!e.spot);
      if (!shops.length) {
        flash("Nessun negozio conosciuto qui vicino da cui partire");
        return;
      }
      const from = shops[0];
      const fg = goalOf(from);
      const dests = knownWithin(fg.x, fg.y, 120, 450, (e) => e.key !== from.key && !!e.spot);
      if (!dests.length) {
        flash("Nessun indirizzo conosciuto abbastanza lontano: cammina un po' e riprova");
        return;
      }
      const to = dests[Math.floor(Math.random() * Math.min(5, dests.length))];
      const tg = goalOf(to);
      const dist = Math.hypot(tg.x - fg.x, tg.y - fg.y);
      const fragile = kind === "fragile";
      job = {
        type: "consegna",
        kind,
        fragile,
        stage: 0,
        from: { name: from.name, x: fg.x, y: fg.y },
        to: { name: to.name, x: tg.x, y: tg.y },
        t: 0,
        limit: kind === "pizza" ? Math.round((dist * 1.4) / 3.2 + 25) : 0,
        bumps: 0,
        vis: [marker(fg.x, fg.y)],
        label() {
          const g = this.stage ? this.to : this.from;
          const what = kind === "pizza" ? "pizza" : fragile ? "pacco fragile" : "pacco";
          const time = this.stage && this.limit ? ` · ${Math.max(0, Math.ceil(this.limit - this.t))} s` : "";
          return `${this.stage ? "Consegna" : "Ritira"} ${what}: ${g.name} · ${distText(Math.hypot(g.x - foot.pos.x, g.y - foot.pos.y))} ${dirName(g.x - foot.pos.x, g.y - foot.pos.y)}${time}`;
        },
        update(dt, me, dRun, jumped) {
          if (this.stage === 1) {
            this.t += dt;
            if (fragile && (jumped || (foot.running && (this.bumps += dt) > 3))) {
              store.streakDeliveries = 0;
              return endJob(false, "Il pacco fragile si è rotto: niente corse e niente salti");
            }
          }
          const g = this.stage ? this.to : this.from;
          if (Math.hypot(g.x - me.x, g.y - me.y) > 4.5) return;
          dropVisual(this.vis.pop());
          if (!this.stage) {
            this.stage = 1;
            if (fragile) foot.setSpeedMul(0.9);
            this.vis.push(marker(this.to.x, this.to.y));
            flash(kind === "pizza" ? `Pizza presa: corri, si raffredda! ${this.limit} s` : fragile ? "Pacco fragile: cammina, non correre e non saltare" : "Pacco preso");
            return;
          }
          const hot = !this.limit || this.t <= this.limit;
          const pay0 = 5 + Math.round(dist / 50) + (fragile ? 4 : 0) + (kind === "pizza" && hot ? 3 : 0);
          earn(pay0, "consegna");
          C.addXp(50, "consegna");
          stat("deliveries", 1);
          if (kind === "pizza") {
            if (hot) did("pizza");
          } else if (fragile) did("fragile");
          else did("pacco");
          if (hot) {
            store.streakDeliveries = (store.streakDeliveries || 0) + 1;
            if (store.streakDeliveries >= 3) did("tredifila");
          } else store.streakDeliveries = 0;
          dirty = true;
          endJob(true, `Consegnato a ${this.to.name}: +${eur(pay0)}${kind === "pizza" ? (hot ? " (ancora calda, con mancia)" : " (fredda, niente mancia)") : ""}`);
        },
        dots() {
          const g = this.stage ? this.to : this.from;
          return [{ x: g.x, y: g.y, color: "#ffd23f", r: 4.5, edge: true }];
        },
      };
      closePanel();
      flash(`Vai a ritirare da ${from.name}`);
    }
    function startHunt() {
      if (job) endJob(false, "Attività precedente abbandonata");
      const me = foot.pos;
      const cands = knownWithin(me.x, me.y, 60, 600, (e) => !!e.spot);
      if (cands.length < 4) {
        flash("Per la caccia servono almeno 4 posti conosciuti: cammina un po'");
        return;
      }
      const rnd = Math.random;
      const steps = [];
      let from = { x: me.x, y: me.y };
      const pool = cands.slice();
      for (let s = 0; s < 3 && pool.length; s++) {
        pool.sort((a, b) => Math.abs(Math.hypot(a.x - from.x, a.y - from.y) - 140) - Math.abs(Math.hypot(b.x - from.x, b.y - from.y) - 140));
        const e = pool.splice(Math.floor(rnd() * Math.min(3, pool.length)), 1)[0];
        steps.push({ name: e.name, x: goalOf(e).x, y: goalOf(e).y, cat: e.cat });
        from = goalOf(e);
      }
      const last = steps[steps.length - 1];
      const chest = sidewalkSpot(last.x, last.y, 40) || { x: last.x, y: last.y };
      job = {
        type: "caccia",
        steps,
        chest,
        i: 0,
        t: 0,
        vis: [],
        clue() {
          if (this.i >= this.steps.length) return `Il forziere è sul marciapiede qui vicino, verso ${dirName(this.chest.x - foot.pos.x, this.chest.y - foot.pos.y)}`;
          const s = this.steps[this.i];
          return `Indizio ${this.i + 1}/3: ${s.cat ? `un posto (${(SHOPS[s.cat] || SHOPS.negozio).label.toLowerCase()})` : "un posto"} chiamato «${s.name}», verso ${dirName(s.x - foot.pos.x, s.y - foot.pos.y)}`;
        },
        label() {
          return `Caccia · ${Math.floor(this.t / 60)}:${String(Math.floor(this.t % 60)).padStart(2, "0")} · ${this.clue()}`;
        },
        update(dt, me) {
          this.t += dt;
          if (this.t > 1200) return endJob(false, "Caccia al tesoro abbandonata");
          // il forziere sta lì dall'inizio, ma nasce solo lontano dagli occhi
          const dc = Math.hypot(this.chest.x - me.x, this.chest.y - me.y);
          if (!this.vis.length && (dc >= SHOW_MIN || fadeGrace > 0)) this.vis.push(addVisual({ root: makeThing("forziere"), x: this.chest.x, y: this.chest.y, h: 0, heading: 0.4 }));
          if (this.i < this.steps.length) {
            const s = this.steps[this.i];
            if (Math.hypot(s.x - me.x, s.y - me.y) < 20) {
              this.i++;
              flash(this.i < this.steps.length ? "Indizio trovato!" : "Ultimo indizio: il forziere è qui intorno");
            }
            return;
          }
          const d = Math.hypot(this.chest.x - me.x, this.chest.y - me.y);
          if (d < 1.8) {
            did("forziere");
            if (this.t < 360) did("cacciaveloce");
            earn(30, "caccia al tesoro");
            C.addXp(100, "caccia al tesoro");
            endJob(true, `Forziere trovato in ${Math.floor(this.t / 60)} min: +${eur(30)} e +100 punti`);
          }
        },
        dots() {
          if (this.i < this.steps.length) return [];
          return [{ x: this.chest.x, y: this.chest.y, color: "#ffd23f", r: 3.5 }];
        },
      };
      did("caccia");
      closePanel();
      toast("Caccia al tesoro: segui gli indizi in basso a sinistra");
    }
    function startFlyers() {
      if (job) endJob(false, "Attività precedente abbandonata");
      job = {
        type: "volantini",
        left: 10,
        t: 0,
        label() {
          return `Volantini: ${this.left} da dare ai passanti (F vicino a un passante)`;
        },
        give(p) {
          if (flyered.has(p)) {
            flash("L'ha già preso");
            return;
          }
          flyered.add(p);
          this.left--;
          earn(0.5, "volantini");
          closePanel();
          if (this.left <= 0) {
            did("volantini");
            earn(3, "volantini");
            C.addXp(50, "volantini");
            endJob(true, `Volantini finiti: ${eur(8)} in tutto`);
          } else flash(`Volantino dato (+${eur(0.5)}), ne restano ${this.left}`);
        },
        update(dt) {
          this.t += dt;
          if (this.t > 900) endJob(false, "Volantinaggio finito: il negozio chiude");
        },
        interact(me) {
          const ped = nearestPed(me, 2.6);
          return ped ? { label: "Dai un volantino", fn: () => this.give(ped.p) } : null;
        },
        dots: () => [],
      };
      closePanel();
      flash("10 volantini da dare ai passanti: 0,50 € l'uno più 3 € alla fine");
    }
    function startTour() {
      if (job) endJob(false, "Attività precedente abbandonata");
      job = {
        type: "tour",
        seen: new Set(),
        t: 0,
        label() {
          return `Giro turistico: ${this.seen.size}/5 posti visitati (passaci accanto)`;
        },
        update(dt, me) {
          this.t += dt;
          for (const e of known.values()) {
            if (this.seen.has(e.key)) continue;
            if (Math.hypot(e.x - me.x, e.y - me.y) < 12) {
              this.seen.add(e.key);
              flash(`Visto: ${e.name} (${this.seen.size}/5)`);
            }
          }
          if (this.seen.size >= 5) {
            did("tour");
            C.addXp(60, "giro turistico");
            endJob(true, "Giro turistico finito: +60 punti");
          }
        },
        dots() {
          const me = foot.pos;
          return knownWithin(me.x, me.y, 12, 160).filter((e) => !this.seen.has(e.key)).slice(0, 6).map((e) => ({ x: e.x, y: e.y, color: "#ffd23f", r: 3 }));
        },
      };
      closePanel();
    }
    function startShopping() {
      const pool = ["pane", "latte", "frutta", "pasta", "acqua"];
      const list = [];
      while (list.length < 3) {
        const g = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
        list.push(g);
      }
      spesa = { list, got: new Set(), t: 480, done: false, loaded: false };
      did("lista");
      closePanel();
      toast(`Lista della spesa: ${list.map((g) => GOODS[g].name).join(", ")} (8 minuti)`);
    }

    // --- Taccuino (tasto O) ---------------------------------------------------
    function notebook() {
      openPanel({
        title: `Taccuino a piedi · ${doneCount()}/100`,
        page: "taccuino",
        lines: [],
        opts: [
          { label: "Attività (corse, consegne, caccia...)", fn: activitiesMenu },
          { label: "Gesti", fn: gesturesMenu },
          { label: "Zaino", fn: backpack },
          { label: "Trasporti e la tua auto", fn: transportMenu },
          { label: "Sfide del giorno", fn: dailyMenu },
          { label: "Ora e meteo", fn: weatherPage },
          { label: "Contapassi e album", fn: statsPage },
          { label: "Le 100 cose da fare", fn: () => thingsPage(0) },
        ],
      });
    }
    function activitiesMenu() {
      const busy = job ? [{ label: `Abbandona l'attività in corso`, fn: () => { endJob(false, "Attività abbandonata"); closePanel(); } }] : [];
      openPanel({
        title: "Attività",
        lines: job ? ["C'è già un'attività in corso."] : [],
        opts: busy.length ? busy : [
          { label: "Corsa a tempo verso un posto", fn: () => startRace(1) },
          { label: "Corsa a tappe (3 traguardi)", fn: () => startRace(3) },
          { label: "Consegna un pacco", fn: () => startDelivery("pacco") },
          { label: "Consegna una pizza calda", fn: () => startDelivery("pizza") },
          { label: "Consegna un pacco fragile", fn: () => startDelivery("fragile") },
          { label: "Caccia al tesoro", fn: startHunt },
          { label: spesa ? "Lista della spesa (già in corso)" : "Lista della spesa", fn: spesa ? () => flash("Hai già una lista") : startShopping },
          { label: "Allenamento: anello, ripetute, salti", fn: trainingMenu },
          { label: "Volantini o giro turistico", fn: () => openPanel({ title: "Altro", lines: [], opts: [{ label: "Volantinaggio (10 volantini)", fn: startFlyers }, { label: "Giro turistico di 5 posti", fn: startTour }] }) },
        ],
      });
    }
    function trainingMenu() {
      openPanel({ title: "Allenamento", lines: [], opts: [{ label: "Giro di jogging ad anello", fn: startLoop }, { label: "Ripetute: 5 scatti da 50 m", fn: startSprints }, { label: "10 salti in 30 secondi", fn: startJumps }] });
    }
    function gesturesMenu() {
      const g = (id, st, s, text) => () => {
        if (!foot.gesture(st, s)) {
          flash("Prima alzati o scendi");
          return;
        }
        did(id);
        if (text) flash(text());
        closePanel();
      };
      openPanel({
        title: "Gesti",
        lines: [],
        opts: [
          { label: "Saluta", fn: g("saluta", { cheer: true }, 1.6) },
          { label: "Esulta", fn: g("esulta", { cheer: true }, 3.5, () => "Evviva!") },
          { label: "Telefona", fn: g("telefona", { phone: true }, 6, () => ["«Sì, arrivo tra poco.»", "«Ti richiamo, sto camminando.»", "«Ho trovato parcheggio, ci vediamo lì.»"][Math.floor(Math.random() * 3)]) },
          { label: "Guarda l'orologio", fn: g("orologio", { wait: true }, 3, () => `Sono le ${hourText()}`) },
          {
            label: "Stretching",
            fn: () => {
              if (!foot.gesture({}, 8)) return flash("Prima alzati o scendi");
              foot.setRegen(2);
              regenT = 60;
              did("stretching");
              flash("Stretching: per un minuto il fiato torna il doppio più in fretta");
              closePanel();
            },
          },
        ],
      });
    }
    function hourText() {
      const h = world && world.hour ? Number(world.hour()) : new Date().getHours() + new Date().getMinutes() / 60;
      if (!isFinite(h)) return "--:--";
      const hh = Math.floor(((h % 24) + 24) % 24);
      const mm = Math.floor((h - Math.floor(h)) * 60);
      return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    }
    function weatherPage() {
      const w = world ? world.weather : "sereno";
      const lines = [`Ora: ${hourText()}${world && world.night ? " (è buio)" : ""}`, `Tempo: ${w === "sereno" ? "sereno" : w}`];
      if (world && world.season && world.season.name) lines.push(`Stagione: ${world.season.name}`);
      did("meteo");
      openPanel({ title: "Ora e meteo", lines, opts: [] });
    }
    function statsPage() {
      const s = store.stats;
      const stickers = Object.keys(store.stickers);
      const lines = [
        `Passi in tutto: ${Math.round(s.steps).toLocaleString("it-IT")} · in questa uscita: ${Math.round(foot.odometer.steps - outingBase).toLocaleString("it-IT")}`,
        `A piedi: ${distText(s.walkM + s.runM)} (di corsa ${distText(s.runM)}) · in bici ${distText(s.bikeM)}`,
        `Calorie stimate: ${Math.round(s.walkM * 0.05 + s.runM * 0.08 + s.bikeM * 0.025)} kcal`,
        `Monete: ${s.coins} · selfie: ${s.selfies} · consegne: ${s.deliveries} · corse vinte: ${s.races}`,
        `Album adesivi ${stickers.length}/${STICKERS.length}: ${stickers.join(", ") || "vuoto"}`,
        `Posti conosciuti: ${Object.keys(store.known).length}`,
      ];
      openPanel({ title: "Contapassi e album", lines, opts: [] });
    }
    function thingsPage(page) {
      const per = 9;
      const from = page * per;
      const lines = THINGS.slice(from, from + per).map((t, i) => `${store.done[t[0]] ? "✓" : "·"} ${from + i + 1}. ${t[2]}`);
      const opts = [];
      if (from + per < THINGS.length) opts.push({ label: "Pagina dopo", fn: () => thingsPage(page + 1) });
      if (page > 0) opts.push({ label: "Pagina prima", fn: () => thingsPage(page - 1) });
      openPanel({ title: `Le 100 cose · ${doneCount()} fatte · pagina ${page + 1}/${Math.ceil(THINGS.length / per)}`, lines, opts });
    }
    // sfide del giorno: tre, scelte dalla data
    function dailyNow() {
      const d = today();
      if (!store.daily || store.daily.day !== d) {
        const rnd = seeded(hashStr(`sfide:${d}`));
        const picks = [];
        while (picks.length < 3) {
          const i = Math.floor(rnd() * DAILY.length);
          if (!picks.includes(i)) picks.push(i);
        }
        const prev = store.daily || {};
        store.daily = { day: d, picks, base: Object.assign({}, store.stats), done: [false, false, false], streak: prev.streak || 0, lastDay: prev.lastDay || "" };
        dirty = true;
      }
      return store.daily;
    }
    function dailyProgress(i) {
      const dl = dailyNow();
      const c = DAILY[dl.picks[i]];
      return Math.min(c.n, Math.floor((store.stats[c.key] || 0) - (dl.base[c.key] || 0)));
    }
    function checkDaily() {
      const dl = dailyNow();
      for (let i = 0; i < 3; i++) {
        if (dl.done[i]) continue;
        const c = DAILY[dl.picks[i]];
        if (dailyProgress(i) >= c.n) {
          dl.done[i] = true;
          dirty = true;
          earn(10, "sfida del giorno");
          C.addXp(50, "sfida del giorno");
          did("sfida");
          toast(`Sfida del giorno: ${c.text} · +${eur(10)}`);
          if (dl.lastDay !== dl.day) {
            dl.streak = dl.lastDay === yesterday() ? (dl.streak || 0) + 1 : 1;
            dl.lastDay = dl.day;
            if (dl.streak >= 2) did("serie");
          }
          if (dl.done.every(Boolean)) {
            earn(20, "sfide del giorno");
            did("tresfide");
            toast(`Tutte e tre le sfide di oggi: +${eur(20)}`);
          }
        }
      }
    }
    function dailyMenu() {
      const dl = dailyNow();
      const lines = dl.picks.map((p, i) => `${dl.done[i] ? "✓" : "·"} ${DAILY[p].text} (${dailyProgress(i)}/${DAILY[p].n})`);
      lines.push(`Giorni di fila: ${dl.streak || 0}`);
      openPanel({ title: "Sfide del giorno", lines, opts: [] });
    }

    // --- Ciclo --------------------------------------------------------------------
    function cancelOnCar() {
      if (job) endJob(false, "Attività a piedi annullata: sei in auto");
      if (ride) ride = null;
      if (bike) returnBike(false);
      if (seat) {
        seat.bench.taken = false;
        seat = null;
      }
      hide = null;
      lookout = null;
      taxiCall = null;
      request = null;
      if (panel) closePanel();
      renderHint("");
      for (const b of birds.slice()) b.state = b.state === "arriva" || b.state === "becca" ? "vola" : b.state;
      for (const b of birds) if (!b.vx) {
        b.vx = 3;
        b.vy = 3;
      }
    }
    function update(dt) {
      if (!(dt > 0) || !isFinite(dt)) return;
      dt = Math.min(dt, 0.25);
      clock += dt;
      cellBudget = 3;
      if (fadeGrace > 0) fadeGrace -= dt;
      knownAge += dt;
      if (knownAge > 2) {
        knownAge = 0;
        learnPois();
      }
      if (taxiCall && taxiCall.t > 0) {
        taxiCall.t -= dt;
        if (taxiCall.t <= 0 && foot.active) {
          flash("Il taxi è arrivato: F per scegliere dove andare");
          taxiMenu();
        }
      }
      if (spesa && !spesa.done && spesa.t > 0) spesa.t -= dt;
      if (regenT > 0) {
        regenT -= dt;
        if (regenT <= 0) foot.setRegen(1);
      }
      saveT += dt;
      if (dirty && saveT > 5) {
        saveT = 0;
        save();
      }
      if (!foot || !foot.active) {
        if (wasActive) cancelOnCar();
        wasActive = false;
        if (birds.length) updateBirds(dt, { x: 1e9, y: 1e9 });
        if (root && root.classList) root.classList.remove("on");
        return;
      }
      if (!wasActive) {
        lastOdo = Object.assign({}, foot.odometer);
        lastJumps = foot.jumps;
        outingBase = foot.odometer.steps;
        farFromCar = false;
        runStreak = 0;
        foot.setSpeedMul(inv("tanica") ? 0.8 : 1);
        fadeGrace = 0.5;
      }
      wasActive = true;
      const me = foot.pos;
      // contapassi
      const odo = foot.odometer;
      const dW = Math.max(0, odo.walk - lastOdo.walk);
      const dR = Math.max(0, odo.run - lastOdo.run);
      const dB = Math.max(0, odo.bike - lastOdo.bike);
      const dS = Math.max(0, odo.steps - lastOdo.steps);
      lastOdo = Object.assign({}, odo);
      const jumped = foot.jumps > lastJumps;
      if (jumped) {
        stat("jumps", foot.jumps - lastJumps);
        did("salta");
        // sopra un ostacolo basso?
        lastJumps = foot.jumps;
      }
      if (foot.airborne) {
        for (const o of obstaclesNear()) {
          if (Math.hypot(o.x - me.x, o.y - me.y) < o.r + 0.2) {
            if (LOW_KINDS.has(o.kind)) did("paletti");
            else if (HIGH_KINDS.has(o.kind)) did("ringhiere");
          }
        }
      }
      if (dW || dR || dB) {
        stat("walkM", dW);
        stat("runM", dR);
        stat("bikeM", dB);
        stat("steps", dS);
        if (odo.walk > 5) did("cammina");
        if (odo.run > 20) did("corri");
        if (odo.steps - outingBase >= 1000) did("mille");
        if (store.stats.steps >= 10000) did("diecimila");
        if (store.stats.walkM + store.stats.runM >= 5000) did("cinquekm");
        if (bike) {
          bike.m += dB;
          if (bike.m >= 500) did("pedala");
        }
        const w = world ? world.weather : "sereno";
        if ((w === "pioggia" || w === "neve") && !ride) {
          rainM += dW + dR;
          if (rainM >= 200) did("pioggia");
        } else rainM = 0;
        if (inGrass(me.x, me.y)) {
          grassM += dW + dR;
          if (grassM >= 200) did("parco");
        }
        if (world && world.night && !ride) {
          nightM += dW + dR;
          if (nightM >= 500) did("notte");
        }
        if (carry) carry.dist += dW + dR;
      }
      if (bike) bike.t += dt;
      // corsa continua
      if (foot.running) {
        runStreak += dR;
        stillRun = 0;
        if (runStreak >= 1000) did("chilometro");
      } else {
        stillRun += dt;
        if (stillRun > 3) runStreak = 0;
      }
      // fiato finito e ripreso
      if (foot.winded) wasWinded = true;
      if (wasWinded && foot.stamina >= 0.999) {
        did("fiato");
        wasWinded = false;
      }
      // lontani dall'auto e ritorno
      const car = ctx.car;
      if (car) {
        const dc = Math.hypot(car.x - me.x, car.y - me.y);
        if (dc > 300) farFromCar = true;
        if (farFromCar && dc < 3.8) {
          did("ritrova");
          farFromCar = false;
        }
      }
      // a secco: distributore trovato a piedi
      if (ctx.fuelOn && ctx.fuelOn() && C.fuel <= 0.02) {
        const f = nearestFuel(me);
        if (f && f.d < 15) did("secco");
      }
      // al riparo con la pioggia
      const w = world ? world.weather : "sereno";
      if ((w === "pioggia" || w === "neve") && Math.abs(me.speed) < 0.2 && nearestItem(SHELTER, me, 1.8)) {
        shelterT += dt;
        if (shelterT > 3) did("riparo");
      } else shelterT = 0;
      if (ride) updateRide(dt);
      if (seat) updateSeat(dt, me);
      if (hide) updateHide(dt, me);
      if (lookout) {
        lookout.t -= dt;
        if (lookout.t <= 0 || Math.abs(me.speed) > 0.3) {
          lookout = null;
          foot.setCamera(foot.mode === "seduto" ? "seduto" : "normale");
        }
      }
      if (job) job.update(dt, me, dR, jumped);
      maybeRequest(dt, me);
      updateItems(me);
      if (birds.length) updateBirds(dt, me);
      // pannello lontano dal posto dove si è aperto: si chiude
      if (panel && panel.at && Math.hypot(panel.at.x - me.x, panel.at.y - me.y) > 18 && !ride) closePanel();
      scanT -= dt;
      if (scanT <= 0) {
        scanT = 0.2;
        interact = findInteract(me);
        const key = missionOn() ? "U" : "F";
        renderHint(interact ? `${key} · ${interact.label}` : "");
        checkDaily();
      }
      hudAge += dt;
      if (hudAge > 0.15) {
        hudAge = 0;
        renderHud(me);
      }
    }
    function onKey(code, down) {
      if (!down || !foot || !foot.active) return false;
      if (panel && /^(Digit|Numpad)[1-9]$/.test(code)) {
        const i = Number(code.slice(-1)) - 1;
        const o = (panel.opts || [])[i];
        if (o && !o.off) o.fn();
        return true;
      }
      if (panel && (code === "Digit0" || code === "Numpad0" || code === "Backspace")) {
        closePanel();
        return true;
      }
      if (code === "KeyO") {
        if (panel && panel.page === "taccuino") closePanel();
        else notebook();
        return true;
      }
      const useKey = code === "KeyU" || (code === "KeyF" && !missionOn());
      if (useKey) {
        const a = findInteract(foot.pos); // sempre aggiornata (il bus si è appena fermato...)
        if (a) a.fn();
        else flash("Niente da fare qui: O apre il taccuino");
        interact = null;
        scanT = 0;
        return true;
      }
      if (code === "KeyV") {
        // V esce dal modo speciale invece di risalire in auto
        if (seat) return standUp(), true;
        if (hide) return unhide(), true;
        if (ride) {
          flash(Math.abs(ride.v.speed || 0) < 0.5 ? "F per scendere" : "Si scende quando il mezzo è fermo");
          return true;
        }
        if (bike) {
          openPanel({ title: "Bici a noleggio", lines: ["Riconsegnala a una rastrelliera (F) per pagare solo i minuti."], opts: [{ label: `Lasciala qui (${eur(5)} per il recupero)`, fn: () => returnBike(false) }] });
          return true;
        }
      }
      // da seduti o nascosti W fa alzare
      if ((code === "KeyW" || code === "ArrowUp") && (seat || hide)) {
        if (seat) standUp();
        else unhide();
        return true;
      }
      return false;
    }
    function minimapDots() {
      const out = [];
      if (!foot || !foot.active) return out;
      if (job && job.dots) out.push(...job.dots());
      const me = foot.pos;
      if (clock < revealUntil) {
        for (const it of activeItems(me.x, me.y, 230)) if (!it.taken) out.push({ x: it.x, y: it.y, color: "#ffd23f", r: 2.5 });
        for (const e of knownWithin(me.x, me.y, 0, 230, (e) => !!e.cat)) out.push({ x: e.x, y: e.y, color: "#3fb4ff", r: 3 });
      }
      if (ctx.fuelOn && ctx.fuelOn() && C.fuel <= 0.02) {
        const f = nearestFuel(me);
        if (f) out.push({ x: f.x, y: f.y, color: "#19a974", r: 4.5, edge: true });
      }
      if (request) out.push({ x: request.target.x, y: request.target.y, color: "#ffffff", r: 3.5, edge: true });
      return out.filter((d) => isFinite(d.x) && isFinite(d.y));
    }
    function reset() {
      cancelOnCar();
      for (const b of birds.slice()) dropVisual(b.vis);
      birds.length = 0;
      for (const list of cells.values()) for (const it of list) if (it.vis) {
        dropVisual(it.vis);
        it.vis = null;
      }
      cells.clear();
      known.clear();
      spotQueue = [];
      spesa = null;
      carry = null;
      if (foot && foot.setSpeedMul) foot.setSpeedMul(1);
      fadeGrace = 1.5;
      save();
    }
    if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("pagehide", save);

    return {
      update,
      onKey,
      minimapDots,
      reset,
      // nascosti in un portone: il gioco lo passa al traffico come nascondiglio
      get hidden() {
        return !!hide;
      },
      get busy() {
        return !!(job || ride || bike || seat || hide);
      },
      THINGS,
      // per le prove
      _debug: { get grace() { return fadeGrace; }, grassSpot, store: () => store, known, cells, birds, spotOk, inCarriageway, sidewalkSpot, activeItems, findInteract: () => findInteract(foot.pos), get job() { return job; }, get ride() { return ride; }, get bike() { return bike; }, get seat() { return seat; }, get panel() { return panel; }, startRace, startLoop, startSprints, startJumps, startDelivery, startHunt, startFlyers, startTour, startShopping, buy, throwCrumbs, shopMenu, transportMenu, whistleTaxi, gesturesMenu, notebook, backpack, useItem, weatherPage, statsPage, thingsPage, dailyMenu, chat, pedMenu, board, getOff, rentBike, returnBike, callCar, lookFromAbove, selfie, hideIn, unhide, sitDown, standUp, pourFuel, giveLost, throwAway, showRequest, get request() { return request; }, set requestT(v) { requestT = v; }, get spesa() { return spesa; } },
    };
  }

  window.FootActivities = { create, THINGS };
})();
