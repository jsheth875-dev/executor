import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { BankLogo } from "@/components/BankLogo";
import { MobileShell } from "@/components/MobileShell";
import {
  calcEMI,
  effectiveRoi,
  formatINR,
  formatVintageYears,
  type Bank,
} from "@/lib/loan-data";
import { formatPdfINR, patchJsPdfText, pdfSafeRows, pdfSafeText } from "@/lib/pdf-text";
import { useBanks } from "@/lib/use-banks";
import { useAuth } from "@/lib/auth-store";
import { useProfile } from "@/lib/loan-store";
import { savePendingBtApplication } from "@/lib/bt-apply-store";
import { checkLeadCreationLimit } from "@/lib/lead-limits";
import { isSupabaseUuid } from "@/lib/user-id";
import { supabase } from "@/integrations/supabase/client";
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Download,
  Landmark,
  Loader2,
  PhoneCall,
  Save,
  Sparkles,
  Upload,
} from "lucide-react";

export const Route = createFileRoute("/balance-transfer")({
  head: () => ({ meta: [{ title: "Balance Transfer - LoanMatch AI" }] }),
  component: BalanceTransferPage,
});

type ExtractedLoan = {
  bankName: string;
  emiAmount: number | null;
  outstanding: number | null;
  tenureMonths: number | null;
  roi: number | null;
  cibilScore: number | null;
};

type ActiveLoan = ExtractedLoan & {
  loanType: string;
  accountStatus: string;
};

type ScannedLoanCategory =
  | "home"
  | "personal"
  | "car"
  | "education"
  | "business"
  | "credit-card"
  | "other";

type BtOffer = Bank & {
  matchedRoi: number;
  emi: number;
  monthlySaving: number;
  grossSaving: number;
  processingFee: number;
  netSaving: number;
  breakevenMonths: number;
  foirPercent: number;
  foirLimitPct: number;
  foirEligible: boolean;
  stabilityType: "service" | "business";
  stabilityVintageYears: number;
  stabilityRequiredYears: number;
  stabilityEligible: boolean;
  stabilityKnown: boolean;
};

