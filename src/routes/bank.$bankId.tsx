import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { MobileShell } from "@/components/MobileShell";
import { calcEMI, effectiveRoi, formatINR, formatVintageYears, principalForEligibility } from "@/lib/loan-data";
import { useProfile } from "@/lib/loan-store";
import { useBanks } from "@/lib/use-banks";
import { BankLogo } from "@/components/BankLogo";
import { createFreshLoanLead } from "@/lib/submit-application.functions";
import { clearPendingFreshApplication, savePendingFreshApplication } from "@/lib/fresh-apply-store";
import { saveLocalApplication } from "@/lib/local-application-store";
import { useAuth } from "@/lib/auth-store";
import { ArrowLeft, Check, AlertTriangle, Clock, Shield, Loader2 } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/bank/$bankId")({
  component: BankDetailPage,
});

function BankDetailPage() {
  const { bankId } = useParams({ from: "/bank/$bankId" });
  const navigate = useNavigate();
  const { user, fullName } = useAuth();
  const { profile, eligibility } = useProfile();
  const { banks } = useBanks();
  const bank = banks.find((b) => b.id === bankId);
  const [applying, setApplying] = useState(false);

  if (!bank) {
    return (
      <MobileShell>
        <div className="p-8 text-center">
          <p>Bank not found.</p>
          <Link to="/compare" className="text-primary">Back to compare</Link>
        </div>
      </MobileShell>
    );
  }

  const principal = principalForEligibility(eligibility.eligibleAmount, profile.propertyValue, profile.downPayment);
  const tenure = eligibility.recommendedTenure;
  const roi = effectiveRoi(bank, profile.creditScore);
  const emi = calcEMI(principal, roi, tenure);
  const total = emi * tenure * 12;
  const interest = total - principal;
  const fee = Math.min(bank.processingFeeMax, Math.max(bank.processingFeeMin, (principal * bank.processingFeePct) / 100));
  const foirPercent = eligibility.monthlyIncome > 0
    ? Math.round(((eligibility.existingEmi + emi) / eligibility.monthlyIncome) * 100)
    : 0;
  const foirEligible = eligibility.monthlyIncome <= 0 || foirPercent <= bank.maxFoirPct;
  const isSalaried = eligibility.employmentType === "Salaried";
  const stabilityType = isSalaried ? "Service" : "Business";
  const stabilityVintage = isSalaried ? eligibility.serviceVintageYears : eligibility.businessVintageYears;
  const stabilityRequired = isSalaried ? bank.minSalariedVintageYears : bank.minBusinessVintageYears;
  const stabilityEligible = !stabilityVintage || stabilityVintage >= stabilityRequired;

  const pendingApply = {
    bankId: bank.id,
    bankName: bank.name,
    bankShortName: bank.shortName,
    bankColor: bank.color,
    loanAmount: principal,
    tenureYears: tenure,
    emi,
    roi,
    processingFee: fee,
    savedAt: new Date().toISOString(),
  };

  async function handleApplyNow() {
    savePendingFreshApplication(user?.id, pendingApply);

    if (!user?.id) {
      toast.message("Please login and complete eligibility first.");
      navigate({ to: "/onboarding" });
      return;
    }

    setApplying(true);
    try {
      const result = await createFreshLoanLead({
        data: {
          firebaseUid: user.id,
          phoneNumber: user.phoneNumber ?? null,
          fullName: profile.name || fullName || null,
          bankSlug: bank.id,
          bankName: bank.name,
          bankShortName: bank.shortName,
          loanAmount: principal,
          tenureYears: tenure,
          emi,
          roi,
          processingFee: fee,
        },
      });

      if (result.applicationNumber) {
        saveLocalApplication(user.id, {
          id: result.applicationId ?? `lead-${result.leadNumber}`,
          application_number: result.applicationNumber,
          lead_number: result.leadNumber ?? null,
          bank_id: result.bankId ?? bank.id,
          loan_amount: Number(result.loanAmount ?? principal) || principal,
          status: result.status ?? "submitted",
          created_at: result.leadCreatedAt ?? new Date().toISOString(),
          local_only: !!result.localOnly,
        });
      }

      clearPendingFreshApplication(user.id);
      toast.success(`Lead ${result.leadNumber ?? ""} created`);
      navigate({ to: "/tracker" });
    } catch (e: any) {
      const message = e?.message || "Could not create lead.";
      if (/Complete eligibility|Application number is required/i.test(message)) {
        toast.message("Complete eligibility first. We will create the lead after your documents are submitted.");
        navigate({ to: "/onboarding" });
      } else {
        toast.error(message);
      }
    } finally {
      setApplying(false);
    }
  }

  return (
    <MobileShell>
      <div className="bg-gradient-hero relative overflow-hidden rounded-b-[2.5rem] px-5 pb-8 pt-10 text-white">
        <Link to="/compare" className="glass mb-4 inline-flex h-9 w-9 items-center justify-center rounded-full">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="flex items-center gap-3">
          <BankLogo bank={bank} size={56} />
          <div>
            <h1 className="font-display text-xl font-bold">{bank.name}</h1>
            <p className="text-xs text-white/70">{bank.roiType} rate • {bank.approvalDays} days approval</p>
          </div>
        </div>

        <div className="glass mt-6 grid grid-cols-2 gap-3 rounded-3xl border-white/15 bg-white/10 p-5">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-white/60">Monthly EMI</p>
            <p className="mt-1 font-display text-2xl font-bold">{formatINR(emi)}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-white/60">Interest rate</p>
            <p className="mt-1 font-display text-2xl font-bold">{roi}%</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-white/60">Total payable</p>
            <p className="mt-1 font-display text-base font-semibold">{formatINR(total)}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-white/60">Total interest</p>
            <p className="mt-1 font-display text-base font-semibold">{formatINR(interest)}</p>
          </div>
        </div>
      </div>

      <section className="px-5 pt-6">
        <h2 className="mb-3 font-display text-lg font-bold">Charges breakdown</h2>
        <div className="bg-card shadow-card divide-y divide-border rounded-2xl border border-border">
          <Row label="Processing fee" value={`${formatINR(fee)} (${bank.processingFeePct}%)`} />
          <Row label="Foreclosure" value={bank.foreclosureChargesPct === 0 ? "Nil" : `${bank.foreclosureChargesPct}%`} positive={bank.foreclosureChargesPct === 0} />
          <Row label="Prepayment" value={bank.prepaymentChargesPct === 0 ? "Nil" : `${bank.prepaymentChargesPct}%`} positive={bank.prepaymentChargesPct === 0} />
          <Row label="Insurance" value={bank.insuranceRequired ? "Required" : "Optional"} warning={bank.insuranceRequired} />
          <Row label="Max tenure" value={`${bank.maxTenureYears} years`} />
          <Row label="FOIR cap" value={`${bank.maxFoirPct}%`} />
          <Row label="Your FOIR after EMI" value={`${foirPercent}%`} positive={foirEligible} warning={!foirEligible} />
          <Row label={`Min ${stabilityType.toLowerCase()} vintage`} value={formatVintageYears(stabilityRequired)} />
          <Row
            label={`Your ${stabilityType.toLowerCase()} vintage`}
            value={formatVintageYears(stabilityVintage, "Not added")}
            positive={stabilityEligible && !!stabilityVintage}
            warning={!stabilityEligible}
          />
        </div>
      </section>

      <section className="px-5 pt-6">
        <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-bold">
          <AlertTriangle className="h-4 w-4 text-warning" /> Hidden charges
        </h2>
        <div className="bg-card shadow-card divide-y divide-border rounded-2xl border border-border">
          {bank.hiddenCharges.map((c) => (
            <Row key={c.label} label={c.label} value={c.amount} />
          ))}
        </div>
      </section>

      <section className="px-5 pt-6">
        <h2 className="mb-3 font-display text-lg font-bold">Why this bank</h2>
        <ul className="space-y-2">
          {bank.perks.map((p) => (
            <li key={p} className="bg-card flex items-center gap-3 rounded-2xl border border-border px-4 py-3">
              <span className="bg-success/15 grid h-8 w-8 place-items-center rounded-xl text-success">
                <Check className="h-4 w-4" />
              </span>
              <span className="text-sm font-medium">{p}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="px-5 pt-6">
        <div className="bg-gradient-mint relative overflow-hidden rounded-3xl p-5 text-accent-foreground">
          <Shield className="absolute -right-4 -top-4 h-24 w-24 opacity-20" />
          <p className="text-xs uppercase tracking-wider opacity-80">Approval probability</p>
          <p className="font-display text-3xl font-bold">{eligibility.approvalProbability}%</p>
          <p className="mt-1 text-xs opacity-80">Based on your CIBIL {profile.creditScore} & income.</p>
        </div>
      </section>

      <div className="sticky bottom-24 z-[60] mt-8 px-5">
        <button
          type="button"
          onClick={handleApplyNow}
          disabled={applying}
          className="bg-gradient-primary shadow-glow flex w-full items-center justify-center gap-2 rounded-2xl py-4 font-display text-sm font-bold text-primary-foreground transition-smooth hover:scale-[1.02] disabled:opacity-70"
        >
          {applying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clock className="h-4 w-4" />}
          Apply now • {bank.approvalDays} day approval
        </button>
      </div>
    </MobileShell>
  );
}

function Row({ label, value, positive, warning }: { label: string; value: string; positive?: boolean; warning?: boolean }) {
  return (
    <div className="flex items-center justify-between px-4 py-3">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span
        className={`text-sm font-semibold ${
          positive ? "text-success" : warning ? "text-warning" : "text-foreground"
        }`}
      >
        {value}
      </span>
    </div>
  );
}
