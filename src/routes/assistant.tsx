import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { MobileShell } from "@/components/MobileShell";
import { Sparkles, Send } from "lucide-react";
import { useProfile } from "@/lib/loan-store";
import { formatINR } from "@/lib/loan-data";
import { useBanks } from "@/lib/use-banks";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/assistant")({
  head: () => ({ meta: [{ title: "AI Loan Assistant — LoanMatch AI" }] }),
  component: AssistantPage,
});

type Msg = { role: "user" | "ai"; text: string };

function AssistantPage() {
  const { profile, eligibility } = useProfile();
  const { banks } = useBanks();
  const [msgs, setMsgs] = useState<Msg[]>([
    {
      role: "ai",
      text: `Hi ${profile.name.split(" ")[0]}! Based on your profile I see you can borrow up to **${formatINR(eligibility.eligibleAmount)}** with ~${eligibility.approvalProbability}% approval. Ask me anything about your home loan.`,
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  const suggestions = [
    "Which bank should I pick?",
    "Explain processing fee",
    "Should I prepay or invest?",
    "Best tenure for me?",
  ];

  async function send(q?: string) {
    const text = (q ?? input).trim();
    if (!text || busy) return;
    const next: Msg[] = [...msgs, { role: "user", text }];
    setMsgs(next);
    setInput("");
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("loan-assistant", {
        body: {
          messages: next.map((m) => ({ role: m.role === "ai" ? "assistant" : "user", content: m.text })),
          profile: {
            name: profile.name,
            age: profile.age,
            creditScore: profile.creditScore,
            monthlyIncome: profile.monthlyIncome,
            eligibleAmount: eligibility.eligibleAmount,
            approvalProbability: eligibility.approvalProbability,
            recommendedTenure: eligibility.recommendedTenure,
          },
          banks: banks
            .filter((b) => b && b.name)
            .map((b) => ({
              name: b.name, shortName: b.shortName, roi: b.roi,
              processingFeePct: b.processingFeePct, processingFeeMin: b.processingFeeMin, processingFeeMax: b.processingFeeMax,
              maxTenureYears: b.maxTenureYears, approvalDays: b.approvalDays,
              foreclosureChargesPct: b.foreclosureChargesPct, insuranceRequired: b.insuranceRequired,
            })),
        },
      });
      const reply = error ? `Sorry, I hit an error: ${error.message}` : (data?.reply ?? "No response.");
      setMsgs((m) => [...m, { role: "ai", text: reply }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: "ai", text: `Sorry, something went wrong: ${String(e)}` }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <MobileShell>
      <header className="bg-gradient-hero rounded-b-[2.5rem] px-5 pb-6 pt-10 text-white">
        <div className="flex items-center gap-3">
          <div className="glass grid h-12 w-12 place-items-center rounded-2xl">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold">LoanGenie AI</h1>
            <p className="text-xs text-white/70">Your personal loan advisor</p>
          </div>
        </div>
      </header>

      <section className="space-y-3 px-5 pt-5">
        {msgs.map((m, i) => (
          <Bubble key={i} role={m.role} text={m.text} />
        ))}
        {busy && <Bubble role="ai" text="_Thinking…_" />}
      </section>

      <section className="px-5 pt-4">
        <p className="mb-2 text-[10px] uppercase tracking-wider text-muted-foreground">Suggested</p>
        <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">
          {suggestions.map((s) => (
            <button
              key={s}
              onClick={() => send(s)}
              disabled={busy}
              className="bg-card border-border flex-shrink-0 rounded-full border px-3 py-2 text-xs font-medium transition-smooth hover:border-primary disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>
      </section>

      <div className="sticky bottom-24 z-30 mt-6 px-5">
        <form
          onSubmit={(e) => { e.preventDefault(); send(); }}
          className="glass shadow-glow flex items-center gap-2 rounded-full p-1.5"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about your loan..."
            className="flex-1 bg-transparent px-4 py-2 text-sm focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy}
            className="bg-gradient-primary grid h-10 w-10 place-items-center rounded-full text-primary-foreground shadow-soft disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </MobileShell>
  );
}

function Bubble({ role, text }: { role: "user" | "ai"; text: string }) {
  const isUser = role === "user";
  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
          isUser
            ? "bg-gradient-primary text-primary-foreground shadow-soft rounded-br-sm"
            : "bg-card border border-border rounded-bl-sm"
        }`}
        dangerouslySetInnerHTML={{
          __html: text
            .replace(/\*\*(.*?)\*\*/g, '<strong class="font-bold">$1</strong>')
            .replace(/_(.*?)_/g, '<em>$1</em>')
            .replace(/\n/g, '<br/>'),
        }}
      />
    </div>
  );
}
