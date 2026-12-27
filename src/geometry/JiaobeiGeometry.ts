import * as THREE from 'three';

export interface JiaobeiAssets {
  geometry: THREE.BufferGeometry;
  materials: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  hullSegments: Float32Array[]; // 6 overlapping convex hull vertex arrays (flat x,y,z) matching the exact crescent geometry
}

// Shared Coordinate Convention:
// - Length along X: ~1.15 units (-0.575 to +0.575)
// - Width along Z:  ~0.44 units (crescent curves in XZ plane)
// - Height along Y: ~0.175 units total thickness
// - Flat face (陽面) strictly on y = -0.055, outward normal (0, -1, 0)
// - Domed back (陰面) peaks at y = +0.12 near crescent center
// - Center of mass near (0, 0, 0)

const HALF_LENGTH = 0.575;
const Y_FLAT = -0.055;
const Y_RIM = -0.049; // 0.006 subtle perimeter bevel height
const Y_PEAK = 0.12;
const BEVEL_INSET = 0.0065;
const Z_SHIFT = -0.008; // Centers mass near z = 0 while preserving 0.44 total Z span

/**
 * Evaluates the outer and inner Z boundaries of the crescent at normalized spine parameter u in [-1, 1].
 * Total Z span is 0.44 units (from -0.22 to +0.22 before Z_SHIFT).
 */
function crescentZBounds(u: number): { zInner: number; zOuter: number } {
  const s = Math.max(0, 1 - u * u);
  const zOuter = -0.22 + 0.44 * Math.pow(s, 0.64) + Z_SHIFT;
  const zInner = -0.22 + 0.125 * Math.pow(s, 0.86) + Z_SHIFT;
  return { zInner, zOuter };
}

/**
 * Evaluates a point on the crescent surface for u in [-1, 1], v in [-1, 1].
 * v = -1 is the concave inner arc; v = +1 is the convex outer arc.
 */
function sampleCrescentXZ(u: number, v: number): { x: number; z: number } {
  const { zInner, zOuter } = crescentZBounds(u);
  const x = HALF_LENGTH * u;
  const z = 0.5 * (zInner + zOuter) + 0.5 * (zOuter - zInner) * v;
  return { x, z };
}

/**
 * Evaluates the domed back Y height at (u, v) in [-1, 1]^2.
 * Meets Y_RIM smoothly along the entire perimeter and peaks at Y_PEAK = +0.12 at (0, 0).
 */
function sampleDomeY(u: number, v: number): number {
  const su = Math.max(0, 1 - u * u);
  const sv = Math.max(0, 1 - v * v);
  const longProfile = Math.pow(su, 0.52);
  const crossProfile = Math.pow(sv, 0.56);
  return Y_RIM + (Y_PEAK - Y_RIM) * longProfile * crossProfile;
}

/**
 * Evaluates a point on the slightly inset flat-face footprint at (u, v) in [-1, 1]^2.
 * Guarantees the flat face sits strictly at y = Y_FLAT with a clean perimeter bevel.
 */
function sampleInsetFlatXZ(u: number, v: number): { x: number; z: number } {
  const { zInner, zOuter } = crescentZBounds(u);
  const halfWidth = 0.5 * (zOuter - zInner);
  const zMid = 0.5 * (zInner + zOuter);

  // Shrink X slightly near tips and shrink half-width slightly along the arcs
  const xScale = (HALF_LENGTH - BEVEL_INSET) / HALF_LENGTH;
  const x = HALF_LENGTH * xScale * u;
  const insetHalfWidth = Math.max(0, halfWidth - BEVEL_INSET);
  const z = zMid + insetHalfWidth * v;
  return { x, z };
}

/**
 * Builds a clean, manifold, high-resolution crescent BufferGeometry:
 * - Domed back (陰面): smooth curved normals, UV mapped to lower V half [0.02, 0.48]
 * - Bevel rim: smooth outward transition from Y_RIM to Y_FLAT, UV mapped to dome lacquer edge
 * - Flat face (陽面): crisp downward normals (0, -1, 0), UV mapped to upper V half [0.52, 0.98]
 */
