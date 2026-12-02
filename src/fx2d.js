// ============================================================================
// EFFETTI SULLO SCHERMO — sopra la mappa, in 2D:
//   linee di velocità oltre i 120 km/h, colore che segue l'ora (caldo al
//   tramonto, freddo di notte), riflesso del sole basso davanti, abbagliamento
//   all'uscita delle gallerie, dissolvenza (tasto R) e telemetria (tasto T).
// 0.7: colore dall'altezza del sole e dal meteo, gocce sul parabrezza e
//   brina ai bordi nelle viste da dentro, bordi scuri ad alta velocità e
//   nella nebbia, occhi che si abituano al buio della galleria, riflesso del
//   sole che compare e sparisce piano, telemetria con il cerchio
//   dell'aderenza (g laterali e longitudinali) e i picchi.
// 0.8: lampi dei temporali, luci della galleria che passano sopra,
//   riflesso del sole basso sull'asfalto bagnato, velo chiaro della foschia
//   del mattino all'orizzonte, gocce che di notte prendono le luci della città.
// 1.0: arcobaleno (primario e secondario, ai loro angoli veri attorno al
//   punto opposto al sole), ombre delle nuvole che passano e sole che si vela,
//   asfalto bagnato che riflette il cielo, brina ai bordi del vetro nelle
//   mattine d'inverno, notti meno buie con la luna piena, luce chiara della
//   neve a terra col sole; meno lavoro per fotogramma (niente pulizia dello
//   schermo se era già vuoto, sfumatura dei bordi riusata).
// ============================================================================

