// === [MODULE: Simulation] ===
// Phase 4 都市サービス＆インフラ網エンジン：
// 電力（低圧ケーブル・高圧送電線・変電所・蓄電・輸出入・ボトルネック）、上下水道（上流取水・下流排水・汚染病気）、
// ゴミ・医療/葬儀・教育・消防・警察・災害対策・公共交通・通信、建物アップグレード、効率100%基準、地区限定運用

import { dist2D } from './bezier';
import { sampleTerrainHeight, waterFlowAt, WATER_LEVEL } from './terrain';
import {
  DistrictZone,
  PowerLineEdge,
  RoadSegment,
  ServiceBudgets,
  ServiceBuildingInstance,
  ServiceBuildingSpec,
  ServiceCategory,
  ServiceCategorySummary,
  UtilityNetworkReport,
  ZonedBuilding,
} from './types';

export const SERVICE_CATEGORIES_ORDER: Array<{ id: ServiceCategory; labelJa: string }> = [
  { id: 'electricity', labelJa: '電力' },
  { id: 'water', labelJa: '上下水道' },
  { id: 'garbage', labelJa: 'ゴミ処理' },
  { id: 'medical', labelJa: '医療・葬儀' },
  { id: 'education', labelJa: '教育' },
  { id: 'fire', labelJa: '消防・維持' },
  { id: 'police', labelJa: '警察・行政' },
  { id: 'disaster', labelJa: '災害対策' },
  { id: 'transit', labelJa: '公共交通' },
  { id: 'telecom', labelJa: '通信・郵便' },
];

export const DEFAULT_SERVICE_BUDGETS: ServiceBudgets = {
  electricity: 100,
  water: 100,
  garbage: 100,
  medical: 100,
  education: 100,
  fire: 100,
  police: 100,
  disaster: 100,
  transit: 100,
  telecom: 100,
};

