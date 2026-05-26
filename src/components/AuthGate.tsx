import { useNavigate, useLocation } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth-store";
import { isOnboarded } from "@/lib/onboarding-store";
import { getJourney, setJourney, type Journey } from "@/lib/journey-store";
import { Loader2, ArrowRight, Home, TrendingDown, Sparkles } from "lucide-react";

export function AuthGate({
  children,
  requireAdmin = false,
  requireStaff = false,
}: {
  children: ReactNode;
  requireAdmin?: boolean;
  requireStaff?: boolean;
}) {
  const { user, isAuthenticated, isAdmin, isStaff, loading } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [redirectReady, setRedirectReady] = useState(false);

  useEffect(() => {
    if (loading || isAuthenticated) {
      setRedirectReady(false);
      return;
    }
    const timeout = window.setTimeout(() => setRedirectReady(true), 800);
    return () => window.clearTimeout(timeout);
  }, [loading, isAuthenticated]);

  useEffect(() => {
    if (loading) return;
    if (!isAuthenticated) {
      if (!redirectReady) return;
      navigate({ to: "/login", search: { redirect: pathname } as never });
      return;
    }
    if (requireAdmin && !isAdmin) {
      navigate({ to: "/" });
      return;
    }
    if (requireStaff && !isStaff && !isAdmin) {
      navigate({ to: "/" });
      return;
    }
    if (!requireAdmin && !requireStaff && isAdmin && pathname !== "/admin") {
      navigate({ to: "/admin" });
      return;
    }
    if (!requireAdmin && !requireStaff && !isAdmin && isStaff && pathname !== "/staff") {
      navigate({ to: "/staff" });
      return;
    }
    if (!requireAdmin && !requireStaff && !isStaff) {
      const journey = getJourney(user?.id);
      if (!journey) return; // render inline picker below — don't navigate
      const isApplyPath =
        pathname.startsWith("/bank/") || pathname === "/tracker";
      const needsOnboardingNow =
        journey === "fresh" ||
        (journey === "balance_transfer" && isApplyPath);
      if (
        needsOnboardingNow &&
        pathname !== "/onboarding" &&
        !isOnboarded(user?.id)
      ) {
        if (typeof window !== "undefined" && pathname.startsWith("/bank/")) {
          try {
            sessionStorage.setItem("loanmatch.pendingBankPath", pathname);
          } catch {}
        }
        navigate({ to: "/onboarding" });
      }
    }
  }, [loading, isAuthenticated, isAdmin, isStaff, requireAdmin, requireStaff, user, navigate, pathname, redirectReady]);

  const blocked =
    loading ||
    !isAuthenticated ||
    (requireAdmin && !isAdmin) ||
    (requireStaff && !isStaff && !isAdmin);

  if (blocked) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  // Force journey selection inline — cannot be skipped by route races
  const needsJourney =
    !requireAdmin && !requireStaff && !isAdmin && !isStaff && !getJourney(user?.id);
  if (needsJourney && user?.id) {
    return (
      <InlineJourneyPicker
        uid={user.id}
        onPicked={() => {
          if (typeof window !== "undefined") {
            window.location.assign("/");
          }
        }}
      />
    );
  }

  return <>{children}</>;
}

function InlineJourneyPicker({
  uid,
  onPicked,
}: {
  uid: string;
  onPicked: (j: Journey) => void;
}) {
  function pick(j: Journey) {
    setJourney(uid, j);
    onPicked(j);
  }
  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-background">
      <header className="bg-gradient-hero relative overflow-hidden rounded-b-[2.5rem] px-6 pb-10 pt-16 text-white">
        <button
          type="button"
          onClick={() => pick("fresh")}
          className="absolute right-5 top-6 rounded-full border border-white/25 bg-white/15 px-4 py-2 text-xs font-bold text-white shadow-soft backdrop-blur transition-smooth hover:bg-white/25"
        >
          Skip
        </button>
        <div className="glass mb-4 inline-flex items-center gap-2 rounded-full border-white/15 bg-white/10 px-3 py-1 text-xs">
          <Sparkles className="h-3.5 w-3.5" /> Personalised in 1 tap
        </div>
        <h1 className="font-display text-3xl font-bold leading-tight">
          What brings you in today?
        </h1>
        <p className="mt-2 text-sm text-white/75">
          Pick a journey — you can switch any time from the home page.
        </p>
      </header>
      <section className="space-y-4 px-6 pt-8">
        <button
          onClick={() => pick("fresh")}
          className="bg-card shadow-card group flex w-full items-center gap-4 rounded-3xl border border-border p-5 text-left transition-smooth hover:border-primary/50"
        >
          <div className="bg-gradient-primary grid h-14 w-14 place-items-center rounded-2xl text-primary-foreground shadow-soft">
            <Home className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-display text-lg font-bold">Fresh Home Loan</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              New purchase. Compare ROI & EMI across top banks.
            </p>
          </div>
          <ArrowRight className="h-5 w-5 text-muted-foreground transition-smooth group-hover:translate-x-1 group-hover:text-primary" />
        </button>
        <button
          onClick={() => pick("balance_transfer")}
          className="bg-card shadow-card group flex w-full items-center gap-4 rounded-3xl border border-border p-5 text-left transition-smooth hover:border-primary/50"
        >
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-success/15 text-success">
            <TrendingDown className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-display text-lg font-bold">Balance Transfer</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Already have a home loan? Upload CIBIL & save lakhs.
            </p>
          </div>
          <ArrowRight className="h-5 w-5 text-muted-foreground transition-smooth group-hover:translate-x-1 group-hover:text-primary" />
        </button>
      </section>
    </div>
  );
}
