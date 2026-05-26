export type Journey = "fresh" | "balance_transfer";

const key = (uid: string) => `loanmatch.journey.${uid}`;

export function getJourney(uid: string | null | undefined): Journey | null {
  if (!uid || typeof window === "undefined") return null;
  try {
    const v = localStorage.getItem(key(uid));
    return v === "fresh" || v === "balance_transfer" ? v : null;
  } catch {
    return null;
  }
}

export function setJourney(uid: string, j: Journey) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key(uid), j);
  } catch {}
}

export function clearJourney(uid: string) {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(key(uid));
  } catch {}
}
