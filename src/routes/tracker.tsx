import { createFileRoute, Link } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { MobileShell } from "@/components/MobileShell";
const PdfThumbnails = lazy(() =>
  import("@/components/PdfThumbnails").then((m) => ({ default: m.PdfThumbnails })),
);
import { formatINR } from "@/lib/loan-data";
import { BankLogo } from "@/components/BankLogo";
import { useBanks } from "@/lib/use-banks";
import { useAuth } from "@/lib/auth-store";
import { useKyc, type KycData } from "@/lib/onboarding-store";
import { supabase } from "@/integrations/supabase/client";
import { readLocalApplication } from "@/lib/local-application-store";
import { Check, Clock, Download, FileText, Hourglass, Eye, Upload, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { isSupabaseUuid } from "@/lib/user-id";

export const Route = createFileRoute("/tracker")({
  head: () => ({ meta: [{ title: "Application Tracker — LoanMatch AI" }] }),
  component: TrackerPage,
});

type DocStatus = "verified" | "missing";
type DocSlot = {
  id: keyof Pick<KycData, "panCardPath" | "aadhaarCardPath" | "salarySlipName" | "bankStatementName" | "cibilReportPath">;
  name: string;
};

const SLOTS: DocSlot[] = [
  { id: "panCardPath", name: "PAN Card" },
  { id: "aadhaarCardPath", name: "Aadhaar Card" },
  { id: "salarySlipName", name: "Salary Slip" },
  { id: "bankStatementName", name: "Bank Statement" },
  { id: "cibilReportPath", name: "CIBIL Report" },
];

type Application = {
  id: string;
  application_number: string | null;
  lead_number?: string | null;
  lead_created_at?: string | null;
  bank_id: string | null;
  loan_amount: number;
  status: string;
  created_at: string;
};

const STEPS = [
  { key: "submitted", label: "Submitted", desc: "Application received" },
  { key: "review", label: "Under Review", desc: "Credit & docs verification" },
  { key: "approved", label: "Approved", desc: "Sanction letter generated" },
  { key: "disbursed", label: "Disbursed", desc: "Amount credited" },
] as const;

function statusToIndex(s: string): number {
  const map: Record<string, number> = {
    submitted: 0,
    in_review: 1,
    under_review: 1,
    approved: 2,
    disbursed: 3,
    rejected: 1,
  };
  return map[s] ?? 0;
}

function TrackerPage() {
  const { user } = useAuth();
  const { banks } = useBanks();
  const { data: kyc, update: updateKyc, loaded } = useKyc(user?.id);
  const [app, setApp] = useState<Application | null>(null);
  const [appLoaded, setAppLoaded] = useState(false);
  const [viewing, setViewing] = useState<{ slot: DocSlot; path: string } | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewKind, setPreviewKind] = useState<"pdf" | "image" | "none">("none");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [uploadTarget, setUploadTarget] = useState<DocSlot | null>(null);
  const [deleting, setDeleting] = useState<DocSlot | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  // Load latest application for THIS user only
  useEffect(() => {
    let active = true;
    setAppLoaded(false);
    setApp(null);
    if (!user?.id) {
      setAppLoaded(true);
      return () => {
        active = false;
      };
    }
    const localApp = readLocalApplication(user.id) as Application | null;
    if (!isSupabaseUuid(user.id)) {
      setApp(localApp);
      setAppLoaded(true);
      return () => {
        active = false;
      };
    }
    (async () => {
      try {
        const { data } = await supabase
          .from("loan_applications")
          .select("id, application_number, lead_number, lead_created_at, bank_id, loan_amount, status, created_at")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!active) return;
        setApp((data as Application | null) ?? localApp);
      } catch (error) {
        console.warn("[Tracker] Remote application lookup failed; using local application.", error);
        if (!active) return;
        setApp(localApp);
      } finally {
        if (active) setAppLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [user?.id]);

  const bank = useMemo(
    () => (app?.bank_id ? banks.find((b) => b.id === app.bank_id || b.dbId === app.bank_id) : undefined),
    [app?.bank_id, banks],
  );

  const docs = useMemo(
    () =>
      SLOTS.map((slot) => {
        const path = (kyc[slot.id] as string | undefined) || "";
        const ownsPath = !!path && !!user?.id && path.startsWith(`${user.id}/`);
        return {
          slot,
          path: ownsPath ? path : "",
          status: (ownsPath ? "verified" : "missing") as DocStatus,
        };
      }),
    [kyc, user?.id],
  );

  // Load preview via signed URL (RLS-enforced)
  useEffect(() => {
    setCurrentPage(1);
    setPreviewUrl((u) => {
      if (u && previewKind === "pdf") URL.revokeObjectURL(u);
      return null;
    });
    setPreviewKind("none");
    if (!viewing) return;
    let cancelled = false;
    setPreviewLoading(true);
    (async () => {
      try {
        const { data, error } = await supabase.storage
          .from("kyc-docs")
          .createSignedUrl(viewing.path, 60 * 5);
        if (cancelled) return;
        setPreviewLoading(false);
        if (error || !data?.signedUrl) {
          toast.error("Could not load document");
          setViewing(null);
          return;
        }
        const ext = viewing.path.split(".").pop()?.toLowerCase() || "";
        const isImage = ["jpg", "jpeg", "png", "webp", "gif"].includes(ext);
        setPreviewKind(isImage ? "image" : "pdf");
        setPreviewUrl(data.signedUrl);
      } catch (error) {
        console.warn("[Tracker] Document preview failed.", error);
        if (cancelled) return;
        setPreviewLoading(false);
        toast.error("Could not load document");
        setViewing(null);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewing?.path]);

  const startUpload = (slot: DocSlot) => {
    setUploadTarget(slot);
    uploadRef.current?.click();
  };

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !uploadTarget || !user?.id) return;
    const slot = uploadTarget;
    setUploadTarget(null);
    const ext = (file.name.split(".").pop() || "pdf").toLowerCase();
    const path = `${user.id}/${slot.id}-${Date.now()}.${ext}`;
    const { error } = await supabase.storage
      .from("kyc-docs")
      .upload(path, file, { upsert: true, contentType: file.type });
    if (error) {
      toast.error("Upload failed");
      return;
    }
    updateKyc({ [slot.id]: path } as Partial<KycData>);
    if (isSupabaseUuid(user.id)) {
      await supabase
        .from("kyc_submissions")
        .upsert({ user_id: user.id, [mapSlotToColumn(slot.id)]: path } as never, { onConflict: "user_id" });
    }
    toast.success("Document uploaded");
  };

  const downloadDoc = async (slot: DocSlot, path: string) => {
    const { data, error } = await supabase.storage
      .from("kyc-docs")
      .createSignedUrl(path, 60, { download: true });
    if (error || !data?.signedUrl) {
      toast.error("Download failed");
      return;
    }
    const a = document.createElement("a");
    a.href = data.signedUrl;
    a.download = `${slot.name.replace(/\s+/g, "_")}.${path.split(".").pop() || "pdf"}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const confirmDelete = async () => {
    if (!deleting || !user?.id) return;
    const slot = deleting;
    const path = (kyc[slot.id] as string | undefined) || "";
    setDeleting(null);
    if (path && path.startsWith(`${user.id}/`)) {
      await supabase.storage.from("kyc-docs").remove([path]);
    }
    updateKyc({ [slot.id]: undefined } as Partial<KycData>);
    if (isSupabaseUuid(user.id)) {
      await supabase
        .from("kyc_submissions")
        .upsert({ user_id: user.id, [mapSlotToColumn(slot.id)]: null } as never, { onConflict: "user_id" });
    }
    toast.success("Document removed");
  };

  const verifiedCount = docs.filter((d) => d.status === "verified").length;
  const currentIdx = app ? statusToIndex(app.status) : 0;

  return (
    <MobileShell>
      <header className="px-5 pt-10 pb-4">
        <p className="text-xs uppercase tracking-widest text-muted-foreground">Application</p>
        <h1 className="font-display text-2xl font-bold">Track your loan</h1>
      </header>

      {!appLoaded || !loaded ? (
        <div className="px-5 py-10 text-center text-sm text-muted-foreground">Loading…</div>
      ) : !app ? (
        <section className="bg-card shadow-card mx-5 rounded-3xl border border-border p-6 text-center">
          <FileText className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <p className="font-display text-base font-bold">No application yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Pick a bank and apply to start tracking your loan here.
          </p>
          <Link
            to="/compare"
            className="bg-gradient-primary mt-4 inline-flex items-center justify-center rounded-xl px-4 py-2 text-xs font-bold text-primary-foreground shadow-soft"
          >
            Compare banks
          </Link>
        </section>
      ) : (
        <>
          <section className="bg-card shadow-card mx-5 flex items-center gap-4 rounded-3xl border border-border p-5">
            {bank ? <BankLogo bank={bank} size={52} /> : <div className="h-[52px] w-[52px] rounded-2xl bg-secondary" />}
            <div className="flex-1 min-w-0">
              <p className="font-display font-bold truncate">
                {bank ? `${bank.shortName} Home Loan` : "Eligibility application"}
              </p>
              <p className="text-xs text-muted-foreground truncate">
                Application no: {app.application_number ?? app.id.slice(0, 8)}
              </p>
              <p className="text-xs text-muted-foreground truncate">
                Lead no: {app.lead_number ?? "Not created yet"}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Amount</p>
              <p className="font-display text-sm font-bold">{formatINR(Number(app.loan_amount) || 0)}</p>
            </div>
          </section>

          {!app.lead_number && (
            <section className="mx-5 mt-3 rounded-2xl border border-dashed border-primary/30 bg-primary/5 p-4">
              <p className="text-sm font-semibold text-primary">Lead not created yet</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Your application number is ready. Select a bank and tap Apply now to create the lead number.
              </p>
              <Link
                to="/compare"
                className="bg-gradient-primary mt-3 inline-flex items-center justify-center rounded-xl px-4 py-2 text-xs font-bold text-primary-foreground shadow-soft"
              >
                Compare banks
              </Link>
            </section>
          )}

          <section className="mt-6 px-5">
            <div className="bg-card shadow-card rounded-3xl border border-border p-5">
              <ol className="relative space-y-6">
                {STEPS.map((s, i) => {
                  const done = i < currentIdx;
                  const active = i === currentIdx;
                  return (
                    <li key={s.key} className="relative flex gap-4">
                      {i < STEPS.length - 1 && (
                        <span className={`absolute left-[18px] top-9 h-full w-0.5 ${done ? "bg-success" : "bg-border"}`} />
                      )}
                      <div
                        className={`grid h-9 w-9 flex-shrink-0 place-items-center rounded-full ${
                          done
                            ? "bg-success text-success-foreground"
                            : active
                              ? "bg-gradient-primary text-primary-foreground shadow-soft"
                              : "bg-secondary text-muted-foreground"
                        }`}
                      >
                        {done ? <Check className="h-4 w-4" /> : active ? <Hourglass className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
                      </div>
                      <div className="pb-2">
                        <p className="font-display text-sm font-bold">{s.label}</p>
                        <p className="text-xs text-muted-foreground">{s.desc}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          </section>
        </>
      )}

      <section className="mt-6 px-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg font-bold">Your documents</h2>
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {verifiedCount}/{docs.length} uploaded
          </span>
        </div>
        <input ref={uploadRef} type="file" hidden onChange={onPickFile} accept="image/*,.pdf" />
        <div className="space-y-2">
          {docs.map(({ slot, path, status }) => {
            const isMissing = status === "missing";
            const tone = isMissing ? "bg-warning/15 text-warning" : "bg-success/15 text-success";
            return (
              <div key={slot.id} className="bg-card rounded-2xl border border-border px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className={`grid h-8 w-8 place-items-center rounded-xl ${tone}`}>
                    {isMissing ? <FileText className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{slot.name}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {isMissing ? "Not uploaded" : "Uploaded"}
                    </p>
                  </div>
                  <span className={`text-[10px] uppercase tracking-wider ${isMissing ? "text-warning" : "text-success"}`}>
                    {status}
                  </span>
                </div>

                <div className="mt-3 flex items-center gap-2">
                  {isMissing ? (
                    <button
                      onClick={() => startUpload(slot)}
                      className="bg-gradient-primary inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-primary-foreground shadow-soft"
                    >
                      <Upload className="h-3.5 w-3.5" /> Upload
                    </button>
                  ) : (
                    <>
                      <button
                        onClick={() => setViewing({ slot, path })}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-border bg-secondary/50 px-3 py-2 text-xs font-semibold text-foreground hover:bg-secondary"
                      >
                        <Eye className="h-3.5 w-3.5" /> View
                      </button>
                      <button
                        onClick={() => startUpload(slot)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-border bg-secondary/50 px-3 py-2 text-xs font-semibold text-foreground hover:bg-secondary"
                      >
                        <Upload className="h-3.5 w-3.5" /> Replace
                      </button>
                      <button
                        onClick={() => setDeleting(slot)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive hover:bg-destructive/20"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{viewing?.slot.name}</DialogTitle>
            <DialogDescription>Your uploaded document</DialogDescription>
          </DialogHeader>
          <div className="flex h-[70vh] overflow-hidden rounded-2xl border border-border bg-secondary/40">
            {previewLoading || !previewUrl ? (
              <div className="grid h-full w-full place-items-center">
                <FileText className="h-10 w-10 animate-pulse text-muted-foreground" />
              </div>
            ) : previewKind === "image" ? (
              <div className="grid h-full w-full place-items-center overflow-auto">
                <img src={previewUrl} alt={viewing?.slot.name} className="max-h-full max-w-full object-contain" />
              </div>
            ) : (
              <>
                <aside className="hidden w-[160px] flex-shrink-0 border-r border-border sm:block">
                  <Suspense fallback={null}>
                    <PdfThumbnails url={previewUrl} currentPage={currentPage} onSelect={setCurrentPage} />
                  </Suspense>
                </aside>
                <iframe
                  key={`${previewUrl}#page=${currentPage}`}
                  src={`${previewUrl}#page=${currentPage}`}
                  title={viewing?.slot.name}
                  className="h-full w-full flex-1"
                />
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewing(null)}>Close</Button>
            <Button onClick={() => viewing && downloadDoc(viewing.slot, viewing.path)}>
              <Download className="mr-2 h-4 w-4" /> Download
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete document?</DialogTitle>
            <DialogDescription>
              This removes "{deleting?.name}" from your KYC. You can re-upload it any time.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="destructive" onClick={confirmDelete}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </MobileShell>
  );
}

function mapSlotToColumn(slot: DocSlot["id"]): string {
  switch (slot) {
    case "panCardPath":
      return "pan_card_path";
    case "aadhaarCardPath":
      return "aadhaar_card_path";
    case "salarySlipName":
      return "salary_slip_path";
    case "bankStatementName":
      return "bank_statement_path";
    case "cibilReportPath":
      return "cibil_report_path";
  }
}
