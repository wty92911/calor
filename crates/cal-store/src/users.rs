//! Household accounts, multi-device sessions, and one-time invite codes.

use std::time::Duration;

use cal_core::{UserRole, UserSummary};
use chrono::{DateTime, TimeDelta, Utc};
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::codec::{
    clean_label, clean_name, decode_role, fmt_ts, new_id, now_ts, query_vec, role_str,
};
use crate::error::constraint_err;
use crate::types::{
    InviteCode, NewUser, PrivacyUpdate, SessionRecord, SessionUser, UserWithPassword,
};
use crate::{Store, StoreError};

const MAX_USERNAME_CHARS: usize = 32;
const INVITE_MAX_ATTEMPTS: usize = 8;

macro_rules! user_cols {
    () => {
        "u.id, u.username, u.display_name, u.role, u.share_daily_summary, \
         u.share_weight_value, u.created_at"
    };
}

macro_rules! session_cols {
    () => {
        "s.id, s.user_id, s.device_label, s.created_at, s.last_seen_at, s.expires_at"
    };
}

/// Decode a [`UserSummary`] from the 7 columns of `user_cols!()` starting at `o`.
fn map_user_at(row: &Row<'_>, o: usize) -> rusqlite::Result<UserSummary> {
    Ok(UserSummary {
        id: row.get(o)?,
        username: row.get(o + 1)?,
        display_name: row.get(o + 2)?,
        role: decode_role(o + 3, &row.get::<_, String>(o + 3)?)?,
        share_daily_summary: row.get(o + 4)?,
        share_weight_value: row.get(o + 5)?,
        created_at: row.get(o + 6)?,
    })
}

fn map_user(row: &Row<'_>) -> rusqlite::Result<UserSummary> {
    map_user_at(row, 0)
}

fn map_session(row: &Row<'_>) -> rusqlite::Result<SessionRecord> {
    Ok(SessionRecord {
        id: row.get(0)?,
        user_id: row.get(1)?,
        device_label: row.get(2)?,
        created_at: row.get(3)?,
        last_seen_at: row.get(4)?,
        expires_at: row.get(5)?,
    })
}

fn clean_username(raw: &str) -> Result<String, StoreError> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len == 0
        || len > MAX_USERNAME_CHARS
        || trimmed.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(StoreError::invalid(format!(
            "用户名需为 1–{MAX_USERNAME_CHARS} 个字符且不含空白"
        )));
    }
    Ok(trimmed.to_string())
}

/// Session tokens are stored only as lowercase hex SHA-256 digests.
fn normalize_token_hash(raw: &str) -> Result<String, StoreError> {
    let hash = raw.trim().to_ascii_lowercase();
    if hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(hash)
    } else {
        Err(StoreError::invalid(
            "会话令牌哈希应为 64 位十六进制 SHA-256",
        ))
    }
}

/// `now + ttl` for a strictly positive TTL.
fn expiry_after(now: DateTime<Utc>, ttl: Duration, field: &str) -> Result<String, StoreError> {
    TimeDelta::from_std(ttl)
        .ok()
        .filter(|d| *d > TimeDelta::zero())
        .and_then(|d| now.checked_add_signed(d))
        .map(fmt_ts)
        .ok_or_else(|| StoreError::invalid(format!("{field}无效")))
}

fn random_invite_code() -> String {
    let n = uuid::Uuid::new_v4().as_u128() % 1_000_000;
    format!("{n:06}")
}

fn insert_user(
    conn: &Connection,
    new_user: &NewUser,
    role: UserRole,
) -> Result<UserSummary, StoreError> {
    let username = clean_username(&new_user.username)?;
    let display_name = clean_name(&new_user.display_name, "昵称")?;
    if new_user.password_hash.trim().is_empty() {
        return Err(StoreError::invalid("密码哈希不能为空"));
    }
    let id = new_id();
    let now = now_ts();
    conn.execute(
        "INSERT INTO users (id, username, display_name, password_hash, role,
                            share_daily_summary, share_weight_value, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 1, 0, ?6, ?6)",
        params![
            id,
            username,
            display_name,
            new_user.password_hash,
            role_str(role),
            now
        ],
    )
    .map_err(|e| constraint_err(e, "用户名已被占用", "用户"))?;
    Ok(UserSummary {
        id,
        username,
        display_name,
        role,
        share_daily_summary: true,
        share_weight_value: false,
        created_at: now,
    })
}

pub(crate) fn find_user(
    conn: &Connection,
    user_id: &str,
) -> Result<Option<UserSummary>, StoreError> {
    Ok(conn
        .query_row(
            concat!("SELECT ", user_cols!(), " FROM users u WHERE u.id = ?1"),
            params![user_id],
            map_user,
        )
        .optional()?)
}

