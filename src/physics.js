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
      esc: false, // 1.1.0: controllo di stabilità (corregge il sovrasterzo)
    };

    // Assetto (Garage): tutto 0..1, 0,5 = di serie
    // 1.1.0: drive "serie"/"fwd"/"rwd"/"awd", brakeBias 0..1 (0 davanti,
    // 1 dietro), gears 0..1 (0 corti, 1 lunghi), cargo 0..1 del carico massimo.
    // Se mancano (impostazioni vecchie) valgono quelli di serie: vedi setupValue.
    this.setup = { springs: 0.5, arb: 0.5, height: 0.5, lsd: 0.5, drive: "serie", brakeBias: 0.5, gears: 0.5 };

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
    this.wheelie = 0; // rad, ruota anteriore sollevata (impennata)
    this.wheelieRate = 0;

    // 0.7.0 — stati interni in più (tutti facoltativi per chi legge)
    this.surfaceGripEff = 1; // aderenza della superficie, con il passaggio graduale
    this.surfaceRollEff = 0; // resistenza della superficie, con il passaggio graduale
    this.loadAx = 0; // accelerazione longitudinale "sentita" dalle sospensioni
    this.loadAy = 0; // accelerazione laterale "sentita" dalle sospensioni
    this.aeroLoad = 0; // N di deportanza sulle ruote
    this.clutch = 1; // 0..1 frizione innestata
    this.limiterTimer = 0; // s di taglio del limitatore ancora da fare
    this.tcActive = false; // controllo di trazione che sta lavorando
    this.liftOffTimer = 0; // s di sovrasterzo da rilascio
    this.prevThrottle = 0;

    // 0.8.0 — motore, usura, assetto e fondo (tutti facoltativi per chi legge)
    this.throttleLag = 0.08; // s di risposta dell'acceleratore (diesel e turbo più lenti)
    this.throttleEff = 0; // acceleratore "sentito" dal motore, con il ritardo
    this.engineInertia = 1; // >1 volano pesante (sale e scende di giri piano)
    this.engineTemp = 0; // 0 motore freddo … 1 in temperatura (minimo più alto da freddo)
    this.hillHold = 0; // s di partenza assistita in salita ancora attivi
    this.loadSlope = 0; // componente della pendenza "sentita" dalle sospensioni (m/s²)
    this.launchPrep = false; // fermi col freno a mano e gas: giri liberi, frizione aperta
    this.launchTimer = 0; // s di partenza "a frizione lasciata" dopo il freno a mano
    this.tireWear = 0; // 0..1 usura delle gomme (strisciando si consumano)
    this.brakeWear = 0; // 0..1 usura delle pastiglie
    this.roughness = 0; // 0..1 vibrazione del fondo (pavé, sterrato, ruote storte)
    this.pitch = 0; // rad, beccheggio della cassa (+ = muso su, in accelerazione)
    this.bodyRoll = 0; // rad, rollio della cassa (+ = lato destro più basso)
    this.surfaceWet = 0; // 0..1 quanto il fondo è bagnato (stimato dall'aderenza)

    // 1.0.0 — sterzo da tastiera e cambio (tutti facoltativi per chi legge)
    this.keySteerTime = 0.3; // s per arrivare, da tastiera e in velocità, alla sterzata utile
    this.keySteer = 0; // 1 = lo sterzo arriva da tasti (0 o ±1 a scatti), 0 = analogico
    this.steerIn = 0; // comando di sterzo dopo la rampa della tastiera (-1..1)
    this.steerRawPrev = 0;

    // 1.1.0 — novità della fisica (tutte facoltative per chi legge)
    // Potenza massima alle ruote (kW, 0 = nessun limite): sopra una certa
    // velocità la spinta cala come P/v e la velocità massima la decide l'aria,
    // non una spinta costante.
    this.powerKw = 0;
    // Nitro: carica 0..1, acceso mentre si tiene il tasto (input.nitro)
    this.nitro = { charge: 1, active: false };
    this.boost = 0; // 0..1 pressione del turbo stimata (per il fischio)
    this.escActive = false; // controllo di stabilità che sta correggendo
    // Carico (furgone): kg nel vano; massa e baricentro "a vuoto" del mezzo
    this.cargo = 0;
    this.cargoMax = 0;
    this.massBase = this.mass;
    this.cgBase = this.cgHeightBase;
    this.aBase = this.a;
    this.yawInertiaBase = this.yawInertia;
    this.cargoSetup = null;
    this.canTow = false; // può agganciare il rimorchio (furgone, fuoristrada)
    this.trailer = null; // { attached, x, y, theta, length, width, ... }
    // Binari del tram sotto le ruote (0..1), impostato dal gioco
    this.onRails = 0;
    // Salti: altezza da terra (m) e velocità verticale relativa al suolo
    this.airborne = false;
    this.airHeight = 0;
    this.airVz = 0; // m/s verticale dell'auto (mondo)
    this.groundVz = 0; // m/s verticale del suolo sotto l'auto
    this.gradeSmooth = 0;
    this.gradeUpRecent = 0;
    this.airTime = 0; // s dell'ultimo salto (si legge all'atterraggio)
    this.landCount = 0; // cresce a ogni atterraggio (suoni, effetti)
  }

  // 1.1.0 — Assetto con i valori di serie se mancano (le impostazioni salvate
  // prima della 1.1 non hanno i campi nuovi).
  setupValue(key, def) {
    const s = this.setup || {};
    const v = s[key];
    return typeof def === "number" ? (Number.isFinite(v) ? clamp(v, 0, 1) : def) : v == null ? def : v;
  }

  // Trazione che si usa adesso: quella scelta nell'assetto (setup.drive:
  // "fwd" anteriore, "rwd" posteriore, "awd" integrale) o, con "serie" o
  // senza scelta, quella del mezzo. La moto spinge sempre dietro.
  driveType() {
    if (this.isBike) return "rwd";
    const d = this.setupValue("drive", "serie");
    return d === "fwd" || d === "rwd" || d === "awd" ? d : this.drivetrain || "rwd";
  }

  // Rapporti del cambio (setup.gears 0..1): 0 corti (scatto), 1 lunghi
  // (velocità), 0,5 di serie. Restituisce il fattore sulle velocità di marcia.
  gearScale() {
    return 1 + (this.setupValue("gears", 0.5) - 0.5) * 0.3;
  }

  // Carico nel vano (kg): più massa, baricentro più alto e più indietro,
  // gira più pigro. I freni sono fatti per il pieno carico, ma non del tutto.
  setCargo(kg) {
    const max = this.cargoMax || 0;
    const c = clamp(Number.isFinite(kg) ? kg : 0, 0, max);
    this.cargo = c;
    const mB = this.massBase || this.mass;
    this.mass = mB + c;
    const share = c / mB;
    this.cgHeightBase = (mB * this.cgBase + c * (this.cgBase + 0.2)) / this.mass;
    this.a = clamp((mB * this.aBase + c * (this.aBase + 0.6)) / this.mass, 0.3, this.wheelbase - 0.3);
    this.b = this.wheelbase - this.a;
    this.yawInertia = this.yawInertiaBase * (1 + 0.45 * share);
    this.maxBrakeForce = 0.95 * this.tireMu * G * (mB + 0.75 * c);
    this.rollingResistance = 0.013 * this.mass * G;
    this.engineBraking = 0.06 * this.mass * G;
    return c;
  }

  // Rimorchio (carrello a un asse) agganciato dietro. Solo i mezzi che possono
  // trainare (furgone, fuoristrada) e quasi fermi. Restituisce true se agganciato.
  attachTrailer(opts) {
    if (!this.canTow || this.isBike || this.overturned) return false;
    if (Math.hypot(this.u, this.v) > 2) return false;
    const o = opts || {};
    const length = o.length || 3.0; // cassone (m)
    const width = o.width || 1.7;
    const drawbar = 1.1; // timone: dal gancio al cassone (m)
    this.trailer = {
      attached: true,
      length,
      width,
      drawbar,
      axle: drawbar + length * 0.55, // dal gancio all'asse (m)
      mass: o.mass || 650, // kg, carrello carico
      theta: this.theta,
      omega: 0,
      x: 0,
      y: 0,
      hitch: [0, 0],
      sway: 0, // 0..1 quanto sta ondeggiando
      jackknife: false, // piegato al massimo angolo
    };
    this.placeTrailer();
    return true;
  }

  detachTrailer() {
    if (!this.trailer) return false;
    this.trailer = null;
    return true;
  }

  // Angolo tra rimorchio e auto (rad, + = rimorchio girato verso destra
  // rispetto all'auto).
  trailerAngle() {
    if (!this.trailer) return 0;
    return Math.atan2(Math.sin(this.trailer.theta - this.theta), Math.cos(this.trailer.theta - this.theta));
  }

  // Posizione del gancio e del centro del cassone dal suo angolo.
  placeTrailer() {
    const t = this.trailer;
    if (!t) return;
    const s = Math.sin(this.theta);
    const c = Math.cos(this.theta);
    const back = this.halfLength + 0.3;
    t.hitch = [this.x - s * back, this.y - c * back];
    const ts = Math.sin(t.theta);
    const tc = Math.cos(t.theta);
    const d = t.drawbar + t.length / 2;
    t.x = t.hitch[0] - ts * d;
    t.y = t.hitch[1] - tc * d;
  }

  // Ingombro del cassone del rimorchio, nello stesso formato di getShape
  // (per le collisioni con i palazzi). null se non c'è.
  trailerShape() {
    const t = this.trailer;
    if (!t || !t.attached) return null;
    const s = Math.sin(t.theta);
    const c = Math.cos(t.theta);
    const fwd = [s, c];
    const right = [c, -s];
    const hl = t.length / 2;
    const hw = t.width / 2;
    const corners = [];
    for (const [fl, rl] of [
      [1, 1],
      [1, -1],
      [-1, -1],
      [-1, 1],
    ]) {
      corners.push([t.x + fwd[0] * hl * fl + right[0] * hw * rl, t.y + fwd[1] * hl * fl + right[1] * hw * rl]);
    }
    const perimeter = [];
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = corners[i];
      const [bx, by] = corners[(i + 1) % 4];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
      for (let k = 0; k < n; k++) perimeter.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
    }
    return { x: t.x, y: t.y, fwd, right, halfLength: hl, halfWidth: hw, corners, perimeter, vel: this.worldVelocity() };
  }

  // Il cassone tocca un palazzo: si gira attorno al gancio per uscirne (la
  // parte di lato) e la parte lungo il rimorchio ferma l'auto (in retro contro
  // un muro). mtv come in collideCarPolygon. Restituisce l'urto (m/s).
  trailerPush(mtv) {
    const t = this.trailer;
    if (!t || !t.attached || !mtv) return 0;
    const mx = mtv[0];
    const my = mtv[1];
    if (!Number.isFinite(mx) || !Number.isFinite(my)) return 0;
    const ts = Math.sin(t.theta);
    const tc = Math.cos(t.theta);
    const along = mx * ts + my * tc; // + = spinto verso il gancio
    const side = mx * tc - my * ts; // + = spinto verso la destra del rimorchio
    // di lato: ruota attorno al gancio (il cassone è a circa metà timone+cassone)
    const arm = t.drawbar + t.length * 0.6;
    t.theta -= clamp(side / arm, -0.3, 0.3);
    t.omega *= 0.3;
    // lungo il rimorchio: spinge tutta l'auto (solo se va contro il muro)
    let hit = 0;
    if (Math.abs(along) > 0.01) {
      const [vx, vy] = this.worldVelocity();
      const vn = vx * ts + vy * tc; // velocità lungo il rimorchio (+ verso il gancio)
      if (along > 0 && vn < 0) {
        hit = -vn;
        this.setWorldVelocity(vx - vn * ts * 1.1, vy - vn * tc * 1.1);
      }
      this.x += ts * along;
      this.y += tc * along;
    }
    this.placeTrailer();
    if (hit > 1.5) this.recordImpact(hit * 0.6, "muro");
    return hit;
  }

  // Dinamica del rimorchio (dopo che l'auto si è mossa). L'asse del
  // carrello non scivola di lato finché le gomme tengono: il cassone segue il
  // gancio (vincolo cinematico); la sua inerzia lo fa arrivare in ritardo e,
  // veloci, lo smorzamento cala: oltre i 90-100 km/h una sterzata brusca lo
  // fa ondeggiare e tira la coda dell'auto da un lato e dall'altro.
  updateTrailer(dt) {
    const t = this.trailer;
    if (!t || !t.attached) return;
    if (!Number.isFinite(t.theta)) t.theta = this.theta;
    if (!Number.isFinite(t.omega)) t.omega = 0;
    const s = Math.sin(this.theta);
    const c = Math.cos(this.theta);
    const back = this.halfLength + 0.3;
    // velocità del gancio nel mondo: auto + rotazione attorno al baricentro
    // gancio = centro − fwd·back; con theta orario da nord d(fwd)/dθ =
    // (cos, −sin) = destra, quindi la velocità del gancio è v − r·back·destra
    const [vx, vy] = this.worldVelocity();
    const hx = vx - this.r * back * c;
    const hy = vy + this.r * back * s;
    const ts = Math.sin(t.theta);
    const tc = Math.cos(t.theta);
    // componente del moto del gancio di traverso al rimorchio
    const lat = hx * tc - hy * ts; // + = verso la destra del rimorchio
    const Lt = t.axle;
    const speed = Math.hypot(hx, hy);
    const omegaKin = lat / Lt; // il rimorchio ruota per seguire il gancio
    // gomme del carrello: più lente a raddrizzarlo quando l'aderenza è bassa
    const grip = clamp(this.surfaceGripEff * (1 - 0.75 * clamp(this.aquaplane, 0, 1)), 0.2, 1.2);
    // veloci le gomme del carrello smorzano meno (oltre gli 80 km/h circa):
    // l'ondeggiamento dura di più, come un carrello vero preso troppo forte
    const K = 7 * grip * clamp(1 - (speed - 22) / 40, 0.45, 1);
    const prevOmega = t.omega;
    t.omega += (omegaKin - t.omega) * Math.min(1, K * dt);
    if (this.airborne) t.omega = prevOmega;
    t.theta += t.omega * dt;
    // angolo massimo (timone contro il paraurti): oltre si piega con l'auto
    let ang = Math.atan2(Math.sin(t.theta - this.theta), Math.cos(t.theta - this.theta));
    const maxAng = 1.35;
    t.jackknife = Math.abs(ang) >= maxAng;
    if (t.jackknife) {
      ang = Math.sign(ang) * maxAng;
      t.theta = this.theta + ang;
      t.omega = this.r;
      // in retro piegato: le gomme strisciano, si rallenta
      if (this.u < 0) this.u *= Math.max(0, 1 - 3 * dt);
    }
    // ondeggiamento letto da chi disegna o suona (0..1)
    const swayNow = clamp(Math.abs(t.omega - omegaKin) * (speed / 25), 0, 1);
    t.sway += (swayNow - t.sway) * Math.min(1, 4 * dt);
    // Reazione sul gancio: il rimorchio che gira spinge la coda dell'auto di
    // lato (forza ≈ massa · braccio · accelerazione angolare), smorzata.
    if (!this.airborne && speed > 3) {
      const alpha = (t.omega - prevOmega) / dt;
      const arm = Lt * 0.5;
      // il gancio spinge il timone verso la destra del rimorchio con m·braccio·α:
      // sull'auto arriva la reazione, opposta (+ = auto spinta a destra del rimorchio)
      const F = -clamp(t.mass * arm * alpha, -t.mass * 6, t.mass * 6) * 0.5;
      if (Number.isFinite(F)) {
        // in direzione "destra del rimorchio", nel riferimento auto
        const fxw = F * tc;
        const fyw = -F * ts;
        const fLat = fxw * c - fyw * s; // + = verso la destra dell'auto
        this.v += (fLat / this.mass) * dt;
        // momento sul baricentro: il gancio è dietro, spingerlo a destra gira il muso a sinistra
        const I = (this.mass * (this.halfLength * this.halfLength + this.halfWidth * this.halfWidth)) / 3 * Math.max(0.5, this.yawInertia);
        this.r = clamp(this.r - ((fLat * back) / I) * dt, -3, 3);
      }
      // Frenando, il carrello senza freni spinge sul gancio lungo il suo asse:
      // se è già piegato, la spinta di traverso piega ancora di più (rischio
      // di "coltello" frenando forte in curva).
      if (this.ax < -1 && this.u > 3) {
        const push = t.mass * -this.ax * 0.5;
        // rimorchio girato a destra (ang > 0): la spinta lungo il suo asse ha
        // una parte verso la destra dell'auto, sul gancio dietro: la coda va a
        // destra e il muso a sinistra (r cala), e l'angolo cresce ancora
        const latPush = push * Math.sin(ang);
        const I2 = (this.mass * (this.halfLength * this.halfLength + this.halfWidth * this.halfWidth)) / 3 * Math.max(0.5, this.yawInertia);
        if (Number.isFinite(latPush)) this.r = clamp(this.r - ((latPush * back) / I2) * dt, -3, 3);
      }
    }
    this.placeTrailer();
  }

  // Salto: spinta verso l'alto (m/s) da una rampa naturale o un cordolo preso forte.
  launch(vz) {
    if (!(vz > 0.2) || this.overturned || this.fallen) return;
    if (!this.airborne) {
      this.airborne = true;
      this.airHeight = 0.001;
      this.airVz = this.groundVz + vz;
      this.airTime = 0;
    } else {
      this.airVz += vz * 0.5;
    }
  }

  // Suolo sotto l'auto: la pendenza (car.grade, dal gioco) dice quanto il
  // terreno sale o scende alla velocità attuale. Su una cresta il terreno
  // scende più svelto di quanto la gravità tiri giù l'auto: le ruote si
  // staccano (solo pendenze vere, niente dossi artificiali). In volo niente
  // sterzo, gas o freni: si atterra con un sobbalzo.
  updateAir(dt) {
    // la pendenza arriva a scatti (ogni 0,2 s): qui si smussa
    const g = Number.isFinite(this.grade) ? clamp(this.grade, -0.4, 0.4) : 0;
    if (!Number.isFinite(this.gradeSmooth)) this.gradeSmooth = g;
    this.gradeSmooth += (g - this.gradeSmooth) * Math.min(1, dt / 0.3);
    const gs = this.gradeSmooth;
    // salita più ripida dell'ultimo secondo (nel verso di marcia)
    const upNow = this.u >= 0 ? gs : -gs;
    if (!Number.isFinite(this.gradeUpRecent)) this.gradeUpRecent = 0;
    this.gradeUpRecent = Math.max(upNow, this.gradeUpRecent - dt * 0.1);
    const vg = (this.u * gs) / Math.sqrt(1 + gs * gs);
    const prevVg = Number.isFinite(this.groundVz) ? this.groundVz : vg;
    this.groundVz = Number.isFinite(vg) ? vg : 0;
    if (!this.airborne) {
      // le sospensioni si allungano un poco prima di staccarsi (×1,5 g); le
      // quote vengono dalle curve di livello (ogni 10 m): per non inventare
      // salti dove la strada è solo un po' irregolare servono velocità
      // (oltre 54 km/h) e una cresta vera, da una salita di almeno il 6%.
      const groundAcc = (this.groundVz - prevVg) / dt;
      if (groundAcc < -G * 1.5 && Math.abs(this.u) > 15 && this.gradeUpRecent > 0.06 && !this.overturned && !this.fallen) {
        this.airborne = true;
        this.airHeight = 0.001;
        this.airVz = prevVg;
        this.airTime = 0;
      } else {
        this.airVz = this.groundVz;
        this.airHeight = 0;
        return;
      }
    }
    this.airTime += dt;
    this.airVz -= G * dt;
    this.airHeight += (this.airVz - this.groundVz) * dt;
    if (!Number.isFinite(this.airHeight) || !Number.isFinite(this.airVz)) {
      this.airHeight = 0;
      this.airVz = this.groundVz;
    }
    if (this.airHeight <= 0 || this.airTime > 4) {
      // atterraggio: colpo proporzionale alla velocità verso il suolo
      const hit = Math.max(0, this.groundVz - this.airVz);
      this.airborne = false;
      this.airHeight = 0;
      this.airVz = this.groundVz;
      this.landCount += 1;
      if (hit > 0.5) {
        this.bump(Math.min(1.6, hit * 0.35));
        this.bumpTimer = Math.max(this.bumpTimer, 0.1 + Math.min(0.3, hit * 0.05));
      }
    }
  }

  // 1.0.0 — Sterzo da tastiera. I tasti danno solo 0 o ±1: senza filtro
  // un colpetto girava subito le ruote del tutto e in velocità l'auto
  // scattava. Riconosciuti i tasti (valori 0/±1 che saltano), il comando:
  // - cresce con una rampa che parte piano e poi accelera: un colpetto è
  //   una correzione piccola, tenendo premuto si arriva alla sterzata piena;
  // - lasciato il tasto torna al centro svelto ma senza scatto;
  // - in velocità si ferma poco oltre l'angolo che le gomme reggono davvero
  //   (sul bagnato e sul ghiaccio di meno): niente muso che scivola dritto;
  // - in sbandata, il tasto di controsterzo gira le ruote di quanto serve a
  //   seguire la scivolata, non tutto (niente pendolo da correzione eccessiva).
  // Con il freno a mano o in derapata il limite non c'è: le derapate restano.
  // Joystick e volante (valori intermedi) passano senza filtro.
  shapeSteer(dt, s, input) {
    const prev = Number.isFinite(this.steerRawPrev) ? this.steerRawPrev : 0;
    this.steerRawPrev = s;
    const digital = s === 0 || s === 1 || s === -1;
    if (!digital) this.keySteer = 0;
    else if (Math.abs(s - prev) > 0.5) this.keySteer = 1;
    if (!Number.isFinite(this.steerIn)) this.steerIn = 0;
    if (!(this.keySteer > 0)) {
      this.steerIn = s;
      return s;
    }
    const absU = Math.abs(this.u);
    let target = s;
    if (s !== 0 && absU > 4) {
      const maxSteerNow = Math.max(0.01, this.maxSteerAngle * (1 - 0.45 * Math.min(1, absU / 40)));
      const slip = Math.atan2(this.v, absU);
      const counter = Math.abs(slip) > 0.08 && Math.sign(s) === Math.sign(slip) * Math.sign(this.u || 1);
      if (counter) {
        // ruote allineate alla scivolata, con un filo in più
        target = s * clamp((Math.abs(slip) * 1.15) / maxSteerNow, 0.2, 1);
      } else if (!input.handbrake && this.drift < 0.2 && this.gear !== 0 && absU > 6) {
        const aeroK = 1 + 0.25 * (this.downforce || 0) * Math.min(1, (absU / 60) * (absU / 60));
        const gripEst = clamp(this.surfaceGripEff, 0.1, 1.2) * (1 - 0.75 * clamp(this.aquaplane, 0, 1)) * aeroK;
        const latMax = this.tireMu * G * gripEst * this.corneringGrip * 1.25;
        const delta = Math.atan((latMax * this.wheelbase) / (absU * absU));
        target = s * clamp(delta / maxSteerNow, 0.12, 1);
      }
    }
    const cur = this.steerIn;
    const keyT = Math.max(0.1, this.keySteerTime || 0.3);
    const building = Math.abs(target) > Math.abs(cur) && Math.sign(target) !== -Math.sign(cur);
    let rate;
    if (building) {
      // parte a metà e accelera man mano che il volante gira
      const prog = 0.5 + 0.5 * clamp((Math.abs(cur) / Math.max(0.05, Math.abs(target))) * 2, 0, 1);
      rate = (Math.max(0.3, Math.abs(target)) / keyT) * prog;
    } else {
      rate = Math.max(0.15, Math.abs(cur)) / (keyT * 0.55);
    }
    // col freno a mano e in derapata si gira il volante di colpo
    if (input.handbrake || this.drift > 0.2) rate *= 2.2;
    // in manovra il volante risponde subito (si parcheggia senza fatica)
    const lowK = clamp(1 - absU / 6, 0, 1);
    rate = rate * (1 - lowK) + 14 * lowK;
    const step = rate * dt;
    this.steerIn = cur + clamp(target - cur, -step, step);
    if (!Number.isFinite(this.steerIn)) this.steerIn = 0;
    return this.steerIn;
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
    // 1.1.0: rapporti corti o lunghi dall'assetto (la retro resta com'è)
    const top = gear === 0 ? this.reverseTopKmh : this.gearTopKmh[gear - 1] * this.gearScale();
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
    // comando del pilota (per marce e retro) e acceleratore "sentito" dal
    // motore: la farfalla e il turbo rispondono con un piccolo ritardo, più
    // lungo sul furgone diesel, quasi nullo sulla moto. Al rilascio è più svelto.
    const cmd = this.engineOn ? input.throttle : 0;
    if (!Number.isFinite(this.throttleEff)) this.throttleEff = 0;
    const lag = Math.max(0.01, this.throttleLag || 0.08);
    const rising = Math.abs(cmd) > Math.abs(this.throttleEff) && Math.sign(cmd) !== -Math.sign(this.throttleEff);
    this.throttleEff += (cmd - this.throttleEff) * Math.min(1, ((rising ? 1 : 2.5) / lag) * dt);
    if (Math.abs(this.throttleEff - cmd) < 0.002) this.throttleEff = cmd;
    const throttle = this.throttleEff;
    if (this.shiftTimer > 0) this.shiftTimer = Math.max(0, this.shiftTimer - dt);

    // Retromarcia: si inserisce da fermi tenendo il freno/retro
    if (cmd < 0 && this.u < 0.5) {
      this.gear = 0;
    } else if (this.gear === 0 && (cmd > 0 || this.u > 0.5)) {
      this.gear = 1;
    }

    // Cambio automatico che sente la pendenza: in salita col gas tiene la
    // marcia più a lungo e scala prima (non si "siede"); in discesa senza gas
    // o frenando tiene la marcia bassa per avere freno motore.
    const grade = Number.isFinite(this.grade) ? this.grade : 0;
    const climb = grade > 0.04 && cmd > 0.4;
    const descend = grade < -0.04 && (input.brake > 0.1 || cmd < 0.05);
    let upRpm = climb ? Math.min(this.maxRpm - 250, this.upshiftRpm + 400) : descend ? this.maxRpm - 200 : this.upshiftRpm;
    // 1.0.0 — In piena curva col gas il cambio automatico tiene la marcia un
    // po' di più: una cambiata a metà curva toglie spinta di colpo e scompone
    // l'auto (come un rilascio).
    if (cmd > 0.3 && Math.abs(this.ay) > 5 && this.drift < 0.3) upRpm = Math.max(upRpm, this.maxRpm - 300);
    let downRpm = climb ? this.downshiftRpm + 700 : descend && input.brake > 0.1 ? this.downshiftRpm + 900 : this.downshiftRpm;
    // 1.0.0 — Frenata decisa: scala prima (da circa 3500 giri), così
    // all'uscita della curva si è già nella marcia giusta per ripartire.
    const hardBrakeShift = input.brake > 0.5 && kmh > 20;
    if (hardBrakeShift) downRpm = Math.max(downRpm, this.downshiftRpm + 900);
    if (!this.assists.manual && this.gear > 0 && this.shiftTimer === 0) {
      if (this.rpmInGear(this.gear, kmh) > upRpm && this.gear < this.gearTopKmh.length) {
        this.shiftUp();
      } else if (this.gear > 1 && this.rpmInGear(this.gear, kmh) < downRpm && Math.abs(this.ay) < 4) {
        // in curva il cambio automatico non scala (non scompone l'auto);
        // frenando non scala in una marcia che porterebbe il motore troppo su
        if (this.rpmInGear(this.gear - 1, kmh) < this.upshiftRpm - (hardBrakeShift ? 1200 : 600)) this.shiftDown();
      } else if (this.gear > 1 && cmd > 0.95 && this.rpmInGear(this.gear, kmh) < 3200 && this.rpmInGear(this.gear - 1, kmh) < this.upshiftRpm - 300) {
        this.shiftDown(); // kick-down: gas a fondo, una marcia in meno
      }
    }

    // Partenza col freno a mano: da fermi, freno a mano (o freno) e gas, la
    // frizione resta aperta e il motore sale di giri libero; lasciato il
    // freno a mano si parte "a frizione lasciata" da quei giri.
    const prep = this.gear >= 1 && kmh < 2 && cmd > 0.1 && (this.handbrake || input.brake > 0.3);
    if (this.launchPrep && !prep && cmd > 0.5 && kmh < 5) this.launchTimer = 0.6;
    this.launchPrep = prep;
    if (this.launchTimer > 0) this.launchTimer = Math.max(0, this.launchTimer - dt);
    if (prep) this.clutch = 0;

    // Motore che si scalda: da freddo il minimo è più alto (circa un minuto
    // e mezzo, più svelto tirando le marce)
    if (this.engineOn && this.engineTemp < 1) this.engineTemp = Math.min(1, this.engineTemp + (1 + Math.abs(throttle)) * dt / 150);
    if (!Number.isFinite(this.engineTemp)) this.engineTemp = 1;
    const idle = this.idleRpm + 350 * (1 - this.engineTemp);

    // Giri: dalle ruote, con la frizione che slitta in partenza
    const absThrottle = Math.abs(throttle);
    let target = Math.max(this.rpmInGear(this.gear, kmh), idle);
    if (this.gear <= 1 && kmh < 18) {
      const k = kmh / 18;
      target = Math.max(target, (idle + absThrottle * 2400) * (1 - k) + target * k);
    }
    target += this.wheelSpin * 1800 + this.drift * absThrottle * 900;
    // frizione aperta (fermi, in partenza): il motore gira libero col gas
    const free = prep || (this.clutch < 0.3 && kmh < 2);
    if (free) target = idle + absThrottle * (0.72 * this.maxRpm - idle);
    target = Math.min(target, this.maxRpm + 150);
    if (!this.engineOn) target = 0;
    // Inerzia del motore: un volano leggero sale e scende di giri svelto
    // (sportiva, moto), uno pesante è più pigro (furgone); senza carico
    // sale più in fretta, e senza gas scende più piano (il volano gira ancora).
    const inertia = Math.max(0.3, this.engineInertia || 1);
    const rate = (target > this.rpm ? (free ? 14 : 10) : free ? 5 : 7) / inertia;
    this.rpm += (target - this.rpm) * Math.min(1, rate * dt);

    // Limitatore a impulsi: toccato il regime massimo taglia per 60 ms, poi
    // ridà gas; così il motore "batte" sul limitatore invece di ronzare a
    // ogni passo di fisica con la spinta che si accende e si spegne.
    // (timer > 0 = taglio in corso, < 0 = finestra di 40 ms in cui spinge)
    if (this.limiterTimer > 0) {
      this.limiterTimer -= dt;
      if (this.limiterTimer <= 0) this.limiterTimer = -0.04;
    } else if (this.limiterTimer < 0) {
      this.limiterTimer = Math.min(0, this.limiterTimer + dt);
    }
    if (this.rpm >= this.maxRpm - 20 && absThrottle > 0.1 && this.limiterTimer === 0) this.limiterTimer = 0.06;
    this.limiter = this.limiterTimer > 0 && absThrottle > 0.1;

    // Frizione: da fermi si innesta in circa due decimi (partenza morbida,
    // senza strappo); in marcia è sempre innestata.
    // (dopo la partenza col freno a mano la frizione si chiude più in fretta)
    if (prep) {
      this.clutch = 0;
    } else if (this.gear <= 1 && kmh < 12) {
      if (absThrottle > 0.05) this.clutch = Math.min(1, this.clutch + (this.launchTimer > 0 ? 8 : 5.5) * dt);
      else if (kmh < 1) this.clutch = Math.max(0, this.clutch - 8 * dt);
    } else {
      this.clutch = 1;
    }

    // 1.1.0 — Turbo stimato (per il fischio): sale con gas e giri, con il
    // ritardo dell'acceleratore; al rilascio cala svelto.
    const boostT = this.engineOn ? clamp(absThrottle * clamp((this.rpm - 1800) / 2600, 0, 1), 0, 1) : 0;
    if (!Number.isFinite(this.boost)) this.boost = 0;
    this.boost += (boostT - this.boost) * Math.min(1, (boostT > this.boost ? 3 : 8) * dt);

    // 1.1.0 — Nitro: mentre si tiene il tasto, con il gas e una marcia avanti,
    // la carica (4 s piena) dà il 35% di spinta e di potenza in più; spento si
    // ricarica in circa 25 s.
    const n = this.nitro || (this.nitro = { charge: 1, active: false });
    if (!Number.isFinite(n.charge)) n.charge = 0;
    n.active = !!input.nitro && n.charge > 0.01 && cmd > 0.5 && this.gear >= 1 && this.engineOn && !prep && !this.airborne;
    if (n.active) n.charge = Math.max(0, n.charge - dt / 4);
    else if (!input.nitro) n.charge = Math.min(1, n.charge + dt / 25);
    const nitroK = n.active ? 1.35 : 1;

    if (prep || this.shiftTimer > 0 || this.limiter) return 0;
    // rapporti corti: più spinta alle ruote (e il contrario)
    let force = (throttle * this.maxEngineForce * this.torqueAt(this.rpm) * this.gearForceFactor(this.gear) * this.powerFactor * (0.4 + 0.6 * this.clutch) * nitroK) / this.gearScale();
    // 1.1.0 — Potenza massima: oltre P/v la spinta non cresce (niente spinta
    // costante fino a velocità esagerate)
    if (this.powerKw > 0 && force > 0) {
      // con i rapporti corti il motore resta più a lungo vicino al regime di
      // potenza massima: in media alle ruote ne arriva un po' di più
      const gk = this.gearScale();
      const shortK = gk < 1 ? 1 + (1 - gk) * 0.6 : 1;
      const cap = (this.powerKw * 1000 * nitroK * this.powerFactor * shortK) / Math.max(4, Math.abs(this.u));
      if (force > cap) force = cap;
    }
    return force;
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
  //
  // 0.7.0: il trasferimento segue le accelerazioni con il ritardo delle
  // sospensioni (molle morbide = la cassa ci mette di più a caricare una
  // ruota) e la deportanza si somma al carico, 45% davanti e 55% dietro.
  updateLoads(dt) {
    const m = this.mass;
    const L = this.wheelbase;
    const h = this.cgHeight;
    const t = this.track;
    const step = dt > 0 ? dt : 1 / 120;
    const rate = Math.min(1, (6 + 10 * this.setup.springs) * step);
    this.loadAx += (this.ax - this.loadAx) * rate;
    this.loadAy += (this.tireLatAcc - this.loadAy) * rate;
    if (!Number.isFinite(this.loadAx)) this.loadAx = 0;
    if (!Number.isFinite(this.loadAy)) this.loadAy = 0;
    // 0.8.0 — Pendenza: in salita le gomme spingono anche contro il peso e il
    // carico va dietro (la trazione posteriore si arrampica meglio); in
    // discesa frenando si carica ancora di più l'avantreno.
    const slope = Number.isFinite(this.slopeAcc) ? this.slopeAcc : 0;
    this.loadSlope += (slope - this.loadSlope) * rate;
    if (!Number.isFinite(this.loadSlope)) this.loadSlope = 0;
    const longAcc = this.loadAx - this.loadSlope;
    const aero = this.aeroLoad;
    const front = (m * G * this.b) / L - (m * longAcc * h) / L + aero * 0.45;
    const rear = (m * G * this.a) / L + (m * longAcc * h) / L + aero * 0.55;
    // Assetto della cassa (solo da leggere: modello 3D, camera): si siede
    // dietro accelerando, affonda davanti frenando e si inclina in curva;
    // molle e barre rigide la tengono più piatta, il baricentro alto la fa
    // inclinare di più. La moto non rolla: si piega.
    // 1.1.0: col carico le stesse molle reggono più peso e la cassa si muove di più
    const soft = (1.4 - 0.8 * this.setup.springs) * (1 + 0.6 * ((this.cargo || 0) / Math.max(1, this.massBase || this.mass)));
    const hK = h / 0.55;
    this.pitch = clamp(longAcc * 0.0045 * soft * hK, -0.07, 0.07);
    this.bodyRoll = this.isBike ? 0 : clamp(-this.loadAy * 0.006 * (soft - 0.3 * (this.setup.arb - 0.5)) * hK, -0.09, 0.09);
    // + = verso sinistra (curva a destra); la moto si piega e non trasferisce
    const latTotal = this.isBike ? 0 : (m * this.loadAy * h) / t;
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
  //
  // 0.8.0: la curva dipende dal fondo. Su prato e sterrato la gomma "ara" il
  // terreno smosso: il picco arriva più tardi e dopo cala poco (derapate
  // lunghe e controllabili, da rally); sul ghiaccio oltre il picco crolla.
  gripCurve(slipAbs) {
    const name = this.surfaceName;
    const loose = name === "prato" || name === "sterrato";
    const ice = name === "ghiaccio";
    const peak = loose ? 0.17 : 0.12;
    if (slipAbs <= peak) return 1;
    const floor = loose ? 0.9 : ice ? 0.72 : 0.82;
    const fall = loose ? 0.25 : ice ? 0.1 : 0.15;
    return floor + (1 - floor) * Math.exp(-(slipAbs - peak) / fall);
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
    // Anche gli stati "secondari" (imbardata, sterzo, cassa, moto) non
    // devono mai portarsi dietro un NaN: tornano a riposo.
    if (!Number.isFinite(this.theta)) this.theta = this.safe && Number.isFinite(this.safe.theta) ? this.safe.theta : 0;
    for (const k of ["r", "steer", "lean", "roll", "rollRate", "heave", "heaveVel", "ax", "ay", "tireLatAcc", "wheelie", "wheelieRate", "drift", "wheelSpin", "throttleEff", "pitch", "bodyRoll", "loadSlope", "hillHold", "launchTimer", "surfaceWet", "roughness", "steerIn", "steerRawPrev", "airHeight", "airVz", "groundVz", "gradeSmooth", "boost", "onRails"]) {
      if (!Number.isFinite(this[k])) this[k] = 0;
    }
    for (const k of ["tireWear", "brakeWear"]) {
      if (!Number.isFinite(this[k])) this[k] = 0;
      this[k] = clamp(this[k], 0, 1);
    }
    if (!Number.isFinite(this.rpm)) this.rpm = this.idleRpm;
    if (!Number.isFinite(this.tireTemp)) this.tireTemp = 0.6;
    if (!Number.isFinite(this.brakeTemp)) this.brakeTemp = 0;
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    this.scrapeAge += dt;
    if (this.scrapeAge > 0.08) this.scrape = 0;
    this.cgHeight = this.cgHeightBase * (0.85 + 0.3 * this.setup.height);

    // Capovolta o moto a terra: niente guida, solo attrito
    if (this.overturned || this.fallen) {
      this.stepWreck(dt);
      return;
    }
    // 1.0.0 — sterzo da tastiera con la rampa (vedi shapeSteer). L'intenzione
    // del pilota (tasto premuto o no) resta quella vera: serve a capire
    // derapate e controsterzo.
    const steerRaw = Number.isFinite(input.steer) ? clamp(input.steer, -1, 1) : 0;
    const steerShaped = this.shapeSteer(dt, steerRaw, input);
    if (steerShaped !== input.steer) input = { throttle: input.throttle, brake: input.brake, steer: steerShaped, handbrake: input.handbrake, nitro: input.nitro };
    if (this.roll > 0) input = { throttle: input.throttle * 0.3, brake: input.brake, steer: input.steer * 0.3, handbrake: input.handbrake, nitro: false };
    // 1.1.0 — carico dal menu (setup.cargo 0..1 del massimo), solo quando cambia
    const cargoSet = this.setup ? this.setup.cargo : undefined;
    if (Number.isFinite(cargoSet) && cargoSet !== this.cargoSetup) {
      this.cargoSetup = cargoSet;
      this.setCargo(clamp(cargoSet, 0, 1) * (this.cargoMax || 0));
    }
    // in volo le ruote non toccano: niente sterzo, gas e freni che contino
    this.updateAir(dt);
    const steerIntent = this.roll > 0 ? steerRaw * 0.3 : steerRaw;
    this.steerIntent = steerIntent;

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
    // 0.8.0: il ritorno al centro viene dalle gomme (coppia di
    // autoallineamento): forte in velocità, debole da quasi fermi. In
    // manovra (sotto i 15 km/h) il servosterzo è leggero e il volante gira
    // più svelto, così si parcheggia senza fatica.
    const spdAbs = Math.abs(this.u);
    const centering = Math.abs(input.steer) < 0.05 ? 1.1 + 0.8 * Math.min(1, spdAbs / 12) : 1;
    const parking = 1 + 0.6 * clamp(1 - spdAbs / 4, 0, 1);
    // 1.0.0: in retro il volante è più lento solo quando si va svelti; in
    // manovra (sotto i 5 km/h circa) gira pronto come in avanti.
    const reverseK = this.gear === 0 ? 1 - 0.3 * clamp((spdAbs - 1.5) / 3, 0, 1) : 1;
    const maxStep = ((this.steerSpeed * centering * parking * reverseK) / Math.sqrt(this.yawInertia)) * dt;
    this.steer += Math.max(-maxStep, Math.min(maxStep, steerDiff));

    this.handbrake = !!input.handbrake;

    const u = this.u;
    const absU = Math.abs(u);

    // Aderenza della strada: superficie, acqua sotto le gomme, salto
    if (this.bumpTimer > 0) this.bumpTimer -= dt;
    // Passaggio graduale tra superfici: l'aderenza non salta di colpo
    // dall'asfalto al prato (in circa un quinto di secondo, quanto serve alle
    // quattro ruote per passare il bordo); vale anche per la resistenza.
    const surfK = Math.min(1, dt / 0.18);
    this.surfaceGripEff += (this.surfaceGrip - this.surfaceGripEff) * surfK;
    this.surfaceRollEff += (this.surfaceRoll - this.surfaceRollEff) * surfK;
    if (!Number.isFinite(this.surfaceGripEff)) this.surfaceGripEff = 1;
    if (!Number.isFinite(this.surfaceRollEff)) this.surfaceRollEff = 0;
    // 0.8.0 — Fondo bagnato: il gioco abbassa l'aderenza della superficie
    // quando piove; dal confronto con quella da asciutto si capisce quanto
    // è bagnato. Su prato e sterrato bagnati si scivola sul fango: si perde
    // ancora un po' di aderenza (il 4x4 molto meno) e si affonda di più.
    const name = this.surfaceName;
    const loose = name === "prato" || name === "sterrato";
    let dryGrip = name === "prato" ? 0.55 : name === "sterrato" ? 0.7 : name === "pavé" ? 0.9 : 1;
    if (this.offroad && loose) dryGrip = 1 - (1 - dryGrip) * 0.35;
    const wetNow = name === "ghiaccio" ? 0 : clamp((1 - this.surfaceGrip / dryGrip) / 0.2, 0, 1);
    this.surfaceWet += ((Number.isFinite(wetNow) ? wetNow : 0) - this.surfaceWet) * Math.min(1, dt / 0.5);
    const mud = loose ? this.surfaceWet * (1 - 0.6 * this.offroad) : 0;
    // Vibrazione del fondo (si legge per suoni e camera; muove un poco la
    // cassa): pavé, sterrato e prato vibrano più dell'asfalto, e così una
    // ruota storta o forata.
    const roughBase = name === "pavé" ? 0.45 : name === "sterrato" ? 0.6 : name === "prato" ? 0.5 : name === "ghiaccio" ? 0.04 : 0.08;
    const dmgSum = this.wheelDamage[0] + this.wheelDamage[1] + this.wheelDamage[2] + this.wheelDamage[3];
    const nPunct = this.punctured.filter(Boolean).length;
    this.roughness = clamp(roughBase * Math.min(1, absU / 20) + (dmgSum * 0.15 + nPunct * 0.2) * Math.min(1, absU / 15), 0, 1);
    if (this.roughness > 0.05 && absU > 1) {
      this.heaveVel += (Math.random() - 0.5) * this.roughness * 30 * dt;
    }
    // Gomme: si scaldano guidando (circa mezzo minuto) fino alla temperatura
    // giusta; oltre si scaldano solo strisciando (derapate, pattinamenti,
    // ruote bloccate) e lì si surriscaldano e tengono meno. L'aria le
    // raffredda, di più in velocità.
    const slipNow = absU > 1 ? Math.abs(Math.atan2(this.v, absU)) : 0;
    const slideHeat = (Math.min(0.6, slipNow) * 0.12 + this.wheelSpin * 0.06 + (this.wheelsLocked ? 0.05 : 0)) * Math.min(1, absU / 8);
    let tt = this.tireTemp;
    if (tt < 1) tt += (absU > 3 ? 0.013 : -0.004) * dt;
    else tt -= 0.02 * (1 + absU / 40) * dt;
    // 1.0.0 — Sul bagnato l'acqua raffredda le gomme: strisciando si
    // scaldano meno (niente gomme cotte nelle derapate sotto la pioggia) e,
    // oltre la temperatura giusta, tornano giù più svelte. Sotto la
    // temperatura giusta non cambia niente (non si perde aderenza).
    const wetCool = clamp(this.surfaceWet, 0, 1);
    tt += slideHeat * (1 - 0.35 * wetCool) * dt;
    if (tt > 1) tt -= 0.02 * wetCool * dt;
    this.tireTemp = clamp(tt, 0.6, 1.3);
    const tempGrip = this.tireTemp <= 1 ? 0.9 + 0.1 * this.tireTemp : 1 - 0.25 * (this.tireTemp - 1);
    // 0.8.0 — Usura delle gomme: strisciando (derapate, pattinamenti, ruote
    // bloccate) si consumano in qualche minuto di guida cattiva; guidando
    // pulito molto più piano. Consumate del tutto tengono l'8% in meno.
    // Si rimettono nuove con la riparazione completa.
    this.tireWear = Math.min(1, this.tireWear + (slideHeat * 0.035 + absU * 1.5e-6) * dt);
    const wearGrip = 1 - 0.08 * this.tireWear;
    // Deportanza (sportiva): in N sulle ruote, 25% del peso a 216 km/h
    const aeroK = this.downforce * Math.min(1, (absU / 60) * (absU / 60));
    this.aeroLoad = aeroK * 0.25 * this.mass * G;
    const aero = 1 + aeroK * 0.25;
    let grip = this.surfaceGripEff * (1 - 0.75 * this.aquaplane) * (this.bumpTimer > 0 ? 0.6 : 1) * tempGrip * aero * wearGrip * (1 - 0.15 * mud);
    const punctures = this.punctured.filter(Boolean).length;
    grip *= 1 - 0.12 * punctures;
    // 1.1.0 — Binari del tram: l'acciaio liscio tiene meno della gomma
    // sull'asfalto, molto meno da bagnato (onRails 0..1 dal gioco).
    const rails = Number.isFinite(this.onRails) ? clamp(this.onRails, 0, 1) : 0;
    if (rails > 0) grip *= 1 - rails * (0.12 + 0.25 * clamp(this.surfaceWet, 0, 1));
    // 1.1.0 — Trazione scelta nell'assetto e ripartizione della frenata
    // (setup.brakeBias 0..1: 0 tutta davanti, 0,5 di serie, 1 tutta dietro)
    const drv = this.driveType();
    const bias = this.isBike ? 0 : this.setupValue("brakeBias", 0.5) - 0.5;
    const brakeIn = clamp(input.brake || 0, 0, 1);
    const rearLock = bias > 0.05 && absU > 6 ? brakeIn * clamp((bias - 0.05) / 0.45, 0, 1) * (this.assists.abs ? 0.5 : 1) : 0;
    const frontLock = bias < -0.05 ? brakeIn * clamp((-bias - 0.05) / 0.45, 0, 1) : 0;
    const esc = !!this.assists.esc && !this.isBike;

    // --- Frenata: ABS o ruote bloccate ---
    // Con l'ABS la frenata piena lascia sterzare; senza, oltre metà pedale le
    // ruote si bloccano: l'auto striscia dritta e lo sterzo quasi non conta.
    // La soglia di bloccaggio dipende dall'aderenza: sull'asfalto metà
    // pedale, sul bagnato o sul ghiaccio basta molto meno.
    const lockAt = clamp(0.2 + 0.3 * grip, 0.28, 0.5);
    const hardBrake = input.brake > lockAt && absU > 3;
    this.absActive = hardBrake && this.assists.abs;
    this.wheelsLocked = hardBrake && !this.assists.abs;

    let kinematicR = (u * Math.tan(this.steer)) / this.wheelbase;
    if (this.wheelsLocked) kinematicR *= 0.03;
    // Aquaplaning: le ruote davanti galleggiano e lo sterzo conta poco
    kinematicR *= 1 - 0.6 * clamp(this.aquaplane, 0, 1);
    // Impennata: con la ruota davanti in aria la moto non sterza
    if (this.wheelie > 0) kinematicR *= Math.max(0.15, 1 - this.wheelie * 2.5);
    // Trasferimento di carico: in frenata l'avantreno carico morde di più e
    // l'auto chiude meglio la curva; in accelerazione allarga un poco.
    const longG = clamp(this.ax / G, -1, 1);
    if (longG > 0) kinematicR *= 1 - 0.12 * longG;
    // Barra antirollio: più rigida davanti = sottosterzo, dietro = sovrasterzo
    kinematicR *= 1 - 0.12 * (this.setup.arb - 0.5) * 2;
    // Integrale: col gas a fondo vicino al limite l'avantreno che tira allarga
    // la traiettoria (sottosterzo di potenza), meno con l'autobloccante aperto.
    if (drv === "awd" && input.throttle > 0.5 && this.gripUse > 0.6) {
      kinematicR *= 1 - 0.1 * input.throttle * clamp((this.gripUse - 0.6) / 0.4, 0, 1) * (0.6 + 0.4 * this.setup.lsd);
    }
    // 1.1.0 — Trazione anteriore: le ruote davanti tirano e sterzano insieme;
    // col gas vicino al limite (o se pattinano) il muso allarga di più.
    if (drv === "fwd" && input.throttle > 0.3 && absU > 3) {
      const near = clamp((this.gripUse - 0.45) / 0.4, 0, 1) + this.wheelSpin * 2;
      kinematicR *= 1 - 0.3 * input.throttle * clamp(near, 0, 1);
    }
    // 1.1.0 — Frenata spostata davanti: l'avantreno si blocca prima e allarga
    if (frontLock > 0) kinematicR *= 1 - 0.35 * frontLock;
    // Angolo di traverso: + se l'auto scivola verso la sua destra
    const slip = absU > 1 ? Math.atan2(this.v, absU) : 0;

    // Trazione posteriore: chiudere il gas di colpo in piena curva scarica il
    // posteriore e la coda allarga un poco (sovrasterzo da rilascio).
    if (!this.isBike && drv !== "awd" && this.prevThrottle > 0.6 && input.throttle < 0.1 && this.gripUse > 0.7 && absU > 12) {
      this.liftOffTimer = 0.4;
    }
    this.prevThrottle = input.throttle;
    if (this.liftOffTimer > 0) this.liftOffTimer = Math.max(0, this.liftOffTimer - dt);

    // --- Stato di derapata ---
    // Il freno a mano sopra ~25 km/h libera il posteriore. Lasciato il freno
    // a mano, la derapata continua finché si tiene gas e sterzo e l'auto è
    // ancora di traverso (come una derapata "di potenza"); altrimenti le
    // gomme riprendono aderenza in mezzo secondo.
    const DRIFT_MIN_U = 7; // m/s
    // 1.0.0 — Inversione col freno a mano: in avanti (auto, non moto) la coda
    // comincia a girare già da circa 10 km/h, piano, e del tutto dai 25 km/h:
    // si gira in una stradina tirando il freno a mano con lo sterzo tutto.
    const hbK = this.u > 0 && !this.isBike ? clamp((absU - 2.5) / (DRIFT_MIN_U - 2.5), 0, 1) : absU > DRIFT_MIN_U ? 1 : 0;
    if (this.handbrake && hbK > 0) {
      this.drift = Math.min(1, this.drift + (this.isBike ? 2 : 5) * hbK * dt);
    } else {
      const speed = Math.hypot(this.u, this.v);
      const sustain = input.throttle > 0.4 && Math.abs(steerIntent) > 0.2 && Math.abs(slip) > 0.12 && speed > 5;
      // Sbandata recuperabile: controsterzando (volante verso dove scivola
      // l'auto) e senza troppo gas, le gomme riprendono presa più svelte.
      const counter = Math.abs(steerIntent) > 0.15 && Math.abs(slip) > 0.08 && Math.sign(steerIntent) === Math.sign(slip) * Math.sign(this.u || 1);
      const recover = counter ? (input.throttle > 0.7 ? 1.3 : 1.8) : 1;
      this.drift = Math.max(0, this.drift - (sustain ? 0.3 : 2.2) * recover * dt);
    }
    // Trazione posteriore: ruote che pattinano sterzando fanno uscire la coda.
    // Con l'autobloccante chiuso spingono entrambe e la coda esce di più.
    if (this.wheelSpin > 0.2 && Math.abs(steerIntent) > 0.2 && absU > 5 && drv === "rwd") {
      this.drift = Math.min(1, this.drift + this.wheelSpin * (1.5 + 3 * this.setup.lsd) * dt);
    }
    // 1.1.0 — Frenata spostata dietro: le ruote posteriori si bloccano per
    // prime e, sterzando, la coda esce (come un colpo di freno a mano leggero)
    if (rearLock > 0 && Math.abs(steerIntent) > 0.05) {
      this.drift = Math.min(1, this.drift + rearLock * 2.5 * dt);
    }
    // 1.1.0 — Controllo di stabilità: frenando una ruota alla volta chiude la
    // derapata che non si è voluta (col freno a mano tirato lascia fare)
    if (esc && !this.handbrake && this.drift > 0) {
      this.drift = Math.max(0, this.drift - 3 * dt);
    }
    const d = this.drift;

    // Sensibilità al carico delle gomme: più il peso si sposta sulle ruote
    // esterne, meno l'asse tiene in totale (una gomma caricata il doppio non
    // tiene il doppio). Pesa di più su chi ha il baricentro alto (furgone).
    const loadShift = this.isBike ? 0 : clamp((Math.abs(this.loadAy) * this.cgHeight) / (this.track * G), 0, 1);
    const loadSens = 1 - 0.08 * loadShift;
    // Limite di aderenza in curva (più alto in derapata: è la coda a girare)
    const maxLat = this.tireMu * G * grip * (this.corneringGrip + 0.5 * d) * (this.wheelsLocked ? 0.5 : 1) * loadSens;
    const brakeLoad = longG < 0 ? -longG : 0;
    let maxR = absU > 0.5 ? (maxLat * (1 + 0.25 * brakeLoad)) / absU : 999;
    // Moto: per curvare deve prima piegarsi. L'imbardata segue la piega
    // (accelerazione laterale ≈ g·tan(piega)), con un margine per partire:
    // in velocità si sente il controsterzo, da piano resta agile.
    if (this.isBike && absU > 8) {
      const leanLat = G * Math.tan(Math.min(1.2, Math.abs(this.lean))) + 4;
      maxR = Math.min(maxR, leanLat / absU);
    }
    let rTarget = clamp(kinematicR * (1 + 0.4 * d), -maxR, maxR);
    // Sovrasterzo da rilascio: la coda allarga verso l'esterno della curva
    // (col controllo di stabilità acceso molto meno)
    if (this.liftOffTimer > 0 && Math.abs(kinematicR) > 0.02) {
      rTarget += Math.sign(kinematicR) * 0.18 * (esc ? 0.3 : 1) * (this.liftOffTimer / 0.4) * clamp((this.gripUse - 0.5) * 2, 0, 1);
    }
    // 1.1.0 — Frenata tutta dietro: la coda gira verso l'esterno della curva
    if (rearLock > 0) rTarget += Math.sign(this.steer) * Math.sign(u || 1) * rearLock * 0.5 * Math.min(1, absU / 15);
    // Colpo di freno a mano: la coda esce verso l'esterno della curva
    // (1.0.0: in retromarcia la coda va dal lato giusto, coerente con lo sterzo)
    if (this.handbrake && d > 0) rTarget += Math.sign(this.steer) * Math.sign(u || 1) * d * 0.6 * Math.min(1, absU / 15);
    // Oltre ~26° di traverso la scivolata tende a richiudersi: si derapa,
    // non ci si gira su se stessi (il controsterzo resta comunque decisivo).
    const over = Math.abs(slip) - 0.45;
    if (over > 0) rTarget += Math.sign(slip) * Math.sign(u || 1) * over * 6;
    // Controsterzo assistito: aiuta a richiudere la derapata (regolabile).
    const cs = this.assists.counterSteer;
    if (cs > 0 && Math.abs(slip) > 0.1 && absU > 4) {
      rTarget += Math.sign(slip) * Math.sign(u || 1) * cs * (Math.abs(slip) - 0.1) * 3;
    }
    // 1.1.0 — Controllo di stabilità (assists.esc): se la coda scivola oltre
    // ~3° o l'auto gira più di quanto chiede lo sterzo (sovrasterzo), riporta
    // la rotazione verso quella voluta e toglie un po' di gas (vedi sotto).
    // Col freno a mano tirato non interviene: le inversioni restano.
    this.escActive = false;
    if (esc && !this.handbrake && absU > 5 && !this.airborne) {
      const ex = Math.abs(slip) - 0.05;
      if (ex > 0) {
        rTarget += Math.sign(slip) * Math.sign(u || 1) * ex * 5;
        this.escActive = ex > 0.02;
      }
      const want = Math.abs(kinematicR) * 1.1 + 0.05;
      const extra = Math.abs(rTarget) - want;
      if (extra > 0 && (Math.sign(rTarget) === Math.sign(kinematicR) || Math.abs(kinematicR) < 0.02)) {
        rTarget -= Math.sign(rTarget) * extra * 0.6;
        this.escActive = true;
      }
    }
    // Danni dietro: la coda tira un poco da un lato
    rTarget += (this.wheelDamage[3] - this.wheelDamage[2]) * 0.04 * Math.min(1, absU / 10);
    // Vento laterale: gira un poco il muso
    rTarget += this.windLat * 0.012 * this.sideArea;
    rTarget = clamp(rTarget, -3, 3);
    // accelerazione laterale che il pilota chiede (serve alla piega della moto)
    this.desiredLat = clamp(kinematicR * absU, -maxLat, maxLat);
    const yawResponse = (9 - 4 * d) / this.yawInertia; // in derapata la rotazione ha più inerzia
    // in volo l'auto tiene la rotazione che aveva (lo sterzo non conta)
    if (this.airborne) this.r *= Math.max(0, 1 - 0.3 * dt);
    else this.r += (rTarget - this.r) * Math.min(1, yawResponse * dt);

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
    const maxLatDecel = this.tireMu * G * grip * (this.corneringGrip - 0.4 * d) * (this.wheelsLocked ? 0.55 : 1) * curve * loadSens;
    // Stabilità ad alta velocità: andando dritti (volante quasi al centro,
    // niente derapata) le gomme smorzano più in fretta le piccole derive,
    // così sopra i 90 km/h l'auto non "galleggia" sui cambi di corsia.
    let latDamp = 14;
    if (absU > 25 && Math.abs(input.steer) < 0.1 && d < 0.05 && !this.wheelsLocked) latDamp += 10 * clamp((absU - 25) / 25, 0, 1);
    const dvLat = this.airborne ? 0 : Math.min(Math.abs(this.v) * latDamp, maxLatDecel) * dt;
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

    this.updateLoads(dt);

    // --- Forze longitudinali ---
    const uBefore = this.u;
    let drive = this.updateDrivetrain(dt, input);
    if (input.throttle < 0 && this.u < -this.maxReverseSpeed) drive = 0; // la retro ha un limite
    // 0.8.0 — In retro la spinta cala nell'ultimo metro al secondo prima del
    // limite (come un motore che arriva in fondo alla retromarcia), invece
    // di accendersi e spegnersi sul limite.
    if (drive < 0) {
      const band = Math.min(1.2, this.maxReverseSpeed * 0.4);
      const over = -this.u - (this.maxReverseSpeed - band);
      if (over > 0) drive *= clamp(1 - over / band, 0, 1);
    }
    // Moto e anti-impennata: con il controllo di trazione la spinta resta
    // sotto quella che solleverebbe la ruota davanti (a ≈ g·b/h).
    if (this.isBike && this.assists.traction && drive > 0) {
      const maxAx = (G * this.b) / Math.max(0.2, this.cgHeight) * 0.92;
      const dragNow = this.dragCoeff * this.u * Math.abs(this.u);
      drive = Math.min(drive, this.mass * maxAx + Math.max(0, dragNow));
    }
    // Limite di trazione: dipende dal carico sulle ruote motrici. Con il
    // differenziale aperto conta la ruota più scarica (quella interna in
    // curva pattina per prima); l'autobloccante le fa spingere tutte e due.
    const lsd = this.setup.lsd;
    const L = this.loads;
    let driven;
    if (this.isBike) driven = L[2] + L[3];
    else if (drv === "fwd") driven = (1 - lsd) * 2 * Math.min(L[0], L[1]) + lsd * (L[0] + L[1]);
    else if (drv === "awd") driven = (1 - lsd) * 2 * (Math.min(L[0], L[1]) + Math.min(L[2], L[3])) * 0.85 + lsd * (L[0] + L[1] + L[2] + L[3]);
    else driven = (1 - lsd) * 2 * Math.min(L[2], L[3]) + lsd * (L[2] + L[3]);
    // (la deportanza è già nel carico delle ruote: qui non si conta due volte)
    let tractionLimit = this.tireMu * (grip / aero) * driven * 1.1;
    // 0.8.0 — Cerchio d'aderenza: una gomma che sta già tenendo la curva al
    // limite ha meno presa da dare alla spinta (dolce: al massimo la metà).
    // Sulla moto conta la piega: tutta inclinata, il gas fa scivolare dietro.
    if (this.isBike) tractionLimit *= 1 - 0.35 * clamp((Math.abs(this.lean) - 0.3) / 0.6, 0, 1);
    else tractionLimit *= 1 - 0.4 * clamp((this.gripUse - 0.65) / 0.35, 0, 1);
    // Partenza "a frizione lasciata" senza controllo di trazione: le ruote
    // motrici pattinano e fumano per qualche decimo
    if (this.launchTimer > 0 && !this.assists.traction && drive > 0) tractionLimit *= 0.7;
    this.tcActive = false;
    if (Math.abs(drive) > tractionLimit) {
      if (this.assists.traction) {
        // Controllo di trazione morbido: lascia un filo di slittamento (è lì
        // che la gomma spinge di più) e toglie solo l'eccesso, senza strappi.
        drive = Math.sign(drive) * tractionLimit;
        const target = Math.abs(this.u) < 15 ? 0.05 : 0.025;
        this.wheelSpin += (target - this.wheelSpin) * Math.min(1, 8 * dt);
        this.tcActive = true;
      } else {
        const excess = (Math.abs(drive) - tractionLimit) / 1500;
        this.wheelSpin = Math.min(1, this.wheelSpin + (clamp(excess, 0.2, 1) - this.wheelSpin) * Math.min(1, 8 * dt));
        drive = Math.sign(drive) * tractionLimit * 0.8; // gomma che pattina spinge meno
      }
    } else {
      this.wheelSpin = Math.max(0, this.wheelSpin - 6 * dt);
    }
    // 1.1.0 — controllo di stabilità al lavoro: toglie gas finché l'auto è di traverso
    if (this.escActive && drive > 0) drive *= 1 - 0.6 * clamp((Math.abs(slip) - 0.05) / 0.15, 0, 1);
    // in volo le ruote girano a vuoto: nessuna spinta
    if (this.airborne) drive = 0;
    // Scia: dietro un autobus o un camion l'aria spinge meno contro
    const drag = this.dragCoeff * (1 - 0.45 * this.draft);
    const fx = drive - drag * this.u * Math.abs(this.u);
    // 1.1.0 — il rimorchio agganciato va spinto e frenato insieme all'auto
    const towMass = this.trailer && this.trailer.attached ? this.trailer.mass : 0;
    const massK = this.mass / (this.mass + towMass);
    this.u += ((fx / this.mass) * massK - (towMass > 0 ? (0.013 * towMass * G * Math.sign(this.u)) / (this.mass + towMass) : 0)) * dt;
    // Pendenza: in salita si rallenta, in discesa si prende velocità. Da fermi
    // col freno (o il freno a mano) l'auto resta dove è.
    // 0.8.0 — Partenza in salita assistita: lasciato il freno da fermi in
    // pendenza (oltre il 3%), i freni tengono ancora per 0,8 s, il tempo di
    // passare al gas; poi, senza gas, l'auto comincia a scendere.
    const heldNow = Math.abs(this.u) < 0.3 && (input.brake > 0.1 || this.handbrake);
    if (heldNow && Math.abs(this.grade) > 0.03) this.hillHold = 0.8;
    else if (this.hillHold > 0) this.hillHold = Math.abs(this.u) > 1.5 ? 0 : Math.max(0, this.hillHold - dt);
    const hillHeld = this.hillHold > 0 && Math.abs(this.u) < 0.3;
    if (this.slopeAcc && !heldNow && !hillHeld && !this.airborne) {
      this.u += this.slopeAcc * dt;
    }

    // Resistenze che frenano senza mai invertire il moto: rotolamento, freno
    // motore a gas rilasciato, attrito delle gomme che tengono la curva,
    // freno di servizio (4 ruote) e freno a mano (solo posteriore: circa il
    // 42% del peso su ruote bloccate che strisciano, ~0,35 g).
    let brakeForce = this.rollingResistance * (1 + Math.abs(this.u) / 45) + this.surfaceRollEff * (1 - 0.6 * this.offroad) + punctures * 0.04 * this.mass * G;
    // Acqua sotto le gomme: il velo d'acqua frena (fino a ~0,08 g)
    brakeForce += clamp(this.aquaplane, 0, 1) * 0.08 * this.mass * G;
    // 0.8.0 — Ruote storte strisciano (fino a ~0,06 g con tutte e quattro
    // piegate); nel fango bagnato le gomme affondano e frenano di più.
    brakeForce += dmgSum * 0.015 * this.mass * G + mud * this.surfaceRollEff * 0.4;
    // Freno motore: più forte nelle marce basse e ad alti giri. Entra in modo
    // progressivo man mano che si alza il piede (niente gradino a gas zero)
    // e si stacca da quasi fermi, quando la frizione si apre.
    const lift = clamp(1 - Math.abs(input.throttle) / 0.15, 0, 1);
    if (lift > 0 && this.engineOn && this.clutch > 0.5) {
      const rpmN = clamp((this.rpm - this.idleRpm) / (this.maxRpm - this.idleRpm), 0, 1);
      const lowSpeed = clamp(Math.abs(this.u) / 2.5, 0, 1);
      // 1.0.0: su ghiaccio, neve e fango il freno motore è più dolce (fino a
      // metà): tutto sulle ruote motrici, alzare il piede non deve far
      // scodare come una frenata col freno a mano.
      const slipperyK = clamp((grip - 0.3) / 0.4, 0, 1) * 0.5 + 0.5;
      brakeForce += this.engineBraking * this.gearForceFactor(Math.max(1, this.gear)) * (0.35 + 0.9 * rpmN) * lift * lowSpeed * slipperyK;
    }
    // In derapata la curva "costa" meno: è la scivolata a fare il lavoro
    const latAccel = Math.min(Math.abs(this.u * this.r), this.tireMu * G * grip * this.corneringGrip);
    brakeForce += this.corneringDrag * (1 - 0.7 * d) * this.mass * latAccel;
    // Ruote bloccate strisciano: frenano un po' meno di quelle che girano
    // freni caldi dopo frenate lunghe e forti: frenano meno (si raffreddano piano)
    // L'aria raffredda i dischi: poco da fermi, molto di più in velocità.
    const brakeCool = (0.025 + 0.0012 * Math.abs(this.u)) * dt;
    this.brakeTemp = Math.max(0, Math.min(1, this.brakeTemp + input.brake * Math.abs(this.u) * 0.0025 * dt - brakeCool));
    const fade = 1 - 0.35 * Math.max(0, this.brakeTemp - 0.6) / 0.4;
    // ABS: sull'asfalto lavora quasi al limite; sul fondo scivoloso, per non
    // bloccare, deve rilasciare più spesso e frena un po' meno.
    const absEff = this.absActive ? 0.9 + 0.1 * clamp((grip - 0.4) / 0.5, 0, 1) : 1;
    // 0.8.0 — Pastiglie consumate: frenano fino all'8% in meno. Si consumano
    // con l'energia delle frenate, di più quando i freni sono caldi.
    this.brakeWear = Math.min(1, this.brakeWear + input.brake * Math.abs(this.u) * 5e-5 * (1 + this.brakeTemp) * dt);
    const padK = 1 - 0.08 * this.brakeWear;
    // Moto: frenare forte in piega ruba aderenza alla curva. La frenata in
    // piega è più dolce (come un ABS da curva) e la moto si raddrizza.
    const bikeLeanK = this.isBike ? 1 - 0.45 * Math.sin(Math.min(1.2, Math.abs(this.lean))) : 1;
    // 1.1.0 — Ripartizione lontana da quella di serie: un asse arriva al
    // limite prima dell'altro e la frenata totale cala (dietro di più)
    const biasK = bias > 0 ? 1 - 0.55 * bias : 1 - 0.3 * -bias;
    brakeForce += input.brake * this.maxBrakeForce * Math.min(1, grip + 0.1) * (this.wheelsLocked ? 0.85 : 1) * fade * absEff * padK * bikeLeanK * biasK;
    // Freno a mano: posteriore bloccato. In derapata frena meno (la coda
    // scivola di lato), da dritto frena sulle ruote posteriori (~0,35 g).
    if (this.handbrake) {
      const sideways = Math.min(1, Math.abs(slip) / 0.4);
      brakeForce += (this.a / this.wheelbase) * this.mass * G * this.tireMu * (0.8 - 0.45 * sideways);
    }
    // in volo le ruote non toccano: nessun freno, nessun attrito delle gomme
    if (this.airborne) brakeForce = 0;
    // il rimorchio senza freni propri: la stessa forza frena più massa
    const dv = (brakeForce / this.mass) * massK * dt;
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
    // 1.1.0 — il rimorchio segue
    if (this.trailer) this.updateTrailer(dt);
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
  //
  // 0.8.0: conta l'angolo. Salito di striscio il cordolo dà un colpo leggero
  // e toglie poca velocità; preso di petto il colpo è pieno, la ruota davanti
  // viene tirata verso il cordolo (volante e muso), si perde più velocità e
  // un colpo forte storta la ruota (l'auto poi tira da un lato). La moto,
  // presa di traverso forte, cade.
  curbHit(side, lateralSpeed) {
    const speed = Math.hypot(this.u, this.v);
    const lat = Number.isFinite(lateralSpeed) ? Math.max(0, lateralSpeed) : 0;
    const sd = side > 0 ? 1 : -1;
    const angle = speed > 0.5 ? clamp(lat / speed, 0, 1) : 0;
    this.bump((0.4 + Math.min(1.2, speed / 25)) * (0.6 + 0.4 * Math.min(1, angle * 4)));
    this.u *= 1 - (0.02 + 0.1 * angle);
    // 1.1.0 — Cordolo preso forte e di petto: un piccolo salto (un decimo di
    // secondo o poco più), mai di striscio o piano
    if (speed > 14 && angle > 0.15 && !this.isBike) this.launch(Math.min(0.9, (speed - 14) * 0.05 + angle * 0.6));
    this.bumpTimer = Math.max(this.bumpTimer, 0.25);
    // la ruota davanti che sale tira verso il cordolo
    const kick = Math.min(0.25, lat * 0.04) * Math.min(1, speed / 8);
    this.r = clamp(this.r + sd * kick, -3, 3);
    this.steer += sd * Math.min(0.05, lat * 0.01);
    if (lat > 4) {
      const w = sd > 0 ? 1 : 0;
      this.wheelDamage[w] = Math.min(1, this.wheelDamage[w] + (lat - 4) * 0.03);
    }
    const out = { puncture: -1 };
    if (this.isBike && lat > 6) {
      this.fall();
      return out;
    }
    // 0.8.0: si fora solo con un colpo violento di traverso (oltre 7 m/s
    // verso il cordolo e oltre 60 km/h), e anche lì di rado (al massimo
    // 15%). Strisciare o salire sul marciapiede guidando non fora mai.
    // 0.9.1: i cordoli non forano più (era frustrante); resta il danno alla ruota
    const punctureChance = 0;
    if (punctureChance > 0 && Math.random() < punctureChance) {
      const i = side > 0 ? (Math.random() < 0.5 ? 1 : 3) : Math.random() < 0.5 ? 0 : 2;
      if (!this.punctured[i]) {
        this.punctured[i] = true;
        out.puncture = i;
      }
    }
    // Scivolando di lato contro il cordolo il cordolo fa da sgambetto
    // sgambetto del cordolo solo scivolando di lato molto forte (prima bastavano 6 m/s)
    if (lateralSpeed > 9 && !this.isBike) this.tip(Math.sign(this.v) || side, (lateralSpeed - 8) * 0.3);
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
    // Accelerazione laterale smussata (~0,15 s): col freno a mano le gomme
    // riprendono presa di colpo e il picco di un istante ribaltava l'auto
    // dopo una curva qualsiasi. Si ribalta solo se la spinta dura.
    if (!Number.isFinite(this.latAccSmooth)) this.latAccSmooth = 0;
    this.latAccSmooth += (this.tireLatAcc - this.latAccSmooth) * Math.min(1, dt / 0.15);
    const latAcc = this.latAccSmooth;
    // curva a destra (acc. +): la cassa spinge verso sinistra, si alza la destra
    if (this.roll <= 0 && this.rollRate <= 0) {
      this.roll = 0;
      this.rollRate = 0;
      // Oltre la stabilità statica (con margine, le gomme cedono prima)
      // margine ampio: un'auto da strada non si ribalta in piano curvando
      // (prima ×1,25, circa 1,7 g; ora ×1,8, circa 2,4 g: in pratica solo
      // con un cordolo o un urto di traverso)
      if (Math.abs(latAcc) > (G * t2 * 1.8) / h) {
        this.rollSide = -Math.sign(latAcc);
        this.rollRate = 0.4;
      }
      return;
    }
    const phi = this.roll;
    const ay = Math.max(0, -latAcc * this.rollSide);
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
    this.airborne = false;
    this.airHeight = 0;
    if (this.nitro) this.nitro.active = false;
    if (this.trailer) this.updateTrailer(dt);
  }

  // Moto: si piega in curva quanto serve; se le gomme scivolano troppo o
  // si frena di traverso, si cade.
  //
  // 0.7.0: la piega insegue la curva chiesta dal pilota (non quella già
  // fatta), più svelta da piano e più lenta in velocità (effetto giroscopico
  // delle ruote); il massimo dipende da quanto tiene la strada.
  updateBike(dt, slip, input) {
    const speed = Math.hypot(this.u, this.v);
    const wanted = Number.isFinite(this.desiredLat) ? this.desiredLat : this.tireLatAcc;
    const latRef = 0.5 * wanted + 0.5 * this.tireLatAcc;
    const gripNow = this.surfaceGripEff * (1 - 0.75 * clamp(this.aquaplane, 0, 1));
    const maxLean = Math.min(0.95, Math.atan(this.tireMu * gripNow * this.corneringGrip) + 0.05);
    // 0.8.0: frenando forte la moto tende a raddrizzarsi (allarga un poco)
    const brakeUp = 1 - 0.25 * clamp(input.brake || 0, 0, 1);
    const target = clamp(Math.atan2(latRef, G), -maxLean, maxLean) * brakeUp;
    const leanRate = 8 / (1 + speed / 40);
    this.lean += (target - this.lean) * Math.min(1, leanRate * dt);

    // Impennata: se la spinta supera g·b/h la ruota davanti si alza; il peso
    // la riporta giù appena si molla il gas. Troppo alta, si va a terra.
    const h = Math.max(0.2, this.cgHeight);
    const excess = this.loadAx - (G * this.b) / h;
    if (excess > 0 || this.wheelie > 0) {
      const back = this.wheelie > 0 ? 9 * Math.cos(Math.min(1.4, this.wheelie)) * 0.6 : 0;
      this.wheelieRate += (Math.max(0, excess) * 1.2 - back) * dt;
      this.wheelieRate *= Math.max(0, 1 - 2 * dt);
      this.wheelie += this.wheelieRate * dt;
      if (this.wheelie <= 0) {
        if (this.wheelieRate < -1.5) this.bump(Math.min(0.8, -this.wheelieRate * 0.3));
        this.wheelie = 0;
        this.wheelieRate = 0;
      }
      if (this.wheelie > 0.85) {
        this.wheelie = 0;
        this.wheelieRate = 0;
        this.fall();
        return;
      }
    }

    // 1.0.0 — Quando si cade di traverso:
    // - da piano (sotto i 36 km/h) la soglia sale: a passo d'uomo l'angolo di
    //   deriva è grande per poco (atan di v su u piccola) e la moto non cade
    //   per una manovra stretta;
    // - una scivolata della ruota dietro si può salvare: controsterzando (sterzo
    //   verso dove scivola) e senza gas a fondo la soglia sale di 5° circa.
    const lowSpeedK = clamp((10 - speed) / 5, 0, 1);
    const steerCmd = Number.isFinite(this.steerIntent) ? this.steerIntent : Number.isFinite(input.steer) ? input.steer : 0;
    const saving = Math.abs(steerCmd) > 0.1 && Math.sign(steerCmd) === Math.sign(slip) * Math.sign(this.u || 1) && (input.throttle || 0) < 0.8;
    const fallSlip = 0.32 + 0.3 * lowSpeedK + (saving ? 0.09 : 0);
    const tooMuch = Math.abs(slip) > fallSlip && speed > 5;
    // 0.8.0: senza ABS sulla moto si blocca prima la ruota dietro (il grosso
    // della frenata è davanti): la coda scoda un poco ma si resta in piedi;
    // si cade solo bloccando in piega o sterzando forte.
    if (this.wheelsLocked && speed > 6) this.r += (Math.sign(this.lean || this.v) || 1) * 0.6 * Math.min(1, speed / 20) * dt;
    const locked = this.wheelsLocked && (Math.abs(this.lean) > 0.35 || Math.abs(this.steer) > 0.25) && speed > 6;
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
    this.wheelie = 0;
    this.wheelieRate = 0;
    this.drift = 0;
    this.wheelSpin = 0;
    this.liftOffTimer = 0;
    this.hillHold = 0;
    this.launchPrep = false;
    this.launchTimer = 0;
    this.throttleEff = 0;
    this.pitch = 0;
    this.bodyRoll = 0;
    this.steerIn = 0;
    this.airborne = false;
    this.airHeight = 0;
    this.airVz = 0;
    this.groundVz = 0;
    // il rimorchio torna dritto dietro l'auto
    if (this.trailer) {
      this.trailer.theta = this.theta;
      this.trailer.omega = 0;
      this.placeTrailer();
    }
  }

  // Ripara tutto (respawn, officina): anche gomme e pastiglie nuove.
  repairAll() {
    this.wheelDamage = [0, 0, 0, 0];
    this.punctured = [false, false, false, false];
    this.tireWear = 0;
    this.brakeWear = 0;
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
      // velocità nel mondo: le collisioni la usano per spingere l'auto fuori
      // dalla parte da cui è entrata (mai attraverso un muro sottile)
      vel: this.worldVelocity(),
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
      // Rimbalzo che dipende dalla velocità d'urto: appoggiati a un muro o
      // strisciandoci piano non si rimbalza (niente tremolio avanti e
      // indietro); il rimbalzo pieno arriva sopra ~5 m/s e cala negli urti
      // molto forti, dove la lamiera si deforma e assorbe.
      const vImp = -vn;
      const eSpeed = clamp((vImp - 0.8) / 4, 0, 1) * (1 - 0.35 * clamp((vImp - 15) / 20, 0, 1));
      const restitution = (material === "siepe" ? 0 : material === "veicolo" ? 0.3 : 0.25) * eSpeed;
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
      // 1.0.0 — Strisciando contro un altro veicolo l'attrito tra le lamiere
      // trascina anche lui (quantità di moto conservata anche lungo il
      // fianco): una sportellata lo sposta e lo fa girare, non solo l'urto
      // di petto.
      if (otherMass !== Infinity) {
        const jt = (vt * (keep - 1) * this.mass) / otherMass;
        if (Number.isFinite(jt)) {
          result.dv[0] -= tx * jt;
          result.dv[1] -= ty * jt;
        }
      }

      // Una siepe o un'auto leggera fanno meno male di un muro
      const felt = material === "siepe" ? -vn * 0.3 : otherMass !== Infinity ? -vn * Math.min(1, (2 * otherMass) / (this.mass + otherMass)) : -vn;
      if (this.collisionCooldown <= 0 || felt > this.lastImpact) this.recordImpact(felt, material);
      this.scrape = material === "siepe" ? 0 : Math.abs(vt) * keep;
      this.scrapeAge = 0;
      // Urto frontale: l'auto si gira un poco seguendo il muro
      this.r *= 0.4 + 0.5 * (1 - frontal);
      // 1.0.0 — Un urto vero di petto chiude la derapata e il sovrasterzo da
      // rilascio: dopo il muro le gomme riprendono presa invece di continuare
      // a scivolare di traverso.
      if (felt > 5) {
        this.drift *= 1 - clamp((frontal * (felt - 5)) / 8, 0, 1);
        if (frontal > 0.5) this.liftOffTimer = 0;
      }
      // 1.0.0 — Di striscio contro un muro (meno di ~30° e andando avanti)
      // il muso si allinea un poco al muro: si scivola via lungo il muro
      // invece di tornarci contro a ogni passo.
      if (otherMass === Infinity && material !== "siepe" && !this.isBike && frontal < 0.5 && this.u > 4) {
        const tdir = vt >= 0 ? 1 : -1;
        const thetaT = Math.atan2(tx * tdir, ty * tdir);
        let err = thetaT - this.theta;
        err = Math.atan2(Math.sin(err), Math.cos(err));
        if (Math.abs(err) < 0.6) this.r += clamp(err * 3, -0.5, 0.5) * (1 - 2 * frontal);
      }
      // Urto di lato forte: un lato si solleva
      const right = [Math.cos(this.theta), -Math.sin(this.theta)];
      const sideN = nx * right[0] + ny * right[1]; // + = spinto verso destra
      if (!this.isBike && Math.abs(sideN) > 0.8 && felt > 13) this.tip(Math.sign(sideN), (felt - 12) * 0.1); // solo urti laterali violenti (~47 km/h)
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
    // 1.0.0 — La rotazione dipende dall'inerzia vera del mezzo: rettangolo
    // pieno, I = m·(L² + W²)/12, quindi Δr = 3·(r × Δv)/(hl² + hw²), smorzata
    // per il gioco (×0,25) e divisa per la pigrizia del mezzo. Un furgone
    // lungo gira meno di prima, la sportiva un filo di più; la moto, corta,
    // di più (ma un urto vero la fa comunque cadere).
    const hl = this.halfLength;
    const hw = this.halfWidth;
    const k = (3 * 0.25) / ((hl * hl + hw * hw) * Math.sqrt(Math.max(0.3, this.yawInertia || 1)));
    if (Number.isFinite(cross) && Number.isFinite(k)) this.r = Math.max(-3, Math.min(3, this.r - cross * k));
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
