import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2, Mail, ArrowRight, ShieldCheck } from "lucide-react";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({ meta: [{ title: "Forgot password — LoanMatch AI" }] }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) throw error;
      setSent(true);
      toast.success("Password reset link sent. Check your inbox.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send reset email");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-background">
      <header className="bg-gradient-hero relative overflow-hidden rounded-b-[2.5rem] px-6 pb-10 pt-16 text-white">
        <div className="glass mb-4 inline-flex items-center gap-2 rounded-full border-white/15 bg-white/10 px-3 py-1 text-xs">
          <ShieldCheck className="h-3.5 w-3.5" /> Secure reset
        </div>
        <h1 className="font-display text-3xl font-bold leading-tight">Forgot password?</h1>
        <p className="mt-2 text-sm text-white/75">
          Enter your account email and we'll send you a reset link.
        </p>
      </header>

      <section className="px-6 pt-8">
        {sent ? (
          <div className="space-y-4 rounded-2xl border border-border bg-card p-6 text-sm">
            <p className="font-semibold">Check your email</p>
            <p className="text-muted-foreground">
              We sent a password reset link to <span className="font-semibold text-foreground">{email}</span>. Open it to set a new password.
            </p>
            <Link to="/login" className="inline-flex items-center gap-2 text-sm font-semibold text-primary">
              Back to sign in <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <label className="block">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Email</span>
              <div className="mt-1 flex items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 shadow-sm">
                <Mail className="h-4 w-4 text-muted-foreground" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full bg-transparent text-base font-semibold focus:outline-none"
                />
              </div>
            </label>

            {error && <p className="text-xs font-medium text-destructive">{error}</p>}

            <button
              type="submit"
              disabled={busy}
              className="bg-gradient-primary shadow-glow flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-4 text-sm font-semibold text-primary-foreground transition-smooth disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : (<>Send reset link <ArrowRight className="h-4 w-4" /></>)}
            </button>

            <p className="text-center text-[11px] text-muted-foreground">
              Remember it? <Link to="/login" className="font-semibold text-primary">Sign in</Link>
            </p>
          </form>
        )}
      </section>
    </div>
  );
}
