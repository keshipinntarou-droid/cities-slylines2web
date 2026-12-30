// === [MODULE: Progression] ===
// XPベース20段階マイルストーン・4階層開発ツリー（Tier 1〜4）・マップタイル生成＆非隣接購入・維持費判定

import { sampleNaturalResources, sampleTerrainHeight, WATER_LEVEL } from './terrain';
import { DevTreeNode, MapTile, MilestoneSpec } from './types';

export const FREE_MAP_TILES_THRESHOLD = 9;

const MILESTONE_NAMES = [
  'Tiny Village (小さな村)',
  'Small Village (小規模村)',
  'Large Village (大きな村)',
  'Grand Village (壮大な村)',
  'Tiny Town (小さな町)',
  'Boom Town (急成長の町)',
  'Busy Town (活気ある町)',
  'Big Town (大きな町)',
  'Small City (小都市)',
  'Big City (中核都市)',
  'Large City (大都市)',
  'Huge City (巨大都市)',
  'Grand City (壮麗都市)',
  'Metropolis (メトロポリス)',
  'Small Metropolis (小大都市圏)',
  'Big Metropolis (大大都市圏)',
  'Large Metropolis (広域都市圏)',
  'Thriving Metropolis (繁栄都市圏)',
  'Capital City (首都級都市)',
  'Megalopolis (メガロポリス)',
];

const MILESTONE_UNLOCKS: Record<number, string[]> = {
  1: ['中密度テラス', '野菜・石炭産業', '医療・葬儀', 'ゴミ管理', 'マップタイル', '税制', '予算', '統計', '4車線道路'],
  2: ['中密度住宅', '繊維産業', '教育・研究', '生産パネル'],
  3: ['鉱石採掘', '消防・救助', '警察・行政'],
  4: ['低家賃住宅', '低密度オフィス', '石油掘削', '公共交通', '公園', '地区作成', 'ポリシー', '自然災害', 'サービス輸入'],
  5: ['複合住宅', '通信', '路上駐車料金・リサイクル・スピードバンプ等ポリシー'],
  6: ['大型車両通行止め', '高度汚染管理ポリシー'],
  7: ['ゲーテッドコミュニティポリシー'],
  8: ['高密度商業', '地熱・大型発電設備'],
  9: ['高密度住宅', '高度浄水施設'],
  10: ['高密度オフィス', '大型総合病院'],
  11: ['地下鉄・路面電車幹線', '廃棄物焼却発電'],
  12: ['国際空港ハブ候補', '高層タワー開発'],
  13: ['原子力発電所', '災害早期警戒センター'],
  14: ['超高層オフィス群', '地下大型駐車場'],
  15: ['広域スマートグリッド', '総合大学'],
  16: ['大型貨物ハブ', '高速道路立体交差'],
  17: ['高度医療研究センター', '広域衛星通信'],
  18: ['環境再生プラント', '都市間高速鉄道'],
  19: ['先端産業クラスター', '超広域拡張許可'],
  20: ['全都市機能完全解放（メガロポリス達成）'],
};

function buildMilestones(): MilestoneSpec[] {
  const list: MilestoneSpec[] = [];
  let cumDev = 0;
  let cumPermits = 0;
  for (let lv = 1; lv <= 20; lv++) {
    const devAdd = lv;
    const permitsAdd = lv + 2;
    cumDev += devAdd;
    cumPermits += permitsAdd;

    const cashReward = lv * 25_000; // Lv1=₡25,000 ... Lv20=₡500,000
    const loanCapAdd =
      lv === 1
        ? 100_000
        : lv === 2
        ? 150_000
        : lv === 3
        ? 200_000
        : lv === 4
        ? 250_000
        : lv <= 7
        ? (lv - 1) * 100_000
        : lv * 100_000;

    // XP閾値：序盤は200から始まり段階的に上昇
    const xpRequired = Math.round(160 * lv + 45 * lv * lv);

    list.push({
      level: lv,
      nameJa: `Milestone ${lv} (${MILESTONE_NAMES[lv - 1]})`,
      xpRequired,
      cashReward,
      devPointsAdd: devAdd,
      devPointsCumulative: cumDev,
      tilePermitsAdd: permitsAdd,
      tilePermitsCumulative: cumPermits,
      loanCapAdd,
      unlocksJa: MILESTONE_UNLOCKS[lv] ?? [`都市拡張 Tier ${Math.min(4, Math.ceil(lv / 5))}`],
    });
  }
  return list;
}

export const MILESTONES: MilestoneSpec[] = buildMilestones();