function buildJiaobeiGeometry(): THREE.BufferGeometry {
  const NU = 64;
  const NV = 28;

  // Cosine-spaced u in [-1, 1] for denser sampling at rounded crescent tips
  const uVals: number[] = [];
  for (let i = 0; i <= NU; i++) {
    uVals.push(-Math.cos((Math.PI * i) / NU));
  }

  // Slightly clustered v in [-1, 1] for smooth dome edges
  const vVals: number[] = [];
  for (let j = 0; j <= NV; j++) {
    const t = j / NV;
    vVals.push(-Math.cos(Math.PI * t));
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushVertex = (
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    uTex: number,
    vTex: number,
  ): number => {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
    uvs.push(uTex, vTex);
    return idx;
  };

  // Helper to map (u, v) to dome UV region: uTex in [0.04, 0.96], vTex in [0.04, 0.46]
  const domeUV = (u: number, v: number): [number, number] => [
    0.04 + 0.92 * (0.5 * (u + 1)),
    0.04 + 0.42 * (0.5 * (v + 1)),
  ];

  // Helper to map (u, v) to flat face UV region: uTex in [0.04, 0.96], vTex in [0.54, 0.96]
  const flatUV = (u: number, v: number): [number, number] => [
    0.04 + 0.92 * (0.5 * (u + 1)),
    0.54 + 0.42 * (0.5 * (v + 1)),
  ];

  // ---------------------------------------------------------------------------
  // 1. DOMED BACK (陰面, +Y facing)
  // ---------------------------------------------------------------------------
  const domeStartVertex = positions.length / 3;

  // Tip -1 (i = 0)
  const tipNeg = sampleCrescentXZ(-1, 0);
  const [tipNegU, tipNegV] = domeUV(-1, 0);
  const domeTipNegIdx = pushVertex(tipNeg.x, Y_RIM, tipNeg.z, 0, 1, 0, tipNegU, tipNegV);

  // Interior grid rows i = 1 .. NU-1, cols j = 0 .. NV
  const domeRowStart = (i: number) => domeStartVertex + 1 + (i - 1) * (NV + 1);
  for (let i = 1; i < NU; i++) {
    const u = uVals[i];
    for (let j = 0; j <= NV; j++) {
      const v = vVals[j];
      const { x, z } = sampleCrescentXZ(u, v);
      const y = sampleDomeY(u, v);
      const [tu, tv] = domeUV(u, v);
      pushVertex(x, y, z, 0, 1, 0, tu, tv);
    }
  }

  // Tip +1 (i = NU)
  const tipPos = sampleCrescentXZ(1, 0);
  const [tipPosU, tipPosV] = domeUV(1, 0);
  const domeTipPosIdx = pushVertex(tipPos.x, Y_RIM, tipPos.z, 0, 1, 0, tipPosU, tipPosV);

  const domeEndVertex = positions.length / 3;
  const domeIndexStart = indices.length;

  // Fan at negative tip (i = 0 to i = 1), outward normal +Y:
  // (tip, row1[j+1], row1[j]) -> (+X,+Z) x (+X,-Z) = +Y
  const r1 = domeRowStart(1);
  for (let j = 0; j < NV; j++) {
    indices.push(domeTipNegIdx, r1 + j + 1, r1 + j);
  }

  // Interior quads (i = 1 .. NU-2)
  for (let i = 1; i < NU - 1; i++) {
    const rowA = domeRowStart(i);
    const rowB = domeRowStart(i + 1);
    for (let j = 0; j < NV; j++) {
      const a = rowA + j;
      const b = rowB + j;
      const c = rowA + j + 1;
      const d = rowB + j + 1;
      // (c - a) x (b - a) = (+Z) x (+X) = +Y
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  // Fan at positive tip (i = NU-1 to i = NU)
  const rLast = domeRowStart(NU - 1);
  for (let j = 0; j < NV; j++) {
    indices.push(rLast + j, rLast + j + 1, domeTipPosIdx);
  }

  const domeIndexEnd = indices.length;

  // Compute smooth area-weighted vertex normals for the dome surface alone
  accumulateSmoothNormals(positions, normals, indices, domeStartVertex, domeEndVertex, domeIndexStart, domeIndexEnd);

  // ---------------------------------------------------------------------------
  // 2. PERIMETER BEVEL STRIP (connects dome rim at Y_RIM to flat rim at Y_FLAT)
  // ---------------------------------------------------------------------------
  // Build closed perimeter loop ordered CCW when viewed from +Y:
  // Outer arc (v = +1): i = 0 -> NU (going +X along +Z side? Wait: from +Y looking down,
  // +X is right, +Z is down. So going +X along -Z (inner arc) is clockwise, going +X along +Z (outer arc) is CCW!)
  // Let's verify: center at (0,0), outer arc at (0, +0.2) moving (+1, 0):
  // tangent = (+1, 0, 0), down = (0, -1, 0).
  // (down) x (tangent) = (0, -1, 0) x (+1, 0, 0) = (0, 0, +1) = outward +Z!
  // Let's trace loop points:
  // - Start at i = 0 (u = -1)
  // - Outer arc (v = +1): i = 1 .. NU-1
  // - Tip i = NU (u = +1)
  // - Inner arc (v = -1): i = NU-1 down to 1
  interface RimSample {
    u: number;
    v: number;
    top: { x: number; z: number };
    bot: { x: number; z: number };
  }

  const rimLoop: RimSample[] = [];
  rimLoop.push({
    u: -1,
    v: 0,
    top: sampleCrescentXZ(-1, 0),
    bot: sampleInsetFlatXZ(-1, 0),
  });
  for (let i = 1; i < NU; i++) {
    const u = uVals[i];
    rimLoop.push({
      u,
      v: 1,
      top: sampleCrescentXZ(u, 1),
      bot: sampleInsetFlatXZ(u, 1),
    });
  }
  rimLoop.push({
    u: 1,
    v: 0,
    top: sampleCrescentXZ(1, 0),
    bot: sampleInsetFlatXZ(1, 0),
  });
  for (let i = NU - 1; i >= 1; i--) {
    const u = uVals[i];
    rimLoop.push({
      u,
      v: -1,
      top: sampleCrescentXZ(u, -1),
      bot: sampleInsetFlatXZ(u, -1),
    });
  }

  const bevelStartVertex = positions.length / 3;
  const bevelCount = rimLoop.length;

  for (let k = 0; k < bevelCount; k++) {
    const r = rimLoop[k];
    const [tu, tv] = domeUV(r.u, r.v);
    pushVertex(r.top.x, Y_RIM, r.top.z, 0, 0, 0, tu, tv);
    pushVertex(r.bot.x, Y_FLAT, r.bot.z, 0, 0, 0, tu, tv);
  }

  const bevelEndVertex = positions.length / 3;
  const bevelIndexStart = indices.length;

  for (let k = 0; k < bevelCount; k++) {
    const nextK = (k + 1) % bevelCount;
    const topA = bevelStartVertex + k * 2;
    const botA = topA + 1;
    const topB = bevelStartVertex + nextK * 2;
    const botB = topB + 1;

    // Along outer arc (+X): (botA - topA) = (0, -dy, 0), (topB - topA) = (+dx, 0, 0)
    // (botA - topA) x (topB - topA) = (0, -1, 0) x (+1, 0, 0) = (0, 0, +1) -> outward!
    indices.push(topA, botA, topB);
    indices.push(botA, botB, topB);
  }

  const bevelIndexEnd = indices.length;
  accumulateSmoothNormals(positions, normals, indices, bevelStartVertex, bevelEndVertex, bevelIndexStart, bevelIndexEnd);

  // ---------------------------------------------------------------------------
  // 3. FLAT FACE (陽面, strictly y = Y_FLAT, crisp normal (0, -1, 0))
  // ---------------------------------------------------------------------------
  const flatStartVertex = positions.length / 3;

  const flatTipNeg = sampleInsetFlatXZ(-1, 0);
  const [ftNegU, ftNegV] = flatUV(-1, 0);
  const flatTipNegIdx = pushVertex(flatTipNeg.x, Y_FLAT, flatTipNeg.z, 0, -1, 0, ftNegU, ftNegV);

  const flatRowStart = (i: number) => flatStartVertex + 1 + (i - 1) * (NV + 1);
  for (let i = 1; i < NU; i++) {
    const u = uVals[i];
    for (let j = 0; j <= NV; j++) {
      const v = vVals[j];
      const { x, z } = sampleInsetFlatXZ(u, v);
      const [tu, tv] = flatUV(u, v);
      pushVertex(x, Y_FLAT, z, 0, -1, 0, tu, tv);
    }
  }

  const flatTipPos = sampleInsetFlatXZ(1, 0);
  const [ftPosU, ftPosV] = flatUV(1, 0);
  const flatTipPosIdx = pushVertex(flatTipPos.x, Y_FLAT, flatTipPos.z, 0, -1, 0, ftPosU, ftPosV);

  // Fan at negative tip, outward normal -Y
  const fr1 = flatRowStart(1);
  for (let j = 0; j < NV; j++) {
    indices.push(flatTipNegIdx, fr1 + j, fr1 + j + 1);
  }

  // Interior quads, outward normal -Y: (b - a) x (c - a) = (+X) x (+Z) = -Y
  for (let i = 1; i < NU - 1; i++) {
    const rowA = flatRowStart(i);
    const rowB = flatRowStart(i + 1);
    for (let j = 0; j < NV; j++) {
      const a = rowA + j;
      const b = rowB + j;
      const c = rowA + j + 1;
      const d = rowB + j + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  // Fan at positive tip, outward normal -Y
  const frLast = flatRowStart(NU - 1);
  for (let j = 0; j < NV; j++) {
    indices.push(frLast + j, flatTipPosIdx, frLast + j + 1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return geometry;
}

/**
 * Computes area-weighted smooth normals for a contiguous vertex/index range without
 * bleeding normals across hard seams (like the flat face perimeter).
 */
function accumulateSmoothNormals(
  positions: number[],
  normals: number[],
  indices: number[],
  vertexStart: number,
  vertexEnd: number,
  indexStart: number,
  indexEnd: number,
): void {
  for (let v = vertexStart; v < vertexEnd; v++) {
    normals[v * 3] = 0;
    normals[v * 3 + 1] = 0;
    normals[v * 3 + 2] = 0;
  }

  for (let idx = indexStart; idx < indexEnd; idx += 3) {
    const i0 = indices[idx] * 3;
    const i1 = indices[idx + 1] * 3;
    const i2 = indices[idx + 2] * 3;

    const ax = positions[i0], ay = positions[i0 + 1], az = positions[i0 + 2];
    const bx = positions[i1], by = positions[i1 + 1], bz = positions[i1 + 2];
    const cx = positions[i2], cy = positions[i2 + 1], cz = positions[i2 + 2];

    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;

    normals[i0] += nx; normals[i0 + 1] += ny; normals[i0 + 2] += nz;
    normals[i1] += nx; normals[i1 + 1] += ny; normals[i1 + 2] += nz;
    normals[i2] += nx; normals[i2 + 1] += ny; normals[i2 + 2] += nz;
  }

  for (let v = vertexStart; v < vertexEnd; v++) {
    const o = v * 3;
    const nx = normals[o], ny = normals[o + 1], nz = normals[o + 2];
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-8) {
      normals[o] = nx / len;
      normals[o + 1] = ny / len;
      normals[o + 2] = nz / len;
    } else {
      normals[o] = 0;
      normals[o + 1] = 1;
      normals[o + 2] = 0;
    }
  }
}

/**
 * Generates 6 overlapping convex hull vertex point clouds along X (u in [-1, 1]).
 * Each segment samples both the strictly flat face (y = -0.055) and the curved dome,
 * preserving the concave crescent silhouette and dome curvature for Rapier3D compound colliders.
 */
/**
 * Pure, DOM-free helper that generates the 6 overlapping convex hull vertex point clouds
 * along X (u in [-1, 1]) matching the exact Jiaobei crescent geometry.
 */
export function createJiaobeiHullSegments(): Float32Array[] {
  return buildHullSegments();
}

function buildHullSegments(): Float32Array[] {
  const SEGMENTS = 6;
  const OVERLAP = 0.032;
  const U_SAMPLES = 5;
  const V_SAMPLES = 7;

  const segments: Float32Array[] = [];

  for (let s = 0; s < SEGMENTS; s++) {
    const rawMin = -1 + (2 * s) / SEGMENTS;
    const rawMax = -1 + (2 * (s + 1)) / SEGMENTS;
    const uMin = Math.max(-1, rawMin - (s > 0 ? OVERLAP : 0));
    const uMax = Math.min(1, rawMax + (s < SEGMENTS - 1 ? OVERLAP : 0));

    const pts: number[] = [];

    for (let iu = 0; iu < U_SAMPLES; iu++) {
      const tu = iu / (U_SAMPLES - 1);
      const u = uMin + (uMax - uMin) * tu;
      const isTip = Math.abs(u) > 0.999;

      if (isTip) {
        const top = sampleCrescentXZ(u, 0);
        const bot = sampleInsetFlatXZ(u, 0);
        pts.push(top.x, Y_RIM, top.z);
        pts.push(bot.x, Y_FLAT, bot.z);
        continue;
      }

      for (let iv = 0; iv < V_SAMPLES; iv++) {
        const v = -1 + (2 * iv) / (V_SAMPLES - 1);
        const topXZ = sampleCrescentXZ(u, v);
        const yDome = sampleDomeY(u, v);
        pts.push(topXZ.x, yDome, topXZ.z);

        // Flat bottom points on the outer/inner edges and center guarantee a crisp y = -0.055 resting plane
        if (iv === 0 || iv === V_SAMPLES - 1 || iv === Math.floor(V_SAMPLES / 2)) {
          const botXZ = sampleInsetFlatXZ(u, v);
          pts.push(botXZ.x, Y_FLAT, botXZ.z);
        }
      }
    }

    segments.push(new Float32Array(pts));
  }

  return segments;
}

/**
 * Deterministic PRNG for repeatable organic wood-grain textures across sessions.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface ProceduralWoodMaps {
  colorMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

/**
 * Creates procedural offscreen-canvas textures for Taiwanese temple vermilion lacquered wood.
 * - Lower half of canvas (vTex in [0, 0.5], canvas y in [H/2, H]): Domed back (陰面) — deep rich vermilion lacquer
 * - Upper half of canvas (vTex in [0.5, 1.0], canvas y in [0, H/2]): Flat face (陽面) — warmer, lighter lacquered wood
 * Note: Three.js CanvasTexture has flipY = true by default, so vTex = 0 is canvas bottom (y = H) and vTex = 1 is canvas top (y = 0).
 */
function createLacqueredWoodMaps(seed: number, hueShift: number): ProceduralWoodMaps {
  const W = 512;
  const H = 512;
  const rand = mulberry32(seed);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = W;
  colorCanvas.height = H;
  const cCtx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = W;
  roughCanvas.height = H;
  const rCtx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = W;
  bumpCanvas.height = H;
  const bCtx = bumpCanvas.getContext('2d')!;

  // --- Base fills ---
  // Top half of canvas (y: 0..H/2) -> vTex [0.5..1.0] -> FLAT FACE (陽面): warmer, lighter lacquered bamboo-wood
  const flatGrad = cCtx.createLinearGradient(0, 0, W, H / 2);
  flatGrad.addColorStop(0, hueShift > 0 ? '#c95332' : '#c34d2d');
  flatGrad.addColorStop(0.5, hueShift > 0 ? '#d8683e' : '#d26038');
  flatGrad.addColorStop(1, hueShift > 0 ? '#c44b2b' : '#bd4527');
  cCtx.fillStyle = flatGrad;
  cCtx.fillRect(0, 0, W, H / 2);

  // Bottom half of canvas (y: H/2..H) -> vTex [0.0..0.5] -> DOMED BACK (陰面): deep vermilion temple lacquer
  const domeGrad = cCtx.createLinearGradient(0, H / 2, W, H);
  domeGrad.addColorStop(0, hueShift > 0 ? '#981c19' : '#901916');
  domeGrad.addColorStop(0.5, hueShift > 0 ? '#b62924' : '#ae241f');
  domeGrad.addColorStop(1, hueShift > 0 ? '#941a17' : '#8c1714');
  cCtx.fillStyle = domeGrad;
  cCtx.fillRect(0, H / 2, W, H / 2);

  // Roughness base: flat face slightly more satin (~0.44 = 112), domed back glossier lacquer (~0.26 = 66)
  rCtx.fillStyle = 'rgb(112, 112, 112)';
  rCtx.fillRect(0, 0, W, H / 2);
  rCtx.fillStyle = 'rgb(68, 68, 68)';
  rCtx.fillRect(0, H / 2, W, H / 2);

  // Neutral mid-gray bump base
  bCtx.fillStyle = 'rgb(128, 128, 128)';
  bCtx.fillRect(0, 0, W, H);

  // --- Organic wood grain streaks along X ---
  const drawGrainRegion = (
    yStart: number,
    yHeight: number,
    streakCount: number,
    darkColor: string,
    lightColor: string,
    roughDelta: number,
    bumpStrength: number,
  ) => {
    for (let i = 0; i < streakCount; i++) {
      const yBase = yStart + rand() * yHeight;
      const amp = 1.5 + rand() * 5.5;
      const freq = 0.008 + rand() * 0.018;
      const phase = rand() * Math.PI * 2;
      const thickness = 0.7 + rand() * 2.2;
      const isLight = rand() > 0.58;

      cCtx.strokeStyle = isLight ? lightColor : darkColor;
      cCtx.lineWidth = thickness;
      cCtx.beginPath();

      rCtx.strokeStyle = isLight
        ? `rgba(${128 + roughDelta}, ${128 + roughDelta}, ${128 + roughDelta}, 0.22)`
        : `rgba(${60}, ${60}, ${60}, 0.18)`;
      rCtx.lineWidth = thickness;
      rCtx.beginPath();

      const bVal = isLight ? 128 + bumpStrength : 128 - bumpStrength;
      bCtx.strokeStyle = `rgba(${bVal}, ${bVal}, ${bVal}, 0.28)`;
      bCtx.lineWidth = thickness;
      bCtx.beginPath();

      for (let x = 0; x <= W; x += 16) {
        const y = yBase + Math.sin(x * freq + phase) * amp;
        if (x === 0) {
          cCtx.moveTo(x, y);
          rCtx.moveTo(x, y);
          bCtx.moveTo(x, y);
        } else {
          cCtx.lineTo(x, y);
          rCtx.lineTo(x, y);
          bCtx.lineTo(x, y);
        }
      }
      cCtx.stroke();
      rCtx.stroke();
      bCtx.stroke();
    }
  };

  // Flat face wood grain: visible warm sandalwood / bamboo-root fibers
  drawGrainRegion(0, H / 2, 150, 'rgba(130, 38, 22, 0.20)', 'rgba(242, 168, 108, 0.22)', 24, 24);
  // Domed back wood grain: subtler beneath rich vermilion lacquer
  drawGrainRegion(H / 2, H / 2, 110, 'rgba(82, 10, 10, 0.22)', 'rgba(208, 66, 44, 0.14)', 16, 14);

  // --- Subtle lacquered rim framing on flat face (adds authentic depth & crispness) ---
  const rimGradTop = cCtx.createLinearGradient(0, 0, 0, 34);
  rimGradTop.addColorStop(0, 'rgba(145, 28, 22, 0.55)');
  rimGradTop.addColorStop(1, 'rgba(145, 28, 22, 0)');
  cCtx.fillStyle = rimGradTop;
  cCtx.fillRect(0, 0, W, 34);

  const rimGradBot = cCtx.createLinearGradient(0, H / 2, 0, H / 2 - 34);
  rimGradBot.addColorStop(0, 'rgba(145, 28, 22, 0.55)');
  rimGradBot.addColorStop(1, 'rgba(145, 28, 22, 0)');
  cCtx.fillStyle = rimGradBot;
  cCtx.fillRect(0, H / 2 - 34, W, 34);

  // --- Tiny worn wood highlights & temple-use micro-patina near edges ---
  for (let i = 0; i < 45; i++) {
    const x = rand() * W;
    const isDomeEdge = rand() > 0.45;
    const y = isDomeEdge
      ? H / 2 + (rand() > 0.5 ? rand() * 24 : H / 2 - rand() * 24)
      : rand() * (H / 2);
    const rx = 2 + rand() * 7;
    const ry = 0.8 + rand() * 2.2;

    cCtx.fillStyle = isDomeEdge ? 'rgba(222, 134, 78, 0.14)' : 'rgba(245, 195, 138, 0.12)';
    cCtx.beginPath();
    cCtx.ellipse(x, y, rx, ry, (rand() - 0.5) * 0.3, 0, Math.PI * 2);
    cCtx.fill();

    rCtx.fillStyle = 'rgba(165, 165, 165, 0.16)';
    rCtx.beginPath();
    rCtx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    rCtx.fill();
  }

  // --- Subtle fine lacquer pores / mottling ---
  for (let i = 0; i < 320; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const r = 0.6 + rand() * 1.4;
    cCtx.fillStyle = rand() > 0.5 ? 'rgba(60, 8, 8, 0.08)' : 'rgba(255, 190, 130, 0.06)';
    cCtx.fillRect(x, y, r * 2.5, r);
  }

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.anisotropy = 4;
  colorMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 4;
  roughnessMap.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = 4;
  bumpMap.needsUpdate = true;

  return { colorMap, roughnessMap, bumpMap };
}

export function createJiaobeiAssets(): JiaobeiAssets {
  const geometry = buildJiaobeiGeometry();
  const hullSegments = buildHullSegments();

  // Two slightly varied materials as a natural split-wood pair
  const mapsA = createLacqueredWoodMaps(10841, 1);
  const mapsB = createLacqueredWoodMaps(20973, -1);

  const matA = new THREE.MeshStandardMaterial({
    map: mapsA.colorMap,
    roughnessMap: mapsA.roughnessMap,
    bumpMap: mapsA.bumpMap,
    bumpScale: 0.0045,
    roughness: 0.92, // Multiplied by roughnessMap (~0.26 dome, ~0.44 flat)
    metalness: 0.04,
  });

  const matB = new THREE.MeshStandardMaterial({
    map: mapsB.colorMap,
    roughnessMap: mapsB.roughnessMap,
    bumpMap: mapsB.bumpMap,
    bumpScale: 0.0045,
    roughness: 0.95,
    metalness: 0.04,
  });

  return {
    geometry,
    materials: [matA, matB],
    hullSegments,
  };
}
