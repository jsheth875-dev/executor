import { createServerFn } from "@tanstack/react-start";

type ScanKycInput = {
  imageBase64?: string;
  textContent?: string;
  docType: "pan" | "aadhaar" | "cibil";
};

type ExtractedKyc = {
  full_name: string | null;
  dob: string | null;
  pan: string | null;
  aadhaar: string | null;
  address: string | null;
  cibil_score: number | null;
  loan_bank_name: string | null;
  loan_emi_amount: number | null;
  loan_current_outstanding: number | null;
  loan_tenure_months: number | null;
  loan_roi: number | null;
  active_home_loans: unknown[];
  active_loans: unknown[];
};

const emptyKyc: ExtractedKyc = {
  full_name: null,
  dob: null,
  pan: null,
  aadhaar: null,
  address: null,
  cibil_score: null,
  loan_bank_name: null,
  loan_emi_amount: null,
  loan_current_outstanding: null,
  loan_tenure_months: null,
  loan_roi: null,
  active_home_loans: [],
  active_loans: [],
};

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
  if (args) return typeof args === "string" ? JSON.parse(args) : (args as Record<string, unknown>);

  const content = message?.content;
  if (typeof content === "string" && content.trim().startsWith("{")) return JSON.parse(content);
  return null;
}

function extractResponseJson(aiJson: unknown): Record<string, unknown> | null {
  const outputText = (aiJson as OpenAIResponse).output_text;
  if (typeof outputText === "string" && outputText.trim().startsWith("{")) {
    return JSON.parse(outputText);
  }

  const output = (aiJson as OpenAIResponse).output ?? [];
  for (const item of output) {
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

function normalizeScore(value: unknown) {
  const score = Number(value);
  return Number.isFinite(score) && score >= 300 && score <= 900 ? score : null;
}

async function scanServiceError(response: Response) {
  const text = await response.text();
  let detail = text.slice(0, 500);
  try {
    const json = JSON.parse(text);
    detail = json?.error?.message || json?.error || json?.message || detail;
  } catch {
    // Keep plain text response.
  }
  if (response.status === 401) return "OpenAI rejected the scanner key. Please check OPENAI_API_KEY.";
  if (response.status === 402) return "OpenAI scan credits are exhausted. Please add credits and try again.";
  if (response.status === 429) return "OpenAI scanner is rate-limited. Please try again in a minute.";
  return `Document scan service failed (${response.status}): ${detail || response.statusText}`;
}

function normalizeExtracted(extracted: Record<string, unknown>): ExtractedKyc {
  return {
    ...emptyKyc,
    full_name: typeof extracted.full_name === "string" ? extracted.full_name : null,
    dob: typeof extracted.dob === "string" ? extracted.dob : null,
    pan: extracted.pan ? String(extracted.pan).replace(/\s+/g, "").toUpperCase() : null,
    aadhaar: extracted.aadhaar ? String(extracted.aadhaar).replace(/\D/g, "").slice(0, 12) : null,
    address: typeof extracted.address === "string" ? extracted.address : null,
    cibil_score: normalizeScore(extracted.cibil_score),
    loan_bank_name: typeof extracted.loan_bank_name === "string" ? extracted.loan_bank_name : null,
    loan_emi_amount: extracted.loan_emi_amount ? Number(extracted.loan_emi_amount) : null,
    loan_current_outstanding: extracted.loan_current_outstanding
      ? Number(extracted.loan_current_outstanding)
      : null,
    loan_tenure_months: extracted.loan_tenure_months ? Number(extracted.loan_tenure_months) : null,
    loan_roi: extracted.loan_roi ? Number(extracted.loan_roi) : null,
    active_home_loans: Array.isArray(extracted.active_home_loans)
      ? extracted.active_home_loans
      : [],
    active_loans: Array.isArray(extracted.active_loans) ? extracted.active_loans : [],
  };
}

export const scanKycDocument = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => data as ScanKycInput)
  .handler(async ({ data }) => {
    if ((!data.imageBase64 && !data.textContent) || !data.docType) {
      throw new Error("Document image or text is required.");
    }

    const lovableApiKey = process.env.LOVABLE_API_KEY;
    const openaiApiKey = process.env.OPENAI_API_KEY;

    const systemPrompt =
      data.docType === "pan"
        ? "You are an OCR assistant. Extract data from an Indian PAN card image."
        : data.docType === "aadhaar"
          ? "You are an OCR assistant. Extract data from an Indian Aadhaar card image."
          : "You are an OCR assistant. Extract data from an Indian CIBIL / credit bureau report.";

    const userPrompt =
      data.docType === "pan"
        ? "Extract only the cardholder's full name, date of birth (YYYY-MM-DD), and 10-character PAN number from the PAN card. Do not use father's name as full_name. Return null for any field that is not visible."
        : data.docType === "aadhaar"
          ? "Extract the full residential address from the Aadhaar card, plus the Aadhaar number if visible. The address may be on the back side and may appear after labels like Address, To, C/O, S/O, W/O, D/O, or a Hindi/English address block. Preserve the complete address as one readable string. Return null for fields that are not visible."
          : "Extract the CIBIL / credit score and active loan accounts. Use null for unknown numeric fields.";

    if (!openaiApiKey && lovableApiKey) {
      const aiRes = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${lovableApiKey}`,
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
                ...(data.textContent
                  ? [{ type: "text", text: `PDF text layer:\n${data.textContent.slice(0, 45000)}` }]
                  : []),
                ...(data.imageBase64
                  ? [{ type: "image_url", image_url: { url: data.imageBase64 } }]
                  : []),
              ],
            },
          ],
          tools: [
            {
              type: "function",
              function: {
                name: "submit_extracted",
                description: "Return extracted KYC fields",
                parameters: {
                  type: "object",
                  properties: {
                    full_name: { type: ["string", "null"] },
                    dob: { type: ["string", "null"] },
                    pan: { type: ["string", "null"] },
                    aadhaar: { type: ["string", "null"] },
                    address: { type: ["string", "null"] },
                    cibil_score: { type: ["integer", "null"] },
                    loan_bank_name: { type: ["string", "null"] },
                    loan_emi_amount: { type: ["integer", "null"] },
                    loan_current_outstanding: { type: ["integer", "null"] },
                    loan_tenure_months: { type: ["integer", "null"] },
                    loan_roi: { type: ["number", "null"] },
                    active_home_loans: { type: "array", items: { type: "object" } },
                    active_loans: { type: "array", items: { type: "object" } },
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
          ],
          tool_choice: { type: "function", function: { name: "submit_extracted" } },
        }),
      });

      if (!aiRes.ok) throw new Error(await scanServiceError(aiRes));

      const extracted = extractToolArguments(await aiRes.json());
      if (!extracted) throw new Error("Document scan did not return readable fields.");

      return normalizeExtracted(extracted);
    }

    if (!openaiApiKey) {
      throw new Error("Document scan service is not configured. OPENAI_API_KEY is missing.");
    }

    const jsonShape =
      '{"full_name": string|null, "dob": "YYYY-MM-DD"|null, "pan": string|null, "aadhaar": string|null, "address": string|null, "cibil_score": number|null, "loan_bank_name": string|null, "loan_emi_amount": number|null, "loan_current_outstanding": number|null, "loan_tenure_months": number|null, "loan_roi": number|null, "active_home_loans": [], "active_loans": []}';
    const openaiRes = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openaiApiKey}`,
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
              ...(data.textContent
                ? [
                    {
                      type: "input_text",
                      text: `PDF text layer:\n${data.textContent.slice(0, 45000)}`,
                    },
                  ]
                : []),
              ...(data.imageBase64 ? [{ type: "input_image", image_url: data.imageBase64 }] : []),
            ],
          },
        ],
      }),
    });

    if (!openaiRes.ok) throw new Error(await scanServiceError(openaiRes));

    const extracted = extractResponseJson(await openaiRes.json());
    if (!extracted) throw new Error("Document scan did not return readable fields.");
    return normalizeExtracted(extracted);
  });
