// ============================================================================
// FINESTRE ILLUMINATE — di sera e di notte i palazzi vicini all'auto hanno
// finestre accese (giallo caldo, qualcuna più fredda), sparse a caso.
// Mapbox disegna i palazzi per conto suo e non ha finestre: qui, per i palazzi
// entro ~220 m (contorno e altezza già letti per le collisioni), si mette su
// ogni facciata un pannello sottile appena fuori dal muro, con una texture di
// finestre. Tutti i pannelli stanno in un'unica mesh (tre gruppi: case,
// uffici, negozi).
// 0.8: negozi illuminati al piano terra (con insegna e saracinesca dopo
//   l'orario) solo vicino a bar e negozi della mappa; palazzi alti con
//   vetrate da ufficio fredde e orari d'ufficio; finestre che si accendono
//   una alla volta col passare delle ore e qualcuna che si accende o si
//   spegne da sola; niente finestre sui muri ciechi attaccati a un altro
//   palazzo né sui muri troppo stretti; finestre intere agli spigoli e piani
//   interi sotto il tetto; facciate lontane che sfumano invece di comparire;
//   accensione graduale già al crepuscolo.
// 1.0: uffici spenti il sabato e la domenica e meno negozi aperti la
//   domenica; accensione che segue l'altezza del sole grado per grado (prima
//   andava a scatti tra crepuscolo e notte); insegne più varie (pannelli
//   colorati, lettere al neon su fondo scuro, cassonetti luminosi bianchi) e
//   croce verde accesa davanti alle farmacie della mappa; texture
//   ridisegnate solo quando cambia qualcosa.
// ============================================================================

