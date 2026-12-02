// ============================================================================
// CRUSCOTTO A SCHERMO — tachimetro analogico con contagiri e bussola.
// La scala segue la velocità massima del mezzo, la lancetta ha un po' di
// inerzia, il contagiri ha la zona rossa e la spia di cambiata, al centro c'è
// la marcia; il limite della strada è segnato sul quadrante.
// Qui ci sono anche: l'unità della velocità (km/h o mph), l'angolo della
// derapata, la velocità degli urti forti e il contatore dei fotogrammi (FPS).
// ============================================================================

(function () {
  function t(s, vars) {
    if (window.I18n) return window.I18n.t(s, vars);
    return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m)) : s;
  }
  const KMH_PER_MPH = 1.609344;

  // Testi brevi a schermo: angolo della derapata, urto, FPS.
  function overlay(id, cls) {
    let e = document.getElementById(id);
    if (!e) {
      e = document.createElement("div");
      e.id = id;
      e.className = cls || "";
      e.setAttribute("aria-hidden", "true");
      document.body.append(e);
    }
    return e;
  }

  // Funzioni pure (provate in node).
  // Angolo della derapata da mostrare: solo se si scivola davvero.
  function driftShown(slipDeg, speedKmh) {
    const a = Math.abs(slipDeg || 0);
    return speedKmh > 15 && a > 8 && a < 120 ? Math.round(a) : 0;
  }
  // Urto da mostrare: velocità d'impatto (m/s) in km/h, solo se forte.
  function impactShownKmh(ms) {
    const kmh = (ms || 0) * 3.6;
    return kmh >= 15 ? Math.round(kmh) : 0;
  }

  function create() {
    const dial = document.getElementById("hud-dial");
    const g = dial.getContext("2d");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    dial.width = 190 * dpr;
    dial.height = 190 * dpr;
    g.scale(dpr, dpr);
    const needle = document.getElementById("compass-needle");
    const unitEl = document.querySelector("#hud-speed-wrap .hud-unit");
    const driftEl = overlay("hud-drift", "hud-overlay");
    const impactEl = overlay("hud-impact", "hud-overlay");
    const fpsEl = overlay("hud-fps", "hud-overlay");
    let unitShown = "";
    let impactSeen = null; // conteggio degli urti già visti
    let impactTimer = 0;
    let driftShownDeg = 0;
    let driftHold = 0;
    let fpsFrames = 0;
    let fpsStart = 0;
    const driftTxt = document.createElement("span");
    const driftBar = document.createElement("span");
    driftBar.className = "hud-drift-bar";
    driftEl.replaceChildren(driftTxt, driftBar);
    let driftDegShown = -1;
    let age = 1;
    let shown = 0; // velocità mostrata dalla lancetta (con inerzia)
    let blink = 0;

    function arcNeedle(cx, cy, r, frac, color, width) {
      const a0 = Math.PI * 0.75;
      const a = a0 + Math.PI * 1.5 * Math.max(0, Math.min(1, frac));
      g.strokeStyle = color;
      g.lineWidth = width;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(cx - Math.cos(a) * 10, cy - Math.sin(a) * 10); // coda corta dietro il perno
      g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      g.stroke();
    }

    // Fondo scala: velocità massima del mezzo arrotondata ai 20 sopra (in
    // km/h o mph; in mph almeno 100).
    function scaleFor(extra, k) {
      const vmax = (extra && extra.vmaxKmh ? extra.vmaxKmh : 240) * k;
      return Math.max(k < 1 ? 100 : 160, Math.ceil((vmax * 1.08) / 20) * 20);
    }

    let uk = 1; // fattore dell'unità: 1 km/h, 1/1,609 mph
    let ul = "km/h";
    function drawSpeedo(car, extra) {
      const cx = 95;
      const cy = 95;
      g.clearRect(0, 0, 190, 190);
      g.beginPath();
      g.arc(cx, cy, 90, 0, Math.PI * 2);
      g.fillStyle = "rgba(12,13,16,0.72)";
      g.fill();
      const maxKmh = scaleFor(extra, uk);
      const step = maxKmh > 220 ? 20 : 10;
      const label = maxKmh > 220 ? 40 : 20;
      const a0 = Math.PI * 0.75;
      g.font = "600 11px -apple-system, Arial";
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (let v = 0; v <= maxKmh; v += step) {
        const a = a0 + (Math.PI * 1.5 * v) / maxKmh;
        const major = v % label === 0;
        g.strokeStyle = "#e8e8e8";
        g.lineWidth = major ? 2.5 : 1.2;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * 80, cy + Math.sin(a) * 80);
        g.lineTo(cx + Math.cos(a) * (major ? 68 : 73), cy + Math.sin(a) * (major ? 68 : 73));
        g.stroke();
        if (major) {
          g.fillStyle = "#d8dade";
          g.fillText(String(v), cx + Math.cos(a) * 57, cy + Math.sin(a) * 57);
        }
      }
      // limite della strada: tacca rossa sul bordo del quadrante
      const limit = extra && extra.limit ? extra.limit * uk : 0;
      if (limit && limit <= maxKmh) {
        const a = a0 + (Math.PI * 1.5 * limit) / maxKmh;
        g.strokeStyle = "#ff3b30";
        g.lineWidth = 4;
        g.beginPath();
        g.arc(cx, cy, 84, a - 0.04, a + 0.04);
        g.stroke();
      }
      // regolatore di velocità: tacca verde
      const cruise = extra && extra.cruiseKmh ? Math.round(extra.cruiseKmh * uk) : 0;
      if (cruise) {
        const a = a0 + (Math.PI * 1.5 * cruise) / maxKmh;
        g.strokeStyle = "#34c759";
        g.lineWidth = 4;
        g.beginPath();
        g.arc(cx, cy, 84, a - 0.035, a + 0.035);
        g.stroke();
      }
      // contagiri: arco interno colorato, zona rossa dall'85% dei giri massimi
      const maxRpm = car.maxRpm || 7000;
      const red = maxRpm * 0.85;
      const rpmFrac = car.rpm / (maxRpm * 1.05);
      g.lineWidth = 6;
      g.strokeStyle = "rgba(255,255,255,0.12)";
      g.beginPath();
      g.arc(cx, cy, 38, a0, a0 + Math.PI * 1.5);
      g.stroke();
      g.strokeStyle = "rgba(255,59,48,0.45)";
      g.beginPath();
      g.arc(cx, cy, 38, a0 + Math.PI * 1.5 * (red / (maxRpm * 1.05)), a0 + Math.PI * 1.5);
      g.stroke();
      const shiftNow = car.rpm > maxRpm * 0.93 && car.gear > 0;
      g.strokeStyle = car.rpm > red ? "#ff4a2a" : "#3aa5dd";
      g.beginPath();
      g.arc(cx, cy, 38, a0, a0 + Math.PI * 1.5 * Math.min(1, rpmFrac));
      g.stroke();
      // lancetta: arancione sopra il limite
      const over = limit && shown > limit + 3;
      arcNeedle(cx, cy, 76, shown / maxKmh, over ? "#ff9500" : "#ff4a2a", 3.5);
      g.beginPath();
      g.arc(cx, cy, 6, 0, Math.PI * 2);
      g.fillStyle = "#e8e8e8";
      g.fill();
      // marcia al centro, sopra il perno; spia di cambiata che lampeggia
      g.font = "700 15px -apple-system, Arial";
      g.fillStyle = shiftNow && blink % 0.2 < 0.1 ? "#ff3b30" : "#9fd3f5";
      g.fillText(car.gear === 0 ? "R" : car.gear === undefined ? "" : String(car.gear), cx, cy - 22);
      if (shiftNow) {
        g.beginPath();
        g.arc(cx, cy - 40, 3.5, 0, Math.PI * 2);
        g.fillStyle = blink % 0.2 < 0.1 ? "#ff3b30" : "rgba(255,59,48,0.25)";
        g.fill();
      }
      g.fillStyle = "#fff";
      g.font = "700 22px -apple-system, Arial";
      g.fillText(String(Math.round(car.speedKmh * uk)), cx, cy + 52);
      g.font = "600 10px -apple-system, Arial";
      g.fillStyle = "#b8bcc2";
      g.fillText(cruise ? `${ul} · ${t("reg.")} ${cruise}` : ul, cx, cy + 70);
    }

    return {
      // extra (facoltativo): { vmaxKmh, limit, cruiseKmh }
      update(dt, car, settings, camHeadingDeg, extra) {
        age += dt;
        blink += dt;
        const hd = settings.hud;
        uk = hd.units === "mph" ? 1 / KMH_PER_MPH : 1;
        ul = hd.units === "mph" ? "mph" : "km/h";
        if (unitEl && unitShown !== ul) {
          unitShown = ul;
          unitEl.textContent = ul;
        }
        // lancetta con un filo d'inerzia: sale e scende senza scatti
        const target = Number.isFinite(car.speedKmh) ? car.speedKmh * uk : 0;
        shown += (target - shown) * Math.min(1, dt * 9);
        if (settings.hud.speedo === "analogico" && age > 1 / 30) {
          age = 0;
          drawSpeedo(car, extra);
        }
        // la bussola mostra dov'è il nord rispetto alla visuale
        if (needle) needle.setAttribute("transform", `rotate(${-camHeadingDeg} 24 24)`);

        // angolo della derapata: resta un attimo dopo la fine, poi sfuma
        const onFoot = extra && extra.onFoot;
        const d = hd.driftMeter && !onFoot ? driftShown(car.slipAngleDeg, car.speedKmh) : 0;
        if (d) {
          driftShownDeg += (d - driftShownDeg) * Math.min(1, dt * 12);
          driftHold = 0.6;
        } else driftHold -= dt;
        const driftOn = driftHold > 0 && driftShownDeg > 0;
        if (driftOn) {
          const deg = Math.round(driftShownDeg);
          if (deg !== driftDegShown) {
            driftDegShown = deg;
            driftBar.style.width = `${Math.min(100, (deg / 60) * 100)}%`;
            driftTxt.textContent = t("Derapata {n}°", { n: deg });
          }
        } else driftShownDeg = 0;
        driftEl.classList.toggle("on", driftOn);

        // urto forte: velocità dell'impatto per un paio di secondi
        if (impactSeen === null) impactSeen = car.impactCount || 0;
        if ((car.impactCount || 0) !== impactSeen) {
          impactSeen = car.impactCount || 0;
          const kmh = impactShownKmh(car.lastImpact);
          if (kmh && hd.impactMsg && !onFoot) {
            impactEl.textContent = t("Urto a {v}", { v: `${Math.round(kmh * uk)} ${ul}` });
            impactTimer = 2.2;
          }
        }
        impactTimer -= dt;
        impactEl.classList.toggle("on", impactTimer > 0);

        // fotogrammi al secondo, contati ogni mezzo secondo con l'orologio
        // vero (il passo del gioco può essere limitato)
        if (hd.fps) {
          const now = performance.now();
          if (!fpsStart) fpsStart = now;
          fpsFrames += 1;
          if (now - fpsStart >= 500) {
            fpsEl.textContent = `${Math.round((fpsFrames * 1000) / (now - fpsStart))} FPS`;
            fpsFrames = 0;
            fpsStart = now;
          }
        } else fpsStart = 0;
        fpsEl.classList.toggle("on", !!hd.fps);
      },
    };
  }

  window.GameHud = { create, driftShown, impactShownKmh };
})();
