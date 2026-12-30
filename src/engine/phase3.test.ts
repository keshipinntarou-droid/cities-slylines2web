import test from 'node:test';
import assert from 'node:assert/strict';
import { lineToCubic } from './bezier';
import { RoadNetworkGraph } from './networkGraph';
import { DEFAULT_UPGRADES } from './progression';
import { resetTerrainDeltas, sampleTerrainHeight } from './terrain';
import { applyTerraformBrush, brushSizeToRadiusMeters } from './terraforming';
import { computeBuildingRent, getZoneSpec } from './zoning';

test('Zoning grid auto-generates 8m×8m cells along local roads and skips highways', () => {
  resetTerrainDeltas();
  const graph = new RoadNetworkGraph();
  const [p0, p1, p2, p3] = lineToCubic({ x: -40, y: 8.6, z: 0 }, { x: 40, y: 8.6, z: 0 });
  graph.addSegment({
    typeId: 'local_2lane',
    p0,
    p1,
    p2,
    p3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });
  assert.ok(graph.zoneCells.length >= 80, '80m local road should generate >= 80 cells across both sides');

  // Highway must not generate zoning cells
  const graphHw = new RoadNetworkGraph();
  graphHw.firstRoadBuilt = true;
  graphHw.unlockedRoadIds.add('highway_2way');
  graphHw.addSegment({
    typeId: 'highway_2way',
    p0,
    p1,
    p2,
    p3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });
  assert.equal(graphHw.zoneCells.length, 0);
});

test('3 Zone brush modes (Paint / Fill / Marquee) & NA/EU themes work and spawn largest lots first', () => {
  resetTerrainDeltas();
  const graph = new RoadNetworkGraph();
  const [p0, p1, p2, p3] = lineToCubic({ x: -48, y: 8.6, z: 0 }, { x: 48, y: 8.6, z: 0 });
  graph.addSegment({
    typeId: 'local_2lane',
    p0,
    p1,
    p2,
    p3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });

  // Fill entire right side with NA low-density residential
  const targetCell = graph.zoneCells.find((c) => c.side === 'right' && c.row === 0)!;
  const fillRes = graph.paintZone('fill', 'res_low', 'na', { cursor: targetCell.center });
  assert.ok(fillRes.changedCount >= 30);
  assert.ok(graph.zonedBuildings.length > 0);
  // Largest lot priority: 4x6 (maxCols=4) should be spawned before 2x2
  assert.ok(
    graph.zonedBuildings.some((b) => b.cols >= 4),
    'Large lot (4x...) should be prioritized over 2x2'
  );

  // Marquee paint commercial EU on left side
  const leftCell = graph.zoneCells.find((c) => c.side === 'left' && c.row === 0)!;
  const marqRes = graph.paintZone('marquee', 'com_low', 'eu', {
    marqueeMin: { x: leftCell.center.x - 18, z: leftCell.center.z - 28 },
    marqueeMax: { x: leftCell.center.x + 18, z: leftCell.center.z + 28 },
  });
  assert.ok(marqRes.changedCount >= 4);
  assert.ok(graph.zonedBuildings.some((b) => b.theme === 'eu' && b.category === 'commercial'));

  // Paint brush dezone removes zone cells
  const paintRes = graph.paintZone('paint', 'dezone', 'unthemed', {
    cursor: leftCell.center,
    brushRadius: 30,
  });
  assert.ok(paintRes.changedCount > 0);
});

test('Land value rise subdivides large low-density lots into smaller lots & buildings grow Lv1->Lv5', () => {
  resetTerrainDeltas();
  const graph = new RoadNetworkGraph();
  const [p0, p1, p2, p3] = lineToCubic({ x: -32, y: 8.6, z: 0 }, { x: 32, y: 8.6, z: 0 });
  graph.addSegment({
    typeId: 'local_2lane',
    p0,
    p1,
    p2,
    p3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });

  const cell = graph.zoneCells.find((c) => c.side === 'right' && c.row === 0)!;
  graph.paintZone('fill', 'res_low', 'na', { cursor: cell.center });
  const initialMaxCols = Math.max(...graph.zonedBuildings.map((b) => b.cols));
  assert.equal(initialMaxCols, 4);

  // Grow level 1 -> 5
  for (let i = 0; i < 30; i++) {
    graph.tickPhase3Simulation(1);
  }
  assert.ok(
    graph.zonedBuildings.some((b) => b.level >= 4),
    'Buildings should level up toward Lv5 when condition grows'
  );

  // Spike land value -> triggers lot re-subdivision (4-wide shrinks to 2-wide)
  graph.landValueBoost = 80;
  graph.syncZoningFromRoads();
  const subdividedMaxCols = Math.max(...graph.zonedBuildings.map((b) => b.cols));
  assert.ok(subdividedMaxCols <= 2, `Expected lot subdivision cols <= 2, got ${subdividedMaxCols}`);
});

