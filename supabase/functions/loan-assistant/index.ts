// Lovable AI-powered loan assistant
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { messages, profile, banks } = await req.json();
    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) {
      return new Response(JSON.stringify({ error: "Missing OPENAI_API_KEY" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const activeBanks = (banks ?? []).filter((b: { name?: string }) => b && b.name);
    const bankList = activeBanks
      .map(
        (b: {
          name: string;
          shortName: string;
          roi: number;
          processingFeePct: number;
          processingFeeMin: number;
          processingFeeMax: number;
          maxTenureYears: number;
          approvalDays: number;
          foreclosureChargesPct: number;
          insuranceRequired: boolean;
        }) =>
          `- ${b.name} (${b.shortName}): ROI ${b.roi}%, processing ${b.processingFeePct}% (₹${b.processingFeeMin}-${b.processingFeeMax}), max tenure ${b.maxTenureYears}y, approval ${b.approvalDays}d, foreclosure ${b.foreclosureChargesPct}%, insurance ${b.insuranceRequired ? "required" : "optional"}`,
      )
      .join("\n");
    const allowedNames = activeBanks
      .map((b: { name: string; shortName: string }) => `${b.name} / ${b.shortName}`)
      .join(", ") || "(none)";

    const systemPrompt = `You are LoanGenie, an Indian home-loan advisor for the LoanMatch AI app.

USER PROFILE:
- Name: ${profile?.name ?? "User"}
- Age: ${profile?.age ?? "?"}
- CIBIL: ${profile?.creditScore ?? "?"}
- Monthly income: ₹${profile?.monthlyIncome ?? "?"}
- Eligible amount: ₹${profile?.eligibleAmount ?? "?"}
- Approval probability: ${profile?.approvalProbability ?? "?"}%
- Recommended tenure: ${profile?.recommendedTenure ?? "?"} years

ACTIVE BANKS (the ONLY banks you may name or recommend):
${bankList || "(no active banks configured)"}

ALLOWED BANK NAMES: ${allowedNames}

STRICT RULES:
- You MUST only mention, compare, or recommend banks from the ACTIVE BANKS list above.
- NEVER mention SBI, HDFC, ICICI, Axis, Kotak, or any other bank that is not in the list — even if the user asks about them. If asked about a bank not in the list, reply: "That bank isn't available in our current offers."
- If the ACTIVE BANKS list is empty, tell the user no bank offers are currently available and suggest checking back later.
- Be concise (3-5 sentences). Use **bold** for key terms/numbers. Use ₹ for currency. Reply in the user's language.`;

    const resp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [{ role: "system", content: systemPrompt }, ...messages],
        temperature: 0.8,
        max_tokens: 600,
      }),
    });

    if (!resp.ok) {
      const text = await resp.text();
      return new Response(JSON.stringify({ error: text }), {
        status: resp.status, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const data = await resp.json();
    const reply = data.choices?.[0]?.message?.content ?? "Sorry, I couldn't generate a response.";
    return new Response(JSON.stringify({ reply }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
