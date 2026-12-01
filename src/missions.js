// ============================================================================
// MISSIONI — partono dal punto in cui si trova l'auto, sulle strade vere:
//   consegna (ritiro e consegna a tempo), taxi (carica e porta un cliente),
//   fuga (semina la polizia), inseguimento (ferma un'auto in fuga),
//   parcheggio (tra due auto, senza toccarle). F abbandona.
// Gli obiettivi sono colonne di luce; il GPS porta all'obiettivo.
// ============================================================================

(function () {
  const LIST = [
    { id: "consegna", name: "Consegna", description: "Ritira un pacco e consegnalo prima che scada il tempo." },
    { id: "taxi", name: "Taxi", description: "Carica un cliente e portalo a destinazione: più veloce e pulito, più incassi." },
    { id: "fuga", name: "Fuga", description: "Parti con tre stelle: semina la polizia senza farti fermare." },
    { id: "inseguimento", name: "Inseguimento", description: "Un'auto arancione scappa: urtala 4 volte entro 3 minuti per fermarla." },
    { id: "parcheggio", name: "Parcheggio", description: "Parcheggia tra due auto senza toccarle: conta il tempo." },
  ];

  function rnd(a, b) {
    return a + Math.random() * (b - a);
  }

  function create(ctx) {
    const { car, traffic, getCar3d, message, origin } = ctx;
    const STATS = window.GameSettings.stats;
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

    function finish(ok, text) {
      show(ok ? "Missione riuscita" : "Missione fallita", text);
      setBeacon(null);
      if (m && m.cleanup) m.cleanup();
      m = null;
      ctx.clearRoute();
      window.GameSettings.saveStats();
      setTimeout(() => {
        if (!m) panel.hidden = true;
      }, 6000);
    }

    function start(id) {
      if (!hook()) {
        message("Aspetta che la mappa sia caricata");
        return;
      }
      if (m) abort(true);
      const startImpacts = car.impactCount;
      if (id === "consegna") {
        const pickup = roadPointAway(120, 170) || far(120, 170);
        m = { id, stage: "ritiro", pickup, startImpacts };
        setBeacon(pickup, 0xffc400);
        ctx.navigateTo(pickup);
        show("Consegna", "Vai al punto giallo a ritirare il pacco.");
      } else if (id === "taxi") {
        const pickup = roadPointAway(80, 170) || far(80, 160);
        const passenger = window.Meshes.person({ shirt: 0xf2b705 });
        traffic.scene().add(passenger.root);
        m = { id, stage: "cliente", pickup, passenger, startImpacts, cleanup: () => passenger.root.parent && passenger.root.parent.remove(passenger.root) };
        setBeacon(pickup, 0x3aa5dd);
        ctx.navigateTo(pickup);
        show("Taxi", "Un cliente ti aspetta: fermati accanto a lui.");
      } else if (id === "fuga") {
        m = { id, time: 0 };
        traffic.setWanted(3, "Fuga");
        show("Fuga", "Semina la polizia: stai lontano dalle pattuglie finché le stelle si spengono.");
      } else if (id === "inseguimento") {
        const g = traffic.graph();
        const at = traffic.spawnPointOn(g, (e) => e.len > 15);
        if (!at) {
          message("Nessuna strada adatta qui vicino: riprova più avanti");
          return;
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
          return;
        }
        m = Object.assign({ id, time: 0, still: 0, startImpacts }, spot);
        setBeacon(spot.center, 0x22dd55);
        ctx.navigateTo(spot.center);
        show("Parcheggio", "Parcheggia nel posto verde tra le due auto, senza toccarle.");
      }
      ctx.onStart && ctx.onStart();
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
      if (m.cleanup) m.cleanup();
      if (m.id === "inseguimento" && m.target && traffic.vehicles.includes(m.target)) traffic.removeVehicle(m.target);
      if (m.id === "fuga") traffic.setWanted(0);
      m = null;
      setBeacon(null);
      ctx.clearRoute();
      if (silent) panel.hidden = true;
      else show("Missione abbandonata", "Scegli un'altra missione dal menu (P).");
      if (!silent) setTimeout(() => (panel.hidden = !m ? true : panel.hidden), 4000);
    }

    function near(xy, dist) {
      return Math.hypot(xy[0] - car.x, xy[1] - car.y) < dist;
    }

    function fmt(s) {
      return `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, "0")}`;
    }

    function update(dt) {
      if (!m) return;
      if (m.id === "consegna") {
        if (m.stage === "ritiro") {
          if (near(m.pickup, 7) && car.speedKmh < 10) {
            const drop = far(600, 1300);
            const dist = Math.hypot(drop[0] - car.x, drop[1] - car.y);
            m.stage = "consegna";
            m.drop = drop;
            m.time = dist / 7 + 45;
            setBeacon(drop, 0xffc400);
            ctx.navigateTo(drop).then((xy) => {
              if (xy && m && m.drop === drop) {
                m.drop = xy;
                setBeacon(xy, 0xffc400);
              }
            });
            message("Pacco caricato");
          }
        } else {
          m.time -= dt;
          show("Consegna", `Porta il pacco al punto giallo. Tempo: ${fmt(m.time)} · urti: ${car.impactCount - m.startImpacts}`);
          if (m.time <= 0) return finish(false, "Tempo scaduto.");
          if (near(m.drop, 8) && car.speedKmh < 10) {
            STATS.deliveries += 1;
            finish(true, `Consegnato con ${fmt(m.time)} di anticipo.`);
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
            m.rideImpacts = car.impactCount;
            setBeacon(drop, 0x3aa5dd);
            ctx.navigateTo(drop).then((xy) => {
              if (xy && m && m.drop === drop) {
                m.drop = xy;
                setBeacon(xy, 0x3aa5dd);
              }
            });
            message("Cliente a bordo");
          }
        } else {
          m.ride += dt;
          const hits = car.impactCount - m.rideImpacts;
          const fare = Math.max(3, 4 + (m.dist / 1000) * 2.5 + Math.max(0, m.dist / 9 - m.ride) * 0.05 - hits * 1.5);
          show("Taxi", `Porta il cliente al punto azzurro. Corsa: ${fmt(m.ride)} · urti: ${hits} · tassametro: ${fare.toFixed(2).replace(".", ",")} €`);
          if (near(m.drop, 8) && car.speedKmh < 5) {
            STATS.taxiRides += 1;
            finish(true, `Cliente arrivato. Incasso: ${fare.toFixed(2).replace(".", ",")} € (soldi del gioco).`);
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
          finish(true, `Parcheggiata in ${m.time.toFixed(1).replace(".", ",")} s${!best || m.time < best ? " · record!" : ""}.`);
        }
      }
    }

    return {
      list: () => LIST,
      start,
      abort,
      update,
      get active() {
        return m ? m.id : null;
      },
      onDrift() {},
      onArrive() {},
      onEscape() {
        if (m && m.id === "fuga") finish(true, `Polizia seminata in ${fmt(m.time)}.`);
      },
      onBusted() {
        if (m && m.id === "fuga") finish(false, "Ti hanno fermato.");
        else if (m && m.id !== "inseguimento") abort(true);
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
            finish(true, "Auto fermata!");
          }
        }
      },
      dots() {
        return beaconAt ? [{ x: beaconAt[0], y: beaconAt[1], color: "#ffc400", r: 5 }] : [];
      },
    };
  }

  window.Missions = { list: () => LIST, create };
})();
