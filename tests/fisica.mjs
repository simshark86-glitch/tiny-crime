// ============================================================================
// PROVE AUTOMATICHE DELLA FISICA — si lancia con `node tests/fisica.mjs`.
// Carica src/physics.js e src/cars.js senza browser e controlla, per ogni
// mezzo del garage, che i numeri restino dentro le soglie: 0-100, velocità
// massima, frenata da 100, curva a velocità costante, freno a mano, niente
// valori non numerici (NaN) con comandi a caso, niente ribaltamenti nelle
// manovre normali; poi le novità 1.1 (nitro, controllo di stabilità,
// trazione, ripartizione della frenata, rapporti, carico, rimorchio, salti).
// Esce con codice 1 se una prova non passa.
//
// Opzioni: `--misura` stampa solo i numeri (senza controlli);
//          `--src <cartella>` usa un'altra cartella con physics.js e cars.js.
// ============================================================================

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const onlyMeasure = args.includes("--misura");
const srcArg = args.indexOf("--src");
const SRC = srcArg >= 0 ? path.resolve(args[srcArg + 1]) : path.join(here, "..", "src");

// --- Caricamento dei file del gioco in un contesto con `window` ------------
const ctx = { console, Math, Number, Object, Array, Date, JSON, Infinity, NaN, isFinite };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ["physics.js", "cars.js"]) {
  vm.runInContext(fs.readFileSync(path.join(SRC, f), "utf8"), ctx, { filename: f });
}
const CarPhysics = ctx.window.CarPhysics;
const { applyCarPhysics } = ctx.window.CarModels;
const MODELS = ["utilitaria", "sportiva", "furgone", "fuoristrada", "moto"];
const CARS = ["utilitaria", "sportiva", "furgone", "fuoristrada"];
const DT = 1 / 120; // passo fisso del gioco (game.js: FIXED_DT)

// Numeri casuali ripetibili: le prove danno sempre lo stesso risultato.
let seed = 12345;
function rnd() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}
ctx.Math = Object.create(Math);
ctx.Math.random = rnd;
Math.random = rnd;

function newCar(model, extra) {
  const c = new CarPhysics(0, 0, 0);
  applyCarPhysics(c, model);
  if (extra) extra(c);
  return c;
}
function input(o) {
  return Object.assign({ throttle: 0, brake: 0, steer: 0, handbrake: false }, o || {});
}
function finiteCar(c) {
  for (const k of ["x", "y", "theta", "u", "v", "r", "rpm", "steer", "roll", "heave", "ax", "ay"]) {
    if (!Number.isFinite(c[k])) return k;
  }
  if (c.trailer && c.trailer.attached) {
    for (const k of ["x", "y", "theta"]) if (!Number.isFinite(c.trailer[k])) return "trailer." + k;
  }
  return null;
}

