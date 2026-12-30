// === [MODULE: Network Geometry] ===
// 道路グラフ管理・ノード分割・一方通行逆走禁止・6種描画モード（Grid/Replace含む）・ラウンドアバウト・永続化

import {
  dist2D,
  evalCubic,
  evalCubicLength2D,
  evalCubicTangent2D,
  lineToCubic,
  quadraticToCubic,
  splitCubicAt,
} from './bezier';
import {
  CELL_SIZE,
  computeRoadSegmentCost,
  DEFAULT_UPGRADES,
  getAllUnlockedAfterFirstRoad,
  getInitialUnlockedRoadIds,
  getRoadSpec,
} from './progression';
import {
  getInitialBuildings,
  exportTerrainDeltas,
  importTerrainDeltas,
  resetTerrainDeltas,
  sampleTerrainHeight,
  WATER_LEVEL,
} from './terrain';
import {
  advanceVegetationGrowth,
  createPedestrianPath,
  placeSurfacePatch,
  placeVegetation,
} from './pedestrianAndSurface';
import {
  applyZoneBrush,
  computeMilestoneLevel,
  createSpecializedArea,
  getZoneSpec,
  packLotsAndGrowBuildings,
  rebuildZoneCellsFromGraph,
} from './zoning';
import {
  DEFAULT_SERVICE_BUDGETS,
  evaluateUtilityAndServiceNetworks,
  getServiceSpec,
} from './cityServices';
import {
  computeEconomy2Ledger,
  computeMaxLoanCap,
  DEFAULT_TAX_RATES,
  DEFAULT_UTILITY_FEES,
} from './economy2';
import {
  canUnlockDevNode,
  DEV_TREE_NODES,
  generateMapTiles,
  getMilestoneSpec,
} from './progressionTree';
import {
  PARKING_PRESETS,
  stepTrafficSimulation,
  triggerAccidentOnSegment,
} from './trafficAi';
import {
  computeCityWarnings,
  computeRciDemand,
  computeWeatherState,
  createDisaster,
  createInitialChirper,
  generateSeedCitizens,
  stepDisasters,
} from './climateDisasters';
import {
  resolveInfoviewMutualExclusion,
} from './infoviews';
import {
  ActiveDisaster,
  BuildingLot,
  ChirperMessage,
  CitySaveData,
  CityWarning,
  ClimateType,
  DisasterType,
  DistrictPolicies,
  DistrictZone,
  EconomyLedger,
  ElevationMode,
  EventJournalEntry,
  FollowedCitizen,
  InfoviewId,
  LandmarkPlacement,
  MapTile,
  NotificationItem,
  ParkingFacilityType,
  ParkingLot,
  PedestrianBridgeStyle,
  PedestrianPathSegment,
  PowerLineEdge,
  RciDemand,
  ReplaceAlignment,
  RoadNode,
  RoadSegment,
  RoadUpgrades,
  RoundaboutDecoration,
  RoundaboutNode,
  RoundaboutSize,
  Season,
  SegmentTrafficStats,
  ServiceBudgets,
  ServiceBuildingInstance,
  SpecializedArea,
  SurfacePatch,
  SurfaceType,
  TaxRates,
  TrafficAccident,
  TrafficViewMode,
  UtilityFees,
  UtilityNetworkReport,
  Vec2,
  Vec3,
  VegetationItem,
  VegetationPlacementMode,
  VegetationSpecies,
  VehicleAgent,
  WeatherState,
  ZoneBrushMode,
  ZoneCell,
  ZonedBuilding,
  ZoneSubtypeId,
  ZoneTheme,
} from './types';

export interface RoadDraftSpec {
  typeId: string;
  p0: Vec3;
  p1: Vec3;
  p2: Vec3;
  p3: Vec3;
  startNodeId?: string | null;
  endNodeId?: string | null;
  startSplitSegmentId?: string | null;
  startSplitT?: number | null;
  endSplitSegmentId?: string | null;
  endSplitT?: number | null;
  elevationMode: ElevationMode;
  upgrades: RoadUpgrades;
}

export interface GridPreviewResult {
  segments: Array<{ p0: Vec3; p1: Vec3; p2: Vec3; p3: Vec3 }>;
  cols: number;
  rows: number;
  blockWidth: number;
  blockDepth: number;
  totalLengthMeters: number;
  estimatedCost: number;
}

export class RoadNetworkGraph {
  public nodes = new Map<string, RoadNode>();
  public segments = new Map<string, RoadSegment>();
  public roundabouts = new Map<string, RoundaboutNode>();
  public buildings: BuildingLot[] = getInitialBuildings();

  public treasury = 500_000;
  public xp = 0;
  public firstRoadBuilt = false;
  public unlockedRoadIds = new Set<string>(getInitialUnlockedRoadIds());

  public timeOfDay = 10.5; // 10:30 AM 初期太陽光
  public season: Season = 'spring';
  public climate: ClimateType = 'temperate';

  // Phase 3 状態
  public zoneTheme: ZoneTheme = 'na';
  public soilReserve = 12_000;
  public landValueBoost = 0;
  public zoneCells: ZoneCell[] = [];
  public zonedBuildings: ZonedBuilding[] = [];
  public specializedAreas: SpecializedArea[] = [];
  public vegetation: VegetationItem[] = [];
  public pedestrianPaths: PedestrianPathSegment[] = [];
  public surfaces: SurfacePatch[] = [];

  // Phase 4 状態
  public vehicles: VehicleAgent[] = [];
  public accidents: TrafficAccident[] = [];
  public trafficStats = new Map<string, SegmentTrafficStats>();
  public trafficViewMode: TrafficViewMode = 'none';
  public overallFlowPercent = 100;

  public services: ServiceBuildingInstance[] = [];
  public powerLines: PowerLineEdge[] = [];
  public parkingLots: ParkingLot[] = [];
  public districts: DistrictZone[] = [];
  public mapTiles: MapTile[] = generateMapTiles();

  public devPointsAvailable = 0;
  public devPointsSpent = 0;
  public unlockedDevTreeIds = new Set<string>();
  public claimedMilestones = new Set<number>();
  public loanBalance = 0;

  public taxRates: TaxRates = {
    residentialByEdu: { ...DEFAULT_TAX_RATES.residentialByEdu },
    commercial: DEFAULT_TAX_RATES.commercial,
    industrial: DEFAULT_TAX_RATES.industrial,
    office: DEFAULT_TAX_RATES.office,
  };
  public serviceBudgets: ServiceBudgets = { ...DEFAULT_SERVICE_BUDGETS };
  public utilityFees: UtilityFees = { ...DEFAULT_UTILITY_FEES };
  public serviceImportEnabled = false;
  public streetParkingFeeDefault = 0;
  public batteryStoredMwh = 0;
  public lastMilestoneAnnouncement: string | null = null;
  private economyMonthAccum = 0;

  public utilityReport: UtilityNetworkReport = evaluateUtilityAndServiceNetworks({
    services: [],
    powerLines: [],
    segments: new Map(),
    zonedBuildings: [],
    districts: [],
    budgets: { ...DEFAULT_SERVICE_BUDGETS },
    populationTotal: 0,
    serviceImportEnabled: false,
    isOvercastWeather: false,
    previousBatteryMwh: 0,
  });

  public economyLedger: EconomyLedger = computeEconomy2Ledger({
    zonedBuildings: [],
    specializedAreas: [],
    services: [],
    parkingLots: [],
    districts: [],
    mapTiles: this.mapTiles,
    taxRates: this.taxRates,
    serviceBudgets: this.serviceBudgets,
    utilityFees: this.utilityFees,
    utilityReport: this.utilityReport,
    serviceImportEnabled: false,
    loanBalance: 0,
    populationTotal: 0,
    isOvercastWeather: false,
  });

  // Phase 5 状態（33インフォビュー・気候/南半球・災害・Chirper・Event Journal・市民・RCI・警告）
  public simDay = 1;
  public simMonth = 4;
  public simYear = 2026;
  public southernHemisphere = false;
  public weatherOverride: 'auto' | 'clear' | 'overcast' = 'auto';
  public activeInfoviewId: InfoviewId = 'none';
  public showWindArrows = false;
  public showWaterFlowArrows = false;
  public landmarks: LandmarkPlacement[] = [];
  public disasters: ActiveDisaster[] = [];
  public totalDisasterRepairPaid = 0;
  public weather: WeatherState = computeWeatherState({
    rawSeason: 'spring',
    climate: 'temperate',
    timeOfDay: 10.5,
    southernHemisphere: false,
    override: 'auto',
  });
  public rciDemand: RciDemand = {
    resLow: 68,
    resMedium: 52,
    resHigh: 32,
    commercial: 46,
    industrial: 58,
    office: 26,
  };
  public cityWarnings: CityWarning[] = [];
  public chirper: ChirperMessage[] = createInitialChirper('2026/04/01');
  public notifications: NotificationItem[] = [
    {
      id: 'notif_init',
      level: 'info',
      titleJa: '都市開発を開始',
      detailJa: '2車線道路を1本建設すると全ての道路階層が解放されます。',
      dateLabel: '2026/04/01',
    },
  ];
  public eventJournal: EventJournalEntry[] = [
    {
      id: 'ev_init',
      kind: 'construction',
      titleJa: '新都市憲章を制定',
      detailJa: 'Economy 2.0（無条件補助金なし・9タイル無料維持費）で市政を開始しました。',
      dateLabel: '2026/04/01',
    },
  ];
  public followedCitizens: FollowedCitizen[] = generateSeedCitizens();
  private dayAccum = 0;

