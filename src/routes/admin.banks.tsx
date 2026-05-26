import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  BANK_TYPE_OPTIONS,
  defaultMaxFoirPct,
  defaultVintageCriteria,
  formatVintageYears,
  getBankTypeLabel,
  inferBankType,
  normalizeBankType,
  normalizeFoirPct,
  normalizeVintageYears,
  splitVintageYears,
  type BankType,
  vintageYearsFromParts,
} from "@/lib/loan-data";
import { Download, ImageIcon, Loader2, Pencil, Trash2, Plus, X, Save, Upload } from "lucide-react";

type RoiTier = { minScore: number; maxScore?: number; roi: number };
type BulkBankPayload = Omit<Bank, "id">;

type Bank = {
  id: string;
  slug: string;
  name: string;
  short_name: string;
  bank_type: BankType;
  logo: string;
  color: string;
  roi: number;
  roi_type: string;
  processing_fee_pct: number;
  processing_fee_min: number;
  processing_fee_max: number;
  max_tenure_years: number;
  max_foir_pct: number;
  min_salaried_vintage_years: number;
  min_business_vintage_years: number;
  approval_days: number;
  insurance_required: boolean;
  active: boolean;
  roi_tiers: RoiTier[];
};

const EMPTY: Omit<Bank, "id"> = {
  slug: "", name: "", short_name: "", bank_type: "private", logo: "", color: "#2563eb", roi: 8.5, roi_type: "Floating",
  processing_fee_pct: 0.5, processing_fee_min: 2000, processing_fee_max: 10000,
  max_tenure_years: 30, max_foir_pct: 55, min_salaried_vintage_years: 2, min_business_vintage_years: 3, approval_days: 7, insurance_required: false, active: true,
  roi_tiers: [],
};

export const Route = createFileRoute("/admin/banks")({
  component: AdminBanks,
});

