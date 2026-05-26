import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { MobileShell } from "@/components/MobileShell";
import { calcEMI, formatINR } from "@/lib/loan-data";

export const Route = createFileRoute("/calculator")({
  validateSearch: (s: Record<string, unknown>) => ({
    tab: typeof s.tab === "string" ? s.tab : undefined,
  }),
  head: () => ({ meta: [{ title: "Calculators - LoanMatch AI" }] }),
  component: CalculatorPage,
});

const tabs = ["EMI", "SIP", "Eligibility", "Prepay", "Transfer"] as const;
type Tab = (typeof tabs)[number];

function normalizeTab(value?: string): Tab | null {
  const normalized = String(value ?? "").toLowerCase();
  return tabs.find((tab) => tab.toLowerCase() === normalized) ?? null;
}

function CalculatorPage() {
  const search = Route.useSearch();
  const requestedTab = normalizeTab(search.tab);
  const [tab, setTab] = useState<Tab>(requestedTab ?? "EMI");

  useEffect(() => {
    if (requestedTab) setTab(requestedTab);
  }, [requestedTab]);

  return (
    <MobileShell>
      <header className="px-5 pt-10 pb-4">
        <p className="text-xs uppercase tracking-widest text-muted-foreground">Calculators</p>
        <h1 className="font-display text-2xl font-bold">Plan your home loan</h1>
      </header>

      <div className="px-5 pb-3">
        <div className="calculator-tab-grid">
        {tabs.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`calculator-tab-button ${
              tab === t
                ? "calculator-tab-button-active"
                : "calculator-tab-button-idle"
            }`}
          >
            {t}
          </button>
        ))}
        </div>
      </div>

      <div className="px-5 pt-2">
        {tab === "EMI" && <EMICalc />}
        {tab === "SIP" && <SIPCalc />}
        {tab === "Eligibility" && <EligibilityCalc />}
        {tab === "Prepay" && <PrepayCalc />}
        {tab === "Transfer" && <TransferCalc />}
      </div>
    </MobileShell>
  );
}

function NumField({ label, value, onChange, suffix }: { label: string; value: number; onChange: (n: number) => void; suffix?: string }) {
  return (
    <label className="bg-card block rounded-2xl border border-border px-4 py-3">
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
      <div className="flex items-center gap-2">
        <input
          type="number"
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full bg-transparent font-display text-lg font-bold focus:outline-none"
        />
        {suffix && <span className="text-xs text-muted-foreground">{suffix}</span>}
      </div>
    </label>
  );
}

function ResultCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-gradient-primary shadow-glow mt-5 rounded-3xl p-5 text-primary-foreground">
      {children}
    </div>
  );
}

