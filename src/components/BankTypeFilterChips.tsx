import { BANK_TYPE_OPTIONS, type BankTypeFilter } from "@/lib/loan-data";

export function BankTypeFilterChips({
  value,
  onChange,
  className = "",
}: {
  value: BankTypeFilter;
  onChange: (value: BankTypeFilter) => void;
  className?: string;
}) {
  return (
    <div className={`grid w-full grid-cols-5 gap-2 ${className}`}>
      {BANK_TYPE_OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={`flex h-10 min-w-0 items-center justify-center rounded-full px-1.5 text-center text-[11px] font-bold leading-none transition-smooth ${
            value === option.value
              ? "bg-primary text-primary-foreground shadow-soft"
              : "border border-border bg-card text-muted-foreground"
          }`}
        >
          {option.shortLabel}
        </button>
      ))}
    </div>
  );
}
