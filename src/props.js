// ============================================================================
// OGGETTI E POSTI LUNGO LE STRADE — messi dal gioco sulle strade vere della
// mappa, sempre negli stessi punti (si calcolano dalla posizione):
//   coni, bidoni e cassonetti da spingere, lampioni e cartelli che si
//   piegano, tombini e dossi (sobbalzi), pozzanghere dopo la pioggia,
//   autovelox, zone di velocità con record, e i posti speciali: nascondigli,
//   carrozzerie, distributori e ospedali. Distributori e ospedali veri si
//   usano se ci sono nei dati della mappa (poi_label); altrimenti li mette
//   il gioco. Nessun dato di questi oggetti viene dalla realtà: sono del gioco.
// 0.7: arredo secondo la zona (centro, residenziale, parco), lontano da
//   incroci, passi carrai e strisce, niente sui ponti; oggetti che si urtano
//   tra loro e si rovesciano secondo il peso; idranti, parchimetri e paletti
//   che si piegano (l'idrante butta acqua); pozzanghere che crescono,
//   schizzano e gelano.
// ============================================================================

(function () {
  const STEP = 12; // m tra un punto e l'altro lungo le strade
  const NEAR = 150; // oggetti creati entro questa distanza
  const FAR = 240; // e tolti oltre questa
  const HALF_WIDTH = { motorway: 7.5, motorway_link: 4, trunk: 6.5, trunk_link: 4, primary: 6, primary_link: 4, secondary: 5.5, secondary_link: 4, tertiary: 5, tertiary_link: 4, street: 4, street_limited: 3.5, service: 3 };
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
    let cameraCooldown = 0;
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
      return obj;
    }

    function remove(key) {
      const o = items.get(key);
      if (!o) return;
      if (o.mesh) scene.remove(o.mesh.root);
      if (o.glow) scene.remove(o.glow.root);
      items.delete(key);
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
        if (!DRIVABLE.has(r.cls) || r.pts.length < 2) continue;
        for (const p of [r.pts[0], r.pts[r.pts.length - 1]]) {
          const k = `${Math.floor(p[0] / 8)},${Math.floor(p[1] / 8)}`;
          let a = junctions.get(k);
          if (!a) junctions.set(k, (a = []));
          a.push(p);
        }
      }
    }
    function nearJunction(x, y, R) {
      const cx = Math.floor(x / 8);
      const cy = Math.floor(y / 8);
      const n = Math.ceil(R / 8);
      for (let i = -n; i <= n; i++) {
        for (let j = -n; j <= n; j++) {
          const a = junctions.get(`${cx + i},${cy + j}`);
          if (!a) continue;
          for (const p of a) if (Math.abs(p[0] - x) < R && Math.abs(p[1] - y) < R && Math.hypot(p[0] - x, p[1] - y) < R) return true;
        }
      }
      return false;
    }
    function nearCrossing(x, y, R) {
      for (const [cx, cy] of world.data.crossings) if (Math.abs(cx - x) < R && Math.abs(cy - y) < R) return true;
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
    // Quanto arredo e di che tipo, per zona (probabilità per punto ogni 12 m).
    const FURNITURE = {
      centro: [["panchina", 0.04], ["cestino", 0.08], ["fioriera", 0.05], ["idrante", 0.02], ["parchimetro", 0.05], ["rastrelliera", 0.04], ["pensilina", 0.025], ["campane", 0.01], ["edicola", 0.012]],
      residenziale: [["panchina", 0.03], ["cestino", 0.05], ["fioriera", 0.03], ["idrante", 0.035], ["parchimetro", 0.015], ["rastrelliera", 0.015], ["pensilina", 0.025], ["campane", 0.03], ["edicola", 0.004]],
      parco: [["panchina", 0.12], ["cestino", 0.07], ["fioriera", 0.01], ["idrante", 0.015], ["rastrelliera", 0.03], ["pensilina", 0.02], ["campane", 0.005], ["edicola", 0.008]],
    };
    function furnitureFor(zone, h) {
      let acc = 0;
      for (const [kind, p] of FURNITURE[zone] || FURNITURE.residenziale) {
        acc += p;
        if (h < acc) return kind;
      }
      return null;
    }

    function scan() {
      const roads = world.data.roads;
      if (roads !== junctionRoads) {
        junctionRoads = roads;
        buildJunctions(roads);
      }
      const seen = new Set();
      const M = window.Meshes;
      for (const r of roads) {
        if (!DRIVABLE.has(r.cls) || r.structure === "tunnel") continue;
        const hw = HALF_WIDTH[r.cls];
        // sui ponti niente arredo, bidoni, posti e autovelox (solo pali)
        const bridge = r.structure === "bridge";
        // marciapiedi più larghi lungo le strade importanti
        const walk = ["primary", "secondary", "trunk"].includes(r.cls) ? 0.4 : 0;
        const pts = r.pts;
        let carry = 0;
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, ay] = pts[i];
          const [bx, by] = pts[i + 1];
          const len = Math.hypot(bx - ax, by - ay);
          if (len < 0.5) continue;
          const dx = (bx - ax) / len;
          const dy = (by - ay) / len;
          // zona di velocità: tratto dritto e lungo di una strada importante
          if (len > 140 && ["primary", "secondary", "tertiary", "trunk"].includes(r.cls) && hash(Math.round(ax), Math.round(ay), 9) < 0.35) {
            const zk = `z${Math.round(ax)},${Math.round(ay)},${Math.round(bx)},${Math.round(by)}`;
            const mid = [(ax + bx) / 2, (ay + by) / 2];
            if (Math.hypot(mid[0] - car.x, mid[1] - car.y) < NEAR + len / 2 && !zones.has(zk)) {
              const s0 = [ax + dx * 20, ay + dy * 20];
              const s1 = [bx - dx * 20, by - dy * 20];
              const a = M.zoneLine(hw * 2);
              const b = M.zoneLine(hw * 2);
              scene.add(a.root, b.root);
              zones.set(zk, { key: zk, start: s0, end: s1, dir: [dx, dy], hw, meshes: [a, b], length: len - 40 });
            }
            if (zones.has(zk)) seen.add(zk);
          }
          for (let s = carry; s < len; s += STEP) {
            const x = ax + dx * s;
            const y = ay + dy * s;
            if (Math.abs(x - car.x) > NEAR || Math.abs(y - car.y) > NEAR) continue;
            const gx = Math.round(x / STEP);
            const gy = Math.round(y / STEP);
            const side = hash(gx, gy, 1) < 0.5 ? 1 : -1;
            const nx = dy * side; // a destra (side 1) della direzione
            const ny = -dx * side;
            const heading = Math.atan2(dx, dy);
            const h = hash(gx, gy, 2);
            // lampioni e cartelli sul marciapiede
            if (h < 0.2) {
              const k = `p${gx},${gy}`;
              seen.add(k);
              if (!items.has(k)) {
                const kind = h < 0.14 ? (["primary", "trunk", "secondary"].includes(r.cls) && h < 0.07 ? "lampione doppio" : "lampione") : "cartello";
                const o = add(k, { type: "palo", kind, x: x + nx * (hw + 0.7), y: y + ny * (hw + 0.7), heading: Math.atan2(-nx, -ny), radius: 0.15, fallen: false, fallAngle: 0, fallDir: 0, mesh: M.pole(kind) });
                o.solid = true;
              }
            }
            // bidoni, cassonetti, coni
            const h2 = hash(gx, gy, 3);
            if (h2 < 0.08 && r.cls !== "motorway" && r.cls !== "trunk" && !bridge && !nearJunction(x, y, 9)) {
              const k = `o${gx},${gy}`;
              seen.add(k);
              if (!items.has(k)) {
                if (h2 < 0.045) {
                  add(k, dyn("bidone", M.bin(), 22, x + nx * (hw - 0.2), y + ny * (hw - 0.2), heading));
                } else if (h2 < 0.06 && (r.cls === "street" || r.cls === "tertiary" || r.cls === "street_limited")) {
                  add(k, dyn("cassonetto", M.dumpster(), 160, x + nx * (hw - 0.6), y + ny * (hw - 0.6), heading));
                } else {
                  // tre coni di un cantiere a bordo strada
                  for (let c = 0; c < 3; c++) {
                    const ck = `${k}c${c}`;
                    seen.add(ck);
                    if (!items.has(ck)) add(ck, dyn("cono", M.cone(), 4, x + nx * (hw - 1.2) + dx * c * 1.6, y + ny * (hw - 1.2) + dy * c * 1.6, 0));
                  }
                }
              }
            }
            // arredo del marciapiede: panchine, cestini, fioriere, idranti,
            // parchimetri, rastrelliere, pensiline, campane, edicole
            // Il tipo e la quantità dipendono dalla zona; niente arredo sui
            // ponti, a meno di 9 m da incroci e passi carrai e a meno di 5 m
            // dalle strisce (chi attraversa deve passare).
            if (r.cls !== "motorway" && r.cls !== "trunk" && r.cls !== "motorway_link" && r.cls !== "trunk_link" && !bridge) {
              const h7 = hash(gx, gy, 13);
              const k7 = `a${gx},${gy}`;
              const fx2 = (off) => [x - nx * (hw + walk + off), y - ny * (hw + walk + off)]; // lato opposto ai pali
              const face = Math.atan2(nx, ny); // guarda verso la strada
              const kind7 = h7 < 0.4 ? furnitureFor(zoneAt(x, y), h7) : null;
              const free = kind7 && (items.has(k7) || (!nearJunction(x, y, 9) && !nearCrossing(x, y, 5)));
              if (free) seen.add(k7);
              if (free && !items.has(k7)) {
                const street = r.cls === "street" || r.cls === "street_limited" || r.cls === "tertiary";
                if (kind7 === "panchina") {
                  const [bx2, by2] = fx2(1.8);
                  const o = add(k7, dyn("panchina", M.bench(), 110, bx2, by2, face));
                  o.bench = true;
                } else if (kind7 === "cestino") {
                  const [bx2, by2] = fx2(0.5);
                  add(k7, dyn("cestino", M.litterBin(), 15, bx2, by2, face));
                } else if (kind7 === "fioriera") {
                  const [bx2, by2] = fx2(1.2);
                  add(k7, dyn("fioriera", M.planter(), 450, bx2, by2, 0));
                } else if (kind7 === "idrante") {
                  const [bx2, by2] = fx2(0.4);
                  add(k7, { type: "solido", kind: "idrante", breakable: true, x: bx2, y: by2, heading: face, radius: 0.15, solid: true, fallen: false, fallDir: 0, mesh: M.hydrant() });
                } else if (kind7 === "parchimetro" && street) {
                  const [bx2, by2] = fx2(0.4);
                  add(k7, { type: "solido", kind: "parchimetro", breakable: true, x: bx2, y: by2, heading: face, radius: 0.12, solid: true, fallen: false, fallDir: 0, mesh: M.parkingMeter() });
                } else if (kind7 === "rastrelliera") {
                  const [bx2, by2] = fx2(1.6);
                  add(k7, { type: "arredo", x: bx2, y: by2, heading: face + Math.PI / 2, mesh: M.bikeRack() });
                } else if (kind7 === "pensilina" && ["primary", "secondary", "tertiary"].includes(r.cls)) {
                  const [bx2, by2] = fx2(2.3);
                  add(k7, { type: "arredo", x: bx2, y: by2, heading: face + Math.PI, mesh: M.busShelter() });
                } else if (kind7 === "campane" && (r.cls === "street" || r.cls === "tertiary")) {
                  const [bx2, by2] = fx2(1.6);
                  add(k7, dyn("campane", M.recycling(), 600, bx2, by2, face + Math.PI / 2));
                } else if (kind7 === "edicola" && r.cls !== "service") {
                  const [bx2, by2] = fx2(3.2);
                  add(k7, { type: "solido", x: bx2, y: by2, heading: face, radius: 1.4, solid: true, mesh: M.kiosk() });
                } else seen.delete(k7);
              }
            }
            // tombini in mezzo alla carreggiata
            const h3 = hash(gx, gy, 4);
            if (h3 < 0.12 && r.cls !== "motorway") {
              const k = `t${gx},${gy}`;
              seen.add(k);
              if (!items.has(k)) {
                const off = (hash(gx, gy, 5) - 0.5) * hw;
                add(k, { type: "tombino", x: x + dy * off, y: y - dx * off, heading, mesh: M.manhole(), hitAt: -10 });
              }
            }
            // pozzanghere vicino al bordo (si vedono solo con la strada bagnata)
            const h4 = hash(gx, gy, 6);
            if (h4 < 0.1) {
              const k = `w${gx},${gy}`;
              seen.add(k);
              if (!items.has(k)) {
                const w = 1.2 + hash(gx, gy, 7) * 1.8;
                add(k, { type: "pozza", x: x + nx * (hw - 1.4), y: y + ny * (hw - 1.4), heading, w, l: w * (1.4 + hash(gx, gy, 8)), mesh: M.puddle(w, w * 1.6) });
              }
            }
            // autovelox sulle strade principali
            const h5 = hash(gx, gy, 10);
            if (h5 < 0.02 && !bridge && ["primary", "secondary", "trunk", "motorway", "tertiary"].includes(r.cls) && !nearJunction(x, y, 15)) {
              const k = `v${gx},${gy}`;
              seen.add(k);
              if (!items.has(k)) {
                const o = add(k, { type: "autovelox", x: x + nx * (hw + 1.2), y: y + ny * (hw + 1.2), heading: Math.atan2(-dx, -dy), roadDir: [dx, dy], cls: r.cls, radius: 0.2, solid: true, flash: 0, mesh: M.speedCamera() });
                o.mesh.root.userData.flash = o.mesh.flash;
              }
            }
            // posti speciali (rari): nascondiglio, carrozzeria, distributore, ospedale
            const h6 = hash(gx, gy, 11);
            if (h6 < 0.012 && !bridge) {
              const kind = h6 < 0.004 ? "nascondiglio" : h6 < 0.007 ? "vernice" : h6 < 0.0105 ? "benzina" : "ospedale";
              const k = `s${gx},${gy}`;
              seen.add(k);
              if (!items.has(k)) {
                const px = x + nx * (hw + 3.5);
                const py = y + ny * (hw + 3.5);
                const o = add(k, { type: "posto", kind, x: px, y: py, heading: Math.atan2(-nx, -ny), mesh: M.placeMarker(kind), name: null });
                places.push(o);
              }
            }
          }
          // punto successivo sul segmento dopo, alla stessa distanza
          if (carry >= len) carry -= len;
          else carry = carry + Math.floor((len - carry) / STEP) * STEP + STEP - len;
        }
      }
      // dossi sulle strisce pedonali delle vie piccole
      for (const [cx, cy] of world.data.crossings) {
        if (Math.hypot(cx - car.x, cy - car.y) > NEAR) continue;
        if (hash(Math.round(cx), Math.round(cy), 12) > 0.35) continue;
        const k = `d${Math.round(cx)},${Math.round(cy)}`;
        const road = world.nearestRoad(cx, cy, 8, (rr) => ["street", "street_limited", "service", "tertiary"].includes(rr.cls));
        if (!road) continue;
        seen.add(k);
        if (items.has(k)) continue;
        const dir = roadDirAt(road, cx, cy);
        const hw = HALF_WIDTH[road.cls];
        const m = window.Meshes.speedBump(hw * 2);
        add(k, { type: "dosso", x: cx, y: cy, heading: Math.atan2(dir[0], dir[1]), dir, hw, mesh: m, hitAt: -10 });
      }
      // paletti ai lati delle strisce, ringhiere vicino ai semafori
      for (const [cx, cy] of world.data.crossings) {
        if (Math.hypot(cx - car.x, cy - car.y) > NEAR) continue;
        const road = world.nearestRoad(cx, cy, 8, (rr) => DRIVABLE.has(rr.cls));
        if (!road) continue;
        const dir = roadDirAt(road, cx, cy);
        const hw = HALF_WIDTH[road.cls];
        for (const side of [-1, 1]) {
          for (const along of [-1.6, 1.6]) {
            const k = `b${Math.round(cx)},${Math.round(cy)},${side},${along}`;
            seen.add(k);
            if (items.has(k)) continue;
            const bx2 = cx + dir[1] * side * (hw + 0.5) + dir[0] * along;
            const by2 = cy - dir[0] * side * (hw + 0.5) + dir[1] * along;
            add(k, { type: "solido", kind: "paletto", breakable: true, x: bx2, y: by2, heading: 0, radius: 0.1, solid: true, fallen: false, fallDir: 0, mesh: window.Meshes.bollard() });
          }
        }
      }
      for (const [sx2, sy2] of world.data.signals) {
        if (Math.hypot(sx2 - car.x, sy2 - car.y) > NEAR) continue;
        if (hash(Math.round(sx2), Math.round(sy2), 22) > 0.5) continue;
        const k = `g${Math.round(sx2)},${Math.round(sy2)}`;
        seen.add(k);
        if (items.has(k)) continue;
        const road = world.nearestRoad(sx2, sy2, 10, (rr) => DRIVABLE.has(rr.cls));
        if (!road) continue;
        const dir = roadDirAt(road, sx2, sy2);
        add(k, { type: "arredo", x: sx2 - dir[0] * 4, y: sy2 - dir[1] * 4, heading: Math.atan2(dir[1], -dir[0]) + Math.PI / 2, mesh: window.Meshes.railing(4) });
      }
      // tavolini all'aperto davanti a bar, caffè e ristoranti
      for (const p of world.data.pois || []) {
        if (p.cls !== "food_and_drink") continue;
        if (Math.hypot(p.x - car.x, p.y - car.y) > NEAR) continue;
        if (hash(Math.round(p.x), Math.round(p.y), 23) > 0.45) continue;
        const road = world.nearestRoad(p.x, p.y, 40, (rr) => DRIVABLE.has(rr.cls) || rr.cls === "pedestrian");
        if (!road) continue;
        const q = nearestOn(road, p.x, p.y);
        const away = [p.x - q[0], p.y - q[1]];
        const l = Math.hypot(away[0], away[1]) || 1;
        const hw = HALF_WIDTH[road.cls] || 2;
        if (l < hw + 1.5) continue;
        for (let t = 0; t < 2; t++) {
          const k = `c${Math.round(p.x)},${Math.round(p.y)},${t}`;
          seen.add(k);
          if (items.has(k)) continue;
          const dist = Math.min(l - 1, hw + 2.2);
          const along = (t - 0.5) * 2.2;
          const tx = q[0] + (away[0] / l) * dist + (-away[1] / l) * along;
          const ty = q[1] + (away[1] / l) * dist + (away[0] / l) * along;
          add(k, dyn("tavolino", window.Meshes.cafeTable(), 30, tx, ty, Math.atan2(away[0], away[1])));
        }
      }
      // distributori e ospedali veri, se nei dati della mappa ci sono
      for (const p of world.data.pois || []) {
        if (p.maki !== "fuel" && p.maki !== "hospital") continue;
        if (Math.hypot(p.x - car.x, p.y - car.y) > NEAR) continue;
        const k = `r${Math.round(p.x)},${Math.round(p.y)}`;
        seen.add(k);
        if (items.has(k)) continue;
        const kind = p.maki === "fuel" ? "benzina" : "ospedale";
        const road = world.nearestRoad(p.x, p.y, 60, (rr) => DRIVABLE.has(rr.cls));
        let px = p.x;
        let py = p.y;
        let heading = 0;
        if (road) {
          const q = nearestOn(road, p.x, p.y);
          const away = [p.x - q[0], p.y - q[1]];
          const l = Math.hypot(away[0], away[1]) || 1;
          const hw = HALF_WIDTH[road.cls];
          px = q[0] + (away[0] / l) * (hw + 3.5);
          py = q[1] + (away[1] / l) * (hw + 3.5);
          heading = Math.atan2(-away[0] / l, -away[1] / l);
        }
        const o = add(k, { type: "posto", kind, x: px, y: py, heading, mesh: window.Meshes.placeMarker(kind), name: p.name, real: true });
        places.push(o);
      }
      // via quelli lontani (ricordando quelli spostati)
      for (const [k, o] of items) {
        if (seen.has(k)) continue;
        if (Math.hypot(o.x - car.x, o.y - car.y) < FAR) continue;
        if (o.type === "posto") places.splice(places.indexOf(o), 1);
        remove(k);
      }
      for (const [k, z] of zones) {
        if (seen.has(k)) continue;
        if (Math.hypot(z.start[0] - car.x, z.start[1] - car.y) < FAR + z.length && zoneRun?.zone !== z) continue;
        for (const m of z.meshes) scene.remove(m.root);
        zones.delete(k);
      }
    }

    // Velocità (m/s) oltre la quale un oggetto si rovescia: dipende da
    // quanto pesa e da quanto è alto rispetto alla base.
    const TIP_SPEED = { cono: 1.5, cestino: 2.5, tavolino: 2.5, bidone: 3, panchina: 5.5, cassonetto: 9 };
    function dyn(kind, mesh, mass, x, y, heading) {
      const radius = mesh.radius || { tavolino: 0.5, campane: 1.9 }[kind] || 0.5;
      return { type: "mobile", kind, mesh, mass, x, y, heading, vx: 0, vy: 0, spin: 0, tipped: false, radius };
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
      // punto dell'auto (rettangolo) più vicino al centro dell'oggetto
      const s = car.getShape();
      const dx = o.x - car.x;
      const dy = o.y - car.y;
      const along = Math.max(-car.halfLength, Math.min(car.halfLength, dx * s.fwd[0] + dy * s.fwd[1]));
      const lat = Math.max(-car.halfWidth, Math.min(car.halfWidth, dx * s.right[0] + dy * s.right[1]));
      const px = car.x + s.fwd[0] * along + s.right[0] * lat;
      const py = car.y + s.fwd[1] * along + s.right[1] * lat;
      let nx = o.x - px;
      let ny = o.y - py;
      let d = Math.hypot(nx, ny);
      if (d < 1e-4) {
        nx = s.fwd[0];
        ny = s.fwd[1];
        d = 0;
      } else {
        nx /= d;
        ny /= d;
      }
      return { pen: o.radius - d, nx, ny, px, py };
    }

    function collideCar() {
      for (const o of items.values()) {
        if (o.type !== "mobile" && !(o.solid && !o.fallen)) continue;
        if (Math.abs(o.x - car.x) > 6 || Math.abs(o.y - car.y) > 6) continue;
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
          // autovelox: fermo come un muro
          car.applyImpact([-c.nx * c.pen, -c.ny * c.pen], { material: "muro" });
          car.setImpactPoint(c.px, c.py);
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
        const dx = q.x - o.x;
        const dy = q.y - o.y;
        const R = (o.radius || 0.5) + (q.radius || 0.3);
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

    // --- Autovelox ---
    function speedCameras(dt, limitNow) {
      cameraCooldown -= dt;
      for (const o of items.values()) {
        if (o.type !== "autovelox") continue;
        if (o.flash > 0) {
          o.flash -= dt;
          o.mesh.flash.emissiveIntensity = o.flash > 0 ? 6 : 0;
        }
        const dx = car.x - o.x;
        const dy = car.y - o.y;
        // avviso prima di arrivarci, se ci si sta andando incontro
        const dist = Math.hypot(dx, dy);
        if (dist < 150 && dist > 60 && !o.warned) {
          const [vx, vy] = car.worldVelocity();
          if (-(dx * vx + dy * vy) / (dist || 1) > 5) {
            o.warned = true;
            message("Autovelox più avanti");
          }
        }
        if (dist > 300) o.warned = false;
        if (Math.abs(dx) > 25 || Math.abs(dy) > 25) continue;
        const along = dx * o.roadDir[0] + dy * o.roadDir[1];
        const lat = Math.abs(dx * o.roadDir[1] - dy * o.roadDir[0]);
        if (Math.abs(along) < 3 && lat < 16 && cameraCooldown <= 0) {
          const limit = limitNow || DEFAULT_LIMIT[o.cls] || 50;
          const kmh = car.speedKmh;
          cameraCooldown = 3;
          if (kmh > limit + 5) {
            o.flash = 0.15;
            const over = Math.round(kmh - limit);
            const fine = 25 + over * 5;
            if (ctx.onFine) ctx.onFine(fine, `Autovelox: ${Math.round(kmh)} km/h col limite di ${limit}. Multa di ${fine} € (soldi del gioco)`);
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
    function render(dt, pose) {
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
          if (o.mesh.lamp) o.mesh.lamp.emissiveIntensity = world.night && !o.fallen ? 2.2 : 0.2;
          if (o.mesh.lamp) {
            if (!o.glow) {
              o.glow = window.Meshes.wallGlow(0xffd27a);
              o.glow.root.rotation.x = -Math.PI / 2;
              o.glow.root.scale.set(7, 7, 1);
              scene.add(o.glow.root);
            }
            const lit = world.night && !o.fallen;
            o.glow.root.visible = lit;
            o.glow.mat.opacity = lit ? 0.35 : 0;
            // macchia di luce sotto la lampada (1 m avanti rispetto al palo)
            o.glow.root.position.set(o.x + Math.sin(o.heading) * 1.05 - pose.x, 0.04, o.y + Math.cos(o.heading) * 1.05 - pose.y);
          }
        }
        if (o.type === "pozza") {
          root.visible = wetness > 0.15;
          o.mesh.mat.opacity = Math.min(0.75, wetness);
          // si allarga mentre piove e si restringe asciugando
          const sc = puddleScale();
          root.scale.set(sc, 1, sc);
          // gelata: chiara e opaca, niente riflessi
          const frozen = puddleFrozen();
          if (o.frozen !== frozen && o.mesh.mat.color) {
            o.frozen = frozen;
            o.mesh.mat.color.setHex(frozen ? 0xbfd0dc : 0x23272e);
            o.mesh.mat.shininess = frozen ? 40 : 200;
          }
          o.mesh.mat.emissive && o.mesh.mat.emissive.setHex(world.night && !frozen ? 0x2a2418 : 0x000000);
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
        if (Math.abs(o.x - car.x) > NEAR || Math.abs(o.y - car.y) > NEAR) continue;
        const n = Math.random() < 0.6 ? 2 : 1;
        for (let i = 0; i < n; i++) fx.spray(o.x, o.y, 30 * Math.max(0.2, Math.min(1, o.waterT / 6)), 0, 0);
      }
    }

    let clock = 0;
    let scanPos = null;
    let scanRoads = null;
    return {
      update(dt, info) {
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
        const movedFar = !scanPos || Math.hypot(car.x - scanPos[0], car.y - scanPos[1]) > 10;
        if (scanAge > 1 && roadsNow.length && (movedFar || roadsNow !== scanRoads || scanAge > 4)) {
          scanAge = 0;
          scanPos = [car.x, car.y];
          scanRoads = roadsNow;
          scan();
        }
        stepMobiles(dt);
        splashes(dt);
        bumps(clock);
        speedCameras(dt, info && info.limit);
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
