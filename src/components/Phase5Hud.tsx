// === [MODULE: UI & Overlay] ===
// Phase 5 完全版3ゾーンガラスHUDコンポーネント群：
// - InfoviewDrawer (全33層インフォビュー + 風向/水流矢印排他制御 + カラー凡例)
// - RightSocialPanel (Chirper / 通知ログ / Event Journal / フォロー市民)
// - SelectedEntityPanel (建物 / サービス施設 / 車両 / 市民の詳細インスペクタ)
// - Phase5LeftPanel (公園・署名建物・気候/天候・自然災害・Photo Mode)

import React, { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Camera,
  CloudRain,
  Compass,
  Flame,
  Heart,
  Landmark,
  MessageSquare,
  ScrollText,
  Trees,
  Users,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import { getServiceSpec } from '../engine/cityServices';
import {
  getInfoviewSpec,
  INFOVIEWS_33,
  WATER_FLOW_ARROW_VIEW,
  WIND_ARROW_VIEW,
} from '../engine/infoviews';
import {
  ActiveDisaster,
  ChirperMessage,
  DisasterType,
  EventJournalEntry,
  FollowedCitizen,
  InfoviewId,
  LandmarkPlacement,
  NotificationItem,
  PhotoModeSettings,
  ServiceBuildingInstance,
  VehicleAgent,
  WeatherState,
  ZonedBuilding,
} from '../engine/types';
import { getZoneSpec } from '../engine/zoning';

const INFOVIEW_CATEGORIES: Array<{
  id: 'utility' | 'service' | 'traffic' | 'city' | 'resource' | 'pollution';
  label: string;
}> = [
  { id: 'utility', label: 'インフラ網' },
  { id: 'service', label: '都市サービス' },
  { id: 'traffic', label: '交通・駐車' },
  { id: 'city', label: '都市統計' },
  { id: 'resource', label: '天然資源' },
  { id: 'pollution', label: '汚染・公害' },
];

export const InfoviewDrawer: React.FC<{
  open: boolean;
  blurClass: string;
  activeInfoviewId: InfoviewId;
  showWindArrows: boolean;
  showWaterFlowArrows: boolean;
  onSelectInfoview: (id: InfoviewId) => void;
  onClose: () => void;
}> = ({
  open,
  blurClass,
  activeInfoviewId,
  showWindArrows,
  showWaterFlowArrows,
  onSelectInfoview,
  onClose,
}) => {
  if (!open) return null;
  const activeSpec = getInfoviewSpec(activeInfoviewId);

  return (
    <div
      data-testid="infoview-drawer"
      className={`cs2-panel cs2-infoview-drawer ${blurClass} fixed top-[66px] left-[348px] z-40 w-[348px] max-h-[calc(100vh-196px)] overflow-y-auto rounded-xl p-3 text-xs text-slate-100 flex flex-col gap-2.5`}
    >
      <div className="flex items-center justify-between border-b border-white/12 pb-2">
        <div>
          <div className="font-semibold text-sm text-sky-300">インフォビュー（全33層）</div>
          <div className="text-[10px] text-slate-400">
            良好＝緑／警告＝赤 · 濃度＝青〜赤 · 風向⇔水流は排他表示
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="インフォビューを閉じる"
          className="p-1 rounded hover:bg-white/10 text-slate-300 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* アクティブ凡例＆排他矢印コントロール */}
      <div className="rounded-lg bg-black/30 border border-white/10 p-2 flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="font-medium text-slate-200">
            {activeSpec ? activeSpec.labelJa : '通常表示（解除中）'}
          </span>
          {activeInfoviewId !== 'none' && (
            <button
              type="button"
              onClick={() => onSelectInfoview('none')}
              className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] cursor-pointer"
            >
              解除
            </button>
          )}
        </div>
        {activeSpec && (
          <>
            <div className="text-[10px] text-slate-400">{activeSpec.descriptionJa}</div>
            <div className="flex items-center gap-2 text-[10px] text-slate-300">
              <span>{activeSpec.legendLowJa}</span>
              <div
                className={`h-2 flex-1 rounded-full ${
                  activeSpec.visualMode === 'good_bad'
                    ? 'bg-gradient-to-r from-red-500 via-amber-400 to-emerald-500'
                    : activeSpec.visualMode === 'concentration'
                    ? 'bg-gradient-to-r from-blue-500 via-yellow-400 to-red-500'
                    : activeSpec.visualMode === 'zones'
                    ? 'bg-gradient-to-r from-emerald-500 via-sky-500 to-purple-500'
                    : 'bg-gradient-to-r from-sky-500 to-emerald-400'
                }`}
              />
              <span>{activeSpec.legendHighJa}</span>
            </div>
          </>
        )}

        <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-white/10">
          <button
            type="button"
            data-testid="toggle-wind-arrows"
            onClick={() => onSelectInfoview(activeInfoviewId === 'wind' ? 'none' : WIND_ARROW_VIEW.id)}
            className={`py-1 px-2 rounded border text-[11px] flex items-center justify-center gap-1 cursor-pointer ${
              showWindArrows
                ? 'bg-sky-600/80 border-sky-300 text-white font-medium'
                : 'bg-white/5 border-white/12 text-slate-300 hover:bg-white/10'
            }`}
          >
            <Wind className="w-3.5 h-3.5" />
            <span>風向矢印 {showWindArrows ? 'ON' : 'OFF'}</span>
          </button>
          <button
            type="button"
            data-testid="toggle-water-arrows"
            onClick={() =>
              onSelectInfoview(
                activeInfoviewId === 'water_flow' ? 'none' : WATER_FLOW_ARROW_VIEW.id
              )
            }
            className={`py-1 px-2 rounded border text-[11px] flex items-center justify-center gap-1 cursor-pointer ${
              showWaterFlowArrows
                ? 'bg-cyan-600/80 border-cyan-300 text-white font-medium'
                : 'bg-white/5 border-white/12 text-slate-300 hover:bg-white/10'
            }`}
          >
            <Waves className="w-3.5 h-3.5" />
            <span>水流矢印 {showWaterFlowArrows ? 'ON' : 'OFF'}</span>
          </button>
        </div>
      </div>

      {/* 全33層カテゴリーグリッド */}
      <div className="flex flex-col gap-2">
        {INFOVIEW_CATEGORIES.map((cat) => {
          const items = INFOVIEWS_33.filter((v) => v.category === cat.id);
          return (
            <div key={cat.id}>
              <div className="text-[10px] font-semibold text-slate-400 mb-1">{cat.label}</div>
              <div className="grid grid-cols-2 gap-1">
                {items.map((view) => {
                  const selected = activeInfoviewId === view.id;
                  return (
                    <button
                      key={view.id}
                      type="button"
                      data-infoview-option={view.id}
                      onClick={() => onSelectInfoview(selected ? 'none' : view.id)}
                      className={`text-left px-2 py-1 rounded border text-[11px] truncate cursor-pointer transition-colors ${
                        selected
                          ? 'bg-sky-600 border-sky-300 text-white font-medium'
                          : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
                      }`}
                      title={view.descriptionJa}
                    >
                      {view.labelJa}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const RightSocialPanel: React.FC<{
  blurClass: string;
  chirper: ChirperMessage[];
  notifications: NotificationItem[];
  eventJournal: EventJournalEntry[];
  followedCitizens: FollowedCitizen[];
  onToggleFollowCitizen: (id: string) => void;
  onSelectCitizen: (id: string) => void;
}> = ({
  blurClass,
  chirper,
  notifications,
  eventJournal,
  followedCitizens,
  onToggleFollowCitizen,
  onSelectCitizen,
}) => {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'chirper' | 'notif' | 'journal' | 'citizens'>('chirper');

  return (
    <aside className="cs2-right-rail fixed top-[66px] right-3 z-20 flex flex-col items-end gap-2">
      <div className={`cs2-panel ${blurClass} rounded-xl p-1 flex items-center gap-1 text-[11px]`}>
        {(
          [
            { id: 'chirper', label: 'Chirper', icon: MessageSquare, count: chirper.length },
            { id: 'notif', label: '通知', icon: Bell, count: notifications.length },
            { id: 'journal', label: '記録', icon: ScrollText, count: eventJournal.length },
            { id: 'citizens', label: '市民', icon: Users, count: followedCitizens.filter((c) => c.following).length },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = open && tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`right-tab-${item.id}`}
              onClick={() => {
                if (open && tab === item.id) setOpen(false);
                else {
                  setTab(item.id);
                  setOpen(true);
                }
              }}
              className={`px-2 py-1 rounded-lg flex items-center gap-1 cursor-pointer transition-colors ${
                active ? 'bg-sky-600 text-white font-semibold' : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
              <span className="text-[10px] opacity-80 tabular-nums">{item.count}</span>
            </button>
          );
        })}
      </div>

      {open && (
        <div
          data-testid="right-social-drawer"
          className={`cs2-panel cs2-right-drawer ${blurClass} w-[304px] max-h-[calc(100vh-240px)] overflow-y-auto rounded-xl p-3 text-xs text-slate-100 flex flex-col gap-2`}
        >
          {tab === 'chirper' && (
            <>
              <div className="font-semibold text-sky-300 border-b border-white/10 pb-1">
                Chirper（市民のリアルタイムの声）
              </div>
              {chirper.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-lg p-2 border ${
                    m.sentiment === 'positive'
                      ? 'bg-emerald-950/35 border-emerald-400/25'
                      : m.sentiment === 'negative'
                      ? 'bg-rose-950/35 border-rose-400/25'
                      : 'bg-white/5 border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-slate-200">
                      {m.author} <span className="text-slate-400">{m.handle}</span>
                    </span>
                    <span className="text-slate-400 tabular-nums">{m.dateLabel}</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-200">{m.textJa}</p>
                  <div className="mt-1 text-[10px] text-slate-400 flex items-center gap-1">
                    <Heart className="w-3 h-3 text-rose-400" />
                    <span className="tabular-nums">{m.likes}</span>
                  </div>
                </div>
              ))}
            </>
          )}

          {tab === 'notif' && (
            <>
              <div className="font-semibold text-amber-300 border-b border-white/10 pb-1">
                通知ログ
              </div>
              {notifications.length === 0 ? (
                <div className="text-slate-400 text-[11px]">現在、通知はありません。</div>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`rounded-lg p-2 border ${
                      n.level === 'critical'
                        ? 'bg-rose-950/40 border-rose-400/40'
                        : n.level === 'milestone'
                        ? 'bg-sky-950/40 border-sky-400/35'
                        : n.level === 'warn'
                        ? 'bg-amber-950/40 border-amber-400/35'
                        : 'bg-white/5 border-white/10'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-semibold text-slate-100">{n.titleJa}</span>
                      <span className="text-slate-400 tabular-nums">{n.dateLabel}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-300">{n.detailJa}</div>
                  </div>
                ))
              )}
            </>
          )}

          {tab === 'journal' && (
            <>
              <div className="font-semibold text-emerald-300 border-b border-white/10 pb-1">
                Event Journal（都市年代記）
              </div>
              {eventJournal.map((ev) => (
                <div key={ev.id} className="rounded-lg p-2 bg-white/5 border border-white/10">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-slate-200">{ev.titleJa}</span>
                    <span className="text-slate-400 tabular-nums">{ev.dateLabel}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-300">{ev.detailJa}</div>
                </div>
              ))}
            </>
          )}

          {tab === 'citizens' && (
            <>
              <div className="font-semibold text-purple-300 border-b border-white/10 pb-1">
                フォロー中市民（幸福度内訳）
              </div>
              {followedCitizens.map((c) => (
                <div
                  key={c.id}
                  onClick={() => onSelectCitizen(c.id)}
                  className="rounded-lg p-2 bg-white/5 border border-white/10 hover:bg-white/10 cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-100">{c.name}</div>
                      <div className="text-[10px] text-slate-400">
                        {c.jobLabel} · 幸福 {c.happinessPercent}%
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFollowCitizen(c.id);
                      }}
                      className={`px-2 py-0.5 rounded text-[10px] border cursor-pointer ${
                        c.following
                          ? 'bg-emerald-600/70 border-emerald-400 text-white'
                          : 'bg-white/5 border-white/15 text-slate-300'
                      }`}
                    >
                      {c.following ? 'フォロー中' : 'フォロー'}
                    </button>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {c.happinessBreakdown.map((b, idx) => (
                      <span
                        key={idx}
                        className={`text-[10px] px-1.5 py-0.5 rounded ${
                          b.delta >= 0
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {b.labelJa} {b.delta >= 0 ? `+${b.delta}` : b.delta}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </aside>
  );
};

export const SelectedEntityPanel: React.FC<{
  blurClass: string;
  building: ZonedBuilding | null;
  service: ServiceBuildingInstance | null;
  vehicle: VehicleAgent | null;
  citizen: FollowedCitizen | null;
  onUpgradeService: (svcId: string, upId: string) => void;
  onToggleServiceDistrictRestrict: (svcId: string) => void;
  onToggleFollowCitizen: (id: string) => void;
  onClose: () => void;
}> = ({
  blurClass,
  building,
  service,
  vehicle,
  citizen,
  onUpgradeService,
  onToggleServiceDistrictRestrict,
  onToggleFollowCitizen,
  onClose,
}) => {
  if (!building && !service && !vehicle && !citizen) return null;

  return (
    <div
      data-testid="selected-entity-panel"
      className={`cs2-panel cs2-selected-panel ${blurClass} fixed bottom-[122px] right-3 z-25 w-[290px] max-h-[calc(100vh-260px)] overflow-y-auto rounded-xl p-3 text-xs text-slate-100 flex flex-col gap-2`}
    >
      <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
        <span className="font-semibold text-sky-300">
          {building
            ? `${getZoneSpec(building.zoneType)?.nameJa ?? building.zoneType} Lv.${building.level}`
            : service
            ? `${getServiceSpec(service.specId)?.nameJa ?? 'サービス施設'}`
            : vehicle
            ? `車両詳細 (${vehicle.kind})`
            : `市民詳細 (${citizen?.name})`}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="選択パネルを閉じる"
          className="p-0.5 rounded hover:bg-white/10 text-slate-300 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {building && (
        <div className="flex flex-col gap-1.5 text-[11px]">
          <div className="grid grid-cols-2 gap-1 bg-black/25 rounded p-2">
            <span className="text-slate-400">維持費/月</span>
            <span className="text-right tabular-nums text-amber-300">₡{building.maintenanceCost.toLocaleString()}</span>
            <span className="text-slate-400">区画サイズ</span>
            <span className="text-right tabular-nums">{building.cols}×{building.rows} ({building.cols * building.rows}セル)</span>
            <span className="text-slate-400">世帯 / 雇用</span>
            <span className="text-right tabular-nums">{building.households}世帯 / {building.jobs}人</span>
            <span className="text-slate-400">電力 / 上水 / ゴミ</span>
            <span className="text-right tabular-nums">
              {Math.max(1, Math.round(building.cols * building.rows * 0.4))}MW · {Math.max(2, building.cols * building.rows)}m³ · {Math.max(1, building.level)}t
            </span>
          </div>
          <div className="text-[10px] text-slate-400">
            地価 {Math.round(building.landValue)} · 家賃目安 ₡{Math.round(building.rentPerTenant)} · 状態 {Math.round(building.condition)}%
          </div>
        </div>
      )}

      {service && (() => {
        const spec = getServiceSpec(service.specId);
        return (
          <div className="flex flex-col gap-1.5 text-[11px]">
            <div className="grid grid-cols-2 gap-1 bg-black/25 rounded p-2">
              <span className="text-slate-400">稼働効率</span>
              <span className="text-right tabular-nums text-emerald-300">{service.efficiencyPercent}%</span>
              <span className="text-slate-400">職員充足率</span>
              <span className="text-right tabular-nums">{Math.round(service.staffingRate * 100)}%</span>
              <span className="text-slate-400">負荷 / 容量</span>
              <span className="text-right tabular-nums">{Math.round(service.loadUsed)} / {service.capacityTotal}</span>
            </div>
            <button
              type="button"
              onClick={() => onToggleServiceDistrictRestrict(service.id)}
              className={`py-1 px-2 rounded border text-[10px] cursor-pointer ${
                service.restrictedToDistrict
                  ? 'bg-sky-600/80 border-sky-300 text-white'
                  : 'bg-white/5 border-white/15 text-slate-300'
              }`}
            >
              地区限定運用: {service.restrictedToDistrict ? 'ON' : 'OFF'}
            </button>
            {spec && spec.upgrades.length > 0 && (
              <div className="flex flex-col gap-1">
                {spec.upgrades.map((up) => {
                  const done = service.activeUpgrades.includes(up.id);
                  return (
                    <button
                      key={up.id}
                      type="button"
                      disabled={done}
                      onClick={() => onUpgradeService(service.id, up.id)}
                      className={`px-2 py-1 rounded border text-left text-[10px] cursor-pointer disabled:opacity-50 ${
                        done
                          ? 'bg-emerald-900/40 border-emerald-400/40 text-emerald-200'
                          : 'bg-white/5 border-white/15 hover:bg-white/10 text-slate-200'
                      }`}
                    >
                      {done ? '✓ ' : '+ '}
                      {up.nameJa}（₡{up.cost.toLocaleString()}）
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {vehicle && (
        <div className="grid grid-cols-2 gap-1 bg-black/25 rounded p-2 text-[11px]">
          <span className="text-slate-400">種別</span>
          <span className="text-right">{vehicle.kind}</span>
          <span className="text-slate-400">現在速度</span>
          <span className="text-right tabular-nums text-sky-300">{Math.round(vehicle.speedKmh)} km/h</span>
          <span className="text-slate-400">年齢層重み</span>
          <span className="text-right">{vehicle.ageGroup}</span>
          <span className="text-slate-400">総合コスト</span>
          <span className="text-right tabular-nums">{vehicle.costBreakdown.total.toFixed(1)}</span>
          <span className="text-slate-400">緊急回避</span>
          <span className="text-right">{vehicle.yieldingToEmergency ? '譲譲中' : '通常'}</span>
        </div>
      )}

      {citizen && (
        <div className="flex flex-col gap-1.5 text-[11px]">
          <div className="grid grid-cols-2 gap-1 bg-black/25 rounded p-2">
            <span className="text-slate-400">年齢層 / 学歴</span>
            <span className="text-right">{citizen.ageGroup} / {citizen.education}</span>
            <span className="text-slate-400">職業</span>
            <span className="text-right">{citizen.jobLabel}</span>
            <span className="text-slate-400">行動</span>
            <span className="text-right">{citizen.activityJa}</span>
            <span className="text-slate-400">幸福度</span>
            <span className="text-right tabular-nums text-emerald-300">{citizen.happinessPercent}%</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {citizen.happinessBreakdown.map((b, i) => (
              <span
                key={i}
                className={`text-[10px] px-1.5 py-0.5 rounded ${
                  b.delta >= 0 ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                {b.labelJa} {b.delta >= 0 ? `+${b.delta}` : b.delta}
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => onToggleFollowCitizen(citizen.id)}
            className={`py-1 rounded border text-[11px] cursor-pointer ${
              citizen.following
                ? 'bg-emerald-600/80 border-emerald-400 text-white'
                : 'bg-white/5 border-white/15 text-slate-200'
            }`}
          >
            {citizen.following ? 'フォロー中（クリックで解除）' : 'この市民をフォロー'}
          </button>
        </div>
      )}
    </div>
  );
};

export const Phase5LeftPanel: React.FC<{
  mode: 'park' | 'signature' | 'photomode';
  landmarks: LandmarkPlacement[];
  weather: WeatherState;
  southernHemisphere: boolean;
  weatherOverride: 'auto' | 'clear' | 'overcast';
  disasters: ActiveDisaster[];
  totalDisasterRepairPaid: number;
  photoMode: PhotoModeSettings;
  onSelectPlacementTool: (tool: 'park' | 'signature') => void;
  onChangeWeatherControls: (southern: boolean, override: 'auto' | 'clear' | 'overcast') => void;
  onTriggerDisaster: (type: DisasterType) => void;
  onChangePhotoMode: (next: PhotoModeSettings) => void;
}> = ({
  mode,
  landmarks,
  weather,
  southernHemisphere,
  weatherOverride,
  disasters,
  totalDisasterRepairPaid,
  photoMode,
  onSelectPlacementTool,
  onChangeWeatherControls,
  onTriggerDisaster,
  onChangePhotoMode,
}) => {
  const photoSection = (
      <div key="photo" className="rounded-lg bg-black/25 border border-white/10 p-2.5 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-amber-300 flex items-center gap-1.5">
            <Camera className="w-3.5 h-3.5" />
            <span>Photo Mode（撮影調整）</span>
          </span>
          <button
            type="button"
            data-testid="toggle-photo-mode"
            onClick={() => onChangePhotoMode({ ...photoMode, enabled: !photoMode.enabled })}
            className={`px-2 py-0.5 rounded border text-[10px] cursor-pointer ${
              photoMode.enabled
                ? 'bg-amber-500 text-slate-950 border-amber-300 font-semibold'
                : 'bg-white/5 border-white/15 text-slate-300'
            }`}
          >
            {photoMode.enabled ? 'ON' : 'OFF'}
          </button>
        </div>

        <label className="flex items-center justify-between text-[11px] text-slate-300 cursor-pointer">
          <span>時間停止（Freeze）</span>
          <input
            type="checkbox"
            checked={photoMode.timeFreeze}
            onChange={(e) => onChangePhotoMode({ ...photoMode, timeFreeze: e.target.checked })}
            className="accent-amber-400"
          />
        </label>

        {(
          [
            { key: 'fov', label: 'FOV（画角）', min: 30, max: 75, step: 1, unit: '°' },
            { key: 'exposure', label: '露出', min: 0.6, max: 1.6, step: 0.05, unit: '×' },
            { key: 'saturation', label: '彩度', min: 0.5, max: 1.6, step: 0.05, unit: '×' },
            { key: 'contrast', label: 'コントラスト', min: 0.7, max: 1.4, step: 0.05, unit: '×' },
            { key: 'vignette', label: '周辺減光', min: 0, max: 0.8, step: 0.05, unit: '' },
          ] as const
        ).map((sl) => (
          <div key={sl.key} className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[10px] text-slate-300">
              <span>{sl.label}</span>
              <span className="tabular-nums">
                {photoMode[sl.key]}
                {sl.unit}
              </span>
            </div>
            <input
              type="range"
              min={sl.min}
              max={sl.max}
              step={sl.step}
              value={photoMode[sl.key]}
              onChange={(e) =>
                onChangePhotoMode({
                  ...photoMode,
                  enabled: true,
                  [sl.key]: parseFloat(e.target.value),
                })
              }
              className="w-full accent-amber-400 cursor-pointer"
            />
          </div>
        ))}
      </div>
  );

  return (
    <div className="flex flex-col gap-3 text-xs">
      {mode === 'photomode' && photoSection}
      {/* 公園 & 署名建物 */}
      <div className="rounded-lg bg-black/25 border border-white/10 p-2.5 flex flex-col gap-2">
        <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
          <Trees className="w-3.5 h-3.5" />
          <span>公園・署名建物（クリックで3D配置）</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onSelectPlacementTool('park')}
            className={`p-2 rounded border text-left cursor-pointer ${
              mode === 'park'
                ? 'bg-emerald-600/70 border-emerald-300 text-white'
                : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
            }`}
          >
            <div className="font-medium flex items-center gap-1">
              <Trees className="w-3 h-3" /> 中央噴水公園
            </div>
            <div className="text-[10px] opacity-80">₡6,500 · 地価+16 / 幸福+12</div>
          </button>
          <button
            type="button"
            onClick={() => onSelectPlacementTool('signature')}
            className={`p-2 rounded border text-left cursor-pointer ${
              mode === 'signature'
                ? 'bg-purple-600/70 border-purple-300 text-white'
                : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
            }`}
          >
            <div className="font-medium flex items-center gap-1">
              <Landmark className="w-3 h-3" /> 署名タワー
            </div>
            <div className="text-[10px] opacity-80">₡45,000 · 地価+34 / 維持₡0</div>
          </button>
        </div>
        <div className="text-[10px] text-slate-400">
          配置済み: 公園 {landmarks.filter((l) => l.kind === 'park').length} / 署名建物 {landmarks.filter((l) => l.kind === 'signature').length}
        </div>
      </div>

      {/* 気候・天候コントロール */}
      <div className="rounded-lg bg-black/25 border border-white/10 p-2.5 flex flex-col gap-2">
        <div className="font-semibold text-sky-300 flex items-center gap-1.5">
          <CloudRain className="w-3.5 h-3.5" />
          <span>気候・天候・季節反転</span>
        </div>
        <div className="grid grid-cols-2 gap-1 text-[11px] bg-black/25 rounded p-2">
          <span className="text-slate-400">実効季節 / 気温</span>
          <span className="text-right tabular-nums">
            {weather.effectiveSeason} / {weather.temperatureC}°C
          </span>
          <span className="text-slate-400">太陽光発電倍率</span>
          <span className={`text-right tabular-nums ${weather.isOvercast ? 'text-amber-300' : 'text-emerald-300'}`}>
            {Math.round(weather.solarMultiplier * 100)}%
          </span>
          <span className="text-slate-400">冷暖房電力倍率</span>
          <span className="text-right tabular-nums">×{weather.heatingCoolingPowerMultiplier.toFixed(2)}</span>
          <span className="text-slate-400">余暇選好</span>
          <span className="text-right">
            {weather.leisurePreference === 'outdoor'
              ? '屋外レジャー'
              : weather.leisurePreference === 'indoor'
              ? '屋内レジャー'
              : '混合'}
          </span>
          <span className="text-slate-400">風向 / 風速</span>
          <span className="text-right tabular-nums flex items-center justify-end gap-1">
            <Compass className="w-3 h-3" /> {weather.windDirDeg}° / {weather.windSpeedMs}m/s
          </span>
        </div>

        <button
          type="button"
          data-testid="toggle-southern-hemisphere"
          onClick={() => onChangeWeatherControls(!southernHemisphere, weatherOverride)}
          className={`py-1 px-2 rounded border text-[11px] cursor-pointer ${
            southernHemisphere
              ? 'bg-indigo-600/80 border-indigo-300 text-white'
              : 'bg-white/5 border-white/12 text-slate-300'
          }`}
        >
          南半球シーズン反転: {southernHemisphere ? 'ON（南北逆転）' : 'OFF（北半球）'}
        </button>

        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { id: 'auto', label: '自動' },
              { id: 'clear', label: '快晴' },
              { id: 'overcast', label: '曇天(-25%)' },
            ] as const
          ).map((ov) => (
            <button
              key={ov.id}
              type="button"
              onClick={() => onChangeWeatherControls(southernHemisphere, ov.id)}
              className={`py-1 rounded border text-[10px] cursor-pointer ${
                weatherOverride === ov.id
                  ? 'bg-sky-600 border-sky-300 text-white font-medium'
                  : 'bg-white/5 border-white/12 text-slate-300'
              }`}
            >
              {ov.label}
            </button>
          ))}
        </div>
      </div>

      {/* 自然災害トリガー（森林火災 / 雹嵐 / 竜巻） */}
      <div className="rounded-lg bg-black/25 border border-white/10 p-2.5 flex flex-col gap-2">
        <div className="font-semibold text-rose-300 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>自然災害・防災テスト</span>
        </div>
        <div className="grid grid-cols-3 gap-1">
          <button
            type="button"
            data-testid="trigger-forest-fire"
            onClick={() => onTriggerDisaster('forest_fire')}
            className="py-1.5 px-1 rounded bg-orange-600/75 hover:bg-orange-500 border border-orange-300/60 text-white text-[10px] flex flex-col items-center gap-0.5 cursor-pointer"
          >
            <Flame className="w-3.5 h-3.5" />
            <span>森林火災</span>
          </button>
          <button
            type="button"
            data-testid="trigger-hailstorm"
            onClick={() => onTriggerDisaster('hailstorm')}
            className="py-1.5 px-1 rounded bg-cyan-700/75 hover:bg-cyan-600 border border-cyan-300/60 text-white text-[10px] flex flex-col items-center gap-0.5 cursor-pointer"
          >
            <CloudRain className="w-3.5 h-3.5" />
            <span>雹嵐</span>
          </button>
          <button
            type="button"
            data-testid="trigger-tornado"
            onClick={() => onTriggerDisaster('tornado')}
            className="py-1.5 px-1 rounded bg-slate-600/80 hover:bg-slate-500 border border-slate-300/60 text-white text-[10px] flex flex-col items-center gap-0.5 cursor-pointer"
          >
            <Wind className="w-3.5 h-3.5" />
            <span>竜巻</span>
          </button>
        </div>
        <div className="text-[10px] text-slate-400 flex items-center justify-between">
          <span>発生中災害: {disasters.length}件</span>
          <span className="tabular-nums">累計修繕費: ₡{totalDisasterRepairPaid.toLocaleString()}</span>
        </div>
        {disasters.map((d) => (
          <div
            key={d.id}
            className="rounded bg-rose-950/50 border border-rose-400/35 px-2 py-1 text-[10px] flex items-center justify-between"
          >
            <span className="text-rose-200 font-medium">{d.nameJa}</span>
            <span className="tabular-nums text-slate-200">
              軽減{d.mitigationPercent}% · 残{Math.ceil(d.remainingSec)}s
            </span>
          </div>
        ))}
      </div>

      {mode !== 'photomode' && photoSection}
    </div>
  );
};
