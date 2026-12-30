// === [MODULE: Simulation] ===
// Phase 5 全33層インフォビュー定義・建設ツール自動連動・風向/水流排他制御・フィールドサンプラー

import { sampleNaturalResources, sampleTerrainHeight, WATER_LEVEL } from './terrain';
import {
  ActiveTool,
  DistrictZone,
  InfoviewId,
  InfoviewSpec,
  LandmarkPlacement,
  ServiceBuildingInstance,
  ServiceCategory,
  SpecializedArea,
  UtilityNetworkReport,
  ZonedBuilding,
} from './types';

/**
 * 本家 Cities: Skylines II 準拠 全33層インフォビュー
 * 統一視覚言語：良好=緑 / 警告・悪化=赤、濃度=青〜赤
 */
export const INFOVIEWS_33: InfoviewSpec[] = [
  // インフラ (1-3)
  { id: 'electricity', category: 'utility', labelJa: '1. 電力網', visualMode: 'good_bad', legendLowJa: '不足', legendHighJa: '充足', descriptionJa: '発電・蓄電・低圧ケーブル・高圧送電ボトルネックを表示' },
  { id: 'water', category: 'utility', labelJa: '2. 上水道', visualMode: 'good_bad', legendLowJa: '不足', legendHighJa: '充足', descriptionJa: '取水ポンプ供給能力と建物需要を表示' },
  { id: 'sewage', category: 'utility', labelJa: '3. 下水道', visualMode: 'good_bad', legendLowJa: '超過', legendHighJa: '正常', descriptionJa: '排水処理容量と下流排出状況を表示' },
  // サービス (4-17)
  { id: 'healthcare', category: 'service', labelJa: '4. 医療', visualMode: 'good_bad', legendLowJa: '圏外', legendHighJa: '良好', descriptionJa: '診療所・病院のカバー範囲と汚染病患者への対応' },
  { id: 'deathcare', category: 'service', labelJa: '5. 葬儀・霊安', visualMode: 'good_bad', legendLowJa: '不足', legendHighJa: '良好', descriptionJa: '霊安室・葬儀サービスのカバー範囲を表示' },
  { id: 'garbage', category: 'service', labelJa: '6. ゴミ処理', visualMode: 'good_bad', legendLowJa: '堆積', legendHighJa: '回収済', descriptionJa: '廃棄物収集・リサイクル場のカバー状況を表示' },
  { id: 'education_elementary', category: 'service', labelJa: '7. 初等教育', visualMode: 'good_bad', legendLowJa: '不足', legendHighJa: '充足', descriptionJa: '小学校の通学カバー状況を表示' },
  { id: 'education_high', category: 'service', labelJa: '8. 中等教育', visualMode: 'good_bad', legendLowJa: '不足', legendHighJa: '充足', descriptionJa: '高校・中等教育のカバー状況を表示' },
  { id: 'education_college', category: 'service', labelJa: '9. 高等教育', visualMode: 'good_bad', legendLowJa: '不足', legendHighJa: '充足', descriptionJa: '専門・短期大学の教育カバーを表示' },
  { id: 'education_university', category: 'service', labelJa: '10. 大学・研究', visualMode: 'good_bad', legendLowJa: '不足', legendHighJa: '充足', descriptionJa: '総合大学・先端研究施設のカバーを表示' },
  { id: 'fire_rescue', category: 'service', labelJa: '11. 消防・救助', visualMode: 'good_bad', legendLowJa: '危険', legendHighJa: '安全', descriptionJa: '消防署・火の見櫓・消火ヘリの警戒範囲を表示' },
  { id: 'police', category: 'service', labelJa: '12. 警察・治安', visualMode: 'good_bad', legendLowJa: '犯罪高', legendHighJa: '安全', descriptionJa: '警察署の巡回・治安カバー範囲を表示' },
  { id: 'disaster_control', category: 'service', labelJa: '13. 災害対策', visualMode: 'good_bad', legendLowJa: '未警戒', legendHighJa: '避難可', descriptionJa: '避難所・早期警報局の保護範囲を表示' },
  { id: 'parks_recreation', category: 'service', labelJa: '14. 公園・余暇', visualMode: 'good_bad', legendLowJa: '不足', legendHighJa: '充実', descriptionJa: '公園・署名建物のレジャー・地価上昇効果を表示' },
  { id: 'telecom', category: 'service', labelJa: '15. 通信網', visualMode: 'good_bad', legendLowJa: '圏外', legendHighJa: '高速', descriptionJa: '広域通信タワーの電波・光回線範囲を表示' },
  { id: 'post', category: 'service', labelJa: '16. 郵便サービス', visualMode: 'good_bad', legendLowJa: '遅延', legendHighJa: '良好', descriptionJa: '郵便局・集配網の到達度を表示' },
  { id: 'public_transit', category: 'service', labelJa: '17. 公共交通', visualMode: 'good_bad', legendLowJa: '不便', legendHighJa: '利便', descriptionJa: 'バス車庫・トラム路線のカバー率を表示' },
  // 交通 (18-20)
  { id: 'parking', category: 'traffic', labelJa: '18. 駐車場', visualMode: 'good_bad', legendLowJa: '不足', legendHighJa: '余裕', descriptionJa: '平面・立体・地下駐車場の需要バランスを表示' },
  { id: 'traffic_flow', category: 'traffic', labelJa: '19. 交通Flow%', visualMode: 'traffic_flow', legendLowJa: '渋滞', legendHighJa: '円滑', descriptionJa: '道路の交通流効率（Flow %）を色分け表示' },
  { id: 'traffic_volume', category: 'traffic', labelJa: '20. 交通Volume', visualMode: 'traffic_volume', legendLowJa: '少', legendHighJa: '過密', descriptionJa: '道路セグメント別の通過交通量（Volume）を表示' },
  // 都市統計 (21-25)
  { id: 'happiness', category: 'city', labelJa: '21. 市民幸福度', visualMode: 'good_bad', legendLowJa: '不満', legendHighJa: '幸福', descriptionJa: '騒音・サービス・家賃・公園を加味した幸福度' },
  { id: 'land_value', category: 'city', labelJa: '22. 地価', visualMode: 'concentration', legendLowJa: '低', legendHighJa: '高', descriptionJa: '水辺・公園・署名建物・交通利便に基づく地価分布' },
  { id: 'population_density', category: 'city', labelJa: '23. 人口密度', visualMode: 'concentration', legendLowJa: '疎', legendHighJa: '密', descriptionJa: '住宅区画の世帯・人口集中度を表示' },
  { id: 'wealth', category: 'city', labelJa: '24. 世帯富裕度', visualMode: 'good_bad', legendLowJa: '困窮', legendHighJa: '裕福', descriptionJa: '学歴・家賃負担・税率から算出される富裕度' },
  { id: 'zones', category: 'city', labelJa: '25. ゾーニング', visualMode: 'zones', legendLowJa: '緑:住宅/青:商', legendHighJa: '黄:工/紫:オフィス', descriptionJa: '住宅(緑)・商業(青)・工業(黄橙)・オフィス(紫)の色分け' },
  // 天然資源 (26-29)
  { id: 'natural_resources', category: 'resource', labelJa: '26. 天然資源総合', visualMode: 'concentration', legendLowJa: '乏', legendHighJa: '豊富', descriptionJa: '肥沃土・森林・鉱石・石油の総合埋蔵量を表示' },
  { id: 'fertile_land', category: 'resource', labelJa: '27. 肥沃な土地', visualMode: 'concentration', legendLowJa: '低', legendHighJa: '高', descriptionJa: '農業（穀物・野菜・畜産）に適した土壌分布' },
  { id: 'forestry', category: 'resource', labelJa: '28. 森林資源', visualMode: 'concentration', legendLowJa: '低', legendHighJa: '高', descriptionJa: '林業および森林火災リスクが高いエリア' },
  { id: 'ore_oil', category: 'resource', labelJa: '29. 鉱石・石油', visualMode: 'concentration', legendLowJa: '低', legendHighJa: '高', descriptionJa: '採掘・掘削特化産業向けの地下資源分布' },
  // 汚染・環境フロー (30-33 -> 合計33層以上、30-33で汚染＋風向/水流排他)
  { id: 'ground_pollution', category: 'pollution', labelJa: '30. 土壌汚染', visualMode: 'concentration', legendLowJa: '清浄', legendHighJa: '重汚染', descriptionJa: '工業・石炭火力・廃棄物施設由来の土壌汚染' },
  { id: 'air_pollution', category: 'pollution', labelJa: '31. 大気汚染', visualMode: 'concentration', legendLowJa: '清浄', legendHighJa: '重汚染', descriptionJa: '工場・発電所からの大気汚染濃度を表示' },
  { id: 'water_pollution', category: 'pollution', labelJa: '32. 水質汚染', visualMode: 'concentration', legendLowJa: '清浄', legendHighJa: '汚染', descriptionJa: '下水排水口からの下流汚染拡散リスクを表示' },
  { id: 'noise_pollution', category: 'pollution', labelJa: '33. 騒音公害', visualMode: 'concentration', legendLowJa: '静穏', legendHighJa: '爆音', descriptionJa: '道路・商業・複合住宅・工業の騒音レベルを表示' },
];

