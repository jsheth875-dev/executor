import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useRef, useEffect, useMemo } from "react";
import { useAuth } from "@/lib/auth-store";
import { useKyc, type KycData } from "@/lib/onboarding-store";
import { createFreshLoanLead, submitLoanApplication } from "@/lib/submit-application.functions";
import { scanKycDocument } from "@/lib/scan-kyc.functions";
import { scanLocalImageText } from "@/lib/local-ocr.functions";
import { saveLocalApplication } from "@/lib/local-application-store";
import { clearPendingFreshApplication, readPendingFreshApplication } from "@/lib/fresh-apply-store";
import { AuthGate } from "@/components/AuthGate";
import { supabase } from "@/integrations/supabase/client";
import { isSupabaseUuid } from "@/lib/user-id";
import { clearBrowserUserData } from "@/lib/local-user-data";
import { splitVintageYears, vintageYearsFromParts } from "@/lib/loan-data";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import { Loader2, ArrowRight, ArrowLeft, CheckCircle2, Upload, FileText, IdCard, Building2, Home, ShieldCheck, Download } from "lucide-react";

export const Route = createFileRoute("/onboarding")({
  head: () => ({ meta: [{ title: "Get started — LoanMatch AI" }] }),
  component: () => (
    <AuthGate>
      <OnboardingPage />
    </AuthGate>
  ),
});

const STEPS = ["Identity", "Income", "Documents", "Property"] as const;

function makeFallbackApplicationNumber() {
  const year = new Date().getFullYear();
  const timePart = Date.now().toString().slice(-6);
  const randomPart = Math.floor(Math.random() * 100).toString().padStart(2, "0");
  return `LA-${year}-${timePart}${randomPart}`;
}

function isMissingAdminSupabaseEnv(error: unknown) {
  const message = String((error as { message?: string })?.message ?? error ?? "");
  return /SUPABASE_SERVICE_ROLE_KEY|Missing Supabase environment variable/i.test(message);
}

type QCfg = {
  id: string;
  key: string;
  step: number;
  sort_order: number;
  label: string;
  help_text: string | null;
  placeholder: string | null;
  field_type: string;
  options: { label: string; value: string }[];
  required: boolean;
  active: boolean;
  is_builtin: boolean;
  validation_regex: string | null;
};

function useQuestionConfig() {
  const [cfg, setCfg] = useState<QCfg[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase
          .from("onboarding_questions")
          .select("*")
          .order("step")
          .order("sort_order");
        setCfg(((data as any) ?? []).map((q: any) => ({ ...q, options: Array.isArray(q.options) ? q.options : [] })));
      } catch (error) {
        console.warn("[Onboarding] Question config failed; using built-in fields.", error);
        setCfg([]);
      } finally {
        setLoaded(true);
      }
    })();
  }, []);
  return { cfg, loaded };
}

const stepKey = (uid: string) => `loanmatch.onboarding.step.${uid}`;
const extraKey = (uid: string) => `loanmatch.onboarding.extra.${uid}`;