export const SERVICE_CATALOG: ServiceBuildingSpec[] = [
  // 電力
  {
    id: 'elec_wind',
    category: 'electricity',
    nameJa: '風力タービン (20MW)',
    buildCost: 12_000,
    monthlyUpkeep: 1_100,
    staffCount: 6,
    powerMw: 20,
    waterM3: 0,
    capacity: 20,
    radius: 260,
    unlockMilestone: 0,
    isPowerProducer: true,
    upgrades: [
      {
        id: 'wind_blade_opt',
        nameJa: '高効率ブレード',
        cost: 4_500,
        upkeepAdd: 220,
        capacityAdd: 8,
        efficiencyBonus: 12,
        descriptionJa: '発電容量 +8MW・効率 +12%',
      },
    ],
  },
  {
    id: 'elec_coal',
    category: 'electricity',
    nameJa: '石炭火力発電所 (85MW)',
    buildCost: 42_000,
    monthlyUpkeep: 4_600,
    staffCount: 45,
    powerMw: 85,
    waterM3: 18,
    capacity: 85,
    radius: 420,
    unlockMilestone: 0,
    isPowerProducer: true,
    upgrades: [
      {
        id: 'coal_scrubber',
        nameJa: '排気浄化フィルター',
        cost: 12_000,
        upkeepAdd: 750,
        capacityAdd: 10,
        efficiencyBonus: 8,
        descriptionJa: '出力 +10MW・効率 +8%・大気汚染低減',
      },
      {
        id: 'coal_turbine2',
        nameJa: '増設ボイラータービン',
        cost: 22_000,
        upkeepAdd: 1_600,
        capacityAdd: 45,
        efficiencyBonus: 10,
        descriptionJa: '出力 +45MW（出力ボトルネック解消）',
      },
    ],
  },
  {
    id: 'elec_solar',
    category: 'electricity',
    nameJa: '太陽光発電所 (60MW)',
    buildCost: 48_000,
    monthlyUpkeep: 2_600,
    staffCount: 22,
    powerMw: 60,
    waterM3: 4,
    capacity: 60,
    radius: 380,
    unlockMilestone: 1,
    devTreeNodeId: 'dt_solar_battery',
    isPowerProducer: true,
    isSolar: true,
    upgrades: [
      {
        id: 'solar_battery_pack',
        nameJa: '併設リチウム蓄電池 (80MWh)',
        cost: 16_000,
        upkeepAdd: 600,
        capacityAdd: 15,
        efficiencyBonus: 15,
        descriptionJa: '夜間供給安定化＋出力 +15MW',
      },
    ],
  },
  {
    id: 'elec_substation',
    category: 'electricity',
    nameJa: '変電所・蓄電ステーション',
    buildCost: 9_500,
    monthlyUpkeep: 650,
    staffCount: 8,
    powerMw: 0,
    waterM3: 0,
    capacity: 75,
    radius: 280,
    unlockMilestone: 0,
    devTreeNodeId: 'dt_power_grid_1',
    isPowerSubstation: true,
    isBattery: true,
    batteryCapacityMwh: 60,
    upgrades: [
      {
        id: 'sub_hv_bank',
        nameJa: '追加蓄電池バンク (+60MWh)',
        cost: 8_000,
        upkeepAdd: 350,
        capacityAdd: 45,
        efficiencyBonus: 10,
        descriptionJa: '変電容量 +45MW・蓄電容量倍増',
      },
    ],
  },

  // 上下水道
  {
    id: 'water_pump',
    category: 'water',
    nameJa: '河川取水ポンプ場 (120m³)',
    buildCost: 11_000,
    monthlyUpkeep: 950,
    staffCount: 10,
    powerMw: -4,
    waterM3: 120,
    capacity: 120,
    radius: 350,
    unlockMilestone: 0,
    isWaterIntake: true,
    upgrades: [
      {
        id: 'pump_filter',
        nameJa: '精密浄水フィルター',
        cost: 6_500,
        upkeepAdd: 420,
        capacityAdd: 40,
        efficiencyBonus: 15,
        descriptionJa: '取水量 +40m³・汚染リスク緩和',
      },
    ],
  },
  {
    id: 'water_sewage',
    category: 'water',
    nameJa: '下水排水管（下流設置推奨）',
    buildCost: 8_500,
    monthlyUpkeep: 780,
    staffCount: 8,
    powerMw: -3,
    waterM3: 120,
    capacity: 120,
    radius: 350,
    unlockMilestone: 0,
    isSewageOutlet: true,
    pollutesWater: true,
    upgrades: [
      {
        id: 'sewage_bio',
        nameJa: '高度水質浄化槽',
        cost: 14_000,
        upkeepAdd: 680,
        capacityAdd: 70,
        efficiencyBonus: 18,
        descriptionJa: '処理容量 +70m³・下流汚染を75%削減',
      },
    ],
  },

  // ゴミ管理（Milestone 1）
  {
    id: 'garb_landfill',
    category: 'garbage',
    nameJa: '廃棄物処理・リサイクル場',
    buildCost: 14_000,
    monthlyUpkeep: 1_400,
    staffCount: 18,
    powerMw: -2,
    waterM3: 4,
    capacity: 150,
    radius: 380,
    unlockMilestone: 1,
    upgrades: [
      {
        id: 'garb_trucks',
        nameJa: '収集車庫拡張 (+10台)',
        cost: 6_000,
        upkeepAdd: 450,
        capacityAdd: 75,
        efficiencyBonus: 12,
        descriptionJa: '収集処理容量 +75・カバー範囲向上',
      },
    ],
  },

  // 医療・葬儀（Milestone 1）
  {
    id: 'med_clinic',
    category: 'medical',
    nameJa: '診療所・霊安室複合施設',
    buildCost: 18_000,
    monthlyUpkeep: 2_100,
    staffCount: 24,
    powerMw: -5,
    waterM3: 8,
    capacity: 120,
    radius: 340,
    unlockMilestone: 1,
    upgrades: [
      {
        id: 'med_ambulance_wing',
        nameJa: '救急車車庫拡張',
        cost: 8_000,
        upkeepAdd: 580,
        capacityAdd: 50,
        efficiencyBonus: 15,
        descriptionJa: '患者収容 +50・事故対応速度 +15%',
      },
    ],
  },

  // 教育（Milestone 2）
  {
    id: 'edu_school',
    category: 'education',
    nameJa: '総合小学校・研究校',
    buildCost: 24_000,
    monthlyUpkeep: 2_400,
    staffCount: 30,
    powerMw: -6,
    waterM3: 10,
    capacity: 220,
    radius: 380,
    unlockMilestone: 2,
    upgrades: [
      {
        id: 'edu_library_wing',
        nameJa: '拡張校舎・図書棟',
        cost: 11_000,
        upkeepAdd: 700,
        capacityAdd: 110,
        efficiencyBonus: 12,
        descriptionJa: '生徒定員 +110・教育効率 +12%',
      },
    ],
  },

  // 消防・道路維持（Milestone 3）
  {
    id: 'fire_station',
    category: 'fire',
    nameJa: '消防署・道路維持基地',
    buildCost: 22_000,
    monthlyUpkeep: 2_300,
    staffCount: 26,
    powerMw: -4,
    waterM3: 12,
    capacity: 140,
    radius: 400,
    unlockMilestone: 3,
    upgrades: [
      {
        id: 'fire_heli_pad',
        nameJa: '消火ヘリ＆除雪車両庫',
        cost: 12_500,
        upkeepAdd: 850,
        capacityAdd: 80,
        efficiencyBonus: 18,
        descriptionJa: '森林火災/積雪除雪/路面補修効率を大幅向上',
      },
    ],
  },

  // 警察・行政（Milestone 3）
  {
    id: 'police_hq',
    category: 'police',
    nameJa: '警察署・行政サービス庁舎',
    buildCost: 23_000,
    monthlyUpkeep: 2_500,
    staffCount: 28,
    powerMw: -5,
    waterM3: 6,
    capacity: 150,
    radius: 400,
    unlockMilestone: 3,
    upgrades: [
      {
        id: 'police_patrol_wing',
        nameJa: 'パトカー増強＆留置棟',
        cost: 9_500,
        upkeepAdd: 620,
        capacityAdd: 75,
        efficiencyBonus: 14,
        descriptionJa: '治安維持＆交通事故復旧速度向上',
      },
    ],
  },

  // 災害対策（Milestone 4）
  {
    id: 'dis_shelter',
    category: 'disaster',
    nameJa: '災害避難所・早期警報局',
    buildCost: 28_000,
    monthlyUpkeep: 2_100,
    staffCount: 16,
    powerMw: -6,
    waterM3: 10,
    capacity: 300,
    radius: 520,
    unlockMilestone: 4,
    upgrades: [
      {
        id: 'dis_radar',
        nameJa: '気象ドップラーレーダー',
        cost: 13_000,
        upkeepAdd: 500,
        capacityAdd: 120,
        efficiencyBonus: 20,
        descriptionJa: '竜巻・森林火災・雹嵐への警戒効率 +20%',
      },
    ],
  },

  // 公共交通（Milestone 4）
  {
    id: 'trans_bus_depot',
    category: 'transit',
    nameJa: 'バス・路面電車車庫',
    buildCost: 26_000,
    monthlyUpkeep: 2_600,
    staffCount: 25,
    powerMw: -5,
    waterM3: 5,
    capacity: 240,
    radius: 480,
    unlockMilestone: 4,
    upgrades: [
      {
        id: 'trans_ev_fleet',
        nameJa: 'EVバス増車整備棟',
        cost: 12_000,
        upkeepAdd: 720,
        capacityAdd: 120,
        efficiencyBonus: 15,
        descriptionJa: '輸送能力 +120・騒音低減',
      },
    ],
  },

  // 通信・郵便（Milestone 5）
  {
    id: 'tel_tower',
    category: 'telecom',
    nameJa: '広域通信タワー・郵便局',
    buildCost: 20_000,
    monthlyUpkeep: 1_800,
    staffCount: 14,
    powerMw: -7,
    waterM3: 2,
    capacity: 280,
    radius: 460,
    unlockMilestone: 5,
    upgrades: [
      {
        id: 'tel_fiber_hub',
        nameJa: '光ファイバー幹線増設',
        cost: 10_000,
        upkeepAdd: 480,
        capacityAdd: 140,
        efficiencyBonus: 16,
        descriptionJa: '通信範囲・企業生産性ボーナス向上',
      },
    ],
  },
];

