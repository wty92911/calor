import {
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  Scale,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  createExercise,
  deleteExercise,
  deleteWeight,
  estimateExercise,
  formatApiError,
  getTodayDashboard,
  isAiFallbackError,
  listExercisePresets,
  listExercises,
  listWeights,
  upsertWeight,
} from "../api/client";
import type {
  AiExerciseEstimate,
  ExerciseLog,
  ExercisePreset,
  ExerciseSource,
  WeightLog,
} from "../api/types";
import {
  estimateMetKcal,
  EXERCISE_SOURCE_LABELS,
  formatDateWithWeekday,
  formatKcal,
  formatWeight,
  shiftDateIso,
  todayLocalIso,
} from "../utils/format";

interface ActivityPageProps {
  selectedDate: string;
  onChangeDate: (date: string) => void;
  onDataChanged: () => void;
  onToast: (message: string, tone?: "default" | "error") => void;
  refreshKey: number;
}

type ExerciseTab = "direct" | "mets" | "ai";

interface QuickHabitChip {
  id: string;
  label: string;
  name: string;
  durationMin: number;
  met: number;
}

const QUICK_HABITS: readonly QuickHabitChip[] = [
  { id: "stairs", label: "爬楼梯 20m", name: "爬楼梯", durationMin: 20, met: 8.0 },
  { id: "strength", label: "力量训练 45m", name: "力量训练", durationMin: 45, met: 3.5 },
  { id: "elliptical", label: "椭圆机 30m", name: "椭圆机", durationMin: 30, met: 5.0 },
] as const;

const PRIORITY_PRESET_IDS = new Set(["stairs", "strength", "elliptical"]);
const DURATION_CHIPS = [15, 20, 30, 45, 60] as const;

