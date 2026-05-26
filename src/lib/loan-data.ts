export type Bank = {
  id: string;
  dbId?: string;
  name: string;
  shortName: string;
  bankType: BankType;
  logo: string; // emoji or initials background
  color: string;
  roi: number; // base annual interest %
  roiType: "Floating" | "Fixed" | "Hybrid";
  processingFeePct: number;
  processingFeeMin: number;
  processingFeeMax: number;
  maxTenureYears: number;
  maxFoirPct: number;
  minSalariedVintageYears: number;
  minBusinessVintageYears: number;
  foreclosureChargesPct: number;
  prepaymentChargesPct: number;
  insuranceRequired: boolean;
  approvalDays: number;
  hiddenCharges: { label: string; amount: string }[];
  perks: string[];
  roiTiers?: RoiTier[];
};

export type BankType = "psu" | "private" | "nbfc" | "cooperative";
export type BankTypeFilter = BankType | "all";

export const BANK_TYPE_OPTIONS: { value: BankTypeFilter; label: string; shortLabel: string }[] = [
  { value: "all", label: "All lenders", shortLabel: "All" },
  { value: "psu", label: "PSU bank", shortLabel: "PSU" },
  { value: "private", label: "Private bank", shortLabel: "Private" },
  { value: "nbfc", label: "NBFC", shortLabel: "NBFC" },
  { value: "cooperative", label: "Co-operative bank", shortLabel: "Co-op" },
];

export function getBankTypeLabel(value: BankTypeFilter | string | null | undefined) {
  return BANK_TYPE_OPTIONS.find((option) => option.value === value)?.label ?? "Private bank";
}

export function normalizeBankType(value: unknown): BankType {
  const raw = String(value ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "-");
  if (raw === "psu" || raw === "public" || raw === "public-sector" || raw === "public-sector-bank") return "psu";
  if (raw === "nbfc" || raw === "hfc" || raw === "housing-finance") return "nbfc";
  if (raw === "cooperative" || raw === "co-operative" || raw === "co-op" || raw === "coop") return "cooperative";
  return "private";
}

export function inferBankType(bank: Pick<Bank, "id" | "name" | "shortName"> & { bankType?: BankType | string | null }): BankType {
  if (bank.bankType) return normalizeBankType(bank.bankType);
  const text = `${bank.id} ${bank.name} ${bank.shortName}`.toLowerCase();
  if (/\b(?:sbi|state bank|pnb|punjab national|central bank|cbi|canara|baroda|bob|union bank|uco|indian bank|bank of india|boi|bank of maharashtra|punjab and sind|iob|indian overseas)\b/.test(text)) {
    return "psu";
  }
  if (/\b(?:bajaj|tata capital|piramal|lic housing|hfc|iifl|chola|mahindra finance|aditya birla|housing finance|finserv|finance|capital)\b/.test(text)) {
    return "nbfc";
  }
  if (/\b(?:co-op|coop|cooperative|co-operative|saraswat|cosmos|shamrao|svc)\b/.test(text)) {
    return "cooperative";
  }
  return "private";
}

export function filterBanksByType<T extends Pick<Bank, "id" | "name" | "shortName"> & { bankType?: BankType | string | null }>(
  banks: T[],
  filter: BankTypeFilter,
): T[] {
  if (filter === "all") return banks;
  return banks.filter((bank) => inferBankType(bank) === filter);
}

export function defaultMaxFoirPct(bankType: BankType | string | null | undefined): number {
  switch (normalizeBankType(bankType)) {
    case "psu":
      return 60;
    case "nbfc":
      return 65;
    case "cooperative":
      return 50;
    case "private":
    default:
      return 55;
  }
}

export function normalizeFoirPct(value: unknown, fallback = 55): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.round(Math.min(80, Math.max(20, n)) * 100) / 100;
}

export function defaultVintageCriteria(bankType: BankType | string | null | undefined) {
  switch (normalizeBankType(bankType)) {
    case "nbfc":
      return { salaried: 1, business: 2 };
    case "cooperative":
      return { salaried: 2, business: 3 };
    case "psu":
      return { salaried: 2, business: 3 };
    case "private":
    default:
      return { salaried: 2, business: 3 };
  }
}

export function normalizeVintageYears(value: unknown, fallback = 0): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.round(Math.min(50, n) * 12) / 12;
}

export function vintageYearsToMonths(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(600, Math.max(0, Math.round(n * 12)));
}

