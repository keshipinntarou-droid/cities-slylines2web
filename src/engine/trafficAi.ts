// === [MODULE: Simulation] ===
// Phase 4 交通AIエンジン：4要素パスファインディング（Time/Comfort/Money/Behavior）、年齢層別重み付け、
// マルチレーン・緊急車両回避・ラウンドアバウト優先権・駐車場TDM・交通事故＆迂回/Uターン・Flow/Volume集計

import { dist2D, evalCubic } from './bezier';
import { getRoadSpec } from './progression';
import {
  AgeGroup,
  DistrictZone,
  ParkingFacilityType,
  ParkingLot,
  PathCostBreakdown,
  RoadNode,
  RoadSegment,
  RoundaboutNode,
  Season,
  SegmentTrafficStats,
  TrafficAccident,
  Vec2,
  VehicleAgent,
  VehicleKind,
} from './types';

export const HOUSEHOLD_MAX_SHOPPING_BUDGET = 2000;

export const AGE_GROUP_WEIGHTS: Record<
  AgeGroup,
  { time: number; comfort: number; money: number; behavior: number }
> = {
  // Teens: Money（費用）最優先（公共交通・安価駐車場）
  teens: { time: 0.18, comfort: 0.14, money: 0.54, behavior: 0.14 },
  // Adults: Time（時間）最優先（高速道路・空き車線）
  adults: { time: 0.58, comfort: 0.16, money: 0.12, behavior: 0.14 },
  // Seniors: Comfort（快適性）最優先（乗り換え少・目的地近接駐車・低劣化路面）
  seniors: { time: 0.18, comfort: 0.55, money: 0.12, behavior: 0.15 },
};

export interface ParkingPresetSpec {
  type: ParkingFacilityType;
  nameJa: string;
  capacity: number;
  buildCost: number;
  monthlyUpkeep: number;
  defaultFee: number;
  devTreeNodeId?: string;
}

export const PARKING_PRESETS: ParkingPresetSpec[] = [
  {
    type: 'surface_lot',
    nameJa: '平面駐車場 (中)',
    capacity: 64,
    buildCost: 4_500,
    monthlyUpkeep: 350,
    defaultFee: 10,
  },
  {
    type: 'multistory',
    nameJa: '立体駐車場タワー',
    capacity: 220,
    buildCost: 18_000,
    monthlyUpkeep: 1_250,
    defaultFee: 20,
    devTreeNodeId: 'dt_parking_multi',
  },
  {
    type: 'underground',
    nameJa: '地下駐車場',
    capacity: 320,
    buildCost: 34_000,
    monthlyUpkeep: 2_200,
    defaultFee: 25,
    devTreeNodeId: 'dt_parking_multi',
  },
];

/**
 * 時刻によるラッシュアワー係数（07:30〜09:30 と 17:00〜19:30 にピーク）
 */
export function getRushHourFactor(timeOfDay: number): number {
  const h = ((timeOfDay % 24) + 24) % 24;
  const morning = Math.exp(-Math.pow((h - 8.2) / 1.4, 2));
  const evening = Math.exp(-Math.pow((h - 17.8) / 1.6, 2));
  const night = h < 5 || h > 22 ? 0.35 : 0.72;
  return Math.min(1.65, night + 0.85 * Math.max(morning, evening));
}

export function getSegmentDistrict(seg: RoadSegment, districts: DistrictZone[]): DistrictZone | null {
  const mid = evalCubic(seg.p0, seg.p1, seg.p2, seg.p3, 0.5);
  let best: DistrictZone | null = null;
  let bestD = Infinity;
  for (const d of districts) {
    const dist = Math.hypot(mid.x - d.center.x, mid.z - d.center.z);
    if (dist <= d.radius && dist < bestD) {
      bestD = dist;
      best = d;
    }
  }
  return best;
}

/**
 * 1セグメント通過あたりの 4要素コスト計算（Time / Comfort / Money / Behavior）
 */
