import type { Nutrition } from "../api/types";
import { formatGrams, formatKcal } from "../utils/format";

interface CalorieRingProps {
  targetKcal: number;
  consumed: Nutrition;
  exerciseKcal: number;
  netKcal: number;
  remainingKcal: number;
  streakDays?: number;
}

interface MacroBarSpec {
  key: string;
  label: string;
  grams: number;
  targetGrams: number;
  tone: string;
}

export function CalorieRing({
  targetKcal,
  consumed,
  exerciseKcal,
  netKcal,
  remainingKcal,
  streakDays = 0,
}: CalorieRingProps) {
  const safeTarget = Math.max(1, targetKcal);
  const effectiveBudget = Math.max(1, targetKcal + Math.max(0, exerciseKcal));
  const rawRatio = consumed.kcal / effectiveBudget;
  const clampedRatio = Math.min(1, Math.max(0, rawRatio));
  const isOver = remainingKcal < 0;

  const size = 168;
  const strokeWidth = 10;
  const center = size / 2;
  const radius = center - strokeWidth - 4;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clampedRatio);

  const ringColor = isOver
    ? "var(--cal-over)"
    : rawRatio >= 0.85
      ? "var(--cal-ok)"
      : "var(--cal-ink)";

  // Balanced reference macro split: 25% protein, 45% carbs, 30% fat
  const macroSpecs: MacroBarSpec[] = [
    {
      key: "protein",
      label: "蛋白质",
      grams: consumed.protein_g,
      targetGrams: Math.round((safeTarget * 0.25) / 4),
      tone: "var(--cal-ok)",
    },
    {
      key: "carbs",
      label: "碳水",
      grams: consumed.carbs_g,
      targetGrams: Math.round((safeTarget * 0.45) / 4),
      tone: "var(--cal-ink-secondary)",
    },
    {
      key: "fat",
      label: "脂肪",
      grams: consumed.fat_g,
      targetGrams: Math.round((safeTarget * 0.3) / 9),
      tone: "var(--cal-warn)",
    },
  ];

  return (
    <section className="surface p-4 sm:p-5">
      <div className="flex items-center gap-4 sm:gap-6">
        <div className="relative aspect-square w-[48%] max-w-44 shrink-0">
          <svg
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            className="block size-full"
            aria-label="热量预算"
          >
            {/* Track */}
            <circle
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              stroke="var(--cal-surface-muted)"
              strokeWidth={strokeWidth}
            />

            {/* Progress Arc */}
            <circle
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              stroke={ringColor}
              strokeWidth={strokeWidth}
              strokeLinecap={clampedRatio > 0 ? "round" : "butt"}
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              transform={`rotate(-90 ${center} ${center})`}
              className="transition-[stroke-dashoffset,stroke] duration-300"
            />
          </svg>

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-xs tracking-wide text-[var(--cal-ink-secondary)]">
              {isOver ? "超出" : "剩余"}
            </span>
            <span
              className={`mt-0.5 text-2xl font-semibold tracking-tight tabular-nums ${
                isOver ? "text-[var(--cal-over)]" : "text-[var(--cal-ink)]"
              }`}
            >
              {formatKcal(Math.abs(remainingKcal))}
            </span>
            <span className="text-xs text-[var(--cal-ink-muted)] tabular-nums">kcal</span>
          </div>
        </div>

        <dl className="min-w-0 flex-1 space-y-2 text-sm">
          {(
            [
              ["目标", targetKcal],
              ["摄入", consumed.kcal],
              ["运动", exerciseKcal],
              ["净值", netKcal],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-1">
              <dt className="text-[var(--cal-ink-secondary)]">{label}</dt>
              <dd className="font-semibold">{formatKcal(value)}</dd>
            </div>
          ))}
        </dl>
      </div>

      {/* Three Tonal Macro Progress Bars */}
      <div className="mt-4 grid grid-cols-3 gap-3 border-t border-[var(--cal-border)] pt-3.5">
        {macroSpecs.map((macro) => {
          const pct = Math.min(
            100,
            Math.max(0, (macro.grams / Math.max(1, macro.targetGrams)) * 100),
          );
          const overMacro = macro.grams > macro.targetGrams * 1.15;
          return (
            <div key={macro.key} className="space-y-1.5">
              <div className="flex flex-col gap-0.5 text-xs">
                <span className="text-[var(--cal-ink-secondary)]">{macro.label}</span>
                <span className="tabular-nums text-xs text-[var(--cal-ink)]">
                  <strong className="font-medium">{formatGrams(macro.grams)}</strong>
                  <span className="text-[var(--cal-ink-muted)]">/{macro.targetGrams}g</span>
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--cal-surface-muted)]">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: overMacro ? "var(--cal-over)" : macro.tone,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
      {streakDays > 0 && (
        <p className="mt-3 text-xs text-[var(--cal-ink-secondary)]">连续记录 {streakDays} 天</p>
      )}
    </section>
  );
}
