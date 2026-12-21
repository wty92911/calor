//! `calor` CLI: run the household server or take an online database backup.

use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::Arc;

use cal_server::{
    AppState, AuthRateLimiter, EnvAiDefaults, StaticFiles, router, seed_demo_if_empty,
};
use cal_store::Store;
use clap::builder::BoolishValueParser;
use clap::{Parser, Subcommand};
use tracing_subscriber::EnvFilter;

#[derive(Parser)]
#[command(name = "calor", version, about = "Calor 家庭减脂量化服务")]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Run the HTTP server.
    Serve {
        #[arg(long, env = "CALOR_LISTEN", default_value = "127.0.0.1:16840")]
        listen: SocketAddr,
        /// Defaults to `~/.local/share/calor`.
        #[arg(long, env = "CALOR_DATA_DIR")]
        data_dir: Option<PathBuf>,
        /// Serve the PWA from this directory instead of the embedded bundle.
        #[arg(long, env = "CALOR_STATIC_DIR")]
        static_dir: Option<PathBuf>,
        /// Always mark the session cookie `Secure`.
        #[arg(long, env = "CALOR_SECURE_COOKIE", value_parser = BoolishValueParser::new(), default_value_t = false, num_args = 0..=1, default_missing_value = "true")]
        secure_cookie: bool,
        /// Seed realistic 18-day household demo data if the database is empty.
        #[arg(long, default_value_t = false)]
        demo: bool,
    },
    /// Write a consistent snapshot of the database while the server may be running.
    Backup {
        /// Defaults to `~/.local/share/calor`.
        #[arg(long, env = "CALOR_DATA_DIR")]
        data_dir: Option<PathBuf>,
        #[arg(short, long)]
        output: PathBuf,
    },
}

fn main() -> ExitCode {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();
    let result = match Cli::parse().command {
        Command::Serve {
            listen,
            data_dir,
            static_dir,
            secure_cookie,
            demo,
        } => serve(listen, data_dir, static_dir, secure_cookie, demo),
        Command::Backup { data_dir, output } => backup(data_dir, &output),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("calor: {message}");
            ExitCode::FAILURE
        }
    }
}

fn resolve_data_dir(data_dir: Option<PathBuf>) -> Result<PathBuf, String> {
    if let Some(dir) = data_dir {
        return Ok(dir);
    }
    std::env::var_os("HOME")
        .map(|home| PathBuf::from(home).join(".local/share/calor"))
        .ok_or_else(|| "无法确定数据目录：未设置 HOME，请使用 --data-dir".to_string())
}

fn open_store(data_dir: Option<PathBuf>) -> Result<Store, String> {
    let dir = resolve_data_dir(data_dir)?;
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("无法创建数据目录 {}：{e}", dir.display()))?;
    Store::open(&dir).map_err(|e| format!("无法打开数据库 {}：{e}", dir.display()))
}

fn backup(data_dir: Option<PathBuf>, output: &Path) -> Result<(), String> {
    let store = open_store(data_dir)?;
    store
        .backup_to(output)
        .map_err(|e| format!("备份失败：{e}"))?;
    println!("备份完成：{}", output.display());
    Ok(())
}

fn serve(
    listen: SocketAddr,
    data_dir: Option<PathBuf>,
    static_dir: Option<PathBuf>,
    secure_cookie: bool,
    demo: bool,
) -> Result<(), String> {
    let store = open_store(data_dir)?;
    match store.delete_expired_sessions() {
        Ok(purged) if purged > 0 => tracing::info!(purged, "removed expired sessions"),
        Ok(_) => {}
        Err(err) => tracing::warn!("failed to purge expired sessions: {err}"),
    }
    let static_files = match static_dir {
        Some(dir) => StaticFiles::Dir(dir),
        None => StaticFiles::Embedded,
    };
    let state = AppState {
        store: Arc::new(store),
        secure_cookie,
        env_ai: Arc::new(EnvAiDefaults::from_env()),
        static_files: Arc::new(static_files),
        password_params: argon2::Params::default(),
        auth_limiter: Arc::new(AuthRateLimiter::new()),
    };
    let runtime = tokio::runtime::Runtime::new().map_err(|e| format!("无法启动运行时：{e}"))?;
    runtime.block_on(async move {
        if demo && seed_demo_if_empty(&state.store, state.password_params.clone()).await? {
            tracing::info!(
                "seeded 18-day household demo data (accounts: alex / lin, password: demo1234)"
            );
        }
        let listener = tokio::net::TcpListener::bind(listen)
            .await
            .map_err(|e| format!("无法监听 {listen}：{e}"))?;
        tracing::info!(%listen, "calor listening");
        axum::serve(listener, router(state))
            .with_graceful_shutdown(shutdown_signal())
            .await
            .map_err(|e| format!("服务异常退出：{e}"))
    })
}

/// Resolve on Ctrl-C or SIGTERM (launchd / systemd stop).
async fn shutdown_signal() {
    let ctrl_c = async {
        if let Err(err) = tokio::signal::ctrl_c().await {
            tracing::warn!("failed to listen for Ctrl-C: {err}");
            std::future::pending::<()>().await;
        }
    };
    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut signal) => {
                signal.recv().await;
            }
            Err(err) => {
                tracing::warn!("failed to listen for SIGTERM: {err}");
                std::future::pending::<()>().await;
            }
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! {
        () = ctrl_c => {},
        () = terminate => {},
    }
    tracing::info!("shutting down");
}
