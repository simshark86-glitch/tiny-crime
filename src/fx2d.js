// ============================================================================
// EFFETTI SULLO SCHERMO — sopra la mappa, in 2D:
//   linee di velocità oltre i 120 km/h, colore che segue l'ora (caldo al
//   tramonto, freddo di notte), riflesso del sole basso davanti, abbagliamento
//   all'uscita delle gallerie, dissolvenza (tasto R) e telemetria (tasto T).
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
    let wasTunnel = false;
    const history = []; // telemetria: ultimi 6 s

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

    // Colore dell'ora: alba rosata, giorno neutro, tramonto arancio, notte blu.
    function tintFor(hour) {
      const k = (a, b, x) => Math.max(0, Math.min(1, (x - a) / (b - a)));
      const dawn = hour >= 5 && hour < 9 ? 1 - Math.abs(hour - 6.8) / 1.8 : 0;
      const dusk = hour >= 16.5 && hour < 21 ? 1 - Math.abs(hour - 19) / 2 : 0;
      const night = hour < 5.5 ? 1 : hour > 20.5 ? k(20.5, 21.5, hour) : hour < 6.5 ? 1 - k(5.5, 6.5, hour) : 0;
      if (night > 0.05) return `rgba(40, 70, 150, ${0.26 * night})`;
      if (dusk > 0.05) return `rgba(255, 130, 50, ${0.22 * Math.max(0, dusk)})`;
      if (dawn > 0.05) return `rgba(255, 160, 140, ${0.16 * Math.max(0, dawn)})`;
      return "rgba(0,0,0,0)";
    }

    return {
      // info: { speedKmh, view, hour, inTunnel, sun:{az,el}, sunScreen:[x,y]|null, weather, dt }
      update(info) {
        resize();
        const w = canvas.width;
        const h = canvas.height;
        g.clearRect(0, 0, w, h);
        const dt = info.dt;

        // --- Linee di velocità ---
        const fast = info.view !== "alto" && info.view !== "elicottero" ? Math.max(0, Math.min(1, (info.speedKmh - 120) / 120)) : 0;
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
        }

        // --- Riflesso del sole (sole basso, cielo sereno, davanti) ---
        if (info.sunScreen && info.weather === "sereno") {
          const [sx, sy] = info.sunScreen;
          const low = Math.max(0, 1 - info.sun.el / 0.45);
          const inView = sx > -w * 0.1 && sx < w * 1.1 && sy > -h * 0.2 && sy < h * 0.8;
          if (inView && low > 0) {
            const k = low * Math.max(0, 1 - Math.abs(sx - w / 2) / (w * 0.75));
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
          }
        }

        // --- Colore dell'ora ---
        tint.style.background = tintFor(info.hour);

        // --- Galleria: dentro un po' più buio, uscendo abbaglia ---
        if (wasTunnel && !info.inTunnel && !info.night) glareLevel = 0.85;
        wasTunnel = info.inTunnel;
        glareLevel = Math.max(0, glareLevel - dt * 0.8);
        darkLevel += ((info.inTunnel ? 0.35 : 0) - darkLevel) * Math.min(1, dt * 3);
        glare.style.background = glareLevel > darkLevel ? `rgba(255,252,240,${glareLevel})` : `rgba(0,0,0,${darkLevel})`;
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
        return !tele.hidden;
      },

      // Telemetria: carico sulle ruote, aderenza usata, deriva, pattinamento.
      telemetry(car, dt) {
        if (tele.hidden) return;
        const W = 320;
        const H = 210;
        if (tele.width !== W) {
          tele.width = W;
          tele.height = H;
        }
        history.push({ grip: Math.min(1.5, car.gripUse), slip: Math.min(40, Math.abs(car.slipAngleDeg)), spin: car.wheelSpin, kmh: Math.min(300, car.speedKmh), dt });
        let tot = 0;
        for (let i = history.length - 1; i >= 0; i--) {
          tot += history[i].dt;
          if (tot > 6) {
            history.splice(0, i);
            break;
          }
        }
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
            const y = gy + gh - (history[i][key] / max) * gh;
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
        tg.fillText(`${Math.round(car.speedKmh)} km/h`, gx + 140, gy + 12);
        // carico sulle ruote: vista dall'alto
        const bx = 222;
        const by = 30;
        const maxL = (car.mass * 9.81) / 2;
        tg.fillStyle = "#cfd2d6";
        tg.fillText("carico ruote", bx, by - 6);
        const pos = [[0, 0], [52, 0], [0, 64], [52, 64]];
        car.loads.forEach((L, i) => {
          const frac = Math.min(1, L / maxL);
          const x = bx + pos[i][0];
          const y = by + pos[i][1];
          tg.strokeStyle = "#555b66";
          tg.strokeRect(x, y, 38, 50);
          tg.fillStyle = car.lifted[i] ? "#ef5350" : car.punctured[i] ? "#ffb74d" : "#66bb6a";
          tg.fillRect(x + 1, y + 49 - frac * 48, 36, frac * 48);
          tg.fillStyle = "#fff";
          tg.fillText(car.lifted[i] ? "su" : String(Math.round(L / 9.81)), x + 4, y + 62);
        });
        // numeri
        const rows = [
          `laterale ${(car.tireLatAcc / 9.81).toFixed(2)} g · longitudinale ${(car.ax / 9.81).toFixed(2)} g`,
          `trazione ${car.drivetrain === "awd" ? "integrale" : car.isBike ? "moto" : "posteriore"} · autobloccante ${Math.round(car.setup.lsd * 100)}%`,
          `pendenza ${(car.grade * 100).toFixed(1)}% · scia ${Math.round(car.draft * 100)}% · acqua ${Math.round(car.aquaplane * 100)}%`,
          `superficie ${car.surfaceName} · aderenza ${Math.round(car.surfaceGrip * 100)}%`,
        ];
        tg.fillStyle = "#cfd2d6";
        rows.forEach((r, i) => tg.fillText(r, 10, 150 + i * 15));
      },
    };
  }

  window.Fx2D = { create };
})();
