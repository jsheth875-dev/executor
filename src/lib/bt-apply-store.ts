export type PendingBtApplication = {
  bankId: string;
  bankName: string;
  bankShortName: string;
  bankColor: string;
  outstanding: number;
  tenureYears: number;
  emi: number;
  matchedRoi: number;
  processingFee: number;
  monthlySaving: number;
  currentBankName: string;
  currentRoi: number;
  currentEmi: number;
  cibilScore: number | null;
  savedAt: string;
};

const key = (uid?: string | null) => `loanmatch.pendingBtApply.${uid || "guest"}`;

export function savePendingBtApplication(
  uid: string | null | undefined,
  data: PendingBtApplication,
) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key(uid), JSON.stringify(data));
  } catch {}
}

export function readPendingBtApplication(uid?: string | null): PendingBtApplication | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = uid ? localStorage.getItem(key(uid)) : localStorage.getItem(key());
    return raw ? (JSON.parse(raw) as PendingBtApplication) : null;
  } catch {
    return null;
  }
}

export function clearPendingBtApplication(uid?: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (uid) localStorage.removeItem(key(uid));
    localStorage.removeItem(key());
  } catch {}
}