impl Store {
    /// Number of household accounts (0 means first-run setup mode).
    pub fn count_users(&self) -> Result<i64, StoreError> {
        Ok(self
            .conn()
            .query_row("SELECT COUNT(*) FROM users", [], |row| row.get(0))?)
    }

    /// Create an account. Usernames are unique case-insensitively.
    pub fn create_user(&self, new_user: &NewUser) -> Result<UserSummary, StoreError> {
        insert_user(&self.conn(), new_user, new_user.role)
    }

    /// Look up an account with its password hash for login verification.
    pub fn get_user_with_password_by_username(
        &self,
        username: &str,
    ) -> Result<Option<UserWithPassword>, StoreError> {
        Ok(self
            .conn()
            .query_row(
                concat!(
                    "SELECT ",
                    user_cols!(),
                    ", u.password_hash FROM users u WHERE u.username = ?1"
                ),
                params![username.trim()],
                |row| {
                    Ok(UserWithPassword {
                        user: map_user(row)?,
                        password_hash: row.get(7)?,
                    })
                },
            )
            .optional()?)
    }

    pub fn get_user_by_id(&self, user_id: &str) -> Result<Option<UserSummary>, StoreError> {
        find_user(&self.conn(), user_id)
    }

    /// All household members, oldest first.
    pub fn list_users(&self) -> Result<Vec<UserSummary>, StoreError> {
        query_vec(
            &self.conn(),
            concat!(
                "SELECT ",
                user_cols!(),
                " FROM users u ORDER BY u.created_at, u.username"
            ),
            [],
            map_user,
        )
    }

    /// Update display name and family-sharing switches; `None` fields stay unchanged.
    pub fn update_user_privacy(
        &self,
        user_id: &str,
        update: &PrivacyUpdate,
    ) -> Result<UserSummary, StoreError> {
        let display_name = update
            .display_name
            .as_deref()
            .map(|n| clean_name(n, "昵称"))
            .transpose()?;
        let conn = self.conn();
        let changed = conn.execute(
            "UPDATE users SET
                display_name        = COALESCE(?2, display_name),
                share_daily_summary = COALESCE(?3, share_daily_summary),
                share_weight_value  = COALESCE(?4, share_weight_value),
                updated_at          = ?5
             WHERE id = ?1",
            params![
                user_id,
                display_name,
                update.share_daily_summary,
                update.share_weight_value,
                now_ts()
            ],
        )?;
        if changed == 0 {
            return Err(StoreError::NotFound("用户"));
        }
        find_user(&conn, user_id)?.ok_or(StoreError::NotFound("用户"))
    }

