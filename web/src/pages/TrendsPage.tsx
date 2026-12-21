import { Activity, Info } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { formatApiError, getProfile, getTrends, updateProfile } from "../api/client";
import type { ActivityLevel, PlanSummary, Sex, TrendsResponse, UserProfile } from "../api/types";
import { CalorieBalanceChart, WeightTrendChart } from "../components/Charts";
import {
  ACTIVITY_LEVEL_LABELS,
  formatKcal,
  formatSignedDelta,
  formatWeight,
  shiftDateIso,
  todayLocalIso,
} from "../utils/format";

interface TrendsPageProps {
  onProfileUpdated: () => void;
  onToast: (message: string, tone?: "default" | "error") => void;
  refreshKey: number;
}

type RangeDays = 7 | 30 | 90;

const RANGE_OPTIONS: readonly RangeDays[] = [7, 30, 90] as const;
const ACTIVITY_LEVELS: readonly ActivityLevel[] = [
  "sedentary",
  "light",
  "moderate",
  "active",
] as const;

export function TrendsPage({ onProfileUpdated, onToast, refreshKey }: TrendsPageProps) {
  const [days, setDays] = useState<RangeDays>(30);
  const [trends, setTrends] = useState<TrendsResponse | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [plan, setPlan] = useState<PlanSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Inline editable profile form state
  const [editingProfile, setEditingProfile] = useState(false);
  const [sex, setSex] = useState<Sex>("male");
  const [birthYear, setBirthYear] = useState("1995");
  const [heightCm, setHeightCm] = useState("175");
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>("light");
  const [startWeightKg, setStartWeightKg] = useState("75.0");
  const [targetWeightKg, setTargetWeightKg] = useState("68.0");
  const [targetDate, setTargetDate] = useState(() => shiftDateIso(todayLocalIso(), 90));
  const [customDailyKcal, setCustomDailyKcal] = useState("");
  const [adaptiveEnabled, setAdaptiveEnabled] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);

  const syncFormFromProfile = useCallback(
    (prof: UserProfile | null, fallbackLatestKg: number | null) => {
      if (prof) {
        setSex(prof.sex);
        setBirthYear(String(prof.birth_year));
        setHeightCm(String(prof.height_cm));
        setActivityLevel(prof.activity_level);
        setStartWeightKg(prof.start_weight_kg.toFixed(1));
        setTargetWeightKg(prof.target_weight_kg.toFixed(1));
        setTargetDate(prof.target_date);
        setCustomDailyKcal(prof.custom_daily_kcal !== null ? String(prof.custom_daily_kcal) : "");
        setAdaptiveEnabled(prof.adaptive_enabled);
      } else if (fallbackLatestKg !== null) {
        setStartWeightKg(fallbackLatestKg.toFixed(1));
        setTargetWeightKg(Math.max(40, fallbackLatestKg - 5).toFixed(1));
      }
    },
    [],
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [trendRes, profRes] = await Promise.all([getTrends(days), getProfile()]);
      setTrends(trendRes);
      setProfile(profRes.profile);
      setPlan(profRes.plan ?? trendRes.plan);
      syncFormFromProfile(profRes.profile, trendRes.weight_summary.latest_kg);
    } catch (err) {
      setErrorMsg(formatApiError(err, "加载趋势与计划数据失败"));
    } finally {
      setLoading(false);
    }
  }, [days, syncFormFromProfile]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  const calorieStats = useMemo(() => {
    if (!trends) {
      return null;
    }
    const logged = trends.calorie_series.filter((d) => d.intake_kcal > 0);
    if (logged.length === 0) {
      return { loggedDays: 0, avgIntake: 0, avgExercise: 0, onTrackDays: 0 };
    }
    let intakeSum = 0;
    let exSum = 0;
    let onTrackDays = 0;
    for (const d of logged) {
      intakeSum += d.intake_kcal;
      exSum += d.exercise_kcal;
      const budget = Math.max(1, d.target_kcal + d.exercise_kcal);
      if (d.intake_kcal <= budget * 1.03) {
        onTrackDays += 1;
      }
    }
    return {
      loggedDays: logged.length,
      avgIntake: Math.round(intakeSum / logged.length),
      avgExercise: Math.round(exSum / logged.length),
      onTrackDays,
    };
  }, [trends]);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    const by = Number.parseInt(birthYear, 10);
    const h = Number.parseFloat(heightCm);
    const sw = Number.parseFloat(startWeightKg);
    const tw = Number.parseFloat(targetWeightKg);

    if (!Number.isFinite(by) || by < 1920 || by > new Date().getFullYear() - 10) {
      onToast("请输入有效的出生年份", "error");
      return;
    }
    if (!Number.isFinite(h) || h < 100 || h > 250) {
      onToast("请输入 100–250 cm 之间的身高", "error");
      return;
    }
    if (
      !Number.isFinite(sw) ||
      sw < 25 ||
      sw > 300 ||
      !Number.isFinite(tw) ||
      tw < 25 ||
      tw > 300
    ) {
      onToast("请输入 25–300 kg 之间的起始与目标体重", "error");
      return;
    }
    if (!targetDate) {
      onToast("请选择目标达成日期", "error");
      return;
    }

    let customKcal: number | null = null;
    if (customDailyKcal.trim().length > 0) {
      const parsed = Number.parseInt(customDailyKcal, 10);
      if (!Number.isFinite(parsed) || parsed < 800 || parsed > 6000) {
        onToast("手动热量目标需在 800–6000 kcal 之间", "error");
        return;
      }
      customKcal = parsed;
    }

    setSavingProfile(true);
    try {
      const res = await updateProfile({
        sex,
        birth_year: by,
        height_cm: h,
        activity_level: activityLevel,
        start_weight_kg: sw,
        target_weight_kg: tw,
        target_date: targetDate,
        custom_daily_kcal: customKcal,
        adaptive_enabled: adaptiveEnabled,
      });
      setProfile(res.profile);
      setPlan(res.plan);
      setEditingProfile(false);
      onToast("已更新个人档案与减脂预算");
      onProfileUpdated();
      await loadData();
    } catch (err) {
      onToast(formatApiError(err, "保存档案失败"), "error");
    } finally {
      setSavingProfile(false);
    }
  }

  const ws = trends?.weight_summary;

  return (
    <div className="space-y-4">
      <div className="segments sm:max-w-sm" role="group" aria-label="时间范围">
        {RANGE_OPTIONS.map((opt) => (
          <button key={opt} type="button" aria-pressed={days === opt} onClick={() => setDays(opt)}>
            {opt} 天
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-[var(--cal-over)]/40 bg-[var(--cal-surface)] p-4 text-xs text-[var(--cal-over)]">
          {errorMsg}
        </div>
      )}

      {loading && !trends ? (
        <div className="surface p-8 text-center text-xs text-[var(--cal-ink-secondary)]">
          加载中…
        </div>
      ) : (
        <>
          {/* Key Weight Telemetry Strip */}
          <section className="surface grid grid-cols-2 gap-4 p-4 lg:grid-cols-4">
            <div className="min-w-0">
              <span className="text-xs text-[var(--cal-ink-secondary)]">最新体重</span>
              <div className="mt-1 text-xl font-semibold tracking-tight tabular-nums text-[var(--cal-ink)]">
                {ws?.latest_kg !== null && ws?.latest_kg !== undefined
                  ? `${formatWeight(ws.latest_kg)} kg`
                  : "—"}
              </div>
              <span className="mt-0.5 block text-xs text-[var(--cal-ink-muted)] tabular-nums">
                {ws?.latest_date ?? "尚未称重"}
              </span>
            </div>

            <div className="min-w-0">
              <span className="text-xs text-[var(--cal-ink-secondary)]">7 日平滑体重</span>
              <div className="mt-1 text-xl font-semibold tracking-tight tabular-nums text-[var(--cal-ink)]">
                {ws?.latest_ewma_kg !== null && ws?.latest_ewma_kg !== undefined
                  ? `${formatWeight(ws.latest_ewma_kg)} kg`
                  : "—"}
              </div>
            </div>

            <div className="min-w-0">
              <span className="text-xs text-[var(--cal-ink-secondary)]">7 日变化</span>
              <div
                className={`mt-1 text-xl font-semibold tracking-tight tabular-nums ${
                  ws?.delta_7d_kg === null || ws?.delta_7d_kg === undefined
                    ? "text-[var(--cal-ink)]"
                    : ws.delta_7d_kg <= 0
                      ? "text-[var(--cal-ok)]"
                      : "text-[var(--cal-over)]"
                }`}
              >
                {ws?.delta_7d_kg !== null && ws?.delta_7d_kg !== undefined
                  ? `${formatSignedDelta(ws.delta_7d_kg, 2)} kg`
                  : "—"}
              </div>
              <span className="mt-0.5 block text-xs text-[var(--cal-ink-muted)] tabular-nums">
                {ws?.delta_30d_kg !== null && ws?.delta_30d_kg !== undefined
                  ? `30 日 ${formatSignedDelta(ws.delta_30d_kg, 1)} kg`
                  : ""}
              </span>
            </div>

            <div className="min-w-0">
              <span className="text-xs text-[var(--cal-ink-secondary)]">每周变化</span>
              <div
                className={`mt-1 text-xl font-semibold tracking-tight tabular-nums ${
                  ws?.slope_kg_per_week === null || ws?.slope_kg_per_week === undefined
                    ? "text-[var(--cal-ink)]"
                    : ws.slope_kg_per_week <= 0
                      ? "text-[var(--cal-ok)]"
                      : "text-[var(--cal-over)]"
                }`}
              >
                {ws?.slope_kg_per_week !== null && ws?.slope_kg_per_week !== undefined
                  ? `${formatSignedDelta(ws.slope_kg_per_week, 2)} kg/周`
                  : "—"}
              </div>
            </div>
          </section>

          {/* Charts Grid: Desktop 2-column or stacked cleanly */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <section className="surface p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-semibold tracking-tight">体重趋势</h2>
              </div>
              <WeightTrendChart
                series={trends?.weight_series ?? []}
                targetWeightKg={profile?.target_weight_kg ?? plan?.target_weight_kg ?? null}
              />
            </section>

            <section className="surface p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold tracking-tight">每日热量</h2>
                {calorieStats && calorieStats.loggedDays > 0 && (
                  <span className="text-xs text-[var(--cal-ink-secondary)] tabular-nums">
                    均摄入 {formatKcal(calorieStats.avgIntake)} · 达标 {calorieStats.onTrackDays}/
                    {calorieStats.loggedDays} 天
                  </span>
                )}
              </div>
              <CalorieBalanceChart series={trends?.calorie_series ?? []} />
            </section>
          </div>

          {/* Weight-loss Plan & 14-day Adaptive TDEE Card */}
          <section className="surface p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cal-border)] pb-3.5">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[var(--cal-ink-secondary)]" />
                <div>
                  <h2 className="text-base font-semibold tracking-tight">减脂计划</h2>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setEditingProfile((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--cal-surface-muted)] px-3 py-1.5 text-sm font-medium text-[var(--cal-ink)] hover:opacity-90"
              >
                {editingProfile ? "收起" : plan ? "编辑" : "创建计划"}
              </button>
            </div>

            {plan ? (
              <div className="mt-4 space-y-4">
                {/* Core Plan Metrics */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  <div className="min-w-0">
                    <span className="text-xs text-[var(--cal-ink-secondary)]">基础代谢 BMR</span>
                    <div className="mt-1 text-base font-semibold tabular-nums text-[var(--cal-ink)]">
                      {formatKcal(plan.bmr_kcal)}
                      <span className="ml-1 text-xs font-normal text-[var(--cal-ink-muted)]">
                        kcal
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0">
                    <span className="text-xs text-[var(--cal-ink-secondary)]">公式 TDEE</span>
                    <div className="mt-1 text-base font-semibold tabular-nums text-[var(--cal-ink)]">
                      {formatKcal(plan.formula_tdee_kcal)}
                      <span className="ml-1 text-xs font-normal text-[var(--cal-ink-muted)]">
                        kcal
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0">
                    <span className="text-xs text-[var(--cal-ink-secondary)]">自适应 TDEE</span>
                    <div className="mt-1 text-base font-semibold tabular-nums text-[var(--cal-ok)]">
                      {plan.adaptive_tdee_kcal !== null
                        ? `${formatKcal(plan.adaptive_tdee_kcal)}`
                        : plan.adaptive_status.state === "disabled"
                          ? "已关闭"
                          : "收集中"}
                      {plan.adaptive_tdee_kcal !== null && (
                        <span className="ml-1 text-xs font-normal text-[var(--cal-ink-muted)]">
                          kcal
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <span className="text-xs text-[var(--cal-ink-secondary)]">每日推荐预算</span>
                    <div className="mt-1 text-base font-semibold tabular-nums text-[var(--cal-ink)]">
                      {formatKcal(plan.recommended_daily_kcal)}
                      <span className="ml-1 text-xs font-normal text-[var(--cal-ink-muted)]">
                        kcal
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0">
                    <span className="text-xs text-[var(--cal-ink-secondary)]">日均热量缺口</span>
                    <div className="mt-1 text-base font-semibold tabular-nums text-[var(--cal-ink)]">
                      {formatKcal(plan.daily_deficit_kcal)}
                      <span className="ml-1 text-xs font-normal text-[var(--cal-ink-muted)]">
                        kcal
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0">
                    <span className="text-xs text-[var(--cal-ink-secondary)]">预计达成日期</span>
                    <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--cal-ink)]">
                      {plan.estimated_goal_date ?? "—"}
                    </div>
                    <span className="block text-xs text-[var(--cal-ink-muted)] tabular-nums">
                      剩余 {formatWeight(Math.abs(plan.remaining_kg))} kg ·{" "}
                      {plan.planned_weekly_rate_kg.toFixed(2)} kg/周
                    </span>
                  </div>
                </div>

                {/* Adaptive TDEE Engine Telemetry */}
                {plan.adaptive_status.state === "collecting" && (
                  <div className="border-t border-[var(--cal-border)] pt-4">
                    <p className="text-sm font-medium">自适应 TDEE · 收集中</p>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      {[
                        {
                          label: "记录跨度",
                          current: plan.adaptive_status.span_days,
                          required: plan.adaptive_status.required_span_days,
                          unit: "天",
                        },
                        {
                          label: "称重",
                          current: plan.adaptive_status.weigh_in_days,
                          required: plan.adaptive_status.required_weigh_ins,
                          unit: "天",
                        },
                        {
                          label: "饮食记录",
                          current: plan.adaptive_status.intake_days,
                          required: plan.adaptive_status.required_intake_days,
                          unit: "天",
                        },
                      ].map((metric) => {
                        const pct = Math.min(
                          100,
                          Math.round((metric.current / Math.max(1, metric.required)) * 100),
                        );
                        return (
                          <div key={metric.label} className="space-y-1">
                            <div className="flex justify-between text-xs tabular-nums">
                              <span className="text-[var(--cal-ink-secondary)]">
                                {metric.label}
                              </span>
                              <span className="font-medium text-[var(--cal-ink)]">
                                {metric.current}/{metric.required} {metric.unit}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--cal-border)]">
                              <div
                                className="h-full rounded-full bg-[var(--cal-ok)] transition-[width] duration-300"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {plan.adaptive_status.state === "active" && (
                  <div className="border-t border-[var(--cal-border)] pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[var(--cal-ok)]">
                        自适应 TDEE 已激活（近 {plan.adaptive_status.sample_days} 天观测）
                      </span>
                      <span className="tabular-nums text-[var(--cal-ink-secondary)]">
                        较公式 {formatSignedDelta(plan.adaptive_status.delta_vs_formula_kcal, 0)}{" "}
                        kcal · 均摄入 {formatKcal(plan.adaptive_status.avg_daily_intake_kcal)} kcal
                      </span>
                    </div>
                  </div>
                )}

                {plan.adaptive_status.state === "disabled" && (
                  <p className="quiet">
                    自适应 TDEE 已关闭 · {formatKcal(plan.effective_tdee_kcal)} kcal
                  </p>
                )}

                {/* Calm Safety Notices */}
                {(plan.safety_floor_applied || plan.aggressive_rate_warning) && (
                  <div className="space-y-2">
                    {plan.safety_floor_applied && (
                      <div className="flex items-start gap-2 rounded-lg border border-[var(--cal-warn)]/40 bg-[var(--cal-surface-muted)]/50 px-3.5 py-2.5 text-xs text-[var(--cal-warn)]">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          已应用热量下限
                          {plan.estimated_goal_date && `，预计 ${plan.estimated_goal_date} 达成`}
                        </span>
                      </div>
                    )}
                    {plan.aggressive_rate_warning && (
                      <div className="flex items-start gap-2 rounded-lg border border-[var(--cal-over)]/40 bg-[var(--cal-surface-muted)]/50 px-3.5 py-2.5 text-xs text-[var(--cal-over)]">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          计划每周减少 {plan.planned_weekly_rate_kg.toFixed(2)} kg，建议延长周期。
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : null}

            {/* Inline Editable Profile Form */}
            {editingProfile && (
              <form
                onSubmit={(e) => void handleSaveProfile(e)}
                className="mt-4 space-y-4 border-t border-[var(--cal-border)] pt-4"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      生理性别
                    </label>
                    <div className="segments" role="group" aria-label="生理性别">
                      <button
                        type="button"
                        aria-pressed={sex === "male"}
                        onClick={() => setSex("male")}
                      >
                        男
                      </button>
                      <button
                        type="button"
                        aria-pressed={sex === "female"}
                        onClick={() => setSex("female")}
                      >
                        女
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="birthYear"
                      className="mb-1 block text-xs text-[var(--cal-ink-secondary)]"
                    >
                      出生年份
                    </label>
                    <input
                      id="birthYear"
                      type="number"
                      min={1920}
                      max={2016}
                      value={birthYear}
                      onChange={(e) => setBirthYear(e.target.value)}
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs tabular-nums"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="heightCm"
                      className="mb-1 block text-xs text-[var(--cal-ink-secondary)]"
                    >
                      身高 (cm)
                    </label>
                    <input
                      id="heightCm"
                      type="number"
                      step="0.5"
                      min={100}
                      max={250}
                      value={heightCm}
                      onChange={(e) => setHeightCm(e.target.value)}
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs tabular-nums"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="activityLevel"
                      className="mb-1 block text-xs text-[var(--cal-ink-secondary)]"
                    >
                      日常活动
                    </label>
                    <select
                      id="activityLevel"
                      value={activityLevel}
                      onChange={(e) => setActivityLevel(e.target.value as ActivityLevel)}
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2.5 py-1.5 text-xs text-[var(--cal-ink)]"
                    >
                      {ACTIVITY_LEVELS.map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {ACTIVITY_LEVEL_LABELS[lvl]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="startWeightKg"
                      className="mb-1 block text-xs text-[var(--cal-ink-secondary)]"
                    >
                      起始体重 (kg)
                    </label>
                    <input
                      id="startWeightKg"
                      type="number"
                      step="0.1"
                      min={25}
                      max={300}
                      value={startWeightKg}
                      onChange={(e) => setStartWeightKg(e.target.value)}
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs tabular-nums"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="targetWeightKg"
                      className="mb-1 block text-xs text-[var(--cal-ink-secondary)]"
                    >
                      目标体重 (kg)
                    </label>
                    <input
                      id="targetWeightKg"
                      type="number"
                      step="0.1"
                      min={25}
                      max={300}
                      value={targetWeightKg}
                      onChange={(e) => setTargetWeightKg(e.target.value)}
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs tabular-nums"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="targetDate"
                      className="mb-1 block text-xs text-[var(--cal-ink-secondary)]"
                    >
                      目标达成日期
                    </label>
                    <input
                      id="targetDate"
                      type="date"
                      value={targetDate}
                      onChange={(e) => setTargetDate(e.target.value)}
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs tabular-nums"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="customDailyKcal"
                      className="mb-1 block text-xs text-[var(--cal-ink-secondary)]"
                    >
                      热量目标 (kcal)
                    </label>
                    <input
                      id="customDailyKcal"
                      type="number"
                      min={800}
                      max={6000}
                      value={customDailyKcal}
                      onChange={(e) => setCustomDailyKcal(e.target.value)}
                      placeholder="自动"
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs tabular-nums placeholder:text-[var(--cal-ink-muted)]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--cal-border)] pt-3">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--cal-ink)]">
                    <input
                      type="checkbox"
                      checked={adaptiveEnabled}
                      onChange={(e) => setAdaptiveEnabled(e.target.checked)}
                      className="accent-[var(--cal-ink)]"
                    />
                    <span>14 天自适应 TDEE</span>
                  </label>

                  <div className="flex items-center gap-2">
                    {profile && (
                      <button
                        type="button"
                        onClick={() => setEditingProfile(false)}
                        className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs text-[var(--cal-ink-secondary)]"
                      >
                        取消
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={savingProfile}
                      className="rounded-full bg-[var(--cal-ink)] px-4 py-1.5 text-sm font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
                    >
                      {savingProfile ? "保存中…" : "保存计划"}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </section>
        </>
      )}
    </div>
  );
}