function OnboardingPage() {
  const { user, fullName } = useAuth();
  const navigate = useNavigate();
  const { data, update, complete, loaded } = useKyc(user?.id);
  const { cfg, loaded: cfgLoaded } = useQuestionConfig();
  const [step, setStepState] = useState(0);
  const [resumed, setResumed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [appNumber, setAppNumber] = useState<string | null>(null);
  const [leadNumber, setLeadNumber] = useState<string | null>(null);
  const [leadBankName, setLeadBankName] = useState<string | null>(null);
  const [appLocalOnly, setAppLocalOnly] = useState(false);
  const [extraData, setExtraDataState] = useState<Record<string, any>>({});

  // Restore saved step + extras for this user once data is loaded.
  // Source of truth is the server (kyc_submissions.onboarding_step + extra_data)
  // so users can resume from any device. localStorage acts as an offline cache.
  useEffect(() => {
    if (resumed || !loaded || !cfgLoaded || !user?.id) return;
    let cancelled = false;
    (async () => {
      let remoteStep: number | null = null;
      let remoteExtra: Record<string, any> = {};
      let remoteRowFound: boolean | null = null;
      if (isSupabaseUuid(user.id)) {
        try {
          const { data: row } = await supabase
            .from("kyc_submissions")
            .select("onboarding_step, extra_data, completed_at")
            .eq("user_id", user.id)
            .maybeSingle();
          remoteRowFound = !!row;
          if (row) {
            if (typeof row.onboarding_step === "number") remoteStep = row.onboarding_step;
            if (row.extra_data && typeof row.extra_data === "object") {
              remoteExtra = { ...(row.extra_data as Record<string, any>) };
            }
          }
        } catch {}
      }

      let localStep: number | null = null;
      let localExtra: Record<string, any> | null = null;
      if (typeof window !== "undefined") {
        try {
          if (remoteRowFound === false) {
            clearBrowserUserData([user.id]);
          } else {
            const s = localStorage.getItem(stepKey(user.id));
            if (s !== null) {
              const n = Number(s);
              if (Number.isFinite(n) && n >= 0 && n < STEPS.length) localStep = n;
            }
            const ex = localStorage.getItem(extraKey(user.id));
            if (ex) localExtra = JSON.parse(ex);
          }
        } catch {}
      }

      // Prefer the highest step (furthest progress) between server and local.
      const step = Math.max(remoteStep ?? 0, localStep ?? 0);
      const merged = { ...remoteExtra, ...(localExtra ?? {}) };

      if (cancelled) return;
      if (step > 0) setStepState(step);
      setExtraDataState(merged);
      setResumed(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [resumed, loaded, cfgLoaded, user?.id]);

  function setStep(s: number) {
    setStepState(s);
    if (user?.id) {
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(stepKey(user.id), String(s));
        } catch {}
      }
      // Persist server-side so resume works across devices. Fire-and-forget.
      if (isSupabaseUuid(user.id)) {
        void supabase
          .from("kyc_submissions")
          .upsert({ user_id: user.id, onboarding_step: s } as never, { onConflict: "user_id" });
      }
    }
  }
  function setExtraData(updater: React.SetStateAction<Record<string, any>>) {
    setExtraDataState((prev) => {
      const next = typeof updater === "function" ? (updater as (p: Record<string, any>) => Record<string, any>)(prev) : updater;
      if (user?.id) {
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(extraKey(user.id), JSON.stringify(next));
          } catch {}
        }
        if (isSupabaseUuid(user.id)) {
          void supabase
            .from("kyc_submissions")
            .upsert({ user_id: user.id, extra_data: next } as never, { onConflict: "user_id" });
        }
      }
      return next;
    });
  }

  const byKey = useMemo(() => {
    const m: Record<string, QCfg> = {};
    cfg.forEach((q) => (m[q.key] = q));
    return m;
  }, [cfg]);
  const customByStep = useMemo(() => {
    const out: Record<number, QCfg[]> = { 0: [], 1: [], 2: [], 3: [] };
    cfg.filter((q) => !q.is_builtin && q.active).forEach((q) => out[q.step]?.push(q));
    return out;
  }, [cfg]);

  if (!loaded || !cfgLoaded) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  function isActive(key: string) {
    const q = byKey[key];
    return !q || q.active;
  }
  function isRequired(key: string) {
    const q = byKey[key];
    return !q || q.required;
  }

  function validate(s: number): string | null {
    if (s === 0) {
      if (!data.panCardPath) return "Please upload your PAN card";
      if (!data.aadhaarCardPath) return "Please upload your Aadhaar card";
      if (isActive("pan") && isRequired("pan") && data.pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(data.pan.toUpperCase()))
        return "Enter a valid PAN number or leave it blank after uploading the document";
      if (
        isActive("aadhaar") &&
        isRequired("aadhaar") &&
        data.aadhaar &&
        !/^\d{12}$/.test(data.aadhaar.replace(/\s/g, ""))
      )
        return "Enter a valid 12-digit Aadhaar number or leave it blank after uploading the document";
      if (data.dob && !normalizeIdentityDate(data.dob)) return "Enter a valid date of birth or leave it blank after uploading the document";
    }
    if (s === 1) {
      if (
        data.employmentType === "Salaried" &&
        isActive("serviceVintageYears") &&
        isRequired("serviceVintageYears") &&
        (!data.serviceVintageYears || data.serviceVintageYears <= 0)
      )
        return "Enter your service vintage in years and months";
      if (
        data.employmentType !== "Salaried" &&
        isActive("businessVintageYears") &&
        isRequired("businessVintageYears") &&
        (!data.businessVintageYears || data.businessVintageYears <= 0)
      )
        return "Enter your business vintage in years and months";
      if (isActive("monthlyIncome") && isRequired("monthlyIncome") && (!data.monthlyIncome || data.monthlyIncome < 10000))
        return "Enter monthly income (₹10,000+)";
      if (
        isActive("existingEmi") &&
        isRequired("existingEmi") &&
        (data.existingEmi === null || data.existingEmi === undefined || Number.isNaN(data.existingEmi))
      )
        return "Please enter your existing EMI (enter 0 if none)";
      if (isActive("existingEmi") && data.existingEmi != null && data.existingEmi < 0) return "Existing EMI can't be negative";
      if (isActive("existingEmi") && data.existingEmi != null && data.monthlyIncome > 0 && data.existingEmi >= data.monthlyIncome)
        return "Existing EMI must be less than your monthly income";
      if (isActive("bankName") && isRequired("bankName") && !data.bankName.trim()) return "Salary bank is required";
    }
    if (s === 2) {
      if (isActive("salarySlip") && isRequired("salarySlip") && data.employmentType === "Salaried" && !data.salarySlipName)
        return "Upload your latest salary slip";
      if (isActive("bankStatement") && isRequired("bankStatement") && !data.bankStatementName)
        return "Upload 6-month bank statement";
    }
    if (s === 3) {
      if (isActive("propertyCity") && isRequired("propertyCity") && !data.propertyCity.trim()) return "Property city is required";
      if (isActive("propertyValue") && isRequired("propertyValue") && (!data.propertyValue || data.propertyValue < 500000))
        return "Property value must be at least ₹5,00,000";
      if (isActive("downPayment") && isRequired("downPayment") && (data.downPayment < 0 || data.downPayment >= (data.propertyValue || 0)))
        return "Down payment must be less than property value";
    }
    // Custom questions
    for (const q of customByStep[s] ?? []) {
      const v = extraData[q.key];
      if (q.required && (v === undefined || v === null || String(v).trim() === "")) {
        return `${q.label} is required`;
      }
      if (v && q.validation_regex) {
        try {
          if (!new RegExp(q.validation_regex).test(String(v))) return `${q.label}: invalid format`;
        } catch {}
      }
    }
    return null;
  }

  function next() {
    const err = validate(step);
    if (err) return setError(err);
    setError(null);
    if (step < STEPS.length - 1) setStep(step + 1);
    else finish();
  }

  async function finish() {
    setSubmitting(true);
    try {
      if (user?.id) {
        const result = await submitLoanApplication({
          data: {
            firebaseUid: user.id,
            phoneNumber: user.phoneNumber ?? null,
            fullName: data.fullName || fullName || null,
            pan: data.pan,
            aadhaar: data.aadhaar,
            dob: data.dob || null,
            address: data.address || null,
            panCardPath: data.panCardPath || null,
            aadhaarCardPath: data.aadhaarCardPath || null,
            employmentType: data.employmentType,
            monthlyIncome: data.monthlyIncome,
            existingEmi: data.existingEmi ?? 0,
            serviceVintageYears: data.serviceVintageYears,
            businessVintageYears: data.businessVintageYears,
            bankName: data.bankName,
            salarySlipPath: data.salarySlipName || null,
            bankStatementPath: data.bankStatementName || null,
            propertyType: data.propertyType,
            propertyCity: data.propertyCity,
            propertyValue: data.propertyValue,
            downPayment: data.downPayment,
            cibilScore: data.cibilScore ?? null,
            cibilReportPath: data.cibilReportPath ?? null,
            extraData,
          },
        });
        setAppNumber(result.applicationNumber ?? null);
        setAppLocalOnly(!!result.localOnly);
        if (result.localOnly && result.applicationNumber) {
          saveLocalApplication(user.id, {
            id: `local-${result.applicationNumber}`,
            application_number: result.applicationNumber,
            bank_id: null,
            loan_amount: Number(result.loanAmount ?? data.propertyValue - data.downPayment) || 0,
            status: "submitted",
            created_at: result.createdAt ?? new Date().toISOString(),
            local_only: true,
          });
        }
        const pendingFreshApply = readPendingFreshApplication(user.id);
        if (pendingFreshApply && !result.localOnly) {
          try {
            const lead = await createFreshLoanLead({
              data: {
                firebaseUid: user.id,
                phoneNumber: user.phoneNumber ?? null,
                fullName: data.fullName || fullName || null,
                bankSlug: pendingFreshApply.bankId,
                bankName: pendingFreshApply.bankName,
                bankShortName: pendingFreshApply.bankShortName,
                loanAmount: pendingFreshApply.loanAmount,
                tenureYears: pendingFreshApply.tenureYears,
                emi: pendingFreshApply.emi,
                roi: pendingFreshApply.roi,
                processingFee: pendingFreshApply.processingFee,
              },
            });
            setLeadNumber(lead.leadNumber ?? null);
            setLeadBankName(pendingFreshApply.bankName);
            clearPendingFreshApplication(user.id);
            if (lead.applicationNumber) {
              saveLocalApplication(user.id, {
                id: lead.applicationId ?? `lead-${lead.leadNumber}`,
                application_number: lead.applicationNumber,
                lead_number: lead.leadNumber ?? null,
                bank_id: lead.bankId ?? pendingFreshApply.bankId,
                loan_amount: Number(lead.loanAmount ?? pendingFreshApply.loanAmount) || pendingFreshApply.loanAmount,
                status: lead.status ?? "submitted",
                created_at: lead.leadCreatedAt ?? new Date().toISOString(),
                local_only: !!lead.localOnly,
              });
            }
          } catch (leadError) {
            console.warn("[Onboarding] Application created, but lead creation failed.", leadError);
          }
        }
      }
    } catch (e: any) {
      console.error(e);
      if (user?.id && isMissingAdminSupabaseEnv(e)) {
        const applicationNumber = makeFallbackApplicationNumber();
        saveLocalApplication(user.id, {
          id: `local-${applicationNumber}`,
          application_number: applicationNumber,
          bank_id: null,
          loan_amount: Math.max(0, data.propertyValue - data.downPayment),
          status: "submitted",
          created_at: new Date().toISOString(),
          local_only: true,
        });
        setAppNumber(applicationNumber);
        setAppLocalOnly(true);
      } else {
      const message = e?.message ? ` ${e.message}` : "";
      setError(`Couldn't create your application.${message}`);
      setSubmitting(false);
      return;
      }
    }
    complete();
    if (user?.id && typeof window !== "undefined") {
      try {
        localStorage.removeItem(stepKey(user.id));
        localStorage.removeItem(extraKey(user.id));
      } catch {}
    }
    setTimeout(() => navigate({ to: "/tracker" }), 1800);
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-background">
      <header className="bg-gradient-hero relative overflow-hidden rounded-b-[2rem] px-6 pb-6 pt-10 text-white">
        <button
          type="button"
          onClick={() => {
            if (step > 0) {
              setError(null);
              setStep(step - 1);
            } else {
              navigate({ to: "/" });
            }
          }}
          className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white backdrop-blur hover:bg-white/20"
          aria-label="Go back"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back
        </button>
        <SkipDialog
          onConfirm={() => {
            complete();
            navigate({ to: "/" });
          }}
          trigger={
            <button
              type="button"
              className="mb-3 ml-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white backdrop-blur hover:bg-white/20"
            >
              Skip for now
            </button>
          }
        />
        <div className="glass mb-3 inline-flex items-center gap-2 rounded-full border-white/15 bg-white/10 px-3 py-1 text-xs ml-2">
          <ShieldCheck className="h-3.5 w-3.5" /> 256-bit encrypted • RBI compliant
        </div>
        <h1 className="font-display text-2xl font-bold">Let's set up your profile</h1>
        <p className="mt-1 text-sm text-white/75">
          Step {step + 1} of {STEPS.length} — {STEPS[step]}
        </p>
        <div className="mt-4 flex gap-1.5">
          {STEPS.map((_, i) => (
            <div
              key={i}
              className={`h-1.5 flex-1 rounded-full transition-smooth ${
                i <= step ? "bg-white" : "bg-white/25"
              }`}
            />
          ))}
        </div>
      </header>

      <section className="flex-1 px-6 pb-6 pt-6">
        {step === 0 && <IdentityStep data={data} update={update} byKey={byKey} />}
        {step === 1 && <IncomeStep data={data} update={update} byKey={byKey} />}
        {step === 2 && <DocumentsStep data={data} update={update} byKey={byKey} />}
        {step === 3 && <PropertyStep data={data} update={update} byKey={byKey} />}
        <CustomFields questions={customByStep[step] ?? []} values={extraData} onChange={setExtraData} />

        {error && (
          <p className="mt-4 rounded-xl bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
            {error}
          </p>
        )}
      </section>

      <footer className="sticky bottom-0 mt-auto flex items-center gap-3 border-t border-border bg-background/90 px-6 py-4 backdrop-blur">
        {step > 0 && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setStep(step - 1);
            }}
            className="flex items-center gap-1 rounded-xl border border-border px-4 py-3 text-sm font-medium text-muted-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Back
          </button>
        )}
        <button
          type="button"
          onClick={next}
          disabled={submitting}
          className="bg-gradient-primary shadow-glow flex flex-1 items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold text-primary-foreground transition-smooth disabled:opacity-60"
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : step === STEPS.length - 1 ? (
            <>
              Check eligibility <CheckCircle2 className="h-4 w-4" />
            </>
          ) : (
            <>
              Continue <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </footer>
      <p className="px-6 pb-4 text-center text-[11px] text-muted-foreground">
        <SkipDialog
          onConfirm={() => {
            complete();
            navigate({ to: "/" });
          }}
          trigger={
            <button type="button" className="underline hover:text-primary">
              Skip profile setup — I'll complete it later
            </button>
          }
        />
      </p>
      <div className="hidden">{/* spacer */}</div>
      {appNumber && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 backdrop-blur-sm px-6">
          <div className="w-full max-w-sm rounded-3xl bg-card p-6 text-center shadow-elegant">
            <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-primary/10 text-primary">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <h3 className="font-display text-lg font-bold">
              {leadNumber ? "Lead created" : "Application number created"}
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              {leadNumber
                ? `Your lead is created for ${leadBankName ?? "the selected bank"}.`
                : appLocalOnly
                ? "Application number saved on this device. Add the Supabase service key to sync it."
                : "Eligibility application saved. Select a bank and tap Apply now to create a lead."}
            </p>
            <div className="mt-4 rounded-2xl border border-dashed border-primary/40 bg-primary/5 px-4 py-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Application number</p>
              <p className="font-display text-xl font-bold text-primary">{appNumber}</p>
            </div>
            {leadNumber && (
              <div className="mt-3 rounded-2xl border border-dashed border-primary/40 bg-primary/5 px-4 py-3">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Lead number</p>
                <p className="font-display text-xl font-bold text-primary">{leadNumber}</p>
              </div>
            )}
            <p className="mt-3 text-[11px] text-muted-foreground">Redirecting to your tracker…</p>
          </div>
        </div>
      )}
    </div>
  );
}

