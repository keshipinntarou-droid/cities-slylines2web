// === [MODULE: Rendering] ===
// 建設プレビュー（ベジェゴースト・8mゾーニンググリッド・スナップガイドライン・Grid/Replace/Roundabout/Bulldoze）

import * as THREE from 'three';
import {
  buildZoningCellsForSegment,
  sampleCubicUniform,
} from '../engine/bezier';
import { getRoadSpec } from '../engine/progression';
import { SnapGuideline } from '../engine/snapping';
import { sampleTerrainHeight } from '../engine/terrain';
import { ElevationMode, ReplaceAlignment, RoadSegment, Vec3 } from '../engine/types';

export class PreviewRenderer {
  public readonly group = new THREE.Group();

  private readonly validMat: THREE.MeshBasicMaterial;
  private readonly invalidMat: THREE.MeshBasicMaterial;
  private readonly gridLineMat: THREE.LineBasicMaterial;
  private readonly guideLineMat: THREE.LineDashedMaterial;
  private readonly orthoMat: THREE.LineBasicMaterial;
  private readonly snapRingMat: THREE.MeshBasicMaterial;
  private readonly replaceMat: THREE.MeshBasicMaterial;
  private readonly bulldozeMat: THREE.MeshBasicMaterial;

  constructor() {
    this.validMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.invalidMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.gridLineMat = new THREE.LineBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.45,
    });
    this.guideLineMat = new THREE.LineDashedMaterial({
      color: 0xfacc15,
      dashSize: 3,
      gapSize: 2,
      transparent: true,
      opacity: 0.85,
    });
    this.orthoMat = new THREE.LineBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.92,
    });
    this.snapRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.replaceMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.bulldozeMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.56,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
  }

  public clear(): void {
    while (this.group.children.length > 0) {
      const ch = this.group.children[0];
      this.group.remove(ch);
      ch.traverse((o) => {
        if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose();
      });
    }
  }

  public renderCursorIndicator(
    pos: Vec3,
    isSnapped: boolean,
    isExact90: boolean
  ): void {
    const r = isSnapped ? 3.2 : 2.2;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r * 0.65, r, 24),
      isExact90 ? this.validMat : this.snapRingMat
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, pos.y + 0.35, pos.z);
    this.group.add(ring);
  }

  public renderGuidelines(guidelines: SnapGuideline[], yRef: number): void {
    for (const g of guidelines) {
      const y0 = Math.max(yRef, sampleTerrainHeight(g.from.x, g.from.z)) + 0.45;
      const y1 = Math.max(yRef, sampleTerrainHeight(g.to.x, g.to.z)) + 0.45;
      const pts = [new THREE.Vector3(g.from.x, y0, g.from.z), new THREE.Vector3(g.to.x, y1, g.to.z)];
      const geom = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(geom, g.kind === 'ortho90' ? this.orthoMat : this.guideLineMat);
      if (g.kind !== 'ortho90') line.computeLineDistances();
      this.group.add(line);
    }
  }

  public renderRoadCurves(
    curves: Array<{ p0: Vec3; p1: Vec3; p2: Vec3; p3: Vec3 }>,
    typeId: string,
    elevationMode: ElevationMode,
    valid: boolean,
    showZoningGrid = true
  ): void {
    const spec = getRoadSpec(typeId);
    const halfW = spec.widthMeters * 0.5;
    const mat = valid ? this.validMat : this.invalidMat;

    for (const c of curves) {
      let samples = sampleCubicUniform(c.p0, c.p1, c.p2, c.p3, 2.5);
      if (elevationMode === 'ground') {
        samples = samples.map((s) => ({
          ...s,
          pos: { x: s.pos.x, y: Math.max(0.7, sampleTerrainHeight(s.pos.x, s.pos.z) + 0.25), z: s.pos.z },
        }));
      }

      const n = samples.length;
      const positions = new Float32Array(n * 2 * 3);
      const indices: number[] = [];
      for (let i = 0; i < n; i++) {
        const s = samples[i];
        const base = i * 6;
        positions[base] = s.pos.x - s.right.x * halfW;
        positions[base + 1] = s.pos.y + 0.26;
        positions[base + 2] = s.pos.z - s.right.z * halfW;
        positions[base + 3] = s.pos.x + s.right.x * halfW;
        positions[base + 4] = s.pos.y + 0.26;
        positions[base + 5] = s.pos.z + s.right.z * halfW;
        if (i < n - 1) {
          const a = i * 2;
          indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setIndex(indices);
      this.group.add(new THREE.Mesh(geom, mat));

      // 8m×8mゾーニンググリッドプレビュー
      if (showZoningGrid && spec.allowsZoning && elevationMode === 'ground' && curves.length <= 4) {
        const cells = buildZoningCellsForSegment(c.p0, c.p1, c.p2, c.p3, halfW, 5);
        if (cells.length > 0) {
          const linePos: number[] = [];
          for (const cell of cells) {
            const pts = cell.corners.map((pt) => {
              const hy = sampleTerrainHeight(pt.x, pt.z) + 0.25;
              return new THREE.Vector3(pt.x, hy, pt.z);
            });
            for (let k = 0; k < 4; k++) {
              const a = pts[k];
              const b = pts[(k + 1) % 4];
              linePos.push(a.x, a.y, a.z, b.x, b.y, b.z);
            }
          }
          const lineGeom = new THREE.BufferGeometry();
          lineGeom.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
          this.group.add(new THREE.LineSegments(lineGeom, this.gridLineMat));
        }
      }
    }
  }

  public renderReplaceHighlight(
    seg: RoadSegment,
    newTypeId: string,
    alignment: ReplaceAlignment,
    allowed: boolean
  ): void {
    const oldSpec = getRoadSpec(seg.typeId);
    const newSpec = getRoadSpec(newTypeId);
    const shiftSign = alignment === 'center' ? 0 : alignment === 'left' ? 1 : -1;
    const shift = shiftSign * ((newSpec.widthMeters - oldSpec.widthMeters) * 0.5);
    const halfW = newSpec.widthMeters * 0.5;
    const samples = sampleCubicUniform(seg.p0, seg.p1, seg.p2, seg.p3, 2.5);

    const n = samples.length;
    const positions = new Float32Array(n * 2 * 3);
    const indices: number[] = [];
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      const cx = s.pos.x + s.right.x * shift;
      const cz = s.pos.z + s.right.z * shift;
      const base = i * 6;
      positions[base] = cx - s.right.x * halfW;
      positions[base + 1] = s.pos.y + 0.42;
      positions[base + 2] = cz - s.right.z * halfW;
      positions[base + 3] = cx + s.right.x * halfW;
      positions[base + 4] = s.pos.y + 0.42;
      positions[base + 5] = cz + s.right.z * halfW;
      if (i < n - 1) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setIndex(indices);
    this.group.add(new THREE.Mesh(geom, allowed ? this.replaceMat : this.invalidMat));
  }

  public renderBulldozeHighlight(seg: RoadSegment): void {
    const spec = getRoadSpec(seg.typeId);
    const halfW = spec.widthMeters * 0.56;
    const samples = sampleCubicUniform(seg.p0, seg.p1, seg.p2, seg.p3, 2.5);
    const n = samples.length;
    const positions = new Float32Array(n * 2 * 3);
    const indices: number[] = [];
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      const base = i * 6;
      positions[base] = s.pos.x - s.right.x * halfW;
      positions[base + 1] = s.pos.y + 0.48;
      positions[base + 2] = s.pos.z - s.right.z * halfW;
      positions[base + 3] = s.pos.x + s.right.x * halfW;
      positions[base + 4] = s.pos.y + 0.48;
      positions[base + 5] = s.pos.z + s.right.z * halfW;
      if (i < n - 1) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setIndex(indices);
    this.group.add(new THREE.Mesh(geom, this.bulldozeMat));
  }

  public renderRoundaboutPreview(center: Vec3, radius: number, valid: boolean): void {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(3, radius - 6), radius + 1.5, 40),
      valid ? this.validMat : this.invalidMat
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(center.x, center.y + 0.42, center.z);
    this.group.add(ring);
  }

  // === [MODULE: Phase 3 Previews] ===

  public renderBrushRing(
    center: { x: number; z: number },
    radius: number,
    colorHex: number,
    innerRatio = 0.88
  ): void {
    const segs = 40;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const wx = center.x + Math.cos(ang) * radius;
      const wz = center.z + Math.sin(ang) * radius;
      pts.push(new THREE.Vector3(wx, sampleTerrainHeight(wx, wz) + 0.35, wz));
    }
    const lineGeom = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9 });
    this.group.add(new THREE.Line(lineGeom, mat));

    const disc = new THREE.Mesh(
      new THREE.RingGeometry(radius * innerRatio, radius, 36),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(center.x, sampleTerrainHeight(center.x, center.z) + 0.28, center.z);
    this.group.add(disc);
  }

  public renderMarqueeBox(
    a: { x: number; z: number },
    b: { x: number; z: number },
    colorHex: number
  ): void {
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minZ = Math.min(a.z, b.z);
    const maxZ = Math.max(a.z, b.z);
    const corners = [
      { x: minX, z: minZ },
      { x: maxX, z: minZ },
      { x: maxX, z: maxZ },
      { x: minX, z: maxZ },
      { x: minX, z: minZ },
    ];
    const pts = corners.map(
      (c) => new THREE.Vector3(c.x, sampleTerrainHeight(c.x, c.z) + 0.45, c.z)
    );
    const geom = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: colorHex });
    this.group.add(new THREE.Line(geom, mat));
  }

  public renderSlopePreview(start: Vec3, end: Vec3): void {
    const geom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(start.x, start.y + 0.5, start.z),
      new THREE.Vector3(end.x, end.y + 0.5, end.z),
    ]);
    this.group.add(new THREE.Line(geom, this.orthoMat));
  }

  public renderPedestrianCurve(
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    p3: Vec3,
    elevationMode: ElevationMode,
    valid: boolean
  ): void {
    let samples = sampleCubicUniform(p0, p1, p2, p3, 2.0);
    if (elevationMode === 'ground') {
      samples = samples.map((s) => ({
        ...s,
        pos: { x: s.pos.x, y: sampleTerrainHeight(s.pos.x, s.pos.z) + 0.25, z: s.pos.z },
      }));
    }
    const halfW = 1.9;
    const n = samples.length;
    const positions = new Float32Array(n * 2 * 3);
    const indices: number[] = [];
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      const base = i * 6;
      positions[base] = s.pos.x - s.right.x * halfW;
      positions[base + 1] = s.pos.y + 0.2;
      positions[base + 2] = s.pos.z - s.right.z * halfW;
      positions[base + 3] = s.pos.x + s.right.x * halfW;
      positions[base + 4] = s.pos.y + 0.2;
      positions[base + 5] = s.pos.z + s.right.z * halfW;
      if (i < n - 1) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setIndex(indices);
    this.group.add(new THREE.Mesh(geom, valid ? this.validMat : this.invalidMat));
  }

  public dispose(): void {
    this.clear();
    this.validMat.dispose();
    this.invalidMat.dispose();
    this.gridLineMat.dispose();
    this.guideLineMat.dispose();
    this.orthoMat.dispose();
    this.snapRingMat.dispose();
    this.replaceMat.dispose();
    this.bulldozeMat.dispose();
  }
}
