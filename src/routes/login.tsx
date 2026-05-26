import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { getJourney } from "@/lib/journey-store";
import { signOut, useAuth } from "@/lib/auth-store";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2, Phone, Sparkles, ArrowRight, Mail, Lock, Eye, EyeOff } from "lucide-react";
import { sendOtp, confirmOtp, updateProfile, type ConfirmationResult } from "@/lib/firebase";

export const Route = createFileRoute("/login")({
  validateSearch: (s: Record<string, unknown>) => ({
    redirect: typeof s.redirect === "string" ? s.redirect : "/",
    switchAccount: s.switchAccount === "1" || s.switchAccount === true,
  }),
  head: () => ({ meta: [{ title: "Sign in - LoanMatch AI" }] }),
  component: LoginPage,
});

function normalizePhone(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+91${digits.slice(1)}`;
  if (digits.length >= 11 && digits.startsWith("91")) return `+${digits}`;
  if (value.startsWith("+")) return value;
  return `+${digits}`;
}

function withTimeout<T>(promise: Promise<T>, message: string, ms = 15000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error(message)), ms);
    promise
      .then(resolve)
      .catch(reject)
      .finally(() => window.clearTimeout(timeout));
  });
}

function LoginPage() {
  const navigate = useNavigate();
  const { redirect, switchAccount } = Route.useSearch();
  const { user, isAuthenticated, isAdmin, isStaff, loading } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [authMethod, setAuthMethod] = useState<"phone" | "email">("phone");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const flash = sessionStorage.getItem("flash");
    if (flash) {
      toast.success(flash);
      sessionStorage.removeItem("flash");
    }
  }, []);

  useEffect(() => {
    if (switchAccount && isAuthenticated) {
      signOut().finally(() => {
        navigate({ to: "/login", replace: true });
      });
      return;
    }
    if (loading || !isAuthenticated || !user?.id) return;
    if (isAdmin) {
      navigate({ to: "/admin", replace: true });
      return;
    }
    if (isStaff) {
      navigate({ to: "/staff", replace: true });
      return;
    }
    navigate({ to: getUserDestination(user.id), replace: true });
  }, [loading, isAuthenticated, isAdmin, isStaff, user?.id, navigate, switchAccount]);

  function getUserDestination(userId: string) {
    const safeRedirect = redirect && redirect !== "/" && redirect !== "/login" ? redirect : null;
    if (safeRedirect) return safeRedirect;
    const journey = getJourney(userId);
    return journey === "balance_transfer" ? "/loans" : journey === "fresh" ? "/" : "/journey";
  }

  async function getEmailUserDestination(userId: string) {
    try {
      const [{ data: adminRole }, { data: staffRow }] = await withTimeout(
        Promise.all([
          supabase
            .from("user_roles")
            .select("role")
            .eq("user_id", userId)
            .eq("role", "admin")
            .maybeSingle(),
          supabase
            .from("staff")
            .select("id, active")
            .eq("user_id", userId)
            .eq("active", true)
            .maybeSingle(),
        ]),
        "Login role check is taking too long. Please check Supabase/Vercel environment keys.",
      );
      if (adminRole) return "/admin";
      if (staffRow) return "/staff";
    } catch (error) {
      console.warn("[Login] Role lookup failed; continuing as normal user.", error);
    }
    return getUserDestination(userId);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);

    if (authMethod === "email") {
      await submitEmail();
      setBusy(false);
      return;
    }

    const phoneNumber = normalizePhone(phone);
    if (!phoneNumber || !/^[+]?[0-9]{10,15}$/.test(phoneNumber)) {
      setError("Enter a valid mobile number.");
      setBusy(false);
      return;
    }

    try {
      if (!otpSent) {
        const result = await sendOtp(phoneNumber);
        setConfirmationResult(result);
        setOtpSent(true);
        setMessage(`OTP sent to ${phoneNumber}. Enter the code to continue.`);
        return;
      }

      if (!code.trim()) {
        setError("Enter the OTP sent to your mobile number.");
        return;
      }

      if (!confirmationResult) {
        throw new Error("OTP session expired. Please resend the code.");
      }

      const credential = await confirmOtp(confirmationResult, code.trim());
      const firebaseUser = credential.user;
      if (!firebaseUser) throw new Error("Unable to verify login.");

      if (mode === "signup" && name.trim()) {
        await updateProfile(name.trim());
      }

      navigate({ to: getUserDestination(firebaseUser.uid) });
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitEmail() {
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (mode === "signup" && !name.trim()) {
      setError("Enter your full name.");
      return;
    }

    try {
      if (mode === "signup") {
        const fullName = name.trim();
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: { full_name: fullName },
            emailRedirectTo: `${window.location.origin}/login`,
          },
        });
        if (signUpError) throw signUpError;

        if (data.user?.id && data.session) {
          await supabase.from("profiles").upsert({
            id: data.user.id,
            email: cleanEmail,
            full_name: fullName,
          });
          navigate({ to: await getEmailUserDestination(data.user.id) });
          return;
        }

        setMessage("Account created. Please check your email to confirm, then sign in.");
        return;
      }

      const { data, error: signInError } = await withTimeout(
        supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        }),
        "Login is taking too long. Please check internet connection and Supabase keys.",
      );
      if (signInError) throw signInError;

      if (data.user?.id) {
        await supabase.from("profiles").upsert({
          id: data.user.id,
          email: cleanEmail,
          full_name:
            (data.user.user_metadata?.full_name as string | undefined) ?? cleanEmail.split("@")[0],
        });
        navigate({ to: await getEmailUserDestination(data.user.id) });
      }
    } catch (err) {
      setError(getSupabaseErrorMessage(err));
    }
  }

  function getFirebaseErrorMessage(err: unknown) {
    const maybe = err as { code?: string; message?: string };
    switch (maybe.code) {
      case "auth/billing-not-enabled":
        return "Firebase phone authentication requires billing to be enabled for this project. Enable billing in Firebase or use a test phone number in the Firebase console.";
      case "auth/invalid-phone-number":
        return "Enter a valid mobile number in international format.";
      case "auth/missing-phone-number":
        return "Mobile number is required to send the OTP.";
      case "auth/quota-exceeded":
        return "Too many requests. Please try again later.";
      case "auth/too-many-requests":
        return "Too many attempts. Please wait and try again.";
      case "auth/network-request-failed":
        return "Network error. Ensure you're on HTTPS and check your internet connection. Firebase requires secure connections.";
      default:
        return maybe.message ?? "Authentication failed";
    }
  }

  function getSupabaseErrorMessage(err: unknown) {
    const maybe = err as { message?: string; status?: number };
    if (/invalid login credentials/i.test(maybe.message ?? "")) return "Invalid email or password.";
    if (/email not confirmed/i.test(maybe.message ?? ""))
      return "Please confirm your email before signing in.";
    return maybe.message ?? "Email authentication failed";
  }

  function resetFlow(nextMethod = authMethod) {
    setError(null);
    setMessage(null);
    setOtpSent(false);
    setCode("");
    setConfirmationResult(null);
    setShowPassword(false);
    setAuthMethod(nextMethod);
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-background">
      <header className="bg-gradient-hero relative overflow-hidden rounded-b-[2.5rem] px-6 pb-10 pt-14 text-white">
        <div className="login-grid" />
        <div className="login-scan-line" />
        <div className="login-panel relative z-10">
          <div className="login-trend-title font-display text-[30px] font-extrabold leading-tight tracking-normal">
            AI Based Home Loan at your Door step
          </div>
          <div className="login-trend-subtitle mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-extrabold">
            <Sparkles className="h-3.5 w-3.5" /> 1st Time in India
          </div>
          <h1 className="mt-6 font-display text-xl font-bold leading-tight tracking-normal">
            {mode === "signup" ? "Create your account" : "Welcome back"}
          </h1>
          <p className="mt-2 text-sm text-white/75">
            {mode === "signup"
              ? "Sign up to unlock AI-matched home loans."
              : "Sign in to continue your home loan journey."}
          </p>
        </div>
      </header>

      <section className="px-6 pt-8">
        <form onSubmit={submit} className="space-y-4">
          {mode === "signup" && (
            <Field label="Full name">
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Rohan Sharma"
                className="w-full bg-transparent text-base font-semibold focus:outline-none"
              />
            </Field>
          )}

          <div className="grid grid-cols-2 gap-2 rounded-2xl border border-border bg-card p-1 shadow-sm">
            <button
              type="button"
              onClick={() => resetFlow("phone")}
              className={`inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold transition-smooth ${
                authMethod === "phone"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-accent/50"
              }`}
            >
              <Phone className="h-4 w-4" /> Phone
            </button>
            <button
              type="button"
              onClick={() => resetFlow("email")}
              className={`inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold transition-smooth ${
                authMethod === "email"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-accent/50"
              }`}
            >
              <Mail className="h-4 w-4" /> Email
            </button>
          </div>

          {authMethod === "phone" ? (
            <>
              <Field
                label="Mobile number"
                icon={<Phone className="h-4 w-4 text-muted-foreground" />}
              >
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full bg-transparent text-base font-semibold focus:outline-none"
                />
              </Field>

              {otpSent && (
                <Field label="OTP code">
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Enter OTP"
                    className="w-full bg-transparent text-base font-semibold focus:outline-none"
                  />
                </Field>
              )}
            </>
          ) : (
            <>
              <Field label="Email" icon={<Mail className="h-4 w-4 text-muted-foreground" />}>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full bg-transparent text-base font-semibold focus:outline-none"
                />
              </Field>
              <Field label="Password" icon={<Lock className="h-4 w-4 text-muted-foreground" />}>
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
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
              {mode === "signin" && (
                <div className="text-right">
                  <Link to="/forgot-password" className="text-xs font-semibold text-primary">
                    Forgot password?
                  </Link>
                </div>
              )}
            </>
          )}

          {message && <p className="text-sm text-success">{message}</p>}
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
                {authMethod === "email"
                  ? mode === "signup"
                    ? "Create account"
                    : "Sign in with email"
                  : otpSent
                    ? "Verify code"
                    : "Send OTP"}{" "}
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>

          <div className="relative py-2">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-border" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-3 text-[11px] uppercase tracking-wider text-muted-foreground">
                or
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setMode(mode === "signup" ? "signin" : "signup");
              resetFlow();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-primary bg-background px-4 py-4 text-sm font-semibold text-primary transition-smooth hover:bg-primary/5"
          >
            {mode === "signup" ? "Already registered? Sign in" : "New user? Sign up"}
          </button>

          <p className="text-center text-[11px] text-muted-foreground">
            By continuing you agree to our Terms & Privacy Policy.
          </p>
          <p className="text-center text-[11px] text-muted-foreground">
            Admin?{" "}
            <Link to="/admin-login" className="font-semibold text-primary">
              Sign in as admin
            </Link>
          </p>
          <p className="text-center text-[11px] text-muted-foreground">
            Partner?{" "}
            <Link to="/partner-login" className="font-semibold text-primary">
              Sign in as partner
            </Link>
          </p>
        </form>
        <div id="recaptcha-container" />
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
