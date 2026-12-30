import test from 'node:test';
import assert from 'node:assert/strict';
import { lineToCubic } from './bezier';
import {
  DEFAULT_SERVICE_BUDGETS,
  evaluateUtilityAndServiceNetworks,
} from './cityServices';
import {
  computeEconomy2Ledger,
  computeEconomy2RentAndTenantShare,
  computeMaxLoanCap,
  DEFAULT_TAX_RATES,
  DEFAULT_UTILITY_FEES,
} from './economy2';
import { RoadNetworkGraph } from './networkGraph';
import { DEFAULT_UPGRADES } from './progression';
import {
  canUnlockDevNode,
  computeMapTileMonthlyUpkeep,
  FREE_MAP_TILES_THRESHOLD,
  generateMapTiles,
  getMilestoneForXp,
  MILESTONES,
} from './progressionTree';
import { resetTerrainDeltas } from './terrain';
import {
  assignBestParkingForVehicle,
  findOptimalPath4Factor,
  stepTrafficSimulation,
  triggerAccidentOnSegment,
} from './trafficAi';
import { ParkingLot, RoadNode, RoadSegment } from './types';

test('Traffic AI: 4-factor age-group weights (Teens vs Adults vs Seniors) and strict one-way ban', () => {
  resetTerrainDeltas();
  const graph = new RoadNetworkGraph();
  graph.firstRoadBuilt = true;
  graph.unlockedRoadIds.add('highway_1way_2lane');

  // Create two alternative routes from A(0,0) to D(120,0):
  // Route 1 (via B): fast highway_1way_2lane, 120m
  // Route 2 (via C): local_2lane with road wear & high parking fee vs cheap parking
  const [pAB0, pAB1, pAB2, pAB3] = lineToCubic({ x: 0, y: 10, z: 0 }, { x: 60, y: 10, z: 60 });
  const r1 = graph.addSegment({
    typeId: 'highway_1way_2lane',
    p0: pAB0,
    p1: pAB1,
    p2: pAB2,
    p3: pAB3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });
  const [pBD0, pBD1, pBD2, pBD3] = lineToCubic({ x: 60, y: 10, z: 60 }, { x: 120, y: 10, z: 0 });
  const r2 = graph.addSegment({
    typeId: 'highway_1way_2lane',
    p0: pBD0,
    p1: pBD1,
    p2: pBD2,
    p3: pBD3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });

  // Strict one-way reverse ban: even emergency vehicles cannot travel D -> A on highway_1way
  const startNode = r1.segment!.startNodeId;
  const endNode = r2.segment!.endNodeId;
  const forwardPath = findOptimalPath4Factor({
    nodes: graph.nodes,
    segments: graph.segments,
    roundabouts: graph.roundabouts,
    startNodeId: startNode,
    endNodeId: endNode,
    ageGroup: 'adults',
    kind: 'commuter',
    statsMap: graph.trafficStats,
    accidents: [],
    parkingLots: [],
    districts: [],
    streetParkingFeeDefault: 0,
  });
  assert.ok(forwardPath && forwardPath.segmentIds.length === 2);

  const reverseEmergencyPath = findOptimalPath4Factor({
    nodes: graph.nodes,
    segments: graph.segments,
    roundabouts: graph.roundabouts,
    startNodeId: endNode,
    endNodeId: startNode,
    ageGroup: 'adults',
    kind: 'emergency_police',
    statsMap: graph.trafficStats,
    accidents: [],
    parkingLots: [],
    districts: [],
    streetParkingFeeDefault: 0,
  });
  assert.equal(reverseEmergencyPath, null, 'One-way reverse travel must be strictly forbidden even for emergency vehicles');

  // Parking TDM choice differs between Teens (money-first) and Seniors (comfort/walk-distance-first)
  const lots: ParkingLot[] = [
    {
      id: 'cheap_far',
      type: 'surface_lot',
      nameJa: 'Cheap Far',
      center: { x: 200, z: 0 },
      rotationY: 0,
      capacity: 50,
      occupied: 0,
      feePerHour: 2,
      monthlyUpkeep: 200,
    },
    {
      id: 'expensive_near',
      type: 'multistory',
      nameJa: 'Expensive Near',
      center: { x: 10, z: 0 },
      rotationY: 0,
      capacity: 50,
      occupied: 0,
      feePerHour: 45,
      monthlyUpkeep: 800,
    },
  ];
  const teenPick = assignBestParkingForVehicle({ x: 0, z: 0 }, 'teens', lots);
  const seniorPick = assignBestParkingForVehicle({ x: 0, z: 0 }, 'seniors', lots);
  assert.equal(teenPick?.id, 'cheap_far');
  assert.equal(seniorPick?.id, 'expensive_near');
});

