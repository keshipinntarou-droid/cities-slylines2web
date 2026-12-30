// === [MODULE: Simulation] ===
// Phase 5 気候・季節反転（南半球）・天候連動（太陽光-25%/冷暖房/屋内屋外余暇）・
// 自然災害（森林火災・雹嵐・竜巻）・RCI需要・事前警告・Chirper/市民フォロー生成

import {
  ActiveDisaster,
  ChirperMessage,
  CityWarning,
  ClimateType,
  DisasterType,
  EconomyLedger,
  FollowedCitizen,
  RciDemand,
  Season,
  ServiceBuildingInstance,
  UtilityNetworkReport,
  Vec2,
  WeatherState,
  ZonedBuilding,
} from './types';

const SEASON_ORDER: Season[] = ['spring', 'summer', 'autumn', 'winter'];

/**
 * 南半球季節反転（Polar設定時または手動トグル時）
 */
export function getEffectiveSeason(
  rawSeason: Season,
  southernHemisphereInverted: boolean
): Season {
  if (!southernHemisphereInverted) return rawSeason;
  const idx = SEASON_ORDER.indexOf(rawSeason);
  return SEASON_ORDER[(idx + 2) % 4];
}

/**
 * 気候×季節×時刻から天候・太陽光(-25%)・冷暖房電力需要・屋内/屋外余暇を計算
 */
export function computeWeatherState(params: {
  rawSeason: Season;
  climate: ClimateType;
  timeOfDay: number;
  southernHemisphere: boolean;
  override: 'auto' | 'clear' | 'overcast';
}): WeatherState {
  const effectiveSeason = getEffectiveSeason(params.rawSeason, params.southernHemisphere);

  const baseTempMap: Record<ClimateType, Record<Season, number>> = {
    temperate: { spring: 16, summer: 27, autumn: 14, winter: 3 },
    continental: { spring: 13, summer: 31, autumn: 9, winter: -7 },
    polar: { spring: 2, summer: 11, autumn: -3, winter: -18 },
  };
  const baseTemp = baseTempMap[params.climate][effectiveSeason];
  const daySwing = Math.sin(((params.timeOfDay - 9) / 24) * Math.PI * 2) * 4.5;
  const temperatureC = Math.round((baseTemp + daySwing) * 10) / 10;

  const isOvercast =
    params.override === 'overcast'
      ? true
      : params.override === 'clear'
      ? false
      : effectiveSeason === 'autumn' || effectiveSeason === 'winter';

  const solarMultiplier = isOvercast ? 0.75 : 1.0;

  // 冷暖房電力需要：快適温度18〜23℃から離れるほど増加
  let heatingCoolingPowerMultiplier = 1.0;
  if (temperatureC < 10) {
    heatingCoolingPowerMultiplier = 1 + Math.min(0.45, (10 - temperatureC) * 0.018);
  } else if (temperatureC > 26) {
    heatingCoolingPowerMultiplier = 1 + Math.min(0.35, (temperatureC - 26) * 0.025);
  }
  heatingCoolingPowerMultiplier = Math.round(heatingCoolingPowerMultiplier * 100) / 100;

  const leisurePreference: WeatherState['leisurePreference'] =
    temperatureC >= 13 && temperatureC <= 29 && !isOvercast
      ? 'outdoor'
      : temperatureC < 8 || temperatureC > 32
      ? 'indoor'
      : 'mixed';

  const windDirDeg =
    params.climate === 'polar' ? 215 : params.climate === 'continental' ? 140 : 62;
  const windSpeedMs = isOvercast ? 9.4 : 4.8;

  const conditionLabelJa =
    effectiveSeason === 'winter' && temperatureC <= 0
      ? '降雪・曇天'
      : isOvercast
      ? '曇天 (太陽光-25%)'
      : temperatureC >= 28
      ? '快晴・猛暑'
      : '快晴・穏やか';

  return {
    effectiveSeason,
    southernHemisphereInverted: params.southernHemisphere,
    temperatureC,
    isOvercast,
    solarMultiplier,
    heatingCoolingPowerMultiplier,
    leisurePreference,
    windDirDeg,
    windSpeedMs,
    conditionLabelJa,
  };
}

/**
 * 自然災害の発生（森林火災・雹嵐・竜巻）
 */
