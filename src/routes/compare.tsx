import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { MobileShell } from "@/components/MobileShell";
import { BankLogo } from "@/components/BankLogo";
import { BankTypeFilterChips } from "@/components/BankTypeFilterChips";
import {
  BankOffer,
  filterBanksByType,
  formatINR,
  formatVintageYears,
  getBankTypeLabel,
  principalForEligibility,
  rankOffers,
  type BankTypeFilter,
} from "@/lib/loan-data";
import { useProfile } from "@/lib/loan-store";
import { useAuth } from "@/lib/auth-store";
import { useBanks } from "@/lib/use-banks";
import { ArrowRight, Sparkles, SlidersHorizontal, ChevronDown, Info, Bug, Download } from "lucide-react";

export const Route = createFileRoute("/compare")({
  validateSearch: (s: Record<string, unknown>) => ({
    bt: typeof s.bt === "string" ? s.bt : undefined,
    amount: readSearchNumber(s.amount),
  }),
  head: () => ({ meta: [{ title: "Compare Home Loans — LoanMatch AI" }] }),
  component: ComparePage,
});

type SortKey = "ai" | "emi" | "roi" | "approval" | "fee" | "eligibility";

const sorts: { key: SortKey; label: string }[] = [
  { key: "ai", label: "AI Match" },
  { key: "emi", label: "Lowest EMI" },
  { key: "roi", label: "Lowest ROI" },
  { key: "approval", label: "Fastest" },
  { key: "fee", label: "Lowest Fee" },
  { key: "eligibility", label: "Eligibility" },
];