function SectionHeading({ icon, title, subtitle }: { icon: React.ReactNode; title: string; subtitle: string }) {
  return (
    <div className="mb-5 flex items-start gap-3">
      <span className="bg-secondary grid h-10 w-10 place-items-center rounded-2xl text-primary">
        {icon}
      </span>
      <div>
        <h2 className="font-display text-lg font-bold">{title}</h2>
        <p className="text-xs text-muted-foreground">{subtitle}</p>
      </div>
    </div>
  );
}

function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
    </label>
  );
}

const inputCls =
  "w-full rounded-xl border border-border bg-card px-3 py-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-primary";

function VintageInput({
  value,
  onChange,
  yearsPlaceholder = "2",
}: {
  value: number;
  onChange: (value: number) => void;
  yearsPlaceholder?: string;
}) {
  const { years, months } = splitVintageYears(value);
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="relative">
        <input
          className={`${inputCls} pr-12`}
          type="number"
          inputMode="numeric"
          min={0}
          max={50}
          step={1}
          placeholder={yearsPlaceholder}
          aria-label="Vintage years"
          value={years || ""}
          onChange={(e) => onChange(vintageYearsFromParts(e.target.value, months))}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
          yrs
        </span>
      </div>
      <div className="relative">
        <input
          className={`${inputCls} pr-10`}
          type="number"
          inputMode="numeric"
          min={0}
          max={11}
          step={1}
          placeholder="0"
          aria-label="Vintage months"
          value={months || ""}
          onChange={(e) => onChange(vintageYearsFromParts(years, e.target.value))}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
          mo
        </span>
      </div>
    </div>
  );
}

type StepProps = {
  data: KycData;
  update: (p: Partial<KycData>) => void;
  byKey: Record<string, QCfg>;
};

function fieldShown(byKey: Record<string, QCfg>, key: string) {
  const q = byKey[key];
  return !q || q.active;
}
function lbl(byKey: Record<string, QCfg>, key: string, fallback: string) {
  return byKey[key]?.label ?? fallback;
}
function ph(byKey: Record<string, QCfg>, key: string, fallback: string) {
  return byKey[key]?.placeholder ?? fallback;
}
function help(byKey: Record<string, QCfg>, key: string, fallback?: string) {
  return byKey[key]?.help_text ?? fallback;
}
function opts(byKey: Record<string, QCfg>, key: string, fallback: string[]) {
  const o = byKey[key]?.options;
  if (o && o.length) return o.map((x) => x.value);
  return fallback;
}

function pad2(value: string) {
  return value.padStart(2, "0");
}

