// ============================================================================
// AUTO 3D — modello Three.js dentro la scena di Mapbox (layer custom che
// condivide il contesto WebGL), così ha profondità vera rispetto ai palazzi.
// Auto del garage (cars.js) e moto, ruote che girano e sterzano, carrozzeria
// sulle sospensioni, luci (fari, stop, retromarcia, frecce), targa, ombra,
// ammaccature e pezzi che si staccano negli urti, pilota a bordo, livree,
// cerchi e vernici a scelta, sporco, tergicristalli, gomme a terra e
// ribaltamento. Fumo e scintille sono in effects3d.js, l'abitacolo della
// prima persona in cockpit.js.
// Assi del modello: x = destra dell'auto, y = alto, z = avanti (metri).
// ============================================================================

(function () {
  const FINISHES = {
    lucida: { shininess: 110, specular: 0x777777 },
    metallizzata: { shininess: 160, specular: 0xd0d0d0 },
    opaca: { shininess: 4, specular: 0x111111 },
  };

  function phong(color, extra) {
    return new THREE.MeshPhongMaterial(Object.assign({ color, shininess: 30 }, extra || {}));
  }

  // Targa italiana: bianca con le bande blu ai lati.
  function plateTexture(text) {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 56;
    const g = c.getContext("2d");
    g.fillStyle = "#f7f7f2";
    g.fillRect(0, 0, 256, 56);
    g.fillStyle = "#1f3fa6";
    g.fillRect(0, 0, 26, 56);
    g.fillRect(230, 0, 26, 56);
    g.fillStyle = "#fff";
    g.font = "bold 14px Arial";
    g.textAlign = "center";
    g.fillText("I", 13, 44);
    g.fillStyle = "#111";
    g.font = "bold 34px Arial";
    g.fillText(String(text || "").toUpperCase().slice(0, 9), 128, 40);
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    return t;
  }

  // Ombra morbida a terra.
  function shadowTexture() {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    const grd = g.createRadialGradient(64, 64, 10, 64, 64, 64);
    grd.addColorStop(0, "rgba(0,0,0,0.55)");
    grd.addColorStop(0.6, "rgba(0,0,0,0.3)");
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  // Numero di gara in un cerchio bianco.
  function numberTexture(num) {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.arc(64, 64, 60, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#111111";
    g.font = "bold 70px Arial";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(num).slice(0, 2), 64, 68);
    return new THREE.CanvasTexture(c);
  }

  // Adesivo col nome del gioco.
  function stickerTexture() {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 96;
    const g = c.getContext("2d");
    g.fillStyle = "#111111";
    g.fillRect(0, 0, 512, 96);
    g.fillStyle = "#ffcc00";
    g.fillRect(0, 0, 18, 96);
    g.fillStyle = "#ffffff";
    g.font = "italic bold 62px Arial";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("TINY CRIME", 266, 52);
    return new THREE.CanvasTexture(c);
  }

  // Parallelepipedo con la faccia alta più stretta e arretrata (vetri inclinati).
  function taperedBox(w, h, l, topX, topZ, topShift) {
    const geo = new THREE.BoxGeometry(w, h, l);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > 0) {
        pos.setX(i, pos.getX(i) * topX);
        pos.setZ(i, pos.getZ(i) * topZ + topShift);
      }
    }
    geo.computeVertexNormals();
    return geo;
  }

  // Colore a contrasto per strisce e decorazioni.
  function contrastOf(hex) {
    const c = new THREE.Color(hex);
    return c.r * 0.3 + c.g * 0.59 + c.b * 0.11 > 0.55 ? 0x161616 : 0xf4f4f4;
  }

  // Pilota seduto: busto, testa, braccia verso il volante.
  function driverFigure() {
    const g = new THREE.Group();
    const shirt = phong(0x2b3f66);
    const skin = phong(0xe0ac86);
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.52, 0.24), shirt);
    torso.position.set(0, 0.26, -0.05);
    torso.rotation.x = -0.18;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), skin);
    head.position.set(0, 0.66, -0.02);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 10, 0, Math.PI * 2, 0, Math.PI / 2), phong(0x2a1d14));
    hair.position.copy(head.position);
    g.add(torso, head, hair);
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.42), shirt);
      arm.position.set(sx * 0.17, 0.4, 0.2);
      arm.rotation.x = 0.5;
      g.add(arm);
    }
    return g;
  }

  // Cerchio di una ruota secondo il disegno scelto.
  function rimFor(design, wheelR, wheelW, chrome, trim) {
    const g = new THREE.Group();
    if (design === "pieni") {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.64, wheelR * 0.64, wheelW + 0.012, 24), chrome);
      disc.rotation.z = Math.PI / 2;
      g.add(disc);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.16, wheelR * 0.16, wheelW + 0.02, 12), trim);
      cap.rotation.z = Math.PI / 2;
      g.add(cap);
      return g;
    }
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.62, wheelR * 0.62, wheelW + 0.01, 18), design === "multirazze" ? trim : chrome);
    rim.rotation.z = Math.PI / 2;
    g.add(rim);
    const n = design === "5 razze" ? 5 : design === "multirazze" ? 10 : 3;
    const thick = design === "multirazze" ? 0.018 : 0.05;
    const spokeGeo = new THREE.BoxGeometry(wheelW + 0.02, wheelR * (design === "3 razze" ? 1.1 : 0.58), thick);
    for (let k = 0; k < n; k++) {
      const spoke = new THREE.Mesh(spokeGeo, design === "multirazze" ? chrome : trim);
      if (design === "3 razze") {
        spoke.rotation.x = (k * Math.PI) / 3;
      } else {
        const a = (k * Math.PI * 2) / n;
        spoke.rotation.x = a;
        spoke.position.set(0, Math.cos(a) * wheelR * 0.29, Math.sin(a) * wheelR * 0.29);
      }
      g.add(spoke);
    }
    return g;
  }

  function buildCarMesh(modelId, colorHex, plateText, options) {
    const model = window.CarModels.CAR_MODELS[modelId] || window.CarModels.CAR_MODELS.utilitaria;
    if (model.body.style === "moto") return buildBikeMesh(model, colorHex, plateText, options);
    const opts = Object.assign({ finish: "lucida", rims: "3 razze", livery: null, driver: true }, options || {});
    const b = model.body;
    const { L, W, sillY, beltY, roofY, wheelR, wheelW } = b;

    const root = new THREE.Group(); // segue l'auto, non le sospensioni
    const tilt = new THREE.Group(); // ribaltamento
    root.add(tilt);
    const body = new THREE.Group(); // tutto ciò che sta sulle sospensioni
    tilt.add(body);

    const fin = FINISHES[opts.finish] || FINISHES.lucida;
    const paint = new THREE.MeshPhongMaterial({ color: colorHex, shininess: fin.shininess, specular: fin.specular });
    paint.userData.base = new THREE.Color(colorHex);
    paint.userData.finish = fin;
    const dark = phong(0x141414, { shininess: 15 });
    const trim = phong(0x2a2a2a);
    // vetri un po' trasparenti: si vede chi guida
    const glass = phong(0x1c2833, { shininess: 140, specular: 0xaaccee, transparent: true, opacity: 0.72 });
    const chrome = phong(0xb8bcc2, { shininess: 90 });
    const detachable = [];

    // --- Scocca bassa, con tanti vertici per le ammaccature ---
    const lowerGeo = new THREE.BoxGeometry(W, beltY - sillY, L, 6, 3, 16);
    const lower = new THREE.Mesh(lowerGeo, paint);
    lower.position.y = (sillY + beltY) / 2;
    body.add(lower);
    const lowerOriginal = lowerGeo.attributes.position.array.slice();

    // --- Parte alta secondo il tipo ---
    const cabinH = roofY - beltY - 0.04;
    let windZ;
    if (b.style === "furgone") {
      // vano di carico in tinta, cabina davanti con parabrezza inclinato
      const box = new THREE.Mesh(taperedBox(W * 0.97, cabinH, L * b.cabinLen, 1, 1, 0), paint);
      box.position.set(0, beltY + cabinH / 2, b.cabinShift);
      body.add(box);
      const ws = new THREE.Mesh(taperedBox(W * 0.975, cabinH * 0.92, L * 0.26, 0.97, 0.55, -0.25), glass);
      ws.position.set(0, beltY + cabinH * 0.46 + 0.01, L / 2 - L * 0.13 - 0.12);
      body.add(ws);
      windZ = L / 2 - 0.42;
    } else {
      const coupe = b.style === "coupe";
      const suv = b.style === "suv";
      const cabin = new THREE.Mesh(
        taperedBox(W * 0.9, cabinH, L * b.cabinLen, coupe ? 0.8 : suv ? 0.92 : 0.84, coupe ? 0.5 : suv ? 0.8 : 0.62, coupe ? -0.2 : suv ? -0.06 : -0.12),
        glass
      );
      cabin.position.set(0, beltY + cabinH / 2, b.cabinShift);
      body.add(cabin);
      const roofLen = L * b.cabinLen * (coupe ? 0.46 : suv ? 0.78 : 0.58);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9 * (coupe ? 0.78 : suv ? 0.9 : 0.82), 0.05, roofLen), paint);
      roof.position.set(0, roofY - 0.025, b.cabinShift + (coupe ? -0.2 : suv ? -0.06 : -0.12));
      body.add(roof);
      // montanti in tinta: la cabina di vetro sembra una cabina
      for (const sx of [1, -1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, cabinH * 0.95, 0.07), paint);
        post.position.set(sx * W * 0.405, beltY + cabinH / 2, b.cabinShift - L * b.cabinLen * 0.05);
        body.add(post);
      }
      if (coupe) {
        // alettone
        const wing = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, 0.04, 0.26), trim);
        wing.position.set(0, beltY + 0.16, -L / 2 + 0.18);
        body.add(wing);
        for (const sx of [1, -1]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.08), trim);
          post.position.set(sx * W * 0.32, beltY + 0.08, -L / 2 + 0.2);
          body.add(post);
        }
      }
      if (suv) {
        // portapacchi e ruota di scorta
        for (const sx of [1, -1]) {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, roofLen * 0.95), trim);
          bar.position.set(sx * W * 0.36, roofY + 0.04, b.cabinShift - 0.06);
          body.add(bar);
        }
        const spare = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.95, wheelR * 0.95, wheelW, 20), dark);
        spare.rotation.x = Math.PI / 2;
        spare.position.set(0, (sillY + beltY) / 2 + 0.1, -L / 2 - wheelW / 2 - 0.02);
        body.add(spare);
        // passaruota squadrati
        for (const sx of [1, -1]) {
          for (const z of [L / 2 - b.axleFromEnd, -(L / 2 - b.axleFromEnd)]) {
            const arch = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, wheelR * 2.3), trim);
            arch.position.set(sx * (W / 2 + 0.02), sillY + wheelR * 0.9, z);
            body.add(arch);
          }
        }
      }
      windZ = b.cabinShift + L * b.cabinLen * 0.5 - 0.02;
    }

    // --- Dettagli (paraurti, specchietti e targhe possono staccarsi) ---
    const bumperGeo = new THREE.BoxGeometry(W * 0.98, 0.16, 0.12);
    for (const s of [1, -1]) {
      const bumper = new THREE.Mesh(bumperGeo, trim);
      bumper.position.set(0, sillY + 0.1, s * (L / 2 + 0.02));
      body.add(bumper);
      detachable.push({ mesh: bumper, where: [0, s], name: s > 0 ? "paraurti anteriore" : "paraurti posteriore" });
    }
    const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.42, 0.14, 0.03), dark);
    grille.position.set(0, sillY + 0.34, L / 2 + 0.01);
    body.add(grille);
    // minigonne
    for (const sx of [1, -1]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.08, L * 0.5), trim);
      skirt.position.set(sx * (W / 2 + 0.005), sillY + 0.05, 0);
      body.add(skirt);
    }
    // linee delle porte e maniglie
    const doorZ = b.style === "furgone" ? [L / 2 - L * 0.27] : [b.cabinShift + L * b.cabinLen * 0.32, b.cabinShift - L * b.cabinLen * 0.08];
    for (const sx of [1, -1]) {
      for (const z of doorZ) {
        const seam = new THREE.Mesh(new THREE.BoxGeometry(0.012, beltY - sillY - 0.1, 0.012), dark);
        seam.position.set(sx * (W / 2 + 0.004), (sillY + beltY) / 2, z);
        body.add(seam);
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.03, 0.13), chrome);
        handle.position.set(sx * (W / 2 + 0.01), beltY - 0.1, z - 0.22);
        body.add(handle);
      }
      // specchietti (calotta e vetro insieme)
      const mz = b.style === "furgone" ? L / 2 - L * 0.24 : b.cabinShift + L * b.cabinLen * 0.36;
      const mirror = new THREE.Group();
      mirror.position.set(sx * (W / 2 + 0.08), beltY + 0.1, mz);
      const shell = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.07), paint);
      const mGlass = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.07, 0.01), chrome);
      mGlass.position.z = -0.04;
      mirror.add(shell, mGlass);
      body.add(mirror);
      detachable.push({ mesh: mirror, where: [sx, 0.3], name: "specchietto" });
    }
    // tergicristalli: ruotano attorno alla base
    const wipers = [];
    for (const sx of [0.32, -0.12]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * W, beltY + 0.02, windZ);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.015, 0.02), dark);
      arm.position.x = -0.25;
      pivot.add(arm);
      pivot.rotation.y = 0.08;
      body.add(pivot);
      wipers.push(pivot);
    }
    // scarico
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.14, 10), chrome);
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(-W * 0.3, sillY + 0.02, -L / 2 - 0.05);
    body.add(exhaust);

    // targhe
    const plateMat = new THREE.MeshBasicMaterial({ map: plateTexture(plateText) });
    const plateGeo = new THREE.PlaneGeometry(0.52, 0.11);
    const plateF = new THREE.Mesh(plateGeo, plateMat);
    plateF.position.set(0, sillY + 0.12, L / 2 + 0.085);
    body.add(plateF);
    const plateR = new THREE.Mesh(plateGeo, plateMat);
    plateR.position.set(0, sillY + 0.2, -L / 2 - 0.085);
    plateR.rotation.y = Math.PI;
    body.add(plateR);
    detachable.push({ mesh: plateF, where: [0, 1], name: "targa" });

    // --- Livrea ---
    const lv = opts.livery || {};
    if (lv.stripes && lv.stripes !== "nessuna") {
      const sMat = phong(contrastOf(colorHex), { shininess: fin.shininess });
      if (lv.stripes === "centrali") {
        for (const sx of [-0.13, 0.13]) {
          const s1 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.006, L * 0.99), sMat);
          s1.position.set(sx, beltY + 0.004, 0);
          body.add(s1);
          if (b.style !== "furgone") {
            const s2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.006, L * b.cabinLen * 0.5), sMat);
            s2.position.set(sx * 0.9, roofY + 0.003, b.cabinShift - 0.1);
            body.add(s2);
          }
        }
      } else {
        for (const sx of [1, -1]) {
          const s = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.07, L * 0.88), sMat);
          s.position.set(sx * (W / 2 + 0.006), beltY - 0.2, 0);
          body.add(s);
        }
      }
    }
    if (lv.number) {
      const nMat = new THREE.MeshBasicMaterial({ map: numberTexture(lv.number), transparent: true });
      for (const sx of [1, -1]) {
        const n = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), nMat);
        n.position.set(sx * (W / 2 + 0.008), (sillY + beltY) / 2 + 0.03, doorZ[0] - 0.35);
        n.rotation.y = (sx * Math.PI) / 2;
        body.add(n);
      }
      const hood = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.45), nMat);
      hood.rotation.x = -Math.PI / 2;
      hood.position.set(0, beltY + 0.008, L / 2 - 0.45);
      body.add(hood);
    }
    if (lv.sticker) {
      const tMat = new THREE.MeshBasicMaterial({ map: stickerTexture() });
      for (const sx of [1, -1]) {
        const t = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.15), tMat);
        t.position.set(sx * (W / 2 + 0.008), sillY + 0.2, -L * 0.22);
        t.rotation.y = (sx * Math.PI) / 2;
        body.add(t);
      }
    }

    // --- Mezzo di soccorso: fascia rossa e lampeggianti sul tetto ---
    let emergency = null;
    if (opts.emergency) {
      const red = phong(0xd01818);
      for (const sx of [1, -1]) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.18, L * 0.92), red);
        band.position.set(sx * (W / 2 + 0.008), beltY + 0.15, -0.05);
        body.add(band);
      }
      const blueA = new THREE.MeshPhongMaterial({ color: 0x1030a0, emissive: 0x2050ff, emissiveIntensity: 0 });
      const blueB = blueA.clone();
      for (const [m, x] of [[blueA, -0.3], [blueB, 0.3]]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.22), m);
        lamp.position.set(x, roofY + 0.07, L / 2 - 0.9);
        body.add(lamp);
      }
      emergency = [blueA, blueB];
    }

    // --- Luci ---
    const lights = {
      head: new THREE.MeshPhongMaterial({ color: 0xfff6d8, emissive: 0xfff0b0, emissiveIntensity: 0.6 }),
      tail: new THREE.MeshPhongMaterial({ color: 0xd01010, emissive: 0x900000, emissiveIntensity: 0.5 }),
      reverse: new THREE.MeshPhongMaterial({ color: 0xdddddd, emissive: 0xffffff, emissiveIntensity: 0 }),
      indL: new THREE.MeshPhongMaterial({ color: 0xc87a12, emissive: 0xff9a1a, emissiveIntensity: 0 }),
      indR: new THREE.MeshPhongMaterial({ color: 0xc87a12, emissive: 0xff9a1a, emissiveIntensity: 0 }),
    };
    const lampY = beltY - 0.12;
    const headGeo = new THREE.BoxGeometry(0.34, 0.1, 0.04);
    const smallGeo = new THREE.BoxGeometry(0.12, 0.08, 0.04);
    for (const sx of [1, -1]) {
      const hl = new THREE.Mesh(headGeo, lights.head);
      hl.position.set(sx * (W / 2 - 0.26), lampY, L / 2 + 0.01);
      body.add(hl);
      const tl = new THREE.Mesh(headGeo, lights.tail);
      tl.position.set(sx * (W / 2 - 0.26), lampY + 0.02, -L / 2 - 0.01);
      body.add(tl);
      const rv = new THREE.Mesh(smallGeo, lights.reverse);
      rv.position.set(sx * (W / 2 - 0.55), lampY + 0.02, -L / 2 - 0.012);
      body.add(rv);
      const ind = sx > 0 ? lights.indR : lights.indL;
      for (const z of [L / 2 + 0.012, -L / 2 - 0.013]) {
        const m = new THREE.Mesh(smallGeo, ind);
        m.position.set(sx * (W / 2 - 0.06), lampY - (z > 0 ? 0.0 : 0.1), z);
        body.add(m);
      }
    }

    // --- Pilota ---
    let driver = null;
    if (opts.driver) {
      driver = driverFigure();
      const seatZ = b.style === "furgone" ? L / 2 - 1.25 : b.cabinShift + L * b.cabinLen * 0.08;
      driver.position.set(-W * 0.22, beltY - 0.3, seatZ);
      body.add(driver);
    }

    // --- Ruote: perno di sterzo → rotolamento (gomma, cerchio, razze) ---
    const tireGeo = new THREE.CylinderGeometry(wheelR, wheelR, wheelW, 22);
    const axleZ = L / 2 - b.axleFromEnd;
    const wheels = [];
    // ordine come la fisica: 0 ant. sin., 1 ant. des., 2 post. sin., 3 post. des.
    for (const z of [axleZ, -axleZ]) {
      for (const sx of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(sx * (W / 2 - wheelW / 2 + 0.02), wheelR, z);
        const spin = new THREE.Group();
        pivot.add(spin);
        const tire = new THREE.Mesh(tireGeo, dark);
        tire.rotation.z = Math.PI / 2;
        spin.add(tire);
        spin.add(rimFor(opts.rims, wheelR, wheelW, chrome, trim));
        tilt.add(pivot);
        wheels.push({ pivot, spin, front: z > 0, baseY: wheelR });
      }
    }

    // --- Ombra ---
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(W * 1.35, L * 1.15),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    root.add(shadow);

    for (const d of detachable) {
      d.parent = d.mesh.parent;
      d.position = d.mesh.position.clone();
      d.rotation = d.mesh.rotation.clone();
    }

    return { root, tilt, body, wheels, wipers, driver, lights, paint, plateMat, lower, lowerOriginal, model, detachable, shadow, emergency };
  }

  // Moto: telaio, serbatoio, sella, due ruote, manubrio e chi guida.
  function buildBikeMesh(model, colorHex, plateText, options) {
    const opts = Object.assign({ finish: "lucida", driver: true }, options || {});
    const b = model.body;
    const fin = FINISHES[opts.finish] || FINISHES.lucida;
    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);
    const body = new THREE.Group();
    tilt.add(body);
    const paint = new THREE.MeshPhongMaterial({ color: colorHex, shininess: fin.shininess, specular: fin.specular });
    paint.userData.base = new THREE.Color(colorHex);
    paint.userData.finish = fin;
    const dark = phong(0x141414, { shininess: 15 });
    const chrome = phong(0xb8bcc2, { shininess: 90 });
    const r = b.wheelR;
    const half = b.L / 2 - b.axleFromEnd;

    const tankGeo = new THREE.BoxGeometry(0.34, 0.24, 0.6, 3, 2, 6);
    const tank = new THREE.Mesh(tankGeo, paint);
    tank.position.set(0, 0.86, 0.18);
    body.add(tank);
    const fairing = new THREE.Mesh(taperedBox(0.42, 0.42, 0.5, 0.7, 0.6, -0.08), paint);
    fairing.position.set(0, 0.85, 0.62);
    body.add(fairing);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.7), dark);
    seat.position.set(0, 0.92, -0.38);
    body.add(seat);
    const tail = new THREE.Mesh(taperedBox(0.26, 0.16, 0.5, 0.6, 0.6, -0.1), paint);
    tail.position.set(0, 0.86, -0.82);
    body.add(tail);
    const engine = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.34, 0.5), phong(0x3a3d42, { shininess: 50 }));
    engine.position.set(0, 0.48, 0.05);
    body.add(engine);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1.3), chrome);
    frame.position.set(0, 0.6, 0);
    frame.rotation.x = -0.12;
    body.add(frame);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 10), chrome);
    pipe.rotation.x = Math.PI / 2 - 0.15;
    pipe.position.set(0.18, 0.45, -0.6);
    body.add(pipe);

    const lights = {
      head: new THREE.MeshPhongMaterial({ color: 0xfff6d8, emissive: 0xfff0b0, emissiveIntensity: 0.6 }),
      tail: new THREE.MeshPhongMaterial({ color: 0xd01010, emissive: 0x900000, emissiveIntensity: 0.5 }),
      reverse: new THREE.MeshPhongMaterial({ color: 0xdddddd }),
      indL: new THREE.MeshPhongMaterial({ color: 0xc87a12, emissive: 0xff9a1a, emissiveIntensity: 0 }),
      indR: new THREE.MeshPhongMaterial({ color: 0xc87a12, emissive: 0xff9a1a, emissiveIntensity: 0 }),
    };
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.04), lights.head);
    hl.position.set(0, 0.95, 0.88);
    body.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.04), lights.tail);
    tl.position.set(0, 0.9, -1.08);
    body.add(tl);
    for (const [sx, m] of [[-1, lights.indL], [1, lights.indR]]) {
      for (const z of [0.86, -1.05]) {
        const ind = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.04), m);
        ind.position.set(sx * 0.16, 0.88, z);
        body.add(ind);
      }
    }
    const plateMat = new THREE.MeshBasicMaterial({ map: plateTexture(plateText) });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.06), plateMat);
    plate.position.set(0, 0.72, -1.1);
    plate.rotation.y = Math.PI;
    body.add(plate);

    // ruote (la davanti sterza col manubrio)
    const tireGeo = new THREE.CylinderGeometry(r, r, b.wheelW, 22);
    const wheels = [];
    let bars = null;
    for (const z of [half, -half]) {
      const pivot = new THREE.Group();
      pivot.position.set(0, r, z);
      const spin = new THREE.Group();
      pivot.add(spin);
      const tire = new THREE.Mesh(tireGeo, dark);
      tire.rotation.z = Math.PI / 2;
      spin.add(tire);
      spin.add(rimFor(opts.rims || "5 razze", r, b.wheelW, chrome, dark));
      if (z > 0) {
        const fork = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.7, 0.05), chrome);
        fork.position.set(0, 0.32, -0.06);
        fork.rotation.x = -0.35;
        pivot.add(fork);
        bars = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.04, 0.04), dark);
        bars.position.set(0, 0.72, -0.25);
        pivot.add(bars);
      }
      tilt.add(pivot);
      wheels.push({ pivot, spin, front: z > 0, baseY: r });
    }

    let driver = null;
    if (opts.driver && window.Meshes) {
      const p = window.Meshes.person({ shirt: 0x222222, pants: 0x222222, helmet: true });
      p.root.position.set(0, -0.05, -0.25);
      p.root.rotation.x = 0.55; // chino sul serbatoio
      p.root.scale.setScalar(0.95);
      p.arms[0].rotation.x = -1.2;
      p.arms[1].rotation.x = -1.2;
      body.add(p.root);
      driver = p.root;
    }

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, b.L * 1.15),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    root.add(shadow);

    return {
      root, tilt, body, wheels, wipers: [], driver, lights, paint, plateMat,
      lower: tank, lowerOriginal: tankGeo.attributes.position.array.slice(), model, detachable: [], shadow, bike: true,
    };
  }

  // Ammacca la scocca vicino al punto d'urto (coordinate del modello).
  function dent(car, lx, lz, strength) {
    const pos = car.lower.geometry.attributes.position;
    const W = car.bike ? 0.34 : car.model.body.W;
    const L = car.bike ? 0.6 : car.model.body.L;
    const radius = 0.55 + strength * 0.5;
    const depth = Math.min(car.bike ? 0.05 : 0.16, strength * 0.035);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const d = Math.hypot(x - lx, z - lz);
      if (d > radius) continue;
      const k = depth * (1 - d / radius);
      // spinge verso il centro, senza attraversare l'abitacolo
      const nx = Math.abs(x) / (W / 2);
      const nz = Math.abs(z) / (L / 2);
      if (nx > nz) pos.setX(i, x - Math.sign(x) * k);
      else pos.setZ(i, z - Math.sign(z) * k);
      pos.setY(i, pos.getY(i) - k * 0.3);
    }
    pos.needsUpdate = true;
    car.lower.geometry.computeVertexNormals();
  }

  function repair(car) {
    const pos = car.lower.geometry.attributes.position;
    pos.array.set(car.lowerOriginal);
    pos.needsUpdate = true;
    car.lower.geometry.computeVertexNormals();
    // pezzi staccati: tornano al loro posto
    for (const d of car.detachable) {
      if (d.mesh.parent !== d.parent) {
        if (d.mesh.parent) d.mesh.parent.remove(d.mesh);
        d.parent.add(d.mesh);
        d.mesh.position.copy(d.position);
        d.mesh.rotation.copy(d.rotation);
        d.mesh.scale.setScalar(1);
      }
    }
  }

  // Stacca il pezzo più vicino al punto d'urto; restituisce il pezzo o null.
  function detachNear(car, lx, lz) {
    const W = car.model.body.W / 2;
    const L = car.model.body.L / 2;
    let best = null;
    let bestD = Infinity;
    for (const d of car.detachable) {
      if (d.mesh.parent !== d.parent) continue;
      const dx = d.where[0] * W - lx;
      const dz = d.where[1] * L - lz;
      const dist = Math.hypot(dx, dz);
      if (dist < bestD) {
        bestD = dist;
        best = d;
      }
    }
    return best && bestD < 1.6 ? best : null;
  }

  function createCar3DLayer(originLng, originLat) {
    const originMerc = mapboxgl.MercatorCoordinate.fromLngLat([originLng, originLat], 0);
    const metersToMerc = originMerc.meterInMercatorCoordinateUnits();

    // Stato aggiornato ogni frame da fuori (vedi attach().update).
    // pose = centro della scena (l'auto, o chi va a piedi); carPose = l'auto.
    const pose = { x: 0, y: 0, headingRad: 0, visible: true };
    const carPose = { x: 0, y: 0, headingRad: 0, follow: true };
    const state = {
      steer: 0,
      wheelSpinRate: 0, // rad/s
      pitch: 0,
      roll: 0,
      brake: false,
      reverse: false,
      indicator: 0, // -1 sinistra, 1 destra, 2 emergenza
      night: false,
      tilt: 0, // rad, ribaltamento (+ = lato destro in alto) o piega della moto
      tiltPivot: true, // ruota attorno al bordo (auto) o al centro (moto)
      heave: 0, // m, sobbalzo della cassa
      wipers: false,
      siren: false,
      flat: [false, false, false, false],
      dirt: 0, // 0..1
      shade: 1, // 1 al sole, meno all'ombra dei palazzi
      sunDir: [80, 120, 60],
    };
    const config = { modelId: "utilitaria", color: "#c8161b", plate: "TC 001 AB", finish: "lucida", rims: "3 razze", livery: null, emergency: false };
    const updaters = []; // altri oggetti nella stessa scena (traffico, pedoni, semafori)
    const loose = []; // pezzi staccati a terra
    let wiperT = 0;
    let lastDirt = -1;

    const layer = {
      id: "car-3d",
      type: "custom",
      renderingMode: "3d",

      onAdd(map, gl) {
        this.camera = new THREE.Camera();
        this.scene = new THREE.Scene();
        const sun = new THREE.DirectionalLight(0xffffff, 1.0);
        sun.position.set(80, 120, 60);
        this.scene.add(sun);
        const fill = new THREE.DirectionalLight(0xffffff, 0.45);
        fill.position.set(-80, 60, -60);
        this.scene.add(fill);
        this.ambient = new THREE.AmbientLight(0xffffff, 0.35);
        this.scene.add(this.ambient);
        this.sun = sun;
        this.sunBase = 1.0;

        this.rebuild();
        if (window.Effects3D) this.effects = window.Effects3D.create(this.scene);

        this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
        this.renderer.autoClear = false;
        this.map = map;
        this.lastT = performance.now();
      },

      rebuild() {
        if (this.car) this.scene.remove(this.car.root);
        this.car = buildCarMesh(config.modelId, config.color, config.plate, config);
        this.scene.add(this.car.root);
        lastDirt = -1;
      },

      render(gl, matrix) {
        const now = performance.now();
        const dt = Math.min(0.05, (now - this.lastT) / 1000);
        this.lastT = now;
        if (carPose.follow) {
          pose.x = carPose.x;
          pose.y = carPose.y;
        }

        const tx = originMerc.x + pose.x * metersToMerc;
        const ty = originMerc.y - pose.y * metersToMerc; // Mercator: y cresce verso sud
        const rotationX = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(1, 0, 0), Math.PI / 2);
        const m = new THREE.Matrix4().fromArray(matrix);
        const l = new THREE.Matrix4()
          .makeTranslation(tx, ty, originMerc.z)
          .scale(new THREE.Vector3(metersToMerc, metersToMerc, metersToMerc));
        l.multiply(rotationX);

        const c = this.car;
        c.root.position.set(carPose.x - pose.x, 0, carPose.y - pose.y);
        c.root.rotation.set(0, carPose.headingRad, 0);
        c.root.visible = pose.visible;
        // ribaltamento / piega della moto
        const th = state.tilt;
        c.tilt.rotation.z = th;
        if (state.tiltPivot && th !== 0) {
          const W = c.model.body.W;
          const H = c.model.body.roofY;
          // il punto più basso della sezione resta a terra
          const cs = Math.cos(th);
          const sn = Math.sin(th);
          let minY = Infinity;
          for (const [x, y] of [[-W / 2, 0], [W / 2, 0], [-W / 2, H], [W / 2, H]]) minY = Math.min(minY, x * sn + y * cs);
          c.tilt.position.set(-Math.sign(th) * (W / 2) * Math.min(1, Math.abs(th) / (Math.PI / 2)) * 0.8, -minY, 0);
        } else {
          c.tilt.position.set(0, 0, 0);
        }
        // sospensioni
        c.body.rotation.x += (state.pitch - c.body.rotation.x) * Math.min(1, 8 * dt);
        c.body.rotation.z += (state.roll - c.body.rotation.z) * Math.min(1, 8 * dt);
        c.body.position.y = -Math.abs(c.body.rotation.x) * 0.4 + state.heave;
        // ruote (gomma a terra: il cerchio scende)
        c.wheels.forEach((w, i) => {
          w.spin.rotation.x += state.wheelSpinRate * dt;
          if (w.front) w.pivot.rotation.y = state.steer; // + = verso destra
          w.pivot.position.y = w.baseY - (state.flat[i] ? w.baseY * 0.22 : 0);
        });
        // tergicristalli
        if (state.wipers || wiperT % Math.PI > 0.05) {
          wiperT += dt * 4.2;
          const a = 0.08 + 1.3 * Math.abs(Math.sin(wiperT / 2));
          for (const wp of c.wipers) wp.rotation.y = a;
        }
        // sporco: colore che va verso la polvere e lucido che cala
        if (Math.abs(state.dirt - lastDirt) > 0.02) {
          lastDirt = state.dirt;
          const base = c.paint.userData.base;
          const dust = new THREE.Color(0x8a7a62);
          c.paint.color.copy(base).lerp(dust, state.dirt * 0.6);
          c.paint.shininess = c.paint.userData.finish.shininess * (1 - 0.85 * state.dirt);
        }
        // luci
        const blink = Math.floor(now / 380) % 2 === 0;
        c.lights.tail.emissiveIntensity = state.brake ? 2.2 : state.night ? 0.9 : 0.4;
        c.lights.head.emissiveIntensity = state.night ? 2.5 : 0.6;
        c.lights.reverse.emissiveIntensity = state.reverse ? 1.8 : 0;
        const ind = state.indicator;
        c.lights.indL.emissiveIntensity = blink && (ind === -1 || ind === 2) ? 2.5 : 0;
        c.lights.indR.emissiveIntensity = blink && (ind === 1 || ind === 2) ? 2.5 : 0;
        if (c.emergency) {
          const ph = Math.floor(now / 160) % 2;
          c.emergency[0].emissiveIntensity = state.siren && ph ? 3 : 0;
          c.emergency[1].emissiveIntensity = state.siren && !ph ? 3 : 0;
        }
        // ombra dei palazzi: il sole sull'auto cala
        this.sun.intensity += (this.sunBase * state.shade - this.sun.intensity) * Math.min(1, 4 * dt);
        this.sun.position.set(state.sunDir[0], state.sunDir[1], state.sunDir[2]);

        // pezzi staccati: cadono, strisciano e restano a terra
        for (const p of loose) {
          if (!p.resting) {
            p.vh -= 9.81 * dt;
            p.h += p.vh * dt;
            p.wx += p.vx * dt;
            p.wy += p.vy * dt;
            p.mesh.rotation.x += p.spin * dt;
            p.mesh.rotation.z += p.spin * 0.6 * dt;
            if (p.h <= 0.04) {
              p.h = 0.04;
              p.vh = Math.abs(p.vh) > 1.5 ? -p.vh * 0.3 : 0;
              p.vx *= 0.6;
              p.vy *= 0.6;
              p.spin *= 0.5;
              if (Math.hypot(p.vx, p.vy) < 0.2 && p.vh === 0) {
                p.resting = true;
                p.mesh.rotation.x = Math.round(p.mesh.rotation.x / Math.PI) * Math.PI;
              }
            }
          }
          p.mesh.position.set(p.wx - pose.x, p.h, p.wy - pose.y);
        }

        if (this.effects) this.effects.update(dt, pose);
        for (const fn of updaters) fn(dt, pose);

        this.camera.projectionMatrix = m.multiply(l);
        this.renderer.resetState();
        this.renderer.render(this.scene, this.camera);
        this.map.triggerRepaint();
      },
    };

    return { layer, pose, carPose, state, config, updaters, loose };
  }

  window.Car3D = {
    buildCarMesh,
    dentMesh: dent,
    FINISHES,
    RIMS: ["3 razze", "5 razze", "multirazze", "pieni"],
    attach(map, originLng, originLat) {
      const { layer, pose, carPose, state, config, updaters, loose } = createCar3DLayer(originLng, originLat);
      map.addLayer(layer);
      return {
        state,
        // posizione dell'auto (e, se nessuno va a piedi, centro della scena)
        update(xMeters, yMeters, headingDeg) {
          carPose.x = xMeters;
          carPose.y = yMeters;
          carPose.headingRad = (headingDeg * Math.PI) / 180;
        },
        // centro della scena su chi va a piedi (null = di nuovo sull'auto)
        setViewCenter(xy) {
          if (xy) {
            carPose.follow = false;
            pose.x = xy[0];
            pose.y = xy[1];
          } else {
            carPose.follow = true;
          }
        },
        setVisible(visible) {
          pose.visible = visible;
        },
        setLook(look) {
          Object.assign(config, { emergency: false, livery: null, finish: "lucida", rims: "3 razze" }, look);
          if (layer.car) layer.rebuild();
        },
        setNight(night) {
          state.night = night;
          if (layer.ambient) layer.ambient.intensity = night ? 0.18 : 0.35;
          if (layer.sun) layer.sunBase = night ? 0.35 : 1.0;
        },
        // punto d'urto in coordinate del modello (x destra, z avanti)
        dent(lx, lz, strength) {
          if (layer.car) dent(layer.car, lx, lz, strength);
        },
        repair() {
          if (layer.car) repair(layer.car);
          for (const p of loose.splice(0)) if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
        },
        // Stacca un pezzo vicino al punto d'urto e lo lancia (vx, vy del mondo).
        // Restituisce il nome del pezzo o null.
        detach(lx, lz, vx, vy) {
          const c = layer.car;
          if (!c || !layer.scene) return null;
          const d = detachNear(c, lx, lz);
          if (!d) return null;
          const wp = new THREE.Vector3();
          d.mesh.getWorldPosition(wp);
          d.parent.remove(d.mesh);
          d.mesh.rotation.set(0, carPose.headingRad, 0);
          layer.scene.add(d.mesh);
          loose.push({
            mesh: d.mesh, wx: wp.x + pose.x, wy: wp.z + pose.y, h: Math.max(0.2, wp.y),
            vx: vx * 0.7 + (Math.random() - 0.5) * 3, vy: vy * 0.7 + (Math.random() - 0.5) * 3,
            vh: 1.5 + Math.random() * 2, spin: (Math.random() - 0.5) * 12, resting: false,
          });
          if (loose.length > 30) {
            const old = loose.shift();
            if (old.mesh.parent) old.mesh.parent.remove(old.mesh);
          }
          return d.name;
        },
        effects() {
          return layer.effects || null;
        },
        // Scena condivisa: x = est, y = alto, z = nord, centrata su pose.
        // fn(dt, pose) a ogni disegno: va messo a (mondo − pose).
        scene() {
          return layer.scene;
        },
        addUpdater(fn) {
          updaters.push(fn);
        },
        parts() {
          return layer.car;
        },
      };
    },
  };
})();
