// ============================================================================
// MENU — schermata iniziale e pausa (P o Esc), con Garage, Opzioni,
// Statistiche, Comandi, Tasti e Registro degli errori. Le scelte si salvano
// subito (settings.js) e il gioco le riceve con le funzioni passate a
// GameUI.create(). I testi passano da window.I18n (i18n.js): italiano e
// inglese. Qui ci sono anche lo schermo intero, il contrasto alto e il testo
// più grande (window.TinyUI).
// ============================================================================

(function () {
  const { CAR_MODELS, CAR_COLORS } = window.CarModels;

  // traduzione: senza i18n.js resta l'italiano, con i segnaposto {nome} riempiti
  function t(s, vars) {
    if (window.I18n) return window.I18n.t(s, vars);
    return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m)) : s;
  }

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

  function dec(x, n) {
    const s = x.toFixed(n);
    return window.I18n && window.I18n.lang === "en" ? s : s.replace(".", ",");
  }

  function fmtDistance(m) {
    return m >= 1000 ? `${dec(m / 1000, 1)} km` : `${Math.round(m)} m`;
  }

  function fmtTime(s) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = Math.floor(s % 60);
    return h ? `${h} h ${m} min` : m ? `${m} min ${sec} s` : `${sec} s`;
  }

  function fmtSpeed(kmh) {
    return window.Units ? window.Units.fmt(kmh) : `${Math.round(kmh)} km/h`;
  }

  // --- Schermo intero, contrasto alto, testo più grande ------------------------
  function fullscreenSupported() {
    return !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  }
  function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }
  // Restituisce una promessa; se il browser non lo permette lo dice nel registro.
  function toggleFullscreen() {
    const d = document;
    const root = d.documentElement;
    try {
      if (isFullscreen()) {
        const ex = d.exitFullscreen || d.webkitExitFullscreen;
        return Promise.resolve(ex && ex.call(d));
      }
      if (!fullscreenSupported()) return Promise.reject(new Error(t("Schermo intero non disponibile in questo browser")));
      const req = root.requestFullscreen || root.webkitRequestFullscreen;
      return Promise.resolve(req.call(root)).catch((e) => {
        if (window.ErrorLog) window.ErrorLog.add("Schermo intero", e && e.message ? e.message : String(e));
        throw e;
      });
    } catch (e) {
      return Promise.reject(e);
    }
  }

  function applyBody() {
    const hd = window.GameSettings.settings.hud;
    document.body.classList.toggle("high-contrast", !!hd.highContrast);
    document.body.classList.toggle("big-text", !!hd.bigText);
    document.body.classList.toggle("show-fps", !!hd.fps);
  }

  // Suoni leggeri dell'interfaccia (audio.js), disattivabili nelle Opzioni.
  function uiSound(kind) {
    if (window.UiSound) window.UiSound.play(kind);
  }

  // Comandi: [tasti, descrizione, azioni riassegnabili (controls.js)]
  const COMMANDS = [
    ["W / ↑", "accelera", ["accelera"]],
    ["S / ↓", "freno, da fermi retromarcia", ["freno"]],
    ["A D / ← →", "sterza", ["sinistra", "destra"]],
    ["Spazio", "freno a mano", ["frenoMano"]],
    ["G", "cambio automatico / manuale", ["cambio"]],
    ["X / Z", "marcia su / giù (cambio manuale)", ["marciaSu", "marciaGiu"]],
    ["Q / E", "freccia sinistra / destra (insieme: quattro frecce)", ["frecciaSx", "frecciaDx"]],
    ["L", "regolatore di velocità: tiene la velocità attuale (freno o L per toglierlo)", ["regolatore"]],
    ["Maiuscole + L", "regolatore: riprende l'ultima velocità impostata"],
    ["+ / −", "regolatore acceso: velocità più alta o più bassa di 5 km/h"],
    ["K", "modalità foto: nasconde l'interfaccia e ferma il mondo (trascina col mouse per girare attorno)", ["foto"]],
    ["Trascina col mouse", "in terza persona gira la telecamera attorno all'auto (levetta destra col joystick)"],
    ["Y (tenuto)", "guarda indietro", ["guardaDietro"]],
    ["J", "fari: automatici o spenti", ["fari"]],
    ["I", "motore acceso / spento (da fermi)", ["motore"]],
    ["Clic sulla minimappa", "apre la mappa"],
    ["H", "clacson", ["clacson"]],
    ["C", "cambia visuale", ["visuale"]],
    ["M", "mappa, ricerca e percorso GPS", ["mappa"]],
    ["P / Esc", "pausa e menu"],
    ["N", "audio sì / no", ["audio"]],
    ["", "radio: stazione dopo, poi spenta", ["radio"]],
    ["", "schermo intero", ["schermoIntero"]],
    ["R", "ripara l'auto e la rimette sulla strada più vicina (capovolta: in piedi lì)", ["ripara"]],
    ["B", "riavvolgi gli ultimi 5 secondi", ["riavvolgi"]],
    ["V", "scendi a piedi / sali (anche su un'altra auto ferma)", ["scendi"]],
    ["Maiuscole", "a piedi: corri (finché c'è fiato)"],
    ["Spazio (a piedi)", "salta, scavalca ostacoli bassi"],
    ["O (a piedi)", "taccuino: attività, gesti, zaino, trasporti, sfide, le 100 cose"],
    ["F / U (a piedi)", "interagisci con la cosa più vicina"],
    ["T", "telemetria", ["telemetria"]],
    ["H (ambulanza)", "sirena accesa / spenta"],
    ["F", "abbandona la missione in corso"],
    ["Invio", "riprova la missione appena fallita"],
    ["Maiuscole + R", "torna alla partenza"],
  ];

  // tasti mostrati: quelli scelti da chi gioca, se diversi da quelli di serie
  function keysText(text, actions) {
    const K = window.KeyMap;
    if (!actions || !K) return t(text);
    if (text && !actions.some((a) => K.isCustom(a))) return t(text);
    return actions.map((a) => K.codes(a).map((c) => t(K.label(c))).join(" / ") || "—").join("  ");
  }

  function create(h) {
    const S = window.GameSettings.settings;
    const root = el("div", { id: "menu", role: "dialog", "aria-modal": "true", "aria-label": t("Menu del gioco") });
    const card = el("div", { class: "menu-card" });
    root.append(card);
    document.body.append(root);
    applyBody();
    if (window.I18n) window.I18n.applyStatic();

    let started = false;
    let panel = "home";
    let listening = null; // tasto in attesa: { action, index }

    function close() {
      root.hidden = true;
      document.body.classList.remove("menu-open");
      stopListening();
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

    function go(p) {
      panel = p;
      stopListening();
      render();
    }

    function header(title, back) {
      return el("div", { class: "menu-head" }, [
        back ? el("button", { type: "button", class: "menu-back", "data-sound": "back", on: { click: () => go("home") }, text: t("Indietro") }) : null,
        el("h2", { text: t(title) }),
      ]);
    }

    function row(label, control, hint) {
      return el("label", { class: "menu-row" }, [
        el("span", { class: "menu-row-label" }, [el("span", { text: t(label) }), hint ? el("small", { text: t(hint) }) : null]),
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
        options.map(([v, tx]) => el("option", { value: v, selected: get() === v, text: t(tx) })));
      return s;
    }

    function renderHome() {
      card.append(
        el("div", { class: "menu-brand" }, [el("div", { class: "menu-title", text: "Tiny Crime" }), el("div", { class: "menu-sub", text: started ? t("Pausa") : t("Guida nelle mappe di Mapbox") })]),
        careerLine(),
        el("div", { class: "menu-main" }, [
          el("button", { type: "button", class: "menu-primary", text: started ? t("Riprendi") : t("Gioca"), on: { click: () => { started = true; close(); h.onPlay(); } } }),
          el("button", { type: "button", text: t("Garage"), on: { click: () => go("garage") } }),
          el("button", { type: "button", text: t("Carriera e cartoline"), on: { click: () => go("carriera") } }),
          el("button", { type: "button", text: t("Missioni"), on: { click: () => go("missioni") } }),
          el("button", { type: "button", text: t("Opzioni"), on: { click: () => go("opzioni") } }),
          el("button", { type: "button", text: t("Statistiche"), on: { click: () => go("stats") } }),
          el("button", { type: "button", text: t("Comandi"), on: { click: () => go("comandi") } }),
          el("button", { type: "button", text: t("Tasti"), on: { click: () => go("tasti") } }),
          fullscreenSupported()
            ? el("button", { type: "button", text: isFullscreen() ? t("Esci dallo schermo intero") : t("Schermo intero"), on: { click: () => { toggleFullscreen().then(() => setTimeout(render, 150), () => {}); } } })
            : null,
          h.canInstall() ? el("button", { type: "button", text: t("Installa come app"), on: { click: () => h.install() } }) : null,
        ]),
        el("div", { class: "menu-version" }, [
          el("span", { text: t("Versione {v}", { v: window.GAME_CONFIG.VERSION }) }),
          window.ErrorLog && window.ErrorLog.list.length
            ? el("button", { type: "button", class: "menu-link", text: t("Registro degli errori ({n})", { n: window.ErrorLog.list.length }), on: { click: () => go("registro") } })
            : el("button", { type: "button", class: "menu-link", text: t("Registro degli errori"), on: { click: () => go("registro") } }),
        ])
      );
    }

    function careerLine() {
      const C = window.Career;
      if (!C) return null;
      const place = S.start && S.start.name ? ` · ${t(S.start.name)}` : "";
      return el("div", { class: "menu-career" }, [
        el("span", { text: t("Livello {n}", { n: C.level }) }),
        el("span", { class: "menu-xp" }, [el("span", { style: `width:${Math.round(C.levelProgress * 100)}%` })]),
        el("span", { text: `${t("{n} € del gioco", { n: C.money.toFixed(0) })}${place}` }),
        // in pausa: quanta strada in questa partita
        started && window.TinySession && window.TinySession.distanceM > 50
          ? el("span", { text: t("questa partita: {d}", { d: fmtDistance(window.TinySession.distanceM) }) })
          : null,
      ]);
    }

    // Scelta con il lucchetto per le cose da sbloccare col livello.
    function choice(label, options, get, set) {
      const C = window.Career;
      const wrap = el("div", { class: "garage-choice", role: "group", "aria-label": t(label) });
      for (const [type, value, text] of options) {
        const ok = !C || C.unlocked(type, value);
        wrap.append(el("button", {
          type: "button", "aria-pressed": get() === value ? "true" : "false", disabled: !ok,
          title: ok ? t(text) : t("Si sblocca al livello {n}", { n: C.unlockLevel(type, value) }),
          on: { click: () => { set(value); window.GameSettings.save(); h.onLook(S.look); render(); } },
        }, [el("span", { text: t(text) }), ok ? null : el("small", { text: t("livello {n}", { n: C.unlockLevel(type, value) }) })]));
      }
      return wrap;
    }

    function renderGarage() {
      card.append(header("Garage", true));
      const cl = careerLine();
      if (cl) {
        const C = window.Career;
        const next = C.LEVELS[C.level];
        card.append(cl, el("p", { class: "menu-note", text: next ? t("Prossimo sblocco al livello {n}: {what}.", { n: C.level + 1, what: t(next.unlock.label) }) : t("Hai sbloccato tutto.") }));
      }
      const models = el("div", { class: "garage-models" });
      for (const [id, m] of Object.entries(CAR_MODELS)) {
        const p = m.physics;
        models.append(
          el("button", {
            type: "button", class: "garage-model", "aria-pressed": S.look.modelId === id ? "true" : "false",
            on: { click: () => { S.look.modelId = id; window.GameSettings.save(); h.onLook(S.look); render(); } },
          }, [
            el("strong", { text: t(m.name) }),
            el("small", { text: `${p.mass} kg · ${dec(m.body.L, 1)} m · ${t("0-100 in {s} s", { s: dec(m.measured.zeroTo100S, 1) })} · ${t("massima")} ${fmtSpeed(m.measured.vmaxKmh)}${p.drivetrain === "awd" ? " · 4x4" : ""}` }),
          ])
        );
      }
      card.append(el("h3", { text: t("Auto") }), models, el("h3", { text: t("Colore") }));
      const swatches = el("div", { class: "garage-colors" });
      for (const c of CAR_COLORS) {
        swatches.append(el("button", {
          type: "button", class: "garage-color", style: `background:${c.hex}`, title: t(c.name), "aria-label": t(c.name),
          "aria-pressed": S.look.color === c.hex ? "true" : "false",
          on: { click: () => { S.look.color = c.hex; window.GameSettings.save(); h.onLook(S.look); render(); } },
        }));
      }
      card.append(swatches, el("h3", { text: t("Targa") }));
      const plate = el("input", {
        type: "text", maxlength: 9, value: S.look.plate, class: "garage-plate", "aria-label": t("Testo della targa"),
        on: { change: (e) => { S.look.plate = e.target.value.toUpperCase().slice(0, 9); window.GameSettings.save(); h.onLook(S.look); } },
      });
      card.append(plate);
      const lk = S.look;
      card.append(
        el("h3", { text: t("Vernice") }),
        choice("Vernice", [["finish", "lucida", "Lucida"], ["finish", "metallizzata", "Metallizzata"], ["finish", "opaca", "Opaca"]], () => lk.finish, (v) => (lk.finish = v)),
        el("h3", { text: t("Cerchi") }),
        choice("Cerchi", window.Car3D.RIMS.map((r) => ["rims", r, r[0].toUpperCase() + r.slice(1)]), () => lk.rims, (v) => (lk.rims = v)),
        el("h3", { text: t("Livrea") }),
        choice("Strisce", [["stripes", "nessuna", "Senza strisce"], ["stripes", "centrali", "Strisce centrali"], ["stripes", "laterali", "Strisce laterali"]], () => lk.livery.stripes, (v) => (lk.livery.stripes = v))
      );
      const C = window.Career;
      const numOk = !C || C.unlocked("number", true);
      const stickOk = !C || C.unlocked("sticker", true);
      card.append(
        row("Numero di gara", el("input", {
          type: "text", inputmode: "numeric", maxlength: 2, value: lk.livery.number, class: "garage-number", disabled: !numOk, "aria-label": t("Numero di gara (vuoto = nessuno)"),
          on: { change: (e) => { lk.livery.number = e.target.value.replace(/\D/g, "").slice(0, 2); window.GameSettings.save(); h.onLook(S.look); } },
        }), numOk ? "vuoto = nessuno" : t("si sblocca al livello {n}", { n: C.unlockLevel("number", true) })),
        row("Adesivo Tiny Crime", el("input", { type: "checkbox", checked: lk.livery.sticker, disabled: !stickOk, on: { change: (e) => { lk.livery.sticker = e.target.checked; window.GameSettings.save(); h.onLook(S.look); } } }), stickOk ? null : t("si sblocca al livello {n}", { n: C.unlockLevel("sticker", true) }))
      );
      const st = S.setup;
      card.append(
        el("h3", { text: t("Assetto") }),
        row("Molle", slider(() => st.springs, (v) => { st.springs = v; h.onSetup(st); }, 0, 1, 0.1), "morbide ↔ rigide"),
        row("Barra antirollio", slider(() => st.arb, (v) => { st.arb = v; h.onSetup(st); }, 0, 1, 0.1), "più rigida dietro (sovrasterzo) ↔ davanti (sottosterzo)"),
        row("Altezza da terra", slider(() => st.height, (v) => { st.height = v; h.onSetup(st); }, 0, 1, 0.1), "bassa: più stabile, ma tocca sui dossi"),
        row("Autobloccante", slider(() => st.lsd, (v) => { st.lsd = v; h.onSetup(st); }, 0, 1, 0.1), "aperto: la ruota interna pattina ↔ chiuso: spingono tutte e due"),
        el("p", { class: "menu-note", text: t("Trazione, ripartizione della frenata, rapporti del cambio e carico sono nelle Opzioni, sotto Guida.") }),
        el("p", { class: "menu-note", text: t("Cambiare auto la rimette nuova: ammaccature riparate. Vernice, cerchi e livree si sbloccano salendo di livello.") })
      );
    }

    function renderCareer() {
      const C = window.Career;
      card.append(header("Carriera e cartoline", true));
      const next = C.LEVELS[C.level];
      card.append(el("dl", { class: "menu-stats" }, [
        el("dt", { text: t("Livello") }), el("dd", { text: `${C.level}${next ? ` (${t("prossimo: {what}", { what: t(next.unlock.label) })})` : ` (${t("massimo")})`}` }),
        el("dt", { text: t("Esperienza") }), el("dd", { text: t("{n} punti", { n: C.data.xp }) }),
        el("dt", { text: t("Soldi del gioco") }), el("dd", { text: `${dec(C.money, 2)} €` }),
        el("dt", { text: t("Danni all'auto") }), el("dd", { text: `${Math.round(C.damage * 100)}%` }),
        el("dt", { text: t("Benzina") }), el("dd", { text: `${Math.round(C.fuel * 100)}%` }),
        el("dt", { text: t("Zone di velocità con record") }), el("dd", { text: String(Object.keys(C.data.zones).length) }),
        el("dt", { text: t("Tratti di strada percorsi") }), el("dd", { text: t("{n} (celle di circa 10 m)", { n: C.data.visited.length }) }),
      ]));
      const cards = Object.values(C.data.postcards).sort((a, b) => b.at - a.at);
      card.append(el("h3", { text: t("Cartoline ({n})", { n: cards.length }) }));
      if (!cards.length) card.append(el("p", { class: "menu-note", text: t("Fermati vicino a un monumento, un museo o una chiesa famosa (stella viola sulla minimappa) per prendere la cartolina.") }));
      else card.append(el("ul", { class: "menu-postcards" }, cards.map((c) => el("li", { text: c.name }))));
      card.append(el("button", { type: "button", class: "menu-danger", text: t("Ricomincia la carriera"), on: { click: () => {
        if (window.confirm(t("Ricominciare da capo? Soldi, livello, cartoline e strade percorse si perdono e non si possono recuperare."))) { C.reset(); render(); }
      } } }));
    }

    // Sterzo col telefono: su iPhone il permesso va chiesto dentro un gesto.
    function setTilt(on, input) {
      const c = S.controls;
      if (!on) {
        c.tilt = false;
        window.GameSettings.save();
        return;
      }
      const DOE = window.DeviceOrientationEvent;
      if (!DOE) {
        input.checked = false;
        window.alert(t("Questo dispositivo non dà l'inclinazione."));
        return;
      }
      const ok = () => {
        c.tilt = true;
        window.GameSettings.save();
      };
      if (typeof DOE.requestPermission === "function") {
        DOE.requestPermission().then(
          (r) => {
            if (r === "granted") ok();
            else {
              input.checked = false;
              window.alert(t("Permesso per l'inclinazione negato: si può dare nelle impostazioni del browser."));
            }
          },
          (e) => {
            input.checked = false;
            if (window.ErrorLog) window.ErrorLog.add("Inclinazione", e && e.message ? e.message : String(e));
          }
        );
      } else ok();
    }

    function renderOptions() {
      card.append(header("Opzioni", true));
      const a = S.audio;
      const engineTypes = [["auto", "Secondo il mezzo"], ["4cil", "Quattro cilindri"], ["6cil", "Sei in linea"], ["v8", "V8"], ["elettrico", "Elettrico"]];
      const radioNames = window.CarAudio && window.CarAudio.RADIO_STATIONS ? window.CarAudio.RADIO_STATIONS.map((s, i) => [String(i + 1), s.name]) : [];
      card.append(
        el("h3", { text: t("Audio") }),
        row("Audio acceso", toggle(() => a.enabled, (v) => { a.enabled = v; h.onAudio(a); })),
        row("Volume generale", slider(() => a.master, (v) => { a.master = v; h.onAudio(a); }, 0, 1)),
        row("Motore", slider(() => a.engine, (v) => { a.engine = v; h.onAudio(a); }, 0, 1)),
        row("Suono del motore", select(engineTypes, () => a.engineType, (v) => { a.engineType = v; h.onAudio(a); }), "secondo il mezzo: quello di serie"),
        row("Fischio del turbo", toggle(() => a.turbo, (v) => { a.turbo = v; h.onAudio(a); }), "solo sui mezzi col turbo"),
        row("Gomme", slider(() => a.tires, (v) => { a.tires = v; h.onAudio(a); }, 0, 1)),
        row("Effetti", slider(() => a.effects, (v) => { a.effects = v; h.onAudio(a); }, 0, 1), "urti, clacson, vento, sirene"),
        row("Città", slider(() => a.city, (v) => { a.city = v; h.onAudio(a); }, 0, 1), "traffico lontano, campane, passanti"),
        row("Radio", select([["0", "Spenta"]].concat(radioNames), () => String(a.radioStation), (v) => { a.radioStation = Number(v); h.onAudio(a); }), "musica generata dal gioco, senza brani protetti"),
        row("Volume della radio", slider(() => a.radio, (v) => { a.radio = v; h.onAudio(a); }, 0, 1)),
        row("Suoni dei menu", toggle(() => a.uiSounds, (v) => { a.uiSounds = v; }), "clic leggeri su pulsanti e mappa")
      );
      const as = S.assists;
      const st = S.setup;
      card.append(
        el("h3", { text: t("Guida") }),
        row("Cambio manuale", toggle(() => as.manual, (v) => { as.manual = v; h.onAssists(as); }), "X su, Z giù; anche col tasto G"),
        row("ABS", toggle(() => as.abs, (v) => { as.abs = v; h.onAssists(as); }), "senza, a fondo le ruote si bloccano"),
        row("Controllo di trazione", toggle(() => as.traction, (v) => { as.traction = v; h.onAssists(as); }), "senza, in prima le ruote pattinano"),
        row("Controllo di stabilità (ESC)", toggle(() => as.esc, (v) => { as.esc = v; h.onAssists(as); }), "frena una ruota quando l'auto sbanda"),
        row("Controsterzo assistito", slider(() => as.counterSteer, (v) => { as.counterSteer = v; h.onAssists(as); }, 0, 1, 0.1), "aiuta a riprendere le derapate"),
        row("Trazione", select([["serie", "Come di serie"], ["fwd", "Anteriore"], ["rwd", "Posteriore"], ["awd", "Integrale"]], () => st.drive, (v) => { st.drive = v; h.onSetup(st); })),
        row("Ripartizione della frenata", slider(() => st.brakeBias, (v) => { st.brakeBias = v; h.onSetup(st); }, 0, 1, 0.1), "più davanti ↔ più dietro (in mezzo: di serie)"),
        row("Rapporti del cambio", slider(() => st.gears, (v) => { st.gears = v; h.onSetup(st); }, 0, 1, 0.1), "corti: più spunto ↔ lunghi: più velocità"),
        row("Carico nel vano", slider(() => st.cargo, (v) => { st.cargo = v; h.onSetup(st); }, 0, 1, 0.1), "conta sui mezzi col vano di carico: più peso, frena e gira più piano")
      );
      const c = S.controls;
      const tiltBox = el("input", { type: "checkbox", checked: c.tilt, on: { change: (e) => setTilt(e.target.checked, e.target) } });
      card.append(
        el("h3", { text: t("Comandi") }),
        row("Sterza inclinando il telefono", tiltBox, "come un volante; da provare tenendo il telefono di traverso"),
        row("Sensibilità dell'inclinazione", slider(() => c.tiltSens, (v) => { c.tiltSens = v; }, 0, 1, 0.1)),
        el("div", { class: "menu-main" }, [el("button", { type: "button", text: t("Scegli i tasti"), on: { click: () => go("tasti") } })])
      );
      const w = S.world;
      card.append(
        el("h3", { text: t("Mondo") }),
        row("Ora del giorno", select([["reale", "Ora reale (orologio del computer)"], ["scelta", "Scelta qui sotto"], ["ciclo", "Ciclo veloce (un giorno in 24 min)"]], () => w.timeMode, (v) => { w.timeMode = v; h.onWorld(w); })),
        row("Ora scelta", slider(() => w.hour, (v) => { w.hour = v; h.onWorld(w); }, 0, 23.5, 0.5)),
        row("Meteo", select([["sereno", "Sereno"], ["pioggia", "Pioggia"], ["neve", "Neve"], ["nebbia", "Nebbia"], ["variabile", "Variabile"]], () => w.weather, (v) => { w.weather = v; h.onWorld(w); })),
        row("Traffico", slider(() => w.traffic, (v) => { w.traffic = v; h.onWorld(w); }, 0, 1, 0.1)),
        row("Pedoni e ciclisti", slider(() => w.pedestrians, (v) => { w.pedestrians = v; h.onWorld(w); }, 0, 1, 0.1)),
        row("Polizia", toggle(() => w.police, (v) => { w.police = v; h.onWorld(w); })),
        row("Difficoltà della polizia", select([["facile", "Facile"], ["normale", "Normale"], ["difficile", "Difficile"]], () => w.policeLevel, (v) => { w.policeLevel = v; h.onWorld(w); })),
        row("Benzina", toggle(() => w.fuel, (v) => { w.fuel = v; h.onWorld(w); }), "si consuma e si fa il pieno ai distributori verdi"),
        row("Danni", select([["leggeri", "Leggeri (niente forature)"], ["realistici", "Realistici"]], () => w.damage, (v) => { w.damage = v; h.onWorld(w); }), "leggeri: l'auto si rovina più piano e le gomme non si forano"),
        row("Riparti da dove eri", toggle(() => S.resume, (v) => { S.resume = v; }), "alla riapertura, posizione e missione salvate"),
        el("div", { class: "menu-main" }, [el("button", { type: "button", text: t("Parti dalla mia posizione"), on: { click: () => h.startHere && h.startHere() } })])
      );
      const hd = S.hud;
      const onHud = () => { applyBody(); h.onHud(hd); };
      card.append(
        el("h3", { text: t("Schermo") }),
        row("Lingua", select(window.I18n ? window.I18n.CHOICES : [["auto", "Automatica"]], () => S.lang, (v) => {
          S.lang = v;
          if (window.I18n) { window.I18n.setLang(v); window.I18n.applyStatic(); }
          root.setAttribute("aria-label", t("Menu del gioco"));
          h.onHud(hd);
          setTimeout(render, 0);
        }), "menu e messaggi principali"),
        row("Velocità in", select([["kmh", "km/h"], ["mph", "mph (miglia orarie)"]], () => hd.units, (v) => { hd.units = v; onHud(); })),
        row("Tachimetro", select([["digitale", "Numero"], ["analogico", "Quadrante con contagiri"]], () => hd.speedo, (v) => { hd.speedo = v; onHud(); })),
        row("Bussola", toggle(() => hd.compass, (v) => { hd.compass = v; onHud(); })),
        row("Minimappa", toggle(() => hd.minimap, (v) => { hd.minimap = v; onHud(); })),
        row("Minimappa col nord in alto", toggle(() => hd.minimapNorth, (v) => { hd.minimapNorth = v; onHud(); }), "spento: gira con l'auto"),
        row("Grandezza della minimappa", select([["piccola", "Piccola"], ["normale", "Normale"], ["grande", "Grande"]], () => hd.minimapSize, (v) => { hd.minimapSize = v; onHud(); })),
        row("Angolo della derapata", toggle(() => hd.driftMeter, (v) => { hd.driftMeter = v; onHud(); }), "in alto, mentre l'auto scivola di lato"),
        row("Velocità degli urti", toggle(() => hd.impactMsg, (v) => { hd.impactMsg = v; onHud(); }), "dopo un urto forte"),
        // la voce è un'impostazione del navigatore (nav.js): qui solo se la espone
        window.Nav && typeof window.Nav.setVoice === "function" && typeof window.Nav.getVoice === "function"
          ? row("Voce del navigatore", toggle(() => !!window.Nav.getVoice(), (v) => window.Nav.setVoice(v)), "legge le svolte del percorso GPS")
          : null,
        row("Effetti sullo schermo", toggle(() => hd.screenFx, (v) => { hd.screenFx = v; onHud(); }), "gocce, riflesso del sole, colore dell'ora"),
        row("Telecamera: ritardo", slider(() => hd.camLag, (v) => { hd.camLag = v; onHud(); }, 0, 1, 0.1), "terza persona: 0 incollata all'auto, 1 morbida in derapata"),
        row("Telecamera: inclinazione", slider(() => hd.thirdPitch, (v) => { hd.thirdPitch = v; onHud(); }, 45, 80, 1), "terza persona, in gradi"),
        row("Vista dall'alto: inclinazione", slider(() => hd.topPitch, (v) => { hd.topPitch = v; onHud(); }, 0, 70, 1), "in gradi; 0 = dritta dall'alto"),
        row("Meno movimento", toggle(() => hd.reduceMotion, (v) => { hd.reduceMotion = v; onHud(); }), "niente linee di velocità, campo visivo fisso, telecamera più ferma"),
        row("Contrasto alto", toggle(() => hd.highContrast, (v) => { hd.highContrast = v; onHud(); }), "testi e pannelli più netti"),
        row("Testo più grande", toggle(() => hd.bigText, (v) => { hd.bigText = v; onHud(); }), "menu e scritte a schermo"),
        row("Strade nuove in minimappa", toggle(() => hd.newRoads, (v) => { hd.newRoads = v; onHud(); }), "in giallo quelle mai percorse"),
        row("Suggerimenti dei comandi", toggle(() => hd.hints, (v) => { hd.hints = v; onHud(); }), "in basso, spariscono dopo 25 s di guida")
      );
      const gr = S.graphics;
      card.append(
        el("h3", { text: t("Prestazioni") }),
        row("Qualità grafica", select([["bassa", "Bassa"], ["media", "Media"], ["alta", "Alta"]], () => gr.quality, (v) => { gr.quality = v; if (h.onGraphics) h.onGraphics(gr); }), "bassa: per computer e telefoni meno potenti"),
        row("Mostra FPS", toggle(() => hd.fps, (v) => { hd.fps = v; onHud(); }), "fotogrammi al secondo, in alto a sinistra"),
        el("div", { class: "menu-main" }, [el("button", { type: "button", text: t("Registro degli errori"), on: { click: () => go("registro") } })])
      );
      card.append(el("button", { type: "button", class: "menu-danger", text: t("Ripristina le impostazioni"), on: { click: () => {
        if (window.confirm(t("Rimettere tutte le impostazioni come all'inizio? Garage e assetto compresi; carriera e statistiche restano."))) {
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
              ["Questa partita: velocità massima", fmtSpeed(window.TinySession.topSpeedKmh)],
              ["Questa partita: media", window.TinySession.driveTimeS > 5 ? fmtSpeed((window.TinySession.distanceM / window.TinySession.driveTimeS) * 3.6) : "—"],
            ]
          : []),
        ["Strada percorsa", fmtDistance(st.distanceM)],
        ["Tempo alla guida", fmtTime(st.driveTimeS)],
        ["Velocità massima", fmtSpeed(st.topSpeedKmh)],
        ["Urti", String(st.crashes)],
        ["Derapate", String(st.drifts)],
        ["Derapata più lunga", `${dec(st.bestDriftS, 1)} s`],
        ["Sorpassi al pelo", String(st.nearMisses || 0)],
        ["Combo migliore", st.bestCombo ? t("{n} punti", { n: Math.round(st.bestCombo) }) : "—"],
        ["Percorsi GPS completati", String(st.routes)],
        ["Consegne", String(st.deliveries)],
        ["Corse in taxi", String(st.taxiRides)],
        ["Fughe riuscite", String(st.escapes)],
        ["Inseguimenti vinti", String(st.arrests)],
        ["Parcheggio migliore", st.bestParkingS ? `${dec(st.bestParkingS, 1)} s` : "—"],
        ["Missioni riuscite / fallite", `${st.missionsOk || 0} / ${st.missionsKo || 0}`],
        ["Soldi del gioco adesso", window.Career ? `${Math.round(window.Career.money)} €` : "—"],
        ["Cartoline", window.Career ? String(Object.keys(window.Career.data.postcards).length) : "—"],
        ["Giro migliore nei circuiti", st.bestLapS ? `${Math.floor(st.bestLapS / 60)}:${String(Math.floor(st.bestLapS % 60)).padStart(2, "0")}` : "—"],
      ];
      card.append(el("dl", { class: "menu-stats" }, items.flatMap(([k, v]) => [el("dt", { text: t(k) }), el("dd", { text: v })])));
      card.append(...mapboxSection());
      card.append(el("button", { type: "button", class: "menu-danger", text: t("Azzera le statistiche"), on: { click: () => {
        if (window.confirm(t("Azzerare tutte le statistiche? Non si possono recuperare."))) { window.GameSettings.resetStats(); render(); }
      } } }));
    }

    // Richieste a Mapbox in questa partita (per restare nella quota gratuita).
    function mapboxSection() {
      const MT = window.MapboxTraffic;
      const MR = window.MapboxRequests;
      const rows = [];
      if (MR) rows.push(["Percorsi e ricerche chiesti dal gioco", String(MR.count || 0)]);
      if (MT) {
        rows.push(["Richieste viste dal browser", String(MT.total)]);
        const names = { tessere: "tessere della mappa", stile: "stile", caratteri: "caratteri", immagini: "immagini", percorsi: "percorsi", ricerca: "ricerca", eventi: "statistiche di Mapbox", altro: "altro" };
        for (const [k, n] of Object.entries(MT.byType).sort((x, y) => y[1] - x[1])) rows.push([`· ${t(names[k] || k)}`, String(n)]);
      }
      if (!rows.length) return [];
      return [
        el("h3", { text: t("Richieste a Mapbox (questa partita)") }),
        el("dl", { class: "menu-stats" }, rows.flatMap(([k, v]) => [el("dt", { text: t(k) }), el("dd", { text: v })])),
        el("p", { class: "menu-note", text: t("Conteggio del browser dall'apertura della pagina; comprende le risposte prese dalla cache. Quanto conta per la quota lo dice il pannello del proprio account Mapbox.") }),
      ];
    }

    function renderMissions() {
      card.append(header("Missioni", true));
      const list = h.missions();
      const wrap = el("div", { class: "menu-main" });
      for (const m of list) {
        wrap.append(el("button", { type: "button", on: { click: () => { started = true; close(); h.onMission(m.id); } } }, [
          el("strong", { text: t(m.name) }), el("small", { text: t(m.description) }),
        ]));
      }
      card.append(wrap, el("p", { class: "menu-note", text: t("Le missioni partono dal punto in cui si trova l'auto.") }));
    }

    function renderCommands() {
      card.append(header("Comandi", true));
      card.append(el("dl", { class: "menu-keys" }, COMMANDS.flatMap(([k, v, acts]) => [el("dt", { text: keysText(k, acts) }), el("dd", { text: t(v) })])));
      card.append(el("p", { class: "menu-note", text: t("Con un volante o un joystick collegato si guida anche con quello; sul telefono compaiono i comandi sullo schermo.") }));
      card.append(el("div", { class: "menu-main" }, [el("button", { type: "button", text: t("Scegli i tasti"), on: { click: () => go("tasti") } })]));
      const legend = [["#c8161b", "la tua auto"], ["#ffc400", "obiettivo della missione"], ["#19a974", "distributore"], ["#f06a14", "carrozzeria (vernice e riparazioni)"], ["#8a4fd0", "nascondiglio"], ["#ffffff", "ospedale; partenza delle zone di velocità"], ["#b36bff", "cartolina da prendere"], ["#f5b400", "strade mai percorse"], ["#1f4fbf", "polizia (lampeggia)"]];
      card.append(el("h3", { text: t("Colori della minimappa") }), el("div", { class: "menu-legend" }, legend.flatMap(([c, tx]) => [el("i", { style: `background:${c}` }), el("span", { text: t(tx) })])));
    }

    // --- Tasti riassegnabili ----------------------------------------------------
    function stopListening() {
      listening = null;
    }

    function renderKeys() {
      const K = window.KeyMap;
      card.append(header("Tasti", true));
      if (!K) {
        card.append(el("p", { class: "menu-note", text: t("Non disponibile.") }));
        return;
      }
      card.append(el("p", { class: "menu-note", text: t("Clicca un tasto e poi premi quello nuovo. Esc annulla. P, Esc, Invio, Maiuscole, i numeri, O e U restano fissi.") }));
      const list = el("div", { class: "keys-list" });
      for (const act of K.ACTIONS) {
        const codes = K.codes(act.id);
        const slots = [];
        for (let i = 0; i < 2; i++) {
          const c = codes[i];
          const wait = listening && listening.action === act.id && listening.index === i;
          slots.push(el("button", {
            type: "button", class: `keys-slot${wait ? " wait" : ""}`,
            "aria-label": t("{azione}: tasto {n}", { azione: t(act.label), n: i + 1 }),
            text: wait ? t("premi un tasto…") : c ? t(K.label(c)) : "—",
            on: { click: () => { listening = { action: act.id, index: i }; render(); const b = card.querySelector(".keys-slot.wait"); if (b) b.focus(); } },
          }));
        }
        list.append(el("div", { class: `keys-row${K.isCustom(act.id) ? " custom" : ""}` }, [el("span", { text: t(act.label) }), ...slots]));
      }
      card.append(list);
      const msg = el("p", { class: "menu-note keys-msg", "aria-live": "polite", text: lastKeyMsg });
      lastKeyMsg = "";
      card.append(msg);
      card.append(el("button", { type: "button", class: "menu-danger", text: t("Rimetti i tasti di serie"), on: { click: () => { K.reset(); window.GameSettings.save(); render(); } } }));
    }
    let lastKeyMsg = "";

    // Il tasto nuovo si prende prima di tutti gli altri ascoltatori.
    window.addEventListener(
      "keydown",
      (e) => {
        if (!listening || root.hidden || panel !== "tasti") return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const K = window.KeyMap;
        if (e.code === "Escape") {
          listening = null;
          render();
          return;
        }
        if (K.isReserved(e.code)) {
          lastKeyMsg = t("Il tasto {k} resta fisso: scegline un altro.", { k: t(K.label(e.code)) });
          render();
          return;
        }
        const r = K.assign(listening.action, listening.index, e.code);
        window.GameSettings.save();
        if (r && r.takenFrom) {
          const other = K.ACTIONS.find((x) => x.id === r.takenFrom);
          lastKeyMsg = t("{k} tolto da «{azione}».", { k: t(K.label(e.code)), azione: other ? t(other.label) : r.takenFrom });
        }
        listening = null;
        uiSound("toggle");
        render();
      },
      true
    );

    // --- Registro degli errori ---------------------------------------------------
    function renderErrors() {
      const L = window.ErrorLog;
      card.append(header("Registro degli errori", true));
      if (!L || !L.list.length) {
        card.append(el("p", { class: "menu-note", text: t("Nessun errore in questa partita.") }));
        return;
      }
      card.append(el("p", { class: "menu-note", text: t("Errori di questa partita, dal più vecchio. Si possono copiare e mandare a chi cura il gioco.") }));
      const ta = el("textarea", { class: "errors-text", readonly: true, rows: 10, "aria-label": t("Registro degli errori") });
      ta.value = L.text();
      card.append(ta);
      const status = el("span", { class: "menu-note", "aria-live": "polite" });
      card.append(el("div", { class: "menu-main" }, [
        el("button", { type: "button", text: t("Copia"), on: { click: () => {
          const done = () => { status.textContent = t("Copiato."); };
          const fallback = () => { ta.focus(); ta.select(); try { document.execCommand("copy"); done(); } catch (e) { status.textContent = t("Selezionato: copia con Cmd/Ctrl + C."); } };
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(done, fallback);
          else fallback();
        } } }),
        el("button", { type: "button", text: t("Svuota"), on: { click: () => { L.clear(); render(); } } }),
        status,
      ]));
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
      else if (panel === "tasti") renderKeys();
      else if (panel === "registro") renderErrors();
      else renderHome();
    }

    // suoni leggeri: clic sui pulsanti, scatto sulle caselle
    root.addEventListener("click", (e) => {
      const b = e.target.closest && e.target.closest("button");
      if (b && !b.disabled) uiSound(b.dataset.sound || "click");
    });
    root.addEventListener("change", (e) => {
      if (e.target.type === "checkbox" || e.target.tagName === "SELECT") uiSound("toggle");
    });

    root.addEventListener("keydown", (e) => e.stopPropagation()); // nel menu i tasti non guidano
    root.addEventListener("keyup", (e) => e.stopPropagation());
    root.addEventListener("keydown", (e) => {
      if (e.key === "Escape" || e.key === "p" || e.key === "P") {
        if ((e.target.tagName === "INPUT" && e.target.type === "text") || e.target.tagName === "TEXTAREA") {
          if (e.key !== "Escape") return;
        }
        e.preventDefault();
        if (panel !== "home") {
          uiSound("back");
          go("home");
        } else if (started) {
          close();
          h.onPlay();
        }
      }
    });
    // la scritta del pulsante cambia anche uscendo con Esc dal browser
    document.addEventListener("fullscreenchange", () => { if (!root.hidden && panel === "home") render(); });
    document.addEventListener("webkitfullscreenchange", () => { if (!root.hidden && panel === "home") render(); });

    return {
      open,
      close,
      render,
      get isOpen() {
        return !root.hidden;
      },
      get started() {
        return started;
      },
    };
  }

  window.GameUI = { create };
  window.TinyUI = { toggleFullscreen, isFullscreen, fullscreenSupported, applyBody };
})();
