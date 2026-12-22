import { ChevronDown, ChevronUp, ChevronRight, Plus, Scale, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  cheerFamilyMember,
  deleteExercise,
  deleteMeal,
  formatApiError,
  getFamilyToday,
  getTodayDashboard,
  photoUrl,
} from "../api/client";
import type { FamilyMemberToday, MealLog, MealType, TodayDashboardResponse } from "../api/types";
import { CalorieRing } from "../components/CalorieRing";
import { WeightEditor } from "../components/WeightEditor";
import { FamilyStrip } from "../components/FamilyStrip";
import {
  inferDefaultMealType,
  todayLocalIso,
  formatGrams,
  formatKcal,
  formatWeight,
  MEAL_TYPE_LABELS,
  MEAL_TYPE_ORDER,
} from "../utils/format";

interface TodayPageProps {
  selectedDate: string;
  onOpenFoodLog: (mealType: MealType) => void;
  onOpenExerciseLog: (aiConfigured: boolean) => void;
  onToast: (message: string, tone?: "default" | "error") => void;
  refreshKey: number;
}

export function TodayPage({
  selectedDate,
  onOpenFoodLog,
  onOpenExerciseLog,
  onToast,
  refreshKey,
}: TodayPageProps) {
  const [dashboard, setDashboard] = useState<TodayDashboardResponse | null>(null);
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberToday[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Quick inline weight entry state
  const [editingWeight, setEditingWeight] = useState(false);
  const dayLabel = selectedDate === todayLocalIso() ? "今日" : "当日";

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
    } catch (err) {
      setErrorMsg(formatApiError(err, "加载今日数据失败"));
    } finally {
      setLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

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

            <FamilyStrip members={familyMembers} onCheer={handleCheer} />
            <section className="surface px-4">
              <button
                type="button"
                aria-expanded={editingWeight}
                onClick={() => setEditingWeight((editing) => !editing)}
                className="flex min-h-14 w-full items-center gap-2.5 text-sm"
              >
                <Scale size={17} className="text-[var(--cal-exercise)]" />
                <span className="mr-auto font-medium">
                  {!dashboard.today_weight && "记录"}
                  {dayLabel}体重
                </span>
                {dashboard.today_weight && (
                  <span className="text-base font-semibold">
                    {formatWeight(dashboard.today_weight.weight_kg)} kg
                  </span>
                )}
                <ChevronRight
                  size={16}
                  className={`text-[var(--cal-ink-muted)] transition-transform ${editingWeight ? "rotate-90" : ""}`}
                />
              </button>
              {editingWeight && (
                <WeightEditor
                  date={selectedDate}
                  record={dashboard.today_weight}
                  onToast={onToast}
                  onChanged={() => {
                    setEditingWeight(false);
                    void loadData();
                  }}
                />
              )}
            </section>
          </div>

          <div className="min-w-0 space-y-4 lg:col-span-7">
            <section className="surface divide-y divide-[var(--cal-border)] px-4">
              <div className="flex min-h-14 items-center justify-between">
                <h2 className="font-semibold">{dayLabel}饮食</h2>
                <button
                  type="button"
                  onClick={() => onOpenFoodLog(inferDefaultMealType())}
                  className="group-action"
                >
                  <Plus size={17} />
                  记饮食
                </button>
              </div>
              {MEAL_TYPE_ORDER.map((mealType) => {
                const slotMeals = mealsByType[mealType];
                const slotKcal = slotMeals.reduce((acc, m) => acc + m.total_nutrition.kcal, 0);

                return (
                  <section key={mealType} className="py-1.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-medium">{MEAL_TYPE_LABELS[mealType]}</h3>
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
                                  {isCollapsed ? (
                                    <ChevronDown size={16} />
                                  ) : (
                                    <ChevronUp size={16} />
                                  )}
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
            </section>

            <section className="surface px-4">
              <div className="flex min-h-14 items-center justify-between">
                <h2 className="font-semibold">{dayLabel}运动</h2>
                <button
                  type="button"
                  className="group-action"
                  onClick={() => onOpenExerciseLog(dashboard.ai_configured)}
                >
                  <Plus size={17} />
                  记运动
                </button>
              </div>
              {dashboard.exercises.length > 0 && (
                <ul>
                  {dashboard.exercises.map((ex) => (
                    <li
                      key={ex.id}
                      className="flex min-h-14 items-center gap-2 border-t border-[var(--cal-border)] py-2"
                    >
                      <div className="mr-auto min-w-0">
                        <p className="truncate text-sm font-medium">{ex.name}</p>
                        <p className="mt-0.5 text-xs text-[var(--cal-ink-secondary)]">
                          {ex.duration_min} 分钟 · {formatKcal(ex.kcal)} kcal
                        </p>
                      </div>
                      {confirmDeleteExId === ex.id ? (
                        <div className="flex shrink-0 gap-3 text-sm">
                          <button
                            type="button"
                            className="min-h-11"
                            onClick={() => setConfirmDeleteExId(null)}
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            className="min-h-11 text-[var(--cal-over)]"
                            onClick={() => void handleDeleteExercise(ex.id)}
                          >
                            确认删除
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label={`删除运动记录 ${ex.name}`}
                          className="icon-button -mr-2 text-[var(--cal-ink-muted)] hover:text-[var(--cal-over)]"
                          onClick={() => setConfirmDeleteExId(ex.id)}
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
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
