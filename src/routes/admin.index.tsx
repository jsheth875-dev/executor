import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import {
  Users, Building2, ClipboardList, TrendingUp, IndianRupee, CheckCircle2,
  Clock, Download, FileText, Loader2, UserCog, CalendarRange, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { toast } from "sonner";
import { isLeadRecord } from "@/lib/lead-limits";

const STATUSES = ["submitted", "under_review", "approved", "rejected", "disbursed"] as const;

type App = {
  id: string;
  user_id: string;
  bank_id: string | null;
  lead_number: string | null;
  loan_amount: number;
  notes: string | null;
  status: string;
  created_at: string;
  updated_at: string;
};

export const Route = createFileRoute("/admin/")({
  component: AdminDashboard,
});

async function buildPdf(title: string, lines: string[]): Promise<Blob> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595, 842]);
  page.drawText(title, { x: 50, y: 790, size: 22, font: bold, color: rgb(0.1, 0.1, 0.2) });
  page.drawLine({ start: { x: 50, y: 770 }, end: { x: 545, y: 770 }, thickness: 1, color: rgb(0.85, 0.85, 0.9) });
  lines.forEach((l, i) => {
    page.drawText(l, { x: 50, y: 740 - i * 18, size: 11, font, color: rgb(0.2, 0.2, 0.25) });
  });
  page.drawText("LoanMatch AI — Admin Export", { x: 50, y: 30, size: 9, font, color: rgb(0.5, 0.5, 0.55) });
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

