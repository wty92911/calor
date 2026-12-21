import {
  BookmarkPlus,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Plus,
  RefreshCw,
  Search,
  X,
  Trash2,
} from "lucide-react";
import { type ChangeEvent, type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  analyzePhoto,
  analyzeText,
  compressImageToJpeg,
  createFood,
  createMeal,
  createTemplate,
  deleteFood,
  deleteTemplate,
  formatApiError,
  getTodayDashboard,
  isAiFallbackError,
  listTemplates,
  logTemplate,
  refineFood,
  searchFoods,
  updateFood,
} from "../api/client";
import type {
  AnalyzedDish,
  BuiltinFood,
  FoodItem,
  MealItemInput,
  MealTemplate,
  MealType,
} from "../api/types";
import {
  computeNutritionFromPer100g,
  formatGrams,
  formatKcal,
  MEAL_TYPE_LABELS,
  MEAL_TYPE_ORDER,
  round1,
  sumNutrition,
} from "../utils/format";
import { groupTemplates, PersonalFoodRow, TemplateRow } from "../components/FoodRows";

type FoodLogMode = "ai" | "templates" | "library";

interface FoodLogPageProps {
  selectedDate: string;
  initialMealType: MealType;
  onMealLogged: () => void;
  onToast: (message: string, tone?: "default" | "error") => void;
}

interface EditableDish extends AnalyzedDish {
  uid: string;
  savedToPersonal?: boolean;
}

interface SelectedLibraryItem {
  key: string;
  source: "personal" | "builtin";
  personalId?: string;
  name: string;
  category: string;
  unitLabel: string;
  defaultGrams: number;
  kcalPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
}

const modes = [
  ["ai", "拍照或文字"],
  ["templates", "常吃与套餐"],
  ["library", "食物库"],
] as const;

function DishFields({ fields }: { fields: [string, string, (value: string) => void][] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {fields.map(([label, value, setValue], index) => (
        <label key={label} className="text-xs text-[var(--cal-ink-secondary)]">
          {label}
          <input
            type={index === 0 ? "text" : "number"}
            inputMode={index === 0 ? "text" : "decimal"}
            min={0}
            step="any"
            className="mt-1 block w-full rounded-lg bg-[var(--cal-surface-muted)] px-3 py-2 text-[var(--cal-ink)]"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
      ))}
    </div>
  );
}

let dishSeq = 1;
function nextDishUid(): string {
  dishSeq += 1;
  return `dish-${Date.now()}-${dishSeq}`;
}

function normalizeEditableDishes(dishes: AnalyzedDish[]): EditableDish[] {
  return dishes.map((d) => {
    const grams = round1(Math.max(0, d.estimated_grams));
    return {
      ...d,
      uid: nextDishUid(),
      estimated_grams: grams,
      nutrition: computeNutritionFromPer100g(
        grams,
        d.kcal_per_100g,
        d.protein_per_100g,
        d.carbs_per_100g,
        d.fat_per_100g,
      ),
    };
  });
}

