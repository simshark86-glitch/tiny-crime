// ============================================================================
// MODALITÀ DI GIOCO (1.1.0) — pannello col tasto O (in auto) con:
//   prova di accelerazione (0-100 km/h e 400 m da fermo), esame di guida
//   (limiti, semafori, incroci, frecce), demolizione (in un parcheggio vero
//   della mappa, senza polizia), storia a capitoli (missioni esistenti in
//   fila), relax (niente danni né polizia), sfida a turni per due giocatori
//   sulla stessa postazione, gare a tappe disegnate sulla mappa (editor),
//   sfida un amico con un link, fantasmi in un file o in un link, classifica
//   locale, trofei, patente a punti, sfide del giorno in auto, monete ai lati
//   delle strade, replay degli ultimi 30 secondi, foto e video della scena.
// Due giocatori: una sola mappa Mapbox non può mostrare due viste insieme,
// quindi si gioca a turni sullo stesso computer (stesso percorso, a tempo).
// Le parti pure (cronometro dell'accelerazione, svolte con le frecce, link)
// sono anche in window.Modi per le prove in node.
// ============================================================================

(function (root) {
  const RP = () => root.Replay;
  const CAR = () => root.Career;

  // --- Parti pure --------------------------------------------------------------

  // Cronometro della prova di accelerazione. step(dt, kmh) a ogni fotogramma.
  // Stati: "fermati" (serve stare fermi 1 s) → "pronto" → "corsa" → "fatto".
  function createAccelTest() {
    const st = { state: "fermati", still: 0, t: 0, dist: 0, prevKmh: 0, t100: null, t400: null, v400: null, top: 0 };
    return {
      st,
      step(dt, kmh) {
        let ev = null;
        if (st.state === "fermati") {
          st.still = kmh < 1 ? st.still + dt : 0;
          if (st.still >= 1) {
            st.state = "pronto";
            ev = "pronto";
          }
        } else if (st.state === "pronto") {
          // il tempo parte al primo movimento (0,1 km/h): soglie più alte
          // aggiungerebbero i fotogrammi persi prima di accorgersene
          if (kmh > 0.1) {
            st.state = "corsa";
            st.t = 0;
            st.dist = 0;
            st.prevKmh = 0;
            ev = "via";
          }
        }
        if (st.state === "corsa") {
          const prevDist = st.dist;
          st.t += dt;
          st.dist += ((kmh + st.prevKmh) / 2 / 3.6) * dt; // trapezi
          st.top = Math.max(st.top, kmh);
          if (st.t100 === null && kmh >= 100) {
            // istante esatto del passaggio a 100 (interpolato nel passo)
            const k = (100 - st.prevKmh) / Math.max(1e-6, kmh - st.prevKmh);
            st.t100 = st.t - dt + dt * Math.max(0, Math.min(1, k));
            ev = "100";
          }
          if (st.t400 === null && st.dist >= 400) {
            const k = (400 - prevDist) / Math.max(1e-6, st.dist - prevDist);
            st.t400 = st.t - dt + dt * Math.max(0, Math.min(1, k));
            st.v400 = st.prevKmh + (kmh - st.prevKmh) * k;
            ev = "400";
          }
          st.prevKmh = kmh;
          if (st.t100 !== null && st.t400 !== null) {
            st.state = "fatto";
            ev = "fatto";
          } else if (st.t > 1 && kmh < 3) {
            // ci si è fermati prima della fine: si ricomincia
            Object.assign(st, { state: "fermati", still: 0, t: 0, dist: 0, prevKmh: 0, t100: null, t400: null, v400: null, top: 0 });
            ev = "annullata";
          } else if (st.t > 60) {
            st.state = "fatto";
            ev = "fatto";
          }
        }
        return ev;
      },
    };
  }

  // Svolta a un incrocio: delta = variazione di direzione (radianti, + = a
  // destra, come car.theta); left/right = freccia vista prima della svolta.
  function judgeTurn(delta, left, right) {
    const a = Math.atan2(Math.sin(delta), Math.cos(delta));
    if (Math.abs(a) < 0.6) return { dir: 0, ok: true };
    const dir = a > 0 ? 1 : -1;
    return { dir, ok: dir === 1 ? !!right : !!left };
  }

  // Sfida nell'indirizzo: "#sfida=..." → { n, p, t, g } o null
  function readLink(hash) {
    const h = String(hash === undefined ? (root.location ? root.location.hash : "") : hash);
    const m = /[#&]sfida=([A-Za-z0-9_-]+)/.exec(h);
    if (!m || !RP()) return null;
    return RP().decodeLink(m[1]);
  }
  // Dove far partire il gioco se c'è una sfida nell'indirizzo
  function linkStart(hash) {
    const d = readLink(hash);
    if (!d) return null;
    const [lng, lat] = d.p[0];
    const [lng1, lat1] = d.p[1];
    const heading = (Math.atan2((lng1 - lng) * Math.cos((lat * Math.PI) / 180), lat1 - lat) * 180) / Math.PI;
    return { lng, lat, heading: (heading + 360) % 360 };
  }

  function fmt(s) {
    if (!isFinite(s)) return "—";
    const v = Math.max(0, s);
    return `${Math.floor(v / 60)}:${(v % 60).toFixed(1).padStart(4, "0").replace(".", ",")}`;
  }
  function sec(s) {
    return `${s.toFixed(2).replace(".", ",")} s`;
  }
  function stamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  }

  // Storia: un piccolo corriere nuovo in città; missioni esistenti in fila.
  const STORY = [
    { id: "consegna", title: "Il primo giorno", intro: "Sei appena arrivato all'agenzia di consegne del quartiere. Il titolare ti affida il primo pacco: puntuale, mi raccomando.", outro: "Pacco consegnato. Il titolare sorride: «Domani ti do qualcosa di più impegnativo»." },
    { id: "taxi", title: "Un favore", intro: "Il furgone serve a un collega: oggi accompagni un cliente dell'agenzia con l'auto.", outro: "Il cliente lascia una recensione gentile. All'agenzia se ne parla." },
    { id: "fragile", title: "Maneggiare con cura", intro: "La vetreria di quartiere ha un ordine delicato: lastre di vetro da portare senza scossoni.", outro: "Neanche un graffio (o quasi). La vetreria vi sceglie per i prossimi ordini." },
    { id: "pedinamento", title: "Il furgone misterioso", intro: "Qualcuno copia i giri dell'agenzia. Segui a distanza l'auto sospetta per capire dove va, senza farti notare.", outro: "Era un'agenzia rivale che studiava i vostri percorsi. Ora lo sapete." },
    { id: "scorta", title: "Il socio nuovo", intro: "Arriva un socio importante: scorta la sua auto fino alla sede, senza perderla e senza superarla.", outro: "Il socio è arrivato tranquillo. Si parla di un grande contratto in città." },
    { id: "circuito", title: "Le prove", intro: "Per il contratto serve una squadra veloce: due giri dei punti del quartiere, a tempo.", outro: "Tempi ottimi. Manca solo l'ultima sfida." },
    { id: "gara", title: "La corsa delle agenzie", intro: "Il contratto va a chi arriva prima: tre agenzie, un solo arrivo.", outro: "Il contratto è vostro. Benvenuto nella squadra: la città è tua da consegnare." },
  ];

  // Mezze larghezze delle strade (le stesse di props.js) per le monete a lato.
  const HALF_WIDTH = { motorway: 9, motorway_link: 4.5, trunk: 8, trunk_link: 4.5, primary: 7, primary_link: 4.5, secondary: 6, secondary_link: 4.5, tertiary: 5.5, tertiary_link: 4.5, street: 4.5, street_limited: 3.5, service: 3.5 };
  const PARKING_TYPES = new Set(["service:parking_aisle", "service:parking"]); // mapbox-streets-v8, strato road

  // --- Il modulo nel gioco -----------------------------------------------------
  function create(ctx) {
    const { car, traffic, missions } = ctx;
    const C = CAR();
    const STATS = root.GameSettings.stats;
    const SET = root.GameSettings.settings;
    const msg = (t) => ctx.message && ctx.message(t);
    const toast = (t) => (ctx.toast ? ctx.toast(t) : msg(t));
    const onFoot = () => !!(ctx.onFoot && ctx.onFoot());

    // ---- interfaccia: pannello e riga di stato ----
    const panelEl = document.createElement("div");
    panelEl.id = "modi-panel";
    panelEl.hidden = true;
    panelEl.setAttribute("role", "dialog");
    panelEl.setAttribute("aria-label", "Modalità di gioco");
    document.body.appendChild(panelEl);
    const statusEl = document.createElement("div");
    statusEl.id = "modi-status";
    statusEl.hidden = true;
    statusEl.setAttribute("aria-live", "polite");
    document.body.appendChild(statusEl);
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".json,application/json";
    fileInput.hidden = true;
    document.body.appendChild(fileInput);

    let panel = null; // { title, lines, opts, extra }
    function openPanel(p) {
      panel = p;
      panelEl.innerHTML = "";
      const h = document.createElement("h2");
      h.textContent = p.title;
      panelEl.appendChild(h);
      for (const l of p.lines || []) {
        const d = document.createElement("p");
        d.textContent = l;
        panelEl.appendChild(d);
      }
      if (p.extra) panelEl.appendChild(p.extra);
      const list = document.createElement("div");
      list.className = "modi-opts";
      (p.opts || []).slice(0, 9).forEach((o, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.disabled = !!o.off;
        b.innerHTML = `<kbd>${i + 1}</kbd> `;
        b.appendChild(document.createTextNode(o.label));
        b.addEventListener("click", () => {
          b.blur(); // lo Spazio resta freno a mano
          if (!o.off) o.fn();
        });
        list.appendChild(b);
      });
      const close = document.createElement("button");
      close.type = "button";
      close.className = "modi-close";
      close.innerHTML = "<kbd>0</kbd> Chiudi";
      close.addEventListener("click", () => {
        close.blur();
        closePanel();
      });
      list.appendChild(close);
      panelEl.appendChild(list);
      panelEl.hidden = false;
    }
    function closePanel() {
      panel = null;
      panelEl.hidden = true;
    }
    function status(text) {
      statusEl.hidden = !text;
      if (text) statusEl.textContent = text;
    }

    // ---- disegno 3D (monete): dentro la scena dell'auto ----
    let hooked = false;
    const coins = [];
    let coinGeo = null;
    let coinMat = null;
    function hook() {
      if (hooked) return true;
      const c3 = ctx.getCar3d && ctx.getCar3d();
      if (!c3) return false;
      c3.addUpdater((dt, pose) => {
        for (const c of coins) {
          c.mesh.position.set(c.x - pose.x, 0, c.y - pose.y);
          c.mesh.rotation.y += dt * 2.5;
        }
      });
      hooked = true;
      return true;
    }
    function coinMesh() {
      const T = root.THREE;
      if (!coinGeo) {
        // gettone del gioco: 45 cm, a mezz'aria, non un ostacolo
        coinGeo = new T.CylinderGeometry(0.22, 0.22, 0.04, 24);
        coinMat = new T.MeshPhongMaterial({ color: 0xf2c230, emissive: 0x6a4d00, shininess: 90 });
      }
      const g = new T.Group();
      const disc = new T.Mesh(coinGeo, coinMat);
      disc.rotation.x = Math.PI / 2;
      disc.position.y = 0.9;
      g.add(disc);
      return g;
    }

    // ---- polizia spenta (relax, demolizione) ----
    const POLICE_KEY = "tinycrime.modi.polizia";
    const policeOffBy = new Set();
    try {
      // la pagina si era chiusa col relax acceso: si rimette com'era
      const saved = localStorage.getItem(POLICE_KEY);
      if (saved !== null) {
        SET.world.police = saved === "1";
        localStorage.removeItem(POLICE_KEY);
      }
    } catch (e) {}
    function policeOff(who) {
      if (!policeOffBy.size) {
        try {
          localStorage.setItem(POLICE_KEY, SET.world.police ? "1" : "0");
        } catch (e) {}
        policeOffBy.prevPolice = SET.world.police;
        SET.world.police = false;
        if (traffic.wanted > 0) traffic.setWanted(0);
      }
      policeOffBy.add(who);
    }
    function policeOn(who) {
      if (!policeOffBy.has(who)) return;
      policeOffBy.delete(who);
      if (!policeOffBy.size) {
        SET.world.police = policeOffBy.prevPolice !== false;
        try {
          localStorage.removeItem(POLICE_KEY);
        } catch (e) {}
      }
    }

    // ---- stato ----
    let mode = null; // null | "accel" | "esame" | "demo" | "duello" | "editor"
    let relax = false;
    let coinsOn = true;
    let story = null; // capitolo in corso (indice) quando la storia è avviata
    let stagesDef = null; // ultima gara a tappe avviata da qui
    let lastRun = null; // { name, p, time, ghost }
    let pendingLink = readLink();
    let clock = 0;
    let slowT = 0;
    const toRemove = []; // veicoli da togliere quando non si vedono

    // ---- replay ----
    const recorder = RP() ? RP().createRecorder({ seconds: 30, hz: 20 }) : null;
    const player = recorder ? RP().createPlayer(recorder) : null;
    let saved = null; // stato vero dell'auto durante il replay

    function startReplay() {
      if (!player || onFoot()) return;
      if (!player.start()) {
        msg("Replay: ancora niente da rivedere");
        return;
      }
      saved = {};
      for (const k of RP().POSE_FIELDS) saved[k] = car[k];
      closePanel();
      toast("Replay: \\ o Esc esce · C cambia angolazione · Spazio rallenta");
    }
    function stopReplay() {
      if (!player || !player.playing) return;
      player.stop();
      if (saved) Object.assign(car, saved);
      saved = null;
      status(null);
      msg("Fine del replay");
    }

    // ---- foto e video ----
    function download(blob, name) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 2000);
    }
    // La foto si prende subito dopo il disegno della mappa (evento "render"),
    // quando l'immagine è ancora nel canvas anche senza preserveDrawingBuffer.
    function photo() {
      const map = ctx.map;
      if (!map) return;
      closePanel();
      map.once("render", () => {
        try {
          map.getCanvas().toBlob((b) => {
            if (b) {
              download(b, `tiny-crime-${stamp()}.png`);
              toast("Foto salvata nei download");
            } else msg("Foto non riuscita");
          }, "image/png");
        } catch (e) {
          msg("Foto non riuscita");
        }
      });
      map.triggerRepaint();
    }
    let rec = null; // { mr, chunks, t, type }
    function audioStream() {
      const A = ctx.audio;
      if (!A || !A.ctx || !A.master || !A.ctx.createMediaStreamDestination) return null;
      if (!A._modiDest) {
        A._modiDest = A.ctx.createMediaStreamDestination();
        A.master.connect(A._modiDest);
      }
      return A._modiDest.stream;
    }
    function toggleVideo() {
      closePanel();
      if (rec) {
        rec.mr.stop();
        return;
      }
      const canvas = ctx.map && ctx.map.getCanvas();
      if (!canvas || !canvas.captureStream || !root.MediaRecorder) {
        msg("Questo browser non sa registrare video della scena");
        return;
      }
      const stream = canvas.captureStream(30);
      const au = audioStream();
      if (au) for (const t of au.getAudioTracks()) stream.addTrack(t);
      const types = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
      const type = types.find((t) => root.MediaRecorder.isTypeSupported && root.MediaRecorder.isTypeSupported(t)) || "";
      let mr;
      try {
        mr = new root.MediaRecorder(stream, type ? { mimeType: type } : undefined);
      } catch (e) {
        msg("Registrazione non riuscita");
        return;
      }
      const chunks = [];
      mr.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
      mr.onstop = () => {
        const mime = (mr.mimeType || type || "video/webm").split(";")[0];
        download(new Blob(chunks, { type: mime }), `tiny-crime-${stamp()}.${mime.includes("mp4") ? "mp4" : "webm"}`);
        toast("Video salvato nei download");
        rec = null;
        status(null);
      };
      mr.start(1000);
      rec = { mr, t: 0 };
      toast(au ? "Registrazione con l'audio: 9 per fermare" : "Registrazione: 9 per fermare");
    }

    // ---- monete ai lati delle strade (in auto) ----
    let coinAge = 0;
    function updateCoins(dt) {
      if (!coinsOn || onFoot() || !hook()) return;
      const scene = traffic.scene();
      // raccolta
      for (let i = coins.length - 1; i >= 0; i--) {
        const c = coins[i];
        // si prende accostando al bordo (la moneta è 1 m oltre la carreggiata)
        if (Math.abs(c.x - car.x) < 5 && Math.abs(c.y - car.y) < 5 && Math.hypot(c.x - car.x, c.y - car.y) < 4.2) {
          if (c.mesh.parent) c.mesh.parent.remove(c.mesh);
          coins.splice(i, 1);
          const n = C.addCoin(1);
          C.addMoney(1, "moneta");
          msg(`Moneta: +1 € (${n} raccolte)`);
        }
      }
      coinAge += dt;
      if (coinAge < 1) return;
      coinAge = 0;
      // lontane: si tolgono (oltre 260 m non si vedono più)
      for (let i = coins.length - 1; i >= 0; i--) {
        const c = coins[i];
        if (Math.hypot(c.x - car.x, c.y - car.y) > 260) {
          if (c.mesh.parent) c.mesh.parent.remove(c.mesh);
          coins.splice(i, 1);
        }
      }
      if (coins.length >= 10 || !scene) return;
      const g = traffic.graph();
      // spawnPointOn sceglie solo punti nascosti alla vista: le monete non
      // compaiono mai davanti agli occhi
      const at = traffic.spawnPointOn(g, (e) => e.len > 12 && e.cls !== "motorway" && e.cls !== "trunk" && !/_link$/.test(e.cls));
      if (!at || !root.RoadGraph) return;
      const p = root.RoadGraph.pointAt(at.e, at.s, at.dir);
      const side = Math.random() < 0.5 ? 1 : -1;
      // a lato della strada: oltre il bordo della carreggiata, sul marciapiede
      const off = (HALF_WIDTH[at.e.cls] || 4.5) + 1.0;
      const x = p.x + p.hy * off * side;
      const y = p.y - p.hx * off * side;
      if (coins.some((c) => Math.hypot(c.x - x, c.y - y) < 25)) return;
      const mesh = coinMesh();
      scene.add(mesh);
      coins.push({ x, y, mesh });
    }
    function clearCoins() {
      for (const c of coins) if (c.mesh.parent) c.mesh.parent.remove(c.mesh);
      coins.length = 0;
    }

    // ---- patente a punti ----
    let lastWanted = traffic.wanted;
    let licImpacts = car.impactCount;
    let licAcc = 0;
    function updateLicense(dt) {
      const w = traffic.wanted;
      if (w > lastWanted && missions.active !== "fuga" && !policeOffBy.size) {
        const r = C.licenseLose(w - lastWanted);
        if (r.zero) toast(`Patente: punti finiti. Corso di recupero: riparti da ${r.points} punti.`);
        else toast(`Patente: −${r.lost} punti (${r.points}/${C.LICENSE_MAX})`);
      }
      lastWanted = w;
      if (onFoot()) return;
      const limit = (ctx.speedLimit && ctx.speedLimit()) || 50;
      let clean = w === 0 && car.speedKmh <= limit + 10;
      if (car.impactCount !== licImpacts) {
        licImpacts = car.impactCount;
        if (car.lastImpact > 2) clean = false;
      }
      if (!clean) {
        C.licenseDrive(0, false);
        licAcc = 0;
        return;
      }
      licAcc += (car.speedKmh / 3.6) * dt;
      if (licAcc < 20) return;
      const got = C.licenseDrive(licAcc, true);
      licAcc = 0;
      if (got) toast(`Patente: +${got} ${got > 1 ? "punti" : "punto"} per la guida pulita (${C.licensePoints}/${C.LICENSE_MAX})`);
    }

    // ---- trofei e sfide del giorno (ogni 2 s) ----
    let checkAge = 0;
    function updateChecks(dt) {
      checkAge += dt;
      if (checkAge < 2) return;
      checkAge = 0;
      for (const t of C.checkTrophies(STATS)) toast(`Trofeo: ${t.name}`);
      const before = (C.data.dailyCar && C.data.dailyCar.done.every(Boolean)) || false;
      for (const c of C.dailyCarCheck(STATS)) {
        C.addMoney(15, "sfida del giorno");
        C.addXp(60, "sfida del giorno");
        toast(`Sfida del giorno in auto: ${c.text} · +15 €`);
      }
      if (!before && C.data.dailyCar.done.every(Boolean)) {
        C.addMoney(30, "sfide del giorno");
        toast("Tutte le sfide del giorno in auto: +30 €");
      }
    }

    // ---- prova di accelerazione ----
    let accel = null;
    function startAccel() {
      if (missions.active) return msg("Prima finisci la missione (F abbandona)");
      closePanel();
      mode = "accel";
      accel = createAccelTest();
      msg("Prova di accelerazione: su una strada dritta, fermati e poi accelera a fondo");
    }
    function updateAccel(dt) {
      const ev = accel.step(dt, car.speedKmh);
      const s = accel.st;
      if (ev === "annullata") msg("Prova annullata: ti sei fermato. Riparti da fermo.");
      if (ev === "100") msg(`0-100 km/h: ${sec(s.t100)}`);
      if (s.state === "fermati") status("Accelerazione · fermati del tutto…");
      else if (s.state === "pronto") status("Accelerazione · pronto: parti quando vuoi");
      else if (s.state === "corsa") status(`Accelerazione · ${sec(s.t)} · ${Math.round(car.speedKmh)} km/h · ${Math.round(s.dist)} m${s.t100 !== null ? ` · 0-100: ${sec(s.t100)}` : ""}`);
      if (ev === "fatto") {
        C.addFlag("accelRuns", 1);
        const r100 = s.t100 !== null ? C.boardAdd("zero100", s.t100) : 0;
        const r400 = s.t400 !== null ? C.boardAdd("m400", s.t400) : 0;
        const txt = `0-100: ${s.t100 !== null ? sec(s.t100) : "non raggiunto"}${r100 === 1 ? " (record)" : ""} · 400 m: ${s.t400 !== null ? `${sec(s.t400)} a ${Math.round(s.v400)} km/h` : "non raggiunti"}${r400 === 1 ? " (record)" : ""}`;
        toast(txt);
        endMode();
      }
    }

    // ---- esame di guida ----
    let exam = null;
    function examTarget() {
      const g = traffic.graph();
      if (!g) return null;
      const nodes = [...g.nodes.values()].filter((n) => {
        const d = Math.hypot(n.x - car.x, n.y - car.y);
        return d > 110 && d < 170 && n.edges.some((e) => e.cls !== "service");
      });
      if (!nodes.length) return null;
      const n = nodes[Math.floor(Math.random() * nodes.length)];
      return [n.x, n.y];
    }
    function startExam() {
      if (missions.active) return msg("Prima finisci la missione (F abbandona)");
      const t = examTarget();
      if (!t) return msg("Poche strade qui intorno per l'esame: spostati e riprova");
      closePanel();
      mode = "esame";
      exam = { leg: 1, legs: 3, target: t, time: 0, minor: 0, log: [], lastC: null, fastNodes: new Set(), turn: null, lastLeftAt: -99, lastRightAt: -99, overT: 0, impacts: car.impactCount, wanted: traffic.wanted };
      ctx.navigateTo(t);
      toast("Esame di guida: segui il navigatore. Limiti, semafori, incroci piano, frecce (Q/E) nelle svolte.");
    }
    function examFault(text, grave) {
      exam.log.push(text);
      if (grave) return endExam(false, `Bocciato: ${text}.`);
      exam.minor += 1;
      msg(`Esame: ${text} (errori: ${exam.minor} di 3)`);
      if (exam.minor > 3) endExam(false, "Bocciato: troppi errori.");
    }
    function endExam(ok, text) {
      if (!exam) return;
      const t = exam.time;
      exam = null;
      ctx.clearRoute();
      if (ok) {
        C.setFlag("esame");
        const r = C.boardAdd("esame", t);
        C.addMoney(40, "esame");
        C.addXp(200, "esame");
        toast(`Esame superato in ${fmt(t)}${r === 1 ? " (record)" : ""}! +40 €`);
      } else toast(text);
      endMode();
    }
    function updateExam(dt) {
      const ex = exam;
      ex.time += dt;
      const kmh = car.speedKmh;
      const ind = ctx.indicator ? ctx.indicator() : 0;
      if (ind === -1) ex.lastLeftAt = ex.time;
      if (ind === 1) ex.lastRightAt = ex.time;
      // urti e polizia
      if (car.impactCount !== ex.impacts) {
        ex.impacts = car.impactCount;
        if (car.lastImpact > 1.5) return examFault("hai urtato", true);
      }
      if (traffic.wanted > ex.wanted) return examFault("infrazione vista dalla polizia", true);
      ex.wanted = traffic.wanted;
      // limite di velocità (5 km/h di tolleranza, per più di 2 secondi)
      const limit = (ctx.speedLimit && ctx.speedLimit()) || 50;
      if (ex.overT < 0) ex.overT = Math.min(0, ex.overT + dt); // pausa dopo un errore
      else ex.overT = kmh > limit + 5 ? ex.overT + dt : 0;
      if (ex.overT > 2) {
        ex.overT = -6; // lo stesso errore non si conta di nuovo per 6 s
        examFault(`oltre il limite dei ${limit} km/h`, false);
        if (!exam) return;
      }
      // semafori (come il controllo del rosso in traffic.js)
      let nearC = null;
      for (const c of traffic.clusters ? traffic.clusters() : []) {
        if (Math.abs(c.x - car.x) < 12 && Math.abs(c.y - car.y) < 12 && Math.hypot(c.x - car.x, c.y - car.y) < 12) {
          nearC = c;
          break;
        }
      }
      if (nearC && ex.lastC !== nearC && kmh > 5) {
        ex.lastC = nearC;
        if (traffic.lightFor(nearC, car.theta) === "rosso") return examFault("passato col rosso", true);
      } else if (!nearC) ex.lastC = null;
      // incroci: piano dove non c'è il semaforo (precedenza) e frecce nelle svolte
      const g = traffic.graph();
      const n = g && root.RoadGraph ? root.RoadGraph.nearestNode(g, car.x, car.y) : null;
      if (n && n.edges.length >= 3) {
        const d = Math.hypot(n.x - car.x, n.y - car.y);
        const lit = (traffic.clusters ? traffic.clusters() : []).some((c) => Math.hypot(c.x - n.x, c.y - n.y) < 25);
        if (d < 8 && kmh > 30 && !lit && !ex.fastNodes.has(n.k)) {
          ex.fastNodes.add(n.k);
          examFault("incrocio preso troppo veloce: rallenta e guarda la precedenza", false);
          if (!exam) return;
        }
        if (!ex.turn && d < 20) ex.turn = { n, theta0: car.theta, t0: ex.time, close: false };
      }
      if (ex.turn) {
        const d = Math.hypot(ex.turn.n.x - car.x, ex.turn.n.y - car.y);
        if (d < 10) ex.turn.close = true;
        if (d > 24) {
          if (ex.turn.close) {
            const r = judgeTurn(car.theta - ex.turn.theta0, ex.lastLeftAt >= ex.turn.t0 - 5, ex.lastRightAt >= ex.turn.t0 - 5);
            if (!r.ok) {
              examFault(`svolta a ${r.dir > 0 ? "destra" : "sinistra"} senza freccia`, false);
              if (!exam) return;
            }
          }
          ex.turn = null;
        }
      }
      // arrivo alla tappa: fermi vicino al punto
      const dT = Math.hypot(ex.target[0] - car.x, ex.target[1] - car.y);
      status(`Esame · tappa ${ex.leg} di ${ex.legs} · ${Math.round(dT)} m · errori: ${ex.minor}/3 · ${fmt(ex.time)}`);
      if (dT < 10 && kmh < 3) {
        if (ex.leg >= ex.legs) return endExam(true);
        const t = examTarget();
        if (!t) return endExam(true);
        ex.leg += 1;
        ex.target = t;
        ctx.navigateTo(t);
        msg(`Bene. Tappa ${ex.leg} di ${ex.legs}`);
      }
    }

    // ---- demolizione ----
    let demo = null;
    function findParking() {
      const g = traffic.graph();
      let best = null;
      let bd = Infinity;
      if (g && root.RoadGraph) {
        for (const e of g.edges) {
          if (!PARKING_TYPES.has(e.type) || e.len < 10) continue;
          const p = root.RoadGraph.pointAt(e, e.len / 2, 1);
          const d = Math.hypot(p.x - car.x, p.y - car.y);
          if (d < bd) {
            bd = d;
            best = { x: p.x, y: p.y };
          }
        }
      }
      if (best) return best;
      // più lontano: le strade lette dalla mappa (oltre il grafo del traffico)
      const roads = (ctx.world && ctx.world.data && ctx.world.data.roads) || [];
      for (const r of roads) {
        if (!PARKING_TYPES.has(r.type) || !r.pts || r.pts.length < 2) continue;
        const q = r.pts[Math.floor(r.pts.length / 2)];
        const d = Math.hypot(q[0] - car.x, q[1] - car.y);
        if (d < bd && d < 1500) {
          bd = d;
          best = { x: q[0], y: q[1] };
        }
      }
      return best;
    }
    function demoSpots() {
      const g = traffic.graph();
      const out = [];
      if (!g || !root.RoadGraph) return out;
      for (const e of g.edges) {
        if (!PARKING_TYPES.has(e.type) || e.len < 10) continue;
        const mid = root.RoadGraph.pointAt(e, e.len / 2, 1);
        if (Math.hypot(mid.x - demo.at.x, mid.y - demo.at.y) > 70) continue;
        for (let s = 4; s < e.len - 4 && out.length < 12; s += 6.5) {
          for (const dir of [1, -1]) {
            const p = root.RoadGraph.pointAt(e, s, dir);
            const lane = 2.8; // nello stallo, a lato della corsia
            const x = p.x + p.hy * lane;
            const y = p.y - p.hx * lane;
            if (out.some((o) => Math.hypot(o.x - x, o.y - y) < 5)) continue;
            out.push({ at: { e, s, dir }, x, y, lane });
          }
        }
      }
      return out.slice(0, 6);
    }
    function hiddenSpot(x, y) {
      const d = Math.hypot(x - car.x, y - car.y);
      if (d > 110) return true;
      const sh = car.getShape();
      // dietro all'auto: chi guida non lo vede comparire
      return d > 15 && (x - car.x) * sh.fwd[0] + (y - car.y) * sh.fwd[1] < -5;
    }
    function startDemo() {
      if (missions.active) return msg("Prima finisci la missione (F abbandona)");
      const at = findParking();
      if (!at) return msg("Nessun parcheggio della mappa qui intorno: spostati e riprova");
      closePanel();
      mode = "demo";
      demo = { at, stage: "vai", spots: null, cars: [], time: 90, pts: 0, hits: 0 };
      ctx.navigateTo([at.x, at.y]);
      toast("Demolizione: raggiungi il parcheggio. Lì niente polizia e niente danni.");
    }
    function updateDemo(dt) {
      const d = Math.hypot(demo.at.x - car.x, demo.at.y - car.y);
      if (demo.stage === "vai" || demo.stage === "attesa") {
        if (!demo.spots && d < 160) demo.spots = demoSpots();
        // le auto da urtare arrivano solo dove non si vedono comparire
        if (demo.spots) {
          for (const s of demo.spots) {
            if (s.v || !hiddenSpot(s.x, s.y)) continue;
            const v = traffic.addVehicle("auto", s.at, { keep: true, lane: s.lane, update: () => {}, speed: 0, distracted: false, plate: "DEMO" });
            if (v) {
              s.v = v;
              demo.cars.push(v);
            }
          }
        }
        status(`Demolizione · parcheggio a ${Math.round(d)} m · auto pronte: ${demo.cars.length}`);
        if (d < 35) {
          if (!demo.cars.length) {
            demo.stage = "attesa";
            status("Demolizione · girati un momento: le auto arrivano alle tue spalle");
            return;
          }
          demo.stage = "gioco";
          demo.countdown = 3;
          ctx.clearRoute();
          policeOff("demo");
        }
        return;
      }
      if (demo.countdown > 0) {
        const b = Math.ceil(demo.countdown);
        demo.countdown -= dt;
        const a = Math.ceil(demo.countdown);
        if (a !== b) toast(a > 0 ? String(a) : "Via!");
        return;
      }
      demo.time -= dt;
      status(`Demolizione · punti: ${demo.pts} · urti: ${demo.hits} · ${fmt(demo.time)}`);
      if (demo.time <= 0 || d > 200) endDemo();
    }
    function endDemo() {
      if (!demo) return;
      const pts = demo.pts;
      for (const v of demo.cars) toRemove.push(v);
      const played = demo.stage === "gioco";
      demo = null;
      policeOn("demo");
      ctx.clearRoute();
      if (played) {
        const r = C.boardAdd("demolizione", pts);
        const money = Math.round(pts / 25);
        if (money) C.addMoney(money, "demolizione");
        C.addXp(pts / 5, "demolizione");
        toast(`Demolizione finita: ${pts} punti${r === 1 ? " (record)" : ""} · +${money} €`);
      }
      endMode();
    }
    function onVehicleHit(v) {
      if (!demo || demo.stage !== "gioco" || demo.countdown > 0 || !demo.cars.includes(v)) return;
      const now = clock;
      if (v._demoAt && now - v._demoAt < 0.5) return;
      v._demoAt = now;
      const p = Math.round(10 + Math.min(40, (car.lastImpact || 0) * 6));
      demo.pts += p;
      demo.hits += 1;
      msg(`+${p} punti`);
    }

    // ---- storia a capitoli ----
    function storyMenu() {
      const s = C.data.story;
      const i = Math.min(s.chapter, STORY.length - 1);
      const ch = STORY[i];
      if (s.done) {
        return openPanel({
          title: "Storia · finita",
          lines: ["Hai finito tutti i capitoli. Puoi rigiocarla dall'inizio."],
          opts: [{ label: "Ricomincia la storia", fn: () => {
            C.data.story = { chapter: 0, done: false };
            C.save();
            storyMenu();
          } }],
        });
      }
      openPanel({
        title: `Storia · capitolo ${i + 1} di ${STORY.length}: ${ch.title}`,
        lines: [ch.intro],
        opts: [{ label: "Gioca il capitolo", off: !!missions.active, fn: () => {
          closePanel();
          story = i;
          if (!missions.start(ch.id)) story = null;
        } }],
      });
    }
    function storyEnd(id, ok) {
      if (story === null) return;
      const ch = STORY[story];
      if (id !== ch.id) return;
      const s = C.data.story;
      story = null;
      if (!ok) {
        toast(`Capitolo «${ch.title}» non riuscito: riprovalo dal pannello (O → Storia)`);
        return;
      }
      s.chapter = Math.max(s.chapter, STORY.indexOf(ch) + 1);
      if (s.chapter >= STORY.length) {
        s.done = true;
        C.addMoney(200, "storia");
        C.addXp(500, "storia");
      }
      C.save();
      setTimeout(() => toast(ch.outro + (s.done ? " Fine della storia: +200 €" : " Prossimo capitolo: O → Storia.")), 6500);
    }

    // ---- gare a tappe: avvio, link, file ----
    function runStages(def) {
      stagesDef = def;
      closePanel();
      if (!missions.startStages(def)) {
        stagesDef = null;
        msg("Gara non avviata: aspetta che la mappa sia caricata");
        return false;
      }
      return true;
    }
    // Fantasma ancorato a un altro punto (per il link: alla prima tappa)
    function reanchor(ghost, p0) {
      const G = RP().Ghost;
      const tr = G.decode(ghost.g);
      const [ax, ay] = ctx.origin.toLocal(ghost.p0[0], ghost.p0[1]);
      const [bx, by] = ctx.origin.toLocal(p0[0], p0[1]);
      return G.encode(G.shift(tr, ax - bx, ay - by));
    }
    function linkFor(run, withGhost) {
      let g = null;
      if (withGhost && run.ghost) {
        try {
          g = reanchor(run.ghost, run.p[0]);
          if (g.length > 6000) g = null; // link troppo lunghi: senza fantasma
        } catch (e) {
          g = null;
        }
      }
      const base = root.location ? root.location.origin + root.location.pathname : "";
      return { url: `${base}#sfida=${RP().encodeLink({ n: run.name, p: run.p, t: run.time, g })}`, ghost: !!g };
    }
    function sharePanel(run) {
      const l = linkFor(run, true);
      const box = document.createElement("div");
      box.className = "modi-link";
      const inp = document.createElement("input");
      inp.readOnly = true;
      inp.value = l.url;
      inp.addEventListener("focus", () => inp.select());
      box.appendChild(inp);
      openPanel({
        title: `Sfida un amico · ${run.name}`,
        lines: [`Tempo da battere: ${fmt(run.time)}. ${l.ghost ? "Nel link c'è anche il tuo fantasma." : "Il fantasma non ci sta nel link: usa «Salva il fantasma in un file»."}`, "Chi apre il link parte dalla prima tappa."],
        extra: box,
        opts: [
          { label: "Copia il link", fn: () => {
            const done = () => toast("Link copiato");
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(l.url).then(done, () => (inp.focus(), msg("Copia il link a mano")));
            else inp.focus();
          } },
          { label: "Salva il fantasma in un file", off: !run.ghost, fn: () => exportGhost(run) },
        ],
      });
    }
    function exportGhost(run) {
      const data = { tipo: "tinycrime-fantasma", v: 1, n: run.name, p: run.p, t: run.time, g: run.ghost };
      download(new Blob([JSON.stringify(data)], { type: "application/json" }), `fantasma-${String(run.name).replace(/[^\w-]+/g, "_")}.json`);
      toast("Fantasma salvato nei download");
    }
    fileInput.addEventListener("change", () => {
      const f = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (!f) return;
      f.text().then((txt) => {
        let d = null;
        try {
          d = JSON.parse(txt);
        } catch (e) {}
        const okP = d && Array.isArray(d.p) && d.p.length >= 2 && d.p.every((q) => Array.isArray(q) && isFinite(q[0]) && isFinite(q[1]));
        const okG = d && d.g && typeof d.g.g === "string" && Array.isArray(d.g.p0);
        if (!d || d.tipo !== "tinycrime-fantasma" || !okP || !okG) return msg("File non valido: serve un fantasma di Tiny Crime");
        if (missions.active) return msg("Prima finisci la missione (F abbandona)");
        runStages({ name: `Contro ${String(d.n || "un amico").slice(0, 30)}`, p: d.p, target: isFinite(d.t) ? d.t : null, ghost: d.g, noOwnGhost: true });
      });
    });
    function acceptLink(d) {
      pendingLink = null;
      try {
        if (root.history && root.history.replaceState) root.history.replaceState(null, "", root.location.pathname + root.location.search);
      } catch (e) {}
      if (missions.active) missions.abort(true);
      runStages({ name: d.n, p: d.p, target: d.t, ghost: d.g ? { g: d.g, p0: d.p[0] } : null, noOwnGhost: !!d.g, label: "sfida" });
    }

    // ---- editor di gare (tappe scelte sulla mappa) ----
    let editor = null; // { p: [[lng, lat]], markers: [] }
    function startEditor() {
      if (missions.active) return msg("Prima finisci la missione (F abbandona)");
      closePanel();
      mode = "editor";
      editor = { p: [], markers: [] };
      toast("Editor: apri la mappa (M) e tocca i punti delle tappe, in ordine. Poi O per salvare.");
    }
    function editorClick(lngLat) {
      if (mode !== "editor" || !editor) return false;
      if (editor.p.length >= 20) {
        msg("Al massimo 20 tappe");
        return true;
      }
      editor.p.push([lngLat[0], lngLat[1]]);
      if (root.mapboxgl && ctx.map) {
        const el = document.createElement("div");
        el.className = "modi-pin";
        el.textContent = String(editor.p.length);
        editor.markers.push(new root.mapboxgl.Marker({ element: el }).setLngLat(lngLat).addTo(ctx.map));
      }
      msg(editor.p.length === 1 ? "Partenza messa: tocca le tappe successive" : `Tappa ${editor.p.length - 1} messa`);
      return true;
    }
    function editorUndo() {
      if (!editor || !editor.p.length) return;
      editor.p.pop();
      const mk = editor.markers.pop();
      if (mk) mk.remove();
      editorMenu();
    }
    function editorClose() {
      if (editor) for (const mk of editor.markers) mk.remove();
      editor = null;
      if (mode === "editor") endMode();
    }
    function editorSave() {
      if (!editor || editor.p.length < 2) return msg("Servono almeno la partenza e una tappa");
      let name = `Gara ${C.data.tracks.length + 1}`;
      try {
        const n = root.prompt ? root.prompt("Nome della gara", name) : null;
        if (n && n.trim()) name = n.trim().slice(0, 40);
      } catch (e) {}
      const i = C.addTrack(name, editor.p.slice());
      C.save();
      editorClose();
      toast(`Gara «${name}» salvata`);
      trackMenu(Math.min(i, C.data.tracks.length - 1));
    }
    function editorMenu() {
      openPanel({
        title: `Editor di gare · ${editor.p.length} punti`,
        lines: ["Tocca la mappa (M) per mettere la partenza e le tappe, in ordine. Le tappe si raggiungono con il navigatore."],
        opts: [
          { label: "Salva la gara", off: editor.p.length < 2, fn: editorSave },
          { label: "Togli l'ultimo punto", off: !editor.p.length, fn: editorUndo },
          { label: "Annulla", fn: () => {
            editorClose();
            closePanel();
          } },
        ],
      });
    }
    function tracksMenu() {
      const T = C.data.tracks;
      openPanel({
        title: `Gare a tappe · ${T.length}`,
        lines: T.length ? [] : ["Nessuna gara: creane una con l'editor."],
        opts: [{ label: "Crea una gara (editor)", fn: startEditor }, { label: "Corri contro un fantasma da file", fn: () => fileInput.click() }].concat(
          T.slice(-7).map((t, k) => ({ label: t.name, fn: () => trackMenu(T.length - Math.min(7, T.length) + k) }))
        ),
      });
    }
    function trackMenu(i) {
      const t = C.data.tracks[i];
      if (!t) return tracksMenu();
      const key = C.trackKey(t.p);
      const gh = C.ghostFor(key);
      const best = C.boardBest("tappe:" + key);
      const run = { name: t.name, p: t.p, time: gh ? gh.t : best, ghost: gh ? { g: gh.g, p0: gh.p0 } : null };
      openPanel({
        title: t.name,
        lines: [`${t.p.length - 1} tappe · migliore: ${best ? fmt(best) : "—"}`],
        opts: [
          { label: "Corri (col tuo fantasma)", off: !!missions.active, fn: () => runStages({ name: t.name, p: t.p }) },
          { label: "Sfida un amico (link)", off: !run.time, fn: () => sharePanel(run) },
          { label: "Salva il fantasma in un file", off: !run.ghost, fn: () => exportGhost(run) },
          { label: "Elimina la gara", fn: () => {
            C.removeTrack(i);
            C.save();
            tracksMenu();
          } },
        ],
      });
    }

    // ---- sfida a turni: due giocatori sulla stessa postazione ----
    let duel = null;
    function duelCourse() {
      const g = traffic.graph();
      if (!g) return null;
      const nodes = [...g.nodes.values()].filter((n) => {
        const d = Math.hypot(n.x - car.x, n.y - car.y);
        return d > 50 && d < 150 && n.edges.length >= 2;
      });
      if (nodes.length < 5) return null;
      const pts = [[car.x, car.y]];
      for (let k = 0; k < 5; k++) {
        const a0 = car.theta + (k * Math.PI * 2) / 5;
        let best = null;
        let bd = Infinity;
        for (const n of nodes) {
          const a = Math.atan2(n.x - car.x, n.y - car.y);
          const da = Math.abs(Math.atan2(Math.sin(a - a0), Math.cos(a - a0)));
          if (da < bd) {
            bd = da;
            best = n;
          }
        }
        if (best && !pts.some((p) => p[0] === best.x && p[1] === best.y)) pts.push([best.x, best.y]);
      }
      if (pts.length < 4) return null;
      pts.push([car.x, car.y]); // si torna alla partenza
      return pts.map((q) => ctx.origin.toLngLat(q[0], q[1]));
    }
    function startDuel(rounds) {
      if (missions.active) return msg("Prima finisci la missione (F abbandona)");
      if (!ctx.placeCar) return msg("Sfida a turni non disponibile");
      const p = duelCourse();
      if (!p) return msg("Poche strade qui intorno: spostati e riprova");
      mode = "duello";
      duel = { p, start: { x: car.x, y: car.y, theta: car.theta }, rounds, round: 1, turn: 0, times: [], wins: [0, 0], ghost: null, running: false };
      duelNext();
    }
    function duelNext() {
      const who = duel.turn + 1;
      openPanel({
        title: `Sfida a turni · manche ${duel.round} di ${duel.rounds}`,
        lines: [`Tocca al giocatore ${who}.${who === 2 ? " Passa la tastiera (o il joystick)." : ""}`, who === 2 && isFinite(duel.times[0]) ? `Tempo da battere: ${fmt(duel.times[0])} (corre anche il suo fantasma).` : "Si parte dal punto di partenza, dopo il conto alla rovescia."],
        opts: [
          { label: "Parti", fn: () => {
            closePanel();
            const s = duel.start;
            ctx.placeCar(s.x, s.y, s.theta);
            duel.running = true;
            const ok = runStages({ name: `Giocatore ${who}`, p: duel.p, target: who === 2 && isFinite(duel.times[0]) ? duel.times[0] : null, ghost: who === 2 ? duel.ghost : null, noOwnGhost: true, label: "turni" });
            if (!ok) duel.running = false;
          } },
          { label: "Smetti la sfida", fn: () => {
            duel = null;
            closePanel();
            endMode();
          } },
        ],
      });
    }
    function duelEnd(ok, info) {
      if (!duel || !duel.running) return;
      duel.running = false;
      const t = ok && info && isFinite(info.time) ? info.time : Infinity;
      duel.times[duel.turn] = t;
      if (duel.turn === 0) {
        duel.ghost = info && info.ghost ? info.ghost : null;
        duel.turn = 1;
        return setTimeout(() => duel && duelNext(), 2500);
      }
      const [a, b] = duel.times;
      const w = a < b ? 0 : b < a ? 1 : -1;
      if (w >= 0) duel.wins[w] += 1;
      const line = `Manche ${duel.round}: G1 ${fmt(a)} · G2 ${fmt(b)} → ${w < 0 ? "pari" : `vince il giocatore ${w + 1}`}`;
      C.setFlag("duel");
      if (duel.round >= duel.rounds) {
        const [w1, w2] = duel.wins;
        const fin = w1 === w2 ? "Pareggio!" : `Vince il giocatore ${w1 > w2 ? 1 : 2} (${Math.max(w1, w2)} a ${Math.min(w1, w2)})`;
        duel = null;
        endMode();
        return setTimeout(() => openPanel({ title: "Sfida a turni · risultato", lines: [line, fin], opts: [] }), 2500);
      }
      duel.round += 1;
      duel.turn = 0;
      duel.times = [];
      duel.ghost = null;
      setTimeout(() => {
        toast(line);
        if (duel) duelNext();
      }, 2500);
    }

    // fine missione (storia, sfida a turni, ultima gara a tappe)
    missions.onEnd((id, ok, info) => {
      storyEnd(id, ok);
      if (id === "tappe") {
        if (ok && info && stagesDef) lastRun = { name: stagesDef.name, p: stagesDef.p, time: info.time, ghost: info.ghost || null };
        duelEnd(ok, info);
      }
    });

    function endMode() {
      mode = null;
      accel = null;
      status(null);
    }
    function stopMode() {
      if (mode === "esame") endExam(false, "Esame interrotto.");
      else if (mode === "demo") endDemo();
      else if (mode === "editor") editorClose();
      else if (mode === "duello") {
        duel = null;
        if (missions.active === "tappe") missions.abort(true);
        endMode();
      } else endMode();
      closePanel();
    }

    // ---- relax ----
    function toggleRelax() {
      relax = !relax;
      if (relax) policeOff("relax");
      else policeOn("relax");
      closePanel();
      toast(relax ? "Relax: niente danni e niente polizia" : "Relax spento");
    }

    // ---- pannelli ----
    function mainMenu() {
      if (mode === "editor" && editor) return editorMenu();
      if (mode) {
        const names = { accel: "Prova di accelerazione", esame: "Esame di guida", demo: "Demolizione", duello: "Sfida a turni" };
        return openPanel({ title: names[mode] || "Modalità in corso", lines: ["Una modalità è in corso."], opts: [{ label: "Interrompi", fn: stopMode }] });
      }
      openPanel({
        title: "Modalità di gioco",
        lines: [`Patente: ${C.licensePoints}/${C.LICENSE_MAX} punti · monete: ${C.data.coins || 0}`],
        opts: [
          { label: "Prova di accelerazione (0-100, 400 m)", off: !!missions.active, fn: startAccel },
          { label: "Esame di guida", off: !!missions.active, fn: startExam },
          { label: "Demolizione (in un parcheggio)", off: !!missions.active, fn: startDemo },
          { label: "Storia a capitoli", fn: storyMenu },
          { label: relax ? "Relax: spegni" : "Relax (niente danni né polizia)", fn: toggleRelax },
          { label: "Sfida a turni (2 giocatori)", off: !!missions.active, fn: () => openPanel({
            title: "Sfida a turni",
            lines: ["Una sola mappa non può mostrare due viste insieme: si gioca a turni sullo stesso computer, sullo stesso percorso, a tempo. Il secondo vede il fantasma del primo."],
            opts: [{ label: "Una manche", fn: () => startDuel(1) }, { label: "Tre manche", fn: () => startDuel(3) }],
          }) },
          { label: "Gare a tappe, link e fantasmi", fn: tracksMenu },
          { label: "Classifica, trofei, patente, sfide", fn: recordsMenu },
          { label: "Replay, foto e video", fn: mediaMenu },
        ],
      });
    }
    function recordsMenu() {
      openPanel({
        title: "Classifica e progressi",
        lines: [],
        opts: [
          { label: "Classifica locale", fn: () => boardMenu() },
          { label: `Trofei (${Object.keys(C.data.trophies).length}/${C.TROPHIES.length})`, fn: trophiesMenu },
          { label: "Sfide del giorno in auto", fn: dailyMenu },
          { label: "Patente a punti", fn: licenseMenu },
          { label: coinsOn ? "Monete sulla strada: nascondi" : "Monete sulla strada: mostra", fn: () => {
            coinsOn = !coinsOn;
            if (!coinsOn) clearCoins();
            recordsMenu();
          } },
          ...(lastRun ? [{ label: `Sfida un amico: ${lastRun.name}`, fn: () => sharePanel(lastRun) }] : []),
        ],
      });
    }
    function boardMenu() {
      const cats = Object.keys(C.BOARD_CATS);
      const lines = [];
      for (const k of cats) {
        const def = C.BOARD_CATS[k];
        const l = C.boardList(k).slice(0, 3);
        if (!l.length) continue;
        lines.push(`${def.name}: ` + l.map((r, i) => `${i + 1}° ${def.unit === "s" ? (r.v >= 60 ? fmt(r.v) : sec(r.v)) : `${r.v} ${def.unit}`}`).join(" · "));
      }
      for (const t of C.data.tracks) {
        const l = C.boardList("tappe:" + C.trackKey(t.p)).slice(0, 3);
        if (l.length) lines.push(`${t.name}: ` + l.map((r, i) => `${i + 1}° ${fmt(r.v)}`).join(" · "));
      }
      openPanel({ title: "Classifica locale (i 3 migliori)", lines: lines.length ? lines : ["Ancora nessun tempo: corri un circuito, una gara o una prova."], opts: [] });
    }
    function trophiesMenu() {
      const got = C.TROPHIES.filter((t) => C.data.trophies[t.id]).map((t) => `✓ ${t.name}`);
      const todo = C.TROPHIES.filter((t) => !C.data.trophies[t.id]).map((t) => `· ${t.name}`);
      openPanel({ title: `Trofei · ${got.length} di ${C.TROPHIES.length}`, lines: got.concat(todo), opts: [] });
    }
    function dailyMenu() {
      const lines = [];
      for (let i = 0; i < 3; i++) {
        const p = C.dailyCarProgress(STATS, i);
        const have = p.c.km ? `${(p.have / 1000).toFixed(1).replace(".", ",")}/${p.c.n / 1000} km` : `${Math.floor(p.have)}/${p.c.n}`;
        lines.push(`${p.done ? "✓" : "·"} ${p.c.text} (${have})`);
      }
      const dl = C.data.dailyCar;
      if (dl && dl.streak > 1) lines.push(`Giorni di fila: ${dl.streak}`);
      lines.push("Ogni sfida vale 15 €, tutte e tre 30 € in più. Le sfide a piedi sono nel taccuino (O a piedi).");
      openPanel({ title: "Sfide del giorno in auto", lines, opts: [] });
    }
    function licenseMenu() {
      const L = C.data.license;
      openPanel({
        title: `Patente: ${L.points}/${C.LICENSE_MAX} punti`,
        lines: [
          "Le infrazioni viste dalla polizia tolgono 2 punti per stella.",
          `Ogni 2 km di guida pulita (senza urti, entro il limite, senza polizia) torna un punto: ${Math.round(L.cleanM)} m su 2000.`,
          "A zero punti: corso di recupero, si riparte da 10.",
          L.zeroed ? `Corsi di recupero fatti: ${L.zeroed}` : "",
        ].filter(Boolean),
        opts: [],
      });
    }
    function mediaMenu() {
      openPanel({
        title: "Replay, foto e video",
        lines: ["Scorciatoie in auto: \\ replay (tasto sotto Esc) · 8 foto · 9 video (inizia e ferma)."],
        opts: [
          { label: "Rivedi gli ultimi 30 secondi", off: !recorder || recorder.duration < 1, fn: startReplay },
          { label: "Salva una foto", fn: photo },
          { label: rec ? "Ferma il video" : "Registra un video", fn: toggleVideo },
        ],
      });
    }

    // ---- tasti ----
    function onKey(code, e) {
      // replay in corso: i tasti servono al replay
      if (player && player.playing) {
        if (code === "Backquote" || code === "IntlBackslash" || code === "Escape") stopReplay();
        else if (code === "KeyC") player.nextCam();
        else if (code === "Space") msg(`Velocità del replay: ×${String(player.slower()).replace(".", ",")}`);
        return true;
      }
      if (panel) {
        if (/^(Digit|Numpad)[1-9]$/.test(code)) {
          const o = (panel.opts || [])[Number(code.slice(-1)) - 1];
          if (o && !o.off) o.fn();
          return true;
        }
        if (code === "Digit0" || code === "Numpad0" || code === "Escape" || code === "KeyO" || code === "Backspace") {
          closePanel();
          return true;
        }
      }
      if (onFoot()) return false; // a piedi O è il taccuino
      if (code === "KeyO") {
        if (pendingLink) return linkMenu(), true;
        mainMenu();
        return true;
      }
      // replay: tasto \ (sotto Esc; U è il rimorchio)
      if (code === "Backquote" || code === "IntlBackslash") {
        startReplay();
        return true;
      }
      // foto e video: tasti 8 e 9 della fila dei numeri (in auto sono liberi)
      if (code === "Digit8") {
        photo();
        return true;
      }
      if (code === "Digit9") {
        toggleVideo();
        return true;
      }
      return false;
    }
    function linkMenu() {
      const d = pendingLink;
      openPanel({
        title: `Sfida ricevuta: ${d.n}`,
        lines: [`${d.p.length - 1} tappe${d.t ? ` · tempo da battere: ${fmt(d.t)}` : ""}${d.g ? " · con il fantasma di chi ti sfida" : ""}.`],
        opts: [
          { label: "Accetta la sfida", fn: () => acceptLink(d) },
          { label: "Non ora", fn: () => {
            pendingLink = null;
            closePanel();
          } },
        ],
      });
    }

    // ---- ciclo ----
    function update(dt) {
      clock += dt;
      if (player && player.playing) return; // durante il replay il mondo è fermo
      if (recorder && !onFoot()) recorder.push(dt, car);
      if (pendingLink && clock > 4 && traffic.graph() && !panel) {
        linkMenu();
        toast("Hai ricevuto una sfida: guarda il pannello");
      }
      updateCoins(dt);
      updateLicense(dt);
      updateChecks(dt);
      if (mode === "accel" && accel) updateAccel(dt);
      else if (mode === "esame" && exam) updateExam(dt);
      else if (mode === "demo" && demo) updateDemo(dt);
      if (rec) {
        rec.t += dt;
        status(`● Registrazione ${fmt(rec.t)}`);
        if (rec.t > 180) toggleVideo(); // al massimo 3 minuti
      }
      // veicoli della demolizione: via solo quando non si vedono
      slowT += dt;
      if (slowT > 0.5) {
        slowT = 0;
        for (let i = toRemove.length - 1; i >= 0; i--) {
          const v = toRemove[i];
          if (!traffic.vehicles.includes(v)) toRemove.splice(i, 1);
          else if (hiddenSpot(v.x, v.y)) {
            traffic.removeVehicle(v);
            toRemove.splice(i, 1);
          }
        }
      }
    }

    // Replay: scrive su car la posa da disegnare (lo chiama game.js).
    function replayStep(dt) {
      if (!player || !player.playing) return null;
      const pose = player.update(dt);
      if (pose) for (const k of RP().POSE_FIELDS) car[k] = pose[k];
      status(`Replay · ${player.camName} · ${fmt(player.time)} di ${fmt(player.duration)}${player.speed < 1 ? ` · ×${String(player.speed).replace(".", ",")}` : ""}`);
      return pose;
    }

    function minimapDots() {
      const out = [];
      if (coinsOn && !onFoot()) for (const c of coins) if (Math.hypot(c.x - car.x, c.y - car.y) < 200) out.push({ x: c.x, y: c.y, color: "#f2c230", r: 2.5 });
      if (demo) out.push({ x: demo.at.x, y: demo.at.y, color: "#ff7a1a", r: 5, edge: true });
      if (exam) out.push({ x: exam.target[0], y: exam.target[1], color: "#22dd55", r: 5, edge: true });
      return out;
    }

    root.addEventListener && root.addEventListener("pagehide", () => {
      // la polizia torna com'era anche se si chiude la pagina in relax
      if (policeOffBy.size) {
        SET.world.police = policeOffBy.prevPolice !== false;
        try {
          localStorage.removeItem(POLICE_KEY);
        } catch (e) {}
      }
    });

    return {
      update,
      onKey,
      onVehicleHit,
      editorClick,
      replayStep,
      minimapDots,
      photo,
      toggleVideo,
      // niente danni all'auto (relax e demolizione)
      noDamage: () => relax || !!(demo && demo.stage === "gioco"),
      get replaying() {
        return !!(player && player.playing);
      },
      // scarto di sguardo (gradi) per la telecamera durante il replay
      replayYaw: () => (player && player.playing ? player.hint().yaw : null),
      get panelOpen() {
        return !!panel;
      },
      get mode() {
        return mode;
      },
      get relax() {
        return relax;
      },
    };
  }

  root.Modi = { create, createAccelTest, judgeTurn, readLink, linkStart, STORY, fmt };
})(typeof window !== "undefined" ? window : globalThis);
