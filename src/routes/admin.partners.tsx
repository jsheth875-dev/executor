import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { createPartnerAccount } from "@/lib/partner-account.functions";
import {
  BriefcaseBusiness,
  Eye,
  EyeOff,
  Loader2,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/partners")({
  component: AdminPartners,
});

type PartnerRow = {
  id: string;
  user_id: string | null;
  name: string;
  designation: string | null;
  location: string | null;
  mobile: string | null;
  active: boolean;
  created_at: string;
};

const emptyForm = {
  name: "",
  email: "",
  password: "",
  mobile: "",
  location: "",
  companyName: "",
};

function AdminPartners() {
  const [rows, setRows] = useState<PartnerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState(emptyForm);

  async function load() {
    setLoading(true);
    const { data, error } = await supabase
      .from("staff")
      .select("id, user_id, name, designation, location, mobile, active, created_at")
      .ilike("designation", "%partner%")
      .order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    setRows((data ?? []) as PartnerRow[]);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  function startCreate() {
    setForm(emptyForm);
    setShowPassword(false);
    setOpen(true);
  }

  async function savePartner(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      await createPartnerAccount({
        data: {
          name: form.name,
          email: form.email,
          password: form.password,
          mobile: form.mobile,
          location: form.location,
          companyName: form.companyName,
        },
        headers: session?.access_token
          ? { Authorization: `Bearer ${session.access_token}` }
          : undefined,
      });
      toast.success("Partner login created");
      setOpen(false);
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not create partner account";
      if (/service role key|not configured|SUPABASE_SERVICE_ROLE_KEY/i.test(message)) {
        await linkExistingUserAsPartner();
      } else {
        toast.error(message);
      }
    } finally {
      setSaving(false);
    }
  }

  async function linkExistingUserAsPartner() {
    const name = form.name.trim();
    const email = form.email.trim().toLowerCase();
    const mobile = form.mobile.trim();
    const location = form.location.trim();
    const companyName = form.companyName.trim();

    if (!name || !email || !mobile || !location) {
      toast.error("Fill partner name, email, mobile and location");
      return;
    }

    const { data: staffRow, error: staffError } = await supabase
      .from("staff")
      .insert({
        name,
        designation: companyName ? `Partner - ${companyName}` : "Partner",
        location,
        mobile,
        active: true,
      })
      .select("id")
      .single();
    if (staffError) {
      toast.error(staffError.message);
      return;
    }

    const staffId = (staffRow as { id: string }).id;
    const { error: linkError } = await supabase.rpc("link_staff_to_user", {
      _staff_id: staffId,
      _email: email,
    });
    if (linkError) {
      await supabase.from("staff").delete().eq("id", staffId);
      toast.error(
        /No user found/i.test(linkError.message)
          ? "Service key is missing, so I can only link an existing user. Ask partner to sign up first, then create partner again."
          : linkError.message,
      );
      return;
    }

    toast.success("Partner access linked to existing user. Use their existing password.");
    setOpen(false);
    await load();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Partners</h1>
          <p className="text-sm text-muted-foreground">
            Create partner login accounts for lead creation, analytics, and earnings.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={load} disabled={loading}>
            <RefreshCw className="mr-1.5 h-4 w-4" /> Refresh
          </Button>
          <Button onClick={startCreate}>
            <Plus className="mr-1.5 h-4 w-4" /> Create partner login
          </Button>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card px-4 py-3 text-sm">
        Partner login URL:{" "}
        <Link to="/partner-login" className="font-semibold text-primary">
          /partner-login
        </Link>
      </div>

      {loading ? (
        <div className="grid place-items-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
          <BriefcaseBusiness className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">No partner accounts yet.</p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((partner) => (
            <div key={partner.id} className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-display text-base font-bold">{partner.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {partner.designation ?? "Partner"}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    partner.active
                      ? "bg-emerald-500/10 text-emerald-600"
                      : "bg-secondary text-muted-foreground"
                  }`}
                >
                  {partner.active ? "Active" : "Inactive"}
                </span>
              </div>
              <div className="mt-3 space-y-1.5 text-xs text-muted-foreground">
                <p className="flex items-center gap-1.5">
                  <MapPin className="h-3 w-3" /> {partner.location ?? "No location"}
                </p>
                <p className="flex items-center gap-1.5">
                  <Phone className="h-3 w-3" /> {partner.mobile ?? "No mobile"}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form onSubmit={savePartner}>
            <DialogHeader>
              <DialogTitle>Create partner login</DialogTitle>
              <DialogDescription>
                This creates the email/password login and activates partner portal access.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 space-y-3">
              <div>
                <Label htmlFor="partner-name">Partner name</Label>
                <Input
                  id="partner-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Rajesh Jain"
                />
              </div>
              <div>
                <Label htmlFor="partner-company">Company name optional</Label>
                <Input
                  id="partner-company"
                  value={form.companyName}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  placeholder="ABC Finance Associates"
                />
              </div>
              <div>
                <Label htmlFor="partner-email">Login email</Label>
                <Input
                  id="partner-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="partner@example.com"
                />
              </div>
              <div>
                <Label htmlFor="partner-password">Password</Label>
                <div className="mt-1 flex items-center gap-2 rounded-md border border-input bg-background px-3 py-2">
                  <input
                    id="partner-password"
                    type={showPassword ? "text" : "password"}
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder="Minimum 6 characters"
                    className="w-full bg-transparent text-sm outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="text-muted-foreground hover:text-foreground"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div>
                <Label htmlFor="partner-mobile">Mobile</Label>
                <Input
                  id="partner-mobile"
                  value={form.mobile}
                  onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                  placeholder="+91 98765 43210"
                />
              </div>
              <div>
                <Label htmlFor="partner-location">Location</Label>
                <Input
                  id="partner-location"
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="Mumbai"
                />
              </div>
            </div>
            <DialogFooter className="mt-5">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="mr-1 h-4 w-4" />
                )}
                Create account
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
