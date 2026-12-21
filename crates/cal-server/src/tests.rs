//! End-to-end HTTP tests driving the full router through `tower::ServiceExt::oneshot`.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::http::{HeaderMap, Request, StatusCode, header};
use cal_store::Store;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tempfile::TempDir;
use tower::ServiceExt;

use crate::rate_limit::AuthRateLimiter;
use crate::state::{AppState, EnvAiDefaults, StaticFiles};

const JPEG_BYTES: &[u8] = &[
    0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, b'J', b'F', b'I', b'F', 0x00,
];
const DAY: &str = "2026-03-02";

struct TestApp {
    app: Router,
    store: Arc<Store>,
    dir: TempDir,
}

struct Resp {
    status: StatusCode,
    headers: HeaderMap,
    body: Vec<u8>,
}

impl Resp {
    fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap_or_else(|err| {
            panic!(
                "body is not JSON ({err}): {}",
                String::from_utf8_lossy(&self.body)
            )
        })
    }

    fn text(&self) -> String {
        String::from_utf8(self.body.clone()).unwrap()
    }

    fn header(&self, name: header::HeaderName) -> String {
        self.headers
            .get(name)
            .map(|v| v.to_str().unwrap().to_string())
            .unwrap_or_default()
    }

    fn set_cookie(&self) -> String {
        self.header(header::SET_COOKIE)
    }

    /// `calor_session=<token>` pair to send back as a `Cookie` header.
    fn session(&self) -> String {
        let raw = self.set_cookie();
        let pair = raw.split(';').next().unwrap().to_string();
        assert!(
            pair.starts_with("calor_session="),
            "no session cookie: {raw}"
        );
        pair
    }

    fn assert_error(&self, status: StatusCode, code: &str) {
        assert_eq!(
            self.status,
            status,
            "body: {}",
            String::from_utf8_lossy(&self.body)
        );
        let body = self.json();
        assert_eq!(body["code"], code, "body: {body}");
        assert!(
            body["message"].as_str().is_some_and(|m| !m.is_empty()),
            "missing message: {body}"
        );
    }
}

fn fast_password_params() -> argon2::Params {
    argon2::Params::new(8, 1, 1, None).unwrap()
}

fn build(env_ai: EnvAiDefaults, secure_cookie: bool, embedded: bool) -> TestApp {
    let dir = tempfile::tempdir().unwrap();
    let static_dir = dir.path().join("static");
    std::fs::create_dir_all(static_dir.join("assets")).unwrap();
    std::fs::write(
        static_dir.join("index.html"),
        "<!doctype html><title>Calor</title>",
    )
    .unwrap();
    std::fs::write(static_dir.join("assets/app-1a2b.js"), "console.log(1)").unwrap();
    std::fs::write(dir.path().join("secret.txt"), "top secret").unwrap();
    let store = Arc::new(Store::open_in_memory(&dir.path().join("photos")).unwrap());
    let state = AppState {
        store: Arc::clone(&store),
        secure_cookie,
        env_ai: Arc::new(env_ai),
        static_files: Arc::new(if embedded {
            StaticFiles::Embedded
        } else {
            StaticFiles::Dir(static_dir)
        }),
        password_params: fast_password_params(),
        auth_limiter: Arc::new(AuthRateLimiter::new()),
    };
    TestApp {
        app: crate::router(state),
        store,
        dir,
    }
}

fn test_app() -> TestApp {
    build(EnvAiDefaults::default(), false, false)
}

impl TestApp {
    async fn send(&self, req: Request<Body>) -> Resp {
        let res = self.app.clone().oneshot(req).await.unwrap();
        let status = res.status();
        let headers = res.headers().clone();
        let body = to_bytes(res.into_body(), usize::MAX)
            .await
            .unwrap()
            .to_vec();
        Resp {
            status,
            headers,
            body,
        }
    }

    async fn call(
        &self,
        method: &str,
        uri: &str,
        cookie: Option<&str>,
        body: Option<Value>,
    ) -> Resp {
        let mut req = Request::builder().method(method).uri(uri);
        if let Some(cookie) = cookie {
            req = req.header(header::COOKIE, cookie);
        }
        let body = match body {
            Some(value) => {
                req = req.header(header::CONTENT_TYPE, "application/json");
                Body::from(value.to_string())
            }
            None => Body::empty(),
        };
        self.send(req.body(body).unwrap()).await
    }

    async fn get(&self, uri: &str, cookie: &str) -> Resp {
        self.call("GET", uri, Some(cookie), None).await
    }

    async fn post(&self, uri: &str, cookie: &str, body: Value) -> Resp {
        self.call("POST", uri, Some(cookie), Some(body)).await
    }

    async fn ok_json(&self, method: &str, uri: &str, cookie: &str, body: Option<Value>) -> Value {
        let res = self.call(method, uri, Some(cookie), body).await;
        assert_eq!(res.status, StatusCode::OK, "{method} {uri}: {}", res.text());
        res.json()
    }

    /// First-run setup of the admin account; returns its cookie pair.
    async fn setup_admin(&self) -> String {
        let res = self
            .call(
                "POST",
                "/api/v1/auth/setup",
                None,
                Some(json!({
                    "username": "alice",
                    "display_name": "小A",
                    "password": "secret-a",
                    "device_label": "Mac"
                })),
            )
            .await;
        assert_eq!(res.status, StatusCode::OK, "{}", res.text());
        res.session()
    }

    async fn login(&self, username: &str, password: &str) -> Resp {
        self.call(
            "POST",
            "/api/v1/auth/login",
            None,
            Some(json!({ "username": username, "password": password })),
        )
        .await
    }

    /// Admin invites a partner who registers; returns the partner's cookie pair.
    async fn invite_partner(&self, admin: &str) -> String {
        let invite = self
            .ok_json("POST", "/api/v1/family/invites", admin, None)
            .await;
        let code = invite["code"].as_str().unwrap();
        assert_eq!(code.len(), 6);
        let res = self
            .call(
                "POST",
                "/api/v1/auth/register",
                None,
                Some(json!({
                    "invite_code": code,
                    "username": "bob",
                    "display_name": "小B",
                    "password": "secret-b"
                })),
            )
            .await;
        assert_eq!(res.status, StatusCode::OK, "{}", res.text());
        assert_eq!(res.json()["user"]["role"], "member");
        res.session()
    }

    async fn me(&self, cookie: &str) -> Value {
        self.ok_json("GET", "/api/v1/auth/status", cookie, None)
            .await["user"]
            .clone()
    }

    fn photo_dir(&self, user_id: &str) -> PathBuf {
        self.dir.path().join("photos").join(user_id)
    }
}

fn rice(grams: f64) -> Value {
    json!({
        "name": "米饭",
        "grams": grams,
        "kcal_per_100g": 116.0,
        "protein_per_100g": 2.6,
        "carbs_per_100g": 25.9,
        "fat_per_100g": 0.3
    })
}

fn multipart_photo(cookie: &str, bytes: &[u8]) -> Request<Body> {
    let boundary = "calorboundary";
    let mut body = Vec::new();
    body.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"hint\"\r\n\r\n食堂午饭\r\n\
             --{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"meal.jpg\"\r\n\
             Content-Type: image/jpeg\r\n\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    Request::builder()
        .method("POST")
        .uri("/api/v1/ai/analyze-photo")
        .header(header::COOKIE, cookie)
        .header(
            header::CONTENT_TYPE,
            format!("multipart/form-data; boundary={boundary}"),
        )
        .body(Body::from(body))
        .unwrap()
}