export function evaluateSegment4FactorCost(params: {
  segment: RoadSegment;
  direction: 1 | -1;
  ageGroup: AgeGroup;
  kind: VehicleKind;
  stats: SegmentTrafficStats | undefined;
  accidents: TrafficAccident[];
  parkingLots: ParkingLot[];
  districts: DistrictZone[];
  roundabouts: Map<string, RoundaboutNode>;
  streetParkingFeeDefault: number;
}): PathCostBreakdown | null {
  const spec = getRoadSpec(params.segment.typeId);

  // 一方通行の厳密逆走禁止（緊急車両・配送トラックであっても逆走不可）
  if (spec.oneWay && params.direction === -1) {
    return null;
  }

  const district = getSegmentDistrict(params.segment, params.districts);
  if (
    district?.policies.heavyTrafficBan &&
    params.kind === 'delivery'
  ) {
    // 大型車両通行止めポリシーで配送車を大幅迂回させる
    return {
      time: 9999,
      comfort: 9999,
      money: 9999,
      behavior: 9999,
      total: 99999,
    };
  }

  const stats = params.stats;
  const wear = stats?.roadWearPercent ?? 0;
  const snow = stats?.snowAccumulation ?? 0;
  const hasAccident = params.accidents.some((a) => a.segmentId === params.segment.id);

  // 速度ペナルティ（路面劣化・積雪・スピードバンプ・渋滞・事故）
  const congestionFactor = stats ? Math.max(0.25, stats.flowPercent / 100) : 1.0;
  const surfaceFactor = Math.max(0.45, 1.0 - wear * 0.004 - snow * 0.35);
  const bumpPenalty = district?.policies.speedBumps ? 0.78 : 1.0;
  const accidentFactor = hasAccident && !params.kind.startsWith('emergency') ? 0.14 : 1.0;

  const effectiveSpeedKmh = Math.max(
    6,
    spec.speedLimitKmh * congestionFactor * surfaceFactor * bumpPenalty * accidentFactor
  );

  // 1. Time（所要時間秒ベース）
  const timeCost = (params.segment.lengthMeters / (effectiveSpeedKmh / 3.6)) * (hasAccident ? 3.5 : 1.0);

  // 2. Comfort（路面の滑らかさ・事故ストレス・ラウンドアバウト小径減速）
  const rb =
    params.roundabouts.get(params.segment.endNodeId) ??
    Array.from(params.roundabouts.values()).find((r) => r.nodeId === params.segment.endNodeId);
  const roundaboutPenalty = rb ? (rb.size === 'small' ? 8 : rb.size === 'medium' ? 4 : 2) : 0;
  const comfortCost =
    (params.segment.lengthMeters * 0.08) * (1 + wear * 0.025 + snow * 1.4) +
    roundaboutPenalty +
    (hasAccident ? 45 : 0);

  // 3. Money（燃料費＋近傍駐車場料金TDM）
  const segMid = evalCubic(params.segment.p0, params.segment.p1, params.segment.p2, params.segment.p3, 0.5);
  let nearestParkingFee = district ? district.policies.streetParkingFee : params.streetParkingFeeDefault;
  for (const p of params.parkingLots) {
    if (dist2D(segMid, p.center) < 90 && p.occupied < p.capacity) {
      nearestParkingFee = Math.min(nearestParkingFee, p.feePerHour);
    }
  }
  const busDiscount = params.kind === 'bus' ? 0.25 : 1.0;
  const moneyCost =
    (params.segment.lengthMeters * 0.06 + nearestParkingFee * 0.9) * busDiscount;

  // 4. Behavior（車線数・バスレーン優遇・安全意識）
  const multiLaneBonus = Math.max(0.55, 1.15 - spec.lanesTotal * 0.08);
  const behaviorCost =
    params.segment.lengthMeters * 0.05 * multiLaneBonus +
    (params.segment.upgrades.busLane && params.kind === 'bus' ? -8 : 0) +
    (district?.policies.speedBumps ? 4 : 0);

  const w = AGE_GROUP_WEIGHTS[params.ageGroup];
  const total = Math.max(
    0.5,
    timeCost * w.time +
      comfortCost * w.comfort +
      moneyCost * w.money +
      Math.max(0, behaviorCost) * w.behavior
  );

  return {
    time: Math.round(timeCost * 10) / 10,
    comfort: Math.round(comfortCost * 10) / 10,
    money: Math.round(moneyCost * 10) / 10,
    behavior: Math.round(Math.max(0, behaviorCost) * 10) / 10,
    total: Math.round(total * 10) / 10,
  };
}

