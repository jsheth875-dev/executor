// Scan an uploaded ID document or CIBIL report and return structured fields.
import "https://deno.land/x/xhr@0.1.0/mod.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function extractCibilScoreFromText(text: string): number | null {
  const cleaned = text.replace(/\s+/g, " ");
  const direct =
    cleaned.match(/Your CIBIL Score is\s+([3-8]\d{2}|900)(?!\d)/i) ??
    cleaned.match(
      /(?:cibil|credit|bureau|transunion|cir)\s*(?:score)?\s*(?:is|:|-)?\s*([3-8]\d{2}|900)(?!\d)/i,
    ) ??
    cleaned.match(/(?:score)\s*(?:is|:|-)\s*([3-8]\d{2}|900)(?!\d)/i);
  const directScore = direct?.[1] ? Number(direct[1]) : null;
  if (directScore && directScore !== 300 && directScore !== 900) return directScore;

  const scoreLines = text
    .split(/\n+/)
    .filter((line) => /\b(?:cibil|credit score|score|transunion|cir)\b/i.test(line));
  const candidates = scoreLines.flatMap((line) =>
    (line.match(/\b([3-8]\d{2}|900)\b/g) ?? []).map(Number),
  );
  const realScore = candidates.find((score) => score !== 300 && score !== 900);
  return realScore ?? candidates[0] ?? null;
}

function emptyCibilData(score: number | null = null, source = "text_regex") {
  return {
    cibil_score: score,
    loan_bank_name: null,
    loan_emi_amount: null,
    loan_current_outstanding: null,
    loan_tenure_months: null,
    loan_roi: null,
    active_home_loans: [],
    active_loans: [],
    source,
  };
}

function emptyKycData() {
  return {
    full_name: null,
    dob: null,
    pan: null,
    aadhaar: null,
    address: null,
  };
}

function pad2(value: string) {
  return value.padStart(2, "0");
}

function normalizeDate(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;

  const iso = raw.match(/\b((?:19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) return `${iso[1]}-${pad2(iso[2])}-${pad2(iso[3])}`;

  const dmy = raw.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.]((?:19|20)?\d{2})\b/);
  if (dmy) {
    const year = dmy[3].length === 2 ? `19${dmy[3]}` : dmy[3];
    return `${year}-${pad2(dmy[2])}-${pad2(dmy[1])}`;
  }

  const monthMap: Record<string, string> = {
    jan: "01",
    january: "01",
    feb: "02",
    february: "02",
    mar: "03",
    march: "03",
    apr: "04",
    april: "04",
    may: "05",
    jun: "06",
    june: "06",
    jul: "07",
    july: "07",
    aug: "08",
    august: "08",
    sep: "09",
    sept: "09",
    september: "09",
    oct: "10",
    october: "10",
    nov: "11",
    november: "11",
    dec: "12",
    december: "12",
  };
  const named = raw.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\s+((?:19|20)\d{2})\b/);
  if (named) {
    const month = monthMap[named[2].toLowerCase()];
    if (month) return `${named[3]}-${month}-${pad2(named[1])}`;
  }

  return null;
}

function normalizePan(value: unknown): string | null {
  const raw = String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const exact = raw.match(/[A-Z]{5}[0-9]{4}[A-Z]/);
  if (exact) return exact[0];

  const digitFix: Record<string, string> = {
    O: "0",
    Q: "0",
    D: "0",
    I: "1",
    L: "1",
    T: "1",
    Z: "2",
    S: "5",
    B: "8",
    G: "6",
  };
  const letterFix: Record<string, string> = { "0": "O", "1": "I", "5": "S", "8": "B" };
  for (let i = 0; i <= raw.length - 10; i++) {
    const candidate = raw.slice(i, i + 10);
    if (!/^[A-Z0-9]{10}$/.test(candidate)) continue;
    const fixed = candidate
      .split("")
      .map((ch, idx) => {
        if (idx < 5 || idx === 9) return letterFix[ch] ?? ch;
        return digitFix[ch] ?? ch;
      })
      .join("");
    if (/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(fixed)) return fixed;
  }

  return null;
}

