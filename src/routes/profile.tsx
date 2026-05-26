import { createFileRoute } from "@tanstack/react-router";
import { MobileShell } from "@/components/MobileShell";
import { useProfile } from "@/lib/loan-store";
import { useKyc } from "@/lib/onboarding-store";
import { deleteCompleteUserData } from "@/lib/delete-user-data.functions";
import { BANKS, formatINR, formatVintageYears, principalForEligibility, rankOffers, splitVintageYears, vintageYearsFromParts } from "@/lib/loan-data";
import { useEffect, useState } from "react";
import { ChevronRight, Moon, Sun, ShieldCheck, Bell, FileText, Users, Gift, LogOut, Copy, Share2, Check, Loader2, Pencil, Eye, EyeOff, Trash2, AlertTriangle } from "lucide-react";
import { signOut as logout } from "@/lib/auth-store";
import { useAuth } from "@/lib/auth-store";
import { useNavigate } from "@tanstack/react-router";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { isSupabaseUuid } from "@/lib/user-id";
import { clearBrowserUserData } from "@/lib/local-user-data";

export const Route = createFileRoute("/profile")({
  head: () => ({ meta: [{ title: "Profile — LoanMatch AI" }] }),
  component: ProfilePage,
});

function ProfilePage() {
  const { profile, eligibility, update } = useProfile();
  const { user } = useAuth();
  const { data: kyc, update: updateKyc } = useKyc(user?.id);
  const navigate = useNavigate();
  const [dark, setDark] = useState(false);
  const [editingKyc, setEditingKyc] = useState(false);
  const [showKycDetails, setShowKycDetails] = useState(true);
  const [savingKyc, setSavingKyc] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingData, setDeletingData] = useState(false);
  const [openSheet, setOpenSheet] = useState<null | "notifications" | "summary" | "coapplicant" | "refer">(null);
  const cibilDone = Boolean(kyc.cibilReportPath || (kyc.cibilScore && kyc.cibilScore >= 300));
  const kycComplete = Boolean(kyc.panCardPath && kyc.aadhaarCardPath && cibilDone && kyc.completedAt);
  const kycDetailsVisible = showKycDetails || editingKyc;

  async function saveKyc() {
    if (!user?.id) {
      setEditingKyc(false);
      return;
    }
    setSavingKyc(true);
    try {
      if (isSupabaseUuid(user.id)) {
        const payload = {
          user_id: user.id,
          pan: kyc.pan,
          aadhaar: kyc.aadhaar,
          employment_type: kyc.employmentType,
          monthly_income: kyc.monthlyIncome,
          existing_emi: kyc.existingEmi ?? 0,
          service_vintage_years: kyc.serviceVintageYears,
          business_vintage_years: kyc.businessVintageYears,
          bank_name: kyc.bankName,
          property_type: kyc.propertyType,
          property_city: kyc.propertyCity,
          property_value: kyc.propertyValue,
          down_payment: kyc.downPayment,
          cibil_score: kyc.cibilScore ?? null,
        };
        const { error } = await supabase.from("kyc_submissions").upsert(payload, { onConflict: "user_id" });
        if (error && /service_vintage_years|business_vintage_years|schema cache|column/i.test(error.message || "")) {
          const fallback = { ...payload };
          delete (fallback as any).service_vintage_years;
          delete (fallback as any).business_vintage_years;
          const retry = await supabase.from("kyc_submissions").upsert(fallback, { onConflict: "user_id" });
          if (retry.error) throw retry.error;
        } else if (error) throw error;
      }
      update({
        monthlyIncome: kyc.monthlyIncome,
        existingEmi: kyc.existingEmi ?? 0,
        serviceVintageYears: kyc.serviceVintageYears,
        businessVintageYears: kyc.businessVintageYears,
        propertyValue: kyc.propertyValue,
        downPayment: kyc.downPayment,
        employmentType: kyc.employmentType,
        city: kyc.propertyCity,
        creditScore: kyc.cibilScore ?? 0,
      } as any);
      toast.success("KYC details updated");
      setEditingKyc(false);
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message ?? "Couldn't save KYC");
    } finally {
      setSavingKyc(false);
    }
  }

  async function handleLogout() {
    await logout();
    navigate({ to: "/login" });
  }

  async function handleDeleteCompleteData() {
    if (!user?.id) return;
    setDeletingData(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const result = await deleteCompleteUserData({
        data: {
          userId: user.id,
          phoneNumber: user.phoneNumber ?? profile.phone ?? null,
          confirm: "DELETE",
        },
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : undefined,
      });

      const deletedIds = Array.isArray((result as any)?.deletedUserIds) && (result as any).deletedUserIds.length
        ? (result as any).deletedUserIds
        : [user.id];
      clearBrowserUserData(deletedIds);
      setDeleteDialogOpen(false);
      toast.success("Your profile, KYC, documents, CIBIL reports and loan data were deleted.");
      await logout();
      navigate({ to: "/login" });
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message ?? "Could not delete your data. Please try again.");
    } finally {
      setDeletingData(false);
    }
  }

  useEffect(() => {
    const isDark = document.documentElement.classList.contains("dark");
    setDark(isDark);
  }, []);

  function toggleDark() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
  }

  return (
    <MobileShell>
      <header className="bg-gradient-hero relative overflow-hidden rounded-b-[2.5rem] px-5 pb-8 pt-10 text-white">
        <div className="flex items-center gap-4">
          <div className="grid h-16 w-16 place-items-center rounded-2xl bg-white/15 font-display text-2xl font-bold">
            {profile.name.split(" ").map((s) => s[0]).join("")}
          </div>
          <div>
            <h1 className="font-display text-xl font-bold">{profile.name}</h1>
            <p className="text-xs text-white/70">{user?.email ?? profile.phone}</p>
            <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[10px]">
              <ShieldCheck className="h-3 w-3" /> KYC Verified
            </span>
          </div>
        </div>

        <div className="glass mt-5 grid grid-cols-3 gap-2 rounded-2xl border-white/15 bg-white/10 p-3 text-center">
          <KV label="CIBIL" value={profile.creditScore ? String(profile.creditScore) : "—"} />
          <KV label="Income" value={formatINR(profile.monthlyIncome)} />
          <KV label="Eligible" value={formatINR(eligibility.eligibleAmount)} />
        </div>
      </header>

      <section className="px-5 pt-6">
        <div className={`rounded-3xl border p-5 ${kycComplete ? "border-success/30 bg-success/10" : "border-warning/30 bg-warning/10"}`}>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold">KYC status</h2>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${kycComplete ? "bg-success/20 text-success" : "bg-warning/20 text-warning-foreground"}`}>
              {kycComplete ? "Verified" : "Incomplete"}
            </span>
          </div>
          <ul className="mt-3 space-y-2 text-xs">
            <KycStatusRow label="PAN card uploaded" done={!!kyc.panCardPath} />
            <KycStatusRow label="Aadhaar card uploaded" done={!!kyc.aadhaarCardPath} />
            <KycStatusRow
              label="CIBIL score captured"
              done={cibilDone}
              hint={cibilDone ? (kyc.cibilScore ? `Score ${kyc.cibilScore}` : "Report uploaded") : undefined}
            />
            <KycStatusRow
              label="KYC submitted"
              done={!!kyc.completedAt}
              hint={kyc.completedAt ? new Date(kyc.completedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : undefined}
            />
          </ul>
          {!kycComplete && (
            <button
              onClick={() => navigate({ to: "/onboarding" })}
              className="bg-gradient-primary mt-4 inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold text-primary-foreground"
            >
              Complete KYC
            </button>
          )}
        </div>
      </section>

      <section className="px-5 pt-6">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold">KYC details</h2>
            <p className="text-[11px] text-muted-foreground">
              {kycComplete ? "Auto-filled from your completed KYC — edit anytime." : "Locked until KYC is completed."}
            </p>
          </div>
          {!editingKyc ? (
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowKycDetails((visible) => !visible)}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-muted-foreground"
                aria-expanded={kycDetailsVisible}
              >
                {kycDetailsVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {kycDetailsVisible ? "Hide" : "Show"}
              </button>
              <button
                onClick={() => {
                  if (kycComplete) {
                    setShowKycDetails(true);
                    setEditingKyc(true);
                  } else {
                    navigate({ to: "/onboarding" });
                  }
                }}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-primary disabled:opacity-50"
              >
                <Pencil className="h-3.5 w-3.5" /> {kycComplete ? "Edit" : "Complete KYC"}
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <button
                onClick={() => setEditingKyc(false)}
                className="rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-muted-foreground"
              >
                Cancel
              </button>
              <button
                onClick={saveKyc}
                disabled={savingKyc}
                className="bg-gradient-primary inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
              >
                {savingKyc ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Save
              </button>
            </div>
          )}
        </div>
        {kycDetailsVisible && (
        <div className="bg-card shadow-card space-y-4 rounded-3xl border border-border p-5">
          <KycText label="PAN" value={kyc.pan} editing={editingKyc} placeholder="ABCDE1234F" onChange={(v) => updateKyc({ pan: v.toUpperCase() })} />
          <KycText label="Aadhaar" value={kyc.aadhaar} editing={editingKyc} placeholder="1234 5678 9012" onChange={(v) => updateKyc({ aadhaar: v })} />
          <KycChips
            label="Employment type"
            value={kyc.employmentType}
            editing={editingKyc}
            options={["Salaried", "Self-employed", "Business"] as const}
            onChange={(v) => updateKyc({ employmentType: v })}
          />
          {kyc.employmentType === "Salaried" ? (
            <KycVintage label="Service vintage" value={kyc.serviceVintageYears} editing={editingKyc} onChange={(v) => updateKyc({ serviceVintageYears: v })} />
          ) : (
            <KycVintage label="Business vintage" value={kyc.businessVintageYears} editing={editingKyc} onChange={(v) => updateKyc({ businessVintageYears: v })} />
          )}
          <KycText label="Salary bank" value={kyc.bankName} editing={editingKyc} placeholder="HDFC Bank" onChange={(v) => updateKyc({ bankName: v })} />
          <KycChips
            label="Property type"
            value={kyc.propertyType}
            editing={editingKyc}
            options={["Apartment", "Independent House", "Plot", "Under Construction"] as const}
            onChange={(v) => updateKyc({ propertyType: v })}
          />
          <KycText label="Property city" value={kyc.propertyCity} editing={editingKyc} placeholder="Bengaluru" onChange={(v) => updateKyc({ propertyCity: v })} />
          <KycNumber label="Monthly income" value={kyc.monthlyIncome} editing={editingKyc} prefix="₹" onChange={(v) => updateKyc({ monthlyIncome: v })} />
          <KycNumber label="Existing EMI" value={kyc.existingEmi ?? 0} editing={editingKyc} prefix="₹" onChange={(v) => updateKyc({ existingEmi: Math.max(0, v) })} />
          <KycNumber label="Property value" value={kyc.propertyValue} editing={editingKyc} prefix="₹" onChange={(v) => updateKyc({ propertyValue: v })} />
          <KycNumber label="Down payment" value={kyc.downPayment} editing={editingKyc} prefix="₹" onChange={(v) => updateKyc({ downPayment: v })} />
          <KycNumber
            label="CIBIL score"
            value={kyc.cibilScore ?? 0}
            editing={editingKyc}
            onChange={(v) => updateKyc({ cibilScore: v >= 300 && v <= 900 ? v : undefined })}
          />
        </div>
        )}
      </section>
      <section className="px-5 pt-6">
        <h2 className="mb-3 font-display text-lg font-bold">Settings</h2>
        <div className="bg-card shadow-card divide-y divide-border rounded-3xl border border-border">
          <button onClick={toggleDark} className="flex w-full items-center gap-3 px-5 py-4">
            <span className="bg-secondary grid h-9 w-9 place-items-center rounded-xl">
              {dark ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </span>
            <span className="flex-1 text-left text-sm font-medium">{dark ? "Dark mode" : "Light mode"}</span>
            <span className={`h-6 w-11 rounded-full p-0.5 transition-smooth ${dark ? "bg-primary" : "bg-secondary"}`}>
              <span className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-smooth ${dark ? "translate-x-5" : ""}`} />
            </span>
          </button>
          <Row icon={<Bell className="h-4 w-4" />} label="Notifications" onClick={() => setOpenSheet("notifications")} />
          <Row icon={<FileText className="h-4 w-4" />} label="Download loan summary (PDF)" onClick={() => setOpenSheet("summary")} />
          <Row icon={<Users className="h-4 w-4" />} label="Add co-applicant" onClick={() => setOpenSheet("coapplicant")} />
          <Row icon={<Gift className="h-4 w-4" />} label="Refer & earn ₹500" onClick={() => setOpenSheet("refer")} />
        </div>

        <button
          onClick={handleLogout}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm font-semibold text-destructive transition-smooth hover:bg-destructive/10"
        >
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </section>

      <section className="px-5 pb-8 pt-4">
        <div className="rounded-3xl border border-destructive/30 bg-destructive/5 p-5">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-2xl bg-destructive/10 text-destructive">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-base font-bold text-destructive">Delete complete data</h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Deletes your profile, KYC details, PAN/Aadhaar documents, CIBIL reports, loan applications, active loans and local saved data.
              </p>
            </div>
          </div>
          <button
            onClick={() => setDeleteDialogOpen(true)}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-destructive px-4 py-3 text-sm font-semibold text-destructive-foreground transition-smooth hover:bg-destructive/90"
          >
            <Trash2 className="h-4 w-4" /> Delete all my data
          </button>
        </div>
      </section>

      <NotificationsDialog open={openSheet === "notifications"} onClose={() => setOpenSheet(null)} />
      <LoanSummaryDialog open={openSheet === "summary"} onClose={() => setOpenSheet(null)} />
      <CoApplicantDialog open={openSheet === "coapplicant"} onClose={() => setOpenSheet(null)} onSave={(data) => { update({ ...data } as any); toast.success("Co-applicant added"); setOpenSheet(null); }} />
      <ReferEarnDialog open={openSheet === "refer"} onClose={() => setOpenSheet(null)} userId={user?.id ?? "guest"} />
      <Dialog open={deleteDialogOpen} onOpenChange={(open) => !deletingData && setDeleteDialogOpen(open)}>
        <DialogContent className="max-w-md rounded-3xl">
          <DialogHeader>
            <DialogTitle>Delete all profile data?</DialogTitle>
            <DialogDescription>
              This permanently deletes profile details, KYC fields, uploaded documents, CIBIL reports, loan applications, active loans and this browser's saved data.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-2xl border border-destructive/25 bg-destructive/5 p-3 text-xs leading-relaxed text-destructive">
            This cannot be undone. You will be signed out after deletion.
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)} disabled={deletingData}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDeleteCompleteData} disabled={deletingData}>
              {deletingData ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              {deletingData ? "Deleting..." : "Delete all data"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </MobileShell>
  );
}

function KV({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-white/60">{label}</p>
      <p className="mt-0.5 text-sm font-bold">{value}</p>
    </div>
  );
}

function Field({ label, value, onChange, prefix }: { label: string; value: number; onChange: (n: number) => void; prefix?: string }) {
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
      <div className="mt-1 flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2">
        {prefix && <span className="text-sm text-muted-foreground">{prefix}</span>}
        <input
          type="number"
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full bg-transparent font-semibold focus:outline-none"
        />
      </div>
    </label>
  );
}

function KycText({ label, value, editing, placeholder, onChange }: { label: string; value: string; editing: boolean; placeholder?: string; onChange: (v: string) => void }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      {editing ? (
        <input
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-primary"
        />
      ) : (
        <p className="mt-1 text-sm font-semibold">{value || <span className="text-muted-foreground">Not provided</span>}</p>
      )}
    </div>
  );
}

function KycNumber({ label, value, editing, prefix, suffix, onChange }: { label: string; value: number; editing: boolean; prefix?: string; suffix?: string; onChange: (v: number) => void }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      {editing ? (
        <div className="mt-1 flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2">
          {prefix && <span className="text-sm text-muted-foreground">{prefix}</span>}
          <input
            type="number"
            step={suffix ? "0.1" : undefined}
            value={value || ""}
            onChange={(e) => onChange(Number(e.target.value))}
            className="w-full bg-transparent text-sm font-semibold focus:outline-none"
          />
          {suffix && <span className="text-sm text-muted-foreground">{suffix.trim()}</span>}
        </div>
      ) : (
        <p className="mt-1 text-sm font-semibold">{prefix}{(value || 0).toLocaleString("en-IN")}{suffix}</p>
      )}
    </div>
  );
}

function KycVintage({ label, value, editing, onChange }: { label: string; value: number; editing: boolean; onChange: (v: number) => void }) {
  const { years, months } = splitVintageYears(value);
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      {editing ? (
        <div className="mt-1 grid grid-cols-2 gap-2">
          <label className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2">
            <input
              type="number"
              min={0}
              max={50}
              step={1}
              aria-label={`${label} years`}
              value={years || ""}
              onChange={(e) => onChange(vintageYearsFromParts(e.target.value, months))}
              className="min-w-0 flex-1 bg-transparent text-sm font-semibold focus:outline-none"
            />
            <span className="text-xs font-semibold text-muted-foreground">yrs</span>
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2">
            <input
              type="number"
              min={0}
              max={11}
              step={1}
              aria-label={`${label} months`}
              value={months || ""}
              onChange={(e) => onChange(vintageYearsFromParts(years, e.target.value))}
              className="min-w-0 flex-1 bg-transparent text-sm font-semibold focus:outline-none"
            />
            <span className="text-xs font-semibold text-muted-foreground">mo</span>
          </label>
        </div>
      ) : (
        <p className="mt-1 text-sm font-semibold">{formatVintageYears(value, "Not provided")}</p>
      )}
    </div>
  );
}

function KycChips<T extends string>({ label, value, editing, options, onChange }: { label: string; value: T; editing: boolean; options: readonly T[]; onChange: (v: T) => void }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      {editing ? (
        <div className="mt-1 flex flex-wrap gap-2">
          {options.map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => onChange(o)}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-smooth ${
                value === o ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground"
              }`}
            >
              {o}
            </button>
          ))}
        </div>
      ) : (
        <p className="mt-1 text-sm font-semibold">{value || <span className="text-muted-foreground">Not provided</span>}</p>
      )}
    </div>
  );
}
function KycStatusRow({ label, done, hint }: { label: string; done: boolean; hint?: string }) {
  return (
    <li className="flex items-center gap-2">
      <span className={`grid h-5 w-5 place-items-center rounded-full ${done ? "bg-success/20 text-success" : "bg-muted text-muted-foreground"}`}>
        {done ? <Check className="h-3 w-3" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      </span>
      <span className="flex-1 font-medium">{label}</span>
      <span className="text-[10px] text-muted-foreground">{done ? (hint ?? "Done") : "Pending"}</span>
    </li>
  );
}

function Row({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick?: () => void }) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 px-5 py-4 transition-smooth hover:bg-accent/40">
      <span className="bg-secondary grid h-9 w-9 place-items-center rounded-xl">{icon}</span>
      <span className="flex-1 text-left text-sm font-medium">{label}</span>
      <ChevronRight className="h-4 w-4 text-muted-foreground" />
    </button>
  );
}