/**
 * 4要素重み付きダイクストラ経路探索（年齢層＋一方通行厳守＋事故迂回対応）
 */
export function findOptimalPath4Factor(params: {
  nodes: Map<string, RoadNode>;
  segments: Map<string, RoadSegment>;
  roundabouts: Map<string, RoundaboutNode>;
  startNodeId: string;
  endNodeId: string;
  ageGroup: AgeGroup;
  kind: VehicleKind;
  statsMap: Map<string, SegmentTrafficStats>;
  accidents: TrafficAccident[];
  parkingLots: ParkingLot[];
  districts: DistrictZone[];
  streetParkingFeeDefault: number;
}): {
  segmentIds: string[];
  directions: Array<1 | -1>;
  cost: PathCostBreakdown;
} | null {
  if (!params.nodes.has(params.startNodeId) || !params.nodes.has(params.endNodeId)) return null;
  if (params.startNodeId === params.endNodeId) {
    return {
      segmentIds: [],
      directions: [],
      cost: { time: 0, comfort: 0, money: 0, behavior: 0, total: 0 },
    };
  }

  // 隣接リスト構築
  const adj = new Map<string, Array<{ seg: RoadSegment; dir: 1 | -1; nextNodeId: string }>>();
  for (const seg of params.segments.values()) {
    if (!adj.has(seg.startNodeId)) adj.set(seg.startNodeId, []);
    if (!adj.has(seg.endNodeId)) adj.set(seg.endNodeId, []);
    adj.get(seg.startNodeId)!.push({ seg, dir: 1, nextNodeId: seg.endNodeId });
    adj.get(seg.endNodeId)!.push({ seg, dir: -1, nextNodeId: seg.startNodeId });
  }

  const dist = new Map<string, number>();
  const breakdownMap = new Map<string, PathCostBreakdown>();
  const prev = new Map<string, { nodeId: string; segId: string; dir: 1 | -1 }>();
  const visited = new Set<string>();

  dist.set(params.startNodeId, 0);
  breakdownMap.set(params.startNodeId, { time: 0, comfort: 0, money: 0, behavior: 0, total: 0 });

  const queue: string[] = [params.startNodeId];

  while (queue.length > 0) {
    queue.sort((a, b) => (dist.get(a) ?? Infinity) - (dist.get(b) ?? Infinity));
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    if (cur === params.endNodeId) break;

    const curCost = dist.get(cur) ?? Infinity;
    const curBd = breakdownMap.get(cur)!;
    const edges = adj.get(cur) ?? [];

    for (const edge of edges) {
      if (visited.has(edge.nextNodeId)) continue;
      const edgeBd = evaluateSegment4FactorCost({
        segment: edge.seg,
        direction: edge.dir,
        ageGroup: params.ageGroup,
        kind: params.kind,
        stats: params.statsMap.get(edge.seg.id),
        accidents: params.accidents,
        parkingLots: params.parkingLots,
        districts: params.districts,
        roundabouts: params.roundabouts,
        streetParkingFeeDefault: params.streetParkingFeeDefault,
      });
      if (!edgeBd) continue; // 一方通行逆走不可

      const nextCost = curCost + edgeBd.total;
      if (nextCost < (dist.get(edge.nextNodeId) ?? Infinity)) {
        dist.set(edge.nextNodeId, nextCost);
        breakdownMap.set(edge.nextNodeId, {
          time: Math.round((curBd.time + edgeBd.time) * 10) / 10,
          comfort: Math.round((curBd.comfort + edgeBd.comfort) * 10) / 10,
          money: Math.round((curBd.money + edgeBd.money) * 10) / 10,
          behavior: Math.round((curBd.behavior + edgeBd.behavior) * 10) / 10,
          total: Math.round(nextCost * 10) / 10,
        });
        prev.set(edge.nextNodeId, { nodeId: cur, segId: edge.seg.id, dir: edge.dir });
        queue.push(edge.nextNodeId);
      }
    }
  }

  if (!prev.has(params.endNodeId)) return null;

  const segmentIds: string[] = [];
  const directions: Array<1 | -1> = [];
  let trace = params.endNodeId;
  while (trace !== params.startNodeId) {
    const p = prev.get(trace);
    if (!p) break;
    segmentIds.unshift(p.segId);
    directions.unshift(p.dir);
    trace = p.nodeId;
  }

  return {
    segmentIds,
    directions,
    cost: breakdownMap.get(params.endNodeId)!,
  };
}

