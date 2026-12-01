// ============================================================================
// FISICA AUTO — modello "bicycle" cinematico: l'imbardata desiderata si
// calcola dalla geometria (velocità, sterzo, passo) e viene limitata dal
// grip disponibile, poi l'auto la insegue con una risposta del primo ordine
// (sempre stabile, qualunque timestep). Niente integrazione di un momento
// torcente: quell'approccio può autoalimentarsi ed è quello che faceva
// girare l'auto su se stessa come una trottola.
//
// In più (0.4.0): carico calcolato su ognuna delle quattro ruote (una può
// staccarsi da terra), differenziale autobloccante regolabile, curva di
// aderenza con un picco, ribaltamento, pendenze, dossi e cordoli, vento,
// scia, aquaplaning, urti che tengono conto delle masse e dei materiali,
// danni alle ruote e forature, assetto, trazione integrale e moto.
//
// Sistema locale: x = est (m), y = nord (m), theta = direzione in radianti
// misurata in senso orario da nord (coerente con il "bearing" di Mapbox).
// u = velocità longitudinale (avanti/dietro, nel riferimento auto)
// v = velocità laterale (deriva, nel riferimento auto)
// r = velocità di imbardata (rad/s)
// Ruote: 0 anteriore sinistra, 1 anteriore destra, 2 posteriore sinistra,
// 3 posteriore destra.
// ============================================================================