fn sha256_hex(raw: &str) -> String {
    hex::encode(Sha256::digest(raw.as_bytes()))
}

// ---------------------------------------------------------------------------
// Auth lifecycle
// ---------------------------------------------------------------------------

#[tokio::test]
async fn healthz_and_status_are_public() {
    let t = test_app();
    let health = t.call("GET", "/api/v1/healthz", None, None).await;
    assert_eq!(health.status, StatusCode::OK);
    assert_eq!(
        health.json(),
        json!({ "ok": true, "version": env!("CARGO_PKG_VERSION") })
    );

    let status = t
        .call("GET", "/api/v1/auth/status", None, None)
        .await
        .json();
    assert_eq!(
        status,
        json!({ "needs_setup": true, "authenticated": false, "user": null })
    );
}

#[tokio::test]
async fn setup_issues_hardened_cookie_and_closes_setup() {
    let t = test_app();
    let res = t
        .call(
            "POST",
            "/api/v1/auth/setup",
            None,
            Some(json!({ "username": "alice", "display_name": "小A", "password": "secret-a" })),
        )
        .await;
    assert_eq!(res.status, StatusCode::OK);
    let user = &res.json()["user"];
    assert_eq!(user["role"], "admin");
    assert_eq!(user["username"], "alice");
    assert!(user.get("password_hash").is_none());

    let cookie = res.set_cookie();
    for attr in ["HttpOnly", "SameSite=Lax", "Path=/", "Max-Age=2592000"] {
        assert!(cookie.contains(attr), "missing {attr}: {cookie}");
    }
    assert!(
        !cookie.contains("Secure"),
        "plain HTTP must not be Secure: {cookie}"
    );
    let session = res.session();
    let token = session.trim_start_matches("calor_session=");
    assert_eq!(token.len(), 64);
    assert!(token.chars().all(|c| c.is_ascii_hexdigit()));

    // Only the SHA-256 digest is stored: the raw token does not resolve as a hash.
    assert!(t.store.get_session_user(token).unwrap().is_none());
    assert!(
        t.store
            .get_session_user(&sha256_hex(token))
            .unwrap()
            .is_some()
    );

    let status = t
        .ok_json("GET", "/api/v1/auth/status", &session, None)
        .await;
    assert_eq!(status["needs_setup"], false);
    assert_eq!(status["authenticated"], true);
    assert_eq!(status["user"]["username"], "alice");

    let again = t
        .call(
            "POST",
            "/api/v1/auth/setup",
            None,
            Some(json!({ "username": "eve", "display_name": "E", "password": "secret-e" })),
        )
        .await;
    again.assert_error(StatusCode::CONFLICT, "already_initialized");
}

#[tokio::test]
async fn setup_rejects_short_password_and_bad_json() {
    let t = test_app();
    t.call(
        "POST",
        "/api/v1/auth/setup",
        None,
        Some(json!({ "username": "alice", "display_name": "小A", "password": "12345" })),
    )
    .await
    .assert_error(StatusCode::BAD_REQUEST, "invalid_input");

    let req = Request::builder()
        .method("POST")
        .uri("/api/v1/auth/setup")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from("{not json"))
        .unwrap();
    t.send(req)
        .await
        .assert_error(StatusCode::BAD_REQUEST, "invalid_request");
    assert_eq!(t.store.count_users().unwrap(), 0);
}

#[tokio::test]
async fn secure_flag_follows_forwarded_proto_and_config() {
    let t = test_app();
    t.setup_admin().await;
    let req = Request::builder()
        .method("POST")
        .uri("/api/v1/auth/login")
        .header("X-Forwarded-Proto", "HTTPS")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(
            json!({ "username": "alice", "password": "secret-a" }).to_string(),
        ))
        .unwrap();
    let res = t.send(req).await;
    assert_eq!(res.status, StatusCode::OK);
    assert!(
        res.set_cookie().contains("; Secure"),
        "{}",
        res.set_cookie()
    );

    let forced = build(EnvAiDefaults::default(), true, false);
    forced.setup_admin().await;
    let res = forced.login("alice", "secret-a").await;
    assert!(
        res.set_cookie().contains("; Secure"),
        "{}",
        res.set_cookie()
    );
}

#[tokio::test]
async fn login_rejects_wrong_credentials() {
    let t = test_app();
    t.setup_admin().await;
    t.login("alice", "wrong-pass")
        .await
        .assert_error(StatusCode::UNAUTHORIZED, "invalid_credentials");
    t.login("nobody", "secret-a")
        .await
        .assert_error(StatusCode::UNAUTHORIZED, "invalid_credentials");
    let ok = t.login("ALICE", "secret-a").await;
    assert_eq!(ok.status, StatusCode::OK, "{}", ok.text());
}

#[tokio::test]
async fn protected_routes_require_a_valid_session() {
    let t = test_app();
    t.setup_admin().await;
    let routes = [
        ("POST", "/api/v1/auth/logout"),
        ("GET", "/api/v1/auth/sessions"),
        ("DELETE", "/api/v1/auth/sessions/x"),
        ("GET", "/api/v1/family/members"),
        ("POST", "/api/v1/family/invites"),
        ("POST", "/api/v1/family/members"),
        ("GET", "/api/v1/family/today"),
        ("POST", "/api/v1/family/cheer"),
        ("PATCH", "/api/v1/me/privacy"),
        ("GET", "/api/v1/profile"),
        ("PUT", "/api/v1/profile"),
        ("GET", "/api/v1/dashboard/today"),
        ("GET", "/api/v1/trends"),
        ("GET", "/api/v1/meals"),
        ("POST", "/api/v1/meals"),
        ("PATCH", "/api/v1/meals/x"),
        ("DELETE", "/api/v1/meals/x"),
        ("GET", "/api/v1/foods"),
        ("POST", "/api/v1/foods"),
        ("PATCH", "/api/v1/foods/x"),
        ("DELETE", "/api/v1/foods/x"),
        ("GET", "/api/v1/templates"),
        ("POST", "/api/v1/templates"),
        ("PATCH", "/api/v1/templates/x"),
        ("DELETE", "/api/v1/templates/x"),
        ("POST", "/api/v1/templates/x/log"),
        ("POST", "/api/v1/ai/analyze-photo"),
        ("POST", "/api/v1/ai/refine-food"),
        ("POST", "/api/v1/ai/analyze-text"),
        ("POST", "/api/v1/ai/estimate-exercise"),
        ("GET", "/api/v1/photos/x.jpg"),
        ("GET", "/api/v1/weights"),
        ("POST", "/api/v1/weights"),
        ("DELETE", "/api/v1/weights/x"),
        ("GET", "/api/v1/exercises"),
        ("POST", "/api/v1/exercises"),
        ("GET", "/api/v1/exercises/presets"),
        ("DELETE", "/api/v1/exercises/x"),
        ("GET", "/api/v1/settings/ai"),
        ("PUT", "/api/v1/settings/ai"),
        ("POST", "/api/v1/settings/ai/test"),
        ("GET", "/api/v1/export"),
    ];
    let forged = format!("calor_session={}", "ab".repeat(32));
    for (method, uri) in routes {
        for cookie in [None, Some(forged.as_str())] {
            let res = t.call(method, uri, cookie, None).await;
            res.assert_error(StatusCode::UNAUTHORIZED, "unauthorized");
            assert_eq!(res.json()["message"], "请先登录", "{method} {uri}");
        }
    }
}

