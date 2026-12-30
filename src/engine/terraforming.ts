// === [MODULE: Simulation] ===
// Soil連動テラフォーミング演算（ブラシ10〜1000・強度1〜100%・Shift隆起低下・Flatten・Soften・Slope）

import {
  getTerrainDeltaAt,
  sampleBaseTerrainHeight,
  sampleTerrainHeight,
  setTerrainDeltaAt,
  TERRAIN_GRID_COUNT,
  TERRAIN_GRID_STEP,
  terrainGridToWorld,
  worldToTerrainGrid,
} from './terrain';
import { TerraformMode, Vec2, Vec3 } from './types';

export interface TerraformApplyParams {
  mode: TerraformMode;
  center: Vec2;
  brushSize: number; // 10..1000
  strengthPercent: number; // 1..100
  soilReserve: number;
  shiftDirection?: 1 | -1; // +1 = 隆起 (左クリック), -1 = 低下 (右クリック / Shift)
  flattenTargetY?: number;
  slopeStart?: Vec3 | null;
  slopeEnd?: Vec3 | null;
  dtScale?: number;
}

export interface TerraformApplyResult {
  nextSoilReserve: number;
  soilDelta: number;
  modifiedVertices: number;
  soilDepleted: boolean;
}

/**
 * ブラシサイズ 10 (7/8セル相当 ≈ 7m半径) 〜 1000 (160m半径)
 */
export function brushSizeToRadiusMeters(brushSize: number): number {
  const clamped = Math.max(10, Math.min(1000, brushSize));
  const t = (clamped - 10) / 990;
  return 7 + Math.pow(t, 0.85) * 153;
}