// 排他制御用の矢印ビュー補助ID（風向矢印 ⇔ 水流矢印）
export const WIND_ARROW_VIEW: InfoviewSpec = {
  id: 'wind',
  category: 'flow',
  labelJa: '風向矢印',
  visualMode: 'wind_arrows',
  legendLowJa: '弱風',
  legendHighJa: '強風',
  descriptionJa: '大気汚染拡散方向を示す風向ベクトル（水流矢印と排他）',
};

export const WATER_FLOW_ARROW_VIEW: InfoviewSpec = {
  id: 'water_flow',
  category: 'flow',
  labelJa: '水流矢印',
  visualMode: 'water_flow_arrows',
  legendLowJa: '上流',
  legendHighJa: '下流',
  descriptionJa: '河川の上流→下流方向ベクトル（風向矢印と排他）',
};

export const ALL_INFOVIEWS: InfoviewSpec[] = [...INFOVIEWS_33, WIND_ARROW_VIEW, WATER_FLOW_ARROW_VIEW];

export function getInfoviewSpec(id: InfoviewId): InfoviewSpec | null {
  if (id === 'none') return null;
  return ALL_INFOVIEWS.find((v) => v.id === id) ?? null;
}

export function isWindInfoview(id: InfoviewId): boolean {
  return id === 'wind' || id === 'air_pollution';
}

