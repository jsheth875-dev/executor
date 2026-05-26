import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth-store";
import { calculateEligibility, EligibilityInput, EligibilityResult } from "./loan-data";
import { supabase } from "@/integrations/supabase/client";
import { isSupabaseUuid } from "./user-id";
import { clearBrowserUserData } from "./local-user-data";

const key = (uid: string) => `loanmatch.profile.${uid}.v1`;
const kycKey = (uid: string) => `loanmatch.kyc.${uid}`;

export type Profile = EligibilityInput & {
  name: string;
  phone: string;
  onboarded: boolean;
};

const DEFAULT: Profile = {
  name: "",
  phone: "",
  monthlyIncome: 0,
  existingEmi: 0,
  creditScore: 0,
  age: 0,
  employmentType: "Salaried",
  serviceVintageYears: 0,
  businessVintageYears: 0,
  propertyValue: 0,
  downPayment: 0,
  city: "",
  onboarded: false,
};

type StoredProfile = Partial<Profile> & { _userEdited?: Partial<Record<keyof Profile, true>> };
const KYC_PROFILE_KEYS: (keyof Profile)[] = [
  "monthlyIncome",
  "existingEmi",
  "creditScore",
  "age",
  "employmentType",
  "serviceVintageYears",
  "businessVintageYears",
  "propertyValue",
  "downPayment",
  "city",
];

function readStored(uid: string | null | undefined): StoredProfile {
  if (!uid || typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(key(uid));
    return raw ? (JSON.parse(raw) as StoredProfile) : {};
  } catch {
    return {};
  }
}

