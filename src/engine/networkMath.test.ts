import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildZoningCellsForSegment,
  evalCubic,
  evalCubicLength2D,
  lineToCubic,
  quadraticToCubic,
  splitCubicAt,
} from './bezier';
import { RoadNetworkGraph } from './networkGraph';
import { DEFAULT_UPGRADES, getInitialUnlockedRoadIds } from './progression';
import { DEFAULT_SNAP_SETTINGS, resolveSnap, snapDirectionStrict90 } from './snapping';
import { sampleTerrainHeight, waterFlowAt } from './terrain';

test('Progression: initially only 2-lane road is unlocked, first road unlocks all', () => {
  const initial = getInitialUnlockedRoadIds();
  assert.deepEqual(initial, ['local_2lane']);

  const graph = new RoadNetworkGraph();
  assert.equal(graph.firstRoadBuilt, false);
  assert.equal(graph.unlockedRoadIds.has('collector_4lane'), false);
  assert.equal(graph.unlockedRoadIds.has('highway_1way_2lane'), false);

  const [p0, p1, p2, p3] = lineToCubic(
    { x: 0, y: 8, z: 0 },
    { x: 64, y: 8, z: 0 }
  );
  const res = graph.addSegment({
    typeId: 'local_2lane',
    p0,
    p1,
    p2,
    p3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });

  assert.ok(res.segment);
  assert.equal(res.unlockedNewRoads, true);
  assert.equal(graph.firstRoadBuilt, true);
  assert.equal(graph.unlockedRoadIds.has('collector_4lane'), true);
  assert.equal(graph.unlockedRoadIds.has('arterial_8lane'), true);
  assert.equal(graph.unlockedRoadIds.has('highway_1way_2lane'), true);
});

test('Strict 90-degree angle lock has zero 1-degree drift even at 800m distance', () => {
  const anchor = { x: 10, z: 20 };
  const baseTangent = { x: Math.cos(0.37), z: Math.sin(0.37) };
  // ~3度ずれたカーソル位置を800m先でテスト
  const targetAngle = 0.37 + Math.PI / 2 + 0.05;
  const cursor = {
    x: anchor.x + Math.cos(targetAngle) * 800,
    z: anchor.z + Math.sin(targetAngle) * 800,
  };
  const snapped = snapDirectionStrict90(anchor, cursor, baseTangent);
  assert.equal(snapped.snapped, true);
  assert.equal(snapped.angleDeg, 90);
  // 内積が厳密に0（1e-12以下）
  const dot = snapped.dir.x * baseTangent.x + snapped.dir.z * baseTangent.z;
  assert.ok(Math.abs(dot) < 1e-12, `Expected exact 90deg dot=0, got ${dot}`);
});

test('Snap priority: 90-degree + 8m cell length beats guideline drift', () => {
  const graph = new RoadNetworkGraph();
  const [p0, p1, p2, p3] = lineToCubic(
    { x: 0, y: 8, z: 0 },
    { x: 80, y: 8, z: 0 }
  );
  const segRes = graph.addSegment({
    typeId: 'local_2lane',
    p0,
    p1,
    p2,
    p3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });
  const endNodeId = segRes.segment!.endNodeId;

  // endNode(80, 0)から+Z方向へほぼ90°で51m地点にカーソル
  const snap = resolveSnap(
    { x: 82.5, z: 51.2 },
    DEFAULT_SNAP_SETTINGS,
    {
      nodes: graph.nodes,
      segments: graph.segments,
      buildings: graph.buildings,
      anchorPoint: { x: 80, z: 0 },
      anchorNodeId: endNodeId,
      roadWidthMeters: 16,
    }
  );

  assert.equal(snap.isExact90, true);
  assert.equal(snap.position.x, 80); // 厳密直角固定でXのズレなし
  assert.equal(snap.position.z % 8, 0); // 8mセル長単位
});

test('Bezier De Casteljau split preserves curve position and splits segment into two', () => {
  const [p0, p1, p2, p3] = quadraticToCubic(
    { x: 0, y: 8, z: 0 },
    { x: 40, y: 8, z: 40 },
    { x: 80, y: 8, z: 0 }
  );
  const midOriginal = evalCubic(p0, p1, p2, p3, 0.5);
  const { left, right } = splitCubicAt(p0, p1, p2, p3, 0.5);
  assert.ok(Math.hypot(left[3].x - midOriginal.x, left[3].z - midOriginal.z) < 1e-9);
  assert.ok(Math.hypot(right[0].x - midOriginal.x, right[0].z - midOriginal.z) < 1e-9);

  const fullLen = evalCubicLength2D(p0, p1, p2, p3, 64);
  const splitLen =
    evalCubicLength2D(left[0], left[1], left[2], left[3], 32) +
    evalCubicLength2D(right[0], right[1], right[2], right[3], 32);
  assert.ok(Math.abs(fullLen - splitLen) < 0.05);
});

