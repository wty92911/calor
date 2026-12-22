use std::time::{Duration, Instant};

use base64::{Engine, engine::general_purpose::STANDARD};
use cal_core::{AiExerciseEstimate, AiFoodAnalysisResult, AnalyzedDish};
use reqwest::{Client, StatusCode};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};

use crate::{AiConfig, AiError, AiHealthCheck, prompts};

#[derive(Debug, Clone)]
pub struct AiClient {
    config: AiConfig,
    http: Client,
}

#[derive(Deserialize)]
struct FoodOutput {
    dishes: Vec<AnalyzedDish>,
    overall_note: String,
}

#[derive(Deserialize)]
struct ExerciseOutput {
    name: String,
    duration_min: i32,
    estimated_kcal: f64,
    reasoning: String,
}

impl AiClient {
    /// Reject incomplete settings before constructing a transport or encoding images.
    pub fn new(config: AiConfig) -> Result<Self, AiError> {
        if !config.is_configured() {
            return Err(AiError::NotConfigured);
        }
        let http = Client::builder()
            .connect_timeout(Duration::from_secs(12))
            .pool_idle_timeout(Duration::from_secs(30))
            .timeout(Duration::from_secs(config.timeout_secs))
            .redirect(reqwest::redirect::Policy::none())
            .build()?;
        Ok(Self { config, http })
    }

    pub async fn analyze_food_photo(
        &self,
        image_bytes: &[u8],
        mime_type: &str,
        hint: Option<&str>,
        recent_foods: &[String],
    ) -> Result<AiFoodAnalysisResult, AiError> {
        self.food(
            json!({"hint": hint, "recent_foods": recent_foods}),
            Some((image_bytes, mime_type)),
        )
        .await
    }

    pub async fn refine_food_analysis(
        &self,
        image_opt: Option<(&[u8], &str)>,
        prior_dishes: &[AnalyzedDish],
        refinement_note: &str,
    ) -> Result<AiFoodAnalysisResult, AiError> {
        self.food(
            json!({"prior_dishes": prior_dishes, "refinement_note": refinement_note}),
            image_opt,
        )
        .await
    }

    pub async fn analyze_food_text(
        &self,
        description: &str,
        recent_foods: &[String],
    ) -> Result<AiFoodAnalysisResult, AiError> {
        self.food(
            json!({"description": description, "recent_foods": recent_foods}),
            None,
        )
        .await
    }

    async fn food(
        &self,
        input: Value,
        image: Option<(&[u8], &str)>,
    ) -> Result<AiFoodAnalysisResult, AiError> {
        let text = input.to_string();
        let content = match image {
            Some((bytes, mime)) => {
                let url = format!("data:{mime};base64,{}", STANDARD.encode(bytes));
                json!([
                    {"type": "text", "text": text},
                    {"type": "image_url", "image_url": {"url": url}},
                ])
            }
            None => Value::String(text),
        };
        let output: FoodOutput = self
            .complete(
                "food_analysis",
                prompts::FOOD,
                content,
                prompts::food_schema(),
            )
            .await?;
        let mut result = AiFoodAnalysisResult {
            dishes: output.dishes,
            overall_note: output.overall_note,
            total_nutrition: Default::default(),
            model_used: self.config.model.clone(),
        };
        result.recompute_totals();
        Ok(result)
    }

    pub async fn estimate_exercise(
        &self,
        description: &str,
        weight_kg: f64,
    ) -> Result<AiExerciseEstimate, AiError> {
        let input = json!({"description": description, "weight_kg": weight_kg});
        let output: ExerciseOutput = self
            .complete(
                "exercise_estimate",
                prompts::EXERCISE,
                Value::String(input.to_string()),
                prompts::exercise_schema(),
            )
            .await?;
        if output.duration_min <= 0 || output.estimated_kcal < 0.0 || output.name.trim().is_empty()
        {
            return Err(AiError::InvalidOutput("无效的运动名称、时长或热量".into()));
        }
        Ok(AiExerciseEstimate {
            name: output.name,
            duration_min: output.duration_min,
            estimated_kcal: output.estimated_kcal,
            reasoning: output.reasoning,
            model_used: self.config.model.clone(),
        })
    }