export function splitVintageYears(value: unknown): { years: number; months: number } {
  const totalMonths = vintageYearsToMonths(value);
  return {
    years: Math.floor(totalMonths / 12),
    months: totalMonths % 12,
  };
}

export function vintageYearsFromParts(years: unknown, months: unknown): number {
  const safeYears = Math.max(0, Math.floor(Number(years) || 0));
  const safeMonths = Math.min(11, Math.max(0, Math.floor(Number(months) || 0)));
  return normalizeVintageYears((safeYears * 12 + safeMonths) / 12);
}

export function formatVintageYears(value: unknown, empty = "--"): string {
  const { years, months } = splitVintageYears(value);
  if (!years && !months) return empty;
  if (years && months) return `${years} yr ${months} mo`;
  if (years) return `${years} yr`;
  return `${months} mo`;
}

// Standard government charges applied to all banks.
export function ensureDefaultGovernmentCharges(charges: { label: string; amount: string }[]) {
  const normalized = [...charges];
  const existing = new Set(charges.map((c) => c.label.toLowerCase().trim()));

  const stampIndex = normalized.findIndex((c) => c.label.toLowerCase().trim() === "stamp duty");
  if (stampIndex >= 0) {
    normalized[stampIndex] = { ...normalized[stampIndex], amount: "0.30%" };
  } else {
    normalized.push({ label: "Stamp duty", amount: "0.30%" });
  }

  if (!existing.has("noi charges") && !existing.has("noi charges (govt)")) {
    normalized.push({ label: "NOI charges (Govt)", amount: "₹17,500" });
  }

  return normalized;
}

// Each tier: if minScore <= creditScore <= maxScore (maxScore optional), ROI = roi.
// When multiple tiers match, the one with the highest minScore wins.
export type RoiTier = { minScore: number; maxScore?: number; roi: number };

function tierMatches(t: RoiTier, score: number) {
  if (score < t.minScore) return false;
  if (Number.isFinite(t.maxScore as number) && score > (t.maxScore as number)) return false;
  return true;
}

export function effectiveRoi(bank: Pick<Bank, "roi" | "roiTiers">, creditScore: number): number {
  const tiers = (bank.roiTiers ?? []).filter((t) => Number.isFinite(t.minScore) && Number.isFinite(t.roi));
  if (tiers.length === 0 || !creditScore) return bank.roi;
  const sorted = [...tiers].sort((a, b) => b.minScore - a.minScore);
  const match = sorted.find((t) => tierMatches(t, creditScore));
  return match ? match.roi : bank.roi;
}

