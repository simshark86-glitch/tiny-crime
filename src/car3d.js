// ============================================================================
// AUTO 3D — modello Three.js dentro la scena di Mapbox (layer custom che
// condivide il contesto WebGL), così ha profondità vera rispetto ai palazzi.
// Auto del garage (cars.js) e moto, ruote che girano e sterzano, carrozzeria
// sulle sospensioni, luci (fari a proiettore con luce diurna, fanali che
// girano sulla fiancata, terzo stop, retromarcia, frecce), targa, ombra
// morbida e ombre a contatto sotto le ruote, passaruota, riflesso finto del
// cielo su cofano, tetto e parabrezza, dettagli per tipo (diffusore e doppio
// scarico, paraspruzzi e gancio traino, porte a due ante del furgone),
// ammaccature e pezzi che si staccano negli urti, pilota a bordo che guarda
// verso la curva, sedili con i poggiatesta, fasci dei fari e riflesso rosso
// degli stop sull'asfalto col buio, livree,
// cerchi e vernici a scelta, sporco, tergicristalli, gomme a terra e
// ribaltamento. Fumo e scintille sono in effects3d.js, l'abitacolo della
// prima persona in cockpit.js. Le parti ferme si fondono in una mesh per
// materiale (mergeStatic): meno disegni con tante auto in strada.
// 1.1: ombra che si allunga dalla parte opposta al sole, riflesso col colore
// del cielo dell'ora, fumo e fiammate dallo scarico, nitro blu, dischi dei
// freni roventi, antenna che oscilla, rimorchio (dati da state.phys).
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

  // Ombra morbida a terra (una sola texture per tutte le auto).
  let shadowTex = null;
  function shadowTexture() {
    if (shadowTex) return shadowTex;
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    const grd = g.createRadialGradient(64, 64, 10, 64, 64, 64);
    grd.addColorStop(0, "rgba(0,0,0,0.55)");
    grd.addColorStop(0.6, "rgba(0,0,0,0.3)");
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    shadowTex = new THREE.CanvasTexture(c);
    return shadowTex;
  }

  // Ombra a contatto: macchia scura e stretta dove la gomma tocca l'asfalto.
  // Geometria e materiale condivisi da tutte le ruote.
  let contactMat = null;
  const contactGeo = new THREE.PlaneGeometry(1, 1);
  function contactShadow(w, l) {
    if (!contactMat) {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d");
      const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32);
      grd.addColorStop(0, "rgba(0,0,0,0.85)");
      grd.addColorStop(0.45, "rgba(0,0,0,0.55)");
      grd.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 64);
      contactMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
    }
    const m = new THREE.Mesh(contactGeo, contactMat);
    m.rotation.x = -Math.PI / 2;
    m.scale.set(w, l, 1);
    m.renderOrder = 1;
    return m;
  }
  function addContact(root, x, z, w, l) {
    const m = contactShadow(w, l);
    m.position.set(x, 0.025, z);
    root.add(m);
    return m;
  }

  // Riflesso finto del cielo: striscia chiara e sfumata in diagonale, sommata
  // alla vernice e ai vetri (niente mappe d'ambiente: costano e con il
  // contesto condiviso di Mapbox sarebbero rischiose).
  let sheenTex = null;
  function sheenTexture() {
    if (sheenTex) return sheenTex;
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    const grd = g.createLinearGradient(0, 0, 128, 128);
    grd.addColorStop(0, "rgba(255,255,255,0)");
    grd.addColorStop(0.38, "rgba(255,255,255,0)");
    grd.addColorStop(0.47, "rgba(255,255,255,0.9)");
    grd.addColorStop(0.53, "rgba(255,255,255,0.6)");
    grd.addColorStop(0.62, "rgba(255,255,255,0)");
    grd.addColorStop(0.72, "rgba(255,255,255,0)");
    grd.addColorStop(0.76, "rgba(255,255,255,0.35)");
    grd.addColorStop(0.8, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    sheenTex = new THREE.CanvasTexture(c);
    return sheenTex;
  }

  // Macchia rossa sull'asfalto dietro l'auto quando gli stop sono accesi
  // col buio (texture e materiale condivisi: si accende solo la visibilità).
  let brakeGlowMat = null;
  function brakeGlowMesh(w, l) {
    if (!brakeGlowMat) {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d");
      const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32);
      grd.addColorStop(0, "rgba(255,255,255,1)");
      grd.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 64);
      brakeGlowMat = new THREE.MeshBasicMaterial({ color: 0xff1a10, map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
    }
    const m = new THREE.Mesh(contactGeo, brakeGlowMat);
    m.rotation.x = -Math.PI / 2;
    m.scale.set(w, l, 1);
    m.visible = false;
    return m;
  }

  // Cono di luce di un faro, per la notte: la punta sul faro, sfuma fino a
  // sparire dieci metri avanti (colori per vertice, somma additiva).
  let beamGeo = null;
  let beamMat = null;
  function headBeam() {
    if (!beamGeo) {
      const len = 10;
      beamGeo = new THREE.ConeGeometry(2.2, len, 18, 1, true);
      beamGeo.rotateX(-Math.PI / 2); // punta verso −z, base verso +z
      beamGeo.translate(0, 0, len / 2); // punta sul faro
      const pos = beamGeo.attributes.position;
      const col = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const k = Math.max(0, 1 - pos.getZ(i) / len);
        col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
      }
      beamGeo.setAttribute("color", new THREE.BufferAttribute(col, 3));
      beamMat = new THREE.MeshBasicMaterial({ color: 0xfff0c8, vertexColors: true, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    }
    const m = new THREE.Mesh(beamGeo, beamMat);
    m.scale.y = 0.35; // fascio più basso che largo
    m.rotation.x = 0.07; // puntato un filo verso terra
    m.visible = false;
    return m;
  }

  // Mezzo tubo aperto sopra la ruota: il passaruota scuro (interno del
  // parafango), così le ruote non sembrano appiccicate alla scocca.
  const archCache = new Map();
  function archGeo(r, w) {
    const key = r.toFixed(3) + "|" + w.toFixed(3);
    let g = archCache.get(key);
    if (!g) {
      // theta 0..π = x positivi, che dopo la rotazione diventano la metà alta
      g = new THREE.CylinderGeometry(r, r, w, 12, 1, true, 0, Math.PI);
      g.rotateZ(Math.PI / 2);
      archCache.set(key, g);
    }
    return g;
  }

  // Disco sfocato del cerchio che gira forte (geometria per misura e un
  // materiale per tutti). setWheelBlur lo accende sopra una certa velocità
  // angolare (rad/s), con un po' di isteresi per non sfarfallare.
  const blurGeoCache = new Map();
  function blurWheelGeo(r, w) {
    const key = r.toFixed(3) + "|" + w.toFixed(3);
    let g = blurGeoCache.get(key);
    if (!g) {
      g = new THREE.CylinderGeometry(r * 0.63, r * 0.63, w + 0.014, 18);
      blurGeoCache.set(key, g);
    }
    return g;
  }
  let blurMatShared = null;
  function blurWheelMat() {
    if (!blurMatShared) blurMatShared = phong(0x7d8187, { shininess: 70, specular: 0x666666 });
    return blurMatShared;
  }
  function setWheelBlur(w, rate) {
    if (!w.blur) return;
    const a = Math.abs(rate);
    const on = w.blur.visible ? a > 38 : a > 46;
    if (on === w.blur.visible) return;
    w.blur.visible = on;
    w.rim.visible = !on;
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

  // Fonde le parti ferme di un gruppo in una sola mesh per materiale: meno
  // disegni per auto (contano, con decine di auto nel traffico). Restano a
  // parte le mesh in keep (ammaccature, pezzi che si staccano, ruote che
  // girano, cose che si nascondono) e tutto ciò che ha figli. Le luci si
  // accendono sul materiale, quindi si possono fondere.
  function mergeStatic(group, keep) {
    const byMat = new Map();
    for (const ch of group.children) {
      if (!ch.isMesh || !ch.visible || ch.children.length || (keep && keep.has(ch)) || Array.isArray(ch.material)) continue;
      const a = ch.geometry.attributes;
      if (!a.position || !a.normal || !a.uv) continue;
      let list = byMat.get(ch.material);
      if (!list) byMat.set(ch.material, (list = []));
      list.push(ch);
    }
    for (const [material, list] of byMat) {
      if (list.length < 2) continue;
      const parts = [];
      let n = 0;
      for (const ch of list) {
        ch.updateMatrix();
        const g = ch.geometry.index ? ch.geometry.toNonIndexed() : ch.geometry.clone();
        g.applyMatrix4(ch.matrix);
        parts.push(g);
        n += g.attributes.position.count;
      }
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
      const merged = new THREE.BufferGeometry();
      merged.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      merged.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      merged.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      merged.computeBoundingSphere();
      const m = new THREE.Mesh(merged, material);
      m.renderOrder = list[0].renderOrder;
      for (const ch of list) group.remove(ch);
      group.add(m);
    }
    return group;
  }

  // Colore a contrasto per strisce e decorazioni.
  function contrastOf(hex) {
    const c = new THREE.Color(hex);
    return c.r * 0.3 + c.g * 0.59 + c.b * 0.11 > 0.55 ? 0x161616 : 0xf4f4f4;
  }

  // Pilota seduto: busto, testa (su un collo che gira verso la curva),
  // braccia e mani sul volante. Con variety maglia, pelle e capelli
  // cambiano (automobilisti del traffico); senza, è sempre lo stesso pilota,
  // con le maniche uguali a quelle dell'abitacolo.
  const DRIVER_SHIRTS = [0x2b3f66, 0x9f2f3a, 0x2f8f5a, 0x444444, 0xe8e8e8, 0x7a4fa0, 0xc05a2a, 0x1f6f8f];
  const DRIVER_SKIN = [0xf1c9a5, 0xe0ac86, 0xc58c63, 0x8d5a3b];
  const DRIVER_HAIR = [0x2a1d14, 0x5a3b22, 0x111111, 0xb8945a, 0x8a8a8a];
  function driverFigure(variety) {
    const pick = (l) => l[Math.floor(Math.random() * l.length)];
    const g = new THREE.Group();
    const shirt = phong(variety ? pick(DRIVER_SHIRTS) : 0x2b3f66);
    const skin = phong(variety ? pick(DRIVER_SKIN) : 0xe0ac86);
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.52, 0.24), shirt);
    torso.position.set(0, 0.26, -0.05);
    torso.rotation.x = -0.18;
    const neck = new THREE.Group();
    neck.position.set(0, 0.54, -0.02);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), skin);
    head.position.y = 0.12;
    neck.add(head);
    const style = variety ? Math.random() : 0;
    if (style < 0.8) {
      // capelli corti (o, ogni tanto, un berretto con la visiera)
      const cap = style > 0.62;
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 10, 0, Math.PI * 2, 0, Math.PI / 2), phong(cap ? pick([0x1d1d1d, 0x9f2f3a, 0x2f5d9f]) : variety ? pick(DRIVER_HAIR) : 0x2a1d14));
      hair.position.y = 0.12;
      neck.add(hair);
      if (cap) {
        const visor = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.015, 0.1), hair.material);
        visor.position.set(0, 0.13, 0.14);
        neck.add(visor);
      }
    }
    g.add(torso, neck);
    // volante: visibile dai vetri
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.018, 6, 18), phong(0x1a1a1a));
    wheel.position.set(0, 0.44, 0.44);
    wheel.rotation.x = -0.45;
    g.add(wheel);
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.42), shirt);
      // dalla spalla alla mano sulla corona del volante
      arm.position.set(sx * 0.17, 0.46, 0.21);
      arm.rotation.x = 0.12;
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.06), skin);
      hand.position.set(sx * 0.15, 0.44, 0.42);
      g.add(arm, hand);
    }
    g.userData.neck = neck;
    return mergeStatic(g);
  }

  // Cerchio di una ruota secondo il disegno scelto. 1.0: il cerchio fuso si
  // costruisce una volta per disegno e misura e poi si clona (geometrie e
  // materiali condivisi): con decine di auto nel traffico sono molte meno
  // geometrie in memoria. Cromo e grigio dei cerchi non cambiano mai.
  const rimCache = new Map();
  function rimFor(design, wheelR, wheelW, chrome, trim) {
    const key = design + "|" + wheelR.toFixed(3) + "|" + wheelW.toFixed(3) + "|" + chrome.color.getHex() + "|" + trim.color.getHex();
    let tpl = rimCache.get(key);
    if (!tpl) {
      tpl = rimBuild(design, wheelR, wheelW, chrome, trim);
      rimCache.set(key, tpl);
    }
    return tpl.clone();
  }
  // Copricerchio di plastica argentata con le feritoie (auto di tutti i giorni)
  let hubcapMat = null;
  function rimBuild(design, wheelR, wheelW, chrome, trim) {
    const g = new THREE.Group();
    if (design === "copricerchio") {
      if (!hubcapMat) hubcapMat = phong(0xa9adb3, { shininess: 45, specular: 0x555555 });
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.66, wheelR * 0.66, wheelW + 0.012, 20), hubcapMat);
      disc.rotation.z = Math.PI / 2;
      g.add(disc);
      const slotGeo = new THREE.BoxGeometry(wheelW + 0.02, wheelR * 0.2, 0.035);
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI * 2) / 8;
        const slot = new THREE.Mesh(slotGeo, trim);
        slot.rotation.x = a;
        slot.position.set(0, Math.cos(a) * wheelR * 0.43, Math.sin(a) * wheelR * 0.43);
        g.add(slot);
      }
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.14, wheelR * 0.14, wheelW + 0.022, 10), trim);
      cap.rotation.z = Math.PI / 2;
      g.add(cap);
      return mergeStatic(g);
    }
    if (design === "pieni") {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.64, wheelR * 0.64, wheelW + 0.012, 24), chrome);
      disc.rotation.z = Math.PI / 2;
      g.add(disc);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.16, wheelR * 0.16, wheelW + 0.02, 12), trim);
      cap.rotation.z = Math.PI / 2;
      g.add(cap);
      return mergeStatic(g);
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
    return mergeStatic(g);
  }

  // --- 1.1: antenna, fiammate e nitro dallo scarico, dischi roventi ---
  // Geometrie in cache (una per misura) e materiali condivisi.
  const antennaGeo = new THREE.BoxGeometry(0.008, 0.3, 0.008);
  let flameGeo = null;
  const flameMats = new Map();
  function flameMaterial(hex) {
    let m = flameMats.get(hex);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      flameMats.set(hex, m);
    }
    return m;
  }
  const FLAME_OUT = 0xff7a20;
  const FLAME_IN = 0xffe2a0;
  const NITRO_OUT = 0x2f68ff;
  const NITRO_IN = 0xcfe4ff;
  // Fiamma: cono aperto con la base sulla bocca dello scarico e la punta
  // verso dietro (−z); uno esterno arancio e uno interno chiaro, più corto.
  function exhaustFlames(body, pts) {
    if (!flameGeo) {
      flameGeo = new THREE.ConeGeometry(1, 1, 10, 1, true);
      flameGeo.rotateX(-Math.PI / 2); // punta verso −z
      flameGeo.translate(0, 0, -0.5); // base sull'origine
    }
    const out = [];
    for (const p of pts) {
      const g = new THREE.Group();
      g.position.set(p[0], p[1], p[2]);
      const outer = new THREE.Mesh(flameGeo, flameMaterial(FLAME_OUT));
      const inner = new THREE.Mesh(flameGeo, flameMaterial(FLAME_IN));
      g.add(outer);
      g.add(inner);
      g.visible = false;
      body.add(g);
      out.push({ g, outer, inner, nitro: false });
    }
    return out;
  }
  // Alone del disco rovente: anello tra il cerchio e la gomma (il cerchio è
  // pieno, il disco vero non si vedrebbe). Un materiale per asse e per auto.
  const discGeoCache = new Map();
  function discGlowGeo(r) {
    const key = r.toFixed(3);
    let g = discGeoCache.get(key);
    if (!g) {
      g = new THREE.RingGeometry(r * 0.6, r * 0.76, 24);
      discGeoCache.set(key, g);
    }
    return g;
  }
  function discGlowMat() {
    return new THREE.MeshBasicMaterial({ color: 0xff3a0a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  }

  // --- 1.1: rimorchio (car.trailer dalla fisica) ---
  // Pianale con le sponde, due ruote, timone verso il gancio dell'auto,
  // fanali e ombra. Una mesh per misura, costruita solo quando serve.
  const trailerMats = {};
  function trailerMaterials() {
    if (!trailerMats.bed) {
      trailerMats.bed = phong(0x4b4f55, { shininess: 20 });
      trailerMats.side = phong(0x9aa1a8, { shininess: 60, specular: 0x666666 });
      trailerMats.dark = phong(0x141414, { shininess: 15 });
      trailerMats.rim = phong(0xb8bcc2, { shininess: 90 });
    }
    return trailerMats;
  }
  const trailerWheelGeo = new THREE.CylinderGeometry(0.29, 0.29, 0.16, 18);
  const trailerHubGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.17, 12);
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  function buildTrailerMesh(len, wid) {
    const M = trailerMaterials();
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const bedY = 0.5;
    const box = (w, h, l, x, y, z, mat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat);
      m.position.set(x, y, z);
      body.add(m);
      return m;
    };
    box(wid, 0.07, len, 0, bedY, 0, M.bed);
    // sponde basse
    const sh = 0.32;
    box(0.04, sh, len, wid / 2 - 0.02, bedY + sh / 2, 0, M.side);
    box(0.04, sh, len, -wid / 2 + 0.02, bedY + sh / 2, 0, M.side);
    box(wid, sh, 0.04, 0, bedY + sh / 2, len / 2 - 0.02, M.side);
    box(wid, sh, 0.04, 0, bedY + sh / 2, -len / 2 + 0.02, M.side);
    // telaio sotto e parafanghi sopra le ruote
    box(0.08, 0.08, len * 0.95, wid * 0.3, bedY - 0.07, 0, M.dark);
    box(0.08, 0.08, len * 0.95, -wid * 0.3, bedY - 0.07, 0, M.dark);
    box(wid + 0.1, 0.05, 0.08, 0, bedY - 0.12, 0, M.dark);
    for (const sx of [1, -1]) box(0.2, 0.025, 0.72, sx * (wid / 2 + 0.1), bedY + 0.12, 0, M.dark);
    // fanali dietro: materiale suo (si accendono con gli stop dell'auto)
    const tail = new THREE.MeshPhongMaterial({ color: 0xd01010, emissive: 0x900000, emissiveIntensity: 0.5 });
    for (const sx of [1, -1]) box(0.16, 0.07, 0.03, sx * (wid / 2 - 0.12), bedY - 0.02, -len / 2 - 0.03, tail);
    mergeStatic(body);
    // ruote sull'asse a metà
    const wheels = [];
    for (const sx of [1, -1]) {
      const spin = new THREE.Group();
      spin.position.set(sx * (wid / 2 + 0.1), 0.29, 0);
      const tire = new THREE.Mesh(trailerWheelGeo, M.dark);
      tire.rotation.z = Math.PI / 2;
      const hub = new THREE.Mesh(trailerHubGeo, M.rim);
      hub.rotation.z = Math.PI / 2;
      spin.add(tire);
      spin.add(hub);
      root.add(spin);
      wheels.push(spin);
    }
    // timone: un parallelepipedo lungo 1 m, girato e allungato fino al gancio
    const bar = new THREE.Mesh(unitBox, M.dark);
    bar.scale.set(0.07, 0.07, 1);
    root.add(bar);
    // ombra morbida
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(wid * 1.25, len * 1.12), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity: 0.8 }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    root.add(shadow);
    return { root, wheels, bar, tail, len, wid, bedY };
  }

  // --- 1.1: colore del cielo riflesso dalla carrozzeria (alba, giorno,
  // tramonto, notte, nuvole, galleria) secondo il mondo attuale ---
  const SKY = {
    day: new THREE.Color(0xdce9ff),
    dawn: new THREE.Color(0xffb69a),
    dusk: new THREE.Color(0xff9454),
    night: new THREE.Color(0x34405e),
    grey: new THREE.Color(0xc4c8ce),
    tunnel: new THREE.Color(0xffcf8a),
  };
  // Scrive il colore in out e restituisce l'intensità del riflesso (0..0,22).
  function skyLook(out, nightFallback) {
    const w = window.World && window.World.current;
    let el = w && typeof w.sunElevation === "number" && isFinite(w.sunElevation) ? (w.sunElevation * 180) / Math.PI : null;
    const preset = w ? w.preset : null;
    let hour = 12;
    try {
      if (w && typeof w.hour === "function") hour = w.hour();
    } catch (e) {}
    if (el === null) el = preset === "night" ? -10 : preset === "dawn" || preset === "dusk" ? 0 : preset ? 30 : nightFallback ? -10 : 30;
    const golden = hour < 12 ? SKY.dawn : SKY.dusk;
    let op;
    if (el < -6) {
      out.copy(SKY.night);
      op = 0.05;
    } else if (el < 2) {
      const k = (el + 6) / 8;
      out.copy(SKY.night).lerp(golden, k);
      op = 0.05 + 0.15 * k;
    } else if (el < 18) {
      const k = (el - 2) / 16;
      out.copy(golden).lerp(SKY.day, k);
      op = 0.2 + 0.02 * k;
    } else {
      out.copy(SKY.day);
      op = 0.22;
    }
    const cl = w && typeof w.clouds === "number" ? Math.max(0, Math.min(1, w.clouds)) : 0;
    if (cl > 0 && el > -6) {
      out.lerp(SKY.grey, 0.6 * cl);
      op *= 1 - 0.35 * cl;
    }
    let tunnel = false;
    try {
      tunnel = !!(w && typeof w.inTunnel === "function" && w.inTunnel());
    } catch (e) {}
    if (tunnel) {
      out.copy(SKY.tunnel);
      op = 0.06;
    }
    return op;
  }

  // Quanto fa freddo (0..1) per il vapore dallo scarico: brina, neve,
  // inverno di mattina e di sera. Stime del gioco, non temperature vere.
  function coldNow() {
    const w = window.World && window.World.current;
    if (!w) return 0;
    let k = 0;
    if (typeof w.frost === "number") k = Math.max(k, w.frost);
    if (typeof w.snowCover === "number") k = Math.max(k, w.snowCover);
    if (w.weather === "neve") k = 1;
    let h = 12;
    try {
      if (typeof w.hour === "function") h = w.hour();
    } catch (e) {}
    const s = w.season;
    if (s && !s.tropical) {
      if (s.name === "inverno") k = Math.max(k, h < 9 || h >= 19 ? 0.8 : 0.45);
      else if ((s.name === "autunno" || s.name === "primavera") && (h < 8 || h >= 21)) k = Math.max(k, 0.3);
    }
    return Math.max(0, Math.min(1, k));
  }

  function buildCarMesh(modelId, colorHex, plateText, options) {
    const model = window.CarModels.CAR_MODELS[modelId] || window.CarModels.CAR_MODELS.utilitaria;
    if (model.body.style === "moto") return buildBikeMesh(model, colorHex, plateText, options);
    const opts = Object.assign({ finish: "lucida", rims: "3 razze", livery: null, driver: true }, options || {});
    // 1.0: le auto del traffico non sono più tutte uguali. Sulla stessa
    // scocca (misure e fisica invariate) l'abitacolo cambia forma: tre
    // volumi, due volumi col portellone quasi verticale, familiare col tetto
    // lungo e le barre. Forme generiche, nessun modello vero. Cerchi diversi
    // (anche il copricerchio di plastica) e qualche tetto in due colori.
    let shape = opts.shape || null;
    const traffic = !!opts.driverVariety;
    if (!shape && traffic && model.body.style === "berlina") {
      const r = Math.random();
      shape = r < 0.4 ? "tre volumi" : r < 0.75 ? "due volumi" : "familiare";
    }
    const SHAPES = {
      "due volumi": { cabinLen: 0.62, cabinShift: -0.42, topZ: 0.78, topShift: -0.2 },
      familiare: { cabinLen: 0.7, cabinShift: -0.5, topZ: 0.86, topShift: -0.18 },
    };
    const shapeK = SHAPES[shape] || null;
    const b = shapeK ? Object.assign({}, model.body, { cabinLen: shapeK.cabinLen, cabinShift: shapeK.cabinShift }) : model.body;
    if (traffic && !(options && options.rims)) {
      const RIM_POOL = ["copricerchio", "copricerchio", "copricerchio", "5 razze", "multirazze", "pieni", "3 razze"];
      opts.rims = b.style === "furgone" ? (Math.random() < 0.6 ? "copricerchio" : "pieni") : RIM_POOL[Math.floor(Math.random() * RIM_POOL.length)];
    }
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
    const contact = []; // ombre a contatto (si nascondono se l'auto si ribalta)
    // bocche degli scarichi (fumo, fiammate, nitro) e antenna mobile
    const exhaustPts = [[-W * 0.3, sillY + 0.02, -L / 2 - 0.12]];
    let antennaPivot = null;
    // passaruota: lati aperti, si vede l'interno
    const archMat = phong(0x0b0b0c, { shininess: 5, side: THREE.DoubleSide });
    // luci: i materiali servono già per il terzo stop in alto
    const lights = {
      head: new THREE.MeshPhongMaterial({ color: 0xfff6d8, emissive: 0xfff0b0, emissiveIntensity: 0.6 }),
      tail: new THREE.MeshPhongMaterial({ color: 0xd01010, emissive: 0x900000, emissiveIntensity: 0.5 }),
      reverse: new THREE.MeshPhongMaterial({ color: 0xdddddd, emissive: 0xffffff, emissiveIntensity: 0 }),
      indL: new THREE.MeshPhongMaterial({ color: 0xc87a12, emissive: 0xff9a1a, emissiveIntensity: 0 }),
      indR: new THREE.MeshPhongMaterial({ color: 0xc87a12, emissive: 0xff9a1a, emissiveIntensity: 0 }),
      // terzo stop: acceso solo in frenata
      stop: new THREE.MeshPhongMaterial({ color: 0x8a0c0c, emissive: 0xff1a10, emissiveIntensity: 0 }),
    };
    // riflesso del cielo su cofano, tetto e vetri (si spegne col buio)
    const sheen = new THREE.MeshBasicMaterial({ map: sheenTexture(), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending });
    function sheenPlane(w, l, x, y, z, tiltX) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), sheen);
      m.rotation.x = -Math.PI / 2 + (tiltX || 0);
      m.position.set(x, y, z);
      body.add(m);
      return m;
    }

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
      // porte posteriori a due ante con le maniglie, gradino, binario della
      // porta scorrevole sul lato destro
      const rearZ = b.cabinShift - (L * b.cabinLen) / 2 - 0.006;
      const split = new THREE.Mesh(new THREE.BoxGeometry(0.012, cabinH - 0.1, 0.012), dark);
      split.position.set(0, beltY + cabinH / 2, rearZ);
      body.add(split);
      for (const sx of [1, -1]) {
        const h = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.02), chrome);
        h.position.set(sx * 0.08, beltY + cabinH * 0.4, rearZ - 0.008);
        body.add(h);
      }
      const step = new THREE.Mesh(new THREE.BoxGeometry(W * 0.55, 0.05, 0.16), trim);
      step.position.set(0, sillY - 0.02, -L / 2 - 0.1);
      body.add(step);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.025, L * 0.42), dark);
      rail.position.set(W * 0.485 + 0.012, beltY + cabinH * 0.72, -L * 0.08);
      body.add(rail);
      // terzo stop in alto sul retro
      const st3 = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.03), lights.stop);
      st3.position.set(0, roofY - 0.1, rearZ - 0.008);
      body.add(st3);
    } else {
      const coupe = b.style === "coupe";
      const suv = b.style === "suv";
      // forma del vetro: stringimento in alto (x), accorciamento (z) e arretramento
      const topZc = shapeK ? shapeK.topZ : coupe ? 0.5 : suv ? 0.8 : 0.62;
      const topSh = shapeK ? shapeK.topShift : coupe ? -0.2 : suv ? -0.06 : -0.12;
      const cabin = new THREE.Mesh(
        taperedBox(W * 0.9, cabinH, L * b.cabinLen, coupe ? 0.8 : suv ? 0.92 : 0.84, topZc, topSh),
        glass
      );
      cabin.position.set(0, beltY + cabinH / 2, b.cabinShift);
      body.add(cabin);
      const roofLen = L * b.cabinLen * (shapeK ? topZc * 0.94 : coupe ? 0.46 : suv ? 0.78 : 0.58);
      // tetto in tinta o, su qualche auto del traffico, nero o bianco
      const twoTone = traffic && !opts.plain && b.style === "berlina" && Math.random() < 0.16;
      const roofMat = twoTone ? phong(contrastOf(colorHex) === 0x161616 ? 0x161616 : 0xf2f2f0, { shininess: fin.shininess, specular: fin.specular }) : paint;
      const roof = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9 * (coupe ? 0.78 : suv ? 0.9 : 0.82), 0.05, roofLen), roofMat);
      roof.position.set(0, roofY - 0.025, b.cabinShift + topSh);
      body.add(roof);
      if (shape === "familiare") {
        // barre sul tetto lungo della familiare
        for (const sx of [1, -1]) {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.04, roofLen * 0.9), trim);
          bar.position.set(sx * W * 0.35, roofY + 0.02, b.cabinShift + topSh);
          body.add(bar);
        }
      }
      // montanti in tinta: la cabina di vetro sembra una cabina
      for (const sx of [1, -1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, cabinH * 0.95, 0.07), paint);
        post.position.set(sx * W * 0.405, beltY + cabinH / 2, b.cabinShift - L * b.cabinLen * 0.05);
        body.add(post);
        // modanatura cromata alla base dei finestrini
        const belt = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.018, L * b.cabinLen * 0.84), chrome);
        belt.position.set(sx * (W * 0.45 + 0.004), beltY + 0.012, b.cabinShift);
        body.add(belt);
      }
      const roofZ = b.cabinShift + topSh;
      // terzo stop sul bordo del tetto, antenna a stilo
      const st3 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.03), lights.stop);
      st3.position.set(0, roofY - 0.04, roofZ - roofLen / 2 - 0.01);
      body.add(st3);
      const antenna = new THREE.Mesh(antennaGeo, dark);
      if (opts.driverVariety) {
        antenna.position.set(W * 0.22, roofY + 0.13, roofZ - roofLen / 2 + 0.1);
        antenna.rotation.x = -0.35;
        body.add(antenna);
      } else {
        // auto di chi gioca: l'antenna gira attorno alla base e oscilla in
        // frenata e in curva (un gruppo: mergeStatic non la fonde)
        antennaPivot = new THREE.Group();
        antennaPivot.position.set(W * 0.22, roofY - 0.011, roofZ - roofLen / 2 + 0.151);
        antennaPivot.rotation.x = -0.35;
        antenna.position.y = 0.15;
        antennaPivot.add(antenna);
        body.add(antennaPivot);
      }
      // riflessi: tetto e parabrezza (sulla sua inclinazione)
      sheenPlane(W * 0.62, roofLen * 0.9, 0, roofY + 0.002, roofZ);
      const Lc = L * b.cabinLen;
      const zb = b.cabinShift + Lc / 2;
      const zt = b.cabinShift + (Lc / 2) * topZc + topSh;
      const slope = Math.atan2(zb - zt, cabinH);
      const wsSheen = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.62, Math.hypot(zb - zt, cabinH) * 0.85), sheen);
      wsSheen.rotation.x = -slope;
      wsSheen.position.set(0, beltY + cabinH / 2 + Math.sin(slope) * 0.006, (zb + zt) / 2 + Math.cos(slope) * 0.006);
      body.add(wsSheen);
      if (coupe) {
        // diffusore, doppio scarico e prese d'aria sulle fiancate
        const diff = new THREE.Mesh(new THREE.BoxGeometry(W * 0.62, 0.06, 0.26), dark);
        diff.position.set(0, sillY - 0.01, -L / 2 + 0.1);
        body.add(diff);
        for (let k = -2; k <= 2; k++) {
          const fin2 = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.07, 0.24), trim);
          fin2.position.set(k * W * 0.11, sillY - 0.01, -L / 2 + 0.1);
          body.add(fin2);
        }
        const ex2 = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.14, 10), chrome);
        ex2.rotation.x = Math.PI / 2;
        ex2.position.set(W * 0.3, sillY + 0.02, -L / 2 - 0.05);
        body.add(ex2);
        exhaustPts.push([W * 0.3, sillY + 0.02, -L / 2 - 0.12]);
        for (const sx of [1, -1]) {
          const intake = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.13, 0.34), dark);
          intake.position.set(sx * (W / 2 + 0.004), (sillY + beltY) / 2 + 0.02, -L * 0.17);
          body.add(intake);
        }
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
            // paraspruzzi dietro ogni ruota
            const flap = new THREE.Mesh(new THREE.BoxGeometry(wheelW * 0.95, 0.24, 0.015), dark);
            flap.position.set(sx * (W / 2 - wheelW / 2 + 0.02), sillY - 0.12, z - wheelR - 0.08);
            body.add(flap);
          }
        }
        // gancio traino e paracolpi sotto il muso
        const hook = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.16), chrome);
        hook.position.set(0, sillY - 0.04, -L / 2 - 0.12);
        const skid = new THREE.Mesh(new THREE.BoxGeometry(W * 0.6, 0.04, 0.4), chrome);
        skid.position.set(0, sillY - 0.03, L / 2 - 0.12);
        skid.rotation.x = 0.18;
        body.add(hook, skid);
      }
      windZ = b.cabinShift + L * b.cabinLen * 0.5 - 0.02;
    }
    // riflesso sul cofano (il furgone ha il muso corto, sotto il parabrezza)
    if (b.style !== "furgone") sheenPlane(W * 0.8, Math.max(0.2, L / 2 - windZ - 0.14), 0, beltY + 0.004, (windZ + L / 2) / 2 - 0.03);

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

    // --- Luci (materiali definiti in alto) ---
    const lampY = beltY - 0.12;
    const headGeo = new THREE.BoxGeometry(0.34, 0.1, 0.04);
    const smallGeo = new THREE.BoxGeometry(0.12, 0.08, 0.04);
    // fari a proiettore: cornice scura, lente, lenticchia cromata e
    // striscia di luce diurna sotto (stesso materiale dei fari)
    const bezelGeo = new THREE.BoxGeometry(0.4, 0.15, 0.03);
    const projGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.02, 10);
    projGeo.rotateX(Math.PI / 2);
    const drlGeo = new THREE.BoxGeometry(0.3, 0.018, 0.02);
    // fanale posteriore che gira sulla fiancata
    const wrapGeo = new THREE.BoxGeometry(0.02, 0.1, 0.16);
    const tailGeo = new THREE.BoxGeometry(0.38, 0.13, 0.04);
    const tailBezelGeo = new THREE.BoxGeometry(0.42, 0.17, 0.03);
    const reflGeo = new THREE.BoxGeometry(0.1, 0.035, 0.02);
    const repGeo = new THREE.BoxGeometry(0.012, 0.035, 0.09);
    for (const sx of [1, -1]) {
      const bezel = new THREE.Mesh(bezelGeo, dark);
      bezel.position.set(sx * (W / 2 - 0.26), lampY - 0.005, L / 2 + 0.002);
      body.add(bezel);
      const hl = new THREE.Mesh(headGeo, lights.head);
      hl.position.set(sx * (W / 2 - 0.26), lampY, L / 2 + 0.01);
      body.add(hl);
      for (const dx of [-0.07, 0.07]) {
        const proj = new THREE.Mesh(projGeo, chrome);
        proj.position.set(sx * (W / 2 - 0.26) + dx, lampY + 0.005, L / 2 + 0.032);
        body.add(proj);
      }
      const drl = new THREE.Mesh(drlGeo, lights.head);
      drl.position.set(sx * (W / 2 - 0.26), lampY - 0.072, L / 2 + 0.012);
      body.add(drl);
      // fanale dietro più grande, in una cornice scura: si legge bene da
      // lontano, acceso e spento
      const tBezel = new THREE.Mesh(tailBezelGeo, dark);
      tBezel.position.set(sx * (W / 2 - 0.25), lampY + 0.01, -L / 2 - 0.004);
      body.add(tBezel);
      const tl = new THREE.Mesh(tailGeo, lights.tail);
      tl.position.set(sx * (W / 2 - 0.25), lampY + 0.02, -L / 2 - 0.012);
      body.add(tl);
      // catadiottro rosso sul paraurti dietro
      const refl = new THREE.Mesh(reflGeo, lights.tail);
      refl.position.set(sx * (W / 2 - 0.12), sillY + 0.1, -L / 2 - 0.085);
      body.add(refl);
      // ripetitore laterale della freccia sul parafango davanti: le svolte
      // si vedono anche di fianco
      const rep = new THREE.Mesh(repGeo, sx > 0 ? lights.indR : lights.indL);
      rep.position.set(sx * (W / 2 + 0.006), sillY + (beltY - sillY) * 0.72, L / 2 - b.axleFromEnd + wheelR + 0.18);
      body.add(rep);
      const wrap = new THREE.Mesh(wrapGeo, lights.tail);
      wrap.position.set(sx * (W / 2 + 0.004), lampY + 0.02, -L / 2 + 0.07);
      body.add(wrap);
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
      driver = driverFigure(!!opts.driverVariety);
      const seatZ = b.style === "furgone" ? L / 2 - 1.25 : b.cabinShift + L * b.cabinLen * 0.08;
      driver.position.set(-W * 0.22, beltY - 0.3, seatZ);
      body.add(driver);
    }
    // --- Sedili davanti con i poggiatesta: si vedono dai vetri, anche
    // quello vuoto del passeggero (si fondono in una mesh) ---
    {
      const seatMat = phong(0x26272b, { shininess: 8 });
      const seatZ = b.style === "furgone" ? L / 2 - 1.25 : b.cabinShift + L * b.cabinLen * 0.08;
      for (const sx of [-1, 1]) {
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.5, 0.1), seatMat);
        back.position.set(sx * W * 0.22, beltY - 0.02, seatZ - 0.22);
        back.rotation.x = -0.15; // schienale un po' reclinato
        const rest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.08), seatMat);
        rest.position.set(sx * W * 0.22, beltY + 0.31, seatZ - 0.27);
        body.add(back, rest);
      }
      // 1.0: plancia sotto il parabrezza e divano dietro: dai vetri
      // l'abitacolo non sembra più vuoto (stesso materiale: una mesh sola)
      const dashZ = b.style === "furgone" ? L / 2 - 0.62 : b.cabinShift + L * b.cabinLen * 0.36;
      const dashM = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, 0.16, 0.34), seatMat);
      dashM.position.set(0, beltY - 0.02, dashZ);
      body.add(dashM);
      if (b.style !== "furgone" && b.style !== "coupe") {
        const benchBack = new THREE.Mesh(new THREE.BoxGeometry(W * 0.78, 0.42, 0.1), seatMat);
        benchBack.position.set(0, beltY - 0.04, seatZ - 0.95);
        benchBack.rotation.x = -0.2;
        body.add(benchBack);
      }
    }
    // --- Fasci dei fari col buio (solo l'auto di chi gioca) ---
    const beams = [];
    if (!opts.driverVariety) {
      for (const sx of [1, -1]) {
        const bm = headBeam();
        bm.position.set(sx * (W / 2 - 0.26), beltY - 0.12, L / 2 + 0.03);
        body.add(bm);
        beams.push(bm);
      }
    }

    // --- Passaruota scuri sopra le ruote (seguono la cassa) ---
    {
      const aGeo = archGeo(wheelR * 1.12, wheelW + 0.06);
      const az = L / 2 - b.axleFromEnd;
      for (const z of [az, -az]) {
        for (const sx of [-1, 1]) {
          const a = new THREE.Mesh(aGeo, archMat);
          a.position.set(sx * (W / 2 - wheelW / 2 + 0.02), wheelR, z);
          body.add(a);
        }
      }
    }

    // --- Ruote: perno di sterzo → rotolamento (gomma, cerchio, razze) ---
    const tireGeo = new THREE.CylinderGeometry(wheelR, wheelR, wheelW, 22);
    const axleZ = L / 2 - b.axleFromEnd;
    const wheels = [];
    const discs = opts.driverVariety ? null : { front: discGlowMat(), rear: discGlowMat(), rings: [] };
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
        const rim = rimFor(opts.rims, wheelR, wheelW, chrome, trim);
        spin.add(rim);
        // in velocità le razze diventano un disco sfocato (niente effetto
        // stroboscopico di razze ferme o che girano al contrario); i cerchi
        // pieni e i copricerchi non ne hanno bisogno
        let blur = null;
        if (opts.rims !== "pieni" && opts.rims !== "copricerchio") {
          blur = new THREE.Mesh(blurWheelGeo(wheelR, wheelW), blurWheelMat());
          blur.rotation.z = Math.PI / 2;
          blur.visible = false;
          pivot.add(blur);
        }
        // disco del freno rovente: alone rosso attorno al cerchio, acceso
        // dopo le frenate forti (solo l'auto di chi gioca)
        if (discs) {
          const ring = new THREE.Mesh(discGlowGeo(wheelR), z > 0 ? discs.front : discs.rear);
          ring.position.x = sx * (wheelW / 2 + 0.012);
          ring.rotation.y = sx * (Math.PI / 2);
          ring.visible = false;
          pivot.add(ring);
          discs.rings.push(ring);
        }
        tilt.add(pivot);
        wheels.push({ pivot, spin, front: z > 0, baseY: wheelR, rim, blur });
        contact.push(addContact(root, sx * (W / 2 - wheelW / 2 + 0.02), z, wheelW * 1.7, wheelR * 1.5));
      }
    }

    // --- Ombra ---
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(W * 1.35, L * 1.15),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    shadow.userData.size = [W * 1.35, L * 1.15, roofY];
    root.add(shadow);
    // ombra più scura sotto il pianale, tra le ruote
    contact.push(addContact(root, 0, 0, W * 0.9, L * 0.75));
    // riflesso rosso degli stop sull'asfalto
    const brakeGlow = brakeGlowMesh(W * 1.5, 3.2);
    brakeGlow.position.set(0, 0.03, -L / 2 - 1.3);
    root.add(brakeGlow);

    for (const d of detachable) {
      d.parent = d.mesh.parent;
      d.position = d.mesh.position.clone();
      d.rotation = d.mesh.rotation.clone();
    }
    mergeStatic(body, new Set([lower, ...detachable.map((d) => d.mesh), ...beams]));
    // fiammate e nitro dagli scarichi (dopo la fusione: restano separate)
    const flames = opts.driverVariety ? null : exhaustFlames(body, exhaustPts);
    const antennaState = antennaPivot ? { pivot: antennaPivot, ax: 0, vx: 0, az: 0, vz: 0 } : null;

    return { root, tilt, body, wheels, wipers, driver, lights, paint, plateMat, lower, lowerOriginal, model, detachable, shadow, emergency, contact, sheen, brakeGlow, beams, exhaustPts, flames, discs, antenna: antennaState };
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
    // forcellone fino al mozzo dietro, catena, pedane
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, half - 0.05), chrome);
    arm.position.set(-0.12, (0.42 + r) / 2, -(half + 0.05) / 2);
    arm.rotation.x = -Math.atan2(0.42 - r, half - 0.05); // davanti più alto
    const chain = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.1, half - 0.1), dark);
    chain.position.set(-0.17, (0.42 + r) / 2, -(half + 0.05) / 2);
    chain.rotation.x = arm.rotation.x;
    body.add(arm, chain);
    for (const sx of [1, -1]) {
      const peg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.025, 0.04), dark);
      peg.position.set(sx * 0.2, 0.36, -0.2);
      body.add(peg);
    }
    // cupolino trasparente sopra il faro
    const screen = new THREE.Mesh(
      taperedBox(0.32, 0.22, 0.03, 0.8, 1, 0),
      phong(0x9fb8c8, { shininess: 140, specular: 0xffffff, transparent: true, opacity: 0.45 })
    );
    screen.position.set(0, 1.14, 0.74);
    screen.rotation.x = -0.55;
    body.add(screen);
    // parafango dietro con il portatarga
    const hugger = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.36), paint);
    hugger.position.set(0, 0.78, -0.98);
    hugger.rotation.x = -0.35; // scende verso il retro
    body.add(hugger);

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
      const rimD = opts.rims || "5 razze";
      const rim = rimFor(rimD, r, b.wheelW, chrome, dark);
      spin.add(rim);
      let blur = null;
      if (rimD !== "pieni" && rimD !== "copricerchio") {
        blur = new THREE.Mesh(blurWheelGeo(r, b.wheelW), blurWheelMat());
        blur.rotation.z = Math.PI / 2;
        blur.visible = false;
        pivot.add(blur);
      }
      if (z > 0) {
        const fork = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.7, 0.05), chrome);
        fork.position.set(0, 0.32, -0.06);
        fork.rotation.x = -0.35;
        pivot.add(fork);
        bars = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.04, 0.04), dark);
        bars.position.set(0, 0.72, -0.25);
        pivot.add(bars);
        // specchietti sulle estremità del manubrio
        for (const sx of [1, -1]) {
          const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.16, 0.015), dark);
          stalk.position.set(sx * 0.28, 0.8, -0.25);
          stalk.rotation.z = -sx * 0.25;
          const mir = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.025), dark);
          mir.position.set(sx * 0.31, 0.88, -0.25);
          pivot.add(stalk, mir);
        }
        // parafango davanti: sterza con la ruota ma non gira
        const guard = new THREE.Mesh(archGeo(r * 1.12, 0.13), paint);
        guard.scale.z = 0.75;
        pivot.add(guard);
        mergeStatic(pivot);
      }
      tilt.add(pivot);
      wheels.push({ pivot, spin, front: z > 0, baseY: r, rim, blur });
    }

    // Motociclista: anche sulla sella, busto chino, mani sul manubrio e
    // piedi sulle pedane (angoli calcolati per queste misure).
    let driver = null;
    if (opts.driver && window.Meshes) {
      const p = window.Meshes.person({ shirt: 0x222222, pants: 0x222222, helmet: true, height: 1, rider: true });
      p.root.scale.setScalar(0.95);
      if (p.hips) {
        p.root.position.set(0, 0.98 - 0.88 * 0.95, -0.3);
        const lean = 0.6;
        p.hips.rotation.x = lean;
        for (const l of p.legs) {
          l.hip.rotation.x = -0.854 - lean;
          l.knee.rotation.x = 1.44;
          // stivale appoggiato sulla pedana, non di punta
          if (l.foot) l.foot.rotation.x = -(lean + l.hip.rotation.x + l.knee.rotation.x);
        }
        for (const a of p.arms) a.rotation.x = -0.858 - lean;
        for (const e of p.elbows) e.rotation.x = -0.2;
        p.neck.rotation.x = -0.45; // guarda la strada, non il serbatoio
      } else {
        p.root.position.set(0, -0.05, -0.25);
        p.root.rotation.x = 0.55; // chino sul serbatoio
        p.arms[0].rotation.x = -1.2;
        p.arms[1].rotation.x = -1.2;
      }
      body.add(p.root);
      driver = p.root;
    }

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, b.L * 1.15),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    shadow.userData.size = [0.9, b.L * 1.15, 1.3];
    root.add(shadow);
    mergeStatic(body, new Set([tank]));
    // bocca della marmitta (in fondo al tubo inclinato)
    const exhaustPts = [[0.18, 0.41, -0.9]];
    const flames = opts && opts.driverVariety ? null : exhaustFlames(body, exhaustPts);
    const contact = [addContact(root, 0, half, b.wheelW * 1.8, r * 1.4), addContact(root, 0, -half, b.wheelW * 1.8, r * 1.4)];
    const brakeGlow = brakeGlowMesh(1.0, 2.2);
    brakeGlow.position.set(0, 0.03, -b.L / 2 - 0.9);
    root.add(brakeGlow);

    return {
      root, tilt, body, wheels, wipers: [], driver, lights, paint, plateMat,
      lower: tank, lowerOriginal: tankGeo.attributes.position.array.slice(), model, detachable: [], shadow, bike: true, contact, brakeGlow, beams: [], exhaustPts, flames,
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
      // 1.0: lamiera accartocciata, non una conca liscia: ogni vertice
      // rientra un po' di più o di meno (pieghe fisse per punto, niente caso)
      const crease = 0.7 + 0.6 * (0.5 + 0.5 * Math.sin(x * 23.1 + z * 17.3 + pos.getY(i) * 31.7));
      const fall = 1 - d / radius;
      const k = depth * fall * Math.sqrt(fall) * crease;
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
    // stessi numeri di GeoOrigin (geo.js)
    const M_PER_DEG_LAT = (Math.PI / 180) * 6378137;
    const mPerDegLng = M_PER_DEG_LAT * Math.cos((originLat * Math.PI) / 180);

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
    // riflesso del cielo (ricalcolato ogni mezzo secondo)
    const skyColor = new THREE.Color(0xdce9ff);
    let skyOp = 0.22;
    let skyAge = 1;
    let skyCar = null;
    // scarico: scoppiettii (stessa regola di audio.js), avviamento, fumo
    const fx = { prevGas: 0, popsLeft: 0, popTimer: 0, flameT: 0, prevOn: null, startT: 0, acc: 0, coldAge: 9, cold: 0 };
    let trailer = null; // mesh del rimorchio (se la fisica lo espone)

    // Effetti 1.1 dell'auto di chi gioca: ombra che segue il sole, antenna
    // che oscilla, dischi roventi, fumo e fiammate dallo scarico, nitro,
    // rimorchio. Legge la fisica da state.phys (l'oggetto auto del gioco) e
    // l'acceleratore da state.gas; senza, fa solo quello che può.
    function updateExtras(c, dt, now) {
      const ph = state.phys || null;
      const upright = Math.abs(state.tilt) < (c.bike ? 0.9 : 0.3);
      const shown = pose.visible && c.root.visible;
      const head = carPose.headingRad;
      const ch = Math.cos(head);
      const sh = Math.sin(head);
      const w = window.World && window.World.current;

      // --- Ombra: si allunga dalla parte opposta al sole, più lunga col
      // sole basso; all'ombra dei palazzi, sotto le nuvole, di notte e in
      // galleria resta sotto l'auto, morbida ---
      const shd = c.shadow;
      if (shd && shd.userData.size) {
        const [bw, bl, H] = shd.userData.size;
        const sd = state.sunDir;
        const hh = Math.hypot(sd[0], sd[2]) || 1;
        let el = w && typeof w.sunElevation === "number" && isFinite(w.sunElevation) ? w.sunElevation : Math.atan2(sd[1], hh);
        let k = el > 0.05 ? Math.min(1, (el - 0.05) / 0.1) : 0;
        if (state.night) k = 0;
        k *= Math.max(0, Math.min(1, state.shade));
        if (w && typeof w.cloudShade === "number") k *= 1 - 0.7 * Math.max(0, Math.min(1, w.cloudShade));
        const target = k * Math.min(4, (H * 0.9) / Math.tan(Math.max(0.12, el)));
        shd.userData.len = (shd.userData.len || 0) + (target - (shd.userData.len || 0)) * Math.min(1, 3 * dt);
        const len = shd.userData.len;
        const dE = -sd[0] / hh;
        const dN = -sd[2] / hh;
        const lx = dE * ch - dN * sh;
        const lz = dE * sh + dN * ch;
        shd.position.set(lx * len * 0.5, 0.02, lz * len * 0.5);
        shd.scale.set(1 + (Math.abs(lx) * len) / bw, 1 + (Math.abs(lz) * len) / bl, 1);
        shd.material.opacity = 0.85 + 0.15 * k;
      }

      // --- Antenna: molla smorzata spinta da frenate, accelerazioni e
      // curve; in velocità si piega un poco all'indietro ---
      const an = c.antenna;
      if (an) {
        let ax;
        let ay;
        let spd;
        if (ph) {
          ax = ph.ax || 0;
          ay = ph.ay || 0;
          spd = Math.abs(ph.u || 0);
        } else {
          ax = -state.pitch / 0.0098;
          ay = state.roll / 0.0084;
          spd = 0;
        }
        const tx = Math.max(-0.35, Math.min(0.35, -ax * 0.025)) - Math.min(0.35, spd * spd * 0.00025);
        const tz = Math.max(-0.35, Math.min(0.35, ay * 0.022));
        const K = 140;
        const D = 3.2;
        an.vx += (K * (tx - an.ax) - D * an.vx) * dt;
        an.ax += an.vx * dt;
        an.vz += (K * (tz - an.az) - D * an.vz) * dt;
        an.az += an.vz * dt;
        // scossoni della cassa sui dossi
        if (ph && ph.heaveVel) an.vx += ph.heaveVel * 1.5 * dt;
        if (!isFinite(an.ax) || !isFinite(an.vx) || !isFinite(an.az) || !isFinite(an.vz)) an.ax = an.vx = an.az = an.vz = 0;
        an.pivot.rotation.x = -0.35 + an.ax;
        an.pivot.rotation.z = an.az;
      }

      // --- Dischi dei freni: si scaldano con brakeTemp della fisica e si
      // raffreddano piano (il colore va dal rosso scuro all'arancio) ---
      const ds = c.discs;
      if (ds) {
        const bt = ph && typeof ph.brakeTemp === "number" && isFinite(ph.brakeTemp) ? ph.brakeTemp : 0;
        ds.heat = (ds.heat || 0) + (bt - (ds.heat || 0)) * Math.min(1, (bt > (ds.heat || 0) ? 2 : 0.6) * dt);
        const g = Math.max(0, Math.min(1, (ds.heat - 0.08) / 0.32));
        const on = g > 0.01 && shown && upright;
        for (const r of ds.rings) r.visible = on;
        if (on) {
          ds.front.opacity = g * 0.85;
          ds.rear.opacity = g * 0.5;
          ds.front.color.setRGB(1, 0.12 + 0.3 * g, 0.03 * g);
          ds.rear.color.setRGB(1, 0.1 + 0.2 * g, 0.02 * g);
        }
      }

      // --- Scarico ---
      const pts = c.exhaustPts;
      const engineOn = !!ph && ph.engineOn !== false && ph.rpm !== 0;
      if (ph && fx.prevOn !== true && engineOn) fx.startT = 1.6; // avviamento
      if (ph) fx.prevOn = engineOn;
      const gas = typeof state.gas === "number" ? Math.abs(state.gas) : ph ? Math.abs(ph.throttleEff || 0) : 0;
      // fiammata: stessa condizione degli scoppiettii in audio.js (via il
      // gas di colpo da alti giri), un lampo corto per ogni scoppio
      if (engineOn && fx.prevGas > 0.6 && gas < 0.1 && ph.rpm > 5200 && Math.random() < 0.35) {
        fx.popsLeft = 1 + Math.floor(Math.random() * 2);
        fx.popTimer = 0.05;
      }
      fx.prevGas = gas;
      if (fx.popsLeft > 0) {
        fx.popTimer -= dt;
        if (fx.popTimer <= 0) {
          fx.flameT = 0.07 + Math.random() * 0.04;
          fx.popsLeft -= 1;
          fx.popTimer = 0.06 + Math.random() * 0.12;
        }
      }
      fx.flameT = Math.max(0, fx.flameT - dt);
      const nitro = engineOn && !!(ph.nitro && ph.nitro.active);
      if (c.flames) {
        for (const f of c.flames) {
          const lit = shown && upright && (nitro || fx.flameT > 0);
          f.g.visible = lit;
          if (!lit) continue;
          if (f.nitro !== nitro) {
            f.nitro = nitro;
            f.outer.material = flameMaterial(nitro ? NITRO_OUT : FLAME_OUT);
            f.inner.material = flameMaterial(nitro ? NITRO_IN : FLAME_IN);
          }
          const len = nitro ? 0.55 + 0.3 * Math.random() : 0.2 + 0.18 * Math.random();
          const rad = nitro ? 0.05 + 0.015 * Math.random() : 0.04 + 0.02 * Math.random();
          f.outer.scale.set(rad, rad, len);
          f.inner.scale.set(rad * 0.55, rad * 0.55, len * 0.6);
        }
      }
      // fumo: all'avvio, in accelerazione forte (più scuro col diesel),
      // vapore bianco col freddo o a motore freddo, quasi fermi
      const eff = layer.effects;
      if (eff && eff.exhaust && pts && pts.length && engineOn && shown && upright) {
        fx.coldAge += dt;
        if (fx.coldAge > 1) {
          fx.coldAge = 0;
          fx.cold = coldNow();
        }
        const spd = Math.abs(ph.u || 0);
        const engCold = typeof ph.engineTemp === "number" ? Math.max(0, 1 - ph.engineTemp / 0.35) : 0;
        const coldK = Math.max(fx.cold, engCold * 0.6);
        const diesel = (ph.throttleLag || 0) > 0.15;
        let rate = 0;
        let amount = 0;
        let color = 0xeeeeee;
        if (fx.startT > 0) {
          fx.startT -= dt;
          rate = 3 + 12 * Math.max(0, fx.startT / 1.6);
          amount = 0.45;
          color = diesel ? 0x8a8a8a : 0xd4d4d4;
        }
        if (gas > 0.8 && spd < 22 && (ph.ax || 0) > 1.5) {
          const r2 = diesel ? 14 : 7;
          if (r2 > rate) {
            rate = r2;
            amount = diesel ? 0.5 : 0.3;
            color = diesel ? 0x5c5c5c : 0xa6a6a6;
          }
        }
        if (coldK > 0.05 && spd < 16) {
          const r3 = 2 + 6 * coldK;
          if (r3 > rate) {
            rate = r3;
            amount = 0.15 + 0.3 * coldK;
            color = 0xf0f0f0;
          }
        }
        fx.acc = Math.min(4, fx.acc + rate * dt);
        while (fx.acc >= 1) {
          fx.acc -= 1;
          const p = pts[Math.floor(Math.random() * pts.length)];
          const ex = carPose.x + p[0] * ch + p[2] * sh;
          const ey = carPose.y - p[0] * sh + p[2] * ch;
          eff.exhaust(ex, ey, amount, -sh * 1.5, -ch * 1.5, Math.max(0.15, p[1]), color);
        }
      } else {
        fx.acc = 0;
        if (fx.startT > 0) fx.startT -= dt;
      }

      // --- Rimorchio (car.trailer della fisica: centro, direzione come
      // l'auto, misure in metri) ---
      const tr = ph && ph.trailer;
      if (tr && tr.attached && isFinite(tr.x) && isFinite(tr.y) && isFinite(tr.theta) && layer.scene) {
        const len = Math.max(1.2, Math.min(8, tr.length || 3));
        const wid = Math.max(0.8, Math.min(2.5, tr.width || 1.6));
        if (!trailer || trailer.len !== len || trailer.wid !== wid) {
          if (trailer) layer.scene.remove(trailer.root);
          trailer = buildTrailerMesh(len, wid);
          trailer.px = tr.x;
          trailer.py = tr.y;
          trailer.bar.rotation.order = "YXZ";
          layer.scene.add(trailer.root);
        }
        const T = trailer;
        const ct = Math.cos(tr.theta);
        const st = Math.sin(tr.theta);
        T.root.visible = true;
        T.root.position.set(tr.x - pose.x, 0, tr.y - pose.y);
        T.root.rotation.set(0, tr.theta, 0);
        // ruote: girano con la strada fatta lungo il rimorchio
        const mv = (tr.x - T.px) * st + (tr.y - T.py) * ct;
        T.px = tr.x;
        T.py = tr.y;
        if (Math.abs(mv) < 5) for (const wh of T.wheels) wh.rotation.x += mv / 0.29;
        // timone dal muso del rimorchio al gancio dietro l'auto
        const back = (c.model.body.L || 4) / 2 + 0.1;
        const hx = carPose.x - sh * back - tr.x;
        const hy = carPose.y - ch * back - tr.y;
        const lx = hx * ct - hy * st;
        const lz = hx * st + hy * ct;
        const y0 = T.bedY - 0.08;
        const vx = lx;
        const vy = 0.42 - y0;
        const vz = lz - len / 2;
        const d = Math.hypot(vx, vy, vz);
        if (d > 0.05 && d < 4) {
          T.bar.visible = true;
          T.bar.position.set(vx / 2, y0 + vy / 2, len / 2 + vz / 2);
          T.bar.scale.z = d;
          T.bar.rotation.set(-Math.atan2(vy, Math.hypot(vx, vz)), Math.atan2(vx, vz), 0);
        } else {
          T.bar.visible = false;
        }
        T.tail.emissiveIntensity = state.brake ? 2.2 : state.night ? 0.9 : 0.4;
      } else if (trailer) {
        trailer.root.visible = false;
      }
    }

    const layer = {
      id: "car-3d",
      type: "custom",
      renderingMode: "3d",

      onAdd(map, gl) {
        this.camera = new THREE.Camera();
        this.scene = new THREE.Scene();
        // La scena ha x verso est, y in su e z verso NORD: è lo specchio di un
        // sistema destrorso. Three.js decide quali facce sono "davanti" dal
        // determinante della matrice dell'oggetto e non vede lo specchio che sta
        // nella proiezione: così nascondeva le facce davanti e mostrava quelle
        // di dietro (modelli "rivoltati"). Uno specchio sulla scena (z × −1),
        // annullato da uno uguale nella proiezione (render), lascia ogni cosa al
        // suo posto ma fa girare le facce dal verso giusto.
        this.scene.scale.set(1, 1, -1);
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

        // Centro della scena sulla mappa con la STESSA conversione del gioco
        // (geo.js, equirettangolare sull'origine). Prima si usava una scala di
        // Mercator fissa presa all'origine: lontano qualche km (dopo "Porta
        // l'auto qui") i due conti divergevano di metri e l'auto 3D finiva
        // spostata rispetto a strade, fari e luci disegnati sulla mappa.
        const plng = originLng + pose.x / mPerDegLng;
        const plat = originLat + pose.y / M_PER_DEG_LAT;
        const pm = mapboxgl.MercatorCoordinate.fromLngLat([plng, plat], 0);
        const pn = mapboxgl.MercatorCoordinate.fromLngLat([plng, plat + 0.001], 0);
        const sx = 1 / (360 * mPerDegLng); // Mercator x per metro del gioco (costante)
        const sy = (pm.y - pn.y) / (0.001 * M_PER_DEG_LAT); // Mercator y per metro (verso nord)
        const sz = pm.meterInMercatorCoordinateUnits(); // altezze: metri veri
        const rotationX = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(1, 0, 0), Math.PI / 2);
        const m = new THREE.Matrix4().fromArray(matrix);
        const l = new THREE.Matrix4()
          .makeTranslation(pm.x, pm.y, pm.z)
          .scale(new THREE.Vector3(sx, sy, sz));
        l.multiply(rotationX);
        l.scale({ x: 1, y: 1, z: -1 }); // annulla lo specchio della scena (vedi onAdd)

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
          setWheelBlur(w, state.wheelSpinRate);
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
        if (c.lights.stop) c.lights.stop.emissiveIntensity = state.brake ? 2.4 : 0;
        // col buio: fasci dei fari davanti, stop che arrossano l'asfalto dietro
        const upright = Math.abs(state.tilt) < (c.bike ? 0.9 : 0.3);
        if (c.beams) for (const bm of c.beams) bm.visible = state.night && upright;
        if (c.brakeGlow) c.brakeGlow.visible = state.night && state.brake && upright;
        // riflesso del cielo: colore e forza secondo l'ora (alba, giorno,
        // tramonto, notte), le nuvole e la galleria; lo sporco lo spegne.
        // La vernice prende un filo del colore del cielo nel lucido.
        skyAge += dt;
        if (skyAge > 0.5 || c !== skyCar) {
          skyAge = 0;
          skyCar = c;
          skyOp = skyLook(skyColor, state.night);
          if (c.sheen) c.sheen.color.copy(skyColor);
          const fin = c.paint.userData.finish;
          if (fin && c.paint.specular) c.paint.specular.setHex(fin.specular).lerp(skyColor, 0.45).multiplyScalar(0.4 + 2.6 * skyOp);
        }
        if (c.sheen) c.sheen.opacity = skyOp * (1 - 0.8 * state.dirt);
        updateExtras(c, dt, now);
        // ombre a contatto: solo con le ruote a terra
        if (c.contact) {
          const grounded = Math.abs(state.tilt) < (c.bike ? 0.9 : 0.12);
          for (const m of c.contact) m.visible = grounded && pose.visible;
        }
        // chi guida gira la testa verso la curva
        if (c.driver && c.driver.userData.neck) {
          const nk = c.driver.userData.neck;
          nk.rotation.y += (state.steer * 0.9 - nk.rotation.y) * Math.min(1, 4 * dt);
        }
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

        // Con lo specchio della scena (vedi onAdd) le scritte disegnate sulle
        // texture (targhe, numeri delle linee, cartelli) si leggerebbero al
        // contrario. Ogni mezzo secondo le texture nuove si girano in
        // orizzontale, una volta sola ciascuna.
        this.flipAge = (this.flipAge || 1) + dt;
        if (this.flipAge > 0.5) {
          this.flipAge = 0;
          this.scene.traverse((o) => {
            if (!o.isMesh && !o.isSprite) return;
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            for (const mt of mats) {
              const tex = mt && mt.map;
              if (!tex || tex.userData.tcFlipped) continue;
              tex.userData.tcFlipped = true;
              tex.offset.x = 1 - tex.offset.x;
              tex.repeat.x = -tex.repeat.x;
            }
          });
        }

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
    mergeStatic,
    setWheelBlur,
    // stato dell'auto di chi gioca (frecce, buio, freno): lo legge l'abitacolo
    lastState: null,
    FINISHES,
    RIMS: ["3 razze", "5 razze", "multirazze", "pieni"],
    attach(map, originLng, originLat) {
      const { layer, pose, carPose, state, config, updaters, loose } = createCar3DLayer(originLng, originLat);
      map.addLayer(layer);
      window.Car3D.lastState = state;
      // latitudine della partenza: dice in che emisfero siamo (stagioni)
      window.Car3D.originLat = originLat;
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
