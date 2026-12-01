// ============================================================================
// FINESTRE ILLUMINATE — di sera e di notte i palazzi vicini all'auto hanno
// finestre accese (giallo caldo, qualcuna più fredda), sparse a caso.
// Mapbox disegna i palazzi per conto suo e non ha finestre: qui, per i palazzi
// entro ~220 m (contorno e altezza già letti per le collisioni), si mette su
// ogni facciata un pannello sottile appena fuori dal muro, con una texture di
// finestre. Tutti i pannelli stanno in un'unica mesh: un solo disegno.
// Il piano terra (negozi, portoni) resta scuro. Più finestre accese la sera,
// meno a notte fonda.
// ============================================================================

(function () {
  const RADIUS = 220; // metri attorno all'auto
  const REBUILD_MOVE = 40; // si rifanno i pannelli dopo questi metri
  const WIN_W = 3.2; // passo delle finestre in orizzontale (m)
  const FLOOR_H = 3.1; // altezza di un piano (m)
  const COLS = 32; // finestre per riga nella texture
  const ROWS = 32; // piani nella texture
  const CELL = 32; // pixel per finestra
  const MAX_WALLS = 6000;

  function rnd(seed) {
    const x = Math.sin(seed * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  }

  // Texture: griglia di finestre, accese con probabilità `lit`, sfondo trasparente.
  function drawTexture(canvas, lit, seed) {
    const g = canvas.getContext("2d");
    g.clearRect(0, 0, canvas.width, canvas.height);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const k = rnd(seed + r * 131 + c * 7.3);
        // finestra di ~1,2 × 1,5 m dentro una cella di 3,2 × 3,1 m
        const w = Math.round(CELL * 0.38);
        const h = Math.round(CELL * 0.5);
        const x = c * CELL + Math.round((CELL - w) / 2);
        const y = r * CELL + Math.round(CELL * 0.22);
        if (k < lit) {
          // accesa: per lo più calda, a volte fredda (televisore, neon)
          const cold = rnd(seed + r * 17 + c * 3.1) < 0.18;
          const grd = g.createLinearGradient(0, y, 0, y + h);
          grd.addColorStop(0, cold ? "rgba(190,215,255,0.95)" : "rgba(255,214,140,0.95)");
          grd.addColorStop(1, cold ? "rgba(150,180,240,0.9)" : "rgba(255,180,95,0.9)");
          g.fillStyle = grd;
          g.fillRect(x, y, w, h);
          // tenda a metà, ogni tanto
          if (rnd(seed + r * 5 + c * 11) < 0.3) {
            g.fillStyle = "rgba(120,70,40,0.35)";
            g.fillRect(x, y, w * 0.45, h);
          }
        } else {
          // spenta: vetro scuro appena visibile
          g.fillStyle = "rgba(40,52,70,0.35)";
          g.fillRect(x, y, w, h);
        }
      }
    }
  }

  function create(opts) {
    const canvas = document.createElement("canvas");
    canvas.width = COLS * CELL;
    canvas.height = ROWS * CELL;
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide }); // il retro sta dentro il palazzo: non si vede
    let mesh = null;
    let base = null; // punto attorno a cui sono costruiti i pannelli
    let builtFor = null; // elenco di palazzi usato l'ultima volta
    let litKey = -1;
    let builtAt = 0;

    // Quante finestre accese secondo l'ora: tante la sera, poche a notte fonda.
    function litFor(hour) {
      if (hour >= 17 && hour < 23) return 0.42;
      if (hour >= 23 || hour < 1) return 0.28;
      if (hour >= 1 && hour < 5) return 0.12;
      return 0.3; // alba
    }

    function build(buildings, cx, cy) {
      const inside = window.World && window.World.pointInPolygon;
      const pos = [];
      const uv = [];
      let walls = 0;
      for (const b of buildings) {
        if (walls >= MAX_WALLS) break;
        const top = Math.min(120, b.height || 0) - 0.6;
        if (top < FLOOR_H * 2) continue; // troppo basso: niente finestre
        const bb = b.bbox;
        if (bb && (bb.maxX < cx - RADIUS || bb.minX > cx + RADIUS || bb.maxY < cy - RADIUS || bb.minY > cy + RADIUS)) continue;
        const r = b.ring;
        const n = r.length - (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? 1 : 0);
        for (let i = 0; i < n; i++) {
          const a = r[i];
          const c = r[(i + 1) % n];
          const ex = c[0] - a[0];
          const ey = c[1] - a[1];
          const len = Math.hypot(ex, ey);
          if (len < 2.5) continue;
          // normale verso fuori: si prova un punto appena a destra del lato
          let nx = ey / len;
          let ny = -ex / len;
          const mx = (a[0] + c[0]) / 2;
          const my = (a[1] + c[1]) / 2;
          if (inside && inside(mx + nx * 0.5, my + ny * 0.5, r)) {
            nx = -nx;
            ny = -ny;
          }
          const off = 0.12; // appena fuori dal muro
          const x0 = a[0] + nx * off - cx;
          const y0 = a[1] + ny * off - cy;
          const x1 = c[0] + nx * off - cx;
          const y1 = c[1] + ny * off - cy;
          const h0 = FLOOR_H; // il piano terra resta scuro
          const h1 = top;
          // la texture si ripete: ogni facciata parte da un punto diverso
          const s = rnd(a[0] * 0.37 + a[1] * 0.71);
          const u0 = Math.floor(s * COLS) / COLS;
          const u1 = u0 + len / WIN_W / COLS;
          const v0 = Math.floor(rnd(s * 91.7) * ROWS) / ROWS;
          const v1 = v0 + (h1 - h0) / FLOOR_H / ROWS;
          // scena: x = est, y = alto, z = nord
          const A = [x0, h0, y0];
          const B = [x1, h0, y1];
          const C = [x1, h1, y1];
          const D = [x0, h1, y0];
          // due triangoli, rivolti verso fuori (si vedono dal lato della strada)
          pos.push(...A, ...C, ...B, ...A, ...D, ...C);
          uv.push(u0, v0, u1, v1, u1, v0, u0, v0, u0, v1, u1, v1);
          walls++;
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      geo.computeBoundingSphere();
      return geo;
    }

    return {
      // Da chiamare a ogni fotogramma del gioco.
      update(car, buildings, night, hour) {
        const scene = opts.getScene();
        if (!scene) return;
        if (!mesh) {
          mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
          mesh.frustumCulled = false;
          mesh.renderOrder = 1;
          scene.add(mesh);
        }
        mesh.visible = !!night && !!buildings && buildings.length > 0;
        if (!mesh.visible) return;
        const lit = litFor(hour);
        if (lit !== litKey) {
          litKey = lit;
          drawTexture(canvas, lit, 7.7);
          texture.needsUpdate = true;
        }
        // si rifà dopo 40 m di strada, o se i palazzi letti sono cambiati
        // (ma non più di una volta ogni 3 s)
        const now = performance.now();
        const moved = !base || Math.hypot(car.x - base.x, car.y - base.y) > REBUILD_MOVE;
        if (moved || (buildings !== builtFor && now - builtAt > 3000)) {
          builtAt = now;
          builtFor = buildings;
          base = { x: car.x, y: car.y };
          const old = mesh.geometry;
          mesh.geometry = build(buildings, base.x, base.y);
          old.dispose();
        }
      },
      // Dal disegno della scena (car3d): posizione rispetto al centro della scena.
      render(pose) {
        if (!mesh || !base) return;
        mesh.position.set(base.x - pose.x, 0, base.y - pose.y);
      },
    };
  }

  window.NightWindows = { create };
})();
