// ============================================================================
// ABITACOLO — la prima persona vista dal posto di guida (guida a sinistra):
// cruscotto, volante che gira con lo sterzo, strumenti con lancette vere
// (velocità e giri, illuminati col buio, con lancette smorzate e spie di
// cambiata), montanti del parabrezza, specchietto interno con un riflesso
// finto della strada dietro, bocchette, schermo con ora e marcia, cofano,
// mani sul volante (la destra va sulla leva quando si cambia),
// tergicristalli che spazzano le gocce di pioggia, spie (freno a mano, ABS,
// controllo di trazione) e crepe nel parabrezza dopo un urto frontale.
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

  function drawDial(g, cx, cy, r, value, max, label, ticks, red, night) {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fillStyle = night ? "#050608" : "#0b0c0e";
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = night ? "#ff8a2a" : "#3c3f45";
    g.shadowColor = night ? "rgba(255,150,60,0.9)" : "transparent";
    g.shadowBlur = night ? 8 : 0;
    g.stroke();
    const a0 = Math.PI * 0.75;
    const span = Math.PI * 1.5;
    for (let i = 0; i <= ticks; i++) {
      const a = a0 + (span * i) / ticks;
      const isRed = red !== undefined && i / ticks >= red;
      g.strokeStyle = isRed ? "#e0302a" : night ? "#ffb066" : "#e8e8e8";
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
      g.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
      g.stroke();
    }
    g.fillStyle = night ? "#ffc58a" : "#cfd2d6";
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
    g.shadowBlur = 0;
  }

  // Spia di una freccia: triangolo verde acceso, grigio scuro spento.
  function drawArrow(g, x, y, dir, on) {
    g.fillStyle = on ? "#3fdc5a" : "#26282d";
    g.beginPath();
    g.moveTo(x + dir * 12, y);
    g.lineTo(x, y - 9);
    g.lineTo(x, y - 4);
    g.lineTo(x - dir * 10, y - 4);
    g.lineTo(x - dir * 10, y + 4);
    g.lineTo(x, y + 4);
    g.lineTo(x, y + 9);
    g.closePath();
    g.fill();
  }
  // Spia delle luci anabbaglianti: faro a D (bombato a destra) con tre
  // raggi che escono a sinistra inclinati verso il basso.
  function drawBeam(g, x, y, on) {
    const c = on ? "#3fdc5a" : "#26282d";
    g.fillStyle = c;
    g.strokeStyle = c;
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(x - 2, y, 7, -Math.PI / 2, Math.PI / 2);
    g.closePath();
    g.fill();
    for (let i = -1; i <= 1; i++) {
      g.beginPath();
      g.moveTo(x - 5, y + i * 4.5);
      g.lineTo(x - 14, y + i * 4.5 + 3);
      g.stroke();
    }
  }

  // Lamelle delle bocchette dell'aria (una texture per tutte).
  let ventTex = null;
  function ventTexture() {
    if (ventTex) return ventTex;
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 32;
    const g = c.getContext("2d");
    g.fillStyle = "#0a0b0d";
    g.fillRect(0, 0, 64, 32);
    g.fillStyle = "#2c2e33";
    for (let y = 4; y < 30; y += 6) g.fillRect(3, y, 58, 3);
    g.strokeStyle = "#55585e";
    g.lineWidth = 2;
    g.strokeRect(1, 1, 62, 30);
    ventTex = new THREE.CanvasTexture(c);
    return ventTex;
  }

  // Riflesso finto nello specchietto interno: cielo, lunotto e strada che si
  // allontana, con le strisce che scorrono secondo la strada fatta.
  function drawRear(g, w, h, dist, night) {
    const horizon = h * 0.5;
    const sky = g.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, night ? "#05070d" : "#8fb6d9");
    sky.addColorStop(1, night ? "#1a1f2b" : "#d6e4ef");
    g.fillStyle = sky;
    g.fillRect(0, 0, w, horizon);
    g.fillStyle = night ? "#121317" : "#5d6066";
    g.fillRect(0, horizon, w, h - horizon);
    // palazzi lontani ai lati
    g.fillStyle = night ? "#0c0d11" : "#9aa0a8";
    for (let i = 0; i < 8; i++) {
      const bx = i < 4 ? i * 18 : w - (i - 3) * 18;
      const bh = 8 + ((i * 37) % 17);
      g.fillRect(bx, horizon - bh, 16, bh);
    }
    // strada che converge al centro (vista dietro: specchiata)
    const vx = w / 2;
    g.fillStyle = night ? "#1d1e22" : "#3e4046";
    g.beginPath();
    g.moveTo(vx - 6, horizon);
    g.lineTo(vx + 6, horizon);
    g.lineTo(w * 0.95, h);
    g.lineTo(w * 0.05, h);
    g.closePath();
    g.fill();
    // strisce di mezzeria: si allontanano mentre si va avanti
    g.fillStyle = night ? "#8a8a80" : "#e8e8e0";
    for (let k = 0; k < 6; k++) {
      const f = (((dist / 6) % 1) + 1) % 1;
      const t = ((k - f + 6) / 6) % 1; // 0 all'orizzonte … 1 vicino; andando avanti si allontanano
      const t2 = Math.min(1, t + 0.06);
      const y1 = horizon + (h - horizon) * t * t;
      const y2 = horizon + (h - horizon) * t2 * t2;
      const hw1 = 0.5 + t * 3;
      const hw2 = 0.5 + t2 * 3;
      g.beginPath();
      g.moveTo(vx - hw1, y1);
      g.lineTo(vx + hw1, y1);
      g.lineTo(vx + hw2, y2);
      g.lineTo(vx - hw2, y2);
      g.closePath();
      g.fill();
    }
    // cornice del lunotto e poggiatesta dei sedili dietro
    g.strokeStyle = "#0b0c0e";
    g.lineWidth = 10;
    g.strokeRect(0, 0, w, h);
    g.fillStyle = "#16171a";
    g.fillRect(w * 0.12, h * 0.62, w * 0.16, h * 0.4);
    g.fillRect(w * 0.72, h * 0.62, w * 0.16, h * 0.4);
  }

  // Schermo del cruscotto: ora e marcia.
  function drawScreen(g, gear, night) {
    g.fillStyle = "#07090c";
    g.fillRect(0, 0, 128, 64);
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    g.fillStyle = night ? "#ffc58a" : "#cfe6ff";
    g.font = "bold 26px Arial";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(`${hh}:${mm}`, 64, 24);
    g.font = "bold 14px Arial";
    g.fillStyle = night ? "#c9905a" : "#7fa3c4";
    g.fillText(gear === 0 ? "RETROMARCIA" : `MARCIA ${gear}`, 64, 50);
  }

  // Crepe a raggiera da un punto del parabrezza.
  function drawCracks(g, w, h, level) {
    g.clearRect(0, 0, w, h);
    if (level <= 0) return;
    const cx = w * (0.35 + Math.random() * 0.3);
    const cy = h * (0.35 + Math.random() * 0.3);
    g.strokeStyle = "rgba(235,245,255,0.85)";
    g.lineWidth = 1.6;
    const rays = 6 + Math.round(level * 10);
    for (let i = 0; i < rays; i++) {
      let a = (i / rays) * Math.PI * 2 + Math.random() * 0.4;
      let x = cx;
      let y = cy;
      const len = (0.15 + Math.random() * 0.35 + level * 0.3) * w;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        a += (Math.random() - 0.5) * 0.5;
        x += Math.cos(a) * (len / 6);
        y += Math.sin(a) * (len / 6);
        g.lineTo(x, y);
      }
      g.stroke();
    }
    // anelli intorno al punto d'impatto
    g.lineWidth = 1;
    for (let r = 18; r < 18 + level * 70; r += 22) {
      g.beginPath();
      g.arc(cx, cy, r + Math.random() * 6, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = "rgba(255,255,255,0.35)";
    g.beginPath();
    g.arc(cx, cy, 10, 0, Math.PI * 2);
    g.fill();
  }

  // Gocce sul vetro: coordinate del piano (metri, x destra, y su lungo il
  // vetro). La texture è girata in orizzontale (scena specchiata), quindi
  // la x del disegno va al contrario.
  function drawRain(rain, night) {
    const g = rain.ctx;
    const cw = rain.canvas.width;
    const ch = rain.canvas.height;
    g.clearRect(0, 0, cw, ch);
    const k = cw / rain.PW;
    for (const d of rain.drops) {
      const px = (0.5 - d.x / rain.PW) * cw;
      const py = (0.5 - d.y / rain.PH) * ch;
      const r = Math.max(1, d.r * k);
      const a = Math.min(1, d.life / 2);
      if (d.snow) {
        // fiocco di neve: macchia bianca e morbida, senza riflesso
        g.fillStyle = `rgba(245,248,252,${(night ? 0.45 : 0.75) * a})`;
        g.beginPath();
        g.arc(px, py, r * 1.3, 0, Math.PI * 2);
        g.fill();
        continue;
      }
      g.fillStyle = night ? `rgba(255,205,150,${0.22 * a})` : `rgba(205,222,240,${0.3 * a})`;
      g.beginPath();
      g.ellipse(px, py, r, r * (d.slide ? 1.6 : 1), 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = `rgba(255,255,255,${0.55 * a})`;
      g.fillRect(px - r * 0.4, py - r * 0.5, Math.max(1, r * 0.4), Math.max(1, r * 0.4));
    }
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
    // Come in un'auto vera il piantone sale verso chi guida: la faccia del
    // volante guarda su e indietro, il bordo in alto sta più avanti di quello in
    // basso. Gli occhi sono ~34° sopra il centro del volante: con la stessa
    // inclinazione (0,6 rad) lo si vede di fronte. Col segno opposto lo si
    // vedeva quasi di taglio, "sdraiato" verso il basso.
    wheelMount.rotation.x = 0.6;
    wheelMount.add(wheel);
    group.add(wheelMount);

    // Mani: la sinistra sul volante, la destra va sulla leva quando si cambia
    const skin = new THREE.MeshPhongMaterial({ color: 0xe0ac86, shininess: 20 });
    const sleeve = new THREE.MeshPhongMaterial({ color: 0x2b3f66, shininess: 10 });
    function hand() {
      const h = new THREE.Group();
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.1, 0.05), skin);
      const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.22), sleeve);
      cuff.position.set(0, -0.03, -0.13);
      h.add(palm, cuff);
      return h;
    }
    const handL = hand();
    handL.position.set(-0.19, 0, 0.02);
    wheel.add(handL);
    const handR = hand();
    group.add(handR);
    // leva del cambio
    const lever = new THREE.Group();
    lever.position.set(-0.02, beltY - 0.3, zWind - 0.78);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 8), darker);
    stick.position.y = 0.11;
    stick.rotation.x = -0.2;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), new THREE.MeshPhongMaterial({ color: 0x1a1a1a, shininess: 80 }));
    knob.position.set(0, 0.22, -0.04);
    lever.add(stick, knob);
    group.add(lever);

    // Parabrezza: crepe (trasparente) e tergicristalli, sulla sua inclinazione
    const slope = -Math.atan2(0.7, roofY - beltY);
    const glassH = Math.hypot(roofY - beltY, 0.7);
    const crack = { canvas: document.createElement("canvas") };
    crack.canvas.width = 512;
    crack.canvas.height = 256;
    crack.ctx = crack.canvas.getContext("2d");
    crack.texture = new THREE.CanvasTexture(crack.canvas);
    const crackPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(W * 0.84, glassH * 0.95),
      new THREE.MeshBasicMaterial({ map: crack.texture, transparent: true, depthWrite: false, side: THREE.DoubleSide })
    );
    crackPlane.position.set(0, (beltY + roofY) / 2, zWind - 0.35);
    crackPlane.rotation.x = slope;
    crackPlane.visible = false;
    group.add(crackPlane);
    // Gocce di pioggia sul parabrezza (stessa posizione delle crepe): si
    // posano, in velocità salgono spinte dall'aria, i tergicristalli le
    // portano via dove passano.
    const rain = { canvas: document.createElement("canvas"), drops: [], dirty: true, age: 0, PW: W * 0.84, PH: glassH * 0.95, pivots: [] };
    rain.canvas.width = 512;
    rain.canvas.height = 256;
    rain.ctx = rain.canvas.getContext("2d");
    rain.texture = new THREE.CanvasTexture(rain.canvas);
    rain.plane = new THREE.Mesh(
      new THREE.PlaneGeometry(rain.PW, rain.PH),
      new THREE.MeshBasicMaterial({ map: rain.texture, transparent: true, depthWrite: false, side: THREE.DoubleSide })
    );
    rain.plane.position.copy(crackPlane.position);
    rain.plane.rotation.x = slope;
    rain.plane.visible = false;
    group.add(rain.plane);
    const wiperMount = new THREE.Group();
    wiperMount.position.set(0, beltY + 0.03, zWind - 0.02);
    wiperMount.rotation.x = slope;
    group.add(wiperMount);
    const wipers = [];
    for (const x of [-0.55, 0.05]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0, 0);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.018, 0.02), darker);
      arm.position.x = 0.31;
      pivot.add(arm);
      pivot.rotation.z = 0.06;
      wiperMount.add(pivot);
      wipers.push(pivot);
    }
    // perni dei tergicristalli nel riferimento del vetro con le gocce
    group.updateMatrixWorld(true);
    for (const p of wipers) {
      const v = p.getWorldPosition(new THREE.Vector3());
      rain.plane.worldToLocal(v);
      rain.pivots.push([v.x, v.y]);
    }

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
    // Specchietto interno, girato verso chi guida, col suo stelo; il vetro
    // mostra un riflesso finto della strada dietro che scorre con la velocità
    const mirrorG = new THREE.Group();
    mirrorG.position.set(0.02, roofY - 0.16, zWind - 0.66);
    mirrorG.rotation.y = 0.28;
    const mirrorBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.03), darker);
    const rear = { canvas: document.createElement("canvas") };
    rear.canvas.width = 256;
    rear.canvas.height = 80;
    rear.ctx = rear.canvas.getContext("2d");
    rear.texture = new THREE.CanvasTexture(rear.canvas);
    const mirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.058), new THREE.MeshBasicMaterial({ map: rear.texture }));
    mirrorGlass.position.z = -0.016;
    mirrorGlass.rotation.y = Math.PI; // guarda verso chi guida
    const mStem = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.1, 0.02), darker);
    mStem.position.set(0, 0.07, 0.01);
    mirrorG.add(mirrorBox, mirrorGlass, mStem);
    // Specchietto interno tolto: il riflesso era finto e si notava. Il gruppo
    // resta costruito (nessuno lo aggiunge all'abitacolo).
    void mirrorG;

    // Bocchette dell'aria sul cruscotto (una texture a lamelle condivisa)
    const ventMat = new THREE.MeshLambertMaterial({ map: ventTexture() });
    const ventGeo = new THREE.PlaneGeometry(0.13, 0.06);
    const dashBack = zWind - dashDepth + 0.05 - 0.003; // faccia verso chi guida
    for (const x of [-0.72, -0.08, 0.16, W * 0.44]) {
      if (Math.abs(x) > W * 0.47) continue;
      const v = new THREE.Mesh(ventGeo, ventMat);
      v.position.set(x, beltY - 0.06, dashBack);
      v.rotation.y = Math.PI;
      group.add(v);
    }
    // Schermo al centro: ora e marcia (si ridisegna una volta al secondo)
    const screen = { canvas: document.createElement("canvas") };
    screen.canvas.width = 128;
    screen.canvas.height = 64;
    screen.ctx = screen.canvas.getContext("2d");
    screen.texture = new THREE.CanvasTexture(screen.canvas);
    const screenFrame = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.11, 0.015), darker);
    screenFrame.position.set(0.04, beltY + 0.11, dashBack + 0.02); // appoggiato sopra il cruscotto
    screenFrame.rotation.x = -0.25;
    const screenPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.09), new THREE.MeshBasicMaterial({ map: screen.texture }));
    screenPlane.position.set(0, 0, -0.009);
    screenPlane.rotation.y = Math.PI;
    screenFrame.add(screenPlane);
    group.add(screenFrame);
    // Clacson con lo stemma al centro del volante
    const badge = new THREE.Mesh(new THREE.CircleGeometry(0.035, 16), new THREE.MeshPhongMaterial({ color: 0xb8bcc2, shininess: 90 }));
    badge.position.z = -0.022;
    badge.rotation.y = Math.PI;
    wheel.add(badge);
    // Bordi delle portiere ai lati, sotto i finestrini
    for (const sx of [1, -1]) {
      const sill = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 1.2), dark);
      sill.position.set(sx * W * 0.47, beltY - 0.02, zWind - 0.95);
      group.add(sill);
    }

    return {
      group, wheel, dial, handR, knob, crack, crackPlane, wipers, rear, screen, rain,
      eye: new THREE.Vector3(-0.36, beltY + 0.42, zWind - 1.15),
    };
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
    // L'abitacolo è costruito con x = destra, ma la telecamera di Three.js che
    // guarda verso +z ha la destra dello schermo su −x: così si vedeva
    // specchiato, con la cabina e la consolle a sinistra del volante (come in
    // un'auto con la guida a destra). La scena si specchia su x e le scritte
    // delle texture si rigirano (render): guida a sinistra come dev'essere.
    scene.scale.set(-1, 1, 1);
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
    let night = false;
    let crackLevel = 0;
    let wipersOn = false;
    let wiperT = 0;
    let handK = 0; // 0 = mano destra sul volante, 1 = sulla leva
    let handHold = 0;
    let spdS = 0; // lancette smorzate
    let rpmS = 0;
    let rearDist = 0; // strada fatta, per il riflesso nello specchietto
    let rearAge = 1;
    let screenAge = 2;
    let lastGear = null;
    let prevWiperA = 0; // angolo dei tergicristalli al disegno prima
    const tmpA = new THREE.Vector3();
    const tmpB = new THREE.Vector3();

    function setLook(modelId, colorHex) {
      if (parts) scene.remove(parts.group);
      const model = window.CarModels.CAR_MODELS[modelId] || window.CarModels.CAR_MODELS.utilitaria;
      parts = build(model, colorHex);
      scene.add(parts.group);
      screenAge = 2; // schermo e specchietto nuovi: si disegnano subito
      rearAge = 1;
    }
    setLook("utilitaria", "#c8161b");

    return {
      setLook,
      setVisible(visible) {
        canvas.style.display = visible ? "block" : "none";
      },
      setNight(n) {
        night = n;
        screenAge = 2;
        sun.intensity = n ? 0.3 : 0.9;
        ambient.intensity = n ? 0.2 : 0.4;
      },
      // 0 = parabrezza intatto, 1 = tutto crepato
      setCrack(level) {
        if (level === crackLevel) return;
        crackLevel = level;
        drawCracks(parts.crack.ctx, 512, 256, level);
        parts.crack.texture.needsUpdate = true;
        parts.crackPlane.visible = level > 0;
      },
      setWipers(on) {
        wipersOn = on;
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
          // Volante: al massimo 135° per lato a ruote tutte sterzate, mosso
          // con calma (al più ~1 giro al secondo) e senza scatti.
          const frac = Math.max(-1, Math.min(1, car.steer / (car.maxSteerAngle || 0.58)));
          const want = frac * 2.35; // a destra = orario per chi guida
          const cur = parts.wheel.rotation.z;
          const maxStep = 6 * (dt || 0.016);
          const step = Math.max(-maxStep, Math.min(maxStep, (want - cur) * Math.min(1, 12 * (dt || 0.016))));
          parts.wheel.rotation.z = cur + step;
          dialAge += dt || 0;
          // lancette con un po' d'inerzia, come quelle vere (niente scatti)
          const kN = Math.min(1, (dt || 0.016) * 9);
          spdS += (Math.abs(car.speedKmh || 0) - spdS) * kN;
          rpmS += ((car.rpm || 0) - rpmS) * kN;
          if (dialAge > 0.045) {
            dialAge = 0;
            const g = parts.dial.ctx;
            g.clearRect(0, 0, 512, 200);
            g.fillStyle = "#16171a";
            g.fillRect(0, 0, 512, 200);
            drawDial(g, 130, 100, 88, spdS, 240, "km/h", 12, undefined, night);
            drawDial(g, 382, 100, 88, rpmS, 8000, "giri ×1000", 8, 0.85, night);
            g.fillStyle = night ? "#ffc58a" : "#ffffff";
            g.font = "bold 30px Arial";
            g.textAlign = "center";
            g.fillText(car.gear === 0 ? "R" : String(car.gear), 256, 112);
            // spie di cambiata: si accendono verso il limitatore, poi lampeggiano
            const maxR = car.maxRpm || 7000;
            const x = (rpmS / maxR - 0.72) / 0.24;
            const flash = x >= 1 && Math.floor(performance.now() / 90) % 2 === 0;
            for (let i = 0; i < 5; i++) {
              const on = x >= 1 ? flash : x * 5 > i;
              g.beginPath();
              g.arc(212 + i * 22, 34, 7, 0, Math.PI * 2);
              g.fillStyle = on ? (i < 2 ? "#3fdc5a" : i < 4 ? "#ffb000" : "#ff3a2a") : "#26282d";
              g.fill();
            }
            // spie: freno a mano (rossa), ABS e controllo di trazione (gialle,
            // la TC lampeggia mentre interviene); spente restano grigio scuro
            const warn = (txt, wx, wy, on, col) => {
              g.font = "bold 15px Arial";
              g.fillStyle = on ? col : "#2a2c31";
              g.fillText(txt, wx, wy);
            };
            warn("(P)", 236, 158, !!car.handbrake, "#ff3a2a");
            warn("ABS", 278, 158, !!car.absActive, "#ffb000");
            warn("TC", 256, 182, !!car.tcActive && Math.floor(performance.now() / 120) % 2 === 0, "#ffb000");
            // 1.0: frecce verdi che lampeggiano insieme a quelle dell'auto
            // (stesso ritmo) e spia verde delle luci accese col buio
            const st3 = window.Car3D && window.Car3D.lastState;
            const ind = st3 ? st3.indicator : 0;
            const blinkOn = Math.floor(performance.now() / 380) % 2 === 0;
            drawArrow(g, 232, 74, -1, blinkOn && (ind === -1 || ind === 2));
            drawArrow(g, 280, 74, 1, blinkOn && (ind === 1 || ind === 2));
            drawBeam(g, 260, 133, night);
            parts.dial.texture.needsUpdate = true;
          }
          // specchietto e schermo del centro
          rearDist += ((car.speedKmh || 0) / 3.6) * (dt || 0.016);
          rearAge += dt || 0.016;
          if (parts.rear && rearAge > 0.05) {
            rearAge = 0;
            drawRear(parts.rear.ctx, 256, 80, rearDist, night);
            parts.rear.texture.needsUpdate = true;
          }
          screenAge += dt || 0.016;
          if (parts.screen && (screenAge > 1 || car.gear !== lastGear)) {
            screenAge = 0;
            lastGear = car.gear;
            drawScreen(parts.screen.ctx, car.gear, night);
            parts.screen.texture.needsUpdate = true;
          }
        }
        if (car) {
          // mano destra: sulla leva durante la cambiata, poi torna al volante
          if (car.shiftTimer > 0) handHold = 0.5; // resta sulla leva mezzo secondo
          handHold -= dt || 0.016;
          const want = handHold > 0 ? 1 : 0;
          handK += (want - handK) * Math.min(1, (want ? 14 : 5) * (dt || 0.016));
          parts.wheel.updateMatrixWorld(true);
          tmpA.set(0.19, 0, 0.02);
          parts.wheel.localToWorld(tmpA);
          parts.knob.getWorldPosition(tmpB);
          // posizioni nel mondo → coordinate dell'abitacolo (la scena è specchiata)
          tmpA.lerp(tmpB, handK);
          if (parts.handR.parent) {
            parts.handR.parent.updateMatrixWorld(true);
            parts.handR.parent.worldToLocal(tmpA);
          }
          parts.handR.position.copy(tmpA);
          // stessa inclinazione del volante (0,6 rad), un po' meno sulla leva
          parts.handR.rotation.set(0.6 - handK * 0.5, 0, 0);
        }
        // tergicristalli
        if (wipersOn || wiperT % (Math.PI * 2) > 0.05) {
          wiperT += (dt || 0.016) * 4.2;
          if (!wipersOn && wiperT % (Math.PI * 2) < 0.1) wiperT = 0;
          const a = 0.06 + 1.45 * (0.5 - 0.5 * Math.cos(wiperT));
          for (const w of parts.wipers) w.rotation.z = a;
        }
        // gocce di pioggia: con i tergicristalli accesi piove
        const rain = parts.rain;
        if (rain) {
          const dts = dt || 0.016;
          const kmh = car ? Math.abs(car.speedKmh || 0) : 0;
          const wn = window.World && window.World.current;
          const snowing = !!wn && wn.weather === "neve";
          if (wipersOn) {
            let n = (snowing ? 14 + kmh * 0.25 : 25 + kmh * 0.4) * dts;
            while (n > 0 && rain.drops.length < 220) {
              if (n < 1 && Math.random() > n) break;
              n -= 1;
              rain.drops.push({
                x: (Math.random() - 0.5) * rain.PW,
                y: (Math.random() - 0.5) * rain.PH,
                r: snowing ? 0.006 + Math.random() * 0.008 : 0.004 + Math.random() * 0.008,
                life: snowing ? 4 + Math.random() * 4 : 8 + Math.random() * 6,
                slide: false,
                snow: snowing,
              });
              rain.dirty = true;
            }
          }
          // in velocità l'aria spinge le gocce su per il vetro
          const push = kmh > 45 ? ((kmh - 45) / 3.6) * 0.012 : 0;
          // spazzata: via le gocce nell'arco passato dal braccio
          const a = parts.wipers.length ? parts.wipers[0].rotation.z : 0;
          const lo = Math.min(prevWiperA, a) - 0.03;
          const hi = Math.max(prevWiperA, a) + 0.03;
          const sweeping = Math.abs(a - prevWiperA) > 1e-4;
          prevWiperA = a;
          for (let i = rain.drops.length - 1; i >= 0; i--) {
            const d = rain.drops[i];
            let gone = false;
            if (!wipersOn) d.life -= dts; // smesso di piovere: asciugano
            if (push > 0) {
              d.y += push * dts * (d.r / 0.008);
              d.slide = true;
              rain.dirty = true;
            } else if (kmh < 25 && !d.snow && d.r > 0.009) {
              // piano o da fermi le gocce più grosse colano giù per il vetro
              d.y -= 0.012 * dts * (d.r / 0.009);
              d.slide = true;
              rain.dirty = true;
            }
            // la neve sul vetro si scioglie da sola, anche coi tergicristalli accesi
            if (d.snow && wipersOn) d.life -= dts;
            if (d.life <= 0 || d.y > rain.PH / 2 || d.y < -rain.PH / 2) gone = true;
            if (!gone && sweeping) {
              for (const [px, py] of rain.pivots) {
                const dx = d.x - px;
                const dy = d.y - py;
                const ang = Math.atan2(dy, dx);
                if (Math.hypot(dx, dy) < 0.64 && ang >= lo && ang <= hi) {
                  gone = true;
                  break;
                }
              }
            }
            if (gone) {
              rain.drops.splice(i, 1);
              rain.dirty = true;
            } else if (!wipersOn && d.life < 2) {
              rain.dirty = true; // sfuma mentre asciuga
            }
          }
          rain.age += dts;
          if (rain.dirty && rain.age > 0.06) {
            rain.age = 0;
            rain.dirty = false;
            drawRain(rain, night);
            rain.texture.needsUpdate = true;
          }
          rain.plane.visible = rain.drops.length > 0;
        }
        const rad = Math.PI / 180;
        // con il campo largo della mappa l'abitacolo non va oltre 80° (si deformerebbe)
        const fov = Math.min(80, mapFovYDeg * FOV_SCALE);
        // Inclinazione scelta perché l'orizzonte cada alla stessa altezza
        // dello schermo in cui cade quello della mappa.
        const down = Math.atan(
          (Math.tan(mapDownDeg * rad) * Math.tan((fov / 2) * rad)) / Math.tan((mapFovYDeg / 2) * rad)
        );
        camera.aspect = w / h;
        camera.fov = fov;
        camera.updateProjectionMatrix();
        const eye = parts.eye;
        // occhi al posto di guida, nella scena specchiata (vedi sopra)
        camera.position.set(-eye.x, eye.y, eye.z);
        camera.lookAt(-eye.x, eye.y - Math.sin(down), eye.z + Math.cos(down));
        scene.traverse((o) => {
          if (!o.isMesh) return;
          const tex = o.material && o.material.map;
          if (!tex || tex.userData.tcFlipped) return;
          tex.userData.tcFlipped = true;
          tex.offset.x = 1 - tex.offset.x;
          tex.repeat.x = -tex.repeat.x;
        });
        renderer.render(scene, camera);
      },
    };
  }

  window.Cockpit = { create };
})();
