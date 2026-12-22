use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
    mpsc,
};

use axum::{
    Json, Router,
    http::{HeaderMap, StatusCode},
    routing::post,
};
use serde_json::{Value, json};
use tokio::net::TcpListener;

use super::*;

type Reply = (StatusCode, Value);

struct Mock {
    config: AiConfig,
    requests: mpsc::Receiver<(HeaderMap, Value)>,
}

impl Mock {
    async fn start(replies: Vec<Reply>) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let (tx, requests) = mpsc::channel();
        let replies = Arc::new(replies);
        let index = Arc::new(AtomicUsize::new(0));
        let app = Router::new().route(
            "/v1/chat/completions",
            post(move |headers: HeaderMap, Json(body): Json<Value>| {
                let _ = tx.send((headers, body));
                let reply = replies.get(index.fetch_add(1, Ordering::SeqCst)).cloned();
                async move {
                    let (status, response) = match reply {
                        Some(reply) => reply,
                        None => std::future::pending().await,
                    };
                    (status, Json(response))
                }
            }),
        );
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        Self {
            config: AiConfig {
                base_url: format!("http://{addr}/v1/"),
                api_key: "sk-test-local-only".into(),
                model: "custom-vision".into(),
                timeout_secs: 2,
            },
            requests,
        }
    }

    fn client(&self) -> AiClient {
        AiClient::new(self.config.clone()).unwrap()
    }

    fn body(&self) -> Value {
        let (headers, body) = self.requests.try_recv().unwrap();
        assert_eq!(headers["authorization"], "Bearer sk-test-local-only");
        assert_eq!(body["model"], self.config.model);
        body
    }

    fn assert_done(&self) {
        assert!(self.requests.try_recv().is_err());
    }
}

fn completion(output: Value) -> Reply {
    (
        StatusCode::OK,
        json!({"choices":[{"message":{"content":output.to_string()}}]}),
    )
}

fn meal() -> Value {
    json!({
        "dishes": [
            {"name":"米饭","estimated_grams":150,"kcal_per_100g":116,
             "protein_per_100g":2.6,"carbs_per_100g":25.9,"fat_per_100g":0.3,
             "confidence":"high","notes":null,
             "nutrition":{"kcal":999,"protein_g":999,"carbs_g":999,"fat_g":999}},
            {"name":"炒青菜","estimated_grams":80,"kcal_per_100g":80,
             "protein_per_100g":2,"carbs_per_100g":4,"fat_per_100g":6,
             "confidence":"medium","notes":"用油偏多"}
        ],
        "overall_note":"食堂午餐",
        "total_nutrition":{"kcal":999},
        "model_used":"ignored"
    })
}

fn assert_strict_object(schema: &Value) {
    assert_eq!(schema["type"], "object");
    assert_eq!(schema["additionalProperties"], false);
    let required = schema["required"].as_array().unwrap();
    let properties = schema["properties"].as_object().unwrap();
    assert_eq!(required.len(), properties.len());
    for key in properties.keys() {
        assert!(required.contains(&json!(key)));
    }
}

#[test]
fn defaults_and_key_masking() {
    let config = AiConfig::default();
    assert_eq!(config.base_url, "https://api.openai.com/v1");
    assert_eq!(config.model, "gpt-6.1-terra");
    assert_eq!(config.timeout_secs, 45);
    assert!(!config.is_configured());
    let configured = AiConfig {
        api_key: "sk-proj-abcdef12344a9f".into(),
        ..config
    };
    let client = AiClient::new(configured.clone()).unwrap();
    assert!(!format!("{client:?}").contains(&configured.api_key));
    assert_eq!(AiConfig::mask_api_key("  "), "");
    assert_eq!(mask_api_key("short"), "****");
    assert_eq!(mask_api_key("sk-proj-abcdef12344a9f "), "sk-proj-...4a9f");
    assert_eq!(
        mask_api_key("这是一个测试用的长密钥甲乙丙丁"),
        "...甲乙丙丁"
    );
}

#[tokio::test]
async fn unconfigured_client_never_contacts_upstream() {
    let mut mock = Mock::start(vec![]).await;
    mock.config.api_key = "   ".into();
    assert!(!mock.config.is_configured());
    assert!(matches!(
        AiClient::new(mock.config.clone()),
        Err(AiError::NotConfigured)
    ));
    assert_eq!(AiError::NotConfigured.error_code(), "ai_unavailable");
    mock.assert_done();
}

