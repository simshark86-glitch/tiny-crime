// ============================================================================
// OGGETTI E POSTI LUNGO LE STRADE — messi dal gioco sulle strade vere della
// mappa, sempre negli stessi punti (si calcolano dalla posizione):
//   coni, bidoni e cassonetti da spingere, lampioni e cartelli che si
//   piegano, tombini e dossi (sobbalzi), pozzanghere dopo la pioggia,
//   zone di velocità con record, e i posti speciali: nascondigli,
//   carrozzerie, distributori e ospedali. Distributori e ospedali veri si
//   usano se ci sono nei dati della mappa (poi_label); altrimenti li mette
//   il gioco. Nessun dato di questi oggetti viene dalla realtà: sono del gioco.
// 0.7: arredo secondo la zona (centro, residenziale, parco), lontano da
//   incroci, passi carrai e strisce, niente sui ponti; oggetti che si urtano
//   tra loro e si rovesciano secondo il peso; idranti, parchimetri e paletti
//   che si piegano (l'idrante butta acqua); pozzanghere che crescono,
//   schizzano e gelano.
// 0.8: arredo, pali, bidoni e tavolini mai nella carreggiata di un'altra
//   strada né dentro un palazzo, e mai creati sotto gli occhi del giocatore;
//   ringhiere dei semafori sul marciapiede (prima di traverso in mezzo alla
//   strada); lampioni che si accendono uno alla volta al crepuscolo, aloni
//   più ampi, riflesso allungato sul bagnato, doppio alone per i doppi.
// 0.8: gli autovelox non ci sono più (erano messi a caso dal gioco, non
//   corrispondevano a quelli veri): niente autovelox né multe.
// 0.9: nessun oggetto fisso o da spingere in carreggiata. Un solo
//   controllo (spotFree) per tutto: l'ingombro intero di ogni oggetto deve
//   stare fuori da tutte le carreggiate vicine (anche pedonali e sterrati,
//   dove l'auto passa) con 0,6 m di margine, fuori da palazzi, muri e
//   acqua, e lontano dagli altri oggetti; se non c'è posto, non si mette.
//   Lampioni a passo regolare sui due lati alternati, cartelli prima degli
//   incroci, pensiline solo sulle strade dei bus e aperte verso la strada,
//   isole ecologiche, bidoni in coppia, cestini accanto a panchine e
//   fermate, rastrelliere davanti a negozi e scuole, tavolini in fila
//   davanti ai bar, fioriere, panchine e dissuasori nelle zone pedonali.
//   Modelli uguali nello stesso posto; urti sulla forma vera degli oggetti.
// 1.0: foglie secche sui marciapiedi in autunno (secondo il mese e
//   l'emisfero, più vicino ai parchi), cumuli di neve spalata sul bordo del
//   marciapiede quando c'è neve a terra (crescono e si sciolgono con lei),
//   lampioni a luce bianca (LED) o gialla (sodio) secondo il quartiere;
//   meno lavoro per fotogramma (accensione dei lampioni ricalcolata ogni
//   mezzo secondo, stato delle pozzanghere una volta per fotogramma).
//   Foglie e cumuli passano dallo stesso controllo spotFree di tutto il resto.
// ============================================================================

