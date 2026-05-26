export type PendingFreshApplication = {
  bankId: string;
  bankName: string;
  bankShortName: string;
  bankColor: string;
  loanAmount: number;
  tenureYears: number;
  emi: number;
  roi: number;
  processingFee: number;
  savedAt: string;
};

const key = (uid?: string | null) => `loanmatch.pendingFreshApply.${uid || "guest"}`;

export function savePendingFreshApplication(
  uid: string | null | undefined,
  data: PendingFreshApplication,
) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key(uid), JSON.stringify(data));
  } catch {}
}

export function readPendingFreshApplication(uid?: string | null): PendingFreshApplication | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = uid ? localStorage.getItem(key(uid)) || localStorage.getItem(key()) : localStorage.getItem(key());
    return raw ? (JSON.parse(raw) as PendingFreshApplication) : null;
  } catch {
    return null;
  }
}

export function clearPendingFreshApplication(uid?: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (uid) localStorage.removeItem(key(uid));
    localStorage.removeItem(key());
  } catch {}
}
