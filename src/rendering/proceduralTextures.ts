// === [MODULE: Rendering] ===
// プロシージャルPBRテクスチャ生成（外部画像URL・404ゼロ設計）

import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  sidewalkMap: THREE.CanvasTexture;
  terrainBump: THREE.CanvasTexture;
  buildingFacadeMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

// 決定的擬似乱数
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createProceduralTexturePack(maxAnisotropy: number): ProceduralTexturePack {
  const rand = mulberry32(202602);

  // 1. アスファルトAlbedo & Bump
  const [asphCanvas, asphCtx] = makeCanvas(256);
  const [bumpCanvas, bumpCtx] = makeCanvas(256);
  asphCtx.fillStyle = '#363b42';
  asphCtx.fillRect(0, 0, 256, 256);
  bumpCtx.fillStyle = '#808080';
  bumpCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 6500; i++) {
    const x = Math.floor(rand() * 256);
    const y = Math.floor(rand() * 256);
    const s = 1 + Math.floor(rand() * 2);
    const v = 42 + Math.floor(rand() * 28);
    asphCtx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    asphCtx.fillRect(x, y, s, s);

    const bv = 95 + Math.floor(rand() * 65);
    bumpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bumpCtx.fillRect(x, y, s, s);
  }
  // 微妙なタイヤ摩耗跡（U方向）
  const wearGrad = asphCtx.createLinearGradient(0, 0, 256, 0);
  wearGrad.addColorStop(0, 'rgba(20,24,28,0.12)');
  wearGrad.addColorStop(0.25, 'rgba(15,18,22,0.22)');
  wearGrad.addColorStop(0.5, 'rgba(40,45,52,0.05)');
  wearGrad.addColorStop(0.75, 'rgba(15,18,22,0.22)');
  wearGrad.addColorStop(1, 'rgba(20,24,28,0.12)');
  asphCtx.fillStyle = wearGrad;
  asphCtx.fillRect(0, 0, 256, 256);

  const asphaltMap = new THREE.CanvasTexture(asphCanvas);
  asphaltMap.colorSpace = THREE.SRGBColorSpace;
  asphaltMap.wrapS = asphaltMap.wrapT = THREE.RepeatWrapping;
  asphaltMap.anisotropy = maxAnisotropy;

  const asphaltBump = new THREE.CanvasTexture(bumpCanvas);
  asphaltBump.wrapS = asphaltBump.wrapT = THREE.RepeatWrapping;
  asphaltBump.anisotropy = maxAnisotropy;

  // 2. コンクリート歩道タイル
  const [swCanvas, swCtx] = makeCanvas(256);
  swCtx.fillStyle = '#9aa1a8';
  swCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const x = Math.floor(rand() * 256);
    const y = Math.floor(rand() * 256);
    const v = 142 + Math.floor(rand() * 24);
    swCtx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    swCtx.fillRect(x, y, 2, 2);
  }
  swCtx.strokeStyle = 'rgba(70, 76, 84, 0.45)';
  swCtx.lineWidth = 2;
  for (let g = 0; g <= 256; g += 64) {
    swCtx.beginPath();
    swCtx.moveTo(g, 0);
    swCtx.lineTo(g, 256);
    swCtx.stroke();
    swCtx.beginPath();
    swCtx.moveTo(0, g);
    swCtx.lineTo(256, g);
    swCtx.stroke();
  }
  const sidewalkMap = new THREE.CanvasTexture(swCanvas);
  sidewalkMap.colorSpace = THREE.SRGBColorSpace;
  sidewalkMap.wrapS = sidewalkMap.wrapT = THREE.RepeatWrapping;
  sidewalkMap.anisotropy = maxAnisotropy;

  // 3. 地形微細バンプマップ
  const [tbCanvas, tbCtx] = makeCanvas(256);
  tbCtx.fillStyle = '#808080';
  tbCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 7000; i++) {
    const x = Math.floor(rand() * 256);
    const y = Math.floor(rand() * 256);
    const v = 80 + Math.floor(rand() * 96);
    tbCtx.fillStyle = `rgb(${v},${v},${v})`;
    tbCtx.fillRect(x, y, 2, 2);
  }
  const terrainBump = new THREE.CanvasTexture(tbCanvas);
  terrainBump.wrapS = terrainBump.wrapT = THREE.RepeatWrapping;
  terrainBump.repeat.set(90, 90);
  terrainBump.anisotropy = maxAnisotropy;

  // 4. 建物ファサード（窓パララックス風）テクスチャ
  const [bfCanvas, bfCtx] = makeCanvas(256);
  bfCtx.fillStyle = '#cdd3da';
  bfCtx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const x = col * 32 + 4;
      const y = row * 32 + 5;
      const grad = bfCtx.createLinearGradient(x, y, x, y + 20);
      grad.addColorStop(0, '#2c4159');
      grad.addColorStop(0.55, '#1d2d3e');
      grad.addColorStop(1, '#3b5169');
      bfCtx.fillStyle = grad;
      bfCtx.fillRect(x, y, 24, 20);
      // 窓枠
      bfCtx.strokeStyle = '#6b7785';
      bfCtx.lineWidth = 1.5;
      bfCtx.strokeRect(x, y, 24, 20);
    }
  }
  const buildingFacadeMap = new THREE.CanvasTexture(bfCanvas);
  buildingFacadeMap.colorSpace = THREE.SRGBColorSpace;
  buildingFacadeMap.wrapS = buildingFacadeMap.wrapT = THREE.RepeatWrapping;
  buildingFacadeMap.anisotropy = maxAnisotropy;

  return {
    asphaltMap,
    asphaltBump,
    sidewalkMap,
    terrainBump,
    buildingFacadeMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltBump.dispose();
      sidewalkMap.dispose();
      terrainBump.dispose();
      buildingFacadeMap.dispose();
    },
  };
}