export const BANKS: Bank[] = [
  {
    id: "sbi",
    name: "State Bank of India",
    shortName: "SBI",
    bankType: "psu",
    logo: "SBI",
    color: "#22409A",
    roi: 8.5,
    roiType: "Floating",
    processingFeePct: 0.35,
    processingFeeMin: 2000,
    processingFeeMax: 10000,
    maxTenureYears: 30,
    maxFoirPct: 60,
    minSalariedVintageYears: 2,
    minBusinessVintageYears: 3,
    foreclosureChargesPct: 0,
    prepaymentChargesPct: 0,
    insuranceRequired: false,
    approvalDays: 7,
    hiddenCharges: [
      { label: "Legal & valuation", amount: "₹3,500" },
      { label: "CERSAI charge", amount: "₹100" },
      { label: "Stamp duty", amount: "0.30%" },
      { label: "NOI charges (Govt)", amount: "₹17,500" },
    ],
    perks: ["No prepayment fee", "Women borrower discount 0.05%"],
  },
  {
    id: "hdfc",
    name: "HDFC Bank",
    shortName: "HDFC",
    bankType: "private",
    logo: "HDFC",
    color: "#ED232A",
    roi: 8.7,
    roiType: "Floating",
    processingFeePct: 0.5,
    processingFeeMin: 3000,
    processingFeeMax: 11800,
    maxTenureYears: 30,
    maxFoirPct: 55,
    minSalariedVintageYears: 2,
    minBusinessVintageYears: 3,
    foreclosureChargesPct: 0,
    prepaymentChargesPct: 0,
    insuranceRequired: true,
    approvalDays: 5,
    hiddenCharges: [
      { label: "Documentation", amount: "₹2,500" },
      { label: "Property insurance", amount: "₹8,000/yr" },
      { label: "Stamp duty", amount: "0.30%" },
      { label: "NOI charges (Govt)", amount: "₹17,500" },
    ],
    perks: ["Doorstep service", "Pre-approved offers in 60s"],
  },
  {
    id: "icici",
    name: "ICICI Bank",
    shortName: "ICICI",
    bankType: "private",
    logo: "ICICI",
    color: "#F37920",
    roi: 8.75,
    roiType: "Floating",
    processingFeePct: 0.5,
    processingFeeMin: 5000,
    processingFeeMax: 15000,
    maxTenureYears: 30,
    maxFoirPct: 55,
    minSalariedVintageYears: 2,
    minBusinessVintageYears: 3,
    foreclosureChargesPct: 0,
    prepaymentChargesPct: 0,
    insuranceRequired: false,
    approvalDays: 6,
    hiddenCharges: [
      { label: "Legal fee", amount: "₹3,000" },
      { label: "MOD/MOE", amount: "₹2,000" },
      { label: "Stamp duty", amount: "0.30%" },
      { label: "NOI charges (Govt)", amount: "₹17,500" },
    ],
    perks: ["iMobile loan tracking", "Top-up loan eligibility"],
  },
  {
    id: "axis",
    name: "Axis Bank",
    shortName: "Axis",
    bankType: "private",
    logo: "AXIS",
    color: "#97144D",
    roi: 8.9,
    roiType: "Hybrid",
    processingFeePct: 1.0,
    processingFeeMin: 10000,
    processingFeeMax: 25000,
    maxTenureYears: 30,
    maxFoirPct: 60,
    minSalariedVintageYears: 1.5,
    minBusinessVintageYears: 2,
    foreclosureChargesPct: 0,
    prepaymentChargesPct: 0,
    insuranceRequired: true,
    approvalDays: 8,
    hiddenCharges: [
      { label: "Legal & technical", amount: "₹5,500" },
      { label: "CERSAI", amount: "₹100" },
      { label: "Stamp duty", amount: "0.30%" },
      { label: "NOI charges (Govt)", amount: "₹17,500" },
    ],
    perks: ["Asha home loan for low income", "Step-up EMI option"],
  },
  {
    id: "bob",
    name: "Bank of Baroda",
    shortName: "BoB",
    bankType: "psu",
    logo: "BoB",
    color: "#F7941D",
    roi: 8.4,
    roiType: "Floating",
    processingFeePct: 0.25,
    processingFeeMin: 1500,
    processingFeeMax: 7500,
    maxTenureYears: 30,
    maxFoirPct: 60,
    minSalariedVintageYears: 2,
    minBusinessVintageYears: 3,
    foreclosureChargesPct: 0,
    prepaymentChargesPct: 0,
    insuranceRequired: false,
    approvalDays: 10,
    hiddenCharges: [
      { label: "Inspection", amount: "₹2,000" },
      { label: "Documentation", amount: "₹1,500" },
      { label: "Stamp duty", amount: "0.30%" },
      { label: "NOI charges (Govt)", amount: "₹17,500" },
    ],
    perks: ["Lowest processing fee", "PMAY subsidy support"],
  },
].map((bank) => ({
  ...bank,
  hiddenCharges: ensureDefaultGovernmentCharges(bank.hiddenCharges),
}));

export type EligibilityInput = {
  monthlyIncome: number;
  existingEmi: number;
  creditScore: number;
  age: number;
  employmentType: "Salaried" | "Self-employed" | "Business";
  serviceVintageYears: number;
  businessVintageYears: number;
  propertyValue: number;
  downPayment: number;
  city: string;
};

export type EligibilityResult = {
  eligibleAmount: number;
  approvalProbability: number;
  dti: number;
  affordableEmi: number;
  recommendedTenure: number;
  monthlyIncome: number;
  existingEmi: number;
  foirLimit: number;
  currentFoir: number;
  employmentType: "Salaried" | "Self-employed" | "Business";
  serviceVintageYears: number;
  businessVintageYears: number;
};

