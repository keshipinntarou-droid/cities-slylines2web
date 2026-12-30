// === [MODULE: UI & Overlay] ===
// 単一HTMLファイル出力ユーティリティ（Phase 1〜5 完全版：5層モジュール分離＋3ゾーンガラスHUD＋全33層インフォビュー＋風向/水流排他＋災害/気候/Photo Mode＋CDNフォールバック＋エラー表示）

import { INFOVIEWS_33 } from '../engine/infoviews';
import { CitySaveData } from '../engine/types';

export function generateStandaloneSingleHtml(saveData: CitySaveData): string {
  const embeddedState = JSON.stringify(saveData).replace(/</g, '\\u003c');
  const embeddedInfoviews = JSON.stringify(
    INFOVIEWS_33.map((v) => ({ id: v.id, labelJa: v.labelJa, visualMode: v.visualMode }))
  ).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Cities: Skylines II Web — 単一HTML完全版 (Phase 1〜5)</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; overflow: hidden; background: #0e1319; color: #e6edf3; font-family: system-ui, -apple-system, sans-serif; }
    #viewport { position: fixed; inset: 0; transition: filter 0.2s ease; }
    #vignette { position: fixed; inset: 0; pointer-events: none; z-index: 4; background: radial-gradient(circle, rgba(0,0,0,0) 52%, rgba(0,0,0,0) 100%); }
    .cs2-panel {
      position: fixed;
      background: rgba(20, 27, 36, 0.85);
      backdrop-filter: blur(12px);
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 10px;
      padding: 10px 12px;
      font-size: 12px;
      z-index: 10;
    }
    #topbar { top: 12px; left: 12px; right: 12px; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
    #rci { display: inline-flex; align-items: flex-end; gap: 2px; height: 22px; padding: 2px 5px; background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.1); border-radius: 6px; vertical-align: middle; }
    .rci-bar { width: 6px; border-radius: 2px; }
    #leftbar { top: 64px; left: 12px; width: 252px; max-height: calc(100vh - 140px); overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
    #rightbar { top: 64px; right: 12px; width: 264px; max-height: calc(100vh - 140px); overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
    #bottombar { bottom: 12px; left: 50%; transform: translateX(-50%); display: flex; gap: 8px; flex-wrap: wrap; align-items: center; max-width: 96vw; }
    .btn-row { display: flex; gap: 4px; flex-wrap: wrap; }
    button, select { background: rgba(255,255,255,0.08); color: #e6edf3; border: 1px solid rgba(255,255,255,0.14); border-radius: 6px; padding: 5px 8px; cursor: pointer; font-size: 11px; }
    button.active { background: #0284c7; border-color: #38bdf8; color: #fff; font-weight: 600; }
    button.warn { background: rgba(217,119,6,0.75); border-color: #fbbf24; color: #fff; }
    button.danger { background: rgba(220,38,38,0.75); border-color: #f87171; color: #fff; }
    .card { background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); border-radius: 6px; padding: 6px 8px; font-size: 11px; line-height: 1.45; }
    .muted { color: #94a3b8; font-size: 10px; }
    label { display: flex; justify-content: space-between; font-size: 10px; color: #cbd5e1; margin-top: 4px; }
    input[type="range"] { width: 100%; accent-color: #38bdf8; }
    #error-overlay { display: none; position: fixed; inset: 0; background: rgba(14,19,25,0.96); z-index: 99; align-items: center; justify-content: center; padding: 24px; }
    #error-box { max-width: 520px; background: rgba(20,27,36,0.95); border: 1px solid rgba(239,68,68,0.45); border-radius: 12px; padding: 24px; line-height: 1.6; }
  </style>
</head>
<body>
  <div id="viewport"></div>
  <div id="vignette"></div>

  <div id="topbar" class="cs2-panel">
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
      <strong>Cities: Skylines II Web (Phase 1〜5)</strong>
      <span id="stats">資金: ₡${saveData.treasury.toLocaleString()}</span>
      <span id="rci" title="RCI需要: 住低/住中/住高(緑)・商(青)・工(橙)・オフィス(紫)">
        <span class="rci-bar" style="height:68%;background:#4ade80;"></span>
        <span class="rci-bar" style="height:52%;background:#22c55e;"></span>
        <span class="rci-bar" style="height:36%;background:#86efac;"></span>
        <span class="rci-bar" style="height:58%;background:#38bdf8;"></span>
        <span class="rci-bar" style="height:62%;background:#f59e0b;"></span>
        <span class="rci-bar" style="height:44%;background:#a855f7;"></span>
      </span>
      <span id="date-label" class="muted">${saveData.phase5 ? `${saveData.phase5.simYear}/${String(saveData.phase5.simMonth).padStart(2, '0')}/${String(saveData.phase5.simDay).padStart(2, '0')}` : '2026/04/01'}</span>
    </div>
    <div class="btn-row">
      <button id="btn-contours">等高線</button>
      <button id="btn-reset">視点リセット</button>
      <button id="btn-hide-hud">HUD非表示</button>
    </div>
  </div>

  <div id="leftbar" class="cs2-panel">
    <strong>インフォビュー（全33層）</strong>
    <select id="infoview-select" aria-label="インフォビュー選択">
      <option value="none">通常表示（解除）</option>
    </select>
    <div class="btn-row">
      <button id="btn-wind">風向矢印</button>
      <button id="btn-water">水流矢印</button>
    </div>
    <div id="arrow-status" class="muted">風向/水流: ともにOFF（排他制御）</div>

    <strong style="margin-top:6px;">気候・自然災害</strong>
    <div class="btn-row">
      <button id="btn-southern">南半球反転</button>
      <button id="btn-overcast">曇天(-25%太陽光)</button>
    </div>
    <div id="weather-status" class="muted">太陽光 100% · 平常天候</div>
    <div class="btn-row">
      <button id="btn-fire" class="warn">森林火災</button>
      <button id="btn-hail">雹嵐</button>
      <button id="btn-tornado" class="danger">竜巻</button>
    </div>

    <strong style="margin-top:6px;">Photo Mode</strong>
    <label><span>彩度</span><span id="lbl-sat">1.0</span></label>
    <input id="rng-sat" type="range" min="0.5" max="1.6" step="0.05" value="1.0" />
    <label><span>コントラスト</span><span id="lbl-con">1.0</span></label>
    <input id="rng-con" type="range" min="0.7" max="1.4" step="0.05" value="1.0" />
    <label><span>周辺減光</span><span id="lbl-vig">0.0</span></label>
    <input id="rng-vig" type="range" min="0" max="0.8" step="0.05" value="0.0" />
  </div>

  <div id="rightbar" class="cs2-panel">
    <strong>Chirper / Event Journal</strong>
    <div id="chirper-list"></div>
    <strong style="margin-top:4px;">Event Journal</strong>
    <div id="journal-list"></div>
  </div>

  <div id="bottombar" class="cs2-panel">
    <span id="hint">WASD/矢印: 移動 · Q/E: 回転 · ホイール: ズーム · 左クリック2回: 2車線道路建設</span>
    <span id="warning-pill" class="muted">警告なし</span>
  </div>

  <div id="error-overlay">
    <div id="error-box">
      <h2 style="color:#f87171;margin-bottom:8px;">3Dエンジン起動エラー</h2>
      <p id="error-msg"></p>
    </div>
  </div>

  <script type="module">
    const INITIAL_CITY = ${embeddedState};
    const INFOVIEWS_33 = ${embeddedInfoviews};

    // === [MODULE: Progression] ===
    const ROAD_SPECS = {
      local_2lane: { width: 16, speed: 40, oneWay: false },
      collector_4lane: { width: 24, speed: 50, oneWay: false },
      arterial_6lane: { width: 32, speed: 55, oneWay: false },
      highway_1way_2lane: { width: 14, speed: 120, oneWay: true }
    };

    // === [MODULE: Network Geometry] ===
    function evalCubic(p0, p1, p2, p3, t) {
      const u = 1 - t;
      return {
        x: u*u*u*p0.x + 3*u*u*t*p1.x + 3*u*t*t*p2.x + t*t*t*p3.x,
        y: u*u*u*p0.y + 3*u*u*t*p1.y + 3*u*t*t*p2.y + t*t*t*p3.y,
        z: u*u*u*p0.z + 3*u*u*t*p1.z + 3*u*t*t*p2.z + t*t*t*p3.z,
      };
    }

    // === [MODULE: Simulation] ===
    const DELTA_RES = 201;
    const DELTA_STEP = 1600 / (DELTA_RES - 1);
    const deltaMap = new Map((INITIAL_CITY.phase3 && INITIAL_CITY.phase3.heightDeltas) || []);
    function sampleTerrain(x, z) {
      const riverZ = 145 + Math.sin(x * 0.0065) * 68 + Math.cos(x * 0.0031) * 24;
      const d = Math.abs(z - riverZ);
      let h = 8.4 + Math.sin(x * 0.01) * Math.cos(z * 0.01) * 3.0;
      if (d < 55) {
        const t = Math.min(1, d / 48);
        const s = t * t * (3 - 2 * t);
        h = -6.5 + (h + 6.5) * s;
      }
      const ix = Math.max(0, Math.min(DELTA_RES - 1, Math.round((x + 800) / DELTA_STEP)));
      const iz = Math.max(0, Math.min(DELTA_RES - 1, Math.round((z + 800) / DELTA_STEP)));
      return h + (deltaMap.get(iz * DELTA_RES + ix) || 0);
    }

    const journal = (INITIAL_CITY.phase5 && INITIAL_CITY.phase5.eventJournal) ? [...INITIAL_CITY.phase5.eventJournal] : [
      { titleJa: '都市データ読込完了', detailJa: 'Phase 1〜5 スタンドアロン起動', dateLabel: '2026/04/01' }
    ];
    const chirper = (INITIAL_CITY.phase5 && INITIAL_CITY.phase5.chirper) ? [...INITIAL_CITY.phase5.chirper] : [
      { author: '市民レポーター', handle: '@city_live', textJa: '新しい都市計画がスタートしました！', dateLabel: '2026/04/01' }
    ];
    let showWind = false;
    let showWater = false;
    let southern = Boolean(INITIAL_CITY.phase5 && INITIAL_CITY.phase5.southernHemisphere);
    let overcast = false;

    function renderFeeds() {
      const cl = document.getElementById('chirper-list');
      const jl = document.getElementById('journal-list');
      cl.innerHTML = chirper.slice(0, 5).map(c =>
        '<div class="card"><strong>' + c.author + '</strong> <span class="muted">' + c.handle + '</span><div>' + c.textJa + '</div></div>'
      ).join('');
      jl.innerHTML = journal.slice(0, 6).map(j =>
        '<div class="card"><strong>' + j.titleJa + '</strong> <span class="muted">' + j.dateLabel + '</span><div>' + j.detailJa + '</div></div>'
      ).join('');
    }
    renderFeeds();

    const sel = document.getElementById('infoview-select');
    for (const v of INFOVIEWS_33) {
      const opt = document.createElement('option');
      opt.value = v.id;
      opt.textContent = v.labelJa;
      sel.appendChild(opt);
    }

    // === [MODULE: Rendering] ===
    async function loadThreeWithFallback() {
      const cdns = [
        'https://esm.sh/three@0.170.0',
        'https://cdn.jsdelivr.net/npm/three@0.170.0/+esm',
        'https://unpkg.com/three@0.170.0/build/three.module.js'
      ];
      let lastErr = null;
      for (const url of cdns) {
        try { return await import(url); } catch (err) { lastErr = err; }
      }
      throw lastErr || new Error('Three.js CDNの読み込みに失敗しました。');
    }

    // === [MODULE: UI & Overlay] ===
    function showError(msg) {
      document.getElementById('error-msg').textContent = msg;
      document.getElementById('error-overlay').style.display = 'flex';
    }

    (async function boot() {
      try {
        const THREE = await loadThreeWithFallback();
        const container = document.getElementById('viewport');
        const renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setSize(window.innerWidth, window.innerHeight);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        container.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x88b4d8);
        scene.fog = new THREE.FogExp2(0x88b4d8, 0.0007);

        const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 1, 2400);
        const target = new THREE.Vector3(0, 8, 0);
        let yaw = 0.4, pitch = 0.65, dist = 160;

        scene.add(new THREE.HemisphereLight(0x9bd0ff, 0x3b4d37, 0.85));
        const sun = new THREE.DirectionalLight(0xfff2d6, 2.0);
        sun.position.set(120, 180, 90);
        scene.add(sun);

        const tGeom = new THREE.PlaneGeometry(1200, 1200, 120, 120);
        tGeom.rotateX(-Math.PI / 2);
        const pos = tGeom.attributes.position;
        for (let i = 0; i < pos.count; i++) pos.setY(i, sampleTerrain(pos.getX(i), pos.getZ(i)));
        tGeom.computeVertexNormals();
        const tMat = new THREE.MeshStandardMaterial({ color: 0x4d7741, roughness: 0.9 });
        const terrain = new THREE.Mesh(tGeom, tMat);
        scene.add(terrain);

        const water = new THREE.Mesh(
          new THREE.PlaneGeometry(1200, 1200).rotateX(-Math.PI / 2),
          new THREE.MeshStandardMaterial({ color: 0x16536b, roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.88 })
        );
        scene.add(water);

        const roadGroup = new THREE.Group();
        const overlayGroup = new THREE.Group();
        const arrowGroup = new THREE.Group();
        const disasterGroup = new THREE.Group();
        scene.add(roadGroup, overlayGroup, arrowGroup, disasterGroup);

        function rebuildArrows() {
          while (arrowGroup.children.length) arrowGroup.remove(arrowGroup.children[0]);
          if (showWind) {
            const dir = new THREE.Vector3(0.85, 0, 0.52).normalize();
            for (let x = -240; x <= 240; x += 120) {
              for (let z = -180; z <= 180; z += 120) {
                arrowGroup.add(new THREE.ArrowHelper(dir, new THREE.Vector3(x, sampleTerrain(x, z) + 18, z), 38, 0xf8fafc, 8, 5));
              }
            }
          } else if (showWater) {
            for (let x = -300; x <= 300; x += 100) {
              const rz = 145 + Math.sin(x * 0.0065) * 68 + Math.cos(x * 0.0031) * 24;
              arrowGroup.add(new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(x, 3, rz), 34, 0x38bdf8, 8, 5));
            }
          }
          document.getElementById('btn-wind').classList.toggle('active', showWind);
          document.getElementById('btn-water').classList.toggle('active', showWater);
          document.getElementById('arrow-status').textContent = showWind
            ? '風向矢印 ON（水流矢印 OFF）'
            : showWater
            ? '水流矢印 ON（風向矢印 OFF）'
            : '風向/水流: ともにOFF（排他制御）';
        }

        function rebuildInfoviewOverlay(id) {
          while (overlayGroup.children.length) overlayGroup.remove(overlayGroup.children[0]);
          if (id === 'none') return;
          const isConc = id.includes('pollution') || id === 'land_value' || id === 'population_density' || id === 'fertile_land' || id === 'forestry' || id === 'ore_oil' || id === 'natural_resources';
          const geom = new THREE.PlaneGeometry(54, 54).rotateX(-Math.PI / 2);
          for (let x = -270; x <= 270; x += 60) {
            for (let z = -270; z <= 270; z += 60) {
              const v = Math.max(0, Math.min(1, 0.5 + Math.sin(x * 0.013 + id.length) * Math.cos(z * 0.013) * 0.45));
              const col = isConc
                ? new THREE.Color().setHSL(0.62 - v * 0.62, 0.85, 0.5)
                : new THREE.Color().setHSL(v * 0.34, 0.8, 0.45);
              const m = new THREE.Mesh(geom, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.34, depthWrite: false }));
              m.position.set(x, Math.max(1, sampleTerrain(x, z)) + 1.2, z);
              overlayGroup.add(m);
            }
          }
        }

        function spawnDisaster(label, colorHex) {
          while (disasterGroup.children.length) disasterGroup.remove(disasterGroup.children[0]);
          const mesh = new THREE.Mesh(
            new THREE.ConeGeometry(18, 64, 14),
            new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.65 })
          );
          mesh.position.set(0, sampleTerrain(0, 0) + 32, 0);
          disasterGroup.add(mesh);
          journal.unshift({ titleJa: '災害発生: ' + label, detailJa: '防災対策・復旧処理を実行中', dateLabel: document.getElementById('date-label').textContent });
          chirper.unshift({ author: '防災センター', handle: '@emergency_alert', textJa: label + ' 警報が発令されました。', dateLabel: document.getElementById('date-label').textContent });
          document.getElementById('warning-pill').textContent = '⚠ 災害警報: ' + label;
          renderFeeds();
        }

        function rebuildRoads() {
          while (roadGroup.children.length) roadGroup.remove(roadGroup.children[0]);
          const mat = new THREE.MeshStandardMaterial({ color: 0x363b42, roughness: 0.82 });
          for (const seg of INITIAL_CITY.segments) {
            const spec = ROAD_SPECS[seg.typeId] || ROAD_SPECS.local_2lane;
            const pts = [];
            for (let i = 0; i <= 16; i++) pts.push(evalCubic(seg.p0, seg.p1, seg.p2, seg.p3, i / 16));
            for (let i = 0; i < pts.length - 1; i++) {
              const a = pts[i], b = pts[i + 1];
              const len = Math.hypot(b.x - a.x, b.z - a.z);
              const m = new THREE.Mesh(new THREE.BoxGeometry(spec.width, 0.35, len + 0.5), mat);
              m.position.set((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.18, (a.z + b.z) / 2);
              m.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
              roadGroup.add(m);
            }
          }
          const p3Blds = (INITIAL_CITY.phase3 && INITIAL_CITY.phase3.zonedBuildings) ? INITIAL_CITY.phase3.zonedBuildings.length : 0;
          document.getElementById('stats').textContent = '資金: ₡' + INITIAL_CITY.treasury.toLocaleString() + ' · 道路: ' + INITIAL_CITY.segments.length + ' · 建物: ' + p3Blds;
        }
        rebuildRoads();

        // Phase 3 建物描画
        const p3 = INITIAL_CITY.phase3;
        if (p3) {
          for (const b of (p3.zonedBuildings || [])) {
            const w = Math.max(4.5, b.cols * 8 - 1.6), d = Math.max(4.5, b.rows * 8 - 1.6);
            const h = (b.category === 'office' || b.zoneType === 'res_high' ? 4 + b.level * 3 : 1 + b.level) * 3.4;
            const bm = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: b.wallColor || 0xd6cbb8, roughness: 0.65 }));
            bm.position.set(b.center.x, b.baseY + h * 0.5, b.center.z);
            bm.rotation.y = b.rotationY;
            scene.add(bm);
          }
        }
        // Phase 5 ランドマーク描画
        if (INITIAL_CITY.phase5 && Array.isArray(INITIAL_CITY.phase5.landmarks)) {
          for (const lm of INITIAL_CITY.phase5.landmarks) {
            const m = new THREE.Mesh(
              lm.kind === 'park' ? new THREE.CylinderGeometry(14, 14, 1.2, 20) : new THREE.CylinderGeometry(4, 7, 46, 12),
              new THREE.MeshStandardMaterial({ color: lm.kind === 'park' ? 0x3f8a3d : 0x38bdf8, roughness: 0.4 })
            );
            m.position.set(lm.center.x, sampleTerrain(lm.center.x, lm.center.z) + (lm.kind === 'park' ? 0.6 : 23), lm.center.z);
            scene.add(m);
          }
        }

        // UIイベント
        sel.onchange = (e) => {
          const id = e.target.value;
          if (id === 'air_pollution' || id === 'wind') { showWind = true; showWater = false; }
          else if (id === 'water_pollution' || id === 'sewage' || id === 'water_flow') { showWind = false; showWater = true; }
          else { showWind = false; showWater = false; }
          rebuildInfoviewOverlay(id);
          rebuildArrows();
        };
        document.getElementById('btn-wind').onclick = () => { showWind = !showWind; if (showWind) showWater = false; rebuildArrows(); };
        document.getElementById('btn-water').onclick = () => { showWater = !showWater; if (showWater) showWind = false; rebuildArrows(); };
        document.getElementById('btn-southern').onclick = (e) => {
          southern = !southern;
          e.target.classList.toggle('active', southern);
          document.getElementById('weather-status').textContent = (overcast ? '曇天 · 太陽光 75%' : '快晴 · 太陽光 100%') + (southern ? ' · 南半球反転ON' : '');
        };
        document.getElementById('btn-overcast').onclick = (e) => {
          overcast = !overcast;
          e.target.classList.toggle('active', overcast);
          scene.background = new THREE.Color(overcast ? 0x64748b : 0x88b4d8);
          scene.fog = new THREE.FogExp2(overcast ? 0x64748b : 0x88b4d8, overcast ? 0.0014 : 0.0007);
          document.getElementById('weather-status').textContent = (overcast ? '曇天 · 太陽光 75%' : '快晴 · 太陽光 100%') + (southern ? ' · 南半球反転ON' : '');
        };
        document.getElementById('btn-fire').onclick = () => spawnDisaster('森林火災', 0xf97316);
        document.getElementById('btn-hail').onclick = () => spawnDisaster('雹嵐', 0xbae6fd);
        document.getElementById('btn-tornado').onclick = () => spawnDisaster('竜巻', 0x94a3b8);

        function updatePhoto() {
          const sat = document.getElementById('rng-sat').value;
          const con = document.getElementById('rng-con').value;
          const vig = document.getElementById('rng-vig').value;
          document.getElementById('lbl-sat').textContent = sat;
          document.getElementById('lbl-con').textContent = con;
          document.getElementById('lbl-vig').textContent = vig;
          document.getElementById('viewport').style.filter = 'saturate(' + sat + ') contrast(' + con + ')';
          document.getElementById('vignette').style.background = 'radial-gradient(circle, rgba(0,0,0,0) 48%, rgba(0,0,0,' + vig + ') 100%)';
        }
        document.getElementById('rng-sat').oninput = updatePhoto;
        document.getElementById('rng-con').oninput = updatePhoto;
        document.getElementById('rng-vig').oninput = updatePhoto;

        let hudVisible = true;
        document.getElementById('btn-hide-hud').onclick = () => {
          hudVisible = !hudVisible;
          document.getElementById('leftbar').style.display = hudVisible ? 'flex' : 'none';
          document.getElementById('rightbar').style.display = hudVisible ? 'flex' : 'none';
          document.getElementById('bottombar').style.display = hudVisible ? 'flex' : 'none';
        };

        let anchor = null;
        const raycaster = new THREE.Raycaster();
        const ndc = new THREE.Vector2();
        renderer.domElement.addEventListener('pointerdown', (e) => {
          if (e.button !== 0) return;
          ndc.x = (e.clientX / window.innerWidth) * 2 - 1;
          ndc.y = -(e.clientY / window.innerHeight) * 2 + 1;
          raycaster.setFromCamera(ndc, camera);
          const hits = raycaster.intersectObject(terrain);
          if (!hits.length) return;
          const p = { x: Math.round(hits[0].point.x / 8) * 8, y: hits[0].point.y, z: Math.round(hits[0].point.z / 8) * 8 };
          if (!anchor) anchor = p;
          else {
            INITIAL_CITY.segments.push({ typeId: 'local_2lane', p0: anchor, p1: anchor, p2: p, p3: p });
            anchor = null;
            rebuildRoads();
          }
        });

        const keys = new Set();
        window.addEventListener('keydown', (e) => keys.add(e.code));
        window.addEventListener('keyup', (e) => keys.delete(e.code));
        renderer.domElement.addEventListener('wheel', (e) => {
          dist = Math.max(30, Math.min(450, dist * (1 + Math.sign(e.deltaY) * 0.12)));
        });
        document.getElementById('btn-contours').onclick = () => { tMat.wireframe = !tMat.wireframe; };
        document.getElementById('btn-reset').onclick = () => { target.set(0, 8, 0); yaw = 0.4; pitch = 0.65; dist = 160; };

        function animate() {
          if (keys.has('KeyW') || keys.has('ArrowUp')) { target.x -= Math.sin(yaw) * 1.4; target.z -= Math.cos(yaw) * 1.4; }
          if (keys.has('KeyS') || keys.has('ArrowDown')) { target.x += Math.sin(yaw) * 1.4; target.z += Math.cos(yaw) * 1.4; }
          if (keys.has('KeyA') || keys.has('ArrowLeft')) { target.x -= Math.cos(yaw) * 1.4; target.z += Math.sin(yaw) * 1.4; }
          if (keys.has('KeyD') || keys.has('ArrowRight')) { target.x += Math.cos(yaw) * 1.4; target.z -= Math.sin(yaw) * 1.4; }
          if (keys.has('KeyQ')) yaw += 0.025;
          if (keys.has('KeyE')) yaw -= 0.025;
          disasterGroup.rotation.y += 0.03;

          camera.position.set(
            target.x + Math.sin(yaw) * Math.cos(pitch) * dist,
            target.y + Math.sin(pitch) * dist,
            target.z + Math.cos(yaw) * Math.cos(pitch) * dist
          );
          camera.lookAt(target);
          renderer.render(scene, camera);
          requestAnimationFrame(animate);
        }
        animate();
      } catch (err) {
        showError(err?.message || String(err));
      }
    })();
  </script>
</body>
</html>`;
}
