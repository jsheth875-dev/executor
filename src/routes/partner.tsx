import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AuthGate } from "@/components/AuthGate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { signOut, useAuth } from "@/lib/auth-store";
import { isSupabaseUuid } from "@/lib/user-id";
import { StatusBadge } from "./admin.index";
import { toast } from "sonner";
import {
  ArrowRight,
  BarChart3,
  BriefcaseBusiness,
  CheckCircle2,
  ClipboardList,
  HandCoins,
  Handshake,
  IndianRupee,
  Loader2,
  LogOut,
  Menu,
  Phone,
  Plus,
  RefreshCw,
  TrendingUp,
  UserRound,
  X,
} from "lucide-react";

export const Route = createFileRoute("/partner")({
  head: () => ({ meta: [{ title: "Partner Portal - LoanMatch AI" }] }),
  component: () => (
    <AuthGate requireStaff>
      <PartnerPage />
    </AuthGate>
  ),
});

const STATUSES = ["submitted", "under_review", "approved", "rejected", "disbursed"] as const;
const COMMISSION_RATE = 0.0035;
type Tab = "dashboard" | "create" | "cases" | "earnings" | "profile";
type LeadType = "fresh" | "bt";

type StaffProfile = {
  id: string;
  name: string;
  designation: string | null;
  location: string | null;
  mobile: string | null;
};

type PartnerLead = {
  id: string;
  user_id: string;
  assigned_staff_id: string | null;
  application_number: string | null;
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
};

type LeadForm = {
  customerName: string;
  mobile: string;
  email: string;
  leadType: LeadType;
  loanAmount: string;
  tenureYears: string;
  notes: string;
};

const emptyLeadForm: LeadForm = {
  customerName: "",
  mobile: "",
  email: "",
  leadType: "fresh",
  loanAmount: "",
  tenureYears: "20",
  notes: "",
};