export function ActivityPage({
  selectedDate,
  onChangeDate,
  onDataChanged,
  onToast,
  refreshKey,
}: ActivityPageProps) {
  const todayIso = todayLocalIso();
  const isToday = selectedDate === todayIso;

  // Weight state
  const [weights, setWeights] = useState<WeightLog[]>([]);
  const [loadingWeights, setLoadingWeights] = useState(true);
  const [weightKgInput, setWeightKgInput] = useState("");
  const [bodyFatInput, setBodyFatInput] = useState("");
  const [weightNoteInput, setWeightNoteInput] = useState("");
  const [savingWeight, setSavingWeight] = useState(false);
  const [confirmDeleteWeightId, setConfirmDeleteWeightId] = useState<string | null>(
    null,
  );

  // Exercise state
  const [exercises, setExercises] = useState<ExerciseLog[]>([]);
  const [presets, setPresets] = useState<ExercisePreset[]>([]);
  const [aiConfigured, setAiConfigured] = useState(true);
  const [exTab, setExTab] = useState<ExerciseTab>("direct");
  const [confirmDeleteExId, setConfirmDeleteExId] = useState<string | null>(null);

  // Direct exercise tab state
  const [directSource, setDirectSource] = useState<ExerciseSource>("watch_manual");
  const [directName, setDirectName] = useState("");
  const [directDuration, setDirectDuration] = useState("30");
  const [directKcal, setDirectKcal] = useState("");
  const [directNote, setDirectNote] = useState("");
  const [savingDirect, setSavingDirect] = useState(false);

  // METs tab state
  const [presetQuery, setPresetQuery] = useState("");
  const [selectedPreset, setSelectedPreset] = useState<ExercisePreset | null>(null);
  const [metDuration, setMetDuration] = useState("30");
  const [metNote, setMetNote] = useState("");
  const [savingMet, setSavingMet] = useState(false);

  // AI exercise tab state
  const [aiDescription, setAiDescription] = useState("");
  const [aiEstimating, setAiEstimating] = useState(false);
  const [aiEstimate, setAiEstimate] = useState<AiExerciseEstimate | null>(null);
  const [aiNameEdit, setAiNameEdit] = useState("");
  const [aiDurationEdit, setAiDurationEdit] = useState("30");
  const [aiKcalEdit, setAiKcalEdit] = useState("0");
  const [aiFallbackMsg, setAiFallbackMsg] = useState<string | null>(null);
  const [savingAiEx, setSavingAiEx] = useState(false);

  const loadAll = useCallback(async () => {
    setLoadingWeights(true);
    try {
      const [weightList, exList, dash] = await Promise.all([
        listWeights(90),
        listExercises(selectedDate),
        getTodayDashboard(selectedDate).catch(() => null),
      ]);
      const sortedWeights = [...weightList].sort((a, b) =>
        b.date.localeCompare(a.date),
      );
      setWeights(sortedWeights);
      setExercises(exList);
      if (dash) {
        setAiConfigured(dash.ai_configured);
      }

      const dayWeight = sortedWeights.find((w) => w.date === selectedDate);
      if (dayWeight) {
        setWeightKgInput(dayWeight.weight_kg.toFixed(1));
        setBodyFatInput(
          dayWeight.body_fat_pct !== null ? dayWeight.body_fat_pct.toFixed(1) : "",
        );
        setWeightNoteInput(dayWeight.note ?? "");
      } else {
        setWeightKgInput(
          sortedWeights[0] ? sortedWeights[0].weight_kg.toFixed(1) : "",
        );
        setBodyFatInput("");
        setWeightNoteInput("");
      }
    } catch (err) {
      onToast(formatApiError(err, "加载体重与运动数据失败"), "error");
    } finally {
      setLoadingWeights(false);
    }
  }, [selectedDate, onToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refreshKey]);

  useEffect(() => {
    listExercisePresets()
      .then((list) => {
        setPresets(list);
        const defaultPreset =
          list.find((p) => p.id === "stairs") ?? list[0] ?? null;
        setSelectedPreset((prev) => prev ?? defaultPreset);
      })
      .catch(() => {
        // Presets optional on transient failure.
      });
  }, []);

  const latestWeightKg = weights[0]?.weight_kg ?? null;
  const referenceWeightKg = latestWeightKg ?? 65;
  const selectedDayWeight = useMemo(
    () => weights.find((w) => w.date === selectedDate) ?? null,
    [weights, selectedDate],
  );

  const totalExerciseKcal = useMemo(
    () => exercises.reduce((acc, e) => acc + e.kcal, 0),
    [exercises],
  );

  const { priorityPresets, filteredPresets } = useMemo(() => {
    const q = presetQuery.trim().toLowerCase();
    const priority = presets.filter((p) => PRIORITY_PRESET_IDS.has(p.id));
    // Order stairs -> strength -> elliptical
    const order = ["stairs", "strength", "elliptical"];
    priority.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

    const filtered = presets.filter((p) => {
      if (!q) {
        return !PRIORITY_PRESET_IDS.has(p.id);
      }
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    });
    return { priorityPresets: priority, filteredPresets: filtered };
  }, [presets, presetQuery]);

  // -------------------------------------------------------------------------
  // Weight Handlers
  // -------------------------------------------------------------------------
  async function handleWeightSubmit(e: FormEvent) {
    e.preventDefault();
    const kg = Number.parseFloat(weightKgInput);
    if (!Number.isFinite(kg) || kg < 25 || kg > 300) {
      onToast("请输入 25–300 kg 之间的有效体重", "error");
      return;
    }

    let bodyFat: number | undefined;
    if (bodyFatInput.trim().length > 0) {
      const bf = Number.parseFloat(bodyFatInput);
      if (!Number.isFinite(bf) || bf < 3 || bf > 70) {
        onToast("体脂率应在 3%–70% 之间", "error");
        return;
      }
      bodyFat = bf;
    }

    setSavingWeight(true);
    try {
      await upsertWeight({
        date: selectedDate,
        weight_kg: kg,
        body_fat_pct: bodyFat,
        note: weightNoteInput.trim() || undefined,
      });
      onToast(`已保存 ${selectedDate} 体重 ${kg.toFixed(1)} kg`);
      onDataChanged();
      await loadAll();
    } catch (err) {
      onToast(formatApiError(err, "保存体重失败"), "error");
    } finally {
      setSavingWeight(false);
    }
  }

  async function handleDeleteWeight(id: string) {
    try {
      await deleteWeight(id);
      setConfirmDeleteWeightId(null);
      onToast("已删除体重记录");
      onDataChanged();
      await loadAll();
    } catch (err) {
      onToast(formatApiError(err, "删除体重记录失败"), "error");
    }
  }

  // -------------------------------------------------------------------------
  // Exercise Handlers
  // -------------------------------------------------------------------------
  function applyQuickHabit(chip: QuickHabitChip) {
    setDirectName(chip.name);
    setDirectDuration(String(chip.durationMin));
    const est = Math.round(
      estimateMetKcal(chip.met, referenceWeightKg, chip.durationMin),
    );
    setDirectKcal(String(est));
  }

  async function handleDirectSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanName = directName.trim();
    const durationMin = Number.parseInt(directDuration, 10);
    const kcal = Number.parseFloat(directKcal);

    if (!cleanName) {
      onToast("请输入运动名称", "error");
      return;
    }
    if (!Number.isFinite(durationMin) || durationMin <= 0 || durationMin > 1440) {
      onToast("请输入有效的运动时长（1–1440 分钟）", "error");
      return;
    }
    if (!Number.isFinite(kcal) || kcal <= 0) {
      onToast("请输入大于 0 的运动消耗热量", "error");
      return;
    }

    setSavingDirect(true);
    try {
      await createExercise({
        date: selectedDate,
        name: cleanName,
        duration_min: durationMin,
        kcal,
        source: directSource,
        note: directNote.trim() || undefined,
      });
      onToast(`已记录运动「${cleanName}」+${formatKcal(kcal)} kcal`);
      setDirectName("");
      setDirectKcal("");
      setDirectNote("");
      onDataChanged();
      await loadAll();
    } catch (err) {
      onToast(formatApiError(err, "记录运动失败"), "error");
    } finally {
      setSavingDirect(false);
    }
  }

  async function handleMetSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedPreset) {
      onToast("请先选择一项常见运动", "error");
      return;
    }
    const durationMin = Number.parseInt(metDuration, 10);
    if (!Number.isFinite(durationMin) || durationMin <= 0 || durationMin > 1440) {
      onToast("请输入有效的运动时长", "error");
      return;
    }

    const previewKcal = estimateMetKcal(
      selectedPreset.met,
      referenceWeightKg,
      durationMin,
    );

    setSavingMet(true);
    try {
      const saved = await createExercise({
        date: selectedDate,
        name: selectedPreset.name,
        duration_min: durationMin,
        met: selectedPreset.met,
        kcal: latestWeightKg === null ? previewKcal : undefined,
        source: "met_formula",
        note: metNote.trim() || undefined,
      });
      onToast(
        `已记入「${saved.name}」${saved.duration_min} 分钟 (+${formatKcal(saved.kcal)} kcal)`,
      );
      setMetNote("");
      onDataChanged();
      await loadAll();
    } catch (err) {
      onToast(formatApiError(err, "记录 METs 运动失败"), "error");
    } finally {
      setSavingMet(false);
    }
  }

  async function handleAiEstimate(e: FormEvent) {
    e.preventDefault();
    if (!aiDescription.trim()) {
      onToast("请描述本次运动内容与时长", "error");
      return;
    }
    setAiEstimating(true);
    setAiFallbackMsg(null);
    try {
      const est = await estimateExercise(aiDescription);
      setAiEstimate(est);
      setAiNameEdit(est.name);
      setAiDurationEdit(String(est.duration_min));
      setAiKcalEdit(String(Math.round(est.estimated_kcal)));
    } catch (err) {
      if (isAiFallbackError(err)) {
        setAiFallbackMsg(err.message);
      } else {
        onToast(formatApiError(err, "AI 运动估算失败"), "error");
      }
    } finally {
      setAiEstimating(false);
    }
  }

  async function handleConfirmAiExercise() {
    const cleanName = aiNameEdit.trim();
    const durationMin = Number.parseInt(aiDurationEdit, 10);
    const kcal = Number.parseFloat(aiKcalEdit);
    if (!cleanName || !Number.isFinite(durationMin) || durationMin <= 0 || !Number.isFinite(kcal) || kcal <= 0) {
      onToast("请确认有效的运动名、时长与消耗热量", "error");
      return;
    }
    setSavingAiEx(true);
    try {
      await createExercise({
        date: selectedDate,
        name: cleanName,
        duration_min: durationMin,
        kcal,
        source: "ai_estimate",
        note: aiDescription.trim() || undefined,
      });
      onToast(`已记入运动「${cleanName}」+${formatKcal(kcal)} kcal`);
      setAiEstimate(null);
      setAiDescription("");
      onDataChanged();
      await loadAll();
    } catch (err) {
      onToast(formatApiError(err, "保存 AI 运动记录失败"), "error");
    } finally {
      setSavingAiEx(false);
    }
  }

  async function handleDeleteExercise(id: string) {
    try {
      await deleteExercise(id);
      setConfirmDeleteExId(null);
      onToast("已删除运动记录");
      onDataChanged();
      await loadAll();
    } catch (err) {
      onToast(formatApiError(err, "删除运动记录失败"), "error");
    }
  }

  const metDurationNum = Number.parseInt(metDuration, 10) || 0;
  const metComputedKcal = selectedPreset
    ? estimateMetKcal(selectedPreset.met, referenceWeightKg, metDurationNum)
    : 0;

  return (
    <div className="space-y-4">
      {/* Date Switcher */}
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

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Column: Weight Entry + Recent History */}
        <div className="space-y-4 lg:col-span-5">
          <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-[var(--cal-ok)]" />
                <h2 className="text-sm font-semibold tracking-tight">
                  当日体重记录
                </h2>
              </div>
              {selectedDayWeight ? (
                <span className="rounded border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-2 py-0.5 text-[11px] text-[var(--cal-ok)] tabular-nums">
                  已记 {formatWeight(selectedDayWeight.weight_kg)} kg
                </span>
              ) : (
                <span className="text-[11px] text-[var(--cal-ink-muted)]">
                  同日自动覆盖更新
                </span>
              )}
            </div>

            <form
              onSubmit={(e) => void handleWeightSubmit(e)}
              className="mt-3.5 space-y-3"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                    体重 (kg)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="25"
                    max="300"
                    value={weightKgInput}
                    onChange={(e) => setWeightKgInput(e.target.value)}
                    placeholder="如 68.5"
                    className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-base font-semibold tabular-nums text-[var(--cal-ink)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                    体脂率 (%, 可选)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="3"
                    max="70"
                    value={bodyFatInput}
                    onChange={(e) => setBodyFatInput(e.target.value)}
                    placeholder="如 21.5"
                    className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-base font-medium tabular-nums text-[var(--cal-ink)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                  备注（可选）
                </label>
                <input
                  type="text"
                  value={weightNoteInput}
                  onChange={(e) => setWeightNoteInput(e.target.value)}
                  placeholder="如：晨起空腹、昨晚外食偏咸"
                  className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={savingWeight}
                className="w-full rounded-lg bg-[var(--cal-ink)] px-4 py-2.5 text-xs font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
              >
                {savingWeight
                  ? "保存中…"
                  : selectedDayWeight
                    ? "更新当日体重"
                    : "记录当日体重"}
              </button>
            </form>
          </section>

          {/* Recent Weigh-in History */}
          <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold tracking-tight">近期称重记录</h2>
              <span className="text-xs text-[var(--cal-ink-muted)] tabular-nums">
                近 90 天 · {weights.length} 条
              </span>
            </div>

            {loadingWeights && weights.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--cal-ink-muted)]">加载中…</p>
            ) : weights.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--cal-ink-muted)]">
                暂无称重记录，建议每日晨起空腹记录以获得最准确的 7 日平滑曲线。
              </p>
            ) : (
              <ul className="mt-3 max-h-80 divide-y divide-[var(--cal-border)] overflow-y-auto pr-0.5">
                {weights.slice(0, 30).map((w, idx) => {
                  const prev = weights[idx + 1];
                  const diff = prev ? w.weight_kg - prev.weight_kg : null;

                  return (
                    <li
                      key={w.id}
                      className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="text-xs font-medium text-[var(--cal-ink)]">
                            {w.date}
                          </span>
                          <span className="text-sm font-semibold text-[var(--cal-ink)]">
                            {formatWeight(w.weight_kg)} kg
                          </span>
                          {diff !== null && Math.abs(diff) >= 0.05 && (
                            <span
                              className={`text-[11px] ${
                                diff < 0
                                  ? "text-[var(--cal-ok)]"
                                  : "text-[var(--cal-over)]"
                              }`}
                            >
                              {diff > 0 ? `+${diff.toFixed(1)}` : diff.toFixed(1)}
                            </span>
                          )}
                          {w.body_fat_pct !== null && (
                            <span className="text-[11px] text-[var(--cal-ink-muted)]">
                              体脂 {w.body_fat_pct.toFixed(1)}%
                            </span>
                          )}
                        </div>
                        {w.note && (
                          <p className="mt-0.5 truncate text-[11px] text-[var(--cal-ink-muted)]">
                            {w.note}
                          </p>
                        )}
                      </div>

                      {confirmDeleteWeightId === w.id ? (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteWeight(w.id)}
                            className="rounded bg-[var(--cal-over)] px-2 py-0.5 text-[11px] text-white"
                          >
                            确认
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteWeightId(null)}
                            className="rounded border border-[var(--cal-border)] px-1.5 py-0.5 text-[11px] text-[var(--cal-ink-secondary)]"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteWeightId(w.id)}
                          className="shrink-0 rounded p-1 text-[var(--cal-ink-muted)] hover:bg-[var(--cal-surface-muted)] hover:text-[var(--cal-over)]"
                          aria-label="删除称重记录"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Right Column: Exercise Logger (3 Tabs) + Today's Exercise List */}
        <div className="space-y-4 lg:col-span-7">
          <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Dumbbell className="h-4 w-4 text-[var(--cal-exercise)]" />
                <h2 className="text-sm font-semibold tracking-tight">记录运动</h2>
              </div>
              <span className="text-[11px] text-[var(--cal-ink-muted)] tabular-nums">
                换算参考体重：{formatWeight(referenceWeightKg)} kg
                {latestWeightKg === null ? "（默认）" : ""}
              </span>
            </div>

            {/* 3-Tab Segmented Control */}
            <div className="mt-3 grid grid-cols-3 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setExTab("direct")}
                className={`rounded-md py-2 font-medium transition-colors ${
                  exTab === "direct"
                    ? "bg-[var(--cal-surface)] text-[var(--cal-ink)]"
                    : "text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
                }`}
              >
                直接记录
              </button>
              <button
                type="button"
                onClick={() => setExTab("mets")}
                className={`rounded-md py-2 font-medium transition-colors ${
                  exTab === "mets"
                    ? "bg-[var(--cal-surface)] text-[var(--cal-ink)]"
                    : "text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
                }`}
              >
                常见运动 METs
              </button>
              <button
                type="button"
                onClick={() => setExTab("ai")}
                className={`rounded-md py-2 font-medium transition-colors ${
                  exTab === "ai"
                    ? "bg-[var(--cal-surface)] text-[var(--cal-ink)]"
                    : "text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
                }`}
              >
                AI 估算
              </button>
            </div>

            {/* Tab 1: Direct / Apple Watch Entry */}
            {exTab === "direct" && (
              <form
                onSubmit={(e) => void handleDirectSubmit(e)}
                className="mt-4 space-y-3.5"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[var(--cal-ink-muted)]">
                    常用快填：
                  </span>
                  {QUICK_HABITS.map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => applyQuickHabit(chip)}
                      className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-2.5 py-1 text-xs font-medium text-[var(--cal-ink)] hover:opacity-85"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--cal-ink-secondary)]">数据来源</span>
                  <div className="flex rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setDirectSource("watch_manual")}
                      className={`rounded px-2.5 py-1 ${
                        directSource === "watch_manual"
                          ? "bg-[var(--cal-surface)] font-medium text-[var(--cal-ink)]"
                          : "text-[var(--cal-ink-secondary)]"
                      }`}
                    >
                      Apple Watch / 手表读数
                    </button>
                    <button
                      type="button"
                      onClick={() => setDirectSource("manual")}
                      className={`rounded px-2.5 py-1 ${
                        directSource === "manual"
                          ? "bg-[var(--cal-surface)] font-medium text-[var(--cal-ink)]"
                          : "text-[var(--cal-ink-secondary)]"
                      }`}
                    >
                      手动输入
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-1">
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      运动项目
                    </label>
                    <input
                      type="text"
                      value={directName}
                      onChange={(e) => setDirectName(e.target.value)}
                      placeholder="如：爬楼梯 / 力量训练"
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs text-[var(--cal-ink)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      时长 (分钟)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      value={directDuration}
                      onChange={(e) => setDirectDuration(e.target.value)}
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs tabular-nums text-[var(--cal-ink)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      动态消耗 (kcal)
                    </label>
                    <input
                      type="number"
                      min={1}
                      step="any"
                      value={directKcal}
                      onChange={(e) => setDirectKcal(e.target.value)}
                      placeholder="填手表读数"
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs tabular-nums text-[var(--cal-ink)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <input
                    type="text"
                    value={directNote}
                    onChange={(e) => setDirectNote(e.target.value)}
                    placeholder="备注（可选，如：平均心率 142 / 练背+二头）"
                    className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingDirect}
                  className="w-full rounded-lg bg-[var(--cal-ink)] px-4 py-2.5 text-xs font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
                >
                  {savingDirect ? "记录中…" : "确认记入运动消耗"}
                </button>
              </form>
            )}

            {/* Tab 2: Built-in METs Presets */}
            {exTab === "mets" && (
              <div className="mt-4 space-y-3.5">
                {/* Priority Presets: 爬楼梯 / 力量训练 / 椭圆机 */}
                {priorityPresets.length > 0 && (
                  <div>
                    <span className="mb-1.5 block text-[11px] font-medium text-[var(--cal-ink-secondary)]">
                      高频推荐
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      {priorityPresets.map((preset) => {
                        const isSelected = selectedPreset?.id === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => setSelectedPreset(preset)}
                            className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                              isSelected
                                ? "border-[var(--cal-ink)] bg-[var(--cal-ink)] text-[var(--cal-surface)]"
                                : "border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/50 text-[var(--cal-ink)] hover:bg-[var(--cal-surface-muted)]"
                            }`}
                          >
                            <div className="text-xs font-medium">{preset.name}</div>
                            <div
                              className={`mt-0.5 text-[11px] tabular-nums ${
                                isSelected
                                  ? "text-[var(--cal-surface)]/80"
                                  : "text-[var(--cal-ink-muted)]"
                              }`}
                            >
                              MET {preset.met.toFixed(1)}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Search & Full List */}
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--cal-ink-muted)]" />
                  <input
                    type="text"
                    value={presetQuery}
                    onChange={(e) => setPresetQuery(e.target.value)}
                    placeholder="筛选更多运动（如：快走、慢跑、骑行、游泳、羽毛球）"
                    className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] py-2 pr-3 pl-8 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                  />
                </div>

                <div className="max-h-40 overflow-y-auto rounded-lg border border-[var(--cal-border)] p-1.5">
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {filteredPresets.map((preset) => {
                      const isSelected = selectedPreset?.id === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setSelectedPreset(preset)}
                          className={`flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                            isSelected
                              ? "bg-[var(--cal-ink)] font-medium text-[var(--cal-surface)]"
                              : "bg-[var(--cal-surface-muted)]/40 text-[var(--cal-ink)] hover:bg-[var(--cal-surface-muted)]"
                          }`}
                        >
                          <span className="truncate">{preset.name}</span>
                          <span
                            className={`ml-1 shrink-0 text-[10px] tabular-nums ${
                              isSelected
                                ? "text-[var(--cal-surface)]/80"
                                : "text-[var(--cal-ink-muted)]"
                            }`}
                          >
                            {preset.met.toFixed(1)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selected Preset Calculator & Submit */}
                {selectedPreset && (
                  <form
                    onSubmit={(e) => void handleMetSubmit(e)}
                    className="space-y-3 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/45 p-3.5"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <span className="text-sm font-semibold text-[var(--cal-ink)]">
                          {selectedPreset.name}
                        </span>
                        <span className="ml-2 text-xs text-[var(--cal-ink-secondary)] tabular-nums">
                          MET {selectedPreset.met.toFixed(1)} × {formatWeight(referenceWeightKg)} kg
                        </span>
                      </div>
                      <span className="text-base font-semibold text-[var(--cal-exercise)] tabular-nums">
                        +{formatKcal(metComputedKcal)} kcal
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1">
                        {DURATION_CHIPS.map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() => setMetDuration(String(mins))}
                            className={`rounded border px-2 py-1 text-xs tabular-nums ${
                              metDurationNum === mins
                                ? "border-[var(--cal-ink)] bg-[var(--cal-ink)] font-medium text-[var(--cal-surface)]"
                                : "border-[var(--cal-border)] bg-[var(--cal-surface)] text-[var(--cal-ink-secondary)]"
                            }`}
                          >
                            {mins}m
                          </button>
                        ))}
                      </div>

                      <div className="ml-auto flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          max={1440}
                          value={metDuration}
                          onChange={(e) => setMetDuration(e.target.value)}
                          className="w-16 rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-1 text-right text-xs font-medium tabular-nums"
                        />
                        <span className="text-xs text-[var(--cal-ink-muted)]">
                          分钟
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        value={metNote}
                        onChange={(e) => setMetNote(e.target.value)}
                        placeholder="备注（可选）"
                        className="min-w-0 flex-1 rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2.5 py-1.5 text-xs focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={savingMet}
                        className="shrink-0 rounded-md bg-[var(--cal-ink)] px-4 py-1.5 text-xs font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
                      >
                        {savingMet ? "记录中…" : "记入当日运动"}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {/* Tab 3: AI Natural-language Exercise Estimate */}
            {exTab === "ai" && (
              <div className="mt-4 space-y-3.5">
                {(!aiConfigured || aiFallbackMsg) && (
                  <div className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/60 p-3.5">
                    <p className="text-xs font-medium text-[var(--cal-ink)]">
                      {aiFallbackMsg ??
                        "当前尚未配置 AI 密钥，可直接记录手表读数或使用内置 METs 换算。"}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setExTab("direct")}
                        className="rounded-md bg-[var(--cal-ink)] px-3 py-1 text-xs font-medium text-[var(--cal-surface)]"
                      >
                        切到「直接记录」
                      </button>
                      <button
                        type="button"
                        onClick={() => setExTab("mets")}
                        className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1 text-xs font-medium text-[var(--cal-ink)]"
                      >
                        切到「常见运动 METs」
                      </button>
                    </div>
                  </div>
                )}

                <form
                  onSubmit={(e) => void handleAiEstimate(e)}
                  className="space-y-3"
                >
                  <textarea
                    rows={3}
                    value={aiDescription}
                    onChange={(e) => setAiDescription(e.target.value)}
                    placeholder="描述本次运动，如：下班后爬楼梯 20 分钟中等速度，再拉伸 10 分钟"
                    className="w-full resize-none rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs leading-relaxed text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={aiEstimating || !aiDescription.trim()}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-4 py-2.5 text-xs font-medium text-[var(--cal-ink)] hover:opacity-90 disabled:opacity-45"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{aiEstimating ? "AI 估算中…" : "AI 估算运动消耗"}</span>
                  </button>
                </form>

                {aiEstimate && (
                  <div className="space-y-3 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/45 p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[var(--cal-ink)]">
                        估算结果（入账前可微调）
                      </span>
                      {aiEstimate.model_used && (
                        <span className="text-[11px] text-[var(--cal-ink-muted)]">
                          {aiEstimate.model_used}
                        </span>
                      )}
                    </div>

                    <p className="text-xs leading-relaxed text-[var(--cal-ink-secondary)]">
                      {aiEstimate.reasoning}
                    </p>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[11px] text-[var(--cal-ink-secondary)]">
                          名称
                        </label>
                        <input
                          type="text"
                          value={aiNameEdit}
                          onChange={(e) => setAiNameEdit(e.target.value)}
                          className="w-full rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-[var(--cal-ink-secondary)]">
                          时长 (分钟)
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={aiDurationEdit}
                          onChange={(e) => setAiDurationEdit(e.target.value)}
                          className="w-full rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2.5 py-1.5 text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-[var(--cal-ink-secondary)]">
                          消耗 (kcal)
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={aiKcalEdit}
                          onChange={(e) => setAiKcalEdit(e.target.value)}
                          className="w-full rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2.5 py-1.5 text-xs tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setAiEstimate(null)}
                        className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs text-[var(--cal-ink-secondary)]"
                      >
                        清除
                      </button>
                      <button
                        type="button"
                        disabled={savingAiEx}
                        onClick={() => void handleConfirmAiExercise()}
                        className="rounded-md bg-[var(--cal-ink)] px-4 py-1.5 text-xs font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
                      >
                        {savingAiEx ? "保存中…" : "确认记入"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Today's Logged Exercises */}
          <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold tracking-tight">
                当日已记运动（{exercises.length}）
              </h2>
              <span className="text-xs font-semibold text-[var(--cal-exercise)] tabular-nums">
                合计 +{formatKcal(totalExerciseKcal)} kcal
              </span>
            </div>

            {exercises.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--cal-ink-muted)]">
                当日尚未记录运动消耗
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--cal-border)]">
                {exercises.map((ex) => (
                  <li
                    key={ex.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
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

                    <div className="flex shrink-0 items-center gap-2">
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
      </div>
    </div>
  );
}
