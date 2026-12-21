//! Household AI settings (key never returned in full) and personal data export.

use axum::Json;
use axum::extract::State;
use axum::http::header;
use axum::response::{IntoResponse, Response};
use cal_ai::{AiClient, AiHealthCheck, mask_api_key};
use cal_store::UserExportBundle;
use serde::{Deserialize, Serialize};

use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiQuery};
use crate::state::{AiSource, AppState};

#[derive(Serialize)]
pub struct AiSettingsResponse {
    base_url: String,
    model: String,
    has_api_key: bool,
    api_key_masked: String,
    source: AiSource,
}

#[derive(Deserialize)]
pub struct UpdateAiSettingsRequest {
    base_url: String,
    model: String,
    #[serde(default)]
    api_key: Option<String>,
    #[serde(default)]
    clear_api_key: bool,
}

#[derive(Deserialize)]
pub struct ExportQuery {
    #[serde(default)]
    format: Option<String>,
}

fn ai_settings(state: &AppState) -> Result<AiSettingsResponse, ApiError> {
    let resolved = state.resolve_ai()?;
    let config = resolved.config;
    Ok(AiSettingsResponse {
        has_api_key: !config.api_key.trim().is_empty(),
        api_key_masked: mask_api_key(&config.api_key),
        base_url: config.base_url,
        model: config.model,
        source: resolved.source,
    })
}

pub async fn get_ai(
    State(state): State<AppState>,
    _current: CurrentUser,
) -> Result<Json<AiSettingsResponse>, ApiError> {
    Ok(Json(ai_settings(&state)?))
}

/// A blank `api_key` keeps the stored key; only `clear_api_key` removes it.
pub async fn put_ai(
    State(state): State<AppState>,
    _current: CurrentUser,
    ApiJson(req): ApiJson<UpdateAiSettingsRequest>,
) -> Result<Json<AiSettingsResponse>, ApiError> {
    state.store.upsert_ai_settings(
        &req.base_url,
        &req.model,
        req.api_key.as_deref(),
        req.clear_api_key,
    )?;
    Ok(Json(ai_settings(&state)?))
}

/// Connectivity failures are a normal test outcome, reported as `ok: false`.
pub async fn test_ai(
    State(state): State<AppState>,
    _current: CurrentUser,
) -> Result<Json<AiHealthCheck>, ApiError> {
    let config = state.resolve_ai()?.config;
    let model = config.model.clone();
    let result = match AiClient::new(config) {
        Ok(client) => client.test_connection().await,
        Err(err) => Err(err),
    };
    Ok(Json(result.unwrap_or_else(|err| AiHealthCheck {
        ok: false,
        latency_ms: 0,
        model,
        message: err.user_message(),
    })))
}

pub async fn export(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<ExportQuery>,
) -> Result<Response, ApiError> {
    let format = query.format.as_deref().unwrap_or("json");
    if format != "json" && format != "csv" {
        return Err(ApiError::bad_request("导出格式只能是 json 或 csv"));
    }
    let bundle = state.store.export_user_data(&current.user.id)?;
    let (content_type, filename, body) = if format == "csv" {
        (
            "text/csv; charset=utf-8",
            "calor-export.csv",
            export_csv(&bundle),
        )
    } else {
        (
            "application/json",
            "calor-export.json",
            serde_json::to_string_pretty(&bundle).map_err(ApiError::internal)?,
        )
    };
    Ok((
        [
            (header::CONTENT_TYPE, content_type.to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{filename}\""),
            ),
            (header::CACHE_CONTROL, "no-store".to_string()),
        ],
        body,
    )
        .into_response())
}

const CSV_HEADER: &str = "record_type,date,meal_type,name,grams,kcal,protein_g,carbs_g,fat_g,\
duration_min,weight_kg,body_fat_pct,source,note";

/// Quote a free-text cell; a leading formula character is neutralized for spreadsheet apps.
fn text_cell(raw: &str) -> String {
    let guarded = if raw.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        format!("'{raw}")
    } else {
        raw.to_string()
    };
    if guarded.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", guarded.replace('"', "\"\""))
    } else {
        guarded
    }
}

fn opt_num(value: Option<f64>) -> String {
    value.map(|v| v.to_string()).unwrap_or_default()
}

/// One UTF-8 (BOM) sheet: a row per meal item, weigh-in, and exercise, oldest first by type.
fn export_csv(bundle: &UserExportBundle) -> String {
    let mut out = String::from("\u{feff}");
    out.push_str(CSV_HEADER);
    out.push_str("\r\n");
    let mut row = |cells: [String; 14]| {
        out.push_str(&cells.join(","));
        out.push_str("\r\n");
    };
    for meal in &bundle.meals {
        let note = meal.note.as_deref().unwrap_or_default();
        for item in &meal.items {
            row([
                "meal".into(),
                meal.date.clone(),
                meal.meal_type.as_str().into(),
                text_cell(&item.name),
                item.grams.to_string(),
                item.nutrition.kcal.to_string(),
                item.nutrition.protein_g.to_string(),
                item.nutrition.carbs_g.to_string(),
                item.nutrition.fat_g.to_string(),
                String::new(),
                String::new(),
                String::new(),
                String::new(),
                text_cell(note),
            ]);
        }
    }
    for weight in &bundle.weights {
        row([
            "weight".into(),
            weight.date.clone(),
            String::new(),
            String::new(),
            String::new(),
            String::new(),
            String::new(),
            String::new(),
            String::new(),
            String::new(),
            weight.weight_kg.to_string(),
            opt_num(weight.body_fat_pct),
            String::new(),
            text_cell(weight.note.as_deref().unwrap_or_default()),
        ]);
    }
    for exercise in &bundle.exercises {
        let source = serde_json::to_value(exercise.source)
            .ok()
            .and_then(|v| v.as_str().map(str::to_string))
            .unwrap_or_default();
        row([
            "exercise".into(),
            exercise.date.clone(),
            String::new(),
            text_cell(&exercise.name),
            String::new(),
            exercise.kcal.to_string(),
            String::new(),
            String::new(),
            String::new(),
            exercise.duration_min.to_string(),
            String::new(),
            String::new(),
            source,
            text_cell(exercise.note.as_deref().unwrap_or_default()),
        ]);
    }
    out
}
