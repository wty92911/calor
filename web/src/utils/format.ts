import type {
  ActivityLevel,
  ExerciseSource,
  MealType,
  Nutrition,
} from "../api/types";

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;

export const MEAL_TYPE_ORDER: readonly MealType[] = [
  "breakfast",
  "lunch",
  "dinner",
  "snack",
] as const;

export const MEAL_TYPE_LABELS: Record<MealType, string> = {
  breakfast: "早餐",
  lunch: "午餐",
  dinner: "晚餐",
  snack: "加餐",
};

export const ACTIVITY_LEVEL_LABELS: Record<ActivityLevel, string> = {
  sedentary: "久坐办公 (1.2)",
  light: "轻度活动 (1.375)",
  moderate: "中度运动 (1.55)",
  active: "高强度训练 (1.725)",
};

export const EXERCISE_SOURCE_LABELS: Record<ExerciseSource, string> = {
  manual: "手动输入",
  watch_manual: "手表读数",
  met_formula: "METs 换算",
  ai_estimate: "AI 估算",
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatLocalDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function todayLocalIso(): string {
  return formatLocalDate(new Date());
}

export function parseLocalIso(isoDate: string): Date {
  const parts = isoDate.split("-").map((part) => Number.parseInt(part, 10));
  const year = parts[0] || new Date().getFullYear();
  const month = (parts[1] || 1) - 1;
  const day = parts[2] || 1;
  return new Date(year, month, day);
}

export function shiftDateIso(isoDate: string, deltaDays: number): string {
  const d = parseLocalIso(isoDate);
  d.setDate(d.getDate() + deltaDays);
  return formatLocalDate(d);
}

export function formatShortDate(isoDate: string): string {
  const d = parseLocalIso(isoDate);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function formatDateWithWeekday(isoDate: string, referenceToday = todayLocalIso()): string {
  const d = parseLocalIso(isoDate);
  const md = `${d.getMonth() + 1}月${d.getDate()}日`;
  const wd = WEEKDAYS[d.getDay()] ?? "";
  if (isoDate === referenceToday) {
    return `今天 · ${md} ${wd}`;
  }
  if (isoDate === shiftDateIso(referenceToday, -1)) {
    return `昨天 · ${md} ${wd}`;
  }
  if (isoDate === shiftDateIso(referenceToday, 1)) {
    return `明天 · ${md} ${wd}`;
  }
  return `${md} ${wd}`;
}

export function formatDateTimeShort(isoOrSql: string): string {
  if (!isoOrSql) {
    return "—";
  }
  const normalized = isoOrSql.includes("T") ? isoOrSql : isoOrSql.replace(" ", "T");
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) {
    return isoOrSql.slice(0, 16);
  }
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function round1(v: number): number {
  if (!Number.isFinite(v)) {
    return 0;
  }
  return Math.round(v * 10) / 10;
}

/**
 * Deterministic nutrition recomputation matching `Nutrition::from_per_100g` in `cal-core`.
 */
export function computeNutritionFromPer100g(
  grams: number,
  kcalPer100g: number,
  proteinPer100g: number,
  carbsPer100g: number,
  fatPer100g: number,
): Nutrition {
  const ratio = Math.max(0, Number.isFinite(grams) ? grams : 0) / 100;
  return {
    kcal: round1(Math.max(0, kcalPer100g) * ratio),
    protein_g: round1(Math.max(0, proteinPer100g) * ratio),
    carbs_g: round1(Math.max(0, carbsPer100g) * ratio),
    fat_g: round1(Math.max(0, fatPer100g) * ratio),
  };
}

export function sumNutrition(items: readonly Nutrition[]): Nutrition {
  let kcal = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  for (const item of items) {
    kcal = round1(kcal + item.kcal);
    protein = round1(protein + item.protein_g);
    carbs = round1(carbs + item.carbs_g);
    fat = round1(fat + item.fat_g);
  }
  return {
    kcal,
    protein_g: protein,
    carbs_g: carbs,
    fat_g: fat,
  };
}

export function scaleNutrition(nutrition: Nutrition, factor: number): Nutrition {
  const f = Math.max(0, Number.isFinite(factor) ? factor : 0);
  return {
    kcal: round1(nutrition.kcal * f),
    protein_g: round1(nutrition.protein_g * f),
    carbs_g: round1(nutrition.carbs_g * f),
    fat_g: round1(nutrition.fat_g * f),
  };
}

export function estimateMetKcal(met: number, weightKg: number, durationMin: number): number {
  const safeMet = Math.max(0, met);
  const safeWeight = Math.max(30, weightKg);
  const safeHours = Math.max(0, durationMin) / 60;
  return round1(safeMet * safeWeight * safeHours);
}

export function formatKcal(v: number): string {
  if (!Number.isFinite(v)) {
    return "0";
  }
  return Math.round(v).toLocaleString("zh-CN");
}

export function formatGrams(v: number): string {
  const r = round1(v);
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

export function formatWeight(v: number): string {
  if (!Number.isFinite(v)) {
    return "0.0";
  }
  return v.toFixed(1);
}

export function formatSignedDelta(v: number, decimals = 1): string {
  if (!Number.isFinite(v)) {
    return "0.0";
  }
  const fixed = v.toFixed(decimals);
  return v > 0 ? `+${fixed}` : fixed;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function inferDefaultMealType(now = new Date()): MealType {
  const hour = now.getHours();
  if (hour >= 5 && hour < 10) {
    return "breakfast";
  }
  if (hour >= 10 && hour < 15) {
    return "lunch";
  }
  if (hour >= 17 && hour < 21) {
    return "dinner";
  }
  return "snack";
}

export function detectDeviceLabel(): string {
  if (typeof navigator === "undefined") {
    return "Web 浏览器";
  }
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) {
    return "iPhone 浏览器";
  }
  if (/iPad/i.test(ua)) {
    return "iPad 浏览器";
  }
  if (/Macintosh|Mac OS X/i.test(ua)) {
    return "Mac 浏览器";
  }
  if (/Android/i.test(ua)) {
    return "Android 浏览器";
  }
  if (/Windows/i.test(ua)) {
    return "Windows 浏览器";
  }
  return "Web 浏览器";
}
