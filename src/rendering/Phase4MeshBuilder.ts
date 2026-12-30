// === [MODULE: Rendering] ===
// Phase 4 3Dビジュアライザー：
// 車両エージェント（乗用車/配送/緊急車両/維持車/バス）、交通事故マーカー、都市サービス施設＆増設棟、
// 高圧送電線＆ボトルネック強調、駐車場3種、地区境界、マップタイル7×7グリッド、交通Flow/Volumeオーバーレイ

import * as THREE from 'three';
import { evalCubic, evalCubicTangent2D, sampleCubicUniform } from '../engine/bezier';
import { sampleTerrainHeight, WATER_LEVEL } from '../engine/terrain';
import {
  DistrictZone,
  MapTile,
  ParkingLot,
  PowerLineEdge,
  RoadSegment,
  SegmentTrafficStats,
  ServiceBuildingInstance,
  TrafficAccident,
  TrafficViewMode,
  VehicleAgent,
} from '../engine/types';

export class Phase4MeshBuilder {
  public readonly group = new THREE.Group();

  private readonly staticGroup = new THREE.Group();
  private readonly trafficGroup = new THREE.Group();
  private readonly overlayGroup = new THREE.Group();
  private readonly tileGridGroup = new THREE.Group();

  private staticGeoms: THREE.BufferGeometry[] = [];
  private staticMats: THREE.Material[] = [];
  private vehicleMeshes: THREE.Group[] = [];
  private rotorMeshes: THREE.Object3D[] = [];
  private overlayGeoms: THREE.BufferGeometry[] = [];
  private overlayMats: THREE.Material[] = [];

  // 共有車両ジオメトリ・マテリアル
  private readonly carBodyGeom = new THREE.BoxGeometry(1.9, 0.85, 4.1);
  private readonly carCabinGeom = new THREE.BoxGeometry(1.6, 0.65, 2.1);
  private readonly truckBodyGeom = new THREE.BoxGeometry(2.35, 2.1, 6.2);
  private readonly busBodyGeom = new THREE.BoxGeometry(2.4, 2.35, 8.2);
  private readonly beaconGeom = new THREE.BoxGeometry(0.9, 0.25, 0.4);