function BalanceTransferPage() {
  const { banks } = useBanks();
  const { user } = useAuth();
  const { profile } = useProfile();
  const fileRef = useRef<HTMLInputElement>(null);
  const offerCarouselRef = useRef<HTMLDivElement>(null);
  const [outstanding, setOutstanding] = useState(5000000);
  const [currentRate, setCurrentRate] = useState(9.5);
  const [newRate, setNewRate] = useState(8.4);
  const [tenure, setTenure] = useState(15);
  const [charges, setCharges] = useState(25000);
  const [scannedEmi, setScannedEmi] = useState<number | null>(null);
  const [extractedLoan, setExtractedLoan] = useState<ExtractedLoan | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanDebug, setScanDebug] = useState<any>(null);
  const [scanning, setScanning] = useState(false);
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const [savingLead, setSavingLead] = useState(false);
  const [activeOfferIndex, setActiveOfferIndex] = useState(0);

  const result = useMemo(() => {
    const currentEmi = scannedEmi ?? calcEMI(outstanding, currentRate, tenure);
    const newEmi = calcEMI(outstanding, newRate, tenure);
    const monthlySaving = Math.max(0, currentEmi - newEmi);
    const grossSaving = monthlySaving * tenure * 12;
    const netSaving = Math.max(0, grossSaving - charges);
    const breakevenMonths = monthlySaving > 0 ? Math.ceil(charges / monthlySaving) : 0;
    return { currentEmi, newEmi, monthlySaving, grossSaving, netSaving, breakevenMonths };
  }, [charges, currentRate, newRate, outstanding, scannedEmi, tenure]);

  useEffect(() => {
    const savedBtLoan = readSavedBtLoan(user?.id);
    if (!savedBtLoan) {
      setExtractedLoan(null);
      setScannedEmi(null);
      setOutstanding(5000000);
      setCurrentRate(9.5);
      setTenure(15);
      return;
    }
    setOutstanding(savedBtLoan.outstanding || 5000000);
    setCurrentRate(savedBtLoan.roi || 9.5);
    setTenure(savedBtLoan.tenureYears || 15);
    setScannedEmi(savedBtLoan.emiAmount || null);
    setExtractedLoan({
      bankName: savedBtLoan.bankName || "",
      emiAmount: savedBtLoan.emiAmount || null,
      outstanding: savedBtLoan.outstanding || null,
      tenureMonths: savedBtLoan.tenureMonths || null,
      roi: savedBtLoan.roi || null,
      cibilScore: savedBtLoan.cibilScore || null,
    });
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || !extractedLoan) return;
    saveBtLoanLocally(user.id, extractedLoan, outstanding, currentRate, tenure);
  }, [currentRate, extractedLoan, outstanding, tenure, user?.id]);

  const matchedOffers = useMemo<BtOffer[]>(() => {
    const currentBank = normalizeName(extractedLoan?.bankName || "");
    const score = extractedLoan?.cibilScore ?? 760;
    return banks
      .filter((bank) => {
        if (!currentBank) return true;
        return (
          normalizeName(bank.name) !== currentBank && normalizeName(bank.shortName) !== currentBank
        );
      })
      .map((bank) => {
        const matchedRoi = effectiveRoi(bank, score);
        const emi = calcEMI(outstanding, matchedRoi, tenure);
        const monthlySaving = Math.max(0, result.currentEmi - emi);
        const grossSaving = monthlySaving * tenure * 12;
        const processingFee = Math.min(
          bank.processingFeeMax,
          Math.max(bank.processingFeeMin, (outstanding * bank.processingFeePct) / 100),
        );
        const netSaving = Math.max(0, grossSaving - processingFee);
        const breakevenMonths = monthlySaving > 0 ? Math.ceil(processingFee / monthlySaving) : 0;
        const monthlyIncome = Math.max(0, Number(profile.monthlyIncome) || 0);
        const otherEmi = Math.max(0, (Number(profile.existingEmi) || 0) - result.currentEmi);
        const foirPercent = monthlyIncome > 0 ? Math.round(((otherEmi + emi) / monthlyIncome) * 100) : 0;
        const foirLimitPct = bank.maxFoirPct;
        const foirEligible = monthlyIncome <= 0 || foirPercent <= foirLimitPct;
        const isSalaried = profile.employmentType === "Salaried";
        const stabilityType = isSalaried ? "service" : "business";
        const stabilityVintageYears = isSalaried ? profile.serviceVintageYears : profile.businessVintageYears;
        const stabilityRequiredYears = isSalaried ? bank.minSalariedVintageYears : bank.minBusinessVintageYears;
        const stabilityKnown = Number(stabilityVintageYears) > 0;
        const stabilityEligible = !stabilityKnown || stabilityVintageYears >= stabilityRequiredYears;
        return {
          ...bank,
          matchedRoi,
          emi,
          monthlySaving,
          grossSaving,
          processingFee,
          netSaving,
          breakevenMonths,
          foirPercent,
          foirLimitPct,
          foirEligible,
          stabilityType,
          stabilityVintageYears,
          stabilityRequiredYears,
          stabilityEligible,
          stabilityKnown,
        };
      })
      .sort((a, b) => {
        if (a.foirEligible !== b.foirEligible) return Number(b.foirEligible) - Number(a.foirEligible);
        if (a.stabilityEligible !== b.stabilityEligible) return Number(b.stabilityEligible) - Number(a.stabilityEligible);
        if (b.netSaving !== a.netSaving) return b.netSaving - a.netSaving;
        return a.matchedRoi - b.matchedRoi;
      })
      .slice(0, 3);
  }, [
    banks,
    extractedLoan?.bankName,
    extractedLoan?.cibilScore,
    outstanding,
    profile.existingEmi,
    profile.businessVintageYears,
    profile.employmentType,
    profile.monthlyIncome,
    profile.serviceVintageYears,
    result.currentEmi,
    tenure,
  ]);

  const lowestRoiOffer = useMemo(() => {
    if (!matchedOffers.length) return null;
    return matchedOffers.reduce(
      (lowest, offer) => (offer.matchedRoi < lowest.matchedRoi ? offer : lowest),
      matchedOffers[0],
    );
  }, [matchedOffers]);

  const roiDropBps = lowestRoiOffer
    ? Math.max(0, Math.round((currentRate - lowestRoiOffer.matchedRoi) * 100))
    : 0;
  const hasBtLoan = Boolean(
    extractedLoan &&
    (extractedLoan.bankName || extractedLoan.outstanding || extractedLoan.emiAmount),
  );

  useEffect(() => {
    if (activeOfferIndex >= matchedOffers.length) {
      setActiveOfferIndex(0);
    }
  }, [activeOfferIndex, matchedOffers.length]);

  useEffect(() => {
    const carousel = offerCarouselRef.current;
    const activeCard = carousel?.children[activeOfferIndex] as HTMLElement | undefined;
    if (!carousel || !activeCard) return;

    carousel.scrollTo({
      left: activeCard.offsetLeft - carousel.offsetLeft,
      behavior: "smooth",
    });
  }, [activeOfferIndex, matchedOffers.length]);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion || matchedOffers.length <= 1) return;

    const interval = window.setInterval(() => {
      setActiveOfferIndex((index) => (index + 1) % matchedOffers.length);
    }, 3200);

    return () => window.clearInterval(interval);
  }, [matchedOffers.length]);

  async function handleCibilUpload(file: File) {
    setScanError(null);
    setScanDebug(null);
    setScanning(true);
    try {
      if (hasSavedCibilData(user?.id)) {
        const confirmed = window.confirm(
          "Existing CIBIL data is already saved. Delete existing data and upload this new CIBIL report?",
        );
        if (!confirmed) return;
        if (user?.id) await clearSavedCibilData(user.id);
        setExtractedLoan(null);
        setScannedEmi(null);
      }

      const { imagesB64, pdfText } = await readReportFile(file);
      const scans: any[] = [];
      const scanWarnings: string[] = [];
      const localScan = parseCibilText(pdfText);
      if (localScan) scans.push(localScan);

      if (pdfText.trim()) {
        const scanned = await invokeScannerSafely(
          { textContent: pdfText, docType: "cibil" },
          scanWarnings,
        );
        if (scanned) scans.push(scanned);
      }

      for (const imageBase64 of imagesB64) {
        const scanned = await invokeScannerSafely(
          {
            imageBase64,
            textContent: pdfText,
            docType: "cibil",
          },
          scanWarnings,
        );
        if (scanned) scans.push(scanned);
      }

      if (!scans.length) {
        throw new Error("Could not read this CIBIL report. Try a clearer PDF or image.");
      }

      const loan = pickLoan(scans);
      const activeLoans = collectActiveLoans(scans, loan.cibilScore);
      setScanDebug({
        fileName: file.name,
        textLength: pdfText.length,
        localScan,
        scans,
        selectedLoan: loan,
        activeLoans,
        scanWarnings,
        textSample: pdfText.slice(0, 25000),
      });
      if (!loan.emiAmount && !loan.outstanding && !loan.bankName) {
        if (activeLoans.length) {
          if (user?.id) {
            await saveActiveLoansToProfile(user.id, activeLoans, loan.cibilScore);
            if (loan.cibilScore) saveCibilScoreToProfileLocally(user.id, loan.cibilScore);
          }
          setActionStatus(
            `${activeLoans.length} active loan${activeLoans.length === 1 ? "" : "s"} saved from CIBIL.`,
          );
          return;
        }
        if (loan.cibilScore) {
          if (user?.id) {
            await saveActiveLoansToProfile(user.id, [], loan.cibilScore);
            saveCibilScoreToProfileLocally(user.id, loan.cibilScore);
          } else {
            setActionStatus(`CIBIL score ${loan.cibilScore} captured. Login to save it.`);
            return;
          }
          setExtractedLoan(null);
          setScannedEmi(null);
          setActionStatus(`CIBIL score ${loan.cibilScore} saved. No active loan found.`);
          return;
        }
        throw new Error("No active loan found and CIBIL score could not be read from this report.");
      }

      setExtractedLoan(loan);
      if (user?.id) {
        saveActiveLoansLocally(
          user.id,
          activeLoans.length ? activeLoans : [loanToActiveLoan(loan)],
        );
      }
      if (loan.outstanding) setOutstanding(loan.outstanding);
      if (loan.roi && loan.roi > 0 && loan.roi < 25) setCurrentRate(loan.roi);
      if (loan.tenureMonths) setTenure(Math.max(1, Math.ceil(loan.tenureMonths / 12)));
      setScannedEmi(loan.emiAmount);
      if (user?.id)
        saveBtLoanLocally(
          user.id,
          loan,
          loan.outstanding ?? outstanding,
          loan.roi ?? currentRate,
          loan.tenureMonths ? Math.ceil(loan.tenureMonths / 12) : tenure,
        );

      const bestBank = pickBestBank(banks, loan.bankName, loan.cibilScore ?? 0);
      if (bestBank) setNewRate(effectiveRoi(bestBank, loan.cibilScore ?? 0));
      if (user?.id) {
        await saveScannedLoanToProfile(
          user.id,
          loan,
          {
            outstanding: loan.outstanding ?? outstanding,
            currentRate: loan.roi ?? currentRate,
            tenure: loan.tenureMonths ? Math.ceil(loan.tenureMonths / 12) : tenure,
          },
          activeLoans.length ? activeLoans : [loanToActiveLoan(loan)],
        );
        if (loan.cibilScore) saveCibilScoreToProfileLocally(user.id, loan.cibilScore);
      }
    } catch (e: any) {
      console.error(e);
      setScanError(normalizeScanError(e));
    } finally {
      setScanning(false);
    }
  }

  async function handleDownloadPdf() {
    await downloadBtSavingsPdf({
      extractedLoan,
      outstanding,
      currentRate,
      newRate,
      tenure,
      charges,
      result,
    });
  }

  async function handleSaveProfile() {
    setActionStatus(null);
    if (!user?.id) {
      setActionStatus("Please login to save this BT loan to your profile.");
      return;
    }
    await saveScannedLoanToProfile(user.id, extractedLoan, { outstanding, currentRate, tenure });
    setActionStatus("BT loan saved to your profile.");
  }

  function handleCompareBtOffers() {
    if (user?.id) saveBtLoanLocally(user.id, extractedLoan, outstanding, currentRate, tenure);
  }

  async function handleRequestCallback() {
    setActionStatus(null);
    if (!user?.id) {
      setActionStatus("Please login to request a callback.");
      return;
    }
    setSavingLead(true);
    try {
      await saveScannedLoanToProfile(user.id, extractedLoan, { outstanding, currentRate, tenure });
      if (!isSupabaseUuid(user.id)) {
        setActionStatus(
          "BT details saved locally. Complete your application to submit the callback request.",
        );
        return;
      }
      const limitMessage = await checkLeadCreationLimit(supabase, user.id, "bt");
      if (limitMessage) {
        setActionStatus(limitMessage);
        return;
      }
      const note = [
        "BT_LEAD",
        `Current bank: ${extractedLoan?.bankName || "Not captured"}`,
        `Outstanding: ${Math.round(outstanding)}`,
        `Current EMI: ${Math.round(result.currentEmi)}`,
        `Current ROI: ${currentRate}`,
        `New ROI: ${newRate}`,
        `Tenure years: ${tenure}`,
        `Net saving: ${Math.round(result.netSaving)}`,
        `CIBIL: ${extractedLoan?.cibilScore ?? "Not captured"}`,
      ].join("\n");
      const { error } = await supabase.from("loan_applications").insert({
        user_id: user.id,
        loan_amount: Math.round(outstanding),
        tenure_years: Math.round(tenure),
        emi: Math.round(result.currentEmi),
        status: "submitted",
        notes: note,
      } as never);
      if (error) throw error;
      setActionStatus("Callback request sent. Your BT lead is now in admin.");
    } catch (e: any) {
      console.error(e);
      setActionStatus(e?.message || "Could not create callback request.");
    } finally {
      setSavingLead(false);
    }
  }

  return (
    <MobileShell>
      <header className="px-5 pb-5 pt-10 text-center">
        <p className="text-xs uppercase tracking-[0.28em] text-muted-foreground">Loan analyzer</p>
        <h1 className="font-display text-2xl font-bold">My Loans</h1>
      </header>

      <section className="px-5">
        <div className="cibil-scanner-card relative overflow-hidden rounded-[1.65rem] text-primary-foreground">
          <span className="cibil-scanner-girl cibil-scanner-girl-left" aria-hidden="true">
            <img src="/assets/cibil-girl-cutout.png" alt="" />
            <img
              src="/assets/cibil-girl-cutout-blink.png"
              alt=""
              className="cibil-scanner-girl-blink"
            />
          </span>
          <span className="cibil-scanner-girl cibil-scanner-girl-right" aria-hidden="true">
            <img src="/assets/cibil-girl-cutout.png" alt="" />
            <img
              src="/assets/cibil-girl-cutout-blink.png"
              alt=""
              className="cibil-scanner-girl-blink"
            />
          </span>
          <div className="cibil-scanner-board-content">
            <div className="cibil-scanner-copy">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider opacity-85">
                <Sparkles className="h-3.5 w-3.5" /> Deep CIBIL scanner
              </div>
              <h2 className="mt-1.5 font-display text-[20px] font-bold leading-tight">
                Fetch all active loans
              </h2>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={scanning}
                className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-white px-2 text-xs font-bold text-primary shadow-soft disabled:opacity-70"
              >
                {scanning ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                Upload
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={scanning}
                className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-white/15 px-2 text-xs font-bold text-white shadow-soft backdrop-blur disabled:opacity-70"
              >
                <Camera className="h-4 w-4" />
                Camera scan
              </button>
            </div>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleCibilUpload(file);
              e.target.value = "";
            }}
          />
          {scanError && (
            <p className="cibil-scanner-error rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive">
              {scanError}
            </p>
          )}
        </div>
        {actionStatus && (
          <p className="mt-3 rounded-xl bg-secondary px-3 py-2 text-xs font-medium text-muted-foreground">
            {actionStatus}
          </p>
        )}
      </section>

      {extractedLoan && (
        <section className="mt-5 px-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-xl font-bold">Active loan details</h2>
            <span className="text-xs text-muted-foreground">1 found</span>
          </div>
          <div className="active-loan-card rounded-3xl border border-border bg-card p-4 shadow-card">
            <p className="active-loan-badge mb-3 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
              <CheckCircle2 className="h-3.5 w-3.5" /> Extracted active home loan
            </p>
            <div className="active-loan-grid grid grid-cols-2 gap-2">
              <EditableDetail
                label="Bank"
                value={extractedLoan.bankName}
                placeholder="Bank name"
                onChange={(value) => setExtractedLoan({ ...extractedLoan, bankName: value })}
              />
              <EditableDetail
                label="EMI"
                value={extractedLoan.emiAmount ?? ""}
                type="number"
                placeholder="Monthly EMI"
                onChange={(value) => {
                  const emiAmount = Number(value) || null;
                  setExtractedLoan({ ...extractedLoan, emiAmount });
                  setScannedEmi(emiAmount);
                }}
              />
              <EditableDetail
                label="Outstanding"
                value={extractedLoan.outstanding ?? ""}
                type="number"
                placeholder="Outstanding"
                onChange={(value) => {
                  const next = Number(value) || null;
                  setExtractedLoan({ ...extractedLoan, outstanding: next });
                  if (next) setOutstanding(next);
                }}
              />
              <EditableDetail
                label="Tenure"
                value={extractedLoan.tenureMonths ?? ""}
                type="number"
                placeholder="Months"
                onChange={(value) => {
                  const tenureMonths = Number(value) || null;
                  setExtractedLoan({ ...extractedLoan, tenureMonths });
                  if (tenureMonths) setTenure(Math.max(1, Math.ceil(tenureMonths / 12)));
                }}
              />
            </div>
          </div>
        </section>
      )}

      {hasBtLoan && lowestRoiOffer && (
        <section className="mt-3 px-5">
          <div className="roi-match-card rounded-3xl border p-3 shadow-card">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                <Sparkles className="h-3.5 w-3.5" /> AI ROI match
              </p>
              <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-700">
                {roiDropBps > 0 ? `${roiDropBps} bps lower` : "Best fit"}
              </span>
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <div className="roi-match-tile rounded-2xl px-3 py-2">
                <p className="text-[9px] uppercase tracking-wider text-muted-foreground">
                  Current ROI
                </p>
                <p className="mt-0.5 font-display text-lg font-bold">{currentRate.toFixed(2)}%</p>
              </div>
              <ArrowRight className="h-4 w-4 text-primary" />
              <div className="roi-match-tile roi-match-tile-best rounded-2xl px-3 py-2">
                <p className="text-[9px] uppercase tracking-wider text-primary/75">
                  New lowest ROI
                </p>
                <p className="mt-0.5 font-display text-lg font-bold text-primary">
                  {lowestRoiOffer.matchedRoi.toFixed(2)}%
                </p>
              </div>
            </div>
            <p className="mt-2 truncate text-[11px] font-medium text-muted-foreground">
              Matched by AI with {lowestRoiOffer.shortName}
            </p>
          </div>
        </section>
      )}

      <section className="mt-5 px-5">
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-border bg-card px-3 text-xs font-semibold shadow-card"
          >
            <Download className="h-4 w-4 text-primary" /> Savings PDF
          </button>
          <button
            type="button"
            onClick={handleSaveProfile}
            className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-border bg-card px-3 text-xs font-semibold shadow-card"
          >
            <Save className="h-4 w-4 text-primary" /> Save loan
          </button>
        </div>
        <button
          type="button"
          onClick={handleRequestCallback}
          disabled={savingLead}
          className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          {savingLead ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <PhoneCall className="h-4 w-4" />
          )}
          Request callback for balance transfer
        </button>
      </section>

      <section className="mt-7 px-5">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-bold">Top 3 AI matches</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              You're paying {currentRate.toFixed(2)}% today. Pick any bank below to start your
              balance transfer.
            </p>
          </div>
          <Link
            to="/compare"
            search={{ bt: "1", amount: Math.round(outstanding) } as never}
            onClick={handleCompareBtOffers}
            className="shrink-0 text-xs font-semibold text-primary"
          >
            View all
          </Link>
        </div>
        <div
          ref={offerCarouselRef}
          className="bt-offer-carousel flex snap-x snap-mandatory gap-0 overflow-x-auto pb-3"
        >
          {matchedOffers.length ? matchedOffers.map((offer, index) => (
            <BtSuggestionCard
              key={offer.id}
              offer={offer}
              selected={newRate === offer.matchedRoi}
              badge={index === 0 ? "Best" : `#${index + 1}`}
              currentEmi={result.currentEmi}
              outstanding={outstanding}
              onApply={() => {
                setNewRate(offer.matchedRoi);
                setCharges(offer.processingFee);
                savePendingBtApplication(user?.id, {
                  bankId: offer.id,
                  bankName: offer.name,
                  bankShortName: offer.shortName,
                  bankColor: offer.color,
                  outstanding: Math.round(outstanding),
                  tenureYears: Math.round(tenure),
                  emi: Math.round(offer.emi),
                  matchedRoi: offer.matchedRoi,
                  processingFee: Math.round(offer.processingFee),
                  monthlySaving: Math.round(offer.monthlySaving),
                  currentBankName: extractedLoan?.bankName || "",
                  currentRoi: currentRate,
                  currentEmi: Math.round(result.currentEmi),
                  cibilScore: extractedLoan?.cibilScore ?? null,
                  savedAt: new Date().toISOString(),
                });
              }}
              onCallback={handleRequestCallback}
              onCompare={handleCompareBtOffers}
            />
          )) : (
            <div className="w-full shrink-0 rounded-3xl border border-dashed border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
              No AI matches active right now.
            </div>
          )}
        </div>
        {matchedOffers.length > 0 && <div className="flex justify-center gap-1.5">
          {matchedOffers.map((offer, index) => (
            <button
              type="button"
              key={offer.id}
              aria-label={`Show ${offer.shortName} offer`}
              onClick={() => setActiveOfferIndex(index)}
              className={`bt-offer-dot ${activeOfferIndex === index ? "bt-offer-dot-active" : ""}`}
            />
          ))}
        </div>}
      </section>

      <section className="hidden">
        <div className="mb-3 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" />
          <h2 className="font-display text-base font-bold">AI matched suggestions</h2>
        </div>
        <div className="space-y-3">
          {matchedOffers.map((offer) => (
            <button
              key={offer.id}
              type="button"
              onClick={() => setNewRate(offer.matchedRoi)}
              className={`w-full rounded-3xl border bg-card p-4 text-left shadow-card transition-smooth ${
                newRate === offer.matchedRoi ? "border-primary" : "border-border"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-display text-sm font-bold">{offer.name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {offer.matchedRoi}% ROI • {offer.approvalDays} day approval
                  </p>
                </div>
                <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-bold text-primary">
                  {formatINR(offer.netSaving)}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <Detail label="New EMI" value={formatINR(offer.emi)} />
                <Detail label="Save/mo" value={formatINR(offer.monthlySaving)} />
                <Detail label="Fee" value={formatINR(offer.processingFee)} />
              </div>
            </button>
          ))}
        </div>
      </section>

      <section className="px-5 pb-5">
        <div className="bg-card shadow-card mt-5 rounded-3xl border border-border p-4">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary">
              <Landmark className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-sm font-bold">Check matching banks</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Compare ROI, fees, processing time and foreclosure terms.
              </p>
            </div>
          </div>
          <Link
            to="/compare"
            search={{ bt: "1", amount: Math.round(outstanding) } as never}
            onClick={handleCompareBtOffers}
            className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
          >
            Compare transfer offers by CIBIL <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>
    </MobileShell>
  );
}

async function readReportFile(file: File): Promise<{ imagesB64: string[]; pdfText: string }> {
  if (file.type.startsWith("image/"))
    return { imagesB64: [await readFileAsDataUrl(file)], pdfText: "" };
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    throw new Error("Unsupported file. Upload a CIBIL PDF, JPG or PNG.");
  }

  const pdfjs = await import("pdfjs-dist");
  // @ts-ignore
  const PdfWorker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?worker")).default;
  if (!(pdfjs.GlobalWorkerOptions as any).workerPort) {
    (pdfjs.GlobalWorkerOptions as any).workerPort = new PdfWorker();
  }

  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const textPages = Math.min(doc.numPages, 30);
  const imagePages = Math.min(doc.numPages, 10);
  let pdfText = "";
  const imagesB64: string[] = [];

  for (let i = 1; i <= textPages; i++) {
    const page = await doc.getPage(i);
    const text = await page.getTextContent();
    pdfText += `\n--- Page ${i} ---\n${text.items.map((item: any) => item.str).join(" ")}`;
  }

  for (let i = 1; i <= imagePages; i++) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 1.35 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const canvasContext = canvas.getContext("2d");
    if (!canvasContext) throw new Error("Could not render PDF page.");
    await page.render({ canvas, canvasContext, viewport } as never).promise;
    imagesB64.push(canvas.toDataURL("image/jpeg", 0.82));
  }

  return { imagesB64, pdfText };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function invokeScanner(body: Record<string, unknown>) {
  return Promise.race([
    supabase.functions.invoke("scan-kyc", { body }),
    new Promise<never>((_, reject) => {
      window.setTimeout(() => reject(new Error("Scanner timed out. Please try again.")), 60000);
    }),
  ]);
}

async function invokeScannerSafely(body: Record<string, unknown>, warnings: string[]) {
  try {
    const { data, error } = await invokeScanner(body);
    if (error) throw error;
    return (data as any)?.data ?? data;
  } catch (e: any) {
    console.warn("CIBIL AI scanner failed; using local parser fallback", e);
    warnings.push(e?.message || "AI scanner failed");
    return null;
  }
}

function normalizeScanError(e: any) {
  const message = String(e?.message || "");
  if (/edge function returned a non-2xx status code/i.test(message)) {
    return "Could not scan this CIBIL report with AI. If the PDF has text, the app will still capture the CIBIL score. Try uploading a clearer report.";
  }
  return message || "Could not scan this CIBIL report. Try a clearer PDF or image.";
}

function buildBtProfilePayload(
  loan: ExtractedLoan | null,
  values: { outstanding: number; currentRate: number; tenure: number },
) {
  return {
    bankName: loan?.bankName ?? "",
    emiAmount: loan?.emiAmount ?? null,
    outstanding: loan?.outstanding ?? values.outstanding,
    tenureMonths: loan?.tenureMonths ?? values.tenure * 12,
    tenureYears: values.tenure,
    roi: loan?.roi ?? values.currentRate,
    cibilScore: loan?.cibilScore ?? null,
    savedAt: new Date().toISOString(),
  };
}

function loanToActiveLoan(loan: ExtractedLoan): ActiveLoan {
  return {
    ...loan,
    loanType: "Home loan",
    accountStatus: "active",
  };
}

function userScopedKey(name: string, uid?: string | null) {
  return uid ? `loanmatch.${name}.${uid}` : null;
}

function hasSavedCibilData(uid?: string | null) {
  if (typeof window === "undefined" || !uid) return false;
  const activeLoansKey = userScopedKey("activeLoans", uid);
  const btLoanKey = userScopedKey("btLoan", uid);
  const kycKey = `loanmatch.kyc.${uid}`;
  try {
    const activeLoans = activeLoansKey ? window.localStorage.getItem(activeLoansKey) : null;
    const btLoan = btLoanKey ? window.localStorage.getItem(btLoanKey) : null;
    const kycRaw = window.localStorage.getItem(kycKey);
    const kyc = kycRaw ? JSON.parse(kycRaw) : null;
    const extra = kyc?.extraData && typeof kyc.extraData === "object" ? kyc.extraData : {};
    return Boolean(
      activeLoans ||
      btLoan ||
      kyc?.cibilScore ||
      kyc?.cibil_score ||
      extra?.cibilScore ||
      extra?.cibil_score ||
      (Array.isArray(extra?.activeLoans) && extra.activeLoans.length),
    );
  } catch {
    return false;
  }
}

async function clearSavedCibilData(userId: string) {
  if (typeof window !== "undefined") {
    const activeLoansKey = userScopedKey("activeLoans", userId);
    const btLoanKey = userScopedKey("btLoan", userId);
    if (activeLoansKey) window.localStorage.removeItem(activeLoansKey);
    if (btLoanKey) window.localStorage.removeItem(btLoanKey);
    stripLocalCibilKyc(userId);
    stripLocalProfileCreditScore(userId);
  }

  if (!isSupabaseUuid(userId)) return;
  const { data, error: loadError } = await supabase
    .from("kyc_submissions")
    .select("extra_data")
    .eq("user_id", userId)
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
    .eq("user_id", userId);
  if (error) throw error;
}

function stripLocalCibilKyc(uid: string) {
  const kycKey = `loanmatch.kyc.${uid}`;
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
    if (Object.keys(extraData).length) next.extraData = extraData;
    else delete next.extraData;
    window.localStorage.setItem(kycKey, JSON.stringify(next));
  } catch {
    window.localStorage.removeItem(kycKey);
  }
}

function stripLocalProfileCreditScore(uid: string) {
  const profileKey = `loanmatch.profile.${uid}.v1`;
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

function saveCibilScoreToProfileLocally(uid: string, score: number) {
  if (typeof window === "undefined" || !score) return;
  const profileKey = `loanmatch.profile.${uid}.v1`;
  try {
    const raw = window.localStorage.getItem(profileKey);
    const stored = raw ? JSON.parse(raw) : {};
    const edited =
      stored?._userEdited && typeof stored._userEdited === "object" ? stored._userEdited : {};
    window.localStorage.setItem(
      profileKey,
      JSON.stringify({
        ...stored,
        creditScore: score,
        _userEdited: { ...edited, creditScore: true },
      }),
    );
  } catch {
    window.localStorage.setItem(
      profileKey,
      JSON.stringify({ creditScore: score, _userEdited: { creditScore: true } }),
    );
  }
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

function saveActiveLoansLocally(uid: string | null | undefined, loans: ActiveLoan[]) {
  const key = userScopedKey("activeLoans", uid);
  if (typeof window === "undefined") return;
  if (!key) return;
  const usable = dedupeActiveLoans(
    loans.filter((loan) => loan.bankName || loan.loanType || loan.emiAmount || loan.outstanding),
  );
  if (!usable.length) {
    window.localStorage.removeItem(key);
    return;
  }
  window.localStorage.setItem(
    key,
    JSON.stringify({ loans: usable, savedAt: new Date().toISOString() }),
  );
}

function saveScannedCibilLocally(
  uid: string | null | undefined,
  activeLoans: ActiveLoan[],
  cibilScore?: number | null,
) {
  if (typeof window === "undefined" || !uid) return;
  const key = `loanmatch.kyc.${uid}`;
  const scannedScore =
    cibilScore ?? activeLoans.find((loan) => loan.cibilScore)?.cibilScore ?? null;
  try {
    const raw = window.localStorage.getItem(key);
    const existing = raw ? JSON.parse(raw) : {};
    const existingExtra =
      existing?.extraData && typeof existing.extraData === "object" ? existing.extraData : {};
    window.localStorage.setItem(
      key,
      JSON.stringify({
        ...existing,
        ...(scannedScore ? { cibilScore: scannedScore } : {}),
        extraData: {
          ...existingExtra,
          ...(scannedScore ? { cibilScore: scannedScore } : {}),
          activeLoans,
        },
      }),
    );
  } catch {
    window.localStorage.setItem(
      key,
      JSON.stringify({
        ...(scannedScore ? { cibilScore: scannedScore } : {}),
        extraData: {
          ...(scannedScore ? { cibilScore: scannedScore } : {}),
          activeLoans,
        },
      }),
    );
  }
}

function readSavedBtLoan(uid?: string | null) {
  const key = userScopedKey("btLoan", uid);
  if (typeof window === "undefined" || !key) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function saveBtLoanLocally(
  uid: string | null | undefined,
  loan: ExtractedLoan | null,
  outstanding: number,
  currentRate: number,
  tenure: number,
) {
  const key = userScopedKey("btLoan", uid);
  if (typeof window === "undefined") return;
  if (!key) return;
  window.localStorage.setItem(
    key,
    JSON.stringify(buildBtProfilePayload(loan, { outstanding, currentRate, tenure })),
  );
}

async function saveScannedLoanToProfile(
  userId: string,
  loan: ExtractedLoan | null,
  values: { outstanding: number; currentRate: number; tenure: number },
  activeLoans: ActiveLoan[] = [],
) {
  const btLoan = buildBtProfilePayload(loan, values);
  saveBtLoanLocally(userId, loan, btLoan.outstanding, btLoan.roi, values.tenure);
  saveActiveLoansLocally(userId, activeLoans);
  saveScannedCibilLocally(userId, activeLoans, btLoan.cibilScore);
  if (!isSupabaseUuid(userId)) return;
  const { data: existing } = await supabase
    .from("kyc_submissions")
    .select("extra_data")
    .eq("user_id", userId)
    .maybeSingle();
  const extra = {
    ...((existing as any)?.extra_data && typeof (existing as any).extra_data === "object"
      ? (existing as any).extra_data
      : {}),
    btLoan,
    ...(btLoan.cibilScore ? { cibilScore: btLoan.cibilScore } : {}),
    ...(activeLoans.length ? { activeLoans } : {}),
  };
  const { error } = await supabase.from("kyc_submissions").upsert(
    {
      user_id: userId,
      cibil_score: btLoan.cibilScore,
      bank_name: btLoan.bankName || null,
      extra_data: extra,
    } as never,
    { onConflict: "user_id" },
  );
  if (error) throw error;
}

async function saveActiveLoansToProfile(
  userId: string,
  activeLoans: ActiveLoan[],
  cibilScore?: number | null,
) {
  saveActiveLoansLocally(userId, activeLoans);
  const scannedScore =
    cibilScore ?? activeLoans.find((loan) => loan.cibilScore)?.cibilScore ?? null;
  saveScannedCibilLocally(userId, activeLoans, scannedScore);
  if (!isSupabaseUuid(userId)) return;
  const { data: existing } = await supabase
    .from("kyc_submissions")
    .select("extra_data")
    .eq("user_id", userId)
    .maybeSingle();
  const extra = {
    ...((existing as any)?.extra_data && typeof (existing as any).extra_data === "object"
      ? (existing as any).extra_data
      : {}),
    activeLoans,
    ...(scannedScore ? { cibilScore: scannedScore } : {}),
  };
  const { error } = await supabase.from("kyc_submissions").upsert(
    {
      user_id: userId,
      ...(scannedScore ? { cibil_score: scannedScore } : {}),
      extra_data: extra,
    } as never,
    { onConflict: "user_id" },
  );
  if (error) throw error;
}

async function downloadBtSavingsPdf({
  extractedLoan,
  outstanding,
  currentRate,
  newRate,
  tenure,
  charges,
  result,
}: {
  extractedLoan: ExtractedLoan | null;
  outstanding: number;
  currentRate: number;
  newRate: number;
  tenure: number;
  charges: number;
  result: {
    currentEmi: number;
    newEmi: number;
    monthlySaving: number;
    grossSaving: number;
    netSaving: number;
    breakevenMonths: number;
  };
}) {
  const { default: jsPDF } = await import("jspdf");
  const doc = patchJsPdfText(new jsPDF({ unit: "pt", format: "a4" }));
  const left = 44;
  let y = 54;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text(pdfSafeText("Balance Transfer Savings Report"), left, y);
  y += 26;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(pdfSafeText(`Generated: ${new Date().toLocaleString()}`), left, y);
  y += 30;

  const rows = pdfSafeRows([
    ["Current bank", extractedLoan?.bankName || "Not captured"],
    ["CIBIL score", extractedLoan?.cibilScore ? String(extractedLoan.cibilScore) : "Not captured"],
    ["Outstanding", formatPdfINR(outstanding)],
    ["Current ROI", `${currentRate}% p.a.`],
    ["New ROI", `${newRate}% p.a.`],
    ["Remaining tenure", `${tenure} years`],
    ["Switching cost", formatPdfINR(charges)],
    ["Current EMI", formatPdfINR(result.currentEmi)],
    ["New EMI", formatPdfINR(result.newEmi)],
    ["Monthly saving", formatPdfINR(result.monthlySaving)],
    ["Gross saving", formatPdfINR(result.grossSaving)],
    ["Net saving", formatPdfINR(result.netSaving)],
    ["Break-even", result.breakevenMonths ? `${result.breakevenMonths} months` : "No saving"],
  ]);

  for (const [label, value] of rows) {
    doc.setFont("helvetica", "bold");
    doc.text(label, left, y);
    doc.setFont("helvetica", "normal");
    doc.text(value, 220, y);
    y += 22;
  }

  doc.setFontSize(9);
  doc.setTextColor(110);
  doc.text(
    pdfSafeText(
      "Indicative calculation only. Final savings depend on lender offer, charges, legal/valuation fees and approval.",
    ),
    left,
    y + 20,
    {
      maxWidth: 500,
    },
  );
  doc.save(`bt-savings-${Date.now()}.pdf`);
}

function pickLoan(scans: any[]): ExtractedLoan {
  const fallback: ExtractedLoan = {
    bankName: "",
    emiAmount: null,
    outstanding: null,
    tenureMonths: null,
    roi: null,
    cibilScore: null,
  };

  const candidates: ExtractedLoan[] = [];

  for (const scan of scans) {
    if (!scan) continue;
    const cibilScore = toNumber(scan.cibil_score);
    if (cibilScore) fallback.cibilScore = cibilScore;

    if (Array.isArray(scan.active_home_loans)) {
      for (const activeLoan of scan.active_home_loans) {
        if (!hasHomeLoanValue(activeLoan)) continue;
        const loan = {
          bankName: cleanBankName(cleanText(activeLoan?.bank_name)),
          emiAmount: toNumber(activeLoan?.emi_amount),
          outstanding: toNumber(activeLoan?.current_outstanding),
          tenureMonths: toNumber(activeLoan?.tenure_months),
          roi: pickRoi(
            activeLoan?.roi,
            activeLoan?.current_roi,
            activeLoan?.loan_roi,
            activeLoan?.interest_rate,
          ),
          cibilScore,
        };
        if (isCredibleExtractedHomeLoan(loan)) candidates.push(loan);
      }
    }

    const topLevelLoan = {
      bankName: cleanBankName(cleanText(scan.loan_bank_name)),
      emiAmount: toNumber(scan.loan_emi_amount),
      outstanding: toNumber(scan.loan_current_outstanding),
      tenureMonths: toNumber(scan.loan_tenure_months),
      roi: pickRoi(scan.loan_roi, scan.current_roi, scan.roi, scan.interest_rate),
      cibilScore,
    };
    if (isCredibleExtractedHomeLoan(topLevelLoan)) candidates.push(topLevelLoan);
  }

  const selected = candidates
    .filter(isCredibleExtractedHomeLoan)
    .map((loan) => ({
      ...loan,
      cibilScore: loan.cibilScore ?? fallback.cibilScore,
      score:
        (loan.outstanding ? Math.min(loan.outstanding / 100000, 100) : 0) +
        (loan.emiAmount ? 20 : 0) +
        (loan.bankName ? 15 : 0) +
        (loan.tenureMonths ? 10 : 0) +
        (loan.roi ? 5 : 0),
    }))
    .sort((a, b) => b.score - a.score)[0];

  return selected
    ? {
        bankName: selected.bankName,
        emiAmount: selected.emiAmount,
        outstanding: selected.outstanding,
        tenureMonths: selected.tenureMonths,
        roi: selected.roi,
        cibilScore: selected.cibilScore,
      }
    : fallback;
}

function collectActiveLoans(scans: any[], fallbackCibilScore?: number | null): ActiveLoan[] {
  const loans: ActiveLoan[] = [];

  for (const scan of scans) {
    if (!scan) continue;
    const cibilScore = toNumber(scan.cibil_score) ?? fallbackCibilScore ?? null;
    const scanLoans = [
      ...(Array.isArray(scan.active_loans) ? scan.active_loans : []),
      ...(Array.isArray(scan.active_home_loans) ? scan.active_home_loans : []),
    ];

    for (const activeLoan of scanLoans) {
      if (!hasActiveLoanValue(activeLoan)) continue;
      const loan = {
        bankName: cleanBankName(cleanText(activeLoan?.bank_name)),
        loanType: cleanText(activeLoan?.loan_type) || "Loan",
        accountStatus: cleanText(activeLoan?.account_status) || "active",
        emiAmount: toNumber(activeLoan?.emi_amount),
        outstanding: toNumber(activeLoan?.current_outstanding),
        tenureMonths: toNumber(activeLoan?.tenure_months),
        roi: pickRoi(
          activeLoan?.roi,
          activeLoan?.current_roi,
          activeLoan?.loan_roi,
          activeLoan?.interest_rate,
        ),
        cibilScore,
      };
      if (!isCredibleActiveLoan(loan)) continue;
      loans.push(loan);
    }
  }

  return dedupeActiveLoans(loans);
}

function dedupeActiveLoans(loans: ActiveLoan[]) {
  const seen = new Set<string>();
  return loans.filter((loan) => {
    const key = [
      normalizeName(loan.bankName),
      loan.loanType.toLowerCase().replace(/[^a-z0-9]/g, ""),
      loan.outstanding ?? "",
      loan.emiAmount ?? "",
    ].join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function hasActiveLoanValue(loan: any) {
  const status = cleanText(loan?.account_status).toLowerCase();
  const outstanding = toNumber(loan?.current_outstanding);
  const category = categoryForScannedLoanType(cleanText(loan?.loan_type));
  return (
    !status.includes("closed") &&
    !status.includes("settled") &&
    !status.includes("written") &&
    !status.includes("inactive") &&
    isVisibleScannedLoanCategory(category) &&
    hasCredibleOutstanding(category, outstanding)
  );
}

function hasHomeLoanValue(loan: any) {
  const type = cleanText(loan?.loan_type).toLowerCase();
  return (
    (type.includes("home") || type.includes("housing") || type.includes("property")) &&
    isCredibleRawLoan(loan)
  );
}

function isCredibleRawLoan(loan: any) {
  return (
    hasActiveLoanValue(loan) && isPlausibleLenderName(cleanBankName(cleanText(loan?.bank_name)))
  );
}

function isCredibleActiveLoan(loan: ActiveLoan) {
  const category = categoryForScannedLoanType(loan.loanType);
  return (
    isVisibleScannedLoanCategory(category) &&
    isPlausibleLenderName(loan.bankName) &&
    hasCredibleOutstanding(category, loan.outstanding)
  );
}

function isCredibleExtractedHomeLoan(loan: ExtractedLoan) {
  return isPlausibleLenderName(loan.bankName) && hasCredibleOutstanding("home", loan.outstanding);
}

function categoryForScannedLoanType(type?: string | null): ScannedLoanCategory {
  const normalized = cleanText(type)
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ");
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

function isVisibleScannedLoanCategory(category: ScannedLoanCategory) {
  return category === "home" || category === "personal" || category === "car";
}

function hasCredibleOutstanding(category: ScannedLoanCategory, outstanding?: number | null) {
  if (outstanding == null || outstanding <= 0) return false;
  if (category === "home") return outstanding >= 50000;
  if (category === "car") return outstanding >= 5000;
  if (category === "personal") return outstanding >= 1000;
  return false;
}

function isPlausibleLenderName(value?: string | null) {
  const cleaned = cleanText(value);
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

function pickBestBank(banks: Bank[], currentBank: string, score: number) {
  const current = normalizeName(currentBank);
  return [...banks]
    .filter(
      (bank) => normalizeName(bank.name) !== current && normalizeName(bank.shortName) !== current,
    )
    .sort((a, b) => effectiveRoi(a, score) - effectiveRoi(b, score))[0];
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const raw = String(value).toLowerCase();
  const multiplier = /\b(?:crore|cr)\b/.test(raw)
    ? 10000000
    : /\b(?:lakh|lac)\b/.test(raw)
      ? 100000
      : 1;
  const parsed = Number(raw.replace(/,/g, "").replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed * multiplier;
}

function normalizeRoi(value: number | null) {
  if (!value) return null;
  if (value > 0 && value < 25) return value;
  return null;
}

function pickRoi(...values: unknown[]) {
  for (const value of values) {
    const roi = normalizeRoi(toNumber(value));
    if (roi) return roi;
  }
  return null;
}

function cleanText(value: unknown) {
  return String(value ?? "").trim();
}

function normalizeName(value: string) {
  return value
    .toLowerCase()
    .replace(/\b(bank|ltd|limited|housing|finance|hfc)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function extractAccountBlocks(text: string) {
  const starts = [
    ...text.matchAll(/\b(?:Member Name|ACCOUNT DETAILS|Account Type|Credit Facility Type)\b/gi),
  ]
    .map((match) => {
      const anchor = match.index ?? 0;
      const prefix = text.slice(Math.max(0, anchor - 900), anchor);
      const previousMember = prefix.lastIndexOf("Member Name");
      const previousAccount = prefix.lastIndexOf("ACCOUNT DETAILS");
      const previousStart = Math.max(previousMember, previousAccount);
      return previousStart >= 0 ? anchor - prefix.length + previousStart : anchor;
    })
    .sort((a, b) => a - b);

  if (!starts.length) return [];

  const blocks: string[] = [];
  const uniqueStarts = [...new Set(starts)];
  for (let i = 0; i < uniqueStarts.length; i += 1) {
    const start = uniqueStarts[i];
    const next = uniqueStarts.find((candidate) => candidate > start + 260) ?? text.length;
    const block = text.slice(start, Math.min(next, start + 3200));
    if (detectLoanType(block, "")) blocks.push(block);
  }
  return blocks;
}

function extractLoanWindows(text: string) {
  const loanTypePattern =
    /loan against property|housing finance|housing loan|home loan|personal loan|credit card|used car loan|vehicle loan|auto loan|car loan|two wheeler loan|education loan|gold loan|business loan|consumer durable loan|consumer loan/gi;
  return [...text.matchAll(loanTypePattern)]
    .map((match) => {
      const index = match.index ?? 0;
      const prefix = text.slice(Math.max(0, index - 1200), index);
      const previousMember = prefix.lastIndexOf("Member Name");
      const previousAccount = prefix.lastIndexOf("ACCOUNT DETAILS");
      const previousStart = Math.max(previousMember, previousAccount);
      if (previousStart < 0) return "";
      const start = index - prefix.length + previousStart;
      const suffix = text.slice(index + 20, Math.min(text.length, index + 3200));
      const nextMember = suffix.search(/\bMember Name\b/i);
      const nextAccount = suffix.search(/\bACCOUNT DETAILS\b/i);
      const nextCandidates = [nextMember, nextAccount].filter((candidate) => candidate >= 260);
      const end = nextCandidates.length
        ? index + 20 + Math.min(...nextCandidates)
        : Math.min(text.length, start + 3200);
      return text.slice(start, end);
    })
    .filter(Boolean);
}

function extractLenderWindows(text: string) {
  const lenderPattern =
    /\b(?:HDFC|SBI|ICICI|AXIS|KOTAK|BAJAJ|TATA|ADITYA|PIRAMAL|PNB|CANARA|BARODA|IDFC|INDUSIND|YES BANK|FEDERAL|LIC)\b[ A-Z0-9.&()/-]{0,80}/gi;
  return [...text.matchAll(lenderPattern)]
    .map((match) => {
      const index = match.index ?? 0;
      const block = text.slice(Math.max(0, index - 900), Math.min(text.length, index + 2600));
      return hasAccountContext(block) && detectLoanType(block, "") ? block : "";
    })
    .filter(Boolean);
}

function hasAccountContext(block: string) {
  return /\b(?:Member Name|ACCOUNT DETAILS|Account Type|Credit Facility Type|Current Balance|Current Outstanding|Amount Outstanding|Date Opened|Date Closed|Ownership)\b/i.test(
    block,
  );
}

function detectLoanType(block: string, fallback: string) {
  const explicit =
    matchText(
      block,
      /(?:account type|credit facility type|type of loan)\s*[:\-]?\s*([A-Za-z][A-Za-z /-]{2,45})/i,
    ) ?? "";
  const source = `${explicit} ${fallback} ${block.slice(0, 900)}`.toLowerCase();
  const knownTypes = [
    "loan against property",
    "housing finance",
    "housing loan",
    "home loan",
    "personal loan",
    "credit card",
    "used car loan",
    "vehicle loan",
    "auto loan",
    "car loan",
    "two wheeler loan",
    "education loan",
    "gold loan",
    "business loan",
    "consumer loan",
    "consumer durable loan",
  ];
  return knownTypes.find((type) => source.includes(type)) ?? explicit.trim() ?? fallback;
}

function dedupeRawLoans(loans: any[]) {
  const seen = new Set<string>();
  return loans.filter((loan) => {
    const key = [
      normalizeName(cleanText(loan?.bank_name)),
      cleanText(loan?.loan_type)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, ""),
      toNumber(loan?.current_outstanding) ?? "",
      toNumber(loan?.emi_amount) ?? "",
    ].join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function dedupeBlocks(blocks: string[]) {
  const seen = new Set<string>();
  return blocks.filter((block) => {
    const key = block
      .slice(0, 400)
      .toLowerCase()
      .replace(/\s+/g, " ")
      .replace(/[^a-z0-9 ]/g, "")
      .trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function parseCibilText(text: string) {
  if (!text.trim()) return null;
  const normalized = text.replace(/\r/g, "\n").replace(/[ \t]+/g, " ");
  const score = extractCibilScore(normalized);
  const deepBlocks = dedupeBlocks([
    ...extractAccountBlocks(normalized),
    ...extractLoanWindows(normalized),
    ...extractLenderWindows(normalized),
  ]);
  const accountBlockLoans = deepBlocks
    .map((block) => parseLoanBlock(block, detectLoanType(block, "Loan")))
    .filter((loan: any) => isCredibleRawLoan(loan));
  const keywords = [
    ...normalized.matchAll(
      /home loan|housing loan|housing finance|property loan|loan against property|personal loan|used car loan|vehicle loan|auto loan|car loan|two wheeler loan|education loan|gold loan|business loan|credit card|consumer loan/gi,
    ),
  ];
  const keywordLoans = keywords
    .map((match) => {
      const index = match.index ?? 0;
      const memberStart = normalized.lastIndexOf("Member Name", index);
      const accountStart = normalized.lastIndexOf("ACCOUNT DETAILS", index);
      const previousStart = Math.max(memberStart, accountStart);
      if (previousStart < 0 || index - previousStart > 1400) return null;
      const start = Math.max(0, previousStart);
      const nextMember = normalized.indexOf("Member Name", index + 20);
      const nextAccount = normalized.indexOf("ACCOUNT DETAILS", index + 20);
      const nextStops = [nextMember, nextAccount].filter((n) => n > index);
      const end = nextStops.length
        ? Math.min(...nextStops)
        : Math.min(normalized.length, index + 2600);
      const block = normalized.slice(start, end);
      return parseLoanBlock(block, match[0]);
    })
    .filter(Boolean)
    .filter((loan: any) => isCredibleRawLoan(loan));

  const allLoans = dedupeRawLoans([...accountBlockLoans, ...keywordLoans]).sort(
    (a: any, b: any) => (b.current_outstanding ?? 0) - (a.current_outstanding ?? 0),
  );

  const homeLoans = allLoans.filter((loan: any) => hasHomeLoanValue(loan));
  const top = homeLoans[0] as any;
  return {
    cibil_score: score,
    loan_bank_name: top?.bank_name ?? null,
    loan_emi_amount: top?.emi_amount ?? null,
    loan_current_outstanding: top?.current_outstanding ?? null,
    loan_tenure_months: top?.tenure_months ?? null,
    loan_roi: top?.roi ?? null,
    active_home_loans: homeLoans,
    active_loans: allLoans,
    source: "local_text_parser",
  };
}

function parseLoanBlock(block: string, loanType: string) {
  const dateClosed = matchText(
    block,
    /Date Closed\s+([0-9]{1,2}\/[0-9]{1,2}\/[0-9]{2,4}|[0-9]{4}-[0-9]{2}-[0-9]{2})/i,
  );
  const facilityClosed =
    /Credit Facility Status\s+(closed|settled|written[\s-]?off|inactive)/i.test(block) ||
    /Account Status\s+(closed|settled|written[\s-]?off|inactive)/i.test(block);
  const status = dateClosed || facilityClosed ? "closed" : "active";
  const detectedLoanType = detectLoanType(block, loanType);
  const bankName =
    matchText(
      block,
      /(?:member name|institution|lender|credit grantor|bank name)\s*[:\-]?\s*([A-Z][A-Za-z0-9 .&()/-]{2,70})/i,
    ) ??
    matchText(
      block,
      /([A-Z][A-Za-z .&()/-]{2,70}(?:BANK|HDFC|SBI|ICICI|AXIS|BARODA|LIC|PNB|CANARA|KOTAK|BAJAJ|TATA|ADITYA|PIRAMAL)[A-Za-z .&()/-]*)/i,
    ) ??
    "";

  const currentOutstanding = matchAmount(block, [
    /(?:current balance|current outstanding|outstanding balance|balance outstanding|amount outstanding|current dues|total amount due|statement balance)\s*(?:around|approx(?:imately)?|about)?\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*(-?[0-9][0-9,. ]{0,24}[0-9]|-?[0-9])\s*(?:lakh|lac|crore|cr)?/i,
    /(?:current balance|current outstanding|outstanding balance|balance outstanding|amount outstanding)\s*(?:around|approx(?:imately)?|about)?\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([0-9][0-9,. ]{0,24}[0-9]|[0-9])\s*(?:lakh|lac|crore|cr)?/i,
  ]);
  const emiAmount = matchAmount(block, [
    /(?:emi amount|monthly emi|emi|scheduled monthly payment|monthly payment|installment amount|instalment amount)\s*(?:around|approx(?:imately)?|about)?\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([0-9][0-9,. ]{0,18}[0-9]|[0-9])\s*(?:lakh|lac|crore|cr)?(?:\/month| per month| monthly)?/i,
  ]);
  const tenureMonths = matchAmount(block, [
    /(?:remaining tenure|tenure|repayment tenure|number of installments|no\.? of installments|term)\s*[:\-]?\s*([0-9]{1,3})\s*(?:months|month|mos|m)?/i,
  ]);
  const roi = normalizeRoi(
    matchAmount(block, [
      /(?:current\s*)?(?:roi|rate\s*of\s*interest|interest\s*rate|annual\s*interest\s*rate)\s*(?:\(?\s*(?:p\.?a\.?|annual|%)\s*\)?)?\s*[:\-]?\s*([0-9]{1,2}(?:\.[0-9]{1,2})?)\s*%?/i,
      /(?:roi|rate\s*of\s*interest|interest\s*rate)\s*\([^)]*\)\s*[:\-]?\s*([0-9]{1,2}(?:\.[0-9]{1,2})?)\s*%?/i,
      /\b(?:roi|irr)\b\s*[:\-]?\s*([0-9]{1,2}(?:\.[0-9]{1,2})?)\s*%/i,
    ]),
  );

  return {
    bank_name: cleanBankName(bankName),
    loan_type: detectedLoanType,
    account_status: status,
    emi_amount: emiAmount,
    current_outstanding: currentOutstanding,
    tenure_months: tenureMonths,
    roi,
  };
}

function extractCibilScore(text: string) {
  const compact = text.replace(/\s+/g, " ");
  const direct =
    compact.match(/Your CIBIL Score is\s+([3-8]\d{2}|900)(?!\d)/i) ??
    compact.match(
      /(?:CIBIL\s+TransUnion\s+Score|CIBIL\s+Score)\s*[:\-]?\s*([3-8]\d{2}|900)(?!\d)/i,
    ) ??
    compact.match(/(?:Credit\s+Score|Bureau\s+Score)\s*[:\-]?\s*([3-8]\d{2}|900)(?!\d)/i) ??
    compact.match(
      /(?:CIBIL|credit|bureau|transunion|cir)\s*(?:score)?\s*(?:is|:|-)?\s*([3-8]\d{2}|900)(?!\d)/i,
    ) ??
    compact.match(/(?:score)\s*(?:is|:|-)\s*([3-8]\d{2}|900)(?!\d)/i);
  const directScore = scoreFromMatch(direct);
  if (directScore && directScore !== 300 && directScore !== 900) return directScore;

  const scoreLines = text
    .split(/\n+/)
    .filter((line) => /\b(?:cibil|credit score|score|transunion|cir)\b/i.test(line));
  const nearbyScores = scoreLines.flatMap((line) => extractScoreCandidates(line));
  const nearby = pickBestScoreCandidate(nearbyScores);
  if (nearby) return nearby;

  const scoreWindow =
    compact.match(/(?:cibil|credit|bureau|transunion|cir|score)[^A-Za-z0-9]{0,20}.{0,220}/i)?.[0] ??
    "";
  return pickBestScoreCandidate(extractScoreCandidates(scoreWindow));
}

function scoreFromMatch(match: RegExpMatchArray | null) {
  const score = match?.[1] ? Number(match[1]) : null;
  return score && score >= 300 && score <= 900 ? score : null;
}

function extractScoreCandidates(value: string) {
  return (value.match(/\b([3-8]\d{2}|900)\b/g) ?? [])
    .map(Number)
    .filter((score) => score >= 300 && score <= 900);
}

function pickBestScoreCandidate(candidates: number[]) {
  const realScores = candidates.filter((score) => score !== 300 && score !== 900);
  return realScores[0] ?? candidates[0] ?? null;
}

function matchText(text: string, pattern: RegExp) {
  const match = text.match(pattern);
  return match?.[1] ? match[1].replace(/\s+/g, " ").trim() : null;
}

function matchAmount(text: string, patterns: RegExp[]) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const unit = match[0].match(/\b(?:lakh|lac|crore|cr)\b/i)?.[0] ?? "";
    const rawValue = match[1] ?? match[0];
    const amount = toNumber(
      unit && !/\b(?:lakh|lac|crore|cr)\b/i.test(rawValue) ? `${rawValue} ${unit}` : rawValue,
    );
    if (amount !== null) return amount;
  }
  return null;
}

function cleanBankName(value: string) {
  const cleaned = value
    .replace(
      /\b(account|type|date|opened|current|balance|ownership|amount|emi|roi|cibil)\b.*$/i,
      "",
    )
    .replace(/\s+/g, " ")
    .trim();
  return isPlausibleLenderName(cleaned) ? cleaned : "";
}

function downloadJson(data: unknown, fileName: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function BtSuggestionCard({
  offer,
  selected,
  badge,
  currentEmi,
  outstanding,
  onApply,
  onCallback,
  onCompare,
}: {
  offer: BtOffer;
  selected: boolean;
  badge: string;
  currentEmi: number;
  outstanding: number;
  onApply: () => void;
  onCallback: () => void;
  onCompare: () => void;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const toggleDetails = () => setDetailsOpen((open) => !open);

  return (
    <article
      onClick={toggleDetails}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          toggleDetails();
        }
      }}
      tabIndex={0}
      aria-expanded={detailsOpen}
      className={`bt-offer-card w-full min-w-full shrink-0 snap-start cursor-pointer rounded-[1.4rem] border p-4 transition-smooth focus:outline-none focus:ring-2 focus:ring-primary/35 ${
        selected ? "bt-offer-selected" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <BankLogo bank={offer} size={44} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="truncate font-display text-lg font-bold">{offer.shortName}</h3>
              <span className="bt-offer-badge rounded-full px-2 py-0.5 text-[10px] font-bold">
                {badge}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {getBankTypeLabel(offer.bankType)} - ROI {offer.matchedRoi}% - FOIR {offer.foirPercent}%/{offer.foirLimitPct}% - {offer.stabilityType === "service" ? "Service" : "Business"} {formatVintageYears(offer.stabilityVintageYears)} / {formatVintageYears(offer.stabilityRequiredYears)}
            </p>
          </div>
        </div>
        <Link
          to="/onboarding"
          onClick={(event) => {
            event.stopPropagation();
            onApply();
          }}
          className="bt-offer-apply shrink-0 rounded-full px-4 py-2 text-sm font-bold text-primary-foreground"
        >
          Apply <ArrowRight className="ml-1 inline h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="bt-offer-save bank-offer-metric mt-4 rounded-2xl px-4 py-3 text-primary-foreground">
        <p className="text-[10px] uppercase tracking-wider opacity-75">Monthly save</p>
        <p className="mt-1 font-display text-2xl font-bold leading-none">
          {formatINR(offer.monthlySaving)}
        </p>
        <p className="mt-2 text-[11px] font-medium opacity-75">
          {detailsOpen ? "Details shown below" : "Tap card for EMI, fee & break-even"}
        </p>
      </div>

      {detailsOpen && (
        <div className="bt-offer-details mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2 text-sm">
            <Detail label="Lifetime save" value={formatINR(offer.netSaving)} />
            <Detail
              label="Break-even"
              value={offer.breakevenMonths ? `${offer.breakevenMonths} mo` : "No saving"}
            />
            <Detail label="New EMI" value={formatINR(offer.emi)} />
            <Detail label="Existing EMI" value={formatINR(currentEmi)} />
            <Detail label="FOIR" value={`${offer.foirPercent}% / ${offer.foirLimitPct}%`} />
            <Detail label="Vintage" value={`${formatVintageYears(offer.stabilityVintageYears)} / ${formatVintageYears(offer.stabilityRequiredYears)}`} />
            <Detail label="Tenure" value={`${offer.maxTenureYears} yrs`} />
            <Detail label="Processing fee" value={formatINR(offer.processingFee)} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Link
              to="/compare"
              search={{ bt: "1", amount: Math.round(outstanding) } as never}
              onClick={(event) => {
                event.stopPropagation();
                onCompare();
              }}
              className="bt-offer-secondary-action flex h-11 items-center justify-center rounded-2xl border px-3 text-xs font-bold"
            >
              Talk to Expert
            </Link>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onCallback();
              }}
              className="bt-offer-secondary-action flex h-11 items-center justify-center rounded-2xl border px-3 text-xs font-bold"
            >
              Call me back
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-background/70 px-3 py-2">
      <p className="truncate text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-0.5 truncate text-xs font-bold">{value}</p>
    </div>
  );
}

function EditableDetail({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  placeholder: string;
  type?: "text" | "number";
}) {
  return (
    <label className="active-loan-detail min-w-0 rounded-xl bg-background/70 px-3 py-2">
      <span className="block truncate text-[9px] uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="mt-0.5 w-full bg-transparent text-xs font-bold focus:outline-none"
      />
    </label>
  );
}
