import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AuthGate } from "@/components/AuthGate";
import { useAuth, signOut } from "@/lib/auth-store";
import { StatusBadge } from "./admin.index";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  ClipboardList,
  LogOut,
  Phone,
  Mail,
  Loader2,
  Pencil,
  Eye,
  Download,
  FileText,
  History,
  Save,
  X,
  User as UserIcon,
  Briefcase,
  MapPin,
  Menu as MenuIcon,
  Home as HomeIcon,
  TrendingUp,
  IndianRupee,
  CheckCircle2,
  Clock,
} from "lucide-react";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { toast } from "sonner";
import { isSupabaseUuid } from "@/lib/user-id";
import { isLeadRecord, leadTypeFromNotes, type LeadType } from "@/lib/lead-limits";

const STATUSES = ["submitted", "under_review", "approved", "rejected", "disbursed"] as const;
type LeadTab = "all" | LeadType;
const LEAD_TABS: Array<{ key: LeadTab; label: string }> = [
  { key: "all", label: "All leads" },
  { key: "fresh", label: "Fresh Loan" },
  { key: "bt", label: "Balance Transfer" },
];

function leadTypeDisplay(type: LeadType) {
  return type === "bt" ? "Balance Transfer" : "Fresh Loan";
}

type Kyc = {
  pan: string | null;
  aadhaar: string | null;
  employment_type: string | null;
  monthly_income: number | null;
  bank_name: string | null;
  property_type: string | null;
  property_city: string | null;
  property_value: number | null;
  down_payment: number | null;
  salary_slip_path: string | null;
  bank_statement_path: string | null;
  completed_at: string | null;
};

type App = {
  id: string;
  user_id: string;
  application_number: string | null;
  bank_id: string | null;
  lead_number: string | null;
  lead_created_at: string | null;
  loan_amount: number;
  tenure_years: number;
  emi: number | null;
  status: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
  banks: { name: string; short_name: string } | null;
  profiles: { email: string | null; full_name: string | null; phone: string | null } | null;
  kyc: Kyc | null;
};

async function buildDocPdf(title: string, lines: string[]): Promise<Blob> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595, 842]);
  page.drawText(title, { x: 50, y: 780, size: 22, font: bold, color: rgb(0.1, 0.1, 0.2) });
  page.drawLine({
    start: { x: 50, y: 760 },
    end: { x: 545, y: 760 },
    thickness: 1,
    color: rgb(0.85, 0.85, 0.9),
  });
  lines.forEach((l, i) => {
    page.drawText(l, { x: 50, y: 730 - i * 20, size: 12, font, color: rgb(0.2, 0.2, 0.25) });
  });
  page.drawText("LoanMatch AI — Staff Export", {
    x: 50,
    y: 30,
    size: 9,
    font,
    color: rgb(0.5, 0.5, 0.55),
  });
  const bytes = await pdf.save();
  return new Blob([bytes as BlobPart], { type: "application/pdf" });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const Route = createFileRoute("/staff")({
  head: () => ({ meta: [{ title: "Staff Portal — LoanMatch AI" }] }),
  component: () => (
    <AuthGate requireStaff>
      <StaffPage />
    </AuthGate>
  ),
});

type StaffProfile = {
  id: string;
  name: string;
  designation: string | null;
  location: string | null;
  mobile: string | null;
};

