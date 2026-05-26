import { createFileRoute } from "@tanstack/react-router";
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
import { Plus, Pencil, Trash2, UserCog, MapPin, Phone, Mail } from "lucide-react";
import { toast } from "sonner";

type Staff = {
  id: string;
  name: string;
  designation: string;
  location: string;
  mobile: string;
  active: boolean;
  user_id: string | null;
};

type Form = {
  name: string;
  designation: string;
  location: string;
  mobile: string;
  active: boolean;
  loginEmail: string;
};

const empty: Form = { name: "", designation: "", location: "", mobile: "", active: true, loginEmail: "" };

export const Route = createFileRoute("/admin/staff")({
  component: AdminStaff,
});

function AdminStaff() {
  const [rows, setRows] = useState<Staff[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Staff | null>(null);
  const [form, setForm] = useState<Form>(empty);
  const [saving, setSaving] = useState(false);

  async function load() {
    const { data } = await supabase
      .from("staff")
      .select("*")
      .order("created_at", { ascending: false });
    setRows((data ?? []) as Staff[]);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  function startAdd() {
    setEditing(null);
    setForm(empty);
    setOpen(true);
  }
  async function startEdit(s: Staff) {
    setEditing(s);
    let email = "";
    if (s.user_id) {
      const { data } = await supabase.rpc("staff_email", { _user_id: s.user_id });
      email = (data as string | null) ?? "";
    }
    setForm({
      name: s.name,
      designation: s.designation,
      location: s.location,
      mobile: s.mobile,
      active: s.active,
      loginEmail: email,
    });
    setOpen(true);
  }

  async function save() {
    if (!form.name.trim() || !form.designation.trim() || !form.location.trim() || !form.mobile.trim()) {
      toast.error("Please fill name, designation, location and mobile");
      return;
    }
    if (!/^\+?[0-9\s-]{7,15}$/.test(form.mobile.trim())) {
      toast.error("Enter a valid mobile number");
      return;
    }
    setSaving(true);
    const payload = {
      name: form.name.trim(),
      designation: form.designation.trim(),
      location: form.location.trim(),
      mobile: form.mobile.trim(),
      active: form.active,
    };
    const res = editing
      ? await supabase.from("staff").update(payload).eq("id", editing.id).select("id").single()
      : await supabase.from("staff").insert(payload).select("id").single();
    if (res.error) {
      setSaving(false);
      toast.error(res.error.message);
      return;
    }
    const staffId = (res.data as { id: string }).id;
    const email = form.loginEmail.trim();
    const { error: linkErr } = await supabase.rpc("link_staff_to_user", {
      _staff_id: staffId,
      _email: email,
    });
    setSaving(false);
    if (linkErr) {
      toast.error(linkErr.message);
      return;
    }
    toast.success(editing ? "Staff updated" : "Staff added");
    setOpen(false);
    load();
  }

  async function remove(s: Staff) {
    if (!confirm(`Remove ${s.name}?`)) return;
    const { error } = await supabase.from("staff").delete().eq("id", s.id);
    if (error) return toast.error(error.message);
    toast.success("Staff removed");
    load();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">Staff</h1>
        <Button onClick={startAdd}>
          <Plus className="mr-1.5 h-4 w-4" /> Add staff
        </Button>
      </div>

      {loading ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <UserCog className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">No staff yet. Add your first team member.</p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((s) => (
            <div key={s.id} className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-display text-base font-bold">{s.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{s.designation}</p>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${s.active ? "bg-emerald-500/10 text-emerald-600" : "bg-secondary text-muted-foreground"}`}>
                  {s.active ? "Active" : "Inactive"}
                </span>
              </div>
              <div className="mt-3 space-y-1.5 text-xs text-muted-foreground">
                <p className="flex items-center gap-1.5"><MapPin className="h-3 w-3" /> {s.location}</p>
                <p className="flex items-center gap-1.5"><Phone className="h-3 w-3" /> {s.mobile}</p>
              </div>
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="outline" className="flex-1" onClick={() => startEdit(s)}>
                  <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
                </Button>
                <Button size="sm" variant="outline" className="text-destructive hover:bg-destructive/10" onClick={() => remove(s)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit staff" : "Add staff"}</DialogTitle>
            <DialogDescription>Team members can be assigned to leads.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="s-name">Staff name</Label>
              <Input id="s-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={100} />
            </div>
            <div>
              <Label htmlFor="s-desg">Designation</Label>
              <Input id="s-desg" value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} maxLength={100} placeholder="e.g. Loan Officer" />
            </div>
            <div>
              <Label htmlFor="s-loc">Location</Label>
              <Input id="s-loc" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} maxLength={100} placeholder="e.g. Mumbai" />
            </div>
            <div>
              <Label htmlFor="s-mob">Mobile no</Label>
              <Input id="s-mob" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} maxLength={15} placeholder="+91 98765 43210" />
            </div>
            <div>
              <Label htmlFor="s-email" className="flex items-center gap-1.5"><Mail className="h-3.5 w-3.5" /> Login email (optional)</Label>
              <Input
                id="s-email"
                type="email"
                value={form.loginEmail}
                onChange={(e) => setForm({ ...form, loginEmail: e.target.value })}
                maxLength={255}
                placeholder="staff@company.com"
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Link an existing user account so this staff member can sign in at <code>/staff</code> and see their assigned leads.
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
                className="h-4 w-4 rounded border-border"
              />
              Active
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