#[tokio::test]
async fn photo_includes_image_hint_history_and_recomputes_nutrition() {
    let mock = Mock::start(vec![completion(meal())]).await;
    let result = mock
        .client()
        .analyze_food_photo(b"abc", "image/jpeg", Some("小碗菜"), &["炒青菜".into()])
        .await
        .unwrap();
    assert_eq!(result.model_used, mock.config.model);
    assert_eq!(result.overall_note, "食堂午餐");
    assert_eq!(result.dishes[0].nutrition.kcal, 174.0);
    assert_eq!(result.total_nutrition.kcal, 238.0);
    assert_eq!(result.total_nutrition.protein_g, 5.5);
    assert_eq!(result.dishes[1].notes.as_deref(), Some("用油偏多"));

    let body = mock.body();
    let format = &body["response_format"];
    assert_eq!(format["type"], "json_schema");
    assert_eq!(format["json_schema"]["strict"], true);
    let schema = &format["json_schema"]["schema"];
    assert_strict_object(schema);
    let dish = &schema["properties"]["dishes"]["items"];
    assert_strict_object(dish);
    assert_eq!(dish["required"].as_array().unwrap().len(), 8);
    assert!(dish["properties"].get("nutrition").is_none());
    let content = &body["messages"][1]["content"];
    assert_eq!(
        content[1],
        json!({"type":"image_url","image_url":{"url":"data:image/jpeg;base64,YWJj"}})
    );
    let text = content[0]["text"].as_str().unwrap();
    assert!(text.contains("小碗菜") && text.contains("炒青菜"));
    mock.assert_done();
}

#[tokio::test]
async fn text_sends_description_and_history_without_image() {
    let mock = Mock::start(vec![completion(meal())]).await;
    let result = mock
        .client()
        .analyze_food_text("一碗米饭配青菜", &["清炒菜心".into()])
        .await
        .unwrap();
    assert_eq!(result.total_nutrition.kcal, 238.0);
    let body = mock.body();
    let input: Value =
        serde_json::from_str(body["messages"][1]["content"].as_str().unwrap()).unwrap();
    assert_eq!(
        input,
        json!({"description":"一碗米饭配青菜","recent_foods":["清炒菜心"]})
    );
}

#[tokio::test]
async fn refine_sends_prior_dishes_and_correction_with_or_without_photo() {
    let prior: Vec<cal_core::AnalyzedDish> =
        serde_json::from_value(meal()["dishes"].clone()).unwrap();
    let mut revised = meal();
    revised["dishes"][0]["estimated_grams"] = json!(75);
    let mock = Mock::start(vec![completion(revised.clone()), completion(revised)]).await;
    let client = mock.client();
    for image in [None, Some((b"abc".as_slice(), "image/png"))] {
        let result = client
            .refine_food_analysis(image, &prior, "米饭只吃了半碗")
            .await
            .unwrap();
        assert_eq!(result.total_nutrition.kcal, 151.0);
        let body = mock.body();
        let content = &body["messages"][1]["content"];
        let text = if image.is_some() {
            assert_eq!(content[1]["image_url"]["url"], "data:image/png;base64,YWJj");
            &content[0]["text"]
        } else {
            content
        };
        let input: Value = serde_json::from_str(text.as_str().unwrap()).unwrap();
        assert_eq!(input["prior_dishes"], json!(prior));
        assert_eq!(input["refinement_note"], "米饭只吃了半碗");
    }
}

#[tokio::test]
async fn exercise_sends_weight_and_uses_configured_model() {
    let output = json!({"name":"快走","duration_min":30,"estimated_kcal":135.5,"reasoning":"按中等强度估算"});
    let mock = Mock::start(vec![completion(output)]).await;
    let estimate = mock
        .client()
        .estimate_exercise("快走半小时", 65.5)
        .await
        .unwrap();
    assert_eq!(estimate.model_used, mock.config.model);
    assert_eq!(estimate.name, "快走");
    assert_eq!(estimate.duration_min, 30);
    assert_eq!(estimate.estimated_kcal, 135.5);
    let body = mock.body();
    assert_strict_object(&body["response_format"]["json_schema"]["schema"]);
    let input: Value =
        serde_json::from_str(body["messages"][1]["content"].as_str().unwrap()).unwrap();
    assert_eq!(input, json!({"description":"快走半小时","weight_kg":65.5}));
}

#[tokio::test]
async fn health_check_round_trips() {
    let mock = Mock::start(vec![completion(json!({"ok":true}))]).await;
    let check = mock.client().test_connection().await.unwrap();
    let wire = serde_json::to_value(check).unwrap();
    assert!(wire["latency_ms"].is_u64());
    let decoded: AiHealthCheck = serde_json::from_value(wire).unwrap();
    assert!(decoded.ok);
    assert_eq!(decoded.model, mock.config.model);
    assert!(!decoded.message.is_empty());
    assert_eq!(
        mock.body()["response_format"]["json_schema"]["strict"],
        true
    );
}

#[tokio::test]
async fn unsupported_schema_retries_with_json_mode_and_preserves_image() {
    let mock = Mock::start(vec![
        (
            StatusCode::BAD_REQUEST,
            json!({"error":{"message":"json_schema is not supported"}}),
        ),
        completion(meal()),
    ])
    .await;
    let result = mock
        .client()
        .analyze_food_photo(b"abc", "image/jpeg", None, &[])
        .await
        .unwrap();
    assert_eq!(result.total_nutrition.kcal, 238.0);
    let first = mock.body();
    let second = mock.body();
    assert_eq!(first["response_format"]["type"], "json_schema");
    assert_eq!(second["response_format"], json!({"type":"json_object"}));
    assert_eq!(first["messages"][1], second["messages"][1]);
    assert!(
        second["messages"][0]["content"]
            .as_str()
            .unwrap()
            .contains("estimated_grams")
    );
    mock.assert_done();
}