    /// Register a device session. Only the SHA-256 hex digest of the token is stored.
    pub fn create_session(
        &self,
        user_id: &str,
        token_hash: &str,
        device_label: Option<&str>,
        ttl: Duration,
    ) -> Result<SessionRecord, StoreError> {
        let token_hash = normalize_token_hash(token_hash)?;
        let device_label = clean_label(device_label, "设备名称")?;
        let now = Utc::now();
        let expires_at = expiry_after(now, ttl, "会话有效期")?;
        let session = SessionRecord {
            id: new_id(),
            user_id: user_id.to_string(),
            device_label,
            created_at: fmt_ts(now),
            last_seen_at: fmt_ts(now),
            expires_at,
        };
        self.conn()
            .execute(
                "INSERT INTO sessions (id, user_id, token_hash, device_label,
                                       created_at, last_seen_at, expires_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)",
                params![
                    session.id,
                    session.user_id,
                    token_hash,
                    session.device_label,
                    session.created_at,
                    session.expires_at
                ],
            )
            .map_err(|e| constraint_err(e, "会话令牌已存在", "用户"))?;
        Ok(session)
    }

    /// Resolve a token hash to its user. Expired sessions are deleted and yield `None`;
    /// valid ones get `last_seen_at` refreshed. Malformed hashes simply yield `None`.
    pub fn get_session_user(&self, token_hash: &str) -> Result<Option<SessionUser>, StoreError> {
        let Ok(token_hash) = normalize_token_hash(token_hash) else {
            return Ok(None);
        };
        let conn = self.conn();
        let found = conn
            .query_row(
                concat!(
                    "SELECT ",
                    session_cols!(),
                    ", ",
                    user_cols!(),
                    " FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?1"
                ),
                params![token_hash],
                |row| Ok((map_session(row)?, map_user_at(row, 6)?)),
            )
            .optional()?;
        let Some((mut session, user)) = found else {
            return Ok(None);
        };
        let now = now_ts();
        if session.expires_at <= now {
            conn.execute("DELETE FROM sessions WHERE id = ?1", params![session.id])?;
            return Ok(None);
        }
        conn.execute(
            "UPDATE sessions SET last_seen_at = ?1 WHERE id = ?2",
            params![now, session.id],
        )?;
        session.last_seen_at = now;
        Ok(Some(SessionUser { session, user }))
    }

    /// Unexpired sessions of one user, most recently used first.
    pub fn list_user_sessions(&self, user_id: &str) -> Result<Vec<SessionRecord>, StoreError> {
        query_vec(
            &self.conn(),
            concat!(
                "SELECT ",
                session_cols!(),
                " FROM sessions s WHERE s.user_id = ?1 AND s.expires_at > ?2
                  ORDER BY s.last_seen_at DESC"
            ),
            params![user_id, now_ts()],
            map_session,
        )
    }

    /// Revoke the session with this token hash (logout). Returns whether one existed.
    pub fn delete_session_by_hash(&self, token_hash: &str) -> Result<bool, StoreError> {
        let Ok(token_hash) = normalize_token_hash(token_hash) else {
            return Ok(false);
        };
        let removed = self.conn().execute(
            "DELETE FROM sessions WHERE token_hash = ?1",
            params![token_hash],
        )?;
        Ok(removed > 0)
    }

    /// Revoke one of `user_id`'s own device sessions.
    pub fn delete_session_by_id(&self, user_id: &str, session_id: &str) -> Result<(), StoreError> {
        let removed = self.conn().execute(
            "DELETE FROM sessions WHERE id = ?1 AND user_id = ?2",
            params![session_id, user_id],
        )?;
        if removed == 0 {
            return Err(StoreError::NotFound("会话"));
        }
        Ok(())
    }

    /// Purge every expired session; returns how many were removed.
    pub fn delete_expired_sessions(&self) -> Result<usize, StoreError> {
        Ok(self.conn().execute(
            "DELETE FROM sessions WHERE expires_at <= ?1",
            params![now_ts()],
        )?)
    }

    /// Issue a one-time 6-digit invite code (admin only). Expired unused codes are purged first.
    pub fn create_invite_code(
        &self,
        created_by: &str,
        ttl: Duration,
    ) -> Result<InviteCode, StoreError> {
        let now = Utc::now();
        let created_at = fmt_ts(now);
        let expires_at = expiry_after(now, ttl, "邀请码有效期")?;
        let conn = self.conn();
        match find_user(&conn, created_by)? {
            None => return Err(StoreError::NotFound("用户")),
            Some(u) if u.role != UserRole::Admin => {
                return Err(StoreError::forbidden("只有管理员可以生成邀请码"));
            }
            Some(_) => {}
        }
        conn.execute(
            "DELETE FROM invite_codes WHERE used_at IS NULL AND expires_at <= ?1",
            params![created_at],
        )?;
        for _ in 0..INVITE_MAX_ATTEMPTS {
            let code = random_invite_code();
            let inserted = conn.execute(
                "INSERT INTO invite_codes (code, created_by, created_at, expires_at)
                 VALUES (?1, ?2, ?3, ?4)",
                params![code, created_by, created_at, expires_at],
            );
            match inserted.map_err(|e| constraint_err(e, "邀请码重复", "用户")) {
                Ok(_) => {
                    return Ok(InviteCode {
                        code,
                        created_by: created_by.to_string(),
                        created_at,
                        expires_at,
                    });
                }
                Err(StoreError::Conflict(_)) => {}
                Err(other) => return Err(other),
            }
        }
        Err(StoreError::Conflict("邀请码生成冲突，请重试".to_string()))
    }

    /// Atomically redeem an invite code and create the new member account.
    /// Invite registrations can only create `member` accounts.
    pub fn consume_invite_code(
        &self,
        code: &str,
        new_user: &NewUser,
    ) -> Result<UserSummary, StoreError> {
        if new_user.role != UserRole::Member {
            return Err(StoreError::forbidden("邀请码只能注册普通成员"));
        }
        let code = code.trim();
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let state: Option<(Option<String>, String)> = tx
            .query_row(
                "SELECT used_at, expires_at FROM invite_codes WHERE code = ?1",
                params![code],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let now = now_ts();
        match state {
            Some((None, expires_at)) if expires_at > now => {}
            Some((Some(_), _)) => return Err(StoreError::forbidden("邀请码已被使用")),
            _ => return Err(StoreError::forbidden("邀请码无效或已过期")),
        }
        let user = insert_user(&tx, new_user, UserRole::Member)?;
        tx.execute(
            "UPDATE invite_codes SET used_by = ?1, used_at = ?2 WHERE code = ?3",
            params![user.id, now, code],
        )?;
        tx.commit()?;
        Ok(user)
    }
}
