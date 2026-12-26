/* ecg_lab_model.js — physiology-based ECG prototype (ECG lab), version 2.
 *
 * Nothing in here draws a wave. It builds a 3D heart out of small cubes of
 * muscle (2 mm voxels) plus the conduction system (SA node, AV node, His
 * bundle, bundle branches, Purkinje network), and runs it forward in time.
 *
 * Every cell (node) follows the same few rules:
 *   - when a wave reaches it and it has recovered, it fires (depolarises);
 *   - it then stays refractory for its action potential duration (APD), which
 *     shortens when it has had little time to rest (restitution);
 *   - it passes the wave to its neighbours after a delay set by the distance
 *     and the local conduction speed, which also slows in tissue that has
 *     only just recovered (and decrementally in the AV node).
 * Pacemaker cells (SA node, junction, ventricular foci) fire on their own
 * timers. Because the rules include refractoriness, waves can block, collide
 * and go round in circles, so re-entry (AVNRT, fibrillation) and
 * block (Wenckebach, complete block) arise from the tissue, not from drawing.
 *
 * Recovery times are smoothed between neighbouring cells (electrotonic
 * coupling: coupled cells pull each other's repolarisation together).
 *
 * The ECG is measured, not drawn: each pair of touching cubes with different
 * membrane voltages is a tiny current dipole, and the potential at each
 * electrode is the sum of all their fields in a uniform conductor. Leads are
 * formed from electrode differences as a machine does (I = LA-RA, II = LL-RA,
 * ..., Vn = electrode - Wilson central terminal).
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
  // repeatable pseudo-random number in [0,1) from an integer (no Math.random,
  // so the same heart is built every time)
  const hash01 = n => { let x = (n | 0) * 2654435761 >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13; x = Math.imul(x, 3266489917) >>> 0; x ^= x >>> 16; return (x >>> 0) / 4294967296; };

  // ------------------------------------------------------------- anatomy
  const H = 0.25;                                  // voxel size, cm
  // The shapes below were fitted to heart 01 of the healthy four-chamber CT
  // meshes of Rodero et al. 2021 (doi 10.5281/zenodo.4590294, CC BY 4.0):
  // simple ellipsoids placed, sized and angled to overlap that heart's
  // chambers as closely as they can. Frame: x = patient's left, y = up,
  // z = forwards, origin at the centre of the left ventricle, cm.
  const AX = norm([0.5245, -0.6033, 0.6008]);     // long axis, base -> apex (mitral valve to apex in the CT heart)
  const RV = norm([-0.756, -0.0054, 0.6546]);     // towards the right ventricle (right + forwards)
  const QV = cross(AX, RV);                        // third axis of the heart frame
  const S_BASE = -3.02;                            // valve plane (s measured along AX)
  const LV_OUT = { a: 6.0, b: 3.76 };
  const LV_CAV = { a: 4.9, b: 2.8 };
  const RV_C = 4.2, RV_S = -1.33;                  // RV centre offset (along RV, along AX)
  const RV_OUT = { a: 5.42, bu: 4.15, bw: 4.41 };
  const RV_CAV = { a: 4.97, bu: 3.70, bw: 3.96 };  // RV free wall about 4.5 mm
  // Landmarks measured on the CT heart (centres of the valve rings and of the
  // veins where they join the atria)
  const LM = {
    MV: [-1.93, 1.89, -1.66], TV: [-5.64, 0.12, 1.43], AV: [-3.35, 3.57, 0.04], PV: [-2.49, 6.3, 2.02],
    LAA: [-1.79, 5.61, -2.01], LSPV: [-3.32, 7.17, -2.45], LIPV: [-2.9, 4.84, -3.67],
    RIPV: [-7.81, 4.03, -3.48], RSPV: [-7.83, 5.84, -2.02], SVC: [-8.09, 5.38, -0.11], IVC: [-8.41, -1.9, 0.94],
  };
  // Atria: ellipsoid shells above and behind the valve plane, left atrium
  // most posterior. Semi-axes (x, y, z) in cm. (The right atrium's height is
  // trimmed a little: the fit also took in the stumps of the caval veins.)
  const RA_C = [-7.34, 1.2, 0.59], RA_AX = [2.63, 4.0, 3.65];
  const LA_C = [-4.66, 4.29, -2.45], LA_AX = [4.09, 3.47, 1.66];
  // A real atrial wall is 2 to 3 mm, and the two atria together weigh 25 to
  // 40 g. At 0.3 this came out two cells thick, so 5 mm and 56 g. At 0.2 the
  // wall is one cell, 2.5 mm, and the atria weigh 39 g: both inside the real
  // range. Measured over ten patients 26 Dec.
  const ATR_WALL = 0.2;
  const inBlob = (p, c, ax, shrink) => {
    const d = sub(p, c); let q = 0;
    for (let k = 0; k < 3; k++) { const a = ax[k] - shrink; q += (d[k] * d[k]) / (a * a); }
    return q <= 1;
  };
  // Right ventricular outflow tract: the muscular funnel from the right
  // ventricle up to the pulmonary valve, which sits above the valve plane.
  const RVOT_A = add(LM.PV, [-0.9, -3.4, 0.6]), RVOT_B = LM.PV, RVOT_R = 1.35, RVOT_WALL = 0.45;
  const segT = (p, a, b) => { const ab = sub(b, a); return Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab))); };
  const segD = (p, a, b) => len(sub(p, add(a, mul(sub(b, a), segT(p, a, b)))));

  // Fibre direction in the ventricular wall: the fibres wind as a helix whose
  // angle turns from about +80 degrees at the inner wall to -60 at the outer
  // wall (rule checked against the fibre field that comes with the CT heart).
  const HELIX_ENDO = 80, HELIX_SPAN = 140;

  // Electrodes are placed on a chest of typical adult size built around the
  // heart (see placeElectrodes): the midline sits 5 cm to the right of the
  // left ventricle's centre, the left atrium lying just in front of the spine.
  const MID_X = -5.0;
  const CHEST_GAP = 5, LIMB_R = 20, CHEST_W = 17;
  const ENAMES = ['RA', 'LA', 'LL', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
  const LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
  const NCH = 12;                                  // 9 electrodes + 3 heart-vector components

  // ------------------------------------------------------------ physiology
  // Speeds in cm/ms. Ventricular muscle conducts about 2.5 times faster
  // along its fibres than across them.
  const CV_ATRIA = 0.1, CV_LONG = 0.07, CV_TRANS = 0.028;
  // Purkinje fibres conduct at 2-4 m/s, but the network winds over the
  // endocardium, so the wave spreads over the inner surface more slowly.
  const CV_PK = 0.3;
  const PMJ_FRACTION = 1.0;        // share of sites along the Purkinje branches that join the muscle (every fibre end does)
  const PMJ_DELAY = 5, PMJ_RETRO_DELAY = 25, PMJ_RETRO_FRACTION = 0.25;
  // A wave that enters the Purkinje fibres backwards from the muscle (a beat
  // that starts in the ventricles) still runs through the network and up to
  // the His bundle and lower AV node, leaving them refractory, but gets back
  // out into the muscle at only some junctions, and late. So such beats spread
  // mostly through muscle and come out wide, as they do in real hearts.
  const RETRO_EXIT = 0.3, RETRO_EXIT_DELAY = 60;
  // the crista terminalis and the eustachian ridge, and how flutter is started
  const RIDGE_R = 0.3, RIDGE_DELAY = 120, RIDGE_TAU = 150;
  const FRONT_MS = 25, FRONT_MIN = 1;   // how broad a wavefront has to be to drive a fibre, and over what window
  // Torsades de pointes: on a long QT heart the source of each beat travels,
  // a step round the ventricles every time, so the heart's vector turns with
  // it and the complexes grow, shrink and flip over about a dozen beats: the
  // twist. Two sources at different rates were tried first and will not do:
  // the faster one captures the slower within about six seconds and the run
  // goes monomorphic. The Lab shows the rhythm itself, so it runs on; whether
  // a real one stops on its own, or degenerates, belongs to the simulator.
  const TDP_SITES = 24;      // places the source travels between, right round
  const TDP_RATE = 185;      // how often it fires, a minute
  // Polymorphic VT: the ischaemic kind. A wave circles the sick muscle and
  // breaks out at a different place each time round, so the heart's vector
  // jumps about and the complexes change shape from beat to beat, without the
  // steady twist of torsades and on a heart whose QT is normal.
  const PVT_SITES = 12;
  const PVT_RATE = 210;      // how often the circling wave breaks out, a minute
  // VF's sick muscle is slowed to the speed its wavelets were tuned at
  // (0.045/0.018), so they keep their size at the muscle speed above
  const VF_SLOW = 1;
  // places to start a wave again if VF dies out (see the vfwatch kick)
  const VF_SEEDS = [[1.5, -1.0, 1.2], [-0.5, -2.0, -1.0], [0.5, 0.5, -1.5], [-1.8, -0.5, 1.0], [2.0, 0.5, -0.5]];
  const RVS_PK = 0.3, RVOT_PK = -0.4;
  const PK_SPACING = 0.6;          // cm between Purkinje fibre ends
  const PK_SP_APEX = 0.25;         // cm between fibre ends over the apex
  const PK_SP_BASE = 0.45;          // cm between them near the base
  const PK_SCATTER = 0.08;         // how much the apex-first order is jumbled
  const PK_CROSS = 0.6;            // share of touching branches that are linked (making a mesh)
  // His bundle about 1.5 m/s, left bundle and fascicles 4 m/s, right bundle 2.5 m/s
  const CV_HIS = 0.15, CV_BB = 0.4, CV_RB = 0.25;
  // Atrial pathways: bands of well-aligned atrial muscle that conduct faster
  // than the rest of the wall. Bachmann's bundle about 1.7 m/s, the internodal
  // tracts about 1.4 m/s (ordinary atrial muscle about 1 m/s). They touch the
  // muscle all along their length.
  const CV_BACH = 0.17, CV_INT = 0.14, TRACT_JUNCTION = 2;
  const CABLE_STEP = 0.25;         // cm between nodes along the His bundle and bundle branches
  const PK_TOP = 0.05;             // Purkinje covers the inner wall below this fraction from base to apex
  // Atrial walls are about 2 mm thick (1.8 mm in the CT heart), thinner than
  // the 5 mm voxel shell built here, so their currents are scaled down.
  const ATRIAL_WALL_FRACTION = 0.36;

  // node kinds
  const K_ATR = 0, K_VEN = 1, K_PK = 2, K_AVN = 3, K_HIS = 4, K_IT = 5;
  // Action potential duration with restitution: APD = max * (1 - a * exp(-DI / tau)).
  // margin: a cell can fire again once it is this far past the midpoint of
  // repolarisation (about three quarters recovered).
  const KIND = [
    { apd: 215, a: 0.2, tau: 100, margin: 9, cvR: 0.6, cvTau: 40 },   // atrial muscle
    { apd: 310, a: 0.45, tau: 300, margin: 14, cvR: 0.6, cvTau: 50 }, // ventricular muscle
    { apd: 340, a: 0.8, tau: 300, margin: 10, cvR: 0.3, cvTau: 40 },  // Purkinje
    { apd: 250, a: 0.25, tau: 150, margin: 0, cvR: 0, cvTau: 1 },     // AV node (decremental, see below)
    { apd: 280, a: 0.5, tau: 150, margin: 10, cvR: 0.2, cvTau: 40 },  // His and bundle branches
    { apd: 225, a: 0.2, tau: 100, margin: 9, cvR: 0.5, cvTau: 40 },   // atrial tracts (Bachmann's bundle, internodal tracts)
  ];
  // Shape of the membrane voltage edges (ms): upstroke and repolarisation.
  // The upstroke is widened to about the time a wave takes to cross one
  // voxel, so the wave front moves smoothly instead of in 2 mm jumps.
  const UP_S = 1.8, DOWN_TAU = [20, 22, 22, 22, 22, 20];
  const PLATEAU_DROP = 0.3;       // ventricular plateau sags by this much before phase 3
  const NOTCH_DIP = 12;           // ms the top of the action potential takes to dip (phase 1)
  const NOTCH_RISE = 26;          // and to come back up to the plateau (the dome)
  const FIN_DELAY = 60;            // recovery time is settled this long after firing
  const SMOOTH_SIGMA = 0.3;        // cm, electrotonic smoothing of recovery times
  const LAG = 170;                 // the ECG is output this many ms behind the simulation
  // Electrotonic coupling during the plateau: cells reached late in a wave are
  // held by already-recovering neighbours and recover sooner relative to their
  // own activation (activation-recovery intervals fall by about half a ms for
  // each ms of later activation in human hearts). Applied per ventricular wave.
  const ET_K = 0.45, ET_MAX = 90;

  function heartCoords(p) { return { s: dot(p, AX), u: dot(p, RV), w: dot(p, QV) }; }
  const inEll = (s, r, a, b) => (s * s) / (a * a) + (r * r) / (b * b) <= 1;
  const inEll3 = (s, u, w, a, bu, bw) => (s * s) / (a * a) + (u * u) / (bu * bu) + (w * w) / (bw * bw) <= 1;

  // Each atrium reaches down to its own valve ring. The tricuspid ring sits
  // about a centimetre more apical than the mitral, so the floor of the right
  // atrium, which is where the cavotricuspid isthmus runs, lies below the
  // plane the mitral valve sets. One flat cut for both took that floor away.
  // A thin fibrous gap still separates each atrium from the muscle below it.
  const AV_GAP = 0.35;
  const LA_BASE = S_BASE - AV_GAP;
  const RA_BASE = dot(LM.TV, AX) - AV_GAP;
  function atria(p, s) {
    const ra = s < RA_BASE, la = s < LA_BASE;
    if ((ra && inBlob(p, RA_C, RA_AX, ATR_WALL)) || (la && inBlob(p, LA_C, LA_AX, ATR_WALL))) return 5;
    if ((ra && inBlob(p, RA_C, RA_AX, 0)) || (la && inBlob(p, LA_C, LA_AX, 0))) return 1;
    return 0;
  }

  function classify(p) {
    const { s, u, w } = heartCoords(p);
    const r = Math.sqrt(u * u + w * w);
    const lvOut = inEll(s, r, LV_OUT.a, LV_OUT.b), lvCav = inEll(s, r, LV_CAV.a, LV_CAV.b);
    const rs = s - RV_S, ru = u - RV_C;
    const rvOut = inEll3(rs, ru, w, RV_OUT.a, RV_OUT.bu, RV_OUT.bw);
    const rvCav = inEll3(rs, ru, w, RV_CAV.a, RV_CAV.bu, RV_CAV.bw);
    const ot = segT(p, RVOT_A, RVOT_B), od = ot < 0.999 ? segD(p, RVOT_A, RVOT_B) : 1e9;
    if (s >= S_BASE) {
      if (lvCav) return 3;                        // LV blood
      if (lvOut) return 2;                        // LV muscle (incl. septum)
      if (rvCav || od <= RVOT_R - RVOT_WALL) return 4;   // RV blood
      if (rvOut || od <= RVOT_R) return 2;        // RV muscle
      // below the mitral plane there can still be right atrium, since its own
      // ring sits lower
      return atria(p, s);
    }
    if (od <= RVOT_R - RVOT_WALL) return 4;       // outflow tract above the valve plane
    if (od <= RVOT_R) return 2;
    return atria(p, s);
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
  Heap.prototype.peek = function () { return this.k.length ? this.k[0] : Infinity; };

  // shortest-path distance (cm) over a node set, from seeds, used for build-time maps
  function graphDist(N, adj, isSeed, allowed) {
    const d = new Float64Array(N).fill(Infinity); const h = new Heap();
    for (let t = 0; t < N; t++) if (allowed(t) && isSeed(t)) { d[t] = 0; h.push(0, t); }
    while (h.size()) {
      const t = h.pop(); const dt = h.lastKey; if (dt > d[t]) continue;
      const L = adj[t];
      for (let q = 0; q < L.length; q += 2) { const m = L[q]; if (!allowed(m)) continue; const nd = dt + L[q + 1]; if (nd < d[m]) { d[m] = nd; h.push(nd, m); } }
    }
    return d;
  }

  // ------------------------------------------------------------ build heart
  function buildAnatomy() {
    // grid box around the heart (cm; corners on multiples of the voxel size)
    const lo = [-11, -5.75, -5.25], nn = [68, 63, 57];
    const idx = (i, j, k) => (i * nn[1] + j) * nn[2] + k;
    const inside = (i, j, k) => i >= 0 && j >= 0 && k >= 0 && i < nn[0] && j < nn[1] && k < nn[2];
    const at = (i, j, k) => [+(lo[0] + i * H).toFixed(2), +(lo[1] + j * H).toFixed(2), +(lo[2] + k * H).toFixed(2)];
    const label = new Uint8Array(nn[0] * nn[1] * nn[2]);
    for (let i = 0; i < nn[0]; i++) for (let j = 0; j < nn[1]; j++) for (let k = 0; k < nn[2]; k++) {
      label[idx(i, j, k)] = classify(at(i, j, k));
    }
    const map = new Int32Array(label.length).fill(-1);
    const pos = [], comp = [], gi = [];
    for (let i = 0; i < nn[0]; i++) for (let j = 0; j < nn[1]; j++) for (let k = 0; k < nn[2]; k++) {
      const L = label[idx(i, j, k)];
      if (L === 1 || L === 2) { map[idx(i, j, k)] = pos.length; pos.push(at(i, j, k)); comp.push(L); gi.push([i, j, k]); }
    }
    // the box must hold the whole heart with a free layer all round
    for (const [i, j, k] of gi) if (i < 1 || j < 1 || k < 1 || i > nn[0] - 2 || j > nn[1] - 2 || k > nn[2] - 2) throw new Error('heart touches the edge of the grid');
    const N = pos.length;                          // muscle voxels: nodes 0 .. N-1
    const nb = new Array(N), faceNb = new Array(N);
    const lvEndo = new Uint8Array(N), rvEndo = new Uint8Array(N), epi = new Uint8Array(N);
    for (let t = 0; t < N; t++) {
      const [i, j, k] = gi[t]; const list = [], faces = [];
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) {
        if (!di && !dj && !dk) continue;
        const ii = i + di, jj = j + dj, kk = k + dk;
        if (!inside(ii, jj, kk)) continue;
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
    const S = new Float32Array(N), Ux = new Float32Array(N), Wx = new Float32Array(N);
    for (let t = 0; t < N; t++) { const h = heartCoords(pos[t]); S[t] = h.s; Ux[t] = h.u; Wx[t] = h.w; }
    let sApex = -1e9; for (let t = 0; t < N; t++) if (comp[t] === 2) sApex = Math.max(sApex, S[t]);
    const sN = new Float32Array(N);                // 0 at the base .. 1 at the apex
    for (let t = 0; t < N; t++) sN[t] = (S[t] - S_BASE) / (sApex - S_BASE);
    // transmural position, 0 = inner wall, 1 = outer wall
    const isV = t => comp[t] === 2;
    const dEndo = graphDist(N, nb, t => lvEndo[t] || rvEndo[t], isV);
    const dEpi = graphDist(N, nb, t => epi[t], isV);
    const tf = new Float32Array(N);
    for (let t = 0; t < N; t++) { const a = dEndo[t], b = dEpi[t]; tf[t] = (isFinite(a) && isFinite(b) && a + b > 0) ? a / (a + b) : 0.5; }
    // RV septal surface: RV inner wall that lies inside the LV's outer shell
    const rvSeptal = new Uint8Array(N);
    for (let t = 0; t < N; t++) if (rvEndo[t]) { const r = Math.sqrt(Ux[t] * Ux[t] + Wx[t] * Wx[t]); if (inEll(S[t], r, LV_OUT.a, LV_OUT.b + 0.2)) rvSeptal[t] = 1; }
    const isRV = new Uint8Array(N);                // right ventricular free wall
    for (let t = 0; t < N; t++) if (comp[t] === 2 && Ux[t] > LV_OUT.b + 0.1) isRV[t] = 1;

    // ---- landmarks
    const nearest = (pt, pred) => { let best = -1, bd = 1e9; for (let t = 0; t < N; t++) { if (!pred(t)) continue; const d = len(sub(pos[t], pt)); if (d < bd) { bd = d; best = t; } } return best; };
    const isRAt = t => comp[t] === 1 && inBlob(pos[t], RA_C, RA_AX, 0) && !inBlob(pos[t], LA_C, LA_AX, 0);
    // sinus node: where the superior vena cava joins the right atrium
    const sa = nearest(LM.SVC, isRAt);
    // AV node: low in the atrial septum, at the apex of the triangle of Koch,
    // between the tricuspid and mitral rings
    const avPt = add(LM.TV, mul(sub(LM.MV, LM.TV), 0.3));
    const avVox = nearest(avPt, t => comp[t] === 1);
    // atrial site of the slow pathway: 1.2 cm from the AV node towards the
    // inferior vena cava, by the coronary sinus
    const spVox = nearest(add(avPt, mul(norm(sub(LM.IVC, avPt)), 1.2)), t => comp[t] === 1);
    // a pulmonary vein sleeve site, left upper vein (drives AF)
    const pvVox = nearest(LM.LSPV, t => comp[t] === 1 && !isRAt(t));
    // flutter exit: the isthmus between the inferior vena cava and the tricuspid ring
    const ctiVox = nearest(mul(add(LM.TV, LM.IVC), 0.5), isRAt);

    // ---- Purkinje network, bundle branches and His bundle, laid out along
    // the anatomy. Each is a chain of nodes a quarter of a centimetre apart,
    // insulated from the muscle until the Purkinje fibres join it.
    const sAt = f => S_BASE + f * (sApex - S_BASE);     // level, as a fraction from base to apex
    const ps = (s, u, w) => add(add(mul(AX, s), mul(RV, u)), mul(QV, w));
    // a point in the septum at level s and position w along it; side 0 is the
    // left ventricular surface, 1 the right, 0.5 the middle
    const sp = (s, w, side) => {
      const rc = LV_CAV.b * Math.sqrt(Math.max(0, 1 - (s * s) / (LV_CAV.a * LV_CAV.a)));
      const ro = LV_OUT.b * Math.sqrt(Math.max(0, 1 - (s * s) / (LV_OUT.a * LV_OUT.a)));
      const r = rc + side * (ro - rc);
      return ps(s, Math.sqrt(Math.max(0, r * r - w * w)), w);
    };
    // shortest route between control points over the cells allowed (so a
    // branch follows the inner surface of the wall)
    const route = (ctrl, ok) => {
      const snap = ctrl.map(p => nearest(p, ok));
      let path = [snap[0]];
      for (let k = 1; k < snap.length; k++) {
        const a = snap[k - 1], b = snap[k];
        const dist = new Map([[a, 0]]), prev = new Map(), h = new Heap(); h.push(0, a);
        while (h.size()) {
          const t = h.pop(), dt = h.lastKey; if (dt > dist.get(t)) continue; if (t === b) break;
          const L = nb[t];
          for (let q = 0; q < L.length; q += 2) {
            const m = L[q]; if (!ok(m)) continue;
            const nd = dt + L[q + 1]; if (nd < (dist.has(m) ? dist.get(m) : Infinity)) { dist.set(m, nd); prev.set(m, t); h.push(nd, m); }
          }
        }
        const seg = []; for (let t = b; t !== a && t !== undefined; t = prev.get(t)) seg.push(t);
        path = path.concat(seg.reverse());
      }
      return path.map(t => pos[t]);
    };
    // smooth a polyline and resample it every `step` cm (the ends stay put)
    const resample = (pts, step) => {
      let sm = pts;
      for (let it = 0; it < 3; it++) sm = sm.map((p, k) => (k === 0 || k === sm.length - 1) ? p : mul(add(add(sm[k - 1], sm[k + 1]), mul(p, 2)), 0.25));
      const cum = [0]; for (let k = 1; k < sm.length; k++) cum.push(cum[k - 1] + len(sub(sm[k], sm[k - 1])));
      const L = cum[cum.length - 1], n = Math.max(1, Math.round(L / step)), out = [];
      for (let j = 0, k = 1; j <= n; j++) {
        const d = L * j / n; while (k < sm.length - 1 && cum[k] < d) k++;
        const f = cum[k] > cum[k - 1] ? (d - cum[k - 1]) / (cum[k] - cum[k - 1]) : 0;
        out.push(add(sm[k - 1], mul(sub(sm[k], sm[k - 1]), Math.max(0, Math.min(1, f)))));
      }
      return out;
    };
    const line = (a, b) => [a, b];

    // His bundle: from the AV node through the fibrous ring and along the
    // crest of the muscular septum, under the membranous septum, to where it
    // divides below the aortic valve
    const hisPts = resample([pos[avVox], sp(S_BASE + 0.2, 1.0, 0.6), sp(S_BASE + 0.35, 0.3, 0.55), sp(S_BASE + 0.45, -0.4, 0.5)], CABLE_STEP);
    const bif = hisPts[hisPts.length - 1];
    // Left bundle: comes out on the left side of the septum just below the
    // aortic valve as a broad band, then fans into septal fibres and the
    // anterior and posterior fascicles, which run to the bases of the two
    // papillary muscles
    const lvOK = t => lvEndo[t];
    const lbTrunk = resample([bif].concat(route([sp(S_BASE + 0.6, -0.4, 0), sp(S_BASE + 1.3, -0.1, 0)], lvOK)), CABLE_STEP);
    const fan = lbTrunk[lbTrunk.length - 1];
    const pmAnt = ps(sAt(0.55), -0.7 * LV_CAV.b, -0.72 * LV_CAV.b);   // anterolateral papillary muscle
    const pmPost = ps(sAt(0.55), 0.3 * LV_CAV.b, 0.95 * LV_CAV.b);    // posteromedial papillary muscle
    const lbSeptPts = resample([fan].concat(route([fan, sp(sAt(0.45), 0.2, 0)], lvOK)), CABLE_STEP);
    const lbAntPts = resample([fan].concat(route([fan, pmAnt], lvOK)), CABLE_STEP);
    const lbPostPts = resample([fan].concat(route([fan, pmPost], lvOK)), CABLE_STEP);
    // Right bundle: a thin cord down the right side of the septum with no
    // branches, then across the cavity in the moderator band to the base of
    // the anterior papillary muscle on the free wall
    const rbPts = resample([bif].concat(route([sp(S_BASE + 0.6, -0.3, 1), sp(sAt(0.55), -0.5, 1)], t => rvSeptal[t])), CABLE_STEP);
    const modA = rbPts[rbPts.length - 1];
    const modBv = nearest(ps(sAt(0.6), RV_C + RV_CAV.bu, -0.8), t => rvEndo[t] && !rvSeptal[t]);
    const modPts = resample(line(modA, pos[modBv]), CABLE_STEP);

    // Atrial pathways, all starting at the sinus node and running over the
    // atrial wall. Bachmann's bundle crosses the top of the front of the
    // interatrial groove to the left atrium, ending by its appendage. The
    // anterior internodal tract leaves it at the groove and runs down the
    // front of the septum to the AV node; the middle tract passes behind the
    // superior vena cava and down the septum; the posterior tract follows the
    // crista terminalis down the side of the right atrium, past the inferior
    // vena cava and the coronary sinus, to the AV node.
    const atrOK = t => comp[t] === 1;
    const iasTop = [-6.0, 5.2, -0.6];
    const bachPts = resample(route([pos[sa], iasTop, LM.LAA], atrOK), CABLE_STEP);
    let bachK = 0; bachPts.forEach((p, k) => { if (len(sub(p, iasTop)) < len(sub(bachPts[bachK], iasTop))) bachK = k; });
    const antPts = resample([bachPts[bachK]].concat(route([bachPts[bachK], [-5.6, 3.2, -0.6], pos[avVox]], atrOK).slice(1)), CABLE_STEP);
    const midPts = resample(route([pos[sa], [-7.6, 5.0, -1.2], [-6.5, 4.0, -1.5], [-5.8, 2.2, -1.2], pos[avVox]], atrOK), CABLE_STEP);
    const postPts = resample(route([pos[sa], [-9.4, 3.0, -0.6], [-9.0, 0.5, -0.4], [-8.4, -1.0, 0.2], pos[spVox], pos[avVox]], atrOK), CABLE_STEP);

    // Purkinje fibres: a branching network under the inner surface of both
    // ventricles, grown out from the ends of the bundle branches. It spares
    // the base and the upper right side of the septum.
    const pkCand = new Uint8Array(N);
    for (let t = 0; t < N; t++) {
      if (sN[t] < PK_TOP && !(rvEndo[t] && sN[t] >= RVOT_PK)) continue;
      if (lvEndo[t] || (rvEndo[t] && (!rvSeptal[t] || sN[t] > RVS_PK))) pkCand[t] = 1;
    }
    // Each bundle branch seeds its network inside its own ventricle. The
    // nearest candidate to the end of the right bundle lies on the left side
    // of the septum, which wired the right bundle straight into the left
    // ventricle's fibres: a left bundle branch block still delivered a fast
    // wave to the left ventricle from the right.
    const gid = t => { const g = gi[t]; return idx(g[0], g[1], g[2]); };
    const candOf = (p, rv) => nearest(p, t => pkCand[t] && !!isRV[t] === rv);
    const pkRoots = [[lbSeptPts, false], [lbAntPts, false], [lbPostPts, false],
      [rbPts, true], [modPts, true]].map(([c, rv]) => candOf(c[c.length - 1], rv));
    // branches take the shortest route over a slightly uneven surface, so they wander
    const pkPar = new Int32Array(N).fill(-1), pkD = new Float64Array(N).fill(Infinity);
    { const h = new Heap(); pkRoots.forEach(r => { pkD[r] = 0; h.push(0, r); });
      while (h.size()) {
        const t = h.pop(), dt = h.lastKey; if (dt > pkD[t]) continue;
        const L = nb[t];
        for (let q = 0; q < L.length; q += 2) {
          const m = L[q]; if (!pkCand[m]) continue;
          const nd = dt + L[q + 1] * (0.6 + 0.8 * hash01(Math.min(gid(t), gid(m)) * 7919 + Math.max(gid(t), gid(m))));
          if (nd < pkD[m]) { pkD[m] = nd; pkPar[m] = t; h.push(nd, m); }
        }
      } }
    // Fibre ends follow the real network rather than falling where they may:
    // the junctions between Purkinje fibres and muscle are densest over the
    // apex and the lower septum and thin out toward the base, which is why in
    // a real heart the septum and apex go first and the base last
    // (Durrer 1970, Circulation 41:899). So ends are laid down from the apex
    // upward, closer together low down and further apart near the base, with
    // a little scatter so the pattern is not a regular grid. Everything here
    // is keyed to a cell's own place between base and apex and to its grid
    // square, so adding cells elsewhere in the heart cannot redraw the tree.
    const order = []; for (let t = 0; t < N; t++) if (pkCand[t] && isFinite(pkD[t])) order.push(t);
    const pkRank = t => (1 - sN[t]) + PK_SCATTER * hash01(gid(t) * 31 + 9);
    order.sort((a, b) => pkRank(a) - pkRank(b));
    const ends = [];
    for (const t of order) {
      const p = pos[t], sp = PK_SP_APEX + (PK_SP_BASE - PK_SP_APEX) * (1 - sN[t]);
      if (ends.every(e => len(sub(pos[e], p)) >= sp)) ends.push(t);
    }
    const inTree = new Uint8Array(N), isEnd = new Uint8Array(N);
    for (const e of ends) { isEnd[e] = 1; for (let t = e; t >= 0 && !inTree[t]; t = pkPar[t]) inTree[t] = 1; }
    pkRoots.forEach(r => { inTree[r] = 1; });
    const pkOf = new Int32Array(N).fill(-1); const pkVox = [];
    for (let t = 0; t < N; t++) if (inTree[t]) { pkOf[t] = N + pkVox.length; pkVox.push(t); }
    // how many cells each muscle voxel lies from the nearest fibre. A focus
    // sitting on or beside a fibre hands its beat straight to the network.
    const pkHops = new Int16Array(N).fill(-1);
    { const q = pkVox.slice(); q.forEach(t => { pkHops[t] = 0; });
      for (let h = 0; h < q.length; h++) {
        const t = q[h], L = nb[t];
        for (let k = 0; k < L.length; k += 2) {
          const m = L[k];
          if (comp[m] !== comp[t] || pkHops[m] >= 0) continue;
          pkHops[m] = pkHops[t] + 1; q.push(m);
        }
      } }
    const NPK = pkVox.length;
    // network links: each branch to its parent, plus some cross links where
    // neighbouring branches touch, which turns the tree into a mesh
    // The left and right networks are separate below the His bundle. Where
    // the septum is thin the two inner surfaces are a voxel apart and the
    // mesh would otherwise bridge them.
    const pkEdges = [];
    const sameSide = (a, b) => !!isRV[a] === !!isRV[b];
    for (const t of pkVox) {
      if (pkPar[t] >= 0 && sameSide(t, pkPar[t])) pkEdges.push(pkOf[t], pkOf[pkPar[t]], len(sub(pos[t], pos[pkPar[t]])));
      const L = nb[t];
      for (let q = 0; q < L.length; q += 2) {
        const m = L[q]; if (m <= t || !inTree[m] || pkPar[t] === m || pkPar[m] === t) continue;
        if (!sameSide(t, m)) continue;
        if (hash01(gid(t) * 104729 + gid(m)) < PK_CROSS) pkEdges.push(pkOf[t], pkOf[m], L[q + 1]);
      }
    }
    // Dropping those links leaves a stretch of fibres with no way back to its
    // own bundle, where the branch that fed it had looped through the other
    // ventricle. The pieces sit about half a centimetre apart, so each is
    // joined to its nearest neighbour on its own side, shortest first: the
    // branch runs round the apex instead of across the septum. Nothing is
    // joined across a gap longer than a fibre would be.
    {
      const MAX_JOIN = 0.9;                                  // cm
      const up = new Int32Array(NPK); for (let i = 0; i < NPK; i++) up[i] = i;
      const find = i => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
      for (let k = 0; k < pkEdges.length; k += 3) { const a = find(pkEdges[k] - N), b = find(pkEdges[k + 1] - N); if (a !== b) up[a] = b; }
      const cand = [];
      for (let a = 0; a < NPK; a++) {
        const pa = pos[pkVox[a]], ra = !!isRV[pkVox[a]];
        for (let b = a + 1; b < NPK; b++) {
          if (!!isRV[pkVox[b]] !== ra) continue;
          const pb = pos[pkVox[b]];
          const dx = pa[0] - pb[0]; if (dx > MAX_JOIN || dx < -MAX_JOIN) continue;
          const dy = pa[1] - pb[1]; if (dy > MAX_JOIN || dy < -MAX_JOIN) continue;
          const dz = pa[2] - pb[2]; if (dz > MAX_JOIN || dz < -MAX_JOIN) continue;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d <= MAX_JOIN) cand.push([d, a, b]);
        }
      }
      cand.sort((x, y) => x[0] - y[0]);
      for (const [d, a, b] of cand) { const ra = find(a), rb = find(b); if (ra === rb) continue; up[ra] = rb; pkEdges.push(N + a, N + b, d); }
    }
    // special nodes after the Purkinje nodes
    let next = N + NPK;
    const AVN = [next, next + 1, next + 2]; next += 3;          // AV node, fast route (3 nodes in series)
    const SP = [next, next + 1]; next += 2;                       // slow pathway (only in dual-pathway hearts)
    const chain = pts => { const ids = pts.map(() => next++); return { ids, pts }; };
    const hisC = chain(hisPts);
    const HIS = hisC.ids[hisC.ids.length - 1];                    // where the His bundle divides
    // the other chains start at the node they branch from
    const sub1 = (pts, from) => { const c = chain(pts.slice(1)); return { ids: [from].concat(c.ids), pts }; };
    const lbTC = sub1(lbTrunk, HIS), fanId = lbTC.ids[lbTC.ids.length - 1];
    const lbSC = sub1(lbSeptPts, fanId), lbAC = sub1(lbAntPts, fanId), lbPC = sub1(lbPostPts, fanId);
    const rbC = sub1(rbPts, HIS), modC = sub1(modPts, rbC.ids[rbC.ids.length - 1]);
    const LB = lbTC.ids[1], RB = rbC.ids[1];
    const bachC = chain(bachPts), antC = { ids: [bachC.ids[bachK]].concat(chain(antPts.slice(1)).ids), pts: antPts };
    const midC = chain(midPts), postC = chain(postPts);
    const tracts = { bach: bachC, ant: antC, mid: midC, post: postC };
    const M = next;
    const kind = new Uint8Array(M);
    for (let t = 0; t < N; t++) kind[t] = comp[t] === 1 ? K_ATR : K_VEN;
    for (let q = 0; q < NPK; q++) kind[N + q] = K_PK;
    AVN.concat(SP).forEach(v => { kind[v] = K_AVN; });
    for (let v = SP[1] + 1; v < M; v++) kind[v] = K_HIS;
    Object.values(tracts).forEach(c => c.ids.forEach(v => { kind[v] = K_IT; }));
    const cables = { his: hisC, lb: lbTC, lbSept: lbSC, lbAnt: lbAC, lbPost: lbPC, rb: rbC, mod: modC };
    // positions of the cable nodes (for drawing)
    const nodePos = new Map();
    Object.values(cables).forEach(c => c.ids.forEach((id, k) => { if (!nodePos.has(id)) nodePos.set(id, c.pts[k]); }));
    const conduction = {
      sa, avPt: pos[avVox], spPt: pos[spVox], hisPt: bif,
      cables: Object.fromEntries(Object.entries(cables).map(([k, c]) => [k, { ids: c.ids, pts: c.pts }])),
      tracts: Object.fromEntries(Object.entries(tracts).map(([k, c]) => [k, { ids: c.ids, pts: c.pts }])),
      pkEdges: pkEdges.filter((x, k) => k % 3 !== 2), pkEnds: ends.map(t => pkOf[t]),
      delays: { av: 70 },
    };

    // ---- fibre direction of each ventricular cell (unit vector)
    const fib = new Float32Array(3 * N);
    // Muscle fibres wrap round the wall: they lie in the plane of the wall and
    // turn from one layer to the next, so a wave crossing the wall always goes
    // the slow way, across them. Taking the wall's own direction as the way
    // the transmural fraction tf increases gives that plane everywhere,
    // including at the apex and over the septum, where a direction measured
    // from the long axis instead points partly through the wall. This is the
    // rule-based approach of Bayer et al. 2012 (Ann Biomed Eng 40:2243).
    // Where the wall is a plain cylinder this comes to exactly the same basis
    // as before.
    const wallDir = t => {
      const g = [0, 0, 0];
      for (let a = 0; a < 3; a++) for (const st of [-1, 1]) {
        const q = gi[t].slice(); q[a] += st;
        const gg = idx(q[0], q[1], q[2]);
        const m = (gg >= 0 && gg < map.length) ? map[gg] : -1;
        if (m < 0 || comp[m] !== 2) continue;
        g[a] += st * (tf[m] - tf[t]);
      }
      return len(g) > 1e-4 ? norm(g) : null;
    };
    for (let t = 0; t < N; t++) {
      if (comp[t] !== 2) continue;
      const r = sub(pos[t], mul(AX, S[t])); const rl = len(r);
      const rad = rl > 1e-6 ? mul(r, 1 / rl) : QV;
      const nrm = wallDir(t) || rad;
      let circ = cross(AX, nrm);
      let lng;
      if (len(circ) > 1e-3) {
        circ = norm(circ);
        lng = norm(sub(AX, mul(nrm, dot(AX, nrm))));
      } else {                       // right at the apex the wall faces along the axis
        circ = norm(cross(nrm, rad));
        lng = norm(cross(circ, nrm));
      }
      const al = (HELIX_ENDO - HELIX_SPAN * tf[t]) * Math.PI / 180;
      let f = add(mul(circ, Math.cos(al)), mul(lng, Math.sin(al)));
      // in the outflow tract above the valve plane the fibres run along the funnel
      if (S[t] < S_BASE + 0.3 && segT(pos[t], RVOT_A, RVOT_B) < 0.999 && segD(pos[t], RVOT_A, RVOT_B) <= RVOT_R + 0.1) f = norm(sub(RVOT_B, RVOT_A));
      fib[3 * t] = f[0]; fib[3 * t + 1] = f[1]; fib[3 * t + 2] = f[2];
    }

    // The crista terminalis runs down the side of the right atrium from the
    // superior to the inferior vena cava, and the eustachian ridge closes the
    // floor between the inferior vena cava and the coronary sinus. Both are
    // thick bundles: a wave runs along them easily and hardly crosses them,
    // which is what pens a circling wave into the long way round the
    // tricuspid ring instead of letting it cut across.
    const ridgeTan = new Array(N).fill(null);
    {
      const lines = [
        resample(route([LM.SVC, [-9.4, 3.0, -0.6], [-9.0, 0.5, -0.4], LM.IVC], isRAt), 0.3),
        resample(route([LM.IVC, pos[spVox]], isRAt), 0.3),
      ];
      for (let t = 0; t < N; t++) {
        if (comp[t] !== 1) continue;
        let best = 1e9, bl = null, bk = 0;
        for (const line of lines) for (let k = 0; k < line.length; k++) {
          const dd = len(sub(pos[t], line[k]));
          if (dd < best) { best = dd; bl = line; bk = k; }
        }
        if (best <= RIDGE_R) ridgeTan[t] = norm(sub(bl[Math.min(bk + 1, bl.length - 1)], bl[Math.max(bk - 1, 0)]));
      }
    }

    // ---- edges (adjacency lists: [to, baseDelayMs, flags])
    const adj = Array.from({ length: M }, () => []);
    const link = (a, b, d, f) => { adj[a].push(b, d, f || 0); };
    // Ventricular muscle conducts faster along the fibres than across them:
    // a step's delay depends on its angle to the fibre (mean of both cells).
    for (let t = 0; t < N; t++) {
      const L = nb[t];
      if (comp[t] === 1) {
        for (let q = 0; q < L.length; q += 2) {
          const m = L[q]; const d = L[q + 1] / CV_ATRIA;
          // steps that cross the crista or the eustachian ridge are marked:
          // they carry a wave normally when the tissue has had time to recover
          // and fail when beats come fast, as these ridges do in life
          let cross = 0;
          const ta = ridgeTan[t] || ridgeTan[m];
          if (ta) {
            const dx = pos[m][0] - pos[t][0], dy = pos[m][1] - pos[t][1], dz = pos[m][2] - pos[t][2];
            const ln = Math.hypot(dx, dy, dz) || 1;
            if (Math.abs((dx * ta[0] + dy * ta[1] + dz * ta[2]) / ln) < 0.5) cross = 4;
          }
          link(t, m, d, cross);
        }
        continue;
      }
      const p = pos[t];
      for (let q = 0; q < L.length; q += 2) {
        const m = L[q], d = L[q + 1];
        let fx = fib[3 * m], fy = fib[3 * m + 1], fz = fib[3 * m + 2];
        if (fx * fib[3 * t] + fy * fib[3 * t + 1] + fz * fib[3 * t + 2] < 0) { fx = -fx; fy = -fy; fz = -fz; }
        fx += fib[3 * t]; fy += fib[3 * t + 1]; fz += fib[3 * t + 2];
        const fl = Math.hypot(fx, fy, fz) || 1;
        const c = ((pos[m][0] - p[0]) * fx + (pos[m][1] - p[1]) * fy + (pos[m][2] - p[2]) * fz) / (d * fl);
        const c2 = c * c;
        link(t, m, d * Math.sqrt(c2 / (CV_LONG * CV_LONG) + (1 - c2) / (CV_TRANS * CV_TRANS)));
      }
    }
    // Purkinje network: fast links along the branches
    for (let k = 0; k < pkEdges.length; k += 3) { const a = pkEdges[k], b = pkEdges[k + 1], d = pkEdges[k + 2] / CV_PK; link(a, b, d); link(b, a, d); }
    for (let q = 0; q < NPK; q++) {
      const t = pkVox[q], a = N + q;
      // junctions with the muscle: at every fibre end and at some sites along
      // the branches. The other way is much harder, because a sheet of muscle
      // has to charge a thin fibre, so only the ends can be driven, only some
      // of them, and slowly.
      if (isEnd[t] || hash01(gid(t) * 7 + 1) < PMJ_FRACTION) {
        link(a, t, PMJ_DELAY, 1);
        if (isEnd[t] && hash01(gid(t) * 13 + 5) < PMJ_RETRO_FRACTION) link(t, a, PMJ_RETRO_DELAY, 2);
      }
    }
    // AV junction: atria -> AV node (3 in series) -> His; slow pathway in parallel
    // (flag 3 marks conduction back up towards the atria)
    link(avVox, AVN[0], 4); link(AVN[0], avVox, 4, 3);
    link(AVN[0], AVN[1], 24); link(AVN[1], AVN[0], 24, 3);
    link(AVN[1], AVN[2], 24); link(AVN[2], AVN[1], 24, 3);
    link(AVN[2], hisC.ids[0], 4); link(hisC.ids[0], AVN[2], 4, 3);
    link(spVox, SP[0], 4); link(SP[0], spVox, 4, 3);
    link(SP[0], SP[1], 150); link(SP[1], SP[0], 150, 3);
    link(SP[1], AVN[2], 60); link(AVN[2], SP[1], 60, 3);
    // His bundle and bundle branches: delay from the length of each step
    const cvOf = { his: CV_HIS, lb: CV_BB, lbSept: CV_BB, lbAnt: CV_BB, lbPost: CV_BB, rb: CV_RB, mod: CV_RB };
    for (const [k, c] of Object.entries(cables)) for (let j = 1; j < c.ids.length; j++) {
      const d = len(sub(c.pts[j], c.pts[j - 1])) / cvOf[k]; link(c.ids[j - 1], c.ids[j], d); link(c.ids[j], c.ids[j - 1], d);
    }
    // atrial pathways: fast along their length, joined to the muscle where
    // they start and where they end. A bundle is insulated in between, so a
    // wave crossing one is not picked up and carried along it.
    for (const [k, c] of Object.entries(tracts)) {
      const cv = k === 'bach' ? CV_BACH : CV_INT;
      for (let j = 1; j < c.ids.length; j++) { const d = len(sub(c.pts[j], c.pts[j - 1])) / cv; link(c.ids[j - 1], c.ids[j], d); link(c.ids[j], c.ids[j - 1], d); }
      for (const j of (k === 'ant' ? [c.ids.length - 1] : [0, c.ids.length - 1])) {
        const v = nearest(c.pts[j], atrOK);
        if (v >= 0 && len(sub(pos[v], c.pts[j])) < 0.45) { link(c.ids[j], v, TRACT_JUNCTION); link(v, c.ids[j], TRACT_JUNCTION); }
      }
    }
    // the ends of the fascicles and of the right bundle join the Purkinje network
    [lbSC, lbAC, lbPC, rbC, modC].forEach((c, k) => { const e = c.ids[c.ids.length - 1], r = pkOf[pkRoots[k]]; link(e, r, 1); link(r, e, 1); });
    // the left fascicles also give off branches into the network along their
    // lower half, so they fan out rather than ending at a single point
    [lbSC, lbAC, lbPC].forEach(c => {
      for (let j = Math.floor(c.ids.length / 2); j < c.ids.length - 1; j += 2) {
        const v = nearest(c.pts[j], t => inTree[t]);
        if (v >= 0 && len(sub(pos[v], c.pts[j])) < 0.5) { link(c.ids[j], pkOf[v], 1); link(pkOf[v], c.ids[j], 1); }
      }
    });

    // CSR form for speed
    const eStart = new Int32Array(M + 1); let ne = 0;
    for (let a = 0; a < M; a++) { eStart[a] = ne; ne += adj[a].length / 3; }
    eStart[M] = ne;
    const eTo = new Int32Array(ne), eDel = new Float32Array(ne), eFlag = new Uint8Array(ne);
    for (let a = 0, e = 0; a < M; a++) { const L = adj[a]; for (let q = 0; q < L.length; q += 3, e++) { eTo[e] = L[q]; eDel[e] = L[q + 1]; eFlag[e] = L[q + 2]; } }

    // ---- smoothing stencil (offsets within 2.5 voxels, Gaussian weights)
    const sten = [];
    for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) for (let dk = -2; dk <= 2; dk++) {
      const d2 = (di * di + dj * dj + dk * dk) * H * H; if (d2 > (2.5 * H) * (2.5 * H)) continue;
      sten.push([di, dj, dk, Math.exp(-d2 / (2 * SMOOTH_SIGMA * SMOOTH_SIGMA))]);
    }
    const smoothNb = new Array(N);
    for (let t = 0; t < N; t++) {
      const [i, j, k] = gi[t]; const L = [];
      for (const [di, dj, dk, w] of sten) {
        const ii = i + di, jj = j + dj, kk = k + dk;
        if (!inside(ii, jj, kk)) continue;
        const m = map[idx(ii, jj, kk)]; if (m >= 0 && comp[m] === comp[t]) L.push(m, w);
      }
      smoothNb[t] = L;
    }

    // atrial cells on the edge of the valve ring (next to the insulating gap)
    let sMaxA = -1e9; for (let t = 0; t < N; t++) if (comp[t] === 1) sMaxA = Math.max(sMaxA, S[t]);
    const atrialRim = []; for (let t = 0; t < N; t++) if (comp[t] === 1 && S[t] > sMaxA - 0.25) atrialRim.push(t);
    const vessels = buildVessels(pos, comp, label, lo, inside, idx);
    return { N, NPK, M, pos, comp, kind, faceNb, lvEndo, rvEndo, rvSeptal, isRV, epi, S, U: Ux, W: Wx, sN, tf, sApex, pkHops,
      sa, avVox, spVox, pvVox, ctiVox, fib, pkOf, pkVox, conduction, AVN, SP, HIS, LB, RB, eStart, eTo, eDel, eFlag, smoothNb, vessels, gi, H, atrialRim, elec: placeElectrodes(pos, comp) };
  }

  // Great vessels, for the picture only: tubes kept as surface points outside
  // the heart. kind 0 = oxygenated (aorta, pulmonary veins), 1 = deoxygenated.
  function buildVessels(pos, comp, label, lo, inside, idx) {
    const tubes = [
      // aorta: up from the aortic valve, arching back over the left atrium and down beside the spine
      { kind: 0, r: 1.35, pts: [LM.AV, [-3.8, 7.3, 0.4], [-3.0, 9.0, -2.0], [-2.4, 8.0, -4.9], [-2.4, -5.5, -5.2]] },
      // pulmonary trunk and its two branches
      { kind: 1, r: 1.2, pts: [LM.PV, [-1.9, 8.0, 0.2]] },
      { kind: 1, r: 0.85, pts: [[-1.9, 8.0, 0.2], [0.4, 8.1, -1.6], [1.6, 7.8, -2.6]] },
      { kind: 1, r: 0.85, pts: [[-1.9, 8.0, 0.2], [-4.6, 7.8, -1.6], [-8.4, 7.6, -2.2]] },
      // superior and inferior venae cavae
      { kind: 1, r: 1.0, pts: [LM.SVC, [-8.0, 10.6, -0.3]] },
      { kind: 1, r: 1.1, pts: [LM.IVC, [-7.2, -6.0, -0.2]] },
    ];
    // pulmonary veins, leaving the left atrium outwards and backwards
    for (const v of [LM.LSPV, LM.LIPV, LM.RIPV, LM.RSPV]) {
      const d = norm(add(sub(v, LA_C), [0, 0, -1.5]));
      tubes.push({ kind: 0, r: 0.6, pts: [v, add(v, mul(d, 2.0))] });
    }
    const segDist = (p, a, b) => {
      const ab = sub(b, a), ap = sub(p, a); const L2 = dot(ab, ab);
      const u = Math.max(0, Math.min(1, dot(ap, ab) / L2));
      return len(sub(p, add(a, mul(ab, u))));
    };
    const out = [], kinds = [];
    const step = 0.3;
    for (const tb of tubes) {
      for (let q = 0; q + 1 < tb.pts.length; q++) {
        const a = tb.pts[q], b = tb.pts[q + 1];
        const mn = [0, 1, 2].map(k => Math.min(a[k], b[k]) - tb.r), mx = [0, 1, 2].map(k => Math.max(a[k], b[k]) + tb.r);
        for (let x = Math.ceil(mn[0] / step) * step; x <= mx[0]; x += step)
          for (let y = Math.ceil(mn[1] / step) * step; y <= mx[1]; y += step)
            for (let z = Math.ceil(mn[2] / step) * step; z <= mx[2]; z += step) {
              const p = [x, y, z], d = segDist(p, a, b);
              if (d > tb.r || d < tb.r - step) continue;
              const i = Math.round((x - lo[0]) / H), j = Math.round((y - lo[1]) / H), k = Math.round((z - lo[2]) / H);
              if (inside(i, j, k) && label[idx(i, j, k)] !== 0) continue;
              out.push(p); kinds.push(tb.kind);
            }
      }
    }
    return { pos: out, kind: kinds };
  }

  // ------------------------------------------------------------ electrodes
  // The model has no torso, so the electrodes are placed where they sit on a
  // chest of typical adult size around this heart: the front of the chest
  // 2.5 cm in front of the heart's most forward point, the chest an ellipse
  // 30 cm wide and 22 cm deep, V4 in the midclavicular line at the level of
  // the apex, V1 and V2 one rib space higher beside the sternum, V5 and V6 at
  // V4's level in the anterior and mid axillary lines. With no boundary in
  // the model, the limb electrodes sit at an "effective" distance where the
  // limbs join the trunk.
  // ------------------------------------------------------------- patients
  // Real hearts differ, and so do the bodies around them. None of that is
  // drawn: a patient is a handful of numbers that move the electrodes
  // relative to the heart, or change the cells' own settings. The trace
  // follows from there.
  // One seed fixes the whole patient, so the same seed always gives the same
  // heart and the same ECG.
  const rnd = (seed, k) => hash01((seed | 0) * 2654435761 + (k | 0) * 40503);
  const spread0 = (seed, k, amt) => (rnd(seed, k) * 2 - 1) * amt;   // -amt .. +amt
  const spread = spread0;
  const lerp = (a, b, f) => a + (b - a) * f;
  // How a heart changes from newborn to old age. Each row is an age in years
  // with: heart size against an adult's, chest size, how fast the muscle
  // conducts, how long its action potential lasts, the right ventricle's
  // share of the muscle, and the usual resting rate.
  const AGE_ROWS = [
    //  age   heart  chest  cond   apd    rv    rate  weight (kg)
    [0, 0.30, 0.30, 1.0, 0.60, 3.1, 130, 3.5],
    [0.25, 0.36, 0.36, 1.0, 0.66, 2.5, 125, 6],
    [1, 0.44, 0.45, 1.0, 0.75, 1.8, 115, 10],
    [3, 0.54, 0.56, 0.98, 0.82, 1.35, 100, 14],
    [6, 0.64, 0.67, 0.99, 0.87, 1.18, 90, 21],
    [10, 0.74, 0.78, 1.0, 0.91, 1.08, 80, 32],
    [14, 0.88, 0.9, 1.0, 0.95, 1.03, 75, 50],
    [20, 0.98, 0.99, 1.0, 0.99, 1.0, 72, 70],
    [35, 1.0, 1.0, 1.0, 1.0, 1.0, 72, 76],
    [50, 1.02, 1.01, 0.99, 1.02, 0.99, 70, 78],
    [70, 1.05, 1.02, 0.94, 1.07, 0.97, 70, 76],
    [90, 1.06, 1.02, 0.88, 1.1, 0.95, 68, 70],
  ];
  const AGE_KEYS = ['heart', 'chest', 'cond', 'apd', 'rv', 'rate', 'wt'];
  function ageRow(years) {
    const R = AGE_ROWS, y = Math.max(0, Math.min(90, years == null ? 20 : years));
    let k = 1; while (k < R.length - 1 && R[k][0] < y) k++;
    const f = (y - R[k - 1][0]) / (R[k][0] - R[k - 1][0]);
    const o = {}; AGE_KEYS.forEach((n, j) => { o[n] = lerp(R[k - 1][j + 1], R[k][j + 1], f); });
    return o;
  }
  // Build a patient from what a scenario knows: a seed, and optionally age in
  // years, sex and weight in kg. Everything else is drawn from the seed
  // within the range healthy people cover.
  // Seed 0 means no random variation: the reference heart at whatever age
  // and weight is asked for.
  function makePatient(p) {
    p = p || {};
    const seed = (p.seed == null ? 1 : p.seed) | 0;
    const spread = (sd, k, amt) => seed ? spread0(sd, k, amt) : 0;
    const age = p.age == null ? 35 : p.age, R = ageRow(age);
    const sex = p.sex === 'f' ? 'f' : p.sex === 'm' ? 'm' : null;
    // What sex changes, kept modest and only where the difference is plain:
    // a woman's heart is lighter for her size, her ventricles take longer to
    // recover (the longer QTc from puberty on), breast tissue sits between
    // the heart and the chest electrodes, and she has less early
    // repolarisation, which is why the J point in V2 and V3 sits lower.
    // With no sex given nothing changes, so the reference heart stays put.
    const sMass = sex === 'f' ? 0.90 : sex === 'm' ? 1.03 : 1;
    const sApd  = sex === 'f' ? 1.05 : sex === 'm' ? 0.985 : 1;
    const sEt   = sex === 'f' ? 0.88 : sex === 'm' ? 1.06 : 1;
    // build: how much bigger the chest is than the heart it holds. Weight
    // moves it, and without a weight the seed picks one.
    const wRef = R.wt * (sex === 'f' ? 0.93 : 1.04), w = p.weight || wRef * (1 + spread(seed, 1, 0.1));
    const build = Math.pow(Math.max(0.4, w / wRef), 0.33);
    return {
      seed, age, sex, rate: Math.round(R.rate), weightRef: Math.round(wRef), weight: Math.round(w),
      // how far the electrodes sit from the heart (1 = this heart's own chest)
      dist: (R.chest / R.heart) * build * (1 + spread(seed, 2, 0.05)),
      // the same thing as a plain multiple of an average body, which is what
      // the torso model needs: 1 is the body the lead fields were solved in
      sizeF: build * (1 + spread(seed, 2, 0.05)),
      // extra skin-to-heart distance in front, from the chest wall (cm)
      fat: (w / wRef - 1) * 4 + (sex === 'f' ? 1.2 : 0) + spread(seed, 3, 0.8),
      // how the heart sits: twist about its own long axis, and tilt in the
      // frontal plane (a vertical heart in a tall thin chest, a horizontal
      // one in a short wide chest or a raised diaphragm)
      twist: spread(seed, 4, 14) * Math.PI / 180,
      // a heavier build sits the heart more across the chest (the raised
      // diaphragm), which swings the axis to the left
      tilt: (spread(seed, 5, 10) + (build - 1) * 40) * Math.PI / 180,
      shift: [spread(seed, 6, 0.8), spread(seed, 7, 1.2), spread(seed, 8, 0.6)],
      // where the chest electrodes actually land: a space too high or low, and
      // a little off sideways, which is as common as getting them right
      vOff: [0, 1, 2, 3, 4, 5].map(k => [spread(seed, 20 + k, 0.9), spread(seed, 30 + k, 1.6), 0]),
      // the muscle itself
      cond: R.cond * (1 + spread(seed, 9, 0.06)),
      apd: R.apd * sApd * (1 + spread(seed, 10, 0.05)),
      rv: (p.rvMul || R.rv) * (1 + spread(seed, 11, 0.05)),
      // how much muscle there is to make the signal
      mass: Math.pow(R.heart, 0.55) * sMass * (1 + spread(seed, 12, 0.08)),
      // how much sooner the last cells to be activated recover, which is what
      // lifts the J point and the early ST segment
      etk: sEt,
    };
  }

  // turn v about an axis through the origin (Rodrigues)
  function turn(v, ax, ang) {
    const c = Math.cos(ang), s2 = Math.sin(ang), k = norm(ax);
    const cr = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
    const d = dot(k, v) * (1 - c);
    return [v[0] * c + cr[0] * s2 + k[0] * d, v[1] * c + cr[1] * s2 + k[1] * d, v[2] * c + cr[2] * s2 + k[2] * d];
  }

  function placeElectrodes(pos, comp, pt) {
    let zf = -1e9, apex = null, sMax = -1e9;
    for (let t = 0; t < pos.length; t++) {
      if (comp[t] !== 2) continue;
      zf = Math.max(zf, pos[t][2]);
      const s = dot(pos[t], AX); if (s > sMax) { sMax = s; apex = pos[t]; }
    }
    const A_LAT = CHEST_W, A_AP = 11, zc = zf + CHEST_GAP + ((pt && pt.fat) || 0) - A_AP;
    const skin = (dx, y) => [MID_X + dx, y, zc + A_AP * Math.sqrt(Math.max(0, 1 - (dx / A_LAT) * (dx / A_LAT)))];
    const y4 = apex[1], y12 = y4 + 3;
    const c = [0, 0, 0]; let nv = 0;
    for (let t = 0; t < pos.length; t++) if (comp[t] === 2) { for (let k = 0; k < 3; k++) c[k] += pos[t][k]; nv++; }
    for (let k = 0; k < 3; k++) c[k] /= nv;
    let E;
    if (TORSO) {
      // the nine spots sit on the body: the chest six where they are placed on
      // a real chest, and the three limb ones at the roots of the limbs. An
      // arm or a leg makes no signal of its own, so its far end sits at
      // almost the same potential as its root, which is why a wrist can be
      // read at the shoulder.
      E = {};
      TORSO.electrodes.forEach(q => { E[q.name] = q.at.slice(); });
      if (pt) ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'].forEach(n => { E[n] = add(E[n], [0, 0, pt.fat || 0]); });
    } else {
      const V2 = skin(2.5, y12), V4 = skin(0.6 * A_LAT, y4);
      E = {
        RA: add(c, [-0.866 * LIMB_R, 0.5 * LIMB_R, 0]), LA: add(c, [0.866 * LIMB_R, 0.5 * LIMB_R, 0]), LL: add(c, [0, -LIMB_R, 0]),
        V1: skin(-2.5, y12), V2, V3: skin((2.5 + 0.6 * A_LAT) / 2, (y12 + y4) / 2), V4,
        V5: skin(0.85 * A_LAT, y4), V6: skin(A_LAT, y4),
      };
    }
    if (!pt) return E;
    // The heart stays as it is and the body moves around it, which comes to
    // the same thing: a heart sitting lower and turned is the electrodes
    // sitting higher and turned the other way.
    ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'].forEach((n, k) => { E[n] = add(E[n], pt.vOff[k]); });
    const sh = pt.shift;
    for (const n of ENAMES) {
      let v = sub(E[n], c);
      v = turn(v, AX, -pt.twist);
      v = turn(v, [0, 0, 1], -pt.tilt);
      E[n] = add(add(c, mul(v, pt.dist)), [-sh[0], -sh[1], -sh[2]]);
    }
    return E;
  }

  // --------------------------------------------------------- the body
  // The heart does not sit in endless tissue: it sits in a body with an edge,
  // and that edge is what decides how much of the signal reaches an electrode
  // on the skin. ecg_torso.js holds the answer, solved once with a boundary
  // element method on a homogeneous adult torso: for each of the nine
  // electrodes, the field it sees, sampled on a 1 cm grid through the heart.
  // The solver was checked against a dipole in a sphere, which has a known
  // answer, and agreed to 0.7 per cent.
  const TORSO = (function () {
    if (typeof module !== 'undefined' && module.exports) { try { return require('./ecg_torso.js'); } catch (e) { return null; } }
    return (typeof self !== 'undefined' && self.DASH_TORSO) || (typeof root !== 'undefined' && root.DASH_TORSO) || null;
  })();
  let TFIELD = null;
  function torsoFields() {
    if (TFIELD || !TORSO) return TFIELD;
    TFIELD = TORSO.data.map((b64, e) => {
      const bin = (typeof Buffer !== 'undefined') ? Buffer.from(b64, 'base64')
        : (function () { const t = atob(b64), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; })();
      const src = new Int16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2);
      const out = new Float32Array(src.length), k = TORSO.scale[e];
      for (let i = 0; i < src.length; i++) out[i] = src[i] * k;
      return out;
    });
    return TFIELD;
  }
  // the field electrode e sees at a point inside the body, read off the grid
  function fieldAt(e, x, y, z, out) {
    const T = TORSO, n = T.n, st = T.step, lo = T.lo, arr = TFIELD[e];
    let fx = (x - lo[0]) / st, fy = (y - lo[1]) / st, fz = (z - lo[2]) / st;
    fx = fx < 0 ? 0 : fx > n[0] - 1.001 ? n[0] - 1.001 : fx;
    fy = fy < 0 ? 0 : fy > n[1] - 1.001 ? n[1] - 1.001 : fy;
    fz = fz < 0 ? 0 : fz > n[2] - 1.001 ? n[2] - 1.001 : fz;
    const i0 = fx | 0, j0 = fy | 0, k0 = fz | 0, u = fx - i0, v = fy - j0, w = fz - k0;
    const s1 = n[1] * n[2] * 3, s2 = n[2] * 3;
    out[0] = out[1] = out[2] = 0;
    for (let a = 0; a < 2; a++) {
      const wa = a ? u : 1 - u; if (!wa) continue;
      for (let b = 0; b < 2; b++) {
        const wb = wa * (b ? v : 1 - v); if (!wb) continue;
        for (let c = 0; c < 2; c++) {
          const wc = wb * (c ? w : 1 - w); if (!wc) continue;
          const q = (i0 + a) * s1 + (j0 + b) * s2 + (k0 + c) * 3;
          out[0] += wc * arr[q]; out[1] += wc * arr[q + 1]; out[2] += wc * arr[q + 2];
        }
      }
    }
    return out;
  }

  // ------------------------------------------------------ electrode weights
  // Potential at electrode e = sum over voxels of W_e[i] * Vm_i. For each face
  // shared by voxels i and j (j one step along axis a), the dipole is
  // -(Vm_j - Vm_i) * e_a * H^2 at the face midpoint m; so
  // W_e[i] += g, W_e[j] -= g with g = e_a . (r_e - m) / |r_e - m|^3.
  // Faces touching dead (scar) muscle carry no current and are left out.
  function buildWeights(A, dead, elec, pt) {
    const { N, pos, faceNb } = A;
    const W = []; for (let c = 0; c < NCH; c++) W.push(new Float32Array(N));
    const ep = ENAMES.map(e => (elec || A.elec)[e]);
    const useT = !!TORSO && !!torsoFields();
    // With a body of a fixed shape the electrodes stay put and the heart
    // moves inside it, which is what really varies between people. So the
    // patient's twist, tilt, shift and size are undone on the point we read
    // the field at, and each chest electrode's own placement and the chest
    // wall move that point a little further for that electrode alone.
    let cen = null, sizeF = 1, dlt = null, iv = 1;
    if (useT) {
      cen = [0, 0, 0]; let nv = 0;
      for (let t = 0; t < A.pos.length; t++) if (A.comp[t] === 2) { for (let k = 0; k < 3; k++) cen[k] += A.pos[t][k]; nv++; }
      for (let k = 0; k < 3; k++) cen[k] /= nv;
      sizeF = pt && pt.sizeF ? pt.sizeF : 1; iv = 1 / (sizeF * sizeF);
      dlt = ENAMES.map((n, k) => (k >= 3 && pt) ? [pt.vOff[k - 3][0], pt.vOff[k - 3][1], pt.fat || 0] : [0, 0, 0]);
    }
    const sh = (useT && pt && pt.shift) ? pt.shift : [0, 0, 0];
    const tw = (useT && pt) ? pt.twist : 0, ti = (useT && pt) ? pt.tilt : 0;
    const lf = [0, 0, 0];
    for (let i = 0; i < N; i++) {
      const f = faceNb[i];
      for (let q = 0; q < f.length; q += 2) {
        const j = f[q], ax = f[q + 1];
        if (dead && (dead[i] || dead[j])) continue;
        const m = [pos[i][0], pos[i][1], pos[i][2]]; m[ax] += H / 2;
        if (useT) {
          let v = [(m[0] - cen[0] + sh[0]) / sizeF, (m[1] - cen[1] + sh[1]) / sizeF, (m[2] - cen[2] + sh[2]) / sizeF];
          if (ti) v = turn(v, [0, 0, 1], ti);
          if (tw) v = turn(v, AX, tw);
          const bx = cen[0] + v[0], by = cen[1] + v[1], bz = cen[2] + v[2];
          for (let e = 0; e < 9; e++) {
            const d = dlt[e];
            fieldAt(e, bx - d[0], by - d[1], bz - d[2], lf);
            const g = H * H * lf[ax] * iv;
            W[e][i] += g; W[e][j] -= g;
          }
        } else {
          for (let e = 0; e < 9; e++) {
            const r = sub(ep[e], m); const L = len(r);
            const g = H * H * r[ax] / (L * L * L);
            W[e][i] += g; W[e][j] -= g;
          }
        }
        W[9 + ax][i] += H * H; W[9 + ax][j] -= H * H;
      }
    }
    return W;
  }

  // ---------------------------------------------------------- territories
  function radialDir(A, t) {
    const p = A.pos[t]; const r = sub(p, mul(AX, A.S[t])); const L = len(r);
    return L > 1e-6 ? mul(r, 1 / L) : [0, 0, 0];
  }
  function territory(A, t, which) {
    if (A.comp[t] !== 2 || A.isRV[t]) return 0;
    const rd = radialDir(A, t), sN = A.sN[t];
    if (which === 'inferior') {
      const c = dot(rd, perpTo([0, -1, -0.15], AX));
      if (c > 0.4 && sN < 0.92) return c > 0.65 ? 2 : 1;
      return 0;
    }
    if (which === 'anterior') {
      const c = dot(rd, perpTo([0.15, 0.1, 1], AX));
      if (c > 0.35 && sN > 0.15) return c > 0.6 ? 2 : 1;
      return 0;
    }
    if (which === 'lateral') {
      // circumflex: the left free wall, facing the patient's left and a little forward
      const c = dot(rd, perpTo([1, 0.15, 0.35], AX));
      if (c > 0.4 && sN < 0.9) return c > 0.65 ? 2 : 1;
      return 0;
    }
    if (which === 'posterior') {
      // the back of the left ventricle, below and behind: seen only as a
      // mirror image in V1 to V3
      const c = dot(rd, perpTo([0.5, -0.4, -1], AX));
      if (c > 0.45 && sN < 0.85) return c > 0.68 ? 2 : 1;
      return 0;
    }
    return 0;
  }

  // ------------------------------------------------------------- rhythms
  // Each rhythm is a set of changes to the heart (pacemakers, substrate, block)
  // plus how it starts. Nothing here shapes a wave.
  const RHYTHMS = {
    nsr: { name: 'Sinus rhythm' },
    pvc: { name: 'Sinus with PVCs', group: 'Ectopy' },
    bigem: { name: 'Bigeminy', group: 'Ectopy' },
    trigem: { name: 'Trigeminy', group: 'Ectopy' },
    couplet: { name: 'Couplets', group: 'Ectopy' },
    ront: { name: 'R on T', group: 'Ectopy' },
    sbrady: { name: 'Sinus bradycardia', rate: 45, group: 'Slow' },
    avb1: { name: '1st degree AV block', group: 'Slow' },
    wenck: { name: '2nd degree, Mobitz I (Wenckebach)', group: 'Slow' },
    mobitz2: { name: '2nd degree, Mobitz II', group: 'Slow' },
    avb2: { name: '2:1 or high-grade AV block', group: 'Slow' },
    chb: { name: 'Complete heart block', group: 'Slow' },
    sarrh: { name: 'Sinus arrhythmia', rate: 70, group: 'Slow' },
    spause: { name: 'Sinus pause and arrest', rate: 65, group: 'Slow' },
    junct: { name: 'Junctional rhythm', rate: 50, group: 'Slow' },
    aivr: { name: 'Idioventricular rhythm (AIVR)', rate: 65, group: 'Slow' },
    stach: { name: 'Sinus tachycardia', rate: 130, group: 'Fast, narrow' },
    svt: { name: 'SVT (AV nodal re-entry)', group: 'Fast, narrow' },
    aflut: { name: 'Atrial flutter', group: 'Fast, narrow' },
    af: { name: 'Atrial fibrillation', group: 'Fast, narrow' },
    vt: { name: 'Ventricular tachycardia', group: 'Wide' },
    tdp: { name: 'Torsades de pointes', rate: 60, group: 'Wide' },
    pvt: { name: 'Polymorphic VT', rate: 75, group: 'Wide' },
    vf: { name: 'Ventricular fibrillation', group: 'Arrest' },
    agonal: { name: 'Agonal rhythm', rate: 18, group: 'Arrest' },
    asys: { name: 'Asystole', group: 'Arrest' },
    aai: { name: 'Atrial pacing (AAI)', rate: 70, group: 'Paced' },
    vvi: { name: 'Ventricular pacing (VVI)', rate: 70, group: 'Paced' },
    ddd: { name: 'AV sequential pacing (DDD)', rate: 70, group: 'Paced' },
    quiet: { name: 'Quiet heart (tap to stimulate)' },
  };
  // Conditions are changes to the cells that sit on top of whatever rhythm is
  // running, the way bundle branch block and an infarct already do.
  const CONDITIONS = {
    none: { name: 'None' },
    hyperk: { name: 'Hyperkalaemia', group: 'Electrolytes and drugs' },
    hypok: { name: 'Hypokalaemia', group: 'Electrolytes and drugs' },
    longqt: { name: 'Prolonged QT', group: 'Electrolytes and drugs' },
    nstemi: { name: 'NSTEMI (subendocardial ischaemia)', group: 'Other' },
    peri: { name: 'Pericarditis', group: 'Other' },
    pe: { name: 'Pulmonary embolism', group: 'Other' },
    brugada: { name: 'Brugada (type 1)', group: 'Other' },
    tca: { name: 'Tricyclic overdose', group: 'Electrolytes and drugs' },
    dig: { name: 'Digoxin effect', group: 'Electrolytes and drugs' },
    hypoth: { name: 'Hypothermia', group: 'Other' },
    wellens: { name: 'Wellens (reperfused LAD)', group: 'Other' },
    wpw: { name: 'WPW (accessory pathway)', group: 'Other' },
  };
  // underlying sinus rate (/min) for rhythms whose own rate is set elsewhere
  const SA_UNDER = { aivr: 50, aai: 45, vvi: 80, ddd: 50 };
  const AP_DELAY = 15;       // WPW: atrial to ventricular end of the accessory pathway, ms
  const AP_ERP = 280;        // WPW: how long the pathway stays spent after conducting, ms
  const RONT_GAP = 350;      // R on T: the ectopic comes this soon, while the T wave is still going
  const PAIR_GAP = 340;      // couplets: the second of the pair, after the first
  const PACE_AV = 160;       // DDD: paced AV delay, ms
  const RAA_PT = [-6.0, 3.6, 2.6];   // right atrial appendage (pacing lead)
  const AP_DIR = norm([1, 0.1, -0.15]);   // WPW pathway: the most left-lateral point of the mitral ring
  // WPW: where the accessory pathway crosses the valve ring. A left free wall
  // pathway is much the commonest, then posteroseptal, then the right free
  // wall, with anteroseptal rare. dir points from the middle of the heart out
  // towards the site; side says which ring, mitral (left) or tricuspid (right).
  const AP_SITES = [
    { name: 'left free wall', p: 0.50, side: 'l', dir: [1, 0.1, -0.15] },
    { name: 'posteroseptal', p: 0.25, side: 'l', dir: [-0.3, 0.05, -0.95] },
    { name: 'right free wall', p: 0.18, side: 'r', dir: [-1, 0.05, 0.25] },
    { name: 'anteroseptal', p: 0.07, side: 'r', dir: [-0.35, 0.1, 0.95] },
  ];
  // How far a bundle branch block has gone. The two SLOW pairs are how much
  // slower the bundle carries the wave in an incomplete block, from barely to
  // nearly not at all; FAST is how quickly the ventricle conducts at the
  // narrow end of an ordinary complete block, and SICK_LO to SICK_HI how
  // slowly it conducts in the third kind, the way a scarred or stretched one
  // does. Past SLOW_HI the bundle is slower than the route across the septum,
  // so slowing it further changes nothing.
  const LB_SLOW_LO = 17, LB_SLOW_HI = 25;
  const RB_SLOW_LO = 2.3, RB_SLOW_HI = 2.7;
  const LBB_FAST = 0.70, RBB_FAST = 0.82, LBB_SICK_LO = 1.08, LBB_SICK_HI = 1.50;
  const SPIKE_MV = 1.6;      // pacing spike, tallest lead, mV
  // condition settings (multipliers on the cells' own settings; tuned on this heart)
  const HK0 = { slowV: 1.9, slowA: 1.4, ampA: 0.35, apd: 0.72, grad: 3.0, et: 1.3 };
  const HOK0 = { apd: 1.08, grad: 0.15, endoTf: 0.25, endo: 1.15, et: 0.35 };
  const LQT = 1.55;
  const PERI = { tf: 0.7, ampV: 0.75, atrY: 3.0, ampA: 0.6 };
  const NST = { tf: 0.4, amp: 0.88, apd: 0.92 };
  const PE = { rb: 2.2, apdRV: 1.15 };
  const BRU = { tf: 0.5, sN: 0.45, z: 1.0, amp: 0.7, apd: 1.4 };
  // sodium-channel block (tricyclic overdose): every working cell conducts
  // slowly and the His-Purkinje system worst of all, the right bundle most of
  // all, so the last part of the beat is slow and rightward (wide QRS, tall
  // terminal R in aVR), and recovery runs long with it
  const TCA = { ven: 1.8, pk: 2.1, rb: 3.0, atr: 1.3, apd: 1.12 };
  // Wellens: the LAD has opened again, and the outer layer of the front wall
  // now recovers last, which turns the T wave over in V2 and V3
  const WEL = { tf: 0.45, apd: 1.45, border: 1.2 };
  // Hypothermia: cold muscle holds its phase 1 dip much longer in the outer
  // layer than the inner, and that difference right after the QRS is the
  // J (Osborn) wave. Everything else slows and lengthens with it.
  const HYP = { tf: 0.4, notch: 0.65, rv: 0.5, apd: 1.25, slowV: 1.35, slowA: 1.3, slowPk: 1.25 };
  // Digoxin: the plateau sags away steeply in the outer layer and the whole
  // action potential is short, which is the scooped ST and the short QT.
  const DIG = { tf: 0.4, drop: 1.8, apd: 0.78, avn: 1.6 };

  // rate-control calibrations (measured on this heart; see the notes)
  const FLUT_ERP = { 2: 0, 3: 275, 4: 480 };            // extra AV-nodal refractory time, ms
  const FLUT_VAR = [2, 4, 2, 3, 4, 2, 2, 3];        // variable block: ratios in turn
  // AF: average ventricular rate against the AV node's APD factor, measured
  const AF_TABLE = [[50, 3.0], [70, 2.3], [85, 1.95], [100, 1.7], [120, 1.42], [140, 1.24], [160, 1.06], [190, 0.9]];
  const AF_AVN = r => { const T = AF_TABLE; if (r <= T[0][0]) return T[0][1]; for (let k = 1; k < T.length; k++) if (r <= T[k][0]) { const f = (r - T[k - 1][0]) / (T[k][0] - T[k - 1][0]); return T[k - 1][1] + f * (T[k][1] - T[k - 1][1]); } return T[T.length - 1][1]; };
  // SVT: the circuit's cycle (ms) against the slow pathway's extra delay,
  // measured; a delay between about -10 and +2 gives an unsteady 2-beat pattern,
  // so the table steps over it
  const SVT_TABLE = [[257, -60], [275, -40], [306, -20], [315, -12], [315.01, 4], [317, 4], [321, 8], [332, 20], [351, 40], [371, 60], [407, 100]];
  const SVT_EXTRA = r => { const c = 60000 / r, T = SVT_TABLE; if (c <= T[0][0]) return T[0][1]; for (let k = 1; k < T.length; k++) if (c <= T[k][0]) { const f = (c - T[k - 1][0]) / (T[k][0] - T[k - 1][0]); return T[k - 1][1] + f * (T[k][1] - T[k - 1][1]); } return T[T.length - 1][1]; };
  // ------------------------------------------------------------- engine
  function makeEngine(A, gainRef, sc) {
    const { N, M, kind, eStart, eTo, eDel, eFlag, comp } = A;
    let rhythm = sc.rhythm || 'nsr';
    // conditions sit on top of any rhythm. An old scene that named one as the
    // rhythm still works: it becomes sinus with that condition.
    let cnd = sc.condition && sc.condition !== 'none' ? sc.condition : null;
    if (CONDITIONS[rhythm] && rhythm !== 'none') { cnd = rhythm; rhythm = 'nsr'; }
    // the named ectopic patterns are sinus with PVCs, with the settings the
    // name stands for already made: how often, and how early
    const ECTOPY = { bigem: { every: 2 }, trigem: { every: 3 }, couplet: { every: 'occ', pair: true }, ront: { every: 'occ', coupling: RONT_GAP } };
    let ectopy = null;
    if (ECTOPY[rhythm]) { ectopy = ECTOPY[rhythm]; rhythm = 'pvc'; }
    const R = RHYTHMS[rhythm] || RHYTHMS.nsr;
    const rate = sc.rate || R.rate || 75;
    // the patient: who this heart belongs to (see makePatient)
    const pt = sc.patient ? makePatient(sc.patient) : null;
    // how far a muscle cell must have recovered before a stimulus can fire it
    // rate controls (each rhythm uses the one that fits how its rate is set)
    const mzRatio = Math.max(2, Math.min(6, Math.round(sc.ratio || 4)));      // Mobitz II: every nth impulse fails (2 = 2:1, 4 = 4:3)
    const fault = sc.fault || 'none';                                         // pacing: none, capture (no capture), sense (no sensing), over (oversensing)
    const BREATH = 4000;                                                      // one breath, ms: sinus arrhythmia follows it
    const escRate = sc.escape || 42;                                           // complete heart block: escape rate
    const every0 = sc.every == null && ectopy ? ectopy.every : sc.every;
    const pvcEvery = every0 == null || every0 === 'occ' ? 'occ' : Math.max(2, Math.round(every0));   // PVC after every nth beat (2 = bigeminy), or 'occ' now and then
    const pvcPair = !!(ectopy && ectopy.pair);                                 // couplets: a second PVC straight after the first
    // Within one rhythm, no two patients are the same: where a focus sits,
    // how fast a circuit runs, how coarse the fibrillation is. Anything the
    // scenario sets by hand stands; the rest comes from this patient's seed.
    const vary = (k, amt) => pt ? 1 + spread(pt.seed, 100 + k, amt) : 1;
    const svtRate = sc.svtRate || 190 * vary(1, 0.14);                         // SVT circuit rate
    const vtRate = sc.vtRate || 170 * vary(2, 0.16);                           // VT focus rate
    const flutRatio = sc.flutRatio || 2;                                       // flutter AV conduction: 2, 3, 4 or 'var'
    const flutRate = sc.flutRate || 300 * vary(3, 0.07);                       // flutter: the circuit's own rate
    const afRate = sc.afRate || 135 * vary(4, 0.18);                           // AF: average ventricular rate (set through the AV node)
    const tdpRate = TDP_RATE * vary(8, 0.08);                                 // torsades: how fast the travelling source fires
    const pvtRate = PVT_RATE * vary(10, 0.12);                                // polymorphic VT: how often it breaks out
    const vfCoarse = sc.vfCoarse == null ? 0.6 * vary(5, 0.35) : sc.vfCoarse;  // VF: 1 = coarse .. 0 = fine
    const pvcEarly = sc.coupling || (ectopy && ectopy.coupling ? ectopy.coupling * vary(6, 0.06) : 400 * vary(6, 0.15));   // PVC: how early it comes after the sinus beat
    const focusPick = pt ? rnd(pt.seed, 107) : 0.5;                            // which spot a ventricular focus sits in
    const vfAtria = sc.vfAtria || 'sinus';                                     // VF: atria in sinus rhythm, or 'af' fibrillating too
    const vtSinus = sc.sinus === 'on';                                         // VT: the sinus node keeps firing, so a beat captures now and then

    // ---- per-node state
    const lastAct = new Float64Array(M).fill(-1e9);
    const lastRep = new Float64Array(M).fill(-1e9);   // provisional, then settled
    const trP = new Float64Array(M).fill(-1e9);       // recovery time before smoothing
    const refEnd = new Float64Array(M).fill(-1e9);
    const pend = new Float64Array(M).fill(Infinity);
    const rwPend = new Uint8Array(M), rw = new Uint8Array(M);   // node's latest wave came in backwards from the muscle
    const prevAct = new Float64Array(N).fill(-1e9), prevRep = new Float64Array(N).fill(-1e9);
    // the last few activations of each muscle cell, so the picture can be drawn
    // a little behind the simulation (in step with the ECG, which lags it)
    const HN = 8, hAct0 = new Float64Array(M * HN).fill(-1e9), hRep0 = new Float64Array(M * HN).fill(-1e9), hIdx = new Uint8Array(M);   // recent beats of every node (for display)
    const hAct = new Float32Array(N);                 // upstroke height of the latest firing
    const apdF = new Float32Array(M).fill(1);         // local APD factor
    const slow = new Float32Array(M).fill(1);         // local conduction slowing (1 = normal)
    const amp = new Float32Array(N).fill(1);          // action potential height (injury lowers it)
    // phase 1: how far the top of the action potential dips back before the
    // plateau, as a fraction of its height. The outer layer of the wall dips
    // more than the inner, and the difference between them in that first
    // moment is what a J (Osborn) wave is. 0 = no dip.
    const ntc = new Float32Array(N);
    // how steeply the plateau sags on its way to phase 3 (1 = ordinary)
    const dropF = new Float32Array(N).fill(1);
    const dead = new Uint8Array(M);                   // not excitable (scar, cut branch, blocked node)
    const cut = new Uint8Array(eTo.length);           // edges that don't conduct
    let eJit = null;

    // ---- cell health
    // Every cell carries its own settings, and every disease is a change to
    // them in some region, never to the trace:
    //   apdF  how long the action potential lasts (ischaemia, drugs and
    //         potassium shorten or lengthen it)
    //   slow  how slowly the wave crosses the cell (ischaemia, scar border,
    //         high potassium, sodium-channel drugs)
    //   amp   how high the action potential rises (injury lowers it)
    //   dead  not excitable at all (scar)
    //   restA, tauF  how strongly a short rest shortens the next beat
    //   thr   how far a cell must have recovered before it can be fired
    //         (low = irritable, as an automatic focus is)
    const thr = new Float32Array(N).fill(0.3);

    // ---- this patient's own heart: how fast it conducts, how long its cells
    // stay depolarised, how much muscle there is and how the right ventricle
    // compares with the left. A newborn's right ventricle is nearly as heavy
    // as the left, so V1 is tall and the axis points right; that falls out of
    // these numbers rather than being drawn.
    if (pt) {
      for (let t = 0; t < N; t++) {
        slow[t] /= pt.cond; amp[t] *= pt.mass;
        // the two ventricles pull the vector opposite ways, so a heavier
        // right ventricle shows as much by the left being lighter
        // a thicker right ventricle also takes longer to cross, so its wave
        // finishes last and the late forces point right (the newborn's right
        // axis and tall R in V1)
        if (comp[t] === 2) { amp[t] *= A.isRV[t] ? pt.rv : 1 / Math.sqrt(pt.rv); if (A.isRV[t]) slow[t] *= 1 + 0.3 * (pt.rv - 1); }
      }
    }

    // ---- intrinsic gradients of action potential duration
    for (let t = 0; t < N; t++) {
      if (comp[t] !== 2) continue;
      // inner wall recovers later than outer wall; base later than apex;
      // right ventricle a little sooner than left
      apdF[t] = 1 + 0.05 * (1 - 2 * A.tf[t]) + 0.05 * (1 - 2 * A.sN[t]) - (A.isRV[t] ? 0.04 : 0);
    }
    if (pt) for (let t = 0; t < N; t++) apdF[t] *= pt.apd;

    // ---- conduction disease
    const cond = sc.conduction || 'normal';
    // Places worth showing on the 3D heart: where conduction is broken or
    // slowed, and where a beat starts that is not the sinus node. Picture
    // only. Nothing here is read back into the heart or the trace.
    const marks = [];
    const markAt = (p, kind, text) => { if (p) marks.push({ kind, p: [p[0], p[1], p[2]], text }); };
    const cutEdge = (a, b) => { for (let e = eStart[a]; e < eStart[a + 1]; e++) if (eTo[e] === b) cut[e] = 1; };
    const cutAt = (ids, k) => { const a = ids[k - 1], b = ids[k]; cutEdge(a, b); cutEdge(b, a); dead[b] = 1; };
    // A bundle does not fail the same way in everyone, so each block comes in
    // three, picked from the menu. Where along the bundle the break sits is
    // not one of them: that turns out not to change the trace at all (see the
    // note by the cut below).
    //   Incomplete: the bundle still carries the wave, only slowly. The fibre
    // network is still reached, just late, so the complex is slurred rather
    // than notched and stays under 120 ms.
    //   Complete, the ordinary one: the bundle carries nothing, and what
    // decides the width is the muscle, since the wave has to cross the septum
    // and work through the wall. The quicker ventricles sit at the narrow end
    // of this band and ordinary ones at the wide end.
    //   Complete with a slow ventricle: the muscle is slow as well, the way a
    // scarred or stretched ventricle is, and that is where the very broad
    // notched complexes come from.
    //   There is a step between the first and the second with nothing in it.
    // That follows from the heart rather than from the numbers: a bundle that
    // still conducts delivers the wave to the whole fibre network however
    // late it is, and a bundle that does not leaves the wave to cross muscle.
    // There is no state in between, so the width jumps. Measured on this
    // heart: left, 98 to 119, then 134 to 160, then 169 to 181; right, 95 to
    // 117, then 120 to 134, then 140 to 153.
    const bb = cond.slice(0, 4) === 'lbbb' ? 'lbbb' : cond.slice(0, 4) === 'rbbb' ? 'rbbb' : '';
    const BB_MILD = 0.25, BB_BAD = 0.80;
    // Which of the three the person has is chosen, not drawn: the plain name
    // is the ordinary complete block, _inc the incomplete one and _sick a
    // complete block in a ventricle that conducts slowly. Where inside its
    // own band they sit still comes from their seed, so two people with the
    // same block are not the same patient.
    const bbU = pt && pt.seed ? rnd(pt.seed, 121) : 0.5;
    const bbSev = !bb ? 0.45
      : cond.slice(5) === 'inc' ? bbU * BB_MILD
      : cond.slice(5) === 'sick' ? BB_BAD + bbU * (1 - BB_BAD)
      : BB_MILD + bbU * (BB_BAD - BB_MILD);
    // The bundle is slowed against the muscle it is racing, so a person whose
    // muscle is slow needs a slower bundle for the same picture.
    const bbK = k => k / (pt && pt.cond ? pt.cond : 1);
    const bbMix = (lo, hi, a, b) => lo + (hi - lo) * Math.min(1, Math.max(0, (bbSev - a) / (b - a)));
    const slowCable = (ids, k) => ids.forEach((v, i) => { if (i) slow[v] *= k; });
    let bbMuscle = 1;
    if (bb) {
      if (bbSev < BB_MILD) bbMuscle = 1;
      else if (bbSev < BB_BAD) bbMuscle = bbMix(bb === 'lbbb' ? LBB_FAST : RBB_FAST, 1, BB_MILD, BB_BAD);
      else bbMuscle = bbMix(LBB_SICK_LO, LBB_SICK_HI, BB_BAD, 1);
      if (bbMuscle !== 1) for (let t = 0; t < N; t++) if (comp[t] === 2) slow[t] *= bbMuscle;
    }
    if (bb === 'lbbb') {
      const CB = A.conduction.cables, lbIds = CB.lb.ids;
      if (bbSev < BB_MILD) { slowCable(lbIds, bbK(bbMix(LB_SLOW_LO, LB_SLOW_HI, 0, BB_MILD))); markAt(CB.lb.pts[Math.floor(CB.lb.pts.length / 2)], 'slow', 'Left bundle, slowed'); }
      else { cutAt(lbIds, 1); markAt(CB.lb.pts[1], 'break', 'Left bundle branch block'); }
      // Where along the bundle the break sits makes no difference to the
      // trace: the left fibre network hangs off the end of the bundle as one
      // connected web, so a break anywhere above it leaves the whole web dark
      // and the wave has to come across the septum through muscle either way.
      // Cutting at the trunk and cutting where the fascicles divide were
      // measured as the same width to the millisecond.
    }
    if (bb === 'rbbb') {
      const CB = A.conduction.cables;
      if (bbSev < BB_MILD) { const k = bbK(bbMix(RB_SLOW_LO, RB_SLOW_HI, 0, BB_MILD)); slowCable(CB.rb.ids, k); slowCable(CB.mod.ids, k); markAt(CB.rb.pts[Math.floor(CB.rb.pts.length / 2)], 'slow', 'Right bundle, slowed'); }
      else { cutEdge(A.HIS, A.RB); cutEdge(A.RB, A.HIS); dead[A.RB] = 1; markAt(CB.rb.pts[1], 'break', 'Right bundle branch block'); }
    }
    // slow pathway exists only in the dual-pathway heart (AVNRT)
    if (rhythm !== 'svt') { dead[A.SP[0]] = 1; dead[A.SP[1]] = 1; }

    // ---- AV node: delay grows the less it has recovered (decremental conduction)
    // Each AV-nodal cell adds d1 * exp(-DI / tau) + extra to the conduction
    // time, so an impulse arriving before the node has recovered is slowed.
    const avD1 = new Float32Array(M), avTau = new Float32Array(M).fill(1), avExtra = new Float32Array(M);
    const erpX = new Float32Array(M);                 // extra refractory time after recovery
    const restA = new Float32Array(M).fill(1);        // scales how much a short rest shortens the next action potential
    const tauF = new Float32Array(M).fill(1);         // scales how quickly that shortening wears off
    let floorRel = false;                             // shortest action potential scales with the cell's own length
    A.AVN.concat(A.SP).forEach(v => { avD1[v] = 30; avTau[v] = 110; });
    // Most AV nodes conduct poorly backwards; an impulse coming up from the
    // ventricles only gets through to a node that has fully recovered
    let retroDI = 600;
    if (rhythm === 'avb1' || cond === 'avb1') { A.AVN.forEach(v => { avExtra[v] = 35; }); markAt(A.conduction.avPt, 'slow', 'AV node, slowed'); }   // ~100 ms longer PR
    if (rhythm === 'wenck') {
      // one diseased AV-nodal cell: slow to recover, so each impulse finds it
      // a little less recovered than the last and is slowed a little more,
      // until one arrives while it is still refractory and is blocked. Its
      // recovery time is set to suit the sinus rate chosen, so the cycle
      // shows at any rate.
      markAt(A.conduction.avPt, 'slow', 'AV node, tiring until a beat is dropped');
      const C = 60000 / rate, v = A.AVN[1];
      avD1[v] = 200; avTau[v] = 150; avExtra[v] = 40; erpX[v] = 105;
      apdF[v] = (C - 205) / KIND[K_AVN].apd;
    }
    // the paced hearts have block below the atria, which is why they were
    // paced. A box that can't see the patient's own beats is shown on a heart
    // whose own conduction is working, so its beats and the spikes compete.
    // In torsades the ventricles are taken over by the run, so nothing from
    // the atria gets a look in: the AV node is held closed while it runs.
    if (rhythm === 'chb' || rhythm === 'tdp' || ((rhythm === 'vvi' || rhythm === 'ddd') && fault !== 'sense')) { A.AVN.forEach(v => { dead[v] = 1; }); markAt(A.conduction.avPt, 'break', 'Nothing gets through the AV node'); }
    if (rhythm === 'mobitz2') markAt(A.conduction.hisPt, 'break', 'His bundle fails every ' + mzRatio + (mzRatio === 2 ? 'nd' : mzRatio === 3 ? 'rd' : 'th') + ' beat');
    if (rhythm === 'svt') {
      // dual AV-nodal pathways: the fast one recovers slowly, the slow one quickly
      apdF[A.AVN[0]] = 1.25; apdF[A.AVN[1]] = 1.25; apdF[A.SP[0]] = 0.6; apdF[A.SP[1]] = 0.6;
      retroDI = 0;      // the fast pathway conducts well backwards
      // the circuit's speed is mostly the slow pathway's conduction time
      avExtra[A.SP[1]] = SVT_EXTRA(svtRate);
    }

    // ---- infarct
    const inf = sc.infarct || 'none', stage = sc.stage || 'acute';
    const infZone = new Uint8Array(N);
    if (inf !== 'none') {
      for (let t = 0; t < N; t++) {
        const z = territory(A, t, inf); if (!z) continue;
        infZone[t] = z;
        if (stage === 'old') { if (z === 2) dead[t] = 1; else slow[t] = 1.25; }
        else { amp[t] = z === 2 ? 0.5 : 0.75; apdF[t] *= z === 2 ? 0.8 : 0.9; slow[t] = z === 2 ? 1.35 : 1.1; }
      }
      // Purkinje fibres under the inner wall survive over the scar (they live
      // on the blood in the cavity), so the network still carries the wave
      // past it; they just have no muscle there to hand it to
    }
    // infarcts painted on by hand: the same changes as the middle of an
    // infarct, cell by cell (injury: lower, shorter action potentials and slow
    // conduction; scar: not excitable)
    const paint = sc.paint || {};
    let painted = false;
    (paint.inj || []).forEach(t => { if (comp[t] !== 2 || infZone[t] === 2) return; infZone[t] = 2; amp[t] = 0.5; apdF[t] *= 0.8; slow[t] = 1.35; });
    (paint.scar || []).forEach(t => { if (comp[t] !== 2) return; infZone[t] = 2; dead[t] = 1; painted = true; });

    // ---- whole-heart conditions: changes to the cells' own settings
    // (etK: how much later-activated ventricular cells recover sooner, the main
    // source of the T wave)
    const HOK = Object.assign({}, HOK0, sc.tune), HK = Object.assign({}, HK0, sc.tune);
    const etK = ET_K * (cnd === 'hypok' ? HOK.et : cnd === 'hyperk' ? HK.et : 1) * ((pt && pt.etk) || 1);
    const ven = t => comp[t] === 2, isLV = t => comp[t] === 2 && !A.isRV[t];
    if (cnd === 'hyperk') {
      // high potassium: slower conduction everywhere (wide QRS, flat P), and
      // shorter, more synchronous ventricular action potentials whose
      // recovery is steeper, so the T wave is tall and narrow
      for (let t = 0; t < N; t++) {
        if (ven(t)) { slow[t] *= HK.slowV; apdF[t] = HK.apd * (1 + HK.grad * (apdF[t] - 1)); }
        else if (comp[t] === 1) { slow[t] *= HK.slowA; amp[t] *= HK.ampA; }
      }
      [].concat(...Object.values(A.conduction.tracts).map(c => c.ids)).forEach(v => { slow[v] *= HK.slowA; });
    }
    if (cnd === 'hypok') {
      // low potassium: longer, flatter recovery (low T wave) and the inner
      // wall recovering well after the rest (a U wave)
      for (let t = 0; t < N; t++) if (ven(t)) {
        apdF[t] = HOK.apd * (1 + HOK.grad * (apdF[t] - 1));
        if (A.tf[t] < HOK.endoTf) apdF[t] *= HOK.endo;
      }
    }
    if (cnd === 'longqt' && rhythm !== 'tdp') { for (let t = 0; t < N; t++) if (ven(t)) apdF[t] *= LQT; }
    if (rhythm === 'tdp') {
      // the same long QT the condition gives, which is the ground torsades
      // grows out of; the cells' own recovery does the rest. Tried as well
      // with a longer midwall band and with stronger rate-dependent
      // shortening, and both made the two sources fall into step and
      // alternate beat to beat instead of drifting apart.
      for (let t = 0; t < N; t++) if (ven(t)) apdF[t] *= LQT;
    }
    if (cnd === 'peri') {
      // inflamed outer layer of both ventricles (diffuse ST elevation) and of
      // the atria (PR segment depression)
      for (let t = 0; t < N; t++) {
        if (ven(t) && A.tf[t] > PERI.tf) amp[t] *= PERI.ampV;
        else if (comp[t] === 1 && A.pos[t][1] > PERI.atrY) amp[t] *= PERI.ampA;
      }
    }
    if (cnd === 'nstemi') {
      // ischaemic inner layer of the left ventricle: ST depression
      for (let t = 0; t < N; t++) if (isLV(t) && A.tf[t] < NST.tf) { amp[t] *= NST.amp; apdF[t] *= NST.apd; }
    }
    if (cnd === 'pe') {
      // strained right ventricle: slow right bundle (incomplete RBBB) and
      // longer right ventricular action potentials (T inversion V1 to V3)
      A.conduction.cables.rb.ids.forEach(v => { slow[v] *= PE.rb; });
      for (let t = 0; t < N; t++) if (ven(t) && (A.isRV[t] || A.rvEndo[t])) apdF[t] *= PE.apdRV;
    }
    if (cnd === 'tca') {
      // sodium-channel block: everything that carries a wave carries it slowly,
      // the His-Purkinje system worst, and the right bundle worst of all
      for (let t = 0; t < N; t++) {
        if (ven(t)) { slow[t] *= TCA.ven; apdF[t] *= TCA.apd; }
        else if (comp[t] === 1) slow[t] *= TCA.atr;
      }
      Object.values(A.conduction.cables).forEach(c => c.ids.forEach(v => { slow[v] *= TCA.pk; }));
      A.conduction.cables.rb.ids.forEach(v => { slow[v] *= TCA.rb / TCA.pk; });
      A.conduction.pkEnds.forEach(v => { if (v != null) slow[v] *= TCA.pk; });
    }
    if (cnd === 'wellens') {
      // the artery has opened again: the muscle is alive, but the outer layer
      // of the front wall takes much longer to recover than the inner layer,
      // which is the T wave the wrong way up in the leads facing it
      for (let t = 0; t < N; t++) {
        const z = territory(A, t, 'anterior');
        if (z && A.tf[t] > WEL.tf) apdF[t] *= z === 2 ? WEL.apd : WEL.border;
      }
    }
    if (cnd === 'hypoth') {
      // the colder the muscle, the longer phase 1 holds the top of the action
      // potential down before the dome brings it back, and the outer layer
      // holds it down much longer than the inner: that difference, right after
      // the QRS, is the J wave. Conduction and recovery both run slow with it.
      for (let t = 0; t < N; t++) {
        if (ven(t)) {
          if (A.tf[t] > HYP.tf) ntc[t] = HYP.notch * (A.tf[t] - HYP.tf) / (1 - HYP.tf) * (A.isRV[t] ? HYP.rv : 1);
          apdF[t] *= HYP.apd; slow[t] *= HYP.slowV;
        } else if (comp[t] === 1) slow[t] *= HYP.slowA;
      }
      Object.values(A.conduction.cables).forEach(c => c.ids.forEach(v => { slow[v] *= HYP.slowPk; }));
    }
    if (cnd === 'dig') {
      // every ventricular action potential is short (the short QT), the AV
      // node conducts more slowly (the long PR), and the plateau of the inner
      // layer falls away instead of holding, which is the ST segment sagging
      // down from the J point into the T wave. The short action potential and
      // the slow AV node are what digoxin is known to do; which layer's
      // plateau gives the sag is not settled, and the inner layer is this
      // model's assumption, the same one it makes for ischaemia there.
      for (let t = 0; t < N; t++) if (ven(t)) {
        apdF[t] *= DIG.apd;
        if (A.tf[t] < DIG.tf) dropF[t] = DIG.drop;
      }
      A.AVN.forEach(v => { slow[v] *= DIG.avn; });
    }
    if (cnd === 'brugada') {
      // outer layer of the right ventricular outflow tract: its action
      // potential loses its dome (low) and recovers late, so V1 and V2 show
      // coved ST elevation running into an inverted T wave
      for (let t = 0; t < N; t++) if (ven(t) && A.tf[t] > BRU.tf && (A.isRV[t] || segD(A.pos[t], RVOT_A, RVOT_B) < RVOT_R + 0.4) && A.sN[t] < BRU.sN && A.pos[t][2] > BRU.z) { amp[t] *= BRU.amp; apdF[t] *= BRU.apd; }
    }

    // ---- substrate for re-entry
    const patch = (t, s) => { const g = A.gi[t]; return hash01(Math.floor(g[0] / s) * 977 + Math.floor(g[1] / s) * 131 + Math.floor(g[2] / s) * 7); };
    const tractIds = [].concat(...Object.values(A.conduction.tracts).map(c => c.ids));
    // fibrillating atria (AF, and VF with the atria fibrillating too)
    const atrFib = rhythm === 'af' || (rhythm === 'vf' && vfAtria === 'af');
    // how unevenly each link between two atrial cells conducts (1 = normal):
    // patchy fibrosis makes conduction jagged, so waves break up and wander
    const jag = (a, b) => 1 + 6 * Math.pow(hash01(Math.min(a, b) * 92821 + Math.max(a, b) + 7), 3);
    if (atrFib) {
      // remodelled atria: short, patchy action potentials, slow and jagged
      // conduction, so waves block in places, turn, split and collide
      for (let t = 0; t < N; t++) if (comp[t] === 1) { apdF[t] = 0.5 * (0.6 + 0.8 * patch(t, 3)); slow[t] = 2.2; }
      tractIds.forEach(v => { apdF[v] = 0.5 * (0.6 + 0.8 * hash01(v * 17 + 3)); slow[v] = 2.2; });
      eJit = new Float32Array(eTo.length).fill(1);
      for (let a = 0; a < N; a++) if (comp[a] === 1) for (let e = eStart[a]; e < eStart[a + 1]; e++) { const b = eTo[e]; if (b < N && comp[b] === 1) eJit[e] = jag(a, b); }
    }
    if (rhythm === 'af') {
      // the AV node is bombarded and filters most impulses; how long it stays
      // refractory sets the average ventricular rate (drugs, age, tone), and
      // impulses that half-enter it vary that from beat to beat (concealed
      // conduction), which makes the rhythm irregularly irregular
      A.AVN.forEach(v => { apdF[v] = AF_AVN(afRate); });
      floorRel = true;
    }
    if (rhythm === 'aflut') {
      // diseased atria: somewhat slower conduction and shorter action potentials
      for (let t = 0; t < N; t++) if (comp[t] === 1) { slow[t] = 1.3; apdF[t] = 0.85; }
      tractIds.forEach(v => { slow[v] = 1.3; apdF[v] = 0.85; });
      // AV conduction ratio: the longer the AV node stays refractory, the more
      // flutter waves it blocks
      if (flutRatio !== 'var') A.AVN.forEach(v => { erpX[v] = FLUT_ERP[flutRatio] || 0; });
    }
    if (rhythm === 'vf') {
      // ischaemic, unstable ventricles: patchy action potentials that shorten
      // steeply when a cell gets little rest, so waves break up into wavelets
      // coarse VF: a few large wavefronts; fine VF: more, smaller, weaker ones
      const f = 1 - vfCoarse;
      for (let t = 0; t < N; t++) if (comp[t] === 2) {
        apdF[t] *= 0.9 * (0.7 + 0.6 * patch(t, 4)) * (1 - 0.12 * f); slow[t] = (1.3 + 0.5 * f) * VF_SLOW;
        tauF[t] = 1;
      }
      floorRel = true;
    }

    // ---- electrode weights (scar faces removed)
    const elec = pt ? placeElectrodes(A.pos, comp, pt) : A.elec;
    const W = buildWeights(A, (inf !== 'none' && stage === 'old') || painted ? dead : null, elec, pt);

    // ---- pacemakers: each fires a node on its own timer, reset when that node
    // is reached by a wave from elsewhere (as real pacemaker cells are)
    const pms = [];
    const addPM = (node, interval, opts) => { const p = Object.assign({ node, interval, next: 0, jitter: 0 }, opts || {}); pms.push(p); return p; };
    // the sinus node. In sinus arrhythmia its rate rises and falls with the
    // breath; in sinus pause it simply misses a beat now and then, and if the
    // gap runs long enough the junction below escapes on its own.
    if (rhythm !== 'asys' && rhythm !== 'quiet' && rhythm !== 'junct' && rhythm !== 'agonal' && !(rhythm === 'vf' && vfAtria === 'af') && !(rhythm === 'vt' && !vtSinus)) {
      const o = { next: 20, reset: true };
      if (rhythm === 'sarrh') o.breathe = sc.swing == null ? 0.22 * vary(9, 0.25) : sc.swing;
      if (rhythm === 'spause') o.skipP = sc.pauseOdds == null ? 0.12 : sc.pauseOdds;
      addPM(A.sa, 60000 / (SA_UNDER[rhythm] || rate), o);
    }
    // junctional escape (His) and ventricular escape (Purkinje): slow, and
    // overdriven by any faster rhythm. A suppressed escape pacemaker needs a
    // while to warm up (overdrive suppression), so its first beat after being
    // reset comes later than its steady rate.
    if (rhythm !== 'asys' && rhythm !== 'quiet' && rhythm !== 'agonal') {
      // in complete heart block the escape rate can be chosen: 40 and over is
      // taken as a junctional escape, under 40 as a ventricular one
      const jR = rhythm === 'chb' ? (escRate >= 40 ? escRate : 0) : rhythm === 'junct' ? rate : 42;
      const vR = rhythm === 'chb' && escRate < 40 ? escRate : 30;
      if (jR) addPM(A.HIS, 60000 / jR, rhythm === 'junct' ? { next: 300, reset: true } : { next: 60000 / jR, reset: true, suppress: 1.35 });
      if (rhythm === 'junct' || (rhythm === 'chb' && jR)) markAt(A.conduction.hisPt, 'focus', 'Junctional escape, ' + Math.round(jR) + '/min');
      // ventricular escape from the end of the left posterior fascicle, where
      // it joins the Purkinje network
      const lpf = A.conduction.cables.lbPost.ids;
      addPM(lpf[lpf.length - 1], 60000 / vR, { next: 60000 / vR, reset: true, suppress: 1.35 });
      if (rhythm === 'chb' && !jR) markAt(A.conduction.cables.lbPost.pts[A.conduction.cables.lbPost.pts.length - 1], 'focus', 'Ventricular escape, ' + Math.round(vR) + '/min');
    }
    // focal sites in the ventricles
    const focus = (score) => { let best = -1, bs = -1e9; for (let t = 0; t < N; t++) { if (comp[t] !== 2 || dead[t]) continue; const s = score(t); if (s > bs) { bs = s; best = t; } } return best; };
    if (rhythm === 'pvc') {
      // a ventricular focus that fires early after a sinus beat: every nth
      // beat, or now and then at random
      const f = focus(t => -Math.abs(A.sN[t] - (0.55 + 0.35 * focusPick)) * 3 - Math.abs(A.tf[t] - 0.5) + (A.pos[t][0] > 1.5 ? 1 : 0) - Math.abs(A.pos[t][2] + 1.5) * 0.5);
      pms.push({ node: f, coupled: true, coupling: pvcEarly, every: pvcEvery, pair: pvcPair, pairGap: PAIR_GAP * vary(7, 0.08), count: 0, next: Infinity });
      markAt(A.pos[f], 'focus', 'Ventricular ectopic focus');
    }
    if (rhythm === 'vt') {
      // automatic focus in the inferolateral left ventricle (170/min unless set)
      // where the focus sits decides what the VT looks like, so no two are alike.
      // It can sit anywhere in the muscle, including right against a fibre:
      // what keeps the beat from being handed straight to the network is that
      // a narrow wavefront cannot drive a fibre. About a quarter of people
      // have it on the right, which is roughly how often VT starts there.
      const right = focusPick < 0.25;
      const f = focus(t => (right === !!A.isRV[t] ? 0 : -99)
        - Math.abs(A.sN[t] - (0.3 + 0.5 * focusPick)) * 2
        - Math.abs(A.tf[t] - 0.4) * 6
        - A.pos[t][1] * 0.3 + A.pos[t][0] * (focusPick < 0.5 ? -0.2 : 0.2));
      addPM(f, 60000 / vtRate, { next: 400 });
      markAt(A.pos[f], 'focus', 'VT focus, ' + Math.round(vtRate) + '/min');
      // an automatic focus fires as soon as its own cells can
      thr[f] = 0.15; { const L = A.faceNb[f]; for (let q = 0; q < L.length; q += 2) thr[L[q]] = 0.15; }
    }
    if (rhythm === 'agonal') {
      // a dying heart: nothing above the ventricles is firing, and one slow
      // focus deep in the muscle sends a broad, low complex every few seconds
      const f = focus(t => -Math.abs(A.sN[t] - 0.75) * 2 - Math.abs(A.tf[t] - 0.5) - Math.abs(A.pos[t][0] + 0.5) * 0.2);
      addPM(f, 60000 / Math.max(6, rate), { next: 500 });
      markAt(A.pos[f], 'focus', 'Dying ventricular focus');
      thr[f] = 0.15; { const L = A.faceNb[f]; for (let q = 0; q < L.length; q += 2) thr[L[q]] = 0.15; }
      for (let t = 0; t < N; t++) if (comp[t] === 2) { slow[t] *= 1.5; amp[t] *= 0.55; apdF[t] *= 1.1; }
    }
    // Torsades: the source itself travels, a step round the ventricles each
    // beat, so the heart's vector turns with it. The places are an even ring
    // round the middle of the ventricles, square to their long axis: find the
    // middle of that band first, then the points out at its own radius.
    let tdpRing = null;
    if (rhythm === 'tdp') {
      const ph = pt ? rnd(pt.seed, 140) * Math.PI * 2 : 0.7;
      const back = pt && rnd(pt.seed, 141) < 0.5 ? -1 : 1;    // which way it turns
      const u = norm(cross(AX, [0, 1, 0])), w = norm(cross(AX, u));
      let c = [0, 0, 0], cn = 0, rr = 0;
      for (let t = 0; t < N; t++) if (comp[t] === 2 && Math.abs(A.sN[t] - 0.45) < 0.12) { c = add(c, A.pos[t]); cn++; }
      c = mul(c, 1 / Math.max(1, cn));
      for (let t = 0; t < N; t++) if (comp[t] === 2 && Math.abs(A.sN[t] - 0.45) < 0.12) {
        const v = sub(A.pos[t], c); rr += Math.hypot(dot(v, u), dot(v, w));
      }
      rr = (rr / Math.max(1, cn)) * 1.25;
      tdpRing = [];
      for (let k = 0; k < TDP_SITES; k++) {
        const a = ph + back * k * 2 * Math.PI / TDP_SITES;
        const aim = add(c, mul(add(mul(u, Math.cos(a)), mul(w, Math.sin(a))), rr));
        tdpRing.push(focus(t => -len(sub(A.pos[t], aim)) - Math.abs(A.sN[t] - 0.45) * 1.5));
      }
      for (const f of tdpRing) { thr[f] = 0.15; const L = A.faceNb[f]; for (let q = 0; q < L.length; q += 2) thr[L[q]] = 0.15; }
      tdpRing.forEach((f, k) => markAt(A.pos[f], 'focus', k ? '' : 'The source steps round this ring, a place a beat'));
    }
    let pvtRing = null;
    if (rhythm === 'pvt') {
      // the places the circling wave can break out of: an even ring round the
      // middle of the ventricles, square to their long axis. Find the middle of
      // that band first, then the points out at its own radius.
      const ph = pt ? rnd(pt.seed, 142) * Math.PI * 2 : 0.7;
      const back = pt && rnd(pt.seed, 143) < 0.5 ? -1 : 1;    // which way it circles
      const u = norm(cross(AX, [0, 1, 0])), w = norm(cross(AX, u));
      let c = [0, 0, 0], cn = 0, rr = 0;
      for (let t = 0; t < N; t++) if (comp[t] === 2 && Math.abs(A.sN[t] - 0.45) < 0.12) { c = add(c, A.pos[t]); cn++; }
      c = mul(c, 1 / Math.max(1, cn));
      for (let t = 0; t < N; t++) if (comp[t] === 2 && Math.abs(A.sN[t] - 0.45) < 0.12) {
        const v = sub(A.pos[t], c); rr += Math.hypot(dot(v, u), dot(v, w));
      }
      rr = (rr / Math.max(1, cn)) * 1.25;
      pvtRing = [];
      for (let k = 0; k < PVT_SITES; k++) {
        const a = ph + back * k * 2 * Math.PI / PVT_SITES;
        const aim = add(c, mul(add(mul(u, Math.cos(a)), mul(w, Math.sin(a))), rr));
        pvtRing.push(focus(t => -len(sub(A.pos[t], aim)) - Math.abs(A.sN[t] - 0.45) * 1.5));
      }
      for (const f of pvtRing) { thr[f] = 0.15; const L = A.faceNb[f]; for (let q = 0; q < L.length; q += 2) thr[L[q]] = 0.15; }
      pvtRing.forEach((f, k) => markAt(A.pos[f], 'focus', k ? '' : 'The circling wave breaks out somewhere on this ring'));
    }
    if (rhythm === 'aivr') {
      // a slow automatic focus in the left ventricle, a little faster than
      // the sinus node, so it takes over; sinus beats that get in first
      // reset it (capture and fusion beats)
      const f = focus(t => -Math.abs(A.sN[t] - (0.3 + 0.5 * focusPick)) * 2 - Math.abs(A.tf[t] - 0.3) - A.pos[t][1] * 0.3 + A.pos[t][0] * (focusPick < 0.5 ? -0.2 : 0.2));
      addPM(f, 60000 / rate, { next: 500, reset: true });
      markAt(A.pos[f], 'focus', 'Idioventricular focus, ' + Math.round(rate) + '/min');
      thr[f] = 0.15; { const L = A.faceNb[f]; for (let q = 0; q < L.length; q += 2) thr[L[q]] = 0.15; }
    }
    // implanted pacemaker leads: right atrial appendage and right ventricular
    // apex. Each senses its own chamber (a beat reaching the lead tip resets
    // it) and paces with a spike when nothing has come in time.
    const raa = (() => { let b = -1, bd = 1e9; for (let t = 0; t < N; t++) if (comp[t] === 1) { const d = len(sub(A.pos[t], RAA_PT)); if (d < bd) { bd = d; b = t; } } return b; })();
    const rvApex = (() => { let b = -1, bs = -1e9; for (let t = 0; t < N; t++) if (A.rvEndo[t] && !dead[t] && A.sN[t] > bs) { bs = A.sN[t]; b = t; } return b; })();
    // what can go wrong with a pacemaker: the spike lands but the chamber
    // doesn't follow (no capture), the box can't see the patient's own beats
    // so it paces on top of them (no sensing), or it sees noise as beats and
    // holds its own, leaving pauses (oversensing)
    const PF = { noCapture: fault === 'capture', reset: fault !== 'sense', skipP: fault === 'over' ? 0.45 : 0 };
    if (rhythm === 'aai' || rhythm === 'ddd') { addPM(raa, 60000 / rate, Object.assign({ next: 300, spike: true }, PF)); markAt(A.pos[raa], 'focus', 'Atrial lead paces here'); }
    if (rhythm === 'vvi') { addPM(rvApex, 60000 / rate, Object.assign({ next: 500, spike: true }, PF)); markAt(A.pos[rvApex], 'focus', 'Ventricular lead paces here'); }
    // DDD: the ventricular lead paces a set time after each atrial beat
    // (paced or sensed) unless the ventricles get there first
    if (rhythm === 'ddd') { addPM(rvApex, Infinity, Object.assign({ next: Infinity, trig: raa, delay: PACE_AV, spike: true }, PF, { reset: fault !== 'sense' })); markAt(A.pos[rvApex], 'focus', 'Ventricular lead paces here'); }
    // WPW: an accessory pathway joining an atrium to a ventricle across one of
    // the valve rings. It conducts with no AV-nodal delay, so the ventricles
    // start early (short PR) from there and the wave creeps through ordinary
    // muscle (the slurred delta wave) until the normal wave arrives through
    // the His-Purkinje system. Where it crosses decides the delta wave's
    // pattern across the leads, so each person gets their own site: the
    // reference heart keeps the left free wall, and a seed picks one of the
    // four, turned a little way around the ring either side.
    let apA = -1, apV = -1, apSite = 'left free wall', apERP = AP_ERP, apLast = -1e9;
    if (cnd === 'wpw') {
      let dir = AP_DIR, side = 'l';
      if (pt && pt.seed) {
        const u = rnd(pt.seed, 108);
        let acc = 0;
        for (const st of AP_SITES) { acc += st.p; if (u < acc || st === AP_SITES[AP_SITES.length - 1]) { dir = st.dir; side = st.side; apSite = st.name; break; } }
        const a = spread(pt.seed, 109, 0.42);    // turn around the ring, radians
        const c = Math.cos(a), sn = Math.sin(a);
        dir = [dir[0] * c + dir[2] * sn, dir[1] + spread(pt.seed, 110, 0.1), -dir[0] * sn + dir[2] * c];
      }
      dir = norm(dir);
      const onSide = side === 'r' ? (t => A.isRV[t] || A.rvSeptal[t]) : (t => !A.isRV[t]);
      let bs = -1e9;
      for (let t = 0; t < N; t++) if (comp[t] === 2 && onSide(t) && A.sN[t] < 0.12 && A.tf[t] > 0.5) { const s2 = dot(A.pos[t], dir); if (s2 > bs) { bs = s2; apV = t; } }
      // the strand crosses the groove at a slant, so the atrial end sits a
      // little way around the ring from the ventricular end
      const tan = norm(cross([0, 1, 0], dir));
      const aim = add(A.pos[apV], mul(tan, pt && pt.seed ? spread(pt.seed, 111, 0.9) : 0));
      // A pathway has a refractory period of its own, like any other muscle.
      // How short it is decides how fast the ventricles can be driven if the
      // atria ever fibrillate, which is what makes one person's pathway
      // dangerous and another's not.
      if (pt && pt.seed) apERP = Math.round(AP_ERP + spread(pt.seed, 112, 60));
      let bd = 1e9;
      for (let t = 0; t < N; t++) if (comp[t] === 1) { const d = len(sub(A.pos[t], aim)); if (d < bd) { bd = d; apA = t; } }
    }
    if (atrFib) {
      // several sites (the pulmonary veins, the left atrial appendage, the
      // venae cavae) firing irregularly, so the waves start in a different
      // place each time and collide. This heart's atria are too coarse to hold
      // many self-sustaining wavelets on their own.
      const near = pt => { let b = -1, bd = 1e9; for (let t = 0; t < N; t++) if (comp[t] === 1) { const d = len(sub(A.pos[t], pt)); if (d < bd) { bd = d; b = t; } } return b; };
      [LM.RSPV, LM.LIPV, LM.RIPV, LM.LAA, LM.SVC, add(LM.IVC, [0.5, 1.5, 0])]
        .forEach((pt, k) => { const v = near(pt); addPM(v, 140 + 13 * k, { next: 320 + 37 * k, jitter: 70 }); markAt(A.pos[v], 'focus', k ? '' : 'Atrial sites firing out of step'); });
    }
    if (rhythm === 'aflut') {
      // Flutter is a wave circling the tricuspid valve ring at about 300/min.
      // This heart is too small and coarse to hold that circuit by itself, so
      // the circuit's exit point, low in the right atrium by the septum, is
      // driven at the circuit's rate: the atria are then activated upward from
      // there every 200 ms, which gives the saw-tooth in the inferior leads.
      addPM(A.ctiVox, 60000 / flutRate, { next: 400 });
      markAt(A.pos[A.ctiVox], 'focus', 'Flutter circuit leaves here, ' + Math.round(flutRate) + '/min');
    }
    // pacemakers placed by hand: reset by any wave that reaches them first,
    // as real pacemaker cells are, so the fastest one takes over
    const addPacer = (node, perMin, t0) => addPM(node, 60000 / perMin, { next: t0, reset: true });
    (sc.pacers || []).forEach((p, k) => addPacer(p.node, p.rate, 300 + 97 * k));
    // starting manoeuvres for re-entry (a premature beat), the way these
    // rhythms start in real hearts
    const kicks = [];
    // a premature atrial beat 40% of a cycle after the second sinus beat
    if (rhythm === 'svt') kicks.push({ t: 20 + 1.4 * 60000 / rate, node: A.spVox, type: 'pac' });
    // torsades: start watching for a beat that lands on a T wave
    if (rhythm === 'vf') {
      // where the first two spinning waves start, which sets how this VF runs
      const j = k => pt ? spread(pt.seed, 110 + k, 0.5) : 0;
      kicks.push({ t: 200, type: 'rotor', c: [1.5 + j(0), -1.0 + j(1), 1.2 + j(2)] },
        { t: 260, type: 'rotor2', c: [-0.5 + j(3), -2.0 + j(4), -1.0 + j(5)] });
      // whether wavelets keep breaking up is a knife edge, and from some
      // starting points they all die out within a second, which would leave
      // the sinus beats coming through as if nothing had happened. So keep
      // watching: if the ventricles fall quiet, start another wave somewhere
      // else. The shock switches this off, so defibrillation still works.
      kicks.push({ t: 420, type: 'vfwatch', n: 0 });
    }
    if (rhythm === 'pvt') kicks.push({ t: 300, type: 'pvt', i: 0, cyc: 60000 / pvtRate });
    if (rhythm === 'tdp') kicks.push({ t: 300, type: 'tdp', i: 0, cyc: 60000 / tdpRate });
    // a defibrillator shock at sc.shockAt: every cell that can fire is
    // depolarised at the same moment, so no wave has anywhere left to go and
    // whatever was running stops. The heart is silent until then, and the
    // sinus node (depolarised by the shock too) takes a pause before its first
    // beat, which is the flat line after a shock.
    const shockAt = sc.shockAt == null ? null : sc.shockAt, shockPause = sc.shockPause || 1500;
    let vfWatch = rhythm === 'vf';   // VF is kept alight until a shock stops it
    const afterShock = T => (vfWatch = false, pms.forEach(p => {
      if (!isFinite(p.next) || !p.interval) return;
      p.next = p.node === A.sa ? T + shockPause : Math.max(p.next, T + p.interval * (p.suppress || 1));
      p.hold = p.next;   // the shock's own wave reaching it doesn't bring its beat forward
    }));
    if (shockAt !== null) { kicks.push({ t: shockAt, type: 'shock' }); afterShock(shockAt); }

    // PVCs now and then: after a sinus beat, about one time in six, never
    // within 3 s of the last one, at random
    const occPVC = (p, t) => !(t - (p.lastFire || -1e9) < 3000) && hash01(Math.floor(t) * 7 + 13) < 0.18;
    const pvcDue = (p, t) => p.every === 'occ' ? occPVC(p, t) : p.count % p.every === 0;
    // what happens to pacemakers and pacing leads when node i fires at t
    // (self: the pacemaker on it just fired it)
    function pmsOnFire(i, t, isSelf) {
      for (const p of pms) {
        if (p.trig === i) p.next = t + p.delay;                   // DDD: atrial beat starts the AV delay
        if (p.node !== i) continue;
        if (p.reset && !isSelf(p)) p.next = Math.max(t + p.interval * (p.suppress || 1), p.hold || 0);
        if (p.trig !== undefined && !isSelf(p)) p.next = Infinity;   // ventricular beat sensed: no pacing this time
        if (p.coupled) {
          p.count++;
          if (p.train) {
            // a short run of beats and then two early ones: how flutter starts
            // in life, and how a burst of atrial ectopy starts it
            if (p.count < p.train) p.next = t + p.s1;
            else if (p.count === p.train) p.next = t + p.s2;
            else if (p.count === p.train + 1) p.next = t + p.s3;
            else p.next = Infinity;
          } else if (pvcDue(p, t)) p.next = t + p.coupling;
        }
      }
      // WPW: the accessory pathway hands the atrial wave straight to the
      // ventricle, unless it is still spent from the last one it carried
      if (i === apA && t - apLast >= apERP) { apLast = t; kicks.push({ t: t + AP_DELAY, node: apV, type: 'pac' }); }
    }

    // ---- signal machinery: event bins convolved with the edges of the action potential
    const RING = 4096, RM = RING - 1;
    // upstrokes are kept apart for atria and ventricles, as are recoveries, so
    // the display can show the atria's and the ventricles' share of the ECG apart
    const upA = [], upV = [], dnA = [], dnV = [], slB = [];
    for (let c = 0; c < NCH; c++) { upA.push(new Float64Array(RING)); upV.push(new Float64Array(RING)); dnA.push(new Float64Array(RING)); dnV.push(new Float64Array(RING)); slB.push(new Float64Array(RING)); }
    const kern = (s, K) => { const g = new Float64Array(2 * K + 1); const L = x => 1 / (1 + Math.exp(-x / s)); for (let k = -K; k <= K; k++) g[k + K] = L(k + 0.5) - L(k - 0.5); return g; };
    const KU = 10, KA = Math.ceil(DOWN_TAU[0] * 7), KV = Math.ceil(DOWN_TAU[1] * 7);
    const gU = kern(UP_S, KU), gA = kern(DOWN_TAU[0], KA), gV = kern(DOWN_TAU[1], KV);
    const KMAX = Math.max(KU, KA, KV);
    if (KMAX + 2 > LAG) throw new Error('LAG too short for the repolarisation kernel');
    // a very slow leak back to baseline (time constant 20 s) stops rounding
    // errors building up over a long run; far slower than any real signal
    const LEAK = 1 - 1 / 20000;
    const phiA = new Float64Array(NCH), phiV = new Float64Array(NCH), slope = new Float64Array(NCH);
    const outBuf = [], outA = [], outV = [];
    for (let c = 0; c < NCH; c++) { outBuf.push(new Float32Array(RING)); outA.push(new Float32Array(RING)); outV.push(new Float32Array(RING)); }
    // pacing spikes: a 2 ms pulse from the lead tip, seen at each electrode
    // as that spot's weight (so its size and sign differ from lead to lead),
    // scaled so the tallest lead shows about SPIKE_MV
    const spkA = [], spkV = [];
    for (let c = 0; c < NCH; c++) { spkA.push(new Float32Array(RING)); spkV.push(new Float32Array(RING)); }
    const spkK = new Map();
    function addSpike(node, t) {
      let k = spkK.get(node);
      if (k === undefined) {
        const w = c => W[c][node], RA = w(0), LA = w(1), LL = w(2), wct = (RA + LA + LL) / 3;
        const L = [LA - RA, LL - RA, LL - LA, RA - (LA + LL) / 2, LA - (RA + LL) / 2, LL - (RA + LA) / 2];
        for (let c = 3; c < 9; c++) L.push(w(c) - wct);
        const mx = Math.max(...L.map(Math.abs)) || 1;
        k = SPIKE_MV / ((gainRef.gain || 1) * mx); spkK.set(node, k);
      }
      const B = kind[node] === K_ATR ? spkA : spkV, f = Math.floor(t);
      paceLog.push(f);
      for (let c = 0; c < 9; c++) { const v = W[c][node] * k; B[c][f & RM] += v; B[c][(f + 1) & RM] += v; }
    }
    const addSpikeOut = ti => {
      for (let c = 0; c < 9; c++) {
        const a = spkA[c][ti], v = spkV[c][ti];
        if (a || v) { outA[c][ti] += a; outV[c][ti] += v; outBuf[c][ti] += a + v; spkA[c][ti] = 0; spkV[c][ti] = 0; }
      }
    };
    // how many atrial and ventricular muscle cells started their upstroke in
    // each ms (tagged with the ms, so old laps of the ring don't count)
    const actTag = new Int32Array(RING).fill(-1), actA = new Uint16Array(RING), actV = new Uint16Array(RING);
    const markAct = (t, ven) => {
      const f = Math.floor(t), s = f & RM;
      if (actTag[s] !== f) { actTag[s] = f; actA[s] = 0; actV[s] = 0; }
      if (ven) { if (actV[s] < 65535) actV[s]++; } else if (actA[s] < 65535) actA[s]++;
    };
    let outT = 0;                                       // next ms of ECG to produce
    // book a change of slope for one cell at time t (the plateau's own tilt)
    const addSlope = (i, t, s) => {
      const ti = Math.floor(t) & RM;
      for (let c = 0; c < NCH; c++) { const w = W[c][i] * s; if (w) slB[c][ti] += w; }
    };
    const binAdd = (B, t, i, s) => {
      const f = Math.floor(t), a = t - f, i0 = f & RM, i1 = (f + 1) & RM;
      for (let c = 0; c < NCH; c++) { const w = W[c][i] * s; if (w) { B[c][i0] += w * (1 - a); B[c][i1] += w * a; } }
    };

    // ---- event queue
    const heap = new Heap();
    const finQ = []; let finHead = 0;                   // cells waiting to settle recovery (FIFO)
    let simT = 0;
    const ventLog = [], atrLog = [], refLog = [];   // refLog: one atrial cell, for the atrial rate when waves overlap
    const paceLog = [];                             // when a pacing spike went out, for the monitor's pace marks
    let hisCount = 0, flutK = 0;
    let waveStart = -1e9, lastVentFire = -1e9;      // start of the current ventricular wave

    function schedule(j, t, r) {
      if (dead[j] || t < refEnd[j] || t >= pend[j]) return;
      pend[j] = t; rwPend[j] = r ? 1 : 0; heap.push(t, j);
    }

    function fire(i, t) {
      if (dead[i] || t < refEnd[i]) return false;
      const k = kind[i], P = KIND[k];
      let DI = t - lastRep[i]; if (DI < 0) DI = 0;
      // Mobitz II: the diseased His bundle fails every nth time (4 = 4:3).
      // 2:1 and high-grade block: only every nth impulse gets through.
      if (rhythm === 'mobitz2' && i === A.HIS) { hisCount++; if (hisCount % mzRatio === 0) { refEnd[i] = t + 50; pend[i] = Infinity; return false; } }
      if (rhythm === 'avb2' && i === A.HIS) { hisCount++; if (hisCount % mzRatio !== 0) { refEnd[i] = t + 50; pend[i] = Infinity; return false; } }
      let apd = P.apd * apdF[i] * (1 - P.a * restA[i] * Math.exp(-DI / (P.tau * tauF[i])));
      if (k === K_VEN) {
        if (t - lastVentFire > 120) waveStart = t;
        lastVentFire = t;
        apd -= etK * Math.min(ET_MAX, t - waveStart);
      }
      // no cell repolarises faster than about a third of its full duration
      { const fl = floorRel ? Math.max(60, 0.35 * P.apd * Math.min(1, apdF[i])) : 0.35 * P.apd; if (apd < fl) apd = fl; }
      { const k = (hIdx[i] + 1) % HN; hIdx[i] = k; hAct0[i * HN + k] = t; hRep0[i * HN + k] = t + apd; }
      if (i < N) {
        prevAct[i] = lastAct[i]; prevRep[i] = lastRep[i];
        // upstroke height: from wherever the cell had recovered to, up to the plateau
        const res = lastRep[i] > -1e8 ? 1 / (1 + Math.exp((t - lastRep[i]) / DOWN_TAU[k])) : 0;
        const h = 1 - res; hAct[i] = h;
        const a = amp[i] * h * (k === K_ATR ? ATRIAL_WALL_FRACTION : 1);
        binAdd(k === K_ATR ? upA : upV, t, i, a);
        markAct(t, k === K_VEN);
        if (k === K_VEN) {
          const s = -PLATEAU_DROP * dropF[i] * a / apd; const ti = Math.floor(t) & RM;
          for (let c = 0; c < NCH; c++) { const w = W[c][i] * s; if (w) slB[c][ti] += w; }
          // phase 1: the top dips, then the dome brings it back to the
          // plateau. The two slopes cancel, so the plateau carries on from
          // where it would have been and the rest of the bookkeeping holds.
          if (ntc[i] > 0) {
            const d = ntc[i] * a, s1 = -d / NOTCH_DIP, s2 = d / NOTCH_RISE;
            addSlope(i, t, s1);
            addSlope(i, t + NOTCH_DIP, s2 - s1);
            addSlope(i, t + NOTCH_DIP + NOTCH_RISE, -s2);
          }
        }
        finQ.push(i, t, apd);
        if (k === K_VEN) ventLog.push(t); else { atrLog.push(t); if (i === A.ctiVox) refLog.push(t); }
      }
      if (rhythm === 'af' && i === A.AVN[0]) { const f = AF_AVN(afRate) * (0.7 + 0.6 * hash01(Math.floor(t) * 7 + 3)); A.AVN.forEach(v => { apdF[v] = f; }); }
      if (rhythm === 'aflut' && flutRatio === 'var' && i === A.AVN[0]) { const r = FLUT_VAR[flutK++ % FLUT_VAR.length]; A.AVN.forEach(v => { erpX[v] = FLUT_ERP[r]; }); }
      rw[i] = rwPend[i]; rwPend[i] = 0;
      lastAct[i] = t; trP[i] = t + apd; lastRep[i] = t + apd; refEnd[i] = t + apd + P.margin + erpX[i];
      pend[i] = Infinity;
      passOn(i, t, 0);
      // pacemakers on this node are reset by it
      pmsOnFire(i, t, p => p.self);
      return true;
    }

    // pass a wave on from node i along its links (only to nodes from minJ up)
    function passOn(i, t, minJ) {
      for (let e = eStart[i]; e < eStart[i + 1]; e++) {
        if (cut[e]) continue;
        const j = eTo[e]; if (j < minJ || dead[j]) continue;
        let d = eDel[e] * slow[j];
        if (eJit) d *= eJit[e];
        const kj = kind[j];
        if (t + d < refEnd[j]) continue;                // arrives while still refractory: blocked
        let DIj = t + d - lastRep[j]; if (DIj < 0) DIj = 0;
        // backwards into the AV node only when it has fully recovered, but a
        // wave from the ventricles always hides in its lowest cell (concealed conduction)
        // (a wave doesn't turn back up into the slow pathway it came down, so in
        // AV nodal re-entry the circuit runs one way without echo beats)
        if (eFlag[e] === 3 && DIj < (j === A.SP[1] ? 600 : retroDI) && !(rw[i] && j === A.AVN[2])) continue;
        if (eFlag[e] === 4) d += RIDGE_DELAY * Math.exp(-DIj / RIDGE_TAU);
        if (kj === K_AVN) d += avD1[j] * Math.exp(-DIj / avTau[j]) + avExtra[j];
        else d *= 1 + KIND[kj].cvR * Math.exp(-DIj / KIND[kj].cvTau);
        // muscle into a fibre: one block of muscle here stands for hundreds of
        // thousands of cells, and a narrow wavefront crossing it cannot drive
        // the fibre it touches. The fewer of the block's neighbours are just
        // behind the front, the longer the fibre takes to go.
        if (eFlag[e] === 2) {
          const L = A.faceNb[i]; let n = 0;
          for (let q = 0; q < L.length; q += 2) if (t - lastAct[L[q]] <= FRONT_MS) n++;
          if (n < FRONT_MIN) d += PMJ_RETRO_DELAY * (FRONT_MIN - n);
        }
        // a backwards wave leaves the network at only some junctions, late
        if (rw[i] && eFlag[e] === 1) { if (hash01(e * 3 + 1) >= RETRO_EXIT) continue; d += RETRO_EXIT_DELAY * (0.3 + 1.4 * hash01(e * 5 + 2)); }
        schedule(j, t + d, eFlag[e] === 2 || (rw[i] && i >= N && j >= N));
      }
    }

    // settle recovery time with the cell's neighbours, then book its repolarisation
    function finalize(i, ta, apd) {
      if (lastAct[i] !== ta) return;
      const L = A.smoothNb[i]; let sw = 0, st = 0;
      for (let q = 0; q < L.length; q += 2) {
        const m = L[q]; if (dead[m]) continue;
        if (Math.abs(lastAct[m] - ta) > 60) continue;  // only cells in the same wave
        sw += L[q + 1]; st += L[q + 1] * trP[m];
      }
      const tr = sw > 0 ? st / sw : trP[i];
      lastRep[i] = tr; refEnd[i] = tr + KIND[kind[i]].margin;
      hRep0[i * HN + hIdx[i]] = tr;
      const k = kind[i], a = amp[i] * hAct[i] * (k === K_ATR ? ATRIAL_WALL_FRACTION : 1);
      // the plateau has sagged by exactly what the slope events booked
      const level = k === K_VEN ? a * (1 - PLATEAU_DROP * dropF[i] * (Math.floor(tr) - Math.floor(ta)) / apd) : a;
      binAdd(k === K_ATR ? dnA : dnV, tr, i, level);
      if (k === K_VEN) addSlope(i, tr, PLATEAU_DROP * dropF[i] * a / apd);
    }

    function doKick(kk) {
      if (kk.type === 'pac') { fire(kk.node, kk.t); return; }
      if (kk.type === 'shock') { for (let i = 0; i < M; i++) if (!dead[i]) fire(i, kk.t); afterShock(kk.t); return; }
      if (kk.type === 'tdp') {
        // the next beat starts one step further round, so the vector turns and
        // the complexes grow, shrink and flip: the twist. Where that place is
        // still recovering the beat starts at the next one a moment later.
        const ok = fire(tdpRing[kk.i % tdpRing.length], kk.t);
        kicks.push({ t: kk.t + (ok ? kk.cyc : 70), type: 'tdp', i: kk.i + 1, cyc: kk.cyc });
        return;
      }
      if (kk.type === 'pvt') {
        // each time round, the wave comes out a step further along the ring.
        // Where that place is still recovering it breaks out at the next one a
        // moment later instead, which is part of why the rate wanders.
        const ok = fire(pvtRing[kk.i % pvtRing.length], kk.t);
        kicks.push({ t: kk.t + (ok ? kk.cyc : 70), type: 'pvt', i: kk.i + 1, cyc: kk.cyc });
        return;
      }
      if (kk.type === 'vfwatch') {
        if (!vfWatch) return;
        if (kk.t - lastVentFire > 260) {
          const n = kk.n | 0, c0 = VF_SEEDS[n % VF_SEEDS.length];
          const q = k => spread((pt ? pt.seed : 1) + n * 101, 130 + k, 0.6);
          doKick({ t: kk.t, type: 'rotor', c: [c0[0] + q(0), c0[1] + q(1), c0[2] + q(2)] });
        }
        kicks.push({ t: kk.t + 200, type: 'vfwatch', n: (kk.n | 0) + 1 });
        return;
      }
      if (kk.type === 'rotor' || kk.type === 'rotor2') {
        // a premature stimulus meeting the tail of the previous wave: half of
        // a region is still refractory, so the new wave curls round its edge
        const c = kk.c || (kk.type === 'rotor' ? [1.5, -1.0, 1.2] : [-0.5, -2.0, -1.0]);
        const kc = kk.comp || 2, kr = kk.r || 3.2;
        for (let t = 0; t < N; t++) if (comp[t] === kc && !dead[t]) {
          const d = sub(A.pos[t], c); if (len(d) > kr) continue;
          if (d[1] > 0) { if (d[0] > 0) fire(t, kk.t); }
          else { refEnd[t] = kk.t + (kk.hold || 120); }
        }
      }
    }

    // run the events (wave arrivals, pacemakers, kicks) up to time tEnd
    function runEvents(tEnd) {
      for (;;) {
        // next event: wave arrival, pacemaker, kick or settling a recovery time
        let tn = heap.peek(), which = 0, pmI = -1, kI = -1;
        for (let q = 0; q < pms.length; q++) if (pms[q].next < tn) { tn = pms[q].next; which = 1; pmI = q; }
        for (let q = 0; q < kicks.length; q++) if (kicks[q].t < tn) { tn = kicks[q].t; which = 2; kI = q; }
        if (finHead < finQ.length && finQ[finHead + 1] + FIN_DELAY <= tn) { tn = finQ[finHead + 1] + FIN_DELAY; which = 3; }
        if (tn > tEnd) break;
        if (which === 3) {
          finalize(finQ[finHead], finQ[finHead + 1], finQ[finHead + 2]); finHead += 3;
          if (finHead > 30000) { finQ.splice(0, finHead); finHead = 0; }
          continue;
        }
        if (which === 2) { doKick(kicks.splice(kI, 1)[0]); continue; }
        if (which === 1) {
          const p = pms[pmI];
          if (p.coupled) {
            p.next = Infinity; p.lastFire = tn; fire(p.node, tn);
            // couplets: the focus goes again once, straight after itself
            if (p.pair && !p.inPair) { p.inPair = true; p.next = tn + p.pairGap; }
            else if (p.pair) { p.inPair = false; p.next = Infinity; }
            continue;
          }
          let iv = p.interval;
          if (p.jitter) iv += (hash01(Math.floor(tn) * 31 + p.node) - 0.5) * 2 * p.jitter;
          // sinus arrhythmia: the rate rises and falls with the breath
          if (p.breathe) iv *= 1 + p.breathe * Math.sin(2 * Math.PI * tn / BREATH);
          p.next = tn + iv;
          p.lastSelf = tn;
          // a sinus pause, or a pacemaker that sees noise and holds its beat
          if (p.skipP && hash01(Math.floor(tn) * 17 + 3 + p.node) < p.skipP) continue;
          if (p.spike) addSpike(p.node, tn);
          if (p.noCapture) continue;          // the spike lands but nothing follows it
          p.self = true; fire(p.node, tn); p.self = false;
          continue;
        }
        const i = heap.pop(), t = heap.lastKey;
        if (t !== pend[i]) continue;                  // superseded by an earlier arrival
        pend[i] = Infinity;
        fire(i, t);
      }
    }

    // advance the simulation to time tEnd (ms)
    function advance(tEnd) {
      runEvents(tEnd);
      simT = tEnd;
      // produce ECG samples that can no longer change
      while (outT <= simT - LAG) { step(outT); outT++; }
      if (ventLog.length > 200000) { ventLog.splice(0, 100000); }
      if (atrLog.length > 200000) { atrLog.splice(0, 100000); }
      if (refLog.length > 2000) { refLog.splice(0, 1000); }
      if (paceLog.length > 20000) { paceLog.splice(0, 10000); }
    }

    function step(t) {
      for (let c = 0; c < NCH; c++) {
        let da = 0, dv = 0;
        const UA = upA[c], UV = upV[c], DA = dnA[c], DV = dnV[c];
        for (let k = -KU; k <= KU; k++) { const q = (t - k) & RM; da += UA[q] * gU[k + KU]; dv += UV[q] * gU[k + KU]; }
        for (let k = -KA; k <= KA; k++) da -= DA[(t - k) & RM] * gA[k + KA];
        for (let k = -KV; k <= KV; k++) dv -= DV[(t - k) & RM] * gV[k + KV];
        slope[c] += slB[c][t & RM];
        phiA[c] += da; phiV[c] += dv + slope[c];
        const ti = t & RM;
        outA[c][ti] = phiA[c]; outV[c][ti] = phiV[c]; outBuf[c][ti] = phiA[c] + phiV[c];
        if (c === NCH - 1) addSpikeOut(ti);
        // clear bins no longer needed
        const old = (t - KMAX - 2) & RM; UA[old] = 0; UV[old] = 0; DA[old] = 0; DV[old] = 0; slB[c][(t - 2) & RM] = 0;
        phiA[c] *= LEAK; phiV[c] *= LEAK;
      }
    }

    // leads at an output time (must be within the last ~4 s produced)
    function leadsAt(t, out) {
      const b = outBuf, i = t & RM, g = gainRef.gain;
      const RA = b[0][i], LA = b[1][i], LL = b[2][i], wct = (RA + LA + LL) / 3;
      out = out || {};
      out.I = (LA - RA) * g; out.II = (LL - RA) * g; out.III = (LL - LA) * g;
      out.aVR = (RA - (LA + LL) / 2) * g; out.aVL = (LA - (RA + LL) / 2) * g; out.aVF = (LL - (RA + LA) / 2) * g;
      out.V1 = (b[3][i] - wct) * g; out.V2 = (b[4][i] - wct) * g; out.V3 = (b[5][i] - wct) * g;
      out.V4 = (b[6][i] - wct) * g; out.V5 = (b[7][i] - wct) * g; out.V6 = (b[8][i] - wct) * g;
      return out;
    }
    function vecAt(t) { const i = t & RM, g = gainRef.gain; return [outBuf[9][i] * g, outBuf[10][i] * g, outBuf[11][i] * g]; }
    // For the display only. Whether atrial (bit 1) or ventricular (bit 2)
    // muscle is depolarising at time t: a cell started its upstroke within the
    // last 8 ms or the next 3 (the upstroke's own width). Any other time with
    // a signal is recovery (repolarisation).
    function phaseAt(t) {
      let a = 0, v = 0;
      for (let u = Math.floor(t) - 8; u <= Math.floor(t) + 3; u++) { const s = u & RM; if (actTag[s] === u) { a += actA[s]; v += actV[s]; } }
      return (a ? 1 : 0) | (v ? 2 : 0);
    }
    // leads at time t made only from the parts asked for: sel.a / sel.v keep
    // the atria's / ventricles' share, sel.dep / sel.rep keep each share while
    // it is depolarising / repolarising
    function leadsAtSel(t, out, sel) {
      const ph = phaseAt(t), i = t & RM, g = gainRef.gain;
      const wa = sel.a && ((ph & 1) ? sel.dep : sel.rep) ? 1 : 0, wv = sel.v && ((ph & 2) ? sel.dep : sel.rep) ? 1 : 0;
      const e = c => wa * outA[c][i] + wv * outV[c][i];
      const RA = e(0), LA = e(1), LL = e(2), wct = (RA + LA + LL) / 3;
      out = out || {};
      out.I = (LA - RA) * g; out.II = (LL - RA) * g; out.III = (LL - LA) * g;
      out.aVR = (RA - (LA + LL) / 2) * g; out.aVL = (LA - (RA + LL) / 2) * g; out.aVF = (LL - (RA + LA) / 2) * g;
      out.V1 = (e(3) - wct) * g; out.V2 = (e(4) - wct) * g; out.V3 = (e(5) - wct) * g;
      out.V4 = (e(6) - wct) * g; out.V5 = (e(7) - wct) * g; out.V6 = (e(8) - wct) * g;
      out.vec = [e(9) * g, e(10) * g, e(11) * g];
      return out;
    }
    // the heart vector split into the atria's and the ventricles' share
    function vecParts(t) { const i = t & RM, g = gainRef.gain; return [outA[9][i] * g, outA[10][i] * g, outA[11][i] * g, outV[9][i] * g, outV[10][i] * g, outV[11][i] * g]; }

    // membrane voltage of a muscle voxel at time t (0 rest .. 1 plateau), -1 if dead
    function slotAt(i, t) {
      let best = -1, bt = -1e9;
      for (let k = 0; k < HN; k++) { const a = hAct0[i * HN + k]; if (a <= t && a > bt) { bt = a; best = k; } }
      return best;
    }
    function vmAt(i, t) {
      if (dead[i]) return -1;
      const k = slotAt(i, t); if (k < 0) return 0;
      const ta = hAct0[i * HN + k], tr = hRep0[i * HN + k];
      if (ta < -1e8) return 0;
      const up = 1 / (1 + Math.exp(-(t - ta) / UP_S)), dn = 1 / (1 + Math.exp((t - tr) / DOWN_TAU[kind[i]]));
      return up * dn * (i < N ? amp[i] : 1);
    }
    function sinceAct(i, t) { const k = slotAt(i, t); return k < 0 ? 1e9 : t - hAct0[i * HN + k]; }

    // the earliest time a new stimulus can still be shown in step with the
    // picture: an event can be booked a little behind the simulation, which
    // waits LAG ms before making the ECG
    const nextStimT = () => Math.max(simT - LAG + 30, outT + 30);
    // a stimulus to one spot now (a tap on the heart); returns when it happens
    function poke(i) { const t = nextStimT(); kicks.push({ t, node: i, type: 'pac' }); return t; }
    function pacer(i, perMin) { const t = nextStimT(); addPacer(i, perMin, t); return t; }

    return {
      poke, pacer,
      rhythm, rate, advance, leadsAt, vecAt, phaseAt, leadsAtSel, vecParts, vmAt, sinceAct, dead, amp, ventLog, atrLog, refLog, paceLog, infZone, LAG, patient: pt, elec,
      // WPW: where the accessory pathway runs, for the picture
      ap: apA >= 0 ? { a: apA, v: apV, delay: AP_DELAY, site: apSite } : null,
      // broken or slowed conduction, and where beats start that the sinus
      // node did not: for the picture only
      marks,
      get simT() { return simT; }, get outT() { return outT; },
    };
  }

  // Run an engine for a stretch and return every lead as arrays (mV).
  function recordLeads(A, gainRef, sc, warmMs, durMs) {
    const E = makeEngine(A, gainRef, sc);
    const out = {}; LEADS.forEach(l => { out[l] = new Float32Array(durMs); });
    const tmp = {};
    let t = 0;
    while (t < warmMs + durMs) {
      const tn = Math.min(t + 1000, warmMs + durMs);
      E.advance(tn + LAG);
      for (let u = Math.max(t, warmMs); u < tn; u++) {
        E.leadsAt(u, tmp);
        for (const l of LEADS) out[l][u - warmMs] = tmp[l];
      }
      t = tn;
    }
    return { E, leads: out };
  }

  // Measurements from a recorded stretch: rates, intervals and axis, taken from
  // the activation log of the heart itself (P = first atrial cell of an atrial
  // wave, QRS = first to last ventricular cell of a ventricular wave).
  function measure(rec, warmMs, durMs) {
    const E = rec.E, L = rec.leads;
    const groups = (log, gap) => { const s = Float64Array.from(log).sort(); const g = []; for (const t of s) { if (!g.length || t - g[g.length - 1][1] > gap) g.push([t, t, 1]); else { g[g.length - 1][1] = t; g[g.length - 1][2]++; } } return g; };
    const vg = groups(E.ventLog, 25), ag = groups(E.atrLog, 25);
    const inWin = g => g[0] >= warmMs && g[0] < warmMs + durMs;
    const vIn = vg.filter(inWin), aIn = ag.filter(inWin);
    const res = { vRate: 0, aRate: 0, PR: null, QRS: null, QT: null, QTc: null, axis: null, pAxis: null, tAxis: null, regular: true, chaotic: false };
    const rateOf = gs => { if (gs.length < 2) return 0; const span = gs[gs.length - 1][0] - gs[0][0]; return Math.round(60000 * (gs.length - 1) / span); };
    res.vRate = rateOf(vIn); res.aRate = rateOf(aIn);
    // when one atrial wave runs into the next (flutter in a large atrium) the
    // waves can't be told apart; count them at a single atrial cell instead
    if (aIn.some(g => g[1] - g[0] > 250) || (!aIn.length && E.refLog.length)) {
      const r = E.refLog.filter(t => t >= warmMs && t < warmMs + durMs).map(t => [t]);
      res.aRate = rateOf(r);
    }
    const longest = vIn.reduce((m, g) => Math.max(m, g[1] - g[0]), 0);
    if (!vIn.length) return res;
    // One long unbroken run of activation means the ventricles never rest:
    // fibrillation. The line sits well clear of an organised beat, because a
    // broad pre-excited or paced beat can take over 200 ms to spread.
    if (longest > 400) { res.chaotic = true; return res; }
    const rr = []; for (let q = 1; q < vIn.length; q++) rr.push(vIn[q][0] - vIn[q - 1][0]);
    if (rr.length > 1) { const mn = Math.min(...rr), mx = Math.max(...rr); res.regular = (mx - mn) < 0.12 * mx; }
    // a typical beat: the middle ventricular wave in the window
    const b = vIn[Math.floor(vIn.length / 2)];
    res.QRS = Math.round(b[1] - b[0]);
    const pBefore = ag.filter(g => g[0] < b[0] && b[0] - g[0] < 400).pop();
    if (pBefore && ['chb', 'vt', 'af', 'aflut', 'svt', 'vf', 'asys'].indexOf(E.rhythm) < 0) res.PR = Math.round(b[0] - pBefore[0]);
    // QT: from QRS start to the end of the T wave, read from the leads (last
    // moment any lead is more than 3% of its QRS size from baseline)
    const q0 = Math.round(b[0] - warmMs), q1 = Math.round(b[1] - warmMs);
    const nextV = vIn.find(g => g[0] > b[1] + 100);
    let lim = Math.min(durMs - 1, nextV ? Math.round(nextV[0] - warmMs) - 1 : durMs - 1);
    const nextA = ag.find(g => g[0] > b[1] + 100);
    if (nextA) lim = Math.min(lim, Math.round(nextA[0] - warmMs) - 1);
    let qrsMax = 0; for (const l of LEADS) for (let t = q0; t <= q1 && t < durMs; t++) qrsMax = Math.max(qrsMax, Math.abs(L[l][t]));
    let tEnd = null;
    for (let t = lim; t > q1 + 80; t--) { let m = 0; for (const l of LEADS) m = Math.max(m, Math.abs(L[l][t])); if (m > 0.03 * qrsMax) { tEnd = t; break; } }
    if (tEnd !== null && tEnd < lim - 5 && res.regular) { res.QT = tEnd - q0; const RRs = (rr.length ? rr.reduce((a, c) => a + c, 0) / rr.length : 1000) / 1000; res.QTc = Math.round(res.QT / Math.sqrt(RRs)); }
    // When the atria fire on their own between the beats, as they do in
    // flutter and in fibrillation, what sits on the baseline after the QRS is
    // atrial and not the end of the T wave, so reading the QT off the
    // baseline measures the gap to the next beat instead. A machine reports
    // that it cannot measure it, and so does this one.
    if (E.rhythm === 'af' || E.rhythm === 'aflut') { res.QT = null; res.QTc = null; }
    let aI = 0, aF = 0; for (let t = q0; t <= Math.min(durMs - 1, q1 + 10); t++) { aI += L.I[t]; aF += L.aVF[t]; }
    res.axis = Math.round(Math.atan2(aF, aI) * 180 / Math.PI);
    // the P and T axes the same way: the net direction of lead I and aVF over
    // that wave. The T runs from a little after the QRS to where the QT ended.
    const axOver = (t0, t1) => {
      let i = 0, f = 0;
      for (let t = Math.max(0, Math.round(t0)); t <= Math.min(durMs - 1, Math.round(t1)); t++) { i += L.I[t]; f += L.aVF[t]; }
      return (Math.abs(i) + Math.abs(f)) < 1e-9 ? null : Math.round(Math.atan2(f, i) * 180 / Math.PI);
    };
    if (res.PR !== null && res.PR > 20) res.pAxis = axOver(q0 - res.PR, q0 - 10);
    if (tEnd !== null && tEnd > q1 + 60) res.tAxis = axOver(q1 + 40, tEnd);
    res.q0 = q0; res.q1 = q1; res.tEnd = tEnd;
    return res;
  }

  // ------------------------------------------------------------- public
  function create() {
    const A = buildAnatomy();
    const gainRef = { gain: 1 };
    // Calibrate once on a normal heart at 75/min so lead II's QRS is about
    // 1.1 mV. The same gain is used for every rhythm, so changes are real.
    const rec = recordLeads(A, gainRef, { rhythm: 'nsr', rate: 75, patient: null }, 2000, 1600);
    const m = measure(rec, 2000, 1600);
    let mx = 0; for (let t = m.q0; t <= m.q1 + 10; t++) mx = Math.max(mx, Math.abs(rec.leads.II[t]));
    gainRef.gain = 1.1 / mx;
    return {
      anatomy: A, LEADS, ELECTRODES: A.elec, RHYTHMS, CONDITIONS, AX, RV, makePatient,
      get gain() { return gainRef.gain; },
      engine: sc => makeEngine(A, gainRef, sc),
      record: (sc, warmMs, durMs) => recordLeads(A, gainRef, sc, warmMs, durMs),
      measure,
      // One call for the rest of the site: give it what a scenario knows
      // about its patient (a seed, and age, sex and weight if it has them)
      // and it hands back that patient's heart. The same seed always gives
      // the same heart, so one patient's ECG stays theirs, and their resting
      // rate comes back with it.
      forPatient: p => {
        const patient = Object.assign({ seed: 1 }, p), info = makePatient(patient);
        const put = sc => Object.assign({ rate: info.rate }, sc, { patient });
        return { info, rate: info.rate, engine: sc => makeEngine(A, gainRef, put(sc)), record: (sc, w, d) => recordLeads(A, gainRef, put(sc), w, d) };
      },
    };
  }

  const api = { create, LEADS, RHYTHMS, CONDITIONS, makePatient };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ECGLabModel = api;
})(typeof window !== 'undefined' ? window : this);