function AdminBanks() {
  const [rows, setRows] = useState<Bank[]>([]);
  const [editing, setEditing] = useState<Partial<Bank> | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [bulkUploading, setBulkUploading] = useState(false);

  async function load() {
    const { data } = await supabase.from("banks").select("*").order("roi");
    const mapped: Bank[] = ((data ?? []) as unknown as Array<Record<string, unknown>>).map((r) => {
      const bankType = r.bank_type ? normalizeBankType(r.bank_type) : inferBankType({
        id: String(r.slug ?? r.id ?? ""),
        name: String(r.name ?? ""),
        shortName: String(r.short_name ?? ""),
      });
      const vintageDefaults = defaultVintageCriteria(bankType);
      return {
        ...(r as unknown as Bank),
        bank_type: bankType,
        max_foir_pct: normalizeFoirPct(r.max_foir_pct, defaultMaxFoirPct(bankType)),
        min_salaried_vintage_years: normalizeVintageYears(r.min_salaried_vintage_years, vintageDefaults.salaried),
        min_business_vintage_years: normalizeVintageYears(r.min_business_vintage_years, vintageDefaults.business),
        roi_tiers: Array.isArray(r.roi_tiers) ? (r.roi_tiers as RoiTier[]) : [],
      };
    });
    setRows(mapped);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function save() {
    if (!editing) return;
    const tierErrors = validateTiers(editing.roi_tiers ?? []);
    if (tierErrors.length > 0) {
      alert("Fix ROI tier errors before saving:\n\n" + tierErrors.join("\n"));
      return;
    }
    const bankType = normalizeBankType(editing.bank_type);
    const vintageDefaults = defaultVintageCriteria(bankType);
    const payload = {
      ...editing,
      bank_type: bankType,
      max_foir_pct: normalizeFoirPct(editing.max_foir_pct, defaultMaxFoirPct(bankType)),
      min_salaried_vintage_years: normalizeVintageYears(editing.min_salaried_vintage_years, vintageDefaults.salaried),
      min_business_vintage_years: normalizeVintageYears(editing.min_business_vintage_years, vintageDefaults.business),
      roi_tiers: editing.roi_tiers ?? [],
    };
    if (editing.id) {
      await supabase.from("banks").update(payload).eq("id", editing.id);
    } else {
      await supabase.from("banks").insert(payload as never);
    }
    setEditing(null);
    load();
  }
  async function remove(id: string) {
    if (!confirm("Delete this bank offer?")) return;
    await supabase.from("banks").delete().eq("id", id);
    load();
  }

  async function uploadLogo(file: File) {
    if (!editing) return;
    if (!file.type.startsWith("image/")) {
      alert("Please upload an image file.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      alert("Logo image must be 2 MB or smaller.");
      return;
    }

    setUploadingLogo(true);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "png";
      const safeSlug = (editing.slug || editing.short_name || editing.name || "bank")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const path = `${safeSlug || "bank"}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from("bank-logos").upload(path, file, {
        cacheControl: "31536000",
        upsert: false,
      });
      if (!error) {
        const { data } = supabase.storage.from("bank-logos").getPublicUrl(path);
        setEditing((current) => (current ? { ...current, logo: data.publicUrl } : current));
        return;
      }

      if (!/bucket not found/i.test(error.message)) {
        alert(error.message);
        return;
      }

      const dataUrl = await readLogoFile(file);
      setEditing((current) => (current ? { ...current, logo: dataUrl } : current));
    } finally {
      setUploadingLogo(false);
    }
  }

  function downloadTemplate() {
    downloadBankTemplate();
  }

  async function bulkUpload(file: File) {
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv" && file.type !== "application/vnd.ms-excel") {
      alert("Please upload a CSV file using the bank offer template.");
      return;
    }

    setBulkUploading(true);
    try {
      const text = await file.text();
      const result = parseBankOfferCsv(text);
      if (result.errors.length > 0) {
        alert("Fix these template issues before uploading:\n\n" + result.errors.slice(0, 12).join("\n"));
        return;
      }
      if (result.rows.length === 0) {
        alert("No bank offers found in the CSV.");
        return;
      }

      const { error, skippedColumns } = await upsertBankRows(result.rows);
      if (error) {
        alert(error.message);
        return;
      }

      const skipped = skippedColumns.length > 0 ? `\n\nSkipped unsupported database columns: ${skippedColumns.join(", ")}` : "";
      alert(`Uploaded ${result.rows.length} bank offer${result.rows.length === 1 ? "" : "s"}.${skipped}`);
      load();
    } finally {
      setBulkUploading(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">Bank Loan Offers</h1>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={downloadTemplate}
            className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold hover:bg-secondary"
          >
            <Download className="h-4 w-4" /> Template
          </button>
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold hover:bg-secondary">
            {bulkUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            Bulk upload
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={bulkUploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) bulkUpload(file);
                e.currentTarget.value = "";
              }}
              className="sr-only"
            />
          </label>
          <button
            onClick={() => setEditing({ ...EMPTY })}
            className="bg-gradient-primary flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-primary-foreground"
          >
            <Plus className="h-4 w-4" /> Add bank
          </button>
        </div>
      </div>

      <div className="overflow-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wider text-muted-foreground">
            <tr className="border-b border-border">
              <th className="px-4 py-3">Bank</th>
              <th>ROI</th><th>Lender</th><th>FOIR Cap</th><th>Vintage</th><th>Type</th><th>Proc. Fee</th><th>Tenure</th><th>Approval</th><th>Status</th><th></th>
            </tr>
          </thead>
          <tbody>
            {loading ? <tr><td className="px-4 py-6 text-muted-foreground" colSpan={11}>Loading...</td></tr> :
              rows.map((b) => (
                <tr key={b.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <LogoPreview bank={b} size={36} />
                      <div>
                        <p className="font-semibold">{b.name}</p>
                        <p className="text-xs text-muted-foreground">{b.short_name}</p>
                      </div>
                    </div>
                  </td>
                  <td className="font-semibold">{b.roi}%</td>
                  <td className="text-xs">{getBankTypeLabel(b.bank_type)}</td>
                  <td className="text-xs font-semibold">{b.max_foir_pct}%</td>
                  <td className="text-xs">
                    {formatVintageYears(b.min_salaried_vintage_years)} / {formatVintageYears(b.min_business_vintage_years)}
                  </td>
                  <td className="text-xs">{b.roi_type}</td>
                  <td className="text-xs">{b.processing_fee_pct}% (₹{b.processing_fee_min}-{b.processing_fee_max})</td>
                  <td>{b.max_tenure_years}y</td>
                  <td>{b.approval_days}d</td>
                  <td>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${b.active ? "bg-emerald-500/10 text-emerald-600" : "bg-secondary text-muted-foreground"}`}>
                      {b.active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-4">
                    <div className="flex gap-1">
                      <button onClick={() => setEditing(b)} className="rounded p-1.5 hover:bg-secondary"><Pencil className="h-3.5 w-3.5" /></button>
                      <button onClick={() => remove(b.id)} className="rounded p-1.5 text-destructive hover:bg-destructive/10"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onClick={() => setEditing(null)}>
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-card p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold">{editing.id ? "Edit" : "Add"} bank offer</h2>
              <button onClick={() => setEditing(null)} className="rounded p-1 hover:bg-secondary"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Inp label="Slug" value={editing.slug ?? ""} onChange={(v) => setEditing({ ...editing, slug: v })} />
              <Inp label="Short name" value={editing.short_name ?? ""} onChange={(v) => setEditing({ ...editing, short_name: v })} />
              <Inp label="Full name" value={editing.name ?? ""} onChange={(v) => setEditing({ ...editing, name: v })} className="col-span-2" />
              <SelectF
                label="Lender type"
                value={editing.bank_type ?? "private"}
                options={BANK_TYPE_OPTIONS.filter((option) => option.value !== "all").map((option) => ({
                  value: option.value,
                  label: option.label,
                }))}
                onChange={(v) => setEditing({ ...editing, bank_type: normalizeBankType(v) })}
              />
              <LogoUpload
                logo={editing.logo ?? ""}
                shortName={editing.short_name ?? ""}
                color={editing.color ?? "#2563eb"}
                uploading={uploadingLogo}
                onFile={uploadLogo}
                onClear={() => setEditing({ ...editing, logo: "" })}
              />
              <Inp label="Brand color" type="color" value={editing.color ?? "#2563eb"} onChange={(v) => setEditing({ ...editing, color: v })} />
              <Inp label="Interest rate (%)" type="number" step="0.01" value={editing.roi ?? 0} onChange={(v) => setEditing({ ...editing, roi: Number(v) })} />
              <SelectF label="ROI Type" value={editing.roi_type ?? "Floating"} options={["Floating", "Fixed", "Hybrid"]} onChange={(v) => setEditing({ ...editing, roi_type: v })} />
              <Inp label="FOIR cap (%)" type="number" step="0.01" value={editing.max_foir_pct ?? 55} onChange={(v) => setEditing({ ...editing, max_foir_pct: Number(v) })} />
              <VintageEdit label="Min service vintage" value={editing.min_salaried_vintage_years ?? 2} onChange={(v) => setEditing({ ...editing, min_salaried_vintage_years: v })} />
              <VintageEdit label="Min business vintage" value={editing.min_business_vintage_years ?? 3} onChange={(v) => setEditing({ ...editing, min_business_vintage_years: v })} />
              <Inp label="Processing fee %" type="number" step="0.01" value={editing.processing_fee_pct ?? 0} onChange={(v) => setEditing({ ...editing, processing_fee_pct: Number(v) })} />
              <Inp label="Max tenure (years)" type="number" value={editing.max_tenure_years ?? 30} onChange={(v) => setEditing({ ...editing, max_tenure_years: Number(v) })} />
              <Inp label="Min processing fee (₹)" type="number" value={editing.processing_fee_min ?? 0} onChange={(v) => setEditing({ ...editing, processing_fee_min: Number(v) })} />
              <Inp label="Max processing fee (₹)" type="number" value={editing.processing_fee_max ?? 0} onChange={(v) => setEditing({ ...editing, processing_fee_max: Number(v) })} />
              <Inp label="Approval days" type="number" value={editing.approval_days ?? 7} onChange={(v) => setEditing({ ...editing, approval_days: Number(v) })} />
              <label className="flex items-center gap-2 pt-6 text-sm">
                <input type="checkbox" checked={!!editing.insurance_required} onChange={(e) => setEditing({ ...editing, insurance_required: e.target.checked })} />
                Insurance required
              </label>
              <label className="flex items-center gap-2 pt-6 text-sm">
                <input type="checkbox" checked={editing.active !== false} onChange={(e) => setEditing({ ...editing, active: e.target.checked })} />
                Active
              </label>
            </div>

            <TiersEditor
              tiers={editing.roi_tiers ?? []}
              baseRoi={Number(editing.roi ?? 0)}
              onChange={(roi_tiers: RoiTier[]) => setEditing({ ...editing, roi_tiers })}
            />

            {(() => {
              const tierErrors = validateTiers(editing.roi_tiers ?? []);
              const invalid = tierErrors.length > 0;
              return (
                <div className="mt-5 flex items-center justify-end gap-2">
                  {invalid && (
                    <span className="mr-auto text-[11px] font-medium text-destructive">
                      Fix {tierErrors.length} tier {tierErrors.length === 1 ? "error" : "errors"} to save
                    </span>
                  )}
                  <button onClick={() => setEditing(null)} className="rounded-lg border border-border px-4 py-2 text-sm">Cancel</button>
                  <button
                    onClick={save}
                    disabled={invalid}
                    title={invalid ? "Resolve ROI tier errors first" : undefined}
                    className="bg-gradient-primary flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Save className="h-4 w-4" /> Save
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}

const BANK_TEMPLATE_COLUMNS = [
  "slug",
  "name",
  "short_name",
  "bank_type",
  "logo",
  "color",
  "roi",
  "roi_type",
  "processing_fee_pct",
  "processing_fee_min",
  "processing_fee_max",
  "max_tenure_years",
  "max_foir_pct",
  "min_salaried_vintage_years",
  "min_business_vintage_years",
  "approval_days",
  "insurance_required",
  "active",
  "roi_tiers",
] as const;

const BANK_TEMPLATE_ROWS = [
  {
    slug: "sample-bank",
    name: "Sample Bank Ltd",
    short_name: "SBL",
    bank_type: "private",
    logo: "SBL",
    color: "#2563eb",
    roi: "8.5",
    roi_type: "Floating",
    processing_fee_pct: "0.5",
    processing_fee_min: "2000",
    processing_fee_max: "10000",
    max_tenure_years: "30",
    max_foir_pct: "55",
    min_salaried_vintage_years: "2",
    min_business_vintage_years: "3",
    approval_days: "7",
    insurance_required: "false",
    active: "true",
    roi_tiers: "700-749:8.75;750-900:8.5",
  },
];

function downloadBankTemplate() {
  const lines = [
    BANK_TEMPLATE_COLUMNS.join(","),
    ...BANK_TEMPLATE_ROWS.map((row) =>
      BANK_TEMPLATE_COLUMNS.map((column) => csvEscape(String(row[column] ?? ""))).join(","),
    ),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "bank-loan-offers-template.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function csvEscape(value: string) {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function parseBankOfferCsv(text: string): { rows: BulkBankPayload[]; errors: string[] } {
  const records = parseCsv(text.trim().replace(/^\uFEFF/, ""));
  if (records.length < 2) return { rows: [], errors: ["CSV must include a header row and at least one bank offer row."] };

  const headers = records[0].map(normalizeHeader);
  const errors: string[] = [];
  for (const column of BANK_TEMPLATE_COLUMNS) {
    if (!headers.includes(column)) errors.push(`Missing column: ${column}`);
  }
  if (errors.length > 0) return { rows: [], errors };

  const seen = new Set<string>();
  const rows: BulkBankPayload[] = [];
  for (let i = 1; i < records.length; i++) {
    const values = records[i];
    if (values.every((value) => value.trim() === "")) continue;
    const rowNumber = i + 1;
    const raw = Object.fromEntries(headers.map((header, index) => [header, values[index]?.trim() ?? ""]));
    const bankType = normalizeBankType(raw.bank_type);
    const vintageDefaults = defaultVintageCriteria(bankType);
    const slug = slugify(raw.slug || raw.short_name || raw.name);
    if (!slug) errors.push(`Row ${rowNumber}: slug is required.`);
    if (seen.has(slug)) errors.push(`Row ${rowNumber}: duplicate slug "${slug}" in this CSV.`);
    seen.add(slug);
    if (!raw.name) errors.push(`Row ${rowNumber}: name is required.`);
    if (!raw.short_name) errors.push(`Row ${rowNumber}: short_name is required.`);

    const roiType = parseRoiType(raw.roi_type);
    if (!roiType) errors.push(`Row ${rowNumber}: roi_type must be Floating, Fixed, or Hybrid.`);

    const tiers = parseRoiTiers(raw.roi_tiers, rowNumber, errors);
    const tierErrors = validateTiers(tiers);
    tierErrors.forEach((error) => errors.push(`Row ${rowNumber}: ${error}`));

    rows.push({
      slug,
      name: raw.name,
      short_name: raw.short_name,
      bank_type: bankType,
      logo: raw.logo || raw.short_name || "BK",
      color: raw.color || "#2563eb",
      roi: readNumber(raw.roi, 8.5, rowNumber, "roi", errors),
      roi_type: roiType ?? "Floating",
      processing_fee_pct: readNumber(raw.processing_fee_pct, 0.5, rowNumber, "processing_fee_pct", errors),
      processing_fee_min: readNumber(raw.processing_fee_min, 2000, rowNumber, "processing_fee_min", errors),
      processing_fee_max: readNumber(raw.processing_fee_max, 10000, rowNumber, "processing_fee_max", errors),
      max_tenure_years: readNumber(raw.max_tenure_years, 30, rowNumber, "max_tenure_years", errors),
      max_foir_pct: normalizeFoirPct(raw.max_foir_pct, defaultMaxFoirPct(bankType)),
      min_salaried_vintage_years: normalizeVintageYears(raw.min_salaried_vintage_years, vintageDefaults.salaried),
      min_business_vintage_years: normalizeVintageYears(raw.min_business_vintage_years, vintageDefaults.business),
      approval_days: readNumber(raw.approval_days, 7, rowNumber, "approval_days", errors),
      insurance_required: parseBoolean(raw.insurance_required, false),
      active: parseBoolean(raw.active, true),
      roi_tiers: tiers,
    });
  }

  return { rows: errors.length > 0 ? [] : rows, errors };
}

async function upsertBankRows(rows: BulkBankPayload[]) {
  let payload = rows.map((row) => ({ ...row })) as Array<Record<string, unknown>>;
  const skippedColumns: string[] = [];

  for (let attempt = 0; attempt < 8; attempt++) {
    const { error } = await supabase.from("banks").upsert(payload as never, { onConflict: "slug" });
    if (!error) return { error: null, skippedColumns };

    const missingColumn = error.message.match(/Could not find the '([^']+)' column/)?.[1];
    if (!missingColumn || skippedColumns.includes(missingColumn)) {
      return { error, skippedColumns };
    }

    skippedColumns.push(missingColumn);
    payload = payload.map((row) => {
      const next = { ...row };
      delete next[missingColumn];
      return next;
    });
  }

  return { error: new Error("Upload failed after removing unsupported database columns."), skippedColumns };
}

function normalizeHeader(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, "_");
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function readNumber(raw: string, fallback: number, rowNumber: number, field: string, errors: string[]) {
  if (raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    errors.push(`Row ${rowNumber}: ${field} must be a number.`);
    return fallback;
  }
  return n;
}

function parseBoolean(raw: string, fallback: boolean) {
  const value = raw.trim().toLowerCase();
  if (["true", "yes", "y", "1", "active"].includes(value)) return true;
  if (["false", "no", "n", "0", "inactive"].includes(value)) return false;
  return fallback;
}

function parseRoiType(raw: string) {
  const value = raw.trim().toLowerCase();
  if (value === "floating") return "Floating";
  if (value === "fixed") return "Fixed";
  if (value === "hybrid") return "Hybrid";
  return "";
}

function parseRoiTiers(raw: string, rowNumber: number, errors: string[]): RoiTier[] {
  if (!raw) return [];
  if (raw.trim().startsWith("[")) {
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error("not an array");
      return parsed.map((tier) => ({
        minScore: Number(tier.minScore),
        maxScore: tier.maxScore === "" || tier.maxScore == null ? undefined : Number(tier.maxScore),
        roi: Number(tier.roi),
      }));
    } catch {
      errors.push(`Row ${rowNumber}: roi_tiers JSON is invalid.`);
      return [];
    }
  }

  return raw
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [range, roiRaw] = part.split(":").map((piece) => piece.trim());
      const [minRaw, maxRaw] = range.split("-").map((piece) => piece.trim());
      const tier = {
        minScore: Number(minRaw),
        maxScore: maxRaw ? Number(maxRaw) : undefined,
        roi: Number(roiRaw),
      };
      if (!range || !roiRaw || !Number.isFinite(tier.minScore) || !Number.isFinite(tier.roi)) {
        errors.push(`Row ${rowNumber}: roi_tiers must use min-max:roi, e.g. 700-749:8.75;750-900:8.5.`);
      }
      return tier;
    });
}

function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];
    if (quoted) {
      if (char === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") {
      cell += char;
    }
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

function isImageLogo(logo: string) {
  return /^https?:\/\//i.test(logo) || logo.startsWith("data:image/");
}

function readLogoFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Logo upload failed."));
    reader.readAsDataURL(file);
  });
}

function LogoPreview({ bank, size = 44 }: { bank: Pick<Bank, "logo" | "color" | "short_name">; size?: number }) {
  if (bank.logo && isImageLogo(bank.logo)) {
    return (
      <img
        src={bank.logo}
        alt={`${bank.short_name} logo`}
        className="rounded-lg border border-border bg-white object-contain p-1"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className="flex items-center justify-center rounded-lg font-display font-bold text-white"
      style={{ width: size, height: size, background: bank.color || "#2563eb", fontSize: size * 0.28 }}
    >
      {bank.short_name || bank.logo || "BK"}
    </div>
  );
}

function LogoUpload({
  logo,
  shortName,
  color,
  uploading,
  onFile,
  onClear,
}: {
  logo: string;
  shortName: string;
  color: string;
  uploading: boolean;
  onFile: (file: File) => void;
  onClear: () => void;
}) {
  return (
    <div className="col-span-2 rounded-xl border border-border bg-secondary/30 p-3">
      <div className="flex items-center gap-3">
        <LogoPreview bank={{ logo, short_name: shortName, color }} size={56} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold">Bank logo</p>
          <p className="truncate text-[11px] text-muted-foreground">
            {logo && isImageLogo(logo) ? logo : "Upload PNG, JPG, WebP, or SVG up to 2 MB."}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold hover:bg-secondary">
              {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              Upload
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onFile(file);
                  e.currentTarget.value = "";
                }}
                className="sr-only"
              />
            </label>
            {logo && (
              <button
                type="button"
                onClick={onClear}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold hover:bg-secondary"
              >
                <ImageIcon className="h-3.5 w-3.5" /> Use initials
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Inp({ label, value, onChange, type = "text", step, className = "" }: { label: string; value: string | number; onChange: (v: string) => void; type?: string; step?: string; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
      <input
        type={type}
        step={step}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
      />
    </label>
  );
}

function VintageEdit({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const { years, months } = splitVintageYears(value);
  return (
    <div className="block">
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
      <div className="mt-1 grid grid-cols-2 gap-2">
        <label className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2">
          <input
            type="number"
            min={0}
            max={50}
            step={1}
            value={years || ""}
            aria-label={`${label} years`}
            onChange={(e) => onChange(vintageYearsFromParts(e.target.value, months))}
            className="min-w-0 flex-1 bg-transparent text-sm focus:outline-none"
          />
          <span className="text-xs font-semibold text-muted-foreground">yrs</span>
        </label>
        <label className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2">
          <input
            type="number"
            min={0}
            max={11}
            step={1}
            value={months || ""}
            aria-label={`${label} months`}
            onChange={(e) => onChange(vintageYearsFromParts(years, e.target.value))}
            className="min-w-0 flex-1 bg-transparent text-sm focus:outline-none"
          />
          <span className="text-xs font-semibold text-muted-foreground">mo</span>
        </label>
      </div>
    </div>
  );
}

function SelectF({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: (string | { value: string; label: string })[];
  onChange: (v: string) => void;
}) {
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm">
        {options.map((o) => {
          const item = typeof o === "string" ? { value: o, label: o } : o;
          return <option key={item.value} value={item.value}>{item.label}</option>;
        })}
      </select>
    </label>
  );
}

const SCORE_MIN = 300;
const SCORE_MAX = 900;
const ROI_MIN = 0;
const ROI_MAX = 50;

function clamp(n: number, lo: number, hi: number) {
  if (!Number.isFinite(n)) return lo;
  return Math.min(hi, Math.max(lo, n));
}

function fieldError(raw: string, lo: number, hi: number, label: string): string | null {
  if (raw === "" || raw === "-") return `${label} is required.`;
  if (!/^-?\d*\.?\d+$/.test(raw.trim())) return `${label} must be a valid number (digits only).`;
  const n = Number(raw);
  if (!Number.isFinite(n)) return `${label} must be a number.`;
  if (n < lo) return `${label} is too low — minimum allowed is ${lo}.`;
  if (n > hi) return `${label} is too high — maximum allowed is ${hi}.`;
  return null;
}

// Returns the index of another tier whose range overlaps with [lo, hi], or -1.
function findOverlapIndex(tiers: RoiTier[], idx: number, lo: number, hi: number): number {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return -1;
  for (let j = 0; j < tiers.length; j++) {
    if (j === idx) continue;
    const t = tiers[j];
    if (!Number.isFinite(t.minScore)) continue;
    const tHi = Number.isFinite(t.maxScore as number) ? (t.maxScore as number) : SCORE_MAX;
    if (lo <= tHi && t.minScore <= hi) return j;
  }
  return -1;
}

function validateTiers(tiers: RoiTier[]): string[] {
  const errors: string[] = [];
  for (const t of tiers) {
    if (!Number.isFinite(t.minScore) || t.minScore < SCORE_MIN || t.minScore > SCORE_MAX) {
      errors.push(`Min CIBIL must be between ${SCORE_MIN} and ${SCORE_MAX}.`);
    }
    if (t.maxScore != null) {
      if (!Number.isFinite(t.maxScore) || t.maxScore < SCORE_MIN || t.maxScore > SCORE_MAX) {
        errors.push(`Max CIBIL must be between ${SCORE_MIN} and ${SCORE_MAX}.`);
      } else if (Number.isFinite(t.minScore) && t.maxScore < t.minScore) {
        errors.push(`Max CIBIL (${t.maxScore}) must be ≥ Min CIBIL (${t.minScore}).`);
      }
    }
    if (!Number.isFinite(t.roi) || t.roi < ROI_MIN || t.roi > ROI_MAX) {
      errors.push(`ROI must be between ${ROI_MIN}% and ${ROI_MAX}%.`);
    }
  }
  // Detect overlapping ranges
  const ranges = tiers.map((t) => ({
    lo: t.minScore,
    hi: Number.isFinite(t.maxScore as number) ? (t.maxScore as number) : SCORE_MAX,
  }));
  for (let i = 0; i < ranges.length; i++) {
    for (let j = i + 1; j < ranges.length; j++) {
      if (ranges[i].lo <= ranges[j].hi && ranges[j].lo <= ranges[i].hi) {
        errors.push(`Tier ranges overlap: ${ranges[i].lo}–${ranges[i].hi} and ${ranges[j].lo}–${ranges[j].hi}.`);
      }
    }
  }
  return Array.from(new Set(errors));
}

function TiersEditor({ tiers, baseRoi, onChange }: { tiers: RoiTier[]; baseRoi: number; onChange: (tiers: RoiTier[]) => void }) {
  // Keep insertion order while editing so inputs don't jump/lose focus mid-typing.
  const errors = validateTiers(tiers);

  // Raw string buffers per row so users can type freely
  type Field = "minScore" | "maxScore" | "roi";
  const [drafts, setDrafts] = useState<Record<number, Partial<Record<Field, string>>>>({});

  function setDraft(idx: number, field: Field, value: string) {
    setDrafts((d) => ({ ...d, [idx]: { ...d[idx], [field]: value } }));
    if (value === "") {
      if (field === "maxScore") {
        onChange(tiers.map((t, i) => (i === idx ? { ...t, maxScore: undefined } : t)));
      }
      return;
    }
    const num = Number(value);
    if (Number.isFinite(num)) {
      onChange(tiers.map((t, i) => (i === idx ? { ...t, [field]: num } : t)));
    }
  }

  function commit(idx: number, field: Field, value: string) {
    if (field === "maxScore" && value === "") {
      setDrafts((d) => {
        const next = { ...d };
        if (next[idx]) {
          const row = { ...next[idx] };
          delete row[field];
          if (Object.keys(row).length === 0) delete next[idx]; else next[idx] = row;
        }
        return next;
      });
      onChange(tiers.map((t, i) => (i === idx ? { ...t, maxScore: undefined } : t)));
      return;
    }
    const num = Number(value);
    const clamped =
      field === "roi"
        ? Number(clamp(num, ROI_MIN, ROI_MAX).toFixed(2))
        : Math.round(clamp(num, SCORE_MIN, SCORE_MAX));
    setDrafts((d) => {
      const next = { ...d };
      if (next[idx]) {
        const row = { ...next[idx] };
        delete row[field];
        if (Object.keys(row).length === 0) delete next[idx]; else next[idx] = row;
      }
      return next;
    });
    onChange(tiers.map((t, i) => (i === idx ? { ...t, [field]: clamped } : t)));
  }

  function remove(idx: number) {
    onChange(tiers.filter((_, i) => i !== idx));
    setDrafts({});
  }
  function add() {
    onChange([...tiers, { minScore: SCORE_MIN, maxScore: SCORE_MAX, roi: clamp(baseRoi, ROI_MIN, ROI_MAX) }]);
  }

  return (
    <div className="mt-5 rounded-xl border border-border bg-secondary/30 p-4">
      <div className="mb-1 flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold">CIBIL-based ROI tiers</p>
          <p className="text-[11px] text-muted-foreground">
            Define a CIBIL range ({SCORE_MIN}–{SCORE_MAX}) and the ROI to apply when a borrower's score falls inside it. Leave Max empty for an open-ended upper bound. No tiers = base ROI ({baseRoi}%).
          </p>
        </div>
        <button
          type="button"
          onClick={add}
          className="flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold hover:bg-secondary"
        >
          <Plus className="h-3.5 w-3.5" /> Add tier
        </button>
      </div>

      {errors.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-lg border border-destructive/40 bg-destructive/5 p-2 text-[11px] text-destructive">
          {errors.map((e, i) => (
            <li key={i}>• {e}</li>
          ))}
        </ul>
      )}

      {tiers.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-border bg-background/50 px-3 py-3 text-center text-xs text-muted-foreground">
          No tiers configured. All borrowers get the base ROI.
        </p>
      ) : (
        <div className="mt-3 space-y-2">
          {tiers.map((t, i) => {
            const minRaw = drafts[i]?.minScore ?? String(t.minScore);
            const maxRaw = drafts[i]?.maxScore ?? (t.maxScore == null ? "" : String(t.maxScore));
            const roiRaw = drafts[i]?.roi ?? String(t.roi);
            const minErr = fieldError(minRaw, SCORE_MIN, SCORE_MAX, "Min CIBIL");
            const maxErr = maxRaw === "" ? null : fieldError(maxRaw, SCORE_MIN, SCORE_MAX, "Max CIBIL");
            const minNum = Number(minRaw);
            const maxNum = maxRaw === "" ? SCORE_MAX : Number(maxRaw);
            const rangeErr =
              !minErr && !maxErr && maxRaw !== "" && maxNum < minNum
                ? `Max CIBIL (${maxNum}) cannot be lower than Min CIBIL (${minNum}).`
                : null;
            const overlapIdx =
              !minErr && !maxErr && !rangeErr ? findOverlapIndex(tiers, i, minNum, maxNum) : -1;
            const overlapErr =
              overlapIdx >= 0
                ? (() => {
                    const o = tiers[overlapIdx];
                    const oHi = Number.isFinite(o.maxScore as number) ? (o.maxScore as number) : SCORE_MAX;
                    return `Overlaps tier #${overlapIdx + 1} (${o.minScore}–${oHi}). Adjust Min or Max so ranges don't intersect.`;
                  })()
                : null;
            const roiErr = fieldError(roiRaw, ROI_MIN, ROI_MAX, "ROI");
            const inputCls = (err: string | null) =>
              `mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm focus:outline-none focus:ring-2 ${err ? "border-destructive focus:ring-destructive/40" : "border-border focus:ring-primary/40"}`;
            return (
              <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] items-start gap-2 rounded-lg border border-border bg-card p-2">
                <label className="block">
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Min CIBIL #{i + 1}</span>
                  <input
                    type="number" inputMode="numeric" min={SCORE_MIN} max={SCORE_MAX} step={1}
                    aria-invalid={!!(minErr || rangeErr || overlapErr)}
                    value={minRaw}
                    onChange={(e) => setDraft(i, "minScore", e.target.value)}
                    onBlur={(e) => commit(i, "minScore", e.target.value)}
                    className={inputCls(minErr || rangeErr || overlapErr)}
                  />
                  {minErr && <p className="mt-1 text-[10px] font-medium text-destructive">{minErr}</p>}
                </label>
                <label className="block">
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Max CIBIL</span>
                  <input
                    type="number" inputMode="numeric" min={SCORE_MIN} max={SCORE_MAX} step={1}
                    placeholder={`empty = ${SCORE_MAX}`}
                    aria-invalid={!!(maxErr || rangeErr || overlapErr)}
                    value={maxRaw}
                    onChange={(e) => setDraft(i, "maxScore", e.target.value)}
                    onBlur={(e) => commit(i, "maxScore", e.target.value)}
                    className={inputCls(maxErr || rangeErr || overlapErr)}
                  />
                  {(maxErr || rangeErr) && <p className="mt-1 text-[10px] font-medium text-destructive">{maxErr ?? rangeErr}</p>}
                  {!maxErr && !rangeErr && overlapErr && (
                    <p className="mt-1 text-[10px] font-medium text-destructive">{overlapErr}</p>
                  )}
                </label>
                <label className="block">
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground">ROI (%)</span>
                  <input
                    type="number" inputMode="decimal" min={ROI_MIN} max={ROI_MAX} step="0.01"
                    aria-invalid={!!roiErr}
                    value={roiRaw}
                    onChange={(e) => setDraft(i, "roi", e.target.value)}
                    onBlur={(e) => commit(i, "roi", e.target.value)}
                    className={inputCls(roiErr)}
                  />
                  {roiErr && <p className="mt-1 text-[10px] font-medium text-destructive">{roiErr}</p>}
                </label>
                <button
                  type="button"
                  onClick={() => remove(i)}
                  className="mt-5 rounded-md p-1.5 text-destructive hover:bg-destructive/10"
                  aria-label="Remove tier"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <Simulator tiers={tiers} baseRoi={baseRoi} />
    </div>
  );
}

function Simulator({ tiers, baseRoi }: { tiers: RoiTier[]; baseRoi: number }) {
  const [raw, setRaw] = useState("750");
  const score = Number(raw);
  const valid = raw !== "" && Number.isFinite(score) && score >= SCORE_MIN && score <= SCORE_MAX;

  let appliedRoi = baseRoi;
  let matched: RoiTier | null = null;
  if (valid) {
    const candidates = tiers.filter(
      (t) =>
        Number.isFinite(t.minScore) &&
        Number.isFinite(t.roi) &&
        score >= t.minScore &&
        (!Number.isFinite(t.maxScore as number) || score <= (t.maxScore as number)),
    );
    if (candidates.length > 0) {
      matched = [...candidates].sort((a, b) => b.minScore - a.minScore)[0];
      appliedRoi = matched.roi;
    }
  }

  return (
    <div className="mt-4 rounded-xl border border-border bg-background/60 p-3">
      <p className="text-xs font-semibold">CIBIL → ROI simulator</p>
      <p className="text-[11px] text-muted-foreground">
        Enter a borrower CIBIL score to preview which tier and ROI would apply.
      </p>
      <div className="mt-2 flex items-end gap-2">
        <label className="block flex-1">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Test CIBIL ({SCORE_MIN}–{SCORE_MAX})</span>
          <input
            type="number"
            inputMode="numeric"
            min={SCORE_MIN}
            max={SCORE_MAX}
            step={1}
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </label>
        <div className="min-w-[140px] rounded-md border border-border bg-card px-3 py-2 text-right">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Applied ROI</p>
          <p className="text-base font-bold">{valid ? `${appliedRoi}%` : "—"}</p>
        </div>
      </div>
      {!valid ? (
        <p className="mt-2 text-[11px] text-destructive">Enter a CIBIL score between {SCORE_MIN} and {SCORE_MAX}.</p>
      ) : matched ? (
        <p className="mt-2 text-[11px] text-emerald-600">
          ✓ Tier match: {matched.minScore}–{Number.isFinite(matched.maxScore as number) ? matched.maxScore : SCORE_MAX} → {matched.roi}%
        </p>
      ) : (
        <p className="mt-2 text-[11px] text-muted-foreground">
          No tier matches — falling back to base ROI ({baseRoi}%).
        </p>
      )}
    </div>
  );
}

