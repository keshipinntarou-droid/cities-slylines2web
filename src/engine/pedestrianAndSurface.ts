// === [MODULE: Simulation] ===
// 植生（₡10・成長・EU/NA樹種）・歩道（高架/トンネル/切土盛土/3種専用橋梁）・サーフェス（5種地表ペイント）

import { dist2D, evalCubicLength2D } from './bezier';
import { sampleTerrainHeight, WATER_LEVEL } from './terrain';
import {
  ElevationMode,
  PedestrianBridgeStyle,
  PedestrianPathSegment,
  SurfacePatch,
  SurfaceType,
  Vec2,
  Vec3,
  VegetationItem,
  VegetationPlacementMode,
  VegetationSpecies,
  ZoneTheme,
} from './types';

export const VEGETATION_COST_PER_TREE = 10;

export interface VegetationSpeciesSpec {
  id: VegetationSpecies;
  nameJa: string;
  preferredTheme: ZoneTheme;
  baseHeightMeters: number;
  canopyRadius: number;
}

export const VEGETATION_SPECIES: VegetationSpeciesSpec[] = [
  { id: 'broadleaf', nameJa: '広葉樹（オーク/カエデ）', preferredTheme: 'eu', baseHeightMeters: 10.5, canopyRadius: 4.2 },
  { id: 'conifer', nameJa: '針葉樹（トウヒ/マツ）', preferredTheme: 'na', baseHeightMeters: 12.5, canopyRadius: 3.1 },
  { id: 'shrub', nameJa: '低木（生垣）', preferredTheme: 'unthemed', baseHeightMeters: 2.8, canopyRadius: 2.1 },
  { id: 'flowering', nameJa: '花低木・桜', preferredTheme: 'eu', baseHeightMeters: 4.6, canopyRadius: 2.8 },
  { id: 'palm', nameJa: 'ヤシ類（沿岸）', preferredTheme: 'na', baseHeightMeters: 11.0, canopyRadius: 3.4 },
];

export interface BridgeStyleSpec {
  id: PedestrianBridgeStyle;
  nameJa: string;
  costMultiplier: number;
}

export const PEDESTRIAN_BRIDGE_STYLES: BridgeStyleSpec[] = [
  { id: 'standard', nameJa: '標準歩道', costMultiplier: 1.0 },
  { id: 'cableStayed', nameJa: '斜張歩道橋', costMultiplier: 2.4 },
  { id: 'tiedArch', nameJa: 'タイドアーチ歩道橋', costMultiplier: 2.2 },
  { id: 'coveredModern', nameJa: 'モダン屋根付き橋', costMultiplier: 1.9 },
];

export interface SurfaceSpec {
  id: SurfaceType;
  nameJa: string;
  colorHex: string;
  costPerPatch: number;
}

export const SURFACE_SPECS: SurfaceSpec[] = [
  { id: 'concrete', nameJa: 'コンクリート', colorHex: '#9ba2aa', costPerPatch: 40 },
  { id: 'grass', nameJa: '芝生', colorHex: '#4f8245', costPerPatch: 25 },
  { id: 'pavement', nameJa: '舗装（石畳）', colorHex: '#7d838c', costPerPatch: 55 },
  { id: 'sand', nameJa: '砂', colorHex: '#ccb88f', costPerPatch: 30 },
  { id: 'tile', nameJa: 'タイル広場', colorHex: '#b8a99a', costPerPatch: 65 },
];

/**
 * 植生配置（単木 ₡10 または ブラシ配置）
 */