/**
 * 駐車場選択とTDM料金による駐車需要更新
 */
export function assignBestParkingForVehicle(
  destPos: Vec2,
  ageGroup: AgeGroup,
  parkingLots: ParkingLot[]
): ParkingLot | null {
  let best: ParkingLot | null = null;
  let bestScore = Infinity;
  const w = AGE_GROUP_WEIGHTS[ageGroup];

  for (const lot of parkingLots) {
    if (lot.occupied >= lot.capacity) continue;
    const walkDist = dist2D(destPos, lot.center);
    if (walkDist > 260) continue;
    const score =
      walkDist * 0.4 * w.comfort +
      lot.feePerHour * 2.5 * w.money +
      (lot.occupied / Math.max(1, lot.capacity)) * 30 * w.time;
    if (score < bestScore) {
      bestScore = score;
      best = lot;
    }
  }
  return best;
}

/**
 * 交通事故発生（積雪・劣化路面・過速度）および復旧・迂回処理
 */
export function triggerAccidentOnSegment(
  segment: RoadSegment,
  cause: TrafficAccident['cause'],
  id: string
): TrafficAccident {
  const t = 0.35 + Math.random() * 0.3;
  const position = evalCubic(segment.p0, segment.p1, segment.p2, segment.p3, t);
  const spec = getRoadSpec(segment.typeId);
  return {
    id,
    segmentId: segment.id,
    t,
    position,
    severity: cause === 'snow' ? 2 : cause === 'speeding' ? 3 : 1,
    blockedLanes: Math.max(1, Math.min(spec.lanesTotal, Math.ceil(spec.lanesTotal * 0.5))),
    respondedBy: [],
    remainingSec: 22,
    cause,
  };
}

/**
 * 交通シミュレーション1ステップ更新（車両移動、マルチレーン回避、事故連鎖＆Uターン迂回、Flow/Volume集計）
 */