function readSearchNumber(value: unknown) {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : 0;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function readSavedBtOutstanding(uid?: string | null) {
  if (!uid || typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(`loanmatch.btLoan.${uid}`);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    const outstanding = Number(parsed?.outstanding ?? 0);
    return Number.isFinite(outstanding) && outstanding > 0 ? Math.round(outstanding) : 0;
  } catch {
    return 0;
  }
}

function ComparePage() {
  const search = Route.useSearch();
  const { user } = useAuth();
  const { profile, eligibility } = useProfile();
  const { banks } = useBanks();
  const [tenure, setTenure] = useState(eligibility.recommendedTenure);
  const savedBtOutstanding = useMemo(() => readSavedBtOutstanding(user?.id), [user?.id]);
  const btOutstanding = Number(search.amount ?? 0) > 0
    ? Math.round(Number(search.amount))
    : savedBtOutstanding;
  const suggestedPrincipal = btOutstanding > 0
    ? btOutstanding
    : principalForEligibility(
        eligibility.eligibleAmount,
        profile.propertyValue,
        profile.downPayment,
      );
  const [principal, setPrincipal] = useState(suggestedPrincipal);
  const [sort, setSort] = useState<SortKey>("ai");
  const [bankTypeFilter, setBankTypeFilter] = useState<BankTypeFilter>("all");
  const [debug, setDebug] = useState(false);

  useEffect(() => {
    setPrincipal((current) => {
      if (btOutstanding > 0 && Math.abs(current - btOutstanding) > 1) return btOutstanding;
      return current > 0 ? current : suggestedPrincipal;
    });
  }, [btOutstanding, suggestedPrincipal]);

  const loanAmountMax = Math.max(
    20000000,
    Math.ceil(Math.max(principal, suggestedPrincipal, btOutstanding) / 500000) * 500000,
  );

  const offers = useMemo(() => {
    const list = rankOffers(filterBanksByType(banks, bankTypeFilter), principal, tenure, eligibility, profile.creditScore);
    const sorted = [...list];
    switch (sort) {
      case "emi": sorted.sort((a, b) => a.emi - b.emi); break;
      case "roi": sorted.sort((a, b) => a.roi - b.roi); break;
      case "approval": sorted.sort((a, b) => a.approvalDays - b.approvalDays); break;
      case "fee": sorted.sort((a, b) => a.processingFee - b.processingFee); break;
      case "eligibility": sorted.sort((a, b) => Number(b.eligibleHere) - Number(a.eligibleHere)); break;
    }
    return sorted;
  }, [banks, bankTypeFilter, principal, tenure, eligibility, profile.creditScore, sort]);

  return (
    <MobileShell>
      <header className="px-5 pt-10 pb-4">
        <p className="text-xs uppercase tracking-widest text-muted-foreground">Compare</p>
        <h1 className="font-display text-2xl font-bold">Best home loans for you</h1>
      </header>

      {/* Controls */}
      <section className="bg-card shadow-card mx-5 rounded-3xl border border-border p-5">
        <Slider
          label="Loan amount"
          value={principal}
          min={500000}
          max={loanAmountMax}
          step={50000}
          format={formatINR}
          onChange={setPrincipal}
        />
        <Slider
          label="Tenure (years)"
          value={tenure}
          min={5}
          max={30}
          step={1}
          format={(v) => `${v} yrs`}
          onChange={setTenure}
        />
      </section>

      {/* Sort chips */}
      <section className="mt-5 px-5">
        <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-muted-foreground">
          <SlidersHorizontal className="h-3.5 w-3.5" /> Sort
        </div>
        <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 pb-2">
          {sorts.map((s) => (
            <button
              key={s.key}
              onClick={() => setSort(s.key)}
              className={`flex-shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition-smooth ${
                sort === s.key
                  ? "bg-gradient-primary text-primary-foreground shadow-soft"
                  : "bg-card text-foreground border border-border"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </section>

      <section className="mt-3 px-5">
        <div className="mb-2 text-xs font-semibold text-muted-foreground">Lender type</div>
        <BankTypeFilterChips value={bankTypeFilter} onChange={setBankTypeFilter} />
      </section>

      {/* Debug toggle */}
      <section className="mt-3 px-5">
        <div className="flex items-center justify-between rounded-2xl border border-border bg-card px-4 py-3">
          <label className="flex items-center gap-2 text-xs font-semibold">
            <Bug className="h-3.5 w-3.5 text-primary" /> Debug ranking inputs
          </label>
          <div className="flex items-center gap-2">
            {debug && (
              <button
                type="button"
                onClick={() => {
                  const payload = {
                    timestamp: new Date().toISOString(),
                    inputs: { principal, tenure, eligibility },
                    rankingOrder: offers.map((o, i) => ({ rank: i + 1, id: o.id, name: o.shortName })),
                    banks: offers.map((o) => ({
                      id: o.id,
                      name: o.shortName,
                      roi: o.roi,
                      processingFee: o.processingFee,
                      approvalDays: o.approvalDays,
                      emi: o.emi,
                      totalInterest: o.totalInterest,
                      foirPercent: o.foirPercent,
                      foirLimitPct: o.foirLimitPct,
                      foirEligible: o.foirEligible,
                      stabilityType: o.stabilityType,
                      stabilityVintageYears: o.stabilityVintageYears,
                      stabilityRequiredYears: o.stabilityRequiredYears,
                      stabilityEligible: o.stabilityEligible,
                      stabilityKnown: o.stabilityKnown,
                      aiScore: o.aiScore,
                      eligibleHere: o.eligibleHere,
                      breakdown: o.scoreBreakdown,
                    })),
                  };
                  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `ranking-debug-${Date.now()}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="flex items-center gap-1 rounded-full bg-secondary px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider"
              >
                <Download className="h-3 w-3" /> JSON
              </button>
            )}
            <button
              type="button"
              onClick={() => setDebug((v) => !v)}
              className={`rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider ${
                debug ? "bg-gradient-primary text-primary-foreground" : "bg-secondary text-foreground"
              }`}
            >
              {debug ? "On" : "Off"}
            </button>
          </div>
        </div>
      </section>

      {/* Offers */}
      <section className="mt-4 space-y-3 px-5">
        {offers.length ? offers.map((o, i) => (
          <OfferCard key={o.id} offer={o} highlight={i === 0 && sort === "ai"} rank={i + 1} debug={debug} />
        )) : (
          <div className="rounded-2xl border border-dashed border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
            No {getBankTypeLabel(bankTypeFilter).toLowerCase()} offers active right now.
          </div>
        )}
      </section>
    </MobileShell>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="mb-4 last:mb-0">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <span className="font-display text-sm font-bold text-foreground">{format(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-2 w-full cursor-pointer appearance-none rounded-full bg-secondary accent-primary [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:shadow-soft"
      />
    </div>
  );
}

function OfferCard({ offer, highlight, rank, debug }: { offer: BankOffer; highlight?: boolean; rank?: number; debug?: boolean }) {
  const [showWhy, setShowWhy] = useState(false);
  const sb = offer.scoreBreakdown;

  return (
    <div
      className={`bg-card shadow-card relative block overflow-hidden rounded-2xl border p-4 transition-smooth ${
        highlight ? "border-primary/40" : "border-border"
      }`}
    >
      <Link to="/bank/$bankId" params={{ bankId: offer.id }} className="block transition-smooth hover:scale-[1.01]">
        <div className="flex items-center gap-3">
          <BankLogo bank={offer} size={44} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="font-display text-base font-bold truncate">{offer.shortName}</p>
              {highlight && (
                <span className="bg-gradient-primary flex flex-shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-primary-foreground">
                  <Sparkles className="h-2.5 w-2.5" /> AI Match
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground truncate">
              {getBankTypeLabel(offer.bankType)} • Approval in {offer.approvalDays} days • Fee {formatINR(offer.processingFee)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[9px] uppercase tracking-wider text-muted-foreground leading-none">AI Score</p>
            <p className="text-gradient font-display text-lg font-bold leading-tight">{offer.aiScore}</p>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-4 gap-2">
          <Metric label="ROI" value={`${offer.roi}%`} />
          <Metric label="EMI" value={formatINR(offer.emi)} />
          <Metric label="FOIR" value={`${offer.foirPercent}%`} />
          <Metric label="Vintage" value={formatVintageYears(offer.stabilityVintageYears)} />
        </div>

        <p className="mt-2 text-[10px] text-muted-foreground">
          FOIR cap {offer.foirLimitPct}% | {offer.stabilityType === "service" ? "Service" : "Business"} vintage {formatVintageYears(offer.stabilityVintageYears, "not added")} / min {formatVintageYears(offer.stabilityRequiredYears)}
        </p>
        <div className="mt-2 flex items-center justify-between text-[11px]">
          <span className="text-muted-foreground">
            Total interest <span className="font-semibold text-foreground">{formatINR(offer.totalInterest)}</span>
            {!offer.foirEligible && <span className="font-semibold text-warning"> | FOIR high</span>}
            {!offer.stabilityEligible && <span className="font-semibold text-warning"> | Vintage low</span>}
          </span>
          <span className="inline-flex items-center gap-1 font-semibold text-primary">
            View details <ArrowRight className="h-3 w-3" />
          </span>
        </div>
      </Link>

      <button
        type="button"
        onClick={() => setShowWhy((v) => !v)}
        className="mt-3 flex w-full items-center justify-between rounded-xl border border-border bg-secondary/40 px-3 py-2 text-xs font-semibold text-foreground transition-smooth hover:bg-secondary"
      >
        <span className="flex items-center gap-1.5">
          <Info className="h-3.5 w-3.5 text-primary" /> Why this bank
        </span>
        <ChevronDown className={`h-4 w-4 transition-transform ${showWhy ? "rotate-180" : ""}`} />
      </button>

      {debug && (
        <div className="mt-3 rounded-2xl border border-warning/40 bg-warning/5 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-warning">
              <Bug className="h-3 w-3" /> Debug log {rank ? `· Rank #${rank}` : ""}
            </span>
            <span className="font-mono text-[10px] text-muted-foreground">{offer.id}</span>
          </div>
          <pre className="overflow-x-auto rounded-lg bg-background p-2 text-[10px] leading-relaxed text-foreground">
{`bank          : ${offer.shortName} (${offer.name})
roi           : ${offer.roi}%
processingFee : ${formatINR(offer.processingFee)} (${offer.processingFeePct}%)
approvalDays  : ${offer.approvalDays}
emi           : ${formatINR(offer.emi)}
foir          : ${offer.foirPercent}% used / ${offer.foirLimitPct}% cap (${offer.foirEligible ? "pass" : "fail"})
stability     : ${offer.stabilityType} ${formatVintageYears(offer.stabilityVintageYears, "not added")} / min ${formatVintageYears(offer.stabilityRequiredYears)} (${offer.stabilityEligible ? "pass" : "fail"})
totalInterest : ${formatINR(offer.totalInterest)}
eligibleHere  : ${offer.eligibleHere}
─────────────── score inputs ───────────────
roiScore      : ${sb.roiScore.toFixed(4)}   (max(0, 12 - roi) * 10)
feeScore      : ${sb.feeScore.toFixed(4)}   (max(0, 10 - fee/principal*1000))
speedScore    : ${sb.speedScore.toFixed(4)}   (max(0, 10 - days/2))
probScore     : ${sb.probScore.toFixed(4)}   (approvalProbability/10 = ${sb.approvalProbability}/10)
foirScore     : ${sb.foirScore.toFixed(4)}   (FOIR headroom vs bank cap)
stabilityScore: ${sb.stabilityScore.toFixed(4)}   (employment vintage vs bank minimum)
─────────────── weighted (×) ───────────────
weightedRoi   : ${sb.weightedRoi.toFixed(4)}   (roiScore × 6)
weightedFee   : ${sb.weightedFee.toFixed(4)}   (feeScore × 1.5)
weightedSpeed : ${sb.weightedSpeed.toFixed(4)}   (speedScore × 1)
weightedProb  : ${sb.weightedProb.toFixed(4)}   (probScore × 1.5)
weightedFoir  : ${sb.weightedFoir.toFixed(4)}   (foirScore × 2)
weightedStab  : ${sb.weightedStability.toFixed(4)}   (stabilityScore × 1.5)
─────────────── result ───────────────
rawScore      : ${sb.rawScore.toFixed(4)}
aiScore       : ${offer.aiScore}/100  (round(min(100, raw/4)))
sortKey1 roi  : ${offer.roi}
sortKey2 int  : ${offer.totalInterest.toFixed(2)}
sortKey3 ai   : ${offer.aiScore}`}
          </pre>
        </div>
      )}

      {showWhy && (
        <div className="mt-3 space-y-3 rounded-2xl border border-border bg-secondary/30 p-3">
          <div>
            <p className="mb-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">Score components (weight × signal)</p>
            <ScoreRow label="ROI" detail={`${offer.roi}% → ${sb.roiScore.toFixed(1)} × 6`} value={sb.weightedRoi} max={300} />
            <ScoreRow label="Processing fee" detail={`${formatINR(offer.processingFee)} → ${sb.feeScore.toFixed(1)} × 1.5`} value={sb.weightedFee} max={15} />
            <ScoreRow label="Approval speed" detail={`${offer.approvalDays}d → ${sb.speedScore.toFixed(1)} × 1`} value={sb.weightedSpeed} max={10} />
            <ScoreRow label="Approval probability" detail={`${sb.approvalProbability}% → ${sb.probScore.toFixed(1)} × 1.5`} value={sb.weightedProb} max={15} />
            <ScoreRow
              label="FOIR eligibility"
              detail={`${offer.foirPercent}% / ${offer.foirLimitPct}% cap → ${sb.foirScore.toFixed(1)} × 2`}
              value={sb.weightedFoir}
              max={20}
            />
            <ScoreRow
              label="Employment stability"
              detail={`${formatVintageYears(offer.stabilityVintageYears, "not added")} / ${formatVintageYears(offer.stabilityRequiredYears)} min → ${sb.stabilityScore.toFixed(1)} × 1.5`}
              value={sb.weightedStability}
              max={15}
            />
          </div>
          <div className="flex items-center justify-between border-t border-border pt-2 text-xs">
            <span className="text-muted-foreground">Raw weighted score</span>
            <span className="font-display font-bold">{sb.rawScore.toFixed(1)}</span>
          </div>
          <div>
            <p className="mb-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">Tie-breakers (lower wins)</p>
            <div className="space-y-1 text-xs">
              <TieRow label="1. ROI" value={`${offer.roi}%`} />
              <TieRow label="2. Total interest" value={formatINR(offer.totalInterest)} />
              <TieRow label="3. AI score (higher wins)" value={`${offer.aiScore}/100`} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ScoreRow({ label, detail, value, max }: { label: string; detail: string; value: number; max: number }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="mb-2 last:mb-0">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium">{label}</span>
        <span className="font-display font-bold">{value.toFixed(1)}</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
        <div className="bg-gradient-primary h-full rounded-full" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-0.5 text-[10px] text-muted-foreground">{detail}</p>
    </div>
  );
}

function TieRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-secondary/50 rounded-xl px-2 py-2">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm font-bold">{value}</p>
    </div>
  );
}
