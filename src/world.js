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
// 0.8: cielo sereno che cambia colore grado per grado col sole (tramonti
// arancio e rosa, crepuscolo viola), stelle che compaiono piano, fulmini nei
// rovesci forti, pavé e prato bagnati più scivolosi, neve che resta ai bordi
// della carreggiata, ghiaccio nero sui ponti nelle notti d'inverno.
// 1.0: stagioni dal mese e dall'emisfero (il meteo "variabile" le segue:
// niente neve d'estate né vicino all'equatore), fulmini rari d'inverno,
// arcobaleno raro alla fine della pioggia col sole basso, nuvole che passano
// e fanno ombra (spinte dal vento), nebbia del brutto tempo grigia e legata
// all'altezza del sole, fase della luna (con la luna piena meno stelle),
// foschia del mattino secondo la stagione e più fitta vicino all'acqua, brina
// nelle mattine serene d'inverno, vento più forte sui ponti e fermo in
// galleria, fari che sul bagnato arrivano meno lontano.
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

  // Ora reale (0..24): quella dell'orologio del computer, ovunque si giochi.
  function realHour() {
    const d = new Date();
    return d.getHours() + d.getMinutes() / 60;
  }
  // Fuso del computer in ore (es. +1 d'inverno in Italia, +2 d'estate).
  function clockZone() {
    return -new Date().getTimezoneOffset() / 60;
  }

  // Altezza e direzione del sole (radianti): az da nord in senso orario.
  // Formula approssimata (declinazione e angolo orario): basta per ombre e
  // riflessi, non per l'astronomia. `zone`: fuso dell'ora data (ore); senza,
  // l'ora è già quella solare del posto (ora scelta o ciclo veloce).
  function sunPosition(hour, latDeg, lngDeg, zone) {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 0);
    const day = Math.floor((now - start) / 86400000);
    const rad = Math.PI / 180;
    const decl = 23.44 * rad * Math.sin(((2 * Math.PI) / 365) * (284 + day));
    // ora solare del posto in cui si guida: dall'ora del computer si passa
    // al tempo universale e poi alla longitudine vera
    const solar = typeof zone === "number" ? hour - zone + lngDeg / 15 : hour;
    const H = (solar - 12) * 15 * rad;
    const lat = latDeg * rad;
    const sinEl = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H);
    const el = Math.asin(Math.max(-1, Math.min(1, sinEl)));
    const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat)) + Math.PI;
    return { az, el };
  }

  // Luce della mappa dall'altezza del sole (segue le stagioni e il posto:
  // in Italia a dicembre fa buio verso le 17, a giugno dopo le 21). Sotto i -6° (fine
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

  // Colori del cielo sereno secondo l'altezza del sole in gradi: tappe
  // fisse e passaggio graduale tra l'una e l'altra. All'alba un po' più
  // rosato, al tramonto più arancio.
  const SKY_STEPS = [
    // [gradi, orizzonte, cielo alto, spazio, sfumatura]
    [-14, "#1b1e27", "#0b1020", "#070a16", 0.06],
    [-8, "#3a3552", "#17203c", "#0d1226", 0.08],
    [-4, "#b9707a", "#3c4878", "#1d2448", 0.12],
    [0, "#f09a62", "#6a7fb4", "#3f5490", 0.14],
    [5, "#f3c58e", "#8fb0d8", "#7fa3d0", 0.11],
    [14, "#dfe3e6", "#9fc4e4", "#9fc4e4", 0.08],
  ];
  function hexMix(a, b, t) {
    const pa = parseInt(a.slice(1), 16);
    const pb = parseInt(b.slice(1), 16);
    let out = 0;
    for (const sh of [16, 8, 0]) {
      const ca = (pa >> sh) & 255;
      const cb = (pb >> sh) & 255;
      out |= Math.round(ca + (cb - ca) * t) << sh;
    }
    return "#" + out.toString(16).padStart(6, "0");
  }
  function skyFor(deg, morning) {
    if (typeof deg !== "number" || !isFinite(deg)) return null;
    const S = SKY_STEPS;
    let i = 0;
    while (i < S.length - 2 && deg > S[i + 1][0]) i++;
    const t = Math.max(0, Math.min(1, (deg - S[i][0]) / (S[i + 1][0] - S[i][0])));
    let horizon = hexMix(S[i][1], S[i + 1][1], t);
    if (morning) horizon = hexMix(horizon, "#e6a6b0", deg > -6 && deg < 6 ? 0.3 : 0);
    return { horizon, high: hexMix(S[i][2], S[i + 1][2], t), space: hexMix(S[i][3], S[i + 1][3], t), blend: S[i][4] + (S[i + 1][4] - S[i][4]) * t };
  }

  // 1.0: stagione meteorologica dal mese del computer (dicembre-febbraio
  // inverno, ecc.), rovesciata nell'emisfero sud. Vicino all'equatore
  // (entro i tropici) "tropicale": niente neve.
  function seasonAt(latDeg) {
    const m = new Date().getMonth();
    const south = typeof latDeg === "number" && latDeg < 0;
    const mm = south ? (m + 6) % 12 : m;
    const s = mm === 11 || mm <= 1 ? "inverno" : mm <= 4 ? "primavera" : mm <= 7 ? "estate" : "autunno";
    return { name: s, tropical: typeof latDeg === "number" && Math.abs(latDeg) < 23.4, month: mm, day: new Date().getDate() };
  }

  // Pesi del meteo "variabile" per stagione (più sole d'estate, più pioggia
  // e nebbia in autunno e inverno); la neve solo d'inverno e solo lontano
  // dall'equatore (di più verso i poli). Sono pesi del gioco, non statistiche.
  function weatherWeights(latDeg) {
    const s = seasonAt(latDeg);
    const a = Math.abs(latDeg || 45);
    const W = {
      inverno: { sereno: 3, pioggia: 2, nebbia: 2, neve: a >= 40 ? 1.2 : a >= 30 ? 0.4 : 0 },
      primavera: { sereno: 3, pioggia: 2, nebbia: 0.5, neve: a >= 55 ? 0.3 : 0 },
      estate: { sereno: 5, pioggia: 1.5, nebbia: 0.2, neve: 0 },
      autunno: { sereno: 2.5, pioggia: 2.5, nebbia: 1.5, neve: a >= 50 ? 0.3 : 0 },
    }[s.name];
    if (s.tropical) W.neve = 0;
    return W;
  }

  // Fase della luna (0 nuova, 0,5 piena) dal mese sinodico medio di
  // 29,530589 giorni contato da una luna nuova nota (6 gennaio 2000, 18:14 UT).
  function moonPhase() {
    const days = (Date.now() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000;
    const p = (days / 29.530589) % 1;
    return p < 0 ? p + 1 : p;
  }

  // Rumore liscio (valori 0..1) per le nuvole: griglia con valori a caso
  // fissi e passaggio morbido tra un nodo e l'altro.
  function vnoise(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const h = (i, j) => {
      const s = Math.sin((xi + i) * 127.1 + (yi + j) * 311.7) * 43758.5453;
      return s - Math.floor(s);
    };
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = h(0, 0) + (h(1, 0) - h(0, 0)) * sx;
    const b = h(0, 1) + (h(1, 1) - h(0, 1)) * sx;
    return a + (b - a) * sy;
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
    let sunEl = undefined; // altezza del sole (radianti), aggiornata con la luce
    let tunnelNow = false; // galleria sotto l'auto, letta ogni 0,2 s
    let tunnelFor = 0; // da quanto (s) la strada sotto l'auto è una galleria
    // Fulmini nei temporali: lampo 0..1 e tempo al prossimo.
    let lightning = 0;
    let lightningT = 0;
    let lightningAt = 20 + Math.random() * 30;
    let lightningCount = 0;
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
    // 1.0: ponte sotto l'auto (letto con la superficie, ogni 0,2 s), acqua
    // vicina (fiumi, laghi: entro 200 m), nuvole, arcobaleno, brina, luna.
    let bridgeNow = false;
    let surfaceRead = false;
    let waterNear = 0;
    let cloudCover = 0;
    const cloudDrift = { x: Math.random() * 5000, y: Math.random() * 5000 };
    let cloudShade = 0;
    let cloudShadeAhead = 0;
    let rainRecent = Infinity; // secondi dall'ultima pioggia vera
    let rainbowRolled = true; // per ogni rovescio si tira a sorte una volta
    let rainbowT = 0;
    let rainbowDur = 0;
    let rainbow = 0;
    let frost = 0;
    let frostInit = false;
    const moon = { phase: 0, illum: 0, light: 0 };
    let moonAge = 99;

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
            else roads.push({ pts, cls: p.class, type: p.type, surface: p.surface, structure: p.structure, oneway: p.oneway === "true" || p.oneway === true, access: p.access, bbox: CU.bboxOf(pts) });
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
      // In galleria solo se la strada su cui si è (la più vicina, entro 4 m)
      // è una galleria e non c'è una strada in superficie a meno di 2,5 m, per
      // almeno mezzo secondo di fila. Prima bastava una galleria entro 6 m
      // (un sottopasso o la strada sotto un ponte): buio e fari si
      // accendevano di colpo e poi tornava giorno.
      const here = nearestRoad(car.x, car.y, 4, (r) => !["path", "footway", "steps", "corridor"].includes(r.cls));
      const surfaceNear = nearestRoad(car.x, car.y, 2.5, (r) => r.structure !== "tunnel" && !["path", "footway", "steps", "corridor"].includes(r.cls));
      const tunnelRaw = !!here && here.structure === "tunnel" && !surfaceNear;
      tunnelFor = tunnelRaw ? tunnelFor + 0.2 : 0;
      const tunnel = tunnelRaw && tunnelFor >= 0.6;
      tunnelNow = tunnel; // anche per i fari: niente ricerca a ogni fotogramma
      const bridge = !tunnel && !!nearestRoad(car.x, car.y, 8, (r) => r.structure === "bridge");
      bridgeNow = bridge;
      surfaceRead = true;
      // acqua entro 200 m (per la foschia del mattino): solo i bordi dei riquadri
      let wn = 0;
      for (const o of data.obstacles) {
        if (o.kind !== "acqua" || !o.bbox) continue;
        const b = o.bbox;
        const dx = car.x < b.minX ? b.minX - car.x : car.x > b.maxX ? car.x - b.maxX : 0;
        const dy = car.y < b.minY ? b.minY - car.y : car.y > b.maxY ? car.y - b.maxY : 0;
        const d = Math.hypot(dx, dy);
        if (d < 200) wn = Math.max(wn, 1 - d / 200);
      }
      waterNear = wn;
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
        // 0.8: il pavé bagnato scivola più dell'asfalto (pietre lisce),
        // prato e sterrato bagnati diventano fango
        const wetOnly = roadWet * (1 - snowCover);
        if (name === "pavé") k *= 1 - 0.15 * wetOnly;
        else if (name === "prato") k *= 1 - 0.2 * wetOnly;
        else if (name === "sterrato") k *= 1 - 0.12 * wetOnly;
        // 1.0: brina delle mattine serene d'inverno: l'erba gelata e le
        // pietre del pavé scivolano un po' di più (l'asfalto trafficato no)
        if (frost > 0.05) {
          if (name === "prato") k *= 1 - 0.15 * frost;
          else if (name === "pavé") k *= 1 - 0.06 * frost;
        }
        // 0.8: la neve resta di più ai bordi della carreggiata (le ruote
        // delle altre auto la tolgono al centro): verso il marciapiede si
        // scivola di più
        if (snowCover > 0.05 && onRoad) {
          const hwMap = window.Props && window.Props.HALF_WIDTH;
          const hw = (hwMap && hwMap[onRoad.cls]) || 4;
          let dc = Infinity;
          for (let i = 0; i < onRoad.pts.length - 1; i++) {
            const d = distToSegment(car.x, car.y, onRoad.pts[i][0], onRoad.pts[i][1], onRoad.pts[i + 1][0], onRoad.pts[i + 1][1]);
            if (d < dc) dc = d;
          }
          if (isFinite(dc)) {
            const edge = Math.max(0, Math.min(1, (dc - (hw - 1.6)) / 1.4));
            k *= 1 - 0.25 * edge * snowCover;
          }
        }
        if (name === "asfalto" && cold && (snowCover > 0.5 || (bridge && snowCover > 0.15))) {
          name = "ghiaccio";
          if (bridge) k = Math.min(k, 0.32);
        }
        // 0.8: ghiaccio nero sui ponti nelle notti d'inverno dopo la pioggia
        // (dicembre, gennaio, febbraio; il ponte si raffredda anche da sotto)
        const month = new Date().getMonth();
        const winter = month === 11 || month <= 1;
        if (name === "asfalto" && bridge && winter && (h < 7.5 || h >= 22) && roadWet > 0.35 && weather !== "pioggia") {
          name = "ghiaccio";
          k = Math.min(k, 0.5);
        }
      }
      const target = grip * Math.max(0.2, Math.min(1, k));
      surfaceTarget = target;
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
      return realHour();
    }

    function updateLight(dt) {
      if (S.world.timeMode === "ciclo") cycleHour = (cycleHour + dt / 60) % 24; // un'ora di gioco al minuto
      const hr = hourNow();
      let el;
      try {
        el = sunPosition(hr, origin.lat0, origin.lng0, S.world.timeMode === "scelta" || S.world.timeMode === "ciclo" ? undefined : clockZone()).el;
      } catch (e) {
        el = undefined;
      }
      sunEl = typeof el === "number" && isFinite(el) ? el : undefined;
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

    // 1.0: ombra delle nuvole in un punto (0 sole, 1 ombra): campo di rumore
    // nel piano delle ombre, spostato dal vento; più copertura, più ombra.
    function cloudShadeAt(x, y) {
      if (cloudCover < 0.02) return 0;
      const ux = x - cloudDrift.x;
      const uy = y - cloudDrift.y;
      const n = 0.65 * vnoise(ux / 420, uy / 420) + 0.35 * vnoise(ux / 170 + 7.3, uy / 170 + 1.1);
      const t = 1 - cloudCover;
      const s = Math.max(0, Math.min(1, (n - (t - 0.08)) / 0.16));
      return s * s * (3 - 2 * s);
    }

    // 1.0: nuvole, arcobaleno, brina e luna (chiamata dal meteo).
    function updateSky(dt, hr, season) {
      const deg = sunEl !== undefined ? (sunEl * 180) / Math.PI : null;
      // copertura: piena con pioggia e neve, alta con la nebbia; col sereno
      // qualche nuvola che va e viene (di più col meteo variabile)
      const wave = 0.5 + 0.5 * Math.sin(weatherClock / 140 + 0.6);
      const fair = S.world.weather === "variabile" ? 0.15 + 0.3 * wave : 0.03 + 0.17 * wave;
      const coverT = weather === "pioggia" || weather === "neve" ? fair + (1 - fair) * Math.min(1, weatherLevel * 1.4) : weather === "nebbia" ? Math.max(fair, 0.6 * weatherLevel) : fair;
      cloudCover += (coverT - cloudCover) * Math.min(1, dt / 30);
      if (!isFinite(cloudCover)) cloudCover = 0;
      // in quota le nuvole corrono più del vento a terra (niente raffiche)
      const aloft = 4 + 5 * (weather === "sereno" ? 0 : weatherLevel);
      cloudDrift.x += Math.sin(wind.dir) * aloft * dt;
      cloudDrift.y += Math.cos(wind.dir) * aloft * dt;
      if (!isFinite(cloudDrift.x) || !isFinite(cloudDrift.y)) cloudDrift.x = cloudDrift.y = 0;
      const sh = car.getShape ? car.getShape() : null;
      cloudShade = cloudShadeAt(car.x, car.y);
      cloudShadeAhead = sh ? cloudShadeAt(car.x + sh.fwd[0] * 120, car.y + sh.fwd[1] * 120) : cloudShade;

      // arcobaleno: alla fine di un rovescio, col sole tra 3° e 40° (sopra i
      // 42° l'arco sta tutto sotto l'orizzonte) e non coperto; una volta su tre
      const raining = weather === "pioggia" && weatherLevel > 0.35;
      if (raining) {
        rainRecent = 0;
        rainbowRolled = false;
      } else rainRecent += dt;
      const sunOk = deg !== null && deg > 3 && deg < 40;
      if (!rainbowRolled && !raining && rainRecent < 60 && sunOk) {
        rainbowRolled = true;
        if (Math.random() < 0.35) {
          rainbowDur = 100 + Math.random() * 60;
          rainbowT = rainbowDur;
        }
      }
      rainbowT = Math.max(0, rainbowT - dt);
      let rbT = 0;
      if (rainbowT > 0 && sunOk && !tunnelNow) {
        const env = Math.min(1, (rainbowDur - rainbowT) / 15, rainbowT / 30);
        // più vivo col sole basso, smorto se una nuvola copre il sole
        rbT = env * Math.min(1, (42 - deg) / 15) * (1 - 0.85 * cloudShade);
      }
      rainbow += (rbT - rainbow) * Math.min(1, dt * 0.8);
      if (!isFinite(rainbow)) rainbow = 0;

      // brina: notti e mattine serene d'inverno (il suolo si raffredda
      // irradiando verso il cielo sgombro), se ne va col sole sopra i 10°
      const clear = (weather === "sereno" || weatherLevel < 0.1) && cloudCover < 0.4;
      let frostT = 0;
      if (season.name === "inverno" && !season.tropical && clear) {
        frostT = deg !== null ? (deg < 0 ? 1 : Math.max(0, 1 - deg / 10)) : hr < 9 || hr > 18 ? 1 : 0;
      }
      if (!frostInit) {
        frostInit = true;
        frost = frostT;
      } else frost += (frostT - frost) * Math.min(1, dt / (frostT > frost ? 90 : 40));
      if (!isFinite(frost)) frost = 0;

      // luna: fase dal calendario; in cielo circa sei ore prima e dopo il suo
      // passaggio a sud, che ritarda di ~50 minuti al giorno (piena: a
      // mezzanotte; primo quarto: al tramonto). Approssimato.
      moonAge += dt;
      if (moonAge > 5) {
        moonAge = 0;
        const p = moonPhase();
        moon.phase = p;
        moon.illum = (1 - Math.cos(2 * Math.PI * p)) / 2;
        const real = S.world.timeMode !== "scelta" && S.world.timeMode !== "ciclo";
        const solar = ((real ? hr - clockZone() + origin.lng0 / 15 : hr) % 24 + 24) % 24;
        const transit = (12 + p * 24) % 24;
        let dh = Math.abs(solar - transit);
        if (dh > 12) dh = 24 - dh;
        const up = Math.max(0, Math.min(1, (6 - dh) / 1.5));
        const dark = deg === null ? (night ? 1 : 0) : Math.max(0, Math.min(1, (-2 - deg) / 6));
        const sky = weather === "sereno" ? 1 - 0.8 * cloudCover : 0.2;
        moon.light = moon.illum * up * dark * sky;
        if (!isFinite(moon.light)) moon.light = 0;
      }
    }

    function updateWeather(dt) {
      const chosen = S.world.weather;
      let next = chosen;
      if (chosen === "variabile") {
        variableTimer -= dt;
        if (variableTimer <= 0) {
          variableTimer = 150 + Math.random() * 200;
          // 1.0: scelta pesata secondo la stagione e il posto
          const Wt = weatherWeights(origin.lat0);
          let tot = 0;
          for (const k in Wt) tot += Wt[k];
          let r = Math.random() * tot;
          pendingWeather = "sereno";
          for (const k in Wt) {
            r -= Wt[k];
            if (r < 0) {
              pendingWeather = k;
              break;
            }
          }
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
      // 1.0: sui ponti (allo scoperto, in alto) il vento si sente di più,
      // in galleria quasi per niente
      const exposure = tunnelNow ? 0.15 : bridgeNow ? 1.35 : 1;
      const strength = (1.5 + 4 * bad + wind.gust * (3 + 6 * bad)) * exposure;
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
      // 1.0: più frequente in autunno e inverno, poca d'estate; più fitta
      // vicino a fiumi e laghi
      const season = seasonAt(origin.lat0);
      const seasonMist = { inverno: 1.1, primavera: 0.8, estate: 0.4, autunno: 1.2 }[season.name] || 1;
      const mistTarget = hr >= 5 && hr < 10 ? Math.min(1, Math.max(0, 1 - Math.abs(hr - 7) / 3) * (0.6 + 0.4 * roadWet) * seasonMist * (1 + 0.4 * waterNear)) : 0;
      mist += (mistTarget - mist) * Math.min(1, dt / 8);
      if (!isFinite(mist)) mist = 0;

      updateSky(dt, hr, season);

      // nebbia della mappa: colore secondo la luce (rosata all'alba,
      // calda al tramonto, scura di notte); la nebbia vera è più fitta la mattina
      const morning = hr >= 4 && hr < 11 ? 1.25 : 1;
      const dense = weather === "nebbia" ? Math.min(1, morning * 0.85) : weather === "sereno" ? 0 : 0.5;
      const lv = Math.max(Math.min(1, weatherLevel * dense), mist * 0.35);
      // col sereno la chiave segue l'altezza del sole grado per grado
      // (cielo che cambia colore con continuità) e la foschia (stelle)
      const deg = sunEl !== undefined ? Math.round((sunEl * 180) / Math.PI) : null;
      // Mapbox misura la nebbia in multipli della distanza dal punto guardato:
      // in prima persona quel punto è a ~14 m invece di ~60, e la stessa
      // nebbia sembrava 4-5 volte più fitta (palazzi spariti a 100 m).
      // world.fogScale lo compensa (lo imposta il gioco secondo la visuale),
      // fin dove Mapbox lo permette: la distanza massima è 20 volte quella
      // del punto guardato (in prima persona circa 280 m).
      const fk = world.fogScale || 1;
      const fogKey = (lv > 0.03 ? `${preset}${weather}${Math.round(lv * 12)}|${deg !== null ? Math.round(deg / 2) : ""}` : `no${preset}${deg}|${Math.round(mist * 5)}|${Math.round(moon.light * 5)}`) + `|${fk}`;
      if (fogKey !== fogSet) {
        fogSet = fogKey;
        const COL = {
          night: ["#2b2f38", "#1b1e25"],
          dawn: ["#e3d3cc", "#cdbfc4"],
          dusk: ["#d9bfa6", "#b9a39a"],
          day: ["#d7dbe0", "#c3c8cf"],
        };
        let [c1, c2] = COL[preset] || COL.day;
        // 1.0: col brutto tempo il colore segue l'altezza del sole grado per
        // grado e tende al grigio (piovoso scuro, neve chiara e fredda, nebbia
        // lattea): prima al tramonto la pioggia restava rosa-arancio
        const sb = deg !== null ? skyFor(deg, hr < 12) : null;
        if (sb && lv > 0.03) {
          const GREY = { pioggia: ["#7d848d", "#6c737c"], neve: ["#cfd6de", "#bcc4ce"], nebbia: ["#c8ccd0", "#b8bdc3"] }[weather] || ["#9aa0a8", "#8a9098"];
          const dayK = Math.max(0, Math.min(1, (deg + 6) / 12));
          const g1 = hexMix("#2b2f38", GREY[0], dayK);
          const g2 = hexMix("#1b1e25", GREY[1], dayK);
          const k = Math.min(0.9, 0.5 + 0.4 * lv);
          c1 = hexMix(sb.horizon, g1, k);
          c2 = hexMix(sb.high, g2, k);
        }
        // colore del cielo sopra l'orizzonte: senza, con la visuale bassa
        // della prima persona sopra l'orizzonte restava una fascia nera
        const SKY = { night: "#0d1220", dawn: "#d9b2a6", dusk: "#c48d70", day: "#9fc4e4" };
        const sky = SKY[preset] || SKY.day;
        try {
          if (lv <= 0.03) {
            // sereno: nebbia lontanissima, serve solo a dipingere il cielo.
            // 0.8: colori dall'altezza del sole (oro col sole basso, arancio
            // e rosa al tramonto, viola nel crepuscolo, blu notte) e stelle
            // che compaiono piano quando il cielo si scurisce (meno con la
            // foschia).
            const s = deg !== null ? skyFor(deg, hr < 12) : null;
            if (s) {
              // 1.0: la luna alta e piena schiarisce il cielo: meno stelle
              const stars = Math.max(0, Math.min(1, (-4 - deg) / 8)) * 0.35 * (1 - Math.min(0.8, mist)) * (1 - 0.55 * moon.light);
              map.setFog({ range: fk > 1 ? [14, 20] : [8, 20], color: s.horizon, "high-color": s.high, "space-color": s.space, "horizon-blend": s.blend, "star-intensity": Number(stars.toFixed(3)) });
            } else {
              map.setFog({ range: fk > 1 ? [14, 20] : [8, 20], color: c1, "high-color": sky, "space-color": sky, "horizon-blend": 0.08, "star-intensity": preset === "night" ? 0.25 : 0 });
            }
          } else {
            map.setFog({
              // Mapbox accetta al massimo 20 (verificato: oltre dà errore e la
              // nebbia non cambia)
              range: [Math.min(19, (0.3 + (1 - lv) * 2) * fk), Math.min(20, (2.5 + (1 - lv) * 8) * fk)],
              color: c1,
              "high-color": c2,
              "space-color": sky,
              "horizon-blend": 0.25 * lv + 0.05,
            });
          }
        } catch (e) {}
      }
      // 0.8: fulmini nei rovesci forti (pioggia oltre il 70%, nel picco
      // dell'intensità): un lampo doppio ogni 15-50 s. Lo schermo lo
      // disegna fx2d leggendo world.lightning.
      lightningT = Math.max(0, lightningT - dt);
      // 1.0: d'inverno i temporali sono rari (servono rovesci più forti e i
      // lampi sono molto più radi), d'estate più frequenti
      const sName = season.name;
      const storm = weather === "pioggia" && weatherLevel > (sName === "inverno" ? 0.85 : 0.7) && intensity > (sName === "inverno" ? 0.9 : 0.82);
      if (storm) {
        lightningAt -= dt;
        if (lightningAt <= 0) {
          lightningAt = (15 + Math.random() * 35) * (sName === "inverno" ? 3 : sName === "estate" ? 0.7 : 1);
          lightningT = 0.45;
          lightningCount++;
        }
      } else lightningAt = Math.max(lightningAt, 8);
      // due bagliori: 0,45-0,35 s e 0,25-0,05 s
      lightning = lightningT > 0.35 ? 1 : lightningT > 0.25 ? 0.15 : lightningT > 0.05 ? 0.75 * (lightningT / 0.25) : 0;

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
    // Fascio dei fari a terra: tre poligoni (metri locali) che il gioco disegna
    // nella scena 3D insieme all'auto. Prima era uno strato della mappa
    // aggiornato con setData: Mapbox lo elabora in differita e a velocità il
    // fascio restava indietro e di lato rispetto all'auto.
    let headlightRings = [];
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
      // galleria: letta da updateSurface ogni 0,2 s (prima a ogni fotogramma)
      const thick = (weather === "nebbia" || weather === "neve") && weatherLevel > 0.6;
      const dark = preset === "night" || preset === "dusk" || tunnelNow || thick;
      if (wasDark !== null && dark !== wasDark) {
        // luci dell'auto accese o spente entrando e uscendo dal buio
        const c3 = getCar3d();
        if (c3) c3.setNight(dark);
      }
      const hdg = Math.atan2(car.getShape().fwd[0], car.getShape().fwd[1]);
      const still = lightPose && wasDark === dark && Math.hypot(car.x - lightPose[0], car.y - lightPose[1]) < 0.25 && Math.abs(hdg - lightPose[2]) < 0.015 && lightAge < 0.25;
      if (still && !world.lightsOff && headlightRings.length) return;
      lightPose = [car.x, car.y, hdg];
      lightAge = 0;
      wasDark = dark;
      if (!dark || world.lightsOff) {
        headlightRings = [];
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
      const rings = [];
      // nella foschia la luce si sparge: un po' più chiara vicino all'auto
      const scatter = 1 + Math.min(0.5, murk);
      // 1.0: l'asfalto bagnato rimanda la luce in avanti come uno specchio
      // invece di spargerla: il fascio lontano si vede meno; la neve a
      // terra invece schiarisce tutto
      const wetOnly = tunnelNow ? 0 : roadWet * (1 - snowCover);
      const snowLift = tunnelNow ? 1 : 1 + 0.4 * snowCover;
      for (const [frac, o0] of [[1, 0.09], [0.62, 0.1], [0.3, 0.12]]) {
        const wetK = frac > 0.9 ? 1 - 0.35 * wetOnly : frac > 0.5 ? 1 - 0.2 * wetOnly : 1;
        const o = o0 * (frac < 0.5 ? scatter : 1) * wetK * snowLift;
        const ring = [[bx - rx * 0.8, by - ry * 0.8], [bx + rx * 0.8, by + ry * 0.8]];
        for (let i = ends.length - 1; i >= 0; i--) {
          const [dx, dy, d] = ends[i];
          const dd = Math.min(d, MAXD * frac);
          ring.push([bx + dx * dd, by + dy * dd]);
        }
        rings.push({ ring, o, cx: bx, cy: by });
      }
      headlightRings = rings;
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

    // 1.1.0: macchie d'olio sulla carreggiata ({x, y, r}), messe da traffic.js
    // dopo un incidente forte o sotto un'auto in panne: ci si scivola sopra.
    const oilSpots = [];
    let oilNow = false;
    let surfaceTarget = 1; // presa della superficie senza olio (da updateSurface)
    function oilGrip() {
      oilNow = false;
      if (!oilSpots.length) return;
      for (const o of oilSpots) {
        if (Math.abs(o.x - car.x) > o.r || Math.abs(o.y - car.y) > o.r) continue;
        if (Math.hypot(o.x - car.x, o.y - car.y) < o.r * 0.9) oilNow = true;
      }
      if (!oilNow) return;
      // presa a meno della metà, subito; torna piano (updateSurface) dopo la macchia
      const g = Math.max(0.2, surfaceTarget * 0.45);
      if (car.surfaceGrip > g) car.surfaceGrip = g;
      gripNow = Math.min(gripNow, car.surfaceGrip);
    }

    const world = {
      data,
      surface: "asfalto",
      oilSpots,
      get onOil() {
        return oilNow;
      },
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
        return tunnelNow; // stessa regola dei fari (vedi updateSurface)
      },
      // 1.0: letto con la superficie ogni 0,2 s (stessa regola), niente
      // ricerca tra le strade a ogni chiamata
      onBridge() {
        if (!surfaceRead) return !!nearestRoad(car.x, car.y, 8, (r) => r.structure === "bridge"); // prima lettura
        return bridgeNow;
      },
      nearestRoad,
      elevation,
      setBuildingsProvider(fn) {
        buildingsNear = fn;
      },
      get headlightRings() {
        return headlightRings;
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
        return sunPosition(hourNow(), origin.lat0, origin.lng0, S.world.timeMode === "scelta" || S.world.timeMode === "ciclo" ? undefined : clockZone());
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
        oilGrip();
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
      // Aggiunte 0.8 (facoltative): lampo dei fulmini 0..1 e quanti finora
      // (per un tuono, se il gioco lo vuole), altezza del sole in radianti.
      get lightning() {
        return lightning;
      },
      get lightningCount() {
        return lightningCount;
      },
      get sunElevation() {
        return sunEl;
      },
      // Aggiunte 1.0 (facoltative): stagione {name, tropical, month, day},
      // nuvole (copertura 0..1, ombra sull'auto e 120 m avanti), arcobaleno
      // 0..1, brina 0..1, luna {phase, illum, light}, acqua vicina 0..1.
      get season() {
        return seasonAt(origin.lat0);
      },
      get clouds() {
        return cloudCover;
      },
      get cloudShade() {
        return cloudShade;
      },
      get cloudShadeAhead() {
        return cloudShadeAhead;
      },
      cloudShadeAt,
      get rainbow() {
        return rainbow;
      },
      get frost() {
        return frost;
      },
      get moon() {
        return moon;
      },
      get moonLight() {
        return moon.light;
      },
      get waterNear() {
        return waterNear;
      },
    };
    // il mondo attuale, per chi non lo riceve (finestre, effetti sullo schermo)
    if (window.World) window.World.current = world;
    return world;
  }

  window.World = { create, pointInPolygon, distToSegment };
})();
