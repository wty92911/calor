//! Weigh-ins, exercise logs, and the built-in MET presets.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use cal_core::{
    EXERCISE_PRESETS, ExerciseLog, ExercisePreset, ExerciseSource, WeightLog, calculate_met_kcal,
    round1,
};
use cal_store::NewExercise;
use serde::Deserialize;

use super::{body_weight_kg, non_blank, resolve_date};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::state::AppState;

#[derive(Deserialize)]
pub struct DaysQuery {
    #[serde(default)]
    days: Option<u32>,
}

#[derive(Deserialize)]
pub struct DateQuery {
    #[serde(default)]
    date: Option<String>,
}

#[derive(Deserialize)]
pub struct UpsertWeightRequest {
    date: String,
    weight_kg: f64,
    #[serde(default)]
    body_fat_pct: Option<f64>,
    #[serde(default)]
    note: Option<String>,
}

#[derive(Deserialize)]
pub struct CreateExerciseRequest {
    date: String,
    name: String,
    duration_min: i32,
    #[serde(default)]
    kcal: Option<f64>,
    #[serde(default)]
    met: Option<f64>,
    source: ExerciseSource,
    #[serde(default)]
    note: Option<String>,
}

pub async fn list_weights(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<DaysQuery>,
) -> Result<Json<Vec<WeightLog>>, ApiError> {
    let days = query.days.unwrap_or(90).clamp(1, 3650);
    Ok(Json(
        state.store.list_weights(&current.user.id, Some(days))?,
    ))
}

pub async fn upsert_weight(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(req): ApiJson<UpsertWeightRequest>,
) -> Result<Json<WeightLog>, ApiError> {
    Ok(Json(state.store.upsert_weight(
        &current.user.id,
        &req.date,
        req.weight_kg,
        req.body_fat_pct,
        non_blank(req.note.as_deref()),
    )?))
}

pub async fn delete_weight(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    state.store.delete_weight(&current.user.id, &id)?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_exercises(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<DateQuery>,
) -> Result<Json<Vec<ExerciseLog>>, ApiError> {
    let date = resolve_date(query.date.as_deref())?.to_string();
    Ok(Json(
        state
            .store
            .list_exercises_by_date(&current.user.id, &date)?,
    ))
}

pub async fn list_presets(_current: CurrentUser) -> Json<&'static [ExercisePreset]> {
    Json(EXERCISE_PRESETS)
}

/// An explicit `kcal` wins; otherwise it is derived from `met` and the latest weigh-in.
pub async fn create_exercise(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(req): ApiJson<CreateExerciseRequest>,
) -> Result<Json<ExerciseLog>, ApiError> {
    let user_id = current.user.id.as_str();
    let kcal = match (req.kcal, req.met) {
        (Some(kcal), _) => kcal,
        (None, Some(met)) => calculate_met_kcal(
            met,
            body_weight_kg(&state.store, user_id)?,
            req.duration_min,
        ),
        (None, None) => return Err(ApiError::bad_request("请填写消耗热量或选择运动强度")),
    };
    let exercise = NewExercise {
        date: req.date,
        name: req.name,
        duration_min: req.duration_min,
        kcal: round1(kcal),
        source: req.source,
        note: req.note,
    };
    Ok(Json(state.store.create_exercise(user_id, &exercise)?))
}

pub async fn delete_exercise(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    state.store.delete_exercise(&current.user.id, &id)?;
    Ok(StatusCode::NO_CONTENT)
}
