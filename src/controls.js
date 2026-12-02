// ============================================================================
// ALTRI COMANDI — joystick e volanti (Gamepad API del browser, mappatura
// "standard") e comandi sullo schermo per telefono e tablet.
// Joystick: levetta sinistra sterza, grilletto destro gas, sinistro freno e
// retro, A freno a mano, B clacson, X visuale, Y scendi/sali, dorsali marce
// (manuale), Select mappa, Start pausa, levetta destra premuta riavvolge.
// Qui ci sono anche i tasti riassegnabili (window.KeyMap) e lo sterzo
// inclinando il telefono (opzione "controls.tilt" nelle impostazioni).
// ============================================================================

(function () {
  // --- Tasti riassegnabili ------------------------------------------------------
  // Il gioco ragiona sempre coi tasti di serie (e.code). KeyMap.translate()
  // trasforma il tasto premuto in quello di serie dell'azione scelta; un tasto di
  // serie spostato su un'altra azione non fa più nulla ("").
  const ACTIONS = [
    { id: "accelera", label: "Accelera", defaults: ["KeyW", "ArrowUp"] },
    { id: "freno", label: "Freno e retromarcia", defaults: ["KeyS", "ArrowDown"] },
    { id: "sinistra", label: "Sterza a sinistra", defaults: ["KeyA", "ArrowLeft"] },
    { id: "destra", label: "Sterza a destra", defaults: ["KeyD", "ArrowRight"] },
    { id: "frenoMano", label: "Freno a mano", defaults: ["Space"] },
    { id: "clacson", label: "Clacson", defaults: ["KeyH"] },
    { id: "visuale", label: "Cambia visuale", defaults: ["KeyC"] },
    { id: "guardaDietro", label: "Guarda indietro", defaults: ["KeyY"] },
    { id: "mappa", label: "Mappa", defaults: ["KeyM"] },
    { id: "cambio", label: "Cambio automatico / manuale", defaults: ["KeyG"] },
    { id: "marciaSu", label: "Marcia su", defaults: ["KeyX"] },
    { id: "marciaGiu", label: "Marcia giù", defaults: ["KeyZ"] },
    { id: "frecciaSx", label: "Freccia a sinistra", defaults: ["KeyQ"] },
    { id: "frecciaDx", label: "Freccia a destra", defaults: ["KeyE"] },
    { id: "regolatore", label: "Regolatore di velocità", defaults: ["KeyL"] },
    { id: "fari", label: "Fari", defaults: ["KeyJ"] },
    { id: "motore", label: "Motore acceso / spento", defaults: ["KeyI"] },
    { id: "ripara", label: "Ripara e rimetti in strada", defaults: ["KeyR"] },
    { id: "riavvolgi", label: "Riavvolgi 5 secondi", defaults: ["KeyB"] },
    { id: "scendi", label: "Scendi / sali", defaults: ["KeyV"] },
    { id: "foto", label: "Modalità foto", defaults: ["KeyK"] },
    { id: "telemetria", label: "Telemetria", defaults: ["KeyT"] },
    { id: "audio", label: "Audio sì / no", defaults: ["KeyN"] },
    { id: "radio", label: "Radio", defaults: ["Semicolon"] },
    { id: "schermoIntero", label: "Schermo intero", defaults: ["Quote"] },
  ];
  // tasti che restano fissi (pausa, menu, a piedi, regolatore)
  const RESERVED = new Set([
    "Escape", "KeyP", "Enter", "NumpadEnter", "Tab", "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight",
    "AltLeft", "AltRight", "MetaLeft", "MetaRight", "CapsLock", "KeyO", "KeyU", "KeyF", "Equal", "Minus",
    "NumpadAdd", "NumpadSubtract", "Comma", "Period", "Backspace", "ContextMenu",
  ]);
  for (let i = 0; i <= 9; i++) RESERVED.add(`Digit${i}`);
  for (let i = 1; i <= 24; i++) RESERVED.add(`F${i}`);

  const NAMES = {
    Space: "Spazio", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Semicolon: "; (ò)", Quote: "' (à)",
    BracketLeft: "[ (è)", BracketRight: "] (+)", Backslash: "\\ (ù)", Backquote: "` (\\)", Slash: "/ (-)", IntlBackslash: "< >",
    Home: "Inizio", End: "Fine", PageUp: "Pag ↑", PageDown: "Pag ↓", Insert: "Ins", Delete: "Canc",
  };
  // nomi dei tasti secondo la tastiera vera, dove il browser li dà
  let layoutMap = null;
  try {
    if (typeof navigator !== "undefined" && navigator.keyboard && navigator.keyboard.getLayoutMap) {
      navigator.keyboard.getLayoutMap().then((m) => (layoutMap = m), () => {});
    }
  } catch (e) {}

  function settingsKeys() {
    const GS = typeof window !== "undefined" && window.GameSettings;
    if (!GS) return (KeyMap._mem = KeyMap._mem || []);
    if (!Array.isArray(GS.settings.controls.keys)) GS.settings.controls.keys = [];
    return GS.settings.controls.keys;
  }

  let cacheSrc = null;
  let cacheJson = "";
  let rev = null; // tasto premuto -> tasto di serie
  let disabled = null; // tasti di serie spostati altrove

  function codesOf(id) {
    const a = ACTIONS.find((x) => x.id === id);
    if (!a) return [];
    const e = settingsKeys().find((x) => x[0] === id);
    return e ? e.slice(1).filter(Boolean) : a.defaults.slice();
  }

  function rebuild() {
    const src = settingsKeys();
    const js = JSON.stringify(src);
    if (rev && src === cacheSrc && js === cacheJson) return;
    cacheSrc = src;
    cacheJson = js;
    rev = new Map();
    for (const a of ACTIONS) {
      const eff = codesOf(a.id);
      eff.forEach((c, i) => {
        if (!rev.has(c)) rev.set(c, a.defaults[Math.min(i, a.defaults.length - 1)]);
      });
    }
    disabled = new Set();
    for (const a of ACTIONS) for (const c of a.defaults) if (!rev.has(c)) disabled.add(c);
  }

  const KeyMap = {
    ACTIONS,
    RESERVED,
    // tasto premuto -> tasto di serie ("" = non fa nulla; gli altri passano)
    translate(code) {
      rebuild();
      if (rev.has(code)) return rev.get(code);
      if (disabled.has(code)) return "";
      return code;
    },
    // Evento con il tasto tradotto, da usare al posto di quello del browser.
    // null se il tasto non deve fare nulla. Nei campi di testo non traduce.
    wrap(ev) {
      const tg = ev.target;
      const typing = tg && (tg.tagName === "INPUT" || tg.tagName === "TEXTAREA" || tg.isContentEditable);
      const code = typing ? ev.code : KeyMap.translate(ev.code);
      if (!code) return null;
      if (code === ev.code) return ev;
      return {
        code, key: ev.key, type: ev.type, repeat: ev.repeat, target: ev.target,
        shiftKey: ev.shiftKey, ctrlKey: ev.ctrlKey, altKey: ev.altKey, metaKey: ev.metaKey,
        original: ev,
        preventDefault() { ev.preventDefault(); },
        stopPropagation() { ev.stopPropagation(); },
      };
    },
    codes: codesOf,
    isCustom(id) {
      return settingsKeys().some((x) => x[0] === id);
    },
    isReserved(code) {
      return RESERVED.has(code);
    },
    // Mette il tasto all'azione (posto 0 o 1). Se lo usava un'altra azione,
    // glielo toglie e lo dice ({ takenFrom }).
    assign(id, index, code) {
      const list = settingsKeys();
      let takenFrom = null;
      for (const a of ACTIONS) {
        if (a.id === id) continue;
        const cur = codesOf(a.id);
        if (cur.includes(code)) {
          takenFrom = a.id;
          KeyMap._set(a.id, cur.filter((c) => c !== code));
        }
      }
      // il posto scelto prende il tasto nuovo (sostituisce quello di prima)
      const mine = codesOf(id).slice(0, 2);
      if (index < mine.length) mine[index] = code;
      else mine.push(code);
      KeyMap._set(id, mine.filter((c, k) => c && mine.indexOf(c) === k));
      rev = null;
      return { takenFrom, list };
    },
    _set(id, codes) {
      const list = settingsKeys();
      const a = ACTIONS.find((x) => x.id === id);
      const i = list.findIndex((x) => x[0] === id);
      const same = a && codes.length === a.defaults.length && codes.every((c, k) => c === a.defaults[k]);
      if (same) {
        if (i >= 0) list.splice(i, 1);
      } else if (i >= 0) list[i] = [id, ...codes];
      else list.push([id, ...codes]);
      rev = null;
    },
    reset() {
      settingsKeys().length = 0;
      rev = null;
    },
    label(code) {
      if (!code) return "—";
      if (code === "Space" || /^Arrow/.test(code)) return NAMES[code];
      if (layoutMap && layoutMap.get && layoutMap.get(code)) return layoutMap.get(code).toUpperCase();
      if (NAMES[code]) return NAMES[code];
      if (/^Key[A-Z]$/.test(code)) return code.slice(3);
      if (/^Digit\d$/.test(code)) return code.slice(5);
      if (/^Numpad/.test(code)) return `Tast. num. ${code.slice(6)}`;
      return code;
    },
  };
  if (typeof window !== "undefined") window.KeyMap = KeyMap;

  // --- Sterzo inclinando il telefono --------------------------------------------
  // Telefono di traverso (come un volante): conta "beta"; in verticale "gamma".
  // Restituisce -1..1. Non provato su tutti i telefoni: va verificato sul posto.
  function tiltSteer(beta, gamma, screenAngle, sens) {
    const ang = ((Math.round(screenAngle / 90) * 90) % 360 + 360) % 360;
    let deg;
    if (ang === 90) deg = beta;
    else if (ang === 270) deg = -beta;
    else if (ang === 180) deg = -gamma;
    else deg = gamma;
    if (!Number.isFinite(deg)) return 0;
    const full = 32 - 20 * Math.max(0, Math.min(1, sens)); // gradi per sterzare tutto
    const dead = 2.5;
    const a = Math.abs(deg);
    if (a < dead) return 0;
    return Math.sign(deg) * Math.min(1, (a - dead) / (full - dead));
  }
  KeyMap.tiltSteer = tiltSteer;

  function create(actions) {
    const pad = { steer: 0, throttle: 0, brake: 0, handbrake: false, active: false };
    const tilt = { steer: 0, at: 0 };
    window.addEventListener("deviceorientation", (e) => {
      const S = window.GameSettings && window.GameSettings.settings;
      if (!S || !S.controls.tilt) return;
      const so = window.screen && window.screen.orientation;
      const angle = so && typeof so.angle === "number" ? so.angle : typeof window.orientation === "number" ? window.orientation : 0;
      tilt.steer = tiltSteer(e.beta, e.gamma, angle, S.controls.tiltSens);
      tilt.at = performance.now();
    });
    const touch = { left: false, right: false, gas: false, brake: false, handbrake: false };
    const prevButtons = [];

    function pressed(gp, i) {
      const b = gp.buttons[i];
      return !!b && (b.pressed || b.value > 0.5);
    }

    function pollGamepad() {
      const list = navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = Array.from(list || []).find((g) => g && g.connected);
      if (!gp) {
        pad.active = false;
        return;
      }
      const x = gp.axes[0] || 0;
      pad.steer = Math.abs(x) < 0.12 ? 0 : x; // zona morta al centro
      const rt = gp.buttons[7] ? gp.buttons[7].value : 0;
      const lt = gp.buttons[6] ? gp.buttons[6].value : 0;
      pad.throttle = rt;
      pad.brake = lt;
      pad.handbrake = pressed(gp, 0);
      // levetta destra (asse 2): sguardo attorno all'auto in terza persona
      const lx = gp.axes[2] || 0;
      pad.look = Math.abs(lx) < 0.15 ? 0 : lx;
      pad.active = Math.abs(pad.steer) > 0 || rt > 0.05 || lt > 0.05 || pad.handbrake;
      // pulsanti: azione solo quando si premono (non tenendoli giù)
      const edge = (i, fn) => {
        const now = pressed(gp, i);
        if (now && !prevButtons[i]) fn();
        prevButtons[i] = now;
      };
      edge(1, () => actions.horn(true));
      if (!pressed(gp, 1) && prevButtons.hornWas) actions.horn(false);
      prevButtons.hornWas = pressed(gp, 1);
      edge(2, actions.nextView);
      edge(3, actions.foot);
      edge(11, actions.rewind);
      edge(4, actions.shiftDown);
      edge(5, actions.shiftUp);
      edge(8, actions.map);
      edge(9, actions.pause);
    }

    // --- Comandi sullo schermo ---
    const wrap = document.getElementById("touch-controls");
    function bindHold(id, key) {
      const el = document.getElementById(id);
      if (!el) return;
      const on = (e) => {
        e.preventDefault();
        touch[key] = true;
        el.classList.add("on");
        actions.gesture();
      };
      const off = (e) => {
        e.preventDefault();
        touch[key] = false;
        el.classList.remove("on");
      };
      el.addEventListener("pointerdown", on);
      el.addEventListener("pointerup", off);
      el.addEventListener("pointercancel", off);
      el.addEventListener("pointerleave", off);
    }
    function bindTap(id, fn) {
      const el = document.getElementById(id);
      if (el) el.addEventListener("click", (e) => {
        e.preventDefault();
        actions.gesture();
        fn();
      });
    }
    bindHold("tc-left", "left");
    bindHold("tc-right", "right");
    bindHold("tc-gas", "gas");
    bindHold("tc-brake", "brake");
    bindHold("tc-hand", "handbrake");
    bindTap("tc-view", actions.nextView);
    bindTap("tc-map", actions.map);
    bindTap("tc-pause", actions.pause);
    bindTap("tc-foot", actions.foot);
    bindTap("tc-rewind", actions.rewind);

    // Si mostrano su schermi touch (e al primo tocco sullo schermo).
    const coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    function showTouch() {
      document.body.classList.add("touch");
    }
    if (coarse) showTouch();
    window.addEventListener("touchstart", showTouch, { once: true, passive: true });

    return {
      // Unisce tastiera, joystick e tocco nello stesso comando.
      merge(input, carForward) {
        pollGamepad();
        const out = Object.assign({}, input);
        if (pad.active) {
          if (Math.abs(pad.steer) > Math.abs(out.steer)) out.steer = pad.steer;
          if (pad.throttle > out.throttle) out.throttle = pad.throttle;
          if (pad.brake > 0.05) {
            if (carForward > 0.5) out.brake = Math.max(out.brake, pad.brake);
            else out.throttle = -0.6 * pad.brake;
          }
          out.handbrake = out.handbrake || pad.handbrake;
        }
        // telefono inclinato: sterza se nessun altro comando sterza già
        const S = window.GameSettings && window.GameSettings.settings;
        if (S && S.controls.tilt && performance.now() - tilt.at < 500 && Math.abs(out.steer) < 0.05) out.steer = tilt.steer;
        if (touch.left || touch.right) out.steer = (touch.right ? 1 : 0) - (touch.left ? 1 : 0);
        if (touch.gas) out.throttle = 1;
        if (touch.brake) {
          if (carForward > 0.5) out.brake = 1;
          else out.throttle = -0.6;
        }
        if (touch.handbrake) out.handbrake = true;
        return out;
      },
      // -1..1: levetta destra, per girare la telecamera attorno all'auto
      look() {
        return pad.look || 0;
      },
      get padConnected() {
        return pad.active;
      },
      // Vibrazione del joystick (urti, cordoli): strength 0..1, ms durata.
      // Solo se il joystick la supporta (vibrationActuator del browser).
      rumble(strength, ms) {
        const list = navigator.getGamepads ? navigator.getGamepads() : [];
        const gp = Array.from(list || []).find((g) => g && g.connected);
        const act = gp && gp.vibrationActuator;
        if (!act || typeof act.playEffect !== "function") return;
        const k = Math.max(0, Math.min(1, strength));
        act.playEffect("dual-rumble", { duration: ms || 150, strongMagnitude: k, weakMagnitude: Math.min(1, k * 1.3) }).catch(() => {});
      },
      shown: () => !!wrap && document.body.classList.contains("touch"),
    };
  }

  window.ExtraControls = { create };
})();
