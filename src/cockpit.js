// ============================================================================
// ABITACOLO — la prima persona vista dal posto di guida (guida a sinistra):
// cruscotto, volante che gira con lo sterzo, strumenti con lancette vere
// (velocità e giri), montanti del parabrezza, specchietto e cofano.
//
// Mapbox non porta la telecamera sotto ~4,45 m (misurato) e ha un campo
// visivo stretto: l'abitacolo si disegna quindi in un livello sopra la
// mappa, solidale con chi guida, con l'orizzonte calcolato per coincidere
// con quello della mappa. Assi: x = destra, y = alto, z = avanti (metri).
// ============================================================================

(function () {
  function dialTexture() {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 200;
    return { canvas: c, ctx: c.getContext("2d"), texture: new THREE.CanvasTexture(c) };
  }

  function drawDial(g, cx, cy, r, value, max, label, ticks, red) {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fillStyle = "#0b0c0e";
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = "#3c3f45";
    g.stroke();
    const a0 = Math.PI * 0.75;
    const span = Math.PI * 1.5;
    for (let i = 0; i <= ticks; i++) {
      const a = a0 + (span * i) / ticks;
      const isRed = red !== undefined && i / ticks >= red;
      g.strokeStyle = isRed ? "#e0302a" : "#e8e8e8";
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
      g.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
      g.stroke();
    }
    g.fillStyle = "#cfd2d6";
    g.font = "bold 18px Arial";
    g.textAlign = "center";
    g.fillText(label, cx, cy + r * 0.55);
    const a = a0 + span * Math.max(0, Math.min(1, value / max));
    g.strokeStyle = "#ff4a2a";
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82);
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, 8, 0, Math.PI * 2);
    g.fillStyle = "#cfd2d6";
    g.fill();
  }

  function build(model, colorHex) {
    const b = model.body;
    const { W, beltY, roofY } = b;
    const group = new THREE.Group();
    const dark = new THREE.MeshPhongMaterial({ color: 0x1a1b1e, shininess: 10 });
    const darker = new THREE.MeshPhongMaterial({ color: 0x0e0f11, shininess: 5 });
    const paint = new THREE.MeshPhongMaterial({ color: colorHex, shininess: 120, specular: 0x999999, side: THREE.DoubleSide });

    // Base del parabrezza e muso, secondo il modello
    const zWind = b.style === "furgone" ? b.L / 2 - 0.55 : b.cabinShift + (b.L * b.cabinLen) / 2;
    const zNose = b.L / 2;

    // Cofano bombato
    const length = Math.max(0.3, zNose - zWind);
    const hoodGeo = new THREE.PlaneGeometry(W, length, 24, 10);
    hoodGeo.rotateX(-Math.PI / 2);
    const hp = hoodGeo.attributes.position;
    for (let i = 0; i < hp.count; i++) {
      const x = hp.getX(i);
      const t = 0.5 - hp.getZ(i) / length;
      const nx = (2 * x) / W;
      hp.setX(i, x * (1 - 0.1 * t));
      hp.setY(i, beltY + 0.045 * (1 - nx * nx) - 0.08 * t * t);
      hp.setZ(i, zWind + t * length);
    }
    hoodGeo.computeVertexNormals();
    group.add(new THREE.Mesh(hoodGeo, paint));

    // Cruscotto
    const dashDepth = 0.4;
    const dash = new THREE.Mesh(new THREE.BoxGeometry(W * 0.96, 0.22, dashDepth), dark);
    dash.position.set(0, beltY - 0.05, zWind - dashDepth / 2 + 0.05); // dietro: zWind − 0,35
    group.add(dash);
    // Palpebra degli strumenti davanti a chi guida
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.035, 0.12), darker);
    visor.position.set(-0.36, beltY + 0.1, zWind - 0.36);
    group.add(visor);

    // Strumenti
    const dial = dialTexture();
    const dialPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.38, 0.15),
      new THREE.MeshBasicMaterial({ map: dial.texture })
    );
    dialPlane.position.set(-0.36, beltY + 0.02, zWind - 0.36);
    dialPlane.rotation.x = 0.35; // inclinato verso l'alto, verso gli occhi
    dialPlane.rotation.y = Math.PI; // guarda verso chi guida
    group.add(dialPlane);

    // Volante
    const wheel = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.024, 10, 40), new THREE.MeshPhongMaterial({ color: 0x2c2d31, shininess: 40 }));
    wheel.add(rim);
    for (const a of [Math.PI / 2, Math.PI * 1.2, -Math.PI * 0.2]) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 0.02), dark);
      spoke.position.set(Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0);
      spoke.rotation.z = a;
      wheel.add(spoke);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 16), dark);
    hub.rotation.x = Math.PI / 2;
    wheel.add(hub);
    const wheelMount = new THREE.Group();
    wheelMount.position.set(-0.36, beltY + 0.06, zWind - 0.62);
    wheelMount.rotation.x = -0.45; // inclinato verso chi guida
    wheelMount.add(wheel);
    group.add(wheelMount);

    // Montanti del parabrezza e bordo del tetto
    const pillarLen = Math.hypot(roofY - beltY, 0.7);
    for (const sx of [1, -1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, pillarLen, 0.08), darker);
      pillar.position.set(sx * W * 0.45, (beltY + roofY) / 2, zWind - 0.35);
      pillar.rotation.x = -Math.atan2(0.7, roofY - beltY); // sale verso chi guida
      pillar.rotation.z = sx * 0.08;
      group.add(pillar);
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(W, 0.04, 0.12), darker);
    header.position.set(0, roofY - 0.02, zWind - 0.72);
    group.add(header);
    // Specchietto interno
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.03), darker);
    mirror.position.set(0.02, roofY - 0.16, zWind - 0.66);
    group.add(mirror);

    return { group, wheel, dial, eye: new THREE.Vector3(-0.36, beltY + 0.42, zWind - 1.15) };
  }

  function create() {
    const canvas = document.createElement("canvas");
    canvas.id = "hood-canvas";
    canvas.style.display = "none";
    document.body.appendChild(canvas);

    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(30, 120, 90);
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, 0.35);
    fill.position.set(-60, 40, -40);
    scene.add(fill);
    const ambient = new THREE.AmbientLight(0xffffff, 0.4);
    scene.add(ambient);

    let parts = null;
    const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 60);
    const FOV_SCALE = 1.4; // campo visivo dell'abitacolo rispetto a quello della mappa
    let lastW = 0;
    let lastH = 0;
    let dialAge = 1;

    function setLook(modelId, colorHex) {
      if (parts) scene.remove(parts.group);
      const model = window.CarModels.CAR_MODELS[modelId] || window.CarModels.CAR_MODELS.utilitaria;
      parts = build(model, colorHex);
      scene.add(parts.group);
    }
    setLook("utilitaria", "#c8161b");

    return {
      setLook,
      setVisible(visible) {
        canvas.style.display = visible ? "block" : "none";
      },
      setNight(night) {
        sun.intensity = night ? 0.3 : 0.9;
        ambient.intensity = night ? 0.2 : 0.4;
      },
      // mapFovYDeg: campo visivo verticale della mappa; mapDownDeg: quanto la
      // telecamera della mappa guarda in basso rispetto all'orizzonte.
      // car: CarPhysics, per volante e lancette.
      render(mapFovYDeg, mapDownDeg, car, dt) {
        if (canvas.style.display === "none") return;
        const w = window.innerWidth;
        const h = window.innerHeight;
        if (w !== lastW || h !== lastH) {
          renderer.setSize(w, h, false);
          lastW = w;
          lastH = h;
        }
        if (car) {
          // il volante gira circa 14 volte l'angolo delle ruote
          parts.wheel.rotation.z = car.steer * 14; // a destra = orario per chi guida
          dialAge += dt || 0;
          if (dialAge > 0.06) {
            dialAge = 0;
            const g = parts.dial.ctx;
            g.clearRect(0, 0, 512, 200);
            g.fillStyle = "#16171a";
            g.fillRect(0, 0, 512, 200);
            drawDial(g, 130, 100, 88, car.speedKmh, 240, "km/h", 12);
            drawDial(g, 382, 100, 88, car.rpm, 8000, "giri ×1000", 8, 0.85);
            g.fillStyle = "#ffffff";
            g.font = "bold 30px Arial";
            g.textAlign = "center";
            g.fillText(car.gear === 0 ? "R" : String(car.gear), 256, 112);
            parts.dial.texture.needsUpdate = true;
          }
        }
        const rad = Math.PI / 180;
        const fov = mapFovYDeg * FOV_SCALE;
        // Inclinazione scelta perché l'orizzonte cada alla stessa altezza
        // dello schermo in cui cade quello della mappa.
        const down = Math.atan(
          (Math.tan(mapDownDeg * rad) * Math.tan((fov / 2) * rad)) / Math.tan((mapFovYDeg / 2) * rad)
        );
        camera.aspect = w / h;
        camera.fov = fov;
        camera.updateProjectionMatrix();
        const eye = parts.eye;
        camera.position.copy(eye);
        camera.lookAt(eye.x, eye.y - Math.sin(down), eye.z + Math.cos(down));
        renderer.render(scene, camera);
      },
    };
  }

  window.Cockpit = { create };
})();
