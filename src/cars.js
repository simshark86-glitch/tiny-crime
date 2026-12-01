// ============================================================================
// AUTO DEL GARAGE — misure del modello 3D e dati per la fisica di ogni auto.
// Le misure della carrozzeria (L, W) devono coincidere con l'ingombro usato
// per le collisioni (halfLength = L/2, halfWidth = W/2 + 2 cm di ruote).
// ============================================================================

(function () {
  const CAR_MODELS = {
    utilitaria: {
      name: "Utilitaria",
      measured: { vmaxKmh: 218, zeroTo100S: 6.8 }, // misurati nel gioco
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
        gearTopKmh: [50, 85, 120, 155, 190, 225],
        corneringGrip: 1.5,
        dragCoeff: 0.65,
        halfLength: 2.0,
        halfWidth: 0.88,
        a: 1.1,
        wheelbase: 2.6,
      },
      color: "#c8161b",
    },
    sportiva: {
      name: "Sportiva",
      measured: { vmaxKmh: 278, zeroTo100S: 5.7 },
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
      },
      color: "#f2b705",
    },
    furgone: {
      name: "Furgone",
      measured: { vmaxKmh: 174, zeroTo100S: 10.5 },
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
      },
      color: "#f4f4f2",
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
    car.maxBrakeForce = 0.95 * car.tireMu * car.mass * g;
    car.rollingResistance = 0.013 * car.mass * g;
    car.engineBraking = 0.06 * car.mass * g;
    if (car.gear > car.gearTopKmh.length) car.gear = car.gearTopKmh.length;
  }

  window.CarModels = { CAR_MODELS, CAR_COLORS, applyCarPhysics };
})();
