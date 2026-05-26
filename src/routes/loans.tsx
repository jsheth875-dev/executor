import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { MobileShell } from "@/components/MobileShell";
import { BankLogo } from "@/components/BankLogo";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-store";
import { useBanks } from "@/lib/use-banks";
import { calcEMI, formatINR } from "@/lib/loan-data";
import { scanKycDocument } from "@/lib/scan-kyc.functions";
import { isSupabaseUuid } from "@/lib/user-id";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  FileUp,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  TrendingDown,
  Upload,
  Wallet,
} from "lucide-react";

export const Route = createFileRoute("/loans")({
  head: () => ({
    meta: [
      { title: "My Loans — CIBIL Loan Analyzer" },
      {
        name: "description",
        content:
          "Scan your CIBIL report, see all active loans, and discover home loan balance transfer savings.",
      },
    ],
  }),
  component: LoansPage,
});

type MyLoan = {
  id: string;
  loan_type: string;
  bank_name: string;
  outstanding_amount: number;
  roi: number | null;
  emi: number | null;
  tenure_years?: number | null;
  status: string;
  source: string;
  raw: any;
};

function maskAcct(s?: string) {
  if (!s) return "";
  const t = String(s).replace(/\s+/g, "");
  if (t.length <= 4) return t;
  return "•••• " + t.slice(-4);
}

function isHomeLoan(t: string) {
  return /home|housing/i.test(t || "");
}

