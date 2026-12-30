// === [MODULE: Rendering] ===
// 法線波・泡・水流方向・カメラ距離減衰付き水面シェーダー

import * as THREE from 'three';
import { sampleTerrainHeight, WATER_LEVEL, waterFlowAt, WORLD_SIZE } from '../engine/terrain';

export class WaterSurface {
  public readonly mesh: THREE.Mesh;
  public readonly material: THREE.ShaderMaterial;

  constructor() {
    const segs = 160;
    const geom = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segs, segs);
    geom.rotateX(-Math.PI / 2);

    const posAttr = geom.attributes.position;
    const count = posAttr.count;
    const terrainDepths = new Float32Array(count);
    const flowDirs = new Float32Array(count * 2);

    for (let i = 0; i < count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const th = sampleTerrainHeight(x, z);
      terrainDepths[i] = WATER_LEVEL - th; // 正=水深、負=陸上
      const flow = waterFlowAt(x, z);
      flowDirs[i * 2] = flow.x;
      flowDirs[i * 2 + 1] = flow.z;
    }

    geom.setAttribute('aDepth', new THREE.BufferAttribute(terrainDepths, 1));
    geom.setAttribute('aFlow', new THREE.BufferAttribute(flowDirs, 2));

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3).normalize() },
        uSunColor: { value: new THREE.Color(0xfff5e0) },
        uSkyColor: { value: new THREE.Color(0x78b5e8) },
        uDeepColor: { value: new THREE.Color(0x0b2c3d) },
        uShallowColor: { value: new THREE.Color(0x1f6e7d) },
        uFogColor: { value: new THREE.Color(0xa6c4db) },
        uFogDensity: { value: 0.00075 },
      },
      vertexShader: /* glsl */ `
        attribute float aDepth;
        attribute vec2 aFlow;

        uniform float uTime;

        varying float vDepth;
        varying vec2 vFlow;
        varying vec3 vWorldPos;

        void main() {
          vDepth = aDepth;
          vFlow = aFlow;

          vec3 pos = position;
          // 浅瀬〜深場で滑らかな長周期うねり変位
          float depthMask = smoothstep(0.0, 2.5, aDepth);
          float phase1 = dot(pos.xz, aFlow) * 0.14 - uTime * 1.45;
          float phase2 = dot(pos.xz, vec2(-aFlow.y, aFlow.x)) * 0.19 + uTime * 1.05;
          pos.y += (sin(phase1) * 0.08 + cos(phase2) * 0.05) * depthMask;

          vec4 worldPos = modelMatrix * vec4(pos, 1.0);
          vWorldPos = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uSkyColor;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uFogColor;
        uniform float uFogDensity;

        varying float vDepth;
        varying vec2 vFlow;
        varying vec3 vWorldPos;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float fbmWater(vec2 p) {
          float s = 0.0;
          s += noise2(p) * 0.55;
          s += noise2(p * 2.13 + vec2(4.2, 1.7)) * 0.30;
          s += noise2(p * 4.41 - vec2(2.8, 5.1)) * 0.15;
          return s;
        }

        void main() {
          if (vDepth < -0.25) discard;

          vec2 flowDir = normalize(vFlow + vec2(1e-4));
          vec2 perpDir = vec2(-flowDir.y, flowDir.x);

          float distToCam = length(cameraPosition - vWorldPos);
          // カメラ距離に応じた高周波法線波の滑らかさ減衰（遠距離のモアレ・ギラつき防止）
          float detailAtten = 1.0 - smoothstep(90.0, 560.0, distToCam);

          // 2層水流スクロール法線
          vec2 uvA = vWorldPos.xz * 0.18 - flowDir * (uTime * 0.55);
          vec2 uvB = vWorldPos.xz * 0.31 - (flowDir * 0.7 + perpDir * 0.3) * (uTime * 0.38);

          float eps = 0.28;
          float h0 = fbmWater(uvA) * 0.6 + fbmWater(uvB) * 0.4;
          float hx = fbmWater(uvA + vec2(eps, 0.0)) * 0.6 + fbmWater(uvB + vec2(eps, 0.0)) * 0.4;
          float hz = fbmWater(uvA + vec2(0.0, eps)) * 0.6 + fbmWater(uvB + vec2(0.0, eps)) * 0.4;

          float waveStrength = mix(0.08, 0.72, detailAtten);
          vec3 N = normalize(vec3((h0 - hx) * waveStrength / eps, 1.0, (h0 - hz) * waveStrength / eps));

          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - max(0.0, dot(V, N)), 4.0);
          fresnel = clamp(0.05 + fresnel * 0.85, 0.0, 0.95);

          // 水深に応じた透過吸収カラー
          float depthFactor = smoothstep(0.0, 5.5, max(0.0, vDepth));
          vec3 waterBody = mix(uShallowColor, uDeepColor, depthFactor);

          // 太陽光スペキュラ & 空反射
          vec3 H = normalize(uSunDir + V);
          float specPow = mix(40.0, 140.0, detailAtten);
          float spec = pow(max(0.0, dot(N, H)), specPow) * (0.4 + 0.85 * max(0.0, uSunDir.y));
          vec3 skyReflect = mix(uSkyColor * 0.85, uSunColor, 0.15 * max(0.0, uSunDir.y));

          vec3 color = mix(waterBody, skyReflect, fresnel) + uSunColor * spec;

          // 岸辺の泡（アニメーションするセル状フォーム）
          float foamBand = 1.0 - smoothstep(0.0, 1.35, max(0.0, vDepth));
          float foamNoise = fbmWater(vWorldPos.xz * 0.45 - flowDir * uTime * 0.4);
          float rippleWave = sin(vDepth * 9.0 - uTime * 2.4 + foamNoise * 4.0) * 0.5 + 0.5;
          float foam = foamBand * smoothstep(0.32, 0.78, foamNoise * 0.7 + rippleWave * 0.45);
          foam *= smoothstep(-0.2, 0.12, vDepth);
          vec3 foamColor = mix(vec3(0.75, 0.84, 0.9), vec3(0.96, 0.98, 1.0), max(0.0, uSunDir.y));
          color = mix(color, foamColor, clamp(foam * 0.82, 0.0, 0.9));

          // 水平線指数フォグ
          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * distToCam * distToCam);
          color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

          float edgeAlpha = smoothstep(-0.18, 0.25, vDepth);
          float finalAlpha = clamp(mix(0.72, 0.96, depthFactor) * edgeAlpha + foam * 0.25, 0.0, 1.0);
          gl_FragColor = vec4(color, finalAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    this.mesh = new THREE.Mesh(geom, this.material);
    this.mesh.position.y = WATER_LEVEL;
    this.mesh.renderOrder = 2;
  }

  public update(
    elapsed: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    skyColor: THREE.Color,
    fogColor: THREE.Color,
    fogDensity: number
  ): void {
    this.material.uniforms.uTime.value = elapsed;
    this.material.uniforms.uSunDir.value.copy(sunDir);
    this.material.uniforms.uSunColor.value.copy(sunColor);
    this.material.uniforms.uSkyColor.value.copy(skyColor);
    this.material.uniforms.uFogColor.value.copy(fogColor);
    this.material.uniforms.uFogDensity.value = fogDensity;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
