//! Storage-layer input payloads and records that are not part of the shared `cal-core` model.

use cal_core::{
    ExerciseLog, ExerciseSource, FoodItem, FoodSource, MealItemInput, MealLog, MealTemplate,
    MealType, UserProfile, UserRole, UserSummary, WeightLog,
};
use serde::{Deserialize, Serialize};

/// New household account. `password_hash` must already be an Argon2id PHC string.
#[derive(Clone)]
pub struct NewUser {
    pub username: String,
    pub display_name: String,
    pub password_hash: String,
    pub role: UserRole,
}

impl std::fmt::Debug for NewUser {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("NewUser")
            .field("username", &self.username)
            .field("display_name", &self.display_name)
            .field("password_hash", &"<redacted>")
            .field("role", &self.role)
            .finish()
    }
}

/// User summary plus the stored password hash, for login verification only.
#[derive(Clone)]
pub struct UserWithPassword {
    pub user: UserSummary,
    pub password_hash: String,
}

impl std::fmt::Debug for UserWithPassword {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("UserWithPassword")
            .field("user", &self.user)
            .field("password_hash", &"<redacted>")
            .finish()
    }
}

/// Partial update of a user's display name and family-sharing switches.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct PrivacyUpdate {
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default)]
    pub share_daily_summary: Option<bool>,
    #[serde(default)]
    pub share_weight_value: Option<bool>,
}

/// One device login session (the token itself is never stored, only its SHA-256 hash).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SessionRecord {
    pub id: String,
    pub user_id: String,
    pub device_label: Option<String>,
    pub created_at: String,
    pub last_seen_at: String,
    pub expires_at: String,
}

/// A valid session resolved to its owning user.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionUser {
    pub session: SessionRecord,
    pub user: UserSummary,
}

/// One-time family invite code.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct InviteCode {
    pub code: String,
    pub created_by: String,
    pub created_at: String,
    pub expires_at: String,
}

/// New personal food library entry.
#[derive(Debug, Clone, Deserialize)]
pub struct NewFood {
    pub name: String,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub unit_label: Option<String>,
    pub default_grams: f64,
    pub kcal_per_100g: f64,
    pub protein_per_100g: f64,
    pub carbs_per_100g: f64,
    pub fat_per_100g: f64,
    #[serde(default)]
    pub is_favorite: bool,
    #[serde(default)]
    pub photo_path: Option<String>,
    #[serde(default = "default_food_source")]
    pub source: FoodSource,
}

fn default_food_source() -> FoodSource {
    FoodSource::Manual
}

/// Partial update of a personal food. A blank `photo_path` clears it.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct FoodPatch {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub unit_label: Option<String>,
    #[serde(default)]
    pub default_grams: Option<f64>,
    #[serde(default)]
    pub kcal_per_100g: Option<f64>,
    #[serde(default)]
    pub protein_per_100g: Option<f64>,
    #[serde(default)]
    pub carbs_per_100g: Option<f64>,
    #[serde(default)]
    pub fat_per_100g: Option<f64>,
    #[serde(default)]
    pub is_favorite: Option<bool>,
    #[serde(default)]
    pub photo_path: Option<String>,
}

/// New reusable meal template.
#[derive(Debug, Clone, Deserialize)]
pub struct NewTemplate {
    pub name: String,
    #[serde(default)]
    pub note: Option<String>,
    pub items: Vec<MealItemInput>,
}

/// Partial update of a meal template. A blank `note` clears it.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct TemplatePatch {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub items: Option<Vec<MealItemInput>>,
}

/// New meal log. Totals are always recomputed from `items`.
#[derive(Debug, Clone, Deserialize)]
pub struct NewMeal {
    pub date: String,
    pub meal_type: MealType,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub photo_path: Option<String>,
    #[serde(default)]
    pub ai_prompt: Option<String>,
    pub items: Vec<MealItemInput>,
    /// Personal foods picked for this meal; their `use_count` is incremented.
    #[serde(default)]
    pub source_food_ids: Vec<String>,
    /// Template this meal was logged from; its `use_count` is incremented.
    #[serde(default)]
    pub source_template_id: Option<String>,
}

/// Partial update of a meal log. A blank `note` clears it.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct MealPatch {
    #[serde(default)]
    pub meal_type: Option<MealType>,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub items: Option<Vec<MealItemInput>>,
}

/// New exercise log. `kcal` must already be resolved (manual, MET formula, or AI estimate).
#[derive(Debug, Clone, Deserialize)]
pub struct NewExercise {
    pub date: String,
    pub name: String,
    pub duration_min: i32,
    pub kcal: f64,
    pub source: ExerciseSource,
    #[serde(default)]
    pub note: Option<String>,
}

/// One "cheer" sent from one family member to another for a given day.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FamilyCheer {
    pub id: String,
    pub from_user_id: String,
    pub to_user_id: String,
    pub date: String,
    pub message: Option<String>,
    pub created_at: String,
}

/// Household-shared AI provider settings. `Debug` never prints the API key.
#[derive(Clone, PartialEq, Eq)]
pub struct AiSettingsRecord {
    pub base_url: String,
    pub model: String,
    pub api_key: Option<String>,
    pub updated_at: String,
}

impl std::fmt::Debug for AiSettingsRecord {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AiSettingsRecord")
            .field("base_url", &self.base_url)
            .field("model", &self.model)
            .field("has_api_key", &self.api_key.is_some())
            .field("updated_at", &self.updated_at)
            .finish()
    }
}

/// User correction of an AI dish estimate, kept as calibration feedback.
#[derive(Debug, Clone, Deserialize)]
pub struct NewCalibration {
    pub dish_name: String,
    pub ai_grams: f64,
    pub final_grams: f64,
    pub ai_kcal_per_100g: f64,
    pub final_kcal_per_100g: f64,
    #[serde(default)]
    pub model_used: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
}

/// Stored AI calibration record.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AiCalibration {
    pub id: String,
    pub user_id: String,
    pub dish_name: String,
    pub ai_grams: f64,
    pub final_grams: f64,
    pub ai_kcal_per_100g: f64,
    pub final_kcal_per_100g: f64,
    pub model_used: Option<String>,
    pub note: Option<String>,
    pub created_at: String,
}

/// Full personal history of one user (never includes password hashes or sessions).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UserExportBundle {
    pub exported_at: String,
    pub user: UserSummary,
    pub profile: Option<UserProfile>,
    pub weights: Vec<WeightLog>,
    pub foods: Vec<FoodItem>,
    pub templates: Vec<MealTemplate>,
    pub meals: Vec<MealLog>,
    pub exercises: Vec<ExerciseLog>,
    pub calibrations: Vec<AiCalibration>,
    /// Cheers this user sent or received.
    pub cheers: Vec<FamilyCheer>,
}
