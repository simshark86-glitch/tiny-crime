// ============================================================================
// EFFETTI 3D — fumo delle gomme e scintille, nella stessa scena dell'auto.
// Le particelle stanno ferme nel mondo: la scena è centrata sull'auto, quindi
// ogni particella si ridisegna a (posizione nel mondo − posizione dell'auto).
// Assi della scena: x = est, y = alto, z = nord (metri).
// Si usano piccole sfere e cubetti, non sprite: con la telecamera di Mapbox
// gli sprite non si girerebbero verso chi guarda.
// ============================================================================

(function () {
  const SMOKE_MAX = 90;
  const SPARK_MAX = 70;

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
    let smokeNext = 0;
    let sparkNext = 0;

    return {
      // Sbuffo di fumo nel punto (x, y) del mondo; amount 0..1
      puff(x, y, amount, driftX, driftY) {
        const p = smoke[smokeNext];
        smokeNext = (smokeNext + 1) % SMOKE_MAX;
        p.life = p.max = 1.2 + Math.random() * 0.9;
        p.wx = x + (Math.random() - 0.5) * 0.3;
        p.wy = y + (Math.random() - 0.5) * 0.3;
        p.h = 0.25;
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
      update(dt, pose) {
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
