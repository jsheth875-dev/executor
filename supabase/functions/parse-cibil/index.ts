// Parse CIBIL report PDF/image with OpenAI and extract active loans.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

type ExtractedLoan = {
  loan_type: string;
  bank_name: string;
  outstanding_amount: number;
  roi: number | null;
  emi: number | null;
  status: string;
  account_number?: string | null;
};

type ExistingLoan = Pick<
  ExtractedLoan,
  "loan_type" | "bank_name" | "outstanding_amount" | "roi" | "emi"
> & {
  id: string;
};

function normalizeKeyPart(value: unknown): string {
  return String(value || "")
    .toLowerCase()
    .replace(/housing/g, "home")
    .replace(/[^a-z0-9]+/g, "");
}

function loanKey(
  loan: Pick<ExtractedLoan, "loan_type" | "bank_name" | "outstanding_amount">,
): string {
  return `${normalizeKeyPart(loan.loan_type)}|${normalizeKeyPart(loan.bank_name)}|${Math.round(Number(loan.outstanding_amount || 0))}`;
}

function toNumberOrNull(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
  if (value == null || value === "") return null;
  const normalized = String(value)
    .replace(/[₹$€£]|rs\.?|inr|per month|monthly|emi|%|p\.a\.?/gi, " ")
    .match(/\d[\d,\s]*(?:\.\d+)?/)?.[0]
    ?.replace(/[^\d.]/g, "");
  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function normalizeWhitespace(value: unknown): string {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function normalizeLoanType(value: unknown): string {
  const text = normalizeWhitespace(value).toLowerCase();
  if (/home|housing|mortgage/.test(text)) return "Home Loan";
  if (/personal/.test(text)) return "Personal Loan";
  if (/auto|vehicle|car|two.?wheeler/.test(text)) return "Auto Loan";
  if (/credit\s*card|card/.test(text)) return "Credit Card";
  if (/education|student/.test(text)) return "Education Loan";
  if (/business|commercial|msme/.test(text)) return "Business Loan";
  return normalizeWhitespace(value) || "Other";
}

function pickField(block: string, labels: string[]): string | null {
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = block.match(new RegExp(`${escaped}\\s*[:\\-]?\\s*([^\\n\\r|]{2,120})`, "i"));
    if (match?.[1]) return match[1].trim();
  }
  return null;
}

function pickAmount(block: string, labels: string[]): number | null {
  for (const label of labels) {
    const raw = pickField(block, [label]);
    const num = toNumberOrNull(raw);
    if (num) return num;
  }
  return null;
}

function findKnownBank(block: string): string | null {
  const banks = [
    "HDFC Bank",
    "ICICI Bank",
    "State Bank of India",
    "SBI",
    "Axis Bank",
    "Kotak Mahindra Bank",
    "Punjab National Bank",
    "PNB",
    "Bank of Baroda",
    "Canara Bank",
    "Union Bank",
    "IDFC First Bank",
    "IDBI Bank",
    "Yes Bank",
    "IndusInd Bank",
    "Federal Bank",
    "Bajaj Finance",
    "Tata Capital",
    "LIC Housing Finance",
    "Aditya Birla Finance",
    "L&T Finance",
    "Piramal Finance",
  ];
  const lower = block.toLowerCase();
  return banks.find((bank) => lower.includes(bank.toLowerCase())) ?? null;
}

function splitAccountBlocks(text: string): string[] {
  const normalized = String(text || "").replace(/\r/g, "\n");
  const byAccount = normalized
    .split(/(?=(?:Account\s*(?:Type|Number|Details|Information)|Credit\s+(?:Grantor|Facility)|Member\s+Name)\s*[:\-])/gi)
    .map((part) => part.trim())
    .filter((part) => part.length > 80);

  if (byAccount.length > 1) return byAccount;

  return normalized
    .split(/\n\s*(?:-{3,}|Page\s+\d+|---\s*Page\s+\d+\s*---)\s*\n/gi)
    .map((part) => part.trim())
    .filter((part) => part.length > 80);
}

function extractLoansFromText(textContent: unknown): ExtractedLoan[] {
  const text = String(textContent || "");
  if (!text.trim()) return [];

  const loans = new Map<string, ExtractedLoan>();
  for (const block of splitAccountBlocks(text)) {
    const lower = block.toLowerCase();
    if (!/(current\s+balance|amount\s+outstanding|outstanding|emi|installment|instalment|account\s+type|credit\s+grantor)/i.test(block)) {
      continue;
    }
    if (/(closed|settled|written\s*off|suit\s*filed|post\s*\(wo\)|wilful\s+default)/i.test(lower) && !/(current\s+balance|amount\s+outstanding)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*[1-9]/i.test(block)) {
      continue;
    }

    const outstanding =
      pickAmount(block, [
        "Current Balance",
        "Amount Outstanding",
        "Outstanding Amount",
        "Outstanding Balance",
        "Balance Outstanding",
        "Total Outstanding",
        "Current Due",
      ]) ?? null;
    if (!outstanding || outstanding < 100) continue;

    const bank =
      pickField(block, [
        "Credit Grantor",
        "Credit Institution",
        "Member Name",
        "Institution Name",
        "Subscriber Name",
        "Lender Name",
        "Bank Name",
      ]) ??
      findKnownBank(block) ??
      "Unknown lender";
    const type = normalizeLoanType(
      pickField(block, ["Account Type", "Credit Facility", "Facility Type", "Loan Type"]) ??
        (lower.includes("credit card") ? "Credit Card" : "Other"),
    );
    const emi = pickAmount(block, [
      "EMI Amount",
      "EMI",
      "Installment Amount",
      "Instalment Amount",
      "Repayment Amount",
      "Scheduled Monthly Payment",
      "Monthly Payment",
      "Minimum Amount Due",
    ]);
    const roi = pickAmount(block, [
      "Interest Rate",
      "Rate of Interest",
      "ROI",
      "Current Interest Rate",
    ]);
    const account =
      pickField(block, ["Account Number", "Account No", "Acct Number", "Member Account Number"]) ??
      null;

    const loan: ExtractedLoan = {
      loan_type: type,
      bank_name: normalizeWhitespace(bank),
      outstanding_amount: outstanding,
      roi,
      emi,
      status: "active",
      account_number: account ? normalizeWhitespace(account) : null,
    };
    loans.set(account ? `${normalizeKeyPart(bank)}|${normalizeKeyPart(account)}` : loanKey(loan), loan);
  }

  return Array.from(loans.values());
}

function normalizeDataUrl(value: unknown, fallbackMime = "image/jpeg"): string | null {
  if (!value) return null;
  const s = String(value);
  if (s.startsWith("data:image/")) return s;
  if (/^[A-Za-z0-9+/=\s]+$/.test(s)) return `data:${fallbackMime};base64,${s.replace(/\s/g, "")}`;
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      return json({ error: "Missing server config" }, 500);
    }
    const auth = req.headers.get("Authorization");
    if (!auth) return json({ error: "Unauthorized" }, 401);

    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: auth } },
    });
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user) return json({ error: "Unauthorized" }, 401);
    const userId = userData.user.id;

    const { fileBase64, mimeType, fileName, pageImages, textContent } = await req.json();
    const images = Array.isArray(pageImages)
      ? pageImages
          .map((img) => normalizeDataUrl(img))
          .filter(Boolean)
          .slice(0, 16)
      : [];
    const fallbackImage = normalizeDataUrl(fileBase64, String(mimeType || "image/jpeg"));
    const imageInputs = images.length ? images : fallbackImage ? [fallbackImage] : [];
    const isPdfOnly = String(mimeType || "").includes("pdf") && !imageInputs.length;
    if (!imageInputs.length && !String(textContent || "").trim())
      return json({ error: "Missing readable CIBIL file content" }, 400);

    let parsed: { loans?: ExtractedLoan[] } = {};
    let aiError: string | null = null;
    if (OPENAI_API_KEY) {
      const aiResp = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "gpt-4.1",
          input: [
            {
              role: "user",
              content: [
                {
                  type: "input_text",
                  text:
                    "Read this CIBIL report and return JSON of the form:\n" +
                    '{ "loans": [ { "loan_type": "Home Loan|Personal Loan|Auto Loan|Credit Card|Education Loan|Business Loan|Other", "bank_name": "string", "outstanding_amount": number_in_INR, "roi": number_or_null, "emi": number_or_null, "status": "active" } ] }\n\n' +
                    "Rules:\n- outstanding_amount must be a plain number in INR (no commas, no currency symbol).\n- roi is the interest rate % if visible in the report, else null.\n- emi is the actual current monthly EMI/installment obligation in INR. For every active non-credit-card loan, search the same account block and nearby detail pages for EMI Amount, EMI, Installment Amount, Instalment Amount, Repayment Amount, Scheduled Monthly Payment, Monthly Payment, Amount Overdue table, Actual Payment Amount, Last Payment Amount, Amount Paid, or repeated fixed payment amounts in payment history. If a home/housing/personal/auto loan has an outstanding balance and the account block contains an EMI/installment/payment amount, you MUST return that amount as emi. If a two-column account summary shows 'EMI' beside outstanding/sanctioned amount, use that value. For credit cards, use minimum amount due if visible, else null. Do not put outstanding amount, sanctioned amount, credit limit, or amount overdue into emi. Return null only when no account-level monthly payment/installment amount is visible anywhere in the text or images.\n- bank_name as printed (e.g., 'HDFC Bank', 'SBI', 'Bajaj Finance').\n- Include credit cards as loan_type 'Credit Card' with outstanding = current balance.\n- Return each active account only once. If the same account appears in both summary and detailed sections, keep the detailed version with EMI.\n- Only ACTIVE accounts. If none, return { \"loans\": [] }.\n- Output JSON only.",
                },
                ...(String(textContent || "").trim()
                  ? [
                      {
                        type: "input_text",
                        text: `Extracted PDF text layer:\n${String(textContent).slice(0, 50000)}`,
                      },
                    ]
                  : []),
                ...imageInputs.map((url) => ({ type: "input_image", image_url: url })),
              ],
            },
          ],
          temperature: 0.2,
          max_output_tokens: 800,
        }),
      });

      if (aiResp.ok) {
        const aiData = await aiResp.json();
        const raw =
          (typeof aiData.output_text === "string" ? aiData.output_text.trim() : "") ||
          (Array.isArray(aiData.output)
            ? aiData.output
                .flatMap((item: any) =>
                  item?.content?.flatMap((content: any) =>
                    typeof content === "string" ? content : content?.text ?? "",
                  ) ?? [],
                )
                .join(" ")
                .trim()
            : "");
        const cleaned = raw
          .replace(/^```json\s*/i, "")
          .replace(/^```\s*/i, "")
          .replace(/```\s*$/i, "")
          .trim();

        try {
          parsed = JSON.parse(cleaned);
        } catch {
          const m = cleaned.match(/\{[\s\S]*\}/);
          if (m) parsed = JSON.parse(m[0]);
        }
      } else {
        aiError = aiResp.status === 429
          ? "AI scan is temporarily rate-limited. Please try again in a minute."
          : aiResp.status === 402
            ? "AI scan credits are exhausted. Please add workspace credits and try again."
            : `AI error: ${await aiResp.text()}`;
      }
    } else {
      aiError = "OpenAI API key is not configured.";
    }
    if (isPdfOnly && !String(textContent || "").trim()) {
      return json(
        {
          error:
            "PDF pages could not be rendered for scanning. Please try the same report as images or a clearer PDF.",
        },
        422,
      );
    }
    const rawLoans = Array.isArray(parsed.loans) && parsed.loans.length
      ? parsed.loans
      : extractLoansFromText(textContent);
    const uniqueLoans = new Map<string, ExtractedLoan>();
    rawLoans.forEach((loan) => {
      if (!loan || !loan.bank_name || !Number.isFinite(Number(loan.outstanding_amount))) return;
      const normalized: ExtractedLoan = {
        loan_type: String(loan.loan_type || "Other"),
        bank_name: String(loan.bank_name),
        outstanding_amount: Number(loan.outstanding_amount),
        roi: toNumberOrNull(loan.roi),
        emi: toNumberOrNull(loan.emi),
        status: "active",
      };
      const key = loanKey(normalized);
      const existing = uniqueLoans.get(key);
      if (!existing) {
        uniqueLoans.set(key, normalized);
        return;
      }
      uniqueLoans.set(key, {
        ...existing,
        roi: existing.roi ?? normalized.roi,
        emi: existing.emi ?? normalized.emi,
      });
    });
    const loans = Array.from(uniqueLoans.values());

    if (loans.length === 0) {
      return json({
        inserted: 0,
        loans: [],
        message: aiError || "No active loans detected.",
      }, aiError ? 422 : 200);
    }

    const { data: existingRows, error: existingErr } = await supabase
      .from("my_loans")
      .select("id, loan_type, bank_name, outstanding_amount, roi, emi")
      .eq("user_id", userId)
      .eq("status", "active");
    if (existingErr) return json({ error: existingErr.message }, 400);

    const existingByKey = new Map(
      ((existingRows ?? []) as ExistingLoan[]).map((l) => [loanKey(l), l]),
    );
    const updates = loans
      .map((loan) => {
        const existing = existingByKey.get(loanKey(loan));
        if (!existing) return null;
        const patch: Partial<Pick<ExtractedLoan, "roi" | "emi">> = {};
        if (!(Number(existing.emi) > 0) && Number(loan.emi) > 0) patch.emi = loan.emi;
        if (!(Number(existing.roi) > 0) && Number(loan.roi) > 0) patch.roi = loan.roi;
        return Object.keys(patch).length ? { id: existing.id, patch } : null;
      })
      .filter(Boolean) as { id: string; patch: Partial<Pick<ExtractedLoan, "roi" | "emi">> }[];
    for (const u of updates) {
      const { error: updErr } = await supabase.from("my_loans").update(u.patch).eq("id", u.id);
      if (updErr) return json({ error: updErr.message }, 400);
    }
    const rows = loans
      .filter((l) => !existingByKey.has(loanKey(l)))
      .map((l) => ({
        user_id: userId,
        loan_type: l.loan_type,
        bank_name: l.bank_name,
        outstanding_amount: l.outstanding_amount,
        roi: l.roi,
        emi: l.emi,
        status: "active",
        source: "cibil_ocr",
        raw: { fileName: fileName ?? null, original: l },
      }));

    if (rows.length === 0) {
      return json({
        inserted: 0,
        updated_existing: updates.length,
        skipped_duplicates: loans.length,
        loans: [],
        message: "No new loans to import.",
      });
    }

    const { data: inserted, error: insErr } = await supabase
      .from("my_loans")
      .insert(rows)
      .select("*");
    if (insErr) return json({ error: insErr.message }, 400);

    return json({
      inserted: inserted?.length ?? 0,
      updated_existing: updates.length,
      skipped_duplicates: loans.length - rows.length,
      loans: inserted,
    });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
