// ============================================================================
// A PIEDI — si scende dall'auto (tasto V da fermi), si cammina (W/S avanti e
// indietro, A/D gira, Maiuscole corre) e si risale sulla propria auto o su
// un'altra ferma lì accanto. Non si attraversano i palazzi.
//
// 1.1: fiato (la corsa lo consuma, camminando e da seduti torna), salto con
// Spazio (si scavalcano paletti, coni e idranti; con la rincorsa anche
// ringhiere e fioriere), ostacoli bassi che non si attraversano (dati da
// FootActivities con setObstacles), modi speciali comandati dalle attività a
// piedi (seduto, passeggero, in bici, nascosto, gesto), contapassi e
// telecamere diverse (normale, seduto, in bici, dall'alto).
// ============================================================================

(function () {
  const GRAVITY = 9.8;
  const WALK = 1.7; // m/s
  const RUN = 6; // m/s
  const BIKE = 5.2;
  const BIKE_FAST = 7.5;

  function create(ctx) {
    const { map, origin, getCar3d, buildingsNear } = ctx;
    let active = false;
    let mesh = null;
    let bikeMesh = null;
    let shirt = 0x2b3f66;
    const me = { x: 0, y: 0, heading: 0, speed: 0 };
    let hooked = false;
    let camHeading = 0;
    // salto: quota sopra il marciapiede e velocità verticale
    let z = 0;
    let vz = 0;
    let jumpHeld = false;
    let jumps = 0;
    // fiato 0..1; sotto 0,05 non si corre finché non torna a 0,3
    let stamina = 1;
    let winded = false;
    let staminaBoost = 0; // secondi di corsa che non stanca (caffè)
    let regenMul = 1; // stretching, riposo
    let speedMul = 1; // si va più piano con una tanica piena o un pacco fragile
    // modo: "cammina", "seduto", "passeggero", "bici", "nascosto", "gesto"
    let mode = "cammina";
    let gesture = null; // { st: stato dell'animazione, t: secondi rimasti }
    let camMode = "normale"; // "normale", "seduto", "alto", "bici"
    let camZoom = 21.3;
    let camPitch = 68;
    let camBack = 2.5;
    let obstacles = () => [];
    let lastBlock = null; // ultimo ostacolo basso contro cui si è andati
    // contapassi: metri camminati e corsi da quando si è scesi
    const odo = { walk: 0, run: 0, bike: 0, steps: 0 };
    let running = false;
    let lean = 0;

    function hook() {
      if (hooked) return true;
      const c3 = getCar3d();
      if (!c3 || !c3.scene()) return false;
      c3.addUpdater((dt, pose) => {
        if (!mesh) return;
        const onBike = mode === "bici";
        mesh.root.visible = active && !onBike && mode !== "passeggero" && mode !== "nascosto";
        if (bikeMesh) bikeMesh.root.visible = active && onBike;
        if (!active) return;
        if (onBike && bikeMesh) {
          bikeMesh.root.position.set(me.x - pose.x, 0, me.y - pose.y);
          bikeMesh.root.rotation.y = me.heading;
          bikeMesh.anim(dt, Math.max(0, me.speed), { lean, steer: lean * 0.5 });
          return;
        }
        mesh.root.position.set(me.x - pose.x, z, me.y - pose.y);
        mesh.root.rotation.y = me.heading;
        const st = { run: running };
        if (mode === "seduto") st.sit = true;
        if (mode === "gesto" && gesture) Object.assign(st, gesture.st);
        mesh.anim(dt, mode === "cammina" ? Math.abs(me.speed) : 0, st);
      });
      hooked = true;
      return true;
    }

    function makeMesh() {
      const c3 = getCar3d();
      if (!c3 || !c3.scene() || !window.Meshes) return;
      if (mesh && mesh.root.parent) mesh.root.parent.remove(mesh.root);
      mesh = window.Meshes.person({ shirt });
      c3.scene().add(mesh.root);
    }

    function inBuilding(x, y) {
      for (const b of buildingsNear({ minX: x - 0.5, minY: y - 0.5, maxX: x + 0.5, maxY: y + 0.5 })) {
        if (window.World.pointInPolygon(x, y, b.ring)) return true;
      }
      return false;
    }
    // Ostacolo basso (paletto, panchina, ringhiera...) sotto il punto? Chi è
    // in aria abbastanza in alto ci passa sopra.
    function obstacleAt(x, y) {
      for (const o of obstacles()) {
        if (!o || !isFinite(o.x) || !isFinite(o.y)) continue;
        const r = (o.r || 0.3) + 0.25;
        if (Math.abs(o.x - x) > r || Math.abs(o.y - y) > r) continue;
        if (Math.hypot(o.x - x, o.y - y) >= r) continue;
        if (z > (o.h || 1) * 0.75) continue;
        return o;
      }
      return null;
    }
    function blocked(x, y) {
      if (inBuilding(x, y)) return true;
      const o = obstacleAt(x, y);
      if (o) {
        lastBlock = o;
        return true;
      }
      return false;
    }
    function moveTo(nx, ny) {
      // chi si ritrova dentro un ostacolo (alzandosi dalla panchina, scendendo
      // da un mezzo) deve poterne uscire
      if (inBuilding(me.x, me.y) || obstacleAt(me.x, me.y)) {
        me.x = nx;
        me.y = ny;
        return true;
      }
      if (!blocked(nx, ny)) {
        me.x = nx;
        me.y = ny;
        return true;
      }
      if (!blocked(nx, me.y)) {
        me.x = nx;
        return true;
      }
      if (!blocked(me.x, ny)) {
        me.y = ny;
        return true;
      }
      return false;
    }

    const api = {
      get active() {
        return active;
      },
      get pos() {
        return me;
      },
      // Scende accanto all'auto (lato sinistro, quello di chi guida).
      start(x, y, heading) {
        if (!hook()) return false;
        if (!mesh) makeMesh();
        if (!bikeMesh && window.Meshes && window.Meshes.bike) {
          bikeMesh = window.Meshes.bike(true, false);
          bikeMesh.root.visible = false;
          getCar3d().scene().add(bikeMesh.root);
        }
        const left = [-Math.cos(heading), Math.sin(heading)];
        let px = x + left[0] * 1.6;
        let py = y + left[1] * 1.6;
        if (inBuilding(px, py)) {
          px = x - left[0] * 1.6;
          py = y - left[1] * 1.6;
        }
        me.x = px;
        me.y = py;
        me.heading = heading;
        me.speed = 0;
        z = vz = 0;
        mode = "cammina";
        gesture = null;
        camMode = "normale";
        camHeading = (heading * 180) / Math.PI;
        active = true;
        getCar3d().setViewCenter([me.x, me.y]);
        return true;
      },
      stop() {
        active = false;
        mode = "cammina";
        gesture = null;
        camMode = "normale";
        speedMul = 1;
        z = vz = 0;
        const c3 = getCar3d();
        if (c3) c3.setViewCenter(null);
      },
      // keys: tasti premuti; touch: { steer, throttle } dai comandi sullo schermo
      update(dt, input, run) {
        if (!active || !(dt > 0)) return;
        dt = Math.min(dt, 0.1);
        input = input || {};
        const steer = Number(input.steer) || 0;
        const thr = Number(input.throttle) || 0;
        const back = thr < 0 || (Number(input.brake) || 0) > 0;
        if (gesture) {
          gesture.t -= dt;
          if (gesture.t <= 0 || thr !== 0 || back) {
            gesture = null;
            if (mode === "gesto") mode = "cammina";
          }
        }
        if (staminaBoost > 0) staminaBoost = Math.max(0, staminaBoost - dt);
        // fermi in un posto (seduti, a bordo, nascosti): niente passi
        if (mode === "seduto" || mode === "passeggero" || mode === "nascosto") {
          me.speed = 0;
          running = false;
          stamina = Math.min(1, stamina + dt * (mode === "seduto" ? 0.25 : 0.12) * regenMul);
          if (stamina > 0.3) winded = false;
          const c3 = getCar3d();
          if (c3) c3.setViewCenter([me.x, me.y]);
          return;
        }
        const onBike = mode === "bici";
        me.heading += steer * (onBike ? 1.7 : 2.6) * dt;
        // corsa: serve fiato
        if (stamina < 0.05) winded = true;
        if (winded && stamina > 0.3) winded = false;
        const wantRun = !!run && thr > 0 && !winded;
        running = wantRun && !onBike;
        let target;
        if (onBike) target = thr > 0 ? (wantRun ? BIKE_FAST : BIKE) : back ? -0.8 : 0;
        else target = thr > 0 ? (running ? RUN : winded ? WALK * 0.8 : WALK) : back ? -1.2 : 0;
        target *= speedMul;
        me.speed += (target - me.speed) * Math.min(1, (onBike ? 2.2 : 8) * dt);
        if (running && staminaBoost <= 0) stamina = Math.max(0, stamina - dt / 14);
        else if (onBike && wantRun) stamina = Math.max(0, stamina - dt / 40);
        else stamina = Math.min(1, stamina + dt * (Math.abs(me.speed) < 0.2 ? 0.14 : 0.07) * regenMul);
        lean += ((onBike ? -steer * Math.min(1, me.speed / 4) * 0.35 : 0) - lean) * Math.min(1, dt * 4);
        // salto (Spazio): solo a terra; contro un ostacolo basso è più alto
        const jumpKey = !!(input.handbrake || input.jump);
        if (jumpKey && !jumpHeld && z <= 0 && !onBike) {
          const near = lastBlock && Math.hypot(lastBlock.x - me.x, lastBlock.y - me.y) < (lastBlock.r || 0.3) + 0.9;
          const tall = near && (lastBlock.h || 1) > 0.7;
          vz = tall ? 4.9 : 3.6;
          jumps++;
          if (mode === "gesto") mode = "cammina";
          gesture = null;
        }
        jumpHeld = jumpKey;
        if (z > 0 || vz > 0) {
          vz -= GRAVITY * dt;
          z = Math.max(0, z + vz * dt);
          if (z <= 0) vz = 0;
        }
        const x0 = me.x;
        const y0 = me.y;
        lastBlock = lastBlock && Math.hypot(lastBlock.x - me.x, lastBlock.y - me.y) < 3 ? lastBlock : null;
        moveTo(me.x + Math.sin(me.heading) * me.speed * dt, me.y + Math.cos(me.heading) * me.speed * dt);
        const d = Math.hypot(me.x - x0, me.y - y0);
        if (d > 0 && d < 5) {
          if (onBike) odo.bike += d;
          else if (running) {
            odo.run += d;
            odo.steps += d / 1.2;
          } else {
            odo.walk += d;
            odo.steps += d / 0.72;
          }
        }
        const c3 = getCar3d();
        if (c3) c3.setViewCenter([me.x, me.y]);
      },
      // Telecamera dietro la persona, più vicina che in auto.
      camera(dt) {
        const target = (me.heading * 180) / Math.PI;
        const diff = ((target - camHeading + 540) % 360) - 180;
        camHeading = (camHeading + diff * Math.min(1, 4 * dt) + 360) % 360;
        const h = (camHeading * Math.PI) / 180;
        const want =
          camMode === "alto" ? [17.2, 45, 0] : camMode === "seduto" ? [20.9, 62, 3.5] : camMode === "bici" ? [20.7, 66, 4.5] : running ? [21.0, 66, 3.2] : [21.3, 68, 2.5];
        const k = Math.min(1, dt * (camMode === "alto" ? 0.9 : 2.5));
        camZoom += (want[0] - camZoom) * k;
        camPitch += (want[1] - camPitch) * k;
        camBack += (want[2] - camBack) * k;
        map.jumpTo({
          center: origin.toLngLat(me.x + Math.sin(h) * camBack, me.y + Math.cos(h) * camBack),
          bearing: camHeading,
          zoom: camZoom,
          pitch: camPitch,
        });
      },
      get speedKmh() {
        return Math.abs(me.speed) * 3.6;
      },
      // --- usati dalle attività a piedi (piedi.js) ---------------------------
      get mode() {
        return mode;
      },
      // Cambia modo; per "seduto" e "passeggero" la persona sta ferma lì.
      setMode(m) {
        mode = m || "cammina";
        if (mode !== "gesto") gesture = null;
        if (mode !== "cammina" && mode !== "bici") me.speed = 0;
        camMode = mode === "seduto" ? "seduto" : mode === "bici" ? "bici" : camMode === "alto" ? "alto" : "normale";
        if (mode !== "cammina") {
          z = 0;
          vz = 0;
        }
      },
      // Gesto per qualche secondo (stati dell'animazione di Meshes.person:
      // cheer, phone, wait); si interrompe camminando.
      gesture(st, seconds) {
        if (mode !== "cammina" && mode !== "gesto") return false;
        me.speed = 0;
        mode = "gesto";
        gesture = { st: Object.assign({}, st), t: seconds || 3 };
        return true;
      },
      setCamera(m) {
        camMode = m || "normale";
      },
      get cameraMode() {
        return camMode;
      },
      // Sposta la persona (a bordo di un mezzo, dopo un taxi, sulla panchina).
      place(x, y, heading) {
        if (!isFinite(x) || !isFinite(y)) return;
        me.x = x;
        me.y = y;
        if (isFinite(heading)) me.heading = heading;
        const c3 = getCar3d();
        if (active && c3) c3.setViewCenter([me.x, me.y]);
      },
      // Dopo un salto lungo (taxi): la telecamera non fa il giro.
      snapCamera() {
        camHeading = (me.heading * 180) / Math.PI;
      },
      get stamina() {
        return stamina;
      },
      set stamina(v) {
        stamina = Math.max(0, Math.min(1, Number(v) || 0));
        if (stamina > 0.3) winded = false;
      },
      get winded() {
        return winded;
      },
      get running() {
        return running;
      },
      get airborne() {
        return z > 0.05;
      },
      get height() {
        return z;
      },
      get jumps() {
        return jumps;
      },
      boostStamina(seconds) {
        staminaBoost = Math.max(staminaBoost, seconds);
      },
      get boost() {
        return staminaBoost;
      },
      setRegen(k) {
        regenMul = Math.max(0.2, Math.min(4, Number(k) || 1));
      },
      setSpeedMul(k) {
        speedMul = Math.max(0.3, Math.min(1.2, Number(k) || 1));
      },
      // fn() → [{x, y, r, h}]: ostacoli bassi vicini (h = altezza in metri)
      setObstacles(fn) {
        obstacles = typeof fn === "function" ? fn : () => [];
      },
      setShirt(color) {
        shirt = color;
        if (mesh) makeMesh();
      },
      get odometer() {
        return odo;
      },
      inBuilding,
    };
    return api;
  }

  window.OnFoot = { create };
})();
