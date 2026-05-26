import { Link, useLocation } from "@tanstack/react-router";
import { Home, Scale, Repeat2, Sparkles, User } from "lucide-react";
import { ReactNode } from "react";
import { AuthGate } from "./AuthGate";

const tabs = [
  { to: "/", label: "Home", icon: Home },
  { to: "/compare", label: "Compare", icon: Scale },
  { to: "/balance-transfer", label: "BT", icon: Repeat2 },
  { to: "/assistant", label: "AI", icon: Sparkles },
  { to: "/profile", label: "Profile", icon: User },
] as const;

export function MobileShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <AuthGate>
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-background">
      <main className="flex-1 pb-24">{children}</main>
      <nav className="fixed bottom-0 left-1/2 z-50 w-full max-w-md -translate-x-1/2 px-3 pb-3">
        <div className="glass shadow-glow flex items-center justify-between rounded-3xl px-2 py-2">
          {tabs.map((t) => {
            const active = pathname === t.to;
            const Icon = t.icon;
            return (
              <Link
                key={t.to}
                to={t.to}
                className={`relative flex flex-1 flex-col items-center gap-1 rounded-2xl px-2 py-2 transition-smooth ${
                  active ? "text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                {active && (
                  <span className="bg-gradient-primary absolute inset-0 -z-10 rounded-2xl shadow-soft" />
                )}
                <Icon className="h-5 w-5" strokeWidth={active ? 2.4 : 2} />
                <span className="text-[10px] font-medium">{t.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
    </AuthGate>
  );
}