test('Traffic AI: accident causes detour/U-turn and Flow/Volume calculation updates', () => {
  resetTerrainDeltas();
  const graph = new RoadNetworkGraph();
  const [a0, a1, a2, a3] = lineToCubic({ x: 0, y: 10, z: 0 }, { x: 60, y: 10, z: 0 });
  const segA = graph.addSegment({
    typeId: 'local_2lane',
    p0: a0,
    p1: a1,
    p2: a2,
    p3: a3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });
  const [b0, b1, b2, b3] = lineToCubic({ x: 0, y: 10, z: 0 }, { x: 0, y: 10, z: 60 });
  const segB = graph.addSegment({
    typeId: 'local_2lane',
    p0: b0,
    p1: b1,
    p2: b2,
    p3: b3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });
  const [c0, c1, c2, c3] = lineToCubic({ x: 0, y: 10, z: 60 }, { x: 60, y: 10, z: 0 });
  graph.addSegment({
    typeId: 'local_2lane',
    p0: c0,
    p1: c1,
    p2: c2,
    p3: c3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });

  const acc = triggerAccidentOnSegment(segA.segment!, 'speeding', 'acc_test');
  const res = stepTrafficSimulation({
    dt: 0.2,
    nodes: graph.nodes as Map<string, RoadNode>,
    segments: graph.segments as Map<string, RoadSegment>,
    roundabouts: graph.roundabouts,
    vehicles: [
      {
        id: 'veh_1',
        kind: 'commuter',
        ageGroup: 'adults',
        originNodeId: segA.segment!.startNodeId,
        destNodeId: segA.segment!.endNodeId,
        routeSegmentIds: [segA.segment!.id],
        routeDirections: [1],
        currentSegIdx: 0,
        t: 0.2,
        speedKmh: 40,
        laneOffset: 2,
        yieldingToEmergency: false,
        inRoundabout: false,
        reroutedFromAccident: false,
        parkingId: null,
        costBreakdown: { time: 10, comfort: 5, money: 5, behavior: 2, total: 22 },
      },
    ],
    accidents: [acc],
    statsMap: graph.trafficStats,
    parkingLots: [],
    districts: [],
    season: 'spring',
    timeOfDay: 8.5,
    populationTotal: 120,
    hasPoliceService: true,
    hasMedicalService: false,
    hasRoadMaintenance: false,
    streetParkingFeeDefault: 0,
    nextId: (p) => `${p}_x`,
  });

  const veh = res.vehicles.find((v) => v.id === 'veh_1');
  assert.ok(veh?.reroutedFromAccident, 'Vehicle on accident segment should reroute or U-turn');
  assert.notEqual(veh?.routeSegmentIds[0], segA.segment!.id, 'Detour path through segB should be selected');
  assert.equal(res.statsMap.get(segA.segment!.id)?.hasAccident, true);
  assert.ok((res.statsMap.get(segA.segment!.id)?.flowPercent ?? 100) < 70);
  assert.ok(segB.segment!.id);
});

