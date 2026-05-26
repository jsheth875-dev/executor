import { createServerFn } from "@tanstack/react-start";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { isSupabaseUuid } from "./user-id";
import { checkLeadCreationLimit } from "./lead-limits";

type SubmitApplicationInput = {
  firebaseUid: string;
  phoneNumber?: string | null;
  fullName?: string | null;
  pan?: string | null;
  aadhaar?: string | null;
  dob?: string | null;
  address?: string | null;
  panCardPath?: string | null;
  aadhaarCardPath?: string | null;
  employmentType?: string | null;
  monthlyIncome?: number | null;
  existingEmi?: number | null;
  serviceVintageYears?: number | null;
  businessVintageYears?: number | null;
  bankName?: string | null;
  salarySlipPath?: string | null;
  bankStatementPath?: string | null;
  propertyType?: string | null;
  propertyCity?: string | null;
  propertyValue: number;
  downPayment: number;
  cibilScore?: number | null;
  cibilReportPath?: string | null;
  extraData?: Record<string, unknown>;
};

type CreateFreshLeadInput = {
  firebaseUid: string;
  phoneNumber?: string | null;
  fullName?: string | null;
  bankSlug: string;
  bankName?: string | null;
  bankShortName?: string | null;
  loanAmount: number;
  tenureYears: number;
  emi?: number | null;
  roi?: number | null;
  processingFee?: number | null;
};

function cleanPhone(phone?: string | null) {
  const value = phone?.trim();
  return value || null;
}

async function findAuthUserIdByEmail(email: string) {
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return null;
    const found = data.users.find((user) => user.email?.toLowerCase() === email.toLowerCase());
    if (found?.id) return found.id;
    if (data.users.length < 1000) return null;
  }
  return null;
}

async function findOrCreateCustomer(input: SubmitApplicationInput) {
  const phone = cleanPhone(input.phoneNumber);
  const fullName = input.fullName?.trim() || phone || "Loan applicant";

  if (isSupabaseUuid(input.firebaseUid)) {
    await supabaseAdmin.from("profiles").upsert({
      id: input.firebaseUid,
      full_name: fullName,
      phone,
    });
    return input.firebaseUid;
  }

  if (phone) {
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .eq("phone", phone)
      .maybeSingle();
    if (profile?.id) return profile.id;
  }

  const syntheticEmail = `${input.firebaseUid.replace(/[^a-zA-Z0-9._-]/g, "_")}@firebase.loanmatch.local`;
  const { data: existingEmailProfile } = await supabaseAdmin
    .from("profiles")
    .select("id")
    .eq("email", syntheticEmail)
    .maybeSingle();
  if (existingEmailProfile?.id) return existingEmailProfile.id;

  const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
    email: syntheticEmail,
    email_confirm: true,
    user_metadata: {
      full_name: fullName,
      phone,
      firebase_uid: input.firebaseUid,
    },
  });
  if (error || !created.user?.id) {
    if (/already|exists|registered/i.test(error?.message ?? "")) {
      const existingAuthId = await findAuthUserIdByEmail(syntheticEmail);
      if (existingAuthId) {
        await supabaseAdmin.from("profiles").upsert({
          id: existingAuthId,
          email: syntheticEmail,
          full_name: fullName,
          phone,
        });
        return existingAuthId;
      }
    }
    throw new Error(error?.message ?? "Unable to create customer account");
  }

  await supabaseAdmin.from("profiles").upsert({
    id: created.user.id,
    email: syntheticEmail,
    full_name: fullName,
    phone,
  });

  return created.user.id;
}

function makeLocalApplicationNumber() {
  const year = new Date().getFullYear();
  const timePart = Date.now().toString().slice(-6);
  const randomPart = Math.floor(Math.random() * 100).toString().padStart(2, "0");
  return `LA-${year}-${timePart}${randomPart}`;
}

function makeLocalLeadNumber() {
  const year = new Date().getFullYear();
  const timePart = Date.now().toString().slice(-6);
  const randomPart = Math.floor(Math.random() * 100).toString().padStart(2, "0");
  return `LD-${year}-${timePart}${randomPart}`;
}

function hasSupabaseAdminEnv() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function generateApplicationNumber() {
  const { data, error } = await supabaseAdmin.rpc("generate_application_number");
  if (!error && data) return data;
  console.warn("[submitLoanApplication] Falling back to local application number", error);
  return makeLocalApplicationNumber();
}

async function generateLeadNumber() {
  const { data, error } = await supabaseAdmin.rpc("generate_lead_number");
  if (!error && data) return data;
  console.warn("[createFreshLoanLead] Falling back to local lead number", error);
  return makeLocalLeadNumber();
}

function isMissingColumnError(error: { message?: string; code?: string } | null | undefined, column: string) {
  const message = error?.message ?? "";
  return error?.code === "PGRST204" || (message.includes(column) && /column|schema cache|not found/i.test(message));
}

