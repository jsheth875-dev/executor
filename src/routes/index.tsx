import { createFileRoute, Link } from "@tanstack/react-router";
import { type CSSProperties } from "react";
import { MobileShell } from "@/components/MobileShell";
import { useProfile } from "@/lib/loan-store";
import {
  formatINR,
  formatVintageYears,
  getBankTypeLabel,
  principalForEligibility,
  rankOffers,
  type EligibilityResult,
} from "@/lib/loan-data";
import { useBanks } from "@/lib/use-banks";
import { BankLogo } from "@/components/BankLogo";
import {
  ArrowRight,
  Bell,
  Calculator,
  Sparkles,
  TrendingDown,
  TrendingUp,
  ShieldCheck,
  LineChart,
  PiggyBank,
  Puzzle,
} from "lucide-react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "LoanMatch AI - Smart Home Loan Comparison" },
      {
        name: "description",
        content:
          "AI-powered home loan matching across SBI, HDFC, ICICI, Axis & BoB. Compare ROI, EMI, fees instantly.",
      },
      { property: "og:title", content: "LoanMatch AI" },
      { property: "og:description", content: "AI home loan comparison for India." },
    ],
  }),
  component: HomePage,
});

function HomePage() {
  const { profile, eligibility } = useProfile();
  const { banks } = useBanks();
  const principal = principalForEligibility(
    eligibility.eligibleAmount,
    profile.propertyValue,
    profile.downPayment,
  );
  const offerTenure = eligibility.recommendedTenure;
  const offers = rankOffers(banks, principal, offerTenure, eligibility, profile.creditScore).slice(0, 3);
  const firstName = profile.name.split(" ")[0] || "there";


  return (
    <MobileShell>
      {/* Top bar */}
      <header className="flex items-center justify-between px-5 pt-6">
        <div>
          <p className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
            Welcome back
          </p>
          <h1 className="font-display text-xl font-bold">Hi {firstName}</h1>
        </div>
        <button className="relative grid h-10 w-10 place-items-center rounded-full border border-border bg-card shadow-card">
          <Bell className="h-4 w-4" />
          <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-destructive" />
        </button>
      </header>
      {/* Hero card */}
      <section className="mt-4 px-5">
        <CibilHeroCard score={profile.creditScore} />
      </section>
      {/* Quick actions */}
      <section className="mt-6 px-5">
        <div className="grid grid-cols-3 gap-2">
          <ActionButton to="/calculator" icon={<Calculator className="h-4 w-4" />} label="EMI" />
          <ActionButton to="/assistant" icon={<Sparkles className="h-4 w-4" />} label="Ask AI" />
          <ActionButton to="/tracker" icon={<LineChart className="h-4 w-4" />} label="Track" />
        </div>
      </section>

      <section className="mt-5 px-5">
        <EligibilityCard eligibility={eligibility} />
      </section>

      {/* AI Insights */}
      <section className="mt-7 px-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-base font-bold">AI Insights</h2>
          <span className="text-[11px] text-muted-foreground">Updated now</span>
        </div>
        <SipClosureBanner principal={principal} />
      </section>

      {/* Top AI matches */}
      {(
        <section className="mt-7 px-5 pb-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-base font-bold">Top 3 AI matches</h2>
            <Link to="/compare" className="text-xs font-semibold text-primary">
              View all
            </Link>
          </div>
          <div className="space-y-3">
            {offers.length ? offers.map((o, i) => (
              <Link
                key={o.id}
                to="/bank/$bankId"
                params={{ bankId: o.id }}
                style={{ "--offer-accent": o.color } as CSSProperties}
                className={`bank-match-card bg-card shadow-card relative block overflow-hidden rounded-2xl border p-4 transition-smooth ${
                  i === 0 ? "border-primary/40" : "border-border"
                }`}
              >
                <div className="flex items-center gap-3">
                  <BankLogo bank={o} size={44} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="font-display text-base font-bold truncate">{o.shortName}</p>
                      {i === 0 && (
                        <span className="bg-gradient-primary flex flex-shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-primary-foreground">
                          <Sparkles className="h-2.5 w-2.5" /> AI Match
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {getBankTypeLabel(o.bankType)} | Approval in {o.approvalDays} days | Fee {formatINR(o.processingFee)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[9px] uppercase tracking-wider text-muted-foreground leading-none">AI Score</p>
                    <p className="text-gradient font-display text-lg font-bold leading-tight">{o.aiScore}</p>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-4 gap-2">
                  <Metric label="ROI" value={`${o.roi}%`} />
                  <Metric label="EMI" value={formatINR(o.emi)} />
                  <Metric label="FOIR" value={`${o.foirPercent}%`} />
                  <Metric label="Vintage" value={formatVintageYears(o.stabilityVintageYears)} />
                </div>

                <p className="mt-2 text-[10px] text-muted-foreground">
                  FOIR cap {o.foirLimitPct}% | {o.stabilityType === "service" ? "Service" : "Business"} vintage {formatVintageYears(o.stabilityVintageYears, "not added")} / min {formatVintageYears(o.stabilityRequiredYears)}
                </p>
                <div className="mt-2 flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground">
                    Total interest <span className="font-semibold text-foreground">{formatINR(o.totalInterest)}</span>
                    {!o.foirEligible && <span className="font-semibold text-warning"> | FOIR high</span>}
                    {!o.stabilityEligible && <span className="font-semibold text-warning"> | Vintage low</span>}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-primary">
                    View details <ArrowRight className="h-3 w-3" />
                  </span>
                </div>
              </Link>
            )) : (
              <div className="rounded-2xl border border-dashed border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
                No AI matches active right now.
              </div>
            )}
            <PuzzleAdCollage principal={principal} />
          </div>
        </section>
      )}
    </MobileShell>
  );
}

function CibilHeroCard({ score }: { score: number }) {
  const hasScore = score > 0;
  const safeScore = hasScore ? Math.min(Math.max(score, 300), 900) : 300;
  const scorePercent = ((safeScore - 300) / 600) * 100;
  const needleRotation = -90 + scorePercent * 1.8;
  const status = !hasScore
    ? "Scan CIBIL"
    : score >= 800
      ? "Excellent"
      : score >= 750
        ? "Very good"
        : score >= 700
          ? "Good"
          : score >= 650
            ? "Fair"
            : "Needs focus";
  const hint = !hasScore
    ? "Complete your profile to unlock matched loan rates."
    : score >= 750
      ? "Strong score for better loan offers."
      : "Improve score to negotiate sharper ROI.";

  return (
    <Link
      to="/active-loans"
      className="eligibility-card cibil-hero-card shadow-glow relative block overflow-hidden rounded-[1.55rem] border border-white/20 p-4 text-white transition-smooth hover:scale-[1.01]"
    >
      <div className="eligibility-grid" />
      <div className="eligibility-shine" />
      <div className="eligibility-ribbon" />

      <div className="relative z-10 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/12 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-white/82 backdrop-blur">
            <ShieldCheck className="h-3 w-3" /> CIBIL Score
          </div>
          <div className="mt-2 flex items-end gap-2">
            <p className="font-display text-[42px] font-extrabold leading-none tracking-normal">
              {hasScore ? score : "---"}
            </p>
            <span className="mb-1 rounded-full bg-white px-2 py-1 text-[10px] font-extrabold text-primary">
              {status}
            </span>
          </div>
          <p className="mt-1.5 max-w-[11.5rem] text-[11px] leading-relaxed text-white/76">
            {hint}
          </p>
        </div>

        <div
          className="cibil-gauge cibil-hero-gauge"
          style={{ "--score-percent": `${scorePercent}%` } as CSSProperties}
        >
          <div className="cibil-gauge-arc" />
          <div
            className="cibil-gauge-needle"
            style={{ "--needle-rotation": `${needleRotation}deg` } as CSSProperties}
          />
          <div className="cibil-gauge-pin" />
          <div className="cibil-gauge-center">
            <span>300</span>
            <span>900</span>
          </div>
        </div>
      </div>

      <div className="cibil-meter-scale relative z-10 mt-4 grid grid-cols-4 gap-1.5 text-[9px] font-bold uppercase tracking-wider text-white/62">
        <span>Fair</span>
        <span>Good</span>
        <span>Very good</span>
        <span>Excellent</span>
      </div>
      <div className="eligibility-cta relative z-10 mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-xs font-bold text-primary shadow-soft transition-smooth">
        {hasScore ? "View active loans" : "Upload CIBIL report"} <ArrowRight className="h-4 w-4" />
      </div>
    </Link>
  );
}

function EligibilityCard({ eligibility }: { eligibility: EligibilityResult }) {
  return (
    <div className="home-eligibility-card relative overflow-hidden rounded-2xl border p-4 transition-smooth">
      <div className="eligibility-grid" />
      <div className="eligibility-shine" />
      <div className="eligibility-ribbon" />

      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
            Home loan eligibility
          </p>
          <p className="mt-1 font-display text-[30px] font-extrabold leading-none text-foreground">
            {formatINR(eligibility.eligibleAmount)}
          </p>
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            Estimated max loan based on your profile
          </p>
        </div>
        <span className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
          <Sparkles className="h-5 w-5" />
        </span>
      </div>
      <div className="relative z-10 mt-3 grid grid-cols-3 gap-2">
        <Metric label="Approval" value={`${eligibility.approvalProbability}%`} />
        <Metric label="EMI cap" value={formatINR(eligibility.affordableEmi)} />
        <Metric label="FOIR cap" value={`${eligibility.foirLimit}%`} />
      </div>
      <Link
        to="/compare"
        className="eligibility-cta relative z-10 mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-soft transition-smooth"
      >
        Compare offers <ArrowRight className="h-4 w-4" />
      </Link>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="bank-offer-metric bg-secondary/50 rounded-xl px-2 py-2">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm font-bold">{value}</p>
    </div>
  );
}

function SipClosureBanner({ principal }: { principal: number }) {
  const targetAmount = Math.max(principal, 1_000_000);
  const sipYears = 10;
  const annualReturn = 12;
  const monthlyReturn = annualReturn / 100 / 12;
  const months = sipYears * 12;
  const sipAmount = Math.round(
    targetAmount / ((((1 + monthlyReturn) ** months - 1) / monthlyReturn) * (1 + monthlyReturn)),
  );

  return (
    <Link
      to="/sip-calculator"
      search={{ amount: Math.round(targetAmount) } as never}
      className="sip-closure-banner relative mb-3 block overflow-hidden rounded-2xl border p-4 text-white shadow-glow transition-smooth hover:scale-[1.01]"
    >
      <div className="sip-closure-grid" />
      <div className="sip-closure-orbit" />
      <div className="relative z-10 flex items-start gap-3">
        <span className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-2xl bg-white/16 text-white backdrop-blur">
          <PiggyBank className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/68">
              SIP loan closure plan
            </p>
            <span className="rounded-full bg-white px-2 py-1 text-[10px] font-extrabold text-primary">
              {annualReturn}% ROI
            </span>
          </div>
          <h3 className="mt-2 font-display text-[20px] font-extrabold leading-tight">
            Close loan in {sipYears} years
          </h3>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Stat label="SIP" value={formatINR(sipAmount)} />
            <Stat label="Years" value={`${sipYears}Y`} />
            <Stat label="Target" value={formatINR(targetAmount)} />
          </div>
        </div>
      </div>
    </Link>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white/10 px-2 py-2 backdrop-blur">
      <p className="text-[10px] uppercase tracking-wider text-white/60">{label}</p>
      <p className="mt-0.5 text-sm font-bold">{value}</p>
    </div>
  );
}

function ActionButton({
  to,
  search,
  icon,
  label,
}: {
  to: string;
  search?: Record<string, string>;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <Link
      to={to}
      search={search as never}
      className="bg-card shadow-card flex h-12 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-border px-1.5 text-[11px] font-semibold text-foreground transition-smooth hover:border-primary/40 hover:text-primary"
    >
      <span className="flex-shrink-0 text-primary">{icon}</span>
      <span className="truncate">{label}</span>
    </Link>
  );
}

function PuzzleAdCollage({ principal }: { principal: number }) {
  return (
    <div className="puzzle-collage">
      <PuzzleCollageTile
        tone="success"
        size="large"
        eyebrow="Rate trend"
        title="Rates dropped 15bps"
        body="HDFC & SBI revised home loan ROI. Good time to lock-in."
        to="/compare"
      />
      <PuzzleCollageTile
        tone="primary"
        size="compact"
        eyebrow="SIP plan"
        title="Close faster"
        body={`Plan SIP for ${formatINR(Math.max(principal, 1_000_000))}.`}
        to="/sip-calculator"
      />
      <PuzzleCollageTile
        tone="warning"
        size="compact"
        eyebrow="CIBIL boost"
        title="Improve score"
        body="Close small loans for sharper ROI."
        to="/active-loans"
      />
    </div>
  );
}

function PuzzleCollageTile({
  tone,
  size,
  eyebrow,
  title,
  body,
  to,
}: {
  tone: "success" | "warning" | "primary";
  size: "large" | "compact";
  eyebrow: string;
  title: string;
  body: string;
  to: string;
}) {
  const toneClass = {
    success: "puzzle-ad-success",
    warning: "puzzle-ad-warning",
    primary: "puzzle-ad-primary",
  } as const;

  return (
    <Link
      to={to}
      className={`puzzle-ad-banner ${toneClass[tone]} puzzle-collage-card puzzle-collage-card-${size} relative block overflow-hidden rounded-2xl border shadow-card`}
    >
      <div className="puzzle-ad-bg" />
      <div className="relative z-10 flex h-full gap-3">
        <div className="puzzle-board" aria-hidden="true">
          <span className="puzzle-piece piece-a" />
          <span className="puzzle-piece piece-b" />
          <span className="puzzle-piece piece-c" />
          <span className="puzzle-piece piece-d" />
        </div>
        <div className="puzzle-collage-copy min-w-0 flex-1">
          <div className="puzzle-collage-badge mb-1 inline-flex items-center gap-1.5 rounded-full bg-white/70 px-2 py-1 text-[9px] font-extrabold uppercase tracking-[0.14em] text-primary">
            <Puzzle className="h-3 w-3" /> {eyebrow}
          </div>
          <h3 className="puzzle-collage-title font-display font-extrabold leading-tight text-foreground">
            {title}
          </h3>
          <p className="puzzle-collage-body mt-1 text-[11px] leading-relaxed text-muted-foreground">{body}</p>
          <div className="puzzle-trend mt-2 flex items-end gap-1" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            {tone === "success" ? <TrendingDown className="h-3.5 w-3.5" /> : <TrendingUp className="h-3.5 w-3.5" />}
          </div>
        </div>
        <span className="puzzle-ad-cta grid flex-shrink-0 place-items-center rounded-full text-primary-foreground">
          <ArrowRight className="h-4 w-4" />
        </span>
      </div>
    </Link>
  );
}