const G = 9.81;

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
    this.cgHeightBase = 0.55; // altezza del baricentro (m) con l'assetto a metà
    this.cgHeight = 0.55;

    this.tireMu = 1.05; // coefficiente d'attrito gomma-asfalto
    // Taratura "arcade": accelerazione laterale massima in curva, in multipli
    // di tireMu·g (1,5 → circa 1,6 g). Un'auto stradale vera sta sotto 1 g,
    // ma così le curve veloci in città si fanno.
    this.corneringGrip = 1.5;
    this.drift = 0; // 0..1 — quanto il posteriore è libero (derapata)

    // N, spinta massima alle ruote in prima: in prima, a gas pieno e senza
    // controllo di trazione, le ruote posteriori pattinano un poco.
    this.maxEngineForce = 8200;
    // Frenata piena vicina al limite delle gomme (~1 g): da 100 km/h circa 40 m
    this.maxBrakeForce = 0.95 * 1.05 * this.mass * G;
    this.maxReverseSpeed = 7; // m/s (~25 km/h)
    this.rollingResistance = 0.013 * this.mass * G; // N — attrito di rotolamento (~1,3% del peso)
    this.engineBraking = 0.06 * this.mass * G; // N — freno motore a gas rilasciato, in marcia
    this.corneringDrag = 0.07; // quota dell'accelerazione laterale che diventa frenata in curva
    this.dragCoeff = 0.65; // N per (m/s)^2 — resistenza aerodinamica
    this.sideArea = 1; // superficie laterale relativa (vento): furgone di più

    this.maxSteerAngle = (33 * Math.PI) / 180; // sterzata massima
    this.steerSpeed = 3.2; // rad/s, velocità con cui gira il volante
    this.yawInertia = 1; // >1 gira più pigra (furgone), <1 più nervosa (sportiva)

    // Ingombro di una compatta: 4,0 m × 1,76 m (deve coincidere con car3d.js)
    this.halfLength = 2.0; // m
    this.halfWidth = 0.88; // m

    this.drivetrain = "rwd"; // "rwd" posteriore, "awd" integrale
    this.isBike = false; // moto: due ruote, si piega e può cadere
    this.offroad = 0; // 0..1 quanto l'auto perde poco fuori strada (4x4)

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

    // Assetto (Garage): tutto 0..1, 0,5 = di serie
    this.setup = { springs: 0.5, arb: 0.5, height: 0.5, lsd: 0.5 };

    // Stato letto da suoni, effetti e cruscotto
    this.ax = 0; // accelerazione longitudinale (m/s², + avanti)
    this.ay = 0; // accelerazione laterale (m/s², + verso destra)
    this.tireLatAcc = 0; // accelerazione laterale data davvero dalle gomme
    this.gripUse = 0; // 0..1 quanto delle gomme si sta usando in curva
    this.wheelSpin = 0; // 0..1 ruote motrici che pattinano
    this.wheelsLocked = false; // ruote bloccate in frenata (senza ABS)
    this.absActive = false;
    this.lastImpact = 0; // m/s dell'ultimo urto (componente contro il muro)
    this.impactCount = 0; // cresce a ogni urto: chi ascolta vede quelli nuovi
    this.lastImpactPoint = null;
    this.lastImpactMaterial = "muro";
    this.scrape = 0; // m/s di strisciamento contro un muro (si azzera staccandosi)
    this.scrapeAge = 1;
    this.surfaceGrip = 1; // aderenza della superficie sotto l'auto (1 = asfalto)
    this.surfaceRoll = 0; // resistenza extra (N) della superficie
    this.surfaceName = "asfalto";

    // Carico sulle quattro ruote (N) e ruote staccate da terra
    this.loads = [0, 0, 0, 0];
    this.lifted = [false, false, false, false];

    // Ambiente, impostato dal gioco a ogni frame
    this.slopeAcc = 0; // m/s² lungo il muso dovuti alla pendenza (+ spinge avanti)
    this.grade = 0; // pendenza davanti (frazione: 0,05 = 5%)
    this.windLat = 0; // m/s² di spinta laterale del vento (+ verso destra)
    this.draft = 0; // 0..1 scia di un mezzo grande davanti
    this.aquaplane = 0; // 0..1 gomme che galleggiano sull'acqua
    this.powerFactor = 1; // motore danneggiato o senza benzina
    this.engineOn = true;

    // Sobbalzi (dossi, tombini, cordoli): solo l'altezza della cassa
    this.heave = 0; // m, + = cassa più alta
    this.heaveVel = 0;
    this.bumpTimer = 0; // s di aderenza ridotta dopo un salto
    this.bumpCount = 0; // cresce a ogni sobbalzo (suoni)
    this.lastBump = 0;
    this.underScrape = 0; // auto troppo bassa che tocca sotto (scintille)

    // Ribaltamento
    this.roll = 0; // rad, angolo oltre le sospensioni (ruote di un lato su)
    this.rollRate = 0;
    this.rollSide = 1; // +1 si ribalta verso destra, -1 verso sinistra
    this.overturned = false; // capovolta: non si guida
    this.rollSettle = 0; // angolo a cui si ferma quando è capovolta

    // Danni: ruote storte e gomme forate
    this.wheelDamage = [0, 0, 0, 0]; // 0..1
    this.punctured = [false, false, false, false];

    // Temperature: freni (si scaldano frenando forte e a lungo) e gomme
    // (fredde alla partenza, si scaldano guidando)
    this.brakeTemp = 0; // 0..1
    this.tireTemp = 0.6; // 0,6 fredde … 1 in temperatura
    this.downforce = 0; // deportanza (sportiva): più aderenza in velocità
    this.lastDv = [0, 0];

    // Moto
    this.lean = 0; // rad, + = piegata a destra
    this.fallen = false;
    this.fallTimer = 0;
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
    const throttle = this.engineOn ? input.throttle : 0;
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
      } else if (this.gear > 1 && this.rpmInGear(this.gear, kmh) < this.downshiftRpm && Math.abs(this.ay) < 4) {
        // in curva il cambio automatico non scala (non scompone l'auto)
        if (this.rpmInGear(this.gear - 1, kmh) < this.upshiftRpm - 600) this.shiftDown();
      } else if (this.gear > 1 && throttle > 0.95 && this.rpmInGear(this.gear, kmh) < 3200 && this.rpmInGear(this.gear - 1, kmh) < this.upshiftRpm - 300) {
        this.shiftDown(); // kick-down: gas a fondo, una marcia in meno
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
    if (!this.engineOn) target = 0;
    const rate = target > this.rpm ? 10 : 7;
    this.rpm += (target - this.rpm) * Math.min(1, rate * dt);

    this.limiter = this.rpm >= this.maxRpm - 20 && absThrottle > 0.1;
    if (this.shiftTimer > 0 || this.limiter) return 0;
    return throttle * this.maxEngineForce * this.torqueAt(this.rpm) * this.gearForceFactor(this.gear) * this.powerFactor;
  }

  get speedKmh() {
    return Math.hypot(this.u, this.v) * 3.6;
  }

  get headingDeg() {
    let d = (this.theta * 180) / Math.PI;
    d = ((d % 360) + 360) % 360;
    return d;
  }

  // Carreggiata (m) e baricentro con l'assetto scelto.
  get track() {
    return this.isBike ? 0.5 : this.halfWidth * 2 * 0.86;
  }

  // Carico su ogni ruota: statico, più trasferimenti in frenata/accelerazione
  // e in curva. La barra antirollio sposta il trasferimento laterale tra
  // davanti e dietro: davanti più rigida = auto che allarga (sottosterzo).
  updateLoads() {
    const m = this.mass;
    const L = this.wheelbase;
    const h = this.cgHeight;
    const t = this.track;
    const front = (m * G * this.b) / L - (m * this.ax * h) / L;
    const rear = (m * G * this.a) / L + (m * this.ax * h) / L;
    // + = verso sinistra (curva a destra); la moto si piega e non trasferisce
    const latTotal = this.isBike ? 0 : (m * this.tireLatAcc * h) / t;
    const fShare = 0.5 + 0.25 * (this.setup.arb - 0.5) * 2;
    const dF = latTotal * fShare;
    const dR = latTotal * (1 - fShare);
    this.loads[0] = front / 2 + dF / 2;
    this.loads[1] = front / 2 - dF / 2;
    this.loads[2] = rear / 2 + dR / 2;
    this.loads[3] = rear / 2 - dR / 2;
    for (let i = 0; i < 4; i++) {
      this.lifted[i] = this.loads[i] <= 0 || (this.roll > 0.02 && (this.rollSide > 0 ? i % 2 === 0 : i % 2 === 1));
      if (this.loads[i] < 0) this.loads[i] = 0;
    }
  }

  // Quota del grip laterale massimo in funzione dell'angolo di deriva:
  // sale fino a ~7°, poi cala verso l'82% (gomma che scivola).
  gripCurve(slipAbs) {
    const peak = 0.12;
    if (slipAbs <= peak) return 1;
    return 0.82 + 0.18 * Math.exp(-(slipAbs - peak) / 0.15);
  }

  // input: { throttle: 0..1, brake: 0..1, steer: -1..1, handbrake: bool }
  step(dt, input) {
    if (this.collisionCooldown > 0) this.collisionCooldown -= dt;
    // un valore d'ambiente sbagliato non deve mai mandare l'auto fuori dal mondo
    for (const k of ["slopeAcc", "windLat", "draft", "aquaplane", "surfaceGrip", "surfaceRoll", "powerFactor"]) {
      if (!Number.isFinite(this[k])) this[k] = k === "surfaceGrip" || k === "powerFactor" ? 1 : 0;
    }
    if (!Number.isFinite(this.grade)) this.grade = 0;
    if (!Number.isFinite(this.x) || !Number.isFinite(this.y) || !Number.isFinite(this.u) || !Number.isFinite(this.v)) {
      if (this.safe) Object.assign(this, this.safe);
      this.u = this.v = this.r = 0;
    } else if (Math.random() < 0.05) {
      this.safe = { x: this.x, y: this.y, theta: this.theta };
    }
    this.scrapeAge += dt;
    if (this.scrapeAge > 0.08) this.scrape = 0;
    this.cgHeight = this.cgHeightBase * (0.85 + 0.3 * this.setup.height);

    // Capovolta o moto a terra: niente guida, solo attrito
    if (this.overturned || this.fallen) {
      this.stepWreck(dt);
      return;
    }
    if (this.roll > 0) input = { throttle: input.throttle * 0.3, brake: input.brake, steer: input.steer * 0.3, handbrake: input.handbrake };

    // --- Sterzo: avvicina gradualmente l'angolo al target ---
    // Ruote storte o forate davanti tirano da un lato; sterzata ridotta.
    const frontDmg = this.wheelDamage[0] + this.wheelDamage[1];
    const pull =
      (this.wheelDamage[1] - this.wheelDamage[0]) * 0.05 +
      (this.punctured[1] || this.punctured[3] ? 0.015 : 0) -
      (this.punctured[0] || this.punctured[2] ? 0.015 : 0);
    // a velocità alta la sterzata massima cala (come un servosterzo vero)
    const speedK = 1 - 0.45 * Math.min(1, Math.abs(this.u) / 40);
    const maxSteer = this.maxSteerAngle * (1 - 0.25 * Math.min(1, frontDmg)) * speedK;
    this.steerTarget = input.steer * maxSteer + pull * Math.min(1, Math.abs(this.u) / 8);
    const steerDiff = this.steerTarget - this.steer;
    // lasciato lo sterzo, il volante torna al centro più svelto; in retro è più lento
    const centering = Math.abs(input.steer) < 0.05 ? 1.8 : 1;
    const maxStep = ((this.steerSpeed * centering * (this.gear === 0 ? 0.7 : 1)) / Math.sqrt(this.yawInertia)) * dt;
    this.steer += Math.max(-maxStep, Math.min(maxStep, steerDiff));

    this.handbrake = !!input.handbrake;

    const u = this.u;
    const absU = Math.abs(u);

    // Aderenza della strada: superficie, acqua sotto le gomme, salto
    if (this.bumpTimer > 0) this.bumpTimer -= dt;
    // gomme: si scaldano guidando (circa mezzo minuto), si raffreddano da ferme
    this.tireTemp = Math.max(0.6, Math.min(1, this.tireTemp + (absU > 3 ? 0.013 : -0.004) * dt));
    const aero = 1 + this.downforce * 0.25 * Math.min(1, (absU / 60) * (absU / 60));
    let grip = this.surfaceGrip * (1 - 0.75 * this.aquaplane) * (this.bumpTimer > 0 ? 0.6 : 1) * (0.9 + 0.1 * this.tireTemp) * aero;
    const punctures = this.punctured.filter(Boolean).length;
    grip *= 1 - 0.12 * punctures;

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
    const longG = clamp(this.ax / G, -1, 1);
    if (longG > 0) kinematicR *= 1 - 0.12 * longG;
    // Barra antirollio: più rigida davanti = sottosterzo, dietro = sovrasterzo
    kinematicR *= 1 - 0.12 * (this.setup.arb - 0.5) * 2;
    // Angolo di traverso: + se l'auto scivola verso la sua destra
    const slip = absU > 1 ? Math.atan2(this.v, absU) : 0;

    // --- Stato di derapata ---
    // Il freno a mano sopra ~25 km/h libera il posteriore. Lasciato il freno
    // a mano, la derapata continua finché si tiene gas e sterzo e l'auto è
    // ancora di traverso (come una derapata "di potenza"); altrimenti le
    // gomme riprendono aderenza in mezzo secondo.
    const DRIFT_MIN_U = 7; // m/s
    if (this.handbrake && absU > DRIFT_MIN_U) {
      this.drift = Math.min(1, this.drift + (this.isBike ? 2 : 5) * dt);
    } else {
      const speed = Math.hypot(this.u, this.v);
      const sustain = input.throttle > 0.4 && Math.abs(input.steer) > 0.2 && Math.abs(slip) > 0.12 && speed > 5;
      this.drift = Math.max(0, this.drift - (sustain ? 0.3 : 2.2) * dt);
    }
    // Trazione posteriore: ruote che pattinano sterzando fanno uscire la coda.
    // Con l'autobloccante chiuso spingono entrambe e la coda esce di più.
    if (this.wheelSpin > 0.2 && Math.abs(input.steer) > 0.2 && absU > 5 && this.drivetrain !== "awd") {
      this.drift = Math.min(1, this.drift + this.wheelSpin * (1.5 + 3 * this.setup.lsd) * dt);
    }
    const d = this.drift;

    // Limite di aderenza in curva (più alto in derapata: è la coda a girare)
    const maxLat = this.tireMu * G * grip * (this.corneringGrip + 0.5 * d) * (this.wheelsLocked ? 0.5 : 1);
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
    // Danni dietro: la coda tira un poco da un lato
    rTarget += (this.wheelDamage[3] - this.wheelDamage[2]) * 0.04 * Math.min(1, absU / 10);
    // Vento laterale: gira un poco il muso
    rTarget += this.windLat * 0.012 * this.sideArea;
    rTarget = clamp(rTarget, -3, 3);
    const yawResponse = (9 - 4 * d) / this.yawInertia; // in derapata la rotazione ha più inerzia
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

    // Vento: spinta di lato (le gomme la frenano subito sotto)
    this.v += this.windLat * this.sideArea * dt;

    // --- Aderenza laterale ---
    // Le gomme frenano la scivolata laterale: proporzionale finché è piccola
    // (in curva normale si spegne in pochi decimi), ma mai oltre l'attrito
    // massimo, che cala oltre il picco della curva di aderenza. È questa
    // forza a piegare la traiettoria: in derapata resta alta (~1,1 g,
    // l'avantreno continua a tirare l'auto dentro la curva), altrimenti la
    // carrozzeria girerebbe ma l'auto andrebbe dritta.
    const curve = this.gripCurve(Math.abs(slip));
    const maxLatDecel = this.tireMu * G * grip * (this.corneringGrip - 0.4 * d) * (this.wheelsLocked ? 0.55 : 1) * curve;
    const dvLat = Math.min(Math.abs(this.v) * 14, maxLatDecel) * dt;
    const speedBefore = Math.hypot(this.u, this.v);
    const vSign = Math.sign(this.v);
    this.v -= vSign * Math.min(Math.abs(this.v), dvLat);
    // Accelerazione laterale data dalle gomme (+ verso destra): è quella che
    // piega la traiettoria, serve al carico sulle ruote e al ribaltamento.
    const scrub = dt > 0 ? (-vSign * dvLat) / dt : 0;
    this.tireLatAcc += (scrub - this.tireLatAcc) * Math.min(1, 12 * dt);
    this.gripUse = clamp(Math.abs(this.tireLatAcc) / (this.tireMu * G * grip * this.corneringGrip), 0, 1.5);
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

    this.updateLoads();

    // --- Forze longitudinali ---
    const uBefore = this.u;
    let drive = this.updateDrivetrain(dt, input);
    if (input.throttle < 0 && this.u < -this.maxReverseSpeed) drive = 0; // la retro ha un limite
    // Limite di trazione: dipende dal carico sulle ruote motrici. Con il
    // differenziale aperto conta la ruota più scarica (quella interna in
    // curva pattina per prima); l'autobloccante le fa spingere tutte e due.
    const lsd = this.setup.lsd;
    const L = this.loads;
    let driven;
    if (this.isBike) driven = L[2] + L[3];
    else if (this.drivetrain === "awd") driven = (1 - lsd) * 2 * (Math.min(L[0], L[1]) + Math.min(L[2], L[3])) * 0.85 + lsd * (L[0] + L[1] + L[2] + L[3]);
    else driven = (1 - lsd) * 2 * Math.min(L[2], L[3]) + lsd * (L[2] + L[3]);
    const tractionLimit = this.tireMu * grip * driven * 1.1;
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
    // Scia: dietro un autobus o un camion l'aria spinge meno contro
    const drag = this.dragCoeff * (1 - 0.45 * this.draft);
    const fx = drive - drag * this.u * Math.abs(this.u);
    this.u += (fx / this.mass) * dt;
    // Pendenza: in salita si rallenta, in discesa si prende velocità. Da fermi
    // col freno (o il freno a mano) l'auto resta dove è.
    if (this.slopeAcc && !(Math.abs(this.u) < 0.3 && (input.brake > 0.1 || this.handbrake))) {
      this.u += this.slopeAcc * dt;
    }

    // Resistenze che frenano senza mai invertire il moto: rotolamento, freno
    // motore a gas rilasciato, attrito delle gomme che tengono la curva,
    // freno di servizio (4 ruote) e freno a mano (solo posteriore: circa il
    // 42% del peso su ruote bloccate che strisciano, ~0,35 g).
    let brakeForce = this.rollingResistance * (1 + Math.abs(this.u) / 45) + this.surfaceRoll * (1 - 0.6 * this.offroad) + punctures * 0.04 * this.mass * G;
    // Freno motore: più forte nelle marce basse e ad alti giri
    if (Math.abs(input.throttle) < 0.02 && this.engineOn) {
      const rpmN = clamp((this.rpm - this.idleRpm) / (this.maxRpm - this.idleRpm), 0, 1);
      brakeForce += this.engineBraking * this.gearForceFactor(Math.max(1, this.gear)) * (0.35 + 0.9 * rpmN);
    }
    // In derapata la curva "costa" meno: è la scivolata a fare il lavoro
    const latAccel = Math.min(Math.abs(this.u * this.r), this.tireMu * G * grip * this.corneringGrip);
    brakeForce += this.corneringDrag * (1 - 0.7 * d) * this.mass * latAccel;
    // Ruote bloccate strisciano: frenano un po' meno di quelle che girano
    // freni caldi dopo frenate lunghe e forti: frenano meno (si raffreddano piano)
    this.brakeTemp = Math.max(0, Math.min(1, this.brakeTemp + input.brake * Math.abs(this.u) * 0.0025 * dt - 0.04 * dt));
    const fade = 1 - 0.35 * Math.max(0, this.brakeTemp - 0.6) / 0.4;
    brakeForce += input.brake * this.maxBrakeForce * Math.min(1, grip + 0.1) * (this.wheelsLocked ? 0.85 : 1) * fade;
    // Freno a mano: posteriore bloccato. In derapata frena meno (la coda
    // scivola di lato), da dritto frena sulle ruote posteriori (~0,35 g).
    if (this.handbrake) {
      const sideways = Math.min(1, Math.abs(slip) / 0.4);
      brakeForce += (this.a / this.wheelbase) * this.mass * G * this.tireMu * (0.8 - 0.45 * sideways);
    }
    const dv = (brakeForce / this.mass) * dt;
    if (Math.abs(this.u) <= dv) this.u = 0;
    else this.u -= Math.sign(this.u) * dv;

    // Da quasi fermi e senza gas, fermati del tutto (niente strisciamenti)
    if (Math.abs(this.u) < 0.08 && Math.abs(input.throttle) < 0.02 && Math.abs(this.slopeAcc) < 0.4) {
      this.u *= 0.5;
      if (Math.abs(this.u) < 0.02) this.u = 0;
    }

    // Accelerazioni (smorzate) per carico, sospensioni e suoni
    const axNow = (this.u - uBefore) / dt;
    this.ax += (axNow - this.ax) * Math.min(1, 10 * dt);
    this.ay += (this.u * this.r - this.ay) * Math.min(1, 10 * dt);

    this.updateHeave(dt);
    if (this.isBike) this.updateBike(dt, slip, input);
    else this.updateRoll(dt);

    // --- Integrazione posizione nel riferimento mondo (x=est, y=nord) ---
    const s = Math.sin(this.theta);
    const c = Math.cos(this.theta);
    this.x += (this.u * s + this.v * c) * dt;
    this.y += (this.u * c - this.v * s) * dt;
  }

  // Molla e ammortizzatore della cassa dopo un sobbalzo (solo l'aspetto e
  // un attimo di aderenza in meno).
  updateHeave(dt) {
    const k = 120 + 160 * this.setup.springs; // più rigida = oscilla più veloce
    const c = 9 + 6 * this.setup.springs;
    this.heaveVel += (-k * this.heave - c * this.heaveVel) * dt;
    this.heave += this.heaveVel * dt;
    if (this.underScrape > 0) this.underScrape -= dt;
  }

  // Sobbalzo: strength in m/s di spinta verso l'alto (dosso ~0,8, tombino ~0,3).
  bump(strength) {
    this.heaveVel += strength;
    this.bumpCount += 1;
    this.lastBump = strength;
    if (strength > 0.6) this.bumpTimer = Math.max(this.bumpTimer, 0.12 + strength * 0.08);
    // Auto bassa e dosso preso forte: tocca sotto
    if (this.setup.height < 0.3 && strength > 0.5) this.underScrape = 0.4;
  }

  // Cordolo: salto della ruota, un po' di velocità persa; preso di traverso
  // può bucare la gomma o far ribaltare.
  curbHit(side, lateralSpeed) {
    const speed = Math.hypot(this.u, this.v);
    this.bump(0.5 + Math.min(1.2, speed / 25));
    this.u *= 0.97;
    this.bumpTimer = Math.max(this.bumpTimer, 0.25);
    const out = { puncture: -1 };
    if (speed * 3.6 > 45 && Math.random() < 0.35 + lateralSpeed * 0.05) {
      const i = side > 0 ? (Math.random() < 0.5 ? 1 : 3) : Math.random() < 0.5 ? 0 : 2;
      if (!this.punctured[i]) {
        this.punctured[i] = true;
        out.puncture = i;
      }
    }
    // Scivolando di lato contro il cordolo il cordolo fa da sgambetto
    if (lateralSpeed > 6 && !this.isBike) this.tip(Math.sign(this.v) || side, (lateralSpeed - 5) * 0.35);
    return out;
  }

  // Spinta che solleva un lato: dir +1 verso destra, -1 verso sinistra.
  tip(dir, rate) {
    if (this.overturned) return;
    if (this.roll <= 0.001) this.rollSide = dir;
    if (dir === this.rollSide) this.rollRate += rate;
  }

  // Ribaltamento: finché le ruote toccano, la cassa sta sulle sospensioni.
  // Se la spinta laterale supera la stabilità (carreggiata/2 sopra
  // l'altezza del baricentro) un lato si stacca e può andare oltre.
  updateRoll(dt) {
    const h = this.cgHeight;
    const t2 = this.track / 2;
    // curva a destra (acc. +): la cassa spinge verso sinistra, si alza la destra
    if (this.roll <= 0 && this.rollRate <= 0) {
      this.roll = 0;
      this.rollRate = 0;
      // Oltre la stabilità statica (con margine, le gomme cedono prima)
      if (Math.abs(this.tireLatAcc) > (G * t2 * 1.25) / h) {
        this.rollSide = -Math.sign(this.tireLatAcc);
        this.rollRate = 0.4;
      }
      return;
    }
    const phi = this.roll;
    const ay = Math.max(0, -this.tireLatAcc * this.rollSide);
    const inertia = 1.2 * (h * h + t2 * t2);
    const acc = (ay * (t2 * Math.sin(phi) + h * Math.cos(phi)) - G * (t2 * Math.cos(phi) - h * Math.sin(phi))) / inertia;
    this.rollRate += acc * dt;
    this.roll += this.rollRate * dt;
    if (this.roll <= 0) {
      // ricade sulle ruote
      if (this.rollRate < -1.2) this.bump(Math.min(1.5, -this.rollRate * 0.4));
      this.roll = 0;
      this.rollRate = 0;
    }
    if (this.roll > 1.35) {
      this.overturned = true;
      // Veloce: si rotola fino a finire sul tetto; piano: resta su un fianco
      this.rollSettle = Math.hypot(this.u, this.v) > 9 || this.rollRate > 3 ? Math.PI : Math.PI / 2;
      this.rollRate = Math.max(this.rollRate, 2.5);
    }
  }

  // Auto capovolta o moto a terra: striscia e si ferma.
  stepWreck(dt) {
    this.rpm += (0 - this.rpm) * Math.min(1, 3 * dt);
    this.wheelSpin = 0;
    const speed = Math.hypot(this.u, this.v);
    const dec = 0.65 * G * dt;
    const k = speed > dec ? (speed - dec) / speed : 0;
    this.u *= k;
    this.v *= k;
    this.r *= Math.max(0, 1 - 2.5 * dt);
    if (this.overturned) {
      if (this.roll < this.rollSettle) {
        this.roll = Math.min(this.rollSettle, this.roll + this.rollRate * dt);
        this.rollRate = Math.max(1.2, this.rollRate - 2 * dt);
      }
    }
    if (this.fallen) {
      this.fallTimer += dt;
      this.lean += (Math.sign(this.lean || 1) * 1.45 - this.lean) * Math.min(1, 6 * dt);
    }
    this.theta += this.r * dt;
    const s = Math.sin(this.theta);
    const c = Math.cos(this.theta);
    this.x += (this.u * s + this.v * c) * dt;
    this.y += (this.u * c - this.v * s) * dt;
    this.ax = 0;
    this.ay = 0;
    this.tireLatAcc = 0;
    this.drift = 0;
  }

  // Moto: si piega in curva quanto serve; se le gomme scivolano troppo o
  // si frena di traverso, si cade.
  updateBike(dt, slip, input) {
    const target = Math.atan2(this.tireLatAcc, G);
    this.lean += (clamp(target, -0.95, 0.95) - this.lean) * Math.min(1, 7 * dt);
    const speed = Math.hypot(this.u, this.v);
    const tooMuch = Math.abs(slip) > 0.32 && speed > 5;
    const locked = this.wheelsLocked && Math.abs(this.steer) > 0.15 && speed > 6;
    if (tooMuch || locked) this.fall();
  }

  fall() {
    if (this.fallen) return;
    this.fallen = true;
    this.fallTimer = 0;
    if (Math.abs(this.lean) < 0.2) this.lean = (Math.sign(this.v) || 1) * 0.2;
  }

  // Rimette in piedi l'auto capovolta (o rialza la moto) dove si trova.
  rightUp() {
    this.overturned = false;
    this.fallen = false;
    this.roll = 0;
    this.rollRate = 0;
    this.lean = 0;
    this.u = this.v = this.r = 0;
    this.fallTimer = 0;
  }

  // Ripara tutto (respawn, officina).
  repairAll() {
    this.wheelDamage = [0, 0, 0, 0];
    this.punctured = [false, false, false, false];
    this.rightUp();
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

  // Velocità nel mondo [vx, vy].
  worldVelocity() {
    const c = Math.cos(this.theta);
    const s = Math.sin(this.theta);
    return [this.u * s + this.v * c, this.u * c - this.v * s];
  }

  setWorldVelocity(vx, vy) {
    const c = Math.cos(this.theta);
    const s = Math.sin(this.theta);
    this.u = vx * s + vy * c;
    this.v = vx * c - vy * s;
  }

  // Applica un urto: spinge l'auto fuori lungo `mtv` [mx,my] e riduce la velocità.
  // opts.material: "palazzo", "muro", "recinzione", "siepe", "acqua", "veicolo"…
  // opts.mass e opts.vel: massa (kg) e velocità [vx,vy] dell'altro, se si muove.
  // Restituisce { dv: [vx,vy] variazione di velocità dell'altro, broken, vn }.
  applyImpact(mtv, opts) {
    const o = opts || {};
    const material = o.material || "muro";
    const otherMass = o.mass || Infinity;
    const share = otherMass === Infinity ? 1 : otherMass / (this.mass + otherMass);
    this.x += mtv[0] * share;
    this.y += mtv[1] * share;
    const result = { dv: [0, 0], broken: false, vn: 0, share };

    const mLen = Math.hypot(mtv[0], mtv[1]);
    if (mLen < 1e-6) return result;
    const nx = mtv[0] / mLen;
    const ny = mtv[1] / mLen;

    // Velocità nel mondo
    let [worldVx, worldVy] = this.worldVelocity();
    const ov = o.vel || [0, 0];
    // La normale `n` punta fuori dall'ostacolo: vn < 0 = l'auto ci va contro.
    const vn = (worldVx - ov[0]) * nx + (worldVy - ov[1]) * ny;
    result.vn = vn;
    if (vn < 0) {
      // Recinzione presa forte: cede. L'auto perde solo un po' di velocità.
      if (material === "recinzione" && -vn > 10) {
        result.broken = true;
        worldVx -= vn * nx * 0.25;
        worldVy -= vn * ny * 0.25;
        this.setWorldVelocity(worldVx, worldVy);
        this.recordImpact(-vn * 0.4, material);
        return result;
      }
      // Siepe: frena morbida, senza rimbalzo
      const restitution = material === "siepe" ? 0 : material === "veicolo" ? 0.3 : 0.25;
      let jn;
      if (otherMass === Infinity) {
        jn = -vn * (1 + restitution); // variazione della mia velocità lungo n
      } else {
        // urto tra due masse: ciascuno cambia velocità in proporzione all'altro
        jn = (-vn * (1 + restitution) * otherMass) / (this.mass + otherMass);
        const jo = (-vn * (1 + restitution) * this.mass) / (this.mass + otherMass);
        result.dv = [-nx * jo, -ny * jo];
      }
      worldVx += jn * nx;
      worldVy += jn * ny;
      // Componente lungo l'ostacolo: l'attrito dello strisciamento ne toglie
      // tanto più quanto più l'urto è frontale. Di striscio si scivola via.
      const tx = -ny;
      const ty = nx;
      const vt = (worldVx - ov[0]) * tx + (worldVy - ov[1]) * ty;
      const speed = Math.hypot(this.u, this.v);
      const frontal = speed > 0.1 ? clamp(-vn / speed, 0, 1) : 1;
      let keep = 0.92 - 0.42 * frontal; // di striscio 92%, frontale 50%
      if (material === "siepe") keep = Math.min(keep, 0.7);
      if (otherMass !== Infinity) keep = 1 - (1 - keep) * (otherMass / (this.mass + otherMass));
      worldVx += vt * tx * (keep - 1);
      worldVy += vt * ty * (keep - 1);

      // Una siepe o un'auto leggera fanno meno male di un muro
      const felt = material === "siepe" ? -vn * 0.3 : otherMass !== Infinity ? -vn * Math.min(1, (2 * otherMass) / (this.mass + otherMass)) : -vn;
      if (this.collisionCooldown <= 0 || felt > this.lastImpact) this.recordImpact(felt, material);
      this.scrape = material === "siepe" ? 0 : Math.abs(vt) * keep;
      this.scrapeAge = 0;
      // Urto frontale: l'auto si gira un poco seguendo il muro
      this.r *= 0.4 + 0.5 * (1 - frontal);
      // Urto di lato forte: un lato si solleva
      const right = [Math.cos(this.theta), -Math.sin(this.theta)];
      const sideN = nx * right[0] + ny * right[1]; // + = spinto verso destra
      if (!this.isBike && Math.abs(sideN) > 0.7 && felt > 8) this.tip(Math.sign(sideN), (felt - 7) * 0.12);
      // Moto: un urto vero fa cadere
      if (this.isBike && felt > 4) this.fall();
    }

    const before = this.worldVelocity();
    this.lastDv = [worldVx - before[0], worldVy - before[1]];
    // Torna al riferimento auto
    this.setWorldVelocity(worldVx, worldVy);
    this.collisionCooldown = 0.12;
    return result;
  }

  recordImpact(strength, material) {
    this.lastImpact = strength;
    this.lastImpactMaterial = material;
    this.impactCount += 1;
  }

  // Punto d'urto (metri locali) per scintille e ammaccature. Danneggia la
  // ruota più vicina se l'urto è forte.
  setImpactPoint(x, y) {
    this.lastImpactPoint = [x, y];
    // urto lontano dal centro: l'auto gira (come una spinta su uno spigolo)
    const lx = x - this.x;
    const ly = y - this.y;
    const [dvx, dvy] = this.lastDv;
    const cross = lx * dvy - ly * dvx; // + = antiorario nel mondo
    const k = this.halfLength * this.halfLength * 0.9 + 0.5;
    this.r = Math.max(-3, Math.min(3, this.r - (cross / k) * 0.6));
    this.lastDv = [0, 0];
  }

  // Ruota più vicina a un punto del mondo (0..3).
  nearestWheel(px, py) {
    const s = Math.sin(this.theta);
    const c = Math.cos(this.theta);
    const dx = px - this.x;
    const dy = py - this.y;
    const along = dx * s + dy * c;
    const lat = dx * c - dy * s;
    return (along >= 0 ? 0 : 2) + (lat >= 0 ? 1 : 0);
  }
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

window.CarPhysics = CarPhysics;