async function saveKycBestEffort(userId: string, data: SubmitApplicationInput) {
  const completedAt = new Date().toISOString();
  const fullPayload = {
    user_id: userId,
    pan: data.pan || null,
    aadhaar: data.aadhaar || null,
    dob: data.dob || null,
    kyc_full_name: data.fullName || null,
    kyc_address: data.address || null,
    pan_card_path: data.panCardPath || null,
    aadhaar_card_path: data.aadhaarCardPath || null,
    employment_type: data.employmentType || null,
    monthly_income: data.monthlyIncome ?? null,
    existing_emi: data.existingEmi ?? 0,
    service_vintage_years: data.serviceVintageYears ?? null,
    business_vintage_years: data.businessVintageYears ?? null,
    bank_name: data.bankName || null,
    salary_slip_path: data.salarySlipPath || null,
    bank_statement_path: data.bankStatementPath || null,
    property_type: data.propertyType || null,
    property_city: data.propertyCity || null,
    property_value: data.propertyValue,
    down_payment: data.downPayment,
    cibil_score: data.cibilScore ?? null,
    cibil_report_path: data.cibilReportPath || null,
    extra_data: (data.extraData ?? {}) as Json,
    completed_at: completedAt,
  };

  const { error } = await supabaseAdmin
    .from("kyc_submissions")
    .upsert(fullPayload, { onConflict: "user_id" });
  if (!error) return;

  console.warn("[submitLoanApplication] Full KYC save failed; retrying minimal payload", error);
  const minimalPayload = {
    user_id: userId,
    pan: data.pan || null,
    aadhaar: data.aadhaar || null,
    employment_type: data.employmentType || null,
    monthly_income: data.monthlyIncome ?? null,
    bank_name: data.bankName || null,
    salary_slip_path: data.salarySlipPath || null,
    bank_statement_path: data.bankStatementPath || null,
    property_type: data.propertyType || null,
    property_city: data.propertyCity || null,
    property_value: data.propertyValue,
    down_payment: data.downPayment,
    completed_at: completedAt,
  };
  const { error: minimalError } = await supabaseAdmin
    .from("kyc_submissions")
    .upsert(minimalPayload, { onConflict: "user_id" });
  if (minimalError) {
    console.warn("[submitLoanApplication] Minimal KYC save failed; continuing application creation", minimalError);
  }
}

async function resolveBankForLead(bankSlug: string) {
  const bySlug = await supabaseAdmin
    .from("banks")
    .select("id, name, short_name")
    .eq("slug", bankSlug)
    .maybeSingle();
  if (bySlug.data?.id) return bySlug.data;

  if (isSupabaseUuid(bankSlug)) {
    const byId = await supabaseAdmin
      .from("banks")
      .select("id, name, short_name")
      .eq("id", bankSlug)
      .maybeSingle();
    if (byId.data?.id) return byId.data;
  }

  throw new Error("Selected bank was not found. Please refresh offers and try again.");
}

export const submitLoanApplication = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => data as SubmitApplicationInput)
  .handler(async ({ data }) => {
    if (!data.firebaseUid) throw new Error("Missing customer id");
    if (!data.propertyValue || data.propertyValue < 500000) throw new Error("Invalid property value");
    if (data.downPayment < 0 || data.downPayment >= data.propertyValue) throw new Error("Invalid down payment");

    const loanAmount = Math.max(0, data.propertyValue - data.downPayment);
    if (!hasSupabaseAdminEnv()) {
      return {
        applicationNumber: makeLocalApplicationNumber(),
        userId: data.firebaseUid,
        localOnly: true,
        loanAmount,
        createdAt: new Date().toISOString(),
      };
    }

    const userId = await findOrCreateCustomer(data);
    let age = 30;
    if (data.dob) {
      const d = new Date(data.dob);
      if (!Number.isNaN(d.getTime())) {
        age = Math.floor((Date.now() - d.getTime()) / (365.25 * 24 * 3600 * 1000));
      }
    }
    const tenureYears = Math.min(30, Math.max(5, 60 - age));
    const annualRate = 8.7;
    const r = annualRate / 12 / 100;
    const n = tenureYears * 12;
    const emi =
      loanAmount > 0 && r > 0
        ? Math.round((loanAmount * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1))
        : 0;

    await saveKycBestEffort(userId, data);

    const applicationNumber = await generateApplicationNumber();
    const notes = `Application ${applicationNumber} - Eligibility profile created from onboarding - ${data.propertyCity || "-"} - ${data.propertyType || "-"}`;

    const { data: existingApplication } = await supabaseAdmin
      .from("loan_applications")
      .select("id, application_number")
      .eq("user_id", userId)
      .is("lead_number", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingApplication?.id) {
      const existingNumber = existingApplication.application_number || applicationNumber;
      const { data: updated, error: updateError } = await supabaseAdmin
        .from("loan_applications")
        .update({
          application_number: existingNumber,
          loan_amount: loanAmount,
          tenure_years: tenureYears,
          emi,
          status: "submitted",
          notes: notes.replace(applicationNumber, existingNumber),
        })
        .eq("id", existingApplication.id)
        .select("id, application_number")
        .single();
      if (updateError) throw new Error(updateError.message);
      return {
        applicationNumber: updated?.application_number ?? existingNumber,
        userId,
      };
    }

    let { data: app, error: appError } = await supabaseAdmin
      .from("loan_applications")
      .insert({
        user_id: userId,
        application_number: applicationNumber,
        loan_amount: loanAmount,
        tenure_years: tenureYears,
        emi,
        status: "submitted",
        notes,
      })
      .select("id, application_number")
      .single();

    if (appError?.code === "23505") {
      const retryNumber = makeLocalApplicationNumber();
      const retry = await supabaseAdmin
        .from("loan_applications")
        .insert({
          user_id: userId,
          application_number: retryNumber,
          loan_amount: loanAmount,
          tenure_years: tenureYears,
          emi,
          status: "submitted",
          notes: notes.replace(applicationNumber, retryNumber),
        })
        .select("id, application_number")
        .single();
      app = retry.data;
      appError = retry.error;
      if (!appError) {
        return {
          applicationNumber: app?.application_number ?? retryNumber,
          userId,
        };
      }
    }

    if (isMissingColumnError(appError, "application_number")) {
      const fallback = await supabaseAdmin
        .from("loan_applications")
        .insert({
          user_id: userId,
          loan_amount: loanAmount,
          tenure_years: tenureYears,
          emi,
          status: "submitted",
          notes,
        })
        .select("id")
        .single();
      if (fallback.error) throw new Error(fallback.error.message);
      return {
        applicationNumber,
        userId,
      };
    }

    if (appError) throw new Error(appError.message);

    return {
      applicationNumber: app?.application_number ?? applicationNumber,
      userId,
    };
  });

