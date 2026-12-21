//! Shared application state and household AI configuration resolution.

use std::path::PathBuf;
use std::sync::Arc;

use cal_ai::{AiClient, AiConfig};
use cal_store::Store;
use serde::Serialize;

use crate::error::ApiError;
use crate::rate_limit::AuthRateLimiter;

/// Where the PWA bundle is served from.
#[derive(Debug, Clone)]
pub enum StaticFiles {
    /// `web/dist` compiled into the binary.
    Embedded,
    /// A live directory (`--static-dir`) for frontend development.
    Dir(PathBuf),
}

/// AI defaults read once from `CALOR_OPENAI_*` at startup. Database settings take precedence.
#[derive(Clone, Default)]
pub struct EnvAiDefaults {
    pub base_url: Option<String>,
    pub api_key: Option<String>,
    pub model: Option<String>,
}

impl std::fmt::Debug for EnvAiDefaults {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("EnvAiDefaults")
            .field("base_url", &self.base_url)
            .field("model", &self.model)
            .field("has_api_key", &self.api_key.is_some())
            .finish()
    }
}

impl EnvAiDefaults {
    #[must_use]
    pub fn from_env() -> Self {
        let read = |name: &str| {
            std::env::var(name)
                .ok()
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        };
        Self {
            base_url: read("CALOR_OPENAI_BASE_URL"),
            api_key: read("CALOR_OPENAI_API_KEY"),
            model: read("CALOR_OPENAI_MODEL"),
        }
    }
}

/// Origin of the effective API key, reported to the settings page.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum AiSource {
    #[serde(rename = "db")]
    Db,
    #[serde(rename = "env")]
    Env,
    #[serde(rename = "none")]
    Unset,
}

/// Effective AI configuration after merging database settings over environment defaults.
pub struct ResolvedAi {
    pub config: AiConfig,
    pub source: AiSource,
}

#[derive(Clone)]
pub struct AppState {
    pub store: Arc<Store>,
    /// Always mark the session cookie `Secure` (in addition to `X-Forwarded-Proto: https`).
    pub secure_cookie: bool,
    pub env_ai: Arc<EnvAiDefaults>,
    pub static_files: Arc<StaticFiles>,
    /// Argon2id cost parameters for newly hashed passwords.
    pub password_params: argon2::Params,
    /// Sliding-window limiter guarding public login and invite-redemption routes.
    pub auth_limiter: Arc<AuthRateLimiter>,
}

impl AppState {
    /// A saved database row wins for base URL and model; the API key falls back to the
    /// environment only when the database holds none.
    pub fn resolve_ai(&self) -> Result<ResolvedAi, ApiError> {
        let defaults = AiConfig::default();
        let env = &*self.env_ai;
        let (base_url, model, db_key) = match self.store.get_ai_settings()? {
            Some(record) => (record.base_url, record.model, record.api_key),
            None => (
                env.base_url.clone().unwrap_or(defaults.base_url),
                env.model.clone().unwrap_or(defaults.model),
                None,
            ),
        };
        let (api_key, source) = match (db_key, env.api_key.clone()) {
            (Some(key), _) => (key, AiSource::Db),
            (None, Some(key)) => (key, AiSource::Env),
            (None, None) => (String::new(), AiSource::Unset),
        };
        Ok(ResolvedAi {
            config: AiConfig {
                base_url,
                api_key,
                model,
                timeout_secs: defaults.timeout_secs,
            },
            source,
        })
    }

    /// Build a client, failing with `ai_unavailable` (503) when no key is configured.
    pub fn ai_client(&self) -> Result<AiClient, ApiError> {
        Ok(AiClient::new(self.resolve_ai()?.config)?)
    }
}
