// === [MODULE: Network Geometry] ===
// スナップ6種＋全切替＋90°厳密固定（誤差0）＋ガイドライン優先順位エンジン

import { closestPointOnCubic, dist2D } from './bezier';
import { CELL_SIZE } from './progression';
import { BuildingLot, RoadNode, RoadSegment, SnapSettings, Vec2 } from './types';

export const DEFAULT_SNAP_SETTINGS: SnapSettings = {
  allEnabled: true,
  existingGeometry: true,
  zoningCellLength: true,
  angle90: true,
  buildingSides: true,
  guidelines: true,
  zoneGrid: true,
};

export interface SnapGuideline {
  from: Vec2;
  to: Vec2;
  kind: 'extension' | 'perpendicular' | 'angle90' | 'ortho90' | 'building' | 'zone';
}

export interface SnapContext {
  nodes: Map<string, RoadNode>;
  segments: Map<string, RoadSegment>;
  buildings: BuildingLot[];
  anchorPoint: Vec2 | null;
  anchorNodeId: string | null;
  referenceTangent?: Vec2 | null;
  roadWidthMeters: number;
}

export interface SnapResult {
  position: Vec2;
  snappedNodeId: string | null;
  snappedSegmentId: string | null;
  snappedSegmentT: number | null;
  splitSegmentId: string | null;
  splitT: number | null;
  activeSnaps: string[];
  guidelines: SnapGuideline[];
  angleDegrees: number | null;
  lengthMeters: number;
  isExact90: boolean;
}

function normalize2D(x: number, z: number): Vec2 {
  const len = Math.hypot(x, z);
  return len < 1e-6 ? { x: 1, z: 0 } : { x: x / len, z: z / len };
}

/**
 * 基準接線に対して厳密90°（内積 = 0）・0°・180°方向へ誤差ゼロで固定する
 */
export function snapDirectionStrict90(
  anchor: Vec2,
  cursor: Vec2,
  refTangent: Vec2
): { snapped: boolean; dir: Vec2; angleDeg: number } {
  const base = normalize2D(refTangent.x, refTangent.z);
  const dx = cursor.x - anchor.x;
  const dz = cursor.z - anchor.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-3) {
    return { snapped: false, dir: base, angleDeg: 0 };
  }
  const curDir = { x: dx / len, z: dz / len };

  const candidates: Array<{ dir: Vec2; angleDeg: number }> = [
    { dir: { x: base.x, z: base.z }, angleDeg: 0 },
    { dir: { x: -base.z, z: base.x }, angleDeg: 90 },
    { dir: { x: -base.x, z: -base.z }, angleDeg: 180 },
    { dir: { x: base.z, z: -base.x }, angleDeg: 90 },
  ];

  let best = candidates[0];
  let bestDot = -Infinity;
  for (const c of candidates) {
    const dot = curDir.x * c.dir.x + curDir.z * c.dir.z;
    if (dot > bestDot) {
      bestDot = dot;
      best = c;
    }
  }

  // 約9度以内のズレを厳密に吸収
  if (bestDot >= Math.cos((9 * Math.PI) / 180)) {
    return { snapped: true, dir: best.dir, angleDeg: best.angleDeg };
  }
  return { snapped: false, dir: curDir, angleDeg: Math.round((Math.acos(Math.max(-1, Math.min(1, curDir.x * base.x + curDir.z * base.z))) * 180) / Math.PI) };
}

