// ============================================================================
// MINIMAPPA — tonda, in alto a sinistra, ruota con l'auto (avanti = in su).
// Disegna strade e palazzi già letti per la fisica e la linea del percorso:
// nessuna mappa Mapbox in più da caricare.
// ============================================================================

(function () {
  const RANGE_M = 160; // metri dal centro al bordo

  function create() {
    const canvas = document.getElementById("minimap");
    const g = canvas.getContext("2d");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const SIZE = 170;
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    let visible = true;
    let age = 1;

    return {
      setVisible(v) {
        visible = v;
        document.body.classList.toggle("no-minimap", !v);
      },
      // buildings: [{ring}], roads: [{pts, cls}], route: [[x,y]] o null,
      // others: [{x, y, color}] (traffico, polizia, obiettivi)
      update(dt, car, buildings, roads, route, others, night) {
        if (!visible) return;
        age += dt;
        if (age < 1 / 15) return;
        age = 0;
        const c = SIZE / 2; // il canvas è sempre 170 px: con il CSS si rimpicciolisce
        const k = c / RANGE_M;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, SIZE, SIZE);
        g.save();
        g.beginPath();
        g.arc(c, c, c, 0, Math.PI * 2);
        g.clip();
        g.fillStyle = night ? "#20242c" : "#eef0f2";
        g.fillRect(0, 0, SIZE, SIZE);
        // mondo → minimappa: centro sull'auto, avanti in su
        const h = car.theta;
        const cos = Math.cos(h);
        const sin = Math.sin(h);
        const tx = (x, y) => {
          const dx = x - car.x;
          const dy = y - car.y;
          // ruota di -heading: la direzione dell'auto finisce in su
          const rx = dx * cos - dy * sin;
          const ry = dx * sin + dy * cos;
          return [c + rx * k, c - ry * k];
        };
        g.fillStyle = night ? "#3a4150" : "#cfd3d9";
        for (const b of buildings) {
          g.beginPath();
          b.ring.forEach(([x, y], i) => {
            const [px, py] = tx(x, y);
            if (i) g.lineTo(px, py);
            else g.moveTo(px, py);
          });
          g.fill();
        }
        g.lineCap = "round";
        g.lineJoin = "round";
        for (const r of roads) {
          const minor = ["path", "footway", "steps", "corridor", "pedestrian", "service"].includes(r.cls);
          g.strokeStyle = night ? (minor ? "#3b4252" : "#6b7486") : minor ? "#ffffff" : "#ffffff";
          g.lineWidth = minor ? 2 : 5;
          if (!minor && !night) {
            g.strokeStyle = "#b9c0c9";
            g.lineWidth = 7;
            stroke(r.pts);
            g.strokeStyle = "#ffffff";
            g.lineWidth = 5;
          }
          stroke(r.pts);
        }
        if (route) {
          g.strokeStyle = "#1a73e8";
          g.lineWidth = 5;
          stroke(route);
        }
        for (const o of others || []) {
          const [px, py] = tx(o.x, o.y);
          g.fillStyle = o.color;
          g.beginPath();
          g.arc(px, py, o.r || 3.5, 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
        // auto al centro
        g.fillStyle = "#c8161b";
        g.strokeStyle = "#fff";
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(c, c - 9);
        g.lineTo(c + 6, c + 7);
        g.lineTo(c, c + 3);
        g.lineTo(c - 6, c + 7);
        g.closePath();
        g.fill();
        g.stroke();

        function stroke(pts) {
          g.beginPath();
          pts.forEach(([x, y], i) => {
            const [px, py] = tx(x, y);
            if (i) g.lineTo(px, py);
            else g.moveTo(px, py);
          });
          g.stroke();
        }
      },
    };
  }

  window.Minimap = { create };
})();
