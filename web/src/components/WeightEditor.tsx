import { Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { deleteWeight, formatApiError, getTodayDashboard, upsertWeight } from "../api/client";
import type { WeightLog } from "../api/types";
import { formatWeight } from "../utils/format";

interface WeightEditorProps {
  date: string;
  record: WeightLog | null;
  // Only the backfill editor can switch dates. Existing rows always edit in place.
  records?: WeightLog[];
  allowDelete?: boolean;
  onChanged: () => void;
  onToast: (message: string, tone?: "default" | "error") => void;
}

export function WeightEditor({
  date,
  record,
  records,
  allowDelete,
  onChanged,
  onToast,
}: WeightEditorProps) {
  const [day, setDay] = useState(date);
  const [weight, setWeight] = useState(String(record?.weight_kg ?? ""));
  const [bodyFat, setBodyFat] = useState(String(record?.body_fat_pct ?? ""));
  const [showBodyFat, setShowBodyFat] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  function changeDate(next: string) {
    const match = records?.find((entry) => entry.date === next);
    setDay(next);
    setWeight(String(match?.weight_kg ?? ""));
    setBodyFat(String(match?.body_fat_pct ?? ""));
    setShowBodyFat(false);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      // The API replaces the entire day, including fields hidden from the editor.
      // A backfilled date may fall outside the loaded history.
      const existing = records
        ? (records.find((entry) => entry.date === day) ??
          (await getTodayDashboard(day)).today_weight)
        : record;
      const saved = await upsertWeight({
        date: day,
        weight_kg: Number(weight),
        body_fat_pct: showBodyFat
          ? bodyFat
            ? Number(bodyFat)
            : undefined
          : (existing?.body_fat_pct ?? undefined),
        ...(existing?.note && { note: existing.note }),
      });
      onToast(`已记录 ${day} 体重 ${formatWeight(saved.weight_kg)} kg`);
      onChanged();
    } catch (error) {
      onToast(formatApiError(error, "保存体重失败"), "error");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!record) return;
    setBusy(true);
    try {
      await deleteWeight(record.id);
      onToast("已删除体重记录");
      onChanged();
    } catch (error) {
      onToast(formatApiError(error, "删除体重失败"), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="border-t border-[var(--cal-border)] py-2 text-sm">
      <fieldset disabled={busy} className="min-w-0">
        {records && (
          <label className="flex min-h-12 items-center justify-between gap-2">
            日期
            <input
              type="date"
              required
              value={day}
              onChange={(e) => changeDate(e.target.value)}
              className="min-h-11 text-right"
            />
          </label>
        )}
        <div className="flex items-center gap-3">
          <label className="flex min-w-0 flex-1 items-center justify-between gap-2">
            体重 (kg)
            <input
              type="number"
              inputMode="decimal"
              required
              min={20}
              max={300}
              step="0.1"
              autoFocus={!records}
              className="amount min-h-11"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
            />
          </label>
          <button
            type="submit"
            disabled={!day || !weight || confirmDelete}
            className="primary px-4"
          >
            保存
          </button>
        </div>
        <div className="flex min-h-11 items-center justify-between gap-2">
          {showBodyFat ? (
            <label className="flex flex-1 items-center gap-2">
              体脂 (%)
              <input
                type="number"
                inputMode="decimal"
                autoFocus
                min={1}
                max={75}
                step="0.1"
                className="amount min-h-11"
                value={bodyFat}
                onChange={(e) => setBodyFat(e.target.value)}
              />
            </label>
          ) : (
            <button
              type="button"
              className="min-h-11 pr-3 text-xs text-[var(--cal-exercise)]"
              onClick={() => setShowBodyFat(true)}
            >
              + 体脂
            </button>
          )}
          {allowDelete &&
            record &&
            (confirmDelete ? (
              <div className="flex shrink-0 gap-3">
                <button type="button" className="min-h-11" onClick={() => setConfirmDelete(false)}>
                  取消
                </button>
                <button
                  type="button"
                  className="min-h-11 text-[var(--cal-over)]"
                  onClick={() => void remove()}
                >
                  确认删除
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-label="删除体重记录"
                className="icon-button -mr-2 text-[var(--cal-ink-muted)] hover:text-[var(--cal-over)]"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={16} />
              </button>
            ))}
        </div>
      </fieldset>
    </form>
  );
}