  private idSeq = 1;

  public nextId(prefix: string): string {
    return `${prefix}_${this.idSeq++}_${Math.random().toString(36).slice(2, 6)}`;
  }

  /**
   * 高度モードに応じた目標路面高さYの算出
   */
  public computePointElevation(
    xz: Vec2,
    elevationMode: ElevationMode,
    elevationOffset: number
  ): number {
    const groundY = sampleTerrainHeight(xz.x, xz.z);
    if (elevationMode === 'ground') {
      return Math.max(WATER_LEVEL + 0.6, groundY + 0.1);
    }
    if (elevationMode === 'elevated') {
      return Math.max(WATER_LEVEL + 6.0, groundY + Math.max(7.5, elevationOffset));
    }
    if (elevationMode === 'tunnel') {
      return groundY - Math.max(8.0, Math.abs(elevationOffset) || 9.0);
    }
    if (elevationMode === 'cutAndFill') {
      return groundY + elevationOffset;
    }
    if (elevationMode === 'quay') {
      return Math.max(WATER_LEVEL + 2.4, groundY + 0.25);
    }
    return groundY + elevationOffset;
  }

  /**
   * 既存ノードの検索または新規作成
   */
  private getOrCreateNode(
    pos: Vec3,
    elevationMode: ElevationMode,
    explicitNodeId?: string | null
  ): RoadNode {
    if (explicitNodeId && this.nodes.has(explicitNodeId)) {
      return this.nodes.get(explicitNodeId)!;
    }
    for (const n of this.nodes.values()) {
      if (
        Math.hypot(n.position.x - pos.x, n.position.z - pos.z) < 2.2 &&
        Math.abs(n.position.y - pos.y) < 3.5
      ) {
        return n;
      }
    }
    const node: RoadNode = {
      id: this.nextId('node'),
      position: { ...pos },
      elevationMode,
    };
    this.nodes.set(node.id, node);
    return node;
  }

  /**
   * 既存セグメント上の途中点 (t) でセグメントを2分割して交差点ノードを生成
   */
  public splitSegmentAt(segmentId: string, t: number): RoadNode | null {
    const seg = this.segments.get(segmentId);
    if (!seg) return null;
    const clampedT = Math.min(0.95, Math.max(0.05, t));
    const { left, right } = splitCubicAt(seg.p0, seg.p1, seg.p2, seg.p3, clampedT);

    const midNode: RoadNode = {
      id: this.nextId('node'),
      position: { ...left[3] },
      elevationMode: seg.elevationMode,
    };
    this.nodes.set(midNode.id, midNode);

    const segA: RoadSegment = {
      ...seg,
      id: this.nextId('seg'),
      startNodeId: seg.startNodeId,
      endNodeId: midNode.id,
      p0: left[0],
      p1: left[1],
      p2: left[2],
      p3: left[3],
      lengthMeters: evalCubicLength2D(left[0], left[1], left[2], left[3]),
      upgrades: { ...seg.upgrades },
    };
    const segB: RoadSegment = {
      ...seg,
      id: this.nextId('seg'),
      startNodeId: midNode.id,
      endNodeId: seg.endNodeId,
      p0: right[0],
      p1: right[1],
      p2: right[2],
      p3: right[3],
      lengthMeters: evalCubicLength2D(right[0], right[1], right[2], right[3]),
      upgrades: { ...seg.upgrades },
    };

    this.segments.delete(segmentId);
    this.segments.set(segA.id, segA);
    this.segments.set(segB.id, segB);
    return midNode;
  }

  /**
   * セグメント建設（最初の道路建設で他道路種別アンロック）
   */
  public addSegment(draft: RoadDraftSpec): {
    segment: RoadSegment | null;
    cost: number;
    unlockedNewRoads: boolean;
    error?: string;
  } {
    if (!this.unlockedRoadIds.has(draft.typeId)) {
      return { segment: null, cost: 0, unlockedNewRoads: false, error: 'この道路種別は未解放です' };
    }

    const len = evalCubicLength2D(draft.p0, draft.p1, draft.p2, draft.p3);
    if (len < 4) {
      return { segment: null, cost: 0, unlockedNewRoads: false, error: '道路長が短すぎます（最小4m）' };
    }

    const cost = computeRoadSegmentCost(draft.typeId, len, draft.elevationMode, draft.upgrades);
    if (this.treasury < cost) {
      return { segment: null, cost, unlockedNewRoads: false, error: '資金不足です' };
    }

    let startNodeId = draft.startNodeId ?? null;
    if (!startNodeId && draft.startSplitSegmentId && draft.startSplitT != null) {
      const splitNode = this.splitSegmentAt(draft.startSplitSegmentId, draft.startSplitT);
      if (splitNode) startNodeId = splitNode.id;
    }

    let endNodeId = draft.endNodeId ?? null;
    if (!endNodeId && draft.endSplitSegmentId && draft.endSplitT != null) {
      const splitNode = this.splitSegmentAt(draft.endSplitSegmentId, draft.endSplitT);
      if (splitNode) endNodeId = splitNode.id;
    }

    const startNode = this.getOrCreateNode(draft.p0, draft.elevationMode, startNodeId);
    const endNode = this.getOrCreateNode(draft.p3, draft.elevationMode, endNodeId);
    if (startNode.id === endNode.id) {
      return { segment: null, cost: 0, unlockedNewRoads: false, error: '始点と終点が同一ノードです' };
    }

    const segment: RoadSegment = {
      id: this.nextId('seg'),
      typeId: draft.typeId,
      startNodeId: startNode.id,
      endNodeId: endNode.id,
      p0: { ...startNode.position },
      p1: { ...draft.p1 },
      p2: { ...draft.p2 },
      p3: { ...endNode.position },
      elevationMode: draft.elevationMode,
      upgrades: { ...draft.upgrades },
      lengthMeters: len,
      createdAt: Date.now(),
    };

    this.segments.set(segment.id, segment);
    this.treasury -= cost;
    this.xp += Math.round(len * 0.5);

    let unlockedNewRoads = false;
    if (!this.firstRoadBuilt) {
      this.firstRoadBuilt = true;
      for (const id of getAllUnlockedAfterFirstRoad()) {
        this.unlockedRoadIds.add(id);
      }
      unlockedNewRoads = true;
    }

    this.syncZoningFromRoads();
    return { segment, cost, unlockedNewRoads };
  }

  /**
   * 描画モード別ベジェ制御点構築ヘルパー
   */
  public static buildCubicFromClicks(
    mode: 'straight' | 'simpleCurve' | 'complexCurve' | 'continuous',
    points: Vec3[]
  ): [Vec3, Vec3, Vec3, Vec3] | null {
    if (mode === 'straight' || mode === 'continuous') {
      if (points.length === 2) return lineToCubic(points[0], points[1]);
      if (points.length === 3) return quadraticToCubic(points[0], points[1], points[2]);
      return null;
    }
    if (mode === 'simpleCurve') {
      if (points.length < 3) return null;
      return quadraticToCubic(points[0], points[1], points[2]);
    }
    if (mode === 'complexCurve') {
      if (points.length < 4) return null;
      return [{ ...points[0] }, { ...points[1] }, { ...points[2] }, { ...points[3] }];
    }
    return null;
  }