function StaffPage() {
  const { fullName, user } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<"home" | "leads" | "profile">("home");
  const [rows, setRows] = useState<App[]>([]);
  const [loading, setLoading] = useState(true);
  const [staffProfile, setStaffProfile] = useState<StaffProfile | null>(null);
  const [editing, setEditing] = useState<App | null>(null);
  const [editForm, setEditForm] = useState({ loan_amount: "", tenure_years: "", notes: "" });
  const [saving, setSaving] = useState(false);
  const [tracking, setTracking] = useState<App | null>(null);
  const [docPreview, setDocPreview] = useState<{ title: string; url: string } | null>(null);
  const [profileForm, setProfileForm] = useState({
    name: "",
    designation: "",
    location: "",
    mobile: "",
  });
  const [profileSaving, setProfileSaving] = useState(false);
  const [filters, setFilters] = useState({
    search: "",
    status: "all",
    minAmount: "",
    maxAmount: "",
    fromDate: "",
    toDate: "",
  });
  const [leadTypeTab, setLeadTypeTab] = useState<LeadTab>("all");

  const leadRows = rows.filter((r) => isLeadRecord(r));

  const filteredRows = leadRows.filter((r) => {
    if (leadTypeTab !== "all" && leadTypeFromNotes(r.notes) !== leadTypeTab) return false;
    if (filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      const name = (r.profiles?.full_name ?? "").toLowerCase();
      const email = (r.profiles?.email ?? "").toLowerCase();
      const pan = (r.kyc?.pan ?? "").toLowerCase();
      if (!name.includes(q) && !email.includes(q) && !pan.includes(q)) return false;
    }
    if (filters.status !== "all" && r.status !== filters.status) return false;
    const min = Number(filters.minAmount);
    const max = Number(filters.maxAmount);
    if (filters.minAmount && Number.isFinite(min) && r.loan_amount < min) return false;
    if (filters.maxAmount && Number.isFinite(max) && r.loan_amount > max) return false;
    if (filters.fromDate && new Date(r.created_at) < new Date(filters.fromDate)) return false;
    if (filters.toDate) {
      const to = new Date(filters.toDate);
      to.setHours(23, 59, 59, 999);
      if (new Date(r.created_at) > to) return false;
    }
    return true;
  });
  const leadCounts: Record<LeadTab, number> = { all: leadRows.length, fresh: 0, bt: 0 };
  leadRows.forEach((row) => {
    leadCounts[leadTypeFromNotes(row.notes)] += 1;
  });

  async function load() {
    setLoading(true);
    const [{ data: me }, { data: apps }] = await Promise.all([
      isSupabaseUuid(user?.id)
        ? supabase
            .from("staff")
            .select("id, name, designation, location, mobile")
            .eq("user_id", user.id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      supabase
        .from("loan_applications")
        .select("*, banks(name, short_name)")
        .order("created_at", { ascending: false }),
    ]);
    if (/partner/i.test(me?.designation ?? "")) {
      setLoading(false);
      navigate({ to: "/partner" });
      return;
    }
    setStaffProfile(me ?? null);
    if (me)
      setProfileForm({
        name: me.name ?? "",
        designation: me.designation ?? "",
        location: me.location ?? "",
        mobile: me.mobile ?? "",
      });
    const userIds = Array.from(new Set((apps ?? []).map((a) => a.user_id)));
    const [{ data: profs }, { data: kycs }] = await Promise.all([
      userIds.length
        ? supabase.from("profiles").select("id, email, full_name, phone").in("id", userIds)
        : Promise.resolve({
            data: [] as {
              id: string;
              email: string | null;
              full_name: string | null;
              phone: string | null;
            }[],
          }),
      userIds.length
        ? supabase.from("kyc_submissions").select("*").in("user_id", userIds)
        : Promise.resolve({ data: [] as (Kyc & { user_id: string })[] }),
    ]);
    const profMap = new Map(
      (profs ?? []).map((p) => [p.id, { email: p.email, full_name: p.full_name, phone: p.phone }]),
    );
    const kycMap = new Map((kycs ?? []).map((k) => [k.user_id, k as Kyc]));
    setRows(
      ((apps ?? []) as unknown as App[]).map((a) => ({
        ...a,
        profiles: profMap.get(a.user_id) ?? null,
        kyc: kycMap.get(a.user_id) ?? null,
      })),
    );
    setLoading(false);
  }
  useEffect(() => {
    if (user?.id) void load();
  }, [user?.id]);

  async function saveProfile() {
    if (!staffProfile) return;
    if (!profileForm.name.trim()) return toast.error("Name is required");
    setProfileSaving(true);
    const { error } = await supabase
      .from("staff")
      .update({
        name: profileForm.name.trim(),
        designation: profileForm.designation.trim() || undefined,
        location: profileForm.location.trim() || undefined,
        mobile: profileForm.mobile.trim() || undefined,
      })
      .eq("id", staffProfile.id);
    setProfileSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Profile updated");
    load();
  }

  async function updateStatus(id: string, status: string) {
    const { error } = await supabase
      .from("loan_applications")
      .update({ status } as never)
      .eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Status updated");
    setRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, status, updated_at: new Date().toISOString() } : r)),
    );
  }

  function openEdit(a: App) {
    setEditing(a);
    setEditForm({
      loan_amount: String(a.loan_amount),
      tenure_years: String(a.tenure_years),
      notes: a.notes ?? "",
    });
  }

  async function saveEdit() {
    if (!editing) return;
    const amt = Number(editForm.loan_amount);
    const yrs = Number(editForm.tenure_years);
    if (!Number.isFinite(amt) || amt <= 0) return toast.error("Enter a valid loan amount");
    if (!Number.isInteger(yrs) || yrs <= 0 || yrs > 40)
      return toast.error("Tenure must be 1-40 years");
    setSaving(true);
    const { error } = await supabase
      .from("loan_applications")
      .update({ loan_amount: amt, tenure_years: yrs, notes: editForm.notes })
      .eq("id", editing.id);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Lead updated");
    setEditing(null);
    load();
  }

  function docsFor(a: App) {
    const k = a.kyc;
    return [
      {
        id: "pan",
        name: "PAN Card",
        available: !!k?.pan,
        body: [
          `Owner: ${a.profiles?.full_name ?? a.profiles?.email ?? "—"}`,
          `PAN: ${k?.pan ?? "—"}`,
        ],
      },
      {
        id: "aadhaar",
        name: "Aadhaar Card",
        available: !!k?.aadhaar,
        body: [`Owner: ${a.profiles?.full_name ?? "—"}`, `Aadhaar: ${k?.aadhaar ?? "—"}`],
      },
      {
        id: "salary",
        name: "Salary Slip",
        available: !!k?.salary_slip_path,
        body: [
          `Owner: ${a.profiles?.full_name ?? "—"}`,
          `File: ${k?.salary_slip_path ?? "—"}`,
          `Income: INR ${k?.monthly_income?.toLocaleString("en-IN") ?? "—"}`,
        ],
      },
      {
        id: "bank",
        name: "Bank Statement",
        available: !!k?.bank_statement_path,
        body: [
          `Owner: ${a.profiles?.full_name ?? "—"}`,
          `File: ${k?.bank_statement_path ?? "—"}`,
          `Bank: ${k?.bank_name ?? "—"}`,
        ],
      },
    ];
  }

  async function viewDoc(name: string, body: string[]) {
    const blob = await buildDocPdf(name, body);
    if (docPreview?.url) URL.revokeObjectURL(docPreview.url);
    setDocPreview({ title: name, url: URL.createObjectURL(blob) });
  }
  async function downloadDoc(name: string, body: string[], fileName: string) {
    const blob = await buildDocPdf(name, body);
    downloadBlob(blob, fileName);
  }

  function exportDashboardCsv() {
    const rowsCsv: string[] = [];
    rowsCsv.push("Section,Metric,Value");
    rowsCsv.push(`KPI,Total leads,${totalLeads}`);
    rowsCsv.push(`KPI,New in 30 days,${last30}`);
    rowsCsv.push(`KPI,Pipeline value (INR),${totalValue}`);
    rowsCsv.push(`KPI,Average loan (INR),${avgValue}`);
    rowsCsv.push(`KPI,Conversion rate (%),${conversionRate}`);
    rowsCsv.push(`KPI,Approved or disbursed,${approved}`);
    rowsCsv.push(`KPI,Disbursed value (INR),${disbursedValue}`);
    rowsCsv.push("");
    rowsCsv.push("Status breakdown,Status,Count");
    STATUSES.forEach((s) => rowsCsv.push(`Status,${s},${byStatus[s] ?? 0}`));
    rowsCsv.push("");
    rowsCsv.push("Recent activity,Applicant,Email,Loan amount (INR),Status,Updated");
    recent.forEach((r) => {
      const name = (r.profiles?.full_name ?? "").replace(/"/g, '""');
      const email = (r.profiles?.email ?? "").replace(/"/g, '""');
      rowsCsv.push(
        `Recent,"${name}","${email}",${r.loan_amount},${r.status},${new Date(r.updated_at).toISOString()}`,
      );
    });
    const blob = new Blob([rowsCsv.join("\n")], { type: "text/csv;charset=utf-8" });
    downloadBlob(blob, `dashboard_${new Date().toISOString().slice(0, 10)}.csv`);
    toast.success("CSV downloaded");
  }

  async function exportDashboardPdf() {
    const lines: string[] = [
      `Generated: ${new Date().toLocaleString()}`,
      `Staff: ${staffProfile?.name ?? fullName ?? "—"}`,
      "",
      "KEY METRICS",
      `Total leads: ${totalLeads}  (new in 30d: ${last30})`,
      `Pipeline value: INR ${totalValue.toLocaleString("en-IN")}  (avg ${avgValue.toLocaleString("en-IN")})`,
      `Conversion: ${conversionRate}%  (approved/disbursed: ${approved})`,
      `Disbursed value: INR ${disbursedValue.toLocaleString("en-IN")}`,
      "",
      "LEADS BY STATUS",
      ...STATUSES.map((s) => `  ${s.replace("_", " ")}: ${byStatus[s] ?? 0}`),
      "",
      "RECENT ACTIVITY",
      ...recent.map(
        (r, i) =>
          `${i + 1}. ${r.profiles?.full_name ?? r.profiles?.email ?? "Unknown"} — INR ${r.loan_amount.toLocaleString("en-IN")} — ${r.status} — ${new Date(r.updated_at).toLocaleDateString()}`,
      ),
    ];
    const blob = await buildDocPdf("Dashboard report", lines);
    downloadBlob(blob, `dashboard_${new Date().toISOString().slice(0, 10)}.pdf`);
    toast.success("PDF downloaded");
  }

  const [navOpen, setNavOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const navItems = [
    { id: "home" as const, label: "Dashboard", icon: HomeIcon },
    { id: "leads" as const, label: "Lead management", icon: ClipboardList },
    { id: "profile" as const, label: "Profile", icon: UserIcon },
  ];

  // Analytics
  const totalLeads = leadRows.length;
  const totalValue = leadRows.reduce((s, r) => s + Number(r.loan_amount || 0), 0);
  const avgValue = totalLeads ? Math.round(totalValue / totalLeads) : 0;
  const byStatus = STATUSES.reduce<Record<string, number>>((acc, s) => {
    acc[s] = leadRows.filter((r) => r.status === s).length;
    return acc;
  }, {});
  const approved = (byStatus.approved ?? 0) + (byStatus.disbursed ?? 0);
  const conversionRate = totalLeads ? Math.round((approved / totalLeads) * 100) : 0;
  const disbursedValue = leadRows
    .filter((r) => r.status === "disbursed")
    .reduce((s, r) => s + Number(r.loan_amount || 0), 0);
  const last30 = leadRows.filter(
    (r) => new Date(r.created_at) >= new Date(Date.now() - 30 * 24 * 3600 * 1000),
  ).length;
  const recent = [...leadRows]
    .sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at))
    .slice(0, 5);
  const maxStatusCount = Math.max(1, ...Object.values(byStatus));

  return (
    <div className="min-h-screen bg-background md:flex">
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-60 transform border-r border-border bg-card transition-transform md:static md:translate-x-0 ${navOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"}`}
      >
        <div className="flex items-center gap-3 border-b border-border px-4 py-4">
          <div className="bg-gradient-primary grid h-9 w-9 place-items-center rounded-xl font-display text-sm font-bold text-primary-foreground">
            LM
          </div>
          <div className="min-w-0">
            <p className="font-display text-base font-bold leading-none">Staff Portal</p>
            <p className="truncate text-[11px] text-muted-foreground">
              {staffProfile?.name ?? fullName ?? "Welcome"}
            </p>
          </div>
        </div>
        <nav className="flex flex-col gap-1 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setTab(item.id);
                  setNavOpen(false);
                }}
                className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground"}`}
              >
                <Icon className="h-4 w-4" /> {item.label}
              </button>
            );
          })}
        </nav>
        <div className="absolute inset-x-0 bottom-0 border-t border-border p-3">
          <button
            onClick={() => setSignOutOpen(true)}
            className="flex w-full items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-secondary"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      </aside>

      {navOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          onClick={() => setNavOpen(false)}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-border bg-card px-4 py-3 md:hidden">
          <button
            onClick={() => setNavOpen(true)}
            className="rounded-lg border border-border p-2"
            aria-label="Open menu"
          >
            <MenuIcon className="h-4 w-4" />
          </button>
          <p className="font-display text-sm font-bold">Staff Portal</p>
          <div className="w-8" />
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 md:px-6">
          {tab === "home" ? (
            <>
              <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="font-display text-2xl font-bold">
                    Welcome{staffProfile?.name ? `, ${staffProfile.name.split(" ")[0]}` : ""}
                  </h1>
                  <p className="text-xs text-muted-foreground">
                    Your business overview at a glance.
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={exportDashboardCsv}
                    disabled={loading || rows.length === 0}
                  >
                    <Download className="mr-1 h-3.5 w-3.5" /> CSV
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={exportDashboardPdf}
                    disabled={loading || rows.length === 0}
                  >
                    <FileText className="mr-1 h-3.5 w-3.5" /> PDF
                  </Button>
                </div>
              </div>

              {loading ? (
                <div className="grid place-items-center py-16">
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                </div>
              ) : (
                <>
                  <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <KpiCard
                      icon={ClipboardList}
                      label="Total leads"
                      value={String(totalLeads)}
                      hint={`${last30} new in 30d`}
                    />
                    <KpiCard
                      icon={IndianRupee}
                      label="Pipeline value"
                      value={`₹${(totalValue / 100000).toFixed(1)}L`}
                      hint={`Avg ₹${(avgValue / 100000).toFixed(1)}L`}
                    />
                    <KpiCard
                      icon={CheckCircle2}
                      label="Conversion"
                      value={`${conversionRate}%`}
                      hint={`${approved} approved/disbursed`}
                    />
                    <KpiCard
                      icon={TrendingUp}
                      label="Disbursed"
                      value={`₹${(disbursedValue / 100000).toFixed(1)}L`}
                      hint={`${byStatus.disbursed ?? 0} loans`}
                    />
                  </div>

                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="rounded-2xl border border-border bg-card p-4">
                      <p className="mb-3 text-sm font-semibold">Leads by status</p>
                      <div className="space-y-2">
                        {STATUSES.map((s) => (
                          <div key={s}>
                            <div className="mb-1 flex items-center justify-between text-xs">
                              <span className="capitalize text-muted-foreground">
                                {s.replace("_", " ")}
                              </span>
                              <span className="font-semibold">{byStatus[s] ?? 0}</span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                              <div
                                className="h-full rounded-full bg-primary transition-all"
                                style={{ width: `${((byStatus[s] ?? 0) / maxStatusCount) * 100}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-2xl border border-border bg-card p-4">
                      <div className="mb-3 flex items-center justify-between">
                        <p className="text-sm font-semibold">Recent activity</p>
                        <Button size="sm" variant="ghost" onClick={() => setTab("leads")}>
                          View all
                        </Button>
                      </div>
                      {recent.length === 0 ? (
                        <p className="py-6 text-center text-xs text-muted-foreground">
                          No leads yet.
                        </p>
                      ) : (
                        <ul className="space-y-2">
                          {recent.map((r) => (
                            <li
                              key={r.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-border p-2"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold">
                                  {r.profiles?.full_name ?? r.profiles?.email ?? "Unknown"}
                                </p>
                                <p className="text-[10px] text-muted-foreground">
                                  <Clock className="mr-1 inline h-3 w-3" />
                                  {new Date(r.updated_at).toLocaleDateString()} · ₹
                                  {r.loan_amount.toLocaleString("en-IN")}
                                </p>
                              </div>
                              <StatusBadge status={r.status} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </>
              )}
            </>
          ) : tab === "leads" ? (
            <>
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h1 className="font-display text-2xl font-bold">My assigned leads</h1>
                  <p className="text-xs text-muted-foreground">
                    Showing {filteredRows.length} of {leadRows.length} lead
                    {leadRows.length === 1 ? "" : "s"}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={load} disabled={loading}>
                  Refresh
                </Button>
              </div>

              <div className="mb-4 flex flex-wrap gap-2">
                {LEAD_TABS.map((leadTab) => {
                  const active = leadTypeTab === leadTab.key;
                  return (
                    <button
                      key={leadTab.key}
                      type="button"
                      onClick={() => setLeadTypeTab(leadTab.key)}
                      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? "border-primary bg-primary text-primary-foreground shadow-sm"
                          : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
                      }`}
                    >
                      {leadTab.label}
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                          active
                            ? "bg-primary-foreground/20 text-primary-foreground"
                            : "bg-secondary text-muted-foreground"
                        }`}
                      >
                        {leadCounts[leadTab.key]}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mb-4 grid gap-3 rounded-2xl border border-border bg-card p-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="sm:col-span-2 lg:col-span-5">
                  <Label className="text-[11px]">Search by name, email or PAN</Label>
                  <Input
                    value={filters.search}
                    onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                    placeholder="e.g. Rahul, ABCDE1234F"
                  />
                </div>
                <div>
                  <Label className="text-[11px]">Status</Label>
                  <select
                    value={filters.status}
                    onChange={(e) => setFilters({ ...filters, status: e.target.value })}
                    className="mt-1 w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm"
                  >
                    <option value="all">All</option>
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s.replace("_", " ")}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label className="text-[11px]">Min ₹</Label>
                  <Input
                    type="number"
                    value={filters.minAmount}
                    onChange={(e) => setFilters({ ...filters, minAmount: e.target.value })}
                    placeholder="0"
                  />
                </div>
                <div>
                  <Label className="text-[11px]">Max ₹</Label>
                  <Input
                    type="number"
                    value={filters.maxAmount}
                    onChange={(e) => setFilters({ ...filters, maxAmount: e.target.value })}
                    placeholder="∞"
                  />
                </div>
                <div>
                  <Label className="text-[11px]">From date</Label>
                  <Input
                    type="date"
                    value={filters.fromDate}
                    onChange={(e) => setFilters({ ...filters, fromDate: e.target.value })}
                  />
                </div>
                <div>
                  <Label className="text-[11px]">To date</Label>
                  <Input
                    type="date"
                    value={filters.toDate}
                    onChange={(e) => setFilters({ ...filters, toDate: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-5 flex justify-end">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setFilters({
                        search: "",
                        status: "all",
                        minAmount: "",
                        maxAmount: "",
                        fromDate: "",
                        toDate: "",
                      })
                    }
                  >
                    Clear filters
                  </Button>
                </div>
              </div>

              {loading ? (
                <div className="grid place-items-center py-16">
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                </div>
              ) : filteredRows.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
                  <ClipboardList className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">
                    {leadRows.length === 0
                      ? "No leads assigned to you yet."
                      : "No leads match the current filters."}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredRows.map((a) => (
                    <LeadCard
                      key={a.id}
                      app={a}
                      onStatus={(s) => updateStatus(a.id, s)}
                      onEdit={() => openEdit(a)}
                      onTrack={() => setTracking(a)}
                      onView={(d) => viewDoc(d.name, d.body)}
                      onDownload={(d) =>
                        downloadDoc(
                          d.name,
                          d.body,
                          `${d.id}_${(a.profiles?.full_name || a.profiles?.email || a.user_id).replace(/\s+/g, "_")}.pdf`,
                        )
                      }
                      docs={docsFor(a)}
                      highlight={filters.search.trim()}
                    />
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="mx-auto max-w-xl">
              <div className="mb-4">
                <h1 className="font-display text-2xl font-bold">My profile</h1>
                <p className="text-xs text-muted-foreground">Update your staff details</p>
              </div>
              {!staffProfile ? (
                <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
                  <p className="text-sm text-muted-foreground">
                    No staff record found. Contact admin.
                  </p>
                </div>
              ) : (
                <div className="space-y-4 rounded-2xl border border-border bg-card p-5">
                  <div>
                    <Label htmlFor="pn">
                      <UserIcon className="mr-1 inline h-3.5 w-3.5" /> Name
                    </Label>
                    <Input
                      id="pn"
                      value={profileForm.name}
                      onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label htmlFor="pd">
                      <Briefcase className="mr-1 inline h-3.5 w-3.5" /> Designation
                    </Label>
                    <Input
                      id="pd"
                      value={profileForm.designation}
                      onChange={(e) =>
                        setProfileForm({ ...profileForm, designation: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <Label htmlFor="pl">
                      <MapPin className="mr-1 inline h-3.5 w-3.5" /> Location
                    </Label>
                    <Input
                      id="pl"
                      value={profileForm.location}
                      onChange={(e) => setProfileForm({ ...profileForm, location: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label htmlFor="pm">
                      <Phone className="mr-1 inline h-3.5 w-3.5" /> Mobile
                    </Label>
                    <Input
                      id="pm"
                      value={profileForm.mobile}
                      onChange={(e) => setProfileForm({ ...profileForm, mobile: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>Email</Label>
                    <Input value={user?.email ?? ""} disabled />
                  </div>
                  <div className="flex justify-end">
                    <Button onClick={saveProfile} disabled={profileSaving}>
                      <Save className="mr-1 h-4 w-4" /> {profileSaving ? "Saving…" : "Save profile"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          <p className="mt-6 text-center text-[11px] text-muted-foreground">
            Need help?{" "}
            <Link to="/" className="underline">
              Back to home
            </Link>
          </p>
        </main>
      </div>

      {/* Edit dialog */}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit lead</DialogTitle>
            <DialogDescription>
              Update loan amount, tenure or notes for this application.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="amt">Loan amount (₹)</Label>
              <Input
                id="amt"
                type="number"
                value={editForm.loan_amount}
                onChange={(e) => setEditForm({ ...editForm, loan_amount: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="ten">Tenure (years)</Label>
              <Input
                id="ten"
                type="number"
                value={editForm.tenure_years}
                onChange={(e) => setEditForm({ ...editForm, tenure_years: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="nts">Notes</Label>
              <textarea
                id="nts"
                value={editForm.notes}
                onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                rows={3}
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              <X className="mr-1 h-4 w-4" /> Cancel
            </Button>
            <Button onClick={saveEdit} disabled={saving}>
              <Save className="mr-1 h-4 w-4" /> {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Tracking dialog */}
      <Dialog open={!!tracking} onOpenChange={(o) => !o && setTracking(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Lead tracking</DialogTitle>
            <DialogDescription>
              {tracking?.profiles?.full_name ?? tracking?.profiles?.email ?? "Application"}
            </DialogDescription>
          </DialogHeader>
          {tracking && (
            <ol className="relative space-y-4 border-l-2 border-border pl-4">
              <TrackItem label="Application submitted" date={tracking.created_at} done />
              <TrackItem
                label="KYC completed"
                date={tracking.kyc?.completed_at ?? null}
                done={!!tracking.kyc?.completed_at}
              />
              <TrackItem
                label="Under review"
                date={tracking.status === "under_review" ? tracking.updated_at : null}
                done={["under_review", "approved", "rejected", "disbursed"].includes(
                  tracking.status,
                )}
              />
              <TrackItem
                label={tracking.status === "rejected" ? "Rejected" : "Approved"}
                date={
                  ["approved", "rejected", "disbursed"].includes(tracking.status)
                    ? tracking.updated_at
                    : null
                }
                done={["approved", "rejected", "disbursed"].includes(tracking.status)}
              />
              <TrackItem
                label="Disbursed"
                date={tracking.status === "disbursed" ? tracking.updated_at : null}
                done={tracking.status === "disbursed"}
              />
            </ol>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setTracking(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Doc preview */}
      <Dialog
        open={!!docPreview}
        onOpenChange={(o) => {
          if (!o) {
            if (docPreview?.url) URL.revokeObjectURL(docPreview.url);
            setDocPreview(null);
          }
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{docPreview?.title}</DialogTitle>
          </DialogHeader>
          {docPreview && (
            <iframe
              src={docPreview.url}
              title={docPreview.title}
              className="h-[70vh] w-full rounded-lg border border-border"
            />
          )}
        </DialogContent>
      </Dialog>
      {/* Sign-out confirmation */}
      <Dialog open={signOutOpen} onOpenChange={setSignOutOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sign out?</DialogTitle>
            <DialogDescription>
              You'll need to log in again to access your assigned leads.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSignOutOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() =>
                signOut().then(() => {
                  sessionStorage.setItem("flash", "Signed out successfully");
                  window.location.href = "/login";
                })
              }
            >
              <LogOut className="mr-1 h-4 w-4" /> Sign out
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: typeof ClipboardList;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
        <div className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10 text-primary">
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <p className="mt-2 font-display text-2xl font-bold">{value}</p>
      {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function TrackItem({ label, date, done }: { label: string; date: string | null; done: boolean }) {
  return (
    <li className="relative">
      <span
        className={`absolute -left-[22px] top-1 grid h-4 w-4 place-items-center rounded-full border-2 ${done ? "border-primary bg-primary" : "border-border bg-background"}`}
      />
      <p className={`text-sm font-semibold ${done ? "text-foreground" : "text-muted-foreground"}`}>
        {label}
      </p>
      <p className="text-[11px] text-muted-foreground">
        {date ? new Date(date).toLocaleString() : "Pending"}
      </p>
    </li>
  );
}

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "ig"));
  const q = query.toLowerCase();
  return (
    <>
      {parts.map((p, i) =>
        p.toLowerCase() === q ? (
          <mark key={i} className="rounded bg-primary/20 px-0.5 text-foreground">
            {p}
          </mark>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

function LeadCard({
  app: a,
  onStatus,
  onEdit,
  onTrack,
  onView,
  onDownload,
  docs,
  highlight = "",
}: {
  app: App;
  onStatus: (s: string) => void;
  onEdit: () => void;
  onTrack: () => void;
  onView: (d: { name: string; body: string[] }) => void;
  onDownload: (d: { id: string; name: string; body: string[] }) => void;
  docs: { id: string; name: string; available: boolean; body: string[] }[];
  highlight?: string;
}) {
  const [open, setOpen] = useState(false);
  const name = a.profiles?.full_name ?? a.profiles?.email ?? "Unknown user";
  const leadType = leadTypeFromNotes(a.notes);
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">
              <Highlight text={name} query={highlight} />
            </p>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                leadType === "bt"
                  ? "bg-sky-500/10 text-sky-700"
                  : "bg-emerald-500/10 text-emerald-700"
              }`}
            >
              {leadTypeDisplay(leadType)}
            </span>
          </div>
          <div className="mt-0.5 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
            {a.profiles?.email && (
              <span className="inline-flex items-center gap-1">
                <Mail className="h-3 w-3" /> <Highlight text={a.profiles.email} query={highlight} />
              </span>
            )}
            {a.profiles?.phone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="h-3 w-3" /> {a.profiles.phone}
              </span>
            )}
            {a.kyc?.pan && (
              <span className="inline-flex items-center gap-1">
                PAN: <Highlight text={a.kyc.pan} query={highlight} />
              </span>
            )}
            <span>Lead: {a.lead_number ?? "Pending"}</span>
            <span>Application: {a.application_number ?? a.id.slice(0, 8)}</span>
          </div>
          <p className="mt-2 text-xs">
            <span className="font-semibold">₹{a.loan_amount.toLocaleString("en-IN")}</span> for{" "}
            {a.tenure_years}y{a.banks && <> · {a.banks.short_name}</>}
            {a.emi && <> · EMI ₹{Math.round(a.emi).toLocaleString("en-IN")}</>}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <StatusBadge status={a.status} />
          <select
            value={a.status}
            onChange={(e) => onStatus(e.target.value)}
            className="rounded-lg border border-border bg-background px-2 py-1 text-xs"
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.replace("_", " ")}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onEdit}>
          <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
        </Button>
        <Button size="sm" variant="outline" onClick={onTrack}>
          <History className="mr-1 h-3.5 w-3.5" /> Tracking
        </Button>
        <Button size="sm" variant="outline" onClick={() => setOpen((v) => !v)}>
          <FileText className="mr-1 h-3.5 w-3.5" /> Documents (
          {docs.filter((d) => d.available).length})
        </Button>
      </div>

      {open && (
        <div className="mt-3 grid gap-2 rounded-xl border border-dashed border-border p-3 sm:grid-cols-2">
          {docs.map((d) => (
            <div
              key={d.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background p-2"
            >
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold">{d.name}</p>
                <p className="text-[10px] text-muted-foreground">
                  {d.available ? "Available" : "Not uploaded"}
                </p>
              </div>
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!d.available}
                  onClick={() => onView(d)}
                  title="View"
                >
                  <Eye className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!d.available}
                  onClick={() => onDownload(d)}
                  title="Download"
                >
                  <Download className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="mt-2 text-[10px] text-muted-foreground">
        Created {new Date(a.created_at).toLocaleString()} · Updated{" "}
        {new Date(a.updated_at).toLocaleString()}
      </p>
    </div>
  );
}