export function calculateEligibility(i: EligibilityInput): EligibilityResult {
  const monthlyIncome = Math.max(0, Number(i.monthlyIncome) || 0);
  const existingEmi = Math.max(0, Number(i.existingEmi) || 0);
  const serviceVintageYears = normalizeVintageYears(i.serviceVintageYears);
  const businessVintageYears = normalizeVintageYears(i.businessVintageYears);
  const age = Math.max(0, Number(i.age) || 0);
  const propertyValue = Math.max(0, Number(i.propertyValue) || 0);
  const downPayment = Math.max(0, Number(i.downPayment) || 0);

  // FOIR: banks assess fixed obligations as a percentage of net monthly income.
  const foirLimit = monthlyIncome > 80000 ? 65 : monthlyIncome > 40000 ? 55 : 50;
  const foir = foirLimit / 100;
  const affordableEmi = Math.max(0, monthlyIncome * foir - existingEmi);
  const tenure = Math.min(30, Math.max(10, 60 - age));
  const r = 0.087 / 12;
  const n = tenure * 12;
  const eligibleByEmi = affordableEmi > 0 ? (affordableEmi * (Math.pow(1 + r, n) - 1)) / (r * Math.pow(1 + r, n)) : 0;
  const ltv = i.employmentType === "Salaried" ? 0.8 : 0.75;
  const hasPropertyValue = propertyValue > 0;
  const eligibleByProperty = hasPropertyValue ? Math.max(0, propertyValue * ltv) : Infinity;
  const requested = hasPropertyValue ? Math.max(0, propertyValue - downPayment) : Infinity;
  const eligibleAmount = Math.min(eligibleByEmi, eligibleByProperty, requested || Infinity);

  let probability = 50;
  if (i.creditScore >= 800) probability += 30;
  else if (i.creditScore >= 750) probability += 22;
  else if (i.creditScore >= 700) probability += 12;
  else if (i.creditScore >= 650) probability += 2;
  else probability -= 15;
  if (i.employmentType === "Salaried") probability += 8;
  if (monthlyIncome > 0 && existingEmi / monthlyIncome > 0.4) probability -= 15;
  if (hasPropertyValue && downPayment / propertyValue >= 0.25) probability += 8;
  probability = Math.max(5, Math.min(98, probability));

  const dti = monthlyIncome > 0 ? (existingEmi + affordableEmi) / monthlyIncome : 0;
  const currentFoir = monthlyIncome > 0 ? existingEmi / monthlyIncome : 0;

  return {
    eligibleAmount: Math.round(eligibleAmount),
    approvalProbability: Math.round(probability),
    dti: Math.round(dti * 100),
    affordableEmi: Math.round(affordableEmi),
    recommendedTenure: tenure,
    monthlyIncome: Math.round(monthlyIncome),
    existingEmi: Math.round(existingEmi),
    foirLimit: Math.round(foirLimit),
    currentFoir: Math.round(currentFoir * 100),
    employmentType: i.employmentType || "Salaried",
    serviceVintageYears,
    businessVintageYears,
  };
}

export function principalForEligibility(eligibleAmount: number, propertyValue: number, downPayment: number): number {
  const safeEligible = Math.max(0, Number(eligibleAmount) || 0);
  const safeProperty = Math.max(0, Number(propertyValue) || 0);
  const safeDownPayment = Math.max(0, Number(downPayment) || 0);
  const requested = safeProperty > 0 ? Math.max(0, safeProperty - safeDownPayment) : safeEligible;
  return Math.max(0, Math.min(safeEligible, requested || safeEligible));
}