test('City Services: Power bottlenecks, solar overcast -25%, upstream sewage sickness, and district restriction', () => {
  resetTerrainDeltas();
  const graph = new RoadNetworkGraph();
  const [p0, p1, p2, p3] = lineToCubic({ x: -24, y: 10, z: 0 }, { x: 24, y: 10, z: 0 });
  graph.addSegment({
    typeId: 'local_2lane',
    p0,
    p1,
    p2,
    p3,
    elevationMode: 'ground',
    upgrades: { ...DEFAULT_UPGRADES },
  });
  const rightCell = graph.zoneCells.find((c) => c.side === 'right')!;
  graph.paintZone('fill', 'res_low', 'na', { cursor: rightCell.center });

  // Grant Milestone 1 & unlock solar node so we can test solar overcast & district-restricted clinic
  graph.xp = MILESTONES[0].xpRequired;
  graph.claimNewlyReachedMilestones();
  graph.unlockDevTreeNode('dt_power_grid_1');
  graph.unlockDevTreeNode('dt_solar_battery');

  const solarClear = evaluateUtilityAndServiceNetworks({
    services: [
      {
        id: 'sv_solar',
        specId: 'elec_solar',
        category: 'electricity',
        position: { x: 0, y: 10, z: 0 },
        rotationY: 0,
        districtId: null,
        restrictedToDistrict: false,
        activeUpgrades: [],
        efficiencyPercent: 100,
        staffingRate: 1,
        loadUsed: 0,
        capacityTotal: 60,
      },
    ],
    powerLines: [
      {
        id: 'pl_small',
        p0: { x: 0, y: 10, z: 0 },
        p3: { x: 40, y: 10, z: 0 },
        kind: 'low_voltage',
        capacityMw: 5,
        loadMw: 0,
        bottlenecked: false,
      },
    ],
    segments: graph.segments,
    zonedBuildings: graph.zonedBuildings,
    districts: [],
    budgets: DEFAULT_SERVICE_BUDGETS,
    populationTotal: 200,
    serviceImportEnabled: false,
    isOvercastWeather: false,
    previousBatteryMwh: 0,
  });

  const solarOvercast = evaluateUtilityAndServiceNetworks({
    services: [
      {
        id: 'sv_solar',
        specId: 'elec_solar',
        category: 'electricity',
        position: { x: 0, y: 10, z: 0 },
        rotationY: 0,
        districtId: null,
        restrictedToDistrict: false,
        activeUpgrades: [],
        efficiencyPercent: 100,
        staffingRate: 1,
        loadUsed: 0,
        capacityTotal: 60,
      },
    ],
    powerLines: [],
    segments: graph.segments,
    zonedBuildings: graph.zonedBuildings,
    districts: [],
    budgets: DEFAULT_SERVICE_BUDGETS,
    populationTotal: 200,
    serviceImportEnabled: false,
    isOvercastWeather: true,
    previousBatteryMwh: 0,
  });

  assert.equal(solarClear.powerProducedMw, 60);
  assert.equal(solarOvercast.powerProducedMw, 45, 'Solar output should drop by 25% in overcast weather');
  assert.ok(solarClear.powerBottleneckIds.includes('pl_small'), 'Low-capacity power line should trigger bottleneck');

  // Upstream sewage outlet near river (-X -> +X flow) upstream of water pump causes sickness
  const waterReport = evaluateUtilityAndServiceNetworks({
    services: [
      {
        id: 'sv_outlet',
        specId: 'water_sewage',
        category: 'water',
        position: { x: -30, y: 6, z: 140 },
        rotationY: 0,
        districtId: null,
        restrictedToDistrict: false,
        activeUpgrades: [],
        efficiencyPercent: 100,
        staffingRate: 1,
        loadUsed: 0,
        capacityTotal: 120,
      },
      {
        id: 'sv_pump',
        specId: 'water_pump',
        category: 'water',
        position: { x: 40, y: 6, z: 140 },
        rotationY: 0,
        districtId: null,
        restrictedToDistrict: false,
        activeUpgrades: [],
        efficiencyPercent: 100,
        staffingRate: 1,
        loadUsed: 0,
        capacityTotal: 120,
      },
    ],
    powerLines: [],
    segments: graph.segments,
    zonedBuildings: graph.zonedBuildings,
    districts: [],
    budgets: DEFAULT_SERVICE_BUDGETS,
    populationTotal: 400,
    serviceImportEnabled: false,
    isOvercastWeather: false,
    previousBatteryMwh: 0,
  });
  assert.ok(waterReport.waterPollutionRiskPercent > 10);
  assert.ok(waterReport.sickCitizensFromWater > 0, 'Upstream sewage pollution should cause sick citizens');

  // District restriction: clinic restricted to dist_other must not cover zonedBuildings outside dist_other
  const restrictedReport = evaluateUtilityAndServiceNetworks({
    services: [
      {
        id: 'sv_clinic',
        specId: 'med_clinic',
        category: 'medical',
        position: { x: 0, y: 10, z: 0 },
        rotationY: 0,
        districtId: 'dist_other',
        restrictedToDistrict: true,
        activeUpgrades: [],
        efficiencyPercent: 100,
        staffingRate: 1,
        loadUsed: 0,
        capacityTotal: 120,
      },
    ],
    powerLines: [],
    segments: graph.segments,
    zonedBuildings: graph.zonedBuildings,
    districts: [
      {
        id: 'dist_other',
        name: 'Remote District',
        colorHex: '#38bdf8',
        center: { x: 500, z: 500 },
        radius: 60,
        policies: {
          streetParkingFee: 5,
          recycling: false,
          speedBumps: false,
          heavyTrafficBan: false,
          advancedPollutionControl: false,
          gatedCommunity: false,
          serviceImportEnabled: false,
        },
      },
    ],
    budgets: DEFAULT_SERVICE_BUDGETS,
    populationTotal: 200,
    serviceImportEnabled: false,
    isOvercastWeather: false,
    previousBatteryMwh: 0,
  });
  assert.equal(restrictedReport.serviceSummaries.medical.coveragePercent, 0);
});

