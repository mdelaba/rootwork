// Rootwork game rules. No DOM, so it can be tested in node.
(function (root) {
  const W = 13, H = 20;
  const TRUNK = 6; // cell index of (x=6, y=0)
  const LEAF_INCOME = 0.4;
  const SOIL = 0, ROCK = 1, WATER = 2, MINERAL = 3, CRYSTAL = 4, SPRING = 5, AMBER = 6;
  const YIELD = { 2: 2.0, 3: 1.6, 4: 6.0, 5: 3.5 };
  const STAGES = [0, 200, 1200, 5000, 18000, 50000];
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const UPG = {
    rocktips: { name: "Rock Tips", cost: 120, desc: "Roots can grow through rock (cost x2.5)." },
    cap1: { name: "Thick Roots I", cost: 80, desc: "Segment capacity 3.5 to 6." },
    cap2: { name: "Thick Roots II", cost: 300, req: "cap1", desc: "Segment capacity to 10." },
    cap3: { name: "Thick Roots III", cost: 1100, req: "cap2", desc: "Segment capacity to 17." },
    fungal: { name: "Fungal Web", cost: 260, excl: "taproot", desc: "Minerals within 3 cells feed you at 100%. Excludes Taproot." },
    taproot: { name: "Taproot", cost: 420, excl: "fungal", desc: "Unlocks crystal veins; deep roots 35% cheaper. Excludes Fungal Web." },
    resist: { name: "Rot Resistance", cost: 200, desc: "Rot starts later and spreads less." },
    roothairs: { name: "Root Hairs", cost: 500, desc: "Water pockets yield 50% more." },
    minertaste: { name: "Mineral Taste", cost: 650, desc: "Mineral veins yield 50% more." },
    deeppump: { name: "Deep Pumps", cost: 1800, desc: "Deep springs and crystal veins yield 60% more." },
    surgeon: { name: "Rot Surgeon", cost: 450, desc: "Cutting a root refunds 40% of its growth cost." },
    repel: { name: "Rival Repellent", cost: 700, desc: "Rival trees take 80% longer to reach pockets." },
    cap4: { name: "Thick Roots IV", cost: 2500, req: "cap3", desc: "Segment capacity to 28." },
    antibodies: { name: "Antibodies", cost: 900, req: "resist", desc: "Rotten roots heal themselves (30% per 8s) and new rot appears 50% less often." },
    press: { name: "Sap Press", cost: 5000, req: "cap3", desc: "All income x1.5." },
    storage: { name: "Drought Storage", cost: 600, desc: "Dry season keeps 75% of your flow instead of 35%." },
  };

  const idx = (x, y) => y * W + x;
  const X = (i) => i % W;
  const Y = (i) => Math.floor(i / W);
  function neigh(i) {
    const x = X(i), y = Y(i), r = [];
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < W && ny < H) r.push(idx(nx, ny));
    }
    return r;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class Sim {
    constructor(seed) {
      this.seed = seed;
      this.rand = mulberry32(seed);
      this.grid = new Array(W * H).fill(SOIL);
      this.waterLeft = new Map();
      this.waterMax = new Map();
      this.claimed = new Set();
      this.dried = new Set();
      this.eta = new Map();
      this.roots = new Map(); // index -> {p, rot}
      this.flow = new Map();
      this.owned = new Set();
      this.sap = 30; this.total = 0; this.income = 0; this.time = 0;
      this.won = false; this.stageAwarded = 0;
      this.rotTimer = 0; this.spreadTimer = 0; this.rotDmgTimer = 0;
      this.onMessage = () => {};
      this._generate();
      this.roots.set(TRUNK, { p: -1, rot: false });
    }

    rr(a, b) { return a + (b - a) * this.rand(); }
    ri(a, b) { return Math.floor(this.rr(a, b + 1)); }

    _generate() {
      const used = new Set();
      for (let dx = -1; dx <= 1; dx++) for (let dy = 0; dy <= 1; dy++) used.add(idx(6 + dx, dy));
      this._place(WATER, 1, 2, 3, 4, 8, used); // one reachable pocket so the start is fair
      this._place(WATER, 11, 2, H - 1, 0, W - 1, used);
      this._place(MINERAL, 16, 1, H - 1, 0, W - 1, used);
      this._place(CRYSTAL, 8, 7, H - 1, 0, W - 1, used);
      this._place(SPRING, 3, 14, H - 1, 0, W - 1, used);
      this._place(AMBER, 6, 4, H - 1, 0, W - 1, used);
      this._place(ROCK, 45, 1, H - 1, 0, W - 1, used);
      for (const i of this.waterLeft.keys()) if (this.grid[i] === WATER) this.eta.set(i, this.rr(100, 280));
    }

    _place(kind, count, y0, y1, x0, x1, used) {
      let placed = 0, guard = 0;
      while (placed < count && guard++ < 500) {
        const i = idx(this.ri(x0, x1), this.ri(y0, y1));
        if (used.has(i)) continue;
        used.add(i);
        this.grid[i] = kind;
        if (kind === WATER) { const a = this.rr(120, 220); this.waterLeft.set(i, a); this.waterMax.set(i, a); }
        if (kind === CRYSTAL) { this.waterLeft.set(i, 150); this.waterMax.set(i, 150); }
        placed++;
      }
    }

    has(id) { return this.owned.has(id); }
    stage() { let s = 0; for (let i = 0; i < STAGES.length; i++) if (this.total >= STAGES[i]) s = i; return s; }
    isFrontier(i) { return neigh(i).some((n) => this.roots.has(n)); }

    growable(i) {
      if (this.roots.has(i) || this.claimed.has(i)) return false;
      const k = this.grid[i];
      if (k === ROCK && !this.has("rocktips")) return false;
      if (k === CRYSTAL && !this.has("taproot")) return false;
      return true;
    }

    cost(i) {
      let base = 5 * (1 + 0.55 * Y(i));
      if (this.has("taproot") && Y(i) >= 4) base *= 0.65;
      if (this.grid[i] === ROCK) base *= 2.5;
      return base * (1 + 0.05 * this.roots.size);
    }

    // returns "ok", "poor" (not enough sap) or "no"
    // `from` (optional) is the root cell the new root should attach to
    grow(i, from) {
      if (!this.growable(i) || !this.isFrontier(i)) return "no";
      if (from !== undefined && !(this.roots.has(from) && neigh(i).includes(from))) return "no";
      const c = this.cost(i);
      if (this.sap < c) return "poor";
      this.sap -= c;
      let parent = TRUNK;
      if (from !== undefined) parent = from;
      else for (const n of neigh(i)) if (this.roots.has(n)) { parent = n; break; }
      this.roots.set(i, { p: parent, rot: false });
      if (this.grid[i] === AMBER) {
        const bonus = 60 + Y(i) * 25;
        this.sap += bonus; this.total += bonus; this.grid[i] = SOIL;
        this.onMessage("Amber! A sap hoard worth " + Math.round(bonus) + ".", "");
        this.amberHit = i;
      }
      return "ok";
    }

    // returns the list of removed cells
    cut(i) {
      if (i === TRUNK || !this.roots.has(i)) return [];
      const doomed = [i];
      for (let k = 0; k < doomed.length; k++)
        for (const [q, r] of this.roots) if (r.p === doomed[k]) doomed.push(q);
      if (this.has("surgeon")) for (const q of doomed) this.sap += 0.4 * 5 * (1 + 0.55 * Y(q));
      for (const q of doomed) this.roots.delete(q);
      return doomed;
    }

    canBuy(id) {
      const u = UPG[id];
      if (this.owned.has(id) || this.sap < u.cost) return false;
      if (u.req && !this.owned.has(u.req)) return false;
      if (u.excl && this.owned.has(u.excl)) return false;
      return true;
    }
    buy(id) { if (!this.canBuy(id)) return false; this.sap -= UPG[id].cost; this.owned.add(id); return true; }

    capacity() { return this.has("cap4") ? 28 : this.has("cap3") ? 17 : this.has("cap2") ? 10 : this.has("cap1") ? 6 : 3.5; }
    ymult(k) {
      if (k === WATER) return this.has("roothairs") ? 1.5 : 1;
      if (k === MINERAL) return this.has("minertaste") ? 1.5 : 1;
      if (k === SPRING || k === CRYSTAL) return this.has("deeppump") ? 1.6 : 1;
      return 1;
    }
    etaOf(i) { return this.eta.get(i) * 2 * (1 + 0.2 * Y(i)) * (this.has("repel") ? 1.8 : 1); }
    isDry() { return this.time % 65 >= 40; }
    seasonMult() { return this.isDry() ? (this.has("storage") ? 0.75 : 0.35) : 1; }
    rotFraction() { let n = 0; for (const r of this.roots.values()) if (r.rot) n++; return n / this.roots.size; }

    _produce() {
      const prod = new Map();
      for (const [p, r] of this.roots) {
        if (r.rot) continue;
        const k = this.grid[p];
        if (YIELD[k] && !this.claimed.has(p)) {
          if ((k === WATER || k === CRYSTAL) && this.dried.has(p)) continue;
          prod.set(p, YIELD[k] * this.ymult(k));
        }
      }
      if (this.has("fungal")) {
        for (let m = 0; m < W * H; m++) {
          if (this.grid[m] !== MINERAL || this.roots.has(m)) continue;
          let best = -1, bd = 4;
          for (const [r, v] of this.roots) {
            const d = Math.abs(X(r) - X(m)) + Math.abs(Y(r) - Y(m));
            if (!v.rot && d < bd) { bd = d; best = r; } // feed through the nearest root
          }
          if (best >= 0) prod.set(best, (prod.get(best) || 0) + YIELD[MINERAL] * this.ymult(MINERAL));
        }
      }
      return prod;
    }

    step(dt) {
      if (this.won) return;
      this.time += dt;
      const prod = this._produce();
      const kids = new Map();
      for (const [p, r] of this.roots) {
        if (p === TRUNK) continue;
        if (!kids.has(r.p)) kids.set(r.p, []);
        kids.get(r.p).push(p);
      }
      const order = [TRUNK];
      for (let i = 0; i < order.length; i++) for (const q of kids.get(order[i]) || []) order.push(q);
      this.flow.clear();
      const cap = this.capacity();
      const pre = new Map(); // flow before the segment cap
      for (let j = order.length - 1; j >= 0; j--) {
        const p = order[j];
        if (this.roots.get(p).rot) { this.flow.set(p, 0); pre.set(p, 1); continue; }
        let f = prod.get(p) || 0;
        for (const q of kids.get(p) || []) f += this.flow.get(q);
        pre.set(p, f);
        this.flow.set(p, p === TRUNK ? f : Math.min(f, cap));
      }
      // share of each source's output that actually gets through the capped segments
      const delivered = new Map([[TRUNK, 1]]);
      for (const p of order) {
        if (p === TRUNK) continue;
        const f = pre.get(p), ratio = f > 0 ? this.flow.get(p) / f : 1;
        delivered.set(p, ratio * delivered.get(this.roots.get(p).p));
      }
      this.income = (this.flow.get(TRUNK) * this.seasonMult() + LEAF_INCOME) * (this.has("press") ? 1.5 : 1);
      for (const [p, v] of prod) if (this.waterLeft.has(p)) this.waterLeft.set(p, Math.max(0, this.waterLeft.get(p) - v * this.seasonMult() * (this.grid[p] === WATER ? 0.5 : 1) * (delivered.get(p) ?? 1) * dt));
      for (const p of this.waterLeft.keys()) {
        if (!(this.roots.has(p) && prod.has(p)))
          this.waterLeft.set(p, Math.min(this.waterMax.get(p), this.waterLeft.get(p) + (this.grid[p] === WATER ? 0.2 : 0.1) * dt));
      }
      for (const p of this.waterLeft.keys()) {
        const l = this.waterLeft.get(p), m = this.waterMax.get(p);
        if (l <= 0.01) this.dried.add(p);
        else if (l >= 0.15 * m) this.dried.delete(p); // must refill to 15% before flowing again, so flow doesn't flicker
      }
      let rotted = 0;
      for (const r of this.roots.values()) if (r.rot) rotted++;
      const gain = this.income * dt - 0.25 * rotted * dt;
      this.sap = Math.max(0, this.sap + gain);
      if (gain > 0) this.total += gain;
      const st = this.stage();
      while (this.stageAwarded < st) {
        this.stageAwarded++;
        const bonus = 100 * this.stageAwarded * this.stageAwarded;
        this.sap += bonus;
        this.onMessage("Stage " + this.stageAwarded + " reached: +" + bonus + " sap.", "");
      }
      this._rot(dt);
      this._rivals();
      if (this.total >= STAGES[STAGES.length - 1]) { this.won = true; this.onMessage("The tree has reached full height. You win.", "win"); }
    }

    _rot(dt) {
      let interval = 100 / (1 + this.roots.size / 40);
      if (this.has("resist")) interval *= 1.5;
      if (this.has("antibodies")) interval *= 1.5;
      this.rotTimer += dt;
      if (this.rotTimer >= interval && this.roots.size > 14) {
        this.rotTimer = 0;
        const keys = [...this.roots.keys()];
        const pick = keys[Math.floor(this.rand() * keys.length)];
        if (pick !== TRUNK && !this.roots.get(pick).rot) {
          this.roots.get(pick).rot = true;
          this.onMessage("Rot has appeared in your roots. Cut it off.", "rot");
        }
      }
      this.spreadTimer += dt;
      if (this.spreadTimer >= 8) {
        this.spreadTimer = 0;
        const chance = this.has("resist") ? 0.07 : 0.18;
        if (this.has("antibodies")) for (const r of this.roots.values()) if (r.rot && this.rand() < 0.3) r.rot = false;
        const infect = [];
        for (const [p, r] of this.roots) {
          if (!r.rot) continue;
          for (const q of neigh(p)) if (this.roots.has(q) && q !== TRUNK && !this.roots.get(q).rot && this.rand() < chance) infect.push(q);
        }
        for (const q of infect) this.roots.get(q).rot = true;
      }
      if (this.rotFraction() > 0.5) {
        this.rotDmgTimer += dt;
        if (this.rotDmgTimer >= 10) {
          this.rotDmgTimer = 0;
          this.total *= 0.92;
          this.onMessage("Rot is killing the tree. Progress lost.", "rot");
        }
      } else this.rotDmgTimer = 0;
    }

    _rivals() {
      for (const p of this.waterLeft.keys()) {
        if (this.grid[p] !== WATER || this.claimed.has(p) || this.roots.has(p)) continue;
        if (this.time >= this.etaOf(p)) {
          this.claimed.add(p);
          this.onMessage("A rival tree took the water pocket at depth " + Y(p) + ".", "rival");
        }
      }
    }

    serialize() {
      return JSON.stringify({
        v: 1, seed: this.seed, grid: this.grid,
        waterLeft: [...this.waterLeft], waterMax: [...this.waterMax], claimed: [...this.claimed], eta: [...this.eta],
        roots: [...this.roots], owned: [...this.owned], sap: this.sap, total: this.total, time: this.time,
        stageAwarded: this.stageAwarded, rotTimer: this.rotTimer, spreadTimer: this.spreadTimer, rotDmgTimer: this.rotDmgTimer, won: this.won,
      });
    }
    static load(json) {
      const d = JSON.parse(json);
      if (d.grid.length !== W * H) throw new Error("old save");
      const s = new Sim(d.seed);
      s.grid = d.grid; s.waterLeft = new Map(d.waterLeft); s.waterMax = new Map(d.waterMax);
      s.claimed = new Set(d.claimed); s.eta = new Map(d.eta); s.roots = new Map(d.roots); s.owned = new Set(d.owned);
      s.sap = d.sap; s.total = d.total; s.time = d.time; s.won = d.won;
      for (const [p, l] of s.waterLeft) if (l <= 0.01) s.dried.add(p);
      s.stageAwarded = d.stageAwarded !== undefined ? d.stageAwarded : s.stage();
      s.rotTimer = d.rotTimer; s.spreadTimer = d.spreadTimer; s.rotDmgTimer = d.rotDmgTimer;
      s.rand = mulberry32((d.seed ^ Math.floor(d.time * 1000)) >>> 0);
      return s;
    }
  }

  const api = { Sim, W, H, TRUNK, SOIL, ROCK, WATER, MINERAL, CRYSTAL, SPRING, AMBER, STAGES, UPG, idx, X, Y, neigh, mulberry32 };
  if (typeof module !== "undefined") module.exports = api;
  else root.RW = api;
})(typeof window !== "undefined" ? window : globalThis);
