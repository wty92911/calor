import { ChevronDown, ChevronUp, Dumbbell, Plus, Scale, Trash2, X } from "lucide-react";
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
import type { FamilyMemberToday, MealLog, MealType, TodayDashboardResponse } from "../api/types";
import { CalorieRing } from "../components/CalorieRing";
import { FamilyStrip } from "../components/FamilyStrip";
import {
  EXERCISE_SOURCE_LABELS,
  formatGrams,
  formatKcal,
  formatWeight,
  MEAL_TYPE_LABELS,
  MEAL_TYPE_ORDER,
} from "../utils/format";

interface TodayPageProps {
  selectedDate: string;
  onOpenFoodLog: (mealType: MealType) => void;
  onOpenActivity: () => void;
  onToast: (message: string, tone?: "default" | "error") => void;
  refreshKey: number;
}

export function TodayPage({
  selectedDate,
  onOpenFoodLog,
  onOpenActivity,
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
        body_fat_pct: dashboard?.today_weight?.body_fat_pct ?? undefined,
        note: dashboard?.today_weight?.note ?? undefined,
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
      onToast("已加油");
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
      {errorMsg && (
        <div className="rounded-xl border border-[var(--cal-over)]/40 bg-[var(--cal-surface)] p-4 text-xs text-[var(--cal-over)]">
          {errorMsg}
        </div>
      )}

      {loading && !dashboard ? (
        <div className="surface p-8 text-center text-xs text-[var(--cal-ink-secondary)]">
          正在加载今日数据…
        </div>
      ) : dashboard ? (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
          {/* Summary */}
          <div className="space-y-4 lg:col-span-5">
            <CalorieRing
              targetKcal={dashboard.target_kcal}
              consumed={dashboard.consumed}
              exerciseKcal={dashboard.exercise_kcal}
              netKcal={dashboard.net_kcal}
              remainingKcal={dashboard.remaining_kcal}
              streakDays={dashboard.streak_days}
            />

            {/* Inline 1-tap Quick Weight Pill */}
            <section className="surface px-4 py-3">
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
                      {dashboard.today_weight ? "体重" : "体重"}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.1"
                      min="25"
                      max="300"
                      aria-label="体重 (kg)"
                      value={weightInput}
                      onChange={(e) => setWeightInput(e.target.value)}
                      placeholder={
                        dashboard.latest_weight_kg !== null
                          ? `上次 ${dashboard.latest_weight_kg.toFixed(1)}`
                          : "kg"
                      }
                      className="w-20 rounded-xl bg-[var(--cal-surface-muted)] px-2.5 py-1.5 text-right text-sm font-medium tabular-nums text-[var(--cal-ink)]"
                    />
                    <span className="text-xs text-[var(--cal-ink-muted)]">kg</span>
                    <button
                      type="submit"
                      disabled={savingWeight}
                      className="rounded-full bg-[var(--cal-ink)] px-3 py-1.5 text-sm font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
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
          </div>
          <div className="order-last space-y-4 lg:order-none lg:col-span-5 lg:col-start-1 lg:row-start-2">
            <FamilyStrip members={familyMembers} onCheer={handleCheer} />

            {/* Today's Exercise List */}
            <section className="surface p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Dumbbell className="h-4 w-4 text-[var(--cal-exercise)]" />
                  <h2 className="text-base font-semibold tracking-tight">运动消耗</h2>
                  {dashboard.exercise_kcal > 0 && (
                    <span className="text-xs font-medium text-[var(--cal-exercise)] tabular-nums">
                      +{formatKcal(dashboard.exercise_kcal)} kcal
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onOpenActivity}
                  aria-label="添加运动"
                  className="icon-button -mr-2"
                >
                  <Plus size={20} />
                </button>
              </div>

              {dashboard.exercises.length > 0 && (
                <ul className="mt-3 divide-y divide-[var(--cal-border)]">
                  {dashboard.exercises.map((ex) => (
                    <li
                      key={ex.id}
                      className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-[var(--cal-ink)]">
                            {ex.name}
                          </span>
                          <span className="rounded bg-[var(--cal-surface-muted)] px-1.5 py-0.5 text-xs text-[var(--cal-ink-secondary)]">
                            {EXERCISE_SOURCE_LABELS[ex.source]}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[var(--cal-ink-muted)] tabular-nums">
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
                              className="rounded bg-[var(--cal-over)] px-2 py-0.5 text-xs text-white"
                            >
                              确认
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteExId(null)}
                              className="rounded border border-[var(--cal-border)] px-1.5 py-0.5 text-xs text-[var(--cal-ink-secondary)]"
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

          <div className="surface divide-y divide-[var(--cal-border)] px-4 lg:col-span-7 lg:col-start-6 lg:row-span-2 lg:row-start-1">
            {MEAL_TYPE_ORDER.map((mealType) => {
              const slotMeals = mealsByType[mealType];
              const slotKcal = slotMeals.reduce((acc, m) => acc + m.total_nutrition.kcal, 0);

              return (
                <section key={mealType} className="py-1.5">
                  <div className="flex items-center justify-between">
                    <h2 className="font-semibold">{MEAL_TYPE_LABELS[mealType]}</h2>
                    <div className="flex items-center gap-1">
                      {slotMeals.length > 0 && (
                        <span className="quiet">{formatKcal(slotKcal)} kcal</span>
                      )}
                      <button
                        type="button"
                        className="icon-button -mr-2"
                        aria-label={`记录${MEAL_TYPE_LABELS[mealType]}`}
                        onClick={() => onOpenFoodLog(mealType)}
                      >
                        <Plus size={20} />
                      </button>
                    </div>
                  </div>
                  {slotMeals.length > 0 && (
                    <div className="divide-y divide-[var(--cal-border)]">
                      {slotMeals.map((meal) => {
                        const isCollapsed = collapsedMeals[meal.id] ?? true;
                        const imgSrc = meal.photo_path ? photoUrl(meal.photo_path) : null;

                        return (
                          <div key={meal.id} className="py-2">
                            <div className="flex items-center gap-3">
                              {imgSrc && (
                                <button
                                  type="button"
                                  className="shrink-0"
                                  onClick={() => setLightboxUrl(imgSrc)}
                                >
                                  <img
                                    src={imgSrc}
                                    alt="餐食照片"
                                    className="size-12 rounded-xl object-cover"
                                  />
                                </button>
                              )}
                              <button
                                type="button"
                                className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                                aria-expanded={!isCollapsed}
                                onClick={() => {
                                  setCollapsedMeals((prev) => ({
                                    ...prev,
                                    [meal.id]: !isCollapsed,
                                  }));
                                  setConfirmDeleteMealId(null);
                                }}
                              >
                                <span className="min-w-0">
                                  <span
                                    className={`block text-sm ${isCollapsed ? "truncate" : "break-all"}`}
                                  >
                                    {meal.items.map((it) => it.name).join("、")}
                                  </span>
                                  {(meal.note || slotMeals.length > 1) && (
                                    <span
                                      className={`block text-xs text-[var(--cal-ink-secondary)] ${isCollapsed ? "truncate" : "break-all"}`}
                                    >
                                      {slotMeals.length > 1 &&
                                        `${formatKcal(meal.total_nutrition.kcal)} kcal `}
                                      {meal.note}
                                    </span>
                                  )}
                                </span>
                                {isCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                              </button>
                            </div>
                            {!isCollapsed && (
                              <div className="flex flex-wrap items-center justify-between text-xs text-[var(--cal-ink-secondary)]">
                                <span>
                                  蛋白 {formatGrams(meal.total_nutrition.protein_g)}g · 碳水{" "}
                                  {formatGrams(meal.total_nutrition.carbs_g)}g · 脂肪{" "}
                                  {formatGrams(meal.total_nutrition.fat_g)}g
                                </span>
                                {confirmDeleteMealId === meal.id ? (
                                  <div className="flex gap-3">
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteMealId(null)}
                                    >
                                      取消
                                    </button>
                                    <button
                                      type="button"
                                      className="text-[var(--cal-over)]"
                                      onClick={() => void handleDeleteMeal(meal.id)}
                                    >
                                      确认删除
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    className="icon-button"
                                    aria-label="删除该餐"
                                    onClick={() => setConfirmDeleteMealId(meal.id)}
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                )}
                              </div>
                            )}
                            {!isCollapsed && meal.items.length > 0 && (
                              <ul className="mt-2.5 divide-y divide-[var(--cal-border)] border-t border-[var(--cal-border)] pt-2 text-xs">
                                {meal.items.map((item, idx) => (
                                  <li
                                    key={`${meal.id}-${idx}`}
                                    className="flex items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0"
                                  >
                                    <div className="min-w-0">
                                      <span className="text-[var(--cal-ink)]">{item.name}</span>
                                      <span className="ml-2 text-[var(--cal-ink-muted)] tabular-nums">
                                        {formatGrams(item.grams)}g
                                      </span>
                                    </div>
                                    <div className="shrink-0 text-xs text-[var(--cal-ink-secondary)] tabular-nums">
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
            className="relative max-h-[85vh] max-w-xl overflow-hidden surface"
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
