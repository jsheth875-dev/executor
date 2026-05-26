import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Calculator, PiggyBank, Sparkles } from "lucide-react";
import { MobileShell } from "@/components/MobileShell";
import { useAuth } from "@/lib/auth-store";
import { useProfile } from "@/lib/loan-store";
import { formatINR, principalForEligibility } from "@/lib/loan-data";

export const Route = createFileRoute("/sip-calculator")({
  validateSearch: (s: Record<string, unknown>) => ({
    amount: readPositiveAmount(s.amount),
  }),
  head: () => ({ meta: [{ title: "SIP Loan Closure - LoanMatch AI" }] }),
  component: SipCalculatorPage,
});

type SavedBtLoan = {
  bankName?: string;
  outstanding?: number | null;
  tenureYears?: number | null;
  roi?: number | null;
  savedAt?: string;
};

function readPositiveAmount(value: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount) : undefined;
}

function SipCalculatorPage() {
  const search = Route.useSearch();
  const { user } = useAuth();
  const { profile, eligibility } = useProfile();
  const savedBtLoan = useMemo(() => readSavedBtLoan(user?.id), [user?.id]);
  const savedOutstanding = useMemo(() => readSavedOutstanding(user?.id), [user?.id]);
  const eligibilityAmount = principalForEligibility(
    eligibility.eligibleAmount,
    profile.propertyValue,
    profile.downPayment,
  );
  const btOutstanding = readPositiveAmount(savedBtLoan?.outstanding);
  const localOutstanding = readPositiveAmount(savedOutstanding);
  const linkedAmount = readPositiveAmount(search.amount);
  const freshEligibilityAmount = readPositiveAmount(eligibilityAmount || eligibility.eligibleAmount);
  const sourceAmount =
    btOutstanding ?? localOutstanding ?? linkedAmount ?? freshEligibilityAmount ?? 1_000_000;
  const sourceLabel = btOutstanding || localOutstanding ? "Balance transfer loan" : "Eligibility estimate";
  const defaultTargetAmount = Math.round(sourceAmount);

  const [targetAmount, setTargetAmount] = useState(defaultTargetAmount);
  const [years, setYears] = useState(10);
  const [expectedReturn, setExpectedReturn] = useState(12);
  const userEditedTarget = useRef(false);

  useEffect(() => {
    if (userEditedTarget.current) return;
    setTargetAmount(defaultTargetAmount);
  }, [defaultTargetAmount]);

  function handleTargetAmountChange(value: number) {
    userEditedTarget.current = true;
    setTargetAmount(value);
  }

  const plan = calculateSipPlan(targetAmount, years, expectedReturn);

  return (
    <MobileShell>
      <header className="px-5 pb-4 pt-8">
        <Link
          to="/"
          className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-card"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">SIP planner</p>
        <h1 className="mt-1 font-display text-2xl font-bold">Close loan in 10 years</h1>
      </header>

      <section className="px-5">
        <div className="sip-closure-banner relative overflow-hidden rounded-2xl border p-4 text-white shadow-glow">
          <div className="sip-closure-grid" />
          <div className="sip-closure-orbit" />
          <div className="relative z-10">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/68">
                  {sourceLabel}
                </p>
                <p className="mt-1 font-display text-[34px] font-extrabold leading-none">
                  {formatINR(plan.monthlySip)}
                </p>
                <p className="mt-1.5 text-xs font-semibold text-white/78">monthly SIP needed</p>
              </div>
              <span className="grid h-12 w-12 flex-shrink-0 place-items-center rounded-2xl bg-white/16 text-white backdrop-blur">
                <PiggyBank className="h-6 w-6" />
              </span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2">
              <PlanStat label="Target" value={formatINR(targetAmount)} />
              <PlanStat label="Years" value={`${years}Y`} />
              <PlanStat label="ROI" value={`${expectedReturn}%`} />
            </div>
          </div>
        </div>
      </section>

      <section className="mt-5 space-y-3 px-5">
        <NumField label="Loan amount to close" value={targetAmount} onChange={handleTargetAmountChange} />
        <div className="grid grid-cols-2 gap-3">
          <NumField label="SIP years" value={years} onChange={setYears} suffix="yrs" />
          <NumField
            label="Expected SIP ROI"
            value={expectedReturn}
            onChange={setExpectedReturn}
            suffix="p.a."
          />
        </div>
      </section>

      <section className="mt-5 px-5">
        <div className="rounded-3xl border border-border bg-card p-4 shadow-card">
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-2xl bg-primary/10 text-primary">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-display text-base font-bold">Calculation</h2>
              <p className="text-xs text-muted-foreground">
                Future value target using monthly SIP compounding.
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <Detail label="Monthly SIP" value={formatINR(plan.monthlySip)} />
            <Detail label="Total invested" value={formatINR(plan.totalInvested)} />
            <Detail label="Estimated gains" value={formatINR(plan.estimatedGains)} />
            <Detail label="Target maturity" value={formatINR(plan.targetAmount)} />
          </div>

          {savedBtLoan?.roi ? (
            <p className="mt-4 rounded-2xl bg-secondary px-3 py-2 text-xs font-medium text-muted-foreground">
              Current loan ROI from balance transfer page:{" "}
              <span className="font-bold text-foreground">{savedBtLoan.roi}%</span>
            </p>
          ) : null}
        </div>
      </section>

      <section className="mt-5 px-5 pb-5">
        <Link
          to="/calculator"
          search={{ tab: "SIP" } as never}
          className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-primary px-4 text-sm font-bold text-primary-foreground shadow-soft"
        >
          <Calculator className="h-4 w-4" />
          Open full SIP calculator
        </Link>
      </section>
    </MobileShell>
  );
}

