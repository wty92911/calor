import {
  Activity,
  ChevronDown,
  ChevronUp,
  Info,
  SlidersHorizontal,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  formatApiError,
  getProfile,
  getTrends,
  updateProfile,
} from "../api/client";
import type {
  ActivityLevel,
  PlanSummary,
  Sex,
  TrendsResponse,
  UserProfile,
} from "../api/types";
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

export function TrendsPage({
  onProfileUpdated,
  onToast,
  refreshKey,
}: TrendsPageProps) {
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
  const [targetDate, setTargetDate] = useState(() =>
    shiftDateIso(todayLocalIso(), 90),
  );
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
        setCustomDailyKcal(
          prof.custom_daily_kcal !== null ? String(prof.custom_daily_kcal) : "",
        );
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
      const [trendRes, profRes] = await Promise.all([
        getTrends(days),
        getProfile(),
      ]);
      setTrends(trendRes);
      setProfile(profRes.profile);
      setPlan(profRes.plan ?? trendRes.plan);
      syncFormFromProfile(
        profRes.profile,
        trendRes.weight_summary.latest_kg,
      );
      if (!profRes.profile) {
        setEditingProfile(true);
      }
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
    if (!Number.isFinite(sw) || sw < 25 || sw > 300 || !Number.isFinite(tw) || tw < 25 || tw > 300) {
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
      {/* Header & Range Selector */}
      <header className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] px-4 py-3">
        <div>
          <h1 className="text-base font-semibold tracking-tight text-[var(--cal-ink)]">
            趋势量化与减脂计划
          </h1>
          <p className="text-xs text-[var(--cal-ink-secondary)]">
            7 日 EWMA 过滤单日水肿波动 · 14 天动态反推真实代谢
          </p>
        </div>

        <div className="flex items-center rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] p-0.5 text-xs">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setDays(opt)}
              className={`rounded-md px-3 py-1 font-medium tabular-nums transition-colors ${
                days === opt
                  ? "bg-[var(--cal-surface)] text-[var(--cal-ink)]"
                  : "text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
              }`}
            >
              {opt}天
            </button>
          ))}
        </div>
      </header>

      {errorMsg && (
        <div className="rounded-xl border border-[var(--cal-over)]/40 bg-[var(--cal-surface)] p-4 text-xs text-[var(--cal-over)]">
          {errorMsg}
        </div>
      )}

      {loading && !trends ? (
        <div className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-8 text-center text-xs text-[var(--cal-ink-secondary)]">
          正在计算区间统计与平滑趋势…
        </div>
      ) : (
        <>
          {/* Key Weight Telemetry Strip */}
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-3.5">
              <span className="text-[11px] text-[var(--cal-ink-secondary)]">
                最新实测体重
              </span>
              <div className="mt-1 text-xl font-semibold tracking-tight tabular-nums text-[var(--cal-ink)]">
                {ws?.latest_kg !== null && ws?.latest_kg !== undefined
                  ? `${formatWeight(ws.latest_kg)} kg`
                  : "—"}
              </div>
              <span className="mt-0.5 block text-[11px] text-[var(--cal-ink-muted)] tabular-nums">
                {ws?.latest_date ?? "尚未称重"}
              </span>
            </div>

            <div className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-3.5">
              <span className="text-[11px] text-[var(--cal-ink-secondary)]">
                7 日平滑均值 (EWMA)
              </span>
              <div className="mt-1 text-xl font-semibold tracking-tight tabular-nums text-[var(--cal-ink)]">
                {ws?.latest_ewma_kg !== null && ws?.latest_ewma_kg !== undefined
                  ? `${formatWeight(ws.latest_ewma_kg)} kg`
                  : "—"}
              </div>
              <span className="mt-0.5 block text-[11px] text-[var(--cal-ink-muted)]">
                消除水分与盐分波动
              </span>
            </div>

            <div className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-3.5">
              <span className="text-[11px] text-[var(--cal-ink-secondary)]">
                近 7 日平滑变化
              </span>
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
              <span className="mt-0.5 block text-[11px] text-[var(--cal-ink-muted)] tabular-nums">
                {ws?.delta_30d_kg !== null && ws?.delta_30d_kg !== undefined
                  ? `30 日 ${formatSignedDelta(ws.delta_30d_kg, 1)} kg`
                  : "累计满 7 天显示"}
              </span>
            </div>

            <div className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-3.5">
              <span className="text-[11px] text-[var(--cal-ink-secondary)]">
                周均变化速率
              </span>
              <div
                className={`mt-1 text-xl font-semibold tracking-tight tabular-nums ${
                  ws?.slope_kg_per_week === null || ws?.slope_kg_per_week === undefined
                    ? "text-[var(--cal-ink)]"
                    : ws.slope_kg_per_week <= 0
                      ? "text-[var(--cal-ok)]"
                      : "text-[var(--cal-over)]"
                }`}
              >
                {ws?.slope_kg_per_week !== null &&
                ws?.slope_kg_per_week !== undefined
                  ? `${formatSignedDelta(ws.slope_kg_per_week, 2)} kg/周`
                  : "—"}
              </div>
              <span className="mt-0.5 block text-[11px] text-[var(--cal-ink-muted)]">
                线性回归斜率
              </span>
            </div>
          </section>

          {/* Charts Grid: Desktop 2-column or stacked cleanly */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold tracking-tight">
                  体重实测与 7 日平滑趋势
                </h2>
                <span className="text-xs text-[var(--cal-ink-muted)] tabular-nums">
                  {trends?.weight_series.length ?? 0} 个采样点
                </span>
              </div>
              <WeightTrendChart
                series={trends?.weight_series ?? []}
                targetWeightKg={
                  profile?.target_weight_kg ?? plan?.target_weight_kg ?? null
                }
              />
            </section>

            <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold tracking-tight">
                  每日热量摄入与目标预算
                </h2>
                {calorieStats && calorieStats.loggedDays > 0 && (
                  <span className="text-xs text-[var(--cal-ink-secondary)] tabular-nums">
                    均摄入 {formatKcal(calorieStats.avgIntake)} · 达标{" "}
                    {calorieStats.onTrackDays}/{calorieStats.loggedDays} 天
                  </span>
                )}
              </div>
              <CalorieBalanceChart series={trends?.calorie_series ?? []} />
            </section>
          </div>

          {/* Weight-loss Plan & 14-day Adaptive TDEE Card */}
          <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cal-border)] pb-3.5">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[var(--cal-ink-secondary)]" />
                <div>
                  <h2 className="text-sm font-semibold tracking-tight">
                    减脂计划与 14 天自适应 TDEE
                  </h2>
                  <p className="text-xs text-[var(--cal-ink-secondary)]">
                    基于 Mifflin-St Jeor 公式起步，连续记录后按真实摄入与体重斜率动态修正
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setEditingProfile((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-3 py-1.5 text-xs font-medium text-[var(--cal-ink)] hover:opacity-90"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>{editingProfile ? "收起档案表单" : "编辑计划参数"}</span>
                {editingProfile ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            {plan ? (
              <div className="mt-4 space-y-4">
                {/* Core Plan Metrics */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  <div className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/40 p-3">
                    <span className="text-[11px] text-[var(--cal-ink-secondary)]">
                      基础代谢 BMR
                    </span>
                    <div className="mt-1 text-base font-semibold tabular-nums text-[var(--cal-ink)]">
                      {formatKcal(plan.bmr_kcal)}
                      <span className="ml-1 text-[11px] font-normal text-[var(--cal-ink-muted)]">
                        kcal
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/40 p-3">
                    <span className="text-[11px] text-[var(--cal-ink-secondary)]">
                      公式 TDEE
                    </span>
                    <div className="mt-1 text-base font-semibold tabular-nums text-[var(--cal-ink)]">
                      {formatKcal(plan.formula_tdee_kcal)}
                      <span className="ml-1 text-[11px] font-normal text-[var(--cal-ink-muted)]">
                        kcal
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/40 p-3">
                    <span className="text-[11px] text-[var(--cal-ink-secondary)]">
                      自适应 TDEE
                    </span>
                    <div className="mt-1 text-base font-semibold tabular-nums text-[var(--cal-ok)]">
                      {plan.adaptive_tdee_kcal !== null
                        ? `${formatKcal(plan.adaptive_tdee_kcal)}`
                        : "收集中"}
                      {plan.adaptive_tdee_kcal !== null && (
                        <span className="ml-1 text-[11px] font-normal text-[var(--cal-ink-muted)]">
                          kcal
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="rounded-lg border border-[var(--cal-ink-secondary)]/40 bg-[var(--cal-surface-muted)]/70 p-3">
                    <span className="text-[11px] text-[var(--cal-ink-secondary)]">
                      每日推荐预算
                    </span>
                    <div className="mt-1 text-base font-semibold tabular-nums text-[var(--cal-ink)]">
                      {formatKcal(plan.recommended_daily_kcal)}
                      <span className="ml-1 text-[11px] font-normal text-[var(--cal-ink-muted)]">
                        kcal
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/40 p-3">
                    <span className="text-[11px] text-[var(--cal-ink-secondary)]">
                      日均热量缺口
                    </span>
                    <div className="mt-1 text-base font-semibold tabular-nums text-[var(--cal-ink)]">
                      {formatKcal(plan.daily_deficit_kcal)}
                      <span className="ml-1 text-[11px] font-normal text-[var(--cal-ink-muted)]">
                        kcal
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/40 p-3">
                    <span className="text-[11px] text-[var(--cal-ink-secondary)]">
                      预计达成日期
                    </span>
                    <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--cal-ink)]">
                      {plan.estimated_goal_date ?? "—"}
                    </div>
                    <span className="block text-[10px] text-[var(--cal-ink-muted)] tabular-nums">
                      剩余 {formatWeight(Math.abs(plan.remaining_kg))} kg ·{" "}
                      {plan.planned_weekly_rate_kg.toFixed(2)} kg/周
                    </span>
                  </div>
                </div>

                {/* Adaptive TDEE Engine Telemetry */}
                {plan.adaptive_status.state === "collecting" && (
                  <div className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[var(--cal-ink)]">
                        14 天自适应代谢数据收集中
                      </span>
                      <span className="text-[11px] text-[var(--cal-ink-secondary)] tabular-nums">
                        还差{" "}
                        {Math.max(
                          0,
                          plan.adaptive_status.required_span_days -
                            plan.adaptive_status.span_days,
                        )}{" "}
                        天跨度启用
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--cal-ink-secondary)]">
                      {plan.adaptive_status.message}
                    </p>

                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      {[
                        {
                          label: "观测跨度",
                          current: plan.adaptive_status.span_days,
                          required: plan.adaptive_status.required_span_days,
                          unit: "天",
                        },
                        {
                          label: "称重样本",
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
                          Math.round(
                            (metric.current / Math.max(1, metric.required)) * 100,
                          ),
                        );
                        return (
                          <div key={metric.label} className="space-y-1">
                            <div className="flex justify-between text-[11px] tabular-nums">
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
                  <div className="rounded-lg border border-[var(--cal-ok)]/40 bg-[var(--cal-canvas)] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[var(--cal-ok)]">
                        自适应 TDEE 已激活（近 {plan.adaptive_status.sample_days} 天观测）
                      </span>
                      <span className="tabular-nums text-[var(--cal-ink-secondary)]">
                        较公式{" "}
                        {formatSignedDelta(
                          plan.adaptive_status.delta_vs_formula_kcal,
                          0,
                        )}{" "}
                        kcal · 均摄入{" "}
                        {formatKcal(plan.adaptive_status.avg_daily_intake_kcal)} kcal
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--cal-ink-secondary)]">
                      {plan.adaptive_status.message}
                    </p>
                  </div>
                )}

                {plan.adaptive_status.state === "disabled" && (
                  <div className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3.5 py-2.5 text-xs text-[var(--cal-ink-secondary)]">
                    自适应 TDEE 已关闭，当前严格使用公式 TDEE（
                    <span className="tabular-nums font-medium text-[var(--cal-ink)]">
                      {formatKcal(plan.effective_tdee_kcal)} kcal
                    </span>
                    ）。
                  </div>
                )}

                {/* Calm Safety Notices */}
                {(plan.safety_floor_applied || plan.aggressive_rate_warning) && (
                  <div className="space-y-2">
                    {plan.safety_floor_applied && (
                      <div className="flex items-start gap-2 rounded-lg border border-[var(--cal-warn)]/40 bg-[var(--cal-surface-muted)]/50 px-3.5 py-2.5 text-xs text-[var(--cal-warn)]">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          已触发安全下限保护：为避免代谢损伤与肌肉流失，每日推荐摄入已锁定在不低于安全底线，目标达成日期将顺延至{" "}
                          <strong className="tabular-nums">
                            {plan.estimated_goal_date ?? "稳健节奏"}
                          </strong>
                          。
                        </span>
                      </div>
                    )}
                    {plan.aggressive_rate_warning && (
                      <div className="flex items-start gap-2 rounded-lg border border-[var(--cal-over)]/40 bg-[var(--cal-surface-muted)]/50 px-3.5 py-2.5 text-xs text-[var(--cal-over)]">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          当前设定周期偏紧（计划周降幅约{" "}
                          <strong className="tabular-nums">
                            {plan.planned_weekly_rate_kg.toFixed(2)} kg/周
                          </strong>
                          ），建议适当拉长目标日期至每周 0.4–0.7 kg 更易长期坚持。
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-3 text-xs text-[var(--cal-ink-secondary)]">
                尚未配置个人减脂档案，填写下方参数后立即生成个性化热量预算与目标日期预测。
              </p>
            )}

            {/* Inline Editable Profile Form */}
            {editingProfile && (
              <form
                onSubmit={(e) => void handleSaveProfile(e)}
                className="mt-4 space-y-4 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] p-4"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      生理性别（用于 BMR 公式）
                    </label>
                    <div className="grid grid-cols-2 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setSex("male")}
                        className={`rounded-md py-1.5 font-medium ${
                          sex === "male"
                            ? "bg-[var(--cal-ink)] text-[var(--cal-surface)]"
                            : "text-[var(--cal-ink-secondary)]"
                        }`}
                      >
                        男
                      </button>
                      <button
                        type="button"
                        onClick={() => setSex("female")}
                        className={`rounded-md py-1.5 font-medium ${
                          sex === "female"
                            ? "bg-[var(--cal-ink)] text-[var(--cal-surface)]"
                            : "text-[var(--cal-ink-secondary)]"
                        }`}
                      >
                        女
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      出生年份
                    </label>
                    <input
                      type="number"
                      min={1920}
                      max={2016}
                      value={birthYear}
                      onChange={(e) => setBirthYear(e.target.value)}
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      身高 (cm)
                    </label>
                    <input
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
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      日常基础活动系数
                    </label>
                    <select
                      value={activityLevel}
                      onChange={(e) =>
                        setActivityLevel(e.target.value as ActivityLevel)
                      }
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
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      起始体重 (kg)
                    </label>
                    <input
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
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      目标体重 (kg)
                    </label>
                    <input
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
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      目标达成日期
                    </label>
                    <input
                      type="date"
                      value={targetDate}
                      onChange={(e) => setTargetDate(e.target.value)}
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      手动锁定预算 (kcal, 留空自动)
                    </label>
                    <input
                      type="number"
                      min={800}
                      max={6000}
                      value={customDailyKcal}
                      onChange={(e) => setCustomDailyKcal(e.target.value)}
                      placeholder="留空按 TDEE 自动计算"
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
                    <span>启用 14 天自适应 TDEE 动态修正</span>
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
                      className="rounded-lg bg-[var(--cal-ink)] px-4 py-1.5 text-xs font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
                    >
                      {savingProfile ? "保存计算中…" : "保存并重新计算计划"}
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
