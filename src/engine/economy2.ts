// === [MODULE: Simulation] ===
// Economy 2.0 経済・財政エンジン：
// - 初期無条件補助金なし、4エンティティ（都市政府・世帯・企業・都市サービス）＋外部接続循環
// - 仮想家主なし・賃借人均等負担、家賃概念式 Rent = (LandValue + (ZoneType × BuildingLevel)) × LotSize × SpaceMultiplier
// - 学歴別住宅税・業種別税（マイナス税率対応）、予算/料金50〜150%、サービス輸入、マップタイル維持費（9枚無料後5〜25%）

import { computeServiceEfficiency, getServiceSpec } from './cityServices';
import { computeMapTileMonthlyUpkeep, getMilestoneSpec } from './progressionTree';
import {
  DistrictZone,
  EconomyLedger,
  EducationLevel,
  MapTile,
  ParkingLot,
  ServiceBudgets,
  ServiceBuildingInstance,
  SpecializedArea,
  TaxRates,
  UtilityFees,
  UtilityNetworkReport,
  ZonedBuilding,
} from './types';

export const DEFAULT_TAX_RATES: TaxRates = {
  residentialByEdu: {
    uneducated: 10,
    poorly_educated: 10,
    educated: 10,
    well_educated: 10,
    highly_educated: 10,
  },
  commercial: 10,
  industrial: 10,
  office: 10,
};

export const DEFAULT_UTILITY_FEES: UtilityFees = {
  electricityFeePercent: 100,
  waterFeePercent: 100,
};

export const EDUCATION_LABELS: Record<EducationLevel, string> = {
  uneducated: '未教育',
  poorly_educated: '初等教育',
  educated: '中等教育',
  well_educated: '高等教育',
  highly_educated: '最先端教育',
};

/**
 * Economy 2.0 家賃概念式：
 * Rent = (LandValue + (ZoneType × BuildingLevel)) × LotSize × SpaceMultiplier
 * 仮想家主は存在せず、建物維持費を全賃借人で均等負担する
 */
export function computeEconomy2RentAndTenantShare(params: {
  landValue: number;
  zoneTypeFactor: number;
  buildingLevel: number;
  lotSizeTiles: number;
  spaceMultiplier: number;
  maintenanceCost: number;
  tenants: number;
}): {
  totalBuildingRent: number;
  rentPerTenant: number;
  maintenanceSharePerTenant: number;
} {
  const totalBuildingRent = Math.round(
    (params.landValue + params.zoneTypeFactor * params.buildingLevel) *
      Math.max(1, params.lotSizeTiles) *
      Math.max(0.5, params.spaceMultiplier)
  );
  const count = Math.max(1, params.tenants);
  return {
    totalBuildingRent,
    rentPerTenant: Math.round(totalBuildingRent / count),
    maintenanceSharePerTenant: Math.round(params.maintenanceCost / count),
  };
}

/**
 * Economy 2.0 月次収支・4エンティティ循環計算
 */
