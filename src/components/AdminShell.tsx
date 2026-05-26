import { Link, Outlet, useLocation } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { AuthGate } from "@/components/AuthGate";
import { signOut } from "@/lib/auth-store";
import {
  LayoutDashboard,
  Users,
  Building2,
  ClipboardList,
  LogOut,
  ShieldCheck,
  Menu,
  X,
  UserCog,
  ListChecks,
  BriefcaseBusiness,
} from "lucide-react";

const nav: { to: string; label: string; icon: typeof LayoutDashboard; exact?: boolean }[] = [
  { to: "/admin", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { to: "/admin/users", label: "Users & KYC", icon: Users },
  { to: "/admin/banks", label: "Loan Offers", icon: Building2 },
  { to: "/admin/applications", label: "Leads", icon: ClipboardList },
  { to: "/admin/onboarding", label: "Onboarding", icon: ListChecks },
  { to: "/admin/partners", label: "Partners", icon: BriefcaseBusiness },
  { to: "/admin/staff", label: "Staff", icon: UserCog },
  { to: "/admin/roles", label: "Admin Roles", icon: ShieldCheck },
];

export function AdminShell() {
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  // Auto-close menu on route change
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  return (
    <AuthGate requireAdmin>
      <div className="min-h-screen bg-background">
        <header className="border-b border-border bg-card">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 md:px-6 md:py-4">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setMenuOpen(true)}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-secondary md:hidden"
                aria-label="Open menu"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="bg-gradient-primary grid h-9 w-9 place-items-center rounded-xl font-display text-sm font-bold text-primary-foreground">
                LM
              </div>
              <div>
                <p className="font-display text-base font-bold leading-none md:text-lg">
                  Admin Console
                </p>
                <p className="text-[11px] text-muted-foreground">LoanMatch AI</p>
              </div>
            </div>
            <button
              onClick={() => signOut().then(() => (window.location.href = "/login"))}
              className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-secondary"
            >
              <LogOut className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        {/* Mobile slide-out menu */}
        {menuOpen && (
          <div className="fixed inset-0 z-50 md:hidden">
            <div className="absolute inset-0 bg-black/50" onClick={() => setMenuOpen(false)} />
            <aside className="absolute left-0 top-0 h-full w-72 max-w-[80%] bg-card shadow-xl animate-in slide-in-from-left">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <p className="font-display text-base font-bold">Menu</p>
                <button
                  onClick={() => setMenuOpen(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-secondary"
                  aria-label="Close menu"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav className="space-y-1 p-3">
                {nav.map((n) => {
                  const active = n.exact ? pathname === n.to : pathname.startsWith(n.to);
                  const Icon = n.icon;
                  return (
                    <Link
                      key={n.to}
                      to={n.to}
                      className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-smooth ${
                        active
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {n.label}
                    </Link>
                  );
                })}
              </nav>
            </aside>
          </div>
        )}

        <div className="mx-auto flex max-w-7xl gap-6 px-6 py-6">
          <aside className="hidden w-56 shrink-0 md:block">
            <nav className="space-y-1">
              {nav.map((n) => {
                const active = n.exact ? pathname === n.to : pathname.startsWith(n.to);
                const Icon = n.icon;
                return (
                  <Link
                    key={n.to}
                    to={n.to}
                    className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-smooth ${
                      active
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {n.label}
                  </Link>
                );
              })}
            </nav>
          </aside>
          <main className="flex-1 min-w-0">
            <Outlet />
          </main>
        </div>
      </div>
    </AuthGate>
  );
}
