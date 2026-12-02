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
  function vehicleLights(root, W, L, y, glowParent) {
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
    (glowParent || root).add(glow);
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
    // piano condiviso per misura; il materiale resta di ognuno
    const m = new THREE.Mesh(
      cachedGeo("gg" + r3(w) + "|" + r3(l), () => new THREE.PlaneGeometry(w, l)),
      new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = Math.PI;
    m.visible = false;
    return m;
  }

  function police() {
    const c = car("utilitaria", "#1b2a5e", "POLIZIA", { plain: true });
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
    const c = car("furgone", "#f7f7f5", "AMBUL", { plain: true });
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
    // 1.0: sospensioni come molle smorzate: dopo una frenata la cassa
    // affonda, poi torna su con un piccolo rimbalzo; in curva si inclina e si
    // riassesta.
    let pitchV = 0;
    let rollV = 0;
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
        let rest = Math.min(dt, 0.25);
        while (rest > 1e-4) {
          const h = Math.min(0.03, rest);
          rest -= h;
          pitchV += (((o.pitch || 0) - pitch) * 70 - pitchV * 9) * h;
          pitch += pitchV * h;
          rollV += (((o.roll || 0) - roll) * 60 - rollV * 8.5) * h;
          roll += rollV * h;
        }
        for (const w of c.wheels) {
          w.spin.rotation.x += (speed / wheelR) * dt;
          if (window.Car3D.setWheelBlur) window.Car3D.setWheelBlur(w, speed / wheelR);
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
    const c = car("utilitaria", Math.random() < 0.5 ? "#f2f2ee" : "#f2c200", `TX ${100 + Math.floor(Math.random() * 900)}`, { plain: true });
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
    const c = car("furgone", "#f4f4f2", `CN ${100 + Math.floor(Math.random() * 900)}`, { plain: true });
    sidePanels(c.parts.body, "CONSEGNE", "#19a974", "#ffffff", 1.95, 1.55, -0.6, 2.4, 0.42);
    return c;
  }

  // Autobus: porte, ruote che girano, numero di linea luminoso, fari.
  function bus() {
    // 1.0: la cassa sta in un gruppo suo che rolla in curva e beccheggia in
    // frenata; ruote e ombra restano a terra (outer)
    const outer = new THREE.Group();
    const root = new THREE.Group();
    outer.add(root);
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
    root.add(body, glass, front, roof);
    outer.add(shadow(W + 0.3, L + 0.4));
    // porte sul lato destro: alla fermata escono un poco e scorrono
    // indietro lungo la fiancata (restano fuori dalla fusione, si muovono);
    // dietro, il vano scuro della porta aperta
    const DOORS_Z = [L / 2 - 1.2, 0.2, -L / 2 + 2];
    const doorLeaves = [];
    const doorM = mat(0x2a2f36, { shininess: 90 });
    for (const z of DOORS_Z) {
      const well = box(0.02, 2.0, 1.1, mat(0x111214));
      well.position.set(W / 2 + 0.002, 1.45, z);
      const leaf = box(0.04, 2.0, 1.1, doorM);
      leaf.position.set(W / 2 + 0.01, 1.45, z);
      root.add(well, leaf);
      doorLeaves.push({ mesh: leaf, z, s: -1 });
    }
    // sagome dei passeggeri seduti contro i finestrini: col buio, davanti ai
    // vetri illuminati, si vede che il bus è pieno (una mesh sola)
    const paxM = mat(0x16171b);
    const nPax = 4 + Math.floor(Math.random() * 6);
    for (let i = 0; i < nPax; i++) {
      const sx = Math.random() < 0.5 ? 1 : -1;
      let z = -L / 2 + 1.2 + Math.random() * (L - 2.8);
      if (sx > 0 && DOORS_Z.some((dz) => Math.abs(dz - z) < 0.8)) z = -L / 2 + 3.2 + Math.random() * 1.5;
      const x = sx * (W / 2 + 0.014);
      const sh = box(0.006, 0.18, 0.44, paxM);
      sh.position.set(x, 1.74, z);
      const hd = box(0.006, 0.22, 0.19, paxM);
      hd.position.set(x, 1.96, z + (Math.random() - 0.5) * 0.06);
      root.add(sh, hd);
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
    const wheels = wheelsAt(outer, [[W / 2 - 0.15, 3.8], [-W / 2 + 0.15, 3.8], [W / 2 - 0.15, -3.6], [-W / 2 + 0.15, -3.6]], 0.5, 0.35);
    hubCaps(wheels, 0.5, 0.35);
    const lights = vehicleLights(root, W, L, 0.75, outer);
    fuse(root, new Set(doorLeaves.map((d) => d.mesh)));
    const sway = transitSway(root, 0.9);
    let stopT = 0;
    let pullInT = 99; // secondi dall'ultima freccia a destra (accosta)
    let atStop = false; // fermo dopo aver accostato: è la fermata
    let closed = false; // porte già richiuse per ripartire
    let doorK = 0; // 0 chiuse … 1 aperte
    return {
      root: outer, length: L, width: W,
      anim(dt, speed, opts) {
        const o = opts || {};
        lights(dt, speed, opts);
        for (const w of wheels) w.rotation.x += (speed / 0.5) * dt;
        sway(dt, o);
        // porte: si aprono quando il bus si ferma dopo aver accostato con la
        // freccia a destra (la fermata), si chiudono con la freccia a
        // sinistra per ripartire o appena si muove
        if (speed < 0.3) {
          // appena fermo: è una fermata solo se ha appena accostato
          if (stopT === 0) {
            atStop = pullInT < 4;
            closed = false;
          }
          stopT += dt;
        } else {
          stopT = 0;
          atStop = false;
        }
        pullInT = o.indicator === 1 ? 0 : pullInT + dt;
        if (o.indicator === -1) closed = true;
        const open = o.atStop === undefined ? atStop && !closed && stopT > 1 && !o.crashed : !!o.atStop && speed < 0.3;
        doorK += ((open ? 1 : 0) - doorK) * Math.min(1, dt * 3);
        for (const d of doorLeaves) {
          d.mesh.position.x = W / 2 + 0.01 + Math.min(1, doorK * 3) * 0.09;
          d.mesh.position.z = d.z + d.s * doorK * 1.0;
        }
      },
    };
  }

  // Cassa di bus e tram che rolla in curva e beccheggia in frenata, con una
  // molla smorzata (si assesta con un piccolo rimbalzo, come i mezzi veri).
  // k: quanto è morbida rispetto a un'auto.
  function transitSway(group, k) {
    let roll = 0;
    let rollV = 0;
    let pitch = 0;
    let pitchV = 0;
    return (dt, o) => {
      const tR = Math.max(-0.035, Math.min(0.035, (o.roll || 0) * k * 0.7));
      const tP = Math.max(-0.012, Math.min(0.012, (o.pitch || 0) * k * 0.3));
      let left = Math.min(dt, 0.25);
      while (left > 1e-4) {
        const h = Math.min(0.03, left);
        left -= h;
        rollV += ((tR - roll) * 22 - rollV * 5.5) * h;
        roll += rollV * h;
        pitchV += ((tP - pitch) * 30 - pitchV * 6.5) * h;
        pitch += pitchV * h;
      }
      group.rotation.z = roll;
      group.rotation.x = pitch;
    };
  }

  // Tram: due casse snodate, pantografo, ruote, numero di linea.
  function tram() {
    // la cassa rolla e beccheggia piano (transitSway); ruote e ombra a terra
    const outer = new THREE.Group();
    const root = new THREE.Group();
    outer.add(root);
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
    root.add(joint, pBase, shoe, horns);
    outer.add(shadow(W + 0.3, L + 0.4));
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
    const wheels = wheelsAt(outer, [[W / 2 - 0.2, 9], [-W / 2 + 0.2, 9], [W / 2 - 0.2, -9], [-W / 2 + 0.2, -9], [W / 2 - 0.2, 0.9], [-W / 2 + 0.2, 0.9]], 0.35, 0.2);
    hubCaps(wheels, 0.35, 0.2);
    const lights = vehicleLights(root, W, L, 0.9, outer);
    fuse(root);
    const sway = transitSway(root, 0.6);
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
      root: outer, length: L, width: W,
      anim(dt, speed, opts) {
        lights(dt, speed, opts);
        for (const w of wheels) w.rotation.x += (speed / 0.35) * dt;
        sway(dt, opts || {});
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
  // Stagione e tempo di adesso, per vestire chi esce: mese del computer
  // (girato di sei mesi a sud dell'equatore, dalla latitudine della
  // partenza) e meteo del mondo, se c'è. Si ricalcola ogni 10 s al più.
  let outfitCache = null;
  let outfitAt = -1e9;
  function outfitNow() {
    const now = performance.now();
    if (outfitCache && now - outfitAt < 10000) return outfitCache;
    outfitAt = now;
    const lat = window.Car3D && typeof window.Car3D.originLat === "number" ? window.Car3D.originLat : 1;
    let m = new Date().getMonth();
    if (lat < 0) m = (m + 6) % 12;
    const Wd = window.World && window.World.current;
    const weather = Wd ? Wd.weather : "sereno";
    const night = Wd ? !!Wd.night : false;
    const cold = weather === "neve" || m === 11 || m <= 1;
    const cool = !cold && (m === 2 || m === 10 || ((m === 3 || m === 9) && weather === "pioggia"));
    const hot = !cold && m >= 5 && m <= 7 && weather !== "pioggia";
    outfitCache = { cold, cool, hot, sunny: weather === "sereno" && !night, night };
    return outfitCache;
  }
  // schermo del telefono: di notte illumina un poco (un materiale per tutti)
  let phoneMat = null;
  const SCARVES = [0x9f2f3a, 0x2f5d9f, 0xd9a400, 0x3f5a3a, 0xe8e8e8, 0x6b2f2f, 0x2b2b2b];

  function person(opts) {
    const o = opts || {};
    const pick = (l) => l[Math.floor(Math.random() * l.length)];
    const rider = !!o.rider || o.height !== undefined;
    const elder = !rider && !o.helmet && !o.shirt && Math.random() < 0.12;
    // 1.0: vestiti secondo la stagione: d'inverno giacche e cappotti lunghi,
    // sciarpe, berretti di lana e guanti; d'estate maniche corte,
    // pantaloncini e occhiali da sole
    const season = outfitNow();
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
    const style0 = o.helmet ? "casco" : elder ? (r < 0.45 ? "calvo" : "corti") : r < 0.36 ? "corti" : r < 0.56 ? "lunghi" : r < 0.7 ? "coda" : r < 0.8 ? "calvo" : "berretto";
    const wool = !o.helmet && season.cold && Math.random() < 0.4;
    const style = wool ? "lana" : style0;
    const longish = style0 === "lunghi" || style0 === "coda";
    const skirt = !rider && !o.pants && longish && Math.random() < (season.cold ? 0.2 : 0.4);
    const jacket = !o.shirt && Math.random() < (season.cold ? 0.92 : season.cool ? 0.55 : season.hot ? 0.03 : 0.28);
    const sleeves = jacket || o.gloves || season.cold || season.cool || (!season.hot && Math.random() < 0.3);
    const coat = jacket && season.cold && !rider && Math.random() < 0.55;
    const shorts = season.hot && !skirt && !o.pants && Math.random() < 0.45;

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
    } else if (style === "lana") {
      // berretto di lana col risvolto (e i capelli lunghi che escono dietro)
      const woolM = mat(pick(SCARVES));
      const cap = new THREE.Mesh(sphereGeo(0.142, 12, 8, Math.PI * 0.5), woolM);
      cap.position.y = 0.14;
      cap.scale.y = 1.15;
      const cuff = new THREE.Mesh(cachedGeo("risvolto", () => new THREE.CylinderGeometry(0.145, 0.145, 0.05, 12, 1, true)), woolM);
      cuff.position.y = 0.16;
      neck.add(cap, cuff);
      if (longish) {
        const back = box(0.25, 0.26, 0.09, hairM);
        back.position.set(0, 0.02, -0.08);
        neck.add(back);
      }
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
    // occhiali da sole nelle giornate di sole (più d'estate)
    if (!o.helmet && season.sunny && Math.random() < (season.hot ? 0.35 : 0.12)) {
      const shades = box(0.17, 0.036, 0.014, mat(0x0c0c0e, { shininess: 120, specular: 0x888888 }));
      shades.position.set(0, 0.117, 0.124);
      neck.add(shades);
    }
    inner.add(neck);
    // sciarpa d'inverno, con un capo che pende davanti
    if (season.cold && !o.helmet && !o.shirt && Math.random() < 0.5) {
      const scarfM = mat(pick(SCARVES));
      const scarfG = new THREE.Group();
      const wrap = box(0.26, 0.08, 0.27, scarfM);
      wrap.position.set(0, 1.5, 0);
      const end = box(0.08, 0.24, 0.025, scarfM);
      end.position.set(0.06, 1.36, 0.13);
      scarfG.add(wrap, end);
      inner.add(fuse(scarfG));
    }
    // cappotto lungo: le falde scendono sulle cosce e ondeggiano con le anche
    if (coat) {
      const tails = box(0.44, 0.34, 0.26, jacketM);
      tails.position.y = -0.1;
      hips.add(tails);
    }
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
      const shin = box(0.13, 0.42, 0.15, shorts ? skin : legM);
      shin.position.y = -0.21;
      // il piede ha la sua caviglia: resta parallelo a terra mentre la
      // gamba oscilla (non affonda più di punta né di tacco)
      const ankle = new THREE.Group();
      ankle.position.set(0, -0.41, 0);
      const foot = box(0.12, 0.07, 0.25, shoes);
      foot.position.set(0, 0, 0.05);
      ankle.add(foot);
      knee.add(shin, ankle);
      hip.add(thigh, knee);
      hips.add(hip);
      legs.push({ hip, knee, foot: ankle });
    }
    const arms = [];
    const elbows = [];
    const handM = o.gloves ? mat(0xffffff) : season.cold && !rider && Math.random() < 0.45 ? mat(pick([0x1d1d1d, 0x3a2a20, 0x23324f])) : skin;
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
    if (!phoneMat) phoneMat = new THREE.MeshPhongMaterial({ color: 0x101114, shininess: 90, emissive: 0x9ec8ff, emissiveIntensity: 0 });
    const phoneMesh = box(0.05, 0.1, 0.014, phoneMat);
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
    // con la pioggia non tutti hanno l'ombrello: gli altri tirano su il
    // cappuccio, si stringono nelle spalle e vanno di fretta
    const umbrellaUser = o.helmet || Math.random() < 0.72;
    let hood = null;
    if (!umbrellaUser) {
      hood = new THREE.Mesh(sphereGeo(0.155, 10, 8, Math.PI * 0.62), jacketM);
      hood.position.set(0, 0.12, -0.012);
      hood.rotation.x = -0.35;
      hood.visible = false;
      neck.add(hood);
    }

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
        umbrella.visible = !!state.rain && umbrellaUser && !state.sit && !state.cheer;
        const hooded = !!state.rain && !umbrellaUser && !state.fall;
        if (hood) hood.visible = hooded;
        phoneMesh.visible = !!state.phone && !state.fall;
        if (phoneMesh.visible) phoneMat.emissiveIntensity = outfitNow().night ? 0.9 : 0.05;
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
          for (const l of legs) l.foot.rotation.x = 0;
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
        // caviglie: piede quasi parallelo a terra, con un filo di rullata
        for (const l of legs) l.foot.rotation.x = -(l.hip.rotation.x + l.knee.rotation.x) * 0.85;
        // anche che ondeggiano, busto che sale e scende e si torce al
        // contrario delle gambe; in corsa si piega in avanti dalle anche
        hips.rotation.z = Math.sin(phase) * amp * 0.08;
        hips.position.y = 0.88 + amp * 0.05 * bounce * Math.abs(Math.cos(phase));
        bodyG.rotation.y = -sw * 0.14;
        bodyG.rotation.x = slouch + (state.run ? 0.28 : 0.03 * Math.min(2, sp)) + (hooded ? 0.12 : 0);
        if (state.cheer) {
          // braccia alzate che si agitano
          const w = Math.sin(performance.now() / 120) * 0.3;
          arms[0].rotation.set(0, 0, -2.6 + w);
          arms[1].rotation.set(0, 0, 2.6 - w);
          elbows[0].rotation.x = 0;
          elbows[1].rotation.x = 0;
        } else if (!state.phone) {
          const k = (state.run ? 1.2 : 0.8 * armSwing) * (hooded ? 0.5 : 1);
          // braccia un filo staccate dal corpo, oscillano al contrario delle gambe
          if (elder) arms[0].rotation.set(-0.18 - sw * 0.25, 0, -0.06); // bastone avanti
          else arms[0].rotation.set(-sw * k, 0, -0.05);
          arms[1].rotation.set(umbrella.visible ? -0.6 : sw * k, 0, 0.05);
          elbows[0].rotation.x = state.run ? -1.6 : elder ? -0.15 : -0.25 - amp * 0.4 * Math.max(0, -Math.sin(phase));
          elbows[1].rotation.x = umbrella.visible ? -1.3 : state.run ? -1.6 : -0.25 - amp * 0.4 * Math.max(0, Math.sin(phase));
        }
        // l'ombrello resta dritto sopra la testa (prima seguiva l'avambraccio
        // e finiva inclinato all'indietro), un po' avanti verso dove si va,
        // e ondeggia col passo
        if (umbrella.visible) {
          umbrella.rotation.x = -(arms[1].rotation.x + elbows[1].rotation.x + bodyG.rotation.x) + 0.15 * Math.min(1, sp / 1.4);
          umbrella.rotation.z = -arms[1].rotation.z + Math.sin(phase) * amp * 0.12;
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
    // 1.0: metà delle bici sono da città: manubrio alto e piegato indietro,
    // cestino davanti, portapacchi dietro e chi pedala sta dritto
    const city = !delivery && Math.random() < 0.45;
    const barsZ = delivery ? -0.12 : city ? -0.1 : 0; // manubrio del motorino più arretrato
    const barsY = city ? 1.1 : 1.02;
    const bars = box(0.55, 0.03, 0.03, mat(0x222222));
    bars.position.set(0, barsY, barsZ);
    const stem = box(0.03, city ? 0.72 : 0.62, 0.03, frameMat);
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
    if (city) {
      // cestino (pareti sottili attorno a un fondo) e portapacchi
      const basketM = guardMat;
      for (const [w, h, l, x, y, z] of [[0.32, 0.02, 0.24, 0, 0.8, 0.2], [0.32, 0.2, 0.015, 0, 0.89, 0.32], [0.32, 0.2, 0.015, 0, 0.89, 0.08], [0.015, 0.2, 0.24, 0.16, 0.89, 0.2], [0.015, 0.2, 0.24, -0.16, 0.89, 0.2]]) {
        const p = box(w, h, l, basketM);
        p.position.set(x, y, z);
        fork.add(p);
      }
      const rack = box(0.14, 0.02, 0.38, basketM);
      rack.position.set(0, R * 2 + 0.12, -0.5);
      leanG.add(rack);
      for (const sx of [1, -1]) {
        const strut = box(0.012, R + 0.12, 0.012, basketM);
        strut.position.set(sx * 0.07, R * 1.5 + 0.08, -0.6);
        leanG.add(strut);
      }
    }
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
    const torsoTilt = delivery ? 0.3 : city ? 0.22 : 0.45;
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
          // pianta del piede sul pedale (o sulla pedana, o a terra)
          if (l.foot) l.foot.rotation.x = -(tilt + hip + knee);
        });
        // braccia: le mani sul manubrio, che sterza (spalle 1,46 m sopra i piedi)
        p.arms.forEach((arm, i) => {
          const side = i ? 1 : -1;
          const hz = 0.5 + barsZ * Math.cos(steerS) + Math.sin(steerS) * side * -0.26;
          const [dy, dz] = toBody(barsY, hz, 1.46, 0, tilt, rootY, rootZ);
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

  // --- Aiuti per l'arredo urbano ---
  // Varianti deterministiche: con opts.seed (un numero qualsiasi, per esempio
  // l'hash della posizione) lo stesso punto della mappa ha sempre lo stesso
  // modello, anche quando esce e rientra dalla scena. Senza seed: a caso.
  function rng(opts) {
    if (!opts || typeof opts.seed !== "number" || !isFinite(opts.seed)) return Math.random;
    let s = (Math.floor(Math.abs(opts.seed) * 1000003) ^ 0x9e3779b9) >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const pickR = (r, list) => list[Math.floor(r() * list.length) % list.length];
  // Cilindri e tronchi di cono condivisi (prima ogni oggetto ne creava di nuovi).
  function cylGeo(rt, rb, h, seg, open, t0, tl) {
    const key = "c" + r3(rt) + "|" + r3(rb) + "|" + r3(h) + "|" + seg + (open ? "o" : "") + (t0 !== undefined ? "|" + r3(t0) + "|" + r3(tl) : "");
    return cachedGeo(key, () => new THREE.CylinderGeometry(rt, rb, h, seg, 1, !!open, t0 || 0, tl === undefined ? Math.PI * 2 : tl));
  }
  const cyl = (rt, rb, h, seg, m) => new THREE.Mesh(cylGeo(rt, rb, h, seg), m);
  // Tubo curvo (bracci dei lampioni): tre o quattro punti di controllo.
  function tubeGeo(pts, r, seg) {
    const key = "tubo" + pts.map((p) => p.map(r3).join(",")).join(";") + "|" + r3(r);
    return cachedGeo(key, () => {
      const v = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      const curve = v.length === 3 ? new THREE.QuadraticBezierCurve3(v[0], v[1], v[2]) : new THREE.CubicBezierCurve3(v[0], v[1], v[2], v[3]);
      return new THREE.TubeGeometry(curve, seg || 10, r, 6, false);
    });
  }
  // Texture disegnate una volta sola e materiali che le usano (cache).
  const TEX_CACHE = new Map();
  function canvasTex(key, w, h, draw) {
    let t = TEX_CACHE.get(key);
    if (!t) {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      draw(c.getContext("2d"), w, h);
      t = new THREE.CanvasTexture(c);
      TEX_CACHE.set(key, t);
    }
    return t;
  }
  function texMat(key, w, h, draw, extra) {
    const mk = "tex|" + key + "|" + (extra ? JSON.stringify(extra) : "");
    let m = MAT_CACHE.get(mk);
    if (!m) {
      m = new THREE.MeshPhongMaterial(Object.assign({ color: 0xffffff, shininess: 30, map: canvasTex(key, w, h, draw) }, extra || {}));
      MAT_CACHE.set(mk, m);
    }
    return m;
  }
  // Strisce oblique bianche e rosse (transenne, cassonetti): una texture sola.
  function stripesMat() {
    return texMat("strisceBR", 128, 32, (g) => {
      g.fillStyle = "#f4f4f4";
      g.fillRect(0, 0, 128, 32);
      g.fillStyle = "#d01818";
      for (let x = -32; x < 160; x += 32) {
        g.beginPath();
        g.moveTo(x, 32);
        g.lineTo(x + 16, 32);
        g.lineTo(x + 32, 0);
        g.lineTo(x + 16, 0);
        g.closePath();
        g.fill();
      }
    });
  }

  // Transenna stradale: pannello unico a strisce oblique bianche e rosse
  // (una mesh invece di quattro), due gambe e i piedi a T, alta 1 m.
  function barrier() {
    const root = new THREE.Group();
    const board = box(2.0, 0.25, 0.04, stripesMat());
    board.position.set(0, 0.85, 0);
    const lower = box(1.8, 0.05, 0.03, mat(0xf4f4f4));
    lower.position.set(0, 0.45, 0);
    root.add(board, lower);
    const iron = mat(0x55585e, { shininess: 50 });
    for (const x of [-0.92, 0.92]) {
      const leg = cyl(0.022, 0.022, 0.98, 6, iron);
      leg.position.set(x, 0.49, 0);
      const foot = box(0.06, 0.04, 0.6, iron);
      foot.position.set(x, 0.02, 0);
      root.add(leg, foot);
    }
    root.add(shadow(2.0, 0.5));
    fuse(root);
    return { root };
  }

  // Semaforo all'italiana: palo di 3 m con lanterna a tre luci (lenti
  // piatte con le visiere), pannello di contrasto nero bordato di bianco,
  // lanterna pedonale con l'omino e pulsante di chiamata.
  // opts.single: lampade solo davanti (semaforo all'angolo, per un braccio).
  function pedFigureTex(walk) {
    return canvasTex(walk ? "omVerde" : "omRosso", 64, 64, (g) => {
      g.fillStyle = "#000";
      g.fillRect(0, 0, 64, 64);
      g.fillStyle = "#fff";
      g.strokeStyle = "#fff";
      g.lineCap = "round";
      g.lineWidth = 7;
      g.beginPath();
      g.arc(32, 13, 6, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.moveTo(32, 22);
      g.lineTo(32, 40);
      if (walk) {
        g.moveTo(32, 40);
        g.lineTo(22, 56);
        g.moveTo(32, 40);
        g.lineTo(42, 56);
        g.moveTo(32, 26);
        g.lineTo(21, 36);
        g.moveTo(32, 26);
        g.lineTo(43, 34);
      } else {
        g.moveTo(29, 40);
        g.lineTo(29, 57);
        g.moveTo(35, 40);
        g.lineTo(35, 57);
        g.moveTo(26, 25);
        g.lineTo(26, 40);
        g.moveTo(38, 25);
        g.lineTo(38, 40);
      }
      g.stroke();
    });
  }
  // Lanterna pedonale (omino rosso fermo sopra, verde che cammina sotto,
  // con le visiere) e pulsante di chiamata giallo a 1,1 m. Le lenti stanno
  // sul lato +z. Restituisce set(stato, notte): "verde", "rosso", "spento".
  function addPedLantern(root, y0, dark) {
    const pb = box(0.22, 0.46, 0.14, dark);
    pb.position.set(0, y0, 0.02);
    root.add(pb);
    const pedR = new THREE.MeshPhongMaterial({ color: 0x140606, emissive: 0xff3020, emissiveMap: pedFigureTex(false), emissiveIntensity: 0 });
    const pedG = new THREE.MeshPhongMaterial({ color: 0x061408, emissive: 0x30ff70, emissiveMap: pedFigureTex(true), emissiveIntensity: 0 });
    const lg = cachedGeo("lentePed", () => new THREE.PlaneGeometry(0.16, 0.16));
    [[pedR, y0 + 0.11], [pedG, y0 - 0.11]].forEach(([pm, y]) => {
      const l = new THREE.Mesh(lg, pm);
      l.position.set(0, y, 0.092);
      const v = box(0.19, 0.012, 0.07, dark);
      v.position.set(0, y + 0.095, 0.125);
      root.add(l, v);
    });
    const btn = box(0.1, 0.17, 0.07, mat(0xf2c200, { shininess: 50 }));
    btn.position.set(0, 1.1, 0.085);
    const btnFace = box(0.05, 0.05, 0.01, mat(0x202225));
    btnFace.position.set(0, 1.08, 0.124);
    root.add(btn, btnFace);
    return {
      set(state, night) {
        const on = (night ? 6 : 3) * 0.7;
        pedG.emissiveIntensity = state === "verde" ? on : 0;
        pedR.emissiveIntensity = state === "rosso" ? on : 0;
      },
    };
  }
  // Semaforo pedonale da solo: palo di 2,6 m con la lanterna dell'omino a
  // 2,3 m e il pulsante. Le lenti guardano +z (verso chi deve attraversare).
  // set(state, night) con state "verde", "rosso" o "spento".
  function pedestrianLight() {
    const root = new THREE.Group();
    const grey = mat(0x3a3d42, { shininess: 40 });
    const dark = mat(0x1c1e21, { shininess: 30 });
    const pole = cyl(0.05, 0.06, 2.55, 10, grey);
    pole.position.y = 1.275;
    const base = cyl(0.1, 0.12, 0.25, 10, dark);
    base.position.y = 0.125;
    const cap = cyl(0.055, 0.055, 0.03, 10, dark);
    cap.position.y = 2.565;
    root.add(pole, base, cap);
    const ped = addPedLantern(root, 2.3, dark);
    fuse(root);
    return { root, set: ped.set, pedestrian: true };
  }
  function trafficLight(opts) {
    const single = !!(opts && opts.single);
    const root = new THREE.Group();
    const grey = mat(0x3a3d42, { shininess: 40 });
    const dark = mat(0x1c1e21, { shininess: 30 });
    const HY = 3.0; // centro della lanterna: la cima arriva a 3,46 m
    const pole = cyl(0.055, 0.065, 2.6, 10, grey);
    pole.position.y = 1.3;
    const base = cyl(0.11, 0.13, 0.3, 10, dark);
    base.position.y = 0.15;
    const head = box(0.3, 0.92, 0.22, dark);
    head.position.y = HY;
    const cap = box(0.34, 0.03, 0.26, dark);
    cap.position.y = HY + 0.475;
    root.add(pole, base, head, cap);
    if (single) {
      // pannello di contrasto nero con il bordo bianco dietro le lampade
      const border = box(0.52, 1.16, 0.015, mat(0xf2f2f2));
      border.position.set(0, HY, -0.135);
      const panel = box(0.47, 1.11, 0.02, dark);
      panel.position.set(0, HY, -0.12);
      root.add(border, panel);
    }
    const colors = [0xff2a1a, 0xffb000, 0x22dd55];
    // lente spenta appena colorata: di giorno si capisce quale luce è quale
    const offColors = [0x3a0c08, 0x3a2a06, 0x08301a];
    const lensGeo = cylGeo(0.1, 0.1, 0.03, 16);
    const visorMat = mat(0x1c1e21, { shininess: 30, side: THREE.DoubleSide });
    // visiera: mezzo tubo sopra la lente, sporge di 18 cm
    const visorFront = cylGeo(0.12, 0.12, 0.18, 10, true, Math.PI / 2, Math.PI);
    const visorBack = cylGeo(0.12, 0.12, 0.18, 10, true, -Math.PI / 2, Math.PI);
    // alone attorno alla lampada accesa (molto più visibile col buio)
    const halos = [];
    const lamps = colors.map((c, i) => {
      const y = HY + 0.3 - i * 0.3;
      const m = new THREE.MeshPhongMaterial({ color: offColors[i], emissive: c, emissiveIntensity: 0, shininess: 90 });
      for (const sz of single ? [1] : [1, -1]) {
        const lens = new THREE.Mesh(lensGeo, m);
        lens.rotation.x = Math.PI / 2;
        lens.position.set(0, y, sz * 0.112);
        const visor = new THREE.Mesh(sz > 0 ? visorFront : visorBack, visorMat);
        visor.rotation.x = sz > 0 ? Math.PI / 2 : -Math.PI / 2;
        visor.position.set(0, y, sz * 0.2);
        root.add(lens, visor);
      }
      const hm = new THREE.MeshBasicMaterial({ color: c, map: glowTexRound(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const list = [];
      for (const sz of single ? [1] : [1, -1]) {
        const halo = new THREE.Mesh(cachedGeo("plane1", () => new THREE.PlaneGeometry(1, 1)), hm);
        halo.scale.setScalar(0.62);
        halo.position.set(0, y, sz * 0.3);
        if (sz < 0) halo.rotation.y = Math.PI;
        halo.visible = false;
        root.add(halo);
        list.push(halo);
      }
      halos.push({ mat: hm, list });
      return m;
    });
    // con opts.pedestrian anche la lanterna pedonale sotto (sul lato delle
    // lampade) e il pulsante di chiamata
    const ped = single && opts.pedestrian ? addPedLantern(root, 2.05, dark) : null;
    // gli aloni si accendono uno per uno: restano fuori dalla fusione
    fuse(root, new Set(halos.flatMap((h) => h.list)));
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
        // i pedoni che camminano nel verso delle auto attraversano la strada
        // laterale: verde insieme al verde delle auto, rosso col giallo e
        // col rosso, spenta quando il semaforo è spento
        if (ped) ped.set(state === "verde" ? "verde" : state === "spento" ? "spento" : "rosso", night);
      },
      pedestrian: !!ped,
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
  // Cono da cantiere da 50 cm: base quadrata, due fasce bianche
  // rifrangenti, una mesh per colore.
  function cone() {
    const root = new THREE.Group();
    const orange = mat(0xff5a10, { shininess: 60 });
    const white = mat(0xffffff, { shininess: 80 });
    const H = 0.47;
    const rAt = (y) => 0.14 - (0.115 * (y - 0.03)) / H; // raggio del cono all'altezza y
    const c = cyl(0.025, 0.14, H, 12, orange);
    c.position.y = 0.03 + H / 2;
    root.add(c);
    for (const y of [0.22, 0.36]) {
      const b = cyl(rAt(y + 0.035) + 0.004, rAt(y - 0.035) + 0.004, 0.07, 12, white);
      b.position.y = y;
      root.add(b);
    }
    const base = box(0.34, 0.03, 0.34, mat(0x222222));
    base.position.y = 0.015;
    root.add(base);
    fuse(root);
    return { root, radius: 0.22, height: 0.5 };
  }

  // Bidone carrellato da 240 litri: coperchio con la cerniera dietro,
  // maniglia e due ruote. opts.seed: colore deterministico.
  function bin(opts) {
    const r = rng(opts);
    const root = new THREE.Group();
    const color = pickR(r, [0x2e6b34, 0x7a7d82, 0x2f5d9f, 0xd9a400, 0x5a3b22]);
    const body = mat(color, { shininess: 40 });
    const b = box(0.58, 0.95, 0.7, body);
    b.position.y = 0.52;
    const lid = box(0.62, 0.05, 0.76, body);
    lid.position.set(0, 1.02, 0.02);
    const dark = mat(0x1a1a1a);
    const handle = box(0.5, 0.04, 0.04, dark);
    handle.position.set(0, 0.98, -0.4);
    const axle = box(0.62, 0.05, 0.05, dark);
    axle.position.set(0, 0.1, -0.33);
    root.add(b, lid, handle, axle, shadow(0.7, 0.8));
    wheelsAt(root, [[0.33, -0.33], [-0.33, -0.33]], 0.1, 0.05);
    fuse(root);
    return { root, radius: 0.4, height: 1.05 };
  }

  // Cassonetto stradale: coperchio bombato, pedale per aprirlo, maniglie e
  // pellicole rifrangenti bianche e rosse agli angoli. opts.seed: colore.
  function dumpster(opts) {
    const r = rng(opts);
    const root = new THREE.Group();
    const color = pickR(r, [0x2e6b34, 0x6d7075, 0xb0b3b8, 0x8a5a22]);
    const b = box(1.7, 1.2, 1.0, mat(color, { shininess: 30 }));
    b.position.y = 0.76;
    // coperchio bombato: mezzo cilindro schiacciato lungo tutta la larghezza
    const lid = new THREE.Mesh(cylGeo(0.52, 0.52, 1.74, 10, false, 0, Math.PI), mat(0x2a2a2a, { shininess: 40 }));
    lid.rotation.set(0, 0, Math.PI / 2);
    lid.scale.set(0.22, 1, 1);
    lid.position.y = 1.36;
    const dark = mat(0x1d1d1d);
    const pedal = box(0.5, 0.05, 0.16, dark);
    pedal.position.set(0, 0.2, 0.56);
    const handleF = box(1.2, 0.04, 0.05, dark);
    handleF.position.set(0, 1.2, 0.53);
    root.add(b, lid, pedal, handleF, shadow(1.9, 1.2));
    const refl = stripesMat();
    for (const sx of [1, -1]) {
      const st = box(0.1, 0.5, 0.012, refl);
      st.position.set(sx * 0.78, 0.9, 0.506);
      const st2 = st.clone();
      st2.position.z = -0.506;
      root.add(st, st2);
    }
    wheelsAt(root, [[0.7, 0.35], [-0.7, 0.35], [0.7, -0.35], [-0.7, -0.35]], 0.08, 0.06);
    fuse(root);
    return { root, radius: 0.95, height: 1.48 };
  }

  // --- Cartelli stradali italiani ---
  // Disegnati su texture (una per tipo, condivisa): forma, bordo e simbolo
  // giusti, retro in lamiera grigia, dimensioni del formato normale
  // (cerchio, quadrato e ottagono 60 cm, triangolo 90 cm di lato).
  function signPath(g, shape, k) {
    const cx = 64;
    const cy = shape === "triangolo" ? 79.3 : shape === "triangoloGiu" ? 48.7 : 64;
    const s = k || 1;
    const P = (x, y) => [cx + (x - cx) * s, cy + (y - cy) * s];
    g.beginPath();
    if (shape === "cerchio") g.arc(64, 64, 62 * s, 0, Math.PI * 2);
    else if (shape === "ottagono") {
      for (let i = 0; i < 8; i++) {
        const a = Math.PI / 8 + (i * Math.PI) / 4;
        const px = 64 + 62 * s * Math.cos(a);
        const py = 64 + 62 * s * Math.sin(a);
        if (i) g.lineTo(px, py);
        else g.moveTo(px, py);
      }
    } else if (shape === "triangolo" || shape === "triangoloGiu") {
      const pts = shape === "triangolo" ? [[64, 8], [126, 115], [2, 115]] : [[2, 13], [126, 13], [64, 120]];
      pts.forEach(([x, y], i) => {
        const [px, py] = P(x, y);
        if (i) g.lineTo(px, py);
        else g.moveTo(px, py);
      });
    } else {
      const m = 3 + 61 * (1 - s);
      g.rect(m, m, 128 - 2 * m, 128 - 2 * m);
    }
    g.closePath();
  }
  function fillShape(g, shape, k, color) {
    g.fillStyle = color;
    signPath(g, shape, k);
    g.fill();
  }
  function bigText(g, text, size, color, y) {
    g.fillStyle = color;
    g.font = `bold ${size}px Arial`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 64, y || 66);
  }
  const RED = "#c8161b";
  const BLUE = "#1f4fa8";
  const SIGN_TYPES = {
    stop: { shape: "ottagono", size: 0.6, draw(g) {
      fillShape(g, "ottagono", 1, RED);
      g.strokeStyle = "#fff";
      g.lineWidth = 4;
      signPath(g, "ottagono", 0.9);
      g.stroke();
      bigText(g, "STOP", 34, "#fff");
    } },
    precedenza: { shape: "triangoloGiu", size: 0.9, draw(g) {
      fillShape(g, "triangoloGiu", 1, RED);
      fillShape(g, "triangoloGiu", 0.66, "#fff");
    } },
    pericolo: { shape: "triangolo", size: 0.9, draw(g) {
      fillShape(g, "triangolo", 1, RED);
      fillShape(g, "triangolo", 0.66, "#fff");
      bigText(g, "!", 46, "#111", 84);
    } },
    divietoSosta: { shape: "cerchio", size: 0.6, draw(g) {
      fillShape(g, "cerchio", 1, RED);
      fillShape(g, "cerchio", 0.78, BLUE);
      g.strokeStyle = RED;
      g.lineWidth = 11;
      g.beginPath();
      g.moveTo(30, 30);
      g.lineTo(98, 98);
      g.stroke();
    } },
    divietoAccesso: { shape: "cerchio", size: 0.6, draw(g) {
      fillShape(g, "cerchio", 1, RED);
      g.fillStyle = "#fff";
      g.fillRect(20, 54, 88, 20);
    } },
    limite50: { shape: "cerchio", size: 0.6, draw(g) {
      fillShape(g, "cerchio", 1, RED);
      fillShape(g, "cerchio", 0.8, "#fff");
      bigText(g, "50", 52, "#111");
    } },
    obbligoDritto: { shape: "cerchio", size: 0.6, draw(g) {
      fillShape(g, "cerchio", 1, BLUE);
      g.fillStyle = "#fff";
      g.fillRect(56, 46, 16, 58);
      g.beginPath();
      g.moveTo(64, 20);
      g.lineTo(90, 50);
      g.lineTo(38, 50);
      g.closePath();
      g.fill();
    } },
    passaggioPedonale: { shape: "quadrato", size: 0.6, draw(g) {
      fillShape(g, "quadrato", 1, BLUE);
      g.fillStyle = "#fff";
      g.beginPath();
      g.moveTo(64, 14);
      g.lineTo(114, 106);
      g.lineTo(14, 106);
      g.closePath();
      g.fill();
      g.strokeStyle = "#111";
      g.fillStyle = "#111";
      g.lineWidth = 5;
      g.lineCap = "round";
      g.beginPath();
      g.arc(66, 46, 6, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.moveTo(64, 55);
      g.lineTo(61, 76);
      g.lineTo(52, 94);
      g.moveTo(61, 76);
      g.lineTo(72, 94);
      g.moveTo(63, 60);
      g.lineTo(54, 70);
      g.moveTo(63, 60);
      g.lineTo(74, 68);
      g.stroke();
      for (let i = 0; i < 4; i++) g.fillRect(30 + i * 18, 98, 10, 5);
    } },
    parcheggio: { shape: "quadrato", size: 0.6, draw(g) {
      fillShape(g, "quadrato", 1, BLUE);
      g.strokeStyle = "#fff";
      g.lineWidth = 3;
      signPath(g, "quadrato", 0.92);
      g.stroke();
      bigText(g, "P", 92, "#fff", 68);
    } },
  };
  const SIGN_NAMES = Object.keys(SIGN_TYPES);
  function signFront(type) {
    const t = SIGN_TYPES[type];
    return texMat("cartello_" + type, 128, 128, t.draw, { alphaTest: 0.5, shininess: 60 });
  }
  function signBack(shape) {
    return texMat("retro_" + shape, 128, 128, (g) => fillShape(g, shape, 1, "#8b8f94"), { alphaTest: 0.5, shininess: 20 });
  }
  // Pannello integrativo sotto il divieto di sosta.
  function plateMat() {
    return texMat("integr0-24", 128, 64, (g) => {
      g.fillStyle = "#fff";
      g.fillRect(0, 0, 128, 64);
      g.strokeStyle = "#111";
      g.lineWidth = 3;
      g.strokeRect(4, 4, 120, 56);
      g.fillStyle = "#111";
      g.font = "bold 34px Arial";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("0-24", 64, 34);
    });
  }
  // Mette un cartello sul palo, girato verso chi arriva (lato -x del
  // modello, appena aperto verso la carreggiata, come quelli veri).
  function addSign(parent, type, cy) {
    const t = SIGN_TYPES[type];
    const a = -Math.PI / 2 + 0.12;
    const nx = Math.sin(a);
    const nz = Math.cos(a);
    const g = cachedGeo("cartPiano" + t.size, () => new THREE.PlaneGeometry(t.size, t.size));
    const front = new THREE.Mesh(g, signFront(type));
    front.rotation.y = a;
    front.position.set(nx * 0.045, cy, nz * 0.045);
    const back = new THREE.Mesh(g, signBack(t.shape));
    back.rotation.y = a + Math.PI;
    back.position.set(nx * 0.038, cy, nz * 0.038);
    parent.add(front, back);
    // staffe che stringono il cartello al palo
    const clampM = mat(0x6d7075, { shininess: 60 });
    for (const dy of [-0.18, 0.18]) {
      const c = cyl(0.04, 0.04, 0.05, 8, clampM);
      c.position.y = cy + dy;
      parent.add(c);
    }
  }

  // Alone attorno alla lampada accesa: segue da solo l'accensione decisa da
  // props.js (che cambia emissiveIntensity del materiale lamp). Niente
  // Sprite: la telecamera dentro Mapbox ha tutto nella proiezione e gli
  // sprite non si girerebbero verso di lei. Tre quadrati incrociati
  // (due in piedi e uno steso) danno un bagliore che si vede da ogni lato.
  function haloGeo() {
    return cachedGeo("aloneCroce", () => {
      const parts = [];
      const rots = [new THREE.Euler(0, 0, 0), new THREE.Euler(0, Math.PI / 2, 0), new THREE.Euler(-Math.PI / 2, 0, 0)];
      for (const e of rots) {
        const g = new THREE.PlaneGeometry(1, 1).toNonIndexed();
        g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(e));
        parts.push(g);
      }
      const n = parts.reduce((k, g) => k + g.attributes.position.count, 0);
      const pos = new Float32Array(n * 3);
      const nor = new Float32Array(n * 3);
      const uv = new Float32Array(n * 2);
      let o = 0;
      for (const g of parts) {
        pos.set(g.attributes.position.array, o * 3);
        nor.set(g.attributes.normal.array, o * 3);
        uv.set(g.attributes.uv.array, o * 2);
        o += g.attributes.position.count;
        g.dispose();
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      out.computeBoundingSphere();
      return out;
    });
  }
  function lampHalo(parent, lampMat, x, y, z, size) {
    const hm = new THREE.MeshBasicMaterial({ map: glowTexRound(), color: 0xffd58a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const s = new THREE.Mesh(haloGeo(), hm);
    s.scale.setScalar(size);
    s.position.set(x, y, z);
    s.onBeforeRender = () => {
      const k = Math.max(0, Math.min(1, (lampMat.emissiveIntensity - 0.4) / 1.8));
      hm.opacity = 0.45 * k;
    };
    parent.add(s);
    return s;
  }
  // Armatura stradale moderna: scocca piatta appena alzata verso la strada,
  // con la coppa luminosa sotto (è il materiale lamp che si accende).
  function lampHead(parent, housing, lampMat, y, z) {
    const s = Math.sign(z) || 1;
    const h = box(0.3, 0.1, 0.66, housing);
    h.position.set(0, y, z);
    h.rotation.x = -0.08 * s;
    const d = box(0.22, 0.02, 0.46, lampMat);
    d.position.set(0, y - 0.055, z + 0.03 * s);
    d.rotation.x = -0.08 * s;
    parent.add(h, d);
    lampHalo(parent, lampMat, 0, y - 0.12, z + 0.03 * s, 1.5);
  }
  // Basamento del palo: collare, sportello d'ispezione e targhetta.
  function poleBase(parent, r, colorBase) {
    const base = cyl(r + 0.035, r + 0.045, 0.5, 10, mat(colorBase, { shininess: 40 }));
    base.position.y = 0.25;
    const door = box(0.09, 0.28, 0.02, mat(0x5a5d62, { shininess: 50 }));
    door.position.set(0, 0.95, -r - 0.005);
    const tag = box(0.1, 0.14, 0.01, mat(0xf2e6a0));
    tag.position.set(0, 2.4, r - 0.005);
    parent.add(base, door, tag);
  }

  // Palo della luce o cartello stradale: cade ruotando attorno alla base.
  // Il braccio e la lampada stanno verso +z (la strada): props.js mette la
  // macchia di luce a 1,05 m (singolo) e a ±1,45 m (doppio) dal palo.
  // opts.style "ghisa": lampione in ghisa a pastorale con la lanterna
  //   (centro storico); senza: lampione stradale moderno.
  // opts.sign: tipo di cartello (vedi SIGN_TYPES); opts.seed: varianti fisse.
  function pole(kind, opts) {
    const r = rng(opts);
    const root = new THREE.Group();
    const tiltG = new THREE.Group();
    root.add(tiltG);
    const grey = mat(0x4a4d52, { shininess: 50 });
    if (kind === "lampione doppio") {
      // palo da 9,5 m con due bracci curvi verso le due carreggiate
      const H = 9.5;
      const p = cyl(0.065, 0.12, H, 10, grey);
      p.position.y = H / 2;
      tiltG.add(p);
      poleBase(tiltG, 0.12, 0x34373b);
      const lampMat = new THREE.MeshPhongMaterial({ color: 0xfff1c2, emissive: 0xffd27a, emissiveIntensity: 0.2 });
      for (const s2 of [1, -1]) {
        const arm = new THREE.Mesh(tubeGeo([[0, H - 0.45, 0], [0, H + 0.12, 0.12 * s2], [0, H + 0.02, 1.17 * s2]], 0.04), grey);
        tiltG.add(arm);
        lampHead(tiltG, grey, lampMat, H + 0.03, 1.45 * s2);
      }
      const capD = cyl(0.075, 0.075, 0.06, 10, grey);
      capD.position.y = H + 0.03;
      tiltG.add(capD);
      fuse(tiltG);
      return { root, tilt: tiltG, lamp: lampMat, radius: 0.12 };
    }
    if (kind === "lampione") {
      const lampMat = new THREE.MeshPhongMaterial({ color: 0xfff1c2, emissive: 0xffd27a, emissiveIntensity: 0.2 });
      if (opts && opts.style === "ghisa") {
        // ghisa verde scuro: basamento a tronco di cono, collarini, fusto
        // sottile e pastorale che regge la lanterna a quattro lati (5,4 m)
        const iron = mat(0x2a332e, { shininess: 45 });
        const H = 4.6;
        const base = cyl(0.13, 0.2, 0.9, 8, iron);
        base.position.y = 0.45;
        const shaft = cyl(0.055, 0.085, H - 0.9, 8, iron);
        shaft.position.y = 0.9 + (H - 0.9) / 2;
        tiltG.add(base, shaft);
        for (const y of [0.95, 1.7, H - 0.05]) {
          const ring = cyl(0.1, 0.1, 0.07, 8, iron);
          ring.position.y = y;
          tiltG.add(ring);
        }
        const arm = new THREE.Mesh(tubeGeo([[0, H - 0.05, 0], [0, H + 0.8, 0], [0, H + 0.8, 1.05], [0, H + 0.38, 1.05]], 0.03, 12), iron);
        const roof = new THREE.Mesh(cachedGeo("tettoLant", () => new THREE.ConeGeometry(0.22, 0.18, 4)), iron);
        roof.position.set(0, H + 0.3, 1.05);
        roof.rotation.y = Math.PI / 4;
        const glass = new THREE.Mesh(cylGeo(0.17, 0.11, 0.36, 4), lampMat);
        glass.position.set(0, H + 0.03, 1.05);
        glass.rotation.y = Math.PI / 4;
        const tip = cyl(0.04, 0.005, 0.1, 4, iron);
        tip.position.set(0, H - 0.2, 1.05);
        tiltG.add(arm, roof, glass, tip);
        lampHalo(tiltG, lampMat, 0, H + 0.03, 1.05, 1.3);
        fuse(tiltG);
        return { root, tilt: tiltG, lamp: lampMat, radius: 0.15 };
      }
      // stradale: palo conico di 7,5 m a sbraccio con armatura piatta
      const H = 7.5;
      const p = cyl(0.05, 0.095, H, 10, grey);
      p.position.y = H / 2;
      const arm = new THREE.Mesh(tubeGeo([[0, H - 0.4, 0], [0, H + 0.08, 0.1], [0, H + 0.01, 0.77]], 0.035), grey);
      const capS = cyl(0.06, 0.06, 0.05, 10, grey);
      capS.position.y = H;
      tiltG.add(p, arm, capS);
      poleBase(tiltG, 0.095, 0x34373b);
      lampHead(tiltG, grey, lampMat, H + 0.02, 1.05);
      fuse(tiltG);
      return { root, tilt: tiltG, lamp: lampMat, radius: 0.12 };
    }
    // cartello: palo zincato Ø 6 cm con tappo, cartello italiano a norma
    const type = opts && SIGN_TYPES[opts.sign] ? opts.sign : pickR(r, SIGN_NAMES);
    const t = SIGN_TYPES[type];
    const cy = t.shape.startsWith("triangolo") ? 2.65 : 2.5;
    const zinc = mat(0x9ea3a8, { shininess: 80 });
    const top = cy + t.size / 2 + 0.02;
    const p = cyl(0.03, 0.03, top, 8, zinc);
    p.position.y = top / 2;
    const capC = cyl(0.034, 0.034, 0.03, 8, mat(0x55585e));
    capC.position.y = top + 0.01;
    tiltG.add(p, capC);
    addSign(tiltG, type, cy);
    // pannello integrativo "0-24" sotto metà dei divieti di sosta
    if (type === "divietoSosta" && r() < 0.5) {
      const a = -Math.PI / 2 + 0.12;
      const pl = new THREE.Mesh(cachedGeo("integrPiano", () => new THREE.PlaneGeometry(0.4, 0.2)), plateMat());
      pl.rotation.y = a;
      pl.position.set(Math.sin(a) * 0.045, cy - 0.45, Math.cos(a) * 0.045);
      const plB = new THREE.Mesh(cachedGeo("integrPiano", () => new THREE.PlaneGeometry(0.4, 0.2)), mat(0x8b8f94));
      plB.rotation.y = a + Math.PI;
      plB.position.set(Math.sin(a) * 0.038, cy - 0.45, Math.cos(a) * 0.038);
      tiltG.add(pl, plB);
    }
    fuse(tiltG);
    return { root, tilt: tiltG, radius: 0.1, sign: type };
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
  // Chiusino in ghisa (Ø 70 cm) con il disegno a cerchi e raggi e il telaio;
  // un quarto delle volte (o con opts.kind "caditoia") una griglia quadrata
  // di scolo. opts.seed: scelta fissa.
  function manhole(opts) {
    const r = rng(opts);
    const root = new THREE.Group();
    const grate = (opts && opts.kind === "caditoia") || (!(opts && opts.kind) && r() < 0.25);
    if (grate) {
      const m = texMat("caditoia", 64, 64, (g) => {
        g.fillStyle = "#2b2b2d";
        g.fillRect(0, 0, 64, 64);
        g.fillStyle = "#0d0d0e";
        for (let i = 0; i < 7; i++) g.fillRect(8, 6 + i * 8, 48, 4);
      }, { shininess: 70 });
      const top = box(0.5, 0.02, 0.5, m);
      top.position.y = 0.012;
      const frame = box(0.58, 0.016, 0.58, mat(0x3a3a3c, { shininess: 40 }));
      frame.position.y = 0.008;
      root.add(frame, top);
      return { root };
    }
    const m = texMat("tombino", 128, 128, (g) => {
      g.fillStyle = "#2b2b2d";
      g.fillRect(0, 0, 128, 128);
      g.strokeStyle = "#1a1a1b";
      g.lineWidth = 4;
      for (const rr of [22, 40, 58]) {
        g.beginPath();
        g.arc(64, 64, rr, 0, Math.PI * 2);
        g.stroke();
      }
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        g.beginPath();
        g.moveTo(64 + Math.cos(a) * 22, 64 + Math.sin(a) * 22);
        g.lineTo(64 + Math.cos(a) * 58, 64 + Math.sin(a) * 58);
        g.stroke();
      }
    }, { shininess: 70 });
    const lid = new THREE.Mesh(cachedGeo("tombinoDisco", () => new THREE.CircleGeometry(0.33, 18)), m);
    lid.rotation.x = -Math.PI / 2;
    lid.position.y = 0.016;
    const ring = new THREE.Mesh(cachedGeo("tombinoTelaio", () => new THREE.RingGeometry(0.32, 0.38, 18)), mat(0x3a3a3c, { shininess: 40 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.014;
    root.add(ring, lid);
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

  // Pozzanghera: lucida, scura, riflette le luci col buio. Bordo irregolare
  // (quattro forme in cache, scelte da opts.seed o dalle misure) invece del
  // cerchio perfetto.
  function puddleGeo(v) {
    return cachedGeo("pozza" + v, () => {
      const shape = new THREE.Shape();
      const n = 22;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const rr = 0.82 + 0.12 * Math.sin(a * 2 + v * 1.7) + 0.07 * Math.sin(a * 3 + v * 2.9) + 0.04 * Math.cos(a * 5 + v);
        const x = Math.cos(a) * rr;
        const y = Math.sin(a) * rr;
        if (i) shape.lineTo(x, y);
        else shape.moveTo(x, y);
      }
      shape.closePath();
      return new THREE.ShapeGeometry(shape);
    });
  }
  function puddle(w, l, opts) {
    const v = opts && typeof opts.seed === "number" ? Math.floor(rng(opts)() * 4) : Math.abs(Math.round((w || 1) * 7 + (l || 1) * 13)) % 4;
    const m = new THREE.Mesh(
      puddleGeo(v),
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
  // Il piano è condiviso; il materiale resta di ognuno (opacità propria).
  function wallGlow(color) {
    const m = new THREE.Mesh(
      cachedGeo("plane1", () => new THREE.PlaneGeometry(1, 1)),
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
  // Tutte le funzioni accettano opts facoltative: opts.seed sceglie una
  // variante fissa (stessa posizione, stesso modello), senza è a caso.
  const IRON = 0x2f3236;
  // Panchina: quattro doghe di seduta, tre di schienale, fianchi e braccioli
  // in ghisa fissati a terra con le piastre. Legno di tre tinte o, a volte,
  // doghe in metallo verniciato verde scuro.
  function bench(opts) {
    const r = rng(opts);
    const root = new THREE.Group();
    const wood = r() < 0.2 ? mat(0x2f4a3a, { shininess: 50 }) : mat(pickR(r, [0x8a5a32, 0x6e4526, 0x9a6a3a]), { shininess: 20 });
    const iron = mat(IRON, { shininess: 50 });
    for (let i = 0; i < 4; i++) {
      const slat = box(1.8, 0.035, 0.09, wood);
      slat.position.set(0, 0.45, -0.17 + i * 0.105);
      root.add(slat);
    }
    for (let i = 0; i < 3; i++) {
      const back = box(1.8, 0.08, 0.03, wood);
      back.position.set(0, 0.56 + i * 0.12, -0.25 - i * 0.018);
      back.rotation.x = -0.15;
      root.add(back);
    }
    for (const x of [-0.8, 0.8]) {
      const leg = box(0.06, 0.45, 0.45, iron);
      leg.position.set(x, 0.22, -0.02);
      const upright = box(0.05, 0.38, 0.05, iron);
      upright.position.set(x, 0.63, -0.27);
      upright.rotation.x = -0.15;
      // braccioli in ghisa
      const arm = box(0.06, 0.04, 0.42, iron);
      arm.position.set(x, 0.66, -0.02);
      const post = box(0.04, 0.2, 0.04, iron);
      post.position.set(x, 0.56, 0.16);
      const plate = box(0.12, 0.012, 0.5, iron);
      plate.position.set(x, 0.006, -0.02);
      root.add(leg, upright, arm, post, plate);
    }
    root.add(shadow(1.9, 0.6));
    fuse(root);
    return { root, radius: 0.5, seat: [0, 0.05] };
  }

  // Pensilina: tetto con la gronda, vetri, seduta, pannello pubblicitario
  // illuminato, tabella degli orari, display con i minuti di attesa e
  // palina gialla con la scritta FERMATA.
  function busShelter() {
    const root = new THREE.Group();
    const frame = mat(0x7a7f86, { shininess: 60 });
    const glassM = mat(0xbfd6e6, { transparent: true, opacity: 0.35, shininess: 120 });
    const roof = box(3.2, 0.08, 1.5, frame);
    roof.position.y = 2.5;
    const fascia = box(3.24, 0.14, 0.04, mat(0x3a3d42, { shininess: 40 }));
    fascia.position.set(0, 2.47, 0.76);
    const back = box(3.0, 2.0, 0.03, glassM);
    back.position.set(0, 1.25, -0.65);
    root.add(roof, fascia, back);
    for (const x of [-1.5, 1.5]) {
      const post = box(0.07, 2.5, 0.07, frame);
      post.position.set(x, 1.25, -0.65);
      const side = box(0.03, 2.0, 1.1, glassM);
      side.position.set(x, 1.25, -0.1);
      const foot = box(0.16, 0.02, 0.16, frame);
      foot.position.set(x, 0.01, -0.65);
      root.add(post, side, foot);
    }
    const seat = box(1.6, 0.05, 0.35, frame);
    seat.position.set(0, 0.5, -0.45);
    const sign = box(0.5, 0.5, 0.04, texMat("fermata", 128, 128, (g) => {
      g.fillStyle = "#f2c200";
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = "#111";
      g.font = "bold 22px Arial";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("FERMATA", 64, 40);
      g.font = "bold 48px Arial";
      g.fillText("BUS", 64, 84);
    }));
    sign.position.set(1.85, 2.3, 0.4);
    const signPole = cyl(0.04, 0.04, 2.6, 8, frame);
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
    // display delle attese sotto il tetto, cifre arancioni su fondo nero
    const disp = box(0.7, 0.16, 0.06, texMat("displayBus", 128, 32, (g) => {
      g.fillStyle = "#050505";
      g.fillRect(0, 0, 128, 32);
      g.fillStyle = "#ff9a1a";
      g.font = "bold 20px monospace";
      g.textBaseline = "middle";
      g.textAlign = "left";
      g.fillText("90", 8, 17);
      g.textAlign = "right";
      g.fillText("3'", 120, 17);
    }, { emissive: 0xffffff, emissiveIntensity: 0.6 }));
    disp.position.set(-0.6, 2.3, 0.3);
    const dispHang = box(0.03, 0.12, 0.03, frame);
    dispHang.position.set(-0.6, 2.42, 0.3);
    root.add(ad, adBack, table, disp, dispHang);
    fuse(root);
    return { root, radius: 0.0 };
  }

  // Cestino gettacarte su palo: rosso, grigio o verde, con il bordo, il
  // sacco scuro dentro, il posacenere in cima al palo e la piastra a terra.
  function litterBin(opts) {
    const r = rng(opts);
    const root = new THREE.Group();
    const color = pickR(r, [0x9a1c1c, 0x6d7075, 0x2f6b34, 0x9a1c1c]);
    const b = new THREE.Mesh(cylGeo(0.2, 0.18, 0.62, 12, true), mat(color, { side: THREE.DoubleSide, shininess: 40 }));
    b.position.y = 0.62;
    const bottom = new THREE.Mesh(cylGeo(0.18, 0.18, 0.02, 12), mat(color, { shininess: 40 }));
    bottom.position.y = 0.32;
    const p = cyl(0.035, 0.035, 1.0, 8, mat(IRON));
    p.position.set(0, 0.5, -0.22);
    // bordo e sacco scuro dentro
    const rim = new THREE.Mesh(cachedGeo("bordoCestino", () => new THREE.TorusGeometry(0.2, 0.018, 5, 14)), mat(IRON));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.93;
    const liner = new THREE.Mesh(cachedGeo("saccoCestino", () => new THREE.CircleGeometry(0.19, 12)), mat(0x111111));
    liner.rotation.x = -Math.PI / 2;
    liner.position.y = 0.84;
    const ash = cyl(0.06, 0.05, 0.08, 8, mat(0x9aa0a6, { shininess: 80 }));
    ash.position.set(0, 1.04, -0.22);
    const plate = box(0.16, 0.012, 0.16, mat(IRON));
    plate.position.set(0, 0.006, -0.22);
    root.add(b, bottom, p, rim, liner, ash, plate);
    fuse(root);
    return { root, radius: 0.22 };
  }

  // Fioriera: vaso (cemento, cotto o acciaio corten) con la cornice, la
  // terra e due o tre cespugli, a volte fioriti.
  function planter(opts) {
    const r = rng(opts);
    const root = new THREE.Group();
    const potC = pickR(r, [0x9a948a, 0x9a948a, 0xa8573a, 0x7a4a2a]);
    const pot = box(1.0, 0.5, 1.0, mat(potC, { shininess: 10 }));
    pot.position.y = 0.25;
    const lip = box(1.06, 0.06, 1.06, mat(potC, { shininess: 15 }));
    lip.position.y = 0.52;
    const soil = box(0.9, 0.02, 0.9, mat(0x3b2a1e, { shininess: 2 }));
    soil.position.y = 0.54;
    root.add(pot, lip, soil, shadow(1.2, 1.2));
    const leaf = mat(pickR(r, [0x3f7a35, 0x36692e, 0x4a8a3a]), { shininess: 5, flatShading: true });
    const bushG = cachedGeo("cespuglio", () => new THREE.IcosahedronGeometry(0.3, 0));
    const n = 2 + Math.floor(r() * 2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r();
      const bsh = new THREE.Mesh(bushG, leaf);
      const s = 0.9 + r() * 0.5;
      bsh.scale.set(s, s * 0.8, s);
      bsh.position.set(Math.cos(a) * 0.18, 0.72 + r() * 0.12, Math.sin(a) * 0.18);
      bsh.rotation.y = r() * 3;
      root.add(bsh);
    }
    if (r() < 0.5) {
      const fl = mat(pickR(r, [0xd83a5a, 0xf2c200, 0xf2f2f2, 0x9a5ad8]), { shininess: 10 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const f = box(0.06, 0.06, 0.06, fl);
        f.position.set(Math.cos(a) * 0.3, 0.86 + (i % 2) * 0.1, Math.sin(a) * 0.3);
        root.add(f);
      }
    }
    fuse(root);
    return { root, radius: 0.6 };
  }

  // Dissuasore in ghisa alto 0,92 m: collare alla base, fusto rastremato,
  // fascia bianca rifrangente e testa tonda.
  function bollard() {
    const root = new THREE.Group();
    const iron = mat(IRON, { shininess: 60 });
    const b = cyl(0.065, 0.085, 0.78, 10, iron);
    b.position.y = 0.45;
    const collar = cyl(0.11, 0.12, 0.12, 10, iron);
    collar.position.y = 0.06;
    const ring = cyl(0.08, 0.08, 0.04, 10, iron);
    ring.position.y = 0.84;
    const head = new THREE.Mesh(sphereGeo(0.075, 10, 6, Math.PI / 2), iron);
    head.position.y = 0.85;
    const band = cyl(0.07, 0.072, 0.06, 10, mat(0xf2f2f2, { shininess: 90 }));
    band.position.y = 0.74;
    root.add(b, collar, ring, head, band);
    fuse(root);
    return { root, radius: 0.1 };
  }

  // Rastrelliera: archetti a U rovesciata alti 80 cm piantati a terra, con
  // due bici legate accanto (parallele agli archetti, non attraverso).
  function bikeRack(opts) {
    const r = rng(opts);
    const root = new THREE.Group();
    const iron = mat(0x9aa0a6, { shininess: 70 });
    const arcG = cachedGeo("archetto", () => new THREE.TorusGeometry(0.35, 0.024, 5, 10, Math.PI));
    for (let i = 0; i < 4; i++) {
      const x = -0.9 + i * 0.6;
      const hoop = new THREE.Mesh(arcG, iron);
      hoop.position.set(x, 0.45, 0);
      hoop.rotation.y = Math.PI / 2;
      root.add(hoop);
      for (const z of [-0.35, 0.35]) {
        const leg = cyl(0.024, 0.024, 0.45, 6, iron);
        leg.position.set(x, 0.225, z);
        root.add(leg);
      }
    }
    // due bici parcheggiate, ognuna accanto a un archetto
    for (const x of [-0.9, 0.3]) {
      if (r() < 0.25) continue;
      const b = bikeParked(r);
      b.position.set(x + 0.14, 0, (r() - 0.5) * 0.2);
      addFlat(root, b);
    }
    fuse(root);
    return { root, radius: 0.0 };
  }
  // Bici ferma lungo z: ruote da 66 cm, telaio a diamante, sella e manubrio.
  function bikeParked(r) {
    const g = new THREE.Group();
    const fr = mat(pickR(r || Math.random, [0x2f6fb0, 0xb03030, 0x222222, 0xe8e8e8, 0x2f8f5a]), { shininess: 60 });
    const black = mat(0x111111);
    const wheelG = cachedGeo("ruotaBiciFerma", () => new THREE.TorusGeometry(0.31, 0.025, 4, 14));
    for (const z of [0.52, -0.52]) {
      const w = new THREE.Mesh(wheelG, black);
      w.rotation.y = Math.PI / 2;
      w.position.set(0, 0.33, z);
      g.add(w);
    }
    const top = box(0.035, 0.035, 0.62, fr);
    top.position.set(0, 0.78, 0.02);
    const down = box(0.035, 0.035, 0.7, fr);
    down.position.set(0, 0.58, 0.16);
    down.rotation.x = 0.62;
    const seatTube = box(0.035, 0.5, 0.035, fr);
    seatTube.position.set(0, 0.6, -0.24);
    seatTube.rotation.x = -0.25;
    const chain = box(0.03, 0.03, 0.5, fr);
    chain.position.set(0, 0.35, -0.27);
    const fork = box(0.03, 0.5, 0.03, fr);
    fork.position.set(0, 0.58, 0.46);
    fork.rotation.x = -0.3;
    const seat = box(0.12, 0.05, 0.24, black);
    seat.position.set(0, 0.92, -0.3);
    const bar = box(0.5, 0.03, 0.03, black);
    bar.position.set(0, 0.98, 0.38);
    g.add(top, down, seatTube, chain, fork, seat, bar);
    return g;
  }
  // Mette le parti di un gruppo direttamente in parent, con la posizione del
  // gruppo: così fuse() le può fondere con il resto (non entra nei gruppi).
  function addFlat(parent, g) {
    g.updateMatrix();
    for (const ch of g.children.slice()) {
      ch.applyMatrix4(g.matrix);
      parent.add(ch);
    }
  }

  function hydrant() {
    const root = new THREE.Group();
    const red = mat(0xc0201a, { shininess: 60 });
    const steel = mat(0x8a8f96, { shininess: 60 });
    const b = cyl(0.12, 0.14, 0.7, 12, red);
    b.position.y = 0.35;
    const top = new THREE.Mesh(sphereGeo(0.13, 10, 6, Math.PI / 2), red);
    top.position.y = 0.7;
    const nozzle = cyl(0.05, 0.05, 0.36, 8, red);
    nozzle.rotation.z = Math.PI / 2;
    nozzle.position.y = 0.5;
    // tappi delle bocchette, dado in cima, collare alla base
    for (const sx of [1, -1]) {
      const capH = box(0.04, 0.11, 0.11, steel);
      capH.position.set(sx * 0.19, 0.5, 0);
      root.add(capH);
    }
    const nut = box(0.06, 0.06, 0.06, steel);
    nut.position.y = 0.84;
    nut.rotation.y = Math.PI / 4;
    const collar = new THREE.Mesh(cachedGeo("collareIdr", () => new THREE.CylinderGeometry(0.18, 0.18, 0.06, 12)), red);
    collar.position.y = 0.03;
    // bulloni della flangia di base
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const bolt = box(0.03, 0.03, 0.03, steel);
      bolt.position.set(Math.cos(a) * 0.155, 0.07, Math.sin(a) * 0.155);
      root.add(bolt);
    }
    // anello del sigillo sotto la cupola
    const seal = cyl(0.135, 0.135, 0.03, 12, steel);
    seal.position.y = 0.68;
    root.add(b, top, nozzle, nut, collar, seal);
    fuse(root);
    return { root, radius: 0.15 };
  }

  // Parcometro a colonna alto 1,7 m: piede, corpo grigio, display, tastiera,
  // fessura per le monete, tettuccio e la P blu in cima.
  function parkingMeter() {
    const root = new THREE.Group();
    const body = mat(0x6d7075, { shininess: 50 });
    const dark = mat(0x202225, { shininess: 40 });
    const foot = box(0.32, 0.08, 0.26, dark);
    foot.position.y = 0.04;
    const col = box(0.26, 1.42, 0.2, body);
    col.position.y = 0.79;
    const roofM = box(0.32, 0.04, 0.26, dark);
    roofM.position.y = 1.52;
    const screen = box(0.16, 0.08, 0.01, mat(0x9fd6a0, { emissive: 0x2a5a2a, emissiveIntensity: 0.6 }));
    screen.position.set(0, 1.36, 0.103);
    const keys = box(0.14, 0.12, 0.012, dark);
    keys.position.set(0, 1.2, 0.103);
    const slot = box(0.06, 0.012, 0.012, mat(0x0a0a0a));
    slot.position.set(0.07, 1.06, 0.103);
    const ticket = box(0.12, 0.03, 0.012, mat(0x0a0a0a));
    ticket.position.set(0, 0.85, 0.103);
    const stem = cyl(0.015, 0.015, 0.12, 6, dark);
    stem.position.y = 1.6;
    const pSign = box(0.18, 0.18, 0.02, texMat("segnoP", 64, 64, (g) => {
      g.fillStyle = "#1f4fa8";
      g.fillRect(0, 0, 64, 64);
      g.fillStyle = "#fff";
      g.font = "bold 46px Arial";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("P", 32, 35);
    }));
    pSign.position.y = 1.75;
    root.add(foot, col, roofM, screen, keys, slot, ticket, stem, pSign);
    fuse(root);
    return { root, radius: 0.12 };
  }

  // Tavolino del bar: piano tondo su piede in ghisa, due sedie da bistrot
  // e l'ombrellone a otto spicchi con la balza, sulla sua zavorra.
  function cafeTable(opts) {
    const r = rng(opts);
    const root = new THREE.Group();
    const iron = mat(IRON, { shininess: 40 });
    const top = cyl(0.35, 0.35, 0.03, 16, mat(pickR(r, [0xe8e4d8, 0xd8d8d4, 0x6e4526])));
    top.position.y = 0.74;
    const leg = cyl(0.03, 0.03, 0.72, 8, iron);
    leg.position.y = 0.37;
    const foot = cyl(0.2, 0.24, 0.03, 12, iron);
    foot.position.y = 0.015;
    root.add(top, leg, foot);
    const seatG = cylGeo(0.2, 0.2, 0.035, 12);
    for (const s of [1, -1]) {
      const chair = new THREE.Group();
      const seat = new THREE.Mesh(seatG, iron);
      seat.position.y = 0.45;
      const back = box(0.36, 0.28, 0.025, iron);
      back.position.set(0, 0.7, -0.19);
      back.rotation.x = -0.12;
      chair.add(seat, back);
      for (const [x, z] of [[-0.14, -0.14], [0.14, -0.14], [-0.14, 0.14], [0.14, 0.14]]) {
        const l = box(0.022, 0.45, 0.022, iron);
        l.position.set(x, 0.22, z);
        chair.add(l);
      }
      chair.position.z = s * 0.6;
      chair.rotation.y = s > 0 ? Math.PI : 0;
      addFlat(root, chair);
    }
    const cloth = mat(pickR(r, [0xb03030, 0xf2f2ee, 0x2f5d9f, 0x2f8f5a, 0xe8d8b0]), { side: THREE.DoubleSide, shininess: 10 });
    const umb = new THREE.Mesh(cachedGeo("ombrellone", () => new THREE.ConeGeometry(1.2, 0.4, 8, 1, true)), cloth);
    umb.position.y = 2.3;
    const valance = new THREE.Mesh(cylGeo(1.2, 1.2, 0.15, 8, true), cloth);
    valance.position.y = 2.03;
    const pole2 = cyl(0.025, 0.025, 2.4, 8, mat(0xdddddd));
    pole2.position.y = 1.2;
    const finial = cyl(0.03, 0.05, 0.08, 8, mat(0xdddddd));
    finial.position.y = 2.54;
    root.add(umb, valance, pole2, finial, shadow(1.6, 1.6));
    fuse(root);
    return { root, radius: 0.0 };
  }

  // Campane della raccolta differenziata: vetro (verde, bocche tonde),
  // carta (bianca, fessura) e plastica (gialla), con il gancio in cima per
  // il camion; alte circa 1,75 m.
  function recycling() {
    const root = new THREE.Group();
    const dark = mat(0x141414);
    const hookM = mat(0x55585e, { shininess: 60 });
    const bellG = cylGeo(0.6, 0.68, 1.35, 14);
    const capG = sphereGeo(0.6, 14, 6, Math.PI / 2);
    const holeG = cylGeo(0.11, 0.11, 0.03, 10);
    const hookG = cachedGeo("gancioCampana", () => new THREE.TorusGeometry(0.1, 0.022, 4, 8));
    [[0x2f7a45, -1, "vetro"], [0xe8e8e2, 0, "carta"], [0xe0b000, 1, "plastica"]].forEach(([c, i, kind]) => {
      const m = mat(c, { shininess: 30 });
      const x = i * 1.45;
      const bell = new THREE.Mesh(bellG, m);
      bell.position.set(x, 0.675, 0);
      const cap = new THREE.Mesh(capG, m);
      cap.scale.set(1, 0.45, 1);
      cap.position.set(x, 1.35, 0);
      const post = cyl(0.03, 0.03, 0.16, 6, hookM);
      post.position.set(x, 1.66, 0);
      const hook = new THREE.Mesh(hookG, hookM);
      hook.position.set(x, 1.8, 0);
      root.add(bell, cap, post, hook);
      for (const sz of [1, -1]) {
        if (kind === "carta") {
          const slot = box(0.42, 0.06, 0.03, dark);
          slot.position.set(x, 1.15, sz * 0.62);
          root.add(slot);
        } else {
          for (const dx of kind === "vetro" ? [-0.2, 0.2] : [0]) {
            const hole = new THREE.Mesh(holeG, dark);
            hole.rotation.x = Math.PI / 2;
            hole.position.set(x + dx, 1.15, sz * 0.6);
            root.add(hole);
          }
        }
      }
    });
    root.add(shadow(4.4, 1.5));
    fuse(root);
    return { root, radius: 0.0 };
  }

  // Ringhiera parapedonale: corrimano, traverso basso, montanti tubolari con
  // il tappo e le barre verticali in mezzo; tutto fuso in una mesh.
  function railing(len) {
    const root = new THREE.Group();
    const iron = mat(0x9aa0a6, { shininess: 70 });
    const top = box(len, 0.05, 0.05, iron);
    top.position.y = 1.0;
    const mid = box(len, 0.04, 0.04, iron);
    mid.position.y = 0.55;
    const low = box(len, 0.035, 0.035, iron);
    low.position.y = 0.12;
    root.add(top, mid, low);
    const n = Math.max(2, Math.round(len / 1.2));
    for (let i = 0; i <= n; i++) {
      const p = cyl(0.03, 0.03, 1.0, 8, iron);
      p.position.set(-len / 2 + (i * len) / n, 0.5, 0);
      const capR = cyl(0.036, 0.036, 0.03, 8, iron);
      capR.position.set(-len / 2 + (i * len) / n, 1.035, 0);
      root.add(p, capR);
    }
    const nb = Math.max(1, Math.round(len / 0.15));
    for (let i = 1; i < nb; i++) {
      const x = -len / 2 + (i * len) / nb;
      const bar = box(0.016, 0.43, 0.016, iron);
      bar.position.set(x, 0.335, 0);
      root.add(bar);
    }
    fuse(root);
    return { root };
  }

  // Edicola: chiosco verde con il tetto sporgente, l'insegna GIORNALI, la
  // tenda sopra il banco, le riviste e il gradino.
  function kiosk() {
    const root = new THREE.Group();
    const green = mat(0x2f5a3a, { shininess: 40 });
    const body = box(2.6, 2.4, 1.8, green);
    body.position.y = 1.25;
    const step = box(2.7, 0.05, 1.9, mat(0x8a857c, { shininess: 10 }));
    step.position.y = 0.025;
    const roof = box(3.0, 0.15, 2.2, green);
    roof.position.y = 2.5;
    const roofTop = box(2.7, 0.12, 1.9, green);
    roofTop.position.y = 2.63;
    const sign = box(2.2, 0.32, 0.04, texMat("giornali", 256, 40, (g) => {
      g.fillStyle = "#f2e6c8";
      g.fillRect(0, 0, 256, 40);
      g.fillStyle = "#1d3a26";
      g.font = "bold 28px Arial";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("GIORNALI", 128, 22);
    }));
    sign.position.set(0, 2.84, 0.6);
    const awning = box(2.4, 0.03, 0.6, mat(0x2f5a3a, { shininess: 10, side: THREE.DoubleSide }));
    awning.position.set(0, 2.2, 1.12);
    awning.rotation.x = 0.35;
    const front = box(2.2, 1.0, 0.05, mat(0xf2e6c8));
    front.position.set(0, 1.3, 0.93);
    const counter = box(2.3, 0.05, 0.25, green);
    counter.position.set(0, 0.8, 1.0);
    root.add(body, step, roof, roofTop, sign, awning, front, counter, shadow(3.2, 2.4));
    for (let i = 0; i < 6; i++) {
      const mag = box(0.3, 0.4, 0.02, mat([0xd01818, 0x1f4fbf, 0xf2c200, 0x2f8f5a, 0xe8e8e8, 0x7a4fa0][i]));
      mag.position.set(-0.9 + i * 0.36, 1.3, 0.96);
      root.add(mag);
    }
    // riviste appese anche sui fianchi
    for (const sx of [1, -1]) {
      for (let i = 0; i < 3; i++) {
        const mag = box(0.02, 0.4, 0.3, mat([0xf2c200, 0xd01818, 0x1f4fbf][i]));
        mag.position.set(sx * 1.31, 1.4, -0.5 + i * 0.4);
        root.add(mag);
      }
    }
    fuse(root);
    return { root, radius: 0.0 };
  }

  window.Meshes = {
    car, police, ambulance, bus, tram, person, bike, pigeon, barrier, trafficLight, beacon,
    cone, bin, dumpster, pole, speedCamera, taxi, deliveryVan, scooter, bench, busShelter, litterBin, planter, bollard, bikeRack, hydrant, parkingMeter, cafeTable, recycling, railing, kiosk, helicopter, placeMarker, zoneLine, manhole, speedBump, puddle, wallGlow, groundGlow, pedestrianLight,
    // tipi di cartello accettati da pole("cartello", { sign })
    signTypes: SIGN_NAMES.slice(),
  };
})();