export function placeVegetation(
  existing: VegetationItem[],
  center: Vec2,
  species: VegetationSpecies,
  theme: ZoneTheme,
  mode: VegetationPlacementMode,
  brushRadiusMeters: number,
  treasury: number
): { added: VegetationItem[]; totalCost: number; error?: string } {
  const candidates: Vec2[] = [];
  if (mode === 'single') {
    candidates.push(center);
  } else {
    const r = Math.max(8, brushRadiusMeters);
    const count = Math.min(12, Math.max(3, Math.round(r / 4)));
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (center.x * 0.13 + center.z * 0.07);
      const rad = ((i % 3) * 0.32 + 0.18) * r;
      candidates.push({
        x: center.x + Math.cos(ang) * rad,
        z: center.z + Math.sin(ang) * rad,
      });
    }
  }

  const added: VegetationItem[] = [];
  let cost = 0;

  for (let i = 0; i < candidates.length; i++) {
    const pt = candidates[i];
    const h = sampleTerrainHeight(pt.x, pt.z);
    if (h < WATER_LEVEL + 0.25) continue;

    // 近接重複ガード（ブラシ密度調整）
    const tooClose =
      existing.some((v) => dist2D(v, pt) < 3.6) ||
      added.some((v) => dist2D(v, pt) < 3.6);
    if (tooClose) continue;

    if (treasury < cost + VEGETATION_COST_PER_TREE) {
      if (added.length === 0) {
        return { added: [], totalCost: 0, error: '資金不足です（1本 ₡10）' };
      }
      break;
    }

    cost += VEGETATION_COST_PER_TREE;
    added.push({
      id: `veg_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 5)}`,
      x: pt.x,
      z: pt.z,
      species,
      theme,
      growth: 0.38, // 植樹直後は若木、時間経過で 1.0 へ成長
      maxScale: 0.88 + (((Math.abs(Math.sin(pt.x * 1.7 + pt.z * 2.3)) * 100) % 28) / 100),
      seed: Math.floor(Math.abs(pt.x * 73 + pt.z * 137)) >>> 0,
    });
  }

  if (added.length === 0 && mode === 'single') {
    const h = sampleTerrainHeight(center.x, center.z);
    if (h < WATER_LEVEL + 0.25) {
      return { added: [], totalCost: 0, error: '水面下には植樹できません' };
    }
  }

  return { added, totalCost: cost };
}

/**
 * 植生の時間成長更新
 */
export function advanceVegetationGrowth(items: VegetationItem[], deltaGrowth: number): boolean {
  let changed = false;
  for (const item of items) {
    if (item.growth < 1.0) {
      item.growth = Math.min(1.0, item.growth + deltaGrowth);
      changed = true;
    }
  }
  return changed;
}

/**
 * 歩道セグメント構築＆コスト計算
 */
export function createPedestrianPath(
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  elevationMode: ElevationMode,
  bridgeStyle: PedestrianBridgeStyle,
  treasury: number
): { path: PedestrianPathSegment | null; cost: number; error?: string } {
  const len = evalCubicLength2D(p0, p1, p2, p3, 24);
  if (len < 3) {
    return { path: null, cost: 0, error: '歩道が短すぎます（最小3m）' };
  }
  const styleMult =
    PEDESTRIAN_BRIDGE_STYLES.find((b) => b.id === bridgeStyle)?.costMultiplier ?? 1.0;
  const elevMult =
    elevationMode === 'elevated'
      ? 1.6
      : elevationMode === 'tunnel'
      ? 2.2
      : elevationMode === 'cutAndFill'
      ? 1.25
      : 1.0;
  const cost = Math.max(15, Math.round(len * 8 * elevMult * styleMult));

  if (treasury < cost) {
    return { path: null, cost, error: '資金不足です' };
  }

  return {
    path: {
      id: `ped_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      p0: { ...p0 },
      p1: { ...p1 },
      p2: { ...p2 },
      p3: { ...p3 },
      elevationMode,
      bridgeStyle,
      lengthMeters: len,
    },
    cost,
  };
}

/**
 * サーフェスペイント配置（重複除去・コスト計算）
 */
export function placeSurfacePatch(
  existing: SurfacePatch[],
  center: Vec2,
  type: SurfaceType,
  radius: number,
  treasury: number
): { patch: SurfacePatch | null; cost: number; error?: string } {
  const clampedR = Math.max(4, Math.min(48, radius));
  // ほぼ同位置・同種別の重複を防ぐ
  for (const p of existing) {
    if (p.type === type && dist2D(p.center, center) < clampedR * 0.35 && Math.abs(p.radius - clampedR) < 4) {
      return { patch: null, cost: 0 };
    }
  }
  const spec = SURFACE_SPECS.find((s) => s.id === type) ?? SURFACE_SPECS[0];
  const cost = Math.round(spec.costPerPatch * (clampedR / 14));
  if (treasury < cost) {
    return { patch: null, cost, error: '資金不足です' };
  }

  return {
    patch: {
      id: `surf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      type,
      center: { ...center },
      radius: clampedR,
    },
    cost,
  };
}