export function isWaterFlowInfoview(id: InfoviewId): boolean {
  return id === 'water_flow' || id === 'water_pollution' || id === 'sewage';
}

/**
 * 風向矢印と水流矢印の厳密な排他制御
 */
export function resolveInfoviewMutualExclusion(
  _previousId: InfoviewId,
  requestedId: InfoviewId
): { activeId: InfoviewId; showWindArrows: boolean; showWaterFlowArrows: boolean } {
  if (isWindInfoview(requestedId)) {
    return { activeId: requestedId, showWindArrows: true, showWaterFlowArrows: false };
  }
  if (isWaterFlowInfoview(requestedId)) {
    return { activeId: requestedId, showWindArrows: false, showWaterFlowArrows: true };
  }
  return { activeId: requestedId, showWindArrows: false, showWaterFlowArrows: false };
}

/**
 * 建設ツールに応じたインフォビュー自動オン/オフ
 */
export function getAutoInfoviewForTool(
  tool: ActiveTool,
  selectedServiceCategory?: ServiceCategory
): InfoviewId {
  if (tool === 'zone') return 'zones';
  if (tool === 'parking') return 'parking';
  if (tool === 'park' || tool === 'signature') return 'parks_recreation';
  if (tool === 'powerline') return 'electricity';
  if (tool === 'service') {
    switch (selectedServiceCategory) {
      case 'electricity': return 'electricity';
      case 'water': return 'water';
      case 'garbage': return 'garbage';
      case 'medical': return 'healthcare';
      case 'education': return 'education_elementary';
      case 'fire': return 'fire_rescue';
      case 'police': return 'police';
      case 'disaster': return 'disaster_control';
      case 'transit': return 'public_transit';
      case 'telecom': return 'telecom';
      default: return 'electricity';
    }
  }
  return 'none';
}