  /**
   * Grid（グリッド）モード: 1・2クリック目で幅辺(A->B)、3クリック目で奥行方向(C)を指定し一括生成
   */
  public buildGridPreview(
    pA: Vec2,
    pB: Vec2,
    pC: Vec2,
    typeId: string,
    elevationMode: ElevationMode,
    elevationOffset: number,
    upgrades: RoadUpgrades,
    blockDepthMeters = 56 // 例: 道路16m + 2×20m/24m相当、8m倍数
  ): GridPreviewResult {
    const dx = pB.x - pA.x;
    const dz = pB.z - pA.z;
    const baseLen = Math.hypot(dx, dz);
    if (baseLen < 16) {
      return {
        segments: [],
        cols: 0,
        rows: 0,
        blockWidth: 0,
        blockDepth: 0,
        totalLengthMeters: 0,
        estimatedCost: 0,
      };
    }

    const ux = dx / baseLen;
    const uz = dz / baseLen;
    // 厳密直交法線
    const nx = -uz;
    const nz = ux;

    const rawDepth = (pC.x - pB.x) * nx + (pC.z - pB.z) * nz;
    const depthSign = rawDepth >= 0 ? 1 : -1;
    const absDepth = Math.abs(rawDepth);

    const spec = getRoadSpec(typeId);
    const cellBlock = Math.max(40, Math.round((spec.widthMeters + 6 * CELL_SIZE) / CELL_SIZE) * CELL_SIZE);
    const blockW = cellBlock;
    const blockD = Math.max(40, Math.round(blockDepthMeters / CELL_SIZE) * CELL_SIZE);

    const cols = Math.max(1, Math.min(8, Math.round(baseLen / blockW)));
    const rows = Math.max(1, Math.min(8, Math.round(absDepth / blockD)));

    const totalW = cols * blockW;
    const totalD = rows * blockD;

    const gridPoints: Vec3[][] = [];
    for (let r = 0; r <= rows; r++) {
      const rowPts: Vec3[] = [];
      for (let c = 0; c <= cols; c++) {
        const wx = pA.x + ux * (c * blockW) + nx * depthSign * (r * blockD);
        const wz = pA.z + uz * (c * blockW) + nz * depthSign * (r * blockD);
        const wy = this.computePointElevation({ x: wx, z: wz }, elevationMode, elevationOffset);
        rowPts.push({ x: wx, y: wy, z: wz });
      }
      gridPoints.push(rowPts);
    }

    const segments: Array<{ p0: Vec3; p1: Vec3; p2: Vec3; p3: Vec3 }> = [];
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c < cols; c++) {
        const [c0, c1, c2, c3] = lineToCubic(gridPoints[r][c], gridPoints[r][c + 1]);
        segments.push({ p0: c0, p1: c1, p2: c2, p3: c3 });
      }
    }
    for (let c = 0; c <= cols; c++) {
      for (let r = 0; r < rows; r++) {
        const [c0, c1, c2, c3] = lineToCubic(gridPoints[r][c], gridPoints[r + 1][c]);
        segments.push({ p0: c0, p1: c1, p2: c2, p3: c3 });
      }
    }

    const totalLengthMeters = (rows + 1) * totalW + (cols + 1) * totalD;
    const estimatedCost = computeRoadSegmentCost(typeId, totalLengthMeters, elevationMode, upgrades);

    return {
      segments,
      cols,
      rows,
      blockWidth: blockW,
      blockDepth: blockD,
      totalLengthMeters,
      estimatedCost,
    };
  }

  public commitGrid(
    pA: Vec2,
    pB: Vec2,
    pC: Vec2,
    typeId: string,
    elevationMode: ElevationMode,
    elevationOffset: number,
    upgrades: RoadUpgrades
  ): { createdCount: number; totalCost: number; error?: string } {
    const preview = this.buildGridPreview(pA, pB, pC, typeId, elevationMode, elevationOffset, upgrades);
    if (preview.segments.length === 0) {
      return { createdCount: 0, totalCost: 0, error: 'グリッドサイズが小さすぎます' };
    }
    if (this.treasury < preview.estimatedCost) {
      return { createdCount: 0, totalCost: preview.estimatedCost, error: '資金不足です' };
    }

    let createdCount = 0;
    let totalCost = 0;
    for (const s of preview.segments) {
      const res = this.addSegment({
        typeId,
        p0: s.p0,
        p1: s.p1,
        p2: s.p2,
        p3: s.p3,
        elevationMode,
        upgrades,
      });
      if (res.segment) {
        createdCount++;
        totalCost += res.cost;
      }
    }
    return { createdCount, totalCost };
  }

  /**
   * Replace（置換・アップグレード）モード
   * 幅が異なる場合は左・中央・右の拡張方向オフセットを行い、片側ゾーニングを維持可能にする
   */
  public replaceSegment(
    segmentId: string,
    newTypeId: string,
    newUpgrades: RoadUpgrades,
    alignment: ReplaceAlignment
  ): { ok: boolean; error?: string; costDelta: number } {
    const seg = this.segments.get(segmentId);
    if (!seg) return { ok: false, error: '対象道路が見つかりません', costDelta: 0 };
    if (!this.unlockedRoadIds.has(newTypeId)) {
      return { ok: false, error: '置換先の道路種別が未解放です', costDelta: 0 };
    }

    const oldSpec = getRoadSpec(seg.typeId);
    const newSpec = getRoadSpec(newTypeId);

    if (!oldSpec.replaceAllowed || !newSpec.replaceAllowed) {
      if (seg.typeId !== newTypeId) {
        return {
          ok: false,
          error: '高速道路・路地はReplaceツールによる他種道路への置換対象外です',
          costDelta: 0,
        };
      }
    }

    const widthDiff = newSpec.widthMeters - oldSpec.widthMeters;
    if (Math.abs(widthDiff) > 0.01 && alignment !== 'center') {
      // 左基準なら右へ(+shift)、右基準なら左へ(-shift) 中心線を移動して片側端を固定
      const shiftSign = alignment === 'left' ? 1 : -1;
      const shift = shiftSign * (widthDiff * 0.5);

      const shiftPt = (pt: Vec3, t: number): Vec3 => {
        const tan = evalCubicTangent2D(seg.p0, seg.p1, seg.p2, seg.p3, t);
        const right = { x: -tan.z, z: tan.x };
        return { x: pt.x + right.x * shift, y: pt.y, z: pt.z + right.z * shift };
      };

      seg.p0 = shiftPt(seg.p0, 0);
      seg.p1 = shiftPt(seg.p1, 0.33);
      seg.p2 = shiftPt(seg.p2, 0.67);
      seg.p3 = shiftPt(seg.p3, 1);

      const sNode = this.nodes.get(seg.startNodeId);
      const eNode = this.nodes.get(seg.endNodeId);
      if (sNode && this.getNodeDegree(sNode.id) === 1) sNode.position = { ...seg.p0 };
      if (eNode && this.getNodeDegree(eNode.id) === 1) eNode.position = { ...seg.p3 };
    }

    const oldCost = computeRoadSegmentCost(seg.typeId, seg.lengthMeters, seg.elevationMode, seg.upgrades);
    const newCost = computeRoadSegmentCost(newTypeId, seg.lengthMeters, seg.elevationMode, newUpgrades);
    const costDelta = Math.max(25, Math.round(Math.abs(newCost - oldCost) + 40));

    if (this.treasury < costDelta) {
      return { ok: false, error: '資金不足です', costDelta };
    }

    seg.typeId = newTypeId;
    seg.upgrades = { ...newUpgrades };
    this.treasury -= costDelta;
    this.syncZoningFromRoads();
    return { ok: true, costDelta };
  }

  /**
   * 一方通行逆走禁止ルール（緊急車両・配送トラックも逆走不可）
   */
  public static canTraverseSegment(
    segment: RoadSegment,
    fromNodeId: string,
    _isEmergencyOrDelivery = false
  ): boolean {
    const spec = getRoadSpec(segment.typeId);
    if (!spec.oneWay) {
      return fromNodeId === segment.startNodeId || fromNodeId === segment.endNodeId;
    }
    // 一方通行は描画方向 (startNodeId -> endNodeId) のみ許可
    return fromNodeId === segment.startNodeId;
  }

  public getNodeDegree(nodeId: string): number {
    let count = 0;
    for (const seg of this.segments.values()) {
      if (seg.startNodeId === nodeId || seg.endNodeId === nodeId) count++;
    }
    return count;
  }

  public getConnectedSegments(nodeId: string): RoadSegment[] {
    const out: RoadSegment[] = [];
    for (const seg of this.segments.values()) {
      if (seg.startNodeId === nodeId || seg.endNodeId === nodeId) out.push(seg);
    }
    return out;
  }

  /**
   * ラウンドアバウト設置：既存ノードにワンクリック配置、流入道路の最大車線数に自動適応
   */
  public placeRoundabout(
    nodeId: string,
    size: RoundaboutSize,
    decoration: RoundaboutDecoration
  ): { roundabout: RoundaboutNode | null; cost: number; error?: string } {
    const node = this.nodes.get(nodeId);
    if (!node) return { roundabout: null, cost: 0, error: '対象交差点ノードが見つかりません' };

    const connected = this.getConnectedSegments(nodeId);
    if (connected.length < 2) {
      return { roundabout: null, cost: 0, error: '2本以上の道路が接続された交差点に設置できます' };
    }

    // 流入道路に応じた車線数自動適応
    let maxDirLanes = 1;
    for (const seg of connected) {
      const spec = getRoadSpec(seg.typeId);
      const dirLanes = Math.max(spec.lanesForward, spec.lanesBackward);
      if (dirLanes > maxDirLanes) maxDirLanes = dirLanes;
    }
    const ringLanes = Math.min(4, Math.max(1, maxDirLanes));

    const radiusMap: Record<RoundaboutSize, number> = {
      small: 12,
      medium: 17,
      large: 23,
    };
    // 小径ほど減速が大きい
    const speedMap: Record<RoundaboutSize, number> = {
      small: 25,
      medium: 35,
      large: 45,
    };

    const radius = radiusMap[size];
    const cost = size === 'small' ? 950 : size === 'medium' ? 1450 : 2100;
    if (this.treasury < cost && !node.roundaboutId) {
      return { roundabout: null, cost, error: '資金不足です' };
    }

    if (node.roundaboutId && this.roundabouts.has(node.roundaboutId)) {
      const existing = this.roundabouts.get(node.roundaboutId)!;
      existing.size = size;
      existing.radius = radius;
      existing.decoration = decoration;
      existing.ringLanes = ringLanes;
      existing.speedLimitKmh = speedMap[size];
      return { roundabout: existing, cost: 0 };
    }

    const rb: RoundaboutNode = {
      id: this.nextId('rb'),
      nodeId: node.id,
      center: { ...node.position },
      radius,
      ringLanes,
      decoration,
      size,
      speedLimitKmh: speedMap[size],
    };
    node.roundaboutId = rb.id;
    this.roundabouts.set(rb.id, rb);
    this.treasury -= cost;
    return { roundabout: rb, cost };
  }

  /**
   * ブルドーザー撤去（セグメント／ラウンドアバウト／孤立ノードのクリーンアップ）
   */
  public bulldozeSegment(segmentId: string): number {
    const seg = this.segments.get(segmentId);
    if (!seg) return 0;
    this.segments.delete(segmentId);

    for (const nid of [seg.startNodeId, seg.endNodeId]) {
      const deg = this.getNodeDegree(nid);
      if (deg === 0) {
        const n = this.nodes.get(nid);
        if (n?.roundaboutId) this.roundabouts.delete(n.roundaboutId);
        this.nodes.delete(nid);
      } else if (deg < 2) {
        const n = this.nodes.get(nid);
        if (n?.roundaboutId) {
          this.roundabouts.delete(n.roundaboutId);
          n.roundaboutId = undefined;
        }
      }
    }

    // 解体返金率は抑制（Economy 2.0仕様準拠：約25%）
    const refund = Math.round(
      computeRoadSegmentCost(seg.typeId, seg.lengthMeters, seg.elevationMode, seg.upgrades) * 0.25
    );
    this.treasury += refund;
    this.syncZoningFromRoads();
    return refund;
  }

  public bulldozeRoundabout(roundaboutId: string): number {
    const rb = this.roundabouts.get(roundaboutId);
    if (!rb) return 0;
    const node = this.nodes.get(rb.nodeId);
    if (node) node.roundaboutId = undefined;
    this.roundabouts.delete(roundaboutId);
    const refund = 300;
    this.treasury += refund;
    return refund;
  }

  // === [MODULE: Phase 3 Graph Sync & Builders] ===

  public get milestoneLevel(): number {
    return computeMilestoneLevel(this.xp);
  }

  public syncZoningFromRoads(): void {
    this.zoneCells = rebuildZoneCellsFromGraph(
      this.segments,
      this.zoneCells,
      this.zoneTheme
    );
    this.zonedBuildings = packLotsAndGrowBuildings(
      this.zoneCells,
      this.zonedBuildings,
      this.segments,
      this.landValueBoost,
      0
    );
  }

  public paintZone(
    mode: ZoneBrushMode,
    subtype: ZoneSubtypeId,
    theme: ZoneTheme,
    params: {
      cursor?: Vec2;
      brushRadius?: number;
      marqueeMin?: Vec2;
      marqueeMax?: Vec2;
    }
  ): { changedCount: number; spawnedCount: number } {
    this.zoneTheme = theme;
    const { changedCount } = applyZoneBrush(this.zoneCells, mode, subtype, theme, params);
    if (changedCount > 0) {
      this.xp += Math.min(40, changedCount * 2);
      this.zonedBuildings = packLotsAndGrowBuildings(
        this.zoneCells,
        this.zonedBuildings,
        this.segments,
        this.landValueBoost,
        0
      );
      this.claimNewlyReachedMilestones();
      this.refreshUtilityAndEconomy(false);
    }
    return { changedCount, spawnedCount: this.zonedBuildings.length };
  }

  public tickPhase3Simulation(simTicks: number): boolean {
    let changed = false;
    if (this.zonedBuildings.length > 0 && simTicks > 0) {
      const prevSum = this.zonedBuildings.reduce((acc, b) => acc + b.level + b.cols * 10, 0);
      this.zonedBuildings = packLotsAndGrowBuildings(
        this.zoneCells,
        this.zonedBuildings,
        this.segments,
        this.landValueBoost,
        simTicks
      );
      const nextSum = this.zonedBuildings.reduce((acc, b) => acc + b.level + b.cols * 10, 0);
      if (prevSum !== nextSum) {
        this.xp += 18;
        changed = true;
      }
    }
    if (advanceVegetationGrowth(this.vegetation, simTicks * 0.04)) {
      changed = true;
    }
    if (changed) {
      this.claimNewlyReachedMilestones();
      this.refreshUtilityAndEconomy(false);
    }
    return changed;
  }

  public addSpecializedArea(
    subtype: SpecializedArea['subtype'],
    center: Vec2,
    radius = 40
  ): { area: SpecializedArea | null; cost: number; error?: string } {
    const spec = getZoneSpec(subtype);
    if (spec && this.milestoneLevel < spec.unlockMilestone) {
      return {
        area: null,
        cost: 0,
        error: `Milestone Lv${spec.unlockMilestone}到達で解放されます`,
      };
    }
    const cost = Math.round(radius * 28);
    if (this.treasury < cost) {
      return { area: null, cost, error: '資金不足です' };
    }
    const area = createSpecializedArea(subtype, center, radius);
    this.specializedAreas.push(area);
    this.treasury -= cost;
    this.xp += 35;
    return { area, cost };
  }

  public addVegetation(
    center: Vec2,
    species: VegetationSpecies,
    mode: VegetationPlacementMode,
    brushRadiusMeters: number
  ): { count: number; totalCost: number; error?: string } {
    const res = placeVegetation(
      this.vegetation,
      center,
      species,
      this.zoneTheme,
      mode,
      brushRadiusMeters,
      this.treasury
    );
    if (res.added.length > 0) {
      this.vegetation.push(...res.added);
      this.treasury -= res.totalCost;
      this.xp += res.added.length * 2;
    }
    return { count: res.added.length, totalCost: res.totalCost, error: res.error };
  }

  public addPedestrianPath(
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    p3: Vec3,
    elevationMode: ElevationMode,
    bridgeStyle: PedestrianBridgeStyle
  ): { path: PedestrianPathSegment | null; cost: number; error?: string } {
    const res = createPedestrianPath(
      p0,
      p1,
      p2,
      p3,
      elevationMode,
      bridgeStyle,
      this.treasury
    );
    if (res.path) {
      this.pedestrianPaths.push(res.path);
      this.treasury -= res.cost;
      this.xp += Math.round(res.path.lengthMeters * 0.25);
    }
    return res;
  }

  public addSurfacePatch(
    center: Vec2,
    type: SurfaceType,
    radius: number
  ): { patch: SurfacePatch | null; cost: number; error?: string } {
    const res = placeSurfacePatch(this.surfaces, center, type, radius, this.treasury);
    if (res.patch) {
      this.surfaces.push(res.patch);
      this.treasury -= res.cost;
    }
    return res;
  }

  public bulldozePhase3At(pos: Vec2): { kind: string; refund: number } | null {
    // 1. 建物撤去（該当セルのゾーニング解除＆建物削除）
    for (let i = this.zonedBuildings.length - 1; i >= 0; i--) {
      const b = this.zonedBuildings[i];
      const maxR = Math.max(b.cols, b.rows) * 4.4;
      if (dist2D(pos, b.center) <= maxR) {
        for (const c of this.zoneCells) {
          if (c.occupiedLotId === b.id) {
            c.zoneType = null;
            c.occupiedLotId = null;
          }
        }
        this.zonedBuildings.splice(i, 1);
        return { kind: '区画建物', refund: 40 };
      }
    }
    // 2. 歩道撤去
    for (let i = this.pedestrianPaths.length - 1; i >= 0; i--) {
      const p = this.pedestrianPaths[i];
      for (let s = 0; s <= 10; s++) {
        const pt = evalCubic(p.p0, p.p1, p.p2, p.p3, s / 10);
        if (dist2D(pos, pt) < 7) {
          const refund = Math.round(p.lengthMeters * 2);
          this.pedestrianPaths.splice(i, 1);
          this.treasury += refund;
          return { kind: '歩道', refund };
        }
      }
    }
    // 3. 特化産業エリア撤去
    for (let i = this.specializedAreas.length - 1; i >= 0; i--) {
      const a = this.specializedAreas[i];
      if (dist2D(pos, a.center) <= a.radius * 0.65) {
        this.specializedAreas.splice(i, 1);
        this.treasury += 120;
        return { kind: '特化産業エリア', refund: 120 };
      }
    }
    // 4. 植生撤去
    for (let i = this.vegetation.length - 1; i >= 0; i--) {
      if (dist2D(pos, this.vegetation[i]) < 6) {
        this.vegetation.splice(i, 1);
        this.treasury += 2;
        return { kind: '植生', refund: 2 };
      }
    }
    // 5. サーフェス撤去
    for (let i = this.surfaces.length - 1; i >= 0; i--) {
      if (dist2D(pos, this.surfaces[i].center) <= this.surfaces[i].radius) {
        this.surfaces.splice(i, 1);
        return { kind: 'サーフェス', refund: 5 };
      }
    }
    return null;
  }

  // === [MODULE: Phase 4 Simulation, Services, Economy 2.0 & Progression] ===

  public getPopulationTotal(): number {
    return this.zonedBuildings.reduce((acc, b) => acc + b.households * 2, 0);
  }

  public getTilePermitsTotal(): number {
    const lv = this.milestoneLevel;
    const sp = getMilestoneSpec(lv);
    return 4 + (sp?.tilePermitsCumulative ?? 0);
  }

  public claimNewlyReachedMilestones(): string[] {
    const lv = this.milestoneLevel;
    const announced: string[] = [];
    for (let m = 1; m <= lv; m++) {
      if (!this.claimedMilestones.has(m)) {
        this.claimedMilestones.add(m);
        const spec = getMilestoneSpec(m);
        if (spec) {
          this.treasury += spec.cashReward;
          this.devPointsAvailable += spec.devPointsAdd;
          const msg = `${spec.nameJa} 達成！ +₡${spec.cashReward.toLocaleString()} / +${spec.devPointsAdd}開発pt`;
          this.lastMilestoneAnnouncement = msg;
          announced.push(msg);
          this.pushNotification('milestone', spec.nameJa, msg);
          this.pushJournal('milestone', `${spec.nameJa} 達成`, msg);
          this.pushChirper('都市ニュース', '@city_news', 'positive', `${spec.nameJa} に到達しました！街の発展を祝っています。`);
        }
      }
    }
    return announced;
  }

  public unlockDevTreeNode(nodeId: string): { ok: boolean; error?: string } {
    const check = canUnlockDevNode(nodeId, this.unlockedDevTreeIds, this.devPointsAvailable);
    if (!check.ok) return { ok: false, error: check.reason };
    const node = DEV_TREE_NODES.find((n) => n.id === nodeId);
    if (!node) return { ok: false, error: 'ノードが見つかりません' };
    this.devPointsAvailable -= node.costPoints;
    this.devPointsSpent += node.costPoints;
    this.unlockedDevTreeIds.add(nodeId);
    return { ok: true };
  }

  public purchaseMapTiles(tileIds: string[]): {
    purchased: number;
    totalCost: number;
    error?: string;
  } {
    const ownedCount = this.mapTiles.filter((t) => t.owned).length;
    const permitsTotal = this.getTilePermitsTotal();
    const candidates = this.mapTiles.filter((t) => tileIds.includes(t.id) && !t.owned);
    if (candidates.length === 0) {
      return { purchased: 0, totalCost: 0, error: '購入可能な未所有タイルが選択されていません' };
    }
    if (ownedCount + candidates.length > permitsTotal) {
      return {
        purchased: 0,
        totalCost: 0,
        error: `拡張許可が不足しています（残許可: ${Math.max(0, permitsTotal - ownedCount)}枚）`,
      };
    }
    const totalCost = candidates.reduce((acc, t) => acc + t.price, 0);
    if (this.treasury < totalCost) {
      return { purchased: 0, totalCost, error: `資金不足です（必要: ₡${totalCost.toLocaleString()}）` };
    }
    for (const t of candidates) t.owned = true;
    this.treasury -= totalCost;
    this.xp += candidates.length * 40;
    this.claimNewlyReachedMilestones();
    this.refreshUtilityAndEconomy(false);
    return { purchased: candidates.length, totalCost };
  }

  public addServiceBuilding(
    specId: string,
    position: Vec3,
    rotationY = 0
  ): { instance: ServiceBuildingInstance | null; cost: number; error?: string } {
    const spec = getServiceSpec(specId);
    if (!spec) return { instance: null, cost: 0, error: '不明なサービス施設です' };
    if (this.milestoneLevel < spec.unlockMilestone) {
      return {
        instance: null,
        cost: 0,
        error: `Milestone ${spec.unlockMilestone} 到達で解放されます`,
      };
    }
    if (spec.devTreeNodeId && !this.unlockedDevTreeIds.has(spec.devTreeNodeId)) {
      return {
        instance: null,
        cost: 0,
        error: '開発ツリーで該当ノードのアンロックが必要です',
      };
    }
    if (this.treasury < spec.buildCost) {
      return { instance: null, cost: spec.buildCost, error: '資金不足です' };
    }

    const district = this.districts.find(
      (d) => Math.hypot(position.x - d.center.x, position.z - d.center.z) <= d.radius
    );

    const instance: ServiceBuildingInstance = {
      id: this.nextId('svc'),
      specId: spec.id,
      category: spec.category,
      position: { ...position },
      rotationY,
      districtId: district?.id ?? null,
      restrictedToDistrict: false,
      activeUpgrades: [],
      efficiencyPercent: 100,
      staffingRate: 1.0,
      loadUsed: 0,
      capacityTotal: spec.capacity,
    };

    this.services.push(instance);
    this.treasury -= spec.buildCost;
    this.xp += 55;
    this.claimNewlyReachedMilestones();
    this.refreshUtilityAndEconomy(false);
    return { instance, cost: spec.buildCost };
  }

  public upgradeServiceBuilding(
    serviceId: string,
    upgradeId: string
  ): { ok: boolean; cost: number; error?: string } {
    const inst = this.services.find((s) => s.id === serviceId);
    if (!inst) return { ok: false, cost: 0, error: '施設が見つかりません' };
    const spec = getServiceSpec(inst.specId);
    const up = spec?.upgrades.find((u) => u.id === upgradeId);
    if (!spec || !up) return { ok: false, cost: 0, error: 'アップグレードが存在しません' };
    if (inst.activeUpgrades.includes(upgradeId)) {
      return { ok: false, cost: 0, error: 'すでに増設済みです' };
    }
    if (this.treasury < up.cost) {
      return { ok: false, cost: up.cost, error: '資金不足です' };
    }
    inst.activeUpgrades.push(upgradeId);
    this.treasury -= up.cost;
    this.xp += 25;
    this.claimNewlyReachedMilestones();
    this.refreshUtilityAndEconomy(false);
    return { ok: true, cost: up.cost };
  }

  public addPowerLine(
    p0: Vec3,
    p3: Vec3,
    kind: PowerLineEdge['kind'] = 'high_voltage'
  ): { line: PowerLineEdge | null; cost: number; error?: string } {
    const len = Math.hypot(p3.x - p0.x, p3.z - p0.z);
    if (len < 6) return { line: null, cost: 0, error: '送電線の距離が短すぎます' };
    const cost = Math.round(len * (kind === 'high_voltage' ? 18 : 9));
    if (this.treasury < cost) return { line: null, cost, error: '資金不足です' };
    const line: PowerLineEdge = {
      id: this.nextId('pwr'),
      p0: { ...p0 },
      p3: { ...p3 },
      kind,
      capacityMw: kind === 'high_voltage' ? 220 : 40,
      loadMw: 0,
      bottlenecked: false,
    };
    this.powerLines.push(line);
    this.treasury -= cost;
    this.xp += 12;
    this.claimNewlyReachedMilestones();
    this.refreshUtilityAndEconomy(false);
    return { line, cost };
  }

  public addParkingLot(
    type: ParkingFacilityType,
    center: Vec2,
    rotationY = 0
  ): { lot: ParkingLot | null; cost: number; error?: string } {
    const preset = PARKING_PRESETS.find((p) => p.type === type) ?? PARKING_PRESETS[0];
    if (preset.devTreeNodeId && !this.unlockedDevTreeIds.has(preset.devTreeNodeId)) {
      return {
        lot: null,
        cost: 0,
        error: '開発ツリー「立体・地下駐車場TDM」のアンロックが必要です',
      };
    }
    if (this.treasury < preset.buildCost) {
      return { lot: null, cost: preset.buildCost, error: '資金不足です' };
    }
    const lot: ParkingLot = {
      id: this.nextId('park'),
      type: preset.type,
      nameJa: preset.nameJa,
      center: { ...center },
      rotationY,
      capacity: preset.capacity,
      occupied: 0,
      feePerHour: preset.defaultFee,
      monthlyUpkeep: preset.monthlyUpkeep,
    };
    this.parkingLots.push(lot);
    this.treasury -= preset.buildCost;
    this.xp += 22;
    this.claimNewlyReachedMilestones();
    this.refreshUtilityAndEconomy(false);
    return { lot, cost: preset.buildCost };
  }

  public addDistrict(
    name: string,
    center: Vec2,
    radius = 95
  ): DistrictZone {
    const palette = ['#38bdf8', '#34d399', '#fbbf24', '#c084fc', '#fb7185'];
    const district: DistrictZone = {
      id: this.nextId('dist'),
      name: name || `第${this.districts.length + 1}地区`,
      colorHex: palette[this.districts.length % palette.length],
      center: { ...center },
      radius,
      policies: {
        streetParkingFee: 5,
        recycling: false,
        speedBumps: false,
        heavyTrafficBan: false,
        advancedPollutionControl: false,
        gatedCommunity: false,
        serviceImportEnabled: false,
      },
    };
    this.districts.push(district);
    this.xp += 30;
    this.claimNewlyReachedMilestones();
    this.refreshUtilityAndEconomy(false);
    return district;
  }

  public updateDistrictPolicy(districtId: string, patch: Partial<DistrictPolicies>): void {
    const d = this.districts.find((x) => x.id === districtId);
    if (!d) return;
    d.policies = { ...d.policies, ...patch };
    this.refreshUtilityAndEconomy(false);
  }

  public triggerManualAccident(): TrafficAccident | null {
    const seg = Array.from(this.segments.values())[0];
    if (!seg) return null;
    const acc = triggerAccidentOnSegment(
      seg,
      this.season === 'winter' ? 'snow' : 'speeding',
      this.nextId('acc')
    );
    this.accidents.push(acc);
    const st = this.trafficStats.get(seg.id);
    if (st) st.hasAccident = true;
    return acc;
  }

  public borrowLoan(amount: number): { ok: boolean; error?: string } {
    const cap = computeMaxLoanCap(this.milestoneLevel);
    if (amount <= 0) return { ok: false, error: '融資額が不正です' };
    if (this.loanBalance + amount > cap) {
      return {
        ok: false,
        error: `融資上限（₡${cap.toLocaleString()}）を超えています`,
      };
    }
    this.loanBalance += amount;
    this.treasury += amount;
    this.refreshUtilityAndEconomy(false);
    return { ok: true };
  }

  public repayLoan(amount: number): { ok: boolean; error?: string } {
    const pay = Math.min(amount, this.loanBalance);
    if (pay <= 0) return { ok: false, error: '返済残高がありません' };
    if (this.treasury < pay) return { ok: false, error: '返済資金が不足しています' };
    this.treasury -= pay;
    this.loanBalance -= pay;
    this.refreshUtilityAndEconomy(false);
    return { ok: true };
  }

  public refreshUtilityAndEconomy(isOvercastWeather = false): void {
    const pop = this.getPopulationTotal();
    this.utilityReport = evaluateUtilityAndServiceNetworks({
      services: this.services,
      powerLines: this.powerLines,
      segments: this.segments,
      zonedBuildings: this.zonedBuildings,
      districts: this.districts,
      budgets: this.serviceBudgets,
      populationTotal: pop,
      serviceImportEnabled: this.serviceImportEnabled,
      isOvercastWeather,
      previousBatteryMwh: this.batteryStoredMwh,
    });
    this.batteryStoredMwh = this.utilityReport.powerBatteryStoredMwh;
    this.economyLedger = computeEconomy2Ledger({
      zonedBuildings: this.zonedBuildings,
      specializedAreas: this.specializedAreas,
      services: this.services,
      parkingLots: this.parkingLots,
      districts: this.districts,
      mapTiles: this.mapTiles,
      taxRates: this.taxRates,
      serviceBudgets: this.serviceBudgets,
      utilityFees: this.utilityFees,
      utilityReport: this.utilityReport,
      serviceImportEnabled: this.serviceImportEnabled,
      loanBalance: this.loanBalance,
      populationTotal: pop,
      isOvercastWeather,
    });
  }

  public tickPhase4Simulation(dt: number, isOvercastWeather = false): {
    economyUpdated: boolean;
    milestonesUnlocked: string[];
  } {
    const pop = this.getPopulationTotal();
    const hasPolice = this.services.some((s) => s.category === 'police');
    const hasMedical = this.services.some((s) => s.category === 'medical');
    const hasMaintenance = this.services.some((s) => s.category === 'fire');

    const tRes = stepTrafficSimulation({
      dt,
      nodes: this.nodes,
      segments: this.segments,
      roundabouts: this.roundabouts,
      vehicles: this.vehicles,
      accidents: this.accidents,
      statsMap: this.trafficStats,
      parkingLots: this.parkingLots,
      districts: this.districts,
      season: this.season,
      timeOfDay: this.timeOfDay,
      populationTotal: pop,
      hasPoliceService: hasPolice,
      hasMedicalService: hasMedical,
      hasRoadMaintenance: hasMaintenance,
      streetParkingFeeDefault: this.streetParkingFeeDefault,
      nextId: (p) => this.nextId(p),
    });

    this.vehicles = tRes.vehicles;
    this.accidents = tRes.accidents;
    this.trafficStats = tRes.statsMap;
    this.overallFlowPercent = tRes.overallFlowPercent;

    this.economyMonthAccum += dt;
    let economyUpdated = false;
    if (this.economyMonthAccum >= 6.0) {
      this.economyMonthAccum -= 6.0;
      this.refreshUtilityAndEconomy(isOvercastWeather);
      // 6秒ごとに月次収支の1/4をキャッシュフロー反映（視覚確認しやすく自然なテンポ）
      this.treasury = Math.round(this.treasury + this.economyLedger.netBalance * 0.25);
      if (this.zonedBuildings.length > 0) {
        this.xp += Math.min(25, Math.max(4, Math.floor(pop * 0.15)));
      }
      economyUpdated = true;
    }

    const milestonesUnlocked = this.claimNewlyReachedMilestones();
    return { economyUpdated, milestonesUnlocked };
  }

  public bulldozePhase4At(pos: Vec2): { kind: string; refund: number } | null {
    for (let i = this.services.length - 1; i >= 0; i--) {
      const s = this.services[i];
      if (dist2D(pos, s.position) < 16) {
        const spec = getServiceSpec(s.specId);
        const refund = Math.round((spec?.buildCost ?? 1000) * 0.25);
        this.services.splice(i, 1);
        this.treasury += refund;
        this.refreshUtilityAndEconomy(false);
        return { kind: spec?.nameJa ?? 'サービス施設', refund };
      }
    }
    for (let i = this.parkingLots.length - 1; i >= 0; i--) {
      const p = this.parkingLots[i];
      if (dist2D(pos, p.center) < 14) {
        const refund = 600;
        this.parkingLots.splice(i, 1);
        this.treasury += refund;
        this.refreshUtilityAndEconomy(false);
        return { kind: p.nameJa, refund };
      }
    }
    for (let i = this.powerLines.length - 1; i >= 0; i--) {
      const l = this.powerLines[i];
      const mid = { x: (l.p0.x + l.p3.x) * 0.5, z: (l.p0.z + l.p3.z) * 0.5 };
      if (dist2D(pos, mid) < 14 || dist2D(pos, l.p0) < 10 || dist2D(pos, l.p3) < 10) {
        this.powerLines.splice(i, 1);
        this.treasury += 120;
        this.refreshUtilityAndEconomy(false);
        return { kind: '送電線', refund: 120 };
      }
    }
    for (let i = this.districts.length - 1; i >= 0; i--) {
      const d = this.districts[i];
      if (dist2D(pos, d.center) < 18) {
        this.districts.splice(i, 1);
        return { kind: `地区 (${d.name})`, refund: 0 };
      }
    }
    return null;
  }

  public clearAll(): void {
    this.nodes.clear();
    this.segments.clear();
    this.roundabouts.clear();
    this.buildings = getInitialBuildings();
    this.treasury = 500_000;
    this.xp = 0;
    this.firstRoadBuilt = false;
    this.unlockedRoadIds = new Set(getInitialUnlockedRoadIds());
    this.soilReserve = 12_000;
    this.landValueBoost = 0;
    this.zoneCells = [];
    this.zonedBuildings = [];
    this.specializedAreas = [];
    this.vegetation = [];
    this.pedestrianPaths = [];
    this.surfaces = [];
    this.vehicles = [];
    this.accidents = [];
    this.trafficStats.clear();
    this.overallFlowPercent = 100;
    this.services = [];
    this.powerLines = [];
    this.parkingLots = [];
    this.districts = [];
    this.mapTiles = generateMapTiles();
    this.devPointsAvailable = 0;
    this.devPointsSpent = 0;
    this.unlockedDevTreeIds.clear();
    this.claimedMilestones.clear();
    this.loanBalance = 0;
    this.taxRates = {
      residentialByEdu: { ...DEFAULT_TAX_RATES.residentialByEdu },
      commercial: DEFAULT_TAX_RATES.commercial,
      industrial: DEFAULT_TAX_RATES.industrial,
      office: DEFAULT_TAX_RATES.office,
    };
    this.serviceBudgets = { ...DEFAULT_SERVICE_BUDGETS };
    this.utilityFees = { ...DEFAULT_UTILITY_FEES };
    this.serviceImportEnabled = false;
    this.batteryStoredMwh = 0;
    resetTerrainDeltas();
    // Phase 5 reset
    this.simDay = 1;
    this.simMonth = 4;
    this.simYear = 2026;
    this.southernHemisphere = false;
    this.weatherOverride = 'auto';
    this.activeInfoviewId = 'none';
    this.showWindArrows = false;
    this.showWaterFlowArrows = false;
    this.landmarks = [];
    this.disasters = [];
    this.totalDisasterRepairPaid = 0;
    this.chirper = createInitialChirper(this.getDateLabel());
    this.notifications = [
      {
        id: this.nextId('notif'),
        level: 'info',
        titleJa: '都市データを初期化',
        detailJa: '新しいマップで都市開発を開始できます。',
        dateLabel: this.getDateLabel(),
      },
    ];
    this.eventJournal = [
      {
        id: this.nextId('ev'),
        kind: 'construction',
        titleJa: '都市リセット',
        detailJa: '全レイヤーと統計を初期状態に戻しました。',
        dateLabel: this.getDateLabel(),
      },
    ];
    this.followedCitizens = generateSeedCitizens();
    this.refreshUtilityAndEconomy(false);
    this.refreshPhase5State();
  }

  // === [MODULE: Phase 5 Complete HUD / 33 Infoviews / Climate / Disasters] ===

  public getDateLabel(): string {
    return `${this.simYear}/${String(this.simMonth).padStart(2, '0')}/${String(this.simDay).padStart(2, '0')}`;
  }

  public pushNotification(
    level: NotificationItem['level'],
    titleJa: string,
    detailJa: string
  ): void {
    this.notifications.unshift({
      id: this.nextId('notif'),
      level,
      titleJa,
      detailJa,
      dateLabel: this.getDateLabel(),
    });
    if (this.notifications.length > 24) this.notifications.pop();
  }

  public pushJournal(
    kind: EventJournalEntry['kind'],
    titleJa: string,
    detailJa: string
  ): void {
    this.eventJournal.unshift({
      id: this.nextId('ev'),
      kind,
      titleJa,
      detailJa,
      dateLabel: this.getDateLabel(),
    });
    if (this.eventJournal.length > 40) this.eventJournal.pop();
  }

  public pushChirper(
    author: string,
    handle: string,
    sentiment: ChirperMessage['sentiment'],
    textJa: string
  ): void {
    this.chirper.unshift({
      id: this.nextId('ch'),
      author,
      handle,
      sentiment,
      textJa,
      dateLabel: this.getDateLabel(),
      likes: 2 + Math.floor(Math.random() * 24),
    });
    if (this.chirper.length > 20) this.chirper.pop();
  }

  public setInfoview(requestedId: InfoviewId): {
    activeId: InfoviewId;
    showWindArrows: boolean;
    showWaterFlowArrows: boolean;
  } {
    const resolved = resolveInfoviewMutualExclusion(this.activeInfoviewId, requestedId);
    this.activeInfoviewId = resolved.activeId;
    this.showWindArrows = resolved.showWindArrows;
    this.showWaterFlowArrows = resolved.showWaterFlowArrows;
    if (resolved.activeId === 'traffic_flow') this.trafficViewMode = 'flow';
    else if (resolved.activeId === 'traffic_volume') this.trafficViewMode = 'volume';
    else if (this.trafficViewMode !== 'none') this.trafficViewMode = 'none';
    return resolved;
  }

  public addLandmark(kind: 'park' | 'signature', center: Vec3): { landmark: LandmarkPlacement | null; cost: number; error?: string } {
    const cost = kind === 'park' ? 6_500 : 45_000;
    if (this.treasury < cost) {
      return { landmark: null, cost, error: '資金不足です' };
    }
    const nameJa =
      kind === 'park'
        ? `中央噴水公園 #${this.landmarks.filter((l) => l.kind === 'park').length + 1}`
        : `展望ランドマークタワー #${this.landmarks.filter((l) => l.kind === 'signature').length + 1}`;
    const lm: LandmarkPlacement = {
      id: this.nextId(kind === 'park' ? 'park' : 'sig'),
      kind,
      nameJa,
      center: { ...center },
      radius: kind === 'park' ? 120 : 210,
      happinessBonus: kind === 'park' ? 12 : 24,
      landValueBonus: kind === 'park' ? 16 : 34,
      monthlyUpkeep: kind === 'park' ? 450 : 0, // 署名建物は維持費ゼロ・地価/幸福ボーナス大
    };
    this.landmarks.push(lm);
    this.treasury -= cost;
    this.landValueBoost = Math.min(85, this.landValueBoost + (kind === 'park' ? 2 : 6));
    this.xp += kind === 'park' ? 45 : 140;
    this.claimNewlyReachedMilestones();
    this.pushJournal('construction', `${nameJa} 竣工`, `地価+${lm.landValueBonus} / 幸福+${lm.happinessBonus} 効果が発生`);
    this.pushChirper('市民レポート', '@happy_city', 'positive', `${nameJa} がオープンしました！週末の散歩が楽しみです。`);
    this.refreshUtilityAndEconomy(this.weather.isOvercast);
    this.refreshPhase5State();
    return { landmark: lm, cost };
  }

  public triggerDisasterAt(type: DisasterType, center: Vec2): ActiveDisaster {
    const pop = this.getPopulationTotal();
    const d = createDisaster({
      id: this.nextId('dis'),
      type,
      center,
      services: this.services,
      populationTotal: pop,
    });
    this.disasters.push(d);
    this.pushNotification('critical', `自然災害警報: ${d.nameJa}`, `軽減対策率 ${d.mitigationPercent}% / 避難市民 ${d.shelteredCitizens}人`);
    this.pushJournal('disaster', `災害発生: ${d.nameJa}`, `座標 (${Math.round(center.x)}, ${Math.round(center.z)}) · 防災軽減 ${d.mitigationPercent}%`);
    this.pushChirper('防災センター', '@emergency_alert', 'negative', `緊急警報：${d.nameJa} が観測されました。避難所・消防の案内を確認してください。`);
    this.refreshPhase5State();
    return d;
  }

  public toggleFollowCitizen(citizenId: string): void {
    const c = this.followedCitizens.find((x) => x.id === citizenId);
    if (c) c.following = !c.following;
  }

  public refreshPhase5State(): void {
    this.weather = computeWeatherState({
      rawSeason: this.season,
      climate: this.climate,
      timeOfDay: this.timeOfDay,
      southernHemisphere: this.southernHemisphere,
      override: this.weatherOverride,
    });
    const pop = this.getPopulationTotal();
    const jobs = this.zonedBuildings.reduce((a, b) => a + b.jobs, 0) + this.specializedAreas.reduce((a, s) => a + s.workers, 0);
    const avgResTax =
      Object.values(this.taxRates.residentialByEdu).reduce((a, b) => a + b, 0) / 5;
    this.rciDemand = computeRciDemand({
      populationTotal: pop,
      jobsTotal: jobs,
      taxAvgRes: avgResTax,
      taxCom: this.taxRates.commercial,
      taxInd: this.taxRates.industrial,
      taxOff: this.taxRates.office,
      utilityReport: this.utilityReport,
      zonedBuildings: this.zonedBuildings,
    });
    this.cityWarnings = computeCityWarnings({
      utilityReport: this.utilityReport,
      economyLedger: this.economyLedger,
      accidentsCount: this.accidents.length,
      disasters: this.disasters,
      populationTotal: pop,
      treasury: this.treasury,
    });

    // フォロー中市民の幸福度内訳を公園・サービス・税率に連動
    const parkBonus = Math.min(20, this.landmarks.length * 6);
    const medCov = this.utilityReport.serviceSummaries.medical.coveragePercent;
    const taxPenalty = Math.max(0, Math.round((avgResTax - 10) * 1.4));
    for (const c of this.followedCitizens) {
      const base = 66 + Math.round(medCov * 0.14) + parkBonus - taxPenalty;
      c.happinessPercent = Math.max(15, Math.min(100, base));
      c.happinessBreakdown = [
        { labelJa: '医療・衛生環境', delta: Math.round(medCov * 0.14) },
        { labelJa: '公園・署名建物', delta: parkBonus },
        { labelJa: '税負担・生活費', delta: -taxPenalty },
        {
          labelJa: this.weather.leisurePreference === 'outdoor' ? '屋外レジャー好調' : '屋内余暇シフト',
          delta: this.weather.leisurePreference === 'outdoor' ? 5 : -2,
        },
      ];
    }
  }

  public tickPhase5Simulation(dt: number): { disasterChanged: boolean } {
    this.dayAccum += dt;
    if (this.dayAccum >= 3.2) {
      this.dayAccum -= 3.2;
      this.simDay++;
      if (this.simDay > 30) {
        this.simDay = 1;
        this.simMonth++;
        if (this.simMonth > 12) {
          this.simMonth = 1;
          this.simYear++;
        }
      }
    }

    let disasterChanged = false;
    if (this.disasters.length > 0) {
      const res = stepDisasters(this.disasters, dt, this.zonedBuildings);
      this.disasters = res.active;
      if (res.repairCostThisTick > 0) {
        this.treasury = Math.max(0, this.treasury - res.repairCostThisTick);
        this.totalDisasterRepairPaid += res.repairCostThisTick;
      }
      for (const msg of res.finishedMessages) {
        this.pushJournal('disaster', '災害収束', msg);
        this.pushNotification('info', '災害復旧完了', msg);
      }
      disasterChanged = true;
    }

    this.refreshPhase5State();
    return { disasterChanged };
  }

  public exportSaveData(): CitySaveData {
    return {
      version: 5,
      savedAt: new Date().toISOString(),
      treasury: this.treasury,
      xp: this.xp,
      firstRoadBuilt: this.firstRoadBuilt,
      unlockedRoadIds: Array.from(this.unlockedRoadIds),
      timeOfDay: this.timeOfDay,
      season: this.season,
      climate: this.climate,
      nodes: Array.from(this.nodes.values()),
      segments: Array.from(this.segments.values()),
      roundabouts: Array.from(this.roundabouts.values()),
      buildings: this.buildings.map((b) => ({ ...b, center: { ...b.center } })),
      phase3: {
        soilReserve: this.soilReserve,
        zoneTheme: this.zoneTheme,
        milestoneLevel: this.milestoneLevel,
        heightDeltas: exportTerrainDeltas(),
        zoneCells: this.zoneCells.map((c) => ({ ...c, center: { ...c.center } })),
        zonedBuildings: this.zonedBuildings.map((b) => ({ ...b, center: { ...b.center } })),
        specializedAreas: this.specializedAreas.map((a) => ({ ...a, center: { ...a.center } })),
        vegetation: this.vegetation.map((v) => ({ ...v })),
        pedestrianPaths: this.pedestrianPaths.map((p) => ({ ...p })),
        surfaces: this.surfaces.map((s) => ({ ...s, center: { ...s.center } })),
      },
      phase4: {
        devPointsAvailable: this.devPointsAvailable,
        devPointsSpent: this.devPointsSpent,
        unlockedDevTreeIds: Array.from(this.unlockedDevTreeIds),
        claimedMilestones: Array.from(this.claimedMilestones),
        loanBalance: this.loanBalance,
        taxRates: {
          residentialByEdu: { ...this.taxRates.residentialByEdu },
          commercial: this.taxRates.commercial,
          industrial: this.taxRates.industrial,
          office: this.taxRates.office,
        },
        serviceBudgets: { ...this.serviceBudgets },
        utilityFees: { ...this.utilityFees },
        serviceImportEnabled: this.serviceImportEnabled,
        streetParkingFeeDefault: this.streetParkingFeeDefault,
        services: this.services.map((s) => ({
          ...s,
          position: { ...s.position },
          activeUpgrades: [...s.activeUpgrades],
        })),
        powerLines: this.powerLines.map((l) => ({
          ...l,
          p0: { ...l.p0 },
          p3: { ...l.p3 },
        })),
        parkingLots: this.parkingLots.map((p) => ({ ...p, center: { ...p.center } })),
        districts: this.districts.map((d) => ({
          ...d,
          center: { ...d.center },
          policies: { ...d.policies },
        })),
        ownedTileIds: this.mapTiles.filter((t) => t.owned).map((t) => t.id),
      },
      phase5: {
        simDay: this.simDay,
        simMonth: this.simMonth,
        simYear: this.simYear,
        southernHemisphere: this.southernHemisphere,
        weatherOverride: this.weatherOverride,
        activeInfoviewId: this.activeInfoviewId,
        landmarks: this.landmarks.map((l) => ({ ...l, center: { ...l.center } })),
        chirper: this.chirper.map((c) => ({ ...c })),
        notifications: this.notifications.map((n) => ({ ...n })),
        eventJournal: this.eventJournal.map((e) => ({ ...e })),
        followedCitizens: this.followedCitizens.map((c) => ({ ...c })),
        totalDisasterRepairPaid: this.totalDisasterRepairPaid,
      },
    };
  }

  public importSaveData(data: CitySaveData): { ok: boolean; error?: string } {
    if (!data || typeof data !== 'object' || !Array.isArray(data.nodes) || !Array.isArray(data.segments)) {
      return { ok: false, error: 'セーブデータの形式が不正です' };
    }
    this.nodes.clear();
    this.segments.clear();
    this.roundabouts.clear();

    for (const n of data.nodes) {
      if (n && n.id && n.position) this.nodes.set(n.id, { ...n, position: { ...n.position } });
    }
    for (const s of data.segments) {
      if (s && s.id && this.nodes.has(s.startNodeId) && this.nodes.has(s.endNodeId)) {
        this.segments.set(s.id, {
          ...s,
          upgrades: { ...DEFAULT_UPGRADES, ...(s.upgrades ?? {}) },
        });
      }
    }
    if (Array.isArray(data.roundabouts)) {
      for (const rb of data.roundabouts) {
        if (rb && rb.id && this.nodes.has(rb.nodeId)) {
          this.roundabouts.set(rb.id, { ...rb });
          const n = this.nodes.get(rb.nodeId)!;
          n.roundaboutId = rb.id;
        }
      }
    }
    this.buildings = Array.isArray(data.buildings) && data.buildings.length > 0
      ? data.buildings
      : getInitialBuildings();
    this.treasury = typeof data.treasury === 'number' ? data.treasury : 500_000;
    this.xp = typeof data.xp === 'number' ? data.xp : 0;
    this.firstRoadBuilt = Boolean(data.firstRoadBuilt || this.segments.size > 0);
    this.unlockedRoadIds = new Set(
      Array.isArray(data.unlockedRoadIds) && data.unlockedRoadIds.length > 0
        ? data.unlockedRoadIds
        : this.firstRoadBuilt
        ? getAllUnlockedAfterFirstRoad()
        : getInitialUnlockedRoadIds()
    );
    if (typeof data.timeOfDay === 'number') this.timeOfDay = data.timeOfDay;
    if (data.season) this.season = data.season;
    if (data.climate) this.climate = data.climate;

    if (data.phase3) {
      this.soilReserve = typeof data.phase3.soilReserve === 'number' ? data.phase3.soilReserve : 12_000;
      this.zoneTheme = data.phase3.zoneTheme ?? 'na';
      importTerrainDeltas(data.phase3.heightDeltas);
      this.zoneCells = Array.isArray(data.phase3.zoneCells) ? data.phase3.zoneCells : [];
      this.zonedBuildings = Array.isArray(data.phase3.zonedBuildings) ? data.phase3.zonedBuildings : [];
      this.specializedAreas = Array.isArray(data.phase3.specializedAreas) ? data.phase3.specializedAreas : [];
      this.vegetation = Array.isArray(data.phase3.vegetation) ? data.phase3.vegetation : [];
      this.pedestrianPaths = Array.isArray(data.phase3.pedestrianPaths) ? data.phase3.pedestrianPaths : [];
      this.surfaces = Array.isArray(data.phase3.surfaces) ? data.phase3.surfaces : [];
    } else {
      resetTerrainDeltas();
      this.soilReserve = 12_000;
      this.zoneCells = [];
      this.zonedBuildings = [];
      this.specializedAreas = [];
      this.vegetation = [];
      this.pedestrianPaths = [];
      this.surfaces = [];
      this.syncZoningFromRoads();
    }

    this.mapTiles = generateMapTiles();
    if (data.phase4) {
      this.devPointsAvailable = data.phase4.devPointsAvailable ?? 0;
      this.devPointsSpent = data.phase4.devPointsSpent ?? 0;
      this.unlockedDevTreeIds = new Set(data.phase4.unlockedDevTreeIds ?? []);
      this.claimedMilestones = new Set(data.phase4.claimedMilestones ?? []);
      this.loanBalance = data.phase4.loanBalance ?? 0;
      if (data.phase4.taxRates) this.taxRates = data.phase4.taxRates;
      if (data.phase4.serviceBudgets) this.serviceBudgets = data.phase4.serviceBudgets;
      if (data.phase4.utilityFees) this.utilityFees = data.phase4.utilityFees;
      this.serviceImportEnabled = Boolean(data.phase4.serviceImportEnabled);
      this.streetParkingFeeDefault = data.phase4.streetParkingFeeDefault ?? 0;
      this.services = Array.isArray(data.phase4.services) ? data.phase4.services : [];
      this.powerLines = Array.isArray(data.phase4.powerLines) ? data.phase4.powerLines : [];
      this.parkingLots = Array.isArray(data.phase4.parkingLots) ? data.phase4.parkingLots : [];
      this.districts = Array.isArray(data.phase4.districts) ? data.phase4.districts : [];
      if (Array.isArray(data.phase4.ownedTileIds)) {
        const ownedSet = new Set(data.phase4.ownedTileIds);
        for (const t of this.mapTiles) t.owned = ownedSet.has(t.id);
      }
    } else {
      this.services = [];
      this.powerLines = [];
      this.parkingLots = [];
      this.districts = [];
      this.unlockedDevTreeIds.clear();
      this.claimedMilestones.clear();
    }
    if (data.phase5) {
      this.simDay = data.phase5.simDay ?? 1;
      this.simMonth = data.phase5.simMonth ?? 4;
      this.simYear = data.phase5.simYear ?? 2026;
      this.southernHemisphere = Boolean(data.phase5.southernHemisphere);
      this.weatherOverride = data.phase5.weatherOverride ?? 'auto';
      this.setInfoview(data.phase5.activeInfoviewId ?? 'none');
      this.landmarks = Array.isArray(data.phase5.landmarks) ? data.phase5.landmarks : [];
      this.chirper = Array.isArray(data.phase5.chirper) && data.phase5.chirper.length > 0 ? data.phase5.chirper : createInitialChirper(this.getDateLabel());
      this.notifications = Array.isArray(data.phase5.notifications) ? data.phase5.notifications : [];
      this.eventJournal = Array.isArray(data.phase5.eventJournal) ? data.phase5.eventJournal : [];
      this.followedCitizens = Array.isArray(data.phase5.followedCitizens) && data.phase5.followedCitizens.length > 0 ? data.phase5.followedCitizens : generateSeedCitizens();
      this.totalDisasterRepairPaid = data.phase5.totalDisasterRepairPaid ?? 0;
    } else {
      this.landmarks = [];
      this.disasters = [];
    }
    this.vehicles = [];
    this.accidents = [];
    this.trafficStats.clear();
    this.refreshUtilityAndEconomy(false);
    this.refreshPhase5State();

    return { ok: true };
  }

  /**
   * クリック位置に最も近い既存セグメント／ノード／ラウンドアバウトを検索（Replace/Roundabout/Bulldoze用）
   */
  public findClosestSegment(pos: Vec2, maxDist = 14): { segment: RoadSegment; t: number; lateral: number } | null {
    let bestSeg: RoadSegment | null = null;
    let bestT = 0.5;
    let bestDistSq = maxDist * maxDist;
    let bestLateral = 0;

    for (const seg of this.segments.values()) {
      const steps = 20;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const pt = evalCubic(seg.p0, seg.p1, seg.p2, seg.p3, t);
        const dSq = (pt.x - pos.x) ** 2 + (pt.z - pos.z) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestSeg = seg;
          bestT = t;
          const tan = evalCubicTangent2D(seg.p0, seg.p1, seg.p2, seg.p3, t);
          const right = { x: -tan.z, z: tan.x };
          bestLateral = (pos.x - pt.x) * right.x + (pos.z - pt.z) * right.z;
        }
      }
    }
    return bestSeg ? { segment: bestSeg, t: bestT, lateral: bestLateral } : null;
  }

  public findClosestNode(pos: Vec2, maxDist = 14): RoadNode | null {
    let best: RoadNode | null = null;
    let bestDist = maxDist;
    for (const n of this.nodes.values()) {
      const d = dist2D(pos, n.position);
      if (d < bestDist) {
        bestDist = d;
        best = n;
      }
    }
    return best;
  }
}