export function getServiceSpec(specId: string): ServiceBuildingSpec | undefined {
  return SERVICE_CATALOG.find((s) => s.id === specId);
}

/**
 * 建物効率（100%基準）計算：予算50〜150%、人員充足率、天候（太陽光曇天-25%）、アップグレード加算
 */
export function computeServiceEfficiency(
  inst: ServiceBuildingInstance,
  spec: ServiceBuildingSpec,
  budgetPercent: number,
  isOvercastWeather: boolean
): { efficiencyPercent: number; totalCapacity: number; monthlyUpkeep: number } {
  const budgetFactor = Math.min(1.5, Math.max(0.5, budgetPercent / 100));
  // 予算50%→効率約62%、100%→100%、150%→125%（本家CS2の逓減カーブ準拠）
  const baseEff =
    budgetFactor <= 1
      ? 25 + budgetFactor * 75
      : 100 + (budgetFactor - 1) * 50;

  let upgradeCap = 0;
  let upgradeEff = 0;
  let upgradeUpkeep = 0;
  for (const uid of inst.activeUpgrades) {
    const up = spec.upgrades.find((u) => u.id === uid);
    if (up) {
      upgradeCap += up.capacityAdd;
      upgradeEff += up.efficiencyBonus;
      upgradeUpkeep += up.upkeepAdd;
    }
  }

  const weatherMult = spec.isSolar && isOvercastWeather ? 0.75 : 1.0;
  const staffingMult = Math.min(1.05, Math.max(0.45, inst.staffingRate || 1.0));
  const eff = Math.round((baseEff + upgradeEff) * weatherMult * staffingMult);
  const totalCapacity = Math.round((spec.capacity + upgradeCap) * (eff / 100));

  return {
    efficiencyPercent: eff,
    totalCapacity,
    monthlyUpkeep: spec.monthlyUpkeep + upgradeUpkeep,
  };
}