function normalizeAadhaar(value: unknown): string | null {
  const raw = String(value ?? "");
  const grouped = raw.match(/\b\d{4}\s?\d{4}\s?\d{4}\b/);
  const digits = (grouped?.[0] ?? raw).replace(/\D/g, "");
  if (digits.length !== 12) return null;
  if (/^(\d)\1{11}$/.test(digits)) return null;
  return digits;
}

function splitOcrLines(text: string) {
  return text
    .replace(/[|]+/g, "\n")
    .split(/\n|\r| {2,}/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function cleanPersonName(value: unknown, docType: "pan" | "aadhaar"): string | null {
  const name = String(value ?? "")
    .replace(/[^A-Za-z .']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (name.length < 3 || name.length > 80) return null;
  const noise =
    docType === "pan"
      ? /INCOME|TAX|GOVT|GOVERNMENT|PERMANENT|ACCOUNT|NUMBER|CARD|FATHER|SIGNATURE|DOB|DATE/i
      : /GOVERNMENT|AADHAAR|UNIQUE|IDENTIFICATION|DOB|YEAR|MALE|FEMALE|ADDRESS|VID|ENROL/i;
  if (noise.test(name)) return null;
  if (!/[A-Za-z]{2}/.test(name)) return null;
  return name;
}

function extractNameFromText(docType: "pan" | "aadhaar", textContent = ""): string | null {
  const lines = splitOcrLines(textContent);
  const labelIndex = lines.findIndex((line) => /^name\b/i.test(line) && !/father/i.test(line));
  if (labelIndex >= 0) {
    for (const line of lines.slice(labelIndex + 1, labelIndex + 4)) {
      const name = cleanPersonName(line, docType);
      if (name) return name;
    }
  }
  for (const line of lines) {
    const name = cleanPersonName(line, docType);
    if (name) return name;
  }
  return null;
}

function extractDobFromText(textContent = ""): string | null {
  const compact = textContent.replace(/\s+/g, " ");
  return normalizeDate(compact);
}

function extractPanFromText(textContent = ""): string | null {
  return normalizePan(textContent);
}

function extractAadhaarFromText(textContent = ""): string | null {
  const text = textContent.replace(/\s+/g, " ");
  const matches = Array.from(text.matchAll(/\b\d{4}\s?\d{4}\s?\d{4}\b/g));
  for (const match of matches) {
    const start = match.index ?? 0;
    const context = text.slice(Math.max(0, start - 90), start + match[0].length + 60);
    if (/\b(?:vid|virtual|enrol|enrollment|eid)\b/i.test(context)) continue;
    const aadhaar = normalizeAadhaar(match[0]);
    if (aadhaar) return aadhaar;
  }
  return null;
}

function cleanAddress(value: unknown): string | null {
  const address = String(value ?? "")
    .replace(/\s+/g, " ")
    .replace(/\b\d{4}\s?\d{4}\s?\d{4}\b/g, "")
    .trim();
  if (address.length < 8 || /^(null|undefined)$/i.test(address)) return null;
  return address.slice(0, 240);
}

function extractAddressFromText(textContent = ""): string | null {
  const compact = textContent.replace(/\s+/g, " ");
  const match = compact.match(
    /\baddress\b\s*[:,-]?\s*(.+?)(?:\b(?:vid|aadhaar|unique identification|dob|year of birth)\b|\b\d{4}\s?\d{4}\s?\d{4}\b|$)/i,
  );
  return cleanAddress(match?.[1]);
}

function fallbackIdentityData(docType: string, textContent?: string) {
  if (docType !== "pan" && docType !== "aadhaar") return emptyKycData();
  const text = typeof textContent === "string" ? textContent : "";
  return {
    ...emptyKycData(),
    full_name: extractNameFromText(docType, text),
    dob: extractDobFromText(text),
    pan: docType === "pan" ? extractPanFromText(text) : null,
    aadhaar: docType === "aadhaar" ? extractAadhaarFromText(text) : null,
    address: docType === "aadhaar" ? extractAddressFromText(text) : null,
  };
}

function normalizeIdentityData(
  docType: string,
  extracted: Record<string, unknown>,
  textContent?: string,
) {
  if (docType !== "pan" && docType !== "aadhaar") return emptyKycData();
  const fallback = fallbackIdentityData(docType, textContent);
  return {
    ...emptyKycData(),
    full_name: cleanPersonName(extracted.full_name, docType) ?? fallback.full_name,
    dob: normalizeDate(extracted.dob) ?? fallback.dob,
    pan: docType === "pan" ? normalizePan(extracted.pan) ?? fallback.pan : null,
    aadhaar: docType === "aadhaar" ? normalizeAadhaar(extracted.aadhaar) ?? fallback.aadhaar : null,
    address: docType === "aadhaar" ? cleanAddress(extracted.address) ?? fallback.address : null,
  };
}

function fallbackData(docType: string, textContent?: string) {
  if (docType === "cibil") {
    const score = typeof textContent === "string" ? extractCibilScoreFromText(textContent) : null;
    return emptyCibilData(score, "text_regex");
  }
  return fallbackIdentityData(docType, textContent);
}

function normalizeCreditScore(value: unknown) {
  const score = Number(value);
  return Number.isFinite(score) && score >= 300 && score <= 900 ? score : null;
}

type AiToolResponse = {
  choices?: {
    message?: {
      tool_calls?: { function?: { arguments?: unknown } }[];
      content?: unknown;
    };
  }[];
};

type OpenAIResponse = {
  output_text?: string;
  output?: {
    content?: {
      type?: string;
      text?: string;
    }[];
  }[];
};

function extractToolArguments(aiJson: unknown): Record<string, unknown> | null {
  const message = (aiJson as AiToolResponse)?.choices?.[0]?.message;
  const args = message?.tool_calls?.[0]?.function?.arguments;
  if (args) {
    return typeof args === "string" ? JSON.parse(args) : args;
  }

  const content = message?.content;
  if (typeof content === "string" && content.trim().startsWith("{")) {
    return JSON.parse(content);
  }

  return null;
}

function extractOpenAIJson(aiJson: unknown): Record<string, unknown> | null {
  const outputText = (aiJson as OpenAIResponse).output_text;
  if (typeof outputText === "string" && outputText.trim().startsWith("{")) {
    return JSON.parse(outputText);
  }

  for (const item of (aiJson as OpenAIResponse).output ?? []) {
    for (const content of item.content ?? []) {
      if (content.type !== "output_text" || !content.text) continue;
      const text = content.text
        .trim()
        .replace(/^```json\s*/i, "")
        .replace(/```$/i, "")
        .trim();
      if (text.startsWith("{")) return JSON.parse(text);
    }
  }

  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { imageBase64, textContent, docType } = await req.json();
    if ((!imageBase64 && !textContent) || !docType) {
      return new Response(
        JSON.stringify({ error: "imageBase64 or textContent and docType required" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    if (docType === "cibil" && typeof textContent === "string" && textContent.trim()) {
      const score = extractCibilScoreFromText(textContent);
      if (
        score &&
        !imageBase64 &&
        !Deno.env.get("OPENAI_API_KEY") &&
        !Deno.env.get("LOVABLE_API_KEY")
      ) {
        return new Response(JSON.stringify({ data: emptyCibilData(score) }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!OPENAI_API_KEY && !LOVABLE_API_KEY) {
      return new Response(JSON.stringify({ data: fallbackData(docType, textContent) }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const systemPrompt =
      docType === "pan"
        ? "You are an OCR assistant. Extract data from an Indian PAN card image."
        : docType === "aadhaar"
          ? "You are an OCR assistant. Extract data from an Indian Aadhaar card image."
          : "You are an OCR assistant. Extract data from an Indian CIBIL / credit bureau report.";

    const userPrompt =
      docType === "pan"
        ? "Extract only the cardholder's full name, date of birth (YYYY-MM-DD), and 10-character PAN number from the PAN card. Do not use father's name as full_name. Return null for any field that is not visible."
        : docType === "aadhaar"
          ? "Extract the full residential address from the Aadhaar card, plus the Aadhaar number if visible. The address may be on the back side and may appear after labels like Address, To, C/O, S/O, W/O, D/O, or a Hindi/English address block. Preserve the complete address as one readable string. Ignore VID, enrollment ID, phone numbers, and masked Aadhaar values. Return null for any field that is not visible."
          : "Extract the CIBIL / credit score and only active loan accounts from this CIBIL / credit bureau report. Include only active home/housing/LAP loans, active personal loans, and active used car/vehicle loans. Do not include credit cards, credit limits, enquiries, marketing/explanatory text, website/email text, person names, account numbers, phone numbers, closed accounts, settled accounts, written-off accounts, or inactive accounts. For each active loan account, extract bank/lender name only from the account's lender/member/credit-grantor row, loan/account type, EMI amount if visible, current outstanding/current balance if visible, remaining tenure in months if visible, sanctioned/opened tenure in months if remaining tenure is not visible, current ROI if visible, and account status. Include a loan only when a real lender name and a positive current outstanding/current balance are visible. Sort active_loans by current outstanding descending. Also populate active_home_loans with only active Home Loan, Housing Loan, Housing Finance, or Loan Against Property accounts, sorted by current outstanding descending, and use the largest active home-loan outstanding as the top-level loan fields. Use null for unknown numeric fields. Convert lakh/lac/crore amounts to plain INR numbers without commas or symbols, for example 18.98 lakh -> 1898000. Do not guess EMI from sanctioned amount or dates. Do not use Sanctioned Amount, Credit Limit, High Credit, Disbursed Amount, Amount Overdue, Past Due Amount, CIBIL score, or any small stray number as current outstanding.";

    const tools = [
      {
        type: "function",
        function: {
          name: "submit_extracted",
          description: "Return extracted KYC fields",
          parameters: {
            type: "object",
            properties: {
              full_name: { type: ["string", "null"] },
              dob: { type: ["string", "null"], description: "YYYY-MM-DD" },
              pan: { type: ["string", "null"] },
              aadhaar: { type: ["string", "null"], description: "12-digit number, no spaces" },
              address: { type: ["string", "null"] },
              cibil_score: { type: ["integer", "null"], description: "Credit score 300-900" },
              loan_bank_name: {
                type: ["string", "null"],
                description: "Bank/lender for the selected active home loan",
              },
              loan_emi_amount: {
                type: ["integer", "null"],
                description: "Monthly EMI amount in INR",
              },
              loan_current_outstanding: {
                type: ["integer", "null"],
                description: "Current outstanding/current balance in INR",
              },
              loan_tenure_months: {
                type: ["integer", "null"],
                description:
                  "Remaining tenure in months, or original tenure if remaining is unavailable",
              },
              loan_roi: {
                type: ["number", "null"],
                description: "Current annual ROI percentage if visible",
              },
              active_home_loans: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    bank_name: { type: ["string", "null"] },
                    loan_type: { type: ["string", "null"] },
                    account_status: { type: ["string", "null"] },
                    emi_amount: { type: ["integer", "null"] },
                    current_outstanding: { type: ["integer", "null"] },
                    tenure_months: { type: ["integer", "null"] },
                    roi: { type: ["number", "null"] },
                  },
                  required: [
                    "bank_name",
                    "loan_type",
                    "account_status",
                    "emi_amount",
                    "current_outstanding",
                    "tenure_months",
                    "roi",
                  ],
                  additionalProperties: false,
                },
              },
              active_loans: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    bank_name: { type: ["string", "null"] },
                    loan_type: { type: ["string", "null"] },
                    account_status: { type: ["string", "null"] },
                    emi_amount: { type: ["integer", "null"] },
                    current_outstanding: { type: ["integer", "null"] },
                    tenure_months: { type: ["integer", "null"] },
                    roi: { type: ["number", "null"] },
                  },
                  required: [
                    "bank_name",
                    "loan_type",
                    "account_status",
                    "emi_amount",
                    "current_outstanding",
                    "tenure_months",
                    "roi",
                  ],
                  additionalProperties: false,
                },
              },
            },
            required: [
              "full_name",
              "dob",
              "pan",
              "aadhaar",
              "address",
              "cibil_score",
              "loan_bank_name",
              "loan_emi_amount",
              "loan_current_outstanding",
              "loan_tenure_months",
              "loan_roi",
              "active_home_loans",
              "active_loans",
            ],
            additionalProperties: false,
          },
        },
      },
    ];

    if (OPENAI_API_KEY) {
      const jsonShape =
        '{"full_name": string|null, "dob": "YYYY-MM-DD"|null, "pan": string|null, "aadhaar": string|null, "address": string|null, "cibil_score": number|null, "loan_bank_name": string|null, "loan_emi_amount": number|null, "loan_current_outstanding": number|null, "loan_tenure_months": number|null, "loan_roi": number|null, "active_home_loans": [], "active_loans": []}';
      const openaiRes = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${OPENAI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-4.1-mini",
          temperature: 0,
          input: [
            {
              role: "user",
              content: [
                {
                  type: "input_text",
                  text: `${systemPrompt}\n${userPrompt}\nPerform OCR carefully. Read only visible text from the document; do not guess missing fields. Return only valid JSON matching this shape: ${jsonShape}`,
                },
                ...(textContent
                  ? [
                      {
                        type: "input_text",
                        text: `PDF text layer:\n${String(textContent).slice(0, 45000)}`,
                      },
                    ]
                  : []),
                ...(imageBase64 ? [{ type: "input_image", image_url: imageBase64 }] : []),
              ],
            },
          ],
        }),
      });

      if (!openaiRes.ok) {
        const txt = await openaiRes.text();
        console.error("OpenAI OCR scanner error", openaiRes.status, txt);
        if (docType === "pan" || docType === "aadhaar") {
          const message =
            openaiRes.status === 429
              ? "OpenAI scanner is rate-limited. Please try again in a minute."
              : openaiRes.status === 402
                ? "OpenAI scan credits are exhausted. Please add credits and try again."
                : openaiRes.status === 401
                  ? "OpenAI rejected the scanner key. Please check OPENAI_API_KEY."
                  : `OpenAI scanner failed (${openaiRes.status}).`;
          return new Response(JSON.stringify({ error: message }), {
            status: openaiRes.status,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ data: fallbackData(docType, textContent) }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const extracted = extractOpenAIJson(await openaiRes.json());
      if (!extracted || typeof extracted !== "object") {
        return new Response(JSON.stringify({ data: fallbackData(docType, textContent) }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const data =
        docType === "cibil"
          ? {
              ...emptyCibilData(
                normalizeCreditScore(extracted.cibil_score) ??
                  extractCibilScoreFromText(String(textContent ?? "")),
                "openai",
              ),
              ...extracted,
              active_home_loans: Array.isArray(extracted.active_home_loans)
                ? extracted.active_home_loans
                : [],
              active_loans: Array.isArray(extracted.active_loans) ? extracted.active_loans : [],
            }
          : {
              ...normalizeIdentityData(docType, extracted, textContent),
            };

      return new Response(JSON.stringify({ data }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const aiRes = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: [
              { type: "text", text: userPrompt },
              ...(textContent
                ? [
                    {
                      type: "text",
                      text: `PDF text layer:\n${String(textContent).slice(0, 45000)}`,
                    },
                  ]
                : []),
              ...(imageBase64 ? [{ type: "image_url", image_url: { url: imageBase64 } }] : []),
            ],
          },
        ],
        tools,
        tool_choice: { type: "function", function: { name: "submit_extracted" } },
      }),
    });

    if (!aiRes.ok) {
      const txt = await aiRes.text();
      console.error("AI scanner error", aiRes.status, txt);
      if (docType === "pan" || docType === "aadhaar") {
        const message =
          aiRes.status === 429
            ? "AI scanner is rate-limited. Please try again in a minute."
            : aiRes.status === 402
              ? "AI scan credits are exhausted. Please add credits and try again."
              : aiRes.status === 401
                ? "AI scanner rejected the configured key."
                : `AI scanner failed (${aiRes.status}).`;
        return new Response(JSON.stringify({ error: message }), {
          status: aiRes.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ data: fallbackData(docType, textContent) }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const aiJson = await aiRes.json();
    const extracted = extractToolArguments(aiJson);
    if (!extracted || typeof extracted !== "object") {
      return new Response(JSON.stringify({ data: fallbackData(docType, textContent) }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const data =
      docType === "cibil"
        ? {
            ...emptyCibilData(
              normalizeCreditScore(extracted.cibil_score) ??
                extractCibilScoreFromText(String(textContent ?? "")),
              "ai",
            ),
            ...extracted,
            active_home_loans: Array.isArray(extracted.active_home_loans)
              ? extracted.active_home_loans
              : [],
            active_loans: Array.isArray(extracted.active_loans) ? extracted.active_loans : [],
          }
        : {
            ...normalizeIdentityData(docType, extracted, textContent),
          };

    return new Response(JSON.stringify({ data }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