export interface InfoviewSampleContext {
  zonedBuildings: ZonedBuilding[];
  services: ServiceBuildingInstance[];
  landmarks: LandmarkPlacement[];
  specializedAreas: SpecializedArea[];
  districts: DistrictZone[];
  utilityReport: UtilityNetworkReport;
}

/**
 * 任意座標 (x, z) におけるインフォビュー値 (0..1) を決定論的に算出
 */
export function sampleInfoviewValue(
  id: InfoviewId,
  x: number,
  z: number,
  ctx: InfoviewSampleContext
): number {
  if (id === 'none') return 0;
  const h = sampleTerrainHeight(x, z);
  const res = sampleNaturalResources(x, z);

  // 天然資源系
  if (id === 'fertile_land') return res.fertility;
  if (id === 'forestry') return res.forest;
  if (id === 'ore_oil') return Math.max(res.ore, res.oil);
  if (id === 'natural_resources') {
    return Math.min(1, (res.fertility + res.forest + res.ore + res.oil) / 2.2);
  }

  // 汚染系
  if (id === 'ground_pollution' || id === 'air_pollution') {
    let p = 0;
    for (const b of ctx.zonedBuildings) {
      if (b.category === 'industrial') {
        const d = Math.hypot(x - b.center.x, z - b.center.z);
        if (d < 110) p += (1 - d / 110) * 0.65;
      }
    }
    for (const sv of ctx.services) {
      if (sv.specId === 'elec_coal' || sv.specId === 'garb_landfill') {
        const d = Math.hypot(x - sv.position.x, z - sv.position.z);
        if (d < 160) p += (1 - d / 160) * 0.9;
      }
    }
    return Math.min(1, p);
  }

  if (id === 'water_pollution') {
    if (h > WATER_LEVEL + 6) return 0.05;
    let p = 0.05;
    for (const sv of ctx.services) {
      if (sv.specId === 'water_sewage') {
        const d = Math.hypot(x - sv.position.x, z - sv.position.z);
        const downstreamBias = x >= sv.position.x - 15 ? 1.0 : 0.3;
        if (d < 210) p += (1 - d / 210) * 0.95 * downstreamBias;
      }
    }
    return Math.min(1, p);
  }

  if (id === 'noise_pollution') {
    let n = 0;
    for (const b of ctx.zonedBuildings) {
      if (b.category === 'commercial' || b.category === 'industrial' || b.zoneType === 'res_mixed') {
        const d = Math.hypot(x - b.center.x, z - b.center.z);
        if (d < 85) n += (1 - d / 85) * 0.6;
      }
    }
    return Math.min(1, n);
  }

  // 地価・人口密度・富裕度・幸福度
  if (id === 'land_value') {
    let v = h < WATER_LEVEL + 8 && h >= WATER_LEVEL ? 0.55 : 0.25;
    for (const lm of ctx.landmarks) {
      const d = Math.hypot(x - lm.center.x, z - lm.center.z);
      if (d < lm.radius * 1.4) v += (1 - d / (lm.radius * 1.4)) * 0.55;
    }
    for (const b of ctx.zonedBuildings) {
      const d = Math.hypot(x - b.center.x, z - b.center.z);
      if (d < 60) v = Math.max(v, Math.min(1, b.landValue / 120));
    }
    return Math.min(1, v);
  }

  if (id === 'population_density') {
    let dSum = 0;
    for (const b of ctx.zonedBuildings) {
      if (b.category === 'residential') {
        const d = Math.hypot(x - b.center.x, z - b.center.z);
        if (d < 55) dSum += (1 - d / 55) * (0.2 + b.households * 0.04);
      }
    }
    return Math.min(1, dSum);
  }

  if (id === 'parks_recreation') {
    let p = 0.15;
    for (const lm of ctx.landmarks) {
      const d = Math.hypot(x - lm.center.x, z - lm.center.z);
      if (d < lm.radius) p += (1 - d / lm.radius) * 0.85;
    }
    return Math.min(1, p);
  }

  if (id === 'happiness' || id === 'wealth') {
    const base = 0.48 + (ctx.utilityReport.serviceSummaries.medical.coveragePercent / 100) * 0.2;
    const noisePenalty = sampleInfoviewValue('noise_pollution', x, z, ctx) * 0.25;
    const parkBonus = sampleInfoviewValue('parks_recreation', x, z, ctx) * 0.3;
    return Math.max(0.05, Math.min(1, base + parkBonus - noisePenalty));
  }

  // サービスカバー系（電力・水道・ゴミ・医療・教育・消防・警察・災害・通信・郵便・交通・駐車）
  const catMap: Partial<Record<InfoviewId, ServiceCategory>> = {
    electricity: 'electricity',
    water: 'water',
    sewage: 'water',
    garbage: 'garbage',
    healthcare: 'medical',
    deathcare: 'medical',
    education_elementary: 'education',
    education_high: 'education',
    education_college: 'education',
    education_university: 'education',
    fire_rescue: 'fire',
    police: 'police',
    disaster_control: 'disaster',
    telecom: 'telecom',
    post: 'telecom',
    public_transit: 'transit',
  };
  const targetCat = catMap[id];
  if (targetCat) {
    let cov = 0.08;
    for (const sv of ctx.services) {
      if (sv.category === targetCat) {
        const d = Math.hypot(x - sv.position.x, z - sv.position.z);
        if (d < 260) cov = Math.max(cov, Math.min(1, (1 - d / 280) * (sv.efficiencyPercent / 85)));
      }
    }
    return cov;
  }

  return 0.4;
}

