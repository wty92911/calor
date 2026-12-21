//! Meal logs, personal food library, meal templates, and starter breakfast templates.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use cal_core::{
    BuiltinFood, FoodItem, MealItemInput, MealLog, MealTemplate, MealType, round1,
    search_builtin_foods,
};
use cal_store::{FoodPatch, MealPatch, NewFood, NewMeal, NewTemplate, Store, TemplatePatch};
use serde::{Deserialize, Serialize};

use super::{non_blank, resolve_date};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::state::AppState;

const BUILTIN_SEARCH_LIMIT: usize = 40;

#[derive(Deserialize)]
pub struct DateQuery {
    #[serde(default)]
    date: Option<String>,
}

#[derive(Deserialize)]
pub struct FoodsQuery {
    #[serde(default)]
    q: Option<String>,
    #[serde(default)]
    scope: Option<String>,
}

#[derive(Serialize)]
pub struct FoodsSearchResponse {
    personal: Vec<FoodItem>,
    builtin: Vec<&'static BuiltinFood>,
}

#[derive(Deserialize)]
pub struct LogTemplateRequest {
    date: String,
    meal_type: MealType,
    #[serde(default)]
    multiplier: Option<f64>,
    #[serde(default)]
    note: Option<String>,
}

fn item(name: &str, grams: f64, kcal: f64, protein: f64, carbs: f64, fat: f64) -> MealItemInput {
    MealItemInput {
        name: name.to_string(),
        grams,
        kcal_per_100g: kcal,
        protein_per_100g: protein,
        carbs_per_100g: carbs,
        fat_per_100g: fat,
    }
}

fn starter_templates() -> [NewTemplate; 2] {
    let eggs = || item("水煮蛋", 100.0, 144.0, 13.3, 2.8, 8.8);
    let milk = || item("脱脂牛奶", 200.0, 34.0, 3.4, 5.0, 0.1);
    [
        NewTemplate {
            name: "固定早餐（含全麦面包）".to_string(),
            note: Some("2个水煮蛋 + 200ml脱脂牛奶 + 1片全麦面包".to_string()),
            items: vec![
                eggs(),
                milk(),
                item("全麦面包", 35.0, 246.0, 9.0, 44.0, 3.5),
            ],
        },
        NewTemplate {
            name: "固定早餐（无面包）".to_string(),
            note: Some("2个水煮蛋 + 200ml脱脂牛奶".to_string()),
            items: vec![eggs(), milk()],
        },
    ]
}

/// Give a new account two ready-to-log breakfasts. Failure never blocks account creation.
pub(super) fn seed_starter_templates(store: &Store, user_id: &str) {
    for template in starter_templates() {
        if let Err(err) = store.create_template(user_id, &template) {
            tracing::warn!("failed to seed starter template {}: {err}", template.name);
        }
    }
}

// ---------------------------------------------------------------------------
// Meals
// ---------------------------------------------------------------------------

pub async fn list_meals(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<DateQuery>,
) -> Result<Json<Vec<MealLog>>, ApiError> {
    let date = resolve_date(query.date.as_deref())?.to_string();
    Ok(Json(
        state.store.list_meals_by_date(&current.user.id, &date)?,
    ))
}

pub async fn create_meal(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(meal): ApiJson<NewMeal>,
) -> Result<Json<MealLog>, ApiError> {
    Ok(Json(state.store.create_meal(&current.user.id, &meal)?))
}

pub async fn update_meal(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<String>,
    ApiJson(patch): ApiJson<MealPatch>,
) -> Result<Json<MealLog>, ApiError> {
    Ok(Json(state.store.update_meal(
        &current.user.id,
        &id,
        &patch,
    )?))
}

pub async fn delete_meal(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    state.store.delete_meal(&current.user.id, &id)?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------
// Personal food library + built-in catalogue
// ---------------------------------------------------------------------------

pub async fn search_foods(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<FoodsQuery>,
) -> Result<Json<FoodsSearchResponse>, ApiError> {
    let (personal, builtin) = match query.scope.as_deref().unwrap_or("all") {
        "all" => (true, true),
        "personal" => (true, false),
        "builtin" => (false, true),
        _ => {
            return Err(ApiError::bad_request(
                "scope 只能是 all、personal 或 builtin",
            ));
        }
    };
    let q = non_blank(query.q.as_deref());
    Ok(Json(FoodsSearchResponse {
        personal: if personal {
            state.store.list_foods(&current.user.id, q)?
        } else {
            Vec::new()
        },
        builtin: if builtin {
            search_builtin_foods(q.unwrap_or_default(), BUILTIN_SEARCH_LIMIT)
        } else {
            Vec::new()
        },
    }))
}

pub async fn create_food(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(food): ApiJson<NewFood>,
) -> Result<Json<FoodItem>, ApiError> {
    Ok(Json(state.store.create_food(&current.user.id, &food)?))
}

pub async fn update_food(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<String>,
    ApiJson(patch): ApiJson<FoodPatch>,
) -> Result<Json<FoodItem>, ApiError> {
    Ok(Json(state.store.update_food(
        &current.user.id,
        &id,
        &patch,
    )?))
}

pub async fn delete_food(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    state.store.delete_food(&current.user.id, &id)?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------
// Meal templates
// ---------------------------------------------------------------------------

pub async fn list_templates(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<MealTemplate>>, ApiError> {
    Ok(Json(state.store.list_templates(&current.user.id)?))
}

pub async fn create_template(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(template): ApiJson<NewTemplate>,
) -> Result<Json<MealTemplate>, ApiError> {
    Ok(Json(
        state.store.create_template(&current.user.id, &template)?,
    ))
}

pub async fn update_template(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<String>,
    ApiJson(patch): ApiJson<TemplatePatch>,
) -> Result<Json<MealTemplate>, ApiError> {
    Ok(Json(state.store.update_template(
        &current.user.id,
        &id,
        &patch,
    )?))
}

pub async fn delete_template(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    state.store.delete_template(&current.user.id, &id)?;
    Ok(StatusCode::NO_CONTENT)
}

/// Log a whole template as one meal, scaled by `multiplier` (0.1–10). The store bumps the
/// template's `use_count` in the same transaction.
pub async fn log_template(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<String>,
    ApiJson(req): ApiJson<LogTemplateRequest>,
) -> Result<Json<MealLog>, ApiError> {
    let user_id = current.user.id.as_str();
    let template = state
        .store
        .get_template(user_id, &id)?
        .ok_or_else(|| ApiError::not_found("套餐不存在"))?;
    let multiplier = req
        .multiplier
        .filter(|m| m.is_finite())
        .unwrap_or(1.0)
        .clamp(0.1, 10.0);
    let items = template
        .items
        .iter()
        .map(|i| MealItemInput {
            name: i.name.clone(),
            grams: round1(i.grams * multiplier),
            kcal_per_100g: i.kcal_per_100g,
            protein_per_100g: i.protein_per_100g,
            carbs_per_100g: i.carbs_per_100g,
            fat_per_100g: i.fat_per_100g,
        })
        .collect();
    let note = non_blank(req.note.as_deref()).map_or(template.name, str::to_string);
    let meal = NewMeal {
        date: req.date,
        meal_type: req.meal_type,
        note: Some(note),
        photo_path: None,
        ai_prompt: None,
        items,
        source_food_ids: Vec::new(),
        source_template_id: Some(id),
    };
    Ok(Json(state.store.create_meal(user_id, &meal)?))
}