// --- Misure ----------------------------------------------------------------
// 0-100 km/h da fermi, gas a fondo (s)
function zeroTo100(model, extra, inp) {
  const c = newCar(model, extra);
  for (let i = 0; i < 120 * 40; i++) {
    c.step(DT, input(Object.assign({ throttle: 1 }, inp || {})));
    if (c.speedKmh >= 100) return (i + 1) * DT;
  }
  return Infinity;
}
// velocità massima dopo 150 s di gas a fondo (km/h)
function vmax(model, extra) {
  const c = newCar(model, extra);
  let best = 0;
  for (let i = 0; i < 120 * 150; i++) {
    c.step(DT, input({ throttle: 1 }));
    best = Math.max(best, c.speedKmh);
  }
  return best;
}
// frenata da 100 km/h a 0 (m), arrivandoci accelerando
function brake100(model, extra) {
  const c = newCar(model, extra);
  for (let i = 0; i < 120 * 40 && c.speedKmh < 100; i++) c.step(DT, input({ throttle: 1 }));
  const x0 = c.x;
  const y0 = c.y;
  let maxYaw = 0;
  for (let i = 0; i < 120 * 20 && c.speedKmh > 0.5; i++) {
    c.step(DT, input({ brake: 1 }));
    maxYaw = Math.max(maxYaw, Math.abs(c.r));
  }
  return { dist: Math.hypot(c.x - x0, c.y - y0), maxYaw };
}
// curva a 60 km/h con sterzo a metà per 6 s: accelerazione laterale e deriva
function corner(model, extra, kmh = 60, steer = 0.5) {
  const c = newCar(model, extra);
  c.tireTemp = 1;
  c.u = kmh / 3.6;
  c.gear = 3;
  let maxSlip = 0;
  let lat = 0;
  for (let i = 0; i < 120 * 6; i++) {
    // gas per tenere la velocità
    const thr = Math.max(0, Math.min(1, 0.3 + (kmh - c.speedKmh) * 0.1));
    c.step(DT, input({ throttle: thr, steer }));
    if (i > 120 * 2) {
      maxSlip = Math.max(maxSlip, Math.abs(c.slipAngleDeg));
      lat = Math.max(lat, Math.abs(c.tireLatAcc));
    }
  }
  return { latG: lat / 9.81, maxSlip, overturned: c.overturned || c.fallen };
}
// freno a mano a 60 km/h: quanto gira l'auto e se poi si riprende
function handbrakeTurn(model, extra) {
  const c = newCar(model, extra);
  c.tireTemp = 1;
  c.u = 60 / 3.6;
  c.gear = 3;
  const th0 = c.theta;
  let turned = 0;
  for (let i = 0; i < 120 * 5; i++) {
    const t = i * DT;
    c.step(DT, input({ steer: t < 1.2 ? 1 : 0, handbrake: t < 0.7, throttle: t > 1.5 ? 0.4 : 0 }));
    turned = Math.max(turned, Math.abs(c.theta - th0));
  }
  return { turnedDeg: (turned * 180) / Math.PI, driftEnd: c.drift, overturned: c.overturned };
}
// comandi a caso per 60 s: niente NaN, niente fuga dal mondo
function fuzz(model, extra) {
  const c = newCar(model, extra);
  let cur = input();
  for (let i = 0; i < 120 * 60; i++) {
    if (i % 30 === 0) {
      cur = input({ throttle: rnd() < 0.15 ? -0.6 : rnd(), brake: rnd() < 0.2 ? rnd() : 0, steer: rnd() * 2 - 1, handbrake: rnd() < 0.1, nitro: rnd() < 0.2 });
      if (rnd() < 0.05) c.slopeAcc = (rnd() - 0.5) * 4;
      if (rnd() < 0.05) c.grade = (rnd() - 0.5) * 0.4;
      if (rnd() < 0.05) c.surfaceGrip = 0.3 + rnd() * 0.7;
      if (rnd() < 0.03) c.curbHit(rnd() < 0.5 ? 1 : -1, rnd() * 6);
      if (rnd() < 0.05) c.onRails = rnd();
    }
    if (c.overturned || c.fallen) c.rightUp();
    c.step(DT, cur);
    const bad = finiteCar(c);
    if (bad) return { ok: false, bad, t: i * DT };
    if (Math.abs(c.u) > 150 || Math.abs(c.v) > 150) return { ok: false, bad: "velocità", t: i * DT };
  }
  return { ok: true };
}
// ribaltamenti nelle manovre normali (curve, freno a mano, controsterzo)
function rollovers(models, extra) {
  let n = 0;
  let over = 0;
  for (const m of models)
    for (const kmh of [40, 60, 80, 100, 130])
      for (const hbEnd of [0.4, 0.8, 1.5, 3])
        for (const thr of [0, 1]) {
          const c = newCar(m, extra);
          c.u = kmh / 3.6;
          c.gear = 4;
          n++;
          for (let i = 0; i < 120 * 5; i++) {
            const t = i / 120;
            c.step(DT, input({ throttle: thr, steer: t < 4 ? 1 : -1, handbrake: t > 0.1 && t < hbEnd }));
            if (c.overturned) {
              over++;
              break;
            }
          }
        }
  return { n, over };
}

// --- Controlli ---------------------------------------------------------------
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
}
const fmt = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : String(x));

