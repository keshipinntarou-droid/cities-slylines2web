// === [MODULE: Simulation] ===
// 8m×8mゾーニンググリッド・テーマ(NA/EU/Unthemed)・塗り3モード・5大ゾーン・区画再分割・建物Lv1〜5成長エンジン

import {
  buildZoningCellsForSegment,
  dist2D,
  evalCubic,
  sampleCubicUniform,
} from './bezier';
import { CELL_SIZE, getRoadSpec } from './progression';
import { getMilestoneForXp } from './progressionTree';
import {
  getRiverCenterZ,
  sampleNaturalResources,
  sampleTerrainHeight,
  sampleTerrainSlope,
  WATER_LEVEL,
} from './terrain';
import {
  RoadSegment,
  SpecializedArea,
  Vec2,
  ZoneBrushMode,
  ZoneCategory,
  ZoneCell,
  ZonedBuilding,
  ZoneSubtypeId,
  ZoneSubtypeSpec,
  ZoneTheme,
} from './types';

export const ZONE_SUBTYPES: ZoneSubtypeSpec[] = [
  // 1. Residential（住宅）
  {
    id: 'res_low',
    category: 'residential',
    nameJa: '低密度住宅',
    nameEn: 'Low Density Housing',
    colorHex: '#4ade80',
    minCols: 2,
    maxCols: 4,
    minRows: 2,
    maxRows: 6,
    maxTiles: 24,
    taxPerCapita: 1.4,
    baseRentFactor: 1.0,
    pollution: 0.05,
    noise: 0.08,
    unlockMilestone: 0,
    descriptionJa: '2×2〜4×6（4〜24タイル）。少人数で1人あたり税収が高い家族・高齢者向け戸建。',
  },
  {
    id: 'res_waterfront',
    category: 'residential',
    nameJa: '水辺低密度住宅',
    nameEn: 'Waterfront Housing',
    colorHex: '#2dd4bf',
    minCols: 2,
    maxCols: 4,
    minRows: 2,
    maxRows: 6,
    maxTiles: 24,
    taxPerCapita: 1.55,
    baseRentFactor: 1.15,
    pollution: 0.04,
    noise: 0.06,
    requiresWaterfront: true,
    unlockMilestone: 0,
    descriptionJa: '水辺（川・湾沿い）で魅力・地価ボーナスを得る水辺住宅（4〜24タイル）。',
  },
  {
    id: 'res_row',
    category: 'residential',
    nameJa: '中密度テラスハウス',
    nameEn: 'Medium Density Row Housing',
    colorHex: '#22c55e',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.15,
    baseRentFactor: 1.25,
    pollution: 0.08,
    noise: 0.14,
    unlockMilestone: 0,
    descriptionJa: '4〜36タイル（2×2〜6×6）。連続町家・長屋型の中密度住宅。',
  },
  {
    id: 'res_medium',
    category: 'residential',
    nameJa: '中密度アパート',
    nameEn: 'Medium Density Housing',
    colorHex: '#16a34a',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.05,
    baseRentFactor: 1.45,
    pollution: 0.1,
    noise: 0.2,
    unlockMilestone: 0,
    descriptionJa: '4〜36タイル（2×2〜6×6）。バランスの取れた中層集合住宅。',
  },
  {
    id: 'res_high',
    category: 'residential',
    nameJa: '高密度アパート',
    nameEn: 'High Density Housing',
    colorHex: '#15803d',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 0.72,
    baseRentFactor: 2.1,
    pollution: 0.16,
    noise: 0.32,
    unlockMilestone: 0,
    descriptionJa: '4〜36タイル（2×2〜6×6）。大人数収容・学生/単身向け・1人あたり税収低め。',
  },
  {
    id: 'res_low_rent',
    category: 'residential',
    nameJa: '低家賃住宅',
    nameEn: 'Low Rent Housing',
    colorHex: '#84cc16',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 0.55,
    baseRentFactor: 0.68,
    pollution: 0.14,
    noise: 0.28,
    unlockMilestone: 0,
    descriptionJa: '4〜36タイル。安価な家賃負担で居住可能だが税収は低い集合住宅。',
  },
  {
    id: 'res_mixed',
    category: 'residential',
    nameJa: '複合住宅（商業+住居）',
    nameEn: 'Mixed Housing',
    colorHex: '#10b981',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.1,
    baseRentFactor: 1.35,
    pollution: 0.14,
    noise: 0.42,
    unlockMilestone: 0,
    descriptionJa: '1階商業・上層住宅（4〜36タイル）。商業が家賃を一部負担する代わりに騒音が発生。',
  },

  // 2. Commercial（商業）
  {
    id: 'com_low',
    category: 'commercial',
    nameJa: '低密度商業',
    nameEn: 'Low Density Commercial',
    colorHex: '#60a5fa',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.35,
    baseRentFactor: 1.4,
    pollution: 0.12,
    noise: 0.32,
    unlockMilestone: 0,
    descriptionJa: '市内製造・輸入商品を市民へ販売。住宅近くで顧客獲得しやすい。',
  },
  {
    id: 'com_high',
    category: 'commercial',
    nameJa: '高密度商業',
    nameEn: 'High Density Commercial',
    colorHex: '#2563eb',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.65,
    baseRentFactor: 2.0,
    pollution: 0.18,
    noise: 0.48,
    unlockMilestone: 0,
    descriptionJa: '大規模百貨店・商業ビル。高い雇用と商業収益を生む。',
  },

  // 3. Industrial（工業）
  {
    id: 'ind_manufacturing',
    category: 'industrial',
    nameJa: '一般製造業（工業）',
    nameEn: 'Manufacturing Industry',
    colorHex: '#f59e0b',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.45,
    baseRentFactor: 1.35,
    pollution: 0.85,
    noise: 0.72,
    unlockMilestone: 0,
    descriptionJa: '原材料から製品を製造。地元販売が最高収益だが騒音・大気/土壌汚染が発生。',
  },

  // 4. Office（オフィス）
  {
    id: 'off_low',
    category: 'office',
    nameJa: '低密度オフィス',
    nameEn: 'Low Density Office',
    colorHex: '#a78bfa',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.5,
    baseRentFactor: 1.75,
    pollution: 0.04,
    noise: 0.14,
    unlockMilestone: 0,
    descriptionJa: '無形財・サービスを生産。低汚染で住宅と工業の緩衝帯に最適。',
  },
  {
    id: 'off_high',
    category: 'office',
    nameJa: '高密度オフィス',
    nameEn: 'High Density Office',
    colorHex: '#7c3aed',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.9,
    baseRentFactor: 2.45,
    pollution: 0.06,
    noise: 0.22,
    unlockMilestone: 0,
    descriptionJa: '高層金融・ITオフィス。高学歴雇用と高い無形財生産を担う。',
  },

  // 5. Specialized Industry（特化産業：初期4種＋マイルストーン連動）
  {
    id: 'spec_livestock',
    category: 'specialized',
    nameJa: '特化：畜産農場',
    nameEn: 'Livestock Farming',
    colorHex: '#d97706',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.15,
    baseRentFactor: 0.9,
    pollution: 0.35,
    noise: 0.3,
    unlockMilestone: 0,
    descriptionJa: '初期解放。資源埋蔵量に依存せず畜産原材料を安定供給。',
  },
  {
    id: 'spec_stone',
    category: 'specialized',
    nameJa: '特化：石材採掘',
    nameEn: 'Stone Quarrying',
    colorHex: '#94a3b8',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.2,
    baseRentFactor: 0.95,
    pollution: 0.45,
    noise: 0.65,
    unlockMilestone: 0,
    descriptionJa: '初期解放。資源埋蔵量に依存せず建材用石材を供給。',
  },
  {
    id: 'spec_grain',
    category: 'specialized',
    nameJa: '特化：穀物農業',
    nameEn: 'Grain Farming',
    colorHex: '#eab308',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.1,
    baseRentFactor: 0.85,
    pollution: 0.12,
    noise: 0.18,
    unlockMilestone: 0,
    descriptionJa: '初期解放。肥沃度依存の再生可能農地（汚染で生産性悪化）。',
  },
  {
    id: 'spec_forestry',
    category: 'specialized',
    nameJa: '特化：林業',
    nameEn: 'Forestry',
    colorHex: '#059669',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.15,
    baseRentFactor: 0.88,
    pollution: 0.08,
    noise: 0.25,
    unlockMilestone: 0,
    descriptionJa: '初期解放。森林資源依存の再生可能林業（汚染で悪化）。',
  },
  {
    id: 'spec_vegetables',
    category: 'specialized',
    nameJa: '特化：野菜栽培（Lv1）',
    nameEn: 'Vegetable Farming',
    colorHex: '#65a30d',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.25,
    baseRentFactor: 0.92,
    pollution: 0.1,
    noise: 0.15,
    unlockMilestone: 1,
    descriptionJa: 'Tiny Village（Lv1）解放。高付加価値の農産物供給。',
  },
  {
    id: 'spec_coal',
    category: 'specialized',
    nameJa: '特化：石炭採掘（Lv1）',
    nameEn: 'Coal Mining',
    colorHex: '#475569',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.4,
    baseRentFactor: 1.05,
    pollution: 0.78,
    noise: 0.7,
    unlockMilestone: 1,
    descriptionJa: 'Tiny Village（Lv1）解放。発電・製鉄用石炭を採掘。',
  },
  {
    id: 'spec_ore',
    category: 'specialized',
    nameJa: '特化：鉱石採掘（Lv3）',
    nameEn: 'Ore Mining',
    colorHex: '#3b82f6',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.6,
    baseRentFactor: 1.2,
    pollution: 0.8,
    noise: 0.75,
    unlockMilestone: 3,
    descriptionJa: 'Large Village（Lv3）解放。地下鉱石を採掘（採掘で枯渇）。',
  },
  {
    id: 'spec_oil',
    category: 'specialized',
    nameJa: '特化：石油掘削（Lv4）',
    nameEn: 'Oil Drilling',
    colorHex: '#1e293b',
    minCols: 2,
    maxCols: 6,
    minRows: 2,
    maxRows: 6,
    maxTiles: 36,
    taxPerCapita: 1.85,
    baseRentFactor: 1.35,
    pollution: 0.92,
    noise: 0.78,
    unlockMilestone: 4,
    descriptionJa: 'Grand Village（Lv4）解放。石油資源を掘削（採掘で枯渇）。',
  },
];

