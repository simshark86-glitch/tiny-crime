// ============================================================================
// AUTO 3D — modello Three.js dentro la scena di Mapbox (layer custom che
// condivide il contesto WebGL), così ha profondità vera rispetto ai palazzi.
// Tre auto (cars.js), ruote che girano e sterzano, carrozzeria sulle
// sospensioni, luci (fari, stop, retromarcia, frecce), targa, ombra,
// ammaccature negli urti. Fumo e scintille sono in effects3d.js, l'abitacolo
// della prima persona in cockpit.js.
// Assi del modello: x = destra dell'auto, y = alto, z = avanti (metri).
// ============================================================================

(function () {
  const PAINT_SHININESS = 110;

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

  function buildCarMesh(modelId, colorHex, plateText) {
    const model = window.CarModels.CAR_MODELS[modelId] || window.CarModels.CAR_MODELS.utilitaria;
    const b = model.body;
    const { L, W, sillY, beltY, roofY, wheelR, wheelW } = b;

    const root = new THREE.Group(); // segue l'auto, non le sospensioni
    const body = new THREE.Group(); // tutto ciò che sta sulle sospensioni
    root.add(body);

    const paint = new THREE.MeshPhongMaterial({ color: colorHex, shininess: PAINT_SHININESS, specular: 0x777777 });
    const dark = phong(0x141414, { shininess: 15 });
    const trim = phong(0x2a2a2a);
    const glass = phong(0x1c2833, { shininess: 140, specular: 0xaaccee });
    const chrome = phong(0xb8bcc2, { shininess: 90 });

    // --- Scocca bassa, con tanti vertici per le ammaccature ---
    const lowerGeo = new THREE.BoxGeometry(W, beltY - sillY, L, 6, 3, 16);
    const lower = new THREE.Mesh(lowerGeo, paint);
    lower.position.y = (sillY + beltY) / 2;
    body.add(lower);
    const lowerOriginal = lowerGeo.attributes.position.array.slice();

    // --- Parte alta secondo il tipo ---
    const cabinH = roofY - beltY - 0.04;
    if (b.style === "furgone") {
      // vano di carico in tinta, cabina davanti con parabrezza inclinato
      const box = new THREE.Mesh(taperedBox(W * 0.97, cabinH, L * b.cabinLen, 1, 1, 0), paint);
      box.position.set(0, beltY + cabinH / 2, b.cabinShift);
      body.add(box);
      const ws = new THREE.Mesh(taperedBox(W * 0.975, cabinH * 0.92, L * 0.26, 0.97, 0.55, -0.25), glass);
      ws.position.set(0, beltY + cabinH * 0.46 + 0.01, L / 2 - L * 0.13 - 0.12);
      body.add(ws);
    } else {
      const coupe = b.style === "coupe";
      const cabin = new THREE.Mesh(
        taperedBox(W * 0.9, cabinH, L * b.cabinLen, coupe ? 0.8 : 0.84, coupe ? 0.5 : 0.62, coupe ? -0.2 : -0.12),
        glass
      );
      cabin.position.set(0, beltY + cabinH / 2, b.cabinShift);
      body.add(cabin);
      const roofLen = L * b.cabinLen * (coupe ? 0.46 : 0.58);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9 * (coupe ? 0.78 : 0.82), 0.05, roofLen), paint);
      roof.position.set(0, roofY - 0.025, b.cabinShift + (coupe ? -0.2 : -0.12));
      body.add(roof);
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
    }

    // --- Dettagli ---
    const bumperGeo = new THREE.BoxGeometry(W * 0.98, 0.16, 0.12);
    for (const s of [1, -1]) {
      const bumper = new THREE.Mesh(bumperGeo, trim);
      bumper.position.set(0, sillY + 0.1, s * (L / 2 + 0.02));
      body.add(bumper);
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
      // specchietti
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.07), paint);
      const mz = b.style === "furgone" ? L / 2 - L * 0.24 : b.cabinShift + L * b.cabinLen * 0.36;
      mirror.position.set(sx * (W / 2 + 0.08), beltY + 0.1, mz);
      body.add(mirror);
      const mGlass = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.07, 0.01), chrome);
      mGlass.position.set(sx * (W / 2 + 0.08), beltY + 0.1, mz - 0.04);
      body.add(mGlass);
    }
    // tergicristalli
    const wz = b.style === "furgone" ? L / 2 - 0.42 : b.cabinShift + L * b.cabinLen * 0.5 - 0.02;
    for (const sx of [0.22, -0.22]) {
      const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.015, 0.02), dark);
      wiper.position.set(sx * W, beltY + 0.015, wz);
      wiper.rotation.y = 0.12;
      body.add(wiper);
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

    // --- Ruote: perno di sterzo → rotolamento (gomma, cerchio, razze) ---
    const tireGeo = new THREE.CylinderGeometry(wheelR, wheelR, wheelW, 22);
    const rimGeo = new THREE.CylinderGeometry(wheelR * 0.62, wheelR * 0.62, wheelW + 0.01, 18);
    const spokeGeo = new THREE.BoxGeometry(wheelW + 0.02, wheelR * 1.1, 0.05);
    const axleZ = L / 2 - b.axleFromEnd;
    const wheels = [];
    for (const sx of [1, -1]) {
      for (const z of [axleZ, -axleZ]) {
        const pivot = new THREE.Group();
        pivot.position.set(sx * (W / 2 - wheelW / 2 + 0.02), wheelR, z);
        const spin = new THREE.Group();
        pivot.add(spin);
        const tire = new THREE.Mesh(tireGeo, dark);
        tire.rotation.z = Math.PI / 2;
        spin.add(tire);
        const rim = new THREE.Mesh(rimGeo, chrome);
        rim.rotation.z = Math.PI / 2;
        spin.add(rim);
        for (let k = 0; k < 3; k++) {
          const spoke = new THREE.Mesh(spokeGeo, trim);
          spoke.rotation.x = (k * Math.PI) / 3;
          spin.add(spoke);
        }
        root.add(pivot);
        wheels.push({ pivot, spin, front: z > 0 });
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

    return { root, body, wheels, lights, paint, plateMat, lower, lowerOriginal, model };
  }

  // Ammacca la scocca vicino al punto d'urto (coordinate del modello).
  function dent(car, lx, lz, strength) {
    const pos = car.lower.geometry.attributes.position;
    const W = car.model.body.W;
    const L = car.model.body.L;
    const radius = 0.55 + strength * 0.5;
    const depth = Math.min(0.16, strength * 0.035);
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
  }

  function createCar3DLayer(originLng, originLat) {
    const originMerc = mapboxgl.MercatorCoordinate.fromLngLat([originLng, originLat], 0);
    const metersToMerc = originMerc.meterInMercatorCoordinateUnits();

    // Stato aggiornato ogni frame da fuori (vedi attach().update)
    const pose = { x: 0, y: 0, headingRad: 0, visible: true };
    const state = {
      steer: 0,
      wheelSpinRate: 0, // rad/s
      pitch: 0,
      roll: 0,
      brake: false,
      reverse: false,
      indicator: 0, // -1 sinistra, 1 destra, 2 emergenza
      night: false,
    };
    const config = { modelId: "utilitaria", color: "#c8161b", plate: "TC 001 AB" };
    const updaters = []; // altri oggetti nella stessa scena (traffico, pedoni, semafori)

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

        this.rebuild();
        if (window.Effects3D) this.effects = window.Effects3D.create(this.scene);

        this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
        this.renderer.autoClear = false;
        this.map = map;
        this.lastT = performance.now();
      },

      rebuild() {
        if (this.car) this.scene.remove(this.car.root);
        this.car = buildCarMesh(config.modelId, config.color, config.plate);
        this.scene.add(this.car.root);
      },

      render(gl, matrix) {
        const now = performance.now();
        const dt = Math.min(0.05, (now - this.lastT) / 1000);
        this.lastT = now;

        const tx = originMerc.x + pose.x * metersToMerc;
        const ty = originMerc.y - pose.y * metersToMerc; // Mercator: y cresce verso sud
        const rotationX = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(1, 0, 0), Math.PI / 2);
        const m = new THREE.Matrix4().fromArray(matrix);
        const l = new THREE.Matrix4()
          .makeTranslation(tx, ty, originMerc.z)
          .scale(new THREE.Vector3(metersToMerc, metersToMerc, metersToMerc));
        l.multiply(rotationX);

        const c = this.car;
        c.root.rotation.set(0, pose.headingRad, 0);
        c.root.visible = pose.visible;
        // sospensioni
        c.body.rotation.x += (state.pitch - c.body.rotation.x) * Math.min(1, 8 * dt);
        c.body.rotation.z += (state.roll - c.body.rotation.z) * Math.min(1, 8 * dt);
        c.body.position.y = -Math.abs(c.body.rotation.x) * 0.4;
        // ruote
        for (const w of c.wheels) {
          w.spin.rotation.x += state.wheelSpinRate * dt;
          if (w.front) w.pivot.rotation.y = state.steer; // + = verso destra
        }
        // luci
        const blink = Math.floor(now / 380) % 2 === 0;
        c.lights.tail.emissiveIntensity = state.brake ? 2.2 : state.night ? 0.9 : 0.4;
        c.lights.head.emissiveIntensity = state.night ? 2.5 : 0.6;
        c.lights.reverse.emissiveIntensity = state.reverse ? 1.8 : 0;
        const ind = state.indicator;
        c.lights.indL.emissiveIntensity = blink && (ind === -1 || ind === 2) ? 2.5 : 0;
        c.lights.indR.emissiveIntensity = blink && (ind === 1 || ind === 2) ? 2.5 : 0;

        if (this.effects) this.effects.update(dt, pose);
        for (const fn of updaters) fn(dt, pose);

        this.camera.projectionMatrix = m.multiply(l);
        this.renderer.resetState();
        this.renderer.render(this.scene, this.camera);
        this.map.triggerRepaint();
      },
    };

    return { layer, pose, state, config, updaters };
  }

  window.Car3D = {
    buildCarMesh,
    attach(map, originLng, originLat) {
      const { layer, pose, state, config, updaters } = createCar3DLayer(originLng, originLat);
      map.addLayer(layer);
      return {
        state,
        update(xMeters, yMeters, headingDeg) {
          pose.x = xMeters;
          pose.y = yMeters;
          pose.headingRad = (headingDeg * Math.PI) / 180;
        },
        setVisible(visible) {
          pose.visible = visible;
        },
        setLook(look) {
          Object.assign(config, look);
          if (layer.car) layer.rebuild();
        },
        setNight(night) {
          state.night = night;
          if (layer.ambient) layer.ambient.intensity = night ? 0.18 : 0.35;
          if (layer.sun) layer.sun.intensity = night ? 0.35 : 1.0;
        },
        // punto d'urto in coordinate del modello (x destra, z avanti)
        dent(lx, lz, strength) {
          if (layer.car) dent(layer.car, lx, lz, strength);
        },
        repair() {
          if (layer.car) repair(layer.car);
        },
        effects() {
          return layer.effects || null;
        },
        // Scena condivisa: x = est, y = alto, z = nord, centrata sull'auto.
        // fn(dt, pose) a ogni disegno: va messo a (mondo − pose).
        scene() {
          return layer.scene;
        },
        addUpdater(fn) {
          updaters.push(fn);
        },
      };
    },
  };
})();
