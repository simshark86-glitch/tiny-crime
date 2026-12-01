// ============================================================================
// GIOCO — collega fisica auto, collisioni con gli edifici e telecamera alla
// mappa Mapbox. Tre visuali, si cambiano col tasto C:
//  - terza persona: telecamera dietro l'auto, gira con lei (destra = destra)
//  - prima persona: dal posto di guida, guardando la strada
//  - dall'alto: sempre orientata a nord
// ============================================================================

(function () {
  const cfg = window.GAME_CONFIG;
  // Punto di partenza scelto (ricerca "Porta l'auto qui" in un'altra città)
  const startPref = window.GameSettings.settings.start;
  if (startPref && isFinite(startPref.lng) && isFinite(startPref.lat)) {
    cfg.START_LNG = startPref.lng;
    cfg.START_LAT = startPref.lat;
    cfg.START_HEADING_DEG = startPref.heading || 0;
  }

  const statusEl = document.getElementById("status");
  const hudSpeed = document.getElementById("hud-speed");
  const hudGear = document.getElementById("hud-gear");
  const hudView = document.getElementById("hud-view");
  const crashFlash = document.getElementById("crash-flash");

  if (!cfg.MAPBOX_TOKEN || cfg.MAPBOX_TOKEN.indexOf("INSERISCI") === 0) {
    statusEl.textContent =
      "Manca il token Mapbox: copia src/token.example.js in src/token.js e scrivici il tuo token pubblico (pk.xxxx), poi ricarica la pagina. Con Docker: variabile MAPBOX_TOKEN nel file .env.";
    statusEl.style.display = "block";
    return;
  }

  mapboxgl.accessToken = cfg.MAPBOX_TOKEN;

  const map = new mapboxgl.Map({
    container: "map",
    style: cfg.MAP_STYLE,
    center: [cfg.START_LNG, cfg.START_LAT],
    zoom: cfg.THIRD_ZOOM,
    pitch: cfg.THIRD_PITCH,
    bearing: cfg.START_HEADING_DEG,
    maxZoom: 24,
    antialias: true,
    attributionControl: true,
    interactive: false, // la mappa si controlla solo guidando
  });

  const origin = new GeoOrigin(cfg.START_LNG, cfg.START_LAT);
  const car = new CarPhysics(0, 0, cfg.START_HEADING_DEG);
  let car3d = null;
  const hoodView = window.Cockpit.create();
  const speedBlur = document.getElementById("speed-blur");

  const START_STATE = { x: 0, y: 0, headingDeg: cfg.START_HEADING_DEG };

  function respawn() {
    car.x = START_STATE.x;
    car.y = START_STATE.y;
    car.theta = (START_STATE.headingDeg * Math.PI) / 180;
    car.u = 0;
    car.v = 0;
    car.r = 0;
    car.steer = 0;
    car.drift = 0;
    car.gear = 1;
    car.rpm = car.idleRpm;
    car.wheelSpin = 0;
    skidActive = null;
    carAudio.playStarter();
    if (car3d) car3d.repair();
    indicator = 0;
    camHeading = START_STATE.headingDeg;
    buildingCache = [];
    buildingGrid = new Map();
    cacheAge = Infinity;
  }

  // --- Sorgente dati indipendente per le collisioni -------------------------
  // Lo stile "Standard" disegna gli edifici 3D per conto suo. Qui si aggiunge
  // una sorgente vettoriale a parte, con un layer invisibile, solo perché la
  // mappa ne carichi i dati: le sagome degli edifici si leggono da lì per la
  // fisica, indipendentemente da dove guarda la telecamera.
  const COLLIDE_SOURCE = "collision-buildings-src";
  const COLLIDE_LAYER = "collision-buildings";

  map.on("load", () => {
    try {
      map.addSource(COLLIDE_SOURCE, {
        type: "vector",
        url: "mapbox://mapbox.mapbox-streets-v8",
      });
      map.addLayer({
        id: COLLIDE_LAYER,
        type: "fill-extrusion",
        source: COLLIDE_SOURCE,
        "source-layer": "building",
        minzoom: 13,
        paint: {
          "fill-extrusion-opacity": 0,
          "fill-extrusion-height": ["coalesce", ["get", "height"], 6],
        },
      });
    } catch (err) {
      console.error("Impossibile preparare il layer di collisione:", err);
    }
    map.addSource(SKID_SOURCE, { type: "geojson", data: skidGeoJSON() });
    map.addLayer({
      id: SKID_SOURCE,
      type: "line",
      source: SKID_SOURCE,
      slot: "middle",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#1d1d1f",
        "line-opacity": ["interpolate", ["linear"], ["get", "age"], 0, 0.55, 30, 0.4, SKID_FADE_S, 0],
        "line-emissive-strength": 1,
        // circa 30 cm di gomma sull'asfalto, alle visuali di guida
        "line-width": ["interpolate", ["exponential", 2], ["zoom"], 16, 0.4, 20, 4.5, 22, 18],
      },
    });
    // Facciate dettagliate e alberi 3D della mappa Standard (mapbox-gl 3.35.3)
    try {
      map.setConfigProperty("basemap", "show3dFacades", true);
      map.setConfigProperty("basemap", "show3dTrees", true);
    } catch (e) {}
    car3d = window.Car3D.attach(map, cfg.START_LNG, cfg.START_LAT);
    car3d.setLook(look);
    applyView();
  });

  // --- Segni delle gomme ---------------------------------------------------
  // Quando l'auto scivola (derapata, freno a mano) le ruote posteriori
  // lasciano due righe scure sull'asfalto. Si tengono gli ultimi ~3000 punti.
  const SKID_SOURCE = "skid-marks";
  const SKID_MAX_POINTS = 3000;
  const skidLines = [];
  let skidActive = null;
  let skidPoints = 0;
  let skidSampleAge = 0;
  let skidFlushAge = 0;
  let skidDirty = false;

  // Ogni riga ricorda quando è nata: sbiadisce in un minuto e mezzo e poi sparisce.
  const SKID_FADE_S = 90;
  let skidClock = 0;

  function skidGeoJSON() {
    return {
      type: "FeatureCollection",
      features: skidLines
        .filter((l) => l.length > 1)
        .map((l) => ({
          type: "Feature",
          properties: { age: skidClock - l.born },
          geometry: { type: "LineString", coordinates: l },
        })),
    };
  }

  function updateSkidMarks(dt) {
    skidSampleAge += dt;
    skidFlushAge += dt;
    skidClock += dt;
    // righe troppo vecchie: via
    while (skidLines.length && skidClock - skidLines[0].born > SKID_FADE_S && skidLines[0] !== skidActive?.left && skidLines[0] !== skidActive?.right) {
      skidPoints -= skidLines.shift().length;
      skidDirty = true;
    }
    const sliding =
      car.speedKmh > 12 && (Math.abs(car.slipAngleDeg) > 9 || (car.handbrake && car.speedKmh > 15));
    if (!sliding) {
      skidActive = null;
    } else if (skidSampleAge >= 0.05) {
      skidSampleAge = 0;
      if (!skidActive) {
        skidActive = { left: [], right: [] };
        skidActive.left.born = skidActive.right.born = skidClock;
        skidLines.push(skidActive.left, skidActive.right);
      }
      const s = car.getShape();
      const rx = car.x - s.fwd[0] * 1.28;
      const ry = car.y - s.fwd[1] * 1.28;
      skidActive.left.push(origin.toLngLat(rx - s.right[0] * 0.78, ry - s.right[1] * 0.78));
      skidActive.right.push(origin.toLngLat(rx + s.right[0] * 0.78, ry + s.right[1] * 0.78));
      skidPoints += 2;
      while (skidPoints > SKID_MAX_POINTS && skidLines.length > 2) {
        skidPoints -= skidLines.shift().length;
      }
      skidDirty = true;
    }
    // le età servono anche a far sbiadire le righe ferme: ogni 2 s si ridisegna
    if (skidLines.length && skidFlushAge >= 2) skidDirty = true;
    if (skidDirty && skidFlushAge >= 0.1) {
      skidFlushAge = 0;
      skidDirty = false;
      const src = map.getSource(SKID_SOURCE);
      if (src) src.setData(skidGeoJSON());
    }
  }

  // --- Input --------------------------------------------------------------
  const GAME_KEYS = new Set([
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
    "KeyW",
    "KeyA",
    "KeyS",
    "KeyD",
    "Space",
    "KeyR",
    "KeyC",
    "KeyM",
    "KeyN",
    "KeyX",
    "KeyZ",
    "KeyG",
    "KeyH",
    "KeyQ",
    "KeyE",
    "KeyP",
    "KeyF",
  ]);

  const keys = {};
  const carAudio = new window.CarAudio();
  // Impostazioni salvate nel browser (settings.js)
  const SET = window.GameSettings.settings;
  const STATS = window.GameSettings.stats;
  const btnAudio = document.getElementById("btn-audio");
  const btnAudioLabel = document.getElementById("btn-audio-label");
  function showAudioState() {
    btnAudio.setAttribute("aria-pressed", carAudio.enabled ? "true" : "false");
    btnAudioLabel.textContent = carAudio.enabled ? "Audio acceso" : "Audio spento";
  }
  function applyAudioSettings() {
    carAudio.setVolumes(SET.audio);
    if (carAudio.enabled !== SET.audio.enabled) carAudio.setEnabled(SET.audio.enabled);
    showAudioState();
  }
  function toggleAudio() {
    SET.audio.enabled = !SET.audio.enabled;
    window.GameSettings.save();
    applyAudioSettings();
  }
  carAudio.enabled = SET.audio.enabled;
  carAudio.volumes = Object.assign({}, SET.audio);
  showAudioState();
  btnAudio.addEventListener("click", () => {
    toggleAudio();
    btnAudio.blur(); // lo Spazio deve restare freno a mano, non ripremere il pulsante
  });
  // Il browser accende l'audio solo dopo un gesto: si parte al primo tasto.
  window.addEventListener("pointerdown", (e) => {
    if (e.target.closest && e.target.closest("#btn-audio")) return;
    carAudio.start();
  });
  document.addEventListener("visibilitychange", () => {
    carAudio.setPaused(document.hidden || mapMode || paused);
  });
  window.addEventListener("keydown", (e) => {
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    carAudio.start();
    if (e.repeat) return;
    keys[e.code] = true;
    if (e.code === "KeyN") toggleAudio();
    if ((e.code === "KeyP" || e.code === "Escape") && !mapMode) {
      openMenu();
      return;
    }
    if (e.code === "KeyM") toggleMapMode();
    if (e.code === "Escape" && mapMode) toggleMapMode();
    if (mapMode) return; // in mappa i tasti di guida non fanno nulla
    if (e.code === "KeyR") respawn();
    if (e.code === "KeyC") nextView();
    if (e.code === "KeyH") carAudio.setHorn(true);
    if (e.code === "KeyF" && missions.active) missions.abort(false);
    if (e.code === "KeyQ" || e.code === "KeyE") {
      const dir = e.code === "KeyQ" ? -1 : 1;
      const other = keys[e.code === "KeyQ" ? "KeyE" : "KeyQ"];
      indicator = other ? 2 : indicator === dir ? 0 : dir; // Q+E insieme = quattro frecce
      indicatorArmed = false;
    }
    if (e.code === "KeyG") {
      car.assists.manual = !car.assists.manual;
      flashMessage(car.assists.manual ? "Cambio manuale (X su, Z giù)" : "Cambio automatico");
    }
    if (car.assists.manual && e.code === "KeyX") car.shiftUp();
    if (car.assists.manual && e.code === "KeyZ") car.shiftDown();
  });
  window.addEventListener("keyup", (e) => {
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    keys[e.code] = false;
    if (e.code === "KeyH") carAudio.setHorn(false);
  });
  // Se la finestra perde il focus (alt-tab ecc.) rilascia tutti i tasti,
  // altrimenti l'auto potrebbe restare "incollata" con l'acceleratore giù.
  window.addEventListener("blur", () => {
    for (const k of Object.keys(keys)) keys[k] = false;
    carAudio.setHorn(false);
  });

  // Scritta temporanea in alto (al posto del nome della visuale).
  let flashMessageTimer = null;
  function flashMessage(text) {
    hudView.textContent = text;
    if (flashMessageTimer) clearTimeout(flashMessageTimer);
    flashMessageTimer = setTimeout(() => {
      flashMessageTimer = null;
      if (!mapMode) hudView.textContent = VIEW_LABELS[view];
    }, 1800);
  }

  function readInput() {
    const left = keys["ArrowLeft"] || keys["KeyA"];
    const right = keys["ArrowRight"] || keys["KeyD"];
    const up = keys["ArrowUp"] || keys["KeyW"];
    const down = keys["ArrowDown"] || keys["KeyS"];
    const handbrake = !!keys["Space"];

    let steer = 0;
    if (left) steer -= 1;
    if (right) steer += 1;

    let throttle = 0;
    let brake = 0;
    if (up) throttle = 1;
    if (down) {
      if (car.u > 0.5) {
        brake = 1;
      } else {
        throttle = -0.6; // retromarcia
      }
    }

    return extraControls.merge({ throttle, brake, steer, handbrake }, car.u);
  }

  // Joystick, volante e comandi sullo schermo
  const extraControls = window.ExtraControls.create({
    nextView: () => !mapMode && !paused && nextView(),
    map: () => !paused && toggleMapMode(),
    pause: () => (paused ? null : openMenu()),
    horn: (on) => carAudio.setHorn(on),
    shiftUp: () => car.assists.manual && car.shiftUp(),
    shiftDown: () => car.assists.manual && car.shiftDown(),
    gesture: () => carAudio.start(),
  });

  // --- Visuali --------------------------------------------------------------
  const VIEWS = ["terza", "prima", "muso", "elicottero", "cinema", "alto"];
  const VIEW_LABELS = {
    terza: "Terza persona",
    prima: "Prima persona",
    muso: "Sul muso",
    elicottero: "Elicottero",
    cinema: "Cinematografica",
    alto: "Dall'alto",
  };
  let view = VIEWS.includes(cfg.CAMERA_DEFAULT) ? cfg.CAMERA_DEFAULT : "terza";
  let camHeading = cfg.START_HEADING_DEG;

  function nextView() {
    view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length];
    applyView();
  }

  function applyView() {
    hudView.textContent = VIEW_LABELS[view];
    carAudio.setInterior(view === "prima");
    // In prima persona l'auto esterna sparisce e compare il cofano visto da dentro.
    if (car3d) car3d.setVisible(view !== "prima" && view !== "muso");
    cinemaSpot = null;
    heliPos = null;
    hoodView.setVisible(view === "prima");
  }

  // Campo visivo verticale della mappa. Mapbox non lo espone con un metodo
  // pubblico: in mapbox-gl 3.7.0 e 3.35.3 (versione fissata in index.html) si
  // legge da transform.fovY, verificato nel browser (43,08° in una finestra 766×907).
  function mapFovYDeg() {
    const f = map.transform && map.transform.fovY;
    return typeof f === "number" ? (f * 180) / Math.PI : 43;
  }

  // Campo visivo che si allarga con la velocità. Mapbox non ha un metodo
  // pubblico: in mapbox-gl 3.35.3 si imposta transform.fov (verificato nel
  // browser: da 43° a 69° di campo verticale portandolo a 70).
  let baseFov = null;
  function updateFov(dt) {
    const tr = map.transform;
    if (!tr || typeof tr.fov !== "number") return;
    if (baseFov === null) baseFov = tr.fov;
    const fast = view === "terza" || view === "prima" || view === "muso" ? Math.max(0, Math.min(1, (car.speedKmh - 40) / 160)) : 0;
    const target = baseFov + fast * 16;
    const next = tr.fov + (target - tr.fov) * Math.min(1, 3 * dt);
    if (Math.abs(next - tr.fov) > 0.01) tr.fov = next;
  }

  // Inquadratura cinematografica: punti fissi a lato della strada davanti
  // all'auto; quando l'auto è passata oltre se ne sceglie uno nuovo.
  let cinemaSpot = null;
  let heliPos = null;

  function updateCamera(dt) {
    updateFov(dt);
    // La telecamera insegue la direzione dell'auto con un leggero ritardo:
    // in curva si vede l'auto girare, e dopo un urto la vista non frusta.
    // In terza persona guarda in parte dove l'auto sta andando davvero: in
    // derapata si vede l'auto di traverso invece di restarle incollati dietro.
    const target = view === "terza" ? car.headingDeg + 0.5 * car.slipAngleDeg : car.headingDeg;
    const diff = ((target - camHeading + 540) % 360) - 180;
    const rate = view === "prima" || view === "muso" ? 14 : view === "elicottero" ? 1.5 : 5;
    camHeading = (camHeading + diff * Math.min(1, rate * dt) + 360) % 360;
    const h = (camHeading * Math.PI) / 180;
    const fwdX = Math.sin(h);
    const fwdY = Math.cos(h);

    if (view === "terza") {
      const ahead = cfg.THIRD_AHEAD_M;
      map.jumpTo({
        center: origin.toLngLat(car.x + fwdX * ahead, car.y + fwdY * ahead),
        bearing: camHeading,
        zoom: cfg.THIRD_ZOOM,
        pitch: cfg.THIRD_PITCH,
      });
    } else if (view === "prima" || view === "muso") {
      // Sul muso: davanti al paraurti, senza abitacolo. Mapbox non scende
      // sotto ~4,45 m (verificato anche in 3.35.3): più in basso non si può.
      const fwd = view === "muso" ? car.halfLength + 0.5 : 0.3;
      const look = cfg.FIRST_LOOK_AHEAD_M;
      const cam = map.getFreeCameraOptions();
      cam.position = mapboxgl.MercatorCoordinate.fromLngLat(
        origin.toLngLat(car.x + fwdX * fwd, car.y + fwdY * fwd),
        cfg.FIRST_EYE_M
      );
      cam.lookAtPoint(origin.toLngLat(car.x + fwdX * (look + fwd), car.y + fwdY * (look + fwd)));
      map.setFreeCameraOptions(cam);
      if (view === "prima") hoodView.render(mapFovYDeg(), 90 - map.getPitch(), car, dt);
    } else if (view === "elicottero") {
      // dall'alto e lontano, segue l'auto con calma
      const want = [car.x - fwdX * 60, car.y - fwdY * 60];
      if (!heliPos) heliPos = want.slice();
      heliPos[0] += (want[0] - heliPos[0]) * Math.min(1, 1.2 * dt);
      heliPos[1] += (want[1] - heliPos[1]) * Math.min(1, 1.2 * dt);
      const cam = map.getFreeCameraOptions();
      cam.position = mapboxgl.MercatorCoordinate.fromLngLat(origin.toLngLat(heliPos[0], heliPos[1]), 70);
      cam.lookAtPoint(origin.toLngLat(car.x, car.y));
      map.setFreeCameraOptions(cam);
    } else if (view === "cinema") {
      const s = car.getShape();
      const passed = cinemaSpot && (cinemaSpot.x - car.x) * s.fwd[0] + (cinemaSpot.y - car.y) * s.fwd[1] < -35;
      if (!cinemaSpot || passed || Math.hypot(cinemaSpot.x - car.x, cinemaSpot.y - car.y) > 140) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const ahead = 30 + Math.random() * 30 + car.speedKmh * 0.4;
        cinemaSpot = {
          x: car.x + s.fwd[0] * ahead + s.right[0] * side * (8 + Math.random() * 10),
          y: car.y + s.fwd[1] * ahead + s.right[1] * side * (8 + Math.random() * 10),
          h: 5 + Math.random() * 10,
        };
      }
      const cam = map.getFreeCameraOptions();
      cam.position = mapboxgl.MercatorCoordinate.fromLngLat(origin.toLngLat(cinemaSpot.x, cinemaSpot.y), cinemaSpot.h);
      cam.lookAtPoint(origin.toLngLat(car.x, car.y));
      map.setFreeCameraOptions(cam);
    } else {
      map.jumpTo({
        center: origin.toLngLat(car.x, car.y),
        bearing: 0,
        zoom: cfg.ZOOM,
        pitch: cfg.PITCH,
      });
    }
  }

  // --- Collisioni con gli edifici ------------------------------------------
  // Le sagome si leggono dai dati caricati della mappa (non da ciò che è
  // disegnato a schermo), così funzionano in ogni visuale. Si rileggono
  // qualche volta al secondo e si tengono solo quelle vicine all'auto.
  const CACHE_REFRESH_S = 0.25;
  const CACHE_RADIUS_M = 120;
  let buildingCache = [];
  // Indice a griglia (celle da 25 m): per le collisioni si guardano solo i
  // palazzi delle celle toccate dall'auto, non tutti quelli letti.
  const GRID_M = 25;
  let buildingGrid = new Map();
  function buildGrid(list) {
    const grid = new Map();
    for (const b of list) {
      for (let gx = Math.floor(b.bbox.minX / GRID_M); gx <= Math.floor(b.bbox.maxX / GRID_M); gx++) {
        for (let gy = Math.floor(b.bbox.minY / GRID_M); gy <= Math.floor(b.bbox.maxY / GRID_M); gy++) {
          const k = gx + "," + gy;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push(b);
        }
      }
    }
    return grid;
  }
  function buildingsNear(bbox) {
    const out = new Set();
    for (let gx = Math.floor((bbox.minX - 1) / GRID_M); gx <= Math.floor((bbox.maxX + 1) / GRID_M); gx++) {
      for (let gy = Math.floor((bbox.minY - 1) / GRID_M); gy <= Math.floor((bbox.maxY + 1) / GRID_M); gy++) {
        const cell = buildingGrid.get(gx + "," + gy);
        if (cell) for (const b of cell) out.add(b);
      }
    }
    return out;
  }
  let inTunnel = false;
  let onBridge = false;
  let extraSolids = null; // ostacoli mobili (traffico, pedoni…): li fornisce traffic.js
  let cacheAge = Infinity;

  function refreshBuildingCache() {
    if (!map.getSource(COLLIDE_SOURCE)) return;
    let features;
    try {
      features = map.querySourceFeatures(COLLIDE_SOURCE, { sourceLayer: "building" });
    } catch (e) {
      return;
    }
    if (!features.length) return; // dati non ancora caricati: tieni i vecchi

    // Caricamento anticipato: il centro della zona letta sta dove l'auto
    // sarà fra 2 secondi, così i palazzi davanti sono già pronti.
    const sh = car.getShape();
    const vx = car.u * sh.fwd[0] + car.v * sh.right[0];
    const vy = car.u * sh.fwd[1] + car.v * sh.right[1];
    const cx = car.x + Math.max(-40, Math.min(40, vx * 2));
    const cy = car.y + Math.max(-40, Math.min(40, vy * 2));
    const near = {
      minX: cx - CACHE_RADIUS_M,
      minY: cy - CACHE_RADIUS_M,
      maxX: cx + CACHE_RADIUS_M,
      maxY: cy + CACHE_RADIUS_M,
    };
    const list = [];
    for (const f of features) {
      const p = f.properties || {};
      if (String(p.underground) === "true") continue;
      // Contorno generale di un complesso diviso in parti (es. Archi di
      // Porta Nuova): Mapbox non lo disegna in 3D, contano solo le parti.
      if (String(p.extrude) === "false") continue;
      if ((p.min_height || 0) > 2.5) continue; // arcate, passaggi sopraelevati: ci si passa sotto
      const geom = f.geometry;
      const rings =
        geom.type === "Polygon"
          ? [geom.coordinates[0]]
          : geom.type === "MultiPolygon"
          ? geom.coordinates.map((poly) => poly[0])
          : null;
      if (!rings) continue;
      for (const ring of rings) {
        const localRing = ring.map(([lng, lat]) => origin.toLocal(lng, lat));
        const bbox = window.CollisionUtils.bboxOf(localRing);
        if (!window.CollisionUtils.bboxIntersects(near, bbox, 0)) continue;
        list.push({ ring: localRing, bbox });
      }
    }
    buildingCache = list;
    buildingGrid = buildGrid(list);
    world.refresh(CACHE_RADIUS_M);

    // Quanto è "chiusa" la via (per l'eco): palazzi entro 18 m dall'auto.
    let close = 0;
    for (const b of list) {
      const dx = Math.max(b.bbox.minX - car.x, 0, car.x - b.bbox.maxX);
      const dy = Math.max(b.bbox.minY - car.y, 0, car.y - b.bbox.maxY);
      if (Math.hypot(dx, dy) < 18) close += 1;
    }
    carAudio.setEnclosure(close / 8);
  }

  function resolveBuildingCollisions() {
    let shape = car.getShape();
    let carBbox = window.CollisionUtils.bboxOf(shape.corners);
    // In galleria i palazzi sopra non contano; sui ponti l'acqua sotto nemmeno.
    const solids = [];
    if (!inTunnel) for (const b of buildingsNear(carBbox)) solids.push(b);
    for (const o of world.data.obstacles) if (!(onBridge && o.kind === "acqua")) solids.push(o);
    if (extraSolids) for (const o of extraSolids()) solids.push(o);

    for (const b of solids) {
      if (!window.CollisionUtils.bboxIntersects(carBbox, b.bbox, 0.5)) continue;
      const result = window.CollisionUtils.collideCarPolygon(shape, b.ring);
      if (result) {
        car.applyImpact(result.mtv);
        if (result.point) car.setImpactPoint(result.point[0], result.point[1]);
        shape = car.getShape();
        carBbox = window.CollisionUtils.bboxOf(shape.corners);
      }
    }
  }

  let flashTimeout = null;
  let lastFlashImpact = 0;
  function triggerCrashFlash() {
    crashFlash.style.opacity = "0.55";
    if (flashTimeout) clearTimeout(flashTimeout);
    flashTimeout = setTimeout(() => {
      crashFlash.style.opacity = "0";
    }, 120);
  }

  // --- Mappa (tasto M) e percorso GPS ---------------------------------------
  // In mappa il gioco è in pausa: si vede tutto dall'alto, si zooma, ci si
  // sposta e si ruota liberamente; un clic sceglie la destinazione e
  // calcola il percorso. Tornando alla guida, la linea resta sulla strada e
  // in alto compaiono le indicazioni.
  const mapPanel = document.getElementById("map-panel");
  const mapStatus = document.getElementById("map-status");
  const btnClearRoute = document.getElementById("btn-clear-route");
  const btnBackToDrive = document.getElementById("btn-back-to-drive");
  const navPanel = document.getElementById("nav-panel");
  const navArrow = document.querySelector("#nav-arrow svg");
  const navDistance = document.getElementById("nav-distance");
  const navInstruction = document.getElementById("nav-instruction");
  const navRemaining = document.getElementById("nav-remaining");
  const { formatDistance, formatDuration, maneuverAngle } = window.RouteFormat;

  const guide = new window.RouteGuide(map, origin, cfg.MAPBOX_TOKEN);
  const navControl = new mapboxgl.NavigationControl({ visualizePitch: true });
  // Niente zoom col doppio clic: genera anche due clic e sposterebbe la destinazione.
  const MAP_HANDLERS = ["scrollZoom", "dragPan", "dragRotate", "touchZoomRotate", "keyboard"];

  const carMarkerEl = document.createElement("div");
  carMarkerEl.className = "car-marker";
  // In mappa l'auto 3D è di un paio di pixel: al suo posto un'auto vista
  // dall'alto, rossa come il modello, con un alone per trovarla subito.
  carMarkerEl.innerHTML =
    '<div class="car-marker-halo"></div>' +
    '<svg viewBox="0 0 40 70" aria-hidden="true">' +
    '<rect x="4" y="2" width="32" height="66" rx="11" fill="#c8161b" stroke="#fff" stroke-width="3"/>' +
    '<path d="M9 22 Q20 15 31 22 L29 31 L11 31 Z" fill="#1c2833"/>' +
    '<path d="M11 50 L29 50 L30 57 Q20 61 10 57 Z" fill="#1c2833"/>' +
    '<rect x="12" y="32" width="16" height="17" rx="3" fill="#a8101a"/>' +
    '<rect x="8" y="5" width="7" height="4" rx="2" fill="#fff6d8"/>' +
    '<rect x="25" y="5" width="7" height="4" rx="2" fill="#fff6d8"/>' +
    "</svg>";
  const carMarker = new mapboxgl.Marker({ element: carMarkerEl, rotationAlignment: "map", pitchAlignment: "map" });

  let mapMode = false;
  let gameTimeS = 0;

  function carLngLat() {
    return origin.toLngLat(car.x, car.y);
  }

  function setMapStatus(text) {
    mapStatus.textContent = text;
  }

  function routeSummary() {
    if (!guide.route) return "";
    return `${formatDistance(guide.route.distance)} · circa ${formatDuration(guide.route.duration)}`;
  }

  function toggleMapMode() {
    mapMode = !mapMode;
    document.body.classList.toggle("map-mode", mapMode);
    carAudio.setPaused(mapMode || document.hidden || paused);
    for (const k of Object.keys(keys)) keys[k] = false;
    const canvas = map.getCanvas();
    if (mapMode) {
      map.stop();
      for (const h of MAP_HANDLERS) map[h].enable();
      map.addControl(navControl, "top-right");
      canvas.setAttribute("tabindex", "0");
      canvas.focus();
      if (car3d) car3d.setVisible(true);
      hoodView.setVisible(false);
      hudView.textContent = "Mappa";
      mapPanel.hidden = false;
      carMarker.setLngLat(carLngLat()).setRotation(car.headingDeg).addTo(map);
      map.jumpTo({ center: carLngLat(), pitch: 0, bearing: 0 });
      const b = guide.bounds();
      if (b) {
        b.extend(carLngLat());
        map.fitBounds(b, { padding: 80, duration: 700, maxZoom: 17 });
      } else {
        map.easeTo({ zoom: 15.5, duration: 700 });
      }
    } else {
      map.stop();
      for (const h of MAP_HANDLERS) map[h].disable();
      map.removeControl(navControl);
      canvas.blur();
      canvas.removeAttribute("tabindex");
      carMarker.remove();
      mapPanel.hidden = true;
      camHeading = car.headingDeg;
      applyView();
    }
  }

  // Destinazione: un clic sulla mappa o un risultato della ricerca.
  let pickedPoint = null; // ultimo punto scelto, per "Porta l'auto qui"
  const btnTeleport = document.getElementById("btn-teleport");
  const routeOptionsEl = document.getElementById("route-options");
  const searchForm = document.getElementById("map-search");
  const searchInput = document.getElementById("map-search-input");
  const resultsEl = document.getElementById("map-results");
  const profileButtons = document.querySelectorAll(".map-profiles button");

  async function goTo(lngLat) {
    pickedPoint = lngLat;
    btnTeleport.hidden = false;
    guide.setDestination(lngLat);
    btnClearRoute.hidden = false;
    setMapStatus("Calcolo del percorso…");
    try {
      await guide.plan(carLngLat(), gameTimeS);
      startTrip();
      setMapStatus(`Percorso pronto: ${routeSummary()}. Premi M per partire.`);
      renderRouteOptions();
      const b = guide.bounds();
      if (b) {
        b.extend(carLngLat());
        map.fitBounds(b, { padding: 80, duration: 700, maxZoom: 17 });
      }
    } catch (err) {
      setMapStatus(`Percorso non disponibile: ${err.message}. Prova un altro punto.`);
      routeOptionsEl.innerHTML = "";
    }
  }

  function renderRouteOptions() {
    routeOptionsEl.innerHTML = "";
    const opts = guide.options();
    if (opts.length < 2) return;
    opts.forEach((o) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "route-option";
      b.setAttribute("aria-pressed", o.selected ? "true" : "false");
      b.textContent = `${o.index === 0 ? "Consigliato" : "Alternativa " + o.index}: ${formatDistance(o.distance)} · ${formatDuration(o.duration)}`;
      b.addEventListener("click", () => {
        guide.select(o.index);
        startTrip();
        setMapStatus(`Percorso scelto: ${routeSummary()}. Premi M per partire.`);
        renderRouteOptions();
      });
      routeOptionsEl.append(b);
    });
  }

  map.on("click", (e) => {
    if (!mapMode) return;
    goTo([e.lngLat.lng, e.lngLat.lat]);
  });

  profileButtons.forEach((b) =>
    b.addEventListener("click", () => {
      guide.profile = b.dataset.profile;
      profileButtons.forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
      if (guide.destination) goTo(guide.destination);
    })
  );

  searchForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = searchInput.value.trim();
    if (!q) return;
    resultsEl.textContent = "Ricerca…";
    try {
      const results = await window.RouteFormat.searchPlaces(cfg.MAPBOX_TOKEN, q, carLngLat());
      resultsEl.innerHTML = "";
      if (!results.length) {
        resultsEl.textContent = "Nessun risultato.";
        return;
      }
      for (const r of results) {
        const item = document.createElement("div");
        item.className = "result";
        const name = document.createElement("div");
        name.className = "result-name";
        name.textContent = r.name;
        const addr = document.createElement("div");
        addr.className = "result-address";
        addr.textContent = r.address;
        const actions = document.createElement("div");
        actions.className = "result-actions";
        const go = document.createElement("button");
        go.type = "button";
        go.textContent = "Percorso fin qui";
        go.addEventListener("click", () => {
          resultsEl.innerHTML = "";
          goTo(r.lngLat);
        });
        const tp = document.createElement("button");
        tp.type = "button";
        tp.textContent = "Porta l'auto qui";
        tp.addEventListener("click", () => teleport(r.lngLat, r.name));
        actions.append(go, tp);
        item.append(name, addr, actions);
        resultsEl.append(item);
      }
    } catch (err) {
      resultsEl.textContent = `Ricerca non riuscita: ${err.message}`;
    }
  });
  // nel campo di ricerca i tasti scrivono, non guidano
  searchInput.addEventListener("keydown", (e) => e.stopPropagation());
  searchInput.addEventListener("keyup", (e) => e.stopPropagation());

  btnTeleport.addEventListener("click", () => {
    if (pickedPoint) teleport(pickedPoint, "il punto scelto");
  });

  // Sposta l'auto. Lontano (altra città) il gioco riparte da lì: il sistema
  // di coordinate locali vale bene solo vicino al punto di partenza.
  function teleport(lngLat, name) {
    const [x, y] = origin.toLocal(lngLat[0], lngLat[1]);
    if (Math.hypot(x, y) > 25000) {
      SET.start = { name, lng: lngLat[0], lat: lngLat[1], heading: 0 };
      window.GameSettings.save();
      window.GameSettings.saveStats();
      location.reload();
      return;
    }
    car.x = x;
    car.y = y;
    car.u = car.v = car.r = 0;
    car.drift = 0;
    skidActive = null;
    buildingCache = [];
    buildingGrid = new Map();
    cacheAge = Infinity;
    carMarker.setLngLat(lngLat);
    setMapStatus(`Auto spostata: ${name}. Premi M per guidare.`);
  }

  btnClearRoute.addEventListener("click", () => {
    guide.clear();
    btnClearRoute.hidden = true;
    navPanel.hidden = true;
    routeOptionsEl.innerHTML = "";
    trip = null;
    setMapStatus("Clicca un punto della mappa per scegliere la destinazione.");
    btnClearRoute.blur();
  });

  btnBackToDrive.addEventListener("click", () => {
    btnBackToDrive.blur();
    if (mapMode) toggleMapMode();
  });

  // --- Viaggio: cronometro, arrivo stimato reale, riepilogo -----------------
  let trip = null;
  const tripEl = document.getElementById("trip-summary");
  const tripStats = document.getElementById("trip-stats");
  document.getElementById("btn-trip-close").addEventListener("click", (e) => {
    tripEl.hidden = true;
    e.target.blur();
  });
  document.getElementById("btn-trip-map").addEventListener("click", (e) => {
    tripEl.hidden = true;
    e.target.blur();
    if (!mapMode) toggleMapMode();
  });

  function tripKey() {
    const d = guide.destination;
    return `${guide.profile}:${d[0].toFixed(4)},${d[1].toFixed(4)}`;
  }

  function startTrip() {
    trip = { time: 0, distance: 0, top: 0, crashes: car.impactCount, avg: 0, avgTime: 0, done: false };
  }

  function updateTrip(dt) {
    if (!trip || trip.done) return;
    trip.time += dt;
    const v = car.speedKmh / 3.6;
    trip.distance += v * dt;
    trip.top = Math.max(trip.top, car.speedKmh);
    if (v > 1.5) {
      trip.avgTime += dt;
      trip.avg += (v - trip.avg) * Math.min(1, dt / 30); // media dell'ultimo mezzo minuto
    }
  }

  function finishTrip() {
    trip.done = true;
    const key = tripKey();
    const best = STATS.bestRouteTimes[key];
    const record = !best || trip.time < best;
    if (record) STATS.bestRouteTimes[key] = trip.time;
    STATS.routes += 1;
    window.GameSettings.saveStats();
    const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
    const rows = [
      ["Tempo", fmt(trip.time), record],
      ["Record per questa meta", fmt(record ? trip.time : best), record],
      ["Strada fatta", formatDistance(trip.distance)],
      ["Media", `${Math.round((trip.distance / Math.max(1, trip.time)) * 3.6)} km/h`],
      ["Velocità massima", `${Math.round(trip.top)} km/h`],
      ["Urti", String(car.impactCount - trip.crashes)],
    ];
    tripStats.innerHTML = "";
    for (const [k, v, rec] of rows) {
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = rec && k === "Tempo" ? `${v} · nuovo record` : v;
      if (rec) dd.className = "record";
      tripStats.append(dt, dd);
    }
    tripEl.hidden = false;
    if (missions) missions.onArrive();
  }

  // Corsie: freccia per ogni corsia, evidenziate quelle giuste.
  const navLanes = document.getElementById("nav-lanes");
  const LANE_ANGLE = { straight: 0, "slight right": 40, right: 90, "sharp right": 130, uturn: 180, "slight left": -40, left: -90, "sharp left": -130 };
  let lanesKey = "";
  function showLanes(lanes) {
    const key = lanes ? JSON.stringify(lanes) : "";
    if (key === lanesKey) return;
    lanesKey = key;
    navLanes.innerHTML = "";
    navLanes.hidden = !lanes;
    if (!lanes) return;
    for (const l of lanes) {
      const d = document.createElement("div");
      d.className = "lane" + (l.valid ? " ok" : "");
      const ind = l.valid_indication || l.indications[0] || "straight";
      d.innerHTML = `<svg viewBox="0 0 24 24" style="transform:rotate(${LANE_ANGLE[ind] || 0}deg)"><path d="M12 3 L18 10 H14 V21 H10 V10 H6 Z"/></svg>`;
      navLanes.append(d);
    }
  }

  const speedLimitEl = document.getElementById("speed-limit");
  const speedLimitValue = document.getElementById("speed-limit-value");
  let currentLimit = null;
  function showSpeedLimit(limit) {
    currentLimit = limit;
    speedLimitEl.hidden = !limit;
    if (limit) {
      speedLimitValue.textContent = String(limit);
      speedLimitEl.classList.toggle("over", car.speedKmh > limit + 5);
    }
  }

  let navAge = Infinity;
  function updateNavigation(dt) {
    guide.animate(dt);
    updateTrip(dt);
    navAge += dt;
    if (navAge < 0.15) return;
    navAge = 0;
    const p = guide.progress(car.x, car.y);
    if (!p) {
      navPanel.hidden = true;
      showLanes(null);
      showSpeedLimit(null);
      return;
    }
    navPanel.hidden = false;
    showSpeedLimit(p.joined && !p.offRoute ? p.speedLimit : null);
    if (p.arrived) {
      navArrow.style.visibility = "hidden";
      navDistance.textContent = "Sei arrivato";
      navInstruction.textContent = "Premi M per scegliere una nuova destinazione.";
      navRemaining.textContent = "";
      showLanes(null);
      if (trip && !trip.done) finishTrip();
      return;
    }
    // Arrivo stimato: dopo 20 s di guida conta anche la velocità reale.
    let eta = p.etaS;
    if (trip && trip.avgTime > 20 && trip.avg > 1) eta = 0.5 * p.etaS + 0.5 * (p.remaining / trip.avg);
    const clock = trip ? ` · ${Math.floor(trip.time / 60)}:${String(Math.floor(trip.time % 60)).padStart(2, "0")}` : "";
    if (!p.joined) {
      // Freccia verso il punto più vicino del percorso, rispetto al muso dell'auto
      const toRoute = (Math.atan2(p.nearest[0] - car.x, p.nearest[1] - car.y) * 180) / Math.PI;
      const rel = ((toRoute - car.headingDeg + 540) % 360) - 180;
      navArrow.style.visibility = "visible";
      navArrow.style.transform = `rotate(${rel}deg)`;
      navDistance.textContent = formatDistance(p.offDistance);
      navInstruction.textContent = "Raggiungi la strada del percorso";
      navRemaining.textContent = `poi ${formatDistance(p.remaining)} · ${formatDuration(eta)}${clock}`;
      showLanes(null);
      return;
    }
    if (p.offRoute) {
      navArrow.style.visibility = "hidden";
      navDistance.textContent = "Fuori percorso";
      navInstruction.textContent = guide.pending ? "Ricalcolo del percorso…" : `Sei a ${formatDistance(p.offDistance)} dalla strada indicata.`;
      navRemaining.textContent = "";
      showLanes(null);
      // Si ricalcola solo se l'auto si muove: da fermi fuori strada non si
      // sprecano richieste.
      if (car.speedKmh > 5 && guide.canReroute(gameTimeS)) {
        guide.plan(carLngLat(), gameTimeS).catch(() => {});
      }
      return;
    }
    const angle = maneuverAngle(p.next.type, p.next.modifier);
    navArrow.style.visibility = angle === null ? "hidden" : "visible";
    if (angle !== null) navArrow.style.transform = `rotate(${angle}deg)`;
    navDistance.textContent = formatDistance(p.nextDistance);
    navInstruction.textContent = p.next.instruction;
    navRemaining.textContent = `mancano ${formatDistance(p.remaining)} · ${formatDuration(eta)}${clock}`;
    showLanes(p.lanes);
  }

  // --- Aspetto dell'auto: ruote, sospensioni, luci, fumo, scintille --------
  let indicator = 0; // -1 sinistra, 1 destra, 2 quattro frecce
  let indicatorArmed = false; // la freccia si spegne da sola finita la curva
  let smokeAcc = 0;
  let sparkAcc = 0;
  let lastFxImpact = 0;

  function updateCarVisuals(dt, input) {
    if (!car3d) return;
    const st = car3d.state;
    const wheelR = window.CarModels.CAR_MODELS[look.modelId].body.wheelR;
    st.steer = car.steer;
    st.wheelSpinRate = car.u / wheelR + (car.wheelSpin > 0 ? Math.sign(car.u || 1) * car.wheelSpin * 40 : 0);
    if (car.wheelsLocked) st.wheelSpinRate = 0;
    st.pitch = Math.max(-0.05, Math.min(0.05, -car.ax * 0.007));
    st.roll = Math.max(-0.06, Math.min(0.06, car.ay * 0.006));
    st.brake = input.brake > 0.05 || (car.gear === 0 && input.throttle === 0 && car.u < -0.3);
    st.reverse = car.gear === 0;
    // freccia: si spegne quando il volante torna dritto dopo la curva
    if (indicator === -1 || indicator === 1) {
      if (Math.sign(input.steer) === indicator && Math.abs(car.steer) > 0.25) indicatorArmed = true;
      if (indicatorArmed && Math.abs(car.steer) < 0.05) {
        indicator = 0;
        indicatorArmed = false;
      }
    }
    st.indicator = indicator;

    const fx = car3d.effects();
    if (!fx) return;
    const s = car.getShape();
    const back = car.halfLength * 0.64;
    const side = car.halfWidth * 0.88;
    const rx = car.x - s.fwd[0] * back;
    const ry = car.y - s.fwd[1] * back;
    // fumo: gomme che strisciano o pattinano
    const lateral = Math.abs(car.v);
    let smoke = Math.max(Math.min(1, (lateral - 3) / 6), car.wheelSpin, car.wheelsLocked && car.speedKmh > 30 ? 0.5 : 0);
    if (car.handbrake && car.speedKmh > 20) smoke = Math.max(smoke, 0.35);
    if (smoke > 0.05) {
      smokeAcc += dt * 26 * smoke;
      const c = Math.cos(car.theta);
      const sn = Math.sin(car.theta);
      const vx = car.u * sn + car.v * c;
      const vy = car.u * c - car.v * sn;
      while (smokeAcc >= 1) {
        smokeAcc -= 1;
        const sx = Math.random() < 0.5 ? -1 : 1;
        fx.puff(rx + s.right[0] * side * sx, ry + s.right[1] * side * sx, smoke, vx, vy);
      }
    } else {
      smokeAcc = 0;
    }
    // scintille: urti e strisciate
    if (car.impactCount !== lastFxImpact) {
      lastFxImpact = car.impactCount;
      const p = car.lastImpactPoint || [car.x, car.y];
      if (car.lastImpact > 2) fx.sparks(p[0], p[1], Math.min(30, Math.round(car.lastImpact * 2)), 0, 0);
      if (car.lastImpact > 3) {
        const dx = p[0] - car.x;
        const dy = p[1] - car.y;
        car3d.dent(dx * s.right[0] + dy * s.right[1], dx * s.fwd[0] + dy * s.fwd[1], car.lastImpact / 3);
      }
    }
    if (car.scrape > 2) {
      sparkAcc += dt * car.scrape * 4;
      const p = car.lastImpactPoint || [car.x, car.y];
      const n = Math.floor(sparkAcc);
      if (n > 0) {
        sparkAcc -= n;
        fx.sparks(p[0], p[1], n, 0, 0);
      }
    }
  }

  // Aspetto scelto nel garage (modello, colore, targa): Opzioni.
  const look = { modelId: "utilitaria", color: "#c8161b", plate: "TC 001 AB" };
  function applyLook(next) {
    Object.assign(look, next);
    window.CarModels.applyCarPhysics(car, look.modelId);
    if (car3d) car3d.setLook(look);
    hoodView.setLook(look.modelId, look.color);
  }

  // --- Mondo: luce, meteo, superfici, ostacoli in più --------------------
  const world = window.World.create(map, origin, car, carAudio, () => car3d, hoodView);
  function applyWorldSettings() {
    world.applySettings();
  }

  // --- Traffico, pedoni, polizia e missioni --------------------------------
  const traffic = window.Traffic.create({
    car,
    world,
    audio: carAudio,
    origin,
    getCar3d: () => car3d,
    message: (t) => flashMessage(t),
    buildings: () => buildingCache,
    speedLimit: () => currentLimit,
    onBusted() {
      flashMessage("Fermato dalla polizia");
      if (missions) missions.onBusted();
    },
    onEscape() {
      if (missions) missions.onEscape();
    },
    onVehicleHit(v) {
      if (missions) missions.onVehicleHit(v);
    },
  });
  extraSolids = () => traffic.solids();

  // Il GPS porta all'obiettivo; restituisce il punto d'arrivo sulla strada.
  async function navigateTo(xy) {
    const lngLat = origin.toLngLat(xy[0], xy[1]);
    guide.setDestination(lngLat);
    try {
      await guide.plan(carLngLat(), gameTimeS);
      startTrip();
      const c = guide.route && guide.route.coords[guide.route.coords.length - 1];
      return c ? origin.toLocal(c[0], c[1]) : null;
    } catch (e) {
      return null;
    }
  }

  function clearRoute() {
    guide.clear();
    navPanel.hidden = true;
    trip = null;
  }

  // --- Menu, pausa, impostazioni e statistiche ----------------------------
  let paused = true; // si parte dal menu
  const hud = window.GameHud.create();

  function applyHudSettings() {
    document.body.classList.toggle("speedo-analogico", SET.hud.speedo === "analogico");
    document.body.classList.toggle("no-compass", !SET.hud.compass);
    minimap.setVisible(SET.hud.minimap);
  }

  function applyAllSettings() {
    Object.assign(car.assists, SET.assists);
    applyLook(SET.look);
    applyAudioSettings();
    applyHudSettings();
    applyWorldSettings();
  }

  let deferredInstall = null; // richiesta di installazione come app (PWA)
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstall = e;
  });

  const menu = window.GameUI.create({
    onPlay() {},
    onOpen() {
      paused = true;
      for (const k of Object.keys(keys)) keys[k] = false;
      carAudio.setHorn(false);
      carAudio.setPaused(true);
    },
    onClose() {
      paused = false;
      carAudio.start();
      carAudio.setPaused(document.hidden || mapMode);
      lastTime = performance.now();
    },
    onLook(look) {
      applyLook(look);
      if (car3d) car3d.repair();
    },
    onAudio() {
      applyAudioSettings();
    },
    onAssists(a) {
      Object.assign(car.assists, a);
    },
    onWorld() {
      applyWorldSettings();
    },
    onHud() {
      applyHudSettings();
    },
    missions() {
      return window.Missions ? window.Missions.list() : [];
    },
    onMission(id) {
      if (missions) missions.start(id);
    },
    canInstall() {
      return !!deferredInstall;
    },
    install() {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      deferredInstall = null;
    },
  });

  function openMenu() {
    if (!menu.isOpen) menu.open("home");
  }

  // Statistiche: si aggiornano guidando e si salvano ogni tanto
  let statsSaveAge = 0;
  let driftTime = 0;
  let lastStatsImpact = 0;
  function updateStats(dt) {
    const v = car.speedKmh;
    STATS.distanceM += (v / 3.6) * dt;
    if (v > 1) STATS.driveTimeS += dt;
    if (v > STATS.topSpeedKmh) STATS.topSpeedKmh = v;
    if (car.impactCount !== lastStatsImpact) {
      lastStatsImpact = car.impactCount;
      if (car.lastImpact > 4) STATS.crashes += 1;
    }
    // derapata: almeno 15° di traverso sopra i 25 km/h
    if (Math.abs(car.slipAngleDeg) > 15 && v > 25) {
      driftTime += dt;
    } else if (driftTime > 0) {
      if (driftTime > 0.8) {
        STATS.drifts += 1;
        if (driftTime > STATS.bestDriftS) STATS.bestDriftS = driftTime;
        if (missions) missions.onDrift(driftTime);
      }
      driftTime = 0;
    }
    statsSaveAge += dt;
    if (statsSaveAge > 5) {
      statsSaveAge = 0;
      window.GameSettings.saveStats();
    }
  }
  window.addEventListener("pagehide", () => window.GameSettings.saveStats());

  const minimap = window.Minimap.create();
  let minimapOthers = () => [];
  const missions = window.Missions.create({
    car,
    traffic,
    origin,
    getCar3d: () => car3d,
    message: (t) => flashMessage(t),
    navigateTo,
    clearRoute,
  });
  minimapOthers = () => traffic.minimapDots().concat(missions.dots());

  // --- Game loop ------------------------------------------------------------
  const FIXED_DT = 1 / 120;
  let accumulator = 0;
  let lastTime = performance.now();

  function frame(now) {
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    dt = Math.min(dt, 0.05); // evita salti enormi se la tab è in background

    if (paused && !mapMode) {
      accumulator = 0;
      if (car3d) car3d.update(car.x, car.y, car.headingDeg);
      requestAnimationFrame(frame);
      return;
    }
    if (mapMode) {
      // Pausa: nessuna fisica, la telecamera la muove chi guarda la mappa.
      accumulator = 0;
      if (car3d) car3d.update(car.x, car.y, car.headingDeg);
      requestAnimationFrame(frame);
      return;
    }
    gameTimeS += dt;
    updateNavigation(dt);

    cacheAge += dt;
    if (cacheAge >= CACHE_REFRESH_S) {
      refreshBuildingCache();
      inTunnel = world.inTunnel();
      onBridge = world.onBridge();
      cacheAge = 0;
    }
    world.update(dt);
    traffic.update(dt);
    missions.update(dt);

    accumulator += dt;
    const input = readInput();

    while (accumulator >= FIXED_DT) {
      car.step(FIXED_DT, input);
      resolveBuildingCollisions();
      accumulator -= FIXED_DT;
    }

    updateCamera(dt);
    updateSkidMarks(dt);
    updateCarVisuals(dt, input);
    updateStats(dt);
    minimap.update(dt, car, buildingCache, world.data.roads, guide.route ? guide.route.pts : null, minimapOthers(), world.night);
    hud.update(dt, car, SET, view === "alto" ? 0 : camHeading);
    carAudio.update(dt, car, input);
    speedBlur.style.opacity = String(Math.max(0, Math.min(1, (car.speedKmh - 70) / 110)));
    if (car3d) car3d.update(car.x, car.y, car.headingDeg);

    hudSpeed.textContent = Math.round(car.speedKmh).toString();
    hudGear.textContent = car.gear === 0 ? "R" : String(car.gear);
    if (car.impactCount !== lastFlashImpact) {
      lastFlashImpact = car.impactCount;
      if (car.lastImpact > 4) triggerCrashFlash();
    }

    requestAnimationFrame(frame);
  }

  applyView();
  applyAllSettings();
  menu.open("home");
  requestAnimationFrame(frame);

  // Solo per le prove: con ?prova nell'indirizzo, lo stato del gioco è
  // raggiungibile dalla console (window.__tc).
  if (new URLSearchParams(location.search).has("prova")) {
    window.__tc = { car, map, keys, carAudio, traffic, missions, world, get car3d() { return car3d; }, applyLook, setView: (v) => { view = v; applyView(); } };
  }
})();