// Valori misurati con la fisica 1.0.0 (prima delle modifiche 1.1): 0-100 e
// frenate di serie non devono peggiorare oltre il 2%.
const BASE = {
  utilitaria: { t100: 6.83, brake: 36.8 },
  sportiva: { t100: 5.42, brake: 35.7 },
  furgone: { t100: 11.35, brake: 39.8 },
  fuoristrada: { t100: 9.68, brake: 39.0 },
  moto: { t100: 3.55, brake: 35.7 },
};
// velocità massime realistiche (km/h): [minimo, massimo]
const VMAX = {
  utilitaria: [170, 192],
  sportiva: [240, 285],
  furgone: [150, 172],
  fuoristrada: [165, 190],
  moto: [210, 250],
};

const measures = {};
for (const m of MODELS) {
  const t = zeroTo100(m);
  const vm_ = vmax(m);
  const b = brake100(m);
  measures[m] = { t100: t, vmax: vm_, brake: b.dist, brakeYaw: b.maxYaw };
  console.log(`${m.padEnd(12)} 0-100 ${fmt(t)} s · vmax ${fmt(vm_, 0)} km/h · 100-0 ${fmt(b.dist, 1)} m`);
  if (!onlyMeasure) {
    check(`${m}: 0-100 non peggiora oltre il 2%`, t <= BASE[m].t100 * 1.02, `${fmt(t)} s (base ${BASE[m].t100})`);
    check(`${m}: frenata 100-0 non peggiora oltre il 2%`, b.dist <= BASE[m].brake * 1.02, `${fmt(b.dist, 1)} m (base ${BASE[m].brake})`);
    check(`${m}: frenata dritta (niente imbardata)`, b.maxYaw < 0.05, `r max ${fmt(b.maxYaw, 3)} rad/s`);
    check(`${m}: velocità massima realistica`, vm_ >= VMAX[m][0] && vm_ <= VMAX[m][1], `${fmt(vm_, 0)} km/h, attesa ${VMAX[m][0]}-${VMAX[m][1]}`);
  }
}
for (const m of CARS) {
  const cn = corner(m);
  const hb = handbrakeTurn(m);
  console.log(`${m.padEnd(12)} curva ${fmt(cn.latG)} g deriva ${fmt(cn.maxSlip, 1)}° · freno a mano ${fmt(hb.turnedDeg, 0)}° deriva finale ${fmt(hb.driftEnd)}`);
  if (!onlyMeasure) {
    check(`${m}: curva a 60 km/h tenuta`, cn.latG > 0.5 && cn.maxSlip < 12 && !cn.overturned, `${fmt(cn.latG)} g, deriva ${fmt(cn.maxSlip, 1)}°`);
    check(`${m}: freno a mano fa girare e poi si riprende`, hb.turnedDeg > 45 && hb.driftEnd < 0.2 && !hb.overturned, `${fmt(hb.turnedDeg, 0)}°, drift ${fmt(hb.driftEnd)}`);
  }
}
{
  const ro = rollovers(CARS);
  console.log(`ribaltamenti nelle manovre: ${ro.over} su ${ro.n}`);
  if (!onlyMeasure) check("niente ribaltamenti in curva e col freno a mano", ro.over === 0, `${ro.over} su ${ro.n}`);
}
if (!onlyMeasure) {
  for (const m of MODELS) {
    const f = fuzz(m);
    check(`${m}: niente NaN con comandi a caso`, f.ok, f.ok ? "" : `${f.bad} a ${fmt(f.t, 1)} s`);
  }
}

