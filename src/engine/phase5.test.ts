import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCityWarnings,
  computeRciDemand,
  computeWeatherState,
  createDisaster,
  getEffectiveSeason,
  stepDisasters,
} from './climateDisasters';
import {
  getAutoInfoviewForTool,
  INFOVIEWS_33,
  resolveInfoviewMutualExclusion,
} from './infoviews';
import { RoadNetworkGraph } from './networkGraph';
import { ServiceBuildingInstance, ZonedBuilding } from './types';

function makeBuilding(id: string, x: number, z: number): ZonedBuilding {
  return {
    id,
    segmentId: 'seg-1',
    side: 'left',
    startCol: 0,
    startRow: 0,
    cols: 2,
    rows: 2,
    center: { x, z },
    baseY: 8,
    rotationY: 0,
    zoneType: 'res_low',
    category: 'residential',
    theme: 'na',
    level: 2,
    condition: 100,
    maintenanceCost: 120,
    rentPerTenant: 800,
    landValue: 40,
    households: 4,
    jobs: 0,
    seed: 1,
    wallColor: 0xd6cbb8,
    roofColor: 0x555555,
    windowWarmth: 0.5,
  };
}

function makeService(category: ServiceBuildingInstance['category'], id: string): ServiceBuildingInstance {
  return {
    id,
    specId: `${category}_basic`,
    category,
    position: { x: 0, y: 8, z: 0 },
    rotationY: 0,
    districtId: null,
    restrictedToDistrict: false,
    activeUpgrades: [],
    efficiencyPercent: 100,
    staffingRate: 1,
    loadUsed: 0,
    capacityTotal: 100,
  };
}

test('Phase 5: All 33 infoview definitions and unique IDs', () => {
  assert.equal(INFOVIEWS_33.length, 33);
  const ids = new Set(INFOVIEWS_33.map((v) => v.id));
  assert.equal(ids.size, 33);
});

test('Phase 5: Wind and water flow arrows are strictly mutually exclusive', () => {
  const wind = resolveInfoviewMutualExclusion('none', 'wind');
  assert.equal(wind.showWindArrows, true);
  assert.equal(wind.showWaterFlowArrows, false);

  const air = resolveInfoviewMutualExclusion('water_flow', 'air_pollution');
  assert.equal(air.showWindArrows, true);
  assert.equal(air.showWaterFlowArrows, false);

  const water = resolveInfoviewMutualExclusion('air_pollution', 'water_pollution');
  assert.equal(water.showWindArrows, false);
  assert.equal(water.showWaterFlowArrows, true);

  const sewage = resolveInfoviewMutualExclusion('wind', 'sewage');
  assert.equal(sewage.showWindArrows, false);
  assert.equal(sewage.showWaterFlowArrows, true);

  const cleared = resolveInfoviewMutualExclusion('water_flow', 'happiness');
  assert.equal(cleared.showWindArrows, false);
  assert.equal(cleared.showWaterFlowArrows, false);
});

test('Phase 5: Auto infoview maps construction tools correctly', () => {
  assert.equal(getAutoInfoviewForTool('zone'), 'zones');
  assert.equal(getAutoInfoviewForTool('parking'), 'parking');
  assert.equal(getAutoInfoviewForTool('park'), 'parks_recreation');
  assert.equal(getAutoInfoviewForTool('signature'), 'parks_recreation');
  assert.equal(getAutoInfoviewForTool('powerline'), 'electricity');
  assert.equal(getAutoInfoviewForTool('service', 'fire'), 'fire_rescue');
  assert.equal(getAutoInfoviewForTool('service', 'water'), 'water');
  assert.equal(getAutoInfoviewForTool('road'), 'none');
});

test('Phase 5: Southern hemisphere season inversion and overcast -25% solar impact', () => {
  assert.equal(getEffectiveSeason('summer', false), 'summer');
  assert.equal(getEffectiveSeason('summer', true), 'winter');
  assert.equal(getEffectiveSeason('spring', true), 'autumn');

  const clearSpring = computeWeatherState({
    rawSeason: 'spring',
    climate: 'temperate',
    timeOfDay: 14,
    southernHemisphere: false,
    override: 'clear',
  });
  assert.equal(clearSpring.solarMultiplier, 1.0);
  assert.equal(clearSpring.isOvercast, false);
  assert.equal(clearSpring.leisurePreference, 'outdoor');

  const overcast = computeWeatherState({
    rawSeason: 'summer',
    climate: 'temperate',
    timeOfDay: 14,
    southernHemisphere: false,
    override: 'overcast',
  });
  assert.equal(overcast.solarMultiplier, 0.75);
  assert.equal(overcast.isOvercast, true);

  const polarWinter = computeWeatherState({
    rawSeason: 'winter',
    climate: 'polar',
    timeOfDay: 2,
    southernHemisphere: false,
    override: 'auto',
  });
  assert.ok(polarWinter.heatingCoolingPowerMultiplier > 1.2);
  assert.equal(polarWinter.leisurePreference, 'indoor');
});