function EMICalc() {
  const [p, setP] = useState(5000000);
  const [r, setR] = useState(8.7);
  const [y, setY] = useState(20);
  const emi = calcEMI(p, r, y);
  const total = emi * y * 12;
  const interest = total - p;

  // Mini amortization (yearly)
  const schedule = useMemo(() => {
    const monthlyRate = r / 100 / 12;
    let balance = p;
    const rows: { year: number; principal: number; interest: number; balance: number }[] = [];
    for (let year = 1; year <= y; year++) {
      let yp = 0, yi = 0;
      for (let m = 0; m < 12; m++) {
        const interestPart = balance * monthlyRate;
        const principalPart = emi - interestPart;
        balance -= principalPart;
        yp += principalPart; yi += interestPart;
      }
      rows.push({ year, principal: yp, interest: yi, balance: Math.max(0, balance) });
    }
    return rows;
  }, [p, r, y, emi]);

  return (
    <>
      <div className="space-y-3">
        <NumField label="Loan amount (₹)" value={p} onChange={setP} />
        <div className="grid grid-cols-2 gap-3">
          <NumField label="Interest %" value={r} onChange={setR} suffix="p.a." />
          <NumField label="Tenure" value={y} onChange={setY} suffix="yrs" />
        </div>
      </div>

      <ResultCard>
        <p className="text-xs uppercase tracking-wider opacity-70">Monthly EMI</p>
        <p className="font-display text-4xl font-bold">{formatINR(emi)}</p>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-[10px] uppercase opacity-70">Total interest</p>
            <p className="font-display text-base font-bold">{formatINR(interest)}</p>
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-[10px] uppercase opacity-70">Total payable</p>
            <p className="font-display text-base font-bold">{formatINR(total)}</p>
          </div>
        </div>

        {/* Breakdown bar */}
        <div className="mt-5 h-3 overflow-hidden rounded-full bg-white/15">
          <div
            className="bg-gradient-mint h-full"
            style={{ width: `${(p / total) * 100}%` }}
          />
        </div>
        <div className="mt-2 flex justify-between text-[10px] opacity-80">
          <span>Principal {Math.round((p / total) * 100)}%</span>
          <span>Interest {Math.round((interest / total) * 100)}%</span>
        </div>
      </ResultCard>

      <div className="bg-card shadow-card mt-5 rounded-3xl border border-border p-4">
        <p className="mb-3 font-display text-sm font-bold">Yearly schedule</p>
        <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
          {schedule.map((row) => (
            <div key={row.year} className="flex items-center gap-2 text-xs">
              <span className="w-8 text-muted-foreground">Y{row.year}</span>
              <div className="relative h-5 flex-1 overflow-hidden rounded-md bg-secondary">
                <div
                  className="bg-gradient-primary absolute inset-y-0 left-0"
                  style={{ width: `${(row.principal / (row.principal + row.interest)) * 100}%` }}
                />
              </div>
              <span className="w-20 text-right font-semibold">{formatINR(row.balance)}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function SIPCalc() {
  const [monthly, setMonthly] = useState(10000);
  const [r, setR] = useState(12);
  const [y, setY] = useState(15);
  const months = y * 12;
  const monthlyRate = r / 100 / 12;
  const invested = monthly * months;
  const maturity =
    monthlyRate === 0
      ? invested
      : monthly * ((Math.pow(1 + monthlyRate, months) - 1) / monthlyRate);
  const gains = maturity - invested;
  const gainPercent = maturity > 0 ? Math.max(0, Math.min(100, (gains / maturity) * 100)) : 0;

  const milestones = useMemo(() => {
    return [5, 10, 15, 20]
      .filter((year) => year <= y)
      .map((year) => {
        const n = year * 12;
        const amount =
          monthlyRate === 0
            ? monthly * n
            : monthly * ((Math.pow(1 + monthlyRate, n) - 1) / monthlyRate);
        return { year, amount };
      });
  }, [monthly, monthlyRate, y]);

  return (
    <>
      <div className="space-y-3">
        <NumField label="Monthly SIP (Rs)" value={monthly} onChange={setMonthly} />
        <div className="grid grid-cols-2 gap-3">
          <NumField label="Expected return %" value={r} onChange={setR} suffix="p.a." />
          <NumField label="Duration" value={y} onChange={setY} suffix="yrs" />
        </div>
      </div>

      <ResultCard>
        <p className="text-xs uppercase tracking-wider opacity-70">Estimated maturity</p>
        <p className="font-display text-4xl font-bold">{formatINR(maturity)}</p>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-[10px] uppercase opacity-70">Invested</p>
            <p className="font-display text-base font-bold">{formatINR(invested)}</p>
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-[10px] uppercase opacity-70">Est. gains</p>
            <p className="font-display text-base font-bold">{formatINR(gains)}</p>
          </div>
        </div>

        <div className="mt-5 h-3 overflow-hidden rounded-full bg-white/15">
          <div className="bg-gradient-mint h-full" style={{ width: `${gainPercent}%` }} />
        </div>
        <div className="mt-2 flex justify-between text-[10px] opacity-80">
          <span>Invested {Math.round(100 - gainPercent)}%</span>
          <span>Gains {Math.round(gainPercent)}%</span>
        </div>
      </ResultCard>

      <div className="bg-card shadow-card mt-5 rounded-3xl border border-border p-4">
        <p className="mb-3 font-display text-sm font-bold">Growth milestones</p>
        <div className="space-y-2">
          {milestones.map((row) => (
            <div key={row.year} className="flex items-center justify-between rounded-2xl bg-secondary/50 px-3 py-2">
              <span className="text-xs font-semibold text-muted-foreground">{row.year} yrs</span>
              <span className="font-display text-sm font-bold">{formatINR(row.amount)}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function EligibilityCalc() {
  const [income, setIncome] = useState(95000);
  const [emi, setEmi] = useState(8000);
  const [age, setAge] = useState(31);
  const foir = 0.55;
  const maxEmi = Math.max(0, income * foir - emi);
  const tenure = Math.min(30, 60 - age);
  const r = 0.087 / 12;
  const n = tenure * 12;
  const eligible = (maxEmi * (Math.pow(1 + r, n) - 1)) / (r * Math.pow(1 + r, n));

  return (
    <>
      <div className="space-y-3">
        <NumField label="Monthly income (₹)" value={income} onChange={setIncome} />
        <div className="grid grid-cols-2 gap-3">
          <NumField label="Existing EMI (₹)" value={emi} onChange={setEmi} />
          <NumField label="Age" value={age} onChange={setAge} suffix="yrs" />
        </div>
      </div>
      <ResultCard>
        <p className="text-xs uppercase tracking-wider opacity-70">Eligible loan amount</p>
        <p className="font-display text-4xl font-bold">{formatINR(eligible)}</p>
        <p className="mt-2 text-xs opacity-80">EMI capacity {formatINR(maxEmi)} • Tenure {tenure} yrs</p>
      </ResultCard>
    </>
  );
}

function PrepayCalc() {
  const [p, setP] = useState(5000000);
  const [r, setR] = useState(8.7);
  const [y, setY] = useState(20);
  const [prepay, setPrepay] = useState(500000);
  const emi = calcEMI(p, r, y);
  const newP = Math.max(0, p - prepay);
  const newEmi = calcEMI(newP, r, y);
  const saved = (emi - newEmi) * y * 12;
  return (
    <>
      <div className="space-y-3">
        <NumField label="Outstanding (₹)" value={p} onChange={setP} />
        <div className="grid grid-cols-2 gap-3">
          <NumField label="Interest %" value={r} onChange={setR} suffix="p.a." />
          <NumField label="Tenure" value={y} onChange={setY} suffix="yrs" />
        </div>
        <NumField label="Prepayment (₹)" value={prepay} onChange={setPrepay} />
      </div>
      <ResultCard>
        <p className="text-xs uppercase tracking-wider opacity-70">You save</p>
        <p className="font-display text-4xl font-bold">{formatINR(saved)}</p>
        <p className="mt-2 text-xs opacity-80">New EMI {formatINR(newEmi)} (was {formatINR(emi)})</p>
      </ResultCard>
    </>
  );
}

function TransferCalc() {
  const [p, setP] = useState(5000000);
  const [r1, setR1] = useState(9.5);
  const [r2, setR2] = useState(8.4);
  const [y, setY] = useState(15);
  const oldEmi = calcEMI(p, r1, y);
  const newEmi = calcEMI(p, r2, y);
  const saved = (oldEmi - newEmi) * y * 12;
  return (
    <>
      <div className="space-y-3">
        <NumField label="Outstanding (₹)" value={p} onChange={setP} />
        <div className="grid grid-cols-3 gap-3">
          <NumField label="Old %" value={r1} onChange={setR1} />
          <NumField label="New %" value={r2} onChange={setR2} />
          <NumField label="Tenure" value={y} onChange={setY} suffix="yrs" />
        </div>
      </div>
      <ResultCard>
        <p className="text-xs uppercase tracking-wider opacity-70">Lifetime savings</p>
        <p className="font-display text-4xl font-bold">{formatINR(saved)}</p>
        <p className="mt-2 text-xs opacity-80">Save {formatINR(oldEmi - newEmi)}/month after balance transfer</p>
      </ResultCard>
    </>
  );
}
