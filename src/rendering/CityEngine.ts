// === [MODULE: Rendering] ===
// 統合3Dエンジン・Software WebGLガード・afterDrawループ制御・レイキャスト入力処理

import * as THREE from 'three';
import { lineToCubic, quadraticToCubic } from '../engine/bezier';
import { RoadNetworkGraph } from '../engine/networkGraph';
import { computeRoadSegmentCost, getRoadSpec } from '../engine/progression';
import { resolveSnap, SnapResult } from '../engine/snapping';
import { sampleTerrainHeight } from '../engine/terrain';
import { applyTerraformBrush, brushSizeToRadiusMeters, sampleHeightForFlatten } from '../engine/terraforming';
import { getServiceSpec } from '../engine/cityServices';
import { getAutoInfoviewForTool } from '../engine/infoviews';
import {
  ActiveDisaster,
  ActiveTool,
  ChirperMessage,
  CityWarning,
  ClimateType,
  DisasterType,
  DrawMode,
  EconomyLedger,
  ElevationMode,
  EventJournalEntry,
  FollowedCitizen,
  InfoviewId,
  KeyBindings,
  LandmarkPlacement,
  MapTile,
  NotificationItem,
  ParkingFacilityType,
  ParkingLot,
  PedestrianBridgeStyle,
  PhotoModeSettings,
  RciDemand,
  ReplaceAlignment,
  RoadUpgrades,
  RoundaboutDecoration,
  RoundaboutSize,
  Season,
  ServiceBuildingInstance,
  SnapSettings,
  SurfaceType,
  TerraformMode,
  TrafficViewMode,
  UtilityNetworkReport,
  Vec2,
  Vec3,
  VegetationPlacementMode,
  VegetationSpecies,
  VehicleAgent,
  WeatherState,
  ZoneBrushMode,
  ZonedBuilding,
  ZoneSubtypeId,
  ZoneTheme,
} from '../engine/types';
import { getZoneSpec, isSpecializedSubtype } from '../engine/zoning';
import { BuildingMeshBuilder } from './BuildingMeshBuilder';
import { CameraController } from './CameraController';
import { LightingSystem } from './LightingSystem';
import { Phase4MeshBuilder } from './Phase4MeshBuilder';
import { Phase5OverlayBuilder } from './Phase5OverlayBuilder';
import { PreviewRenderer } from './PreviewRenderer';
import { createProceduralTexturePack, ProceduralTexturePack } from './proceduralTextures';
import { RoadMeshBuilder } from './RoadMeshBuilder';
import { TerrainRenderer } from './TerrainRenderer';
import { VegetationSurfaceBuilder } from './VegetationSurfaceBuilder';
import { WaterSurface } from './WaterShader';
import { ZoneGridRenderer } from './ZoneGridRenderer';

export interface EngineUiSnapshot {
  treasury: number;
  xp: number;
  milestoneLevel: number;
  firstRoadBuilt: boolean;
  unlockedRoadIds: string[];
  segmentCount: number;
  nodeCount: number;
  roundaboutCount: number;
  zoneCellCount: number;
  zonedBuildingCount: number;
  populationTotal: number;
  jobsTotal: number;
  soilReserve: number;
  landValueBoost: number;
  flattenTargetY: number | null;
  vegetationCount: number;
  pedestrianPathCount: number;
  surfacePatchCount: number;
  specializedAreaCount: number;
  selectedBuilding: ZonedBuilding | null;
  // Phase 4 スナップショット
  vehicleCount: number;
  accidentCount: number;
  overallFlowPercent: number;
  serviceCount: number;
  parkingCount: number;
  districtCount: number;
  devPointsAvailable: number;
  devPointsSpent: number;
  unlockedDevTreeIds: string[];
  loanBalance: number;
  ownedTileCount: number;
  tilePermitsTotal: number;
  utilityReport: UtilityNetworkReport;
  economyLedger: EconomyLedger;
  selectedService: ServiceBuildingInstance | null;
  mapTiles: MapTile[];
  parkingLots: ParkingLot[];
  // Phase 5 スナップショット
  dateLabel: string;
  weather: WeatherState;
  southernHemisphere: boolean;
  weatherOverride: 'auto' | 'clear' | 'overcast';
  activeInfoviewId: InfoviewId;
  showWindArrows: boolean;
  showWaterFlowArrows: boolean;
  rciDemand: RciDemand;
  cityWarnings: CityWarning[];
  chirper: ChirperMessage[];
  notifications: NotificationItem[];
  eventJournal: EventJournalEntry[];
  followedCitizens: FollowedCitizen[];
  landmarks: LandmarkPlacement[];
  disasters: ActiveDisaster[];
  totalDisasterRepairPaid: number;
  selectedVehicle: VehicleAgent | null;
  selectedCitizen: FollowedCitizen | null;
  timeOfDay: number;
  season: Season;
  climate: ClimateType;
  draftPointsCount: number;
  hoverLengthMeters: number;
  hoverLengthUnits: number;
  hoverAngleDeg: number | null;
  hoverCost: number;
  activeSnaps: string[];
  statusMessage: string | null;
  isSoftwareGl: boolean;
}

export interface ToolInteractionConfig {
  activeTool: ActiveTool;
  drawMode: DrawMode;
  roadTypeId: string;
  elevationMode: ElevationMode;
  elevationOffset: number;
  upgrades: RoadUpgrades;
  replaceAlignment: ReplaceAlignment;
  roundaboutSize: RoundaboutSize;
  roundaboutDecoration: RoundaboutDecoration;
  snapSettings: SnapSettings;
  showContours: boolean;
  simSpeed: 0 | 1 | 2 | 3;
  autoDayNight: boolean;
  bloomEnabled: boolean;
  aoEnabled: boolean;
  // Phase 3 設定
  zoneTheme: ZoneTheme;
  zoneBrushMode: ZoneBrushMode;
  zoneSubtype: ZoneSubtypeId;
  terraformMode: TerraformMode;
  terraformBrushSize: number;
  terraformStrength: number;
  terraformInvert: boolean;
  vegetationSpecies: VegetationSpecies;
  vegetationMode: VegetationPlacementMode;
  vegetationBrushRadius: number;
  pedestrianBridgeStyle: PedestrianBridgeStyle;
  surfaceType: SurfaceType;
  surfaceBrushRadius: number;
  // Phase 4 設定
  trafficViewMode: TrafficViewMode;
  selectedServiceSpecId: string;
  selectedParkingType: ParkingFacilityType;
  districtRadius: number;
}

