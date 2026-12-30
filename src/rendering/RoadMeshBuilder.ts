// === [MODULE: Rendering] ===
// 道路・交差点・ラウンドアバウト・高架橋脚・トンネル・カット＆フィル・護岸（Quay）3Dメッシュ生成

import * as THREE from 'three';
import {
  CubicSample,
  evalCubicTangent2D,
  sampleCubicUniform,
} from '../engine/bezier';
import { RoadNetworkGraph } from '../engine/networkGraph';
import { getRoadSpec } from '../engine/progression';
import { sampleTerrainHeight, WATER_LEVEL } from '../engine/terrain';
import {
  RoadNode,
  RoadSegment,
  RoundaboutNode,
  Season,
} from '../engine/types';
import { ProceduralTexturePack } from './proceduralTextures';

export class RoadMeshBuilder {
  public readonly group = new THREE.Group();

  private readonly asphaltMat: THREE.MeshStandardMaterial;
  private readonly sidewalkMat: THREE.MeshStandardMaterial;
  private readonly concreteBridgeMat: THREE.MeshStandardMaterial;
  private readonly tunnelShellMat: THREE.MeshStandardMaterial;
  private readonly earthEmbankmentMat: THREE.MeshStandardMaterial;
  private readonly grassVergeMat: THREE.MeshStandardMaterial;
  private readonly markingWhiteMat: THREE.MeshBasicMaterial;
  private readonly markingYellowMat: THREE.MeshBasicMaterial;
  private readonly busLaneMat: THREE.MeshStandardMaterial;
  private readonly steelRailMat: THREE.MeshStandardMaterial;
  private readonly lampPoleMat: THREE.MeshStandardMaterial;
  private readonly lampBulbMat: THREE.MeshStandardMaterial;
  private readonly treeFoliageMat: THREE.MeshStandardMaterial;
  private readonly treeTrunkMat: THREE.MeshStandardMaterial;

  private segmentMeshes = new Map<string, THREE.Object3D>();
  private nodeMeshes = new Map<string, THREE.Object3D>();
  private roundaboutMeshes = new Map<string, THREE.Object3D>();