#[tokio::test]
async fn multi_device_sessions_can_be_listed_and_revoked() {
    let t = test_app();
    let mac = t.setup_admin().await;
    let phone = t.login("alice", "secret-a").await.session();

    let sessions = t
        .ok_json("GET", "/api/v1/auth/sessions", &phone, None)
        .await;
    let sessions = sessions.as_array().unwrap();
    assert_eq!(sessions.len(), 2);
    let current: Vec<_> = sessions
        .iter()
        .filter(|s| s["is_current"] == true)
        .collect();
    assert_eq!(current.len(), 1);
    let mac_session = sessions
        .iter()
        .find(|s| s["device_label"] == "Mac")
        .unwrap();
    assert_eq!(mac_session["is_current"], false);

    let revoke = t
        .call(
            "DELETE",
            &format!(
                "/api/v1/auth/sessions/{}",
                mac_session["id"].as_str().unwrap()
            ),
            Some(&phone),
            None,
        )
        .await;
    assert_eq!(revoke.status, StatusCode::NO_CONTENT);
    t.get("/api/v1/profile", &mac)
        .await
        .assert_error(StatusCode::UNAUTHORIZED, "unauthorized");

    let logout = t
        .call("POST", "/api/v1/auth/logout", Some(&phone), None)
        .await;
    assert_eq!(logout.status, StatusCode::NO_CONTENT);
    assert!(logout.set_cookie().contains("Max-Age=0"));
    t.get("/api/v1/profile", &phone)
        .await
        .assert_error(StatusCode::UNAUTHORIZED, "unauthorized");
}

#[tokio::test]
async fn invites_and_member_creation_are_admin_only() {
    let t = test_app();
    let admin = t.setup_admin().await;
    let partner = t.invite_partner(&admin).await;

    t.call("POST", "/api/v1/family/invites", Some(&partner), None)
        .await
        .assert_error(StatusCode::FORBIDDEN, "forbidden");
    t.post(
        "/api/v1/family/members",
        &partner,
        json!({ "username": "carol", "display_name": "C", "password": "secret-c" }),
    )
    .await
    .assert_error(StatusCode::FORBIDDEN, "forbidden");

    let created = t
        .ok_json(
            "POST",
            "/api/v1/family/members",
            &admin,
            Some(json!({ "username": "carol", "display_name": "小C", "password": "secret-c" })),
        )
        .await;
    assert_eq!(created["role"], "member");
    assert_eq!(created["share_daily_summary"], true);
    assert_eq!(created["share_weight_value"], false);
    assert_eq!(t.login("carol", "secret-c").await.status, StatusCode::OK);

    t.post(
        "/api/v1/family/members",
        &admin,
        json!({ "username": "Carol", "display_name": "重复", "password": "secret-c" }),
    )
    .await
    .assert_error(StatusCode::CONFLICT, "conflict");

    let members = t
        .ok_json("GET", "/api/v1/family/members", &partner, None)
        .await;
    let names: Vec<_> = members
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["username"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(names, ["alice", "bob", "carol"]);
}

#[tokio::test]
async fn invite_codes_are_single_use() {
    let t = test_app();
    let admin = t.setup_admin().await;
    let code = t
        .ok_json("POST", "/api/v1/family/invites", &admin, None)
        .await["code"]
        .as_str()
        .unwrap()
        .to_string();
    let register = |username: &'static str| {
        json!({
            "invite_code": code,
            "username": username,
            "display_name": username,
            "password": "secret-x"
        })
    };
    let first = t
        .call("POST", "/api/v1/auth/register", None, Some(register("bob")))
        .await;
    assert_eq!(first.status, StatusCode::OK);
    t.call("POST", "/api/v1/auth/register", None, Some(register("dan")))
        .await
        .assert_error(StatusCode::FORBIDDEN, "forbidden");
}

// ---------------------------------------------------------------------------
// Starter templates & food logging
// ---------------------------------------------------------------------------

#[tokio::test]
async fn new_accounts_get_starter_breakfasts_that_log_in_one_tap() {
    let t = test_app();
    let admin = t.setup_admin().await;
    let partner = t.invite_partner(&admin).await;

    for cookie in [&admin, &partner] {
        let templates = t.ok_json("GET", "/api/v1/templates", cookie, None).await;
        let mut names: Vec<_> = templates
            .as_array()
            .unwrap()
            .iter()
            .map(|tpl| tpl["name"].as_str().unwrap().to_string())
            .collect();
        names.sort();
        assert_eq!(names, ["固定早餐（含全麦面包）", "固定早餐（无面包）"]);
    }

    let templates = t.ok_json("GET", "/api/v1/templates", &admin, None).await;
    let with_bread = templates
        .as_array()
        .unwrap()
        .iter()
        .find(|tpl| tpl["name"] == "固定早餐（含全麦面包）")
        .unwrap();
    assert_eq!(
        with_bread["note"],
        "2个水煮蛋 + 200ml脱脂牛奶 + 1片全麦面包"
    );
    assert_eq!(with_bread["items"].as_array().unwrap().len(), 3);
    assert_eq!(with_bread["total_nutrition"]["kcal"], 298.1);
    let id = with_bread["id"].as_str().unwrap();

    let meal = t
        .ok_json(
            "POST",
            &format!("/api/v1/templates/{id}/log"),
            &admin,
            Some(json!({ "date": DAY, "meal_type": "breakfast" })),
        )
        .await;
    assert_eq!(meal["meal_type"], "breakfast");
    assert_eq!(meal["total_nutrition"]["kcal"], 298.1);
    assert_eq!(meal["note"], "固定早餐（含全麦面包）");

    let half = t
        .ok_json(
            "POST",
            &format!("/api/v1/templates/{id}/log"),
            &admin,
            Some(json!({ "date": DAY, "meal_type": "snack", "multiplier": 0.5, "note": "半份" })),
        )
        .await;
    assert_eq!(half["items"][0]["grams"], 50.0);
    assert_eq!(half["items"][1]["grams"], 100.0);
    assert_eq!(half["note"], "半份");

    let templates = t.ok_json("GET", "/api/v1/templates", &admin, None).await;
    assert_eq!(templates[0]["id"], id, "most used template sorts first");
    assert_eq!(templates[0]["use_count"], 2);

    // Another member cannot log someone else's template.
    t.post(
        &format!("/api/v1/templates/{id}/log"),
        &partner,
        json!({ "date": DAY, "meal_type": "breakfast" }),
    )
    .await
    .assert_error(StatusCode::NOT_FOUND, "not_found");
}