export function resolveSnap(
  rawCursor: Vec2,
  settings: SnapSettings,
  ctx: SnapContext
): SnapResult {
  const guidelines: SnapGuideline[] = [];
  const activeSnaps: string[] = [];

  let pos: Vec2 = { x: rawCursor.x, z: rawCursor.z };
  let snappedNodeId: string | null = null;
  let splitSegmentId: string | null = null;
  let splitT: number | null = null;
  let angleDegrees: number | null = null;
  let isExact90 = false;

  if (!settings.allEnabled) {
    const lengthMeters = ctx.anchorPoint ? dist2D(ctx.anchorPoint, pos) : 0;
    return {
      position: pos,
      snappedNodeId: null,
      snappedSegmentId: null,
      snappedSegmentT: null,
      splitSegmentId: null,
      splitT: null,
      activeSnaps,
      guidelines,
      angleDegrees: null,
      lengthMeters,
      isExact90: false,
    };
  }

  // 1. 既存形状スナップ（ノード・既存道路分割）
  if (settings.existingGeometry) {
    let bestNodeDist = 11.5;
    for (const node of ctx.nodes.values()) {
      const d = dist2D(pos, node.position);
      if (d < bestNodeDist) {
        bestNodeDist = d;
        pos = { x: node.position.x, z: node.position.z };
        snappedNodeId = node.id;
      }
    }

    if (snappedNodeId) {
      activeSnaps.push('既存ノード');
    } else {
      let bestSegDist = 8.5;
      for (const seg of ctx.segments.values()) {
        const hit = closestPointOnCubic(seg.p0, seg.p1, seg.p2, seg.p3, pos, 28);
        if (hit.t > 0.04 && hit.t < 0.96 && hit.distance < bestSegDist) {
          bestSegDist = hit.distance;
          pos = { x: hit.point.x, z: hit.point.z };
          splitSegmentId = seg.id;
          splitT = hit.t;
        }
      }
      if (splitSegmentId) {
        activeSnaps.push('既存道路分割');
      }
    }
  }

  // アンカー接続基準接線を収集
  const refDirs: Vec2[] = [];
  if (ctx.referenceTangent) {
    refDirs.push(normalize2D(ctx.referenceTangent.x, ctx.referenceTangent.z));
  } else if (ctx.anchorNodeId) {
    for (const seg of ctx.segments.values()) {
      if (seg.startNodeId === ctx.anchorNodeId || seg.endNodeId === ctx.anchorNodeId) {
        const isStart = seg.startNodeId === ctx.anchorNodeId;
        const dx = isStart ? seg.p1.x - seg.p0.x : seg.p2.x - seg.p3.x;
        const dz = isStart ? seg.p1.z - seg.p0.z : seg.p2.z - seg.p3.z;
        refDirs.push(normalize2D(dx, dz));
      }
    }
  }

  // 2. 90°厳密固定（誤差0の直交固定がガイドラインの微小ドリフトに優先）
  if (!snappedNodeId && !splitSegmentId && settings.angle90 && ctx.anchorPoint) {
    const baseRef = refDirs[0] ?? { x: 1, z: 0 };
    const strict = snapDirectionStrict90(ctx.anchorPoint, pos, baseRef);
    const curLen = dist2D(ctx.anchorPoint, pos);
    if (strict.snapped && curLen > 3) {
      pos = {
        x: ctx.anchorPoint.x + strict.dir.x * curLen,
        z: ctx.anchorPoint.z + strict.dir.z * curLen,
      };
      // ワールド軸に非常に近い場合は浮動小数点誤差をゼロ丸め
      if (Math.abs(strict.dir.x) < 1e-12) pos.x = ctx.anchorPoint.x;
      if (Math.abs(strict.dir.z) < 1e-12) pos.z = ctx.anchorPoint.z;

      isExact90 = strict.angleDeg === 90;
      angleDegrees = strict.angleDeg;
      activeSnaps.push(isExact90 ? '90°厳密固定' : `${strict.angleDeg}°固定`);
      guidelines.push({
        from: {
          x: ctx.anchorPoint.x - strict.dir.x * 20,
          z: ctx.anchorPoint.z - strict.dir.z * 20,
        },
        to: {
          x: pos.x + strict.dir.x * 40,
          z: pos.z + strict.dir.z * 40,
        },
        kind: 'ortho90',
      });
    } else if (curLen > 3) {
      const dx = pos.x - ctx.anchorPoint.x;
      const dz = pos.z - ctx.anchorPoint.z;
      const rawDeg = (Math.atan2(dz, dx) * 180) / Math.PI;
      const snapped45 = Math.round(rawDeg / 45) * 45;
      if (Math.abs(rawDeg - snapped45) <= 6) {
        const rad = (snapped45 * Math.PI) / 180;
        pos = {
          x: ctx.anchorPoint.x + Math.cos(rad) * curLen,
          z: ctx.anchorPoint.z + Math.sin(rad) * curLen,
        };
        angleDegrees = ((snapped45 % 360) + 360) % 360;
        isExact90 = Math.abs(snapped45 % 90) < 0.1;
        activeSnaps.push(isExact90 ? '90°厳密固定' : '45°角度固定');
      } else {
        angleDegrees = Math.round(((rawDeg % 360) + 360) % 360);
      }
    }
  } else if (ctx.anchorPoint) {
    const dx = pos.x - ctx.anchorPoint.x;
    const dz = pos.z - ctx.anchorPoint.z;
    if (Math.hypot(dx, dz) > 1) {
      angleDegrees = Math.round((((Math.atan2(dz, dx) * 180) / Math.PI) % 360 + 360) % 360);
    }
  }

  // 3. ガイドライン（角度固定未発動時の延長・直交誘導）
  if (!snappedNodeId && !splitSegmentId && !isExact90 && settings.guidelines && ctx.anchorPoint && refDirs.length > 0) {
    const vx = pos.x - ctx.anchorPoint.x;
    const vz = pos.z - ctx.anchorPoint.z;
    if (Math.hypot(vx, vz) > 4) {
      let bestPerp = 6.0;
      let bestProj: Vec2 | null = null;
      let bestDir: Vec2 | null = null;
      for (const d of refDirs) {
        for (const cand of [d, { x: -d.z, z: d.x }]) {
          const dot = vx * cand.x + vz * cand.z;
          const proj = {
            x: ctx.anchorPoint.x + cand.x * dot,
            z: ctx.anchorPoint.z + cand.z * dot,
          };
          const err = dist2D(pos, proj);
          if (err < bestPerp) {
            bestPerp = err;
            bestProj = proj;
            bestDir = cand;
          }
        }
      }
      if (bestProj && bestDir) {
        pos = bestProj;
        activeSnaps.push('ガイドライン');
        guidelines.push({
          from: { x: ctx.anchorPoint.x - bestDir.x * 24, z: ctx.anchorPoint.z - bestDir.z * 24 },
          to: { x: bestProj.x + bestDir.x * 48, z: bestProj.z + bestDir.z * 48 },
          kind: 'extension',
        });
      }
    }
  }

  // 4. 建物側面スナップ
  if (!snappedNodeId && !splitSegmentId && settings.buildingSides) {
    for (const b of ctx.buildings) {
      const dx = Math.abs(pos.x - b.center.x);
      const dz = Math.abs(pos.z - b.center.z);
      if (dx < b.width * 0.5 + 16 && dz < b.depth * 0.5 + 16) {
        const edgeX =
          b.center.x +
          Math.sign(pos.x - b.center.x || 1) * (b.width * 0.5 + ctx.roadWidthMeters * 0.5 + 2);
        const edgeZ =
          b.center.z +
          Math.sign(pos.z - b.center.z || 1) * (b.depth * 0.5 + ctx.roadWidthMeters * 0.5 + 2);
        if (Math.abs(pos.x - edgeX) < 4.5) {
          pos.x = edgeX;
          activeSnaps.push('建物側面');
          guidelines.push({
            from: { x: edgeX, z: b.center.z - 28 },
            to: { x: edgeX, z: b.center.z + 28 },
            kind: 'building',
          });
          break;
        }
        if (Math.abs(pos.z - edgeZ) < 4.5) {
          pos.z = edgeZ;
          activeSnaps.push('建物側面');
          guidelines.push({
            from: { x: b.center.x - 28, z: edgeZ },
            to: { x: b.center.x + 28, z: edgeZ },
            kind: 'building',
          });
          break;
        }
      }
    }
  }

  // 5. 8mセル長スナップ
  if (!snappedNodeId && !splitSegmentId && settings.zoningCellLength && ctx.anchorPoint) {
    const dx = pos.x - ctx.anchorPoint.x;
    const dz = pos.z - ctx.anchorPoint.z;
    const len = Math.hypot(dx, dz);
    if (len >= 4) {
      const snappedLen = Math.max(CELL_SIZE, Math.round(len / CELL_SIZE) * CELL_SIZE);
      const scale = snappedLen / len;
      const ux = dx / len;
      const uz = dz / len;
      pos = {
        x: Math.abs(ux) < 1e-12 ? ctx.anchorPoint.x : ctx.anchorPoint.x + dx * scale,
        z: Math.abs(uz) < 1e-12 ? ctx.anchorPoint.z : ctx.anchorPoint.z + dz * scale,
      };
      activeSnaps.push(`8mセル長 (${snappedLen / CELL_SIZE}u)`);
    }
  }

  // 6. 区画グリッドスナップ
  if (!snappedNodeId && !splitSegmentId && !ctx.anchorPoint && settings.zoneGrid) {
    pos = {
      x: Math.round(pos.x / CELL_SIZE) * CELL_SIZE,
      z: Math.round(pos.z / CELL_SIZE) * CELL_SIZE,
    };
    activeSnaps.push('区画グリッド');
  }

  const lengthMeters = ctx.anchorPoint ? dist2D(ctx.anchorPoint, pos) : 0;
  return {
    position: pos,
    snappedNodeId,
    snappedSegmentId: splitSegmentId,
    snappedSegmentT: splitT,
    splitSegmentId,
    splitT,
    activeSnaps,
    guidelines,
    angleDegrees,
    lengthMeters,
    isExact90,
  };
}
