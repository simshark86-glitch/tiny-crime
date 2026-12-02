// Suoni del gioco generati al volo con Web Audio: nessun file audio da
// scaricare. Gruppi con volume proprio (Opzioni):
//   - motore: quattro cilindri, sei in linea, V8 o elettrico (Opzioni);
//     marcia e giri arrivano dalla fisica (CarPhysics), scoppiettii in
//     rilascio, motorino d'avviamento, fischio morbido del turbo e sbuffo
//     della valvola, scatto della leva del freno a mano;
//   - gomme: sgommata, pattinamento, ABS, rotolamento su asfalto o pavé;
//   - effetti: urti, strisciate contro i muri, clacson, vento, sirene e
//     clacson delle altre auto (voci posizionate nello spazio);
//   - città: brusio del traffico lontano, campane lontane e voci di
//     passanti (rari e bassi);
//   - radio: musica generata qui (nessun brano registrato), poche stazioni;
//     esce senza filtro abitacolo, a volume basso.
// Gli urti e le strisciate si sentono dal lato in cui avvengono.
// window.UiSound: clic leggeri dell'interfaccia (contesto audio a parte,
// così suonano anche col gioco in pausa).
// In prima persona tutto passa da un filtro "abitacolo"; tra i palazzi
// stretti cresce l'eco.
// Il browser accende l'audio solo dopo un gesto: si parte al primo tasto.