export function applyTerraformBrush(params: TerraformApplyParams): TerraformApplyResult {
  const radius = brushSizeToRadiusMeters(params.brushSize);
  const strength = Math.max(0.01, Math.min(1, params.strengthPercent / 100));
  const dtScale = params.dtScale ?? 1.0;

  // Slopeモードで2点が指定されている場合はラインに沿った領域を更新
  let minX = params.center.x - radius;
  let maxX = params.center.x + radius;
  let minZ = params.center.z - radius;
  let maxZ = params.center.z + radius;

  if (params.mode === 'slope' && params.slopeStart && params.slopeEnd) {
    minX = Math.min(params.slopeStart.x, params.slopeEnd.x) - radius;
    maxX = Math.max(params.slopeStart.x, params.slopeEnd.x) + radius;
    minZ = Math.min(params.slopeStart.z, params.slopeEnd.z) - radius;
    maxZ = Math.max(params.slopeStart.z, params.slopeEnd.z) + radius;
  }

  const gMin = worldToTerrainGrid(minX, minZ);
  const gMax = worldToTerrainGrid(maxX, maxZ);

  const cellArea = TERRAIN_GRID_STEP * TERRAIN_GRID_STEP; // 64 m² per grid vertex
  const desiredEdits: Array<{ gx: number; gz: number; nextDelta: number; diffY: number }> = [];

  // Soften用スナップショット
  const preHeights = new Map<string, number>();
  if (params.mode === 'soften') {
    for (let gz = Math.max(0, gMin.gz - 1); gz <= Math.min(TERRAIN_GRID_COUNT - 1, gMax.gz + 1); gz++) {
      for (let gx = Math.max(0, gMin.gx - 1); gx <= Math.min(TERRAIN_GRID_COUNT - 1, gMax.gx + 1); gx++) {
        const w = terrainGridToWorld(gx, gz);
        preHeights.set(`${gx}_${gz}`, sampleBaseTerrainHeight(w.x, w.z) + getTerrainDeltaAt(gx, gz));
      }
    }
  }

  let slopeDx = 0;
  let slopeDz = 0;
  let slopeLenSq = 1;
  if (params.mode === 'slope' && params.slopeStart && params.slopeEnd) {
    slopeDx = params.slopeEnd.x - params.slopeStart.x;
    slopeDz = params.slopeEnd.z - params.slopeStart.z;
    slopeLenSq = Math.max(1e-3, slopeDx * slopeDx + slopeDz * slopeDz);
  }

  for (let gz = gMin.gz; gz <= gMax.gz; gz++) {
    for (let gx = gMin.gx; gx <= gMax.gx; gx++) {
      const w = terrainGridToWorld(gx, gz);
      let falloff = 0;
      let slopeProjT = 0;

      if (params.mode === 'slope' && params.slopeStart && params.slopeEnd) {
        const t = Math.max(
          0,
          Math.min(
            1,
            ((w.x - params.slopeStart.x) * slopeDx + (w.z - params.slopeStart.z) * slopeDz) /
              slopeLenSq
          )
        );
        slopeProjT = t;
        const px = params.slopeStart.x + slopeDx * t;
        const pz = params.slopeStart.z + slopeDz * t;
        const dist = Math.hypot(w.x - px, w.z - pz);
        if (dist > radius) continue;
        const u = 1 - dist / radius;
        falloff = u * u * (3 - 2 * u);
      } else {
        const dist = Math.hypot(w.x - params.center.x, w.z - params.center.z);
        if (dist > radius) continue;
        const u = 1 - dist / radius;
        falloff = u * u * (3 - 2 * u);
      }

      const curDelta = getTerrainDeltaAt(gx, gz);
      const baseH = sampleBaseTerrainHeight(w.x, w.z);
      const curH = baseH + curDelta;
      let diffY = 0;

      if (params.mode === 'shift') {
        const dir = params.shiftDirection ?? 1;
        diffY = dir * strength * falloff * 2.2 * dtScale;
      } else if (params.mode === 'flatten') {
        const targetY = params.flattenTargetY ?? curH;
        diffY = (targetY - curH) * Math.min(1, strength * 0.65 * falloff * dtScale);
      } else if (params.mode === 'soften') {
        const avg =
          ((preHeights.get(`${Math.max(0, gx - 1)}_${gz}`) ?? curH) +
            (preHeights.get(`${Math.min(TERRAIN_GRID_COUNT - 1, gx + 1)}_${gz}`) ?? curH) +
            (preHeights.get(`${gx}_${Math.max(0, gz - 1)}`) ?? curH) +
            (preHeights.get(`${gx}_${Math.min(TERRAIN_GRID_COUNT - 1, gz + 1)}`) ?? curH)) *
          0.25;
        diffY = (avg - curH) * Math.min(1, strength * 0.7 * falloff * dtScale);
      } else if (params.mode === 'slope' && params.slopeStart && params.slopeEnd) {
        const targetY =
          params.slopeStart.y + (params.slopeEnd.y - params.slopeStart.y) * slopeProjT;
        diffY = (targetY - curH) * Math.min(1, strength * 0.85 * falloff * dtScale);
      }

      const clampedNextDelta = Math.max(-45, Math.min(80, curDelta + diffY));
      const actualDiff = clampedNextDelta - curDelta;
      if (Math.abs(actualDiff) > 1e-4) {
        desiredEdits.push({ gx, gz, nextDelta: clampedNextDelta, diffY: actualDiff });
      }
    }
  }

  // Soil収支計算（1mの隆起・掘削 = diffY * (cellArea * 0.25) m³ 相当のバランススケーリング）
  const soilScale = cellArea * 0.25;
  let fillNeeded = 0;
  let cutGained = 0;
  for (const e of desiredEdits) {
    if (e.diffY > 0) fillNeeded += e.diffY * soilScale;
    else cutGained += -e.diffY * soilScale;
  }

  const availableSoil = params.soilReserve + cutGained;
  let fillRatio = 1.0;
  let soilDepleted = false;
  if (fillNeeded > availableSoil) {
    fillRatio = availableSoil > 0 ? availableSoil / fillNeeded : 0;
    soilDepleted = true;
  }

  let actualSoilDelta = cutGained;
  let modifiedVertices = 0;

  for (const e of desiredEdits) {
    if (e.diffY > 0) {
      const scaledDiff = e.diffY * fillRatio;
      if (scaledDiff > 1e-4) {
        const prev = getTerrainDeltaAt(e.gx, e.gz);
        setTerrainDeltaAt(e.gx, e.gz, prev + scaledDiff);
        actualSoilDelta -= scaledDiff * soilScale;
        modifiedVertices++;
      }
    } else {
      setTerrainDeltaAt(e.gx, e.gz, e.nextDelta);
      modifiedVertices++;
    }
  }

  const nextSoilReserve = Math.max(0, Math.round((params.soilReserve + actualSoilDelta) * 10) / 10);

  return {
    nextSoilReserve,
    soilDelta: Math.round(actualSoilDelta * 10) / 10,
    modifiedVertices,
    soilDepleted,
  };
}

export function sampleHeightForFlatten(pos: Vec2): number {
  return sampleTerrainHeight(pos.x, pos.z);
}
