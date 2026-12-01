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
    const L = window.CarModels.CAR_MODELS[modelId].body.L;
    const glow = groundGlow(3.2, 8);
    glow.position.set(0, 0.03, L / 2 + 4);
    c.root.add(glow);
    return {
      root: c.root,
      parts: c,
      anim(dt, speed, opts) {
        glow.visible = !!(opts && opts.night) && !(opts && opts.crashed);
        for (const w of c.wheels) w.spin.rotation.x += (speed / wheelR) * dt;
        c.lights.tail.emissiveIntensity = opts && opts.braking ? 2.2 : opts && opts.night ? 0.9 : 0.4;
        c.lights.head.emissiveIntensity = opts && opts.night ? 2.5 : 0.6;
        const blink = opts && opts.hazard && Math.floor(performance.now() / 380) % 2 === 0;
        c.lights.indL.emissiveIntensity = blink ? 2.5 : 0;
        c.lights.indR.emissiveIntensity = blink ? 2.5 : 0;
      },
    };
  }

  // Fari e luci rosse per autobus e tram, accesi col buio; macchia di luce
  // sull'asfalto davanti.
  function vehicleLights(root, W, L, y) {
    const head = new THREE.MeshPhongMaterial({ color: 0xfff6d8, emissive: 0xfff0b0, emissiveIntensity: 0.4 });
    const tail = new THREE.MeshPhongMaterial({ color: 0xd01010, emissive: 0x900000, emissiveIntensity: 0.4 });
    for (const sx of [1, -1]) {
      const h = box(0.3, 0.14, 0.04, head);
      h.position.set(sx * (W / 2 - 0.3), y, L / 2 + 0.02);
      const t = box(0.22, 0.3, 0.04, tail);
      t.position.set(sx * (W / 2 - 0.2), y + 0.3, -L / 2 - 0.02);
      root.add(h, t);
    }
    const glow = groundGlow(W * 1.6, 9);
    glow.position.set(0, 0.03, L / 2 + 4.5);
    root.add(glow);
    return (dt, speed, opts) => {
      const night = opts && opts.night;
      head.emissiveIntensity = night ? 2.5 : 0.4;
      tail.emissiveIntensity = opts && opts.braking ? 2.2 : night ? 0.9 : 0.4;
      glow.visible = !!night;
    };
  }

  // Macchia di luce dei fari sull'asfalto (trasparente, sfumata).
  let glowTex = null;
  function groundGlow(w, l) {
    if (!glowTex) {
      const c = document.createElement("canvas");
      c.width = 64;
      c.height = 128;
      const g = c.getContext("2d");
      const grd = g.createRadialGradient(32, 120, 4, 32, 90, 90);
      grd.addColorStop(0, "rgba(255,240,200,0.75)");
      grd.addColorStop(0.5, "rgba(255,236,190,0.3)");
      grd.addColorStop(1, "rgba(255,236,190,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 128);
      glowTex = new THREE.CanvasTexture(c);
    }
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, l),
      new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = Math.PI;
    m.visible = false;
    return m;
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
    return { root, length: L, width: W, anim: vehicleLights(root, W, L, 0.75) };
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
    return { root, length: L, width: W, anim: vehicleLights(root, W, L, 0.9) };
  }

  const SHIRTS = [0x2f5d9f, 0x9f2f3a, 0x2f8f5a, 0x444444, 0xd9a400, 0x7a4fa0, 0xe8e8e8, 0x1f6f8f];
  const SKIN = [0xf1c9a5, 0xe0ac86, 0xc58c63, 0x8d5a3b];

  // Persona con ginocchia e gomiti: cammina piegando le gambe, il busto
  // sale e scende a ogni passo e le braccia oscillano.
  function person(opts) {
    const o = opts || {};
    const root = new THREE.Group();
    const bodyG = new THREE.Group(); // busto, testa e braccia: sale e scende
    root.add(bodyG);
    const shirt = mat(o.shirt || SHIRTS[Math.floor(Math.random() * SHIRTS.length)]);
    const pants = mat(o.pants || 0x2b2f3a);
    const skin = mat(SKIN[Math.floor(Math.random() * SKIN.length)]);
    const shoes = mat(0x1a1a1a);
    const torso = box(0.42, 0.62, 0.24, shirt);
    torso.position.y = 1.18;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), skin);
    head.position.y = 1.62;
    bodyG.add(torso, head);
    const legs = [];
    for (const x of [-0.11, 0.11]) {
      const hip = new THREE.Group();
      hip.position.set(x, 0.88, 0);
      const thigh = box(0.15, 0.44, 0.17, pants);
      thigh.position.y = -0.22;
      const knee = new THREE.Group();
      knee.position.y = -0.44;
      const shin = box(0.13, 0.42, 0.15, pants);
      shin.position.y = -0.21;
      const foot = box(0.12, 0.06, 0.24, shoes);
      foot.position.set(0, -0.41, 0.05);
      knee.add(shin, foot);
      hip.add(thigh, knee);
      root.add(hip);
      legs.push({ hip, knee });
    }
    const arms = [];
    const elbows = [];
    for (const x of [-0.28, 0.28]) {
      const g = new THREE.Group();
      g.position.set(x, 1.46, 0);
      const upper = box(0.11, 0.3, 0.12, shirt);
      upper.position.y = -0.15;
      const elbow = new THREE.Group();
      elbow.position.y = -0.3;
      const fore = box(0.1, 0.28, 0.11, o.gloves ? mat(0xffffff) : skin);
      fore.position.y = -0.14;
      elbow.add(fore);
      g.add(upper, elbow);
      bodyG.add(g);
      arms.push(g);
      elbows.push(elbow);
    }
    root.add(shadow(0.6, 0.5));
    if (o.helmet) {
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), mat(o.helmetColor || 0xffffff, { shininess: 80 }));
      h.position.y = 1.64;
      bodyG.add(h);
    }
    let phase = Math.random() * 6;
    return {
      root,
      arms,
      elbows,
      legs,
      anim(dt, speed) {
        phase += dt * (1.6 + speed * 1.9);
        const amp = Math.min(0.65, speed * 0.38);
        const sw = amp * Math.sin(phase);
        legs[0].hip.rotation.x = sw;
        legs[1].hip.rotation.x = -sw;
        // il ginocchio si piega quando la gamba torna avanti
        legs[0].knee.rotation.x = amp * 1.1 * Math.max(0, Math.sin(phase - 1.2));
        legs[1].knee.rotation.x = amp * 1.1 * Math.max(0, -Math.sin(phase - 1.2));
        arms[0].rotation.x = -sw * 0.8;
        arms[1].rotation.x = sw * 0.8;
        elbows[0].rotation.x = -0.25 - amp * 0.4 * Math.max(0, -Math.sin(phase));
        elbows[1].rotation.x = -0.25 - amp * 0.4 * Math.max(0, Math.sin(phase));
        bodyG.position.y = amp * 0.05 * Math.abs(Math.cos(phase));
        bodyG.rotation.y = sw * 0.12;
        if (speed < 0.05) {
          for (const l of legs) {
            l.hip.rotation.x *= 0.8;
            l.knee.rotation.x *= 0.8;
          }
        }
      },
      // al telefono (testimone che chiama)
      phone(on) {
        arms[1].rotation.x = on ? -0.4 : 0;
        arms[1].rotation.z = on ? -0.25 : 0;
        elbows[1].rotation.x = on ? -2.3 : -0.25;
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
      set(state, night) {
        const on = night ? 6 : 3; // di notte più luminosi
        lamps[0].emissiveIntensity = state === "rosso" ? on : 0;
        lamps[1].emissiveIntensity = state === "giallo" ? on : 0;
        lamps[2].emissiveIntensity = state === "verde" ? on : 0;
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

  // --- Oggetti in strada ---
  function cone() {
    const root = new THREE.Group();
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.6, 14), mat(0xff5a10, { shininess: 60 }));
    c.position.y = 0.33;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.08, 14), mat(0xffffff));
    band.position.y = 0.38;
    const base = box(0.38, 0.04, 0.38, mat(0x222222));
    base.position.y = 0.02;
    root.add(c, band, base);
    return { root, radius: 0.22, height: 0.64 };
  }

  function bin() {
    // bidone carrellato
    const root = new THREE.Group();
    const color = [0x2e6b34, 0x7a7d82, 0x2f5d9f, 0xd9a400][Math.floor(Math.random() * 4)];
    const b = box(0.58, 0.95, 0.7, mat(color, { shininess: 40 }));
    b.position.y = 0.5;
    const lid = box(0.62, 0.05, 0.76, mat(color, { shininess: 40 }));
    lid.position.y = 1.0;
    root.add(b, lid, shadow(0.7, 0.8));
    return { root, radius: 0.4, height: 1.05 };
  }

  function dumpster() {
    // cassonetto grande
    const root = new THREE.Group();
    const color = [0x2e6b34, 0x6d7075, 0xb0b3b8][Math.floor(Math.random() * 3)];
    const b = box(1.7, 1.25, 1.0, mat(color, { shininess: 30 }));
    b.position.y = 0.72;
    const lid = box(1.74, 0.06, 1.04, mat(0x2a2a2a));
    lid.position.y = 1.38;
    root.add(b, lid, shadow(1.9, 1.2));
    wheelsAt(root, [[0.7, 0.35], [-0.7, 0.35], [0.7, -0.35], [-0.7, -0.35]], 0.08, 0.06);
    return { root, radius: 0.95, height: 1.4 };
  }

  // Palo della luce o cartello stradale: cade ruotando attorno alla base.
  function pole(kind) {
    const root = new THREE.Group();
    const tiltG = new THREE.Group();
    root.add(tiltG);
    const grey = mat(0x4a4d52, { shininess: 50 });
    if (kind === "lampione") {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 6, 8), grey);
      p.position.y = 3;
      const arm = box(0.06, 0.06, 1.2, grey);
      arm.position.set(0, 5.9, 0.55);
      const lampMat = new THREE.MeshPhongMaterial({ color: 0xfff1c2, emissive: 0xffd27a, emissiveIntensity: 0.2 });
      const lamp = box(0.3, 0.1, 0.45, lampMat);
      lamp.position.set(0, 5.83, 1.05);
      tiltG.add(p, arm, lamp);
      return { root, tilt: tiltG, lamp: lampMat, radius: 0.12 };
    }
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 8), grey);
    p.position.y = 1.2;
    tiltG.add(p);
    const signs = [
      { color: 0xd01818, shape: "round" },
      { color: 0x1f4fbf, shape: "round" },
      { color: 0x1f4fbf, shape: "square" },
    ];
    const sg = signs[Math.floor(Math.random() * signs.length)];
    const plate =
      sg.shape === "round"
        ? new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 20), mat(sg.color))
        : box(0.55, 0.55, 0.03, mat(sg.color));
    if (sg.shape === "round") plate.rotation.x = Math.PI / 2;
    plate.position.y = 2.2;
    const inner = sg.shape === "round" ? new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.035, 20), mat(0xffffff)) : box(0.35, 0.35, 0.035, mat(0xffffff));
    if (sg.shape === "round") inner.rotation.x = Math.PI / 2;
    inner.position.y = 2.2;
    tiltG.add(plate, inner);
    return { root, tilt: tiltG, radius: 0.1 };
  }

  // Autovelox: colonnina grigia con la cassa davanti.
  function speedCamera() {
    const root = new THREE.Group();
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.6, 10), mat(0x5a5d62));
    p.position.y = 1.3;
    const boxM = box(0.42, 0.55, 0.42, mat(0x8a8f96, { shininess: 60 }));
    boxM.position.y = 2.75;
    const flashMat = new THREE.MeshPhongMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0 });
    const lens = box(0.18, 0.12, 0.04, flashMat);
    lens.position.set(0, 2.82, 0.22);
    const stripe = box(0.44, 0.08, 0.44, mat(0xf2b705));
    stripe.position.y = 2.42;
    root.add(p, boxM, lens, stripe);
    return { root, flash: flashMat };
  }

  // Elicottero della polizia con il faro.
  function helicopter() {
    const root = new THREE.Group();
    const blue = mat(0x1b2a5e, { shininess: 70 });
    const white = mat(0xf2f2f2, { shininess: 70 });
    const cab = new THREE.Mesh(new THREE.SphereGeometry(1.2, 16, 12), blue);
    cab.scale.set(1, 0.9, 1.5);
    const glassM = new THREE.Mesh(new THREE.SphereGeometry(1.0, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x1c2833, { shininess: 140 }));
    glassM.position.set(0, 0.1, 0.8);
    glassM.rotation.x = Math.PI / 2.6;
    const tail = box(0.3, 0.35, 4.2, white);
    tail.position.set(0, 0.2, -3.2);
    const fin = box(0.08, 1.0, 0.6, blue);
    fin.position.set(0, 0.7, -5.2);
    const skidL = box(0.08, 0.08, 2.6, mat(0x333333));
    skidL.position.set(-0.8, -1.15, 0);
    const skidR = skidL.clone();
    skidR.position.x = 0.8;
    const rotor = new THREE.Group();
    rotor.position.y = 1.25;
    for (let i = 0; i < 4; i++) {
      const blade = box(0.25, 0.04, 9, mat(0x222222));
      blade.rotation.y = (i * Math.PI) / 2;
      rotor.add(blade);
    }
    const tailRotor = box(0.04, 1.4, 0.12, mat(0x222222));
    tailRotor.position.set(0.2, 0.7, -5.2);
    root.add(cab, glassM, tail, fin, skidL, skidR, rotor, tailRotor);
    // faro: cono di luce verso terra (si vede di notte)
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff4d0, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const beam = new THREE.Mesh(new THREE.ConeGeometry(6, 1, 24, 1, true), beamMat);
    root.add(beam);
    const lb = lightBar(root, -0.9, 0.4, 1.0);
    let t = 0;
    return {
      root,
      beam,
      anim(dt, night) {
        t += dt;
        rotor.rotation.y += dt * 28;
        tailRotor.rotation.x += dt * 40;
        beam.visible = night;
        lb(dt, true);
      },
    };
  }

  // Insegna a terra per i posti speciali: garage, carrozzeria, distributore.
  function placeMarker(kind) {
    const root = new THREE.Group();
    const colors = { nascondiglio: 0x6b2fa3, vernice: 0xf06a14, benzina: 0x19a974, ospedale: 0xd01818 };
    const color = colors[kind] || 0xffffff;
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.4, 4, 36), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    root.add(ring);
    if (kind === "benzina") {
      const pump = box(0.6, 1.7, 0.45, mat(0x19a974, { shininess: 50 }));
      pump.position.set(0, 0.85, 0);
      const top = box(0.64, 0.25, 0.5, mat(0xffffff));
      top.position.y = 1.8;
      const hose = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.025, 6, 16, Math.PI), mat(0x111111));
      hose.position.set(0.33, 1.1, 0);
      hose.rotation.y = Math.PI / 2;
      const roofM = box(4.5, 0.25, 4.5, mat(0xf4f4f2));
      roofM.position.y = 4.4;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4.3, 10), mat(0xdddddd));
      leg.position.set(0, 2.2, -1.5);
      root.add(pump, top, hose, roofM, leg);
    } else if (kind === "nascondiglio") {
      // garage con la serranda
      const wall = box(4.4, 3.2, 0.3, mat(0x9a948a));
      wall.position.set(0, 1.6, -4);
      const door = box(3.0, 2.4, 0.08, mat(0x55585e, { shininess: 50 }));
      door.position.set(0, 1.2, -3.82);
      root.add(wall, door);
    } else if (kind === "vernice") {
      const wall = box(4.4, 3.2, 0.3, mat(0xe8e4d8));
      wall.position.set(0, 1.6, -4);
      const sign = box(3.4, 0.6, 0.08, mat(0xf06a14));
      sign.position.set(0, 2.7, -3.8);
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.5, 14), mat(0x1f4fbf));
      can.position.set(1.6, 0.25, -3.3);
      root.add(wall, sign, can);
    } else if (kind === "ospedale") {
      const sign = box(1.4, 1.4, 0.1, mat(0xffffff));
      sign.position.set(0, 2.6, -3.5);
      const crossA = box(0.9, 0.28, 0.12, mat(0xd01818));
      crossA.position.set(0, 2.6, -3.44);
      const crossB = box(0.28, 0.9, 0.12, mat(0xd01818));
      crossB.position.set(0, 2.6, -3.44);
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2, 8), mat(0x5a5d62));
      p.position.set(0, 1, -3.5);
      root.add(sign, crossA, crossB, p);
    }
    return { root };
  }

  // Strisce a terra all'inizio e alla fine delle zone di velocità.
  function zoneLine(width) {
    const root = new THREE.Group();
    for (let i = 0; i < 8; i++) {
      const s = box(width / 8 - 0.05, 0.01, 0.5, mat(i % 2 ? 0xffffff : 0x111111));
      s.position.set(-width / 2 + (i + 0.5) * (width / 8), 0.03, 0);
      root.add(s);
    }
    return { root };
  }

  // Tombino (cerchio scuro) e dosso (fascia a strisce gialle e nere).
  function manhole() {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.02, 18), mat(0x2b2b2d, { shininess: 70 }));
    m.position.y = 0.015;
    const root = new THREE.Group();
    root.add(m);
    return { root };
  }

  function speedBump(width) {
    const root = new THREE.Group();
    const n = Math.max(4, Math.round(width / 0.8));
    for (let i = 0; i < n; i++) {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, width / n - 0.02, 10, 1, false, 0, Math.PI), mat(i % 2 ? 0xf2c200 : 0x1a1a1a, { shininess: 30 }));
      s.rotation.z = Math.PI / 2;
      s.rotation.y = 0;
      s.position.set(-width / 2 + (i + 0.5) * (width / n), 0, 0);
      s.scale.set(1, 1, 0.35);
      root.add(s);
    }
    return { root };
  }

  // Pozzanghera: lucida, scura, riflette le luci col buio.
  function puddle(w, l) {
    const m = new THREE.Mesh(
      new THREE.CircleGeometry(1, 20),
      new THREE.MeshPhongMaterial({ color: 0x23272e, shininess: 200, specular: 0xcfd8e6, transparent: true, opacity: 0.7, depthWrite: false })
    );
    m.rotation.x = -Math.PI / 2;
    m.scale.set(w, l, 1);
    m.position.y = 0.025;
    const root = new THREE.Group();
    root.add(m);
    return { root, mat: m.material };
  }

  // Luce colorata riflessa su un muro (lampeggianti) o luce dei fari.
  function wallGlow(color) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color, map: glowTexRound(), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
    );
    return { root: m, mat: m.material };
  }
  let roundTex = null;
  function glowTexRound() {
    if (roundTex) return roundTex;
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d");
    const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    roundTex = new THREE.CanvasTexture(c);
    return roundTex;
  }

  window.Meshes = {
    car, police, ambulance, bus, tram, person, bike, pigeon, barrier, trafficLight, beacon,
    cone, bin, dumpster, pole, speedCamera, helicopter, placeMarker, zoneLine, manhole, speedBump, puddle, wallGlow, groundGlow,
  };
})();
