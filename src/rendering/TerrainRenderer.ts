// === [MODULE: Rendering] ===
// PBR地形メッシュ・等高線シェーダー・季節/気候変化・複合3D樹木・スナップ基準建物レンダラー

import * as THREE from 'three';
import {
  sampleTerrainHeight,
  sampleTerrainNormal,
  sampleTerrainSlope,
  WATER_LEVEL,
  WORLD_HALF,
  WORLD_SIZE,
} from '../engine/terrain';
import { BuildingLot, ClimateType, Season } from '../engine/types';
import { ProceduralTexturePack } from './proceduralTextures';

export class TerrainRenderer {
  public readonly terrainMesh: THREE.Mesh;
  public readonly terrainMaterial: THREE.MeshStandardMaterial;
  public readonly forestGroup = new THREE.Group();
  public readonly buildingsGroup = new THREE.Group();

  private trunkInstanced: THREE.InstancedMesh | null = null;
  private crownLowerInstanced: THREE.InstancedMesh | null = null;
  private crownUpperInstanced: THREE.InstancedMesh | null = null;
  private forestPositions: Array<{ x: number; y: number; z: number; scale: number; tint: number }> = [];
  private crownMaterial: THREE.MeshStandardMaterial;
  private buildingWindowMats: THREE.MeshStandardMaterial[] = [];

  private shaderUniforms = {
    uShowContours: { value: 0.0 },
    uSnowAmount: { value: 0.0 },
    uGrassTint: { value: new THREE.Color(0x4b743f) },
    uDryGrassTint: { value: new THREE.Color(0x6d7c47) },
  };