export const ZONE_SUBTYPE_MAP = new Map<string, ZoneSubtypeSpec>(
  ZONE_SUBTYPES.map((z) => [z.id, z])
);

export function getZoneSpec(id: ZoneSubtypeId): ZoneSubtypeSpec | null {
  if (id === 'dezone') return null;
  return ZONE_SUBTYPE_MAP.get(id) ?? null;
}

export function isSpecializedSubtype(
  id: ZoneSubtypeId
): id is SpecializedArea['subtype'] {
  return id.startsWith('spec_');
}

/**
 * マイルストーン段階計算（XPベース：20段階の土台、Phase 3特化産業解放連動）
 */
export function computeMilestoneLevel(xp: number): number {
  return getMilestoneForXp(xp);
}

export const MILESTONE_NAMES = [
  'Start',
  'Tiny Village',
  'Small Village',
  'Large Village',
  'Grand Village',
  'Tiny Town',
  'Boom Town',
  'Busy Town',
  'Big Town',
  'Great Town',
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pointNearAnyRoadSurface(
  pt: Vec2,
  segments: Iterable<RoadSegment>
): boolean {
  for (const seg of segments) {
    const spec = getRoadSpec(seg.typeId);
    const minDist = spec.widthMeters * 0.5 + 1.5;
    const steps = 12;
    for (let i = 0; i <= steps; i++) {
      const p = evalCubic(seg.p0, seg.p1, seg.p2, seg.p3, i / steps);
      if (Math.hypot(pt.x - p.x, pt.z - p.z) < minDist) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 道路ネットワーク変更時に8m×8mゾーニングセルを再生成・既存塗装を保持
 */
export function rebuildZoneCellsFromGraph(
  segments: Map<string, RoadSegment>,
  existingCells: ZoneCell[],
  defaultTheme: ZoneTheme
): ZoneCell[] {
  // 既存塗装を空間座標キー (4m量子化) でキャッシュし、Replace/分割時も極力引き継ぐ
  const prevBySpatial = new Map<string, { zoneType: ZoneCell['zoneType']; theme: ZoneTheme }>();
  const prevById = new Map<string, { zoneType: ZoneCell['zoneType']; theme: ZoneTheme }>();
  for (const c of existingCells) {
    if (c.zoneType) {
      const key = `${Math.round(c.center.x / 4)}_${Math.round(c.center.z / 4)}`;
      prevBySpatial.set(key, { zoneType: c.zoneType, theme: c.theme });
      prevById.set(c.id, { zoneType: c.zoneType, theme: c.theme });
    }
  }

  const orderedSegments = Array.from(segments.values()).sort((a, b) => a.createdAt - b.createdAt);
  const allSegs = orderedSegments;
  const acceptedCenters: Vec2[] = [];
  const nextCells: ZoneCell[] = [];

  for (const seg of orderedSegments) {
    const spec = getRoadSpec(seg.typeId);
    if (!spec.allowsZoning) continue;
    if (seg.elevationMode === 'elevated' || seg.elevationMode === 'tunnel') continue;

    const halfW = spec.widthMeters * 0.5;
    const quads = buildZoningCellsForSegment(seg.p0, seg.p1, seg.p2, seg.p3, halfW, 6);
    const samples = sampleCubicUniform(seg.p0, seg.p1, seg.p2, seg.p3, 2.0);
    const segLen = samples[samples.length - 1]?.distance || 1;

    for (const q of quads) {
      const cx = (q.corners[0].x + q.corners[1].x + q.corners[2].x + q.corners[3].x) * 0.25;
      const cz = (q.corners[0].z + q.corners[1].z + q.corners[2].z + q.corners[3].z) * 0.25;
      const center = { x: cx, z: cz };

      const groundY = sampleTerrainHeight(cx, cz);
      const slope = sampleTerrainSlope(cx, cz);
      if (groundY < WATER_LEVEL + 0.35 || slope > 0.78) continue;

      // 他道路車線との重なり排除
      if (pointNearAnyRoadSurface(center, allSegs)) continue;

      // 既生成セルとの重複排除（7.2m未満の重なりをブロック）
      let overlaps = false;
      for (let i = acceptedCenters.length - 1; i >= Math.max(0, acceptedCenters.length - 250); i--) {
        if (dist2D(center, acceptedCenters[i]) < 7.1) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      // 道路方向に向いた建物回転角（+Z前方＝道路側）
      const frontMidX = (q.corners[0].x + q.corners[1].x) * 0.5;
      const frontMidZ = (q.corners[0].z + q.corners[1].z) * 0.5;
      const toRoadX = frontMidX - cx;
      const toRoadZ = frontMidZ - cz;
      const rotationY = Math.atan2(toRoadX, toRoadZ);

      const id = `${seg.id}_${q.side}_${q.col}_${q.row}`;
      const spatialKey = `${Math.round(cx / 4)}_${Math.round(cz / 4)}`;
      const preserved = prevById.get(id) ?? prevBySpatial.get(spatialKey);

      const tApprox = Math.min(1, ((q.col + 0.5) * CELL_SIZE) / segLen);
      const roadSample = samples[Math.min(samples.length - 1, Math.floor(tApprox * (samples.length - 1)))];
      const roadGroundDiff = Math.abs((roadSample?.pos.y ?? groundY) - groundY);
      if (roadGroundDiff > 9) continue;

      acceptedCenters.push(center);
      nextCells.push({
        id,
        segmentId: seg.id,
        side: q.side,
        col: q.col,
        row: q.row,
        center,
        corners: q.corners,
        rotationY,
        zoneType: preserved?.zoneType ?? null,
        theme: preserved?.theme ?? defaultTheme,
        occupiedLotId: null,
        landValue: computeCellLandValue(center, spec.hierarchy, []),
        groundY,
      });
    }
  }

  return nextCells;
}

/**
 * 地価計算（水辺ボーナス・道路階層・周辺商業/オフィス・工業汚染減算・人為ブースト）
 */
export function computeCellLandValue(
  pos: Vec2,
  roadHierarchy: string,
  buildings: ZonedBuilding[],
  landValueBoost = 0
): number {
  const riverDist = Math.abs(pos.z - getRiverCenterZ(pos.x));
  const waterfrontBonus = Math.max(0, 1 - riverDist / 110) * 38;
  const hierarchyBonus =
    roadHierarchy === 'arterial' ? 16 : roadHierarchy === 'collector' ? 10 : 4;

  let envDelta = 0;
  for (const b of buildings) {
    const d = dist2D(pos, b.center);
    if (d > 140 || d < 1) continue;
    const falloff = 1 - d / 140;
    if (b.category === 'industrial') envDelta -= 24 * falloff;
    else if (b.category === 'commercial' || b.category === 'office') envDelta += 14 * falloff;
  }

  const raw = 28 + waterfrontBonus + hierarchyBonus + envDelta + landValueBoost;
  return Math.round(Math.max(10, Math.min(240, raw)));
}

/**
 * 塗りモード3種（Paint / Fill / Marquee）の適用
 */
export function applyZoneBrush(
  cells: ZoneCell[],
  mode: ZoneBrushMode,
  subtype: ZoneSubtypeId,
  theme: ZoneTheme,
  params: {
    cursor?: Vec2;
    brushRadius?: number;
    marqueeMin?: Vec2;
    marqueeMax?: Vec2;
  }
): { changedCount: number } {
  const zoneValue = subtype === 'dezone' ? null : subtype;
  let changed = 0;

  if (mode === 'paint' && params.cursor) {
    const r = params.brushRadius ?? 14;
    for (const c of cells) {
      if (dist2D(c.center, params.cursor) <= r) {
        if (c.zoneType !== zoneValue || (zoneValue && c.theme !== theme)) {
          c.zoneType = zoneValue;
          c.theme = theme;
          changed++;
        }
      }
    }
    return { changedCount: changed };
  }

  if (mode === 'marquee' && params.marqueeMin && params.marqueeMax) {
    const minX = Math.min(params.marqueeMin.x, params.marqueeMax.x);
    const maxX = Math.max(params.marqueeMin.x, params.marqueeMax.x);
    const minZ = Math.min(params.marqueeMin.z, params.marqueeMax.z);
    const maxZ = Math.max(params.marqueeMin.z, params.marqueeMax.z);
    for (const c of cells) {
      if (
        c.center.x >= minX &&
        c.center.x <= maxX &&
        c.center.z >= minZ &&
        c.center.z <= maxZ
      ) {
        if (c.zoneType !== zoneValue || (zoneValue && c.theme !== theme)) {
          c.zoneType = zoneValue;
          c.theme = theme;
          changed++;
        }
      }
    }
    return { changedCount: changed };
  }

  if (mode === 'fill' && params.cursor) {
    // 最も近いセルを起点に、同一セグメント・同一側で隣接する同属性セルをフラッドフィル
    let seed: ZoneCell | null = null;
    let bestD = 16;
    for (const c of cells) {
      const d = dist2D(c.center, params.cursor);
      if (d < bestD) {
        bestD = d;
        seed = c;
      }
    }
    if (!seed) return { changedCount: 0 };

    const targetInitialZone = seed.zoneType;
    const sameBlock = cells.filter(
      (c) => c.segmentId === seed!.segmentId && c.side === seed!.side
    );
    const byGrid = new Map<string, ZoneCell>();
    for (const c of sameBlock) byGrid.set(`${c.col}_${c.row}`, c);

    const queue: ZoneCell[] = [seed];
    const visited = new Set<string>([seed.id]);

    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur.zoneType !== zoneValue || (zoneValue && cur.theme !== theme)) {
        cur.zoneType = zoneValue;
        cur.theme = theme;
        changed++;
      }
      const neighbors = [
        byGrid.get(`${cur.col + 1}_${cur.row}`),
        byGrid.get(`${cur.col - 1}_${cur.row}`),
        byGrid.get(`${cur.col}_${cur.row + 1}`),
        byGrid.get(`${cur.col}_${cur.row - 1}`),
      ];
      for (const nb of neighbors) {
        if (!nb || visited.has(nb.id)) continue;
        if (nb.zoneType !== targetInitialZone) continue;
        visited.add(nb.id);
        queue.push(nb);
      }
    }
    return { changedCount: changed };
  }

  return { changedCount: 0 };
}

/**
 * 建物家賃概念式（Economy 2.0仕様書準拠）:
 * Rent = (LandValue + (ZoneType × BuildingLevel)) × LotSize × SpaceMultiplier
 */
export function computeBuildingRent(
  landValue: number,
  spec: ZoneSubtypeSpec,
  level: number,
  lotTiles: number,
  theme: ZoneTheme
): { rentPerTenant: number; maintenanceCost: number; households: number; jobs: number } {
  const isDense =
    spec.id === 'res_high' ||
    spec.id === 'res_medium' ||
    spec.id === 'res_mixed' ||
    spec.id === 'com_high' ||
    spec.id === 'off_high';
  const spaceMult = isDense ? 0.58 : 1.05;
  const themeFactor = theme === 'eu' ? 0.96 : 1.0;

  // 高層ほど多くの賃借人で維持費を均等負担できる
  const capacityFactor =
    spec.id === 'res_high'
      ? Math.max(8, Math.round(lotTiles * (2.2 + level * 0.8)))
      : spec.id === 'res_medium' || spec.id === 'res_row' || spec.id === 'res_mixed' || spec.id === 'res_low_rent'
      ? Math.max(3, Math.round(lotTiles * (0.85 + level * 0.35)))
      : spec.category === 'residential'
      ? Math.max(1, Math.round((lotTiles / 6) * (1 + (level > 3 ? 1 : 0))))
      : 0;

  const jobsFactor =
    spec.category === 'residential'
      ? spec.id === 'res_mixed'
        ? Math.max(4, Math.round(lotTiles * 0.6))
        : 0
      : Math.max(4, Math.round(lotTiles * (0.8 + level * 0.45)));

  const tenants = Math.max(1, capacityFactor + Math.ceil(jobsFactor * 0.35));
  const rawTotalRent =
    (landValue * 0.9 + spec.baseRentFactor * 22 * level) *
    Math.sqrt(lotTiles) *
    spaceMult *
    themeFactor;

  // 複合住宅は1階商業が家賃を一部負担（約28%軽減）
  const mixedRelief = spec.id === 'res_mixed' ? 0.72 : 1.0;
  const maintenanceCost = Math.round(rawTotalRent * (0.38 + level * 0.09));
  const rentPerTenant = Math.round((rawTotalRent * mixedRelief) / tenants);

  return {
    rentPerTenant,
    maintenanceCost,
    households: capacityFactor,
    jobs: jobsFactor,
  };
}

function getBuildingColorPalette(
  category: ZoneCategory,
  theme: ZoneTheme,
  seed: number
): { wallColor: number; roofColor: number; windowWarmth: number } {
  const rand = mulberry32(seed);
  const naResidentialWalls = [0xd6cab8, 0xc4b097, 0xb8c4cc, 0xd9cbb8, 0x9faab5, 0xcab39a];
  const euResidentialWalls = [0xe2d4be, 0xd9b89c, 0xc99c80, 0xdcd6c8, 0xc7bba8, 0xd1b39b];
  const commercialWalls = [0x9fb0c4, 0x8ea0b5, 0xb5bcc4, 0x798ca3, 0xc6c0b6];
  const industrialWalls = [0x8c877c, 0x757b82, 0x9c8b70, 0x676d75, 0x8a7d6d];
  const officeWalls = [0x7b90a8, 0x607791, 0x8b9eb3, 0x52657a, 0x92a4b8];
  const specWalls = [0x9c8e73, 0x857862, 0x73826d, 0x8f887d];

  const roofPalette =
    theme === 'eu'
      ? [0x9e4b38, 0x854134, 0x575c63, 0x7c4a3a]
      : [0x4c5259, 0x3b4148, 0x635952, 0x545b63];

  let pool = naResidentialWalls;
  if (category === 'residential') {
    pool = theme === 'eu' ? euResidentialWalls : naResidentialWalls;
  } else if (category === 'commercial') pool = commercialWalls;
  else if (category === 'industrial') pool = industrialWalls;
  else if (category === 'office') pool = officeWalls;
  else pool = specWalls;

  return {
    wallColor: pool[Math.floor(rand() * pool.length)],
    roofColor: roofPalette[Math.floor(rand() * roofPalette.length)],
    windowWarmth: 0.75 + rand() * 0.5,
  };
}

/**
 * 区画パッキング＆再分割ロジック：
 * 1) 道路に面した(row=0)セルを起点に、大きいロット（例: 4×4, 6×6）を2×2より優先してパック
 * 2) 地価上昇で1人あたり家賃負担が高すぎる低密度大区画は小さいロットへ再分割
 */
export function packLotsAndGrowBuildings(
  cells: ZoneCell[],
  existingBuildings: ZonedBuilding[],
  segments: Map<string, RoadSegment>,
  landValueBoost = 0,
  simTicks = 0
): ZonedBuilding[] {
  // 既存建物の状態を (segmentId, side, startCol, startRow, zoneType) で保持
  const prevMap = new Map<string, ZonedBuilding>();
  for (const b of existingBuildings) {
    prevMap.set(`${b.segmentId}_${b.side}_${b.startCol}_${b.startRow}_${b.zoneType}`, b);
  }

  // セグメント＆サイド単位でグループ化
  const groups = new Map<string, ZoneCell[]>();
  for (const c of cells) {
    c.occupiedLotId = null;
    const spec = c.zoneType ? getZoneSpec(c.zoneType) : null;
    const seg = segments.get(c.segmentId);
    const hierarchy = seg ? getRoadSpec(seg.typeId).hierarchy : 'local';
    c.landValue = computeCellLandValue(c.center, hierarchy, existingBuildings, landValueBoost);
    if (!spec) continue;
    const key = `${c.segmentId}_${c.side}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(c);
  }

  const nextBuildings: ZonedBuilding[] = [];

  for (const [, blockCells] of groups) {
    const grid = new Map<string, ZoneCell>();
    let maxCol = 0;
    for (const c of blockCells) {
      grid.set(`${c.col}_${c.row}`, c);
      if (c.col > maxCol) maxCol = c.col;
    }

    // 大きい区画候補リスト（大きいロットを2×2×2より優先）
    const candidateSizes: Array<[number, number]> = [
      [6, 6],
      [6, 4],
      [4, 6],
      [4, 4],
      [4, 3],
      [3, 4],
      [3, 3],
      [3, 2],
      [2, 3],
      [2, 2],
    ];

    for (let col = 0; col <= maxCol; col++) {
      const roadEdgeCell = grid.get(`${col}_0`);
      if (!roadEdgeCell || !roadEdgeCell.zoneType || roadEdgeCell.occupiedLotId) continue;

      const spec = getZoneSpec(roadEdgeCell.zoneType)!;
      const localLV = roadEdgeCell.landValue;

      // 地価上昇時の再分割ルール：
      // 地価が高い場合、低密度/中密度大区画（>=4×4）は家賃負担抑制のため小さいロット(maxCols=2または3)へ縮小再分割
      const highLandValueSplit =
        localLV >= 95 && (spec.id === 'res_low' || spec.id === 'res_waterfront' || spec.id === 'res_row');
      const effectiveMaxCols = highLandValueSplit ? 2 : spec.maxCols;
      const effectiveMaxRows = highLandValueSplit ? 3 : spec.maxRows;

      let chosen: { w: number; d: number; lotCells: ZoneCell[] } | null = null;

      for (const [w, d] of candidateSizes) {
        if (w < spec.minCols || w > effectiveMaxCols) continue;
        if (d < spec.minRows || d > effectiveMaxRows) continue;
        if (w * d > spec.maxTiles) continue;

        const lotCells: ZoneCell[] = [];
        let ok = true;
        for (let dc = 0; dc < w && ok; dc++) {
          for (let dr = 0; dr < d && ok; dr++) {
            const cell = grid.get(`${col + dc}_${dr}`);
            if (
              !cell ||
              cell.occupiedLotId !== null ||
              cell.zoneType !== roadEdgeCell.zoneType
            ) {
              ok = false;
            } else {
              lotCells.push(cell);
            }
          }
        }
        if (ok) {
          chosen = { w, d, lotCells };
          break;
        }
      }

      if (!chosen) continue;

      const prevKey = `${roadEdgeCell.segmentId}_${roadEdgeCell.side}_${col}_0_${roadEdgeCell.zoneType}`;
      const prev = prevMap.get(prevKey);
      // 同一サイズまたは同位置ならレベルを引き継ぐ（再分割された場合はLv1から再建築）
      const preservedLevel: 1 | 2 | 3 | 4 | 5 =
        prev && prev.cols === chosen.w && prev.rows === chosen.d ? prev.level : 1;
      let level = preservedLevel;
      let condition = prev && prev.cols === chosen.w && prev.rows === chosen.d ? prev.condition : 55;

      // 中心座標と平均地面高さを算出
      let sumX = 0;
      let sumZ = 0;
      let minY = Infinity;
      let avgLV = 0;
      for (const lc of chosen.lotCells) {
        sumX += lc.center.x;
        sumZ += lc.center.z;
        avgLV += lc.landValue;
        const h = sampleTerrainHeight(lc.center.x, lc.center.z);
        if (h < minY) minY = h;
      }
      const center = { x: sumX / chosen.lotCells.length, z: sumZ / chosen.lotCells.length };
      const lotLV = Math.round(avgLV / chosen.lotCells.length);

      // 成長シミュレーション（維持費支払い判定とレベルアップ）
      const econ = computeBuildingRent(lotLV, spec, level, chosen.w * chosen.d, roadEdgeCell.theme);
      const affordableLimit = spec.id === 'res_low_rent' ? 140 : spec.category === 'office' ? 420 : 250;
      if (simTicks > 0) {
        if (econ.rentPerTenant <= affordableLimit) {
          condition = Math.min(100, condition + simTicks * 16);
          if (condition >= 100 && level < 5) {
            level = (level + 1) as 1 | 2 | 3 | 4 | 5;
            condition = 48;
          }
        } else {
          condition = Math.max(0, condition - simTicks * 12);
        }
      }

      const finalEcon = computeBuildingRent(lotLV, spec, level, chosen.w * chosen.d, roadEdgeCell.theme);
      const id = prev && prev.cols === chosen.w && prev.rows === chosen.d
        ? prev.id
        : `zb_${hashString(prevKey).toString(36)}`;

      for (const lc of chosen.lotCells) {
        lc.occupiedLotId = id;
      }

      const seed = hashString(id);
      const palette = getBuildingColorPalette(spec.category, roadEdgeCell.theme, seed);

      nextBuildings.push({
        id,
        segmentId: roadEdgeCell.segmentId,
        side: roadEdgeCell.side,
        startCol: col,
        startRow: 0,
        cols: chosen.w,
        rows: chosen.d,
        center,
        baseY: minY,
        rotationY: roadEdgeCell.rotationY,
        zoneType: spec.id,
        category: spec.category,
        theme: roadEdgeCell.theme,
        level,
        condition,
        maintenanceCost: finalEcon.maintenanceCost,
        rentPerTenant: finalEcon.rentPerTenant,
        landValue: lotLV,
        households: finalEcon.households,
        jobs: finalEcon.jobs,
        seed,
        wallColor: palette.wallColor,
        roofColor: palette.roofColor,
        windowWarmth: palette.windowWarmth,
      });
    }
  }

  return nextBuildings;
}

export function createSpecializedArea(
  subtype: SpecializedArea['subtype'],
  center: Vec2,
  radius = 40
): SpecializedArea {
  const res = sampleNaturalResources(center.x, center.z);
  let resourceQuality = 1.0;
  if (subtype === 'spec_grain' || subtype === 'spec_vegetables') resourceQuality = res.fertility;
  else if (subtype === 'spec_forestry') resourceQuality = res.forest;
  else if (subtype === 'spec_ore' || subtype === 'spec_coal') resourceQuality = res.ore;
  else if (subtype === 'spec_oil') resourceQuality = res.oil;
  else resourceQuality = 0.85; // livestock / stone は埋蔵量非依存

  const areaCells = Math.PI * (radius / CELL_SIZE) ** 2;
  const workers = Math.max(8, Math.round(areaCells * 0.45));
  const monthlyOutput = Math.round(workers * 12 * (0.45 + resourceQuality * 0.85));

  return {
    id: `spec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    subtype,
    center: { ...center },
    radius,
    resourceQuality: Math.round(resourceQuality * 100) / 100,
    workers,
    monthlyOutput,
  };
}
