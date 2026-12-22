import { ChevronRight, Plus } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { formatApiError, getProfile, getTrends, listWeights, updateProfile } from "../api/client";
import type {
  ActivityLevel,
  PlanSummary,
  Sex,
  TrendsResponse,
  UserProfile,
  WeightLog,
} from "../api/types";
import { WeightEditor } from "../components/WeightEditor";
import { CalorieBalanceChart, WeightTrendChart } from "../components/Charts";
import {
  ACTIVITY_LEVEL_LABELS,
  formatDateWithWeekday,
  formatKcal,
  formatSignedDelta,
  formatWeight,
  shiftDateIso,
  todayLocalIso,
} from "../utils/format";

interface TrendsPageProps {
  onDataChanged: () => void;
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

export function TrendsPage({ onDataChanged, onToast, refreshKey }: TrendsPageProps) {
  const [days, setDays] = useState<RangeDays>(30);
  const [trends, setTrends] = useState<TrendsResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    setErrorMsg(null);
    getTrends(days)
      .then((data) => {
        if (!ignore) setTrends(data);
      })
      .catch((error) => {
        if (!ignore) setErrorMsg(formatApiError(error, "加载趋势失败"));
      });
    return () => {
      ignore = true;
    };
  }, [days, refreshKey]);

  const calorieStats = useMemo(() => {
    if (!trends) {
      return null;
    }
    const logged = trends.calorie_series.filter((d) => d.intake_kcal > 0);
    if (logged.length === 0) {
      return { loggedDays: 0, avgIntake: 0, onTrackDays: 0 };
    }
    let intakeSum = 0;
    let onTrackDays = 0;
    for (const d of logged) {
      intakeSum += d.intake_kcal;
      const budget = Math.max(1, d.target_kcal + d.exercise_kcal);
      if (d.intake_kcal <= budget * 1.03) {
        onTrackDays += 1;
      }
    }
    return {
      loggedDays: logged.length,
      avgIntake: Math.round(intakeSum / logged.length),
      onTrackDays,
    };
  }, [trends]);

  const summary = trends?.weight_summary;
  const metrics = [
    ["最新体重", summary?.latest_kg == null ? "—" : formatWeight(summary.latest_kg)],
    ["7日均线", summary?.latest_ewma_kg == null ? "—" : formatWeight(summary.latest_ewma_kg)],
    ["7日变化", summary?.delta_7d_kg == null ? "—" : formatSignedDelta(summary.delta_7d_kg, 2)],
    [
      "周变化",
      summary?.slope_kg_per_week == null ? "—" : formatSignedDelta(summary.slope_kg_per_week, 2),
    ],
  ];

  return (
    <div className="space-y-4">
      <div className="segments sm:max-w-sm" role="group" aria-label="时间范围">
        {RANGE_OPTIONS.map((opt) => (
          <button key={opt} type="button" aria-pressed={days === opt} onClick={() => setDays(opt)}>
            {opt}天
          </button>
        ))}
      </div>
      {errorMsg && (
        <p role="alert" className="quiet">
          {errorMsg}
        </p>
      )}
      {trends?.days === days ? (
        <>
          <section className="surface p-4">
            <h2 className="mb-2 font-semibold">体重趋势</h2>
            <WeightTrendChart
              series={trends.weight_series}
              targetWeightKg={trends.plan?.target_weight_kg}
            />
            <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-[var(--cal-border)] pt-3 sm:grid-cols-4">
              {metrics.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-[var(--cal-ink-secondary)]">{label}</dt>
                  <dd className="mt-1 text-lg font-semibold tracking-tight">
                    {value}
                    {value !== "—" && (
                      <span className="ml-1 text-xs font-normal text-[var(--cal-ink-secondary)]">
                        {label === "周变化" ? "kg/周" : "kg"}
                      </span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          <WeightHistory
            key={days}
            days={days}
            onDataChanged={onDataChanged}
            onToast={onToast}
            refreshKey={refreshKey}
          />
          <section className="surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">每日热量</h2>
              {calorieStats && calorieStats.loggedDays > 0 && (
                <span className="text-xs text-[var(--cal-ink-secondary)]">
                  均摄入 {formatKcal(calorieStats.avgIntake)} kcal · 达标 {calorieStats.onTrackDays}
                  /{calorieStats.loggedDays} 天
                </span>
              )}
            </div>
            <CalorieBalanceChart series={trends.calorie_series} />
          </section>
          <PlanCard
            plan={trends.plan}
            latest={trends.weight_summary.latest_kg}
            onToast={onToast}
            onDataChanged={onDataChanged}
          />
        </>
      ) : (
        !errorMsg && <p className="quiet">加载中…</p>
      )}
    </div>
  );
}

function WeightHistory({
  days,
  refreshKey,
  onToast,
  onDataChanged,
}: TrendsPageProps & { days: RangeDays }) {
  const [records, setRecords] = useState<WeightLog[] | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const today = todayLocalIso();
  const adding = editing === "new";

  useEffect(() => {
    let ignore = false;
    setErrorMsg(null);
    listWeights(days)
      .then((items) => {
        if (!ignore) setRecords(items.sort((a, b) => b.date.localeCompare(a.date)));
      })
      .catch((error) => {
        if (!ignore) setErrorMsg(formatApiError(error, "加载体重记录失败"));
      });
    return () => {
      ignore = true;
    };
  }, [days, refreshKey]);

  function onChanged() {
    setEditing(null);
    onDataChanged();
  }

  return (
    <section className="surface px-4">
      <div className="flex min-h-14 items-center justify-between">
        <h2 className="font-semibold">体重记录</h2>
        <button
          className="group-action"
          type="button"
          aria-expanded={adding}
          onClick={() => setEditing(adding ? null : "new")}
        >
          {adding ? (
            "收起"
          ) : (
            <>
              <Plus size={17} />
              记体重
            </>
          )}
        </button>
      </div>
      {adding && (
        <WeightEditor
          date={today}
          record={records?.find((entry) => entry.date === today) ?? null}
          records={records ?? []}
          onChanged={onChanged}
          onToast={onToast}
        />
      )}
      {errorMsg && (
        <p role="alert" className="quiet pb-3">
          {errorMsg}
        </p>
      )}
      {!adding && records?.length === 0 && (
        <p className="pb-4 text-sm text-[var(--cal-ink-secondary)]">近 {days} 天暂无记录</p>
      )}
      <ul>
        {(expanded ? records : records?.slice(0, 3))?.map((entry) => (
          <li key={entry.id} className="border-t border-[var(--cal-border)]">
            <button
              type="button"
              className="flex min-h-12 w-full items-center gap-2 text-sm"
              aria-expanded={editing === entry.id}
              onClick={() => setEditing(editing === entry.id ? null : entry.id)}
            >
              <span className="mr-auto">{formatDateWithWeekday(entry.date)}</span>
              {entry.body_fat_pct != null && (
                <span className="text-xs text-[var(--cal-ink-secondary)]">
                  体脂 {entry.body_fat_pct}%
                </span>
              )}
              <span className="font-medium">{formatWeight(entry.weight_kg)} kg</span>
              <ChevronRight
                size={15}
                className={`text-[var(--cal-ink-muted)] transition-transform ${editing === entry.id ? "rotate-90" : ""}`}
              />
            </button>
            {editing === entry.id && (
              <WeightEditor
                date={entry.date}
                record={entry}
                allowDelete
                onChanged={onChanged}
                onToast={onToast}
              />
            )}
          </li>
        ))}
      </ul>
      {records && records.length > 3 && (
        <button
          type="button"
          aria-expanded={expanded}
          className="min-h-11 w-full border-t border-[var(--cal-border)] text-sm text-[var(--cal-exercise)]"
          onClick={() => {
            setExpanded(!expanded);
            setEditing(null);
          }}
        >
          {expanded ? "收起记录" : `查看全部 ${records.length} 条`}
        </button>
      )}
    </section>
  );
}

type PlanProps = Pick<TrendsPageProps, "onToast" | "onDataChanged"> & {
  plan: PlanSummary | null;
  latest: number | null;
};

function PlanCard({ plan, latest, onDataChanged, onToast }: PlanProps) {
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  async function toggleEditor() {
    if (editing) {
      setEditing(false);
      return;
    }
    setLoading(true);
    try {
      const result = await getProfile();
      setProfile(result.profile);
      setEditing(true);
    } catch (error) {
      onToast(formatApiError(error, "加载计划失败"), "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="surface px-4">
      <div className="flex min-h-14 items-center justify-between gap-2">
        <h2 className={plan ? "font-semibold" : "text-sm text-[var(--cal-ink-secondary)]"}>
          {plan ? "减脂计划" : "尚未设定减脂目标"}
        </h2>
        <button
          type="button"
          className="group-action"
          aria-expanded={editing}
          disabled={loading}
          onClick={() => void toggleEditor()}
        >
          {loading ? "加载中…" : editing ? "收起" : plan ? "调整计划" : "设定计划"}
        </button>
      </div>
      {plan && <PlanMetrics plan={plan} />}
      {editing && (
        <PlanEditor
          profile={profile}
          latest={latest}
          onToast={onToast}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            onDataChanged();
          }}
        />
      )}
    </section>
  );
}

function PlanMetrics({ plan }: { plan: PlanSummary }) {
  const status = plan.adaptive_status;
  const metrics = [
    ["基础代谢 BMR", `${formatKcal(plan.bmr_kcal)} kcal`],
    ["公式 TDEE", `${formatKcal(plan.formula_tdee_kcal)} kcal`],
    [
      "自适应 TDEE",
      plan.adaptive_tdee_kcal != null
        ? `${formatKcal(plan.adaptive_tdee_kcal)} kcal`
        : status.state === "disabled"
          ? "已关闭"
          : "收集中",
    ],
    ["每日推荐", `${formatKcal(plan.recommended_daily_kcal)} kcal`],
    ["目标体重", `${formatWeight(plan.target_weight_kg)} kg`],
    ["预计达成日期", plan.estimated_goal_date ?? "—"],
  ];
  return (
    <div className="space-y-3 border-t border-[var(--cal-border)] py-4">
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
        {metrics.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-[var(--cal-ink-secondary)]">{label}</dt>
            <dd className="mt-1 font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {status.state === "collecting" && (
        <p className="text-xs leading-relaxed text-[var(--cal-ink-secondary)]">
          自适应 TDEE · 记录跨度 {status.span_days}/{status.required_span_days} 天 · 称重{" "}
          {status.weigh_in_days}/{status.required_weigh_ins} 天 · 饮食 {status.intake_days}/
          {status.required_intake_days} 天
        </p>
      )}
      {status.state === "active" && (
        <p className="text-xs text-[var(--cal-ok)]">
          自适应 TDEE 已启用 · 近 {status.sample_days} 天较公式{" "}
          {formatSignedDelta(status.delta_vs_formula_kcal, 0)} kcal
        </p>
      )}
      {plan.safety_floor_applied && (
        <p className="text-sm text-[var(--cal-warn)]">已应用热量下限</p>
      )}
      {plan.aggressive_rate_warning && (
        <p className="text-sm text-[var(--cal-over)]">
          计划每周减少 {plan.planned_weekly_rate_kg.toFixed(2)} kg，建议延长周期。
        </p>
      )}
    </div>
  );
}

function PlanEditor({
  profile,
  latest,
  onToast,
  onSaved,
  onCancel,
}: {
  profile: UserProfile | null;
  latest: number | null;
  onToast: TrendsPageProps["onToast"];
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [sex, setSex] = useState<Sex>(profile?.sex ?? "male");
  const [birthYear, setBirthYear] = useState(String(profile?.birth_year ?? 1995));
  const [heightCm, setHeightCm] = useState(String(profile?.height_cm ?? 175));
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(
    profile?.activity_level ?? "light",
  );
  const [startWeightKg, setStartWeightKg] = useState(
    String(profile?.start_weight_kg ?? latest ?? 75),
  );
  const [targetWeightKg, setTargetWeightKg] = useState(
    String(profile?.target_weight_kg ?? (latest == null ? 68 : Math.max(40, latest - 5))),
  );
  const [targetDate, setTargetDate] = useState(
    () => profile?.target_date ?? shiftDateIso(todayLocalIso(), 90),
  );
  const [customDailyKcal, setCustomDailyKcal] = useState(String(profile?.custom_daily_kcal ?? ""));
  const [adaptiveEnabled, setAdaptiveEnabled] = useState(profile?.adaptive_enabled ?? true);
  const [savingProfile, setSavingProfile] = useState(false);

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
      await updateProfile({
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
      onToast("已保存减脂计划");
      onSaved();
    } catch (err) {
      onToast(formatApiError(err, "保存档案失败"), "error");
    } finally {
      setSavingProfile(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void handleSaveProfile(e)}
      className="mt-4 space-y-4 border-t border-[var(--cal-border)] pt-4"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">生理性别</label>
          <div className="segments" role="group" aria-label="生理性别">
            <button type="button" aria-pressed={sex === "male"} onClick={() => setSex("male")}>
              男
            </button>
            <button type="button" aria-pressed={sex === "female"} onClick={() => setSex("female")}>
              女
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="birthYear" className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
            出生年份
          </label>
          <input
            id="birthYear"
            type="number"
            min={1920}
            max={new Date().getFullYear() - 10}
            value={birthYear}
            onChange={(e) => setBirthYear(e.target.value)}
            className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs tabular-nums"
          />
        </div>

        <div>
          <label htmlFor="heightCm" className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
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
          <button
            type="button"
            onClick={onCancel}
            disabled={savingProfile}
            className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs text-[var(--cal-ink-secondary)]"
          >
            取消
          </button>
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
  );
}
