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
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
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
  formatDateWithWeekday,
  formatFileSize,
  formatGrams,
  formatKcal,
  MEAL_TYPE_LABELS,
  MEAL_TYPE_ORDER,
  round1,
  scaleNutrition,
  sumNutrition,
} from "../utils/format";
import type { FoodLogMode } from "./TodayPage";

interface FoodLogPageProps {
  selectedDate: string;
  initialMode: FoodLogMode;
  initialMealType: MealType;
  onMealLogged: () => void;
  onToast: (message: string, tone?: "default" | "error") => void;
}

interface EditableDish extends AnalyzedDish {
  uid: string;
  baseGrams: number;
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

const MULTIPLIER_OPTIONS = [0.5, 0.75, 1, 1.5] as const;
const PERSONAL_FOOD_MULTIPLIERS = [0.5, 0.75, 1] as const;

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
      baseGrams: grams > 0 ? grams : 100,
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
  initialMode,
  initialMealType,
  onMealLogged,
  onToast,
}: FoodLogPageProps) {
  const [mode, setMode] = useState<FoodLogMode>(initialMode);
  const [mealType, setMealType] = useState<MealType>(initialMealType);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    setMealType(initialMealType);
  }, [initialMealType]);

  // AI availability & fallback banner state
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
  const [compressionStats, setCompressionStats] = useState<{
    originalBytes: number;
    compressedBytes: number;
  } | null>(null);
  const [compressing, setCompressing] = useState(false);

  const [photoHint, setPhotoHint] = useState("");
  const [textDescription, setTextDescription] = useState("");
  const [analyzing, setAnalyzing] = useState(false);

  const [uploadedPhotoPath, setUploadedPhotoPath] = useState<string | undefined>(
    undefined,
  );
  const [overallNote, setOverallNote] = useState("");
  const [modelUsed, setModelUsed] = useState("");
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
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  async function handleFilePicked(e: ChangeEvent<HTMLInputElement>) {
    const rawFile = e.target.files?.[0];
    e.target.value = "";
    if (!rawFile) {
      return;
    }
    setCompressing(true);
    try {
      const jpegFile = await compressImageToJpeg(rawFile, 1024, 0.8);
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
      setCompressedFile(jpegFile);
      setPreviewUrl(URL.createObjectURL(jpegFile));
      setCompressionStats({
        originalBytes: rawFile.size,
        compressedBytes: jpegFile.size,
      });
      setUploadedPhotoPath(undefined);
    } catch (err) {
      onToast(formatApiError(err, "图片压缩失败"), "error");
    } finally {
      setCompressing(false);
    }
  }

  async function handleAnalyzePhoto() {
    if (!compressedFile) {
      onToast("请先拍照或选择一张餐食照片", "error");
      return;
    }
    setAnalyzing(true);
    setAiFallbackMessage(null);
    try {
      const res = await analyzePhoto(compressedFile, photoHint);
      setUploadedPhotoPath(res.photo_path);
      setDishes(normalizeEditableDishes(res.analysis.dishes));
      setOverallNote(res.analysis.overall_note);
      setModelUsed(res.analysis.model_used);
    } catch (err) {
      if (isAiFallbackError(err)) {
        setAiFallbackMessage(err.message);
      } else {
        onToast(formatApiError(err, "AI 识图失败"), "error");
      }
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleAnalyzeText(e: FormEvent) {
    e.preventDefault();
    if (!textDescription.trim()) {
      onToast("请输入一句饮食描述", "error");
      return;
    }
    setAnalyzing(true);
    setAiFallbackMessage(null);
    try {
      const res = await analyzeText(textDescription);
      setDishes(normalizeEditableDishes(res.analysis.dishes));
      setOverallNote(res.analysis.overall_note);
      setModelUsed(res.analysis.model_used);
    } catch (err) {
      if (isAiFallbackError(err)) {
        setAiFallbackMessage(err.message);
      } else {
        onToast(formatApiError(err, "AI 文字解析失败"), "error");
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
    setRefining(true);
    try {
      const priorDishes: AnalyzedDish[] = dishes.map(
        ({ uid: _uid, baseGrams: _base, savedToPersonal: _saved, ...rest }) => rest,
      );
      const res = await refineFood({
        photo_path: uploadedPhotoPath,
        prior_dishes: priorDishes,
        refinement_note: refinementNote.trim(),
      });
      setDishes(normalizeEditableDishes(res.analysis.dishes));
      setOverallNote(res.analysis.overall_note);
      setModelUsed(res.analysis.model_used);
      setRefinementNote("");
      onToast("已按补充说明重估营养数据");
    } catch (err) {
      if (isAiFallbackError(err)) {
        setAiFallbackMessage(err.message);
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
        prev.map((d) =>
          d.uid === dish.uid ? { ...d, savedToPersonal: true } : d,
        ),
      );
      onToast(`已存入常吃菜：${dish.name}`);
      void refreshTemplatesAndPersonal();
    } catch (err) {
      onToast(formatApiError(err, "存为常吃菜失败"), "error");
    }
  }

  async function handleConfirmAiMeal() {
    const validDishes = dishes.filter(
      (d) => d.name.trim().length > 0 && d.estimated_grams > 0,
    );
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
        ai_prompt:
          photoHint.trim() || textDescription.trim() || undefined,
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
      onToast("请输入固定套餐名称", "error");
      return;
    }
    const validDishes = dishes.filter(
      (d) => d.name.trim().length > 0 && d.estimated_grams > 0,
    );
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

  const [templateMultipliers, setTemplateMultipliers] = useState<
    Record<string, number>
  >({});
  const [personalGramsMap, setPersonalGramsMap] = useState<
    Record<string, string>
  >({});
  const [confirmDeleteTplId, setConfirmDeleteTplId] = useState<string | null>(
    null,
  );
  const [confirmDeleteFoodId, setConfirmDeleteFoodId] = useState<string | null>(
    null,
  );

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
      const [tpls, foodsRes] = await Promise.all([
        listTemplates(),
        searchFoods("", "personal"),
      ]);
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

  async function handleQuickLogTemplate(tpl: MealTemplate) {
    const mult = templateMultipliers[tpl.id] ?? 1;
    try {
      await logTemplate(tpl.id, {
        date: selectedDate,
        meal_type: mealType,
        multiplier: mult,
      });
      onToast(
        `已打卡「${tpl.name}」(${mult}x) → ${MEAL_TYPE_LABELS[mealType]}`,
      );
      onMealLogged();
    } catch (err) {
      onToast(formatApiError(err, "套餐打卡失败"), "error");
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
      setConfirmDeleteTplId(null);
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

  async function handleQuickLogPersonalFood(food: FoodItem) {
    const rawGrams = personalGramsMap[food.id];
    const grams =
      rawGrams !== undefined ? Number.parseFloat(rawGrams) : food.default_grams;
    if (!Number.isFinite(grams) || grams <= 0) {
      onToast("请输入有效克重", "error");
      return;
    }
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
      onToast(formatApiError(err, "记录常吃菜失败"), "error");
    }
  }

  async function handleDeletePersonalFood(id: string) {
    try {
      await deleteFood(id);
      setConfirmDeleteFoodId(null);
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

  const [selectedLibItem, setSelectedLibItem] =
    useState<SelectedLibraryItem | null>(null);
  const [selectedLibGrams, setSelectedLibGrams] = useState<number>(150);
  const [alsoSaveBuiltinToPersonal, setAlsoSaveBuiltinToPersonal] =
    useState(false);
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
      } else if (
        selectedLibItem.source === "builtin" &&
        alsoSaveBuiltinToPersonal
      ) {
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

      onToast(
        `已记入「${selectedLibItem.name}」${round1(selectedLibGrams)}g → ${MEAL_TYPE_LABELS[mealType]}`,
      );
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

  return (
    <div className="space-y-4">
      {/* Header: Date, Meal Type Selector, and 3-Mode Segmented Control */}
      <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-base font-semibold tracking-tight text-[var(--cal-ink)]">
              记录饮食
            </h1>
            <p className="text-xs text-[var(--cal-ink-secondary)] tabular-nums">
              入账日期：{formatDateWithWeekday(selectedDate)}
            </p>
          </div>

          {/* Meal Slot Selector */}
          <div className="flex items-center rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] p-0.5 text-xs">
            {MEAL_TYPE_ORDER.map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => setMealType(slot)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  mealType === slot
                    ? "bg-[var(--cal-surface)] text-[var(--cal-ink)]"
                    : "text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
                }`}
              >
                {MEAL_TYPE_LABELS[slot]}
              </button>
            ))}
          </div>
        </div>

        {/* 3-Mode Segmented Switcher */}
        <div className="mt-3.5 grid grid-cols-3 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setMode("ai")}
            className={`rounded-md py-2 font-medium transition-colors ${
              mode === "ai"
                ? "bg-[var(--cal-surface)] text-[var(--cal-ink)]"
                : "text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
            }`}
          >
            拍照 / AI
          </button>
          <button
            type="button"
            onClick={() => setMode("templates")}
            className={`rounded-md py-2 font-medium transition-colors ${
              mode === "templates"
                ? "bg-[var(--cal-surface)] text-[var(--cal-ink)]"
                : "text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
            }`}
          >
            常吃 / 套餐
          </button>
          <button
            type="button"
            onClick={() => setMode("library")}
            className={`rounded-md py-2 font-medium transition-colors ${
              mode === "library"
                ? "bg-[var(--cal-surface)] text-[var(--cal-ink)]"
                : "text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
            }`}
          >
            食物库 / 手动
          </button>
        </div>
      </section>

      {/* =================================================================== */}
      {/* MODE 1: PHOTO / AI                                                  */}
      {/* =================================================================== */}
      {mode === "ai" && (
        <div className="space-y-4">
          {(!aiConfigured || aiFallbackMessage) && (
            <div className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
              <p className="text-xs font-medium text-[var(--cal-ink)]">
                {aiFallbackMessage ??
                  "当前尚未配置 AI 识图密钥，仍可使用本地常吃套餐或内置中餐食物库极速打卡"}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setMode("templates")}
                  className="rounded-lg bg-[var(--cal-ink)] px-3 py-1.5 text-xs font-medium text-[var(--cal-surface)]"
                >
                  切到「常吃 / 套餐」
                </button>
                <button
                  type="button"
                  onClick={() => setMode("library")}
                  className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-3 py-1.5 text-xs font-medium text-[var(--cal-ink)]"
                >
                  切到「食物库 / 手动」
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Photo Capture & Compression Card */}
            <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold tracking-tight">拍照识图估算</h2>
                <span className="text-[11px] text-[var(--cal-ink-muted)]">
                  自动压缩 ≤1024px JPEG
                </span>
              </div>

              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => void handleFilePicked(e)}
                className="hidden"
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handleFilePicked(e)}
                className="hidden"
              />

              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  disabled={compressing}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-3 py-2.5 text-xs font-medium text-[var(--cal-ink)] hover:opacity-90"
                >
                  <Camera className="h-4 w-4" />
                  <span>直接拍照</span>
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  disabled={compressing}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-2.5 text-xs font-medium text-[var(--cal-ink)] hover:bg-[var(--cal-surface-muted)]"
                >
                  <ImagePlus className="h-4 w-4 text-[var(--cal-ink-secondary)]" />
                  <span>相册选图</span>
                </button>
              </div>

              {previewUrl && (
                <div className="mt-3 flex items-center gap-3 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/40 p-2.5">
                  <img
                    src={previewUrl}
                    alt="待分析餐食预览"
                    className="h-16 w-16 shrink-0 rounded-md border border-[var(--cal-border)] object-cover"
                  />
                  <div className="min-w-0 flex-1 text-xs">
                    <p className="truncate font-medium text-[var(--cal-ink)]">
                      图片已就绪
                    </p>
                    {compressionStats && (
                      <p className="mt-0.5 text-[11px] text-[var(--cal-ink-secondary)] tabular-nums">
                        {formatFileSize(compressionStats.originalBytes)} →{" "}
                        {formatFileSize(compressionStats.compressedBytes)}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div className="mt-3">
                <input
                  type="text"
                  value={photoHint}
                  onChange={(e) => setPhotoHint(e.target.value)}
                  placeholder="可选提示：食堂小碗菜约 150g、紫米饭吃了一半等"
                  className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => void handleAnalyzePhoto()}
                disabled={!compressedFile || analyzing || compressing}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--cal-ink)] px-4 py-2.5 text-xs font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-45"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {analyzing ? "正在识别餐盘菜品…" : "开始拍照 AI 估算"}
                </span>
              </button>
            </section>

            {/* Compact Text AI Parser Card */}
            <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
              <h2 className="text-sm font-semibold tracking-tight">
                一句话文字 AI 解析
              </h2>
              <p className="mt-0.5 text-xs text-[var(--cal-ink-secondary)]">
                没拍照时直接输入口语描述，自动拆解各菜品克重与营养素
              </p>

              <form onSubmit={(e) => void handleAnalyzeText(e)} className="mt-3 space-y-3">
                <textarea
                  rows={3}
                  value={textDescription}
                  onChange={(e) => setTextDescription(e.target.value)}
                  placeholder="输入一句描述，如：半碗紫米饭+小碗番茄炒蛋"
                  className="w-full resize-none rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs leading-relaxed text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={analyzing || !textDescription.trim()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-4 py-2.5 text-xs font-medium text-[var(--cal-ink)] hover:opacity-90 disabled:opacity-45"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{analyzing ? "正在解析…" : "文字解析营养"}</span>
                </button>
              </form>
            </section>
          </div>

          {/* Editable Analyzed Dish Cards */}
          {dishes.length > 0 && (
            <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--cal-border)] pb-3">
                <div>
                  <h2 className="text-sm font-semibold tracking-tight">
                    识别结果与克重微调（{dishes.length} 道）
                  </h2>
                  {overallNote && (
                    <p className="mt-0.5 text-xs text-[var(--cal-ink-secondary)]">
                      {overallNote}
                      {modelUsed ? ` · ${modelUsed}` : ""}
                    </p>
                  )}
                </div>

                <div className="text-right tabular-nums">
                  <span className="text-lg font-semibold text-[var(--cal-ink)]">
                    {formatKcal(aiTotalNutrition.kcal)} kcal
                  </span>
                  <p className="text-[11px] text-[var(--cal-ink-secondary)]">
                    蛋白 {formatGrams(aiTotalNutrition.protein_g)}g · 碳水{" "}
                    {formatGrams(aiTotalNutrition.carbs_g)}g · 脂肪{" "}
                    {formatGrams(aiTotalNutrition.fat_g)}g
                  </p>
                </div>
              </div>

              <div className="mt-3.5 space-y-3">
                {dishes.map((dish) => {
                  const sliderMax = Math.max(
                    600,
                    Math.ceil((dish.estimated_grams * 1.6) / 50) * 50,
                  );

                  return (
                    <div
                      key={dish.uid}
                      className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/40 p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <input
                            type="text"
                            value={dish.name}
                            onChange={(e) =>
                              updateDishName(dish.uid, e.target.value)
                            }
                            className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1.5 py-0.5 text-sm font-medium text-[var(--cal-ink)] hover:border-[var(--cal-border)] focus:border-[var(--cal-ink-secondary)] focus:bg-[var(--cal-surface)] focus:outline-none"
                          />
                          {dish.confidence && (() => {
                            const key = dish.confidence.toLowerCase();
                            const badge =
                              key === "high"
                                ? {
                                    label: "估算较准",
                                    tip: "AI 对该菜品与克重的估算把握较高",
                                    cls: "border-[var(--cal-ok)]/30 text-[var(--cal-ok)]",
                                  }
                                : key === "low"
                                  ? {
                                      label: "估值偏粗",
                                      tip: "份量或配料较难看清，建议拖动滑块微调或补一句说明",
                                      cls: "border-[var(--cal-over)]/35 text-[var(--cal-over)]",
                                    }
                                  : {
                                      label: "估值中等",
                                      tip: "估算把握中等，建议核对克重与油量",
                                      cls: "border-[var(--cal-border)] text-[var(--cal-ink-secondary)]",
                                    };
                            return (
                              <span
                                title={badge.tip}
                                className={`shrink-0 rounded border bg-[var(--cal-surface)] px-1.5 py-0.5 text-[10px] ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                            );
                          })()}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={dish.savedToPersonal}
                            onClick={() => void handleSaveDishAsPersonalFood(dish)}
                            title="存为常吃菜"
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-1 text-[11px] text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)] disabled:opacity-60"
                          >
                            {dish.savedToPersonal ? (
                              <>
                                <Check className="h-3 w-3 text-[var(--cal-ok)]" />
                                <span>已存常吃</span>
                              </>
                            ) : (
                              <>
                                <BookmarkPlus className="h-3 w-3" />
                                <span>存为常吃菜</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => removeDish(dish.uid)}
                            className="rounded-md p-1 text-[var(--cal-ink-muted)] hover:bg-[var(--cal-surface)] hover:text-[var(--cal-over)]"
                            aria-label="移除该菜品"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {dish.notes && (
                        <p className="mt-1 px-1.5 text-[11px] text-[var(--cal-ink-muted)]">
                          {dish.notes}（{formatKcal(dish.kcal_per_100g)} kcal/100g）
                        </p>
                      )}

                      {/* Grams Slider + Quick Portion Pills + Direct Numeric Input */}
                      <div className="mt-2.5 flex items-center gap-3 px-1.5">
                        <input
                          type="range"
                          min={0}
                          max={sliderMax}
                          step={5}
                          value={Math.min(sliderMax, dish.estimated_grams)}
                          onChange={(e) =>
                            updateDishGrams(
                              dish.uid,
                              Number.parseFloat(e.target.value),
                            )
                          }
                          className="cal-slider flex-1"
                        />

                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            max={3000}
                            step={5}
                            value={dish.estimated_grams}
                            onChange={(e) =>
                              updateDishGrams(
                                dish.uid,
                                Number.parseFloat(e.target.value),
                              )
                            }
                            className="w-20 rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-1 text-right text-xs font-medium tabular-nums text-[var(--cal-ink)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                          />
                          <span className="text-xs text-[var(--cal-ink-muted)]">
                            g
                          </span>
                        </div>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1.5">
                        <div className="flex items-center gap-1">
                          {MULTIPLIER_OPTIONS.map((m) => {
                            const targetG = round1(dish.baseGrams * m);
                            const active =
                              Math.abs(dish.estimated_grams - targetG) < 0.6;
                            return (
                              <button
                                key={m}
                                type="button"
                                onClick={() => updateDishGrams(dish.uid, targetG)}
                                className={`rounded px-2 py-0.5 text-[11px] tabular-nums transition-colors ${
                                  active
                                    ? "bg-[var(--cal-ink)] font-medium text-[var(--cal-surface)]"
                                    : "border border-[var(--cal-border)] bg-[var(--cal-surface)] text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
                                }`}
                              >
                                {m}x
                              </button>
                            );
                          })}
                        </div>
                        <span className="text-xs font-semibold tabular-nums text-[var(--cal-ink)]">
                          {formatKcal(dish.nutrition.kcal)} kcal
                        </span>
                      </div>

                      <div className="mt-1.5 flex items-center justify-between px-1.5 text-[11px] tabular-nums text-[var(--cal-ink-secondary)]">
                        <span>
                          蛋白 {formatGrams(dish.nutrition.protein_g)}g · 碳水{" "}
                          {formatGrams(dish.nutrition.carbs_g)}g · 脂肪{" "}
                          {formatGrams(dish.nutrition.fat_g)}g
                        </span>
                        <span className="text-[var(--cal-ink-muted)]">
                          基准 {formatGrams(dish.baseGrams)}g
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* One-sentence AI Refinement */}
              <form
                onSubmit={(e) => void handleRefineDishes(e)}
                className="mt-4 flex flex-col gap-2 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] p-2.5 sm:flex-row"
              >
                <input
                  type="text"
                  value={refinementNote}
                  onChange={(e) => setRefinementNote(e.target.value)}
                  placeholder="一句话微调重估：如 鸡腿去皮了、汤没喝油、那盘其实是卤牛肉"
                  className="min-w-0 flex-1 bg-transparent px-2 py-1 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={refining || !refinementNote.trim()}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs font-medium text-[var(--cal-ink)] hover:bg-[var(--cal-surface-muted)] disabled:opacity-45"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${refining ? "animate-spin" : ""}`}
                  />
                  <span>{refining ? "重估中…" : "一句话微调重估"}</span>
                </button>
              </form>

              <div className="mt-3">
                <input
                  type="text"
                  value={mealNote}
                  onChange={(e) => setMealNote(e.target.value)}
                  placeholder="本餐备注（可选）"
                  className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                />
              </div>

              {/* Save as Template Inline Drawer */}
              {showSaveAsTemplate && (
                <form
                  onSubmit={(e) => void handleSaveAiAsTemplate(e)}
                  className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] p-2.5"
                >
                  <input
                    type="text"
                    value={saveTemplateName}
                    onChange={(e) => setSaveTemplateName(e.target.value)}
                    placeholder="输入套餐名，如：食堂二楼减脂餐"
                    className="min-w-0 flex-1 rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2.5 py-1.5 text-xs text-[var(--cal-ink)] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingTemplateFromAi}
                    className="rounded-md bg-[var(--cal-ink)] px-3 py-1.5 text-xs font-medium text-[var(--cal-surface)]"
                  >
                    {savingTemplateFromAi ? "保存中…" : "保存套餐"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSaveAsTemplate(false)}
                    className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2.5 py-1.5 text-xs text-[var(--cal-ink-secondary)]"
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
                  className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--cal-ink)] hover:bg-[var(--cal-surface-muted)]"
                >
                  存为固定套餐
                </button>
                <button
                  type="button"
                  disabled={submittingMeal}
                  onClick={() => void handleConfirmAiMeal()}
                  className="rounded-lg bg-[var(--cal-ink)] px-5 py-2.5 text-xs font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
                >
                  {submittingMeal
                    ? "入账中…"
                    : `确认入账（${MEAL_TYPE_LABELS[mealType]} · ${formatKcal(aiTotalNutrition.kcal)} kcal）`}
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
          {/* Top Section: Meal Templates */}
          <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold tracking-tight">
                  固定套餐（固定早餐 / 食堂套餐）
                </h2>
                <p className="text-xs text-[var(--cal-ink-secondary)]">
                  支持 0.5x / 0.75x / 1x / 1.5x 份量倍率一键打卡
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowNewTemplateForm((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-2.5 py-1.5 text-xs font-medium text-[var(--cal-ink)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{showNewTemplateForm ? "收起" : "新建套餐"}</span>
              </button>
            </div>

            {showNewTemplateForm && (
              <form
                onSubmit={(e) => void handleCreateTemplateSubmit(e)}
                className="mt-3.5 space-y-3 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/50 p-3.5"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={newTplName}
                    onChange={(e) => setNewTplName(e.target.value)}
                    placeholder="套餐名称（如：公司食堂固定午餐）"
                    className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs text-[var(--cal-ink)] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newTplNote}
                    onChange={(e) => setNewTplNote(e.target.value)}
                    placeholder="备注（可选）"
                    className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs text-[var(--cal-ink)] focus:outline-none"
                  />
                </div>

                {personalFoods.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-[var(--cal-ink-muted)]">
                      从常吃菜快选：
                    </span>
                    {personalFoods.slice(0, 8).map((pf) => (
                      <button
                        key={pf.id}
                        type="button"
                        onClick={() => handlePickFoodIntoTemplate(pf)}
                        className="rounded border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-0.5 text-[11px] text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
                      >
                        + {pf.name}
                      </button>
                    ))}
                  </div>
                )}

                {/* Add Dish Row */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-7">
                  <input
                    type="text"
                    value={tplDraftName}
                    onChange={(e) => setTplDraftName(e.target.value)}
                    placeholder="菜品名"
                    className="col-span-2 rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    value={tplDraftGrams}
                    onChange={(e) => setTplDraftGrams(e.target.value)}
                    placeholder="克重 g"
                    title="默认克重 (g)"
                    className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-1.5 text-xs tabular-nums"
                  />
                  <input
                    type="number"
                    value={tplDraftKcal100}
                    onChange={(e) => setTplDraftKcal100(e.target.value)}
                    placeholder="kcal/100g"
                    title="每 100g 热量"
                    className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-1.5 text-xs tabular-nums"
                  />
                  <input
                    type="number"
                    value={tplDraftP100}
                    onChange={(e) => setTplDraftP100(e.target.value)}
                    placeholder="蛋白/100g"
                    className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-1.5 text-xs tabular-nums"
                  />
                  <input
                    type="number"
                    value={tplDraftC100}
                    onChange={(e) => setTplDraftC100(e.target.value)}
                    placeholder="碳水/100g"
                    className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-1.5 text-xs tabular-nums"
                  />
                  <div className="flex gap-1">
                    <input
                      type="number"
                      value={tplDraftF100}
                      onChange={(e) => setTplDraftF100(e.target.value)}
                      placeholder="脂肪"
                      className="w-full rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-1.5 text-xs tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={handleAddDraftItemToTemplate}
                      className="shrink-0 rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--cal-ink)]"
                    >
                      加菜
                    </button>
                  </div>
                </div>

                {newTplItems.length > 0 && (
                  <ul className="divide-y divide-[var(--cal-border)] rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs">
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
                              setNewTplItems((prev) =>
                                prev.filter((_, i) => i !== idx),
                              )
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
                    className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-3 py-1.5 text-xs text-[var(--cal-ink-secondary)]"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={creatingTemplate}
                    className="rounded-md bg-[var(--cal-ink)] px-3.5 py-1.5 text-xs font-medium text-[var(--cal-surface)]"
                  >
                    {creatingTemplate ? "保存中…" : "保存固定套餐"}
                  </button>
                </div>
              </form>
            )}

            {loadingPersonal && templates.length === 0 ? (
              <p className="mt-4 text-xs text-[var(--cal-ink-muted)]">加载中…</p>
            ) : templates.length === 0 ? (
              <p className="mt-4 text-xs text-[var(--cal-ink-muted)]">
                暂无固定套餐。可在上方新建，或在 AI 识图结果页点击「存为固定套餐」。
              </p>
            ) : (
              <div className="mt-3.5 grid grid-cols-1 gap-3 md:grid-cols-2">
                {templates.map((tpl) => {
                  const mult = templateMultipliers[tpl.id] ?? 1;
                  const scaled = scaleNutrition(tpl.total_nutrition, mult);

                  return (
                    <div
                      key={tpl.id}
                      className="flex flex-col justify-between rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/35 p-3.5"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-medium text-[var(--cal-ink)]">
                              {tpl.name}
                            </h3>
                            <p className="mt-0.5 text-[11px] text-[var(--cal-ink-muted)] tabular-nums">
                              已用 {tpl.use_count} 次 ·{" "}
                              {tpl.items.map((i) => `${i.name}(${formatGrams(i.grams)}g)`).join(" + ")}
                            </p>
                          </div>

                          {confirmDeleteTplId === tpl.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDeleteTemplate(tpl.id)}
                                className="rounded bg-[var(--cal-over)] px-2 py-0.5 text-[11px] text-white"
                              >
                                确认
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTplId(null)}
                                className="rounded border border-[var(--cal-border)] bg-[var(--cal-surface)] px-1.5 py-0.5 text-[11px]"
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTplId(tpl.id)}
                              className="rounded p-1 text-[var(--cal-ink-muted)] hover:text-[var(--cal-over)]"
                              aria-label="删除套餐"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--cal-border)] pt-2.5">
                        <div className="flex items-center gap-1">
                          {MULTIPLIER_OPTIONS.map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() =>
                                setTemplateMultipliers((prev) => ({
                                  ...prev,
                                  [tpl.id]: m,
                                }))
                              }
                              className={`rounded px-2 py-0.5 text-xs tabular-nums ${
                                mult === m
                                  ? "bg-[var(--cal-ink)] font-medium text-[var(--cal-surface)]"
                                  : "border border-[var(--cal-border)] bg-[var(--cal-surface)] text-[var(--cal-ink-secondary)]"
                              }`}
                            >
                              {m}x
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center gap-2.5">
                          <span className="text-xs font-semibold tabular-nums text-[var(--cal-ink)]">
                            {formatKcal(scaled.kcal)} kcal
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleQuickLogTemplate(tpl)}
                            className="rounded-md bg-[var(--cal-ink)] px-3 py-1.5 text-xs font-medium text-[var(--cal-surface)] hover:opacity-90"
                          >
                            一键打卡
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Bottom Section: Personal Frequent Dishes */}
          <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold tracking-tight">
                  个人常吃菜品
                </h2>
                <p className="text-xs text-[var(--cal-ink-secondary)]">
                  按收藏与打卡频次排序，可微调克重一键入账
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowNewPersonalFood((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-2.5 py-1.5 text-xs font-medium text-[var(--cal-ink)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{showNewPersonalFood ? "收起" : "新增常吃菜"}</span>
              </button>
            </div>

            {showNewPersonalFood && (
              <form
                onSubmit={(e) => void handleCreatePersonalFoodSubmit(e)}
                className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)]/50 p-3 sm:grid-cols-7"
              >
                <input
                  type="text"
                  value={pfName}
                  onChange={(e) => setPfName(e.target.value)}
                  placeholder="菜品名称"
                  className="col-span-2 rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2.5 py-1.5 text-xs"
                />
                <input
                  type="number"
                  value={pfGrams}
                  onChange={(e) => setPfGrams(e.target.value)}
                  placeholder="默认克重 g"
                  className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-1.5 text-xs tabular-nums"
                />
                <input
                  type="number"
                  value={pfKcal100}
                  onChange={(e) => setPfKcal100(e.target.value)}
                  placeholder="kcal/100g"
                  className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-1.5 text-xs tabular-nums"
                />
                <input
                  type="number"
                  value={pfP100}
                  onChange={(e) => setPfP100(e.target.value)}
                  placeholder="蛋白/100g"
                  className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-1.5 text-xs tabular-nums"
                />
                <input
                  type="number"
                  value={pfC100}
                  onChange={(e) => setPfC100(e.target.value)}
                  placeholder="碳水/100g"
                  className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-1.5 text-xs tabular-nums"
                />
                <div className="flex gap-1">
                  <input
                    type="number"
                    value={pfF100}
                    onChange={(e) => setPfF100(e.target.value)}
                    placeholder="脂肪"
                    className="w-full rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-1.5 text-xs tabular-nums"
                  />
                  <button
                    type="submit"
                    disabled={creatingPersonalFood}
                    className="shrink-0 rounded-md bg-[var(--cal-ink)] px-3 py-1.5 text-xs font-medium text-[var(--cal-surface)]"
                  >
                    保存
                  </button>
                </div>
              </form>
            )}

            {personalFoods.length === 0 ? (
              <p className="mt-4 text-xs text-[var(--cal-ink-muted)]">
                暂无个人常吃菜品。
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--cal-border)]">
                {personalFoods.map((food) => {
                  const gramsStr =
                    personalGramsMap[food.id] ?? String(food.default_grams);
                  const gramsNum = Number.parseFloat(gramsStr) || 0;
                  const preview = computeNutritionFromPer100g(
                    gramsNum,
                    food.kcal_per_100g,
                    food.protein_per_100g,
                    food.carbs_per_100g,
                    food.fat_per_100g,
                  );

                  return (
                    <li
                      key={food.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleToggleFavorite(food)}
                          className="rounded p-1 text-[var(--cal-ink-secondary)] hover:bg-[var(--cal-surface-muted)]"
                          aria-label="切换收藏"
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${
                              food.is_favorite
                                ? "fill-[var(--cal-ink)] text-[var(--cal-ink)]"
                                : "text-[var(--cal-ink-muted)]"
                            }`}
                          />
                        </button>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-medium text-[var(--cal-ink)]">
                              {food.name}
                            </span>
                            <span className="text-[11px] text-[var(--cal-ink-muted)] tabular-nums">
                              {formatKcal(food.kcal_per_100g)} kcal/100g
                            </span>
                          </div>
                          <p className="text-[11px] text-[var(--cal-ink-muted)] tabular-nums">
                            已记 {food.use_count} 次 · 蛋白{" "}
                            {formatGrams(preview.protein_g)}g · 碳水{" "}
                            {formatGrams(preview.carbs_g)}g · 脂肪{" "}
                            {formatGrams(preview.fat_g)}g
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <div className="flex items-center gap-1">
                          {PERSONAL_FOOD_MULTIPLIERS.map((m) => {
                            const targetG = round1(food.default_grams * m);
                            const active = Math.abs(gramsNum - targetG) < 0.6;
                            return (
                              <button
                                key={m}
                                type="button"
                                onClick={() =>
                                  setPersonalGramsMap((prev) => ({
                                    ...prev,
                                    [food.id]: String(targetG),
                                  }))
                                }
                                className={`rounded px-1.5 py-0.5 text-[11px] tabular-nums ${
                                  active
                                    ? "bg-[var(--cal-ink)] font-medium text-[var(--cal-surface)]"
                                    : "border border-[var(--cal-border)] bg-[var(--cal-surface)] text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
                                }`}
                              >
                                {m}x
                              </button>
                            );
                          })}
                        </div>

                        <input
                          type="number"
                          min={1}
                          max={3000}
                          step={5}
                          value={gramsStr}
                          onChange={(e) =>
                            setPersonalGramsMap((prev) => ({
                              ...prev,
                              [food.id]: e.target.value,
                            }))
                          }
                          className="w-16 rounded-md border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-2 py-1 text-right text-xs tabular-nums"
                        />
                        <span className="text-xs text-[var(--cal-ink-muted)]">
                          g
                        </span>
                        <span className="w-16 text-right text-xs font-semibold tabular-nums text-[var(--cal-ink)]">
                          {formatKcal(preview.kcal)} kcal
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleQuickLogPersonalFood(food)}
                          className="rounded-md bg-[var(--cal-ink)] px-2.5 py-1 text-xs font-medium text-[var(--cal-surface)]"
                        >
                          记入
                        </button>

                        {confirmDeleteFoodId === food.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                void handleDeletePersonalFood(food.id)
                              }
                              className="rounded bg-[var(--cal-over)] px-1.5 py-0.5 text-[11px] text-white"
                            >
                              确认
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteFoodId(null)}
                              className="rounded border border-[var(--cal-border)] px-1.5 py-0.5 text-[11px]"
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteFoodId(food.id)}
                            className="rounded p-1 text-[var(--cal-ink-muted)] hover:text-[var(--cal-over)]"
                            aria-label="删除常吃菜"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODE 3: BUILT-IN + PERSONAL LIBRARY SEARCH & MANUAL ENTRY           */}
      {/* =================================================================== */}
      {mode === "library" && (
        <div className="space-y-4">
          <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--cal-ink-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索中餐常见食物或个人库（如：米饭、鸡胸肉、拿铁、番茄炒蛋）"
                className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] py-2.5 pr-3 pl-9 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
              />
            </div>

            {/* Active Selected Food Precision Logger */}
            {selectedLibItem && (
              <div className="mt-3.5 rounded-lg border border-[var(--cal-ink-secondary)]/40 bg-[var(--cal-surface-muted)]/60 p-3.5">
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
                            默认 1{selectedLibItem.unitLabel} ≈{" "}
                            {selectedLibItem.defaultGrams}g（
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
                          min={5}
                          max={Math.max(600, selectedLibItem.defaultGrams * 3)}
                          step={5}
                          value={selectedLibGrams}
                          onChange={(e) =>
                            setSelectedLibGrams(
                              Number.parseFloat(e.target.value) || 0,
                            )
                          }
                          className="cal-slider flex-1"
                        />
                        <input
                          type="number"
                          min={1}
                          max={3000}
                          step={5}
                          value={selectedLibGrams}
                          onChange={(e) =>
                            setSelectedLibGrams(
                              Number.parseFloat(e.target.value) || 0,
                            )
                          }
                          className="w-20 rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2 py-1 text-right text-xs font-medium tabular-nums"
                        />
                        <span className="text-xs text-[var(--cal-ink-muted)]">
                          g
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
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
                            {formatGrams(computed.carbs_g)}g · 脂肪{" "}
                            {formatGrams(computed.fat_g)}g
                          </span>
                          {selectedLibItem.source === "builtin" && (
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--cal-ink)]">
                              <input
                                type="checkbox"
                                checked={alsoSaveBuiltinToPersonal}
                                onChange={(e) =>
                                  setAlsoSaveBuiltinToPersonal(e.target.checked)
                                }
                                className="accent-[var(--cal-ink)]"
                              />
                              <span>同时保存到我的常吃菜</span>
                            </label>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedLibItem(null)}
                            className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2.5 py-1.5 text-xs text-[var(--cal-ink-secondary)]"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={loggingLibItem}
                            onClick={() => void handleConfirmLibraryLog()}
                            className="rounded-md bg-[var(--cal-ink)] px-3.5 py-1.5 text-xs font-medium text-[var(--cal-surface)]"
                          >
                            {loggingLibItem
                              ? "记入中…"
                              : `记入${MEAL_TYPE_LABELS[mealType]}`}
                          </button>
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>
            )}

            {/* Search Result List */}
            <div className="mt-3 max-h-96 overflow-y-auto">
              {searchingLib && libPersonal.length === 0 && libBuiltin.length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--cal-ink-muted)]">
                  搜索中…
                </p>
              ) : libPersonal.length === 0 && libBuiltin.length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--cal-ink-muted)]">
                  未找到匹配食物，可使用下方「手动输入」直接记录
                </p>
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
                            <span className="text-xs font-medium text-[var(--cal-ink)]">
                              {item.name}
                            </span>
                            <span className="rounded border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-1.5 py-0.5 text-[10px] text-[var(--cal-ink-secondary)]">
                              我的常吃
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[var(--cal-ink-muted)] tabular-nums">
                            默认 {item.default_grams}g · P{item.protein_per_100g} C
                            {item.carbs_per_100g} F{item.fat_per_100g} /100g
                          </p>
                        </div>
                        <span className="text-xs font-medium tabular-nums text-[var(--cal-ink)]">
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
                            <span className="text-xs font-medium text-[var(--cal-ink)]">
                              {item.name}
                            </span>
                            <span className="rounded bg-[var(--cal-surface-muted)] px-1.5 py-0.5 text-[10px] text-[var(--cal-ink-muted)]">
                              {item.category}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[var(--cal-ink-muted)] tabular-nums">
                            参考 1{item.unit_label} ≈ {item.default_grams}g · P
                            {item.protein_per_100g} C{item.carbs_per_100g} F
                            {item.fat_per_100g} /100g
                          </p>
                        </div>
                        <span className="text-xs font-medium tabular-nums text-[var(--cal-ink)]">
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
          <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
            <button
              type="button"
              onClick={() => setManualExpanded((v) => !v)}
              className="flex w-full items-center justify-between text-left"
            >
              <div>
                <h2 className="text-sm font-semibold tracking-tight">手动输入</h2>
                <p className="text-xs text-[var(--cal-ink-secondary)]">
                  直接对照包装营养成分表或自定义菜品热量入账
                </p>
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
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[var(--cal-ink-secondary)]">
                    热量录入基准
                  </span>
                  <div className="flex rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setManualBasis("total")}
                      className={`rounded px-2.5 py-1 ${
                        manualBasis === "total"
                          ? "bg-[var(--cal-surface)] font-medium text-[var(--cal-ink)]"
                          : "text-[var(--cal-ink-secondary)]"
                      }`}
                    >
                      按本份总热量
                    </button>
                    <button
                      type="button"
                      onClick={() => setManualBasis("per100g")}
                      className={`rounded px-2.5 py-1 ${
                        manualBasis === "per100g"
                          ? "bg-[var(--cal-surface)] font-medium text-[var(--cal-ink)]"
                          : "text-[var(--cal-ink-secondary)]"
                      }`}
                    >
                      按每 100g
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      食物名称
                    </label>
                    <input
                      type="text"
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      placeholder="如：全麦三明治 / 蛋白棒"
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      食用克重 (g)
                    </label>
                    <input
                      type="number"
                      min={1}
                      step="any"
                      value={manualGrams}
                      onChange={(e) => setManualGrams(e.target.value)}
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      {manualBasis === "total" ? "总热量 (kcal)" : "热量 (kcal/100g)"}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={manualKcal}
                      onChange={(e) => setManualKcal(e.target.value)}
                      placeholder="必填"
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      {manualBasis === "total" ? "蛋白质 (g, 可选)" : "蛋白 (g/100g)"}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={manualProtein}
                      onChange={(e) => setManualProtein(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      {manualBasis === "total" ? "碳水 (g, 可选)" : "碳水 (g/100g)"}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={manualCarbs}
                      onChange={(e) => setManualCarbs(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                      {manualBasis === "total" ? "脂肪 (g, 可选)" : "脂肪 (g/100g)"}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={manualFat}
                      onChange={(e) => setManualFat(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--cal-ink)]">
                    <input
                      type="checkbox"
                      checked={manualSaveToPersonal}
                      onChange={(e) =>
                        setManualSaveToPersonal(e.target.checked)
                      }
                      className="accent-[var(--cal-ink)]"
                    />
                    <span>同时保存到我的常吃菜</span>
                  </label>

                  <button
                    type="submit"
                    disabled={loggingManual}
                    className="rounded-lg bg-[var(--cal-ink)] px-4 py-2 text-xs font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
                  >
                    {loggingManual
                      ? "保存中…"
                      : `确认记入${MEAL_TYPE_LABELS[mealType]}`}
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
