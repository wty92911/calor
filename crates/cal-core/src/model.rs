//! Canonical domain models and wire DTOs shared across `cal-core`, `cal-store`, `cal-ai`, and `cal-server`.

use serde::{Deserialize, Serialize};

/// Biological sex for BMR calculation (Mifflin-St Jeor).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Sex {
    Male,
    Female,
}

/// Daily baseline activity level multiplier.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ActivityLevel {
    Sedentary,
    Light,
    Moderate,
    Active,
}

impl ActivityLevel {
    /// Standard TDEE activity factor.
    #[must_use]
    pub fn multiplier(self) -> f64 {
        match self {
            Self::Sedentary => 1.2,
            Self::Light => 1.375,
            Self::Moderate => 1.55,
            Self::Active => 1.725,
        }
    }
}

/// Meal slot within a day.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MealType {
    Breakfast,
    Lunch,
    Dinner,
    Snack,
}

impl MealType {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Breakfast => "breakfast",
            Self::Lunch => "lunch",
            Self::Dinner => "dinner",
            Self::Snack => "snack",
        }
    }

    pub fn parse_str(raw: &str) -> Option<Self> {
        match raw {
            "breakfast" => Some(Self::Breakfast),
            "lunch" => Some(Self::Lunch),
            "dinner" => Some(Self::Dinner),
            "snack" => Some(Self::Snack),
            _ => None,
        }
    }
}

/// Origin of a personal food item.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FoodSource {
    Builtin,
    Manual,
    AiSaved,
}

/// Origin of an exercise log.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExerciseSource {
    Manual,
    WatchManual,
    MetFormula,
    AiEstimate,
}

/// Household member role.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UserRole {
    Admin,
    Member,
}

/// Public user summary (never includes password hashes).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UserSummary {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub role: UserRole,
    pub share_daily_summary: bool,
    pub share_weight_value: bool,
    pub created_at: String,
}

/// Aggregated energy and macronutrients.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Nutrition {
    pub kcal: f64,
    pub protein_g: f64,
    pub carbs_g: f64,
    pub fat_g: f64,
}

impl Nutrition {
    /// Deterministic calculation from weight in grams and per-100g values.
    #[must_use]
    pub fn from_per_100g(
        grams: f64,
        kcal_per_100g: f64,
        protein_per_100g: f64,
        carbs_per_100g: f64,
        fat_per_100g: f64,
    ) -> Self {
        let ratio = (grams.max(0.0)) / 100.0;
        Self {
            kcal: round1(kcal_per_100g.max(0.0) * ratio),
            protein_g: round1(protein_per_100g.max(0.0) * ratio),
            carbs_g: round1(carbs_per_100g.max(0.0) * ratio),
            fat_g: round1(fat_per_100g.max(0.0) * ratio),
        }
    }

    /// Combine two nutrition totals with clean 1-decimal rounding.
    #[must_use]
    pub fn combine(self, other: Self) -> Self {
        Self {
            kcal: round1(self.kcal + other.kcal),
            protein_g: round1(self.protein_g + other.protein_g),
            carbs_g: round1(self.carbs_g + other.carbs_g),
            fat_g: round1(self.fat_g + other.fat_g),
        }
    }

    /// Scale all fields by a multiplier (e.g. 0.5x or 1.5x template portion).
    #[must_use]
    pub fn scale(self, factor: f64) -> Self {
        let f = factor.max(0.0);
        Self {
            kcal: round1(self.kcal * f),
            protein_g: round1(self.protein_g * f),
            carbs_g: round1(self.carbs_g * f),
            fat_g: round1(self.fat_g * f),
        }
    }
}

/// Round to 1 decimal place cleanly.
#[must_use]
pub fn round1(v: f64) -> f64 {
    if !v.is_finite() {
        return 0.0;
    }
    (v * 10.0).round() / 10.0
}

/// User body parameters and weight-loss goal profile.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UserProfile {
    pub user_id: String,
    pub sex: Sex,
    pub birth_year: i32,
    pub height_cm: f64,
    pub activity_level: ActivityLevel,
    pub start_weight_kg: f64,
    pub target_weight_kg: f64,
    /// Target date in `YYYY-MM-DD`.
    pub target_date: String,
    /// Optional user-locked manual daily calorie target.
    pub custom_daily_kcal: Option<i32>,
    /// Enable 14-day adaptive TDEE feedback loop.
    pub adaptive_enabled: bool,
    pub updated_at: String,
}

