// ============================================================================
// PERCORSO GPS — calcolo con il servizio Directions di Mapbox (in auto, a
// piedi o in bici; istruzioni in italiano), percorsi alternativi, linea
// animata sulla strada, avanzamento: prossima manovra, corsia consigliata
// (dove Mapbox la indica), limite di velocità del tratto, arrivo e
// ricalcolo se si esce di strada. Tappe intermedie, scelta tra percorso
// consigliato, più veloce o più breve (tra le proposte già avute) e freccia
// a terra sottile prima delle svolte.
// Ogni calcolo è una richiesta Directions sulla quota dell'account Mapbox:
// si fa quando si sceglie la destinazione e, fuori percorso, al massimo una
// volta ogni REROUTE_MIN_S secondi.
// ============================================================================

(function () {
  const SOURCE_ID = "gps-route";
  const CASING_ID = "gps-route-casing";
  const LINE_ID = "gps-route-line";
  const FLOW_ID = "gps-route-flow";
  const ALT_ID = "gps-route-alt";
  const OFF_ROUTE_M = 25;
  const JOINED_M = 20; // entro questa distanza dalla linea si è "sul percorso"
  const REROUTE_MIN_S = 3;
  const ARRIVED_M = 20;
  const WAYPOINT_M = 30; // una tappa conta come raggiunta entro questa distanza
  const PROFILES = { auto: "driving", piedi: "walking", bici: "cycling" };

  // Freccia a terra prima della svolta: sottile e trasparente come la linea
  // del GPS (circa 35 cm alle vedute di guida), solo negli ultimi metri.
  const ARROW_SOURCE = "gps-arrow";
  const ARROW_LINE_ID = "gps-arrow-line";
  const ARROW_HEAD_ID = "gps-arrow-head";
  const ARROW_SHOW_M = 140; // si disegna da questa distanza dalla svolta
  const ARROW_BEFORE_M = 12; // metri di linea prima del punto di svolta
  const ARROW_AFTER_M = 9; // metri dopo (dentro la via nuova)
  const ARROW_WIDTH = ["interpolate", ["exponential", 2], ["zoom"], 16, 0.5, 20, 3.3, 22, 13];

  // Larghezza della linea che segue lo zoom. Sulla mappa si vede bene; alle
  // vedute di guida è una striscia sottile (circa 60 cm) e trasparente in
  // mezzo alla corsia, che non copre la strada.
  const WIDTH = ["interpolate", ["exponential", 2], ["zoom"], 10, 2.5, 15, 6, 17, 7, 20, 7, 22, 16];
  const CASING_WIDTH = ["interpolate", ["exponential", 2], ["zoom"], 10, 4.5, 15, 9, 17, 9, 20, 0, 22, 0];
  const FLOW_WIDTH = ["interpolate", ["exponential", 2], ["zoom"], 10, 1, 15, 2.5, 17, 2.5, 20, 2, 22, 4];
  // trasparenza: piena sulla mappa, leggera mentre si guida
  const LINE_OPACITY = ["interpolate", ["linear"], ["zoom"], 16, 1, 18.5, 0.45];
  const FLOW_OPACITY = ["interpolate", ["linear"], ["zoom"], 16, 0.8, 18.5, 0.35];

  // Trattini che scorrono nella direzione di marcia (sequenza ciclica).
  const DASH_STEPS = [
    [0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0],
    [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5],
  ];

  // Meno richieste a Mapbox: risposte già avute, tenute qualche minuto.
  // Stessa partenza (entro ~30 m), stessa meta e stesso mezzo = stessa risposta.
  const CACHE_MS = 3 * 60 * 1000;
  const directionsCache = new Map();
  const placesCache = new Map();
  function cached(cache, key) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.t < CACHE_MS) return hit.value;
    return null;
  }
  function remember(cache, key, value) {
    cache.set(key, { t: Date.now(), value });
    if (cache.size > 60) cache.delete(cache.keys().next().value);
  }
  window.MapboxRequests = { count: 0 }; // richieste fatte in questa partita

  function projectOnPolyline(px, py, pts, cum, fromIndex) {
    let best = { d2: Infinity, along: 0, index: 0 };
    for (let i = fromIndex || 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const qx = ax + dx * t;
      const qy = ay + dy * t;
      const d2 = (px - qx) ** 2 + (py - qy) ** 2;
      if (d2 < best.d2) best = { d2, along: cum[i] + Math.sqrt(len2) * t, index: i, qx, qy };
    }
    best.dist = Math.sqrt(best.d2);
    return best;
  }

  // Coordinate per Directions: partenza; tappe; meta.
  function coordsPath(a, vias, b) {
    return [a, ...(vias || []), b].map((c) => `${c[0]},${c[1]}`).join(";");
  }

  // Indice della proposta da scegliere: "veloce" = durata minima, "breve" =
  // distanza minima, altrimenti la prima (consigliata da Mapbox).
  function preferredIndex(routes, preference) {
    if (!routes || !routes.length) return 0;
    const field = preference === "veloce" ? "duration" : preference === "breve" ? "distance" : null;
    if (!field) return 0;
    let best = 0;
    for (let i = 1; i < routes.length; i++) if (routes[i][field] < routes[best][field]) best = i;
    return best;
  }

  // Punto della polilinea a `at` metri dall'inizio, con la direzione.
  function pointAt(pts, cum, at) {
    const end = cum[cum.length - 1];
    const a = Math.max(0, Math.min(end, at));
    for (let i = 0; i < pts.length - 1; i++) {
      if (cum[i + 1] >= a) {
        const seg = cum[i + 1] - cum[i] || 1;
        const k = (a - cum[i]) / seg;
        return { x: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, y: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k, i };
      }
    }
    const l = pts[pts.length - 1];
    return { x: l[0], y: l[1], i: pts.length - 2 };
  }

  // Freccia sulla strada intorno alla svolta (metri locali): asta che segue il
  // percorso da `before` metri prima a `after` metri dopo, punta triangolare
  // larga 1,4 m e lunga 1,8 m. null se il percorso è troppo corto.
  function arrowGeometry(pts, cum, along, before, after) {
    if (!pts || pts.length < 2) return null;
    const end = cum[cum.length - 1];
    const a0 = Math.max(0, along - before);
    const a1 = Math.min(end, along + after);
    const HEAD = 1.8;
    if (a1 - a0 < HEAD + 2) return null;
    const shaft = [];
    const tipAt = a1;
    const baseAt = a1 - HEAD;
    for (let s = a0; s < baseAt; s += 1.5) {
      const q = pointAt(pts, cum, s);
      shaft.push([q.x, q.y]);
    }
    const base = pointAt(pts, cum, baseAt);
    shaft.push([base.x, base.y]);
    const tip = pointAt(pts, cum, tipAt);
    let dx = tip.x - base.x;
    let dy = tip.y - base.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.2) return null;
    dx /= len;
    dy /= len;
    const w = 0.7;
    const head = [[base.x - dy * w, base.y + dx * w], [tip.x, tip.y], [base.x + dy * w, base.y - dx * w], [base.x - dy * w, base.y + dx * w]];
    return { shaft, head };
  }

  class RouteGuide {
    constructor(map, origin, token) {
      this.map = map;
      this.origin = origin;
      this.token = token;
      this.route = null;
      this.routes = []; // tutte le proposte di Mapbox (la prima è la consigliata)
      this.selected = 0;
      this.profile = "auto";
      this.destination = null; // [lng, lat]
      this.destMarker = null;
      this.pending = false;
      this.lastRequestTime = -Infinity;
      this.arrived = false;
      this.dashStep = 0;
      this.dashAge = 0;
      // tappe intermedie: [{ lngLat: [lng, lat], name }] nell'ordine di visita
      this.waypoints = [];
      this.reached = []; // tappe raggiunte e non ancora lette (takeReached)
      // tipo di percorso: "consigliato" (il primo di Mapbox), "veloce", "breve"
      this.preference = "consigliato";
      this.arrowKey = null;
    }

    // Quale delle proposte avute va scelta secondo la preferenza. Non fa
    // richieste: sceglie tra le risposte già arrivate.
    preferredIndex() {
      return preferredIndex(this.routes, this.preference);
    }

    setPreference(p) {
      this.preference = p === "veloce" || p === "breve" ? p : "consigliato";
      if (this.routes.length) this.select(this.preferredIndex());
    }

    // Tappe: si aggiungono prima della meta, nell'ordine in cui si scelgono.
    addWaypoint(lngLat, name) {
      if (this.waypoints.length >= 8) return false; // Directions ne accetta 25 in tutto
      this.waypoints.push({ lngLat: [lngLat[0], lngLat[1]], name: name || "" });
      return true;
    }

    removeWaypoint(i) {
      this.waypoints.splice(i, 1);
    }

    // Tappe raggiunte dall'ultima chiamata (per i messaggi e le schede).
    takeReached() {
      const out = this.reached;
      this.reached = [];
      return out;
    }

    ensureLayers() {
      const map = this.map;
      if (map.getSource(SOURCE_ID)) return;
      map.addSource(SOURCE_ID, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      const common = { type: "line", source: SOURCE_ID, slot: "middle", layout: { "line-cap": "round", "line-join": "round" } };
      map.addLayer({ ...common, id: ALT_ID, filter: ["==", ["get", "alt"], true], paint: { "line-color": "#8a97a8", "line-width": WIDTH, "line-emissive-strength": 1, "line-opacity": 0.75 } });
      const main = ["==", ["get", "alt"], false];
      map.addLayer({ ...common, id: CASING_ID, filter: main, paint: { "line-color": "#ffffff", "line-width": CASING_WIDTH, "line-emissive-strength": 1, "line-opacity": 0.9 } });
      map.addLayer({ ...common, id: LINE_ID, filter: main, paint: { "line-color": "#1a73e8", "line-width": WIDTH, "line-emissive-strength": 1, "line-opacity": LINE_OPACITY } });
      map.addLayer({
        ...common, id: FLOW_ID, filter: main,
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": FLOW_WIDTH, "line-emissive-strength": 1, "line-opacity": FLOW_OPACITY, "line-dasharray": DASH_STEPS[0] },
      });
    }

    // Fa scorrere i trattini lungo il percorso.
    animate(dt) {
      if (!this.route || !this.map.getLayer(FLOW_ID)) return;
      this.dashAge += dt;
      if (this.dashAge < 0.06) return;
      this.dashAge = 0;
      this.dashStep = (this.dashStep + 1) % DASH_STEPS.length;
      this.map.setPaintProperty(FLOW_ID, "line-dasharray", DASH_STEPS[this.dashStep]);
    }

    setDestination(lngLat) {
      this.destination = lngLat;
      this.arrived = false;
      if (!this.destMarker) this.destMarker = new mapboxgl.Marker({ color: "#e0262b" });
      this.destMarker.setLngLat(lngLat).addTo(this.map);
    }

    clear() {
      this.route = null;
      this.routes = [];
      this.destination = null;
      this.arrived = false;
      this.waypoints = [];
      this.reached = [];
      if (this.destMarker) this.destMarker.remove();
      const src = this.map.getSource(SOURCE_ID);
      if (src) src.setData({ type: "FeatureCollection", features: [] });
      this.hideArrow();
    }

    // --- Freccia a terra ----------------------------------------------------
    ensureArrowLayers() {
      const map = this.map;
      if (map.getSource(ARROW_SOURCE)) return;
      map.addSource(ARROW_SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: ARROW_LINE_ID, type: "line", source: ARROW_SOURCE, slot: "middle",
        filter: ["==", ["geometry-type"], "LineString"],
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": ARROW_WIDTH, "line-emissive-strength": 1, "line-opacity": 0.55 },
      });
      map.addLayer({
        id: ARROW_HEAD_ID, type: "fill", source: ARROW_SOURCE, slot: "middle",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": "#ffffff", "fill-emissive-strength": 1, "fill-opacity": 0.55 },
      });
    }

    hideArrow() {
      if (this.arrowKey === null) return;
      this.arrowKey = null;
      const src = this.map.getSource(ARROW_SOURCE);
      if (src) src.setData({ type: "FeatureCollection", features: [] });
    }

    // Disegna la freccia alla svolta `step` (una volta per manovra).
    showArrow(step) {
      const key = step.along;
      if (this.arrowKey === key) return;
      const geo = arrowGeometry(this.route.pts, this.route.cum, step.along, ARROW_BEFORE_M, ARROW_AFTER_M);
      if (!geo) return this.hideArrow();
      this.arrowKey = key;
      const ll = (p) => this.origin.toLngLat(p[0], p[1]);
      try {
        this.ensureArrowLayers();
        this.map.getSource(ARROW_SOURCE).setData({
          type: "FeatureCollection",
          features: [
            { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: geo.shaft.map(ll) } },
            { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [geo.head.map(ll)] } },
          ],
        });
      } catch (e) {}
    }

    // Calcola il percorso dalla posizione dell'auto alla destinazione.
    // keepChoice: in un ricalcolo si prende sempre la proposta consigliata.
    async plan(fromLngLat, nowS) {
      if (!this.destination || this.pending) return;
      this.pending = true;
      this.lastRequestTime = nowS;
      const [a, b] = [fromLngLat, this.destination];
      const profile = PROFILES[this.profile] || "driving";
      const vias = this.waypoints.map((w) => w.lngLat);
      // con le tappe niente alternative: si chiede un solo percorso
      const url =
        `https://api.mapbox.com/directions/v5/mapbox/${profile}/` +
        coordsPath(a, vias, b) +
        "?geometries=geojson&overview=full&steps=true&language=it" +
        (vias.length ? "" : "&alternatives=true") +
        (profile === "driving" ? "&annotations=maxspeed" : "") +
        `&access_token=${encodeURIComponent(this.token)}`;
      const cacheKey =
        `${profile}:${a[0].toFixed(4)},${a[1].toFixed(4)};` +
        vias.map((v) => `${v[0].toFixed(5)},${v[1].toFixed(5)};`).join("") +
        `${b[0].toFixed(5)},${b[1].toFixed(5)}`;
      try {
        let json = cached(directionsCache, cacheKey);
        if (!json) {
          window.MapboxRequests.count += 1;
          const res = await fetch(url);
          json = await res.json();
          if (!res.ok || json.code !== "Ok" || !json.routes || !json.routes.length) {
            throw new Error(json.message || `nessun percorso (${json.code || res.status})`);
          }
          remember(directionsCache, cacheKey, json);
        }
        this.routes = json.routes;
        this.select(this.preferredIndex());
      } finally {
        this.pending = false;
      }
    }

    // Sceglie una delle proposte (0 = consigliata).
    select(index) {
      if (!this.routes[index]) return;
      this.selected = index;
      this.setRoute(this.routes[index]);
      this.draw();
    }

    draw() {
      this.ensureLayers();
      const features = this.routes.map((r, i) => ({
        type: "Feature",
        properties: { alt: i !== this.selected },
        geometry: r.geometry,
      }));
      // la scelta per ultima, così è disegnata sopra le alternative
      features.sort((p, q) => Number(q.properties.alt) - Number(p.properties.alt));
      this.map.getSource(SOURCE_ID).setData({ type: "FeatureCollection", features });
    }

    setRoute(r) {
      const coords = r.geometry.coordinates;
      const pts = coords.map(([lng, lat]) => this.origin.toLocal(lng, lat));
      const cum = [0];
      for (let i = 1; i < pts.length; i++) {
        cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      }
      const steps = [];
      const lanes = []; // incroci con le corsie indicate da Mapbox
      let from = 0;
      for (const leg of r.legs) {
        for (const s of leg.steps) {
          const [lng, lat] = s.maneuver.location;
          const [x, y] = this.origin.toLocal(lng, lat);
          const p = projectOnPolyline(x, y, pts, cum, from);
          from = p.index;
          // name: la via che si percorre da questa manovra in poi
          steps.push({ along: p.along, instruction: s.maneuver.instruction, type: s.maneuver.type, modifier: s.maneuver.modifier || "", name: s.name || "" });
          for (const it of s.intersections || []) {
            if (!it.lanes) continue;
            const [ix, iy] = this.origin.toLocal(it.location[0], it.location[1]);
            const q = projectOnPolyline(ix, iy, pts, cum, Math.max(0, from - 1));
            lanes.push({ along: q.along, lanes: it.lanes });
          }
        }
      }
      // limiti di velocità: uno per tratto tra due punti della linea
      const maxspeed = r.legs[0] && r.legs[0].annotation && r.legs[0].annotation.maxspeed ? r.legs.flatMap((l) => l.annotation.maxspeed) : null;
      this.route = { pts, cum, length: cum[cum.length - 1], duration: r.duration, distance: r.distance, steps, lanes, maxspeed, coords };
      // Il percorso parte dalla strada carrozzabile più vicina, che può essere
      // lontana dall'auto (es. una piazza pedonale): finché non la si
      // raggiunge non si è "fuori percorso" e non si ricalcola.
      this.joined = false;
      this.hideArrow();
    }

    // Riepilogo delle proposte per il pannello della mappa.
    options() {
      return this.routes.map((r, i) => ({ index: i, distance: r.distance, duration: r.duration, selected: i === this.selected }));
    }

    bounds() {
      if (!this.route) return null;
      const b = new mapboxgl.LngLatBounds();
      for (const r of this.routes) for (const c of r.geometry.coordinates) b.extend(c);
      return b;
    }

    // Avanzamento rispetto alla posizione dell'auto (metri locali).
    progress(x, y) {
      // un percorso arrivato dopo "Cancella" (richiesta ancora in viaggio) non conta
      if (!this.route || !this.destination) return null;
      const r = this.route;
      const p = projectOnPolyline(x, y, r.pts, r.cum, 0);
      const remaining = Math.max(0, r.length - p.along);
      const [dx, dy] = this.origin.toLocal(this.destination[0], this.destination[1]);
      const toDest = Math.hypot(dx - x, dy - y);
      if (toDest < ARRIVED_M || remaining < 5) this.arrived = true;
      if (p.dist < JOINED_M) this.joined = true;
      let next = r.steps[r.steps.length - 1];
      let current = r.steps[0];
      for (let i = 1; i < r.steps.length; i++) {
        if (r.steps[i].along > p.along + 3) {
          next = r.steps[i];
          current = r.steps[i - 1];
          break;
        }
      }
      let lanes = null;
      for (const l of r.lanes) {
        if (l.along > p.along + 3 && l.along - p.along < 250) {
          lanes = l.lanes;
          break;
        }
      }
      let speedLimit = null;
      if (r.maxspeed && r.maxspeed[p.index] && r.maxspeed[p.index].speed) {
        const m = r.maxspeed[p.index];
        speedLimit = m.unit === "mph" ? Math.round(m.speed * 1.609) : m.speed;
      }
      // tappe: la prima della lista si toglie quando ci si passa vicino, così
      // un ricalcolo non riporta indietro
      while (this.waypoints.length) {
        const w = this.waypoints[0];
        const [wx, wy] = this.origin.toLocal(w.lngLat[0], w.lngLat[1]);
        if (Math.hypot(wx - x, wy - y) > WAYPOINT_M) break;
        this.reached.push(this.waypoints.shift());
      }
      // freccia a terra: solo sul percorso, vicino a una svolta vera
      const turning = next && next.type !== "arrive" && next.type !== "depart" && maneuverAngle(next.type, next.modifier) !== 0;
      const dNext = next ? next.along - p.along : Infinity;
      if (this.joined && p.dist <= OFF_ROUTE_M && !this.arrived && turning && dNext < ARROW_SHOW_M && dNext > -ARROW_AFTER_M) this.showArrow(next);
      else this.hideArrow();
      return {
        joined: this.joined,
        offRoute: this.joined && p.dist > OFF_ROUTE_M,
        offDistance: p.dist,
        nearest: [p.qx, p.qy],
        remaining,
        etaS: r.length > 0 ? r.duration * (remaining / r.length) : 0,
        next,
        currentStreet: current ? current.name : "", // la via in cui si è
        nextStreet: next ? next.name : "", // la via in cui si gira alla prossima svolta
        nextDistance: Math.max(0, next.along - p.along),
        // punto della prossima manovra (metri locali), per la minimappa
        nextPoint: (() => {
          const at = next.along;
          for (let i = 0; i < r.pts.length - 1; i++) {
            if (r.cum[i + 1] >= at) {
              const seg = r.cum[i + 1] - r.cum[i] || 1;
              const k = (at - r.cum[i]) / seg;
              return [r.pts[i][0] + (r.pts[i + 1][0] - r.pts[i][0]) * k, r.pts[i][1] + (r.pts[i + 1][1] - r.pts[i][1]) * k];
            }
          }
          return r.pts[r.pts.length - 1];
        })(),
        lanes,
        speedLimit,
        arrived: this.arrived,
      };
    }

    canReroute(nowS) {
      return !this.pending && nowS - this.lastRequestTime >= REROUTE_MIN_S;
    }
  }

  // Ricerca di indirizzi e luoghi (Mapbox Geocoding v6).
  async function searchPlaces(token, query, nearLngLat) {
    const key = query.toLowerCase();
    const hit = cached(placesCache, key);
    if (hit) return hit;
    const url =
      "https://api.mapbox.com/search/geocode/v6/forward?q=" +
      encodeURIComponent(query) +
      "&language=it&limit=6" +
      (nearLngLat ? `&proximity=${nearLngLat[0]},${nearLngLat[1]}` : "") +
      `&access_token=${encodeURIComponent(token)}`;
    window.MapboxRequests.count += 1;
    const res = await fetch(url);
    const json = await res.json();
    if (!res.ok) throw new Error(json.message || `errore ${res.status}`);
    const out = (json.features || []).map((f) => ({
      name: f.properties.name || "",
      address: f.properties.full_address || f.properties.place_formatted || "",
      lngLat: f.geometry.coordinates,
    }));
    remember(placesCache, key, out);
    return out;
  }

  function formatDistance(m) {
    if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
    return `${(m / 1000).toFixed(1).replace(".", ",")} km`;
  }

  function formatDuration(s) {
    const min = Math.max(1, Math.round(s / 60));
    if (min < 60) return `${min} min`;
    return `${Math.floor(min / 60)} h ${min % 60} min`;
  }

  // Angolo della freccia della manovra (0 = dritto, positivo = a destra)
  function maneuverAngle(type, modifier) {
    if (type === "arrive") return null;
    switch (modifier) {
      case "uturn":
        return 180;
      case "sharp right":
        return 135;
      case "right":
        return 90;
      case "slight right":
        return 45;
      case "slight left":
        return -45;
      case "left":
        return -90;
      case "sharp left":
        return -135;
      default:
        return 0;
    }
  }

  window.RouteGuide = RouteGuide;
  window.RouteFormat = { formatDistance, formatDuration, maneuverAngle, searchPlaces, coordsPath, preferredIndex, arrowGeometry, pointAt };
})();