(function () {
  const STEP = 12; // m tra un punto e l'altro lungo le strade
  const NEAR = 150; // oggetti creati entro questa distanza
  const FAR = 240; // e tolti oltre questa
  // Mezze larghezze delle carreggiate: le stesse di traffic.js (semafori), così
  // arredo e semafori usano la stessa idea di "strada" (prima qui erano più
  // strette e qualche palo finiva sul bordo della carreggiata vista dal traffico)
  const HALF_WIDTH = { motorway: 9, motorway_link: 4.5, trunk: 8, trunk_link: 4.5, primary: 7, primary_link: 4.5, secondary: 6, secondary_link: 4.5, tertiary: 5.5, tertiary_link: 4.5, street: 4.5, street_limited: 3.5, service: 3.5 };
  const DRIVABLE = new Set(Object.keys(HALF_WIDTH));
  // Limite presunto per tipo di strada (in città 50 km/h), usato dove Mapbox
  // non dà il limite del percorso.
  const DEFAULT_LIMIT = { motorway: 130, motorway_link: 80, trunk: 90, trunk_link: 70 };

  function hash(x, y, salt) {
    const s = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453;
    return s - Math.floor(s);
  }

  function create(ctx) {
    const { car, world, getCar3d, message } = ctx;
    const CU = window.CollisionUtils;
    let scene = null;
    const items = new Map(); // chiave → oggetto creato
    const moved = new Map(); // chiave → stato cambiato (spostato, caduto)
    const places = []; // posti speciali vicini
    const zones = new Map(); // zone di velocità
    let scanAge = Infinity;
    let wetness = 0; // quanto è bagnata la strada (resta dopo la pioggia)
    let zoneRun = null;
    let lastPlaceMsg = "";

    function ensureScene() {
      if (scene) return true;
      const c3 = getCar3d();
      if (!c3 || !c3.scene()) return false;
      scene = c3.scene();
      c3.addUpdater(render);
      return true;
    }

    function add(key, obj) {
      obj.key = key;
      const st = moved.get(key);
      if (st) Object.assign(obj, st);
      items.set(key, obj);
      if (obj.mesh) scene.add(obj.mesh.root);
      if (obj.parts) obj.wparts = worldParts(obj);
      occAdd(obj);
      return obj;
    }

    function remove(key) {
      const o = items.get(key);
      if (!o) return;
      if (o.mesh) scene.remove(o.mesh.root);
      if (o.glow) scene.remove(o.glow.root);
      if (o.glow2) scene.remove(o.glow2.root);
      occDel(o);
      if (o.type === "posto") {
        const i = places.indexOf(o);
        if (i >= 0) places.splice(i, 1);
      }
      items.delete(key);
    }
    // Parti per gli urti nel mondo (cerchi), dal modello ruotato.
    function worldParts(o) {
      const c = Math.cos(o.heading || 0);
      const s = Math.sin(o.heading || 0);
      return o.parts.map(([lx, lz, r]) => [o.x + lx * c + lz * s, o.y - lx * s + lz * c, r]);
    }

    // --- Lettura delle strade vicine e creazione degli oggetti ---
    // Incroci e passi carrai: dove finisce una strada (anche una via di
    // servizio che entra in un cortile) non si mettono arredo, bidoni e
    // coni, per non sbarrare l'uscita. Griglia di celle da 8 m.
    let junctionRoads = null;
    const junctions = new Map();
    const zoneCache = new Map();
    function buildJunctions(roads) {
      junctions.clear();
      zoneCache.clear();
      for (const r of roads) {
        if (!CLEAR_HW[r.cls] || !r.pts || r.pts.length < 2) continue;
        for (const p of [r.pts[0], r.pts[r.pts.length - 1]]) {
          if (!isFinite(p[0]) || !isFinite(p[1])) continue;
          const k = `${Math.floor(p[0] / 8)},${Math.floor(p[1] / 8)}`;
          let a = junctions.get(k);
          if (!a) junctions.set(k, (a = []));
          a.push([p[0], p[1], r.cls]);
        }
      }
    }
    function junctionEnds(x, y, R) {
      const out = [];
      const cx = Math.floor(x / 8);
      const cy = Math.floor(y / 8);
      const n = Math.ceil(R / 8);
      for (let i = -n; i <= n; i++) {
        for (let j = -n; j <= n; j++) {
          const a = junctions.get(`${cx + i},${cy + j}`);
          if (!a) continue;
          for (const p of a) if (Math.abs(p[0] - x) < R && Math.abs(p[1] - y) < R && Math.hypot(p[0] - x, p[1] - y) < R) out.push(p);
        }
      }
      return out;
    }
    function nearJunction(x, y, R) {
      // solo le strade dove passano le auto (non le pedonali) fanno incrocio
      for (const p of junctionEnds(x, y, R)) if (DRIVABLE.has(p[2])) return true;
      return false;
    }
    // Un incrocio vero (non il punto dove i dati spezzano una strada in due):
    // almeno tre capi di strada, o due di tipo diverso.
    function realJunction(x, y) {
      const e = junctionEnds(x, y, 4).filter((p) => DRIVABLE.has(p[2]));
      if (e.length >= 3) return true;
      return e.length === 2 && e[0][2] !== e[1][2];
    }

    // 0.9: CONTROLLO UNICO DEL POSTO LIBERO. Ogni oggetto fisso o da spingere
    // si mette solo se tutto il suo ingombro (un rettangolo ruotato) sta:
    //  - fuori da OGNI carreggiata percorribile, compresa quella lungo cui
    //    si mette, con 0,6 m di margine dal bordo (CURB); agli incroci vale
    //    l'unione delle carreggiate che si incrociano;
    //  - fuori dai palazzi, dai muri, dalle siepi e dall'acqua;
    //  - a distanza da tutti gli altri oggetti già messi.
    // Se nessun posto proposto va bene, l'oggetto non si mette.
    const CURB = 0.6;
    // carreggiate da tenere libere: le strade delle auto, più le pedonali e
    // gli sterrati (l'auto ci passa); non i marciapiedi e i sentieri
    const CLEAR_HW = Object.assign({}, HALF_WIDTH, { pedestrian: 2.5, track: 2 });
    const SEG_CELL = 16;
    let segGrid = new Map();
    const ck = (cx, cy) => cx * 131072 + cy;
    function segDist(x, y, ax, ay, bx, by) {
      const dx = bx - ax;
      const dy = by - ay;
      const l2 = dx * dx + dy * dy;
      let t = l2 > 1e-9 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      return Math.hypot(x - ax - dx * t, y - ay - dy * t);
    }
    // Griglia dei pezzi di strada (celle da 16 m): ogni pezzo sta in tutte
    // le celle che la sua carreggiata (più il margine) tocca, così per un
    // punto basta guardare la sua cella. Si rifà solo quando cambiano i dati.
    function buildSegGrid(roads) {
      segGrid = new Map();
      for (const r of roads) {
        const hw0 = CLEAR_HW[r.cls];
        if (!hw0 || !r.pts || r.pts.length < 2) continue;
        const reach = hw0 + CURB;
        for (let i = 0; i < r.pts.length - 1; i++) {
          const ax = r.pts[i][0];
          const ay = r.pts[i][1];
          const bx = r.pts[i + 1][0];
          const by = r.pts[i + 1][1];
          if (!isFinite(ax) || !isFinite(ay) || !isFinite(bx) || !isFinite(by)) continue;
          const seg = { ax, ay, bx, by, reach, drive: DRIVABLE.has(r.cls) };
          const x0 = Math.floor((Math.min(ax, bx) - reach) / SEG_CELL);
          const x1 = Math.floor((Math.max(ax, bx) + reach) / SEG_CELL);
          const y0 = Math.floor((Math.min(ay, by) - reach) / SEG_CELL);
          const y1 = Math.floor((Math.max(ay, by) + reach) / SEG_CELL);
          if ((x1 - x0 + 1) * (y1 - y0 + 1) > 6000) continue; // pezzo assurdo
          for (let cx = x0; cx <= x1; cx++) {
            for (let cy = y0; cy <= y1; cy++) {
              const key = ck(cx, cy);
              let a = segGrid.get(key);
              if (!a) segGrid.set(key, (a = []));
              a.push(seg);
            }
          }
        }
      }
    }
    // Il punto è in una carreggiata (bordo + margine)? `extra` allarga.
    function inCarriageway(x, y, extra, onlyDrive) {
      const a = segGrid.get(ck(Math.floor(x / SEG_CELL), Math.floor(y / SEG_CELL)));
      if (!a) return false;
      for (const s of a) {
        if (onlyDrive && !s.drive) continue;
        if (segDist(x, y, s.ax, s.ay, s.bx, s.by) < s.reach + (extra || 0)) return true;
      }
      return false;
    }
    // Muri, siepi, recinzioni e acqua, in celle da 32 m.
    let obstGrid = new Map();
    let obstSrc = null;
    function obstaclesAt(x, y) {
      const list = world.data.obstacles || [];
      if (list !== obstSrc) {
        obstSrc = list;
        obstGrid = new Map();
        for (const ob of list) {
          const b = ob.bbox;
          if (!b || !ob.ring) continue;
          const x0 = Math.floor(b.minX / 32);
          const x1 = Math.floor(b.maxX / 32);
          const y0 = Math.floor(b.minY / 32);
          const y1 = Math.floor(b.maxY / 32);
          if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4000) continue;
          for (let cx = x0; cx <= x1; cx++) {
            for (let cy = y0; cy <= y1; cy++) {
              const key = ck(cx, cy);
              let a = obstGrid.get(key);
              if (!a) obstGrid.set(key, (a = []));
              a.push(ob);
            }
          }
        }
      }
      return obstGrid.get(ck(Math.floor(x / 32), Math.floor(y / 32))) || [];
    }
    function solidGround(x, y) {
      if (ctx.buildingsNear) {
        for (const b of ctx.buildingsNear({ minX: x - 0.3, minY: y - 0.3, maxX: x + 0.3, maxY: y + 0.3 })) {
          if (b.ring && window.World.pointInPolygon(x, y, b.ring)) return false;
        }
      }
      for (const ob of obstaclesAt(x, y)) {
        const b = ob.bbox;
        if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) continue;
        if (window.World.pointInPolygon(x, y, ob.ring)) return false;
      }
      return true;
    }
    // Punti del rettangolo (mezzi lati hx lungo l'asse x locale, hz lungo
    // z, ruotato di `h`): centro e contorno, al massimo ogni 0,5 m.
    function footPoints(x, y, h, hx, hz) {
      const c = Math.cos(h);
      const s = Math.sin(h);
      const at = (lx, lz) => [x + lx * c + lz * s, y - lx * s + lz * c];
      const out = [[x, y]];
      const nx = Math.max(1, Math.ceil((2 * hx) / 0.5));
      const nz = Math.max(1, Math.ceil((2 * hz) / 0.5));
      for (let i = 0; i <= nx; i++) {
        const lx = -hx + (2 * hx * i) / nx;
        out.push(at(lx, -hz), at(lx, hz));
      }
      for (let j = 1; j < nz; j++) {
        const lz = -hz + (2 * hz * j) / nz;
        out.push(at(-hx, lz), at(hx, lz));
      }
      return out;
    }
    // LA funzione unica: true se l'ingombro è fuori da tutte le carreggiate
    // e (con il suo ingombro a terra bx × bz) fuori da palazzi e ostacoli.
    function spotFree(x, y, h, hx, hz, bx, bz) {
      if (!isFinite(x) || !isFinite(y) || !isFinite(h) || !(hx >= 0) || !(hz >= 0)) return false;
      for (const [px, py] of footPoints(x, y, h, hx, hz)) if (inCarriageway(px, py, 0)) return false;
      const gx = bx === undefined ? hx : bx;
      const gz = bz === undefined ? hz : bz;
      for (const [px, py] of footPoints(x, y, h, gx, gz)) if (!solidGround(px, py)) return false;
      return true;
    }
    // Distanze minime tra gli oggetti (celle da 4 m con gli oggetti messi).
    const occ = new Map();
    function occAdd(o) {
      if (!o.occR) return;
      if (!isFinite(o.ox) || !isFinite(o.oy)) return;
      const key = ck(Math.floor(o.ox / 4), Math.floor(o.oy / 4));
      o.occKey = key;
      let a = occ.get(key);
      if (!a) occ.set(key, (a = []));
      a.push(o);
    }
    function occDel(o) {
      if (o.occKey === undefined) return;
      const a = occ.get(o.occKey);
      if (a) {
        const i = a.indexOf(o);
        if (i >= 0) a.splice(i, 1);
        if (!a.length) occ.delete(o.occKey);
      }
    }
    function roomFor(x, y, r, gap, selfKey, group) {
      const cx = Math.floor(x / 4);
      const cy = Math.floor(y / 4);
      for (let i = -2; i <= 2; i++) {
        for (let j = -2; j <= 2; j++) {
          const a = occ.get(ck(cx + i, cy + j));
          if (!a) continue;
          for (const o of a) {
            if (o.key === selfKey) continue;
            const g = group && o.group === group ? 0.15 : gap;
            if (Math.hypot(o.ox - x, o.oy - y) < r + o.occR + g) return false;
          }
        }
      }
      return true;
    }
    // Verdetti già calcolati (per chiave): stesso posto, stessa risposta.
    // Quando arrivano strade nuove si rifanno solo quelli positivi.
    // Centro dell'arredo: l'auto, oppure chi cammina (info.focus da game.js),
    // così a piedi lontano dall'auto panchine e rastrelliere ci sono lo stesso.
    // Gli urti restano sull'auto.
    let fc = { x: car.x, y: car.y };
    const verdicts = new Map();
    let scansDone = 0;
    function inSight(x, y) {
      if (scansDone < 2) return false; // all'inizio della partita lo schermo è ancora al buio
      const dx = x - fc.x;
      const dy = y - fc.y;
      if (Math.abs(dx) > 70 || Math.abs(dy) > 70) return false;
      const d = Math.hypot(dx, dy);
      if (d > 70) return false;
      const f = car.getShape().fwd;
      return dx * f[0] + dy * f[1] > -8; // davanti o di fianco (la camera sta dietro)
    }
    // Variante deterministica dei modelli: durante la creazione Math.random
    // dà una sequenza che dipende solo dal posto (colore del bidone, tipo di
    // cartello, ombrellone: stesso posto, stesso oggetto).
    function seeded(seed, fn) {
      const R = Math.random;
      let s = (Math.floor(Math.abs(seed) * 2147483646) % 2147483646) + 1;
      Math.random = () => {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };
      try {
        return fn();
      } finally {
        Math.random = R;
      }
    }
    // Propone un oggetto: `cands` sono i posti possibili in ordine di
    // preferenza ({x, y, h, hx, hz, bx, bz, more}); il primo libero vince.
    // `make(c)` crea l'oggetto nel posto scelto. Ritorna il posto o null.
    let seen = null;
    function offer(k, cands, make, opt) {
      const o2 = opt || {};
      const have = items.get(k);
      let v = verdicts.get(k);
      if (v === undefined) {
        v = -1;
        for (let i = 0; i < cands.length; i++) {
          const c = cands[i];
          const r = Math.max(c.hx, c.hz);
          if (!spotFree(c.x, c.y, c.h, c.hx, c.hz, c.bx, c.bz)) continue;
          if (c.more && !c.more.every((m) => spotFree(m.x, m.y, m.h, m.hx, m.hz, m.bx, m.bz))) continue;
          if (!o2.noRoom && !roomFor(c.x, c.y, r, o2.gap === undefined ? 0.9 : o2.gap, k, o2.group)) continue;
          v = i;
          break;
        }
        verdicts.set(k, v);
      }
      if (v < 0) {
        // posto non più valido (strade nuove): via, se non lo si vede e il
        // giocatore non l'ha spostato. Se però ora sta proprio sulla
        // carreggiata di una strada appena letta si toglie subito, anche a
        // vista: un palo in mezzo alla strada è peggio di un palo che sparisce.
        if (have) {
          const inRoad = inCarriageway(have.x, have.y, 0);
          if (!moved.has(k) && (inRoad || !inSight(have.x, have.y))) remove(k);
          else seen.add(k);
        }
        return null;
      }
      const c = cands[v];
      if (have) {
        seen.add(k);
        return c;
      }
      if (!o2.anySight && inSight(c.x, c.y)) return null;
      const o = seeded(hash(c.x * 0.37, c.y * 0.37, 41), () => make(c));
      if (!o) return null;
      o.ox = c.x;
      o.oy = c.y;
      o.occR = o2.noRoom ? o2.occR || 0 : Math.max(c.hx, c.hz);
      o.group = o2.group;
      seen.add(k);
      add(k, o);
      return c;
    }
    function nearCrossing(x, y, R) {
      for (const [cx, cy] of world.data.crossings || []) if (Math.abs(cx - x) < R && Math.abs(cy - y) < R) return true;
      return false;
    }

    // Tipo di zona (celle da 60 m): "parco" vicino a prati e parchi,
    // "centro" dove ci sono tanti negozi e locali, altrimenti "residenziale".
    function zoneAt(x, y) {
      const key = `${Math.floor(x / 60)},${Math.floor(y / 60)}`;
      const z = zoneCache.get(key);
      if (z) return z;
      let out = "residenziale";
      let poi = 0;
      for (const p of world.data.pois || []) if (Math.abs(p.x - x) < 90 && Math.abs(p.y - y) < 90) poi++;
      if (poi >= 8) out = "centro";
      else {
        for (const gr of world.data.grass || []) {
          const b = gr.bbox;
          if (!b || x < b.minX - 25 || x > b.maxX + 25 || y < b.minY - 25 || y > b.maxY + 25) continue;
          if (window.World.pointInPolygon(x, y, gr.ring) || gr.ring.some((v) => Math.abs(v[0] - x) < 30 && Math.abs(v[1] - y) < 30)) {
            out = "parco";
            break;
          }
        }
      }
      if (zoneCache.size > 2000) zoneCache.clear();
      zoneCache.set(key, out);
      return out;
    }
    // 0.9: un solo "posto d'arredo" ogni 24 m per strada (i punti dispari;
    // i pari sono dei lampioni), con la probabilità di ogni tipo per zona.
    const FURNITURE = {
      centro: [["panchina", 0.08], ["cestino", 0.06], ["fioriera", 0.07], ["idrante", 0.03], ["parchimetro", 0.07], ["rastrelliera", 0.03], ["pensilina", 0.06], ["isola", 0.025], ["edicola", 0.025], ["cantiere", 0.012]],
      residenziale: [["panchina", 0.05], ["cestino", 0.04], ["fioriera", 0.03], ["idrante", 0.05], ["parchimetro", 0.025], ["rastrelliera", 0.015], ["pensilina", 0.06], ["isola", 0.05], ["bidoni", 0.09], ["edicola", 0.004], ["cantiere", 0.012]],
      parco: [["panchina", 0.22], ["cestino", 0.08], ["fioriera", 0.01], ["idrante", 0.02], ["rastrelliera", 0.03], ["pensilina", 0.04], ["isola", 0.01], ["edicola", 0.01], ["cantiere", 0.005]],
    };
    function furnitureFor(zone, h) {
      let acc = 0;
      for (const [kind, p] of FURNITURE[zone] || FURNITURE.residenziale) {
        acc += p;
        if (h < acc) return kind;
      }
      return null;
    }
    // Ingombri (mezzi lati: hx lungo la strada, hz verso la strada) e
    // parti per gli urti (cerchi [x, z, raggio] nel riferimento del modello).
    const SIZE = {
      lampione: [0.12, 0.12], cartello: [0.35, 0.35], paletto: [0.1, 0.1], panchina: [0.95, 0.35], cestino: [0.25, 0.25], fioriera: [0.6, 0.6],
      idrante: [0.2, 0.2], parchimetro: [0.18, 0.15], rastrelliera: [1.2, 0.5], pensilina: [2.0, 0.8], campane: [2.1, 0.7], edicola: [1.5, 1.1],
      bidone: [0.35, 0.4], cassonetto: [0.9, 0.55], cono: [0.2, 0.2], tavolino: [1.2, 1.2], transenna: [1.0, 0.3],
      foglie: [1.1, 0.5], cumulo: [1.0, 0.45],
    };
    const PARTS = {
      panchina: [[-0.6, 0, 0.3], [0, 0, 0.3], [0.6, 0, 0.3]],
      cassonetto: [[-0.45, 0, 0.55], [0.45, 0, 0.55]],
      edicola: [[-0.85, 0, 0.9], [0, 0, 0.9], [0.85, 0, 0.9]],
      campane: [[-1.4, 0, 0.65], [0, 0, 0.65], [1.4, 0, 0.65]],
      rastrelliera: [[-0.9, 0, 0.2], [-0.3, 0, 0.2], [0.3, 0, 0.2], [0.9, 0, 0.2]],
      pensilina: [[-1.5, -0.65, 0.12], [-0.75, -0.65, 0.12], [0, -0.65, 0.12], [0.75, -0.65, 0.12], [1.5, -0.65, 0.12], [-1.5, 0, 0.1], [1.5, 0, 0.1], [-1.5, 0.45, 0.1], [1.5, 0.45, 0.1], [1.85, 0.4, 0.06]],
      transenna: [[-0.7, 0, 0.3], [0, 0, 0.3], [0.7, 0, 0.3]],
      ringhiera: [[-2, 0, 0.08], [-1.5, 0, 0.08], [-1, 0, 0.08], [-0.5, 0, 0.08], [0, 0, 0.08], [0.5, 0, 0.08], [1, 0, 0.08], [1.5, 0, 0.08], [2, 0, 0.08]],
    };
    // Posto sul marciapiede a `depth` m dal centro della strada, lato `side`,
    // `along` m avanti, girato con `h`; ingombro del tipo `kind`.
    function curbCand(x, y, dx, dy, side, depth, along, h, kind, extra) {
      const nx = dy * side;
      const ny = -dx * side;
      const [hx, hz] = SIZE[kind] || [0.3, 0.3];
      const c = { x: x + nx * depth + dx * along, y: y + ny * depth + dy * along, h, hx, hz };
      if (extra) Object.assign(c, extra);
      return c;
    }
    // Profondità con il bordo vicino dell'oggetto allineato a un filo
    // comune: carreggiata + margine + `gap` + mezzo ingombro.
    const depthFor = (hw, kind, gap) => hw + CURB + (gap || 0) + (SIZE[kind] || [0.3, 0.3])[1];

    // Punto a distanza `d` dal capo di una strada, verso l'interno; con la
    // direzione verso il capo.
    function backFromEnd(pts, fromStart, d) {
      const n = pts.length;
      let left = d;
      for (let i = 0; i < n - 1; i++) {
        const a = fromStart ? pts[i] : pts[n - 1 - i];
        const b = fromStart ? pts[i + 1] : pts[n - 2 - i];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l < 1e-6) continue;
        if (left <= l) {
          const ux = (b[0] - a[0]) / l;
          const uy = (b[1] - a[1]) / l;
          return [a[0] + ux * left, a[1] + uy * left, -ux, -uy];
        }
        left -= l;
      }
      return null;
    }
    const BUS_ROADS = new Set(["primary", "secondary", "tertiary"]);
    const PARK_ROADS = new Set(["street", "tertiary", "secondary"]);
    function roadNear(r) {
      const b = r.bbox;
      if (!b) return true;
      return !(b.maxX < fc.x - NEAR || b.minX > fc.x + NEAR || b.maxY < fc.y - NEAR || b.minY > fc.y + NEAR);
    }

    // 1.1: cantiere su una strada in costruzione (classe "construction" di
    // Mapbox: strade a motore in costruzione). La strada non è percorribile:
    // dove sbocca su una strada aperta si mettono transenne di traverso e due
    // coni, poco dentro la strada chiusa e sempre fuori dalla carreggiata di
    // quella aperta (spotFree, come tutto il resto). Mai creati a vista (offer).
    function constructionSite(r) {
      const M = window.Meshes;
      if (!M || !M.barrier) return;
      for (const fromStart of [true, false]) {
        const end = fromStart ? r.pts[0] : r.pts[r.pts.length - 1];
        // solo dove sbocca su una strada percorribile (entro 12 m dal capo)
        if (!inCarriageway(end[0], end[1], 12, true)) continue;
        const k0 = `k${Math.round(end[0])},${Math.round(end[1])}`;
        // primo punto, andando dentro la strada chiusa, con tutta la fila libera
        let placed = false;
        for (let d = 1.5; d <= 16 && !placed; d += 1.5) {
          const b = backFromEnd(r.pts, fromStart, d);
          if (!b) break;
          const [x, y, ex, ey] = b; // (ex, ey) va verso il capo
          const h = Math.atan2(ex, ey); // asse lungo della transenna di traverso
          const nx = ey;
          const ny = -ex;
          const row = [-2.1, 0, 2.1].map((lat) => ({ x: x + nx * lat, y: y + ny * lat, h, hx: 1.0, hz: 0.3 }));
          if (!row.every((c) => spotFree(c.x, c.y, c.h, c.hx, c.hz))) continue;
          placed = true;
          row.forEach((c, i) => offer(`${k0}t${i}`, [c], (p) => dyn("transenna", M.barrier(), 15, p.x, p.y, p.h), { group: k0 }));
          // due coni dietro le transenne, dentro il cantiere
          for (let i = 0; i < 2; i++) {
            const lat = i ? 1.2 : -1.2;
            const c = { x: x - ex * 1.6 + nx * lat, y: y - ey * 1.6 + ny * lat, h, hx: 0.2, hz: 0.2 };
            offer(`${k0}c${i}`, [c], (p) => dyn("cono", M.cone(), 4, p.x, p.y, p.h), { group: k0 });
          }
        }
      }
    }

    // Arredo di un posto d'arredo (punti dispari lungo la strada).
    function furnitureSlot(r, x, y, dx, dy, gx, gy, hw, walk) {
      const M = window.Meshes;
      const h7 = hash(gx, gy, 13);
      if (h7 > 0.6) return;
      const kind = furnitureFor(zoneAt(x, y), h7);
      if (!kind) return;
      if (nearJunction(x, y, 10) || nearCrossing(x, y, 5)) return;
      const side = hash(gx, gy, 1) < 0.5 ? 1 : -1;
      // il davanti del modello (+z) guarda la strada e il suo lato lungo (x)
      // corre lungo il bordo: panchine, pensiline aperte e edicole rivolte
      // al marciapiede, campane e rastrelliere allineate al cordolo
      const fh = Math.atan2(-dy * side, dx * side);
      const base = hw + walk;
      const k = `a${gx},${gy}`;
      const at = (kd, gap, along, h) => curbCand(x, y, dx, dy, side, depthFor(base, kd, gap), along || 0, h === undefined ? fh : h, kd);
      const cls = r.cls;
      if (kind === "panchina") {
        const c = offer(k, [at("panchina", 0.6), at("panchina", 0.6, 3), at("panchina", 0.6, -3)], (p) => Object.assign(dyn("panchina", M.bench(), 110, p.x, p.y, p.h), { bench: true }), { group: k });
        // cestino accanto alla panchina
        if (c) offer(`${k}k`, [at("cestino", 0.3, (c.x - x) * dx + (c.y - y) * dy + 1.6), at("cestino", 0.3, (c.x - x) * dx + (c.y - y) * dy - 1.6)], (p) => dyn("cestino", M.litterBin(), 15, p.x, p.y, p.h), { group: k });
      } else if (kind === "cestino") {
        offer(k, [at("cestino", 0.1)], (p) => dyn("cestino", M.litterBin(), 15, p.x, p.y, p.h));
      } else if (kind === "fioriera") {
        offer(k, [at("fioriera", 0.1), at("fioriera", 0.1, 2.5)], (p) => dyn("fioriera", M.planter(), 450, p.x, p.y, p.h));
      } else if (kind === "idrante") {
        offer(k, [at("idrante", 0.05)], (p) => solid("idrante", M.hydrant(), p, 0.15, true));
      } else if (kind === "parchimetro" && PARK_ROADS.has(cls)) {
        offer(k, [at("parchimetro", 0.05)], (p) => solid("parchimetro", M.parkingMeter(), p, 0.12, true));
      } else if (kind === "rastrelliera" && cls !== "service") {
        offer(k, [at("rastrelliera", 0.3)], (p) => solid("rastrelliera", M.bikeRack(), p, 0, false, "palo"));
      } else if (kind === "pensilina" && BUS_ROADS.has(cls)) {
        // fermata: pensiline aperte verso la strada, con il cestino a fianco
        const c = offer(k, [at("pensilina", 0.2), at("pensilina", 0.2, 4), at("pensilina", 0.2, -4)], (p) => solid("pensilina", M.busShelter(), p, 0, false, "palo"), { group: k });
        if (c) offer(`${k}k`, [at("cestino", 0.1, (c.x - x) * dx + (c.y - y) * dy + 2.8)], (p) => dyn("cestino", M.litterBin(), 15, p.x, p.y, p.h), { group: k });
      } else if (kind === "isola" && (cls === "street" || cls === "tertiary" || cls === "secondary")) {
        // isola ecologica: campane e due cassonetti in fila lungo il bordo
        const c = offer(k, [at("campane", 0.2), at("campane", 0.2, 4)], (p) => solid("campane", M.recycling(), p, 0, false, "oggetto"), { group: k });
        if (c) {
          const a0 = (c.x - x) * dx + (c.y - y) * dy;
          for (let i = 0; i < 2; i++) {
            const along = a0 - 3.3 - i * 2.0;
            offer(`${k}d${i}`, [at("cassonetto", 0.2, along)], (p) => dyn("cassonetto", M.dumpster(), 160, p.x, p.y, p.h), { group: k });
          }
        }
      } else if (kind === "bidoni" && (cls === "street" || cls === "street_limited" || cls === "tertiary")) {
        // bidoni carrellati in coppia sul bordo, davanti alle case
        for (let i = 0; i < 2; i++) offer(`${k}b${i}`, [at("bidone", 0.05, (i - 0.5) * 1.0)], (p) => dyn("bidone", M.bin(), 22, p.x, p.y, p.h), { group: k });
      } else if (kind === "edicola" && cls !== "service" && cls !== "street_limited") {
        offer(k, [at("edicola", 0.8)], (p) => solid("edicola", M.kiosk(), p, 0, false, "muro"), { gap: 1.5 });
      } else if (kind === "cantiere" && cls !== "service") {
        // lavori sul marciapiede: tre coni in fila sul bordo
        for (let c = 0; c < 3; c++) offer(`${k}c${c}`, [at("cono", 0.05, (c - 1) * 1.6)], (p) => dyn("cono", M.cone(), 4, p.x, p.y, p.h), { group: k });
      }
    }

    // 1.0: luce dei lampioni per quartiere (celle da 250 m): in città
    // convivono lampade nuove a LED, bianche, e vecchie al sodio, gialle.
    function ledAt(x, y, cls) {
      return hash(Math.floor(x / 250), Math.floor(y / 250), 33 + (cls === "pedestrian" ? 1 : 0)) < 0.4;
    }
    function applyLed(o) {
      const lamp = o.mesh && o.mesh.lamp;
      if (!o.led || !lamp) return;
      if (lamp.emissive && lamp.emissive.setHex) lamp.emissive.setHex(0xdfe9ff);
      if (lamp.color && lamp.color.setHex) lamp.color.setHex(0xf4f8ff);
    }

    // 1.0: foglie secche e cumuli di neve. Modelli piatti o bassi, senza
    // urti (ci si passa sopra), materiali condivisi. Senza THREE (prove in
    // node) l'oggetto c'è ma senza modello.
    const decorRes = {};
    function decorMesh(kind) {
      if (typeof THREE === "undefined") return null;
      try {
        return decorMeshRaw(kind);
      } catch (e) {
        return null; // THREE incompleto: l'oggetto resta senza modello
      }
    }
    function decorMeshRaw(kind) {
      const [hx, hz] = SIZE[kind];
      if (kind === "foglie") {
        if (!decorRes.leafMat) {
          const c = document.createElement("canvas");
          c.width = 128;
          c.height = 64;
          const g = c.getContext("2d");
          const COLS = ["#a0521d", "#c8742a", "#d9a032", "#8a3b1a", "#b5651d", "#6e4a22", "#c9a640"];
          for (let i = 0; i < 70; i++) {
            // più fitte al centro, rade verso i bordi
            const x = 64 + (Math.random() + Math.random() - 1) * 60;
            const y = 32 + (Math.random() + Math.random() - 1) * 28;
            g.fillStyle = COLS[Math.floor(Math.random() * COLS.length)];
            g.beginPath();
            g.ellipse(x, y, 2 + Math.random() * 3, 1.2 + Math.random() * 1.8, Math.random() * Math.PI, 0, Math.PI * 2);
            g.fill();
          }
          const tex = new THREE.CanvasTexture(c);
          decorRes.leafMat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false });
          decorRes.plane = new THREE.PlaneGeometry(1, 1);
        }
        const m = new THREE.Mesh(decorRes.plane, decorRes.leafMat);
        m.rotation.x = -Math.PI / 2;
        m.scale.set(hx * 2, hz * 2, 1);
        m.position.y = 0.03;
        const root = new THREE.Group();
        root.add(m);
        return { root, inner: m };
      }
      if (!decorRes.snowMat) {
        decorRes.snowMat = new THREE.MeshLambertMaterial({ color: 0xf0f4f8 });
        decorRes.dome = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      }
      const m = new THREE.Mesh(decorRes.dome, decorRes.snowMat);
      m.scale.set(hx, 0.35, hz);
      const root = new THREE.Group();
      root.add(m);
      return { root, inner: m };
    }
    // Foglie e cumuli lungo una strada delle auto (punti pari, a filo del
    // marciapiede). Non occupano posto agli altri oggetti, ma non si mettono
    // sopra quelli che ci sono già.
    function seasonalSlot(r, x, y, dx, dy, gx, gy, hw, walk, leaves, snow) {
      const base = hw + walk;
      const side = hash(gx, gy, 39) < 0.5 ? 1 : -1;
      const fh = Math.atan2(-dy * side, dx * side);
      const tryPut = (kind, k) => {
        const cands = [0, 3, -3].map((along) => curbCand(x, y, dx, dy, side, depthFor(base, kind, 0.05), along, fh, kind));
        if (!items.has(k) && !cands.some((c) => roomFor(c.x, c.y, Math.max(c.hx, c.hz), 0.2, k))) return;
        offer(k, cands, (p) => ({ type: "decor", kind, x: p.x, y: p.y, heading: p.h, mesh: decorMesh(kind) }), { noRoom: true });
      };
      if (leaves) {
        const z = zoneAt(x, y);
        if (z !== "centro" && hash(gx, gy, 37) < (z === "parco" ? 0.55 : 0.22)) tryPut("foglie", `l${gx},${gy}`);
      }
      if (snow && hash(gx, gy, 38) < 0.3) tryPut("cumulo", `n${gx},${gy}`);
    }

    function scan() {
      const roads = world.data.roads;
      // 1.0: stagione (mese e emisfero, da world.js) e neve a terra
      const se = world.season;
      const leafSeason = !!se && !se.tropical && (se.month === 9 || se.month === 10 || (se.month === 11 && se.day <= 15));
      const snowNow = (typeof world.snowCover === "number" ? world.snowCover : 0) > 0.25 || world.weather === "neve";
      if (roads !== junctionRoads) {
        junctionRoads = roads;
        buildJunctions(roads);
        buildSegGrid(roads);
        // strade nuove: i posti dati per buoni si ricontrollano
        if (verdicts.size > 60000) verdicts.clear();
        else for (const [k, v] of verdicts) if (v >= 0) verdicts.delete(k);
      }
      seen = new Set();
      const M = window.Meshes;
      // 1.1: cantieri veri (strade che la mappa dà in costruzione)
      for (const r of roads) if (r.cls === "construction" && r.pts && r.pts.length >= 2 && roadNear(r)) constructionSite(r);
      for (const r of roads) {
        if (!CLEAR_HW[r.cls] || r.structure === "tunnel" || !r.pts || r.pts.length < 2) continue;
        if (!roadNear(r)) continue;
        if (r.cls === "pedestrian" || r.cls === "track") {
          if (r.cls === "pedestrian") pedestrianRoad(r);
          continue;
        }
        const hw = HALF_WIDTH[r.cls];
        // sui ponti niente arredo, bidoni e posti (solo lampioni)
        const bridge = r.structure === "bridge";
        const big = r.cls === "primary" || r.cls === "secondary" || r.cls === "trunk";
        const fast = r.cls === "motorway" || r.cls === "trunk" || r.cls === "motorway_link" || r.cls === "trunk_link";
        // marciapiedi più larghi lungo le strade importanti
        const walk = big ? 0.4 : 0;
        // passo dei lampioni (in punti da 12 m): 24 m sulle strade grandi, 36 m
        // in quelle di quartiere, 48 m su servizio e superstrade
        const pitch = big || r.cls === "tertiary" ? 2 : r.cls === "street" ? 3 : 4;
        const pts = r.pts;
        let carry = 0;
        let n = 0; // numero del punto lungo la strada
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, ay] = pts[i];
          const [bx, by] = pts[i + 1];
          const len = Math.hypot(bx - ax, by - ay);
          if (!(len >= 0.5)) continue;
          const dx = (bx - ax) / len;
          const dy = (by - ay) / len;
          // zona di velocità: tratto dritto e lungo di una strada importante
          if (len > 140 && ["primary", "secondary", "tertiary", "trunk"].includes(r.cls) && hash(Math.round(ax), Math.round(ay), 9) < 0.35) {
            const zk = `z${Math.round(ax)},${Math.round(ay)},${Math.round(bx)},${Math.round(by)}`;
            const mid = [(ax + bx) / 2, (ay + by) / 2];
            if (Math.hypot(mid[0] - fc.x, mid[1] - fc.y) < NEAR + len / 2 && !zones.has(zk)) {
              const s0 = [ax + dx * 20, ay + dy * 20];
              const s1 = [bx - dx * 20, by - dy * 20];
              const a = M.zoneLine(hw * 2);
              const b = M.zoneLine(hw * 2);
              scene.add(a.root, b.root);
              zones.set(zk, { key: zk, start: s0, end: s1, dir: [dx, dy], hw, meshes: [a, b], length: len - 40 });
            }
            if (zones.has(zk)) seen.add(zk);
          }
          for (let s = carry; s < len; s += STEP, n++) {
            const x = ax + dx * s;
            const y = ay + dy * s;
            if (Math.abs(x - fc.x) > NEAR || Math.abs(y - fc.y) > NEAR) continue;
            const gx = Math.round(x / STEP);
            const gy = Math.round(y / STEP);
            const heading = Math.atan2(dx, dy);
            // lampioni a passo regolare, sui due lati alternati, sul filo
            // del marciapiede, mai davanti alle strisce
            if (n % pitch === 0 && !nearCrossing(x, y, 4)) {
              const side = (n / pitch) % 2 ? 1 : -1;
              const kind = r.cls === "primary" || r.cls === "trunk" ? "lampione doppio" : "lampione";
              const nx = dy * side;
              const ny = -dx * side;
              const d = hw + CURB + 0.25;
              const lh = Math.atan2(-nx, -ny); // il braccio va verso la strada
              offer(`p${gx},${gy}`, [{ x: x + nx * d, y: y + ny * d, h: lh, hx: 0.12, hz: 0.12 }, { x: x + nx * d + dx * 3, y: y + ny * d + dy * 3, h: lh, hx: 0.12, hz: 0.12 }], (p) => {
                const o = { type: "palo", kind, x: p.x, y: p.y, heading: p.h, radius: 0.15, fallen: false, fallAngle: 0, fallDir: 0, mesh: M.pole(kind) };
                o.solid = true;
                o.led = ledAt(p.x, p.y, r.cls);
                applyLed(o);
                return o;
              }, { gap: 0.6 });
            }
            // posto d'arredo (punti dispari): niente sulle strade veloci e sui ponti
            if (n % 2 === 1 && !fast && !bridge) furnitureSlot(r, x, y, dx, dy, gx, gy, hw, walk);
            // foglie in autunno e neve spalata (punti pari)
            else if (n % 2 === 0 && !fast && !bridge && (leafSeason || snowNow) && r.cls !== "service") seasonalSlot(r, x, y, dx, dy, gx, gy, hw, walk, leafSeason, snowNow);
            // tombini in mezzo alla carreggiata (piatti: ci si passa sopra)
            const h3 = hash(gx, gy, 4);
            if (h3 < 0.12 && r.cls !== "motorway") {
              const k = `t${gx},${gy}`;
              seen.add(k);
              if (!items.has(k)) {
                const off = (hash(gx, gy, 5) - 0.5) * hw;
                add(k, { type: "tombino", x: x + dy * off, y: y - dx * off, heading, mesh: M.manhole(), hitAt: -10 });
              }
            }
            // pozzanghere vicino al bordo (piatte; si vedono solo col bagnato)
            const h4 = hash(gx, gy, 6);
            if (h4 < 0.1) {
              const k = `w${gx},${gy}`;
              seen.add(k);
              if (!items.has(k)) {
                const side = hash(gx, gy, 1) < 0.5 ? 1 : -1;
                const w = 1.2 + hash(gx, gy, 7) * 1.8;
                add(k, { type: "pozza", x: x + dy * side * (hw - 1.4), y: y - dx * side * (hw - 1.4), heading, w, l: w * (1.4 + hash(gx, gy, 8)), mesh: M.puddle(w, w * 1.6) });
              }
            }
            // posti speciali (rari): nascondiglio, carrozzeria, distributore, ospedale
            const h6 = hash(gx, gy, 11);
            if (h6 < 0.012 && !bridge && !fast) {
              const kind = h6 < 0.004 ? "nascondiglio" : h6 < 0.007 ? "vernice" : h6 < 0.0105 ? "benzina" : "ospedale";
              const side = hash(gx, gy, 12) < 0.5 ? 1 : -1;
              const c = placeCands(x, y, dy * side, -dx * side, hw);
              const k = `s${gx},${gy}`;
              const was = items.has(k);
              offer(k, c, (p) => ({ type: "posto", kind, x: p.x, y: p.y, heading: p.h, mesh: M.placeMarker(kind), name: null }), { anySight: true, noRoom: true, occR: 3.5 });
              if (!was && items.has(k)) places.push(items.get(k));
            }
          }
          // punto successivo sul segmento dopo, alla stessa distanza
          if (carry >= len) carry -= len;
          else carry = carry + Math.floor((len - carry) / STEP) * STEP + STEP - len;
        }
        // cartelli prima degli incroci veri, a destra di chi arriva
        if (!fast || r.cls === "motorway_link" || r.cls === "trunk_link") {
          for (const fromStart of [true, false]) {
            const e = fromStart ? pts[0] : pts[pts.length - 1];
            if (Math.abs(e[0] - fc.x) > NEAR || Math.abs(e[1] - fc.y) > NEAR) continue;
            if (hash(Math.round(e[0]), Math.round(e[1]), fromStart ? 15 : 16) > 0.55 || !realJunction(e[0], e[1])) continue;
            const cands = [];
            for (const d of [hw + 7, hw + 10, hw + 13]) {
              const b = backFromEnd(pts, fromStart, d);
              if (!b) continue;
              // b[2], b[3]: direzione di marcia verso l'incrocio; destra = (dy, -dx)
              const rx = b[3];
              const ry = -b[2];
              const dd = hw + CURB + 0.35;
              cands.push({ x: b[0] + rx * dd, y: b[1] + ry * dd, h: Math.atan2(-b[2], -b[3]), hx: 0.35, hz: 0.35 });
            }
            if (!cands.length) continue;
            offer(`k${Math.round(e[0])},${Math.round(e[1])},${fromStart ? 0 : 1},${Math.round(pts.length)}`, cands, (p) => {
              const o = { type: "palo", kind: "cartello", x: p.x, y: p.y, heading: p.h, radius: 0.12, fallen: false, fallAngle: 0, fallDir: 0, mesh: M.pole("cartello") };
              o.solid = true;
              return o;
            }, { gap: 0.6 });
          }
        }
      }
      // (niente dossi sulle strisce: tolti nella 0.7.3)
      // paletti ai lati delle strisce, fuori dalla carreggiata
      for (const [cx, cy] of world.data.crossings || []) {
        if (Math.abs(cx - fc.x) > NEAR || Math.abs(cy - fc.y) > NEAR) continue;
        const road = world.nearestRoad(cx, cy, 8, (rr) => DRIVABLE.has(rr.cls));
        if (!road) continue;
        const dir = roadDirAt(road, cx, cy);
        const hw = HALF_WIDTH[road.cls];
        for (const side of [-1, 1]) {
          for (const along of [-1.9, 1.9]) {
            const d = hw + CURB + 0.15;
            const bx2 = cx + dir[1] * side * d + dir[0] * along;
            const by2 = cy - dir[0] * side * d + dir[1] * along;
            offer(`b${Math.round(cx)},${Math.round(cy)},${side},${along}`, [{ x: bx2, y: by2, h: 0, hx: 0.1, hz: 0.1 }], (p) => solid("paletto", M.bollard(), p, 0.1, true), { gap: 0.3 });
          }
        }
      }
      // ringhiere vicino ai semafori, sul filo del marciapiede e parallele
      for (const [sx2, sy2] of world.data.signals || []) {
        if (Math.abs(sx2 - fc.x) > NEAR || Math.abs(sy2 - fc.y) > NEAR) continue;
        if (hash(Math.round(sx2), Math.round(sy2), 22) > 0.5) continue;
        const road = world.nearestRoad(sx2, sy2, 10, (rr) => DRIVABLE.has(rr.cls));
        if (!road) continue;
        const dir = roadDirAt(road, sx2, sy2);
        const sideR = hash(Math.round(sx2), Math.round(sy2), 24) < 0.5 ? 1 : -1;
        const hwR = HALF_WIDTH[road.cls] + CURB + 0.1;
        const h = Math.atan2(-dir[1], dir[0]);
        const cands = [5, 8, 11].map((back) => ({ x: sx2 - dir[0] * back + dir[1] * sideR * hwR, y: sy2 - dir[1] * back - dir[0] * sideR * hwR, h, hx: 2.05, hz: 0.08 }));
        offer(`g${Math.round(sx2)},${Math.round(sy2)}`, cands, (p) => solid("ringhiera", M.railing(4), p, 0, false, "recinzione"), { gap: 0.4 });
      }
      // tavolini all'aperto davanti a bar, caffè e ristoranti: in fila lungo
      // il marciapiede, ombrelloni compresi fuori dalla carreggiata
      for (const p of world.data.pois || []) {
        if (Math.abs(p.x - fc.x) > NEAR || Math.abs(p.y - fc.y) > NEAR) continue;
        if (p.cls === "food_and_drink") {
          if (hash(Math.round(p.x), Math.round(p.y), 23) > 0.55) continue;
          const f = frontOf(p, 40);
          if (!f) continue;
          const need = f.hw + CURB + 1.25;
          if (f.l < need + 0.6) continue;
          const nT = 2 + Math.floor(hash(Math.round(p.x), Math.round(p.y), 25) * 3); // da 2 a 4
          for (let t = 0; t < nT; t++) {
            const along = (t - (nT - 1) / 2) * 2.7;
            const tx = f.q[0] + f.ax * need + f.tx * along;
            const ty = f.q[1] + f.ay * need + f.ty * along;
            offer(`c${Math.round(p.x)},${Math.round(p.y)},${t}`, [{ x: tx, y: ty, h: Math.atan2(f.ax, f.ay), hx: 1.2, hz: 1.2, bx: 0.7, bz: 0.7 }], (c) => dyn("tavolino", M.cafeTable(), 30, c.x, c.y, c.h), { group: `bar${Math.round(p.x)},${Math.round(p.y)}`, gap: 0.3 });
          }
        } else if (/shop|store|education|public/.test(p.cls || "") || /rail|bicycle|college|school|library/.test(p.maki || "")) {
          // rastrelliera davanti a negozi, scuole e stazioni
          if (hash(Math.round(p.x), Math.round(p.y), 26) > 0.3) continue;
          const f = frontOf(p, 30);
          if (!f) continue;
          const d = f.hw + CURB + 0.3 + SIZE.rastrelliera[1];
          if (f.l < d + 0.3) continue;
          offer(`q${Math.round(p.x)},${Math.round(p.y)}`, [{ x: f.q[0] + f.ax * d, y: f.q[1] + f.ay * d, h: Math.atan2(-f.ax, -f.ay), hx: 1.2, hz: 0.5 }], (c) => solid("rastrelliera", M.bikeRack(), c, 0, false, "palo"));
        }
      }
      // distributori e ospedali veri, se nei dati della mappa ci sono
      for (const p of world.data.pois || []) {
        if (p.maki !== "fuel" && p.maki !== "hospital") continue;
        if (Math.hypot(p.x - fc.x, p.y - fc.y) > NEAR) continue;
        const k = `r${Math.round(p.x)},${Math.round(p.y)}`;
        const kind = p.maki === "fuel" ? "benzina" : "ospedale";
        const road = world.nearestRoad(p.x, p.y, 60, (rr) => DRIVABLE.has(rr.cls));
        if (!road) continue;
        const q = nearestOn(road, p.x, p.y);
        const away = [p.x - q[0], p.y - q[1]];
        const l = Math.hypot(away[0], away[1]) || 1;
        const was = items.has(k);
        offer(k, placeCands(q[0], q[1], away[0] / l, away[1] / l, HALF_WIDTH[road.cls]), (c) => ({ type: "posto", kind, x: c.x, y: c.y, heading: c.h, mesh: M.placeMarker(kind), name: p.name, real: true }), { anySight: true, noRoom: true, occR: 3.5 });
        if (!was && items.has(k)) places.push(items.get(k));
      }
      // via quelli lontani (ricordando quelli spostati)
      for (const [k, o] of items) {
        if (seen.has(k)) continue;
        if (Math.hypot(o.x - fc.x, o.y - fc.y) < FAR) continue;
        remove(k);
      }
      for (const [k, z] of zones) {
        if (seen.has(k)) continue;
        if (Math.hypot(z.start[0] - fc.x, z.start[1] - fc.y) < FAR + z.length && zoneRun?.zone !== z) continue;
        for (const m of z.meshes) scene.remove(m.root);
        zones.delete(k);
      }
    }
    // Posti speciali: il cerchio sta a 3,5–6,5 m dal bordo; la pompa (al
    // centro) e il muro in fondo (4 m più in là) devono essere liberi.
    function placeCands(x, y, nx, ny, hw) {
      const out = [];
      const h = Math.atan2(-nx, -ny);
      for (const d of [hw + 3.5, hw + 5, hw + 6.5]) {
        const px = x + nx * d;
        const py = y + ny * d;
        out.push({ x: px, y: py, h, hx: 0.6, hz: 0.6, more: [{ x: px + nx * 4, y: py + ny * 4, h, hx: 2.2, hz: 0.2 }] });
      }
      return out;
    }
    // Davanti a un punto d'interesse: la strada più vicina (anche pedonale),
    // il punto sulla strada, la direzione verso il locale e quella lungo la
    // strada.
    function frontOf(p, R) {
      const road = world.nearestRoad(p.x, p.y, R, (rr) => DRIVABLE.has(rr.cls) || rr.cls === "pedestrian");
      if (!road) return null;
      const q = nearestOn(road, p.x, p.y);
      const ax0 = p.x - q[0];
      const ay0 = p.y - q[1];
      const l = Math.hypot(ax0, ay0);
      if (!(l > 0.5)) return null;
      const ax = ax0 / l;
      const ay = ay0 / l;
      return { q, l, ax, ay, tx: -ay, ty: ax, hw: CLEAR_HW[road.cls] || 2 };
    }
    // Strade pedonali: fioriere, panchine, cestini e lampioni ai lati (mai
    // nel passaggio di mezzo, dove l'auto può passare), dissuasori ai capi
    // che toccano una strada delle auto, edicole nelle piazze del centro.
    function pedestrianRoad(r) {
      const M = window.Meshes;
      const hw = CLEAR_HW.pedestrian;
      const pts = r.pts;
      let carry = 0;
      let n = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[i + 1];
        const len = Math.hypot(bx - ax, by - ay);
        if (!(len >= 0.5)) continue;
        const dx = (bx - ax) / len;
        const dy = (by - ay) / len;
        for (let s = carry; s < len; s += STEP, n++) {
          const x = ax + dx * s;
          const y = ay + dy * s;
          if (Math.abs(x - fc.x) > NEAR || Math.abs(y - fc.y) > NEAR) continue;
          const gx = Math.round(x / STEP);
          const gy = Math.round(y / STEP);
          if (nearJunction(x, y, 8)) continue;
          const side = n % 2 ? 1 : -1;
          const fh = Math.atan2(-dy * side, dx * side);
          const at = (kd, gap, along) => curbCand(x, y, dx, dy, side, depthFor(hw, kd, gap), along || 0, fh, kd);
          const h = hash(gx, gy, 17);
          const k = `f${gx},${gy}`;
          if (n % 3 === 0) {
            offer(k, [at("lampione", 0.1)], (p) => {
              // braccio verso il passaggio di mezzo
              const o = { type: "palo", kind: "lampione", x: p.x, y: p.y, heading: fh, radius: 0.15, fallen: false, fallAngle: 0, fallDir: 0, mesh: M.pole("lampione") };
              o.solid = true;
              o.led = ledAt(p.x, p.y, "pedestrian");
              applyLed(o);
              return o;
            }, { gap: 0.6 });
          } else if (h < 0.4) {
            offer(k, [at("fioriera", 0.1)], (p) => dyn("fioriera", M.planter(), 450, p.x, p.y, p.h));
          } else if (h < 0.58) {
            const c = offer(k, [at("panchina", 0.3)], (p) => Object.assign(dyn("panchina", M.bench(), 110, p.x, p.y, p.h), { bench: true }), { group: k });
            if (c) offer(`${k}k`, [at("cestino", 0.2, (c.x - x) * dx + (c.y - y) * dy + 1.6)], (p) => dyn("cestino", M.litterBin(), 15, p.x, p.y, p.h), { group: k });
          } else if (h < 0.62 && zoneAt(x, y) === "centro") {
            offer(k, [at("edicola", 0.4)], (p) => solid("edicola", M.kiosk(), p, 0, false, "muro"), { gap: 1.5 });
          }
        }
        if (carry >= len) carry -= len;
        else carry = carry + Math.floor((len - carry) / STEP) * STEP + STEP - len;
      }
      // dissuasori ai capi che toccano una strada delle auto: due per lato,
      // ai fianchi del passaggio
      for (const fromStart of [true, false]) {
        const e = fromStart ? pts[0] : pts[pts.length - 1];
        if (Math.abs(e[0] - fc.x) > NEAR || Math.abs(e[1] - fc.y) > NEAR) continue;
        if (!inCarriageway(e[0], e[1], 1.5, true)) continue;
        for (const side of [-1, 1]) {
          for (let j = 0; j < 2; j++) {
            const cands = [];
            for (const back of [7, 9, 11]) {
              const b = backFromEnd(pts, fromStart, back + j * 1.3);
              if (!b) continue;
              const d = hw + CURB + 0.15;
              cands.push({ x: b[0] + b[3] * side * d, y: b[1] - b[2] * side * d, h: 0, hx: 0.1, hz: 0.1 });
            }
            if (cands.length) offer(`v${Math.round(e[0])},${Math.round(e[1])},${side},${j}`, cands, (p) => solid("paletto", M.bollard(), p, 0.1, true), { gap: 0.3 });
          }
        }
      }
    }

    // Velocità (m/s) oltre la quale un oggetto si rovescia: dipende da
    // quanto pesa e da quanto è alto rispetto alla base.
    const TIP_SPEED = { cono: 1.5, cestino: 2.5, tavolino: 2.5, bidone: 3, panchina: 5.5, cassonetto: 9, transenna: 2.5 };
    function dyn(kind, mesh, mass, x, y, heading) {
      const radius = mesh.radius || { tavolino: 0.5 }[kind] || 0.5;
      const o = { type: "mobile", kind, mesh, mass, x, y, heading, vx: 0, vy: 0, spin: 0, tipped: false, radius };
      // panchine e cassonetti sono lunghi: per gli urti contano più cerchi
      if (PARTS[kind]) o.parts = PARTS[kind];
      return o;
    }
    // Oggetto fermo: idranti, parchimetri e paletti si piegano
    // (`breakable`); pensiline, edicole, campane, rastrelliere e ringhiere
    // si urtano su tutta la loro forma (parti), col materiale giusto.
    function solid(kind, mesh, p, radius, breakable, material) {
      const o = { type: "solido", kind, x: p.x, y: p.y, heading: p.h, radius: radius || 0, solid: true, fallen: false, fallDir: 0, mesh, material: material || "muro" };
      if (breakable) o.breakable = true;
      if (PARTS[kind]) o.parts = PARTS[kind];
      return o;
    }

    function roadDirAt(road, x, y) {
      let best = Infinity;
      let dir = [0, 1];
      for (let i = 0; i < road.pts.length - 1; i++) {
        const [ax, ay] = road.pts[i];
        const [bx, by] = road.pts[i + 1];
        const d = window.World.distToSegment(x, y, ax, ay, bx, by);
        if (d < best) {
          best = d;
          const l = Math.hypot(bx - ax, by - ay) || 1;
          dir = [(bx - ax) / l, (by - ay) / l];
        }
      }
      return dir;
    }

    function nearestOn(road, x, y) {
      let best = Infinity;
      let out = road.pts[0];
      for (let i = 0; i < road.pts.length - 1; i++) {
        const [ax, ay] = road.pts[i];
        const [bx, by] = road.pts[i + 1];
        const ddx = bx - ax;
        const ddy = by - ay;
        const l2 = ddx * ddx + ddy * ddy || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * ddx + (y - ay) * ddy) / l2));
        const qx = ax + ddx * t;
        const qy = ay + ddy * t;
        const d = Math.hypot(x - qx, y - qy);
        if (d < best) {
          best = d;
          out = [qx, qy];
        }
      }
      return out;
    }

    // --- Urti dell'auto contro gli oggetti ---
    function carContact(o) {
      if (!o.parts) return carContactAt(o.x, o.y, o.radius);
      // forma fatta di più cerchi: conta quello che entra di più
      const wp = o.type === "mobile" ? worldParts(o) : o.wparts || (o.wparts = worldParts(o));
      let best = null;
      for (const [px, py, r] of wp) {
        const c = carContactAt(px, py, r);
        if (!best || c.pen > best.pen) best = c;
      }
      return best || carContactAt(o.x, o.y, o.radius);
    }
    function carContactAt(ox, oy, radius) {
      // punto dell'auto (rettangolo) più vicino al centro del cerchio
      const s = car.getShape();
      const dx = ox - car.x;
      const dy = oy - car.y;
      const along = Math.max(-car.halfLength, Math.min(car.halfLength, dx * s.fwd[0] + dy * s.fwd[1]));
      const lat = Math.max(-car.halfWidth, Math.min(car.halfWidth, dx * s.right[0] + dy * s.right[1]));
      const px = car.x + s.fwd[0] * along + s.right[0] * lat;
      const py = car.y + s.fwd[1] * along + s.right[1] * lat;
      let nx = ox - px;
      let ny = oy - py;
      let d = Math.hypot(nx, ny);
      if (d < 1e-4) {
        nx = s.fwd[0];
        ny = s.fwd[1];
        d = 0;
      } else {
        nx /= d;
        ny /= d;
      }
      return { pen: radius - d, nx, ny, px, py };
    }

    function collideCar() {
      for (const o of items.values()) {
        if (o.type !== "mobile" && !(o.solid && !o.fallen)) continue;
        if (Math.abs(o.x - car.x) > 7 || Math.abs(o.y - car.y) > 7) continue;
        const c = carContact(o);
        if (c.pen <= 0) continue;
        if (o.type === "mobile") {
          // l'auto spinge l'oggetto: urto tra due masse
          const res = car.applyImpact([-c.nx * c.pen, -c.ny * c.pen], { material: "oggetto", mass: o.mass, vel: [o.vx, o.vy] });
          const share = res.share;
          o.x += c.nx * c.pen * (1 - share) + c.nx * 0.02;
          o.y += c.ny * c.pen * (1 - share) + c.ny * 0.02;
          o.vx += res.dv[0];
          o.vy += res.dv[1];
          const sp = Math.hypot(o.vx, o.vy);
          // i leggeri girano tanto, i pesanti quasi niente
          o.spin += (Math.random() - 0.5) * sp * (0.2 + 1.3 * Math.min(1, 25 / o.mass));
          const tip = TIP_SPEED[o.kind];
          if (tip && sp > tip && !o.tipped) {
            o.tipped = true;
            o.tipDir = Math.atan2(o.vx, o.vy); // cade nel verso della spinta
          }
          car.setImpactPoint(c.px, c.py);
          remember(o);
        } else if (o.breakable) {
          // idranti, parchimetri e paletti: presi forte si piegano a terra
          const [vx, vy] = car.worldVelocity();
          const vn = vx * c.nx + vy * c.ny;
          const need = o.kind === "paletto" ? 6 : 5;
          if (vn > need) {
            car.applyImpact([-c.nx * c.pen, -c.ny * c.pen], { material: "palo", mass: o.kind === "idrante" ? 200 : 90, vel: [0, 0] });
            o.fallen = true;
            o.fallDir = Math.atan2(vx, vy);
            if (o.kind === "idrante") o.waterT = 12; // getto d'acqua per qualche secondo
            remember(o);
            const fx = getCar3d() && getCar3d().effects();
            if (fx) fx.sparks(c.px, c.py, 6, 0, 0);
          } else car.applyImpact([-c.nx * c.pen, -c.ny * c.pen], { material: "palo" });
          car.setImpactPoint(c.px, c.py);
        } else if (o.type === "palo") {
          const [vx, vy] = car.worldVelocity();
          const vn = vx * c.nx + vy * c.ny;
          if (vn > 4.2) {
            // preso forte: si piega e cade nella direzione dell'auto
            car.applyImpact([-c.nx * c.pen, -c.ny * c.pen], { material: "palo", mass: 320, vel: [0, 0] });
            o.fallen = true;
            o.fallDir = Math.atan2(vx, vy);
            car.setImpactPoint(c.px, c.py);
            remember(o);
            const fx = getCar3d() && getCar3d().effects();
            if (fx) fx.sparks(c.px, c.py, 12, 0, 0);
          } else {
            car.applyImpact([-c.nx * c.pen, -c.ny * c.pen], { material: "palo" });
            car.setImpactPoint(c.px, c.py);
          }
        } else {
          // altri oggetti fissi: edicola (muro), pensilina e rastrelliera
          // (tubi), campane (plastica), ringhiera (cede se presa forte)
          const res = car.applyImpact([-c.nx * c.pen, -c.ny * c.pen], { material: o.material || "muro" });
          car.setImpactPoint(c.px, c.py);
          if (o.kind === "ringhiera" && res && res.broken) {
            const [vx, vy] = car.worldVelocity();
            o.fallen = true;
            // cade dal lato verso cui la spinge l'auto
            const fz = vx * Math.sin(o.heading) + vy * Math.cos(o.heading);
            o.fallDir = fz >= 0 ? o.heading : o.heading + Math.PI;
            remember(o);
            const fx = getCar3d() && getCar3d().effects();
            if (fx) fx.sparks(c.px, c.py, 8, 0, 0);
          }
        }
      }
    }

    function remember(o) {
      const st = { x: o.x, y: o.y, heading: o.heading, tipped: o.tipped, fallen: o.fallen, fallDir: o.fallDir, fallAngle: o.fallAngle, vx: 0, vy: 0 };
      if (o.tipDir !== undefined) st.tipDir = o.tipDir;
      moved.set(o.key, st);
    }

    // Oggetti che scivolano dopo l'urto: attrito, rotazione, palazzi.
    function stepMobiles(dt) {
      for (const o of items.values()) {
        if (o.type === "palo" && o.fallen && o.fallAngle < Math.PI / 2 - 0.05) {
          o.fallAngle = Math.min(Math.PI / 2 - 0.05, o.fallAngle + dt * (1 + o.fallAngle * 4));
          if (o.fallAngle >= Math.PI / 2 - 0.05) remember(o);
        }
        if (o.type !== "mobile") continue;
        const sp = Math.hypot(o.vx, o.vy);
        if (sp < 0.02 && Math.abs(o.spin) < 0.05) continue;
        const fric = (o.kind === "cassonetto" ? 3 : o.tipped ? 6 : 4.5) * dt;
        const k = sp > fric ? (sp - fric) / sp : 0;
        o.vx *= k;
        o.vy *= k;
        o.spin *= Math.max(0, 1 - 3 * dt);
        const nx = o.x + o.vx * dt;
        const ny = o.y + o.vy * dt;
        let blocked = false;
        if (ctx.buildingsNear) {
          for (const b of ctx.buildingsNear({ minX: nx - 1, minY: ny - 1, maxX: nx + 1, maxY: ny + 1 })) {
            if (window.World.pointInPolygon(nx, ny, b.ring)) {
              blocked = true;
              break;
            }
          }
        }
        // anche muri, siepi, recinzioni e acqua fermano gli oggetti
        if (!blocked) {
          for (const ob of world.data.obstacles) {
            const b = ob.bbox;
            if (nx < b.minX || nx > b.maxX || ny < b.minY || ny > b.maxY) continue;
            if (window.World.pointInPolygon(nx, ny, ob.ring)) {
              blocked = true;
              break;
            }
          }
        }
        if (blocked) {
          o.vx *= -0.3;
          o.vy *= -0.3;
        } else {
          o.x = nx;
          o.y = ny;
        }
        o.heading += o.spin * dt;
        if (!isFinite(o.x) || !isFinite(o.y) || !isFinite(o.heading)) {
          // non deve succedere: si rimette fermo dov'era
          const st = moved.get(o.key);
          o.vx = o.vy = o.spin = 0;
          o.heading = 0;
          if (st && isFinite(st.x) && isFinite(st.y)) {
            o.x = st.x;
            o.y = st.y;
          } else {
            moved.delete(o.key);
            remove(o.key);
            continue;
          }
        }
        hitOthers(o);
        if (sp < 0.05) remember(o);
      }
    }

    // Un oggetto in corsa urta gli altri: si dividono la spinta secondo le
    // masse (urto poco elastico); contro pali e oggetti fissi rimbalza.
    function hitOthers(o) {
      const sp = Math.hypot(o.vx, o.vy);
      if (sp < 0.3) return;
      for (const q of items.values()) {
        if (q === o) continue;
        const mobile = q.type === "mobile";
        if (!mobile && !(q.solid && !q.fallen)) continue;
        if (Math.abs(q.x - o.x) > 4 || Math.abs(q.y - o.y) > 4) continue;
        // il cerchio di q più vicino (le forme lunghe ne hanno più d'uno)
        let qx = q.x;
        let qy = q.y;
        let qr = q.radius || 0.3;
        if (q.parts && !mobile) {
          let bd = Infinity;
          for (const [px, py, r] of q.wparts || (q.wparts = worldParts(q))) {
            const dd = Math.hypot(px - o.x, py - o.y) - r;
            if (dd < bd) {
              bd = dd;
              qx = px;
              qy = py;
              qr = r;
            }
          }
        }
        const dx = qx - o.x;
        const dy = qy - o.y;
        const R = (o.radius || 0.5) + qr;
        if (Math.abs(dx) > R || Math.abs(dy) > R) continue;
        const d = Math.hypot(dx, dy);
        if (d >= R || d < 1e-4) continue;
        const nx = dx / d;
        const ny = dy / d;
        const rel = (o.vx - (q.vx || 0)) * nx + (o.vy - (q.vy || 0)) * ny;
        const pen = R - d;
        if (mobile) {
          const mo = o.mass;
          const mq = q.mass;
          const tot = mo + mq;
          o.x -= nx * pen * (mq / tot);
          o.y -= ny * pen * (mq / tot);
          q.x += nx * pen * (mo / tot);
          q.y += ny * pen * (mo / tot);
          if (rel > 0) {
            const j = (1.3 * rel) / (1 / mo + 1 / mq); // restituzione 0,3
            o.vx -= (j / mo) * nx;
            o.vy -= (j / mo) * ny;
            q.vx += (j / mq) * nx;
            q.vy += (j / mq) * ny;
            q.spin += (Math.random() - 0.5) * (j / mq) * 1.2;
            const tip = TIP_SPEED[q.kind];
            const qs = Math.hypot(q.vx, q.vy);
            if (tip && qs > tip && !q.tipped) {
              q.tipped = true;
              q.tipDir = Math.atan2(q.vx, q.vy);
            }
            remember(q);
          }
        } else {
          o.x -= nx * pen;
          o.y -= ny * pen;
          if (rel > 0) {
            o.vx -= 1.3 * rel * nx;
            o.vy -= 1.3 * rel * ny;
          }
        }
      }
    }

    // --- Sobbalzi: tombini e dossi ---
    function bumps(t) {
      const s = car.getShape();
      const speed = Math.abs(car.u);
      if (speed < 1) return;
      for (const o of items.values()) {
        if (o.type !== "tombino" && o.type !== "dosso") continue;
        if (Math.abs(o.x - car.x) > 4 || Math.abs(o.y - car.y) > 4) continue;
        const dx = o.x - car.x;
        const dy = o.y - car.y;
        const along = dx * s.fwd[0] + dy * s.fwd[1];
        const lat = dx * s.right[0] + dy * s.right[1];
        if (o.type === "tombino") {
          // una ruota ci passa sopra
          const onWheel = Math.abs(Math.abs(lat) - car.halfWidth * 0.8) < 0.45;
          if (onWheel && Math.abs(along) < 0.3 && t - o.hitAt > 0.6) {
            o.hitAt = t;
            car.bump(0.12 + Math.min(0.35, speed / 40));
          }
        } else {
          // dosso: si attraversa la fascia
          const across = (car.x - o.x) * o.dir[0] + (car.y - o.y) * o.dir[1];
          if (Math.abs(across) < 0.5 && Math.abs(lat) < o.hw + 1 && t - o.hitAt > 0.8) {
            o.hitAt = t;
            car.bump(0.25 + Math.min(1.6, (speed * speed) / 140));
            if (speed > 14) message("Dosso preso forte");
          }
        }
      }
    }

    // --- Zone di velocità: media sul tratto, record salvato ---
    function speedZones(dt) {
      if (zoneRun) {
        const z = zoneRun.zone;
        zoneRun.time += dt;
        const along = (car.x - z.start[0]) * z.dir[0] + (car.y - z.start[1]) * z.dir[1];
        const lat = Math.abs((car.x - z.start[0]) * z.dir[1] - (car.y - z.start[1]) * z.dir[0]);
        if (lat > z.hw + 6 || along < -5 || zoneRun.time > 60) {
          zoneRun = null;
          return;
        }
        if (along >= z.length) {
          const kmh = (z.length / zoneRun.time) * 3.6;
          if (ctx.onZone) ctx.onZone(z.key, kmh);
          zoneRun = null;
        }
        return;
      }
      for (const z of zones.values()) {
        const along = (car.x - z.start[0]) * z.dir[0] + (car.y - z.start[1]) * z.dir[1];
        const lat = Math.abs((car.x - z.start[0]) * z.dir[1] - (car.y - z.start[1]) * z.dir[0]);
        const fwd = car.getShape().fwd;
        const aligned = fwd[0] * z.dir[0] + fwd[1] * z.dir[1] > 0.7;
        if (along > 0 && along < 4 && lat < z.hw + 1 && aligned && car.u > 3) {
          zoneRun = { zone: z, time: 0 };
          message("Zona di velocità: tieni giù!");
          return;
        }
      }
    }

    // --- Posti speciali: si entra fermandosi nel cerchio ---
    function placeHere() {
      for (const p of places) {
        if (Math.hypot(p.x - car.x, p.y - car.y) < 4.5) return p;
      }
      return null;
    }

    // --- Disegno ---
    // 0.8: lampioni che si accendono uno alla volta al crepuscolo (ognuno
    // con la sua soglia, mentre il sole scende da +4° a -6°) e restano
    // accesi di notte; alone più largo e caldo, più forte e allungato sulla
    // strada bagnata e più largo nella nebbia; il lampione doppio illumina
    // da tutti e due i bracci.
    let lampAge = 1;
    let lampDusk = 0; // 0..1: quanta parte del crepuscolo è passata
    function lampOn(o) {
      if (o.fallen) return false;
      if (world.night) return true;
      if (lampDusk <= 0) return false;
      return hash(o.x * 0.1, o.y * 0.1, 31) < lampDusk;
    }
    function updateLampDusk(dt) {
      lampAge += dt;
      if (lampAge < 0.5) return;
      lampAge = 0;
      lampTick = true;
      let el = typeof world.sunElevation === "number" ? world.sunElevation : undefined;
      if (el === undefined && typeof world.sun === "function") {
        try {
          el = world.sun().el;
        } catch (e) {
          el = undefined;
        }
      }
      if (typeof el === "number" && isFinite(el)) {
        const deg = (el * 180) / Math.PI;
        lampDusk = Math.max(0, Math.min(1, (4 - deg) / 10));
      } else lampDusk = world.preset === "dusk" ? 0.6 : 0;
      // nella nebbia fitta e coi temporali si accendono prima
      if (world.weather === "nebbia" || world.weather === "pioggia" || world.weather === "neve") lampDusk = Math.min(1, lampDusk * 1.5 + (world.preset === "day" ? 0 : 0.2));
    }
    let lampTick = true; // lampDusk ricalcolato: si rifà lo stato dei lampioni
    function lampGlow(o, which) {
      let gl = o[which];
      if (!gl) {
        gl = window.Meshes.wallGlow(o.led ? 0xe6eeff : 0xffcf75);
        gl.root.rotation.x = -Math.PI / 2;
        scene.add(gl.root);
        o[which] = gl;
      }
      return gl;
    }
    function render(dt, pose) {
      updateLampDusk(dt || 0);
      const wetK = Math.min(1, wetness);
      const fogK = world.weather === "nebbia" ? 1 : 0;
      // 1.0: valori uguali per tutti, calcolati una volta per fotogramma
      const tick = lampTick;
      lampTick = false;
      const night = world.night;
      const pSc = puddleScale();
      const pFrozen = puddleFrozen();
      const snowNow = typeof world.snowCover === "number" ? world.snowCover : 0;
      for (const o of items.values()) {
        if (!o.mesh) continue;
        const root = o.mesh.root;
        root.position.set(o.x - pose.x, 0, o.y - pose.y);
        root.rotation.set(0, o.heading || 0, 0);
        if (o.type === "mobile" && o.tipped) {
          // a terra nel verso in cui è stato spinto
          root.rotation.set(Math.PI / 2, o.tipDir !== undefined ? o.tipDir : o.heading || 0, 0, "YXZ");
          root.position.y = (o.mesh.radius || o.radius || 0.4) * 0.8;
        }
        if (o.type === "solido" && o.fallen) {
          // idrante, parchimetro o paletto piegato a terra
          root.rotation.set(Math.PI / 2 - 0.15, o.fallDir || 0, 0, "YXZ");
          root.position.y = 0.12;
        }
        if (o.type === "palo" && o.mesh.tilt) {
          root.rotation.set(0, o.fallen ? o.fallDir : o.heading, 0);
          o.mesh.tilt.rotation.x = o.fallen ? o.fallAngle : 0;
          if (tick || o.litNow === undefined) o.litNow = !!o.mesh.lamp && lampOn(o);
          const lit = o.litNow && !o.fallen;
          if (o.mesh.lamp) o.mesh.lamp.emissiveIntensity = lit ? 2.2 : 0.2;
          if (o.mesh.lamp) {
            // macchia di luce sotto la lampada (1 m avanti rispetto al palo;
            // il doppio ha i bracci a 1,45 m da una parte e dall'altra)
            const double = o.kind === "lampione doppio";
            const arms = double ? [["glow", 1.45], ["glow2", -1.45]] : [["glow", 1.05]];
            const size = 8 + 3 * fogK + 1.5 * wetK;
            for (const [which, d] of arms) {
              const gl = lampGlow(o, which);
              gl.root.visible = lit;
              gl.mat.opacity = lit ? 0.32 + 0.18 * wetK : 0;
              // sull'asfalto bagnato il riflesso si allunga lungo la strada
              gl.root.scale.set(size, size * (1 + 0.6 * wetK), 1);
              // piatta a terra, allungata lungo la strada (perpendicolare al braccio)
              gl.root.rotation.set(-Math.PI / 2, 0, (o.heading || 0) + Math.PI / 2);
              gl.root.position.set(o.x + Math.sin(o.heading) * d - pose.x, 0.04, o.y + Math.cos(o.heading) * d - pose.y);
            }
          }
        }
        if (o.type === "pozza") {
          root.visible = wetness > 0.15;
          o.mesh.mat.opacity = Math.min(0.75, wetness);
          // si allarga mentre piove e si restringe asciugando
          const sc = pSc;
          root.scale.set(sc, 1, sc);
          // gelata: chiara e opaca, niente riflessi
          const frozen = pFrozen;
          if (o.frozen !== frozen && o.mesh.mat.color) {
            o.frozen = frozen;
            o.mesh.mat.color.setHex(frozen ? 0xbfd0dc : 0x23272e);
            o.mesh.mat.shininess = frozen ? 40 : 200;
          }
          o.mesh.mat.emissive && o.mesh.mat.emissive.setHex(night && !frozen ? 0x2a2418 : 0x000000);
        }
        if (o.type === "decor") {
          // foglie coperte dalla neve; cumuli che crescono e si sciolgono
          if (o.kind === "foglie") root.visible = snowNow < 0.3;
          else {
            const k = Math.max(0, Math.min(1, (snowNow - 0.1) / 0.6));
            root.visible = k > 0.02;
            if (o.mesh.inner) o.mesh.inner.scale.y = 0.35 * k;
          }
        }
      }
      for (const z of zones.values()) {
        const ang = Math.atan2(z.dir[0], z.dir[1]);
        z.meshes[0].root.position.set(z.start[0] - pose.x, 0, z.start[1] - pose.y);
        z.meshes[1].root.position.set(z.end[0] - pose.x, 0, z.end[1] - pose.y);
        z.meshes[0].root.rotation.y = ang;
        z.meshes[1].root.rotation.y = ang;
      }
    }

    // Pozzanghere: più grandi col bagnato pieno; gelano con la neve a terra
    // e il freddo (world.snowCover c'è dalla 0.7; senza, mai gelate).
    function puddleScale() {
      return 0.45 + 0.55 * Math.min(1, wetness);
    }
    function puddleFrozen() {
      const snow = typeof world.snowCover === "number" ? world.snowCover : 0;
      return snow > 0.3 && (world.night || world.preset === "dawn");
    }
    function puddleHit(o) {
      const sc = puddleScale();
      return Math.hypot(o.x - car.x, o.y - car.y) < o.w * sc + car.halfWidth * 0.6;
    }

    // Spruzzi: l'auto che passa forte su una pozzanghera alza l'acqua dai
    // due lati; un idrante abbattuto butta acqua per qualche secondo.
    let splashAcc = 0;
    function splashes(dt) {
      const fx = getCar3d() && getCar3d().effects && getCar3d().effects();
      if (!fx || !fx.spray) return;
      const speed = Math.abs(car.u);
      if (wetness > 0.3 && speed > 6 && !puddleFrozen()) {
        for (const o of items.values()) {
          if (o.type !== "pozza") continue;
          if (Math.abs(o.x - car.x) > 5 || Math.abs(o.y - car.y) > 5) continue;
          if (!puddleHit(o)) continue;
          splashAcc += dt * speed * 1.2;
          const s = car.getShape();
          const [vx, vy] = car.worldVelocity();
          while (splashAcc > 1) {
            splashAcc -= 1;
            for (const side of [-1, 1]) {
              const px = car.x + s.right[0] * side * car.halfWidth * 1.1;
              const py = car.y + s.right[1] * side * car.halfWidth * 1.1;
              fx.spray(px, py, speed * 1.4, s.right[0] * side * 3 + vx * 0.3, s.right[1] * side * 3 + vy * 0.3);
            }
          }
          break;
        }
      }
      for (const o of items.values()) {
        if (!o.waterT || o.waterT <= 0) continue;
        o.waterT -= dt;
        if (Math.abs(o.x - fc.x) > NEAR || Math.abs(o.y - fc.y) > NEAR) continue;
        const n = Math.random() < 0.6 ? 2 : 1;
        for (let i = 0; i < n; i++) fx.spray(o.x, o.y, 30 * Math.max(0.2, Math.min(1, o.waterT / 6)), 0, 0);
      }
    }

    let clock = 0;
    let scanPos = null;
    let scanRoads = null;
    return {
      update(dt, info) {
        fc = info && info.focus && isFinite(info.focus.x) && isFinite(info.focus.y) ? info.focus : { x: car.x, y: car.y };
        if (!ensureScene()) return;
        if (!(dt > 0) || !isFinite(dt)) dt = 0;
        clock += dt;
        // la strada si bagna in fretta con la pioggia e si asciuga in qualche
        // minuto; la neve che si scioglie bagna anche lei
        const raining = world.weather === "pioggia";
        const melting = typeof world.snowCover === "number" && world.snowCover > 0.05 && world.weather !== "neve" && !puddleFrozen();
        wetness = raining ? Math.min(1, wetness + dt / 20) : melting ? Math.min(0.7, wetness + dt / 120) : Math.max(0, wetness - dt / 240);
        scanAge += dt;
        // si rilegge solo se l'auto si è spostata di 10 m, se sono arrivati
        // dati nuovi o comunque ogni 4 s
        const roadsNow = world.data.roads;
        const movedFar = !scanPos || Math.hypot(fc.x - scanPos[0], fc.y - scanPos[1]) > 10;
        if (scanAge > 1 && roadsNow.length && (movedFar || roadsNow !== scanRoads || scanAge > 4)) {
          // dopo un salto lungo (cambio di posto, riavvio) lo schermo è
          // passato dal nero: gli oggetti vicini si mettono subito tutti
          if (scanPos && Math.hypot(fc.x - scanPos[0], fc.y - scanPos[1]) > 150) scansDone = 0;
          scanAge = 0;
          scanPos = [fc.x, fc.y];
          scanRoads = roadsNow;
          scan();
          scansDone++;
        }
        stepMobiles(dt);
        splashes(dt);
        bumps(clock);
        speedZones(dt);
        const p = placeHere();
        const key = p ? p.key : "";
        if (key !== lastPlaceMsg) {
          lastPlaceMsg = key;
          if (p && ctx.onPlace) ctx.onPlace(p, true);
        }
      },
      // Dopo il passo della fisica: urti con oggetti e pali.
      collide() {
        if (scene) collideCar();
      },
      get wetness() {
        return wetness;
      },
      // Pozzanghera sotto le ruote? (aquaplaning)
      puddleUnderCar() {
        if (wetness < 0.3 || puddleFrozen()) return false;
        for (const o of items.values()) {
          if (o.type !== "pozza") continue;
          if (Math.abs(o.x - car.x) > 6 || Math.abs(o.y - car.y) > 6) continue;
          if (puddleHit(o)) return true;
        }
        return false;
      },
      placeHere,
      places: () => places,
      nearestPlace(kind, x, y) {
        let best = null;
        let bestD = Infinity;
        for (const p of places) {
          if (p.kind !== kind) continue;
          const d = Math.hypot(p.x - x, p.y - y);
          if (d < bestD) {
            bestD = d;
            best = p;
          }
        }
        return best;
      },
      roadLimit(cls) {
        return DEFAULT_LIMIT[cls] || 50;
      },
      halfWidth: (cls) => HALF_WIDTH[cls] || 0,
      // panchine vicine (per i pedoni che si siedono)
      benches() {
        const out = [];
        for (const o of items.values()) if (o.bench && !o.tipped) out.push(o);
        return out;
      },
      DRIVABLE,
      minimapDots() {
        const colors = { nascondiglio: "#8a4fd0", vernice: "#f06a14", benzina: "#19a974", ospedale: "#ffffff" };
        const out = places.map((p) => ({ x: p.x, y: p.y, color: colors[p.kind], r: 4.5, square: true }));
        for (const z of zones.values()) {
          out.push({ x: z.start[0], y: z.start[1], color: "#ffffff", r: 2.5 });
          out.push({ x: z.end[0], y: z.end[1], color: "#111111", r: 2.5 });
        }
        return out;
      },
      // oggetti mobili vicini a un punto (fari e lampeggianti li ignorano)
      items,
    };
  }

  window.Props = { create, HALF_WIDTH, DEFAULT_LIMIT };
})();
