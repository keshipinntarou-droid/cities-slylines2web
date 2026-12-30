// === [MODULE: Progression] ===
// 道路種別スペック・初期アンロック・コスト計算・キーバインド定義

import { ElevationMode, KeyBindings, RoadTypeSpec, RoadUpgrades } from './types';

export const CELL_SIZE = 8; // 8m = 1u (Cities: Skylines II 準拠)

export const DEFAULT_UPGRADES: RoadUpgrades = {
  trees: false,
  grass: false,
  wideSidewalk: false,
  busLane: false,
  tram: false,
};

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  panForward: 'KeyW',
  panBackward: 'KeyS',
  panLeft: 'KeyA',
  panRight: 'KeyD',
  rotateLeft: 'KeyQ',
  rotateRight: 'KeyE',
  elevateUp: 'PageUp',
  elevateDown: 'PageDown',
  togglePause: 'Space',
  speed1: 'Digit1',
  speed2: 'Digit2',
  speed3: 'Digit3',
  bulldoze: 'KeyB',
  toggleAllSnap: 'KeyN',
  toggleContours: 'KeyC',
  cancelTool: 'Escape',
};

export const KEY_BINDING_LABELS: Record<keyof KeyBindings, string> = {
  panForward: 'カメラ前進',
  panBackward: 'カメラ後退',
  panLeft: 'カメラ左移動',
  panRight: 'カメラ右移動',
  rotateLeft: '左回転',
  rotateRight: '右回転',
  elevateUp: '高度を上げる (+5m)',
  elevateDown: '高度を下げる (-5m)',
  togglePause: '一時停止 / 再開',
  speed1: '速度 1x',
  speed2: '速度 2x',
  speed3: '速度 3x',
  bulldoze: 'ブルドーザー切替',
  toggleAllSnap: '全スナップ一括切替',
  toggleContours: '等高線表示切替',
  cancelTool: 'キャンセル / ツール解除',
};

