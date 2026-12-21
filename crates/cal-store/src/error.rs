use rusqlite::ffi::{
    SQLITE_CONSTRAINT_FOREIGNKEY, SQLITE_CONSTRAINT_PRIMARYKEY, SQLITE_CONSTRAINT_UNIQUE,
};
use thiserror::Error;

/// Errors returned by every `cal-store` operation.
#[derive(Debug, Error)]
pub enum StoreError {
    /// The record does not exist or is not owned by the requesting user.
    #[error("记录不存在：{0}")]
    NotFound(&'static str),
    /// A uniqueness rule was violated (e.g. duplicate username).
    #[error("数据冲突：{0}")]
    Conflict(String),
    /// Caller-supplied data failed validation.
    #[error("参数无效：{0}")]
    InvalidInput(String),
    /// The operation is not permitted in the current state (e.g. expired invite code).
    #[error("操作不被允许：{0}")]
    Forbidden(String),
    #[error("数据库错误：{0}")]
    Db(#[from] rusqlite::Error),
    #[error("文件读写错误：{0}")]
    Io(#[from] std::io::Error),
    #[error("序列化错误：{0}")]
    Serialization(#[from] serde_json::Error),
}

impl StoreError {
    pub(crate) fn invalid(msg: impl Into<String>) -> Self {
        Self::InvalidInput(msg.into())
    }

    pub(crate) fn forbidden(msg: impl Into<String>) -> Self {
        Self::Forbidden(msg.into())
    }
}

/// Map SQLite constraint failures on a write to domain errors:
/// UNIQUE / PRIMARY KEY → `Conflict(conflict)`, FOREIGN KEY → `NotFound(missing_ref)`.
pub(crate) fn constraint_err(
    err: rusqlite::Error,
    conflict: &str,
    missing_ref: &'static str,
) -> StoreError {
    if let rusqlite::Error::SqliteFailure(e, _) = &err {
        match e.extended_code {
            SQLITE_CONSTRAINT_UNIQUE | SQLITE_CONSTRAINT_PRIMARYKEY => {
                return StoreError::Conflict(conflict.to_string());
            }
            SQLITE_CONSTRAINT_FOREIGNKEY => return StoreError::NotFound(missing_ref),
            _ => {}
        }
    }
    StoreError::Db(err)
}
