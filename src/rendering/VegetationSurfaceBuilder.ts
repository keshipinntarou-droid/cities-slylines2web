// === [MODULE: Rendering] ===
// 植生（成長・季節変化・5樹種）・歩道（高架/トンネル/切土盛土/3種専用橋梁）・サーフェス（5種地表ペイント）レンダラー

import * as THREE from 'three';
import { sampleCubicUniform } from '../engine/bezier';
import { SURFACE_SPECS } from '../engine/pedestrianAndSurface';
import { sampleTerrainHeight } from '../engine/terrain';
import {
  PedestrianPathSegment,
  Season,
  SurfacePatch,
  VegetationItem,
} from '../engine/types';
import { ProceduralTexturePack } from './proceduralTextures';

export class VegetationSurfaceBuilder {
  public readonly group = new THREE.Group();

  private readonly sidewalkMat: THREE.MeshStandardMaterial;
  private readonly bridgeSteelMat: THREE.MeshStandardMaterial;
  private readonly cableMat: THREE.MeshStandardMaterial;
  private readonly glassCanopyMat: THREE.MeshPhysicalMaterial;
  private readonly timberMat: THREE.MeshStandardMaterial;
  private readonly tunnelMat: THREE.MeshStandardMaterial;

  private dynamicGeoms: THREE.BufferGeometry[] = [];
  private dynamicMats: THREE.Material[] = [];

