// ============================================================================
// FISICA AUTO — modello "bicycle" cinematico: l'imbardata desiderata si
// calcola dalla geometria (velocità, sterzo, passo) e viene limitata dal
// grip disponibile, poi l'auto la insegue con una risposta del primo ordine
// (sempre stabile, qualunque timestep). Niente integrazione di un momento
// torcente: quell'approccio può autoalimentarsi ed è quello che faceva
// girare l'auto su se stessa come una trottola.
//
// Sistema locale: x = est (m), y = nord (m), theta = direzione in radianti
// misurata in senso orario da nord (coerente con il "bearing" di Mapbox).
// u = velocità longitudinale (avanti/dietro, nel riferimento auto)
// v = velocità laterale (deriva, nel riferimento auto)
// r = velocità di imbardata (rad/s)
// ============================================================================

class CarPhysics {
  constructor(x, y, headingDeg) {
    // Stato
    this.x = x;
    this.y = y;
    this.theta = (headingDeg * Math.PI) / 180;
    this.u = 0; // m/s longitudinale
    this.v = 0; // m/s laterale
    this.r = 0; // rad/s imbardata

    this.steer = 0; // angolo volante attuale (rad)
    this.steerTarget = 0;

    // --- Parametri veicolo (ordini di grandezza realistici per una utilitaria) ---
    this.mass = 1200; // kg
    this.wheelbase = 2.6; // m
    this.a = 1.1; // distanza baricentro-asse anteriore (m)
    this.b = this.wheelbase - this.a; // distanza baricentro-asse posteriore (m)

    this.tireMu = 1.05; // coefficiente d'attrito gomma-asfalto
    // Taratura "arcade": accelerazione laterale massima in curva, in multipli
    // di tireMu·g (1,5 → circa 1,6 g). Un'auto stradale vera sta sotto 1 g,
    // ma così le curve veloci in città si fanno.
    this.corneringGrip = 1.5;
    this.drift = 0; // 0..1 — quanto il posteriore è libero (derapata)

    const g = 9.81;
    // N, spinta massima alle ruote in prima: in prima, a gas pieno e senza
    // controllo di trazione, le ruote posteriori pattinano un poco.
    this.maxEngineForce = 8200;
    // Frenata piena vicina al limite delle gomme (~1 g): da 100 km/h circa 40 m
    this.maxBrakeForce = 0.95 * 1.05 * this.mass * g;
    this.maxReverseSpeed = 7; // m/s (~25 km/h)
    this.rollingResistance = 0.013 * this.mass * g; // N — attrito di rotolamento (~1,3% del peso)
    this.engineBraking = 0.06 * this.mass * g; // N — freno motore a gas rilasciato, in marcia
    this.corneringDrag = 0.07; // quota dell'accelerazione laterale che diventa frenata in curva
    this.dragCoeff = 0.65; // N per (m/s)^2 — resistenza aerodinamica

    this.maxSteerAngle = (33 * Math.PI) / 180; // sterzata massima
    this.steerSpeed = 3.2; // rad/s, velocità con cui gira il volante

    // Ingombro di una compatta: 4,0 m × 1,76 m (deve coincidere con car3d.js)
    this.halfLength = 2.0; // m
    this.halfWidth = 0.88; // m

    this.handbrake = false;
    this.collisionCooldown = 0;

    // --- Trasmissione: 6 marce, coppia che cala con le marce alte ---
    // Velocità di ogni marcia al regime massimo (km/h).
    this.gearTopKmh = [50, 85, 120, 155, 190, 225];
    this.reverseTopKmh = 38;
    this.idleRpm = 850;
    this.maxRpm = 7000;
    this.upshiftRpm = 6300;
    this.downshiftRpm = 2600;
    this.shiftTime = 0.2; // s senza spinta durante la cambiata
    this.gear = 1; // 0 = retromarcia, 1..6
    this.rpm = this.idleRpm;
    this.shiftTimer = 0;
    this.limiter = false;

    // Aiuti alla guida (si cambiano dalle Opzioni)
    this.assists = {
      manual: false, // cambio manuale (tasti X su, Z giù)
      abs: true,
      traction: true,
      counterSteer: 0.3, // 0 = nessun aiuto, 1 = molto aiuto
    };

    // Stato letto da suoni, effetti e cruscotto
    this.ax = 0; // accelerazione longitudinale (m/s², + avanti)
    this.ay = 0; // accelerazione laterale (m/s², + verso destra)
    this.wheelSpin = 0; // 0..1 ruote motrici che pattinano
    this.wheelsLocked = false; // ruote bloccate in frenata (senza ABS)
    this.absActive = false;
    this.lastImpact = 0; // m/s dell'ultimo urto (componente contro il muro)
    this.impactCount = 0; // cresce a ogni urto: chi ascolta vede quelli nuovi
    this.lastImpactPoint = null;
    this.scrape = 0; // m/s di strisciamento contro un muro (si azzera staccandosi)
    this.scrapeAge = 1;
    this.surfaceGrip = 1; // aderenza della superficie sotto l'auto (1 = asfalto)
    this.surfaceRoll = 0; // resistenza extra (N) della superficie
  }

