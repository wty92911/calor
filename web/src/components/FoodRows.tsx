import { ChevronDown, Star, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { FoodItem, MealTemplate, MealType } from "../api/types";
import { formatGrams, formatKcal } from "../utils/format";

const mealNames: Record<MealType, RegExp> = {
  breakfast: /早|晨|breakfast/i,
  lunch: /午餐|午饭|中餐|中饭|中午|^午|lunch/i,
  dinner: /晚餐|晚饭|晚上|^晚|dinner/i,
  snack: /加餐|零食|下午茶|夜宵|宵夜|点心|snack/i,
};

export function groupTemplates(templates: MealTemplate[], meal: MealType) {
  const matching: MealTemplate[] = [];
  const general: MealTemplate[] = [];
  const other: MealTemplate[] = [];
  for (const template of templates) {
    if (mealNames[meal].test(template.name)) matching.push(template);
    else if (Object.values(mealNames).some((pattern) => pattern.test(template.name))) {
      other.push(template);
    } else general.push(template);
  }
  return { matching, general, other };
}

interface FoodRowProps {
  name: string;
  summary: string;
  disabled: boolean;
  onLog: () => void;
  onDelete: () => Promise<void>;
  children: ReactNode;
}

function FoodRow({ name, summary, disabled, onLog, onDelete, children }: FoodRowProps) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function remove() {
    setDeleting(true);
    try {
      await onDelete();
    } finally {
      setDeleting(false);
      setConfirming(false);
    }
  }

  return (
    <li>
      <div className="flex items-center">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            setConfirming(false);
          }}
          className="flex min-w-0 flex-1 items-center gap-2 py-3 pr-3 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{name}</span>
            <span className="mt-0.5 block truncate text-[13px] text-[var(--cal-ink-secondary)]">
              {summary}
            </span>
          </span>
          <ChevronDown
            size={15}
            className={`shrink-0 text-[var(--cal-ink-muted)] transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>
        <button
          type="button"
          className="min-h-11 shrink-0 whitespace-nowrap"
          aria-label={`记录${name}`}
          disabled={disabled || deleting}
          onClick={onLog}
        >
          <span className="flex min-h-[36px] items-center rounded-full bg-[var(--cal-surface-muted)] px-4 text-sm font-semibold">
            记录
          </span>
        </button>
      </div>
      <div className="disclosure" inert={!open}>
        <div className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-x-3 pb-2 text-sm">
            {children}
            <div className="ml-auto flex items-center gap-3">
              {confirming ? (
                <>
                  <button type="button" onClick={() => setConfirming(false)}>
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={remove}
                    className="text-[var(--cal-over)]"
                  >
                    确认删除
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="icon-button text-[var(--cal-ink-secondary)]"
                  aria-label={`删除${name}`}
                  onClick={() => setConfirming(true)}
                >
                  <Trash2 size={17} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </li>
  );
}

interface RowActions<T> {
  item: T;
  logging: boolean;
  onLog: (item: T, amount: number) => void;
  onDelete: (id: string) => Promise<void>;
}

export function TemplateRow({ item, onLog, onDelete, logging }: RowActions<MealTemplate>) {
  const [amount, setAmount] = useState("1");
  const portions = Number(amount);
  const valid = portions >= 0.1 && portions <= 10;
  const kcal = formatKcal(item.total_nutrition.kcal * portions);
  const names = item.items.map((dish) => dish.name).join("、");
  return (
    <FoodRow
      name={item.name}
      summary={
        valid
          ? `${portions === 1 ? "" : portions + " 份 · "}${kcal} kcal · ${names}`
          : "请输入 0.1 到 10 份"
      }
      disabled={logging || !valid}
      onLog={() => onLog(item, portions)}
      onDelete={() => onDelete(item.id)}
    >
      <ul className="w-full space-y-1 pb-2 text-[var(--cal-ink-secondary)]">
        {item.items.map((dish, index) => (
          <li key={index} className="flex justify-between gap-2">
            <span className="break-all">{dish.name}</span>
            {valid && <span className="shrink-0">{formatGrams(dish.grams * portions)}g</span>}
          </li>
        ))}
      </ul>
      <label className="flex items-center gap-2">
        份量
        <input
          type="number"
          inputMode="decimal"
          min="0.1"
          max="10"
          step="any"
          className="amount"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        份
      </label>
    </FoodRow>
  );
}

export function PersonalFoodRow({
  item,
  onLog,
  onDelete,
  logging,
  onFavorite,
}: RowActions<FoodItem> & { onFavorite: (item: FoodItem) => void }) {
  const [amount, setAmount] = useState(String(item.default_grams));
  const grams = Number(amount);
  const valid = grams >= 0.1 && Number.isFinite(grams);
  return (
    <FoodRow
      name={item.name}
      summary={
        valid
          ? `${formatGrams(grams)}g · ${formatKcal((grams * item.kcal_per_100g) / 100)} kcal`
          : "请输入克重"
      }
      disabled={logging || !valid}
      onLog={() => onLog(item, grams)}
      onDelete={() => onDelete(item.id)}
    >
      <label className="flex items-center gap-2">
        克重
        <input
          type="number"
          inputMode="decimal"
          min="0.1"
          step="any"
          className="amount"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        g
      </label>
      <button
        type="button"
        className="icon-button"
        aria-label="收藏"
        aria-pressed={item.is_favorite}
        onClick={() => onFavorite(item)}
      >
        <Star size={19} fill={item.is_favorite ? "currentColor" : "none"} />
      </button>
    </FoodRow>
  );
}