export function computeEconomy2Ledger(params: {
  zonedBuildings: ZonedBuilding[];
  specializedAreas: SpecializedArea[];
  services: ServiceBuildingInstance[];
  parkingLots: ParkingLot[];
  districts: DistrictZone[];
  mapTiles: MapTile[];
  taxRates: TaxRates;
  serviceBudgets: ServiceBudgets;
  utilityFees: UtilityFees;
  utilityReport: UtilityNetworkReport;
  serviceImportEnabled: boolean;
  loanBalance: number;
  populationTotal: number;
  isOvercastWeather: boolean;
}): EconomyLedger {
  const {
    zonedBuildings,
    specializedAreas,
    services,
    parkingLots,
    mapTiles,
    taxRates,
    serviceBudgets,
    utilityFees,
    utilityReport,
    serviceImportEnabled,
    loanBalance,
    populationTotal,
    isOvercastWeather,
  } = params;

  // 1. 住宅税（学歴レベル別、マイナス税率は補助金として支出計上）
  let residentialTaxIncome = 0;
  let commercialTaxIncome = 0;
  let industrialTaxIncome = 0;
  let officeTaxIncome = 0;
  let rentSum = 0;
  let rentCount = 0;

  // 教育カバー率に応じて高学歴比率が変化
  const eduCov = (utilityReport.serviceSummaries.education?.coveragePercent ?? 0) / 100;
  const eduDist: Record<EducationLevel, number> = {
    uneducated: Math.max(0.08, 0.35 - eduCov * 0.22),
    poorly_educated: 0.25,
    educated: 0.22 + eduCov * 0.08,
    well_educated: 0.12 + eduCov * 0.09,
    highly_educated: 0.06 + eduCov * 0.05,
  };

  for (const b of zonedBuildings) {
    rentSum += b.rentPerTenant;
    rentCount++;

    if (b.category === 'residential') {
      const residents = b.households * 2;
      let bTax = 0;
      (Object.keys(eduDist) as EducationLevel[]).forEach((lvl, idx) => {
        const rate = taxRates.residentialByEdu[lvl] ?? 10;
        const wageBase = 18 + idx * 9 + b.level * 3;
        bTax += residents * eduDist[lvl] * wageBase * (rate / 100);
      });
      residentialTaxIncome += bTax;
      // 複合住宅(res_mixed)は1階商業収益あり
      if (b.zoneType === 'res_mixed') {
        commercialTaxIncome += Math.max(1, b.jobs) * 24 * (taxRates.commercial / 100);
      }
    } else if (b.category === 'commercial') {
      commercialTaxIncome += Math.max(1, b.jobs) * (28 + b.level * 6) * (taxRates.commercial / 100);
    } else if (b.category === 'industrial') {
      industrialTaxIncome += Math.max(1, b.jobs) * (32 + b.level * 7) * (taxRates.industrial / 100);
    } else if (b.category === 'office') {
      officeTaxIncome += Math.max(1, b.jobs) * (42 + b.level * 9) * (taxRates.office / 100);
    }
  }

  for (const area of specializedAreas) {
    industrialTaxIncome +=
      area.workers * (24 + area.resourceQuality * 20) * (taxRates.industrial / 100);
  }

  // 2. 電力・水道料金（50%〜150%）および駐車料金・電力輸出収入
  const elecFeeIncome =
    utilityReport.powerConsumedMw * 38 * (utilityFees.electricityFeePercent / 100);
  const waterFeeIncome =
    utilityReport.waterConsumedM3 * 22 * (utilityFees.waterFeePercent / 100);
  const utilityFeeIncome = Math.round(elecFeeIncome + waterFeeIncome);

  const parkingFeeIncome = Math.round(
    parkingLots.reduce((acc, p) => acc + p.occupied * p.feePerHour * 1.4, 0)
  );
  const powerExportIncome = Math.round(utilityReport.powerExportedMw * 46);

  // 3. 都市サービス維持費・従業員給与直接支出
  let serviceUpkeepExpense = 0;
  let employeeSalaryExpense = 0;
  for (const inst of services) {
    const spec = getServiceSpec(inst.specId);
    if (!spec) continue;
    const budget = serviceBudgets[spec.category] ?? 100;
    const { monthlyUpkeep } = computeServiceEfficiency(inst, spec, budget, isOvercastWeather);
    const budgetScale = budget / 100;
    const salaryPart = spec.staffCount * 42 * budgetScale;
    employeeSalaryExpense += salaryPart;
    serviceUpkeepExpense += Math.max(0, monthlyUpkeep * budgetScale - salaryPart * 0.45);
  }
  serviceUpkeepExpense = Math.round(serviceUpkeepExpense);
  employeeSalaryExpense = Math.round(employeeSalaryExpense);

  // 4. サービス輸入（ポリシーON時、人口比例費用・パッシブカバーなし）& 電力輸入
  const anyDistrictImport = params.districts.some((d) => d.policies.serviceImportEnabled);
  const serviceImportActive = serviceImportEnabled || anyDistrictImport;
  const serviceImportExpense = serviceImportActive
    ? Math.round(1400 + populationTotal * 14)
    : 0;
  const powerImportExpense = Math.round(utilityReport.powerImportedMw * 68);

  // 5. マップタイル維持費（最初の9タイル無料・10枚目以降は購入価格の5%〜25%を全購入タイルへ課金）
  const tileUpkeep = computeMapTileMonthlyUpkeep(mapTiles);

  // 6. 融資利息（年利6%〜9%月割り）
  const loanInterestExpense = Math.round((loanBalance * 0.075) / 12);

  // マイナス税率（補助金）は支出へ加算
  const positiveTaxIncome =
    Math.max(0, residentialTaxIncome) +
    Math.max(0, commercialTaxIncome) +
    Math.max(0, industrialTaxIncome) +
    Math.max(0, officeTaxIncome);

  const negativeTaxSubsidy =
    Math.max(0, -residentialTaxIncome) +
    Math.max(0, -commercialTaxIncome) +
    Math.max(0, -industrialTaxIncome) +
    Math.max(0, -officeTaxIncome);

  const monthlyIncome = Math.round(
    positiveTaxIncome + utilityFeeIncome + parkingFeeIncome + powerExportIncome
  );
  const monthlyExpense = Math.round(
    serviceUpkeepExpense +
      employeeSalaryExpense +
      serviceImportExpense +
      powerImportExpense +
      tileUpkeep.monthlyUpkeep +
      loanInterestExpense +
      negativeTaxSubsidy
  );

  // 外部通勤者は所得税・人口・職場統計に算入しない
  const externalCommutersExcluded = Math.round(
    Math.max(0, zonedBuildings.reduce((a, b) => a + b.jobs, 0) - populationTotal * 0.55)
  );

  const avgRent = rentCount > 0 ? Math.round(rentSum / rentCount) : 0;
  const avgTax =
    (taxRates.residentialByEdu.educated + taxRates.commercial + taxRates.industrial + taxRates.office) / 4;
  const householdSavingsAvg = Math.max(
    0,
    Math.round(2400 - avgRent * 2.2 - utilityFees.electricityFeePercent * 3 - avgTax * 22)
  );
  const enterpriseProfitAvg = Math.round(
    1800 + (utilityReport.serviceSummaries.telecom?.coveragePercent ?? 50) * 6 - avgTax * 35
  );

  return {
    monthlyIncome,
    monthlyExpense,
    netBalance: monthlyIncome - monthlyExpense,
    residentialTaxIncome: Math.round(residentialTaxIncome),
    commercialTaxIncome: Math.round(commercialTaxIncome),
    industrialTaxIncome: Math.round(industrialTaxIncome),
    officeTaxIncome: Math.round(officeTaxIncome),
    utilityFeeIncome,
    parkingFeeIncome,
    powerExportIncome,
    serviceUpkeepExpense,
    employeeSalaryExpense,
    serviceImportExpense,
    powerImportExpense,
    tileUpkeepExpense: tileUpkeep.monthlyUpkeep,
    loanInterestExpense,
    householdSavingsAvg,
    enterpriseProfitAvg,
    externalTradeBalance: powerExportIncome - powerImportExpense - serviceImportExpense,
    serviceImportActive,
    rentSampleAverage: avgRent,
    ownedTileCount: tileUpkeep.ownedCount,
    freeTileThreshold: 9,
    tileUpkeepRatePercent: tileUpkeep.upkeepRatePercent,
    externalCommutersExcluded,
  };
}

export function computeMaxLoanCap(milestoneLevel: number): number {
  let cap = 50_000;
  for (let lv = 1; lv <= milestoneLevel; lv++) {
    const sp = getMilestoneSpec(lv);
    if (sp) cap += sp.loanCapAdd;
  }
  return cap;
}
