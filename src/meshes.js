// ============================================================================
// MODELLI 3D DEGLI ALTRI — autobus, tram, persone, biciclette, motorini dei
// fattorini, polizia, ambulanza, vigile, piccioni, transenne, semafori.
// Forme semplici, coerenti con l'auto. Assi: x destra, y alto, z avanti.
// Geometrie e materiali sono condivisi (cache) e le parti ferme si fondono
// per materiale: tante persone e oggetti in scena costano poco.
// Ogni funzione restituisce { root, anim(dt, speed) } (anim facoltativa).
// ============================================================================

(function () {
  // Materiali e geometrie condivisi: con decine di pedoni, bici e oggetti in
  // scena, rifarli ogni volta costava memoria e cambi di stato sulla GPU.
  // Chi deve cambiare un materiale da solo (luci, lampeggianti, lampioni)
  // ne crea uno suo con new THREE.MeshPhongMaterial, mai con mat().
  const MAT_CACHE = new Map();
  const mat = (color, extra) => {
    const key = color + "|" + (extra ? JSON.stringify(extra) : "");
    let m = MAT_CACHE.get(key);
    if (!m) {
      m = new THREE.MeshPhongMaterial(Object.assign({ color, shininess: 30 }, extra || {}));
      MAT_CACHE.set(key, m);
    }
    return m;
  };
  const GEO_CACHE = new Map();
  const r3 = (v) => Math.round(v * 1000) / 1000;
  function boxGeo(w, h, l) {
    const key = "b" + r3(w) + "|" + r3(h) + "|" + r3(l);
    let g = GEO_CACHE.get(key);
    if (!g) {
      g = new THREE.BoxGeometry(w, h, l);
      GEO_CACHE.set(key, g);
    }
    return g;
  }
  // Sfera (o calotta) condivisa: gli angoli si arrotondano per riusarla di più.
  function sphereGeo(r, ws, hs, thetaLen) {
    const tl = thetaLen === undefined ? Math.PI : Math.round(thetaLen * 20) / 20;
    const key = "s" + r3(r) + "|" + ws + "|" + hs + "|" + tl;
    let g = GEO_CACHE.get(key);
    if (!g) {
      g = new THREE.SphereGeometry(r, ws, hs, 0, Math.PI * 2, 0, tl);
      GEO_CACHE.set(key, g);
    }
    return g;
  }
  function cachedGeo(key, make) {
    let g = GEO_CACHE.get(key);
    if (!g) {
      g = make();
      GEO_CACHE.set(key, g);
    }
    return g;
  }
  const box = (w, h, l, m) => new THREE.Mesh(boxGeo(w, h, l), m);
  // Parti ferme fuse in una mesh per materiale (vedi Car3D.mergeStatic).
  const fuse = (g, keep) => (window.Car3D && window.Car3D.mergeStatic ? window.Car3D.mergeStatic(g, keep) : g);

  // Ombra sotto gli oggetti: macchia sfumata (non più un rettangolo netto),
  // con al centro un velo più scuro dove l'oggetto tocca terra.
  let shadowMat = null;
  function shadow(w, l) {
    if (!shadowMat) {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d");
      const grd = g.createRadialGradient(32, 32, 4, 32, 32, 32);
      grd.addColorStop(0, "rgba(0,0,0,0.5)");
      grd.addColorStop(0.55, "rgba(0,0,0,0.32)");
      grd.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 64);
      shadowMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
    }
    const m = new THREE.Mesh(cachedGeo("plane1", () => new THREE.PlaneGeometry(1, 1)), shadowMat);
    m.rotation.x = -Math.PI / 2;
    m.scale.set(w * 1.15, l * 1.15, 1);
    m.position.y = 0.02;
    return m;
  }

  function wheelsAt(root, positions, r, w) {
    const geo = cachedGeo("w" + r3(r) + "|" + r3(w), () => new THREE.CylinderGeometry(r, r, w, 14));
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

  // Mozzo grigio a otto lati sulle ruote grandi (bus, tram): si vede girare,
  // le ruote non sembrano più cilindri neri pieni. Gira con la ruota.
  function hubCaps(wheels, r, w) {
    const geo = cachedGeo("mozzo" + r3(r) + "|" + r3(w), () => new THREE.CylinderGeometry(r * 0.56, r * 0.56, w + 0.02, 8));
    const m = mat(0x9aa0a6, { shininess: 70 });
    for (const wh of wheels) wh.add(new THREE.Mesh(geo, m));
  }

  // Finestrini di bus e tram: di notte le luci accese dentro li rendono
  // chiari e caldi. Un materiale per tutti (la notte è uguale per tutti).
  let transitGlass = null;
  function transitGlassMat() {
    if (!transitGlass) transitGlass = new THREE.MeshPhongMaterial({ color: 0x1c2833, shininess: 120, emissive: 0xffdfa0, emissiveIntensity: 0 });
    return transitGlass;
  }

  // Lampeggianti blu. Con glowParent anche il riflesso blu sull'asfalto
  // attorno al mezzo, che passa da un lato all'altro col lampeggio (più
  // forte col buio).
  function lightBar(root, y, z, width, glowParent) {
    const blue = new THREE.MeshPhongMaterial({ color: 0x1030a0, emissive: 0x2050ff, emissiveIntensity: 0 });
    const blue2 = blue.clone();
    const a = box(width / 2 - 0.02, 0.1, 0.2, blue);
    a.position.set(-width / 4, y, z);
    const b = box(width / 2 - 0.02, 0.1, 0.2, blue2);
    b.position.set(width / 4, y, z);
    root.add(a, b);
    let glow = null;
    if (glowParent) {
      glow = new THREE.Mesh(
        cachedGeo("plane1", () => new THREE.PlaneGeometry(1, 1)),
        new THREE.MeshBasicMaterial({ color: 0x2a5cff, map: glowTexRound(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      glow.rotation.x = -Math.PI / 2;
      glow.scale.set(6.5, 6.5, 1);
      glow.position.y = 0.04;
      glow.visible = false;
      glowParent.add(glow);
    }
    let t = 0;
    return (dt, on, night) => {
      t += dt;
      const ph = Math.floor(t * 6) % 2;
      blue.emissiveIntensity = on && ph ? 3 : 0;
      blue2.emissiveIntensity = on && !ph ? 3 : 0;
      if (glow) {
        glow.visible = !!on;
        glow.material.opacity = night ? 0.5 : 0.15;
        glow.position.x = ph ? -0.8 : 0.8;
      }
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
    // frecce arancioni ai quattro angoli: lampeggiano in svolta e in emergenza
    const indL = new THREE.MeshPhongMaterial({ color: 0xc87a12, emissive: 0xff9a1a, emissiveIntensity: 0 });
    const indR = new THREE.MeshPhongMaterial({ color: 0xc87a12, emissive: 0xff9a1a, emissiveIntensity: 0 });
    for (const sx of [1, -1]) {
      for (const sz of [1, -1]) {
        const ind = box(0.05, 0.12, 0.16, sx > 0 ? indR : indL);
        ind.position.set(sx * (W / 2 + 0.02), y + 0.05, sz * (L / 2 - 0.12));
        root.add(ind);
      }
    }
    const glow = groundGlow(W * 1.6, 9);
    glow.position.set(0, 0.03, L / 2 + 4.5);
    root.add(glow);
    return (dt, speed, opts) => {
      const night = opts && opts.night;
      if (transitGlass) transitGlass.emissiveIntensity = night ? 0.5 : 0;
      head.emissiveIntensity = night ? 2.5 : 0.4;
      tail.emissiveIntensity = opts && opts.braking ? 2.2 : night ? 0.9 : 0.4;
      glow.visible = !!night;
      const o = opts || {};
      const blink = Math.floor(performance.now() / 380) % 2 === 0;
      indL.emissiveIntensity = blink && (o.hazard || o.indicator === -1) ? 2.5 : 0;
      indR.emissiveIntensity = blink && (o.hazard || o.indicator === 1) ? 2.5 : 0;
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
    const bar = lightBar(c.parts.body, 1.52, -0.2, 1.0, c.root);
    sidePanels(c.parts.body, "POLIZIA", "#1b2a5e", "#ffffff", 1.76, 0.5, -0.1, 1.4, 0.2);
    const base = c.anim;
    c.anim = (dt, speed, opts) => {
      base(dt, speed, opts);
      bar(dt, opts && opts.siren, opts && opts.night);
    };
    return c;
  }

  function ambulance() {
    const c = car("furgone", "#f7f7f5", "AMBUL");
    const body = c.parts.body;
    const red = mat(0xd01818);
    const stripe = box(1.97, 0.18, 4.6, red);
    stripe.position.set(0, 1.0, -0.1);
    body.add(stripe);
    const bar = lightBar(body, 2.27, 1.6, 1.3, c.root);
    sidePanels(body, "AMBULANZA", "#f7f7f5", "#d01818", 1.95, 1.5, -0.4, 2.2, 0.36);
    // croce rossa sul tetto (si vede dall'alto) e porte dietro con i vetri
    // e una croce per anta; misure prese dal furgone
    const fb = window.CarModels.CAR_MODELS.furgone.body;
    const rearZ = fb.cabinShift - (fb.L * fb.cabinLen) / 2 - 0.008;
    const roofTop = fb.roofY - 0.04;
    const rA = box(0.9, 0.02, 0.26, red);
    rA.position.set(0, roofTop + 0.01, -0.8);
    const rB = box(0.26, 0.02, 0.9, red);
    rB.position.set(0, roofTop + 0.01, -0.8);
    body.add(rA, rB);
    const glassM = mat(0x1c2833, { shininess: 120 });
    for (const sx of [1, -1]) {
      const win = box(0.55, 0.42, 0.012, glassM);
      win.position.set(sx * 0.45, fb.beltY + 0.66, rearZ);
      const cA = box(0.26, 0.08, 0.012, red);
      cA.position.set(sx * 0.45, fb.beltY + 0.18, rearZ);
      const cB = box(0.08, 0.26, 0.012, red);
      cB.position.set(sx * 0.45, fb.beltY + 0.18, rearZ);
      body.add(win, cA, cB);
    }
    // le parti nuove si fondono con quelle già fuse (stesso materiale)
    fuse(body, new Set([c.parts.lower, ...c.parts.detachable.map((d) => d.mesh)]));
    const base = c.anim;
    c.anim = (dt, speed, opts) => {
      base(dt, speed, opts);
      bar(dt, opts && opts.siren, opts && opts.night);
    };
    return c;
  }

  // Scritta su un pannello (fiancate di furgoni, taxi, mezzi pubblici).
  function textTex(text, bg, fg, w, h) {
    const c = document.createElement("canvas");
    c.width = w || 512;
    c.height = h || 96;
    const g = c.getContext("2d");
    g.fillStyle = bg;
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = fg;
    g.font = `bold ${Math.round(c.height * 0.62)}px Arial`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, c.width / 2, c.height / 2 + 2);
    return new THREE.CanvasTexture(c);
  }

  // Manifesto retroilluminato delle pensiline (uno solo, condiviso).
  let adMat = null;
  function adMaterial() {
    if (adMat) return adMat;
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 216;
    const g = c.getContext("2d");
    const grd = g.createLinearGradient(0, 0, 0, 216);
    grd.addColorStop(0, "#1f6f8f");
    grd.addColorStop(1, "#f2c200");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 216);
    g.fillStyle = "rgba(255,255,255,0.85)";
    g.beginPath();
    g.arc(64, 92, 34, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#111111";
    g.font = "bold 22px Arial";
    g.textAlign = "center";
    g.fillText("TINY", 64, 170);
    g.fillText("CRIME", 64, 196);
    adMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c) });
    return adMat;
  }

  function sidePanels(root, text, bg, fg, W, y, z, len, hgt) {
    const m = new THREE.MeshBasicMaterial({ map: textTex(text, bg, fg) });
    for (const sx of [1, -1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(len, hgt), m);
      p.position.set(sx * (W / 2 + 0.012), y, z);
      p.rotation.y = (sx * Math.PI) / 2;
      root.add(p);
    }
  }

  // Auto del traffico: ruote che girano e sterzano, cassa che si inclina in
  // frenata e in curva, frecce nelle svolte, stop quando rallenta,
  // ammaccature dopo gli urti, fari a terra col buio.
  function car(modelId, color, plate, extra) {
    // automobilisti diversi l'uno dall'altro (maglia, pelle, capelli)
    const c = window.Car3D.buildCarMesh(modelId, color, plate, Object.assign({ driverVariety: true }, extra || {}));
    const b = window.CarModels.CAR_MODELS[modelId].body;
    const wheelR = b.wheelR;
    const L = b.L;
    const glow = groundGlow(3.2, 8);
    glow.position.set(0, 0.03, L / 2 + 4);
    c.root.add(glow);
    let steer = 0;
    let pitch = 0;
    let roll = 0;
    return {
      root: c.root,
      parts: c,
      dent(lx, lz, s) {
        if (window.Car3D.dentMesh) window.Car3D.dentMesh(c, lx, lz, s);
      },
      anim(dt, speed, opts) {
        const o = opts || {};
        glow.visible = !!o.night && !o.crashed;
        steer += ((o.steer || 0) - steer) * Math.min(1, 6 * dt);
        pitch += ((o.pitch || 0) - pitch) * Math.min(1, 5 * dt);
        roll += ((o.roll || 0) - roll) * Math.min(1, 5 * dt);
        for (const w of c.wheels) {
          w.spin.rotation.x += (speed / wheelR) * dt;
          if (w.front) w.pivot.rotation.y = steer;
        }
        c.body.rotation.x = pitch;
        c.body.rotation.z = roll;
        c.lights.tail.emissiveIntensity = o.braking ? 2.2 : o.night ? 0.9 : 0.4;
        c.lights.head.emissiveIntensity = o.night ? 2.5 : 0.6;
        const blink = Math.floor(performance.now() / 380) % 2 === 0;
        const left = o.hazard || o.indicator === -1;
        const right = o.hazard || o.indicator === 1;
        c.lights.indL.emissiveIntensity = blink && left ? 2.5 : 0;
        c.lights.indR.emissiveIntensity = blink && right ? 2.5 : 0;
        if (c.lights.stop) c.lights.stop.emissiveIntensity = o.braking && !o.crashed ? 2.4 : 0;
        // col buio gli stop accesi arrossano l'asfalto dietro
        if (c.brakeGlow) c.brakeGlow.visible = !!o.night && !!o.braking && !o.crashed;
        if (c.sheen) c.sheen.opacity = o.night ? 0.05 : 0.2;
        // chi guida guarda verso la curva; dopo un urto si guarda intorno
        const nk = c.driver && c.driver.userData.neck;
        if (nk) {
          const want = o.crashed ? Math.sin(performance.now() / 900) * 0.8 : steer * 1.4;
          nk.rotation.y += (want - nk.rotation.y) * Math.min(1, 4 * dt);
        }
      },
    };
  }

  // Taxi: bianco (o giallo) con l'insegna sul tetto.
  function taxi() {
    const c = car("utilitaria", Math.random() < 0.5 ? "#f2f2ee" : "#f2c200", `TX ${100 + Math.floor(Math.random() * 900)}`);
    const sign = box(0.5, 0.16, 0.22, new THREE.MeshPhongMaterial({ color: 0xffffff, emissive: 0xffe9a0, emissiveIntensity: 0.4 }));
    sign.position.set(0, 1.53, -0.15);
    c.parts.body.add(sign);
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.12), new THREE.MeshBasicMaterial({ map: textTex("TAXI", "#ffffff", "#111111", 256, 64) }));
    for (const sz of [1, -1]) {
      const l = label.clone();
      l.position.set(0, 1.53, -0.15 + sz * 0.112);
      if (sz < 0) l.rotation.y = Math.PI;
      c.parts.body.add(l);
    }
    // l'insegna si accende col buio
    const base = c.anim;
    c.anim = (dt, speed, opts) => {
      base(dt, speed, opts);
      sign.material.emissiveIntensity = opts && opts.night ? 1.7 : 0.4;
    };
    return c;
  }

  // Furgone delle consegne con la scritta sulle fiancate.
  function deliveryVan() {
    const c = car("furgone", "#f4f4f2", `CN ${100 + Math.floor(Math.random() * 900)}`);
    sidePanels(c.parts.body, "CONSEGNE", "#19a974", "#ffffff", 1.95, 1.55, -0.6, 2.4, 0.42);
    return c;
  }

  // Autobus: porte, ruote che girano, numero di linea luminoso, fari.
  function bus() {
    const root = new THREE.Group();
    const L = 12;
    const W = 2.5;
    const paint = mat(0xf0a500, { shininess: 60 });
    const body = box(W, 2.6, L, paint);
    body.position.y = 1.65;
    const glass = box(W + 0.02, 0.9, L - 1.2, transitGlassMat()); // accesi di notte
    glass.position.set(0, 2.1, -0.2);
    const front = box(W - 0.2, 1.4, 0.05, mat(0x1c2833, { shininess: 120 }));
    front.position.set(0, 2.0, L / 2 + 0.01);
    const roof = box(W - 0.3, 0.25, 3, mat(0xdddddd));
    roof.position.set(0, 3.05, -2);
    root.add(body, glass, front, roof, shadow(W + 0.3, L + 0.4));
    // porte sul lato destro
    for (const z of [L / 2 - 1.2, 0.2, -L / 2 + 2]) {
      const door = box(0.04, 2.0, 1.1, mat(0x2a2f36, { shininess: 90 }));
      door.position.set(W / 2 + 0.01, 1.45, z);
      root.add(door);
    }
    // numero di linea
    const line = String(1 + Math.floor(Math.random() * 99));
    const signMat = new THREE.MeshBasicMaterial({ map: textTex(`${line}  CENTRO`, "#111111", "#ffb000", 512, 96) });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.32), signMat);
    sign.position.set(0, 2.78, L / 2 + 0.03);
    root.add(sign);
    // numero di linea anche dietro
    const signB = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.26), new THREE.MeshBasicMaterial({ map: textTex(line, "#111111", "#ffb000", 256, 64) }));
    signB.position.set(0, 2.78, -L / 2 - 0.03);
    signB.rotation.y = Math.PI;
    root.add(signB);
    // montanti tra i finestrini, in tinta
    for (let i = 0; i < 9; i++) {
      const z = -L / 2 + 1.0 + i * 1.25;
      for (const sx of [1, -1]) {
        // a destra niente montanti sopra le porte
        if (sx > 0 && [L / 2 - 1.2, 0.2, -L / 2 + 2].some((dz) => Math.abs(dz - z) < 0.7)) continue;
        const post = box(0.03, 0.9, 0.1, paint);
        post.position.set(sx * (W / 2 + 0.02), 2.1, z);
        root.add(post);
      }
    }
    // specchi «a orecchio» davanti, passaruota scuri, griglia del motore dietro
    for (const sx of [1, -1]) {
      const arm = box(0.04, 0.04, 0.5, mat(0x1d1d1d));
      arm.position.set(sx * (W / 2 + 0.05), 2.6, L / 2 + 0.2);
      const mir = box(0.08, 0.42, 0.18, mat(0x1d1d1d));
      mir.position.set(sx * (W / 2 + 0.08), 2.35, L / 2 + 0.42);
      root.add(arm, mir);
      for (const z of [3.8, -3.6]) {
        const arch = box(0.04, 0.12, 1.3, mat(0x1d1d1d));
        arch.position.set(sx * (W / 2 + 0.01), 1.08, z);
        root.add(arch);
      }
    }
    for (let i = 0; i < 4; i++) {
      const slat = box(1.6, 0.05, 0.03, mat(0x2a2a2a));
      slat.position.set(0, 0.95 + i * 0.12, -L / 2 - 0.015);
      root.add(slat);
    }
    const wheels = wheelsAt(root, [[W / 2 - 0.15, 3.8], [-W / 2 + 0.15, 3.8], [W / 2 - 0.15, -3.6], [-W / 2 + 0.15, -3.6]], 0.5, 0.35);
    hubCaps(wheels, 0.5, 0.35);
    const lights = vehicleLights(root, W, L, 0.75);
    fuse(root, new Set(wheels));
    return {
      root, length: L, width: W,
      anim(dt, speed, opts) {
        lights(dt, speed, opts);
        for (const w of wheels) w.rotation.x += (speed / 0.5) * dt;
      },
    };
  }

  // Tram: due casse snodate, pantografo, ruote, numero di linea.
  function tram() {
    const root = new THREE.Group();
    const L = 24;
    const W = 2.4;
    const paint = mat(0xf2c200, { shininess: 60 });
    for (const [z, len] of [[L / 4 + 0.2, L / 2 - 0.4], [-L / 4 - 0.2, L / 2 - 0.4]]) {
      const body = box(W, 2.6, len, paint);
      body.position.set(0, 1.75, z);
      const glass = box(W + 0.02, 1.0, len - 1, transitGlassMat()); // accesi di notte
      glass.position.set(0, 2.15, z);
      const skirt = box(W + 0.02, 0.35, len, mat(0x2a2a2a));
      skirt.position.set(0, 0.55, z);
      root.add(body, glass, skirt);
    }
    const joint = box(W - 0.3, 2.4, 0.8, mat(0x333333));
    joint.position.y = 1.7;
    const pBase = box(0.6, 0.15, 0.8, mat(0x333333));
    pBase.position.set(0, 3.1, 4);
    // pantografo a braccio singolo: braccio basso indietro, braccio alto in
    // avanti fino allo strisciante sul filo
    const iron = mat(0x333333);
    const seg = (y1, z1, y2, z2, t) => {
      const l = Math.hypot(y2 - y1, z2 - z1);
      const m = box(t, l, t, iron);
      m.position.set(0, (y1 + y2) / 2, (z1 + z2) / 2);
      m.rotation.x = Math.atan2(z2 - z1, y2 - y1);
      root.add(m);
    };
    seg(3.18, 4.3, 3.75, 3.35, 0.07);
    seg(3.75, 3.35, 4.2, 4.35, 0.05);
    seg(3.18, 4.1, 3.6, 3.5, 0.03); // tirante
    const shoe = box(1.4, 0.05, 0.1, iron);
    shoe.position.set(0, 4.2, 4.35);
    const horns = box(1.6, 0.03, 0.03, iron);
    horns.position.set(0, 4.17, 4.35);
    root.add(joint, pBase, shoe, horns, shadow(W + 0.3, L + 0.4));
    // porte sul lato destro, con il vetro
    for (const z of [L / 2 - 2.5, L / 4 - 2, -L / 4 + 2, -L / 2 + 2.5]) {
      const door = box(0.04, 2.1, 1.3, mat(0x2a2f36, { shininess: 90 }));
      door.position.set(W / 2 + 0.01, 1.55, z);
      const split = box(0.05, 2.1, 0.03, mat(0x111111));
      split.position.set(W / 2 + 0.015, 1.55, z);
      root.add(door, split);
    }
    const line = String(1 + Math.floor(Math.random() * 33));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.3), new THREE.MeshBasicMaterial({ map: textTex(line, "#111111", "#ffb000", 256, 64) }));
    sign.position.set(0, 2.85, L / 2 + 0.02); // sulla faccia davanti, non dentro la cassa
    root.add(sign);
    // il numero si legge anche da dietro
    const signB = new THREE.Mesh(sign.geometry, sign.material);
    signB.position.set(0, 2.85, -L / 2 - 0.02);
    signB.rotation.y = Math.PI;
    root.add(signB);
    const wheels = wheelsAt(root, [[W / 2 - 0.2, 9], [-W / 2 + 0.2, 9], [W / 2 - 0.2, -9], [-W / 2 + 0.2, -9], [W / 2 - 0.2, 0.9], [-W / 2 + 0.2, 0.9]], 0.35, 0.2);
    hubCaps(wheels, 0.35, 0.2);
    const lights = vehicleLights(root, W, L, 0.9);
    fuse(root, new Set(wheels));
    // scintilla azzurra tra strisciante e filo: scatta ogni tanto in marcia
    // (si nota soprattutto col buio)
    const arc = new THREE.Mesh(
      sphereGeo(0.12, 6, 4),
      new THREE.MeshBasicMaterial({ color: 0xbfe4ff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    arc.position.set(0, 4.24, 4.35);
    arc.visible = false;
    root.add(arc);
    return {
      root, length: L, width: W,
      anim(dt, speed, opts) {
        lights(dt, speed, opts);
        for (const w of wheels) w.rotation.x += (speed / 0.35) * dt;
        const night = !!(opts && opts.night);
        const fl = speed > 1.5 && Math.random() < (night ? 0.1 : 0.04);
        arc.visible = fl;
        if (fl) {
          arc.position.x = (Math.random() - 0.5) * 1.1;
          arc.scale.setScalar(0.5 + Math.random() * (night ? 1.2 : 0.6));
        }
      },
    };
  }

  const SHIRTS = [0x2f5d9f, 0x9f2f3a, 0x2f8f5a, 0x444444, 0xd9a400, 0x7a4fa0, 0xe8e8e8, 0x1f6f8f, 0xc05a2a, 0x6b6b6b];
  const PANTS = [0x2b2f3a, 0x3a4b6b, 0x1d1d1d, 0x5a4a3a, 0x7a7d82, 0x23324f];
  const SKIN = [0xf1c9a5, 0xe0ac86, 0xc58c63, 0x8d5a3b];
  const HAIR = [0x2a1d14, 0x5a3b22, 0x111111, 0xb8945a, 0x8a8a8a, 0x7a2e1a];
  const GREY_HAIR = [0x9a9a9a, 0xc4c4c4, 0xe6e6e2];
  const SHOES = [0x1a1a1a, 0xf2f2f2, 0x5a3b22, 0x2f5d9f, 0xb03030];
  const JACKETS = [0x2b2b2b, 0x5a4a3a, 0x23324f, 0x6b2f2f, 0x3f5a3a, 0x8a7a62, 0x1d1d1d, 0x9a948a];
  const SKIRTS = [0x23324f, 0x1d1d1d, 0x7a2e3a, 0x5a4a3a, 0x2f5d9f, 0x3f5a3a];
  const CAPS = [0x1d1d1d, 0x9f2f3a, 0x2f5d9f, 0xe8e8e8, 0x2f8f5a];

  // Persona: altezza e corporatura diverse, capelli (corti, lunghi, coda,
  // calvi, berretto), barba, giacca aperta o maniche lunghe, gonna, scarpe,
  // a volte borsa o zaino; qualche anziano curvo col bastone. Si muove con
  // anche, ginocchia e gomiti, ognuno col suo passo e il suo modo di
  // muovere le braccia; il busto si piega in avanti attorno alle anche
  // quando corre e gira in senso opposto alle gambe, la testa resta ferma e
  // guarda ciò che le interessa (da fermo si guarda intorno). Cade e si
  // rialza; si siede; esulta; con la pioggia apre l'ombrello.
  // o.rider (o o.height dato): chi sta in sella, senza bastone, gonna e borsa.
  function person(opts) {
    const o = opts || {};
    const pick = (l) => l[Math.floor(Math.random() * l.length)];
    const rider = !!o.rider || o.height !== undefined;
    const elder = !rider && !o.helmet && !o.shirt && Math.random() < 0.12;
    const root = new THREE.Group();
    const scaleG = new THREE.Group(); // altezza e corporatura
    root.add(scaleG);
    const h = o.height || (elder ? 0.9 + Math.random() * 0.08 : 0.92 + Math.random() * 0.16);
    const wide = o.wide || 0.9 + Math.random() * 0.25;
    scaleG.scale.set(wide, h, Math.min(1.1, wide));
    const hips = new THREE.Group(); // anche: oscillano a ogni passo
    hips.position.y = 0.88;
    scaleG.add(hips);
    // busto: perno sulle anche, così si piega e si torce dal punto giusto
    const bodyG = new THREE.Group();
    hips.add(bodyG);
    const inner = new THREE.Group(); // busto, testa e braccia
    inner.position.y = -0.88;
    bodyG.add(inner);

    const skinC = pick(SKIN);
    const hairC = elder ? pick(GREY_HAIR) : pick(HAIR);
    const r = Math.random();
    const style = o.helmet ? "casco" : elder ? (r < 0.45 ? "calvo" : "corti") : r < 0.36 ? "corti" : r < 0.56 ? "lunghi" : r < 0.7 ? "coda" : r < 0.8 ? "calvo" : "berretto";
    const longish = style === "lunghi" || style === "coda";
    const skirt = !rider && !o.pants && longish && Math.random() < 0.4;
    const jacket = !o.shirt && Math.random() < 0.28;
    const sleeves = jacket || o.gloves || Math.random() < 0.3;

    const shirt = mat(o.shirt || pick(SHIRTS));
    const jacketM = jacket ? mat(pick(JACKETS)) : shirt;
    const pants = mat(o.pants || pick(PANTS));
    const skin = mat(skinC);
    const shoes = mat(pick(SHOES));
    const hairM = mat(hairC);
    const torso = box(0.42, 0.62, 0.24, jacketM);
    torso.position.y = 1.18;
    inner.add(torso);
    if (jacket) {
      // giacca aperta: si vede la maglia davanti
      const front = box(0.13, 0.6, 0.012, shirt);
      front.position.set(0, 1.18, 0.124);
      inner.add(front);
    }
    const neck = new THREE.Group();
    neck.position.y = 1.5;
    const head = new THREE.Mesh(sphereGeo(0.13, 12, 10), skin);
    head.position.y = 0.12;
    neck.add(head);
    if (style === "corti" || style === "lunghi" || style === "coda") {
      // frangia mai sotto gli occhi
      const hair = new THREE.Mesh(sphereGeo(0.135, 12, 10, Math.PI * (0.45 + Math.random() * 0.1)), hairM);
      hair.position.y = 0.13;
      hair.rotation.x = -0.25;
      neck.add(hair);
      if (style === "lunghi") {
        const back = box(0.25, 0.3, 0.09, hairM);
        back.position.set(0, 0.0, -0.08);
        neck.add(back);
      } else if (style === "coda") {
        const tail = box(0.07, 0.22, 0.07, hairM);
        tail.position.set(0, 0.06, -0.15);
        tail.rotation.x = 0.45;
        neck.add(tail);
      }
    } else if (style === "calvo") {
      // corona di capelli dietro e ai lati
      const crown = box(0.25, 0.07, 0.12, hairM);
      crown.position.set(0, 0.1, -0.07);
      neck.add(crown);
    } else if (style === "berretto") {
      const capM = mat(pick(CAPS));
      const cap = new THREE.Mesh(sphereGeo(0.138, 12, 8, Math.PI * 0.5), capM);
      cap.position.y = 0.13;
      const visor = box(0.18, 0.02, 0.12, capM);
      visor.position.set(0, 0.15, 0.15);
      neck.add(cap, visor);
    }
    if (!longish && Math.random() < 0.18) {
      const beard = box(0.2, 0.09, 0.08, hairM);
      beard.position.set(0, 0.04, 0.075);
      neck.add(beard);
    }
    // occhi e naso: la faccia non è più una palla liscia e si capisce dove
    // guarda (a metà testa, sotto la frangia e la visiera del berretto)
    const eyeM = mat(0x161616, { shininess: 90 });
    for (const sx of [-1, 1]) {
      const eye = box(0.026, 0.028, 0.014, eyeM);
      eye.position.set(sx * 0.045, 0.115, 0.119);
      neck.add(eye);
    }
    const nose = box(0.028, 0.04, 0.03, skin);
    nose.position.set(0, 0.095, 0.128);
    neck.add(nose);
    inner.add(neck);
    // borsa o zaino
    const extra = rider ? 1 : Math.random();
    if (extra < 0.2 && !elder) {
      const pack = box(0.32, 0.38, 0.14, mat(pick([0x2b2f3a, 0x9f2f3a, 0x2f5d9f, 0x3a3a3a])));
      pack.position.set(0, 1.2, -0.19);
      inner.add(pack);
    }
    // gonna: sulle anche, ondeggia con loro; gambe con le calze o nude
    const legM = skirt ? (Math.random() < 0.5 ? mat(0x26262a) : skin) : pants;
    if (skirt) {
      const sk = new THREE.Mesh(
        cachedGeo("gonna", () => new THREE.CylinderGeometry(0.2, 0.27, 0.36, 10, 1, true)),
        mat(pick(SKIRTS), { side: THREE.DoubleSide })
      );
      sk.position.y = -0.13;
      hips.add(sk);
    }
    const legs = [];
    for (const x of [-0.11, 0.11]) {
      const hip = new THREE.Group();
      hip.position.set(x, 0, 0);
      const thigh = box(0.15, 0.44, 0.17, legM);
      thigh.position.y = -0.22;
      const knee = new THREE.Group();
      knee.position.y = -0.44;
      const shin = box(0.13, 0.42, 0.15, legM);
      shin.position.y = -0.21;
      const foot = box(0.12, 0.07, 0.25, shoes);
      foot.position.set(0, -0.41, 0.05);
      knee.add(shin, foot);
      hip.add(thigh, knee);
      hips.add(hip);
      legs.push({ hip, knee });
    }
    const arms = [];
    const elbows = [];
    const handM = o.gloves ? mat(0xffffff) : skin;
    for (const x of [-0.28, 0.28]) {
      const g = new THREE.Group();
      g.position.set(x, 1.46, 0);
      const upper = box(0.11, 0.3, 0.12, jacketM);
      upper.position.y = -0.15;
      const elbow = new THREE.Group();
      elbow.position.y = -0.3;
      const fore = box(0.1, 0.27, 0.11, sleeves ? jacketM : skin);
      fore.position.y = -0.135;
      const hand = box(0.08, 0.09, 0.075, handM);
      hand.position.y = -0.31;
      elbow.add(fore, hand);
      g.add(upper, elbow);
      inner.add(g);
      arms.push(g);
      elbows.push(elbow);
    }
    // borsa a mano (braccio sinistro)
    if (extra >= 0.2 && extra < 0.35 && !elder) {
      const bag = box(0.08, 0.26, 0.3, mat(pick([0x5a3b22, 0x111111, 0x8a2a3a])));
      bag.position.set(0, -0.42, 0);
      elbows[0].add(bag);
    }
    // anziano: bastone nella mano sinistra
    if (elder) {
      const stick = box(0.025, 0.86, 0.025, mat(0x5a3b22));
      stick.position.set(0, -0.74, 0.02);
      elbows[0].add(stick);
    }
    root.add(shadow(0.6, 0.5));
    if (o.helmet) {
      const hm = new THREE.Mesh(sphereGeo(0.16, 14, 10, Math.PI * 0.6), mat(o.helmetColor || 0xffffff, { shininess: 80 }));
      hm.position.y = 0.14;
      neck.add(hm);
    }
    // testa, naso, occhi e capelli: una mesh per materiale
    fuse(neck);
    // telefono nella mano destra: si vede solo durante una chiamata
    const phoneMesh = box(0.05, 0.1, 0.014, mat(0x101114, { shininess: 90 }));
    phoneMesh.position.set(0, -0.34, 0.05);
    phoneMesh.visible = false;
    elbows[1].add(phoneMesh);
    // ombrello (si apre con la pioggia)
    const umbrella = new THREE.Group();
    const canopy = new THREE.Mesh(
      cachedGeo("ombrello", () => new THREE.ConeGeometry(0.55, 0.25, 10, 1, true)),
      mat(pick([0x1d1d1d, 0x9f2f3a, 0x2f5d9f, 0x2f8f5a]), { side: THREE.DoubleSide })
    );
    canopy.position.y = 0.62;
    const stickU = box(0.02, 0.62, 0.02, mat(0x222222));
    stickU.position.y = 0.31;
    umbrella.add(canopy, stickU);
    umbrella.position.set(0, -0.3, 0.05);
    umbrella.visible = false;
    elbows[1].add(umbrella);

    // modo di camminare personale
    const gait = elder ? 0.74 : 0.9 + Math.random() * 0.22; // lunghezza del passo
    const armSwing = elder ? 0.45 : 0.7 + Math.random() * 0.5;
    const bounce = elder ? 0.4 : 0.6 + Math.random() * 0.8;
    const slouch = elder ? 0.24 : (Math.random() - 0.3) * 0.06; // busto in avanti
    let phase = Math.random() * 6;
    let speedS = 0; // velocità smorzata: passaggi dolci tra fermo e cammino
    let idleT = Math.random() * 10;
    let look = 0;
    let idleLook = 0; // dove guarda da fermo, senza niente di speciale
    let idleLookT = 1 + Math.random() * 3;
    let fallT = -1;
    let state = {};
    return {
      root,
      arms,
      elbows,
      legs,
      neck,
      hips,
      upper: bodyG,
      height: h,
      // st: { look: angolo testa (rad), run, sit, cheer, rain, wait, fall }
      anim(dt, speed, st) {
        state = st || {};
        speedS += (speed - speedS) * Math.min(1, dt * 5);
        const sp = speedS;
        umbrella.visible = !!state.rain && !state.sit && !state.cheer;
        phoneMesh.visible = !!state.phone && !state.fall;
        // caduta: a terra, poi seduto, poi in piedi
        if (state.fall) {
          if (fallT < 0) fallT = 0;
          fallT += dt;
        } else {
          fallT = -1;
        }
        if (fallT >= 0) {
          const k = fallT < 1.2 ? 1 : Math.max(0, 1 - (fallT - 1.2) / 1.5);
          hips.rotation.x = -k * 1.4;
          hips.position.y = 0.88 - k * 0.62;
          bodyG.rotation.set(0, 0, 0);
          for (const l of legs) {
            l.hip.rotation.x = k * 1.2;
            l.knee.rotation.x = k * 0.3;
          }
          arms[0].rotation.x = -k * 1.2;
          arms[1].rotation.x = -k * 1.2;
          return;
        }
        hips.rotation.x = 0;
        hips.position.y = 0.88;
        hips.position.x = 0;
        if (state.sit) {
          for (const l of legs) {
            l.hip.rotation.x = -1.5;
            l.knee.rotation.x = 1.5;
          }
          hips.position.y = 0.48;
          arms[0].rotation.set(-0.4, 0, 0);
          arms[1].rotation.set(-0.4, 0, 0);
          elbows[0].rotation.x = -0.6;
          elbows[1].rotation.x = -0.6;
          bodyG.rotation.set(-0.06 + slouch * 0.5, 0, 0);
          neck.rotation.x = 0;
          neck.rotation.y += ((state.look || 0) - neck.rotation.y) * Math.min(1, dt * 3);
          return;
        }
        // passo proporzionale alla velocità (niente piedi che scivolano)
        const stride = (state.run ? 1.6 : 1.05) * gait;
        phase += (dt * sp * Math.PI) / stride;
        const amp = Math.min(state.run ? 0.95 : 0.6, sp * (state.run ? 0.28 : 0.38)) * (elder ? 0.75 : 1);
        const sw = amp * Math.sin(phase);
        legs[0].hip.rotation.x = sw;
        legs[1].hip.rotation.x = -sw;
        legs[0].knee.rotation.x = amp * (state.run ? 1.6 : 1.1) * Math.max(0, Math.sin(phase - 1.2));
        legs[1].knee.rotation.x = amp * (state.run ? 1.6 : 1.1) * Math.max(0, -Math.sin(phase - 1.2));
        // anche che ondeggiano, busto che sale e scende e si torce al
        // contrario delle gambe; in corsa si piega in avanti dalle anche
        hips.rotation.z = Math.sin(phase) * amp * 0.08;
        hips.position.y = 0.88 + amp * 0.05 * bounce * Math.abs(Math.cos(phase));
        bodyG.rotation.y = -sw * 0.14;
        bodyG.rotation.x = slouch + (state.run ? 0.28 : 0.03 * Math.min(2, sp));
        if (state.cheer) {
          // braccia alzate che si agitano
          const w = Math.sin(performance.now() / 120) * 0.3;
          arms[0].rotation.set(0, 0, -2.6 + w);
          arms[1].rotation.set(0, 0, 2.6 - w);
          elbows[0].rotation.x = 0;
          elbows[1].rotation.x = 0;
        } else if (!state.phone) {
          const k = state.run ? 1.2 : 0.8 * armSwing;
          // braccia un filo staccate dal corpo, oscillano al contrario delle gambe
          if (elder) arms[0].rotation.set(-0.18 - sw * 0.25, 0, -0.06); // bastone avanti
          else arms[0].rotation.set(-sw * k, 0, -0.05);
          arms[1].rotation.set(umbrella.visible ? -0.6 : sw * k, 0, 0.05);
          elbows[0].rotation.x = state.run ? -1.6 : elder ? -0.15 : -0.25 - amp * 0.4 * Math.max(0, -Math.sin(phase));
          elbows[1].rotation.x = umbrella.visible ? -1.3 : state.run ? -1.6 : -0.25 - amp * 0.4 * Math.max(0, Math.sin(phase));
        }
        // fermo: respira, sposta il peso da un piede all'altro; ogni tanto
        // guarda l'orologio o si guarda intorno
        let want = state.look || 0;
        if (sp < 0.15) {
          idleT += dt;
          hips.rotation.z = Math.sin(idleT * 0.5) * 0.04;
          hips.position.x = Math.sin(idleT * 0.5) * 0.02;
          torso.scale.y = 1 + Math.sin(idleT * 1.8) * 0.012;
          if (state.wait && !state.phone && !umbrella.visible && !elder && Math.sin(idleT * 0.3) > 0.85) {
            arms[0].rotation.x = -1.2;
            elbows[0].rotation.x = -1.4;
          }
          idleLookT -= dt;
          if (idleLookT <= 0) {
            idleLook = Math.random() < 0.45 ? 0 : (Math.random() - 0.5) * 1.6;
            idleLookT = 1.5 + Math.random() * 3;
          }
          if (!state.look) want = idleLook;
        } else {
          torso.scale.y = 1;
        }
        // la testa si gira verso ciò che guarda (auto vicina, clacson) e
        // compensa la torsione del busto: resta ferma mentre cammina
        want = Math.max(-1.1, Math.min(1.1, want));
        look += (want - look) * Math.min(1, dt * 4);
        neck.rotation.y = look - bodyG.rotation.y * 0.8;
        // piccolo cenno a ogni passo; chi è curvo alza la testa
        neck.rotation.x = -bodyG.rotation.x * 0.7 + Math.sin(phase * 2) * amp * 0.03;
      },
      // al telefono (testimone che chiama)
      phone(on) {
        state.phone = on;
        phoneMesh.visible = !!on;
        arms[1].rotation.x = on ? -0.4 : 0;
        arms[1].rotation.z = on ? -0.25 : 0;
        elbows[1].rotation.x = on ? -2.3 : -0.25;
      },
    };
  }

  // Gamba o braccio a due segmenti (lunghezze a, b) che raggiunge un punto:
  // dy, dz dal giunto, nel suo riferimento (giù = −y, avanti = +z).
  // Restituisce [angolo del giunto alto, piega del giunto basso]; bend = +1
  // per il ginocchio (avanti) e −1 per il gomito (indietro).
  function reach2(dy, dz, a, b, bend) {
    const d = Math.max(Math.abs(a - b) + 0.01, Math.min(a + b - 0.001, Math.hypot(dy, dz)));
    const alpha = Math.atan2(-dz, -dy); // direzione del bersaglio
    const beta = Math.acos(Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d))));
    const k = Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - d * d) / (2 * a * b))));
    return [alpha - bend * beta, bend * (Math.PI - k)];
  }

  // Luci di bici e motorini: materiali condivisi, accesi col buio.
  let bikeLights = null;
  function bikeLightMats() {
    if (!bikeLights) {
      bikeLights = {
        front: new THREE.MeshPhongMaterial({ color: 0xfff6d8, emissive: 0xfff0b0, emissiveIntensity: 0.2 }),
        rear: new THREE.MeshPhongMaterial({ color: 0xb01010, emissive: 0xff1a10, emissiveIntensity: 0.2 }),
      };
    }
    return bikeLights;
  }

  // Bicicletta (telaio a diamante, manubrio, sella, pedali e corona,
  // parafanghi, catena, luci) o motorino del fattorino (parabrezza,
  // specchietti, faro). Chi pedala ha i piedi sui pedali (che restano
  // orizzontali) e le mani sul manubrio, calcolati a ogni passo; si alza in
  // partenza, mette un piede a terra da fermo; la bici si piega in curva e
  // ondeggia piano; il manubrio sterza; se urtata cade.
  function bike(rider, delivery) {
    const root = new THREE.Group();
    const leanG = new THREE.Group();
    root.add(leanG);
    const frameMat = mat(delivery ? 0x222222 : [0x2f6fb0, 0xb03030, 0x2f8f5a, 0x222222, 0xd9a400][Math.floor(Math.random() * 5)], { shininess: 60 });
    const tire = mat(0x111111);
    const R = delivery ? 0.26 : 0.34;
    const wGeo = cachedGeo("ruotaBici" + R, () => new THREE.TorusGeometry(R, delivery ? 0.06 : 0.035, 6, 20));
    const spokeMat = mat(0xb8bcc2);
    const lm = bikeLightMats();
    // In velocità i raggi spariscono e resta un disco velato: niente effetto
    // stroboscopico delle razze che sembrano ferme o girare al contrario.
    const blurM = mat(0x8a8f96, { transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false });
    const blurGeo = cachedGeo("discoBici" + R, () => new THREE.CircleGeometry(R * 0.96, 16));
    const wheelParts = [];
    let lastFast = false;
    function wheel(z) {
      const g = new THREE.Group();
      g.position.set(0, R + 0.02, z);
      const t = new THREE.Mesh(wGeo, tire);
      t.rotation.y = Math.PI / 2;
      g.add(t);
      for (let i = 0; i < (delivery ? 3 : 6); i++) {
        const sp = box(0.01, R * 2, 0.01, spokeMat);
        sp.rotation.x = (i * Math.PI) / (delivery ? 3 : 6);
        g.add(sp);
      }
      const blur = new THREE.Mesh(blurGeo, blurM);
      blur.rotation.y = Math.PI / 2;
      blur.visible = false;
      g.add(blur);
      fuse(g, new Set([t, blur]));
      wheelParts.push({ blur, spokes: g.children.filter((ch) => ch !== t && ch !== blur) });
      return g;
    }
    const wF = wheel(0.55);
    const wR = wheel(-0.55);
    const fork = new THREE.Group(); // sterzo: forcella, ruota davanti, manubrio
    fork.position.set(0, 0, 0.5);
    wF.position.z = 0.05;
    fork.add(wF);
    const barsZ = delivery ? -0.12 : 0; // manubrio del motorino più arretrato
    const bars = box(0.55, 0.03, 0.03, mat(0x222222));
    bars.position.set(0, 1.02, barsZ);
    const stem = box(0.03, 0.62, 0.03, frameMat);
    stem.position.set(0, 0.7, 0.02);
    stem.rotation.x = 0.2;
    // faro sul manubrio
    const lamp = box(0.07, 0.06, 0.05, lm.front);
    lamp.position.set(0, 0.96, barsZ + 0.06);
    fork.add(bars, stem, lamp);
    // parafanghi: mezzo anello sopra le ruote
    const guardGeo = cachedGeo("parafango" + R, () => new THREE.TorusGeometry(R + 0.05, 0.02, 4, 10, Math.PI * 0.7));
    const guardMat = mat(delivery ? 0x2a2a2a : 0x3a3d42, { shininess: 60 });
    const gF = new THREE.Mesh(guardGeo, guardMat);
    gF.rotation.set(0, Math.PI / 2, Math.PI * 0.15);
    gF.position.set(0, R + 0.02, 0.05);
    fork.add(gF);
    const gR = new THREE.Mesh(guardGeo, guardMat);
    gR.rotation.set(0, Math.PI / 2, Math.PI * 0.15);
    gR.position.set(0, R + 0.02, -0.55);
    leanG.add(fork, wR, gR);
    // fanale dietro (catarifrangente rosso, acceso col buio)
    const rear = box(0.08, 0.05, 0.03, lm.rear);
    leanG.add(rear);
    if (delivery) {
      // motorino: scocca, pedana, bauletto, parabrezza e specchietti
      const bodyM = box(0.4, 0.4, 1.0, mat(0x2a2a2a, { shininess: 60 }));
      bodyM.position.set(0, 0.5, -0.05);
      const board = box(0.36, 0.05, 0.5, mat(0x222222));
      board.position.set(0, 0.3, 0.15);
      const crate = box(0.45, 0.45, 0.45, mat(0x19a974));
      crate.position.set(0, 1.25, -0.5);
      const seat = box(0.28, 0.08, 0.55, mat(0x111111));
      seat.position.set(0, 0.78, -0.25);
      const shield = box(0.38, 0.55, 0.05, mat(0x2a2a2a, { shininess: 60 }));
      shield.position.set(0, 0.62, 0.42);
      shield.rotation.x = -0.25;
      leanG.add(bodyM, board, crate, seat, shield);
      const screen = box(0.36, 0.3, 0.015, mat(0xbfd6e6, { transparent: true, opacity: 0.45, shininess: 120 }));
      screen.position.set(0, 1.2, barsZ + 0.08);
      screen.rotation.x = -0.35;
      fork.add(screen);
      for (const sx of [1, -1]) {
        const mir = box(0.08, 0.05, 0.02, mat(0x111111));
        mir.position.set(sx * 0.3, 1.16, barsZ - 0.02);
        const st = box(0.012, 0.13, 0.012, mat(0x111111));
        st.position.set(sx * 0.27, 1.09, barsZ - 0.01);
        fork.add(mir, st);
      }
      rear.position.set(0, 1.02, -0.74);
    } else {
      // telaio a diamante
      const tube = (x1, y1, z1, x2, y2, z2, t) => {
        const l = Math.hypot(x2 - x1, y2 - y1, z2 - z1);
        const m = box(t || 0.035, l, t || 0.035, frameMat);
        m.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
        m.rotation.x = Math.atan2(z2 - z1, y2 - y1);
        leanG.add(m);
        return m;
      };
      tube(0, 0.42, 0, 0, 0.86, -0.12); // tubo sella
      tube(0, 0.86, -0.12, 0, 0.88, 0.45); // tubo orizzontale
      tube(0, 0.42, 0, 0, 0.85, 0.45); // tubo obliquo
      tube(0, 0.42, 0, 0, 0.36, -0.55); // foderi bassi
      tube(0, 0.86, -0.12, 0, 0.36, -0.55); // foderi alti
      // catena sul lato destro, dalla corona al pignone
      const chain = box(0.012, 0.02, 0.56, mat(0x2a2a2a));
      chain.position.set(0.06, 0.39, -0.275);
      chain.rotation.x = Math.atan2(-0.06, 0.55);
      leanG.add(chain);
      const seat = box(0.14, 0.05, 0.26, mat(0x111111));
      seat.position.set(0, 0.95, -0.15);
      leanG.add(seat);
      rear.position.set(0, 0.84, -0.3);
    }
    // pedivelle e corona; i pedali girano al contrario e restano piatti
    const crank = new THREE.Group();
    crank.position.set(0, 0.42, 0);
    if (!delivery) {
      const ring = new THREE.Mesh(cachedGeo("corona", () => new THREE.TorusGeometry(0.1, 0.012, 5, 16)), mat(0x888888));
      ring.rotation.y = Math.PI / 2;
      crank.add(ring);
    }
    const pedals = [];
    for (const s of [1, -1]) {
      const arm = box(0.02, 0.17, 0.02, mat(0x555555));
      arm.position.set(s * 0.09, s * -0.085, 0);
      const holder = new THREE.Group();
      holder.position.set(s * 0.13, s * -0.17, 0);
      const ped = box(0.1, 0.02, 0.08, mat(0x222222));
      holder.add(ped);
      crank.add(arm, holder);
      pedals.push(holder);
    }
    leanG.add(crank);
    fuse(leanG);
    fuse(fork);
    root.add(shadow(0.5, 1.6));

    // chi guida
    const p = person({ shirt: delivery ? 0x19a974 : undefined, helmet: delivery || Math.random() < 0.4, helmetColor: delivery ? 0x19a974 : [0xffffff, 0xd01818, 0x222222][Math.floor(Math.random() * 3)], height: 1, rider: true });
    leanG.add(p.root);
    // busto chino in avanti (perno ai piedi del corpo), anche sulla sella
    const torsoTilt = delivery ? 0.3 : 0.45;
    const sz = p.root.children[0] ? p.root.children[0].scale : { x: 1, y: 1, z: 1 };
    let phase = 0;
    let lean = 0;
    let wob = Math.random() * 6;
    let fallen = 0;
    let steerS = 0;
    // Porta un punto della bici (leanG) nel riferimento di chi guida, a partire
    // da un giunto che nel corpo sta a (jy, jz) sopra i piedi; restituisce
    // lo scarto [dy, dz] del punto dal giunto, già diviso per le proporzioni.
    function toBody(ty, tz, jy, jz, tilt, rootY, rootZ) {
      const c = Math.cos(tilt);
      const s = Math.sin(tilt);
      // giunto nel riferimento della bici
      const wy = rootY + jy * c - jz * s;
      const wz = rootZ + jy * s + jz * c;
      const dy = ty - wy;
      const dz = tz - wz;
      // ruota al contrario dell'inclinazione del corpo
      return [(dy * c + dz * s) / sz.y, (-dy * s + dz * c) / sz.z];
    }
    return {
      root,
      // st: { lean (rad, + destra), steer (rad), fallen, accel, night, look }
      anim(dt, speed, st) {
        const s = st || {};
        const lit = s.night ? 2.2 : 0.2;
        lm.front.emissiveIntensity = lit;
        lm.rear.emissiveIntensity = lit;
        if (s.fallen) {
          fallen = Math.min(1, fallen + dt * 3);
          leanG.rotation.z = fallen * 1.45;
          leanG.position.y = fallen * 0.1;
          return;
        }
        fallen = 0;
        leanG.position.y = 0;
        // piega in curva più un ondeggiamento lento a bassa velocità
        wob += dt * (1.5 + speed * 0.2);
        const wobble = speed > 0.3 && speed < 3.5 ? Math.sin(wob) * 0.05 * (3.5 - speed) / 3.5 : 0;
        lean += ((s.lean || 0) - lean) * Math.min(1, dt * 4);
        const footDown = speed < 0.25;
        leanG.rotation.z = -(lean + wobble) - (footDown ? 0.12 : 0); // da fermo pende sul piede a terra (destro)
        steerS += ((s.steer || 0) + wobble * 0.6 - steerS) * Math.min(1, dt * 8);
        fork.rotation.y = steerS;
        wF.rotation.x += (speed / R) * dt;
        wR.rotation.x += (speed / R) * dt;
        const fast = speed > 4.5;
        if (fast !== lastFast) {
          lastFast = fast;
          for (const wp of wheelParts) {
            wp.blur.visible = fast;
            for (const s2 of wp.spokes) s2.visible = !fast;
          }
        }
        // pedalata (bici) o piedi sulla pedana (motorino)
        if (!delivery) phase += (speed / 2.2) * dt * Math.PI * 2;
        crank.rotation.x = phase;
        for (const h of pedals) h.rotation.x = -phase;
        const standing = !delivery && speed > 0.3 && speed < 2.5 && s.accel; // in piedi sui pedali in partenza
        const tilt = standing ? torsoTilt * 1.15 : torsoTilt; // in piedi si sporge sul manubrio
        // anche appoggiate sulla sella (in piedi: un po' sopra e avanti)
        const hipY = standing ? 1.06 : delivery ? 0.84 : 0.98;
        const hipZ = standing ? -0.02 : delivery ? -0.25 : -0.15;
        const rootY = hipY - 0.88 * Math.cos(tilt);
        const rootZ = hipZ - 0.88 * Math.sin(tilt);
        p.root.position.z = rootZ;
        p.root.position.y = rootY;
        p.root.rotation.x = tilt;
        // gambe: il piede segue il pedale (anca 0,88 m sopra i piedi)
        p.legs.forEach((l, i) => {
          let py;
          let pz;
          if (delivery) {
            py = 0.33; // piedi sulla pedana
            pz = 0.12;
          } else if (footDown && i === 1) {
            py = 0.02; // piede destro a terra
            pz = -0.05;
          } else {
            const a = phase + (i ? Math.PI : 0);
            py = 0.42 + 0.17 * Math.cos(a); // pedale: y e z nella bici
            pz = 0.17 * Math.sin(a);
          }
          const [dy, dz] = toBody(py + 0.04, pz - 0.05, 0.88, 0, tilt, rootY, rootZ);
          const [hip, knee] = reach2(dy, dz, 0.44, 0.42, 1);
          l.hip.rotation.x = hip;
          l.knee.rotation.x = knee;
        });
        // braccia: le mani sul manubrio, che sterza (spalle 1,46 m sopra i piedi)
        p.arms.forEach((arm, i) => {
          const side = i ? 1 : -1;
          const hz = 0.5 + barsZ * Math.cos(steerS) + Math.sin(steerS) * side * -0.26;
          const [dy, dz] = toBody(1.02, hz, 1.46, 0, tilt, rootY, rootZ);
          const [up, el] = reach2(dy, dz, 0.3, 0.33, -1);
          arm.rotation.set(up, 0, 0);
          p.elbows[i].rotation.x = el;
        });
        p.neck.rotation.y = (s.look || 0) * 0.5 + steerS * 0.6;
        p.neck.rotation.x = -tilt * 0.8; // guarda avanti, non per terra
      },
    };
  }

  // Scooter con chi guida (traffico normale).
  function scooter() {
    const b = bike(true, true);
    return b;
  }

  function pigeon() {
    const root = new THREE.Group();
    const b = new THREE.Mesh(sphereGeo(0.12, 8, 6), mat(0x8a8f99));
    b.scale.set(1, 0.8, 1.5);
    b.position.y = 0.14;
    const headM = mat(0x5f6670);
    const h = new THREE.Mesh(sphereGeo(0.06, 8, 6), headM);
    h.position.set(0, 0.25, 0.13);
    // becco scuro (segue la testa quando becca)
    const beak = box(0.022, 0.018, 0.05, mat(0x3a3434));
    beak.position.set(0, -0.008, 0.07);
    h.add(beak);
    // collo cangiante verde e viola, coda a ventaglio, zampe rosa
    const collar = new THREE.Mesh(sphereGeo(0.068, 8, 6), mat(0x4f7a64, { shininess: 90, specular: 0x9a6ab0 }));
    collar.scale.set(1, 0.85, 1);
    collar.position.set(0, 0.2, 0.1);
    const tail = box(0.1, 0.02, 0.16, headM);
    tail.position.set(0, 0.15, -0.22);
    tail.rotation.x = -0.2;
    root.add(collar, tail);
    const legM = mat(0xc4645a);
    for (const sx of [-1, 1]) {
      const leg = box(0.015, 0.06, 0.015, legM);
      leg.position.set(sx * 0.04, 0.03, 0.02);
      root.add(leg);
    }
    const wingL = box(0.25, 0.02, 0.14, mat(0x7a808a));
    wingL.position.set(-0.15, 0.18, 0);
    const wingR = wingL.clone();
    wingR.position.x = 0.15;
    root.add(b, h, wingL, wingR);
    fuse(root, new Set([wingL, wingR, h]));
    let t = Math.random() * 6;
    return {
      root,
      anim(dt, flying) {
        t += dt;
        const f = flying ? Math.sin(t * 30) * 0.8 : 0;
        wingL.rotation.z = f;
        wingR.rotation.z = -f;
        // a terra becca: la testa scende avanti e il becco punta in basso
        const pk = flying ? 0 : Math.max(0, Math.sin(t * 4));
        h.position.y = 0.25 - pk * 0.06;
        h.position.z = 0.13 + pk * 0.04;
        h.rotation.x = pk * 0.6;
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

  // opts.single: lampade solo davanti (semaforo all'angolo, per un braccio)
  function trafficLight(opts) {
    const single = !!(opts && opts.single);
    const root = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.2, 8), mat(0x3a3d42));
    pole.position.y = 1.6;
    const head = box(0.32, 0.95, 0.28, mat(0x202225));
    head.position.y = 3.25;
    root.add(pole, head);
    const colors = [0xff2a1a, 0xffb000, 0x22dd55];
    // alone attorno alla lampada accesa (molto più visibile col buio)
    const halos = [];
    const lamps = colors.map((c, i) => {
      const m = new THREE.MeshPhongMaterial({ color: 0x222222, emissive: c, emissiveIntensity: 0 });
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), m);
      lamp.position.set(0, 3.55 - i * 0.3, 0.15);
      root.add(lamp);
      const hm = new THREE.MeshBasicMaterial({ color: c, map: glowTexRound(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const list = [];
      for (const sz of single ? [1] : [1, -1]) {
        const halo = new THREE.Mesh(cachedGeo("plane1", () => new THREE.PlaneGeometry(1, 1)), hm);
        halo.scale.setScalar(0.62);
        halo.position.set(0, 3.55 - i * 0.3, sz * 0.21);
        if (sz < 0) halo.rotation.y = Math.PI;
        halo.visible = false;
        root.add(halo);
        list.push(halo);
      }
      halos.push({ mat: hm, list });
      // lato opposto: si vede da entrambe le direzioni dello stesso asse
      if (!single) {
        const back = lamp.clone();
        back.position.z = -0.15;
        root.add(back);
      } else {
        // visiera sopra ogni lampada
        const visor = box(0.24, 0.03, 0.12, mat(0x202225));
        visor.position.set(0, 3.55 - i * 0.3 + 0.1, 0.2);
        root.add(visor);
      }
      return m;
    });
    return {
      root,
      set(state, night) {
        const on = night ? 6 : 3; // di notte più luminosi
        lamps[0].emissiveIntensity = state === "rosso" ? on : 0;
        lamps[1].emissiveIntensity = state === "giallo" ? on : 0;
        lamps[2].emissiveIntensity = state === "verde" ? on : 0;
        ["rosso", "giallo", "verde"].forEach((name, i) => {
          const lit = state === name;
          halos[i].mat.opacity = night ? 0.85 : 0.3;
          for (const hl of halos[i].list) hl.visible = lit;
        });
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
    if (kind === "lampione doppio") {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 8, 8), grey);
      p.position.y = 4;
      tiltG.add(p);
      const lampMat = new THREE.MeshPhongMaterial({ color: 0xfff1c2, emissive: 0xffd27a, emissiveIntensity: 0.2 });
      for (const s2 of [1, -1]) {
        const arm = box(0.06, 0.06, 1.6, grey);
        arm.position.set(0, 7.9, s2 * 0.75);
        const lamp = box(0.3, 0.1, 0.45, lampMat);
        lamp.position.set(0, 7.83, s2 * 1.45);
        tiltG.add(arm, lamp);
      }
      return { root, tilt: tiltG, lamp: lampMat, radius: 0.12 };
    }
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
      { color: 0xd01818, shape: "stop" },
      { color: 0xd01818, shape: "triangolo" },
    ];
    const sg = signs[Math.floor(Math.random() * signs.length)];
    if (sg.shape === "stop" || sg.shape === "triangolo") {
      const n = sg.shape === "stop" ? 8 : 3;
      const geo = new THREE.CylinderGeometry(0.34, 0.34, 0.03, n);
      const pl = new THREE.Mesh(geo, mat(sg.color));
      pl.rotation.x = Math.PI / 2;
      pl.rotation.y = sg.shape === "stop" ? Math.PI / 8 : Math.PI;
      pl.position.y = 2.2;
      const inGeo = new THREE.CylinderGeometry(sg.shape === "stop" ? 0.27 : 0.2, sg.shape === "stop" ? 0.27 : 0.2, 0.035, n);
      const inner = new THREE.Mesh(inGeo, mat(sg.shape === "stop" ? 0xd01818 : 0xffffff));
      inner.rotation.copy(pl.rotation);
      inner.position.y = 2.2 + (sg.shape === "stop" ? 0 : -0.03);
      tiltG.add(pl, inner);
      if (sg.shape === "stop") {
        const word = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.14), new THREE.MeshBasicMaterial({ map: textTex("STOP", "#d01818", "#ffffff", 256, 96) }));
        word.position.set(0, 2.2, 0.02);
        tiltG.add(word);
      }
      return { root, tilt: tiltG, radius: 0.1 };
    }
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
      // mezzo cilindro schiacciato: alto 7 cm e profondo 90 cm, come un dosso
      // vero (prima era alto 35 cm e stretto: sembrava una barriera)
      const s = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, width / n - 0.01, 16, 1, false, 0, Math.PI), mat(i % 2 ? 0xe8b800 : 0x2a2a2a, { shininess: 10 }));
      s.rotation.z = Math.PI / 2;
      s.rotation.y = 0;
      s.position.set(-width / 2 + (i + 0.5) * (width / n), 0, 0);
      s.scale.set(0.07, 1, 0.45); // x locale = altezza, z = metà profondità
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


  // --- Arredo urbano ---
  const IRON = 0x2f3236;
  function bench() {
    const root = new THREE.Group();
    const wood = mat(0x8a5a32, { shininess: 20 });
    const iron = mat(IRON, { shininess: 50 });
    for (let i = 0; i < 3; i++) {
      const slat = box(1.8, 0.04, 0.12, wood);
      slat.position.set(0, 0.45, -0.14 + i * 0.14);
      root.add(slat);
    }
    for (let i = 0; i < 2; i++) {
      const back = box(1.8, 0.1, 0.03, wood);
      back.position.set(0, 0.62 + i * 0.16, -0.24);
      back.rotation.x = -0.15;
      root.add(back);
    }
    for (const x of [-0.8, 0.8]) {
      const leg = box(0.06, 0.45, 0.45, iron);
      leg.position.set(x, 0.22, -0.02);
      // braccioli in ghisa
      const arm = box(0.06, 0.04, 0.42, iron);
      arm.position.set(x, 0.66, -0.02);
      const post = box(0.04, 0.2, 0.04, iron);
      post.position.set(x, 0.56, 0.16);
      root.add(leg, arm, post);
    }
    root.add(shadow(1.9, 0.6));
    fuse(root);
    return { root, radius: 0.5, seat: [0, 0.05] };
  }

  function busShelter() {
    const root = new THREE.Group();
    const frame = mat(0x7a7f86, { shininess: 60 });
    const glassM = mat(0xbfd6e6, { transparent: true, opacity: 0.35, shininess: 120 });
    const roof = box(3.2, 0.08, 1.5, frame);
    roof.position.y = 2.5;
    const back = box(3.0, 2.0, 0.03, glassM);
    back.position.set(0, 1.25, -0.65);
    root.add(roof, back);
    for (const x of [-1.5, 1.5]) {
      const post = box(0.07, 2.5, 0.07, frame);
      post.position.set(x, 1.25, -0.65);
      const side = box(0.03, 2.0, 1.1, glassM);
      side.position.set(x, 1.25, -0.1);
      root.add(post, side);
    }
    const seat = box(1.6, 0.05, 0.35, frame);
    seat.position.set(0, 0.5, -0.45);
    const sign = box(0.5, 0.5, 0.04, mat(0xf2c200));
    sign.position.set(1.85, 2.3, 0.4);
    const signPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.6, 8), frame);
    signPole.position.set(1.85, 1.3, 0.4);
    root.add(seat, sign, signPole, shadow(3.4, 1.7));
    // pannello pubblicitario illuminato sul lato e tabella degli orari
    const ad = new THREE.Mesh(cachedGeo("pubbl", () => new THREE.PlaneGeometry(1.0, 1.7)), adMaterial());
    ad.position.set(1.47, 1.2, -0.1);
    ad.rotation.y = Math.PI / 2;
    const adBack = ad.clone();
    adBack.position.x = 1.53;
    adBack.rotation.y = -Math.PI / 2;
    const table = box(0.4, 0.55, 0.02, mat(0xf4f4f0));
    table.position.set(-0.9, 1.4, -0.62);
    root.add(ad, adBack, table);
    fuse(root);
    return { root, radius: 0.0 };
  }

  function litterBin() {
    const root = new THREE.Group();
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.7, 12, 1, true), mat(0x2f6b34, { side: THREE.DoubleSide }));
    b.position.y = 0.55;
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 8), mat(IRON));
    p.position.y = 0.45;
    p.position.z = -0.22;
    // bordo e sacco scuro dentro
    const rim = new THREE.Mesh(cachedGeo("bordoCestino", () => new THREE.TorusGeometry(0.2, 0.018, 5, 14)), mat(IRON));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.9;
    const liner = new THREE.Mesh(cachedGeo("saccoCestino", () => new THREE.CircleGeometry(0.19, 12)), mat(0x111111));
    liner.rotation.x = -Math.PI / 2;
    liner.position.y = 0.8;
    root.add(b, p, rim, liner);
    fuse(root);
    return { root, radius: 0.22 };
  }

  function planter() {
    const root = new THREE.Group();
    const pot = box(1.0, 0.55, 1.0, mat(0x9a948a, { shininess: 10 }));
    pot.position.y = 0.28;
    const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), mat(0x3f7a35, { shininess: 5 }));
    bush.position.y = 0.85;
    bush.scale.set(1, 0.75, 1);
    root.add(pot, bush, shadow(1.2, 1.2));
    return { root, radius: 0.6 };
  }

  function bollard() {
    const root = new THREE.Group();
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.9, 10), mat(IRON, { shininess: 60 }));
    b.position.y = 0.45;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 10), mat(0xf2f2f2));
    band.position.y = 0.78;
    root.add(b, band);
    return { root, radius: 0.1 };
  }

  function bikeRack() {
    const root = new THREE.Group();
    const iron = mat(0x9aa0a6, { shininess: 70 });
    for (let i = 0; i < 4; i++) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.025, 6, 16, Math.PI), iron);
      hoop.position.set(-0.9 + i * 0.6, 0, 0);
      hoop.rotation.y = Math.PI / 2;
      root.add(hoop);
    }
    // due bici parcheggiate
    for (let i = 0; i < 2; i++) {
      const b = bikeParked();
      b.position.set(-0.6 + i * 1.2, 0, 0);
      root.add(b);
    }
    return { root, radius: 0.0 };
  }
  function bikeParked() {
    const g = new THREE.Group();
    const fr = mat([0x2f6fb0, 0xb03030, 0x222222][Math.floor(Math.random() * 3)]);
    for (const z of [0.5, -0.5]) {
      const w = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.03, 6, 16), mat(0x111111));
      w.rotation.y = Math.PI / 2;
      w.position.set(0, 0.35, z);
      g.add(w);
    }
    const bar = box(0.04, 0.04, 1.0, fr);
    bar.position.y = 0.75;
    const seat = box(0.12, 0.05, 0.24, mat(0x111111));
    seat.position.set(0, 0.92, -0.2);
    g.add(bar, seat);
    g.rotation.y = Math.PI / 2;
    return g;
  }

  function hydrant() {
    const root = new THREE.Group();
    const red = mat(0xc0201a, { shininess: 60 });
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.7, 12), red);
    b.position.y = 0.35;
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), red);
    top.position.y = 0.7;
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.36, 8), red);
    nozzle.rotation.z = Math.PI / 2;
    nozzle.position.y = 0.5;
    // tappi delle bocchette, dado in cima, collare alla base
    for (const sx of [1, -1]) {
      const capH = box(0.04, 0.11, 0.11, mat(0x8a8f96, { shininess: 60 }));
      capH.position.set(sx * 0.19, 0.5, 0);
      root.add(capH);
    }
    const nut = box(0.06, 0.06, 0.06, mat(0x8a8f96, { shininess: 60 }));
    nut.position.y = 0.84;
    nut.rotation.y = Math.PI / 4;
    const collar = new THREE.Mesh(cachedGeo("collareIdr", () => new THREE.CylinderGeometry(0.18, 0.18, 0.06, 12)), red);
    collar.position.y = 0.03;
    root.add(b, top, nozzle, nut, collar);
    fuse(root);
    return { root, radius: 0.15 };
  }

  function parkingMeter() {
    const root = new THREE.Group();
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.1, 8), mat(IRON));
    p.position.y = 0.55;
    const head = box(0.32, 0.45, 0.22, mat(0x3a5a8a, { shininess: 50 }));
    head.position.y = 1.3;
    const screen = box(0.2, 0.1, 0.01, mat(0x9fd6a0, { emissive: 0x2a5a2a, emissiveIntensity: 0.6 }));
    screen.position.set(0, 1.4, 0.115);
    root.add(p, head, screen);
    return { root, radius: 0.12 };
  }

  // Tavolino del bar con due sedie e l'ombrellone.
  function cafeTable() {
    const root = new THREE.Group();
    const iron = mat(IRON, { shininess: 40 });
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.03, 16), mat(0xe8e4d8));
    top.position.y = 0.74;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.74, 8), iron);
    leg.position.y = 0.37;
    root.add(top, leg);
    for (const s of [1, -1]) {
      const chair = new THREE.Group();
      const seat = box(0.4, 0.04, 0.4, iron);
      seat.position.y = 0.45;
      const back = box(0.4, 0.4, 0.03, iron);
      back.position.set(0, 0.67, -0.19);
      chair.add(seat, back);
      for (const [x, z] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) {
        const l = box(0.025, 0.45, 0.025, iron);
        l.position.set(x, 0.22, z);
        chair.add(l);
      }
      chair.position.z = s * 0.6;
      chair.rotation.y = s > 0 ? Math.PI : 0;
      root.add(chair);
    }
    const umb = new THREE.Mesh(new THREE.ConeGeometry(1.2, 0.4, 12, 1, true), mat([0xb03030, 0xf2f2ee, 0x2f5d9f, 0x2f8f5a][Math.floor(Math.random() * 4)], { side: THREE.DoubleSide }));
    umb.position.y = 2.3;
    const pole2 = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.2, 8), mat(0xdddddd));
    pole2.position.y = 1.15;
    root.add(umb, pole2, shadow(1.6, 1.6));
    return { root, radius: 0.0 };
  }

  // Campane della raccolta differenziata (vetro, carta, plastica).
  function recycling() {
    const root = new THREE.Group();
    [[0x2f8f5a, -1], [0x2f5d9f, 0], [0xd9a400, 1]].forEach(([c, i]) => {
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 1.5, 14), mat(c, { shininess: 30 }));
      bell.position.set(i * 1.4, 0.75, 0);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(c, { shininess: 30 }));
      cap.position.set(i * 1.4, 1.5, 0);
      root.add(bell, cap);
    });
    root.add(shadow(4.2, 1.5));
    fuse(root);
    return { root, radius: 0.0 };
  }

  // Ringhiera pedonale agli incroci.
  function railing(len) {
    const root = new THREE.Group();
    const iron = mat(0x9aa0a6, { shininess: 70 });
    const top = box(len, 0.05, 0.05, iron);
    top.position.y = 1.0;
    const mid = box(len, 0.04, 0.04, iron);
    mid.position.y = 0.55;
    root.add(top, mid);
    const n = Math.max(2, Math.round(len / 1.2));
    for (let i = 0; i <= n; i++) {
      const p = box(0.05, 1.0, 0.05, iron);
      p.position.set(-len / 2 + (i * len) / n, 0.5, 0);
      root.add(p);
    }
    return { root };
  }

  // Edicola: chiosco verde con le riviste.
  function kiosk() {
    const root = new THREE.Group();
    const green = mat(0x2f5a3a, { shininess: 40 });
    const body = box(2.6, 2.4, 1.8, green);
    body.position.y = 1.2;
    const roof = box(3.0, 0.15, 2.2, green);
    roof.position.y = 2.5;
    const front = box(2.2, 1.0, 0.05, mat(0xf2e6c8));
    front.position.set(0, 1.3, 0.93);
    root.add(body, roof, front, shadow(3.2, 2.4));
    for (let i = 0; i < 6; i++) {
      const mag = box(0.3, 0.4, 0.02, mat([0xd01818, 0x1f4fbf, 0xf2c200, 0x2f8f5a, 0xe8e8e8, 0x7a4fa0][i]));
      mag.position.set(-0.9 + i * 0.36, 1.3, 0.96);
      root.add(mag);
    }
    fuse(root);
    return { root, radius: 0.0 };
  }

  window.Meshes = {
    car, police, ambulance, bus, tram, person, bike, pigeon, barrier, trafficLight, beacon,
    cone, bin, dumpster, pole, speedCamera, taxi, deliveryVan, scooter, bench, busShelter, litterBin, planter, bollard, bikeRack, hydrant, parkingMeter, cafeTable, recycling, railing, kiosk, helicopter, placeMarker, zoneLine, manhole, speedBump, puddle, wallGlow, groundGlow,
  };
})();
