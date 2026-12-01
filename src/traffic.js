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
    const focus = () => (ctx.focus ? ctx.focus() : { x: car.x, y: car.y, speedKmh: car.speedKmh });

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

    function buildClusters(signals) {
      const out = [];
      for (const p of signals) {
        let c = out.find((k) => Math.hypot(k.x - p[0], k.y - p[1]) < 30);
        if (!c) {
          const seed = Math.abs(Math.sin(p[0] * 12.9898 + p[1] * 78.233)) * 43758.5453;
          c = { x: p[0], y: p[1], pts: [], offset: (seed % 1) * LIGHT_CYCLE, ref: 0 };
          out.push(c);
        }
        c.pts.push(p);
        c.x = c.pts.reduce((s, q) => s + q[0], 0) / c.pts.length;
        c.y = c.pts.reduce((s, q) => s + q[1], 0) / c.pts.length;
      }
      // asse principale: direzione della strada più vicina al centro dell'incrocio
      for (const c of out) {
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
        }
      }
      return out;
    }

    // Colore del semaforo per chi arriva con direzione `heading` (rad).
    function lightFor(c, heading) {
      const t = (clock + c.offset) % LIGHT_CYCLE;
      const axisA = Math.abs(Math.cos(heading - c.ref)) > 0.7071;
      if (axisA) return t < 17 ? "verde" : t < 20 ? "giallo" : "rosso";
      return t < 20 ? "rosso" : t < 37 ? "verde" : "giallo";
    }

    // --- Ora di punta ---
    function densityFactor() {
      const h = world.hour();
      if ((h >= 7.5 && h < 9.5) || (h >= 17 && h < 19.5)) return 1.6;
      if (h < 5.5) return 0.35;
      if (h >= 22) return 0.6;
      return 1;
    }

    // --- Comparsa e scomparsa ---
    function spawnPointOn(g, filter) {
      if (!g || !g.edges.length) return null;
      for (let tries = 0; tries < 12; tries++) {
        const e = pick(g.edges);
        if (filter && !filter(e)) continue;
        if (closed.has(ekey(e))) continue;
        const s = Math.random() * e.len;
        const dir = e.oneway ? 1 : Math.random() < 0.5 ? 1 : -1;
        const p = RG().pointAt(e, s, dir);
        const d = Math.hypot(p.x - car.x, p.y - car.y);
        if (d > SPAWN_MIN && d < SPAWN_MAX) return { e, s, dir };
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
      if (kind === "auto") {
        const model = (extra && extra.model) || (Math.random() < 0.15 ? "furgone" : Math.random() < 0.12 ? "sportiva" : "utilitaria");
        // colori come nelle strade vere: tanti grigi, bianchi e neri
        const REAL = ["#b9bdc2", "#b9bdc2", "#8a8f96", "#f4f4f2", "#f4f4f2", "#1b1b1d", "#1b1b1d", "#5a5f66"];
        const color = (extra && extra.color) || (Math.random() < 0.7 ? pick(REAL) : pick(window.CarModels.CAR_COLORS).hex);
        const plate = (extra && extra.plate) || `${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${String.fromCharCode(65 + Math.floor(Math.random() * 26))} ${100 + Math.floor(Math.random() * 900)}`;
        const variant = extra && extra.model ? null : Math.random();
        mesh = variant !== null && variant < 0.07 ? M.taxi() : variant !== null && variant < 0.13 ? M.deliveryVan() : M.car(model, color, plate);
        const realModel = variant !== null && variant < 0.07 ? "utilitaria" : variant !== null && variant < 0.13 ? "furgone" : model;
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
      const v = Object.assign(
        {
          id: nextId++, kind, mesh, len, width, vmax, mass, look, free: null,
          edge: at.e, dir: at.dir, s: at.s, speed: vmax * 0.6,
          driver: rnd(0.85, 1.12) * (world.night ? 1.08 : 1), distracted: Math.random() < (world.night ? 0.06 : 0.03),
          lane: kind === "tram" ? 0 : kind === "bici" || kind === "fattorino" ? 2.9 : at.e.oneway ? 0 : 1.75,
          x: 0, y: 0, hx: 0, hy: 1, stopTimer: 0, hazard: false, crashed: false, crashTimer: 0,
          blockedTimer: 0, honk: 0, siren: kind === "ambulanza", path: null, pathAge: 99, busStop: rnd(150, 400),
        },
        extra || {}
      );
      placeOnEdge(v);
      scene.add(mesh.root);
      vehicles.push(v);
      return v;
    }

    function removeVehicle(v) {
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
        v.s -= v.edge.len;
        v.edge = nx.e;
        v.dir = nx.dir;
        if (v.kind !== "tram" && v.kind !== "bici" && v.kind !== "fattorino") v.lane = v.edge.oneway ? 0 : 1.75;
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
        v.lane = v.edge.oneway ? 0 : 1.75;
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
      v.planned = { e: nx.e, dir: nx.dir, from: v.edge, turn };
    }

    // Distanza libera davanti (veicoli, auto del giocatore, pedoni sulla strada).
    function gapAhead(v) {
      let gap = Infinity;
      let isPlayer = false;
      let who = null;
      const rx = v.hy;
      const ry = -v.hx;
      const check = (x, y, len, player) => {
        const dx = x - v.x;
        const dy = y - v.y;
        const along = dx * v.hx + dy * v.hy;
        const lat = Math.abs(dx * rx + dy * ry);
        if (along > 0 && along < 35 && lat < 1.6) {
          const g = along - v.len / 2 - len / 2;
          if (g < gap) {
            gap = g;
            isPlayer = player;
            who = cur;
          }
        }
      };
      let cur = null;
      for (const o of vehicles) {
        if (o === v) continue;
        cur = o;
        check(o.x, o.y, o.len, false);
      }
      cur = null;
      check(car.x, car.y, car.halfLength * 2, true);
      for (const p of peds) {
        if (p.fallen) continue;
        cur = p;
        check(p.x, p.y, 0.5, false);
      }
      return { gap, isPlayer, who };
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
        if (v.crashTimer <= 0) removeVehicle(v);
        return;
      }
      let target = v.vmax * v.driver;
      if (v.kind !== "polizia" && v.kind !== "ambulanza" && v.kind !== "tram") {
        target = Math.min(target, (SPEED_BY_CLASS[v.edge.cls] || 9) * v.driver * (v.kind === "bici" ? 0.45 : v.kind === "fattorino" ? 1.05 : 1));
      }
      // semafori (non per chi ha la sirena, i tram e i distratti)
      if (!v.siren && v.kind !== "tram" && !v.distracted && v.kind !== "polizia") {
        for (const c of clusters) {
          const dx = c.x - v.x;
          const dy = c.y - v.y;
          const along = dx * v.hx + dy * v.hy;
          const lat = Math.abs(dx * v.hy - dy * v.hx);
          if (along > 2 && along < 40 && lat < 14) {
            const st = lightFor(c, Math.atan2(v.hx, v.hy));
            if (st === "rosso" || (st === "giallo" && along > 14)) target = Math.min(target, Math.max(0, (along - 10) * 0.7));
          }
        }
      }
      // fermata dell'autobus
      if (v.kind === "bus") {
        v.busStop -= v.speed * dt;
        if (v.busStop <= 0) {
          v.stopTimer = 7;
          v.busStop = rnd(250, 500);
        }
      }
      if (v.stopTimer > 0) {
        v.stopTimer -= dt;
        target = 0;
      }
      // ambulanza vicina con la sirena: ci si accosta
      if (!v.siren && v.kind !== "tram") {
        const amb = vehicles.find((o) => o.siren && o !== v && !o.block && Math.hypot(o.x - v.x, o.y - v.y) < 45 && (o.hx * (v.x - o.x) + o.hy * (v.y - o.y)) > 0) || (ctx.playerSiren && ctx.playerSiren() && Math.hypot(car.x - v.x, car.y - v.y) < 45 ? car : null);
        if (amb) {
          target = Math.min(target, 1);
          v.lane = Math.min((v.edge.oneway ? 0 : 1.75) + 1.6, v.lane + dt * 2);
        } else if (v.kind !== "bici" && v.kind !== "fattorino") {
          const base = v.edge.oneway ? 0 : 1.75;
          v.lane += (base - v.lane) * Math.min(1, dt);
        }
      }
      const ahead = gapAhead(v);
      // dietro una bici: si sorpassa larghi (verso il centro), non si resta incollati
      const behindBike = ahead.who && (ahead.who.kind === "bici") && ahead.gap < 14 && v.kind === "auto" && !v.edge.oneway;
      if (behindBike) v.lane += (0.3 - v.lane) * Math.min(1, dt * 1.5);
      // distanza di sicurezza che cresce con la velocità
      if (ahead.gap < Infinity && !(behindBike && v.lane < 0.8)) target = Math.min(target, Math.max(0, (ahead.gap - 2.5 - v.speed * 0.6) * 0.9));
      // curva o svolta più avanti: rallenta e mette la freccia
      planNext(v);
      v.indicator = 0;
      if (v.planned && v.kind !== "tram") {
        const left = v.edge.len - v.s;
        if (left < 30) {
          const turn = v.planned.turn;
          if (Math.abs(turn) > 0.5) {
            v.indicator = turn > 0 ? 1 : -1;
            target = Math.min(target, 4 + left * 0.35 + (1 - Math.min(1, Math.abs(turn) / 1.6)) * 6);
          }
        }
      }
      // bloccati dall'auto del giocatore: clacson
      if (ahead.isPlayer && ahead.gap < 8 && v.speed < 1 && car.speedKmh < 3 && v.kind !== "tram") {
        v.blockedTimer += dt;
        if (v.blockedTimer > 3 && v.honk <= 0) {
          v.honk = 0.5;
          v.blockedTimer = 1;
          audio.setVoice(`h${v.id}`, "clacson", true);
        }
      } else {
        v.blockedTimer = 0;
      }
      if (v.honk > 0) {
        v.honk -= dt;
        if (v.honk <= 0) audio.setVoice(`h${v.id}`, null, false);
      }
      // accelerazione dolce: si parte piano e si arriva piano (niente scatti)
      const wantAcc = Math.max(-6, Math.min(2.2, (target - v.speed) * 1.5));
      v.acc = (v.acc || 0) + Math.max(-12 * dt, Math.min(3 * dt, wantAcc - (v.acc || 0)));
      if (target < v.speed - 3) v.acc = Math.min(v.acc, wantAcc);
      const prev = v.speed;
      v.speed = Math.max(0, v.speed + v.acc * dt);
      v.braking = v.speed < prev - 0.01 * dt || v.speed < 0.5;
      if (!advance(v, v.speed * dt)) removeVehicle(v);
    }

    // --- Polizia ---
    function updatePolice(v, dt) {
      if (v.free) {
        updateFree(v, dt);
        if (!v.free) v.crashed = false;
        return;
      }
      v.pathAge += dt;
      // bersaglio: chi guida (o va a piedi) oppure l'auto in fuga di un imprevisto
      const chasing = v.chaseTarget && vehicles.includes(v.chaseTarget) ? v.chaseTarget : null;
      const fo = chasing ? { x: chasing.x, y: chasing.y, speedKmh: chasing.speed * 3.6 } : focus();
      const hunting = wanted > 0 || chasing;
      const dist = Math.hypot(fo.x - v.x, fo.y - v.y);
      if (hunting && dist > 25 && v.pathAge > 1) {
        v.pathAge = 0;
        const g = graph;
        const from = v.dir > 0 ? v.edge.b : v.edge.a;
        const goal = RG().nearestNode(g, fo.x, fo.y);
        v.path = RG().shortestPath(g, from, goal, (e) => !closed.has(ekey(e))) || null;
      }
      if (hunting && dist <= 25) {
        // vicino: si va dritti verso l'auto, per bloccarla
        const dx = fo.x - v.x;
        const dy = fo.y - v.y;
        const l = Math.hypot(dx, dy) || 1;
        const turn = Math.min(1, 3 * dt);
        v.hx += (dx / l - v.hx) * turn;
        v.hy += (dy / l - v.hy) * turn;
        const hl = Math.hypot(v.hx, v.hy) || 1;
        v.hx /= hl;
        v.hy /= hl;
        const target = Math.max(0, Math.min(v.vmax + wanted * 2, fo.speedKmh / 3.6 + 4, (dist - 5) * 1.5));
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
      if (v.offRoad) {
        // torna sul grafo dal nodo più vicino
        const n = RG().nearestNode(graph, v.x, v.y);
        if (!n || !n.edges.length) return;
        v.edge = n.edges[0];
        v.dir = v.edge.a === n ? 1 : -1;
        v.s = 0;
        v.offRoad = false;
      }
      v.siren = !!hunting;
      let target = hunting ? v.vmax + wanted * 2 : 11;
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
      const police = vehicles.some((v) => v.kind === "polizia" && Math.hypot(v.x - car.x, v.y - car.y) < range);
      const vig = vigile && Math.hypot(vigile.x - car.x, vigile.y - car.y) < 60;
      return police || vig;
    }

    function infraction(reason, stars, needsWitness) {
      if (!S.world.police) return;
      if (clock - lastInfraction < 3) return;
      if (needsWitness && !witnessed(150)) {
        lastInfraction = clock;
        // un passante che ha visto chiama la polizia (ci mette qualche secondo)
        const fo = focus();
        let best = null;
        let bestD = 40;
        for (const p of peds) {
          if (p.fallen > 0 || p.calling) continue;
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
      setWanted(wanted + stars, reason);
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
        const score = cos - Math.abs(d - 120) / 200;
        if (score > bestScore) {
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
      roadblock = { cars, x: p.x, y: p.y };
      message("Posto di blocco più avanti!");
    }

    function blockUpdate(v) {
      v.speed = 0;
      v.siren = true;
    }

    function updateRoadblock(dt) {
      roadblockTimer -= dt;
      const fo = focus();
      if (roadblock) {
        const far = Math.hypot(roadblock.x - fo.x, roadblock.y - fo.y) > 320;
        if (wanted < 2 || far) {
          for (const v of roadblock.cars) if (vehicles.includes(v)) removeVehicle(v);
          roadblock = null;
          roadblockTimer = 30;
        }
        return;
      }
      if (wanted >= 3 && roadblockTimer <= 0 && graph) {
        roadblockTimer = 35;
        tryRoadblock();
      }
    }

    // Elicottero: col massimo delle stelle segue dall'alto, di notte col faro.
    function updateHeli(dt) {
      const fo = focus();
      if (!heli && wanted >= 5 && scene) {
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
      if (wanted < 4) {
        heli.leaving = true;
      }
      const tx = heli.leaving ? heli.x + 40 : fo.x - Math.sin(car.theta) * 20;
      const ty = heli.leaving ? heli.y + 40 : fo.y - Math.cos(car.theta) * 20;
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

    // Imprevisti: un inseguimento che passa vicino, un'auto in panne.
    function updateHappening(dt) {
      if (happening) {
        happening.t += dt;
        const alive = happening.cars.filter((v) => vehicles.includes(v));
        const fo = focus();
        const far = alive.every((v) => Math.hypot(v.x - fo.x, v.y - fo.y) > 260);
        if (!alive.length || far || happening.t > 120) {
          for (const v of alive) removeVehicle(v);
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
      const policeNear =
        !hidden &&
        (vehicles.some((v) => v.kind === "polizia" && !v.chaseTarget && Math.hypot(v.x - fo0.x, v.y - fo0.y) < 140) || (heli && !heli.leaving && !(ctx.inTunnel && ctx.inTunnel())));
      if (wanted > 0) {
        calmTimer = policeNear ? 0 : calmTimer + dt;
        if (calmTimer > 20) {
          calmTimer = 0;
          setWanted(wanted - 1);
        }
        // arresto: auto ferma (o chi va a piedi) con una pattuglia accanto
        const close = vehicles.some((v) => v.kind === "polizia" && Math.hypot(v.x - fo0.x, v.y - fo0.y) < 8);
        bustTimer = close && fo0.speedKmh < 4 ? bustTimer + dt : 0;
        if (bustTimer > 3) {
          bustTimer = 0;
          everChased = false;
          setWanted(0);
          for (const v of vehicles.filter((x) => x.kind === "polizia")) v.path = null;
          if (ctx.onBusted) ctx.onBusted();
        }
      }
      // pattuglie: una in giro sempre, di più con le stelle
      const want = wanted > 0 ? Math.min(5, wanted + 1) : 1;
      const have = vehicles.filter((v) => v.kind === "polizia" && !v.block && !v.chaseTarget).length;
      if (have < want && graph && graph.edges.length) {
        const at = spawnPointOn(graph, (e) => !closed.has(ekey(e)));
        if (at) addVehicle("polizia", at);
      }
      // eccesso di velocità davanti a una pattuglia
      const limit = ctx.speedLimit() || 50;
      speedingTimer = car.speedKmh > limit + 30 ? speedingTimer + dt : 0;
      if (speedingTimer > 1.5 && witnessed(90)) {
        speedingTimer = 0;
        infraction("Eccesso di velocità", 1, false);
      }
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

    // --- Urti del giocatore contro i veicoli ---
    let lastImpactSeen = 0;
    function checkHits() {
      if (car.impactCount === lastImpactSeen) return;
      lastImpactSeen = car.impactCount;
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
            }
          }
          audio.setVoice(`h${v.id}`, "clacson", true);
          v.honk = 1.2;
        }
        if (ctx.onVehicleHit) ctx.onVehicleHit(v);
        return;
      }
    }

    // Incidenti tra veicoli del traffico (chi è distratto passa col rosso)
    function checkTrafficCrashes() {
      for (let i = 0; i < vehicles.length; i++) {
        const a = vehicles[i];
        if (a.crashed || a.kind === "tram") continue;
        for (let j = i + 1; j < vehicles.length; j++) {
          const b = vehicles[j];
          if (b.crashed || b.kind === "tram") continue;
          const d = Math.hypot(a.x - b.x, a.y - b.y);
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
          }
        }
      }
    }

    // --- Pedoni, ciclisti a piedi, vigile, piccioni ---
    function addPed(at, mate) {
      const mesh = window.Meshes.person();
      const p = {
        mesh, edge: at.e, dir: at.dir, s: at.s, speed: mate ? mate.speed : rnd(1.1, 1.6), side: mate ? mate.side + 0.7 : rnd(-1.2, 0.5),
        x: 0, y: 0, hx: 0, hy: 1, dodge: 0, dodgeX: 0, dodgeY: 0, fallen: 0, sorry: false,
        st: {}, pause: 0, nextPause: rnd(15, 60), cheer: 0, run: 0, crossCool: rnd(5, 20),
      };
      placePed(p);
      scene.add(mesh.root);
      peds.push(p);
      // a volte si cammina in due, affiancati
      if (!mate && Math.random() < 0.25) addPed(at, p);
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
      }
      if (p.fallen > 0) {
        p.fallen -= dt;
        return;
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
          if (!cl || lightFor(cl, c.roadHeading) === "rosso") c.wait = false;
          c.waited += dt;
          if (c.waited > 45) c.wait = false;
          return;
        }
        const tx = c.to[0] - p.x;
        const ty = c.to[1] - p.y;
        const l = Math.hypot(tx, ty);
        const sp = p.speed * (st.rain ? 1.3 : 1.15);
        if (l < 0.3) {
          p.cross = null;
          p.crossCool = rnd(20, 50);
          // si riprende a camminare dal marciapiede più vicino, senza salti
          const n2 = footGraph && RG().nearestNode(footGraph, p.x, p.y);
          if (n2 && n2.edges.length) {
            p.edge = n2.edges[Math.floor(Math.random() * n2.edges.length)];
            p.dir = p.edge.a === n2 ? 1 : -1;
            p.s = 0;
            p.side = 0;
            const q = RG().pointAt(p.edge, 0, p.dir);
            p.dodgeX = p.x - q.x;
            p.dodgeY = p.y - q.y;
          }
        } else {
          p.hx = tx / l;
          p.hy = ty / l;
          p.x += p.hx * sp * dt;
          p.y += p.hy * sp * dt;
          return;
        }
      }
      // pausa: al telefono o davanti a una vetrina
      p.nextPause -= dt;
      if (p.pause > 0) {
        p.pause -= dt;
        st.wait = true;
        return;
      }
      if (p.nextPause <= 0) {
        p.nextPause = rnd(30, 90);
        p.pause = rnd(3, 8);
      }
      if (p.calling) {
        p.hx = -dx / (d || 1);
        p.hy = -dy / (d || 1);
        return;
      }
      if (p.flee !== undefined && p.flee <= 0) {
        removePed(p);
        return;
      }
      if (p.flee > 0) {
        // autista a cui hanno preso l'auto: scappa
        p.flee -= dt;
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
          infraction("Pedone urtato", 1, false);
        car.u *= 0.85;
        return;
      }
      if (p.dodge > 0) {
        p.dodge -= dt;
        st.run = true; // salto di lato
      }
      p.dodgeX *= 1 - Math.min(1, dt * 0.3);
      p.dodgeY *= 1 - Math.min(1, dt * 0.3);
      // panchina libera vicino: ci si siede per un po'
      if (ctx.benches && Math.random() < dt * 0.05) {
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
          const n = [dir[1], -dir[0]];
          const sideNow = (p.x - cx) * n[0] + (p.y - cy) * n[1] > 0 ? 1 : -1;
          const half = 4.5;
          p.cross = { to: [cx - n[0] * sideNow * half, cy - n[1] * sideNow * half], roadHeading: Math.atan2(dir[0], dir[1]), wait: clusters.some((k) => Math.hypot(k.x - cx, k.y - cy) < 30), waited: 0 };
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
      p.s += p.speed * (world.weather === "pioggia" ? 1.25 : 1) * dt;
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
      const near = clusters.filter((c) => Math.hypot(c.x - car.x, c.y - car.y) < 180);
      if (vigile && Math.hypot(vigile.x - car.x, vigile.y - car.y) > DESPAWN) {
        scene.remove(vigile.mesh.root);
        vigile = null;
      }
      if (!vigile && near.length && Math.random() < 0.01) {
        const c = pick(near);
        const mesh = window.Meshes.person({ shirt: 0x1d2b52, pants: 0x1d2b52, helmet: true, gloves: true });
        vigile = { mesh, x: c.x + 2, y: c.y + 2 };
        scene.add(mesh.root);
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
        closed.add(ekey(e));
        const meshes = [];
        const solids = [];
        for (const end of [3, e.len - 3]) {
          const p = RG().pointAt(e, end, 1);
          for (const side of [-1.5, 1.5]) {
            const m = window.Meshes.barrier();
            m.root.userData.x = p.x + p.hy * side;
            m.root.userData.y = p.y - p.hx * side;
            m.root.userData.heading = Math.atan2(p.hy, -p.hx);
            scene.add(m.root);
            meshes.push(m);
            const ring = obb(m.root.userData.x, m.root.userData.y, -p.hy, p.hx, 0.25, 1.0);
            solids.push({ ring, bbox: CU.bboxOf(ring) });
          }
        }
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
        v.mesh.root.position.set(v.x - pose.x, 0, v.y - pose.y);
        const head = Math.atan2(v.hx, v.hy);
        v.mesh.root.rotation.set(0, head, 0);
        // velocità di rotazione: sterzo, rollio, piega delle bici
        const dh = v.prevHead === undefined ? 0 : Math.atan2(Math.sin(head - v.prevHead), Math.cos(head - v.prevHead));
        v.prevHead = head;
        const yaw = dt > 0 ? dh / dt : 0;
        v.yawS = (v.yawS || 0) + (yaw - (v.yawS || 0)) * Math.min(1, dt * 6);
        const sp = v.free ? 0 : v.speed;
        const latAcc = sp * v.yawS;
        const two = v.kind === "bici" || v.kind === "fattorino" || v.kind === "scooter";
        if (v.mesh.anim) v.mesh.anim(dt, sp, {
          night, braking: (v.braking || v.speed < 2) && !v.crashed, hazard: v.hazard, siren: v.siren, crashed: v.crashed,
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
        }
      }
      for (const p of peds) {
        p.mesh.root.position.set(p.x - pose.x, 0, p.y - pose.y);
        p.mesh.root.rotation.y = Math.atan2(p.hx, p.hy);
        const moving = p.calling || p.sitT > 0 || p.pause > 0 || p.cheer > 0 || (p.cross && p.cross.wait) ? 0 : p.flee > 0 || p.run > 0 ? 4.5 : p.speed;
        if (p.flee > 0) p.st.run = true;
        p.mesh.anim(dt, moving, p.st);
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
        const phaseV = Math.floor(clock / 4) % 3;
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
        vigile.mesh.root.rotation.y = phaseV === 2 ? Math.PI / 2 : 0;
      }
      if (event) for (const m of event.meshes) {
        m.root.position.set(m.root.userData.x - pose.x, 0, m.root.userData.y - pose.y);
        m.root.rotation.y = m.root.userData.heading;
      }
      // semafori vicini
      const seen = new Set();
      for (const c of clusters) {
        if (Math.hypot(c.x - car.x, c.y - car.y) > 160) continue;
        for (const p of c.pts) {
          const k = `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
          seen.add(k);
          let m = lightMeshes.get(k);
          if (!m) {
            m = window.Meshes.trafficLight();
            m.cluster = c;
            lightMeshes.set(k, m);
            scene.add(m.root);
          }
          m.root.position.set(p[0] - pose.x, 0, p[1] - pose.y);
          m.root.rotation.y = c.ref;
          m.set(lightFor(c, c.ref), night);
        }
      }
      for (const [k, m] of lightMeshes) {
        if (!seen.has(k)) {
          scene.remove(m.root);
          lightMeshes.delete(k);
        }
      }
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
      const w = S.world;
      const k = densityFactor();
      const wantCars = Math.round(16 * w.traffic * k);
      const counts = {};
      for (const v of vehicles) counts[v.kind] = (counts[v.kind] || 0) + 1;
      // comparse (una per giro, per non bloccare il disegno)
      if ((counts.auto || 0) < wantCars) {
        const at = spawnPointOn(graph);
        if (at) addVehicle("auto", at);
      } else if ((counts.bus || 0) < Math.round(2 * w.traffic * k)) {
        const at = spawnPointOn(graph, (e) => ["tertiary", "secondary", "primary", "street"].includes(e.cls));
        if (at) addVehicle("bus", at);
      } else if ((counts.fattorino || 0) < Math.round(3 * w.traffic * k)) {
        const at = spawnPointOn(graph);
        if (at) addVehicle("fattorino", at);
      } else if ((counts.tram || 0) < 2 && tramGraph && tramGraph.edges.length) {
        const at = spawnPointOn(tramGraph);
        if (at) addVehicle("tram", at);
      } else if ((counts.scooter || 0) < Math.round(2 * w.traffic * k)) {
        const at = spawnPointOn(graph, (e) => e.cls !== "motorway");
        if (at) addVehicle("scooter", at);
      } else if ((counts.bici || 0) < Math.round(4 * w.pedestrians * k) && bikeGraph && bikeGraph.edges.length) {
        const at = spawnPointOn(bikeGraph);
        if (at) addVehicle("bici", at);
      }
      // ogni tanto un'auto in doppia fila con le quattro frecce
      if (!vehicles.some((v) => v.doubleParked) && Math.random() < dt * 0.02) {
        const at = spawnPointOn(graph, (e) => e.cls === "street" && e.len > 30 && !e.oneway);
        if (at) {
          const v2 = addVehicle("auto", at, { update: () => {}, hazard: true, doubleParked: true });
          v2.lane = 3.0;
          v2.speed = 0;
          placeOnEdge(v2);
        }
      }
      ambulanceTimer -= dt;
      if (ambulanceTimer <= 0) {
        ambulanceTimer = rnd(120, 240);
        const at = spawnPointOn(graph, (e) => e.len > 20);
        if (at) addVehicle("ambulanza", at);
      }
      const wantPeds = Math.round(22 * w.pedestrians * k);
      if (peds.length < wantPeds && footGraph && footGraph.edges.length) {
        const at = spawnPointOn(footGraph);
        if (at) addPed(at);
      }
      for (const v of vehicles.slice()) {
        const fo = focus();
        if (Math.hypot(v.x - fo.x, v.y - fo.y) > DESPAWN && Math.hypot(v.x - car.x, v.y - car.y) > DESPAWN && !(v.kind === "polizia" && wanted > 0) && !v.keep) {
          removeVehicle(v);
          continue;
        }
        if (v.update && !v.free) v.update(v, dt);
        else if (v.kind === "polizia") updatePolice(v, dt);
        else updateVehicle(v, dt);
      }
      for (const p of peds.slice()) {
        if (Math.hypot(p.x - car.x, p.y - car.y) > DESPAWN) removePed(p);
        else updatePed(p, dt);
      }
      updateBirds(dt);
      updateVigile();
      updateEvent(dt);
      checkTrafficCrashes();
      checkHits();
      checkRedLight();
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
        const fo = focus();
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
      // 0..1: quanto manca all'arresto (pattuglia accanto e auto ferma)
      get bustProgress() {
        return Math.min(1, bustTimer / 3);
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
        if (v.parkedPlayer) return;
        if (scene) {
          const mesh = window.Meshes.person();
          const away = Math.atan2(v.x - car.x, v.y - car.y) + rnd(-0.5, 0.5);
          const p = { mesh, edge: v.edge, dir: 1, s: 0, speed: 1.3, side: 0, x: v.x + v.hy * 1.5, y: v.y - v.hx * 1.5, hx: 0, hy: 1, dodge: 0, dodgeX: 0, dodgeY: 0, fallen: 0, flee: 6, fx: Math.sin(away), fy: Math.cos(away) };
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
      reset() {
        for (const v of vehicles.slice()) removeVehicle(v);
        for (const p of peds.slice()) removePed(p);
        setWanted(0);
      },
    };
  }

  window.Traffic = { create, obb };
})();