  constructor(textures: ProceduralTexturePack, buildings: BuildingLot[]) {
    const segs = 220;
    const geom = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segs, segs);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position;
    const slopes = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = sampleTerrainHeight(x, z);
      pos.setY(i, y);
      slopes[i] = sampleTerrainSlope(x, z);
    }
    geom.setAttribute('aSlope', new THREE.BufferAttribute(slopes, 1));
    geom.computeVertexNormals();

    this.terrainMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.0,
      bumpMap: textures.terrainBump,
      bumpScale: 0.25,
    });

    this.terrainMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uShowContours = this.shaderUniforms.uShowContours;
      shader.uniforms.uSnowAmount = this.shaderUniforms.uSnowAmount;
      shader.uniforms.uGrassTint = this.shaderUniforms.uGrassTint;
      shader.uniforms.uDryGrassTint = this.shaderUniforms.uDryGrassTint;

      shader.vertexShader =
        `
        attribute float aSlope;
        varying float vSlope;
        varying vec3 vTerrainWorld;
        ` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          vSlope = aSlope;
          vTerrainWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
          `
        );

      shader.fragmentShader =
        `
        uniform float uShowContours;
        uniform float uSnowAmount;
        uniform vec3 uGrassTint;
        uniform vec3 uDryGrassTint;
        varying float vSlope;
        varying vec3 vTerrainWorld;

        float hashT(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.5);
          return fract(p.x * p.y);
        }
        float noiseT(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hashT(i), hashT(i + vec2(1.0, 0.0)), u.x),
            mix(hashT(i + vec2(0.0, 1.0)), hashT(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        ` +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `
          #include <color_fragment>
          float h = vTerrainWorld.y;
          // 岸辺の砂・泥
          vec3 sandCol = vec3(0.66, 0.59, 0.45);
          vec3 cliffCol = vec3(0.36, 0.35, 0.33);
          vec3 snowCol = vec3(0.89, 0.93, 0.97);

          float fbmPatch = noiseT(vTerrainWorld.xz * 0.018) * 0.55
                         + noiseT(vTerrainWorld.xz * 0.055) * 0.30
                         + noiseT(vTerrainWorld.xz * 0.16) * 0.15;
          vec3 grassCol = mix(uGrassTint, uDryGrassTint, smoothstep(0.25, 0.78, fbmPatch));

          float shoreMask = 1.0 - smoothstep(0.2, 2.6, h);
          vec3 baseAlbedo = mix(grassCol, sandCol, shoreMask);

          // 急斜面は岩肌
          float cliffMask = smoothstep(0.36, 0.72, vSlope);
          baseAlbedo = mix(baseAlbedo, cliffCol, cliffMask);

          // 季節・気候積雪（急斜面・水辺以下には積もらない）
          float snowAltMask = smoothstep(1.2, 12.0, h + uSnowAmount * 22.0);
          float snowSlopeMask = 1.0 - smoothstep(0.45, 0.85, vSlope);
          float snowFinal = clamp(uSnowAmount * snowAltMask * snowSlopeMask, 0.0, 0.96);
          baseAlbedo = mix(baseAlbedo, snowCol, snowFinal);

          // 等高線表示（2m副曲線 + 10m主曲線、fwidthで画面解像度アンチエイリアス）
          if (uShowContours > 0.5 && h > -0.3) {
            float fw = max(fwidth(h), 0.015);
            float minorDist = abs(fract(h / 2.0 - 0.5) - 0.5) * 2.0;
            float majorDist = abs(fract(h / 10.0 - 0.5) - 0.5) * 10.0;
            float minorLine = 1.0 - smoothstep(0.0, fw * 1.45, minorDist);
            float majorLine = 1.0 - smoothstep(0.0, fw * 2.35, majorDist);
            vec3 contourCol = vec3(0.08, 0.14, 0.16);
            baseAlbedo = mix(baseAlbedo, contourCol, minorLine * 0.36);
            baseAlbedo = mix(baseAlbedo, vec3(0.04, 0.09, 0.12), majorLine * 0.72);
          }

          diffuseColor.rgb *= baseAlbedo;
          `
        );
    };

    this.terrainMesh = new THREE.Mesh(geom, this.terrainMaterial);
    this.terrainMesh.receiveShadow = true;
    this.terrainMesh.name = 'terrain_ground';

    this.crownMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.0,
    });

    this.buildSurroundingForests();
    this.rebuildBuildings(buildings, textures);
  }

  /**
   * 3パーツ構成のプロシージャル樹木を丘陵・外周にInstancedMesh配置（自然な景観外周境界）
   */
  private buildSurroundingForests(): void {
    const positions: Array<{ x: number; y: number; z: number; scale: number; tint: number }> = [];
    let seed = 918273;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 420; i++) {
      const angle = rand() * Math.PI * 2;
      const dist = 165 + rand() * (WORLD_HALF - 210);
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const y = sampleTerrainHeight(x, z);
      const slope = sampleTerrainSlope(x, z);
      if (y < WATER_LEVEL + 2.2 || y > 46 || slope > 0.55) continue;
      positions.push({
        x,
        y,
        z,
        scale: 0.85 + rand() * 0.45,
        tint: 0.85 + rand() * 0.3,
      });
    }

    if (positions.length === 0) return;
    this.forestPositions = positions;

    const trunkGeom = new THREE.CylinderGeometry(0.32, 0.52, 4.2, 6);
    trunkGeom.translate(0, 2.1, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x564131, roughness: 0.92 });

    const lowerGeom = new THREE.ConeGeometry(2.8, 5.8, 7);
    lowerGeom.translate(0, 5.6, 0);

    const upperGeom = new THREE.ConeGeometry(2.0, 4.8, 7);
    upperGeom.translate(0, 8.8, 0);

    const count = positions.length;
    this.trunkInstanced = new THREE.InstancedMesh(trunkGeom, trunkMat, count);
    this.crownLowerInstanced = new THREE.InstancedMesh(lowerGeom, this.crownMaterial, count);
    this.crownUpperInstanced = new THREE.InstancedMesh(upperGeom, this.crownMaterial, count);

    this.trunkInstanced.castShadow = true;
    this.crownLowerInstanced.castShadow = true;
    this.crownUpperInstanced.castShadow = true;
    this.crownLowerInstanced.receiveShadow = true;
    this.crownUpperInstanced.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    positions.forEach((p, idx) => {
      dummy.position.set(p.x, p.y - 0.15, p.z);
      dummy.rotation.set(0, (idx * 1.37) % (Math.PI * 2), 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();

      this.trunkInstanced!.setMatrixAt(idx, dummy.matrix);
      this.crownLowerInstanced!.setMatrixAt(idx, dummy.matrix);
      this.crownUpperInstanced!.setMatrixAt(idx, dummy.matrix);

      color.setRGB(p.tint, p.tint, p.tint);
      this.crownLowerInstanced!.setColorAt(idx, color);
      this.crownUpperInstanced!.setColorAt(idx, color.clone().multiplyScalar(1.08));
    });

    this.trunkInstanced.computeBoundingSphere();
    this.crownLowerInstanced.computeBoundingSphere();
    this.crownUpperInstanced.computeBoundingSphere();

    this.forestGroup.add(this.trunkInstanced, this.crownLowerInstanced, this.crownUpperInstanced);
  }

  /**
   * テラフォーミング後の地形メッシュ・法線・傾斜・森林高度・初期建物のリアルタイム更新
   */
  public refreshHeights(buildings: BuildingLot[], textures: ProceduralTexturePack): void {
    const geom = this.terrainMesh.geometry;
    const pos = geom.attributes.position as THREE.BufferAttribute;
    const slopes = geom.attributes.aSlope as THREE.BufferAttribute;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, sampleTerrainHeight(x, z));
      slopes.setX(i, sampleTerrainSlope(x, z));
    }
    pos.needsUpdate = true;
    slopes.needsUpdate = true;
    geom.computeVertexNormals();
    geom.computeBoundingBox();
    geom.computeBoundingSphere();

    if (this.trunkInstanced && this.crownLowerInstanced && this.crownUpperInstanced) {
      const dummy = new THREE.Object3D();
      for (let idx = 0; idx < this.forestPositions.length; idx++) {
        const p = this.forestPositions[idx];
        const y = sampleTerrainHeight(p.x, p.z);
        dummy.position.set(p.x, y - 0.15, p.z);
        dummy.rotation.set(0, (idx * 1.37) % (Math.PI * 2), 0);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        this.trunkInstanced.setMatrixAt(idx, dummy.matrix);
        this.crownLowerInstanced.setMatrixAt(idx, dummy.matrix);
        this.crownUpperInstanced.setMatrixAt(idx, dummy.matrix);
      }
      this.trunkInstanced.instanceMatrix.needsUpdate = true;
      this.crownLowerInstanced.instanceMatrix.needsUpdate = true;
      this.crownUpperInstanced.instanceMatrix.needsUpdate = true;
    }

    this.rebuildBuildings(buildings, textures);
  }

  /**
   * 6パーツ構成のスナップ基準建物（Snap to sides of a building 検証用ランドマーク）
   */
  public rebuildBuildings(buildings: BuildingLot[], textures: ProceduralTexturePack): void {
    while (this.buildingsGroup.children.length > 0) {
      this.buildingsGroup.remove(this.buildingsGroup.children[0]);
    }
    this.buildingWindowMats = [];

    for (const b of buildings) {
      const grp = new THREE.Group();
      const baseH = sampleTerrainHeight(b.center.x, b.center.z);
      grp.position.set(b.center.x, baseH, b.center.z);
      grp.rotation.y = b.rotationY;

      const h = b.zoneType === 'service' ? 14 : 11;

      // 1. 基礎コンクリート台座
      const plinth = new THREE.Mesh(
        new THREE.BoxGeometry(b.width + 1.2, 1.4, b.depth + 1.2),
        new THREE.MeshStandardMaterial({ color: 0x737980, roughness: 0.85 })
      );
      plinth.position.y = 0.5;
      plinth.castShadow = true;
      plinth.receiveShadow = true;

      // 2. 主体躯体（ファサードテクスチャ＋夜間窓発光）
      const bodyMat = new THREE.MeshStandardMaterial({
        color: b.zoneType === 'service' ? 0xd9dee3 : 0xc6b8a6,
        map: textures.buildingFacadeMap,
        emissive: new THREE.Color(0xffd280),
        emissiveMap: textures.buildingFacadeMap,
        emissiveIntensity: 0.08,
        roughness: 0.55,
        metalness: 0.12,
      });
      this.buildingWindowMats.push(bodyMat);
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(b.width - 1.2, h, b.depth - 1.2),
        bodyMat
      );
      body.position.y = 1.2 + h * 0.5;
      body.castShadow = true;
      body.receiveShadow = true;

      // 3. 1階エントランス庇（キャノピー）
      const canopy = new THREE.Mesh(
        new THREE.BoxGeometry(b.width * 0.45, 0.45, 3.0),
        new THREE.MeshStandardMaterial({ color: 0x3b444f, roughness: 0.35, metalness: 0.65 })
      );
      canopy.position.set(0, 4.2, (b.depth - 1.2) * 0.5 + 1.2);
      canopy.castShadow = true;

      // 4. 屋根パラペット＋空調設備
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(b.width - 0.4, 1.0, b.depth - 0.4),
        new THREE.MeshStandardMaterial({ color: 0x4b525c, roughness: 0.78 })
      );
      roof.position.y = 1.2 + h + 0.5;
      roof.castShadow = true;

      const mechUnit = new THREE.Mesh(
        new THREE.BoxGeometry(b.width * 0.35, 2.2, b.depth * 0.35),
        new THREE.MeshStandardMaterial({ color: 0x616973, roughness: 0.45, metalness: 0.45 })
      );
      mechUnit.position.set(b.width * 0.15, 1.2 + h + 2.1, -b.depth * 0.1);
      mechUnit.castShadow = true;

      // 5. 接地コンタクトシャドウ
      const shadowDisc = new THREE.Mesh(
        new THREE.PlaneGeometry(b.width + 6, b.depth + 6),
        new THREE.MeshBasicMaterial({
          color: 0x090d12,
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
        })
      );
      shadowDisc.rotation.x = -Math.PI / 2;
      shadowDisc.position.y = 0.04;

      grp.add(shadowDisc, plinth, body, canopy, roof, mechUnit);
      this.buildingsGroup.add(grp);
    }
  }

  public setShowContours(show: boolean): void {
    this.shaderUniforms.uShowContours.value = show ? 1.0 : 0.0;
  }

  public updateSeasonAndNight(season: Season, climate: ClimateType, nightFactor: number): void {
    let snow = 0.0;
    if (season === 'winter') {
      snow = climate === 'polar' ? 1.0 : climate === 'continental' ? 0.92 : 0.65;
    } else if (season === 'spring') {
      snow = climate === 'polar' ? 0.35 : 0.0;
      this.shaderUniforms.uGrassTint.value.setHex(0x4a7b42);
      this.shaderUniforms.uDryGrassTint.value.setHex(0x69884c);
      this.crownMaterial.color.setHex(0x3a6b38);
    } else if (season === 'summer') {
      snow = climate === 'polar' ? 0.12 : 0.0;
      this.shaderUniforms.uGrassTint.value.setHex(0x446d34);
      this.shaderUniforms.uDryGrassTint.value.setHex(0x7c7f41);
      this.crownMaterial.color.setHex(0x2f5e2c);
    } else if (season === 'autumn') {
      snow = climate === 'polar' ? 0.45 : 0.05;
      this.shaderUniforms.uGrassTint.value.setHex(0x6a6b36);
      this.shaderUniforms.uDryGrassTint.value.setHex(0x8c6334);
      this.crownMaterial.color.setHex(0x9e5926);
    }

    if (season === 'winter') {
      this.shaderUniforms.uGrassTint.value.setHex(0x526152);
      this.shaderUniforms.uDryGrassTint.value.setHex(0x6a7267);
      this.crownMaterial.color.setHex(climate === 'polar' ? 0x7b8f8c : 0x3f5848);
    }

    this.shaderUniforms.uSnowAmount.value = snow;

    for (const mat of this.buildingWindowMats) {
      mat.emissiveIntensity = THREE.MathUtils.lerp(0.08, 1.35, nightFactor);
    }
  }

  public getTerrainSlopeAt(x: number, z: number): number {
    return sampleTerrainSlope(x, z);
  }

  public getTerrainNormalAt(x: number, z: number): { x: number; y: number; z: number } {
    return sampleTerrainNormal(x, z);
  }

  public dispose(): void {
    this.terrainMesh.geometry.dispose();
    this.terrainMaterial.dispose();
    this.crownMaterial.dispose();
  }
}