function AdminDashboard() {
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({ users: 0, banks: 0, kyc: 0, staff: 0 });
  const [apps, setApps] = useState<App[]>([]);
  const [preset, setPreset] = useState<"7d" | "30d" | "90d" | "ytd" | "all" | "custom">("all");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");

  useEffect(() => {
    (async () => {
      setLoading(true);
      const [{ count: u }, { count: b }, { count: k }, { count: s }, { data: appData }] = await Promise.all([
        supabase.from("profiles").select("*", { count: "exact", head: true }),
        supabase.from("banks").select("*", { count: "exact", head: true }),
        supabase.from("kyc_submissions").select("*", { count: "exact", head: true }),
        supabase.from("staff").select("*", { count: "exact", head: true }).eq("active", true),
        supabase.from("loan_applications").select("id, user_id, bank_id, lead_number, loan_amount, notes, status, created_at, updated_at").order("created_at", { ascending: false }),
      ]);
      setStats({ users: u ?? 0, banks: b ?? 0, kyc: k ?? 0, staff: s ?? 0 });
      setApps(((appData ?? []) as App[]).filter((app) => isLeadRecord(app)));
      setLoading(false);
    })();
  }, []);

  // Compute date window from preset/custom inputs
  const { fromTs, toTs } = useMemo(() => {
    const now = Date.now();
    if (preset === "custom") {
      const f = fromDate ? new Date(fromDate + "T00:00:00").getTime() : -Infinity;
      const t = toDate ? new Date(toDate + "T23:59:59").getTime() : now;
      return { fromTs: f, toTs: t };
    }
    if (preset === "all") return { fromTs: -Infinity, toTs: now };
    if (preset === "ytd") return { fromTs: new Date(new Date().getFullYear(), 0, 1).getTime(), toTs: now };
    const days = preset === "7d" ? 7 : preset === "30d" ? 30 : 90;
    return { fromTs: now - days * 24 * 3600 * 1000, toTs: now };
  }, [preset, fromDate, toDate]);

  const filteredApps = useMemo(
    () => apps.filter((a) => {
      const t = new Date(a.created_at).getTime();
      return t >= fromTs && t <= toTs;
    }),
    [apps, fromTs, toTs],
  );

  function clearRange() {
    setPreset("all");
    setFromDate("");
    setToDate("");
  }

  const rangeLabel =
    preset === "all" ? "All time" :
    preset === "ytd" ? "Year to date" :
    preset === "custom" ? `${fromDate || "…"} → ${toDate || "today"}` :
    `Last ${preset}`;

  // Analytics (over filtered window)
  const totalApps = filteredApps.length;
  const totalValue = filteredApps.reduce((s, r) => s + Number(r.loan_amount || 0), 0);
  const avgValue = totalApps ? Math.round(totalValue / totalApps) : 0;
  const byStatus = STATUSES.reduce<Record<string, number>>((acc, s) => {
    acc[s] = filteredApps.filter((r) => r.status === s).length;
    return acc;
  }, {});
  const approved = (byStatus.approved ?? 0) + (byStatus.disbursed ?? 0);
  const conversionRate = totalApps ? Math.round((approved / totalApps) * 100) : 0;
  const disbursedValue = filteredApps.filter((r) => r.status === "disbursed").reduce((s, r) => s + Number(r.loan_amount || 0), 0);
  const last30 = filteredApps.filter((r) => new Date(r.created_at) >= new Date(Date.now() - 30 * 24 * 3600 * 1000)).length;
  const recent = filteredApps.slice(0, 8);
  const maxStatusCount = Math.max(1, ...Object.values(byStatus));

  function exportCsv() {
    const out: string[] = [];
    out.push("Section,Metric,Value");
    out.push(`KPI,Total users,${stats.users}`);
    out.push(`KPI,Active staff,${stats.staff}`);
    out.push(`KPI,KYC submissions,${stats.kyc}`);
    out.push(`KPI,Bank offers,${stats.banks}`);
    out.push(`KPI,Total leads,${totalApps}`);
    out.push(`KPI,New in 30 days,${last30}`);
    out.push(`KPI,Pipeline value (INR),${totalValue}`);
    out.push(`KPI,Average loan (INR),${avgValue}`);
    out.push(`KPI,Conversion rate (%),${conversionRate}`);
    out.push(`KPI,Disbursed value (INR),${disbursedValue}`);
    out.push("");
    out.push("Status,Status,Count");
    STATUSES.forEach((s) => out.push(`Status,${s},${byStatus[s] ?? 0}`));
    out.push("");
    out.push("Recent,ID,Loan amount (INR),Status,Created");
    recent.forEach((r) => out.push(`Recent,${r.id},${r.loan_amount},${r.status},${new Date(r.created_at).toISOString()}`));
    const blob = new Blob([out.join("\n")], { type: "text/csv;charset=utf-8" });
    downloadBlob(blob, `admin_dashboard_${new Date().toISOString().slice(0, 10)}.csv`);
    toast.success("CSV downloaded");
  }

  async function exportPdf() {
    const lines = [
      `Generated: ${new Date().toLocaleString()}`,
      `Range: ${rangeLabel}`,
      "",
      "PLATFORM",
      `Users: ${stats.users}   Active staff: ${stats.staff}   KYC: ${stats.kyc}   Bank offers: ${stats.banks}`,
      "",
      "BUSINESS METRICS",
      `Total leads: ${totalApps}  (new in 30d: ${last30})`,
      `Pipeline value: INR ${totalValue.toLocaleString("en-IN")}  (avg ${avgValue.toLocaleString("en-IN")})`,
      `Conversion: ${conversionRate}%  (approved/disbursed: ${approved})`,
      `Disbursed value: INR ${disbursedValue.toLocaleString("en-IN")}`,
      "",
      "LEADS BY STATUS",
      ...STATUSES.map((s) => `  ${s.replace("_", " ")}: ${byStatus[s] ?? 0}`),
      "",
      "RECENT LEADS",
      ...recent.map((r, i) => `${i + 1}. ${r.id.slice(0, 8)} — INR ${r.loan_amount.toLocaleString("en-IN")} — ${r.status} — ${new Date(r.created_at).toLocaleDateString()}`),
    ];
    const blob = await buildPdf("Admin dashboard report", lines);
    downloadBlob(blob, `admin_dashboard_${new Date().toISOString().slice(0, 10)}.pdf`);
    toast.success("PDF downloaded");
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Dashboard</h1>
          <p className="text-sm text-muted-foreground">Business analytics across users, leads and disbursements.</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={exportCsv} disabled={loading || totalApps === 0}>
            <Download className="mr-1 h-3.5 w-3.5" /> CSV
          </Button>
          <Button size="sm" variant="outline" onClick={exportPdf} disabled={loading || totalApps === 0}>
            <FileText className="mr-1 h-3.5 w-3.5" /> PDF
          </Button>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <CalendarRange className="h-3.5 w-3.5" /> Date range
          </div>
          {(["7d", "30d", "90d", "ytd", "all"] as const).map((p) => (
            <Button
              key={p}
              size="sm"
              variant={preset === p ? "default" : "outline"}
              className="h-7 px-2 text-xs"
              onClick={() => { setPreset(p); setFromDate(""); setToDate(""); }}
            >
              {p === "all" ? "All" : p === "ytd" ? "YTD" : `Last ${p}`}
            </Button>
          ))}
          <div className="flex items-center gap-1">
            <Input
              type="date"
              value={fromDate}
              max={toDate || undefined}
              onChange={(e) => { setFromDate(e.target.value); setPreset("custom"); }}
              className="h-7 w-[140px] text-xs"
            />
            <span className="text-xs text-muted-foreground">→</span>
            <Input
              type="date"
              value={toDate}
              min={fromDate || undefined}
              onChange={(e) => { setToDate(e.target.value); setPreset("custom"); }}
              className="h-7 w-[140px] text-xs"
            />
          </div>
          {preset !== "all" && (
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={clearRange}>
              <X className="mr-1 h-3 w-3" /> Clear
            </Button>
          )}
          <span className="ml-auto text-xs text-muted-foreground">
            {rangeLabel} · <span className="font-semibold text-foreground">{totalApps}</span> leads
          </span>
        </div>
      </div>

      {loading ? (
        <div className="grid place-items-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi icon={Users} label="Users" value={String(stats.users)} hint={`${stats.staff} active staff`} />
            <Kpi icon={ClipboardList} label="Leads" value={String(totalApps)} hint={`${last30} new in 30d`} />
            <Kpi icon={IndianRupee} label="Pipeline value" value={`₹${(totalValue / 100000).toFixed(1)}L`} hint={`Avg ₹${(avgValue / 100000).toFixed(1)}L`} />
            <Kpi icon={CheckCircle2} label="Conversion" value={`${conversionRate}%`} hint={`${approved} approved/disbursed`} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi icon={TrendingUp} label="Disbursed value" value={`₹${(disbursedValue / 100000).toFixed(1)}L`} hint={`${byStatus.disbursed ?? 0} loans`} />
            <Kpi icon={Building2} label="Bank offers" value={String(stats.banks)} />
            <Kpi icon={UserCog} label="Active staff" value={String(stats.staff)} />
            <Kpi icon={TrendingUp} label="KYC submissions" value={String(stats.kyc)} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="mb-3 text-sm font-semibold">Leads by status</p>
              <div className="space-y-2">
                {STATUSES.map((s) => (
                  <div key={s}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="capitalize text-muted-foreground">{s.replace("_", " ")}</span>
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

            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="mb-3 text-sm font-semibold">Recent leads</p>
              {recent.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">No leads yet.</p>
              ) : (
                <ul className="space-y-2">
                  {recent.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-xs font-semibold">{r.id.slice(0, 8)}</p>
                        <p className="text-[10px] text-muted-foreground">
                          <Clock className="mr-1 inline h-3 w-3" />
                          {new Date(r.created_at).toLocaleDateString()} · ₹{r.loan_amount.toLocaleString("en-IN")}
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
    </div>
  );
}

function Kpi({ icon: Icon, label, value, hint }: { icon: typeof Users; label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <div className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10 text-primary">
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <p className="mt-2 font-display text-2xl font-bold">{value}</p>
      {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    submitted: "bg-blue-500/10 text-blue-600",
    under_review: "bg-amber-500/10 text-amber-600",
    approved: "bg-emerald-500/10 text-emerald-600",
    rejected: "bg-red-500/10 text-red-600",
    disbursed: "bg-violet-500/10 text-violet-600",
  };
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${map[status] ?? "bg-secondary"}`}>
      {status.replace("_", " ")}
    </span>
  );
}
