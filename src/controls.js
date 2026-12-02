// ============================================================================
// ALTRI COMANDI — joystick e volanti (Gamepad API del browser, mappatura
// "standard") e comandi sullo schermo per telefono e tablet.
// Joystick: levetta sinistra sterza, grilletto destro gas, sinistro freno e
// retro, A freno a mano, B clacson, X visuale, Y scendi/sali, dorsali marce
// (manuale), Select mappa, Start pausa, levetta destra premuta riavvolge.
// ============================================================================

(function () {
  function create(actions) {
    const pad = { steer: 0, throttle: 0, brake: 0, handbrake: false, active: false };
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