#[tokio::test]
async fn meal_crud_and_dashboard_totals() {
    let t = test_app();
    let cookie = t.setup_admin().await;
    let meal = t
        .ok_json(
            "POST",
            "/api/v1/meals",
            &cookie,
            Some(json!({ "date": DAY, "meal_type": "lunch", "note": "食堂", "items": [rice(200.0)] })),
        )
        .await;
    assert_eq!(meal["total_nutrition"]["kcal"], 232.0);
    let id = meal["id"].as_str().unwrap();

    let patched = t
        .ok_json(
            "PATCH",
            &format!("/api/v1/meals/{id}"),
            &cookie,
            Some(json!({ "meal_type": "dinner", "items": [rice(150.0)] })),
        )
        .await;
    assert_eq!(patched["meal_type"], "dinner");
    assert_eq!(patched["total_nutrition"]["kcal"], 174.0);

    t.ok_json(
        "POST",
        "/api/v1/exercises",
        &cookie,
        Some(json!({ "date": DAY, "name": "快走", "duration_min": 30, "kcal": 74.0, "source": "manual" })),
    )
    .await;
    t.ok_json(
        "POST",
        "/api/v1/weights",
        &cookie,
        Some(json!({ "date": DAY, "weight_kg": 70.5 })),
    )
    .await;

    let dash = t
        .ok_json(
            "GET",
            &format!("/api/v1/dashboard/today?date={DAY}"),
            &cookie,
            None,
        )
        .await;
    assert_eq!(dash["date"], DAY);
    assert_eq!(dash["target_kcal"], 1800);
    assert_eq!(dash["consumed"]["kcal"], 174.0);
    assert_eq!(dash["exercise_kcal"], 74.0);
    assert_eq!(dash["net_kcal"], 100.0);
    assert_eq!(dash["remaining_kcal"], 1700.0);
    assert_eq!(dash["today_weight"]["weight_kg"], 70.5);
    assert_eq!(dash["latest_weight_kg"], 70.5);
    assert_eq!(dash["streak_days"], 1);
    assert_eq!(dash["meals"].as_array().unwrap().len(), 1);
    assert_eq!(dash["exercises"].as_array().unwrap().len(), 1);
    assert_eq!(dash["plan"], Value::Null);
    assert_eq!(dash["ai_configured"], false);

    let listed = t
        .ok_json("GET", &format!("/api/v1/meals?date={DAY}"), &cookie, None)
        .await;
    assert_eq!(listed.as_array().unwrap().len(), 1);

    let deleted = t
        .call(
            "DELETE",
            &format!("/api/v1/meals/{id}"),
            Some(&cookie),
            None,
        )
        .await;
    assert_eq!(deleted.status, StatusCode::NO_CONTENT);
    assert!(deleted.body.is_empty());
    t.call(
        "DELETE",
        &format!("/api/v1/meals/{id}"),
        Some(&cookie),
        None,
    )
    .await
    .assert_error(StatusCode::NOT_FOUND, "not_found");

    t.get("/api/v1/dashboard/today?date=03/02/2026", &cookie)
        .await
        .assert_error(StatusCode::BAD_REQUEST, "invalid_input");
}

