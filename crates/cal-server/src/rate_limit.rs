//! In-memory sliding-window brute-force limiter for public auth endpoints.

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use axum::http::HeaderMap;

const WINDOW: Duration = Duration::from_secs(15 * 60);
const MAX_FAILURES: usize = 10;
const MAX_TRACKED_KEYS: usize = 4096;

/// Tracks failed login / invite-redemption attempts per client IP and key.
#[derive(Debug, Default)]
pub struct AuthRateLimiter {
    buckets: Mutex<HashMap<String, VecDeque<Instant>>>,
}

impl AuthRateLimiter {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Return `true` when the key has reached the failure cap inside the sliding window.
    pub fn is_limited(&self, key: &str) -> bool {
        let now = Instant::now();
        let Ok(mut guard) = self.buckets.lock() else {
            return false;
        };
        let Some(entries) = guard.get_mut(key) else {
            return false;
        };
        prune(entries, now);
        entries.len() >= MAX_FAILURES
    }

    /// Record one failed authentication attempt.
    pub fn record_failure(&self, key: &str) {
        let now = Instant::now();
        let Ok(mut guard) = self.buckets.lock() else {
            return;
        };
        if guard.len() >= MAX_TRACKED_KEYS && !guard.contains_key(key) {
            guard.retain(|_, entries| {
                prune(entries, now);
                !entries.is_empty()
            });
        }
        let entries = guard.entry(key.to_string()).or_default();
        prune(entries, now);
        entries.push_back(now);
    }

    /// Clear failure history after a legitimate login.
    pub fn clear(&self, key: &str) {
        if let Ok(mut guard) = self.buckets.lock() {
            guard.remove(key);
        }
    }
}

fn prune(entries: &mut VecDeque<Instant>, now: Instant) {
    while let Some(&oldest) = entries.front() {
        if now.saturating_duration_since(oldest) >= WINDOW {
            entries.pop_front();
        } else {
            break;
        }
    }
}

/// Extract the best available client IP behind Cloudflare Tunnel or standard reverse proxies.
#[must_use]
pub fn client_ip_key(headers: &HeaderMap) -> String {
    if let Some(ip) = headers
        .get("cf-connecting-ip")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return ip.to_string();
    }
    if let Some(ip) = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|raw| raw.split(',').next())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return ip.to_string();
    }
    "local".to_string()
}