export function getMilestoneForXp(xp: number): number {
  let lv = 0;
  for (const m of MILESTONES) {
    if (xp >= m.xpRequired) lv = m.level;
  }
  return lv;
}

export function getMilestoneSpec(level: number): MilestoneSpec | null {
  return MILESTONES.find((m) => m.level === level) ?? null;
}

export const DEV_TREE_NODES: DevTreeNode[] = [
  // Tier 1 (1pt)
  {
    id: 'dt_road_upgrades',
    category: 'roads',
    tier: 1,
    costPoints: 1,
    nameJa: '街路樹・芝生・拡幅歩道',
    descriptionJa: '道路装飾アップグレードと騒音低減植栽を解放',
    prereqIds: [],
  },
  {
    id: 'dt_power_grid_1',
    category: 'electricity',
    tier: 1,
    costPoints: 1,
    nameJa: '基本配電＆変電所',
    descriptionJa: '高圧送電網・変電所・道路下低圧ケーブル制御を解放',
    prereqIds: [],
  },
  {
    id: 'dt_water_basic',
    category: 'water',
    tier: 1,
    costPoints: 1,
    nameJa: '上下水取水・排水基礎',
    descriptionJa: '上流取水ポンプと排水処理基礎を解放',
    prereqIds: [],
  },
  // Tier 2 (2pt)
  {
    id: 'dt_parking_multi',
    category: 'transport',
    tier: 2,
    costPoints: 2,
    nameJa: '立体・地下駐車場TDM',
    descriptionJa: '大容量立体駐車場・地下駐車場と駐車料金TDM制御を解放',
    prereqIds: ['dt_road_upgrades'],
  },
  {
    id: 'dt_solar_battery',
    category: 'electricity',
    tier: 2,
    costPoints: 2,
    nameJa: '太陽光発電＆蓄電池バンク',
    descriptionJa: 'クリーン太陽光発電（曇天-25%）と電力蓄電池を解放',
    prereqIds: ['dt_power_grid_1'],
  },
  {
    id: 'dt_water_treatment',
    category: 'water',
    tier: 2,
    costPoints: 2,
    nameJa: '高度浄水・水質処理場',
    descriptionJa: '河川汚染を抑える浄水処理施設と汚染監視を解放',
    prereqIds: ['dt_water_basic'],
  },
  {
    id: 'dt_recycling',
    category: 'services',
    tier: 2,
    costPoints: 2,
    nameJa: 'リサイクル＆焼却発電',
    descriptionJa: 'ゴミ処理効率向上と廃棄物発電を解放',
    prereqIds: ['dt_water_basic'],
  },
  // Tier 3 (4pt)
  {
    id: 'dt_transit_hub',
    category: 'transport',
    tier: 3,
    costPoints: 4,
    nameJa: 'バス・トラム公共交通網',
    descriptionJa: 'バス路線と路面電車ハブで若年層の移動コストを大幅低減',
    prereqIds: ['dt_parking_multi'],
  },
  {
    id: 'dt_emergency_heli',
    category: 'services',
    tier: 3,
    costPoints: 4,
    nameJa: '災害対策・高度救急消防',
    descriptionJa: '火災・交通事故の迅速復旧と早期災害警報を解放',
    prereqIds: ['dt_recycling'],
  },
  {
    id: 'dt_telecom_mesh',
    category: 'services',
    tier: 3,
    costPoints: 4,
    nameJa: '広域通信・郵便ハブ',
    descriptionJa: '高密度オフィス・商業の企業収益性を向上させる通信網を解放',
    prereqIds: ['dt_solar_battery'],
  },
  // Tier 4 (8pt)
  {
    id: 'dt_interchange_preset',
    category: 'roads',
    tier: 4,
    costPoints: 8,
    nameJa: '既製高速インターチェンジ',
    descriptionJa: '高速道路立体交差と高容量スマート交通制御を解放',
    prereqIds: ['dt_transit_hub'],
  },
  {
    id: 'dt_nuclear_smartgrid',
    category: 'electricity',
    tier: 4,
    costPoints: 8,
    nameJa: '原子力・広域輸出グリッド',
    descriptionJa: '超高出力発電と外部接続への電力自動輸出最大化を解放',
    prereqIds: ['dt_solar_battery', 'dt_telecom_mesh'],
  },
];