  // Forza alle ruote di una marcia: rapporto più corto = più spinta.
  gearForceFactor(gear) {
    if (gear === 0) return 0.9;
    return Math.pow(this.gearTopKmh[0] / this.gearTopKmh[gear - 1], 0.7);
  }

  // Curva di coppia del motore, 0..1, con il massimo a 4500 giri.
  torqueAt(rpm) {
    const x = (rpm - 4500) / 3800;
    return clamp(1 - 0.3 * x * x, 0.55, 1);
  }

  // Giri che il motore avrebbe in una marcia, alla velocità attuale.
  rpmInGear(gear, kmh) {
    const top = gear === 0 ? this.reverseTopKmh : this.gearTopKmh[gear - 1];
    return (kmh / top) * this.maxRpm;
  }

  shiftUp() {
    if (this.gear === 0 || this.gear >= this.gearTopKmh.length || this.shiftTimer > 0) return;
    this.gear += 1;
    this.shiftTimer = this.shiftTime;
  }

  shiftDown() {
    if (this.gear <= 1 || this.shiftTimer > 0) return;
    // Niente scalata che manderebbe il motore fuori giri
    if (this.rpmInGear(this.gear - 1, Math.abs(this.u) * 3.6) > this.maxRpm + 200) return;
    this.gear -= 1;
    this.shiftTimer = this.shiftTime * 0.7;
  }

  // Marcia e giri; restituisce la forza motrice (N) prima del limite di trazione.
  updateDrivetrain(dt, input) {
    const kmh = Math.abs(this.u) * 3.6;
    const throttle = input.throttle;
    if (this.shiftTimer > 0) this.shiftTimer = Math.max(0, this.shiftTimer - dt);

    // Retromarcia: si inserisce da fermi tenendo il freno/retro
    if (throttle < 0 && this.u < 0.5) {
      this.gear = 0;
    } else if (this.gear === 0 && (throttle > 0 || this.u > 0.5)) {
      this.gear = 1;
    }

    if (!this.assists.manual && this.gear > 0 && this.shiftTimer === 0) {
      if (this.rpmInGear(this.gear, kmh) > this.upshiftRpm && this.gear < this.gearTopKmh.length) {
        this.shiftUp();
      } else if (this.gear > 1 && this.rpmInGear(this.gear, kmh) < this.downshiftRpm) {
        if (this.rpmInGear(this.gear - 1, kmh) < this.upshiftRpm - 600) this.shiftDown();
      }
    }

    // Giri: dalle ruote, con la frizione che slitta in partenza
    const absThrottle = Math.abs(throttle);
    let target = Math.max(this.rpmInGear(this.gear, kmh), this.idleRpm);
    if (this.gear <= 1 && kmh < 18) {
      const k = kmh / 18;
      target = Math.max(target, (this.idleRpm + absThrottle * 2400) * (1 - k) + target * k);
    }
    target += this.wheelSpin * 1800 + this.drift * absThrottle * 900;
    target = Math.min(target, this.maxRpm + 150);
    const rate = target > this.rpm ? 10 : 7;
    this.rpm += (target - this.rpm) * Math.min(1, rate * dt);

    this.limiter = this.rpm >= this.maxRpm - 20 && absThrottle > 0.1;
    if (this.shiftTimer > 0 || this.limiter) return 0;
    return throttle * this.maxEngineForce * this.torqueAt(this.rpm) * this.gearForceFactor(this.gear);
  }