#[tokio::test]
async fn food_library_crud_and_search_scopes() {
    let t = test_app();
    let cookie = t.setup_admin().await;
    let food = t
        .ok_json(
            "POST",
            "/api/v1/foods",
            &cookie,
            Some(json!({
                "name": "食堂番茄炒蛋",
                "category": "家常菜",
                "default_grams": 150.0,
                "kcal_per_100g": 86.0,
                "protein_per_100g": 5.2,
                "carbs_per_100g": 4.1,
                "fat_per_100g": 5.5
            })),
        )
        .await;
    assert_eq!(food["source"], "manual");
    assert_eq!(food["is_favorite"], false);
    let id = food["id"].as_str().unwrap();

    let patched = t
        .ok_json(
            "PATCH",
            &format!("/api/v1/foods/{id}"),
            &cookie,
            Some(json!({ "is_favorite": true, "default_grams": 180.0 })),
        )
        .await;
    assert_eq!(patched["is_favorite"], true);
    assert_eq!(patched["default_grams"], 180.0);

    let all = t
        .ok_json(
            "GET",
            "/api/v1/foods?q=%E7%95%AA%E8%8C%84&scope=all",
            &cookie,
            None,
        )
        .await;
    assert_eq!(all["personal"].as_array().unwrap().len(), 1);
    assert!(!all["builtin"].as_array().unwrap().is_empty());

    let personal = t
        .ok_json("GET", "/api/v1/foods?scope=personal", &cookie, None)
        .await;
    assert_eq!(personal["personal"].as_array().unwrap().len(), 1);
    assert!(personal["builtin"].as_array().unwrap().is_empty());

    let builtin = t
        .ok_json("GET", "/api/v1/foods?q=mifan&scope=builtin", &cookie, None)
        .await;
    assert!(builtin["personal"].as_array().unwrap().is_empty());
    assert_eq!(builtin["builtin"][0]["name"], "米饭");

    t.get("/api/v1/foods?scope=everything", &cookie)
        .await
        .assert_error(StatusCode::BAD_REQUEST, "invalid_input");

    let meal = t
        .ok_json(
            "POST",
            "/api/v1/meals",
            &cookie,
            Some(json!({
                "date": DAY,
                "meal_type": "lunch",
                "items": [rice(100.0)],
                "source_food_ids": [id]
            })),
        )
        .await;
    assert_eq!(meal["items"].as_array().unwrap().len(), 1);
    let listed = t
        .ok_json("GET", "/api/v1/foods?scope=personal", &cookie, None)
        .await;
    assert_eq!(listed["personal"][0]["use_count"], 1);

    let deleted = t
        .call(
            "DELETE",
            &format!("/api/v1/foods/{id}"),
            Some(&cookie),
            None,
        )
        .await;
    assert_eq!(deleted.status, StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn template_crud() {
    let t = test_app();
    let cookie = t.setup_admin().await;
    let tpl = t
        .ok_json(
            "POST",
            "/api/v1/templates",
            &cookie,
            Some(json!({ "name": "食堂套餐A", "items": [rice(200.0)] })),
        )
        .await;
    let id = tpl["id"].as_str().unwrap();
    assert_eq!(tpl["use_count"], 0);

    let patched = t
        .ok_json(
            "PATCH",
            &format!("/api/v1/templates/{id}"),
            &cookie,
            Some(json!({ "name": "食堂套餐B", "note": "少饭" })),
        )
        .await;
    assert_eq!(patched["name"], "食堂套餐B");
    assert_eq!(patched["note"], "少饭");

    let deleted = t
        .call(
            "DELETE",
            &format!("/api/v1/templates/{id}"),
            Some(&cookie),
            None,
        )
        .await;
    assert_eq!(deleted.status, StatusCode::NO_CONTENT);
    let left = t.ok_json("GET", "/api/v1/templates", &cookie, None).await;
    assert_eq!(
        left.as_array().unwrap().len(),
        2,
        "only starter templates remain"
    );
}

// ---------------------------------------------------------------------------
// Weight, exercise, profile, trends
// ---------------------------------------------------------------------------

#[tokio::test]
async fn weights_upsert_by_day_and_delete() {
    let t = test_app();
    let cookie = t.setup_admin().await;
    let today = chrono::Local::now().date_naive().to_string();
    let first = t
        .ok_json(
            "POST",
            "/api/v1/weights",
            &cookie,
            Some(json!({ "date": today, "weight_kg": 71.0, "note": "晨起" })),
        )
        .await;
    let second = t
        .ok_json(
            "POST",
            "/api/v1/weights",
            &cookie,
            Some(json!({ "date": today, "weight_kg": 70.6, "body_fat_pct": 24.5 })),
        )
        .await;
    assert_eq!(first["id"], second["id"]);
    assert_eq!(second["weight_kg"], 70.6);

    let list = t
        .ok_json("GET", "/api/v1/weights?days=30", &cookie, None)
        .await;
    assert_eq!(list.as_array().unwrap().len(), 1);

    let id = second["id"].as_str().unwrap();
    let deleted = t
        .call(
            "DELETE",
            &format!("/api/v1/weights/{id}"),
            Some(&cookie),
            None,
        )
        .await;
    assert_eq!(deleted.status, StatusCode::NO_CONTENT);
    let list = t.ok_json("GET", "/api/v1/weights", &cookie, None).await;
    assert!(list.as_array().unwrap().is_empty());
}

#[tokio::test]
async fn exercises_use_met_formula_with_latest_weight() {
    let t = test_app();
    let cookie = t.setup_admin().await;

    let presets = t
        .ok_json("GET", "/api/v1/exercises/presets", &cookie, None)
        .await;
    let running = presets
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"] == "running")
        .unwrap();
    assert_eq!(running["met"], 8.3);

    // No weigh-in yet: falls back to 65 kg. 8.0 * 65 * 30 / 60 = 260.
    let fallback = t
        .ok_json(
            "POST",
            "/api/v1/exercises",
            &cookie,
            Some(json!({ "date": DAY, "name": "爬楼梯", "duration_min": 30, "met": 8.0, "source": "met_formula" })),
        )
        .await;
    assert_eq!(fallback["kcal"], 260.0);

    t.ok_json(
        "POST",
        "/api/v1/weights",
        &cookie,
        Some(json!({ "date": DAY, "weight_kg": 80.0 })),
    )
    .await;
    let weighted = t
        .ok_json(
            "POST",
            "/api/v1/exercises",
            &cookie,
            Some(json!({ "date": DAY, "name": "爬楼梯", "duration_min": 30, "met": 8.0, "source": "met_formula" })),
        )
        .await;
    assert_eq!(weighted["kcal"], 320.0);
    assert_eq!(weighted["source"], "met_formula");

    let manual = t
        .ok_json(
            "POST",
            "/api/v1/exercises",
            &cookie,
            Some(json!({ "date": DAY, "name": "手表记录", "duration_min": 45, "kcal": 410.0, "met": 9.0, "source": "watch_manual" })),
        )
        .await;
    assert_eq!(manual["kcal"], 410.0);

    t.post(
        "/api/v1/exercises",
        &cookie,
        json!({ "date": DAY, "name": "未知", "duration_min": 10, "source": "manual" }),
    )
    .await
    .assert_error(StatusCode::BAD_REQUEST, "invalid_input");

    let list = t
        .ok_json(
            "GET",
            &format!("/api/v1/exercises?date={DAY}"),
            &cookie,
            None,
        )
        .await;
    assert_eq!(list.as_array().unwrap().len(), 3);

    let id = manual["id"].as_str().unwrap();
    let deleted = t
        .call(
            "DELETE",
            &format!("/api/v1/exercises/{id}"),
            Some(&cookie),
            None,
        )
        .await;
    assert_eq!(deleted.status, StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn profile_drives_plan_and_dashboard_target() {
    let t = test_app();
    let cookie = t.setup_admin().await;
    let empty = t.ok_json("GET", "/api/v1/profile", &cookie, None).await;
    assert_eq!(empty, json!({ "profile": null, "plan": null }));

    let saved = t
        .ok_json(
            "PUT",
            "/api/v1/profile",
            &cookie,
            Some(json!({
                "sex": "female",
                "birth_year": 1994,
                "height_cm": 163.0,
                "activity_level": "light",
                "start_weight_kg": 68.0,
                "target_weight_kg": 58.0,
                "target_date": "2027-12-31",
                "custom_daily_kcal": 1500,
                "adaptive_enabled": true
            })),
        )
        .await;
    assert_eq!(saved["profile"]["sex"], "female");
    assert_eq!(saved["profile"]["custom_daily_kcal"], 1500);
    let plan = &saved["plan"];
    assert_eq!(plan["recommended_daily_kcal"], 1500);
    assert_eq!(plan["adaptive_status"]["state"], "collecting");

    let dash = t
        .ok_json("GET", "/api/v1/dashboard/today", &cookie, None)
        .await;
    assert_eq!(dash["target_kcal"], 1500);
    assert_eq!(dash["remaining_kcal"], 1500.0);
    assert_eq!(dash["plan"]["recommended_daily_kcal"], 1500);
}

#[tokio::test]
async fn trends_clamp_window_and_fill_every_day() {
    let t = test_app();
    let cookie = t.setup_admin().await;
    let today = chrono::Local::now().date_naive();
    let yesterday = today.pred_opt().unwrap().to_string();
    for (date, kg) in [(yesterday.clone(), 70.0), (today.to_string(), 69.6)] {
        t.ok_json(
            "POST",
            "/api/v1/weights",
            &cookie,
            Some(json!({ "date": date, "weight_kg": kg })),
        )
        .await;
    }
    t.ok_json(
        "POST",
        "/api/v1/meals",
        &cookie,
        Some(json!({ "date": yesterday, "meal_type": "lunch", "items": [rice(100.0)] })),
    )
    .await;

    let short = t
        .ok_json("GET", "/api/v1/trends?days=3", &cookie, None)
        .await;
    assert_eq!(short["days"], 7);
    let series = short["calorie_series"].as_array().unwrap();
    assert_eq!(series.len(), 7);
    assert_eq!(series[6]["date"], today.to_string());
    assert_eq!(series[5]["intake_kcal"], 116.0);
    assert_eq!(series[5]["net_kcal"], 116.0);
    assert_eq!(series[5]["target_kcal"], 1800);
    assert_eq!(short["weight_series"].as_array().unwrap().len(), 2);
    assert_eq!(short["weight_summary"]["latest_kg"], 69.6);
    assert_eq!(short["plan"], Value::Null);

    let long = t
        .ok_json("GET", "/api/v1/trends?days=5000", &cookie, None)
        .await;
    assert_eq!(long["days"], 365);
    assert_eq!(long["calorie_series"].as_array().unwrap().len(), 365);

    let default = t.ok_json("GET", "/api/v1/trends", &cookie, None).await;
    assert_eq!(default["days"], 30);
}

// ---------------------------------------------------------------------------
// Isolation & family privacy
// ---------------------------------------------------------------------------

#[tokio::test]
async fn members_cannot_touch_each_others_records() {
    let t = test_app();
    let admin = t.setup_admin().await;
    let partner = t.invite_partner(&admin).await;
    let admin_id = t.me(&admin).await["id"].as_str().unwrap().to_string();

    let meal = t
        .ok_json(
            "POST",
            "/api/v1/meals",
            &admin,
            Some(json!({ "date": DAY, "meal_type": "lunch", "items": [rice(100.0)] })),
        )
        .await;
    let meal_id = meal["id"].as_str().unwrap();
    let food = t
        .ok_json(
            "POST",
            "/api/v1/foods",
            &admin,
            Some(
                json!({ "name": "私房菜", "default_grams": 100.0, "kcal_per_100g": 100.0,
                         "protein_per_100g": 1.0, "carbs_per_100g": 1.0, "fat_per_100g": 1.0 }),
            ),
        )
        .await;
    let food_id = food["id"].as_str().unwrap();
    let weight = t
        .ok_json(
            "POST",
            "/api/v1/weights",
            &admin,
            Some(json!({ "date": DAY, "weight_kg": 60.0 })),
        )
        .await;
    let photo = t.store.save_photo(&admin_id, JPEG_BYTES, "jpg").unwrap();

    let listed = t
        .ok_json("GET", &format!("/api/v1/meals?date={DAY}"), &partner, None)
        .await;
    assert!(listed.as_array().unwrap().is_empty());
    let foods = t
        .ok_json("GET", "/api/v1/foods?scope=personal", &partner, None)
        .await;
    assert!(foods["personal"].as_array().unwrap().is_empty());

    t.call(
        "PATCH",
        &format!("/api/v1/meals/{meal_id}"),
        Some(&partner),
        Some(json!({ "note": "hijack" })),
    )
    .await
    .assert_error(StatusCode::NOT_FOUND, "not_found");
    for uri in [
        format!("/api/v1/meals/{meal_id}"),
        format!("/api/v1/foods/{food_id}"),
        format!("/api/v1/weights/{}", weight["id"].as_str().unwrap()),
    ] {
        t.call("DELETE", &uri, Some(&partner), None)
            .await
            .assert_error(StatusCode::NOT_FOUND, "not_found");
    }
    t.get(&format!("/api/v1/photos/{photo}"), &partner)
        .await
        .assert_error(StatusCode::NOT_FOUND, "not_found");

    // The owner's data is untouched.
    let mine = t
        .ok_json("GET", &format!("/api/v1/meals?date={DAY}"), &admin, None)
        .await;
    assert_eq!(mine.as_array().unwrap().len(), 1);
    let own_photo = t.get(&format!("/api/v1/photos/{photo}"), &admin).await;
    assert_eq!(own_photo.status, StatusCode::OK);
}

#[tokio::test]
async fn family_today_respects_privacy_switches() {
    let t = test_app();
    let admin = t.setup_admin().await;
    let partner = t.invite_partner(&admin).await;
    let partner_id = t.me(&partner).await["id"].as_str().unwrap().to_string();

    t.ok_json(
        "POST",
        "/api/v1/weights",
        &partner,
        Some(json!({ "date": DAY, "weight_kg": 82.4 })),
    )
    .await;
    t.ok_json(
        "POST",
        "/api/v1/meals",
        &partner,
        Some(json!({ "date": DAY, "meal_type": "lunch", "items": [rice(300.0)] })),
    )
    .await;
    t.ok_json(
        "POST",
        "/api/v1/weights",
        &admin,
        Some(json!({ "date": DAY, "weight_kg": 58.0 })),
    )
    .await;

    let uri = format!("/api/v1/family/today?date={DAY}");
    let view = t.ok_json("GET", &uri, &admin, None).await;
    assert_eq!(view["date"], DAY);
    let members = view["members"].as_array().unwrap();
    assert_eq!(members.len(), 2);
    let me = members.iter().find(|m| m["is_me"] == true).unwrap();
    assert_eq!(me["weight_kg"], 58.0, "own weight is always visible");
    let bob = members
        .iter()
        .find(|m| m["user_id"] == partner_id.as_str())
        .unwrap();
    assert_eq!(bob["display_name"], "小B");
    assert_eq!(bob["consumed_kcal"], 348.0);
    assert_eq!(bob["meal_count"], 1);
    assert_eq!(bob["target_kcal"], Value::Null);
    assert_eq!(bob["weight_logged"], true);
    assert_eq!(bob["weight_kg"], Value::Null, "weight hidden by default");
    assert_eq!(bob["weight_delta_7d"], Value::Null);
    assert_eq!(bob["streak_days"], 1);
    assert_eq!(bob["cheered_by_me"], false);
    assert_eq!(bob["cheers_received"], 0);

    let updated = t
        .ok_json(
            "PATCH",
            "/api/v1/me/privacy",
            &partner,
            Some(json!({ "share_weight_value": true, "display_name": "B 同学" })),
        )
        .await;
    assert_eq!(updated["user"]["share_weight_value"], true);
    let view = t.ok_json("GET", &uri, &admin, None).await;
    let bob = view["members"]
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["user_id"] == partner_id.as_str())
        .unwrap()
        .clone();
    assert_eq!(bob["weight_kg"], 82.4);
    assert_eq!(bob["display_name"], "B 同学");

    t.ok_json(
        "PATCH",
        "/api/v1/me/privacy",
        &partner,
        Some(json!({ "share_daily_summary": false })),
    )
    .await;
    let view = t.ok_json("GET", &uri, &admin, None).await;
    let members = view["members"].as_array().unwrap();
    assert_eq!(members.len(), 1);
    assert_eq!(members[0]["is_me"], true);

    // The partner still sees themselves.
    let own = t.ok_json("GET", &uri, &partner, None).await;
    assert_eq!(own["members"].as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn cheers_are_counted_per_day() {
    let t = test_app();
    let admin = t.setup_admin().await;
    let partner = t.invite_partner(&admin).await;
    let admin_id = t.me(&admin).await["id"].as_str().unwrap().to_string();
    let partner_id = t.me(&partner).await["id"].as_str().unwrap().to_string();

    let res = t
        .post(
            "/api/v1/family/cheer",
            &admin,
            json!({ "to_user_id": partner_id, "date": DAY, "message": "加油" }),
        )
        .await;
    assert_eq!(res.status, StatusCode::NO_CONTENT, "{}", res.text());
    // Re-sending the same day's cheer does not double count.
    let res = t
        .post(
            "/api/v1/family/cheer",
            &admin,
            json!({ "to_user_id": partner_id, "date": DAY }),
        )
        .await;
    assert_eq!(res.status, StatusCode::NO_CONTENT);

    t.post(
        "/api/v1/family/cheer",
        &admin,
        json!({ "to_user_id": admin_id, "date": DAY }),
    )
    .await
    .assert_error(StatusCode::BAD_REQUEST, "invalid_input");
    t.post(
        "/api/v1/family/cheer",
        &admin,
        json!({ "to_user_id": "ghost", "date": DAY }),
    )
    .await
    .assert_error(StatusCode::NOT_FOUND, "not_found");

    let uri = format!("/api/v1/family/today?date={DAY}");
    let admin_view = t.ok_json("GET", &uri, &admin, None).await;
    let bob = admin_view["members"]
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["user_id"] == partner_id.as_str())
        .unwrap()
        .clone();
    assert_eq!(bob["cheered_by_me"], true);
    assert_eq!(bob["cheers_received"], 1);

    let partner_view = t.ok_json("GET", &uri, &partner, None).await;
    let me = partner_view["members"]
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["is_me"] == true)
        .unwrap()
        .clone();
    assert_eq!(me["cheers_received"], 1);
}

// ---------------------------------------------------------------------------
// AI degradation & settings
// ---------------------------------------------------------------------------

#[tokio::test]
async fn ai_endpoints_degrade_to_503_without_a_key() {
    let t = test_app();
    let cookie = t.setup_admin().await;
    let user_id = t.me(&cookie).await["id"].as_str().unwrap().to_string();

    t.post(
        "/api/v1/ai/analyze-text",
        &cookie,
        json!({ "description": "一碗牛肉面" }),
    )
    .await
    .assert_error(StatusCode::SERVICE_UNAVAILABLE, "ai_unavailable");
    t.post(
        "/api/v1/ai/estimate-exercise",
        &cookie,
        json!({ "description": "跑步 5 公里" }),
    )
    .await
    .assert_error(StatusCode::SERVICE_UNAVAILABLE, "ai_unavailable");
    t.post(
        "/api/v1/ai/refine-food",
        &cookie,
        json!({ "prior_dishes": [], "refinement_note": "米饭只有半碗" }),
    )
    .await
    .assert_error(StatusCode::SERVICE_UNAVAILABLE, "ai_unavailable");
    t.send(multipart_photo(&cookie, JPEG_BYTES))
        .await
        .assert_error(StatusCode::SERVICE_UNAVAILABLE, "ai_unavailable");
    assert!(!t.photo_dir(&user_id).exists(), "no photo kept without AI");

    let test = t
        .ok_json("POST", "/api/v1/settings/ai/test", &cookie, None)
        .await;
    assert_eq!(test["ok"], false);
    assert!(test["message"].as_str().unwrap().contains("未配置"));

    let settings = t.ok_json("GET", "/api/v1/settings/ai", &cookie, None).await;
    assert_eq!(settings["source"], "none");
    assert_eq!(settings["has_api_key"], false);
    assert_eq!(settings["api_key_masked"], "");

    // Core logging keeps working.
    t.ok_json(
        "POST",
        "/api/v1/meals",
        &cookie,
        Some(json!({ "date": DAY, "meal_type": "lunch", "items": [rice(100.0)] })),
    )
    .await;
}

#[tokio::test]
async fn unreachable_ai_provider_degrades_and_cleans_up_photo() {
    let t = test_app();
    let cookie = t.setup_admin().await;
    let user_id = t.me(&cookie).await["id"].as_str().unwrap().to_string();
    t.ok_json(
        "PUT",
        "/api/v1/settings/ai",
        &cookie,
        Some(json!({ "base_url": "http://127.0.0.1:9/v1", "model": "test-model", "api_key": "sk-test-0123456789abcd" })),
    )
    .await;

    let dash = t
        .ok_json("GET", "/api/v1/dashboard/today", &cookie, None)
        .await;
    assert_eq!(dash["ai_configured"], true);

    let res = t
        .post(
            "/api/v1/ai/analyze-text",
            &cookie,
            json!({ "description": "一碗牛肉面" }),
        )
        .await;
    assert!(
        res.status == StatusCode::SERVICE_UNAVAILABLE || res.status == StatusCode::BAD_GATEWAY,
        "{} {}",
        res.status,
        res.text()
    );
    assert!(res.json()["code"].as_str().unwrap().starts_with("ai_"));

    let res = t.send(multipart_photo(&cookie, JPEG_BYTES)).await;
    assert!(res.status.is_server_error() && res.status != StatusCode::INTERNAL_SERVER_ERROR);
    assert!(res.json()["code"].as_str().unwrap().starts_with("ai_"));
    let leftover = std::fs::read_dir(t.photo_dir(&user_id))
        .map(|dir| dir.count())
        .unwrap_or(0);
    assert_eq!(leftover, 0, "photo removed after failed analysis");

    let test = t
        .ok_json("POST", "/api/v1/settings/ai/test", &cookie, None)
        .await;
    assert_eq!(test["ok"], false);
    assert_eq!(test["model"], "test-model");
}

#[tokio::test]
async fn analyze_photo_validates_upload_before_calling_ai() {
    let t = build(
        EnvAiDefaults {
            base_url: Some("http://127.0.0.1:9/v1".into()),
            api_key: Some("sk-env-0123456789abcdef".into()),
            model: None,
        },
        false,
        false,
    );
    let cookie = t.setup_admin().await;
    t.send(multipart_photo(&cookie, b"not an image"))
        .await
        .assert_error(StatusCode::BAD_REQUEST, "invalid_input");
}

#[tokio::test]
async fn ai_settings_prefer_db_over_env_and_never_leak_key() {
    let env_key = "sk-proj-envkey000000000000wxyz";
    let t = build(
        EnvAiDefaults {
            base_url: Some("https://env.example.com/v1".into()),
            api_key: Some(env_key.into()),
            model: Some("env-model".into()),
        },
        false,
        false,
    );
    let cookie = t.setup_admin().await;

    let env = t.ok_json("GET", "/api/v1/settings/ai", &cookie, None).await;
    assert_eq!(env["source"], "env");
    assert_eq!(env["base_url"], "https://env.example.com/v1");
    assert_eq!(env["model"], "env-model");
    assert_eq!(env["has_api_key"], true);
    assert_eq!(env["api_key_masked"], "sk-proj-...wxyz");

    let db_key = "sk-dbkey1111111111111abcd";
    let saved = t
        .call(
            "PUT",
            "/api/v1/settings/ai",
            Some(&cookie),
            Some(json!({ "base_url": "https://db.example.com/v1/", "model": "db-model", "api_key": db_key })),
        )
        .await;
    assert_eq!(saved.status, StatusCode::OK);
    assert!(
        !saved.text().contains(db_key),
        "full key must never be returned"
    );
    let saved = saved.json();
    assert_eq!(saved["source"], "db");
    assert_eq!(saved["base_url"], "https://db.example.com/v1");
    assert_eq!(saved["model"], "db-model");
    assert_eq!(saved["api_key_masked"], "sk-...abcd");

    // Blank key keeps the stored one.
    let kept = t
        .ok_json(
            "PUT",
            "/api/v1/settings/ai",
            &cookie,
            Some(json!({ "base_url": "https://db.example.com/v1", "model": "db-model-2", "api_key": "" })),
        )
        .await;
    assert_eq!(kept["source"], "db");
    assert_eq!(kept["model"], "db-model-2");
    assert_eq!(kept["api_key_masked"], "sk-...abcd");

    // Clearing the DB key falls back to the environment key, keeping DB base URL/model.
    let cleared = t
        .ok_json(
            "PUT",
            "/api/v1/settings/ai",
            &cookie,
            Some(json!({ "base_url": "https://db.example.com/v1", "model": "db-model-2", "clear_api_key": true })),
        )
        .await;
    assert_eq!(cleared["source"], "env");
    assert_eq!(cleared["model"], "db-model-2");
    assert_eq!(cleared["api_key_masked"], "sk-proj-...wxyz");

    t.call(
        "PUT",
        "/api/v1/settings/ai",
        Some(&cookie),
        Some(json!({ "base_url": "ftp://bad", "model": "m" })),
    )
    .await
    .assert_error(StatusCode::BAD_REQUEST, "invalid_input");
}

#[tokio::test]
async fn photos_are_served_privately() {
    let t = test_app();
    let cookie = t.setup_admin().await;
    let user_id = t.me(&cookie).await["id"].as_str().unwrap().to_string();
    let photo = t.store.save_photo(&user_id, JPEG_BYTES, "jpg").unwrap();

    let res = t.get(&format!("/api/v1/photos/{photo}"), &cookie).await;
    assert_eq!(res.status, StatusCode::OK);
    assert_eq!(res.header(header::CONTENT_TYPE), "image/jpeg");
    assert_eq!(res.header(header::CACHE_CONTROL), "private, max-age=86400");
    assert_eq!(res.body, JPEG_BYTES);

    t.get("/api/v1/photos/..%2Fsecret.txt", &cookie)
        .await
        .assert_error(StatusCode::NOT_FOUND, "not_found");
    t.get("/api/v1/photos/not-a-uuid.jpg", &cookie)
        .await
        .assert_error(StatusCode::NOT_FOUND, "not_found");
    t.call("GET", &format!("/api/v1/photos/{photo}"), None, None)
        .await
        .assert_error(StatusCode::UNAUTHORIZED, "unauthorized");
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

#[tokio::test]
async fn export_json_and_csv() {
    let t = test_app();
    let cookie = t.setup_admin().await;
    t.ok_json(
        "POST",
        "/api/v1/meals",
        &cookie,
        Some(json!({ "date": DAY, "meal_type": "lunch", "note": "=SUM(A1), \"引号\"", "items": [rice(100.0)] })),
    )
    .await;
    t.ok_json(
        "POST",
        "/api/v1/weights",
        &cookie,
        Some(json!({ "date": DAY, "weight_kg": 66.6 })),
    )
    .await;
    t.ok_json(
        "POST",
        "/api/v1/exercises",
        &cookie,
        Some(json!({ "date": DAY, "name": "跳绳", "duration_min": 15, "kcal": 150.0, "source": "manual" })),
    )
    .await;

    let json_res = t.get("/api/v1/export?format=json", &cookie).await;
    assert_eq!(json_res.status, StatusCode::OK);
    assert_eq!(
        json_res.header(header::CONTENT_DISPOSITION),
        "attachment; filename=\"calor-export.json\""
    );
    let bundle = json_res.json();
    assert_eq!(bundle["user"]["username"], "alice");
    assert_eq!(bundle["meals"].as_array().unwrap().len(), 1);
    assert_eq!(bundle["weights"].as_array().unwrap().len(), 1);
    assert_eq!(bundle["exercises"].as_array().unwrap().len(), 1);
    assert_eq!(bundle["templates"].as_array().unwrap().len(), 2);
    assert!(!json_res.text().contains("password"));

    let default = t.get("/api/v1/export", &cookie).await;
    assert_eq!(default.status, StatusCode::OK);
    assert!(
        default
            .header(header::CONTENT_TYPE)
            .starts_with("application/json")
    );

    let csv = t.get("/api/v1/export?format=csv", &cookie).await;
    assert_eq!(csv.status, StatusCode::OK);
    assert_eq!(csv.header(header::CONTENT_TYPE), "text/csv; charset=utf-8");
    assert_eq!(
        csv.header(header::CONTENT_DISPOSITION),
        "attachment; filename=\"calor-export.csv\""
    );
    let text = csv.text();
    assert!(text.starts_with('\u{feff}'));
    let lines: Vec<_> = text.trim_start_matches('\u{feff}').lines().collect();
    assert_eq!(lines.len(), 4);
    assert!(lines[0].starts_with("record_type,date,meal_type,name"));
    assert_eq!(
        lines[1],
        format!("meal,{DAY},lunch,米饭,100,116,2.6,25.9,0.3,,,,,\"'=SUM(A1), \"\"引号\"\"\"")
    );
    assert_eq!(lines[2], format!("weight,{DAY},,,,,,,,,66.6,,,"));
    assert_eq!(
        lines[3],
        format!("exercise,{DAY},,跳绳,,150,,,,15,,,manual,")
    );

    t.get("/api/v1/export?format=xml", &cookie)
        .await
        .assert_error(StatusCode::BAD_REQUEST, "invalid_input");
}

// ---------------------------------------------------------------------------
// Static PWA hosting
// ---------------------------------------------------------------------------

#[tokio::test]
async fn static_dir_serves_spa_with_cache_rules() {
    let t = test_app();
    let index = t.call("GET", "/", None, None).await;
    assert_eq!(index.status, StatusCode::OK);
    assert_eq!(index.header(header::CONTENT_TYPE), "text/html");
    assert_eq!(index.header(header::CACHE_CONTROL), "no-cache");
    assert!(index.text().contains("Calor"));

    let asset = t.call("GET", "/assets/app-1a2b.js", None, None).await;
    assert_eq!(asset.status, StatusCode::OK);
    assert!(asset.header(header::CONTENT_TYPE).contains("javascript"));
    assert_eq!(
        asset.header(header::CACHE_CONTROL),
        "public, max-age=31536000, immutable"
    );

    let deep_link = t.call("GET", "/trends/weight", None, None).await;
    assert_eq!(deep_link.status, StatusCode::OK);
    assert!(deep_link.text().contains("Calor"));

    t.call("GET", "/assets/missing-0000.js", None, None)
        .await
        .assert_error(StatusCode::NOT_FOUND, "not_found");

    let traversal = t.call("GET", "/../secret.txt", None, None).await;
    assert!(!traversal.text().contains("top secret"));

    for (method, uri) in [
        ("GET", "/api/v1/nope"),
        ("POST", "/api/v1/nope"),
        ("GET", "/api"),
    ] {
        t.call(method, uri, None, None)
            .await
            .assert_error(StatusCode::NOT_FOUND, "not_found");
    }
    t.call("DELETE", "/", None, None)
        .await
        .assert_error(StatusCode::METHOD_NOT_ALLOWED, "method_not_allowed");
    t.call("DELETE", "/api/v1/healthz", None, None)
        .await
        .assert_error(StatusCode::METHOD_NOT_ALLOWED, "method_not_allowed");
}

#[tokio::test]
async fn embedded_bundle_serves_index_when_built() {
    let t = build(EnvAiDefaults::default(), false, true);
    let built = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../web/dist/index.html")
        .exists();
    let index = t.call("GET", "/", None, None).await;
    let deep_link = t.call("GET", "/settings", None, None).await;
    if built {
        for res in [&index, &deep_link] {
            assert_eq!(res.status, StatusCode::OK);
            assert_eq!(res.header(header::CONTENT_TYPE), "text/html");
            assert!(res.text().to_ascii_lowercase().contains("<!doctype html"));
        }
    } else {
        index.assert_error(StatusCode::NOT_FOUND, "not_found");
    }
    t.call("GET", "/api/v1/unknown", None, None)
        .await
        .assert_error(StatusCode::NOT_FOUND, "not_found");
}

#[tokio::test]
async fn robots_txt_and_noindex_headers() {
    let t = build(EnvAiDefaults::default(), false, false);
    let robots = t.call("GET", "/robots.txt", None, None).await;
    assert_eq!(robots.status, StatusCode::OK);
    assert!(robots.text().contains("Disallow: /"));
    assert_eq!(
        robots.header(header::HeaderName::from_static("x-robots-tag")),
        "noindex, nofollow, noarchive"
    );

    let index = t.call("GET", "/", None, None).await;
    assert_eq!(index.status, StatusCode::OK);
    assert_eq!(
        index.header(header::HeaderName::from_static("x-robots-tag")),
        "noindex, nofollow, noarchive"
    );
}

#[tokio::test]
async fn login_rate_limiter_blocks_brute_force() {
    let t = build(EnvAiDefaults::default(), false, false);
    let _ = t
        .call(
            "POST",
            "/api/v1/auth/setup",
            None,
            Some(json!({
                "username": "alice",
                "display_name": "Alice",
                "password": "password123"
            })),
        )
        .await;

    for _ in 0..10 {
        t.call(
            "POST",
            "/api/v1/auth/login",
            None,
            Some(json!({
                "username": "alice",
                "password": "wrong-password"
            })),
        )
        .await
        .assert_error(StatusCode::UNAUTHORIZED, "invalid_credentials");
    }

    t.call(
        "POST",
        "/api/v1/auth/login",
        None,
        Some(json!({
            "username": "alice",
            "password": "password123"
        })),
    )
    .await
    .assert_error(StatusCode::TOO_MANY_REQUESTS, "too_many_requests");
}
