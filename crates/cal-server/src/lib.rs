//! Calor HTTP server: session-authenticated `/api/v1` plus the embedded PWA.

#![forbid(unsafe_code)]

mod assets;
mod auth;
pub mod demo;
mod error;
pub mod rate_limit;
mod routes;
mod state;

pub use demo::seed_demo_if_empty;
pub use rate_limit::AuthRateLimiter;
pub use routes::router;
pub use state::{AppState, EnvAiDefaults, StaticFiles};

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests;
