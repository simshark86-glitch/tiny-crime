// ============================================================================
// MONDO — ora del giorno (luce della mappa Standard: alba, giorno, tramonto,
// notte), meteo (pioggia e neve di Mapbox, verificate in mapbox-gl 3.35.3;
// se mancano si disegnano qui; nebbia con setFog), superficie sotto le ruote (asfalto, pavé delle zone pedonali, prato,
// sterrato), ostacoli in più dai dati della mappa (recinzioni, siepi, muri,
// acqua) e gallerie, fari sulla strada di notte.
// Dati: sorgente vettoriale mapbox-streets-v8 già caricata per i palazzi.
// ============================================================================

(function () {
  const SRC = "collision-buildings-src";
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

  function presetFor(hour) {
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

    const data = {
      obstacles: [], // {ring, bbox}: recinzioni, siepi, muri, acqua
      grass: [], // anelli di prato, parco, bosco
      roads: [], // {pts, cls, surface, structure}
      signals: [], // [x, y] semafori
      crossings: [], // [x, y] strisce pedonali
      rails: [], // {pts, type}
    };

    function thinQuad(ax, ay, bx, by, half) {
      const dx = bx - ax;
      const dy = by - ay;
      const l = Math.hypot(dx, dy) || 1;
      const nx = (-dy / l) * half;
      const ny = (dx / l) * half;
      return [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]];
    }

    // Rilegge i dati vicini all'auto (chiamata insieme alla cache dei palazzi).
    function refresh(radius) {
      if (!map.getSource(SRC)) return;
      const near = (x, y) => Math.abs(x - car.x) < radius && Math.abs(y - car.y) < radius;
      const CU = window.CollisionUtils;
      const obstacles = [];
      const grass = [];
      const roads = [];
      const signals = [];
      const crossings = [];
      const rails = [];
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
              obstacles.push({ ring, bbox: CU.bboxOf(ring), kind: cls });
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
            else roads.push({ pts, cls: p.class, type: p.type, surface: p.surface, structure: p.structure, oneway: p.oneway === "true" || p.oneway === true });
          }
        }
        feats = map.querySourceFeatures(SRC, { sourceLayer: "landuse" });
        for (const f of feats) {
          if (!["park", "grass", "wood", "agriculture", "pitch"].includes(f.properties.class)) continue;
          for (const r of ringsOf(f.geometry)) {
            const ring = r.map(([lng, lat]) => origin.toLocal(lng, lat));
            const bbox = CU.bboxOf(ring);
            if (CU.bboxIntersects(bbox, { minX: car.x - radius, minY: car.y - radius, maxX: car.x + radius, maxY: car.y + radius }, 0)) grass.push({ ring, bbox });
          }
        }
        feats = map.querySourceFeatures(SRC, { sourceLayer: "water" });
        for (const f of feats) {
          for (const r of ringsOf(f.geometry)) {
            const ring = r.map(([lng, lat]) => origin.toLocal(lng, lat));
            const bbox = CU.bboxOf(ring);
            if (CU.bboxIntersects(bbox, { minX: car.x - radius, minY: car.y - radius, maxX: car.x + radius, maxY: car.y + radius }, 0)) obstacles.push({ ring, bbox, kind: "acqua" });
          }
        }
      } catch (e) {
        return;
      }
      if (roads.length || obstacles.length) {
        Object.assign(data, { obstacles, grass, roads, signals: dedupe(signals), crossings, rails });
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
      if (!onRoad && data.grass.some((gr) => pointInPolygon(car.x, car.y, gr.ring))) {
        name = "prato";
        grip = 0.55;
        roll = 0.06 * car.mass * 9.81;
      } else if (onRoad && onRoad.surface === "unpaved") {
        name = "sterrato";
        grip = 0.7;
        roll = 0.03 * car.mass * 9.81;
      } else if (!onRoad && onFoot) {
        // zone pedonali: nel gioco sono lastricate (pavé)
        name = "pavé";
        grip = 0.9;
        roll = 0.01 * car.mass * 9.81;
      }
      const wet = weather === "pioggia" ? 0.8 : weather === "neve" ? 0.6 : 1;
      const k = 1 - (1 - wet) * weatherLevel;
      car.surfaceGrip = grip * k;
      car.surfaceRoll = roll;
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
      const p = presetFor(hourNow());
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
      if (chosen === "variabile") {
        variableTimer -= dt;
        if (variableTimer <= 0) {
          variableTimer = 150 + Math.random() * 200;
          const pick = ["sereno", "sereno", "pioggia", "nebbia", "neve"];
          weather = pick[Math.floor(Math.random() * pick.length)];
        }
      } else {
        weather = chosen;
      }
      const target = weather === "sereno" ? 0 : 1;
      weatherLevel += (target - weatherLevel) * Math.min(1, dt / 4);
      audio.setRain(weather === "pioggia" ? weatherLevel : 0);

      // nebbia della mappa
      const fogKey = weather === "nebbia" || weather === "pioggia" || weather === "neve" ? weather + Math.round(weatherLevel * 5) : "no";
      if (fogKey !== fogSet) {
        fogSet = fogKey;
        try {
          if (fogKey === "no") map.setFog(null);
          else {
            const dense = weather === "nebbia" ? 1 : 0.5;
            const lv = weatherLevel * dense;
            map.setFog({
              range: [0.3 + (1 - lv) * 2, 2.5 + (1 - lv) * 8],
              color: night ? "#2b2f38" : "#d7dbe0",
              "high-color": night ? "#1b1e25" : "#c3c8cf",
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
          d.x += dt * (0.05 + speed * 0.004) * (d.x - 0.5) * 4;
          if (d.y > 1 || d.x < 0 || d.x > 1) {
            d.y = Math.random() * -0.2;
            d.x = Math.random();
          }
          const len = 14 * d.z + speed * 0.4;
          g.moveTo(d.x * w, d.y * h);
          g.lineTo(d.x * w - 2, d.y * h + len);
        }
        g.stroke();
      } else {
        g.fillStyle = "rgba(255,255,255,0.85)";
        for (let i = 0; i < n; i++) {
          const d = drops[i];
          d.y += dt * (0.12 + d.z * 0.12);
          d.x += dt * (Math.sin((d.y + i) * 6) * 0.03 + (d.x - 0.5) * speed * 0.01);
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

    // Fari: un cono di luce sulla strada davanti all'auto, solo col buio.
    let lightsAdded = false;
    function updateHeadlights() {
      const dark = preset === "night" || preset === "dusk";
      if (!lightsAdded) {
        if (!map.isStyleLoaded()) return;
        map.addSource(HEADLIGHT_SRC, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({
          id: HEADLIGHT_SRC,
          type: "fill",
          source: HEADLIGHT_SRC,
          slot: "middle",
          paint: { "fill-color": "#fff1c2", "fill-opacity": 0.22, "fill-emissive-strength": 1 },
        });
        lightsAdded = true;
      }
      const src = map.getSource(HEADLIGHT_SRC);
      if (!src) return;
      if (!dark) {
        src.setData({ type: "FeatureCollection", features: [] });
        return;
      }
      const s = car.getShape();
      const fx = s.fwd[0];
      const fy = s.fwd[1];
      const rx = s.right[0];
      const ry = s.right[1];
      const bx = car.x + fx * car.halfLength;
      const by = car.y + fy * car.halfLength;
      const ring = [
        [bx - rx * 0.8, by - ry * 0.8],
        [bx + rx * 0.8, by + ry * 0.8],
        [bx + fx * 28 + rx * 7, by + fy * 28 + ry * 7],
        [bx + fx * 32, by + fy * 32],
        [bx + fx * 28 - rx * 7, by + fy * 28 - ry * 7],
      ].map(([x, y]) => origin.toLngLat(x, y));
      ring.push(ring[0]);
      src.setData({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } });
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
        if (S.world.weather !== "variabile") variableTimer = 0;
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
      update(dt) {
        updateLight(dt);
        updateWeather(dt);
        surfaceAge += dt;
        if (surfaceAge > 0.2) {
          surfaceAge = 0;
          updateSurface();
        }
        updateHeadlights();
      },
      hour: hourNow,
    };
    return world;
  }

  window.World = { create, pointInPolygon, distToSegment };
})();
