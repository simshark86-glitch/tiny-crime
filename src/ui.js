// ============================================================================
// MENU — schermata iniziale e pausa (P o Esc), con Garage, Opzioni,
// Statistiche e Comandi. Le scelte si salvano subito (settings.js) e il
// gioco le riceve con le funzioni passate a GameUI.create().
// ============================================================================

(function () {
  const { CAR_MODELS, CAR_COLORS } = window.CarModels;

  function el(tag, attrs, children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "text") e.textContent = v;
      else if (k === "on") for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of [].concat(children || [])) if (c) e.append(c);
    return e;
  }

  function fmtDistance(m) {
    return m >= 1000 ? `${(m / 1000).toFixed(1).replace(".", ",")} km` : `${Math.round(m)} m`;
  }

  function fmtTime(s) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = Math.floor(s % 60);
    return h ? `${h} h ${m} min` : m ? `${m} min ${sec} s` : `${sec} s`;
  }

  const COMMANDS = [
    ["W / ↑", "accelera"],
    ["S / ↓", "freno, da fermi retromarcia"],
    ["A D / ← →", "sterza"],
    ["Spazio", "freno a mano"],
    ["G", "cambio automatico / manuale"],
    ["X / Z", "marcia su / giù (cambio manuale)"],
    ["Q / E", "freccia sinistra / destra (insieme: quattro frecce)"],
    ["L", "regolatore di velocità: tiene la velocità attuale (freno o L per toglierlo)"],
    ["Maiuscole + L", "regolatore: riprende l'ultima velocità impostata"],
    ["+ / −", "regolatore acceso: velocità più alta o più bassa di 5 km/h"],
    ["K", "modalità foto: nasconde l'interfaccia e ferma il mondo (trascina col mouse per girare attorno)"],
    ["Trascina col mouse", "in terza persona gira la telecamera attorno all'auto (levetta destra col joystick)"],
    ["Y (tenuto)", "guarda indietro"],
    ["J", "fari: automatici o spenti"],
    ["I", "motore acceso / spento (da fermi)"],
    ["Clic sulla minimappa", "apre la mappa"],
    ["H", "clacson"],
    ["C", "cambia visuale"],
    ["M", "mappa, ricerca e percorso GPS"],
    ["P / Esc", "pausa e menu"],
    ["N", "audio sì / no"],
    ["R", "ripara l'auto e la rimette sulla strada più vicina (capovolta: in piedi lì)"],
    ["B", "riavvolgi gli ultimi 5 secondi"],
    ["V", "scendi a piedi / sali (anche su un'altra auto ferma)"],
    ["Maiuscole", "a piedi: corri (finché c'è fiato)"],
    ["Spazio (a piedi)", "salta, scavalca ostacoli bassi"],
    ["O (a piedi)", "taccuino: attività, gesti, zaino, trasporti, sfide, le 100 cose"],
    ["F / U (a piedi)", "interagisci con la cosa più vicina"],
    ["T", "telemetria"],
    ["H (ambulanza)", "sirena accesa / spenta"],
    ["F", "abbandona la missione in corso"],
    ["Invio", "riprova la missione appena fallita"],
    ["Maiuscole + R", "torna alla partenza"],
  ];

  function create(h) {
    const S = window.GameSettings.settings;
    const root = el("div", { id: "menu", role: "dialog", "aria-modal": "true", "aria-label": "Menu del gioco" });
    const card = el("div", { class: "menu-card" });
    root.append(card);
    document.body.append(root);

    let started = false;
    let panel = "home";

    function close() {
      root.hidden = true;
      document.body.classList.remove("menu-open");
      h.onClose();
    }

    function open(which) {
      panel = which || "home";
      root.hidden = false;
      document.body.classList.add("menu-open");
      render();
      h.onOpen();
      const first = card.querySelector("button, input, select");
      if (first) first.focus();
    }

    function header(title, back) {
      return el("div", { class: "menu-head" }, [
        back ? el("button", { type: "button", class: "menu-back", on: { click: () => { panel = "home"; render(); } }, text: "Indietro" }) : null,
        el("h2", { text: title }),
      ]);
    }

    function row(label, control, hint) {
      return el("label", { class: "menu-row" }, [
        el("span", { class: "menu-row-label" }, [el("span", { text: label }), hint ? el("small", { text: hint }) : null]),
        control,
      ]);
    }

    function toggle(get, set) {
      return el("input", { type: "checkbox", checked: get(), on: { change: (e) => { set(e.target.checked); window.GameSettings.save(); } } });
    }

    function slider(get, set, min, max, step) {
      return el("input", {
        type: "range", min, max, step: step || 0.05, value: get(),
        on: { input: (e) => { set(Number(e.target.value)); window.GameSettings.save(); } },
      });
    }

    function select(options, get, set) {
      const s = el("select", { on: { change: (e) => { set(e.target.value); window.GameSettings.save(); } } },
        options.map(([v, t]) => el("option", { value: v, selected: get() === v, text: t })));
      return s;
    }

    function renderHome() {
      card.append(
        el("div", { class: "menu-brand" }, [el("div", { class: "menu-title", text: "Tiny Crime" }), el("div", { class: "menu-sub", text: started ? "Pausa" : "Guida nelle mappe di Mapbox" })]),
        careerLine(),
        el("div", { class: "menu-main" }, [
          el("button", { type: "button", class: "menu-primary", text: started ? "Riprendi" : "Gioca", on: { click: () => { started = true; close(); h.onPlay(); } } }),
          el("button", { type: "button", text: "Garage", on: { click: () => { panel = "garage"; render(); } } }),
          el("button", { type: "button", text: "Carriera e cartoline", on: { click: () => { panel = "carriera"; render(); } } }),
          el("button", { type: "button", text: "Missioni", on: { click: () => { panel = "missioni"; render(); } } }),
          el("button", { type: "button", text: "Opzioni", on: { click: () => { panel = "opzioni"; render(); } } }),
          el("button", { type: "button", text: "Statistiche", on: { click: () => { panel = "stats"; render(); } } }),
          el("button", { type: "button", text: "Comandi", on: { click: () => { panel = "comandi"; render(); } } }),
          h.canInstall() ? el("button", { type: "button", text: "Installa come app", on: { click: () => h.install() } }) : null,
        ]),
        el("div", { class: "menu-version", text: `Versione ${window.GAME_CONFIG.VERSION}` })
      );
    }

    function careerLine() {
      const C = window.Career;
      if (!C) return null;
      const place = S.start && S.start.name ? ` · ${S.start.name}` : "";
      return el("div", { class: "menu-career" }, [
        el("span", { text: `Livello ${C.level}` }),
        el("span", { class: "menu-xp" }, [el("span", { style: `width:${Math.round(C.levelProgress * 100)}%` })]),
        el("span", { text: `${C.money.toFixed(0)} € del gioco${place}` }),
        // in pausa: quanta strada in questa partita
        started && window.TinySession && window.TinySession.distanceM > 50
          ? el("span", { text: `questa partita: ${fmtDistance(window.TinySession.distanceM)}` })
          : null,
      ]);
    }

    // Scelta con il lucchetto per le cose da sbloccare col livello.
    function choice(label, options, get, set) {
      const C = window.Career;
      const wrap = el("div", { class: "garage-choice", role: "group", "aria-label": label });
      for (const [type, value, text] of options) {
        const ok = !C || C.unlocked(type, value);
        wrap.append(el("button", {
          type: "button", "aria-pressed": get() === value ? "true" : "false", disabled: !ok,
          title: ok ? text : `Si sblocca al livello ${C.unlockLevel(type, value)}`,
          on: { click: () => { set(value); window.GameSettings.save(); h.onLook(S.look); render(); } },
        }, [el("span", { text }), ok ? null : el("small", { text: `livello ${C.unlockLevel(type, value)}` })]));
      }
      return wrap;
    }

    function renderGarage() {
      card.append(header("Garage", true));
      const cl = careerLine();
      if (cl) {
        const C = window.Career;
        const next = C.LEVELS[C.level];
        card.append(cl, el("p", { class: "menu-note", text: next ? `Prossimo sblocco al livello ${C.level + 1}: ${next.unlock.label}.` : "Hai sbloccato tutto." }));
      }
      const models = el("div", { class: "garage-models" });
      for (const [id, m] of Object.entries(CAR_MODELS)) {
        const p = m.physics;
        models.append(
          el("button", {
            type: "button", class: "garage-model", "aria-pressed": S.look.modelId === id ? "true" : "false",
            on: { click: () => { S.look.modelId = id; window.GameSettings.save(); h.onLook(S.look); render(); } },
          }, [
            el("strong", { text: m.name }),
            el("small", { text: `${p.mass} kg · ${(m.body.L).toFixed(1).replace(".", ",")} m · 0-100 in ${String(m.measured.zeroTo100S).replace(".", ",")} s · massima ${m.measured.vmaxKmh} km/h${p.drivetrain === "awd" ? " · 4x4" : ""}` }),
          ])
        );
      }
      card.append(el("h3", { text: "Auto" }), models, el("h3", { text: "Colore" }));
      const swatches = el("div", { class: "garage-colors" });
      for (const c of CAR_COLORS) {
        swatches.append(el("button", {
          type: "button", class: "garage-color", style: `background:${c.hex}`, title: c.name, "aria-label": c.name,
          "aria-pressed": S.look.color === c.hex ? "true" : "false",
          on: { click: () => { S.look.color = c.hex; window.GameSettings.save(); h.onLook(S.look); render(); } },
        }));
      }
      card.append(swatches, el("h3", { text: "Targa" }));
      const plate = el("input", {
        type: "text", maxlength: 9, value: S.look.plate, class: "garage-plate", "aria-label": "Testo della targa",
        on: { change: (e) => { S.look.plate = e.target.value.toUpperCase().slice(0, 9); window.GameSettings.save(); h.onLook(S.look); } },
      });
      card.append(plate);
      const lk = S.look;
      card.append(
        el("h3", { text: "Vernice" }),
        choice("Vernice", [["finish", "lucida", "Lucida"], ["finish", "metallizzata", "Metallizzata"], ["finish", "opaca", "Opaca"]], () => lk.finish, (v) => (lk.finish = v)),
        el("h3", { text: "Cerchi" }),
        choice("Cerchi", window.Car3D.RIMS.map((r) => ["rims", r, r[0].toUpperCase() + r.slice(1)]), () => lk.rims, (v) => (lk.rims = v)),
        el("h3", { text: "Livrea" }),
        choice("Strisce", [["stripes", "nessuna", "Senza strisce"], ["stripes", "centrali", "Strisce centrali"], ["stripes", "laterali", "Strisce laterali"]], () => lk.livery.stripes, (v) => (lk.livery.stripes = v))
      );
      const C = window.Career;
      const numOk = !C || C.unlocked("number", true);
      const stickOk = !C || C.unlocked("sticker", true);
      card.append(
        row("Numero di gara", el("input", {
          type: "text", inputmode: "numeric", maxlength: 2, value: lk.livery.number, class: "garage-number", disabled: !numOk, "aria-label": "Numero di gara (vuoto = nessuno)",
          on: { change: (e) => { lk.livery.number = e.target.value.replace(/\D/g, "").slice(0, 2); window.GameSettings.save(); h.onLook(S.look); } },
        }), numOk ? "vuoto = nessuno" : `si sblocca al livello ${C.unlockLevel("number", true)}`),
        row("Adesivo Tiny Crime", el("input", { type: "checkbox", checked: lk.livery.sticker, disabled: !stickOk, on: { change: (e) => { lk.livery.sticker = e.target.checked; window.GameSettings.save(); h.onLook(S.look); } } }), stickOk ? null : `si sblocca al livello ${C.unlockLevel("sticker", true)}`)
      );
      const st = S.setup;
      card.append(
        el("h3", { text: "Assetto" }),
        row("Molle", slider(() => st.springs, (v) => { st.springs = v; h.onSetup(st); }, 0, 1, 0.1), "morbide ↔ rigide"),
        row("Barra antirollio", slider(() => st.arb, (v) => { st.arb = v; h.onSetup(st); }, 0, 1, 0.1), "più rigida dietro (sovrasterzo) ↔ davanti (sottosterzo)"),
        row("Altezza da terra", slider(() => st.height, (v) => { st.height = v; h.onSetup(st); }, 0, 1, 0.1), "bassa: più stabile, ma tocca sui dossi"),
        row("Autobloccante", slider(() => st.lsd, (v) => { st.lsd = v; h.onSetup(st); }, 0, 1, 0.1), "aperto: la ruota interna pattina ↔ chiuso: spingono tutte e due"),
        el("p", { class: "menu-note", text: "Cambiare auto la rimette nuova: ammaccature riparate. Vernice, cerchi e livree si sbloccano salendo di livello." })
      );
    }

    function renderCareer() {
      const C = window.Career;
      card.append(header("Carriera e cartoline", true));
      const next = C.LEVELS[C.level];
      card.append(el("dl", { class: "menu-stats" }, [
        el("dt", { text: "Livello" }), el("dd", { text: `${C.level}${next ? ` (prossimo: ${next.unlock.label})` : " (massimo)"}` }),
        el("dt", { text: "Esperienza" }), el("dd", { text: `${C.data.xp} punti` }),
        el("dt", { text: "Soldi del gioco" }), el("dd", { text: `${C.money.toFixed(2).replace(".", ",")} €` }),
        el("dt", { text: "Danni all'auto" }), el("dd", { text: `${Math.round(C.damage * 100)}%` }),
        el("dt", { text: "Benzina" }), el("dd", { text: `${Math.round(C.fuel * 100)}%` }),
        el("dt", { text: "Zone di velocità con record" }), el("dd", { text: String(Object.keys(C.data.zones).length) }),
        el("dt", { text: "Tratti di strada percorsi" }), el("dd", { text: `${C.data.visited.length} (celle di circa 10 m)` }),
      ]));
      const cards = Object.values(C.data.postcards).sort((a, b) => b.at - a.at);
      card.append(el("h3", { text: `Cartoline (${cards.length})` }));
      if (!cards.length) card.append(el("p", { class: "menu-note", text: "Fermati vicino a un monumento, un museo o una chiesa famosa (stella viola sulla minimappa) per prendere la cartolina." }));
      else card.append(el("ul", { class: "menu-postcards" }, cards.map((c) => el("li", { text: c.name }))));
      card.append(el("button", { type: "button", class: "menu-danger", text: "Ricomincia la carriera", on: { click: () => {
        if (window.confirm("Ricominciare da capo? Soldi, livello, cartoline e strade percorse si perdono e non si possono recuperare.")) { C.reset(); render(); }
      } } }));
    }

    function renderOptions() {
      card.append(header("Opzioni", true));
      const a = S.audio;
      card.append(
        el("h3", { text: "Audio" }),
        row("Audio acceso", toggle(() => a.enabled, (v) => { a.enabled = v; h.onAudio(a); })),
        row("Volume generale", slider(() => a.master, (v) => { a.master = v; h.onAudio(a); }, 0, 1)),
        row("Motore", slider(() => a.engine, (v) => { a.engine = v; h.onAudio(a); }, 0, 1)),
        row("Gomme", slider(() => a.tires, (v) => { a.tires = v; h.onAudio(a); }, 0, 1)),
        row("Effetti", slider(() => a.effects, (v) => { a.effects = v; h.onAudio(a); }, 0, 1), "urti, clacson, vento, sirene"),
        row("Città", slider(() => a.city, (v) => { a.city = v; h.onAudio(a); }, 0, 1), "traffico lontano")
      );
      const as = S.assists;
      card.append(
        el("h3", { text: "Guida" }),
        row("Cambio manuale", toggle(() => as.manual, (v) => { as.manual = v; h.onAssists(as); }), "X su, Z giù; anche col tasto G"),
        row("ABS", toggle(() => as.abs, (v) => { as.abs = v; h.onAssists(as); }), "senza, a fondo le ruote si bloccano"),
        row("Controllo di trazione", toggle(() => as.traction, (v) => { as.traction = v; h.onAssists(as); }), "senza, in prima le ruote pattinano"),
        row("Controsterzo assistito", slider(() => as.counterSteer, (v) => { as.counterSteer = v; h.onAssists(as); }, 0, 1, 0.1), "aiuta a riprendere le derapate")
      );
      const w = S.world;
      card.append(
        el("h3", { text: "Mondo" }),
        row("Ora del giorno", select([["reale", "Ora reale (orologio del computer)"], ["scelta", "Scelta qui sotto"], ["ciclo", "Ciclo veloce (un giorno in 24 min)"]], () => w.timeMode, (v) => { w.timeMode = v; h.onWorld(w); })),
        row("Ora scelta", slider(() => w.hour, (v) => { w.hour = v; h.onWorld(w); }, 0, 23.5, 0.5)),
        row("Meteo", select([["sereno", "Sereno"], ["pioggia", "Pioggia"], ["neve", "Neve"], ["nebbia", "Nebbia"], ["variabile", "Variabile"]], () => w.weather, (v) => { w.weather = v; h.onWorld(w); })),
        row("Traffico", slider(() => w.traffic, (v) => { w.traffic = v; h.onWorld(w); }, 0, 1, 0.1)),
        row("Pedoni e ciclisti", slider(() => w.pedestrians, (v) => { w.pedestrians = v; h.onWorld(w); }, 0, 1, 0.1)),
        row("Polizia", toggle(() => w.police, (v) => { w.police = v; h.onWorld(w); })),
        row("Benzina", toggle(() => w.fuel, (v) => { w.fuel = v; h.onWorld(w); }), "si consuma e si fa il pieno ai distributori verdi"),
        row("Danni", select([["leggeri", "Leggeri (niente forature)"], ["realistici", "Realistici"]], () => w.damage, (v) => { w.damage = v; h.onWorld(w); }), "leggeri: l'auto si rovina più piano e le gomme non si forano"),
        row("Riparti da dove eri", toggle(() => S.resume, (v) => { S.resume = v; }), "alla riapertura, posizione e missione salvate"),
        el("div", { class: "menu-main" }, [el("button", { type: "button", text: "Parti dalla mia posizione", on: { click: () => h.startHere && h.startHere() } })])
      );
      const hd = S.hud;
      card.append(
        el("h3", { text: "Schermo" }),
        row("Tachimetro", select([["digitale", "Numero"], ["analogico", "Quadrante con contagiri"]], () => hd.speedo, (v) => { hd.speedo = v; h.onHud(hd); })),
        row("Bussola", toggle(() => hd.compass, (v) => { hd.compass = v; h.onHud(hd); })),
        row("Minimappa", toggle(() => hd.minimap, (v) => { hd.minimap = v; h.onHud(hd); })),
        row("Minimappa col nord in alto", toggle(() => hd.minimapNorth, (v) => { hd.minimapNorth = v; h.onHud(hd); }), "spento: gira con l'auto"),
        row("Grandezza della minimappa", select([["piccola", "Piccola"], ["normale", "Normale"], ["grande", "Grande"]], () => hd.minimapSize, (v) => { hd.minimapSize = v; h.onHud(hd); })),
        row("Effetti sullo schermo", toggle(() => hd.screenFx, (v) => { hd.screenFx = v; h.onHud(hd); }), "gocce, riflesso del sole, colore dell'ora"),
        row("Meno movimento", toggle(() => hd.reduceMotion, (v) => { hd.reduceMotion = v; h.onHud(hd); }), "niente linee di velocità, campo visivo fisso, telecamera più ferma"),
        row("Strade nuove in minimappa", toggle(() => hd.newRoads, (v) => { hd.newRoads = v; h.onHud(hd); }), "in giallo quelle mai percorse"),
        row("Suggerimenti dei comandi", toggle(() => hd.hints, (v) => { hd.hints = v; h.onHud(hd); }), "in basso, spariscono dopo 25 s di guida")
      );
      card.append(el("button", { type: "button", class: "menu-danger", text: "Ripristina le impostazioni", on: { click: () => {
        if (window.confirm("Rimettere tutte le impostazioni come all'inizio? Garage e assetto compresi; carriera e statistiche restano.")) {
          try { localStorage.removeItem("tinycrime.impostazioni"); } catch (e) {}
          location.reload();
        }
      } } }));
    }

    function renderStats() {
      const st = window.GameSettings.stats;
      card.append(header("Statistiche", true));
      const items = [
        ...(window.TinySession
          ? [
              ["Questa partita: strada", fmtDistance(window.TinySession.distanceM)],
              ["Questa partita: tempo alla guida", fmtTime(window.TinySession.driveTimeS)],
              ["Questa partita: velocità massima", `${Math.round(window.TinySession.topSpeedKmh)} km/h`],
              ["Questa partita: media", window.TinySession.driveTimeS > 5 ? `${Math.round((window.TinySession.distanceM / window.TinySession.driveTimeS) * 3.6)} km/h` : "—"],
            ]
          : []),
        ["Strada percorsa", fmtDistance(st.distanceM)],
        ["Tempo alla guida", fmtTime(st.driveTimeS)],
        ["Velocità massima", `${Math.round(st.topSpeedKmh)} km/h`],
        ["Urti", String(st.crashes)],
        ["Derapate", String(st.drifts)],
        ["Derapata più lunga", `${st.bestDriftS.toFixed(1).replace(".", ",")} s`],
        ["Sorpassi al pelo", String(st.nearMisses || 0)],
        ["Combo migliore", st.bestCombo ? `${Math.round(st.bestCombo)} punti` : "—"],
        ["Percorsi GPS completati", String(st.routes)],
        ["Consegne", String(st.deliveries)],
        ["Corse in taxi", String(st.taxiRides)],
        ["Fughe riuscite", String(st.escapes)],
        ["Inseguimenti vinti", String(st.arrests)],
        ["Parcheggio migliore", st.bestParkingS ? `${st.bestParkingS.toFixed(1).replace(".", ",")} s` : "—"],
        ["Missioni riuscite / fallite", `${st.missionsOk || 0} / ${st.missionsKo || 0}`],
        ["Soldi del gioco adesso", window.Career ? `${Math.round(window.Career.money)} €` : "—"],
        ["Cartoline", window.Career ? String(Object.keys(window.Career.data.postcards).length) : "—"],
        ["Giro migliore nei circuiti", st.bestLapS ? `${Math.floor(st.bestLapS / 60)}:${String(Math.floor(st.bestLapS % 60)).padStart(2, "0")}` : "—"],
      ];
      card.append(el("dl", { class: "menu-stats" }, items.flatMap(([k, v]) => [el("dt", { text: k }), el("dd", { text: v })])));
      card.append(el("button", { type: "button", class: "menu-danger", text: "Azzera le statistiche", on: { click: () => {
        if (window.confirm("Azzerare tutte le statistiche? Non si possono recuperare.")) { window.GameSettings.resetStats(); render(); }
      } } }));
    }

    function renderMissions() {
      card.append(header("Missioni", true));
      const list = h.missions();
      const wrap = el("div", { class: "menu-main" });
      for (const m of list) {
        wrap.append(el("button", { type: "button", on: { click: () => { started = true; close(); h.onMission(m.id); } } }, [
          el("strong", { text: m.name }), el("small", { text: m.description }),
        ]));
      }
      card.append(wrap, el("p", { class: "menu-note", text: "Le missioni partono dal punto in cui si trova l'auto." }));
    }

    function renderCommands() {
      card.append(header("Comandi", true));
      card.append(el("dl", { class: "menu-keys" }, COMMANDS.flatMap(([k, v]) => [el("dt", { text: k }), el("dd", { text: v })])));
      card.append(el("p", { class: "menu-note", text: "Con un volante o un joystick collegato si guida anche con quello; sul telefono compaiono i comandi sullo schermo." }));
      const legend = [["#c8161b", "la tua auto"], ["#ffc400", "obiettivo della missione"], ["#19a974", "distributore"], ["#f06a14", "carrozzeria (vernice e riparazioni)"], ["#8a4fd0", "nascondiglio"], ["#ffffff", "ospedale; partenza delle zone di velocità"], ["#b36bff", "cartolina da prendere"], ["#f5b400", "strade mai percorse"], ["#1f4fbf", "polizia (lampeggia)"]];
      card.append(el("h3", { text: "Colori della minimappa" }), el("div", { class: "menu-legend" }, legend.flatMap(([c, t]) => [el("i", { style: `background:${c}` }), el("span", { text: t })])));
    }

    function render() {
      card.innerHTML = "";
      card.scrollTop = 0;
      if (panel === "garage") renderGarage();
      else if (panel === "opzioni") renderOptions();
      else if (panel === "stats") renderStats();
      else if (panel === "comandi") renderCommands();
      else if (panel === "missioni") renderMissions();
      else if (panel === "carriera") renderCareer();
      else renderHome();
    }

    root.addEventListener("keydown", (e) => e.stopPropagation()); // nel menu i tasti non guidano
    root.addEventListener("keyup", (e) => e.stopPropagation());
    root.addEventListener("keydown", (e) => {
      if (e.key === "Escape" || e.key === "p" || e.key === "P") {
        if (e.target.tagName === "INPUT" && e.target.type === "text" && e.key !== "Escape") return;
        e.preventDefault();
        if (panel !== "home") {
          panel = "home";
          render();
        } else if (started) {
          close();
          h.onPlay();
        }
      }
    });

    return {
      open,
      close,
      get isOpen() {
        return !root.hidden;
      },
      get started() {
        return started;
      },
    };
  }

  window.GameUI = { create };
})();