export function canUnlockDevNode(
  nodeId: string,
  unlockedIds: Set<string>,
  availablePoints: number
): { ok: boolean; reason?: string } {
  const node = DEV_TREE_NODES.find((n) => n.id === nodeId);
  if (!node) return { ok: false, reason: '不明な開発ノードです' };
  if (unlockedIds.has(nodeId)) return { ok: false, reason: 'すでにアンロック済みです' };
  if (availablePoints < node.costPoints) {
    return { ok: false, reason: `開発ポイント不足（必要: ${node.costPoints}pt）` };
  }
  for (const pre of node.prereqIds) {
    if (!unlockedIds.has(pre)) {
      const preNode = DEV_TREE_NODES.find((n) => n.id === pre);
      return { ok: false, reason: `前提ノード「${preNode?.nameJa ?? pre}」が必要です` };
    }
  }
  return { ok: true };
}

/**
 * 1600×1600m ワールドを 7×7 = 49 マップタイルに分割し、建設可能面積＋資源埋蔵量から価格算出
 */
export function generateMapTiles(): MapTile[] {
  const cols = 7;
  const rows = 7;
  const tileSize = 1600 / cols; // ~228.57m
  const tiles: MapTile[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = -800 + (c + 0.5) * tileSize;
      const cz = -800 + (r + 0.5) * tileSize;

      // タイル内の建設可能面積（水面以上かつ急峻でない比率）と資源をサンプル
      let landSamples = 0;
      let waterSamples = 0;
      let forestSum = 0;
      let oreSum = 0;
      let oilSum = 0;
      let fertileSum = 0;
      const nSample = 4;
      for (let sx = 0; sx < nSample; sx++) {
        for (let sz = 0; sz < nSample; sz++) {
          const px = cx + ((sx + 0.5) / nSample - 0.5) * tileSize * 0.85;
          const pz = cz + ((sz + 0.5) / nSample - 0.5) * tileSize * 0.85;
          const h = sampleTerrainHeight(px, pz);
          if (h > WATER_LEVEL + 0.4) landSamples++;
          else waterSamples++;
          const res = sampleNaturalResources(px, pz);
          forestSum += res.forest;
          oreSum += res.ore;
          oilSum += res.oil;
          fertileSum += res.fertility;
        }
      }

      const total = nSample * nSample;
      const buildableRatio = Math.round((landSamples / total) * 100) / 100;
      const waterRatio = Math.round((waterSamples / total) * 100) / 100;
      const forest = Math.round((forestSum / total) * 100) / 100;
      const ore = Math.round((oreSum / total) * 100) / 100;
      const oil = Math.round((oilSum / total) * 100) / 100;
      const fertile = Math.round((fertileSum / total) * 100) / 100;
      const groundwater = Math.min(1, Math.round((0.35 + waterRatio * 0.5 + fertile * 0.2) * 100) / 100);

      // 中央4タイル (col 3..4, row 3..4 → 中心付近) を初期所有とし、最初の9タイルは無料・10枚目以降課金
      const isStarter = c >= 2 && c <= 3 && r >= 2 && r <= 3;

      const resourceScore = forest * 4000 + ore * 7500 + oil * 9000 + fertile * 5000 + waterRatio * 2500;
      const price = Math.round(18_000 + buildableRatio * 24_000 + resourceScore);

      tiles.push({
        id: `tile_${c}_${r}`,
        col: c,
        row: r,
        center: { x: cx, z: cz },
        sizeMeters: tileSize,
        buildableRatio,
        resources: {
          water: waterRatio,
          forest,
          ore,
          oil,
          fertile,
          groundwater,
        },
        price,
        owned: isStarter,
        isStarter,
      });
    }
  }
  return tiles;
}

/**
 * マップタイル維持費：最初の9タイル無料。10タイル目以降は購入価格の5%〜25%を全購入タイルへ毎月課金
 */
export function computeMapTileMonthlyUpkeep(tiles: MapTile[]): {
  ownedCount: number;
  upkeepRatePercent: number;
  monthlyUpkeep: number;
} {
  const owned = tiles.filter((t) => t.owned);
  const ownedCount = owned.length;
  if (ownedCount <= FREE_MAP_TILES_THRESHOLD) {
    return { ownedCount, upkeepRatePercent: 0, monthlyUpkeep: 0 };
  }
  // 10枚目=5%、以降1タイルにつき+1.25%上昇し最大25%
  const extraTiles = ownedCount - FREE_MAP_TILES_THRESHOLD;
  const upkeepRatePercent = Math.min(25, 5 + (extraTiles - 1) * 1.25);
  const rate = upkeepRatePercent / 100;
  const totalValue = owned.reduce((acc, t) => acc + t.price, 0);
  return {
    ownedCount,
    upkeepRatePercent: Math.round(upkeepRatePercent * 100) / 100,
    monthlyUpkeep: Math.round(totalValue * rate),
  };
}