function normalizeIdentityDate(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;

  const iso = raw.match(/\b((?:19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) return `${iso[1]}-${pad2(iso[2])}-${pad2(iso[3])}`;

  const dmy = raw.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.]((?:19|20)?\d{2})\b/);
  if (dmy) {
    const year = dmy[3].length === 2 ? `19${dmy[3]}` : dmy[3];
    return `${year}-${pad2(dmy[2])}-${pad2(dmy[1])}`;
  }

  const monthMap: Record<string, string> = {
    jan: "01",
    january: "01",
    feb: "02",
    february: "02",
    mar: "03",
    march: "03",
    apr: "04",
    april: "04",
    may: "05",
    jun: "06",
    june: "06",
    jul: "07",
    july: "07",
    aug: "08",
    august: "08",
    sep: "09",
    sept: "09",
    september: "09",
    oct: "10",
    october: "10",
    nov: "11",
    november: "11",
    dec: "12",
    december: "12",
  };
  const named = raw.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\s+((?:19|20)\d{2})\b/);
  const month = named ? monthMap[named[2].toLowerCase()] : null;
  return named && month ? `${named[3]}-${month}-${pad2(named[1])}` : null;
}

function normalizePan(value: unknown): string | null {
  const raw = String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const exact = raw.match(/[A-Z]{5}[0-9]{4}[A-Z]/);
  if (exact) return exact[0];

  const digitFix: Record<string, string> = {
    O: "0",
    Q: "0",
    D: "0",
    I: "1",
    L: "1",
    T: "1",
    Z: "2",
    S: "5",
    B: "8",
    G: "6",
  };
  const letterFix: Record<string, string> = { "0": "O", "1": "I", "5": "S", "8": "B" };
  for (let i = 0; i <= raw.length - 10; i++) {
    const candidate = raw.slice(i, i + 10);
    if (!/^[A-Z0-9]{10}$/.test(candidate)) continue;
    const fixed = candidate
      .split("")
      .map((ch, idx) => {
        if (idx < 5 || idx === 9) return letterFix[ch] ?? ch;
        return digitFix[ch] ?? ch;
      })
      .join("");
    if (/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(fixed)) return fixed;
  }

  return null;
}

function normalizeAadhaar(value: unknown): string | null {
  const raw = String(value ?? "");
  const grouped = raw.match(/\b\d{4}\s?\d{4}\s?\d{4}\b/);
  const digits = (grouped?.[0] ?? raw).replace(/\D/g, "");
  if (digits.length !== 12) return null;
  if (/^(\d)\1{11}$/.test(digits)) return null;
  return digits;
}