#[tokio::test]
async fn json_mode_still_requires_valid_exercise_data() {
    let mock = Mock::start(vec![
        (StatusCode::BAD_REQUEST, json!({"error":{"message":"Invalid value 'json_schema'. Supported values: 'json_object', 'text'."}})),
        completion(json!({"name":"步行","duration_min":-5,"estimated_kcal":30,"reasoning":"步行"})),
    ]).await;
    let err = mock
        .client()
        .estimate_exercise("步行", 70.0)
        .await
        .unwrap_err();
    assert!(matches!(err, AiError::InvalidOutput(_)));
    mock.body();
    assert_eq!(mock.body()["response_format"]["type"], "json_object");
    mock.assert_done();
}

#[tokio::test]
async fn unsupported_response_format_retries_only_once() {
    let error = (
        StatusCode::BAD_REQUEST,
        json!({"error":{"param":"response_format","code":"unsupported_parameter"}}),
    );
    let mock = Mock::start(vec![error.clone(), error, completion(meal())]).await;
    let err = mock
        .client()
        .analyze_food_text("早餐", &[])
        .await
        .unwrap_err();
    assert!(matches!(err, AiError::UpstreamError { status: 400, .. }));
    mock.body();
    assert_eq!(mock.body()["response_format"]["type"], "json_object");
    mock.assert_done();
}

#[tokio::test]
async fn classifies_provider_errors_without_retrying_or_leaking_secrets() {
    for (status, message, expected) in [
        (401, "invalid_api_key", "ai_invalid_key"),
        (402, "payment required", "ai_quota_exceeded"),
        (429, "insufficient_quota", "ai_quota_exceeded"),
        (429, "rate_limit_exceeded", "ai_rate_limited"),
        (
            400,
            "invalid schema for response_format",
            "ai_upstream_error",
        ),
        (500, "json_schema not supported", "ai_upstream_error"),
    ] {
        let error = json!({"error":{"code":message,"message":"sk-test-local-only"}});
        let mock = Mock::start(vec![(StatusCode::from_u16(status).unwrap(), error)]).await;
        let err = mock.client().test_connection().await.unwrap_err();
        assert_eq!(err.error_code(), expected);
        assert!(!err.user_message().contains(&mock.config.api_key));
        assert!(!format!("{err:?}").contains(&mock.config.api_key));
        mock.body();
        mock.assert_done();
    }
}

#[tokio::test]
async fn malformed_or_incomplete_output_is_rejected() {
    let mock = Mock::start(vec![
        (StatusCode::OK, json!({"choices":[]})),
        (
            StatusCode::OK,
            json!({"choices":[{"message":{"content":"非 JSON"}}]}),
        ),
        completion(json!({"dishes":[{"name":"米饭"}],"overall_note":"午餐"})),
    ])
    .await;
    let client = mock.client();
    for _ in 0..3 {
        let err = client.analyze_food_text("午餐", &[]).await.unwrap_err();
        assert_eq!(err.error_code(), "ai_invalid_output");
        mock.body();
    }
    mock.assert_done();
}

#[tokio::test]
async fn stalled_request_times_out() {
    let mut mock = Mock::start(vec![]).await;
    mock.config.timeout_secs = 1;
    let err = mock.client().test_connection().await.unwrap_err();
    assert_eq!(err.error_code(), "ai_timeout");
    mock.body();
    mock.assert_done();
}

#[tokio::test]
async fn invalid_url_is_a_network_error() {
    let config = AiConfig {
        base_url: "invalid url".into(),
        api_key: "sk-test-local-only".into(),
        ..Default::default()
    };
    let err = AiClient::new(config)
        .unwrap()
        .test_connection()
        .await
        .unwrap_err();
    assert_eq!(err.error_code(), "ai_network_error");
}

#[tokio::test]
async fn retries_transient_503_and_succeeds() {
    let mock = Mock::start(vec![
        (
            StatusCode::SERVICE_UNAVAILABLE,
            json!({"error": {"message": "temporary upstream hiccup"}}),
        ),
        completion(json!({
            "dishes": [{
                "name": "清炒时蔬",
                "estimated_grams": 150,
                "kcal_per_100g": 65,
                "protein_per_100g": 2,
                "carbs_per_100g": 4,
                "fat_per_100g": 4.6,
                "confidence": "high",
                "notes": null
            }],
            "overall_note": "清爽晚餐"
        })),
    ])
    .await;

    let result = mock
        .client()
        .analyze_food_text("清炒时蔬", &[])
        .await
        .unwrap();
    assert_eq!(result.dishes.len(), 1);
    assert_eq!(result.dishes[0].name, "清炒时蔬");
    mock.body();
    mock.body();
    mock.assert_done();
}