/// Status of the 14-day adaptive TDEE engine.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum AdaptiveStatus {
    Disabled,
    Collecting {
        span_days: usize,
        weigh_in_days: usize,
        intake_days: usize,
        required_span_days: usize,
        required_weigh_ins: usize,
        required_intake_days: usize,
        message: String,
    },
    Active {
        observed_tdee_kcal: i32,
        delta_vs_formula_kcal: i32,
        weight_slope_kg_per_week: f64,
        avg_daily_intake_kcal: i32,
        sample_days: usize,
        message: String,
    },
}

/// Computed weight-loss plan telemetry.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlanSummary {
    pub current_weight_kg: f64,
    pub target_weight_kg: f64,
    pub remaining_kg: f64,
    pub days_remaining: i64,
    pub bmr_kcal: i32,
    pub formula_tdee_kcal: i32,
    pub adaptive_tdee_kcal: Option<i32>,
    pub effective_tdee_kcal: i32,
    pub recommended_daily_kcal: i32,
    pub daily_deficit_kcal: i32,
    pub planned_weekly_rate_kg: f64,
    pub safety_floor_applied: bool,
    pub aggressive_rate_warning: bool,
    pub estimated_goal_date: Option<String>,
    pub adaptive_status: AdaptiveStatus,
}

/// One weigh-in record.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WeightLog {
    pub id: String,
    pub user_id: String,
    pub date: String,
    pub weight_kg: f64,
    pub body_fat_pct: Option<f64>,
    pub note: Option<String>,
    pub created_at: String,
}

/// Raw weigh-in point + 7-day EWMA smoothed value.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WeightTrendPoint {
    pub date: String,
    pub weight_kg: f64,
    pub ewma_kg: f64,
}

/// Summary statistics for a weight time series.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct WeightTrendSummary {
    pub latest_date: Option<String>,
    pub latest_kg: Option<f64>,
    pub latest_ewma_kg: Option<f64>,
    pub delta_7d_kg: Option<f64>,
    pub delta_30d_kg: Option<f64>,
    pub slope_kg_per_week: Option<f64>,
}

/// Daily intake summary used as input to adaptive TDEE calculation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DailyIntakePoint {
    pub date: String,
    pub intake_kcal: f64,
    pub exercise_kcal: f64,
}

/// Personal food item saved in a user's library (e.g. regular canteen dish).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FoodItem {
    pub id: String,
    pub user_id: String,
    pub name: String,
    pub category: String,
    pub unit_label: String,
    pub default_grams: f64,
    pub kcal_per_100g: f64,
    pub protein_per_100g: f64,
    pub carbs_per_100g: f64,
    pub fat_per_100g: f64,
    pub is_favorite: bool,
    pub use_count: i64,
    pub photo_path: Option<String>,
    pub source: FoodSource,
    pub created_at: String,
    pub updated_at: String,
}

/// Built-in common Chinese food entry for offline/no-API fallback search.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BuiltinFood {
    pub id: &'static str,
    pub name: &'static str,
    pub aliases: &'static str,
    pub category: &'static str,
    pub unit_label: &'static str,
    pub default_grams: f64,
    pub kcal_per_100g: f64,
    pub protein_per_100g: f64,
    pub carbs_per_100g: f64,
    pub fat_per_100g: f64,
}

/// Single food line inside a meal log or meal template.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MealItem {
    pub name: String,
    pub grams: f64,
    pub kcal_per_100g: f64,
    pub protein_per_100g: f64,
    pub carbs_per_100g: f64,
    pub fat_per_100g: f64,
    /// Deterministically computed by `Nutrition::from_per_100g`.
    pub nutrition: Nutrition,
}

/// Input payload for creating a meal item (nutrition is always recomputed deterministically).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MealItemInput {
    pub name: String,
    pub grams: f64,
    pub kcal_per_100g: f64,
    pub protein_per_100g: f64,
    pub carbs_per_100g: f64,
    pub fat_per_100g: f64,
}

impl MealItemInput {
    /// Convert into a normalized [`MealItem`] with deterministically computed totals.
    #[must_use]
    pub fn into_meal_item(self) -> MealItem {
        let grams = round1(self.grams.max(0.0));
        let kcal_per_100g = round1(self.kcal_per_100g.max(0.0));
        let protein_per_100g = round1(self.protein_per_100g.max(0.0));
        let carbs_per_100g = round1(self.carbs_per_100g.max(0.0));
        let fat_per_100g = round1(self.fat_per_100g.max(0.0));
        let nutrition = Nutrition::from_per_100g(
            grams,
            kcal_per_100g,
            protein_per_100g,
            carbs_per_100g,
            fat_per_100g,
        );
        MealItem {
            name: self.name.trim().to_string(),
            grams,
            kcal_per_100g,
            protein_per_100g,
            carbs_per_100g,
            fat_per_100g,
            nutrition,
        }
    }
}