// ---------- Notifications ----------
type Notif = { id: string; title: string; body: string; time: string; read: boolean; tone: "primary" | "success" | "warning" };
const SEED_NOTIFS: Notif[] = [
  { id: "n1", title: "HDFC dropped ROI by 15bps", body: "Your matched offer just got cheaper. Tap to review.", time: "2h ago", read: false, tone: "success" },
  { id: "n2", title: "KYC documents pending", body: "Upload salary slip to unlock 2 more banks.", time: "Yesterday", read: false, tone: "warning" },
  { id: "n3", title: "AI tip: Boost CIBIL by 25 pts", body: "Close your ₹8k personal loan for better tenure.", time: "2 days ago", read: true, tone: "primary" },
];
function NotificationsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [items, setItems] = useState<Notif[]>(SEED_NOTIFS);
  const toneMap = { primary: "bg-primary/10 text-primary", success: "bg-success/15 text-success", warning: "bg-warning/20 text-warning-foreground" } as const;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md rounded-3xl">
        <DialogHeader>
          <DialogTitle>Notifications</DialogTitle>
          <DialogDescription>Personalised AI alerts on rates & your profile.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-2 overflow-y-auto">
          {items.map((n) => (
            <div key={n.id} className={`rounded-2xl border border-border p-3 ${n.read ? "opacity-60" : ""}`}>
              <div className="flex items-start gap-3">
                <span className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${n.read ? "bg-muted" : "bg-primary"}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-semibold">{n.title}</p>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${toneMap[n.tone]}`}>{n.tone}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{n.body}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">{n.time}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => setItems((p) => p.map((n) => ({ ...n, read: true })))}>Mark all read</Button>
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------- Loan summary ----------
function LoanSummaryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { profile, eligibility } = useProfile();
  const principal = principalForEligibility(eligibility.eligibleAmount, profile.propertyValue, profile.downPayment);
  const offers = rankOffers(BANKS, principal, eligibility.recommendedTenure, eligibility, profile.creditScore).slice(0, 5);
  const [busy, setBusy] = useState(false);

  async function buildPdf() {
    const { default: jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const margin = 40;
    let y = margin;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.text("LoanMatch AI — Loan Summary", margin, y);
    y += 18;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(`Generated ${new Date().toLocaleString()}`, margin, y);
    y += 24;

    doc.setTextColor(15);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text("Applicant", margin, y);
    y += 16;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.text(`${profile.name || "—"}  •  ${profile.phone || "—"}`, margin, y);
    y += 14;
    doc.text(
      `Income ${formatINR(profile.monthlyIncome)}  •  CIBIL ${profile.creditScore}  •  ${profile.employmentType}`,
      margin,
      y,
    );
    y += 24;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text("Eligibility", margin, y);
    y += 16;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.text(`Eligible amount: ${formatINR(eligibility.eligibleAmount)}`, margin, y); y += 14;
    doc.text(`EMI cap: ${formatINR(eligibility.affordableEmi)}`, margin, y); y += 14;
    doc.text(`FOIR cap: ${eligibility.foirLimit}%  |  Current FOIR: ${eligibility.currentFoir}%`, margin, y); y += 14;
    const stabilityLabel = eligibility.employmentType === "Salaried" ? "service" : "business";
    const stabilityVintage = eligibility.employmentType === "Salaried"
      ? eligibility.serviceVintageYears
      : eligibility.businessVintageYears;
    doc.text(`Employment stability: ${formatVintageYears(stabilityVintage, "not added")} ${stabilityLabel}`, margin, y); y += 14;
    doc.text(`Approval probability: ${eligibility.approvalProbability}%`, margin, y); y += 22;

    autoTable(doc, {
      startY: y,
      head: [["Bank", "ROI", "EMI", "FOIR", "Vintage", "AI Score"]],
      body: offers.map((o) => [
        o.shortName,
        `${o.roi}%`,
        formatINR(o.emi),
        `${o.foirPercent}%/${o.foirLimitPct}%`,
        `${formatVintageYears(o.stabilityVintageYears, "-")} / ${formatVintageYears(o.stabilityRequiredYears)}`,
        String(o.aiScore),
      ]),
      styles: { fontSize: 10 },
      headStyles: { fillColor: [15, 23, 42] },
      margin: { left: margin, right: margin },
    });

    const finalY = (doc as any).lastAutoTable?.finalY ?? y;
    doc.setFontSize(9);
    doc.setTextColor(120);
    doc.text("Indicative AI summary — not a sanction letter.", margin, finalY + 24);

    return doc;
  }

  async function download() {
    setBusy(true);
    try {
      const doc = await buildPdf();
      doc.save(`loan-summary-${Date.now()}.pdf`);
      toast.success("Summary downloaded");
    } catch (e) {
      console.error(e);
      toast.error("Failed to generate PDF");
    } finally { setBusy(false); }
  }

  async function openPrint() {
    try {
      const doc = await buildPdf();
      const url = doc.output("bloburl");
      window.open(url, "_blank");
    } catch {
      toast.error("Couldn't open PDF");
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md rounded-3xl">
        <DialogHeader>
          <DialogTitle>Download loan summary</DialogTitle>
          <DialogDescription>A PDF-ready snapshot of your eligibility & top matches.</DialogDescription>
        </DialogHeader>
        <div className="rounded-2xl bg-secondary/50 p-4 text-sm">
          <p><span className="text-muted-foreground">Applicant:</span> <b>{profile.name || "—"}</b></p>
          <p><span className="text-muted-foreground">Eligible:</span> <b>{formatINR(eligibility.eligibleAmount)}</b></p>
          <p><span className="text-muted-foreground">Top match:</span> <b>{offers[0]?.shortName ?? "—"}</b> @ {offers[0]?.roi ?? "—"}%</p>
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={openPrint}>Open & Print PDF</Button>
          <Button onClick={download} disabled={busy}>{busy ? "Preparing..." : "Download"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------- Co-applicant ----------
function CoApplicantDialog({ open, onClose, onSave }: { open: boolean; onClose: () => void; onSave: (data: { coName: string; coIncome: number; coRelation: string }) => void }) {
  const [coName, setCoName] = useState("");
  const [coIncome, setCoIncome] = useState(0);
  const [coRelation, setCoRelation] = useState("Spouse");
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md rounded-3xl">
        <DialogHeader>
          <DialogTitle>Add co-applicant</DialogTitle>
          <DialogDescription>Boost eligibility by adding a co-applicant's income.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block">
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Full name</span>
            <input value={coName} onChange={(e) => setCoName(e.target.value)} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm font-semibold focus:outline-none" placeholder="e.g. Riya Sharma" />
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Relation</span>
            <select value={coRelation} onChange={(e) => setCoRelation(e.target.value)} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm font-semibold focus:outline-none">
              <option>Spouse</option><option>Parent</option><option>Sibling</option><option>Child</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Monthly income</span>
            <div className="mt-1 flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2">
              <span className="text-sm text-muted-foreground">₹</span>
              <input type="number" value={coIncome} onChange={(e) => setCoIncome(Number(e.target.value))} className="w-full bg-transparent text-sm font-semibold focus:outline-none" />
            </div>
          </label>
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!coName || coIncome <= 0} onClick={() => onSave({ coName, coIncome, coRelation })}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------- Refer & earn ----------
function ReferEarnDialog({ open, onClose, userId }: { open: boolean; onClose: () => void; userId: string }) {
  const code = `LOAN${userId.slice(0, 6).toUpperCase()}`;
  const link = typeof window !== "undefined" ? `${window.location.origin}/login?ref=${code}` : `?ref=${code}`;
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      toast.success("Link copied");
      setTimeout(() => setCopied(false), 1500);
    } catch { toast.error("Couldn't copy"); }
  }

  async function share() {
    const data = { title: "LoanMatch AI", text: `Get ₹500 + best home loan offers. Use my code ${code}`, url: link };
    if (navigator.share) { try { await navigator.share(data); } catch {} } else { copy(); }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md rounded-3xl">
        <DialogHeader>
          <DialogTitle>Refer & earn ₹500</DialogTitle>
          <DialogDescription>For every friend who completes KYC, you both get ₹500.</DialogDescription>
        </DialogHeader>
        <div className="bg-gradient-hero rounded-2xl p-5 text-white">
          <p className="text-xs uppercase tracking-widest text-white/70">Your code</p>
          <p className="mt-1 font-display text-3xl font-bold">{code}</p>
          <p className="mt-3 break-all text-xs text-white/80">{link}</p>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <Stat2 label="Invited" value="0" />
          <Stat2 label="Joined" value="0" />
          <Stat2 label="Earned" value="₹0" />
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={copy}>
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy link"}
          </Button>
          <Button onClick={share}><Share2 className="h-4 w-4" /> Share</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Stat2({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-secondary/40 py-2">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm font-bold">{value}</p>
    </div>
  );
}
