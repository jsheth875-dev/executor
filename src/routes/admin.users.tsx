import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-store";
import { deleteUserDataAsAdmin } from "@/lib/delete-user-data.functions";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Download, Eye, FileText, Loader2, Trash2 } from "lucide-react";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { toast } from "sonner";

type Kyc = {
  pan: string | null;
  aadhaar: string | null;
  monthly_income: number | null;
  employment_type: string | null;
  bank_name?: string | null;
  property_type?: string | null;
  property_city: string | null;
  property_value: number | null;
  down_payment?: number | null;
  pan_card_path?: string | null;
  aadhaar_card_path?: string | null;
  salary_slip_path?: string | null;
  bank_statement_path?: string | null;
  cibil_report_path?: string | null;
  completed_at: string | null;
};

type Row = {
  id: string;
  email: string | null;
  full_name: string | null;
  created_at: string;
  kyc_submissions: Kyc[];
};

export const Route = createFileRoute("/admin/users")({
  component: AdminUsers,
});

async function buildDocPdf(title: string, lines: string[]): Promise<Blob> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595, 842]);
  page.drawText(title, { x: 50, y: 780, size: 22, font: bold, color: rgb(0.1, 0.1, 0.2) });
  page.drawLine({ start: { x: 50, y: 760 }, end: { x: 545, y: 760 }, thickness: 1, color: rgb(0.85, 0.85, 0.9) });
  lines.forEach((l, i) => {
    page.drawText(l, { x: 50, y: 730 - i * 20, size: 12, font, color: rgb(0.2, 0.2, 0.25) });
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

function isStoragePath(value: unknown) {
  const path = String(value ?? "").trim();
  if (!path || path.startsWith("local:")) return null;
  if (/^https?:\/\//i.test(path)) return null;
  return path;
}

function kycStoragePaths(row: Row) {
  const k = row.kyc_submissions?.[0];
  return Array.from(new Set([
    isStoragePath(k?.pan_card_path),
    isStoragePath(k?.aadhaar_card_path),
    isStoragePath(k?.salary_slip_path),
    isStoragePath(k?.bank_statement_path),
    isStoragePath(k?.cibil_report_path),
  ].filter(Boolean) as string[]));
}

function AdminUsers() {
  const { user } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Row | null>(null);
  const [docPreview, setDocPreview] = useState<{ title: string; url: string } | null>(null);

  useEffect(() => {
    (async () => {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, email, full_name, created_at")
        .order("created_at", { ascending: false });
      const { data: kycs } = await supabase.from("kyc_submissions").select("*");
      const kycMap = new Map((kycs ?? []).map((k) => [k.user_id, k]));
      setRows(((profiles ?? []) as unknown as Row[]).map((p) => ({
        ...p,
        kyc_submissions: kycMap.get(p.id) ? [kycMap.get(p.id) as Kyc] : [],
      })));
      setLoading(false);
    })();
  }, []);

  const documents = useMemo(() => {
    if (!viewing) return [];
    const k = viewing.kyc_submissions?.[0];
    return [
      { id: "pan", name: "PAN Card", value: k?.pan ?? null, fileName: k?.pan ? `PAN_${k.pan}.pdf` : null },
      { id: "aadhaar", name: "Aadhaar Card", value: k?.aadhaar ?? null, fileName: k?.aadhaar ? `Aadhaar_${k.aadhaar.slice(-4)}.pdf` : null },
      { id: "salary", name: "Salary Slip", value: k?.salary_slip_path ?? null, fileName: k?.salary_slip_path ?? null },
      { id: "bank", name: "Bank Statement", value: k?.bank_statement_path ?? null, fileName: k?.bank_statement_path ?? null },
    ];
  }, [viewing]);

  async function viewDoc(name: string, body: string[]) {
    const blob = await buildDocPdf(name, body);
    if (docPreview?.url) URL.revokeObjectURL(docPreview.url);
    setDocPreview({ title: name, url: URL.createObjectURL(blob) });
  }

  async function downloadDoc(name: string, body: string[], fileName: string) {
    const blob = await buildDocPdf(name, body);
    downloadBlob(blob, fileName);
    toast.success("Download started");
  }

  async function downloadFullReport(r: Row) {
    const k = r.kyc_submissions?.[0];
    const lines = [
      `Name: ${r.full_name ?? "—"}`,
      `Email: ${r.email ?? "—"}`,
      `User ID: ${r.id}`,
      `Joined: ${new Date(r.created_at).toLocaleString()}`,
      "",
      "— KYC —",
      `PAN: ${k?.pan ?? "—"}`,
      `Aadhaar: ${k?.aadhaar ?? "—"}`,
      `Employment: ${k?.employment_type ?? "—"}`,
      `Monthly income: ${k?.monthly_income ? `INR ${k.monthly_income.toLocaleString("en-IN")}` : "—"}`,
      `Bank: ${k?.bank_name ?? "—"}`,
      "",
      "— Property —",
      `Type: ${k?.property_type ?? "—"}`,
      `City: ${k?.property_city ?? "—"}`,
      `Value: ${k?.property_value ? `INR ${k.property_value.toLocaleString("en-IN")}` : "—"}`,
      `Down payment: ${k?.down_payment ? `INR ${k.down_payment.toLocaleString("en-IN")}` : "—"}`,
      "",
      `KYC status: ${k?.completed_at ? "Verified" : "Pending"}`,
    ];
    const blob = await buildDocPdf(`KYC Report — ${r.full_name ?? r.email ?? "User"}`, lines);
    downloadBlob(blob, `kyc_${(r.full_name || r.email || r.id).replace(/\s+/g, "_")}.pdf`);
    toast.success("Report downloaded");
  }

  async function deleteUserRow(r: Row) {
    const customer = r.full_name ?? r.email ?? "this user";
    if (r.id === user?.id) {
      toast.error("You cannot delete your own admin account here.");
      return;
    }
    const ok = confirm(
      `Delete ${customer} completely?\n\nThis will remove profile, KYC, uploaded documents, CIBIL reports, active loans and loan applications. This cannot be undone.`,
    );
    if (!ok) return;

    setDeletingId(r.id);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      let storageCount = 0;
      try {
        const result = await deleteUserDataAsAdmin({
          data: {
            userId: r.id,
            confirm: "DELETE",
          },
          headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : undefined,
        });
        storageCount = Number((result as any)?.storageFilesDeleted ?? 0);
      } catch (serverError: any) {
        if (!/Admin deletion is not configured|SUPABASE_SERVICE_ROLE_KEY|Missing Supabase environment/i.test(serverError?.message ?? "")) {
          throw serverError;
        }
        storageCount = await deleteUserDataWithAdminPolicies(r);
      }
      setRows((prev) => prev.filter((row) => row.id !== r.id));
      if (viewing?.id === r.id) {
        setViewing(null);
        if (docPreview?.url) URL.revokeObjectURL(docPreview.url);
        setDocPreview(null);
      }
      toast.success(`User data deleted${storageCount ? `, including ${storageCount} document file${storageCount === 1 ? "" : "s"}` : ""}.`);
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message ?? "Could not delete user data.");
    } finally {
      setDeletingId(null);
    }
  }

  async function deleteUserDataWithAdminPolicies(r: Row) {
    const storagePaths = kycStoragePaths(r);
    let storageDeleted = 0;

    const fail = (label: string, error: unknown) => {
      const message = String((error as { message?: string })?.message ?? error ?? "Unknown error");
      throw new Error(`${label} failed. Apply the admin delete data policies, then try again. ${message}`);
    };

    if (storagePaths.length) {
      const storageRes = await supabase.storage.from("kyc-docs").remove(storagePaths);
      if (!storageRes.error) storageDeleted = storagePaths.length;
    }

    const rpcRes = await (supabase.rpc as any)("admin_delete_user_data", { _user_id: r.id });
    if (!rpcRes.error) {
      const deletedProfileCount = Number(rpcRes.data?.[0]?.deleted_profiles ?? 0);
      if (deletedProfileCount !== 1) {
        throw new Error("Profile was not deleted. Apply the latest admin delete migration, then try again.");
      }
      return storageDeleted || Number(rpcRes.data?.[0]?.deleted_storage_objects ?? 0);
    }

    if (!/admin_delete_user_data|function.*does not exist|schema cache|Could not find/i.test(rpcRes.error.message ?? "")) {
      fail("Admin delete function", rpcRes.error);
    }

    const appsRes = await supabase.from("loan_applications").delete({ count: "exact" }).eq("user_id", r.id);
    if (appsRes.error) fail("Loan applications delete", appsRes.error);

    const loansRes = await supabase.from("my_loans").delete({ count: "exact" }).eq("user_id", r.id);
    if (loansRes.error) fail("CIBIL/active loans delete", loansRes.error);

    const kycRes = await supabase.from("kyc_submissions").delete({ count: "exact" }).eq("user_id", r.id);
    if (kycRes.error) fail("KYC delete", kycRes.error);

    const rolesRes = await supabase.from("user_roles").delete({ count: "exact" }).eq("user_id", r.id);
    if (rolesRes.error) fail("User roles delete", rolesRes.error);

    const staffRes = await supabase.from("staff").update({ user_id: null } as never).eq("user_id", r.id);
    if (staffRes.error) fail("Staff unlink", staffRes.error);

    const profileRes = await supabase.from("profiles").delete({ count: "exact" }).select("id").eq("id", r.id);
    if (profileRes.error) fail("Profile delete", profileRes.error);
    const deletedProfiles = Array.isArray(profileRes.data) ? profileRes.data.length : Number(profileRes.count ?? 0);
    if (deletedProfiles !== 1) {
      throw new Error("Profile was not deleted. Apply the latest admin delete policy/RPC migration, then try again.");
    }

    const verifyRes = await supabase.from("profiles").select("id").eq("id", r.id).maybeSingle();
    if (!verifyRes.error && verifyRes.data?.id) {
      throw new Error("Delete did not persist in the database. Apply the latest admin delete policy/RPC migration, then try again.");
    }

    return storageDeleted;
  }

  function docBody(docId: string, r: Row): string[] {
    const k = r.kyc_submissions?.[0];
    const owner = `Owner: ${r.full_name ?? r.email ?? "—"}`;
    switch (docId) {
      case "pan":
        return [owner, `PAN: ${k?.pan ?? "—"}`, "", "(Verified document preview)"];
      case "aadhaar":
        return [owner, `Aadhaar: ${k?.aadhaar ?? "—"}`, "", "(Verified document preview)"];
      case "salary":
        return [owner, `File: ${k?.salary_slip_path ?? "—"}`, `Income: INR ${k?.monthly_income?.toLocaleString("en-IN") ?? "—"}`, "", "(Salary slip preview)"];
      case "bank":
        return [owner, `File: ${k?.bank_statement_path ?? "—"}`, `Bank: ${k?.bank_name ?? "—"}`, "", "(Bank statement preview)"];
      default:
        return [owner];
    }
  }

  function downloadAllCsv() {
    const headers = [
      "Full Name","Email","User ID","Joined","PAN","Aadhaar","Employment","Monthly Income",
      "Bank","Property Type","Property City","Property Value","Down Payment",
      "Salary Slip","Bank Statement","KYC Status","KYC Completed At",
    ];
    const esc = (v: unknown) => {
      const s = v == null ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [headers.join(",")];
    rows.forEach((r) => {
      const k = r.kyc_submissions?.[0];
      lines.push([
        r.full_name, r.email, r.id, new Date(r.created_at).toISOString(),
        k?.pan, k?.aadhaar, k?.employment_type, k?.monthly_income,
        k?.bank_name, k?.property_type, k?.property_city, k?.property_value, k?.down_payment,
        k?.salary_slip_path, k?.bank_statement_path,
        k?.completed_at ? "Verified" : "Pending", k?.completed_at,
      ].map(esc).join(","));
    });
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    downloadBlob(blob, `users_kyc_${new Date().toISOString().slice(0, 10)}.csv`);
    toast.success("CSV downloaded");
  }

  async function downloadAllPdf() {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const drawUser = (r: Row) => {
      const k = r.kyc_submissions?.[0];
      const page = pdf.addPage([595, 842]);
      page.drawText(r.full_name ?? r.email ?? "User", { x: 50, y: 790, size: 18, font: bold, color: rgb(0.1, 0.1, 0.2) });
      page.drawText(r.email ?? "", { x: 50, y: 770, size: 10, font, color: rgb(0.4, 0.4, 0.45) });
      page.drawLine({ start: { x: 50, y: 760 }, end: { x: 545, y: 760 }, thickness: 1, color: rgb(0.85, 0.85, 0.9) });
      const lines = [
        `User ID: ${r.id}`,
        `Joined: ${new Date(r.created_at).toLocaleString()}`,
        "",
        "KYC",
        `  PAN: ${k?.pan ?? "—"}`,
        `  Aadhaar: ${k?.aadhaar ?? "—"}`,
        `  Employment: ${k?.employment_type ?? "—"}`,
        `  Monthly income: ${k?.monthly_income ? `INR ${k.monthly_income.toLocaleString("en-IN")}` : "—"}`,
        `  Bank: ${k?.bank_name ?? "—"}`,
        "",
        "Property",
        `  Type: ${k?.property_type ?? "—"}`,
        `  City: ${k?.property_city ?? "—"}`,
        `  Value: ${k?.property_value ? `INR ${k.property_value.toLocaleString("en-IN")}` : "—"}`,
        `  Down payment: ${k?.down_payment ? `INR ${k.down_payment.toLocaleString("en-IN")}` : "—"}`,
        "",
        "Documents",
        `  Salary slip: ${k?.salary_slip_path ?? "—"}`,
        `  Bank statement: ${k?.bank_statement_path ?? "—"}`,
        "",
        `Status: ${k?.completed_at ? "Verified" : "Pending"}`,
      ];
      lines.forEach((l, i) => page.drawText(l, { x: 50, y: 735 - i * 18, size: 11, font, color: rgb(0.2, 0.2, 0.25) }));
      page.drawText("LoanMatch AI — Admin Export", { x: 50, y: 30, size: 9, font, color: rgb(0.5, 0.5, 0.55) });
    };
    if (rows.length === 0) {
      const page = pdf.addPage([595, 842]);
      page.drawText("No users", { x: 50, y: 790, size: 18, font: bold });
    } else rows.forEach(drawUser);
    const bytes = await pdf.save();
    downloadBlob(new Blob([bytes as BlobPart], { type: "application/pdf" }), `users_kyc_${new Date().toISOString().slice(0, 10)}.pdf`);
    toast.success("PDF downloaded");
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">Users & KYC</h1>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={loading || rows.length === 0} onClick={downloadAllCsv}>
            <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
          </Button>
          <Button size="sm" disabled={loading || rows.length === 0} onClick={downloadAllPdf}>
            <Download className="mr-1.5 h-3.5 w-3.5" /> Export PDF
          </Button>
        </div>
      </div>
      <div className="overflow-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wider text-muted-foreground">
            <tr className="border-b border-border">
              <th className="px-4 py-3">User</th>
              <th>PAN</th>
              <th>Aadhaar</th>
              <th>Income</th>
              <th>Property</th>
              <th>KYC</th>
              <th className="px-4">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="px-4 py-6 text-muted-foreground" colSpan={7}>Loading…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td className="px-4 py-6 text-muted-foreground" colSpan={7}>No users yet.</td></tr>
            ) : rows.map((r) => {
              const kyc = r.kyc_submissions?.[0];
              return (
                <tr key={r.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-3">
                    <p className="font-semibold">{r.full_name ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">{r.email}</p>
                  </td>
                  <td className="font-mono text-xs">{kyc?.pan ?? "—"}</td>
                  <td className="font-mono text-xs">{kyc?.aadhaar ? `••••${kyc.aadhaar.slice(-4)}` : "—"}</td>
                  <td>{kyc?.monthly_income ? `₹${kyc.monthly_income.toLocaleString("en-IN")}` : "—"}</td>
                  <td className="text-xs">
                    {kyc?.property_city ?? "—"}
                    {kyc?.property_value ? ` · ₹${kyc.property_value.toLocaleString("en-IN")}` : ""}
                  </td>
                  <td>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${kyc?.completed_at ? "bg-emerald-500/10 text-emerald-600" : "bg-secondary text-muted-foreground"}`}>
                      {kyc?.completed_at ? "Verified" : "Pending"}
                    </span>
                  </td>
                  <td className="px-4">
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="outline" onClick={() => setViewing(r)}>
                        <Eye className="mr-1 h-3.5 w-3.5" /> View
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => downloadFullReport(r)}>
                        <Download className="mr-1 h-3.5 w-3.5" /> PDF
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={deletingId === r.id || r.id === user?.id}
                        onClick={() => deleteUserRow(r)}
                        className="border-destructive/30 text-destructive hover:bg-destructive/10"
                        title={r.id === user?.id ? "You cannot delete your own admin account here" : "Delete user data"}
                      >
                        {deletingId === r.id ? (
                          <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="mr-1 h-3.5 w-3.5" />
                        )}
                        Delete
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* User detail dialog with documents */}
      <Dialog open={!!viewing} onOpenChange={(o) => { if (!o) { setViewing(null); if (docPreview?.url) URL.revokeObjectURL(docPreview.url); setDocPreview(null); } }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{viewing?.full_name ?? viewing?.email ?? "User"}</DialogTitle>
            <DialogDescription>{viewing?.email}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Documents</p>
            <div className="space-y-2">
              {documents.map((d) => (
                <div key={d.id} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
                  <span className="grid h-9 w-9 place-items-center rounded-lg bg-primary/10 text-primary">
                    <FileText className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{d.name}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {d.fileName ?? "Not provided"}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!d.value}
                    onClick={() => viewing && viewDoc(d.name, docBody(d.id, viewing))}
                  >
                    <Eye className="mr-1 h-3.5 w-3.5" /> View
                  </Button>
                  <Button
                    size="sm"
                    disabled={!d.value}
                    onClick={() => viewing && downloadDoc(d.name, docBody(d.id, viewing), d.fileName ?? `${d.name}.pdf`)}
                  >
                    <Download className="mr-1 h-3.5 w-3.5" /> Download
                  </Button>
                </div>
              ))}
            </div>

            {docPreview && (
              <div className="mt-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{docPreview.title}</p>
                <iframe src={docPreview.url} title={docPreview.title} className="h-[55vh] w-full rounded-xl border border-border" />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setViewing(null); if (docPreview?.url) URL.revokeObjectURL(docPreview.url); setDocPreview(null); }}>Close</Button>
            {viewing && (
              <Button onClick={() => downloadFullReport(viewing)}>
                <Download className="mr-2 h-4 w-4" /> Full report
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
