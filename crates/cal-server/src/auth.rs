//! Password hashing, session tokens, the `calor_session` cookie, and the auth gate.

use std::time::Duration;

use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::{Algorithm, Argon2, Version};
use axum::extract::{FromRequestParts, Request, State};
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderValue, header};
use axum::middleware::Next;
use axum::response::Response;
use axum_extra::extract::cookie::CookieJar;
use cal_core::UserSummary;
use sha2::{Digest, Sha256};

use crate::error::ApiError;
use crate::state::AppState;

pub const SESSION_COOKIE: &str = "calor_session";
pub const SESSION_TTL: Duration = Duration::from_secs(30 * 24 * 60 * 60);
const MIN_PASSWORD_CHARS: usize = 6;
const MAX_PASSWORD_CHARS: usize = 128;

pub fn validate_password(password: &str) -> Result<(), ApiError> {
    let len = password.chars().count();
    if len < MIN_PASSWORD_CHARS {
        return Err(ApiError::bad_request(format!(
            "密码至少需要 {MIN_PASSWORD_CHARS} 位"
        )));
    }
    if len > MAX_PASSWORD_CHARS {
        return Err(ApiError::bad_request(format!(
            "密码不能超过 {MAX_PASSWORD_CHARS} 位"
        )));
    }
    Ok(())
}

/// Argon2id PHC hash with a fresh random salt, computed off the async runtime.
pub async fn hash_password(password: String, params: argon2::Params) -> Result<String, ApiError> {
    tokio::task::spawn_blocking(move || {
        let salt_bytes: [u8; 16] = rand::random();
        let salt = SaltString::encode_b64(&salt_bytes)?;
        Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
            .hash_password(password.as_bytes(), &salt)
            .map(|hash| hash.to_string())
    })
    .await
    .map_err(ApiError::internal)?
    .map_err(ApiError::internal)
}

/// Verify against a stored PHC string; its embedded parameters are used.
pub async fn verify_password(password: String, stored_hash: String) -> Result<bool, ApiError> {
    tokio::task::spawn_blocking(move || {
        PasswordHash::new(&stored_hash).is_ok_and(|parsed| {
            Argon2::default()
                .verify_password(password.as_bytes(), &parsed)
                .is_ok()
        })
    })
    .await
    .map_err(ApiError::internal)
}

/// 32 random bytes, hex encoded. Only ever sent to the client in the cookie.
fn new_session_token() -> String {
    let bytes: [u8; 32] = rand::random();
    hex::encode(bytes)
}

/// SHA-256 hex digest: the only form of a token that reaches the database.
fn hash_token(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

fn read_session_token(headers: &HeaderMap) -> Option<String> {
    CookieJar::from_headers(headers)
        .get(SESSION_COOKIE)
        .map(|cookie| cookie.value().to_string())
        .filter(|token| !token.is_empty())
}

/// HTTPS is detected from configuration or the tunnel's `X-Forwarded-Proto`.
fn is_secure(state: &AppState, headers: &HeaderMap) -> bool {
    state.secure_cookie
        || headers
            .get("x-forwarded-proto")
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.split(',').next())
            .is_some_and(|proto| proto.trim().eq_ignore_ascii_case("https"))
}

fn cookie_header(value: &str, max_age: u64, secure: bool) -> Result<HeaderValue, ApiError> {
    let secure = if secure { "; Secure" } else { "" };
    HeaderValue::from_str(&format!(
        "{SESSION_COOKIE}={value}; HttpOnly; SameSite=Lax; Path=/; Max-Age={max_age}{secure}"
    ))
    .map_err(ApiError::internal)
}

pub fn clear_session_cookie(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<HeaderValue, ApiError> {
    cookie_header("", 0, is_secure(state, headers))
}

/// Short device name from the User-Agent when the client does not send one.
fn guess_device_label(headers: &HeaderMap) -> &'static str {
    let ua = headers
        .get(header::USER_AGENT)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    [
        ("iPhone", "iPhone"),
        ("iPad", "iPad"),
        ("Android", "Android"),
        ("Macintosh", "Mac"),
        ("Windows", "Windows"),
        ("Linux", "Linux"),
    ]
    .into_iter()
    .find(|(needle, _)| ua.contains(needle))
    .map_or("未知设备", |(_, label)| label)
}

/// Create a device session for `user` and return the `Set-Cookie` value.
pub fn start_session(
    state: &AppState,
    headers: &HeaderMap,
    user: &UserSummary,
    device_label: Option<&str>,
) -> Result<HeaderValue, ApiError> {
    let token = new_session_token();
    let label = device_label
        .map(str::trim)
        .filter(|label| !label.is_empty())
        .unwrap_or_else(|| guess_device_label(headers));
    state
        .store
        .create_session(&user.id, &hash_token(&token), Some(label), SESSION_TTL)?;
    cookie_header(&token, SESSION_TTL.as_secs(), is_secure(state, headers))
}

/// The authenticated member and the session the request arrived on.
#[derive(Debug, Clone)]
pub struct CurrentUser {
    pub user: UserSummary,
    pub session_id: String,
}

/// Resolve the session cookie, if any, to its user.
pub fn authenticate(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<Option<CurrentUser>, ApiError> {
    let Some(token) = read_session_token(headers) else {
        return Ok(None);
    };
    Ok(state
        .store
        .get_session_user(&hash_token(&token))?
        .map(|found| CurrentUser {
            user: found.user,
            session_id: found.session.id,
        }))
}

/// Middleware for every non-public `/api/v1/*` route.
pub async fn require_auth(
    State(state): State<AppState>,
    mut request: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let current = authenticate(&state, request.headers())?.ok_or_else(ApiError::unauthorized)?;
    request.extensions_mut().insert(current);
    Ok(next.run(request).await)
}

impl<S: Send + Sync> FromRequestParts<S> for CurrentUser {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        parts
            .extensions
            .get::<Self>()
            .cloned()
            .ok_or_else(ApiError::unauthorized)
    }
}