/**
 * 電力・上下水道・全10都市サービス網のリアルタイム計算
 * - 高圧送電線 + 道路下低圧ケーブルでのボトルネック判定
 * - 水流方向（waterFlowAt）による上流取水／下流排水チェックと汚染水病気発生
 * - 地区限定運用（restrictedToDistrict）判定
 */
export function evaluateUtilityAndServiceNetworks(params: {
  services: ServiceBuildingInstance[];
  powerLines: PowerLineEdge[];
  segments: Map<string, RoadSegment>;
  zonedBuildings: ZonedBuilding[];
  districts: DistrictZone[];
  budgets: ServiceBudgets;
  populationTotal: number;
  serviceImportEnabled: boolean;
  isOvercastWeather: boolean;
  previousBatteryMwh: number;
}): UtilityNetworkReport {
  const {
    services,
    powerLines,
    segments,
    zonedBuildings,
    districts,
    budgets,
    populationTotal,
    serviceImportEnabled,
    isOvercastWeather,
  } = params;

  // 建物の総需要算出
  let buildingPowerMw = 0;
  let buildingWaterM3 = 0;
  for (const b of zonedBuildings) {
    const lvScale = Math.max(0.6, 1.15 - (b.level - 1) * 0.1);
    const areaFactor = Math.max(1, (b.cols * b.rows) / 4);
    buildingPowerMw += areaFactor * 1.4 * lvScale;
    buildingWaterM3 += areaFactor * 2.1 * lvScale;
  }

  let powerProducedMw = 0;
  let servicePowerUseMw = 0;
  let batteryCapacityMwh = 0;
  let waterProducedM3 = 0;
  let sewageCapacityM3 = 0;

  const intakes: Array<{ pos: { x: number; z: number }; cap: number }> = [];
  const outlets: Array<{ pos: { x: number; z: number }; polluted: boolean }> = [];

  const summaries = {} as Record<ServiceCategory, ServiceCategorySummary>;
  for (const cat of SERVICE_CATEGORIES_ORDER) {
    summaries[cat.id] = {
      demand: 0,
      capacity: 0,
      coveragePercent: 0,
      avgEfficiency: 100,
      buildingCount: 0,
    };
  }

  const effMap = new Map<ServiceCategory, number[]>();

  for (const inst of services) {
    const spec = getServiceSpec(inst.specId);
    if (!spec) continue;
    const budget = budgets[spec.category] ?? 100;
    const { efficiencyPercent, totalCapacity } = computeServiceEfficiency(
      inst,
      spec,
      budget,
      isOvercastWeather
    );
    inst.efficiencyPercent = efficiencyPercent;
    inst.capacityTotal = totalCapacity;

    const sum = summaries[spec.category];
    sum.buildingCount++;
    sum.capacity += totalCapacity;
    if (!effMap.has(spec.category)) effMap.set(spec.category, []);
    effMap.get(spec.category)!.push(efficiencyPercent);

    if (spec.isPowerProducer) {
      powerProducedMw += totalCapacity;
    } else if (spec.powerMw < 0) {
      servicePowerUseMw += Math.abs(spec.powerMw);
    }

    if (spec.isBattery) {
      const hasAdd = inst.activeUpgrades.includes('sub_hv_bank');
      batteryCapacityMwh += (spec.batteryCapacityMwh ?? 40) * (hasAdd ? 2 : 1);
    }

    if (spec.isWaterIntake) {
      waterProducedM3 += totalCapacity;
      intakes.push({ pos: inst.position, cap: totalCapacity });
    } else if (spec.isSewageOutlet) {
      sewageCapacityM3 += totalCapacity;
      const hasBio = inst.activeUpgrades.includes('sewage_bio');
      outlets.push({ pos: inst.position, polluted: !hasBio });
    } else if (spec.waterM3 > 0) {
      buildingWaterM3 += spec.waterM3;
    }
  }

  const totalPowerDemandMw = Math.round((buildingPowerMw + servicePowerUseMw) * 10) / 10;
  const totalWaterDemandM3 = Math.round(buildingWaterM3 * 10) / 10;

  // 蓄電池充放電＆外部輸出入
  let batteryStored = Math.min(batteryCapacityMwh, Math.max(0, params.previousBatteryMwh));
  let powerExportedMw = 0;
  let powerImportedMw = 0;
  const netPower = powerProducedMw - totalPowerDemandMw;
  if (netPower >= 0) {
    const charge = Math.min(batteryCapacityMwh - batteryStored, netPower * 0.4);
    batteryStored += charge;
    powerExportedMw = Math.round(Math.max(0, netPower - charge) * 10) / 10;
  } else {
    const needed = -netPower;
    const discharge = Math.min(batteryStored, needed);
    batteryStored -= discharge;
    const remainingDeficit = needed - discharge;
    if (remainingDeficit > 0) {
      powerImportedMw = Math.round(remainingDeficit * 10) / 10;
    }
  }

  // 送電線＆道路下低圧ケーブルのボトルネック判定
  const powerBottleneckIds: string[] = [];
  for (const line of powerLines) {
    const loadShare =
      powerLines.length > 0 ? totalPowerDemandMw / Math.max(1, powerLines.length) : 0;
    line.loadMw = Math.round(loadShare * 10) / 10;
    line.bottlenecked = line.loadMw > line.capacityMw;
    if (line.bottlenecked) powerBottleneckIds.push(line.id);
  }
  // 道路セグメント上の低圧ケーブル容量 (40MW基準) チェック
  if (segments.size > 0 && totalPowerDemandMw > 40 * Math.max(1, segments.size * 0.5)) {
    const firstSeg = Array.from(segments.values())[0];
    if (firstSeg && services.filter((s) => s.specId === 'elec_substation').length === 0) {
      powerBottleneckIds.push(firstSeg.id);
    }
  }

  // 上下水道：水流方向（waterFlowAt）に基づく上流汚染チェック
  let waterPollutionRiskPercent = 0;
  for (const intake of intakes) {
    const flow = waterFlowAt(intake.pos.x, intake.pos.z);
    for (const outlet of outlets) {
      if (!outlet.polluted) continue;
      const dx = intake.pos.x - outlet.pos.x;
      const dz = intake.pos.z - outlet.pos.z;
      const d = Math.hypot(dx, dz);
      // 排水口から取水口へのベクトルが水流方向と一致している（排水が上流側にある）と汚染流入！
      const flowLen = Math.hypot(flow.x, flow.z) || 1;
      const dot = (dx * flow.x + dz * flow.z) / (Math.max(1, d) * flowLen);
      const isNearWater = sampleTerrainHeight(outlet.pos.x, outlet.pos.z) < WATER_LEVEL + 6;
      if (d < 240 && (dot > 0.15 || d < 75) && isNearWater) {
        waterPollutionRiskPercent += Math.min(100, Math.round((1 - d / 260) * 85));
      }
    }
  }
  waterPollutionRiskPercent = Math.min(100, waterPollutionRiskPercent);
  const sickCitizensFromWater =
    waterPollutionRiskPercent > 10
      ? Math.round(populationTotal * (waterPollutionRiskPercent / 100) * 0.35)
      : 0;

  // 各カテゴリ需要＆地区限定運用カバレッジ計算
  const pop = Math.max(0, populationTotal);
  summaries.electricity.demand = Math.round(totalPowerDemandMw);
  summaries.water.demand = Math.round(totalWaterDemandM3);
  summaries.garbage.demand = Math.round(pop * 0.55 + zonedBuildings.length * 4);
  summaries.medical.demand = Math.round(pop * 0.4 + sickCitizensFromWater * 1.5);
  summaries.education.demand = Math.round(pop * 0.45);
  summaries.fire.demand = Math.round(zonedBuildings.length * 8 + pop * 0.15);
  summaries.police.demand = Math.round(pop * 0.35 + zonedBuildings.length * 4);
  summaries.disaster.demand = Math.round(pop * 0.5);
  summaries.transit.demand = Math.round(pop * 0.6);
  summaries.telecom.demand = Math.round(pop * 0.4 + zonedBuildings.length * 5);

  for (const cat of SERVICE_CATEGORIES_ORDER) {
    const sum = summaries[cat.id];
    const effs = effMap.get(cat.id);
    if (effs && effs.length > 0) {
      sum.avgEfficiency = Math.round(effs.reduce((a, b) => a + b, 0) / effs.length);
    }

    // 地区限定運用されている建物は他地区の建物をカバーしない
    const catServices = services.filter((s) => s.category === cat.id);
    let spatialCoveredRatio = 1.0;
    if (zonedBuildings.length > 0 && catServices.length > 0 && cat.id !== 'electricity' && cat.id !== 'water') {
      let coveredCount = 0;
      for (const b of zonedBuildings) {
        const bDistrict = districts.find(
          (d) => dist2D(b.center, d.center) <= d.radius
        );
        const served = catServices.some((sv) => {
          const sp = getServiceSpec(sv.specId);
          if (!sp) return false;
          if (sv.restrictedToDistrict && sv.districtId) {
            if (!bDistrict || bDistrict.id !== sv.districtId) return false;
          }
          return dist2D(b.center, sv.position) <= sp.radius;
        });
        if (served) coveredCount++;
      }
      spatialCoveredRatio = coveredCount / zonedBuildings.length;
    }

    const effectiveCap =
      cat.id === 'electricity'
        ? powerProducedMw + powerImportedMw
        : cat.id === 'water'
        ? Math.min(waterProducedM3, Math.max(sewageCapacityM3, waterProducedM3 * 0.5))
        : sum.capacity;

    const importBoost =
      serviceImportEnabled && sum.demand > effectiveCap ? sum.demand - effectiveCap : 0;

    sum.coveragePercent =
      sum.demand <= 0
        ? 100
        : Math.min(
            100,
            Math.round(((effectiveCap + importBoost * 0.85) / sum.demand) * spatialCoveredRatio * 100)
          );
  }

  return {
    powerProducedMw: Math.round(powerProducedMw * 10) / 10,
    powerConsumedMw: totalPowerDemandMw,
    powerBatteryStoredMwh: Math.round(batteryStored * 10) / 10,
    powerBatteryCapacityMwh: Math.round(batteryCapacityMwh * 10) / 10,
    powerExportedMw,
    powerImportedMw,
    powerBottleneckIds,
    waterProducedM3: Math.round(waterProducedM3 * 10) / 10,
    waterConsumedM3: totalWaterDemandM3,
    sewageCapacityM3: Math.round(sewageCapacityM3 * 10) / 10,
    waterPollutionRiskPercent,
    sickCitizensFromWater,
    serviceSummaries: summaries,
  };
}
