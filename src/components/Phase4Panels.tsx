// === [MODULE: UI & Overlay] ===
// Phase 4 左パネル群（都市サービス・交通AI/駐車場TDM・地区ポリシー・Economy 2.0・20マイルストーン/開発ツリー/マップタイル）

import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  Building,
  Car,
  CheckCircle2,
  Coins,
  Droplets,
  GitBranch,
  Lock,
  Map as MapIcon,
  ParkingSquare,
  ShieldAlert,
  Sliders,
  Zap,
} from 'lucide-react';
import {
  getServiceSpec,
  SERVICE_CATALOG,
  SERVICE_CATEGORIES_ORDER,
} from '../engine/cityServices';
import { computeMaxLoanCap, EDUCATION_LABELS } from '../engine/economy2';
import {
  DEV_TREE_NODES,
  FREE_MAP_TILES_THRESHOLD,
  MILESTONES,
} from '../engine/progressionTree';
import { PARKING_PRESETS } from '../engine/trafficAi';
import {
  ActiveTool,
  DistrictZone,
  EconomyLedger,
  EducationLevel,
  MapTile,
  ParkingFacilityType,
  ParkingLot,
  ServiceBudgets,
  ServiceBuildingInstance,
  ServiceCategory,
  TaxRates,
  TrafficViewMode,
  UtilityFees,
  UtilityNetworkReport,
} from '../engine/types';

export interface Phase4PanelProps {
  activeTool: ActiveTool;
  treasury: number;
  xp: number;
  milestoneLevel: number;
  devPointsAvailable: number;
  devPointsSpent: number;
  unlockedDevTreeIds: string[];
  loanBalance: number;
  ownedTileCount: number;
  tilePermitsTotal: number;

  // 交通・駐車
  trafficViewMode: TrafficViewMode;
  onChangeTrafficViewMode: (m: TrafficViewMode) => void;
  vehicleCount: number;
  accidentCount: number;
  overallFlowPercent: number;
  selectedParkingType: ParkingFacilityType;
  onChangeSelectedParkingType: (t: ParkingFacilityType) => void;
  parkingLots: ParkingLot[];
  streetParkingFeeDefault: number;
  onChangeStreetParkingFeeDefault: (fee: number) => void;
  onChangeParkingLotFee: (lotId: string, fee: number) => void;
  onTriggerTestAccident: () => void;

  // サービス・電力・水道
  selectedServiceSpecId: string;
  onChangeSelectedServiceSpecId: (id: string) => void;
  onSwitchToPowerLineTool: () => void;
  services: ServiceBuildingInstance[];
  selectedService: ServiceBuildingInstance | null;
  utilityReport: UtilityNetworkReport;
  onUpgradeService: (serviceId: string, upgradeId: string) => void;
  onToggleServiceDistrictRestrict: (serviceId: string) => void;

  // 地区
  districts: DistrictZone[];
  districtRadius: number;
  onChangeDistrictRadius: (r: number) => void;
  onUpdateDistrictPolicy: (
    districtId: string,
    patch: Partial<DistrictZone['policies']>
  ) => void;

  // Economy 2.0
  economyLedger: EconomyLedger;
  taxRates: TaxRates;
  onChangeTaxRates: (next: TaxRates) => void;
  serviceBudgets: ServiceBudgets;
  onChangeServiceBudget: (cat: ServiceCategory, pct: number) => void;
  utilityFees: UtilityFees;
  onChangeUtilityFees: (next: UtilityFees) => void;
  serviceImportEnabled: boolean;
  onToggleServiceImport: () => void;
  onBorrowLoan: (amount: number) => void;
  onRepayLoan: (amount: number) => void;

  // マイルストーン・開発ツリー・マップタイル
  onUnlockDevNode: (nodeId: string) => void;
  mapTiles: MapTile[];
  onPurchaseTiles: (tileIds: string[]) => void;
}