function PartnerPage() {
  const { user, fullName } = useAuth();
  const [tab, setTab] = useState<Tab>("dashboard");
  const [navOpen, setNavOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [partner, setPartner] = useState<StaffProfile | null>(null);
  const [rows, setRows] = useState<PartnerLead[]>([]);
  const [form, setForm] = useState<LeadForm>(emptyLeadForm);
  const [filters, setFilters] = useState({ search: "", status: "all", type: "all" });

  async function load() {
    setLoading(true);
    const [{ data: me }, { data: apps, error }] = await Promise.all([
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

    if (error) toast.error(error.message);
    const partnerProfile = /partner/i.test(me?.designation ?? "") ? me : null;
    setPartner(partnerProfile);
    const appRows = ((apps ?? []) as unknown as PartnerLead[]).filter((row) => {
      const partnerNotes = (row.notes ?? "").includes("PARTNER_LEAD");
      return (
        !!partnerProfile &&
        (row.assigned_staff_id === partnerProfile.id || (row.user_id === user?.id && partnerNotes))
      );
    });
    setRows(appRows);
    setLoading(false);
  }

  useEffect(() => {
    if (user?.id) void load();
  }, [user?.id]);

  const filteredRows = rows.filter((row) => {
    const details = parsePartnerDetails(row.notes);
    if (filters.status !== "all" && row.status !== filters.status) return false;
    if (filters.type !== "all" && details.leadType !== filters.type) return false;
    if (filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      const haystack = [
        details.customerName,
        details.mobile,
        details.email,
        row.lead_number ?? "",
        row.application_number ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const analytics = useMemo(() => buildAnalytics(rows), [rows]);
  const monthRows = useMemo(() => buildMonthRows(rows), [rows]);

  async function createLead(e: React.FormEvent) {
    e.preventDefault();
    if (!user?.id || !partner?.id) return toast.error("Partner profile is not active.");
    const amount = Number(form.loanAmount);
    const tenure = Number(form.tenureYears);
    if (!form.customerName.trim()) return toast.error("Customer name is required");
    if (!/^[0-9+\-\s()]{8,18}$/.test(form.mobile.trim()))
      return toast.error("Enter a valid mobile number");
    if (!Number.isFinite(amount) || amount <= 0) return toast.error("Enter a valid loan amount");
    if (!Number.isInteger(tenure) || tenure < 1 || tenure > 40)
      return toast.error("Tenure must be 1-40 years");

    setCreating(true);
    try {
      const [applicationNumber, leadNumber] = await Promise.all([
        nextNumber("generate_application_number", "APP"),
        nextNumber("generate_lead_number", "LEAD"),
      ]);
      const notes = buildPartnerNotes(form, partner.name);
      const { error } = await supabase.from("loan_applications").insert({
        user_id: user.id,
        assigned_staff_id: partner.id,
        application_number: applicationNumber,
        lead_number: leadNumber,
        lead_created_at: new Date().toISOString(),
        loan_amount: amount,
        tenure_years: tenure,
        status: "submitted",
        notes,
      } as never);
      if (error) throw error;
      toast.success("Partner lead created");
      setForm(emptyLeadForm);
      setTab("cases");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create lead");
    } finally {
      setCreating(false);
    }
  }

  const navItems = [
    { id: "dashboard" as const, label: "Dashboard", icon: BarChart3 },
    { id: "create" as const, label: "Create lead", icon: Plus },
    { id: "cases" as const, label: "Cases", icon: ClipboardList },
    { id: "earnings" as const, label: "Earnings", icon: HandCoins },
    { id: "profile" as const, label: "Profile", icon: UserRound },
  ];

  const handleSignOut = () => {
    signOut().then(() => {
      sessionStorage.setItem("flash", "Signed out successfully");
      window.location.href = "/partner-login";
    });
  };

  return (
    <div className="min-h-screen bg-background md:flex">
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 transform border-r border-border bg-card transition-transform md:static md:translate-x-0 ${navOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"}`}
      >
        <div className="flex items-center gap-3 border-b border-border px-4 py-4">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-primary-foreground">
            <Handshake className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-base font-bold leading-none">Partner Portal</p>
            <p className="truncate text-[11px] text-muted-foreground">
              {partner?.name ?? fullName ?? "LoanMatch AI"}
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
            onClick={handleSignOut}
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
            <Menu className="h-4 w-4" />
          </button>
          <p className="font-display text-sm font-bold">Partner Portal</p>
          <button
            onClick={handleSignOut}
            className="rounded-lg border border-border p-2"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </header>

        <header className="hidden items-center justify-end border-b border-border bg-card px-6 py-3 md:flex">
          <Button variant="outline" size="sm" onClick={handleSignOut}>
            <LogOut className="mr-1.5 h-4 w-4" /> Sign out
          </Button>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-6">
          {!partner && !loading ? (
            <EmptyAccess />
          ) : loading ? (
            <div className="grid min-h-[50vh] place-items-center">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            </div>
          ) : tab === "dashboard" ? (
            <DashboardView
              analytics={analytics}
              rows={rows}
              monthRows={monthRows}
              onCreate={() => setTab("create")}
              onRefresh={load}
            />
          ) : tab === "create" ? (
            <CreateLeadView
              form={form}
              setForm={setForm}
              onSubmit={createLead}
              creating={creating}
            />
          ) : tab === "cases" ? (
            <CasesView
              rows={filteredRows}
              allRows={rows}
              filters={filters}
              setFilters={setFilters}
              onRefresh={load}
            />
          ) : tab === "earnings" ? (
            <EarningsView rows={rows} monthRows={monthRows} />
          ) : (
            <ProfileView partner={partner} userEmail={user?.email ?? ""} />
          )}
        </main>
      </div>
    </div>
  );
}

function DashboardView({
  analytics,
  rows,
  monthRows,
  onCreate,
  onRefresh,
}: {
  analytics: ReturnType<typeof buildAnalytics>;
  rows: PartnerLead[];
  monthRows: MonthRow[];
  onCreate: () => void;
  onRefresh: () => void;
}) {
  const recent = rows.slice(0, 5);
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Business dashboard</h1>
          <p className="text-xs text-muted-foreground">
            Lead creation, case movement, and commission estimates.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={onRefresh}>
            <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh
          </Button>
          <Button size="sm" onClick={onCreate}>
            <Plus className="mr-1 h-3.5 w-3.5" /> New lead
          </Button>
        </div>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          icon={ClipboardList}
          label="Total cases"
          value={String(analytics.totalCases)}
          hint={`${analytics.last30} new in 30d`}
        />
        <KpiCard
          icon={IndianRupee}
          label="Pipeline"
          value={`INR ${formatLakh(analytics.pipelineValue)}`}
          hint={`Avg ${formatLakh(analytics.avgTicket)}`}
        />
        <KpiCard
          icon={CheckCircle2}
          label="Conversion"
          value={`${analytics.conversion}%`}
          hint={`${analytics.wonCases} approved/disbursed`}
        />
        <KpiCard
          icon={HandCoins}
          label="Commission"
          value={`INR ${formatMoney(analytics.earned)}`}
          hint={`Pipeline ${formatMoney(analytics.expected)}`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-4">
          <p className="mb-3 text-sm font-semibold">Case funnel</p>
          <div className="space-y-2">
            {STATUSES.map((status) => {
              const count = analytics.byStatus[status] ?? 0;
              const width = analytics.totalCases
                ? Math.max(8, Math.round((count / analytics.totalCases) * 100))
                : 0;
              return (
                <div key={status}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="capitalize text-muted-foreground">
                      {status.replace("_", " ")}
                    </span>
                    <span className="font-semibold">{count}</span>
                  </div>
                  <div className="h-2 rounded-full bg-secondary">
                    <div className="h-2 rounded-full bg-primary" style={{ width: `${width}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-card p-4">
          <p className="mb-3 text-sm font-semibold">Recent cases</p>
          {recent.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No partner leads yet.</p>
          ) : (
            <div className="space-y-3">
              {recent.map((row) => {
                const details = parsePartnerDetails(row.notes);
                return (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-3 border-b border-border pb-3 last:border-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{details.customerName}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {details.leadType === "bt" ? "Balance Transfer" : "Fresh Loan"} · INR{" "}
                        {formatMoney(row.loan_amount)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Commission est. INR {formatMoney(commissionFor(row))}
                      </p>
                    </div>
                    <StatusBadge status={row.status} />
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <section className="mt-4 rounded-2xl border border-border bg-card p-4">
        <p className="mb-3 text-sm font-semibold">Month-wise business</p>
        <MonthTable rows={monthRows} />
      </section>
    </>
  );
}

function CreateLeadView({
  form,
  setForm,
  onSubmit,
  creating,
}: {
  form: LeadForm;
  setForm: React.Dispatch<React.SetStateAction<LeadForm>>;
  onSubmit: (e: React.FormEvent) => void;
  creating: boolean;
}) {
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-5">
        <h1 className="font-display text-2xl font-bold">Create partner lead</h1>
        <p className="text-xs text-muted-foreground">
          Add customer details and start case tracking immediately.
        </p>
      </div>
      <form
        onSubmit={onSubmit}
        className="grid gap-4 rounded-2xl border border-border bg-card p-5 sm:grid-cols-2"
      >
        <div className="sm:col-span-2">
          <Label htmlFor="customerName">Customer name</Label>
          <Input
            id="customerName"
            value={form.customerName}
            onChange={(e) => setForm((f) => ({ ...f, customerName: e.target.value }))}
            placeholder="Rajesh Jain"
          />
        </div>
        <div>
          <Label htmlFor="mobile">Mobile number</Label>
          <Input
            id="mobile"
            value={form.mobile}
            onChange={(e) => setForm((f) => ({ ...f, mobile: e.target.value }))}
            placeholder="+91 98765 43210"
          />
        </div>
        <div>
          <Label htmlFor="email">Email optional</Label>
          <Input
            id="email"
            type="email"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            placeholder="customer@example.com"
          />
        </div>
        <div>
          <Label htmlFor="leadType">Lead type</Label>
          <select
            id="leadType"
            value={form.leadType}
            onChange={(e) => setForm((f) => ({ ...f, leadType: e.target.value as LeadType }))}
            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="fresh">Fresh Home Loan</option>
            <option value="bt">Balance Transfer</option>
          </select>
        </div>
        <div>
          <Label htmlFor="loanAmount">Loan amount</Label>
          <Input
            id="loanAmount"
            type="number"
            value={form.loanAmount}
            onChange={(e) => setForm((f) => ({ ...f, loanAmount: e.target.value }))}
            placeholder="5000000"
          />
        </div>
        <div>
          <Label htmlFor="tenureYears">Tenure years</Label>
          <Input
            id="tenureYears"
            type="number"
            min={1}
            max={40}
            value={form.tenureYears}
            onChange={(e) => setForm((f) => ({ ...f, tenureYears: e.target.value }))}
          />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="notes">Partner notes optional</Label>
          <textarea
            id="notes"
            value={form.notes}
            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            rows={4}
            className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            placeholder="Property city, requirement, preferred bank, follow-up notes"
          />
        </div>
        <div className="sm:col-span-2 flex justify-end">
          <Button type="submit" disabled={creating}>
            {creating ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <ArrowRight className="mr-1 h-4 w-4" />
            )}
            Create lead
          </Button>
        </div>
      </form>
    </div>
  );
}

function CasesView({
  rows,
  allRows,
  filters,
  setFilters,
  onRefresh,
}: {
  rows: PartnerLead[];
  allRows: PartnerLead[];
  filters: { search: string; status: string; type: string };
  setFilters: React.Dispatch<
    React.SetStateAction<{ search: string; status: string; type: string }>
  >;
  onRefresh: () => void;
}) {
  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Partner cases</h1>
          <p className="text-xs text-muted-foreground">
            Showing {rows.length} of {allRows.length} case{allRows.length === 1 ? "" : "s"}.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onRefresh}>
          <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh
        </Button>
      </div>
      <div className="mb-4 grid gap-3 rounded-2xl border border-border bg-card p-3 sm:grid-cols-3">
        <div>
          <Label className="text-[11px]">Search</Label>
          <Input
            value={filters.search}
            onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
            placeholder="Name, mobile, lead no."
          />
        </div>
        <div>
          <Label className="text-[11px]">Status</Label>
          <select
            value={filters.status}
            onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
            className="mt-1 w-full rounded-md border border-input bg-background px-2 py-2 text-sm"
          >
            <option value="all">All</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {status.replace("_", " ")}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label className="text-[11px]">Type</Label>
          <select
            value={filters.type}
            onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value }))}
            className="mt-1 w-full rounded-md border border-input bg-background px-2 py-2 text-sm"
          >
            <option value="all">All</option>
            <option value="fresh">Fresh</option>
            <option value="bt">Balance Transfer</option>
          </select>
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
          <ClipboardList className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">No cases match the current filters.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => (
            <PartnerCaseCard key={row.id} row={row} />
          ))}
        </div>
      )}
    </>
  );
}

function EarningsView({ rows, monthRows }: { rows: PartnerLead[]; monthRows: MonthRow[] }) {
  const earned = rows
    .filter((row) => row.status === "disbursed")
    .reduce((sum, row) => sum + commissionFor(row), 0);
  const pipeline = rows.reduce((sum, row) => sum + commissionFor(row), 0);
  const pending = pipeline - earned;
  return (
    <>
      <div className="mb-5">
        <h1 className="font-display text-2xl font-bold">Earnings dashboard</h1>
        <p className="text-xs text-muted-foreground">Case-wise and month-wise payout estimates.</p>
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          icon={HandCoins}
          label="Earned"
          value={`INR ${formatMoney(earned)}`}
          hint="Disbursed cases"
        />
        <KpiCard
          icon={TrendingUp}
          label="Pipeline"
          value={`INR ${formatMoney(pipeline)}`}
          hint="All created cases"
        />
        <KpiCard
          icon={IndianRupee}
          label="Pending"
          value={`INR ${formatMoney(pending)}`}
          hint="Awaiting disbursal"
        />
        <KpiCard
          icon={BriefcaseBusiness}
          label="Eligible cases"
          value={String(rows.filter((row) => commissionFor(row) > 0).length)}
          hint="With commission estimate"
        />
      </div>
      <section className="mb-4 rounded-2xl border border-border bg-card p-4">
        <p className="mb-3 text-sm font-semibold">Month-wise earnings</p>
        <MonthTable rows={monthRows} />
      </section>
      <section className="rounded-2xl border border-border bg-card p-4">
        <p className="mb-3 text-sm font-semibold">Case-wise earnings</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="border-b border-border text-[11px] uppercase text-muted-foreground">
              <tr>
                <th className="py-2">Customer</th>
                <th>Lead</th>
                <th>Loan amount</th>
                <th>Status</th>
                <th>Commission estimate</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const details = parsePartnerDetails(row.notes);
                return (
                  <tr key={row.id} className="border-b border-border last:border-0">
                    <td className="py-3 font-medium">{details.customerName}</td>
                    <td>{row.lead_number ?? row.application_number ?? row.id.slice(0, 8)}</td>
                    <td>INR {formatMoney(row.loan_amount)}</td>
                    <td>
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="font-semibold">INR {formatMoney(commissionFor(row))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function ProfileView({ partner, userEmail }: { partner: StaffProfile | null; userEmail: string }) {
  return (
    <div className="mx-auto max-w-xl">
      <div className="mb-4">
        <h1 className="font-display text-2xl font-bold">Partner profile</h1>
        <p className="text-xs text-muted-foreground">Contact admin to change partner details.</p>
      </div>
      <div className="space-y-3 rounded-2xl border border-border bg-card p-5 text-sm">
        <InfoRow label="Name" value={partner?.name ?? "Not available"} />
        <InfoRow label="Role" value={partner?.designation ?? "Partner"} />
        <InfoRow label="Location" value={partner?.location ?? "Not added"} />
        <InfoRow label="Mobile" value={partner?.mobile ?? "Not added"} />
        <InfoRow label="Login email" value={userEmail || "Not available"} />
      </div>
      <p className="mt-6 text-center text-[11px] text-muted-foreground">
        Need customer app?{" "}
        <Link to="/" className="font-semibold text-primary">
          Open home
        </Link>
      </p>
    </div>
  );
}

function PartnerCaseCard({ row }: { row: PartnerLead }) {
  const details = parsePartnerDetails(row.notes);
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{details.customerName}</p>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${details.leadType === "bt" ? "bg-sky-500/10 text-sky-700" : "bg-emerald-500/10 text-emerald-700"}`}
            >
              {details.leadType === "bt" ? "Balance Transfer" : "Fresh Loan"}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
            {details.mobile && (
              <span className="inline-flex items-center gap-1">
                <Phone className="h-3 w-3" /> {details.mobile}
              </span>
            )}
            {details.email && <span>{details.email}</span>}
            <span>Lead: {row.lead_number ?? "Pending"}</span>
            <span>Application: {row.application_number ?? row.id.slice(0, 8)}</span>
          </div>
          <p className="mt-2 text-xs">
            <span className="font-semibold">INR {formatMoney(row.loan_amount)}</span> for{" "}
            {row.tenure_years}y{row.banks && <> · {row.banks.short_name}</>}
          </p>
          {details.notes && (
            <p className="mt-2 rounded-lg bg-secondary/70 px-3 py-2 text-xs text-muted-foreground">
              {details.notes}
            </p>
          )}
        </div>
        <div className="flex flex-col items-end gap-2">
          <StatusBadge status={row.status} />
          <span className="rounded-lg border border-border bg-secondary px-2 py-1 text-[11px] font-medium text-muted-foreground">
            Status updated by team
          </span>
          <span className="rounded-lg bg-primary/10 px-2 py-1 text-[11px] font-semibold text-primary">
            Commission est. INR {formatMoney(commissionFor(row))}
          </span>
        </div>
      </div>
      <p className="mt-3 text-[10px] text-muted-foreground">
        Created {new Date(row.created_at).toLocaleString()} · Updated{" "}
        {new Date(row.updated_at).toLocaleString()}
      </p>
    </div>
  );
}

function EmptyAccess() {
  return (
    <div className="mx-auto grid min-h-[60vh] max-w-md place-items-center text-center">
      <div>
        <X className="mx-auto mb-3 h-9 w-9 text-destructive" />
        <h1 className="font-display text-2xl font-bold">Partner access not active</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Ask admin to create or activate your partner account.
        </p>
        <Link
          to="/partner-login"
          className="mt-4 inline-flex rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
        >
          Back to partner login
        </Link>
      </div>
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

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border pb-3 last:border-0 last:pb-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-semibold">{value}</span>
    </div>
  );
}

function MonthTable({ rows }: { rows: MonthRow[] }) {
  if (rows.length === 0)
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">No month-wise data yet.</p>
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="border-b border-border text-[11px] uppercase text-muted-foreground">
          <tr>
            <th className="py-2">Month</th>
            <th>Cases</th>
            <th>Loan amount</th>
            <th>Disbursed</th>
            <th>Commission estimate</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.month} className="border-b border-border last:border-0">
              <td className="py-3 font-medium">{row.month}</td>
              <td>{row.cases}</td>
              <td>INR {formatMoney(row.loanAmount)}</td>
              <td>{row.disbursed}</td>
              <td className="font-semibold">INR {formatMoney(row.payout)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type MonthRow = {
  month: string;
  cases: number;
  loanAmount: number;
  disbursed: number;
  payout: number;
};

function buildAnalytics(rows: PartnerLead[]) {
  const byStatus = STATUSES.reduce<Record<string, number>>((acc, status) => {
    acc[status] = rows.filter((row) => row.status === status).length;
    return acc;
  }, {});
  const pipelineValue = rows.reduce((sum, row) => sum + Number(row.loan_amount || 0), 0);
  const wonCases = (byStatus.approved ?? 0) + (byStatus.disbursed ?? 0);
  return {
    totalCases: rows.length,
    last30: rows.filter(
      (row) => new Date(row.created_at) >= new Date(Date.now() - 30 * 24 * 3600 * 1000),
    ).length,
    pipelineValue,
    avgTicket: rows.length ? Math.round(pipelineValue / rows.length) : 0,
    wonCases,
    conversion: rows.length ? Math.round((wonCases / rows.length) * 100) : 0,
    earned: rows
      .filter((row) => row.status === "disbursed")
      .reduce((sum, row) => sum + commissionFor(row), 0),
    expected: rows.reduce((sum, row) => sum + commissionFor(row), 0),
    byStatus,
  };
}

function buildMonthRows(rows: PartnerLead[]): MonthRow[] {
  const map = new Map<string, MonthRow & { sortKey: number }>();
  rows.forEach((row) => {
    const date = new Date(row.lead_created_at ?? row.created_at);
    const month = date.toLocaleString("en-IN", { month: "short", year: "numeric" });
    const existing = map.get(month) ?? {
      month,
      cases: 0,
      loanAmount: 0,
      disbursed: 0,
      payout: 0,
      sortKey: date.getTime(),
    };
    existing.cases += 1;
    existing.loanAmount += Number(row.loan_amount || 0);
    if (row.status === "disbursed") existing.disbursed += 1;
    existing.payout += commissionFor(row);
    existing.sortKey = Math.max(existing.sortKey, date.getTime());
    map.set(month, existing);
  });
  return Array.from(map.values())
    .sort((a, b) => b.sortKey - a.sortKey)
    .map(({ sortKey: _sortKey, ...row }) => row);
}

function commissionFor(row: PartnerLead) {
  return Math.round(Number(row.loan_amount || 0) * COMMISSION_RATE);
}

function formatMoney(value: number) {
  return Math.round(value || 0).toLocaleString("en-IN");
}

function formatLakh(value: number) {
  return `${(Number(value || 0) / 100000).toFixed(1)}L`;
}

async function nextNumber(
  rpc: "generate_application_number" | "generate_lead_number",
  prefix: string,
) {
  const { data, error } = await supabase.rpc(rpc);
  if (!error && data) return String(data);
  return `${prefix}-${Date.now().toString().slice(-8)}`;
}

function buildPartnerNotes(form: LeadForm, partnerName: string) {
  const typeTag = form.leadType === "bt" ? "BT_LEAD" : "FRESH_LEAD";
  return [
    "PARTNER_LEAD",
    typeTag,
    `Partner: ${partnerName}`,
    `Lead Type: ${form.leadType}`,
    `Customer: ${form.customerName.trim()}`,
    `Mobile: ${form.mobile.trim()}`,
    `Email: ${form.email.trim() || "Not provided"}`,
    `Notes: ${form.notes.trim() || "No notes"}`,
  ].join("\n");
}

function parsePartnerDetails(notes: string | null) {
  const text = notes ?? "";
  const read = (label: string) => {
    const match = text.match(new RegExp(`${label}:\\s*(.*)`, "i"));
    return match?.[1]?.trim() ?? "";
  };
  return {
    leadType:
      text.includes("BT_LEAD") || /Lead Type:\s*bt/i.test(text)
        ? ("bt" as LeadType)
        : ("fresh" as LeadType),
    customerName: read("Customer") || "Customer",
    mobile: read("Mobile"),
    email: read("Email").replace(/^Not provided$/i, ""),
    notes: read("Notes").replace(/^No notes$/i, ""),
  };
}