test('Phase 5: Disasters mitigation, hailstorm repair cost, and tornado shelter count', () => {
  const noServices = createDisaster({
    id: 'd1',
    type: 'tornado',
    center: { x: 0, z: 0 },
    services: [],
    populationTotal: 200,
  });
  assert.equal(noServices.mitigationPercent, 0);
  assert.equal(noServices.shelteredCitizens, 30);

  const mitigated = createDisaster({
    id: 'd2',
    type: 'tornado',
    center: { x: 0, z: 0 },
    services: [makeService('fire', 'f1'), makeService('disaster', 'dis1')],
    populationTotal: 200,
  });
  assert.equal(mitigated.mitigationPercent, 70);
  assert.equal(mitigated.shelteredCitizens, 130);

  const hail = createDisaster({
    id: 'd3',
    type: 'hailstorm',
    center: { x: 0, z: 0 },
    services: [],
    populationTotal: 100,
  });
  const buildings = [makeBuilding('b1', 10, 10), makeBuilding('b2', 20, -10)];
  const step = stepDisasters([hail], 2.0, buildings);
  assert.ok(step.repairCostThisTick > 0);
  assert.ok(buildings[0].condition < 100);
});

test('Phase 5: RCI demand bounds and early warnings fire before negative treasury', () => {
  const graph = new RoadNetworkGraph();
  const rci = computeRciDemand({
    populationTotal: 120,
    jobsTotal: 40,
    taxAvgRes: 10,
    taxCom: 10,
    taxInd: 10,
    taxOff: 10,
    utilityReport: graph.utilityReport,
    zonedBuildings: [],
  });
  for (const val of Object.values(rci)) {
    assert.ok(val >= 5 && val <= 100);
  }

  const warnings = computeCityWarnings({
    utilityReport: {
      ...graph.utilityReport,
      powerProducedMw: 5,
      powerConsumedMw: 20,
      waterPollutionRiskPercent: 45,
    },
    economyLedger: { ...graph.economyLedger, netBalance: 5000 },
    accidentsCount: 1,
    disasters: [],
    populationTotal: 100,
    treasury: 500_000,
  });
  assert.ok(warnings.some((w) => w.category.includes('電力')));
  assert.ok(warnings.some((w) => w.category.includes('水質')));
});

test('Phase 5: Landmarks, disaster journal/chirper, citizen follow, and v5 save/load round-trip', () => {
  const graph = new RoadNetworkGraph();
  const startCash = graph.treasury;

  const park = graph.addLandmark('park', { x: 40, y: 8, z: 40 });
  assert.ok(park.landmark);
  assert.equal(graph.treasury, startCash - 6500);
  assert.ok(graph.eventJournal.some((e) => e.kind === 'construction'));

  const sig = graph.addLandmark('signature', { x: -60, y: 8, z: 40 });
  assert.ok(sig.landmark);
  assert.equal(sig.landmark.monthlyUpkeep, 0);

  graph.triggerDisasterAt('forest_fire', { x: 0, z: 0 });
  assert.equal(graph.disasters.length, 1);
  assert.ok(graph.eventJournal.some((e) => e.kind === 'disaster'));
  assert.ok(graph.chirper.some((c) => c.sentiment === 'negative'));

  const firstCitizen = graph.followedCitizens[0];
  const prevFollow = firstCitizen.following;
  graph.toggleFollowCitizen(firstCitizen.id);
  assert.equal(graph.followedCitizens[0].following, !prevFollow);

  graph.southernHemisphere = true;
  graph.setInfoview('air_pollution');
  assert.equal(graph.showWindArrows, true);
  assert.equal(graph.showWaterFlowArrows, false);

  const saved = graph.exportSaveData();
  assert.equal(saved.version, 5);
  assert.ok(saved.phase5);

  const restored = new RoadNetworkGraph();
  const res = restored.importSaveData(saved);
  assert.equal(res.ok, true);
  assert.equal(restored.landmarks.length, 2);
  assert.equal(restored.southernHemisphere, true);
  assert.equal(restored.activeInfoviewId, 'air_pollution');
  assert.equal(restored.showWindArrows, true);
  assert.equal(restored.showWaterFlowArrows, false);
  assert.equal(restored.followedCitizens[0].following, !prevFollow);
});
