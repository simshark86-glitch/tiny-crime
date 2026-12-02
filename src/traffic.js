// ============================================================================
// TRAFFICO E VITA DELLA CITTÀ — sulle strade vere della mappa:
//   auto, autobus, fattorini in motorino, ciclisti, tram sui binari dei tram,
//   ambulanze con la sirena (il traffico si accosta), pedoni sui marciapiedi
//   e nelle zone pedonali, piccioni nelle piazze, un vigile a un incrocio,
//   semafori veri (posizioni dai dati della mappa) che il traffico rispetta,
//   incidenti tra auto, strade chiuse per eventi, ore di punta.
//   Polizia: con le infrazioni sale il livello di ricercato (stelle); le
//   pattuglie inseguono sulle strade; lontano dalla polizia le stelle calano.
// Le persone non si fanno mai male: si scansano, al massimo inciampano.
// 0.4.0: urti con le masse vere (le auto colpite girano e scivolano),
// testimoni che chiamano la polizia, posti di blocco, elicottero, luce dei
// lampeggianti sui palazzi, imprevisti (inseguimenti, auto in panne).
// ============================================================================

(function () {
  const RG = () => window.RoadGraph;
  const DRIVABLE = new Set(["motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link", "street", "street_limited", "service"]);
  const SPEED_BY_CLASS = { motorway: 30, trunk: 22, primary: 14, secondary: 14, tertiary: 12, street: 9, street_limited: 6, service: 5 };
  const SPAWN_MIN = 70;
  const SPAWN_MAX = 170;
  const DESPAWN = 230;
  const LIGHT_CYCLE = 40;
  const MASS = { bus: 12000, tram: 35000, bici: 95, fattorino: 180, ambulanza: 2600, polizia: 1300 };
  // 0.7.0: importanza delle strade per le precedenze (chi viene dalla strada
  // più importante passa; a pari importanza si dà la precedenza a destra).
  const RANK = { motorway: 6, motorway_link: 5, trunk: 5, trunk_link: 4, primary: 4, primary_link: 3, secondary: 3, secondary_link: 2, tertiary: 2, tertiary_link: 1, street: 1, street_limited: 0, service: 0 };
  // strade a senso unico abbastanza larghe per due corsie (si sorpassa)
  const MULTI = new Set(["motorway", "trunk", "primary"]);
  // quanto traffico c'è per tipo di strada (più auto sulle strade grandi)
  const CAR_W = { motorway: 1, motorway_link: 0.8, trunk: 1, trunk_link: 0.8, primary: 1, primary_link: 0.8, secondary: 0.9, secondary_link: 0.7, tertiary: 0.75, tertiary_link: 0.6, street: 0.5, street_limited: 0.25, service: 0.12 };
  // 0.8.0: accelerazione massima per tipo (m/s²): i mezzi pesanti partono piano
  const ACCEL = { bus: 1.1, tram: 1.0, bici: 1.3, fattorino: 2.6, scooter: 2.6, ambulanza: 2.5, polizia: 2.8 };
  // 0.8.0: accelerazione laterale sopportata in curva (m/s²): bus, tram e
  // furgoni affrontano le curve più piano delle auto
  const LAT_ACC = { bus: 1.6, tram: 1.4, bici: 2.2, fattorino: 3.2, scooter: 3.2, ambulanza: 2.6 };
  // 0.8.0: strade dove si parcheggia lungo il marciapiede
  const PARK_CLS = new Set(["street", "street_limited", "tertiary"]);

  function rnd(a, b) {
    return a + Math.random() * (b - a);
  }

  function pick(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  // I tratti si ricostruiscono ogni 2 s: si riconoscono dai loro estremi.
  function ekey(e) {
    return e.a.k < e.b.k ? `${e.a.k}|${e.b.k}` : `${e.b.k}|${e.a.k}`;
  }

  function obb(x, y, hx, hy, halfL, halfW) {
    const rx = hy;
    const ry = -hx;
    return [
      [x + hx * halfL + rx * halfW, y + hy * halfL + ry * halfW],
      [x + hx * halfL - rx * halfW, y + hy * halfL - ry * halfW],
      [x - hx * halfL - rx * halfW, y - hy * halfL - ry * halfW],
      [x - hx * halfL + rx * halfW, y - hy * halfL + ry * halfW],
    ];
  }

  function create(ctx) {
    const { car, world, audio, getCar3d, message, origin } = ctx;
    const S = window.GameSettings.settings;
    const STATS = window.GameSettings.stats;
    const CU = window.CollisionUtils;

    let scene = null;
    let graph = null; // strade per i veicoli
    let footGraph = null; // marciapiedi e zone pedonali
    let bikeGraph = null; // ciclabili e strade
    let tramGraph = null; // binari dei tram
    let graphAge = Infinity;
    let clusters = []; // semafori raggruppati per incrocio
    let clock = 0;
    let nextId = 1;
    const vehicles = [];
    const peds = [];
    const birds = [];
    const lightMeshes = new Map(); // chiave semaforo → mesh
    let vigile = null;
    let event = null; // strada chiusa
    let eventTimer = rnd(60, 180);
    let ambulanceTimer = rnd(60, 150);
    const closed = new Set(); // tratti chiusi (id)

    // Ricercato
    let wanted = 0;
    let calmTimer = 0;
    let bustTimer = 0;
    let everChased = false;
    let lastInfraction = -10;
    let lastSignalPassed = null;
    let speedingTimer = 0;
    const wantedEl = document.getElementById("wanted");
    let pendingCall = null; // testimone al telefono
    let roadblock = null;
    let roadblockTimer = 0;
    let heli = null;
    let happeningTimer = rnd(60, 90); // il primo imprevisto arriva presto
    let happening = null; // imprevisto in corso
    const glows = []; // luci dei lampeggianti sui muri
    let glowAge = 0;
    let smokeAge = 0;
    // 0.7.0: cosa sa la polizia (ultimo avvistamento) e com'è il giro corrente
    let seenT = -100; // quando qualcuno (pattuglia, elicottero) ti ha visto l'ultima volta
    let lastSeen = null; // dove ti hanno visto
    let foVx = 0; // velocità di chi scappa (per tagliargli la strada)
    let foVy = 0;
    let prevFo = null;
    let shapeNow = null; // forma dell'auto del giocatore, letta una volta per giro
    let hornNow = false; // clacson del giocatore premuto
    let playerCrash = null; // botta forte del giocatore: i curiosi si girano
    const crashSites = []; // incidenti vicini da guardare
    // 0.8.0
    let rescueCall = null; // incidente in attesa dell'ambulanza
    const crossers = []; // pedoni sulle strisce (o in attesa al bordo), per le auto
    let parkedCount = 0; // auto parcheggiate lungo le strade
    const MAX_PARKED = 10;
    // 1.0.0: il giocatore visto dal traffico (fermo in corsia, in attesa a un
    // incrocio, fermo per un buon motivo: semaforo, coda, pedoni)
    const playerObj = { kind: "giocatore", x: 0, y: 0, hx: 0, hy: 1, len: 4, width: 1.8, speed: 0 };
    let playerStillT = 0; // da quanto il giocatore è fermo
    let playerExcused = false; // fermo per un motivo: niente clacson
    let playerWaitNode = null; // incrocio senza semaforo dove aspetta di entrare
    let playerWaitT = 0;
    let playerWaitAge = 0;
    // 1.0.0: griglie per cercare veicoli e pedoni vicini senza scorrerli tutti
    const GRID = 70;
    let vGrid = null;
    let pGrid = null;
    const sirensNear = []; // mezzi con la sirena vicini (i pedoni si girano)
    const sirenList = []; // tutti i mezzi con la sirena (chi è davanti si accosta)
    let taxiShare = 0.07; // quota di taxi tra le auto nuove (di più la sera)
    let vanShare = 0.06; // quota di furgoni (meno di notte)
    const focus =() => (ctx.focus ? ctx.focus() : { x: car.x, y: car.y, speedKmh: car.speedKmh });

    function ensureScene() {
      if (scene) return true;
      const c3 = getCar3d();
      if (!c3 || !c3.scene()) return false;
      scene = c3.scene();
      c3.addUpdater(render);
      return true;
    }

    // --- Grafi dalle linee lette dal mondo ---
    function rebuildGraphs() {
      const roads = world.data.roads;
      const toLine = (r) => ({ pts: r.pts, cls: r.cls, type: r.type, oneway: r.oneway });
      graph = RG().build(roads.filter((r) => DRIVABLE.has(r.cls) && r.structure !== "tunnel").map(toLine));
      footGraph = RG().build(roads.filter((r) => r.cls === "path" || r.cls === "pedestrian").map((r) => ({ ...toLine(r), oneway: false })));
      bikeGraph = RG().build(roads.filter((r) => (r.cls === "path" && r.type === "cycleway") || r.cls === "street" || r.cls === "street_limited").map((r) => ({ ...toLine(r), oneway: r.cls === "path" ? false : r.oneway })));
      tramGraph = RG().build(world.data.rails.filter((r) => r.type === "tram").map((r) => ({ pts: r.pts, cls: "tram", oneway: false })));
      // tratti già occupati: i veicoli tengono il loro (il riferimento non si perde)
      clusters = buildClusters(world.data.signals);
    }

    // ------------------------------------------------------------------
    // 0.9.0: ARREDO FISSO MAI IN CARREGGIATA
    // Semafori, transenne, vigile e auto parcheggiate non stanno mai sulla
    // carreggiata di una strada percorribile (entro mezza larghezza + 0,6 m
    // dalla sua linea centrale), né dentro un palazzo o nell'acqua. I tratti
    // delle strade stanno in una griglia, così il controllo costa poco.
    // ------------------------------------------------------------------
    const HALF_WIDTH = { motorway: 9, trunk: 8, primary: 7, secondary: 6, tertiary: 5.5, street: 4.5, residential: 4.5, street_limited: 3.5, service: 3.5 };
    const ROAD_MARGIN = 0.6; // distanza minima dal bordo della carreggiata
    function halfOf(cls) {
      if (HALF_WIDTH[cls] !== undefined) return HALF_WIDTH[cls];
      const base = String(cls || "").replace("_link", "");
      if (HALF_WIDTH[base] !== undefined) return HALF_WIDTH[base] * 0.75; // rampe: più strette
      return 4.5;
    }
    const CELL = 24; // lato delle celle della griglia (m)
    const SEG_PAD = 7; // ogni tratto sta nelle celle entro mezza larghezza + 7 m
    const NO_SEGS = [];
    let segIdx = null;
    const cellKey = (ix, iy) => (ix + 60000) * 200000 + (iy + 60000);
    function segIndex() {
      const roads = world.data.roads;
      const rails = world.data.rails || NO_SEGS;
      if (segIdx && segIdx.roads === roads && segIdx.rails === rails && segIdx.n === roads.length && segIdx.nr === rails.length) return segIdx;
      const cells = new Map();
      let count = 0;
      const add = (ax, ay, bx, by, half, road) => {
        if (!Number.isFinite(ax + ay + bx + by)) return;
        const pad = half + SEG_PAD;
        const x0 = Math.floor((Math.min(ax, bx) - pad) / CELL);
        const x1 = Math.floor((Math.max(ax, bx) + pad) / CELL);
        const y0 = Math.floor((Math.min(ay, by) - pad) / CELL);
        const y1 = Math.floor((Math.max(ay, by) + pad) / CELL);
        if ((x1 - x0 + 1) * (y1 - y0 + 1) > 3000) return; // tratto assurdo: si salta
        const s = { ax, ay, bx, by, half, road, id: count++ };
        for (let ix = x0; ix <= x1; ix++) {
          for (let iy = y0; iy <= y1; iy++) {
            // solo le celle davvero vicine al tratto (le diagonali lunghe non riempiono il rettangolo)
            const cx = (ix + 0.5) * CELL;
            const cy = (iy + 0.5) * CELL;
            if (window.World.distToSegment(cx, cy, ax, ay, bx, by) > pad + CELL * 0.71) continue;
            const k = cellKey(ix, iy);
            const list = cells.get(k);
            if (list) list.push(s);
            else cells.set(k, [s]);
          }
        }
      };
      for (const r of roads) {
        if (!DRIVABLE.has(r.cls) || r.structure === "tunnel" || !r.pts) continue;
        const h = halfOf(r.cls);
        for (let i = 0; i < r.pts.length - 1; i++) add(r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1], h, r);
      }
      // binari del tram: niente pali né auto parcheggiate sopra
      for (const r of rails) {
        if (r.type !== "tram" || !r.pts) continue;
        for (let i = 0; i < r.pts.length - 1; i++) add(r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1], 1.6, null);
      }
      segIdx = { roads, rails, n: roads.length, nr: rails.length, cells, count };
      return segIdx;
    }
    function segsNear(x, y) {
      return segIndex().cells.get(cellKey(Math.floor(x / CELL), Math.floor(y / CELL))) || NO_SEGS;
    }
    // Distanza dal bordo della carreggiata più vicina (negativa = dentro).
    // `skip(seg)` esclude dei tratti (per esempio la strada su cui sta l'oggetto).
    function clearance(x, y, skip) {
      let best = Infinity;
      for (const s of segsNear(x, y)) {
        if (skip && skip(s)) continue;
        const d = window.World.distToSegment(x, y, s.ax, s.ay, s.bx, s.by) - s.half;
        if (d < best) best = d;
      }
      return best;
    }
    // Il punto (con un raggio r) cade dentro un palazzo o nell'acqua?
    function inBuilding(x, y, r) {
      const W = window.World;
      if (!W || !W.pointInPolygon) return false;
      const pts = r > 0 ? [[x, y], [x + r, y], [x - r, y], [x, y + r], [x, y - r]] : [[x, y]];
      const bb = { minX: x - r - 0.1, minY: y - r - 0.1, maxX: x + r + 0.1, maxY: y + r + 0.1 };
      const hit = (o) => {
        const b = o.bbox;
        if (b && (b.maxX < bb.minX || b.minX > bb.maxX || b.maxY < bb.minY || b.minY > bb.maxY)) return false;
        return pts.some(([px, py]) => W.pointInPolygon(px, py, o.ring));
      };
      if (ctx.buildingsNear) for (const b of ctx.buildingsNear(bb)) if (b.ring && hit(b)) return true;
      for (const o of world.data.obstacles || NO_SEGS) if (o.kind === "acqua" && o.ring && hit(o)) return true;
      return false;
    }
    // Posto valido per un oggetto fisso: fuori da ogni carreggiata e dai palazzi.
    function offRoad(x, y, r, skip) {
      return Number.isFinite(x) && Number.isFinite(y) && clearance(x, y, skip) >= ROAD_MARGIN && !inBuilding(x, y, r || 0);
    }
    // Il tratto passa per il punto (x, y)? (la strada su cui sta l'oggetto)
    const ownRoad = (x, y) => (s) => window.World.distToSegment(x, y, s.ax, s.ay, s.bx, s.by) < 0.6;
    // C'è un marciapiede (linea pedonale) vicino?
    function sidewalkNear(x, y) {
      return !!world.nearestRoad(x, y, 5, (r) => r.cls === "path" || r.cls === "pedestrian" || r.cls === "footway");
    }
    const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    // angolo `a` tenuto entro `lim` da `around`
    function clampAngle(a, around, lim) {
      const d = Math.atan2(Math.sin(a - around), Math.cos(a - around));
      return around + Math.max(-lim, Math.min(lim, d));
    }

    // Incroci con semaforo. 0.9.0: un registro tiene gli stessi incroci tra
    // una lettura della mappa e l'altra (fase dei colori, asse, pali): niente
    // semafori che cambiano colore di colpo né pali che saltano.
    const clusterReg = [];
    let clusterSeq = 1;
    let deepNightNow = false; // 1-5 di notte: gialli lampeggianti agli incroci minori
    function buildClusters(signals) {
      const raw = [];
      for (const p of signals) {
        if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
        let c = raw.find((k) => Math.hypot(k.x - p[0], k.y - p[1]) < 30);
        if (!c) {
          c = { x: p[0], y: p[1], pts: [] };
          raw.push(c);
        }
        c.pts.push(p);
        c.x = c.pts.reduce((s, q) => s + q[0], 0) / c.pts.length;
        c.y = c.pts.reduce((s, q) => s + q[1], 0) / c.pts.length;
      }
      const out = [];
      const used = new Set();
      for (const r of raw) {
        let c = null;
        let bd = 15;
        for (const k of clusterReg) {
          if (used.has(k)) continue;
          const d = Math.hypot(k.sx - r.x, k.sy - r.y);
          if (d < bd) {
            bd = d;
            c = k;
          }
        }
        if (!c) {
          // fase dal posto (arrotondato), non dall'ordine dei punti letti
          const seed = Math.abs(Math.sin(Math.round(r.x / 5) * 12.9898 + Math.round(r.y / 5) * 78.233)) * 43758.5453;
          c = { id: clusterSeq++, sx: r.x, sy: r.y, x: r.x, y: r.y, pts: r.pts, offset: (seed % 1) * LIGHT_CYCLE, ref: 0, refSet: false, poles: [], walk: [], corner: null, minor: false, sig: null, next: null, drawn: false };
          clusterReg.push(c);
        }
        c.sx = r.x;
        c.sy = r.y;
        c.pts = r.pts;
        used.add(c);
        out.push(c);
      }
      for (const c of out) refreshCluster(c);
      // il registro non cresce all'infinito: si dimenticano gli incroci lontani
      for (let i = clusterReg.length - 1; i >= 0; i--) {
        const k = clusterReg[i];
        if (!used.has(k) && Math.hypot(k.x - car.x, k.y - car.y) > 1500) clusterReg.splice(i, 1);
      }
      return out;
    }

    // Impronta delle strade attorno all'incrocio: se non cambia, pali e
    // bracci restano quelli già calcolati (niente conti ogni 2 s).
    function localSig(x, y) {
      const ix = Math.floor(x / CELL);
      const iy = Math.floor(y / CELL);
      const keys = new Set();
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const s of segIndex().cells.get(cellKey(ix + dx, iy + dy)) || NO_SEGS) {
            keys.add(`${Math.round(s.ax * 2)},${Math.round(s.ay * 2)},${Math.round(s.bx * 2)},${Math.round(s.by * 2)},${s.half}`);
          }
        }
      }
      let h = keys.size;
      for (const k of keys) for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) | 0;
      return `${Math.round(x)},${Math.round(y)}|${h}`;
    }

    function refreshCluster(c) {
      // centro: i nodi veri dell'incrocio (3 o più strade) vicino ai semafori;
      // con le strade doppie i nodi sono due e si prende il punto di mezzo
      if (graph && (c.nodeFor !== graph)) {
        c.nodeFor = graph;
        let sx = 0;
        let sy = 0;
        let n = 0;
        for (const node of graph.nodes.values()) {
          if (node.edges.length < 3) continue;
          if (Math.abs(node.x - c.sx) > 20 || Math.abs(node.y - c.sy) > 20) continue;
          if (Math.hypot(node.x - c.sx, node.y - c.sy) > 20) continue;
          sx += node.x;
          sy += node.y;
          n++;
        }
        c.x = n ? sx / n : c.sx;
        c.y = n ? sy / n : c.sy;
      }
      // asse principale: direzione della strada più vicina al centro (si fissa
      // la prima volta che si trova, così la fase non si ribalta)
      if (!c.refSet) {
        const r = world.nearestRoad(c.x, c.y, 25, (x) => DRIVABLE.has(x.cls));
        if (r) {
          let best = Infinity;
          for (let i = 0; i < r.pts.length - 1; i++) {
            const d = window.World.distToSegment(c.x, c.y, r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1]);
            if (d < best) {
              best = d;
              c.ref = Math.atan2(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1]);
            }
          }
          c.refSet = true;
        }
      }
      const sig = localSig(c.x, c.y);
      if (sig === c.sig) return;
      c.sig = sig;
      const f = furnitureFor(c);
      c.minor = f.minor;
      // pali nuovi: si cambiano subito se quelli di prima ora cadono in
      // carreggiata (la regola vale più di tutto), altrimenti solo fuori vista
      const stale = c.poles.some((p) => !offRoad(p.x, p.y, 0)) || c.walk.some((p) => !offRoad(p.x, p.y, 0));
      if (!c.drawn || stale) {
        c.poles = f.poles;
        c.walk = f.walk;
        c.corner = f.corner;
        c.next = null;
      } else c.next = f;
    }

    // Applica i pali nuovi quando nessuno li vede cambiare.
    function settle(c) {
      if (!c.next) return;
      const all = c.poles.concat(c.walk, c.next.poles, c.next.walk);
      if (c.drawn && !all.every((p) => outOfSight(p.x, p.y))) return;
      c.poles = c.next.poles;
      c.walk = c.next.walk;
      c.corner = c.next.corner;
      c.next = null;
    }

    // Bracci dell'incrocio: dove le strade attraversano un cerchio di 14 m
    // attorno al centro. Per ogni braccio: direzione vera del tratto (anche
    // negli incroci storti), mezza larghezza, se ci si arriva (i sensi unici
    // in uscita e la metà in uscita delle strade doppie non hanno semaforo).
    function armsOf(c) {
      const R = 14;
      const arms = [];
      const seen = new Set();
      const ix = Math.floor(c.x / CELL);
      const iy = Math.floor(c.y / CELL);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const s of segIndex().cells.get(cellKey(ix + dx, iy + dy)) || NO_SEGS) {
            if (!s.road || seen.has(s)) continue;
            seen.add(s);
            const fx = s.bx - s.ax;
            const fy = s.by - s.ay;
            const A = fx * fx + fy * fy;
            if (A < 1e-6) continue;
            const gx = s.ax - c.x;
            const gy = s.ay - c.y;
            const B = 2 * (fx * gx + fy * gy);
            const C = gx * gx + gy * gy - R * R;
            const disc = B * B - 4 * A * C;
            if (disc <= 0) continue;
            const sq = Math.sqrt(disc);
            const t1 = (-B - sq) / (2 * A);
            const t2 = (-B + sq) / (2 * A);
            const l = Math.sqrt(A);
            const ends = [];
            // capo a fuori dal cerchio: il braccio va verso a (ci si arriva da a)
            if (C > 0 && t1 >= 0 && t1 <= 1) ends.push({ t: t1, ux: -fx / l, uy: -fy / l, inbound: true });
            // capo b fuori dal cerchio: il braccio va verso b (sul senso unico se ne esce)
            const Cb = (s.bx - c.x) ** 2 + (s.by - c.y) ** 2 - R * R;
            if (Cb > 0 && t2 >= 0 && t2 <= 1) ends.push({ t: t2, ux: fx / l, uy: fy / l, inbound: !s.road.oneway });
            for (const e of ends) {
              const px = s.ax + fx * e.t;
              const py = s.ay + fy * e.t;
              const ang = Math.atan2(px - c.x, py - c.y);
              const arm = { ang, ux: e.ux, uy: e.uy, px, py, half: s.half, cls: s.road.cls, oneway: !!s.road.oneway, inbound: e.inbound };
              const j = arms.findIndex((a) => angDiff(a.ang, ang) < 0.45);
              if (j >= 0) {
                const a = arms[j];
                // bracci sovrapposti: vale quello in entrata, poi il più largo
                if ((!a.inbound && arm.inbound) || (a.inbound === arm.inbound && arm.half > a.half)) arms[j] = arm;
                continue;
              }
              arms.push(arm);
            }
          }
        }
      }
      return arms.slice(0, 8);
    }

    // Semafori (uno per braccio, sul marciapiede a destra di chi arriva,
    // all'altezza dello stop), ripetuti oltre l'incrocio sulle strade larghe,
    // semafori pedonali alle strisce e l'angolo per il vigile. Se il posto
    // ideale cade in carreggiata si prova più fuori sul marciapiede (fino a
    // 3 m) e più indietro lungo il braccio; se non c'è posto il palo non c'è.
    function furnitureFor(c) {
      const R = 14;
      const arms = armsOf(c);
      const poles = [];
      const walk = [];
      const free = (x, y, d) => !poles.some((p) => Math.hypot(p.x - x, p.y - y) < d) && !walk.some((p) => Math.hypot(p.x - x, p.y - y) < d);
      const ok = (x, y) => offRoad(x, y, 0.3);
      const findSpot = (a, rx, ry, backs, minGap) => {
        // strade strette senza marciapiede (servizio, accessi): niente semaforo
        const narrow = a.cls === "service" || a.cls === "street_limited";
        for (const back of backs) {
          const qx = a.px + a.ux * (back - R);
          const qy = a.py + a.uy * (back - R);
          for (const extra of [0, 0.75, 1.5, 2.25, 3]) {
            const side = a.half + 1.2 + extra;
            const x = qx + rx * side;
            const y = qy + ry * side;
            if (!free(x, y, minGap) || !ok(x, y)) continue;
            if (narrow && !sidewalkNear(x, y)) continue;
            return { x, y };
          }
        }
        return null;
      };
      let maxRank = 0;
      for (const a of arms) maxRank = Math.max(maxRank, RANK[a.cls] !== undefined ? RANK[a.cls] : 1);
      for (const a of arms) {
        if (!a.inbound) continue;
        const hx = -a.ux; // verso di chi arriva
        const hy = -a.uy;
        const rx = hy; // la sua destra
        const ry = -hx;
        const lane = a.oneway ? 0 : 1.75;
        const spot = findSpot(a, rx, ry, [9.5, 11, 12.5, 14, 15.5, 17], 2);
        if (spot) {
          // la testa guarda le auto che arrivano sulla loro corsia, 25 m prima
          const tx = a.px + a.ux * 25 + rx * lane;
          const ty = a.py + a.uy * 25 + ry * lane;
          const face = clampAngle(Math.atan2(tx - spot.x, ty - spot.y), Math.atan2(a.ux, a.uy), 0.45);
          poles.push({ x: spot.x, y: spot.y, heading: Math.atan2(hx, hy), face });
        }
        // strade larghe: un secondo semaforo oltre l'incrocio, sempre a destra
        if (a.half >= 6) {
          const o = arms.find((b) => b !== a && angDiff(b.ang, a.ang + Math.PI) < 0.5);
          if (o) {
            const far = findSpot({ px: o.px, py: o.py, ux: o.ux, uy: o.uy, half: o.half, cls: o.cls }, rx, ry, [9.5, 11, 12.5], 2.5);
            if (far) {
              const tx = a.px + a.ux * 20 + rx * lane;
              const ty = a.py + a.uy * 20 + ry * lane;
              const face = clampAngle(Math.atan2(tx - far.x, ty - far.y), Math.atan2(a.ux, a.uy), 0.5);
              poles.push({ x: far.x, y: far.y, heading: Math.atan2(hx, hy), face, far: true });
            }
          }
        }
      }
      // semafori pedonali: ai due capi delle strisce vicine all'incrocio,
      // ognuno girato verso l'altro capo (chi aspetta guarda di là)
      for (const [cx, cy] of world.data.crossings || NO_SEGS) {
        if (walk.length >= 8) break;
        if (Math.abs(cx - c.x) > 28 || Math.abs(cy - c.y) > 28 || Math.hypot(cx - c.x, cy - c.y) > 28) continue;
        let best = null;
        let bd = 4;
        for (const s of segsNear(cx, cy)) {
          if (!s.road) continue;
          const d = window.World.distToSegment(cx, cy, s.ax, s.ay, s.bx, s.by);
          if (d < bd) {
            bd = d;
            best = s;
          }
        }
        if (!best) continue;
        const l = Math.hypot(best.bx - best.ax, best.by - best.ay) || 1;
        const dx = (best.bx - best.ax) / l;
        const dy = (best.by - best.ay) / l;
        const ends = [];
        for (const sgn of [1, -1]) {
          for (const extra of [0.9, 1.6, 2.4]) {
            const x = cx - dy * sgn * (best.half + extra);
            const y = cy + dx * sgn * (best.half + extra);
            if (free(x, y, 1.5) && ok(x, y)) {
              ends.push({ x, y });
              break;
            }
          }
        }
        if (ends.length < 2) continue;
        const roadHeading = Math.atan2(dx, dy);
        walk.push({ x: ends[0].x, y: ends[0].y, face: Math.atan2(ends[1].x - ends[0].x, ends[1].y - ends[0].y), roadHeading });
        walk.push({ x: ends[1].x, y: ends[1].y, face: Math.atan2(ends[0].x - ends[1].x, ends[0].y - ends[1].y), roadHeading });
      }
      // angolo per il vigile: tra due bracci, sul marciapiede, lontano dai pali
      let corner = null;
      const angs = arms.map((a) => a.ang).sort((p, q) => p - q);
      for (let i = 0; i < angs.length && !corner && angs.length >= 2; i++) {
        const a1 = angs[i];
        const a2 = i + 1 < angs.length ? angs[i + 1] : angs[0] + Math.PI * 2;
        if (a2 - a1 < 0.6) continue;
        const mid = (a1 + a2) / 2;
        for (const rad of [9, 11, 13, 15, 17]) {
          const x = c.x + Math.sin(mid) * rad;
          const y = c.y + Math.cos(mid) * rad;
          if (free(x, y, 1.5) && clearance(x, y) >= 1.0 && !inBuilding(x, y, 0.4)) {
            corner = { x, y, face: Math.atan2(c.x - x, c.y - y) };
            break;
          }
        }
      }
      return { poles, walk, corner, minor: arms.length > 0 && maxRank <= 2 };
    }

    // Incrocio col giallo lampeggiante (notte fonda, incroci minori): vale
    // la precedenza, come senza semaforo.
    function isFlashing(c) {
      return deepNightNow && !!c.minor;
    }

    // Colore del semaforo per chi arriva con direzione `heading` (rad).
    function lightFor(c, heading) {
      if (isFlashing(c)) return "lampeggiante";
      const t = (clock + c.offset) % LIGHT_CYCLE;
      const axisA = Math.abs(Math.cos(heading - c.ref)) > 0.7071;
      if (axisA) return t < 17 ? "verde" : t < 20 ? "giallo" : "rosso";
      return t < 20 ? "rosso" : t < 37 ? "verde" : "giallo";
    }

    // --- Ora di punta ---
    // 1.0.0: il sabato e la domenica (giorno dal computer) niente ore di punta
    let weekendC = null;
    let weekendAt = -100;
    function weekendNow() {
      if (weekendC === null || clock - weekendAt > 30) {
        const d = new Date().getDay();
        weekendC = d === 0 || d === 6;
        weekendAt = clock;
      }
      return weekendC;
    }
    function densityFactor() {
      const h = world.hour();
      const we = weekendNow();
      if (!we && ((h >= 7.5 && h < 9.5) || (h >= 17 && h < 19.5))) return 1.6;
      if (h < 5.5) return 0.35;
      if (h >= 22) return 0.6;
      if (we && h < 10) return 0.7; // fine settimana: mattina tranquilla
      return 1;
    }
    // 1.0.0: quanta gente a piedi per ora (pausa pranzo e sera più gente;
    // nel fine settimana di giorno si passeggia di più)
    function pedFactor() {
      const h = world.hour();
      const we = weekendNow();
      if (h >= 12 && h < 14.5) return 1.2;
      if (h >= 18.5 && h < 23) return we ? 1.3 : 1.15;
      if (we && h >= 10 && h < 18.5) return 1.2;
      return 1;
    }
    // 1.0.0: entrata e uscita da scuola nei giorni feriali (bambini accompagnati)
    function schoolTime() {
      if (weekendNow()) return false;
      const h = world.hour();
      return (h >= 7.4 && h < 8.6) || (h >= 16 && h < 17);
    }
    function rushNow() {
      const h = world.hour();
      return !weekendNow() && ((h >= 7.5 && h < 9.5) || (h >= 17 && h < 19.5));
    }

    // 1.0.0: griglia dei veicoli e dei pedoni (si rifà a ogni giro). Le
    // celle sono larghe 70 m: le 9 attorno a un punto coprono almeno 70 m
    // in ogni direzione, più di tutte le distanze cercate (al massimo 60 m).
    function buildGrid(list) {
      const g = new Map();
      for (const o of list) {
        const k = cellKey(Math.floor(o.x / GRID), Math.floor(o.y / GRID));
        const l = g.get(k);
        if (l) l.push(o);
        else g.set(k, [o]);
      }
      return g;
    }
    // Riempie `out` con gli oggetti delle 9 celle attorno a (x, y).
    function gridNear(g, list, x, y, out) {
      if (!g) return list;
      out.length = 0;
      const ix = Math.floor(x / GRID);
      const iy = Math.floor(y / GRID);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const l = g.get(cellKey(ix + dx, iy + dy));
          if (l) for (const o of l) out.push(o);
        }
      }
      return out;
    }
    const NB_GAP = [];
    const NB_PED = [];
    const NB_YIELD = [];
    const NB_ONC = [];
    const NB_LANE = [];
    const NB_CRASH = [];
    const NB_SEP = [];

    // --- Comparsa e scomparsa ---
    // Si vede il punto? La telecamera sta dietro l'auto e guarda avanti:
    // si conta un cono largo davanti a lei.
    function inView(x, y, shape) {
      const s = shape || shapeNow;
      if (!s) return true;
      const cx = car.x - s.fwd[0] * 12;
      const cy = car.y - s.fwd[1] * 12;
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy) || 1;
      return (dx * s.fwd[0] + dy * s.fwd[1]) / d > 0.3;
    }

    // Punto di comparsa: lontano quanto basta e, se possibile, fuori dalla
    // vista (alle spalle o dietro un palazzo), così niente auto che "nascono"
    // davanti agli occhi. `weight` (0..1) dà più comparse su certi tratti.
    // Il punto è nascosto a chi guida? Alle spalle, dietro un palazzo o
    // oltre i 160 m.
    function hiddenFromPlayer(x, y, d, shape) {
      if (d > 160 || !inView(x, y, shape)) return true;
      // 1.0.0: nascosto davvero solo se lo è tutto il veicolo, non solo il
      // centro (si guardano anche due punti a 2 m di lato, per gli spigoli
      // dei palazzi), e con il muro ben prima del punto (non a filo)
      const margin = Math.max(2, d * 0.12);
      if (rayToBuilding(car.x, car.y, (x - car.x) / d, (y - car.y) / d, d) >= d - margin) return false;
      const nx = -(y - car.y) / d;
      const ny = (x - car.x) / d;
      for (const sd of [-2, 2]) {
        const px = x + nx * sd - car.x;
        const py = y + ny * sd - car.y;
        const dl = Math.hypot(px, py) || 1;
        if (rayToBuilding(car.x, car.y, px / dl, py / dl, dl) >= dl - margin) return false;
      }
      return true;
    }

    // 0.8.0: il punto è fuori dalla vista di chi guida? (per togliere veicoli
    // e persone solo quando nessuno li vede sparire)
    function outOfSight(x, y) {
      const d = Math.hypot(x - car.x, y - car.y);
      return hiddenFromPlayer(x, y, d || 1, shapeNow || (car.getShape ? car.getShape() : null));
    }

    // 0.8.0: meteo: con pioggia, neve e nebbia si va più piano e si tiene più distanza
    function weatherFactor() {
      const w = world.weather;
      if (w === "neve") return { speed: 0.75, gap: 1.5 };
      if (w === "pioggia") return { speed: 0.88, gap: 1.3 };
      if (w === "nebbia") return { speed: 0.85, gap: 1.25 };
      return { speed: 1, gap: 1 };
    }
    let wxNow = { speed: 1, gap: 1 };

    // Accelerazione massima e tenuta in curva del veicolo (per tipo e modello).
    function accelOf(v) {
      if (ACCEL[v.kind]) return ACCEL[v.kind];
      const m = v.look && v.look.modelId;
      return m === "furgone" ? 1.6 : m === "sportiva" ? 3.0 : 2.2;
    }
    function latAccOf(v) {
      if (LAT_ACC[v.kind]) return LAT_ACC[v.kind];
      const m = v.look && v.look.modelId;
      return m === "furgone" ? 2.0 : m === "sportiva" ? 3.8 : 3.0;
    }

    // Semaforo non verde davanti entro `range` m: distanza dal centro dell'incrocio (o null).
    function redAhead(v, range) {
      let best = null;
      for (const c of clusters) {
        const dx = c.x - v.x;
        const dy = c.y - v.y;
        if (dx > range || dx < -range || dy > range || dy < -range) continue;
        const along = dx * v.hx + dy * v.hy;
        const lat = Math.abs(dx * v.hy - dy * v.hx);
        if (along > 2 && along < range && lat < 14 && lightFor(c, Math.atan2(v.hx, v.hy)) !== "verde" && (best === null || along < best)) best = along;
      }
      return best;
    }

    // Corsia dei posti auto, accostata al marciapiede (metri a destra della mezzeria).
    function parkLane(v) {
      return v.edge.oneway ? 2.4 : 3.5;
    }

    // 0.9.0: posto auto lungo il tratto `e` (a `s` m nel verso `dir`, a
    // `lane` m dalla mezzeria): l'auto sta parallela al bordo (niente curve),
    // lontana da incroci, semafori e strisce, mai sulla carreggiata di
    // un'altra strada, sui binari o dentro un palazzo.
    function parkSpotOk(e, s, dir, lane, len, width) {
      if (!e || !(s > 12) || !(s < e.len - 12)) return false;
      const p = RG().pointAt(e, s, dir);
      const p1 = RG().pointAt(e, Math.max(0, s - len / 2 - 1), dir);
      const p2 = RG().pointAt(e, Math.min(e.len, s + len / 2 + 1), dir);
      if (p1.hx * p2.hx + p1.hy * p2.hy < 0.985 || p.hx * p1.hx + p.hy * p1.hy < 0.985) return false;
      const x = p.x + p.hy * lane;
      const y = p.y - p.hx * lane;
      for (const c of clusters) if (Math.abs(c.x - x) < 20 && Math.abs(c.y - y) < 20 && Math.hypot(c.x - x, c.y - y) < 20) return false;
      for (const [cx, cy] of world.data.crossings || NO_SEGS) if (Math.abs(cx - x) < 8 && Math.abs(cy - y) < 8 && Math.hypot(cx - x, cy - y) < 8) return false;
      // incroci senza semaforo: i nodi con 3 o più strade
      for (const node of [e.a, e.b]) {
        if (node.edges.length >= 3 && Math.hypot(node.x - x, node.y - y) < 14) return false;
      }
      const own = ownRoad(p.x, p.y);
      const ring = obb(x, y, p.hx, p.hy, len / 2 + 0.2, width / 2 + 0.1);
      for (const [qx, qy] of ring.concat([[x, y]])) {
        if (clearance(qx, qy, own) < ROAD_MARGIN || inBuilding(qx, qy, 0)) return false;
      }
      return true;
    }

    function spawnPointOn(g, filter, weight) {
      if (!g || !g.edges.length) return null;
      const shape = car.getShape ? car.getShape() : null;
      for (let tries = 0; tries < 16; tries++) {
        const e = pick(g.edges);
        if (filter && !filter(e)) continue;
        if (closed.has(ekey(e))) continue;
        if (weight && Math.random() > weight(e)) continue;
        const s = Math.random() * e.len;
        const dir = e.oneway ? 1 : Math.random() < 0.5 ? 1 : -1;
        const p = RG().pointAt(e, s, dir);
        const d = Math.hypot(p.x - car.x, p.y - car.y);
        if (!(d > SPAWN_MIN && d < SPAWN_MAX)) continue;
        // davanti e allo scoperto: mai (un veicolo che "nasce" davanti agli
        // occhi si nota); se non c'è un posto nascosto si riprova più tardi
        if (shape && !hiddenFromPlayer(p.x, p.y, d, shape)) continue;
        // 1.0.0: mai sopra (o attaccato a) un altro veicolo: due mezzi
        // compenetrati non si staccano più e bloccano la strada
        if (g !== footGraph && vehicles.some((o) => Math.abs(o.x - p.x) < 9 && Math.abs(o.y - p.y) < 9 && Math.hypot(o.x - p.x, o.y - p.y) < 9)) continue;
        return { e, s, dir };
      }
      return null;
    }

    function addVehicle(kind, at, extra) {
      const M = window.Meshes;
      let mesh;
      let len = 4;
      let width = 1.8;
      let vmax = 12;
      let look = null;
      let mass = MASS[kind] || 1200;
      let taxiPick = false;
      if (kind === "auto") {
        const model = (extra && extra.model) || (Math.random() < 0.15 ? "furgone" : Math.random() < 0.12 ? "sportiva" : "utilitaria");
        // colori come nelle strade vere: tanti grigi, bianchi e neri
        const REAL = ["#b9bdc2", "#b9bdc2", "#8a8f96", "#f4f4f2", "#f4f4f2", "#1b1b1d", "#1b1b1d", "#5a5f66"];
        const color = (extra && extra.color) || (Math.random() < 0.7 ? pick(REAL) : pick(window.CarModels.CAR_COLORS).hex);
        const plate = (extra && extra.plate) || `${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${String.fromCharCode(65 + Math.floor(Math.random() * 26))} ${100 + Math.floor(Math.random() * 900)}`;
        const variant = extra && extra.model ? null : Math.random();
        // 1.0.0: la sera più taxi, di notte meno furgoni
        const isTaxi = variant !== null && variant < taxiShare;
        const isVan = !isTaxi && variant !== null && variant < taxiShare + vanShare;
        mesh = isTaxi ? M.taxi() : isVan ? M.deliveryVan() : M.car(model, color, plate);
        const realModel = isTaxi ? "utilitaria" : isVan ? "furgone" : model;
        taxiPick = isTaxi;
        const m = window.CarModels.CAR_MODELS[realModel];
        len = m.body.L;
        width = m.body.W;
        mass = m.physics.mass;
        look = { modelId: realModel, color: mesh.parts && mesh.parts.paint ? "#" + mesh.parts.paint.color.getHexString() : color, plate };
      } else if (kind === "bus") {
        mesh = M.bus();
        len = 12;
        width = 2.5;
        vmax = 11;
      } else if (kind === "tram") {
        mesh = M.tram();
        len = 24;
        width = 2.4;
        vmax = 9;
      } else if (kind === "bici") {
        mesh = M.bike(true, false);
        len = 1.8;
        width = 0.6;
        vmax = 5;
      } else if (kind === "scooter") {
        mesh = M.bike(true, true);
        len = 1.8;
        width = 0.7;
        vmax = 11;
      } else if (kind === "fattorino") {
        mesh = M.bike(true, true);
        len = 1.8;
        width = 0.7;
        vmax = 10;
      } else if (kind === "ambulanza") {
        mesh = M.ambulance();
        len = 4.9;
        width = 1.95;
        vmax = 18;
      } else if (kind === "polizia") {
        mesh = M.police();
        len = 4;
        width = 1.76;
        vmax = 20;
        look = { modelId: "utilitaria", color: "#1b2a5e", plate: "POLIZIA" };
      }
      if (kind === "ambulanza") look = { modelId: "furgone", color: "#f7f7f5", plate: "AMBUL" };
      // taxi e furgoni del traffico (non quelli delle missioni) hanno il loro mestiere
      let sub = null;
      if (kind === "auto" && !extra && look) sub = mesh && look.modelId === "furgone" ? "furgone" : null;
      if (kind === "auto" && !extra && taxiPick) sub = "taxi";
      const v = Object.assign(
        {
          id: nextId++, kind, mesh, len, width, vmax, mass, look, free: null,
          edge: at.e, dir: at.dir, s: at.s, speed: vmax * 0.6,
          driver: rnd(0.85, 1.12) * (world.night ? 1.08 : 1), distracted: Math.random() < (world.night ? 0.06 : 0.03),
          lane: kind === "tram" ? 0 : kind === "bici" || kind === "fattorino" ? (wideTwoWay(at.e) ? rightLane(at.e) + 0.9 : 2.9) : restLane(at.e),
          x: 0, y: 0, hx: 0, hy: 1, stopTimer: 0, hazard: false, crashed: false, crashTimer: 0,
          blockedTimer: 0, honk: 0, siren: kind === "ambulanza", path: null, pathAge: 99, busStop: rnd(150, 400),
          sub,
        },
        extra || {}
      );
      placeOnEdge(v);
      scene.add(mesh.root);
      vehicles.push(v);
      return v;
    }

    function removeVehicle(v) {
      v.dead = true; // per le griglie del giro in corso
      scene.remove(v.mesh.root);
      vehicles.splice(vehicles.indexOf(v), 1);
      if (v.siren || v.kind === "polizia") audio.setVoice(`v${v.id}`, null, false);
      audio.setVoice(`h${v.id}`, null, false);
    }

    function placeOnEdge(v) {
      const p = RG().pointAt(v.edge, Math.max(0, Math.min(v.edge.len, v.s)), v.dir);
      v.hx = p.hx;
      v.hy = p.hy;
      v.x = p.x + p.hy * v.lane;
      v.y = p.y - p.hx * v.lane;
    }

    function graphFor(v) {
      return v.kind === "tram" ? tramGraph : v.kind === "bici" ? bikeGraph : graph;
    }

    function allowedFor(v) {
      if (v.kind === "bus") return (e) => !closed.has(ekey(e)) && e.cls !== "service" && e.cls !== "street_limited";
      return (e) => !closed.has(ekey(e));
    }

    // Avanza lungo il grafo; restituisce false se non c'è strada.
    function advance(v, dist) {
      v.s += dist;
      let guard = 0;
      while (v.s > v.edge.len && guard++ < 5) {
        const node = v.dir > 0 ? v.edge.b : v.edge.a;
        let nx = null;
        if (v.path && v.path.length) {
          nx = v.path.shift();
        } else if (v.planned && v.planned.from === v.edge) {
          nx = v.planned;
        } else {
          nx = RG().nextEdge(node, v.edge, [v.hx, v.hy], null, allowedFor(v));
        }
        v.planned = null;
        if (!nx) return false;
        // 0.8.0: inversione a U (vicolo cieco): il veicolo resta dov'è e la
        // corsia si ribalta, poi scivola piano sul lato giusto (un arco, non un salto)
        const uturn = nx.e === v.edge && nx.dir !== v.dir;
        v.s -= v.edge.len;
        v.edge = nx.e;
        v.dir = nx.dir;
        if (uturn && v.laneCtl) {
          v.lane = -v.lane;
          v.uturn = 3;
        }
        // chi ha la corsia governata da updateVehicle ci scivola piano (niente salti)
        if (v.kind !== "tram" && v.kind !== "bici" && v.kind !== "fattorino" && !v.laneCtl) v.lane = restLane(v.edge);
      }
      placeOnEdge(v);
      return true;
    }

    // Avanza scegliendo agli incroci la strada che va più verso `goal`
    // (avversari della gara). false se la strada finisce.
    function advanceToward(v, dist, goal) {
      v.s += dist;
      let guard = 0;
      while (v.s > v.edge.len && guard++ < 5) {
        const node = v.dir > 0 ? v.edge.b : v.edge.a;
        let best = null;
        let bestScore = -Infinity;
        const gx = goal[0] - node.x;
        const gy = goal[1] - node.y;
        const gl = Math.hypot(gx, gy) || 1;
        for (const e of node.edges) {
          if (e === v.edge && node.edges.length > 1) continue;
          const dir = e.a === node ? 1 : -1;
          if (e.oneway && dir < 0) continue;
          if (closed.has(ekey(e))) continue;
          const far = RG().pointAt(e, e.len, dir);
          const score = ((far.x - node.x) * gx + (far.y - node.y) * gy) / gl / Math.max(1, e.len) + Math.random() * 0.15;
          if (score > bestScore) {
            bestScore = score;
            best = { e, dir };
          }
        }
        if (!best) return false;
        v.s -= v.edge.len;
        v.edge = best.e;
        v.dir = best.dir;
        v.lane = restLane(v.edge);
      }
      placeOnEdge(v);
      return true;
    }

    // Sceglie in anticipo la strada del prossimo incrocio (per frecce e frenata).
    function planNext(v) {
      if (v.planned && v.planned.from === v.edge) return;
      if (v.path && v.path.length) {
        v.planned = null;
        return;
      }
      const node = v.dir > 0 ? v.edge.b : v.edge.a;
      const nx = RG().nextEdge(node, v.edge, [v.hx, v.hy], null, allowedFor(v));
      if (!nx) {
        v.planned = null;
        return;
      }
      const end = RG().pointAt(v.edge, v.edge.len, v.dir);
      const nxt = RG().pointAt(nx.e, Math.min(6, nx.e.len), nx.dir);
      // angolo di svolta: + a destra
      const turn = Math.atan2(end.hx * nxt.hy - end.hy * nxt.hx, end.hx * nxt.hx + end.hy * nxt.hy) * -1;
      // 0.8.0: strada senza uscita: si torna indietro solo dove si può (mai
      // contromano in un senso unico)
      const uturn = nx.e === v.edge;
      v.planned = { e: nx.e, dir: nx.dir, from: v.edge, turn, uturn, wrongWay: uturn && v.edge.oneway };
    }

    // Distanza libera davanti (veicoli, auto del giocatore, pedoni sulla strada).
    // 0.7.0: restituisce anche la velocità di chi sta davanti (lv, lungo la
    // nostra direzione) per frenare in modo graduale; `skip` è il veicolo che
    // si sta sorpassando (non conta più come ostacolo).
    function gapAhead(v, skip) {
      let gap = Infinity;
      let isPlayer = false;
      let who = null;
      let lv = 0;
      const rx = v.hy;
      const ry = -v.hx;
      const check = (x, y, len, o, player, hx, hy, sp, w) => {
        const dx = x - v.x;
        const dy = y - v.y;
        if (dx > 40 || dx < -40 || dy > 40 || dy < -40) return; // lontano: niente conti
        const along = dx * v.hx + dy * v.hy;
        const lat = Math.abs(dx * rx + dy * ry);
        // 0.8.0: ingombro laterale vero (una bici passa accanto a un'auto
        // ferma, due auto affiancate no); mai più largo di prima
        const latMax = w ? Math.min(1.6, (v.width + w) / 2 + 0.2) : 1.6;
        if (along > 0 && along < 35 && lat < latMax) {
          const g = along - v.len / 2 - len / 2;
          if (g < gap) {
            gap = g;
            isPlayer = player;
            who = o;
            const l = sp * (hx * v.hx + hy * v.hy);
            lv = Number.isFinite(l) ? l : 0;
          }
        }
      };
      for (const o of gridNear(vGrid, vehicles, v.x, v.y, NB_GAP)) {
        if (o === v || o === skip || o.dead) continue;
        check(o.x, o.y, o.len, o, false, o.hx, o.hy, o.free || o.crashed ? 0 : o.speed, o.width);
      }
      const sh = shapeNow || car.getShape();
      // 1.0.0: l'auto del giocatore che si sta aggirando non conta più
      if (skip !== playerObj) check(car.x, car.y, car.halfLength * 2, null, true, sh.fwd[0], sh.fwd[1], (car.speedKmh || 0) / 3.6, (car.halfWidth || 0.9) * 2);
      for (const p of gridNear(pGrid, peds, v.x, v.y, NB_PED)) {
        if (p.fallen || p.dead) continue;
        check(p.x, p.y, 0.5, p, false, 0, 0, 0);
      }
      return { gap, isPlayer, who, lv };
    }

    // Posizione di (x, y) rispetto al veicolo: avanti (along) e a destra (lat).
    function rel(v, x, y) {
      const dx = x - v.x;
      const dy = y - v.y;
      return { along: dx * v.hx + dy * v.hy, lat: dx * v.hy - dy * v.hx };
    }

    // Veicolo fermo in sosta (doppia fila, parcheggio, panne, incidente,
    // fermata, consegna): si può aggirare.
    function parkedLike(o) {
      return o.parkState === "stay" || !!o.doubleParked || !!o.crashed || !!o.holding || o.unloading > 0 || !!o.atStop || o.delivering > 0 || (!!o.fare && o.speed < 0.5) || (!!o.hazard && o.speed < 0.3 && !o.yielding);
    }

    // Corsia "naturale" del veicolo sul tratto in cui si trova (metri a destra
    // della mezzeria). Sulle strade larghe a senso unico ci sono due corsie.
    function baseLane(v) {
      if (v.kind === "tram") return 0;
      // bici e fattorini sul bordo destro (sulle strade a due corsie, oltre la corsia di destra)
      if (v.kind === "bici" || v.kind === "fattorino") return v.edge.oneway && MULTI.has(v.edge.cls) ? 3.4 : wideTwoWay(v.edge) ? rightLane(v.edge) + 0.9 : 2.9;
      // 0.8.0: l'ambulanza con la sirena passa nel corridoio, tra le due corsie
      if (v.edge.oneway && MULTI.has(v.edge.cls) && v.kind === "ambulanza" && v.siren) return 0;
      if (v.edge.oneway) return MULTI.has(v.edge.cls) ? (v.slot || 1) * 1.75 : 0;
      // 1.1.0: strade larghe a doppio senso: si tiene la corsia di destra,
      // quella di sinistra (nella propria metà) serve per superare
      if (wideTwoWay(v.edge)) return v.slot === -1 || (v.kind === "ambulanza" && v.siren) ? 1.75 : rightLane(v.edge);
      return 1.75;
    }

    // 1.1.0: corsie per senso di marcia. Le strade larghe a doppio senso
    // (autostrade, superstrade e strade principali: 7-9 m per senso nelle
    // mezze larghezze del gioco) hanno due corsie per senso. Mapbox dà il
    // numero di corsie (lane_count) solo in Giappone: altrove si usa la classe.
    function wideTwoWay(e) {
      return !!e && !e.oneway && MULTI.has(e.cls);
    }
    // centro della corsia di destra (m a destra della mezzeria)
    function rightLane(e) {
      return Math.max(1.75, halfOf(e.cls) - 1.9);
    }
    // corsia di riposo appena si entra in un tratto (senza scivolare)
    function restLane(e) {
      return e.oneway ? 0 : wideTwoWay(e) ? rightLane(e) : 1.75;
    }
    // centro della corsia `slot` (1 destra, -1 sinistra) sulle strade a due corsie
    function slotLane(e, slot) {
      if (e.oneway) return slot * 1.75;
      return slot === -1 ? 1.75 : rightLane(e);
    }

    // Corsia accostata al marciapiede (fermate, taxi, carico e scarico).
    function curbLane(v) {
      if (v.edge.oneway && !MULTI.has(v.edge.cls)) return 2.0;
      if (wideTwoWay(v.edge)) return Math.min(baseLane(v) + 1.0, halfOf(v.edge.cls) - v.width / 2 - 0.3);
      return baseLane(v) + 1.0;
    }

    // Corsia opposta libera per sorpassare un ostacolo: niente veicoli che
    // arrivano di fronte entro 55 m e niente di fermo fino a `clearTo`.
    function oncomingClear(v, clearTo) {
      const band = (r) => r.lat < -0.8 && r.lat > -6;
      for (const o of gridNear(vGrid, vehicles, v.x, v.y, NB_ONC)) {
        if (o === v || o.ghost || o.dead) continue;
        if (Math.abs(o.x - v.x) > 60 || Math.abs(o.y - v.y) > 60) continue;
        const r = rel(v, o.x, o.y);
        if (!band(r)) continue;
        const coming = o.hx * v.hx + o.hy * v.hy < 0.3 && o.speed > 0.5 && !o.free;
        if (r.along > -4 && r.along < (coming ? 55 : clearTo)) return false;
      }
      const sh = shapeNow || car.getShape();
      const r = rel(v, car.x, car.y);
      if (band(r)) {
        const coming = sh.fwd[0] * v.hx + sh.fwd[1] * v.hy < 0.3 && car.speedKmh > 3;
        if (r.along > -4 && r.along < (coming ? 55 : clearTo)) return false;
      }
      return true;
    }

    // Corsia accanto libera (spostata di `latC` metri) da `back` dietro a `front` davanti.
    function laneFree(v, latC, back, front) {
      const ok = (x, y) => {
        const r = rel(v, x, y);
        return !(r.along > -back && r.along < front && Math.abs(r.lat - latC) < 1.5);
      };
      for (const o of gridNear(vGrid, vehicles, v.x, v.y, NB_LANE)) {
        if (o === v || o.dead) continue;
        if (Math.abs(o.x - v.x) > 50 || Math.abs(o.y - v.y) > 50) continue;
        if (!ok(o.x, o.y)) return false;
      }
      return ok(car.x, car.y);
    }

    // Incrocio con semaforo acceso? (l'incrocio si cerca una volta per nodo;
    // col giallo lampeggiante vale la precedenza come senza semaforo)
    function nodeHasLight(node) {
      if (node._lightC === undefined) node._lightC = clusters.find((c) => Math.hypot(c.x - node.x, c.y - node.y) < 25) || null;
      return !!node._lightC && !isFlashing(node._lightC);
    }

    // Precedenze agli incroci senza semaforo: si cede a chi viene dalla strada
    // più importante, a pari strada a chi viene da destra; chi gira a sinistra
    // cede a chi arriva di fronte. Sempre via libera ai mezzi con la sirena.
    function mustYield(v, node) {
      const rV = RANK[v.edge.cls] !== undefined ? RANK[v.edge.cls] : 1;
      const turnLeft = v.planned && v.planned.turn < -0.5;
      const rx = v.hy;
      const ry = -v.hx;
      for (const o of gridNear(vGrid, vehicles, node.x, node.y, NB_YIELD)) {
        if (o === v || o.dead || o.crashed || o.free || o.block || o.update || o.kind === "tram" || o.edge === v.edge || o.parkState === "stay" || o.holding) continue;
        if (Math.abs(o.x - node.x) > 30 || Math.abs(o.y - node.y) > 30) continue;
        const on = o.dir > 0 ? o.edge.b : o.edge.a;
        if (!on || on.k !== node.k) continue;
        // stallo: tra due che si aspettano passa chi aspetta da più tempo
        if (o.yielding && (o.yieldT || 0) < (v.yieldT || 0)) continue;
        const oLeft = o.edge.len - o.s;
        if (oLeft > 25 || oLeft < -2) continue;
        const tO = oLeft / Math.max(0.5, o.speed);
        if (tO > 5 && oLeft > 6) continue; // ancora lontano o fermo in coda
        if (o.siren) return true;
        const rO = RANK[o.edge.cls] !== undefined ? RANK[o.edge.cls] : 1;
        if (rO > rV) return true;
        if (rO < rV) continue;
        const dot = o.hx * v.hx + o.hy * v.hy;
        const side = (o.x - node.x) * rx + (o.y - node.y) * ry;
        if (Math.abs(dot) < 0.6 && side > 1) return true; // da destra
        if (dot < -0.6 && turnLeft && !(o.planned && o.planned.turn < -0.5)) return true; // di fronte
      }
      // l'auto del giocatore che arriva all'incrocio da un'altra strada
      const sh = shapeNow;
      if (sh && car.speedKmh > 8 && sh.fwd[0] * v.hx + sh.fwd[1] * v.hy < 0.8) {
        const dx = node.x - car.x;
        const dy = node.y - car.y;
        const d = Math.hypot(dx, dy);
        if (d < 24 && (dx * sh.fwd[0] + dy * sh.fwd[1]) / (d || 1) > 0.7 && d / (car.speedKmh / 3.6) < 3) return true;
      }
      // 1.0.0: il giocatore fermo da un po' allo sbocco di un'altra strada:
      // chi è cortese (più di metà dei guidatori) si ferma e lo fa entrare
      if (sh && playerWaitNode && playerWaitNode.k === node.k && playerWaitT > 2.5 && v.driver < 1.02 && !v.passing && sh.fwd[0] * v.hx + sh.fwd[1] * v.hy < 0.7) return true;
      return false;
    }

    // Dopo un urto il veicolo scivola e gira finché l'attrito lo ferma; poi
    // riparte dalla sua strada (o resta lì, se l'urto è stato forte).
    function updateFree(v, dt) {
      const f = v.free;
      const sp = Math.hypot(f.vx, f.vy);
      const dec = 5.5 * dt;
      const k = sp > dec ? (sp - dec) / sp : 0;
      f.vx *= k;
      f.vy *= k;
      v.x += f.vx * dt;
      v.y += f.vy * dt;
      const a = Math.atan2(v.hx, v.hy) + f.r * dt;
      v.hx = Math.sin(a);
      v.hy = Math.cos(a);
      f.r *= Math.max(0, 1 - 1.8 * dt);
      v.speed = 0;
      for (const b of ctx.buildings ? nearBuildings(v.x, v.y) : []) {
        if (window.World.pointInPolygon(v.x, v.y, b.ring)) {
          v.x -= f.vx * dt * 2;
          v.y -= f.vy * dt * 2;
          f.vx = -f.vx * 0.2;
          f.vy = -f.vy * 0.2;
          break;
        }
      }
      if (sp < 0.3 && Math.abs(f.r) < 0.15) {
        v.free = null;
        if (v.parkedPlayer || v.update) return true;
        const p = RG().pointAt(v.edge, Math.max(0, Math.min(v.edge.len, v.s)), v.dir);
        if (Math.hypot(p.x - v.x, p.y - v.y) > 4 || f.hard) {
          v.crashed = true;
          v.crashTimer = 25;
          v.hazard = true;
        } else {
          v.stopTimer = 3;
          placeOnEdge(v);
        }
      }
      return true;
    }

    function nearBuildings(x, y) {
      if (ctx.buildingsNear) return ctx.buildingsNear({ minX: x - 1, minY: y - 1, maxX: x + 1, maxY: y + 1 });
      return [];
    }

    function updateVehicle(v, dt) {
      if (v.free) {
        updateFree(v, dt);
        return;
      }
      if (v.crashed) {
        v.crashTimer -= dt;
        v.speed = 0;
        // 0.8.0: il carro attrezzi porta via l'auto solo quando non la si vede
        if (v.crashTimer <= 0 && outOfSight(v.x, v.y)) removeVehicle(v);
        return;
      }
      // 1.0.0: incastrato da tanto (coda che non si muove senza semafori né
      // precedenze): fuori vista se ne va, così la coda si scioglie
      if (v.jamT > 45 && !v.keep && !v.update && !v.target && outOfSight(v.x, v.y)) {
        removeVehicle(v);
        return;
      }
      // 0.8.0: senza più strada (o davanti a un senso unico contromano) si
      // resta fermi con le quattro frecce e si sparisce solo fuori vista
      if (v.holding) {
        v.speed = 0;
        v.acc = 0;
        v.hazard = true;
        v.indicator = 0;
        v.braking = true;
        v.holdT = (v.holdT || 0) + dt;
        if (v.holdT > 1.5 && outOfSight(v.x, v.y)) removeVehicle(v);
        return;
      }
      // 0.8.0: auto parcheggiata: ferma al marciapiede; dopo un po' riparte
      // se la corsia è libera dietro (anche dall'auto di chi gioca)
      if (v.parkState === "stay") {
        v.speed = 0;
        v.acc = 0;
        v.indicator = 0;
        v.braking = false;
        v.laneCtl = true;
        v.parkT -= dt;
        if (v.parkT <= 0) {
          const back = baseLane(v) - v.lane;
          const sh = shapeNow;
          const rp = rel(v, car.x, car.y);
          const playerComing = sh && rp.along < 0 && rp.along > -30 && Math.abs(rp.lat - back) < 2.5 && car.speedKmh > 3;
          if (v.edge.len - v.s > 15 && !playerComing && laneFree(v, back, 25, 8)) {
            v.parkState = "out";
            v.hazard = false;
            v.stillT = 1;
          } else v.parkT = rnd(2, 6);
        }
        return;
      }
      v.laneCtl = true; // la corsia la governa questa funzione (scivola, niente salti)
      const onDuty = v.kind === "polizia" && v.siren;
      const twoWheels = v.kind === "bici" || v.kind === "fattorino";
      const left = v.edge.len - v.s;
      let target = v.vmax * v.driver;
      // limiti della strada (la polizia li rispetta quando non ha la sirena)
      if (v.kind !== "ambulanza" && v.kind !== "tram" && !onDuty) {
        target = Math.min(target, (SPEED_BY_CLASS[v.edge.cls] || 9) * v.driver * (v.kind === "bici" ? 0.45 : v.kind === "fattorino" ? 1.05 : 1));
      }
      // 0.8.0: meteo (chi ha la sirena va comunque)
      if (!v.siren) target *= wxNow.speed;
      // 0.8.0: curve lungo la strada: velocità da tenuta laterale (i mezzi
      // pesanti più piano); si guarda 14 m avanti, ricalcolato ogni 0,3 s
      v.curveAge = (v.curveAge || 0) - dt;
      if (v.curveAge <= 0) {
        v.curveAge = 0.3;
        v.curveV = Infinity;
        const look = Math.min(v.edge.len, v.s + 14);
        if (look - v.s > 4) {
          const p2 = RG().pointAt(v.edge, look, v.dir);
          const dth = Math.abs(Math.atan2(v.hx * p2.hy - v.hy * p2.hx, v.hx * p2.hx + v.hy * p2.hy));
          if (dth > 0.15) v.curveV = Math.sqrt(latAccOf(v) * ((look - v.s) / dth));
        }
      }
      if (Number.isFinite(v.curveV) && v.kind !== "tram") target = Math.min(target, Math.max(3, v.curveV));
      // semafori (non per chi ha la sirena, i tram e i distratti).
      // 0.8.0: la linea d'arresto è 10 m prima del centro dell'incrocio; chi
      // l'ha già passata libera l'incrocio (mai fermi in mezzo); col giallo ci
      // si ferma solo se c'è spazio per frenare con calma (zona di dilemma)
      v.redStop = false;
      let boxLine = null; // linea d'arresto del semaforo verde davanti (per non impegnare l'incrocio)
      if (!v.siren && v.kind !== "tram" && !v.distracted) {
        for (const c of clusters) {
          const dx = c.x - v.x;
          const dy = c.y - v.y;
          if (dx > 45 || dx < -45 || dy > 45 || dy < -45) continue;
          const along = dx * v.hx + dy * v.hy;
          const lat = Math.abs(dx * v.hy - dy * v.hx);
          if (along > 2 && along < 40 && lat < 14) {
            const st = lightFor(c, Math.atan2(v.hx, v.hy));
            const toLine = along - 10;
            const canStop = toLine > (v.speed * v.speed) / (2 * 3.5) - 0.5;
            const stop = (st === "rosso" && (toLine > -0.5 || v.speed < 0.5)) || (st === "giallo" && toLine > 0 && canStop);
            if (stop) {
              target = Math.min(target, Math.max(0, toLine * 0.7));
              v.redStop = true;
            } else if (st === "verde" && toLine > 0 && (boxLine === null || along < boxLine.along)) boxLine = { along, toLine };
          }
        }
      }
      // 0.8.0: mezzi di soccorso con la sirena: col rosso o agli incroci senza
      // semaforo passano, ma piano e guardando
      if (v.siren && v.kind !== "tram") {
        const red = redAhead(v, 30);
        if (red !== null) target = Math.min(target, 4.5 + Math.max(0, red - 10) * 0.5);
        const nodeS = v.dir > 0 ? v.edge.b : v.edge.a;
        if (left < 20 && nodeS && nodeS.edges.length >= 3) target = Math.min(target, 6 + left * 0.4);
      }
      // 0.8.0: incidente davanti: si rallenta (e si guarda)
      v.slowCrash = false;
      for (const cs of crashSites) {
        if (cs === v || !cs.kind) continue;
        const rc = rel(v, cs.x, cs.y);
        if (rc.along > 0 && rc.along < 30 && Math.abs(rc.lat) < 6) {
          target = Math.min(target, 5);
          v.slowCrash = true;
        }
      }
      // 0.8.0: pedoni sulle strisce: ci si ferma prima (anche girando)
      v.pedYield = false;
      if (v.kind !== "tram" && crossers.length) {
        for (const p of crossers) {
          const c = p.cross;
          const rc = rel(v, c.cx, c.cy);
          if (rc.along < 1 || rc.along > 25 || Math.abs(rc.lat) > 7) continue;
          const toStop = rc.along - 5;
          // chi sta già attraversando: sempre; chi aspetta al bordo: se si può frenare con calma
          if (p.crossing || (p.lookWait && toStop > (v.speed * v.speed) / (2 * 3) - 0.5)) {
            target = Math.min(target, Math.max(0, toStop * 0.6));
            v.pedYield = true;
          }
        }
      }
      let laneOverride = null; // corsia imposta (fermate, soste)
      let laneAdd = 0; // spostamento verso destra (sirene, clacson)
      let ind = 0; // freccia: 1 destra, -1 sinistra
      // autobus: accosta alla fermata (mai in mezzo all'incrocio), poi riparte con la freccia
      if (v.kind === "bus") {
        v.busStop -= v.speed * dt;
        if (v.atStop) {
          laneOverride = curbLane(v);
          // 1.0.0: alla fermata scende e sale qualcuno; si riparte quando
          // chi sale è a bordo (al massimo 12 s in più)
          if (!v.stopDone && v.speed < 0.3) {
            v.stopDone = true;
            v.stopExtra = 0;
            busPassengers(v);
          }
          if (v.stopTimer < 1 && (v.stopExtra || 0) < 12 && peds.some((p) => p.board === v)) {
            v.stopExtra = (v.stopExtra || 0) + dt;
            v.stopTimer = 1;
          }
          if (v.stopTimer < 1.5) ind = -1;
          if (v.stopTimer <= 0) {
            v.stopDone = false;
            v.atStop = false;
            v.departT = 2.5;
          }
        } else if (v.busStop < 35) {
          const at = v.s + Math.max(0, v.busStop);
          if (at > v.edge.len - 15) v.busStop = Math.max(v.busStop, left + 20);
          else if (at < 10) v.busStop = 12 - v.s;
          else {
            laneOverride = curbLane(v);
            ind = 1;
            target = Math.min(target, 1.5 + Math.max(0, v.busStop) * 0.35);
            if (v.busStop <= 0) {
              v.stopTimer = rnd(6, 10);
              v.atStop = true;
              v.busStop = rnd(250, 500);
            }
          }
        }
      }
      // taxi: ogni tanto accosta per un passante sul marciapiede, che sale
      if (v.sub === "taxi") {
        v.fareT = (v.fareT === undefined ? rnd(20, 60) : v.fareT) - dt;
        const f = v.fare;
        if (f) {
          f.t -= dt;
          laneOverride = curbLane(v);
          v.hazard = true;
          const endFare = () => {
            if (f.ped && f.ped.board === v) {
              f.ped.board = null;
              rejoinFoot(f.ped);
            }
            v.fare = null;
            v.hazard = false;
            v.departT = 2.5;
            v.fareT = rnd(70, 160);
          };
          if (f.boarded) {
            target = 0;
            if (f.t <= 0) endFare();
          } else if (!peds.includes(f.ped) || f.t <= 0) {
            endFare();
          } else {
            const r = rel(v, f.ped.x, f.ped.y);
            ind = 1;
            target = Math.min(target, Math.max(0, r.along * 0.5));
            if (r.along < 1.5) target = 0;
          }
        } else if (v.fareT <= 0 && v.speed > 2 && left > 18) {
          v.fareT = 2;
          for (const p of peds) {
            if (pedBusy(p)) continue;
            if (Math.abs(p.x - v.x) > 32 || Math.abs(p.y - v.y) > 32) continue;
            const r = rel(v, p.x, p.y);
            if (r.along > 7 && r.along < 30 && r.lat > 0.8 && r.lat < 10) {
              p.board = v;
              v.fare = { ped: p, t: 14 };
              break;
            }
          }
        }
      }
      // furgoni: si fermano in doppia fila a scaricare, con le quattro frecce
      if (v.sub === "furgone") {
        v.unloadD = (v.unloadD === undefined ? rnd(120, 400) : v.unloadD) - v.speed * dt;
        // 1.0.0: si scarica di giorno (dalle 6 alle 20), non di notte
        const hU = world.hour();
        const okRoad = (v.edge.cls === "street" || v.edge.cls === "street_limited" || v.edge.cls === "tertiary" || v.edge.cls === "service") && hU >= 6 && hU < 20;
        if (v.unloading > 0) {
          v.unloading -= dt;
          laneOverride = curbLane(v) + 0.3;
          v.hazard = true;
          target = 0;
          if (v.unloading <= 0) {
            v.hazard = false;
            v.departT = 2.5;
            v.unloadD = rnd(300, 700);
          }
        } else if (v.unloadD < 30) {
          const at = v.s + Math.max(0, v.unloadD);
          if (!okRoad || at > v.edge.len - 20 || at < 10) v.unloadD = Math.max(v.unloadD, left + 40);
          else {
            laneOverride = curbLane(v) + 0.3;
            ind = 1;
            target = Math.min(target, 1.5 + Math.max(0, v.unloadD) * 0.35);
            if (v.unloadD <= 0) v.unloading = rnd(12, 25);
          }
        }
      }
      // 0.8.0: fattorini: ogni tanto accostano al marciapiede per una consegna
      if (v.kind === "fattorino" && !v.keep) {
        if (v.delivering > 0) {
          v.delivering -= dt;
          laneOverride = baseLane(v) + 0.5;
          target = 0;
          if (v.delivering <= 0) {
            v.departT = 2;
            v.delivD = rnd(300, 700);
          }
        } else {
          v.delivD = (v.delivD === undefined ? rnd(150, 500) : v.delivD) - v.speed * dt;
          if (v.delivD < 20) {
            const at = v.s + Math.max(0, v.delivD);
            const okRoad = PARK_CLS.has(v.edge.cls) || v.edge.cls === "service";
            if (!okRoad || at > v.edge.len - 15 || at < 8) v.delivD = Math.max(v.delivD, left + 30);
            else {
              laneOverride = baseLane(v) + 0.5;
              ind = 1;
              target = Math.min(target, 1.2 + Math.max(0, v.delivD) * 0.4);
              if (v.delivD <= 0) v.delivering = rnd(8, 18);
            }
          }
        }
      }
      // 0.8.0: auto del traffico che parcheggiano: freccia a destra, si accosta
      // nella corsia dei posti auto e si ferma (poi un giorno ripartirà)
      if (v.kind === "auto" && !v.sub && !v.keep && !v.target && !v.update && !v.parkState) {
        v.parkD = (v.parkD === undefined ? rnd(150, 1500) : v.parkD) - v.speed * dt;
        if (v.parkD <= 0) {
          v.parkD = rnd(300, 900);
          const spotOk = PARK_CLS.has(v.edge.cls) && !(v.edge.oneway && MULTI.has(v.edge.cls)) && left > 30 && v.s > 6 && parkedCount < MAX_PARKED;
          if (spotOk && parkSpotOk(v.edge, v.s + 14, v.dir, parkLane(v), v.len, v.width)) {
            const spotS = v.s + 14;
            const spot = RG().pointAt(v.edge, spotS, v.dir);
            const pl = parkLane(v);
            const sx = spot.x + spot.hy * pl;
            const sy = spot.y - spot.hx * pl;
            if (!vehicles.some((o) => o !== v && Math.abs(o.x - sx) < 7 && Math.abs(o.y - sy) < 7)) {
              v.parkState = "in";
              v.parkS = spotS;
              v.parkEdge = v.edge;
            }
          }
        }
      }
      if (v.parkState === "in") {
        if (v.edge !== v.parkEdge) v.parkState = null;
        else {
          laneOverride = parkLane(v);
          ind = 1;
          const rest = v.parkS - v.s;
          target = Math.min(target, Math.max(0, 0.6 + rest * 0.4));
          if (rest < 0.8 && Math.abs(v.lane - parkLane(v)) < 0.25 && v.speed < 0.6) {
            v.parkState = "stay";
            v.parkT = rnd(30, 140);
            v.speed = 0;
          }
        }
      } else if (v.parkState === "out") {
        // uscita dal parcheggio: freccia a sinistra, piano finché non si è in corsia
        ind = -1;
        target = Math.min(target, 3);
        if (Math.abs(v.lane - baseLane(v)) < 0.35) v.parkState = null;
      }
      // 0.8.0: inversione a U: piano, con la freccia a sinistra
      if (v.uturn > 0) {
        v.uturn -= dt;
        ind = -1;
        target = Math.min(target, 2.5);
      }
      if (v.planned && v.planned.uturn && v.kind !== "tram" && left < 30) {
        ind = -1;
        if (v.planned.wrongWay) {
          // senso unico che finisce: niente contromano, ci si ferma e si aspetta
          target = Math.min(target, Math.max(0, (left - 3) * 0.5));
          if (left < 6 && v.speed < 0.3) v.holding = true;
        } else target = Math.min(target, 2 + left * 0.25);
      }
      // 0.8.0: ambulanza mandata a un incidente: ci va con la sirena, si ferma
      // accanto coi lampeggianti, poi riparte e l'incidente si sgombera
      if (v.rescue) {
        const r = v.rescue;
        r.t += dt;
        const dR = Math.hypot(r.x - v.x, r.y - v.y);
        if (r.phase === "go") {
          v.siren = true;
          v.pathAge += dt;
          if (v.pathAge > 3 && graph) {
            v.pathAge = 0;
            const from = v.dir > 0 ? v.edge.b : v.edge.a;
            v.path = RG().shortestPath(graph, from, RG().nearestNode(graph, r.x, r.y), (e) => !closed.has(ekey(e))) || null;
          }
          if (dR < 30) target = Math.min(target, 2 + Math.max(0, dR - 12) * 0.4);
          if (dR < 14) {
            r.phase = "scene";
            r.t = 0;
            v.path = null;
          } else if (r.t > 70) {
            v.rescue = null; // non ci arriva: si lascia perdere
            v.siren = false;
          }
        }
        if (v.rescue && r.phase === "scene") {
          v.siren = false;
          v.lightsOnly = true;
          v.hazard = true;
          laneOverride = curbLane(v);
          target = 0;
          for (const o of r.cars) if (vehicles.includes(o) && o.crashed) o.crashTimer = Math.max(o.crashTimer, 3);
          if (r.t > r.stay) {
            for (const o of r.cars) if (vehicles.includes(o) && o.crashed) o.crashTimer = Math.min(o.crashTimer, 2);
            v.rescue = null;
            v.lightsOnly = false;
            v.hazard = false;
            v.departT = 2.5;
          }
        }
      }
      if (v.departT > 0) {
        v.departT -= dt;
        ind = -1;
      }
      if (v.stopTimer > 0) {
        v.stopTimer -= dt;
        target = 0;
      }
      // precedenze agli incroci senza semaforo (ci si ferma prima, non dentro)
      v.yielding = false;
      if (v.kind !== "tram" && !v.siren && !v.distracted && left < 16 && left > 3) {
        const node = v.dir > 0 ? v.edge.b : v.edge.a;
        if (node && node.edges.length >= 3 && !nodeHasLight(node) && mustYield(v, node)) {
          if (!v.yieldT) v.yieldT = rnd(0.01, 0.6);
          v.yieldT += dt;
          // dopo 6 s si passa comunque (niente incroci bloccati per sempre)
          if (v.yieldT < 6) {
            v.yielding = true;
            target = Math.min(target, Math.max(0, (left - 4) * 0.8));
          }
        } else if (v.yieldT && v.yieldT < 6) v.yieldT = 0;
      } else v.yieldT = 0;
      // ambulanza o polizia vicina con la sirena: ci si accosta
      if (!v.siren && v.kind !== "tram") {
        const amb = sirenList.find((o) => o.siren && !o.dead && o !== v && !o.block && Math.hypot(o.x - v.x, o.y - v.y) < 45 && (o.hx * (v.x - o.x) + o.hy * (v.y - o.y)) > 0) || (ctx.playerSiren && ctx.playerSiren() && Math.hypot(car.x - v.x, car.y - v.y) < 45 ? car : null);
        v.corridor = false;
        if (amb) {
          target = Math.min(target, 1);
          laneAdd = 1.6;
          // 0.8.0: corridoio d'emergenza sulle strade a due corsie: chi è a
          // sinistra si sposta a sinistra, chi è a destra a destra
          if (v.edge.oneway && MULTI.has(v.edge.cls) && v.slot === -1 && !twoWheels) laneAdd = -1.4;
          // 1.1.0: a doppio senso chi è nella corsia di sinistra si stringe verso la mezzeria
          else if (wideTwoWay(v.edge) && v.slot === -1 && !twoWheels) laneAdd = -0.8;
          v.corridor = true;
        }
      }
      // clacson del giocatore da dietro: chi è davanti si riscuote e si sposta
      if (hornNow && shapeNow && v.kind !== "tram") {
        const dx = v.x - car.x;
        const dy = v.y - car.y;
        const al = dx * shapeNow.fwd[0] + dy * shapeNow.fwd[1];
        const la = Math.abs(dx * shapeNow.right[0] + dy * shapeNow.right[1]);
        if (al > 2 && al < 28 && la < 2.6 && v.hx * shapeNow.fwd[0] + v.hy * shapeNow.fwd[1] > 0.5) v.hornT = 2.5;
      }
      if (v.hornT > 0) {
        v.hornT -= dt;
        v.distracted = false;
        if (v.reactT > 0) v.reactT = 0;
        laneAdd = Math.max(laneAdd, twoWheels ? 0.4 : 0.8);
      }
      const targetFree = target; // quanto andrebbe con la strada libera
      // sorpasso finito (o ostacolo sparito)
      if (v.passing) {
        const o = v.passing;
        // 1.0.0: il giocatore che si sta aggirando riparte: si rinuncia e si rientra
        const gone = o === playerObj ? car.speedKmh > 8 : !vehicles.includes(o);
        if (gone || rel(v, o.x, o.y).along < -(o.len / 2 + v.len / 2 + 2) || Math.abs(o.x - v.x) > 40 || Math.abs(o.y - v.y) > 40) {
          v.passing = null;
          v.returning = true;
        }
      }
      const ahead = gapAhead(v, v.passing);
      v.lastGap = ahead.gap;
      const ob = ahead.who && ahead.who.kind ? ahead.who : null;
      // ostacolo fermo (doppia fila, panne, incidente, bus alla fermata,
      // furgone che scarica) o bici lenta: si aggira se di fronte è libero
      const canPass = !v.edge.oneway && v.kind !== "tram" && !twoWheels;
      if (!v.passing && canPass && ob && ahead.gap < 20 && left > 10) {
        const parked = parkedLike(ob);
        const slow = ob.kind === "bici" && ob.speed < targetFree - 2;
        if ((parked || slow) && oncomingClear(v, ahead.gap + ob.len + 8)) v.passing = ob;
      }
      // 1.0.0: l'auto del giocatore ferma in corsia da più di 5 s (senza un
      // motivo: niente semaforo, coda o pedoni davanti) si aggira come
      // un'auto in sosta, se di fronte è libero; dritta sulla strada, non di traverso
      if (!v.passing && canPass && ahead.isPlayer && ahead.gap < 20 && ahead.gap > 1.5 && left > 10 && playerStillT > 5 && !playerExcused) {
        const align = Math.abs(playerObj.hx * v.hx + playerObj.hy * v.hy);
        if (align > 0.85 && oncomingClear(v, ahead.gap + playerObj.len + 8)) v.passing = playerObj;
      }
      // 0.8.0: bici e fattorini: aggirano chi è in sosta sul bordo (restando
      // nella loro metà strada) e in coda passano piano sulla destra
      let twoLane = null;
      v.filtering = false;
      if (twoWheels) {
        const cx0 = v.x - v.hy * v.lane;
        const cy0 = v.y + v.hx * v.lane;
        for (const o of vehicles) {
          if (o === v || !parkedLike(o)) continue;
          if (Math.abs(o.x - v.x) > 16 || Math.abs(o.y - v.y) > 16) continue;
          const ro = rel(v, o.x, o.y);
          if (ro.along < 0 || ro.along > 14) continue;
          const oLat = (o.x - cx0) * v.hy - (o.y - cy0) * v.hx;
          if (Math.abs(oLat - v.lane) > (o.width + v.width) / 2 + 0.2) continue;
          const l = oLat - (o.width / 2 + v.width / 2 + 0.4);
          if (l > (v.edge.oneway ? -1 : 0.3)) twoLane = twoLane === null ? l : Math.min(twoLane, l);
        }
        const wide = (HALF_WIDTH[v.edge.cls] || 4.5) >= 4.5;
        if (twoLane === null && wide && ob && !ob.parkState && ob.kind !== "bici" && ob.kind !== "fattorino" && ob.speed < 1 && ahead.gap < 10) {
          laneAdd = Math.max(laneAdd, 0.45);
          v.filtering = true;
          target = Math.min(target, 3);
        }
      }
      let passLane = null;
      if (v.passing) {
        const o = v.passing;
        // mezzeria della strada all'altezza del veicolo
        const cx = v.x - v.hy * v.lane;
        const cy = v.y + v.hx * v.lane;
        const oLat = (o.x - cx) * v.hy - (o.y - cy) * v.hx;
        // 1.0.0: più spazio di lato quando si supera una bici
        passLane = Math.max(-1.6, oLat - (o.width / 2 + v.width / 2 + (o.kind === "bici" ? 1.1 : 0.5)));
        const ro = rel(v, o.x, o.y);
        target = Math.min(target, o.kind === "bici" ? Math.max(o.speed + 3, 6) : 6);
        if (v.lane > passLane + 0.4) {
          ind = -1;
          // ancora dietro: si avanza piano mentre ci si sposta
          if (ro.along - o.len / 2 - v.len / 2 < 3) target = Math.min(target, 1.2);
          // arriva qualcuno di fronte prima di affiancarsi: si rinuncia
          if (ro.along > 0 && !oncomingClear(v, ro.along + o.len + 8)) v.passing = null;
        }
      }
      // strade larghe a senso unico: si cambia corsia per superare chi è lento
      // 1.1.0: anche sulle strade larghe a doppio senso (due corsie per senso)
      const multi = ((v.edge.oneway && MULTI.has(v.edge.cls)) || wideTwoWay(v.edge)) && !twoWheels && v.kind !== "tram";
      if (multi) {
        if (!v.slot) v.slot = 1;
        v.slotCool = (v.slotCool || 0) - dt;
        if (v.slotCool <= 0) {
          if (v.slot === 1 && ob && ahead.gap < 30 && ob.speed < targetFree - 2.5 && laneFree(v, slotLane(v.edge, -1) - v.lane, 10, 30)) {
            v.slot = -1;
            v.slotCool = 5;
          } else if (v.slot === -1 && laneFree(v, slotLane(v.edge, 1) - v.lane, 8, 35)) {
            v.slot = 1;
            v.slotCool = 5;
          }
        }
      }
      let laneT = laneOverride !== null ? laneOverride : baseLane(v) + laneAdd;
      // 1.1.0: sulle strade larghe a doppio senso mai oltre il bordo della carreggiata
      if (wideTwoWay(v.edge)) laneT = Math.min(laneT, halfOf(v.edge.cls) - v.width / 2 - 0.3);
      if (v.passing && passLane !== null) laneT = Math.min(laneT, passLane);
      if (twoLane !== null && laneOverride === null) laneT = Math.min(laneT, twoLane);
      if (ind === 0 && (v.returning || multi) && !twoWheels && Math.abs(laneT - v.lane) > 0.5) ind = laneT > v.lane ? 1 : -1;
      if (v.returning && Math.abs(laneT - v.lane) < 0.3) v.returning = false;
      // spostamento laterale: più svelto quando si va, lento da fermi
      if (v.kind !== "tram") {
        const step = Math.min(1.8, 0.6 + v.speed * 0.3) * dt;
        const dl = laneT - v.lane;
        if (Number.isFinite(dl)) v.lane += Math.max(-step, Math.min(step, dl));
      }
      // distanza di sicurezza: frenata graduale che tiene conto della velocità
      // di chi sta davanti (modello del guidatore intelligente)
      let idm = Infinity;
      if (ahead.gap < Infinity) {
        // 0.8.0: col brutto tempo si tiene più distanza
        // 1.0.0: dietro l'auto del giocatore si sta più larghi (frena di
        // colpo, fa retromarcia): niente tamponamenti
        const T = ((twoWheels ? 0.8 : 1.2) / v.driver) * wxNow.gap * (ahead.isPlayer ? 1.35 : 1);
        const s0 = (twoWheels ? 1.2 : 2.2) + (ahead.isPlayer ? 1.2 : 0);
        const dv = v.speed - ahead.lv;
        const sStar = s0 + Math.max(0, v.speed * T + (v.speed * dv) / (2 * Math.sqrt(6)));
        idm = 2 * (1 - (sStar / Math.max(0.3, ahead.gap)) ** 2);
        if (!Number.isFinite(idm)) idm = 0;
        if (ahead.gap < s0 * 0.5) target = 0;
      }
      // 0.8.0: verde ma dopo l'incrocio la coda è ferma e non c'è posto:
      // si aspetta alla linea invece di restare in mezzo all'incrocio
      v.boxWait = false;
      if (boxLine && ahead.gap < Infinity && ahead.lv < 1) {
        const leadAlong = ahead.gap + v.len / 2 + (ahead.who && ahead.who.len ? ahead.who.len / 2 : 2);
        if (leadAlong > boxLine.along && leadAlong - boxLine.along < 10 + v.len + 3) {
          target = Math.min(target, Math.max(0, boxLine.toLine * 0.7));
          v.boxWait = true;
        }
      }
      // curva o svolta più avanti: rallenta e mette la freccia
      planNext(v);
      if (v.planned && v.kind !== "tram") {
        if (left < 30) {
          const turn = v.planned.turn;
          if (v.planned.uturn) ind = -1;
          else if (Math.abs(turn) > 0.5) {
            ind = turn > 0 ? 1 : -1;
            // 0.8.0: i mezzi pesanti svoltano più piano
            const heavy = v.kind === "bus" || (v.look && v.look.modelId === "furgone") ? 0.75 : 1;
            target = Math.min(target, (4 + left * 0.35 + (1 - Math.min(1, Math.abs(turn) / 1.6)) * 6) * heavy);
          }
        }
      }
      v.indicator = ind;
      // bloccati dall'auto del giocatore: clacson
      // 1.0.0: non se il giocatore è fermo per un motivo (rosso, coda, pedoni)
      if (ahead.isPlayer && ahead.gap < 8 && v.speed < 1 && car.speedKmh < 3 && v.kind !== "tram" && !playerExcused && !v.passing) {
        v.blockedTimer += dt;
        // 1.0.0: un colpo dopo 6 s, poi al massimo uno ogni 9 s (prima si
        // prova ad aggirare l'auto ferma)
        if (v.blockedTimer > 6 && v.honk <= 0) {
          v.honk = 0.5;
          v.blockedTimer = -3;
          audio.setVoice(`h${v.id}`, "clacson", true);
        }
      } else {
        v.blockedTimer = 0;
      }
      // chi sta davanti non parte con la strada libera (distratto al verde): colpo di clacson
      if (ob && !v.passing && v.speed < 0.3 && ob.speed < 0.3 && targetFree > 4 && !ob.yielding && !ob.redStop && !ob.update && !ob.crashed && !ob.hazard && !ob.atStop && !ob.fare && !(ob.unloading > 0) && !parkedLike(ob) && !ob.pedYield && !ob.boxWait && !(ob.uturn > 0) && !ob.parkState && (ob.lastGap === undefined || ob.lastGap > 8)) {
        v.queueT = (v.queueT || 0) + dt;
        if (v.queueT > 2.5 && clock > (v.honkCool || 0) && v.honk <= 0 && v.kind !== "tram" && Math.hypot(v.x - car.x, v.y - car.y) < 90) {
          v.honkCool = clock + 12;
          v.honk = 0.35;
          audio.setVoice(`h${v.id}`, "clacson", true);
          // il clacson lo sveglia
          ob.distracted = false;
          if (ob.reactT > 0) ob.reactT = 0;
        }
      } else {
        v.queueT = 0;
      }
      if (v.honk > 0) {
        v.honk -= dt;
        if (v.honk <= 0) audio.setVoice(`h${v.id}`, null, false);
      }
      // 1.0.0: incastro: fermo con la strada libera davanti che non arriva
      // mai (muso contro muso, coda bloccata da un altro incastrato), senza
      // semafori rossi vicini né precedenze o pedoni da aspettare
      const legit = v.redStop || v.yielding || v.pedYield || v.boxWait || v.atStop || v.fare || v.unloading > 0 || v.delivering > 0 || v.parkState || v.stopTimer > 0 || ahead.isPlayer;
      if (v.speed < 0.2 && targetFree > 3 && !legit && ahead.gap < 6 && (!ob || ob.jamT > 0 || ob.holding || ob.crashed || (ob.speed < 0.2 && ob.hx * v.hx + ob.hy * v.hy < -0.3)) && redAhead(v, 60) === null) v.jamT = (v.jamT || 0) + dt;
      else v.jamT = 0;
      // ripartenza a cascata: da fermi si parte dopo un attimo di reazione
      if (v.speed < 0.2 && (target < 0.5 || idm < 0.3)) {
        v.stillT = (v.stillT || 0) + dt;
        v.reactT = undefined;
      } else if (v.speed < 0.2 && (v.stillT || 0) > 0.8) {
        if (v.reactT === undefined) v.reactT = v.distracted ? rnd(1.8, 3.5) : rnd(0.3, 1.0);
        v.reactT -= dt;
        if (v.reactT > 0) target = 0;
        else {
          v.stillT = 0;
          v.reactT = undefined;
        }
      } else if (v.speed >= 0.2) v.stillT = 0;
      // accelerazione dolce: si parte piano e si arriva piano (niente scatti)
      // 0.8.0: ogni tipo ha la sua accelerazione (bus e tram lenti, sportive svelte)
      let wantAcc = Math.max(-6, Math.min(accelOf(v), (target - v.speed) * 1.5));
      wantAcc = Math.min(wantAcc, Math.max(-8, idm));
      v.acc = (v.acc || 0) + Math.max(-12 * dt, Math.min(3 * dt, wantAcc - (v.acc || 0)));
      if (target < v.speed - 3 || idm < -2) v.acc = Math.min(v.acc, wantAcc);
      if (!Number.isFinite(v.acc)) v.acc = 0;
      const prev = v.speed;
      v.speed = Math.max(0, v.speed + v.acc * dt);
      v.braking = v.speed < prev - 0.01 * dt || v.speed < 0.5;
      // 0.8.0: strada finita: fermi con le quattro frecce, via solo fuori vista
      if (!advance(v, v.speed * dt)) {
        v.holding = true;
        placeOnEdge(v);
      }
    }

    // --- Polizia ---
    // 1.1.0: difficoltà della polizia (opzione world.policeLevel: "facile",
    // "normale", "difficile"; se manca vale "normale", cioè come prima).
    // Con 1-2 stelle la pattuglia resta gentile a ogni livello; in tempi
    // tranquilli resta una sola pattuglia (metà del tempo nessuna).
    const POLICE_LEVELS = {
      // calm: secondi senza essere visti per perdere una stella; patrols: pattuglie
      // al massimo da ricercati; blockStars: stelle per i posti di blocco (e le
      // strisce chiodate); blockEvery: secondi tra un posto di blocco e l'altro;
      // heliStars: stelle per l'elicottero; push: m/s in più per stella; bust:
      // secondi accanto all'auto ferma per l'arresto
      facile: { calm: 8, patrols: 2, blockStars: 4, blockEvery: 50, heliStars: 5, push: 1, bust: 4.5 },
      normale: { calm: 12, patrols: 4, blockStars: 3, blockEvery: 35, heliStars: 5, push: 2, bust: 3 },
      difficile: { calm: 16, patrols: 5, blockStars: 3, blockEvery: 25, heliStars: 4, push: 3, bust: 2.5 },
    };
    function policeLevelName() {
      const l = S.world && S.world.policeLevel;
      return POLICE_LEVELS[l] ? l : "normale";
    }
    function PL() {
      return POLICE_LEVELS[policeLevelName()];
    }

    // La polizia vede chi scappa solo se è vicino o se nessun palazzo è in mezzo.
    function policeSees(v, fo) {
      if (ctx.hidden && ctx.hidden()) return false;
      const dx = fo.x - v.x;
      const dy = fo.y - v.y;
      const d = Math.hypot(dx, dy);
      if (d < 30) return true;
      if (d > 160 || !Number.isFinite(d)) return false;
      return rayToBuilding(v.x, v.y, dx / d, dy / d, d) >= d - 1.5;
    }

    // Punto di ricerca su una strada vicino all'ultima posizione nota.
    function searchPoint(c) {
      const n = graph && RG().nearestNode(graph, c.x + rnd(-90, 90), c.y + rnd(-90, 90));
      return n ? { x: n.x, y: n.y } : { x: c.x, y: c.y };
    }

    // Torna sul grafo dal nodo più vicino (dopo un tratto fuori strada).
    function backOnRoad(v) {
      const n = RG().nearestNode(graph, v.x, v.y);
      if (!n || !n.edges.length) return false;
      v.edge = n.edges[0];
      v.dir = v.edge.a === n ? 1 : -1;
      v.s = 0;
      v.offRoad = false;
      v.path = null;
      return true;
    }

    function updatePolice(v, dt) {
      if (v.free) {
        updateFree(v, dt);
        if (!v.free) v.crashed = false;
        return;
      }
      v.pathAge += dt;
      // bersaglio: chi guida (o va a piedi) oppure l'auto in fuga di un imprevisto
      const chasing = v.chaseTarget && vehicles.includes(v.chaseTarget) ? v.chaseTarget : null;
      const hunting = wanted > 0 || chasing;
      if (!hunting) {
        // 1.0.0: finita la caccia, le pattuglie in più rientrano: spariscono
        // appena nessuno le vede (e non troppo vicino)
        if (v.leaving && !v.keep && Math.hypot(v.x - car.x, v.y - car.y) > 90 && outOfSight(v.x, v.y)) {
          removeVehicle(v);
          return;
        }
        // pattuglia normale: guida come tutti (semafori, precedenze, limiti)
        if (v.offRoad && !backOnRoad(v)) return;
        v.siren = false;
        v.path = null;
        v.search = null;
        v.sees = false;
        updateVehicle(v, dt);
        return;
      }
      v.laneCtl = false;
      v.indicator = 0;
      let fo;
      let sees;
      if (chasing) {
        fo = { x: chasing.x, y: chasing.y, speedKmh: chasing.speed * 3.6 };
        sees = true;
      } else {
        const real = focus();
        v.seeAge = (v.seeAge || 0) - dt;
        if (v.seeAge <= 0) {
          v.seeAge = 0.25;
          v.sees = policeSees(v, real);
        }
        if (v.sees) {
          seenT = clock;
          lastSeen = { x: real.x, y: real.y };
        }
        sees = v.sees;
        // la centrale passa la posizione a tutte le pattuglie per qualche secondo
        if (clock - seenT < 2.5) {
          // si punta dove sarà, non dove è: si taglia la strada
          const d0 = Math.hypot(real.x - v.x, real.y - v.y);
          const lead = Math.max(0, Math.min(4, d0 / Math.max(10, v.speed + 5)));
          fo = { x: real.x + foVx * lead, y: real.y + foVy * lead, speedKmh: real.speedKmh, real };
          v.search = null;
        } else {
          // tracce perse: si va all'ultima posizione nota e si cerca lì intorno
          const ls = lastSeen || real;
          if (!v.search) v.search = { x: ls.x, y: ls.y };
          if (Math.hypot(v.search.x - v.x, v.search.y - v.y) < 25) {
            v.search = searchPoint(ls);
            v.pathAge = 99;
          }
          fo = { x: v.search.x, y: v.search.y, speedKmh: 0 };
        }
      }
      const real = fo.real || fo;
      const dist = Math.hypot(fo.x - v.x, fo.y - v.y);
      const realD = Math.hypot(real.x - v.x, real.y - v.y);
      const close = sees && realD <= 25;
      if (!close && (dist > 25 || v.pathAge > 3) && v.pathAge > 1) {
        v.pathAge = 0;
        const g = graph;
        const from = v.dir > 0 ? v.edge.b : v.edge.a;
        const goal = RG().nearestNode(g, fo.x, fo.y);
        v.path = RG().shortestPath(g, from, goal, (e) => !closed.has(ekey(e))) || null;
      }
      if (close) {
        // vicino e a vista. Con 1-2 stelle (un'infrazione) la pattuglia si
        // accosta e si ferma a qualche metro per la multa, senza toccare
        // l'auto; da 3 stelle in su si va dritti addosso, per bloccarla.
        const gentle = !chasing && wanted <= 2;
        const sh0 = car.getShape ? car.getShape() : null;
        const backX = gentle && sh0 ? -sh0.fwd[0] * 7 : 0;
        const backY = gentle && sh0 ? -sh0.fwd[1] * 7 : 0;
        const ax = gentle ? real.x + backX : real.x + foVx * 0.5;
        const ay = gentle ? real.y + backY : real.y + foVy * 0.5;
        const dx = (chasing ? real.x : ax) - v.x;
        const dy = (chasing ? real.y : ay) - v.y;
        const l = Math.hypot(dx, dy) || 1;
        const turn = Math.min(1, 3 * dt);
        v.hx += (dx / l - v.hx) * turn;
        v.hy += (dy / l - v.hy) * turn;
        const hl = Math.hypot(v.hx, v.hy) || 1;
        v.hx /= hl;
        v.hy /= hl;
        // ci si ferma a 5 m dall'auto (con 1-2 stelle a 6,5 m, con calma)
        const stopAt = gentle ? 6.5 : 5;
        let target = Math.max(0, Math.min(v.vmax + wanted * PL().push, (real.speedKmh || 0) / 3.6 + (gentle ? 2 : 4), (realD - stopAt) * (gentle ? 0.9 : 1.5)));
        if (!Number.isFinite(target)) target = 0;
        v.speed += Math.max(-8 * dt, Math.min(4 * dt, target - v.speed));
        v.x += v.hx * v.speed * dt;
        v.y += v.hy * v.speed * dt;
        v.offRoad = true;
        // fuori strada non attraversa i palazzi: se ne tocca uno si ferma
        for (const b of ctx.buildings()) {
          if (Math.abs(b.bbox.minX - v.x) > 60 && Math.abs(b.bbox.maxX - v.x) > 60) continue;
          if (window.World.pointInPolygon(v.x, v.y, b.ring)) {
            v.x -= v.hx * v.speed * dt * 2;
            v.y -= v.hy * v.speed * dt * 2;
            v.speed = 0;
            break;
          }
        }
        return;
      }
      if (v.offRoad && !backOnRoad(v)) return;
      v.siren = true;
      // a vista o appena segnalato si corre; mentre si cerca si va più piano
      let target = clock - seenT < 2.5 || chasing ? v.vmax + wanted * PL().push : 12;
      // 0.8.0: con 1-2 stelle o mentre si cerca, col rosso si attraversa con prudenza
      if (!chasing && (wanted <= 2 || clock - seenT > 2.5)) {
        const red = redAhead(v, 30);
        if (red !== null) target = Math.min(target, 6 + Math.max(0, red - 10) * 0.5);
      }
      const ahead = gapAhead(v);
      if (ahead.gap < Infinity && !ahead.isPlayer) target = Math.min(target, Math.max(2, (ahead.gap - 2) * 1.2));
      v.speed += Math.max(-7 * dt, Math.min(3.5 * dt, target - v.speed));
      if (!advance(v, v.speed * dt)) {
        v.path = null;
        if (!advance(v, 0.01)) removeVehicle(v);
      }
    }

    function setWanted(n, reason) {
      const before = wanted;
      wanted = Math.max(0, Math.min(5, n));
      if (wanted > before) {
        everChased = true;
        calmTimer = 0;
        // la segnalazione dice alla centrale dove sei adesso
        const f = focus();
        seenT = clock;
        lastSeen = { x: f.x, y: f.y };
        if (reason) message(`${reason}: ricercato ${"★".repeat(wanted)}`);
        audio.playWhistle && vigile && Math.hypot(vigile.x - car.x, vigile.y - car.y) < 70 && audio.playWhistle();
      }
      if (wanted === 0 && before > 0) {
        if (everChased) {
          STATS.escapes += 1;
          message("Polizia seminata");
          if (ctx.onEscape) ctx.onEscape();
        }
        everChased = false;
      }
      wantedEl.hidden = wanted === 0;
      if (wanted > before) {
        wantedEl.classList.remove("up");
        void wantedEl.offsetWidth;
        wantedEl.classList.add("up");
      }
      wantedEl.textContent = "★".repeat(wanted) + "☆".repeat(5 - wanted);
      wantedEl.setAttribute("aria-label", `Ricercato: ${wanted} stelle su 5`);
    }

    function witnessed(range) {
      // conta solo una pattuglia che ti vede davvero: abbastanza vicina e senza
      // palazzi in mezzo (prima bastava averla entro 150 m, anche dietro un isolato)
      const fo = focus();
      const police = vehicles.some((v) => v.kind === "polizia" && !v.block && Math.hypot(v.x - fo.x, v.y - fo.y) < range && policeSees(v, fo));
      const vig = vigile && Math.hypot(vigile.x - car.x, vigile.y - car.y) < 60;
      return police || vig;
    }

    const SERIOUS = new Set(["Furto d'auto", "Pedone urtato"]);
    function infraction(reason, stars, needsWitness) {
      if (!S.world.police) return;
      if (clock - lastInfraction < 3) return;
      if (needsWitness && !witnessed(90)) {
        lastInfraction = clock;
        // Senza pattuglie che vedono, le infrazioni lievi (semaforo rosso,
        // incidente leggero) non hanno conseguenze: niente passanti che
        // chiamano la polizia per ogni cosa (era noioso). Solo i fatti gravi
        // (2 stelle o più, furto, pedone urtato) li denuncia un passante
        // vicino (entro 25 m) che vede la scena.
        if (stars < 2 && !SERIOUS.has(reason)) return;
        // un passante che ha visto chiama la polizia (ci mette qualche secondo)
        const fo = focus();
        let best = null;
        let bestD = 25;
        for (const p of peds) {
          if (p.fallen > 0 || p.calling || p.board || p.child) continue;
          const d = Math.hypot(p.x - fo.x, p.y - fo.y);
          if (d < bestD) {
            bestD = d;
            best = p;
          }
        }
        if (best && !pendingCall) {
          best.calling = true;
          if (best.mesh.phone) best.mesh.phone(true);
          pendingCall = { ped: best, t: rnd(6, 10), reason, stars };
          message(`${reason}: un passante ti ha visto e chiama la polizia`);
        } else if (!best) {
          message(`${reason} (nessuno ti ha visto)`);
        }
        return;
      }
      lastInfraction = clock;
      setWanted(wanted + stars, needsWitness ? `${reason}, ti ha visto una pattuglia` : reason);
    }

    function updateCall(dt) {
      if (!pendingCall) return;
      pendingCall.t -= dt;
      if (pendingCall.t > 0) return;
      const c = pendingCall;
      pendingCall = null;
      c.ped.calling = false;
      if (c.ped.mesh.phone) c.ped.mesh.phone(false);
      if (!S.world.police) return;
      setWanted(wanted + c.stars, "Un testimone ha chiamato la polizia");
      if (!graph) return;
      const at = spawnPointOn(graph, (e) => !closed.has(ekey(e)));
      if (at) addVehicle("polizia", at);
    }

    // Posto di blocco: due pattuglie di traverso su una strada davanti.
    function tryRoadblock() {
      const fo = focus();
      const fwd = car.getShape().fwd;
      let best = null;
      let bestScore = -Infinity;
      for (const e of graph.edges) {
        if (e.len < 12 || closed.has(ekey(e))) continue;
        const p = RG().pointAt(e, e.len / 2, 1);
        const dx = p.x - fo.x;
        const dy = p.y - fo.y;
        const d = Math.hypot(dx, dy);
        if (d < 80 || d > 170) continue;
        const cos = (dx * fwd[0] + dy * fwd[1]) / d;
        if (cos < 0.75) continue;
        // le pattuglie si mettono dove non si vedono ancora: dietro un
        // palazzo o una curva, così non compaiono dal nulla in mezzo alla strada
        if (rayToBuilding(fo.x, fo.y, dx / d, dy / d, d) >= d - 2) continue;
        const score = cos - Math.abs(d - 120) / 200;
        // 0.9.0: le pattuglie e le transenne non invadono altre strade, gli
        // incroci o le strisce
        if (score > bestScore && blockSpotOk(e, p)) {
          bestScore = score;
          best = e;
        }
      }
      if (!best) return;
      const p = RG().pointAt(best, best.len / 2, 1);
      const cars = [];
      for (const side of [-1, 1]) {
        const v = addVehicle("polizia", { e: best, s: best.len / 2, dir: 1 }, { keep: true, block: true, update: blockUpdate });
        v.siren = true;
        v.hx = p.hy * side;
        v.hy = -p.hx * side;
        v.x = p.x + p.hy * side * 2.1;
        v.y = p.y - p.hx * side * 2.1;
        cars.push(v);
      }
      // sulle strade larghe le transenne chiudono il resto della carreggiata,
      // in fila con le pattuglie (di traverso), e solo dove c'è posto
      const half = halfOf(best.cls);
      const meshes = [];
      const solids = [];
      if (half > 5) {
        const spots = barrierSpots(p, 5.05, half - 0.9).concat(barrierSpots(p, -half + 0.9, -5.05));
        addBarriers(spots, meshes, solids);
      }
      // 1.1.0: strisce chiodate sul lato da cui si arriva
      const spikes = addSpikes(best, fo);
      roadblock = { cars, x: p.x, y: p.y, meshes, solids, spikes };
      message("Posto di blocco con le strisce chiodate più avanti!");
    }

    // Posto per un posto di blocco al centro del tratto `e` (punto p): lontano
    // dagli incroci e dalle strisce, con tutta la carreggiata (pattuglie di
    // traverso comprese) fuori dalle altre strade e dai palazzi.
    function blockSpotOk(e, p) {
      if (e.len < 30) return false;
      for (const c of clusters) if (Math.abs(c.x - p.x) < 22 && Math.abs(c.y - p.y) < 22) return false;
      for (const [cx, cy] of world.data.crossings || NO_SEGS) if (Math.abs(cx - p.x) < 9 && Math.abs(cy - p.y) < 9) return false;
      const own = ownRoad(p.x, p.y);
      const reach = Math.max(4.6, halfOf(e.cls));
      for (const lat of [-reach, -2.1, 0, 2.1, reach]) {
        for (const along of [-1.2, 1.2]) {
          const x = p.x + p.hy * lat + p.hx * along;
          const y = p.y - p.hx * lat + p.hy * along;
          if (clearance(x, y, own) < ROAD_MARGIN || inBuilding(x, y, 0)) return false;
        }
      }
      return true;
    }

    function blockUpdate(v) {
      v.speed = 0;
      v.siren = !v.lightsOnly;
    }

    function updateRoadblock(dt) {
      roadblockTimer -= dt;
      const fo = focus();
      if (roadblock) {
        const far = Math.hypot(roadblock.x - fo.x, roadblock.y - fo.y) > 320;
        if (wanted < 2 || far) {
          // 0.8.0: il posto di blocco si smonta solo quando non lo si vede;
          // intanto le pattuglie spengono la sirena e tengono i lampeggianti
          const live = roadblock.cars.filter((v) => vehicles.includes(v));
          for (const v of live) {
            v.siren = false;
            v.lightsOnly = true;
          }
          if (far || (live.every((v) => outOfSight(v.x, v.y)) && roadblock.meshes.every((m) => outOfSight(m.root.userData.x, m.root.userData.y)) && (!roadblock.spikes || outOfSight(roadblock.spikes.x, roadblock.spikes.y)))) {
            for (const v of live) removeVehicle(v);
            for (const m of roadblock.meshes) scene.remove(m.root);
            if (roadblock.spikes && roadblock.spikes.mesh) scene.remove(roadblock.spikes.mesh);
            roadblock = null;
            roadblockTimer = 30;
          }
        } else for (const v of roadblock.cars) if (vehicles.includes(v)) v.lightsOnly = false;
        return;
      }
      if (wanted >= PL().blockStars && roadblockTimer <= 0 && graph) {
        roadblockTimer = PL().blockEvery;
        tryRoadblock();
      }
    }

    // Elicottero: col massimo delle stelle segue dall'alto, di notte col faro.
    function updateHeli(dt) {
      const fo = focus();
      if (!heli && wanted >= PL().heliStars && scene) {
        const m = window.Meshes.helicopter();
        scene.add(m.root);
        const spot = window.Meshes.wallGlow(0xfff4d0);
        spot.root.rotation.x = -Math.PI / 2;
        spot.root.scale.set(12, 12, 1);
        scene.add(spot.root);
        heli = { mesh: m, spot, x: fo.x - 120, y: fo.y - 120, h: 55, heading: 0 };
        message("Elicottero della polizia in arrivo");
      }
      if (!heli) return;
      if (wanted < PL().heliStars - 1) {
        heli.leaving = true;
      }
      // sotto un tunnel o nascosto non ti vede: gira in tondo sull'ultima posizione nota
      const blind = (ctx.hidden && ctx.hidden()) || (ctx.inTunnel && ctx.inTunnel());
      const ls = lastSeen || fo;
      let tx;
      let ty;
      if (heli.leaving) {
        tx = heli.x + 40;
        ty = heli.y + 40;
        heli.aim = { x: fo.x, y: fo.y };
      } else if (blind) {
        const a = clock * 0.35;
        tx = ls.x + Math.sin(a) * 45;
        ty = ls.y + Math.cos(a) * 45;
        heli.aim = { x: ls.x + Math.sin(a * 1.7) * 20, y: ls.y + Math.cos(a * 1.3) * 20 };
      } else {
        tx = fo.x - Math.sin(car.theta) * 20;
        ty = fo.y - Math.cos(car.theta) * 20;
        heli.aim = { x: fo.x, y: fo.y };
      }
      const dx = tx - heli.x;
      const dy = ty - heli.y;
      const d = Math.hypot(dx, dy);
      const sp = Math.min(32, d * 0.8);
      if (d > 0.5) {
        heli.x += (dx / d) * sp * dt;
        heli.y += (dy / d) * sp * dt;
        heli.heading = Math.atan2(dx, dy);
      }
      audio.setVoice("heli", "elicottero", true);
      const s = car.getShape();
      const ddx = heli.x - fo.x;
      const ddy = heli.y - fo.y;
      audio.updateVoice("heli", [ddx * s.right[0] + ddy * s.right[1], ddx * s.fwd[0] + ddy * s.fwd[1]], 0, dt);
      if (heli.leaving && Math.hypot(heli.x - fo.x, heli.y - fo.y) > 300) {
        scene.remove(heli.mesh.root);
        scene.remove(heli.spot.root);
        audio.setVoice("heli", null, false);
        heli = null;
      }
    }

    // 0.8.0: un veicolo di un imprevisto finito torna traffico normale
    // (l'auto in panne resta accostata come parcheggiata, con le quattro frecce).
    function releaseVehicle(v) {
      v.keep = false;
      v.chaseTarget = null;
      if (v.kind === "polizia") {
        v.siren = false;
        v.path = null;
      }
      if (v.update) {
        v.update = null;
        v.parkState = "stay";
        v.parkT = rnd(60, 200);
        v.speed = 0;
      } else if (v.kind === "auto") {
        v.vmax = 12;
        v.driver = rnd(0.9, 1.1);
        v.distracted = false;
      }
    }

    // Imprevisti: un inseguimento che passa vicino, un'auto in panne.
    function updateHappening(dt) {
      if (happening) {
        happening.t += dt;
        const alive = happening.cars.filter((v) => vehicles.includes(v));
        const fo = focus();
        const far = alive.every((v) => Math.hypot(v.x - fo.x, v.y - fo.y) > 260);
        if (!alive.length || far || happening.t > 120) {
          // 0.8.0: chi si vede non sparisce: torna nel traffico normale
          for (const v of alive) {
            if (far || outOfSight(v.x, v.y)) removeVehicle(v);
            else releaseVehicle(v);
          }
          happening = null;
        } else if (happening.kind === "panne") {
          const v = happening.cars[0];
          const near = Math.hypot(v.x - car.x, v.y - car.y) < 9 && car.speedKmh < 3;
          happening.help = near ? happening.help + dt : 0;
          if (happening.help > 3 && !happening.done) {
            happening.done = true;
            v.hazard = false;
            v.update = null;
            v.keep = false;
            if (ctx.onHelp) ctx.onHelp();
          }
        }
        return;
      }
      happeningTimer -= dt;
      if (happeningTimer > 0 || !graph || !graph.edges.length || wanted > 0) return;
      happeningTimer = rnd(180, 360);
      if (Math.random() < 0.5) {
        const at = spawnPointOn(graph, (e) => e.len > 25);
        if (!at) return;
        const runner = addVehicle("auto", at, { vmax: 22, driver: 1.3, distracted: true, keep: true });
        const behind = { e: at.e, s: Math.max(0, at.s - 18 * at.dir), dir: at.dir };
        const bp = RG().pointAt(behind.e, behind.s, behind.dir);
        const bd = Math.hypot(bp.x - car.x, bp.y - car.y) || 1;
        if (!hiddenFromPlayer(bp.x, bp.y, bd, car.getShape())) {
          removeVehicle(runner);
          happeningTimer = 20; // si riprova tra poco, altrove
          return;
        }
        const cop = addVehicle("polizia", behind, { keep: true });
        cop.chaseTarget = runner;
        happening = { kind: "inseguimento", cars: [runner, cop], t: 0 };
        message("Inseguimento in corso qui vicino");
      } else {
        const at = spawnPointOn(graph, (e) => e.len > 25 && (e.cls === "street" || e.cls === "tertiary" || e.cls === "secondary"));
        if (!at) return;
        const v = addVehicle("auto", at, { keep: true, update: () => {}, speed: 0, hazard: true });
        v.lane = at.e.oneway ? 2.2 : 3.3;
        placeOnEdge(v);
        // 1.1.0: a volte perde olio (sotto il motore)
        addOil(v.x + v.hx * v.len * 0.3, v.y + v.hy * v.len * 0.3, 0.3);
        happening = { kind: "panne", cars: [v], t: 0, help: 0 };
        message("Un'auto in panne più avanti: fermati accanto per aiutare");
      }
    }

    function updateWanted(dt) {
      updateCall(dt);
      if (!S.world.police) {
        if (wanted) setWanted(0);
        return;
      }
      updateRoadblock(dt);
      updateHeli(dt);
      const fo0 = focus();
      const hidden = ctx.hidden && ctx.hidden();
      // 0.7.0: conta essere visti, non solo avere la polizia vicino: dietro i
      // palazzi le pattuglie perdono le tracce e le stelle possono calare
      const heliSees = !hidden && heli && !heli.leaving && !(ctx.inTunnel && ctx.inTunnel());
      if (heliSees && wanted > 0) {
        seenT = clock;
        lastSeen = { x: fo0.x, y: fo0.y };
      }
      const policeNear = !hidden && (clock - seenT < 1 || !!heliSees);
      if (wanted > 0) {
        calmTimer = policeNear ? 0 : calmTimer + dt;
        if (calmTimer > PL().calm) {
          calmTimer = 0;
          setWanted(wanted - 1);
        }
        // arresto: auto ferma (o chi va a piedi) con una pattuglia accanto
        const close = vehicles.some((v) => v.kind === "polizia" && Math.hypot(v.x - fo0.x, v.y - fo0.y) < (wanted <= 2 ? 10 : 8));
        bustTimer = close && fo0.speedKmh < 4 ? bustTimer + dt : 0;
        if (bustTimer > PL().bust) {
          bustTimer = 0;
          everChased = false;
          setWanted(0);
          for (const v of vehicles.filter((x) => x.kind === "polizia")) v.path = null;
          if (ctx.onBusted) ctx.onBusted();
        }
      }
      // pattuglie: una in giro sempre, di più con le stelle
      // pattuglie: in tempi tranquilli una sola, e solo ogni tanto (metà del
      // tempo nessuna); ricercati: una per stella, al massimo quattro
      const idlePatrol = Math.floor(clock / 240) % 2 === 0 ? 1 : 0;
      const want = wanted > 0 ? Math.min(PL().patrols, wanted) : idlePatrol;
      const patrols = vehicles.filter((v) => v.kind === "polizia" && !v.block && !v.chaseTarget);
      const have = patrols.length;
      // 1.0.0: pattuglie oltre quelle che servono: le più lontane rientrano
      if (wanted === 0 && have > want) {
        const extra = patrols.filter((v) => !v.keep).sort((a, b) => Math.hypot(b.x - fo0.x, b.y - fo0.y) - Math.hypot(a.x - fo0.x, a.y - fo0.y));
        for (let i = 0; i < extra.length; i++) extra[i].leaving = i < have - want;
      } else if (wanted > 0) for (const v of patrols) v.leaving = false;
      if (have < want && graph && graph.edges.length) {
        const at = spawnPointOn(graph, (e) => !closed.has(ekey(e)));
        if (at) {
          // una pattuglia nuova arriva da lontano: niente volanti che spuntano
          // a due isolati e ti sono addosso in pochi secondi
          const p = RG().pointAt(at.e, at.s, at.dir);
          if (Math.hypot(p.x - fo0.x, p.y - fo0.y) > 110) addVehicle("polizia", at);
        }
      }
      // eccesso di velocità davanti a una pattuglia
      const limit = ctx.speedLimit() || 50;
      speedingTimer = car.speedKmh > limit + 30 ? speedingTimer + dt : 0;
      if (speedingTimer > 1.5 && witnessed(90)) {
        speedingTimer = 0;
        infraction("Eccesso di velocità", 1, false);
      }
    }

    // 1.0.0: com'è il giocatore per il traffico: dove sta, da quanto è
    // fermo, se è fermo per un motivo (semaforo non verde davanti, un veicolo
    // fermo subito davanti, pedoni sulle strisce) e se aspetta di entrare in
    // un incrocio senza semaforo (allora qualcuno lo fa passare).
    function updatePlayerState(dt) {
      const sh = shapeNow;
      if (!sh) return;
      playerObj.x = car.x;
      playerObj.y = car.y;
      playerObj.hx = sh.fwd[0];
      playerObj.hy = sh.fwd[1];
      playerObj.len = (car.halfLength || 2) * 2;
      playerObj.width = (car.halfWidth || 0.9) * 2;
      playerObj.speed = (car.speedKmh || 0) / 3.6;
      const still = car.speedKmh < 1.5;
      playerStillT = still ? playerStillT + dt : 0;
      playerExcused = false;
      if (car.speedKmh < 3) {
        const heading = Math.atan2(sh.fwd[0], sh.fwd[1]);
        for (const c of clusters) {
          const dx = c.x - car.x;
          const dy = c.y - car.y;
          if (Math.abs(dx) > 40 || Math.abs(dy) > 40) continue;
          const al = dx * sh.fwd[0] + dy * sh.fwd[1];
          if (al > 0 && al < 35 && Math.abs(dx * sh.right[0] + dy * sh.right[1]) < 14 && lightFor(c, heading) !== "verde") playerExcused = true;
        }
        if (!playerExcused) {
          for (const o of gridNear(vGrid, vehicles, car.x, car.y, NB_GAP)) {
            const dx = o.x - car.x;
            const dy = o.y - car.y;
            if (Math.abs(dx) > 14 || Math.abs(dy) > 14 || o.speed > 1) continue;
            const al = dx * sh.fwd[0] + dy * sh.fwd[1];
            if (al > 0 && al < 10 && Math.abs(dx * sh.right[0] + dy * sh.right[1]) < 2) {
              playerExcused = true;
              break;
            }
          }
        }
        if (!playerExcused) {
          for (const p of crossers) {
            const dx = p.x - car.x;
            const dy = p.y - car.y;
            const al = dx * sh.fwd[0] + dy * sh.fwd[1];
            if (al > 0 && al < 14 && Math.abs(dx * sh.right[0] + dy * sh.right[1]) < 6) {
              playerExcused = true;
              break;
            }
          }
        }
      }
      // in attesa allo sbocco di un incrocio senza semaforo (si guarda ogni 0,5 s)
      if (car.speedKmh >= 5) {
        playerWaitNode = null;
        playerWaitT = 0;
        return;
      }
      playerWaitAge -= dt;
      if (playerWaitAge <= 0) {
        playerWaitAge = 0.5;
        const n = RG().nearestNode(graph, car.x + sh.fwd[0] * 7, car.y + sh.fwd[1] * 7);
        let ok = !!n && n.edges.length >= 3 && !nodeHasLight(n);
        if (ok) {
          const dx = n.x - car.x;
          const dy = n.y - car.y;
          const dd = Math.hypot(dx, dy);
          ok = dd > 2 && dd < 16 && (dx * sh.fwd[0] + dy * sh.fwd[1]) / dd > 0.6;
        }
        if (!ok) {
          playerWaitNode = null;
          playerWaitT = 0;
        } else if (!playerWaitNode || playerWaitNode.k !== n.k) {
          playerWaitNode = n;
          playerWaitT = 0;
        }
      }
      if (playerWaitNode) playerWaitT += dt;
    }

    // Semaforo rosso passato dal giocatore
    function checkRedLight() {
      for (const c of clusters) {
        const d = Math.hypot(c.x - car.x, c.y - car.y);
        if (d < 12) {
          if (lastSignalPassed !== c && car.speedKmh > 15) {
            lastSignalPassed = c;
            const st = lightFor(c, car.theta);
            if (st === "rosso") infraction("Semaforo rosso", 1, true);
          }
          return;
        }
      }
      lastSignalPassed = null;
    }

    // ------------------------------------------------------------------
    // 1.1.0: MACCHIE D'OLIO, STRISCE CHIODATE, REGOLE DELLA STRADA, CLACSON
    // ------------------------------------------------------------------
    // Disegno piatto a terra (solo nel browser: in node THREE non c'è).
    const canDrawFlat = () => !!scene && typeof THREE !== "undefined" && !!THREE.Mesh && !!THREE.CircleGeometry && !!THREE.BoxGeometry;

    // Macchie d'olio: rare, solo sulla carreggiata, dopo un incidente forte
    // o sotto un'auto in panne. Piatte (ci si passa sopra) e scivolose: la
    // presa la toglie world.js (world.oilSpots), qui si mettono e si disegnano.
    const oils = [];
    const MAX_OILS = 6;
    let lastOilT = -999;
    function oilMesh(r, seed) {
      if (!canDrawFlat()) return null;
      const geo = new THREE.CircleGeometry(1, 18);
      // bordo irregolare (stessa forma per la stessa macchia)
      const pos = geo.attributes && geo.attributes.position;
      if (pos) {
        for (let i = 1; i < pos.count; i++) {
          const k = 0.72 + 0.4 * Math.abs(Math.sin(seed * 12.9 + i * 2.3));
          pos.setX(i, pos.getX(i) * k);
          pos.setY(i, pos.getY(i) * k * 0.85);
        }
        pos.needsUpdate = true;
      }
      const mat = new THREE.MeshBasicMaterial({ color: 0x0c0c10, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = seed * 6.28;
      m.scale.set(r, r, 1);
      m.renderOrder = 1;
      scene.add(m);
      return m;
    }
    function addOil(x, y, chance) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
      // rare: al massimo una macchia nuova ogni due minuti
      if (clock - lastOilT < 120 || Math.random() > chance) return false;
      // solo sulla carreggiata (dentro il bordo di una strada percorribile)
      if (clearance(x, y) > -0.3) return false;
      if (oils.some((o) => Math.hypot(o.x - x, o.y - y) < 4)) return false;
      if (oils.length >= MAX_OILS) {
        // si toglie la più vecchia che nessuno vede; se le vede tutte, niente macchia nuova
        const i = oils.findIndex((o) => outOfSight(o.x, o.y));
        if (i < 0) return false;
        dropOil(i);
      }
      const r = rnd(0.9, 1.5);
      lastOilT = clock;
      const o = { x, y, r, mesh: oilMesh(r, Math.random()) };
      oils.push(o);
      syncOils();
      return true;
    }
    function dropOil(i) {
      const o = oils[i];
      if (o.mesh && scene) scene.remove(o.mesh);
      oils.splice(i, 1);
      syncOils();
    }
    function syncOils() {
      if (!Array.isArray(world.oilSpots)) return;
      world.oilSpots.length = 0;
      for (const o of oils) world.oilSpots.push({ x: o.x, y: o.y, r: o.r });
    }
    function updateOils() {
      // restano per tutta la partita; si tolgono solo se molto lontane (e non viste)
      for (let i = oils.length - 1; i >= 0; i--) {
        const o = oils[i];
        if (Math.hypot(o.x - car.x, o.y - car.y) > 700 && outOfSight(o.x, o.y)) dropOil(i);
      }
    }

    // Strisce chiodate: solo ai posti di blocco (da 3 stelle, o 4 col livello
    // facile), stese di traverso sulla carreggiata ~14 m prima delle pattuglie,
    // dal lato da cui si arriva. Con i danni "realistici" forano le gomme
    // davanti; altrimenti rallentano soltanto.
    function spikeMesh(len) {
      if (!canDrawFlat()) return null;
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(len, 0.025, 0.32), new THREE.MeshLambertMaterial({ color: 0x26272b }));
      base.position.y = 0.013;
      const teeth = new THREE.Mesh(new THREE.BoxGeometry(len - 0.1, 0.035, 0.1), new THREE.MeshLambertMaterial({ color: 0x9a9ea6 }));
      teeth.position.y = 0.03;
      g.add(base, teeth);
      scene.add(g);
      return g;
    }
    function addSpikes(e, fo) {
      const mid = RG().pointAt(e, e.len / 2, 1);
      const side = (fo.x - mid.x) * mid.hx + (fo.y - mid.y) * mid.hy >= 0 ? 1 : -1;
      const s = Math.max(2, Math.min(e.len - 2, e.len / 2 + side * 14));
      const p = RG().pointAt(e, s, 1);
      const half = Math.max(1.5, halfOf(e.cls) - 0.4);
      const mesh = spikeMesh(half * 2);
      if (mesh) Object.assign(mesh.userData, { x: p.x, y: p.y, heading: Math.atan2(p.hx, p.hy) });
      return { x: p.x, y: p.y, hx: p.hx, hy: p.hy, half, mesh, hit: false };
    }
    function checkSpikes() {
      const sp = roadblock && roadblock.spikes;
      if (!sp || sp.hit) return;
      const fo = focus();
      if (Math.hypot(fo.x - car.x, fo.y - car.y) > 1.5) return; // a piedi non conta
      const dx = car.x - sp.x;
      const dy = car.y - sp.y;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) return;
      const along = dx * sp.hx + dy * sp.hy;
      const lat = dx * sp.hy - dy * sp.hx;
      if (Math.abs(along) > (car.halfLength || 2) || Math.abs(lat) > sp.half + (car.halfWidth || 0.9)) return;
      if (car.speedKmh < 3) return;
      sp.hit = true;
      const realistic = S.world.damage === "realistici";
      if (realistic && Array.isArray(car.punctured)) {
        car.punctured[0] = true;
        car.punctured[1] = true;
        message("Strisce chiodate: gomme davanti forate!");
      } else {
        if (Number.isFinite(car.u)) car.u *= 0.7;
        message("Strisce chiodate: l'auto rallenta");
      }
    }

    // Contromano, marciapiede, strade ad accesso limitato e zone pedonali:
    // contano solo se una pattuglia vede davvero (niente vigile, niente
    // passanti che chiamano), una stella, e solo se non si è già ricercati.
    // Le strade ad accesso limitato sono quelle che la mappa dà come tali
    // (classe street_limited o access "restricted"); le zone pedonali sono le
    // strade di classe pedestrian. Nessuna zona inventata.
    let ruleAge = 0;
    const ruleT = { contromano: 0, marciapiede: 0, limitato: 0, pedonale: 0 };
    const ruleCool = { contromano: -99, marciapiede: -99, limitato: -99, pedonale: -99 };
    const RULE_MSG = { contromano: "Contromano", marciapiede: "Auto sul marciapiede", limitato: "Strada ad accesso limitato", pedonale: "Zona pedonale" };
    function patrolSees() {
      const fo = focus();
      return vehicles.some((v) => v.kind === "polizia" && !v.block && Math.hypot(v.x - fo.x, v.y - fo.y) < 90 && policeSees(v, fo));
    }
    function roadHere(x, y) {
      // tratto di strada percorribile su cui sta il punto (dentro la carreggiata);
      // `many` se il punto sta su più strade (incrocio: niente giudizi)
      let best = null;
      let bestD = Infinity;
      const roads = new Set();
      for (const sg of segsNear(x, y)) {
        if (!sg.road) continue;
        const d = window.World.distToSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by);
        if (d > sg.half) continue;
        roads.add(sg.road);
        if (d < bestD) {
          bestD = d;
          best = sg;
        }
      }
      return { seg: best, many: roads.size > 1 };
    }
    function checkRoadRules(dt) {
      ruleAge += dt;
      if (ruleAge < 0.25) return;
      const step = ruleAge;
      ruleAge = 0;
      const fo = focus();
      const driving = Math.hypot(fo.x - car.x, fo.y - car.y) < 1.5 && !(ctx.playerSiren && ctx.playerSiren());
      const sh = shapeNow;
      const now = { contromano: false, marciapiede: false, limitato: false, pedonale: false };
      if (S.world.police && driving && sh && car.speedKmh > 12 && !(ctx.inTunnel && ctx.inTunnel())) {
        const here = roadHere(car.x, car.y);
        const sg = here.seg;
        if (sg && !here.many) {
          const r = sg.road;
          const l = Math.hypot(sg.bx - sg.ax, sg.by - sg.ay) || 1;
          const ux = (sg.bx - sg.ax) / l;
          const uy = (sg.by - sg.ay) / l;
          const dot = sh.fwd[0] * ux + sh.fwd[1] * uy;
          // senso unico preso al contrario (il senso è quello del disegno della strada)
          if (r.oneway && dot < -0.7) now.contromano = true;
          // doppio senso: tutta l'auto nella metà di sinistra (a lungo: i sorpassi non contano)
          if (!r.oneway && Math.abs(dot) > 0.8) {
            const lat = (car.x - sg.ax) * uy - (car.y - sg.ay) * ux; // a destra della linea, nel verso del disegno
            const myRight = dot > 0 ? lat : -lat;
            if (myRight < -((car.halfWidth || 0.9) + 0.6)) now.contromano = "sinistra";
          }
          if (r.cls === "street_limited" || r.access === "restricted") now.limitato = true;
        } else if (!sg) {
          const c = clearance(car.x, car.y);
          if (c > 0.6 && c < 4 && world.nearestRoad(car.x, car.y, 2.5, (x) => x.cls === "path" || x.cls === "footway")) now.marciapiede = true;
          else if (c > 0.6 && world.nearestRoad(car.x, car.y, 3, (x) => x.cls === "pedestrian")) now.pedonale = true;
        }
      }
      for (const k in ruleT) {
        if (!now[k]) {
          ruleT[k] = 0;
          continue;
        }
        ruleT[k] += step;
        // quanto deve durare prima che conti: contromano a sinistra su una
        // strada a doppio senso 6 s (un sorpasso dura meno), il resto 2 s
        const need = now[k] === "sinistra" ? 6 : 2;
        if (ruleT[k] < need || clock - ruleCool[k] < 30 || wanted > 0) continue;
        if (!patrolSees()) continue;
        ruleCool[k] = clock;
        ruleT[k] = 0;
        infraction(`${RULE_MSG[k]}, ti ha visto una pattuglia`, 1, false);
      }
    }

    // Clacson delle altre auto: chi viene tagliato (il giocatore gli entra
    // davanti da un lato, vicino, mentre lui va più svelto) suona un colpo;
    // chi si trova il giocatore di fronte nella sua corsia suona più a lungo.
    let cutCool = 0;
    const NB_CUT = [];
    function checkCutOffs(dt) {
      cutCool -= dt;
      const sh = shapeNow;
      if (!sh) return;
      const fo = focus();
      const driving = Math.hypot(fo.x - car.x, fo.y - car.y) < 1.5;
      const ps = (car.speedKmh || 0) / 3.6;
      for (const v of gridNear(vGrid, vehicles, car.x, car.y, NB_CUT)) {
        if (v.dead || v.kind === "tram" || v.siren || v.block || v.free || v.crashed || v.parkState || v.update) {
          v.cutLat = undefined;
          continue;
        }
        const dx = car.x - v.x;
        const dy = car.y - v.y;
        if (Math.abs(dx) > 40 || Math.abs(dy) > 40) {
          v.cutLat = undefined;
          continue;
        }
        const along = dx * v.hx + dy * v.hy;
        const lat = dx * v.hy - dy * v.hx;
        const same = sh.fwd[0] * v.hx + sh.fwd[1] * v.hy;
        const prev = v.cutLat;
        v.cutLat = along > -3 && along < 16 ? lat : undefined;
        if (!driving || cutCool > 0 || v.honk > 0 || clock < (v.honkCool || 0)) continue;
        let honk = 0;
        // tagliato: prima di lato, ora davanti nella sua corsia, vicino, e lui più svelto
        if (prev !== undefined && same > 0.7 && Math.abs(prev) > 1.7 && Math.abs(lat) < 1.3 && along > 2 && along < 12 && v.speed > 4 && v.speed - ps > 1.5) honk = 0.4;
        // di fronte nella sua corsia (contromano)
        else if (same < -0.7 && Math.abs(lat) < 1.4 && along > 8 && along < 30 && v.speed > 3 && ps > 3) honk = 0.7;
        if (!honk) continue;
        v.honk = honk;
        v.honkCool = clock + 10;
        cutCool = 3;
        v.distracted = false;
        audio.setVoice(`h${v.id}`, "clacson", true);
      }
    }

    // --- Urti del giocatore contro i veicoli ---
    let lastImpactSeen = 0;
    function checkHits() {
      if (car.impactCount === lastImpactSeen) return;
      lastImpactSeen = car.impactCount;
      // botta forte: i passanti vicini si girano a guardare
      if (car.lastImpact > 6) playerCrash = { x: car.x, y: car.y, until: clock + 12 };
      const p = car.lastImpactPoint;
      if (!p) return;
      for (const v of vehicles) {
        const ring = obb(v.x, v.y, v.hx, v.hy, v.len / 2 + 0.4, v.width / 2 + 0.4);
        if (!window.World.pointInPolygon(p[0], p[1], ring)) continue;
        const hard = car.lastImpact > 6;
        if (v.kind === "polizia") infraction("Urto contro la polizia", 2, false);
        else if (car.lastImpact > 3) infraction("Incidente", 1, true);
        if (v.kind !== "polizia" && v.kind !== "tram") {
          v.stopTimer = hard ? 0 : 6;
          v.hazard = true;
          if (hard) {
            if (v.free) v.free.hard = true;
            else {
              v.crashed = true;
              v.crashTimer = 25;
              // 1.1.0: solo negli urti violenti, e di rado, una macchia d'olio
              if (car.lastImpact > 10) addOil(v.x + v.hx * v.len * 0.3, v.y + v.hy * v.len * 0.3, 0.3);
            }
            callRescue(v.x, v.y, [v]);
          }
          audio.setVoice(`h${v.id}`, "clacson", true);
          v.honk = 1.2;
        }
        if (ctx.onVehicleHit) ctx.onVehicleHit(v);
        return;
      }
    }

    // 0.8.0: soccorso agli incidenti: qualcuno chiama e dopo qualche secondo
    // arriva un'ambulanza da fuori vista (una chiamata alla volta)
    function callRescue(x, y, cars) {
      if (rescueCall || Math.hypot(x - car.x, y - car.y) > 250) return;
      if (vehicles.some((v) => v.rescue)) return;
      rescueCall = { x, y, cars, t: rnd(6, 12), tries: 0 };
    }

    function updateRescue(dt) {
      if (!rescueCall) return;
      const r = rescueCall;
      r.t -= dt;
      if (r.t > 0) return;
      if (!r.cars.some((o) => vehicles.includes(o) && o.crashed) || r.tries > 20) {
        rescueCall = null;
        return;
      }
      r.tries++;
      r.t = 1;
      const at = spawnPointOn(graph, (e) => e.cls !== "service" && e.len > 15);
      if (!at) return;
      const v = addVehicle("ambulanza", at);
      v.rescue = { x: r.x, y: r.y, cars: r.cars, phase: "go", t: 0, stay: rnd(14, 24) };
      v.pathAge = 99;
      rescueCall = null;
      if (Math.hypot(r.x - car.x, r.y - car.y) < 150) message("Ambulanza in arrivo sull'incidente");
    }

    // Incidenti tra veicoli del traffico (chi è distratto passa col rosso)
    function checkTrafficCrashes() {
      // 1.0.0: si confrontano solo i veicoli vicini (griglia fine da 8 m,
      // rifatta qui con le posizioni aggiornate), ogni coppia una volta
      const fine = new Map();
      for (const o of vehicles) {
        if (o.crashed || o.kind === "tram") continue;
        const k = cellKey(Math.floor(o.x / 8), Math.floor(o.y / 8));
        const l = fine.get(k);
        if (l) l.push(o);
        else fine.set(k, [o]);
      }
      for (let i = 0; i < vehicles.length; i++) {
        const a = vehicles[i];
        if (a.crashed || a.kind === "tram") continue;
        NB_CRASH.length = 0;
        const ix = Math.floor(a.x / 8);
        const iy = Math.floor(a.y / 8);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
          const l = fine.get(cellKey(ix + dx, iy + dy));
          if (l) for (const o of l) NB_CRASH.push(o);
        }
        for (const b of NB_CRASH) {
          if (b.id <= a.id || b.dead) continue;
          if (a.crashed) break;
          if (b.crashed || b.kind === "tram") continue;
          if (Math.abs(a.x - b.x) > 6 || Math.abs(a.y - b.y) > 6) continue; // lontani: niente conti
          const d =Math.hypot(a.x - b.x, a.y - b.y);
          const cross = Math.abs(a.hx * b.hy - a.hy * b.hx);
          if (d < (a.width + b.width) / 2 + 0.3 && cross > 0.5 && a.speed + b.speed > 4) {
            for (const v of [a, b]) {
              v.crashed = true;
              v.crashTimer = 30;
              v.hazard = true;
            }
            const fx = getCar3d() && getCar3d().effects();
            if (fx) {
              fx.sparks((a.x + b.x) / 2, (a.y + b.y) / 2, 20, 0, 0);
              fx.debris((a.x + b.x) / 2, (a.y + b.y) / 2, 14, 0, 0);
            }
            if (Math.hypot(a.x - car.x, a.y - car.y) < 120) message("Incidente più avanti");
            // 1.1.0: a volte resta una macchia d'olio
            addOil((a.x + b.x) / 2, (a.y + b.y) / 2, 0.25);
            callRescue((a.x + b.x) / 2, (a.y + b.y) / 2, [a, b]);
          }
        }
      }
    }

    // --- Pedoni, ciclisti a piedi, vigile, piccioni ---
    function addPed(at, mate, child) {
      // 1.0.0: un bambino è una persona più piccola (stessa figura, scalata)
      const mesh = child ? window.Meshes.person({ height: rnd(0.58, 0.68), wide: rnd(0.68, 0.76) }) : window.Meshes.person();
      const p = {
        mesh, edge: at.e, dir: at.dir, s: at.s, speed: mate ? mate.speed : rnd(1.1, 1.6), side: mate ? mate.side + (child ? 0.55 : 0.7) : rnd(-1.2, 0.5),
        x: 0, y: 0, hx: 0, hy: 1, dodge: 0, dodgeX: 0, dodgeY: 0, fallen: 0, sorry: false,
        st: {}, pause: 0, nextPause: rnd(15, 60), cheer: 0, run: 0, crossCool: rnd(5, 20), chatCool: rnd(10, 60),
      };
      // passi diversi: chi corre (sportivo), chi va piano, gli altri normali.
      // 1.0.0: niente jogging con la neve né a notte fonda
      if (!mate) {
        const r = Math.random();
        const h = world.hour();
        if (r < 0.06 && world.weather !== "pioggia" && world.weather !== "neve" && h >= 5.5 && h < 22) {
          p.jog = true;
          p.speed = rnd(2.6, 3.2);
        } else if (r < 0.17) p.speed = rnd(0.7, 0.95);
      }
      // 1.0.0: il bambino va per mano all'adulto (lo segue accanto)
      if (child && mate) {
        p.child = true;
        p.follow = mate;
        p.fmv = 0;
        mate.kid = p;
      }
      placePed(p);
      if (p.follow) {
        p.x = mate.x + mate.hy * 0.55;
        p.y = mate.y - mate.hx * 0.55;
        p.hx = mate.hx;
        p.hy = mate.hy;
      }
      scene.add(mesh.root);
      peds.push(p);
      // a volte si cammina in due, affiancati (chi corre va da solo); 1.0.0:
      // all'ora della scuola un adulto su quattro accompagna un bambino
      if (!mate && !p.jog && schoolTime() && Math.random() < 0.25) addPed(at, p, true);
      else if (!mate && !p.jog && Math.random() < 0.25) addPed(at, p);
    }

    // Pedone già impegnato in qualcosa (non lo si coinvolge in altro).
    function pedBusy(p) {
      return p.fallen > 0 || p.calling || !!p.cross || !!p.board || p.flee !== undefined || p.sitT > 0 || p.gawk > 0 || p.cheer > 0 || p.run > 0 || !!p.jog || !!p.chat || !!p.follow || !!p.kid;
    }

    // 1.0.0: passeggeri alla fermata dell'autobus: chi aspetta vicino sale
    // dalla porta davanti, ogni tanto qualcuno scende e va per la sua strada.
    function busPassengers(v) {
      const rx = v.hy;
      const ry = -v.hx;
      const doorX = v.x + rx * (v.width / 2 + 0.35) + v.hx * (v.len / 2 - 1.8);
      const doorY = v.y + ry * (v.width / 2 + 0.35) + v.hy * (v.len / 2 - 1.8);
      let up = Math.floor(rnd(0, 3.2));
      for (const p of peds) {
        if (up <= 0) break;
        if (pedBusy(p) || p.pause > 0) continue;
        if (Math.abs(p.x - doorX) > 14 || Math.abs(p.y - doorY) > 14) continue;
        const r = rel(v, p.x, p.y);
        if (r.lat < 0.8 || r.lat > 10 || Math.hypot(p.x - doorX, p.y - doorY) > 14) continue;
        p.board = v;
        p.busRide = true;
        up--;
      }
      if (!footGraph || !footGraph.edges.length || Math.random() < 0.4) return;
      const n = RG().nearestNode(footGraph, doorX, doorY);
      if (!n || Math.hypot(n.x - doorX, n.y - doorY) > 14) return;
      const down = Math.random() < 0.5 ? 1 : 2;
      for (let i = 0; i < down; i++) {
        const mesh = window.Meshes.person();
        const x = doorX + rx * 0.4 * i;
        const y = doorY + ry * 0.4 * i - v.hy * 0.5 * i;
        const p = { mesh, edge: n.edges[0], dir: 1, s: 0, speed: rnd(1.1, 1.5), side: 0, x, y, hx: rx, hy: ry, dodge: 0, dodgeX: 0, dodgeY: 0, fallen: 0, st: {}, pause: 0, nextPause: rnd(30, 80), cheer: 0, run: 0, crossCool: rnd(10, 30), chatCool: rnd(20, 60) };
        // si allontana dall'autobus verso il marciapiede (scivolando dalla porta)
        rejoinFoot(p, rx, ry);
        scene.add(mesh.root);
        peds.push(p);
      }
    }

    // Si riprende a camminare dal marciapiede più vicino, senza salti.
    // 0.8.0: con (ax, ay) si sceglie il tratto che va più in quella direzione.
    function rejoinFoot(p, ax, ay) {
      const n2 = footGraph && RG().nearestNode(footGraph, p.x, p.y);
      if (n2 && n2.edges.length) {
        p.edge = n2.edges[Math.floor(Math.random() * n2.edges.length)];
        if (ax !== undefined) {
          let best = -Infinity;
          for (const e of n2.edges) {
            const q = RG().pointAt(e, Math.min(3, e.len), e.a === n2 ? 1 : -1);
            const sc = q.hx * ax + q.hy * ay;
            if (sc > best) {
              best = sc;
              p.edge = e;
            }
          }
        }
        p.dir = p.edge.a === n2 ? 1 : -1;
        p.s = 0;
        p.side = 0;
        const q = RG().pointAt(p.edge, 0, p.dir);
        p.dodgeX = p.x - q.x;
        p.dodgeY = p.y - q.y;
      }
    }

    // Attraversamento sulle strisce in (cx, cy), strada con direzione `dir`.
    // Ognuno tiene il suo posto lungo le strisce; `delay` sfalsa le partenze.
    function makeCross(p, cx, cy, dir, delay) {
      const n = [dir[1], -dir[0]];
      const sideNow = (p.x - cx) * n[0] + (p.y - cy) * n[1] > 0 ? 1 : -1;
      const off = Math.max(-1.2, Math.min(1.2, (p.x - cx) * dir[0] + (p.y - cy) * dir[1]));
      const half = 4.5;
      const lit = clusters.some((k) => Math.hypot(k.x - cx, k.y - cy) < 30);
      return {
        to: [cx - n[0] * sideNow * half + dir[0] * off, cy - n[1] * sideNow * half + dir[1] * off],
        roadHeading: Math.atan2(dir[0], dir[1]),
        wait: lit,
        lit, // 0.8.0: strisce col semaforo (altrimenti si guarda prima di passare)
        cx,
        cy,
        looked: 0,
        waited: 0,
        delay: delay || 0,
      };
    }

    // 0.8.0: arriva qualcuno sulle strisce (`c`)? Veicoli che si avvicinano
    // ancora veloci (chi si sta fermando per lasciar passare non conta più
    // quando è quasi fermo) e l'auto di chi gioca.
    function trafficComing(c) {
      for (const o of vehicles) {
        if (o.speed < 1.5 || o.free || o.crashed) continue;
        if (Math.abs(o.x - c.cx) > 45 || Math.abs(o.y - c.cy) > 45) continue;
        const r = rel(o, c.cx, c.cy);
        if (r.along > -1 && r.along < o.speed * 3.5 + 4 && Math.abs(r.lat) < 6) return true;
      }
      const sh = shapeNow;
      const sp = (car.speedKmh || 0) / 3.6;
      if (sh && sp > 1.5) {
        const dx = c.cx - car.x;
        const dy = c.cy - car.y;
        const al = dx * sh.fwd[0] + dy * sh.fwd[1];
        const la = Math.abs(dx * sh.right[0] + dy * sh.right[1]);
        if (al > -1 && al < sp * 3.5 + 4 && la < 6) return true;
      }
      return false;
    }

    function placePed(p) {
      const q = RG().pointAt(p.edge, Math.max(0, Math.min(p.edge.len, p.s)), p.dir);
      p.hx = q.hx;
      p.hy = q.hy;
      p.x = q.x + q.hy * p.side + p.dodgeX;
      p.y = q.y - q.hx * p.side + p.dodgeY;
    }

    function updatePed(p, dt) {
      const dx = p.x - car.x;
      const dy = p.y - car.y;
      const d = Math.hypot(dx, dy);
      const st = p.st;
      st.fall = p.fallen > 0;
      st.rain = world.weather === "pioggia";
      st.run = false;
      st.cheer = false;
      st.wait = false;
      st.sit = false;
      // guarda l'auto quando è vicina o suona il clacson
      const hornNear = ctx.hornOn && ctx.hornOn() && d < 40;
      if (d < 15 || hornNear) {
        const ang = Math.atan2(car.x - p.x, car.y - p.y) - Math.atan2(p.hx, p.hy);
        st.look = Math.atan2(Math.sin(ang), Math.cos(ang));
      } else {
        st.look = 0;
        // 1.0.0: un'ambulanza o una volante con la sirena che passa vicino:
        // ci si gira a guardarla
        for (const o of sirensNear) {
          if (Math.abs(o.x - p.x) > 30 || Math.abs(o.y - p.y) > 30) continue;
          const ang = Math.atan2(o.x - p.x, o.y - p.y) - Math.atan2(p.hx, p.hy);
          st.look = Math.atan2(Math.sin(ang), Math.cos(ang));
          break;
        }
      }
      if (p.fallen > 0) {
        p.fallen -= dt;
        return;
      }
      // 1.0.0: il bambino sta accanto all'adulto che lo accompagna (alla sua
      // destra), si ferma e riparte con lui; se l'adulto non c'è più cammina da solo
      if (p.follow) {
        const a = p.follow;
        if (a.dead || a.board || a.flee !== undefined) {
          p.follow = null;
          if (a.kid === p) a.kid = null;
          p.nextPause = 99;
          rejoinFoot(p);
        } else {
          const tx = a.x + a.hy * 0.55 - p.x;
          const ty = a.y - a.hx * 0.55 - p.y;
          const l = Math.hypot(tx, ty);
          const sp = Math.min(l, (Math.max(a.speed, 1) * 1.5 + l) * dt);
          if (l > 0.03) {
            p.x += (tx / l) * sp;
            p.y += (ty / l) * sp;
          }
          p.fmv = dt > 0 ? sp / dt : 0;
          // guarda dove va (o dove guarda l'adulto, se sono fermi)
          if (l > 0.15) {
            p.hx += (tx / l - p.hx) * Math.min(1, dt * 6);
            p.hy += (ty / l - p.hy) * Math.min(1, dt * 6);
          } else {
            p.hx += (a.hx - p.hx) * Math.min(1, dt * 4);
            p.hy += (a.hy - p.hy) * Math.min(1, dt * 4);
          }
          const hl = Math.hypot(p.hx, p.hy) || 1;
          p.hx /= hl;
          p.hy /= hl;
          st.wait = p.fmv < 0.2;
          st.run = !!a.st.run;
          st.sit = false;
          // un bambino colpito in pieno inciampa come tutti
          const s0 = car.getShape();
          const al0 = dx * s0.fwd[0] + dy * s0.fwd[1];
          if (d < car.halfWidth + 0.3 && Math.abs(al0) < car.halfLength + 0.2 && car.speedKmh > 4) {
            p.fallen = 3;
            infraction("Pedone urtato", 1, true);
            car.u *= 0.85;
          }
          return;
        }
      }
      // ha fermato un taxi: va alla portiera e sale
      if (p.board) {
        const tv = p.board;
        // 1.0.0: anche l'autobus alla fermata (si sale dalla porta davanti)
        const bus = p.busRide && tv.kind === "bus";
        if (!vehicles.includes(tv) || (bus ? !tv.atStop : !tv.fare || tv.fare.ped !== p)) {
          p.board = null;
          p.busRide = false;
          rejoinFoot(p);
        } else {
          const fwdD = bus ? tv.len / 2 - 1.8 : -0.6;
          const doorX = tv.x + tv.hy * (tv.width / 2 + 0.35) + tv.hx * fwdD;
          const doorY = tv.y - tv.hx * (tv.width / 2 + 0.35) + tv.hy * fwdD;
          const tx = doorX - p.x;
          const ty = doorY - p.y;
          const l = Math.hypot(tx, ty);
          if (l < 0.5 && tv.speed < 0.5) {
            if (!bus) {
              tv.fare.boarded = true;
              tv.fare.t = 1.2;
            }
            removePed(p);
            return;
          }
          if (l > 0.05) {
            p.hx = tx / l;
            p.hy = ty / l;
            const sp = tv.speed < 0.5 ? 1.6 : 0.6; // il taxi sta ancora accostando: ci si avvicina piano
            p.x += p.hx * Math.min(l, sp * dt);
            p.y += p.hy * Math.min(l, sp * dt);
          }
          return;
        }
      }
      // seduto sulla panchina
      if (p.sitT > 0) {
        p.sitT -= dt;
        st.sit = true;
        if (p.sitT <= 0) {
          p.bench.taken = false;
          p.bench = null;
        }
        return;
      }
      // esulta se fai una bella derapata lì vicino
      if (d < 30 && Math.abs(car.slipAngleDeg) > 20 && car.speedKmh > 30) p.cheer = 2;
      if (p.cheer > 0) {
        p.cheer -= dt;
        st.cheer = true;
        p.hx = -dx / (d || 1);
        p.hy = -dy / (d || 1);
        return;
      }
      // auto che sbanda vicino: si scappa
      if (d < 14 && car.speedKmh > 30 && Math.abs(car.slipAngleDeg) > 15) p.run = 1.5;
      if (p.run > 0) {
        p.run -= dt;
        st.run = true;
        const l = d || 1;
        p.x += (dx / l) * 4 * dt;
        p.y += (dy / l) * 4 * dt;
        p.hx = dx / l;
        p.hy = dy / l;
        return;
      }
      // attraversa sulle strisce (aspetta il rosso per le auto se c'è un semaforo)
      if (p.cross) {
        const c = p.cross;
        if (c.wait) {
          st.wait = true;
          const cl = clusters.find((k) => Math.hypot(k.x - p.x, k.y - p.y) < 30);
          const stP = cl ? lightFor(cl, c.roadHeading) : null;
          if (!cl || stP === "rosso" || stP === "lampeggiante") c.wait = false;
          c.waited += dt;
          if (c.waited > 45) c.wait = false;
          return;
        }
        // in gruppo si parte un po' sfalsati
        if (c.delay > 0) {
          c.delay -= dt;
          st.wait = true;
          return;
        }
        // 0.8.0: strisce senza semaforo: prima di scendere si guarda e si
        // aspetta che chi arriva si fermi o passi (dopo 20 s si va comunque)
        if (!c.lit && !c.started) {
          if (c.looked < 20 && trafficComing(c)) {
            c.looked += dt;
            p.lookWait = true;
            st.wait = true;
            const ang = Math.atan2(Math.sin(clock * 0.9), 1) * 0.9; // gira la testa a destra e a sinistra
            st.look = ang;
            return;
          }
          c.started = true;
          p.lookWait = false;
        }
        p.crossing = true;
        const tx = c.to[0] - p.x;
        const ty = c.to[1] - p.y;
        const l = Math.hypot(tx, ty);
        // col clacson vicino si affretta il passo
        const sp = p.speed * (st.rain ? 1.3 : 1.15) * (hornNear ? 1.5 : 1);
        if (l < 0.3) {
          p.cross = null;
          p.crossing = false;
          p.lookWait = false;
          p.crossCool = rnd(20, 50);
          rejoinFoot(p);
        } else {
          p.hx = tx / l;
          p.hy = ty / l;
          p.x += p.hx * sp * dt;
          p.y += p.hy * sp * dt;
          return;
        }
      }
      // incidente lì vicino: ci si ferma a guardare, qualcuno riprende col telefono
      p.gawkCool = (p.gawkCool || 0) - dt;
      if (p.gawk > 0) {
        p.gawk -= dt;
        st.wait = true;
        st.look = 0;
        const gx = p.gawkAt.x - p.x;
        const gy = p.gawkAt.y - p.y;
        const gl = Math.hypot(gx, gy);
        if (gl > 0.1) {
          p.hx = gx / gl;
          p.hy = gy / gl;
        }
        if (p.gawk <= 0 && p.filming) {
          p.filming = false;
          if (!p.calling && p.mesh.phone) p.mesh.phone(false);
        }
        return;
      }
      if (crashSites.length && !p.calling && p.flee === undefined && !p.jog && p.gawkCool <= 0) {
        p.gawkCool = 2;
        for (const c of crashSites) {
          const cd = Math.hypot(c.x - p.x, c.y - p.y);
          if (cd > 28 || cd < 3) continue;
          p.gawk = rnd(5, 12);
          p.gawkAt = { x: c.x, y: c.y };
          p.gawkCool = 40;
          if (Math.random() < 0.35 && p.mesh.phone) {
            p.filming = true;
            p.mesh.phone(true);
          }
          return;
        }
      }
      // 1.0.0: due o tre conoscenti che si incontrano si fermano a parlare,
      // girati uno verso l'altro (la sera succede più spesso)
      if (p.chat) {
        const c = p.chat;
        c.t -= dt;
        st.wait = true;
        const gx = c.x - p.x;
        const gy = c.y - p.y;
        const gl = Math.hypot(gx, gy);
        if (gl > 0.05) {
          p.hx = gx / gl;
          p.hy = gy / gl;
        }
        // chi parla gesticola un po' con la testa
        st.look = Math.sin(clock * 0.7 + (c.seed || 0)) * 0.35;
        if (c.t <= 0 || (d < 6 && car.speedKmh > 25)) {
          p.chat = null;
          p.chatCool = rnd(60, 140);
          p.nextPause = Math.max(p.nextPause, 20);
        }
        return;
      }
      p.chatCool = (p.chatCool === undefined ? rnd(10, 60) : p.chatCool) - dt;
      if (p.chatCool <= 0) {
        const h = world.hour();
        const evening = h >= 18 && h < 23.5;
        p.chatCool = rnd(6, 14);
        if (!pedBusy(p) && !p.st.rain && Math.random() < (evening ? 0.45 : 0.2)) {
          const group = [p];
          for (const o of gridNear(pGrid, peds, p.x, p.y, NB_SEP)) {
            if (o === p || o.dead || pedBusy(o) || o.pause > 0 || o.fallen > 0) continue;
            if (Math.abs(o.x - p.x) > 2.4 || Math.abs(o.y - p.y) > 2.4 || Math.hypot(o.x - p.x, o.y - p.y) > 2.4) continue;
            group.push(o);
            if (group.length >= 3) break;
          }
          if (group.length >= 2) {
            const cx = group.reduce((a, o) => a + o.x, 0) / group.length;
            const cy = group.reduce((a, o) => a + o.y, 0) / group.length;
            const t = rnd(8, 22);
            for (const o of group) o.chat = { x: cx, y: cy, t: t + rnd(-1.5, 1.5), seed: rnd(0, 6) };
            return;
          }
        }
      }
      // pausa: al telefono o davanti a una vetrina (chi corre non si ferma)
      p.nextPause -= dt;
      if (p.pause > 0) {
        p.pause -= dt;
        st.wait = true;
        return;
      }
      if (p.nextPause <= 0 && !p.jog) {
        p.nextPause = rnd(30, 90);
        p.pause = rnd(3, 8);
      }
      if (p.calling) {
        p.hx = -dx / (d || 1);
        p.hy = -dy / (d || 1);
        return;
      }
      if (p.flee !== undefined && p.flee <= 0) {
        // 0.8.0: finita la fuga sparisce solo fuori vista; altrimenti torna a camminare
        if (outOfSight(p.x, p.y) || !p.fleeFoot) {
          if (outOfSight(p.x, p.y)) {
            removePed(p);
            return;
          }
          p.flee = 0.5; // ancora a vista e fuori dal marciapiede: corre ancora un po'
        } else {
          p.flee = undefined;
          p.fleeFoot = false;
          p.speed = rnd(1.2, 1.6);
          p.nextPause = rnd(20, 60);
          p.crossCool = rnd(20, 40);
        }
      }
      if (p.flee > 0) {
        // autista a cui hanno preso l'auto: scappa. 0.8.0: scende dall'auto,
        // poi corre lungo il marciapiede (non attraverso la strada)
        p.flee -= dt;
        if (!p.fleeFoot && p.flee < 4.8 && footGraph && footGraph.edges.length) {
          rejoinFoot(p, p.fx, p.fy);
          p.fleeFoot = true;
        }
        if (p.fleeFoot) {
          st.run = true;
          p.dodgeX *= 1 - Math.min(1, dt * 1.5);
          p.dodgeY *= 1 - Math.min(1, dt * 1.5);
          walkAlong(p, 4 * dt);
          return;
        }
        p.x += p.fx * 4.5 * dt;
        p.y += p.fy * 4.5 * dt;
        p.hx = p.fx;
        p.hy = p.fy;
        return;
      }
      // auto che arriva: salto di lato
      const s = car.getShape();
      const along = dx * s.fwd[0] + dy * s.fwd[1];
      const lat = dx * s.right[0] + dy * s.right[1];
      if (car.speedKmh > 5 && along > -1 && along < 4 + car.speedKmh / 6 && Math.abs(lat) < car.halfWidth + 1.2) {
        const away = lat >= 0 ? 1 : -1;
        p.dodgeX += s.right[0] * away * 6 * dt;
        p.dodgeY += s.right[1] * away * 6 * dt;
        p.dodge = 1;
      }
      // contatto: inciampa e si siede per terra qualche secondo
      if (d < car.halfWidth + 0.3 && Math.abs(along) < car.halfLength + 0.2 && car.speedKmh > 4) {
        p.fallen = 3;
          infraction("Pedone urtato", 1, true);
        car.u *= 0.85;
        return;
      }
      if (p.dodge > 0) {
        p.dodge -= dt;
        st.run = true; // salto di lato
      }
      p.dodgeX *= 1 - Math.min(1, dt * 0.3);
      p.dodgeY *= 1 - Math.min(1, dt * 0.3);
      if (p.jog) st.run = true; // chi fa jogging corre
      // panchina libera vicino: ci si siede per un po'
      if (ctx.benches && !p.jog && Math.random() < dt * 0.05) {
        for (const b of ctx.benches()) {
          if (b.taken || Math.hypot(b.x - p.x, b.y - p.y) > 4) continue;
          b.taken = true;
          p.bench = b;
          p.sitT = rnd(15, 40);
          p.x = b.x;
          p.y = b.y;
          p.hx = Math.sin(b.heading);
          p.hy = Math.cos(b.heading);
          return;
        }
      }
      // strisce pedonali vicine: si attraversa
      p.crossCool -= dt;
      if (p.crossCool <= 0) {
        p.crossCool = rnd(4, 10);
        for (const [cx, cy] of world.data.crossings) {
          if (Math.hypot(cx - p.x, cy - p.y) > 6 || Math.random() < 0.5) continue;
          const road = world.nearestRoad(cx, cy, 8, (r) => graph && r.cls !== "path" && r.cls !== "footway" && r.cls !== "pedestrian");
          if (!road) break;
          let best = 0;
          let dir = [0, 1];
          for (let i = 0; i < road.pts.length - 1; i++) {
            const [ax, ay] = road.pts[i];
            const [bx, by] = road.pts[i + 1];
            const dd = window.World.distToSegment(cx, cy, ax, ay, bx, by);
            if (i === 0 || dd < best) {
              best = dd;
              const l = Math.hypot(bx - ax, by - ay) || 1;
              dir = [(bx - ax) / l, (by - ay) / l];
            }
          }
          p.cross = makeCross(p, cx, cy, dir, 0);
          // chi aspetta lì vicino attraversa insieme: si va in gruppo
          for (const o of peds) {
            if (o === p || pedBusy(o) || Math.hypot(o.x - cx, o.y - cy) > 7 || Math.random() < 0.3) continue;
            o.cross = makeCross(o, cx, cy, dir, rnd(0.2, 1.2));
          }
          return;
        }
      }
      // evita chi gli viene addosso
      for (const o of peds) {
        if (o === p || o.fallen > 0) continue;
        const ox = o.x - p.x;
        const oy = o.y - p.y;
        const od = Math.hypot(ox, oy);
        if (od < 0.9 && ox * p.hx + oy * p.hy > 0) p.side += (p.side > o.side ? 1 : -1) * dt * 0.8;
      }
      p.side = Math.max(-1.6, Math.min(1.6, p.side));
      // 1.0.0: due persone non si compenetrano: chi è troppo vicino si
      // scosta piano (non vale per chi cammina accanto di proposito)
      for (const o of gridNear(pGrid, peds, p.x, p.y, NB_SEP)) {
        if (o === p || o.dead || o.fallen > 0 || o === p.kid || o.follow === p) continue;
        const ox = p.x - o.x;
        const oy = p.y - o.y;
        if (Math.abs(ox) > 0.55 || Math.abs(oy) > 0.55) continue;
        const od = Math.hypot(ox, oy);
        if (od >= 0.5) continue;
        const ux = od > 0.01 ? ox / od : p.hy;
        const uy = od > 0.01 ? oy / od : -p.hx;
        const push = Math.min(0.5 - od, 0.6 * dt);
        p.dodgeX += ux * push;
        p.dodgeY += uy * push;
      }
      // 1.0.0: all'ora di punta si cammina più svelti
      walkAlong(p, p.speed * (world.weather === "pioggia" ? 1.25 : 1) * (rushNow() ? 1.1 : 1) * dt);
    }

    // Avanza lungo i marciapiedi di `dist` metri.
    function walkAlong(p, dist) {
      p.s += dist;
      if (p.s > p.edge.len) {
        const node = p.dir > 0 ? p.edge.b : p.edge.a;
        const nx = RG().nextEdge(node, p.edge, [p.hx, p.hy], null, null);
        if (!nx) {
          p.dir = -p.dir;
          p.s = 0;
        } else {
          p.s -= p.edge.len;
          p.edge = nx.e;
          p.dir = nx.dir;
        }
      }
      placePed(p);
    }

    function removePed(p) {
      p.dead = true; // per le griglie del giro in corso
      if (p.chat) p.chat = null;
      scene.remove(p.mesh.root);
      peds.splice(peds.indexOf(p), 1);
    }

    function updateBirds(dt) {
      // stormi nelle zone pedonali vicine
      if (birds.length < 18 && footGraph && footGraph.edges.length && Math.random() < dt * 0.5) {
        const e = pick(footGraph.edges.filter((x) => x.cls === "pedestrian").length ? footGraph.edges.filter((x) => x.cls === "pedestrian") : footGraph.edges);
        const q = RG().pointAt(e, Math.random() * e.len, 1);
        const d = Math.hypot(q.x - car.x, q.y - car.y);
        if (d > 25 && d < 110) {
          for (let i = 0; i < 6; i++) {
            const m = window.Meshes.pigeon();
            const b = { mesh: m, x: q.x + rnd(-2, 2), y: q.y + rnd(-2, 2), h: 0, vx: 0, vy: 0, vh: 0, flying: false, life: 60, heading: rnd(0, 6.28) };
            scene.add(m.root);
            birds.push(b);
          }
        }
      }
      for (const b of birds.slice()) {
        const d = Math.hypot(b.x - car.x, b.y - car.y);
        if (!b.flying && d < 9 && car.speedKmh > 3) {
          b.flying = true;
          const a = Math.atan2(b.x - car.x, b.y - car.y) + rnd(-0.6, 0.6);
          b.vx = Math.sin(a) * rnd(4, 7);
          b.vy = Math.cos(a) * rnd(4, 7);
          b.vh = rnd(2.5, 4);
          b.heading = a;
          b.life = 4;
        }
        if (b.flying) {
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.h += b.vh * dt;
        } else if (Math.random() < dt * 0.5) {
          b.heading += rnd(-1, 1);
        }
        b.life -= dt;
        if (b.life <= 0 || d > DESPAWN) {
          scene.remove(b.mesh.root);
          birds.splice(birds.indexOf(b), 1);
        }
      }
    }

    function updateVigile() {
      // 0.8.0: il vigile arriva e se ne va solo fuori vista
      if (vigile) {
        const dv = Math.hypot(vigile.x - car.x, vigile.y - car.y);
        if (dv > DESPAWN && (outOfSight(vigile.x, vigile.y) || dv > DESPAWN + 80)) {
          scene.remove(vigile.mesh.root);
          vigile = null;
        }
        return;
      }
      if (Math.random() >= 0.01) return;
      // 0.9.0: il vigile lavora di giorno, mai agli incroci col lampeggiante,
      // e sta all'angolo dell'incrocio sul marciapiede (mai in carreggiata:
      // le auto non gli passano attraverso)
      const hour = world.hour();
      if (hour < 7 || hour >= 20) return;
      const near = clusters.filter((c) => c.corner && !isFlashing(c) && Math.hypot(c.x - car.x, c.y - car.y) < 180);
      if (!near.length) return;
      const c = pick(near);
      const at = c.corner;
      if (!outOfSight(at.x, at.y) || !offRoad(at.x, at.y, 0.4)) return;
      const mesh = window.Meshes.person({ shirt: 0x1d2b52, pants: 0x1d2b52, helmet: true, gloves: true });
      vigile = { mesh, x: at.x, y: at.y, cluster: c, face: at.face };
      scene.add(mesh.root);
    }

    // Fila di transenne di traverso alla strada nel punto p (con la sua
    // direzione), da `from` a `to` metri a destra della mezzeria. Ogni
    // transenna sta dove deve: mai sulla carreggiata di un'altra strada,
    // mai dentro un palazzo (quelle senza posto si saltano).
    function barrierSpots(p, from, to) {
      const out = [];
      const own = ownRoad(p.x, p.y);
      const n = Math.max(1, Math.round((to - from) / 2) + 1);
      const step = n > 1 ? (to - from) / (n - 1) : 0;
      for (let i = 0; i < n; i++) {
        const lat = from + step * i;
        const x = p.x + p.hy * lat;
        const y = p.y - p.hx * lat;
        const ends = [[x, y], [x + p.hy * 0.9, y - p.hx * 0.9], [x - p.hy * 0.9, y + p.hx * 0.9]];
        if (!ends.every(([qx, qy]) => clearance(qx, qy, own) >= ROAD_MARGIN && !inBuilding(qx, qy, 0))) continue;
        // il lato lungo della transenna (asse x del modello) va di traverso
        out.push({ x, y, heading: Math.atan2(p.hx, p.hy), roadX: p.x, roadY: p.y, hx: p.hx, hy: p.hy });
      }
      return out;
    }
    function addBarriers(spots, meshes, solids) {
      if (!window.Meshes.barrier) return;
      for (const b of spots) {
        const m = window.Meshes.barrier();
        Object.assign(m.root.userData, { x: b.x, y: b.y, heading: b.heading, roadX: b.roadX, roadY: b.roadY });
        scene.add(m.root);
        meshes.push(m);
        const ring = obb(b.x, b.y, b.hx, b.hy, 0.25, 1.0);
        solids.push({ ring, bbox: CU.bboxOf(ring) });
      }
    }

    // --- Eventi: strada chiusa con le transenne ---
    function updateEvent(dt) {
      if (event) {
        if (Math.hypot(event.x - car.x, event.y - car.y) > DESPAWN + 100) endEvent();
        return;
      }
      eventTimer -= dt;
      if (eventTimer > 0 || !graph || !graph.edges.length) return;
      eventTimer = rnd(240, 480);
      const candidates = graph.edges.filter((e) => e.len > 30 && e.len < 160 && (e.cls === "street" || e.cls === "street_limited"));
      for (let k = 0; k < 10 && candidates.length; k++) {
        const e = pick(candidates);
        const mid = RG().pointAt(e, e.len / 2, 1);
        const d = Math.hypot(mid.x - car.x, mid.y - car.y);
        if (d < 80 || d > 220) continue;
        // 0.9.0: transenne di traverso su tutta la larghezza della strada
        // chiusa, appena fuori dalla carreggiata della strada che incrocia
        const meshes = [];
        const solids = [];
        const half = halfOf(e.cls);
        const lines = [];
        for (const atA of [true, false]) {
          const node = atA ? e.a : e.b;
          let crossHalf = 0;
          for (const o of node.edges) if (o !== e) crossHalf = Math.max(crossHalf, halfOf(o.cls));
          // se la fila non sta tutta (incrocio storto), si arretra un po'
          let best = [];
          for (const extra of [1.6, 3, 4.5, 6.5]) {
            const back = Math.min(e.len / 2 - 2, crossHalf + extra);
            if (back < 2) break;
            const p = RG().pointAt(e, atA ? back : e.len - back, 1);
            const spots = barrierSpots(p, -half + 1, half - 1);
            if (spots.length > best.length) best = spots;
            if (best.length >= Math.round((2 * half - 2) / 2) + 1) break;
          }
          lines.push(best);
        }
        // una fila con dei buchi non chiude la strada: niente evento qui
        const full = Math.round((2 * half - 2) / 2) + 1;
        if (lines.some((l) => l.length < full)) continue;
        for (const l of lines) addBarriers(l, meshes, solids);
        if (!meshes.length) continue;
        closed.add(ekey(e));
        event = { edge: e, x: mid.x, y: mid.y, meshes, solids };
        // gente all'evento
        for (let i = 0; i < 6; i++) addPed({ e, s: rnd(5, e.len - 5), dir: Math.random() < 0.5 ? 1 : -1 });
        message("Strada chiusa per un evento più avanti");
        if (ctx.onRoadClosed) ctx.onRoadClosed(e);
        return;
      }
    }

    function endEvent() {
      for (const m of event.meshes) scene.remove(m.root);
      closed.delete(ekey(event.edge));
      event = null;
    }

    // --- Sirene ---
    function updateVoices(dt) {
      for (const v of vehicles) {
        const id = `v${v.id}`;
        const near = Math.hypot(v.x - car.x, v.y - car.y) < 260;
        const on = v.siren && near;
        audio.setVoice(id, on ? (v.kind === "polizia" ? "sirena-polizia" : "sirena-ambulanza") : null, on);
        if (on || v.honk > 0) {
          const dx = v.x - car.x;
          const dy = v.y - car.y;
          const s = car.getShape();
          const rel = [dx * s.right[0] + dy * s.right[1], dx * s.fwd[0] + dy * s.fwd[1]];
          const d = Math.hypot(dx, dy) || 1;
          const cw = car.u * s.fwd[0] + car.v * s.right[0];
          const ch = car.u * s.fwd[1] + car.v * s.right[1];
          const closing = (-(v.hx * v.speed - cw) * dx - (v.hy * v.speed - ch) * dy) / d;
          if (on) audio.updateVoice(id, rel, closing, dt);
          if (v.honk > 0) audio.updateVoice(`h${v.id}`, rel, closing, dt);
        }
      }
    }

    // --- Disegno: tutto relativo all'auto ---
    function render(dt, pose) {
      const night = world.night || world.preset === "dusk"; // fari accesi già al tramonto
      updateGlows(dt, pose);
      // auto incidentate: un filo di fumo dal cofano
      smokeAge += dt;
      if (smokeAge > 0.35) {
        smokeAge = 0;
        const fxs = getCar3d() && getCar3d().effects();
        if (fxs) for (const v of vehicles) if (v.crashed && Math.hypot(v.x - pose.x, v.y - pose.y) < 120) fxs.puff(v.x + v.hx * v.len * 0.35, v.y + v.hy * v.len * 0.35, 0.5, 0, 0, 0x5a5a5a, 0.9);
      }
      for (const v of vehicles) {
        // Il veicolo segue la linea della strada, che agli incroci ha spigoli:
        // la direzione lì cambia di colpo (anche di 90°). Si disegna allora
        // una curva: la direzione mostrata gira al più come con un raggio di
        // ~5 m e la posizione mostrata la segue, richiamata piano verso quella
        // vera. Solo disegno: collisioni e regole usano v.x, v.y.
        const trueHead = Math.atan2(v.hx, v.hy);
        const spR = v.free ? 0 : Math.max(0, v.speed || 0);
        if (v.rHead === undefined || !Number.isFinite(v.rx) || Math.hypot(v.rx - v.x, v.ry - v.y) > 6 || v.free || v.crashed) {
          v.rHead = trueHead;
          v.rx = v.x;
          v.ry = v.y;
        } else {
          const diff = Math.atan2(Math.sin(trueHead - v.rHead), Math.cos(trueHead - v.rHead));
          const maxStep = Math.max(1.2, spR / 5) * dt;
          v.rHead += Math.max(-maxStep, Math.min(maxStep, diff));
          v.rx += Math.sin(v.rHead) * spR * dt;
          v.ry += Math.cos(v.rHead) * spR * dt;
          const pull = Math.min(1, dt * 4);
          v.rx += (v.x - v.rx) * pull;
          v.ry += (v.y - v.ry) * pull;
        }
        v.mesh.root.position.set(v.rx - pose.x, 0, v.ry - pose.y);
        const head = v.rHead;
        v.mesh.root.rotation.set(0, head, 0);
        // velocità di rotazione: sterzo, rollio, piega delle bici
        const dh = v.prevHead === undefined ? 0 : Math.atan2(Math.sin(head - v.prevHead), Math.cos(head - v.prevHead));
        v.prevHead = head;
        const yaw = dt > 0 ? dh / dt : 0;
        v.yawS = (v.yawS || 0) + (yaw - (v.yawS || 0)) * Math.min(1, dt * 6);
        const sp = v.free ? 0 : v.speed;
        const latAcc = sp * v.yawS;
        const two = v.kind === "bici" || v.kind === "fattorino" || v.kind === "scooter";
        // lontano: l'animazione (ruote, luci) si aggiorna meno spesso
        const farV = Math.abs(v.x - pose.x) > 150 || Math.abs(v.y - pose.y) > 150;
        v.animDt = (v.animDt || 0) + dt;
        const animNow = !farV || v.animDt >= 0.12;
        const adt = v.animDt;
        if (animNow) v.animDt = 0;
        if (v.mesh.anim && animNow) v.mesh.anim(adt, sp, {
          // 0.8.0: lampeggianti accesi anche a sirena spenta (soccorso, posto di blocco che si smonta)
          night, braking: (v.braking || v.speed < 2) && !v.crashed && v.parkState !== "stay", hazard: v.hazard, siren: v.siren || !!v.lightsOnly, crashed: v.crashed,
          indicator: v.indicator || 0,
          steer: Math.max(-0.5, Math.min(0.5, sp > 0.5 ? (v.yawS * 2.6) / sp : 0)),
          pitch: Math.max(-0.04, Math.min(0.04, -(v.acc || 0) * 0.006)),
          roll: Math.max(-0.05, Math.min(0.05, -latAcc * 0.008)),
          lean: two ? Math.max(-0.6, Math.min(0.6, Math.atan2(latAcc, 9.81))) : 0,
          accel: (v.acc || 0) > 0.8,
          fallen: two && v.crashed,
          look: 0,
        });
        // campanello delle bici vicino ai pedoni
        if (v.kind === "bici" && sp > 2 && (!v.bellT || clock - v.bellT > 8)) {
          const ahead = peds.find((p2) => {
            const ddx = p2.x - v.x;
            const ddy = p2.y - v.y;
            const al = ddx * v.hx + ddy * v.hy;
            return al > 0 && al < 7 && Math.abs(ddx * v.hy - ddy * v.hx) < 1.2;
          });
          if (ahead && Math.hypot(v.x - car.x, v.y - car.y) < 40) {
            v.bellT = clock;
            if (audio.playBell) audio.playBell(Math.hypot(v.x - car.x, v.y - car.y));
          }
          // 1.0.0: chi sente il campanello si scosta di lato (una volta)
          if (ahead && !ahead.follow && ahead.bellAt !== v.id) {
            ahead.bellAt = v.id;
            const side = (ahead.x - v.x) * v.hy - (ahead.y - v.y) * v.hx >= 0 ? 1 : -1;
            ahead.dodgeX += v.hy * side * 0.7;
            ahead.dodgeY += -v.hx * side * 0.7;
            ahead.dodge = 0.4;
          }
        }
      }
      for (const p of peds) {
        p.mesh.root.position.set(p.x - pose.x, 0, p.y - pose.y);
        p.mesh.root.rotation.y = Math.atan2(p.hx, p.hy);
        const moving = p.follow ? p.fmv || 0 : p.calling || p.chat || p.sitT > 0 || p.pause > 0 || p.cheer > 0 || p.gawk > 0 || (p.cross && (p.cross.wait || p.cross.delay > 0)) ? 0 : p.flee > 0 || p.run > 0 ? 4.5 : p.board ? 1.6 : p.speed;
        if (p.flee > 0) p.st.run = true;
        // lontano: l'animazione dei passi si aggiorna meno spesso
        const farP = Math.abs(p.x - pose.x) > 90 || Math.abs(p.y - pose.y) > 90;
        p.animDt = (p.animDt || 0) + dt;
        if (!farP || p.animDt >= 0.12) {
          p.mesh.anim(p.animDt, moving, p.st);
          p.animDt = 0;
        }
      }
      for (const b of birds) {
        b.mesh.root.position.set(b.x - pose.x, b.h, b.y - pose.y);
        b.mesh.root.rotation.y = b.heading;
        b.mesh.anim(dt, b.flying);
      }
      if (vigile) {
        vigile.mesh.root.position.set(vigile.x - pose.x, 0, vigile.y - pose.y);
        // gesti che cambiano: avanti / stop col palmo / girarsi
        const t = clock * 2;
        // 0.8.0: i gesti seguono il semaforo dell'incrocio: fa passare chi ha
        // il verde (girato di fianco al suo flusso), alza il braccio col giallo
        const vc = vigile.cluster;
        let phaseV = Math.floor(clock / 4) % 3;
        let faceV = phaseV === 2 ? Math.PI / 2 : 0;
        if (vc) {
          const lt = (clock + vc.offset) % LIGHT_CYCLE;
          const axisA = lt < 20;
          const inPhase = axisA ? lt : lt - 20;
          phaseV = inPhase >= 17 ? 1 : inPhase < 3 ? 0 : 2;
          faceV = phaseV === 1 ? (axisA ? vc.ref : vc.ref + Math.PI / 2) : axisA ? vc.ref + Math.PI / 2 : vc.ref;
        }
        const arms = vigile.mesh.arms;
        if (phaseV === 0) {
          arms[0].rotation.set(0, 0, -1.2 - 0.3 * Math.sin(t));
          arms[1].rotation.set(-1.4 + 0.4 * Math.sin(t * 1.3), 0, 0);
        } else if (phaseV === 1) {
          arms[0].rotation.set(-1.6, 0, 0); // braccio teso: alt
          arms[1].rotation.set(0, 0, 0.2);
          vigile.mesh.elbows[0].rotation.x = 0;
        } else {
          arms[0].rotation.set(0, 0, -0.2);
          arms[1].rotation.set(0, 0, 1.5 + 0.4 * Math.sin(t * 2)); // fa cenno di passare
        }
        vigile.mesh.root.rotation.y = faceV;
      }
      if (event) for (const m of event.meshes) {
        m.root.position.set(m.root.userData.x - pose.x, 0, m.root.userData.y - pose.y);
        m.root.rotation.y = m.root.userData.heading;
      }
      if (roadblock) for (const m of roadblock.meshes) {
        m.root.position.set(m.root.userData.x - pose.x, 0, m.root.userData.y - pose.y);
        m.root.rotation.y = m.root.userData.heading;
      }
      // 1.1.0: strisce chiodate e macchie d'olio, piatte a terra
      const spm = roadblock && roadblock.spikes && roadblock.spikes.mesh;
      if (spm) {
        spm.position.set(spm.userData.x - pose.x, 0, spm.userData.y - pose.y);
        spm.rotation.y = spm.userData.heading;
      }
      for (const o of oils) if (o.mesh) o.mesh.position.set(o.x - pose.x, 0.02, o.y - pose.y);
      // semafori vicini (0.9.0: compaiono entro 160 m e restano fino a 185 m,
      // niente lampeggi al confine; un palo che non serve più se ne va solo
      // fuori vista)
      const seen = new Set();
      for (const c of clusters) {
        const d = Math.hypot(c.x - car.x, c.y - car.y);
        settle(c);
        if (d > 185 || (d > 160 && !c.drawn)) {
          c.drawn = false;
          continue;
        }
        c.drawn = true;
        // un semaforo per braccio, all'angolo: mostra il colore per chi arriva da lì
        for (const p of c.poles) drawLight(c, p, "auto", seen, pose, night);
        if (walkModel() !== "none") for (const p of c.walk) drawLight(c, p, "pedoni", seen, pose, night);
      }
      for (const [k, L] of lightMeshes) {
        if (seen.has(k)) continue;
        if (Math.hypot(L.p.x - car.x, L.p.y - car.y) > 185 || outOfSight(L.p.x, L.p.y)) {
          scene.remove(L.mesh.root);
          if (L.pool) scene.remove(L.pool.root);
          lightMeshes.delete(k);
        } else paintLight(L, pose, night);
      }
    }

    // Modello del semaforo pedonale: "ped" (Meshes.pedestrianLight), "tl"
    // (Meshes.trafficLight({ pedestrian: true }) che lo sa fare) o "none"
    // (nessun modello adatto: i semafori pedonali non si disegnano).
    let walkKind = null;
    let walkSpare = null;
    function walkModel() {
      if (walkKind) return walkKind;
      const M = window.Meshes;
      if (typeof M.pedestrianLight === "function") walkKind = "ped";
      else if (typeof M.trafficLight === "function") {
        const m = M.trafficLight({ single: true, pedestrian: true });
        if (m && m.root && m.pedestrian) {
          walkKind = "tl";
          walkSpare = m;
        } else walkKind = "none";
      } else walkKind = "none";
      return walkKind;
    }
    function makeWalkLight() {
      if (walkSpare) {
        const m = walkSpare;
        walkSpare = null;
        return m;
      }
      const M = window.Meshes;
      return walkKind === "ped" ? M.pedestrianLight() : M.trafficLight({ single: true, pedestrian: true });
    }

    function drawLight(c, p, kind, seen, pose, night) {
      const k = `${c.id}|${kind}|${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      seen.add(k);
      let L = lightMeshes.get(k);
      if (!L) {
        const mesh = kind === "pedoni" ? makeWalkLight() : window.Meshes.trafficLight({ single: true });
        if (!mesh || !mesh.root) return;
        L = { mesh, c, p, kind, pool: null, poolHex: -1 };
        lightMeshes.set(k, L);
        scene.add(mesh.root);
      }
      L.c = c;
      L.p = p;
      paintLight(L, pose, night);
    }

    const LAMP_HEX = { rosso: 0xff2a1a, giallo: 0xffb000, verde: 0x22dd55 };
    function paintLight(L, pose, night) {
      const { c, p, mesh } = L;
      mesh.root.position.set(p.x - pose.x, 0, p.y - pose.y);
      // le lampade (lato +z del modello) guardano chi arriva
      mesh.root.rotation.y = p.face;
      const flash = isFlashing(c);
      let st;
      if (L.kind === "pedoni") st = flash ? "spento" : lightFor(c, p.roadHeading) === "rosso" ? "verde" : "rosso";
      // notte fonda agli incroci minori: giallo lampeggiante (1 s)
      else st = flash ? (clock % 1 < 0.55 ? "giallo" : "spento") : lightFor(c, p.heading);
      if (mesh.set) mesh.set(st, night);
      // di notte la luce accesa fa una pozza colorata sull'asfalto davanti al palo
      if (L.kind !== "auto" || typeof window.Meshes.wallGlow !== "function") return;
      const near = Math.abs(p.x - car.x) < 90 && Math.abs(p.y - car.y) < 90;
      const hex = LAMP_HEX[st];
      if (!night || !near || !hex) {
        if (L.pool) L.pool.root.visible = false;
        return;
      }
      if (!L.pool) {
        L.pool = window.Meshes.wallGlow(hex);
        L.poolHex = hex;
        scene.add(L.pool.root);
      }
      if (L.poolHex !== hex) {
        L.pool.mat.color.setHex(hex);
        L.poolHex = hex;
      }
      L.pool.mat.opacity = 0.22;
      L.pool.root.visible = true;
      L.pool.root.position.set(p.x + Math.sin(p.face) * 1.4 - pose.x, 0.04, p.y + Math.cos(p.face) * 1.4 - pose.y);
      L.pool.root.rotation.set(-Math.PI / 2, 0, 0);
      L.pool.root.scale.set(3.4, 3.4, 1);
    }

    // --- Aggiornamento ---
    function update(dt) {
      if (!ensureScene()) return;
      clock += dt;
      graphAge += dt;
      if (graphAge > 2 && world.data.roads.length) {
        graphAge = 0;
        rebuildGraphs();
      }
      if (!graph) return;
      {
        const h0 = world.hour();
        deepNightNow = h0 >= 1 && h0 < 5;
      }
      shapeNow = car.getShape();
      hornNow = !!(ctx.hornOn && ctx.hornOn());
      // velocità di chi scappa (media morbida; i salti di posizione non contano)
      const fo = focus();
      if (prevFo && dt > 0) {
        const vx = (fo.x - prevFo.x) / dt;
        const vy = (fo.y - prevFo.y) / dt;
        if (Number.isFinite(vx) && Number.isFinite(vy) && Math.hypot(vx, vy) < 90) {
          const k = Math.min(1, dt * 3);
          foVx += (vx - foVx) * k;
          foVy += (vy - foVy) * k;
        } else {
          foVx = 0;
          foVy = 0;
        }
      }
      prevFo = { x: fo.x, y: fo.y };
      const w = S.world;
      const k = densityFactor();
      // zona e meteo: con la pioggia meno pedoni, bici e motorini; di notte
      // poche bici e niente autobus nelle ore piccole
      const rain = world.weather === "pioggia";
      const snow = world.weather === "neve"; // 1.0.0: con la neve poche bici e motorini, meno gente a piedi
      const hour = world.hour();
      const deepNight = hour >= 1 && hour < 5;
      const wantCars = Math.round(16 * w.traffic * k);
      wxNow = weatherFactor();
      const counts = {};
      parkedCount = 0;
      for (const v of vehicles) {
        // le auto parcheggiate non contano tra quelle che girano
        if (v.parkState === "stay" || v.parkState === "in") {
          parkedCount++;
          continue;
        }
        counts[v.kind] = (counts[v.kind] || 0) + 1;
      }
      // 0.8.0: pedoni sulle strisce, per chi guida
      crossers.length = 0;
      for (const p of peds) if (p.cross && (p.crossing || p.lookWait)) crossers.push(p);
      // 1.0.0: griglie del giro, mezzi con la sirena vicini, quote di taxi e furgoni
      vGrid = buildGrid(vehicles);
      pGrid = buildGrid(peds);
      sirensNear.length = 0;
      sirenList.length = 0;
      for (const v of vehicles) {
        if (!v.siren) continue;
        sirenList.push(v);
        if (Math.abs(v.x - car.x) < 150 && Math.abs(v.y - car.y) < 150) sirensNear.push(v);
      }
      const evening = hour >= 20 || hour < 3;
      taxiShare = evening ? 0.12 : 0.07;
      vanShare = hour >= 20 || hour < 6 ? 0.025 : weekendNow() ? 0.035 : 0.06;
      updatePlayerState(dt);
      const carW = (e) => (CAR_W[e.cls] !== undefined ? CAR_W[e.cls] : 0.5);
      // comparse (una per giro, per non bloccare il disegno)
      if ((counts.auto || 0) < wantCars) {
        const at = spawnPointOn(graph, null, carW);
        if (at) addVehicle("auto", at);
      } else if ((counts.bus || 0) < Math.round(2 * w.traffic * k * (deepNight ? 0 : 1))) {
        const at = spawnPointOn(graph, (e) => ["tertiary", "secondary", "primary", "street"].includes(e.cls));
        if (at) addVehicle("bus", at);
      } else if ((counts.fattorino || 0) < Math.round(3 * w.traffic * k)) {
        const at = spawnPointOn(graph, null, carW);
        if (at) addVehicle("fattorino", at);
      } else if ((counts.tram || 0) < 2 && tramGraph && tramGraph.edges.length) {
        const at = spawnPointOn(tramGraph);
        if (at) addVehicle("tram", at);
      } else if ((counts.scooter || 0) < Math.round(2 * w.traffic * k * (rain ? 0.4 : snow ? 0.3 : 1))) {
        const at = spawnPointOn(graph, (e) => e.cls !== "motorway");
        if (at) addVehicle("scooter", at);
      } else if ((counts.bici || 0) < Math.round(4 * w.pedestrians * k * (rain ? 0.25 : snow ? 0.1 : 1) * (world.night ? 0.5 : 1) * (weekendNow() && !world.night ? 1.3 : 1)) && bikeGraph && bikeGraph.edges.length) {
        const at = spawnPointOn(bikeGraph);
        if (at) {
          const lead = addVehicle("bici", at);
          // a volte i ciclisti vanno in gruppo, in fila uno dietro l'altro
          if (Math.random() < 0.35) {
            const n = Math.random() < 0.5 ? 1 : 2;
            for (let i = 1; i <= n; i++) {
              const s2 = at.s - 3.2 * i;
              if (s2 < 0) break;
              addVehicle("bici", { e: at.e, s: s2, dir: at.dir }, { driver: lead.driver * 1.03 });
            }
          }
        }
      }
      // ogni tanto un'auto in doppia fila con le quattro frecce
      if (!vehicles.some((v) => v.doubleParked) && Math.random() < dt * 0.02) {
        const at = spawnPointOn(graph, (e) => e.cls === "street" && e.len > 30 && !e.oneway);
        if (at && parkSpotOk(at.e, at.s, at.dir, 3.0, 4.6, 2.0)) {
          const v2 = addVehicle("auto", at, { update: () => {}, hazard: true, doubleParked: true });
          v2.lane = 3.0;
          v2.speed = 0;
          placeOnEdge(v2);
        }
      }
      // 0.8.0: auto parcheggiate lungo il marciapiede (compaiono solo fuori vista)
      if (parkedCount < Math.min(MAX_PARKED, Math.round(7 * w.traffic)) && Math.random() < dt * 0.6) {
        const at = spawnPointOn(graph, (e) => PARK_CLS.has(e.cls) && e.len > 30 && !(e.oneway && MULTI.has(e.cls)));
        if (at && at.s > 8 && at.s < at.e.len - 15 && parkSpotOk(at.e, at.s, at.dir, at.e.oneway ? 2.4 : 3.5, 4.6, 2.0)) {
          const p = RG().pointAt(at.e, at.s, at.dir);
          const pl = at.e.oneway ? 2.4 : 3.5;
          const px = p.x + p.hy * pl;
          const py = p.y - p.hx * pl;
          if (!vehicles.some((o) => Math.abs(o.x - px) < 7 && Math.abs(o.y - py) < 7)) {
            const pv = addVehicle("auto", at, { parkState: "stay", parkT: rnd(30, 200), speed: 0 });
            pv.lane = parkLane(pv);
            pv.laneCtl = true;
            placeOnEdge(pv);
          }
        }
      }
      updateRescue(dt);
      ambulanceTimer -= dt;
      if (ambulanceTimer <= 0) {
        ambulanceTimer = rnd(120, 240);
        const at = spawnPointOn(graph, (e) => e.len > 20);
        if (at) addVehicle("ambulanza", at);
      }
      // pedoni: più nelle zone pedonali che sui vialetti
      const wantPeds = Math.round(22 * w.pedestrians * k * pedFactor() * (rain ? 0.6 : snow ? 0.5 : 1));
      if (peds.length < wantPeds && footGraph && footGraph.edges.length) {
        const at = spawnPointOn(footGraph, null, (e) => (e.cls === "pedestrian" ? 1 : 0.55));
        if (at) addPed(at);
      }
      for (const v of vehicles.slice()) {
        if (v.dead) continue; // 1.0.0: tolto nel giro (niente ricerca nella lista)
        const dF = Math.hypot(v.x - fo.x, v.y - fo.y);
        const dC = Math.hypot(v.x - car.x, v.y - car.y);
        const seen = inView(v.x, v.y);
        // si toglie solo quando è lontano e non si vede (o molto lontano)
        if (dF > DESPAWN && dC > DESPAWN && (!seen || dC > DESPAWN + 80) && !(v.kind === "polizia" && wanted > 0) && !v.keep) {
          removeVehicle(v);
          continue;
        }
        // lontano o fuori vista: si aggiorna meno spesso (meno lavoro)
        let step = dt;
        if (!v.keep && !v.update && v.kind !== "polizia" && !v.free && !v.crashed && !v.passing && (dC > 150 || (dC > 70 && !seen))) {
          v.lodDt = (v.lodDt || 0) + dt;
          if (v.lodDt < 0.1) continue;
          step = Math.min(0.25, v.lodDt);
          v.lodDt = 0;
        } else v.lodDt = 0;
        if (v.update && !v.free) v.update(v, step);
        else if (v.kind === "polizia") updatePolice(v, step);
        else updateVehicle(v, step);
      }
      // incidenti da guardare (auto incidentate e botte forti del giocatore)
      crashSites.length = 0;
      for (const v of vehicles) if (v.crashed && Math.abs(v.x - car.x) < 150 && Math.abs(v.y - car.y) < 150) crashSites.push(v);
      if (playerCrash && clock < playerCrash.until) crashSites.push(playerCrash);
      for (const p of peds.slice()) {
        if (p.dead) continue;
        const dP = Math.hypot(p.x - car.x, p.y - car.y);
        if (dP > DESPAWN && (!inView(p.x, p.y) || dP > DESPAWN + 60)) {
          if (p.bench) p.bench.taken = false;
          removePed(p);
          continue;
        }
        // lontano o fuori vista: passi aggiornati meno spesso
        if (!p.board && !p.calling && (dP > 120 || (dP > 60 && !inView(p.x, p.y)))) {
          p.lodDt = (p.lodDt || 0) + dt;
          if (p.lodDt < 0.15) continue;
          const step = Math.min(0.3, p.lodDt);
          p.lodDt = 0;
          updatePed(p, step);
        } else {
          p.lodDt = 0;
          updatePed(p, dt);
        }
      }
      updateBirds(dt);
      updateVigile();
      updateEvent(dt);
      checkTrafficCrashes();
      checkHits();
      checkRedLight();
      // 1.1.0
      checkRoadRules(dt);
      checkCutOffs(dt);
      checkSpikes();
      updateOils();
      updateWanted(dt);
      updateHappening(dt);
      updateVoices(dt);
    }

    // Luce dei lampeggianti sui palazzi vicini (blu e rossa, alternate).
    function updateGlows(dt, pose) {
      glowAge += dt;
      const flashers = vehicles.filter((v) => v.siren && Math.hypot(v.x - pose.x, v.y - pose.y) < 90).slice(0, 4);
      if (glowAge > 0.1) {
        glowAge = 0;
        let n = 0;
        for (const v of flashers) {
          const rx = v.hy;
          const ry = -v.hx;
          for (const [dx, dy] of [[rx, ry], [-rx, -ry], [v.hx * 0.6 + rx * 0.8, v.hy * 0.6 + ry * 0.8], [v.hx * 0.6 - rx * 0.8, v.hy * 0.6 - ry * 0.8]]) {
            const l = Math.hypot(dx, dy);
            const ux = dx / l;
            const uy = dy / l;
            const d = rayToBuilding(v.x, v.y, ux, uy, 16);
            if (d >= 16) continue;
            let g = glows[n];
            if (!g) {
              g = window.Meshes.wallGlow(0x2050ff);
              glows.push(g);
              scene.add(g.root);
            }
            g.wx = v.x + ux * (d - 0.15);
            g.wy = v.y + uy * (d - 0.15);
            g.facing = Math.atan2(-ux, -uy);
            g.strength = 1 - d / 16;
            g.phaseOf = v.id;
            g.blue = n % 2 === 0;
            n++;
            if (n >= 12) break;
          }
          if (n >= 12) break;
        }
        for (let i = n; i < glows.length; i++) glows[i].strength = 0;
      }
      const t = clock * 6;
      for (const g of glows) {
        const on = Math.floor(t + (g.phaseOf || 0)) % 2 === (g.blue ? 0 : 1);
        g.mat.color.setHex(g.blue ? 0x2a5cff : 0xff2a2a);
        g.mat.opacity = g.strength > 0 && on ? 0.55 * g.strength : 0;
        g.root.visible = g.mat.opacity > 0;
        if (!g.root.visible) continue;
        g.root.position.set(g.wx - pose.x, 2.4, g.wy - pose.y);
        g.root.rotation.set(0, g.facing, 0);
        g.root.scale.set(7, 5, 1);
      }
      // elicottero
      if (heli) {
        heli.mesh.root.position.set(heli.x - pose.x, heli.h, heli.y - pose.y);
        heli.mesh.root.rotation.y = heli.heading;
        heli.mesh.anim(dt, world.night);
        const fo = heli.aim || focus(); // il faro cerca dove pensa che tu sia
        const beam = heli.mesh.beam;
        // il faro punta dall'elicottero a terra, su chi scappa
        const from = new THREE.Vector3(heli.x - pose.x, heli.h, heli.y - pose.y);
        const to = new THREE.Vector3(fo.x - pose.x, 0, fo.y - pose.y);
        const dir = from.clone().sub(to);
        const len = dir.length();
        heli.mesh.root.remove(beam);
        if (beam.parent !== scene) scene.add(beam);
        beam.position.copy(to.clone().add(from).multiplyScalar(0.5));
        beam.scale.set(1, len, 1);
        beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        beam.visible = world.night;
        heli.spot.root.position.set(fo.x - pose.x, 0.05, fo.y - pose.y);
        heli.spot.mat.opacity = world.night ? 0.55 : 0;
        heli.spot.root.visible = world.night;
      }
    }

    function rayToBuilding(x0, y0, dx, dy, maxD) {
      if (!ctx.buildingsNear) return maxD;
      let best = maxD;
      const bb = { minX: Math.min(x0, x0 + dx * maxD), minY: Math.min(y0, y0 + dy * maxD), maxX: Math.max(x0, x0 + dx * maxD), maxY: Math.max(y0, y0 + dy * maxD) };
      for (const b of ctx.buildingsNear(bb)) {
        const r = b.ring;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const ex = r[i][0] - r[j][0];
          const ey = r[i][1] - r[j][1];
          const den = dx * ey - dy * ex;
          if (Math.abs(den) < 1e-9) continue;
          const tt = ((r[j][0] - x0) * ey - (r[j][1] - y0) * ex) / den;
          const u = ((r[j][0] - x0) * dy - (r[j][1] - y0) * dx) / den;
          if (tt > 0 && tt < best && u >= 0 && u <= 1) best = tt;
        }
      }
      return best;
    }

    // Urto del giocatore con un veicolo (masse vere): lo spinge e lo fa girare.
    function hitVehicle(v, res, mtv, point) {
      if (v.kind === "tram") return;
      if ((v.kind === "bici" || v.kind === "fattorino" || v.kind === "scooter") && Math.hypot(res.dv[0], res.dv[1]) > 1) {
        v.crashed = true;
        v.crashTimer = 20;
      }
      if (point && v.mesh.dent && Math.hypot(res.dv[0], res.dv[1]) > 2) {
        const ox = point[0] - v.x;
        const oy = point[1] - v.y;
        v.mesh.dent(ox * v.hy - oy * v.hx, ox * v.hx + oy * v.hy, Math.min(3, Math.hypot(res.dv[0], res.dv[1]) / 2));
      }
      const share = res.share;
      v.x -= mtv[0] * (1 - share);
      v.y -= mtv[1] * (1 - share);
      const dvl = Math.hypot(res.dv[0], res.dv[1]);
      if (dvl < 0.4 && !v.free) return;
      const base = v.free ? [v.free.vx, v.free.vy] : [v.hx * v.speed, v.hy * v.speed];
      // rotazione: urto lontano dal centro = gira di più
      let r = 0;
      if (point) {
        const ox = point[0] - v.x;
        const oy = point[1] - v.y;
        r = -(ox * res.dv[1] - oy * res.dv[0]) / (v.len * v.len * 0.12 + 0.5);
      }
      v.free = { vx: base[0] + res.dv[0], vy: base[1] + res.dv[1], r: (v.free ? v.free.r : 0) + Math.max(-4, Math.min(4, r)), hard: v.free && v.free.hard };
      v.speed = 0;
    }

    return {
      update,
      // Ostacoli per la fisica: veicoli vicini e transenne.
      solids() {
        const out = [];
        for (const v of vehicles) {
          if (v.ghost) continue;
          if (Math.abs(v.x - car.x) > 30 || Math.abs(v.y - car.y) > 30) continue;
          const ring = obb(v.x, v.y, v.hx, v.hy, v.len / 2, v.width / 2);
          out.push({ ring, bbox: CU.bboxOf(ring), vehicle: v });
        }
        if (event) out.push(...event.solids);
        if (roadblock) out.push(...roadblock.solids);
        return out;
      },
      minimapDots() {
        const out = [];
        for (const v of vehicles) {
          if (v.ghost) continue;
          const color = v.kind === "polizia" ? (Math.floor(clock * 4) % 2 ? "#1f4fbf" : "#d0021b") : v.kind === "ambulanza" ? "#ffffff" : v.target ? "#f06a14" : "#8a929c";
          out.push({ x: v.x, y: v.y, color, r: v.kind === "polizia" || v.target ? 4.5 : 3 });
        }
        return out;
      },
      get wanted() {
        return wanted;
      },
      // 1.1.0: livello della polizia in uso ("facile", "normale", "difficile")
      // letto da GameSettings.settings.world.policeLevel (predefinito "normale")
      policeLevels: ["facile", "normale", "difficile"],
      get policeLevel() {
        return policeLevelName();
      },
      // 1.1.0: macchie d'olio ({x, y, r}) e strisce chiodate del posto di blocco
      oilSpots: () => oils.map((o) => ({ x: o.x, y: o.y, r: o.r })),
      spikeStrip: () => (roadblock && roadblock.spikes ? { x: roadblock.spikes.x, y: roadblock.spikes.y, hx: roadblock.spikes.hx, hy: roadblock.spikes.hy, half: roadblock.spikes.half, hit: roadblock.spikes.hit } : null),
      // 0..1: quanto manca all'arresto (pattuglia accanto e auto ferma)
      get bustProgress() {
        return Math.min(1, bustTimer / PL().bust);
      },
      setWanted,
      hitVehicle,
      infraction,
      advanceToward,
      get helicopter() {
        return heli;
      },
      // Veicolo fermo abbastanza vicino da salirci (prendere un'altra auto).
      vehicleToTake(x, y) {
        let best = null;
        let bestD = 3.6;
        for (const v of vehicles) {
          if (!v.look || v.free || v.block) continue;
          if (v.speed > 1.5) continue;
          const d = Math.hypot(v.x - x, v.y - y) - v.width / 2;
          if (d < bestD) {
            bestD = d;
            best = v;
          }
        }
        return best;
      },
      // Si sale su un veicolo: sparisce dal traffico, chi guidava scappa.
      takeVehicle(v) {
        removeVehicle(v);
        // 0.8.0: un'auto parcheggiata è vuota: nessun autista che scappa
        if (v.parkedPlayer || v.parkState === "stay") return;
        if (scene) {
          const mesh = window.Meshes.person();
          const away = Math.atan2(v.x - car.x, v.y - car.y) + rnd(-0.5, 0.5);
          const p = { mesh, edge: v.edge, dir: 1, s: 0, speed: 1.3, side: 0, x: v.x + v.hy * 1.5, y: v.y - v.hx * 1.5, hx: 0, hy: 1, dodge: 0, dodgeX: 0, dodgeY: 0, fallen: 0, flee: 6, fx: Math.sin(away), fy: Math.cos(away), st: {}, pause: 0, nextPause: 99, cheer: 0, run: 0, crossCool: 99 };
          scene.add(mesh.root);
          peds.push(p);
        }
      },
      // Auto lasciata parcheggiata dal giocatore (resta lì, si può riprendere).
      parkPlayerCar(look, x, y, headingRad) {
        if (!ensureScene() || !graph || !graph.edges.length) return null;
        const at = { e: graph.edges[0], s: 0, dir: 1 };
        const v = addVehicle("auto", at, { model: look.modelId, color: look.color, plate: look.plate, keep: true, update: () => {}, speed: 0, parkedPlayer: true });
        v.x = x;
        v.y = y;
        v.hx = Math.sin(headingRad);
        v.hy = Math.cos(headingRad);
        v.look = Object.assign({}, look);
        return v;
      },
      peds,
      graph: () => graph,
      footGraph: () => footGraph,
      addVehicle: (kind, at, extra) => (ensureScene() ? addVehicle(kind, at, extra) : null),
      removeVehicle,
      spawnPointOn,
      scene: () => scene,
      vehicles,
      lightFor,
      clusters: () => clusters,
      // 0.9.0: arredo fisso gestito dal traffico (semafori, semafori pedonali,
      // vigile, transenne, auto parcheggiate), per i controlli. `road` è il
      // punto della strada su cui l'oggetto sta apposta (transenne, auto).
      furniture() {
        const out = [];
        for (const c of clusters) {
          for (const p of c.poles) out.push({ kind: "semaforo", x: p.x, y: p.y });
          for (const p of c.walk) out.push({ kind: "pedonale", x: p.x, y: p.y });
        }
        if (vigile) out.push({ kind: "vigile", x: vigile.x, y: vigile.y });
        for (const list of [event && event.meshes, roadblock && roadblock.meshes]) {
          for (const m of list || []) {
            const u = m.root.userData;
            out.push({ kind: "transenna", x: u.x, y: u.y, road: [u.roadX, u.roadY], ring: obb(u.x, u.y, Math.sin(u.heading), Math.cos(u.heading), 0.25, 0.9) });
          }
        }
        for (const v of vehicles) {
          if (v.parkState !== "stay" && !v.doubleParked) continue;
          const lane = v.lane || 0;
          out.push({ kind: v.doubleParked ? "doppia fila" : "parcheggiata", x: v.x, y: v.y, road: [v.x - v.hy * lane, v.y + v.hx * lane], ring: obb(v.x, v.y, v.hx, v.hy, v.len / 2, v.width / 2) });
        }
        return out;
      },
      reset() {
        for (const v of vehicles.slice()) removeVehicle(v);
        for (const p of peds.slice()) removePed(p);
        if (roadblock) {
          for (const m of roadblock.meshes) scene.remove(m.root);
          if (roadblock.spikes && roadblock.spikes.mesh) scene.remove(roadblock.spikes.mesh);
          roadblock = null;
        }
        setWanted(0);
      },
    };
  }

  window.Traffic = { create, obb };
})();
