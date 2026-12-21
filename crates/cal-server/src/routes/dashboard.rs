//! Profile and plan, today's dashboard, and weight/calorie trends.

use std::collections::HashMap;

use axum::Json;
use axum::extract::State;
use cal_core::{
    ActivityLevel, ExerciseLog, MealLog, Nutrition, PlanSummary, Sex, UserProfile, WeightLog,
    WeightTrendPoint, WeightTrendSummary, calculate_plan_summary, compute_weight_trend, round1,
};
use cal_store::Store;
use chrono::{Days, NaiveDate};
use serde::{Deserialize, Serialize};

use super::{local_today, resolve_date};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiQuery};
use crate::state::AppState;

/// Daily target used before the member has filled in a profile.
const DEFAULT_TARGET_KCAL: i32 = 1800;
/// Intake history fed to the adaptive TDEE engine (it looks at the last 21 days).
const INTAKE_HISTORY_DAYS: u64 = 30;
/// Extra weigh-ins loaded before a trend window so the EWMA is warmed up at its first point.
const TREND_WARMUP_DAYS: u32 = 30;

#[derive(Serialize)]
pub struct ProfileResponse {
    profile: Option<UserProfile>,
    plan: Option<PlanSummary>,
}

#[derive(Deserialize)]
pub struct UpsertProfileRequest {
    sex: Sex,
    birth_year: i32,
    height_cm: f64,
    activity_level: ActivityLevel,
    start_weight_kg: f64,
    target_weight_kg: f64,
    target_date: String,
    #[serde(default)]
    custom_daily_kcal: Option<i32>,
    adaptive_enabled: bool,
}

#[derive(Deserialize)]
pub struct DateQuery {
    #[serde(default)]
    date: Option<String>,
}

#[derive(Serialize)]
pub struct TodayDashboardResponse {
    date: String,
    target_kcal: i32,
    consumed: Nutrition,
    exercise_kcal: f64,
    net_kcal: f64,
    remaining_kcal: f64,
    today_weight: Option<WeightLog>,
    latest_weight_kg: Option<f64>,
    streak_days: usize,
    meals: Vec<MealLog>,
    exercises: Vec<ExerciseLog>,
    plan: Option<PlanSummary>,
    ai_configured: bool,
}

#[derive(Deserialize)]
pub struct TrendsQuery {
    #[serde(default)]
    days: Option<u32>,
}

#[derive(Serialize)]
pub struct CalorieSeriesPoint {
    date: String,
    intake_kcal: f64,
    exercise_kcal: f64,
    target_kcal: i32,
    net_kcal: f64,
}

#[derive(Serialize)]
pub struct TrendsResponse {
    days: u32,
    weight_series: Vec<WeightTrendPoint>,
    weight_summary: WeightTrendSummary,
    calorie_series: Vec<CalorieSeriesPoint>,
    plan: Option<PlanSummary>,
}

/// The member's plan as of `today`, or `None` without a profile.
pub(super) fn plan_for(
    store: &Store,
    user_id: &str,
    today: NaiveDate,
) -> Result<Option<PlanSummary>, ApiError> {
    let Some(profile) = store.get_profile(user_id)? else {
        return Ok(None);
    };
    let weights = store.list_weights(user_id, None)?;
    let since = today
        .checked_sub_days(Days::new(INTAKE_HISTORY_DAYS))
        .unwrap_or(today)
        .to_string();
    let intakes = store.list_daily_intakes(user_id, Some(&since))?;
    Ok(Some(calculate_plan_summary(
        &profile, today, &weights, &intakes,
    )))
}

fn target_kcal(plan: Option<&PlanSummary>) -> i32 {
    plan.map_or(DEFAULT_TARGET_KCAL, |plan| plan.recommended_daily_kcal)
}