  constructor(textures: ProceduralTexturePack, isSoftwareGl: boolean) {
    this.sidewalkMat = new THREE.MeshStandardMaterial({
      color: 0xc2c6cc,
      map: textures.sidewalkMap,
      roughness: 0.78,
      metalness: 0.04,
    });
    this.bridgeSteelMat = new THREE.MeshStandardMaterial({
      color: 0xdbe3eb,
      roughness: 0.32,
      metalness: 0.72,
    });
    this.cableMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.25,
      metalness: 0.85,
    });
    this.glassCanopyMat = new THREE.MeshPhysicalMaterial({
      color: 0x93c5fd,
      roughness: 0.12,
      metalness: 0.05,
      transparent: true,
      opacity: isSoftwareGl ? 0.42 : 0.48,
      side: THREE.DoubleSide,
    });
    this.timberMat = new THREE.MeshStandardMaterial({
      color: 0x875f3e,
      roughness: 0.84,
      metalness: 0.02,
    });
    this.tunnelMat = new THREE.MeshStandardMaterial({
      color: 0x2b323b,
      roughness: 0.88,
      side: THREE.DoubleSide,
    });
  }

  private trackGeom(g: THREE.BufferGeometry): THREE.BufferGeometry {
    this.dynamicGeoms.push(g);
    return g;
  }

  private trackMat(m: THREE.Material): THREE.Material {
    this.dynamicMats.push(m);
    return m;
  }

  public clear(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    for (const g of this.dynamicGeoms) g.dispose();
    for (const m of this.dynamicMats) m.dispose();
    this.dynamicGeoms = [];
    this.dynamicMats = [];
  }

  public syncAll(
    vegetation: VegetationItem[],
    paths: PedestrianPathSegment[],
    surfaces: SurfacePatch[],
    season: Season
  ): void {
    this.clear();
    this.buildSurfaces(surfaces, season);
    this.buildPedestrianPaths(paths);
    this.buildVegetation(vegetation, season);
  }

  private buildSurfaces(surfaces: SurfacePatch[], season: Season): void {
    const segs = 28;
    const rings = 6;
    for (const patch of surfaces) {
      const spec = SURFACE_SPECS.find((s) => s.id === patch.type) ?? SURFACE_SPECS[0];
      let hex = spec.colorHex;
      if (patch.type === 'grass' && season === 'autumn') hex = '#7c6a3a';
      else if (patch.type === 'grass' && season === 'winter') hex = '#c8d6df';

      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];

      // 中心頂点
      positions.push(0, sampleTerrainHeight(patch.center.x, patch.center.z) + 0.20, 0);
      uvs.push(0.5, 0.5);

      for (let r = 1; r <= rings; r++) {
        const frac = r / rings;
        const rad = patch.radius * frac;
        for (let s = 0; s < segs; s++) {
          const theta = (s / segs) * Math.PI * 2;
          const lx = Math.cos(theta) * rad;
          const lz = Math.sin(theta) * rad;
          const wx = patch.center.x + lx;
          const wz = patch.center.z + lz;
          positions.push(lx, sampleTerrainHeight(wx, wz) + 0.20, lz);
          uvs.push(0.5 + 0.5 * frac * Math.cos(theta), 0.5 + 0.5 * frac * Math.sin(theta));
        }
      }

      // 中心ファン
      for (let s = 0; s < segs; s++) {
        const next = (s + 1) % segs;
        indices.push(0, 1 + next, 1 + s);
      }
      // 外周リング帯
      for (let r = 1; r < rings; r++) {
        const innerBase = 1 + (r - 1) * segs;
        const outerBase = 1 + r * segs;
        for (let s = 0; s < segs; s++) {
          const next = (s + 1) % segs;
          const i0 = innerBase + s;
          const i1 = innerBase + next;
          const o0 = outerBase + s;
          const o1 = outerBase + next;
          indices.push(i0, i1, o1, i0, o1, o0);
        }
      }

      const geom = this.trackGeom(new THREE.BufferGeometry());
      geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geom.setIndex(indices);
      geom.computeVertexNormals();

      const mat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: hex,
          roughness: patch.type === 'tile' ? 0.52 : 0.88,
          metalness: patch.type === 'tile' ? 0.08 : 0.0,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
      );
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(patch.center.x, 0, patch.center.z);
      mesh.receiveShadow = true;
      mesh.userData = { kind: 'surface', id: patch.id };
      this.group.add(mesh);
    }
  }

  private buildPedestrianPaths(paths: PedestrianPathSegment[]): void {
    const halfW = 1.85;
    for (const path of paths) {
      const grp = new THREE.Group();
      grp.userData = { kind: 'pedestrianPath', id: path.id };

      let samples = sampleCubicUniform(path.p0, path.p1, path.p2, path.p3, 2.2);
      if (path.elevationMode === 'ground') {
        samples = samples.map((s) => ({
          ...s,
          pos: { x: s.pos.x, y: sampleTerrainHeight(s.pos.x, s.pos.z) + 0.22, z: s.pos.z },
        }));
      }

      const n = samples.length;
      const positions = new Float32Array(n * 2 * 3);
      const uvs = new Float32Array(n * 2 * 2);
      const indices: number[] = [];

      for (let i = 0; i < n; i++) {
        const s = samples[i];
        const b = i * 6;
        positions[b] = s.pos.x - s.right.x * halfW;
        positions[b + 1] = s.pos.y;
        positions[b + 2] = s.pos.z - s.right.z * halfW;
        positions[b + 3] = s.pos.x + s.right.x * halfW;
        positions[b + 4] = s.pos.y;
        positions[b + 5] = s.pos.z + s.right.z * halfW;

        const bu = i * 4;
        uvs[bu] = 0;
        uvs[bu + 1] = s.distance * 0.25;
        uvs[bu + 2] = 1;
        uvs[bu + 3] = s.distance * 0.25;

        if (i < n - 1) {
          const a = i * 2;
          indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }

      const deckGeom = this.trackGeom(new THREE.BufferGeometry());
      deckGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      deckGeom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      deckGeom.setIndex(indices);
      deckGeom.computeVertexNormals();

      const deck = new THREE.Mesh(
        deckGeom,
        path.elevationMode === 'tunnel' ? this.tunnelMat : this.sidewalkMat
      );
      deck.castShadow = true;
      deck.receiveShadow = true;
      grp.add(deck);

      // 高架・専用橋梁構造（斜張橋 / タイドアーチ橋 / モダン屋根付き橋）
      if (path.elevationMode === 'elevated' || path.bridgeStyle !== 'standard') {
        const midSample = samples[Math.floor(n / 2)];
        const totalLen = samples[n - 1].distance;

        // 橋脚（16m間隔）
        for (let i = 1; i < n - 1; i += 7) {
          const s = samples[i];
          const groundY = sampleTerrainHeight(s.pos.x, s.pos.z);
          const pierH = s.pos.y - groundY + 1.5;
          if (pierH > 1.8) {
            const pier = new THREE.Mesh(
              this.trackGeom(new THREE.CylinderGeometry(0.45, 0.6, pierH, 8)),
              this.bridgeSteelMat
            );
            pier.position.set(s.pos.x, groundY + pierH * 0.5 - 1.0, s.pos.z);
            pier.castShadow = true;
            grp.add(pier);
          }
        }

        // 手すりガード
        for (const side of [-1, 1]) {
          const railPts = samples.map(
            (s) => new THREE.Vector3(s.pos.x + s.right.x * side * halfW, s.pos.y + 0.9, s.pos.z + s.right.z * side * halfW)
          );
          const curve = new THREE.CatmullRomCurve3(railPts);
          const rail = new THREE.Mesh(
            this.trackGeom(new THREE.TubeGeometry(curve, Math.max(8, n), 0.1, 6, false)),
            this.bridgeSteelMat
          );
          grp.add(rail);
        }

        if (path.bridgeStyle === 'cableStayed' && midSample) {
          // 斜張歩道橋：A型主塔＋左右斜張ケーブル
          const pylonH = Math.min(26, Math.max(12, totalLen * 0.28));
          const ang = Math.atan2(midSample.tangent.x, midSample.tangent.z);
          const pylonGroup = new THREE.Group();
          pylonGroup.position.set(midSample.pos.x, midSample.pos.y, midSample.pos.z);
          pylonGroup.rotation.y = ang;

          for (const side of [-1, 1]) {
            const leg = new THREE.Mesh(
              this.trackGeom(new THREE.CylinderGeometry(0.28, 0.45, pylonH, 8)),
              this.bridgeSteelMat
            );
            leg.position.set(side * 1.4, pylonH * 0.5, 0);
            leg.rotation.z = side * 0.08;
            leg.castShadow = true;
            pylonGroup.add(leg);
          }
          const crossBeam = new THREE.Mesh(
            this.trackGeom(new THREE.BoxGeometry(2.6, 0.6, 0.6)),
            this.bridgeSteelMat
          );
          crossBeam.position.y = pylonH * 0.85;
          pylonGroup.add(crossBeam);
          grp.add(pylonGroup);

          const anchorTop = new THREE.Vector3(
            midSample.pos.x,
            midSample.pos.y + pylonH * 0.92,
            midSample.pos.z
          );
          for (let i = 1; i < n - 1; i += 3) {
            if (Math.abs(i - Math.floor(n / 2)) <= 1) continue;
            const s = samples[i];
            for (const side of [-1, 1]) {
              const pDeck = new THREE.Vector3(
                s.pos.x + s.right.x * side * halfW,
                s.pos.y + 0.4,
                s.pos.z + s.right.z * side * halfW
              );
              const cableCurve = new THREE.LineCurve3(anchorTop, pDeck);
              const cable = new THREE.Mesh(
                this.trackGeom(new THREE.TubeGeometry(cableCurve, 2, 0.07, 4, false)),
                this.cableMat
              );
              grp.add(cable);
            }
          }
        } else if (path.bridgeStyle === 'tiedArch') {
          // タイドアーチ歩道橋：放物線アーチリブ＋垂直ハンガー
          const archHeight = Math.min(18, Math.max(7, totalLen * 0.18));
          for (const side of [-1, 1]) {
            const archPts = samples.map((s, idx) => {
              const u = idx / Math.max(1, n - 1);
              const h = 4 * u * (1 - u) * archHeight;
              return new THREE.Vector3(
                s.pos.x + s.right.x * side * halfW,
                s.pos.y + h,
                s.pos.z + s.right.z * side * halfW
              );
            });
            const archCurve = new THREE.CatmullRomCurve3(archPts);
            const archMesh = new THREE.Mesh(
              this.trackGeom(new THREE.TubeGeometry(archCurve, Math.max(12, n), 0.28, 8, false)),
              this.bridgeSteelMat
            );
            archMesh.castShadow = true;
            grp.add(archMesh);

            for (let i = 2; i < n - 2; i += 3) {
              const u = i / (n - 1);
              const h = 4 * u * (1 - u) * archHeight;
              const s = samples[i];
              const hanger = new THREE.Mesh(
                this.trackGeom(new THREE.CylinderGeometry(0.06, 0.06, h, 4)),
                this.cableMat
              );
              hanger.position.set(
                s.pos.x + s.right.x * side * halfW,
                s.pos.y + h * 0.5,
                s.pos.z + s.right.z * side * halfW
              );
              grp.add(hanger);
            }
          }
        } else if (path.bridgeStyle === 'coveredModern') {
          // モダン屋根付き歩道橋：木質アーチフレーム＋透過ガラスキャノピー
          for (let i = 0; i < n; i += 3) {
            const s = samples[i];
            const ang = Math.atan2(s.tangent.x, s.tangent.z);
            const frame = new THREE.Mesh(
              this.trackGeom(new THREE.TorusGeometry(halfW + 0.25, 0.16, 6, 12, Math.PI)),
              this.timberMat
            );
            frame.position.set(s.pos.x, s.pos.y + 1.8, s.pos.z);
            frame.rotation.y = ang + Math.PI * 0.5;
            grp.add(frame);
          }
          const roofPts = samples.map((s) => new THREE.Vector3(s.pos.x, s.pos.y + 3.6, s.pos.z));
          const roofCurve = new THREE.CatmullRomCurve3(roofPts);
          const canopy = new THREE.Mesh(
            this.trackGeom(new THREE.TubeGeometry(roofCurve, Math.max(10, n), halfW * 0.92, 8, false)),
            this.glassCanopyMat
          );
          canopy.scale.set(1, 0.45, 1);
          grp.add(canopy);
        }
      }

      this.group.add(grp);
    }
  }

  private buildVegetation(items: VegetationItem[], season: Season): void {
    const trunkMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x5c4433, roughness: 0.92 }));
    const palmTrunkMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x7c6952, roughness: 0.88 }));

    const broadleafHex =
      season === 'autumn' ? 0xd96b27 : season === 'winter' ? 0x6b7278 : season === 'spring' ? 0x5da84e : 0x3b7a37;
    const coniferHex =
      season === 'autumn' ? 0x3a6337 : season === 'winter' ? 0x4d6b5e : 0x2d5e2c;
    const flowerHex =
      season === 'spring' ? 0xf48fb1 : season === 'summer' ? 0xf9a825 : season === 'autumn' ? 0xc65d3b : 0x8da19b;

    const broadleafMat = this.trackMat(new THREE.MeshStandardMaterial({ color: broadleafHex, roughness: 0.85 }));
    const coniferMat = this.trackMat(new THREE.MeshStandardMaterial({ color: coniferHex, roughness: 0.86 }));
    const shrubMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: season === 'autumn' ? 0x99652f : 0x4c8240, roughness: 0.88 })
    );
    const flowerMat = this.trackMat(new THREE.MeshStandardMaterial({ color: flowerHex, roughness: 0.78 }));
    const palmLeafMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x4a873d, roughness: 0.78 }));

    for (const v of items) {
      const grp = new THREE.Group();
      const baseY = sampleTerrainHeight(v.x, v.z);
      const scale = v.growth * v.maxScale;
      grp.position.set(v.x, baseY - 0.1, v.z);
      grp.rotation.y = (v.seed % 360) * (Math.PI / 180);
      grp.scale.setScalar(scale);
      grp.userData = { kind: 'vegetation', id: v.id };

      if (v.species === 'broadleaf') {
        const trunk = new THREE.Mesh(this.trackGeom(new THREE.CylinderGeometry(0.28, 0.48, 4.2, 6)), trunkMat);
        trunk.position.y = 2.1;
        trunk.castShadow = true;
        const c1 = new THREE.Mesh(this.trackGeom(new THREE.DodecahedronGeometry(2.9, 1)), broadleafMat);
        c1.position.y = 5.8;
        c1.castShadow = true;
        const c2 = new THREE.Mesh(this.trackGeom(new THREE.DodecahedronGeometry(2.1, 1)), broadleafMat);
        c2.position.set(1.2, 7.2, 0.7);
        c2.castShadow = true;
        grp.add(trunk, c1, c2);
      } else if (v.species === 'conifer') {
        const trunk = new THREE.Mesh(this.trackGeom(new THREE.CylinderGeometry(0.26, 0.45, 4.4, 6)), trunkMat);
        trunk.position.y = 2.2;
        const c1 = new THREE.Mesh(this.trackGeom(new THREE.ConeGeometry(2.7, 5.6, 7)), coniferMat);
        c1.position.y = 5.4;
        c1.castShadow = true;
        const c2 = new THREE.Mesh(this.trackGeom(new THREE.ConeGeometry(1.9, 4.6, 7)), coniferMat);
        c2.position.y = 8.4;
        c2.castShadow = true;
        grp.add(trunk, c1, c2);
      } else if (v.species === 'shrub') {
        const b1 = new THREE.Mesh(this.trackGeom(new THREE.DodecahedronGeometry(1.4, 1)), shrubMat);
        b1.position.y = 1.0;
        b1.scale.set(1.2, 0.8, 1.1);
        b1.castShadow = true;
        const b2 = new THREE.Mesh(this.trackGeom(new THREE.DodecahedronGeometry(1.0, 1)), shrubMat);
        b2.position.set(0.9, 0.75, 0.4);
        grp.add(b1, b2);
      } else if (v.species === 'flowering') {
        const trunk = new THREE.Mesh(this.trackGeom(new THREE.CylinderGeometry(0.18, 0.3, 2.4, 6)), trunkMat);
        trunk.position.y = 1.2;
        const c1 = new THREE.Mesh(this.trackGeom(new THREE.DodecahedronGeometry(2.0, 1)), flowerMat);
        c1.position.y = 3.2;
        c1.castShadow = true;
        const c2 = new THREE.Mesh(this.trackGeom(new THREE.DodecahedronGeometry(1.3, 1)), shrubMat);
        c2.position.set(-0.8, 2.3, 0.6);
        grp.add(trunk, c1, c2);
      } else {
        // ヤシ類（Palm）
        const trunk = new THREE.Mesh(this.trackGeom(new THREE.CylinderGeometry(0.24, 0.42, 9.2, 7)), palmTrunkMat);
        trunk.position.y = 4.5;
        trunk.rotation.z = 0.08;
        trunk.castShadow = true;
        grp.add(trunk);
        for (let k = 0; k < 5; k++) {
          const frond = new THREE.Mesh(this.trackGeom(new THREE.ConeGeometry(0.65, 3.6, 5)), palmLeafMat);
          const ang = (k / 5) * Math.PI * 2;
          frond.position.set(Math.cos(ang) * 1.4 - 0.35, 8.9, Math.sin(ang) * 1.4);
          frond.rotation.z = -1.15;
          frond.rotation.y = ang;
          grp.add(frond);
        }
      }

      this.group.add(grp);
    }
  }

  public dispose(): void {
    this.clear();
    this.sidewalkMat.dispose();
    this.bridgeSteelMat.dispose();
    this.cableMat.dispose();
    this.glassCanopyMat.dispose();
    this.timberMat.dispose();
    this.tunnelMat.dispose();
  }
}