function splitOcrLines(text: string) {
  return text
    .replace(/[|]+/g, "\n")
    .split(/\n|\r| {2,}/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function cleanIdentityName(value: unknown, docType: "pan" | "aadhaar"): string | null {
  const name = String(value ?? "")
    .replace(/[^A-Za-z .']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (name.length < 3 || name.length > 80) return null;
  const noise =
    docType === "pan"
      ? /INCOME|TAX|GOVT|GOVERNMENT|PERMANENT|ACCOUNT|NUMBER|CARD|FATHER|SIGNATURE|DOB|DATE/i
      : /GOVERNMENT|AADHAAR|UNIQUE|IDENTIFICATION|DOB|YEAR|MALE|FEMALE|ADDRESS|VID|ENROL/i;
  if (noise.test(name)) return null;
  return /[A-Za-z]{2}/.test(name) ? name : null;
}

function extractPanNameFromText(text: string, lines: string[]) {
  const labelIndex = lines.findIndex((line) => /^name\b/i.test(line) && !/father/i.test(line));
  if (labelIndex >= 0) {
    const inline = lines[labelIndex].replace(/^name\s*[:,-]?\s*/i, "").trim();
    const inlineName = cleanIdentityName(inline, "pan");
    if (inlineName) return inlineName;

    const nextName = lines
      .slice(labelIndex + 1, labelIndex + 4)
      .map((line) => cleanIdentityName(line, "pan"))
      .find(Boolean);
    if (nextName) return nextName;
  }

  const flat = text.replace(/\s+/g, " ").trim();
  const nameMatch = flat.match(
    /\bname\b\s*[:,-]?\s+(.+?)(?=\b(?:father|date\s+of\s+birth|dob|birth|permanent|account|number|signature|income\s+tax|govt|government)\b|[A-Z]{5}\d{4}[A-Z]|$)/i,
  );
  const regexName = cleanIdentityName(nameMatch?.[1], "pan");
  if (regexName) return regexName;

  return lines.map((line) => cleanIdentityName(line, "pan")).find(Boolean) ?? null;
}

function cleanIdentityAddress(value: unknown): string | null {
  const address = String(value ?? "")
    .replace(/\s+/g, " ")
    .replace(/\b\d{4}\s?\d{4}\s?\d{4}\b/g, "")
    .trim();
  if (address.length < 8 || /^(null|undefined)$/i.test(address)) return null;
  return address.slice(0, 240);
}

function inferAadhaarAddress(lines: string[]): string | null {
  const isNoise = (line: string) =>
    /^(government|unique identification|aadhaar|vid|enrol|dob|date of birth|male|female|year of birth)$/i.test(line) ||
    /\b(?:uidai|mera aadhaar|identity|authority of india)\b/i.test(line) ||
    /\b\d{4}\s?\d{4}\s?\d{4}\b/.test(line);
  const looksAddressy = (line: string) =>
    /\b(?:address|c\/o|s\/o|d\/o|w\/o|r\/o|house|flat|road|street|lane|village|post|po|tehsil|taluka|district|dist|state|pin|pincode)\b/i.test(line) ||
    /\b[1-9]\d{5}\b/.test(line);

  const start = lines.findIndex((line) => /\baddress\b/i.test(line));
  const index = start >= 0 ? start : lines.findIndex((line) => looksAddressy(line));
  if (index < 0) return null;

  const collected: string[] = [];
  for (const raw of lines.slice(index, index + 8)) {
    const line = raw.replace(/^\s*(address|to)\s*[:,-]?\s*/i, "").trim();
    if (!line || isNoise(line)) {
      if (collected.length) break;
      continue;
    }
    collected.push(line);
    if (/\b[1-9]\d{5}\b/.test(line)) break;
  }
  return cleanIdentityAddress(collected.join(", "));
}

type IdentityScanResult = {
  full_name?: string | null;
  dob?: string | null;
  pan?: string | null;
  aadhaar?: string | null;
  address?: string | null;
  _scanError?: string | null;
};

function unwrapScanResult(value: unknown): IdentityScanResult {
  const result = ((value as any)?.data ?? value ?? {}) as IdentityScanResult;
  return result && typeof result === "object" ? result : {};
}

function hasUsefulIdentityScan(docType: "pan" | "aadhaar", result: IdentityScanResult) {
  if (docType === "pan") {
    return Boolean(normalizePan(result.pan) || cleanIdentityName(result.full_name, "pan") || normalizeIdentityDate(result.dob));
  }
  return Boolean(normalizeAadhaar(result.aadhaar) || cleanIdentityAddress(result.address));
}

function hasCompleteIdentityScan(docType: "pan" | "aadhaar", result: IdentityScanResult) {
  if (docType === "pan") {
    return Boolean(
      normalizePan(result.pan) &&
        cleanIdentityName(result.full_name, "pan") &&
        normalizeIdentityDate(result.dob),
    );
  }
  return Boolean(cleanIdentityAddress(result.address));
}

function identityResultFromText(docType: "pan" | "aadhaar", textContent = ""): IdentityScanResult {
  const patch = parseIdentityText(docType, textContent);
  return {
    full_name: patch.fullName ?? null,
    dob: patch.dob ?? null,
    pan: patch.pan ?? null,
    aadhaar: patch.aadhaar ?? null,
    address: patch.address ?? null,
  };
}

function mergeIdentityResults(primary: IdentityScanResult, fallback: IdentityScanResult): IdentityScanResult {
  return {
    full_name: primary.full_name ?? fallback.full_name ?? null,
    dob: primary.dob ?? fallback.dob ?? null,
    pan: primary.pan ?? fallback.pan ?? null,
    aadhaar: primary.aadhaar ?? fallback.aadhaar ?? null,
    address: primary.address ?? fallback.address ?? null,
    _scanError: primary._scanError ?? fallback._scanError ?? null,
  };
}

function isRateLimitError(message: unknown) {
  return /rate.?limit|too many requests|\b429\b/i.test(String(message ?? ""));
}

function normalizeCibilScore(value: unknown) {
  const score = Number(value);
  return Number.isFinite(score) && score >= 300 && score <= 900 ? score : null;
}

function scanResultCibilScore(value: unknown) {
  const result = ((value as any)?.data ?? value ?? {}) as any;
  return normalizeCibilScore(result.cibil_score);
}

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function parseIdentityText(docType: "pan" | "aadhaar", textContent = ""): Partial<KycData> {
  const text = textContent.replace(/\s+/g, " ").trim();
  const lines = splitOcrLines(textContent);
  const patch: Partial<KycData> = {};
  const dob = normalizeIdentityDate(text);
  if (dob) patch.dob = dob;

  const labelIndex = lines.findIndex((line) => /^name\b/i.test(line) && !/father/i.test(line));
  const nameCandidates = labelIndex >= 0 ? lines.slice(labelIndex + 1, labelIndex + 4) : lines;
  const name =
    docType === "pan"
      ? extractPanNameFromText(textContent, lines)
      : nameCandidates.map((line) => cleanIdentityName(line, docType)).find(Boolean);
  if (name) patch.fullName = name;

  if (docType === "pan") {
    const pan = normalizePan(text);
    if (pan) patch.pan = pan;
    return patch;
  }

  const aadhaarMatches = Array.from(text.matchAll(/\b\d{4}\s?\d{4}\s?\d{4}\b/g));
  for (const match of aadhaarMatches) {
    const start = match.index ?? 0;
    const context = text.slice(Math.max(0, start - 90), start + match[0].length + 60);
    if (/\b(?:vid|virtual|enrol|enrollment|eid)\b/i.test(context)) continue;
    const aadhaar = normalizeAadhaar(match[0]);
    if (aadhaar) {
      patch.aadhaar = aadhaar;
      break;
    }
  }
  const addressMatch = text.match(
    /\baddress\b\s*[:,-]?\s*(.+?)(?:\b(?:vid|aadhaar|unique identification|dob|year of birth)\b|\b\d{4}\s?\d{4}\s?\d{4}\b|$)/i,
  );
  const address = cleanIdentityAddress(addressMatch?.[1]) ?? inferAadhaarAddress(lines);
  if (address) patch.address = address;
  return patch;
}

async function imageFileToScanDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = objectUrl;
    });
    const maxSide = 1800;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not prepare document image.");
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", 0.86);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function IdentityStep({ data, update }: StepProps) {
  const { user } = useAuth();
  const [scanning, setScanning] = useState<"pan" | "aadhaar" | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanNotice, setScanNotice] = useState<string | null>(null);

  async function withLocalOcrText(scanInput: { imageBase64: string; textContent?: string }) {
    try {
      const local = await scanLocalImageText({ data: { imageBase64: scanInput.imageBase64 } });
      const text = String((local as any)?.text ?? "").trim();
      if (!text) return scanInput;
      return {
        ...scanInput,
        textContent: [scanInput.textContent, text].filter(Boolean).join("\n"),
      };
    } catch (ocrErr) {
      console.warn("Windows OCR failed; continuing with existing document text.", ocrErr);
      return scanInput;
    }
  }

  async function fileToScanInput(file: File): Promise<{ imageBase64: string; textContent?: string }> {
    if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
      const pdfjs = await import("pdfjs-dist");
      // @ts-ignore
      const PdfWorker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?worker")).default;
      if (!(pdfjs.GlobalWorkerOptions as any).workerPort) {
        (pdfjs.GlobalWorkerOptions as any).workerPort = new PdfWorker();
      }
      const buf = await file.arrayBuffer();
      const doc = await pdfjs.getDocument({ data: buf }).promise;
      const page = await doc.getPage(1);
      const text = await page.getTextContent();
      const textContent = text.items.map((item: any) => item.str).join(" ");
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const canvasContext = canvas.getContext("2d");
      if (!canvasContext) throw new Error("Could not render PDF document.");
      await page.render({ canvas, canvasContext, viewport } as never).promise;
      return withLocalOcrText({ imageBase64: canvas.toDataURL("image/jpeg", 0.88), textContent });
    }

    return withLocalOcrText({ imageBase64: await imageFileToScanDataUrl(file) });
  }

  async function scanIdentityDocument(
    docType: "pan" | "aadhaar",
    scanInput: { imageBase64: string; textContent?: string },
  ): Promise<IdentityScanResult> {
    return identityResultFromText(docType, scanInput.textContent);
  }

  async function handleUpload(docType: "pan" | "aadhaar", file: File) {
    if (!user?.id) return;
    setScanError(null);
    setScanNotice(null);
    setScanning(docType);
    let uploadMarked = false;
    try {
      const scanInput = await fileToScanInput(file);
      const ext = file.name.split(".").pop() || "jpg";
      const path = `${user.id}/${docType}-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from("kyc-docs").upload(path, file, {
        upsert: true,
        contentType: file.type,
      });
      if (upErr) {
        console.warn("KYC document storage upload failed; continuing with local scan.", upErr);
      }

      const patch: Partial<KycData> = docType === "pan"
        ? { panCardPath: upErr ? `local:${docType}:${Date.now()}` : path }
        : { aadhaarCardPath: upErr ? `local:${docType}:${Date.now()}` : path };
      update(patch);
      uploadMarked = true;

      const scanned = await scanIdentityDocument(docType, scanInput);
      const textPatch: Partial<KycData> = parseIdentityText(docType, scanInput.textContent);
      const fieldPatch: Partial<KycData> = {};
      if (docType === "pan") {
        const serviceName = cleanIdentityName(scanned.full_name, "pan") ?? textPatch.fullName;
        const serviceDob = normalizeIdentityDate(scanned.dob) ?? textPatch.dob;
        const pan = normalizePan(scanned.pan) ?? textPatch.pan;
        if (serviceName) fieldPatch.fullName = serviceName;
        if (serviceDob) fieldPatch.dob = serviceDob;
        if (pan) fieldPatch.pan = pan;
      }
      if (docType === "aadhaar") {
        const aadhaar = normalizeAadhaar(scanned.aadhaar) ?? textPatch.aadhaar;
        const address = cleanIdentityAddress(scanned.address) ?? textPatch.address;
        if (aadhaar) fieldPatch.aadhaar = aadhaar;
        if (address) fieldPatch.address = address;
      }
      update(fieldPatch);
      const nextData = { ...data, ...patch, ...fieldPatch };
      if (docType === "pan") {
        const missing = [
          !nextData.pan ? "PAN number" : null,
          !nextData.fullName ? "name" : null,
          !nextData.dob ? "DOB" : null,
        ].filter(Boolean);
        setScanNotice(
          scanned._scanError
            ? `PAN uploaded, but AI scan failed: ${scanned._scanError}`
            : missing.length
            ? `PAN uploaded. Auto-read missed ${missing.join(", ")}; you can enter it manually.`
            : "PAN details filled from the card.",
        );
      } else {
        setScanNotice(
          scanned._scanError
            ? `Aadhaar uploaded, but AI scan failed: ${scanned._scanError}`
            : nextData.address
            ? "Aadhaar address filled from the card."
            : "Aadhaar uploaded. Auto-read could not find the address; please upload the address side or enter it manually.",
        );
      }
    } catch (e: any) {
      console.error(e);
      if (uploadMarked) {
        setScanNotice("Document uploaded. Auto-read did not fill details, but you can continue or enter them manually.");
      } else {
        setScanError("Upload failed. Please try a clearer JPG, PNG or PDF.");
      }
    } finally {
      setScanning(null);
    }
  }

  return (
    <>
      <SectionHeading
        icon={<IdCard className="h-5 w-5" />}
        title="Identity verification"
        subtitle="Upload your PAN and Aadhaar — we'll auto-extract the details."
      />
      <div className="space-y-4">
        <DocUploadCard
          title="PAN Card"
          path={data.panCardPath}
          scanning={scanning === "pan"}
          onFile={(f) => handleUpload("pan", f)}
        />
        <DocUploadCard
          title="Aadhaar Card"
          path={data.aadhaarCardPath}
          scanning={scanning === "aadhaar"}
          onFile={(f) => handleUpload("aadhaar", f)}
        />

        {scanError && (
          <p className="rounded-xl bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">{scanError}</p>
        )}
        {scanNotice && !scanError && (
          <p className="rounded-xl border border-primary/20 bg-primary/5 px-3 py-2 text-xs font-medium text-primary">{scanNotice}</p>
        )}

        {(data.panCardPath || data.aadhaarCardPath || data.pan || data.aadhaar || data.fullName || data.dob || data.address) && (
          <div className="rounded-2xl border border-border bg-secondary/30 p-4 space-y-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Extracted details</p>
            <ExtractedField label="Full name" value={data.fullName} onChange={(v) => update({ fullName: v })} />
            <ExtractedField label="Date of birth" type="date" value={data.dob} onChange={(v) => update({ dob: v })} />
            <ExtractedField label="PAN" value={data.pan} onChange={(v) => update({ pan: v.toUpperCase() })} />
            <ExtractedField label="Aadhaar" value={data.aadhaar} onChange={(v) => update({ aadhaar: v.replace(/\D/g, "").slice(0, 12) })} />
            <ExtractedField label="Address" value={data.address} onChange={(v) => update({ address: v })} multiline />
          </div>
        )}
      </div>
    </>
  );
}

function DocUploadCard({
  title,
  path,
  scanning,
  onFile,
}: {
  title: string;
  path?: string;
  scanning: boolean;
  onFile: (f: File) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <button
      type="button"
      onClick={() => ref.current?.click()}
      disabled={scanning}
      className={`flex w-full items-center gap-3 rounded-2xl border-2 border-dashed px-4 py-4 text-left transition-smooth ${
        path ? "border-primary/40 bg-primary/5" : "border-border bg-card"
      } ${scanning ? "opacity-70" : "hover:border-primary/60"}`}
    >
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary">
        {scanning ? <Loader2 className="h-5 w-5 animate-spin" /> : path ? <CheckCircle2 className="h-5 w-5" /> : <Upload className="h-5 w-5" />}
      </span>
      <div className="flex-1">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-[11px] text-muted-foreground">
          {scanning ? "Scanning…" : path ? "Uploaded — tap to replace" : "Tap to upload (JPG/PNG/PDF)"}
        </p>
      </div>
      <input
        ref={ref}
        type="file"
        accept="image/*,application/pdf"
        
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
    </button>
  );
}

function ExtractedField({
  label,
  value,
  onChange,
  type = "text",
  multiline,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  multiline?: boolean;
}) {
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
      {multiline ? (
        <textarea
          rows={2}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
        />
      ) : (
        <input
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-primary"
        />
      )}
    </label>
  );
}

function IncomeStep({ data, update, byKey }: StepProps) {
  const { user } = useAuth();
  const empOpts = opts(byKey, "employmentType", ["Salaried", "Self-employed", "Business"]);
  const [cibilScanning, setCibilScanning] = useState(false);
  const [cibilError, setCibilError] = useState<string | null>(null);
  const [cibilDebug] = useState<{
    timestamp: string;
    fileName: string;
    fileType: string;
    fileSize: number;
    pages: number;
    extractedText: string;
    regexMatches: string[];
    responses: any[];
    parsedScore: number | null;
  } | null>(null);
  const cibilRef = useRef<HTMLInputElement>(null);

  function parseCibilScoreFromText(text: string): number | null {
    const cleaned = text.replace(/\s+/g, " ");
    const matches = Array.from(cleaned.matchAll(/\b([3-8]\d{2}|900)\b/g));
    const ranked = matches
      .map((match) => {
        const value = Number(match[1]);
        const index = match.index ?? 0;
        const before = cleaned.slice(Math.max(0, index - 120), index).toLowerCase();
        const after = cleaned.slice(index + match[0].length, index + match[0].length + 120).toLowerCase();
        const context = `${before} ${after}`;
        const tight = cleaned.slice(Math.max(0, index - 12), index + match[0].length + 12).toLowerCase();
        let weight = 0;
        if (/(?:cibil|credit|bureau|transunion|cir)\s*(?:score|rank)?[^0-9]{0,80}$/i.test(before)) weight += 12;
        if (/(?:score|rank)[^0-9]{0,50}$/i.test(before)) weight += 8;
        if (/^(?:[^0-9]{0,30})(?:cibil|credit|bureau|transunion|score|rank)/i.test(after)) weight += 4;
        if (/your\s+(?:cibil|credit)\s+score|score\s+is|score\s*[:=-]\s*$/i.test(before)) weight += 8;
        if (matches.filter((m) => Number(m[1]) === value).length > 1) weight += 3;
        if (/300\s*[-–—to]+\s*900|900\s*[-–—to]+\s*300/.test(tight) || /(?:range|between|min(?:imum)?|max(?:imum)?|score\s*\()/.test(context)) weight -= 30;
        if (value === 300 || value === 900) weight -= 8;
        if (/(?:phone|mobile|account|enquiry|amount|rs\.?|₹|date|pin|pincode)/.test(context)) weight -= 5;
        return { value, weight };
      })
      .filter((candidate) => candidate.weight > 0)
      .sort((a, b) => b.weight - a.weight || b.value - a.value);
    return ranked[0]?.value ?? null;
  }

  async function handleCibilUpload(file: File) {
    if (!user?.id) return;
    setCibilError(null);
    setCibilScanning(true);
    try {
      const ext = file.name.split(".").pop() || "pdf";
      const path = `${user.id}/cibil-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from("kyc-docs").upload(path, file, {
        upsert: true,
        contentType: file.type,
      });
      if (upErr) {
        console.warn("CIBIL report storage upload failed; continuing with local scan.", upErr);
      }
      const savedPath = upErr ? `local:cibil:${Date.now()}` : path;
      update({ cibilReportPath: savedPath });

      let imagesB64: string[] = [];
      let pdfText = "";
      if (file.type.startsWith("image/")) {
        imagesB64 = [await imageFileToScanDataUrl(file)];
      } else if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
        const pdfjs = await import("pdfjs-dist");
        // @ts-ignore
        const PdfWorker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?worker")).default;
        if (!(pdfjs.GlobalWorkerOptions as any).workerPort) {
          (pdfjs.GlobalWorkerOptions as any).workerPort = new PdfWorker();
        }
        const buf = await file.arrayBuffer();
        const doc = await pdfjs.getDocument({ data: buf }).promise;
        const pages = Math.min(doc.numPages, 3);
        for (let i = 1; i <= pages; i++) {
          const page = await doc.getPage(i);
          const text = await page.getTextContent();
          pdfText += `\n--- Page ${i} ---\n${text.items.map((item: any) => item.str).join(" ")}`;
          const v = page.getViewport({ scale: 2 });
          const canvas = document.createElement("canvas");
          canvas.width = v.width;
          canvas.height = v.height;
          const ctx = canvas.getContext("2d")!;
          await page.render({ canvas, canvasContext: ctx, viewport: v } as never).promise;
          imagesB64.push(canvas.toDataURL("image/jpeg", 0.85));
        }
      } else {
        setCibilError("Unsupported file — please enter your score manually below.");
      }

      let foundScore: number | null = null;
      let aiScanError: string | null = null;
      if (pdfText.trim()) {
        foundScore = parseCibilScoreFromText(pdfText);
      }
      if (!foundScore && (pdfText.trim() || imagesB64.length > 0)) {
        try {
          const localScan = await scanKycDocument({
            data: { imageBase64: imagesB64[0], textContent: pdfText, docType: "cibil" },
          });
          foundScore = scanResultCibilScore(localScan);
        } catch (localErr: any) {
          aiScanError = localErr?.message || "Local CIBIL scanner failed.";
          console.warn("Local CIBIL scanner failed.", localErr);
        }
      }
      if (!foundScore && !isRateLimitError(aiScanError) && (pdfText.trim() || imagesB64.length > 0)) {
        try {
          const { data: res, error } = await supabase.functions.invoke("scan-kyc", {
            body: { imageBase64: imagesB64[0], textContent: pdfText, docType: "cibil" },
          });
          if (error) throw error;
          foundScore = scanResultCibilScore(res);
        } catch (scanErr: any) {
          aiScanError = scanErr?.message || aiScanError || "CIBIL scanner failed.";
          console.warn("CIBIL edge scanner failed.", scanErr);
        }
      }
      if (foundScore) {
        update({ cibilScore: foundScore });
        if (isSupabaseUuid(user.id)) {
          const { error: saveErr } = await supabase
            .from("kyc_submissions")
            .upsert({ user_id: user.id, cibil_score: foundScore, cibil_report_path: savedPath }, { onConflict: "user_id" });
          if (saveErr) {
            console.warn("CIBIL score save failed; keeping local onboarding state.", saveErr);
          }
        }
      } else if (imagesB64.length > 0 || pdfText.trim()) {
        setCibilError(
          isRateLimitError(aiScanError)
            ? "CIBIL report uploaded, but AI scan is rate-limited. Wait about 60 seconds, then upload again or enter the score manually."
            : "Couldn't read score automatically - enter it manually below.",
        );
      }
    } catch (e: any) {
      console.error(e);
      setCibilError(e?.message || "Upload failed — enter score manually");
    } finally {
      setCibilScanning(false);
    }
  }

  return (
    <>
      <SectionHeading
        icon={<Building2 className="h-5 w-5" />}
        title="Employment & income"
        subtitle="Banks use this to compute eligibility, FOIR and employment stability."
      />
      <div className="space-y-4">
        {fieldShown(byKey, "employmentType") && (
          <Field label={lbl(byKey, "employmentType", "Employment type")} hint={help(byKey, "employmentType")}>
            <div className="grid grid-cols-3 gap-2">
              {empOpts.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => update({ employmentType: t as KycData["employmentType"] })}
                  className={`rounded-xl border px-2 py-2.5 text-xs font-semibold transition-smooth ${
                    data.employmentType === t
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </Field>
        )}
        {data.employmentType === "Salaried" && fieldShown(byKey, "serviceVintageYears") && (
          <Field
            label={lbl(byKey, "serviceVintageYears", "Service vintage")}
            hint={help(byKey, "serviceVintageYears", "Enter years and months in current job or continuous salaried employment.")}
          >
            <VintageInput
              value={data.serviceVintageYears}
              yearsPlaceholder={ph(byKey, "serviceVintageYears", "2")}
              onChange={(serviceVintageYears) => update({ serviceVintageYears })}
            />
          </Field>
        )}
        {data.employmentType !== "Salaried" && fieldShown(byKey, "businessVintageYears") && (
          <Field
            label={lbl(byKey, "businessVintageYears", "Business vintage")}
            hint={help(byKey, "businessVintageYears", "Enter years and months your business or self-employed practice has been running.")}
          >
            <VintageInput
              value={data.businessVintageYears}
              yearsPlaceholder={ph(byKey, "businessVintageYears", "3")}
              onChange={(businessVintageYears) => update({ businessVintageYears })}
            />
          </Field>
        )}
        {fieldShown(byKey, "monthlyIncome") && (
          <Field label={lbl(byKey, "monthlyIncome", "Monthly income (₹)")} hint={help(byKey, "monthlyIncome")}>
            <input
              className={inputCls}
              type="number"
              inputMode="numeric"
              placeholder={ph(byKey, "monthlyIncome", "95000")}
              value={data.monthlyIncome || ""}
              onChange={(e) => update({ monthlyIncome: Number(e.target.value) })}
            />
          </Field>
        )}
        <Field
          label="Existing EMI (₹/month)"
          hint="Total of all current loan EMIs (home, car, personal, credit-card etc.). Enter 0 if none."
        >
          <input
            className={inputCls}
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="0"
            value={data.existingEmi === null || data.existingEmi === undefined ? "" : data.existingEmi}
            onChange={(e) => {
              const v = e.target.value;
              update({ existingEmi: v === "" ? null : Math.max(0, Number(v)) });
            }}
          />
        </Field>
        {fieldShown(byKey, "bankName") && (
          <Field label={lbl(byKey, "bankName", "Salary bank")} hint={help(byKey, "bankName")}>
            <input
              className={inputCls}
              placeholder={ph(byKey, "bankName", "HDFC Bank")}
              value={data.bankName}
              onChange={(e) => update({ bankName: e.target.value })}
            />
          </Field>
        )}

        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-secondary text-primary">
              <FileText className="h-5 w-5" />
            </span>
            <div className="flex-1">
              <p className="text-sm font-semibold">CIBIL / credit score</p>
              <p className="text-[11px] text-muted-foreground">
                Upload your CIBIL report and we'll auto-read the score, or enter it manually.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => cibilRef.current?.click()}
            disabled={cibilScanning}
            className={`mt-3 flex w-full items-center gap-2 rounded-xl border-2 border-dashed px-3 py-3 text-left text-xs font-semibold transition-smooth ${
              data.cibilReportPath ? "border-primary/50 bg-primary/5 text-primary" : "border-border text-muted-foreground"
            } disabled:opacity-60`}
          >
            {cibilScanning ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : data.cibilReportPath ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span className="flex-1">
              {cibilScanning
                ? "Scanning report…"
                : data.cibilReportPath
                ? "Report uploaded — replace"
                : "Upload CIBIL report (PDF or image)"}
            </span>
          </button>
          <input
            ref={cibilRef}
            type="file"
            accept="application/pdf,image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleCibilUpload(f);
              e.target.value = "";
            }}
          />
          <div className="mt-3">
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Score (300–900)
            </span>
            <input
              className={`${inputCls} mt-1`}
              type="number"
              inputMode="numeric"
              min={300}
              max={900}
              placeholder="e.g. 760"
              value={data.cibilScore || ""}
              onChange={(e) => update({ cibilScore: Number(e.target.value) || undefined })}
            />
          </div>
          {cibilError && (
            <p className="mt-2 text-[11px] font-medium text-destructive">{cibilError}</p>
          )}
          {false && cibilDebug && (
            <details className="mt-3 rounded-xl border border-border bg-secondary/40 p-3 text-[11px]" open>
              <summary className="cursor-pointer font-semibold">
                Scan debug — pages: {cibilDebug.pages} · parsed: {cibilDebug.parsedScore ?? "null"} · matches: {cibilDebug.regexMatches.length}
              </summary>
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([JSON.stringify(cibilDebug, null, 2)], { type: "application/json" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `cibil-debug-${cibilDebug.timestamp.replace(/[:.]/g, "-")}.json`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                }}
                className="mt-2 inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[10px] font-semibold"
              >
                <Download className="h-3 w-3" /> Download debug JSON
              </button>
              <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-all text-[10px] text-muted-foreground">
{JSON.stringify({ timestamp: cibilDebug.timestamp, file: cibilDebug.fileName, parsedScore: cibilDebug.parsedScore, regexMatches: cibilDebug.regexMatches, responses: cibilDebug.responses }, null, 2)}
              </pre>
            </details>
          )}
        </div>
      </div>
    </>
  );
}

function DocumentsStep({ data, update, byKey }: StepProps) {
  return (
    <>
      <SectionHeading
        icon={<FileText className="h-5 w-5" />}
        title="Income documents"
        subtitle="Upload PDFs or images. Files stay on this device."
      />
      <div className="space-y-3">
        {fieldShown(byKey, "salarySlip") && data.employmentType === "Salaried" && (
          <FileDrop
            label={lbl(byKey, "salarySlip", "Latest salary slip")}
            accept="application/pdf,image/*"
            value={data.salarySlipName}
            onFile={(name) => update({ salarySlipName: name })}
          />
        )}
        {fieldShown(byKey, "bankStatement") && (
          <FileDrop
            label={lbl(byKey, "bankStatement", "6-month bank statement")}
            accept="application/pdf"
            value={data.bankStatementName}
            onFile={(name) => update({ bankStatementName: name })}
          />
        )}
        {data.employmentType !== "Salaried" && (
          <p className="rounded-xl bg-secondary px-3 py-2 text-[11px] text-muted-foreground">
            Self-employed and business applicants can attach ITR later from the Profile screen.
          </p>
        )}
      </div>
    </>
  );
}

function FileDrop({
  label,
  accept,
  value,
  onFile,
}: {
  label: string;
  accept: string;
  value?: string;
  onFile: (name: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <button
      type="button"
      onClick={() => ref.current?.click()}
      className={`flex w-full items-center gap-3 rounded-2xl border-2 border-dashed px-4 py-4 text-left transition-smooth ${
        value ? "border-primary/50 bg-primary/5" : "border-border bg-card"
      }`}
    >
      <span
        className={`grid h-10 w-10 place-items-center rounded-xl ${
          value ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
        }`}
      >
        {value ? <CheckCircle2 className="h-5 w-5" /> : <Upload className="h-5 w-5" />}
      </span>
      <span className="flex-1">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-[11px] text-muted-foreground">
          {value ?? "Tap to upload (PDF / image)"}
        </span>
      </span>
      <input
        ref={ref}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f.name);
        }}
      />
    </button>
  );
}

function PropertyStep({ data, update, byKey }: StepProps) {
  const ltv = data.propertyValue
    ? Math.round(((data.propertyValue - data.downPayment) / data.propertyValue) * 100)
    : 0;
  const ptOpts = opts(byKey, "propertyType", ["Apartment", "Independent House", "Plot", "Under Construction"]);
  return (
    <>
      <SectionHeading
        icon={<Home className="h-5 w-5" />}
        title="Property details"
        subtitle="Helps us match LTV-friendly lenders and processing fee waivers."
      />
      <div className="space-y-4">
        {fieldShown(byKey, "propertyType") && (
          <Field label={lbl(byKey, "propertyType", "Property type")} hint={help(byKey, "propertyType")}>
            <div className="grid grid-cols-2 gap-2">
              {ptOpts.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => update({ propertyType: t as KycData["propertyType"] })}
                  className={`rounded-xl border px-2 py-2.5 text-xs font-semibold transition-smooth ${
                    data.propertyType === t
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </Field>
        )}
        {fieldShown(byKey, "propertyCity") && (
          <Field label={lbl(byKey, "propertyCity", "City")} hint={help(byKey, "propertyCity")}>
            <input
              className={inputCls}
              placeholder={ph(byKey, "propertyCity", "Bengaluru")}
              value={data.propertyCity}
              onChange={(e) => update({ propertyCity: e.target.value })}
            />
          </Field>
        )}
        {fieldShown(byKey, "propertyValue") && (
          <Field label={lbl(byKey, "propertyValue", "Property value (₹)")} hint={help(byKey, "propertyValue")}>
            <input
              className={inputCls}
              type="number"
              inputMode="numeric"
              placeholder={ph(byKey, "propertyValue", "8500000")}
              value={data.propertyValue || ""}
              onChange={(e) => update({ propertyValue: Number(e.target.value) })}
            />
          </Field>
        )}
        {fieldShown(byKey, "downPayment") && (
          <Field
            label={lbl(byKey, "downPayment", "Down payment (₹)")}
            hint={data.propertyValue ? `Loan-to-value: ${ltv}%` : help(byKey, "downPayment")}
          >
            <input
              className={inputCls}
              type="number"
              inputMode="numeric"
              placeholder={ph(byKey, "downPayment", "1700000")}
              value={data.downPayment || ""}
              onChange={(e) => update({ downPayment: Number(e.target.value) })}
            />
          </Field>
        )}
      </div>
    </>
  );
}

function CustomFields({
  questions,
  values,
  onChange,
}: {
  questions: QCfg[];
  values: Record<string, any>;
  onChange: (next: Record<string, any>) => void;
}) {
  if (!questions.length) return null;
  const set = (k: string, v: any) => onChange({ ...values, [k]: v });
  return (
    <div className="mt-5 space-y-4 border-t border-border pt-5">
      {questions.map((q) => {
        const v = values[q.key] ?? "";
        const label = q.required ? `${q.label} *` : q.label;
        if (q.field_type === "select") {
          return (
            <Field key={q.id} label={label} hint={q.help_text ?? undefined}>
              <select className={inputCls} value={v} onChange={(e) => set(q.key, e.target.value)}>
                <option value="">Select…</option>
                {q.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Field>
          );
        }
        if (q.field_type === "segmented") {
          return (
            <Field key={q.id} label={label} hint={q.help_text ?? undefined}>
              <div className="grid grid-cols-2 gap-2">
                {q.options.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    onClick={() => set(q.key, o.value)}
                    className={`rounded-xl border px-2 py-2.5 text-xs font-semibold transition-smooth ${
                      v === o.value
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-muted-foreground"
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </Field>
          );
        }
        if (q.field_type === "file") {
          return (
            <FileDrop
              key={q.id}
              label={label}
              accept="application/pdf,image/*"
              value={typeof v === "string" ? v : undefined}
              onFile={(name) => set(q.key, name)}
            />
          );
        }
        return (
          <Field key={q.id} label={label} hint={q.help_text ?? undefined}>
            <input
              className={inputCls}
              type={q.field_type === "number" ? "number" : q.field_type === "tel" ? "tel" : "text"}
              inputMode={q.field_type === "number" ? "numeric" : undefined}
              placeholder={q.placeholder ?? ""}
              value={v}
              onChange={(e) => set(q.key, q.field_type === "number" ? Number(e.target.value) : e.target.value)}
            />
          </Field>
        );
      })}
    </div>
  );
}

function SkipDialog({ onConfirm, trigger }: { onConfirm: () => void; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <span onClick={() => setOpen(true)}>{trigger}</span>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Skip profile setup?</AlertDialogTitle>
          <AlertDialogDescription>
            Without these details we can't match you with personalised loan offers or pre-fill bank applications. You can complete this later from your profile.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep setting up</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Skip anyway</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
