export type LocalApplication = {
  id: string;
  application_number: string;
  lead_number?: string | null;
  bank_id: string | null;
  loan_amount: number;
  status: string;
  created_at: string;
  local_only?: boolean;
};

const key = (uid: string) => `loanmatch.localApplication.${uid}`;

export function saveLocalApplication(uid: string | null | undefined, app: LocalApplication) {
  if (!uid || typeof window === "undefined") return;
  try {
    localStorage.setItem(key(uid), JSON.stringify(app));
  } catch {}
}

export function readLocalApplication(uid: string | null | undefined): LocalApplication | null {
  if (!uid || typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(key(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalApplication;
    if (!parsed?.application_number || !Number.isFinite(Number(parsed.loan_amount))) return null;
    return {
      ...parsed,
      loan_amount: Number(parsed.loan_amount) || 0,
      lead_number: parsed.lead_number ?? null,
      bank_id: parsed.bank_id ?? null,
      status: parsed.status || "submitted",
      created_at: parsed.created_at || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}
