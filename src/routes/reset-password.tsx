import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2, Lock, ArrowRight, ShieldCheck, Eye, EyeOff } from "lucide-react";

export const Route = createFileRoute("/reset-password")({
  head: () => ({ meta: [{ title: "Reset password — LoanMatch AI" }] }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Supabase recovery link signs the user in via hash; wait for session
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") setReady(true);
    });
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) setReady(true);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 6) return setError("Password must be at least 6 characters");
    if (password !== confirm) return setError("Passwords do not match");
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      toast.success("Password updated. Please sign in.");
      await supabase.auth.signOut();
      navigate({ to: "/login" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update password");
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
        <h1 className="font-display text-3xl font-bold leading-tight">Set a new password</h1>
        <p className="mt-2 text-sm text-white/75">Choose a strong password you haven't used before.</p>
      </header>

      <section className="px-6 pt-8">
        {!ready ? (
          <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
            Validating reset link… If nothing happens, request a new link from{" "}
            <Link to="/forgot-password" className="font-semibold text-primary">Forgot password</Link>.
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <PasswordField
              label="New password"
              value={password}
              onChange={setPassword}
              show={showPassword}
              onToggle={() => setShowPassword((v) => !v)}
            />
            <PasswordField
              label="Confirm password"
              value={confirm}
              onChange={setConfirm}
              show={showPassword}
              onToggle={() => setShowPassword((v) => !v)}
            />

            {error && <p className="text-xs font-medium text-destructive">{error}</p>}

            <button
              type="submit"
              disabled={busy}
              className="bg-gradient-primary shadow-glow flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-4 text-sm font-semibold text-primary-foreground transition-smooth disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : (<>Update password <ArrowRight className="h-4 w-4" /></>)}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}

function PasswordField({
  label, value, onChange, show, onToggle,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  show: boolean;
  onToggle: () => void;
}) {
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
      <div className="mt-1 flex items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 shadow-sm">
        <Lock className="h-4 w-4 text-muted-foreground" />
        <input
          type={show ? "text" : "password"}
          required
          minLength={6}
          autoComplete="new-password"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="••••••••"
          className="w-full bg-transparent text-base font-semibold focus:outline-none"
        />
        <button
          type="button"
          onClick={onToggle}
          aria-label={show ? "Hide password" : "Show password"}
          className="text-muted-foreground hover:text-foreground"
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </label>
  );
}
