// ============================================================================
// MISSIONI — partono dal punto in cui si trova l'auto, sulle strade vere:
//   consegna (ritiro e consegna a tempo), taxi (clienti con carattere: di
//   fretta, con paura o tranquilli), fuga (semina la polizia), inseguimento
//   (ferma un'auto in fuga), parcheggio (tra due auto, senza toccarle),
//   scorta (segui un'auto senza perderla né superarla), pedinamento (seguila
//   a distanza senza farti vedere), ambulanza (porta un ferito all'ospedale),
//   gara (contro tre auto, fino allo stesso arrivo), circuito (giri a tempo
//   tra i punti di controllo del quartiere). F abbandona.
// 1.1.0: consegna fragile (vetri: urti, frenate e accelerazioni brusche li
//   rompono), fantasma del miglior giro nel circuito, gara a tappe (avviata
//   da modi.js: editor, link di sfida, fantasmi degli altri, sfida a turni),
//   tempi nella classifica locale, avviso di fine missione (onEnd).
// Gli obiettivi sono colonne di luce; il GPS porta all'obiettivo. Ogni
// missione riuscita dà soldi del gioco ed esperienza; di notte o col brutto
// tempo una volta e mezza.
// ============================================================================

(function () {
  const LIST = [
    { id: "consegna", name: "Consegna", description: "Ritira un pacco e consegnalo prima che scada il tempo." },
    { id: "taxi", name: "Taxi", description: "Carica un cliente e portalo a destinazione. C'è chi ha fretta e chi ha paura." },
    { id: "fuga", name: "Fuga", description: "Parti con tre stelle: semina la polizia senza farti fermare." },
    { id: "inseguimento", name: "Inseguimento", description: "Un'auto arancione scappa: urtala 4 volte entro 3 minuti per fermarla." },
    { id: "parcheggio", name: "Parcheggio", description: "Parcheggia tra due auto senza toccarle: conta il tempo." },
    { id: "scorta", name: "Scorta", description: "Segui l'auto nera fino all'arrivo: non perderla e non superarla." },
    { id: "pedinamento", name: "Pedinamento", description: "Segui un'auto a distanza: troppo vicino ti scopre, troppo lontano la perdi." },
    { id: "ambulanza", name: "Ambulanza", description: "Guida l'ambulanza: carica il ferito e portalo all'ospedale in tempo." },
    { id: "gara", name: "Gara", description: "Tre avversari, un arrivo: chi arriva prima vince." },
    { id: "circuito", name: "Circuito", description: "Due giri tra i punti di controllo del quartiere, a tempo. Dal secondo giro corre con te il fantasma del tuo giro migliore." },
    { id: "fragile", name: "Consegna fragile", description: "Un carico di vetri: urti, frenate e accelerazioni brusche lo rompono." },
  ];
  // 1.1.0: la gara a tappe (id "tappe": editor, link di sfida, fantasmi, sfida
  // a turni) non è nel menu perché ha bisogno delle tappe: la avvia modi.js.

  const PASSENGERS = [
    { id: "fretta", name: "di fretta", text: "Ho un treno, vada veloce!" },
    { id: "paura", name: "con paura", text: "Piano, per favore: ho paura in macchina." },
    { id: "normale", name: "tranquillo", text: "Faccia con calma." },
  ];

  function rnd(a, b) {
    return a + Math.random() * (b - a);
  }

  function create(ctx) {
    const { car, traffic, getCar3d, message } = ctx;
    const STATS = window.GameSettings.stats;
    const C = window.Career;
    const panel = document.getElementById("mission");
    const titleEl = document.getElementById("mission-title");
    const textEl = document.getElementById("mission-text");
    let m = null; // missione in corso
    let beacon = null;
    let beaconAt = null;
    let hooked = false;

    function hook() {
      if (hooked) return true;
      const c3 = getCar3d();
      if (!c3) return false;
      c3.addUpdater((dt, pose) => {
        if (beacon && beaconAt) {
          beacon.root.position.set(beaconAt[0] - pose.x, 0, beaconAt[1] - pose.y);
          beacon.anim(dt);
        }
        if (m && m.passenger) {
          m.passenger.root.position.set(m.pickup[0] - pose.x, 0, m.pickup[1] - pose.y);
          m.passenger.anim(dt, 0);
        }
        // fantasma: auto trasparente che ripete il tempo migliore
        if (ghostMesh) {
          const g = ghostPose();
          ghostMesh.root.visible = !!g;
          if (g) {
            ghostMesh.root.position.set(g.x - pose.x, 0, g.y - pose.y);
            ghostMesh.root.rotation.set(0, g.theta, 0);
            ghostMesh.anim(dt, g.speed || 0, { night: false });
          }
        }
      });
      hooked = true;
      return true;
    }

    function setBeacon(xy, color) {
      const scene = traffic.scene();
      if (beacon && scene) scene.remove(beacon.root);
      beacon = null;
      beaconAt = xy;
      if (!xy || !scene) return;
      beacon = window.Meshes.beacon(color || 0xffc400);
      scene.add(beacon.root);
    }

    // --- 1.1.0: fantasma (auto trasparente) ---
    const RP = window.Replay;
    let ghostMesh = null;
    let ghostPrev = null;
    // Posa del fantasma adesso: { x, y, theta, speed } o null
    function ghostPose() {
      if (!m || !m.ghostTrace || !RP || m.countdown > 0 || m.stage === "avvicinamento") return null;
      const t = m.id === "circuito" ? m.lapTime : m.time;
      const g = RP.Ghost.sample(m.ghostTrace, t);
      if (!g || g.done) return null;
      // velocità stimata (per far girare le ruote)
      const g2 = RP.Ghost.sample(m.ghostTrace, t + 0.2);
      g.speed = g2 ? Math.hypot(g2.x - g.x, g2.y - g.y) / 0.2 : 0;
      return g;
    }
    function makeGhostMesh() {
      const scene = traffic.scene();
      if (!scene || ghostMesh) return;
      let model = ctx.playerModel ? ctx.playerModel() : "utilitaria";
      if (!window.CarModels || !window.CarModels.CAR_MODELS[model]) model = "utilitaria";
      ghostMesh = window.Meshes.car(model, "#9fd8ff", "FANTASMA");
      // materiali copiati (quelli delle auto possono essere condivisi) e trasparenti
      const ghostMat = (mm) => {
        const c = mm.clone();
        c.transparent = true;
        c.opacity = 0.32 * (mm.opacity === undefined ? 1 : mm.opacity);
        c.depthWrite = false;
        return c;
      };
      ghostMesh.root.traverse((o) => {
        o.castShadow = false;
        if (o.material) o.material = Array.isArray(o.material) ? o.material.map(ghostMat) : ghostMat(o.material);
      });
      ghostMesh.root.visible = false;
      scene.add(ghostMesh.root);
    }
    function dropGhostMesh() {
      if (ghostMesh && ghostMesh.root.parent) ghostMesh.root.parent.remove(ghostMesh.root);
      ghostMesh = null;
    }
    // Fantasma salvato (in lng/lat) → traccia in metri locali
    function loadGhost(saved) {
      if (!saved || !RP || !ctx.origin) return null;
      try {
        const tr = RP.Ghost.decode(saved.g);
        const [x0, y0] = ctx.origin.toLocal(saved.p0[0], saved.p0[1]);
        return RP.Ghost.shift(tr, x0, y0);
      } catch (e) {
        return null;
      }
    }
    function packGhost(tr) {
      if (!tr || !tr.pts.length || !ctx.origin) return null;
      const x0 = tr.pts[0][0];
      const y0 = tr.pts[0][1];
      return { g: RP.Ghost.encode(RP.Ghost.shift(tr, -x0, -y0)), p0: ctx.origin.toLngLat(x0, y0) };
    }

    // Chi vuole sapere quando finisce una missione (storia, sfida a turni...)
    const endFns = [];
    function emitEnd(id, ok, info) {
      for (const fn of endFns) {
        try {
          fn(id, ok, info || {});
        } catch (e) {}
      }
    }

    function show(title, text) {
      panel.hidden = false;
      titleEl.textContent = title;
      textEl.textContent = text;
    }

    // Un punto di strada a una certa distanza dall'auto.
    function roadPointAway(minD, maxD) {
      const g = traffic.graph();
      if (!g) return null;
      const nodes = [...g.nodes.values()].filter((n) => {
        const d = Math.hypot(n.x - car.x, n.y - car.y);
        return d > minD && d < maxD;
      });
      if (!nodes.length) return null;
      const n = nodes[Math.floor(Math.random() * nodes.length)];
      return [n.x, n.y];
    }

    function far(minD, maxD) {
      // le strade lette arrivano a ~170 m: per mete lontane si va nella direzione dell'auto
      const p = roadPointAway(Math.min(minD, 120), 170);
      const a = Math.random() * Math.PI * 2;
      const d = rnd(minD, maxD);
      if (minD <= 170 && p) return p;
      return [car.x + Math.sin(a) * d, car.y + Math.cos(a) * d];
    }

    function pay(base, xp) {
      const r = C.reward(base, xp, ctx.conditions ? ctx.conditions() : null);
      return ` Guadagno: ${r.money} €${r.bonus ? " (bonus brutto tempo o notte)" : ""}.`;
    }

    let lastFailed = null;
    let lastFailedAt = 0;
    function finish(ok, text, info) {
      const endedId = m ? m.id : null;
      dropGhostMesh();
      if (!ok && m && m.id !== "tappe") {
        lastFailed = m.id;
        lastFailedAt = performance.now();
        text += " Invio per riprovare.";
      }
      const STATS2 = window.GameSettings.stats;
      if (ok) STATS2.missionsOk = (STATS2.missionsOk || 0) + 1;
      else STATS2.missionsKo = (STATS2.missionsKo || 0) + 1;
      show(ok ? "Missione riuscita" : "Missione fallita", text);
      setBeacon(null);
      if (m && m.cleanup) m.cleanup();
      m = null;
      ctx.clearRoute();
      if (ctx.onActive) ctx.onActive(null);
      window.GameSettings.saveStats();
      setTimeout(() => {
        if (!m) panel.hidden = true;
      }, 6000);
      if (endedId) emitEnd(endedId, ok, info);
    }

    function spawnFollowTarget(extra) {
      const g = traffic.graph();
      const at = traffic.spawnPointOn(g, (e) => e.len > 15 && e.cls !== "service");
      if (!at) return null;
      return traffic.addVehicle("auto", at, Object.assign({ keep: true, target: true, distracted: false }, extra));
    }

    function start(id, resumed) {
      if (!hook()) {
        message("Aspetta che la mappa sia caricata");
        return false;
      }
      if (m) abort(true);
      const startImpacts = car.impactCount;
      if (id === "consegna" || id === "fragile") {
        const pickup = roadPointAway(120, 170) || far(120, 170);
        // fragile: il carico si rovina con urti, frenate e accelerazioni brusche
        m = { id, stage: "ritiro", pickup, startImpacts, fragile: id === "fragile", ruin: 0, warnT: 0 };
        setBeacon(pickup, 0xffc400);
        ctx.navigateTo(pickup);
        show(id === "fragile" ? "Consegna fragile" : "Consegna", id === "fragile" ? "Vai al punto giallo a caricare le lastre di vetro. Poi guida dolce." : "Vai al punto giallo a ritirare il pacco.");
      } else if (id === "taxi") {
        const pickup = roadPointAway(80, 170) || far(80, 160);
        const type = PASSENGERS[Math.floor(Math.random() * PASSENGERS.length)];
        const passenger = window.Meshes.person({ shirt: 0xf2b705 });
        traffic.scene().add(passenger.root);
        m = { id, stage: "cliente", pickup, passenger, type, startImpacts, fear: 0, cleanup: () => passenger.root.parent && passenger.root.parent.remove(passenger.root) };
        setBeacon(pickup, 0x3aa5dd);
        ctx.navigateTo(pickup);
        show("Taxi", `Un cliente ${type.name} ti aspetta: fermati accanto a lui.`);
      } else if (id === "fuga") {
        m = { id, time: 0 };
        traffic.setWanted(3, "Fuga");
        show("Fuga", "Semina la polizia: stai lontano dalle pattuglie finché le stelle si spengono. I nascondigli viola aiutano.");
      } else if (id === "inseguimento") {
        const g = traffic.graph();
        const at = traffic.spawnPointOn(g, (e) => e.len > 15);
        if (!at) {
          message("Nessuna strada adatta qui vicino: riprova più avanti");
          return false;
        }
        const target = traffic.addVehicle("auto", at, { target: true, vmax: 21, driver: 1.25, distracted: true, keep: true });
        if (target) {
          target.mesh.root.traverse((o) => {
            if (o.material && o.material.shininess === 110) o.material.color.set("#f06a14");
          });
        }
        m = { id, target, hits: 0, time: 180 };
        show("Inseguimento", "Raggiungi l'auto arancione (puntino arancione sulla minimappa) e urtala 4 volte.");
      } else if (id === "parcheggio") {
        const spot = makeParkingSpot();
        if (!spot) {
          message("Nessuna via dritta qui vicino per parcheggiare: spostati e riprova");
          return false;
        }
        m = Object.assign({ id, time: 0, still: 0, startImpacts }, spot);
        setBeacon(spot.center, 0x22dd55);
        ctx.navigateTo(spot.center);
        show("Parcheggio", "Parcheggia nel posto verde tra le due auto, senza toccarle.");
      } else if (id === "scorta") {
        const vip = spawnFollowTarget({ model: "sportiva", color: "#1b1b1d", plate: "VIP 001", vmax: 13, driver: 1 });
        if (!vip) {
          message("Nessuna strada adatta qui vicino: riprova più avanti");
          return false;
        }
        m = { id, vip, done: 0, goal: 1200, farT: 0, aheadT: 0, cleanup: () => traffic.vehicles.includes(vip) && traffic.removeVehicle(vip) };
        show("Scorta", "Raggiungi l'auto nera (puntino arancione) e seguila fino all'arrivo.");
      } else if (id === "pedinamento") {
        const t = spawnFollowTarget({ vmax: 12, driver: 1 });
        if (!t) {
          message("Nessuna strada adatta qui vicino: riprova più avanti");
          return false;
        }
        m = { id, t, done: 0, goal: 1000, closeT: 0, farT: 0, seen: false, cleanup: () => traffic.vehicles.includes(t) && traffic.removeVehicle(t) };
        show("Pedinamento", "Segui l'auto (puntino arancione) tra 20 e 100 metri, senza farti vedere.");
      } else if (id === "ambulanza") {
        const pickup = roadPointAway(90, 170) || far(90, 160);
        const patient = window.Meshes.person({ shirt: 0x9f2f3a });
        patient.root.rotation.z = Math.PI / 2.2; // a terra
        traffic.scene().add(patient.root);
        m = { id, stage: "ferito", pickup, passenger: patient, time: 0, cleanup: () => {
          patient.root.parent && patient.root.parent.remove(patient.root);
          if (ctx.setTempLook) ctx.setTempLook(null);
          if (ctx.setSiren) ctx.setSiren(false);
        } };
        if (ctx.setTempLook) ctx.setTempLook({ modelId: "furgone", color: "#f7f7f5", plate: "AMBUL", emergency: true });
        if (ctx.setSiren) ctx.setSiren(true);
        setBeacon(pickup, 0xd01818);
        ctx.navigateTo(pickup);
        show("Ambulanza", "Sirena accesa (H la spegne e la riaccende): raggiungi il ferito al punto rosso.");
      } else if (id === "gara") {
        if (!startRace()) {
          message("Nessuna strada adatta qui vicino per la gara: spostati e riprova");
          return false;
        }
      } else if (id === "circuito") {
        if (!startCircuit()) {
          message("Poche strade qui intorno per un circuito: spostati e riprova");
          return false;
        }
      }
      if (ctx.onActive) ctx.onActive(id);
      if (resumed) message("Missione ripresa: " + (LIST.find((x) => x.id === id) || {}).name);
      return true;
    }

    // --- Gara: tre avversari guidati dal gioco ---
    function startRace() {
      const g = traffic.graph();
      if (!g) return false;
      const goal = far(900, 1300);
      const racers = [];
      const colors = ["#1f4fbf", "#f2b705", "#1f7a3a"];
      // si parte dall'incrocio più vicino, uno dietro l'altro
      const n = window.RoadGraph.nearestNode(g, car.x, car.y);
      const starts = n ? n.edges.filter((e) => e.len > 25 && !(e.oneway && e.a !== n)).map((e) => ({ e, dir: e.a === n ? 1 : -1 })) : [];
      for (let i = 0; i < 3; i++) {
        const st = starts.length ? starts[i % starts.length] : null;
        const at = st ? { e: st.e, s: 5 + Math.floor(i / starts.length) * 7, dir: st.dir } : traffic.spawnPointOn(g, (e) => e.len > 10 && e.cls !== "service");
        if (!at) continue;
        const v = traffic.addVehicle("auto", at, { model: i === 1 ? "sportiva" : "utilitaria", color: colors[i], plate: `GARA ${i + 1}`, keep: true, target: true, distracted: true, update: racerUpdate });
        if (!v) continue;
        v.skill = 0.85 + Math.random() * 0.3;
        v.goal = goal;
        v.raceName = ["Blu", "Giallo", "Verde"][i];
        v.speed = 0;
        racers.push(v);
      }
      if (!racers.length) return false;
      m = {
        id: "gara", goal, racers, finished: [], countdown: 3, time: 0,
        cleanup: () => racers.forEach((v) => traffic.vehicles.includes(v) && traffic.removeVehicle(v)),
      };
      setBeacon(goal, 0xff3b8d);
      ctx.navigateTo(goal).then((xy) => {
        if (xy && m && m.id === "gara") {
          m.goal = xy;
          racers.forEach((v) => (v.goal = xy));
          setBeacon(xy, 0xff3b8d);
        }
      });
      return true;
    }

    // Avversario: corre verso l'arrivo; se esce dalle strade lette (o è
    // troppo lontano) continua "fuori scena" alla sua velocità media.
    function racerUpdate(v, dt) {
      if (!m || m.id !== "gara" || m.countdown > 0) {
        v.speed = 0;
        return;
      }
      if (v.finished) return;
      const toGoal = Math.hypot(v.goal[0] - v.x, v.goal[1] - v.y);
      if (v.virtual !== undefined) {
        v.virtual -= 17 * v.skill * dt;
        if (v.virtual <= 0) arrive(v);
        return;
      }
      if (toGoal < 14) return arrive(v);
      const far = Math.hypot(v.x - car.x, v.y - car.y) > 220;
      // in curva frena: guarda dove porta la strada
      const target = 24 * v.skill * (v.edge.cls === "street" || v.edge.cls === "service" ? 0.7 : 1);
      v.speed += Math.max(-8 * dt, Math.min(4 * dt, target - v.speed));
      if (!traffic.advanceToward(v, v.speed * dt, v.goal) || far) {
        v.virtual = toGoal * 1.25;
        v.ghost = true;
        v.mesh.root.visible = false;
      }
    }

    function arrive(v) {
      v.finished = true;
      v.speed = 0;
      if (m && m.id === "gara" && !m.finished.includes(v)) {
        m.finished.push(v);
        message(`${v.raceName} è arrivato (${m.finished.length}°)`);
      }
    }

    // --- Circuito: punti di controllo in giro attorno all'auto ---
    function startCircuit() {
      const g = traffic.graph();
      if (!g) return false;
      const nodes = [...g.nodes.values()].filter((n) => {
        const d = Math.hypot(n.x - car.x, n.y - car.y);
        return d > 50 && d < 150 && n.edges.length >= 2;
      });
      if (nodes.length < 6) return false;
      // un punto per settore, in senso orario a partire dal muso
      const sectors = 6;
      const pts = [];
      for (let k = 0; k < sectors; k++) {
        const a0 = car.theta + (k * Math.PI * 2) / sectors;
        let best = null;
        let bestD = Infinity;
        for (const n of nodes) {
          const a = Math.atan2(n.x - car.x, n.y - car.y);
          const da = Math.abs(((a - a0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          if (da < bestD) {
            bestD = da;
            best = n;
          }
        }
        if (best && !pts.some((p) => p[0] === best.x && p[1] === best.y)) pts.push([best.x, best.y]);
      }
      if (pts.length < 4) return false;
      m = { id: "circuito", pts, next: 0, lap: 1, laps: 2, lapTime: 0, total: 0, best: Infinity, rec: RP ? RP.Ghost.recorder() : null };
      // fantasma del miglior giro: se questo circuito è già stato corso, dal
      // secondo giro corre il migliore di sempre (il primo giro parte da dove
      // si è, gli altri dall'ultimo punto). Chiave dai punti in lng/lat.
      if (ctx.origin && C.trackKey) {
        m.key = C.trackKey(pts.map((q) => ctx.origin.toLngLat(q[0], q[1])));
        const saved = C.ghostFor(m.key);
        if (saved) {
          m.savedTrace = loadGhost(saved);
          m.savedBest = saved.t;
        }
      }
      setBeacon(pts[0], 0x22c3ff);
      show("Circuito", `Giro 1 di 2 · punto 1 di ${pts.length}. Passa nei punti azzurri, nell'ordine.`);
      return true;
    }

    function makeParkingSpot() {
      const g = traffic.graph();
      if (!g) return null;
      const edges = g.edges.filter((e) => e.len > 30 && (e.cls === "street" || e.cls === "street_limited") && e.pts.length <= 3);
      for (let k = 0; k < 15 && edges.length; k++) {
        const e = edges[Math.floor(Math.random() * edges.length)];
        const p = window.RoadGraph.pointAt(e, e.len / 2, 1);
        const d = Math.hypot(p.x - car.x, p.y - car.y);
        if (d < 40 || d > 170) continue;
        const side = e.oneway ? 2.4 : 3.6; // a destra, lungo il marciapiede
        const cx = p.x + p.hy * side;
        const cy = p.y - p.hx * side;
        const gap = 7.2; // posto lungo 7,2 m tra i due paraurti
        const parked = [];
        for (const sgn of [-1, 1]) {
          const along = sgn * (gap / 2 + 2);
          const s = e.len / 2 + along;
          const v = traffic.addVehicle("auto", { e, s, dir: 1 }, { keep: true, lane: side, update: () => {}, speed: 0 });
          if (v) parked.push(v);
        }
        return {
          center: [cx, cy],
          heading: [p.hx, p.hy],
          parked,
          cleanup: () => parked.forEach((v) => traffic.vehicles.includes(v) && traffic.removeVehicle(v)),
        };
      }
      return null;
    }

    function abort(silent) {
      if (!m) return;
      const endedId = m.id;
      dropGhostMesh();
      if (m.cleanup) m.cleanup();
      if (m.id === "inseguimento" && m.target && traffic.vehicles.includes(m.target)) traffic.removeVehicle(m.target);
      if (m.id === "fuga") traffic.setWanted(0);
      m = null;
      setBeacon(null);
      ctx.clearRoute();
      if (ctx.onActive) ctx.onActive(null);
      if (silent) panel.hidden = true;
      else show("Missione abbandonata", "Scegli un'altra missione dal menu (P).");
      if (!silent) setTimeout(() => (panel.hidden = !m ? true : panel.hidden), 4000);
      emitEnd(endedId, false, { aborted: true });
    }

    function near(xy, dist) {
      return Math.hypot(xy[0] - car.x, xy[1] - car.y) < dist;
    }

    function fmt(s) {
      return `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, "0")}`;
    }

    // Distanza lungo la direzione di un veicolo: + = l'auto è davanti a lui.
    function aheadOf(v) {
      const dx = car.x - v.x;
      const dy = car.y - v.y;
      return { along: dx * v.hx + dy * v.hy, lat: Math.abs(dx * v.hy - dy * v.hx), dist: Math.hypot(dx, dy) };
    }

    function update(dt) {
      if (!m) return;
      if (m.id === "consegna" || m.id === "fragile") {
        if (m.stage === "ritiro") {
          if (near(m.pickup, 7) && car.speedKmh < 10) {
            const drop = far(600, 1300);
            const dist = Math.hypot(drop[0] - car.x, drop[1] - car.y);
            m.stage = "consegna";
            m.drop = drop;
            // col carico fragile si va piano: più tempo
            m.time = m.fragile ? dist / 6 + 60 : dist / 7 + 45;
            m.loadImpacts = car.impactCount;
            setBeacon(drop, 0xffc400);
            ctx.navigateTo(drop).then((xy) => {
              if (xy && m && m.drop === drop) {
                m.drop = xy;
                setBeacon(xy, 0xffc400);
              }
            });
            message(m.fragile ? "Vetri caricati: niente frenate né accelerazioni brusche" : "Pacco caricato");
          }
        } else if (m.fragile) {
          // Consegna fragile: ogni urto rompe un po', e così le frenate, le
          // accelerazioni e le curve brusche (oltre ~0,5 g). Si vede il danno.
          m.time -= dt;
          const ax = Math.abs(car.ax || 0);
          const lat = Math.abs(car.tireLatAcc || 0);
          let harsh = 0;
          if (ax > 5) harsh += (ax - 5) * 0.03;
          if (lat > 5.5) harsh += (lat - 5.5) * 0.025;
          m.ruin += harsh * dt;
          if (car.impactCount !== m.loadImpacts) {
            m.loadImpacts = car.impactCount;
            if (car.lastImpact > 1.2) m.ruin += Math.min(0.4, 0.1 + car.lastImpact * 0.03);
          }
          m.warnT -= dt;
          if (harsh > 0.02 && m.warnT <= 0) {
            m.warnT = 4;
            message("Attenti ai vetri!");
          }
          const broken = Math.min(100, Math.round(m.ruin * 100));
          show("Consegna fragile", `Porta i vetri al punto giallo. Tempo: ${fmt(m.time)} · vetri rotti: ${broken}%`);
          if (m.ruin >= 1) return finish(false, "Si sono rotti tutti i vetri.");
          if (m.time <= 0) return finish(false, "Tempo scaduto.");
          if (near(m.drop, 8) && car.speedKmh < 10) {
            STATS.deliveries += 1;
            const keep = 1 - Math.min(1, m.ruin);
            finish(true, `Vetri consegnati${broken ? `, rotti al ${broken}%` : " tutti interi"}.` + pay(Math.round((45 + m.time / 3) * keep), Math.round(140 * (0.5 + keep / 2))));
          }
        } else {
          m.time -= dt;
          show("Consegna", `Porta il pacco al punto giallo. Tempo: ${fmt(m.time)} · urti: ${car.impactCount - m.startImpacts}`);
          if (m.time <= 0) return finish(false, "Tempo scaduto.");
          if (near(m.drop, 8) && car.speedKmh < 10) {
            STATS.deliveries += 1;
            const t = m.time;
            const hits = car.impactCount - m.startImpacts;
            const ruined = Math.min(0.8, hits * 0.15);
            finish(true, `Consegnato con ${fmt(t)} di anticipo${hits ? `, pacco rovinato del ${Math.round(ruined * 100)}%` : ""}.` + pay(Math.round((30 + t / 3) * (1 - ruined)), 120));
          }
        }
      } else if (m.id === "taxi") {
        if (m.stage === "cliente") {
          if (near(m.pickup, 7) && car.speedKmh < 3) {
            m.passenger.root.parent && m.passenger.root.parent.remove(m.passenger.root);
            m.passenger = null;
            const drop = far(500, 1500);
            m.drop = drop;
            m.stage = "corsa";
            m.ride = 0;
            m.dist = Math.hypot(drop[0] - car.x, drop[1] - car.y);
            m.limit = m.dist / 10 + 25; // per chi ha fretta
            m.rideImpacts = car.impactCount;
            setBeacon(drop, 0x3aa5dd);
            ctx.navigateTo(drop).then((xy) => {
              if (xy && m && m.drop === drop) {
                m.drop = xy;
                setBeacon(xy, 0x3aa5dd);
              }
            });
            message(`Cliente a bordo: «${m.type.text}»`);
          }
        } else {
          m.ride += dt;
          const hits = car.impactCount - m.rideImpacts;
          // paura: accelerazioni forti, curve veloci, oltre i 60 km/h
          if (m.type.id === "paura") {
            const scary = Math.abs(car.ax) > 4.5 || Math.abs(car.tireLatAcc) > 4.5 || car.speedKmh > 60;
            if (scary) {
              m.fear = Math.min(100, m.fear + dt * 25);
              if (!m.shout || m.ride - m.shout > 4) {
                m.shout = m.ride;
                message("Cliente: «Piano!»");
              }
            } else {
              m.fear = Math.max(0, m.fear - dt * 4);
            }
          }
          if (m.type.id === "fretta" && car.speedKmh < 25 && m.ride > 8 && (!m.shout || m.ride - m.shout > 7)) {
            m.shout = m.ride;
            message(["Cliente: «Più veloce!»", "Cliente: «Dai, che è tardi!»", "Cliente: «Passi di là, si fa prima!»"][Math.floor(Math.random() * 3)]);
          }
          if (m.type.id === "fretta" && m.ride > m.limit && !m.late) {
            m.late = true;
            message("Cliente: «Ormai ho perso il treno…»");
          }
          let fare = Math.max(3, 4 + (m.dist / 1000) * 2.5 + Math.max(0, m.dist / 9 - m.ride) * 0.05 - hits * 1.5);
          if (m.type.id === "fretta") fare *= m.late ? 0.6 : 1.5;
          if (m.type.id === "paura") fare *= 1.5 - m.fear / 100;
          const extra = m.type.id === "fretta" ? ` · tempo: ${fmt(Math.max(0, m.limit - m.ride))}` : m.type.id === "paura" ? ` · paura: ${Math.round(m.fear)}%` : "";
          show("Taxi", `Cliente ${m.type.name}: portalo al punto azzurro. Corsa: ${fmt(m.ride)}${extra} · urti: ${hits} · tassametro: ${fare.toFixed(2).replace(".", ",")} €`);
          if (near(m.drop, 8) && car.speedKmh < 5) {
            STATS.taxiRides += 1;
            finish(true, `Cliente arrivato.` + pay(Math.round(fare * 3), 100));
          }
        }
      } else if (m.id === "fuga") {
        m.time += dt;
        show("Fuga", `Stelle: ${"★".repeat(traffic.wanted)} · tempo: ${fmt(m.time)}`);
      } else if (m.id === "inseguimento") {
        m.time -= dt;
        const t = m.target;
        if (!traffic.vehicles.includes(t)) return finish(false, "L'auto in fuga è sparita.");
        const d = Math.hypot(t.x - car.x, t.y - car.y);
        show("Inseguimento", `Urti: ${m.hits} di 4 · distanza: ${Math.round(d)} m · tempo: ${fmt(m.time)}`);
        if (m.time <= 0) {
          traffic.removeVehicle(t);
          return finish(false, "Tempo scaduto: è scappata.");
        }
        if (d > 350) {
          traffic.removeVehicle(t);
          return finish(false, "L'hai persa di vista.");
        }
      } else if (m.id === "parcheggio") {
        m.time += dt;
        const dx = car.x - m.center[0];
        const dy = car.y - m.center[1];
        const along = Math.abs(dx * m.heading[0] + dy * m.heading[1]);
        const lat = Math.abs(dx * m.heading[1] - dy * m.heading[0]);
        const s = car.getShape();
        const align = Math.abs(s.fwd[0] * m.heading[0] + s.fwd[1] * m.heading[1]);
        const touched = car.impactCount !== m.startImpacts;
        show("Parcheggio", `Tempo: ${(m.time).toFixed(1).replace(".", ",")} s${touched ? " · hai toccato!" : ""}`);
        if (touched) return finish(false, "Hai toccato qualcosa: riprova dal menu (P).");
        const ok = along < 1.2 && lat < 0.8 && align > Math.cos((12 * Math.PI) / 180) && car.speedKmh < 1;
        m.still = ok ? m.still + dt : 0;
        if (m.still > 1) {
          const best = STATS.bestParkingS;
          if (!best || m.time < best) STATS.bestParkingS = m.time;
          const t = m.time;
          if (C.boardAdd) C.boardAdd("parcheggio", t);
          finish(true, `Parcheggiata in ${t.toFixed(1).replace(".", ",")} s${!best || t < best ? " · record!" : ""}.` + pay(20 + Math.max(0, Math.round(40 - t)), 80));
        }
      } else if (m.id === "scorta") {
        const v = m.vip;
        if (!traffic.vehicles.includes(v)) return finish(false, "L'auto da scortare è sparita.");
        const r = aheadOf(v);
        // prima la si raggiunge (un minuto di tempo), poi si conta
        if (!m.reached) {
          m.reachT = (m.reachT || 0) + dt;
          show("Scorta", `Raggiungi l'auto nera: ${Math.round(r.dist)} m · ${fmt(60 - m.reachT)}`);
          if (r.dist < 50) m.reached = true;
          else if (m.reachT > 60) return finish(false, "Non l'hai raggiunta in tempo.");
          return;
        }
        m.done += v.speed * dt;
        m.farT = r.dist > 90 ? m.farT + dt : 0;
        m.aheadT = r.along > 3 && r.lat < 5 ? m.aheadT + dt : 0;
        const warn = r.dist > 60 ? " · troppo lontano!" : m.aheadT > 0 ? " · non superarla!" : "";
        show("Scorta", `Strada fatta: ${Math.round(m.done)} di ${m.goal} m · distanza: ${Math.round(r.dist)} m${warn}`);
        if (m.farT > 6) return finish(false, "L'hai persa: troppo lontano.");
        if (m.aheadT > 2) return finish(false, "L'hai superata: la scorta sta dietro.");
        if (m.done >= m.goal) return finish(true, "Arrivati sani e salvi." + pay(70, 160));
      } else if (m.id === "pedinamento") {
        const v = m.t;
        if (!traffic.vehicles.includes(v)) return finish(false, "L'auto è sparita.");
        const r = aheadOf(v);
        if (!m.reached) {
          m.reachT = (m.reachT || 0) + dt;
          show("Pedinamento", `Avvicinati all'auto (puntino arancione): ${Math.round(r.dist)} m · ${fmt(60 - m.reachT)}`);
          if (r.dist < 90) m.reached = true;
          else if (m.reachT > 60) return finish(false, "Non l'hai raggiunta in tempo.");
          return;
        }
        m.done += v.speed * dt;
        m.closeT = r.dist < 20 ? m.closeT + dt : Math.max(0, m.closeT - dt);
        m.farT = r.dist > 110 ? m.farT + dt : 0;
        const state = r.dist < 20 ? "troppo vicino!" : r.dist > 100 ? "troppo lontano!" : "bene";
        show("Pedinamento", `Strada fatta: ${Math.round(m.done)} di ${m.goal} m · distanza: ${Math.round(r.dist)} m · ${state}`);
        if (m.closeT > 3) {
          v.driver = 1.5;
          v.vmax = 22;
          return finish(false, "Ti ha scoperto e scappa.");
        }
        if (m.farT > 6) return finish(false, "L'hai persa di vista.");
        if (m.done >= m.goal) return finish(true, "Pedinamento riuscito: non ti ha mai visto." + pay(60, 150));
      } else if (m.id === "ambulanza") {
        m.time += dt;
        if (m.stage === "ferito") {
          show("Ambulanza", `Raggiungi il ferito al punto rosso. Tempo: ${fmt(m.time)}`);
          if (near(m.pickup, 7) && car.speedKmh < 3) {
            m.passenger.root.parent && m.passenger.root.parent.remove(m.passenger.root);
            m.passenger = null;
            const h = ctx.hospital ? ctx.hospital() : null;
            const drop = h ? [h.x, h.y] : far(700, 1200);
            m.drop = drop;
            m.stage = "ospedale";
            m.limit = Math.hypot(drop[0] - car.x, drop[1] - car.y) / 8 + 45;
            m.left = m.limit;
            setBeacon(drop, 0xd01818);
            ctx.navigateTo(drop).then((xy) => {
              if (xy && m && m.drop === drop && !h) {
                m.drop = xy;
                setBeacon(xy, 0xd01818);
              }
            });
            message(h && h.name ? `Ferito a bordo: all'ospedale (${h.name})` : "Ferito a bordo: all'ospedale!");
          }
        } else {
          m.left -= dt;
          if (m.hitsSeen === undefined) m.hitsSeen = car.impactCount;
          if (car.impactCount !== m.hitsSeen) {
            m.hitsSeen = car.impactCount;
            if (car.lastImpact > 2) {
              m.left -= 5;
              message("Il ferito peggiora: −5 s");
            }
          }
          show("Ambulanza", `Porta il ferito all'ospedale (punto rosso). Tempo: ${fmt(m.left)}`);
          if (m.left <= 0) return finish(false, "Troppo tardi.");
          if (near(m.drop, 9) && car.speedKmh < 5) return finish(true, `Ferito all'ospedale con ${fmt(m.left)} di margine.` + pay(60 + Math.round(m.left / 2), 160));
        }
      } else if (m.id === "gara") {
        if (m.countdown > 0) {
          const before = Math.ceil(m.countdown);
          m.countdown -= dt;
          const after = Math.ceil(m.countdown);
          if (after !== before && ctx.toast) ctx.toast(after > 0 ? String(after) : "Via!");
          show("Gara", m.countdown > 0 ? `Si parte tra ${after}…` : "Via!");
          return;
        }
        m.time += dt;
        const myD = Math.hypot(m.goal[0] - car.x, m.goal[1] - car.y);
        if (myD < 14) {
          const pos = m.finished.length + 1;
          const prize = [120, 60, 30, 10][pos - 1];
          if (pos === 1 && C.boardAdd) C.boardAdd("gara", m.time);
          return finish(pos === 1, `Sei arrivato ${pos}° in ${fmt(m.time)}.` + (prize ? pay(prize, 220 - pos * 40) : ""));
        }
        // posizione: chi è più vicino all'arrivo (in linea d'aria)
        const others = m.racers.filter((v) => !m.finished.includes(v)).map((v) => (v.virtual !== undefined ? v.virtual / 1.25 : Math.hypot(m.goal[0] - v.x, m.goal[1] - v.y)));
        const pos = m.finished.length + 1 + others.filter((d) => d < myD).length;
        const left = m.racers.filter((v) => !m.finished.includes(v));
        let leader = pos === 1 ? "tu" : m.finished[0] ? m.finished[0].raceName : null;
        if (!leader && left.length) leader = left.reduce((a, b) => ((a.virtual !== undefined ? a.virtual / 1.25 : Math.hypot(m.goal[0] - a.x, m.goal[1] - a.y)) < (b.virtual !== undefined ? b.virtual / 1.25 : Math.hypot(m.goal[0] - b.x, m.goal[1] - b.y)) ? a : b)).raceName;
        show("Gara", `Posizione: ${pos}° di ${m.racers.length + 1} · in testa: ${leader} · all'arrivo: ${Math.round(myD)} m · tempo: ${fmt(m.time)}`);
      } else if (m.id === "circuito") {
        m.lapTime += dt;
        m.total += dt;
        if (m.rec) m.rec.add(dt, car.x, car.y, car.theta);
        const p = m.pts[m.next];
        if (near(p, 11)) {
          m.next += 1;
          if (m.next >= m.pts.length) {
            m.next = 0;
            // fantasma: il giro migliore diventa l'auto trasparente dei giri dopo
            if (m.rec && m.lapTime < m.best) {
              const tr = m.rec.finish();
              m.ghostTrace = tr;
              if (m.key && C.saveGhost) {
                const pk = packGhost(tr);
                if (pk && C.saveGhost(m.key, m.lapTime, pk.g, pk.p0) && m.savedBest && m.lapTime < m.savedBest) {
                  C.setFlag("ghostBeaten");
                  message("Hai battuto il tuo fantasma!");
                }
              }
            }
            if (m.lapTime < m.best) m.best = m.lapTime;
            if (m.savedTrace && m.savedBest < m.best) m.ghostTrace = m.savedTrace;
            message(`Giro ${m.lap}: ${fmt(m.lapTime)}`);
            m.lap += 1;
            m.lapTime = 0;
            if (RP) m.rec = RP.Ghost.recorder();
            if (m.lap > m.laps) {
              const prev = STATS.bestLapS || 0;
              const rec = !prev || m.best < prev;
              if (rec) STATS.bestLapS = m.best;
              if (C.boardAdd) {
                C.boardAdd("giro", m.best);
                C.boardAdd("circuito", m.total);
              }
              return finish(true, `Circuito finito in ${fmt(m.total)}, giro migliore ${fmt(m.best)}${rec ? " · record!" : ""}.` + pay(50, 140), { time: m.total, best: m.best });
            }
            if (m.ghostTrace) makeGhostMesh();
          }
          setBeacon(m.pts[m.next], 0x22c3ff);
        }
        show("Circuito", `Giro ${m.lap} di ${m.laps} · punto ${m.next + 1} di ${m.pts.length} · giro: ${fmt(m.lapTime)}${m.best < Infinity ? ` · migliore: ${fmt(m.best)}` : ""}${m.ghostTrace ? " · fantasma in pista" : ""}`);
      } else if (m.id === "tappe") {
        updateStages(dt);
      }
    }

    // --- 1.1.0: gara a tappe (editor, sfida con link, fantasmi, sfida a turni) ---
    // def: { name, p: [[lng, lat]...], target: secondi da battere o null,
    //        ghost: { g, p0 } fantasma da far correre o null, label }
    function startStages(def) {
      if (!hook()) {
        message("Aspetta che la mappa sia caricata");
        return false;
      }
      if (!def || !Array.isArray(def.p) || def.p.length < 2 || !ctx.origin) return false;
      if (m) abort(true);
      const pts = def.p.map((q) => ctx.origin.toLocal(q[0], q[1]));
      const key = C.trackKey ? C.trackKey(def.p) : null;
      // fantasma: quello passato (amico, sfida) o il proprio migliore
      const own = key && C.ghostFor && !def.noOwnGhost ? C.ghostFor(key) : null;
      const gsrc = def.ghost || own;
      m = {
        id: "tappe", name: def.name || "Gara a tappe", pts, key, next: 1, time: 0, countdown: 0,
        stage: "avvicinamento", target: def.target || (own ? own.t : null), ghostTrace: loadGhost(gsrc),
        rec: RP ? RP.Ghost.recorder() : null, startImpacts: car.impactCount, label: def.label || null,
      };
      setBeacon(pts[0], 0xff3b8d);
      if (Math.hypot(pts[0][0] - car.x, pts[0][1] - car.y) > 15) ctx.navigateTo(pts[0]);
      show(m.name, `Vai alla partenza (punto rosa) e fermati: si parte con il conto alla rovescia. ${pts.length - 1} tappe.`);
      if (ctx.onActive) ctx.onActive("tappe");
      return true;
    }

    function updateStages(dt) {
      if (m.stage === "avvicinamento") {
        const d = Math.hypot(m.pts[0][0] - car.x, m.pts[0][1] - car.y);
        show(m.name, `Partenza a ${Math.round(d)} m: fermati sul punto rosa.${m.target ? ` Tempo da battere: ${fmt2(m.target)}.` : ""}`);
        if (d < 12 && car.speedKmh < 4) {
          m.stage = "via";
          m.countdown = 3;
          ctx.clearRoute();
          setBeacon(m.pts[1], 0xff3b8d);
          if (m.ghostTrace) makeGhostMesh();
        }
        return;
      }
      if (m.countdown > 0) {
        const before = Math.ceil(m.countdown);
        m.countdown -= dt;
        const after = Math.ceil(m.countdown);
        if (after !== before && ctx.toast) ctx.toast(after > 0 ? String(after) : "Via!");
        show(m.name, m.countdown > 0 ? `Si parte tra ${after}…` : "Via!");
        if (m.countdown <= 0) {
          m.countdown = 0;
          ctx.navigateTo(m.pts[1]);
        }
        return;
      }
      m.time += dt;
      if (m.rec) m.rec.add(dt, car.x, car.y, car.theta);
      const p = m.pts[m.next];
      if (near(p, 12)) {
        m.next += 1;
        if (m.next >= m.pts.length) return finishStages();
        setBeacon(m.pts[m.next], 0xff3b8d);
        ctx.navigateTo(m.pts[m.next]);
        message(`Tappa ${m.next - 1} di ${m.pts.length - 1}: ${fmt2(m.time)}`);
      }
      const g = ghostPose();
      let vs = "";
      if (m.target) vs = ` · da battere: ${fmt2(m.target)}`;
      if (g) {
        const dg = Math.hypot(g.x - car.x, g.y - car.y);
        vs += ` · fantasma a ${Math.round(dg)} m`;
      }
      show(m.name, `Tappa ${m.next} di ${m.pts.length - 1} · tempo: ${fmt2(m.time)}${vs}`);
    }

    function finishStages() {
      const t = m.time;
      const tr = m.rec ? m.rec.finish() : null;
      const pk = packGhost(tr);
      const beat = m.target ? t < m.target : null;
      let rank = 0;
      if (m.key && C.boardAdd) rank = C.boardAdd("tappe:" + m.key, t, m.label || m.name);
      if (m.key && pk && C.saveGhost) C.saveGhost(m.key, t, pk.g, pk.p0);
      if (beat && m.ghostTrace && C.setFlag) C.setFlag("ghostBeaten");
      const hits = car.impactCount - m.startImpacts;
      const txt = `${m.name}: ${fmt2(t)}${beat === true ? " · tempo battuto!" : beat === false ? ` · ti mancano ${fmt2(t - m.target)}` : ""}${rank === 1 ? " · record" : ""}${hits ? ` · urti: ${hits}` : ""}.`;
      finish(true, txt + pay(20 + (beat ? 30 : 0), 100), { time: t, ghost: pk, beat, key: m.key });
    }

    // tempo con i decimi: 1:05,3
    function fmt2(s) {
      const v = Math.max(0, s);
      return `${Math.floor(v / 60)}:${(v % 60).toFixed(1).padStart(4, "0").replace(".", ",")}`;
    }

    return {
      list: () => LIST,
      start,
      // 1.1.0
      startStages,
      onEnd(fn) {
        endFns.push(fn);
      },
      ghostPose,
      // dati della missione in corso che servono a modi.js (sola lettura)
      get current() {
        return m ? { id: m.id, time: m.time, name: m.name || null } : null;
      },
      abort,
      update,
      get active() {
        return m ? m.id : null;
      },
      // gara e circuito: contano anche se si urta
      onDrift() {},
      onArrive() {},
      onEscape() {
        if (m && m.id === "fuga") finish(true, `Polizia seminata in ${fmt(m.time)}.` + pay(60, 150));
      },
      onBusted() {
        if (m && m.id === "fuga") finish(false, "Ti hanno fermato.");
        else if (m && m.id !== "inseguimento") abort(true);
      },
      onDestroyed() {
        if (m) finish(false, "Auto distrutta.");
      },
      onVehicleHit(v) {
        if (m && m.id === "inseguimento" && v === m.target) {
          m.hits += 1;
          message(`Colpita: ${m.hits} di 4`);
          if (m.hits >= 4) {
            v.crashed = true;
            v.crashTimer = 20;
            v.hazard = true;
            STATS.arrests += 1;
            finish(true, "Auto fermata!" + pay(80, 180));
          }
        }
        if (m && m.id === "scorta" && v === m.vip) finish(false, "Hai urtato l'auto da scortare.");
        if (m && m.id === "pedinamento" && v === m.t) finish(false, "L'hai urtata: ti ha scoperto.");
      },
      // Dove puntare la freccia dell'obiettivo (senza GPS): { x, y } o null
      pointer() {
        if (!m) return null;
        if (m.id === "circuito") return { x: m.pts[m.next][0], y: m.pts[m.next][1] };
        if (m.id === "tappe") return m.stage === "avvicinamento" ? { x: m.pts[0][0], y: m.pts[0][1] } : { x: m.pts[m.next][0], y: m.pts[m.next][1] };
        if (m.id === "scorta" && traffic.vehicles.includes(m.vip)) return { x: m.vip.x, y: m.vip.y };
        if (m.id === "pedinamento" && traffic.vehicles.includes(m.t)) return { x: m.t.x, y: m.t.y };
        if (m.id === "inseguimento" && traffic.vehicles.includes(m.target)) return { x: m.target.x, y: m.target.y };
        return null;
      },
      retry() {
        if (!lastFailed || m || performance.now() - lastFailedAt > 10000) return false;
        const id = lastFailed;
        lastFailed = null;
        return start(id);
      },
      dots() {
        const out = beaconAt ? [{ x: beaconAt[0], y: beaconAt[1], color: "#ffc400", r: 5, edge: true }] : [];
        if (m && m.id === "circuito") m.pts.forEach((p, i) => i !== m.next && out.push({ x: p[0], y: p[1], color: "#22c3ff", r: 3 }));
        if (m && m.id === "tappe") m.pts.forEach((p, i) => i > m.next && out.push({ x: p[0], y: p[1], color: "#ff3b8d", r: 3 }));
        const g = ghostPose();
        if (g) out.push({ x: g.x, y: g.y, color: "#9fd8ff", r: 3.5 });
        return out;
      },
    };
  }

  window.Missions = { list: () => LIST, create };
})();
