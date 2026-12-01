// ============================================================================
// EFFETTI 3D — fumo delle gomme e del motore rotto, scintille, spruzzi
// d'acqua, foglie e fogli che volano, detriti degli incidenti, nella stessa
// scena dell'auto.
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

  function create(scene) {
    const smokeGeo = new THREE.IcosahedronGeometry(0.5, 1);
    const smoke = [];
    for (let i = 0; i < SMOKE_MAX; i++) {
      const mat = new THREE.MeshLambertMaterial({ color: 0xe4e4e4, transparent: true, opacity: 0, depthWrite: false });
      const m = new THREE.Mesh(smokeGeo, mat);
      m.visible = false;
      scene.add(m);
      smoke.push({ mesh: m, life: 0, max: 1, wx: 0, wy: 0, h: 0, vx: 0, vy: 0, vh: 0, size: 1 });
    }
    const sparkGeo = new THREE.BoxGeometry(0.05, 0.05, 0.05);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffc04a });
    const sparks = [];
    for (let i = 0; i < SPARK_MAX; i++) {
      const m = new THREE.Mesh(sparkGeo, sparkMat);
      m.visible = false;
      scene.add(m);
      sparks.push({ mesh: m, life: 0, max: 1, wx: 0, wy: 0, h: 0, vx: 0, vy: 0, vh: 0 });
    }
    // spruzzi d'acqua dalle ruote
    const sprayGeo = new THREE.IcosahedronGeometry(0.18, 0);
    const spray = [];
    for (let i = 0; i < SPRAY_MAX; i++) {
      const m = new THREE.Mesh(sprayGeo, new THREE.MeshLambertMaterial({ color: 0xdfe8f2, transparent: true, opacity: 0, depthWrite: false }));
      m.visible = false;
      scene.add(m);
      spray.push({ mesh: m, life: 0, max: 1, wx: 0, wy: 0, h: 0, vx: 0, vy: 0, vh: 0 });
    }
    // foglie e fogli di carta
    const leafGeo = new THREE.PlaneGeometry(0.14, 0.1);
    const leaves = [];
    for (let i = 0; i < LEAF_MAX; i++) {
      const m = new THREE.Mesh(leafGeo, new THREE.MeshLambertMaterial({ color: LEAF_COLORS[i % LEAF_COLORS.length], side: THREE.DoubleSide }));
      m.visible = false;
      scene.add(m);
      leaves.push({ mesh: m, life: 0, wx: 0, wy: 0, h: 0, vx: 0, vy: 0, vh: 0, spin: 0 });
    }
    // detriti: vetri e plastica che restano a terra
    const shardGeo = new THREE.BoxGeometry(0.08, 0.01, 0.06);
    const glassMat = new THREE.MeshPhongMaterial({ color: 0xbfe0f0, shininess: 140, specular: 0xffffff, transparent: true, opacity: 0.8 });
    const plasticMat = new THREE.MeshPhongMaterial({ color: 0x1a1a1a, shininess: 20 });
    const debris = [];
    for (let i = 0; i < DEBRIS_MAX; i++) {
      const m = new THREE.Mesh(shardGeo, i % 3 === 0 ? plasticMat : glassMat);
      m.visible = false;
      scene.add(m);
      debris.push({ mesh: m, wx: 0, wy: 0, h: 0, vx: 0, vy: 0, vh: 0, moving: false, age: 0, used: false });
    }
    let smokeNext = 0;
    let sparkNext = 0;
    let sprayNext = 0;
    let leafNext = 0;
    let debrisNext = 0;

    return {
      // Sbuffo di fumo nel punto (x, y) del mondo; amount 0..1
      puff(x, y, amount, driftX, driftY, color, height) {
        const p = smoke[smokeNext];
        p.mesh.material.color.setHex(color || 0xe4e4e4);
        smokeNext = (smokeNext + 1) % SMOKE_MAX;
        p.life = p.max = 1.2 + Math.random() * 0.9;
        p.wx = x + (Math.random() - 0.5) * 0.3;
        p.wy = y + (Math.random() - 0.5) * 0.3;
        p.h = height || 0.25;
        p.vx = (driftX || 0) * 0.25 + (Math.random() - 0.5) * 0.6;
        p.vy = (driftY || 0) * 0.25 + (Math.random() - 0.5) * 0.6;
        p.vh = 0.4 + Math.random() * 0.4;
        p.size = 0.4 + amount * 0.5;
        p.alpha = 0.18 + amount * 0.3;
        p.mesh.visible = true;
      },
      // Spruzzo di scintille dal punto (x, y) a mezza altezza
      sparks(x, y, count, dirX, dirY) {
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
        p.mesh.visible = true;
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
          p.mesh.rotation.set(0, Math.random() * 6.28, 0);
          p.mesh.scale.setScalar(0.6 + Math.random() * 1.2);
          p.mesh.visible = true;
        }
      },
      update(dt, pose) {
        for (const p of spray) {
          if (p.life <= 0) continue;
          p.life -= dt;
          if (p.life <= 0) {
            p.mesh.visible = false;
            continue;
          }
          const age = 1 - p.life / p.max;
          p.wx += p.vx * dt;
          p.wy += p.vy * dt;
          p.vh -= 6 * dt;
          p.h = Math.max(0.02, p.h + p.vh * dt);
          const s = p.size * (0.6 + age * 1.6);
          p.mesh.scale.set(s, s * 0.7, s);
          p.mesh.position.set(p.wx - pose.x, p.h, p.wy - pose.y);
          p.mesh.material.opacity = 0.45 * (1 - age);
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
            p.wx += p.vx * dt;
            p.wy += p.vy * dt;
            p.vx *= 1 - 0.8 * dt;
            p.vy *= 1 - 0.8 * dt;
            p.h = Math.max(0.01, p.h + p.vh * dt);
            p.mesh.rotation.x += p.spin * dt;
            p.mesh.rotation.y += p.spin * 0.7 * dt;
          } else {
            p.mesh.rotation.x = -Math.PI / 2;
          }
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
            if (p.h <= 0.015) {
              p.h = 0.015;
              p.vh = 0;
              p.vx *= 0.5;
              p.vy *= 0.5;
              if (Math.hypot(p.vx, p.vy) < 0.3) p.moving = false;
            }
          }
          if (p.age > 300) {
            p.used = false;
            p.mesh.visible = false;
            continue;
          }
          p.mesh.position.set(p.wx - pose.x, p.h, p.wy - pose.y);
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
          const s = p.size * (1 + age * 3);
          p.mesh.scale.set(s, s * 0.8, s);
          p.mesh.position.set(p.wx - pose.x, p.h, p.wy - pose.y);
          p.mesh.material.opacity = p.alpha * (1 - age);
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
          p.h = Math.max(0.02, p.h + p.vh * dt);
          const k = p.life / p.max;
          p.mesh.scale.setScalar(0.4 + k);
          p.mesh.position.set(p.wx - pose.x, p.h, p.wy - pose.y);
        }
      },
    };
  }

  window.Effects3D = { create };
})();
