import { Bank } from "@/lib/loan-data";

export function BankLogo({ bank, size = 44 }: { bank: Pick<Bank, "logo" | "color" | "shortName">; size?: number }) {
  if (/^https?:\/\//i.test(bank.logo) || bank.logo.startsWith("data:image/")) {
    return (
      <img
        src={bank.logo}
        alt={`${bank.shortName} logo`}
        className="rounded-2xl border border-border bg-white object-contain p-1 shadow-soft"
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <div
      className="flex items-center justify-center rounded-2xl font-display font-bold text-white shadow-soft"
      style={{
        width: size,
        height: size,
        background: `linear-gradient(135deg, ${bank.color}, ${bank.color}cc)`,
        fontSize: size * 0.28,
      }}
    >
      {bank.shortName}
    </div>
  );
}