function readKycLocal(uid: string | null | undefined) {
  if (!uid || typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(kycKey(uid));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function firstPresent<T>(...values: (T | null | undefined)[]): T | undefined {
  return values.find((v) => v !== undefined && v !== null && v !== "") as T | undefined;
}

function readNumber(...values: (number | string | null | undefined)[]) {
  const raw = firstPresent(...values);
  if (raw === undefined) return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function normalizeEmployment(value: unknown): Profile["employmentType"] | undefined {
  if (value === "Salaried") return "Salaried";
  if (value === "Self-employed") return "Self-employed";
  if (value === "Business") return "Business";
  return undefined;
}

function mapKycToProfile(kyc: {
  monthly_income?: number | null;
  monthlyIncome?: number;
  existing_emi?: number | null;
  existingEmi?: number | null;
  employment_type?: string | null;
  employmentType?: string;
  service_vintage_years?: number | null;
  serviceVintageYears?: number | null;
  business_vintage_years?: number | null;
  businessVintageYears?: number | null;
  property_value?: number | null;
  propertyValue?: number;
  down_payment?: number | null;
  downPayment?: number;
  property_city?: string | null;
  propertyCity?: string;
  dob?: string | null;
  cibil_score?: number | null;
  cibilScore?: number;
}): Partial<Profile> {
  const next: Partial<Profile> = {};
  const employment = normalizeEmployment(firstPresent(kyc.employment_type, kyc.employmentType));
  if (employment) next.employmentType = employment;

  let age = 0;
  if (kyc.dob) {
    const d = new Date(kyc.dob);
    if (!isNaN(d.getTime())) age = Math.floor((Date.now() - d.getTime()) / (365.25 * 24 * 3600 * 1000));
  }
  if (age > 0) next.age = age;

  const monthlyIncome = readNumber(kyc.monthly_income, kyc.monthlyIncome);
  if (monthlyIncome && monthlyIncome > 0) next.monthlyIncome = monthlyIncome;

  const propertyValue = readNumber(kyc.property_value, kyc.propertyValue);
  if (propertyValue && propertyValue > 0) next.propertyValue = propertyValue;

  const downPayment = readNumber(kyc.down_payment, kyc.downPayment);
  if (downPayment !== undefined) next.downPayment = Math.max(0, downPayment);

  const existingEmi = readNumber(kyc.existing_emi, kyc.existingEmi);
  if (existingEmi !== undefined) next.existingEmi = Math.max(0, existingEmi);

  const serviceVintageYears = readNumber(kyc.service_vintage_years, kyc.serviceVintageYears);
  if (serviceVintageYears !== undefined) next.serviceVintageYears = Math.max(0, serviceVintageYears);

  const businessVintageYears = readNumber(kyc.business_vintage_years, kyc.businessVintageYears);
  if (businessVintageYears !== undefined) next.businessVintageYears = Math.max(0, businessVintageYears);

  const city = firstPresent(kyc.property_city, kyc.propertyCity);
  if (city) next.city = city;

  const credit = readNumber(kyc.cibil_score, kyc.cibilScore);
  if (credit && credit > 0) next.creditScore = credit;

  return next;
}

function stripLocalCibilProfileSource<T extends Record<string, any> | null>(value: T): T {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const next = { ...value };
  delete next.cibilScore;
  delete next.cibil_score;
  delete next.cibilReportPath;
  delete next.cibil_report_path;
  return next as T;
}

function merge(displayName: string, stored: StoredProfile, kyc: Partial<Profile>, phone: string): Profile {
  const edited = stored._userEdited ?? {};
  const next: Profile = { ...DEFAULT, name: displayName, phone };
  // Apply KYC values first
  (Object.keys(kyc) as (keyof Profile)[]).forEach((k) => {
    const v = kyc[k];
    if (v !== undefined && v !== "" && v !== 0) (next as any)[k] = v;
  });
  // User-edited fields override KYC
  (Object.keys(stored) as (keyof Profile)[]).forEach((k) => {
    if (k === "name") return;
    if (k === "creditScore") return;
    if (KYC_PROFILE_KEYS.includes(k) && Object.prototype.hasOwnProperty.call(kyc, k)) return;
    if (edited[k] && stored[k] !== undefined) (next as any)[k] = stored[k];
  });
  return next;
}

export function useProfile() {
  const { user, fullName } = useAuth();
  const displayName = useMemo(
    () => fullName || user?.email?.split("@")[0] || DEFAULT.name,
    [fullName, user?.email],
  );
  const [profile, setProfile] = useState<Profile>(DEFAULT);
  const [eligibility, setEligibility] = useState<EligibilityResult>(() => calculateEligibility(DEFAULT));

  useEffect(() => {
    let active = true;
    setProfile({ ...DEFAULT, name: displayName });
    setEligibility(calculateEligibility(DEFAULT));
    async function hydrate() {
      let stored = readStored(user?.id);
      let localKyc = readKycLocal(user?.id);
      let phone = "";
      let remoteKyc: any = null;
      let remoteProfileFound = false;

      if (isSupabaseUuid(user?.id)) {
        try {
          const [{ data: prof }, { data: kycRow }] = await Promise.all([
            supabase.from("profiles").select("phone, full_name").eq("id", user.id).maybeSingle(),
            supabase.from("kyc_submissions").select("*").eq("user_id", user.id).maybeSingle(),
          ]);
          if (!active) return;
          remoteProfileFound = !!prof;
          phone = prof?.phone ?? "";
          remoteKyc = kycRow;
          if (!remoteProfileFound && !remoteKyc) {
            clearBrowserUserData([user.id]);
            stored = {};
            localKyc = null;
          } else if (!remoteKyc) {
            window.localStorage.removeItem(kycKey(user.id));
            localKyc = null;
          }
        } catch (error) {
          console.warn("[Profile] Remote profile lookup failed; using local profile.", error);
        }
      }

      const localProfile = mapKycToProfile(
        remoteKyc && !remoteKyc.cibil_score && !remoteKyc.cibil_report_path
          ? (stripLocalCibilProfileSource(localKyc) ?? {})
          : (localKyc ?? {}),
      );
      const remoteProfile = mapKycToProfile(remoteKyc ?? {});
      const kycMapped = remoteKyc
        ? { ...localProfile, ...remoteProfile }
        : { ...remoteProfile, ...localProfile };
      const merged = merge(displayName, stored, kycMapped, phone);
      if (!active) return;
      setProfile(merged);
      setEligibility(calculateEligibility(merged));
    }
    hydrate();
    return () => {
      active = false;
    };
  }, [user?.id, displayName]);

  function update(patch: Partial<Profile>) {
    setProfile((prev) => {
      const next = { ...prev, ...patch };
      try {
        if (user?.id) {
          const stored = readStored(user.id);
          const edited = { ...(stored._userEdited ?? {}) };
          (Object.keys(patch) as (keyof Profile)[]).forEach((k) => {
            edited[k] = true;
          });
          localStorage.setItem(
            key(user.id),
            JSON.stringify({ ...stored, ...patch, _userEdited: edited }),
          );
        }
      } catch {}
      setEligibility(calculateEligibility(next));
      return next;
    });
  }

  return { profile, eligibility, update };
}
