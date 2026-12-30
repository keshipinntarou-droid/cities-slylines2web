// === [MODULE: Rendering] ===
// 8m×8mゾーニンググリッドオーバーレイレンダラー（未塗装セル枠線 + 5大ゾーン色分け塗り）

import * as THREE from 'three';
import { sampleTerrainHeight } from '../engine/terrain';
import { ZoneCell } from '../engine/types';
import { getZoneSpec } from '../engine/zoning';

export class ZoneGridRenderer {
  public readonly group = new THREE.Group();

  private readonly gridLineMat: THREE.LineBasicMaterial;
  private readonly fillMat: THREE.MeshBasicMaterial;
  private dynamicGeoms: THREE.BufferGeometry[] = [];

  constructor() {
    this.gridLineMat = new THREE.LineBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.36,
    });
    this.fillMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
  }

  public clear(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    for (const g of this.dynamicGeoms) g.dispose();
    this.dynamicGeoms = [];
  }

  public sync(cells: ZoneCell[], showGridOutlines: boolean): void {
    this.clear();
    if (cells.length === 0) return;

    const linePositions: number[] = [];
    const fillPositions: number[] = [];
    const fillColors: number[] = [];
    const fillIndices: number[] = [];
    const color = new THREE.Color();

    let vOffset = 0;

    for (const c of cells) {
      const pts = c.corners.map((p) => ({
        x: p.x,
        y: sampleTerrainHeight(p.x, p.z) + 0.14,
        z: p.z,
      }));

      // 塗り済みセルは常に薄くゾーン色表示（未建設セルや空き地が直感的に分かる）
      if (c.zoneType) {
        const spec = getZoneSpec(c.zoneType);
        color.set(spec?.colorHex ?? '#4ade80');
        for (const p of pts) {
          fillPositions.push(p.x, p.y, p.z);
          fillColors.push(color.r, color.g, color.b);
        }
        fillIndices.push(
          vOffset,
          vOffset + 1,
          vOffset + 2,
          vOffset,
          vOffset + 2,
          vOffset + 3
        );
        vOffset += 4;
      }

      if (showGridOutlines || c.zoneType !== null) {
        for (let k = 0; k < 4; k++) {
          const a = pts[k];
          const b = pts[(k + 1) % 4];
          linePositions.push(a.x, a.y + 0.02, a.z, b.x, b.y + 0.02, b.z);
        }
      }
    }

    if (fillPositions.length > 0) {
      const fillGeom = new THREE.BufferGeometry();
      fillGeom.setAttribute('position', new THREE.Float32BufferAttribute(fillPositions, 3));
      fillGeom.setAttribute('color', new THREE.Float32BufferAttribute(fillColors, 3));
      fillGeom.setIndex(fillIndices);
      this.dynamicGeoms.push(fillGeom);
      const fillMesh = new THREE.Mesh(fillGeom, this.fillMat);
      fillMesh.renderOrder = 2;
      this.group.add(fillMesh);
    }

    if (linePositions.length > 0) {
      const lineGeom = new THREE.BufferGeometry();
      lineGeom.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
      this.dynamicGeoms.push(lineGeom);
      const lines = new THREE.LineSegments(lineGeom, this.gridLineMat);
      lines.renderOrder = 3;
      this.group.add(lines);
    }
  }

  public dispose(): void {
    this.clear();
    this.gridLineMat.dispose();
    this.fillMat.dispose();
  }
}
