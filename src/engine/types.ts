// === [MODULE: Simulation & Network Geometry Types] ===
// Phase 1・2・3 全レイヤー共有型定義

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type ClimateType = 'temperate' | 'continental' | 'polar';

export type RoadHierarchy = 'local' | 'collector' | 'arterial' | 'highway';
export type DrawMode =
  | 'straight'
  | 'simpleCurve'
  | 'complexCurve'
  | 'continuous'
  | 'grid'
  | 'replace';
export type ElevationMode = 'ground' | 'elevated' | 'tunnel' | 'cutAndFill' | 'quay';
export type ReplaceAlignment = 'left' | 'center' | 'right';
export type RoundaboutSize = 'small' | 'medium' | 'large';
export type RoundaboutDecoration = 'grass' | 'trees' | 'concrete';

export type ActiveTool =
  | 'road'
  | 'roundabout'
  | 'bulldoze'
  | 'inspect'
  | 'zone'
  | 'terraform'
  | 'vegetation'
  | 'pedestrian'
  | 'surface'
  | 'service'
  | 'parking'
  | 'powerline'
  | 'district'
  | 'economy'
  | 'progression'
  | 'park'
  | 'signature'
  | 'photomode';

export interface RoadUpgrades {
  trees: boolean;
  grass: boolean;
  wideSidewalk: boolean;
  busLane: boolean;
  tram: boolean;
}

export interface RoadTypeSpec {
  id: string;
  hierarchy: RoadHierarchy;
  nameJa: string;
  lanesTotal: number;
  lanesForward: number;
  lanesBackward: number;
  widthMeters: number;
  sidewalkWidth: number;
  speedLimitKmh: number;
  oneWay: boolean;
  hasSidewalk: boolean;
  hasMedian: boolean;
  allowsZoning: boolean;
  allowsIntersections: boolean;
  replaceAllowed: boolean;
  costPerMeter: number;
  initialUnlocked: boolean;
}

export interface RoadNode {
  id: string;
  position: Vec3;
  elevationMode: ElevationMode;
  roundaboutId?: string | null;
}

export interface RoadSegment {
  id: string;
  typeId: string;
  startNodeId: string;
  endNodeId: string;
  p0: Vec3;
  p1: Vec3;
  p2: Vec3;
  p3: Vec3;
  elevationMode: ElevationMode;
  elevationOffset?: number;
  upgrades: RoadUpgrades;
  lengthMeters: number;
  createdAt: number;
}

export interface RoundaboutNode {
  id: string;
  nodeId: string;
  center: Vec3;
  radius: number;
  size: RoundaboutSize;
  decoration: RoundaboutDecoration;
  ringLanes: number;
  speedLimitKmh: number;
}

export interface BuildingLot {
  id: string;
  center: Vec3;
  rotationY: number;
  width: number;
  depth: number;
  zoneType: 'residential' | 'commercial' | 'service';
}

export interface SnapSettings {
  allEnabled: boolean;
  existingGeometry: boolean;
  zoningCellLength: boolean;
  angle90: boolean;
  buildingSides: boolean;
  guidelines: boolean;
  zoneGrid: boolean;
}

export interface KeyBindings {
  panForward: string;
  panBackward: string;
  panLeft: string;
  panRight: string;
  rotateLeft: string;
  rotateRight: string;
  elevateUp: string;
  elevateDown: string;
  togglePause: string;
  speed1: string;
  speed2: string;
  speed3: string;
  bulldoze: string;
  toggleAllSnap: string;
  toggleContours: string;
  cancelTool: string;
}

// === [MODULE: Phase 3 Zoning / Terraforming / Foliage / Paths / Surfaces] ===

export type ZoneTheme = 'na' | 'eu' | 'unthemed';
export type ZoneBrushMode = 'fill' | 'marquee' | 'paint';
export type ZoneCategory = 'residential' | 'commercial' | 'industrial' | 'office' | 'specialized';

export type ZoneSubtypeId =
  | 'res_low'
  | 'res_waterfront'
  | 'res_row'
  | 'res_medium'
  | 'res_high'
  | 'res_low_rent'
  | 'res_mixed'
  | 'com_low'
  | 'com_high'
  | 'ind_manufacturing'
  | 'off_low'
  | 'off_high'
  | 'spec_livestock'
  | 'spec_stone'
  | 'spec_grain'
  | 'spec_forestry'
  | 'spec_vegetables'
  | 'spec_coal'
  | 'spec_ore'
  | 'spec_oil'
  | 'dezone';

