//! PWA bundle hosting: embedded `web/dist` (or `--static-dir`) with SPA fallback.

use std::borrow::Cow;
use std::path::Path;

use axum::body::Body;
use axum::extract::State;
use axum::http::{Method, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use rust_embed::Embed;

use crate::error::ApiError;
use crate::state::{AppState, StaticFiles};

#[derive(Embed)]
#[folder = "../../web/dist"]
#[allow_missing = true]
struct WebDist;

const INDEX: &str = "index.html";

/// Fallback for every path no API route matched.
pub async fn serve(State(state): State<AppState>, method: Method, uri: Uri) -> Response {
    let path = uri.path();
    if path == "/api" || path.starts_with("/api/") {
        return ApiError::not_found("接口不存在").into_response();
    }
    if method != Method::GET && method != Method::HEAD {
        return ApiError::new(
            StatusCode::METHOD_NOT_ALLOWED,
            "method_not_allowed",
            "不支持该请求方法",
        )
        .into_response();
    }
    let rel = match path.trim_start_matches('/') {
        "" => INDEX,
        rel => rel,
    };
    if let Some(bytes) = load(&state.static_files, rel).await {
        return file_response(rel, bytes);
    }
    // Hashed bundles never fall back: a stale chunk must 404 rather than receive HTML.
    if !rel.starts_with("assets/")
        && let Some(bytes) = load(&state.static_files, INDEX).await
    {
        return file_response(INDEX, bytes);
    }
    ApiError::not_found("页面不存在").into_response()
}

async fn load(source: &StaticFiles, rel: &str) -> Option<Cow<'static, [u8]>> {
    if !is_safe_relative(rel) {
        return None;
    }
    match source {
        StaticFiles::Embedded => WebDist::get(rel).map(|file| file.data),
        StaticFiles::Dir(root) => read_regular_file(&root.join(rel)).await.map(Cow::Owned),
    }
}

async fn read_regular_file(path: &Path) -> Option<Vec<u8>> {
    let meta = tokio::fs::metadata(path).await.ok()?;
    if !meta.is_file() {
        return None;
    }
    tokio::fs::read(path).await.ok()
}

/// Only plain `a/b/c.ext` paths: no empty, `.` or `..` segments and no separators or drive markers.
fn is_safe_relative(rel: &str) -> bool {
    rel.split('/').all(|segment| {
        !segment.is_empty()
            && segment != "."
            && segment != ".."
            && !segment.contains(['\\', ':', '\0'])
    })
}

fn file_response(rel: &str, bytes: Cow<'static, [u8]>) -> Response {
    let mime = mime_guess::from_path(rel).first_or_octet_stream();
    let cache = if rel.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    (
        [
            (header::CONTENT_TYPE, mime.essence_str().to_string()),
            (header::CACHE_CONTROL, cache.to_string()),
            (
                header::HeaderName::from_static("x-robots-tag"),
                "noindex, nofollow, noarchive".to_string(),
            ),
        ],
        Body::from(bytes),
    )
        .into_response()
}
