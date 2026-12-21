//! `/api/v1` route table. Only the health check and the auth entry points are public.

mod activity;
mod ai;
mod auth;
mod dashboard;
mod family;
mod food;
mod settings;

use axum::Json;
use axum::Router;
use axum::extract::DefaultBodyLimit;
use axum::http::StatusCode;
use axum::middleware::from_fn_with_state;
use axum::routing::{delete, get, patch, post};
use cal_store::{MAX_PHOTO_BYTES, Store};
use chrono::{Local, NaiveDate};
use serde::Serialize;
use tower_http::trace::TraceLayer;

use crate::assets;
use crate::auth::require_auth;
use crate::error::ApiError;
use crate::state::AppState;

/// Photo uploads plus multipart framing.
const MAX_BODY_BYTES: usize = MAX_PHOTO_BYTES + 1024 * 1024;

pub fn router(state: AppState) -> Router {
    let public = Router::new()
        .route("/robots.txt", get(robots_txt))
        .route("/api/v1/healthz", get(healthz))
        .route("/api/v1/auth/status", get(auth::status))
        .route("/api/v1/auth/setup", post(auth::setup))
        .route("/api/v1/auth/login", post(auth::login))
        .route("/api/v1/auth/register", post(auth::register));

    let protected = Router::new()
        .route("/api/v1/auth/logout", post(auth::logout))
        .route("/api/v1/auth/sessions", get(auth::list_sessions))
        .route("/api/v1/auth/sessions/{id}", delete(auth::revoke_session))
        .route(
            "/api/v1/family/members",
            get(family::list_members).post(family::create_member),
        )
        .route("/api/v1/family/invites", post(family::create_invite))
        .route("/api/v1/family/today", get(family::today))
        .route("/api/v1/family/cheer", post(family::cheer))
        .route("/api/v1/me/privacy", patch(family::update_privacy))
        .route(
            "/api/v1/profile",
            get(dashboard::get_profile).put(dashboard::put_profile),
        )
        .route("/api/v1/dashboard/today", get(dashboard::today))
        .route("/api/v1/trends", get(dashboard::trends))
        .route(
            "/api/v1/meals",
            get(food::list_meals).post(food::create_meal),
        )
        .route(
            "/api/v1/meals/{id}",
            patch(food::update_meal).delete(food::delete_meal),
        )
        .route(
            "/api/v1/foods",
            get(food::search_foods).post(food::create_food),
        )
        .route(
            "/api/v1/foods/{id}",
            patch(food::update_food).delete(food::delete_food),
        )
        .route(
            "/api/v1/templates",
            get(food::list_templates).post(food::create_template),
        )
        .route(
            "/api/v1/templates/{id}",
            patch(food::update_template).delete(food::delete_template),
        )
        .route("/api/v1/templates/{id}/log", post(food::log_template))
        .route("/api/v1/ai/analyze-photo", post(ai::analyze_photo))
        .route("/api/v1/ai/refine-food", post(ai::refine_food))
        .route("/api/v1/ai/analyze-text", post(ai::analyze_text))
        .route("/api/v1/ai/estimate-exercise", post(ai::estimate_exercise))
        .route("/api/v1/photos/{filename}", get(ai::get_photo))
        .route(
            "/api/v1/weights",
            get(activity::list_weights).post(activity::upsert_weight),
        )
        .route("/api/v1/weights/{id}", delete(activity::delete_weight))
        .route(
            "/api/v1/exercises",
            get(activity::list_exercises).post(activity::create_exercise),
        )
        .route("/api/v1/exercises/presets", get(activity::list_presets))
        .route("/api/v1/exercises/{id}", delete(activity::delete_exercise))
        .route(
            "/api/v1/settings/ai",
            get(settings::get_ai).put(settings::put_ai),
        )
        .route("/api/v1/settings/ai/test", post(settings::test_ai))
        .route("/api/v1/export", get(settings::export))
        .route_layer(from_fn_with_state(state.clone(), require_auth));

    public
        .merge(protected)
        .method_not_allowed_fallback(method_not_allowed)
        .fallback(assets::serve)
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

#[derive(Serialize)]
struct HealthzResponse {
    ok: bool,
    version: &'static str,
}

async fn healthz() -> Json<HealthzResponse> {
    Json(HealthzResponse {
        ok: true,
        version: env!("CARGO_PKG_VERSION"),
    })
}

async fn robots_txt() -> (
    [(axum::http::header::HeaderName, &'static str); 2],
    &'static str,
) {
    (
        [
            (
                axum::http::header::CONTENT_TYPE,
                "text/plain; charset=utf-8",
            ),
            (
                axum::http::header::HeaderName::from_static("x-robots-tag"),
                "noindex, nofollow, noarchive",
            ),
        ],
        "User-agent: *\nDisallow: /\n",
    )
}

async fn method_not_allowed() -> ApiError {
    ApiError::new(
        StatusCode::METHOD_NOT_ALLOWED,
        "method_not_allowed",
        "不支持该请求方法",
    )
}

/// Server-local calendar day.
fn local_today() -> NaiveDate {
    Local::now().date_naive()
}

/// Parse a `YYYY-MM-DD` query/body date; `None` means server-local today.
fn resolve_date(raw: Option<&str>) -> Result<NaiveDate, ApiError> {
    match raw.map(str::trim).filter(|raw| !raw.is_empty()) {
        None => Ok(local_today()),
        Some(raw) => NaiveDate::parse_from_str(raw, "%Y-%m-%d")
            .map_err(|_| ApiError::bad_request("日期格式应为 YYYY-MM-DD")),
    }
}

/// Body weight assumed for exercise estimates before the first weigh-in.
const FALLBACK_WEIGHT_KG: f64 = 65.0;

/// Latest weigh-in, or a neutral default, for MET and AI exercise estimates.
fn body_weight_kg(store: &Store, user_id: &str) -> Result<f64, ApiError> {
    Ok(store
        .get_latest_weight(user_id)?
        .map_or(FALLBACK_WEIGHT_KG, |w| w.weight_kg))
}

/// Trimmed non-empty text, or `None`.
fn non_blank(raw: Option<&str>) -> Option<&str> {
    raw.map(str::trim).filter(|raw| !raw.is_empty())
}
