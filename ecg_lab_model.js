/* ecg_lab_model.js — physiology-based ECG prototype (ECG lab).
 *
 * Nothing in here draws a wave. It builds a coarse 3D heart out of small
 * cubes of muscle (voxels), spreads activation through it the way the
 * conduction system does (SA node -> atria -> AV node delay -> His ->
 * bundle branches -> Purkinje -> ventricular muscle), gives every cube an
 * action potential, and then measures the resulting electrical field at
 * electrode positions on the body, the way an ECG machine does:
 *   - each pair of touching cubes with different membrane voltages is a tiny
 *     current dipole (intracellular current flows from high to low voltage);
 *   - the potential at an electrode is the sum of every dipole's field,
 *     p . (r_electrode - r_dipole) / |r_electrode - r_dipole|^3
 *     (the body is treated as a uniform conductor, no torso boundary);
 *   - leads are formed from electrode differences exactly as a machine does:
 *     I = LA-RA, II = LL-RA, III = LL-LA, aVR = RA-(LA+LL)/2, ...,
 *     Vn = electrode - Wilson central terminal (RA+LA+LL)/3.
 * Pathology is changed in the heart (a blocked bundle, injured or dead
 * muscle, a slower AV node), never in the traces.
 *
 * Body coordinates, in cm, origin at the centre of the ventricles:
 *   x = patient's left, y = up (towards the head), z = forwards (anterior).
 *
 * Used by ecg_lab.html. Standalone: it does not touch ecg_engine.js.
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- vectors
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const len = a => Math.sqrt(dot(a, a));
  const norm = a => mul(a, 1 / len(a));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const perpTo = (v, axis) => norm(sub(v, mul(axis, dot(v, axis))));

  // ------------------------------------------------------------- anatomy
  const H = 0.3;                                   // voxel size, cm
  const AX = norm([0.45, -0.80, 0.25]);           // long axis, base -> apex
  const RV = perpTo([-1, 0, 1.1], AX);            // towards the right ventricle (right + forwards)
  const QV = cross(AX, RV);                        // third axis of the heart frame
  const S_BASE = -1.8;                             // valve plane (s measured along AX)
  const S_PK = -1.3;                               // Purkinje network covers endocardium below this
  const LV_OUT = { a: 4.8, b: 3.0 };
  const LV_CAV = { a: 3.7, b: 1.8 };
  const RV_C = 2.0, RV_S = -0.5;                   // RV centre offset (along RV, along AX)
  const RV_OUT = { a: 4.1, bu: 3.0, bw: 3.5 };
  const RV_CAV = { a: 3.75, bu: 2.65, bw: 3.15 };
  const BASE_C = mul(AX, -2.1);                    // centre of the valve plane
  // Atria: the right atrium sits right of and behind the right ventricle,
  // stretched up and down between the venae cavae; the left atrium is the
  // most posterior chamber, wide from side to side. They overlap at the
  // interatrial septum. Ellipsoid semi-axes (x, y, z) in cm.
  const RA_C = add(BASE_C, [-2.1, 0.9, -1.5]), RA_AX = [1.8, 2.3, 1.8];
  const LA_C = add(BASE_C, [0.9, 0.8, -3.2]), LA_AX = [2.3, 1.6, 1.6];
  const ATR_WALL = 0.45;
  const inBlob = (p, c, ax, shrink) => {
    const d = sub(p, c); let q = 0;
    for (let k = 0; k < 3; k++) { const a = ax[k] - shrink; q += (d[k] * d[k]) / (a * a); }
    return q <= 1;
  };

  // Electrode positions (cm). Limb electrodes sit where the limbs join the
  // torso; chest electrodes follow standard placement around the chest wall.
  const ELECTRODES = {
    // Limb electrodes: the chest is a bounded conductor, which makes the
    // shoulders and hip electrically much "closer" than they are; with no
    // torso boundary in this model they sit at that effective distance.
    RA: [-11, 7, -1], LA: [10, 7, -1], LL: [2, -11, 0],
    V1: [-6.0, 1.5, 8.5], V2: [-0.5, 1.5, 9.0], V3: [3.2, 0.0, 8.8],
    V4: [7.0, -1.5, 7.6], V5: [11.5, -1.5, 3.5], V6: [13.5, -1.5, -1.5],
  };
  // Chest electrodes pulled in a little: with no torso boundary the chest
  // leads otherwise come out too small next to the limb leads.
  const CHEST_SCALE = 0.8;
  const epos = e => e[0] === 'V' ? ELECTRODES[e].map(v => v * CHEST_SCALE) : ELECTRODES[e];
  const ENAMES = ['RA', 'LA', 'LL', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
  const LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];

  // Physiology (times in ms, speeds in cm/ms)
  const APD_POST = 0.25;   // posterior wall keeps its action potential longer
  const RETRO_DELAY = 20, CV_PK_RETRO = 0.15;
  const CV_ATRIA = 0.09, CV_PK = 0.3, CV_MYO = 0.024, PK_JUNCTION = 4;
  // Atrial walls are 2-3 mm thick, thinner than one voxel shell, so each
  // atrial voxel carries proportionally less muscle.
  const ATRIAL_WALL_FRACTION = 0.45;

  function heartCoords(p) {
    return { s: dot(p, AX), u: dot(p, RV), w: dot(p, QV) };
  }
  const inEll = (s, r, a, b) => (s * s) / (a * a) + (r * r) / (b * b) <= 1;
  function inEll3(s, u, w, a, bu, bw) { return (s * s) / (a * a) + (u * u) / (bu * bu) + (w * w) / (bw * bw) <= 1; }

  function classify(p) {
    const { s, u, w } = heartCoords(p);
    const r = Math.sqrt(u * u + w * w);
    const lvOut = inEll(s, r, LV_OUT.a, LV_OUT.b), lvCav = inEll(s, r, LV_CAV.a, LV_CAV.b);
    const rs = s - RV_S, ru = u - RV_C;
    const rvOut = inEll3(rs, ru, w, RV_OUT.a, RV_OUT.bu, RV_OUT.bw);
    const rvCav = inEll3(rs, ru, w, RV_CAV.a, RV_CAV.bu, RV_CAV.bw);
    if (s >= S_BASE) {
      if (lvCav) return 3;                        // LV blood
      if (lvOut) return 2;                        // LV muscle (incl. septum)
      if (rvCav) return 4;                        // RV blood
      if (rvOut) return 2;                        // RV muscle
      return 0;
    }
    if (s < S_BASE - 0.35) {
      if (inBlob(p, RA_C, RA_AX, ATR_WALL) || inBlob(p, LA_C, LA_AX, ATR_WALL)) return 5; // atrial blood
      if (inBlob(p, RA_C, RA_AX, 0) || inBlob(p, LA_C, LA_AX, 0)) return 1;               // atrial muscle
    }
    return 0;
  }

  // ----------------------------------------------------------- min-heap
  function Heap() { this.k = []; this.v = []; }
  Heap.prototype.push = function (key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  };
  Heap.prototype.pop = function () {
    const k = this.k, v = this.v; const topV = v[0], topK = k[0];
    const lk = k.pop(), lv = v.pop(); const n = k.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1; if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    this.lastKey = topK; return topV;
  };
  Heap.prototype.size = function () { return this.k.length; };

  // ------------------------------------------------------------ build grid
  function buildAnatomy() {
    const lo = -9, hi = 9, n = Math.round((hi - lo) / H) + 1;
    const idx = (i, j, k) => (i * n + j) * n + k;
    const label = new Uint8Array(n * n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
      label[idx(i, j, k)] = classify([lo + i * H, lo + j * H, lo + k * H]);
    }
    // tissue voxel list
    const map = new Int32Array(n * n * n).fill(-1);
    const pos = [], comp = [], gi = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
      const L = label[idx(i, j, k)];
      if (L === 1 || L === 2) { map[idx(i, j, k)] = pos.length; pos.push([lo + i * H, lo + j * H, lo + k * H]); comp.push(L); gi.push([i, j, k]); }
    }
    const N = pos.length;
    // neighbours (26) within same compartment, with distances
    const nb = new Array(N), faceNb = new Array(N);
    const lvEndo = new Uint8Array(N), rvEndo = new Uint8Array(N), epi = new Uint8Array(N);
    for (let t = 0; t < N; t++) {
      const [i, j, k] = gi[t]; const list = [], faces = [];
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) {
        if (!di && !dj && !dk) continue;
        const ii = i + di, jj = j + dj, kk = k + dk;
        if (ii < 0 || jj < 0 || kk < 0 || ii >= n || jj >= n || kk >= n) continue;
        const g = idx(ii, jj, kk); const m = map[g];
        const face = Math.abs(di) + Math.abs(dj) + Math.abs(dk) === 1;
        if (m >= 0 && comp[m] === comp[t]) list.push(m, H * Math.sqrt(di * di + dj * dj + dk * dk));
        if (face) {
          const L = label[g];
          if (comp[t] === 2) {
            if (L === 3) lvEndo[t] = 1;
            else if (L === 4) rvEndo[t] = 1;
            else if (L === 0 || L === 1 || L === 5) epi[t] = 1;
          }
          if (m >= 0 && comp[m] === comp[t] && (di + dj + dk) === 1) faces.push(m, di ? 0 : dj ? 1 : 2);
        }
      }
      nb[t] = list; faceNb[t] = faces;
    }
    // heart-frame coordinates per voxel
    const S = new Float32Array(N), Ux = new Float32Array(N), Wx = new Float32Array(N);
    for (let t = 0; t < N; t++) { const h = heartCoords(pos[t]); S[t] = h.s; Ux[t] = h.u; Wx[t] = h.w; }
    // transmural fraction (0 = endocardium, 1 = epicardium) for ventricles
    const dEndo = dijkstraMulti(N, nb, t => (comp[t] === 2 && (lvEndo[t] || rvEndo[t])) ? 0 : null, () => 1);
    const dEpi = dijkstraMulti(N, nb, t => (comp[t] === 2 && epi[t]) ? 0 : null, () => 1);
    const tf = new Float32Array(N);
    for (let t = 0; t < N; t++) { const a = dEndo[t], b = dEpi[t]; tf[t] = (isFinite(a) && isFinite(b) && a + b > 0) ? a / (a + b) : 0.5; }
    // landmarks
    const nearest = (pt, pred) => { let best = -1, bd = 1e9; for (let t = 0; t < N; t++) { if (!pred(t)) continue; const d = len(sub(pos[t], pt)); if (d < bd) { bd = d; best = t; } } return best; };
    const isRA = t => comp[t] === 1 && len(sub(pos[t], RA_C)) <= len(sub(pos[t], LA_C));
    let sa = -1, best = -1e9;
    for (let t = 0; t < N; t++) if (isRA(t)) { const sc = pos[t][1] - 0.5 * pos[t][0] - 0.2 * pos[t][2]; if (sc > best) { best = sc; sa = t; } }
    const avNode = nearest(add(BASE_C, [-0.7, 0.35, -0.3]), isRA);
    // Left bundle: septal fibres plus anterior and posterior fascicles, each
    // inserting into the LV endocardium at its own site.
    const lbEntry = nearest(add(mul(AX, -0.3), mul(RV, LV_CAV.b)), t => lvEndo[t] === 1);
    const lafEntry = nearest(add(mul(AX, 1.2), mul(perpTo([0, 0.3, 1], AX), LV_CAV.b)), t => lvEndo[t] === 1);
    const lpfEntry = nearest(add(mul(AX, 1.2), mul(perpTo([0, -1, -0.6], AX), LV_CAV.b)), t => lvEndo[t] === 1);
    // RV septal surface: RV endocardium that lies inside the LV's outer shell.
    // The right bundle gives few branches there; it runs to the moderator band
    // and fans out over the RV free wall, so the septum fills mostly from the left.
    const rvSeptal = new Uint8Array(N);
    for (let t = 0; t < N; t++) if (rvEndo[t]) { const h = heartCoords(pos[t]); const r = Math.sqrt(h.u * h.u + h.w * h.w); if (inEll(h.s, r, LV_OUT.a, LV_OUT.b + 0.2)) rvSeptal[t] = 1; }
    const rbEntry = nearest(add(add(mul(AX, 1.6), mul(RV, RV_C + RV_CAV.bu)), mul(QV, 0.6)), t => rvEndo[t] === 1 && !rvSeptal[t]);
    const sApex = Math.max(...S.filter((v, t) => comp[t] === 2));
    // Great vessels, for the picture only: they carry no current.
    const vessels = buildVessels(pos, comp, label, lo, n, idx);
    return { vessels, N, pos, comp, nb, faceNb, lvEndo, rvEndo, rvSeptal, epi, lafEntry, lpfEntry, S, U: Ux, W: Wx, tf, sa, avNode, lbEntry, rbEntry, sApex };
  }

  // Tubes along polylines, kept as surface points outside the heart muscle.
  // kind 0 = oxygenated (aorta, pulmonary veins), 1 = deoxygenated (venae
  // cavae, pulmonary arteries).
  function buildVessels(pos, comp, label, lo, n, idx) {
    // pulmonary valve: the highest, most forward point of the right ventricle
    let outlet = null, bs = -1e9;
    for (let t = 0; t < pos.length; t++) {
      if (comp[t] !== 2 || heartCoords(pos[t]).u < LV_OUT.b) continue;
      const sc = pos[t][1] + 0.4 * pos[t][2]; if (sc > bs) { bs = sc; outlet = pos[t]; }
    }
    const B = BASE_C, P0 = add(outlet, [0.2, 0.4, -0.2]), P1 = add(P0, [1.0, 2.0, -1.3]);
    const tubes = [
      { kind: 0, r: 1.25, pts: [add(B, [0.3, 0.2, 0.4]), add(B, [-0.5, 2.6, 0.7]), add(B, [0.1, 4.3, -0.5]), add(B, [1.5, 4.2, -2.6]), add(B, [2.0, 2.0, -4.5]), add(B, [2.0, -5.5, -4.7])] },
      { kind: 1, r: 1.1, pts: [P0, P1] },
      { kind: 1, r: 0.8, pts: [P1, add(P1, [2.4, 0.2, -1.6])] },
      { kind: 1, r: 0.8, pts: [P1, add(P1, [-1.2, -0.1, -1.8]), add(P1, [-4.3, -0.2, -2.0])] },
      { kind: 1, r: 0.9, pts: [add(RA_C, [0.2, 1.6, 0.4]), add(RA_C, [0.2, 6.0, 0.6])] },
      { kind: 1, r: 1.0, pts: [add(RA_C, [0.1, -1.6, -0.2]), add(RA_C, [0.3, -4.8, -0.6])] },
    ];
    for (const sx of [-1, 1]) for (const sy of [-0.6, 0.6]) {
      const a = add(LA_C, [sx * 1.6, sy, -0.6]);
      tubes.push({ kind: 0, r: 0.5, pts: [a, add(a, [sx * 1.6, sy * 0.6, -1.0])] });
    }
    const segDist = (p, a, b) => {
      const ab = sub(b, a), ap = sub(p, a); const L2 = dot(ab, ab);
      const u = Math.max(0, Math.min(1, dot(ap, ab) / L2));
      return len(sub(p, add(a, mul(ab, u))));
    };
    const out = [], kinds = [];
    const step = H;
    for (const tb of tubes) {
      for (let q = 0; q + 1 < tb.pts.length; q++) {
        const a = tb.pts[q], b = tb.pts[q + 1];
        const mn = [0, 1, 2].map(k => Math.min(a[k], b[k]) - tb.r), mx = [0, 1, 2].map(k => Math.max(a[k], b[k]) + tb.r);
        for (let x = Math.ceil(mn[0] / step) * step; x <= mx[0]; x += step)
          for (let y = Math.ceil(mn[1] / step) * step; y <= mx[1]; y += step)
            for (let z = Math.ceil(mn[2] / step) * step; z <= mx[2]; z += step) {
              const p = [x, y, z], d = segDist(p, a, b);
              if (d > tb.r || d < tb.r - step) continue;
              // inside the grid, skip anything that is heart (muscle or blood)
              const i = Math.round((x - lo) / H), j = Math.round((y - lo) / H), k = Math.round((z - lo) / H);
              if (i >= 0 && j >= 0 && k >= 0 && i < n && j < n && k < n && label[idx(i, j, k)] !== 0) continue;
              out.push(p); kinds.push(tb.kind);
            }
      }
    }
    return { pos: out, kind: kinds };
  }

  // Multi-source Dijkstra. seed(t) -> start time or null; cost(t) -> ms per cm
  // (or Infinity if the voxel can't conduct). Distances in ms (or cm if cost=1).
  function dijkstraMulti(N, nb, seed, cost, allowed) {
    const d = new Float64Array(N).fill(Infinity); const h = new Heap();
    for (let t = 0; t < N; t++) { if (allowed && !allowed(t)) continue; const s0 = seed(t); if (s0 !== null && s0 !== undefined) { d[t] = s0; h.push(s0, t); } }
    while (h.size()) {
      const t = h.pop(); const dt = h.lastKey; if (dt > d[t]) continue;
      const list = nb[t]; const ct = cost(t);
      for (let q = 0; q < list.length; q += 2) {
        const m = list[q]; if (allowed && !allowed(m)) continue;
        const cm = cost(m); if (!isFinite(cm)) continue;
        const nd = dt + list[q + 1] * 0.5 * (ct + cm);
        if (nd < d[m]) { d[m] = nd; h.push(nd, m); }
      }
    }
    return d;
  }

  // ------------------------------------------------------ electrode weights
  // Potential at electrode e = sum over voxels of W_e[i] * Vm_i. For each face
  // shared by voxels i and j (j one step along axis a), the dipole is
  // -(Vm_j - Vm_i) * e_a * H^2 at the face midpoint m; so
  // W_e[i] += g, W_e[j] -= g with g = e_a . (r_e - m) / |r_e - m|^3.
  function buildWeights(A) {
    const { N, pos, faceNb } = A;
    const W = {}; ENAMES.forEach(e => { W[e] = new Float32Array(N); });
    const D = [new Float32Array(N), new Float32Array(N), new Float32Array(N)];
    for (let i = 0; i < N; i++) {
      const f = faceNb[i];
      for (let q = 0; q < f.length; q += 2) {
        const j = f[q], ax = f[q + 1];
        const m = [pos[i][0], pos[i][1], pos[i][2]]; m[ax] += H / 2;
        D[ax][i] += H * H; D[ax][j] -= H * H;
        for (const e of ENAMES) {
          const r = sub(epos(e), m); const L = len(r);
          const g = H * H * r[ax] / (L * L * L);
          W[e][i] += g; W[e][j] -= g;
        }
      }
    }
    return { W, D };
  }

  function scarFreeWeights(A, Wt, excit) {
    const { N, pos, faceNb, comp } = A;
    let any = false;
    for (let i = 0; i < N; i++) if (comp[i] === 2 && !excit[i]) { any = true; break; }
    if (!any) return Wt;
    const W = {}; ENAMES.forEach(e => { W[e] = Float32Array.from(Wt.W[e]); });
    const D = Wt.D.map(d => Float32Array.from(d));
    const dead = i => comp[i] === 2 && !excit[i];
    for (let i = 0; i < N; i++) {
      const f = faceNb[i];
      for (let q = 0; q < f.length; q += 2) {
        const j = f[q], ax = f[q + 1];
        if (dead(i) === dead(j)) continue;
        const m = [pos[i][0], pos[i][1], pos[i][2]]; m[ax] += H / 2;
        D[ax][i] -= H * H; D[ax][j] += H * H;
        for (const e of ENAMES) {
          const r = sub(epos(e), m); const L = len(r);
          const g = H * H * r[ax] / (L * L * L);
          W[e][i] -= g; W[e][j] += g;
        }
      }
    }
    return { W, D };
  }

  // ---------------------------------------------------------- territories
  // Radial direction of a ventricular voxel around the LV long axis, in body
  // coordinates, used to pick which wall an infarct sits in.
  function radialDir(A, t) {
    const p = A.pos[t]; const r = sub(p, mul(AX, A.S[t])); const L = len(r);
    return L > 1e-6 ? mul(r, 1 / L) : [0, 0, 0];
  }
  function territory(A, t, which) {
    if (A.comp[t] !== 2) return 0;
    if (A.U[t] > LV_OUT.b + 0.15) return 0;               // right ventricular free wall is spared
    const rd = radialDir(A, t);
    const sN = (A.S[t] - S_BASE) / (A.sApex - S_BASE);     // 0 base .. 1 apex
    if (which === 'inferior') {
      const down = perpTo([0, -1, -0.15], AX);             // diaphragmatic surface
      const c = dot(rd, down);
      if (c > 0.4 && sN < 0.92) return c > 0.65 ? 2 : 1;    // 2 = core, 1 = border
      return 0;
    }
    if (which === 'anterior') {
      const fwd = perpTo([0.15, 0.1, 1], AX);               // LAD territory: anterior wall and anterior septum
      const c = dot(rd, fwd);
      if (c > 0.35 && sN > 0.15) return c > 0.6 ? 2 : 1;
      return 0;
    }
    return 0;
  }

  // ------------------------------------------------------------ simulate
  // opts: { rate, conduction: 'normal'|'avb1'|'lbbb'|'rbbb',
  //         infarct: 'none'|'inferior'|'anterior', stage: 'acute'|'old' }
  function simulate(A, Wt, opts) {
    const rate = opts.rate || 75, RR = 60000 / rate, rr = RR / 1000;
    const N = A.N, comp = A.comp;
    // tissue state
    const excit = new Uint8Array(N).fill(1);
    const amp = new Float32Array(N).fill(1);   // action potential height (normal = 1)
    const apdScale = new Float32Array(N).fill(1);
    const cvScale = new Float32Array(N).fill(1);
    const infarctZone = new Uint8Array(N);
    if (opts.infarct && opts.infarct !== 'none') {
      for (let t = 0; t < N; t++) {
        const z = territory(A, t, opts.infarct); if (!z) continue;
        infarctZone[t] = z;
        if (opts.stage === 'old') {
          if (z === 2) excit[t] = 0;                      // scar: no longer excitable
          else { cvScale[t] = 0.8; }
        } else {
          amp[t] = z === 2 ? 0.5 : 0.75;                  // injured: lower plateau (raised resting potential)
          apdScale[t] = z === 2 ? 0.8 : 0.9;
          cvScale[t] = z === 2 ? 0.75 : 0.9;
        }
      }
    }
    // --- atria
    const atrCost = t => 1 / CV_ATRIA;
    const tAct = dijkstraMulti(N, A.nb, t => t === A.sa ? 0 : null, atrCost, t => comp[t] === 1);
    // --- AV node and His
    let avDelay = 95 * (0.78 + 0.22 * Math.min(rr, 1.5));
    if (opts.conduction === 'avb1') avDelay += 150;
    const tHis = tAct[A.avNode] + avDelay;
    // --- Purkinje (endocardial fast network) below the Purkinje line
    const pkSeedL = opts.conduction === 'lbbb' ? null : tHis + 10;
    const pkSeedR = opts.conduction === 'rbbb' ? null : tHis + 18;
    const pkL = pkSeedL === null ? null : dijkstraMulti(N, A.nb, t => t === A.lbEntry ? pkSeedL : (t === A.lafEntry || t === A.lpfEntry) ? pkSeedL + 2 : null,
      () => 1 / CV_PK, t => A.lvEndo[t] === 1 && A.S[t] >= S_PK && excit[t]);
    const pkR = pkSeedR === null ? null : dijkstraMulti(N, A.nb, t => t === A.rbEntry ? pkSeedR : null,
      () => 1 / CV_PK, t => A.rvEndo[t] === 1 && (!A.rvSeptal[t] || A.S[t] > 1.5) && A.S[t] >= S_PK && excit[t]);
    // --- ventricular muscle
    const vSeed = t => {
      let s = Infinity;
      if (pkL && isFinite(pkL[t])) s = Math.min(s, pkL[t] + PK_JUNCTION);
      if (pkR && isFinite(pkR[t])) s = Math.min(s, pkR[t] + PK_JUNCTION);
      return isFinite(s) ? s : null;
    };
    const myoCost = t => excit[t] ? 1 / (CV_MYO * cvScale[t]) : Infinity;
    const myoOK = t => comp[t] === 2 && excit[t];
    let tV = dijkstraMulti(N, A.nb, vSeed, myoCost, myoOK);
    // Bundle branch block: the blocked side's Purkinje network is reached late,
    // backwards, where the wave arriving through the septum first meets it; from
    // there it carries the wave on, but more slowly than when driven normally.
    if (opts.conduction === 'lbbb' || opts.conduction === 'rbbb') {
      const left = opts.conduction === 'lbbb';
      const pkOK = left ? (t => A.lvEndo[t] === 1 && A.S[t] >= S_PK && excit[t])
                        : (t => A.rvEndo[t] === 1 && (!A.rvSeptal[t] || A.S[t] > 1.5) && A.S[t] >= S_PK && excit[t]);
      let k = -1, tk = Infinity;
      for (let t = 0; t < N; t++) if (pkOK(t) && tV[t] < tk) { tk = tV[t]; k = t; }
      if (k >= 0) {
        const pkB = dijkstraMulti(N, A.nb, t => t === k ? tk + RETRO_DELAY : null, () => 1 / CV_PK_RETRO, pkOK);
        const seed2 = t => { const a = vSeed(t), b = isFinite(pkB[t]) ? pkB[t] + PK_JUNCTION : null;
          return a === null ? b : b === null ? a : Math.min(a, b); };
        tV = dijkstraMulti(N, A.nb, seed2, myoCost, myoOK);
      }
    }
    for (let t = 0; t < N; t++) if (comp[t] === 2) tAct[t] = tV[t];
    if (opts.infarct && opts.infarct !== 'none' && opts.stage === 'old') {
      // muscle islands cut off inside the scar never take part in the beat
      for (let t = 0; t < N; t++) if (comp[t] === 2 && excit[t] && infarctZone[t] && tAct[t] - tHis > 130) { excit[t] = 0; tAct[t] = Infinity; }
    }
    // --- action potential durations (rate-adapted) and repolarisation times
    const tRep = new Float32Array(N);
    const apdV = 245 * Math.pow(rr, 0.42), apdA = 150 * Math.pow(rr, 0.3);
    let tAmin = Infinity, tAmax = 0, tVmin = Infinity, tVmax = 0, tRmax = 0;
    for (let t = 0; t < N; t++) {
      if (!isFinite(tAct[t])) { tRep[t] = NaN; continue; }
      let apd;
      if (comp[t] === 1) { apd = apdA; tAmin = Math.min(tAmin, tAct[t]); tAmax = Math.max(tAmax, tAct[t]); }
      else {
        const sN = (A.S[t] - S_BASE) / (A.sApex - S_BASE);
        // endocardium longer than epicardium; apex a little longer than base
        apd = apdV * (1.12 - 0.20 * A.tf[t] - 0.10 * (sN - 0.5));
        // posterior and basal muscle keeps its action potential a little longer
        apd *= 1 + APD_POST * (-A.pos[t][2] / 4);
        tVmin = Math.min(tVmin, tAct[t]); tVmax = Math.max(tVmax, tAct[t]);
      }
      tRep[t] = tAct[t] + apd * apdScale[t];
      if (comp[t] === 2) tRmax = Math.max(tRmax, tRep[t]);
    }
    // Scar is not electrically coupled to the muscle around it, so no current
    // crosses a face between scar and living muscle: take those faces out.
    const Wuse = scarFreeWeights(A, Wt, excit);
    // --- electrode potentials over one beat (1 ms steps), relative to rest
    const T = Math.ceil(tRmax + 120);
    const ch = {}; ENAMES.forEach(e => { ch[e] = new Float32Array(T); });
    const vec = [new Float32Array(T), new Float32Array(T), new Float32Array(T)];
    const buf = new Float32Array(T);
    for (let i = 0; i < N; i++) {
      const ta = tAct[i]; if (!isFinite(ta)) continue;
      const tr = tRep[i], a = amp[i] * (comp[i] === 1 ? ATRIAL_WALL_FRACTION : 1);
      const t0 = Math.max(0, Math.floor(ta - 12)), t1 = Math.min(T - 1, Math.ceil(tr + 110));
      for (let t = t0; t <= t1; t++) buf[t] = a * apShape(t, ta, tr, comp[i]);
      for (const e of ENAMES) { const w = Wuse.W[e][i]; if (!w) continue; const c = ch[e]; for (let t = t0; t <= t1; t++) c[t] += w * buf[t]; }
      for (let k = 0; k < 3; k++) { const w = Wuse.D[k][i]; if (!w) continue; const c = vec[k]; for (let t = t0; t <= t1; t++) c[t] += w * buf[t]; }
    }
    return { opts, RR, T, ch, vec, tAct, tRep, amp, excit, tHis,
      times: { pStart: tAmin, pEnd: tAmax, qrsStart: tVmin, qrsEnd: tVmax, tEnd: tRmax } };
  }

  // Action potential shape, 0 at rest, 1 at the top of the plateau.
  function apShape(t, ta, tr, compartment) {
    const up = 1 / (1 + Math.exp(-(t - ta) / 1.6));
    const tauR = compartment === 1 ? 10 : 20;
    const down = 1 / (1 + Math.exp((t - tr) / tauR));
    const prog = Math.min(1, Math.max(0, (t - ta) / Math.max(1, tr - ta)));
    return up * down * (1 - 0.15 * prog);
  }

  // ------------------------------------------------------------- leads
  function leadsFromElectrodes(get) {
    const RA = get('RA'), LA = get('LA'), LL = get('LL'), wct = (RA + LA + LL) / 3;
    return {
      I: LA - RA, II: LL - RA, III: LL - LA,
      aVR: RA - (LA + LL) / 2, aVL: LA - (RA + LL) / 2, aVF: LL - (RA + LA) / 2,
      V1: get('V1') - wct, V2: get('V2') - wct, V3: get('V3') - wct,
      V4: get('V4') - wct, V5: get('V5') - wct, V6: get('V6') - wct,
    };
  }

  // A continuous trace at the given rate: the beat response, repeated every
  // RR and summed (beats can overlap at fast rates; that's still physical).
  function makeTrace(beat, gain, durationMs, offsetMs) {
    const out = {}; LEADS.forEach(l => { out[l] = new Float32Array(durationMs); });
    const vec = [new Float32Array(durationMs), new Float32Array(durationMs), new Float32Array(durationMs)];
    const RR = beat.RR, T = beat.T, off = offsetMs || 0;
    for (let t = 0; t < durationMs; t++) {
      const tt = t + off; const vals = {};
      for (const e of ENAMES) {
        let v = 0; for (let k = Math.floor(tt / RR); k >= 0; k--) { const u = Math.round(tt - k * RR); if (u >= T) break; v += beat.ch[e][u]; }
        vals[e] = v;
      }
      const L = leadsFromElectrodes(e => vals[e]);
      for (const l of LEADS) out[l][t] = L[l] * gain;
      for (let c = 0; c < 3; c++) {
        let v = 0; for (let k = Math.floor(tt / RR); k >= 0; k--) { const u = Math.round(tt - k * RR); if (u >= T) break; v += beat.vec[c][u]; }
        vec[c][t] = v * gain;
      }
    }
    return { leads: out, vec };
  }

  // Single beat, each lead, in mV.
  function beatLeads(beat, gain) {
    const out = {}; LEADS.forEach(l => { out[l] = new Float32Array(beat.T); });
    for (let t = 0; t < beat.T; t++) {
      const L = leadsFromElectrodes(e => beat.ch[e][t]);
      for (const l of LEADS) out[l][t] = L[l] * gain;
    }
    return out;
  }

  // Measurements taken from the beat itself.
  function measure(beat, gain) {
    const L = beatLeads(beat, gain); const tm = beat.times;
    const q0 = Math.round(tm.qrsStart), q1 = Math.round(tm.qrsEnd);
    // QRS area in I and aVF for the frontal axis
    let aI = 0, aF = 0; for (let t = q0; t <= q1 + 10; t++) { aI += L.I[t]; aF += L.aVF[t]; }
    const axis = Math.round(Math.atan2(aF, aI) * 180 / Math.PI);
    // T end: last time any lead is more than 3% of its QRS size from baseline
    let qrsMax = 0; for (const l of LEADS) for (let t = q0; t <= q1; t++) qrsMax = Math.max(qrsMax, Math.abs(L[l][t]));
    let tEnd = q1; for (let t = beat.T - 1; t > q1; t--) { let m = 0; for (const l of LEADS) m = Math.max(m, Math.abs(L[l][t])); if (m > 0.03 * qrsMax) { tEnd = t; break; } }
    const RRs = beat.RR / 1000;
    const QT = tEnd - tm.qrsStart;
    return { PR: Math.round(tm.qrsStart - tm.pStart), QRS: Math.round(tm.qrsEnd - tm.qrsStart),
      QT: Math.round(QT), QTc: Math.round(QT / Math.sqrt(RRs)), axis, leads: L };
  }

  // ------------------------------------------------------------- public
  function create() {
    const A = buildAnatomy();
    const Wt = buildWeights(A);
    // Calibrate once on a normal heart at 75/min so lead II's QRS is about 1.1 mV.
    // The same gain is then used for every condition, so changes are real.
    const ref = simulate(A, Wt, { rate: 75, conduction: 'normal', infarct: 'none' });
    let m = 0; const q0 = Math.round(ref.times.qrsStart), q1 = Math.round(ref.times.qrsEnd) + 10;
    for (let t = q0; t <= q1; t++) { const L = leadsFromElectrodes(e => ref.ch[e][t]); m = Math.max(m, Math.abs(L.II)); }
    const gain = 1.1 / m;
    return {
      anatomy: A, weights: Wt, gain, ELECTRODES, LEADS, AX, RV,
      simulate: opts => simulate(A, Wt, opts),
      makeTrace: (beat, dur, off) => makeTrace(beat, gain, dur, off),
      beatLeads: beat => beatLeads(beat, gain),
      measure: beat => measure(beat, gain),
      apShape,
    };
  }

  const api = { create, LEADS, ELECTRODES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ECGLabModel = api;
})(typeof window !== 'undefined' ? window : this);
