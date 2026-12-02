// ============================================================================
// REPLAY E FANTASMI — parti "pure" (senza mappa né 3D), provabili in node.
//   Replay.createRecorder: anello degli ultimi N secondi di pose dell'auto.
//   Replay.createPlayer: rivede la registrazione con più angolazioni; la
//     telecamera la muove il gioco (hint() dice lo scarto di sguardo).
//   Replay.Ghost: traccia di un giro (x, y, direzione nel tempo), campionata
//     con interpolazione; codificata in testo corto per file e link.
//   Replay.encodeLink / decodeLink: dati di una sfida nell'indirizzo (#sfida=).
// Coordinate: metri locali del gioco (x est, y nord); theta come car.theta.
// ============================================================================

(function (root) {
  const TAU = Math.PI * 2;

  function wrapAngle(a) {
    return Math.atan2(Math.sin(a), Math.cos(a));
  }
  function lerpAngle(a, b, k) {
    return a + wrapAngle(b - a) * k;
  }

  // Campi dell'auto salvati in ogni posa del replay (bastano per ridisegnarla).
  const POSE_FIELDS = ["x", "y", "theta", "u", "v", "r", "steer", "drift", "pitch", "bodyRoll", "roll", "lean", "rpm", "gear"];
  const ANGLES = new Set(["theta"]);

  // --- Registratore ad anello ------------------------------------------------
  function createRecorder(opts) {
    const seconds = (opts && opts.seconds) || 30;
    const hz = (opts && opts.hz) || 20;
    const step = 1 / hz;
    const max = Math.ceil(seconds * hz) + 2;
    const frames = [];
    let clock = 0;
    let acc = step; // la prima posa si salva subito
    return {
      seconds,
      // dt: secondi dall'ultima chiamata; car: oggetto con i campi di POSE_FIELDS
      push(dt, car) {
        clock += dt;
        acc += dt;
        if (acc < step) return false;
        acc = 0;
        const f = { t: clock };
        for (const k of POSE_FIELDS) f[k] = typeof car[k] === "number" ? car[k] : 0;
        frames.push(f);
        if (frames.length > max) frames.shift();
        return true;
      },
      clear() {
        frames.length = 0;
        acc = step;
      },
      get duration() {
        return frames.length > 1 ? frames[frames.length - 1].t - frames[0].t : 0;
      },
      // copia delle pose, con il tempo che parte da 0
      snapshot() {
        if (!frames.length) return [];
        const t0 = frames[0].t;
        return frames.map((f) => Object.assign({}, f, { t: f.t - t0 }));
      },
    };
  }

  // Posa interpolata al tempo t in un elenco di pose ordinate per t.
  function sampleFrames(frames, t) {
    if (!frames.length) return null;
    if (t <= frames[0].t) return Object.assign({}, frames[0]);
    const last = frames[frames.length - 1];
    if (t >= last.t) return Object.assign({}, last);
    // ricerca binaria
    let lo = 0;
    let hi = frames.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (frames[mid].t <= t) lo = mid;
      else hi = mid;
    }
    const a = frames[lo];
    const b = frames[hi];
    const k = (t - a.t) / Math.max(1e-6, b.t - a.t);
    const out = { t };
    for (const key of Object.keys(a)) {
      if (key === "t") continue;
      const va = a[key];
      const vb = b[key];
      if (typeof va !== "number") out[key] = va;
      else if (key === "gear") out[key] = k < 0.5 ? va : vb;
      else out[key] = ANGLES.has(key) ? lerpAngle(va, vb, k) : va + (vb - va) * k;
    }
    return out;
  }

  // --- Lettore del replay ----------------------------------------------------
  // Angolazioni: scarto in gradi rispetto alla direzione dell'auto (lo stesso
  // significato di orbitTarget() in game.js), più una che gira lenta.
  const CAMS = [
    { name: "Da dietro", yaw: 0 },
    { name: "Di lato", yaw: 90 },
    { name: "Davanti", yaw: 180 },
    { name: "Altro lato", yaw: -90 },
    { name: "Giro attorno", spin: 24 },
  ];

  function createPlayer(recorder) {
    let frames = [];
    let t = 0;
    let cam = 0;
    let speed = 1;
    let playing = false;
    let autoCam = true;
    let camT = 0;
    return {
      CAMS,
      get playing() {
        return playing;
      },
      get time() {
        return t;
      },
      get duration() {
        return frames.length ? frames[frames.length - 1].t : 0;
      },
      get camName() {
        return CAMS[cam].name;
      },
      get speed() {
        return speed;
      },
      start() {
        frames = recorder.snapshot();
        if (frames.length < 2) return false;
        t = 0;
        cam = 0;
        camT = 0;
        speed = 1;
        autoCam = true;
        playing = true;
        return true;
      },
      stop() {
        playing = false;
      },
      // cambia angolazione a mano (poi non cambia più da sola)
      nextCam() {
        cam = (cam + 1) % CAMS.length;
        autoCam = false;
      },
      // 1 → 0,5 → 0,25 → 1 (rallentatore)
      slower() {
        speed = speed <= 0.25 ? 1 : speed / 2;
        return speed;
      },
      // Avanza e restituisce la posa da disegnare (o null a fine replay:
      // allora ricomincia da capo, finché non si ferma).
      update(dt) {
        if (!playing) return null;
        t += dt * speed;
        camT += dt;
        if (autoCam && camT > 6) {
          camT = 0;
          cam = (cam + 1) % CAMS.length;
        }
        if (t > this.duration) t = 0;
        return sampleFrames(frames, t);
      },
      // Scarto di sguardo in gradi per la telecamera di terza persona.
      hint() {
        const c = CAMS[cam];
        const yaw = c.spin ? (t * c.spin) % 360 : c.yaw;
        return { yaw, name: c.name };
      },
    };
  }

  // --- Fantasma --------------------------------------------------------------
  // Traccia: { hz, pts: [[x, y, theta], ...] } a passo fisso 1/hz secondi.
  const GHOST_HZ = 5;

  function ghostRecorder(hz) {
    const h = hz || GHOST_HZ;
    const pts = [];
    let t = 0;
    let next = 0;
    return {
      add(dt, x, y, theta) {
        if (!pts.length) {
          pts.push([x, y, theta]);
          next = 1 / h;
          return;
        }
        t += dt;
        while (t >= next) {
          pts.push([x, y, theta]);
          next += 1 / h;
        }
      },
      get time() {
        return t;
      },
      finish() {
        return { hz: h, pts: pts.slice() };
      },
    };
  }

  function ghostSample(tr, t) {
    if (!tr || !tr.pts || !tr.pts.length) return null;
    const f = Math.max(0, t * tr.hz);
    const i = Math.floor(f);
    const n = tr.pts.length;
    if (i >= n - 1) {
      const p = tr.pts[n - 1];
      return { x: p[0], y: p[1], theta: p[2], done: true };
    }
    const a = tr.pts[i];
    const b = tr.pts[i + 1];
    const k = f - i;
    return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, theta: lerpAngle(a[2], b[2], k), done: false };
  }

  function ghostDuration(tr) {
    return tr && tr.pts && tr.pts.length > 1 ? (tr.pts.length - 1) / tr.hz : 0;
  }

  // Sposta la traccia (da un'origine locale all'altra).
  function ghostShift(tr, dx, dy) {
    return { hz: tr.hz, pts: tr.pts.map((p) => [p[0] + dx, p[1] + dy, p[2]]) };
  }

  // --- Codifica compatta: varint con zigzag, poi base64 per indirizzi --------
  function b64urlFromBytes(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function bytesFromB64url(str) {
    const s = atob(String(str).replace(/-/g, "+").replace(/_/g, "/"));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function putVar(out, n) {
    let z = n >= 0 ? n * 2 : -n * 2 - 1; // zigzag
    while (z >= 128) {
      out.push((z % 128) | 128);
      z = Math.floor(z / 128);
    }
    out.push(z);
  }
  function getVar(bytes, pos) {
    let z = 0;
    let mul = 1;
    for (;;) {
      if (pos.i >= bytes.length) throw new Error("fantasma troncato");
      const b = bytes[pos.i++];
      z += (b & 127) * mul;
      if (b < 128) break;
      mul *= 128;
    }
    return z % 2 ? -(z + 1) / 2 : z / 2;
  }

  // Traccia in testo: decimetri (a differenze), direzione in 1/256 di giro.
  // Le coordinate vanno prima rese relative a un punto noto (ghostShift),
  // di cui si salva a parte la posizione in lng/lat.
  function ghostEncode(tr) {
    const out = [1, tr.hz]; // versione, frequenza
    putVar(out, tr.pts.length);
    let px = 0;
    let py = 0;
    let pa = 0;
    for (const p of tr.pts) {
      const x = Math.round(p[0] * 10);
      const y = Math.round(p[1] * 10);
      const a = Math.round(((((p[2] % TAU) + TAU) % TAU) / TAU) * 256) % 256;
      putVar(out, x - px);
      putVar(out, y - py);
      let da = a - pa;
      if (da > 128) da -= 256;
      if (da < -128) da += 256;
      putVar(out, da);
      px = x;
      py = y;
      pa = a;
    }
    return b64urlFromBytes(out);
  }
  // Restituisce la traccia relativa al punto noto: va spostata con ghostShift.
  function ghostDecode(str) {
    const bytes = bytesFromB64url(str);
    if (bytes[0] !== 1) throw new Error("versione del fantasma sconosciuta");
    const hz = bytes[1] || GHOST_HZ;
    const pos = { i: 2 };
    const n = getVar(bytes, pos);
    if (!(n >= 0 && n < 200000)) throw new Error("fantasma non valido");
    const pts = [];
    let x = 0;
    let y = 0;
    let a = 0;
    for (let i = 0; i < n; i++) {
      x += getVar(bytes, pos);
      y += getVar(bytes, pos);
      a = (((a + getVar(bytes, pos)) % 256) + 256) % 256;
      pts.push([x / 10, y / 10, wrapAngle((a / 256) * TAU)]);
    }
    return { hz, pts };
  }

  // --- Sfida nell'indirizzo --------------------------------------------------
  // data: { n: nome, p: [[lng, lat], ...] tappe, t: secondi da battere,
  //         g: fantasma codificato relativo alla prima tappa (facoltativo) }
  function encodeLink(data) {
    const c = {
      v: 1,
      n: String(data.n || "Gara").slice(0, 40),
      p: (data.p || []).map((q) => [Math.round(q[0] * 1e6) / 1e6, Math.round(q[1] * 1e6) / 1e6]),
    };
    if (data.t) c.t = Math.round(data.t * 100) / 100;
    if (data.g) c.g = data.g;
    const json = JSON.stringify(c);
    const utf8 = unescape(encodeURIComponent(json));
    const bytes = new Uint8Array(utf8.length);
    for (let i = 0; i < utf8.length; i++) bytes[i] = utf8.charCodeAt(i);
    return b64urlFromBytes(bytes);
  }
  function decodeLink(str) {
    try {
      const bytes = bytesFromB64url(str);
      let s = "";
      for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
      const c = JSON.parse(decodeURIComponent(escape(s)));
      if (!c || c.v !== 1 || !Array.isArray(c.p) || c.p.length < 2 || c.p.length > 30) return null;
      for (const q of c.p) if (!Array.isArray(q) || !isFinite(q[0]) || !isFinite(q[1]) || Math.abs(q[0]) > 180 || Math.abs(q[1]) > 90) return null;
      return { n: String(c.n || "Gara").slice(0, 40), p: c.p.map((q) => [Number(q[0]), Number(q[1])]), t: isFinite(c.t) && c.t > 0 ? Number(c.t) : null, g: typeof c.g === "string" ? c.g : null };
    } catch (e) {
      return null;
    }
  }

  root.Replay = {
    POSE_FIELDS,
    CAMS,
    createRecorder,
    createPlayer,
    sampleFrames,
    wrapAngle,
    Ghost: { HZ: GHOST_HZ, recorder: ghostRecorder, sample: ghostSample, duration: ghostDuration, shift: ghostShift, encode: ghostEncode, decode: ghostDecode },
    encodeLink,
    decodeLink,
  };
})(typeof window !== "undefined" ? window : globalThis);