test('One-way reverse driving ban applies even to emergency & delivery vehicles', () => {
  const graph = new RoadNetworkGraph();
  // First road to unlock
  const [a0, a1, a2, a3] = lineToCubic({ x: 0, y: 8, z: 0 }, { x: 40, y: 8, z: 0 });
  graph.addSegment({
    typeId: 'local_2lane',
    p0: a0,
    p1: a1,
    p2: a2,
    p3: a3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });

  const [b0, b1, b2, b3] = lineToCubic({ x: 40, y: 8, z: 0 }, { x: 120, y: 8, z: 0 });
  const hwRes = graph.addSegment({
    typeId: 'highway_1way_2lane',
    p0: b0,
    p1: b1,
    p2: b2,
    p3: b3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });
  const seg = hwRes.segment!;

  assert.equal(RoadNetworkGraph.canTraverseSegment(seg, seg.startNodeId, false), true);
  assert.equal(RoadNetworkGraph.canTraverseSegment(seg, seg.endNodeId, false), false);
  // 緊急車両・配送トラックも一方通行逆走不可
  assert.equal(RoadNetworkGraph.canTraverseSegment(seg, seg.endNodeId, true), false);
});

test('Grid mode generates orthogonal interconnected network & Replace mode aligns edges', () => {
  const graph = new RoadNetworkGraph();
  const gridRes = graph.commitGrid(
    { x: 0, z: 0 },
    { x: 112, z: 0 },
    { x: 112, z: 112 },
    'local_2lane',
    'ground',
    0,
    { ...DEFAULT_UPGRADES }
  );
  assert.ok(gridRes.createdCount >= 12);
  assert.equal(graph.firstRoadBuilt, true);

  // Replace one segment from 2-lane (16m) to 4-lane (24m) with left alignment
  const firstSeg = Array.from(graph.segments.values())[0];
  const oldZ = firstSeg.p0.z;
  const rep = graph.replaceSegment(firstSeg.id, 'collector_4lane', { ...DEFAULT_UPGRADES }, 'left');
  assert.equal(rep.ok, true);
  assert.equal(firstSeg.typeId, 'collector_4lane');
  assert.notEqual(firstSeg.p0.z, oldZ);

  // Highway replace must be rejected
  const [h0, h1, h2, h3] = lineToCubic({ x: 200, y: 8, z: 0 }, { x: 280, y: 8, z: 0 });
  const hw = graph.addSegment({
    typeId: 'highway_1way_2lane',
    p0: h0,
    p1: h1,
    p2: h2,
    p3: h3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });
  const rej = graph.replaceSegment(hw.segment!.id, 'collector_4lane', { ...DEFAULT_UPGRADES }, 'center');
  assert.equal(rej.ok, false);
});

test('Roundabout adapts ring lanes to incoming roads and supports 3 decorations', () => {
  const graph = new RoadNetworkGraph();
  // First road
  const [a0, a1, a2, a3] = lineToCubic({ x: 0, y: 8, z: 0 }, { x: 50, y: 8, z: 0 });
  const s1 = graph.addSegment({
    typeId: 'local_2lane',
    p0: a0,
    p1: a1,
    p2: a2,
    p3: a3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });
  const midId = s1.segment!.endNodeId;
  // Connect a 6-lane arterial (3 lanes per dir) to midId
  const [b0, b1, b2, b3] = lineToCubic({ x: 50, y: 8, z: 0 }, { x: 50, y: 8, z: 80 });
  graph.addSegment({
    typeId: 'arterial_6lane',
    p0: b0,
    p1: b1,
    p2: b2,
    p3: b3,
    startNodeId: midId,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });

  const rbRes = graph.placeRoundabout(midId, 'small', 'trees');
  assert.ok(rbRes.roundabout);
  assert.equal(rbRes.roundabout.ringLanes, 3);
  assert.equal(rbRes.roundabout.decoration, 'trees');
  assert.equal(rbRes.roundabout.speedLimitKmh, 25); // Small has stronger slowdown
});

test('Serialization round-trip & 8m zoning cells & terrain/water helpers', () => {
  const graph = new RoadNetworkGraph();
  const [a0, a1, a2, a3] = lineToCubic({ x: 0, y: 8, z: 0 }, { x: 64, y: 8, z: 0 });
  graph.addSegment({
    typeId: 'local_2lane',
    p0: a0,
    p1: a1,
    p2: a2,
    p3: a3,
    elevationMode: 'elevated',
    upgrades: { ...DEFAULT_UPGRADES, trees: true },
  });

  const cells = buildZoningCellsForSegment(a0, a1, a2, a3, 8, 6);
  // 64m / 8m = 8 cols * 2 sides * 6 rows = 96 cells
  assert.equal(cells.length, 96);

  const json = graph.exportSaveData();
  const graph2 = new RoadNetworkGraph();
  const imp = graph2.importSaveData(json);
  assert.equal(imp.ok, true);
  assert.equal(graph2.segments.size, 1);
  assert.equal(graph2.firstRoadBuilt, true);

  // Terrain & water flow sanity
  const riverY = sampleTerrainHeight(0, 165);
  assert.ok(riverY < 0, `Expected river channel < 0, got ${riverY}`);
  const plainY = sampleTerrainHeight(0, -20);
  assert.ok(plainY > 4, `Expected plain > 4m, got ${plainY}`);
  const flow = waterFlowAt(0, 165);
  assert.ok(Math.abs(Math.hypot(flow.x, flow.z) - 1) < 1e-6);
});
