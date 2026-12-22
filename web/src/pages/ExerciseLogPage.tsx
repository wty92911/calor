import { type FormEvent, useState } from "react";
import { createExercise, estimateExercise, formatApiError } from "../api/client";
import type { CreateExerciseRequest } from "../api/types";
import { formatKcal } from "../utils/format";

interface ExerciseLogPageProps {
  selectedDate: string;
  aiConfigured: boolean;
  onLogged: () => void;
  onToast: (message: string, tone?: "default" | "error") => void;
}

interface ExerciseDraft {
  name: string;
  duration: string;
  kcal: string;
}

const quickExercises = [
  { name: "爬楼梯", duration: "20" },
  { name: "力量训练", duration: "45" },
  { name: "椭圆机", duration: "30" },
];

function ExerciseForm({
  draft,
  onChange,
  onSave,
  manual,
  saving,
}: {
  draft: ExerciseDraft;
  onChange: (draft: ExerciseDraft) => void;
  onSave: () => void;
  manual: boolean;
  saving: boolean;
}) {
  const title = manual ? "直接记录" : "确认估算";
  return (
    <form
      aria-label={title}
      className="surface p-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <h2 className="text-base font-semibold">{title}</h2>
      <fieldset disabled={saving} className="min-w-0">
        {manual && (
          <div className="mt-2 flex flex-wrap gap-x-2">
            {quickExercises.map(({ name, duration }) => (
              <button
                key={name}
                type="button"
                className="min-h-11 text-sm text-[var(--cal-exercise)]"
                onClick={() => onChange({ name, duration, kcal: "" })}
              >
                <span className="rounded-full bg-[var(--cal-surface-muted)] px-3 py-1.5">
                  {name}
                </span>
              </button>
            ))}
          </div>
        )}
        <div className="mt-2 divide-y divide-[var(--cal-border)] text-sm">
          <label className="flex items-center gap-4">
            名称
            <input
              required
              className="min-h-12 flex-1 text-right"
              value={draft.name}
              onChange={(e) => onChange({ ...draft, name: e.target.value })}
            />
          </label>
          <label className="flex items-center gap-4">
            时长 (分)
            <input
              required
              className="min-h-12 flex-1 text-right"
              type="number"
              inputMode="numeric"
              min={1}
              max={1440}
              value={draft.duration}
              onChange={(e) => onChange({ ...draft, duration: e.target.value })}
            />
          </label>
          <label className="flex items-center gap-4">
            消耗 (kcal)
            <input
              required
              className="min-h-12 flex-1 text-right"
              type="number"
              inputMode="decimal"
              min={0.1}
              max={5000}
              step="0.1"
              value={draft.kcal}
              onChange={(e) => onChange({ ...draft, kcal: e.target.value })}
            />
          </label>
        </div>
        <button
          type="submit"
          className="primary mt-3 block w-full sm:ml-auto sm:w-auto"
          disabled={saving || !draft.name.trim() || !draft.duration || !draft.kcal}
        >
          记录
        </button>
      </fieldset>
    </form>
  );
}

export function ExerciseLogPage({
  selectedDate,
  aiConfigured,
  onLogged,
  onToast,
}: ExerciseLogPageProps) {
  const [description, setDescription] = useState("");
  const [estimating, setEstimating] = useState(false);
  const [estimateFailed, setEstimateFailed] = useState(false);
  const [estimate, setEstimate] = useState<ExerciseDraft | null>(null);
  const [manual, setManual] = useState<ExerciseDraft>({ name: "", duration: "", kcal: "" });
  const [saving, setSaving] = useState(false);

  async function handleEstimate(event: FormEvent) {
    event.preventDefault();
    setEstimating(true);
    setEstimateFailed(false);
    setEstimate(null);
    try {
      const result = await estimateExercise(description.trim());
      setEstimate({
        name: result.name,
        duration: String(result.duration_min),
        kcal: String(Math.round(result.estimated_kcal)),
      });
    } catch {
      setEstimateFailed(true);
    } finally {
      setEstimating(false);
    }
  }

  async function save(draft: ExerciseDraft, source: CreateExerciseRequest["source"]) {
    setSaving(true);
    try {
      const saved = await createExercise({
        date: selectedDate,
        name: draft.name.trim(),
        duration_min: Number(draft.duration),
        kcal: Number(draft.kcal),
        source,
      });
      onToast(`已记录${saved.name} · ${formatKcal(saved.kcal)} kcal`);
      onLogged();
    } catch (error) {
      onToast(formatApiError(error, "记录运动失败"), "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <form
        onSubmit={handleEstimate}
        className="surface p-3 focus-within:ring-1 focus-within:ring-[var(--cal-exercise)]"
      >
        <textarea
          rows={3}
          value={description}
          disabled={estimating || saving || !aiConfigured}
          aria-label="运动描述"
          placeholder="描述运动，如：爬楼梯 25 分钟、力量训练 45 分钟…"
          onChange={(e) => {
            setDescription(e.target.value);
            setEstimate(null);
            setEstimateFailed(false);
          }}
          className="composer-input block w-full resize-none p-2 leading-relaxed placeholder:text-[var(--cal-ink-muted)]"
        />
        <div className="flex items-center gap-2">
          {(!aiConfigured || estimateFailed) && (
            <p role="status" className="px-2 text-sm text-[var(--cal-ink-secondary)]">
              {aiConfigured ? "暂时无法估算" : "尚未配置 AI"}，可直接记录
            </p>
          )}
          <button
            type="submit"
            className="primary ml-auto shrink-0"
            disabled={!aiConfigured || estimating || saving || !description.trim()}
          >
            {estimating ? "估算中…" : "估算"}
          </button>
        </div>
      </form>
      {estimate && (
        <ExerciseForm
          draft={estimate}
          onChange={setEstimate}
          manual={false}
          onSave={() => void save(estimate, "ai_estimate")}
          saving={saving}
        />
      )}
      <ExerciseForm
        draft={manual}
        onChange={setManual}
        manual
        onSave={() => void save(manual, "manual")}
        saving={saving}
      />
    </div>
  );
}