export const ROAD_TYPES: RoadTypeSpec[] = [
  // Local (40 km/h)
  {
    id: 'local_2lane',
    hierarchy: 'local',
    nameJa: '2車線道路',
    lanesTotal: 2,
    lanesForward: 1,
    lanesBackward: 1,
    widthMeters: 16,
    sidewalkWidth: 3.5,
    speedLimitKmh: 40,
    oneWay: false,
    hasSidewalk: true,
    hasMedian: false,
    allowsZoning: true,
    allowsIntersections: true,
    replaceAllowed: true,
    costPerMeter: 28,
    initialUnlocked: true,
  },
  {
    id: 'local_1way_1lane',
    hierarchy: 'local',
    nameJa: '1車線一方通行路',
    lanesTotal: 1,
    lanesForward: 1,
    lanesBackward: 0,
    widthMeters: 12,
    sidewalkWidth: 3.0,
    speedLimitKmh: 40,
    oneWay: true,
    hasSidewalk: true,
    hasMedian: false,
    allowsZoning: true,
    allowsIntersections: true,
    replaceAllowed: true,
    costPerMeter: 22,
    initialUnlocked: false,
  },
  {
    id: 'local_1way_2lane',
    hierarchy: 'local',
    nameJa: '2車線一方通行路',
    lanesTotal: 2,
    lanesForward: 2,
    lanesBackward: 0,
    widthMeters: 16,
    sidewalkWidth: 3.5,
    speedLimitKmh: 40,
    oneWay: true,
    hasSidewalk: true,
    hasMedian: false,
    allowsZoning: true,
    allowsIntersections: true,
    replaceAllowed: true,
    costPerMeter: 26,
    initialUnlocked: false,
  },
  // Collector (50 km/h)
  {
    id: 'collector_4lane',
    hierarchy: 'collector',
    nameJa: '4車線道路',
    lanesTotal: 4,
    lanesForward: 2,
    lanesBackward: 2,
    widthMeters: 24,
    sidewalkWidth: 4.0,
    speedLimitKmh: 50,
    oneWay: false,
    hasSidewalk: true,
    hasMedian: false,
    allowsZoning: true,
    allowsIntersections: true,
    replaceAllowed: true,
    costPerMeter: 52,
    initialUnlocked: false,
  },
  {
    id: 'collector_4lane_divided',
    hierarchy: 'collector',
    nameJa: '4車線中央分離帯道路',
    lanesTotal: 4,
    lanesForward: 2,
    lanesBackward: 2,
    widthMeters: 28,
    sidewalkWidth: 4.0,
    speedLimitKmh: 50,
    oneWay: false,
    hasSidewalk: true,
    hasMedian: true,
    allowsZoning: true,
    allowsIntersections: true,
    replaceAllowed: true,
    costPerMeter: 64,
    initialUnlocked: false,
  },
  // Arterial (50-60 km/h)
  {
    id: 'arterial_6lane',
    hierarchy: 'arterial',
    nameJa: '6車線幹線道路',
    lanesTotal: 6,
    lanesForward: 3,
    lanesBackward: 3,
    widthMeters: 32,
    sidewalkWidth: 4.2,
    speedLimitKmh: 55,
    oneWay: false,
    hasSidewalk: true,
    hasMedian: false,
    allowsZoning: true,
    allowsIntersections: true,
    replaceAllowed: true,
    costPerMeter: 86,
    initialUnlocked: false,
  },
  {
    id: 'arterial_8lane',
    hierarchy: 'arterial',
    nameJa: '8車線中央分離帯幹線',
    lanesTotal: 8,
    lanesForward: 4,
    lanesBackward: 4,
    widthMeters: 38,
    sidewalkWidth: 4.5,
    speedLimitKmh: 60,
    oneWay: false,
    hasSidewalk: true,
    hasMedian: true,
    allowsZoning: true,
    allowsIntersections: true,
    replaceAllowed: true,
    costPerMeter: 112,
    initialUnlocked: false,
  },
  // Highway (100-120 km/h)
  {
    id: 'highway_1way_1lane',
    hierarchy: 'highway',
    nameJa: '1車線高速ランプ',
    lanesTotal: 1,
    lanesForward: 1,
    lanesBackward: 0,
    widthMeters: 10,
    sidewalkWidth: 0.8,
    speedLimitKmh: 120,
    oneWay: true,
    hasSidewalk: false,
    hasMedian: false,
    allowsZoning: false,
    allowsIntersections: false,
    replaceAllowed: false,
    costPerMeter: 75,
    initialUnlocked: false,
  },
  {
    id: 'highway_1way_2lane',
    hierarchy: 'highway',
    nameJa: '2車線高速道路(片側)',
    lanesTotal: 2,
    lanesForward: 2,
    lanesBackward: 0,
    widthMeters: 14,
    sidewalkWidth: 1.0,
    speedLimitKmh: 120,
    oneWay: true,
    hasSidewalk: false,
    hasMedian: false,
    allowsZoning: false,
    allowsIntersections: false,
    replaceAllowed: false,
    costPerMeter: 105,
    initialUnlocked: false,
  },
  {
    id: 'highway_2way',
    hierarchy: 'highway',
    nameJa: '双方向4車線高速道路',
    lanesTotal: 4,
    lanesForward: 2,
    lanesBackward: 2,
    widthMeters: 26,
    sidewalkWidth: 1.2,
    speedLimitKmh: 100,
    oneWay: false,
    hasSidewalk: false,
    hasMedian: true,
    allowsZoning: false,
    allowsIntersections: false,
    replaceAllowed: false,
    costPerMeter: 148,
    initialUnlocked: false,
  },
];

export function getInitialUnlockedRoadIds(): string[] {
  return ROAD_TYPES.filter((r) => r.initialUnlocked).map((r) => r.id);
}

export function getAllUnlockedAfterFirstRoad(): string[] {
  return ROAD_TYPES.map((r) => r.id);
}

export function getRoadSpec(typeId: string): RoadTypeSpec {
  return ROAD_TYPES.find((r) => r.id === typeId) ?? ROAD_TYPES[0];
}

export function computeRoadSegmentCost(
  typeId: string,
  lengthMeters: number,
  elevationMode: ElevationMode,
  upgrades: RoadUpgrades
): number {
  const spec = getRoadSpec(typeId);
  let mult = 1.0;
  if (elevationMode === 'elevated') mult = 1.95;
  else if (elevationMode === 'tunnel') mult = 2.7;
  else if (elevationMode === 'cutAndFill') mult = 1.35;
  else if (elevationMode === 'quay') mult = 1.65;

  let upgradeAdd = 0;
  if (upgrades.trees) upgradeAdd += 6;
  if (upgrades.grass) upgradeAdd += 4;
  if (upgrades.wideSidewalk) upgradeAdd += 5;
  if (upgrades.busLane) upgradeAdd += 11;
  if (upgrades.tram) upgradeAdd += 18;

  return Math.max(10, Math.round(lengthMeters * (spec.costPerMeter * mult + upgradeAdd)));
}
