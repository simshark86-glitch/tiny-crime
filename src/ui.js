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
    ["H", "clacson"],
    ["C", "cambia visuale"],
    ["M", "mappa, ricerca e percorso GPS"],
    ["P / Esc", "pausa e menu"],
    ["N", "audio sì / no"],
    ["R", "rimetti l'auto alla partenza (e riparala)"],
    ["F", "abbandona la missione in corso"],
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
        el("div", { class: "menu-main" }, [
          el("button", { type: "button", class: "menu-primary", text: started ? "Riprendi" : "Gioca", on: { click: () => { started = true; close(); h.onPlay(); } } }),
          el("button", { type: "button", text: "Garage", on: { click: () => { panel = "garage"; render(); } } }),
          el("button", { type: "button", text: "Missioni", on: { click: () => { panel = "missioni"; render(); } } }),
          el("button", { type: "button", text: "Opzioni", on: { click: () => { panel = "opzioni"; render(); } } }),
          el("button", { type: "button", text: "Statistiche", on: { click: () => { panel = "stats"; render(); } } }),
          el("button", { type: "button", text: "Comandi", on: { click: () => { panel = "comandi"; render(); } } }),
          h.canInstall() ? el("button", { type: "button", text: "Installa come app", on: { click: () => h.install() } }) : null,
        ]),
        el("div", { class: "menu-version", text: `Versione ${window.GAME_CONFIG.VERSION}` })
      );
    }

    function renderGarage() {
      card.append(header("Garage", true));
      const models = el("div", { class: "garage-models" });
      for (const [id, m] of Object.entries(CAR_MODELS)) {
        const p = m.physics;
        models.append(
          el("button", {
            type: "button", class: "garage-model", "aria-pressed": S.look.modelId === id ? "true" : "false",
            on: { click: () => { S.look.modelId = id; window.GameSettings.save(); h.onLook(S.look); render(); } },
          }, [
            el("strong", { text: m.name }),
            el("small", { text: `${p.mass} kg · ${(m.body.L).toFixed(1).replace(".", ",")} m · 0-100 in ${String(m.measured.zeroTo100S).replace(".", ",")} s · massima ${m.measured.vmaxKmh} km/h` }),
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
      card.append(plate, el("p", { class: "menu-note", text: "Cambiare auto la rimette nuova: ammaccature riparate." }));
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
        row("Ora del giorno", select([["reale", "Ora reale di Milano"], ["scelta", "Scelta qui sotto"], ["ciclo", "Ciclo veloce (un giorno in 24 min)"]], () => w.timeMode, (v) => { w.timeMode = v; h.onWorld(w); })),
        row("Ora scelta", slider(() => w.hour, (v) => { w.hour = v; h.onWorld(w); }, 0, 23.5, 0.5)),
        row("Meteo", select([["sereno", "Sereno"], ["pioggia", "Pioggia"], ["neve", "Neve"], ["nebbia", "Nebbia"], ["variabile", "Variabile"]], () => w.weather, (v) => { w.weather = v; h.onWorld(w); })),
        row("Traffico", slider(() => w.traffic, (v) => { w.traffic = v; h.onWorld(w); }, 0, 1, 0.1)),
        row("Pedoni e ciclisti", slider(() => w.pedestrians, (v) => { w.pedestrians = v; h.onWorld(w); }, 0, 1, 0.1)),
        row("Polizia", toggle(() => w.police, (v) => { w.police = v; h.onWorld(w); }))
      );
      const hd = S.hud;
      card.append(
        el("h3", { text: "Schermo" }),
        row("Tachimetro", select([["digitale", "Numero"], ["analogico", "Quadrante con contagiri"]], () => hd.speedo, (v) => { hd.speedo = v; h.onHud(hd); })),
        row("Bussola", toggle(() => hd.compass, (v) => { hd.compass = v; h.onHud(hd); })),
        row("Minimappa", toggle(() => hd.minimap, (v) => { hd.minimap = v; h.onHud(hd); }))
      );
    }

    function renderStats() {
      const st = window.GameSettings.stats;
      card.append(header("Statistiche", true));
      const items = [
        ["Strada percorsa", fmtDistance(st.distanceM)],
        ["Tempo alla guida", fmtTime(st.driveTimeS)],
        ["Velocità massima", `${Math.round(st.topSpeedKmh)} km/h`],
        ["Urti", String(st.crashes)],
        ["Derapate", String(st.drifts)],
        ["Derapata più lunga", `${st.bestDriftS.toFixed(1).replace(".", ",")} s`],
        ["Percorsi GPS completati", String(st.routes)],
        ["Consegne", String(st.deliveries)],
        ["Corse in taxi", String(st.taxiRides)],
        ["Fughe riuscite", String(st.escapes)],
        ["Inseguimenti vinti", String(st.arrests)],
        ["Parcheggio migliore", st.bestParkingS ? `${st.bestParkingS.toFixed(1).replace(".", ",")} s` : "—"],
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
    }

    function render() {
      card.innerHTML = "";
      card.scrollTop = 0;
      if (panel === "garage") renderGarage();
      else if (panel === "opzioni") renderOptions();
      else if (panel === "stats") renderStats();
      else if (panel === "comandi") renderCommands();
      else if (panel === "missioni") renderMissions();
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
