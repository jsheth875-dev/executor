import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  ShieldCheck,
  ShieldOff,
  Loader2,
  Search,
  Upload,
  Download,
  UserCog,
  UserMinus,
  BriefcaseBusiness,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth-store";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

type Profile = { id: string; email: string | null; full_name: string | null; created_at: string };
type RoleRow = { id: string; user_id: string; role: "admin" | "user" };
type StaffRow = { id: string; user_id: string | null; name: string; active: boolean };

export const Route = createFileRoute("/admin/roles")({
  component: AdminRoles,
});

function AdminRoles() {
  const { user } = useAuth();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");

  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [staffDialog, setStaffDialog] = useState<Profile | null>(null);
  const [staffMode, setStaffMode] = useState<"staff" | "partner">("staff");
  const [staffForm, setStaffForm] = useState({ designation: "", location: "", mobile: "" });
  const [staffSaving, setStaffSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    const [{ data: p }, { data: r }, { data: s }] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, email, full_name, created_at")
        .order("created_at", { ascending: false }),
      supabase.from("user_roles").select("id, user_id, role"),
      supabase.from("staff").select("id, user_id, name, active"),
    ]);
    setProfiles((p ?? []) as Profile[]);
    setRoles((r ?? []) as RoleRow[]);
    setStaff((s ?? []) as StaffRow[]);
    setSelected(new Set());
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const isAdmin = (uid: string) => roles.some((r) => r.user_id === uid && r.role === "admin");
  const staffOf = (uid: string) => staff.find((s) => s.user_id === uid && s.active) ?? null;

  const openMakeStaff = (p: Profile) => {
    setStaffMode("staff");
    setStaffForm({ designation: "Loan Officer", location: "", mobile: "" });
    setStaffDialog(p);
  };

  const openMakePartner = (p: Profile) => {
    setStaffMode("partner");
    setStaffForm({ designation: "Partner", location: "", mobile: "" });
    setStaffDialog(p);
  };

  const saveStaff = async () => {
    if (!staffDialog) return;
    if (!staffForm.designation.trim() || !staffForm.location.trim() || !staffForm.mobile.trim()) {
      return toast.error("Fill designation, location and mobile");
    }
    setStaffSaving(true);
    // Check DB for any active staff record already linked to this user
    const { data: dupes, error: dupErr } = await supabase
      .from("staff")
      .select("id, name")
      .eq("user_id", staffDialog.id)
      .eq("active", true);
    if (dupErr) {
      setStaffSaving(false);
      return toast.error(dupErr.message);
    }
    const existing = (dupes ?? [])[0] ?? null;
    const payload = {
      name: staffDialog.full_name ?? staffDialog.email ?? "Staff",
      designation: staffMode === "partner" ? "Partner" : staffForm.designation.trim(),
      location: staffForm.location.trim(),
      mobile: staffForm.mobile.trim(),
      active: true,
      user_id: staffDialog.id,
    };
    const res = existing
      ? await supabase.from("staff").update(payload).eq("id", existing.id)
      : await supabase.from("staff").insert(payload);
    setStaffSaving(false);
    if (res.error) {
      const msg =
        res.error.code === "23505" || /duplicate|unique/i.test(res.error.message)
          ? "This user is already assigned as staff."
          : res.error.message;
      return toast.error(msg);
    }
    toast.success(staffMode === "partner" ? "Assigned as partner" : "Assigned as staff");
    setStaffDialog(null);
    load();
  };

  const removeStaffRole = async (uid: string) => {
    const s = staffOf(uid);
    if (!s) return;
    if (!confirm("Remove staff role from this user?")) return;
    setBusy(uid);
    const { error } = await supabase
      .from("staff")
      .update({ active: false, user_id: null })
      .eq("id", s.id);
    setBusy(null);
    if (error) return toast.error(error.message);
    toast.success("Staff role removed");
    load();
  };

  const promote = async (uid: string) => {
    setBusy(uid);
    const { error } = await supabase.from("user_roles").insert({ user_id: uid, role: "admin" });
    setBusy(null);
    if (error) return toast.error(error.message);
    toast.success("Promoted to admin");
    load();
  };

  const demote = async (uid: string) => {
    if (uid === user?.id) return toast.error("You cannot remove your own admin role");
    setBusy(uid);
    const { error } = await supabase
      .from("user_roles")
      .delete()
      .eq("user_id", uid)
      .eq("role", "admin");
    setBusy(null);
    if (error) return toast.error(error.message);
    toast.success("Admin role removed");
    load();
  };

  const filtered = useMemo(
    () =>
      profiles.filter((p) => {
        const s = q.toLowerCase().trim();
        if (!s) return true;
        return (
          (p.email ?? "").toLowerCase().includes(s) || (p.full_name ?? "").toLowerCase().includes(s)
        );
      }),
    [profiles, q],
  );

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allVisibleSelected = filtered.length > 0 && filtered.every((p) => selected.has(p.id));
  const toggleAllVisible = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) filtered.forEach((p) => next.delete(p.id));
      else filtered.forEach((p) => next.add(p.id));
      return next;
    });
  };

  const selectedIds = Array.from(selected);
  const toPromote = selectedIds.filter((id) => !isAdmin(id));
  const toDemote = selectedIds.filter((id) => isAdmin(id) && id !== user?.id);

  const bulkPromote = async () => {
    if (toPromote.length === 0) return toast.info("No selected users to promote");
    setBulkBusy(true);
    const rows = toPromote.map((user_id) => ({ user_id, role: "admin" as const }));
    const { error } = await supabase.from("user_roles").insert(rows);
    setBulkBusy(false);
    if (error) return toast.error(error.message);
    toast.success(`Promoted ${toPromote.length} user${toPromote.length === 1 ? "" : "s"}`);
    load();
  };

  const bulkDemote = async () => {
    if (toDemote.length === 0) return toast.info("No selected admins to revoke");
    setBulkBusy(true);
    const { error } = await supabase
      .from("user_roles")
      .delete()
      .in("user_id", toDemote)
      .eq("role", "admin");
    setBulkBusy(false);
    if (error) return toast.error(error.message);
    toast.success(`Revoked admin from ${toDemote.length} user${toDemote.length === 1 ? "" : "s"}`);
    load();
  };

  const fileRef = useRef<HTMLInputElement>(null);
  const [csvAction, setCsvAction] = useState<"promote" | "revoke">("promote");
  const [importBusy, setImportBusy] = useState(false);

  const exportCsv = () => {
    const header = "user_id,email,full_name,role\n";
    const esc = (v: string | null) => `"${(v ?? "").replace(/"/g, '""')}"`;
    const rows = profiles.map(
      (p) => `${p.id},${esc(p.email)},${esc(p.full_name)},${isAdmin(p.id) ? "admin" : "user"}`,
    );
    const blob = new Blob([header + rows.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `admin-roles-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${profiles.length} users`);
  };

  const exportTemplate = () => {
    const csv = "identifier\nuser@example.com\n00000000-0000-0000-0000-000000000000\n";
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "admin-roles-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const parseCsv = (text: string): string[] => {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return [];
    const first = lines[0].toLowerCase();
    const isHeader =
      /identifier|email|user_?id/.test(first) &&
      !first.includes("@") &&
      !/^[0-9a-f-]{36}$/i.test(first);
    return lines
      .slice(isHeader ? 1 : 0)
      .map((l) => l.split(",")[0].trim().replace(/^"|"$/g, ""))
      .filter(Boolean);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImportBusy(true);
    try {
      const tokens = parseCsv(await file.text());
      if (tokens.length === 0) {
        toast.error("CSV is empty");
        return;
      }
      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const ids = new Set<string>();
      const unmatched: string[] = [];
      for (const t of tokens) {
        if (uuidRe.test(t)) {
          if (profiles.some((p) => p.id === t)) ids.add(t);
          else unmatched.push(t);
        } else {
          const lower = t.toLowerCase();
          const m = profiles.find((p) => (p.email ?? "").toLowerCase() === lower);
          if (m) ids.add(m.id);
          else unmatched.push(t);
        }
      }
      if (ids.size === 0) {
        toast.error(`No matching users found (${unmatched.length} unmatched)`);
        return;
      }

      if (csvAction === "promote") {
        const targets = Array.from(ids).filter((id) => !isAdmin(id));
        if (targets.length === 0) toast.info("All matched users are already admins");
        else {
          const { error } = await supabase
            .from("user_roles")
            .insert(targets.map((user_id) => ({ user_id, role: "admin" as const })));
          if (error) {
            toast.error(error.message);
            return;
          }
          toast.success(
            `Promoted ${targets.length}${unmatched.length ? ` · ${unmatched.length} unmatched` : ""}`,
          );
        }
      } else {
        const targets = Array.from(ids).filter((id) => isAdmin(id) && id !== user?.id);
        if (targets.length === 0) toast.info("No matched admins to revoke");
        else {
          const { error } = await supabase
            .from("user_roles")
            .delete()
            .in("user_id", targets)
            .eq("role", "admin");
          if (error) {
            toast.error(error.message);
            return;
          }
          toast.success(
            `Revoked ${targets.length}${unmatched.length ? ` · ${unmatched.length} unmatched` : ""}`,
          );
        }
      }
      load();
    } finally {
      setImportBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">Admin Roles</h1>
          <p className="text-sm text-muted-foreground">Promote users to admin or revoke access.</p>
        </div>
        <div className="relative w-64">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search email or name"
            className="h-9 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm outline-none focus:border-primary"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <div>
          <p className="text-sm font-semibold">CSV bulk import / export</p>
          <p className="text-xs text-muted-foreground">
            Upload a CSV with one email or user ID per row. First column is read; header optional.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={csvAction}
            onChange={(e) => setCsvAction(e.target.value as "promote" | "revoke")}
            disabled={importBusy}
            className="h-8 rounded-lg border border-border bg-background px-2 text-xs font-medium outline-none focus:border-primary"
          >
            <option value="promote">Promote to admin</option>
            <option value="revoke">Revoke admin</option>
          </select>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleImport}
            className="hidden"
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={importBusy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-secondary disabled:opacity-50"
          >
            {importBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            Import CSV
          </button>
          <button
            onClick={exportTemplate}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-secondary"
          >
            <Download className="h-3.5 w-3.5" /> Template
          </button>
          <button
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
          >
            <Download className="h-3.5 w-3.5" /> Export users
          </button>
        </div>
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3">
          <p className="text-sm">
            <span className="font-semibold">{selected.size}</span> selected
            <span className="text-muted-foreground">
              {" "}
              · {toPromote.length} to promote · {toDemote.length} to revoke
            </span>
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSelected(new Set())}
              disabled={bulkBusy}
              className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-secondary disabled:opacity-50"
            >
              Clear
            </button>
            <button
              onClick={bulkDemote}
              disabled={bulkBusy || toDemote.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
            >
              {bulkBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldOff className="h-3.5 w-3.5" />
              )}
              Revoke ({toDemote.length})
            </button>
            <button
              onClick={bulkPromote}
              disabled={bulkBusy || toPromote.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {bulkBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )}
              Make admin ({toPromote.length})
            </button>
          </div>
        </div>
      )}

      <div className="overflow-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wider text-muted-foreground">
            <tr className="border-b border-border">
              <th className="px-4 py-3 w-10">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleAllVisible}
                  aria-label="Select all"
                  className="h-4 w-4 cursor-pointer accent-primary"
                />
              </th>
              <th className="py-3">User</th>
              <th>Role</th>
              <th className="text-right pr-4">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td className="px-4 py-6 text-muted-foreground" colSpan={4}>
                  Loading…
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td className="px-4 py-6 text-muted-foreground" colSpan={4}>
                  No users found.
                </td>
              </tr>
            ) : (
              filtered.map((p) => {
                const admin = isAdmin(p.id);
                const staffRow = staffOf(p.id);
                const isStaff = !!staffRow;
                const isMe = p.id === user?.id;
                const checked = selected.has(p.id);
                return (
                  <tr key={p.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleOne(p.id)}
                        aria-label={`Select ${p.email ?? p.id}`}
                        className="h-4 w-4 cursor-pointer accent-primary"
                      />
                    </td>
                    <td className="py-3">
                      <p className="font-semibold">
                        {p.full_name ?? "—"}{" "}
                        {isMe && <span className="text-xs text-muted-foreground">(you)</span>}
                      </p>
                      <p className="text-xs text-muted-foreground">{p.email}</p>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${admin ? "bg-primary/10 text-primary" : "bg-secondary text-muted-foreground"}`}
                        >
                          {admin ? "Admin" : "User"}
                        </span>
                        {isStaff && (
                          <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-600">
                            Staff
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="pr-4 text-right">
                      {busy === p.id ? (
                        <Loader2 className="ml-auto h-4 w-4 animate-spin text-muted-foreground" />
                      ) : (
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {admin ? (
                            <button
                              onClick={() => demote(p.id)}
                              disabled={isMe}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <ShieldOff className="h-3.5 w-3.5" /> Revoke admin
                            </button>
                          ) : (
                            <button
                              onClick={() => promote(p.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" /> Make admin
                            </button>
                          )}
                          {isStaff ? (
                            <button
                              onClick={() => removeStaffRole(p.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-secondary"
                            >
                              <UserMinus className="h-3.5 w-3.5" /> Remove staff
                            </button>
                          ) : (
                            <>
                              <button
                                onClick={() => openMakePartner(p)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-secondary"
                              >
                                <BriefcaseBusiness className="h-3.5 w-3.5" /> Make partner
                              </button>
                              <button
                                onClick={() => openMakeStaff(p)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-secondary"
                              >
                                <UserCog className="h-3.5 w-3.5" /> Make staff
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <Dialog open={!!staffDialog} onOpenChange={(o) => !o && setStaffDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {staffMode === "partner" ? "Assign as partner" : "Assign as staff"}
            </DialogTitle>
            <DialogDescription>
              {staffDialog?.full_name ?? staffDialog?.email} will be able to sign in at{" "}
              {staffMode === "partner" ? "/partner-login" : "/staff"} and see assigned leads.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="r-desg">Designation</Label>
              <Input
                id="r-desg"
                value={staffForm.designation}
                onChange={(e) => setStaffForm({ ...staffForm, designation: e.target.value })}
                disabled={staffMode === "partner"}
              />
            </div>
            <div>
              <Label htmlFor="r-loc">Location</Label>
              <Input
                id="r-loc"
                value={staffForm.location}
                onChange={(e) => setStaffForm({ ...staffForm, location: e.target.value })}
                placeholder="e.g. Mumbai"
              />
            </div>
            <div>
              <Label htmlFor="r-mob">Mobile</Label>
              <Input
                id="r-mob"
                value={staffForm.mobile}
                onChange={(e) => setStaffForm({ ...staffForm, mobile: e.target.value })}
                placeholder="+91 98765 43210"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStaffDialog(null)}>
              Cancel
            </Button>
            <Button onClick={saveStaff} disabled={staffSaving}>
              {staffSaving
                ? "Saving..."
                : staffMode === "partner"
                  ? "Assign partner"
                  : "Assign staff"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
