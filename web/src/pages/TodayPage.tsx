import {
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Dumbbell,
  Plus,
  Scale,
  Trash2,
  Utensils,
  X,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import {
  cheerFamilyMember,
  deleteExercise,
  deleteMeal,
  formatApiError,
  getFamilyToday,
  getTodayDashboard,
  photoUrl,
  upsertWeight,
} from "../api/client";
import type {
  FamilyMemberToday,
  MealLog,
  MealType,
  TodayDashboardResponse,
} from "../api/types";
import { CalorieRing } from "../components/CalorieRing";
import { FamilyStrip } from "../components/FamilyStrip";
import {
  EXERCISE_SOURCE_LABELS,
  formatDateWithWeekday,
  formatGrams,
  formatKcal,
  formatWeight,
  MEAL_TYPE_LABELS,
  MEAL_TYPE_ORDER,
  shiftDateIso,
  todayLocalIso,
} from "../utils/format";

export type FoodLogMode = "ai" | "templates" | "library";

interface TodayPageProps {
  selectedDate: string;
  onChangeDate: (date: string) => void;
  onOpenFoodLog: (mode: FoodLogMode, mealType?: MealType) => void;
  onOpenActivity: () => void;
  onOpenTrends: () => void;
  onToast: (message: string, tone?: "default" | "error") => void;
  refreshKey: number;
}

export function TodayPage({
  selectedDate,
  onChangeDate,
  onOpenFoodLog,
  onOpenActivity,
  onOpenTrends,
  onToast,
  refreshKey,
}: TodayPageProps) {
  const [dashboard, setDashboard] = useState<TodayDashboardResponse | null>(null);
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberToday[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Quick inline weight entry state
  const [editingWeight, setEditingWeight] = useState(false);
  const [weightInput, setWeightInput] = useState("");
  const [savingWeight, setSavingWeight] = useState(false);

  // Meal card expansion & delete confirmation
  const [collapsedMeals, setCollapsedMeals] = useState<Record<string, boolean>>({});
  const [confirmDeleteMealId, setConfirmDeleteMealId] = useState<string | null>(null);
  const [confirmDeleteExId, setConfirmDeleteExId] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const todayIso = todayLocalIso();
  const isToday = selectedDate === todayIso;

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [dashRes, famRes] = await Promise.all([
        getTodayDashboard(selectedDate),
        getFamilyToday(selectedDate).catch(() => ({
          date: selectedDate,
          members: [] as FamilyMemberToday[],
        })),
      ]);
      setDashboard(dashRes);
      setFamilyMembers(famRes.members);
      if (dashRes.today_weight) {
        setWeightInput(dashRes.today_weight.weight_kg.toFixed(1));
        setEditingWeight(false);
      } else if (dashRes.latest_weight_kg !== null) {
        setWeightInput(dashRes.latest_weight_kg.toFixed(1));
      } else {
        setWeightInput("");
      }
    } catch (err) {
      setErrorMsg(formatApiError(err, "加载今日数据失败"));
    } finally {
      setLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  async function handleQuickWeightSave(e: FormEvent) {
    e.preventDefault();
    const parsed = Number.parseFloat(weightInput);
    if (!Number.isFinite(parsed) || parsed < 25 || parsed > 300) {
      onToast("请输入 25–300 kg 之间的有效体重", "error");
      return;
    }
    setSavingWeight(true);
    try {
      await upsertWeight({
        date: selectedDate,
        weight_kg: parsed,
      });
      onToast(`已记录体重 ${parsed.toFixed(1)} kg`);
      setEditingWeight(false);
      await loadData();
    } catch (err) {
      onToast(formatApiError(err, "保存体重失败"), "error");
    } finally {
      setSavingWeight(false);
    }
  }

  async function handleCheer(toUserId: string) {
    try {
      await cheerFamilyMember({
        to_user_id: toUserId,
        date: selectedDate,
      });
      onToast("已向伴侣发送今日加油");
      const fam = await getFamilyToday(selectedDate);
      setFamilyMembers(fam.members);
    } catch (err) {
      onToast(formatApiError(err, "加油发送失败"), "error");
    }
  }

  async function handleDeleteMeal(id: string) {
    try {
      await deleteMeal(id);
      setConfirmDeleteMealId(null);
      onToast("已删除该餐记录");
      await loadData();
    } catch (err) {
      onToast(formatApiError(err, "删除失败"), "error");
    }
  }

  async function handleDeleteExercise(id: string) {
    try {
      await deleteExercise(id);
      setConfirmDeleteExId(null);
      onToast("已删除运动记录");
      await loadData();
    } catch (err) {
      onToast(formatApiError(err, "删除运动记录失败"), "error");
    }
  }

  const mealsByType: Record<MealType, MealLog[]> = {
    breakfast: [],
    lunch: [],
    dinner: [],
    snack: [],
  };
  if (dashboard) {
    for (const meal of dashboard.meals) {
      mealsByType[meal.meal_type]?.push(meal);
    }
  }

  return (
    <div className="space-y-4">
      {/* Top Date Switcher */}
      <header className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => onChangeDate(shiftDateIso(selectedDate, -1))}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[var(--cal-ink-secondary)] hover:bg-[var(--cal-surface-muted)] hover:text-[var(--cal-ink)]"
        >
          <ChevronLeft className="h-4 w-4" />
          <span>前一天</span>
        </button>

        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold tracking-tight tabular-nums text-[var(--cal-ink)]">
            {formatDateWithWeekday(selectedDate, todayIso)}
          </span>
          {!isToday && (
            <button
              type="button"
              onClick={() => onChangeDate(todayIso)}
              className="rounded border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
            >
              回今天
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => onChangeDate(shiftDateIso(selectedDate, 1))}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[var(--cal-ink-secondary)] hover:bg-[var(--cal-surface-muted)] hover:text-[var(--cal-ink)]"
        >
          <span>后一天</span>
          <ChevronRight className="h-4 w-4" />
        </button>
      </header>

      {errorMsg && (
        <div className="rounded-xl border border-[var(--cal-over)]/40 bg-[var(--cal-surface)] p-4 text-xs text-[var(--cal-over)]">
          {errorMsg}
        </div>
      )}

      {loading && !dashboard ? (
        <div className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-8 text-center text-xs text-[var(--cal-ink-secondary)]">
          正在加载今日数据…
        </div>
      ) : dashboard ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left Column: Gauge, Quick Weight, Quick Actions, Family, Exercises */}
          <div className="space-y-4 lg:col-span-5">
            <CalorieRing
              targetKcal={dashboard.target_kcal}
              consumed={dashboard.consumed}
              exerciseKcal={dashboard.exercise_kcal}
              netKcal={dashboard.net_kcal}
              remainingKcal={dashboard.remaining_kcal}
              streakDays={dashboard.streak_days}
            />

            {!dashboard.plan && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] px-4 py-3 text-xs">
                <span className="text-[var(--cal-ink-secondary)]">
                  完善身高与目标体重可启用个性化热量缺口与 TDEE 反推
                </span>
                <button
                  type="button"
                  onClick={onOpenTrends}
                  className="shrink-0 rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-2.5 py-1 font-medium text-[var(--cal-ink)] hover:opacity-90"
                >
                  去设置
                </button>
              </div>
            )}

            {/* Quick Action Bar */}
            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => onOpenFoodLog("ai")}
                className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--cal-border)] bg-[var(--cal-ink)] px-3 py-3 text-xs font-medium text-[var(--cal-surface)] transition-opacity hover:opacity-90"
              >
                <Camera className="h-4 w-4" />
                <span>拍照记一餐</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenFoodLog("templates")}
                className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-3 text-xs font-medium text-[var(--cal-ink)] hover:bg-[var(--cal-surface-muted)]"
              >
                <Utensils className="h-4 w-4 text-[var(--cal-ink-secondary)]" />
                <span>常吃与套餐</span>
              </button>

              <button
                type="button"
                onClick={onOpenActivity}
                className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-3 text-xs font-medium text-[var(--cal-ink)] hover:bg-[var(--cal-surface-muted)]"
              >
                <Dumbbell className="h-4 w-4 text-[var(--cal-exercise)]" />
                <span>记运动</span>
              </button>
            </div>

            {/* Inline 1-tap Quick Weight Pill */}
            <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] px-4 py-3">
              {dashboard.today_weight && !editingWeight ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Scale className="h-4 w-4 text-[var(--cal-ok)]" />
                    <div className="text-xs">
                      <span className="text-[var(--cal-ink-secondary)]">当日体重</span>
                      <span className="ml-2 text-base font-semibold tabular-nums text-[var(--cal-ink)]">
                        {formatWeight(dashboard.today_weight.weight_kg)} kg
                      </span>
                      {dashboard.today_weight.body_fat_pct !== null && (
                        <span className="ml-2 text-[var(--cal-ink-muted)] tabular-nums">
                          体脂 {dashboard.today_weight.body_fat_pct.toFixed(1)}%
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setWeightInput(dashboard.today_weight!.weight_kg.toFixed(1));
                      setEditingWeight(true);
                    }}
                    className="rounded-md border border-[var(--cal-border)] px-2.5 py-1 text-xs text-[var(--cal-ink-secondary)] hover:bg-[var(--cal-surface-muted)] hover:text-[var(--cal-ink)]"
                  >
                    修改
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={(e) => void handleQuickWeightSave(e)}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 text-xs">
                    <Scale className="h-4 w-4 text-[var(--cal-ink-muted)]" />
                    <span className="font-medium text-[var(--cal-ink)]">
                      {dashboard.today_weight ? "修改当日体重" : "晨起空腹体重"}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.1"
                      min="25"
                      max="300"
                      value={weightInput}
                      onChange={(e) => setWeightInput(e.target.value)}
                      placeholder={
                        dashboard.latest_weight_kg !== null
                          ? `上次 ${dashboard.latest_weight_kg.toFixed(1)}`
                          : "kg"
                      }
                      className="w-24 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-2.5 py-1.5 text-right text-sm font-medium tabular-nums text-[var(--cal-ink)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                    />
                    <span className="text-xs text-[var(--cal-ink-muted)]">kg</span>
                    <button
                      type="submit"
                      disabled={savingWeight}
                      className="rounded-lg bg-[var(--cal-ink)] px-3 py-1.5 text-xs font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
                    >
                      {savingWeight ? "保存…" : "记录"}
                    </button>
                    {editingWeight && (
                      <button
                        type="button"
                        onClick={() => setEditingWeight(false)}
                        className="rounded-lg border border-[var(--cal-border)] px-2 py-1.5 text-xs text-[var(--cal-ink-secondary)]"
                      >
                        取消
                      </button>
                    )}
                  </div>
                </form>
              )}
            </section>

            {/* Household Accountability Strip */}
            <FamilyStrip members={familyMembers} onCheer={handleCheer} />

            {/* Today's Exercise List */}
            <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Dumbbell className="h-4 w-4 text-[var(--cal-exercise)]" />
                  <h2 className="text-sm font-semibold tracking-tight">运动消耗</h2>
                  {dashboard.exercise_kcal > 0 && (
                    <span className="text-xs font-medium text-[var(--cal-exercise)] tabular-nums">
                      +{formatKcal(dashboard.exercise_kcal)} kcal
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onOpenActivity}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--cal-border)] px-2 py-1 text-xs text-[var(--cal-ink-secondary)] hover:bg-[var(--cal-surface-muted)] hover:text-[var(--cal-ink)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>添加</span>
                </button>
              </div>

              {dashboard.exercises.length === 0 ? (
                <p className="mt-3 text-xs text-[var(--cal-ink-muted)]">
                  当日暂无运动记录
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-[var(--cal-border)]">
                  {dashboard.exercises.map((ex) => (
                    <li
                      key={ex.id}
                      className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-medium text-[var(--cal-ink)]">
                            {ex.name}
                          </span>
                          <span className="rounded bg-[var(--cal-surface-muted)] px-1.5 py-0.5 text-[10px] text-[var(--cal-ink-secondary)]">
                            {EXERCISE_SOURCE_LABELS[ex.source]}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--cal-ink-muted)] tabular-nums">
                          {ex.duration_min} 分钟
                          {ex.note ? ` · ${ex.note}` : ""}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[var(--cal-exercise)] tabular-nums">
                          +{formatKcal(ex.kcal)} kcal
                        </span>

                        {confirmDeleteExId === ex.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteExercise(ex.id)}
                              className="rounded bg-[var(--cal-over)] px-2 py-0.5 text-[11px] text-white"
                            >
                              确认
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteExId(null)}
                              className="rounded border border-[var(--cal-border)] px-1.5 py-0.5 text-[11px] text-[var(--cal-ink-secondary)]"
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteExId(ex.id)}
                            className="rounded p-1 text-[var(--cal-ink-muted)] hover:bg-[var(--cal-surface-muted)] hover:text-[var(--cal-over)]"
                            aria-label="删除运动记录"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Right Column: Today's Meal Timeline grouped by MealType */}
          <div className="space-y-3 lg:col-span-7">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="text-sm font-semibold tracking-tight text-[var(--cal-ink)]">
                当日饮食时间线
              </h2>
              <span className="text-xs text-[var(--cal-ink-secondary)] tabular-nums">
                共 {dashboard.meals.length} 笔 · {formatKcal(dashboard.consumed.kcal)} kcal
              </span>
            </div>

            {MEAL_TYPE_ORDER.map((mealType) => {
              const slotMeals = mealsByType[mealType];
              const slotKcal = slotMeals.reduce(
                (acc, m) => acc + m.total_nutrition.kcal,
                0,
              );

              return (
                <section
                  key={mealType}
                  className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-medium text-[var(--cal-ink)]">
                        {MEAL_TYPE_LABELS[mealType]}
                      </h3>
                      {slotMeals.length > 0 && (
                        <span className="text-xs text-[var(--cal-ink-secondary)] tabular-nums">
                          {formatKcal(slotKcal)} kcal
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenFoodLog("ai", mealType)}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--cal-border)] px-2 py-1 text-xs text-[var(--cal-ink-secondary)] hover:bg-[var(--cal-surface-muted)] hover:text-[var(--cal-ink)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>记{MEAL_TYPE_LABELS[mealType]}</span>
                    </button>
                  </div>

                  {slotMeals.length === 0 ? (
                    <p className="mt-2 text-xs text-[var(--cal-ink-muted)]">
                      未记录
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2.5">
                      {slotMeals.map((meal) => {
                        const isCollapsed = Boolean(collapsedMeals[meal.id]);
                        const imgSrc = meal.photo_path
                          ? photoUrl(meal.photo_path)
                          : null;

                        return (
                          <div
                            key={meal.id}
                            className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/35 p-3"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex min-w-0 items-start gap-3">
                                {imgSrc && (
                                  <button
                                    type="button"
                                    onClick={() => setLightboxUrl(imgSrc)}
                                    className="shrink-0 overflow-hidden rounded-md border border-[var(--cal-border)]"
                                  >
                                    <img
                                      src={imgSrc}
                                      alt="餐食缩略图"
                                      loading="lazy"
                                      className="h-12 w-12 object-cover"
                                    />
                                  </button>
                                )}

                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-baseline gap-2">
                                    <span className="text-sm font-semibold tabular-nums text-[var(--cal-ink)]">
                                      {formatKcal(meal.total_nutrition.kcal)} kcal
                                    </span>
                                    <span className="text-[11px] text-[var(--cal-ink-secondary)] tabular-nums">
                                      蛋白 {formatGrams(meal.total_nutrition.protein_g)}g · 碳水{" "}
                                      {formatGrams(meal.total_nutrition.carbs_g)}g · 脂肪{" "}
                                      {formatGrams(meal.total_nutrition.fat_g)}g
                                    </span>
                                  </div>
                                  <p className="mt-0.5 truncate text-xs text-[var(--cal-ink-secondary)]">
                                    {meal.items.map((it) => it.name).join("、")}
                                    {meal.note ? ` · ${meal.note}` : ""}
                                  </p>
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCollapsedMeals((prev) => ({
                                      ...prev,
                                      [meal.id]: !isCollapsed,
                                    }))
                                  }
                                  className="rounded p-1 text-[var(--cal-ink-muted)] hover:bg-[var(--cal-surface)] hover:text-[var(--cal-ink)]"
                                  aria-label={isCollapsed ? "展开菜品明细" : "收起菜品明细"}
                                >
                                  {isCollapsed ? (
                                    <ChevronDown className="h-4 w-4" />
                                  ) : (
                                    <ChevronUp className="h-4 w-4" />
                                  )}
                                </button>

                                {confirmDeleteMealId === meal.id ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteMeal(meal.id)}
                                      className="rounded bg-[var(--cal-over)] px-2 py-0.5 text-[11px] text-white"
                                    >
                                      确认
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteMealId(null)}
                                      className="rounded border border-[var(--cal-border)] bg-[var(--cal-surface)] px-1.5 py-0.5 text-[11px] text-[var(--cal-ink-secondary)]"
                                    >
                                      取消
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteMealId(meal.id)}
                                    className="rounded p-1 text-[var(--cal-ink-muted)] hover:bg-[var(--cal-surface)] hover:text-[var(--cal-over)]"
                                    aria-label="删除该餐"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {!isCollapsed && meal.items.length > 0 && (
                              <ul className="mt-2.5 divide-y divide-[var(--cal-border)] border-t border-[var(--cal-border)] pt-2 text-xs">
                                {meal.items.map((item, idx) => (
                                  <li
                                    key={`${meal.id}-${idx}`}
                                    className="flex items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0"
                                  >
                                    <div className="min-w-0">
                                      <span className="text-[var(--cal-ink)]">
                                        {item.name}
                                      </span>
                                      <span className="ml-2 text-[var(--cal-ink-muted)] tabular-nums">
                                        {formatGrams(item.grams)}g
                                      </span>
                                    </div>
                                    <div className="shrink-0 text-[11px] text-[var(--cal-ink-secondary)] tabular-nums">
                                      <span className="font-medium text-[var(--cal-ink)]">
                                        {formatKcal(item.nutrition.kcal)} kcal
                                      </span>
                                      <span className="ml-1.5 text-[var(--cal-ink-muted)]">
                                        P{formatGrams(item.nutrition.protein_g)} C
                                        {formatGrams(item.nutrition.carbs_g)} F
                                        {formatGrams(item.nutrition.fat_g)}
                                      </span>
                                    </div>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Minimal Photo Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <div
            className="relative max-h-[85vh] max-w-xl overflow-hidden rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxUrl(null)}
              className="absolute top-2.5 right-2.5 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
              aria-label="关闭图片预览"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={lightboxUrl}
              alt="饮食原图预览"
              className="max-h-[82vh] w-auto object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
