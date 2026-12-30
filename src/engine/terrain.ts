// === [MODULE: Simulation] ===
// 決定論的地形高度マップ・河川カーブ・法線勾配・Soil連動可変ハイトデルタ・自然資源分布

import { BuildingLot, Vec2, Vec3 } from './types';

export const WORLD_SIZE = 1600;
export const WORLD_HALF = WORLD_SIZE / 2;
export const WATER_LEVEL = 0.0;
export const TERRAIN_GRID_COUNT = 201; // -800..+800 を 8m刻み (201 x 201)
export const TERRAIN_GRID_STEP = WORLD_SIZE / (TERRAIN_GRID_COUNT - 1);

const terrainDeltas = new Float32Array(TERRAIN_GRID_COUNT * TERRAIN_GRID_COUNT);

function hash2D(ix: number, iz: number): number {
  const s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x: number, z: number): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    v += amp * (valueNoise(x * freq, z * freq) * 2 - 1);
    freq *= 2.05;
    amp *= 0.5;
  }
  return v;
}

export function getRiverCenterZ(x: number): number {
  return 145 + Math.sin(x * 0.0065) * 68 + Math.cos(x * 0.0031) * 24;
}

export function getRiverHalfWidth(x: number): number {
  return 44 + Math.sin(x * 0.011 + 1.2) * 8;
}

export function waterFlowAt(x: number, _z: number): Vec2 {
  const dRiverDz = (getRiverCenterZ(x + 2) - getRiverCenterZ(x - 2)) / 4;
  const len = Math.hypot(1, dRiverDz) || 1;
  return {
    x: 1 / len,
    z: dRiverDz / len,
  };
}

export function sampleBaseTerrainHeight(x: number, z: number): number {
  const riverZ = getRiverCenterZ(x);
  const riverHalfW = getRiverHalfWidth(x);
  const distRiver = Math.abs(z - riverZ);

  const radial = Math.hypot(x, z);
  const ridge = Math.max(0, (radial - 320) / 480);
  const hills =
    (fbm(x * 0.0022 + 4.1, z * 0.0022 - 1.7) * 0.5 + 0.5) * 48 * ridge * ridge;
  const rolling = fbm(x * 0.0045 - 2.3, z * 0.0045 + 3.4) * 3.4;

  const centerFlat = Math.exp(-(radial * radial) / (230 * 230));
  let h = 8.4 + rolling * (1 - 0.62 * centerFlat) + hills;

  if (distRiver < riverHalfW + 26) {
    const t = Math.max(
      0,
      Math.min(1, (distRiver - riverHalfW * 0.55) / (riverHalfW * 0.45 + 26))
    );
    const smooth = t * t * (3 - 2 * t);
    const bedDepth = -7.2 + fbm(x * 0.02, z * 0.02) * 0.9;
    h = bedDepth + (h - bedDepth) * smooth;
  }

  if (x > 460) {
    const bayT = Math.min(1, (x - 460) / 210);
    const baySmooth = bayT * bayT * (3 - 2 * bayT);
    h = h * (1 - baySmooth) + (-8.5) * baySmooth;
  }

  return h;
}

export function worldToTerrainGrid(x: number, z: number): { gx: number; gz: number } {
  const gx = Math.max(
    0,
    Math.min(TERRAIN_GRID_COUNT - 1, Math.round((x + WORLD_HALF) / TERRAIN_GRID_STEP))
  );
  const gz = Math.max(
    0,
    Math.min(TERRAIN_GRID_COUNT - 1, Math.round((z + WORLD_HALF) / TERRAIN_GRID_STEP))
  );
  return { gx, gz };
}

export function terrainGridToWorld(gx: number, gz: number): Vec2 {
  return {
    x: -WORLD_HALF + gx * TERRAIN_GRID_STEP,
    z: -WORLD_HALF + gz * TERRAIN_GRID_STEP,
  };
}

export function getTerrainDeltaAt(gx: number, gz: number): number {
  const cx = Math.max(0, Math.min(TERRAIN_GRID_COUNT - 1, gx));
  const cz = Math.max(0, Math.min(TERRAIN_GRID_COUNT - 1, gz));
  return terrainDeltas[cz * TERRAIN_GRID_COUNT + cx];
}

export function setTerrainDeltaAt(gx: number, gz: number, delta: number): void {
  const cx = Math.max(0, Math.min(TERRAIN_GRID_COUNT - 1, gx));
  const cz = Math.max(0, Math.min(TERRAIN_GRID_COUNT - 1, gz));
  terrainDeltas[cz * TERRAIN_GRID_COUNT + cx] = Math.max(-45, Math.min(80, delta));
}

export function resetTerrainDeltas(): void {
  terrainDeltas.fill(0);
}

export function exportTerrainDeltas(): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < terrainDeltas.length; i++) {
    if (Math.abs(terrainDeltas[i]) > 0.005) {
      out.push([i, Math.round(terrainDeltas[i] * 1000) / 1000]);
    }
  }
  return out;
}

export function importTerrainDeltas(entries?: Array<[number, number]>): void {
  terrainDeltas.fill(0);
  if (!entries) return;
  for (const [idx, val] of entries) {
    if (idx >= 0 && idx < terrainDeltas.length && Number.isFinite(val)) {
      terrainDeltas[idx] = Math.max(-45, Math.min(80, val));
    }
  }
}