function getFileKind(file: File) {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  if (type.startsWith("image/") || /\.(png|jpe?g)$/i.test(name)) return "image";
  if (type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  return "unsupported";
}

function isRateLimitError(message: unknown) {
  return /rate.?limit|too many requests|\b429\b/i.test(String(message ?? ""));
}

function unwrapScanData(value: unknown) {
  return ((value as any)?.data ?? value ?? {}) as any;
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
    if (!ctx) throw new Error("Could not prepare report image.");
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", 0.84);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loanFromScan(raw: any, index: number): MyLoan | null {
  const outstanding = Number(raw?.current_outstanding ?? raw?.outstanding_amount ?? raw?.current_balance ?? 0);
  const bankName = String(raw?.bank_name ?? raw?.bank ?? raw?.lender ?? "").trim();
  if (!bankName || !(outstanding > 0)) return null;
  return {
    id: `local-cibil-${Date.now()}-${index}`,
    loan_type: String(raw?.loan_type ?? raw?.account_type ?? "Loan"),
    bank_name: bankName,
    outstanding_amount: outstanding,
    roi: raw?.roi == null ? null : Number(raw.roi),
    emi: raw?.emi_amount == null ? raw?.emi ?? null : Number(raw.emi_amount),
    tenure_years: raw?.tenure_months ? Math.round(Number(raw.tenure_months) / 12) : null,
    status: String(raw?.account_status ?? raw?.status ?? "active"),
    source: "cibil_ocr",
    raw: { original: raw },
  };
}

function LoansPage() {
  const { user } = useAuth();
  const { banks } = useBanks();
  const [loans, setLoans] = useState<MyLoan[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState("");
  const [scanMessage, setScanMessage] = useState<{ type: "info" | "error" | "success"; text: string } | null>(null);
  const [editing, setEditing] = useState<MyLoan | null>(null);
  const [creating, setCreating] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  async function refresh() {
    if (!user || !isSupabaseUuid(user.id)) {
      setLoans([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase
      .from("my_loans")
      .select("*")
      .eq("user_id", user.id)
      .eq("status", "active")
      .order("outstanding_amount", { ascending: false });
    if (!error && data) setLoans(data as unknown as MyLoan[]);
    setLoading(false);
  }
  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  async function handleFile(file: File) {
    if (!file) return;
    const fileKind = getFileKind(file);
    if (fileKind === "unsupported") {
      setScanMessage({ type: "error", text: "Please upload a PDF, JPG, JPEG or PNG CIBIL report." });
      toast.error("Please upload a PDF, JPG, JPEG or PNG CIBIL report.");
      return;
    }
    if (!user) {
      setScanMessage({ type: "error", text: "Please sign in before scanning your CIBIL report." });
      toast.error("Please sign in to scan your CIBIL report.");
      return;
    }
    setScanMessage({ type: "info", text: `Picked ${file.name}. Starting scan…` });
    setScanning(true);
    setProgress(8);
    setProgressLabel("Uploading…");
    try {
      try {
        const ext = (file.name.split(".").pop() || "pdf").toLowerCase();
        const path = `${user.id}/cibil-${Date.now()}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from("kyc-docs")
          .upload(path, file, { upsert: true, contentType: file.type });
        if (upErr) console.warn("CIBIL archive upload failed (non-blocking):", upErr.message);
      } catch (archiveErr) {
        console.warn("CIBIL archive skipped:", archiveErr);
      }

      setProgress(25);
      setProgressLabel("Reading pages…");

      let pageImages: string[] = [];
      let textContent = "";
      let fileBase64: string | null = null;
      const mimeType = file.type || (fileKind === "pdf" ? "application/pdf" : "image/jpeg");

      if (fileKind === "image") {
        fileBase64 = await imageFileToScanDataUrl(file);
        pageImages = [fileBase64];
      } else {
        const pdfjs: any = await import("pdfjs-dist");
        const PdfWorker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?worker"))
          .default as any;
        if (!pdfjs.GlobalWorkerOptions.workerPort)
          pdfjs.GlobalWorkerOptions.workerPort = new PdfWorker();
        const buf = await file.arrayBuffer();
        const doc = await pdfjs.getDocument({ data: buf }).promise;
        const total = Math.min(doc.numPages, 16);
        for (let i = 1; i <= total; i++) {
          const page = await doc.getPage(i);
          try {
            const t = await page.getTextContent();
            textContent += `\n--- Page ${i} ---\n${t.items.map((x: any) => x.str).join(" ")}`;
          } catch (textErr) {
            console.warn(`PDF text layer skipped for page ${i}; scanning rendered page image instead.`, textErr);
          }
          const v = page.getViewport({ scale: 1.6 });
          const canvas = document.createElement("canvas");
          canvas.width = v.width;
          canvas.height = v.height;
          const ctx = canvas.getContext("2d")!;
          await page.render({ canvas, canvasContext: ctx, viewport: v } as never).promise;
          pageImages.push(canvas.toDataURL("image/jpeg", 0.62));
          setProgress(25 + Math.round((i / total) * 35));
          setProgressLabel(`Reading page ${i}/${total}…`);
        }
      }

      setProgress(70);
      setProgressLabel("AI scanning report…");

      let res: any = null;
      if (isSupabaseUuid(user.id)) {
        const parsed = await supabase.functions.invoke("parse-cibil", {
          body: {
            fileBase64,
            mimeType,
            fileName: file.name,
            pageImages,
            textContent,
          },
        });
        if (parsed.error) {
          let message = parsed.error.message;
          const context = (parsed.error as any).context;
          try {
            const body = typeof context?.json === "function" ? await context.json() : null;
            message = body?.error || body?.message || message;
          } catch {
            // Keep the Supabase error if the response body is not JSON.
          }
          if (isRateLimitError(message)) {
            message = `${message} Wait about 60 seconds, then upload again.`;
          }
          throw new Error(message);
        }
        res = parsed.data;
      } else {
        let extracted: any = {};
        try {
          extracted = unwrapScanData(
            await scanKycDocument({
              data: {
                imageBase64: pageImages[0] ?? fileBase64 ?? undefined,
                textContent,
                docType: "cibil",
              },
            }),
          );
        } catch (localErr: any) {
          const localMessage = localErr?.message || "Local CIBIL scanner failed.";
          if (isRateLimitError(localMessage)) {
            throw new Error(`${localMessage} Wait about 60 seconds, then upload again.`);
          }
          console.warn("Local CIBIL scanner failed; trying edge scanner.", localErr);
          const scan = await supabase.functions.invoke("scan-kyc", {
            body: {
              imageBase64: pageImages[0] ?? fileBase64,
              textContent,
              docType: "cibil",
            },
          });
          if (scan.error) throw scan.error;
          extracted = unwrapScanData(scan.data);
        }
        const localLoans = ((Array.isArray(extracted.active_loans) && extracted.active_loans.length
          ? extracted.active_loans
          : extracted.active_home_loans) ?? [])
          .map(loanFromScan)
          .filter(Boolean) as MyLoan[];
        setLoans(localLoans);
        setLoading(false);
        res = {
          inserted: localLoans.length,
          updated_existing: 0,
          message: localLoans.length ? undefined : "No active loans detected.",
        };
      }
      const r: any = res;
      setProgress(100);
      setProgressLabel("Done");

      const inserted = r?.inserted ?? 0;
      const updated = r?.updated_existing ?? 0;
      if (r?.error) {
        setScanMessage({ type: "error", text: r.error });
        toast.error(r.error);
      } else if (inserted === 0 && updated === 0) {
        setScanMessage({ type: "info", text: r?.message || "No new active loans detected." });
        toast.message(r?.message || "No new active loans detected.");
      } else {
        setScanMessage({ type: "success", text: `${inserted} new loans imported, ${updated} updated.` });
        toast.success(`${inserted} new, ${updated} updated`);
      }
      if (isSupabaseUuid(user.id)) await refresh();
    } catch (e: any) {
      console.error(e);
      setScanMessage({ type: "error", text: e?.message || "Scan failed. Please try another PDF or image." });
      toast.error(e?.message || "Scan failed");
    } finally {
      setTimeout(() => {
        setScanning(false);
        setProgress(0);
        setProgressLabel("");
      }, 600);
    }
  }

  async function deleteLoan(id: string) {
    if (id.startsWith("local-cibil-")) {
      setLoans((p) => p.filter((l) => l.id !== id));
      return;
    }
    const { error } = await supabase.from("my_loans").delete().eq("id", id);
    if (error) return toast.error(error.message);
    setLoans((p) => p.filter((l) => l.id !== id));
  }

  // Balance transfer suggestions (home loan only) — top 3 banks beating current ROI
  const homeLoan = loans.find((l) => isHomeLoan(l.loan_type) && Number(l.outstanding_amount) > 0);
  const homeBanks = banks.slice().sort((a, b) => a.roi - b.roi);
  const bestBank = homeBanks[0];

  type Suggestion = {
    bank: (typeof homeBanks)[number];
    currentEmi: number;
    newEmi: number;
    monthlySaving: number;
    lifetimeSaving: number;
    tenureYears: number;
    processingFee: number;
    breakEvenMonths: number;
  };
  let suggestions: Suggestion[] = [];

  if (homeLoan && bestBank && Number(homeLoan.outstanding_amount) > 50000) {
    const principal = Number(homeLoan.outstanding_amount);
    const currentRoi = Number(homeLoan.roi) || 9.2;

    // Derive remaining tenure (months) from EMI + ROI + outstanding when EMI is known.
    function solveTenureMonths(P: number, annualRoi: number, emi: number): number | null {
      const r = annualRoi / 100 / 12;
      if (!(r > 0) || !(emi > P * r)) return null;
      const n = Math.log(emi / (emi - P * r)) / Math.log(1 + r);
      if (!Number.isFinite(n) || n <= 0) return null;
      return Math.min(360, Math.max(12, Math.round(n)));
    }

    const knownEmi = Number(homeLoan.emi) > 0 ? Number(homeLoan.emi) : null;
    const tenureMonths =
      (knownEmi ? solveTenureMonths(principal, currentRoi, knownEmi) : null) ?? 20 * 12;
    const tenure = Math.round(tenureMonths / 12);
    const currentEmi = knownEmi ?? calcEMI(principal, currentRoi, tenure);

    suggestions = homeBanks
      .filter((b) => b.roi < currentRoi)
      .map((b) => {
        const newEmi = calcEMI(principal, b.roi, tenure);
        const monthlySaving = Math.max(0, currentEmi - newEmi);
        const lifetimeSaving = monthlySaving * tenureMonths;
        const processingFee = Math.min(
          b.processingFeeMax,
          Math.max(b.processingFeeMin, (principal * b.processingFeePct) / 100),
        );
        const breakEvenMonths = monthlySaving > 0 ? Math.ceil(processingFee / monthlySaving) : 0;
        return {
          bank: b,
          currentEmi,
          newEmi,
          monthlySaving,
          lifetimeSaving,
          tenureYears: tenure,
          processingFee,
          breakEvenMonths,
        };
      })
      .filter((s) => s.monthlySaving > 0)
      .sort((a, b) => b.lifetimeSaving - a.lifetimeSaving)
      .slice(0, 3);
  }

  const noBenefit = !!homeLoan && !!bestBank && suggestions.length === 0;


  return (
    <MobileShell>
      <header className="flex items-center justify-between px-5 pt-6">
        <Link
          to="/"
          className="grid h-10 w-10 place-items-center rounded-full border border-border bg-card shadow-card"
          aria-label="Back"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="text-center">
          <p className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
            Loan Analyzer
          </p>
          <h1 className="font-display text-lg font-bold">My Loans</h1>
        </div>
        <div className="w-10" />
      </header>

      {/* Upload card */}
      <section className="mt-5 px-5">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) handleFile(f);
          }}
          className={`bg-gradient-hero relative overflow-hidden rounded-3xl p-5 text-white shadow-glow ${
            dragOver ? "ring-2 ring-white/60" : ""
          }`}
        >
          <div className="absolute -right-12 -top-12 h-40 w-40 rounded-full bg-white/10 blur-3xl" />
          <div className="relative flex items-center gap-2 text-[11px] uppercase tracking-wider text-white/80">
            <Sparkles className="h-3.5 w-3.5" /> AI CIBIL Scanner
          </div>
          <p className="relative mt-1 font-display text-[22px] font-bold leading-tight">
            Upload your CIBIL report
          </p>
          <p className="relative mt-1 text-xs text-white/70">
            We auto-detect every active loan, ROI, EMI & outstanding. PDF, JPG or PNG.
          </p>

          {scanning ? (
            <div className="relative mt-4 rounded-2xl bg-white/15 p-4 backdrop-blur">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Loader2 className="h-4 w-4 animate-spin" /> {progressLabel}
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full bg-white transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="mt-2 text-[11px] text-white/70">
                Encrypted upload • RBI-compliant • Raw report stays private
              </p>
            </div>
          ) : (
            <div className="relative mt-4 grid grid-cols-2 gap-2">
              <label
                className="relative inline-flex h-11 cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-xl bg-white text-sm font-semibold text-primary shadow-soft"
              >
                <FileUp className="h-4 w-4" /> Upload file
                <input
                  type="file"
                  accept="application/pdf,.pdf,image/png,image/jpeg,image/jpg,.png,.jpg,.jpeg"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  onChange={(e) => {
                    const f = e.currentTarget.files?.[0];
                    if (f) void handleFile(f);
                    e.currentTarget.value = "";
                  }}
                />
              </label>
              <label
                className="relative inline-flex h-11 cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-xl bg-white/15 text-sm font-semibold text-white backdrop-blur"
              >
                <Camera className="h-4 w-4" /> Camera scan
                <input
                  type="file"
                  accept="image/*,.png,.jpg,.jpeg"
                  capture="environment"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  onChange={(e) => {
                    const f = e.currentTarget.files?.[0];
                    if (f) void handleFile(f);
                    e.currentTarget.value = "";
                  }}
                />
              </label>
            </div>
          )}
          {scanMessage && !scanning && (
            <div
              className={`relative mt-3 rounded-xl px-3 py-2 text-[12px] font-medium ${
                scanMessage.type === "error"
                  ? "bg-destructive/20 text-white"
                  : scanMessage.type === "success"
                    ? "bg-white/20 text-white"
                    : "bg-white/15 text-white/85"
              }`}
            >
              {scanMessage.text}
            </div>
          )}
        </div>
      </section>

      {/* AI Balance Transfer — Top 3 picks */}
      {suggestions.length > 0 && (
        <section className="mt-6 px-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-base font-bold">Top 3 AI matches</h2>
            <Link
              to="/compare"
              search={{ bt: "1", amount: Math.round(Number(homeLoan?.outstanding_amount) || 0) } as never}
              className="shrink-0 text-xs font-semibold text-primary"
            >
              View all
            </Link>
          </div>

          <p className="mb-3 text-[11px] text-muted-foreground">
            You're paying <b>{(Number(homeLoan?.roi) || 9.2).toFixed(2)}%</b> today. Pick any bank
            below to start your balance transfer.
          </p>

          <SuggestionSlider suggestions={suggestions} />
        </section>
      )}



      {/* No-benefit informational card */}
      {noBenefit && (
        <section className="mt-6 px-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-base font-bold">AI Balance Transfer</h2>
            <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
              No benefit right now
            </span>
          </div>
          <div className="bg-card shadow-card rounded-2xl border border-border p-4">
            <p className="text-[12px] leading-snug text-muted-foreground">
              <Sparkles className="mr-1 inline h-3.5 w-3.5 text-primary" />
              Your current home loan ROI ({(Number(homeLoan?.roi) || 9.2).toFixed(2)}%) is already
              at or below the best available market rate (
              <b>{bestBank.shortName}</b> @ <b>{bestBank.roi}%</b>). A balance transfer
              wouldn't save you money today. We'll alert you when a better offer appears.
            </p>
          </div>
        </section>
      )}


      <section className="mt-6 px-5 pb-6">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold">Active loans</h2>
            <p className="text-[11px] text-muted-foreground">{loans.length} found</p>
          </div>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-[11px] font-semibold text-primary transition hover:bg-primary/15"
          >
            <Plus className="h-3.5 w-3.5" /> Add / update loan
          </button>
        </div>

        {loading ? (
          <div className="grid place-items-center py-10 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : loans.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-center">
            <Wallet className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-2 text-sm font-semibold">No active loans yet</p>
            <p className="mt-1 text-[12px] text-muted-foreground">
              Upload your CIBIL report to auto-detect every loan or enter one manually.
            </p>
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl bg-primary/10 px-4 py-3 text-sm font-semibold text-primary transition hover:bg-primary/15"
            >
              <Plus className="h-4 w-4" /> Add loan manually
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {loans.map((l) => (
              <LoanCard
                key={l.id}
                loan={l}
                onEdit={() => setEditing(l)}
                onDelete={() => deleteLoan(l.id)}
              />
            ))}
          </div>
        )}
      </section>

      {editing && (
        <EditLoanSheet
          loan={editing}
          onClose={() => setEditing(null)}
          onSaved={(updated) => {
            setLoans((p) => p.map((x) => (x.id === updated.id ? updated : x)));
            setEditing(null);
          }}
        />
      )}
      {creating && (
        <AddLoanSheet
          onClose={() => setCreating(false)}
          onSaved={(added) => {
            setLoans((p) => [added, ...p]);
            setCreating(false);
          }}
        />
      )}
    </MobileShell>
  );
}

function Saving({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div
      className={`rounded-xl px-2 py-2 ${
        accent ? "bg-gradient-primary text-primary-foreground" : "bg-secondary/60"
      }`}
    >
      <p
        className={`text-[10px] uppercase tracking-wider ${
          accent ? "text-primary-foreground/80" : "text-muted-foreground"
        }`}
      >
        {label}
      </p>
      <p className="mt-0.5 text-sm font-bold">{value}</p>
    </div>
  );
}
function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-center justify-between rounded-lg bg-secondary/40 px-2 py-1.5">
      <span className="text-muted-foreground">{k}</span>
      <span className="font-semibold">{v}</span>
    </div>
  );
}

function LoanCard({
  loan,
  onEdit,
  onDelete,
}: {
  loan: MyLoan;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const fromCibil = loan.source === "cibil_ocr";
  const home = isHomeLoan(loan.loan_type);
  const acct = loan.raw?.original?.account_number || loan.raw?.account_number;
  return (
    <div
      className={`bg-card shadow-card rounded-2xl border p-4 ${
        home ? "border-primary/30" : "border-border"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-display text-base font-bold">{loan.bank_name}</p>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                home
                  ? "bg-primary/15 text-primary"
                  : "bg-secondary text-muted-foreground"
              }`}
            >
              {loan.loan_type}
            </span>
            {fromCibil && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-success/15 px-1.5 py-0.5 text-[9px] font-bold text-success">
                <CheckCircle2 className="h-2.5 w-2.5" /> CIBIL
              </span>
            )}
          </div>
          {acct && (
            <p className="mt-0.5 text-[11px] text-muted-foreground">A/C {maskAcct(acct)}</p>
          )}
        </div>
        <div className="flex gap-1">
          <button
            onClick={onEdit}
            className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-secondary/40"
            aria-label="Edit"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={onDelete}
            className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-secondary/40 text-destructive"
            aria-label="Delete"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <Cell label="Outstanding" value={formatINR(Number(loan.outstanding_amount) || 0)} />
        <Cell label="ROI" value={loan.roi ? `${loan.roi}%` : "—"} />
        <Cell
          label="EMI / month"
          value={loan.emi ? formatINR(Number(loan.emi)) : "Tap edit"}
          highlight={!loan.emi}
        />
        <Cell label="Tenure" value={loan.tenure_years ? `${loan.tenure_years}y` : "Tap edit"} highlight={!loan.tenure_years} />
        <Cell label="Status" value="Active" />
      </div>
    </div>
  );
}

function Cell({
  label,
  value,
  highlight,
}: {
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`rounded-xl px-3 py-2 ${
        highlight ? "bg-warning/15 text-warning-foreground" : "bg-secondary/50"
      }`}
    >
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm font-bold">{value}</p>
    </div>
  );
}

function EditLoanSheet({
  loan,
  onClose,
  onSaved,
}: {
  loan: MyLoan;
  onClose: () => void;
  onSaved: (l: MyLoan) => void;
}) {
  const [emi, setEmi] = useState(loan.emi ? String(loan.emi) : "");
  const [roi, setRoi] = useState(loan.roi ? String(loan.roi) : "");
  const [outstanding, setOutstanding] = useState(String(loan.outstanding_amount || ""));
  const [bankName, setBankName] = useState(loan.bank_name);
  const [loanType, setLoanType] = useState(loan.loan_type);
  const [tenure, setTenure] = useState(loan.tenure_years ? String(loan.tenure_years) : "");
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    const rawPatch = {
      bank_name: bankName,
      loan_type: loanType,
      outstanding_amount: Number(outstanding) || 0,
      roi: roi ? Number(roi) : null,
      emi: emi ? Number(emi) : null,
      tenure_years: tenure ? Number(tenure) : null,
    };

    if (loan.id.startsWith("local-cibil-")) {
      setSaving(false);
      toast.success("Loan updated");
      return onSaved({ ...loan, ...rawPatch });
    }

    const patch = { ...rawPatch };
    const { data, error } = await supabase
      .from("my_loans")
      .update(patch)
      .eq("id", loan.id)
      .select("*")
      .maybeSingle();

    if (error && /tenure_years/i.test(error.message || "")) {
      delete patch.tenure_years;
      const retry = await supabase
        .from("my_loans")
        .update(patch)
        .eq("id", loan.id)
        .select("*")
        .maybeSingle();
      setSaving(false);
      if (retry.error) return toast.error(retry.error.message);
      toast.success("Loan updated");
      return onSaved(retry.data as unknown as MyLoan);
    }

    setSaving(false);
    if (error) return toast.error(error.message);
    if (data) {
      toast.success("Loan updated");
      onSaved(data as unknown as MyLoan);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
      <div className="w-full max-w-md rounded-t-3xl bg-card p-5 shadow-glow sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-lg font-bold">Edit loan</h3>
          <button onClick={onClose} className="text-sm text-muted-foreground">
            Close
          </button>
        </div>
        <div className="space-y-3">
          <Field label="Bank name" value={bankName} onChange={setBankName} placeholder="Enter bank name" />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Loan type" value={loanType} onChange={setLoanType} placeholder="Home Loan" />
            <Field
              label="Outstanding (₹)"
              value={outstanding}
              onChange={setOutstanding}
              type="number"
              placeholder="0"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="ROI %" value={roi} onChange={setRoi} type="number" />
            <Field label="EMI / month (₹)" value={emi} onChange={setEmi} type="number" />
          </div>
          <Field label="Tenure (years)" value={tenure} onChange={setTenure} type="number" />
        </div>
        <button
          onClick={save}
          disabled={saving}
          className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-primary text-sm font-bold text-primary-foreground shadow-soft disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          Save changes
        </button>
      </div>
    </div>
  );
}

function AddLoanSheet({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (loan: MyLoan) => void;
}) {
  const [bankName, setBankName] = useState("");
  const [loanType, setLoanType] = useState("Home Loan");
  const [outstanding, setOutstanding] = useState("");
  const [roi, setRoi] = useState("");
  const [emi, setEmi] = useState("");
  const [tenure, setTenure] = useState("");
  const [saving, setSaving] = useState(false);
  const { user } = useAuth();

  async function save() {
    if (!user) return;
    if (!isSupabaseUuid(user.id)) {
      toast.error("Please complete your application before saving manual loans.");
      return;
    }
    setSaving(true);
    const payload = {
      user_id: user.id,
      loan_type: loanType,
      bank_name: bankName || "Manual loan",
      outstanding_amount: Number(outstanding) || 0,
      roi: roi ? Number(roi) : null,
      emi: emi ? Number(emi) : null,
      tenure_years: tenure ? Number(tenure) : null,
      status: "active",
      source: "manual",
      raw: {},
    };

    const { data, error } = await supabase.from("my_loans").insert([payload]).select("*").maybeSingle();
    if (error && /tenure_years/i.test(error.message || "")) {
      const fallbackPayload = { ...payload };
      delete (fallbackPayload as any).tenure_years;
      const retry = await supabase.from("my_loans").insert([fallbackPayload]).select("*").maybeSingle();
      setSaving(false);
      if (retry.error) return toast.error(retry.error.message);
      toast.success("Loan added");
      return onSaved(retry.data as unknown as MyLoan);
    }

    setSaving(false);
    if (error) return toast.error(error.message);
    if (data) {
      toast.success("Loan added");
      onSaved(data as unknown as MyLoan);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
      <div className="w-full max-w-md rounded-t-3xl bg-card p-5 shadow-glow sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-lg font-bold">Add loan manually</h3>
          <button onClick={onClose} className="text-sm text-muted-foreground">
            Close
          </button>
        </div>
        <div className="space-y-3">
          <Field label="Bank name" value={bankName} onChange={setBankName} placeholder="Enter bank name" />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Loan type" value={loanType} onChange={setLoanType} placeholder="Home Loan" />
            <Field
              label="Outstanding (₹)"
              value={outstanding}
              onChange={setOutstanding}
              type="number"
              placeholder="0"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="ROI %" value={roi} onChange={setRoi} type="number" />
            <Field label="EMI / month (₹)" value={emi} onChange={setEmi} type="number" />
          </div>
          <Field label="Tenure (years)" value={tenure} onChange={setTenure} type="number" />
        </div>
        <button
          onClick={save}
          disabled={saving}
          className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-primary text-sm font-bold text-primary-foreground shadow-soft disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          Add loan
        </button>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <input
        type={type}
        inputMode={type === "number" ? "decimal" : undefined}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 h-11 w-full rounded-xl border border-border bg-background px-3 text-sm font-medium outline-none focus:border-primary"
      />
    </label>
  );
}

type SuggestionItem = {
  bank: { id: string; shortName: string; roi: number; approvalDays: number; logo?: string; color?: string; name?: string };
  currentEmi: number;
  newEmi: number;
  monthlySaving: number;
  lifetimeSaving: number;
  tenureYears: number;
  processingFee: number;
  breakEvenMonths: number;
};

function SuggestionSlider({ suggestions }: { suggestions: SuggestionItem[] }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  function onScroll() {
    const el = trackRef.current;
    if (!el) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    if (idx !== active) setActive(idx);
  }

  function goTo(i: number) {
    const el = trackRef.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  }

  return (
    <div>
      <div
        ref={trackRef}
        onScroll={onScroll}
        className="-mx-5 flex snap-x snap-mandatory overflow-x-auto scroll-smooth px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {suggestions.map((s, idx) => (
          <div key={s.bank.id} className="w-full shrink-0 snap-center pr-3 last:pr-0">
            <div
              className={`bg-card shadow-card rounded-2xl border p-4 ${
                idx === 0 ? "border-primary/50" : "border-border"
              }`}
            >
              <div className="flex items-center gap-3">
                <BankLogo bank={s.bank as never} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="font-display text-base font-bold">{s.bank.shortName}</p>
                    {idx === 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-1.5 py-0.5 text-[9px] font-bold text-success">
                        Best
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    ROI {s.bank.roi}% • Approval {s.bank.approvalDays}d
                  </p>
                </div>
                <Link
                  to="/bank/$bankId"
                  params={{ bankId: s.bank.id }}
                  className="inline-flex h-9 items-center justify-center gap-1 rounded-xl bg-gradient-primary px-3 text-xs font-bold text-primary-foreground shadow-soft"
                >
                  Apply <ArrowRight className="h-3 w-3" />
                </Link>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2">
                <Saving label="Monthly save" value={formatINR(s.monthlySaving)} accent />
                <Saving label="Lifetime save" value={formatINR(s.lifetimeSaving)} />
                <Saving label="Break-even" value={`${s.breakEvenMonths || "–"} mo`} />
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                <Row k="New EMI" v={formatINR(s.newEmi)} />
                <Row k="Existing EMI" v={formatINR(s.currentEmi)} />
                <Row k="Tenure" v={`${s.tenureYears} yrs`} />
                <Row k="Processing fee" v={formatINR(s.processingFee)} />
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `I want to transfer my home loan to ${s.bank.shortName} at ${s.bank.roi}%`,
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-border bg-card text-xs font-semibold"
                >
                  Talk to Expert
                </a>
                <Link
                  to="/assistant"
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-border bg-card text-xs font-semibold"
                >
                  Call me back
                </Link>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-3 flex items-center justify-center gap-1.5">
        {suggestions.map((_, i) => (
          <button
            key={i}
            type="button"
            aria-label={`Go to suggestion ${i + 1}`}
            onClick={() => goTo(i)}
            className={`h-1.5 rounded-full transition-all ${
              i === active ? "w-6 bg-primary" : "w-1.5 bg-border"
            }`}
          />
        ))}
      </div>
    </div>
  );
}