    pub async fn test_connection(&self) -> Result<AiHealthCheck, AiError> {
        #[derive(Deserialize)]
        struct Probe {
            ok: bool,
        }

        let start = Instant::now();
        let probe: Probe = self
            .complete(
                "health_check",
                "只返回 JSON 对象 {\"ok\":true}。",
                json!("测试连接"),
                prompts::object(json!({"ok": {"type": "boolean"}})),
            )
            .await?;
        if !probe.ok {
            return Err(AiError::InvalidOutput("模型未确认连接".into()));
        }
        Ok(AiHealthCheck {
            ok: true,
            latency_ms: start.elapsed().as_millis() as u64,
            model: self.config.model.clone(),
            message: "AI 服务连接成功。".into(),
        })
    }

    async fn complete<T: DeserializeOwned>(
        &self,
        name: &str,
        prompt: &str,
        content: Value,
        schema: Value,
    ) -> Result<T, AiError> {
        let mut body = json!({
            "model": self.config.model,
            "messages": [
                {"role": "system", "content": prompt},
                {"role": "user", "content": content},
            ],
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": name, "strict": true, "schema": schema},
            },
        });

        let response = match self.request(&body).await {
            Err(AiError::UpstreamError {
                status: 400,
                detail,
            }) if unsupported_format(&detail) => {
                // JSON mode needs the structure in the prompt once the schema is removed.
                body["response_format"] = json!({"type": "json_object"});
                body["messages"][0]["content"] =
                    Value::String(format!("{prompt}\n请严格遵循此 JSON Schema：{schema}"));
                self.request(&body).await?
            }
            other => other?,
        };
        let content = response
            .pointer("/choices/0/message/content")
            .and_then(Value::as_str)
            .ok_or_else(|| AiError::InvalidOutput("缺少模型回复".into()))?;
        Ok(serde_json::from_str(content)?)
    }

    async fn request(&self, body: &Value) -> Result<Value, AiError> {
        const RETRY_DELAYS_MS: [u64; 2] = [300, 900];
        let mut attempt = 0;
        loop {
            match self.request_once(body).await {
                Ok(value) => return Ok(value),
                Err(err) if attempt < RETRY_DELAYS_MS.len() && is_retryable(&err) => {
                    tokio::time::sleep(Duration::from_millis(RETRY_DELAYS_MS[attempt])).await;
                    attempt += 1;
                }
                Err(err) => return Err(err),
            }
        }
    }

    async fn request_once(&self, body: &Value) -> Result<Value, AiError> {
        let base = self.config.base_url.trim().trim_end_matches('/');
        let key = self.config.api_key.trim();
        let response = self
            .http
            .post(format!("{base}/chat/completions"))
            .bearer_auth(key)
            .json(body)
            .send()
            .await?;
        let status = response.status();
        if status == StatusCode::UNAUTHORIZED {
            return Err(AiError::InvalidApiKey);
        }
        if status == StatusCode::PAYMENT_REQUIRED {
            return Err(AiError::QuotaExceeded);
        }
        let bytes = response.bytes().await?;
        if status.is_success() {
            return Ok(serde_json::from_slice(&bytes)?);
        }

        let detail = String::from_utf8_lossy(&bytes);
        if detail.contains("insufficient_quota") {
            return Err(AiError::QuotaExceeded);
        }
        if status == StatusCode::TOO_MANY_REQUESTS {
            return Err(AiError::RateLimited);
        }
        Err(AiError::UpstreamError {
            status: status.as_u16(),
            detail: detail
                .replace(key, "[redacted]")
                .chars()
                .take(1024)
                .collect(),
        })
    }
}

fn is_retryable(err: &AiError) -> bool {
    match err {
        AiError::HttpClient(msg) => !msg.contains("builder error"),
        AiError::UpstreamError { status, .. } => matches!(*status, 502..=504),
        _ => false,
    }
}

fn unsupported_format(detail: &str) -> bool {
    let detail = detail.to_ascii_lowercase();
    (detail.contains("json_schema") || detail.contains("response_format"))
        && [
            "unsupported",
            "not supported",
            "does not support",
            "only supports",
            "supported values",
            "not available",
            "not implemented",
            "unknown field",
            "unknown parameter",
            "unrecognized",
            "不支持",
        ]
        .iter()
        .any(|marker| detail.contains(marker))
}
