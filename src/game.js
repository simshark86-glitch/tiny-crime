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
  // Prima partita: si parte da dove si è (posizione del browser, se chi gioca
  // la concede), non da un punto fisso. Lo si chiede una volta sola; con un
  // no si resta sul punto predefinito e si può sempre scegliere un altro
  // posto dalla mappa (M, cerca, "Porta l'auto qui").
  const SET0 = window.GameSettings.settings;
  // un punto già scelto prima (diverso da quello predefinito) resta valido
  const defaultStart = SET0.start && Math.abs(SET0.start.lng - 9.19) < 1e-6 && Math.abs(SET0.start.lat - 45.4642) < 1e-6;
  if (SET0.start && !SET0.start.user && defaultStart && !SET0.geoAsked && navigator.geolocation) {
    SET0.geoAsked = true;
    window.GameSettings.save();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { longitude, latitude } = pos.coords;
        if (!isFinite(longitude) || !isFinite(latitude)) return;
        SET0.start = { name: "La tua posizione", lng: longitude, lat: latitude, heading: 0, user: true };
        window.GameSettings.save();
        if (window.Career) {
          window.Career.setResume(null);
          window.Career.save();
        }
        location.reload();
      },
      () => {},
      { timeout: 15000, maximumAge: 600000 }
    );
  }
  const startPref = window.GameSettings.settings.start;
  if (startPref && isFinite(startPref.lng) && isFinite(startPref.lat)) {
    cfg.START_LNG = startPref.lng;
    cfg.START_LAT = startPref.lat;
    cfg.START_HEADING_DEG = startPref.heading || 0;
  }
  // Riparti da dove eri: l'ultima posizione salvata (se è nella stessa zona)
  const resumeAt = window.GameSettings.settings.resume && window.Career.data.resume;
  let resumeMission = null;
  if (resumeAt && isFinite(resumeAt.lng) && isFinite(resumeAt.lat)) {
    const dLat = (resumeAt.lat - cfg.START_LAT) * 111000;
    const dLng = (resumeAt.lng - cfg.START_LNG) * 111000 * Math.cos((cfg.START_LAT * Math.PI) / 180);
    if (Math.hypot(dLat, dLng) < 20000) {
      cfg.START_LNG = resumeAt.lng;
      cfg.START_LAT = resumeAt.lat;
      cfg.START_HEADING_DEG = resumeAt.heading || 0;
      resumeMission = resumeAt.mission || null;
    }
  }
  // Sfida ricevuta con un link (#sfida=...): si parte dalla prima tappa
  const linkStart = window.Modi && window.Modi.linkStart();
  if (linkStart) {
    cfg.START_LNG = linkStart.lng;
    cfg.START_LAT = linkStart.lat;
    cfg.START_HEADING_DEG = linkStart.heading;
    resumeMission = null;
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

  // Si parte dall'alto: anteprima della zona mentre la mappa si carica
  const map = new mapboxgl.Map({
    container: "map",
    style: cfg.MAP_STYLE,
    center: [cfg.START_LNG, cfg.START_LAT],
    zoom: 16.2,
    pitch: 50,
    bearing: cfg.START_HEADING_DEG,
    maxZoom: 24,
    antialias: true,
    attributionControl: true,
    interactive: false, // la mappa si controlla solo guidando
  });
  // errori della mappa nel Registro degli errori (menu); se non parte, un avviso
  let mapErrorShown = false;
  map.on("error", (e) => {
    if (window.ErrorLog) window.ErrorLog.add("Mappa", (e && e.error && e.error.message) || "errore della mappa");
    if (!map.loaded() && !mapErrorShown) {
      mapErrorShown = true;
      setTimeout(() => toast(T("La mappa non si carica: controlla la connessione. Dettagli nel Registro degli errori.")), 0);
    }
  });

  const origin = new GeoOrigin(cfg.START_LNG, cfg.START_LAT);
  const car = new CarPhysics(0, 0, cfg.START_HEADING_DEG);
  let car3d = null;
  const hoodView = window.Cockpit.create();
  const speedBlur = document.getElementById("speed-blur");

  const START_STATE = { x: 0, y: 0, headingDeg: cfg.START_HEADING_DEG };

  function respawn(toStart) {
    // capovolta o moto a terra: si rimette in piedi lì dov'è
    if (car.overturned || car.fallen || car.roll > 0.3) {
      fx.fade(() => {
        car.rightUp();
        flashMessage(car.isBike ? "Di nuovo in sella" : "Auto rimessa in piedi");
      });
      return;
    }
    fx.fade(() => doRespawn(toStart));
  }

  // R: l'auto torna sulla strada più vicina, riparata; Maiuscole+R: alla partenza.
  function doRespawn(toStart) {
    if (onFoot.active) leaveFoot(true);
    if (!toStart) {
      const spot = nearestRoadSpot(car.x, car.y);
      if (spot) {
        car.repairAll();
        car.engineOn = true;
        window.Career.damage = 0;
        hoodView.setCrack(0);
        destroyed = false;
        rewindBuf.length = 0;
        car.x = spot.x;
        car.y = spot.y;
        car.theta = spot.theta;
        car.u = car.v = car.r = 0;
        car.steer = 0;
        car.drift = 0;
        skidActive = null;
        carAudio.playStarter();
        if (car3d) car3d.repair();
        camHeading = car.headingDeg;
        flashMessage("Auto riparata e rimessa in strada (Maiuscole+R: alla partenza)");
        return;
      }
    }
    car.repairAll();
    car.engineOn = true;
    window.Career.damage = 0;
    hoodView.setCrack(0);
    destroyed = false;
    rewindBuf.length = 0;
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
    try {
      // curve di livello ogni 10 m (vettoriali): servono per le salite
      map.addSource(world.TERRAIN_SRC, { type: "vector", url: "mapbox://mapbox.mapbox-terrain-v2" });
      map.addLayer({ id: "terrain-contours", type: "line", source: world.TERRAIN_SRC, "source-layer": "contour", minzoom: 12, paint: { "line-opacity": 0 } });
    } catch (e) {}
    map.addSource(SKID_SOURCE, { type: "geojson", data: skidGeoJSON() });
    map.addLayer({
      id: SKID_SOURCE,
      type: "line",
      source: SKID_SOURCE,
      slot: "middle",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["match", ["get", "k"], "neve", "#59606b", "#1d1d1f"],
        "line-opacity": ["interpolate", ["linear"], ["get", "age"], 0, 0.55, 30, 0.4, SKID_FADE_S, 0],
        "line-emissive-strength": 1,
        // circa 30 cm di gomma sull'asfalto (nella neve il doppio), alle visuali di guida
        "line-width": ["interpolate", ["exponential", 2], ["zoom"], 16, ["*", ["match", ["get", "k"], "neve", 1.9, 1], 0.4], 20, ["*", ["match", ["get", "k"], "neve", 1.9, 1], 4.5], 22, ["*", ["match", ["get", "k"], "neve", 1.9, 1], 18]],
      },
    });
    // Facciate dettagliate e alberi 3D della mappa Standard (mapbox-gl 3.35.3)
    try {
      map.setConfigProperty("basemap", "show3dFacades", true);
      map.setConfigProperty("basemap", "show3dTrees", true);
    } catch (e) {}
    setRoadLabels(mapMode);
    car3d = window.Car3D.attach(map, cfg.START_LNG, cfg.START_LAT);
    car3d.setLook(lookFor3d());
    car3d.addUpdater(renderHeadlightGlows);
    applyView();
  });
  // Il disegno dell'auto ridisegna di continuo: "idle" non arriva mai, si
  // controlla a intervalli se le tessere visibili sono caricate.
  const readyTimer = setInterval(() => {
    if (map.isStyleLoaded() && map.areTilesLoaded()) {
      clearInterval(readyTimer);
      mapReady = true;
      const shared = nav.takeShareLink();
      if (shared) goTo(shared.lngLat, shared.name);
      loadingText.textContent = "Pronto: premi Gioca";
    }
  }, 400);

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
          properties: { age: skidClock - l.born, k: l.kind || "gomma" },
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
    // con la neve le ruote lasciano sempre il solco
    const snow = world.weather === "neve" && !onFoot.active && !car.isBike;
    const sliding =
      (car.speedKmh > 12 && (Math.abs(car.slipAngleDeg) > 9 || (car.handbrake && car.speedKmh > 15))) || (snow && car.speedKmh > 2);
    const kind = snow ? "neve" : "gomma";
    if (skidActive && skidActive.left.kind !== kind) skidActive = null;
    if (!sliding) {
      skidActive = null;
    } else if (skidSampleAge >= 0.05) {
      skidSampleAge = 0;
      if (!skidActive) {
        skidActive = { left: [], right: [] };
        skidActive.left.born = skidActive.right.born = skidClock;
        skidActive.left.kind = skidActive.right.kind = kind;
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
    "Semicolon",
    "Quote",
    "KeyV",
    "KeyB",
    "KeyT",
  ]);

  const keys = {};
  window.TinyCrimeMap = map; // per gli effetti sullo schermo (arcobaleno)
  const carAudio = new window.CarAudio();
  // Impostazioni salvate nel browser (settings.js)
  const SET = window.GameSettings.settings;
  const T = (t, v) => (window.I18n ? window.I18n.t(t, v) : t); // traduzione (i18n.js)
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
  window.addEventListener("keydown", (ev) => {
    // tasti riassegnati nelle Opzioni (controls.js, KeyMap)
    const e = window.KeyMap ? window.KeyMap.wrap(ev) : ev;
    if (!e) return;
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    carAudio.start();
    if (e.repeat) return;
    keys[e.code] = true;
    if (!mapMode && modi && modi.onKey(e.code, e)) return;
    if (e.code === "KeyN") toggleAudio();
    if ((e.code === "KeyP" || e.code === "Escape") && !mapMode) {
      openMenu();
      return;
    }
    if (e.code === "KeyM") toggleMapMode();
    if (e.code === "Escape" && mapMode) toggleMapMode();
    if (mapMode) return; // in mappa i tasti di guida non fanno nulla
    if (footAct.onKey(e.code, true)) return; // a piedi: F/U, O, 1-9, 0, V da seduti...
    if (e.code === "KeyR") respawn(e.shiftKey);
    if ((e.code === "Enter" || e.code === "NumpadEnter") && missions.retry()) flashMessage("Si riprova");
    if (e.code === "KeyC") nextView();
    if (e.code === "KeyV") toggleFoot();
    if (e.code === "KeyB") rewind();
    // radio (ò) e schermo intero (à)
    if (e.code === "Semicolon" && carAudio.radioNext) flashMessage(T(carAudio.radioNext()));
    if (e.code === "Quote" && window.TinyUI) window.TinyUI.toggleFullscreen().catch(() => toast(T("Schermo intero non disponibile in questo browser")));
    if (e.code === "KeyT") flashMessage(fx.toggleTelemetry() ? "Telemetria accesa (T)" : "Telemetria spenta");
    if (e.code === "KeyH") {
      if (playerSirenAvailable) setSiren(!playerSiren);
      else carAudio.setHorn(true);
    }
    if (e.code === "KeyF" && missions.active) missions.abort(false);
    if (e.code === "KeyQ" || e.code === "KeyE") {
      const dir = e.code === "KeyQ" ? -1 : 1;
      const other = keys[e.code === "KeyQ" ? "KeyE" : "KeyQ"];
      indicator = other ? 2 : indicator === dir ? 0 : dir; // Q+E insieme = quattro frecce
      indicatorArmed = false;
    }
    if (e.code === "KeyU" && !onFoot.active && !destroyed) {
      // rimorchio: si aggancia o si sgancia da fermi (furgone e fuoristrada)
      if (car.trailer) {
        if (car.speedKmh < 5) {
          car.detachTrailer();
          flashMessage("Rimorchio sganciato (U)");
        } else flashMessage("Per sganciare il rimorchio fermati");
      } else if (!car.canTow) flashMessage("Questo mezzo non ha il gancio");
      else if (car.attachTrailer()) flashMessage("Rimorchio agganciato (U per sganciarlo)");
      else flashMessage("Per agganciare il rimorchio fermati");
    }
    if (e.code === "KeyJ" && !onFoot.active) {
      // fari: automatici (col buio) o spenti
      world.lightsOff = !world.lightsOff;
      flashMessage(world.lightsOff ? "Fari spenti (J)" : "Fari automatici");
    }
    if (e.code === "KeyI" && !onFoot.active && !destroyed && car.speedKmh < 3) {
      // motore acceso / spento da fermi (si risparmia benzina)
      car.engineOn = !car.engineOn;
      if (car.engineOn) carAudio.playStarter();
      flashMessage(car.engineOn ? "Motore acceso" : "Motore spento (I per riaccenderlo)");
    }
    if (e.code === "KeyK") {
      // modalità foto: sparisce tutta l'interfaccia, resta solo la scena
      const on = document.body.classList.toggle("photo");
      if (on) setTimeout(() => toast("Modalità foto: K per tornare"), 0);
    }
    if (cruiseKmh && (e.code === "Equal" || e.code === "NumpadAdd" || e.code === "Minus" || e.code === "NumpadSubtract")) {
      const up = e.code === "Equal" || e.code === "NumpadAdd";
      cruiseKmh = Math.max(20, Math.min(250, Math.round((cruiseKmh + (up ? 5 : -5)) / 5) * 5));
      lastCruiseKmh = cruiseKmh;
      flashMessage(`Regolatore a ${cruiseKmh} km/h`);
    }
    if (e.code === "KeyL" && e.shiftKey && !onFoot.active && !cruiseKmh && lastCruiseKmh && car.gear > 0 && car.speedKmh > 10) {
      // come nelle auto vere: riprende l'ultima velocità impostata
      cruiseKmh = lastCruiseKmh;
      cruiseImpacts = car.impactCount;
      flashMessage(`Regolatore ripreso: ${cruiseKmh} km/h`);
    } else if (e.code === "KeyL" && !onFoot.active) {
      // regolatore di velocità: tiene quella attuale, sopra i 20 km/h
      if (cruiseKmh) {
        cruiseKmh = null;
        flashMessage("Regolatore spento");
      } else if (car.speedKmh > 20 && car.gear > 0) {
        cruiseKmh = Math.round(car.speedKmh);
        cruiseImpacts = car.impactCount;
        lastCruiseKmh = cruiseKmh;
        flashMessage(`Regolatore a ${cruiseKmh} km/h`);
      } else {
        flashMessage("Regolatore: serve andare oltre i 20 km/h");
      }
    }
    if (e.code === "KeyG") {
      car.assists.manual = !car.assists.manual;
      flashMessage(car.assists.manual ? "Cambio manuale (X su, Z giù)" : "Cambio automatico");
    }
    if (car.assists.manual && e.code === "KeyX") car.shiftUp();
    if (car.assists.manual && e.code === "KeyZ") car.shiftDown();
  });
  window.addEventListener("keyup", (ev) => {
    const e = window.KeyMap ? window.KeyMap.wrap(ev) : ev;
    if (!e) return;
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    keys[e.code] = false;
    if (e.code === "KeyH") carAudio.setHorn(false);
    if (typeof footAct !== "undefined") footAct.onKey(e.code, false);
  });
  // rotella: in terza persona avvicina o allontana la telecamera (126)
  map.getCanvas().addEventListener(
    "wheel",
    (e) => {
      if (mapMode || paused || view !== "terza") return;
      e.preventDefault();
      SET.hud.thirdZoom = Math.max(-1.3, Math.min(1.2, (SET.hud.thirdZoom || 0) - e.deltaY * 0.0015));
      clearTimeout(zoomSaveTimer);
      zoomSaveTimer = setTimeout(() => window.GameSettings.save(), 600);
    },
    { passive: false }
  );
  let zoomSaveTimer = null;
  map.getCanvas().addEventListener("pointerdown", (e) => {
    if (mapMode || paused || view !== "terza" || e.button !== 0) return;
    orbitDrag = { x: e.clientX, yaw: orbitYaw };
  });
  window.addEventListener("pointermove", (e) => {
    if (!orbitDrag) return;
    orbitYaw = orbitDrag.yaw + (e.clientX - orbitDrag.x) * 0.35;
  });
  window.addEventListener("pointerup", () => {
    orbitDrag = null;
  });
  document.getElementById("minimap").addEventListener("click", () => {
    if (!paused && !mapMode) toggleMapMode();
  });
  // Joystick staccato mentre si guida: pausa, così l'auto non resta col gas
  window.addEventListener("gamepaddisconnected", () => {
    if (menu && menu.started && !paused && !mapMode) {
      openMenu();
      toast("Joystick scollegato: gioco in pausa");
    }
  });
  // Se la finestra perde il focus (alt-tab ecc.) rilascia tutti i tasti,
  // altrimenti l'auto potrebbe restare "incollata" con l'acceleratore giù.
  window.addEventListener("blur", () => {
    if (menu && menu.started && !paused && !mapMode) openMenu();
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

    const merged = extraControls.merge({ throttle, brake, steer, handbrake }, car.u);
    // Regolatore di velocità: si spegne col freno, il freno a mano o un urto;
    // l'acceleratore premuto passa avanti, poi si torna alla velocità scelta.
    if (cruiseKmh) {
      if (merged.brake > 0.05 || merged.handbrake || merged.throttle < 0 || destroyed || onFoot.active || car.impactCount !== cruiseImpacts) {
        cruiseKmh = null;
        flashMessage("Regolatore spento");
      } else if (merged.throttle < 0.05) {
        const err = cruiseKmh - car.speedKmh;
        merged.throttle = Math.max(0, Math.min(1, 0.25 + err * 0.12));
        if (err < -4) merged.throttle = 0;
      }
    }
    // nitro: Maiuscole tenute premute (in auto)
    merged.nitro = !onFoot.active && !!(keys["ShiftLeft"] || keys["ShiftRight"]);
    return merged;
  }
  let cruiseKmh = null;
  let cruiseImpacts = 0; // urti contati quando si è acceso il regolatore
  let lastCruiseKmh = null; // ultima velocità impostata (Maiuscole + L la riprende)

  // Joystick, volante e comandi sullo schermo
  const extraControls = window.ExtraControls.create({
    nextView: () => !mapMode && !paused && nextView(),
    map: () => !paused && toggleMapMode(),
    pause: () => (paused ? null : openMenu()),
    horn: (on) => carAudio.setHorn(on),
    shiftUp: () => car.assists.manual && car.shiftUp(),
    shiftDown: () => car.assists.manual && car.shiftDown(),
    gesture: () => carAudio.start(),
    foot: () => !mapMode && !paused && toggleFoot(),
    rewind: () => !mapMode && !paused && rewind(),
  });

  // --- Visuali --------------------------------------------------------------
  const VIEWS = ["terza", "prima", "muso", "ruota", "elicottero", "cinema", "alto"];
  const VIEW_LABELS = {
    terza: "Terza persona",
    prima: "Prima persona",
    muso: "Sul muso",
    ruota: "Dalla ruota",
    elicottero: "Elicottero",
    cinema: "Cinematografica",
    alto: "Dall'alto",
  };
  // visuale: quella usata l'ultima volta (ricordata nelle impostazioni)
  const savedView = window.GameSettings.settings.hud.view;
  let view = VIEWS.includes(savedView) ? savedView : VIEWS.includes(cfg.CAMERA_DEFAULT) ? cfg.CAMERA_DEFAULT : "terza";
  let camHeading = cfg.START_HEADING_DEG;

  function nextView() {
    view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length];
    applyView();
    SET.hud.view = view;
    window.GameSettings.save();
  }

  // Sguardo attorno all'auto in terza persona: trascinando col mouse sulla
  // scena o con la levetta destra del joystick la telecamera gira attorno
  // all'auto; lasciando torna dietro. Tenendo Y si guarda indietro.
  let orbitYaw = 0; // gradi in più rispetto alla direzione dell'auto
  let orbitDrag = null;
  function orbitTarget() {
    if (modi && modi.replaying) return modi.replayYaw();
    if (keys["KeyY"]) return 180;
    // guardare ai lati: virgola a sinistra, punto a destra (tenuti)
    if (keys["Comma"]) return -90;
    if (keys["Period"]) return 90;
    const look = extraControls.look ? extraControls.look() : 0;
    if (Math.abs(look) > 0.15) return look * 150;
    return null;
  }

  function applyView() {
    hudView.textContent = VIEW_LABELS[view];
    carAudio.setInterior(view === "prima");
    // nebbia tarata sulla visuale (vedi world.js): in prima persona e sul
    // muso il punto guardato è vicino, la nebbia va allontanata
    try {
      world.fogScale = view === "prima" || view === "muso" || view === "ruota" ? 4.5 : 1;
    } catch (e) {} // all'avvio il mondo può non esserci ancora
    // In prima persona l'auto esterna sparisce e compare il cofano visto da dentro.
    if (car3d) car3d.setVisible(onFoot.active || (view !== "prima" && view !== "muso"));
    cinemaSpot = null;
    heliPos = null;
    hoodView.setVisible(view === "prima" && !car.isBike && !onFoot.active);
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
    // in prima persona campo più largo (dal posto di guida si vede di più
    // ai lati); poi si allarga ancora con la velocità
    const target = baseFov + (view === "prima" ? 20 : 0) + (SET.hud.reduceMotion ? 0 : fast * 16);
    const next = tr.fov + (target - tr.fov) * Math.min(1, 3 * dt);
    if (Math.abs(next - tr.fov) > 0.01) tr.fov = next;
  }

  // Inquadratura cinematografica: punti fissi a lato della strada davanti
  // all'auto; quando l'auto è passata oltre se ne sceglie uno nuovo.
  let wheelZoom = 22.5; // zoom della visuale dalla ruota (corretto dalla quota)
  // Scossa della telecamera negli urti (127): breve, più forte negli urti
  // forti; niente con "meno movimento".
  let shakeT = 0;
  let shakeK = 0;
  let shakeImpacts = 0;
  function shakeNow(dt) {
    if (car.impactCount !== shakeImpacts) {
      shakeImpacts = car.impactCount;
      if (car.lastImpact > 3 && !SET.hud.reduceMotion) {
        shakeT = 0.45;
        shakeK = Math.min(1, car.lastImpact / 15);
      }
    }
    if (shakeT <= 0) return [0, 0];
    shakeT -= dt;
    const a = shakeK * Math.max(0, shakeT / 0.45);
    const t = performance.now() / 1000;
    return [Math.sin(t * 61) * 2.2 * a, Math.sin(t * 47 + 1.3) * 1.6 * a];
  }
  let thirdOcclZoom = 0; // zoom in più in terza persona per non finire dietro un palazzo

  // Di quanto avvicinare la telecamera (in livelli di zoom) perché nessun
  // palazzo stia fra lei e l'auto. Raggio dal tetto dell'auto (1,5 m) alla
  // telecamera: se attraversa un palazzo più alto del raggio in quel punto,
  // la telecamera va portata davanti a quel punto (con 2 m di margine).
  function cameraBlockZoom() {
    let pos;
    try {
      pos = map.getFreeCameraOptions().position;
    } catch (e) {
      return 0;
    }
    if (!pos) return 0;
    const ll = pos.toLngLat();
    const [cx, cy] = origin.toLocal(ll.lng, ll.lat);
    const alt = pos.toAltitude();
    const dx = cx - car.x;
    const dy = cy - car.y;
    const len = Math.hypot(dx, dy);
    if (!(len > 1) || !Number.isFinite(alt)) return 0;
    const h0 = 1.5;
    let first = 1;
    const bb = { minX: Math.min(car.x, cx), minY: Math.min(car.y, cy), maxX: Math.max(car.x, cx), maxY: Math.max(car.y, cy) };
    for (const b of buildingsNear(bb)) {
      const r = b.ring;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const ex = r[i][0] - r[j][0];
        const ey = r[i][1] - r[j][1];
        const den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const s = ((r[j][0] - car.x) * ey - (r[j][1] - car.y) * ex) / den;
        const u = ((r[j][0] - car.x) * dy - (r[j][1] - car.y) * dx) / den;
        if (s <= 0.02 || s >= first || u < 0 || u > 1) continue;
        const rayH = h0 + (alt - h0) * s;
        if (b.height > rayH) first = s;
      }
    }
    if (first >= 1) return 0;
    const keep = Math.max(0.18, first - 2 / len); // parte della distanza che resta
    return Math.min(2.5, Math.log2(1 / keep));
  }

  let cinemaSpot = null;
  let firstZoom = 22; // zoom della prima persona (corretto da solo, vedi updateCamera)
  let heliPos = null;

  function updateCamera(dt) {
    if (onFoot.active) {
      onFoot.camera(dt);
      return;
    }
    updateFov(dt);
    // La telecamera insegue la direzione dell'auto con un leggero ritardo:
    // in curva si vede l'auto girare, e dopo un urto la vista non frusta.
    // In terza persona guarda in parte dove l'auto sta andando davvero: in
    // derapata si vede l'auto di traverso invece di restarle incollati dietro.
    const target = view === "terza" ? car.headingDeg + 0.5 * car.slipAngleDeg : car.headingDeg;
    const diff = ((target - camHeading + 540) % 360) - 180;
    // terza persona: ritardo regolabile nelle Opzioni (0 = incollata, 1 = morbida)
    const lag = SET.hud.camLag === undefined ? 0.5 : SET.hud.camLag;
    const rate = view === "prima" || view === "muso" || view === "ruota" ? 14 : view === "elicottero" ? 1.5 : 9 - lag * 8;
    camHeading = (camHeading + diff * Math.min(1, rate * dt) + 360) % 360;
    const h = (camHeading * Math.PI) / 180;
    const fwdX = Math.sin(h);
    const fwdY = Math.cos(h);

    if (view === "terza") {
      // giro attorno all'auto (mouse, levetta, Y); senza, torna dietro piano
      const ot = orbitTarget();
      if (!orbitDrag) {
        const wantYaw = ot === null ? 0 : ot;
        const dYaw = ((wantYaw - orbitYaw + 540) % 360) - 180;
        orbitYaw += dYaw * Math.min(1, dt * (ot === null ? 2.5 : 8));
      }
      const oh = ((camHeading + orbitYaw) * Math.PI) / 180;
      const ahead = cfg.THIRD_AHEAD_M * Math.max(0, Math.cos((orbitYaw * Math.PI) / 180));
      const baseZoom = cfg.THIRD_ZOOM + (SET.hud.thirdZoom || 0) - (SET.hud.reduceMotion ? 0 : Math.max(0, Math.min(1, (car.speedKmh - 90) / 110)) * 0.7);
      const center = origin.toLngLat(car.x + Math.sin(oh) * ahead, car.y + Math.cos(oh) * ahead);
      const sh = shakeNow(dt);
      map.jumpTo({ center, bearing: (camHeading + orbitYaw + sh[0] + 360) % 360, zoom: baseZoom, pitch: Math.max(30, Math.min(80, (SET.hud.thirdPitch || cfg.THIRD_PITCH) + sh[1])) });
      // Palazzo fra l'auto e la telecamera: la telecamera si avvicina (zoom)
      // finché l'auto torna visibile; quando il palazzo non c'è più si
      // riallontana piano.
      const want = cameraBlockZoom();
      thirdOcclZoom += (want - thirdOcclZoom) * Math.min(1, dt * (want > thirdOcclZoom ? 8 : 1.2));
      if (thirdOcclZoom > 0.01) map.jumpTo({ zoom: Math.min(22.5, baseZoom + thirdOcclZoom) });
    } else if (view === "ruota") {
      // telecamera bassa accanto alla ruota anteriore, guarda avanti lungo la fiancata
      const eye = 0.75;
      const pitch = cfg.FIRST_PITCH || 85;
      const ahead = eye * Math.tan((pitch * Math.PI) / 180);
      const rx = Math.cos(h); // destra dell'auto (est per heading nord)
      const ry = -Math.sin(h);
      // un po' fuori dalla fiancata e poco dietro la ruota anteriore
      const side = car.halfWidth + 0.75;
      const ex = car.x - fwdX * (car.halfLength * 0.7) + rx * side;
      const ey = car.y - fwdY * (car.halfLength * 0.7) + ry * side;
      const sh = shakeNow(dt);
      // dietro la ruota posteriore, sguardo girato di 18° verso l'auto: la
      // fiancata e le ruote attraversano l'inquadratura, con la strada davanti
      const yaw = ((camHeading - 18) * Math.PI) / 180;
      map.jumpTo({ center: origin.toLngLat(ex + Math.sin(yaw) * ahead, ey + Math.cos(yaw) * ahead), bearing: (camHeading - 18 + sh[0] + 360) % 360, pitch, zoom: wheelZoom });
      const got = map.getFreeCameraOptions().position.toAltitude();
      if (got > 0.05 && Number.isFinite(got)) {
        const fix = Math.log2(got / eye);
        if (Math.abs(fix) > 0.002) {
          wheelZoom = Math.max(18, Math.min(23.8, wheelZoom + fix));
          map.jumpTo({ zoom: wheelZoom });
        }
      }
    } else if (view === "prima" || view === "muso") {
      // Occhi all'altezza vera di chi guida. La telecamera "libera" di Mapbox
      // non scende sotto ~4,45 m; jumpTo con inclinazione a 85° sì: il centro
      // della mappa è il punto di strada guardato, a eye·tan(85°) davanti, e lo
      // zoom fissa la distanza. Lo zoom giusto si corregge a ogni fotogramma
      // leggendo la quota avuta (la quota dimezza a ogni livello di zoom).
      const eyeTable = cfg.FIRST_EYE_M || {};
      const eye = view === "muso" ? 0.9 : eyeTable[look.modelId] || 1.2;
      const fwd = view === "muso" ? car.halfLength + 0.5 : 0.3;
      const pitch = cfg.FIRST_PITCH || 85;
      const ahead = eye * Math.tan((pitch * Math.PI) / 180);
      const ex = car.x + fwdX * fwd;
      const ey = car.y + fwdY * fwd;
      map.jumpTo({ center: origin.toLngLat(ex + fwdX * ahead, ey + fwdY * ahead), bearing: camHeading, pitch, zoom: firstZoom });
      const got = map.getFreeCameraOptions().position.toAltitude();
      if (got > 0.05 && Number.isFinite(got)) {
        const fix = Math.log2(got / eye);
        if (Math.abs(fix) > 0.002) {
          firstZoom = Math.max(18, Math.min(23.5, firstZoom + fix));
          map.jumpTo({ zoom: firstZoom });
        }
      }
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
        pitch: SET.hud.topPitch === undefined ? cfg.PITCH : SET.hud.topPitch, // inclinazione nelle Opzioni
      });
    }
  }

  // --- Collisioni con gli edifici ------------------------------------------
  // Le sagome si leggono dai dati caricati della mappa (non da ciò che è
  // disegnato a schermo), così funzionano in ogni visuale. Si rileggono
  // qualche volta al secondo e si tengono solo quelle vicine all'auto.
  const CACHE_REFRESH_S = 0.25;
  const CACHE_RADIUS_M = 120;
  const ROADS_RADIUS_M = 185;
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
    const fo = focus();
    const cx = (onFoot.active ? fo.x : car.x + Math.max(-40, Math.min(40, vx * 2)));
    const cy = (onFoot.active ? fo.y : car.y + Math.max(-40, Math.min(40, vy * 2)));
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
        list.push({ ring: localRing, bbox, height: Number(p.height) || 8 });
      }
    }
    buildingCache = list;
    buildingGrid = buildGrid(list);
    // strade e dati del mondo fino a 185 m: l'arredo si mette fino a 150 m e
    // deve conoscere tutte le strade intorno, o un palo può finire su una via
    // laterale non ancora letta (i palazzi per le collisioni restano a 120 m)
    world.refresh(ROADS_RADIUS_M, fo.x, fo.y);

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
        if (b.vehicle) {
          // urto con le masse vere: anche l'altro si sposta e gira
          const v = b.vehicle;
          const vel = v.free ? [v.free.vx, v.free.vy] : [v.hx * v.speed, v.hy * v.speed];
          const res = car.applyImpact(result.mtv, { material: "veicolo", mass: v.mass || 1200, vel });
          traffic.hitVehicle(v, res, result.mtv, result.point);
        } else {
          const material = b.kind || (b.height !== undefined ? "palazzo" : "muro");
          const res = car.applyImpact(result.mtv, { material });
          if (res.broken) {
            world.breakObstacle(b);
            flashMessage("Recinzione sfondata");
            const fxs = car3d && car3d.effects();
            if (fxs && result.point) fxs.debris(result.point[0], result.point[1], 10, 0, 0);
          }
        }
        if (result.point) car.setImpactPoint(result.point[0], result.point[1]);
        shape = car.getShape();
        carBbox = window.CollisionUtils.bboxOf(shape.corners);
      }
    }
    // 1.1.0: il cassone del rimorchio contro palazzi e muri (non i veicoli)
    const tShape = car.trailerShape && car.trailerShape();
    if (tShape) {
      const tBox = window.CollisionUtils.bboxOf(tShape.corners);
      const tSolids = inTunnel ? [] : buildingsNear(tBox).slice();
      for (const o of world.data.obstacles) if (!(onBridge && o.kind === "acqua")) tSolids.push(o);
      for (const b of tSolids) {
        if (!window.CollisionUtils.bboxIntersects(tBox, b.bbox, 0.5)) continue;
        const r2 = window.CollisionUtils.collideCarPolygon(tShape, b.ring);
        if (r2) car.trailerPush(r2.mtv);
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
  // Navigazione in più (src/nav.js): voce, tappe, preferiti, traccia, stili, link
  const nav = window.Nav.create({
    map,
    origin,
    guide,
    audio: () => carAudio,
    hooks: {
      goTo: (lngLat, name) => goTo(lngLat, name),
      teleport: (lngLat, name) => teleport(lngLat, name),
      setStart(lngLat, name) {
        SET.start = { name, lng: lngLat[0], lat: lngLat[1], heading: 0, user: true };
        window.GameSettings.save();
        teleport(lngLat, name);
      },
      routeChanged() {
        startTrip();
        nav.startTrip();
        setMapStatus(`Percorso scelto: ${routeSummary()}. Premi M per partire.`);
        renderRouteOptions();
      },
      openMap: () => {
        if (!mapMode) toggleMapMode();
      },
      pois: () => (world && world.data && world.data.pois) || [],
      here: () => focus(),
      status: (t) => setMapStatus(t),
      toast: (t) => toast(t),
    },
  });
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

  // Nomi delle vie: solo sulla mappa (M), mai mentre si guida; nel gioco la
  // via la dice il navigatore. showRoadLabels è un'opzione dello stile Standard.
  function setRoadLabels(on) {
    try {
      map.setConfigProperty("basemap", "showRoadLabels", !!on);
    } catch (e) {}
  }

  function toggleMapMode() {
    mapMode = !mapMode;
    if (window.UiSound) window.UiSound.play(mapMode ? "open" : "back");
    setRoadLabels(mapMode);
    document.body.classList.toggle("map-mode", mapMode);
    nav.setMapMode(mapMode);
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

  async function goTo(lngLat, name) {
    pickedPoint = lngLat;
    btnTeleport.hidden = false;
    nav.onDestination(lngLat, name);
    guide.setDestination(lngLat);
    btnClearRoute.hidden = false;
    setMapStatus("Calcolo del percorso…");
    try {
      await guide.plan(carLngLat(), gameTimeS);
      startTrip();
      nav.startTrip();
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
    if (nav.handleMapClick([e.lngLat.lng, e.lngLat.lat])) return;
    if (modi && modi.editorClick([e.lngLat.lng, e.lngLat.lat])) return;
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
          goTo(r.lngLat, r.name);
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
      SET.start = { name, lng: lngLat[0], lat: lngLat[1], heading: 0, user: true };
      window.Career.setResume(null);
      window.Career.save();
      window.GameSettings.save();
      window.GameSettings.saveStats();
      location.reload();
      return;
    }
    if (onFoot.active) leaveFoot(true);
    footAct.reset();
    car.x = x;
    car.y = y;
    car.u = car.v = car.r = 0;
    car.drift = 0;
    rewindBuf.length = 0;
    skidActive = null;
    buildingCache = [];
    buildingGrid = new Map();
    cacheAge = Infinity;
    carMarker.setLngLat(lngLat);
    // Percorso del GPS dopo il salto. Prima restava quello vecchio: se il
    // punto scelto era anche la meta (clic sulla mappa, poi "Porta l'auto
    // qui") l'auto ci cadeva sopra e il navigatore diceva "Sei arrivato",
    // contando pure il viaggio come fatto.
    if (guide.destination) {
      const [dx, dy] = origin.toLocal(guide.destination[0], guide.destination[1]);
      if (Math.hypot(dx - x, dy - y) < 60) {
        // portati sulla meta: niente arrivo, il percorso non serve più
        guide.clear();
        trip = null;
        navPanel.hidden = true;
        btnClearRoute.hidden = true;
        routeOptionsEl.innerHTML = "";
        setMapStatus(`Auto spostata: ${name}. Premi M per guidare.`);
        return;
      }
      // meta altrove: il percorso si rifà dal punto nuovo, viaggio da capo
      trip = null;
      guide
        .plan(lngLat, gameTimeS)
        .then(() => {
          startTrip();
          renderRouteOptions();
        })
        .catch(() => {});
    }
    setMapStatus(`Auto spostata: ${name}. Premi M per guidare.`);
  }

  btnClearRoute.addEventListener("click", () => {
    guide.clear();
    nav.onClear();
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
  const navNextStreet = document.getElementById("nav-next-street");
  let navDinged = null; // manovra già annunciata col "ding"
  let navNext = null; // { point, distance } della prossima svolta
  const navStreet = document.getElementById("nav-street");
  function updateNavigation(dt) {
    guide.animate(dt);
    updateTrip(dt);
    navAge += dt;
    if (navAge < 0.15) return;
    navAge = 0;
    const p = guide.progress(car.x, car.y);
    nav.update(dt, { x: car.x, y: car.y, speedKmh: car.speedKmh, progress: p });
    if (!p || p.arrived || !p.joined || p.offRoute) navNext = null;
    // via della prossima svolta e via in cui si è (solo sul percorso)
    const onRoute = p && !p.arrived && p.joined && !p.offRoute;
    navNextStreet.hidden = !(onRoute && p.nextStreet && p.next.type !== "arrive");
    if (!navNextStreet.hidden) navNextStreet.textContent = `→ ${p.nextStreet}`;
    navStreet.hidden = !(onRoute && p.currentStreet);
    if (!navStreet.hidden) navStreet.textContent = `Sei in ${p.currentStreet}`;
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
      if (trip && !trip.done) {
        finishTrip();
        nav.onArrive();
      }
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
    // "ding" discreto a 90 m dalla svolta, una volta per manovra
    if (p.nextDistance < 90 && p.next !== navDinged && p.next.type !== "arrive") {
      navDinged = p.next;
      if (!nav.voiceOn()) carAudio.playNavDing();
    }
    navNext = { point: p.nextPoint, distance: p.nextDistance };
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
  let indicatorTime = 0;
  let autoHazard = 0;
  let smokeAcc = 0;
  let sparkAcc = 0;
  let lastFxImpact = 0;

  function updateCarVisuals(dt, input) {
    if (!car3d) return;
    const st = car3d.state;
    st.phys = car; // 1.1: fisica per scarico, fiammate, nitro, dischi, antenna, rimorchio
    st.gas = Math.abs(input.throttle || 0); // acceleratore come in audio.js (fiammate)
    const wheelR = window.CarModels.CAR_MODELS[look.modelId].body.wheelR;
    st.steer = car.steer;
    st.wheelSpinRate = car.u / wheelR + (car.wheelSpin > 0 ? Math.sign(car.u || 1) * car.wheelSpin * 40 : 0);
    if (car.wheelsLocked) st.wheelSpinRate = 0;
    // molle morbide = più beccheggio e rollio; furgone (baricentro alto) rolla
    // di più; la moto si impenna un poco in partenza e affonda in frenata;
    // sui dossi la cassa beccheggia
    const soft = 1.4 - 0.8 * car.setup.springs;
    const tall = car.cgHeight / 0.55;
    const pk = car.isBike ? 0.02 : 0.007;
    const pmax = car.isBike ? 0.15 : 0.05;
    st.pitch = Math.max(-pmax, Math.min(pmax, -car.ax * pk * soft - car.heaveVel * 0.02));
    st.roll = Math.max(-0.09, Math.min(0.09, car.ay * 0.006 * soft * tall));
    // frenata d'emergenza: quattro frecce per qualche secondo
    if (car.ax < -7 && car.speedKmh > 55 && indicator === 0) {
      indicator = 2;
      autoHazard = 3;
    }
    if (autoHazard > 0) {
      autoHazard -= dt;
      if (autoHazard <= 0 && indicator === 2) indicator = 0;
    }
    // a piedi l'auto è parcheggiata: stop spenti (prima restavano accesi col freno a mano)
    st.brake = !onFoot.active && !destroyed && (input.brake > 0.05 || input.handbrake || (car.gear === 0 && input.throttle === 0 && car.u < -0.3));
    indicatorTime = indicator === -1 || indicator === 1 ? indicatorTime + dt : 0;
    if (indicatorTime > 12) indicator = 0;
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
    st.night = world.night || world.preset === "dusk" || inTunnel;
    // ribaltamento (auto) o piega (moto)
    if (car.isBike) {
      st.tilt = -car.lean;
      st.tiltPivot = false;
    } else {
      st.tilt = car.roll > 0 ? -car.rollSide * car.roll : 0;
      st.tiltPivot = true;
    }
    st.heave = Math.max(-0.08, Math.min(0.12, car.heave)) + (car.airHeight || 0); // in volo l'auto si alza
    st.flat = car.punctured;
    st.wipers = world.weather === "pioggia" || world.weather === "neve";
    hoodView.setWipers(st.wipers);
    // sporco: fuori strada si impolvera, la pioggia la lava
    if (world.surface === "prato" || world.surface === "sterrato") dirt = Math.min(1, dirt + (car.speedKmh / 3.6) * dt * 0.004);
    if (world.weather === "pioggia") dirt = Math.max(0, dirt - dt * 0.012);
    st.dirt = dirt;
    st.siren = playerSiren;

    const fx = car3d.effects();
    if (!fx) return;
    updateWheelFx(dt, fx);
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
        const lx = dx * s.right[0] + dy * s.right[1];
        const lz = dx * s.fwd[0] + dy * s.fwd[1];
        if (!car.isBike || car.lastImpact > 6) car3d.dent(lx, lz, car.lastImpact / 3);
        onCrash(p, lx, lz, fx);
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

  // Aspetto scelto nel garage (modello, colore, targa, vernice, cerchi,
  // livrea). Si può guidare per un po' un'altra auto (presa in strada,
  // ambulanza della missione): `look` è quella che si guida adesso.
  const look = { modelId: "utilitaria", color: "#c8161b", plate: "TC 001 AB" };
  let usingOwnCar = true;
  function lookFor3d() {
    if (!usingOwnCar) return Object.assign({}, look);
    return Object.assign({}, look, { finish: SET.look.finish, rims: SET.look.rims, livery: SET.look.livery });
  }
  function applyLook(next) {
    for (const k of Object.keys(look)) if (!(k in next)) delete look[k];
    Object.assign(look, next);
    window.CarModels.applyCarPhysics(car, look.modelId);
    car.setup = Object.assign({}, SET.setup);
    carAudio.setProfile(look.modelId); // motore e clacson del mezzo
    if (car3d) car3d.setLook(lookFor3d());
    hoodView.setLook(look.modelId, look.color);
    applyView();
  }
  // Un'altra auto per un po' (null = di nuovo la propria del garage).
  function setTempLook(next) {
    usingOwnCar = !next;
    applyLook(next || SET.look);
    playerSirenAvailable = !!(next && next.emergency);
    if (!next) setSiren(false);
  }
  let playerSiren = false;
  let playerSirenAvailable = false;
  function setSiren(on) {
    playerSiren = on;
    carAudio.setVoice("player-siren", on ? "sirena-ambulanza" : null, on);
  }

  // --- Mondo: luce, meteo, superfici, ostacoli in più --------------------
  const world = window.World.create(map, origin, car, carAudio, () => car3d, hoodView);
  world.setBuildingsProvider((bb) => buildingsNear(bb));
  const fx = window.Fx2D.create();
  const C = window.Career;
  const onFoot = window.OnFoot.create({ map, origin, getCar3d: () => car3d, buildingsNear: (bb) => buildingsNear(bb) });
  let destroyed = false;
  let dirt = 0;
  const rewindBuf = [];
  // Chi sta giocando: l'auto, o la persona a piedi.
  function focus() {
    if (onFoot.active) return { x: onFoot.pos.x, y: onFoot.pos.y, speedKmh: onFoot.speedKmh, onFoot: true };
    return { x: car.x, y: car.y, speedKmh: car.speedKmh, onFoot: false };
  }
  function applyWorldSettings() {
    world.applySettings();
  }

  // --- Traffico, pedoni, polizia e missioni --------------------------------
  let modi = null; // modalità di gioco (src/modi.js), creato dopo le missioni
  const traffic = window.Traffic.create({
    car,
    world,
    audio: carAudio,
    origin,
    getCar3d: () => car3d,
    message: (t) => flashMessage(t),
    buildings: () => buildingCache,
    buildingsNear: (bb) => buildingsNear(bb),
    focus,
    hidden: () => hiddenNow,
    inTunnel: () => inTunnel,
    playerSiren: () => playerSiren,
    hornOn: () => carAudio.hornOn,
    benches: () => (props ? props.benches() : []),
    onHelp() {
      const r = C.reward(25, 60, conditions());
      toast(`Hai aiutato un automobilista: +${r.money} €`);
    },
    speedLimit: () => currentLimit,
    onBusted() {
      C.fine(50, "arresto");
      toast("Fermato dalla polizia: multa di 50 € (soldi del gioco)");
      if (missions) missions.onBusted();
    },
    onEscape() {
      C.addXp(80, "fuga");
      toast("Polizia seminata: +80 punti esperienza");
      if (missions) missions.onEscape();
    },
    onVehicleHit(v) {
      if (missions) missions.onVehicleHit(v);
      if (modi) modi.onVehicleHit(v);
    },
  });
  extraSolids = () => traffic.solids();

  // --- Oggetti e posti lungo le strade ---
  let hiddenNow = false;
  const props = window.Props.create({
    car,
    world,
    getCar3d: () => car3d,
    message: (t) => flashMessage(t),
    buildingsNear: (bb) => buildingsNear(bb),
    onFine(amount, text) {
      C.fine(amount, "multa");
      toast(text);
    },
    onZone(key, kmh) {
      const before = C.recordZone(key, kmh);
      if (kmh > before) {
        C.addXp(40, "zona");
        toast(`Zona di velocità: ${Math.round(kmh)} km/h di media · ${before ? `nuovo record (prima ${Math.round(before)})` : "primo record"}`);
      } else {
        toast(`Zona di velocità: ${Math.round(kmh)} km/h di media · record ${Math.round(before)}`);
      }
    },
    onPlace() {},
  });

  function conditions() {
    return { night: world.night, badWeather: world.weather !== "sereno" };
  }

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
    nav.onClear();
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
    if (minimap.setNorthUp) minimap.setNorthUp(!!SET.hud.minimapNorth);
    document.body.classList.toggle("minimap-piccola", SET.hud.minimapSize === "piccola");
    document.body.classList.toggle("minimap-grande", SET.hud.minimapSize === "grande");
    document.body.classList.toggle("no-screenfx", SET.hud.screenFx === false);
    document.body.classList.toggle("reduce-motion", !!SET.hud.reduceMotion);
  }

  // Qualità grafica (Opzioni): bassa = niente effetti sullo schermo, meno
  // traffico e pedoni; media = un po' meno traffico; alta = come prima.
  function applyGraphics() {
    const q = (SET.graphics && SET.graphics.quality) || "alta";
    document.body.classList.toggle("q-bassa", q === "bassa");
    const k = q === "bassa" ? 0.6 : q === "media" ? 0.85 : 1;
    if (traffic && traffic.setQuality) traffic.setQuality(k);
    graphicsScale = k;
    if (typeof map.setPixelRatio === "function") map.setPixelRatio(q === "bassa" ? 1 : q === "media" ? Math.min(1.5, window.devicePixelRatio || 1) : window.devicePixelRatio || 1);
  }
  let graphicsScale = 1;

  function applyAllSettings() {
    Object.assign(car.assists, SET.assists);
    applyLook(SET.look);
    car.setup = Object.assign({}, SET.setup);
    applyAudioSettings();
    applyHudSettings();
    applyWorldSettings();
    applyGraphics();
  }

  let deferredInstall = null; // richiesta di installazione come app (PWA)
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstall = e;
  });

  let firstPlay = true;
  let orbit = null; // passaggio dolce dalla visuale di guida all'orbita della pausa
  const menu = window.GameUI.create({
    onPlay() {
      loadingEl.classList.add("done");
      if (firstPlay) {
        firstPlay = false;
        camHeading = car.headingDeg;
        const bonus = C.dailyBonus ? C.dailyBonus() : 0;
        if (bonus) setTimeout(() => toast(`Premio del giorno: +${bonus} € del gioco`), 1200);
        if (resumeMission) setTimeout(() => missions.start(resumeMission, true), 2500);
      }
    },
    onOpen() {
      paused = true;
      nav.stopVoice();
      // la telecamera parte da dove è e scivola nell'orbita attorno all'auto
      orbit = { t: 0, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
      previewBearing = orbit.bearing;
      // in prima persona l'auto è nascosta: in pausa si vede da fuori
      if (car3d) car3d.setVisible(true);
      hoodView.setVisible(false);
      for (const k of Object.keys(keys)) keys[k] = false;
      carAudio.setHorn(false);
      carAudio.setPaused(true);
    },
    onClose() {
      paused = false;
      applyView(); // torna la visuale scelta (auto o abitacolo)
      carAudio.start();
      carAudio.setPaused(document.hidden || mapMode);
      lastTime = performance.now();
    },
    onLook(next) {
      usingOwnCar = true;
      playerSirenAvailable = false;
      applyLook(next);
      if (car3d) car3d.repair();
      car.repairAll();
      car.engineOn = true;
      C.damage = 0;
      hoodView.setCrack(0);
      destroyed = false;
    },
    onSetup(st) {
      car.setup = Object.assign({}, st);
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
    // Opzioni → "Parti dalla mia posizione": chiede la posizione al browser
    startHere() {
      if (!navigator.geolocation) {
        toast("Questo browser non dà la posizione");
        return;
      }
      toast("Chiedo la posizione al browser…");
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          SET.start = { name: "La tua posizione", lng: pos.coords.longitude, lat: pos.coords.latitude, heading: 0, user: true };
          window.GameSettings.save();
          C.setResume(null);
          C.save();
          location.reload();
        },
        () => toast("Posizione non disponibile: scegli un posto dalla mappa (M)"),
        { timeout: 15000 }
      );
    },
    onGraphics() {
      applyGraphics();
    },
    onHud() {
      applyHudSettings();
    },
    missions() {
      return window.Missions ? window.Missions.list() : [];
    },
    onMission(id) {
      if (missions) missions.start(id);
      loadingEl.classList.add("done");
      firstPlay = false;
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
  const SESSION = (window.TinySession = { distanceM: 0, driveTimeS: 0, topSpeedKmh: 0, startedAt: Date.now() });
  let recordPending = 0;
  let recordAge = 0;
  let xpDist = 0;
  let driftTime = 0;
  let lastStatsImpact = 0;
  function updateStats(dt) {
    const v = car.speedKmh;
    STATS.distanceM += (v / 3.6) * dt;
    xpDist += (v / 3.6) * dt;
    if (xpDist > 100) {
      xpDist -= 100;
      C.addXp(1, "strada");
    }
    if (v > 1) STATS.driveTimeS += dt;
    // questa partita: strada, tempo e velocità massima (Statistiche)
    SESSION.distanceM += (v / 3.6) * dt;
    if (v > 1) SESSION.driveTimeS += dt;
    if (v > SESSION.topSpeedKmh) SESSION.topSpeedKmh = v;
    if (v > STATS.topSpeedKmh) {
      // nuovo record di sempre: si annuncia quando smette di salire
      if (STATS.topSpeedKmh > 60) recordPending = v;
      STATS.topSpeedKmh = v;
      recordAge = 0;
    }
    recordAge += dt;
    if (recordPending && recordAge > 2.5) {
      toast(`Nuovo record di velocità: ${Math.round(recordPending)} km/h`);
      recordPending = 0;
    }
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
        C.addXp(driftTime * 15, "derapata");
        if (driftTime > STATS.bestDriftS) STATS.bestDriftS = driftTime;
        if (missions) missions.onDrift(driftTime);
        comboEvent("Derapata", driftTime * 120);
      }
      driftTime = 0;
    }
    statsSaveAge += dt;
    if (statsSaveAge > 5) {
      statsSaveAge = 0;
      window.GameSettings.saveStats();
      // si salva solo su una strada, così alla ripresa non si parte dentro un palazzo
      const onRoadNow = world.nearestRoad(car.x, car.y, 8, (r) => props.DRIVABLE.has(r.cls));
      if (!destroyed && !onFoot.active && !car.overturned && onRoadNow) C.setResume(Object.assign({ heading: car.headingDeg, mission: activeMission }, (() => { const ll = origin.toLngLat(car.x, car.y); return { lng: ll[0], lat: ll[1] }; })()));
      C.tick();
    }
  }
  window.addEventListener("pagehide", () => window.GameSettings.saveStats());

  // --- Sorpassi al pelo e combo ---------------------------------------------
  // Passare accanto a un veicolo a meno di un metro, sopra i 60 km/h e senza
  // toccarlo, vale punti; derapate e sorpassi entro 5 s l'uno dall'altro si
  // sommano con un moltiplicatore (fino a ×5). Finita la serie si incassa;
  // un urto la fa perdere.
  const comboEl = document.createElement("div");
  comboEl.id = "combo";
  comboEl.hidden = true;
  document.body.appendChild(comboEl);
  const passTrack = new Map(); // veicolo → posizione avanti/indietro rispetto all'auto
  let combo = null; // { points, mult, timer, last }
  let comboImpacts = 0;
  let stuntAge = 0;

  function comboEvent(label, points) {
    if (onFoot.active || destroyed) return;
    if (!combo) combo = { points: 0, mult: 0, timer: 0, last: label };
    combo.mult = Math.min(5, combo.mult + 1);
    combo.points += points * combo.mult;
    combo.timer = 5;
    combo.last = label;
    comboImpacts = car.impactCount;
    showCombo();
  }
  function showCombo() {
    comboEl.hidden = !combo;
    if (!combo) return;
    comboEl.textContent = `${combo.last}${combo.mult > 1 ? ` ×${combo.mult}` : ""} · ${Math.round(combo.points)}`;
    comboEl.style.setProperty("--left", String(Math.max(0, combo.timer / 5)));
    comboEl.classList.remove("pop");
    void comboEl.offsetWidth; // riparte l'animazione
    comboEl.classList.add("pop");
  }
  function endCombo(lost) {
    if (!combo) return;
    const pts = Math.round(combo.points);
    if (lost) {
      toast(`Combo persa nell'urto (${pts} punti)`);
    } else {
      const money = Math.max(1, Math.round(pts / 40));
      C.addMoney(money, "combo");
      C.addXp(pts / 25, "combo");
      if (pts > (STATS.bestCombo || 0)) STATS.bestCombo = pts;
      toast(`Combo ×${combo.mult}: ${pts} punti, +${money} €${pts >= (STATS.bestCombo || 0) && combo.mult > 1 ? " · record" : ""}`);
    }
    combo = null;
    comboEl.hidden = true;
  }

  function updateStunts(dt) {
    if (combo) {
      combo.timer -= dt;
      comboEl.style.setProperty("--left", String(Math.max(0, combo.timer / 5)));
      if (car.impactCount !== comboImpacts && car.lastImpact > 2) endCombo(true);
      else if (combo.timer <= 0) endCombo(false);
    }
    stuntAge += dt;
    if (stuntAge < 1 / 30) return;
    stuntAge = 0;
    if (onFoot.active || destroyed) {
      passTrack.clear();
      return;
    }
    const s = car.getShape();
    const fast = car.speedKmh > 60;
    const seen = new Set();
    for (const v of traffic.vehicles) {
      if (v.ghost) continue;
      const dx = v.x - car.x;
      const dy = v.y - car.y;
      if (Math.abs(dx) > 20 || Math.abs(dy) > 20) continue;
      seen.add(v);
      const fwd = dx * s.fwd[0] + dy * s.fwd[1];
      const side = dx * s.right[0] + dy * s.right[1];
      const prev = passTrack.get(v);
      passTrack.set(v, fwd);
      if (prev === undefined || !fast) continue;
      // appena passato all'altezza dell'auto, di fianco e vicino
      const gap = Math.abs(side) - car.halfWidth - 0.95;
      if (prev > 0 && fwd <= 0 && gap > 0.05 && gap < 1.0 && car.impactCount === comboImpacts) {
        STATS.nearMisses = (STATS.nearMisses || 0) + 1;
        comboEvent("Al pelo", 60 + (1 - gap) * 90 + Math.max(0, car.speedKmh - 60));
      }
    }
    for (const v of passTrack.keys()) if (!seen.has(v)) passTrack.delete(v);
    if (!combo) comboImpacts = car.impactCount;
  }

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
    conditions,
    toast: (t) => toast(t),
    setTempLook,
    setSiren,
    playerModel: () => look.modelId,
    hospital() {
      const h = props.nearestPlace("ospedale", car.x, car.y);
      return h && Math.hypot(h.x - car.x, h.y - car.y) < 1500 ? h : null;
    },
    onActive(id) {
      activeMission = id;
    },
  });
  let activeMission = null;
  // --- Cose da fare a piedi (piedi.js): 100 attività, taccuino col tasto O ---
  const footAct = window.FootActivities.create({
    foot: onFoot, car, world, props, traffic, career: C, origin,
    toast: (t) => toast(t),
    flash: (t) => flashMessage(t),
    getCar3d: () => car3d,
    buildingsNear: (bb) => buildingsNear(bb),
    missionActive: () => !!missions.active,
    fade: (fn) => fx.fade(fn),
    fuelOn: () => !!SET.world.fuel,
    carModel: () => look.modelId,
    bringCar(x, y, heading) {
      car.x = x;
      car.y = y;
      car.theta = heading;
      car.u = car.v = car.r = 0;
      car.steer = 0;
      car.drift = 0;
      rewindBuf.length = 0;
      skidActive = null;
    },
  });
  modi = window.Modi.create({
    car, traffic, world, origin, map, missions,
    getCar3d: () => car3d,
    message: (t) => flashMessage(t),
    toast: (t) => toast(t),
    navigateTo,
    clearRoute,
    speedLimit: () => currentLimit,
    indicator: () => indicator,
    onFoot: () => onFoot.active,
    audio: carAudio,
    placeCar(x, y, heading) {
      car.x = x;
      car.y = y;
      car.theta = heading;
      car.u = car.v = car.r = 0;
      car.steer = 0;
      car.drift = 0;
      rewindBuf.length = 0;
      skidActive = null;
      camHeading = car.headingDeg;
    },
  });
  minimapOthers = () => traffic.minimapDots().concat(missions.dots(), props.minimapDots(), postcardDots, footAct.minimapDots(), modi.minimapDots());

  // --- Caricamento: zona vista dall'alto e nome ---------------------------
  const loadingEl = document.getElementById("loading");
  const loadingText = document.getElementById("loading-text");
  document.getElementById("loading-name").textContent = resumeAt ? "Riparti da dove eri" : SET.start && SET.start.name ? SET.start.name : "Tiny Crime";
  let mapReady = false;
  let previewBearing = cfg.START_HEADING_DEG;

  // --- Messaggi grandi (soldi, livello, cartoline) -------------------------
  const toastEl = document.getElementById("toast");
  let toastTimer = null;
  // I messaggi fanno la fila: ognuno resta almeno 1,6 s prima del successivo,
  // così due avvisi ravvicinati non si cancellano a vicenda.
  const toastQueue = [];
  let toastShownAt = 0;
  function toast(text) {
    if (toastQueue.length && toastQueue[toastQueue.length - 1] === text) return;
    if (toastEl.textContent === text && toastEl.classList.contains("on")) return;
    toastQueue.push(text);
    if (toastQueue.length > 4) toastQueue.shift();
    pumpToast();
  }
  function pumpToast() {
    if (!toastQueue.length) return;
    const since = performance.now() - toastShownAt;
    if (toastEl.classList.contains("on") && since < 1600) {
      setTimeout(pumpToast, 1600 - since + 20);
      return;
    }
    toastEl.textContent = toastQueue.shift();
    toastEl.classList.add("on");
    toastShownAt = performance.now();
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("on"), toastQueue.length ? 1600 : 3200);
  }
  C.on((ev) => {
    if (ev.type === "level") toast(`Livello ${ev.level}!${ev.unlock ? ` Sbloccato: ${ev.unlock.label} (Garage)` : ""}`);
    else if (ev.type === "money" && ev.amount > 0 && ev.reason === "missione") flashMessage(`+${Math.round(ev.amount)} €`);
  });

  // --- A piedi e altre auto (tasto V) -------------------------------------
  function toggleFoot() {
    if (onFoot.active) {
      fx.fade(enterFromFoot);
      return;
    }
    if (car.speedKmh <= 3 || car.overturned || car.fallen) {
      fx.fade(exitToFoot);
      return;
    }
    exitToFoot();
  }
  function exitToFoot() {
    if (car.speedKmh > 3 && !car.overturned && !car.fallen) {
      flashMessage("Fermati per scendere");
      return;
    }
    if (!onFoot.start(car.x, car.y, car.theta)) return;
    car.engineOn = false;
    car.u = car.v = car.r = 0;
    carAudio.setHorn(false);
    applyView();
    flashMessage("A piedi: W/S cammina, A/D gira, Maiuscole corre, V per salire");
  }

  function leaveFoot(silent) {
    onFoot.stop();
    car.engineOn = !destroyed && !(SET.world.fuel && C.fuel <= 0);
    applyView();
    if (!silent) carAudio.playStarter();
  }

  function enterFromFoot() {
    const me = onFoot.pos;
    if (Math.hypot(me.x - car.x, me.y - car.y) < 3.6) {
      leaveFoot(false);
      return;
    }
    const v = traffic.vehicleToTake(me.x, me.y);
    if (!v) {
      flashMessage("Nessuna auto ferma qui vicino: avvicinati (V)");
      return;
    }
    // la propria auto resta parcheggiata dov'era
    const mine = usingOwnCar ? Object.assign({}, SET.look) : Object.assign({}, look);
    const parked = traffic.parkPlayerCar(mine, car.x, car.y, car.theta);
    if (parked) parked.ownCar = usingOwnCar;
    traffic.takeVehicle(v);
    car.x = v.x;
    car.y = v.y;
    car.theta = Math.atan2(v.hx, v.hy);
    car.u = car.v = car.r = 0;
    car.repairAll();
    rewindBuf.length = 0;
    if (v.parkedPlayer && v.ownCar) {
      setTempLook(null);
      flashMessage("Di nuovo sulla tua auto");
    } else {
      setTempLook(Object.assign({}, v.look));
      if (!v.parkedPlayer) {
        traffic.infraction(v.kind === "polizia" ? "Auto della polizia rubata" : "Furto d'auto", v.kind === "polizia" ? 3 : 1, v.kind !== "polizia");
        // l'allarme suona per qualche secondo
        let n = 0;
        const alarm = setInterval(() => {
          carAudio.setHorn(n % 2 === 0);
          if (++n >= 8) {
            clearInterval(alarm);
            carAudio.setHorn(false);
          }
        }, 350);
      }
    }
    leaveFoot(false);
  }

  // --- Riavvolgi 5 secondi (tasto B) ---------------------------------------
  let rewindAge = 0;
  function recordRewind(dt) {
    rewindAge += dt;
    if (rewindAge < 0.1) return;
    rewindAge = 0;
    rewindBuf.push({
      x: car.x, y: car.y, theta: car.theta, u: car.u, v: car.v, r: car.r, steer: car.steer, gear: car.gear, rpm: car.rpm,
      drift: car.drift, roll: car.roll, rollRate: car.rollRate, rollSide: car.rollSide, overturned: car.overturned, fallen: car.fallen, lean: car.lean,
      wheelDamage: car.wheelDamage.slice(), punctured: car.punctured.slice(), damage: C.damage, crack: crackLevel,
    });
    if (rewindBuf.length > 50) rewindBuf.shift();
  }
  function rewind() {
    if (onFoot.active || !rewindBuf.length) return;
    const s0 = rewindBuf[0];
    fx.fade(() => {
      const { damage, crack, ...phys } = s0;
      // si torna a prima dell'incidente: danni compresi
      if (damage < C.damage - 0.001) {
        C.damage = damage;
        if (car3d) car3d.repair();
        destroyed = false;
        car.engineOn = true;
      }
      crackLevel = crack;
      hoodView.setCrack(Math.round(crack * 10) / 10);
      Object.assign(car, phys);
      car.fallTimer = 0;
      rewindBuf.length = 0;
      skidActive = null;
      flashMessage("Indietro di 5 secondi");
    });
  }

  // --- Urti: danni al motore, ruote, pezzi, parabrezza, detriti ------------
  let crackLevel = 0;
  function onCrash(p, lx, lz, fxs) {
    if (modi && modi.noDamage()) return; // relax e demolizione: niente danni
    const s = car.lastImpact;
    const mat = car.lastImpactMaterial;
    const light = SET.world.damage !== "realistici"; // danni leggeri (opzione)
    const k = (mat === "oggetto" ? 0.3 : 1) * (light ? 0.5 : 1);
    C.damage = C.damage + Math.pow(Math.max(0, s - 2.5), 1.25) * 0.011 * k;
    if (s > 4) fxs.debris(p[0], p[1], Math.min(16, Math.round(s)), 0, 0);
    if (s > 5) {
      const w = car.nearestWheel(p[0], p[1]);
      car.wheelDamage[w] = Math.min(1, car.wheelDamage[w] + (s - 5) * 0.08);
      // foratura solo negli schianti violenti (oltre ~80 km/h di urto) e di
      // rado: forare spesso era frustrante
      if (!light && s > 22 && !car.punctured[w] && Math.random() < 0.15) {
        car.punctured[w] = true;
        flashMessage("Gomma forata!");
      }
    }
    if (s > 8 && !car.isBike) {
      const [vx, vy] = car.worldVelocity();
      const name = car3d.detach(lx, lz, vx, vy);
      if (name) flashMessage(`Hai perso un pezzo: ${name}`);
    }
    // urto davanti forte: il parabrezza si crepa
    if (s > 7 && lz > car.halfLength * 0.5 && !car.isBike) {
      crackLevel = Math.min(1, crackLevel + (s - 6) * 0.1);
      hoodView.setCrack(Math.round(crackLevel * 10) / 10);
    }
  }

  // --- Danni e benzina: potenza, fumo, auto distrutta, serbatoio ----------
  let fuelWarned = false;
  let smokeHoodAcc = 0;
  function updateDamageAndFuel(dt, input) {
    const dmg = C.damage;
    if (dmg >= 1 && !destroyed) {
      destroyed = true;
      car.engineOn = false;
      flashMessage("Auto distrutta: R per ripartire");
      toast("Auto distrutta: R per ripartire (riparata)");
      missions.onDestroyed();
    }
    let power = dmg > 0.5 ? Math.max(0.35, 1 - (dmg - 0.5) * 1.3) : 1;
    if (SET.world.fuel && !onFoot.active) {
      const rpmN = Math.max(0, Math.min(1, (car.rpm - car.idleRpm) / (car.maxRpm - car.idleRpm)));
      const lps = (0.0006 + Math.abs(input.throttle) * (0.35 + 0.65 * rpmN) * 0.0045) * (car.mass / 1200) * 6; // consumo del gioco, accelerato
      if (car.engineOn) C.fuel = C.fuel - (lps * dt) / C.tankLiters(look.modelId);
      if (C.fuel <= 0) {
        power = 0;
      } else if (C.fuel < 0.03 && Math.random() < 0.25) {
        power *= 0.2; // perde colpi
        if (!fuelWarned) {
          fuelWarned = true;
          toast("Benzina finita: spingi fino a un distributore verde (o R)");
        }
      } else if (C.fuel < 0.12 && !fuelWarned) {
        fuelWarned = true;
        flashMessage("Riserva: cerca un distributore (verde in minimappa)");
      } else if (C.fuel > 0.15) {
        fuelWarned = false;
      }
    }
    car.powerFactor = power;
    // fumo dal cofano col motore danneggiato
    if (dmg > 0.45 && car3d && car3d.effects()) {
      smokeHoodAcc += dt * (dmg - 0.4) * 22;
      const s = car.getShape();
      while (smokeHoodAcc >= 1) {
        smokeHoodAcc -= 1;
        const [vx, vy] = car.worldVelocity();
        car3d.effects().puff(car.x + s.fwd[0] * car.halfLength * 0.6, car.y + s.fwd[1] * car.halfLength * 0.6, Math.min(1, dmg), vx * 0.4, vy * 0.4, dmg > 0.85 ? 0x2b2b2b : 0x6d6d6d, 0.9);
      }
    }
  }

  // --- Ambiente intorno alle ruote: pendenze, vento, scia, acqua, cordoli,
  // ombre, cartoline, strade percorse, posti speciali ------------------------
  let envAge = 0;
  let slowAge = 0;
  let windT = 0;
  let aquaT = 0;
  let wasOnRoad = null;
  let curbCooldown = 0;
  let curbAge = 0;
  let postcardHold = 0;
  let postcardDots = [];
  let postcardHint = null;
  let freshRoads = [];
  let explorePct = null;
  let placeShown = null;
  let hideT = 0;
  const POSTCARD_MAKI = new Set(["monument", "castle", "attraction", "museum", "religious-christian", "theatre", "town-hall", "viewpoint"]);
  const placePanel = document.getElementById("place-panel");
  const placeTitle = document.getElementById("place-title");
  const placeText = document.getElementById("place-text");
  const placeButtons = document.getElementById("place-buttons");

  function roadInfo(x, y) {
    // dentro la carreggiata di almeno una strada? (per i cordoli)
    let inside = false;
    let best = null;
    let bestOut = Infinity;
    for (const r of world.data.roads) {
      const hw = props.halfWidth(r.cls);
      if (!hw) continue;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [ax, ay] = r.pts[i];
        const [bx, by] = r.pts[i + 1];
        if (Math.abs(ax - x) > 80 && Math.abs(bx - x) > 80) continue;
        const d = window.World.distToSegment(x, y, ax, ay, bx, by);
        if (d < hw + 0.3) inside = true;
        if (d - hw < bestOut) {
          bestOut = d - hw;
          best = { ax, ay, bx, by, hw };
        }
      }
    }
    return { inside, best, out: bestOut };
  }

  function updateEnvironment(dt, input) {
    curbCooldown -= dt;
    // vento a raffiche sui ponti
    windT += dt;
    if (onBridge && car.speedKmh > 20) {
      const gust = Math.sin(windT * 0.7) * 0.6 + Math.sin(windT * 2.3 + 1) * 0.4;
      car.windLat = gust * 2.2;
    } else {
      car.windLat *= Math.max(0, 1 - dt * 2);
    }
    // aquaplaning: pozzanghere ad alta velocità, o pioggia forte oltre i 110
    aquaT -= dt;
    if (car.speedKmh > 70 && props.puddleUnderCar()) aquaT = 0.35;
    if (world.weather === "pioggia" && car.speedKmh > 110 && Math.random() < dt * 0.5) aquaT = 0.25;
    car.aquaplane += ((aquaT > 0 ? Math.min(1, (car.speedKmh - 60) / 60) : 0) - car.aquaplane) * Math.min(1, dt * 10);

    envAge += dt;
    if (envAge >= 0.2) {
      envAge = 0;
      // scia dietro autobus, tram e furgoni
      const s = car.getShape();
      let draft = 0;
      for (const v of traffic.vehicles) {
        const big = v.kind === "bus" || v.kind === "tram" || v.kind === "ambulanza" || (v.look && v.look.modelId === "furgone");
        if (!big) continue;
        const dx = v.x - car.x;
        const dy = v.y - car.y;
        const along = dx * s.fwd[0] + dy * s.fwd[1];
        const lat = Math.abs(dx * s.right[0] + dy * s.right[1]);
        const same = v.hx * s.fwd[0] + v.hy * s.fwd[1] > 0.8;
        if (same && along > 3 && along < 25 && lat < 1.4) draft = Math.max(draft, 1 - along / 25);
      }
      car.draft = car.speedKmh > 40 ? draft : 0;
      // pendenza dalle curve di livello (8 m davanti e dietro)
      const e1 = world.elevation(car.x + s.fwd[0] * 8, car.y + s.fwd[1] * 8);
      const e0 = world.elevation(car.x - s.fwd[0] * 8, car.y - s.fwd[1] * 8);
      let grade = e1 !== null && e0 !== null ? Math.max(-0.25, Math.min(0.25, (e1 - e0) / 16)) : 0;
      if (!isFinite(grade)) grade = 0;
      car.grade += (grade - car.grade) * 0.5;
      car.slopeAcc = (-9.81 * car.grade) / Math.sqrt(1 + car.grade * car.grade);
      // binari del tram: meno aderenza (di più guidandoci sopra per lungo)
      car.onRails = window.CollisionUtils.railsAt ? window.CollisionUtils.railsAt(car.x, car.y, car.theta, world.data.rails || []) : 0;
      updateShade();
    }
    // cordoli: si esce dalla carreggiata (o si rientra) a velocità
    curbAge += dt;
    if (curbAge >= 0.05 && !onFoot.active && !inTunnel && car.speedKmh > 8 && curbCooldown <= 0 && world.data.roads.length) {
      curbAge = 0;
      const ri = roadInfo(car.x, car.y);
      const surfaceOk = world.surface === "asfalto" || world.surface === "pavé" || world.surface === "ghiaccio";
      if (wasOnRoad === true && !ri.inside && ri.best && ri.out < 3 && surfaceOk) {
        const b = ri.best;
        const ex = b.bx - b.ax;
        const ey = b.by - b.ay;
        const el = Math.hypot(ex, ey) || 1;
        let nx = -ey / el;
        let ny = ex / el;
        // la normale punta verso fuori (dalla strada all'auto)
        const t = ((car.x - b.ax) * ex + (car.y - b.ay) * ey) / (el * el);
        const px = b.ax + ex * Math.max(0, Math.min(1, t));
        const py = b.ay + ey * Math.max(0, Math.min(1, t));
        if ((car.x - px) * nx + (car.y - py) * ny < 0) {
          nx = -nx;
          ny = -ny;
        }
        const [vx, vy] = car.worldVelocity();
        const lateral = Math.max(0, vx * nx + vy * ny);
        const side = nx * s0().right[0] + ny * s0().right[1] > 0 ? 1 : -1;
        const out = car.curbHit(side, lateral);
        curbCooldown = 0.7;
        if (out.puncture >= 0) flashMessage("Gomma forata sul cordolo!");
        if (car.underScrape > 0) {
          const fxs = car3d && car3d.effects();
          if (fxs) fxs.sparks(car.x, car.y, 10, 0, 0);
        }
      } else if (wasOnRoad === false && ri.inside) {
        car.bump(0.3);
        curbCooldown = 0.7;
      }
      wasOnRoad = ri.inside;
    } else if (car.speedKmh <= 8) {
      wasOnRoad = null;
    }

    slowAge += dt;
    if (slowAge >= 0.5) {
      slowAge = 0;
      updatePostcards();
      updateExplore();
      updatePlaces();
    }
    void input;
  }
  function s0() {
    return car.getShape();
  }

  // Ombra dei palazzi sull'auto: raggio verso il sole contro i palazzi vicini
  // (altezza dai dati della mappa). Il sole è calcolato dall'ora, quindi è
  // un'approssimazione: non è detto che coincida con le ombre della mappa.
  let sunNow = { az: 0, el: 1 };
  function updateShade() {
    if (!car3d) return;
    sunNow = world.sun();
    const st = car3d.state;
    const el = sunNow.el;
    st.sunDir = [Math.sin(sunNow.az) * Math.cos(el) * 150, Math.max(10, Math.sin(el) * 150), Math.cos(sunNow.az) * Math.cos(el) * 150];
    if (el <= 0.02 || world.night) {
      st.shade = 1;
      return;
    }
    const dx = Math.sin(sunNow.az);
    const dy = Math.cos(sunNow.az);
    const tanEl = Math.tan(el);
    let shaded = false;
    const maxD = Math.min(120, 60 / Math.max(0.05, tanEl));
    const bb = { minX: Math.min(car.x, car.x + dx * maxD), minY: Math.min(car.y, car.y + dy * maxD), maxX: Math.max(car.x, car.x + dx * maxD), maxY: Math.max(car.y, car.y + dy * maxD) };
    for (const b of buildingsNear(bb)) {
      const r = b.ring;
      for (let i = 0, j = r.length - 1; i < r.length && !shaded; j = i++) {
        const ex = r[i][0] - r[j][0];
        const ey = r[i][1] - r[j][1];
        const den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((r[j][0] - car.x) * ey - (r[j][1] - car.y) * ex) / den;
        const u = ((r[j][0] - car.x) * dy - (r[j][1] - car.y) * dx) / den;
        if (t > 0.5 && t < maxD && u >= 0 && u <= 1 && (b.height || 8) > t * tanEl + 1.2) shaded = true;
      }
      if (shaded) break;
    }
    st.shade = shaded ? 0.42 : 1;
  }

  // Cartoline: fermandosi vicino a monumenti, musei, chiese.
  function updatePostcards() {
    const fo = focus();
    postcardDots = [];
    let near = null;
    for (const p of world.data.pois || []) {
      if (!POSTCARD_MAKI.has(p.maki)) continue;
      const ll = origin.toLngLat(p.x, p.y);
      const key = `${p.name}|${ll[0].toFixed(3)},${ll[1].toFixed(3)}`;
      if (C.hasPostcard(key)) continue;
      const d = Math.hypot(p.x - fo.x, p.y - fo.y);
      if (d < 160) postcardDots.push({ x: p.x, y: p.y, color: "#b36bff", r: 3.5 });
      if (d < 60 && d >= 28 && postcardHint !== key) {
        postcardHint = key;
        flashMessage(`Cartolina qui vicino: ${p.name} (fermati)`);
      }
      if (d < 28 && fo.speedKmh < 5 && (!near || d < near.d)) near = { p, key, d };
    }
    if (!near) {
      postcardHold = 0;
      return;
    }
    postcardHold += 0.5;
    if (postcardHold >= 1.5 && C.addPostcard(near.key, near.p.name)) {
      postcardHold = 0;
      C.addXp(60, "cartolina");
      crashFlash.style.background = "#fff";
      triggerCrashFlash();
      setTimeout(() => (crashFlash.style.background = ""), 200);
      toast(`Cartolina: ${near.p.name} (${Object.keys(C.data.postcards).length} in tutto)`);
    }
  }

  // Strade percorse: celle di ~10 m; in minimappa le vie mai fatte in giallo.
  let exploreAge = 1;
  let exploreAt = null;
  function updateExplore() {
    if (!onFoot.active && car.speedKmh > 3 && world.surface !== "prato") {
      const r = world.nearestRoad(car.x, car.y, 6, (x) => props.DRIVABLE.has(x.cls));
      if (r) C.visit(car.x, car.y, origin);
    }
    exploreAge += 0.5;
    if (exploreAge < 1.5) return;
    const fo = focus();
    if (exploreAt && Math.hypot(fo.x - exploreAt[0], fo.y - exploreAt[1]) < 15 && exploreAge < 6) return;
    exploreAt = [fo.x, fo.y];
    exploreAge = 0;
    const out = [];
    let total = 0;
    let seen = 0;
    for (const r of world.data.roads) {
      if (!props.DRIVABLE.has(r.cls)) continue;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [ax, ay] = r.pts[i];
        const [bx, by] = r.pts[i + 1];
        const len = Math.hypot(bx - ax, by - ay);
        const n = Math.max(1, Math.round(len / 15));
        for (let k = 0; k < n; k++) {
          const x0 = ax + ((bx - ax) * k) / n;
          const y0 = ay + ((by - ay) * k) / n;
          const x1 = ax + ((bx - ax) * (k + 1)) / n;
          const y1 = ay + ((by - ay) * (k + 1)) / n;
          const mx = (x0 + x1) / 2;
          const my = (y0 + y1) / 2;
          if (Math.abs(mx - fo.x) > 160 || Math.abs(my - fo.y) > 160) continue;
          total++;
          if (C.visited(mx, my, origin)) seen++;
          else out.push([[x0, y0], [x1, y1]]);
        }
      }
    }
    freshRoads = out;
    explorePct = total ? Math.round((seen / total) * 100) : null;
  }

  // Posti speciali: fermi nel cerchio si apre il pannello.
  function updatePlaces() {
    const fo = focus();
    let here = null;
    for (const p of props.places()) {
      if (Math.hypot(p.x - fo.x, p.y - fo.y) < 4.5 && fo.speedKmh < 3) here = p;
    }
    // nascondiglio: fermi dentro senza polizia a vista, le stelle si spengono
    hiddenNow = !!(here && here.kind === "nascondiglio") || !!footAct.hidden;
    if (hiddenNow && traffic.wanted > 0) {
      const seen = traffic.vehicles.some((v) => v.kind === "polizia" && Math.hypot(v.x - fo.x, v.y - fo.y) < 60);
      hideT = seen ? 0 : hideT + 0.5;
      if (seen) flashMessage("Ti vedono: aspetta che la polizia si allontani");
      else if (hideT < 4) flashMessage(`Nascosto: ancora ${Math.ceil(4 - hideT)} s`);
      if (hideT >= 4) {
        hideT = 0;
        traffic.setWanted(0);
        toast("Nascosto: la polizia ha perso le tracce");
      }
    } else {
      hideT = 0;
    }
    if (here === placeShown) return;
    placeShown = here;
    placePanel.hidden = !here || here.kind === "ospedale";
    if (!here || here.kind === "ospedale") return;
    placeButtons.innerHTML = "";
    const btn = (text, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.addEventListener("click", () => {
        b.blur();
        fn();
      });
      placeButtons.append(b);
    };
    if (here.kind === "benzina") {
      const tank = C.tankLiters(look.modelId);
      const liters = Math.round((1 - C.fuel) * tank * 10) / 10;
      const cost = Math.round(liters * C.FUEL_PRICE * 100) / 100;
      placeTitle.textContent = here.name ? `Distributore · ${here.name}` : "Distributore";
      placeText.textContent = SET.world.fuel ? `Serbatoio al ${Math.round(C.fuel * 100)}%: mancano ${String(liters).replace(".", ",")} litri.` : "La benzina è spenta nelle Opzioni.";
      if (SET.world.fuel && liters > 0.1) {
        btn(`Fai il pieno (${cost.toFixed(2).replace(".", ",")} €)`, () => {
          if (C.spend(cost)) {
            C.fuel = 1;
            toast("Pieno fatto");
          } else if (C.money > 1) {
            const can = C.money / C.FUEL_PRICE;
            C.spend(Math.round(can * C.FUEL_PRICE * 100) / 100);
            C.fuel = C.fuel + can / tank;
            toast(`Soldi finiti: ${can.toFixed(1).replace(".", ",")} litri`);
          } else {
            C.fuel = C.fuel + 5 / tank;
            toast("Senza soldi: il benzinaio ti regala 5 litri");
          }
          car.engineOn = !destroyed && !onFoot.active;
          placeShown = null;
        });
      }
    } else if (here.kind === "vernice") {
      placeTitle.textContent = "Carrozzeria";
      if (C.damage > 0.01 || car.punctured.some(Boolean) || car.wheelDamage.some((w) => w > 0)) {
        const cost = Math.round(20 + C.damage * 200);
        btn(`Ripara (${cost} €)`, () => {
          if (!C.spend(cost)) {
            toast(`Servono ${cost} € (soldi del gioco)`);
            return;
          }
          C.damage = 0;
          car.repairAll();
          car.engineOn = true;
          destroyed = false;
          hoodView.setCrack(0);
          crackLevel = 0;
          if (car3d) car3d.repair();
          toast("Auto riparata");
          placeShown = null;
        });
      }
      placeText.textContent = traffic.wanted > 0 ? "Riverniciare abbassa il ricercato di due stelle, se la polizia non ti vede entrare." : "Riverniciare cambia il colore dell'auto.";
      btn("Rivernicia (40 €)", () => {
        if (!C.spend(40)) {
          toast("Servono 40 € (soldi del gioco)");
          return;
        }
        const colors = window.CarModels.CAR_COLORS.filter((c) => c.hex !== look.color);
        const c = colors[Math.floor(Math.random() * colors.length)];
        if (usingOwnCar) {
          SET.look.color = c.hex;
          window.GameSettings.save();
          applyLook(SET.look);
        } else {
          applyLook(Object.assign({}, look, { color: c.hex }));
        }
        const seen = traffic.vehicles.some((v) => v.kind === "polizia" && Math.hypot(v.x - car.x, v.y - car.y) < 60);
        if (traffic.wanted > 0 && !seen) {
          traffic.setWanted(traffic.wanted - 2);
          toast(`Nuovo colore: ${c.name.toLowerCase()}. La polizia non ti riconosce più.`);
        } else {
          toast(`Nuovo colore: ${c.name.toLowerCase()}`);
        }
        placeShown = null;
      });
    } else if (here.kind === "nascondiglio") {
      placeTitle.textContent = "Nascondiglio";
      placeText.textContent = traffic.wanted > 0 ? "Resta fermo qui qualche secondo, senza polizia a vista: perdono le tracce." : "Un garage tranquillo. Utile quando ti cercano.";
    }
  }

  // --- Spruzzi, foglie e carta ----------------------------------------------
  let sprayAcc = 0;
  let leafAcc = 0;
  function updateWheelFx(dt, fxs) {
    const speed = car.speedKmh / 3.6;
    const s = car.getShape();
    const [vx, vy] = car.worldVelocity();
    if (props.wetness > 0.3 && speed > 5 && world.weather !== "neve") {
      sprayAcc += dt * speed * 1.6 * props.wetness;
      while (sprayAcc >= 1) {
        sprayAcc -= 1;
        const back = Math.random() < 0.6;
        const side = Math.random() < 0.5 ? -1 : 1;
        const along = back ? -car.wheelbase / 2 : car.wheelbase / 2;
        fxs.spray(car.x + s.fwd[0] * along + s.right[0] * side * car.halfWidth * 0.8, car.y + s.fwd[1] * along + s.right[1] * side * car.halfWidth * 0.8, speed, -vx * 0.15, -vy * 0.15);
      }
    }
    if (car.speedKmh > 50) {
      leafAcc += dt * ((car.speedKmh - 50) / 50) * 5;
      while (leafAcc >= 1) {
        leafAcc -= 1;
        const side = Math.random() < 0.5 ? -1 : 1;
        const back = -Math.random() * 4;
        const off = car.halfWidth + 1 + Math.random() * 2.5;
        fxs.leaf(car.x + s.fwd[0] * back + s.right[0] * side * off, car.y + s.fwd[1] * back + s.right[1] * side * off, vx * 0.3, vy * 0.3);
      }
    }
  }

  // --- Luce dei fari sui muri ----------------------------------------------
  const headGlows = [];
  // Fascio dei fari a terra: tre ventagli (vicino più chiaro) nella stessa
  // scena dell'auto, ricalcolati a ogni fotogramma: non resta mai indietro.
  const beamMeshes = [];
  function renderHeadBeam(scene, pose) {
    const rings = onFoot.active ? [] : world.headlightRings || [];
    for (let i = 0; i < Math.max(rings.length, beamMeshes.length); i++) {
      let b = beamMeshes[i];
      if (!b && i < rings.length) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(64 * 9), 3));
        const mat = new THREE.MeshBasicMaterial({ color: 0xfff1c2, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
        b = { mesh: new THREE.Mesh(geo, mat), geo, mat };
        b.mesh.renderOrder = 2;
        b.mesh.frustumCulled = false;
        beamMeshes.push(b);
        scene.add(b.mesh);
      }
      if (!b) continue;
      const r = rings[i];
      b.mesh.visible = !!r;
      if (!r) continue;
      b.mat.opacity = r.o;
      // ventaglio dal centro dei fari verso i punti del contorno
      const arr = b.geo.attributes.position.array;
      const pts = r.ring;
      let n = 0;
      for (let k = 0; k < pts.length && n < 63; k++) {
        const p0 = pts[k];
        const p1 = pts[(k + 1) % pts.length];
        arr.set([r.cx - pose.x, 0.04 + i * 0.005, r.cy - pose.y, p0[0] - pose.x, 0.04 + i * 0.005, p0[1] - pose.y, p1[0] - pose.x, 0.04 + i * 0.005, p1[1] - pose.y], n * 9);
        n++;
      }
      b.geo.setDrawRange(0, n * 3);
      b.geo.attributes.position.needsUpdate = true;
    }
  }
  // Finestre accese di sera e di notte sui palazzi vicini (windows.js)
  const nightWindows = window.NightWindows ? window.NightWindows.create({ getScene: () => car3d && car3d.scene() }) : null;
  function renderHeadlightGlows(dt, pose) {
    if (nightWindows) nightWindows.render(pose);
    const sceneB = car3d && car3d.scene();
    if (sceneB) renderHeadBeam(sceneB, pose);
    const hits = world.headlightHits;
    const scene = car3d && car3d.scene();
    if (!scene) return;
    for (let i = 0; i < Math.max(hits.length, headGlows.length); i++) {
      let g = headGlows[i];
      if (!g && i < hits.length) {
        g = window.Meshes.wallGlow(0xffe6b0);
        headGlows.push(g);
        scene.add(g.root);
      }
      if (!g) continue;
      const h = hits[i];
      g.root.visible = !!h && !onFoot.active;
      if (!g.root.visible) continue;
      g.root.position.set(h.x - pose.x - h.nx * 0.1, 1.0, h.y - pose.y - h.ny * 0.1);
      g.root.rotation.set(0, Math.atan2(h.nx, h.ny), 0);
      const size = 2 + h.d * 0.18;
      g.root.scale.set(size, size * 0.7, 1);
      g.mat.opacity = Math.min(0.6, 9 / (h.d + 6));
    }
  }

  // --- HUD della carriera ---------------------------------------------------
  const hudMoney = document.getElementById("hud-money");
  const hudLevel = document.getElementById("hud-level");
  const hudDamage = document.getElementById("hud-damage");
  const hudFuel = document.getElementById("hud-fuel");
  const hudFuelWrap = document.getElementById("hud-fuel-wrap");
  let careerHudAge = 1;
  function updateCareerHud(dt) {
    careerHudAge += dt;
    if (careerHudAge < 0.25) return;
    careerHudAge = 0;
    hudMoney.textContent = `${Math.round(C.money)} €`;
    hudLevel.textContent = `Liv. ${C.level}${explorePct !== null ? ` · strade qui ${explorePct}%` : ""}`;
    hudDamage.style.width = `${Math.round(C.damage * 100)}%`;
    hudFuelWrap.hidden = !SET.world.fuel;
    hudFuel.style.width = `${Math.round(C.fuel * 100)}%`;
    hudFuel.classList.toggle("low", C.fuel < 0.15);
  }

  // --- Effetti sullo schermo e telemetria -----------------------------------
  function updateScreenFx(dt) {
    let sunScreen = null;
    if (sunNow.el > -0.03 && !world.night && view !== "alto") {
      const rel = ((((sunNow.az * 180) / Math.PI - camHeading + 540) % 360) - 180) * (Math.PI / 180);
      if (Math.abs(rel) < 1.1) {
        const p = map.project(origin.toLngLat(car.x + Math.sin(sunNow.az) * 2500, car.y + Math.cos(sunNow.az) * 2500));
        const vfov = (mapFovYDeg() * Math.PI) / 180;
        sunScreen = [p.x, p.y - (sunNow.el / vfov) * window.innerHeight];
      }
    }
    fx.update({ dt, speedKmh: SET.hud.reduceMotion ? Math.min(car.speedKmh, 110) : car.speedKmh, view: onFoot.active ? "piedi" : view, hour: world.hour(), inTunnel, night: world.night, sun: sunNow, sunScreen, weather: world.weather });
    fx.telemetry(car, dt);
  }

  // --- Rifiniture 0.5 --------------------------------------------------------
  const tcFoot = document.getElementById("tc-foot");
  const targetEl = document.getElementById("target-arrow");
  const targetSvg = targetEl.querySelector("svg");
  const targetDist = document.getElementById("target-dist");
  const bustEl = document.getElementById("bust-bar");
  const bustFill = bustEl.querySelector("span");
  const clockEl = document.getElementById("hud-clock");
  const fuelHint = document.getElementById("hud-fuel-hint");
  const hintEl = document.getElementById("controls-hint");
  let driveForHints = 0;
  let polishAge = 1;
  let dustAcc = 0;
  let wreckSparkAcc = 0;
  const WEATHER_LABEL = { sereno: "sereno", pioggia: "pioggia", neve: "neve", nebbia: "nebbia" };

  // Strada più vicina: punto sulla carreggiata e direzione (la più simile a quella dell'auto).
  function nearestRoadSpot(x, y) {
    const r = world.nearestRoad(x, y, 80, (rr) => props.DRIVABLE.has(rr.cls) && rr.structure !== "tunnel");
    if (!r) return null;
    let best = null;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, ay] = r.pts[i];
      const [bx, by] = r.pts[i + 1];
      const ex = bx - ax;
      const ey = by - ay;
      const l2 = ex * ex + ey * ey || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / l2));
      const px = ax + ex * t;
      const py = ay + ey * t;
      const d = Math.hypot(x - px, y - py);
      if (!best || d < best.d) {
        let th = Math.atan2(ex, ey);
        if (Math.cos(th - car.theta) < 0) th += Math.PI;
        best = { x: px, y: py, theta: th, d };
      }
    }
    return best;
  }

  function updatePolish(dt) {
    const fo = focus();
    // freccia verso l'obiettivo delle missioni senza GPS
    const ptr = missions.pointer();
    targetEl.hidden = !ptr || mapMode;
    if (ptr) {
      const dx = ptr.x - fo.x;
      const dy = ptr.y - fo.y;
      const heading = onFoot.active ? (onFoot.pos.heading * 180) / Math.PI : car.headingDeg;
      const rel = (((Math.atan2(dx, dy) * 180) / Math.PI - heading + 540) % 360) - 180;
      targetSvg.style.transform = `rotate(${rel}deg)`;
      targetDist.textContent = `${Math.round(Math.hypot(dx, dy))} m`;
    }
    // barra dell'arresto
    const bp = traffic.bustProgress;
    bustEl.hidden = bp <= 0;
    bustFill.style.width = `${Math.round(bp * 100)}%`;
    // suggerimenti dei comandi: spariscono dopo 25 s di guida
    if (car.speedKmh > 5) driveForHints += dt;
    hintEl.hidden = !SET.hud.hints || driveForHints > 25;
    // fuori strada: polvere dalle ruote
    const fxs = car3d && car3d.effects();
    if (fxs && (world.surface === "prato" || world.surface === "sterrato") && car.speedKmh > 15 && !onFoot.active) {
      dustAcc += dt * (car.speedKmh / 10);
      const s = car.getShape();
      while (dustAcc >= 1) {
        dustAcc -= 1;
        const side = Math.random() < 0.5 ? -1 : 1;
        if (world.surface === "sterrato" && fxs.dust) {
          fxs.dust(car.x - s.fwd[0] * car.halfLength * 0.6 + s.right[0] * side * car.halfWidth, car.y - s.fwd[1] * car.halfLength * 0.6 + s.right[1] * side * car.halfWidth, Math.min(1, car.speedKmh / 80), 0, 0);
          continue;
        }
        fxs.puff(car.x - s.fwd[0] * car.halfLength * 0.6 + s.right[0] * side * car.halfWidth, car.y - s.fwd[1] * car.halfLength * 0.6 + s.right[1] * side * car.halfWidth, 0.5, 0, 0, world.surface === "prato" ? 0x7a6a4a : 0xb9a27a, 0.2);
      }
    }
    // capovolta che striscia sul tetto: scintille
    if (fxs && car.overturned && car.speedKmh > 10) {
      wreckSparkAcc += dt * car.speedKmh * 0.4;
      const n = Math.floor(wreckSparkAcc);
      if (n > 0) {
        wreckSparkAcc -= n;
        fxs.sparks(car.x, car.y, n, 0, 0);
      }
    }
    polishAge += dt;
    if (polishAge < 0.5) return;
    polishAge = 0;
    // orologio del gioco e meteo
    const h = world.hour();
    const CARD = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];
    const hd = onFoot.active ? (onFoot.pos.heading * 180) / Math.PI : car.headingDeg;
    const card = CARD[Math.round((((hd % 360) + 360) % 360) / 45) % 8];
    clockEl.textContent = `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.floor((h % 1) * 60)).padStart(2, "0")} · ${WEATHER_LABEL[world.weather] || world.weather} · verso ${card}`;
    // riserva: quanto dista il distributore più vicino
    if (SET.world.fuel && C.fuel < 0.15) {
      const st = props.nearestPlace("benzina", fo.x, fo.y);
      fuelHint.hidden = false;
      fuelHint.textContent = st ? `Distributore a ${Math.round(Math.hypot(st.x - fo.x, st.y - fo.y))} m` : "Nessun distributore qui vicino";
    } else {
      fuelHint.hidden = true;
    }
    // danni oltre l'80%: la barra lampeggia
    document.getElementById("hud-damage-wrap").classList.toggle("alarm", C.damage > 0.8);
    updateMapPlaces();
  }

  // Mappa (M): distributori, carrozzerie, nascondigli e ospedali conosciuti.
  const PLACES_SRC = "game-places";
  let placesAdded = false;
  function updateMapPlaces() {
    if (!mapMode) return;
    if (!placesAdded) {
      if (!map.isStyleLoaded()) return;
      map.addSource(PLACES_SRC, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: PLACES_SRC,
        type: "circle",
        source: PLACES_SRC,
        paint: {
          "circle-radius": 7,
          "circle-color": ["match", ["get", "k"], "benzina", "#19a974", "vernice", "#f06a14", "nascondiglio", "#8a4fd0", "#ffffff"],
          "circle-stroke-color": "#111",
          "circle-stroke-width": 2,
          "circle-emissive-strength": 1,
        },
      });
      placesAdded = true;
    }
    const src = map.getSource(PLACES_SRC);
    if (src) src.setData({ type: "FeatureCollection", features: props.places().map((p) => ({ type: "Feature", properties: { k: p.kind }, geometry: { type: "Point", coordinates: origin.toLngLat(p.x, p.y) } })) });
  }

  // Primo avvio: tre suggerimenti, uno alla volta.
  if (STATS.driveTimeS < 30) {
    const tips = ["W o freccia su per partire, A e D per sterzare", "M apre la mappa: clicca un punto per il percorso", "P per il menu: missioni, garage e carriera"];
    let tipShown = false;
    const tipTimer = setInterval(() => {
      if (paused || tipShown) return;
      tipShown = true;
      clearInterval(tipTimer);
      tips.forEach((t, i) => setTimeout(() => toast(t), 1500 + i * 4200));
    }, 500);
  }

  // Avvisi della fisica: capovolta, moto a terra
  let wreckWarned = false;
  setInterval(() => {
    if ((car.overturned || (car.fallen && car.fallTimer > 1)) && !wreckWarned) {
      wreckWarned = true;
      toast(car.isBike ? "Sei caduto: R per rialzarti" : "Auto capovolta: R per rimetterla in piedi");
    }
    if (!car.overturned && !car.fallen) wreckWarned = false;
  }, 500);

  // --- Game loop ------------------------------------------------------------
  let fuelChimed = false;
  let speedWarned = false;
  let rumbleImpacts = 0;
  let rumbleBumps = 0;
  const FIXED_DT = 1 / 120;
  let accumulator = 0;
  let lastTime = performance.now();

  function frame(now, manual) {
    // il prossimo fotogramma si chiede subito: un errore non ferma il gioco
    if (!manual) requestAnimationFrame(frame);
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    dt = Math.min(dt, 0.05); // evita salti enormi se la tab è in background

    if (paused && !mapMode) {
      accumulator = 0;
      if (car3d) car3d.update(car.x, car.y, car.headingDeg);
      // menu e pausa: la zona vista dall'alto che gira piano attorno all'auto;
      // entrando in pausa la telecamera ci arriva in un secondo e mezzo
      let zoom = 16.2;
      let pitch = 55;
      let spin = 1;
      if (orbit && !firstPlay) {
        orbit.t += dt;
        const x = Math.min(1, orbit.t / 1.5);
        const k = x * x * (3 - 2 * x);
        zoom = orbit.zoom + (16.2 - orbit.zoom) * k;
        pitch = orbit.pitch + (55 - orbit.pitch) * k;
        spin = k;
      }
      previewBearing = (previewBearing + dt * 6 * spin) % 360;
      map.jumpTo({ center: origin.toLngLat(car.x, car.y), zoom, pitch, bearing: previewBearing });
      return;
    }
    if (document.body.classList.contains("photo") && view === "terza") {
      // modalità foto: il mondo si ferma, la telecamera gira attorno col mouse
      accumulator = 0;
      updateCamera(dt);
      if (car3d) car3d.update(car.x, car.y, car.headingDeg);
      return;
    }
    if (modi && modi.replaying) {
      // replay degli ultimi 30 s: il mondo è fermo, l'auto rifà le sue pose
      accumulator = 0;
      modi.replayStep(dt);
      updateCamera(dt);
      if (car3d) car3d.update(car.x, car.y, car.headingDeg);
      return;
    }
    if (mapMode) {
      // Pausa: nessuna fisica, la telecamera la muove chi guarda la mappa.
      accumulator = 0;
      updateMapPlaces();
      if (car3d) car3d.update(car.x, car.y, car.headingDeg);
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
    if (modi) modi.update(dt);
    footAct.update(dt);

    accumulator += dt;
    let input = readInput();
    if (onFoot.active) {
      onFoot.update(dt, input, !!(keys["ShiftLeft"] || keys["ShiftRight"]));
      input = { throttle: 0, brake: 0, steer: 0, handbrake: true };
    }
    if (destroyed) input = { throttle: 0, brake: input.brake, steer: input.steer, handbrake: input.handbrake };
    updateEnvironment(dt, input);

    while (accumulator >= FIXED_DT) {
      // Niente muri attraversati: a velocità alta il passo si divide in pezzi
      // di al più 25 cm, con le collisioni controllate dopo ognuno.
      const n = Math.max(1, Math.min(8, Math.ceil((Math.hypot(car.u, car.v) * FIXED_DT) / 0.25)));
      for (let i = 0; i < n; i++) {
        car.step(FIXED_DT / n, input);
        resolveBuildingCollisions();
        props.collide();
      }
      accumulator -= FIXED_DT;
    }
    recordRewind(dt);
    updateDamageAndFuel(dt, input);
    const foP = focus();
    props.update(dt, { limit: currentLimit, focus: { x: foP.x, y: foP.y } });

    updateCamera(dt);
    updateSkidMarks(dt);
    updateCarVisuals(dt, input);
    updateStats(dt);
    updateStunts(dt);
    if (nightWindows) {
      const foW = focus();
      nightWindows.update({ x: foW.x, y: foW.y }, buildingCache, world.night, world.hour());
    }
    const fo = focus();
    const mmCenter = onFoot.active ? { x: fo.x, y: fo.y, theta: onFoot.pos.heading } : car;
    const dots = minimapOthers();
    // a piedi la propria auto resta sul bordo della minimappa, come la meta del GPS
    if (onFoot.active) dots.push({ x: car.x, y: car.y, color: "#c8161b", r: 5, square: true, edge: true });
    if (guide.route && guide.route.pts.length) {
      const end = guide.route.pts[guide.route.pts.length - 1];
      dots.push({ x: end[0], y: end[1], color: "#1a73e8", r: 5, square: true, edge: true });
    }
    if (navNext && navNext.point) dots.push({ x: navNext.point[0], y: navNext.point[1], color: "#ffffff", r: 4, edge: true });
    for (const d of nav.minimapDots()) dots.push(d);
    minimap.update(dt, mmCenter, buildingCache, world.data.roads, guide.route ? guide.route.pts : null, dots, world.night, SET.hud.newRoads ? freshRoads : null, { speedKmh: fo.speedKmh, onFoot: onFoot.active, wanted: traffic.wanted, turnNear: !!(navNext && navNext.distance < 150), track: nav.minimapTrack() });
    updatePolish(dt);
    const model = window.CarModels.CAR_MODELS[look.modelId];
    hud.update(dt, car, SET, view === "alto" ? 0 : camHeading, { vmaxKmh: model && model.measured ? model.measured.vmaxKmh : 240, limit: currentLimit, cruiseKmh, onFoot: onFoot.active });
    // gomme sul bagnato e raffiche di vento
    carAudio.setWet(onFoot.active ? 0 : props.wetness || 0);
    if (carAudio.setRadioMuted) carAudio.setRadioMuted(onFoot.active);
    if (carAudio.setPedestrians) carAudio.setPedestrians(SET.world.pedestrians);
    if (carAudio.setCityNight) carAudio.setCityNight(world.night);
    const wnd = world.wind;
    carAudio.setWind(wnd ? Math.min(1, (Math.hypot(wnd.x || 0, wnd.y || 0) + (wnd.gust || 0)) / 12) : 0);
    // sopra il limite di 10 km/h: due "bip", una volta finché non si rallenta
    if (currentLimit && !onFoot.active) {
      if (car.speedKmh > currentLimit + 10 && !speedWarned) {
        speedWarned = true;
        carAudio.playSpeedWarn();
      } else if (car.speedKmh < currentLimit + 3) {
        speedWarned = false;
      }
    }
    // auto distrutta o capovolta: quattro frecce da sole
    if ((destroyed || car.overturned) && indicator !== 2 && !onFoot.active) indicator = 2;
    // joystick: vibra negli urti e sui cordoli
    if (car.impactCount !== rumbleImpacts) {
      rumbleImpacts = car.impactCount;
      if (car.lastImpact > 1.5) extraControls.rumble(Math.min(1, car.lastImpact / 12), 120 + Math.min(300, car.lastImpact * 25));
    }
    if (car.bumpCount !== rumbleBumps) {
      rumbleBumps = car.bumpCount;
      extraControls.rumble(Math.min(0.5, 0.15 + (car.lastBump || 0) * 0.4), 70);
    }
    // frecce col relè, cicalino di retromarcia del furgone, riserva
    carAudio.setIndicator(indicator !== 0 && !onFoot.active && car.engineOn);
    carAudio.setReverseBeeper(look.modelId === "furgone" && car.gear === 0 && car.u < -0.2 && !onFoot.active);
    if (SET.world.fuel && C.fuel < 0.15 && !fuelChimed) {
      fuelChimed = true;
      carAudio.playChime();
      toast("Riserva: cerca un distributore");
    } else if (C.fuel > 0.2) {
      fuelChimed = false;
    }
    updateCareerHud(dt);
    updateScreenFx(dt);
    carAudio.update(dt, car, input);
    speedBlur.style.opacity = SET.hud.reduceMotion ? "0" : String(Math.max(0, Math.min(1, (car.speedKmh - 70) / 110)));
    if (car3d) car3d.update(car.x, car.y, car.headingDeg);

    const shownKmh = onFoot.active ? onFoot.speedKmh : car.speedKmh;
    hudSpeed.textContent = Math.round(window.Units ? window.Units.speed(shownKmh) : shownKmh).toString(); // km/h o mph
    hudGear.textContent = onFoot.active ? "–" : car.gear === 0 ? "R" : String(car.gear);
    if (tcFoot) tcFoot.textContent = onFoot.active ? "Sali" : "Scendi";
    if (car.impactCount !== lastFlashImpact) {
      lastFlashImpact = car.impactCount;
      if (car.lastImpact > 4) triggerCrashFlash();
    }

      }

  applyView();
  applyAllSettings();
  // pannello della navigazione nella mappa: si monta quando tutto è pronto
  // (chiede la posizione a piedi o in auto, che prima non esiste ancora)
  nav.mountPanel(document.getElementById("nav-extra"));
  menu.open("home");
  requestAnimationFrame(frame);

  // Solo per le prove: con ?prova nell'indirizzo, lo stato del gioco è
  // raggiungibile dalla console (window.__tc).
  if (new URLSearchParams(location.search).has("prova")) {
    window.__tc = { car, map, keys, carAudio, traffic, missions, world, props, onFoot, fx, career: C, get car3d() { return car3d; }, applyLook, setTempLook, toggleFoot, rewind,
      // fa girare il gioco per `seconds` secondi di fila (prove con la finestra nascosta)
      run(seconds) {
        let t = lastTime;
        for (let i = 0; i < Math.round(seconds * 60); i++) {
          t += 1000 / 60;
          frame(t, true);
        }
        lastTime = performance.now();
      },
      setView: (v) => { view = v; applyView(); }, get freshRoads() { return freshRoads; } };
  }
})();