export const Phase4Panels: React.FC<Phase4PanelProps> = (props) => {
  const { activeTool } = props;
  const [serviceCatTab, setServiceCatTab] = useState<ServiceCategory>('electricity');
  const [econTab, setEconTab] = useState<'ledger' | 'tax' | 'budget' | 'loan'>('ledger');
  const [progTab, setProgTab] = useState<'milestones' | 'devtree' | 'tiles'>('milestones');
  const [selectedTileIds, setSelectedTileIds] = useState<string[]>([]);

  const maxLoanCap = useMemo(() => computeMaxLoanCap(props.milestoneLevel), [props.milestoneLevel]);

  if (activeTool === 'service' || activeTool === 'powerline') {
    const filteredSpecs = SERVICE_CATALOG.filter((s) => s.category === serviceCatTab);
    const activeSpec =
      props.selectedService ? getServiceSpec(props.selectedService.specId) : null;
    const report = props.utilityReport;

    return (
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            都市サービス＆インフラ網
          </span>
          <button
            type="button"
            onClick={props.onSwitchToPowerLineTool}
            className={`px-2 py-0.5 rounded border text-[10px] cursor-pointer ${
              activeTool === 'powerline'
                ? 'bg-amber-600 border-amber-400 text-white font-semibold'
                : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
            }`}
          >
            {activeTool === 'powerline' ? '送電線敷設中 (2点)' : '高圧送電線を引く'}
          </button>
        </div>

        {/* 電力・上下水道リアルタイム状況 */}
        <div className="bg-black/35 border border-white/10 rounded-lg p-2 grid grid-cols-2 gap-1.5 text-[10px]">
          <div>
            <div className="text-slate-400 flex items-center gap-1">
              <Zap className="w-3 h-3 text-amber-300" />
              電力 {report.powerProducedMw} / {report.powerConsumedMw} MW
            </div>
            <div className="text-slate-300 tabular-nums mt-0.5">
              蓄電 {report.powerBatteryStoredMwh}/{report.powerBatteryCapacityMwh} MWh · 輸出{' '}
              {report.powerExportedMw} MW
            </div>
            {report.powerBottleneckIds.length > 0 && (
              <div className="text-rose-400 font-medium mt-0.5">
                送電ボトルネック {report.powerBottleneckIds.length}箇所
              </div>
            )}
          </div>
          <div>
            <div className="text-slate-400 flex items-center gap-1">
              <Droplets className="w-3 h-3 text-sky-300" />
              水道 {report.waterProducedM3} / {report.waterConsumedM3} m³
            </div>
            <div className="text-slate-300 tabular-nums mt-0.5">
              下水容量 {report.sewageCapacityM3} m³
            </div>
            {report.waterPollutionRiskPercent > 10 && (
              <div className="text-rose-400 font-medium mt-0.5">
                汚染流入 {report.waterPollutionRiskPercent}% (患者 {report.sickCitizensFromWater}人)
              </div>
            )}
          </div>
        </div>

        {/* 10カテゴリタブ */}
        <div className="grid grid-cols-5 gap-1 bg-black/30 p-1 rounded-lg border border-white/10">
          {SERVICE_CATEGORIES_ORDER.map((c) => {
            const sum = report.serviceSummaries[c.id];
            const active = serviceCatTab === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setServiceCatTab(c.id);
                  const first = SERVICE_CATALOG.find((s) => s.category === c.id);
                  if (first) props.onChangeSelectedServiceSpecId(first.id);
                }}
                className={`py-1 px-0.5 rounded text-[9px] text-center cursor-pointer ${
                  active ? 'bg-sky-600 text-white font-semibold' : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                <div className="truncate">{c.labelJa}</div>
                <div className="text-[8px] opacity-80 tabular-nums">{sum?.coveragePercent ?? 0}%</div>
              </button>
            );
          })}
        </div>

        {/* 施設カタログ */}
        <div className="flex flex-col gap-1 max-h-[185px] overflow-y-auto pr-0.5">
          {filteredSpecs.map((sp) => {
            const milestoneOk = props.milestoneLevel >= sp.unlockMilestone;
            const devOk = !sp.devTreeNodeId || props.unlockedDevTreeIds.includes(sp.devTreeNodeId);
            const unlocked = milestoneOk && devOk;
            const selected = props.selectedServiceSpecId === sp.id && activeTool === 'service';
            return (
              <button
                key={sp.id}
                type="button"
                disabled={!unlocked}
                onClick={() => props.onChangeSelectedServiceSpecId(sp.id)}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg border ${
                  !unlocked
                    ? 'bg-black/25 border-white/5 text-slate-500 cursor-not-allowed'
                    : selected
                    ? 'bg-sky-600/35 border-sky-400 text-white cursor-pointer'
                    : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10 cursor-pointer'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-medium">
                  <span className="flex items-center gap-1">
                    {!unlocked && <Lock className="w-3 h-3 text-amber-400" />}
                    {sp.nameJa}
                  </span>
                  <span className="tabular-nums text-emerald-300">
                    ₡{sp.buildCost.toLocaleString()}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 flex justify-between mt-0.5">
                  <span>
                    {!milestoneOk
                      ? `要 Milestone ${sp.unlockMilestone}`
                      : !devOk
                      ? '要 開発ツリー解放'
                      : `容量 ${sp.capacity} · 維持 ₡${sp.monthlyUpkeep}/月`}
                  </span>
                  <span>人員 {sp.staffCount}名</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* 選択中サービス施設のアップグレード・地区限定運用 */}
        {props.selectedService && activeSpec && (
          <div className="bg-black/35 border border-sky-500/30 rounded-lg p-2 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-sky-300">{activeSpec.nameJa}</span>
              <span className="tabular-nums text-emerald-300">
                効率 {props.selectedService.efficiencyPercent}% / 容量 {props.selectedService.capacityTotal}
              </span>
            </div>
            {props.selectedService.districtId && (
              <button
                type="button"
                onClick={() => props.onToggleServiceDistrictRestrict(props.selectedService!.id)}
                className={`py-1 px-2 rounded border text-[10px] cursor-pointer ${
                  props.selectedService.restrictedToDistrict
                    ? 'bg-emerald-600/80 border-emerald-400 text-white'
                    : 'bg-white/5 border-white/15 text-slate-300'
                }`}
              >
                {props.selectedService.restrictedToDistrict
                  ? '地区限定運用 ON（所属地区のみ稼働）'
                  : '地区限定運用 OFF（全都市対象）'}
              </button>
            )}
            <div className="flex flex-col gap-1">
              {activeSpec.upgrades.map((up) => {
                const done = props.selectedService!.activeUpgrades.includes(up.id);
                return (
                  <button
                    key={up.id}
                    type="button"
                    disabled={done}
                    onClick={() => props.onUpgradeService(props.selectedService!.id, up.id)}
                    className={`px-2 py-1 rounded border text-[10px] text-left flex items-center justify-between ${
                      done
                        ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                        : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10 cursor-pointer'
                    }`}
                  >
                    <span>
                      {done ? '✓ ' : '+ '}
                      {up.nameJa} ({up.descriptionJa})
                    </span>
                    {!done && <span className="tabular-nums">₡{up.cost.toLocaleString()}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (activeTool === 'parking') {
    return (
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Car className="w-3.5 h-3.5 text-sky-400" />
            交通AI・駐車場TDM
          </span>
          <span className="tabular-nums text-[11px] text-emerald-300">
            Flow {props.overallFlowPercent}% · 車両 {props.vehicleCount}
          </span>
        </div>

        {/* Flow / Volume オーバーレイ切替 & 事故発生 */}
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { id: 'none', label: '通常表示' },
              { id: 'flow', label: 'Flow %' },
              { id: 'volume', label: 'Volume' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => props.onChangeTrafficViewMode(m.id)}
              className={`py-1 rounded border text-[10px] cursor-pointer ${
                props.trafficViewMode === m.id
                  ? 'bg-sky-600 border-sky-400 text-white font-semibold'
                  : 'bg-white/5 border-white/10 text-slate-300'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="bg-black/30 border border-white/10 rounded-lg p-2 text-[10px] text-slate-300 space-y-1">
          <div>4要素コスト重み: Teens(費用) / Adults(時間) / Seniors(快適性)</div>
          <div className="flex items-center justify-between">
            <span>進行中の交通事故: {props.accidentCount}件</span>
            <button
              type="button"
              onClick={props.onTriggerTestAccident}
              className="px-2 py-0.5 rounded bg-rose-600/80 hover:bg-rose-500 text-white text-[10px] flex items-center gap-1 cursor-pointer"
            >
              <AlertTriangle className="w-3 h-3" />
              事故発生テスト
            </button>
          </div>
        </div>

        {/* 駐車場施設選択 */}
        <div className="flex flex-col gap-1">
          {PARKING_PRESETS.map((p) => {
            const unlocked =
              !p.devTreeNodeId || props.unlockedDevTreeIds.includes(p.devTreeNodeId);
            const selected = props.selectedParkingType === p.type;
            return (
              <button
                key={p.type}
                type="button"
                disabled={!unlocked}
                onClick={() => props.onChangeSelectedParkingType(p.type)}
                className={`px-2.5 py-1.5 rounded-lg border text-left ${
                  !unlocked
                    ? 'bg-black/25 border-white/5 text-slate-500 cursor-not-allowed'
                    : selected
                    ? 'bg-sky-600/35 border-sky-400 text-white cursor-pointer'
                    : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10 cursor-pointer'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-medium">
                  <span className="flex items-center gap-1">
                    {!unlocked && <Lock className="w-3 h-3 text-amber-400" />}
                    <ParkingSquare className="w-3 h-3 text-sky-400" />
                    {p.nameJa}
                  </span>
                  <span className="tabular-nums text-emerald-300">
                    ₡{p.buildCost.toLocaleString()}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400">
                  収容 {p.capacity}台 · 初期料金 ₡{p.defaultFee}/h
                </div>
              </button>
            );
          })}
        </div>

        {/* 路上駐車料金TDMスライダー */}
        <div className="bg-black/30 border border-white/10 rounded-lg p-2">
          <div className="flex justify-between text-[10px] text-slate-300 mb-1">
            <span>標準路上駐車料金 (TDM制御)</span>
            <span className="tabular-nums font-semibold text-amber-300">
              ₡{props.streetParkingFeeDefault}/h
            </span>
          </div>
          <input
            type="range"
            aria-label="標準路上駐車料金"
            min={0}
            max={50}
            step={5}
            value={props.streetParkingFeeDefault}
            onChange={(e) => props.onChangeStreetParkingFeeDefault(Number(e.target.value))}
            className="w-full accent-sky-400 cursor-pointer"
          />
        </div>

        {props.parkingLots.length > 0 && (
          <div className="flex flex-col gap-1 max-h-[120px] overflow-y-auto">
            {props.parkingLots.map((lot) => (
              <div
                key={lot.id}
                className="bg-black/30 border border-white/10 rounded p-1.5 text-[10px]"
              >
                <div className="flex justify-between text-slate-200">
                  <span>{lot.nameJa}</span>
                  <span className="tabular-nums">
                    {lot.occupied}/{lot.capacity}台 · ₡{lot.feePerHour}/h
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={60}
                  step={5}
                  value={lot.feePerHour}
                  onChange={(e) => props.onChangeParkingLotFee(lot.id, Number(e.target.value))}
                  className="w-full accent-emerald-400 cursor-pointer mt-0.5"
                />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (activeTool === 'district') {
    return (
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200 flex items-center gap-1.5">
            <MapIcon className="w-3.5 h-3.5 text-sky-400" />
            地区（District）＆ポリシー
          </span>
          <span className="text-[10px] text-slate-400 tabular-nums">
            {props.districts.length}地区
          </span>
        </div>

        <div>
          <div className="flex justify-between text-[11px] text-slate-300 mb-1">
            <span>新規地区半径（マップ上をクリックで設定）</span>
            <span className="tabular-nums text-sky-300">{props.districtRadius}m</span>
          </div>
          <input
            type="range"
            min={50}
            max={220}
            step={10}
            value={props.districtRadius}
            onChange={(e) => props.onChangeDistrictRadius(Number(e.target.value))}
            className="w-full accent-sky-400 cursor-pointer"
          />
        </div>

        {props.districts.length === 0 ? (
          <div className="bg-black/30 border border-white/10 rounded-lg p-3 text-[11px] text-slate-400">
            マップ上をクリックして地区を作成すると、地区別の路上駐車料金・大型車通行止め・リサイクル・サービス輸入などを設定できます。
          </div>
        ) : (
          <div className="flex flex-col gap-2 max-h-[340px] overflow-y-auto pr-0.5">
            {props.districts.map((d) => (
              <div
                key={d.id}
                className="bg-black/35 border border-white/10 rounded-lg p-2 flex flex-col gap-1.5 text-[10px]"
              >
                <div className="flex items-center justify-between font-semibold text-slate-100">
                  <span className="flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: d.colorHex }}
                    />
                    {d.name}
                  </span>
                  <span className="text-slate-400">半径 {d.radius}m</span>
                </div>
                <div className="flex items-center justify-between text-slate-300">
                  <span>路上駐車料金: ₡{d.policies.streetParkingFee}/h</span>
                  <input
                    type="range"
                    min={0}
                    max={50}
                    step={5}
                    value={d.policies.streetParkingFee}
                    onChange={(e) =>
                      props.onUpdateDistrictPolicy(d.id, {
                        streetParkingFee: Number(e.target.value),
                      })
                    }
                    className="w-24 accent-sky-400 cursor-pointer"
                  />
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      { k: 'recycling', label: 'リサイクル' },
                      { k: 'speedBumps', label: 'スピードバンプ' },
                      { k: 'heavyTrafficBan', label: '大型車通行止め' },
                      { k: 'advancedPollutionControl', label: '高度汚染管理' },
                      { k: 'gatedCommunity', label: 'ゲーテッド地域' },
                      { k: 'serviceImportEnabled', label: 'サービス輸入' },
                    ] as const
                  ).map((pol) => {
                    const active = d.policies[pol.k];
                    return (
                      <button
                        key={pol.k}
                        type="button"
                        onClick={() =>
                          props.onUpdateDistrictPolicy(d.id, { [pol.k]: !active })
                        }
                        className={`py-1 px-1.5 rounded border text-left cursor-pointer ${
                          active
                            ? 'bg-emerald-600/80 border-emerald-400 text-white'
                            : 'bg-white/5 border-white/10 text-slate-300'
                        }`}
                      >
                        {pol.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (activeTool === 'economy') {
    const L = props.economyLedger;
    return (
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Coins className="w-3.5 h-3.5 text-emerald-400" />
            Economy 2.0 経済・財政
          </span>
          <span
            className={`tabular-nums text-[11px] font-semibold ${
              L.netBalance >= 0 ? 'text-emerald-300' : 'text-rose-400'
            }`}
          >
            {L.netBalance >= 0 ? '+' : ''}₡{L.netBalance.toLocaleString()}/月
          </span>
        </div>

        <div className="grid grid-cols-4 gap-1 bg-black/30 p-1 rounded-lg border border-white/10">
          {(
            [
              { id: 'ledger', label: '収支' },
              { id: 'tax', label: '税制' },
              { id: 'budget', label: '予算/輸入' },
              { id: 'loan', label: '融資' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setEconTab(t.id)}
              className={`py-1 rounded text-[10px] cursor-pointer ${
                econTab === t.id ? 'bg-sky-600 text-white font-semibold' : 'text-slate-300'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {econTab === 'ledger' && (
          <div className="bg-black/35 border border-white/10 rounded-lg p-2 space-y-1 text-[10px]">
            <div className="text-emerald-300 font-semibold">
              月間歳入: ₡{L.monthlyIncome.toLocaleString()}
            </div>
            <div className="flex justify-between text-slate-300">
              <span>住宅税(学歴別)</span>
              <span className="tabular-nums">₡{L.residentialTaxIncome.toLocaleString()}</span>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>商業/工業/オフィス税</span>
              <span className="tabular-nums">
                ₡{(L.commercialTaxIncome + L.industrialTaxIncome + L.officeTaxIncome).toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>電力・水道料金＋駐車＋輸出</span>
              <span className="tabular-nums">
                ₡{(L.utilityFeeIncome + L.parkingFeeIncome + L.powerExportIncome).toLocaleString()}
              </span>
            </div>
            <div className="border-t border-white/10 pt-1 text-rose-300 font-semibold">
              月間歳出: ₡{L.monthlyExpense.toLocaleString()}
            </div>
            <div className="flex justify-between text-slate-300">
              <span>施設維持＋従業員給与直接支出</span>
              <span className="tabular-nums">
                ₡{(L.serviceUpkeepExpense + L.employeeSalaryExpense).toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>サービス輸入＋電力輸入</span>
              <span className="tabular-nums">
                ₡{(L.serviceImportExpense + L.powerImportExpense).toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>
                マップタイル維持費 ({L.ownedTileCount}枚 / 無料9枚超過:{L.tileUpkeepRatePercent}%)
              </span>
              <span className="tabular-nums">₡{L.tileUpkeepExpense.toLocaleString()}</span>
            </div>
            <div className="border-t border-white/10 pt-1 text-sky-300 space-y-0.5">
              <div className="flex justify-between">
                <span>平均家賃(賃借人均等負担)</span>
                <span className="tabular-nums">₡{L.rentSampleAverage}</span>
              </div>
              <div className="flex justify-between">
                <span>世帯貯蓄平均 / 企業利益平均</span>
                <span className="tabular-nums">
                  ₡{L.householdSavingsAvg} / ₡{L.enterpriseProfitAvg}
                </span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>外部通勤者(税/人口除外)</span>
                <span className="tabular-nums">{L.externalCommutersExcluded}人</span>
              </div>
            </div>
          </div>
        )}

        {econTab === 'tax' && (
          <div className="flex flex-col gap-1.5 max-h-[320px] overflow-y-auto pr-0.5 text-[10px]">
            <div className="text-slate-400">マイナス税率（〜-10%）は補助金として支給されます</div>
            {(Object.keys(EDUCATION_LABELS) as EducationLevel[]).map((edu) => {
              const rate = props.taxRates.residentialByEdu[edu];
              return (
                <div key={edu} className="bg-black/30 p-1.5 rounded border border-white/10">
                  <div className="flex justify-between">
                    <span>住宅税 ({EDUCATION_LABELS[edu]})</span>
                    <span className={`tabular-nums font-semibold ${rate < 0 ? 'text-amber-300' : 'text-sky-300'}`}>
                      {rate}% {rate < 0 ? '(補助金)' : ''}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-10}
                    max={30}
                    step={1}
                    value={rate}
                    onChange={(e) =>
                      props.onChangeTaxRates({
                        ...props.taxRates,
                        residentialByEdu: {
                          ...props.taxRates.residentialByEdu,
                          [edu]: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full accent-sky-400 cursor-pointer"
                  />
                </div>
              );
            })}
            {(
              [
                { k: 'commercial', label: '商業税率' },
                { k: 'industrial', label: '工業税率' },
                { k: 'office', label: 'オフィス税率' },
              ] as const
            ).map((sec) => {
              const rate = props.taxRates[sec.k];
              return (
                <div key={sec.k} className="bg-black/30 p-1.5 rounded border border-white/10">
                  <div className="flex justify-between">
                    <span>{sec.label}</span>
                    <span className={`tabular-nums font-semibold ${rate < 0 ? 'text-amber-300' : 'text-emerald-300'}`}>
                      {rate}% {rate < 0 ? '(補助金)' : ''}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-10}
                    max={30}
                    step={1}
                    value={rate}
                    onChange={(e) =>
                      props.onChangeTaxRates({
                        ...props.taxRates,
                        [sec.k]: Number(e.target.value),
                      })
                    }
                    className="w-full accent-emerald-400 cursor-pointer"
                  />
                </div>
              );
            })}
          </div>
        )}

        {econTab === 'budget' && (
          <div className="flex flex-col gap-1.5 max-h-[320px] overflow-y-auto pr-0.5 text-[10px]">
            <button
              type="button"
              onClick={props.onToggleServiceImport}
              className={`py-1.5 px-2 rounded border text-left font-medium cursor-pointer ${
                props.serviceImportEnabled
                  ? 'bg-amber-600/80 border-amber-400 text-white'
                  : 'bg-white/5 border-white/15 text-slate-300'
              }`}
            >
              都市サービス輸入: {props.serviceImportEnabled ? 'ON (人口比例費用発生)' : 'OFF (パッシブカバーなし)'}
            </button>
            <div className="bg-black/30 p-1.5 rounded border border-white/10">
              <div className="flex justify-between">
                <span>電力使用料金</span>
                <span className="tabular-nums text-amber-300">{props.utilityFees.electricityFeePercent}%</span>
              </div>
              <input
                type="range"
                min={50}
                max={150}
                step={5}
                value={props.utilityFees.electricityFeePercent}
                onChange={(e) =>
                  props.onChangeUtilityFees({
                    ...props.utilityFees,
                    electricityFeePercent: Number(e.target.value),
                  })
                }
                className="w-full accent-amber-400 cursor-pointer"
              />
              <div className="flex justify-between mt-1">
                <span>水道使用料金</span>
                <span className="tabular-nums text-sky-300">{props.utilityFees.waterFeePercent}%</span>
              </div>
              <input
                type="range"
                min={50}
                max={150}
                step={5}
                value={props.utilityFees.waterFeePercent}
                onChange={(e) =>
                  props.onChangeUtilityFees({
                    ...props.utilityFees,
                    waterFeePercent: Number(e.target.value),
                  })
                }
                className="w-full accent-sky-400 cursor-pointer"
              />
            </div>
            {SERVICE_CATEGORIES_ORDER.map((c) => {
              const pct = props.serviceBudgets[c.id];
              return (
                <div key={c.id} className="bg-black/30 p-1.5 rounded border border-white/10">
                  <div className="flex justify-between">
                    <span>{c.labelJa}予算</span>
                    <span className="tabular-nums text-sky-300">{pct}%</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={150}
                    step={5}
                    value={pct}
                    onChange={(e) => props.onChangeServiceBudget(c.id, Number(e.target.value))}
                    className="w-full accent-sky-400 cursor-pointer"
                  />
                </div>
              );
            })}
          </div>
        )}

        {econTab === 'loan' && (
          <div className="bg-black/35 border border-white/10 rounded-lg p-2.5 space-y-2 text-[11px]">
            <div className="flex justify-between">
              <span className="text-slate-400">現在の借入残高</span>
              <span className="tabular-nums font-semibold text-amber-300">
                ₡{props.loanBalance.toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">融資上限 (Milestone Lv.{props.milestoneLevel})</span>
              <span className="tabular-nums text-sky-300">₡{maxLoanCap.toLocaleString()}</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => props.onBorrowLoan(25_000)}
                className="py-1.5 rounded bg-emerald-600/80 hover:bg-emerald-500 text-white text-[10px] cursor-pointer"
              >
                +₡25,000 借入
              </button>
              <button
                type="button"
                onClick={() => props.onRepayLoan(25_000)}
                className="py-1.5 rounded bg-sky-600/80 hover:bg-sky-500 text-white text-[10px] cursor-pointer"
              >
                ₡25,000 返済
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (activeTool === 'progression') {
    const selectedTilesPrice = props.mapTiles
      .filter((t) => selectedTileIds.includes(t.id) && !t.owned)
      .reduce((acc, t) => acc + t.price, 0);

    return (
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5 text-amber-400" />
            進行・開発ツリー・タイル
          </span>
          <span className="tabular-nums text-[10px] text-amber-300 font-semibold">
            Lv.{props.milestoneLevel} · {props.devPointsAvailable}pt
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1 bg-black/30 p-1 rounded-lg border border-white/10">
          {(
            [
              { id: 'milestones', label: '20マイルストーン' },
              { id: 'devtree', label: '開発ツリー' },
              { id: 'tiles', label: 'マップタイル' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setProgTab(t.id)}
              className={`py-1 rounded text-[10px] cursor-pointer ${
                progTab === t.id ? 'bg-sky-600 text-white font-semibold' : 'text-slate-300'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {progTab === 'milestones' && (
          <div className="flex flex-col gap-1 max-h-[330px] overflow-y-auto pr-0.5 text-[10px]">
            <div className="bg-black/35 p-2 rounded border border-white/10 flex justify-between">
              <span>現在 XP: {props.xp.toLocaleString()}</span>
              <span>拡張許可累計: {props.tilePermitsTotal}枚</span>
            </div>
            {MILESTONES.map((m) => {
              const reached = props.milestoneLevel >= m.level;
              return (
                <div
                  key={m.level}
                  className={`p-2 rounded-lg border ${
                    reached
                      ? 'bg-emerald-950/35 border-emerald-500/40 text-slate-100'
                      : 'bg-black/25 border-white/10 text-slate-400'
                  }`}
                >
                  <div className="flex items-center justify-between font-medium">
                    <span className="flex items-center gap-1">
                      {reached ? (
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Lock className="w-3 h-3 text-slate-500" />
                      )}
                      {m.nameJa}
                    </span>
                    <span className="tabular-nums text-amber-300">+₡{m.cashReward.toLocaleString()}</span>
                  </div>
                  <div className="text-[9px] mt-0.5 flex justify-between opacity-90">
                    <span>必要XP {m.xpRequired.toLocaleString()} · 開発+{m.devPointsAdd}pt</span>
                    <span>拡張+{m.tilePermitsAdd}枚 · 融資+{Math.round(m.loanCapAdd / 1000)}k</span>
                  </div>
                  <div className="text-[9px] text-sky-300 mt-0.5 line-clamp-1">
                    解放: {m.unlocksJa.join('、')}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {progTab === 'devtree' && (
          <div className="flex flex-col gap-1.5 max-h-[330px] overflow-y-auto pr-0.5 text-[10px]">
            <div className="bg-black/30 p-1.5 rounded border border-white/10 flex justify-between">
              <span>所持開発ポイント: {props.devPointsAvailable} pt</span>
              <span>使用済: {props.devPointsSpent} pt</span>
            </div>
            {DEV_TREE_NODES.map((node) => {
              const unlocked = props.unlockedDevTreeIds.includes(node.id);
              const prereqsMet = node.prereqIds.every((p) => props.unlockedDevTreeIds.includes(p));
              const canBuy = !unlocked && prereqsMet && props.devPointsAvailable >= node.costPoints;
              return (
                <button
                  key={node.id}
                  type="button"
                  disabled={!canBuy}
                  onClick={() => props.onUnlockDevNode(node.id)}
                  className={`p-2 rounded-lg border text-left ${
                    unlocked
                      ? 'bg-emerald-950/35 border-emerald-500/40 text-emerald-200'
                      : canBuy
                      ? 'bg-sky-600/30 border-sky-400 text-white hover:bg-sky-600/45 cursor-pointer'
                      : 'bg-black/25 border-white/10 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <div className="flex justify-between font-medium text-[11px]">
                    <span className="flex items-center gap-1">
                      <GitBranch className="w-3 h-3" />
                      Tier {node.tier}: {node.nameJa}
                    </span>
                    <span className="tabular-nums">
                      {unlocked ? '取得済' : `${node.costPoints} pt`}
                    </span>
                  </div>
                  <div className="text-[9px] opacity-85 mt-0.5">{node.descriptionJa}</div>
                </button>
              );
            })}
          </div>
        )}

        {progTab === 'tiles' && (
          <div className="flex flex-col gap-2 text-[10px]">
            <div className="bg-black/30 p-2 rounded border border-white/10 space-y-0.5">
              <div className="flex justify-between">
                <span>
                  所有タイル: {props.ownedTileCount} / 許可上限 {props.tilePermitsTotal}
                </span>
                <span className="text-amber-300">
                  無料枠 {FREE_MAP_TILES_THRESHOLD}枚
                </span>
              </div>
              <div className="text-[9px] text-slate-400">
                非隣接タイル複数選択購入可。10枚目以降は全所有タイルに維持費5〜25%課金。
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 bg-black/40 p-1.5 rounded-lg border border-white/10">
              {props.mapTiles.map((tile) => {
                const picked = selectedTileIds.includes(tile.id);
                return (
                  <button
                    key={tile.id}
                    type="button"
                    disabled={tile.owned}
                    title={`(${tile.col},${tile.row}) 価格: ₡${tile.price.toLocaleString()} / 建設可能:${Math.round(
                      tile.buildableRatio * 100
                    )}% / 鉱石:${Math.round(tile.resources.ore * 100)}%`}
                    onClick={() =>
                      setSelectedTileIds((prev) =>
                        prev.includes(tile.id)
                          ? prev.filter((x) => x !== tile.id)
                          : [...prev, tile.id]
                      )
                    }
                    className={`aspect-square rounded border text-[9px] flex items-center justify-center ${
                      tile.owned
                        ? 'bg-emerald-600/50 border-emerald-400 text-white'
                        : picked
                        ? 'bg-amber-500 border-amber-200 text-slate-950 font-bold cursor-pointer'
                        : 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/15 cursor-pointer'
                    }`}
                  >
                    {tile.owned ? '✓' : `${Math.round(tile.price / 1000)}k`}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={selectedTileIds.length === 0}
              onClick={() => {
                props.onPurchaseTiles(selectedTileIds);
                setSelectedTileIds([]);
              }}
              className={`py-1.5 px-2.5 rounded font-medium text-[11px] ${
                selectedTileIds.length > 0
                  ? 'bg-amber-600 hover:bg-amber-500 text-white cursor-pointer'
                  : 'bg-white/5 text-slate-500 cursor-not-allowed'
              }`}
            >
              選択 {selectedTileIds.length}タイル購入 (₡{selectedTilesPrice.toLocaleString()})
            </button>
          </div>
        )}
      </div>
    );
  }

  return null;
};