export interface ZoneSubtypeSpec {
  id: Exclude<ZoneSubtypeId, 'dezone'>;
  category: ZoneCategory;
  nameJa: string;
  nameEn: string;
  colorHex: string;
  minCols: number;
  maxCols: number;
  minRows: number;
  maxRows: number;
  maxTiles: number;
  taxPerCapita: number;
  baseRentFactor: number;
  pollution: number;
  noise: number;
  requiresWaterfront?: boolean;
  unlockMilestone: number;
  descriptionJa: string;
}

export interface ZoneCell {
  id: string;
  segmentId: string;
  side: 'left' | 'right';
  col: number;
  row: number;
  center: Vec2;
  corners: [Vec2, Vec2, Vec2, Vec2];
  rotationY: number;
  zoneType: Exclude<ZoneSubtypeId, 'dezone'> | null;
  theme: ZoneTheme;
  occupiedLotId: string | null;
  landValue: number;
  groundY: number;
}

export interface ZonedBuilding {
  id: string;
  segmentId: string;
  side: 'left' | 'right';
  startCol: number;
  startRow: number;
  cols: number;
  rows: number;
  center: Vec2;
  baseY: number;
  rotationY: number;
  zoneType: Exclude<ZoneSubtypeId, 'dezone'>;
  category: ZoneCategory;
  theme: ZoneTheme;
  level: 1 | 2 | 3 | 4 | 5;
  condition: number;
  maintenanceCost: number;
  rentPerTenant: number;
  landValue: number;
  households: number;
  jobs: number;
  seed: number;
  wallColor: number;
  roofColor: number;
  windowWarmth: number;
}

export interface SpecializedArea {
  id: string;
  subtype:
    | 'spec_livestock'
    | 'spec_stone'
    | 'spec_grain'
    | 'spec_forestry'
    | 'spec_vegetables'
    | 'spec_coal'
    | 'spec_ore'
    | 'spec_oil';
  center: Vec2;
  radius: number;
  resourceQuality: number;
  workers: number;
  monthlyOutput: number;
}

export type TerraformMode = 'shift' | 'flatten' | 'soften' | 'slope';

export type VegetationSpecies = 'broadleaf' | 'conifer' | 'shrub' | 'flowering' | 'palm';
export type VegetationPlacementMode = 'single' | 'brush';

export interface VegetationItem {
  id: string;
  x: number;
  z: number;
  species: VegetationSpecies;
  theme: ZoneTheme;
  growth: number;
  maxScale: number;
  seed: number;
}

export type PedestrianBridgeStyle = 'standard' | 'cableStayed' | 'tiedArch' | 'coveredModern';

export interface PedestrianPathSegment {
  id: string;
  p0: Vec3;
  p1: Vec3;
  p2: Vec3;
  p3: Vec3;
  elevationMode: ElevationMode;
  bridgeStyle: PedestrianBridgeStyle;
  lengthMeters: number;
}

export type SurfaceType = 'concrete' | 'grass' | 'pavement' | 'sand' | 'tile';

export interface SurfacePatch {
  id: string;
  type: SurfaceType;
  center: Vec2;
  radius: number;
}

export interface Phase3SaveData {
  soilReserve: number;
  zoneTheme: ZoneTheme;
  milestoneLevel: number;
  heightDeltas: Array<[number, number]>;
  zoneCells: ZoneCell[];
  zonedBuildings: ZonedBuilding[];
  specializedAreas: SpecializedArea[];
  vegetation: VegetationItem[];
  pedestrianPaths: PedestrianPathSegment[];
  surfaces: SurfacePatch[];
}

export interface CitySaveData {
  version: number;
  savedAt: string;
  treasury: number;
  xp: number;
  firstRoadBuilt: boolean;
  unlockedRoadIds: string[];
  timeOfDay: number;
  season: Season;
  climate: ClimateType;
  nodes: RoadNode[];
  segments: RoadSegment[];
  roundabouts: RoundaboutNode[];
  buildings: BuildingLot[];
  phase3?: Phase3SaveData;
  phase4?: Phase4SaveData;
  phase5?: Phase5SaveData;
}

