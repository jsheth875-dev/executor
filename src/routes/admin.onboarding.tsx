import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, Plus, Trash2, ArrowUp, ArrowDown, RotateCcw, Save, GripVertical, Lock } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/onboarding")({
  head: () => ({ meta: [{ title: "Onboarding Questions — Admin" }] }),
  component: AdminOnboardingPage,
});

type Question = {
  id: string;
  key: string;
  step: number;
  sort_order: number;
  label: string;
  help_text: string | null;
  placeholder: string | null;
  field_type: string;
  options: { label: string; value: string }[];
  required: boolean;
  active: boolean;
  is_builtin: boolean;
  validation_regex: string | null;
};

const STEP_NAMES = ["Identity", "Income", "Documents", "Property"];
const FIELD_TYPES = ["text", "number", "tel", "select", "segmented", "file"];

function AdminOnboardingPage() {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  async function load() {
    setLoading(true);
    const { data, error } = await supabase
      .from("onboarding_questions")
      .select("*")
      .order("step")
      .order("sort_order");
    if (error) toast.error(error.message);
    else setQuestions((data as any) ?? []);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function saveQuestion(q: Question) {
    setSaving(q.id);
    const { error } = await supabase
      .from("onboarding_questions")
      .update({
        label: q.label,
        help_text: q.help_text,
        placeholder: q.placeholder,
        field_type: q.field_type,
        options: q.options as any,
        required: q.required,
        active: q.active,
        step: q.step,
        sort_order: q.sort_order,
        validation_regex: q.validation_regex,
      })
      .eq("id", q.id);
    setSaving(null);
    if (error) toast.error(error.message);
    else toast.success("Saved");
  }

  async function addCustom(step: number) {
    const key = `custom_${Date.now()}`;
    const maxOrder = Math.max(0, ...questions.filter((q) => q.step === step).map((q) => q.sort_order));
    const { error } = await supabase.from("onboarding_questions").insert({
      key,
      step,
      sort_order: maxOrder + 1,
      label: "New question",
      field_type: "text",
      required: false,
      is_builtin: false,
    });
    if (error) toast.error(error.message);
    else load();
  }

  async function remove(q: Question) {
    if (q.is_builtin) {
      toast.error("Built-in questions can't be deleted. Toggle 'Active' off instead.");
      return;
    }
    if (!confirm(`Delete "${q.label}"?`)) return;
    const { error } = await supabase.from("onboarding_questions").delete().eq("id", q.id);
    if (error) toast.error(error.message);
    else load();
  }

  async function reorder(q: Question, dir: -1 | 1) {
    const sameStep = questions.filter((x) => x.step === q.step).sort((a, b) => a.sort_order - b.sort_order);
    const idx = sameStep.findIndex((x) => x.id === q.id);
    const swap = sameStep[idx + dir];
    if (!swap) return;
    await supabase.from("onboarding_questions").update({ sort_order: swap.sort_order }).eq("id", q.id);
    await supabase.from("onboarding_questions").update({ sort_order: q.sort_order }).eq("id", swap.id);
    load();
  }

  async function resetDefaults() {
    if (!confirm("Reset all questions to defaults? This will delete custom questions and revert all edits.")) return;
    setResetting(true);
    const { error } = await supabase.rpc("reset_onboarding_questions_to_defaults");
    setResetting(false);
    if (error) toast.error(error.message);
    else {
      toast.success("Reset to defaults");
      load();
    }
  }

  if (loading) {
    return (
      <div className="grid place-items-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Onboarding Questions</h1>
          <p className="text-sm text-muted-foreground">Configure the KYC form shown to applicants.</p>
        </div>
        <button
          onClick={resetDefaults}
          disabled={resetting}
          className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-secondary disabled:opacity-60"
        >
          {resetting ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
          Reset to defaults
        </button>
      </div>

      {STEP_NAMES.map((name, stepIdx) => {
        const stepQs = questions.filter((q) => q.step === stepIdx).sort((a, b) => a.sort_order - b.sort_order);
        return (
          <section key={stepIdx} className="rounded-2xl border border-border bg-card p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">
                Step {stepIdx + 1}: {name}
              </h2>
              <button
                onClick={() => addCustom(stepIdx)}
                className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
              >
                <Plus className="h-3.5 w-3.5" /> Add question
              </button>
            </div>
            <div className="space-y-3">
              {stepQs.length === 0 && (
                <p className="rounded-lg bg-secondary px-3 py-2 text-xs text-muted-foreground">No questions in this step.</p>
              )}
              {stepQs.map((q, i) => (
                <QuestionEditor
                  key={q.id}
                  q={q}
                  saving={saving === q.id}
                  canMoveUp={i > 0}
                  canMoveDown={i < stepQs.length - 1}
                  onChange={(patch) => setQuestions((prev) => prev.map((x) => (x.id === q.id ? { ...x, ...patch } : x)))}
                  onSave={() => saveQuestion(q)}
                  onDelete={() => remove(q)}
                  onUp={() => reorder(q, -1)}
                  onDown={() => reorder(q, 1)}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function QuestionEditor({
  q,
  saving,
  canMoveUp,
  canMoveDown,
  onChange,
  onSave,
  onDelete,
  onUp,
  onDown,
}: {
  q: Question;
  saving: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onChange: (p: Partial<Question>) => void;
  onSave: () => void;
  onDelete: () => void;
  onUp: () => void;
  onDown: () => void;
}) {
  const hasOptions = q.field_type === "select" || q.field_type === "segmented";

  return (
    <div className="rounded-xl border border-border p-3">
      <div className="flex items-start gap-2">
        <GripVertical className="mt-2 h-4 w-4 text-muted-foreground" />
        <div className="flex-1 space-y-3">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            <label className="block">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Label</span>
              <input
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                value={q.label}
                onChange={(e) => onChange({ label: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Key {q.is_builtin && <Lock className="ml-1 inline h-3 w-3" />}</span>
              <input
                disabled={q.is_builtin}
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono disabled:opacity-60"
                value={q.key}
                onChange={(e) => onChange({ key: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Placeholder</span>
              <input
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                value={q.placeholder ?? ""}
                onChange={(e) => onChange({ placeholder: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Help text</span>
              <input
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                value={q.help_text ?? ""}
                onChange={(e) => onChange({ help_text: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Field type {q.is_builtin && <Lock className="ml-1 inline h-3 w-3" />}</span>
              <select
                disabled={q.is_builtin}
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm disabled:opacity-60"
                value={q.field_type}
                onChange={(e) => onChange({ field_type: e.target.value })}
              >
                {FIELD_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Validation regex</span>
              <input
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono"
                value={q.validation_regex ?? ""}
                onChange={(e) => onChange({ validation_regex: e.target.value || null })}
                placeholder="optional"
              />
            </label>
          </div>

          {hasOptions && (
            <div>
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Options (label,value)</span>
              <div className="mt-1 space-y-1">
                {q.options.map((opt, idx) => (
                  <div key={idx} className="flex gap-2">
                    <input
                      className="flex-1 rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                      placeholder="Label"
                      value={opt.label}
                      onChange={(e) => {
                        const next = [...q.options];
                        next[idx] = { ...opt, label: e.target.value };
                        onChange({ options: next });
                      }}
                    />
                    <input
                      className="flex-1 rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                      placeholder="Value"
                      value={opt.value}
                      onChange={(e) => {
                        const next = [...q.options];
                        next[idx] = { ...opt, value: e.target.value };
                        onChange({ options: next });
                      }}
                    />
                    <button
                      onClick={() => onChange({ options: q.options.filter((_, i) => i !== idx) })}
                      className="rounded-lg border border-border px-2 text-xs hover:bg-secondary"
                    >
                      ×
                    </button>
                  </div>
                ))}
                <button
                  onClick={() => onChange({ options: [...q.options, { label: "", value: "" }] })}
                  className="rounded-lg border border-dashed border-border px-3 py-1 text-xs text-muted-foreground hover:bg-secondary"
                >
                  + Add option
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={q.required} onChange={(e) => onChange({ required: e.target.checked })} />
              Required
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={q.active} onChange={(e) => onChange({ active: e.target.checked })} />
              Active
            </label>
            <div className="ml-auto flex items-center gap-1.5">
              <button
                onClick={onUp}
                disabled={!canMoveUp}
                className="rounded-lg border border-border p-1.5 hover:bg-secondary disabled:opacity-30"
                aria-label="Move up"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={onDown}
                disabled={!canMoveDown}
                className="rounded-lg border border-border p-1.5 hover:bg-secondary disabled:opacity-30"
                aria-label="Move down"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={onDelete}
                disabled={q.is_builtin}
                className="rounded-lg border border-destructive/50 p-1.5 text-destructive hover:bg-destructive/10 disabled:opacity-30"
                aria-label="Delete"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={onSave}
                disabled={saving}
                className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Save
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
