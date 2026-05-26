import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BadgeIndianRupee,
  Car,
  Home,
  Landmark,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { MobileShell } from "@/components/MobileShell";
import { formatINR } from "@/lib/loan-data";
import { useAuth } from "@/lib/auth-store";
import { supabase } from "@/integrations/supabase/client";
import { isSupabaseUuid } from "@/lib/user-id";

export const Route = createFileRoute("/active-loans")({
  head: () => ({ meta: [{ title: "Active Loans - LoanMatch AI" }] }),
  component: ActiveLoansPage,
});

type ActiveLoan = {
  bankName?: string;
  loanType?: string;
  accountStatus?: string;
  outstanding?: number | null;
  emiAmount?: number | null;
  tenureMonths?: number | null;
  roi?: number | null;
  cibilScore?: number | null;
};

type LoanCategory =
  | "home"
  | "personal"
  | "car"
  | "education"
  | "business"
  | "credit-card"
  | "other";

const loanTypes = [
  {
    title: "Home loan",
    category: "home" as const,
    icon: Home,
    tone: "bg-primary/10 text-primary",
  },
  {
    title: "Personal loan",
    category: "personal" as const,
    icon: BadgeIndianRupee,
    tone: "bg-amber-100 text-amber-700",
  },
  {
    title: "Car loan",
    category: "car" as const,
    icon: Car,
    tone: "bg-sky-100 text-sky-700",
  },
];

const loanGroups = loanTypes;