export function createDisaster(params: {
  id: string;
  type: DisasterType;
  center: Vec2;
  services: ServiceBuildingInstance[];
  populationTotal: number;
}): ActiveDisaster {
  const hasFire = params.services.some((s) => s.category === 'fire');
  const hasDisaster = params.services.some((s) => s.category === 'disaster');

  const mitigationPercent = Math.min(
    80,
    (hasFire ? 32 : 0) + (hasDisaster ? 38 : 0)
  );

  if (params.type === 'forest_fire') {
    return {
      id: params.id,
      type: 'forest_fire',
      nameJa: '森林火災（火の見櫓・消火ヘリ対応）',
      center: { ...params.center },
      radius: 58,
      intensity: 0.9,
      remainingSec: 28,
      totalSec: 28,
      mitigationPercent,
      repairCostTotal: 0,
      shelteredCitizens: 0,
      velocityX: 1.1,
      velocityZ: 0.4,
    };
  }
  if (params.type === 'hailstorm') {
    return {
      id: params.id,
      type: 'hailstorm',
      nameJa: '雹嵐（建物損傷・修繕費発生）',
      center: { ...params.center },
      radius: 130,
      intensity: 0.85,
      remainingSec: 22,
      totalSec: 22,
      mitigationPercent,
      repairCostTotal: 0,
      shelteredCitizens: 0,
      velocityX: 2.0,
      velocityZ: 0.6,
    };
  }
  // tornado
  return {
    id: params.id,
    type: 'tornado',
    nameJa: '竜巻（早期警報・避難所・避難バス）',
    center: { ...params.center },
    radius: 42,
    intensity: 1.0,
    remainingSec: 26,
    totalSec: 26,
    mitigationPercent,
    repairCostTotal: 0,
    shelteredCitizens: hasDisaster ? Math.round(params.populationTotal * 0.65) : Math.round(params.populationTotal * 0.15),
    velocityX: 3.4,
    velocityZ: -1.6,
  };
}

export function stepDisasters(
  disasters: ActiveDisaster[],
  dt: number,
  buildings: ZonedBuilding[]
): {
  active: ActiveDisaster[];
  repairCostThisTick: number;
  finishedMessages: string[];
} {
  const active: ActiveDisaster[] = [];
  const finishedMessages: string[] = [];
  let repairCostThisTick = 0;

  for (const d of disasters) {
    const mitFactor = 1 - d.mitigationPercent / 100;
    const speedMult = 1 + d.mitigationPercent * 0.012;
    const nextRem = d.remainingSec - dt * speedMult;
    const nextCenter = {
      x: d.center.x + d.velocityX * dt,
      z: d.center.z + d.velocityZ * dt,
    };

    // 雹嵐・竜巻・森林火災は建物維持/修繕コストを発生させ、雹嵐・竜巻は建物状態にもダメージを与える（軽減率適用）
    let tickCost = 0;
    if (d.type === 'hailstorm' && buildings.length > 0) {
      tickCost = buildings.length * 18 * mitFactor * dt;
      for (const b of buildings) {
        if (Math.hypot(b.center.x - nextCenter.x, b.center.z - nextCenter.z) <= d.radius) {
          b.condition = Math.max(15, b.condition - 3.5 * mitFactor * dt);
        }
      }
    } else if (d.type === 'tornado' && buildings.length > 0) {
      tickCost = buildings.length * 36 * mitFactor * dt;
      for (const b of buildings) {
        if (Math.hypot(b.center.x - nextCenter.x, b.center.z - nextCenter.z) <= d.radius) {
          b.condition = Math.max(10, b.condition - 9.0 * mitFactor * dt);
        }
      }
    } else if (d.type === 'forest_fire') {
      tickCost = 140 * mitFactor * dt;
    }
    repairCostThisTick += tickCost;

    if (nextRem > 0) {
      active.push({
        ...d,
        center: nextCenter,
        remainingSec: nextRem,
        repairCostTotal: Math.round(d.repairCostTotal + tickCost),
        intensity: Math.max(0.2, (nextRem / d.totalSec) * (d.type === 'tornado' ? 1 : 0.9)),
      });
    } else {
      finishedMessages.push(`${d.nameJa} が収束しました（修繕費累計: ₡${Math.round(d.repairCostTotal + tickCost).toLocaleString()}）`);
    }
  }

  return {
    active,
    repairCostThisTick: Math.round(repairCostThisTick),
    finishedMessages,
  };
}

/**
 * RCI需要バー計算（住宅3段階・商業・工業・オフィス）
 */
export function computeRciDemand(params: {
  populationTotal: number;
  jobsTotal: number;
  taxAvgRes: number;
  taxCom: number;
  taxInd: number;
  taxOff: number;
  utilityReport: UtilityNetworkReport;
  zonedBuildings: ZonedBuilding[];
}): RciDemand {
  const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
  const jobPressure = params.jobsTotal - params.populationTotal * 0.45;
  const serviceBoost =
    ((params.utilityReport.serviceSummaries.medical.coveragePercent +
      params.utilityReport.serviceSummaries.education.coveragePercent) /
      200) *
    22;

  const resBase = 58 + jobPressure * 0.55 - (params.taxAvgRes - 10) * 3.2 + serviceBoost * 0.5;
  const eduCov = params.utilityReport.serviceSummaries.education.coveragePercent / 100;

  return {
    resLow: clamp(resBase + 8),
    resMedium: clamp(resBase + eduCov * 10),
    resHigh: clamp(resBase - 12 + params.populationTotal * 0.08 + eduCov * 15),
    commercial: clamp(42 + params.populationTotal * 0.14 - (params.taxCom - 10) * 3.5),
    industrial: clamp(54 + params.populationTotal * 0.1 - (params.taxInd - 10) * 3.2),
    office: clamp(28 + eduCov * 48 - (params.taxOff - 10) * 3.8 + params.zonedBuildings.length * 0.8),
  };
}