export function FoodLogPage({
  selectedDate,
  initialMealType,
  onMealLogged,
  onToast,
}: FoodLogPageProps) {
  const [mode, setMode] = useState<FoodLogMode>("ai");
  const [mealType, setMealType] = useState<MealType>(initialMealType);

  // AI availability
  const [aiConfigured, setAiConfigured] = useState<boolean>(true);
  const [aiFallbackMessage, setAiFallbackMessage] = useState<string | null>(null);

  useEffect(() => {
    getTodayDashboard(selectedDate)
      .then((res) => {
        setAiConfigured(res.ai_configured);
      })
      .catch(() => {
        // Non-blocking check.
      });
  }, [selectedDate]);

  // -------------------------------------------------------------------------
  // Mode 1: Photo / Text AI State
  // -------------------------------------------------------------------------
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [compressedFile, setCompressedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);

  const [textDescription, setTextDescription] = useState("");
  const [analyzing, setAnalyzing] = useState(false);

  const [uploadedPhotoPath, setUploadedPhotoPath] = useState<string | undefined>(undefined);
  const [analyzedPrompt, setAnalyzedPrompt] = useState("");
  const [overallNote, setOverallNote] = useState("");
  const [dishes, setDishes] = useState<EditableDish[]>([]);
  const [refinementNote, setRefinementNote] = useState("");
  const [refining, setRefining] = useState(false);
  const [mealNote, setMealNote] = useState("");
  const [submittingMeal, setSubmittingMeal] = useState(false);

  // Save current AI dishes as template
  const [showSaveAsTemplate, setShowSaveAsTemplate] = useState(false);
  const [saveTemplateName, setSaveTemplateName] = useState("");
  const [savingTemplateFromAi, setSavingTemplateFromAi] = useState(false);

  useEffect(() => {
    if (!compressedFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(compressedFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [compressedFile]);

  async function handleFilePicked(e: ChangeEvent<HTMLInputElement>) {
    const rawFile = e.target.files?.[0];
    e.target.value = "";
    if (!rawFile) {
      return;
    }
    setCompressing(true);
    try {
      const jpegFile = await compressImageToJpeg(rawFile, 1024, 0.8);
      setCompressedFile(jpegFile);
      resetResult();
    } catch {
      onToast("无法打开这张照片", "error");
    } finally {
      setCompressing(false);
    }
  }

  function resetResult() {
    setUploadedPhotoPath(undefined);
    setDishes([]);
    setOverallNote("");
    setRefinementNote("");
    setAiFallbackMessage(null);
  }

  async function handleAnalyze(e: FormEvent) {
    e.preventDefault();
    const text = textDescription.trim();
    if ((!compressedFile && !text) || compressing || analyzing || refining) return;
    setAnalyzing(true);
    setAiFallbackMessage(null);
    try {
      const result = compressedFile
        ? await analyzePhoto(compressedFile, text)
        : { ...(await analyzeText(text)), photo_path: undefined };
      setAnalyzedPrompt(text);
      setUploadedPhotoPath(result.photo_path);
      setDishes(normalizeEditableDishes(result.analysis.dishes));
      setOverallNote(result.analysis.overall_note);
      setRefinementNote("");
      if (!result.analysis.dishes.length) onToast("未识别出食物，请补充描述");
    } catch (err) {
      if (isAiFallbackError(err)) {
        setAiFallbackMessage("暂时无法分析，可用常吃或食物库记录");
      } else {
        onToast(formatApiError(err, "分析失败"), "error");
      }
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleRefineDishes(e: FormEvent) {
    e.preventDefault();
    if (!refinementNote.trim() || dishes.length === 0) {
      return;
    }
    setAiFallbackMessage(null);
    setRefining(true);
    try {
      const priorDishes: AnalyzedDish[] = dishes.map(
        ({ uid: _uid, savedToPersonal: _saved, ...rest }) => rest,
      );
      const res = await refineFood({
        photo_path: uploadedPhotoPath,
        prior_dishes: priorDishes,
        refinement_note: refinementNote.trim(),
      });
      setDishes(normalizeEditableDishes(res.analysis.dishes));
      setOverallNote(res.analysis.overall_note);
      setRefinementNote("");
      onToast("已更新估算");
    } catch (err) {
      if (isAiFallbackError(err)) {
        setAiFallbackMessage("暂时无法重估");
      } else {
        onToast(formatApiError(err, "微调重估失败"), "error");
      }
    } finally {
      setRefining(false);
    }
  }

  function updateDishGrams(uid: string, rawGrams: number) {
    const safeGrams = round1(Math.max(0, Math.min(3000, rawGrams || 0)));
    setDishes((prev) =>
      prev.map((d) =>
        d.uid === uid
          ? {
              ...d,
              estimated_grams: safeGrams,
              nutrition: computeNutritionFromPer100g(
                safeGrams,
                d.kcal_per_100g,
                d.protein_per_100g,
                d.carbs_per_100g,
                d.fat_per_100g,
              ),
            }
          : d,
      ),
    );
  }

  function updateDishName(uid: string, name: string) {
    setDishes((prev) => prev.map((d) => (d.uid === uid ? { ...d, name } : d)));
  }

  function removeDish(uid: string) {
    setDishes((prev) => prev.filter((d) => d.uid !== uid));
  }

  async function handleSaveDishAsPersonalFood(dish: EditableDish) {
    if (!dish.name.trim()) {
      onToast("菜品名称不能为空", "error");
      return;
    }
    try {
      await createFood({
        name: dish.name.trim(),
        category: "常吃菜",
        unit_label: "份",
        default_grams: Math.max(10, dish.estimated_grams),
        kcal_per_100g: dish.kcal_per_100g,
        protein_per_100g: dish.protein_per_100g,
        carbs_per_100g: dish.carbs_per_100g,
        fat_per_100g: dish.fat_per_100g,
        photo_path: uploadedPhotoPath,
        source: "ai_saved",
      });
      setDishes((prev) =>
        prev.map((d) => (d.uid === dish.uid ? { ...d, savedToPersonal: true } : d)),
      );
      onToast(`已存入常吃菜：${dish.name}`);
      void refreshTemplatesAndPersonal();
    } catch (err) {
      onToast(formatApiError(err, "存为常吃菜失败"), "error");
    }
  }

  async function handleConfirmAiMeal() {
    const validDishes = dishes.filter((d) => d.name.trim().length > 0 && d.estimated_grams > 0);
    if (validDishes.length === 0) {
      onToast("请保留至少一道克重 > 0 的菜品", "error");
      return;
    }
    setSubmittingMeal(true);
    try {
      const items: MealItemInput[] = validDishes.map((d) => ({
        name: d.name.trim(),
        grams: d.estimated_grams,
        kcal_per_100g: d.kcal_per_100g,
        protein_per_100g: d.protein_per_100g,
        carbs_per_100g: d.carbs_per_100g,
        fat_per_100g: d.fat_per_100g,
      }));
      await createMeal({
        date: selectedDate,
        meal_type: mealType,
        note: mealNote.trim() || undefined,
        photo_path: uploadedPhotoPath,
        ai_prompt: analyzedPrompt || undefined,
        items,
      });
      onToast(`已记入${MEAL_TYPE_LABELS[mealType]}`);
      onMealLogged();
    } catch (err) {
      onToast(formatApiError(err, "保存饮食记录失败"), "error");
    } finally {
      setSubmittingMeal(false);
    }
  }

  async function handleSaveAiAsTemplate(e: FormEvent) {
    e.preventDefault();
    const cleanName = saveTemplateName.trim();
    if (!cleanName) {
      onToast("请输入套餐名称", "error");
      return;
    }
    const validDishes = dishes.filter((d) => d.name.trim().length > 0 && d.estimated_grams > 0);
    if (validDishes.length === 0) {
      onToast("套餐内至少需要一道菜品", "error");
      return;
    }
    setSavingTemplateFromAi(true);
    try {
      await createTemplate({
        name: cleanName,
        note: mealNote.trim() || undefined,
        items: validDishes.map((d) => ({
          name: d.name.trim(),
          grams: d.estimated_grams,
          kcal_per_100g: d.kcal_per_100g,
          protein_per_100g: d.protein_per_100g,
          carbs_per_100g: d.carbs_per_100g,
          fat_per_100g: d.fat_per_100g,
        })),
      });
      onToast(`已保存套餐「${cleanName}」`);
      setShowSaveAsTemplate(false);
      setSaveTemplateName("");
      void refreshTemplatesAndPersonal();
    } catch (err) {
      onToast(formatApiError(err, "保存套餐失败"), "error");
    } finally {
      setSavingTemplateFromAi(false);
    }
  }

  const aiTotalNutrition = sumNutrition(dishes.map((d) => d.nutrition));

  // -------------------------------------------------------------------------
  // Mode 2: Templates & Personal Frequent Foods
  // -------------------------------------------------------------------------
  const [templates, setTemplates] = useState<MealTemplate[]>([]);
  const [personalFoods, setPersonalFoods] = useState<FoodItem[]>([]);
  const [loadingPersonal, setLoadingPersonal] = useState(false);

  const [loggingQuick, setLoggingQuick] = useState(false);
  const { matching, general, other } = groupTemplates(templates, mealType);

  // New Template builder form
  const [showNewTemplateForm, setShowNewTemplateForm] = useState(false);
  const [newTplName, setNewTplName] = useState("");
  const [newTplNote, setNewTplNote] = useState("");
  const [newTplItems, setNewTplItems] = useState<MealItemInput[]>([]);
  const [tplDraftName, setTplDraftName] = useState("");
  const [tplDraftGrams, setTplDraftGrams] = useState("150");
  const [tplDraftKcal100, setTplDraftKcal100] = useState("130");
  const [tplDraftP100, setTplDraftP100] = useState("8");
  const [tplDraftC100, setTplDraftC100] = useState("15");
  const [tplDraftF100, setTplDraftF100] = useState("4");
  const [creatingTemplate, setCreatingTemplate] = useState(false);

  // New Personal Food quick form
  const [showNewPersonalFood, setShowNewPersonalFood] = useState(false);
  const [pfName, setPfName] = useState("");
  const [pfGrams, setPfGrams] = useState("150");
  const [pfKcal100, setPfKcal100] = useState("120");
  const [pfP100, setPfP100] = useState("8");
  const [pfC100, setPfC100] = useState("12");
  const [pfF100, setPfF100] = useState("4");
  const [creatingPersonalFood, setCreatingPersonalFood] = useState(false);

  const refreshTemplatesAndPersonal = useCallback(async () => {
    setLoadingPersonal(true);
    try {
      const [tpls, foodsRes] = await Promise.all([listTemplates(), searchFoods("", "personal")]);
      setTemplates(tpls);
      const sortedPersonal = [...foodsRes.personal].sort((a, b) => {
        if (a.is_favorite !== b.is_favorite) {
          return a.is_favorite ? -1 : 1;
        }
        return b.use_count - a.use_count;
      });
      setPersonalFoods(sortedPersonal);
    } catch (err) {
      onToast(formatApiError(err, "加载常吃与套餐失败"), "error");
    } finally {
      setLoadingPersonal(false);
    }
  }, [onToast]);

  useEffect(() => {
    if (mode === "templates") {
      void refreshTemplatesAndPersonal();
    }
  }, [mode, refreshTemplatesAndPersonal]);

  async function handleQuickLogTemplate(tpl: MealTemplate, multiplier: number) {
    setLoggingQuick(true);
    try {
      await logTemplate(tpl.id, { date: selectedDate, meal_type: mealType, multiplier });
      onToast(`已记入${MEAL_TYPE_LABELS[mealType]}`);
      onMealLogged();
    } catch (err) {
      onToast(formatApiError(err, "记录失败"), "error");
    } finally {
      setLoggingQuick(false);
    }
  }

  function handleAddDraftItemToTemplate() {
    const cleanName = tplDraftName.trim();
    const grams = Number.parseFloat(tplDraftGrams);
    const kcal = Number.parseFloat(tplDraftKcal100);
    if (!cleanName || !Number.isFinite(grams) || grams <= 0 || !Number.isFinite(kcal)) {
      onToast("请填写有效的菜品名、克重与每100g热量", "error");
      return;
    }
    setNewTplItems((prev) => [
      ...prev,
      {
        name: cleanName,
        grams: round1(grams),
        kcal_per_100g: round1(Math.max(0, kcal)),
        protein_per_100g: round1(Math.max(0, Number.parseFloat(tplDraftP100) || 0)),
        carbs_per_100g: round1(Math.max(0, Number.parseFloat(tplDraftC100) || 0)),
        fat_per_100g: round1(Math.max(0, Number.parseFloat(tplDraftF100) || 0)),
      },
    ]);
    setTplDraftName("");
  }

  function handlePickFoodIntoTemplate(food: FoodItem | BuiltinFood) {
    setNewTplItems((prev) => [
      ...prev,
      {
        name: food.name,
        grams: food.default_grams,
        kcal_per_100g: food.kcal_per_100g,
        protein_per_100g: food.protein_per_100g,
        carbs_per_100g: food.carbs_per_100g,
        fat_per_100g: food.fat_per_100g,
      },
    ]);
  }

  async function handleCreateTemplateSubmit(e: FormEvent) {
    e.preventDefault();
    if (!newTplName.trim()) {
      onToast("请输入套餐名称", "error");
      return;
    }
    if (newTplItems.length === 0) {
      onToast("请至少向套餐添加一道菜品", "error");
      return;
    }
    setCreatingTemplate(true);
    try {
      await createTemplate({
        name: newTplName.trim(),
        note: newTplNote.trim() || undefined,
        items: newTplItems,
      });
      onToast(`已新建套餐「${newTplName.trim()}」`);
      setNewTplName("");
      setNewTplNote("");
      setNewTplItems([]);
      setShowNewTemplateForm(false);
      await refreshTemplatesAndPersonal();
    } catch (err) {
      onToast(formatApiError(err, "新建套餐失败"), "error");
    } finally {
      setCreatingTemplate(false);
    }
  }

  async function handleDeleteTemplate(id: string) {
    try {
      await deleteTemplate(id);
      onToast("已删除套餐");
      await refreshTemplatesAndPersonal();
    } catch (err) {
      onToast(formatApiError(err, "删除套餐失败"), "error");
    }
  }

  async function handleCreatePersonalFoodSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanName = pfName.trim();
    const grams = Number.parseFloat(pfGrams);
    const kcal = Number.parseFloat(pfKcal100);
    if (!cleanName || !Number.isFinite(grams) || grams <= 0 || !Number.isFinite(kcal)) {
      onToast("请填写菜品名、默认克重与每100g热量", "error");
      return;
    }
    setCreatingPersonalFood(true);
    try {
      await createFood({
        name: cleanName,
        category: "常吃菜",
        unit_label: "份",
        default_grams: round1(grams),
        kcal_per_100g: round1(Math.max(0, kcal)),
        protein_per_100g: round1(Math.max(0, Number.parseFloat(pfP100) || 0)),
        carbs_per_100g: round1(Math.max(0, Number.parseFloat(pfC100) || 0)),
        fat_per_100g: round1(Math.max(0, Number.parseFloat(pfF100) || 0)),
        is_favorite: true,
        source: "manual",
      });
      onToast(`已新增常吃菜「${cleanName}」`);
      setPfName("");
      setShowNewPersonalFood(false);
      await refreshTemplatesAndPersonal();
    } catch (err) {
      onToast(formatApiError(err, "新增常吃菜失败"), "error");
    } finally {
      setCreatingPersonalFood(false);
    }
  }

  async function handleToggleFavorite(food: FoodItem) {
    try {
      await updateFood(food.id, { is_favorite: !food.is_favorite });
      await refreshTemplatesAndPersonal();
    } catch (err) {
      onToast(formatApiError(err, "更新收藏状态失败"), "error");
    }
  }

  async function handleQuickLogPersonalFood(food: FoodItem, grams: number) {
    setLoggingQuick(true);
    try {
      await createMeal({
        date: selectedDate,
        meal_type: mealType,
        items: [
          {
            name: food.name,
            grams: round1(grams),
            kcal_per_100g: food.kcal_per_100g,
            protein_per_100g: food.protein_per_100g,
            carbs_per_100g: food.carbs_per_100g,
            fat_per_100g: food.fat_per_100g,
          },
        ],
        source_food_ids: [food.id],
      });
      onToast(`已记入「${food.name}」${round1(grams)}g`);
      onMealLogged();
    } catch (err) {
      onToast(formatApiError(err, "记录失败"), "error");
    } finally {
      setLoggingQuick(false);
    }
  }

  async function handleDeletePersonalFood(id: string) {
    try {
      await deleteFood(id);
      onToast("已删除常吃菜");
      await refreshTemplatesAndPersonal();
    } catch (err) {
      onToast(formatApiError(err, "删除失败"), "error");
    }
  }

  // -------------------------------------------------------------------------
  // Mode 3: Food Library Search & Manual Entry
  // -------------------------------------------------------------------------
  const [searchQuery, setSearchQuery] = useState("");
  const [libPersonal, setLibPersonal] = useState<FoodItem[]>([]);
  const [libBuiltin, setLibBuiltin] = useState<BuiltinFood[]>([]);
  const [searchingLib, setSearchingLib] = useState(false);

  const [selectedLibItem, setSelectedLibItem] = useState<SelectedLibraryItem | null>(null);
  const [selectedLibGrams, setSelectedLibGrams] = useState<number>(150);
  const [alsoSaveBuiltinToPersonal, setAlsoSaveBuiltinToPersonal] = useState(false);
  const [loggingLibItem, setLoggingLibItem] = useState(false);

  // Manual entry state
  const [manualExpanded, setManualExpanded] = useState(false);
  const [manualBasis, setManualBasis] = useState<"total" | "per100g">("total");
  const [manualName, setManualName] = useState("");
  const [manualGrams, setManualGrams] = useState("150");
  const [manualKcal, setManualKcal] = useState("");
  const [manualProtein, setManualProtein] = useState("");
  const [manualCarbs, setManualCarbs] = useState("");
  const [manualFat, setManualFat] = useState("");
  const [manualSaveToPersonal, setManualSaveToPersonal] = useState(false);
  const [loggingManual, setLoggingManual] = useState(false);

  useEffect(() => {
    if (mode !== "library") {
      return;
    }
    let cancelled = false;
    setSearchingLib(true);
    const timer = window.setTimeout(() => {
      searchFoods(searchQuery, "all")
        .then((res) => {
          if (!cancelled) {
            setLibPersonal(res.personal);
            setLibBuiltin(res.builtin);
          }
        })
        .catch(() => {
          // Keep existing list on transient error.
        })
        .finally(() => {
          if (!cancelled) {
            setSearchingLib(false);
          }
        });
    }, 160);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mode, searchQuery]);

  function selectPersonalForLog(item: FoodItem) {
    setSelectedLibItem({
      key: `p-${item.id}`,
      source: "personal",
      personalId: item.id,
      name: item.name,
      category: item.category,
      unitLabel: item.unit_label,
      defaultGrams: item.default_grams,
      kcalPer100g: item.kcal_per_100g,
      proteinPer100g: item.protein_per_100g,
      carbsPer100g: item.carbs_per_100g,
      fatPer100g: item.fat_per_100g,
    });
    setSelectedLibGrams(item.default_grams);
    setAlsoSaveBuiltinToPersonal(false);
  }

  function selectBuiltinForLog(item: BuiltinFood) {
    setSelectedLibItem({
      key: `b-${item.id}`,
      source: "builtin",
      name: item.name,
      category: item.category,
      unitLabel: item.unit_label,
      defaultGrams: item.default_grams,
      kcalPer100g: item.kcal_per_100g,
      proteinPer100g: item.protein_per_100g,
      carbsPer100g: item.carbs_per_100g,
      fatPer100g: item.fat_per_100g,
    });
    setSelectedLibGrams(item.default_grams);
    setAlsoSaveBuiltinToPersonal(false);
  }

  async function handleConfirmLibraryLog() {
    if (!selectedLibItem || selectedLibGrams <= 0) {
      return;
    }
    setLoggingLibItem(true);
    try {
      const sourceFoodIds: string[] = [];
      if (selectedLibItem.source === "personal" && selectedLibItem.personalId) {
        sourceFoodIds.push(selectedLibItem.personalId);
      } else if (selectedLibItem.source === "builtin" && alsoSaveBuiltinToPersonal) {
        const saved = await createFood({
          name: selectedLibItem.name,
          category: selectedLibItem.category,
          unit_label: selectedLibItem.unitLabel,
          default_grams: round1(selectedLibGrams),
          kcal_per_100g: selectedLibItem.kcalPer100g,
          protein_per_100g: selectedLibItem.proteinPer100g,
          carbs_per_100g: selectedLibItem.carbsPer100g,
          fat_per_100g: selectedLibItem.fatPer100g,
          source: "builtin",
        });
        sourceFoodIds.push(saved.id);
      }

      await createMeal({
        date: selectedDate,
        meal_type: mealType,
        items: [
          {
            name: selectedLibItem.name,
            grams: round1(selectedLibGrams),
            kcal_per_100g: selectedLibItem.kcalPer100g,
            protein_per_100g: selectedLibItem.proteinPer100g,
            carbs_per_100g: selectedLibItem.carbsPer100g,
            fat_per_100g: selectedLibItem.fatPer100g,
          },
        ],
        source_food_ids: sourceFoodIds.length > 0 ? sourceFoodIds : undefined,
      });

      onToast(`已记入${MEAL_TYPE_LABELS[mealType]}`);
      onMealLogged();
    } catch (err) {
      onToast(formatApiError(err, "记录食物失败"), "error");
    } finally {
      setLoggingLibItem(false);
    }
  }

  async function handleManualSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanName = manualName.trim();
    const grams = Number.parseFloat(manualGrams);
    const rawKcal = Number.parseFloat(manualKcal);
    if (!cleanName) {
      onToast("请输入食物名称", "error");
      return;
    }
    if (!Number.isFinite(grams) || grams <= 0) {
      onToast("请输入大于 0 的克重", "error");
      return;
    }
    if (!Number.isFinite(rawKcal) || rawKcal < 0) {
      onToast("请输入有效的热量数值", "error");
      return;
    }

    const rawP = Math.max(0, Number.parseFloat(manualProtein) || 0);
    const rawC = Math.max(0, Number.parseFloat(manualCarbs) || 0);
    const rawF = Math.max(0, Number.parseFloat(manualFat) || 0);

    const factor = manualBasis === "total" ? 100 / grams : 1;
    const kcalPer100g = round1(rawKcal * factor);
    const proteinPer100g = round1(rawP * factor);
    const carbsPer100g = round1(rawC * factor);
    const fatPer100g = round1(rawF * factor);

    setLoggingManual(true);
    try {
      const sourceFoodIds: string[] = [];
      if (manualSaveToPersonal) {
        const saved = await createFood({
          name: cleanName,
          category: "手动录入",
          unit_label: "份",
          default_grams: round1(grams),
          kcal_per_100g: kcalPer100g,
          protein_per_100g: proteinPer100g,
          carbs_per_100g: carbsPer100g,
          fat_per_100g: fatPer100g,
          source: "manual",
        });
        sourceFoodIds.push(saved.id);
      }

      await createMeal({
        date: selectedDate,
        meal_type: mealType,
        items: [
          {
            name: cleanName,
            grams: round1(grams),
            kcal_per_100g: kcalPer100g,
            protein_per_100g: proteinPer100g,
            carbs_per_100g: carbsPer100g,
            fat_per_100g: fatPer100g,
          },
        ],
        source_food_ids: sourceFoodIds.length > 0 ? sourceFoodIds : undefined,
      });

      onToast(`已手动记入「${cleanName}」`);
      onMealLogged();
    } catch (err) {
      onToast(formatApiError(err, "手动记录失败"), "error");
    } finally {
      setLoggingManual(false);
    }
  }

  function templateList(items: MealTemplate[]) {
    return (
      <ul className="inset-list">
        {items.map((item) => (
          <TemplateRow
            key={item.id}
            item={item}
            logging={loggingQuick}
            onLog={handleQuickLogTemplate}
            onDelete={handleDeleteTemplate}
          />
        ))}
      </ul>
    );
  }

  const busy = analyzing || refining || compressing || submittingMeal;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="segments" role="group" aria-label="餐别">
        {MEAL_TYPE_ORDER.map((slot) => (
          <button
            key={slot}
            type="button"
            aria-pressed={mealType === slot}
            onClick={() => setMealType(slot)}
          >
            {MEAL_TYPE_LABELS[slot]}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-5 px-1 text-sm" role="group" aria-label="记录方式">
        {modes.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={mode === id}
            onClick={() => setMode(id)}
            className="min-h-11 border-b-2 border-transparent text-[var(--cal-ink-secondary)] aria-pressed:border-current aria-pressed:font-semibold aria-pressed:text-[var(--cal-ink)]"
          >
            {label}
          </button>
        ))}
      </div>

      {mode === "ai" && (
        <div className="space-y-4">
          <form
            onSubmit={handleAnalyze}
            className="surface p-3 focus-within:ring-1 focus-within:ring-[var(--cal-exercise)]"
          >
            <textarea
              rows={3}
              value={textDescription}
              disabled={busy}
              aria-label="饮食描述"
              placeholder="拍张照片，或输入吃了什么…"
              onChange={(e) => setTextDescription(e.target.value)}
              className="composer-input block w-full resize-none p-2 leading-relaxed placeholder:text-[var(--cal-ink-muted)]"
            />
            {previewUrl && (
              <div className="relative m-2 w-fit">
                <img src={previewUrl} alt="餐食" className="size-16 rounded-xl object-cover" />
                <button
                  type="button"
                  className="icon-button absolute -top-4 -right-4"
                  disabled={busy}
                  aria-label="移除照片"
                  onClick={() => {
                    setCompressedFile(null);
                    resetResult();
                  }}
                >
                  <X className="size-6 rounded-full bg-[var(--cal-ink)] p-1 text-[var(--cal-surface)]" />
                </button>
              </div>
            )}
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFilePicked}
              className="hidden"
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              onChange={handleFilePicked}
              className="hidden"
            />
            <div className="flex items-center">
              <button
                type="button"
                className="icon-button"
                disabled={busy}
                aria-label="拍照"
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera size={22} />
              </button>
              <button
                type="button"
                className="icon-button"
                disabled={busy}
                aria-label="从相册选择"
                onClick={() => galleryInputRef.current?.click()}
              >
                <ImagePlus size={21} />
              </button>
              <button
                type="submit"
                className="primary ml-auto"
                disabled={busy || (!compressedFile && !textDescription.trim())}
              >
                {analyzing ? "分析中…" : "分析"}
              </button>
            </div>
          </form>
          {(!aiConfigured || aiFallbackMessage) && (
            <p role="status" className="px-2 text-sm text-[var(--cal-ink-secondary)]">
              {aiFallbackMessage ?? "请先在设置中启用 AI"}
            </p>
          )}

          {dishes.length > 0 && (
            <section className="surface p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--cal-border)] pb-3">
                <div>
                  <h2 className="text-base font-semibold tracking-tight">分析结果</h2>
                  {overallNote && (
                    <p className="mt-0.5 text-xs text-[var(--cal-ink-secondary)]">{overallNote}</p>
                  )}
                </div>

                <div className="text-right tabular-nums">
                  <span className="text-lg font-semibold text-[var(--cal-ink)]">
                    {formatKcal(aiTotalNutrition.kcal)} kcal
                  </span>
                  <p className="text-xs text-[var(--cal-ink-secondary)]">
                    蛋白 {formatGrams(aiTotalNutrition.protein_g)}g · 碳水{" "}
                    {formatGrams(aiTotalNutrition.carbs_g)}g · 脂肪{" "}
                    {formatGrams(aiTotalNutrition.fat_g)}g
                  </p>
                </div>
              </div>

              <fieldset disabled={busy} className="min-w-0 space-y-3">
                {dishes.map((dish) => {
                  const sliderMax = Math.max(
                    600,
                    Math.ceil((dish.estimated_grams * 1.6) / 50) * 50,
                  );

                  return (
                    <div key={dish.uid} className="border-b border-[var(--cal-border)] py-3">
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <input
                            type="text"
                            aria-label="菜名"
                            value={dish.name}
                            onChange={(e) => updateDishName(dish.uid, e.target.value)}
                            className="min-w-0 flex-1 rounded border border-transparent bg-transparent py-0.5 text-sm font-medium text-[var(--cal-ink)] hover:border-[var(--cal-border)] focus:border-[var(--cal-ink-secondary)] focus:bg-[var(--cal-surface)]"
                          />
                          {dish.confidence && (
                            <span className="shrink-0 rounded-full bg-[var(--cal-surface-muted)] px-2 py-1 text-xs text-[var(--cal-ink-secondary)]">
                              {dish.confidence.toLowerCase() === "high"
                                ? "估算较准"
                                : dish.confidence.toLowerCase() === "low"
                                  ? "估值偏粗"
                                  : "估值中等"}
                            </span>
                          )}
                        </div>
                        <div className="flex">
                          <button
                            type="button"
                            className="icon-button"
                            disabled={dish.savedToPersonal}
                            aria-label={dish.savedToPersonal ? "已存为常吃" : "存为常吃"}
                            onClick={() => void handleSaveDishAsPersonalFood(dish)}
                          >
                            {dish.savedToPersonal ? (
                              <Check size={18} />
                            ) : (
                              <BookmarkPlus size={18} />
                            )}
                          </button>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label="移除菜品"
                            onClick={() => removeDish(dish.uid)}
                          >
                            <Trash2 size={17} />
                          </button>
                        </div>
                      </div>

                      {dish.notes && (
                        <p className="mt-1 px-1.5 text-xs text-[var(--cal-ink-muted)]">
                          {dish.notes}（{formatKcal(dish.kcal_per_100g)} kcal/100g）
                        </p>
                      )}

                      {/* Grams */}
                      <div className="mt-2.5 flex items-center gap-3 px-1.5">
                        <input
                          type="range"
                          aria-label="克重"
                          min={0}
                          max={sliderMax}
                          step={5}
                          value={Math.min(sliderMax, dish.estimated_grams)}
                          onChange={(e) =>
                            updateDishGrams(dish.uid, Number.parseFloat(e.target.value))
                          }
                          className="cal-slider flex-1"
                        />

                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            max={3000}
                            step={5}
                            aria-label="克重 (g)"
                            value={dish.estimated_grams}
                            onChange={(e) =>
                              updateDishGrams(dish.uid, Number.parseFloat(e.target.value))
                            }
                            className="w-20 rounded-lg bg-[var(--cal-surface-muted)] px-2 py-1 text-right text-xs font-medium tabular-nums text-[var(--cal-ink)]"
                          />
                          <span className="text-xs text-[var(--cal-ink-muted)]">g</span>
                        </div>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--cal-ink-secondary)]">
                        <span>
                          蛋白 {formatGrams(dish.nutrition.protein_g)}g · 碳水{" "}
                          {formatGrams(dish.nutrition.carbs_g)}g · 脂肪{" "}
                          {formatGrams(dish.nutrition.fat_g)}g
                        </span>
                        <strong>{formatKcal(dish.nutrition.kcal)} kcal</strong>
                      </div>
                    </div>
                  );
                })}
              </fieldset>

              {/* One-sentence AI Refinement */}
              <form
                onSubmit={(e) => void handleRefineDishes(e)}
                className="mt-4 flex gap-2 rounded-xl bg-[var(--cal-surface-muted)] p-1.5"
              >
                <input
                  type="text"
                  value={refinementNote}
                  onChange={(e) => setRefinementNote(e.target.value)}
                  placeholder="补充说明，如鸡腿去皮"
                  className="min-w-0 flex-1 bg-transparent px-2 py-1 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)]"
                />
                <button
                  type="submit"
                  disabled={busy || !refinementNote.trim()}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--cal-surface-muted)] px-3 py-1.5 text-sm font-medium text-[var(--cal-ink)] hover:bg-[var(--cal-surface-muted)] disabled:opacity-45"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refining ? "animate-spin" : ""}`} />
                  <span>{refining ? "重估中…" : "重估"}</span>
                </button>
              </form>

              <div className="mt-3">
                <input
                  type="text"
                  value={mealNote}
                  onChange={(e) => setMealNote(e.target.value)}
                  placeholder="本餐备注（可选）"
                  className="w-full rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)]"
                />
              </div>

              {/* Save as Template Inline Drawer */}
              {showSaveAsTemplate && (
                <form
                  onSubmit={(e) => void handleSaveAiAsTemplate(e)}
                  className="mt-3 flex flex-wrap items-center gap-2"
                >
                  <input
                    type="text"
                    value={saveTemplateName}
                    onChange={(e) => setSaveTemplateName(e.target.value)}
                    placeholder="套餐名称"
                    className="min-w-0 flex-1 rounded-lg bg-[var(--cal-surface-muted)] px-2.5 py-1.5 text-xs text-[var(--cal-ink)]"
                  />
                  <button
                    type="submit"
                    disabled={busy || savingTemplateFromAi}
                    className="rounded-md bg-[var(--cal-ink)] px-3 py-1.5 text-sm font-medium text-[var(--cal-surface)]"
                  >
                    {savingTemplateFromAi ? "保存中…" : "保存套餐"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSaveAsTemplate(false)}
                    className="rounded-lg bg-[var(--cal-surface-muted)] px-2.5 py-1.5 text-xs text-[var(--cal-ink-secondary)]"
                  >
                    取消
                  </button>
                </form>
              )}

              {/* Primary Action Bar */}
              <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowSaveAsTemplate((v) => !v)}
                  className="rounded-full bg-[var(--cal-surface-muted)] px-3.5 py-2.5 text-sm font-medium text-[var(--cal-ink)] hover:bg-[var(--cal-surface-muted)]"
                >
                  存为套餐
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmAiMeal()}
                  className="rounded-full bg-[var(--cal-ink)] px-5 py-2.5 text-sm font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
                >
                  {submittingMeal ? "记录中…" : `记入${MEAL_TYPE_LABELS[mealType]}`}
                </button>
              </div>
            </section>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* MODE 2: TEMPLATES & FREQUENT PERSONAL FOODS                         */}
      {/* =================================================================== */}
      {mode === "templates" && (
        <div className="space-y-4">
          <section key={mealType} className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <h2 className="font-semibold">{matching.length ? "本餐常用" : "套餐"}</h2>
              <button
                type="button"
                aria-expanded={showNewTemplateForm}
                aria-label="新增套餐"
                onClick={() => setShowNewTemplateForm((v) => !v)}
                className="inline-flex min-h-11 items-center gap-1 text-sm"
              >
                {!showNewTemplateForm && <Plus size={16} />}
                {showNewTemplateForm ? "收起" : "新增"}
              </button>
            </div>

            {showNewTemplateForm && (
              <form onSubmit={handleCreateTemplateSubmit} className="surface space-y-3 p-4">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={newTplName}
                    onChange={(e) => setNewTplName(e.target.value)}
                    placeholder="套餐名称"
                    className="rounded-lg bg-[var(--cal-surface-muted)] px-3 py-2 text-sm text-[var(--cal-ink)]"
                  />
                  <input
                    type="text"
                    value={newTplNote}
                    onChange={(e) => setNewTplNote(e.target.value)}
                    placeholder="备注（可选）"
                    className="rounded-lg bg-[var(--cal-surface-muted)] px-3 py-2 text-sm text-[var(--cal-ink)]"
                  />
                </div>

                {personalFoods.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-[var(--cal-ink-muted)]">常吃菜</span>
                    {personalFoods.slice(0, 8).map((pf) => (
                      <button
                        key={pf.id}
                        type="button"
                        onClick={() => handlePickFoodIntoTemplate(pf)}
                        className="rounded border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-0.5 text-xs text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
                      >
                        + {pf.name}
                      </button>
                    ))}
                  </div>
                )}

                <DishFields
                  fields={[
                    ["菜名", tplDraftName, setTplDraftName],
                    ["份量 (g)", tplDraftGrams, setTplDraftGrams],
                    ["热量 (kcal/100g)", tplDraftKcal100, setTplDraftKcal100],
                    ["蛋白质 (g/100g)", tplDraftP100, setTplDraftP100],
                    ["碳水 (g/100g)", tplDraftC100, setTplDraftC100],
                    ["脂肪 (g/100g)", tplDraftF100, setTplDraftF100],
                  ]}
                />
                <button
                  type="button"
                  className="min-h-10 text-sm font-medium"
                  onClick={handleAddDraftItemToTemplate}
                >
                  ＋ 添加菜品
                </button>

                {newTplItems.length > 0 && (
                  <ul className="divide-y divide-[var(--cal-border)] rounded-lg bg-[var(--cal-surface-muted)] px-3 py-1.5 text-xs">
                    {newTplItems.map((it, idx) => {
                      const n = computeNutritionFromPer100g(
                        it.grams,
                        it.kcal_per_100g,
                        it.protein_per_100g,
                        it.carbs_per_100g,
                        it.fat_per_100g,
                      );
                      return (
                        <li
                          key={`${it.name}-${idx}`}
                          className="flex items-center justify-between py-1.5"
                        >
                          <span className="tabular-nums">
                            {it.name} · {it.grams}g（{formatKcal(n.kcal)} kcal）
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setNewTplItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-[var(--cal-ink-muted)] hover:text-[var(--cal-over)]"
                          >
                            移除
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewTemplateForm(false)}
                    className="rounded-lg bg-[var(--cal-surface-muted)] px-3 py-1.5 text-xs text-[var(--cal-ink-secondary)]"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={creatingTemplate}
                    className="rounded-md bg-[var(--cal-ink)] px-3.5 py-1.5 text-sm font-medium text-[var(--cal-surface)]"
                  >
                    {creatingTemplate ? "保存中…" : "保存套餐"}
                  </button>
                </div>
              </form>
            )}

            {loadingPersonal && !templates.length && <p className="quiet">加载中…</p>}
            {!loadingPersonal && !templates.length && !showNewTemplateForm && (
              <p className="quiet">暂无套餐</p>
            )}
            {matching.length > 0 && templateList(matching)}
            {general.length > 0 && (
              <>
                {matching.length > 0 && <h3 className="quiet pt-2">通用套餐</h3>}
                {templateList(general)}
              </>
            )}
            {other.length > 0 && (
              <details>
                <summary className="quiet cursor-pointer py-3">其他套餐 · {other.length}</summary>
                {templateList(other)}
              </details>
            )}
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <h2 className="font-semibold">常吃菜</h2>
              <button
                type="button"
                aria-expanded={showNewPersonalFood}
                aria-label="新增常吃菜"
                onClick={() => setShowNewPersonalFood((v) => !v)}
                className="inline-flex min-h-11 items-center gap-1 text-sm"
              >
                {!showNewPersonalFood && <Plus size={16} />}
                {showNewPersonalFood ? "收起" : "新增"}
              </button>
            </div>
            {showNewPersonalFood && (
              <form onSubmit={handleCreatePersonalFoodSubmit} className="surface space-y-4 p-4">
                <DishFields
                  fields={[
                    ["菜名", pfName, setPfName],
                    ["份量 (g)", pfGrams, setPfGrams],
                    ["热量 (kcal/100g)", pfKcal100, setPfKcal100],
                    ["蛋白质 (g/100g)", pfP100, setPfP100],
                    ["碳水 (g/100g)", pfC100, setPfC100],
                    ["脂肪 (g/100g)", pfF100, setPfF100],
                  ]}
                />
                <button type="submit" disabled={creatingPersonalFood} className="primary w-full">
                  {creatingPersonalFood ? "保存中…" : "保存"}
                </button>
              </form>
            )}
            {!personalFoods.length && !loadingPersonal && !showNewPersonalFood && (
              <p className="quiet">暂无常吃菜</p>
            )}
            <ul className="inset-list" key={mealType}>
              {personalFoods.map((item) => (
                <PersonalFoodRow
                  key={item.id}
                  item={item}
                  logging={loggingQuick}
                  onLog={handleQuickLogPersonalFood}
                  onDelete={handleDeletePersonalFood}
                  onFavorite={handleToggleFavorite}
                />
              ))}
            </ul>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODE 3: BUILT-IN + PERSONAL LIBRARY SEARCH & MANUAL ENTRY           */}
      {/* =================================================================== */}
      {mode === "library" && (
        <div className="space-y-4">
          <section className="surface p-4">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--cal-ink-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索食物"
                className="w-full rounded-xl bg-[var(--cal-surface-muted)] py-2.5 pr-3 pl-9 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)]"
              />
            </div>

            {/* Active Selected Food Precision Logger */}
            {selectedLibItem && (
              <div className="mt-3.5 border-b border-[var(--cal-border)] pb-3">
                {(() => {
                  const computed = computeNutritionFromPer100g(
                    selectedLibGrams,
                    selectedLibItem.kcalPer100g,
                    selectedLibItem.proteinPer100g,
                    selectedLibItem.carbsPer100g,
                    selectedLibItem.fatPer100g,
                  );

                  return (
                    <>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div>
                          <span className="text-sm font-semibold text-[var(--cal-ink)]">
                            {selectedLibItem.name}
                          </span>
                          <span className="ml-2 text-xs text-[var(--cal-ink-secondary)] tabular-nums">
                            默认 1{selectedLibItem.unitLabel} ≈ {selectedLibItem.defaultGrams}g（
                            {formatKcal(selectedLibItem.kcalPer100g)} kcal/100g）
                          </span>
                        </div>
                        <span className="text-base font-semibold tabular-nums text-[var(--cal-ink)]">
                          {formatKcal(computed.kcal)} kcal
                        </span>
                      </div>

                      <div className="mt-2.5 flex items-center gap-3">
                        <input
                          type="range"
                          aria-label="克重"
                          min={5}
                          max={Math.max(600, selectedLibItem.defaultGrams * 3)}
                          step={5}
                          value={selectedLibGrams}
                          onChange={(e) =>
                            setSelectedLibGrams(Number.parseFloat(e.target.value) || 0)
                          }
                          className="cal-slider flex-1"
                        />
                        <input
                          type="number"
                          min={1}
                          max={3000}
                          step={5}
                          aria-label="克重 (g)"
                          value={selectedLibGrams}
                          onChange={(e) =>
                            setSelectedLibGrams(Number.parseFloat(e.target.value) || 0)
                          }
                          className="w-20 rounded-lg bg-[var(--cal-surface-muted)] px-2 py-1 text-right text-xs font-medium tabular-nums"
                        />
                        <span className="text-xs text-[var(--cal-ink-muted)]">g</span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                        {[50, 100, selectedLibItem.defaultGrams, 200, 300]
                          .filter((v, idx, arr) => arr.indexOf(v) === idx)
                          .map((presetG) => (
                            <button
                              key={presetG}
                              type="button"
                              onClick={() => setSelectedLibGrams(presetG)}
                              className={`rounded border px-2 py-0.5 tabular-nums ${
                                selectedLibGrams === presetG
                                  ? "border-[var(--cal-ink)] bg-[var(--cal-ink)] text-[var(--cal-surface)]"
                                  : "border-[var(--cal-border)] bg-[var(--cal-surface)] text-[var(--cal-ink-secondary)]"
                              }`}
                            >
                              {presetG}g
                            </button>
                          ))}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--cal-border)] pt-2.5">
                        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--cal-ink-secondary)] tabular-nums">
                          <span>
                            蛋白 {formatGrams(computed.protein_g)}g · 碳水{" "}
                            {formatGrams(computed.carbs_g)}g · 脂肪 {formatGrams(computed.fat_g)}g
                          </span>
                          {selectedLibItem.source === "builtin" && (
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--cal-ink)]">
                              <input
                                type="checkbox"
                                checked={alsoSaveBuiltinToPersonal}
                                onChange={(e) => setAlsoSaveBuiltinToPersonal(e.target.checked)}
                                className="accent-[var(--cal-ink)]"
                              />
                              <span>存为常吃</span>
                            </label>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedLibItem(null)}
                            className="rounded-lg bg-[var(--cal-surface-muted)] px-2.5 py-1.5 text-xs text-[var(--cal-ink-secondary)]"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={loggingLibItem}
                            onClick={() => void handleConfirmLibraryLog()}
                            className="rounded-md bg-[var(--cal-ink)] px-3.5 py-1.5 text-sm font-medium text-[var(--cal-surface)]"
                          >
                            {loggingLibItem ? "记入中…" : `记入${MEAL_TYPE_LABELS[mealType]}`}
                          </button>
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>
            )}

            {/* Search Result List */}
            <div className="mt-3 max-h-[40dvh] overflow-y-auto">
              {searchingLib && libPersonal.length === 0 && libBuiltin.length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--cal-ink-muted)]">搜索中…</p>
              ) : libPersonal.length === 0 && libBuiltin.length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--cal-ink-muted)]">未找到食物</p>
              ) : (
                <ul className="divide-y divide-[var(--cal-border)]">
                  {libPersonal.map((item) => (
                    <li key={`p-${item.id}`} className="py-2">
                      <button
                        type="button"
                        onClick={() => selectPersonalForLog(item)}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left hover:bg-[var(--cal-surface-muted)]"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-[var(--cal-ink)]">
                              {item.name}
                            </span>
                            <span className="rounded-full bg-[var(--cal-surface-muted)] px-1.5 py-0.5 text-xs text-[var(--cal-ink-secondary)]">
                              我的常吃
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-[var(--cal-ink-muted)] tabular-nums">
                            {item.default_grams}g
                          </p>
                        </div>
                        <span className="shrink-0 text-xs font-medium tabular-nums text-[var(--cal-ink)]">
                          {formatKcal(item.kcal_per_100g)} kcal/100g
                        </span>
                      </button>
                    </li>
                  ))}

                  {libBuiltin.map((item) => (
                    <li key={`b-${item.id}`} className="py-2">
                      <button
                        type="button"
                        onClick={() => selectBuiltinForLog(item)}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left hover:bg-[var(--cal-surface-muted)]"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-[var(--cal-ink)]">
                              {item.name}
                            </span>
                            <span className="rounded bg-[var(--cal-surface-muted)] px-1.5 py-0.5 text-xs text-[var(--cal-ink-muted)]">
                              {item.category}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-[var(--cal-ink-muted)] tabular-nums">
                            1{item.unit_label} ≈ {item.default_grams}g
                          </p>
                        </div>
                        <span className="shrink-0 text-xs font-medium tabular-nums text-[var(--cal-ink)]">
                          {formatKcal(item.kcal_per_100g)} kcal/100g
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Expandable Manual Entry Form */}
          <section className="surface p-4">
            <button
              type="button"
              onClick={() => setManualExpanded((v) => !v)}
              aria-expanded={manualExpanded}
              className="flex w-full items-center justify-between text-left"
            >
              <div>
                <h2 className="text-base font-semibold tracking-tight">手动输入</h2>
              </div>
              {manualExpanded ? (
                <ChevronUp className="h-4 w-4 text-[var(--cal-ink-muted)]" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[var(--cal-ink-muted)]" />
              )}
            </button>

            {manualExpanded && (
              <form
                onSubmit={(e) => void handleManualSubmit(e)}
                className="mt-4 space-y-3 border-t border-[var(--cal-border)] pt-3.5"
              >
                <div className="segments" role="group" aria-label="热量基准">
                  <button
                    type="button"
                    aria-pressed={manualBasis === "total"}
                    onClick={() => setManualBasis("total")}
                  >
                    本份总量
                  </button>
                  <button
                    type="button"
                    aria-pressed={manualBasis === "per100g"}
                    onClick={() => setManualBasis("per100g")}
                  >
                    每 100g
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="manualName"
                      className="mb-1 block text-xs text-[var(--cal-ink-secondary)]"
                    >
                      食物名称
                    </label>
                    <input
                      id="manualName"
                      type="text"
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      placeholder="如：全麦三明治 / 蛋白棒"
                      className="w-full rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="manualGrams"
                      className="mb-1 block text-xs text-[var(--cal-ink-secondary)]"
                    >
                      食用克重 (g)
                    </label>
                    <input
                      id="manualGrams"
                      type="number"
                      min={1}
                      step="any"
                      value={manualGrams}
                      onChange={(e) => setManualGrams(e.target.value)}
                      className="w-full rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <label
                      htmlFor="manualKcal"
                      className="mb-1 block text-xs text-[var(--cal-ink-secondary)]"
                    >
                      {manualBasis === "total" ? "总热量 (kcal)" : "热量 (kcal/100g)"}
                    </label>
                    <input
                      id="manualKcal"
                      type="number"
                      min={0}
                      step="any"
                      value={manualKcal}
                      onChange={(e) => setManualKcal(e.target.value)}
                      placeholder="必填"
                      className="w-full rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="manualProtein"
                      className="mb-1 block text-xs text-[var(--cal-ink-secondary)]"
                    >
                      {manualBasis === "total" ? "蛋白质 (g, 可选)" : "蛋白 (g/100g)"}
                    </label>
                    <input
                      id="manualProtein"
                      type="number"
                      min={0}
                      step="any"
                      value={manualProtein}
                      onChange={(e) => setManualProtein(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="manualCarbs"
                      className="mb-1 block text-xs text-[var(--cal-ink-secondary)]"
                    >
                      {manualBasis === "total" ? "碳水 (g, 可选)" : "碳水 (g/100g)"}
                    </label>
                    <input
                      id="manualCarbs"
                      type="number"
                      min={0}
                      step="any"
                      value={manualCarbs}
                      onChange={(e) => setManualCarbs(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="manualFat"
                      className="mb-1 block text-xs text-[var(--cal-ink-secondary)]"
                    >
                      {manualBasis === "total" ? "脂肪 (g, 可选)" : "脂肪 (g/100g)"}
                    </label>
                    <input
                      id="manualFat"
                      type="number"
                      min={0}
                      step="any"
                      value={manualFat}
                      onChange={(e) => setManualFat(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--cal-ink)]">
                    <input
                      type="checkbox"
                      checked={manualSaveToPersonal}
                      onChange={(e) => setManualSaveToPersonal(e.target.checked)}
                      className="accent-[var(--cal-ink)]"
                    />
                    <span>存为常吃</span>
                  </label>

                  <button
                    type="submit"
                    disabled={loggingManual}
                    className="rounded-full bg-[var(--cal-ink)] px-4 py-2 text-sm font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
                  >
                    {loggingManual ? "保存中…" : `确认记入${MEAL_TYPE_LABELS[mealType]}`}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