export function stepTrafficSimulation(params: {
  dt: number;
  nodes: Map<string, RoadNode>;
  segments: Map<string, RoadSegment>;
  roundabouts: Map<string, RoundaboutNode>;
  vehicles: VehicleAgent[];
  accidents: TrafficAccident[];
  statsMap: Map<string, SegmentTrafficStats>;
  parkingLots: ParkingLot[];
  districts: DistrictZone[];
  season: Season;
  timeOfDay: number;
  populationTotal: number;
  hasPoliceService: boolean;
  hasMedicalService: boolean;
  hasRoadMaintenance: boolean;
  streetParkingFeeDefault: number;
  nextId: (prefix: string) => string;
}): {
  vehicles: VehicleAgent[];
  accidents: TrafficAccident[];
  statsMap: Map<string, SegmentTrafficStats>;
  overallFlowPercent: number;
  totalParkingRevenuePerMin: number;
  newAccidentEvents: string[];
} {
  const dt = Math.min(0.25, Math.max(0.01, params.dt));
  const rushFactor = getRushHourFactor(params.timeOfDay);
  const isSnowy = params.season === 'winter';
  const newAccidentEvents: string[] = [];

  // 1. セグメント別の統計初期化＆劣化・積雪更新
  const nextStats = new Map<string, SegmentTrafficStats>();
  for (const seg of params.segments.values()) {
    const prev = params.statsMap.get(seg.id);
    const spec = getRoadSpec(seg.typeId);
    const capacity = Math.max(4, spec.lanesTotal * 6);
    let wear = prev?.roadWearPercent ?? 4;
    let snow = isSnowy
      ? Math.min(1.0, (prev?.snowAccumulation ?? 0.2) + dt * 0.012)
      : Math.max(0, (prev?.snowAccumulation ?? 0) - dt * 0.06);

    const prevVol = prev?.volume ?? 0;
    wear = Math.min(100, wear + (prevVol > 0 ? dt * 0.018 * (1 + prevVol * 0.08) : 0));
    if (params.hasRoadMaintenance) {
      wear = Math.max(0, wear - dt * 0.14);
      snow = Math.max(0, snow - dt * 0.2);
    }

    nextStats.set(seg.id, {
      segmentId: seg.id,
      volume: 0,
      capacity,
      flowPercent: 100,
      avgSpeedKmh: spec.speedLimitKmh,
      roadWearPercent: Math.round(wear * 10) / 10,
      snowAccumulation: Math.round(snow * 100) / 100,
      hasAccident: false,
    });
  }

  // 2. 事故タイマー＆緊急車両対応
  const activeAccidents: TrafficAccident[] = [];
  for (const acc of params.accidents) {
    if (!params.segments.has(acc.segmentId)) continue;
    const responseBoost =
      (params.hasPoliceService ? 1.5 : 0.7) +
      (params.hasMedicalService ? 1.2 : 0.5) +
      (params.hasRoadMaintenance ? 1.4 : 0.4);
    const rem = acc.remainingSec - dt * responseBoost * 0.45;
    if (rem > 0) {
      activeAccidents.push({ ...acc, remainingSec: rem });
      const st = nextStats.get(acc.segmentId);
      if (st) st.hasAccident = true;
    }
  }

  // 3. 目標車両数維持（人口＋道路数＋ラッシュアワー）
  const nodeList = Array.from(params.nodes.values());
  const targetVehicles =
    params.segments.size === 0
      ? 0
      : Math.min(
          64,
          Math.max(
            4,
            Math.round((params.segments.size * 2.5 + params.populationTotal * 0.08) * rushFactor)
          )
        );

  const vehicles = params.vehicles.filter((v) => {
    if (v.currentSegIdx >= v.routeSegmentIds.length) return false;
    return params.segments.has(v.routeSegmentIds[v.currentSegIdx]);
  });

  // 駐車場占有リセット後に現在車両で再集計
  for (const p of params.parkingLots) p.occupied = 0;

  let spawnAttempts = 0;
  while (vehicles.length < targetVehicles && nodeList.length >= 2 && spawnAttempts < 6) {
    spawnAttempts++;
    const a = nodeList[Math.floor(Math.random() * nodeList.length)];
    const b = nodeList[Math.floor(Math.random() * nodeList.length)];
    if (a.id === b.id) continue;

    const rAge = Math.random();
    const ageGroup: AgeGroup = rAge < 0.25 ? 'teens' : rAge < 0.78 ? 'adults' : 'seniors';
    const rKind = Math.random();
    let kind: VehicleKind = 'commuter';
    if (activeAccidents.length > 0 && rKind < 0.22) {
      kind =
        rKind < 0.08
          ? 'emergency_police'
          : rKind < 0.15
          ? 'emergency_ambulance'
          : 'maintenance';
    } else if (rKind < 0.2) {
      kind = 'delivery';
    } else if (rKind < 0.28) {
      kind = 'bus';
    }

    const path = findOptimalPath4Factor({
      nodes: params.nodes,
      segments: params.segments,
      roundabouts: params.roundabouts,
      startNodeId: a.id,
      endNodeId: b.id,
      ageGroup,
      kind,
      statsMap: nextStats,
      accidents: activeAccidents,
      parkingLots: params.parkingLots,
      districts: params.districts,
      streetParkingFeeDefault: params.streetParkingFeeDefault,
    });

    if (path && path.segmentIds.length > 0) {
      const assignedPark =
        kind === 'commuter'
          ? assignBestParkingForVehicle(b.position, ageGroup, params.parkingLots)
          : null;
      if (assignedPark) assignedPark.occupied++;
      vehicles.push({
        id: params.nextId('veh'),
        kind,
        ageGroup,
        originNodeId: a.id,
        destNodeId: b.id,
        routeSegmentIds: path.segmentIds,
        routeDirections: path.directions,
        currentSegIdx: 0,
        t: 0,
        speedKmh: 40,
        laneOffset: 0,
        yieldingToEmergency: false,
        inRoundabout: false,
        reroutedFromAccident: false,
        parkingId: assignedPark?.id ?? null,
        costBreakdown: path.cost,
      });
    }
  }

  // 4. 緊急車両の所在セグメント検出（一般車両回避用）
  const emergencySegs = new Set<string>();
  for (const v of vehicles) {
    if (v.kind.startsWith('emergency')) {
      const sid = v.routeSegmentIds[v.currentSegIdx];
      if (sid) emergencySegs.add(sid);
    }
  }

  // 5. 各車両の移動・マルチレーン・ラウンドアバウト優先権・事故迂回/Uターン
  const survivors: VehicleAgent[] = [];
  for (const v of vehicles) {
    const segId = v.routeSegmentIds[v.currentSegIdx];
    const seg = params.segments.get(segId);
    if (!seg) continue;

    const spec = getRoadSpec(seg.typeId);
    const dir = v.routeDirections[v.currentSegIdx];
    const st = nextStats.get(segId);
    if (st) st.volume++;

    // 前方に事故がある一般車両は迂回またはUターン（反転ルート再探索）
    const accHere = activeAccidents.find((a) => a.segmentId === segId);
    if (accHere && !v.kind.startsWith('emergency') && !v.reroutedFromAccident) {
      const curOrigin = dir === 1 ? seg.startNodeId : seg.endNodeId;
      const alt = findOptimalPath4Factor({
        nodes: params.nodes,
        segments: params.segments,
        roundabouts: params.roundabouts,
        startNodeId: curOrigin,
        endNodeId: v.destNodeId,
        ageGroup: v.ageGroup,
        kind: v.kind,
        statsMap: nextStats,
        accidents: activeAccidents,
        parkingLots: params.parkingLots,
        districts: params.districts,
        streetParkingFeeDefault: params.streetParkingFeeDefault,
      });
      if (alt && alt.segmentIds.length > 0 && alt.segmentIds[0] !== segId) {
        v.routeSegmentIds = alt.segmentIds;
        v.routeDirections = alt.directions;
        v.currentSegIdx = 0;
        v.t = 0;
        v.reroutedFromAccident = true;
      } else if (!spec.oneWay) {
        // 迂回先がない双方向路ではUターンして始点へ戻る
        v.routeDirections[v.currentSegIdx] = (dir * -1) as 1 | -1;
        v.routeSegmentIds = v.routeSegmentIds.slice(0, v.currentSegIdx + 1);
        v.reroutedFromAccident = true;
      }
    }

    // 緊急車両接近時は他車線へ回避（マルチレーン活用）
    const isEmergency = v.kind.startsWith('emergency');
    v.yieldingToEmergency = !isEmergency && emergencySegs.has(segId);
    const halfRoad = spec.widthMeters * 0.5 - spec.sidewalkWidth;
    const baseLaneMag = Math.max(1.6, halfRoad * 0.45);
    const laneCountThisDir = dir === 1 ? spec.lanesForward : Math.max(1, spec.lanesBackward);
    const laneChoice = laneCountThisDir > 1 ? ((v.id.charCodeAt(4) || 0) % laneCountThisDir) : 0;
    const targetLaneShift = baseLaneMag * (0.55 + laneChoice * 0.32) + (v.yieldingToEmergency ? 1.35 : 0);
    // 右側通行オフセット
    v.laneOffset = (spec.oneWay && spec.lanesTotal === 1 ? 0 : targetLaneShift) * (dir === 1 ? 1 : -1);

    // ラウンドアバウト進入優先権：ノードにラウンドアバウトがあれば速度適応
    const targetNodeId = dir === 1 ? seg.endNodeId : seg.startNodeId;
    const rb = Array.from(params.roundabouts.values()).find((r) => r.nodeId === targetNodeId);
    v.inRoundabout = Boolean(rb && v.t > 0.78);
    const rbSpeedCap = rb ? rb.speedLimitKmh : spec.speedLimitKmh;

    const snowFactor = st ? 1 - st.snowAccumulation * 0.32 : 1;
    const wearFactor = st ? 1 - st.roadWearPercent * 0.003 : 1;
    const yieldSlow = v.yieldingToEmergency ? 0.42 : 1.0;
    const accSlow = accHere && !isEmergency ? 0.18 : 1.0;
    const speedKmh = Math.max(
      6,
      Math.min(spec.speedLimitKmh, rbSpeedCap) *
        snowFactor *
        wearFactor *
        yieldSlow *
        accSlow *
        (isEmergency ? 1.25 : 1.0)
    );
    v.speedKmh = Math.round(speedKmh);

    const metersPerSec = (speedKmh / 3.6) * 1.4; // 視認性の良い進行速度
    const dtT = (metersPerSec * dt) / Math.max(8, seg.lengthMeters);
    v.t += dir === 1 ? dtT : -dtT;

    if (dir === 1 && v.t >= 1) {
      v.currentSegIdx++;
      v.t = 0;
    } else if (dir === -1 && v.t <= 0) {
      v.currentSegIdx++;
      v.t = 1;
    }

    if (v.currentSegIdx < v.routeSegmentIds.length) {
      // 次セグメントの方向に応じて開始tを調整
      if ((dir === 1 && v.t === 0) || (dir === -1 && v.t === 1)) {
        const nextDir = v.routeDirections[v.currentSegIdx];
        v.t = nextDir === 1 ? 0.01 : 0.99;
      }
      if (v.parkingId) {
        const p = params.parkingLots.find((lot) => lot.id === v.parkingId);
        if (p && p.occupied < p.capacity) p.occupied++;
      }
      survivors.push(v);
    }
  }

  // 6. ランダム事故判定（劣化/積雪が高い道路、極低確率で自然発生）
  if (params.segments.size > 0 && activeAccidents.length < 3 && Math.random() < 0.012 * dt) {
    const candidates = Array.from(nextStats.values()).filter(
      (s) => s.volume > 0 && !s.hasAccident && (s.roadWearPercent > 28 || s.snowAccumulation > 0.35)
    );
    if (candidates.length > 0) {
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      const seg = params.segments.get(pick.segmentId);
      if (seg) {
        const cause: TrafficAccident['cause'] =
          pick.snowAccumulation > 0.35 ? 'snow' : pick.roadWearPercent > 45 ? 'wear' : 'speeding';
        const acc = triggerAccidentOnSegment(seg, cause, params.nextId('acc'));
        activeAccidents.push(acc);
        pick.hasAccident = true;
        newAccidentEvents.push(`${seg.typeId} で交通事故が発生（原因: ${cause}）`);
      }
    }
  }

  // 7. Flow% と平均速度算出
  let flowSum = 0;
  let flowCount = 0;
  for (const st of nextStats.values()) {
    const seg = params.segments.get(st.segmentId);
    const baseSpd = seg ? getRoadSpec(seg.typeId).speedLimitKmh : 40;
    const ratio = st.volume / Math.max(1, st.capacity);
    const accidentPenalty = st.hasAccident ? 38 : 0;
    st.flowPercent = Math.max(
      12,
      Math.min(100, Math.round(100 - ratio * 55 - st.snowAccumulation * 18 - accidentPenalty))
    );
    st.avgSpeedKmh = Math.max(6, Math.round(baseSpd * (st.flowPercent / 100)));
    flowSum += st.flowPercent;
    flowCount++;
  }

  const totalParkingRevenuePerMin = params.parkingLots.reduce(
    (acc, p) => acc + p.occupied * p.feePerHour * 0.25,
    0
  );

  return {
    vehicles: survivors,
    accidents: activeAccidents,
    statsMap: nextStats,
    overallFlowPercent: flowCount > 0 ? Math.round(flowSum / flowCount) : 100,
    totalParkingRevenuePerMin: Math.round(totalParkingRevenuePerMin),
    newAccidentEvents,
  };
}
