// === [MODULE: Rendering] ===
// Phase 5 3Dオーバーレイレンダラー：
// - 全33層インフォビューのヒートマップ投影（良好=緑/警告=赤、濃度=青〜赤）
// - 風向矢印と水流矢印の排他描画
// - 公園・署名建物の3Dランドマークモデル
// - 自然災害3D VFX（森林火災・雹嵐・竜巻）

import * as THREE from 'three';
import {
  getInfoviewSpec,
  InfoviewSampleContext,
  infoviewValueToHex,
  sampleInfoviewValue,
} from '../engine/infoviews';
import { getRiverCenterZ, sampleTerrainHeight, waterFlowAt, WATER_LEVEL } from '../engine/terrain';
import { ActiveDisaster, InfoviewId, LandmarkPlacement } from '../engine/types';

export class Phase5OverlayBuilder {
  public readonly group = new THREE.Group();
  private readonly heatmapGroup = new THREE.Group();
  private readonly windArrowGroup = new THREE.Group();
  private readonly waterArrowGroup = new THREE.Group();
  private readonly landmarkGroup = new THREE.Group();
  private readonly disasterGroup = new THREE.Group();

  private disposableGeoms: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];
  private tornadoFunnelMesh: THREE.Mesh | null = null;
  private hailGroup: THREE.Group | null = null;

  constructor() {
    this.group.add(
      this.heatmapGroup,
      this.windArrowGroup,
      this.waterArrowGroup,
      this.landmarkGroup,
      this.disasterGroup
    );
  }

  private clearChildGroup(grp: THREE.Group): void {
    while (grp.children.length > 0) {
      grp.remove(grp.children[0]);
    }
  }

  private disposeTracked(): void {
    for (const g of this.disposableGeoms) g.dispose();
    for (const m of this.disposableMats) m.dispose();
    this.disposableGeoms = [];
    this.disposableMats = [];
    this.tornadoFunnelMesh = null;
    this.hailGroup = null;
  }

  private trackGeom<T extends THREE.BufferGeometry>(g: T): T {
    this.disposableGeoms.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.disposableMats.push(m);
    return m;
  }

  public syncLandmarks(landmarks: LandmarkPlacement[]): void {
    this.clearChildGroup(this.landmarkGroup);
    for (const lm of landmarks) {
      const grp = new THREE.Group();
      const baseY = Math.max(WATER_LEVEL + 0.3, sampleTerrainHeight(lm.center.x, lm.center.z));
      grp.position.set(lm.center.x, baseY, lm.center.z);

      if (lm.kind === 'park') {
        const lawn = new THREE.Mesh(
          new THREE.CylinderGeometry(16, 16.5, 0.5, 24),
          new THREE.MeshStandardMaterial({ color: 0x3f8a3d, roughness: 0.9 })
        );
        lawn.position.y = 0.25;
        lawn.receiveShadow = true;

        const basin = new THREE.Mesh(
          new THREE.CylinderGeometry(5.5, 5.8, 0.8, 20),
          new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.65 })
        );
        basin.position.y = 0.6;

        const pool = new THREE.Mesh(
          new THREE.CylinderGeometry(4.6, 4.6, 0.35, 20),
          new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15, metalness: 0.3 })
        );
        pool.position.y = 0.92;

        const spire = new THREE.Mesh(
          new THREE.ConeGeometry(1.1, 4.2, 8),
          new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.45, roughness: 0.3 })
        );
        spire.position.y = 2.9;
        grp.add(lawn, basin, pool, spire);

        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2;
          const trunk = new THREE.Mesh(
            new THREE.CylinderGeometry(0.3, 0.42, 3.2, 6),
            new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 })
          );
          trunk.position.set(Math.cos(ang) * 11, 1.8, Math.sin(ang) * 11);
          const crown = new THREE.Mesh(
            new THREE.SphereGeometry(2.3, 8, 6),
            new THREE.MeshStandardMaterial({ color: 0x2f7a31, roughness: 0.8 })
          );
          crown.position.set(Math.cos(ang) * 11, 4.2, Math.sin(ang) * 11);
          grp.add(trunk, crown);
        }
      } else {
        // 署名建物（展望ランドマークタワー）
        const plaza = new THREE.Mesh(
          new THREE.BoxGeometry(26, 1.2, 26),
          new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.72 })
        );
        plaza.position.y = 0.6;
        const shaft = new THREE.Mesh(
          new THREE.CylinderGeometry(3.2, 6.2, 48, 12),
          new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.45, roughness: 0.25 })
        );
        shaft.position.y = 24;
        shaft.castShadow = true;
        const pod = new THREE.Mesh(
          new THREE.CylinderGeometry(8.6, 5.2, 6.5, 16),
          new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.65, roughness: 0.18 })
        );
        pod.position.y = 44;
        pod.castShadow = true;
        const mast = new THREE.Mesh(
          new THREE.CylinderGeometry(0.22, 0.9, 18, 8),
          new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.7, roughness: 0.2 })
        );
        mast.position.y = 56;
        grp.add(plaza, shaft, pod, mast);
      }

      this.landmarkGroup.add(grp);
    }
  }

  public syncInfoview(params: {
    infoviewId: InfoviewId;
    showWindArrows: boolean;
    showWaterFlowArrows: boolean;
    windDirDeg: number;
    ctx: InfoviewSampleContext;
  }): void {
    this.clearChildGroup(this.heatmapGroup);
    this.clearChildGroup(this.windArrowGroup);
    this.clearChildGroup(this.waterArrowGroup);
    this.disposeTracked();

    const spec = getInfoviewSpec(params.infoviewId);
    if (!spec) return;

    // 1. 地形ヒートマップオーバーレイ（ゾーン/交通Flow/Volume以外）
    if (
      spec.visualMode === 'good_bad' ||
      spec.visualMode === 'concentration'
    ) {
      const span = 540;
      const step = 45;
      const tileSize = step * 0.94;
      const cellGeom = this.trackGeom(new THREE.PlaneGeometry(tileSize, tileSize));
      cellGeom.rotateX(-Math.PI / 2);

      for (let x = -span; x <= span; x += step) {
        for (let z = -span; z <= span; z += step) {
          const val = sampleInfoviewValue(params.infoviewId, x, z, params.ctx);
          const hex = infoviewValueToHex(spec.visualMode, val);
          const mat = this.trackMat(
            new THREE.MeshBasicMaterial({
              color: hex,
              transparent: true,
              opacity: 0.28 + val * 0.22,
              depthWrite: false,
            })
          );
          const y = Math.max(WATER_LEVEL + 0.5, sampleTerrainHeight(x, z)) + 1.05;
          const m = new THREE.Mesh(cellGeom, mat);
          m.position.set(x, y, z);
          this.heatmapGroup.add(m);
        }
      }
    }

    // 2. 風向矢印（水流矢印とは排他）
    if (params.showWindArrows && !params.showWaterFlowArrows) {
      const rad = (params.windDirDeg * Math.PI) / 180;
      const dir = new THREE.Vector3(Math.cos(rad), 0, Math.sin(rad)).normalize();
      for (let x = -320; x <= 320; x += 80) {
        for (let z = -260; z <= 260; z += 80) {
          const y = Math.max(WATER_LEVEL + 2, sampleTerrainHeight(x, z)) + 14;
          const arrow = new THREE.ArrowHelper(dir, new THREE.Vector3(x, y, z), 34, 0xf8fafc, 8, 5);
          this.windArrowGroup.add(arrow);
        }
      }
    }

    // 3. 水流矢印（風向矢印とは排他）
    if (params.showWaterFlowArrows && !params.showWindArrows) {
      for (let x = -420; x <= 420; x += 60) {
        const rz = getRiverCenterZ(x);
        const f = waterFlowAt(x, rz);
        const dir = new THREE.Vector3(f.x, 0, f.z).normalize();
        const arrow = new THREE.ArrowHelper(dir, new THREE.Vector3(x, WATER_LEVEL + 2.6, rz), 32, 0x38bdf8, 8, 5);
        this.waterArrowGroup.add(arrow);
      }
    }
  }

  public syncDisasters(disasters: ActiveDisaster[]): void {
    this.clearChildGroup(this.disasterGroup);
    this.tornadoFunnelMesh = null;
    this.hailGroup = null;

    for (const d of disasters) {
      const baseY = Math.max(WATER_LEVEL + 0.5, sampleTerrainHeight(d.center.x, d.center.z));

      if (d.type === 'forest_fire') {
        const fireGrp = new THREE.Group();
        fireGrp.position.set(d.center.x, baseY, d.center.z);
        for (let i = 0; i < 10; i++) {
          const ang = (i / 10) * Math.PI * 2;
          const r = 8 + (i % 3) * 14;
          const flame = new THREE.Mesh(
            new THREE.ConeGeometry(4.5, 16 + (i % 3) * 6, 7),
            new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xf97316 : 0xef4444, transparent: true, opacity: 0.85 })
          );
          flame.position.set(Math.cos(ang) * r, 8, Math.sin(ang) * r);
          const smoke = new THREE.Mesh(
            new THREE.SphereGeometry(9, 8, 6),
            new THREE.MeshBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.45 })
          );
          smoke.position.set(Math.cos(ang) * r, 24 + (i % 2) * 8, Math.sin(ang) * r);
          fireGrp.add(flame, smoke);
        }
        this.disasterGroup.add(fireGrp);
      } else if (d.type === 'tornado') {
        const funnel = new THREE.Mesh(
          new THREE.CylinderGeometry(28, 4.5, 92, 16, 1, true),
          new THREE.MeshBasicMaterial({
            color: 0x94a3b8,
            transparent: true,
            opacity: 0.58,
            side: THREE.DoubleSide,
          })
        );
        funnel.position.set(d.center.x, baseY + 46, d.center.z);
        this.tornadoFunnelMesh = funnel;
        this.disasterGroup.add(funnel);
      } else if (d.type === 'hailstorm') {
        const hail = new THREE.Group();
        hail.position.set(d.center.x, baseY, d.center.z);
        const iceMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.85 });
        const iceGeom = new THREE.BoxGeometry(0.9, 5.5, 0.9);
        for (let i = 0; i < 42; i++) {
          const sx = ((i * 53) % 180) - 90;
          const sz = ((i * 97) % 180) - 90;
          const sy = 15 + ((i * 31) % 60);
          const streak = new THREE.Mesh(iceGeom, iceMat);
          streak.position.set(sx, sy, sz);
          hail.add(streak);
        }
        this.hailGroup = hail;
        this.disasterGroup.add(hail);
      }
    }
  }

  public animate(dt: number): void {
    if (this.tornadoFunnelMesh) {
      this.tornadoFunnelMesh.rotation.y += dt * 4.5;
    }
    if (this.hailGroup) {
      for (const child of this.hailGroup.children) {
        child.position.y -= dt * 52;
        if (child.position.y < 0) child.position.y = 72;
      }
    }
  }

  public dispose(): void {
    this.disposeTracked();
    this.clearChildGroup(this.heatmapGroup);
    this.clearChildGroup(this.windArrowGroup);
    this.clearChildGroup(this.waterArrowGroup);
    this.clearChildGroup(this.landmarkGroup);
    this.clearChildGroup(this.disasterGroup);
  }
}
