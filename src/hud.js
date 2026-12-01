// ============================================================================
// CRUSCOTTO A SCHERMO — tachimetro analogico con contagiri e bussola.
// ============================================================================

(function () {
  function create() {
    const dial = document.getElementById("hud-dial");
    const g = dial.getContext("2d");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    dial.width = 190 * dpr;
    dial.height = 190 * dpr;
    g.scale(dpr, dpr);
    const needle = document.getElementById("compass-needle");
    let age = 1;

    function arcNeedle(cx, cy, r, frac, color, width) {
      const a0 = Math.PI * 0.75;
      const a = a0 + Math.PI * 1.5 * Math.max(0, Math.min(1, frac));
      g.strokeStyle = color;
      g.lineWidth = width;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      g.stroke();
    }

    function drawSpeedo(car) {
      const cx = 95;
      const cy = 95;
      g.clearRect(0, 0, 190, 190);
      g.beginPath();
      g.arc(cx, cy, 90, 0, Math.PI * 2);
      g.fillStyle = "rgba(12,13,16,0.72)";
      g.fill();
      const maxKmh = 260;
      const a0 = Math.PI * 0.75;
      g.font = "600 11px -apple-system, Arial";
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (let v = 0; v <= maxKmh; v += 20) {
        const a = a0 + (Math.PI * 1.5 * v) / maxKmh;
        const major = v % 40 === 0;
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
      // contagiri: arco interno colorato
      const rpmFrac = car.rpm / 8000;
      g.lineWidth = 6;
      g.strokeStyle = "rgba(255,255,255,0.12)";
      g.beginPath();
      g.arc(cx, cy, 38, a0, a0 + Math.PI * 1.5);
      g.stroke();
      g.strokeStyle = car.rpm > 6300 ? "#ff4a2a" : "#3aa5dd";
      g.beginPath();
      g.arc(cx, cy, 38, a0, a0 + Math.PI * 1.5 * Math.min(1, rpmFrac));
      g.stroke();
      arcNeedle(cx, cy, 76, car.speedKmh / maxKmh, "#ff4a2a", 3.5);
      g.beginPath();
      g.arc(cx, cy, 6, 0, Math.PI * 2);
      g.fillStyle = "#e8e8e8";
      g.fill();
      g.fillStyle = "#fff";
      g.font = "700 22px -apple-system, Arial";
      g.fillText(String(Math.round(car.speedKmh)), cx, cy + 52);
      g.font = "600 10px -apple-system, Arial";
      g.fillStyle = "#b8bcc2";
      g.fillText("km/h", cx, cy + 70);
    }

    return {
      update(dt, car, settings, camHeadingDeg) {
        age += dt;
        if (settings.hud.speedo === "analogico" && age > 1 / 30) {
          age = 0;
          drawSpeedo(car);
        }
        // la bussola mostra dov'è il nord rispetto alla visuale
        if (needle) needle.setAttribute("transform", `rotate(${-camHeadingDeg} 24 24)`);
      },
    };
  }

  window.GameHud = { create };
})();
