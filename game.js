(function () {
  const { Sim, W, H, TRUNK, ROCK, WATER, MINERAL, CRYSTAL, SPRING, AMBER, STAGES, UPG, idx, X, Y, neigh, mulberry32 } = window.RW;
  const CW = 960, CH = 760, CELL = 60, GX0 = 90, GY0 = 250;
  const WORLD_H = GY0 + H * CELL + 40, MAXCAM = WORLD_H - CH;
  let camY = 0, camT = 0;
  const clampCam = (v) => Math.max(0, Math.min(MAXCAM, v));
  const cx = (i) => GX0 + X(i) * CELL + CELL / 2;
  const cy = (i) => GY0 + Y(i) * CELL + CELL / 2;
  const SAVE_KEY = "rootwork-save-v1";

  const canvas = document.getElementById("c");
  const g = canvas.getContext("2d");
  const $ = (id) => document.getElementById(id);

  // ---------------------------------------------------------------- audio (all synthesized)
  const Snd = (function () {
    let ctx = null, master = null, muted = false, wind = null, rain = null, padTimer = null, noise = null;
    let musicBus = null, musicOn = true, dryMode = false, nextStep = 0, step = 0;
    function init() {
      if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.55;
      master.connect(ctx.destination);
      const len = ctx.sampleRate * 2;
      noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noise.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5 + w * 0.15; }
      wind = loopNoise("lowpass", 420, 0.05);
      rain = loopNoise("highpass", 2600, 0);
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = 0.12; lg.gain.value = 0.025;
      lfo.connect(lg); lg.connect(wind.gain); lfo.start();
      musicBus = ctx.createGain(); musicBus.gain.value = musicOn ? 1 : 0;
      const echo = ctx.createDelay(1); echo.delayTime.value = 0.375;
      const fb = ctx.createGain(); fb.gain.value = 0.32;
      const wet = ctx.createGain(); wet.gain.value = 0.35;
      musicBus.connect(master); musicBus.connect(echo); echo.connect(fb); fb.connect(echo); echo.connect(wet); wet.connect(master);
      nextStep = ctx.currentTime + 0.2; step = 0;
      padTimer = setInterval(schedule, 100);
    }
    // ---- generative score: 8th-note sequencer, 4-bar loops, progression depends on season
    const BPM = 84, STEP = 60 / BPM / 2;
    const PROG = {
      wet: [[48, [0, 4, 7]], [45, [0, 3, 7]], [41, [0, 4, 7]], [43, [0, 4, 7]]],
      dry: [[45, [0, 3, 7]], [41, [0, 4, 7]], [48, [0, 4, 7]], [40, [0, 3, 7]]],
    };
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    function note(m, t, dur, type, vol, atk) {
      const o = ctx.createOscillator(), gn = ctx.createGain();
      o.type = type; o.frequency.value = mtof(m);
      gn.gain.setValueAtTime(0.0001, t);
      gn.gain.exponentialRampToValueAtTime(vol, t + (atk || 0.012));
      gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(gn); gn.connect(musicBus); o.start(t); o.stop(t + dur + 0.05);
    }
    function schedule() {
      if (!ctx || muted || !musicOn) { if (ctx) nextStep = Math.max(nextStep, ctx.currentTime); return; }
      if (nextStep < ctx.currentTime - 0.05) nextStep = ctx.currentTime + 0.05;
      while (nextStep < ctx.currentTime + 1.3) { playStep(step, nextStep); step = (step + 1) % 32; nextStep += STEP; }
    }
    function playStep(s, t) {
      const bar = Math.floor(s / 8), b = s % 8;
      const [root, ch] = PROG[dryMode ? "dry" : "wet"][bar];
      if (b === 0) {
        note(root - 12, t, STEP * 7, "sine", 0.16, 0.03);
        for (const iv of ch) note(root + 12 + iv, t, STEP * 8, "sine", 0.028, 0.5);
      }
      if (b === 4) note(root - 12 + ch[2], t, STEP * 3, "sine", 0.09, 0.02);
      if (Math.random() < 0.82) {
        const seq = [0, 1, 2, 1, 2, 1, 0, 1], iv = ch[seq[b] % 3];
        note(root + 24 + iv, t, STEP * 2.2, "triangle", 0.05, 0.008);
      }
      if ((b === 0 || b === 3 || b === 6) && Math.random() < 0.55) {
        const scale = dryMode ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
        const m = root + 36 + scale[Math.floor(Math.random() * scale.length)];
        note(m, t, STEP * 3, "sine", 0.075, 0.015);
      }
      if (b % 2 === 1) hitAt(t, 0.05, "highpass", 6000, 0.025);
    }
    function hitAt(t, dur, type, freq, vol) {
      const src = ctx.createBufferSource(); src.buffer = noise;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
      const gn = ctx.createGain();
      gn.gain.setValueAtTime(vol, t); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(gn); gn.connect(musicBus); src.start(t, Math.random()); src.stop(t + dur + 0.02);
    }
    function loopNoise(type, freq, vol) {
      const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
      const gn = ctx.createGain(); gn.gain.value = vol;
      src.connect(f); f.connect(gn); gn.connect(master); src.start();
      return { gain: gn.gain };
    }
    function tone(freq, dur, type, vol, slide, delay) {
      if (!ctx || muted) return;
      const t = ctx.currentTime + (delay || 0);
      const o = ctx.createOscillator(), gn = ctx.createGain();
      o.type = type || "sine"; o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
      gn.gain.setValueAtTime(0.0001, t);
      gn.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.01);
      gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(gn); gn.connect(master); o.start(t); o.stop(t + dur + 0.05);
    }
    function hit(dur, type, freq, vol, delay) {
      if (!ctx || muted) return;
      const t = ctx.currentTime + (delay || 0);
      const src = ctx.createBufferSource(); src.buffer = noise;
      src.playbackRate.value = 1 + Math.random() * 0.4;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
      const gn = ctx.createGain();
      gn.gain.setValueAtTime(vol, t); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(gn); gn.connect(master);
      src.start(t, Math.random()); src.stop(t + dur + 0.05);
    }
    return {
      init,
      toggle() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.55; return muted; },
      isMuted: () => muted,
      toggleMusic() { musicOn = !musicOn; if (musicBus) musicBus.gain.value = musicOn ? 1 : 0; return !musicOn; },
      season(dry) {
        dryMode = dry;
        if (!ctx) return;
        rain.gain.setTargetAtTime(dry ? 0 : 0.045, ctx.currentTime, 1.5);
      },
      grow() { hit(0.12, "lowpass", 500, 0.35); tone(130, 0.14, "sine", 0.3, -60); },
      deny() { tone(150, 0.18, "square", 0.1, -40); },
      cut() { hit(0.2, "highpass", 1800, 0.35); tone(300, 0.25, "sawtooth", 0.12, -220); },
      buy() { tone(660, 0.18, "triangle", 0.2); tone(880, 0.22, "triangle", 0.2, 0, 0.09); tone(1320, 0.4, "sine", 0.14, 0, 0.18); },
      stage() { [392, 494, 587, 784, 988].forEach((f, k) => tone(f, 0.5, "triangle", 0.2, 0, k * 0.11)); },
      rot() { tone(90, 0.7, "sawtooth", 0.16, -30); tone(96, 0.7, "sawtooth", 0.12, -30); },
      rival() { tone(220, 0.5, "square", 0.1, -40); tone(233, 0.5, "square", 0.1, -40); },
      win() { [392, 494, 587, 784, 988, 1175].forEach((f, k) => tone(f, 0.9, "triangle", 0.22, 0, k * 0.16)); },
      sip() { tone(1500 + Math.random() * 600, 0.05, "sine", 0.02); },
    };
  })();

  // ---------------------------------------------------------------- state
  let sim, deco, surfaceDeco;
  let particles = [], sapP = [];
  let hover = -1, mode = "grow", shake = 0, flash = 0, flashColor = "#fff";
  let shownStage = 0, wasDry = false, lastTs = 0, hudTimer = 0, saveTimer = 0, clock = 0;
  let mouse = { x: 0, y: 0 };
  let dragFrom = -1;

  function newGame(fresh) {
    let loaded = null;
    if (!fresh) { try { const s = localStorage.getItem(SAVE_KEY); if (s) loaded = Sim.load(s); } catch (e) { loaded = null; } }
    sim = loaded || new Sim((Math.random() * 1e9) | 0);
    sim.onMessage = onMessage;
    shownStage = sim.stage();
    particles = []; sapP = [];
    makeDeco();
    $("win").style.display = sim.won ? "flex" : "none";
    buildUpgrades();
  }

  function onMessage(text, kind) {
    const d = document.createElement("div");
    d.textContent = text;
    if (kind) d.className = kind;
    const log = $("log");
    log.appendChild(d);
    while (log.children.length > 4) log.removeChild(log.firstChild);
    setTimeout(() => d.remove(), 7000);
    if (kind === "rot") { Snd.rot(); shake = 6; }
    else if (kind === "rival") Snd.rival();
    else if (kind === "win") { Snd.win(); $("win").style.display = "flex"; $("wintime").textContent = "Grown in " + Math.round(sim.time / 60) + " minutes."; }
  }

  // ---------------------------------------------------------------- static decoration seeds
  function makeDeco() {
    const r = mulberry32(sim.seed ^ 0x9e3779b9);
    deco = [];
    for (let i = 0; i < W * H; i++) {
      const specks = [];
      for (let k = 0; k < 9; k++) specks.push({ x: r() * CELL, y: r() * CELL, s: 1 + r() * 2.2, l: r() < 0.5 });
      const poly = [];
      for (let k = 0; k < 8; k++) poly.push(0.78 + r() * 0.3);
      deco.push({ specks, poly, ph: r() * 6.28 });
    }
    surfaceDeco = { tufts: [], flowers: [], clouds: [], hills: [] };
    for (let k = 0; k < 70; k++) surfaceDeco.tufts.push({ x: r() * CW, h: 6 + r() * 10, c: r() });
    for (let k = 0; k < 18; k++) surfaceDeco.flowers.push({ x: r() * CW, c: ["#ff6b81", "#ffd166", "#f4a6ff", "#ffffff"][Math.floor(r() * 4)], h: 8 + r() * 8 });
    for (let k = 0; k < 5; k++) surfaceDeco.clouds.push({ x: r() * CW, y: 30 + r() * 90, s: 0.7 + r() * 0.9, v: 4 + r() * 6 });
    for (let k = 0; k < 6; k++) surfaceDeco.hills.push({ x: k * 200 - 60 + r() * 60, w: 260 + r() * 140, h: 50 + r() * 60 });
  }

  // ---------------------------------------------------------------- helpers
  const lerp = (a, b, t) => a + (b - a) * t;
  function mix(c1, c2, t) {
    const a = parseInt(c1.slice(1), 16), b = parseInt(c2.slice(1), 16);
    const r = Math.round(lerp(a >> 16, b >> 16, t)), gg = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t)), bb = Math.round(lerp(a & 255, b & 255, t));
    return "rgb(" + r + "," + gg + "," + bb + ")";
  }
  function burst(x, y, color, n, speed, life, size) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.283, v = (0.3 + Math.random()) * speed;
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: life * (0.6 + Math.random() * 0.6), max: life, s: size * (0.6 + Math.random() * 0.8), c: color, g: 40 });
    }
  }

  // ---------------------------------------------------------------- drawing: sky + surface
  function drawSky(t) {
    const dry = sim.isDry();
    const target = dry ? 1 : 0;
    drawSky.k = drawSky.k === undefined ? target : drawSky.k + (target - drawSky.k) * 0.02;
    const k = drawSky.k;
    const grd = g.createLinearGradient(0, 0, 0, GY0);
    grd.addColorStop(0, mix("#5f9fd8", "#e49a52", k));
    grd.addColorStop(1, mix("#cfe8f5", "#f7dea4", k));
    g.fillStyle = grd; g.fillRect(0, 0, CW, GY0);
    // sun
    const sx = 800, sy = 70;
    const sg = g.createRadialGradient(sx, sy, 6, sx, sy, 90);
    sg.addColorStop(0, "rgba(255,244,200,.95)"); sg.addColorStop(0.35, "rgba(255,230,150," + lerp(0.5, 0.8, k) + ")"); sg.addColorStop(1, "rgba(255,230,150,0)");
    g.fillStyle = sg; g.fillRect(sx - 100, sy - 100, 200, 200);
    g.fillStyle = "#fff6d0"; g.beginPath(); g.arc(sx, sy, lerp(22, 28, k), 0, 6.283); g.fill();
    // clouds
    for (const c of surfaceDeco.clouds) {
      const x = ((c.x + t * c.v) % (CW + 200)) - 100;
      g.fillStyle = "rgba(255,255,255," + lerp(0.9, 0.35, k) + ")";
      for (const [ox, oy, r] of [[0, 0, 22], [24, -8, 28], [52, 0, 22], [26, 6, 24]]) { g.beginPath(); g.arc(x + ox * c.s, c.y + oy * c.s, r * c.s, 0, 6.283); g.fill(); }
    }
    // hills
    for (const [col, off, sc] of [["#7ea58a", 0, 1], ["#5f9a5c", 20, 0.7]]) {
      g.fillStyle = mix(col, "#b49a55", k * 0.6);
      for (const h of surfaceDeco.hills) {
        g.beginPath(); g.ellipse(h.x + off, GY0 - 8, h.w / 2, h.h * sc, 0, Math.PI, 0); g.fill();
      }
    }
    // rain
    if (!dry) {
      g.strokeStyle = "rgba(200,225,255,.55)"; g.lineWidth = 1.2;
      g.beginPath();
      for (let k2 = 0; k2 < 90; k2++) {
        const rx = (k2 * 97 + t * 40) % CW, ry = ((k2 * 53 + t * 520) % (GY0 - 10));
        g.moveTo(rx, ry); g.lineTo(rx - 3, ry + 12);
      }
      g.stroke();
    }
  }

  function drawGround(t) {
    const dry = sim.isDry();
    const gc = dry ? "#9aa648" : "#4e9a3d";
    const gg = g.createLinearGradient(0, GY0 - 16, 0, GY0 + 6);
    gg.addColorStop(0, mix(gc, "#ffffff", 0.08)); gg.addColorStop(1, mix(gc, "#000000", 0.35));
    g.fillStyle = gg; g.fillRect(0, GY0 - 16, CW, 22);
    for (const f of surfaceDeco.tufts) {
      const sw = Math.sin(t * 1.5 + f.x) * 2;
      g.strokeStyle = mix(gc, "#1d4a22", f.c * 0.6); g.lineWidth = 2;
      g.beginPath(); g.moveTo(f.x, GY0 - 14); g.quadraticCurveTo(f.x + sw, GY0 - 14 - f.h * 0.6, f.x + sw * 1.5 + 2, GY0 - 14 - f.h); g.stroke();
    }
    for (const f of surfaceDeco.flowers) {
      if (Math.abs(f.x - cx(TRUNK)) < 50) continue;
      const sw = Math.sin(t * 1.6 + f.x) * 1.5;
      g.strokeStyle = "#3d7a35"; g.lineWidth = 2; g.beginPath(); g.moveTo(f.x, GY0 - 14); g.lineTo(f.x + sw, GY0 - 14 - f.h); g.stroke();
      g.fillStyle = f.c; g.beginPath(); g.arc(f.x + sw, GY0 - 14 - f.h, 3.6, 0, 6.283); g.fill();
    }
  }

  function drawTree(t) {
    const s = sim.stage();
    const x0 = cx(TRUNK), y0 = GY0 - 14;
    const th = [22, 46, 78, 108, 138, 168][s], tw = [5, 8, 12, 17, 22, 28][s];
    const sway = Math.sin(t * 0.9) * (1 + s * 0.6);
    const topX = x0 + sway, topY = y0 - th;
    // trunk (tapered, with flared base)
    const bark = g.createLinearGradient(x0 - tw, 0, x0 + tw, 0);
    bark.addColorStop(0, "#5b3a22"); bark.addColorStop(0.5, "#8a5a36"); bark.addColorStop(1, "#4a2f1b");
    g.fillStyle = bark;
    g.beginPath();
    g.moveTo(x0 - tw * 1.7, y0 + 4);
    g.quadraticCurveTo(x0 - tw * 0.6, y0 - th * 0.12, x0 - tw * 0.5 + sway * 0.3, y0 - th * 0.5);
    g.lineTo(topX - tw * 0.32, topY);
    g.lineTo(topX + tw * 0.32, topY);
    g.lineTo(x0 + tw * 0.5 + sway * 0.3, y0 - th * 0.5);
    g.quadraticCurveTo(x0 + tw * 0.6, y0 - th * 0.12, x0 + tw * 1.7, y0 + 4);
    g.closePath(); g.fill();
    if (s >= 2) {
      g.strokeStyle = "#5b3a22"; g.lineWidth = Math.max(2, tw * 0.28);
      g.beginPath(); g.moveTo(x0, y0 - th * 0.5); g.quadraticCurveTo(x0 - 24 - s * 4, y0 - th * 0.62, x0 - 36 - s * 7 + sway, y0 - th * 0.82); g.stroke();
      g.beginPath(); g.moveTo(x0, y0 - th * 0.62); g.quadraticCurveTo(x0 + 22 + s * 4, y0 - th * 0.74, x0 + 34 + s * 7 + sway, y0 - th * 0.92); g.stroke();
    }
    // canopy
    const dry = sim.isDry();
    const leafA = dry ? "#7f9a3a" : "#3f8f3a", leafB = dry ? "#a3b84a" : "#5fb84b", leafC = dry ? "#6b8230" : "#2f7330";
    const R = [16, 26, 40, 56, 74, 94][s];
    const blobs = s === 0 ? [[0, -6, R * 0.8], [10, 0, R * 0.6], [-10, 0, R * 0.6]] : [[0, 0, R], [-R * 0.7, R * 0.3, R * 0.7], [R * 0.7, R * 0.3, R * 0.7], [-R * 0.3, -R * 0.55, R * 0.7], [R * 0.4, -R * 0.5, R * 0.65]];
    for (const [pass, col] of [[0, leafC], [1, leafA], [2, leafB]]) {
      g.fillStyle = col;
      for (const [bx, by, br] of blobs) {
        const k = pass === 0 ? 1 : pass === 1 ? 0.88 : 0.58;
        g.beginPath(); g.arc(topX + bx * (pass === 2 ? 0.8 : 1) + sway * 0.7, topY + by - (pass === 2 ? br * 0.18 : 0) - (s === 0 ? 4 : R * 0.2), br * k, 0, 6.283); g.fill();
      }
    }
    if (s >= 4) {
      g.fillStyle = "#e2453c";
      for (let k = 0; k < 9; k++) {
        const a = k * 2.399, rr = R * (0.3 + (k % 4) * 0.2);
        g.beginPath(); g.arc(topX + Math.cos(a) * rr, topY - R * 0.2 + Math.sin(a) * rr * 0.7, 3.4, 0, 6.283); g.fill();
      }
    }
    if (flash > 0) { // stage-up ring
      g.strokeStyle = "rgba(255,240,170," + flash + ")"; g.lineWidth = 6;
      g.beginPath(); g.arc(topX, topY, 40 + (1 - flash) * 200, 0, 6.283); g.stroke();
    }
    drawTree.top = { x: topX, y: topY, r: R };
  }

  // ---------------------------------------------------------------- drawing: underground
  function drawEarth(t) {
    g.fillStyle = "#20160f"; g.fillRect(0, GY0 + 6, CW, H * CELL + 200);
    const dry = sim.isDry();
    for (let y = 0; y < H; y++) {
      const gr = g.createLinearGradient(0, GY0 + y * CELL, 0, GY0 + (y + 1) * CELL);
      const c0 = mix("#8c5d3a", "#42302a", y / (H - 1)), c1 = mix("#8c5d3a", "#42302a", Math.min(1, (y + 1) / (H - 1)));
      gr.addColorStop(0, c0); gr.addColorStop(1, c1);
      g.fillStyle = gr; g.fillRect(GX0, GY0 + y * CELL, W * CELL, CELL);
    }
    // moisture tint in wet season
    if (!dry) { g.fillStyle = "rgba(20,40,70,.10)"; g.fillRect(GX0, GY0, W * CELL, H * CELL); }
    // soil texture
    for (let i = 0; i < W * H; i++) {
      const d = deco[i], ox = GX0 + X(i) * CELL, oy = GY0 + Y(i) * CELL;
      for (const sp of d.specks) { g.fillStyle = sp.l ? "rgba(255,225,180,.16)" : "rgba(0,0,0,.2)"; g.fillRect(ox + sp.x, oy + sp.y, sp.s, sp.s); }
    }
    // faint grid
    g.strokeStyle = "rgba(0,0,0,.14)"; g.lineWidth = 1; g.beginPath();
    for (let x = 0; x <= W; x++) { g.moveTo(GX0 + x * CELL + 0.5, GY0); g.lineTo(GX0 + x * CELL + 0.5, GY0 + H * CELL); }
    for (let y = 0; y <= H; y++) { g.moveTo(GX0, GY0 + y * CELL + 0.5); g.lineTo(GX0 + W * CELL, GY0 + y * CELL + 0.5); }
    g.stroke();
    // frame
    g.strokeStyle = "#2c1d13"; g.lineWidth = 6; g.strokeRect(GX0 - 3, GY0 - 3, W * CELL + 6, H * CELL + 6);
    // deep darkness
    const dk = g.createLinearGradient(0, GY0, 0, GY0 + H * CELL);
    dk.addColorStop(0, "rgba(0,0,0,0)"); dk.addColorStop(1, "rgba(0,0,10,.28)");
    g.fillStyle = dk; g.fillRect(GX0, GY0, W * CELL, H * CELL);
  }

  function blobPath(i, r, cxp, cyp) {
    const p = deco[i].poly;
    g.beginPath();
    for (let k = 0; k < p.length; k++) {
      const a = (k / p.length) * 6.283;
      const px = cxp + Math.cos(a) * r * p[k], py = cyp + Math.sin(a) * r * p[k] * 0.86;
      if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath();
  }

  function drawCell(i, t) {
    const k = sim.grid[i], x = cx(i), y = cy(i);
    if (k === ROCK) {
      const lockedRock = !sim.has("rocktips");
      g.save(); g.shadowColor = "rgba(0,0,0,.5)"; g.shadowBlur = 8; g.shadowOffsetY = 3;
      const rg = g.createLinearGradient(x - 24, y - 24, x + 24, y + 24);
      rg.addColorStop(0, "#9a9ea8"); rg.addColorStop(1, "#4d5058");
      g.fillStyle = rg; blobPath(i, 25, x, y); g.fill(); g.restore();
      g.strokeStyle = "rgba(255,255,255,.28)"; g.lineWidth = 2; blobPath(i, 25, x, y); g.stroke();
      g.strokeStyle = "rgba(0,0,0,.3)"; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x - 8, y - 12); g.lineTo(x - 2, y - 2); g.lineTo(x - 10, y + 8); g.stroke();
      if (lockedRock) { g.fillStyle = "rgba(0,0,0,.18)"; blobPath(i, 25, x, y); g.fill(); }
    } else if (k === WATER) {
      const left = sim.waterLeft.get(i), max = sim.waterMax.get(i), frac = left / max;
      const claimed = sim.claimed.has(i);
      g.save();
      g.beginPath(); g.roundRect(x - 25, y - 24, 50, 48, 18); g.clip();
      g.fillStyle = "#0b1b30"; g.fillRect(x - 26, y - 25, 52, 50);
      const lvl = y + 24 - Math.max(0.1, frac) * 46;
      const wg = g.createLinearGradient(0, lvl, 0, y + 24);
      wg.addColorStop(0, claimed ? "#d96a5a" : "#63c0ff"); wg.addColorStop(1, claimed ? "#7a2a2a" : "#1f62c8");
      g.fillStyle = wg;
      g.beginPath(); g.moveTo(x - 26, y + 26);
      for (let px = -26; px <= 26; px += 4) g.lineTo(x + px, lvl + Math.sin(t * 2 + px * 0.25 + deco[i].ph) * 1.6);
      g.lineTo(x + 26, y + 26); g.closePath(); g.fill();
      g.restore();
      g.strokeStyle = claimed ? "#ff8a7a" : "rgba(130,205,255,.85)"; g.lineWidth = 2;
      g.beginPath(); g.roundRect(x - 25, y - 24, 50, 48, 18); g.stroke();
      if (frac > 0.02 && !claimed) { g.save(); g.shadowColor = "#4cb0ff"; g.shadowBlur = 14 * Math.min(1, frac + 0.3); g.strokeStyle = "rgba(76,176,255,.6)"; g.beginPath(); g.roundRect(x - 25, y - 24, 50, 48, 18); g.stroke(); g.restore(); }
    } else if (k === MINERAL) {
      const tw = 0.6 + 0.4 * Math.sin(t * 3 + deco[i].ph);
      g.save(); g.shadowColor = "rgba(255,200,60," + 0.6 * tw + ")"; g.shadowBlur = 14;
      for (const [ox, oy, h, w] of [[-9, 6, 22, 9], [4, 8, 28, 11], [14, 8, 17, 8]]) {
        const gg = g.createLinearGradient(x + ox - w, y + oy - h, x + ox + w, y + oy);
        gg.addColorStop(0, "#fff0a0"); gg.addColorStop(1, "#c98a14");
        g.fillStyle = gg;
        g.beginPath(); g.moveTo(x + ox - w * 0.7, y + oy); g.lineTo(x + ox - w * 0.4, y + oy - h * 0.75); g.lineTo(x + ox, y + oy - h); g.lineTo(x + ox + w * 0.4, y + oy - h * 0.75); g.lineTo(x + ox + w * 0.7, y + oy); g.closePath(); g.fill();
      }
      g.restore();
      g.fillStyle = "rgba(255,255,255," + tw + ")"; g.beginPath(); g.arc(x + 3, y - 12, 2, 0, 6.283); g.fill();
    } else if (k === SPRING) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + deco[i].ph);
      g.save(); g.shadowColor = "rgba(90,255,230,.9)"; g.shadowBlur = 22;
      const sg = g.createRadialGradient(x, y, 2, x, y, 26);
      sg.addColorStop(0, "#eaffff"); sg.addColorStop(0.5, "#42e6d0"); sg.addColorStop(1, "#0b6d8a");
      g.fillStyle = sg; g.beginPath(); g.arc(x, y, 24, 0, 6.283); g.fill(); g.restore();
      g.strokeStyle = "rgba(220,255,255," + (0.8 - 0.6 * pulse) + ")"; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, 8 + pulse * 16, 0, 6.283); g.stroke();
    } else if (k === AMBER) {
      const tw = 0.6 + 0.4 * Math.sin(t * 2.2 + deco[i].ph);
      g.save(); g.shadowColor = "rgba(255,170,40," + tw + ")"; g.shadowBlur = 16;
      const ag = g.createRadialGradient(x - 6, y - 8, 2, x, y, 24);
      ag.addColorStop(0, "#fff0b8"); ag.addColorStop(0.55, "#ffa21c"); ag.addColorStop(1, "#8a4a05");
      g.fillStyle = ag; blobPath(i, 20, x, y); g.fill(); g.restore();
      g.fillStyle = "rgba(255,255,255,.7)"; g.beginPath(); g.ellipse(x - 7, y - 9, 4, 2.4, -0.6, 0, 6.283); g.fill();
    } else if (k === CRYSTAL) {
      const open = sim.has("taproot"), pulse = 0.55 + 0.45 * Math.sin(t * 2 + deco[i].ph);
      g.save(); g.globalAlpha = open ? 1 : 0.55; g.shadowColor = "rgba(200,90,255," + (open ? pulse : 0.3) + ")"; g.shadowBlur = 20;
      for (const [ox, h, w] of [[-12, 30, 9], [0, 42, 12], [13, 26, 8]]) {
        const gg = g.createLinearGradient(x + ox, y + 24 - h, x + ox, y + 24);
        gg.addColorStop(0, "#f5c8ff"); gg.addColorStop(1, "#8a2fd0");
        g.fillStyle = gg;
        g.beginPath(); g.moveTo(x + ox - w, y + 24); g.lineTo(x + ox - w * 0.8, y + 24 - h * 0.7); g.lineTo(x + ox, y + 24 - h); g.lineTo(x + ox + w * 0.8, y + 24 - h * 0.7); g.lineTo(x + ox + w, y + 24); g.closePath(); g.fill();
      }
      g.restore();
      if (!open) { g.fillStyle = "rgba(255,255,255,.85)"; g.font = "16px sans-serif"; g.textAlign = "center"; g.fillText("\u{1F512}", x, y + 6); }
    }
  }

  // rival roots creeping toward unclaimed pockets
  function drawRivals(t) {
    for (const i of sim.eta.keys()) {
      if (sim.grid[i] !== WATER) continue;
      const claimed = sim.claimed.has(i);
      if (sim.roots.has(i) && !claimed) continue;
      const p = claimed ? 1 : Math.min(1, sim.time / sim.etaOf(i));
      if (p < 0.12) continue;
      const fromLeft = X(i) < TRUNK, ex = fromLeft ? GX0 : GX0 + W * CELL, tx = cx(i) + (fromLeft ? -25 : 25), y = cy(i);
      const len = Math.abs(tx - ex), reach = len * p;
      g.strokeStyle = "rgba(210,70,55," + (claimed ? 0.9 : 0.75) + ")"; g.lineWidth = claimed ? 4 : 3; g.lineCap = "round";
      g.beginPath();
      for (let s = 0; s <= reach; s += 4) {
        const px = fromLeft ? ex + s : ex - s, py = y + Math.sin(s * 0.09 + deco[i].ph) * 4;
        if (s === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.stroke();
      if (!claimed && p > 0.75) {
        const a = 0.5 + 0.5 * Math.sin(t * 8);
        g.fillStyle = "rgba(255,90,70," + a + ")"; g.font = "bold 16px sans-serif"; g.textAlign = "center"; g.fillText("!", cx(i), cy(i) - 30);
      }
    }
  }

  function segPoints(i) {
    const r = sim.roots.get(i), a = r.p, bx = cx(a), by = cy(a), ex = cx(i), ey = cy(i);
    const o = (deco[i].poly[0] - 0.93) * 40;
    const mx = (bx + ex) / 2 + (ey - by === 0 ? 0 : o), my = (by + ey) / 2 + (ex - bx === 0 ? 0 : o);
    return { bx, by, ex, ey, mx, my };
  }

  function drawRoots(t) {
    const cap = sim.capacity();
    g.lineCap = "round"; g.lineJoin = "round";
    const items = [...sim.roots.keys()].filter((i) => i !== TRUNK);
    // pass 1: glow + body
    for (const rotPass of [false, true]) {
      for (const i of items) {
        const r = sim.roots.get(i);
        if (r.rot !== rotPass) continue;
        const f = sim.flow.get(i) || 0, sat = f >= cap * 0.98 && !r.rot;
        const w = 4 + Math.min(1, f / cap) * 6;
        const { bx, by, ex, ey, mx, my } = segPoints(i);
        const core = r.rot ? "#7d3f94" : f <= 0.01 ? "#9c8058" : sat ? "#ff9a4a" : "#f0cf7a";
        const glow = r.rot ? "rgba(183,104,214,.55)" : sat ? "rgba(255,140,60,.55)" : "rgba(255,215,120,.4)";
        g.save(); g.shadowColor = glow; g.shadowBlur = r.rot ? 12 : 14;
        g.strokeStyle = r.rot ? "#3d1c4a" : "#6a4a22"; g.lineWidth = w + 3;
        g.beginPath(); g.moveTo(bx, by); g.quadraticCurveTo(mx, my, ex, ey); g.stroke();
        g.restore();
        g.strokeStyle = core; g.lineWidth = w;
        g.beginPath(); g.moveTo(bx, by); g.quadraticCurveTo(mx, my, ex, ey); g.stroke();
        g.strokeStyle = "rgba(255,255,255,.28)"; g.lineWidth = Math.max(1, w * 0.3);
        g.beginPath(); g.moveTo(bx - 1, by - 1); g.quadraticCurveTo(mx - 1, my - 1, ex - 1, ey - 1); g.stroke();
      }
    }
    // joints, tips and hairs
    const hasKid = new Set();
    for (const i of items) hasKid.add(sim.roots.get(i).p);
    for (const [i, r] of sim.roots) {
      const x = cx(i), y = cy(i);
      g.fillStyle = r.rot ? "#8d4aa8" : "#f7dd8f";
      g.beginPath(); g.arc(x, y, i === TRUNK ? 11 : 6, 0, 6.283); g.fill();
      if (i !== TRUNK && !hasKid.has(i)) {
        g.strokeStyle = r.rot ? "rgba(150,80,180,.8)" : "rgba(245,215,140,.9)"; g.lineWidth = 1.6;
        for (let h = 0; h < 3; h++) {
          const a = (h - 1) * 0.7 + 1.57 + Math.sin(t * 2 + h + deco[i].ph) * 0.15;
          g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * 9, y + Math.sin(a) * 9, x + Math.cos(a + 0.4) * 16, y + Math.sin(a + 0.4) * 16); g.stroke();
        }
      }
    }
  }

  const ZONES = [[0, "TOPSOIL"], [6, "CLAY"], [13, "BEDROCK"]];
  function drawDepthLabels() {
    g.save(); g.font = "11px Georgia, serif"; g.textAlign = "right"; g.textBaseline = "middle";
    for (let y = 0; y < H; y += 2) { g.fillStyle = "rgba(243,230,210,.35)"; g.fillText(String(y), GX0 - 10, GY0 + y * CELL + CELL / 2); }
    g.font = "bold 12px Georgia, serif"; g.textAlign = "left";
    for (const [y, name] of ZONES) {
      g.fillStyle = "rgba(233,196,106,.55)"; g.fillText(name, GX0 + W * CELL + 10, GY0 + y * CELL + 12);
      g.fillStyle = "rgba(233,196,106,.2)"; g.fillRect(GX0 + W * CELL + 4, GY0 + y * CELL, 1.5, 6 * CELL > 0 ? 24 : 0);
    }
    g.restore();
  }

  function drawHover(t) {
    if (dragFrom >= 0) {
      g.strokeStyle = "rgba(255,225,120," + (0.7 + 0.3 * Math.sin(t * 8)) + ")"; g.lineWidth = 3;
      g.beginPath(); g.arc(cx(dragFrom), cy(dragFrom), 16, 0, 6.283); g.stroke();
    }
    if (hover < 0) return;
    const x = GX0 + X(hover) * CELL, y = GY0 + Y(hover) * CELL;
    let col = "rgba(255,255,255,.5)";
    if (mode === "cut") col = sim.roots.has(hover) && hover !== TRUNK ? "rgba(255,90,90,.9)" : "rgba(255,255,255,.2)";
    else if (sim.growable(hover) && sim.isFrontier(hover)) col = sim.sap >= sim.cost(hover) ? "rgba(140,255,140,.95)" : "rgba(255,170,90,.95)";
    g.strokeStyle = col; g.lineWidth = 3; g.strokeRect(x + 2, y + 2, CELL - 4, CELL - 4);
    g.fillStyle = col.replace(/[\d.]+\)$/, "0.12)"); g.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);
  }

  // ---------------------------------------------------------------- particles
  function spawnFlowParticles(dt) {
    for (const [i, f] of sim.flow) {
      if (i === TRUNK || f <= 0.01 || sapP.length > 260) continue;
      if (Math.random() < f * 0.35 * dt) sapP.push({ i, t: 0 });
    }
  }
  function updateParticles(dt) {
    for (let k = sapP.length - 1; k >= 0; k--) {
      const p = sapP[k];
      p.t += dt / 0.42;
      if (p.t >= 1) {
        const r = sim.roots.get(p.i);
        if (!r || r.p < 0) { sapP.splice(k, 1); continue; }
        p.i = r.p; p.t = 0;
        if (p.i === TRUNK) {
          particles.push({ x: cx(TRUNK), y: GY0 - 20, vx: (Math.random() - 0.5) * 20, vy: -60 - Math.random() * 60, life: 1.2, max: 1.2, s: 2.6, c: "#d6ff9a", g: -10 });
          sapP.splice(k, 1);
          if (Math.random() < 0.3) Snd.sip();
        }
      } else if (!sim.roots.has(p.i)) sapP.splice(k, 1);
    }
    for (let k = particles.length - 1; k >= 0; k--) {
      const p = particles[k];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(k, 1); continue; }
      p.vy += (p.g || 0) * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    }
    // ambient: rot spores, dry-season leaves, wet-season pocket drips
    for (const [i, r] of sim.roots) {
      if (r.rot && Math.random() < 1.2 * dt) particles.push({ x: cx(i) + (Math.random() - 0.5) * 20, y: cy(i), vx: (Math.random() - 0.5) * 12, vy: -18 - Math.random() * 12, life: 1.6, max: 1.6, s: 2.4, c: "#c58be0", g: 0 });
    }
    if (sim.isDry() && Math.random() < 1.5 * dt && drawTree.top) {
      const t = drawTree.top;
      particles.push({ x: t.x + (Math.random() - 0.5) * t.r * 1.6, y: t.y, vx: 10 + Math.random() * 20, vy: 10, life: 3, max: 3, s: 3, c: "#d9a441", g: 14 });
    }
  }
  function drawParticles() {
    for (const p of sapP) {
      const r = sim.roots.get(p.i); if (!r) continue;
      const a = segPoints(p.i), u = p.t, mt = 1 - u;
      const x = mt * mt * a.ex + 2 * mt * u * a.mx + u * u * a.bx, y = mt * mt * a.ey + 2 * mt * u * a.my + u * u * a.by;
      g.fillStyle = "rgba(214,255,160,.95)"; g.shadowColor = "#b8ff6a"; g.shadowBlur = 8;
      g.beginPath(); g.arc(x, y, 2.6, 0, 6.283); g.fill();
    }
    g.shadowBlur = 0;
    for (const p of particles) {
      g.globalAlpha = Math.max(0, p.life / p.max);
      g.fillStyle = p.c;
      g.beginPath(); g.arc(p.x, p.y, p.s, 0, 6.283); g.fill();
    }
    g.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- frame
  function frame(ts) {
    const dt = Math.min(0.1, (ts - lastTs) / 1000 || 0);
    lastTs = ts; clock += dt;
    sim.step(dt);
    const st = sim.stage();
    if (st > shownStage) { Snd.stage(); flash = 1; shake = 3; onMessage("The tree grows to stage " + st + ".", ""); const t = drawTree.top; if (t) burst(t.x, t.y, "#ffe58a", 40, 140, 1.3, 3); }
    shownStage = st;
    const dry = sim.isDry();
    if (dry !== wasDry) { wasDry = dry; Snd.season(dry); onMessage(dry ? "Dry season: flow is cut." : "Rain returns.", ""); }
    spawnFlowParticles(dt);
    updateParticles(dt);
    flash = Math.max(0, flash - dt * 0.8);

    g.save();
    if (shake > 0.1) { g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= 0.9; }
    g.clearRect(0, 0, CW, CH);
    camT = clampCam(camT); camY += (camT - camY) * Math.min(1, dt * 8);
    g.translate(0, -Math.round(camY));
    drawSky(clock); drawGround(clock); drawTree(clock); drawEarth(clock);
    for (let i = 0; i < W * H; i++) drawCell(i, clock);
    drawRivals(clock); drawRoots(clock); drawHover(clock); drawParticles(); drawDepthLabels();
    g.restore();

    hudTimer += dt; saveTimer += dt;
    if (hudTimer > 0.1) { hudTimer = 0; updateHud(); if (hover >= 0) $("tip").textContent = tipText(hover); }
    if (saveTimer > 5) { saveTimer = 0; try { localStorage.setItem(SAVE_KEY, sim.serialize()); } catch (e) { /* ignore */ } }
    requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------- HUD + UI
  function updateHud() {
    $("sap").innerHTML = Math.floor(sim.sap) + "<small>+" + sim.income.toFixed(1) + "/s</small>";
    const s = sim.stage(), last = STAGES.length - 1;
    const pct = s >= last ? 100 : ((sim.total - STAGES[s]) / (STAGES[s + 1] - STAGES[s])) * 100;
    $("bar").firstElementChild.style.width = Math.max(0, pct) + "%";
    $("stg").textContent = s + " / " + last + (s < last ? "   (" + Math.floor(sim.total) + " / " + STAGES[s + 1] + ")" : "");
    const dry = sim.isDry(), left = dry ? 65 - (sim.time % 65) : 40 - (sim.time % 65);
    const se = $("season"); se.textContent = (dry ? "DRY " : "wet ") + Math.ceil(left) + "s"; se.style.color = dry ? "#f0a050" : "#7cc8ff";
    const rp = Math.round(sim.rotFraction() * 100);
    $("rotp").textContent = rp + "%"; $("rotp").style.color = rp > 0 ? "#c58be0" : "";
    $("rootn").textContent = sim.roots.size;
    let dp = 0; for (const k of sim.roots.keys()) dp = Math.max(dp, Y(k)); $("depthn").textContent = dp + " / " + (H - 1);
    for (const id in UPG) {
      const b = document.getElementById("u_" + id), u = UPG[id];
      const owned = sim.has(id), locked = (u.excl && sim.has(u.excl)) || (u.req && !sim.has(u.req));
      b.disabled = !sim.canBuy(id);
      b.className = "upg" + (owned ? " owned" : sim.canBuy(id) ? " afford" : "");
      b.querySelector(".c").textContent = owned ? "owned" : locked ? (u.excl && sim.has(u.excl) ? "locked" : "needs " + UPG[u.req].name) : u.cost;
    }
  }

  function buildUpgrades() {
    const box = $("upgs"); box.innerHTML = "";
    for (const id in UPG) {
      const b = document.createElement("button");
      b.id = "u_" + id; b.className = "upg";
      b.innerHTML = '<div class="n"><span>' + UPG[id].name + '</span><span class="c"></span></div><div class="d">' + UPG[id].desc + "</div>";
      b.onclick = () => { Snd.init(); if (sim.buy(id)) { Snd.buy(); burst(drawTree.top ? drawTree.top.x : 480, 200, "#ffe58a", 18, 90, 1, 2.6); } };
      box.appendChild(b);
    }
  }

  function cellAt(e) {
    const r = canvas.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * CW, py = ((e.clientY - r.top) / r.height) * CH + camY;
    mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top;
    const x = Math.floor((px - GX0) / CELL), y = Math.floor((py - GY0) / CELL);
    return x >= 0 && y >= 0 && x < W && y < H ? idx(x, y) : -1;
  }

  function tipText(i) {
    const names = ["soil", "rock", "water pocket", "mineral vein", "crystal vein", "deep spring (never runs dry)", "amber (one-time sap hoard)"];
    let s = names[sim.grid[i]] + "  (depth " + Y(i) + ")";
    if (sim.roots.has(i)) s += "\nroot, flow " + (sim.flow.get(i) || 0).toFixed(1) + (sim.roots.get(i).rot ? "  ROTTING" : "");
    else if (sim.claimed.has(i)) s += "\nclaimed by a rival tree";
    else if (sim.growable(i) && sim.isFrontier(i)) s += "\ngrow cost " + Math.ceil(sim.cost(i));
    else if (sim.grid[i] === ROCK && !sim.has("rocktips")) s += "\nneeds Rock Tips";
    else if (sim.grid[i] === CRYSTAL && !sim.has("taproot")) s += "\nneeds Taproot";
    else if (sim.growable(i)) s += "\nnot next to a root";
    if (sim.dried.has(i) && !sim.claimed.has(i)) s += "\nrecovering, flows again at " + Math.ceil(0.15 * sim.waterMax.get(i));
    if (sim.waterLeft.has(i) && !sim.claimed.has(i)) s += "\nremaining " + Math.floor(sim.waterLeft.get(i)) + " / " + Math.floor(sim.waterMax.get(i));
    if (sim.grid[i] === WATER && !sim.claimed.has(i) && !sim.roots.has(i)) s += "\nrival arrives in ~" + Math.max(0, Math.ceil(sim.etaOf(i) - sim.time)) + "s";
    return s;
  }

  canvas.addEventListener("mousemove", (e) => {
    hover = cellAt(e);
    dragStep(hover);
    const tip = $("tip");
    if (hover < 0) { tip.style.display = "none"; return; }
    tip.textContent = tipText(hover); tip.style.display = "block";
    tip.style.left = Math.min(mouse.x + 16, canvas.clientWidth - 200) + "px"; tip.style.top = mouse.y + 16 + "px";
  });
  canvas.addEventListener("mouseleave", () => { hover = -1; $("tip").style.display = "none"; });
  window.addEventListener("keydown", () => Snd.init());
  document.addEventListener("visibilitychange", () => Snd.init());
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); camT = clampCam(camT + e.deltaY * 0.8); }, { passive: false });
  window.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "PageDown") { camT = clampCam(camT + 180); e.preventDefault(); }
    else if (e.key === "ArrowUp" || e.key === "PageUp") { camT = clampCam(camT - 180); e.preventDefault(); }
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("mousedown", (e) => {
    Snd.init();
    const i = cellAt(e);
    if (i < 0 || sim.won) return;
    if (e.button === 2 || mode === "cut") doCut(i);
    else if (e.button === 0) {
      if (sim.roots.has(i)) dragFrom = i; // press on a root, then drag to grow from it
      else doGrow(i);
    }
  });
  window.addEventListener("mouseup", () => { dragFrom = -1; });

  function doGrow(i, from) {
    const res = sim.grow(i, from);
    if (res === "ok") {
      if (cy(i) + CELL * 2 > camT + CH) camT = clampCam(cy(i) + CELL * 2 - CH);
      if (sim.amberHit === i) { sim.amberHit = -1; Snd.buy(); burst(cx(i), cy(i), "#ffb347", 36, 170, 1.1, 3.2); }
      Snd.grow(); burst(cx(i), cy(i), "#c79a5a", 12, 80, 0.6, 2.4); burst(cx(i), cy(i), "#ffe9a8", 5, 60, 0.5, 2); }
    else if (res === "poor") { Snd.deny(); onMessage("Not enough sap (" + Math.ceil(sim.cost(i)) + " needed).", ""); dragFrom = -1; }
    else Snd.deny();
    return res;
  }

  function dragStep(i) {
    if (dragFrom < 0 || i < 0 || i === dragFrom || !neigh(dragFrom).includes(i)) return;
    if (sim.roots.has(i)) { dragFrom = i; return; } // slide along existing roots
    if (doGrow(i, dragFrom) === "ok") dragFrom = i; // keep drawing the root onward
  }
  function doCut(i) {
    const gone = sim.cut(i);
    if (!gone.length) { Snd.deny(); return; }
    Snd.cut(); shake = 5;
    for (const q of gone) burst(cx(q), cy(q), "#8a6a3a", 8, 110, 0.8, 2.6);
  }

  $("mode").onclick = () => { mode = mode === "grow" ? "cut" : "grow"; $("mode").textContent = "Mode: " + (mode === "grow" ? "Grow" : "Cut"); };
  $("mute").onclick = () => { Snd.init(); $("mute").textContent = "Sound: " + (Snd.toggle() ? "off" : "on"); };
  $("again").onclick = () => { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ } newGame(true); };
  $("restart").onclick = () => {
    if (!confirm("Start a new game? Your current tree will be lost.")) return;
    try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
    newGame(true);
  };
  $("music").onclick = () => { Snd.init(); $("music").textContent = "Music: " + (Snd.toggleMusic() ? "off" : "on"); };
  window.addEventListener("keydown", (e) => {
    if (e.key === "n" || e.key === "N") $("music").click();
    if (e.key === "m" || e.key === "M") $("mute").click();
    if (e.key === "c" || e.key === "C") $("mode").click();
  });

  newGame(false);
  Snd.season(sim.isDry());
  requestAnimationFrame(frame);
})();
