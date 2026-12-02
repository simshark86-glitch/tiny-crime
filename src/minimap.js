// ============================================================================
// MINIMAPPA — tonda, in alto a sinistra, ruota con l'auto (avanti = in su).
// Disegna strade e palazzi già letti per la fisica e la linea del percorso:
// nessuna mappa Mapbox in più da caricare.
// ============================================================================

(function () {
  const RANGE_M = 160; // metri dal centro al bordo (si allarga con la velocità)

  function create() {
    const canvas = document.getElementById("minimap");
    const g = canvas.getContext("2d");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const SIZE = 170;
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    let visible = true;
    let age = 1;
    let range = RANGE_M;
    let pulse = 0;
    let northUp = false; // opzione: nord sempre in alto invece di girare con l'auto

    // Scala: la lunghezza "tonda" più vicina a 40 px.
    function scaleBar(k) {
      const want = 40 / k;
      const nice = [10, 20, 25, 50, 100, 200, 250, 500];
      let m = nice[0];
      for (const n of nice) if (Math.abs(n - want) < Math.abs(m - want)) m = n;
      return m;
    }

    return {
      setNorthUp(v) {
        northUp = !!v;
      },
      setVisible(v) {
        visible = v;
        document.body.classList.toggle("no-minimap", !v);
      },
      // buildings: [{ring}], roads: [{pts, cls}], route: [[x,y]] o null,
      // others: [{x, y, color, square}] (traffico, polizia, obiettivi, posti)
      // fresh: tratti di strada mai percorsi [[a, b]] (in giallo) o null
      // opts: { speedKmh, onFoot, wanted, track } — track: punti [[x,y]] della
      // traccia del viaggio (facoltativa); zoom con la velocità, segno di chi va
      // a piedi, bordo lampeggiante se ricercati. Un puntino con edge: true fuori
      // dal cerchio resta sul bordo come freccia (obiettivi, destinazione).
      update(dt, car, buildings, roads, route, others, night, fresh, opts) {
        const o2 = opts || {};
        // a piedi si vede più da vicino; in auto lo zoom si allarga con la velocità
        // vicino a una svolta del navigatore si stringe per vedere l'incrocio
        const wantRange = o2.onFoot ? 75 : o2.turnNear ? 95 : RANGE_M + Math.max(0, Math.min(1, ((o2.speedKmh || 0) - 50) / 100)) * 110;
        pulse += dt;
        range += (wantRange - range) * Math.min(1, dt * 1.5);
        if (!visible) return;
        age += dt;
        if (age < 1 / 15) return;
        age = 0;
        const c = SIZE / 2; // il canvas è sempre 170 px: con il CSS si rimpicciolisce
        const k = c / range;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, SIZE, SIZE);
        g.save();
        g.beginPath();
        g.arc(c, c, c, 0, Math.PI * 2);
        g.clip();
        g.fillStyle = night ? "#20242c" : "#eef0f2";
        g.fillRect(0, 0, SIZE, SIZE);
        // mondo → minimappa: centro sull'auto, avanti in su
        const h = northUp ? 0 : car.theta; // col nord in alto la mappa non gira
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
        if (fresh && fresh.length) {
          g.strokeStyle = night ? "rgba(255,210,60,0.75)" : "rgba(245,180,0,0.85)";
          g.lineWidth = 3;
          for (const seg of fresh) stroke(seg);
        }
        // traccia del viaggio (dove si è passati): sottile e tratteggiata
        if (o2.track && o2.track.length > 1) {
          g.save();
          g.strokeStyle = night ? "rgba(120,170,255,0.55)" : "rgba(26,115,232,0.45)";
          g.lineWidth = 2;
          g.setLineDash([3, 3]);
          stroke(o2.track);
          g.restore();
        }
        if (route) {
          g.strokeStyle = "#1a73e8";
          g.lineWidth = 5;
          stroke(route);
        }
        for (const o of others || []) {
          let [px, py] = tx(o.x, o.y);
          const dx = px - c;
          const dy = py - c;
          const dist = Math.hypot(dx, dy);
          if (dist > c - 9) {
            // fuori dal cerchio: gli obiettivi restano sul bordo come freccia
            if (!o.edge) continue;
            const ux = dx / dist;
            const uy = dy / dist;
            px = c + ux * (c - 9);
            py = c + uy * (c - 9);
            g.fillStyle = o.color;
            g.strokeStyle = "#111";
            g.lineWidth = 1.2;
            g.beginPath();
            g.moveTo(px + ux * 7, py + uy * 7);
            g.lineTo(px - uy * 5.5 - ux * 2, py + ux * 5.5 - uy * 2);
            g.lineTo(px + uy * 5.5 - ux * 2, py - ux * 5.5 - uy * 2);
            g.closePath();
            g.fill();
            g.stroke();
            continue;
          }
          g.fillStyle = o.color;
          g.beginPath();
          if (o.square) {
            g.rect(px - (o.r || 3.5), py - (o.r || 3.5), (o.r || 3.5) * 2, (o.r || 3.5) * 2);
            g.fill();
            g.strokeStyle = "#111";
            g.lineWidth = 1;
            g.stroke();
          } else {
            g.arc(px, py, o.r || 3.5, 0, Math.PI * 2);
            g.fill();
          }
        }
        // N del nord sul bordo
        const na = -h; // il nord ruota con la mappa
        const nx = c + Math.sin(na) * (c - 10);
        const ny = c - Math.cos(na) * (c - 10);
        // barra della scala in basso
        const sm = scaleBar(k);
        const sw = sm * k;
        g.strokeStyle = night ? "rgba(255,255,255,0.8)" : "rgba(20,20,20,0.75)";
        g.fillStyle = g.strokeStyle;
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(c - sw / 2, SIZE - 22);
        g.lineTo(c - sw / 2, SIZE - 18);
        g.lineTo(c + sw / 2, SIZE - 18);
        g.lineTo(c + sw / 2, SIZE - 22);
        g.stroke();
        g.font = "600 9px -apple-system, Arial";
        g.textAlign = "center";
        g.textBaseline = "bottom";
        g.fillText(`${sm} m`, c, SIZE - 23);
        g.restore();
        // ricercato: il bordo lampeggia rosso e blu
        if (o2.wanted > 0) {
          const on = Math.floor(pulse * 3) % 2 === 0;
          g.strokeStyle = on ? "rgba(255,40,40,0.9)" : "rgba(40,90,255,0.9)";
          g.lineWidth = 2 + Math.min(4, o2.wanted);
          g.beginPath();
          g.arc(c, c, c - g.lineWidth / 2, 0, Math.PI * 2);
          g.stroke();
        }
        g.fillStyle = "rgba(0,0,0,0.55)";
        g.beginPath();
        g.arc(nx, ny, 8, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#fff";
        g.font = "bold 10px Arial";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText("N", nx, ny + 0.5);
        if (o2.onFoot) {
          // a piedi: pallino blu
          g.fillStyle = "#1a73e8";
          g.strokeStyle = "#fff";
          g.lineWidth = 2;
          g.beginPath();
          g.arc(c, c, 5.5, 0, Math.PI * 2);
          g.fill();
          g.stroke();
          return;
        }
        // auto al centro (col nord in alto la freccia gira con l'auto)
        g.save();
        if (northUp) {
          g.translate(c, c);
          g.rotate(car.theta);
          g.translate(-c, -c);
        }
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
        g.restore();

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
