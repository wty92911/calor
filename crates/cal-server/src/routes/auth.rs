//! First-run setup, login/logout, invite registration, and device sessions.

use axum::Json;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use cal_core::{UserRole, UserSummary};
use cal_store::NewUser;
use serde::{Deserialize, Serialize};

use super::food::seed_starter_templates;
use crate::auth::{
    CurrentUser, authenticate, clear_session_cookie, hash_password, start_session,
    validate_password, verify_password,
};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::rate_limit::client_ip_key;
use crate::state::AppState;

#[derive(Serialize)]
pub struct AuthStatusResponse {
    needs_setup: bool,
    authenticated: bool,
    user: Option<UserSummary>,
}

#[derive(Serialize)]
pub struct AuthUserResponse {
    pub user: UserSummary,
}

#[derive(Deserialize)]
pub struct SetupRequest {
    username: String,
    display_name: String,
    password: String,
    #[serde(default)]
    device_label: Option<String>,
}

#[derive(Deserialize)]
pub struct LoginRequest {
    username: String,
    password: String,
    #[serde(default)]
    device_label: Option<String>,
}

#[derive(Deserialize)]
pub struct RegisterRequest {
    invite_code: String,
    username: String,
    display_name: String,
    password: String,
    #[serde(default)]
    device_label: Option<String>,
}

#[derive(Serialize)]
pub struct SessionInfo {
    id: String,
    device_label: String,
    created_at: String,
    last_seen_at: String,
    is_current: bool,
}

/// Validate and hash a password into a ready-to-store account.
pub(super) async fn new_user(
    state: &AppState,
    username: String,
    display_name: String,
    password: String,
    role: UserRole,
) -> Result<NewUser, ApiError> {
    validate_password(&password)?;
    Ok(NewUser {
        username,
        display_name,
        password_hash: hash_password(password, state.password_params.clone()).await?,
        role,
    })
}

fn logged_in(
    state: &AppState,
    headers: &HeaderMap,
    user: UserSummary,
    device_label: Option<&str>,
) -> Result<Response, ApiError> {
    let cookie = start_session(state, headers, &user, device_label)?;
    Ok((
        [(header::SET_COOKIE, cookie)],
        Json(AuthUserResponse { user }),
    )
        .into_response())
}

pub async fn status(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<AuthStatusResponse>, ApiError> {
    let needs_setup = state.store.count_users()? == 0;
    let user = authenticate(&state, &headers)?.map(|current| current.user);
    Ok(Json(AuthStatusResponse {
        needs_setup,
        authenticated: user.is_some(),
        user,
    }))
}

pub async fn setup(
    State(state): State<AppState>,
    headers: HeaderMap,
    ApiJson(req): ApiJson<SetupRequest>,
) -> Result<Response, ApiError> {
    if state.store.count_users()? > 0 {
        return Err(ApiError::new(
            StatusCode::CONFLICT,
            "already_initialized",
            "家庭已完成初始化，请直接登录",
        ));
    }
    let account = new_user(
        &state,
        req.username,
        req.display_name,
        req.password,
        UserRole::Admin,
    )
    .await?;
    let user = state.store.create_user(&account)?;
    seed_starter_templates(&state.store, &user.id);
    logged_in(&state, &headers, user, req.device_label.as_deref())
}

pub async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    ApiJson(req): ApiJson<LoginRequest>,
) -> Result<Response, ApiError> {
    let ip_key = format!("login:ip:{}", client_ip_key(&headers));
    let user_key = format!("login:user:{}", req.username.trim().to_ascii_lowercase());
    if state.auth_limiter.is_limited(&ip_key) || state.auth_limiter.is_limited(&user_key) {
        return Err(ApiError::new(
            StatusCode::TOO_MANY_REQUESTS,
            "too_many_requests",
            "登录失败次数过多，请 15 分钟后再试",
        ));
    }
    let invalid = || {
        ApiError::new(
            StatusCode::UNAUTHORIZED,
            "invalid_credentials",
            "用户名或密码错误",
        )
    };
    let Some(found) = state
        .store
        .get_user_with_password_by_username(req.username.trim())?
    else {
        state.auth_limiter.record_failure(&ip_key);
        state.auth_limiter.record_failure(&user_key);
        return Err(invalid());
    };
    if !verify_password(req.password, found.password_hash).await? {
        state.auth_limiter.record_failure(&ip_key);
        state.auth_limiter.record_failure(&user_key);
        return Err(invalid());
    }
    state.auth_limiter.clear(&ip_key);
    state.auth_limiter.clear(&user_key);
    logged_in(&state, &headers, found.user, req.device_label.as_deref())
}

pub async fn register(
    State(state): State<AppState>,
    headers: HeaderMap,
    ApiJson(req): ApiJson<RegisterRequest>,
) -> Result<Response, ApiError> {
    let ip_key = format!("register:ip:{}", client_ip_key(&headers));
    if state.auth_limiter.is_limited(&ip_key) {
        return Err(ApiError::new(
            StatusCode::TOO_MANY_REQUESTS,
            "too_many_requests",
            "邀请码尝试次数过多，请 15 分钟后再试",
        ));
    }
    let account = new_user(
        &state,
        req.username,
        req.display_name,
        req.password,
        UserRole::Member,
    )
    .await?;
    let user = match state.store.consume_invite_code(&req.invite_code, &account) {
        Ok(user) => user,
        Err(err) => {
            state.auth_limiter.record_failure(&ip_key);
            return Err(err.into());
        }
    };
    state.auth_limiter.clear(&ip_key);
    seed_starter_templates(&state.store, &user.id);
    logged_in(&state, &headers, user, req.device_label.as_deref())
}

pub async fn logout(
    State(state): State<AppState>,
    current: CurrentUser,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    state
        .store
        .delete_session_by_id(&current.user.id, &current.session_id)?;
    let cookie = clear_session_cookie(&state, &headers)?;
    Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, cookie)]).into_response())
}

pub async fn list_sessions(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<SessionInfo>>, ApiError> {
    let sessions = state.store.list_user_sessions(&current.user.id)?;
    Ok(Json(
        sessions
            .into_iter()
            .map(|session| SessionInfo {
                is_current: session.id == current.session_id,
                id: session.id,
                device_label: session
                    .device_label
                    .unwrap_or_else(|| "未知设备".to_string()),
                created_at: session.created_at,
                last_seen_at: session.last_seen_at,
            })
            .collect(),
    ))
}

/// Revoking the session in use also clears this browser's cookie.
pub async fn revoke_session(
    State(state): State<AppState>,
    current: CurrentUser,
    headers: HeaderMap,
    ApiPath(id): ApiPath<String>,
) -> Result<Response, ApiError> {
    state.store.delete_session_by_id(&current.user.id, &id)?;
    if id == current.session_id {
        let cookie = clear_session_cookie(&state, &headers)?;
        return Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, cookie)]).into_response());
    }
    Ok(StatusCode::NO_CONTENT.into_response())
}
