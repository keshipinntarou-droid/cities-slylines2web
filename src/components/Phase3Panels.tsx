// === [MODULE: UI & Overlay] ===
// Phase 3 左パネル群（ゾーニング・地形改変・植生・歩道/専用橋・サーフェス・建物詳細）

import React from 'react';
import {
  Building2,
  Compass,
  Footprints,
  Layers,
  Lock,
  Mountain,
  PaintBucket,
  Sparkles,
  Trees,
  TrendingUp,
} from 'lucide-react';
import {
  PEDESTRIAN_BRIDGE_STYLES,
  SURFACE_SPECS,
  VEGETATION_COST_PER_TREE,
  VEGETATION_SPECIES,
} from '../engine/pedestrianAndSurface';
import { brushSizeToRadiusMeters } from '../engine/terraforming';
import { getServiceSpec } from '../engine/cityServices';
import {
  ActiveTool,
  DrawMode,
  ElevationMode,
  PedestrianBridgeStyle,
  ServiceBuildingInstance,
  SurfaceType,
  TerraformMode,
  VegetationPlacementMode,
  VegetationSpecies,
  ZoneBrushMode,
  ZoneCategory,
  ZonedBuilding,
  ZoneSubtypeId,
  ZoneTheme,
} from '../engine/types';
import { getZoneSpec, ZONE_SUBTYPES } from '../engine/zoning';

export interface Phase3PanelProps {
  activeTool: ActiveTool;
  zoneCategory: ZoneCategory;
  onChangeZoneCategory: (cat: ZoneCategory) => void;
  zoneTheme: ZoneTheme;
  onChangeZoneTheme: (t: ZoneTheme) => void;
  zoneBrushMode: ZoneBrushMode;
  onChangeZoneBrushMode: (m: ZoneBrushMode) => void;
  zoneSubtype: ZoneSubtypeId;
  onChangeZoneSubtype: (id: ZoneSubtypeId) => void;
  milestoneLevel: number;
  zoneCellCount: number;
  zonedBuildingCount: number;
  landValueBoost: number;
  onChangeLandValueBoost: (boost: number) => void;
  onAdvanceGrowth: () => void;

  terraformMode: TerraformMode;
  onChangeTerraformMode: (m: TerraformMode) => void;
  terraformBrushSize: number;
  onChangeTerraformBrushSize: (v: number) => void;
  terraformStrength: number;
  onChangeTerraformStrength: (v: number) => void;
  terraformInvert: boolean;
  onChangeTerraformInvert: (v: boolean) => void;
  soilReserve: number;
  flattenTargetY: number | null;

  vegetationSpecies: VegetationSpecies;
  onChangeVegetationSpecies: (s: VegetationSpecies) => void;
  vegetationMode: VegetationPlacementMode;
  onChangeVegetationMode: (m: VegetationPlacementMode) => void;
  vegetationBrushRadius: number;
  onChangeVegetationBrushRadius: (r: number) => void;
  vegetationCount: number;

  pedestrianDrawMode: DrawMode;
  onChangePedestrianDrawMode: (m: DrawMode) => void;
  pedestrianElevationMode: ElevationMode;
  onChangePedestrianElevationMode: (m: ElevationMode) => void;
  pedestrianElevationOffset: number;
  onChangePedestrianElevationOffset: (v: number) => void;
  pedestrianBridgeStyle: PedestrianBridgeStyle;
  onChangePedestrianBridgeStyle: (s: PedestrianBridgeStyle) => void;
  pedestrianPathCount: number;

  surfaceType: SurfaceType;
  onChangeSurfaceType: (t: SurfaceType) => void;
  surfaceBrushRadius: number;
  onChangeSurfaceBrushRadius: (r: number) => void;
  surfacePatchCount: number;

  selectedBuilding: ZonedBuilding | null;
  selectedService?: ServiceBuildingInstance | null;
  onUpgradeService?: (serviceId: string, upgradeId: string) => void;
  onToggleServiceDistrictRestrict?: (serviceId: string) => void;
}

const ZONE_CATEGORIES: Array<{ id: ZoneCategory; label: string; dotColor: string }> = [
  { id: 'residential', label: '住宅', dotColor: '#4ade80' },
  { id: 'commercial', label: '商業', dotColor: '#60a5fa' },
  { id: 'industrial', label: '工業', dotColor: '#f59e0b' },
  { id: 'office', label: 'オフィス', dotColor: '#a78bfa' },
  { id: 'specialized', label: '特化産業', dotColor: '#f97316' },
];

