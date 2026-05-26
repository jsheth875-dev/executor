export function clearBrowserUserData(userIds: (string | null | undefined)[]) {
  if (typeof window === "undefined") return;
  const ids = Array.from(new Set(userIds.filter(Boolean) as string[]));
  if (ids.length === 0) return;

  const exactKeys = ids.flatMap((uid) => [
    `loanmatch.kyc.${uid}`,
    `loanmatch.profile.${uid}.v1`,
    `loanmatch.journey.${uid}`,
    `loanmatch.onboarding.step.${uid}`,
    `loanmatch.onboarding.extra.${uid}`,
    `loanmatch.localApplication.${uid}`,
    `loanmatch.pendingFreshApply.${uid}`,
    `loanmatch.pendingBtApply.${uid}`,
    `loanmatch.activeLoans.${uid}`,
    `loanmatch.btLoan.${uid}`,
  ]);

  for (const key of exactKeys) window.localStorage.removeItem(key);

  for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
    const key = window.localStorage.key(i);
    if (!key?.startsWith("loanmatch.")) continue;
    if (ids.some((uid) => key.includes(uid))) window.localStorage.removeItem(key);
  }
}