// === [MODULE: Phase 4 Traffic AI / Services / Economy 2.0 / Progression] ===

export type AgeGroup = 'teens' | 'adults' | 'seniors';
export type VehicleKind =
  | 'commuter'
  | 'delivery'
  | 'emergency_police'
  | 'emergency_ambulance'
  | 'emergency_fire'
  | 'maintenance'
  | 'bus';

export interface PathCostBreakdown {
  time: number;
  comfort: number;
  money: number;
  behavior: number;
  total: number;
}

export type ParkingFacilityType = 'street' | 'surface_lot' | 'multistory' | 'underground';

export interface ParkingLot {
  id: string;
  type: ParkingFacilityType;
  nameJa: string;
  center: Vec2;
  rotationY: number;
  capacity: number;
  occupied: number;
  feePerHour: number;
  monthlyUpkeep: number;
  roadSegmentId?: string | null;
}

export interface TrafficAccident {
  id: string;
  segmentId: string;
  t: number;
  position: Vec3;
  severity: 1 | 2 | 3;
  blockedLanes: number;
  respondedBy: string[];
  remainingSec: number;
  cause: 'snow' | 'wear' | 'speeding';
}

export interface VehicleAgent {
  id: string;
  kind: VehicleKind;
  ageGroup: AgeGroup;
  originNodeId: string;
  destNodeId: string;
  routeSegmentIds: string[];
  routeDirections: Array<1 | -1>;
  currentSegIdx: number;
  t: number;
  speedKmh: number;
  laneOffset: number;
  yieldingToEmergency: boolean;
  inRoundabout: boolean;
  reroutedFromAccident: boolean;
  parkingId: string | null;
  costBreakdown: PathCostBreakdown;
}

export type TrafficViewMode = 'none' | 'flow' | 'volume';

export interface SegmentTrafficStats {
  segmentId: string;
  volume: number;
  capacity: number;
  flowPercent: number;
  avgSpeedKmh: number;
  roadWearPercent: number;
  snowAccumulation: number;
  hasAccident: boolean;
}

export type ServiceCategory =
  | 'electricity'
  | 'water'
  | 'garbage'
  | 'medical'
  | 'education'
  | 'fire'
  | 'police'
  | 'disaster'
  | 'transit'
  | 'telecom';

export interface ServiceUpgradeSpec {
  id: string;
  nameJa: string;
  cost: number;
  upkeepAdd: number;
  capacityAdd: number;
  efficiencyBonus: number;
  descriptionJa: string;
}

export interface ServiceBuildingSpec {
  id: string;
  category: ServiceCategory;
  nameJa: string;
  buildCost: number;
  monthlyUpkeep: number;
  staffCount: number;
  powerMw: number;
  waterM3: number;
  capacity: number;
  radius: number;
  unlockMilestone: number;
  devTreeNodeId?: string;
  pollutesWater?: boolean;
  isPowerProducer?: boolean;
  isSolar?: boolean;
  isPowerSubstation?: boolean;
  isBattery?: boolean;
  batteryCapacityMwh?: number;
  isWaterIntake?: boolean;
  isSewageOutlet?: boolean;
  upgrades: ServiceUpgradeSpec[];
}

export interface ServiceBuildingInstance {
  id: string;
  specId: string;
  category: ServiceCategory;
  position: Vec3;
  rotationY: number;
  districtId: string | null;
  restrictedToDistrict: boolean;
  activeUpgrades: string[];
  efficiencyPercent: number;
  staffingRate: number;
  loadUsed: number;
  capacityTotal: number;
}

export interface PowerLineEdge {
  id: string;
  p0: Vec3;
  p3: Vec3;
  kind: 'high_voltage' | 'low_voltage';
  capacityMw: number;
  loadMw: number;
  bottlenecked: boolean;
}

export interface ServiceCategorySummary {
  demand: number;
  capacity: number;
  coveragePercent: number;
  avgEfficiency: number;
  buildingCount: number;
}

export interface UtilityNetworkReport {
  powerProducedMw: number;
  powerConsumedMw: number;
  powerBatteryStoredMwh: number;
  powerBatteryCapacityMwh: number;
  powerExportedMw: number;
  powerImportedMw: number;
  powerBottleneckIds: string[];
  waterProducedM3: number;
  waterConsumedM3: number;
  sewageCapacityM3: number;
  waterPollutionRiskPercent: number;
  sickCitizensFromWater: number;
  serviceSummaries: Record<ServiceCategory, ServiceCategorySummary>;
}

