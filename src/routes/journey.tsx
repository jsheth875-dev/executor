import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { signOut, useAuth } from "@/lib/auth-store";
import { getJourney, setJourney, type Journey } from "@/lib/journey-store";
import { ArrowRight, Home, TrendingDown, Loader2, Sparkles } from "lucide-react";

export const Route = createFileRoute("/journey")({
  head: () => ({ meta: [{ title: "Choose your journey — LoanMatch AI" }] }),
  component: JourneyPage,
});

function JourneyPage() {
  const { user, isAuthenticated, isAdmin, isStaff, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (loading) return;
    if (!isAuthenticated) {
      navigate({ to: "/login", search: { redirect: "/journey" } as never });
      return;
    }
    if (isAdmin) {
      navigate({ to: "/admin" });
      return;
    }
    if (isStaff) {
      navigate({ to: "/staff" });
      return;
    }
    const existing = getJourney(user?.id);
    if (existing) {
      navigate({ to: existing === "balance_transfer" ? "/loans" : "/" });
    }
  }, [loading, isAuthenticated, isAdmin, isStaff, user?.id, navigate]);

  function pick(j: Journey) {
    if (!user?.id) return;
    setJourney(user.id, j);
    navigate({ to: j === "balance_transfer" ? "/loans" : "/" });
  }

  if (loading || !isAuthenticated) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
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
        <h1 className="font-display text-3xl font-bold leading-tight">What brings you in today?</h1>
        <p className="mt-2 text-sm text-white/75">
          Pick a journey — you can switch any time from your profile.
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

        <p className="pt-4 text-center text-[11px] text-muted-foreground">
          <Link
            to="/login"
            search={{ switchAccount: "1" } as never}
            onClick={(event) => {
              event.preventDefault();
              signOut().finally(() => navigate({ to: "/login" }));
            }}
            className="font-semibold text-primary"
          >
            Use a different account
          </Link>
        </p>
      </section>
    </div>
  );
}