(function () {
  function create() {
    const canvas = document.createElement("canvas");
    canvas.id = "fx-canvas";
    document.body.appendChild(canvas);
    const g = canvas.getContext("2d");
    const tint = document.createElement("div");
    tint.id = "fx-tint";
    document.body.appendChild(tint);
    const glare = document.createElement("div");
    glare.id = "fx-glare";
    document.body.appendChild(glare);
    const fadeEl = document.createElement("div");
    fadeEl.id = "fx-fade";
    document.body.appendChild(fadeEl);
    const tele = document.createElement("canvas");
    tele.id = "telemetry";
    tele.hidden = true;
    document.body.appendChild(tele);
    const tg = tele.getContext("2d");

    const streaks = [];
    for (let i = 0; i < 70; i++) streaks.push(newStreak(true));
    let glareLevel = 0;
    let darkLevel = 0;
    let tunnelTime = 0; // da quanto si è in galleria (gli occhi si abituano)
    let wasTunnel = false;
    let sunK = 0; // riflesso del sole, che entra ed esce piano
    let lastTint = "";
    let vignette = 0;
    let frost = 0;
    const drops = []; // gocce sul parabrezza {x, y, r, life, max, vy, snow}
    let dropAcc = 0;
    let lastInfo = null; // per la telemetria
    const history = []; // telemetria: ultimi 6 s
    const gTrail = []; // punti del cerchio dell'aderenza
    const peaks = { lat: 0, lon: 0, brake: 0, kmh: 0 };
    let tunnelPhase = 0; // luci della galleria: dove siamo tra una lampada e l'altra
    let tunnelK = 0;
    let hazeK = 0;
    // 1.0
    let drew = true; // sul fotogramma precedente si è disegnato qualcosa
    let shadeK = 0; // ombra delle nuvole sull'auto, smussata
    let shadeFarK = 0;
    let rainbowK = 0;
    let lastGlare = "";
    let vigCache = null; // sfumatura dei bordi riusata finché non cambia

    // Il mondo (world.js) per i dati facoltativi: lampo, strada bagnata, foschia.
    function worldNum(name) {
      const W = window.World && window.World.current;
      if (!W) return 0;
      try {
        return num(W[name], 0);
      } catch (e) {
        return 0;
      }
    }

    function newStreak(anywhere) {
      const a = Math.random() * Math.PI * 2;
      return { a, r: anywhere ? 0.3 + Math.random() * 0.7 : 0.25 + Math.random() * 0.2, v: 0.8 + Math.random() * 1.2, len: 0.05 + Math.random() * 0.1 };
    }

    function resize() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    }

    function num(v, d) {
      return typeof v === "number" && isFinite(v) ? v : d;
    }

    // Colore dell'ora: alba rosata, giorno neutro, tramonto arancio, notte
    // blu. Con l'altezza del sole (se c'è) segue le stagioni; col brutto
    // tempo di giorno la luce è grigia (pioggia, nebbia) o fredda (neve).
    function tintFor(hour, el, weather) {
      const k = (a, b, x) => Math.max(0, Math.min(1, (x - a) / (b - a)));
      if (typeof el === "number" && isFinite(el)) {
        const deg = (el * 180) / Math.PI;
        const nightK = 1 - k(-9, -3, deg); // pieno sotto i -9°, niente sopra i -3°
        // 1.0: con la luna alta e piena la notte è meno cupa (a passi di 0,1
        // per non cambiare il colore di continuo)
        const moonK = Math.round(Math.min(1, worldNum("moonLight")) * 10) / 10;
        if (nightK > 0.05) return `rgba(${Math.round(40 + 25 * moonK)}, ${Math.round(70 + 20 * moonK)}, 150, ${(0.26 * nightK * (1 - 0.3 * moonK)).toFixed(3)})`;
        if (weather === "neve") return "rgba(190, 210, 240, 0.2)";
        if (weather === "pioggia" || weather === "nebbia") return "rgba(110, 122, 140, 0.2)";
        // 1.0: neve a terra col sole: luce chiara e fredda che rimbalza dal suolo
        const snowK = Math.round(Math.max(0, Math.min(1, (worldNum("snowCover") - 0.3) / 0.5)) * 10) / 10;
        if (snowK > 0 && deg > 3) return `rgba(235, 242, 255, ${(0.12 * snowK).toFixed(3)})`;
        const lowK = 1 - k(0, 12, deg); // sole basso: entro 12° dall'orizzonte
        if (lowK > 0.05) return hour < 12 ? `rgba(255, 160, 140, ${(0.16 * lowK).toFixed(3)})` : `rgba(255, 130, 50, ${(0.22 * lowK).toFixed(3)})`;
        return "rgba(0,0,0,0)";
      }
      const dawn = hour >= 5 && hour < 9 ? 1 - Math.abs(hour - 6.8) / 1.8 : 0;
      const dusk = hour >= 16.5 && hour < 21 ? 1 - Math.abs(hour - 19) / 2 : 0;
      const night = hour < 5.5 ? 1 : hour > 20.5 ? k(20.5, 21.5, hour) : hour < 6.5 ? 1 - k(5.5, 6.5, hour) : 0;
      if (night > 0.05) return `rgba(40, 70, 150, ${0.26 * night})`;
      if (dusk > 0.05) return `rgba(255, 130, 50, ${0.22 * Math.max(0, dusk)})`;
      if (dawn > 0.05) return `rgba(255, 160, 140, ${0.16 * Math.max(0, dawn)})`;
      return "rgba(0,0,0,0)";
    }

    // Gocce di pioggia (e fiocchi) sul vetro, solo nelle viste da dentro:
    // da ferme scendono piano, in velocità l'aria le spinge in su e ai lati.
    function windshield(info, dt, w, h) {
      const inside = info.view === "prima" || info.view === "muso";
      const wet = (info.weather === "pioggia" || info.weather === "neve") && !info.inTunnel && inside;
      const speed = Math.max(0, num(info.speedKmh, 0));
      if (wet) {
        dropAcc += dt * (info.weather === "pioggia" ? 26 : 10);
        while (dropAcc > 1 && drops.length < 140) {
          dropAcc -= 1;
          const max = 1.8 + Math.random() * 2.5;
          drops.push({ x: Math.random(), y: Math.random() * 0.85, r: 2 + Math.random() * 5, life: max, max, vy: 0, snow: info.weather === "neve" });
        }
        if (dropAcc > 1) dropAcc = 0;
      }
      if (!inside) {
        drops.length = 0;
        return;
      }
      if (drops.length) drew = true;
      const air = Math.max(0, (speed - 45) / 60); // spinta dell'aria
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.life -= dt * (d.snow ? 1.2 : 1) * (info.inTunnel ? 0.5 : 1);
        if (air > 0) {
          d.y -= dt * air * 0.35 * (0.5 + d.r / 7);
          d.x += dt * air * 0.25 * (d.x - 0.5);
        } else if (!d.snow && d.r > 4.5) {
          d.vy = Math.min(0.08, d.vy + dt * 0.02); // le gocce grosse colano
          d.y += d.vy * dt;
        }
        if (d.life <= 0 || d.y < -0.05 || d.y > 1.05 || d.x < -0.05 || d.x > 1.05) {
          drops.splice(i, 1);
          continue;
        }
        const a = Math.min(1, d.life / 0.6) * Math.min(1, (d.max - d.life) / 0.15 + 0.3);
        const px = d.x * w;
        const py = d.y * h;
        if (d.snow) {
          g.fillStyle = `rgba(245,250,255,${0.55 * a})`;
          g.beginPath();
          g.arc(px, py, d.r * 0.6, 0, Math.PI * 2);
          g.fill();
        } else {
          // corpo trasparente, bordo scuro sotto e punto di luce sopra
          g.fillStyle = `rgba(210,225,240,${0.1 * a})`;
          g.beginPath();
          g.ellipse(px, py, d.r, d.r * (1 + d.vy * 6), 0, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = `rgba(30,40,55,${0.22 * a})`;
          g.lineWidth = 1;
          g.beginPath();
          g.arc(px, py, d.r, 0.2 * Math.PI, 0.8 * Math.PI);
          g.stroke();
          // di notte la goccia prende le luci della città (lampioni, fanali, insegne)
          if (d.tone === undefined) d.tone = Math.random();
          const hl = !info.night ? "255,255,255" : d.tone < 0.5 ? "255,205,130" : d.tone < 0.7 ? "255,120,100" : d.tone < 0.85 ? "150,210,255" : "255,255,255";
          g.fillStyle = `rgba(${hl},${(info.night ? 0.6 : 0.45) * a})`;
          g.beginPath();
          g.arc(px - d.r * 0.3, py - d.r * 0.35, Math.max(0.6, d.r * 0.22), 0, Math.PI * 2);
          g.fill();
        }
      }
    }

    // Bordi dello schermo: scuri ad alta velocità e nella nebbia, chiari di
    // brina con la neve nelle viste da dentro.
    function edges(info, dt, w, h, fast) {
      const fog = info.weather === "nebbia" ? 0.5 : info.weather === "pioggia" ? 0.25 : 0;
      vignette += (Math.max(fast * 0.7, fog) - vignette) * Math.min(1, dt * 1.5);
      const inside = info.view === "prima" || info.view === "muso";
      // 1.0: anche la brina delle mattine serene d'inverno resta ai bordi
      const frostTarget = inside && !info.inTunnel ? Math.max(info.weather === "neve" ? 1 : 0, 0.6 * Math.min(1, worldNum("frost"))) : 0;
      frost += (frostTarget - frost) * Math.min(1, dt * 0.25);
      const R = Math.hypot(w, h) / 2;
      if (vignette > 0.02) {
        const col = info.weather === "nebbia" && !info.night ? "200,205,212" : "0,0,0";
        // la sfumatura si rifà solo quando cambia davvero (a passi di 0,02)
        const vk = Math.round(vignette * 50) / 50;
        const key = `${w}x${h}|${col}|${vk}`;
        if (!vigCache || vigCache.key !== key) {
          const grd = g.createRadialGradient(w / 2, h * 0.48, R * (0.62 - 0.12 * vk), w / 2, h * 0.48, R);
          grd.addColorStop(0, `rgba(${col},0)`);
          grd.addColorStop(1, `rgba(${col},${(0.5 * vk).toFixed(3)})`);
          vigCache = { key, grd };
        }
        g.fillStyle = vigCache.grd;
        g.fillRect(0, 0, w, h);
        drew = true;
      }
      if (frost > 0.02) {
        const grd = g.createRadialGradient(w / 2, h / 2, R * 0.7, w / 2, h / 2, R * 1.05);
        grd.addColorStop(0, "rgba(225,238,250,0)");
        grd.addColorStop(1, `rgba(225,238,250,${(0.55 * frost).toFixed(3)})`);
        g.fillStyle = grd;
        g.fillRect(0, 0, w, h);
        drew = true;
      }
    }

    // 1.0: arcobaleno. Il centro è il punto opposto al sole (sotto
    // l'orizzonte di quanto il sole sta sopra); l'arco primario ha raggio
    // ~42° (rosso fuori, viola dentro), il secondario ~51° coi colori
    // rovesciati e più tenue. Si vede solo sopra l'orizzonte. Serve la mappa
    // (window.__tc.map) per sapere dove guarda la telecamera; senza, niente.
    const RB = ["148,0,211", "75,0,180", "0,90,255", "0,190,80", "255,230,0", "255,140,0", "230,20,20"];
    function drawRainbow(info, k, w, h) {
      // la mappa la espone game.js (window.TinyCrimeMap); in prova anche __tc
      const m = window.TinyCrimeMap || (window.__tc && window.__tc.map);
      if (!m || typeof m.project !== "function" || typeof m.getBearing !== "function" || !info.sun) return;
      const az = num(info.sun.az, NaN);
      const el = num(info.sun.el, NaN);
      if (!isFinite(az) || !isFinite(el)) return;
      const anti = (az * 180) / Math.PI + 180;
      const rel = ((((anti - m.getBearing()) % 360) + 540) % 360) - 180;
      if (Math.abs(rel) > 80) return; // il punto opposto al sole è alle spalle
      let c;
      try {
        c = m.getCenter();
      } catch (e) {
        return;
      }
      const d = 2000;
      const ar = (anti * Math.PI) / 180;
      const lat = c.lat + (d * Math.cos(ar)) / 111320;
      const lng = c.lng + (d * Math.sin(ar)) / (111320 * Math.max(0.1, Math.cos((c.lat * Math.PI) / 180)));
      let p;
      try {
        p = m.project([lng, lat]);
      } catch (e) {
        return;
      }
      if (!p || !isFinite(p.x) || !isFinite(p.y)) return;
      const fovY = m.transform && typeof m.transform.fovY === "number" ? (m.transform.fovY * 180) / Math.PI : 43;
      const ppd = h / Math.max(10, fovY); // pixel per grado
      const horizon = Math.max(0, Math.min(h, p.y));
      const cx = p.x;
      const cy = p.y + ((el * 180) / Math.PI) * ppd;
      if (horizon <= 2) return;
      g.save();
      g.beginPath();
      g.rect(0, 0, w, horizon);
      g.clip();
      for (const [R0, R1, alpha, rev] of [[40.6, 42.4, 0.2, false], [50.2, 53.4, 0.08, true]]) {
        const r0 = R0 * ppd;
        const r1 = R1 * ppd;
        const grd = g.createRadialGradient(cx, cy, r0, cx, cy, r1);
        grd.addColorStop(0, "rgba(0,0,0,0)");
        RB.forEach((col, i) => {
          const t = 0.08 + (0.84 * (rev ? RB.length - 1 - i : i)) / (RB.length - 1);
          grd.addColorStop(t, `rgba(${col},${(alpha * k).toFixed(3)})`);
        });
        grd.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = grd;
        g.beginPath();
        g.arc(cx, cy, r1, 0, Math.PI * 2);
        g.arc(cx, cy, r0, 0, Math.PI * 2, true);
        g.fill();
      }
      // dentro l'arco primario il cielo è un po' più chiaro
      const r0 = 40.6 * ppd;
      const ins = g.createRadialGradient(cx, cy, r0 * 0.6, cx, cy, r0);
      ins.addColorStop(0, "rgba(255,255,255,0)");
      ins.addColorStop(1, `rgba(255,255,255,${(0.05 * k).toFixed(3)})`);
      g.fillStyle = ins;
      g.beginPath();
      g.arc(cx, cy, r0, 0, Math.PI * 2);
      g.fill();
      g.restore();
      drew = true;
    }

    return {
      // info: { speedKmh, view, hour, inTunnel, night, sun:{az,el}, sunScreen:[x,y]|null, weather, dt }
      update(info) {
        if (!info) return;
        resize();
        const w = canvas.width;
        const h = canvas.height;
        // 1.0: si pulisce solo se il fotogramma prima ha disegnato qualcosa
        // (resize() svuota già il canvas quando cambia misura)
        if (drew) g.clearRect(0, 0, w, h);
        drew = false;
        const dt = Math.max(0, Math.min(0.1, num(info.dt, 0)));
        const speedKmh = num(info.speedKmh, 0);
        lastInfo = info;

        // --- Linee di velocità ---
        const fast = info.view !== "alto" && info.view !== "elicottero" ? Math.max(0, Math.min(1, (speedKmh - 120) / 120)) : 0;
        if (fast > 0) {
          const cx = w / 2;
          const cy = h * 0.46;
          const R = Math.hypot(w, h) / 2;
          g.strokeStyle = `rgba(255,255,255,${0.12 + 0.25 * fast})`;
          g.lineWidth = 1.5;
          g.beginPath();
          const n = Math.floor(streaks.length * fast);
          for (let i = 0; i < n; i++) {
            const s = streaks[i];
            s.r += s.v * dt * (0.6 + fast);
            if (s.r > 1.1) Object.assign(s, newStreak(false));
            const r0 = s.r * R;
            const r1 = (s.r + s.len * (0.5 + fast)) * R;
            g.moveTo(cx + Math.cos(s.a) * r0, cy + Math.sin(s.a) * r0);
            g.lineTo(cx + Math.cos(s.a) * r1, cy + Math.sin(s.a) * r1);
          }
          g.stroke();
          drew = true;
        }

        // --- 1.0: ombre delle nuvole. Col sereno e il sole alto le nuvole
        // che passano oscurano la strada: in alto (lontano) l'ombra di 120 m
        // più avanti, in basso quella sull'auto; il bordo si vede arrivare ---
        const outView = info.view === "alto" || info.view === "elicottero";
        const dayK = Math.max(0, Math.min(1, ((info.sun ? num(info.sun.el, 0) : 0) * 180) / Math.PI / 8));
        const shadeOn = info.weather === "sereno" && !info.inTunnel && !info.night ? dayK : 0;
        shadeK += (worldNum("cloudShade") * shadeOn - shadeK) * Math.min(1, dt * 1.2);
        shadeFarK += (worldNum("cloudShadeAhead") * shadeOn - shadeFarK) * Math.min(1, dt * 1.2);
        if (shadeK > 0.02 || shadeFarK > 0.02) {
          const top = outView ? 0 : h * 0.38;
          const grd = g.createLinearGradient(0, top, 0, h);
          grd.addColorStop(0, `rgba(25,35,50,${(0.16 * (outView ? shadeK : shadeFarK)).toFixed(3)})`);
          grd.addColorStop(1, `rgba(25,35,50,${(0.16 * shadeK).toFixed(3)})`);
          g.fillStyle = grd;
          g.fillRect(0, top, w, h - top);
          drew = true;
        }

        // --- 1.0: arcobaleno (solo nelle viste che vedono l'orizzonte) ---
        rainbowK += ((outView || info.inTunnel ? 0 : Math.min(1, worldNum("rainbow"))) - rainbowK) * Math.min(1, dt * 0.7);
        if (rainbowK > 0.02 && info.view !== "alto") drawRainbow(info, rainbowK, w, h);

        // --- Riflesso del sole (sole basso, cielo sereno, davanti) ---
        // Entra ed esce in mezzo secondo, niente lampi a ogni curva.
        let sunTarget = 0;
        let sx = 0;
        let sy = 0;
        const el = info.sun ? num(info.sun.el, 1) : 1;
        if (info.sunScreen && info.weather === "sereno" && !info.inTunnel) {
          sx = num(info.sunScreen[0], -1e4);
          sy = num(info.sunScreen[1], -1e4);
          const low = Math.max(0, 1 - el / 0.45);
          const inView = sx > -w * 0.1 && sx < w * 1.1 && sy > -h * 0.2 && sy < h * 0.8;
          if (inView && low > 0 && el > -0.02) sunTarget = low * Math.max(0, 1 - Math.abs(sx - w / 2) / (w * 0.75));
          // 1.0: una nuvola davanti al sole (l'auto è nella sua ombra) lo vela
          sunTarget *= 1 - 0.85 * Math.min(1, worldNum("cloudShade"));
        }
        sunK += (sunTarget - sunK) * Math.min(1, dt * (sunTarget > sunK ? 2 : 4));
        if (sunK > 0.01 && info.sunScreen) {
          const k = sunK;
          const grd = g.createRadialGradient(sx, sy, 0, sx, sy, 180);
          grd.addColorStop(0, `rgba(255,250,225,${0.75 * k})`);
          grd.addColorStop(0.2, `rgba(255,225,160,${0.35 * k})`);
          grd.addColorStop(1, "rgba(255,200,120,0)");
          g.fillStyle = grd;
          g.fillRect(sx - 200, sy - 200, 400, 400);
          // riflessi nell'obiettivo lungo la linea sole → centro
          const ghosts = [[0.35, 26, "255,220,160"], [0.6, 14, "180,220,255"], [0.85, 40, "255,190,140"], [1.25, 20, "200,255,220"]];
          for (const [t, r, col] of ghosts) {
            const gx = sx + (w / 2 - sx) * t * 2 * 0.7;
            const gy = sy + (h / 2 - sy) * t * 2 * 0.7;
            g.fillStyle = `rgba(${col},${0.12 * k})`;
            g.beginPath();
            g.arc(gx, gy, r, 0, Math.PI * 2);
            g.fill();
          }
          drew = true;
        }

        // --- Riflesso del sole sull'asfalto bagnato: una scia di luce che
        // scende dal sole verso l'auto (solo col sole basso davanti) ---
        const wetRoad = worldNum("roadWet");
        if (sunK > 0.01 && info.sunScreen && wetRoad > 0.2 && info.view !== "alto" && info.view !== "elicottero") {
          const k = sunK * Math.min(1, (wetRoad - 0.2) / 0.5);
          const top = Math.max(0, sy + 30);
          if (top < h) {
            const grd = g.createLinearGradient(0, top, 0, h);
            grd.addColorStop(0, `rgba(255,235,190,${(0.32 * k).toFixed(3)})`);
            grd.addColorStop(0.5, `rgba(255,220,170,${(0.14 * k).toFixed(3)})`);
            grd.addColorStop(1, "rgba(255,210,160,0)");
            g.fillStyle = grd;
            g.beginPath();
            g.moveTo(sx - 18, top);
            g.lineTo(sx + 18, top);
            g.lineTo(sx + 140, h);
            g.lineTo(sx - 140, h);
            g.closePath();
            g.fill();
            drew = true;
          }
        }

        // --- 1.0: asfalto bagnato che riflette il cielo: in basso un velo
        // del colore del cielo (di giorno chiaro e freddo, di notte il
        // chiarore arancio della città), più forte col bagnato pieno ---
        const sheenK = !outView && !info.inTunnel && info.view !== "piedi" ? Math.max(0, Math.min(1, (wetRoad - 0.25) / 0.6)) * (1 - Math.min(1, worldNum("snowCover") * 2)) : 0;
        if (sheenK > 0.02) {
          const col = info.night ? "255,170,90" : info.weather === "sereno" ? "190,210,235" : "160,170,182";
          const a = (info.night ? 0.07 : 0.06) * sheenK;
          const grd = g.createLinearGradient(0, h * 0.55, 0, h);
          grd.addColorStop(0, `rgba(${col},0)`);
          grd.addColorStop(1, `rgba(${col},${a.toFixed(3)})`);
          g.fillStyle = grd;
          g.fillRect(0, h * 0.55, w, h * 0.45);
          drew = true;
        }

        // --- Foschia del mattino: velo chiaro sull'orizzonte (le cose
        // lontane sbiadiscono, quelle vicine no) ---
        const hazeTarget = !info.inTunnel && info.view !== "alto" && info.view !== "elicottero" && info.weather === "sereno" ? Math.min(1, worldNum("mist")) : 0;
        hazeK += (hazeTarget - hazeK) * Math.min(1, dt * 0.5);
        if (hazeK > 0.02) {
          const grd = g.createLinearGradient(0, h * 0.25, 0, h * 0.7);
          grd.addColorStop(0, "rgba(236,234,232,0)");
          grd.addColorStop(0.45, `rgba(236,234,232,${(0.22 * hazeK).toFixed(3)})`);
          grd.addColorStop(1, "rgba(236,234,232,0)");
          g.fillStyle = grd;
          g.fillRect(0, h * 0.25, w, h * 0.45);
          drew = true;
        }

        // --- Luci della galleria: lampade ogni 12 m sopra la strada; in
        // corsa passano sopra a ritmo (oltre 4 passaggi al secondo il ritmo
        // si attenua: niente sfarfallio) ---
        tunnelK += ((info.inTunnel && info.view !== "alto" && info.view !== "elicottero" ? 1 : 0) - tunnelK) * Math.min(1, dt * 3);
        if (tunnelK > 0.02) {
          const v = speedKmh / 3.6;
          const rate = v / 12; // lampade al secondo
          tunnelPhase = (tunnelPhase + rate * dt) % 1;
          const depth = Math.max(0, 1 - Math.max(0, rate - 2) / 3); // quanto si sente il ritmo
          const pulse = 0.65 + 0.35 * depth * Math.cos(tunnelPhase * Math.PI * 2);
          const a = 0.16 * tunnelK * pulse;
          const grd = g.createRadialGradient(w / 2, -h * 0.1, h * 0.05, w / 2, -h * 0.1, h * 0.75);
          grd.addColorStop(0, `rgba(255,190,110,${a.toFixed(3)})`);
          grd.addColorStop(1, "rgba(255,170,90,0)");
          g.fillStyle = grd;
          g.fillRect(0, 0, w, h * 0.65);
          drew = true;
        }

        // --- Gocce, bordi scuri e brina ---
        windshield(info, dt, w, h);
        edges(info, dt, w, h, fast);

        // --- Colore dell'ora (la transizione di 2 s la fa il CSS) ---
        const tintNow = tintFor(num(info.hour, 12), info.sun ? info.sun.el : undefined, info.weather);
        if (tintNow !== lastTint) {
          lastTint = tintNow;
          tint.style.background = tintNow;
        }

        // --- Galleria: entrando buio forte, poi gli occhi si abituano;
        // uscendo abbaglia (meno col sole basso o col brutto tempo) ---
        if (wasTunnel && !info.inTunnel && !info.night) {
          const sunny = info.weather === "sereno" ? 1 : 0.6;
          const high = Math.max(0.4, Math.min(1, el / 0.35));
          glareLevel = 0.85 * sunny * high * Math.min(1, 0.4 + tunnelTime / 4);
        }
        tunnelTime = info.inTunnel ? tunnelTime + dt : 0;
        wasTunnel = info.inTunnel;
        glareLevel = Math.max(0, glareLevel - dt * 0.8);
        const tunnelDark = info.inTunnel ? (info.night ? 0.15 : 0.25 + 0.3 * Math.max(0, 1 - tunnelTime / 2.5)) : 0;
        darkLevel += (tunnelDark - darkLevel) * Math.min(1, dt * 3);
        // --- Lampo dei fulmini (non in galleria): tutto lo schermo si
        // schiarisce per un attimo, di più di notte ---
        const bolt = info.inTunnel ? 0 : Math.max(0, Math.min(1, worldNum("lightning")));
        if (bolt > 0.01) {
          g.fillStyle = `rgba(235,240,255,${((info.night ? 0.55 : 0.3) * bolt).toFixed(3)})`;
          g.fillRect(0, 0, w, h);
          drew = true;
        }
        // 1.0: lo stile si tocca solo quando cambia (ogni scrittura costa)
        const glareNow = glareLevel > darkLevel ? `rgba(255,252,240,${glareLevel.toFixed(3)})` : `rgba(0,0,0,${darkLevel.toFixed(3)})`;
        if (glareNow !== lastGlare) {
          lastGlare = glareNow;
          glare.style.background = glareNow;
        }
      },

      // Dissolvenza al nero, fn al buio, poi si torna a vedere.
      fade(fn) {
        fadeEl.style.transition = "opacity 0.22s ease-in";
        fadeEl.style.opacity = "1";
        setTimeout(() => {
          fn();
          setTimeout(() => {
            fadeEl.style.transition = "opacity 0.45s ease-out";
            fadeEl.style.opacity = "0";
          }, 120);
        }, 230);
      },

      toggleTelemetry() {
        tele.hidden = !tele.hidden;
        if (!tele.hidden) {
          peaks.lat = peaks.lon = peaks.brake = peaks.kmh = 0;
          gTrail.length = 0;
        }
        return !tele.hidden;
      },

      // Telemetria: carico sulle ruote, aderenza usata, deriva, pattinamento,
      // cerchio dell'aderenza (g) e picchi da quando è aperta.
      telemetry(car, dt) {
        if (tele.hidden || !car) return;
        dt = Math.max(0, Math.min(0.1, num(dt, 0)));
        const W = 320;
        const H = 300;
        if (tele.width !== W || tele.height !== H) {
          tele.width = W;
          tele.height = H;
        }
        const kmh = num(car.speedKmh, 0);
        history.push({ grip: Math.min(1.5, num(car.gripUse, 0)), slip: Math.min(40, Math.abs(num(car.slipAngleDeg, 0))), spin: num(car.wheelSpin, 0), kmh: Math.min(300, kmh), dt });
        let tot = 0;
        for (let i = history.length - 1; i >= 0; i--) {
          tot += history[i].dt;
          if (tot > 6) {
            history.splice(0, i);
            break;
          }
        }
        const latG = num(car.tireLatAcc, 0) / 9.81;
        const lonG = num(car.ax, 0) / 9.81;
        gTrail.push([latG, lonG]);
        if (gTrail.length > 90) gTrail.shift();
        peaks.lat = Math.max(peaks.lat, Math.abs(latG));
        if (lonG > peaks.lon) peaks.lon = lonG;
        if (-lonG > peaks.brake) peaks.brake = -lonG;
        peaks.kmh = Math.max(peaks.kmh, kmh);

        tg.clearRect(0, 0, W, H);
        tg.fillStyle = "rgba(12,14,18,0.82)";
        tg.fillRect(0, 0, W, H);
        tg.font = "11px -apple-system, Arial";
        tg.fillStyle = "#cfd2d6";
        tg.fillText("Telemetria (T)", 10, 16);
        // grafici
        const gx = 10;
        const gy = 26;
        const gw = 190;
        const gh = 90;
        tg.strokeStyle = "#3a3f48";
        tg.strokeRect(gx, gy, gw, gh);
        const line = (key, max, color) => {
          tg.strokeStyle = color;
          tg.lineWidth = 1.5;
          tg.beginPath();
          let t = 0;
          for (let i = history.length - 1; i >= 0; i--) {
            const x = gx + gw - (t / 6) * gw;
            const y = gy + gh - (num(history[i][key], 0) / max) * gh;
            if (i === history.length - 1) tg.moveTo(x, y);
            else tg.lineTo(x, y);
            t += history[i].dt;
          }
          tg.stroke();
        };
        line("grip", 1.5, "#4fc3f7");
        line("slip", 40, "#ffb74d");
        line("spin", 1, "#ef5350");
        line("kmh", 300, "#e0e0e0");
        tg.fillStyle = "#4fc3f7";
        tg.fillText("aderenza usata", gx, gy + gh + 14);
        tg.fillStyle = "#ffb74d";
        tg.fillText("deriva", gx + 92, gy + gh + 14);
        tg.fillStyle = "#ef5350";
        tg.fillText("pattina", gx + 140, gy + gh + 14);
        tg.fillStyle = "#e0e0e0";
        tg.fillText(`${Math.round(kmh)} km/h`, gx + 140, gy + 12);
        // carico sulle ruote: vista dall'alto
        const bx = 222;
        const by = 30;
        const maxL = (num(car.mass, 1200) * 9.81) / 2;
        tg.fillStyle = "#cfd2d6";
        tg.fillText("carico ruote", bx, by - 6);
        const pos = [[0, 0], [52, 0], [0, 64], [52, 64]];
        (car.loads || []).forEach((L, i) => {
          if (i > 3) return;
          const frac = Math.max(0, Math.min(1, num(L, 0) / maxL));
          const x = bx + pos[i][0];
          const y = by + pos[i][1];
          const lifted = car.lifted && car.lifted[i];
          tg.strokeStyle = "#555b66";
          tg.strokeRect(x, y, 38, 50);
          tg.fillStyle = lifted ? "#ef5350" : car.punctured && car.punctured[i] ? "#ffb74d" : "#66bb6a";
          tg.fillRect(x + 1, y + 49 - frac * 48, 36, frac * 48);
          tg.fillStyle = "#fff";
          tg.fillText(lifted ? "su" : String(Math.round(num(L, 0) / 9.81)), x + 4, y + 62);
        });
        // numeri
        const setup = car.setup || {};
        const rows = [
          `laterale ${latG.toFixed(2)} g · longitudinale ${lonG.toFixed(2)} g`,
          `trazione ${car.drivetrain === "awd" ? "integrale" : car.isBike ? "moto" : "posteriore"} · autobloccante ${Math.round(num(setup.lsd, 0) * 100)}%`,
          `pendenza ${(num(car.grade, 0) * 100).toFixed(1)}% · scia ${Math.round(num(car.draft, 0) * 100)}% · acqua ${Math.round(num(car.aquaplane, 0) * 100)}%`,
          `superficie ${car.surfaceName || "asfalto"} · aderenza ${Math.round(num(car.surfaceGrip, 1) * 100)}%`,
        ];
        tg.fillStyle = "#cfd2d6";
        rows.forEach((r, i) => tg.fillText(r, 10, 150 + i * 15));

        // cerchio dell'aderenza: dove sta la gomma tra curva (x) e
        // accelerazione/frenata (y); i cerchi sono 0,5 g e 1 g
        const cx = 60;
        const cy = 250;
        const R = 38; // 1 g
        tg.strokeStyle = "#3a3f48";
        tg.beginPath();
        tg.arc(cx, cy, R, 0, Math.PI * 2);
        tg.moveTo(cx + R / 2, cy);
        tg.arc(cx, cy, R / 2, 0, Math.PI * 2);
        tg.moveTo(cx - R - 4, cy);
        tg.lineTo(cx + R + 4, cy);
        tg.moveTo(cx, cy - R - 4);
        tg.lineTo(cx, cy + R + 4);
        tg.stroke();
        const clampG = (v) => Math.max(-1.4, Math.min(1.4, v));
        for (let i = 0; i < gTrail.length; i++) {
          const [a, b] = gTrail[i];
          tg.fillStyle = `rgba(79,195,247,${(0.15 + (0.6 * i) / gTrail.length).toFixed(3)})`;
          tg.fillRect(cx + clampG(a) * R - 1, cy - clampG(b) * R - 1, 2, 2);
        }
        tg.fillStyle = "#ffffff";
        tg.beginPath();
        tg.arc(cx + clampG(latG) * R, cy - clampG(lonG) * R, 3, 0, Math.PI * 2);
        tg.fill();
        tg.fillStyle = "#8a9099";
        tg.fillText("g", cx + R + 6, cy + 4);
        // picchi e condizioni
        const info = lastInfo || {};
        const hr = num(info.hour, 0);
        const hh = String(Math.floor(hr)).padStart(2, "0");
        const mm = String(Math.floor((hr % 1) * 60)).padStart(2, "0");
        const peakRows = [
          `picco laterale ${peaks.lat.toFixed(2)} g`,
          `picco accelerazione ${peaks.lon.toFixed(2)} g`,
          `picco frenata ${peaks.brake.toFixed(2)} g`,
          `velocità massima ${Math.round(peaks.kmh)} km/h`,
          `${hh}:${mm} · ${info.weather || "sereno"}${info.inTunnel ? " · galleria" : ""}`,
        ];
        tg.fillStyle = "#cfd2d6";
        peakRows.forEach((r, i) => tg.fillText(r, 118, 222 + i * 15));
      },
    };
  }

  window.Fx2D = { create };
})();