test('Economy 2.0: Rent formula, equal tenant maintenance split, negative tax subsidies, service import & 9-free-tile upkeep', () => {
  const rent = computeEconomy2RentAndTenantShare({
    landValue: 60,
    zoneTypeFactor: 18,
    buildingLevel: 3,
    lotSizeTiles: 16,
    spaceMultiplier: 1.5,
    maintenanceCost: 1000,
    tenants: 20,
  });
  assert.equal(rent.totalBuildingRent, Math.round((60 + 18 * 3) * 16 * 1.5));
  assert.equal(rent.maintenanceSharePerTenant, 50);

  const tiles = generateMapTiles();
  // First 9 tiles are free
  const starterUpkeep = computeMapTileMonthlyUpkeep(tiles);
  assert.equal(starterUpkeep.ownedCount, 4);
  assert.equal(starterUpkeep.monthlyUpkeep, 0);

  // Own exactly 9 tiles -> still free
  for (let i = 0; i < tiles.length && tiles.filter((t) => t.owned).length < FREE_MAP_TILES_THRESHOLD; i++) {
    tiles[i].owned = true;
  }
  assert.equal(computeMapTileMonthlyUpkeep(tiles).monthlyUpkeep, 0);

  // Own 10th tile -> 5% upkeep charged across ALL owned tiles!
  const tenth = tiles.find((t) => !t.owned)!;
  tenth.owned = true;
  const tenthUpkeep = computeMapTileMonthlyUpkeep(tiles);
  assert.equal(tenthUpkeep.ownedCount, 10);
  assert.equal(tenthUpkeep.upkeepRatePercent, 5);
  assert.ok(tenthUpkeep.monthlyUpkeep > 15_000);

  const sampleBuilding = {
    id: 'b_1',
    segmentId: 'seg_1',
    side: 'right' as const,
    startCol: 0,
    startRow: 0,
    cols: 4,
    rows: 4,
    center: { x: 0, z: 0 },
    baseY: 10,
    rotationY: 0,
    zoneType: 'res_low' as const,
    category: 'residential' as const,
    theme: 'na' as const,
    level: 2 as const,
    condition: 0.5,
    maintenanceCost: 120,
    rentPerTenant: 220,
    landValue: 45,
    households: 10,
    jobs: 0,
    seed: 1,
    wallColor: 0xd6d3d1,
    roofColor: 0x475569,
    windowWarmth: 0.6,
  };

  // Negative tax rate acts as subsidy expense
  const utilityReport = evaluateUtilityAndServiceNetworks({
    services: [],
    powerLines: [],
    segments: new Map(),
    zonedBuildings: [sampleBuilding],
    districts: [],
    budgets: DEFAULT_SERVICE_BUDGETS,
    populationTotal: 20,
    serviceImportEnabled: true,
    isOvercastWeather: false,
    previousBatteryMwh: 0,
  });

  const negTaxLedger = computeEconomy2Ledger({
    zonedBuildings: [sampleBuilding],
    specializedAreas: [],
    services: [],
    parkingLots: [],
    districts: [],
    mapTiles: tiles,
    taxRates: {
      ...DEFAULT_TAX_RATES,
      residentialByEdu: {
        uneducated: -10,
        poorly_educated: -10,
        educated: -10,
        well_educated: -10,
        highly_educated: -10,
      },
    },
    serviceBudgets: DEFAULT_SERVICE_BUDGETS,
    utilityFees: DEFAULT_UTILITY_FEES,
    utilityReport,
    serviceImportEnabled: true,
    loanBalance: 100_000,
    populationTotal: 20,
    isOvercastWeather: false,
  });

  assert.ok(negTaxLedger.residentialTaxIncome < 0);
  assert.ok(negTaxLedger.serviceImportExpense > 0);
  assert.ok(negTaxLedger.tileUpkeepExpense > 0);
  assert.ok(negTaxLedger.loanInterestExpense > 0);
});

