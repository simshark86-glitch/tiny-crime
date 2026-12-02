// ============================================================================
// AUTO DEL GARAGE — misure del modello 3D e dati per la fisica di ogni auto.
// Le misure della carrozzeria (L, W) devono coincidere con l'ingombro usato
// per le collisioni (halfLength = L/2, halfWidth = W/2 + 2 cm di ruote).
// ============================================================================

(function () {
  const CAR_MODELS = {
    utilitaria: {
      name: "Utilitaria",
      measured: { vmaxKmh: 188, zeroTo100S: 6.9 }, // misurati nel gioco (1.1.0, tests/fisica.mjs)
      body: {
        style: "berlina",
        L: 4.0,
        W: 1.72,
        sillY: 0.24,
        beltY: 0.86,
        roofY: 1.45,
        wheelR: 0.3,
        wheelW: 0.21,
        axleFromEnd: 0.72,
        cabinLen: 0.56, // quota della lunghezza occupata dall'abitacolo
        cabinShift: -0.15, // spostamento dell'abitacolo verso il retro (m)
      },
      physics: {
        mass: 1200,
        maxEngineForce: 8200,
        gearTopKmh: [50, 85, 120, 150, 180, 205], // 1.1.0: quarta-sesta più corte
        corneringGrip: 1.5,
        dragCoeff: 0.65,
        halfLength: 2.0,
        halfWidth: 0.88,
        a: 1.1,
        wheelbase: 2.6,
        cgHeight: 0.55,
        yawInertia: 1,
        // 0.7.0: gomme, cambio e sterzo per mezzo
        tireMu: 1.05,
        shiftTime: 0.2,
        steerSpeed: 3.2,
        maxSteerDeg: 33,
        // 0.8.0: risposta del motore
        throttleLag: 0.08, // s di ritardo dell'acceleratore
        engineInertia: 1, // volano di serie
        // 1.0.0: s per arrivare da tastiera, in velocità, alla sterzata utile
        keySteerTime: 0.3,
        // 1.1.0: potenza alle ruote (kW): la velocità massima la decide l'aria
        powerKw: 110,
      },
      color: "#c8161b",
    },
    sportiva: {
      name: "Sportiva",
      measured: { vmaxKmh: 261, zeroTo100S: 5.4 },
      body: {
        style: "coupe",
        L: 4.4,
        W: 1.86,
        sillY: 0.16,
        beltY: 0.74,
        roofY: 1.24,
        wheelR: 0.33,
        wheelW: 0.26,
        axleFromEnd: 0.78,
        cabinLen: 0.5,
        cabinShift: -0.3,
      },
      physics: {
        mass: 1350,
        maxEngineForce: 10800,
        gearTopKmh: [62, 100, 140, 182, 228, 285],
        corneringGrip: 1.7,
        dragCoeff: 0.52,
        halfLength: 2.2,
        halfWidth: 0.95,
        a: 1.25,
        wheelbase: 2.84,
        cgHeight: 0.46,
        yawInertia: 0.75, // nervosa
        tireMu: 1.09, // gomme sportive più larghe
        shiftTime: 0.12, // cambio robotizzato
        steerSpeed: 3.6, // sterzo diretto
        maxSteerDeg: 31,
        downforce: 1, // alettone: più aderenza in velocità
        throttleLag: 0.05, // farfalla pronta
        engineInertia: 0.75, // volano leggero: sale di giri svelta
        keySteerTime: 0.25, // sterzo diretto anche da tastiera
        powerKw: 230,
      },
      color: "#f2b705",
    },
    furgone: {
      name: "Furgone",
      measured: { vmaxKmh: 165, zeroTo100S: 11.4 },
      body: {
        style: "furgone",
        L: 4.9,
        W: 1.95,
        sillY: 0.3,
        beltY: 1.12,
        roofY: 2.2,
        wheelR: 0.34,
        wheelW: 0.23,
        axleFromEnd: 0.8,
        cabinLen: 0.9,
        cabinShift: -0.1,
      },
      physics: {
        mass: 2000,
        maxEngineForce: 9500,
        gearTopKmh: [42, 72, 100, 130, 155, 175],
        corneringGrip: 1.25,
        dragCoeff: 0.95,
        halfLength: 2.45,
        halfWidth: 1.0,
        a: 1.45,
        wheelbase: 3.3,
        cgHeight: 0.8,
        yawInertia: 1.6, // pigro
        tireMu: 0.98, // gomme da carico, più dure
        shiftTime: 0.32,
        steerSpeed: 2.8,
        maxSteerDeg: 36, // sterza stretto per le manovre
        sideArea: 1.9, // fiancate alte: il vento lo sposta di più
        throttleLag: 0.22, // diesel turbo: il turbo ci mette un attimo
        engineInertia: 1.4, // volano pesante, pigro
        keySteerTime: 0.38, // grande e alto: da tastiera sterza più dolce
        powerKw: 115,
        cargoMax: 1000, // kg nel vano (1.1.0)
        canTow: true, // gancio per il rimorchio (1.1.0)
      },
      color: "#f4f4f2",
    },
    fuoristrada: {
      name: "Fuoristrada 4x4",
      measured: { vmaxKmh: 174, zeroTo100S: 9.7 }, // misurati nel gioco
      body: {
        style: "suv",
        L: 4.5,
        W: 1.9,
        sillY: 0.42,
        beltY: 1.12,
        roofY: 1.85,
        wheelR: 0.4,
        wheelW: 0.27,
        axleFromEnd: 0.8,
        cabinLen: 0.66,
        cabinShift: -0.25,
      },
      physics: {
        mass: 1900,
        maxEngineForce: 10500,
        gearTopKmh: [40, 70, 100, 130, 160, 185],
        corneringGrip: 1.3,
        dragCoeff: 0.9,
        halfLength: 2.25,
        halfWidth: 0.97,
        a: 1.4,
        wheelbase: 2.8,
        cgHeight: 0.72,
        yawInertia: 1.3,
        tireMu: 1.0, // gomme tassellate: sull'asfalto tengono meno
        shiftTime: 0.24,
        steerSpeed: 3.0,
        maxSteerDeg: 35,
        sideArea: 1.5,
        drivetrain: "awd",
        offroad: 1, // su prato e sterrato perde molto meno
        throttleLag: 0.15,
        engineInertia: 1.25,
        keySteerTime: 0.34,
        powerKw: 125,
        canTow: true, // gancio per il rimorchio (1.1.0)
      },
      color: "#1f7a3a",
    },
    moto: {
      name: "Moto",
      measured: { vmaxKmh: 235, zeroTo100S: 3.6 },
      body: {
        style: "moto",
        L: 2.1,
        W: 0.8,
        sillY: 0.3,
        beltY: 0.85,
        roofY: 1.4,
        wheelR: 0.31,
        wheelW: 0.16,
        axleFromEnd: 0.32,
        cabinLen: 0,
        cabinShift: 0,
      },
      physics: {
        mass: 290, // moto con chi guida
        maxEngineForce: 3900,
        gearTopKmh: [70, 110, 145, 180, 210, 240],
        corneringGrip: 1.25,
        dragCoeff: 0.32,
        halfLength: 1.05,
        halfWidth: 0.4,
        a: 0.7,
        wheelbase: 1.45,
        cgHeight: 0.6,
        yawInertia: 0.7,
        tireMu: 1.06,
        shiftTime: 0.1, // cambio a pedale con quickshifter
        steerSpeed: 3.4,
        maxSteerDeg: 30,
        sideArea: 0.6,
        isBike: true,
        throttleLag: 0.03, // comando del gas diretto
        engineInertia: 0.6, // motore leggero, gira altissimo
        keySteerTime: 0.3, // la piega va presa con calma anche da tastiera
        reverseMaxKmh: 6, // niente retromarcia: si spinge coi piedi
      },
      color: "#c8161b",
    },
  };

  const CAR_COLORS = [
    { name: "Rosso", hex: "#c8161b" },
    { name: "Giallo", hex: "#f2b705" },
    { name: "Bianco", hex: "#f4f4f2" },
    { name: "Nero", hex: "#1b1b1d" },
    { name: "Argento", hex: "#b9bdc2" },
    { name: "Blu", hex: "#1f4fbf" },
    { name: "Azzurro", hex: "#3aa5dd" },
    { name: "Verde", hex: "#1f7a3a" },
    { name: "Arancione", hex: "#f06a14" },
    { name: "Viola", hex: "#6b2fa3" },
  ];

  // Applica alla fisica i dati di un'auto del garage.
  function applyCarPhysics(car, modelId) {
    const m = CAR_MODELS[modelId] || CAR_MODELS.utilitaria;
    const p = m.physics;
    const g = 9.81;
    car.mass = p.mass;
    car.maxEngineForce = p.maxEngineForce;
    car.gearTopKmh = p.gearTopKmh.slice();
    car.corneringGrip = p.corneringGrip;
    car.dragCoeff = p.dragCoeff;
    car.halfLength = p.halfLength;
    car.halfWidth = p.halfWidth;
    car.wheelbase = p.wheelbase;
    car.a = p.a;
    car.b = p.wheelbase - p.a;
    // gomme, cambio e sterzo del mezzo (se mancano: i valori di serie)
    car.tireMu = p.tireMu || 1.05;
    car.shiftTime = p.shiftTime || 0.2;
    car.steerSpeed = p.steerSpeed || 3.2;
    car.maxSteerAngle = ((p.maxSteerDeg || 33) * Math.PI) / 180;
    car.maxBrakeForce = 0.95 * car.tireMu * car.mass * g;
    car.rollingResistance = 0.013 * car.mass * g;
    car.engineBraking = 0.06 * car.mass * g;
    car.cgHeightBase = p.cgHeight || 0.55;
    car.yawInertia = p.yawInertia || 1;
    car.sideArea = p.sideArea || 1;
    car.drivetrain = p.drivetrain || "rwd";
    car.offroad = p.offroad || 0;
    car.isBike = !!p.isBike;
    car.downforce = p.downforce || 0;
    // 0.8.0: risposta del motore e retromarcia del mezzo
    car.throttleLag = p.throttleLag || 0.08;
    car.engineInertia = p.engineInertia || 1;
    car.maxReverseSpeed = (p.reverseMaxKmh || 25) / 3.6;
    // 1.0.0: prontezza dello sterzo da tastiera del mezzo
    car.keySteerTime = p.keySteerTime || 0.3;
    car.steerIn = 0;
    if (!car.isBike) {
      car.fallen = false;
      car.lean = 0;
      car.wheelie = 0;
      car.wheelieRate = 0;
    }
    // 1.1.0: potenza, carico, gancio. Massa e baricentro "a vuoto" restano a
    // parte: il carico si somma (setCargo) e si tiene cambiando mezzo, nei
    // limiti del nuovo (0 se non ha un vano).
    car.powerKw = p.powerKw || 0;
    car.massBase = p.mass;
    car.cgBase = car.cgHeightBase;
    car.aBase = car.a;
    car.yawInertiaBase = car.yawInertia;
    car.cargoMax = p.cargoMax || 0;
    car.cargoSetup = null; // si rilegge setup.cargo al prossimo passo
    if (typeof car.setCargo === "function") car.setCargo(car.cargo || 0);
    car.canTow = !!p.canTow;
    if (car.trailer && !car.canTow) car.trailer = null;
    if (car.gear > car.gearTopKmh.length) car.gear = car.gearTopKmh.length;
  }

  window.CarModels = { CAR_MODELS, CAR_COLORS, applyCarPhysics };
})();
