// === [MODULE: Network Geometry] ===
// 3次ベジェ曲線評価・弧長再パラメータ化・De Casteljau分割・8m×8mゾーニングセル生成

import { CELL_SIZE } from './progression';
import { Vec2, Vec3 } from './types';

export interface CubicSample {
  t: number;
  distance: number;
  pos: Vec3;
  tangent: Vec2;
  right: Vec2;
}

export type SampledCurvePoint = CubicSample;

export function dist2D(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

export function evalCubic(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
    z: uuu * p0.z + 3 * uu * t * p1.z + 3 * u * tt * p2.z + ttt * p3.z,
  };
}

export function evalCubicTangent2D(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec2 {
  const u = 1 - t;
  const dx =
    3 * u * u * (p1.x - p0.x) +
    6 * u * t * (p2.x - p1.x) +
    3 * t * t * (p3.x - p2.x);
  const dz =
    3 * u * u * (p1.z - p0.z) +
    6 * u * t * (p2.z - p1.z) +
    3 * t * t * (p3.z - p2.z);
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) {
    const fx = p3.x - p0.x;
    const fz = p3.z - p0.z;
    const fl = Math.hypot(fx, fz) || 1;
    return { x: fx / fl, z: fz / fl };
  }
  return { x: dx / len, z: dz / len };
}

export function rightNormal2D(tangent: Vec2): Vec2 {
  return { x: -tangent.z, z: tangent.x };
}

export function lineToCubic(start: Vec3, end: Vec3): [Vec3, Vec3, Vec3, Vec3] {
  const p1: Vec3 = {
    x: start.x + (end.x - start.x) / 3,
    y: start.y + (end.y - start.y) / 3,
    z: start.z + (end.z - start.z) / 3,
  };
  const p2: Vec3 = {
    x: start.x + ((end.x - start.x) * 2) / 3,
    y: start.y + ((end.y - start.y) * 2) / 3,
    z: start.z + ((end.z - start.z) * 2) / 3,
  };
  return [start, p1, p2, end];
}

export function quadraticToCubic(p0: Vec3, ctrl: Vec3, p2: Vec3): [Vec3, Vec3, Vec3, Vec3] {
  const c1: Vec3 = {
    x: p0.x + (2 / 3) * (ctrl.x - p0.x),
    y: p0.y + (2 / 3) * (ctrl.y - p0.y),
    z: p0.z + (2 / 3) * (ctrl.z - p0.z),
  };
  const c2: Vec3 = {
    x: p2.x + (2 / 3) * (ctrl.x - p2.x),
    y: p2.y + (2 / 3) * (ctrl.y - p2.y),
    z: p2.z + (2 / 3) * (ctrl.z - p2.z),
  };
  return [p0, c1, c2, p2];
}

export function evalCubicLength2D(
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  steps = 40
): number {
  let len = 0;
  let prev = p0;
  for (let i = 1; i <= steps; i++) {
    const cur = evalCubic(p0, p1, p2, p3, i / steps);
    len += Math.hypot(cur.x - prev.x, cur.z - prev.z);
    prev = cur;
  }
  return len;
}

export function sampleCubicUniform(
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  stepMeters = 4
): CubicSample[] {
  const denseN = 64;
  const ts: number[] = [];
  const dists: number[] = [];
  let acc = 0;
  let prev = p0;
  for (let i = 0; i <= denseN; i++) {
    const t = i / denseN;
    const p = evalCubic(p0, p1, p2, p3, t);
    if (i > 0) acc += Math.hypot(p.x - prev.x, p.z - prev.z);
    ts.push(t);
    dists.push(acc);
    prev = p;
  }
  const totalLen = Math.max(0.01, acc);
  const segs = Math.max(2, Math.ceil(totalLen / Math.max(1, stepMeters)));
  const out: CubicSample[] = [];

  for (let s = 0; s <= segs; s++) {
    const targetD = (s / segs) * totalLen;
    let lo = 0;
    while (lo < denseN - 1 && dists[lo + 1] < targetD) lo++;
    const span = Math.max(1e-6, dists[lo + 1] - dists[lo]);
    const alpha = Math.max(0, Math.min(1, (targetD - dists[lo]) / span));
    const t = ts[lo] + (ts[lo + 1] - ts[lo]) * alpha;
    const pos = evalCubic(p0, p1, p2, p3, t);
    const tangent = evalCubicTangent2D(p0, p1, p2, p3, t);
    const right = rightNormal2D(tangent);
    out.push({ t, distance: targetD, pos, tangent, right });
  }
  return out;
}