  private readonly commuterMats = [
    new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.35, metalness: 0.4 }),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.35 }),
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35, metalness: 0.4 }),
    new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.38, metalness: 0.35 }),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.4, metalness: 0.45 }),
  ];
  private readonly deliveryMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.55 });
  private readonly policeMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.3 });
  private readonly ambulanceMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 });
  private readonly fireMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.32 });
  private readonly maintMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.5 });
  private readonly busMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.4 });
  private readonly glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2, metalness: 0.5 });
  private readonly emergencyBeaconMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0xef4444,
    emissiveIntensity: 1.4,
  });

  constructor() {
    this.group.add(this.staticGroup);
    this.group.add(this.trafficGroup);
    this.group.add(this.overlayGroup);
    this.group.add(this.tileGridGroup);
  }

  private trackGeom(g: THREE.BufferGeometry): THREE.BufferGeometry {
    this.staticGeoms.push(g);
    return g;
  }

  private trackMat(m: THREE.Material): THREE.Material {
    this.staticMats.push(m);
    return m;
  }

  private clearGroup(grp: THREE.Group, geoms: THREE.BufferGeometry[], mats: THREE.Material[]): void {
    while (grp.children.length > 0) grp.remove(grp.children[0]);
    for (const g of geoms) g.dispose();
    for (const m of mats) m.dispose();
    geoms.length = 0;
    mats.length = 0;
  }

  public syncStaticInfrastructure(params: {
    services: ServiceBuildingInstance[];
    powerLines: PowerLineEdge[];
    parkingLots: ParkingLot[];
    districts: DistrictZone[];
    mapTiles: MapTile[];
    showTileGrid: boolean;
  }): void {
    this.clearGroup(this.staticGroup, this.staticGeoms, this.staticMats);
    this.rotorMeshes = [];

    // 1. 都市サービス施設＆増設アップグレード棟
    for (const svc of params.services) {
      const grp = new THREE.Group();
      const baseY = Math.max(WATER_LEVEL + 0.2, sampleTerrainHeight(svc.position.x, svc.position.z));
      grp.position.set(svc.position.x, baseY, svc.position.z);
      grp.rotation.y = svc.rotationY;
      grp.userData = { kind: 'service', id: svc.id };

      if (svc.specId === 'elec_wind') {
        const tower = new THREE.Mesh(
          this.trackGeom(new THREE.CylinderGeometry(0.6, 1.1, 22, 10)),
          this.trackMat(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4 }))
        );
        tower.position.y = 11;
        tower.castShadow = true;
        grp.add(tower);

        const rotor = new THREE.Group();
        rotor.position.set(0, 21.5, 0.9);
        for (let b = 0; b < 3; b++) {
          const blade = new THREE.Mesh(
            this.trackGeom(new THREE.BoxGeometry(0.45, 9.5, 0.16)),
            this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 }))
          );
          blade.position.set(
            Math.sin((b * Math.PI * 2) / 3) * 4.7,
            Math.cos((b * Math.PI * 2) / 3) * 4.7,
            0
          );
          blade.rotation.z = -(b * Math.PI * 2) / 3;
          rotor.add(blade);
        }
        grp.add(rotor);
        this.rotorMeshes.push(rotor);
      } else if (svc.specId === 'elec_coal') {
        const hall = new THREE.Mesh(
          this.trackGeom(new THREE.BoxGeometry(20, 10, 14)),
          this.trackMat(new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.78 }))
        );
        hall.position.y = 5;
        hall.castShadow = true;
        grp.add(hall);
        for (const ox of [-6, 6]) {
          const stack = new THREE.Mesh(
            this.trackGeom(new THREE.CylinderGeometry(1.4, 2.2, 22, 12)),
            this.trackMat(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.7 }))
          );
          stack.position.set(ox, 11, -5);
          stack.castShadow = true;
          grp.add(stack);
        }
      } else if (svc.specId === 'elec_solar') {
        for (let ix = -1; ix <= 1; ix++) {
          for (let iz = -1; iz <= 1; iz++) {
            const panel = new THREE.Mesh(
              this.trackGeom(new THREE.BoxGeometry(5.5, 0.3, 4.2)),
              this.trackMat(
                new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.2, metalness: 0.65 })
              )
            );
            panel.position.set(ix * 6.5, 1.5, iz * 5.2);
            panel.rotation.x = 0.35;
            grp.add(panel);
          }
        }
      } else if (svc.specId === 'elec_substation') {
        const pad = new THREE.Mesh(
          this.trackGeom(new THREE.BoxGeometry(11, 0.6, 11)),
          this.trackMat(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 }))
        );
        pad.position.y = 0.3;
        grp.add(pad);
        for (const ox of [-2.8, 2.8]) {
          const tx = new THREE.Mesh(
            this.trackGeom(new THREE.BoxGeometry(3.2, 4.2, 3.6)),
            this.trackMat(new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.55, roughness: 0.4 }))
          );
          tx.position.set(ox, 2.4, 0);
          tx.castShadow = true;
          grp.add(tx);
        }
      } else if (svc.specId === 'water_pump') {
        const concreteMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.72 }));
        const pipeMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x0284c7, metalness: 0.5, roughness: 0.35 }));
        const deck = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(15, 1.4, 12)), concreteMat);
        deck.position.y = 0.7;
        deck.castShadow = true;
        deck.receiveShadow = true;
        const pumpHall = new THREE.Mesh(
          this.trackGeom(new THREE.BoxGeometry(11, 5.2, 8)),
          this.trackMat(new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.5 }))
        );
        pumpHall.position.set(0, 4.0, -1);
        pumpHall.castShadow = true;
        const roof = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(11.6, 0.7, 8.6)), concreteMat);
        roof.position.set(0, 6.8, -1);
        grp.add(deck, pumpHall, roof);
        for (const ox of [-3.2, 3.2]) {
          const intake = new THREE.Mesh(this.trackGeom(new THREE.CylinderGeometry(0.95, 0.95, 9, 12)), pipeMat);
          intake.rotation.x = Math.PI / 2;
          intake.position.set(ox, 1.1, 4.5);
          const vent = new THREE.Mesh(this.trackGeom(new THREE.CylinderGeometry(1.1, 1.3, 1.6, 12)), pipeMat);
          vent.position.set(ox, 7.8, -1);
          grp.add(intake, vent);
        }
      } else if (svc.specId === 'water_sewage') {
        const concreteMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85 }));
        const base = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(16, 1.2, 13)), concreteMat);
        base.position.y = 0.6;
        base.receiveShadow = true;
        grp.add(base);
        for (const ox of [-3.6, 3.6]) {
          const tank = new THREE.Mesh(this.trackGeom(new THREE.CylinderGeometry(3.2, 3.4, 2.4, 16)), concreteMat);
          tank.position.set(ox, 2.2, -1.8);
          tank.castShadow = true;
          const basin = new THREE.Mesh(
            this.trackGeom(new THREE.CylinderGeometry(2.6, 2.6, 0.4, 16)),
            this.trackMat(new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.4 }))
          );
          basin.position.set(ox, 3.45, -1.8);
          grp.add(tank, basin);
        }
        const outflow = new THREE.Mesh(
          this.trackGeom(new THREE.CylinderGeometry(1.4, 1.6, 8, 12)),
          this.trackMat(new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7 }))
        );
        outflow.rotation.x = Math.PI / 2;
        outflow.position.set(0, 1.6, 4.2);
        grp.add(outflow);
      } else {
        // カテゴリ別カラー＆庁舎シルエット
        const colorMap: Record<string, number> = {
          water: 0x0284c7,
          garbage: 0x65a30d,
          medical: 0xf8fafc,
          education: 0xd97706,
          fire: 0xdc2626,
          police: 0x1d4ed8,
          disaster: 0xf97316,
          transit: 0x0891b2,
          telecom: 0x7c3aed,
        };
        const col = colorMap[svc.category] ?? 0x94a3b8;
        const body = new THREE.Mesh(
          this.trackGeom(new THREE.BoxGeometry(14, 7.2, 11)),
          this.trackMat(new THREE.MeshStandardMaterial({ color: col, roughness: 0.58 }))
        );
        body.position.y = 3.6;
        body.castShadow = true;
        body.receiveShadow = true;
        const roofTrim = new THREE.Mesh(
          this.trackGeom(new THREE.BoxGeometry(14.5, 0.6, 11.5)),
          this.trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 }))
        );
        roofTrim.position.y = 7.4;
        grp.add(body, roofTrim);

        if (svc.specId === 'tel_tower') {
          const mast = new THREE.Mesh(
            this.trackGeom(new THREE.CylinderGeometry(0.35, 1.3, 26, 8)),
            this.trackMat(new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.65, roughness: 0.35 }))
          );
          mast.position.y = 13;
          grp.add(mast);
        } else if (svc.category === 'medical') {
          const crossMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xef4444 }));
          const c1 = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(4, 0.35, 1.2)), crossMat);
          const c2 = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(1.2, 0.35, 4)), crossMat);
          c1.position.y = 7.8;
          c2.position.y = 7.8;
          grp.add(c1, c2);
        } else if (svc.category === 'fire') {
          const tower = new THREE.Mesh(
            this.trackGeom(new THREE.BoxGeometry(3.2, 13, 3.2)),
            this.trackMat(new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.6 }))
          );
          tower.position.set(-4.5, 6.5, -3);
          tower.castShadow = true;
          grp.add(tower);
        } else if (svc.category === 'police') {
          const beacon = new THREE.Mesh(
            this.trackGeom(new THREE.BoxGeometry(3.6, 0.8, 1.2)),
            this.trackMat(new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.7 }))
          );
          beacon.position.y = 8.0;
          grp.add(beacon);
        }
      }

      // 拡張棟・アップグレード表示
      svc.activeUpgrades.forEach((_, idx) => {
        const wing = new THREE.Mesh(
          this.trackGeom(new THREE.BoxGeometry(7.5, 5.2, 6.5)),
          this.trackMat(new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.48 }))
        );
        wing.position.set(11.5 + idx * 8.2, 2.6, 0);
        wing.castShadow = true;
        grp.add(wing);
      });

      this.staticGroup.add(grp);
    }

    // 2. 高圧送電線＆ボトルネック強調
    for (const line of params.powerLines) {
      const y0 = Math.max(WATER_LEVEL + 0.5, sampleTerrainHeight(line.p0.x, line.p0.z));
      const y3 = Math.max(WATER_LEVEL + 0.5, sampleTerrainHeight(line.p3.x, line.p3.z));
      const pylonMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.35 })
      );
      for (const end of [
        { x: line.p0.x, y: y0, z: line.p0.z },
        { x: line.p3.x, y: y3, z: line.p3.z },
      ]) {
        const pylon = new THREE.Mesh(this.trackGeom(new THREE.CylinderGeometry(0.4, 1.0, 16, 6)), pylonMat);
        pylon.position.set(end.x, end.y + 8, end.z);
        pylon.castShadow = true;
        this.staticGroup.add(pylon);
      }

      const midX = (line.p0.x + line.p3.x) * 0.5;
      const midZ = (line.p0.z + line.p3.z) * 0.5;
      const midY = (y0 + y3) * 0.5 + 12.5;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(line.p0.x, y0 + 15.2, line.p0.z),
        new THREE.Vector3(midX, midY, midZ),
        new THREE.Vector3(line.p3.x, y3 + 15.2, line.p3.z),
      ]);
      const wireMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: line.bottlenecked ? 0xef4444 : 0x38bdf8,
          emissive: line.bottlenecked ? 0xef4444 : 0x0284c7,
          emissiveIntensity: line.bottlenecked ? 1.1 : 0.3,
        })
      );
      const wire = new THREE.Mesh(this.trackGeom(new THREE.TubeGeometry(curve, 12, 0.22, 5, false)), wireMat);
      this.staticGroup.add(wire);
    }

    // 3. 駐車場施設（平面・立体・地下）
    for (const p of params.parkingLots) {
      const grp = new THREE.Group();
      const baseY = Math.max(WATER_LEVEL + 0.2, sampleTerrainHeight(p.center.x, p.center.z));
      grp.position.set(p.center.x, baseY, p.center.z);
      grp.rotation.y = p.rotationY;

      if (p.type === 'surface_lot') {
        const slab = new THREE.Mesh(
          this.trackGeom(new THREE.BoxGeometry(18, 0.35, 14)),
          this.trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.9 }))
        );
        slab.position.y = 0.18;
        slab.receiveShadow = true;
        grp.add(slab);
        const sign = new THREE.Mesh(
          this.trackGeom(new THREE.BoxGeometry(2.2, 2.2, 0.3)),
          this.trackMat(new THREE.MeshStandardMaterial({ color: 0x2563eb }))
        );
        sign.position.set(-7.5, 2.2, 6);
        grp.add(sign);
      } else if (p.type === 'multistory') {
        for (let deck = 0; deck < 4; deck++) {
          const floor = new THREE.Mesh(
            this.trackGeom(new THREE.BoxGeometry(20, 0.8, 16)),
            this.trackMat(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.7 }))
          );
          floor.position.y = 0.4 + deck * 3.4;
          floor.castShadow = true;
          grp.add(floor);
        }
      } else {
        // 地下駐車場エントランスランプ
        const portal = new THREE.Mesh(
          this.trackGeom(new THREE.BoxGeometry(14, 3.2, 12)),
          this.trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65 }))
        );
        portal.position.y = 1.6;
        grp.add(portal);
      }
      this.staticGroup.add(grp);
    }

    // 4. 地区（District）境界リング
    for (const d of params.districts) {
      const baseY = Math.max(WATER_LEVEL + 0.5, sampleTerrainHeight(d.center.x, d.center.z)) + 0.45;
      const ring = new THREE.Mesh(
        this.trackGeom(new THREE.RingGeometry(d.radius - 1.8, d.radius, 48)),
        this.trackMat(
          new THREE.MeshBasicMaterial({
            color: d.colorHex,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.65,
          })
        )
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(d.center.x, baseY, d.center.z);
      this.staticGroup.add(ring);
    }

    // 5. マップタイル 7×7 グリッド表示（地形追従ボーダー＋所有/未所有オーバーレイ）
    while (this.tileGridGroup.children.length > 0) {
      this.tileGridGroup.remove(this.tileGridGroup.children[0]);
    }
    if (params.showTileGrid) {
      for (const tile of params.mapTiles) {
        const half = tile.sizeMeters * 0.49;
        const corners = [
          { x: tile.center.x - half, z: tile.center.z - half },
          { x: tile.center.x + half, z: tile.center.z - half },
          { x: tile.center.x + half, z: tile.center.z + half },
          { x: tile.center.x - half, z: tile.center.z + half },
        ];
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i < 4; i++) {
          const a = corners[i];
          const b = corners[(i + 1) % 4];
          const ya = Math.max(WATER_LEVEL + 1.2, sampleTerrainHeight(a.x, a.z)) + 1.8;
          const yb = Math.max(WATER_LEVEL + 1.2, sampleTerrainHeight(b.x, b.z)) + 1.8;
          pts.push(new THREE.Vector3(a.x, ya, a.z), new THREE.Vector3(b.x, yb, b.z));
        }
        const borderGeom = this.trackGeom(new THREE.BufferGeometry().setFromPoints(pts));
        const borderMat = this.trackMat(
          new THREE.LineBasicMaterial({
            color: tile.owned ? 0x4ade80 : 0xfbbf24,
            transparent: true,
            opacity: tile.owned ? 0.92 : 0.55,
          })
        );
        this.tileGridGroup.add(new THREE.LineSegments(borderGeom, borderMat));
      }
    }
  }

  public syncTrafficOverlay(
    mode: TrafficViewMode,
    segments: Map<string, RoadSegment>,
    statsMap: Map<string, SegmentTrafficStats>
  ): void {
    this.clearGroup(this.overlayGroup, this.overlayGeoms, this.overlayMats);
    if (mode === 'none') return;

    for (const seg of segments.values()) {
      const st = statsMap.get(seg.id);
      const samples = sampleCubicUniform(seg.p0, seg.p1, seg.p2, seg.p3, 5);
      if (samples.length < 2) continue;

      let colorHex = 0x22c55e;
      if (mode === 'flow') {
        const flow = st?.flowPercent ?? 100;
        colorHex = flow >= 75 ? 0x22c55e : flow >= 45 ? 0xfacc15 : 0xef4444;
      } else {
        const vol = st?.volume ?? 0;
        colorHex = vol <= 2 ? 0x38bdf8 : vol <= 6 ? 0xf59e0b : 0xd946ef;
      }

      const pts = samples.map((s) => new THREE.Vector3(s.pos.x, s.pos.y + 0.55, s.pos.z));
      const curve = new THREE.CatmullRomCurve3(pts);
      const g = new THREE.TubeGeometry(curve, Math.max(6, samples.length), 1.6, 5, false);
      const m = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.72,
      });
      this.overlayGeoms.push(g);
      this.overlayMats.push(m);
      this.overlayGroup.add(new THREE.Mesh(g, m));
    }
  }

  public updateTrafficEntities(
    vehicles: VehicleAgent[],
    accidents: TrafficAccident[],
    segments: Map<string, RoadSegment>,
    dt: number
  ): void {
    // 風車ブレード回転
    for (const rotor of this.rotorMeshes) {
      rotor.rotation.z -= dt * 1.6;
    }

    // 車両メッシュを再利用プールで同期
    while (this.vehicleMeshes.length < vehicles.length) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(this.carBodyGeom, this.commuterMats[0]);
      body.position.y = 0.55;
      body.castShadow = true;
      const cabin = new THREE.Mesh(this.carCabinGeom, this.glassMat);
      cabin.position.set(0, 1.15, -0.2);
      const beacon = new THREE.Mesh(this.beaconGeom, this.emergencyBeaconMat);
      beacon.position.set(0, 1.6, 0);
      beacon.visible = false;
      g.add(body, cabin, beacon);
      this.trafficGroup.add(g);
      this.vehicleMeshes.push(g);
    }

    for (let i = 0; i < this.vehicleMeshes.length; i++) {
      const mesh = this.vehicleMeshes[i];
      if (i >= vehicles.length) {
        mesh.visible = false;
        continue;
      }
      const v = vehicles[i];
      const segId = v.routeSegmentIds[v.currentSegIdx];
      const seg = segments.get(segId);
      if (!seg) {
        mesh.visible = false;
        continue;
      }

      const dir = v.routeDirections[v.currentSegIdx];
      const pos = evalCubic(seg.p0, seg.p1, seg.p2, seg.p3, Math.min(1, Math.max(0, v.t)));
      const tan = evalCubicTangent2D(seg.p0, seg.p1, seg.p2, seg.p3, Math.min(1, Math.max(0, v.t)));
      const right = { x: -tan.z, z: tan.x };

      mesh.visible = true;
      mesh.position.set(
        pos.x + right.x * v.laneOffset,
        pos.y + 0.15,
        pos.z + right.z * v.laneOffset
      );
      mesh.rotation.y = Math.atan2(tan.x * dir, tan.z * dir);

      const body = mesh.children[0] as THREE.Mesh;
      const cabin = mesh.children[1] as THREE.Mesh;
      const beacon = mesh.children[2] as THREE.Mesh;

      if (v.kind === 'delivery') {
        body.geometry = this.truckBodyGeom;
        body.material = this.deliveryMat;
        cabin.visible = false;
        beacon.visible = false;
      } else if (v.kind === 'bus') {
        body.geometry = this.busBodyGeom;
        body.material = this.busMat;
        cabin.visible = false;
        beacon.visible = false;
      } else if (v.kind === 'emergency_police') {
        body.geometry = this.carBodyGeom;
        body.material = this.policeMat;
        cabin.visible = true;
        beacon.visible = true;
      } else if (v.kind === 'emergency_ambulance') {
        body.geometry = this.truckBodyGeom;
        body.material = this.ambulanceMat;
        cabin.visible = false;
        beacon.visible = true;
      } else if (v.kind === 'emergency_fire') {
        body.geometry = this.busBodyGeom;
        body.material = this.fireMat;
        cabin.visible = false;
        beacon.visible = true;
      } else if (v.kind === 'maintenance') {
        body.geometry = this.truckBodyGeom;
        body.material = this.maintMat;
        cabin.visible = false;
        beacon.visible = true;
      } else {
        body.geometry = this.carBodyGeom;
        body.material = this.commuterMats[(v.id.charCodeAt(4) || 0) % this.commuterMats.length];
        cabin.visible = true;
        beacon.visible = false;
      }
    }

    // 交通事故インジケーター（赤コーン）更新
    // 簡潔かつゼロリークのため車両プールの末尾にアタッチせず専用グループを都度同期
    const existingAcc = this.trafficGroup.children.filter((c) => c.userData.isAccidentMarker);
    for (const old of existingAcc) this.trafficGroup.remove(old);
    for (const acc of accidents) {
      const marker = new THREE.Mesh(
        this.beaconGeom,
        this.emergencyBeaconMat
      );
      marker.scale.set(2.4, 6.0, 2.4);
      marker.position.set(acc.position.x, acc.position.y + 1.4, acc.position.z);
      marker.userData = { isAccidentMarker: true };
      this.trafficGroup.add(marker);
    }
  }

  public dispose(): void {
    this.clearGroup(this.staticGroup, this.staticGeoms, this.staticMats);
    this.clearGroup(this.overlayGroup, this.overlayGeoms, this.overlayMats);
    this.carBodyGeom.dispose();
    this.carCabinGeom.dispose();
    this.truckBodyGeom.dispose();
    this.busBodyGeom.dispose();
    this.beaconGeom.dispose();
    for (const m of this.commuterMats) m.dispose();
    this.deliveryMat.dispose();
    this.policeMat.dispose();
    this.ambulanceMat.dispose();
    this.fireMat.dispose();
    this.maintMat.dispose();
    this.busMat.dispose();
    this.glassMat.dispose();
    this.emergencyBeaconMat.dispose();
  }
}
