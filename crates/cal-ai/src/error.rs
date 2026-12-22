use thiserror::Error;

// Display strings are user-facing. Keep provider diagnostics out of them.
#[derive(Debug, Error)]
pub enum AiError {
    #[error("AI 尚未配置，可使用本地食物库或手动记录。")]
    NotConfigured,
    #[error("AI 密钥无效，请在设置中检查密钥。")]
    InvalidApiKey,
    #[error("AI 额度已用完，可使用本地食物库或手动记录。")]
    QuotaExceeded,
    #[error("AI 请求过于频繁，请稍后重试。")]
    RateLimited,
    #[error("AI 请求超时，请稍后重试或手动记录。")]
    Timeout,
    #[error("AI 服务暂时不可用（HTTP {status}），请稍后重试。")]
    UpstreamError { status: u16, detail: String },
    #[error("无法解析 AI 估算结果，请重试或手动记录。")]
    InvalidOutput(String),
    #[error("无法连接 AI 服务，请检查网络和服务地址。")]
    HttpClient(String),
}

impl AiError {
    #[must_use]
    pub fn error_code(&self) -> &'static str {
        match self {
            Self::NotConfigured => "ai_unavailable",
            Self::InvalidApiKey => "ai_invalid_key",
            Self::QuotaExceeded => "ai_quota_exceeded",
            Self::RateLimited => "ai_rate_limited",
            Self::Timeout => "ai_timeout",
            Self::UpstreamError { .. } => "ai_upstream_error",
            Self::InvalidOutput(_) => "ai_invalid_output",
            Self::HttpClient(_) => "ai_network_error",
        }
    }

    #[must_use]
    pub fn user_message(&self) -> String {
        self.to_string()
    }
}

impl From<reqwest::Error> for AiError {
    fn from(err: reqwest::Error) -> Self {
        if err.is_timeout() {
            Self::Timeout
        } else {
            let err = err.without_url();
            let mut chain = vec![err.to_string()];
            let mut current = std::error::Error::source(&err);
            while let Some(cause) = current {
                chain.push(cause.to_string());
                current = cause.source();
            }
            Self::HttpClient(chain.join(": "))
        }
    }
}

impl From<serde_json::Error> for AiError {
    fn from(err: serde_json::Error) -> Self {
        Self::InvalidOutput(err.to_string())
    }
}
