// ============================================================================
// GRAFO DELLE STRADE — dalle linee delle strade della mappa (mapbox-streets
// v8) costruisce incroci e tratti, per far muovere traffico, pedoni, tram e
// polizia lungo strade vere. Le linee si spezzano dove due strade si toccano.
// ============================================================================

(function () {
  const KEY_STEP = 0.5; // metri: punti più vicini di così sono lo stesso nodo

  function key(x, y) {
    return `${Math.round(x / KEY_STEP)},${Math.round(y / KEY_STEP)}`;
  }

  function build(lines) {
    // quante linee passano da ogni vertice: dove sono 2 o più è un incrocio
    const count = new Map();
    for (const l of lines) for (const [x, y] of l.pts) count.set(key(x, y), (count.get(key(x, y)) || 0) + 1);
    const nodes = new Map();
    const edges = [];
    const nodeAt = (x, y) => {
      const k = key(x, y);
      let n = nodes.get(k);
      if (!n) {
        n = { k, x, y, edges: [] };
        nodes.set(k, n);
      }
      return n;
    };
    for (const l of lines) {
      let cur = [l.pts[0]];
      for (let i = 1; i < l.pts.length; i++) {
        cur.push(l.pts[i]);
        const last = i === l.pts.length - 1;
        if (last || count.get(key(l.pts[i][0], l.pts[i][1])) > 1) {
          if (cur.length > 1) addEdge(cur, l);
          cur = [l.pts[i]];
        }
      }
    }
    function addEdge(pts, l) {
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const len = cum[cum.length - 1];
      if (len < 0.5) return;
      const a = nodeAt(pts[0][0], pts[0][1]);
      const b = nodeAt(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      const e = { id: edges.length, a, b, pts, cum, len, cls: l.cls, type: l.type, oneway: !!l.oneway };
      edges.push(e);
      a.edges.push(e);
      b.edges.push(e);
    }
    return { nodes, edges };
  }

  // Punto e direzione a distanza s lungo il tratto (dir 1: da a verso b).
  function pointAt(e, s, dir) {
    const d = dir > 0 ? s : e.len - s;
    const cum = e.cum;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < d) i++;
    const t = (d - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
    const [ax, ay] = e.pts[i - 1];
    const [bx, by] = e.pts[i];
    let hx = bx - ax;
    let hy = by - ay;
    const hl = Math.hypot(hx, hy) || 1;
    hx /= hl;
    hy /= hl;
    if (dir < 0) {
      hx = -hx;
      hy = -hy;
    }
    return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, hx, hy };
  }

  // Tratto successivo all'arrivo nel nodo `node`, venendo da `from`.
  // Preferisce andare dritto; rispetta i sensi unici.
  function nextEdge(node, from, fromHeading, rng, allowed) {
    const options = [];
    for (const e of node.edges) {
      if (e === from && node.edges.length > 1) continue;
      if (allowed && !allowed(e)) continue;
      const dir = e.a === node ? 1 : -1;
      if (e.oneway && dir < 0) continue;
      const p = pointAt(e, Math.min(3, e.len), dir);
      const dot = fromHeading ? p.hx * fromHeading[0] + p.hy * fromHeading[1] : 0;
      options.push({ e, dir, w: 1 + Math.max(0, dot) * 2 });
    }
    if (!options.length) {
      if (from && (!allowed || allowed(from))) return { e: from, dir: from.a === node ? 1 : -1 }; // inversione
      return null;
    }
    let total = options.reduce((s, o) => s + o.w, 0) * (rng || Math.random)();
    for (const o of options) {
      total -= o.w;
      if (total <= 0) return o;
    }
    return options[options.length - 1];
  }

  function nearestNode(graph, x, y, allowed) {
    let best = null;
    let bestD = Infinity;
    for (const n of graph.nodes.values()) {
      if (allowed && !n.edges.some(allowed)) continue;
      const d = (n.x - x) ** 2 + (n.y - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  }

  // Percorso più breve tra due nodi (Dijkstra): lista di {e, dir}.
  function shortestPath(graph, start, goal, allowed) {
    if (!start || !goal) return null;
    const dist = new Map([[start.k, 0]]);
    const prev = new Map();
    const open = [start];
    const done = new Set();
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (dist.get(open[i].k) < dist.get(open[bi].k)) bi = i;
      const n = open.splice(bi, 1)[0];
      if (done.has(n.k)) continue;
      done.add(n.k);
      if (n === goal) break;
      for (const e of n.edges) {
        if (allowed && !allowed(e)) continue;
        const dir = e.a === n ? 1 : -1;
        const m = dir > 0 ? e.b : e.a;
        const nd = dist.get(n.k) + e.len;
        if (nd < (dist.has(m.k) ? dist.get(m.k) : Infinity)) {
          dist.set(m.k, nd);
          prev.set(m.k, { n, e, dir });
          open.push(m);
        }
      }
    }
    if (!prev.has(goal.k)) return start === goal ? [] : null;
    const path = [];
    let k = goal.k;
    while (prev.has(k)) {
      const p = prev.get(k);
      path.unshift({ e: p.e, dir: p.dir });
      k = p.n.k;
    }
    return path;
  }

  window.RoadGraph = { build, pointAt, nextEdge, nearestNode, shortestPath };
})();
