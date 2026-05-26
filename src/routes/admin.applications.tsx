import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { StatusBadge } from "./admin.index";
import { deleteLoanApplicationAsAdmin } from "@/lib/delete-user-data.functions";
import { isLeadRecord, leadTypeFromNotes, type LeadType } from "@/lib/lead-limits";
import { Trash2, UserCog } from "lucide-react";
import { toast } from "sonner";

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
  assigned_staff_id: string | null;
  banks: { name: string; short_name: string } | null;
  profiles: { email: string | null; full_name: string | null } | null;
};

type Staff = { id: string; name: string; designation: string; active: boolean };
type LeadTab = "all" | LeadType;

const STATUSES = ["submitted", "under_review", "approved", "rejected", "disbursed"] as const;
const LEAD_TABS: Array<{ key: LeadTab; label: string }> = [
  { key: "all", label: "All leads" },
  { key: "fresh", label: "Fresh Loan" },
  { key: "bt", label: "Balance Transfer" },
];

function leadTypeDisplay(type: LeadType) {
  return type === "bt" ? "Balance Transfer" : "Fresh Loan";
}

export const Route = createFileRoute("/admin/applications")({
  component: AdminApplications,
});

function AdminApplications() {
  const [rows, setRows] = useState<App[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [leadTab, setLeadTab] = useState<LeadTab>("all");

  const leadCounts = useMemo(() => {
    const counts: Record<LeadTab, number> = { all: rows.length, fresh: 0, bt: 0 };
    rows.forEach((row) => {
      counts[leadTypeFromNotes(row.notes)] += 1;
    });
    return counts;
  }, [rows]);

  const visibleRows = useMemo(
    () => (leadTab === "all" ? rows : rows.filter((row) => leadTypeFromNotes(row.notes) === leadTab)),
    [leadTab, rows],
  );

  async function load() {
    const [{ data: apps }, { data: staffRows }] = await Promise.all([
      supabase
        .from("loan_applications")
        .select("*, banks(name, short_name)")
        .order("created_at", { ascending: false }),
      supabase.from("staff").select("id, name, designation, active").order("name"),
    ]);
    const userIds = Array.from(new Set((apps ?? []).map((a) => a.user_id)));
    const { data: profs } = userIds.length
      ? await supabase.from("profiles").select("id, email, full_name").in("id", userIds)
      : { data: [] as { id: string; email: string | null; full_name: string | null }[] };
    const profMap = new Map(
      (profs ?? []).map((p) => [p.id, { email: p.email, full_name: p.full_name }]),
    );
    setRows(
      ((apps ?? []) as unknown as App[])
        .filter((a) => isLeadRecord(a))
        .map((a) => ({
          ...a,
          profiles: profMap.get(a.user_id) ?? null,
        })),
    );
    setStaff((staffRows ?? []) as Staff[]);
    setLoading(false);
  }
  useEffect(() => {
    load();
  }, []);

  async function updateStatus(id: string, status: string) {
    await supabase
      .from("loan_applications")
      .update({ status } as never)
      .eq("id", id);
    load();
  }
  async function updateNotes(id: string, notes: string) {
    await supabase.from("loan_applications").update({ notes }).eq("id", id);
  }
  async function assignStaff(id: string, staffId: string) {
    const value = staffId || null;
    await supabase
      .from("loan_applications")
      .update({ assigned_staff_id: value } as never)
      .eq("id", id);
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, assigned_staff_id: value } : r)));
  }
  async function deleteApplication(app: App) {
    const customer = app.profiles?.full_name ?? app.profiles?.email ?? "this application";
    if (!confirm(`Delete ${customer}'s application? This cannot be undone.`)) return;

    setDeletingId(app.id);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      await deleteLoanApplicationAsAdmin({
        data: {
          applicationId: app.id,
          confirm: "DELETE",
        },
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : undefined,
      });
      setRows((prev) => prev.filter((row) => row.id !== app.id));
      toast.success("Application deleted");
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message ?? "Application was not deleted.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Loan Leads</h1>
          <p className="text-xs text-muted-foreground">
            {loading ? "Loading leads..." : `Showing ${visibleRows.length} of ${rows.length} leads`}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {LEAD_TABS.map((tab) => {
          const active = leadTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setLeadTab(tab.key)}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
              }`}
            >
              {tab.label}
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                  active ? "bg-primary-foreground/20 text-primary-foreground" : "bg-secondary text-muted-foreground"
                }`}
              >
                {leadCounts[tab.key]}
              </span>
            </button>
          );
        })}
      </div>
      {loading ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : visibleRows.length === 0 ? (
        <p className="text-muted-foreground">
          {rows.length === 0
            ? "No leads yet."
            : `No ${LEAD_TABS.find((tab) => tab.key === leadTab)?.label.toLowerCase()} leads found.`}
        </p>
      ) : (
        <div className="space-y-3">
          {visibleRows.map((a) => {
            const assigned = staff.find((s) => s.id === a.assigned_staff_id);
            const leadType = leadTypeFromNotes(a.notes);
            return (
              <div key={a.id} className="rounded-2xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold">
                        {a.profiles?.full_name ?? a.profiles?.email ?? "Unknown user"}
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
                    <p className="text-xs text-muted-foreground">{a.profiles?.email}</p>
                    <div className="mt-1 flex flex-wrap gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
                      <span>Lead: {a.lead_number ?? "Pending"}</span>
                      <span>Application: {a.application_number ?? a.id.slice(0, 8)}</span>
                    </div>
                    <p className="mt-1 text-xs">
                      <span className="font-semibold">
                        ₹{a.loan_amount.toLocaleString("en-IN")}
                      </span>{" "}
                      for {a.tenure_years}y{a.banks && <> · {a.banks.short_name}</>}
                      {a.emi && <> · EMI ₹{Math.round(a.emi).toLocaleString("en-IN")}</>}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={a.status} />
                    <select
                      value={a.status}
                      onChange={(e) => updateStatus(a.id, e.target.value)}
                      className="rounded-lg border border-border bg-background px-2 py-1 text-xs"
                    >
                      {STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s.replace("_", " ")}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => deleteApplication(a)}
                      disabled={deletingId === a.id}
                      className="rounded-lg p-1.5 text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50"
                      aria-label="Delete application"
                      title="Delete application"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <UserCog className="h-3.5 w-3.5" /> Assigned to:
                  </label>
                  <select
                    value={a.assigned_staff_id ?? ""}
                    onChange={(e) => assignStaff(a.id, e.target.value)}
                    className="rounded-lg border border-border bg-background px-2 py-1 text-xs"
                  >
                    <option value="">Unassigned</option>
                    {staff
                      .filter((s) => s.active || s.id === a.assigned_staff_id)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} — {s.designation}
                        </option>
                      ))}
                  </select>
                  {assigned && (
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                      {assigned.name}
                    </span>
                  )}
                </div>

                <textarea
                  defaultValue={a.notes ?? ""}
                  onBlur={(e) => updateNotes(a.id, e.target.value)}
                  placeholder="Internal notes…"
                  className="mt-3 w-full rounded-lg border border-border bg-background px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary"
                  rows={2}
                />
                <p className="mt-1 text-[10px] text-muted-foreground">
                  Created {new Date(a.created_at).toLocaleString()}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