export interface DistrictPolicies {
  streetParkingFee: number;
  recycling: boolean;
  speedBumps: boolean;
  heavyTrafficBan: boolean;
  advancedPollutionControl: boolean;
  gatedCommunity: boolean;
  serviceImportEnabled: boolean;
}

export interface DistrictZone {
  id: string;
  name: string;
  colorHex: string;
  center: Vec2;
  radius: number;
  policies: DistrictPolicies;
}

export type EducationLevel =
  | 'uneducated'
  | 'poorly_educated'
  | 'educated'
  | 'well_educated'
  | 'highly_educated';

export interface TaxRates {
  residentialByEdu: Record<EducationLevel, number>;
  commercial: number;
  industrial: number;
  office: number;
}

export type ServiceBudgets = Record<ServiceCategory, number>;

export interface UtilityFees {
  electricityFeePercent: number;
  waterFeePercent: number;
}

export interface LoanEntry {
  id: string;
  label: string;
  principal: number;
  interestRateAnnual: number;
  remaining: number;
  active: boolean;
}

export interface EconomyLedger {
  monthlyIncome: number;
  monthlyExpense: number;
  netBalance: number;
  residentialTaxIncome: number;
  commercialTaxIncome: number;
  industrialTaxIncome: number;
  officeTaxIncome: number;
  utilityFeeIncome: number;
  parkingFeeIncome: number;
  powerExportIncome: number;
  serviceUpkeepExpense: number;
  employeeSalaryExpense: number;
  serviceImportExpense: number;
  powerImportExpense: number;
  tileUpkeepExpense: number;
  loanInterestExpense: number;
  householdSavingsAvg: number;
  enterpriseProfitAvg: number;
  externalTradeBalance: number;
  serviceImportActive: boolean;
  rentSampleAverage: number;
  ownedTileCount: number;
  freeTileThreshold: number;
  tileUpkeepRatePercent: number;
  externalCommutersExcluded: number;
}

export interface MilestoneSpec {
  level: number;
  nameJa: string;
  xpRequired: number;
  cashReward: number;
  devPointsAdd: number;
  devPointsCumulative: number;
  tilePermitsAdd: number;
  tilePermitsCumulative: number;
  loanCapAdd: number;
  unlocksJa: string[];
}

export interface DevTreeNode {
  id: string;
  category: 'roads' | 'electricity' | 'water' | 'services' | 'transport';
  tier: 1 | 2 | 3 | 4;
  costPoints: 1 | 2 | 4 | 8;
  nameJa: string;
  descriptionJa: string;
  prereqIds: string[];
}

export interface MapTile {
  id: string;
  col: number;
  row: number;
  center: Vec2;
  sizeMeters: number;
  buildableRatio: number;
  resources: {
    water: number;
    forest: number;
    ore: number;
    oil: number;
    fertile: number;
    groundwater: number;
  };
  price: number;
  owned: boolean;
  isStarter: boolean;
}

export interface Phase4SaveData {
  devPointsAvailable: number;
  devPointsSpent: number;
  unlockedDevTreeIds: string[];
  claimedMilestones: number[];
  loanBalance: number;
  taxRates: TaxRates;
  serviceBudgets: ServiceBudgets;
  utilityFees: UtilityFees;
  serviceImportEnabled: boolean;
  streetParkingFeeDefault: number;
  services: ServiceBuildingInstance[];
  powerLines: PowerLineEdge[];
  parkingLots: ParkingLot[];
  districts: DistrictZone[];
  ownedTileIds: string[];
}

// === [MODULE: Phase 5 Complete HUD / 33 Infoviews / Climate / Disasters / Photo Mode] ===

export type InfoviewId =
  | 'none'
  | 'electricity'
  | 'water'
  | 'sewage'
  | 'healthcare'
  | 'deathcare'
  | 'garbage'
  | 'education_elementary'
  | 'education_high'
  | 'education_college'
  | 'education_university'
  | 'fire_rescue'
  | 'police'
  | 'disaster_control'
  | 'parks_recreation'
  | 'telecom'
  | 'post'
  | 'public_transit'
  | 'parking'
  | 'traffic_flow'
  | 'traffic_volume'
  | 'happiness'
  | 'land_value'
  | 'population_density'
  | 'wealth'
  | 'zones'
  | 'natural_resources'
  | 'fertile_land'
  | 'forestry'
  | 'ore_oil'
  | 'ground_pollution'
  | 'air_pollution'
  | 'water_pollution'
  | 'noise_pollution'
  | 'wind'
  | 'water_flow';