const THEME_TABS: Array<{ id: ZoneTheme; label: string; sub: string }> = [
  { id: 'na', label: '北米 NA', sub: '木造/高層ビル' },
  { id: 'eu', label: '欧州 EU', sub: '石造/マンサード' },
  { id: 'unthemed', label: '混合', sub: 'NA+EU混在' },
];

const BRUSH_MODES: Array<{ id: ZoneBrushMode; label: string; hint: string }> = [
  { id: 'fill', label: 'Fill', hint: '隣接ブロック一括塗り' },
  { id: 'marquee', label: 'Marquee', hint: 'ドラッグ矩形範囲選択' },
  { id: 'paint', label: 'Paint', hint: 'ブラシ自由塗り' },
];

const TERRAFORM_MODES: Array<{ id: TerraformMode; label: string; hint: string }> = [
  { id: 'shift', label: '隆起/低下', hint: '左で隆起 / 右または切替で掘削' },
  { id: 'flatten', label: '平坦化', hint: '右クリックで高さ取得→左で平坦化' },
  { id: 'soften', label: '平滑化', hint: '段差や斜面を滑らかに均す' },
  { id: 'slope', label: '傾斜', hint: '始点→終点の2クリックで一定勾配' },
];

export const Phase3Panels: React.FC<Phase3PanelProps> = (props) => {
  const { activeTool } = props;

  if (activeTool === 'zone') {
    const visibleSubtypes = ZONE_SUBTYPES.filter((s) => s.category === props.zoneCategory);
    return (
      <div className="flex flex-col gap-2.5">
        {/* テーマ切替タブ (NA / EU / Unthemed) */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-emerald-400" />
              建築テーマ
            </span>
            <span className="text-[10px] text-slate-400 tabular-nums">
              区画 {props.zoneCellCount} · 建物 {props.zonedBuildingCount}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 bg-black/30 p-1 rounded-lg border border-white/10">
            {THEME_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => props.onChangeZoneTheme(t.id)}
                className={`py-1 px-1 rounded text-center cursor-pointer transition-colors ${
                  props.zoneTheme === t.id
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                <div className="text-[11px]">{t.label}</div>
                <div className="text-[9px] opacity-80">{t.sub}</div>
              </button>
            ))}
          </div>
        </div>

        {/* 塗りモード 3種 */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] text-slate-300">塗りモード（8m×8mグリッド）</span>
            <button
              type="button"
              onClick={() => props.onChangeZoneSubtype('dezone')}
              className={`px-2 py-0.5 rounded border text-[10px] cursor-pointer ${
                props.zoneSubtype === 'dezone'
                  ? 'bg-rose-600 border-rose-400 text-white font-semibold'
                  : 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/10'
              }`}
            >
              区画解除
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {BRUSH_MODES.map((bm) => (
              <button
                key={bm.id}
                type="button"
                title={bm.hint}
                onClick={() => props.onChangeZoneBrushMode(bm.id)}
                className={`py-1.5 rounded border text-[11px] cursor-pointer ${
                  props.zoneBrushMode === bm.id
                    ? 'bg-sky-600 border-sky-400 text-white font-medium'
                    : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                {bm.label}
              </button>
            ))}
          </div>
        </div>

        {/* 5大ゾーンカテゴリ */}
        <div className="grid grid-cols-5 gap-1 bg-black/30 p-1 rounded-lg border border-white/10">
          {ZONE_CATEGORIES.map((cat) => {
            const active = props.zoneCategory === cat.id && props.zoneSubtype !== 'dezone';
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  props.onChangeZoneCategory(cat.id);
                  const first = ZONE_SUBTYPES.find(
                    (s) => s.category === cat.id && s.unlockMilestone <= props.milestoneLevel
                  );
                  if (first) props.onChangeZoneSubtype(first.id);
                }}
                className={`py-1 px-0.5 rounded text-[10px] text-center cursor-pointer flex flex-col items-center gap-0.5 ${
                  active ? 'bg-sky-600 text-white font-semibold' : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-sm inline-block"
                  style={{ backgroundColor: cat.dotColor }}
                />
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>

        {/* サブタイプ一覧 */}
        <div className="flex flex-col gap-1 max-h-[210px] overflow-y-auto pr-0.5">
          {visibleSubtypes.map((spec) => {
            const unlocked = spec.unlockMilestone <= props.milestoneLevel;
            const selected = props.zoneSubtype === spec.id;
            return (
              <button
                key={spec.id}
                type="button"
                disabled={!unlocked}
                title={spec.descriptionJa}
                onClick={() => props.onChangeZoneSubtype(spec.id)}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition-colors ${
                  !unlocked
                    ? 'bg-black/20 border-white/5 text-slate-500 cursor-not-allowed'
                    : selected
                    ? 'bg-sky-600/35 border-sky-400 text-white cursor-pointer'
                    : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10 cursor-pointer'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium flex items-center gap-1.5 text-[11px]">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: spec.colorHex }}
                    />
                    {!unlocked && <Lock className="w-3 h-3 text-amber-400" />}
                    {spec.nameJa}
                  </span>
                  <span className="text-[10px] tabular-nums text-slate-300">
                    {!unlocked
                      ? `Milestone Lv.${spec.unlockMilestone}`
                      : spec.category === 'specialized'
                      ? '資源エリア'
                      : `最大${spec.maxTiles}タイル`}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5 line-clamp-1">
                  {spec.descriptionJa}
                </div>
              </button>
            );
          })}
        </div>

        {/* 建物成長 Lv1〜5 & 地価再分割テストコントロール */}
        <div className="pt-2 border-t border-white/10 flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-300">
            <span className="flex items-center gap-1">
              <TrendingUp className="w-3.5 h-3.5 text-amber-300" />
              成長・地価シミュレーション
            </span>
            <span className="tabular-nums text-[10px] text-sky-300">
              地価補正 {props.landValueBoost >= 0 ? `+${props.landValueBoost}` : props.landValueBoost}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1">
            <button
              type="button"
              onClick={props.onAdvanceGrowth}
              className="col-span-2 py-1 px-2 rounded bg-emerald-600/80 hover:bg-emerald-500 text-white text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer"
            >
              <Sparkles className="w-3 h-3" />
              <span>成長進行 (Lv+1)</span>
            </button>
            <button
              type="button"
              onClick={() => props.onChangeLandValueBoost(0)}
              className={`py-1 rounded border text-[10px] cursor-pointer ${
                props.landValueBoost === 0
                  ? 'bg-sky-600 border-sky-400 text-white'
                  : 'bg-white/5 border-white/10 text-slate-300'
              }`}
            >
              通常地価
            </button>
            <button
              type="button"
              onClick={() => props.onChangeLandValueBoost(props.landValueBoost >= 45 ? 0 : 48)}
              className={`py-1 rounded border text-[10px] cursor-pointer ${
                props.landValueBoost >= 45
                  ? 'bg-amber-600 border-amber-400 text-white'
                  : 'bg-white/5 border-white/10 text-slate-300'
              }`}
            >
              高地価再分割
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (activeTool === 'terraform') {
    const radiusMeters = brushSizeToRadiusMeters(props.terraformBrushSize);
    return (
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Mountain className="w-3.5 h-3.5 text-amber-400" />
            地形改変 (Terraforming)
          </span>
          <span className="tabular-nums text-[11px] text-amber-300 font-medium">
            Soil {props.soilReserve.toLocaleString()} m³
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1">
          {TERRAFORM_MODES.map((tm) => (
            <button
              key={tm.id}
              type="button"
              title={tm.hint}
              onClick={() => props.onChangeTerraformMode(tm.id)}
              className={`py-1.5 px-2 rounded border text-[11px] text-left cursor-pointer ${
                props.terraformMode === tm.id
                  ? 'bg-amber-600 border-amber-400 text-white font-medium'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
              }`}
            >
              {tm.label}
            </button>
          ))}
        </div>

        {props.terraformMode === 'shift' && (
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => props.onChangeTerraformInvert(false)}
              className={`py-1 rounded border text-[11px] cursor-pointer ${
                !props.terraformInvert
                  ? 'bg-sky-600 border-sky-400 text-white font-medium'
                  : 'bg-white/5 border-white/10 text-slate-300'
              }`}
            >
              + 隆起（Soil消費）
            </button>
            <button
              type="button"
              onClick={() => props.onChangeTerraformInvert(true)}
              className={`py-1 rounded border text-[11px] cursor-pointer ${
                props.terraformInvert
                  ? 'bg-sky-600 border-sky-400 text-white font-medium'
                  : 'bg-white/5 border-white/10 text-slate-300'
              }`}
            >
              - 低下（Soil確保）
            </button>
          </div>
        )}

        {props.terraformMode === 'flatten' && (
          <div className="bg-black/25 px-2.5 py-1.5 rounded border border-white/10 text-[11px] flex items-center justify-between">
            <span className="text-slate-400">平坦化基準標高</span>
            <span className="tabular-nums text-sky-300 font-mono">
              {props.flattenTargetY !== null
                ? `${props.flattenTargetY.toFixed(1)}m`
                : '右クリックで取得'}
            </span>
          </div>
        )}

        <div>
          <div className="flex justify-between text-[11px] mb-1">
            <span className="text-slate-300">ブラシサイズ (10〜1000)</span>
            <span className="tabular-nums text-sky-300">
              {props.terraformBrushSize} (半径 {radiusMeters.toFixed(1)}m)
            </span>
          </div>
          <input
            type="range"
            aria-label="ブラシサイズ"
            min={10}
            max={1000}
            step={10}
            value={props.terraformBrushSize}
            onChange={(e) => props.onChangeTerraformBrushSize(parseInt(e.target.value, 10))}
            className="w-full accent-amber-400 cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-1">
            <span className="text-slate-300">ブラシ強度 (1〜100%)</span>
            <span className="tabular-nums text-sky-300">{props.terraformStrength}%</span>
          </div>
          <input
            type="range"
            aria-label="ブラシ強度"
            min={1}
            max={100}
            step={1}
            value={props.terraformStrength}
            onChange={(e) => props.onChangeTerraformStrength(parseInt(e.target.value, 10))}
            className="w-full accent-amber-400 cursor-pointer"
          />
        </div>

        <p className="text-[10px] text-slate-400 leading-relaxed">
          盛土にはSoilを消費し、掘削でSoilが増加します。右クリックでも低下・基準高度サンプルが可能です。
        </p>
      </div>
    );
  }

  if (activeTool === 'vegetation') {
    return (
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Trees className="w-3.5 h-3.5 text-emerald-400" />
            植生ツール (₡{VEGETATION_COST_PER_TREE}/本)
          </span>
          <span className="tabular-nums text-[10px] text-slate-400">
            植樹 {props.vegetationCount}本
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={() => props.onChangeVegetationMode('single')}
            className={`py-1.5 rounded border text-[11px] cursor-pointer ${
              props.vegetationMode === 'single'
                ? 'bg-emerald-600 border-emerald-400 text-white font-medium'
                : 'bg-white/5 border-white/10 text-slate-300'
            }`}
          >
            単木配置 (₡10)
          </button>
          <button
            type="button"
            onClick={() => props.onChangeVegetationMode('brush')}
            className={`py-1.5 rounded border text-[11px] cursor-pointer ${
              props.vegetationMode === 'brush'
                ? 'bg-emerald-600 border-emerald-400 text-white font-medium'
                : 'bg-white/5 border-white/10 text-slate-300'
            }`}
          >
            ブラシ群植
          </button>
        </div>

        {props.vegetationMode === 'brush' && (
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-slate-300">植生ブラシ半径</span>
              <span className="tabular-nums text-emerald-300">{props.vegetationBrushRadius}m</span>
            </div>
            <input
              type="range"
              aria-label="植生ブラシ半径"
              min={10}
              max={60}
              step={2}
              value={props.vegetationBrushRadius}
              onChange={(e) => props.onChangeVegetationBrushRadius(parseInt(e.target.value, 10))}
              className="w-full accent-emerald-400 cursor-pointer"
            />
          </div>
        )}

        <div className="flex flex-col gap-1">
          {VEGETATION_SPECIES.map((sp) => (
            <button
              key={sp.id}
              type="button"
              onClick={() => props.onChangeVegetationSpecies(sp.id)}
              className={`px-2.5 py-1.5 rounded-lg border text-left text-[11px] cursor-pointer flex items-center justify-between ${
                props.vegetationSpecies === sp.id
                  ? 'bg-emerald-600/35 border-emerald-400 text-white'
                  : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
              }`}
            >
              <span>{sp.nameJa}</span>
              <span className="text-[10px] text-slate-400 uppercase">{sp.preferredTheme}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (activeTool === 'pedestrian') {
    return (
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Footprints className="w-3.5 h-3.5 text-sky-400" />
            歩道・専用橋梁
          </span>
          <span className="tabular-nums text-[10px] text-slate-400">
            歩道 {props.pedestrianPathCount}本
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { id: 'straight', label: '直線' },
              { id: 'simpleCurve', label: '曲線' },
              { id: 'continuous', label: '連続' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => props.onChangePedestrianDrawMode(m.id)}
              className={`py-1 rounded border text-[11px] cursor-pointer ${
                props.pedestrianDrawMode === m.id
                  ? 'bg-sky-600 border-sky-400 text-white font-medium'
                  : 'bg-white/5 border-white/10 text-slate-300'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div>
          <div className="flex items-center justify-between text-[11px] mb-1">
            <span className="text-slate-300">高度モード</span>
            <span className="tabular-nums text-sky-300">
              {props.pedestrianElevationOffset >= 0
                ? `+${props.pedestrianElevationOffset}m`
                : `${props.pedestrianElevationOffset}m`}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {(
              [
                { id: 'ground', label: '地表' },
                { id: 'elevated', label: '高架' },
                { id: 'tunnel', label: '地下' },
                { id: 'cutAndFill', label: '切土盛土' },
              ] as const
            ).map((em) => (
              <button
                key={em.id}
                type="button"
                onClick={() => {
                  props.onChangePedestrianElevationMode(em.id);
                  if (em.id === 'ground') props.onChangePedestrianElevationOffset(0);
                  else if (em.id === 'elevated' && props.pedestrianElevationOffset < 6)
                    props.onChangePedestrianElevationOffset(8);
                  else if (em.id === 'tunnel' && props.pedestrianElevationOffset > -4)
                    props.onChangePedestrianElevationOffset(-8);
                }}
                className={`py-1 rounded border text-[10px] cursor-pointer ${
                  props.pedestrianElevationMode === em.id
                    ? 'bg-sky-600 border-sky-400 text-white'
                    : 'bg-white/5 border-white/10 text-slate-300'
                }`}
              >
                {em.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-300 mb-1">専用歩行者橋スタイル</div>
          <div className="flex flex-col gap-1">
            {PEDESTRIAN_BRIDGE_STYLES.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => props.onChangePedestrianBridgeStyle(st.id)}
                className={`px-2.5 py-1.5 rounded-lg border text-left text-[11px] cursor-pointer flex items-center justify-between ${
                  props.pedestrianBridgeStyle === st.id
                    ? 'bg-sky-600/35 border-sky-400 text-white'
                    : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
                }`}
              >
                <span>{st.nameJa}</span>
                <span className="text-[10px] tabular-nums text-sky-300">
                  ×{st.costMultiplier.toFixed(1)}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (activeTool === 'surface') {
    return (
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200 flex items-center gap-1.5">
            <PaintBucket className="w-3.5 h-3.5 text-sky-400" />
            サーフェス塗装 (5種)
          </span>
          <span className="tabular-nums text-[10px] text-slate-400">
            塗面 {props.surfacePatchCount}箇所
          </span>
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-1">
            <span className="text-slate-300">ブラシ半径</span>
            <span className="tabular-nums text-sky-300">{props.surfaceBrushRadius}m</span>
          </div>
          <input
            type="range"
            aria-label="サーフェス半径"
            min={8}
            max={48}
            step={2}
            value={props.surfaceBrushRadius}
            onChange={(e) => props.onChangeSurfaceBrushRadius(parseInt(e.target.value, 10))}
            className="w-full accent-sky-400 cursor-pointer"
          />
        </div>

        <div className="flex flex-col gap-1">
          {SURFACE_SPECS.map((sf) => (
            <button
              key={sf.id}
              type="button"
              onClick={() => props.onChangeSurfaceType(sf.id)}
              className={`px-2.5 py-1.5 rounded-lg border text-left text-[11px] cursor-pointer flex items-center justify-between ${
                props.surfaceType === sf.id
                  ? 'bg-sky-600/35 border-sky-400 text-white'
                  : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
              }`}
            >
              <span className="flex items-center gap-2">
                <span
                  className="w-3 h-3 rounded-sm border border-white/25 inline-block"
                  style={{ backgroundColor: sf.colorHex }}
                />
                {sf.nameJa}
              </span>
              <span className="text-[10px] tabular-nums text-emerald-300">₡{sf.costPerPatch}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // inspect パネル
  const b = props.selectedBuilding;
  const sv = props.selectedService;
  const spec = b ? getZoneSpec(b.zoneType) : undefined;
  const svSpec = sv ? getServiceSpec(sv.specId) : undefined;
  return (
    <div className="flex flex-col gap-2">
      <div className="font-semibold text-slate-200 flex items-center gap-1.5">
        <Layers className="w-3.5 h-3.5 text-sky-400" />
        区画・施設詳細 (Inspect)
      </div>
      {sv && svSpec ? (
        <div className="bg-black/30 p-2.5 rounded-lg border border-sky-400/30 flex flex-col gap-1.5 text-[11px]">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sky-300">{svSpec.nameJa}</span>
            <span className="px-1.5 py-0.5 rounded bg-sky-600/80 text-white font-semibold tabular-nums">
              効率 {sv.efficiencyPercent}%
            </span>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-slate-300 pt-1 border-t border-white/10 tabular-nums">
            <div>容量: {sv.capacityTotal}</div>
            <div>人員: {svSpec.staffCount}名</div>
            <div>維持費: ₡{svSpec.monthlyUpkeep}/月</div>
            <div>増設: {sv.activeUpgrades.length}棟</div>
          </div>
          {sv.districtId && props.onToggleServiceDistrictRestrict && (
            <button
              type="button"
              onClick={() => props.onToggleServiceDistrictRestrict?.(sv.id)}
              className={`py-1 px-2 rounded border text-[10px] cursor-pointer ${
                sv.restrictedToDistrict
                  ? 'bg-emerald-600/80 border-emerald-400 text-white'
                  : 'bg-white/5 border-white/15 text-slate-300'
              }`}
            >
              {sv.restrictedToDistrict ? '地区限定運用 ON' : '地区限定運用 OFF'}
            </button>
          )}
          {props.onUpgradeService &&
            svSpec.upgrades.map((up) => {
              const done = sv.activeUpgrades.includes(up.id);
              return (
                <button
                  key={up.id}
                  type="button"
                  disabled={done}
                  onClick={() => props.onUpgradeService?.(sv.id, up.id)}
                  className={`px-2 py-1 rounded border text-[10px] text-left flex justify-between ${
                    done
                      ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                      : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10 cursor-pointer'
                  }`}
                >
                  <span>{done ? '✓ ' : '+ '}{up.nameJa}</span>
                  {!done && <span>₡{up.cost.toLocaleString()}</span>}
                </button>
              );
            })}
        </div>
      ) : !b ? (
        <div className="bg-black/25 p-2.5 rounded-lg border border-white/10 text-[11px] text-slate-300 leading-relaxed">
          マップ上の区画建物またはサービス施設をクリックすると、レベル（Lv1〜5）・家賃・維持費・地価・施設効率・増設を確認できます。
        </div>
      ) : (
        <div className="bg-black/30 p-2.5 rounded-lg border border-white/12 flex flex-col gap-1.5 text-[11px]">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-white">{spec?.nameJa ?? b.zoneType}</span>
            <span className="px-1.5 py-0.5 rounded bg-emerald-600/80 text-white font-semibold tabular-nums">
              Lv.{b.level} / 5
            </span>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-slate-300 pt-1 border-t border-white/10 tabular-nums">
            <div>テーマ: {b.theme.toUpperCase()}</div>
            <div>区画サイズ: {b.cols}×{b.rows}</div>
            <div>状態: {Math.round(b.condition)}%</div>
            <div>地価指数: {Math.round(b.landValue)}</div>
            <div>維持費: ₡{b.maintenanceCost}/月</div>
            <div>家賃: ₡{b.rentPerTenant}</div>
            <div>世帯数: {b.households}</div>
            <div>雇用数: {b.jobs}</div>
          </div>
        </div>
      )}
      <div className="text-[10px] text-slate-400 flex items-center gap-1">
        <Compass className="w-3 h-3" />
        <span>ツール切替は上部モードボタンから選択できます</span>
      </div>
    </div>
  );
};