export function calcEMI(principal: number, annualRate: number, years: number): number {
  if (principal <= 0 || years <= 0) return 0;
  const r = annualRate / 100 / 12;
  const n = years * 12;
  if (r === 0) return principal / n;
  return (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
}

export function formatINR(n: number): string {
  if (!isFinite(n)) return "₹0";
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)} Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(2)} L`;
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

export type ScoreBreakdown = {
  roiScore: number;
  feeScore: number;
  speedScore: number;
  probScore: number;
  foirScore: number;
  stabilityScore: number;
  weightedRoi: number;
  weightedFee: number;
  weightedSpeed: number;
  weightedProb: number;
  weightedFoir: number;
  weightedStability: number;
  rawScore: number;
  approvalProbability: number;
};

export type BankOffer = Bank & {
  emi: number;
  totalPayable: number;
  totalInterest: number;
  processingFee: number;
  aiScore: number;
  eligibleHere: boolean;
  foirPercent: number;
  foirLimitPct: number;
  foirEligible: boolean;
  stabilityType: "service" | "business";
  stabilityVintageYears: number;
  stabilityRequiredYears: number;
  stabilityEligible: boolean;
  stabilityKnown: boolean;
  scoreBreakdown: ScoreBreakdown;
  baseRoi: number;
  appliedTier?: RoiTier;
};

export function rankOffers(
  banks: Bank[],
  principal: number,
  tenureYears: number,
  eligibility: EligibilityResult,
  creditScore = 0,
): BankOffer[] {
  return banks
    .map((b) => {
      const baseRoi = b.roi;
      const roi = effectiveRoi(b, creditScore);
      const appliedTier =
        roi !== baseRoi
          ? [...(b.roiTiers ?? [])]
              .sort((a, c) => c.minScore - a.minScore)
              .find((t) => creditScore >= t.minScore && (!Number.isFinite(t.maxScore as number) || creditScore <= (t.maxScore as number)))
          : undefined;
      const emi = calcEMI(principal, roi, tenureYears);
      const totalPayable = emi * tenureYears * 12;
      const totalInterest = totalPayable - principal;
      const foirLimitPct = normalizeFoirPct(b.maxFoirPct, eligibility.foirLimit || defaultMaxFoirPct(b.bankType));
      const monthlyIncome = Math.max(0, Number(eligibility.monthlyIncome) || 0);
      const existingEmi = Math.max(0, Number(eligibility.existingEmi) || 0);
      const foirPercent = monthlyIncome > 0 ? ((existingEmi + emi) / monthlyIncome) * 100 : 0;
      const foirEligible = monthlyIncome <= 0 || foirPercent <= foirLimitPct;
      const foirOverBy = Math.max(0, foirPercent - foirLimitPct);
      const foirHeadroom = Math.max(0, foirLimitPct - foirPercent);
      const foirScore = monthlyIncome > 0
        ? Math.max(0, Math.min(10, 5 + foirHeadroom * 0.25 - foirOverBy * 1.5))
        : 5;
      const isSalaried = eligibility.employmentType === "Salaried";
      const defaultVintage = defaultVintageCriteria(b.bankType);
      const stabilityType = isSalaried ? "service" : "business";
      const stabilityVintageYears = normalizeVintageYears(
        isSalaried ? eligibility.serviceVintageYears : eligibility.businessVintageYears,
      );
      const stabilityRequiredYears = normalizeVintageYears(
        isSalaried ? b.minSalariedVintageYears : b.minBusinessVintageYears,
        isSalaried ? defaultVintage.salaried : defaultVintage.business,
      );
      const stabilityKnown = stabilityVintageYears > 0;
      const stabilityEligible = !stabilityKnown || stabilityVintageYears >= stabilityRequiredYears;
      const stabilityGap = stabilityVintageYears - stabilityRequiredYears;
      const stabilityScore = !stabilityKnown
        ? 5
        : Math.max(0, Math.min(10, 6 + stabilityGap * (stabilityGap >= 0 ? 1.5 : 3)));
      const processingFee = Math.min(
        b.processingFeeMax,
        Math.max(b.processingFeeMin, (principal * b.processingFeePct) / 100),
      );
      const roiScore = Math.max(0, (12 - roi)) * 10;
      const feeScore = Math.max(0, 10 - (processingFee / Math.max(principal, 1)) * 1000);
      const speedScore = Math.max(0, 10 - b.approvalDays / 2);
      const probScore = eligibility.approvalProbability / 10;
      const rawScore =
        roiScore * 6 +
        feeScore * 1.5 +
        speedScore * 1 +
        probScore * 1.5 +
        foirScore * 2 +
        stabilityScore * 1.5 -
        (foirEligible ? 0 : 20) -
        (stabilityEligible ? 0 : 15);
      const aiScore = Math.round(Math.max(0, Math.min(100, rawScore / 4)));
      return {
        ...b,
        roi,
        baseRoi,
        appliedTier,
        emi,
        totalPayable,
        totalInterest,
        processingFee,
        aiScore,
        eligibleHere: principal <= eligibility.eligibleAmount * 1.05 && foirEligible && stabilityEligible,
        foirPercent: Math.round(foirPercent),
        foirLimitPct,
        foirEligible,
        stabilityType,
        stabilityVintageYears,
        stabilityRequiredYears,
        stabilityEligible,
        stabilityKnown,
        scoreBreakdown: {
          roiScore,
          feeScore,
          speedScore,
          probScore,
          foirScore,
          stabilityScore,
          weightedRoi: roiScore * 6,
          weightedFee: feeScore * 1.5,
          weightedSpeed: speedScore * 1,
          weightedProb: probScore * 1.5,
          weightedFoir: foirScore * 2,
          weightedStability: stabilityScore * 1.5,
          rawScore,
          approvalProbability: eligibility.approvalProbability,
        },
      };
    })
    .sort((a, b) => {
      if (a.eligibleHere !== b.eligibleHere) return Number(b.eligibleHere) - Number(a.eligibleHere);
      if (a.roi !== b.roi) return a.roi - b.roi;
      if (a.totalInterest !== b.totalInterest) return a.totalInterest - b.totalInterest;
      return b.aiScore - a.aiScore;
    });
}

