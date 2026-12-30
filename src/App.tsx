// === [MODULE: UI & Overlay] ===
// Cities: Skylines II Phase 1 & 2 統合HUD・ツールバー・状態連携

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Building2,
  Camera,
  Car,
  Coins,
  Compass,
  Download,
  Eye,
  EyeOff,
  Footprints,
  Hammer,
  Keyboard,
  Landmark,
  Layers,
  Lock,
  Map as MapIcon,
  Mountain,
  PaintBucket,
  Pause,
  RotateCcw,
  Route,
  Sparkles,
  Sun,
  Trees,
  Zap,
} from 'lucide-react';
import { KeybindModal } from './components/KeybindModal';
import { Phase3Panels } from './components/Phase3Panels';
import { Phase4Panels } from './components/Phase4Panels';
import {
  InfoviewDrawer,
  Phase5LeftPanel,
  RightSocialPanel,
  SelectedEntityPanel,
} from './components/Phase5Hud';
import { SaveLoadModal } from './components/SaveLoadModal';
import {
  computeRciDemand,
  computeWeatherState,
  createInitialChirper,
  generateSeedCitizens,
} from './engine/climateDisasters';
import {
  DEFAULT_SERVICE_BUDGETS,
  evaluateUtilityAndServiceNetworks,
} from './engine/cityServices';
import {
  computeEconomy2Ledger,
  DEFAULT_TAX_RATES,
  DEFAULT_UTILITY_FEES,
} from './engine/economy2';
import {
  DEFAULT_KEY_BINDINGS,
  DEFAULT_UPGRADES,
  ROAD_TYPES,
} from './engine/progression';
import { generateMapTiles } from './engine/progressionTree';
import { DEFAULT_SNAP_SETTINGS } from './engine/snapping';
import {
  ActiveTool,
  CitySaveData,
  ClimateType,
  DrawMode,
  ElevationMode,
  KeyBindings,
  ParkingFacilityType,
  PedestrianBridgeStyle,
  PhotoModeSettings,
  ReplaceAlignment,
  RoadHierarchy,
  RoadUpgrades,
  RoundaboutDecoration,
  RoundaboutSize,
  Season,
  SnapSettings,
  SurfaceType,
  TerraformMode,
  TrafficViewMode,
  VegetationPlacementMode,
  VegetationSpecies,
  ZoneBrushMode,
  ZoneCategory,
  ZoneSubtypeId,
  ZoneTheme,
} from './engine/types';
import {
  CityEngine,
  EngineUiSnapshot,
  ToolInteractionConfig,
} from './rendering/CityEngine';

const STORAGE_CITY_KEY = 'cs2_web_city_save_v2';
const STORAGE_KEYS_KEY = 'cs2_web_keybinds_v2';

const DRAW_MODES: Array<{ id: DrawMode; label: string; hint: string }> = [
  { id: 'straight', label: '直線', hint: '始点→終点の2クリック' },
  { id: 'simpleCurve', label: '単純曲線', hint: '始点→曲げ点→終点の3クリック' },
  { id: 'complexCurve', label: '複合曲線', hint: '始点→曲げ点2つ→終点の4クリック' },
  { id: 'continuous', label: '連続', hint: '連続直線・曲線チェーン' },
  { id: 'grid', label: 'グリッド', hint: '幅辺2クリック→奥行3クリックで一括生成' },
  { id: 'replace', label: '置換', hint: '既存道路をアップグレード・置換' },
];

const ELEVATION_MODES: Array<{ id: ElevationMode; label: string }> = [
  { id: 'ground', label: '地表' },
  { id: 'elevated', label: '高架' },
  { id: 'tunnel', label: 'トンネル' },
  { id: 'cutAndFill', label: '切土盛土' },
  { id: 'quay', label: '護岸Quay' },
];

const HIERARCHY_TABS: Array<{ id: RoadHierarchy; label: string; speed: string }> = [
  { id: 'local', label: 'Local', speed: '40km/h' },
  { id: 'collector', label: 'Collector', speed: '50km/h' },
  { id: 'arterial', label: 'Arterial', speed: '50-60' },
  { id: 'highway', label: 'Highway', speed: '100-120' },
];

