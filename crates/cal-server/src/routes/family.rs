//! Household members, invites, privacy switches, and the read-only daily family view.

use std::time::Duration;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use cal_core::{FamilyMemberToday, UserRole, UserSummary, compute_weight_trend, round1};
use cal_store::PrivacyUpdate;
use serde::{Deserialize, Serialize};

use super::auth::{AuthUserResponse, new_user};
use super::dashboard::plan_for;
use super::food::seed_starter_templates;
use super::{non_blank, resolve_date};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiQuery};
use crate::state::AppState;

const INVITE_TTL: Duration = Duration::from_secs(24 * 60 * 60);
/// Enough history for a 7-day weight delta even with sparse weigh-ins.
const WEIGHT_DELTA_WINDOW_DAYS: u32 = 60;

#[derive(Serialize)]
pub struct FamilyMemberInfo {
    id: String,
    username: String,
    display_name: String,
    role: UserRole,
    share_daily_summary: bool,
    share_weight_value: bool,
}

impl From<UserSummary> for FamilyMemberInfo {
    fn from(user: UserSummary) -> Self {
        Self {
            id: user.id,
            username: user.username,
            display_name: user.display_name,
            role: user.role,
            share_daily_summary: user.share_daily_summary,
            share_weight_value: user.share_weight_value,
        }
    }
}

#[derive(Serialize)]
pub struct FamilyInviteResponse {
    code: String,
    expires_at: String,
}

#[derive(Deserialize)]
pub struct CreateFamilyMemberRequest {
    username: String,
    display_name: String,
    password: String,
}

#[derive(Deserialize)]
pub struct DateQuery {
    #[serde(default)]
    date: Option<String>,
}

#[derive(Serialize)]
pub struct FamilyTodayResponse {
    date: String,
    members: Vec<FamilyMemberToday>,
}

#[derive(Deserialize)]
pub struct FamilyCheerRequest {
    to_user_id: String,
    date: String,
    #[serde(default)]
    message: Option<String>,
}

fn require_admin(current: &CurrentUser) -> Result<(), ApiError> {
    if current.user.role == UserRole::Admin {
        Ok(())
    } else {
        Err(ApiError::forbidden("只有管理员可以执行此操作"))
    }
}

pub async fn list_members(
    State(state): State<AppState>,
    _current: CurrentUser,
) -> Result<Json<Vec<FamilyMemberInfo>>, ApiError> {
    let users = state.store.list_users()?;
    Ok(Json(
        users.into_iter().map(FamilyMemberInfo::from).collect(),
    ))
}

pub async fn create_invite(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<FamilyInviteResponse>, ApiError> {
    require_admin(&current)?;
    let invite = state
        .store
        .create_invite_code(&current.user.id, INVITE_TTL)?;
    Ok(Json(FamilyInviteResponse {
        code: invite.code,
        expires_at: invite.expires_at,
    }))
}

pub async fn create_member(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(req): ApiJson<CreateFamilyMemberRequest>,
) -> Result<Json<FamilyMemberInfo>, ApiError> {
    require_admin(&current)?;
    let account = new_user(
        &state,
        req.username,
        req.display_name,
        req.password,
        UserRole::Member,
    )
    .await?;
    let user = state.store.create_user(&account)?;
    seed_starter_templates(&state.store, &user.id);
    Ok(Json(user.into()))
}

pub async fn update_privacy(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(update): ApiJson<PrivacyUpdate>,
) -> Result<Json<AuthUserResponse>, ApiError> {
    let user = state.store.update_user_privacy(&current.user.id, &update)?;
    Ok(Json(AuthUserResponse { user }))
}

/// Members who share their daily summary (plus the caller). Weight values and their
/// 7-day delta are only exposed when the member also shares `share_weight_value`.
pub async fn today(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<DateQuery>,
) -> Result<Json<FamilyTodayResponse>, ApiError> {
    let date = resolve_date(query.date.as_deref())?;
    let day = date.to_string();
    let store = &state.store;
    let cheers = store.list_cheers_for_date(&day)?;
    let mut members = Vec::new();
    for member in store.list_users()? {
        let is_me = member.id == current.user.id;
        if !(is_me || member.share_daily_summary) {
            continue;
        }
        let show_weight = is_me || member.share_weight_value;
        let meals = store.list_meals_by_date(&member.id, &day)?;
        let exercises = store.list_exercises_by_date(&member.id, &day)?;
        let weight = store.get_weight_by_date(&member.id, &day)?;
        let weight_delta_7d = if show_weight {
            let history = store.list_weights(&member.id, Some(WEIGHT_DELTA_WINDOW_DAYS))?;
            compute_weight_trend(&history).1.delta_7d_kg
        } else {
            None
        };
        let plan = plan_for(store, &member.id, date)?;
        members.push(FamilyMemberToday {
            target_kcal: plan.map(|plan| plan.recommended_daily_kcal),
            consumed_kcal: round1(meals.iter().map(|m| m.total_nutrition.kcal).sum()),
            exercise_kcal: round1(exercises.iter().map(|e| e.kcal).sum()),
            meal_count: meals.len(),
            weight_logged: weight.is_some(),
            weight_kg: weight.filter(|_| show_weight).map(|w| w.weight_kg),
            weight_delta_7d,
            streak_days: store.count_logging_streak(&member.id, &day)?,
            cheered_by_me: cheers
                .iter()
                .any(|c| c.from_user_id == current.user.id && c.to_user_id == member.id),
            cheers_received: cheers.iter().filter(|c| c.to_user_id == member.id).count(),
            user_id: member.id,
            display_name: member.display_name,
            is_me,
        });
    }
    Ok(Json(FamilyTodayResponse { date: day, members }))
}

pub async fn cheer(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(req): ApiJson<FamilyCheerRequest>,
) -> Result<StatusCode, ApiError> {
    let date = resolve_date(Some(&req.date))?.to_string();
    if req.to_user_id == current.user.id {
        return Err(ApiError::bad_request("不能给自己加油"));
    }
    let recipient = state
        .store
        .get_user_by_id(&req.to_user_id)?
        .ok_or_else(|| ApiError::not_found("家庭成员不存在"))?;
    if !recipient.share_daily_summary {
        return Err(ApiError::forbidden("对方未开启家庭共享"));
    }
    state.store.upsert_cheer(
        &current.user.id,
        &recipient.id,
        &date,
        non_blank(req.message.as_deref()),
    )?;
    Ok(StatusCode::NO_CONTENT)
}