(function () {
  const RADIUS = 220; // metri attorno all'auto
  const FADE_FROM = 165; // da qui le facciate sfumano fino a RADIUS
  const REBUILD_MOVE = 40; // si rifanno i pannelli dopo questi metri
  const WIN_W = 3.2; // passo delle finestre in orizzontale (m)
  const FLOOR_H = 3.1; // altezza di un piano (m)
  const COLS = 32; // finestre per riga nella texture
  const ROWS = 32; // piani nella texture
  const CELL = 32; // pixel per finestra
  const SHOP_W = 6.4; // una vetrina ogni 6,4 m
  const SHOP_COLS = 16; // vetrine nella texture dei negozi
  const SHOP_PX = 64; // pixel per vetrina
  const SHOP_H = 3.6; // altezza della fascia dei negozi (m)
  const MAX_WALLS = 6000;
  const MIN_WALL = 3.4; // muri più stretti: niente finestre (spigoli, rientri)

  function rnd(seed) {
    const x = Math.sin(seed * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  }
  function smooth(a, b, x) {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  // Quante finestre accese secondo l'ora, con una curva continua: tante la
  // sera, poche a notte fonda, qualcuna all'alba. Le finestre si accendono e
  // si spengono una alla volta (ognuna ha la sua soglia).
  function homeLit(hour) {
    const h = ((hour % 24) + 24) % 24;
    if (h >= 16 && h < 21) return 0.25 + 0.2 * smooth(16, 20, h); // fino a 0,45
    if (h >= 21) return 0.45 - 0.17 * smooth(21, 24, h); // 0,28 a mezzanotte
    if (h < 5) return 0.28 - 0.16 * smooth(0, 3, h); // 0,12 a notte fonda
    if (h < 8) return 0.12 + 0.2 * smooth(5, 6.5, h) - 0.1 * smooth(7, 8, h); // risveglio
    return 0.2;
  }
  // Uffici: accesi fino alle 19, poi restano le pulizie e qualche ritardatario.
  function officeLit(hour, dow) {
    const h = ((hour % 24) + 24) % 24;
    // sabato e domenica: restano solo qualche custode e le pulizie
    if (dow === 0 || dow === 6) return h >= 9 && h < 18 ? 0.1 : 0.05;
    if (h >= 7 && h < 19) return 0.62;
    if (h >= 19 && h < 23) return 0.62 - 0.52 * smooth(19, 22, h);
    if (h >= 23 || h < 6) return 0.06;
    return 0.06 + 0.4 * smooth(6, 7, h);
  }
  // Negozi: aperti fino alle 19:30 circa, poi restano bar e ristoranti.
  function shopOpen(hour, dow) {
    const h = ((hour % 24) + 24) % 24;
    // domenica di giorno: molti negozi chiusi (restano bar e qualche negozio)
    if (dow === 0 && h >= 8 && h < 19.5) return 0.35;
    if (h >= 8 && h < 19.5) return 0.85;
    if (h >= 19.5 && h < 24) return 0.85 - 0.6 * smooth(19.5, 23.5, h);
    if (h < 2) return 0.25 - 0.15 * smooth(0, 2, h);
    if (h < 7) return 0.1;
    return 0.1 + 0.75 * smooth(7, 8, h);
  }

  // --- Texture delle case: finestre piccole, luce calda o del televisore ---
  function drawHomeCell(g, r, c, on, seed) {
    const w = Math.round(CELL * 0.38);
    const h = Math.round(CELL * 0.5);
    const x = c * CELL + Math.round((CELL - w) / 2);
    const y = r * CELL + Math.round(CELL * 0.22);
    g.clearRect(c * CELL, r * CELL, CELL, CELL);
    if (on) {
      const cold = rnd(seed + r * 17 + c * 3.1) < 0.18;
      const warm = rnd(seed + r * 3.3 + c * 19.7); // case con luci diverse
      const grd = g.createLinearGradient(0, y, 0, y + h);
      grd.addColorStop(0, cold ? "rgba(190,215,255,0.95)" : warm < 0.5 ? "rgba(255,214,140,0.95)" : "rgba(255,226,170,0.95)");
      grd.addColorStop(1, cold ? "rgba(150,180,240,0.9)" : warm < 0.5 ? "rgba(255,180,95,0.9)" : "rgba(250,196,120,0.9)");
      g.fillStyle = grd;
      g.fillRect(x, y, w, h);
      // tenda a metà, ogni tanto
      if (rnd(seed + r * 5 + c * 11) < 0.3) {
        g.fillStyle = "rgba(120,70,40,0.35)";
        g.fillRect(x, y, w * 0.45, h);
      }
      // tapparella abbassata a metà, ogni tanto
      if (rnd(seed + r * 23 + c * 2.7) < 0.15) {
        g.fillStyle = "rgba(60,50,45,0.75)";
        g.fillRect(x, y, w, h * 0.45);
      }
    } else {
      // spenta: vetro scuro appena visibile
      g.fillStyle = "rgba(40,52,70,0.35)";
      g.fillRect(x, y, w, h);
    }
  }

  // --- Texture degli uffici: vetrate larghe, luce bianca fredda ---
  function drawOfficeCell(g, r, c, on, seed) {
    g.clearRect(c * CELL, r * CELL, CELL, CELL);
    const x = c * CELL + 2;
    const y = r * CELL + Math.round(CELL * 0.18);
    const w = CELL - 4;
    const h = Math.round(CELL * 0.62);
    if (on) {
      const tone = rnd(seed + r * 7.1 + c * 1.9);
      g.fillStyle = tone < 0.7 ? "rgba(225,238,255,0.92)" : "rgba(240,244,230,0.9)";
      g.fillRect(x, y, w, h);
      // montanti della vetrata
      g.fillStyle = "rgba(60,70,85,0.6)";
      g.fillRect(x + Math.round(w / 2) - 1, y, 2, h);
    } else {
      g.fillStyle = "rgba(30,45,65,0.45)";
      g.fillRect(x, y, w, h);
    }
  }

  // --- Texture dei negozi: vetrina, insegna sopra, saracinesca se chiuso ---
  const SIGN = ["230,60,50", "40,120,220", "40,170,110", "245,245,240", "250,170,40", "170,70,190", "20,170,180", "240,90,150", "255,214,70"];
  function drawShopCell(g, c, open, signOn, seed) {
    const H = SHOP_PX * 2; // altezza della fascia in pixel (insegna + vetrina)
    const x0 = c * SHOP_PX;
    g.clearRect(x0, 0, SHOP_PX, H);
    const sign = SIGN[Math.floor(rnd(seed + c * 4.7) * SIGN.length) % SIGN.length];
    // insegna in alto (circa 0,6 m), in tre stili: pannello colorato con
    // lettere chiare, lettere al neon su fondo scuro, cassonetto bianco
    // luminoso con lettere colorate; lettere di larghezza diversa
    if (signOn) {
      const style = Math.floor(rnd(seed + c * 9.1) * 3);
      const n = 3 + Math.floor(rnd(seed + c * 2.3) * 3);
      const lw = Math.floor((SHOP_PX - 24) / n) - 2;
      if (style === 0) {
        g.fillStyle = `rgba(${sign},0.95)`;
        g.fillRect(x0 + 4, 6, SHOP_PX - 8, 16);
        g.fillStyle = "rgba(255,255,255,0.6)";
      } else if (style === 1) {
        g.fillStyle = "rgba(25,25,30,0.8)";
        g.fillRect(x0 + 4, 6, SHOP_PX - 8, 16);
        g.fillStyle = `rgba(${sign},0.35)`; // alone del neon
        g.fillRect(x0 + 8, 8, SHOP_PX - 16, 12);
        g.fillStyle = `rgba(${sign},1)`;
      } else {
        g.fillStyle = "rgba(250,250,246,0.95)";
        g.fillRect(x0 + 4, 6, SHOP_PX - 8, 16);
        g.fillStyle = `rgba(${sign === "245,245,240" ? "40,40,50" : sign},0.95)`;
      }
      for (let i = 0; i < n; i++) g.fillRect(x0 + 12 + i * (lw + 2), 10, lw, 8); // lettere stilizzate
    }
    const wy = 30;
    const wh = H - wy - 4;
    if (open) {
      const grd = g.createLinearGradient(0, wy, 0, wy + wh);
      grd.addColorStop(0, "rgba(255,244,215,0.95)");
      grd.addColorStop(1, "rgba(255,214,150,0.85)");
      g.fillStyle = grd;
      g.fillRect(x0 + 4, wy, SHOP_PX - 8, wh);
      // porta a vetri e scaffali in controluce
      g.fillStyle = "rgba(90,70,50,0.45)";
      g.fillRect(x0 + SHOP_PX - 20, wy + 4, 2, wh - 4);
      for (let i = 0; i < 3; i++) g.fillRect(x0 + 8, wy + 18 + i * 22, SHOP_PX - 32, 3);
    } else {
      // saracinesca abbassata: grigia a righe, appena visibile
      g.fillStyle = "rgba(70,74,80,0.55)";
      g.fillRect(x0 + 4, wy, SHOP_PX - 8, wh);
      g.fillStyle = "rgba(40,42,46,0.5)";
      for (let y = wy + 3; y < wy + wh; y += 6) g.fillRect(x0 + 4, y, SHOP_PX - 8, 1);
    }
  }

  // --- 1.0: farmacia: croce verde accesa sopra la vetrina (resta accesa
  // anche a farmacia chiusa) ---
  function drawPharmacyCell(g, open) {
    const H = SHOP_PX * 2;
    g.clearRect(0, 0, SHOP_PX, H);
    g.fillStyle = "rgba(20,24,22,0.8)";
    g.fillRect(SHOP_PX / 2 - 13, 1, 26, 26);
    g.fillStyle = "rgba(40,220,90,1)";
    g.fillRect(SHOP_PX / 2 - 3, 4, 6, 20);
    g.fillRect(SHOP_PX / 2 - 10, 11, 20, 6);
    const wy = 30;
    const wh = H - wy - 4;
    if (open) {
      g.fillStyle = "rgba(235,250,240,0.92)";
      g.fillRect(4, wy, SHOP_PX - 8, wh);
      g.fillStyle = "rgba(60,90,70,0.4)";
      for (let i = 0; i < 3; i++) g.fillRect(8, wy + 18 + i * 22, SHOP_PX - 16, 3);
    } else {
      g.fillStyle = "rgba(70,74,80,0.55)";
      g.fillRect(4, wy, SHOP_PX - 8, wh);
    }
  }

  function makeTex(w, h) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    // il retro sta dentro il palazzo: non si vede. Colori per vertice con
    // trasparenza: le facciate lontane sfumano.
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexColors: true, opacity: 0 });
    return { canvas, g: canvas.getContext("2d"), texture, material, state: null, key: -1 };
  }

  function create(opts) {
    const home = makeTex(COLS * CELL, ROWS * CELL);
    const office = makeTex(COLS * CELL, ROWS * CELL);
    const shop = makeTex(SHOP_COLS * SHOP_PX, SHOP_PX * 2);
    const pharmacy = makeTex(SHOP_PX, SHOP_PX * 2);
    const materials = [home.material, office.material, shop.material, pharmacy.material];
    let mesh = null;
    let base = null; // punto attorno a cui sono costruiti i pannelli
    let builtFor = null; // elenco di palazzi usato l'ultima volta
    let builtAt = 0;
    let lastT = 0;
    let fade = 0; // 0..1: finestre che compaiono piano al crepuscolo
    let lifeT = 0;

    // Ogni finestra ha una soglia fissa: con `lit` che cresce si accendono
    // una dopo l'altra. `flip` = finestre che hanno cambiato idea da sole.
    function thresholds(n, seed) {
      const t = new Float32Array(n);
      for (let i = 0; i < n; i++) t[i] = rnd(seed + i * 0.731);
      return t;
    }
    const homeT = thresholds(COLS * ROWS, 7.7);
    const officeT = thresholds(COLS * ROWS, 3.3);
    const shopT = thresholds(SHOP_COLS, 5.1);
    const flips = new Set();
    let flipVer = 0;

    // Ridisegna solo le celle cambiate (la prima volta tutte).
    function paintGrid(t, thr, lit, draw, seed) {
      const n = COLS * ROWS;
      if (!t.state) t.state = new Int8Array(n).fill(-1);
      // 1.0: stessa quota accesa e nessuna finestra cambiata da sola: niente da rifare
      const key = `${lit}|${flipVer}`;
      if (t.key === key) return;
      t.key = key;
      let changed = false;
      for (let i = 0; i < n; i++) {
        let on = thr[i] < lit;
        if (flips.has(i)) on = !on;
        const v = on ? 1 : 0;
        if (t.state[i] === v) continue;
        t.state[i] = v;
        draw(t.g, Math.floor(i / COLS), i % COLS, on, seed);
        changed = true;
      }
      if (changed) t.texture.needsUpdate = true;
    }
    function paintShops(hour, dow) {
      const open = shopOpen(hour, dow);
      // farmacia: aperta più o meno come i negozi (domenica chiusa)
      const pOpen = dow !== 0 && open > 0.5 ? 1 : 0;
      if (pharmacy.state !== pOpen) {
        pharmacy.state = pOpen;
        drawPharmacyCell(pharmacy.g, pOpen === 1);
        pharmacy.texture.needsUpdate = true;
      }
      const h = ((hour % 24) + 24) % 24;
      if (!shop.state) shop.state = new Int8Array(SHOP_COLS).fill(-1);
      let changed = false;
      for (let c = 0; c < SHOP_COLS; c++) {
        const isOpen = shopT[c] < open;
        // insegne accese fino all'una anche a negozio chiuso (non tutte)
        const signOn = isOpen || ((h >= 17 || h < 1) && shopT[c] < 0.7);
        const v = (isOpen ? 1 : 0) + (signOn ? 2 : 0);
        if (shop.state[c] === v) continue;
        shop.state[c] = v;
        drawShopCell(shop.g, c, isOpen, signOn, 2.9);
        changed = true;
      }
      if (changed) shop.texture.needsUpdate = true;
    }

    // Griglia dei palazzi (celle da 40 m) per trovare i muri attaccati.
    function gridOf(buildings) {
      const grid = new Map();
      for (const b of buildings) {
        const bb = b.bbox;
        if (!bb) continue;
        for (let gx = Math.floor(bb.minX / 40); gx <= Math.floor(bb.maxX / 40); gx++) {
          for (let gy = Math.floor(bb.minY / 40); gy <= Math.floor(bb.maxY / 40); gy++) {
            const k = gx * 100003 + gy;
            let a = grid.get(k);
            if (!a) grid.set(k, (a = []));
            a.push(b);
          }
        }
      }
      return grid;
    }
    function insideOther(grid, self, x, y, inside) {
      const a = grid.get(Math.floor(x / 40) * 100003 + Math.floor(y / 40));
      if (!a || !inside) return false;
      for (const b of a) {
        if (b === self) continue;
        const bb = b.bbox;
        if (x < bb.minX || x > bb.maxX || y < bb.minY || y > bb.maxY) continue;
        if (inside(x, y, b.ring)) return true;
      }
      return false;
    }

    // Vetrine solo dove ci sono bar o negozi vicini (punti d'interesse della
    // mappa) e la facciata dà su una strada.
    function shopSpots() {
      const W = window.World && window.World.current;
      const pois = W && W.data && W.data.pois;
      return Array.isArray(pois) ? pois : [];
    }
    function commercial(pois, x, y) {
      let n = 0;
      for (const p of pois) {
        const dx = p.x - x;
        const dy = p.y - y;
        if (Math.abs(dx) > 35 || Math.abs(dy) > 35) continue;
        if (p.cls === "food_and_drink" && dx * dx + dy * dy < 30 * 30) return true;
        if (dx * dx + dy * dy < 35 * 35 && ++n >= 2) return true;
      }
      return false;
    }
    function facesStreet(x, y) {
      const W = window.World && window.World.current;
      if (!W || typeof W.nearestRoad !== "function") return false;
      try {
        return !!W.nearestRoad(x, y, 14, (r) => r.cls !== "path" && r.cls !== "steps" && r.cls !== "corridor" && !/rail/.test(r.cls || ""));
      } catch (e) {
        return false;
      }
    }

    function build(buildings, cx, cy) {
      const inside = window.World && window.World.pointInPolygon;
      const grid = gridOf(buildings);
      const pois = shopSpots();
      // quattro elenchi, uno per gruppo (case, uffici, negozi, farmacie)
      const out = [{ pos: [], uv: [], col: [] }, { pos: [], uv: [], col: [] }, { pos: [], uv: [], col: [] }, { pos: [], uv: [], col: [] }];
      // farmacie vere della mappa (maki "pharmacy" di mapbox-streets-v8):
      // la croce va su un solo muro per farmacia
      const pharmacies = pois.filter((p) => p.maki === "pharmacy");
      const pharmacyDone = new Set();
      let walls = 0;
      const alphaAt = (x, y) => 1 - smooth(FADE_FROM, RADIUS, Math.hypot(x, y));
      function quad(o, x0, y0, x1, y1, h0, h1, u0, u1, v0, v1) {
        const a0 = alphaAt(x0, y0);
        const a1 = alphaAt(x1, y1);
        // scena: x = est, y = alto, z = nord; due triangoli verso fuori
        o.pos.push(x0, h0, y0, x1, h1, y1, x1, h0, y1, x0, h0, y0, x0, h1, y0, x1, h1, y1);
        o.uv.push(u0, v0, u1, v1, u1, v0, u0, v0, u0, v1, u1, v1);
        o.col.push(1, 1, 1, a0, 1, 1, 1, a1, 1, 1, 1, a1, 1, 1, 1, a0, 1, 1, 1, a0, 1, 1, 1, a1);
      }
      for (const b of buildings) {
        if (walls >= MAX_WALLS) break;
        const height = Math.min(120, b.height || 0);
        if (height < 3.5) continue;
        const bb = b.bbox;
        if (bb && (bb.maxX < cx - RADIUS || bb.minX > cx + RADIUS || bb.maxY < cy - RADIUS || bb.minY > cy + RADIUS)) continue;
        const r = b.ring;
        if (!r || r.length < 3) continue;
        const n = r.length - (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? 1 : 0);
        // piani interi sotto il tetto (resta un cornicione)
        const floors = Math.floor((height - 0.6 - FLOOR_H) / FLOOR_H);
        // palazzi alti: uffici (sopra i 35 m sempre, tra 20 e 35 m uno su quattro)
        const bseed = rnd(r[0][0] * 0.13 + r[0][1] * 0.29);
        const kind = height > 35 || (height > 20 && bseed < 0.25) ? 1 : 0;
        for (let i = 0; i < n; i++) {
          if (walls >= MAX_WALLS) break;
          const a = r[i];
          const c = r[(i + 1) % n];
          const ex = c[0] - a[0];
          const ey = c[1] - a[1];
          const len = Math.hypot(ex, ey);
          if (!(len >= MIN_WALL)) continue;
          // normale verso fuori: si prova un punto appena a destra del lato
          let nx = ey / len;
          let ny = -ex / len;
          const mx = (a[0] + c[0]) / 2;
          const my = (a[1] + c[1]) / 2;
          if (inside && inside(mx + nx * 0.5, my + ny * 0.5, r)) {
            nx = -nx;
            ny = -ny;
          }
          // muro cieco: appena fuori c'è un altro palazzo (case a schiera,
          // isolati chiusi). Si prova il centro e due punti verso gli spigoli.
          const blind = insideOther(grid, b, mx + nx * 1.2, my + ny * 1.2, inside) && insideOther(grid, b, a[0] + ex * 0.25 + nx * 1.2, a[1] + ey * 0.25 + ny * 1.2, inside);
          if (blind) continue;
          const off = 0.12; // appena fuori dal muro
          const x0 = a[0] + nx * off - cx;
          const y0 = a[1] + ny * off - cy;
          const x1 = c[0] + nx * off - cx;
          const y1 = c[1] + ny * off - cy;
          // la texture si ripete: ogni facciata parte da un punto diverso
          const s = rnd(a[0] * 0.37 + a[1] * 0.71);
          // vetrine al piano terra nelle vie con negozi
          let shopHere = false;
          let ph = null;
          if (pharmacies.length && len >= SHOP_W * 0.8) {
            for (const p of pharmacies) {
              if (pharmacyDone.has(p) || Math.abs(p.x - mx) > 20 || Math.abs(p.y - my) > 20 || Math.hypot(p.x - mx, p.y - my) > 20) continue;
              if (!facesStreet(mx + nx * 6, my + ny * 6)) break;
              ph = p;
              break;
            }
          }
          if (ph) {
            // una vetrina con la croce al centro del muro
            pharmacyDone.add(ph);
            shopHere = true;
            const f0 = 0.5 - SHOP_W / 2 / len;
            const f1 = 0.5 + SHOP_W / 2 / len;
            const px0 = x0 + (x1 - x0) * Math.max(0, f0);
            const py0 = y0 + (y1 - y0) * Math.max(0, f0);
            const px1 = x0 + (x1 - x0) * Math.min(1, f1);
            const py1 = y0 + (y1 - y0) * Math.min(1, f1);
            quad(out[3], px0, py0, px1, py1, 0.25, SHOP_H, 0, 1, 0, 1);
          } else if (len >= SHOP_W * 0.8 && pois.length && commercial(pois, mx, my) && facesStreet(mx + nx * 6, my + ny * 6)) {
            shopHere = true;
            const sc = Math.max(1, Math.round(len / SHOP_W));
            const su0 = Math.floor(s * SHOP_COLS) / SHOP_COLS;
            quad(out[2], x0, y0, x1, y1, 0.25, SHOP_H, su0, su0 + sc / SHOP_COLS, 0, 1);
          }
          if (floors < 1) {
            if (shopHere) walls++;
            continue;
          }
          // finestre intere: tante colonne quante ne stanno, allargate al muro
          const cols = Math.max(1, Math.round(len / WIN_W));
          const u0 = Math.floor(s * COLS) / COLS;
          const u1 = u0 + cols / COLS;
          const v0 = Math.floor(rnd(s * 91.7) * ROWS) / ROWS;
          const h0 = shopHere ? Math.max(FLOOR_H, SHOP_H + 0.3) : FLOOR_H; // il piano terra resta scuro
          const h1 = FLOOR_H + floors * FLOOR_H;
          if (h1 - h0 < FLOOR_H * 0.9) {
            if (shopHere) walls++;
            continue;
          }
          const v1 = v0 + (h1 - h0) / FLOOR_H / ROWS;
          quad(out[kind], x0, y0, x1, y1, h0, h1, u0, u1, v0, v1);
          walls++;
        }
      }
      const pos = [];
      const uv = [];
      const col = [];
      const geo = new THREE.BufferGeometry();
      let start = 0;
      out.forEach((o, mi) => {
        const count = o.pos.length / 3;
        for (const v of o.pos) pos.push(v);
        for (const v of o.uv) uv.push(v);
        for (const v of o.col) col.push(v);
        if (count) geo.addGroup(start, count, mi);
        start += count;
      });
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 4));
      geo.computeBoundingSphere();
      return geo;
    }

    return {
      // Da chiamare a ogni fotogramma del gioco.
      update(car, buildings, night, hour) {
        const scene = opts.getScene();
        if (!scene || !car || !isFinite(car.x) || !isFinite(car.y)) return;
        if (!mesh) {
          mesh = new THREE.Mesh(new THREE.BufferGeometry(), materials);
          mesh.frustumCulled = false;
          mesh.renderOrder = 1;
          scene.add(mesh);
        }
        const now = performance.now();
        const dt = lastT ? Math.max(0, Math.min(0.25, (now - lastT) / 1000)) : 0;
        lastT = now;
        const hr = typeof hour === "number" && isFinite(hour) ? hour : 22;
        // al crepuscolo le finestre ci sono già, più tenui; nella nebbia
        // fitta si vedono meno
        const W = window.World && window.World.current;
        const dusk = W && W.preset === "dusk";
        const dawn = W && W.preset === "dawn";
        const foggy = W && W.weather === "nebbia" ? 0.7 : 1;
        // 1.0: dall'altezza del sole, grado per grado (da +4° a -6°); la
        // mattina meno finestre (molti dormono ancora)
        const el = W && typeof W.sunElevation === "number" && isFinite(W.sunElevation) ? (W.sunElevation * 180) / Math.PI : null;
        const target = (el !== null ? (night ? 1 : smooth(4, -6, el) * (hr < 12 ? 0.6 : 1)) : night ? 1 : dusk ? 0.6 : dawn ? 0.35 : 0) * foggy;
        fade += (target - fade) * Math.min(1, dt * 0.6);
        if (!isFinite(fade)) fade = 0;
        const any = !!buildings && buildings.length > 0;
        mesh.visible = any && fade > 0.01;
        for (const m of materials) m.opacity = fade;
        if (!mesh.visible) return;
        // qualche finestra cambia da sola ogni tanto (qualcuno va a dormire,
        // qualcuno si alza); la texture si aggiorna al più due volte al secondo
        lifeT += dt;
        if (lifeT > 0.5) {
          lifeT = 0;
          if (Math.random() < 0.35) {
            const i = Math.floor(Math.random() * COLS * ROWS);
            if (flips.has(i)) flips.delete(i);
            else flips.add(i);
            if (flips.size > 60) flips.delete(flips.values().next().value);
            flipVer++;
          }
          paintGrid(home, homeT, homeLit(hr), drawHomeCell, 7.7);
          const dow = new Date().getDay();
          paintGrid(office, officeT, officeLit(hr, dow), drawOfficeCell, 3.3);
          paintShops(hr, dow);
        }
        // si rifà dopo 40 m di strada, o se i palazzi letti sono cambiati
        // (ma non più di una volta ogni 3 s)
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
        if (!mesh || !base || !pose) return;
        mesh.position.set(base.x - pose.x, 0, base.y - pose.y);
      },
    };
  }

  window.NightWindows = { create };
})();
