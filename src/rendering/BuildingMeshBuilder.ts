// === [MODULE: Rendering] ===
// プロシージャルPBR建物ビルダー（パララックス疑似内装窓シェーダー・NA/EU/Unthemed・Lv1〜5外観変化・特化産業エリア）

import * as THREE from 'three';
import { getRiverCenterZ, sampleTerrainHeight } from '../engine/terrain';
import {
  Season,
  SpecializedArea,
  ZonedBuilding,
  ZoneTheme,
} from '../engine/types';
import { ProceduralTexturePack } from './proceduralTextures';

export class BuildingMeshBuilder {
  public readonly group = new THREE.Group();

  private readonly windowParallaxMat: THREE.MeshStandardMaterial;
  private readonly sharedUniforms = {
    uNightFactor: { value: 0.0 },
  };
  private dynamicGeometries: THREE.BufferGeometry[] = [];
  private dynamicMaterials: THREE.Material[] = [];

  constructor(textures: ProceduralTexturePack) {
    // 疑似内装（パララックス視差表現）付きガラス窓PBRマテリアル
    this.windowParallaxMat = new THREE.MeshStandardMaterial({
      color: 0x3b536b,
      map: textures.buildingFacadeMap,
      roughness: 0.16,
      metalness: 0.68,
      envMapIntensity: 1.3,
    });

    this.windowParallaxMat.onBeforeCompile = (shader) => {
      shader.uniforms.uNightFactor = this.sharedUniforms.uNightFactor;

      shader.vertexShader =
        `
        varying vec3 vWorldPosP;
        varying vec3 vWorldNormalP;
        varying vec2 vParallaxUv;
        ` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          vec4 wp = modelMatrix * vec4(transformed, 1.0);
          vWorldPosP = wp.xyz;
          vWorldNormalP = normalize(mat3(modelMatrix) * normal);
          // ワールド座標から3m×3.2mの部屋グリッドUVを自動生成
          vec2 faceCoord = abs(vWorldNormalP.x) > 0.5 ? wp.zy : wp.xy;
          if (abs(vWorldNormalP.y) > 0.6) faceCoord = wp.xz;
          vParallaxUv = faceCoord / vec2(3.2, 3.0);
          `
        );

      shader.fragmentShader =
        `
        uniform float uNightFactor;
        varying vec3 vWorldPosP;
        varying vec3 vWorldNormalP;
        varying vec2 vParallaxUv;

        float roomHash(vec2 p) {
          p = fract(p * vec2(234.34, 435.345));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }
        ` +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `
          #include <emissivemap_fragment>
          // 側面窓のみにパララックス疑似内装を適用（屋根面は除外）
          if (abs(vWorldNormalP.y) < 0.55) {
            vec2 roomId = floor(vParallaxUv);
            vec2 cellUv = fract(vParallaxUv);
            // 窓枠（マリオン）とガラス内側のマスク
            float frameMask = step(0.12, cellUv.x) * step(cellUv.x, 0.88) *
                              step(0.16, cellUv.y) * step(cellUv.y, 0.86);

            vec3 viewDirW = normalize(cameraPosition - vWorldPosP);
            // 視線ベクトルを接平面へ射影して部屋の奥行き視差を算出
            vec3 tangentX = abs(vWorldNormalP.x) > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
            vec3 tangentY = vec3(0.0, 1.0, 0.0);
            float vn = max(0.22, abs(dot(viewDirW, vWorldNormalP)));
            vec2 interiorOffset = vec2(dot(viewDirW, tangentX), dot(viewDirW, tangentY)) / vn;
            vec2 backWallUv = clamp((cellUv - 0.5) - interiorOffset * 0.32 + 0.5, 0.0, 1.0);

            float rnd = roomHash(roomId);
            float litSeed = step(0.32, rnd);
            // 奥壁・天井・床の明暗グラデーション
            float roomDepthShade = mix(0.45, 1.0, backWallUv.y) * (0.72 + 0.28 * sin(backWallUv.x * 3.14159));
            vec3 interiorWarm = mix(vec3(1.0, 0.82, 0.52), vec3(0.75, 0.92, 1.0), step(0.78, rnd));
            vec3 dayInterior = vec3(0.16, 0.22, 0.28) * roomDepthShade;
            vec3 nightInterior = interiorWarm * roomDepthShade * (0.35 + 1.45 * litSeed);

            vec3 roomCol = mix(dayInterior, nightInterior, clamp(uNightFactor * 1.15 + 0.12, 0.0, 1.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, roomCol * 0.85 + diffuseColor.rgb * 0.25, frameMask);
            totalEmissiveRadiance += roomCol * frameMask * (0.12 + uNightFactor * 1.35 * litSeed);
          }
          `
        );
    };
  }

  public updateNightFactor(nightFactor: number): void {
    this.sharedUniforms.uNightFactor.value = nightFactor;
  }

  private trackMat(mat: THREE.Material): THREE.Material {
    this.dynamicMaterials.push(mat);
    return mat;
  }

  private trackGeom(geom: THREE.BufferGeometry): THREE.BufferGeometry {
    this.dynamicGeometries.push(geom);
    return geom;
  }

  public clear(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    for (const g of this.dynamicGeometries) g.dispose();
    for (const m of this.dynamicMaterials) m.dispose();
    this.dynamicGeometries = [];
    this.dynamicMaterials = [];
  }

  public syncBuildings(
    buildings: ZonedBuilding[],
    specializedAreas: SpecializedArea[],
    season: Season
  ): void {
    this.clear();

    const matCache = new Map<string, THREE.MeshStandardMaterial>();
    const getColorMat = (
      hex: number,
      roughness = 0.72,
      metalness = 0.08
    ): THREE.MeshStandardMaterial => {
      const key = `${hex}_${roughness}_${metalness}`;
      let m = matCache.get(key);
      if (!m) {
        m = new THREE.MeshStandardMaterial({ color: hex, roughness, metalness });
        this.trackMat(m);
        matCache.set(key, m);
      }
      return m;
    };

    const plinthMat = getColorMat(0x6d747d, 0.88, 0.02);
    const glassTrimMat = getColorMat(0x303842, 0.35, 0.72);
    const solarMat = getColorMat(0x1f3a5f, 0.22, 0.62);
    const foliageHex =
      season === 'autumn' ? 0xb45c27 : season === 'winter' ? 0x5c7065 : season === 'spring' ? 0x4f8a45 : 0x346b31;
    const yardGreenMat = getColorMat(season === 'winter' ? 0xbcc7cf : foliageHex, 0.9, 0.0);

    for (const b of buildings) {
      const grp = new THREE.Group();
      const baseH = sampleTerrainHeight(b.center.x, b.center.z);
      grp.position.set(b.center.x, baseH, b.center.z);
      grp.rotation.y = b.rotationY;
      grp.userData = { kind: 'zonedBuilding', id: b.id };

      const lotW = b.cols * 8 - 1.2;
      const lotD = b.rows * 8 - 1.2;
      const wallMat = getColorMat(b.wallColor, 0.74, 0.06);
      const roofMat = getColorMat(b.roofColor, 0.78, 0.12);
      const accentMat = getColorMat(
        b.theme === 'eu' ? 0xdad2c4 : 0x454e59,
        0.55,
        b.theme === 'na' ? 0.35 : 0.1
      );

      // 1. 基礎パッド（傾斜地でも浮かない土台）
      const plinth = new THREE.Mesh(
        this.trackGeom(new THREE.BoxGeometry(lotW + 0.6, 1.2, lotD + 0.6)),
        plinthMat
      );
      plinth.position.y = 0.4;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      grp.add(plinth);

      // 2. カテゴリ×テーマ×レベル(Lv1〜5、1レベルおきに明確な外観変化)ごとの複合建築
      const tier = b.level <= 2 ? 1 : b.level <= 4 ? 2 : 3; // Lv1-2 / Lv3-4 / Lv5 の明確な3形態＋Lv2/4ディテール

      if (b.zoneType === 'res_low' || b.zoneType === 'res_waterfront') {
        this.buildHouseParts(grp, b, tier, lotW, lotD, wallMat, roofMat, accentMat, yardGreenMat, glassTrimMat, solarMat);
      } else if (b.zoneType === 'res_row') {
        this.buildRowhouseParts(grp, b, tier, lotW, lotD, wallMat, roofMat, accentMat, glassTrimMat);
      } else if (
        b.zoneType === 'res_medium' ||
        b.zoneType === 'res_high' ||
        b.zoneType === 'res_low_rent' ||
        b.zoneType === 'res_mixed'
      ) {
        this.buildApartmentParts(grp, b, tier, lotW, lotD, wallMat, roofMat, accentMat, glassTrimMat, solarMat);
      } else if (b.category === 'commercial') {
        this.buildCommercialParts(grp, b, tier, lotW, lotD, wallMat, roofMat, accentMat, glassTrimMat, getColorMat);
      } else if (b.category === 'industrial' || b.category === 'specialized') {
        this.buildIndustrialParts(grp, b, tier, lotW, lotD, wallMat, roofMat, glassTrimMat, getColorMat);
      } else {
        this.buildOfficeParts(grp, b, tier, lotW, lotD, wallMat, roofMat, accentMat, glassTrimMat, solarMat);
      }

      this.group.add(grp);
    }

    // 特化産業エリアのプロップ群（牧草地・穀物畑・伐採場・採石/採掘クレーン）
    for (const area of specializedAreas) {
      this.buildSpecializedAreaMesh(area, getColorMat, yardGreenMat);
    }
  }

  private buildHouseParts(
    grp: THREE.Group,
    b: ZonedBuilding,
    tier: number,
    lotW: number,
    lotD: number,
    wallMat: THREE.Material,
    roofMat: THREE.Material,
    accentMat: THREE.Material,
    yardMat: THREE.Material,
    trimMat: THREE.Material,
    solarMat: THREE.Material
  ): void {
    const bw = Math.min(lotW * 0.72, 16);
    const bd = Math.min(lotD * 0.62, 14);
    const h = tier === 1 ? 4.8 : tier === 2 ? 7.6 : 9.4;

    // 庭芝生
    const yard = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(lotW - 0.5, 0.25, lotD - 0.5)), yardMat);
    yard.position.y = 1.05;
    yard.receiveShadow = true;
    grp.add(yard);

    // 主体躯体 + 窓帯
    const body = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(bw, h, bd)), wallMat);
    body.position.set(0, 1.1 + h * 0.5, -lotD * 0.08);
    body.castShadow = true;
    body.receiveShadow = true;
    grp.add(body);

    const winBox = new THREE.Mesh(
      this.trackGeom(new THREE.BoxGeometry(bw + 0.14, h * 0.72, bd + 0.14)),
      this.windowParallaxMat
    );
    winBox.position.set(0, 1.1 + h * 0.52, -lotD * 0.08);
    grp.add(winBox);

    // 屋根（EUは急勾配寄棟、NAは切妻＋軒）
    const roofH = b.theme === 'eu' ? 3.8 : 2.8;
    const roof = new THREE.Mesh(
      this.trackGeom(new THREE.ConeGeometry(Math.max(bw, bd) * 0.74, roofH, 4)),
      roofMat
    );
    roof.rotation.y = Math.PI * 0.25;
    roof.position.set(0, 1.1 + h + roofH * 0.5, -lotD * 0.08);
    roof.castShadow = true;
    grp.add(roof);

    // 玄関ポーチ / 水辺デッキ
    const porch = new THREE.Mesh(
      this.trackGeom(new THREE.BoxGeometry(bw * 0.55, 0.4, 2.8)),
      b.zoneType === 'res_waterfront' ? roofMat : accentMat
    );
    porch.position.set(0, 1.35, -lotD * 0.08 + bd * 0.5 + 1.3);
    grp.add(porch);

    // Lv2・Lv4以上の付加パーツ（ガレージ・サンルーム・煙突）
    if (b.level >= 2) {
      const garage = new THREE.Mesh(
        this.trackGeom(new THREE.BoxGeometry(bw * 0.46, 3.2, bd * 0.58)),
        accentMat
      );
      garage.position.set(bw * 0.55, 2.7, -lotD * 0.05);
      garage.castShadow = true;
      grp.add(garage);
    }

    if (tier >= 2) {
      // 2階建て以上：煙突＋テラス増築棟
      const chimney = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(0.9, 2.6, 0.9)), trimMat);
      chimney.position.set(-bw * 0.28, 1.1 + h + 1.8, -lotD * 0.1);
      grp.add(chimney);
    }

    if (tier === 3) {
      // Lv5豪邸：サンルーム＋屋根ソーラーパネル
      const solar = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(bw * 0.45, 0.18, bd * 0.35)), solarMat);
      solar.position.set(0, 1.1 + h + roofH * 0.65, -lotD * 0.08);
      solar.rotation.x = 0.32;
      grp.add(solar);
    }

    // 水辺ボーナス時は川側へ桟橋風の延長ステップ
    if (b.zoneType === 'res_waterfront' && Math.abs(b.center.z - getRiverCenterZ(b.center.x)) < 120) {
      const pier = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(3.2, 0.3, 4.5)), accentMat);
      pier.position.set(0, 1.2, -lotD * 0.5 - 1.5);
      grp.add(pier);
    }
  }

  private buildRowhouseParts(
    grp: THREE.Group,
    b: ZonedBuilding,
    tier: number,
    lotW: number,
    lotD: number,
    wallMat: THREE.Material,
    roofMat: THREE.Material,
    accentMat: THREE.Material,
    trimMat: THREE.Material
  ): void {
    const units = Math.max(2, b.cols);
    const unitW = lotW / units;
    const h = tier === 1 ? 8.5 : tier === 2 ? 12.2 : 15.8;
    const bd = Math.min(lotD * 0.72, 16);

    for (let u = 0; u < units; u++) {
      const ux = -lotW * 0.5 + (u + 0.5) * unitW;
      const uh = h + ((u + b.seed) % 2) * 1.1;
      const body = new THREE.Mesh(
        this.trackGeom(new THREE.BoxGeometry(unitW - 0.25, uh, bd)),
        u % 2 === 0 ? wallMat : accentMat
      );
      body.position.set(ux, 1.0 + uh * 0.5, 0);
      body.castShadow = true;
      body.receiveShadow = true;
      grp.add(body);

      const win = new THREE.Mesh(
        this.trackGeom(new THREE.BoxGeometry(unitW - 0.1, uh * 0.78, bd + 0.14)),
        this.windowParallaxMat
      );
      win.position.set(ux, 1.0 + uh * 0.52, 0);
      grp.add(win);

      // マンサード屋根(EU) vs フラットコーニス(NA)
      const cap = new THREE.Mesh(
        this.trackGeom(
          b.theme === 'eu'
            ? new THREE.ConeGeometry(unitW * 0.68, 2.8, 4)
            : new THREE.BoxGeometry(unitW, 0.7, bd + 0.4)
        ),
        b.theme === 'eu' ? roofMat : trimMat
      );
      if (b.theme === 'eu') cap.rotation.y = Math.PI * 0.25;
      cap.position.set(ux, 1.0 + uh + (b.theme === 'eu' ? 1.4 : 0.35), 0);
      cap.castShadow = true;
      grp.add(cap);
    }
  }

  private buildApartmentParts(
    grp: THREE.Group,
    b: ZonedBuilding,
    tier: number,
    lotW: number,
    lotD: number,
    wallMat: THREE.Material,
    roofMat: THREE.Material,
    accentMat: THREE.Material,
    trimMat: THREE.Material,
    solarMat: THREE.Material
  ): void {
    const isHigh = b.zoneType === 'res_high';
    const isLowRent = b.zoneType === 'res_low_rent';
    const isMixed = b.zoneType === 'res_mixed';

    const baseFloors = isHigh ? 5 : isLowRent ? 4 : 3;
    const h = (baseFloors + (b.level - 1) * (isHigh ? 3.2 : 1.6)) * 3.1;
    const bw = lotW * 0.84;
    const bd = lotD * 0.8;

    // 複合住宅は1階が商業店舗（ガラス張りのベースポディウム＋庇）
    const podiumH = isMixed ? 4.4 : 2.8;
    const podium = new THREE.Mesh(
      this.trackGeom(new THREE.BoxGeometry(bw + 0.8, podiumH, bd + 0.8)),
      isMixed ? this.windowParallaxMat : accentMat
    );
    podium.position.y = 1.0 + podiumH * 0.5;
    podium.castShadow = true;
    podium.receiveShadow = true;
    grp.add(podium);

    if (isMixed) {
      const awning = new THREE.Mesh(
        this.trackGeom(new THREE.BoxGeometry(bw + 1.4, 0.35, 2.2)),
        roofMat
      );
      awning.position.set(0, 1.0 + podiumH - 0.3, bd * 0.5 + 1.1);
      grp.add(awning);
    }

    // 主体タワー
    const towerH = Math.max(6, h - podiumH);
    const tower = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(bw, towerH, bd)), wallMat);
    tower.position.y = 1.0 + podiumH + towerH * 0.5;
    tower.castShadow = true;
    tower.receiveShadow = true;
    grp.add(tower);

    const winOverlay = new THREE.Mesh(
      this.trackGeom(new THREE.BoxGeometry(bw + 0.14, towerH * 0.9, bd + 0.14)),
      this.windowParallaxMat
    );
    winOverlay.position.y = 1.0 + podiumH + towerH * 0.5;
    grp.add(winOverlay);

    // Lv3〜4（Tier2）で張り出しバルコニー・セットバック上層階を追加
    if (tier >= 2) {
      const balconyCount = Math.min(4, b.level);
      for (let k = 0; k < balconyCount; k++) {
        const bal = new THREE.Mesh(
          this.trackGeom(new THREE.BoxGeometry(bw * 0.65, 0.32, 1.4)),
          trimMat
        );
        bal.position.set(0, 1.0 + podiumH + ((k + 1) / (balconyCount + 1)) * towerH, bd * 0.5 + 0.7);
        grp.add(bal);
      }
    }

    // Lv5（Tier3）でペントハウス冠＋屋上緑化/太陽光
    if (tier === 3) {
      const crownH = isHigh ? 6.5 : 3.8;
      const crown = new THREE.Mesh(
        this.trackGeom(new THREE.BoxGeometry(bw * 0.66, crownH, bd * 0.66)),
        accentMat
      );
      crown.position.y = 1.0 + podiumH + towerH + crownH * 0.5;
      crown.castShadow = true;
      grp.add(crown);

      const solar = new THREE.Mesh(
        this.trackGeom(new THREE.BoxGeometry(bw * 0.45, 0.25, bd * 0.4)),
        solarMat
      );
      solar.position.y = 1.0 + podiumH + towerH + crownH + 0.2;
      grp.add(solar);
    } else {
      const roof = new THREE.Mesh(
        this.trackGeom(new THREE.BoxGeometry(bw + 0.4, 0.8, bd + 0.4)),
        roofMat
      );
      roof.position.y = 1.0 + podiumH + towerH + 0.4;
      grp.add(roof);
    }
  }

  private buildCommercialParts(
    grp: THREE.Group,
    b: ZonedBuilding,
    tier: number,
    lotW: number,
    lotD: number,
    wallMat: THREE.Material,
    roofMat: THREE.Material,
    accentMat: THREE.Material,
    trimMat: THREE.Material,
    getColorMat: (hex: number, r?: number, m?: number) => THREE.MeshStandardMaterial
  ): void {
    const isHigh = b.zoneType === 'com_high';
    const h = (isHigh ? 14 : 6.5) + (b.level - 1) * (isHigh ? 5.5 : 2.2);
    const bw = lotW * 0.86;
    const bd = lotD * 0.84;

    // 1階大型ショーウィンドウ
    const shopFront = new THREE.Mesh(
      this.trackGeom(new THREE.BoxGeometry(bw, Math.min(5.2, h * 0.45), bd)),
      this.windowParallaxMat
    );
    shopFront.position.y = 1.0 + Math.min(5.2, h * 0.45) * 0.5;
    shopFront.castShadow = true;
    grp.add(shopFront);

    // 上層躯体
    const upper = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(bw * 0.94, h, bd * 0.92)), wallMat);
    upper.position.y = 1.0 + h * 0.5;
    upper.castShadow = true;
    upper.receiveShadow = true;
    grp.add(upper);

    // ネオン看板／店舗キャノピー
    const signMat = getColorMat(b.level >= 4 ? 0x38bdf8 : 0xf59e0b, 0.3, 0.2);
    const sign = new THREE.Mesh(
      this.trackGeom(new THREE.BoxGeometry(bw * 0.58, 1.3, 0.5)),
      signMat
    );
    sign.position.set(0, 1.0 + Math.min(5.4, h * 0.48), bd * 0.5 + 0.35);
    grp.add(sign);

    if (tier >= 2) {
      const cornice = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(bw, 0.9, bd)), trimMat);
      cornice.position.y = 1.0 + h + 0.45;
      grp.add(cornice);
    }
    if (tier === 3) {
      const atrium = new THREE.Mesh(
        this.trackGeom(new THREE.BoxGeometry(bw * 0.55, 3.6, bd * 0.55)),
        this.windowParallaxMat
      );
      atrium.position.y = 1.0 + h + 2.4;
      grp.add(atrium);
    } else {
      const hvac = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(bw * 0.3, 1.4, bd * 0.3)), roofMat);
      hvac.position.set(bw * 0.15, 1.0 + h + 1.0, -bd * 0.1);
      grp.add(hvac);
    }
  }

  private buildIndustrialParts(
    grp: THREE.Group,
    b: ZonedBuilding,
    tier: number,
    lotW: number,
    lotD: number,
    wallMat: THREE.Material,
    roofMat: THREE.Material,
    trimMat: THREE.Material,
    getColorMat: (hex: number, r?: number, m?: number) => THREE.MeshStandardMaterial
  ): void {
    const bw = lotW * 0.85;
    const bd = lotD * 0.8;
    const h = 6.2 + (b.level - 1) * 1.4;

    const hall = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(bw, h, bd)), wallMat);
    hall.position.y = 1.0 + h * 0.5;
    hall.castShadow = true;
    hall.receiveShadow = true;
    grp.add(hall);

    // ノコギリ屋根 / 工業切妻
    const sawCount = Math.max(2, b.cols);
    for (let s = 0; s < sawCount; s++) {
      const sx = -bw * 0.5 + ((s + 0.5) / sawCount) * bw;
      const saw = new THREE.Mesh(
        this.trackGeom(new THREE.CylinderGeometry(bw / sawCount * 0.55, bw / sawCount * 0.55, bd * 0.94, 3)),
        roofMat
      );
      saw.rotation.x = Math.PI * 0.5;
      saw.position.set(sx, 1.0 + h + 0.7, 0);
      saw.castShadow = true;
      grp.add(saw);
    }

    // 煙突＋貯蔵タンク（Tier 2・3で本数・高さ増）
    const stackCount = tier === 1 ? 1 : tier === 2 ? 2 : 3;
    const stackMat = getColorMat(0x475569, 0.55, 0.55);
    for (let k = 0; k < stackCount; k++) {
      const stackH = 7 + k * 2.2 + b.level * 0.8;
      const stack = new THREE.Mesh(
        this.trackGeom(new THREE.CylinderGeometry(0.65, 0.95, stackH, 10)),
        stackMat
      );
      stack.position.set(-bw * 0.3 + k * 2.8, 1.0 + h + stackH * 0.35, -bd * 0.25);
      stack.castShadow = true;
      grp.add(stack);
    }

    const silo = new THREE.Mesh(
      this.trackGeom(new THREE.CylinderGeometry(2.0, 2.0, h * 1.15, 12)),
      trimMat
    );
    silo.position.set(bw * 0.32, 1.0 + h * 0.58, bd * 0.22);
    silo.castShadow = true;
    grp.add(silo);
  }

  private buildOfficeParts(
    grp: THREE.Group,
    b: ZonedBuilding,
    tier: number,
    lotW: number,
    lotD: number,
    wallMat: THREE.Material,
    roofMat: THREE.Material,
    accentMat: THREE.Material,
    trimMat: THREE.Material,
    solarMat: THREE.Material
  ): void {
    const isHigh = b.zoneType === 'off_high';
    const h = (isHigh ? 22 : 10) + (b.level - 1) * (isHigh ? 8.5 : 3.4);
    const bw = lotW * 0.8;
    const bd = lotD * 0.8;

    const podium = new THREE.Mesh(
      this.trackGeom(new THREE.BoxGeometry(bw + 1.2, 4.5, bd + 1.2)),
      accentMat
    );
    podium.position.y = 3.2;
    podium.castShadow = true;
    grp.add(podium);

    // 全面ガラスカーテンウォール＋縦マリオン
    const tower = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(bw, h, bd)), this.windowParallaxMat);
    tower.position.y = 5.4 + h * 0.5;
    tower.castShadow = true;
    tower.receiveShadow = true;
    grp.add(tower);

    // コーナー構造柱（PBR金属コントラスト）
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const col = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(0.85, h + 0.5, 0.85)), wallMat);
        col.position.set(sx * bw * 0.49, 5.4 + h * 0.5, sz * bd * 0.49);
        grp.add(col);
      }
    }

    if (tier >= 2) {
      const upperStep = new THREE.Mesh(
        this.trackGeom(new THREE.BoxGeometry(bw * 0.72, h * 0.28, bd * 0.72)),
        this.windowParallaxMat
      );
      upperStep.position.y = 5.4 + h + h * 0.14;
      upperStep.castShadow = true;
      grp.add(upperStep);

      if (tier === 3) {
        const crown = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(bw * 0.45, 2.8, bd * 0.45)), solarMat);
        crown.position.y = 5.4 + h + h * 0.28 + 1.4;
        grp.add(crown);

        const spire = new THREE.Mesh(this.trackGeom(new THREE.CylinderGeometry(0.15, 0.35, 9, 8)), trimMat);
        spire.position.y = 5.4 + h + h * 0.28 + 7.2;
        grp.add(spire);
      }
    } else {
      const cap = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(bw + 0.3, 0.7, bd + 0.3)), roofMat);
      cap.position.y = 5.4 + h + 0.35;
      grp.add(cap);
    }
  }

  private buildSpecializedAreaMesh(
    area: SpecializedArea,
    getColorMat: (hex: number, r?: number, m?: number) => THREE.MeshStandardMaterial,
    yardMat: THREE.MeshStandardMaterial
  ): void {
    const grp = new THREE.Group();
    const baseY = sampleTerrainHeight(area.center.x, area.center.z);
    grp.position.set(area.center.x, baseY, area.center.z);
    grp.userData = { kind: 'specializedArea', id: area.id };

    const groundColor =
      area.subtype === 'spec_grain'
        ? 0xc9a84c
        : area.subtype === 'spec_vegetables'
        ? 0x628c3d
        : area.subtype === 'spec_livestock'
        ? 0x64874c
        : area.subtype === 'spec_forestry'
        ? 0x45633a
        : area.subtype === 'spec_stone'
        ? 0x7a7e85
        : area.subtype === 'spec_coal' || area.subtype === 'spec_oil'
        ? 0x3b4047
        : 0x5c6b7a;

    const disc = new THREE.Mesh(
      this.trackGeom(new THREE.CylinderGeometry(area.radius * 0.92, area.radius, 0.5, 28)),
      getColorMat(groundColor, 0.92, 0.02)
    );
    disc.position.y = 0.25;
    disc.receiveShadow = true;
    grp.add(disc);

    // 中心ハブ建物（納屋 / サイロ / 製材所 / クレーン）
    const hubMat = getColorMat(area.subtype === 'spec_livestock' || area.subtype === 'spec_grain' ? 0x993d2e : 0x5e6773, 0.72, 0.2);
    const hub = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(11, 6.2, 15)), hubMat);
    hub.position.y = 3.4;
    hub.castShadow = true;
    grp.add(hub);

    if (area.subtype === 'spec_grain' || area.subtype === 'spec_vegetables') {
      const siloMat = getColorMat(0xb8c0c7, 0.4, 0.65);
      for (const sx of [-9, -5.5]) {
        const silo = new THREE.Mesh(this.trackGeom(new THREE.CylinderGeometry(1.8, 1.8, 12, 12)), siloMat);
        silo.position.set(sx, 6.2, -5);
        silo.castShadow = true;
        grp.add(silo);
      }
    } else if (area.subtype === 'spec_forestry') {
      const logMat = getColorMat(0x785538, 0.9, 0.0);
      for (let i = 0; i < 6; i++) {
        const log = new THREE.Mesh(this.trackGeom(new THREE.CylinderGeometry(0.65, 0.65, 7, 8)), logMat);
        log.rotation.z = Math.PI * 0.5;
        log.position.set(10, 1.1 + (i % 2) * 1.1, -6 + Math.floor(i / 2) * 3);
        grp.add(log);
      }
    } else {
      // 採掘・石油デリック / クレーン塔
      const tower = new THREE.Mesh(
        this.trackGeom(new THREE.ConeGeometry(3.2, 16, 4)),
        getColorMat(0xc9822b, 0.45, 0.6)
      );
      tower.position.set(11, 8.2, 4);
      tower.castShadow = true;
      grp.add(tower);
    }

    // 外周境界リング
    const borderRing = new THREE.Mesh(
      this.trackGeom(new THREE.RingGeometry(area.radius * 0.96, area.radius, 36)),
      yardMat
    );
    borderRing.rotation.x = -Math.PI / 2;
    borderRing.position.y = 0.55;
    grp.add(borderRing);

    this.group.add(grp);
  }

  public dispose(): void {
    this.clear();
    this.windowParallaxMat.dispose();
  }
}