test('Progression: 20 Milestones, 4-Tier Dev Tree, Non-Adjacent Map Tile Purchase & Phase 4 Save/Load', () => {
  assert.equal(MILESTONES.length, 20);
  assert.equal(MILESTONES[0].cashReward, 25_000);
  assert.equal(MILESTONES[19].cashReward, 500_000);
  assert.equal(getMilestoneForXp(MILESTONES[19].xpRequired), 20);

  // Tier prereq check: cannot unlock Tier 2 dt_solar_battery before Tier 1 dt_power_grid_1
  assert.equal(canUnlockDevNode('dt_solar_battery', new Set(), 5).ok, false);
  assert.equal(canUnlockDevNode('dt_power_grid_1', new Set(), 1).ok, true);

  const graph = new RoadNetworkGraph();
  graph.xp = MILESTONES[1].xpRequired; // Lv2
  const claimed = graph.claimNewlyReachedMilestones();
  assert.equal(claimed.length, 2);
  assert.equal(graph.devPointsAvailable, 1 + 2);
  assert.ok(computeMaxLoanCap(2) > computeMaxLoanCap(0));

  // Unlock Tier 1 + Tier 2
  assert.equal(graph.unlockDevTreeNode('dt_power_grid_1').ok, true);
  assert.equal(graph.unlockDevTreeNode('dt_solar_battery').ok, true);
  assert.equal(graph.devPointsAvailable, 0);

  // Non-adjacent map tile purchase (corner tile (0,0) far from center starter (2..3, 2..3))
  const farCorner = graph.mapTiles.find((t) => t.col === 0 && t.row === 0)!;
  assert.equal(farCorner.owned, false);
  const buy = graph.purchaseMapTiles([farCorner.id]);
  assert.equal(buy.purchased, 1);
  assert.equal(graph.mapTiles.find((t) => t.id === farCorner.id)?.owned, true);

  // Add district, service + upgrade, parking, power line and test export/import round-trip
  const dist = graph.addDistrict('Test District', { x: 0, z: 0 }, 80);
  const svc = graph.addServiceBuilding('elec_wind', { x: 15, y: 10, z: 15 });
  assert.ok(svc.instance);
  assert.equal(graph.upgradeServiceBuilding(svc.instance!.id, 'wind_blade_opt').ok, true);
  assert.ok(graph.addPowerLine({ x: 15, y: 10, z: 15 }, { x: 45, y: 10, z: 15 }).line);
  assert.ok(graph.addParkingLot('surface_lot', { x: 25, z: -15 }).lot);

  const saved = graph.exportSaveData();
  assert.ok(saved.version >= 4);
  const restored = new RoadNetworkGraph();
  assert.equal(restored.importSaveData(saved).ok, true);
  assert.equal(restored.services.length, 1);
  assert.deepEqual(restored.services[0].activeUpgrades, ['wind_blade_opt']);
  assert.equal(restored.powerLines.length, 1);
  assert.equal(restored.parkingLots.length, 1);
  assert.equal(restored.districts.length, 1);
  assert.equal(restored.districts[0].id, dist.id);
  assert.equal(restored.mapTiles.find((t) => t.id === farCorner.id)?.owned, true);
  assert.equal(restored.unlockedDevTreeIds.has('dt_solar_battery'), true);
});
