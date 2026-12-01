// ============================================================================
// MODELLI 3D DEGLI ALTRI — autobus, tram, persone, biciclette, motorini dei
// fattorini, polizia, ambulanza, vigile, piccioni, transenne, semafori.
// Forme semplici, coerenti con l'auto. Assi: x destra, y alto, z avanti.
// Ogni funzione restituisce { root, anim(dt, speed) } (anim facoltativa).
// ============================================================================

(function () {
  const mat = (color, extra) => new THREE.MeshPhongMaterial(Object.assign({ color, shininess: 30 }, extra || {}));
  const box = (w, h, l, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m);

  function shadow(w, l) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.02;
    return m;
  }

  function wheelsAt(root, positions, r, w) {
    const geo = new THREE.CylinderGeometry(r, r, w, 14);
    const m = mat(0x141414);
    const list = [];
    for (const [x, z] of positions) {
      const wh = new THREE.Mesh(geo, m);
      wh.rotation.z = Math.PI / 2;
      wh.position.set(x, r, z);
      root.add(wh);
      list.push(wh);
    }
    return list;
  }

  function lightBar(root, y, z, width) {
    const blue = new THREE.MeshPhongMaterial({ color: 0x1030a0, emissive: 0x2050ff, emissiveIntensity: 0 });
    const blue2 = blue.clone();
    const a = box(width / 2 - 0.02, 0.1, 0.2, blue);
    a.position.set(-width / 4, y, z);
    const b = box(width / 2 - 0.02, 0.1, 0.2, blue2);
    b.position.set(width / 4, y, z);
    root.add(a, b);
    let t = 0;
    return (dt, on) => {
      t += dt;
      const ph = Math.floor(t * 6) % 2;
      blue.emissiveIntensity = on && ph ? 3 : 0;
      blue2.emissiveIntensity = on && !ph ? 3 : 0;
    };
  }

  function car(modelId, color, plate) {
    const c = window.Car3D.buildCarMesh(modelId, color, plate);
    const wheelR = window.CarModels.CAR_MODELS[modelId].body.wheelR;
    return {
      root: c.root,
      parts: c,
      anim(dt, speed, opts) {
        for (const w of c.wheels) w.spin.rotation.x += (speed / wheelR) * dt;
        c.lights.tail.emissiveIntensity = opts && opts.braking ? 2.2 : opts && opts.night ? 0.9 : 0.4;
        c.lights.head.emissiveIntensity = opts && opts.night ? 2.5 : 0.6;
        const blink = opts && opts.hazard && Math.floor(performance.now() / 380) % 2 === 0;
        c.lights.indL.emissiveIntensity = blink ? 2.5 : 0;
        c.lights.indR.emissiveIntensity = blink ? 2.5 : 0;
      },
    };
  }

  function police() {
    const c = car("utilitaria", "#1b2a5e", "POLIZIA");
    const stripe = box(1.74, 0.12, 3.2, mat(0xf2f2f2));
    stripe.position.set(0, 0.62, 0);
    c.parts.body.add(stripe);
    const bar = lightBar(c.parts.body, 1.52, -0.2, 1.0);
    const base = c.anim;
    c.anim = (dt, speed, opts) => {
      base(dt, speed, opts);
      bar(dt, opts && opts.siren);
    };
    return c;
  }

  function ambulance() {
    const c = car("furgone", "#f7f7f5", "AMBUL");
    const stripe = box(1.97, 0.18, 4.6, mat(0xd01818));
    stripe.position.set(0, 1.0, -0.1);
    c.parts.body.add(stripe);
    const bar = lightBar(c.parts.body, 2.27, 1.6, 1.3);
    const base = c.anim;
    c.anim = (dt, speed, opts) => {
      base(dt, speed, opts);
      bar(dt, opts && opts.siren);
    };
    return c;
  }

  function bus() {
    const root = new THREE.Group();
    const L = 12;
    const W = 2.5;
    const body = box(W, 2.6, L, mat(0xf0a500, { shininess: 60 }));
    body.position.y = 1.65;
    const glass = box(W + 0.02, 0.9, L - 1.2, mat(0x1c2833, { shininess: 120 }));
    glass.position.set(0, 2.1, -0.2);
    const front = box(W - 0.2, 1.4, 0.05, mat(0x1c2833, { shininess: 120 }));
    front.position.set(0, 2.0, L / 2 + 0.01);
    const roof = box(W - 0.3, 0.25, 3, mat(0xdddddd));
    roof.position.set(0, 3.05, -2);
    root.add(body, glass, front, roof, shadow(W + 0.3, L + 0.4));
    wheelsAt(root, [[W / 2 - 0.15, 3.8], [-W / 2 + 0.15, 3.8], [W / 2 - 0.15, -3.6], [-W / 2 + 0.15, -3.6]], 0.5, 0.35);
    return { root, length: L, width: W };
  }

  function tram() {
    const root = new THREE.Group();
    const L = 24;
    const W = 2.4;
    const body = box(W, 2.6, L, mat(0xf2c200, { shininess: 60 }));
    body.position.y = 1.75;
    const glass = box(W + 0.02, 1.0, L - 1, mat(0x1c2833, { shininess: 120 }));
    glass.position.set(0, 2.15, 0);
    const skirt = box(W + 0.02, 0.35, L, mat(0x2a2a2a));
    skirt.position.y = 0.55;
    const panto = box(0.08, 0.9, 1.4, mat(0x333333));
    panto.position.set(0, 3.5, 2);
    panto.rotation.x = 0.5;
    root.add(body, glass, skirt, panto, shadow(W + 0.3, L + 0.4));
    return { root, length: L, width: W };
  }

  const SHIRTS = [0x2f5d9f, 0x9f2f3a, 0x2f8f5a, 0x444444, 0xd9a400, 0x7a4fa0, 0xe8e8e8, 0x1f6f8f];
  const SKIN = [0xf1c9a5, 0xe0ac86, 0xc58c63, 0x8d5a3b];

  function person(opts) {
    const o = opts || {};
    const root = new THREE.Group();
    const shirt = mat(o.shirt || SHIRTS[Math.floor(Math.random() * SHIRTS.length)]);
    const pants = mat(o.pants || 0x2b2f3a);
    const skin = mat(SKIN[Math.floor(Math.random() * SKIN.length)]);
    const torso = box(0.42, 0.62, 0.24, shirt);
    torso.position.y = 1.18;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), skin);
    head.position.y = 1.62;
    const legL = new THREE.Group();
    const legR = new THREE.Group();
    for (const [g, x] of [[legL, -0.11], [legR, 0.11]]) {
      g.position.set(x, 0.86, 0);
      const leg = box(0.15, 0.84, 0.17, pants);
      leg.position.y = -0.42;
      g.add(leg);
    }
    const armL = new THREE.Group();
    const armR = new THREE.Group();
    for (const [g, x] of [[armL, -0.28], [armR, 0.28]]) {
      g.position.set(x, 1.46, 0);
      const arm = box(0.11, 0.6, 0.12, o.gloves ? mat(0xffffff) : shirt);
      arm.position.y = -0.3;
      g.add(arm);
    }
    root.add(torso, head, legL, legR, armL, armR, shadow(0.6, 0.5));
    if (o.helmet) {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.12, 14), mat(0xffffff));
      h.position.y = 1.76;
      root.add(h);
    }
    let phase = Math.random() * 6;
    return {
      root,
      arms: [armL, armR],
      anim(dt, speed) {
        phase += dt * speed * 3.2;
        const sw = Math.min(0.6, speed * 0.35) * Math.sin(phase);
        legL.rotation.x = sw;
        legR.rotation.x = -sw;
        armL.rotation.x = -sw * 0.8;
        armR.rotation.x = sw * 0.8;
      },
    };
  }

  function bike(rider, delivery) {
    const root = new THREE.Group();
    const frame = mat(delivery ? 0x222222 : 0x2f6fb0);
    const wGeo = new THREE.TorusGeometry(0.33, 0.04, 6, 18);
    const tire = mat(0x111111);
    const w1 = new THREE.Mesh(wGeo, tire);
    w1.rotation.y = Math.PI / 2;
    w1.position.set(0, 0.35, 0.55);
    const w2 = w1.clone();
    w2.position.z = -0.55;
    const bar = box(0.05, 0.05, 1.1, frame);
    bar.position.set(0, 0.7, 0);
    root.add(w1, w2, bar, shadow(0.5, 1.6));
    if (delivery) {
      // motorino del fattorino, con il bauletto
      const bodyM = box(0.4, 0.4, 1.0, mat(0x2a2a2a));
      bodyM.position.set(0, 0.55, 0);
      const crate = box(0.45, 0.45, 0.45, mat(0x19a974));
      crate.position.set(0, 1.55, -0.45);
      root.add(bodyM, crate);
    }
    const p = person({ shirt: delivery ? 0x19a974 : undefined });
    p.root.position.set(0, -0.15, -0.05);
    p.root.scale.setScalar(0.95);
    // seduto: gambe in avanti
    root.add(p.root);
    let phase = 0;
    return {
      root,
      anim(dt, speed) {
        phase += dt * speed * 2;
        w1.rotation.x = phase;
        w2.rotation.x = phase;
        p.anim(delivery ? 0 : dt, delivery ? 0 : speed * 0.6);
      },
    };
  }

  function pigeon() {
    const root = new THREE.Group();
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), mat(0x8a8f99));
    b.scale.set(1, 0.8, 1.5);
    b.position.y = 0.14;
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), mat(0x5f6670));
    h.position.set(0, 0.25, 0.13);
    const wingL = box(0.25, 0.02, 0.14, mat(0x7a808a));
    wingL.position.set(-0.15, 0.18, 0);
    const wingR = wingL.clone();
    wingR.position.x = 0.15;
    root.add(b, h, wingL, wingR);
    let t = Math.random() * 6;
    return {
      root,
      anim(dt, flying) {
        t += dt;
        const f = flying ? Math.sin(t * 30) * 0.8 : 0;
        wingL.rotation.z = f;
        wingR.rotation.z = -f;
        if (!flying) h.position.y = 0.25 + Math.max(0, Math.sin(t * 4)) * -0.06;
      },
    };
  }

  function barrier() {
    const root = new THREE.Group();
    const red = mat(0xd01818);
    const white = mat(0xf4f4f4);
    for (let i = 0; i < 4; i++) {
      const s = box(0.5, 0.25, 0.12, i % 2 ? white : red);
      s.position.set(-0.75 + i * 0.5, 0.85, 0);
      root.add(s);
    }
    for (const x of [-0.9, 0.9]) {
      const leg = box(0.08, 0.9, 0.5, mat(0x333333));
      leg.position.set(x, 0.45, 0);
      root.add(leg);
    }
    return { root };
  }

  function trafficLight() {
    const root = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.2, 8), mat(0x3a3d42));
    pole.position.y = 1.6;
    const head = box(0.32, 0.95, 0.28, mat(0x202225));
    head.position.y = 3.25;
    root.add(pole, head);
    const colors = [0xff2a1a, 0xffb000, 0x22dd55];
    const lamps = colors.map((c, i) => {
      const m = new THREE.MeshPhongMaterial({ color: 0x222222, emissive: c, emissiveIntensity: 0 });
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), m);
      lamp.position.set(0, 3.55 - i * 0.3, 0.15);
      root.add(lamp);
      // lato opposto: si vede da entrambe le direzioni dello stesso asse
      const back = lamp.clone();
      back.position.z = -0.15;
      root.add(back);
      return m;
    });
    return {
      root,
      set(state) {
        lamps[0].emissiveIntensity = state === "rosso" ? 3 : 0;
        lamps[1].emissiveIntensity = state === "giallo" ? 3 : 0;
        lamps[2].emissiveIntensity = state === "verde" ? 3 : 0;
      },
    };
  }

  // Colonna di luce sugli obiettivi delle missioni.
  function beacon(color) {
    const root = new THREE.Group();
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false });
    const col = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 30, 24, 1, true), m);
    col.position.y = 15;
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.2, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    root.add(col, ring);
    let t = 0;
    return {
      root,
      anim(dt) {
        t += dt;
        m.opacity = 0.25 + 0.12 * Math.sin(t * 3);
      },
    };
  }

  window.Meshes = { car, police, ambulance, bus, tram, person, bike, pigeon, barrier, trafficLight, beacon };
})();