export function detectSoftwareWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class CityEngine {
  public readonly isSoftwareGl: boolean;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly graph = new RoadNetworkGraph();

  private readonly textures: ProceduralTexturePack;
  private readonly terrain: TerrainRenderer;
  private readonly water: WaterSurface;
  private readonly lighting: LightingSystem;
  private readonly roads: RoadMeshBuilder;
  private readonly zoneGrid: ZoneGridRenderer;
  private readonly buildingBuilder: BuildingMeshBuilder;
  private readonly vegSurfaceBuilder: VegetationSurfaceBuilder;
  private readonly phase4Builder: Phase4MeshBuilder;
  private readonly phase5Builder: Phase5OverlayBuilder;
  private readonly preview: PreviewRenderer;
  public readonly cameraCtrl: CameraController;

  private config: ToolInteractionConfig;
  private draftPoints: Vec3[] = [];
  private draftNodeIds: Array<string | null> = [];
  private draftSplitSegIds: Array<string | null> = [];
  private draftSplitTs: Array<number | null> = [];
  private continuousRefTangent: Vec2 | null = null;
  private gridHoverEnd: Vec2 | null = null;
  private lastSnap: SnapResult | null = null;
  private lastHoverWorld: Vec3 | null = null;
  private statusMessage: string | null = null;
  private statusTimer = 0;

  // Phase 3 / 4 / 5 インタラクション状態
  private isPrimaryMouseDown = false;
  private marqueeStart: Vec2 | null = null;
  private flattenTargetY: number | null = null;
  private slopeStart: Vec3 | null = null;
  private selectedBuildingId: string | null = null;
  private selectedServiceId: string | null = null;
  private selectedVehicleId: string | null = null;
  private selectedCitizenId: string | null = null;
  private infoviewPinnedManually = false;
  private photoModeTimeFreeze = false;
  private baseCameraFov = 48;
  private simTickAccum = 0;
  private trafficOverlayAccum = 0;
  private phase5RefreshAccum = 0;
  private lastTerrainRefreshTime = 0;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private lastEmitTime = 0;
  private onSnapshot: (snap: EngineUiSnapshot) => void;
  private onContextLostCb?: (lost: boolean) => void;

  constructor(
    container: HTMLElement,
    initialConfig: ToolInteractionConfig,
    initialKeyBindings: KeyBindings,
    onSnapshot: (snap: EngineUiSnapshot) => void,
    onContextLost?: (lost: boolean) => void
  ) {
    this.isSoftwareGl = detectSoftwareWebGL();
    this.config = { ...initialConfig };
    this.onSnapshot = onSnapshot;
    this.onContextLostCb = onContextLost;

    // 1. Renderer初期化
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.position = 'absolute';
    this.renderer.domElement.style.inset = '0';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // 2. Scene & Camera
    this.scene = new THREE.Scene();
    const aspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(48, aspect, 1.5, 2800);

    // 3. 初期化順序を厳密に遵守（テクスチャ → 地形 → 水面 → ライティング → 道路 → プレビュー → カメラ）
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTexturePack(maxAniso);

    this.terrain = new TerrainRenderer(this.textures, this.graph.buildings);
    this.terrain.setShowContours(this.config.showContours);
    this.scene.add(this.terrain.terrainMesh);
    this.scene.add(this.terrain.forestGroup);
    this.scene.add(this.terrain.buildingsGroup);

    this.water = new WaterSurface();
    this.scene.add(this.water.mesh);

    this.lighting = new LightingSystem(this.scene, this.camera, this.renderer, this.isSoftwareGl);
    this.lighting.setPostEffects(this.config.bloomEnabled, this.config.aoEnabled);

    this.roads = new RoadMeshBuilder(this.textures);
    this.scene.add(this.roads.group);

    this.zoneGrid = new ZoneGridRenderer();
    this.scene.add(this.zoneGrid.group);

    this.buildingBuilder = new BuildingMeshBuilder(this.textures);
    this.scene.add(this.buildingBuilder.group);

    this.vegSurfaceBuilder = new VegetationSurfaceBuilder(this.textures, this.isSoftwareGl);
    this.scene.add(this.vegSurfaceBuilder.group);

    this.phase4Builder = new Phase4MeshBuilder();
    this.scene.add(this.phase4Builder.group);

    this.phase5Builder = new Phase5OverlayBuilder();
    this.scene.add(this.phase5Builder.group);

    this.preview = new PreviewRenderer();
    this.scene.add(this.preview.group);

    this.cameraCtrl = new CameraController(
      this.camera,
      this.renderer.domElement,
      initialKeyBindings
    );
    this.cameraCtrl.onRightClickCancel = () => this.handleRightClickAction();

    this.bindCanvasEvents();
    this.syncEnvironmentVisuals();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.emitSnapshot(true);
    this.startLoop();
  }

  private bindCanvasEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointermove', this.handlePointerMove);
    dom.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('webglcontextlost', this.handleContextLost);
    dom.addEventListener('webglcontextrestored', this.handleContextRestored);
    window.addEventListener('resize', this.handleResize);
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.onContextLostCb?.(true);
  };

  private handleContextRestored = (): void => {
    this.onContextLostCb?.(false);
  };

  private handleResize = (): void => {
    const parent = this.renderer.domElement.parentElement;
    const w = parent?.clientWidth || window.innerWidth;
    const h = parent?.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.lighting.resize(w, h);
  };

  public updateConfig(next: Partial<ToolInteractionConfig>): void {
    const prevMode = this.config.drawMode;
    const prevTool = this.config.activeTool;
    Object.assign(this.config, next);

    if (next.showContours !== undefined) {
      this.terrain.setShowContours(this.config.showContours);
    }
    if (next.bloomEnabled !== undefined || next.aoEnabled !== undefined) {
      this.lighting.setPostEffects(this.config.bloomEnabled, this.config.aoEnabled);
    }
    if (
      (next.drawMode && next.drawMode !== prevMode) ||
      (next.activeTool && next.activeTool !== prevTool)
    ) {
      this.clearDraft();
    }
    if (next.zoneTheme !== undefined) {
      this.graph.zoneTheme = next.zoneTheme;
    }
    if (next.trafficViewMode !== undefined) {
      this.graph.trafficViewMode = next.trafficViewMode;
      if (next.trafficViewMode === 'flow') this.graph.setInfoview('traffic_flow');
      else if (next.trafficViewMode === 'volume') this.graph.setInfoview('traffic_volume');
      else if (
        this.graph.activeInfoviewId === 'traffic_flow' ||
        this.graph.activeInfoviewId === 'traffic_volume'
      ) {
        this.graph.setInfoview('none');
      }
      this.phase4Builder.syncTrafficOverlay(
        this.graph.trafficViewMode,
        this.graph.segments,
        this.graph.trafficStats
      );
      this.syncPhase5Visuals();
    }
    if (
      (next.activeTool !== undefined && next.activeTool !== prevTool) ||
      next.selectedServiceSpecId !== undefined
    ) {
      if (!this.infoviewPinnedManually) {
        const svcSpec = getServiceSpec(this.config.selectedServiceSpecId);
        const autoView = getAutoInfoviewForTool(this.config.activeTool, svcSpec?.category);
        if (autoView !== 'none' || prevTool === 'zone' || prevTool === 'service' || prevTool === 'parking' || prevTool === 'park' || prevTool === 'signature' || prevTool === 'powerline') {
          this.graph.setInfoview(autoView);
          this.syncPhase5Visuals();
        }
      }
    }
    if (next.activeTool !== undefined || next.snapSettings !== undefined) {
      this.syncPhase3Visuals();
      this.syncPhase4Visuals();
    }
    this.rebuildPreview();
    this.emitSnapshot(true);
  }

  public setTimeAndSeason(timeOfDay: number, season: Season, climate: ClimateType): void {
    this.graph.timeOfDay = timeOfDay;
    this.graph.season = season;
    this.graph.climate = climate;
    this.syncEnvironmentVisuals();
    this.syncPhase3Visuals();
    this.emitSnapshot(true);
  }

  private syncEnvironmentVisuals(): void {
    this.lighting.update(
      this.scene,
      this.cameraCtrl.target,
      this.graph.timeOfDay,
      this.graph.season,
      this.graph.climate
    );
    this.terrain.updateSeasonAndNight(
      this.graph.season,
      this.graph.climate,
      this.lighting.nightFactor
    );
    this.roads.updateSeasonAndNight(this.graph.season, this.lighting.nightFactor);
    this.buildingBuilder.updateNightFactor(this.lighting.nightFactor);
  }

  public clearDraft(): void {
    this.draftPoints = [];
    this.draftNodeIds = [];
    this.draftSplitSegIds = [];
    this.draftSplitTs = [];
    this.continuousRefTangent = null;
    this.gridHoverEnd = null;
    this.marqueeStart = null;
    this.slopeStart = null;
    this.preview.clear();
  }

  private handleRightClickAction(): void {
    if (this.config.activeTool === 'terraform' && this.lastHoverWorld) {
      if (this.config.terraformMode === 'flatten') {
        this.flattenTargetY = sampleHeightForFlatten({
          x: this.lastHoverWorld.x,
          z: this.lastHoverWorld.z,
        });
        this.setStatus(`平坦化基準高度を取得: ${this.flattenTargetY.toFixed(1)}m`);
        this.emitSnapshot(true);
        return;
      }
      if (this.config.terraformMode === 'shift') {
        this.applyTerraformAt(
          { x: this.lastHoverWorld.x, z: this.lastHoverWorld.z },
          -1,
          1.2
        );
        return;
      }
    }
    this.stepBackDraft();
  }

  /**
   * 右クリックで1ステップ戻す
   */
  public stepBackDraft(): void {
    if (this.draftPoints.length > 0 || this.marqueeStart || this.slopeStart) {
      this.draftPoints.pop();
      this.draftNodeIds.pop();
      this.draftSplitSegIds.pop();
      this.draftSplitTs.pop();
      this.marqueeStart = null;
      this.slopeStart = null;
      if (this.draftPoints.length === 0) {
        this.continuousRefTangent = null;
      }
      this.setStatus('1ステップ戻しました');
      this.rebuildPreview();
      this.emitSnapshot(true);
    } else if (this.config.activeTool !== 'inspect') {
      this.setStatus('選択ツールを解除しました (Esc)');
    }
  }

  private setStatus(msg: string): void {
    this.statusMessage = msg;
    this.statusTimer = 3.2;
  }

  private raycastTerrainXZ(clientX: number, clientY: number): Vec2 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);

    const hits = this.raycaster.intersectObject(this.terrain.terrainMesh, false);
    if (hits.length > 0) {
      return { x: hits[0].point.x, z: hits[0].point.z };
    }
    // 地形外周時は水平平面Y=8との交点へフォールバック
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -8);
    const pt = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(plane, pt)) {
      return { x: pt.x, z: pt.z };
    }
    return null;
  }

  private handlePointerMove = (e: PointerEvent): void => {
    const rawXZ = this.raycastTerrainXZ(e.clientX, e.clientY);
    if (!rawXZ) return;

    const spec = getRoadSpec(this.config.roadTypeId);
    const anchor2D =
      this.draftPoints.length > 0
        ? {
            x: this.draftPoints[this.draftPoints.length - 1].x,
            z: this.draftPoints[this.draftPoints.length - 1].z,
          }
        : null;
    const anchorNodeId =
      this.draftNodeIds.length > 0 ? this.draftNodeIds[this.draftNodeIds.length - 1] : null;

    const snap = resolveSnap(rawXZ, this.config.snapSettings, {
      nodes: this.graph.nodes,
      segments: this.graph.segments,
      buildings: this.graph.buildings,
      anchorPoint: anchor2D,
      anchorNodeId,
      referenceTangent: this.continuousRefTangent,
      roadWidthMeters: spec.widthMeters,
    });

    const y = this.graph.computePointElevation(
      snap.position,
      this.config.elevationMode,
      this.config.elevationOffset
    );
    this.lastSnap = snap;
    this.lastHoverWorld = { x: snap.position.x, y, z: snap.position.z };
    if (this.config.drawMode === 'grid' && this.draftPoints.length === 2) {
      this.gridHoverEnd = snap.position;
    }

    // ドラッグ連続ペイント（ゾーニングPaint / テラフォーミング / 植生ブラシ / サーフェス）
    if (this.isPrimaryMouseDown) {
      if (this.config.activeTool === 'zone' && this.config.zoneBrushMode === 'paint') {
        const res = this.graph.paintZone('paint', this.config.zoneSubtype, this.config.zoneTheme, {
          cursor: rawXZ,
          brushRadius: 14,
        });
        if (res.changedCount > 0) {
          this.syncPhase3Visuals();
        }
      } else if (
        this.config.activeTool === 'terraform' &&
        this.config.terraformMode !== 'slope'
      ) {
        const dir: 1 | -1 = e.shiftKey || this.config.terraformInvert ? -1 : 1;
        this.applyTerraformAt(rawXZ, dir, 0.55);
      } else if (
        this.config.activeTool === 'vegetation' &&
        this.config.vegetationMode === 'brush'
      ) {
        const res = this.graph.addVegetation(
          rawXZ,
          this.config.vegetationSpecies,
          'brush',
          this.config.vegetationBrushRadius
        );
        if (res.count > 0) {
          this.vegSurfaceBuilder.syncAll(
            this.graph.vegetation,
            this.graph.pedestrianPaths,
            this.graph.surfaces,
            this.graph.season
          );
        }
      } else if (this.config.activeTool === 'surface') {
        const res = this.graph.addSurfacePatch(
          rawXZ,
          this.config.surfaceType,
          this.config.surfaceBrushRadius
        );
        if (res.patch) {
          this.vegSurfaceBuilder.syncAll(
            this.graph.vegetation,
            this.graph.pedestrianPaths,
            this.graph.surfaces,
            this.graph.season
          );
        }
      }
    }

    this.rebuildPreview();
    this.emitSnapshot(false);
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.isPrimaryMouseDown = false;

    if (
      this.config.activeTool === 'zone' &&
      this.config.zoneBrushMode === 'marquee' &&
      this.marqueeStart &&
      this.lastHoverWorld
    ) {
      const res = this.graph.paintZone('marquee', this.config.zoneSubtype, this.config.zoneTheme, {
        marqueeMin: this.marqueeStart,
        marqueeMax: { x: this.lastHoverWorld.x, z: this.lastHoverWorld.z },
      });
      this.marqueeStart = null;
      this.syncPhase3Visuals();
      this.setStatus(
        res.changedCount > 0
          ? `矩形ゾーニング適用（${res.changedCount}セル / 建物 ${res.spawnedCount}棟）`
          : '矩形内にゾーニング可能セルがありません'
      );
      this.rebuildPreview();
      this.emitSnapshot(true);
    }
  };

  private applyTerraformAt(center: Vec2, shiftDirection: 1 | -1, dtScale: number): void {
    const res = applyTerraformBrush({
      mode: this.config.terraformMode,
      center,
      brushSize: this.config.terraformBrushSize,
      strengthPercent: this.config.terraformStrength,
      soilReserve: this.graph.soilReserve,
      shiftDirection,
      flattenTargetY: this.flattenTargetY ?? sampleTerrainHeight(center.x, center.z),
      dtScale,
    });
    this.graph.soilReserve = res.nextSoilReserve;
    if (res.modifiedVertices > 0) {
      const now = performance.now();
      if (now - this.lastTerrainRefreshTime > 45) {
        this.lastTerrainRefreshTime = now;
        this.terrain.refreshHeights(this.graph.buildings, this.textures);
        this.graph.syncZoningFromRoads();
        this.syncPhase3Visuals();
      }
    }
    if (res.soilDepleted) {
      this.setStatus('Soil（土砂）が不足しています！掘削して土を確保してください');
    } else if (res.modifiedVertices > 0) {
      const sign = res.soilDelta >= 0 ? `+${res.soilDelta}` : `${res.soilDelta}`;
      this.setStatus(`地形改変完了（Soil ${sign} m³ / 残量 ${Math.round(this.graph.soilReserve).toLocaleString()} m³）`);
    }
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return; // 左クリックのみ建設・操作
    this.isPrimaryMouseDown = true;
    const rawXZ = this.raycastTerrainXZ(e.clientX, e.clientY);
    if (!rawXZ) return;

    // まず最新位置を確定
    this.handlePointerMove(e);
    if (!this.lastHoverWorld || !this.lastSnap) return;

    const tool = this.config.activeTool;

    // 1. ブルドーザー撤去
    if (tool === 'bulldoze') {
      const hitNode = this.graph.findClosestNode(rawXZ, 12);
      if (hitNode?.roundaboutId) {
        const refund = this.graph.bulldozeRoundabout(hitNode.roundaboutId);
        this.roads.syncFromGraph(this.graph);
        this.syncPhase3Visuals();
        this.setStatus(`ラウンドアバウトを撤去 (+₡${refund})`);
        this.emitSnapshot(true);
        return;
      }
      const hitSeg = this.graph.findClosestSegment(rawXZ, 14);
      if (hitSeg) {
        const refund = this.graph.bulldozeSegment(hitSeg.segment.id);
        this.roads.syncFromGraph(this.graph);
        this.syncPhase3Visuals();
        this.setStatus(`道路セグメントを撤去 (+₡${refund})`);
        this.emitSnapshot(true);
        return;
      }
      const p3 = this.graph.bulldozePhase3At(rawXZ);
      if (p3) {
        this.syncPhase3Visuals();
        this.setStatus(`${p3.kind}を撤去 (+₡${p3.refund})`);
        this.emitSnapshot(true);
        return;
      }
      const p4 = this.graph.bulldozePhase4At(rawXZ);
      if (p4) {
        this.syncPhase4Visuals();
        this.setStatus(`${p4.kind}を撤去 (+₡${p4.refund})`);
        this.emitSnapshot(true);
      }
      return;
    }

    // 1.5 建物・区画・サービス施設・車両インスペクト
    if (tool === 'inspect') {
      let bestS: ServiceBuildingInstance | null = null;
      let bestSD = 18;
      for (const sv of this.graph.services) {
        const d = Math.hypot(sv.position.x - rawXZ.x, sv.position.z - rawXZ.z);
        if (d < bestSD) {
          bestSD = d;
          bestS = sv;
        }
      }
      if (bestS) {
        this.selectedServiceId = bestS.id;
        this.selectedBuildingId = null;
        this.selectedVehicleId = null;
        this.selectedCitizenId = null;
        this.setStatus(`サービス施設を選択 (効率 ${bestS.efficiencyPercent}%)`);
        this.emitSnapshot(true);
        return;
      }

      let bestV: VehicleAgent | null = null;
      let bestVD = 14;
      for (const v of this.graph.vehicles) {
        const segId = v.routeSegmentIds[v.currentSegIdx];
        const seg = segId ? this.graph.segments.get(segId) : undefined;
        if (!seg) continue;
        const t = Math.max(0, Math.min(1, v.t));
        const px =
          (1 - t) ** 3 * seg.p0.x +
          3 * (1 - t) ** 2 * t * seg.p1.x +
          3 * (1 - t) * t ** 2 * seg.p2.x +
          t ** 3 * seg.p3.x;
        const pz =
          (1 - t) ** 3 * seg.p0.z +
          3 * (1 - t) ** 2 * t * seg.p1.z +
          3 * (1 - t) * t ** 2 * seg.p2.z +
          t ** 3 * seg.p3.z;
        const d = Math.hypot(px - rawXZ.x, pz - rawXZ.z);
        if (d < bestVD) {
          bestVD = d;
          bestV = v;
        }
      }
      if (bestV) {
        this.selectedVehicleId = bestV.id;
        this.selectedBuildingId = null;
        this.selectedServiceId = null;
        this.selectedCitizenId = null;
        this.setStatus(`車両を選択 (${bestV.kind} / ${Math.round(bestV.speedKmh)} km/h)`);
        this.emitSnapshot(true);
        return;
      }

      let bestB: ZonedBuilding | null = null;
      let bestD = 24;
      for (const b of this.graph.zonedBuildings) {
        const d = Math.hypot(b.center.x - rawXZ.x, b.center.z - rawXZ.z);
        if (d < bestD) {
          bestD = d;
          bestB = b;
        }
      }
      this.selectedBuildingId = bestB?.id ?? null;
      this.selectedServiceId = null;
      this.selectedVehicleId = null;
      this.selectedCitizenId = null;
      if (bestB) {
        const spec = getZoneSpec(bestB.zoneType);
        this.setStatus(`${spec?.nameJa ?? bestB.zoneType} Lv.${bestB.level} を選択`);
      }
      this.emitSnapshot(true);
      return;
    }

    // 2. ラウンドアバウト設置
    if (tool === 'roundabout') {
      const hitNode = this.graph.findClosestNode(rawXZ, 16);
      if (!hitNode) {
        this.setStatus('交差点ノード付近をクリックしてください');
        return;
      }
      const res = this.graph.placeRoundabout(
        hitNode.id,
        this.config.roundaboutSize,
        this.config.roundaboutDecoration
      );
      if (res.error) {
        this.setStatus(res.error);
      } else if (res.roundabout) {
        this.roads.syncFromGraph(this.graph);
        this.syncPhase3Visuals();
        this.setStatus(
          `ラウンドアバウト配置完了（${res.roundabout.ringLanes}車線適応 / 制限${res.roundabout.speedLimitKmh}km/h）`
        );
      }
      this.emitSnapshot(true);
      return;
    }

    // 2.5 Phase 3: ゾーニング
    if (tool === 'zone') {
      if (isSpecializedSubtype(this.config.zoneSubtype)) {
        // 特化産業は資源エリア配置（道路セル近傍でも自由配置可）
        const nearCell = this.graph.zoneCells.some(
          (c) => Math.hypot(c.center.x - rawXZ.x, c.center.z - rawXZ.z) < 10
        );
        if (!nearCell) {
          const areaRes = this.graph.addSpecializedArea(this.config.zoneSubtype, rawXZ, 40);
          if (areaRes.error) {
            this.setStatus(areaRes.error);
          } else if (areaRes.area) {
            this.syncPhase3Visuals();
            this.setStatus(
              `特化産業エリア設置完了（資源品質 ${Math.round(areaRes.area.resourceQuality * 100)}% / -₡${areaRes.cost}）`
            );
          }
          this.emitSnapshot(true);
          return;
        }
      }

      if (this.config.zoneBrushMode === 'marquee') {
        this.marqueeStart = { ...rawXZ };
        this.rebuildPreview();
        return;
      }

      const mode = this.config.zoneBrushMode === 'fill' ? 'fill' : 'paint';
      const res = this.graph.paintZone(mode, this.config.zoneSubtype, this.config.zoneTheme, {
        cursor: rawXZ,
        brushRadius: 14,
      });
      this.syncPhase3Visuals();
      this.setStatus(
        res.changedCount > 0
          ? `ゾーニング完了（${res.changedCount}セル更新 / 区画建物 ${res.spawnedCount}棟）`
          : '道路沿いの8m×8mゾーニンググリッド上をクリックしてください'
      );
      this.emitSnapshot(true);
      return;
    }

    // 2.6 Phase 3: テラフォーミング
    if (tool === 'terraform') {
      if (this.config.terraformMode === 'slope') {
        const yHere = sampleTerrainHeight(rawXZ.x, rawXZ.z);
        if (!this.slopeStart) {
          this.slopeStart = { x: rawXZ.x, y: yHere, z: rawXZ.z };
          this.setStatus(`傾斜始点を設定 (${yHere.toFixed(1)}m) — 終点をクリックしてください`);
        } else {
          const slopeEnd = { x: rawXZ.x, y: yHere, z: rawXZ.z };
          const res = applyTerraformBrush({
            mode: 'slope',
            center: rawXZ,
            brushSize: this.config.terraformBrushSize,
            strengthPercent: this.config.terraformStrength,
            soilReserve: this.graph.soilReserve,
            slopeStart: this.slopeStart,
            slopeEnd,
            dtScale: 1.0,
          });
          this.graph.soilReserve = res.nextSoilReserve;
          this.slopeStart = null;
          this.terrain.refreshHeights(this.graph.buildings, this.textures);
          this.graph.syncZoningFromRoads();
          this.syncPhase3Visuals();
          this.setStatus(
            res.soilDepleted
              ? 'Soil不足により一部傾斜のみ適用されました'
              : `傾斜（Slope）を適用しました（残Soil ${Math.round(this.graph.soilReserve).toLocaleString()} m³）`
          );
        }
        this.rebuildPreview();
        this.emitSnapshot(true);
        return;
      }

      if (this.config.terraformMode === 'flatten' && this.flattenTargetY === null) {
        this.flattenTargetY = sampleHeightForFlatten(rawXZ);
        this.setStatus(`平坦化基準高を設定: ${this.flattenTargetY.toFixed(1)}m（右クリックで再取得可）`);
      }

      const dir: 1 | -1 = e.shiftKey || this.config.terraformInvert ? -1 : 1;
      this.applyTerraformAt(rawXZ, dir, 1.0);
      this.emitSnapshot(true);
      return;
    }

    // 2.7 Phase 3: 植生
    if (tool === 'vegetation') {
      const res = this.graph.addVegetation(
        rawXZ,
        this.config.vegetationSpecies,
        this.config.vegetationMode,
        this.config.vegetationBrushRadius
      );
      if (res.error) {
        this.setStatus(res.error);
      } else if (res.count > 0) {
        this.syncPhase3Visuals();
        this.setStatus(`植樹完了（${res.count}本 / -₡${res.totalCost}）`);
      }
      this.emitSnapshot(true);
      return;
    }

    // 2.8 Phase 3: 歩道・専用橋梁
    if (tool === 'pedestrian') {
      const pt = { ...this.lastHoverWorld };
      this.draftPoints.push(pt);
      const isCurve = this.config.drawMode === 'simpleCurve' || this.config.drawMode === 'complexCurve';
      if (!isCurve && this.draftPoints.length === 2) {
        const [p0, p1, p2, p3] = lineToCubic(this.draftPoints[0], this.draftPoints[1]);
        const res = this.graph.addPedestrianPath(
          p0,
          p1,
          p2,
          p3,
          this.config.elevationMode,
          this.config.pedestrianBridgeStyle
        );
        this.clearDraft();
        if (res.error) this.setStatus(res.error);
        else {
          this.syncPhase3Visuals();
          this.setStatus(`歩道を建設しました (-₡${res.cost})`);
        }
      } else if (isCurve && this.draftPoints.length === 3) {
        const [p0, p1, p2, p3] = quadraticToCubic(
          this.draftPoints[0],
          this.draftPoints[1],
          this.draftPoints[2]
        );
        const res = this.graph.addPedestrianPath(
          p0,
          p1,
          p2,
          p3,
          this.config.elevationMode,
          this.config.pedestrianBridgeStyle
        );
        this.clearDraft();
        if (res.error) this.setStatus(res.error);
        else {
          this.syncPhase3Visuals();
          this.setStatus(`曲線歩道を建設しました (-₡${res.cost})`);
        }
      }
      this.rebuildPreview();
      this.emitSnapshot(true);
      return;
    }

    // 2.9 Phase 3: サーフェス
    if (tool === 'surface') {
      const res = this.graph.addSurfacePatch(
        rawXZ,
        this.config.surfaceType,
        this.config.surfaceBrushRadius
      );
      if (res.error) {
        this.setStatus(res.error);
      } else if (res.patch) {
        this.syncPhase3Visuals();
        this.setStatus(`サーフェスをペイントしました (-₡${res.cost})`);
      }
      this.emitSnapshot(true);
      return;
    }

    // 2.10 Phase 4: 都市サービス施設設置
    if (tool === 'service') {
      const res = this.graph.addServiceBuilding(
        this.config.selectedServiceSpecId,
        this.lastHoverWorld,
        0
      );
      if (res.error) {
        this.setStatus(res.error);
      } else if (res.instance) {
        this.selectedServiceId = res.instance.id;
        this.syncPhase4Visuals();
        this.setStatus(`都市サービス施設を建設しました (-₡${res.cost.toLocaleString()})`);
      }
      this.emitSnapshot(true);
      return;
    }

    // 2.11 Phase 4: 高圧送電線（2クリック）
    if (tool === 'powerline') {
      this.draftPoints.push({ ...this.lastHoverWorld });
      if (this.draftPoints.length === 2) {
        const res = this.graph.addPowerLine(this.draftPoints[0], this.draftPoints[1], 'high_voltage');
        this.clearDraft();
        if (res.error) this.setStatus(res.error);
        else {
          this.syncPhase4Visuals();
          this.setStatus(`高圧送電線を敷設しました (-₡${res.cost.toLocaleString()})`);
        }
      } else {
        this.setStatus('送電線の終点をクリックしてください');
      }
      this.rebuildPreview();
      this.emitSnapshot(true);
      return;
    }

    // 2.12 Phase 4: 駐車場施設（平面・立体・地下）
    if (tool === 'parking') {
      const res = this.graph.addParkingLot(this.config.selectedParkingType, rawXZ, 0);
      if (res.error) {
        this.setStatus(res.error);
      } else if (res.lot) {
        this.syncPhase4Visuals();
        this.setStatus(`${res.lot.nameJa}を設置しました (-₡${res.cost.toLocaleString()})`);
      }
      this.emitSnapshot(true);
      return;
    }

    // 2.13 Phase 4: 地区（District）ペイント
    if (tool === 'district') {
      const d = this.graph.addDistrict(
        `第${this.graph.districts.length + 1}地区`,
        rawXZ,
        this.config.districtRadius
      );
      this.syncPhase4Visuals();
      this.setStatus(`地区「${d.name}」を設定しました（地区限定運用・ポリシー有効）`);
      this.emitSnapshot(true);
      return;
    }

    // 2.14 Phase 5: 公園 / 署名建物ランドマーク配置
    if (tool === 'park' || tool === 'signature') {
      const res = this.graph.addLandmark(tool, this.lastHoverWorld);
      if (res.error) {
        this.setStatus(res.error);
      } else if (res.landmark) {
        this.syncPhase5Visuals();
        this.syncPhase4Visuals();
        this.setStatus(
          `${res.landmark.nameJa} を建設しました (-₡${res.cost.toLocaleString()} / 地価+${res.landmark.landValueBonus})`
        );
      }
      this.emitSnapshot(true);
      return;
    }

    if (tool !== 'road') return;

    // 3. Replaceモード
    if (this.config.drawMode === 'replace') {
      const hitSeg = this.graph.findClosestSegment(rawXZ, 15);
      if (!hitSeg) {
        this.setStatus('置換対象の道路をクリックしてください');
        return;
      }
      const res = this.graph.replaceSegment(
        hitSeg.segment.id,
        this.config.roadTypeId,
        this.config.upgrades,
        this.config.replaceAlignment
      );
      if (!res.ok) {
        this.setStatus(res.error || '置換不可');
      } else {
        this.roads.syncFromGraph(this.graph);
        this.setStatus(`道路を置換しました (-₡${res.costDelta})`);
      }
      this.emitSnapshot(true);
      return;
    }

    // 4. 道路構築モード (Straight / Simple Curve / Complex Curve / Continuous / Grid)
    const pt = { ...this.lastHoverWorld };
    const snap = this.lastSnap;

    this.draftPoints.push(pt);
    this.draftNodeIds.push(snap.snappedNodeId);
    this.draftSplitSegIds.push(snap.snappedSegmentId);
    this.draftSplitTs.push(snap.snappedSegmentT);

    const mode = this.config.drawMode;

    if (mode === 'straight' && this.draftPoints.length === 2) {
      const [p0, p1, p2, p3] = lineToCubic(this.draftPoints[0], this.draftPoints[1]);
      this.commitSingleSegment(p0, p1, p2, p3, 0, 1);
      this.clearDraft();
    } else if (mode === 'simpleCurve' && this.draftPoints.length === 3) {
      const cubic = RoadNetworkGraph.buildCubicFromClicks('simpleCurve', this.draftPoints);
      if (cubic) this.commitSingleSegment(cubic[0], cubic[1], cubic[2], cubic[3], 0, 2);
      this.clearDraft();
    } else if (mode === 'complexCurve' && this.draftPoints.length === 4) {
      const cubic = RoadNetworkGraph.buildCubicFromClicks('complexCurve', this.draftPoints);
      if (cubic) this.commitSingleSegment(cubic[0], cubic[1], cubic[2], cubic[3], 0, 3);
      this.clearDraft();
    } else if (mode === 'continuous' && this.draftPoints.length === 2) {
      const [p0, p1, p2, p3] = lineToCubic(this.draftPoints[0], this.draftPoints[1]);
      const seg = this.commitSingleSegment(p0, p1, p2, p3, 0, 1);
      const dx = p3.x - p0.x;
      const dz = p3.z - p0.z;
      const len = Math.hypot(dx, dz) || 1;
      this.continuousRefTangent = { x: dx / len, z: dz / len };
      // 終点を次の連続始点へ引き継ぐ
      this.draftPoints = [{ ...p3 }];
      this.draftNodeIds = [seg ? seg.endNodeId : null];
      this.draftSplitSegIds = [null];
      this.draftSplitTs = [null];
    } else if (mode === 'grid' && this.draftPoints.length === 3) {
      const pA = this.draftPoints[0];
      const pB = this.draftPoints[1];
      const pC = this.draftPoints[2];
      const gridRes = this.graph.commitGrid(
        { x: pA.x, z: pA.z },
        { x: pB.x, z: pB.z },
        { x: pC.x, z: pC.z },
        this.config.roadTypeId,
        this.config.elevationMode,
        this.config.elevationOffset,
        this.config.upgrades
      );
      if (gridRes.error) {
        this.setStatus(gridRes.error);
      } else {
        this.roads.syncFromGraph(this.graph);
        this.setStatus(`グリッド一括建設完了（${gridRes.createdCount}区間 / -₡${gridRes.totalCost}）`);
      }
      this.clearDraft();
    }

    this.rebuildPreview();
    this.emitSnapshot(true);
  };

  private commitSingleSegment(
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    p3: Vec3,
    startIdx: number,
    endIdx: number
  ) {
    const res = this.graph.addSegment({
      typeId: this.config.roadTypeId,
      p0,
      p1,
      p2,
      p3,
      startNodeId: this.draftNodeIds[startIdx] ?? null,
      endNodeId: this.draftNodeIds[endIdx] ?? null,
      startSplitSegmentId: this.draftSplitSegIds[startIdx] ?? null,
      startSplitT: this.draftSplitTs[startIdx] ?? null,
      endSplitSegmentId: this.draftSplitSegIds[endIdx] ?? null,
      endSplitT: this.draftSplitTs[endIdx] ?? null,
      elevationMode: this.config.elevationMode,
      upgrades: { ...this.config.upgrades },
    });
    if (res.error) {
      this.setStatus(res.error);
      return null;
    }
    this.roads.syncFromGraph(this.graph);
    this.syncPhase3Visuals();
    if (res.unlockedNewRoads) {
      this.setStatus('初回の道路建設完了！ Collector / Arterial / Highway / 一方通行が解放されました');
    } else {
      this.setStatus(`道路を建設しました (-₡${res.cost})`);
    }
    return res.segment;
  }

  private rebuildPreview(): void {
    this.preview.clear();
    if (!this.lastHoverWorld || !this.lastSnap) return;

    const tool = this.config.activeTool;

    if (tool === 'zone') {
      const spec = getZoneSpec(this.config.zoneSubtype);
      const col = spec ? parseInt(spec.colorHex.replace('#', ''), 16) : 0xf43f5e;
      if (this.config.zoneBrushMode === 'marquee' && this.marqueeStart) {
        this.preview.renderMarqueeBox(
          this.marqueeStart,
          { x: this.lastHoverWorld.x, z: this.lastHoverWorld.z },
          col
        );
      } else if (isSpecializedSubtype(this.config.zoneSubtype)) {
        this.preview.renderBrushRing(
          { x: this.lastHoverWorld.x, z: this.lastHoverWorld.z },
          40,
          col,
          0.94
        );
      } else if (this.config.zoneBrushMode === 'paint') {
        this.preview.renderBrushRing(
          { x: this.lastHoverWorld.x, z: this.lastHoverWorld.z },
          14,
          col
        );
      } else {
        this.preview.renderBrushRing(
          { x: this.lastHoverWorld.x, z: this.lastHoverWorld.z },
          5,
          col,
          0.6
        );
      }
      return;
    }

    if (tool === 'terraform') {
      const radius = brushSizeToRadiusMeters(this.config.terraformBrushSize);
      const color =
        this.config.terraformMode === 'shift'
          ? this.config.terraformInvert
            ? 0xf59e0b
            : 0x38bdf8
          : this.config.terraformMode === 'flatten'
          ? 0x22c55e
          : this.config.terraformMode === 'soften'
          ? 0xa78bfa
          : 0xfacc15;
      this.preview.renderBrushRing(
        { x: this.lastHoverWorld.x, z: this.lastHoverWorld.z },
        radius,
        color
      );
      if (this.config.terraformMode === 'slope' && this.slopeStart) {
        this.preview.renderSlopePreview(this.slopeStart, {
          x: this.lastHoverWorld.x,
          y: sampleTerrainHeight(this.lastHoverWorld.x, this.lastHoverWorld.z),
          z: this.lastHoverWorld.z,
        });
      }
      return;
    }

    if (tool === 'vegetation') {
      const r = this.config.vegetationMode === 'single' ? 3.2 : this.config.vegetationBrushRadius;
      this.preview.renderBrushRing(
        { x: this.lastHoverWorld.x, z: this.lastHoverWorld.z },
        r,
        0x22c55e
      );
      return;
    }

    if (tool === 'surface') {
      this.preview.renderBrushRing(
        { x: this.lastHoverWorld.x, z: this.lastHoverWorld.z },
        this.config.surfaceBrushRadius,
        0xe2e8f0
      );
      return;
    }

    if (tool === 'district') {
      this.preview.renderBrushRing(
        { x: this.lastHoverWorld.x, z: this.lastHoverWorld.z },
        this.config.districtRadius,
        0x38bdf8
      );
      return;
    }

    if (tool === 'service' || tool === 'parking') {
      this.preview.renderBrushRing(
        { x: this.lastHoverWorld.x, z: this.lastHoverWorld.z },
        tool === 'service' ? 12 : 10,
        tool === 'service' ? 0x38bdf8 : 0x60a5fa
      );
      return;
    }

    if (tool === 'park' || tool === 'signature') {
      this.preview.renderBrushRing(
        { x: this.lastHoverWorld.x, z: this.lastHoverWorld.z },
        tool === 'park' ? 18 : 22,
        tool === 'park' ? 0x4ade80 : 0xa78bfa
      );
      return;
    }

    if (tool === 'powerline') {
      this.preview.renderCursorIndicator(this.lastHoverWorld, false, false);
      if (this.draftPoints.length === 1) {
        const [p0, p1, p2, p3] = lineToCubic(this.draftPoints[0], this.lastHoverWorld);
        this.preview.renderPedestrianCurve(p0, p1, p2, p3, 'elevated', true);
      }
      return;
    }

    if (tool === 'pedestrian') {
      this.preview.renderCursorIndicator(this.lastHoverWorld, false, false);
      const pts = [...this.draftPoints, this.lastHoverWorld];
      const isCurve = this.config.drawMode === 'simpleCurve' || this.config.drawMode === 'complexCurve';
      if (!isCurve && pts.length === 2) {
        const [p0, p1, p2, p3] = lineToCubic(pts[0], pts[1]);
        this.preview.renderPedestrianCurve(p0, p1, p2, p3, this.config.elevationMode, true);
      } else if (isCurve && pts.length === 2) {
        const [p0, p1, p2, p3] = lineToCubic(pts[0], pts[1]);
        this.preview.renderPedestrianCurve(p0, p1, p2, p3, this.config.elevationMode, true);
      } else if (isCurve && pts.length === 3) {
        const [p0, p1, p2, p3] = quadraticToCubic(pts[0], pts[1], pts[2]);
        this.preview.renderPedestrianCurve(p0, p1, p2, p3, this.config.elevationMode, true);
      }
      return;
    }

    if (tool === 'bulldoze') {
      const hitSeg = this.graph.findClosestSegment(
        { x: this.lastHoverWorld.x, z: this.lastHoverWorld.z },
        14
      );
      if (hitSeg) this.preview.renderBulldozeHighlight(hitSeg.segment);
      this.preview.renderCursorIndicator(this.lastHoverWorld, false, false);
      return;
    }

    if (tool === 'roundabout') {
      const hitNode = this.graph.findClosestNode(
        { x: this.lastHoverWorld.x, z: this.lastHoverWorld.z },
        16
      );
      const rMap = { small: 12, medium: 17, large: 23 };
      const r = rMap[this.config.roundaboutSize];
      if (hitNode) {
        const deg = this.graph.getNodeDegree(hitNode.id);
        this.preview.renderRoundaboutPreview(hitNode.position, r, deg >= 2);
      } else {
        this.preview.renderRoundaboutPreview(this.lastHoverWorld, r, false);
      }
      return;
    }

    if (tool !== 'road') return;

    if (this.config.drawMode === 'replace') {
      const hitSeg = this.graph.findClosestSegment(
        { x: this.lastHoverWorld.x, z: this.lastHoverWorld.z },
        15
      );
      if (hitSeg) {
        const oldSpec = getRoadSpec(hitSeg.segment.typeId);
        const newSpec = getRoadSpec(this.config.roadTypeId);
        const allowed =
          (oldSpec.replaceAllowed && newSpec.replaceAllowed) ||
          hitSeg.segment.typeId === this.config.roadTypeId;
        this.preview.renderReplaceHighlight(
          hitSeg.segment,
          this.config.roadTypeId,
          this.config.replaceAlignment,
          allowed
        );
      }
      return;
    }

    this.preview.renderCursorIndicator(
      this.lastHoverWorld,
      this.lastSnap.activeSnaps.length > 0,
      this.lastSnap.isExact90
    );
    this.preview.renderGuidelines(this.lastSnap.guidelines, this.lastHoverWorld.y);

    const pts = [...this.draftPoints, this.lastHoverWorld];
    const mode = this.config.drawMode;

    if ((mode === 'straight' || mode === 'continuous') && pts.length === 2) {
      const [p0, p1, p2, p3] = lineToCubic(pts[0], pts[1]);
      this.preview.renderRoadCurves(
        [{ p0, p1, p2, p3 }],
        this.config.roadTypeId,
        this.config.elevationMode,
        this.lastSnap.lengthMeters >= 4
      );
    } else if (mode === 'simpleCurve') {
      if (pts.length === 2) {
        const [p0, p1, p2, p3] = lineToCubic(pts[0], pts[1]);
        this.preview.renderRoadCurves(
          [{ p0, p1, p2, p3 }],
          this.config.roadTypeId,
          this.config.elevationMode,
          true,
          false
        );
      } else if (pts.length === 3) {
        const cubic = RoadNetworkGraph.buildCubicFromClicks('simpleCurve', pts);
        if (cubic) {
          this.preview.renderRoadCurves(
            [{ p0: cubic[0], p1: cubic[1], p2: cubic[2], p3: cubic[3] }],
            this.config.roadTypeId,
            this.config.elevationMode,
            true
          );
        }
      }
    } else if (mode === 'complexCurve') {
      if (pts.length === 2) {
        const [p0, p1, p2, p3] = lineToCubic(pts[0], pts[1]);
        this.preview.renderRoadCurves(
          [{ p0, p1, p2, p3 }],
          this.config.roadTypeId,
          this.config.elevationMode,
          true,
          false
        );
      } else if (pts.length === 3) {
        const cubic = RoadNetworkGraph.buildCubicFromClicks('simpleCurve', pts);
        if (cubic) {
          this.preview.renderRoadCurves(
            [{ p0: cubic[0], p1: cubic[1], p2: cubic[2], p3: cubic[3] }],
            this.config.roadTypeId,
            this.config.elevationMode,
            true,
            false
          );
        }
      } else if (pts.length === 4) {
        const cubic = RoadNetworkGraph.buildCubicFromClicks('complexCurve', pts);
        if (cubic) {
          this.preview.renderRoadCurves(
            [{ p0: cubic[0], p1: cubic[1], p2: cubic[2], p3: cubic[3] }],
            this.config.roadTypeId,
            this.config.elevationMode,
            true
          );
        }
      }
    } else if (mode === 'grid') {
      if (pts.length === 2) {
        const [p0, p1, p2, p3] = lineToCubic(pts[0], pts[1]);
        this.preview.renderRoadCurves(
          [{ p0, p1, p2, p3 }],
          this.config.roadTypeId,
          this.config.elevationMode,
          true,
          false
        );
      } else if (pts.length === 3) {
        const preview = this.graph.buildGridPreview(
          { x: pts[0].x, z: pts[0].z },
          { x: pts[1].x, z: pts[1].z },
          { x: pts[2].x, z: pts[2].z },
          this.config.roadTypeId,
          this.config.elevationMode,
          this.config.elevationOffset,
          this.config.upgrades
        );
        this.preview.renderRoadCurves(
          preview.segments,
          this.config.roadTypeId,
          this.config.elevationMode,
          preview.estimatedCost <= this.graph.treasury && preview.segments.length > 0,
          false
        );
      }
    }
  }

  public syncPhase3Visuals(): void {
    const showOutlines =
      this.config.activeTool === 'zone' ||
      (this.config.snapSettings.allEnabled && this.config.snapSettings.zoneGrid);
    this.zoneGrid.sync(this.graph.zoneCells, showOutlines);
    this.buildingBuilder.syncBuildings(
      this.graph.zonedBuildings,
      this.graph.specializedAreas,
      this.graph.season
    );
    this.vegSurfaceBuilder.syncAll(
      this.graph.vegetation,
      this.graph.pedestrianPaths,
      this.graph.surfaces,
      this.graph.season
    );
  }

  public syncPhase4Visuals(): void {
    this.phase4Builder.syncStaticInfrastructure({
      services: this.graph.services,
      powerLines: this.graph.powerLines,
      parkingLots: this.graph.parkingLots,
      districts: this.graph.districts,
      mapTiles: this.graph.mapTiles,
      showTileGrid: this.config.activeTool === 'progression',
    });
    this.phase4Builder.syncTrafficOverlay(
      this.graph.trafficViewMode,
      this.graph.segments,
      this.graph.trafficStats
    );
  }

  public syncPhase5Visuals(): void {
    this.phase5Builder.syncLandmarks(this.graph.landmarks);
    this.phase5Builder.syncInfoview({
      infoviewId: this.graph.activeInfoviewId,
      showWindArrows: this.graph.showWindArrows,
      showWaterFlowArrows: this.graph.showWaterFlowArrows,
      windDirDeg: this.graph.weather.windDirDeg,
      ctx: {
        zonedBuildings: this.graph.zonedBuildings,
        services: this.graph.services,
        landmarks: this.graph.landmarks,
        specializedAreas: this.graph.specializedAreas,
        districts: this.graph.districts,
        utilityReport: this.graph.utilityReport,
      },
    });
    this.phase5Builder.syncDisasters(this.graph.disasters);
    this.phase4Builder.syncTrafficOverlay(
      this.graph.trafficViewMode,
      this.graph.segments,
      this.graph.trafficStats
    );
  }

  public setInfoviewFromUi(infoviewId: InfoviewId): void {
    this.infoviewPinnedManually = infoviewId !== 'none';
    const res = this.graph.setInfoview(infoviewId);
    this.config.trafficViewMode = this.graph.trafficViewMode;
    this.syncPhase5Visuals();
    this.setStatus(
      res.activeId === 'none'
        ? 'インフォビューを解除しました'
        : `インフォビュー切替${res.showWindArrows ? '（風向矢印ON / 水流OFF）' : res.showWaterFlowArrows ? '（水流矢印ON / 風向OFF）' : ''}`
    );
    this.emitSnapshot(true);
  }

  public setWeatherControls(
    southernHemisphere: boolean,
    override: 'auto' | 'clear' | 'overcast'
  ): void {
    this.graph.southernHemisphere = southernHemisphere;
    this.graph.weatherOverride = override;
    this.graph.refreshPhase5State();
    this.graph.refreshUtilityAndEconomy(this.isOvercastWeather());
    this.syncEnvironmentVisuals();
    this.syncPhase5Visuals();
    this.setStatus(
      `天候更新：${this.graph.weather.conditionLabelJa}（太陽光${Math.round(this.graph.weather.solarMultiplier * 100)}% / 空調電力×${this.graph.weather.heatingCoolingPowerMultiplier.toFixed(2)}）`
    );
    this.emitSnapshot(true);
  }

  public triggerDisasterFromUi(type: DisasterType): void {
    const target = {
      x: this.cameraCtrl.target.x * 0.45,
      z: this.cameraCtrl.target.z * 0.45,
    };
    const d = this.graph.triggerDisasterAt(type, target);
    this.syncPhase5Visuals();
    this.setStatus(`災害発生: ${d.nameJa}（防災軽減 ${d.mitigationPercent}%）`);
    this.emitSnapshot(true);
  }

  public toggleFollowCitizenFromUi(citizenId: string): void {
    this.graph.toggleFollowCitizen(citizenId);
    this.emitSnapshot(true);
  }

  public selectCitizenFromUi(citizenId: string | null): void {
    this.selectedCitizenId = citizenId;
    if (citizenId) {
      this.selectedBuildingId = null;
      this.selectedServiceId = null;
      this.selectedVehicleId = null;
    }
    this.emitSnapshot(true);
  }

  public clearSelectedEntity(): void {
    this.selectedBuildingId = null;
    this.selectedServiceId = null;
    this.selectedVehicleId = null;
    this.selectedCitizenId = null;
    this.emitSnapshot(true);
  }

  public applyPhotoModeToScene(settings: PhotoModeSettings): void {
    this.photoModeTimeFreeze = settings.enabled && settings.timeFreeze;
    this.camera.fov = settings.enabled ? settings.fov : this.baseCameraFov;
    this.camera.updateProjectionMatrix();
    this.renderer.toneMappingExposure = settings.enabled ? 1.08 * settings.exposure : 1.08;
  }

  public advanceGrowthManually(ticks = 6): void {
    this.graph.tickPhase3Simulation(ticks);
    this.graph.refreshUtilityAndEconomy(this.isOvercastWeather());
    this.graph.refreshPhase5State();
    this.graph.claimNewlyReachedMilestones();
    this.syncPhase3Visuals();
    this.syncPhase4Visuals();
    this.syncPhase5Visuals();
    this.setStatus('建物成長・植生育成ステップを進めました');
    this.emitSnapshot(true);
  }

  public setLandValueBoost(boost: number): void {
    this.graph.landValueBoost = boost;
    this.graph.syncZoningFromRoads();
    this.graph.refreshUtilityAndEconomy(this.isOvercastWeather());
    this.graph.refreshPhase5State();
    this.syncPhase3Visuals();
    this.syncPhase5Visuals();
    this.setStatus(`地価補正を ${boost >= 0 ? `+${boost}` : boost} に更新し区画を再評価しました`);
    this.emitSnapshot(true);
  }

  public syncAllVisualsFromGraph(): void {
    this.clearDraft();
    this.terrain.refreshHeights(this.graph.buildings, this.textures);
    this.roads.syncFromGraph(this.graph);
    this.syncEnvironmentVisuals();
    this.syncPhase3Visuals();
    this.syncPhase4Visuals();
    this.syncPhase5Visuals();
    this.emitSnapshot(true);
  }

  public refreshPhase4FromUi(): void {
    this.graph.refreshUtilityAndEconomy(this.isOvercastWeather());
    this.graph.refreshPhase5State();
    this.syncPhase4Visuals();
    this.syncPhase5Visuals();
    this.emitSnapshot(true);
  }

  private isOvercastWeather(): boolean {
    return this.graph.weather.isOvercast;
  }

  private emitSnapshot(force: boolean): void {
    const now = performance.now();
    if (!force && now - this.lastEmitTime < 100) return; // <= 10Hz HUD更新抑制
    this.lastEmitTime = now;

    const len = this.lastSnap?.lengthMeters ?? 0;
    const cost =
      len >= 4
        ? computeRoadSegmentCost(
            this.config.roadTypeId,
            len,
            this.config.elevationMode,
            this.config.upgrades
          )
        : 0;

    let populationTotal = 0;
    let jobsTotal = 0;
    let selectedBuilding: ZonedBuilding | null = null;
    for (const b of this.graph.zonedBuildings) {
      populationTotal += b.households * 2;
      jobsTotal += b.jobs;
      if (this.selectedBuildingId && b.id === this.selectedBuildingId) {
        selectedBuilding = b;
      }
    }
    for (const a of this.graph.specializedAreas) {
      jobsTotal += a.workers;
    }

    const selectedService =
      this.selectedServiceId
        ? this.graph.services.find((s) => s.id === this.selectedServiceId) ?? null
        : null;
    const selectedVehicle =
      this.selectedVehicleId
        ? this.graph.vehicles.find((v) => v.id === this.selectedVehicleId) ?? null
        : null;
    const selectedCitizen =
      this.selectedCitizenId
        ? this.graph.followedCitizens.find((c) => c.id === this.selectedCitizenId) ?? null
        : null;

    this.onSnapshot({
      treasury: this.graph.treasury,
      xp: this.graph.xp,
      milestoneLevel: this.graph.milestoneLevel,
      firstRoadBuilt: this.graph.firstRoadBuilt,
      unlockedRoadIds: Array.from(this.graph.unlockedRoadIds),
      segmentCount: this.graph.segments.size,
      nodeCount: this.graph.nodes.size,
      roundaboutCount: this.graph.roundabouts.size,
      zoneCellCount: this.graph.zoneCells.length,
      zonedBuildingCount: this.graph.zonedBuildings.length,
      populationTotal,
      jobsTotal,
      soilReserve: Math.round(this.graph.soilReserve),
      landValueBoost: this.graph.landValueBoost,
      flattenTargetY: this.flattenTargetY,
      vegetationCount: this.graph.vegetation.length,
      pedestrianPathCount: this.graph.pedestrianPaths.length,
      surfacePatchCount: this.graph.surfaces.length,
      specializedAreaCount: this.graph.specializedAreas.length,
      selectedBuilding,
      vehicleCount: this.graph.vehicles.length,
      accidentCount: this.graph.accidents.length,
      overallFlowPercent: this.graph.overallFlowPercent,
      serviceCount: this.graph.services.length,
      parkingCount: this.graph.parkingLots.length,
      districtCount: this.graph.districts.length,
      devPointsAvailable: this.graph.devPointsAvailable,
      devPointsSpent: this.graph.devPointsSpent,
      unlockedDevTreeIds: Array.from(this.graph.unlockedDevTreeIds),
      loanBalance: this.graph.loanBalance,
      ownedTileCount: this.graph.mapTiles.filter((t) => t.owned).length,
      tilePermitsTotal: this.graph.getTilePermitsTotal(),
      utilityReport: this.graph.utilityReport,
      economyLedger: this.graph.economyLedger,
      selectedService,
      mapTiles: this.graph.mapTiles,
      parkingLots: this.graph.parkingLots,
      dateLabel: this.graph.getDateLabel(),
      weather: this.graph.weather,
      southernHemisphere: this.graph.southernHemisphere,
      weatherOverride: this.graph.weatherOverride,
      activeInfoviewId: this.graph.activeInfoviewId,
      showWindArrows: this.graph.showWindArrows,
      showWaterFlowArrows: this.graph.showWaterFlowArrows,
      rciDemand: this.graph.rciDemand,
      cityWarnings: this.graph.cityWarnings,
      chirper: this.graph.chirper,
      notifications: this.graph.notifications,
      eventJournal: this.graph.eventJournal,
      followedCitizens: this.graph.followedCitizens,
      landmarks: this.graph.landmarks,
      disasters: this.graph.disasters,
      totalDisasterRepairPaid: this.graph.totalDisasterRepairPaid,
      selectedVehicle,
      selectedCitizen,
      timeOfDay: this.graph.timeOfDay,
      season: this.graph.season,
      climate: this.graph.climate,
      draftPointsCount: this.draftPoints.length,
      hoverLengthMeters: Math.round(len * 10) / 10,
      hoverLengthUnits: Math.round((len / 8) * 10) / 10,
      hoverAngleDeg: this.lastSnap?.angleDegrees ?? null,
      hoverCost: cost,
      activeSnaps: this.lastSnap?.activeSnaps ?? [],
      statusMessage: this.statusMessage,
      isSoftwareGl: this.isSoftwareGl,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const delta = Math.min(0.1, this.clock.getDelta());
      const elapsed = this.clock.elapsedTime;

      this.cameraCtrl.update(delta);

      if (this.statusTimer > 0) {
        this.statusTimer -= delta;
        if (this.statusTimer <= 0) {
          this.statusMessage = null;
          this.emitSnapshot(true);
        }
      }

      if (this.config.simSpeed > 0 && !this.photoModeTimeFreeze) {
        const simDt = delta * this.config.simSpeed;
        // Phase 4 交通AI＆経済ティック
        const p4 = this.graph.tickPhase4Simulation(simDt, this.isOvercastWeather());
        this.phase4Builder.updateTrafficEntities(
          this.graph.vehicles,
          this.graph.accidents,
          this.graph.segments,
          simDt
        );
        if (p4.milestonesUnlocked.length > 0) {
          this.setStatus(p4.milestonesUnlocked[p4.milestonesUnlocked.length - 1]);
          this.emitSnapshot(true);
        } else if (p4.economyUpdated) {
          this.emitSnapshot(true);
        }

        // Phase 5 日付・自然災害シミュレーション
        const p5 = this.graph.tickPhase5Simulation(simDt);
        this.phase5Builder.animate(simDt);
        if (p5.disasterChanged) {
          this.phase5Builder.syncDisasters(this.graph.disasters);
          this.emitSnapshot(true);
        }
        this.phase5RefreshAccum += simDt;
        if (this.phase5RefreshAccum >= 2.0) {
          this.phase5RefreshAccum = 0;
          this.emitSnapshot(true);
        }

        this.trafficOverlayAccum += simDt;
        if (this.trafficOverlayAccum >= 1.2 && this.graph.trafficViewMode !== 'none') {
          this.trafficOverlayAccum = 0;
          this.phase4Builder.syncTrafficOverlay(
            this.graph.trafficViewMode,
            this.graph.segments,
            this.graph.trafficStats
          );
        }

        this.simTickAccum += simDt;
        if (this.simTickAccum >= 2.2) {
          const steps = Math.floor(this.simTickAccum / 2.2);
          this.simTickAccum -= steps * 2.2;
          if (this.graph.tickPhase3Simulation(steps)) {
            this.syncPhase3Visuals();
            this.emitSnapshot(true);
          }
        }
      }

      if (this.config.autoDayNight && this.config.simSpeed > 0 && !this.photoModeTimeFreeze) {
        const rate = this.config.simSpeed === 1 ? 0.14 : this.config.simSpeed === 2 ? 0.35 : 0.85;
        this.graph.timeOfDay = (this.graph.timeOfDay + delta * rate) % 24;
        this.syncEnvironmentVisuals();
        this.emitSnapshot(false);
      } else {
        // 太陽シャドウ追従のためターゲットだけ更新
        this.lighting.sunLight.position.set(
          this.cameraCtrl.target.x + this.lighting.sunDirection.x * 260,
          this.cameraCtrl.target.y + this.lighting.sunDirection.y * 260,
          this.cameraCtrl.target.z + this.lighting.sunDirection.z * 260
        );
        this.lighting.sunLight.target.position.copy(this.cameraCtrl.target);
        this.lighting.sunLight.target.updateMatrixWorld();
      }

      this.water.update(
        elapsed,
        this.lighting.sunDirection,
        this.lighting.sunColor,
        this.lighting.skyColor,
        this.lighting.fogColor,
        this.lighting.fogDensity
      );

      this.lighting.render(this.renderer, this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.afterDraw(tick);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointermove', this.handlePointerMove);
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);
    window.removeEventListener('resize', this.handleResize);

    this.cameraCtrl.dispose();
    this.preview.dispose();
    this.phase5Builder.dispose();
    this.phase4Builder.dispose();
    this.vegSurfaceBuilder.dispose();
    this.buildingBuilder.dispose();
    this.zoneGrid.dispose();
    this.roads.dispose();
    this.water.dispose();
    this.terrain.dispose();
    this.lighting.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (dom.parentElement) dom.parentElement.removeChild(dom);
  }
}