/**
 * 赤字より先にインフラ不全・不満の兆候を警告する早期警告リスト
 */
export function computeCityWarnings(params: {
  utilityReport: UtilityNetworkReport;
  economyLedger: EconomyLedger;
  accidentsCount: number;
  disasters: ActiveDisaster[];
  populationTotal: number;
  treasury: number;
}): CityWarning[] {
  const list: CityWarning[] = [];
  const u = params.utilityReport;

  if (params.disasters.length > 0) {
    list.push({
      id: 'warn_disaster',
      severity: 'critical',
      category: '災害',
      messageJa: `${params.disasters[0].nameJa} が進行中です`,
      actionTool: 'photomode',
    });
  }
  if (u.powerBottleneckIds.length > 0) {
    list.push({
      id: 'warn_power_bn',
      severity: 'critical',
      category: '電力',
      messageJa: `送電ボトルネック ${u.powerBottleneckIds.length}箇所`,
      actionTool: 'service',
    });
  } else if (u.powerConsumedMw > u.powerProducedMw && params.populationTotal > 0) {
    list.push({
      id: 'warn_power_low',
      severity: 'warn',
      category: '電力',
      messageJa: `電力不足 (${u.powerProducedMw}/${u.powerConsumedMw} MW)`,
      actionTool: 'service',
    });
  }
  if (u.waterPollutionRiskPercent > 10) {
    list.push({
      id: 'warn_water_poll',
      severity: 'critical',
      category: '水質',
      messageJa: `汚染水流入 ${u.waterPollutionRiskPercent}% (患者 ${u.sickCitizensFromWater}人)`,
      actionTool: 'service',
    });
  }
  if (params.accidentsCount > 0) {
    list.push({
      id: 'warn_acc',
      severity: 'warn',
      category: '交通',
      messageJa: `交通事故 ${params.accidentsCount}件（迂回・復旧中）`,
      actionTool: 'parking',
    });
  }
  if (params.populationTotal > 0 && u.serviceSummaries.garbage.coveragePercent < 40) {
    list.push({
      id: 'warn_garb',
      severity: 'warn',
      category: 'ゴミ',
      messageJa: `ゴミ処理不足 (${u.serviceSummaries.garbage.coveragePercent}%)`,
      actionTool: 'service',
    });
  }
  if (params.economyLedger.netBalance < 0 && params.treasury > 0) {
    list.push({
      id: 'warn_budget',
      severity: 'warn',
      category: '財政',
      messageJa: `月次赤字傾向 (₡${params.economyLedger.netBalance.toLocaleString()}/月)`,
      actionTool: 'economy',
    });
  }

  return list;
}

export function generateSeedCitizens(): FollowedCitizen[] {
  return [
    {
      id: 'cit_1',
      name: '高橋 健太',
      ageGroup: 'adults',
      education: 'well_educated',
      homeBuildingId: null,
      jobLabel: '都市インフラ技師',
      happinessPercent: 78,
      happinessBreakdown: [
        { labelJa: '広い居住空間', delta: 12 },
        { labelJa: '医療カバー', delta: 8 },
        { labelJa: '通勤時間', delta: -4 },
      ],
      activityJa: '職場へ通勤中（Time重視）',
      following: true,
    },
    {
      id: 'cit_2',
      name: '佐藤 美咲',
      ageGroup: 'teens',
      education: 'educated',
      homeBuildingId: null,
      jobLabel: '学生・アルバイト',
      happinessPercent: 72,
      happinessBreakdown: [
        { labelJa: '安価な駐車場/交通', delta: 10 },
        { labelJa: '商業アクセス', delta: 9 },
        { labelJa: '騒音ストレス', delta: -6 },
      ],
      activityJa: '商業区で買い物中（Money重視）',
      following: true,
    },
    {
      id: 'cit_3',
      name: '鈴木 和雄',
      ageGroup: 'seniors',
      education: 'poorly_educated',
      homeBuildingId: null,
      jobLabel: '退職者',
      happinessPercent: 84,
      happinessBreakdown: [
        { labelJa: '静かな環境', delta: 14 },
        { labelJa: '公園アクセス', delta: 11 },
        { labelJa: '電気料金負担', delta: -3 },
      ],
      activityJa: '公園を散歩中（Comfort重視）',
      following: false,
    },
  ];
}

export function createInitialChirper(dateLabel: string): ChirperMessage[] {
  return [
    {
      id: 'ch_1',
      author: '都市計画局長',
      handle: '@mayor_office',
      sentiment: 'positive',
      textJa: 'ようこそ新都市へ！まずは2車線道路を敷設し、住宅・商業・電力・上下水道の基盤を整えましょう。',
      dateLabel,
      likes: 18,
    },
    {
      id: 'ch_2',
      author: '市民チャンネル',
      handle: '@cs2_citizens',
      sentiment: 'neutral',
      textJa: '左上のインフォビューから全33層のオーバーレイ（風向／水流矢印は排他）を確認できます。',
      dateLabel,
      likes: 11,
    },
  ];
}
