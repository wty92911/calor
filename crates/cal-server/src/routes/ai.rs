//! AI photo/text food analysis, refinement, exercise estimation, and meal photo download.
//! Every AI failure maps to a structured 502/503 so the UI can fall back to manual entry.

use axum::Json;
use axum::extract::{Multipart, State};
use axum::http::header;
use axum::response::{IntoResponse, Response};
use cal_core::{AiExerciseEstimate, AiFoodAnalysisResult, AnalyzedDish};
use cal_store::StoreError;
use serde::{Deserialize, Serialize};

use super::{body_weight_kg, non_blank};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::state::AppState;

/// Recently eaten dish names given to the model as naming hints.
const RECENT_FOOD_HINTS: usize = 20;

#[derive(Serialize)]
pub struct AnalyzePhotoResponse {
    photo_path: String,
    analysis: AiFoodAnalysisResult,
}

#[derive(Serialize)]
pub struct AnalyzeFoodResponse {
    analysis: AiFoodAnalysisResult,
}

#[derive(Deserialize)]
pub struct RefineFoodRequest {
    #[serde(default)]
    photo_path: Option<String>,
    prior_dishes: Vec<AnalyzedDish>,
    refinement_note: String,
}

#[derive(Deserialize)]
pub struct DescriptionRequest {
    description: String,
}

/// Photo extension from the part's MIME type, falling back to its file name.
fn photo_ext(content_type: Option<&str>, file_name: Option<&str>) -> String {
    match content_type {
        Some("image/jpeg") => "jpg".to_string(),
        Some("image/png") => "png".to_string(),
        Some("image/webp") => "webp".to_string(),
        _ => file_name
            .and_then(|name| name.rsplit_once('.'))
            .map_or_else(|| "jpg".to_string(), |(_, ext)| ext.to_ascii_lowercase()),
    }
}

fn photo_mime(ext: &str) -> &'static str {
    match ext {
        "png" => "image/png",
        "webp" => "image/webp",
        _ => "image/jpeg",
    }
}

fn required_text(raw: &str, field: &str) -> Result<String, ApiError> {
    non_blank(Some(raw))
        .map(str::to_string)
        .ok_or_else(|| ApiError::bad_request(format!("{field}不能为空")))
}

/// Multipart `image` (+ optional `hint`). The photo is stored first so the meal can reference
/// it; if the analysis then fails, the orphaned photo is removed again.
pub async fn analyze_photo(
    State(state): State<AppState>,
    current: CurrentUser,
    mut multipart: Multipart,
) -> Result<Json<AnalyzePhotoResponse>, ApiError> {
    let client = state.ai_client()?;
    let mut image: Option<(Vec<u8>, String)> = None;
    let mut hint: Option<String> = None;
    while let Some(field) = multipart.next_field().await? {
        match field.name().unwrap_or_default() {
            "image" => {
                let ext = photo_ext(field.content_type(), field.file_name());
                image = Some((field.bytes().await?.to_vec(), ext));
            }
            "hint" => hint = Some(field.text().await?),
            _ => {}
        }
    }
    let (bytes, ext) = image.ok_or_else(|| ApiError::bad_request("请上传餐食照片"))?;

    let user_id = current.user.id.as_str();
    let photo_path = state.store.save_photo(user_id, &bytes, &ext)?;
    let recent = state
        .store
        .list_recent_food_names(user_id, RECENT_FOOD_HINTS)?;
    let mime = photo_mime(&ext);
    match client
        .analyze_food_photo(&bytes, mime, non_blank(hint.as_deref()), &recent)
        .await
    {
        Ok(analysis) => Ok(Json(AnalyzePhotoResponse {
            photo_path,
            analysis,
        })),
        Err(err) => {
            if let Err(cleanup) = state.store.delete_photo(user_id, &photo_path) {
                tracing::warn!("failed to remove photo after AI error: {cleanup}");
            }
            Err(err.into())
        }
    }
}

pub async fn refine_food(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(req): ApiJson<RefineFoodRequest>,
) -> Result<Json<AnalyzeFoodResponse>, ApiError> {
    let client = state.ai_client()?;
    let photo = match non_blank(req.photo_path.as_deref()) {
        Some(filename) => Some(state.store.read_photo(&current.user.id, filename)?),
        None => None,
    };
    let image = photo
        .as_ref()
        .map(|(bytes, mime)| (bytes.as_slice(), mime.as_str()));
    let analysis = client
        .refine_food_analysis(image, &req.prior_dishes, req.refinement_note.trim())
        .await?;
    Ok(Json(AnalyzeFoodResponse { analysis }))
}

pub async fn analyze_text(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(req): ApiJson<DescriptionRequest>,
) -> Result<Json<AnalyzeFoodResponse>, ApiError> {
    let description = required_text(&req.description, "饮食描述")?;
    let client = state.ai_client()?;
    let recent = state
        .store
        .list_recent_food_names(&current.user.id, RECENT_FOOD_HINTS)?;
    let analysis = client.analyze_food_text(&description, &recent).await?;
    Ok(Json(AnalyzeFoodResponse { analysis }))
}

pub async fn estimate_exercise(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(req): ApiJson<DescriptionRequest>,
) -> Result<Json<AiExerciseEstimate>, ApiError> {
    let description = required_text(&req.description, "运动描述")?;
    let client = state.ai_client()?;
    let weight_kg = body_weight_kg(&state.store, &current.user.id)?;
    Ok(Json(
        client.estimate_exercise(&description, weight_kg).await?,
    ))
}

/// Serve one of the caller's own photos. Malformed names read as "not found".
pub async fn get_photo(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(filename): ApiPath<String>,
) -> Result<Response, ApiError> {
    let (bytes, mime) = state
        .store
        .read_photo(&current.user.id, &filename)
        .map_err(|err| match err {
            StoreError::InvalidInput(_) | StoreError::NotFound(_) => {
                ApiError::not_found("图片不存在")
            }
            other => other.into(),
        })?;
    Ok((
        [
            (header::CONTENT_TYPE, mime),
            (header::CACHE_CONTROL, "private, max-age=86400".to_string()),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
        ],
        bytes,
    )
        .into_response())
}