  constructor(textures: ProceduralTexturePack) {
    this.asphaltMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.asphaltMap,
      bumpMap: textures.asphaltBump,
      bumpScale: 0.08,
      roughness: 0.82,
      metalness: 0.04,
    });
    this.sidewalkMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.sidewalkMap,
      roughness: 0.78,
      metalness: 0.02,
    });
    this.concreteBridgeMat = new THREE.MeshStandardMaterial({
      color: 0x8b929a,
      roughness: 0.76,
      metalness: 0.08,
    });
    this.tunnelShellMat = new THREE.MeshStandardMaterial({
      color: 0x262c34,
      roughness: 0.88,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    this.earthEmbankmentMat = new THREE.MeshStandardMaterial({
      color: 0x5c5343,
      roughness: 0.94,
    });
    this.grassVergeMat = new THREE.MeshStandardMaterial({
      color: 0x4b743f,
      roughness: 0.9,
    });
    this.markingWhiteMat = new THREE.MeshBasicMaterial({
      color: 0xeaf0f5,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.markingYellowMat = new THREE.MeshBasicMaterial({
      color: 0xf4b938,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.busLaneMat = new THREE.MeshStandardMaterial({
      color: 0x8f332c,
      roughness: 0.82,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.steelRailMat = new THREE.MeshStandardMaterial({
      color: 0xb7c2cc,
      roughness: 0.25,
      metalness: 0.85,
    });
    this.lampPoleMat = new THREE.MeshStandardMaterial({
      color: 0x2f3740,
      roughness: 0.42,
      metalness: 0.72,
    });
    this.lampBulbMat = new THREE.MeshStandardMaterial({
      color: 0xffe4aa,
      emissive: new THREE.Color(0xffc966),
      emissiveIntensity: 0.2,
      roughness: 0.2,
    });
    this.treeFoliageMat = new THREE.MeshStandardMaterial({
      color: 0x3b6c37,
      roughness: 0.86,
    });
    this.treeTrunkMat = new THREE.MeshStandardMaterial({
      color: 0x564131,
      roughness: 0.92,
    });
  }

  public updateSeasonAndNight(season: Season, nightFactor: number): void {
    this.lampBulbMat.emissiveIntensity = THREE.MathUtils.lerp(0.15, 3.2, nightFactor);
    if (season === 'spring') {
      this.treeFoliageMat.color.setHex(0x41783c);
      this.grassVergeMat.color.setHex(0x4f7f44);
    } else if (season === 'summer') {
      this.treeFoliageMat.color.setHex(0x31622d);
      this.grassVergeMat.color.setHex(0x466f38);
    } else if (season === 'autumn') {
      this.treeFoliageMat.color.setHex(0xa85d28);
      this.grassVergeMat.color.setHex(0x786538);
    } else {
      this.treeFoliageMat.color.setHex(0x4a5e54);
      this.grassVergeMat.color.setHex(0x9fb0ba);
    }
  }

  /**
   * グラフ全体から3D道路メッシュを再構築
   */
  public syncFromGraph(graph: RoadNetworkGraph): void {
    while (this.group.children.length > 0) {
      const ch = this.group.children[0];
      this.group.remove(ch);
      ch.traverse((o) => {
        if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose();
      });
    }
    this.segmentMeshes.clear();
    this.nodeMeshes.clear();
    this.roundaboutMeshes.clear();

    for (const seg of graph.segments.values()) {
      const startNode = graph.nodes.get(seg.startNodeId);
      const endNode = graph.nodes.get(seg.endNodeId);
      const trimStart = startNode?.roundaboutId
        ? (graph.roundabouts.get(startNode.roundaboutId)?.radius ?? 0) * 0.92
        : 0;
      const trimEnd = endNode?.roundaboutId
        ? (graph.roundabouts.get(endNode.roundaboutId)?.radius ?? 0) * 0.92
        : 0;

      const segObj = this.buildSegmentMesh(seg, trimStart, trimEnd);
      segObj.userData = { kind: 'segment', id: seg.id };
      this.segmentMeshes.set(seg.id, segObj);
      this.group.add(segObj);
    }

    for (const node of graph.nodes.values()) {
      if (node.roundaboutId) continue;
      const connected = graph.getConnectedSegments(node.id);
      if (connected.length === 0) continue;
      const nodeObj = this.buildIntersectionHub(node, connected);
      nodeObj.userData = { kind: 'node', id: node.id };
      this.nodeMeshes.set(node.id, nodeObj);
      this.group.add(nodeObj);
    }

    for (const rb of graph.roundabouts.values()) {
      const rbObj = this.buildRoundaboutMesh(rb);
      rbObj.userData = { kind: 'roundabout', id: rb.id };
      this.roundaboutMeshes.set(rb.id, rbObj);
      this.group.add(rbObj);
    }
  }

  private buildRibbonGeometry(
    samples: CubicSample[],
    offsetStart: number,
    offsetEnd: number,
    yOffsetStart: number,
    yOffsetEnd: number,
    uvScaleU = 0.08,
    uvScaleV = 0.1
  ): THREE.BufferGeometry {
    const n = samples.length;
    const positions = new Float32Array(n * 2 * 3);
    const uvs = new Float32Array(n * 2 * 2);
    const indices: number[] = [];

    for (let i = 0; i < n; i++) {
      const s = samples[i];
      const basePos = i * 6;
      positions[basePos] = s.pos.x + s.right.x * offsetStart;
      positions[basePos + 1] = s.pos.y + yOffsetStart;
      positions[basePos + 2] = s.pos.z + s.right.z * offsetStart;

      positions[basePos + 3] = s.pos.x + s.right.x * offsetEnd;
      positions[basePos + 4] = s.pos.y + yOffsetEnd;
      positions[basePos + 5] = s.pos.z + s.right.z * offsetEnd;

      const baseUv = i * 4;
      const v = s.distance * uvScaleV;
      uvs[baseUv] = 0;
      uvs[baseUv + 1] = v;
      uvs[baseUv + 2] = (offsetEnd - offsetStart) * uvScaleU;
      uvs[baseUv + 3] = v;

      if (i < n - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        // right × tangent = +Y upward normal
        indices.push(a, b, c, b, d, c);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  private buildSegmentMesh(seg: RoadSegment, trimStart: number, trimEnd: number): THREE.Group {
    const grp = new THREE.Group();
    const spec = getRoadSpec(seg.typeId);
    let samples = sampleCubicUniform(seg.p0, seg.p1, seg.p2, seg.p3, 2.5);

    // ラウンドアバウト接続部のトリミング
    if (trimStart > 0 || trimEnd > 0) {
      const totalD = samples[samples.length - 1]?.distance ?? 0;
      const filtered = samples.filter(
        (s) => s.distance >= trimStart && s.distance <= totalD - trimEnd
      );
      if (filtered.length >= 2) samples = filtered;
    }

    // 地表追従モード時は各サンプル点のYを地形へ滑らか追従（Z-fighting防止クリアランス確保）
    if (seg.elevationMode === 'ground') {
      samples = samples.map((s, idx) => {
        if (idx === 0 || idx === samples.length - 1) {
          return { ...s, pos: { x: s.pos.x, y: s.pos.y + 0.18, z: s.pos.z } };
        }
        const gy = Math.max(WATER_LEVEL + 0.65, sampleTerrainHeight(s.pos.x, s.pos.z) + 0.28);
        return {
          ...s,
          pos: { x: s.pos.x, y: gy, z: s.pos.z },
        };
      });
    }

    const totalW = spec.widthMeters + (seg.upgrades.wideSidewalk ? 3.0 : 0);
    const halfTotal = totalW * 0.5;
    const swW = spec.sidewalkWidth + (seg.upgrades.wideSidewalk ? 1.5 : 0);
    const roadHalf = Math.max(2.5, halfTotal - swW);

    // 1. 車道アスファルト面
    const roadMesh = new THREE.Mesh(
      this.buildRibbonGeometry(samples, -roadHalf, roadHalf, 0.08, 0.08, 0.08, 0.09),
      this.asphaltMat
    );
    roadMesh.receiveShadow = true;
    grp.add(roadMesh);

    // 2. 歩道・縁石（左・右）
    for (const sign of [-1, 1]) {
      const inner = sign === -1 ? -halfTotal : roadHalf;
      const outer = sign === -1 ? -roadHalf : halfTotal;
      const swMesh = new THREE.Mesh(
        this.buildRibbonGeometry(samples, inner, outer, 0.26, 0.26, 0.15, 0.15),
        this.sidewalkMat
      );
      swMesh.receiveShadow = true;
      swMesh.castShadow = true;
      grp.add(swMesh);

      // 縁石側面立ち上がり
      const curbInner = sign === -1 ? -roadHalf : roadHalf;
      const curbMesh = new THREE.Mesh(
        this.buildRibbonGeometry(
          samples,
          curbInner - sign * 0.08,
          curbInner,
          sign === -1 ? 0.26 : 0.08,
          sign === -1 ? 0.08 : 0.26
        ),
        this.concreteBridgeMat
      );
      grp.add(curbMesh);

      // 芝生帯アップグレード
      if (seg.upgrades.grass) {
        const gInner = sign === -1 ? -roadHalf - 0.85 : roadHalf + 0.15;
        const gOuter = sign === -1 ? -roadHalf - 0.15 : roadHalf + 0.85;
        const grassStrip = new THREE.Mesh(
          this.buildRibbonGeometry(samples, gInner, gOuter, 0.28, 0.28),
          this.grassVergeMat
        );
        grp.add(grassStrip);
      }
    }

    // 3. 路面標示（車線数・双方向/一方通行・中央分離帯・バス・トラム）
    this.addLaneMarkings(grp, samples, spec, roadHalf, seg);

    // 4. 街路樹・街灯
    this.addStreetProps(grp, samples, halfTotal, swW, seg);

    // 5. 高度モード構造体（高架橋脚・トンネルポータル・カット＆フィル法面・護岸Quay）
    this.addElevationStructures(grp, samples, halfTotal, seg);

    return grp;
  }

  private addLaneMarkings(
    grp: THREE.Group,
    samples: CubicSample[],
    spec: ReturnType<typeof getRoadSpec>,
    roadHalf: number,
    seg: RoadSegment
  ): void {
    // 中央分離帯（Collector/Arterial/2way Highway）
    if (spec.hasMedian) {
      const medMesh = new THREE.Mesh(
        this.buildRibbonGeometry(samples, -0.55, 0.55, 0.22, 0.22),
        seg.upgrades.grass ? this.grassVergeMat : this.concreteBridgeMat
      );
      grp.add(medMesh);
    } else if (!spec.oneWay) {
      // 双方向中央線（実線または破線）
      if (spec.hierarchy === 'highway') {
        const line = new THREE.Mesh(
          this.buildRibbonGeometry(samples, -0.18, 0.18, 0.11, 0.11),
          this.markingYellowMat
        );
        grp.add(line);
      } else {
        this.addDashedLine(grp, samples, 0, 0.14, 3.0, 3.5, this.markingWhiteMat);
      }
    }

    // 複数車線の車線区切り破線
    const dirLanes = Math.max(spec.lanesForward, spec.lanesBackward);
    if (spec.oneWay && spec.lanesTotal > 1) {
      const laneW = (roadHalf * 2) / spec.lanesTotal;
      for (let l = 1; l < spec.lanesTotal; l++) {
        const off = -roadHalf + l * laneW;
        this.addDashedLine(grp, samples, off, 0.12, 2.5, 3.5, this.markingWhiteMat);
      }
    } else if (!spec.oneWay && dirLanes > 1) {
      const sideW = roadHalf - (spec.hasMedian ? 0.6 : 0);
      const laneW = sideW / dirLanes;
      for (const sign of [-1, 1]) {
        for (let l = 1; l < dirLanes; l++) {
          const off = sign * ((spec.hasMedian ? 0.6 : 0) + l * laneW);
          this.addDashedLine(grp, samples, off, 0.12, 2.5, 3.5, this.markingWhiteMat);
        }
      }
    }

    // 高速道路外側実線
    if (spec.hierarchy === 'highway') {
      grp.add(
        new THREE.Mesh(
          this.buildRibbonGeometry(samples, -roadHalf + 0.25, -roadHalf + 0.45, 0.11, 0.11),
          this.markingWhiteMat
        ),
        new THREE.Mesh(
          this.buildRibbonGeometry(samples, roadHalf - 0.45, roadHalf - 0.25, 0.11, 0.11),
          this.markingWhiteMat
        )
      );
    }

    // 一方通行 進行方向シェブロン矢印
    if (spec.oneWay) {
      for (let i = 3; i < samples.length - 3; i += 6) {
        const s = samples[i];
        const arrow = new THREE.Mesh(
          new THREE.ConeGeometry(0.95, 2.4, 3),
          this.markingWhiteMat
        );
        arrow.rotation.x = Math.PI / 2;
        arrow.scale.set(1, 1, 0.05);
        arrow.position.set(s.pos.x, s.pos.y + 0.12, s.pos.z);
        const yaw = Math.atan2(s.tangent.x, s.tangent.z);
        arrow.rotation.set(Math.PI / 2, 0, -yaw);
        grp.add(arrow);
      }
    }

    // バスレーン赤色舗装 & トラム軌道
    if (seg.upgrades.busLane && spec.hierarchy !== 'highway') {
      const busW = Math.min(3.2, roadHalf * 0.45);
      grp.add(
        new THREE.Mesh(
          this.buildRibbonGeometry(samples, roadHalf - busW, roadHalf - 0.1, 0.1, 0.1),
          this.busLaneMat
        )
      );
      if (!spec.oneWay) {
        grp.add(
          new THREE.Mesh(
            this.buildRibbonGeometry(samples, -roadHalf + 0.1, -roadHalf + busW, 0.1, 0.1),
            this.busLaneMat
          )
        );
      }
    }
    if (seg.upgrades.tram && spec.hierarchy !== 'highway') {
      for (const railOff of [-0.72, 0.72]) {
        grp.add(
          new THREE.Mesh(
            this.buildRibbonGeometry(samples, railOff - 0.06, railOff + 0.06, 0.13, 0.13),
            this.steelRailMat
          )
        );
      }
    }
  }

  private addDashedLine(
    grp: THREE.Group,
    samples: CubicSample[],
    lateralOffset: number,
    halfWidth: number,
    dashLen: number,
    gapLen: number,
    mat: THREE.Material
  ): void {
    const cycle = dashLen + gapLen;
    const positions: number[] = [];
    const indices: number[] = [];
    let vCount = 0;

    for (let i = 0; i < samples.length - 1; i++) {
      const s0 = samples[i];
      const s1 = samples[i + 1];
      const midDist = (s0.distance + s1.distance) * 0.5;
      if (midDist % cycle > dashLen) continue;

      const x0L = s0.pos.x + s0.right.x * (lateralOffset - halfWidth);
      const z0L = s0.pos.z + s0.right.z * (lateralOffset - halfWidth);
      const x0R = s0.pos.x + s0.right.x * (lateralOffset + halfWidth);
      const z0R = s0.pos.z + s0.right.z * (lateralOffset + halfWidth);

      const x1L = s1.pos.x + s1.right.x * (lateralOffset - halfWidth);
      const z1L = s1.pos.z + s1.right.z * (lateralOffset - halfWidth);
      const x1R = s1.pos.x + s1.right.x * (lateralOffset + halfWidth);
      const z1R = s1.pos.z + s1.right.z * (lateralOffset + halfWidth);

      positions.push(
        x0L, s0.pos.y + 0.13, z0L,
        x0R, s0.pos.y + 0.13, z0R,
        x1L, s1.pos.y + 0.13, z1L,
        x1R, s1.pos.y + 0.13, z1R
      );
      indices.push(vCount, vCount + 1, vCount + 2, vCount + 1, vCount + 3, vCount + 2);
      vCount += 4;
    }

    if (positions.length === 0) return;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    grp.add(new THREE.Mesh(geom, mat));
  }

  private addStreetProps(
    grp: THREE.Group,
    samples: CubicSample[],
    halfTotal: number,
    swW: number,
    seg: RoadSegment
  ): void {
    const lampGeomPole = new THREE.CylinderGeometry(0.11, 0.16, 6.2, 6);
    const lampGeomArm = new THREE.BoxGeometry(1.6, 0.12, 0.12);
    const lampGeomBulb = new THREE.BoxGeometry(0.48, 0.14, 0.28);

    let nextLampDist = 14;
    let nextTreeDist = 10;

    for (const s of samples) {
      if (s.distance >= nextLampDist && seg.elevationMode !== 'tunnel') {
        nextLampDist += 28;
        const yaw = Math.atan2(s.tangent.x, s.tangent.z);
        for (const sign of [-1, 1]) {
          const offset = sign * (halfTotal - Math.min(1.0, swW * 0.35));
          const lamp = new THREE.Group();
          lamp.position.set(s.pos.x + s.right.x * offset, s.pos.y + 0.26, s.pos.z + s.right.z * offset);
          lamp.rotation.y = yaw;

          const pole = new THREE.Mesh(lampGeomPole, this.lampPoleMat);
          pole.position.y = 3.1;
          const arm = new THREE.Mesh(lampGeomArm, this.lampPoleMat);
          arm.position.set(-sign * 0.75, 6.1, 0);
          const bulb = new THREE.Mesh(lampGeomBulb, this.lampBulbMat);
          bulb.position.set(-sign * 1.35, 5.98, 0);

          lamp.add(pole, arm, bulb);
          grp.add(lamp);
        }
      }

      if (seg.upgrades.trees && s.distance >= nextTreeDist && seg.elevationMode !== 'tunnel') {
        nextTreeDist += 18;
        for (const sign of [-1, 1]) {
          const offset = sign * (halfTotal - swW * 0.55);
          const tree = this.createCompositeStreetTree();
          tree.position.set(s.pos.x + s.right.x * offset, s.pos.y + 0.26, s.pos.z + s.right.z * offset);
          grp.add(tree);
        }
      }
    }
  }

  private createCompositeStreetTree(): THREE.Group {
    const t = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 2.4, 6), this.treeTrunkMat);
    trunk.position.y = 1.2;
    trunk.castShadow = true;

    const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.55, 0), this.treeFoliageMat);
    c1.position.y = 3.3;
    c1.scale.set(1.0, 1.15, 1.0);
    c1.castShadow = true;

    const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.1, 0), this.treeFoliageMat);
    c2.position.set(0.45, 4.3, -0.3);
    c2.castShadow = true;

    t.add(trunk, c1, c2);
    return t;
  }

  private addElevationStructures(
    grp: THREE.Group,
    samples: CubicSample[],
    halfTotal: number,
    seg: RoadSegment
  ): void {
    const mode = seg.elevationMode;

    if (mode === 'elevated') {
      // 高架橋桁＋両側欄干＋橋脚
      const girder = new THREE.Mesh(
        this.buildRibbonGeometry(samples, -halfTotal * 0.85, halfTotal * 0.85, -1.25, -1.25),
        this.concreteBridgeMat
      );
      grp.add(girder);
      for (const sign of [-1, 1]) {
        const wall = new THREE.Mesh(
          this.buildRibbonGeometry(
            samples,
            sign * (halfTotal - 0.3),
            sign * halfTotal,
            sign === -1 ? 1.1 : 0.2,
            sign === -1 ? 0.2 : 1.1
          ),
          this.concreteBridgeMat
        );
        grp.add(wall);
      }

      let nextPier = 12;
      for (const s of samples) {
        if (s.distance < nextPier) continue;
        nextPier += 26;
        const groundY = sampleTerrainHeight(s.pos.x, s.pos.z);
        const pierTop = s.pos.y - 1.1;
        const pierH = Math.max(1.5, pierTop - (groundY - 1.5));
        const pier = new THREE.Mesh(
          new THREE.BoxGeometry(Math.min(4.2, halfTotal * 0.7), pierH, 2.2),
          this.concreteBridgeMat
        );
        pier.position.set(s.pos.x, pierTop - pierH * 0.5, s.pos.z);
        pier.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
        pier.castShadow = true;
        pier.receiveShadow = true;
        grp.add(pier);
      }
    } else if (mode === 'tunnel') {
      // トンネル筐体＋出入口ポータルアーチ
      const roof = new THREE.Mesh(
        this.buildRibbonGeometry(samples, -halfTotal, halfTotal, 5.2, 5.2),
        this.tunnelShellMat
      );
      grp.add(roof);
      for (const sign of [-1, 1]) {
        const wall = new THREE.Mesh(
          this.buildRibbonGeometry(
            samples,
            sign * halfTotal,
            sign * halfTotal,
            0.0,
            5.2
          ),
          this.tunnelShellMat
        );
        grp.add(wall);
      }
      for (const endIdx of [0, samples.length - 1]) {
        const s = samples[endIdx];
        const portal = new THREE.Mesh(
          new THREE.BoxGeometry(halfTotal * 2 + 2.4, 6.4, 3.0),
          this.concreteBridgeMat
        );
        portal.position.set(s.pos.x, s.pos.y + 3.0, s.pos.z);
        portal.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
        portal.castShadow = true;
        grp.add(portal);
      }
    } else if (mode === 'cutAndFill' || mode === 'ground') {
      // カット＆フィル（切土・盛土）および盛土アプローチ法面
      const batterW = mode === 'cutAndFill' ? 6.5 : 3.2;
      for (const sign of [-1, 1]) {
        const n = samples.length;
        const positions = new Float32Array(n * 2 * 3);
        const indices: number[] = [];
        for (let i = 0; i < n; i++) {
          const s = samples[i];
          const innerX = s.pos.x + s.right.x * sign * halfTotal;
          const innerZ = s.pos.z + s.right.z * sign * halfTotal;
          const outerX = s.pos.x + s.right.x * sign * (halfTotal + batterW);
          const outerZ = s.pos.z + s.right.z * sign * (halfTotal + batterW);
          const outerY = sampleTerrainHeight(outerX, outerZ) - 0.15;

          const base = i * 6;
          positions[base] = innerX;
          positions[base + 1] = s.pos.y + 0.18;
          positions[base + 2] = innerZ;
          positions[base + 3] = outerX;
          positions[base + 4] = outerY;
          positions[base + 5] = outerZ;

          if (i < n - 1) {
            const a = i * 2;
            if (sign === 1) indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
            else indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
          }
        }
        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geom.setIndex(indices);
        geom.computeVertexNormals();
        const batterMesh = new THREE.Mesh(
          geom,
          mode === 'cutAndFill' ? this.concreteBridgeMat : this.earthEmbankmentMat
        );
        batterMesh.receiveShadow = true;
        grp.add(batterMesh);
      }
    } else if (mode === 'quay') {
      // 護岸道路（Quay / Waterfront Wall）
      for (const sign of [-1, 1]) {
        const wallH = 6.5;
        const n = samples.length;
        const positions = new Float32Array(n * 2 * 3);
        const indices: number[] = [];
        for (let i = 0; i < n; i++) {
          const s = samples[i];
          const wx = s.pos.x + s.right.x * sign * halfTotal;
          const wz = s.pos.z + s.right.z * sign * halfTotal;
          const base = i * 6;
          positions[base] = wx;
          positions[base + 1] = s.pos.y + 0.45;
          positions[base + 2] = wz;
          positions[base + 3] = wx;
          positions[base + 4] = s.pos.y - wallH;
          positions[base + 5] = wz;
          if (i < n - 1) {
            const a = i * 2;
            if (sign === 1) indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
            else indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
          }
        }
        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geom.setIndex(indices);
        geom.computeVertexNormals();
        const quayWall = new THREE.Mesh(geom, this.concreteBridgeMat);
        quayWall.castShadow = true;
        quayWall.receiveShadow = true;
        grp.add(quayWall);

        // 護岸手すり・コーピング石
        const coping = new THREE.Mesh(
          this.buildRibbonGeometry(
            samples,
            sign * (halfTotal - 0.35),
            sign * (halfTotal + 0.15),
            0.55,
            0.55
          ),
          this.sidewalkMat
        );
        grp.add(coping);
      }
    }
  }

  private buildIntersectionHub(node: RoadNode, connected: RoadSegment[]): THREE.Group {
    const grp = new THREE.Group();
    let maxW = 16;
    for (const seg of connected) {
      const sp = getRoadSpec(seg.typeId);
      if (sp.widthMeters > maxW) maxW = sp.widthMeters;
    }

    const r = maxW * 0.52;
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, 0.22, 24),
      this.asphaltMat
    );
    disc.position.set(node.position.x, node.position.y + 0.01, node.position.z);
    disc.receiveShadow = true;
    grp.add(disc);

    // 3本以上接続される交差点には横断歩道ゼブララインを追加
    if (connected.length >= 3) {
      for (const seg of connected) {
        const spec = getRoadSpec(seg.typeId);
        if (!spec.allowsIntersections) continue;
        const isStart = seg.startNodeId === node.id;
        const tan = evalCubicTangent2D(seg.p0, seg.p1, seg.p2, seg.p3, isStart ? 0 : 1);
        const dir = isStart ? tan : { x: -tan.x, z: -tan.z };
        const yaw = Math.atan2(dir.x, dir.z);

        const crossGrp = new THREE.Group();
        crossGrp.position.set(
          node.position.x + dir.x * (r * 0.78),
          node.position.y + 0.13,
          node.position.z + dir.z * (r * 0.78)
        );
        crossGrp.rotation.y = yaw;

        const roadW = Math.max(4, spec.widthMeters - spec.sidewalkWidth * 2);
        const stripeCount = Math.max(3, Math.floor(roadW / 1.4));
        for (let s = 0; s < stripeCount; s++) {
          const lx = -roadW * 0.42 + (s / Math.max(1, stripeCount - 1)) * (roadW * 0.84);
          const stripe = new THREE.Mesh(
            new THREE.PlaneGeometry(0.55, 2.2),
            this.markingWhiteMat
          );
          stripe.rotation.x = -Math.PI / 2;
          stripe.position.set(lx, 0, 0);
          crossGrp.add(stripe);
        }
        grp.add(crossGrp);
      }
    }

    return grp;
  }

  /**
   * ラウンドアバウト3Dメッシュ（流入車線適応＋中央装飾3種：芝生 / 樹木と低木 / コンクリート＋植栽）
   */
  private buildRoundaboutMesh(rb: RoundaboutNode): THREE.Group {
    const grp = new THREE.Group();
    grp.position.set(rb.center.x, rb.center.y, rb.center.z);

    const outerR = rb.radius;
    const laneW = 3.2;
    const ringWidth = rb.ringLanes * laneW + 1.2;
    const innerR = Math.max(3.6, outerR - ringWidth);

    // 外周歩道エプロン
    const outerCurb = new THREE.Mesh(
      new THREE.RingGeometry(outerR - 0.2, outerR + 2.2, 48),
      this.sidewalkMat
    );
    outerCurb.rotation.x = -Math.PI / 2;
    outerCurb.position.y = 0.23;
    outerCurb.receiveShadow = true;
    grp.add(outerCurb);

    // 環状アスファルト車道
    const roadRing = new THREE.Mesh(
      new THREE.RingGeometry(innerR, outerR, 48),
      this.asphaltMat
    );
    roadRing.rotation.x = -Math.PI / 2;
    roadRing.position.y = 0.14;
    roadRing.receiveShadow = true;
    grp.add(roadRing);

    // 流入車線数に応じた環状破線リング
    for (let l = 1; l < rb.ringLanes; l++) {
      const rLane = innerR + 0.6 + l * laneW;
      const dashCount = Math.max(12, Math.round(rLane * 1.1));
      for (let d = 0; d < dashCount; d++) {
        if (d % 2 === 1) continue;
        const a0 = (d / dashCount) * Math.PI * 2;
        const a1 = ((d + 0.85) / dashCount) * Math.PI * 2;
        const segRing = new THREE.Mesh(
          new THREE.RingGeometry(rLane - 0.1, rLane + 0.1, 3, 1, a0, a1 - a0),
          this.markingWhiteMat
        );
        segRing.rotation.x = -Math.PI / 2;
        segRing.position.y = 0.16;
        grp.add(segRing);
      }
    }

    // 中央島（3種の装飾バリエーション）
    const islandCurb = new THREE.Mesh(
      new THREE.CylinderGeometry(innerR + 0.1, innerR + 0.3, 0.38, 36),
      this.concreteBridgeMat
    );
    islandCurb.position.y = 0.19;
    islandCurb.receiveShadow = true;
    islandCurb.castShadow = true;
    grp.add(islandCurb);

    if (rb.decoration === 'grass') {
      const lawn = new THREE.Mesh(
        new THREE.CylinderGeometry(innerR * 0.9, innerR * 0.95, 0.25, 32),
        this.grassVergeMat
      );
      lawn.position.y = 0.36;
      lawn.receiveShadow = true;
      grp.add(lawn);
    } else if (rb.decoration === 'trees') {
      const lawn = new THREE.Mesh(
        new THREE.CylinderGeometry(innerR * 0.92, innerR * 0.96, 0.28, 32),
        this.grassVergeMat
      );
      lawn.position.y = 0.36;
      grp.add(lawn);

      const heroTree = this.createCompositeStreetTree();
      heroTree.scale.setScalar(1.25);
      heroTree.position.y = 0.48;
      grp.add(heroTree);

      const shrubCount = 5;
      for (let i = 0; i < shrubCount; i++) {
        const ang = (i / shrubCount) * Math.PI * 2;
        const shrub = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.85, 0),
          this.treeFoliageMat
        );
        shrub.position.set(
          Math.cos(ang) * (innerR * 0.55),
          0.95,
          Math.sin(ang) * (innerR * 0.55)
        );
        shrub.castShadow = true;
        grp.add(shrub);
      }
    } else {
      // concrete: 石造プランター＋記念碑＋植栽
      const plaza = new THREE.Mesh(
        new THREE.CylinderGeometry(innerR * 0.92, innerR * 0.95, 0.26, 32),
        this.sidewalkMat
      );
      plaza.position.y = 0.36;
      grp.add(plaza);

      const planter = new THREE.Mesh(
        new THREE.CylinderGeometry(innerR * 0.48, innerR * 0.54, 0.72, 24),
        this.concreteBridgeMat
      );
      planter.position.y = 0.72;
      planter.castShadow = true;
      grp.add(planter);

      const soil = new THREE.Mesh(
        new THREE.CylinderGeometry(innerR * 0.42, innerR * 0.42, 0.14, 24),
        this.grassVergeMat
      );
      soil.position.y = 1.05;
      grp.add(soil);

      const obelisk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.35, 0.75, 4.2, 6),
        new THREE.MeshStandardMaterial({ color: 0xc5ccd4, roughness: 0.35, metalness: 0.55 })
      );
      obelisk.position.y = 3.1;
      obelisk.castShadow = true;
      grp.add(obelisk);
    }

    return grp;
  }

  public dispose(): void {
    this.asphaltMat.dispose();
    this.sidewalkMat.dispose();
    this.concreteBridgeMat.dispose();
    this.tunnelShellMat.dispose();
    this.earthEmbankmentMat.dispose();
    this.grassVergeMat.dispose();
    this.markingWhiteMat.dispose();
    this.markingYellowMat.dispose();
    this.busLaneMat.dispose();
    this.steelRailMat.dispose();
    this.lampPoleMat.dispose();
    this.lampBulbMat.dispose();
    this.treeFoliageMat.dispose();
    this.treeTrunkMat.dispose();
  }
}