function formatClock(hourFloat: number): string {
  const h = Math.floor(((hourFloat % 24) + 24) % 24);
  const m = Math.floor((hourFloat - Math.floor(hourFloat)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function loadSavedKeyBindings(): KeyBindings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS_KEY);
    if (raw) return { ...DEFAULT_KEY_BINDINGS, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return { ...DEFAULT_KEY_BINDINGS };
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<CityEngine | null>(null);

  const [bootError, setBootError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const [keyBindings, setKeyBindings] = useState<KeyBindings>(() => loadSavedKeyBindings());
  const [activeTool, setActiveTool] = useState<ActiveTool>('road');
  const [drawMode, setDrawMode] = useState<DrawMode>('straight');
  const [hierarchyTab, setHierarchyTab] = useState<RoadHierarchy>('local');
  const [roadTypeId, setRoadTypeId] = useState<string>('local_2lane');
  const [elevationMode, setElevationMode] = useState<ElevationMode>('ground');
  const [elevationOffset, setElevationOffset] = useState<number>(0);
  const [upgrades, setUpgrades] = useState<RoadUpgrades>({ ...DEFAULT_UPGRADES });
  const [replaceAlignment, setReplaceAlignment] = useState<ReplaceAlignment>('center');
  const [roundaboutSize, setRoundaboutSize] = useState<RoundaboutSize>('medium');
  const [roundaboutDecoration, setRoundaboutDecoration] =
    useState<RoundaboutDecoration>('trees');
  const [snapSettings, setSnapSettings] = useState<SnapSettings>({ ...DEFAULT_SNAP_SETTINGS });
  const [showContours, setShowContours] = useState<boolean>(false);
  const [simSpeed, setSimSpeed] = useState<0 | 1 | 2 | 3>(1);
  const [autoDayNight, setAutoDayNight] = useState<boolean>(false);
  const [bloomEnabled, setBloomEnabled] = useState<boolean>(true);
  const [aoEnabled, setAoEnabled] = useState<boolean>(true);

  // Phase 3 UI状態
  const [zoneCategory, setZoneCategory] = useState<ZoneCategory>('residential');
  const [zoneTheme, setZoneTheme] = useState<ZoneTheme>('na');
  const [zoneBrushMode, setZoneBrushMode] = useState<ZoneBrushMode>('fill');
  const [zoneSubtype, setZoneSubtype] = useState<ZoneSubtypeId>('res_low');
  const [terraformMode, setTerraformMode] = useState<TerraformMode>('shift');
  const [terraformBrushSize, setTerraformBrushSize] = useState<number>(120);
  const [terraformStrength, setTerraformStrength] = useState<number>(45);
  const [terraformInvert, setTerraformInvert] = useState<boolean>(false);
  const [vegetationSpecies, setVegetationSpecies] = useState<VegetationSpecies>('broadleaf');
  const [vegetationMode, setVegetationMode] = useState<VegetationPlacementMode>('single');
  const [vegetationBrushRadius, setVegetationBrushRadius] = useState<number>(24);
  const [pedestrianBridgeStyle, setPedestrianBridgeStyle] =
    useState<PedestrianBridgeStyle>('cableStayed');
  const [surfaceType, setSurfaceType] = useState<SurfaceType>('tile');
  const [surfaceBrushRadius, setSurfaceBrushRadius] = useState<number>(16);

  // Phase 4 UI状態
  const [trafficViewMode, setTrafficViewMode] = useState<TrafficViewMode>('none');
  const [selectedServiceSpecId, setSelectedServiceSpecId] = useState<string>('elec_wind');
  const [selectedParkingType, setSelectedParkingType] =
    useState<ParkingFacilityType>('surface_lot');
  const [districtRadius, setDistrictRadius] = useState<number>(95);

  // Phase 5 UI状態
  const [infoviewOpen, setInfoviewOpen] = useState<boolean>(false);
  const [photoMode, setPhotoMode] = useState<PhotoModeSettings>({
    enabled: false,
    exposure: 1.0,
    saturation: 1.0,
    contrast: 1.0,
    vignette: 0.2,
    fov: 48,
    timeFreeze: false,
  });

  const [hudHidden, setHudHidden] = useState<boolean>(false);
  const [keyModalOpen, setKeyModalOpen] = useState<boolean>(false);
  const [saveModalOpen, setSaveModalOpen] = useState<boolean>(false);
  const [hasLocalSave, setHasLocalSave] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(STORAGE_CITY_KEY));
    } catch {
      return false;
    }
  });

  const [snapshot, setSnapshot] = useState<EngineUiSnapshot>(() => {
    const initTiles = generateMapTiles();
    const initUtility = evaluateUtilityAndServiceNetworks({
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
    const initLedger = computeEconomy2Ledger({
      zonedBuildings: [],
      specializedAreas: [],
      services: [],
      parkingLots: [],
      districts: [],
      mapTiles: initTiles,
      taxRates: DEFAULT_TAX_RATES,
      serviceBudgets: { ...DEFAULT_SERVICE_BUDGETS },
      utilityFees: DEFAULT_UTILITY_FEES,
      utilityReport: initUtility,
      serviceImportEnabled: false,
      loanBalance: 0,
      populationTotal: 0,
      isOvercastWeather: false,
    });
    return {
      treasury: 500000,
      xp: 0,
      milestoneLevel: 0,
      firstRoadBuilt: false,
      unlockedRoadIds: ['local_2lane'],
      segmentCount: 0,
      nodeCount: 0,
      roundaboutCount: 0,
      zoneCellCount: 0,
      zonedBuildingCount: 0,
      populationTotal: 0,
      jobsTotal: 0,
      soilReserve: 12000,
      landValueBoost: 0,
      flattenTargetY: null,
      vegetationCount: 0,
      pedestrianPathCount: 0,
      surfacePatchCount: 0,
      specializedAreaCount: 0,
      selectedBuilding: null,
      vehicleCount: 0,
      accidentCount: 0,
      overallFlowPercent: 100,
      serviceCount: 0,
      parkingCount: 0,
      districtCount: 0,
      devPointsAvailable: 0,
      devPointsSpent: 0,
      unlockedDevTreeIds: [],
      loanBalance: 0,
      ownedTileCount: initTiles.filter((t) => t.owned).length,
      tilePermitsTotal: 4,
      utilityReport: initUtility,
      economyLedger: initLedger,
      selectedService: null,
      mapTiles: initTiles,
      parkingLots: [],
      dateLabel: '2026/04/01',
      weather: computeWeatherState({
        rawSeason: 'spring',
        climate: 'temperate',
        timeOfDay: 10.5,
        southernHemisphere: false,
        override: 'auto',
      }),
      southernHemisphere: false,
      weatherOverride: 'auto',
      activeInfoviewId: 'none',
      showWindArrows: false,
      showWaterFlowArrows: false,
      rciDemand: computeRciDemand({
        populationTotal: 0,
        jobsTotal: 0,
        taxAvgRes: 10,
        taxCom: 10,
        taxInd: 10,
        taxOff: 10,
        utilityReport: initUtility,
        zonedBuildings: [],
      }),
      cityWarnings: [],
      chirper: createInitialChirper('2026/04/01'),
      notifications: [],
      eventJournal: [],
      followedCitizens: generateSeedCitizens(),
      landmarks: [],
      disasters: [],
      totalDisasterRepairPaid: 0,
      selectedVehicle: null,
      selectedCitizen: null,
      timeOfDay: 10.5,
      season: 'spring',
      climate: 'temperate',
      draftPointsCount: 0,
      hoverLengthMeters: 0,
      hoverLengthUnits: 0,
      hoverAngleDeg: null,
      hoverCost: 0,
      activeSnaps: [],
      statusMessage: null,
      isSoftwareGl: false,
    };
  });

  const initialConfigRef = useRef<ToolInteractionConfig>({
    activeTool,
    drawMode,
    roadTypeId,
    elevationMode,
    elevationOffset,
    upgrades,
    replaceAlignment,
    roundaboutSize,
    roundaboutDecoration,
    snapSettings,
    showContours,
    simSpeed,
    autoDayNight,
    bloomEnabled,
    aoEnabled,
    zoneTheme,
    zoneBrushMode,
    zoneSubtype,
    terraformMode,
    terraformBrushSize,
    terraformStrength,
    terraformInvert,
    vegetationSpecies,
    vegetationMode,
    vegetationBrushRadius,
    pedestrianBridgeStyle,
    surfaceType,
    surfaceBrushRadius,
    trafficViewMode,
    selectedServiceSpecId,
    selectedParkingType,
    districtRadius,
  });

  // WebGL & 3Dエンジンを1度だけマウント初期化
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    try {
      const engine = new CityEngine(
        container,
        initialConfigRef.current,
        keyBindings,
        (nextSnap) => setSnapshot(nextSnap),
        (lost) => setContextLost(lost)
      );
      engineRef.current = engine;

      // ローカル自動復元（保存済み都市があれば復元）
      try {
        const saved = localStorage.getItem(STORAGE_CITY_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as CitySaveData;
          engine.graph.importSaveData(parsed);
          engine.syncAllVisualsFromGraph();
        }
      } catch {
        // ignore corrupted local save
      }

      return () => {
        engine.dispose();
        engineRef.current = null;
      };
    } catch (err) {
      setBootError(
        err instanceof Error
          ? err.message
          : 'WebGLの初期化に失敗しました。ブラウザのハードウェアアクセラレーションを確認してください。'
      );
      return undefined;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // UI設定変更をCityEngineへ同期
  useEffect(() => {
    engineRef.current?.updateConfig({
      activeTool,
      drawMode,
      roadTypeId,
      elevationMode,
      elevationOffset,
      upgrades,
      replaceAlignment,
      roundaboutSize,
      roundaboutDecoration,
      snapSettings,
      showContours,
      simSpeed,
      autoDayNight,
      bloomEnabled,
      aoEnabled,
      zoneTheme,
      zoneBrushMode,
      zoneSubtype,
      terraformMode,
      terraformBrushSize,
      terraformStrength,
      terraformInvert,
      vegetationSpecies,
      vegetationMode,
      vegetationBrushRadius,
      pedestrianBridgeStyle,
      surfaceType,
      surfaceBrushRadius,
      trafficViewMode,
      selectedServiceSpecId,
      selectedParkingType,
      districtRadius,
    });
  }, [
    activeTool,
    drawMode,
    roadTypeId,
    elevationMode,
    elevationOffset,
    upgrades,
    replaceAlignment,
    roundaboutSize,
    roundaboutDecoration,
    snapSettings,
    showContours,
    simSpeed,
    autoDayNight,
    bloomEnabled,
    aoEnabled,
    zoneTheme,
    zoneBrushMode,
    zoneSubtype,
    terraformMode,
    terraformBrushSize,
    terraformStrength,
    terraformInvert,
    vegetationSpecies,
    vegetationMode,
    vegetationBrushRadius,
    pedestrianBridgeStyle,
    surfaceType,
    surfaceBrushRadius,
    trafficViewMode,
    selectedServiceSpecId,
    selectedParkingType,
    districtRadius,
  ]);

  // Photo Mode設定をCityEngineへ同期
  useEffect(() => {
    engineRef.current?.applyPhotoModeToScene(photoMode);
  }, [photoMode]);

  // キーバインド同期＆ホットキー処理
  useEffect(() => {
    engineRef.current?.cameraCtrl.setKeyBindings(keyBindings);
    try {
      localStorage.setItem(STORAGE_KEYS_KEY, JSON.stringify(keyBindings));
    } catch {
      // ignore
    }
  }, [keyBindings]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement &&
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)
      ) {
        return;
      }
      if (keyModalOpen || saveModalOpen) return;

      if (e.code === keyBindings.elevateUp) {
        e.preventDefault();
        setElevationOffset((v) => {
          const next = Math.min(40, v + 5);
          if (next > 0 && elevationMode === 'ground') setElevationMode('elevated');
          return next;
        });
      } else if (e.code === keyBindings.elevateDown) {
        e.preventDefault();
        setElevationOffset((v) => {
          const next = Math.max(-30, v - 5);
          if (next < -4) setElevationMode('tunnel');
          else if (next === 0 && elevationMode !== 'ground') setElevationMode('ground');
          return next;
        });
      } else if (e.code === keyBindings.togglePause) {
        e.preventDefault();
        setSimSpeed((s) => (s === 0 ? 1 : 0));
      } else if (e.code === keyBindings.speed1) {
        setSimSpeed(1);
      } else if (e.code === keyBindings.speed2) {
        setSimSpeed(2);
      } else if (e.code === keyBindings.speed3) {
        setSimSpeed(3);
      } else if (e.code === keyBindings.bulldoze) {
        setActiveTool((t) => (t === 'bulldoze' ? 'road' : 'bulldoze'));
      } else if (e.code === keyBindings.toggleAllSnap) {
        setSnapSettings((s) => ({ ...s, allEnabled: !s.allEnabled }));
      } else if (e.code === keyBindings.toggleContours) {
        setShowContours((c) => !c);
      } else if (e.code === keyBindings.cancelTool) {
        if (snapshot.draftPointsCount > 0) {
          engineRef.current?.clearDraft();
        } else {
          setActiveTool((t) => (t === 'inspect' ? 'road' : 'inspect'));
        }
      } else if (e.code === 'KeyH') {
        setHudHidden((h) => !h);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keyBindings, keyModalOpen, saveModalOpen, elevationMode, snapshot.draftPointsCount]);

  const blurClass = snapshot.isSoftwareGl ? '' : 'gpu-blur';

  const visibleRoads = useMemo(
    () => ROAD_TYPES.filter((r) => r.hierarchy === hierarchyTab),
    [hierarchyTab]
  );

  const toggleSnap = (key: keyof SnapSettings) => {
    setSnapSettings((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSaveLocal = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const data = engine.graph.exportSaveData();
    localStorage.setItem(STORAGE_CITY_KEY, JSON.stringify(data));
    setHasLocalSave(true);
  }, []);

  const handleLoadLocal = useCallback((): boolean => {
    const engine = engineRef.current;
    if (!engine) return false;
    const raw = localStorage.getItem(STORAGE_CITY_KEY);
    if (!raw) return false;
    const res = engine.graph.importSaveData(JSON.parse(raw) as CitySaveData);
    if (res.ok) engine.syncAllVisualsFromGraph();
    return res.ok;
  }, []);

  const handleImportSaveData = useCallback((data: CitySaveData) => {
    const engine = engineRef.current;
    if (!engine) return { ok: false, error: 'エンジン未初期化' };
    const res = engine.graph.importSaveData(data);
    if (res.ok) engine.syncAllVisualsFromGraph();
    return res;
  }, []);

  const handleResetCity = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.graph.clearAll();
    setRoadTypeId('local_2lane');
    setHierarchyTab('local');
    engine.syncAllVisualsFromGraph();
  }, []);

  return (
    <div
      className="cs2-app-root fixed inset-0 w-screen h-screen overflow-hidden"
      data-city-roads={snapshot.segmentCount}
      data-first-road-built={snapshot.firstRoadBuilt ? 'true' : 'false'}
      data-contours={showContours ? 'on' : 'off'}
      data-season={snapshot.season}
      data-zone-cells={snapshot.zoneCellCount}
      data-zoned-buildings={snapshot.zonedBuildingCount}
      data-soil={snapshot.soilReserve}
      data-vegetation={snapshot.vegetationCount}
      data-pedestrian-paths={snapshot.pedestrianPathCount}
      data-surfaces={snapshot.surfacePatchCount}
      data-vehicles={snapshot.vehicleCount}
      data-flow-percent={snapshot.overallFlowPercent}
      data-services={snapshot.serviceCount}
      data-power-mw={snapshot.utilityReport.powerProducedMw}
      data-milestone={snapshot.milestoneLevel}
      data-dev-points={snapshot.devPointsAvailable}
      data-owned-tiles={snapshot.ownedTileCount}
      data-infoview={snapshot.activeInfoviewId}
      data-wind-arrows={snapshot.showWindArrows ? 'on' : 'off'}
      data-water-arrows={snapshot.showWaterFlowArrows ? 'on' : 'off'}
      data-disasters={snapshot.disasters.length}
      data-chirper={snapshot.chirper.length}
      data-journal={snapshot.eventJournal.length}
      data-warnings={snapshot.cityWarnings.length}
      data-date={snapshot.dateLabel}
      data-temp-c={snapshot.weather.temperatureC}
      data-landmarks={snapshot.landmarks.length}
    >
      {/* 1. 隔離された3D WebGLキャンバスコンテナ（背景全面 fixed inset-0 z-0 ＋ Photo Modeフィルター適用） */}
      <div
        ref={mountRef}
        className="cs2-canvas-layer fixed inset-0 z-0 w-full h-full"
        data-testid="city-canvas-mount"
        style={
          photoMode.enabled
            ? {
                filter: `saturate(${photoMode.saturation}) contrast(${photoMode.contrast})`,
              }
            : undefined
        }
      />

      {/* Photo Mode 周辺減光ビネット */}
      {photoMode.enabled && photoMode.vignette > 0 && (
        <div
          className="cs2-vignette-layer pointer-events-none fixed inset-0 z-[5]"
          style={{
            background: `radial-gradient(circle, rgba(0,0,0,0) 48%, rgba(0,0,0,${photoMode.vignette}) 100%)`,
          }}
        />
      )}

      {/* WebGL エラー / コンテキスト喪失フォールバック */}
      {(bootError || contextLost) && (
        <div
          className="cs2-error-overlay fixed inset-0 z-50 flex items-center justify-center bg-[#0e1319]/95 p-6"
          role="alert"
        >
          <div className="cs2-panel max-w-md rounded-xl p-6 text-slate-100">
            <h1 className="text-lg font-semibold text-rose-400">
              {contextLost ? 'WebGLコンテキストが失われました' : '3Dレンダラー起動エラー'}
            </h1>
            <p className="mt-2 text-sm text-slate-300 leading-relaxed">
              {bootError ||
                'GPUまたはブラウザのグラフィックコンテキストが中断されました。ページを再読み込みして復旧してください。'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
            >
              再読み込みして復旧
            </button>
          </div>
        </div>
      )}

      {/* HUD非表示時の復帰ボタン */}
      {hudHidden && (
        <button
          type="button"
          onClick={() => setHudHidden(false)}
          className={`cs2-panel cs2-hud-restore ${blurClass} fixed top-3 right-3 z-25 px-3 py-1.5 rounded-lg text-xs text-slate-100 flex items-center gap-1.5 cursor-pointer`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>HUD表示 (H)</span>
        </button>
      )}

      {!hudHidden && (
        <>
          {/* 2. トップバー（情報ビュー・資金・月次収支・人口・6本RCI需要バー・マイルストーン進捗・日付/速度・環境） */}
          <header
            className={`cs2-panel cs2-topbar ${blurClass} fixed top-3 left-3 right-3 z-20 rounded-xl px-3 py-1.5 flex items-center justify-between gap-2.5 text-xs`}
          >
            <div className="flex items-center gap-2.5 shrink-0">
              {/* 左上インフォビューボタン */}
              <button
                type="button"
                data-testid="btn-infoviews"
                onClick={() => setInfoviewOpen((v) => !v)}
                className={`px-2 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                  infoviewOpen || snapshot.activeInfoviewId !== 'none'
                    ? 'bg-sky-600 border-sky-300 text-white'
                    : 'bg-white/10 border-white/15 text-slate-200 hover:bg-white/15'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>情報ビュー</span>
              </button>

              <span className="text-slate-300 whitespace-nowrap">
                <strong className="text-emerald-300 tabular-nums">₡{snapshot.treasury.toLocaleString()}</strong>
                <span className={`ml-1 text-[10px] tabular-nums ${snapshot.economyLedger.netBalance >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  ({snapshot.economyLedger.netBalance >= 0 ? '+' : ''}₡{snapshot.economyLedger.netBalance.toLocaleString()})
                </span>
              </span>

              <span className="text-slate-300 whitespace-nowrap tabular-nums text-[11px]">
                人口 <strong className="text-white">{snapshot.populationTotal}</strong>
              </span>

              {/* 6本RCI需要バー（住宅3段階・商業・工業・オフィス） */}
              <div
                data-testid="rci-demand-bars"
                title="RCI需要: 住低/住中/住高(緑) · 商(青) · 工(黄橙) · オフィス(紫)"
                className="flex items-end gap-0.5 h-6 px-1.5 py-0.5 rounded bg-black/30 border border-white/10"
              >
                {[
                  { v: snapshot.rciDemand.resLow, cls: 'bg-emerald-400', label: '住宅(低)' },
                  { v: snapshot.rciDemand.resMedium, cls: 'bg-emerald-500', label: '住宅(中)' },
                  { v: snapshot.rciDemand.resHigh, cls: 'bg-green-300', label: '住宅(高)' },
                  { v: snapshot.rciDemand.commercial, cls: 'bg-sky-400', label: '商業' },
                  { v: snapshot.rciDemand.industrial, cls: 'bg-amber-400', label: '工業' },
                  { v: snapshot.rciDemand.office, cls: 'bg-purple-400', label: 'オフィス' },
                ].map((bar) => (
                  <div key={bar.label} className="w-1.5 h-full bg-white/10 rounded-sm overflow-hidden flex items-end">
                    <div className={`w-full ${bar.cls}`} style={{ height: `${Math.max(8, bar.v)}%` }} />
                  </div>
                ))}
              </div>

              {/* マイルストーン進捗バー */}
              {(() => {
                const lv = snapshot.milestoneLevel;
                const prevXp = lv > 0 ? Math.round(160 * lv + 45 * lv * lv) : 0;
                const nextXp = lv < 20 ? Math.round(160 * (lv + 1) + 45 * (lv + 1) * (lv + 1)) : prevXp;
                const pct = nextXp > prevXp ? Math.min(100, Math.max(0, Math.round(((snapshot.xp - prevXp) / (nextXp - prevXp)) * 100))) : 100;
                return (
                  <div className="hidden xl:flex items-center gap-1.5 whitespace-nowrap">
                    <span className="text-[10px] font-semibold text-amber-300 tabular-nums">Lv.{lv}</span>
                    <div className="w-14 h-2 bg-white/10 rounded-full overflow-hidden border border-white/10">
                      <div className="h-full bg-amber-400" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })()}

              <span className="text-[10px] text-slate-300 font-mono tabular-nums whitespace-nowrap hidden lg:inline">
                {snapshot.dateLabel} · {snapshot.weather.temperatureC}°C
              </span>
            </div>

            <div className="flex items-center gap-2 justify-end">
              {/* 時刻・昼夜サイクル */}
              <div className="flex items-center gap-1.5 bg-black/25 px-2 py-1 rounded-lg border border-white/10">
                <Sun className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span className="tabular-nums w-10 text-center font-mono text-[11px]">
                  {formatClock(snapshot.timeOfDay)}
                </span>
                <input
                  type="range"
                  aria-label="時刻スライダー"
                  min={0}
                  max={23.9}
                  step={0.1}
                  value={snapshot.timeOfDay}
                  onChange={(e) => {
                    const t = parseFloat(e.target.value);
                    engineRef.current?.setTimeAndSeason(t, snapshot.season, snapshot.climate);
                  }}
                  className="w-20 accent-sky-400 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => setAutoDayNight((v) => !v)}
                  className={`px-2 py-0.5 rounded text-[11px] whitespace-nowrap cursor-pointer ${
                    autoDayNight ? 'bg-sky-600 text-white' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  自動昼夜
                </button>
              </div>

              {/* 速度 */}
              <div className="flex items-center gap-0.5 bg-black/25 p-0.5 rounded-lg border border-white/10">
                <button
                  type="button"
                  aria-label="一時停止"
                  onClick={() => setSimSpeed(0)}
                  className={`px-2 py-1 rounded text-[11px] cursor-pointer ${
                    simSpeed === 0 ? 'bg-amber-500 text-slate-950 font-semibold' : 'text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <Pause className="w-3 h-3" />
                </button>
                {([1, 2, 3] as const).map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => setSimSpeed(sp)}
                    className={`px-2 py-0.5 rounded text-[11px] tabular-nums cursor-pointer ${
                      simSpeed === sp ? 'bg-sky-600 text-white font-semibold' : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {sp}x
                  </button>
                ))}
              </div>

              {/* 季節 & 気候 */}
              <select
                aria-label="季節選択"
                value={snapshot.season}
                onChange={(e) =>
                  engineRef.current?.setTimeAndSeason(
                    snapshot.timeOfDay,
                    e.target.value as Season,
                    snapshot.climate
                  )
                }
                className="bg-slate-900/90 border border-white/15 rounded-md px-2 py-1 text-xs text-slate-100 cursor-pointer"
              >
                <option value="spring">春 (Spring)</option>
                <option value="summer">夏 (Summer)</option>
                <option value="autumn">秋 (Autumn)</option>
                <option value="winter">冬 (Winter)</option>
              </select>

              <select
                aria-label="気候選択"
                value={snapshot.climate}
                onChange={(e) =>
                  engineRef.current?.setTimeAndSeason(
                    snapshot.timeOfDay,
                    snapshot.season,
                    e.target.value as ClimateType
                  )
                }
                className="bg-slate-900/90 border border-white/15 rounded-md px-2 py-1 text-xs text-slate-100 cursor-pointer"
              >
                <option value="temperate">温帯</option>
                <option value="continental">大陸性</option>
                <option value="polar">極地</option>
              </select>

              {!snapshot.isSoftwareGl && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !(bloomEnabled && aoEnabled);
                    setBloomEnabled(next);
                    setAoEnabled(next);
                  }}
                  className={`px-2.5 py-1 rounded-md border text-xs flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                    bloomEnabled
                      ? 'bg-sky-600/80 border-sky-400 text-white'
                      : 'bg-white/5 border-white/15 text-slate-300'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Bloom/AO</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => engineRef.current?.cameraCtrl.resetView()}
                aria-label="カメラ視点リセット"
                className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/15 border border-white/15 text-xs flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>視点</span>
              </button>

              <button
                type="button"
                onClick={() => setKeyModalOpen(true)}
                className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/15 border border-white/15 text-xs flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Keyboard className="w-3.5 h-3.5" />
                <span>キー設定</span>
              </button>

              <button
                type="button"
                onClick={() => setSaveModalOpen(true)}
                className="px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>保存 / 出力</span>
              </button>

              <button
                type="button"
                aria-label="HUDを隠す"
                onClick={() => setHudHidden(true)}
                className="p-1.5 rounded-md bg-white/10 hover:bg-white/15 border border-white/15 text-slate-300 cursor-pointer"
              >
                <EyeOff className="w-3.5 h-3.5" />
              </button>
            </div>
          </header>

          {/* 3. 左カラム：機能モード切替レール (Phase 1〜5 全15モード) */}
          <aside
            className={`cs2-panel cs2-left-rail ${blurClass} fixed top-[66px] left-3 z-20 w-[324px] max-h-[calc(100vh-188px)] overflow-y-auto rounded-xl p-3 flex flex-col gap-3 text-xs`}
          >
            {/* ツールカテゴリ切替レール (Phase 1〜5 統合15モード) */}
            <div className="grid grid-cols-5 gap-1 bg-black/35 p-1 rounded-lg border border-white/10">
              {(
                [
                  { id: 'road', label: '道路', icon: Route },
                  { id: 'zone', label: '区画', icon: Building2 },
                  { id: 'terraform', label: '地形', icon: Mountain },
                  { id: 'vegetation', label: '植生', icon: Trees },
                  { id: 'pedestrian', label: '歩道', icon: Footprints },
                  { id: 'surface', label: '塗面', icon: PaintBucket },
                  { id: 'service', label: '施設', icon: Zap },
                  { id: 'parking', label: '駐車', icon: Car },
                  { id: 'district', label: '地区', icon: MapIcon },
                  { id: 'economy', label: '経済', icon: Coins },
                  { id: 'progression', label: '進行', icon: Award },
                  { id: 'park', label: '公園', icon: Trees },
                  { id: 'signature', label: '署名', icon: Landmark },
                  { id: 'photomode', label: '撮影', icon: Camera },
                  { id: 'inspect', label: '詳細', icon: Layers },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const isActive =
                  activeTool === item.id ||
                  (item.id === 'road' && activeTool === 'roundabout') ||
                  (item.id === 'service' && activeTool === 'powerline');
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.label}
                    onClick={() => setActiveTool(item.id)}
                    className={`py-1.5 px-0.5 rounded flex flex-col items-center justify-center gap-0.5 text-[10px] cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-sky-600 text-white font-semibold'
                        : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {activeTool === 'park' || activeTool === 'signature' || activeTool === 'photomode' ? (
              <Phase5LeftPanel
                mode={activeTool}
                landmarks={snapshot.landmarks}
                weather={snapshot.weather}
                southernHemisphere={snapshot.southernHemisphere}
                weatherOverride={snapshot.weatherOverride}
                disasters={snapshot.disasters}
                totalDisasterRepairPaid={snapshot.totalDisasterRepairPaid}
                photoMode={photoMode}
                onSelectPlacementTool={(t) => setActiveTool(t)}
                onChangeWeatherControls={(southern, override) =>
                  engineRef.current?.setWeatherControls(southern, override)
                }
                onTriggerDisaster={(type) => engineRef.current?.triggerDisasterFromUi(type)}
                onChangePhotoMode={setPhotoMode}
              />
            ) : activeTool === 'service' ||
            activeTool === 'powerline' ||
            activeTool === 'parking' ||
            activeTool === 'district' ||
            activeTool === 'economy' ||
            activeTool === 'progression' ? (
              <Phase4Panels
                activeTool={activeTool}
                treasury={snapshot.treasury}
                xp={snapshot.xp}
                milestoneLevel={snapshot.milestoneLevel}
                devPointsAvailable={snapshot.devPointsAvailable}
                devPointsSpent={snapshot.devPointsSpent}
                unlockedDevTreeIds={snapshot.unlockedDevTreeIds}
                loanBalance={snapshot.loanBalance}
                ownedTileCount={snapshot.ownedTileCount}
                tilePermitsTotal={snapshot.tilePermitsTotal}
                trafficViewMode={trafficViewMode}
                onChangeTrafficViewMode={setTrafficViewMode}
                vehicleCount={snapshot.vehicleCount}
                accidentCount={snapshot.accidentCount}
                overallFlowPercent={snapshot.overallFlowPercent}
                selectedParkingType={selectedParkingType}
                onChangeSelectedParkingType={setSelectedParkingType}
                parkingLots={snapshot.parkingLots}
                streetParkingFeeDefault={engineRef.current?.graph.streetParkingFeeDefault ?? 0}
                onChangeStreetParkingFeeDefault={(fee) => {
                  if (!engineRef.current) return;
                  engineRef.current.graph.streetParkingFeeDefault = fee;
                  engineRef.current.refreshPhase4FromUi();
                }}
                onChangeParkingLotFee={(lotId, fee) => {
                  if (!engineRef.current) return;
                  const lot = engineRef.current.graph.parkingLots.find((p) => p.id === lotId);
                  if (lot) lot.feePerHour = fee;
                  engineRef.current.refreshPhase4FromUi();
                }}
                onTriggerTestAccident={() => {
                  engineRef.current?.graph.triggerManualAccident();
                  engineRef.current?.refreshPhase4FromUi();
                }}
                selectedServiceSpecId={selectedServiceSpecId}
                onChangeSelectedServiceSpecId={(id) => {
                  setSelectedServiceSpecId(id);
                  setActiveTool('service');
                }}
                onSwitchToPowerLineTool={() =>
                  setActiveTool((t) => (t === 'powerline' ? 'service' : 'powerline'))
                }
                services={engineRef.current?.graph.services ?? []}
                selectedService={snapshot.selectedService}
                utilityReport={snapshot.utilityReport}
                onUpgradeService={(svcId, upId) => {
                  engineRef.current?.graph.upgradeServiceBuilding(svcId, upId);
                  engineRef.current?.refreshPhase4FromUi();
                }}
                onToggleServiceDistrictRestrict={(svcId) => {
                  const sv = engineRef.current?.graph.services.find((s) => s.id === svcId);
                  if (sv) sv.restrictedToDistrict = !sv.restrictedToDistrict;
                  engineRef.current?.refreshPhase4FromUi();
                }}
                districts={engineRef.current?.graph.districts ?? []}
                districtRadius={districtRadius}
                onChangeDistrictRadius={setDistrictRadius}
                onUpdateDistrictPolicy={(dId, patch) => {
                  engineRef.current?.graph.updateDistrictPolicy(dId, patch);
                  engineRef.current?.refreshPhase4FromUi();
                }}
                economyLedger={snapshot.economyLedger}
                taxRates={engineRef.current?.graph.taxRates ?? DEFAULT_TAX_RATES}
                onChangeTaxRates={(next) => {
                  if (!engineRef.current) return;
                  engineRef.current.graph.taxRates = next;
                  engineRef.current.refreshPhase4FromUi();
                }}
                serviceBudgets={engineRef.current?.graph.serviceBudgets ?? DEFAULT_SERVICE_BUDGETS}
                onChangeServiceBudget={(cat, pct) => {
                  if (!engineRef.current) return;
                  engineRef.current.graph.serviceBudgets[cat] = pct;
                  engineRef.current.refreshPhase4FromUi();
                }}
                utilityFees={engineRef.current?.graph.utilityFees ?? DEFAULT_UTILITY_FEES}
                onChangeUtilityFees={(next) => {
                  if (!engineRef.current) return;
                  engineRef.current.graph.utilityFees = next;
                  engineRef.current.refreshPhase4FromUi();
                }}
                serviceImportEnabled={engineRef.current?.graph.serviceImportEnabled ?? false}
                onToggleServiceImport={() => {
                  if (!engineRef.current) return;
                  engineRef.current.graph.serviceImportEnabled =
                    !engineRef.current.graph.serviceImportEnabled;
                  engineRef.current.refreshPhase4FromUi();
                }}
                onBorrowLoan={(amt) => {
                  engineRef.current?.graph.borrowLoan(amt);
                  engineRef.current?.refreshPhase4FromUi();
                }}
                onRepayLoan={(amt) => {
                  engineRef.current?.graph.repayLoan(amt);
                  engineRef.current?.refreshPhase4FromUi();
                }}
                onUnlockDevNode={(nodeId) => {
                  engineRef.current?.graph.unlockDevTreeNode(nodeId);
                  engineRef.current?.refreshPhase4FromUi();
                }}
                mapTiles={snapshot.mapTiles}
                onPurchaseTiles={(tileIds) => {
                  engineRef.current?.graph.purchaseMapTiles(tileIds);
                  engineRef.current?.refreshPhase4FromUi();
                }}
              />
            ) : activeTool !== 'road' && activeTool !== 'roundabout' && activeTool !== 'bulldoze' ? (
              <Phase3Panels
                activeTool={activeTool}
                zoneCategory={zoneCategory}
                onChangeZoneCategory={setZoneCategory}
                zoneTheme={zoneTheme}
                onChangeZoneTheme={setZoneTheme}
                zoneBrushMode={zoneBrushMode}
                onChangeZoneBrushMode={setZoneBrushMode}
                zoneSubtype={zoneSubtype}
                onChangeZoneSubtype={setZoneSubtype}
                milestoneLevel={snapshot.milestoneLevel}
                zoneCellCount={snapshot.zoneCellCount}
                zonedBuildingCount={snapshot.zonedBuildingCount}
                landValueBoost={snapshot.landValueBoost}
                onChangeLandValueBoost={(boost) => engineRef.current?.setLandValueBoost(boost)}
                onAdvanceGrowth={() => engineRef.current?.advanceGrowthManually(6)}
                terraformMode={terraformMode}
                onChangeTerraformMode={setTerraformMode}
                terraformBrushSize={terraformBrushSize}
                onChangeTerraformBrushSize={setTerraformBrushSize}
                terraformStrength={terraformStrength}
                onChangeTerraformStrength={setTerraformStrength}
                terraformInvert={terraformInvert}
                onChangeTerraformInvert={setTerraformInvert}
                soilReserve={snapshot.soilReserve}
                flattenTargetY={snapshot.flattenTargetY}
                vegetationSpecies={vegetationSpecies}
                onChangeVegetationSpecies={setVegetationSpecies}
                vegetationMode={vegetationMode}
                onChangeVegetationMode={setVegetationMode}
                vegetationBrushRadius={vegetationBrushRadius}
                onChangeVegetationBrushRadius={setVegetationBrushRadius}
                vegetationCount={snapshot.vegetationCount}
                pedestrianDrawMode={drawMode}
                onChangePedestrianDrawMode={setDrawMode}
                pedestrianElevationMode={elevationMode}
                onChangePedestrianElevationMode={setElevationMode}
                pedestrianElevationOffset={elevationOffset}
                onChangePedestrianElevationOffset={setElevationOffset}
                pedestrianBridgeStyle={pedestrianBridgeStyle}
                onChangePedestrianBridgeStyle={setPedestrianBridgeStyle}
                pedestrianPathCount={snapshot.pedestrianPathCount}
                surfaceType={surfaceType}
                onChangeSurfaceType={setSurfaceType}
                surfaceBrushRadius={surfaceBrushRadius}
                onChangeSurfaceBrushRadius={setSurfaceBrushRadius}
                surfacePatchCount={snapshot.surfacePatchCount}
                selectedBuilding={snapshot.selectedBuilding}
                selectedService={snapshot.selectedService}
                onUpgradeService={(svcId, upId) => {
                  engineRef.current?.graph.upgradeServiceBuilding(svcId, upId);
                  engineRef.current?.refreshPhase4FromUi();
                }}
                onToggleServiceDistrictRestrict={(svcId) => {
                  const sv = engineRef.current?.graph.services.find((s) => s.id === svcId);
                  if (sv) sv.restrictedToDistrict = !sv.restrictedToDistrict;
                  engineRef.current?.refreshPhase4FromUi();
                }}
              />
            ) : (
              <>
                {/* 道路階層タブ */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="font-semibold text-slate-200 flex items-center gap-1.5 whitespace-nowrap">
                  <Route className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  道路階層
                </span>
                {!snapshot.firstRoadBuilt && (
                  <span className="text-[11px] text-amber-300 whitespace-nowrap">初回建設で全解放</span>
                )}
              </div>

              <div className="grid grid-cols-4 gap-1 bg-black/30 p-1 rounded-lg border border-white/10">
                {HIERARCHY_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setHierarchyTab(tab.id);
                      setActiveTool('road');
                      const firstUnlocked = ROAD_TYPES.find(
                        (r) => r.hierarchy === tab.id && snapshot.unlockedRoadIds.includes(r.id)
                      );
                      if (firstUnlocked) setRoadTypeId(firstUnlocked.id);
                    }}
                    className={`py-1 px-1 rounded text-[11px] text-center transition-colors cursor-pointer ${
                      hierarchyTab === tab.id && activeTool === 'road'
                        ? 'bg-sky-600 text-white font-semibold'
                        : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <div>{tab.label}</div>
                    <div className="text-[9px] opacity-80">{tab.speed}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* 道路種別リスト */}
            {activeTool !== 'roundabout' ? (
              <div className="flex flex-col gap-1.5">
                {visibleRoads.map((spec) => {
                  const unlocked = snapshot.unlockedRoadIds.includes(spec.id);
                  const selected = roadTypeId === spec.id && activeTool === 'road';
                  return (
                    <button
                      key={spec.id}
                      type="button"
                      disabled={!unlocked}
                      onClick={() => {
                        setRoadTypeId(spec.id);
                        setActiveTool('road');
                      }}
                      className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors ${
                        !unlocked
                          ? 'bg-black/20 border-white/5 text-slate-500 cursor-not-allowed'
                          : selected
                          ? 'bg-sky-600/35 border-sky-400 text-white cursor-pointer'
                          : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium flex items-center gap-1.5">
                          {!unlocked && <Lock className="w-3 h-3 text-amber-400" />}
                          {spec.nameJa}
                        </span>
                        <span className="text-[11px] tabular-nums text-sky-300">
                          {spec.speedLimitKmh} km/h · ₡{spec.costPerMeter}/m
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-400 flex items-center justify-between">
                        <span>
                          {spec.lanesTotal}車線 ({spec.widthMeters}m / {spec.widthMeters / 8}u)
                        </span>
                        <span>
                          {spec.oneWay ? '一方通行(逆走不可)' : '双方向'} ·{' '}
                          {spec.allowsZoning ? '区画可' : '区画不可'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              /* ラウンドアバウト設定パネル */
              <div className="flex flex-col gap-2.5 bg-black/20 p-2.5 rounded-lg border border-white/10">
                <div className="font-medium text-sky-300">ラウンドアバウト設定（交差点クリックで設置）</div>
                <div>
                  <div className="text-[11px] text-slate-400 mb-1">サイズ（小径ほど減速大・流入車線自動適応）</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'small', label: '小 (25km/h)' },
                        { id: 'medium', label: '中 (35km/h)' },
                        { id: 'large', label: '大 (45km/h)' },
                      ] as const
                    ).map((sz) => (
                      <button
                        key={sz.id}
                        type="button"
                        onClick={() => setRoundaboutSize(sz.id)}
                        className={`py-1.5 rounded border text-[11px] cursor-pointer ${
                          roundaboutSize === sz.id
                            ? 'bg-sky-600 border-sky-400 text-white'
                            : 'bg-white/5 border-white/10 text-slate-300'
                        }`}
                      >
                        {sz.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400 mb-1">中央装飾（3種）</div>
                  <div className="flex flex-col gap-1">
                    {(
                      [
                        { id: 'grass', label: '芝生のみ' },
                        { id: 'trees', label: '樹木と低木（防音）' },
                        { id: 'concrete', label: 'コンクリート＋植栽' },
                      ] as const
                    ).map((dec) => (
                      <button
                        key={dec.id}
                        type="button"
                        onClick={() => setRoundaboutDecoration(dec.id)}
                        className={`py-1.5 px-2.5 rounded border text-left text-[11px] cursor-pointer ${
                          roundaboutDecoration === dec.id
                            ? 'bg-sky-600 border-sky-400 text-white'
                            : 'bg-white/5 border-white/10 text-slate-300'
                        }`}
                      >
                        {dec.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 高度・地形統合モード */}
            <div className="pt-2 border-t border-white/10">
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-medium text-slate-300">高度・地形統合</span>
                <span className="tabular-nums text-sky-300 font-mono">
                  {elevationOffset >= 0 ? `+${elevationOffset}m` : `${elevationOffset}m`}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {ELEVATION_MODES.map((em) => (
                  <button
                    key={em.id}
                    type="button"
                    onClick={() => {
                      setElevationMode(em.id);
                      if (em.id === 'ground' || em.id === 'quay') setElevationOffset(0);
                      else if (em.id === 'elevated' && elevationOffset < 7.5) setElevationOffset(10);
                      else if (em.id === 'tunnel' && elevationOffset > -5) setElevationOffset(-10);
                    }}
                    className={`py-1 rounded border text-[10px] text-center cursor-pointer ${
                      elevationMode === em.id
                        ? 'bg-sky-600 border-sky-400 text-white font-medium'
                        : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {em.label}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  aria-label="高度を下げる"
                  onClick={() => setElevationOffset((v) => Math.max(-30, v - 5))}
                  className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/15 cursor-pointer"
                >
                  -5m
                </button>
                <input
                  type="range"
                  aria-label="道路高度オフセット"
                  min={-30}
                  max={40}
                  step={2.5}
                  value={elevationOffset}
                  onChange={(e) => setElevationOffset(parseFloat(e.target.value))}
                  className="flex-1 accent-sky-400 cursor-pointer"
                />
                <button
                  type="button"
                  aria-label="高度を上げる"
                  onClick={() => setElevationOffset((v) => Math.min(40, v + 5))}
                  className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/15 cursor-pointer"
                >
                  +5m
                </button>
              </div>
            </div>

            {/* 道路オプション & Replace拡張方向 */}
            <div className="pt-2 border-t border-white/10">
              <div className="text-[11px] font-medium text-slate-300 mb-1.5">道路装飾・オプション</div>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { key: 'trees', label: '街路樹' },
                    { key: 'grass', label: '芝生帯' },
                    { key: 'wideSidewalk', label: '拡幅歩道' },
                    { key: 'busLane', label: 'バスレーン' },
                    { key: 'tram', label: 'トラム軌道' },
                  ] as const
                ).map((u) => (
                  <button
                    key={u.key}
                    type="button"
                    onClick={() =>
                      setUpgrades((prev) => ({ ...prev, [u.key]: !prev[u.key] }))
                    }
                    className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                      upgrades[u.key]
                        ? 'bg-emerald-600/75 border-emerald-400 text-white'
                        : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {u.label}
                  </button>
                ))}
              </div>

              {drawMode === 'replace' && activeTool === 'road' && (
                <div className="mt-2 pt-2 border-t border-white/10">
                  <div className="text-[11px] text-amber-300 mb-1">Replace拡張方向（片側ゾーニング維持）</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'left', label: '左端固定' },
                        { id: 'center', label: '中央均等' },
                        { id: 'right', label: '右端固定' },
                      ] as const
                    ).map((al) => (
                      <button
                        key={al.id}
                        type="button"
                        onClick={() => setReplaceAlignment(al.id)}
                        className={`py-1 rounded border text-[11px] cursor-pointer ${
                          replaceAlignment === al.id
                            ? 'bg-amber-600 border-amber-400 text-white'
                            : 'bg-white/5 border-white/10 text-slate-300'
                        }`}
                      >
                        {al.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
              </>
            )}
          </aside>

          {/* 4. リアルタイム建設ステータス / スナップ計測オーバーレイ */}
          {(snapshot.statusMessage || snapshot.hoverLengthMeters > 0 || snapshot.activeSnaps.length > 0) && (
            <div
              className={`cs2-panel cs2-status-toast ${blurClass} fixed bottom-[122px] inset-x-0 w-fit mx-auto z-30 rounded-lg px-3.5 py-1.5 text-xs flex items-center gap-3 whitespace-nowrap max-w-[68vw] overflow-hidden text-ellipsis`}
            >
              {snapshot.hoverLengthMeters > 0 && (
                <span className="tabular-nums text-sky-300 font-medium">
                  長さ {snapshot.hoverLengthMeters}m ({snapshot.hoverLengthUnits}u)
                  {snapshot.hoverAngleDeg !== null ? ` · 角度 ${snapshot.hoverAngleDeg}°` : ''}
                  {snapshot.hoverCost > 0 ? ` · 費用 ₡${snapshot.hoverCost.toLocaleString()}` : ''}
                </span>
              )}
              {snapshot.activeSnaps.length > 0 && (
                <span className="text-emerald-300">
                  吸着: {snapshot.activeSnaps.join(' / ')}
                </span>
              )}
              {snapshot.statusMessage && (
                <span className="text-amber-200">{snapshot.statusMessage}</span>
              )}
            </div>
          )}

          {/* 5. ボトムバー（描画6モード・ラウンドアバウト・ブルドーザー・スナップ6種＋全切替＋等高線） */}
          <footer
            className={`cs2-panel cs2-bottom-bar ${blurClass} fixed bottom-3 inset-x-0 w-fit mx-auto z-20 rounded-xl px-3 py-2 flex flex-col gap-1.5 max-w-[calc(100vw-24px)] text-xs`}
          >
            {/* 上段：6描画モード＋ラウンドアバウト＋ブルドーザー */}
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              {DRAW_MODES.map((m) => {
                const active = activeTool === 'road' && drawMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    title={m.hint}
                    onClick={() => {
                      setActiveTool('road');
                      setDrawMode(m.id);
                    }}
                    className={`px-2.5 py-1 rounded-md border whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-sky-600 border-sky-400 text-white font-medium'
                        : 'bg-white/5 border-white/12 text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}

              <span className="w-px h-5 bg-white/15 mx-0.5" aria-hidden="true" />

              <button
                type="button"
                onClick={() => setActiveTool((t) => (t === 'roundabout' ? 'road' : 'roundabout'))}
                className={`px-2.5 py-1 rounded-md border whitespace-nowrap flex items-center gap-1 cursor-pointer ${
                  activeTool === 'roundabout'
                    ? 'bg-sky-600 border-sky-400 text-white font-medium'
                    : 'bg-white/5 border-white/12 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>ラウンドアバウト</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTool((t) => (t === 'bulldoze' ? 'road' : 'bulldoze'))}
                className={`px-2.5 py-1 rounded-md border whitespace-nowrap flex items-center gap-1 cursor-pointer ${
                  activeTool === 'bulldoze'
                    ? 'bg-rose-600 border-rose-400 text-white font-medium'
                    : 'bg-white/5 border-white/12 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Hammer className="w-3.5 h-3.5" />
                <span>ブルドーザー (B)</span>
              </button>
            </div>

            {/* 下段：スナップ6種＋全切替＋等高線表示 */}
            <div className="flex items-center justify-center gap-1 flex-wrap pt-1 border-t border-white/10">
              <button
                type="button"
                onClick={() => toggleSnap('allEnabled')}
                className={`px-2 py-0.5 rounded border text-[11px] whitespace-nowrap cursor-pointer ${
                  snapSettings.allEnabled
                    ? 'bg-sky-600/80 border-sky-400 text-white'
                    : 'bg-black/30 border-white/10 text-slate-400'
                }`}
              >
                全スナップ {snapSettings.allEnabled ? 'ON' : 'OFF'}
              </button>

              {(
                [
                  { key: 'existingGeometry', label: '既存形状' },
                  { key: 'zoningCellLength', label: '8mセル長' },
                  { key: 'angle90', label: '90°厳密固定' },
                  { key: 'buildingSides', label: '建物側面' },
                  { key: 'guidelines', label: 'ガイドライン' },
                  { key: 'zoneGrid', label: '区画グリッド' },
                ] as const
              ).map((sn) => {
                const enabled = snapSettings.allEnabled && snapSettings[sn.key];
                return (
                  <button
                    key={sn.key}
                    type="button"
                    disabled={!snapSettings.allEnabled}
                    onClick={() => toggleSnap(sn.key)}
                    className={`px-2 py-0.5 rounded border text-[11px] whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                      enabled
                        ? 'bg-emerald-600/65 border-emerald-400/70 text-white'
                        : 'bg-white/5 border-white/10 text-slate-300'
                    }`}
                  >
                    {sn.label}
                  </button>
                );
              })}

              <span className="w-px h-4 bg-white/15 mx-0.5" aria-hidden="true" />

              <button
                type="button"
                onClick={() => setShowContours((c) => !c)}
                className={`px-2.5 py-0.5 rounded border text-[11px] whitespace-nowrap flex items-center gap-1 cursor-pointer ${
                  showContours
                    ? 'bg-amber-600/80 border-amber-400 text-white'
                    : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Mountain className="w-3 h-3" />
                <span>等高線表示 (C)</span>
              </button>

              {/* 早期警告アイコン（インフラ不全・不満の兆候を赤字より先に通知） */}
              {snapshot.cityWarnings.length > 0 && (
                <div className="flex items-center gap-1 ml-1" data-testid="early-warnings">
                  {snapshot.cityWarnings.slice(0, 3).map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      title={w.messageJa}
                      onClick={() => {
                        if (w.actionTool) setActiveTool(w.actionTool);
                      }}
                      className={`px-2 py-0.5 rounded border text-[10px] whitespace-nowrap flex items-center gap-1 cursor-pointer ${
                        w.severity === 'critical'
                          ? 'bg-rose-600/80 border-rose-300 text-white'
                          : 'bg-amber-600/70 border-amber-300 text-white'
                      }`}
                    >
                      <AlertTriangle className="w-3 h-3" />
                      <span>{w.category}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </footer>

          {/* 6. Phase 5 インフォビュードロワー（全33層＋風向⇔水流排他） */}
          <InfoviewDrawer
            open={infoviewOpen}
            blurClass={blurClass}
            activeInfoviewId={snapshot.activeInfoviewId}
            showWindArrows={snapshot.showWindArrows}
            showWaterFlowArrows={snapshot.showWaterFlowArrows}
            onSelectInfoview={(id) => engineRef.current?.setInfoviewFromUi(id)}
            onClose={() => setInfoviewOpen(false)}
          />

          {/* 7. Phase 5 右カラム（Chirper / 通知ログ / Event Journal / フォロー市民） */}
          <RightSocialPanel
            blurClass={blurClass}
            chirper={snapshot.chirper}
            notifications={snapshot.notifications}
            eventJournal={snapshot.eventJournal}
            followedCitizens={snapshot.followedCitizens}
            onToggleFollowCitizen={(id) => engineRef.current?.toggleFollowCitizenFromUi(id)}
            onSelectCitizen={(id) => engineRef.current?.selectCitizenFromUi(id)}
          />

          {/* 8. Phase 5 選択エンティティ詳細パネル（建物 / サービス / 車両 / 市民） */}
          <SelectedEntityPanel
            blurClass={blurClass}
            building={snapshot.selectedBuilding}
            service={snapshot.selectedService}
            vehicle={snapshot.selectedVehicle}
            citizen={snapshot.selectedCitizen}
            onUpgradeService={(svcId, upId) => {
              engineRef.current?.graph.upgradeServiceBuilding(svcId, upId);
              engineRef.current?.refreshPhase4FromUi();
            }}
            onToggleServiceDistrictRestrict={(svcId) => {
              const sv = engineRef.current?.graph.services.find((s) => s.id === svcId);
              if (sv) sv.restrictedToDistrict = !sv.restrictedToDistrict;
              engineRef.current?.refreshPhase4FromUi();
            }}
            onToggleFollowCitizen={(id) => engineRef.current?.toggleFollowCitizenFromUi(id)}
            onClose={() => engineRef.current?.clearSelectedEntity()}
          />
        </>
      )}

      {/* モーダル群 */}
      <KeybindModal
        open={keyModalOpen}
        bindings={keyBindings}
        isSoftwareGl={snapshot.isSoftwareGl}
        onChange={setKeyBindings}
        onClose={() => setKeyModalOpen(false)}
      />

      <SaveLoadModal
        open={saveModalOpen}
        isSoftwareGl={snapshot.isSoftwareGl}
        getSaveData={() => engineRef.current!.graph.exportSaveData()}
        onImportSaveData={handleImportSaveData}
        onResetCity={handleResetCity}
        onSaveLocal={handleSaveLocal}
        onLoadLocal={handleLoadLocal}
        hasLocalSave={hasLocalSave}
        onClose={() => setSaveModalOpen(false)}
      />
    </div>
  );
}
