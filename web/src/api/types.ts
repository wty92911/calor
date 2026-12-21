// Canonical TypeScript DTOs matching `docs/api-contract.md` and `crates/cal-core/src/model.rs`.

export type Sex = "male" | "female";

export type ActivityLevel = "sedentary" | "light" | "moderate" | "active";

export type MealType = "breakfast" | "lunch" | "dinner" | "snack";

export type FoodSource = "builtin" | "manual" | "ai_saved";

export type ExerciseSource =
  | "manual"
  | "watch_manual"
  | "met_formula"
  | "ai_estimate";

export type UserRole = "admin" | "member";

export interface UserSummary {
  id: string;
  username: string;
  display_name: string;
  role: UserRole;
  share_daily_summary: boolean;
  share_weight_value: boolean;
  created_at: string;
}

export interface Nutrition {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export interface UserProfile {
  user_id: string;
  sex: Sex;
  birth_year: number;
  height_cm: number;
  activity_level: ActivityLevel;
  start_weight_kg: number;
  target_weight_kg: number;
  target_date: string;
  custom_daily_kcal: number | null;
  adaptive_enabled: boolean;
  updated_at: string;
}

export type AdaptiveStatus =
  | { state: "disabled" }
  | {
      state: "collecting";
      span_days: number;
      weigh_in_days: number;
      intake_days: number;
      required_span_days: number;
      required_weigh_ins: number;
      required_intake_days: number;
      message: string;
    }
  | {
      state: "active";
      observed_tdee_kcal: number;
      delta_vs_formula_kcal: number;
      weight_slope_kg_per_week: number;
      avg_daily_intake_kcal: number;
      sample_days: number;
      message: string;
    };

export interface PlanSummary {
  current_weight_kg: number;
  target_weight_kg: number;
  remaining_kg: number;
  days_remaining: number;
  bmr_kcal: number;
  formula_tdee_kcal: number;
  adaptive_tdee_kcal: number | null;
  effective_tdee_kcal: number;
  recommended_daily_kcal: number;
  daily_deficit_kcal: number;
  planned_weekly_rate_kg: number;
  safety_floor_applied: boolean;
  aggressive_rate_warning: boolean;
  estimated_goal_date: string | null;
  adaptive_status: AdaptiveStatus;
}

export interface WeightLog {
  id: string;
  user_id: string;
  date: string;
  weight_kg: number;
  body_fat_pct: number | null;
  note: string | null;
  created_at: string;
}

export interface WeightTrendPoint {
  date: string;
  weight_kg: number;
  ewma_kg: number;
}

export interface WeightTrendSummary {
  latest_date: string | null;
  latest_kg: number | null;
  latest_ewma_kg: number | null;
  delta_7d_kg: number | null;
  delta_30d_kg: number | null;
  slope_kg_per_week: number | null;
}

export interface DailyIntakePoint {
  date: string;
  intake_kcal: number;
  exercise_kcal: number;
}

export interface FoodItem {
  id: string;
  user_id: string;
  name: string;
  category: string;
  unit_label: string;
  default_grams: number;
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  is_favorite: boolean;
  use_count: number;
  photo_path: string | null;
  source: FoodSource;
  created_at: string;
  updated_at: string;
}

export interface BuiltinFood {
  id: string;
  name: string;
  aliases: string;
  category: string;
  unit_label: string;
  default_grams: number;
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
}

export interface MealItem {
  name: string;
  grams: number;
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  nutrition: Nutrition;
}

export interface MealItemInput {
  name: string;
  grams: number;
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
}

export interface MealTemplate {
  id: string;
  user_id: string;
  name: string;
  note: string | null;
  items: MealItem[];
  total_nutrition: Nutrition;
  use_count: number;
  created_at: string;
  updated_at: string;
}

export interface MealLog {
  id: string;
  user_id: string;
  date: string;
  meal_type: MealType;
  note: string | null;
  photo_path: string | null;
  ai_prompt: string | null;
  items: MealItem[];
  total_nutrition: Nutrition;
  created_at: string;
}

export interface ExerciseLog {
  id: string;
  user_id: string;
  date: string;
  name: string;
  duration_min: number;
  kcal: number;
  source: ExerciseSource;
  note: string | null;
  created_at: string;
}

export interface ExercisePreset {
  id: string;
  name: string;
  category: string;
  met: number;
}

export interface AnalyzedDish {
  name: string;
  estimated_grams: number;
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  confidence: string;
  notes: string | null;
  nutrition: Nutrition;
}

export interface AiFoodAnalysisResult {
  dishes: AnalyzedDish[];
  total_nutrition: Nutrition;
  overall_note: string;
  model_used: string;
}

export interface AiExerciseEstimate {
  name: string;
  duration_min: number;
  estimated_kcal: number;
  reasoning: string;
  model_used: string;
}

export interface FamilyMemberToday {
  user_id: string;
  display_name: string;
  is_me: boolean;
  target_kcal: number | null;
  consumed_kcal: number;
  exercise_kcal: number;
  meal_count: number;
  weight_logged: boolean;
  weight_kg: number | null;
  weight_delta_7d: number | null;
  streak_days: number;
  cheered_by_me: boolean;
  cheers_received: number;
}

// ---------------------------------------------------------------------------
// REST Request & Response Envelopes (`/api/v1`)
// ---------------------------------------------------------------------------

export interface ApiErrorBody {
  code: string;
  message: string;
}

export interface HealthzResponse {
  ok: boolean;
  version: string;
}

export interface AuthStatusResponse {
  needs_setup: boolean;
  authenticated: boolean;
  user: UserSummary | null;
}

export interface SetupRequest {
  username: string;
  display_name: string;
  password: string;
  device_label?: string;
}

export interface LoginRequest {
  username: string;
  password: string;
  device_label?: string;
}

export interface RegisterRequest {
  invite_code: string;
  username: string;
  display_name: string;
  password: string;
  device_label?: string;
}

export interface AuthUserResponse {
  user: UserSummary;
}

export interface SessionInfo {
  id: string;
  device_label: string;
  created_at: string;
  last_seen_at: string;
  is_current: boolean;
}

export interface FamilyMemberInfo {
  id: string;
  username: string;
  display_name: string;
  role: UserRole;
  share_daily_summary: boolean;
  share_weight_value: boolean;
}

export interface FamilyInviteResponse {
  code: string;
  expires_at: string;
}

export interface CreateFamilyMemberRequest {
  username: string;
  display_name: string;
  password: string;
}

export interface UpdatePrivacyRequest {
  display_name?: string;
  share_daily_summary?: boolean;
  share_weight_value?: boolean;
}

export interface ProfileResponse {
  profile: UserProfile | null;
  plan: PlanSummary | null;
}

export interface UpsertProfileRequest {
  sex: Sex;
  birth_year: number;
  height_cm: number;
  activity_level: ActivityLevel;
  start_weight_kg: number;
  target_weight_kg: number;
  target_date: string;
  custom_daily_kcal?: number | null;
  adaptive_enabled: boolean;
}

export interface TodayDashboardResponse {
  date: string;
  target_kcal: number;
  consumed: Nutrition;
  exercise_kcal: number;
  net_kcal: number;
  remaining_kcal: number;
  today_weight: WeightLog | null;
  latest_weight_kg: number | null;
  streak_days: number;
  meals: MealLog[];
  exercises: ExerciseLog[];
  plan: PlanSummary | null;
  ai_configured: boolean;
}

export interface CalorieSeriesPoint {
  date: string;
  intake_kcal: number;
  exercise_kcal: number;
  target_kcal: number;
  net_kcal: number;
}

export interface TrendsResponse {
  days: number;
  weight_series: WeightTrendPoint[];
  weight_summary: WeightTrendSummary;
  calorie_series: CalorieSeriesPoint[];
  plan: PlanSummary | null;
}

export interface FamilyTodayResponse {
  date: string;
  members: FamilyMemberToday[];
}

export interface FamilyCheerRequest {
  to_user_id: string;
  date: string;
  message?: string;
}

export interface CreateMealRequest {
  date: string;
  meal_type: MealType;
  note?: string;
  photo_path?: string;
  ai_prompt?: string;
  items: MealItemInput[];
  source_food_ids?: string[];
  source_template_id?: string;
}

export interface UpdateMealRequest {
  meal_type?: MealType;
  note?: string;
  items?: MealItemInput[];
}

export type FoodSearchScope = "all" | "personal" | "builtin";

export interface FoodsSearchResponse {
  personal: FoodItem[];
  builtin: BuiltinFood[];
}

export interface CreateFoodRequest {
  name: string;
  category?: string;
  unit_label?: string;
  default_grams: number;
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  is_favorite?: boolean;
  photo_path?: string;
  source?: FoodSource;
}

export type UpdateFoodRequest = Partial<CreateFoodRequest>;

export interface CreateTemplateRequest {
  name: string;
  note?: string;
  items: MealItemInput[];
}

export interface UpdateTemplateRequest {
  name?: string;
  note?: string;
  items?: MealItemInput[];
}

export interface LogTemplateRequest {
  date: string;
  meal_type: MealType;
  multiplier?: number;
  note?: string;
}

export interface AnalyzePhotoResponse {
  photo_path: string;
  analysis: AiFoodAnalysisResult;
}

export interface RefineFoodRequest {
  photo_path?: string;
  prior_dishes: AnalyzedDish[];
  refinement_note: string;
}

export interface AnalyzeFoodResponse {
  analysis: AiFoodAnalysisResult;
}

export interface UpsertWeightRequest {
  date: string;
  weight_kg: number;
  body_fat_pct?: number;
  note?: string;
}

export interface CreateExerciseRequest {
  date: string;
  name: string;
  duration_min: number;
  kcal?: number;
  met?: number;
  source: ExerciseSource;
  note?: string;
}

export type AiConfigSource = "db" | "env" | "none";

export interface AiSettingsResponse {
  base_url: string;
  model: string;
  has_api_key: boolean;
  api_key_masked: string;
  source: AiConfigSource;
}

export interface UpdateAiSettingsRequest {
  base_url: string;
  model: string;
  api_key?: string;
  clear_api_key?: boolean;
}

export interface AiTestResponse {
  ok: boolean;
  latency_ms: number;
  model: string;
  message: string;
}