/// Sum nutrition across a slice of meal items.
#[must_use]
pub fn sum_meal_items(items: &[MealItem]) -> Nutrition {
    items.iter().fold(Nutrition::default(), |acc, item| {
        acc.combine(item.nutrition)
    })
}

/// Saved reusable combo meal (e.g. regular canteen set).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MealTemplate {
    pub id: String,
    pub user_id: String,
    pub name: String,
    pub note: Option<String>,
    pub items: Vec<MealItem>,
    pub total_nutrition: Nutrition,
    pub use_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

/// Logged meal record.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MealLog {
    pub id: String,
    pub user_id: String,
    pub date: String,
    pub meal_type: MealType,
    pub note: Option<String>,
    pub photo_path: Option<String>,
    pub ai_prompt: Option<String>,
    pub items: Vec<MealItem>,
    pub total_nutrition: Nutrition,
    pub created_at: String,
}

/// Logged exercise / workout record.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ExerciseLog {
    pub id: String,
    pub user_id: String,
    pub date: String,
    pub name: String,
    pub duration_min: i32,
    pub kcal: f64,
    pub source: ExerciseSource,
    pub note: Option<String>,
    pub created_at: String,
}

/// Built-in MET exercise preset for offline calculation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ExercisePreset {
    pub id: &'static str,
    pub name: &'static str,
    pub category: &'static str,
    pub met: f64,
}

/// One dish returned by AI vision/text food recognition.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AnalyzedDish {
    pub name: String,
    pub estimated_grams: f64,
    pub kcal_per_100g: f64,
    pub protein_per_100g: f64,
    pub carbs_per_100g: f64,
    pub fat_per_100g: f64,
    pub confidence: String,
    pub notes: Option<String>,
    /// Deterministically computed from `estimated_grams` and per-100g macros.
    #[serde(default)]
    pub nutrition: Nutrition,
}

impl AnalyzedDish {
    /// Recompute `nutrition` deterministically from `estimated_grams` and per-100g values.
    pub fn recompute_nutrition(&mut self) {
        self.estimated_grams = round1(self.estimated_grams.max(0.0));
        self.kcal_per_100g = round1(self.kcal_per_100g.max(0.0));
        self.protein_per_100g = round1(self.protein_per_100g.max(0.0));
        self.carbs_per_100g = round1(self.carbs_per_100g.max(0.0));
        self.fat_per_100g = round1(self.fat_per_100g.max(0.0));
        self.nutrition = Nutrition::from_per_100g(
            self.estimated_grams,
            self.kcal_per_100g,
            self.protein_per_100g,
            self.carbs_per_100g,
            self.fat_per_100g,
        );
    }
}

/// Full AI food analysis response.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AiFoodAnalysisResult {
    pub dishes: Vec<AnalyzedDish>,
    pub total_nutrition: Nutrition,
    pub overall_note: String,
    pub model_used: String,
}

impl AiFoodAnalysisResult {
    /// Normalize all dish nutrition values and recompute `total_nutrition` deterministically.
    pub fn recompute_totals(&mut self) {
        let mut total = Nutrition::default();
        for dish in &mut self.dishes {
            dish.recompute_nutrition();
            total = total.combine(dish.nutrition);
        }
        self.total_nutrition = total;
    }
}

/// AI natural-language exercise estimation result.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AiExerciseEstimate {
    pub name: String,
    pub duration_min: i32,
    pub estimated_kcal: f64,
    pub reasoning: String,
    pub model_used: String,
}

/// Household member's read-only daily accountability summary.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FamilyMemberToday {
    pub user_id: String,
    pub display_name: String,
    pub is_me: bool,
    pub target_kcal: Option<i32>,
    pub consumed_kcal: f64,
    pub exercise_kcal: f64,
    pub meal_count: usize,
    pub weight_logged: bool,
    /// Only populated when the member explicitly enables `share_weight_value`.
    pub weight_kg: Option<f64>,
    pub weight_delta_7d: Option<f64>,
    pub streak_days: usize,
    pub cheered_by_me: bool,
    pub cheers_received: usize,
}
