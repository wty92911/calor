//! Structured JSON errors (`{ code, message }`) and extractors that never leak plain-text rejections.

use std::fmt::Display;

use axum::Json;
use axum::extract::multipart::{MultipartError, MultipartRejection};
use axum::extract::rejection::{JsonRejection, PathRejection, QueryRejection};
use axum::extract::{FromRequest, FromRequestParts};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use cal_ai::AiError;
use cal_store::StoreError;
use serde::Serialize;

/// Error returned by every handler. `message` is always user-facing Chinese text.
#[derive(Debug)]
pub struct ApiError {
    status: StatusCode,
    code: &'static str,
    message: String,
}

#[derive(Serialize)]
struct ErrorBody<'a> {
    code: &'a str,
    message: &'a str,
}

impl ApiError {
    pub fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Self {
        Self {
            status,
            code,
            message: message.into(),
        }
    }

    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, "invalid_input", message)
    }

    pub fn unauthorized() -> Self {
        Self::new(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录")
    }

    pub fn forbidden(message: impl Into<String>) -> Self {
        Self::new(StatusCode::FORBIDDEN, "forbidden", message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(StatusCode::NOT_FOUND, "not_found", message)
    }

    /// Log the underlying cause server-side and return a generic 500.
    pub fn internal(err: impl Display) -> Self {
        tracing::error!("internal error: {err}");
        Self::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "internal_error",
            "服务器内部错误，请稍后重试",
        )
    }

    fn invalid_request(detail: impl Display) -> Self {
        tracing::debug!("rejected request: {detail}");
        Self::new(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "请求数据格式不正确，请检查后重试",
        )
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let body = ErrorBody {
            code: self.code,
            message: &self.message,
        };
        (self.status, Json(body)).into_response()
    }
}

impl From<StoreError> for ApiError {
    fn from(err: StoreError) -> Self {
        match err {
            StoreError::NotFound(_) => Self::not_found(err.to_string()),
            StoreError::Conflict(_) => Self::new(StatusCode::CONFLICT, "conflict", err.to_string()),
            StoreError::InvalidInput(_) => Self::bad_request(err.to_string()),
            StoreError::Forbidden(_) => Self::forbidden(err.to_string()),
            StoreError::Db(_) | StoreError::Io(_) | StoreError::Serialization(_) => {
                Self::internal(err)
            }
        }
    }
}

/// AI failures degrade to 503 (temporarily unavailable) or 502 (bad upstream answer), never 500.
impl From<AiError> for ApiError {
    fn from(err: AiError) -> Self {
        let status = match err {
            AiError::NotConfigured
            | AiError::QuotaExceeded
            | AiError::RateLimited
            | AiError::Timeout
            | AiError::HttpClient(_) => StatusCode::SERVICE_UNAVAILABLE,
            AiError::InvalidApiKey | AiError::UpstreamError { .. } | AiError::InvalidOutput(_) => {
                StatusCode::BAD_GATEWAY
            }
        };
        tracing::warn!(code = err.error_code(), "AI request failed: {err:?}");
        Self::new(status, err.error_code(), err.user_message())
    }
}

impl From<JsonRejection> for ApiError {
    fn from(err: JsonRejection) -> Self {
        Self::invalid_request(err)
    }
}

impl From<QueryRejection> for ApiError {
    fn from(err: QueryRejection) -> Self {
        Self::invalid_request(err)
    }
}

impl From<PathRejection> for ApiError {
    fn from(err: PathRejection) -> Self {
        Self::invalid_request(err)
    }
}

impl From<MultipartRejection> for ApiError {
    fn from(err: MultipartRejection) -> Self {
        Self::invalid_request(err)
    }
}

impl From<MultipartError> for ApiError {
    fn from(err: MultipartError) -> Self {
        Self::invalid_request(err)
    }
}

/// JSON body extractor whose rejection is an [`ApiError`].
#[derive(FromRequest)]
#[from_request(via(axum::Json), rejection(ApiError))]
pub struct ApiJson<T>(pub T);

/// Query-string extractor whose rejection is an [`ApiError`].
#[derive(FromRequestParts)]
#[from_request(via(axum::extract::Query), rejection(ApiError))]
pub struct ApiQuery<T>(pub T);

/// Path extractor whose rejection is an [`ApiError`].
#[derive(FromRequestParts)]
#[from_request(via(axum::extract::Path), rejection(ApiError))]
pub struct ApiPath<T>(pub T);
