//! OpenAI-compatible food analysis and exercise estimation.

#![forbid(unsafe_code)]

mod client;
mod error;
mod prompts;

pub use client::AiClient;
pub use error::AiError;

use serde::{Deserialize, Serialize};

#[derive(Clone)]
pub struct AiConfig {
    pub base_url: String,
    pub api_key: String,
    pub model: String,
    pub timeout_secs: u64,
}

impl std::fmt::Debug for AiConfig {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AiConfig")
            .field("model", &self.model)
            .field("timeout_secs", &self.timeout_secs)
            .field("configured", &self.is_configured())
            .finish_non_exhaustive()
    }
}

impl Default for AiConfig {
    fn default() -> Self {
        Self {
            base_url: "https://api.openai.com/v1".into(),
            api_key: String::new(),
            model: "gpt-6.1-terra".into(),
            timeout_secs: 45,
        }
    }
}

impl AiConfig {
    #[must_use]
    pub fn is_configured(&self) -> bool {
        !self.api_key.trim().is_empty()
            && !self.base_url.trim().is_empty()
            && !self.model.trim().is_empty()
    }

    #[must_use]
    pub fn mask_api_key(key: &str) -> String {
        mask_api_key(key)
    }
}

/// Only show a known provider prefix and the last four characters of long keys.
#[must_use]
pub fn mask_api_key(key: &str) -> String {
    let key = key.trim();
    let len = key.chars().count();
    if len == 0 {
        return String::new();
    }
    if len <= 12 {
        return "****".into();
    }
    let prefix = if key.starts_with("sk-proj-") {
        "sk-proj-"
    } else if key.starts_with("sk-") {
        "sk-"
    } else {
        ""
    };
    let suffix: String = key.chars().skip(len - 4).collect();
    format!("{prefix}...{suffix}")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiHealthCheck {
    pub ok: bool,
    pub latency_ms: u64,
    pub model: String,
    pub message: String,
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests;