export function sampleTerrainDelta(x: number, z: number): number {
  const gx = (x + WORLD_HALF) / TERRAIN_GRID_STEP;
  const gz = (z + WORLD_HALF) / TERRAIN_GRID_STEP;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  if (ix < 0 || iz < 0 || ix >= TERRAIN_GRID_COUNT - 1 || iz >= TERRAIN_GRID_COUNT - 1) {
    const cx = Math.max(0, Math.min(TERRAIN_GRID_COUNT - 1, Math.round(gx)));
    const cz = Math.max(0, Math.min(TERRAIN_GRID_COUNT - 1, Math.round(gz)));
    return terrainDeltas[cz * TERRAIN_GRID_COUNT + cx];
  }
  const fx = gx - ix;
  const fz = gz - iz;
  const d00 = terrainDeltas[iz * TERRAIN_GRID_COUNT + ix];
  const d10 = terrainDeltas[iz * TERRAIN_GRID_COUNT + ix + 1];
  const d01 = terrainDeltas[(iz + 1) * TERRAIN_GRID_COUNT + ix];
  const d11 = terrainDeltas[(iz + 1) * TERRAIN_GRID_COUNT + ix + 1];
  const a = d00 + (d10 - d00) * fx;
  const b = d01 + (d11 - d01) * fx;
  return a + (b - a) * fz;
}

export function sampleTerrainHeight(x: number, z: number): number {
  return sampleBaseTerrainHeight(x, z) + sampleTerrainDelta(x, z);
}

export function sampleTerrainNormal(x: number, z: number): Vec3 {
  const e = 2.0;
  const hx1 = sampleTerrainHeight(x + e, z);
  const hx0 = sampleTerrainHeight(x - e, z);
  const hz1 = sampleTerrainHeight(x, z + e);
  const hz0 = sampleTerrainHeight(x, z - e);
  const nx = -(hx1 - hx0) / (2 * e);
  const ny = 1.0;
  const nz = -(hz1 - hz0) / (2 * e);
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}

export function sampleTerrainSlope(x: number, z: number): number {
  const e = 2.0;
  const hx1 = sampleTerrainHeight(x + e, z);
  const hx0 = sampleTerrainHeight(x - e, z);
  const hz1 = sampleTerrainHeight(x, z + e);
  const hz0 = sampleTerrainHeight(x, z - e);
  const dx = (hx1 - hx0) / (2 * e);
  const dz = (hz1 - hz0) / (2 * e);
  return Math.hypot(dx, dz);
}

export interface NaturalResourcesAtPoint {
  fertility: number;
  forest: number;
  ore: number;
  oil: number;
}

export function sampleNaturalResources(x: number, z: number): NaturalResourcesAtPoint {
  const riverDist = Math.abs(z - getRiverCenterZ(x));
  const h = sampleTerrainHeight(x, z);
  const fertileBand = Math.max(0, 1 - Math.abs(riverDist - 95) / 140);
  const fertility = Math.max(
    0.15,
    Math.min(
      1,
      fertileBand * 0.72 + (fbm(x * 0.006 + 1.2, z * 0.006 + 5.1) * 0.5 + 0.5) * 0.45
    )
  );
  const forest = Math.max(
    0.1,
    Math.min(
      1,
      (fbm(x * 0.008 - 3.2, z * 0.008 + 2.4) * 0.5 + 0.5) * 0.9 + (h > 10 ? 0.15 : 0)
    )
  );
  const ore = Math.max(
    0.05,
    Math.min(
      1,
      (h > 12 ? 0.45 : 0.12) +
        (fbm(x * 0.007 + 7.7, z * 0.007 - 4.4) * 0.5 + 0.5) * 0.65
    )
  );
  const oil = Math.max(
    0.05,
    Math.min(
      1,
      (x > 160 || z < -140 ? 0.35 : 0.1) +
        (fbm(x * 0.006 - 8.1, z * 0.006 + 6.3) * 0.5 + 0.5) * 0.65
    )
  );
  return { fertility, forest, ore, oil };
}

export function getInitialBuildings(): BuildingLot[] {
  const specs: Array<{
    x: number;
    z: number;
    rotationY: number;
    width: number;
    depth: number;
    zoneType: 'residential' | 'commercial' | 'service';
  }> = [
    { x: -72, z: -48, rotationY: 0, width: 22, depth: 18, zoneType: 'service' },
    { x: -102, z: -48, rotationY: 0, width: 16, depth: 14, zoneType: 'residential' },
    { x: 78, z: -56, rotationY: Math.PI * 0.5, width: 26, depth: 18, zoneType: 'commercial' },
    { x: 84, z: 32, rotationY: 0, width: 14, depth: 14, zoneType: 'residential' },
  ];
  return specs.map((s, idx) => ({
    id: `bld_seed_${idx + 1}`,
    center: { x: s.x, y: sampleTerrainHeight(s.x, s.z), z: s.z },
    rotationY: s.rotationY,
    width: s.width,
    depth: s.depth,
    zoneType: s.zoneType,
  }));
}
