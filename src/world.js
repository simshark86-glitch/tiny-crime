// ============================================================================
// MONDO — ora del giorno (luce della mappa Standard: alba, giorno, tramonto,
// notte), meteo (pioggia e neve di Mapbox, verificate in mapbox-gl 3.35.3;
// se mancano si disegnano qui; nebbia con setFog), superficie sotto le ruote (asfalto, pavé delle zone pedonali, prato,
// sterrato), ostacoli in più dai dati della mappa (recinzioni, siepi, muri,
// acqua) e gallerie, fari sulla strada di notte.
// Dati: sorgente vettoriale mapbox-streets-v8 già caricata per i palazzi;
// punti d'interesse (poi_label) per monumenti, distributori e ospedali;
// curve di livello ogni 10 m (mapbox-terrain-v2, vettoriale) per le salite.
// Il sole: posizione calcolata dall'ora (formula astronomica approssimata).
// 0.7: luce che segue le stagioni (altezza del sole), meteo con cambi
// graduali, intensità che va e viene e raffiche di vento, strada bagnata e
// neve a terra che restano dopo, ponti che gelano prima, foschia del
// mattino, fari anche in galleria e nella nebbia.
// ============================================================================

(function () {
  const SRC = "collision-buildings-src";
  const TERRAIN_SRC = "terrain-contours-src";
  const HEADLIGHT_SRC = "headlights";

  function pointInPolygon(px, py, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function distToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
  }

  function linesOf(geom) {
    if (geom.type === "LineString") return [geom.coordinates];
    if (geom.type === "MultiLineString") return geom.coordinates;
    return [];
  }

  function ringsOf(geom) {
    if (geom.type === "Polygon") return [geom.coordinates[0]];
    if (geom.type === "MultiPolygon") return geom.coordinates.map((p) => p[0]);
    return [];
  }

  // Ora di Milano adesso (0..24), dall'orologio del computer.
  function romeHour() {
    try {
      const parts = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "numeric", minute: "numeric", hour12: false }).formatToParts(new Date());
      const h = Number(parts.find((p) => p.type === "hour").value);
      const m = Number(parts.find((p) => p.type === "minute").value);
      return (h % 24) + m / 60;
    } catch (e) {
      const d = new Date();
      return d.getHours() + d.getMinutes() / 60;
    }
  }

  // Altezza e direzione del sole (radianti): az da nord in senso orario.
  // Formula approssimata (declinazione e angolo orario), ora dell'Europa
  // centrale: basta per ombre e riflessi, non per l'astronomia.
  function sunPosition(hour, latDeg, lngDeg) {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 0);
    const day = Math.floor((now - start) / 86400000);
    const rad = Math.PI / 180;
    const decl = 23.44 * rad * Math.sin(((2 * Math.PI) / 365) * (284 + day));
    const solar = hour - 1 + lngDeg / 15; // ora solare da ora dell'Europa centrale
    const H = (solar - 12) * 15 * rad;
    const lat = latDeg * rad;
    const sinEl = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H);
    const el = Math.asin(Math.max(-1, Math.min(1, sinEl)));
    const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat)) + Math.PI;
    return { az, el };
  }

  // Luce della mappa dall'altezza del sole (segue le stagioni: a dicembre
  // a Milano fa buio verso le 17, a giugno dopo le 21). Sotto i -6° (fine
  // del crepuscolo civile) è notte, fino a +4° alba o tramonto. Senza sole
  // valido si torna agli orari fissi di prima.
  function presetFor(hour, el) {
    if (typeof el === "number" && isFinite(el)) {
      const deg = (el * 180) / Math.PI;
      if (deg < -6) return "night";
      if (deg < 4) return hour < 12 ? "dawn" : "dusk";
      return "day";
    }
    if (hour < 5.5 || hour >= 21) return "night";
    if (hour < 7.5) return "dawn";
    if (hour < 18.5) return "day";
    return "dusk";
  }

  function create(map, origin, car, audio, getCar3d, cockpit) {
    const S = window.GameSettings.settings;
    const canvas = document.createElement("canvas");
    canvas.id = "weather-canvas";
    document.body.appendChild(canvas);
    const g = canvas.getContext("2d");
    const drops = [];
    for (let i = 0; i < 400; i++) drops.push({ x: Math.random(), y: Math.random(), z: 0.3 + Math.random() * 0.7 });

    let preset = null;
    let cycleHour = 12;
    let weather = "sereno"; // meteo attuale (con "variabile" cambia da solo)
    let weatherLevel = 0; // 0..1, cresce e cala piano
    let variableTimer = 0;
    let surfaceAge = 1;
    let fogSet = null;
    let nativeKey = null;
    let night = false;
    // Meteo che cambia piano: con "variabile" il tempo di prima finisce del
    // tutto (livello a zero) prima che cominci il nuovo, niente neve che
    // diventa pioggia di colpo.
    let pendingWeather = null;
    // Intensità che va e viene (rovesci, banchi di nebbia): 0.55..1.
    let intensity = 1;
    let weatherClock = Math.random() * 1000;
    // Vento: direzione lenta più raffiche brevi (m/s nel piano x est, y nord).
    const wind = { x: 0, y: 0, gust: 0, dir: Math.random() * Math.PI * 2 };
    let gustT = 0;
    let gustTimer = 4;
    // Strada bagnata e neve a terra: restano dopo che ha smesso.
    let roadWet = 0;
    let snowCover = 0;
    // Foschia del mattino (anche col sereno), 0..1.
    let mist = 0;
    // aderenza che cambia in modo graduale tra una superficie e l'altra
    let gripNow = 1;

    const data = {
      obstacles: [], // {ring, bbox}: recinzioni, siepi, muri, acqua
      grass: [], // anelli di prato, parco, bosco
      roads: [], // {pts, cls, surface, structure}
      signals: [], // [x, y] semafori
      crossings: [], // [x, y] strisce pedonali
      rails: [], // {pts, type}
      pois: [], // {name, maki, cls, x, y} punti d'interesse
      contours: [], // {pts, ele} curve di livello
    };
    const broken = new Set(); // recinzioni sfondate (non tornano a ogni lettura)
    let buildingsNear = null;

    function thinQuad(ax, ay, bx, by, half) {
      const dx = bx - ax;
      const dy = by - ay;
      const l = Math.hypot(dx, dy) || 1;
      const nx = (-dy / l) * half;
      const ny = (dx / l) * half;
      return [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]];
    }

    // Rilegge i dati vicini all'auto (chiamata insieme alla cache dei palazzi).
    function refresh(radius, cx0, cy0) {
      if (!map.getSource(SRC)) return;
      const cx = cx0 === undefined ? car.x : cx0;
      const cy = cy0 === undefined ? car.y : cy0;
      const near = (x, y) => Math.abs(x - cx) < radius && Math.abs(y - cy) < radius;
      const CU = window.CollisionUtils;
      const obstacles = [];
      const grass = [];
      const roads = [];
      const signals = [];
      const crossings = [];
      const rails = [];
      const pois = [];
      const contours = [];
      let feats;
      try {
        feats = map.querySourceFeatures(SRC, { sourceLayer: "structure" });
        for (const f of feats) {
          const cls = f.properties.class;
          if (f.geometry.type === "Point") {
            if (cls === "crosswalk") {
              const [x, y] = origin.toLocal(...f.geometry.coordinates);
              if (near(x, y)) crossings.push([x, y]);
            }
            continue;
          }
          if (cls !== "fence" && cls !== "hedge" && cls !== "wall") continue;
          for (const line of linesOf(f.geometry)) {
            const pts = line.map(([lng, lat]) => origin.toLocal(lng, lat));
            for (let i = 0; i < pts.length - 1; i++) {
              const [ax, ay] = pts[i];
              const [bx, by] = pts[i + 1];
              if (!near(ax, ay) && !near(bx, by)) continue;
              const ring = thinQuad(ax, ay, bx, by, cls === "hedge" ? 0.4 : 0.15);
              const key = `${Math.round(ax * 2)},${Math.round(ay * 2)},${Math.round(bx * 2)},${Math.round(by * 2)}`;
              if (broken.has(key)) continue;
              const kind = cls === "hedge" ? "siepe" : cls === "fence" ? "recinzione" : "muro";
              obstacles.push({ ring, bbox: CU.bboxOf(ring), kind, key });
            }
          }
        }
        feats = map.querySourceFeatures(SRC, { sourceLayer: "road" });
        for (const f of feats) {
          const p = f.properties;
          if (f.geometry.type === "Point") {
            if (p.class === "traffic_signals") {
              const [x, y] = origin.toLocal(...f.geometry.coordinates);
              if (near(x, y)) signals.push([x, y]);
            }
            continue;
          }
          for (const line of linesOf(f.geometry)) {
            const pts = line.map(([lng, lat]) => origin.toLocal(lng, lat));
            if (!pts.some(([x, y]) => near(x, y))) continue;
            if (/rail/.test(p.class)) rails.push({ pts, type: p.type || p.class });
            // bbox: nearestRoad salta subito le strade lontane
            else roads.push({ pts, cls: p.class, type: p.type, surface: p.surface, structure: p.structure, oneway: p.oneway === "true" || p.oneway === true, bbox: CU.bboxOf(pts) });
          }
        }
        feats = map.querySourceFeatures(SRC, { sourceLayer: "landuse" });
        for (const f of feats) {
          if (!["park", "grass", "wood", "agriculture", "pitch"].includes(f.properties.class)) continue;
          for (const r of ringsOf(f.geometry)) {
            const ring = r.map(([lng, lat]) => origin.toLocal(lng, lat));
            const bbox = CU.bboxOf(ring);
            if (CU.bboxIntersects(bbox, { minX: cx - radius, minY: cy - radius, maxX: cx + radius, maxY: cy + radius }, 0)) grass.push({ ring, bbox });
          }
        }
        feats = map.querySourceFeatures(SRC, { sourceLayer: "water" });
        for (const f of feats) {
          for (const r of ringsOf(f.geometry)) {
            const ring = r.map(([lng, lat]) => origin.toLocal(lng, lat));
            const bbox = CU.bboxOf(ring);
            if (CU.bboxIntersects(bbox, { minX: cx - radius, minY: cy - radius, maxX: cx + radius, maxY: cy + radius }, 0)) obstacles.push({ ring, bbox, kind: "acqua" });
          }
        }
        feats = map.querySourceFeatures(SRC, { sourceLayer: "poi_label" });
        const seenPoi = new Set();
        for (const f of feats) {
          if (f.geometry.type !== "Point") continue;
          const [x, y] = origin.toLocal(...f.geometry.coordinates);
          if (!near(x, y)) continue;
          const name = f.properties.name_it || f.properties.name;
          const k = `${name}|${Math.round(x)}|${Math.round(y)}`;
          if (!name || seenPoi.has(k)) continue;
          seenPoi.add(k);
          pois.push({ name, maki: f.properties.maki, cls: f.properties.class, x, y });
        }
        if (map.getSource(TERRAIN_SRC)) {
          // Nelle curve di livello di Mapbox ogni quota è un'area (tutto ciò
          // che sta sopra quella quota), tagliata ai bordi delle tessere: i
          // lati dritti in longitudine o latitudine sono bordi di tessera e
          // non contano come curva.
          for (const f of map.querySourceFeatures(TERRAIN_SRC, { sourceLayer: "contour" })) {
            const ele = Number(f.properties.ele);
            if (!isFinite(ele)) continue;
            const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [];
            for (const poly of polys) {
              const rings = poly.map((ring) => ring.map(([lng, lat]) => origin.toLocal(lng, lat)));
              const segs = [];
              poly.forEach((ring, ri) => {
                for (let i = 0; i < ring.length - 1; i++) {
                  const [lng1, lat1] = ring[i];
                  const [lng2, lat2] = ring[i + 1];
                  if (lng1 === lng2 || lat1 === lat2) continue; // bordo di tessera
                  segs.push([rings[ri][i], rings[ri][i + 1]]);
                }
              });
              const bbox = CU.bboxOf(rings[0]);
              if (CU.bboxIntersects(bbox, { minX: cx - 2000, minY: cy - 2000, maxX: cx + 2000, maxY: cy + 2000 }, 0)) contours.push({ ele, rings, segs, bbox });
            }
          }
        }
      } catch (e) {
        return;
      }
      if (roads.length || obstacles.length) {
        Object.assign(data, { obstacles, grass, roads, signals: dedupe(signals), crossings, rails, pois });
        if (contours.length) {
          data.contours = contours;
          elevCache.clear();
        }
      }
    }

    // I semafori di un incrocio arrivano a volte doppi (tessere vicine).
    function dedupe(points) {
      const out = [];
      for (const p of points) if (!out.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 2)) out.push(p);
      return out;
    }

    function nearestRoad(x, y, maxD, filter) {
      let best = null;
      let bestD = maxD;
      for (const r of data.roads) {
        const b = r.bbox;
        if (b && (x < b.minX - bestD || x > b.maxX + bestD || y < b.minY - bestD || y > b.maxY + bestD)) continue;
        if (filter && !filter(r)) continue;
        for (let i = 0; i < r.pts.length - 1; i++) {
          const d = distToSegment(x, y, r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1]);
          if (d < bestD) {
            bestD = d;
            best = r;
          }
        }
      }
      return best;
    }

    function updateSurface() {
      let name = "asfalto";
      let grip = 1;
      let roll = 0;
      const onRoad = nearestRoad(car.x, car.y, 4, (r) => !["path", "footway", "steps", "pedestrian", "corridor"].includes(r.cls));
      const onFoot = nearestRoad(car.x, car.y, 5, (r) => r.cls === "pedestrian");
      const inGrass = (gr) => car.x >= gr.bbox.minX && car.x <= gr.bbox.maxX && car.y >= gr.bbox.minY && car.y <= gr.bbox.maxY && pointInPolygon(car.x, car.y, gr.ring);
      const tunnel = !!nearestRoad(car.x, car.y, 6, (r) => r.structure === "tunnel");
      const bridge = !tunnel && !!nearestRoad(car.x, car.y, 8, (r) => r.structure === "bridge");
      if (!onRoad && data.grass.some(inGrass)) {
        name = "prato";
        grip = 0.55;
        roll = 0.06 * car.mass * 9.81;
      } else if (onRoad && (onRoad.surface === "unpaved" || onRoad.cls === "track")) {
        // strade bianche di campagna (classe track) come lo sterrato
        name = "sterrato";
        grip = 0.7;
        roll = 0.03 * car.mass * 9.81;
      } else if (!onRoad && onFoot) {
        // zone pedonali: nel gioco sono lastricate (pavé)
        name = "pavé";
        grip = 0.9;
        roll = 0.01 * car.mass * 9.81;
      }
      // 4x4: fuori strada perde molto meno
      if (car.offroad && (name === "prato" || name === "sterrato")) grip = 1 - (1 - grip) * 0.35;
      // Bagnato e neve contano per quanto la strada è davvero bagnata o
      // innevata (restano dopo la fine della pioggia o della nevicata).
      // In galleria la strada è asciutta. Bagnato pieno: 80%; neve piena:
      // 45%, ghiaccio all'alba e di notte 35%. I ponti gelano prima.
      let k = 1;
      if (!tunnel) {
        const h = hourNow();
        const cold = h < 8.5 || h >= 20 || preset === "night";
        const snowK = cold ? 0.65 : 0.55;
        k = (1 - 0.2 * roadWet * (1 - snowCover)) * (1 - snowK * snowCover);
        if (name === "asfalto" && cold && (snowCover > 0.5 || (bridge && snowCover > 0.15))) {
          name = "ghiaccio";
          if (bridge) k = Math.min(k, 0.32);
        }
      }
      const target = grip * Math.max(0.2, Math.min(1, k));
      // passaggio graduale (circa 0,4 s), ma il ghiaccio arriva subito
      gripNow = target < gripNow && name === "ghiaccio" ? target : gripNow + (target - gripNow) * 0.5;
      if (!isFinite(gripNow)) gripNow = target;
      car.surfaceGrip = gripNow;
      car.surfaceRoll = roll;
      car.surfaceName = name;
      audio.setSurface(name);
      world.surface = name;
    }

    function hourNow() {
      const w = S.world;
      if (w.timeMode === "scelta") return w.hour;
      if (w.timeMode === "ciclo") return cycleHour;
      return romeHour();
    }

    function updateLight(dt) {
      if (S.world.timeMode === "ciclo") cycleHour = (cycleHour + dt / 60) % 24; // un'ora di gioco al minuto
      const hr = hourNow();
      let el;
      try {
        el = sunPosition(hr, origin.lat0 !== undefined ? origin.lat0 : 45.46, origin.lng0 !== undefined ? origin.lng0 : 9.19).el;
      } catch (e) {
        el = undefined;
      }
      const p = presetFor(hr, el);
      if (p !== preset) {
        preset = p;
        try {
          map.setConfigProperty("basemap", "lightPreset", p);
        } catch (e) {}
        night = p === "night";
        const c3 = getCar3d();
        if (c3) c3.setNight(night || p === "dusk");
        cockpit.setNight(night);
      }
    }

    function updateWeather(dt) {
      const chosen = S.world.weather;
      let next = chosen;
      if (chosen === "variabile") {
        variableTimer -= dt;
        if (variableTimer <= 0) {
          variableTimer = 150 + Math.random() * 200;
          const pick = ["sereno", "sereno", "pioggia", "nebbia", "neve"];
          pendingWeather = pick[Math.floor(Math.random() * pick.length)];
        }
        next = pendingWeather || weather;
      }
      // cambio di tipo: prima finisce quello di prima, poi parte il nuovo
      if (next !== weather) {
        if (weather === "sereno" || weatherLevel < 0.04 || chosen !== "variabile") {
          weather = next;
          pendingWeather = null;
        }
      } else pendingWeather = null;
      const fading = next !== weather;
      // intensità che va e viene: somma di onde lente (rovesci di 1-3 minuti)
      weatherClock += dt;
      const wave = 0.5 + 0.3 * Math.sin(weatherClock / 37) + 0.2 * Math.sin(weatherClock / 83 + 1.7);
      intensity = 0.55 + 0.45 * Math.max(0, Math.min(1, wave));
      const target = weather === "sereno" || fading ? 0 : intensity;
      weatherLevel += (target - weatherLevel) * Math.min(1, dt / (fading ? 3 : 6));
      if (!isFinite(weatherLevel)) weatherLevel = 0;
      audio.setRain(weather === "pioggia" ? weatherLevel : 0);

      // vento: gira piano; raffiche brevi più forti col brutto tempo
      wind.dir += Math.sin(weatherClock / 61) * dt * 0.02;
      gustTimer -= dt;
      if (gustTimer <= 0) {
        gustTimer = 5 + Math.random() * (weather === "sereno" ? 20 : 9);
        gustT = 1.5 + Math.random() * 2;
      }
      gustT = Math.max(0, gustT - dt);
      const gustTarget = gustT > 0 ? 1 : 0;
      wind.gust += (gustTarget - wind.gust) * Math.min(1, dt * 1.5);
      const bad = weather === "sereno" ? 0 : weatherLevel;
      const strength = 1.5 + 4 * bad + wind.gust * (3 + 6 * bad);
      wind.x = Math.sin(wind.dir) * strength;
      wind.y = Math.cos(wind.dir) * strength;

      // strada bagnata e neve a terra: si accumulano e poi spariscono piano
      // (il sole del giorno asciuga e scioglie più in fretta)
      const sunny = preset === "day" ? 1.6 : preset === "night" ? 0.6 : 1;
      if (weather === "pioggia") roadWet = Math.min(1, roadWet + (dt / 20) * weatherLevel);
      else roadWet = Math.max(0, roadWet - (dt / 240) * sunny);
      if (weather === "neve") {
        snowCover = Math.min(1, snowCover + (dt / 45) * weatherLevel);
        roadWet = Math.max(roadWet, snowCover * 0.5);
      } else {
        const melt = (dt / 420) * sunny * (weather === "pioggia" ? 2.5 : 1);
        if (snowCover > 0) roadWet = Math.min(1, roadWet + melt * 0.6); // la neve sciolta bagna
        snowCover = Math.max(0, snowCover - melt);
      }

      // foschia del mattino: dalle 5 alle 10, più fitta verso le 7
      const hr = hourNow();
      const mistTarget = hr >= 5 && hr < 10 ? Math.max(0, 1 - Math.abs(hr - 7) / 3) * (0.6 + 0.4 * roadWet) : 0;
      mist += (mistTarget - mist) * Math.min(1, dt / 8);

      // nebbia della mappa: colore secondo la luce (rosata all'alba,
      // calda al tramonto, scura di notte); la nebbia vera è più fitta la mattina
      const morning = hr >= 4 && hr < 11 ? 1.25 : 1;
      const dense = weather === "nebbia" ? Math.min(1, morning * 0.85) : weather === "sereno" ? 0 : 0.5;
      const lv = Math.max(Math.min(1, weatherLevel * dense), mist * 0.35);
      const fogKey = lv > 0.03 ? `${preset}${Math.round(lv * 12)}` : "no";
      if (fogKey !== fogSet) {
        fogSet = fogKey;
        const COL = {
          night: ["#2b2f38", "#1b1e25"],
          dawn: ["#e3d3cc", "#cdbfc4"],
          dusk: ["#d9bfa6", "#b9a39a"],
          day: ["#d7dbe0", "#c3c8cf"],
        };
        const [c1, c2] = COL[preset] || COL.day;
        // colore del cielo sopra l'orizzonte: senza, con la visuale bassa
        // della prima persona sopra l'orizzonte restava una fascia nera
        const SKY = { night: "#0d1220", dawn: "#d9b2a6", dusk: "#c48d70", day: "#9fc4e4" };
        const sky = SKY[preset] || SKY.day;
        try {
          if (fogKey === "no") {
            // sereno: nebbia lontanissima, serve solo a dipingere il cielo
            map.setFog({ range: [8, 20], color: c1, "high-color": sky, "space-color": sky, "horizon-blend": 0.08, "star-intensity": preset === "night" ? 0.25 : 0 });
          } else {
            map.setFog({
              range: [0.3 + (1 - lv) * 2, 2.5 + (1 - lv) * 8],
              color: c1,
              "high-color": c2,
              "space-color": sky,
              "horizon-blend": 0.25 * lv + 0.05,
            });
          }
        } catch (e) {}
      }
      // Pioggia e neve di Mapbox (3.35.3); se non ci sono, disegno sopra la mappa.
      if (typeof map.setRain === "function") {
        const lv = Math.round(weatherLevel * 10) / 10;
        const key = weather + lv;
        if (key !== nativeKey) {
          nativeKey = key;
          try {
            map.setRain(weather === "pioggia" && lv > 0 ? { density: 0.65 * lv, intensity: lv } : null);
            map.setSnow(weather === "neve" && lv > 0 ? { density: 0.7 * lv, intensity: lv } : null);
          } catch (e) {}
        }
        g.clearRect(0, 0, canvas.width, canvas.height);
      } else {
        drawWeather(dt);
      }
    }

    function drawWeather(dt) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      g.clearRect(0, 0, w, h);
      if (weatherLevel < 0.02 || (weather !== "pioggia" && weather !== "neve")) return;
      const speed = car.speedKmh / 3.6;
      const n = Math.floor(drops.length * weatherLevel);
      if (weather === "pioggia") {
        g.strokeStyle = night ? "rgba(200,210,230,0.35)" : "rgba(120,135,160,0.45)";
        g.lineWidth = 1.2;
        g.beginPath();
        for (let i = 0; i < n; i++) {
          const d = drops[i];
          d.y += dt * (1.6 + d.z) ;
          d.x += dt * (0.05 + speed * 0.004) * (d.x - 0.5) * 4 + dt * wind.x * 0.02;
          if (d.y > 1 || d.x < 0 || d.x > 1) {
            d.y = Math.random() * -0.2;
            d.x = Math.random();
          }
          const len = 14 * d.z + speed * 0.4;
          // gocce inclinate dal vento (più storte con le raffiche)
          g.moveTo(d.x * w, d.y * h);
          g.lineTo(d.x * w - 2 + wind.x * 1.5, d.y * h + len);
        }
        g.stroke();
      } else {
        g.fillStyle = "rgba(255,255,255,0.85)";
        for (let i = 0; i < n; i++) {
          const d = drops[i];
          d.y += dt * (0.12 + d.z * 0.12);
          d.x += dt * (Math.sin((d.y + i) * 6) * 0.03 + (d.x - 0.5) * speed * 0.01 + wind.x * 0.012);
          if (d.y > 1 || d.x < 0 || d.x > 1) {
            d.y = Math.random() * -0.1;
            d.x = Math.random();
          }
          g.beginPath();
          g.arc(d.x * w, d.y * h, 1.2 + d.z * 2.2, 0, Math.PI * 2);
          g.fill();
        }
      }
    }

    // Fari: luce sulla strada davanti all'auto, solo col buio. Più chiara
    // vicino e sfumata lontano; dove un palazzo la ferma, si ferma anche lei
    // (e lì il gioco disegna la luce sul muro: headlightHits).
    let lightsAdded = false;
    let headlightHits = [];
    function rayHit(x0, y0, dx, dy, maxD) {
      let best = maxD;
      const bb = { minX: Math.min(x0, x0 + dx * maxD), minY: Math.min(y0, y0 + dy * maxD), maxX: Math.max(x0, x0 + dx * maxD), maxY: Math.max(y0, y0 + dy * maxD) };
      // anche muri e siepi fermano la luce (le recinzioni no: sono a giorno)
      const blockers = [];
      if (buildingsNear) for (const b of buildingsNear(bb)) blockers.push(b);
      for (const o of data.obstacles) {
        if (o.kind !== "muro" && o.kind !== "siepe") continue;
        const b = o.bbox;
        if (b.maxX < bb.minX || b.minX > bb.maxX || b.maxY < bb.minY || b.minY > bb.maxY) continue;
        blockers.push(o);
      }
      for (const b of blockers) {
        const r = b.ring;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const ex = r[i][0] - r[j][0];
          const ey = r[i][1] - r[j][1];
          const den = dx * ey - dy * ex;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((r[j][0] - x0) * ey - (r[j][1] - y0) * ex) / den;
          const u = ((r[j][0] - x0) * dy - (r[j][1] - y0) * dx) / den;
          if (t > 0 && t < best && u >= 0 && u <= 1) best = t;
        }
      }
      return best;
    }
    // Fari accesi anche di giorno in galleria e con nebbia o neve fitte.
    // Il fascio si ricalcola solo se l'auto si è mossa o girata (o ogni
    // 0,25 s): setData su ogni fotogramma costa.
    let lightPose = null;
    let lightAge = 0;
    let wasDark = null;
    function updateHeadlights(dt) {
      lightAge += dt || 0;
      const tunnelNow = !!nearestRoad(car.x, car.y, 6, (r) => r.structure === "tunnel");
      const thick = (weather === "nebbia" || weather === "neve") && weatherLevel > 0.6;
      const dark = preset === "night" || preset === "dusk" || tunnelNow || thick;
      if (wasDark !== null && dark !== wasDark) {
        // luci dell'auto accese o spente entrando e uscendo dal buio
        const c3 = getCar3d();
        if (c3) c3.setNight(dark);
      }
      const hdg = Math.atan2(car.getShape().fwd[0], car.getShape().fwd[1]);
      const still = lightPose && wasDark === dark && Math.hypot(car.x - lightPose[0], car.y - lightPose[1]) < 0.25 && Math.abs(hdg - lightPose[2]) < 0.015 && lightAge < 0.25;
      if (lightsAdded && still && !world.lightsOff) return;
      lightPose = [car.x, car.y, hdg];
      lightAge = 0;
      wasDark = dark;
      if (!lightsAdded) {
        if (!map.isStyleLoaded()) return;
        map.addSource(HEADLIGHT_SRC, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({
          id: HEADLIGHT_SRC,
          type: "fill",
          source: HEADLIGHT_SRC,
          slot: "middle",
          paint: { "fill-color": "#fff1c2", "fill-opacity": ["get", "o"], "fill-emissive-strength": 1 },
        });
        lightsAdded = true;
      }
      const src = map.getSource(HEADLIGHT_SRC);
      if (!src) return;
      if (!dark || world.lightsOff) {
        src.setData({ type: "FeatureCollection", features: [] });
        headlightHits = [];
        return;
      }
      const s = car.getShape();
      const fx = s.fwd[0];
      const fy = s.fwd[1];
      const rx = s.right[0];
      const ry = s.right[1];
      const bx = car.x + fx * car.halfLength;
      const by = car.y + fy * car.halfLength;
      const RAYS = 9;
      const SPREAD = 0.36;
      // con nebbia, neve o pioggia fitta il fascio arriva meno lontano
      const murk = weather === "sereno" ? mist * 0.3 : weatherLevel * (weather === "nebbia" ? 0.45 : 0.25);
      const MAXD = 34 * (1 - Math.min(0.5, murk));
      const ends = [];
      headlightHits = [];
      for (let i = 0; i < RAYS; i++) {
        const a = -SPREAD + (2 * SPREAD * i) / (RAYS - 1);
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const dx = fx * ca + rx * sa;
        const dy = fy * ca + ry * sa;
        const d = rayHit(bx, by, dx, dy, MAXD * (1 - 0.12 * Math.abs(a / SPREAD)));
        ends.push([dx, dy, d]);
        if (d < MAXD * 0.85) headlightHits.push({ x: bx + dx * d, y: by + dy * d, d, nx: -dx, ny: -dy });
      }
      const features = [];
      // nella foschia la luce si sparge: un po' più chiara vicino all'auto
      const scatter = 1 + Math.min(0.5, murk);
      for (const [frac, o0] of [[1, 0.09], [0.62, 0.1], [0.3, 0.12]]) {
        const o = o0 * (frac < 0.5 ? scatter : 1);
        const ring = [[bx - rx * 0.8, by - ry * 0.8], [bx + rx * 0.8, by + ry * 0.8]];
        for (let i = ends.length - 1; i >= 0; i--) {
          const [dx, dy, d] = ends[i];
          const dd = Math.min(d, MAXD * frac);
          ring.push([bx + dx * dd, by + dy * dd]);
        }
        const ll = ring.map(([x, y]) => origin.toLngLat(x, y));
        ll.push(ll[0]);
        features.push({ type: "Feature", properties: { o }, geometry: { type: "Polygon", coordinates: [ll] } });
      }
      src.setData({ type: "FeatureCollection", features });
    }

    // Quota del terreno (m) dalle curve di livello: la quota più alta la cui
    // area contiene il punto, più una parte dei 10 m successivi secondo la
    // distanza dalle due curve vicine. null se mancano i dati.
    function insideArea(c, x, y) {
      if (x < c.bbox.minX || x > c.bbox.maxX || y < c.bbox.minY || y > c.bbox.maxY) return false;
      if (!pointInPolygon(x, y, c.rings[0])) return false;
      for (let i = 1; i < c.rings.length; i++) if (pointInPolygon(x, y, c.rings[i])) return false;
      return true;
    }
    function distToLevel(ele, x, y) {
      let best = Infinity;
      for (const c of data.contours) {
        if (c.ele !== ele) continue;
        // area intera più lontana della distanza migliore: si salta
        const bb = c.bbox;
        const ox = x < bb.minX ? bb.minX - x : x > bb.maxX ? x - bb.maxX : 0;
        const oy = y < bb.minY ? bb.minY - y : y > bb.maxY ? y - bb.maxY : 0;
        if (ox > best || oy > best) continue;
        for (const [a, b] of c.segs) {
          if (Math.abs(a[0] - x) > 1500 && Math.abs(b[0] - x) > 1500) continue;
          const d = distToSegment(x, y, a[0], a[1], b[0], b[1]);
          if (d < best) best = d;
        }
      }
      return best;
    }
    // quote già calcolate, a celle di 4 m (si svuota a ogni nuova lettura)
    const elevCache = new Map();
    function elevation(x, y) {
      const key = `${Math.round(x / 4)},${Math.round(y / 4)}`;
      if (elevCache.has(key)) return elevCache.get(key);
      const v = elevationRaw(x, y);
      if (elevCache.size > 4000) elevCache.clear();
      elevCache.set(key, v);
      return v;
    }
    function elevationRaw(x, y) {
      let E = -Infinity;
      for (const c of data.contours) if (c.ele > E && insideArea(c, x, y)) E = c.ele;
      if (E === -Infinity) return null;
      const step = 10;
      const dDown = distToLevel(E, x, y);
      const dUp = distToLevel(E + step, x, y);
      if (!isFinite(dUp) || !isFinite(dDown)) return E + step / 2;
      if (dDown + dUp < 1e-6) return E; // sul bordo di due curve insieme: niente 0/0
      return E + (step * dDown) / (dDown + dUp);
    }

    const world = {
      data,
      surface: "asfalto",
      get night() {
        return night;
      },
      get weather() {
        return weatherLevel > 0.3 ? weather : "sereno";
      },
      // la luce si applica di nuovo al prossimo giro (cambio di impostazioni)
      applySettings() {
        preset = null;
        if (S.world.weather !== "variabile") {
          variableTimer = 0;
          pendingWeather = null;
        }
      },
      refresh,
      // Sotto una galleria i palazzi sopra non contano.
      inTunnel() {
        return !!nearestRoad(car.x, car.y, 6, (r) => r.structure === "tunnel");
      },
      onBridge() {
        return !!nearestRoad(car.x, car.y, 8, (r) => r.structure === "bridge");
      },
      nearestRoad,
      elevation,
      setBuildingsProvider(fn) {
        buildingsNear = fn;
      },
      get headlightHits() {
        return headlightHits;
      },
      lightsOff: false,
      // recinzione sfondata: non torna più per questa partita
      breakObstacle(o) {
        if (o.key) broken.add(o.key);
        const i = data.obstacles.indexOf(o);
        if (i >= 0) data.obstacles.splice(i, 1);
      },
      sun() {
        return sunPosition(hourNow(), origin.lat0 !== undefined ? origin.lat0 : 45.46, origin.lng0 !== undefined ? origin.lng0 : 9.19);
      },
      get preset() {
        return preset;
      },
      get weatherLevel() {
        return weatherLevel;
      },
      TERRAIN_SRC,
      update(dt) {
        updateLight(dt);
        updateWeather(dt);
        surfaceAge += dt;
        if (surfaceAge > 0.2) {
          surfaceAge = 0;
          updateSurface();
        }
        updateHeadlights(dt);
      },
      hour: hourNow,
      // Aggiunte 0.7 (facoltative): vento {x, y, gust}, strada bagnata e
      // neve a terra 0..1, foschia del mattino 0..1.
      get wind() {
        return wind;
      },
      get roadWet() {
        return roadWet;
      },
      get snowCover() {
        return snowCover;
      },
      get mist() {
        return mist;
      },
    };
    return world;
  }

  window.World = { create, pointInPolygon, distToSegment };
})();