export type InfoviewVisualMode =
  | 'good_bad'
  | 'concentration'
  | 'wind_arrows'
  | 'water_flow_arrows'
  | 'traffic_flow'
  | 'traffic_volume'
  | 'zones';

export interface InfoviewSpec {
  id: Exclude<InfoviewId, 'none'>;
  category: 'utility' | 'service' | 'traffic' | 'city' | 'resource' | 'pollution' | 'flow';
  labelJa: string;
  visualMode: InfoviewVisualMode;
  legendLowJa: string;
  legendHighJa: string;
  descriptionJa: string;
}

export interface RciDemand {
  resLow: number; // 0..100
  resMedium: number;
  resHigh: number;
  commercial: number;
  industrial: number;
  office: number;
}

export interface CityWarning {
  id: string;
  severity: 'warn' | 'critical';
  category: string;
  messageJa: string;
  actionTool?: ActiveTool;
}

export interface ChirperMessage {
  id: string;
  author: string;
  handle: string;
  sentiment: 'positive' | 'neutral' | 'negative';
  textJa: string;
  dateLabel: string;
  likes: number;
}

export interface NotificationItem {
  id: string;
  level: 'info' | 'warn' | 'critical' | 'milestone';
  titleJa: string;
  detailJa: string;
  dateLabel: string;
}

export interface EventJournalEntry {
  id: string;
  kind: 'milestone' | 'disaster' | 'economy' | 'policy' | 'traffic' | 'construction';
  titleJa: string;
  detailJa: string;
  dateLabel: string;
}

export interface FollowedCitizen {
  id: string;
  name: string;
  ageGroup: AgeGroup;
  education: EducationLevel;
  homeBuildingId: string | null;
  jobLabel: string;
  happinessPercent: number;
  happinessBreakdown: Array<{ labelJa: string; delta: number }>;
  activityJa: string;
  following: boolean;
}

export type DisasterType = 'forest_fire' | 'hailstorm' | 'tornado';

export interface ActiveDisaster {
  id: string;
  type: DisasterType;
  nameJa: string;
  center: Vec2;
  radius: number;
  intensity: number; // 0.2..1.0
  remainingSec: number;
  totalSec: number;
  mitigationPercent: number;
  repairCostTotal: number;
  shelteredCitizens: number;
  velocityX: number;
  velocityZ: number;
}

export interface WeatherState {
  effectiveSeason: Season;
  southernHemisphereInverted: boolean;
  temperatureC: number;
  isOvercast: boolean;
  solarMultiplier: number; // 0.75 on overcast, 1.0 clear
  heatingCoolingPowerMultiplier: number;
  leisurePreference: 'outdoor' | 'indoor' | 'mixed';
  windDirDeg: number;
  windSpeedMs: number;
  conditionLabelJa: string;
}

export interface PhotoModeSettings {
  enabled: boolean;
  exposure: number; // 0.6..1.6
  saturation: number; // 0.5..1.6
  contrast: number; // 0.7..1.4
  vignette: number; // 0..0.8
  fov: number; // 30..75
  timeFreeze: boolean;
}

export interface LandmarkPlacement {
  id: string;
  kind: 'park' | 'signature';
  nameJa: string;
  center: Vec3;
  radius: number;
  happinessBonus: number;
  landValueBonus: number;
  monthlyUpkeep: number;
}

export interface SelectedEntityRef {
  kind: 'building' | 'service' | 'vehicle' | 'citizen';
  id: string;
}

export interface Phase5SaveData {
  simDay: number;
  simMonth: number;
  simYear: number;
  southernHemisphere: boolean;
  weatherOverride: 'auto' | 'clear' | 'overcast';
  activeInfoviewId: InfoviewId;
  landmarks: LandmarkPlacement[];
  chirper: ChirperMessage[];
  notifications: NotificationItem[];
  eventJournal: EventJournalEntry[];
  followedCitizens: FollowedCitizen[];
  totalDisasterRepairPaid: number;
}