  get speedKmh() {
    return Math.hypot(this.u, this.v) * 3.6;
  }

  get headingDeg() {
    let d = (this.theta * 180) / Math.PI;
    d = ((d % 360) + 360) % 360;
    return d;
  }

  // input: { throttle: 0..1, brake: 0..1, steer: -1..1, handbrake: bool }
  step(dt, input) {
    if (this.collisionCooldown > 0) this.collisionCooldown -= dt;
    this.scrapeAge += dt;
    if (this.scrapeAge > 0.08) this.scrape = 0;

    // --- Sterzo: avvicina gradualmente l'angolo al target ---
    this.steerTarget = input.steer * this.maxSteerAngle;
    const steerDiff = this.steerTarget - this.steer;
    const maxStep = this.steerSpeed * dt;
    this.steer += Math.max(-maxStep, Math.min(maxStep, steerDiff));

    this.handbrake = !!input.handbrake;

    const u = this.u;
    const absU = Math.abs(u);
    const g = 9.81;

    // --- Imbardata: modello cinematico (stabile per costruzione) ---
    // Niente "molla" che integra un momento torcente: quella versione poteva
    // autoalimentarsi e far girare l'auto su se stessa come una trottola.
    // L'imbardata voluta si calcola dalla geometria (velocità, sterzo,
    // passo) ed è limitata dal grip: in curva stretta ad alta velocità le
    // gomme non bastano a seguire l'angolo di sterzo "geometrico".
    const grip = this.surfaceGrip;

    // --- Frenata: ABS o ruote bloccate ---
    // Con l'ABS la frenata piena lascia sterzare; senza, oltre metà pedale le
    // ruote si bloccano: l'auto striscia dritta e lo sterzo quasi non conta.
    const hardBrake = input.brake > 0.5 && absU > 3;
    this.absActive = hardBrake && this.assists.abs;
    this.wheelsLocked = hardBrake && !this.assists.abs;

    let kinematicR = (u * Math.tan(this.steer)) / this.wheelbase;
    if (this.wheelsLocked) kinematicR *= 0.03;
    // Trasferimento di carico: in frenata l'avantreno carico morde di più e
    // l'auto chiude meglio la curva; in accelerazione allarga un poco.
    const longG = clamp(this.ax / g, -1, 1);
    if (longG > 0) kinematicR *= 1 - 0.12 * longG;
    // Angolo di traverso: + se l'auto scivola verso la sua destra
    const slip = absU > 1 ? Math.atan2(this.v, absU) : 0;

    // --- Stato di derapata ---
    // Il freno a mano sopra ~25 km/h libera il posteriore. Lasciato il freno
    // a mano, la derapata continua finché si tiene gas e sterzo e l'auto è
    // ancora di traverso (come una derapata "di potenza"); altrimenti le
    // gomme riprendono aderenza in mezzo secondo.
    const DRIFT_MIN_U = 7; // m/s
    if (this.handbrake && absU > DRIFT_MIN_U) {
      this.drift = Math.min(1, this.drift + 5 * dt);
    } else {
      const speed = Math.hypot(this.u, this.v);
      const sustain = input.throttle > 0.4 && Math.abs(input.steer) > 0.2 && Math.abs(slip) > 0.12 && speed > 5;
      this.drift = Math.max(0, this.drift - (sustain ? 0.3 : 2.2) * dt);
    }
    // Trazione posteriore: ruote che pattinano sterzando fanno uscire la coda
    if (this.wheelSpin > 0.2 && Math.abs(input.steer) > 0.2 && absU > 5) {
      this.drift = Math.min(1, this.drift + this.wheelSpin * 3 * dt);
    }
    const d = this.drift;

    // Limite di aderenza in curva (più alto in derapata: è la coda a girare)
    const maxLat = this.tireMu * g * grip * (this.corneringGrip + 0.5 * d) * (this.wheelsLocked ? 0.5 : 1);
    const brakeLoad = longG < 0 ? -longG : 0;
    const maxR = absU > 0.5 ? (maxLat * (1 + 0.25 * brakeLoad)) / absU : 999;
    let rTarget = clamp(kinematicR * (1 + 0.4 * d), -maxR, maxR);
    // Colpo di freno a mano: la coda esce verso l'esterno della curva
    if (this.handbrake && d > 0) rTarget += Math.sign(this.steer) * d * 0.6 * Math.min(1, absU / 15);
    // Oltre ~26° di traverso la scivolata tende a richiudersi: si derapa,
    // non ci si gira su se stessi (il controsterzo resta comunque decisivo).
    const over = Math.abs(slip) - 0.45;
    if (over > 0) rTarget += Math.sign(slip) * Math.sign(u || 1) * over * 6;
    // Controsterzo assistito: aiuta a richiudere la derapata (regolabile).
    const cs = this.assists.counterSteer;
    if (cs > 0 && Math.abs(slip) > 0.1 && absU > 4) {
      rTarget += Math.sign(slip) * Math.sign(u || 1) * cs * (Math.abs(slip) - 0.1) * 3;
    }
    rTarget = clamp(rTarget, -3, 3);
    const yawResponse = 9 - 4 * d; // in derapata la rotazione ha più inerzia
    this.r += (rTarget - this.r) * Math.min(1, yawResponse * dt);

    // --- Rotazione della carrozzeria a quantità di moto invariata ---
    // La velocità resta quella che era nel mondo: è la carrozzeria a
    // ruotarle sotto. Poi sono le gomme a riportare la velocità in linea
    // con il muso (vedi aderenza laterale qui sotto).
    const s0 = Math.sin(this.theta);
    const c0 = Math.cos(this.theta);
    const worldVx0 = this.u * s0 + this.v * c0;
    const worldVy0 = this.u * c0 - this.v * s0;
    this.theta += this.r * dt;
    const s1 = Math.sin(this.theta);
    const c1 = Math.cos(this.theta);
    this.u = worldVx0 * s1 + worldVy0 * c1;
    this.v = worldVx0 * c1 - worldVy0 * s1;

    // --- Aderenza laterale ---
    // Le gomme frenano la scivolata laterale: proporzionale finché è piccola
    // (in curva normale si spegne in pochi decimi), ma mai oltre l'attrito
    // massimo. È questa forza a piegare la traiettoria: in derapata resta
    // alta (~1,1 g, l'avantreno continua a tirare l'auto dentro la curva),
    // altrimenti la carrozzeria girerebbe ma l'auto andrebbe dritta.
    const maxLatDecel = this.tireMu * g * grip * (this.corneringGrip - 0.4 * d) * (this.wheelsLocked ? 0.55 : 1);
    const dvLat = Math.min(Math.abs(this.v) * 14, maxLatDecel) * dt;
    const speedBefore = Math.hypot(this.u, this.v);
    this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), dvLat);
    // Taratura arcade: in derapata gran parte della scivolata non si perde in
    // attrito ma serve a cambiare direzione, così si esce dalla curva ancora
    // veloci invece di piantarsi.
    if (d > 0) {
      const speedAfter = Math.hypot(this.u, this.v);
      if (speedAfter > 0.01) {
        const k = (speedAfter + (speedBefore - speedAfter) * 0.6 * d) / speedAfter;
        this.u *= k;
        this.v *= k;
      }
    }

    // --- Forze longitudinali ---
    const uBefore = this.u;
    let drive = this.updateDrivetrain(dt, input);
    if (input.throttle < 0 && this.u < -this.maxReverseSpeed) drive = 0; // la retro ha un limite
    // Limite di trazione delle ruote posteriori: più carico quando si accelera
    const rearShare = this.a / this.wheelbase + 0.15 * Math.max(0, longG);
    const tractionLimit = this.tireMu * grip * this.mass * g * rearShare * 1.1;
    if (Math.abs(drive) > tractionLimit) {
      if (this.assists.traction) {
        drive = Math.sign(drive) * tractionLimit * 0.98;
        this.wheelSpin = Math.max(0, this.wheelSpin - 6 * dt);
      } else {
        const excess = (Math.abs(drive) - tractionLimit) / 1500;
        this.wheelSpin = Math.min(1, this.wheelSpin + (clamp(excess, 0.2, 1) - this.wheelSpin) * Math.min(1, 8 * dt));
        drive = Math.sign(drive) * tractionLimit * 0.8; // gomma che pattina spinge meno
      }
    } else {
      this.wheelSpin = Math.max(0, this.wheelSpin - 6 * dt);
    }
    let fx = drive - this.dragCoeff * this.u * Math.abs(this.u);
    this.u += (fx / this.mass) * dt;

    // Resistenze che frenano senza mai invertire il moto: rotolamento, freno
    // motore a gas rilasciato, attrito delle gomme che tengono la curva,
    // freno di servizio (4 ruote) e freno a mano (solo posteriore: circa il
    // 42% del peso su ruote bloccate che strisciano, ~0,35 g).
    let brakeForce = this.rollingResistance + this.surfaceRoll;
    // Freno motore: più forte nelle marce basse
    if (Math.abs(input.throttle) < 0.02) brakeForce += this.engineBraking * this.gearForceFactor(Math.max(1, this.gear)) * 1.2;
    // In derapata la curva "costa" meno: è la scivolata a fare il lavoro
    const latAccel = Math.min(Math.abs(this.u * this.r), this.tireMu * g * grip * this.corneringGrip);
    brakeForce += this.corneringDrag * (1 - 0.7 * d) * this.mass * latAccel;
    // Ruote bloccate strisciano: frenano un po' meno di quelle che girano
    brakeForce += input.brake * this.maxBrakeForce * Math.min(1, grip + 0.1) * (this.wheelsLocked ? 0.85 : 1);
    // Freno a mano: posteriore bloccato. In derapata frena meno (la coda
    // scivola di lato), da dritto frena sulle ruote posteriori (~0,35 g).
    if (this.handbrake) {
      const sideways = Math.min(1, Math.abs(slip) / 0.4);
      brakeForce += (this.a / this.wheelbase) * this.mass * g * this.tireMu * (0.8 - 0.45 * sideways);
    }
    const dv = (brakeForce / this.mass) * dt;
    if (Math.abs(this.u) <= dv) this.u = 0;
    else this.u -= Math.sign(this.u) * dv;

    // Da quasi fermi e senza gas, fermati del tutto (niente strisciamenti)
    if (Math.abs(this.u) < 0.08 && Math.abs(input.throttle) < 0.02) {
      this.u *= 0.5;
      if (Math.abs(this.u) < 0.02) this.u = 0;
    }

    // Accelerazioni (smorzate) per carico, sospensioni e suoni
    const axNow = (this.u - uBefore) / dt;
    this.ax += (axNow - this.ax) * Math.min(1, 10 * dt);
    this.ay += (this.u * this.r - this.ay) * Math.min(1, 10 * dt);

    // --- Integrazione posizione nel riferimento mondo (x=est, y=nord) ---
    const s = Math.sin(this.theta);
    const c = Math.cos(this.theta);
    this.x += (this.u * s + this.v * c) * dt;
    this.y += (this.u * c - this.v * s) * dt;
  }

  // Angolo di deriva visivo (per effetti, HUD drift ecc.)
  get slipAngleDeg() {
    const absU = Math.abs(this.u);
    if (absU < 0.6) return 0;
    return (Math.atan2(this.v, absU) * 180) / Math.PI;
  }

  // Ingombro dell'auto per le collisioni: centro, assi e angoli (metri locali).
  getShape() {
    const s = Math.sin(this.theta);
    const c = Math.cos(this.theta);
    const corners = this.getCorners();
    // Punti lungo tutto il perimetro (uno ogni ~0,5 m), non solo gli angoli:
    // così si accorge anche di un muro sottile o di un pilastro che entra
    // nella fiancata senza che ci finisca dentro un angolo.
    const perimeter = [];
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = corners[i];
      const [bx, by] = corners[(i + 1) % 4];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
      for (let k = 0; k < n; k++) {
        perimeter.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
      }
    }
    return {
      x: this.x,
      y: this.y,
      fwd: [s, c],
      right: [c, -s],
      halfLength: this.halfLength,
      halfWidth: this.halfWidth,
      corners,
      perimeter,
    };
  }

  // Restituisce i 4 angoli della carrozzeria in metri locali (mondo).
  getCorners() {
    const c = Math.cos(this.theta);
    const s = Math.sin(this.theta);
    const hl = this.halfLength;
    const hw = this.halfWidth;
    // forward = (sin theta, cos theta) [perché theta è da nord, orario]
    const fwd = [s, c];
    const right = [c, -s];
    const corners = [];
    for (const [fl, rl] of [
      [1, 1],
      [1, -1],
      [-1, -1],
      [-1, 1],
    ]) {
      corners.push([
        this.x + fwd[0] * hl * fl + right[0] * hw * rl,
        this.y + fwd[1] * hl * fl + right[1] * hw * rl,
      ]);
    }
    return corners;
  }

  // Applica un urto: spinge l'auto fuori lungo `mtv` [mx,my] e riduce la velocità.
  applyImpact(mtv) {
    this.x += mtv[0];
    this.y += mtv[1];

    const mLen = Math.hypot(mtv[0], mtv[1]);
    if (mLen < 1e-6) return;
    const nx = mtv[0] / mLen;
    const ny = mtv[1] / mLen;

    // Velocità nel mondo
    const c = Math.cos(this.theta);
    const s = Math.sin(this.theta);
    let worldVx = this.u * s + this.v * c;
    let worldVy = this.u * c - this.v * s;

    // La normale `n` punta fuori dal muro: vn < 0 = l'auto ci va contro.
    const vn = worldVx * nx + worldVy * ny;
    if (vn < 0) {
      // Componente contro il muro: tolta, con un po' di rimbalzo
      const restitution = 0.25;
      worldVx -= vn * nx * (1 + restitution);
      worldVy -= vn * ny * (1 + restitution);
      // Componente lungo il muro: l'attrito dello strisciamento ne toglie
      // tanto più quanto più l'urto è frontale. Di striscio si scivola via.
      const tx = -ny;
      const ty = nx;
      const vt = worldVx * tx + worldVy * ty;
      const speed = Math.hypot(this.u, this.v);
      const frontal = speed > 0.1 ? clamp(-vn / speed, 0, 1) : 1;
      const keep = 0.92 - 0.42 * frontal; // di striscio 92%, frontale 50%
      worldVx += vt * tx * (keep - 1);
      worldVy += vt * ty * (keep - 1);

      if (this.collisionCooldown <= 0 || -vn > this.lastImpact) {
        this.lastImpact = -vn;
        this.impactCount += 1;
      }
      this.scrape = Math.abs(vt) * keep;
      this.scrapeAge = 0;
      // Urto frontale: l'auto si gira un poco seguendo il muro
      this.r *= 0.4 + 0.5 * (1 - frontal);
    }

    // Torna al riferimento auto
    this.u = worldVx * s + worldVy * c;
    this.v = worldVx * c - worldVy * s;

    this.collisionCooldown = 0.12;
  }

  // Punto d'urto (metri locali) per scintille e ammaccature.
  setImpactPoint(x, y) {
    this.lastImpactPoint = [x, y];
  }
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

window.CarPhysics = CarPhysics;