test('Mixed housing relieves rent via ground-floor commercial and Maintenance scales with Level', () => {
  const mixedSpec = getZoneSpec('res_mixed')!;
  const medSpec = getZoneSpec('res_medium')!;
  const eMixed = computeBuildingRent(50, mixedSpec, 1, 16, 'na');
  const eMed = computeBuildingRent(50, medSpec, 1, 16, 'na');
  assert.ok(eMixed.jobs > 0 && eMixed.households > 0);
  assert.ok(eMixed.rentPerTenant < eMed.rentPerTenant, 'Mixed commercial ground floor offsets rent');

  const eLv1 = computeBuildingRent(50, medSpec, 1, 16, 'na');
  const eLv5 = computeBuildingRent(50, medSpec, 5, 16, 'na');
  assert.ok(eLv5.maintenanceCost > eLv1.maintenanceCost * 2);
});

test('Terraforming Soil conservation: excavation increases Soil, raising consumes Soil and clamps on empty', () => {
  resetTerrainDeltas();
  assert.equal(Math.round(brushSizeToRadiusMeters(10)), 7); // 7/8 of an 8m cell

  const baseH = sampleTerrainHeight(0, 0);
  const exc = applyTerraformBrush({
    mode: 'shift',
    center: { x: 0, z: 0 },
    brushSize: 120,
    strengthPercent: 80,
    soilReserve: 500,
    shiftDirection: -1,
  });
  assert.ok(exc.nextSoilReserve > 500, 'Excavation should increase soil reserve');
  assert.ok(sampleTerrainHeight(0, 0) < baseH, 'Terrain should lower');

  // Raising with 0 soil cannot raise
  const emptyRaise = applyTerraformBrush({
    mode: 'shift',
    center: { x: 50, z: 0 },
    brushSize: 120,
    strengthPercent: 80,
    soilReserve: 0,
    shiftDirection: 1,
  });
  assert.equal(emptyRaise.soilDepleted, true);
  assert.equal(emptyRaise.modifiedVertices, 0);

  // Flatten, Soften, Slope
  const flatRes = applyTerraformBrush({
    mode: 'flatten',
    center: { x: 0, z: 0 },
    brushSize: 80,
    strengthPercent: 100,
    soilReserve: 10_000,
    flattenTargetY: baseH,
  });
  assert.ok(flatRes.modifiedVertices > 0);

  const slopeRes = applyTerraformBrush({
    mode: 'slope',
    center: { x: 40, z: 0 },
    brushSize: 80,
    strengthPercent: 100,
    soilReserve: 10_000,
    slopeStart: { x: 0, y: 8, z: 0 },
    slopeEnd: { x: 80, y: 16, z: 0 },
  });
  assert.ok(slopeRes.modifiedVertices > 0);
});

test('Vegetation (₡10), Pedestrian Bridges, Surfaces, and Phase 3 Save/Load round-trip', () => {
  resetTerrainDeltas();
  const graph = new RoadNetworkGraph();

  const veg = graph.addVegetation({ x: 10, z: 10 }, 'broadleaf', 'single', 12);
  assert.equal(veg.count, 1);
  assert.equal(veg.totalCost, 10);

  const [p0, p1, p2, p3] = lineToCubic({ x: -20, y: 12, z: 110 }, { x: 20, y: 12, z: 190 });
  const ped = graph.addPedestrianPath(p0, p1, p2, p3, 'elevated', 'cableStayed');
  assert.ok(ped.path);
  assert.equal(ped.path.bridgeStyle, 'cableStayed');

  const surf = graph.addSurfacePatch({ x: 0, z: 0 }, 'tile', 16);
  assert.ok(surf.patch);

  const specArea = graph.addSpecializedArea('spec_grain', { x: -80, z: 20 }, 40);
  assert.ok(specArea.area);

  const saved = graph.exportSaveData();
  const restored = new RoadNetworkGraph();
  const imp = restored.importSaveData(saved);
  assert.equal(imp.ok, true);
  assert.equal(restored.vegetation.length, 1);
  assert.equal(restored.pedestrianPaths.length, 1);
  assert.equal(restored.surfaces.length, 1);
  assert.equal(restored.specializedAreas.length, 1);
});