(function () {
  "use strict";

  const SPEED_OF_SOUND = 343; // m/s, per l'effetto Doppler delle sirene

  // Tipi di motore: scoppi per giro (mult), sotto-tono (subDiv, sub), parte
  // alta (high), leggera stonatura (detune), timbro (bright).
  const ENGINES = {
    "4cil": { mult: 2, subDiv: 2, sub: 0.45, high: 1, detune: 1.006, bright: 0 },
    "6cil": { mult: 3, subDiv: 3, sub: 0.3, high: 1.25, detune: 1.004, bright: 150 },
    v8: { mult: 4, subDiv: 4, sub: 0.7, high: 0.8, detune: 1.015, bright: -60 },
    elettrico: { electric: true },
  };
  // "auto": motore di serie di ogni mezzo (tutti quattro cilindri, come prima)
  const ENGINE_FOR_MODEL = {};

  // --- Radio: musica generata, nessun brano protetto --------------------------
  // Accordi in semitoni dalla tonica (root, numero MIDI); bass = tonica di ogni
  // accordo; scale = note della melodia.
  const RADIO_STATIONS = [
    {
      id: "lounge", name: "Radio Lounge", bpm: 84, root: 50,
      chords: [[0, 3, 7, 10], [5, 9, 12, 15], [-2, 2, 5, 9], [7, 10, 14, 17]], bass: [0, 5, -2, 7], scale: [0, 3, 5, 7, 10],
    },
    {
      id: "notte", name: "Radio Notte", bpm: 96, root: 45,
      chords: [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]], bass: [0, -4, 3, -2], scale: [0, 3, 5, 7, 10],
    },
    {
      id: "calma", name: "Radio Calma", bpm: 66, root: 48,
      chords: [[0, 4, 7, 11], [-3, 0, 4, 7], [5, 9, 12, 16], [7, 11, 14, 16]], bass: [0, -3, 5, 7], scale: [0, 2, 4, 7, 9],
    },
  ];

  // generatore pseudo-casuale ripetibile (stesso seme, stessa musica)
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function midiHz(n) {
    return 440 * Math.pow(2, (n - 69) / 12);
  }

  // Note di una battuta (4 tempi): [{ t, d (tempi), n (MIDI), v 0..1, i (strumento) }].
  // Funzione pura: stessa stazione, battuta e seme danno le stesse note.
  function radioBar(stIdx, bar, seed) {
    const st = RADIO_STATIONS[stIdx];
    if (!st) return [];
    const r = rng((seed * 7919 + bar * 104729 + stIdx * 15485863) >>> 0);
    const phrase = Math.floor(bar / 8);
    const pr = rng((seed * 31 + phrase * 977 + stIdx) >>> 0);
    // ogni 8 battute a volte si scambiano gli accordi 2 e 3
    const order = pr() < 0.4 ? [0, 2, 1, 3] : [0, 1, 2, 3];
    const ci = order[bar % 4];
    const chord = st.chords[ci];
    const root = st.root;
    const bass = root + st.bass[ci] - 12;
    const ev = [];
    const melody = (prob, oct, inst, v) => {
      let deg = Math.floor(r() * st.scale.length);
      for (let k = 0; k < 8; k++) {
        if (r() > prob) continue;
        deg = Math.max(0, Math.min(st.scale.length * 2 - 1, deg + Math.floor(r() * 5) - 2));
        const n = root + oct + st.scale[deg % st.scale.length] + 12 * Math.floor(deg / st.scale.length);
        ev.push({ t: k * 0.5, d: r() < 0.5 ? 0.5 : 1, n, v, i: inst });
      }
    };
    if (st.id === "lounge") {
      for (const c of chord) ev.push({ t: 0, d: 1.5, n: root + 12 + c, v: 0.45, i: "keys" });
      if (r() < 0.7) for (const c of chord) ev.push({ t: 2.5, d: 1, n: root + 12 + c, v: 0.3, i: "keys" });
      ev.push({ t: 0, d: 1.8, n: bass, v: 0.8, i: "bass" });
      ev.push({ t: 2, d: 1.4, n: r() < 0.5 ? bass + 7 : bass, v: 0.65, i: "bass" });
      if (r() < 0.4) ev.push({ t: 3.5, d: 0.5, n: bass + (r() < 0.5 ? -1 : 2), v: 0.5, i: "bass" });
      ev.push({ t: 1, d: 0.25, n: 0, v: 0.5, i: "brush" }, { t: 3, d: 0.25, n: 0, v: 0.5, i: "brush" });
      melody(0.3, 12, "keys", 0.3);
    } else if (st.id === "notte") {
      ev.push(...chord.map((c) => ({ t: 0, d: 4, n: root + 12 + c, v: 0.35, i: "pad" })));
      const up = bar % 2 === 0;
      for (let k = 0; k < 8; k++) {
        const j = up ? k % chord.length : (chord.length - 1 - (k % chord.length));
        ev.push({ t: k * 0.5, d: 0.45, n: root + 24 + chord[j], v: 0.28, i: "pluck" });
      }
      for (let k = 0; k < 4; k++) ev.push({ t: k, d: 0.8, n: bass, v: 0.55, i: "bass" });
      ev.push({ t: 0, d: 0.3, n: 0, v: 0.6, i: "kick" }, { t: 2, d: 0.3, n: 0, v: 0.5, i: "kick" });
    } else {
      ev.push({ t: 0, d: 4, n: bass + 12, v: 0.45, i: "piano" });
      for (let k = 0; k < 4; k++) ev.push({ t: k, d: 2, n: root + 12 + chord[k % chord.length], v: 0.32, i: "piano" });
      melody(0.25, 12, "piano", 0.28);
    }
    return ev;
  }

  function clamp(x, a, b) {
    return Math.max(a, Math.min(b, x));
  }

  function makeNoiseBuffer(ctx, seconds, brown) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else {
        d[i] = w;
      }
    }
    return buf;
  }

  function makeDriveCurve(amount) {
    const n = 1024;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(amount * x) / Math.tanh(amount);
    }
    return curve;
  }

  // Risposta all'impulso sintetica per l'eco tra i palazzi.
  function makeImpulse(ctx, seconds, decay) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // prime riflessioni marcate, poi coda che si spegne
        const early = i < ctx.sampleRate * 0.06 && Math.random() < 0.004 ? 1.5 : 0;
        d[i] = ((Math.random() * 2 - 1) + early) * Math.pow(1 - t, decay);
      }
    }
    return buf;
  }

  function loopNoise(ctx, buffer) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = Math.random() * (buffer.duration - 0.5);
    src.start(0, Math.random() * buffer.duration);
    return src;
  }

  class CarAudio {
    constructor() {
      this.ctx = null;
      this.started = false;
      this.paused = false;
      this.enabled = true; // audio scelto da chi gioca (tasto N o pulsante)
      this.volumes = { master: 0.8, engine: 0.8, tires: 0.8, effects: 0.8, city: 0.5 };
      this.interior = false;
      this.enclosure = 0; // 0 = spazio aperto, 1 = via stretta tra palazzi
      this.load = 0;
      this.lastImpactCount = 0;
      this.prevThrottle = 0;
      this.popTimer = 0;
      this.popsLeft = 0;
      this.startTimer = 0; // > 0 durante l'avviamento
      this.hornOn = false;
      this.cityTimer = 4;
      this.surface = "asfalto";
      this.voices = new Map(); // voci di altri veicoli (sirene, clacson)
      // carattere del mezzo: giri più alti o più bassi, timbro più chiaro o cupo
      this.profile = { pitch: 1, bright: 0, horn: [415, 494] };
      this.wetLevel = 0;
      this.windLevel = 0;
      this.modelId = "utilitaria";
      this.engineType = "auto"; // scelta nelle Opzioni
      this.turboOn = true;
      this.boost = 0; // pressione del turbo stimata 0..1
      this.prevHand = false;
      this.hbCooldown = 0;
      this.bellTimer = 90 + Math.random() * 120; // campane lontane, rare
      this.voiceTimer = 10; // voci di passanti
      this.pedLevel = 0.5;
      this.radioStation = 0; // 0 = spenta
      this.radioMuted = false;
      this.radio = null; // stazione che suona: { idx, bar, next, seed, out }
    }

    // tipo di motore effettivo: scelta delle Opzioni o quello del mezzo
    engineKind() {
      const k = this.engineType && this.engineType !== "auto" ? this.engineType : ENGINE_FOR_MODEL[this.modelId] || "4cil";
      return ENGINES[k] ? k : "4cil";
    }

    // Suono del mezzo: moto più acuta, furgone e 4x4 più cupi, sportiva piena.
    setProfile(modelId) {
      const P = {
        utilitaria: { pitch: 1, bright: 0, horn: [415, 494] },
        sportiva: { pitch: 0.92, bright: 250, horn: [440, 554] },
        furgone: { pitch: 0.8, bright: -120, horn: [330, 392] },
        fuoristrada: { pitch: 0.86, bright: -60, horn: [349, 415] },
        moto: { pitch: 1.3, bright: 380, horn: [587, 698] },
      };
      this.profile = P[modelId] || P.utilitaria;
      this.modelId = modelId;
      if (this.hornOscs) this.hornOscs.forEach((o, i) => o.frequency.setValueAtTime(this.profile.horn[i], this.ctx.currentTime));
    }

    // 0..1: quanto è bagnata la strada (fruscio delle gomme sull'acqua)
    setWet(level) {
      this.wetLevel = clamp(level || 0, 0, 1);
    }

    // 0..1: forza del vento (raffiche che si sentono anche da fermi)
    setWind(level) {
      this.windLevel = clamp(level || 0, 0, 1);
    }

    // Va chiamata dentro un gesto dell'utente (pressione di un tasto).
    // Con l'audio spento non accende nulla.
    start() {
      if (!this.enabled) return;
      if (this.started) {
        this.applyState();
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      this.started = true;
      this.build();
      this.applyVolumes();
      this.playStarter();
    }

    build() {
      const ctx = this.ctx;

      // --- Catena d'uscita: gruppi → abitacolo → (secco + eco) → master ---
      this.master = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.ratio.value = 3;
      comp.knee.value = 12;
      this.master.connect(comp).connect(ctx.destination);

      this.cabin = ctx.createBiquadFilter(); // filtro abitacolo (prima persona)
      this.cabin.type = "lowpass";
      this.cabin.frequency.value = 20000;
      this.cabin.Q.value = 0.5;
      this.dry = ctx.createGain();
      this.reverb = ctx.createConvolver();
      this.reverb.buffer = makeImpulse(ctx, 1.6, 3);
      this.wet = ctx.createGain();
      this.wet.gain.value = 0;
      this.cabin.connect(this.dry).connect(this.master);
      this.cabin.connect(this.reverb).connect(this.wet).connect(this.master);

      this.bus = {};
      for (const name of ["engine", "tires", "effects", "city"]) {
        this.bus[name] = ctx.createGain();
        // la città resta fuori dal filtro abitacolo solo in parte
        this.bus[name].connect(this.cabin);
      }

      this.noise = makeNoiseBuffer(ctx, 3, false);
      this.brown = makeNoiseBuffer(ctx, 3, true);

      // radio: fuori dal filtro abitacolo e dall'eco; da fuori si sente ovattata
      this.radioTone = ctx.createBiquadFilter();
      this.radioTone.type = "lowpass";
      this.radioTone.frequency.value = 1800;
      this.radioOut = ctx.createGain();
      this.radioOut.gain.value = 0;
      this.radioOut.connect(this.radioTone).connect(this.master);

      this.buildEngine();
      this.buildTires();
      this.buildEffects();
      this.buildCity();
    }

    buildEngine() {
      const ctx = this.ctx;
      // Onda morbida: armoniche che calano in fretta (niente ronzio da
      // dente di sega), più una seconda appena stonata per un suono pieno e
      // un sotto-tono sinusoidale per il rombo.
      const N = 14;
      const re = new Float32Array(N + 1);
      const im = new Float32Array(N + 1);
      for (let n = 1; n <= N; n++) im[n] = (n % 2 ? 1 : 0.6) / Math.pow(n, 1.7);
      const soft = ctx.createPeriodicWave(re, im);
      this.engOsc1 = ctx.createOscillator();
      this.engOsc1.setPeriodicWave(soft);
      this.engOsc2 = ctx.createOscillator();
      this.engOsc2.type = "sine";
      this.engOsc3 = ctx.createOscillator();
      this.engOsc3.setPeriodicWave(soft);
      const g1 = ctx.createGain();
      g1.gain.value = 0.55;
      const g2 = ctx.createGain();
      g2.gain.value = 0.45;
      this.engSubGain = g2;
      this.engHighGain = ctx.createGain();
      this.engHighGain.gain.value = 0.3;
      this.engShaper = ctx.createWaveShaper();
      this.engShaper.curve = makeDriveCurve(1.3);
      this.engShaper.oversample = "4x";
      this.engFilter = ctx.createBiquadFilter();
      this.engFilter.type = "lowpass";
      this.engFilter.Q.value = 0.7;
      this.engFilter.frequency.value = 400;
      this.intakeSrc = loopNoise(ctx, this.noise);
      this.intakeFilter = ctx.createBiquadFilter();
      this.intakeFilter.type = "bandpass";
      this.intakeFilter.Q.value = 1.2;
      this.intakeGain = ctx.createGain();
      this.intakeGain.gain.value = 0;
      this.engGain = ctx.createGain();
      this.engGain.gain.value = 0;
      this.engOsc1.connect(g1).connect(this.engShaper);
      this.engOsc2.connect(g2).connect(this.engShaper);
      this.engOsc3.connect(this.engHighGain).connect(this.engShaper);
      this.engShaper.connect(this.engFilter).connect(this.engGain);
      this.intakeSrc.connect(this.intakeFilter).connect(this.intakeGain).connect(this.engGain);
      this.engGain.connect(this.bus.engine);
      this.engOsc1.start();
      this.engOsc2.start();
      this.engOsc3.start();

      // Elettrico: due sinusoidi morbide che salgono con la velocità
      this.elecOsc = ctx.createOscillator();
      this.elecOsc.type = "sine";
      this.elecOsc2 = ctx.createOscillator();
      this.elecOsc2.type = "sine";
      const e2 = ctx.createGain();
      e2.gain.value = 0.3;
      this.elecGain = ctx.createGain();
      this.elecGain.gain.value = 0;
      this.elecOsc.connect(this.elecGain);
      this.elecOsc2.connect(e2).connect(this.elecGain);
      this.elecGain.connect(this.bus.engine);
      this.elecOsc.start();
      this.elecOsc2.start();

      // Turbo: fischio morbido (sinusoide filtrata), sale con la pressione
      this.turboOsc = ctx.createOscillator();
      this.turboOsc.type = "sine";
      this.turboOsc.frequency.value = 700;
      const tf = ctx.createBiquadFilter();
      tf.type = "lowpass";
      tf.frequency.value = 2200;
      this.turboGain = ctx.createGain();
      this.turboGain.gain.value = 0;
      this.turboOsc.connect(tf).connect(this.turboGain).connect(this.bus.engine);
      this.turboOsc.start();
    }

    buildTires() {
      const ctx = this.ctx;
      // Sgommata: fruscio filtrato + fischio
      const src = loopNoise(ctx, this.noise);
      this.skidBand1 = ctx.createBiquadFilter();
      this.skidBand1.type = "bandpass";
      this.skidBand1.frequency.value = 900;
      this.skidBand1.Q.value = 1.2;
      this.skidBand2 = ctx.createBiquadFilter();
      this.skidBand2.type = "bandpass";
      this.skidBand2.frequency.value = 1700;
      this.skidBand2.Q.value = 2;
      const mix = ctx.createGain();
      src.connect(this.skidBand1).connect(mix);
      src.connect(this.skidBand2).connect(mix);
      this.squeal = ctx.createOscillator();
      this.squeal.type = "sine";
      this.squeal.frequency.value = 800;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5;
      const depth = ctx.createGain();
      depth.gain.value = 18;
      lfo.connect(depth).connect(this.squeal.frequency);
      const sqg = ctx.createGain();
      sqg.gain.value = 0.06;
      this.squeal.connect(sqg).connect(mix);
      this.squeal.start();
      lfo.start();
      // Pulsazione dell'ABS: modula il volume della sgommata
      this.absMod = ctx.createGain();
      this.absMod.gain.value = 1;
      this.skidGain = ctx.createGain();
      this.skidGain.gain.value = 0;
      mix.connect(this.absMod).connect(this.skidGain).connect(this.bus.tires);

      // Rotolamento: rombo basso che cresce con la velocità; sul pavé vibra.
      const roll = loopNoise(ctx, this.brown);
      this.rollFilter = ctx.createBiquadFilter();
      this.rollFilter.type = "lowpass";
      this.rollFilter.frequency.value = 250;
      this.rollMod = ctx.createGain(); // tremolo del pavé
      this.rollMod.gain.value = 1;
      this.rollLfo = ctx.createOscillator();
      this.rollLfo.frequency.value = 20;
      this.rollLfoDepth = ctx.createGain();
      this.rollLfoDepth.gain.value = 0;
      this.rollLfo.connect(this.rollLfoDepth).connect(this.rollMod.gain);
      this.rollLfo.start();
      this.rollGain = ctx.createGain();
      this.rollGain.gain.value = 0;
      roll.connect(this.rollFilter).connect(this.rollMod).connect(this.rollGain).connect(this.bus.tires);
    }

    buildEffects() {
      const ctx = this.ctx;
      // Vento: soffio basso e cupo (rumore "marrone" filtrato in basso), mai
      // il fruscio acuto di prima, che dava fastidio
      const wind = loopNoise(ctx, this.brown);
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = "lowpass";
      this.windFilter.frequency.value = 300;
      this.windFilter.Q.value = 0.3;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0;
      wind.connect(this.windFilter).connect(this.windGain).connect(this.bus.effects);

      // Strisciata contro un muro: rumore ruvido
      const scr = loopNoise(ctx, this.noise);
      this.scrapeFilter = ctx.createBiquadFilter();
      this.scrapeFilter.type = "bandpass";
      this.scrapeFilter.frequency.value = 900;
      this.scrapeFilter.Q.value = 1.5;
      this.scrapeGain = ctx.createGain();
      this.scrapeGain.gain.value = 0;
      this.scrapePan = ctx.createStereoPanner(); // dal lato del muro
      scr.connect(this.scrapeFilter).connect(this.scrapeGain).connect(this.scrapePan).connect(this.bus.effects);

      // Clacson: due note quadre filtrate
      this.hornGain = ctx.createGain();
      this.hornGain.gain.value = 0;
      const hornFilter = ctx.createBiquadFilter();
      hornFilter.type = "bandpass";
      hornFilter.frequency.value = 900;
      hornFilter.Q.value = 0.8;
      this.hornOscs = [];
      for (const f of this.profile.horn) {
        const o = ctx.createOscillator();
        o.type = "triangle";
        o.frequency.value = f;
        o.connect(hornFilter);
        o.start();
        this.hornOscs.push(o);
      }
      hornFilter.connect(this.hornGain).connect(this.bus.effects);

      // Gomme sul bagnato: fruscio acuto che cresce con la velocità
      const hiss = loopNoise(ctx, this.noise);
      const hf = ctx.createBiquadFilter();
      hf.type = "highpass";
      hf.frequency.value = 2400;
      this.hissGain = ctx.createGain();
      this.hissGain.gain.value = 0;
      hiss.connect(hf).connect(this.hissGain).connect(this.bus.tires);

      // Ronzio della retromarcia (ingranaggi a denti dritti)
      this.revOsc = ctx.createOscillator();
      this.revOsc.type = "sine";
      this.revOsc.frequency.value = 400;
      this.revGain = ctx.createGain();
      this.revGain.gain.value = 0;
      this.revOsc.connect(this.revGain).connect(this.bus.engine);
      this.revOsc.start();

      // Pioggia: fruscio largo
      const rain = loopNoise(ctx, this.noise);
      const rf = ctx.createBiquadFilter();
      rf.type = "bandpass";
      rf.frequency.value = 1800;
      rf.Q.value = 0.4;
      this.rainGain = ctx.createGain();
      this.rainGain.gain.value = 0;
      rain.connect(rf).connect(this.rainGain).connect(this.bus.city);
    }

    // Di notte il brusio lontano della città cala (meno traffico).
    setCityNight(night) {
      if (!this.started || this.cityNight === !!night) return;
      this.cityNight = !!night;
      this.cityGain.gain.setTargetAtTime(night ? 0.05 : 0.12, this.ctx.currentTime, 2);
    }

    setRain(level) {
      this.rainLevel = level;
    }

    buildCity() {
      const ctx = this.ctx;
      // Brusio del traffico lontano che va e viene
      const bed = loopNoise(ctx, this.brown);
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 420;
      this.cityGain = ctx.createGain();
      this.cityGain.gain.value = 0.12;
      const swell = ctx.createOscillator();
      swell.frequency.value = 0.07;
      const swellDepth = ctx.createGain();
      swellDepth.gain.value = 0.05;
      swell.connect(swellDepth).connect(this.cityGain.gain);
      swell.start();
      bed.connect(f).connect(this.cityGain).connect(this.bus.city);
    }

    // --- Stato ---
    setPaused(paused) {
      this.paused = paused;
      this.applyState();
    }

    // Accende o spegne l'audio. Accenderlo va fatto dentro un gesto.
    setEnabled(enabled) {
      this.enabled = enabled;
      if (enabled && !this.started) this.start();
      else this.applyState();
    }

    applyState() {
      if (!this.started) return;
      const run = this.enabled && !this.paused;
      if (run && this.ctx.state === "suspended") this.ctx.resume();
      if (!run && this.ctx.state === "running") this.ctx.suspend();
    }

    // volumi 0..1: { master, engine, tires, effects, city }
    setVolumes(v) {
      Object.assign(this.volumes, v);
      this.applyVolumes();
    }

    applyVolumes() {
      const v = this.volumes;
      if (v.engineType !== undefined) this.engineType = v.engineType;
      if (v.turbo !== undefined) this.turboOn = !!v.turbo;
      if (!this.started) return;
      const t = this.ctx.currentTime;
      this.master.gain.setTargetAtTime(0.5 * v.master, t, 0.05);
      for (const name of Object.keys(this.bus)) {
        this.bus[name].gain.setTargetAtTime(v[name], t, 0.05);
      }
      this.radioOut.gain.setTargetAtTime(this.radioMuted ? 0 : 0.7 * (v.radio === undefined ? 0.35 : v.radio), t, 0.1);
      if (v.radioStation !== undefined) this.setRadioStation(Number(v.radioStation) || 0);
    }

    // --- Radio ---
    // Stazione 0 = spenta, 1..N. Cambiare stazione sfuma quella di prima.
    setRadioStation(n) {
      n = Math.max(0, Math.min(RADIO_STATIONS.length, Math.round(n) || 0));
      this.radioStation = n;
      this.volumes.radioStation = n;
      if (!this.started) return;
      const cur = this.radio;
      if (cur && cur.idx === n - 1) return;
      const t = this.ctx.currentTime;
      if (cur) {
        cur.out.gain.setTargetAtTime(0, t, 0.08);
        const old = cur.out;
        setTimeout(() => old.disconnect(), 800);
        this.radio = null;
      }
      if (n === 0) return;
      const out = this.ctx.createGain();
      out.gain.value = 0;
      out.gain.setTargetAtTime(1, t + 0.05, 0.15);
      out.connect(this.radioOut);
      this.radio = { idx: n - 1, bar: 0, next: t + 0.15, seed: Math.floor(Math.random() * 1e6), out };
    }

    // Stazione dopo (l'ultima porta a "spenta"). Restituisce il nome da mostrare.
    radioNext() {
      const n = (this.radioStation + 1) % (RADIO_STATIONS.length + 1);
      this.setRadioStation(n);
      const GS = window.GameSettings;
      if (GS) {
        GS.settings.audio.radioStation = n;
        GS.save();
      }
      return n === 0 ? "Radio spenta" : RADIO_STATIONS[n - 1].name;
    }

    // A piedi lontano dall'auto, la radio tace.
    setRadioMuted(m) {
      if (this.radioMuted === !!m) return;
      this.radioMuted = !!m;
      this.applyVolumes();
    }

    // Programma le battute della radio fino a poco più avanti dell'ora attuale.
    updateRadio() {
      const R = this.radio;
      if (!R) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const st = RADIO_STATIONS[R.idx];
      const beat = 60 / st.bpm;
      if (R.next < now - 0.5) R.next = now + 0.05; // rimasti indietro (pausa lunga)
      this.radioTone.frequency.setTargetAtTime(this.interior ? 6000 : 1800, now, 0.2);
      while (R.next < now + 0.3) {
        for (const e of radioBar(R.idx, R.bar, R.seed)) this.radioNote(e, R.next + e.t * beat, e.d * beat, R.out);
        R.next += 4 * beat;
        R.bar += 1;
      }
    }

    radioNote(e, t, dur, out) {
      const ctx = this.ctx;
      const g = ctx.createGain();
      const peak = 0.11 * e.v;
      g.gain.setValueAtTime(0, t);
      g.connect(out);
      const end = (x) => x.stop(t + dur + 1.6);
      if (e.i === "brush") {
        // spazzola: soffio corto e basso
        const n = ctx.createBufferSource();
        n.buffer = this.noise;
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = 1500;
        g.gain.linearRampToValueAtTime(peak * 0.35, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
        n.connect(f).connect(g);
        n.start(t, Math.random() * 2);
        n.stop(t + 0.2);
        return;
      }
      if (e.i === "kick") {
        const o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.setValueAtTime(110, t);
        o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
        g.gain.linearRampToValueAtTime(peak * 1.4, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
        o.connect(g);
        o.start(t);
        o.stop(t + 0.32);
        return;
      }
      const hz = midiHz(e.n);
      if (e.i === "pad") {
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = 900;
        for (const det of [-6, 6]) {
          const o = ctx.createOscillator();
          o.type = "sawtooth";
          o.frequency.value = hz;
          o.detune.value = det;
          o.connect(f);
          o.start(t);
          end(o);
        }
        f.connect(g);
        g.gain.linearRampToValueAtTime(peak * 0.5, t + 0.5);
        g.gain.setValueAtTime(peak * 0.5, t + Math.max(0.5, dur - 0.2));
        g.gain.linearRampToValueAtTime(0, t + dur + 0.6);
        return;
      }
      if (e.i === "bass") {
        const o = ctx.createOscillator();
        o.type = "triangle";
        o.frequency.value = hz;
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = 420;
        o.connect(f).connect(g);
        g.gain.linearRampToValueAtTime(peak * 1.3, t + 0.012);
        g.gain.setTargetAtTime(peak * 0.7, t + 0.05, 0.2);
        g.gain.setTargetAtTime(0, t + dur, 0.06);
        o.start(t);
        end(o);
        return;
      }
      // keys, pluck, piano: corpo sinusoidale/triangolare con una armonica morbida
      const o = ctx.createOscillator();
      o.type = e.i === "keys" ? "sine" : "triangle";
      o.frequency.value = hz;
      const o2 = ctx.createOscillator();
      o2.type = "sine";
      o2.frequency.value = hz * 2;
      const g2 = ctx.createGain();
      g2.gain.value = e.i === "keys" ? 0.25 : 0.12;
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = e.i === "pluck" ? 1800 : 2600;
      o.connect(f);
      o2.connect(g2).connect(f);
      f.connect(g);
      const decay = e.i === "pluck" ? 0.35 : e.i === "piano" ? 1.6 : 1.1;
      g.gain.linearRampToValueAtTime(peak, t + 0.008);
      g.gain.setTargetAtTime(0, t + 0.01, decay / 3);
      o.start(t);
      o2.start(t);
      end(o);
      end(o2);
    }

    setInterior(interior) {
      this.interior = interior;
    }

    setEnclosure(x) {
      this.enclosure = clamp(x, 0, 1);
    }

    setSurface(name) {
      this.surface = name;
    }

    setHorn(on) {
      this.hornOn = on;
      if (!this.started) return;
      const t = this.ctx.currentTime;
      this.hornGain.gain.setTargetAtTime(on ? 0.18 : 0, t, on ? 0.015 : 0.05);
    }

    // Motorino d'avviamento, poi il motore prende giri (all'inizio e dopo R).
    // Elettrico: solo due note dolci di "pronto".
    playStarter() {
      if (!this.started) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      if (this.engineKind() === "elettrico") {
        this.startTimer = 0;
        [[392, 0], [587, 0.12]].forEach(([fr, st]) => {
          const o = ctx.createOscillator();
          o.type = "sine";
          o.frequency.value = fr;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, t + st);
          g.gain.linearRampToValueAtTime(0.04, t + st + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0005, t + st + 0.5);
          o.connect(g).connect(this.bus.engine);
          o.start(t + st);
          o.stop(t + st + 0.55);
        });
        return;
      }
      this.startTimer = 1.1;
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = 85;
      const am = ctx.createOscillator(); // compressioni dei cilindri
      am.frequency.value = 9;
      const amDepth = ctx.createGain();
      amDepth.gain.value = 0.5;
      const g = ctx.createGain();
      g.gain.value = 0;
      const amGain = ctx.createGain();
      amGain.gain.value = 0.5;
      am.connect(amDepth).connect(amGain.gain);
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 500;
      o.connect(f).connect(amGain).connect(g).connect(this.bus.engine);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.05);
      g.gain.setValueAtTime(0.18, t + 0.65);
      g.gain.linearRampToValueAtTime(0, t + 0.8);
      o.start(t);
      am.start(t);
      o.stop(t + 0.85);
      am.stop(t + 0.85);
    }

    // Urto: colpo sordo più lamiera, forte quanto la velocità d'impatto.
    // pan -1..1: lato dell'urto (sinistra / destra).
    playImpact(speed, pan) {
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const k = clamp(speed / 12, 0.08, 1);
      const side = ctx.createStereoPanner();
      side.pan.value = clamp(pan || 0, -0.85, 0.85);
      side.connect(this.bus.effects);
      const thud = ctx.createOscillator();
      thud.type = "sine";
      thud.frequency.setValueAtTime(90, t);
      thud.frequency.exponentialRampToValueAtTime(38, t + 0.25);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.6 * k, t);
      tg.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      thud.connect(tg).connect(side);
      thud.start(t);
      thud.stop(t + 0.4);

      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const nf = ctx.createBiquadFilter();
      nf.type = "bandpass";
      nf.frequency.value = 1800 + Math.random() * 1500;
      nf.Q.value = 2;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.3 * k, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.15 + 0.4 * k);
      n.connect(nf).connect(ng).connect(side);
      n.start(t, Math.random() * 2);
      n.stop(t + 0.7);

      // vetri e pezzi negli urti forti
      if (k > 0.6) {
        for (let i = 0; i < 6; i++) {
          const o = ctx.createOscillator();
          o.type = "sine";
          o.frequency.value = 2500 + Math.random() * 4000;
          const g = ctx.createGain();
          const st = t + 0.03 + Math.random() * 0.25;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.setValueAtTime(0.025, st);
          g.gain.exponentialRampToValueAtTime(0.0001, st + 0.12);
          o.connect(g).connect(side);
          o.start(t);
          o.stop(st + 0.15);
        }
      }
    }

    // Fischietto del vigile: due fischi brevi.
    // Campanello di una bici (due "dring" leggeri), più piano se lontana.
    playBell(dist) {
      if (!this.started || !this.enabled || this.paused) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const lv = clamp(0.05 * (12 / Math.max(12, dist)), 0.005, 0.05);
      for (const st of [0, 0.16]) {
        for (const f of [2350, 3120]) {
          const o = ctx.createOscillator();
          o.type = "sine";
          o.frequency.value = f;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, t + st);
          g.gain.linearRampToValueAtTime(lv, t + st + 0.005);
          g.gain.exponentialRampToValueAtTime(0.0005, t + st + 0.35);
          o.connect(g).connect(this.bus.city);
          o.start(t + st);
          o.stop(t + st + 0.4);
        }
      }
    }

    // Colpo sordo della cassa su dossi, tombini e cordoli.
    playThump(strength) {
      if (!this.started || !this.enabled || this.paused) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(90, t);
      o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
      const g = ctx.createGain();
      const lv = clamp(0.08 + strength * 0.2, 0, 0.45);
      g.gain.setValueAtTime(lv, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      o.connect(g).connect(this.bus.effects);
      o.start(t);
      o.stop(t + 0.25);
    }

    playWhistle() {
      if (!this.started) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      for (const st of [0, 0.32]) {
        const o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.setValueAtTime(2900, t + st);
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 35;
        const ld = ctx.createGain();
        ld.gain.value = 120;
        lfo.connect(ld).connect(o.frequency);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t + st);
        g.gain.linearRampToValueAtTime(0.07, t + st + 0.02);
        g.gain.setValueAtTime(0.07, t + st + 0.22);
        g.gain.linearRampToValueAtTime(0, t + st + 0.26);
        o.connect(g).connect(this.bus.effects);
        o.start(t + st);
        lfo.start(t + st);
        o.stop(t + st + 0.3);
        lfo.stop(t + st + 0.3);
      }
    }

    // Scoppiettio dallo scarico.
    playPop() {
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 280 + Math.random() * 250;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.18 + Math.random() * 0.1, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.05 + Math.random() * 0.05);
      n.connect(f).connect(g).connect(this.bus.engine);
      n.start(t, Math.random() * 2);
      n.stop(t + 0.12);
    }

    // Ticchettio delle frecce: un "tic" secco quando la lampada si accende e
    // un "toc" più basso quando si spegne, come il relè di un'auto vera.
    playTick(on) {
      if (!this.started || !this.enabled || this.paused) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = on ? 3200 : 2100;
      f.Q.value = 6;
      const g = ctx.createGain();
      const lv = this.interior ? 0.16 : 0.06;
      g.gain.setValueAtTime(lv, t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.025);
      n.connect(f).connect(g).connect(this.bus.effects);
      n.start(t, Math.random() * 2);
      n.stop(t + 0.04);
    }

    // Cicalino di retromarcia (furgone): "bip" morbido a 1 kHz.
    playBeep(level) {
      if (!this.started || !this.enabled || this.paused) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = 1040;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(level, t + 0.01);
      g.gain.setValueAtTime(level, t + 0.22);
      g.gain.linearRampToValueAtTime(0, t + 0.26);
      o.connect(g).connect(this.bus.effects);
      o.start(t);
      o.stop(t + 0.3);
    }

    // Avviso del cruscotto (riserva, limitatore): due note dolci.
    playChime() {
      if (!this.started || !this.enabled || this.paused) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      [[880, 0], [660, 0.18]].forEach(([fr, st]) => {
        const o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.value = fr;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t + st);
        g.gain.linearRampToValueAtTime(0.06, t + st + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0005, t + st + 0.6);
        o.connect(g).connect(this.bus.effects);
        o.start(t + st);
        o.stop(t + st + 0.65);
      });
    }

    // Navigatore: un "ding" morbido poco prima della svolta.
    playNavDing() {
      if (!this.started || !this.enabled || this.paused) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = 1175;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.045, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.7);
      o.connect(g).connect(this.bus.effects);
      o.start(t);
      o.stop(t + 0.75);
    }

    // Sopra il limite: due "bip" bassi e brevi.
    playSpeedWarn() {
      if (!this.started || !this.enabled || this.paused) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      for (const st of [0, 0.16]) {
        const o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.value = 740;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t + st);
        g.gain.linearRampToValueAtTime(0.04, t + st + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0005, t + st + 0.12);
        o.connect(g).connect(this.bus.effects);
        o.start(t + st);
        o.stop(t + st + 0.14);
      }
    }

    // Cambiata: piccolo colpo meccanico della trasmissione.
    playShift(strength) {
      if (!this.started || !this.enabled || this.paused) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 520;
      const g = ctx.createGain();
      g.gain.setValueAtTime(clamp(0.04 + strength * 0.06, 0, 0.12) * (this.interior ? 1.4 : 1), t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.07);
      n.connect(f).connect(g).connect(this.bus.effects);
      n.start(t, Math.random() * 2);
      n.stop(t + 0.09);
    }

    // Sbuffo della valvola del turbo quando si toglie il gas: soffio breve e basso.
    playBlowOff(k) {
      if (!this.started || !this.enabled || this.paused) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.setValueAtTime(1500, t);
      f.frequency.exponentialRampToValueAtTime(700, t + 0.3);
      f.Q.value = 0.8;
      const g = ctx.createGain();
      const lv = clamp(0.035 * k, 0, 0.035) * (this.interior ? 0.7 : 1);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(lv, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.35);
      n.connect(f).connect(g).connect(this.bus.engine);
      n.start(t, Math.random() * 2);
      n.stop(t + 0.4);
    }

    // Leva del freno a mano: tre scatti del cricchetto tirandola, uno solo e
    // un colpetto basso lasciandola. Sottovoce, più chiaro dall'abitacolo.
    playHandbrake(pull) {
      if (!this.started || !this.enabled || this.paused) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const lv = this.interior ? 0.05 : 0.02;
      const clicks = pull ? 3 : 1;
      for (let i = 0; i < clicks; i++) {
        const st = t + i * 0.045;
        const n = ctx.createBufferSource();
        n.buffer = this.noise;
        const f = ctx.createBiquadFilter();
        f.type = "bandpass";
        f.frequency.value = 1100 + i * 60;
        f.Q.value = 3;
        const g = ctx.createGain();
        g.gain.setValueAtTime(lv, st);
        g.gain.exponentialRampToValueAtTime(0.0005, st + 0.025);
        n.connect(f).connect(g).connect(this.bus.effects);
        n.start(st, Math.random() * 2);
        n.stop(st + 0.04);
      }
      if (!pull) {
        const o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.setValueAtTime(150, t + 0.03);
        o.frequency.exponentialRampToValueAtTime(90, t + 0.1);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t + 0.03);
        g.gain.linearRampToValueAtTime(lv * 0.8, t + 0.035);
        g.gain.exponentialRampToValueAtTime(0.0005, t + 0.12);
        o.connect(g).connect(this.bus.effects);
        o.start(t + 0.03);
        o.stop(t + 0.14);
      }
    }

    // Campane lontane: pochi rintocchi bassi e ovattati, da un lato.
    playChurchBells() {
      if (!this.started || !this.enabled || this.paused) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const base = [196, 220, 247][Math.floor(Math.random() * 3)];
      const strokes = 3 + Math.floor(Math.random() * 4);
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 1300;
      const pan = ctx.createStereoPanner();
      pan.pan.value = (Math.random() * 2 - 1) * 0.7;
      f.connect(pan).connect(this.bus.city);
      // parziali di una campana (non armoniche), la più bassa dura di più
      const parts = [[0.5, 0.5, 4], [1, 1, 3], [1.19, 0.45, 2.2], [1.5, 0.3, 1.8], [2, 0.25, 1.4], [2.7, 0.1, 0.9]];
      for (let i = 0; i < strokes; i++) {
        const st = t + i * 1.7;
        const fr = i % 2 ? base * 0.84 : base; // due campane che si alternano
        for (const [m, a, dec] of parts) {
          const o = ctx.createOscillator();
          o.type = "sine";
          o.frequency.value = fr * m;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, st);
          g.gain.linearRampToValueAtTime(0.011 * a, st + 0.01);
          g.gain.exponentialRampToValueAtTime(0.00005, st + dec);
          o.connect(g).connect(f);
          o.start(st);
          o.stop(st + dec + 0.05);
        }
      }
    }

    // Voci di passanti: un borbottio lontano (sillabe di vocali filtrate),
    // senza parole e molto basso.
    playMurmur() {
      if (!this.started || !this.enabled || this.paused) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const len = 1.5 + Math.random() * 1.5;
      const pitch = 110 + Math.random() * 110;
      const voice = ctx.createOscillator();
      voice.type = "sawtooth";
      voice.frequency.setValueAtTime(pitch, t);
      const vg = ctx.createGain();
      vg.gain.value = 0.5;
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const ng = ctx.createGain();
      ng.gain.value = 0.3;
      const f1 = ctx.createBiquadFilter();
      f1.type = "bandpass";
      f1.Q.value = 6;
      const f2 = ctx.createBiquadFilter();
      f2.type = "bandpass";
      f2.Q.value = 8;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 1800;
      const pan = ctx.createStereoPanner();
      pan.pan.value = (Math.random() * 2 - 1) * 0.8;
      voice.connect(vg);
      n.connect(ng);
      for (const src of [vg, ng]) {
        src.connect(f1);
        src.connect(f2);
      }
      f1.connect(env);
      f2.connect(env);
      env.connect(lp).connect(pan).connect(this.bus.city);
      const L = 0.012;
      let st = t;
      while (st < t + len) {
        const syl = 0.09 + Math.random() * 0.12;
        f1.frequency.setValueAtTime(300 + Math.random() * 500, st);
        f2.frequency.setValueAtTime(900 + Math.random() * 1300, st);
        voice.frequency.setTargetAtTime(pitch * (0.9 + Math.random() * 0.25), st, 0.05);
        const pk = L * (0.5 + Math.random() * 0.5);
        env.gain.linearRampToValueAtTime(pk, st + syl * 0.3);
        env.gain.linearRampToValueAtTime(pk * 0.15, st + syl);
        st += syl + (Math.random() < 0.2 ? 0.15 : 0);
      }
      env.gain.linearRampToValueAtTime(0, st + 0.05);
      voice.start(t);
      n.start(t, Math.random() * 1.5);
      voice.stop(st + 0.1);
      n.stop(st + 0.1);
    }

    // 0..1: quanti pedoni ci sono (dalle Opzioni): voci più o meno frequenti
    setPedestrians(level) {
      this.pedLevel = clamp(level || 0, 0, 1);
    }

    // Stato delle frecce (true = almeno una accesa) e della retromarcia col cicalino.
    setIndicator(on) {
      this.indicatorOn = !!on;
    }
    setReverseBeeper(on) {
      this.reverseBeeper = !!on;
    }

    // Clacson lontano: tono breve, attenuato.
    playDistantHorn() {
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const base = 330 + Math.random() * 200;
      const g = ctx.createGain();
      const len = 0.15 + Math.random() * 0.4;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.05, t + 0.02);
      g.gain.setValueAtTime(0.05, t + len);
      g.gain.linearRampToValueAtTime(0, t + len + 0.05);
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 1200;
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.random() * 2 - 1;
      for (const m of [1, 1.19]) {
        const o = ctx.createOscillator();
        o.type = "square";
        o.frequency.value = base * m;
        o.connect(f);
        o.start(t);
        o.stop(t + len + 0.1);
      }
      f.connect(g).connect(pan).connect(this.bus.city);
    }

    // --- Voci di altri veicoli (sirene, clacson), con Doppler ---
    // kind: "sirena-polizia", "sirena-ambulanza", "clacson", "elicottero"
    setVoice(id, kind, active) {
      if (!this.started) return;
      let v = this.voices.get(id);
      if (!active) {
        if (v) {
          v.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
          setTimeout(() => {
            v.oscs.forEach((o) => o.stop());
          }, 300);
          this.voices.delete(id);
        }
        return;
      }
      if (v) return;
      const ctx = this.ctx;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 2200;
      const oscs = [];
      let base;
      if (kind === "clacson") {
        base = [400, 476];
        for (const fr of base) {
          const o = ctx.createOscillator();
          o.type = "triangle";
          o.frequency.value = fr;
          o.connect(f);
          oscs.push(o);
        }
      } else if (kind === "elicottero") {
        // rotore: ronzio basso battuto ~17 volte al secondo
        const o = ctx.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = 62;
        const am = ctx.createGain();
        am.gain.value = 0.5;
        const lfo = ctx.createOscillator();
        lfo.type = "square";
        lfo.frequency.value = 17;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 0.5;
        lfo.connect(lfoGain).connect(am.gain);
        o.connect(f);
        f.frequency.value = 420;
        f.disconnect();
        f.connect(am);
        oscs.push(o, lfo);
        base = [62];
        am.connect(gain).connect(pan).connect(this.bus.effects);
        oscs.forEach((x) => x.start());
        v = { kind, gain, pan, f, oscs, base, phase: 0, prevDist: null };
        this.voices.set(id, v);
        return;
      } else {
        const o = ctx.createOscillator();
        o.type = kind === "sirena-polizia" ? "triangle" : "sine";
        o.frequency.value = 700;
        o.connect(f);
        oscs.push(o);
        base = [700];
      }
      f.connect(gain).connect(pan).connect(this.bus.effects);
      oscs.forEach((o) => o.start());
      v = { kind, gain, pan, f, oscs, base, phase: 0, prevDist: null };
      this.voices.set(id, v);
    }

    // rel: posizione del veicolo rispetto all'auto (m): [destra, avanti];
    // closing: m/s con cui si avvicina (+) o si allontana (−).
    updateVoice(id, rel, closing, dt) {
      const v = this.voices.get(id);
      if (!v) return;
      const t = this.ctx.currentTime;
      const dist = Math.hypot(rel[0], rel[1]);
      const doppler = SPEED_OF_SOUND / (SPEED_OF_SOUND - clamp(closing, -80, 80));
      v.phase += dt;
      let level = clamp(18 / Math.max(6, dist), 0, 1);
      if (v.kind === "clacson") {
        v.oscs.forEach((o, i) => o.frequency.setTargetAtTime(v.base[i] * doppler, t, 0.02));
        level *= 0.35;
      } else if (v.kind === "elicottero") {
        v.oscs[0].frequency.setTargetAtTime(62 * doppler, t, 0.05);
        level = clamp(60 / Math.max(20, dist), 0, 1) * 0.25;
      } else if (v.kind === "sirena-polizia") {
        // "uuii-uuii" veloce
        const s = (Math.sin(v.phase * Math.PI * 2 * 1.6) + 1) / 2;
        v.oscs[0].frequency.setTargetAtTime((650 + 600 * s) * doppler, t, 0.02);
        level *= 0.14;
      } else {
        // bitonale dell'ambulanza
        const hi = Math.floor(v.phase / 0.6) % 2 === 0;
        v.oscs[0].frequency.setTargetAtTime((hi ? 960 : 720) * doppler, t, 0.01);
        level *= 0.16;
      }
      v.pan.pan.setTargetAtTime(clamp(rel[0] / Math.max(8, dist), -1, 1), t, 0.05);
      if (v.kind !== "elicottero") v.f.frequency.setTargetAtTime(clamp(6000 / Math.max(1, dist / 10), 600, 2600), t, 0.05);
      v.gain.gain.setTargetAtTime(level, t, 0.05);
    }

    update(dt, car, input) {
      if (!this.started || !this.enabled || this.paused || dt <= 0) return;
      const t = this.ctx.currentTime;
      const tc = 0.03;
      const speed = car.speedKmh;
      const throttle = Math.abs(input.throttle);

      // --- Abitacolo ed eco ---
      this.cabin.frequency.setTargetAtTime(this.interior ? 1600 : 20000, t, 0.1);
      this.wet.gain.setTargetAtTime(this.enclosure * (this.interior ? 0.12 : 0.35), t, 0.3);
      this.dry.gain.setTargetAtTime(this.interior ? 1.25 : 1, t, 0.1);

      // --- Motore ---
      let rpm = car.rpm;
      if (this.startTimer > 0) {
        this.startTimer -= dt;
        // in avviamento il motore tace, poi prende giri con un piccolo strappo
        if (this.startTimer > 0.35) rpm = 0;
        else rpm += 1400 * (this.startTimer / 0.35);
      }
      const rpmN = clamp((rpm - car.idleRpm) / (car.maxRpm - car.idleRpm), 0, 1);
      const kind = this.engineKind();
      const E = ENGINES[kind];
      const electric = !!E.electric;
      const EC = electric ? ENGINES["4cil"] : E;
      const fire = Math.max(10, (rpm / 60) * EC.mult) * this.profile.pitch;
      this.engOsc1.frequency.setTargetAtTime(fire, t, tc);
      this.engOsc2.frequency.setTargetAtTime(fire / EC.subDiv, t, tc);
      this.engOsc3.frequency.setTargetAtTime(fire * EC.detune, t, tc);
      this.engSubGain.gain.setTargetAtTime(EC.sub, t, 0.1);
      const loadTarget = car.shiftTimer > 0 || car.limiter ? 0 : throttle;
      this.load += (loadTarget - this.load) * Math.min(1, 12 * dt);
      const load = this.load;
      this.engFilter.frequency.setTargetAtTime(Math.max(120, 180 + this.profile.bright + EC.bright + rpmN * 800 + load * 600), t, 0.08);
      this.engHighGain.gain.setTargetAtTime((0.25 + load * 0.15) * EC.high, t, tc);
      this.intakeFilter.frequency.setTargetAtTime(400 + rpmN * 1200, t, tc);
      this.intakeGain.gain.setTargetAtTime(load * (0.015 + rpmN * 0.035), t, tc);
      let engVol = 0.1 + rpmN * 0.1 + load * 0.1;
      if (rpm === 0 || electric) engVol = 0;
      if (this.interior) engVol *= 1.3; // da dentro il motore si sente "pieno"
      this.engGain.gain.setTargetAtTime(engVol, t, car.shiftTimer > 0 ? 0.015 : tc);

      // Elettrico: ronzio morbido che segue la velocità, più pieno col pedale
      const running = car.engineOn !== false && rpm > 0;
      const eHz = 90 + Math.min(220, speed) * 3.2;
      this.elecOsc.frequency.setTargetAtTime(eHz, t, 0.05);
      this.elecOsc2.frequency.setTargetAtTime(eHz * 1.5, t, 0.05);
      const eVol = electric && running ? (0.006 + clamp(speed / 120, 0, 1) * 0.01 + load * 0.014) * (this.interior ? 1.2 : 1) : 0;
      this.elecGain.gain.setTargetAtTime(eVol, t, 0.08);

      // Turbo: pressione dalla fisica (car.boost) o stimata; fischio morbido
      // mentre carica, sbuffo della valvola quando si lascia il gas. Solo sui
      // mezzi col turbo: car.turbo === true o acceleratore lento (diesel turbo).
      const hasTurbo = this.turboOn && !electric && (car.turbo === true || (car.throttleLag || 0) >= 0.15);
      if (hasTurbo) {
        let target;
        if (Number.isFinite(car.boost)) target = clamp(car.boost, 0, 1);
        else target = load * clamp((rpmN - 0.2) / 0.6, 0, 1);
        const prevBoost = this.boost;
        this.boost += (target - this.boost) * Math.min(1, dt * (target > this.boost ? 1.6 : 5));
        if (prevBoost > 0.45 && this.prevThrottle > 0.5 && throttle < 0.15) {
          this.playBlowOff(prevBoost);
          this.boost *= 0.3;
        }
      } else this.boost = 0;
      this.turboOsc.frequency.setTargetAtTime(700 + this.boost * 1300, t, 0.08);
      this.turboGain.gain.setTargetAtTime(this.boost * this.boost * 0.012 * (this.interior ? 0.7 : 1), t, 0.08);

      // Freno a mano: scatto della leva (non più di un paio al secondo)
      this.hbCooldown -= dt;
      const hand = !!car.handbrake;
      if (hand !== this.prevHand) {
        if (this.hbCooldown <= 0) {
          this.playHandbrake(hand);
          this.hbCooldown = 0.25;
        }
        this.prevHand = hand;
      }

      // Scoppiettii: si toglie il gas da alti giri
      if (!electric && this.prevThrottle > 0.6 && throttle < 0.1 && car.rpm > 5200 && Math.random() < 0.35) {
        this.popsLeft = 1 + Math.floor(Math.random() * 2);
        this.popTimer = 0.05;
      }
      if (false) {
        this.popsLeft = 1;
        this.popTimer = 0.02;
      }
      this.prevThrottle = throttle;
      if (this.popsLeft > 0) {
        this.popTimer -= dt;
        if (this.popTimer <= 0) {
          this.playPop();
          this.popsLeft -= 1;
          this.popTimer = 0.06 + Math.random() * 0.12;
        }
      }

      // --- Gomme ---
      const lateral = Math.abs(car.v);
      let skid = clamp((lateral - 2.2) / 6, 0, 1);
      if (car.handbrake && speed > 12) skid = Math.max(skid, clamp(0.35 + (speed - 12) / 60, 0, 0.9));
      if (car.wheelsLocked) skid = Math.max(skid, clamp(0.5 + speed / 150, 0, 1));
      if (car.absActive) skid = Math.max(skid, clamp(speed / 160, 0.12, 0.35));
      skid = Math.max(skid, car.wheelSpin * 0.8);
      skid *= clamp(speed / 10, 0, 1) || (car.wheelSpin > 0 ? 0.6 : 0);
      if (this.surface !== "asfalto") skid *= 0.5; // su prato e pavé fischia meno
      const pitch = 1 + clamp(speed / 120, 0, 0.5) - skid * 0.15;
      this.skidBand1.frequency.setTargetAtTime(850 * pitch, t, 0.08);
      this.skidBand2.frequency.setTargetAtTime(1600 * pitch, t, 0.08);
      this.squeal.frequency.setTargetAtTime((700 + lateral * 10) * pitch, t, 0.08);
      this.skidGain.gain.setTargetAtTime(skid * 0.22, t, skid > 0.01 ? 0.08 : 0.15);
      // ABS: il volume pulsa una quindicina di volte al secondo
      const absPulse = car.absActive ? 0.55 + 0.45 * Math.sign(Math.sin(t * Math.PI * 2 * 15)) : 1;
      this.absMod.gain.setTargetAtTime(absPulse, t, 0.005);

      // Rotolamento: rombo con la velocità; sul pavé batte e vibra
      const cobble = this.surface === "pavé";
      const grass = this.surface === "prato";
      this.rollFilter.frequency.setTargetAtTime(cobble ? 500 : grass ? 350 : 220 + speed * 2, t, 0.1);
      this.rollLfo.frequency.setTargetAtTime(clamp(speed / 3.6 / 0.15, 4, 60), t, 0.1);
      this.rollLfoDepth.gain.setTargetAtTime(cobble ? 0.8 : grass ? 0.3 : 0, t, 0.1);
      this.rollGain.gain.setTargetAtTime(clamp(speed / 120, 0, 1) * (cobble ? 0.7 : 0.35), t, 0.1);

      // --- Effetti ---
      const windLevel = clamp(Math.max((speed - 40) / 160, this.windLevel * 0.2), 0, 1);
      this.windFilter.frequency.setTargetAtTime(220 + speed * 1.8, t, 0.4);
      this.windGain.gain.setTargetAtTime(windLevel * windLevel * (this.interior ? 0.03 : 0.07), t, 0.5);

      if (car.bumpCount !== this.lastBumpCount) {
        if (this.lastBumpCount !== undefined) this.playThump(car.lastBump);
        this.lastBumpCount = car.bumpCount;
      }
      if (car.impactCount !== this.lastImpactCount) {
        this.lastImpactCount = car.impactCount;
        if (car.lastImpact > 0.6) this.playImpact(car.lastImpact, this.sidePan(car));
      }
      const scrape = clamp(car.scrape / 15, 0, 1);
      if (scrape > 0) this.scrapePan.pan.setTargetAtTime(this.sidePan(car), t, 0.05);
      this.scrapeFilter.frequency.setTargetAtTime(700 + car.scrape * 60, t, 0.05);
      this.scrapeGain.gain.setTargetAtTime(scrape * 0.25, t, scrape > 0 ? 0.03 : 0.1);

      // --- Bagnato e retromarcia ---
      this.hissGain.gain.setTargetAtTime(this.wetLevel * clamp(speed / 80, 0, 1) * (this.interior ? 0.05 : 0.11), t, 0.2);
      const rev = car.gear === 0 && speed > 1 ? clamp(speed / 20, 0, 1) : 0;
      this.revOsc.frequency.setTargetAtTime(380 + speed * 45, t, 0.05);
      this.revGain.gain.setTargetAtTime(rev * 0.025, t, 0.08);

      // --- Città ---
      // dentro l'abitacolo la pioggia sul tetto si sente di più (ma morbida)
      this.rainGain.gain.setTargetAtTime((this.rainLevel || 0) * (this.interior ? 0.28 : 0.14), t, 0.5);

      // --- Città: campane lontane e voci di passanti, rari e bassi ---
      this.bellTimer -= dt;
      if (this.bellTimer <= 0) {
        this.bellTimer = 150 + Math.random() * 210;
        const hr = new Date().getHours(); // ora del computer
        if (hr >= 8 && hr < 21 && this.volumes.city > 0) this.playChurchBells();
      }
      this.voiceTimer -= dt;
      if (this.voiceTimer <= 0) {
        this.voiceTimer = 7 + Math.random() * 12;
        if (!this.interior && !this.cityNight && speed < 25 && this.volumes.city > 0 && Math.random() < 0.2 + this.pedLevel * 0.5) this.playMurmur();
      }

      // --- Radio ---
      this.updateRadio();

      // --- Frecce: relè a 1,5 lampeggi al secondo ---
      if (this.indicatorOn) {
        this.indPhase = (this.indPhase || 0) + dt;
        const lit = this.indPhase % 0.66 < 0.33;
        if (lit !== this.indLit) {
          this.indLit = lit;
          this.playTick(lit);
        }
      } else {
        this.indPhase = 0;
        this.indLit = false;
      }

      // --- Cicalino di retromarcia ---
      if (this.reverseBeeper) {
        this.beepTimer = (this.beepTimer || 0) - dt;
        if (this.beepTimer <= 0) {
          this.beepTimer = 0.9;
          this.playBeep(this.interior ? 0.025 : 0.05);
        }
      } else {
        this.beepTimer = 0;
      }

      // --- Cambiata: colpetto quando entra la marcia nuova ---
      if (this.lastGear !== undefined && car.gear !== this.lastGear && car.gear > 0 && this.lastGear > 0 && speed > 8) {
        this.playShift(car.gear > this.lastGear ? throttle : 0.3);
      }
      this.lastGear = car.gear;
    }

    // -1..1: da che lato dell'auto è l'ultimo urto (punto rispetto al centro)
    sidePan(car) {
      const p = car.lastImpactPoint;
      if (!p || typeof car.getShape !== "function") return 0;
      const s = car.getShape();
      if (!s || !s.right) return 0;
      const lx = (p[0] - car.x) * s.right[0] + (p[1] - car.y) * s.right[1];
      return clamp(lx / 1.2, -0.8, 0.8);
    }
  }

  CarAudio.RADIO_STATIONS = RADIO_STATIONS;
  CarAudio.ENGINES = ENGINES;
  CarAudio.ENGINE_FOR_MODEL = ENGINE_FOR_MODEL;
  CarAudio.radioBar = radioBar;
  window.CarAudio = CarAudio;

  // --- Suoni dell'interfaccia ---------------------------------------------------
  // Contesto audio a parte, acceso al primo clic: suona anche col gioco in
  // pausa. Suoni corti, morbidi e bassi; si spengono nelle Opzioni.
  const UiSound = {
    ctx: null,
    last: 0,
    play(kind) {
      const GS = window.GameSettings;
      const A = GS && GS.settings.audio;
      if (!A || !A.enabled || A.uiSounds === false) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        if (!this.ctx) this.ctx = new AC();
        const ctx = this.ctx;
        if (ctx.state === "suspended") ctx.resume();
        const t = ctx.currentTime + 0.005;
        if (t - this.last < 0.04) return; // niente raffiche
        this.last = t;
        const vol = 0.5 * clamp(A.master, 0, 1);
        const notes = {
          click: [[620, 520, 0, 0.035]],
          toggle: [[520, 520, 0, 0.05], [700, 700, 0.045, 0.05]],
          back: [[560, 400, 0, 0.06]],
          open: [[392, 392, 0, 0.06], [523, 523, 0.05, 0.07]],
        }[kind] || [[620, 520, 0, 0.035]];
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = 1600;
        f.connect(ctx.destination);
        for (const [f0, f1, st, len] of notes) {
          const o = ctx.createOscillator();
          o.type = "sine";
          o.frequency.setValueAtTime(f0, t + st);
          o.frequency.exponentialRampToValueAtTime(f1, t + st + len);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, t + st);
          g.gain.linearRampToValueAtTime(0.06 * vol, t + st + 0.004);
          g.gain.exponentialRampToValueAtTime(0.0001, t + st + len);
          o.connect(g).connect(f);
          o.start(t + st);
          o.stop(t + st + len + 0.02);
        }
      } catch (e) {}
    },
  };
  window.UiSound = UiSound;
})();
