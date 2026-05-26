import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  BANKS,
  defaultVintageCriteria,
  defaultMaxFoirPct,
  ensureDefaultGovernmentCharges,
  inferBankType,
  normalizeBankType,
  normalizeFoirPct,
  normalizeVintageYears,
  type Bank,
  type BankType,
} from "./loan-data";

type Row = {
  id: string;
  slug: string;
  name: string;
  short_name: string;
  bank_type?: BankType | string | null;
  logo: string;
  color: string;
  roi: number;
  roi_type: string;
  processing_fee_pct: number;
  processing_fee_min: number;
  processing_fee_max: number;
  max_tenure_years: number;
  max_foir_pct?: number | null;
  min_salaried_vintage_years?: number | null;
  min_business_vintage_years?: number | null;
  foreclosure_charges_pct: number;
  prepayment_charges_pct: number;
  insurance_required: boolean;
  approval_days: number;
  hidden_charges: { label: string; amount: string }[] | null;
  perks: string[] | null;
  roi_tiers: { minScore: number; maxScore?: number | null; roi: number }[] | null;
  active: boolean;
};

function mapRow(r: Row): Bank {
  const bankType = r.bank_type ? normalizeBankType(r.bank_type) : inferBankType({ id: r.slug || r.id, name: r.name, shortName: r.short_name });
  const vintageDefaults = defaultVintageCriteria(bankType);
  return {
    id: r.slug || r.id,
    dbId: r.id,
    name: r.name,
    shortName: r.short_name,
    bankType,
    logo: r.logo || r.short_name,
    color: r.color || "#000000",
    roi: Number(r.roi),
    roiType: (r.roi_type as Bank["roiType"]) || "Floating",
    processingFeePct: Number(r.processing_fee_pct),
    processingFeeMin: Number(r.processing_fee_min),
    processingFeeMax: Number(r.processing_fee_max),
    maxTenureYears: r.max_tenure_years,
    maxFoirPct: normalizeFoirPct(r.max_foir_pct, defaultMaxFoirPct(bankType)),
    minSalariedVintageYears: normalizeVintageYears(r.min_salaried_vintage_years, vintageDefaults.salaried),
    minBusinessVintageYears: normalizeVintageYears(r.min_business_vintage_years, vintageDefaults.business),
    foreclosureChargesPct: Number(r.foreclosure_charges_pct),
    prepaymentChargesPct: Number(r.prepayment_charges_pct),
    insuranceRequired: r.insurance_required,
    approvalDays: r.approval_days,
    hiddenCharges: ensureDefaultGovernmentCharges(Array.isArray(r.hidden_charges) ? r.hidden_charges : []),
    perks: Array.isArray(r.perks) ? r.perks : [],
    roiTiers: Array.isArray(r.roi_tiers)
      ? r.roi_tiers
          .map((t) => {
            const max = t.maxScore == null ? undefined : Number(t.maxScore);
            return {
              minScore: Number(t.minScore),
              maxScore: Number.isFinite(max as number) ? (max as number) : undefined,
              roi: Number(t.roi),
            };
          })
          .filter((t) => Number.isFinite(t.minScore) && Number.isFinite(t.roi))
      : [],
  };
}

export function useBanks() {
  const [banks, setBanks] = useState<Bank[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const { data, error } = await supabase
          .from("banks")
          .select("*")
          .eq("active", true)
          .order("roi");
        if (cancelled) return;
        if (!error && data) {
          setBanks((data as unknown as Row[]).map(mapRow));
        } else {
          setBanks(error ? BANKS : []);
        }
      } catch (error) {
        console.warn("[Banks] Remote bank list failed; using built-in banks.", error);
        if (!cancelled) setBanks(BANKS);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();

    const channel = supabase
      .channel("banks-live")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "banks" },
        () => load(),
      )
      .subscribe();

    function onFocus() {
      load();
    }
    window.addEventListener("focus", onFocus);

    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
      supabase.removeChannel(channel);
    };
  }, []);

  return { banks, loading };
}

