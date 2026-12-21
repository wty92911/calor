import { Check, HeartHandshake } from "lucide-react";
import { useState } from "react";
import type { FamilyMemberToday } from "../api/types";
import { formatKcal, formatSignedDelta, formatWeight } from "../utils/format";

interface FamilyStripProps {
  members: FamilyMemberToday[];
  onCheer: (toUserId: string) => Promise<void>;
}

export function FamilyStrip({ members, onCheer }: FamilyStripProps) {
  const [sendingUserId, setSendingUserId] = useState<string | null>(null);

  const me = members.find((m) => m.is_me);
  const partners = members.filter((m) => !m.is_me);

  if (partners.length === 0 && (!me || me.cheers_received === 0)) {
    return null;
  }

  async function handleCheer(userId: string) {
    setSendingUserId(userId);
    try {
      await onCheer(userId);
    } finally {
      setSendingUserId(null);
    }
  }

  return (
    <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-3.5 sm:p-4">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--cal-ink-secondary)]">
          <HeartHandshake className="h-3.5 w-3.5 text-[var(--cal-ink-muted)]" />
          <span>家庭今日同步</span>
        </div>
        {me && me.cheers_received > 0 && (
          <span className="rounded border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-2 py-0.5 text-[11px] text-[var(--cal-ink-secondary)] tabular-nums">
            收到伴侣加油 ×{me.cheers_received}
          </span>
        )}
      </div>

      <div className="space-y-3">
        {partners.map((partner) => {
          const target = partner.target_kcal ?? 0;
          const effectiveBudget = Math.max(
            1,
            (target > 0 ? target : 1800) + partner.exercise_kcal,
          );
          const pct = Math.min(
            100,
            Math.max(0, (partner.consumed_kcal / effectiveBudget) * 100),
          );
          const isOver =
            target > 0 &&
            partner.consumed_kcal > target + partner.exercise_kcal;

          return (
            <div
              key={partner.user_id}
              className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/45 px-3 py-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium text-[var(--cal-ink)]">
                    {partner.display_name}
                  </span>

                  {partner.streak_days > 0 && (
                    <span className="rounded bg-[var(--cal-surface)] px-1.5 py-0.5 text-[11px] text-[var(--cal-ink-secondary)] tabular-nums">
                      连续 {partner.streak_days} 天
                    </span>
                  )}

                  {partner.weight_kg !== null ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--cal-ok)] tabular-nums">
                      <Check className="h-3 w-3" />
                      {formatWeight(partner.weight_kg)} kg
                      {partner.weight_delta_7d !== null && (
                        <span className="text-[var(--cal-ink-muted)]">
                          ({formatSignedDelta(partner.weight_delta_7d, 1)})
                        </span>
                      )}
                    </span>
                  ) : partner.weight_logged ? (
                    <span className="inline-flex items-center gap-0.5 text-[11px] text-[var(--cal-ok)]">
                      <Check className="h-3 w-3" />
                      已称重
                    </span>
                  ) : (
                    <span className="text-[11px] text-[var(--cal-ink-muted)]">
                      未称重
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  disabled={partner.cheered_by_me || sendingUserId === partner.user_id}
                  onClick={() => void handleCheer(partner.user_id)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    partner.cheered_by_me
                      ? "border-[var(--cal-border)] bg-[var(--cal-surface)] text-[var(--cal-ink-muted)]"
                      : "border-[var(--cal-border)] bg-[var(--cal-surface)] text-[var(--cal-ink)] hover:bg-[var(--cal-surface-muted)]"
                  }`}
                >
                  {partner.cheered_by_me
                    ? "已加油"
                    : sendingUserId === partner.user_id
                      ? "发送中…"
                      : "加油"}
                </button>
              </div>

              {/* Progress Bar */}
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--cal-border)]">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: isOver ? "var(--cal-over)" : "var(--cal-ok)",
                  }}
                />
              </div>

              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--cal-ink-secondary)] tabular-nums">
                <span>
                  摄入{" "}
                  <strong className="font-medium text-[var(--cal-ink)]">
                    {formatKcal(partner.consumed_kcal)}
                  </strong>
                  {target > 0 ? ` / ${formatKcal(target)} kcal` : " kcal"}
                  <span className="ml-2 text-[var(--cal-ink-muted)]">
                    ({partner.meal_count} 餐)
                  </span>
                </span>
                {partner.exercise_kcal > 0 && (
                  <span className="text-[var(--cal-exercise)]">
                    运动 +{formatKcal(partner.exercise_kcal)} kcal
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