export function closestPointOnCubic(
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  query: Vec2,
  samples = 40
): { t: number; point: Vec3; distance: number } {
  let bestT = 0;
  let bestD = Infinity;
  let bestPt = p0;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const pt = evalCubic(p0, p1, p2, p3, t);
    const d = Math.hypot(pt.x - query.x, pt.z - query.z);
    if (d < bestD) {
      bestD = d;
      bestT = t;
      bestPt = pt;
    }
  }
  let step = 1 / samples;
  for (let iter = 0; iter < 5; iter++) {
    for (const dt of [-step * 0.5, step * 0.5]) {
      const nt = Math.max(0, Math.min(1, bestT + dt));
      const pt = evalCubic(p0, p1, p2, p3, nt);
      const d = Math.hypot(pt.x - query.x, pt.z - query.z);
      if (d < bestD) {
        bestD = d;
        bestT = nt;
        bestPt = pt;
      }
    }
    step *= 0.5;
  }
  return { t: bestT, point: bestPt, distance: bestD };
}

export function splitCubicAt(
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  t: number
): { left: [Vec3, Vec3, Vec3, Vec3]; right: [Vec3, Vec3, Vec3, Vec3] } {
  const lerp = (a: Vec3, b: Vec3): Vec3 => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  });
  const q0 = lerp(p0, p1);
  const q1 = lerp(p1, p2);
  const q2 = lerp(p2, p3);
  const r0 = lerp(q0, q1);
  const r1 = lerp(q1, q2);
  const s = lerp(r0, r1);
  return {
    left: [p0, q0, r0, s],
    right: [s, r1, q2, p3],
  };
}

export interface ZoningQuad {
  side: 'left' | 'right';
  col: number;
  row: number;
  corners: [Vec2, Vec2, Vec2, Vec2];
}

/**
 * 道路セグメント両側に 8m×8m ゾーニングセル（奥行最大6マス = 48m）を生成
 */
export function buildZoningCellsForSegment(
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  roadHalfWidth: number,
  maxRows = 6
): ZoningQuad[] {
  const totalLen = evalCubicLength2D(p0, p1, p2, p3, 40);
  const cols = Math.floor(totalLen / CELL_SIZE);
  if (cols < 1) return [];

  const samples = sampleCubicUniform(p0, p1, p2, p3, 2);
  const sampleAtDist = (d: number): CubicSample => {
    const clamped = Math.max(0, Math.min(totalLen, d));
    let best = samples[0];
    let bestDiff = Infinity;
    for (const sp of samples) {
      const diff = Math.abs(sp.distance - clamped);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = sp;
      }
    }
    return best;
  };

  const quads: ZoningQuad[] = [];

  for (let col = 0; col < cols; col++) {
    const d0 = col * CELL_SIZE + (totalLen - cols * CELL_SIZE) * 0.5;
    const d1 = d0 + CELL_SIZE;

    const s0 = sampleAtDist(d0);
    const s1 = sampleAtDist(d1);
    const cross = s0.tangent.x * s1.tangent.z - s0.tangent.z * s1.tangent.x;

    for (const side of ['right', 'left'] as const) {
      const sign = side === 'right' ? 1 : -1;
      const effectiveRows =
        (sign > 0 && cross < -0.25) || (sign < 0 && cross > 0.25)
          ? Math.max(2, maxRows - 2)
          : maxRows;

      for (let row = 0; row < effectiveRows; row++) {
        const innerOffset = roadHalfWidth + row * CELL_SIZE;
        const outerOffset = innerOffset + CELL_SIZE;

        const c0: Vec2 = {
          x: s0.pos.x + s0.right.x * sign * innerOffset,
          z: s0.pos.z + s0.right.z * sign * innerOffset,
        };
        const c1: Vec2 = {
          x: s1.pos.x + s1.right.x * sign * innerOffset,
          z: s1.pos.z + s1.right.z * sign * innerOffset,
        };
        const c2: Vec2 = {
          x: s1.pos.x + s1.right.x * sign * outerOffset,
          z: s1.pos.z + s1.right.z * sign * outerOffset,
        };
        const c3: Vec2 = {
          x: s0.pos.x + s0.right.x * sign * outerOffset,
          z: s0.pos.z + s0.right.z * sign * outerOffset,
        };

        quads.push({
          side,
          col,
          row,
          corners: [c0, c1, c2, c3],
        });
      }
    }
  }

  return quads;
}