// --- Novità 1.1 ----------------------------------------------------------------
if (!onlyMeasure && typeof new CarPhysics(0, 0, 0).nitro === "object") {
  // Nitro: più spinta mentre è acceso, la carica cala e poi si ricarica
  {
    const tN = zeroTo100("utilitaria", null, { nitro: true });
    const t0 = measures.utilitaria.t100;
    check("nitro: 0-100 più svelto", tN < t0 * 0.95, `${fmt(tN)} s contro ${fmt(t0)} s`);
    const c = newCar("utilitaria");
    for (let i = 0; i < 120 * 12; i++) c.step(DT, input({ throttle: 1, nitro: true }));
    const empty = c.nitro.charge;
    for (let i = 0; i < 120 * 30; i++) c.step(DT, input({ throttle: 0.3 }));
    check("nitro: si scarica e si ricarica", empty < 0.05 && c.nitro.charge > 0.5 && !c.nitro.active, `vuoto ${fmt(empty)}, dopo 30 s ${fmt(c.nitro.charge)}`);
  }
  // Velocità massima con il nitro: non oltre il limitatore
  {
    const c = newCar("utilitaria");
    let best = 0;
    for (let i = 0; i < 120 * 60; i++) {
      c.nitro.charge = 1;
      c.step(DT, input({ throttle: 1, nitro: true }));
      best = Math.max(best, c.speedKmh);
    }
    check("nitro: velocità massima contenuta", best < VMAX.utilitaria[1] + 25, `${fmt(best, 0)} km/h`);
  }
  // Controllo di stabilità: col sovrasterzo da rilascio e lo sterzo a scatto
  // la deriva massima è più bassa che senza; spento si deriva come prima.
  {
    const run = (esc) => {
      const c = newCar("sportiva", (k) => {
        k.assists.esc = esc;
        k.assists.counterSteer = 0;
      });
      c.tireTemp = 1;
      c.u = 90 / 3.6;
      c.gear = 4;
      let maxSlip = 0;
      for (let i = 0; i < 120 * 4; i++) {
        const t = i * DT;
        c.step(DT, input({ throttle: t < 1 ? 1 : 0, steer: t < 2 ? 1 : 0, handbrake: t > 0.9 && t < 1.2 }));
        maxSlip = Math.max(maxSlip, Math.abs(c.slipAngleDeg));
      }
      return maxSlip;
    };
    const off = run(false);
    const on = run(true);
    check("controllo di stabilità: corregge il sovrasterzo", on < off * 0.8, `deriva ${fmt(on, 1)}° con, ${fmt(off, 1)}° senza`);
    // col freno a mano tirato apposta l'ESC lascia girare (le inversioni restano)
    const hb = handbrakeTurn("utilitaria", (k) => (k.assists.esc = true));
    check("controllo di stabilità: il freno a mano gira ancora", hb.turnedDeg > 45, `${fmt(hb.turnedDeg, 0)}°`);
  }
  // Trazione: anteriore sottosterza col gas in curva, integrale tiene
  {
    const lat = (drive) => {
      const c = newCar("utilitaria", (k) => (k.setup = Object.assign({}, k.setup, { drive })));
      c.tireTemp = 1;
      c.u = 50 / 3.6;
      c.gear = 2;
      const th0 = c.theta;
      for (let i = 0; i < 120 * 2.5; i++) c.step(DT, input({ throttle: 1, steer: 1 }));
      return { turn: Math.abs(c.theta - th0), slip: Math.abs(c.slipAngleDeg) };
    };
    const f = lat("fwd");
    const r = lat("rwd");
    const a = lat("awd");
    console.log(`trazione: giro in 2,5 s fwd ${fmt(f.turn)} rwd ${fmt(r.turn)} awd ${fmt(a.turn)} rad`);
    check("trazione anteriore: col gas in curva allarga di più", f.turn < r.turn && f.turn < a.turn, `fwd ${fmt(f.turn)} rwd ${fmt(r.turn)} awd ${fmt(a.turn)}`);
    const def = newCar("utilitaria");
    check("trazione: di serie resta quella del mezzo", def.driveType() === "rwd" && newCar("fuoristrada").driveType() === "awd", "");
  }
  // Ripartizione della frenata: tutta dietro fa girare l'auto frenando in curva
  {
    const run = (brakeBias) => {
      const c = newCar("utilitaria", (k) => {
        k.setup = Object.assign({}, k.setup, { brakeBias });
        k.assists.abs = false;
        k.assists.counterSteer = 0;
      });
      c.tireTemp = 1;
      c.u = 70 / 3.6;
      c.gear = 3;
      let maxSlip = 0;
      for (let i = 0; i < 120 * 2; i++) {
        c.step(DT, input({ brake: 0.45, steer: 0.4 }));
        maxSlip = Math.max(maxSlip, Math.abs(c.slipAngleDeg));
      }
      return maxSlip;
    };
    const front = run(0.3);
    const rear = run(1);
    check("ripartizione della frenata: dietro fa girare l'auto", rear > front + 2, `deriva ${fmt(rear, 1)}° dietro, ${fmt(front, 1)}° davanti`);
    const b0 = brake100("utilitaria", (k) => (k.setup = Object.assign({}, k.setup, { brakeBias: 0.9 })));
    check("ripartizione tutta dietro: frena di meno", b0.dist > measures.utilitaria.brake * 1.05, `${fmt(b0.dist, 1)} m`);
  }
  // Rapporti: corti più scatto e meno velocità massima, lunghi il contrario
  {
    const tShort = zeroTo100("utilitaria", (k) => (k.setup = Object.assign({}, k.setup, { gears: 0 })));
    const tLong = zeroTo100("utilitaria", (k) => (k.setup = Object.assign({}, k.setup, { gears: 1 })));
    const vShort = vmax("utilitaria", (k) => (k.setup = Object.assign({}, k.setup, { gears: 0 })));
    const vLong = vmax("utilitaria", (k) => (k.setup = Object.assign({}, k.setup, { gears: 1 })));
    console.log(`rapporti: corti 0-100 ${fmt(tShort)} s vmax ${fmt(vShort, 0)} · lunghi ${fmt(tLong)} s vmax ${fmt(vLong, 0)}`);
    check("rapporti corti: più scatto", tShort < measures.utilitaria.t100, `${fmt(tShort)} s`);
    check("rapporti lunghi: meno scatto, più velocità", tLong > measures.utilitaria.t100 && vLong > vShort, `${fmt(tLong)} s, ${fmt(vLong, 0)} km/h`);
  }
  // Carico del furgone: pieno accelera e frena peggio, rolla di più
  {
    const full = (k) => k.setCargo(k.cargoMax);
    const t = zeroTo100("furgone", full);
    const b = brake100("furgone", full);
    const cE = corner("furgone");
    check("furgone carico: accelera e frena peggio", t > measures.furgone.t100 * 1.15 && b.dist > measures.furgone.brake * 1.03, `0-100 ${fmt(t)} s, 100-0 ${fmt(b.dist, 1)} m`);
    const c = newCar("furgone", full);
    c.tireTemp = 1;
    c.u = 60 / 3.6;
    c.gear = 3;
    let rollMax = 0;
    for (let i = 0; i < 120 * 4; i++) {
      c.step(DT, input({ throttle: 0.4, steer: 0.15 }));
      rollMax = Math.max(rollMax, Math.abs(c.bodyRoll));
    }
    const e = newCar("furgone");
    e.tireTemp = 1;
    e.u = 60 / 3.6;
    e.gear = 3;
    let rollE = 0;
    for (let i = 0; i < 120 * 4; i++) {
      e.step(DT, input({ throttle: 0.4, steer: 0.15 }));
      rollE = Math.max(rollE, Math.abs(e.bodyRoll));
    }
    check("furgone carico: rolla di più", rollMax > rollE * 1.05, `${fmt(rollMax, 3)} contro ${fmt(rollE, 3)} rad (curva vuoto ${fmt(cE.latG)} g)`);
    const ro = rollovers(["furgone"], full);
    check("furgone carico: niente ribaltamenti nelle manovre", ro.over === 0, `${ro.over} su ${ro.n}`);
  }
  // Rimorchio: segue l'auto, rallenta lo scatto, in curva a bassa velocità
  // non si incrocia, numeri sempre finiti
  {
    const hitch = (k) => k.attachTrailer();
    const t = zeroTo100("fuoristrada", hitch);
    check("rimorchio: l'auto accelera meno", t > measures.fuoristrada.t100 * 1.1, `${fmt(t)} s`);
    const c = newCar("fuoristrada", hitch);
    check("rimorchio: agganciato", c.trailer && c.trailer.attached, "");
    c.tireTemp = 1;
    let maxAng = 0;
    let bad = null;
    for (let i = 0; i < 120 * 20; i++) {
      const t2 = i * DT;
      c.step(DT, input({ throttle: t2 < 6 ? 0.6 : 0.3, steer: t2 > 6 && t2 < 12 ? 0.6 : 0 }));
      bad = bad || finiteCar(c);
      maxAng = Math.max(maxAng, Math.abs(c.trailerAngle()));
    }
    const dx = c.trailer.x - c.x;
    const dy = c.trailer.y - c.y;
    const behind = -(dx * Math.sin(c.theta) + dy * Math.cos(c.theta));
    check("rimorchio: numeri finiti", !bad, bad || "");
    check("rimorchio: resta dietro e non si incrocia", behind > 2 && maxAng < 1.2, `dietro ${fmt(behind, 1)} m, angolo max ${fmt((maxAng * 180) / Math.PI, 0)}°`);
    const ok = newCar("utilitaria").attachTrailer();
    check("rimorchio: solo furgone e fuoristrada", ok === false && newCar("furgone").attachTrailer() === true, "");
    // in retro piegandosi troppo si blocca al massimo angolo, mai NaN
    const r = newCar("furgone", hitch);
    for (let i = 0; i < 120 * 10; i++) r.step(DT, input({ throttle: -0.6, steer: 1 }));
    check("rimorchio: in retro resta entro l'angolo massimo", Math.abs(r.trailerAngle()) <= 1.4 && !finiteCar(r), `${fmt((r.trailerAngle() * 180) / Math.PI, 0)}°`);
    const f = fuzz("furgone", hitch);
    check("rimorchio: niente NaN con comandi a caso", f.ok, f.ok ? "" : `${f.bad} a ${fmt(f.t, 1)} s`);
  }
  // Superfici: i binari del tram tolgono aderenza
  {
    const run = (rails) => {
      const c = newCar("utilitaria");
      c.tireTemp = 1;
      c.u = 60 / 3.6;
      c.gear = 3;
      c.onRails = rails;
      let lat = 0;
      for (let i = 0; i < 120 * 4; i++) {
        c.step(DT, input({ throttle: 0.5, steer: 1 }));
        if (i > 240) lat = Math.max(lat, Math.abs(c.tireLatAcc));
      }
      return lat / 9.81;
    };
    const a = run(0);
    const b = run(1);
    check("binari del tram: meno aderenza in curva", b < a * 0.95, `${fmt(b)} g contro ${fmt(a)} g`);
  }
  // Salti: una cresta presa forte stacca le ruote; atterraggio senza NaN
  {
    const c = newCar("utilitaria");
    c.u = 100 / 3.6;
    c.gear = 4;
    // cresta: la pendenza passa dal +15% al -15% in un attimo
    let air = 0;
    for (let i = 0; i < 120 * 4; i++) {
      c.grade = i < 60 ? 0.15 : -0.15;
      c.slopeAcc = -9.81 * c.grade;
      c.step(DT, input({ throttle: 0.5 }));
      if (c.airborne) air += DT;
    }
    check("salti: la cresta presa forte fa staccare le ruote", air > 0.1 && air < 1.5 && !finiteCar(c), `${fmt(air)} s in aria`);
    const s = newCar("utilitaria");
    s.u = 40 / 3.6;
    s.gear = 2;
    let airS = 0;
    for (let i = 0; i < 120 * 4; i++) {
      s.grade = i < 60 ? 0.05 : 0;
      s.slopeAcc = -9.81 * s.grade;
      s.step(DT, input({ throttle: 0.3 }));
      if (s.airborne) airS += DT;
    }
    check("salti: un dosso dolce piano non fa volare", airS === 0, `${fmt(airS)} s`);
  }
}

// --- Esito -------------------------------------------------------------------
if (onlyMeasure) process.exit(0);
let fail = 0;
for (const r of results) {
  if (!r.ok) fail++;
  console.log(`${r.ok ? "OK  " : "NO  "} ${r.name}${r.detail ? " — " + r.detail : ""}`);
}
console.log(`\n${results.length - fail} prove passate su ${results.length}`);
process.exit(fail ? 1 : 0);
