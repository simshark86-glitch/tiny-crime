// Suoni del gioco generati al volo con Web Audio: nessun file audio da
// scaricare. Gruppi con volume proprio (Opzioni):
//   - motore: 4 cilindri; marcia e giri arrivano dalla fisica (CarPhysics),
//     scoppiettii in rilascio, motorino d'avviamento;
//   - gomme: sgommata, pattinamento, ABS, rotolamento su asfalto o pavé;
//   - effetti: urti, strisciate contro i muri, clacson, vento, sirene e
//     clacson delle altre auto (voci posizionate nello spazio);
//   - città: brusio del traffico lontano e clacson in lontananza.
// In prima persona tutto passa da un filtro "abitacolo"; tra i palazzi
// stretti cresce l'eco.
// Il browser accende l'audio solo dopo un gesto: si parte al primo tasto.

(function () {
  "use strict";

  const SPEED_OF_SOUND = 343; // m/s, per l'effetto Doppler delle sirene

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
      scr.connect(this.scrapeFilter).connect(this.scrapeGain).connect(this.bus.effects);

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
      if (!this.started) return;
      const t = this.ctx.currentTime;
      this.master.gain.setTargetAtTime(0.5 * this.volumes.master, t, 0.05);
      for (const name of Object.keys(this.bus)) {
        this.bus[name].gain.setTargetAtTime(this.volumes[name], t, 0.05);
      }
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
    playStarter() {
      if (!this.started) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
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
    playImpact(speed) {
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const k = clamp(speed / 12, 0.08, 1);
      const thud = ctx.createOscillator();
      thud.type = "sine";
      thud.frequency.setValueAtTime(90, t);
      thud.frequency.exponentialRampToValueAtTime(38, t + 0.25);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.6 * k, t);
      tg.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      thud.connect(tg).connect(this.bus.effects);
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
      n.connect(nf).connect(ng).connect(this.bus.effects);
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
          o.connect(g).connect(this.bus.effects);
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
      const fire = Math.max(10, (rpm / 60) * 2) * this.profile.pitch;
      this.engOsc1.frequency.setTargetAtTime(fire, t, tc);
      this.engOsc2.frequency.setTargetAtTime(fire / 2, t, tc);
      this.engOsc3.frequency.setTargetAtTime(fire * 1.006, t, tc);
      const loadTarget = car.shiftTimer > 0 || car.limiter ? 0 : throttle;
      this.load += (loadTarget - this.load) * Math.min(1, 12 * dt);
      const load = this.load;
      this.engFilter.frequency.setTargetAtTime(Math.max(120, 180 + this.profile.bright + rpmN * 800 + load * 600), t, 0.08);
      this.engHighGain.gain.setTargetAtTime(0.25 + load * 0.15, t, tc);
      this.intakeFilter.frequency.setTargetAtTime(400 + rpmN * 1200, t, tc);
      this.intakeGain.gain.setTargetAtTime(load * (0.015 + rpmN * 0.035), t, tc);
      let engVol = 0.1 + rpmN * 0.1 + load * 0.1;
      if (rpm === 0) engVol = 0;
      if (this.interior) engVol *= 1.3; // da dentro il motore si sente "pieno"
      this.engGain.gain.setTargetAtTime(engVol, t, car.shiftTimer > 0 ? 0.015 : tc);

      // Scoppiettii: si toglie il gas da alti giri
      if (this.prevThrottle > 0.6 && throttle < 0.1 && car.rpm > 5200 && Math.random() < 0.35) {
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
        if (car.lastImpact > 0.6) this.playImpact(car.lastImpact);
      }
      const scrape = clamp(car.scrape / 15, 0, 1);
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
  }

  window.CarAudio = CarAudio;
})();