/**
 * 統一視覚言語でカラーコード（0xRRGGBB）へ変換
 */
export function infoviewValueToHex(visualMode: InfoviewSpec['visualMode'], v: number): number {
  const t = Math.max(0, Math.min(1, v));
  if (visualMode === 'good_bad') {
    // 低=赤(0xef4444) → 中=黄(0xfacc15) → 高=緑(0x22c55e)
    if (t < 0.5) {
      const k = t * 2;
      const r = Math.round(0xef + (0xfa - 0xef) * k);
      const g = Math.round(0x44 + (0xcc - 0x44) * k);
      const b = Math.round(0x44 + (0x15 - 0x44) * k);
      return (r << 16) | (g << 8) | b;
    }
    const k = (t - 0.5) * 2;
    const r = Math.round(0xfa + (0x22 - 0xfa) * k);
    const g = Math.round(0xcc + (0xc5 - 0xcc) * k);
    const b = Math.round(0x15 + (0x5e - 0x15) * k);
    return (r << 16) | (g << 8) | b;
  }
  // concentration: 低=青(0x2563eb) → 中=黄(0xfacc15) → 高=赤(0xef4444)
  if (t < 0.5) {
    const k = t * 2;
    const r = Math.round(0x25 + (0xfa - 0x25) * k);
    const g = Math.round(0x63 + (0xcc - 0x63) * k);
    const b = Math.round(0xeb + (0x15 - 0xeb) * k);
    return (r << 16) | (g << 8) | b;
  }
  const k = (t - 0.5) * 2;
  const r = Math.round(0xfa + (0xef - 0xfa) * k);
  const g = Math.round(0xcc + (0x44 - 0xcc) * k);
  const b = Math.round(0x15 + (0x44 - 0x15) * k);
  return (r << 16) | (g << 8) | b;
}