function ActiveLoansPage() {
  const { user } = useAuth();
  const [remoteLoans, setRemoteLoans] = useState<ActiveLoan[]>([]);
  const [remoteCibilScore, setRemoteCibilScore] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const localCibilScore = readSavedCibilScore(user?.id);
  const cibilScore = remoteCibilScore ?? localCibilScore;
  const loans = useMemo(() => {
    const localLoans = readActiveLoans(user?.id);
    return dedupeLoans([...remoteLoans, ...localLoans]).filter(shouldShowActiveLoan);
  }, [remoteLoans, user?.id]);
  const totalOutstanding = loans.reduce((sum, loan) => sum + (loan.outstanding || 0), 0);
  const totalEmi = loans.reduce((sum, loan) => sum + (loan.emiAmount || 0), 0);
  const typeCounts = loanTypes
    .map((type) => {
      const matchingLoans = loans.filter(
        (loan) => categoryForLoanType(loan.loanType) === type.category,
      );
      return {
        ...type,
        count: matchingLoans.length,
        outstanding: matchingLoans.reduce((sum, loan) => sum + (loan.outstanding || 0), 0),
        emi: matchingLoans.reduce((sum, loan) => sum + (loan.emiAmount || 0), 0),
      };
    })
    .filter((type) => type.count > 0);
  const groupedLoans = loanGroups
    .map((type) => ({
      ...type,
      loans: loans.filter((loan) => categoryForLoanType(loan.loanType) === type.category),
    }))
    .filter((type) => type.loans.length > 0);

  useEffect(() => {
    let active = true;
    async function loadRemoteLoans() {
      if (!user?.id || !isSupabaseUuid(user.id)) {
        setRemoteLoans([]);
        setRemoteCibilScore(null);
        return;
      }
      try {
        const { data } = await supabase
          .from("kyc_submissions")
          .select("extra_data")
          .eq("user_id", user.id)
          .maybeSingle();
        if (!active) return;
        const extra =
          data?.extra_data && typeof data.extra_data === "object"
            ? (data.extra_data as Record<string, unknown>)
            : {};
        const activeLoans = Array.isArray(extra.activeLoans)
          ? (extra.activeLoans as ActiveLoan[])
          : [];
        setRemoteLoans(activeLoans);
        setRemoteCibilScore(
          Number((extra as any).cibilScore ?? (extra as any).cibil_score ?? 0) || null,
        );
      } catch (error) {
        console.warn("[Active loans] Remote CIBIL data lookup failed; using local data.", error);
        if (!active) return;
        setRemoteLoans([]);
        setRemoteCibilScore(null);
      }
    }
    loadRemoteLoans();
    return () => {
      active = false;
    };
  }, [user?.id]);

  async function handleDeleteCibilData() {
    if (!user?.id) {
      setActionStatus("Please login to delete saved CIBIL data.");
      return;
    }
    const confirmed = window.confirm(
      "Delete saved CIBIL scan data, active loans and score for this account?",
    );
    if (!confirmed) return;

    setDeleting(true);
    setActionStatus(null);
    try {
      clearLocalCibilData(user.id);
      setRemoteLoans([]);
      setRemoteCibilScore(null);

      if (isSupabaseUuid(user.id)) {
        const { data, error: loadError } = await supabase
          .from("kyc_submissions")
          .select("extra_data")
          .eq("user_id", user.id)
          .maybeSingle();
        if (loadError) throw loadError;

        const extra = stripCibilExtraData((data as any)?.extra_data);
        const { error } = await supabase
          .from("kyc_submissions")
          .update({
            cibil_score: null,
            cibil_report_path: null,
            bank_name: null,
            extra_data: extra,
          } as never)
          .eq("user_id", user.id);
        if (error) throw error;
      }

      setActionStatus("CIBIL data deleted. Upload a fresh report to scan again.");
    } catch (error: any) {
      setActionStatus(error?.message || "Could not delete CIBIL data. Please try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <MobileShell>
      <header className="px-5 pb-4 pt-8">
        <Link
          to="/"
          className="mb-5 inline-flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-soft"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-primary">
          CIBIL loans
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold">All active loan types</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Review only active home, car and personal loans captured from CIBIL.
        </p>
      </header>

      <section className="px-5">
        <div className="grid grid-cols-3 gap-2">
          <Mini label="Active" value={String(loans.length)} />
          <Mini label="CIBIL" value={cibilScore ? String(cibilScore) : "--"} />
          <Mini label="Total EMI" value={loans.length ? formatINR(totalEmi) : "--"} />
        </div>
        {user?.id ? (
          <button
            type="button"
            onClick={handleDeleteCibilData}
            disabled={deleting}
            className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-destructive/25 bg-destructive/10 px-3 text-xs font-bold text-destructive transition-smooth disabled:opacity-60"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {deleting ? "Deleting CIBIL data..." : "Delete CIBIL data"}
          </button>
        ) : null}
        {actionStatus ? (
          <p className="mt-2 rounded-xl bg-secondary px-3 py-2 text-xs font-medium text-muted-foreground">
            {actionStatus}
          </p>
        ) : null}
      </section>

      {loans.length > 0 ? (
        <section className="px-5">
          <div className="mt-4 space-y-5">
            {groupedLoans.map((group) => {
              const GroupIcon = group.icon;
              return (
                <div key={group.category}>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={`grid h-8 w-8 place-items-center rounded-xl ${group.tone}`}>
                        <GroupIcon className="h-4 w-4" />
                      </span>
                      <h2 className="truncate font-display text-sm font-bold">{group.title}</h2>
                    </div>
                    <span className="rounded-full bg-secondary px-2 py-1 text-[10px] font-bold text-muted-foreground">
                      {group.loans.length}
                    </span>
                  </div>
                  <div className="space-y-3">
                    {group.loans.map((loan, index) => (
                      <article
                        key={`${group.category}-${loan.bankName}-${loan.loanType}-${loan.outstanding}-${index}`}
                        className="active-loan-card rounded-3xl border border-border bg-card p-4 shadow-card"
                      >
                        <p className="active-loan-badge mb-3 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
                          <ShieldCheck className="h-3.5 w-3.5" />{" "}
                          {loan.accountStatus || "Active account"}
                        </p>
                        <div className="flex items-center gap-3">
                          <span
                            className={`grid h-11 w-11 flex-shrink-0 place-items-center rounded-2xl ${group.tone}`}
                          >
                            <GroupIcon className="h-5 w-5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-display text-lg font-bold">
                              {loan.bankName || "Lender not captured"}
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {loan.loanType || group.title} | ROI{" "}
                              {loan.roi ? `${loan.roi}%` : "not captured"} | CIBIL{" "}
                              {loan.cibilScore || "not captured"}
                            </p>
                          </div>
                        </div>
                        <div className="mt-4 grid grid-cols-3 gap-2">
                          <Mini
                            label="Outstanding"
                            value={loan.outstanding != null ? formatINR(loan.outstanding) : "--"}
                          />
                          <Mini
                            label="EMI"
                            value={loan.emiAmount != null ? formatINR(loan.emiAmount) : "--"}
                          />
                          <Mini label="Tenure" value={formatLoanTenure(loan)} />
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <section className="px-5">
          <div className="rounded-3xl border border-border bg-card p-4 shadow-card">
            <div className="flex gap-3">
              <span className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
                <Landmark className="h-5 w-5" />
              </span>
              <div>
                <h2 className="font-display text-base font-bold">
                  {cibilScore
                    ? `CIBIL score ${cibilScore} captured`
                    : "No active loan data captured yet"}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {cibilScore
                    ? "No active home, car or personal loans were found in this report."
                    : "Scan a CIBIL report to show each active account with lender, type, EMI and outstanding amount."}
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {typeCounts.length > 0 ? (
        <section className="mt-5 px-5">
          <div className="grid grid-cols-2 gap-2">
            {typeCounts.map((loan) => {
              const Icon = loan.icon;
              return (
                <article
                  key={loan.title}
                  className="rounded-xl border border-border bg-card p-2.5 shadow-soft"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`grid h-7 w-7 place-items-center rounded-lg ${loan.tone}`}>
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="rounded-full bg-secondary px-1.5 py-0.5 text-[9px] font-bold text-muted-foreground">
                      {loan.count}
                    </span>
                  </div>
                  <h2 className="mt-1.5 truncate font-display text-xs font-bold">{loan.title}</h2>
                  <div className="mt-1.5 space-y-1">
                    <CompactMetric label="Out" value={formatINR(loan.outstanding)} />
                    <CompactMetric label="EMI" value={formatINR(loan.emi)} />
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="mt-5 px-5 pb-4">
        <Link
          to="/balance-transfer"
          className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-primary px-4 text-sm font-bold text-primary-foreground shadow-soft transition-smooth hover:scale-[1.01]"
        >
          Scan CIBIL report <ArrowRight className="h-4 w-4" />
        </Link>
      </section>
    </MobileShell>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-background/70 px-2.5 py-2">
      <p className="truncate text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-0.5 truncate text-xs font-bold">{value}</p>
    </div>
  );
}

function CompactMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-1 rounded-md bg-background/70 px-1.5 py-1">
      <p className="shrink-0 text-[8px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="truncate text-[10px] font-bold">{value}</p>
    </div>
  );
}

function userScopedKey(name: string, uid?: string | null) {
  return uid ? `loanmatch.${name}.${uid}` : null;
}

function clearLocalCibilData(uid: string) {
  if (typeof window === "undefined") return;
  const activeLoansKey = userScopedKey("activeLoans", uid);
  const btLoanKey = userScopedKey("btLoan", uid);
  const kycKey = `loanmatch.kyc.${uid}`;
  const profileKey = `loanmatch.profile.${uid}.v1`;
  if (activeLoansKey) window.localStorage.removeItem(activeLoansKey);
  if (btLoanKey) window.localStorage.removeItem(btLoanKey);

  try {
    const raw = window.localStorage.getItem(kycKey);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      window.localStorage.removeItem(kycKey);
      return;
    }

    const next = { ...(parsed as Record<string, unknown>) };
    delete next.cibilScore;
    delete next.cibil_score;
    delete next.cibilReportPath;
    delete next.cibil_report_path;

    const extraData = stripCibilExtraData(next.extraData);
    if (Object.keys(extraData).length) {
      next.extraData = extraData;
    } else {
      delete next.extraData;
    }

    const extra_data = stripCibilExtraData(next.extra_data);
    if (Object.keys(extra_data).length) {
      next.extra_data = extra_data;
    } else {
      delete next.extra_data;
    }

    if (Object.keys(next).length) {
      window.localStorage.setItem(kycKey, JSON.stringify(next));
    } else {
      window.localStorage.removeItem(kycKey);
    }
  } catch {
    window.localStorage.removeItem(kycKey);
  }

  try {
    const raw = window.localStorage.getItem(profileKey);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    const next = { ...(parsed as Record<string, unknown>) };
    const edited =
      next._userEdited && typeof next._userEdited === "object"
        ? { ...(next._userEdited as Record<string, unknown>) }
        : {};
    delete next.creditScore;
    delete edited.creditScore;
    next._userEdited = edited;
    window.localStorage.setItem(profileKey, JSON.stringify(next));
  } catch {}
}

function stripCibilExtraData(value: unknown) {
  const extra =
    value && typeof value === "object" && !Array.isArray(value)
      ? { ...(value as Record<string, unknown>) }
      : {};
  delete extra.activeLoans;
  delete extra.cibilScore;
  delete extra.cibil_score;
  delete extra.cibilReportPath;
  delete extra.cibil_report_path;
  delete extra.btLoan;
  return extra;
}

function readActiveLoans(uid?: string | null): ActiveLoan[] {
  const key = userScopedKey("activeLoans", uid);
  if (typeof window === "undefined" || !key) return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.loans) ? parsed.loans : [];
  } catch {
    return [];
  }
}

function readSavedCibilScore(uid?: string | null) {
  if (typeof window === "undefined" || !uid) return null;
  try {
    const kycRaw = window.localStorage.getItem(`loanmatch.kyc.${uid}`);
    const kyc = kycRaw ? JSON.parse(kycRaw) : null;
    const extra = kyc?.extraData && typeof kyc.extraData === "object" ? kyc.extraData : {};
    const score = Number(
      kyc?.cibilScore ??
        kyc?.cibil_score ??
        extra?.cibilScore ??
        extra?.cibil_score ??
        0,
    );
    return score >= 300 && score <= 900 ? score : null;
  } catch {
    return null;
  }
}

function formatLoanTenure(loan: ActiveLoan) {
  if (loan.tenureMonths) return `${Math.ceil(loan.tenureMonths / 12)} yrs`;
  return "--";
}

function categoryForLoanType(type?: string): LoanCategory {
  const normalized = normalizeLoanType(type);
  if (!normalized) return "other";
  if (/\bcredit\s*card\b|\bcard\b/.test(normalized)) return "credit-card";
  if (/\bhome\b|\bhousing\b|\bproperty\b|\blap\b|\bloan against property\b/.test(normalized)) {
    return "home";
  }
  if (
    /\bused car\b|\bcar loan\b|\bvehicle\b|\bauto\b|\btwo wheeler\b|\bcommercial vehicle\b/.test(
      normalized,
    )
  ) {
    return "car";
  }
  if (/\bpersonal\b|\bgold\b|\bconsumer\b/.test(normalized)) return "personal";
  if (/\beducation\b|\bstudent\b/.test(normalized)) return "education";
  if (/\bbusiness\b|\bmsme\b|\bworking capital\b|\boverdraft\b|\bcash credit\b/.test(normalized)) {
    return "business";
  }
  return "other";
}

function shouldShowActiveLoan(loan: ActiveLoan) {
  const category = categoryForLoanType(loan.loanType);
  return (
    isVisibleLoanCategory(category) &&
    isPlausibleLenderName(loan.bankName) &&
    hasCredibleOutstanding(category, loan.outstanding)
  );
}

function isVisibleLoanCategory(category: LoanCategory) {
  return category === "home" || category === "personal" || category === "car";
}

function hasCredibleOutstanding(category: LoanCategory, outstanding?: number | null) {
  if (outstanding == null || outstanding <= 0) return false;
  if (category === "home") return outstanding >= 50000;
  if (category === "car") return outstanding >= 5000;
  if (category === "personal") return outstanding >= 1000;
  return false;
}

function isPlausibleLenderName(value?: string | null) {
  const cleaned = String(value ?? "").trim();
  if (cleaned.length < 2 || cleaned.length > 80) return false;
  if (/(?:https?:\/\/|www\.|\.com\b|@)/i.test(cleaned)) return false;
  if (
    /\b(?:will have|ability to repay|cibil|score|report|enquiry|consumer name)\b/i.test(cleaned)
  ) {
    return false;
  }
  return /\b(?:bank|hdfc|sbi|icici|axis|kotak|bajaj|tata|aditya|piramal|pnb|canara|baroda|idfc|indusind|federal|lic|iifl|mahindra|chola|union|uco|rbl|dbs|hsbc|finance|finserv|capital|hfc)\b/i.test(
    cleaned,
  );
}

function dedupeLoans(loans: ActiveLoan[]) {
  const seen = new Set<string>();
  return loans
    .filter((loan) => loan.bankName || loan.loanType || loan.outstanding || loan.emiAmount)
    .filter((loan) => {
      const key = [
        normalizeText(loan.bankName),
        normalizeText(loan.loanType),
        loan.outstanding ?? "",
        loan.emiAmount ?? "",
      ].join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function normalizeLoanType(value?: string) {
  return normalizeText(value).replace(/\s+/g, " ");
}

function normalizeText(value?: string) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .trim();
}