function NumField({
  label,
  value,
  onChange,
  suffix,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  suffix?: string;
}) {
  return (
    <label className="block rounded-2xl border border-border bg-card px-4 py-3 shadow-card">
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
      <div className="flex items-center gap-2">
        <input
          type="number"
          value={value}
          onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
          className="w-full bg-transparent font-display text-lg font-bold focus:outline-none"
        />
        {suffix ? <span className="text-xs font-semibold text-muted-foreground">{suffix}</span> : null}
      </div>
    </label>
  );
}

function PlanStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white/10 px-2 py-2 backdrop-blur">
      <p className="text-[9px] uppercase tracking-wider text-white/58">{label}</p>
      <p className="mt-0.5 truncate text-xs font-extrabold text-white">{value}</p>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-secondary/55 px-3 py-3">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 truncate font-display text-sm font-bold">{value}</p>
    </div>
  );
}

function calculateSipPlan(targetAmount: number, years: number, expectedReturn: number) {
  const safeTarget = Math.max(0, targetAmount);
  const safeYears = Math.max(1, years);
  const months = safeYears * 12;
  const monthlyReturn = Math.max(0, expectedReturn) / 100 / 12;
  const factor =
    monthlyReturn === 0
      ? months
      : (((1 + monthlyReturn) ** months - 1) / monthlyReturn) * (1 + monthlyReturn);
  const monthlySip = factor > 0 ? Math.ceil(safeTarget / factor) : 0;
  const totalInvested = monthlySip * months;

  return {
    targetAmount: safeTarget,
    monthlySip,
    totalInvested,
    estimatedGains: Math.max(0, safeTarget - totalInvested),
  };
}

function readSavedBtLoan(uid?: string | null): SavedBtLoan | null {
  if (typeof window === "undefined" || !uid) return null;
  try {
    const raw = window.localStorage.getItem(`loanmatch.btLoan.${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedBtLoan;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function readSavedOutstanding(uid?: string | null) {
  if (typeof window === "undefined" || !uid) return undefined;
  try {
    const activeLoansRaw = window.localStorage.getItem(`loanmatch.activeLoans.${uid}`);
    const activeLoans = activeLoansRaw ? JSON.parse(activeLoansRaw) : null;
    const loans = Array.isArray(activeLoans?.loans) ? activeLoans.loans : [];
    const homeLoan = loans.find((loan: any) => /home|housing/i.test(String(loan?.loanType ?? "")));
    const activeOutstanding = readPositiveAmount(
      homeLoan?.outstanding ?? homeLoan?.current_outstanding ?? homeLoan?.outstanding_amount,
    );
    if (activeOutstanding) return activeOutstanding;

    const kycRaw = window.localStorage.getItem(`loanmatch.kyc.${uid}`);
    const kyc = kycRaw ? JSON.parse(kycRaw) : null;
    const extra = kyc?.extraData && typeof kyc.extraData === "object" ? kyc.extraData : {};
    const btLoan = extra?.btLoan && typeof extra.btLoan === "object" ? extra.btLoan : {};
    return readPositiveAmount(
      kyc?.loan_current_outstanding ??
        kyc?.loanCurrentOutstanding ??
        btLoan?.outstanding ??
        extra?.loan_current_outstanding,
    );
  } catch {
    return undefined;
  }
}