export const createFreshLoanLead = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => data as CreateFreshLeadInput)
  .handler(async ({ data }) => {
    if (!data.firebaseUid) throw new Error("Missing customer id");
    if (!data.bankSlug) throw new Error("Please select a bank before applying.");
    if (!data.loanAmount || data.loanAmount <= 0) throw new Error("Invalid loan amount");
    if (!data.tenureYears || data.tenureYears <= 0) throw new Error("Invalid loan tenure");

    if (!hasSupabaseAdminEnv()) {
      return {
        applicationNumber: null,
        leadNumber: makeLocalLeadNumber(),
        userId: data.firebaseUid,
        localOnly: true,
        loanAmount: data.loanAmount,
        createdAt: new Date().toISOString(),
      };
    }

    const userId = await findOrCreateCustomer({
      firebaseUid: data.firebaseUid,
      phoneNumber: data.phoneNumber ?? null,
      fullName: data.fullName ?? null,
      propertyValue: data.loanAmount,
      downPayment: 0,
    });

    const limitMessage = await checkLeadCreationLimit(supabaseAdmin, userId, "fresh");
    if (limitMessage) throw new Error(limitMessage);

    const bank = await resolveBankForLead(data.bankSlug);
    const { data: appRows, error: appLookupError } = await supabaseAdmin
      .from("loan_applications")
      .select("id, application_number, notes, lead_number")
      .eq("user_id", userId)
      .is("lead_number", null)
      .order("created_at", { ascending: false })
      .limit(1);

    if (appLookupError) throw new Error(appLookupError.message);
    const application = appRows?.[0];
    if (!application?.id) {
      throw new Error("Complete eligibility and document submission first. Application number is required before creating a lead.");
    }

    const applicationNumber = application.application_number || (await generateApplicationNumber());
    const leadNumber = await generateLeadNumber();
    const notes = [
      "FRESH_LEAD",
      `Application: ${applicationNumber}`,
      `Bank: ${bank.name || data.bankName || data.bankSlug}`,
      `ROI: ${data.roi ?? "Not captured"}`,
      `Processing fee: ${data.processingFee ?? "Not captured"}`,
      `Loan amount: ${Math.round(data.loanAmount)}`,
      `Tenure years: ${Math.round(data.tenureYears)}`,
      `EMI: ${Math.round(data.emi ?? 0) || "Not captured"}`,
    ].join("\n");

    const { data: updated, error: updateError } = await supabaseAdmin
      .from("loan_applications")
      .update({
        application_number: applicationNumber,
        bank_id: bank.id,
        loan_amount: Math.round(data.loanAmount),
        tenure_years: Math.round(data.tenureYears),
        emi: data.emi == null ? null : Math.round(data.emi),
        status: "submitted",
        lead_number: leadNumber,
        lead_created_at: new Date().toISOString(),
        notes,
      })
      .eq("id", application.id)
      .select("id, application_number, lead_number, lead_created_at, bank_id, loan_amount, status, created_at")
      .single();

    if (updateError) {
      if (isMissingColumnError(updateError, "lead_number")) {
        throw new Error("Lead number database migration is required before creating leads.");
      }
      throw new Error(updateError.message);
    }

    return {
      applicationId: updated?.id,
      applicationNumber: updated?.application_number ?? applicationNumber,
      leadNumber: updated?.lead_number ?? leadNumber,
      leadCreatedAt: updated?.lead_created_at ?? new Date().toISOString(),
      bankId: updated?.bank_id ?? bank.id,
      loanAmount: Number(updated?.loan_amount ?? data.loanAmount),
      status: updated?.status ?? "submitted",
      userId,
    };
  });
