// ============================================================================
// EFFETTI 3D — fumo delle gomme e del motore rotto, scintille, spruzzi
// d'acqua e nebbiolina, foglie e fogli che volano, detriti degli incidenti,
// polvere, lampi delle scintille, braci del motore in fiamme, anello di
// polvere negli urti forti, nella stessa scena dell'auto.
// Le particelle stanno ferme nel mondo: la scena è centrata sull'auto, quindi
// ogni particella si ridisegna a (posizione nel mondo − posizione dell'auto).
// Assi della scena: x = est, y = alto, z = nord (metri).
// Si usano piccole sfere e cubetti, non sprite: con la telecamera di Mapbox
// gli sprite non si girerebbero verso chi guarda.
// ============================================================================

(function () {
  const SMOKE_MAX = 90;
  const SPARK_MAX = 70;
  const SPRAY_MAX = 120;
  const LEAF_MAX = 60;
  const DEBRIS_MAX = 160;
  const LEAF_COLORS = [0xc8792a, 0xa3561c, 0xd9a431, 0x7d8a2e, 0xf2f0e6, 0xe8e4d8];
  // 1.0: foglie secondo la stagione (i fogli di carta ci sono sempre)
  const LEAVES_BY_SEASON = {
    autunno: [0xc8792a, 0xa3561c, 0xd9a431, 0x8a4a1c, 0xb8862a],
    inverno: [0x7a5a3a, 0x8a6a48, 0x6a5040],
    primavera: [0x8dbb4a, 0x6fa03a, 0xf2d8e0, 0xa9c95a],
    estate: [0x5f8f2e, 0x4a7a26, 0x7d8a2e, 0x9a9a40],
  };
  const PAPER = [0xf2f0e6, 0xe8e4d8];
  const DUST_COLOR = 0xb09a78;
  // il mondo attuale (meteo, buio, neve a terra), se c'è
  const worldNow = () => (window.World && window.World.current) || null;
  function seasonNow() {
    const lat = window.Car3D && typeof window.Car3D.originLat === "number" ? window.Car3D.originLat : 1;
    let m = new Date().getMonth();
    if (lat < 0) m = (m + 6) % 12;
    return m >= 8 && m <= 10 ? "autunno" : m === 11 || m <= 1 ? "inverno" : m <= 4 ? "primavera" : "estate";
  }

  function create(scene) {
    // --- Fumo: compare piano, si allarga sempre più lento, gira su se
    // stesso, sale frenando, schiarisce e si dissolve ---
    const smokeGeo = new THREE.IcosahedronGeometry(0.5, 1);
    const smoke = [];
    for (let i = 0; i < SMOKE_MAX; i++) {
      const mat = new THREE.MeshLambertMaterial({ color: 0xe4e4e4, transparent: true, opacity: 0, depthWrite: false });
      const m = new THREE.Mesh(smokeGeo, mat);
      m.visible = false;
      scene.add(m);
      smoke.push({ mesh: m, life: 0, max: 1, wx: 0, wy: 0, h: 0, vx: 0, vy: 0, vh: 0, size: 1, alpha: 0, spin: 0, base: new THREE.Color(), fadeTo: new THREE.Color(), dust: false });
    }
    const SMOKE_LIGHT = new THREE.Color(0xf2f2f2);
    // --- Scintille: strisce allungate nel verso del moto, da bianche a
    // rosse mentre si raffreddano, rimbalzano sull'asfalto ---
    const sparkGeo = new THREE.BoxGeometry(0.025, 0.025, 0.2);
    const sparkMats = [
      new THREE.MeshBasicMaterial({ color: 0xfff6d0 }), // appena nate
      new THREE.MeshBasicMaterial({ color: 0xffc04a }),
      new THREE.MeshBasicMaterial({ color: 0xff7a1a }),
      new THREE.MeshBasicMaterial({ color: 0xc0300a }), // quasi spente
    ];
    const sparks = [];
    for (let i = 0; i < SPARK_MAX; i++) {
      const m = new THREE.Mesh(sparkGeo, sparkMats[0]);
      m.visible = false;
      scene.add(m);
      sparks.push({ mesh: m, life: 0, max: 1, wx: 0, wy: 0, h: 0, vx: 0, vy: 0, vh: 0 });
    }
    const zAxis = new THREE.Vector3(0, 0, 1);
    const tmpV = new THREE.Vector3();
    // --- Spruzzi d'acqua dalle ruote: gocce che ricadono e si spiaccicano ---
    const sprayGeo = new THREE.IcosahedronGeometry(0.18, 0);
    const spray = [];
    for (let i = 0; i < SPRAY_MAX; i++) {
      const m = new THREE.Mesh(sprayGeo, new THREE.MeshLambertMaterial({ color: 0xdfe8f2, transparent: true, opacity: 0, depthWrite: false }));
      m.visible = false;
      scene.add(m);
      spray.push({ mesh: m, life: 0, max: 1, wx: 0, wy: 0, h: 0, vx: 0, vy: 0, vh: 0, splat: 0 });
    }
    // --- Foglie e fogli di carta: planano ondeggiando come un pendolo ---
    const leafGeo = new THREE.PlaneGeometry(0.14, 0.1);
    const leaves = [];
    for (let i = 0; i < LEAF_MAX; i++) {
      const m = new THREE.Mesh(leafGeo, new THREE.MeshLambertMaterial({ color: LEAF_COLORS[i % LEAF_COLORS.length], side: THREE.DoubleSide }));
      m.visible = false;
      scene.add(m);
      leaves.push({ mesh: m, life: 0, wx: 0, wy: 0, h: 0, vx: 0, vy: 0, vh: 0, spin: 0, sway: 0, swayF: 2 });
    }
    // --- Detriti: schegge di vetro, pezzi di plastica e di fanale che
    // girano in aria, rimbalzano e restano a terra (i più vecchi spariscono
    // affondando piano, non di colpo) ---
    const shardGeos = [new THREE.BoxGeometry(0.08, 0.01, 0.06), new THREE.BoxGeometry(0.13, 0.025, 0.08), new THREE.BoxGeometry(0.05, 0.008, 0.12)];
    const glassMat = new THREE.MeshPhongMaterial({ color: 0xbfe0f0, shininess: 140, specular: 0xffffff, transparent: true, opacity: 0.8 });
    const plasticMat = new THREE.MeshPhongMaterial({ color: 0x1a1a1a, shininess: 20 });
    const lampMat = new THREE.MeshPhongMaterial({ color: 0xc02018, shininess: 90, specular: 0x666666, transparent: true, opacity: 0.85 });
    const debris = [];
    for (let i = 0; i < DEBRIS_MAX; i++) {
      const kind = i % 3;
      const m = new THREE.Mesh(shardGeos[kind], kind === 1 ? plasticMat : i % 7 === 0 ? lampMat : glassMat);
      m.visible = false;
      scene.add(m);
      debris.push({ mesh: m, wx: 0, wy: 0, h: 0, vx: 0, vy: 0, vh: 0, moving: false, age: 0, used: false, rx: 0, rz: 0, bounces: 0 });
    }
    // --- Lampo dove nascono le scintille: bagliore caldo che dura un attimo ---
    const FLASH_MAX = 8;
    const flashGeo = new THREE.IcosahedronGeometry(0.25, 1);
    const flashes = [];
    for (let i = 0; i < FLASH_MAX; i++) {
      const m = new THREE.Mesh(flashGeo, new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.visible = false;
      scene.add(m);
      flashes.push({ mesh: m, life: 0, max: 1, wx: 0, wy: 0 });
    }
    // --- Nebbiolina d'acqua dietro le ruote, sul bagnato e in velocità ---
    const MIST_MAX = 40;
    const mistGeo = new THREE.IcosahedronGeometry(0.5, 1);
    const mist = [];
    for (let i = 0; i < MIST_MAX; i++) {
      const m = new THREE.Mesh(mistGeo, new THREE.MeshLambertMaterial({ color: 0xe6edf3, transparent: true, opacity: 0, depthWrite: false }));
      m.visible = false;
      scene.add(m);
      mist.push({ mesh: m, life: 0, max: 1, wx: 0, wy: 0, h: 0, vx: 0, vy: 0, size: 1, alpha: 0 });
    }
    // --- Braci: dal motore in fiamme (fumo nero e denso) salgono puntini
    // arancioni che ondeggiano, si raffreddano e si spengono ---
    const EMBER_MAX = 40;
    const emberGeo = new THREE.BoxGeometry(0.035, 0.035, 0.035);
    const emberMats = [0xffe08a, 0xffa030, 0xff5a10, 0x9a2008].map((c) => new THREE.MeshBasicMaterial({ color: c }));
    const embers = [];
    for (let i = 0; i < EMBER_MAX; i++) {
      const m = new THREE.Mesh(emberGeo, emberMats[0]);
      m.visible = false;
      scene.add(m);
      embers.push({ mesh: m, life: 0, max: 1, wx: 0, wy: 0, h: 0, vx: 0, vy: 0, vh: 0, ph: 0 });
    }
    // --- Anello di polvere che si allarga a terra negli urti forti ---
    const RING_MAX = 6;
    const ringGeo = new THREE.RingGeometry(0.82, 1, 28);
    const rings = [];
    for (let i = 0; i < RING_MAX; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xd8d0c2, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      scene.add(m);
      rings.push({ mesh: m, life: 0, max: 1, wx: 0, wy: 0 });
    }
    // --- Pioggia che batte sull'asfalto: piccoli cerchi che si allargano e
    // spariscono attorno a chi guida (solo quando piove davvero nel mondo) ---
    const RAIN_MAX = 48;
    const rainGeo = new THREE.RingGeometry(0.6, 1, 14);
    const rainHits = [];
    for (let i = 0; i < RAIN_MAX; i++) {
      const m = new THREE.Mesh(rainGeo, new THREE.MeshBasicMaterial({ color: 0xdfe8f2, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      scene.add(m);
      rainHits.push({ mesh: m, life: 0, max: 1, wx: 0, wy: 0, size: 0.2 });
    }
    let rainNext = 0;
    let rainAcc = 0;
    let flashNext = 0;
    let mistNext = 0;
    let emberNext = 0;
    let ringNext = 0;
    // luminosità di un colore 0xRRGGBB (0..1)
    const lum = (c) => (((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11) / 255;

    let smokeNext = 0;
    let sparkNext = 0;
    let sprayNext = 0;
    let leafNext = 0;
    let debrisNext = 0;

    function smokeAt(x, y, amount, driftX, driftY, color, height) {
      const p = smoke[smokeNext];
      smokeNext = (smokeNext + 1) % SMOKE_MAX;
      p.base.setHex(color || 0xe4e4e4);
      // col buio il fumo chiaro non brilla: lo illuminano solo i fari
      const wn = worldNow();
      if (wn && wn.night && lum(color || 0xe4e4e4) > 0.4) p.base.multiplyScalar(0.55);
      // il fumo scuro schiarisce poco, quello chiaro va verso il bianco
      p.fadeTo.copy(p.base).lerp(SMOKE_LIGHT, 0.35);
      p.mesh.material.color.copy(p.base);
      p.life = p.max = 1.2 + Math.random() * 0.9;
      p.wx = x + (Math.random() - 0.5) * 0.3;
      p.wy = y + (Math.random() - 0.5) * 0.3;
      p.h = height || 0.25;
      p.vx = (driftX || 0) * 0.25 + (Math.random() - 0.5) * 0.6;
      p.vy = (driftY || 0) * 0.25 + (Math.random() - 0.5) * 0.6;
      p.vh = 0.4 + Math.random() * 0.4;
      p.size = 0.4 + amount * 0.5;
      p.alpha = 0.18 + amount * 0.3;
      p.spin = (Math.random() - 0.5) * 1.6;
      p.dust = false;
      p.mesh.rotation.set(Math.random() * 6, Math.random() * 6, 0);
      p.mesh.material.opacity = 0;
      p.mesh.visible = true;
      return p;
    }

    return {
      // Sbuffo di fumo nel punto (x, y) del mondo; amount 0..1
      puff(x, y, amount, driftX, driftY, color, height) {
        smokeAt(x, y, amount, driftX, driftY, color, height);
        // fumo nero e denso = motore in fiamme: qualche brace sale
        if (color !== undefined && amount > 0.6 && lum(color) < 0.25 && Math.random() < 0.5) {
          const e = embers[emberNext];
          emberNext = (emberNext + 1) % EMBER_MAX;
          e.life = e.max = 0.8 + Math.random() * 0.8;
          e.wx = x + (Math.random() - 0.5) * 0.4;
          e.wy = y + (Math.random() - 0.5) * 0.4;
          e.h = (height || 0.25) + 0.1;
          e.vx = (driftX || 0) * 0.3 + (Math.random() - 0.5) * 0.6;
          e.vy = (driftY || 0) * 0.3 + (Math.random() - 0.5) * 0.6;
          e.vh = 1.2 + Math.random() * 1.6;
          e.ph = Math.random() * 6;
          e.mesh.material = emberMats[0];
          e.mesh.visible = true;
        }
      },
      // Nuvoletta dallo scarico (1.1): piccola, leggera, dura poco; amount
      // 0..1, drift = velocità del gas nel mondo (m/s), color 0xRRGGBB.
      // Usa le stesse sfere del fumo (nessun oggetto nuovo).
      exhaust(x, y, amount, driftX, driftY, height, color) {
        const p = smokeAt(x, y, amount, driftX, driftY, color || 0xe6e6e6, height || 0.3);
        p.wx = x + (Math.random() - 0.5) * 0.06;
        p.wy = y + (Math.random() - 0.5) * 0.06;
        p.vx = (driftX || 0) * 0.6 + (Math.random() - 0.5) * 0.3;
        p.vy = (driftY || 0) * 0.6 + (Math.random() - 0.5) * 0.3;
        p.vh = 0.12 + Math.random() * 0.25;
        p.size = 0.1 + amount * 0.22;
        p.alpha = 0.08 + amount * 0.22;
        p.life = p.max = 0.7 + Math.random() * 0.6 + amount * 0.5;
      },
      // Polvere sollevata sullo sterrato o sull'erba: bassa, larga, color
      // terra, ricade presto. amount 0..1
      dust(x, y, amount, driftX, driftY) {
        const p = smokeAt(x, y, amount, driftX, driftY, DUST_COLOR, 0.12);
        p.fadeTo.setHex(0xcbbb9c);
        p.life = p.max = 0.9 + Math.random() * 0.6;
        p.vh = 0.15 + Math.random() * 0.2;
        p.alpha = 0.12 + amount * 0.22;
        p.dust = true;
      },
      // Spruzzo di scintille dal punto (x, y) a mezza altezza
      sparks(x, y, count, dirX, dirY) {
        if (count >= 4) {
          const f = flashes[flashNext];
          flashNext = (flashNext + 1) % FLASH_MAX;
          f.life = f.max = 0.1 + Math.min(0.08, count * 0.003);
          f.wx = x;
          f.wy = y;
          f.mesh.visible = true;
        }
        if (count >= 20) {
          const r = rings[ringNext];
          ringNext = (ringNext + 1) % RING_MAX;
          r.life = r.max = 0.7;
          r.wx = x;
          r.wy = y;
          r.mesh.visible = true;
        }
        for (let i = 0; i < count; i++) {
          const p = sparks[sparkNext];
          sparkNext = (sparkNext + 1) % SPARK_MAX;
          p.life = p.max = 0.25 + Math.random() * 0.35;
          p.wx = x;
          p.wy = y;
          p.h = 0.3 + Math.random() * 0.4;
          const a = Math.random() * Math.PI * 2;
          const sp = 2 + Math.random() * 5;
          p.vx = Math.cos(a) * sp + (dirX || 0);
          p.vy = Math.sin(a) * sp + (dirY || 0);
          p.vh = 1 + Math.random() * 3;
          p.mesh.material = sparkMats[0];
          p.mesh.visible = true;
        }
      },
      // Spruzzo d'acqua da una ruota sul bagnato; speed in m/s
      spray(x, y, speed, driftX, driftY) {
        const p = spray[sprayNext];
        sprayNext = (sprayNext + 1) % SPRAY_MAX;
        p.life = p.max = 0.35 + Math.random() * 0.3;
        p.wx = x + (Math.random() - 0.5) * 0.2;
        p.wy = y + (Math.random() - 0.5) * 0.2;
        p.h = 0.1;
        p.vx = (driftX || 0) * 0.5 + (Math.random() - 0.5) * 1.5;
        p.vy = (driftY || 0) * 0.5 + (Math.random() - 0.5) * 1.5;
        p.vh = 0.8 + Math.min(4, speed * 0.12) * Math.random();
        p.size = 0.6 + Math.min(1.5, speed / 15);
        p.splat = 0;
        // sulla neve le ruote sollevano neve, non acqua
        const wn = worldNow();
        p.snow = !!wn && (wn.snowCover || 0) > 0.3;
        p.mesh.material.color.setHex(p.snow ? 0xf6f8fa : 0xdfe8f2);
        p.mesh.visible = true;
        // sopra i 12 m/s le ruote alzano anche una nebbiolina
        if (speed > 12 && Math.random() < 0.3) {
          const q = mist[mistNext];
          mistNext = (mistNext + 1) % MIST_MAX;
          q.life = q.max = 0.7 + Math.random() * 0.4;
          q.wx = x + (Math.random() - 0.5) * 0.3;
          q.wy = y + (Math.random() - 0.5) * 0.3;
          q.h = 0.25;
          q.vx = (driftX || 0) * 0.6 + (Math.random() - 0.5) * 0.8;
          q.vy = (driftY || 0) * 0.6 + (Math.random() - 0.5) * 0.8;
          q.size = 0.6 + Math.min(1, speed / 30);
          q.alpha = 0.12 * Math.min(1, (speed - 12) / 14);
          q.mesh.material.opacity = 0;
          q.mesh.visible = true;
        }
      },
      // Foglia o foglio di carta che si solleva dal bordo strada
      leaf(x, y, windX, windY) {
        const p = leaves[leafNext];
        leafNext = (leafNext + 1) % LEAF_MAX;
        p.life = 4 + Math.random() * 3;
        p.wx = x;
        p.wy = y;
        p.h = 0.05;
        p.vx = windX + (Math.random() - 0.5) * 2;
        p.vy = windY + (Math.random() - 0.5) * 2;
        p.vh = 1.5 + Math.random() * 2.5;
        p.spin = (Math.random() - 0.5) * 10;
        p.sway = Math.random() * 6;
        p.swayF = 1.8 + Math.random() * 1.6;
        const pal = Math.random() < 0.3 ? PAPER : LEAVES_BY_SEASON[seasonNow()];
        p.mesh.material.color.setHex(pal[Math.floor(Math.random() * pal.length)]);
        p.mesh.scale.setScalar(1);
        p.mesh.visible = true;
      },
      // Detriti di un urto: restano a terra (i più vecchi spariscono)
      debris(x, y, count, vx, vy) {
        for (let i = 0; i < count; i++) {
          const p = debris[debrisNext];
          debrisNext = (debrisNext + 1) % DEBRIS_MAX;
          p.wx = x + (Math.random() - 0.5) * 0.6;
          p.wy = y + (Math.random() - 0.5) * 0.6;
          p.h = 0.3 + Math.random() * 0.4;
          const a = Math.random() * Math.PI * 2;
          const sp = 1 + Math.random() * 4;
          p.vx = Math.cos(a) * sp + (vx || 0) * 0.4;
          p.vy = Math.sin(a) * sp + (vy || 0) * 0.4;
          p.vh = 1 + Math.random() * 2;
          p.moving = true;
          p.used = true;
          p.age = 0;
          p.bounces = 0;
          p.rx = (Math.random() - 0.5) * 24;
          p.rz = (Math.random() - 0.5) * 24;
          p.mesh.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
          p.mesh.scale.setScalar(0.6 + Math.random() * 1.2);
          p.mesh.visible = true;
        }
      },
      update(dt, pose) {
        // gocce che battono a terra attorno alla scena
        const wn = worldNow();
        if (wn && wn.weather === "pioggia") {
          rainAcc += dt * 70 * Math.max(0.3, Math.min(1, wn.weatherLevel || 1));
          while (rainAcc >= 1) {
            rainAcc -= 1;
            const q = rainHits[rainNext];
            rainNext = (rainNext + 1) % RAIN_MAX;
            const a = Math.random() * Math.PI * 2;
            const d = 1.5 + Math.sqrt(Math.random()) * 12;
            q.wx = pose.x + Math.cos(a) * d;
            q.wy = pose.y + Math.sin(a) * d;
            q.life = q.max = 0.28 + Math.random() * 0.15;
            q.size = 0.12 + Math.random() * 0.12;
            q.mesh.material.color.setHex(wn.night ? 0x8a94a0 : 0xdfe8f2);
            q.mesh.visible = true;
          }
        } else {
          rainAcc = 0;
        }
        for (const q of rainHits) {
          if (q.life <= 0) continue;
          q.life -= dt;
          if (q.life <= 0) {
            q.mesh.visible = false;
            continue;
          }
          const age = 1 - q.life / q.max;
          const s = q.size * (0.25 + age * 1.1);
          q.mesh.scale.set(s, s, 1);
          q.mesh.material.opacity = 0.55 * (1 - age);
          q.mesh.position.set(q.wx - pose.x, 0.025, q.wy - pose.y);
        }
        for (const f of flashes) {
          if (f.life <= 0) continue;
          f.life -= dt;
          if (f.life <= 0) {
            f.mesh.visible = false;
            continue;
          }
          const k = f.life / f.max; // 1 → 0
          f.mesh.scale.setScalar(1 + (1 - k) * 2.5);
          f.mesh.material.opacity = 0.85 * k;
          f.mesh.position.set(f.wx - pose.x, 0.45, f.wy - pose.y);
        }
        for (const r of rings) {
          if (r.life <= 0) continue;
          r.life -= dt;
          if (r.life <= 0) {
            r.mesh.visible = false;
            continue;
          }
          const age = 1 - r.life / r.max;
          const s = 0.8 + (1 - (1 - age) * (1 - age)) * 5;
          r.mesh.scale.set(s, s, 1);
          r.mesh.material.opacity = 0.32 * (1 - age);
          r.mesh.position.set(r.wx - pose.x, 0.04, r.wy - pose.y);
        }
        for (const q of mist) {
          if (q.life <= 0) continue;
          q.life -= dt;
          if (q.life <= 0) {
            q.mesh.visible = false;
            continue;
          }
          const age = 1 - q.life / q.max;
          q.wx += q.vx * dt;
          q.wy += q.vy * dt;
          q.h += 0.15 * dt;
          q.vx *= 1 - 1.2 * dt;
          q.vy *= 1 - 1.2 * dt;
          const s = q.size * (1 + age * 2.5);
          q.mesh.scale.set(s, s * 0.6, s);
          q.mesh.position.set(q.wx - pose.x, q.h, q.wy - pose.y);
          q.mesh.material.opacity = q.alpha * Math.min(1, age / 0.15) * Math.pow(1 - age, 1.5);
        }
        for (const e of embers) {
          if (e.life <= 0) continue;
          e.life -= dt;
          if (e.life <= 0) {
            e.mesh.visible = false;
            continue;
          }
          const k = e.life / e.max; // 1 → 0
          e.ph += dt * 7;
          e.vh *= 1 - 0.8 * dt; // sale frenando
          e.wx += (e.vx + Math.sin(e.ph) * 0.35) * dt;
          e.wy += (e.vy + Math.cos(e.ph * 0.8) * 0.35) * dt;
          e.h += e.vh * dt;
          e.mesh.material = emberMats[k > 0.75 ? 0 : k > 0.5 ? 1 : k > 0.25 ? 2 : 3];
          e.mesh.scale.setScalar(0.4 + k * 0.8);
          e.mesh.rotation.y += dt * 5;
          e.mesh.position.set(e.wx - pose.x, e.h, e.wy - pose.y);
        }
        for (const p of spray) {
          if (p.life <= 0) continue;
          p.life -= dt;
          if (p.life <= 0) {
            p.mesh.visible = false;
            continue;
          }
          const age = 1 - p.life / p.max;
          if (p.splat <= 0) {
            p.wx += p.vx * dt;
            p.wy += p.vy * dt;
            p.vh -= 6 * dt;
            p.h += p.vh * dt;
            if (p.h <= 0.02 && p.vh < 0) {
              p.h = 0.02;
              p.splat = 0.001; // tocca terra: si spiaccica
            }
            const s = p.size * (0.6 + age * 1.6);
            p.mesh.scale.set(s, s * 0.7, s);
          } else {
            // goccia spiaccicata: si allarga piatta e sparisce in fretta
            p.splat += dt;
            const s = p.size * (1 + p.splat * 6);
            p.mesh.scale.set(s, 0.12, s);
          }
          p.mesh.position.set(p.wx - pose.x, p.h, p.wy - pose.y);
          p.mesh.material.opacity = (p.snow ? 0.7 : 0.45) * (1 - age) * (p.splat > 0 ? Math.max(0, 1 - p.splat * 4) : 1);
        }
        for (const p of leaves) {
          if (p.life <= 0) continue;
          p.life -= dt;
          if (p.life <= 0) {
            p.mesh.visible = false;
            continue;
          }
          if (p.h > 0.02) {
            p.vh -= 2.2 * dt; // cade piano, planando
            p.vh = Math.max(p.vh, -0.8);
            p.sway += dt * p.swayF;
            // oscilla di lato mentre scende, come un pendolo
            const swing = p.vh < 0 ? Math.cos(p.sway) * 0.9 : 0;
            p.wx += (p.vx + swing * 0.7) * dt;
            p.wy += (p.vy - swing * 0.7) * dt;
            p.vx *= 1 - 0.8 * dt;
            p.vy *= 1 - 0.8 * dt;
            p.h = Math.max(0.01, p.h + (p.vh + (p.vh < 0 ? Math.abs(Math.sin(p.sway)) * 0.3 : 0)) * dt);
            p.mesh.rotation.x += p.spin * dt;
            p.mesh.rotation.y += p.spin * 0.7 * dt;
            p.mesh.rotation.z = Math.sin(p.sway) * 0.6;
          } else {
            p.mesh.rotation.set(-Math.PI / 2, 0, p.mesh.rotation.z);
          }
          // a fine vita si rimpicciolisce invece di sparire di colpo
          if (p.life < 0.6) p.mesh.scale.setScalar(Math.max(0.05, p.life / 0.6));
          p.mesh.position.set(p.wx - pose.x, p.h, p.wy - pose.y);
        }
        for (const p of debris) {
          if (!p.used) continue;
          p.age += dt;
          if (p.moving) {
            p.vh -= 9.81 * dt;
            p.h += p.vh * dt;
            p.wx += p.vx * dt;
            p.wy += p.vy * dt;
            // gira in aria
            p.mesh.rotation.x += p.rx * dt;
            p.mesh.rotation.z += p.rz * dt;
            if (p.h <= 0.015) {
              p.h = 0.015;
              p.vx *= 0.5;
              p.vy *= 0.5;
              p.rx *= 0.4;
              p.rz *= 0.4;
              // un rimbalzo, se arriva veloce
              p.vh = p.bounces < 1 && p.vh < -2 ? -p.vh * 0.3 : 0;
              p.bounces++;
              if (p.vh === 0 && Math.hypot(p.vx, p.vy) < 0.3) {
                p.moving = false;
                // a terra: piatto
                p.mesh.rotation.x = 0;
                p.mesh.rotation.z = 0;
              }
            }
          }
          if (p.age > 300) {
            p.used = false;
            p.mesh.visible = false;
            continue;
          }
          // negli ultimi secondi affonda piano nell'asfalto
          const sink = p.age > 296 ? (p.age - 296) * 0.01 : 0;
          p.mesh.position.set(p.wx - pose.x, p.h - sink, p.wy - pose.y);
        }
        for (const p of smoke) {
          if (p.life <= 0) continue;
          p.life -= dt;
          if (p.life <= 0) {
            p.mesh.visible = false;
            continue;
          }
          const age = 1 - p.life / p.max; // 0 → 1
          p.wx += p.vx * dt;
          p.wy += p.vy * dt;
          p.h += p.vh * dt;
          p.vx *= 1 - 1.5 * dt;
          p.vy *= 1 - 1.5 * dt;
          // sale frenando (la polvere ricade)
          p.vh = p.dust ? p.vh - 0.5 * dt : p.vh * (1 - 0.6 * dt);
          if (p.dust && p.h < 0.05) p.h = 0.05;
          // crescita veloce all'inizio, poi sempre più lenta
          const grow = 1 - (1 - age) * (1 - age);
          const s = p.size * (1 + grow * (p.dust ? 3.6 : 3));
          p.mesh.scale.set(s, s * (p.dust ? 0.55 : 0.8), s);
          p.mesh.rotation.y += p.spin * dt;
          p.mesh.position.set(p.wx - pose.x, p.h, p.wy - pose.y);
          p.mesh.material.color.copy(p.base).lerp(p.fadeTo, age);
          // compare in un attimo, poi svanisce morbido
          const fadeIn = Math.min(1, age / 0.12);
          p.mesh.material.opacity = p.alpha * fadeIn * Math.pow(1 - age, 1.5);
        }
        for (const p of sparks) {
          if (p.life <= 0) continue;
          p.life -= dt;
          if (p.life <= 0) {
            p.mesh.visible = false;
            continue;
          }
          p.wx += p.vx * dt;
          p.wy += p.vy * dt;
          p.vh -= 9.81 * dt;
          p.h += p.vh * dt;
          if (p.h <= 0.02 && p.vh < 0) {
            // rimbalza sull'asfalto perdendo forza
            p.h = 0.02;
            p.vh = -p.vh * 0.35;
            p.vx *= 0.7;
            p.vy *= 0.7;
          }
          const k = p.life / p.max; // 1 → 0
          p.mesh.material = sparkMats[k > 0.75 ? 0 : k > 0.5 ? 1 : k > 0.25 ? 2 : 3];
          // striscia lungo la velocità, più lunga quando va forte
          tmpV.set(p.vx, p.vh, p.vy);
          const v = tmpV.length();
          if (v > 0.01) p.mesh.quaternion.setFromUnitVectors(zAxis, tmpV.multiplyScalar(1 / v));
          const w = 0.5 + k;
          p.mesh.scale.set(w, w, Math.max(0.3, Math.min(2.2, v * 0.25)) * (0.4 + k * 0.6));
          p.mesh.position.set(p.wx - pose.x, p.h, p.wy - pose.y);
        }
      },
    };
  }

  window.Effects3D = { create };
})();