pub async fn get_profile(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<ProfileResponse>, ApiError> {
    let profile = state.store.get_profile(&current.user.id)?;
    let plan = plan_for(&state.store, &current.user.id, local_today())?;
    Ok(Json(ProfileResponse { profile, plan }))
}

pub async fn put_profile(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(req): ApiJson<UpsertProfileRequest>,
) -> Result<Json<ProfileResponse>, ApiError> {
    let profile = state.store.upsert_profile(&UserProfile {
        user_id: current.user.id.clone(),
        sex: req.sex,
        birth_year: req.birth_year,
        height_cm: req.height_cm,
        activity_level: req.activity_level,
        start_weight_kg: req.start_weight_kg,
        target_weight_kg: req.target_weight_kg,
        target_date: req.target_date,
        custom_daily_kcal: req.custom_daily_kcal,
        adaptive_enabled: req.adaptive_enabled,
        updated_at: String::new(),
    })?;
    let plan = plan_for(&state.store, &current.user.id, local_today())?;
    Ok(Json(ProfileResponse {
        profile: Some(profile),
        plan,
    }))
}

pub async fn today(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<DateQuery>,
) -> Result<Json<TodayDashboardResponse>, ApiError> {
    let date = resolve_date(query.date.as_deref())?;
    let day = date.to_string();
    let store = &state.store;
    let user_id = current.user.id.as_str();

    let meals = store.list_meals_by_date(user_id, &day)?;
    let exercises = store.list_exercises_by_date(user_id, &day)?;
    let plan = plan_for(store, user_id, date)?;
    let target_kcal = target_kcal(plan.as_ref());
    let consumed = meals.iter().fold(Nutrition::default(), |acc, meal| {
        acc.combine(meal.total_nutrition)
    });
    let exercise_kcal = round1(exercises.iter().map(|e| e.kcal).sum());
    let net_kcal = round1(consumed.kcal - exercise_kcal);

    Ok(Json(TodayDashboardResponse {
        target_kcal,
        consumed,
        exercise_kcal,
        net_kcal,
        remaining_kcal: round1(f64::from(target_kcal) - net_kcal),
        today_weight: store.get_weight_by_date(user_id, &day)?,
        latest_weight_kg: store.get_latest_weight(user_id)?.map(|w| w.weight_kg),
        streak_days: store.count_logging_streak(user_id, &day)?,
        meals,
        exercises,
        plan,
        ai_configured: state.resolve_ai()?.config.is_configured(),
        date: day,
    }))
}

pub async fn trends(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<TrendsQuery>,
) -> Result<Json<TrendsResponse>, ApiError> {
    let days = query.days.unwrap_or(30).clamp(7, 365);
    let today = local_today();
    let start = today
        .checked_sub_days(Days::new(u64::from(days - 1)))
        .unwrap_or(today);
    let start_day = start.to_string();
    let store = &state.store;
    let user_id = current.user.id.as_str();

    let weights = store.list_weights(user_id, Some(days + TREND_WARMUP_DAYS))?;
    let (mut weight_series, weight_summary) = compute_weight_trend(&weights);
    weight_series.retain(|point| point.date >= start_day);

    let plan = plan_for(store, user_id, today)?;
    let target_kcal = target_kcal(plan.as_ref());
    let daily: HashMap<String, (f64, f64)> = store
        .list_daily_intakes(user_id, Some(&start_day))?
        .into_iter()
        .map(|p| (p.date, (p.intake_kcal, p.exercise_kcal)))
        .collect();
    let calorie_series = start
        .iter_days()
        .take_while(|day| *day <= today)
        .map(|day| {
            let date = day.to_string();
            let (intake_kcal, exercise_kcal) = daily.get(&date).copied().unwrap_or_default();
            CalorieSeriesPoint {
                net_kcal: round1(intake_kcal - exercise_kcal),
                date,
                intake_kcal,
                exercise_kcal,
                target_kcal,
            }
        })
        .collect();

    Ok(Json(TrendsResponse {
        days,
        weight_series,
        weight_summary,
        calorie_series,
        plan,
    }))
}
