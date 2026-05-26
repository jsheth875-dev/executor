import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isSupabaseUuid } from "./user-id";
import { clearBrowserUserData } from "./local-user-data";

export type KycData = {
  pan: string;
  aadhaar: string;
  dob: string; // YYYY-MM-DD
  fullName: string;
  address: string;
  panCardPath?: string;
  aadhaarCardPath?: string;
  employmentType: "Salaried" | "Self-employed" | "Business";
  monthlyIncome: number;
  existingEmi: number | null;
  serviceVintageYears: number;
  businessVintageYears: number;
  bankName: string;
  salarySlipName?: string;
  bankStatementName?: string;
  propertyType: "Apartment" | "Independent House" | "Plot" | "Under Construction";
  propertyCity: string;
  propertyValue: number;
  downPayment: number;
  cibilScore?: number;
  cibilReportPath?: string;
  completedAt?: string;
};

const DEFAULT: KycData = {
  pan: "",
  aadhaar: "",
  dob: "",
  fullName: "",
  address: "",
  employmentType: "Salaried",
  monthlyIncome: 0,
  existingEmi: null,
  serviceVintageYears: 0,
  businessVintageYears: 0,
  bankName: "",
  propertyType: "Apartment",
  propertyCity: "",
  propertyValue: 0,
  downPayment: 0,
};

const key = (uid: string) => `loanmatch.kyc.${uid}`;

function mapRemoteKyc(row: any): Partial<KycData> {
  if (!row) return {};
  return {
    pan: row.pan ?? "",
    aadhaar: row.aadhaar ?? "",
    dob: row.dob ?? "",
    fullName: row.kyc_full_name ?? "",
    address: row.kyc_address ?? "",
    panCardPath: row.pan_card_path ?? undefined,
    aadhaarCardPath: row.aadhaar_card_path ?? undefined,
    employmentType: row.employment_type ?? "Salaried",
    monthlyIncome: Number(row.monthly_income ?? 0) || 0,
    existingEmi: row.existing_emi == null ? null : Number(row.existing_emi) || 0,
    serviceVintageYears: Number(row.service_vintage_years ?? 0) || 0,
    businessVintageYears: Number(row.business_vintage_years ?? 0) || 0,
    bankName: row.bank_name ?? "",
    salarySlipName: row.salary_slip_path ?? undefined,
    bankStatementName: row.bank_statement_path ?? undefined,
    propertyType: row.property_type ?? "Apartment",
    propertyCity: row.property_city ?? "",
    propertyValue: Number(row.property_value ?? 0) || 0,
    downPayment: Number(row.down_payment ?? 0) || 0,
    cibilScore: Number(row.cibil_score ?? 0) || undefined,
    cibilReportPath: row.cibil_report_path ?? undefined,
    completedAt: row.completed_at ?? undefined,
  };
}

function mergeKyc(remote: Partial<KycData>, local: Partial<KycData>): KycData {
  const next = { ...DEFAULT, ...remote };
  (Object.entries(local) as [keyof KycData, any][]).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "" && v !== 0) (next as any)[k] = v;
  });
  return next;
}

function stripLocalCibil(local: Partial<KycData>): Partial<KycData> {
  const next = { ...local };
  delete next.cibilScore;
  delete next.cibilReportPath;
  return next;
}

export function isOnboarded(uid: string | null | undefined): boolean {
  if (!uid || typeof window === "undefined") return false;
  try {
    const raw = localStorage.getItem(key(uid));
    if (!raw) return false;
    const data = JSON.parse(raw) as KycData;
    return !!data.completedAt;
  } catch {
    return false;
  }
}

export function useKyc(uid: string | null | undefined) {
  const [data, setData] = useState<KycData>(DEFAULT);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    setLoaded(false);
    setData(DEFAULT);
    if (!uid) {
      setLoaded(true);
      return () => {
        active = false;
      };
    }
    const userId = uid;
    async function hydrate() {
      let local: Partial<KycData> = {};
      let remote: Partial<KycData> = {};
      try {
        const raw = localStorage.getItem(key(userId));
        if (raw) local = JSON.parse(raw) as Partial<KycData>;
      } catch {}
      if (isSupabaseUuid(userId)) {
        try {
          const { data: row } = await supabase.from("kyc_submissions").select("*").eq("user_id", userId).maybeSingle();
          if (!row) {
            clearBrowserUserData([userId]);
            local = {};
            remote = {};
          }
          remote = mapRemoteKyc(row);
          if (row && !row.cibil_score && !row.cibil_report_path) {
            local = stripLocalCibil(local);
          }
        } catch {}
      }
      if (!active) return;
      const next = mergeKyc(remote, local);
      setData(next);
      try {
        localStorage.setItem(key(userId), JSON.stringify(next));
      } catch {}
      setLoaded(true);
    }
    void hydrate();
    return () => {
      active = false;
    };
  }, [uid]);

  const update = useCallback(
    (patch: Partial<KycData>) => {
      setData((prev) => {
        const next = { ...prev, ...patch };
        if (uid) {
          try {
            localStorage.setItem(key(uid), JSON.stringify(next));
          } catch {}
        }
        return next;
      });
    },
    [uid],
  );

  const complete = useCallback(() => {
    if (!uid) return;
    const next = { ...data, completedAt: new Date().toISOString() };
    try {
      localStorage.setItem(key(uid), JSON.stringify(next));
    } catch {}
    setData(next);
  }, [uid, data]);

  return { data, update, complete, loaded };
}
