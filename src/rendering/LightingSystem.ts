// === [MODULE: Rendering] ===
// 昼夜サイクル・季節・気候連動ライティング・Sky・RoomEnvironment・Bloom/AOポストプロセス

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { ClimateType, Season } from '../engine/types';

const ScreenAOContrastShader = {
  uniforms: {
    tDiffuse: { value: null },
    uAoStrength: { value: 0.16 },
    uResolution: { value: new THREE.Vector2(1440, 900) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uAoStrength;
    uniform vec2 uResolution;
    varying vec2 vUv;

    void main() {
      vec4 center = texture2D(tDiffuse, vUv);
      if (uAoStrength <= 0.001) {
        gl_FragColor = center;
        return;
      }
      vec2 texel = 1.5 / uResolution;
      float lC = dot(center.rgb, vec3(0.299, 0.587, 0.114));
      float lN = dot(texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb, vec3(0.299, 0.587, 0.114));
      float lS = dot(texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb, vec3(0.299, 0.587, 0.114));
      float lE = dot(texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
      float lW = dot(texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
      float localMean = (lN + lS + lE + lW) * 0.25;
      float crease = clamp((localMean - lC) * 4.5, 0.0, 1.0);
      float ao = 1.0 - crease * uAoStrength;
      gl_FragColor = vec4(center.rgb * ao, center.a);
    }
  `,
};

export class LightingSystem {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly sky: Sky;
  public readonly sunDirection = new THREE.Vector3(0.4, 0.7, 0.4).normalize();
  public readonly sunColor = new THREE.Color(0xfff3de);
  public readonly skyColor = new THREE.Color(0x7cb7e8);
  public readonly fogColor = new THREE.Color(0xaec8dc);
  public fogDensity = 0.00065;
  public nightFactor = 0;

  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private aoPass: ShaderPass | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private readonly isSoftwareGl: boolean;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    isSoftwareGl: boolean
  ) {
    this.isSoftwareGl = isSoftwareGl;

    // 1. Studio IBL (RoomEnvironment) - 全デバイスで設定
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = this.envRT.texture;
    scene.environmentIntensity = 0.55;
    pmrem.dispose();

    // 2. Sky Dome
    this.sky = new Sky();
    this.sky.scale.setScalar(8000);
    scene.add(this.sky);
    const skyUniforms = this.sky.material.uniforms;
    skyUniforms['turbidity'].value = 5.5;
    skyUniforms['rayleigh'].value = 1.8;
    skyUniforms['mieCoefficient'].value = 0.005;
    skyUniforms['mieDirectionalG'].value = 0.82;

    // 3. Key Light (Sun) + Tight Shadow Frustum
    this.sunLight = new THREE.DirectionalLight(0xfff3de, 2.3);
    this.sunLight.castShadow = !isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const d = 190;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 750;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.sunLight.shadow.radius = 2.5;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // 4. Cool Hemisphere Fill
    this.hemiLight = new THREE.HemisphereLight(0x8ec5f0, 0x3b4a3a, 0.75);
    scene.add(this.hemiLight);

    // 5. Horizon-matched Exponential Fog
    scene.fog = new THREE.FogExp2(this.fogColor.getHex(), this.fogDensity);

    // 6. Post-processing (GPU環境ではBloom + Crease AO + OutputPass)
    if (!isSoftwareGl) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.composer = new EffectComposer(renderer);
      this.composer.addPass(new RenderPass(scene, camera));

      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(w, h),
        0.28,
        0.45,
        0.86
      );
      this.bloomPass.enabled = true;
      this.composer.addPass(this.bloomPass);

      this.aoPass = new ShaderPass(ScreenAOContrastShader);
      this.aoPass.uniforms['uResolution'].value.set(w, h);
      this.aoPass.enabled = true;
      this.composer.addPass(this.aoPass);

      this.composer.addPass(new OutputPass());
    }
  }

  public setPostEffects(bloomEnabled: boolean, aoEnabled: boolean): void {
    if (this.bloomPass) this.bloomPass.enabled = bloomEnabled;
    if (this.aoPass) {
      this.aoPass.enabled = aoEnabled;
      this.aoPass.uniforms['uAoStrength'].value = aoEnabled ? 0.16 : 0.0;
    }
  }

  public resize(width: number, height: number): void {
    if (this.composer) {
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(width, height);
    }
    if (this.aoPass) {
      this.aoPass.uniforms['uResolution'].value.set(width, height);
    }
  }

  public update(
    scene: THREE.Scene,
    focusTarget: THREE.Vector3,
    timeOfDay: number,
    season: Season,
    climate: ClimateType
  ): void {
    // 太陽高度（気候・季節に応じて最大仰角を変化）
    const hourNorm = ((timeOfDay % 24) + 24) % 24;
    const dayAngle = ((hourNorm - 6) / 12) * Math.PI; // 6時=0, 12時=PI/2, 18時=PI

    let maxElevDeg = 60;
    if (season === 'winter') maxElevDeg -= 18;
    else if (season === 'summer') maxElevDeg += 10;
    if (climate === 'polar') maxElevDeg -= 18;
    else if (climate === 'continental') maxElevDeg -= 4;

    const elevRad = Math.sin(dayAngle) * THREE.MathUtils.degToRad(Math.max(16, maxElevDeg));
    const azimRad = THREE.MathUtils.degToRad(-125 + (hourNorm / 24) * 260);

    const cosE = Math.cos(elevRad);
    const sy = Math.sin(elevRad);
    const sx = cosE * Math.sin(azimRad);
    const sz = cosE * Math.cos(azimRad);

    // 夜間は月光方向を上に保つ
    const isDay = sy > -0.04;
    this.nightFactor = THREE.MathUtils.clamp(1 - (sy + 0.08) / 0.24, 0, 1);

    if (isDay) {
      this.sunDirection.set(sx, Math.max(0.03, sy), sz).normalize();
    } else {
      this.sunDirection.set(-sx * 0.6, 0.45, -sz * 0.6).normalize();
    }

    // Sky更新
    const skyUniforms = this.sky.material.uniforms;
    skyUniforms['sunPosition'].value.set(sx, sy, sz);
    skyUniforms['turbidity'].value = season === 'winter' ? 3.5 : season === 'autumn' ? 7.0 : 5.2;

    // 時刻別の太陽・空・霧カラー補間
    const golden = THREE.MathUtils.clamp(1 - Math.abs(sy) / 0.3, 0, 1) * (1 - this.nightFactor);

    const daySun = new THREE.Color(season === 'winter' ? 0xf2f7ff : 0xfff3de);
    const sunsetSun = new THREE.Color(0xff8e47);
    const moonSun = new THREE.Color(0x6d8cc4);

    this.sunColor.copy(daySun).lerp(sunsetSun, golden * 0.85).lerp(moonSun, this.nightFactor);
    this.sunLight.color.copy(this.sunColor);
    this.sunLight.intensity = isDay
      ? THREE.MathUtils.lerp(0.6, 2.5, Math.max(0, sy))
      : 0.48;

    this.sunLight.position.set(
      focusTarget.x + this.sunDirection.x * 260,
      focusTarget.y + this.sunDirection.y * 260,
      focusTarget.z + this.sunDirection.z * 260
    );
    this.sunLight.target.position.copy(focusTarget);
    this.sunLight.target.updateMatrixWorld();

    const daySky = new THREE.Color(season === 'winter' ? 0x9cb9d6 : 0x7ab8eb);
    const sunsetSky = new THREE.Color(0xd2896e);
    const nightSky = new THREE.Color(0x0d1729);
    this.skyColor.copy(daySky).lerp(sunsetSky, golden * 0.72).lerp(nightSky, this.nightFactor);

    const dayGround = new THREE.Color(season === 'winter' ? 0x8999a8 : 0x3b4d37);
    const nightGround = new THREE.Color(0x0d131a);
    this.hemiLight.color.copy(this.skyColor);
    this.hemiLight.groundColor.copy(dayGround).lerp(nightGround, this.nightFactor);
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.85, 0.36, this.nightFactor);

    // 霧色と密度
    const dayFog = new THREE.Color(season === 'winter' ? 0xc2d2e0 : 0xa7c5dc);
    const sunsetFog = new THREE.Color(0xc98a73);
    const nightFog = new THREE.Color(0x0d1522);
    this.fogColor.copy(dayFog).lerp(sunsetFog, golden * 0.78).lerp(nightFog, this.nightFactor);
    this.fogDensity = climate === 'polar' ? 0.00085 : 0.00062;
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.copy(this.fogColor);
      scene.fog.density = this.fogDensity;
    }

    scene.environmentIntensity = THREE.MathUtils.lerp(0.58, 0.22, this.nightFactor);

    if (this.bloomPass) {
      // 夜間は街灯ブルームを少し強調
      this.bloomPass.strength = THREE.MathUtils.lerp(0.24, 0.58, this.nightFactor);
    }
  }

  public render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.isSoftwareGl && this.composer) {
      this.composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  public dispose(): void {
    this.envRT?.dispose();
    this.composer?.dispose();
  }
}
