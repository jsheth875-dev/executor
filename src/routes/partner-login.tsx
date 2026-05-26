import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-store";
import { Loader2, Mail, Lock, Handshake, ArrowRight, Eye, EyeOff } from "lucide-react";

export const Route = createFileRoute("/partner-login")({
  head: () => ({ meta: [{ title: "Partner sign in - LoanMatch AI" }] }),
  component: PartnerLoginPage,
});

function PartnerLoginPage() {
  const navigate = useNavigate();
  const { isAuthenticated, loading } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (!loading && isAuthenticated) navigate({ to: "/partner" });
  }, [loading, isAuthenticated, navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { data, error: signErr } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (signErr) throw signErr;
      const { data: staffRow } = await supabase
        .from("staff")
        .select("id, active, designation")
        .eq("user_id", data.user.id)
        .eq("active", true)
        .maybeSingle();
      if (!staffRow || !/partner/i.test(staffRow.designation ?? "")) {
        await supabase.auth.signOut();
        throw new Error("This account does not have partner access. Please contact admin.");
      }
      navigate({ to: "/partner" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Partner authentication failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-background">
      <header className="relative overflow-hidden rounded-b-[2.5rem] bg-gradient-hero px-6 pb-10 pt-16 text-white">
        <div className="glass mb-4 inline-flex items-center gap-2 rounded-full border-white/15 bg-white/10 px-3 py-1 text-xs">
          <Handshake className="h-3.5 w-3.5" /> Partner access
        </div>
        <h1 className="font-display text-3xl font-bold leading-tight">Partner sign in</h1>
        <p className="mt-2 text-sm text-white/75">
          Create leads, track cases, and view earnings from one dashboard.
        </p>
      </header>

      <section className="px-6 pt-8">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Partner email" icon={<Mail className="h-4 w-4 text-muted-foreground" />}>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="partner@example.com"
              className="w-full bg-transparent text-base font-semibold focus:outline-none"
            />
          </Field>
          <Field label="Password" icon={<Lock className="h-4 w-4 text-muted-foreground" />}>
            <input
              type={showPassword ? "text" : "password"}
              required
              minLength={6}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="w-full bg-transparent text-base font-semibold focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="text-muted-foreground hover:text-foreground"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </Field>

          <div className="flex justify-end">
            <Link
              to="/forgot-password"
              className="text-xs font-semibold text-primary hover:underline"
            >
              Forgot password?
            </Link>
          </div>

          {error && <p className="text-xs font-medium text-destructive">{error}</p>}

          <button
            type="submit"
            disabled={busy}
            className="bg-gradient-primary shadow-glow flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-4 text-sm font-semibold text-primary-foreground transition-smooth disabled:opacity-60"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                Sign in to partner portal <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>

          <p className="text-center text-[11px] text-muted-foreground">
            Customer?{" "}
            <Link to="/login" className="font-semibold text-primary">
              User sign in
            </Link>{" "}
            | Admin?{" "}
            <Link to="/admin-login" className="font-semibold text-primary">
              Admin sign in
            </Link>
          </p>
        </form>
      </section>
    </div>
  );
}

function Field({
  label,
  icon,
  children,
}: {
  label: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
      <div className="mt-1 flex items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 shadow-sm">
        {icon}
        {children}
      </div>
    </label>
  );
}
