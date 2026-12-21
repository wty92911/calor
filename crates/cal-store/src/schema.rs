//! Versioned, idempotent schema migrations tracked in `schema_migrations`.

use rusqlite::{Connection, OptionalExtension, params};

use crate::StoreError;
use crate::codec::now_ts;

/// Ordered list of `(version, sql)` migrations. Never edit an applied entry; append a new one.
const MIGRATIONS: &[(i64, &str)] = &[(1, V1_INITIAL)];

const V1_INITIAL: &str = r"
CREATE TABLE users (
    id                  TEXT PRIMARY KEY,
    username            TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name        TEXT NOT NULL,
    password_hash       TEXT NOT NULL,
    role                TEXT NOT NULL CHECK (role IN ('admin', 'member')),
    share_daily_summary INTEGER NOT NULL DEFAULT 1,
    share_weight_value  INTEGER NOT NULL DEFAULT 0,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
);

CREATE TABLE sessions (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash   TEXT NOT NULL UNIQUE,
    device_label TEXT,
    created_at   TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    expires_at   TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE invite_codes (
    code       TEXT PRIMARY KEY,
    created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
    used_at    TEXT
);

CREATE TABLE user_profiles (
    user_id           TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    sex               TEXT NOT NULL CHECK (sex IN ('male', 'female')),
    birth_year        INTEGER NOT NULL,
    height_cm         REAL NOT NULL,
    activity_level    TEXT NOT NULL CHECK (activity_level IN ('sedentary', 'light', 'moderate', 'active')),
    start_weight_kg   REAL NOT NULL,
    target_weight_kg  REAL NOT NULL,
    target_date       TEXT NOT NULL,
    custom_daily_kcal INTEGER,
    adaptive_enabled  INTEGER NOT NULL DEFAULT 1,
    updated_at        TEXT NOT NULL
);

CREATE TABLE weight_logs (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date         TEXT NOT NULL,
    weight_kg    REAL NOT NULL,
    body_fat_pct REAL,
    note         TEXT,
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL,
    UNIQUE (user_id, date)
);

CREATE TABLE food_items (
    id               TEXT PRIMARY KEY,
    user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name             TEXT NOT NULL,
    category         TEXT NOT NULL,
    unit_label       TEXT NOT NULL,
    default_grams    REAL NOT NULL,
    kcal_per_100g    REAL NOT NULL,
    protein_per_100g REAL NOT NULL,
    carbs_per_100g   REAL NOT NULL,
    fat_per_100g     REAL NOT NULL,
    is_favorite      INTEGER NOT NULL DEFAULT 0,
    use_count        INTEGER NOT NULL DEFAULT 0,
    photo_path       TEXT,
    source           TEXT NOT NULL CHECK (source IN ('builtin', 'manual', 'ai_saved')),
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL
);
CREATE INDEX idx_food_items_user ON food_items(user_id);

CREATE TABLE meal_templates (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    note            TEXT,
    items_json      TEXT NOT NULL,
    total_kcal      REAL NOT NULL,
    total_protein_g REAL NOT NULL,
    total_carbs_g   REAL NOT NULL,
    total_fat_g     REAL NOT NULL,
    use_count       INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);
CREATE INDEX idx_meal_templates_user ON meal_templates(user_id);

CREATE TABLE meal_logs (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date            TEXT NOT NULL,
    meal_type       TEXT NOT NULL CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')),
    note            TEXT,
    photo_path      TEXT,
    ai_prompt       TEXT,
    items_json      TEXT NOT NULL,
    total_kcal      REAL NOT NULL,
    total_protein_g REAL NOT NULL,
    total_carbs_g   REAL NOT NULL,
    total_fat_g     REAL NOT NULL,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);
CREATE INDEX idx_meal_logs_user_date ON meal_logs(user_id, date);

CREATE TABLE exercise_logs (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date         TEXT NOT NULL,
    name         TEXT NOT NULL,
    duration_min INTEGER NOT NULL,
    kcal         REAL NOT NULL,
    source       TEXT NOT NULL CHECK (source IN ('manual', 'watch_manual', 'met_formula', 'ai_estimate')),
    note         TEXT,
    created_at   TEXT NOT NULL
);
CREATE INDEX idx_exercise_logs_user_date ON exercise_logs(user_id, date);

CREATE TABLE family_cheers (
    id           TEXT PRIMARY KEY,
    from_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date         TEXT NOT NULL,
    message      TEXT,
    created_at   TEXT NOT NULL,
    UNIQUE (from_user_id, to_user_id, date)
);
CREATE INDEX idx_family_cheers_date ON family_cheers(date);

CREATE TABLE ai_settings (
    id         INTEGER PRIMARY KEY CHECK (id = 1),
    base_url   TEXT NOT NULL,
    model      TEXT NOT NULL,
    api_key    TEXT,
    updated_at TEXT NOT NULL
);

CREATE TABLE ai_calibrations (
    id                  TEXT PRIMARY KEY,
    user_id             TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    dish_name           TEXT NOT NULL,
    ai_grams            REAL NOT NULL,
    final_grams         REAL NOT NULL,
    ai_kcal_per_100g    REAL NOT NULL,
    final_kcal_per_100g REAL NOT NULL,
    model_used          TEXT,
    note                TEXT,
    created_at          TEXT NOT NULL
);
CREATE INDEX idx_ai_calibrations_user ON ai_calibrations(user_id, created_at);
";

/// Latest schema version known to this binary.
pub const SCHEMA_VERSION: i64 = MIGRATIONS[MIGRATIONS.len() - 1].0;

/// Apply every pending migration, each in its own transaction. Safe to run on every start.
pub(crate) fn migrate(conn: &mut Connection) -> Result<(), StoreError> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version    INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL
        );",
    )?;
    for (version, sql) in MIGRATIONS {
        let tx = conn.transaction()?;
        let applied: Option<i64> = tx
            .query_row(
                "SELECT version FROM schema_migrations WHERE version = ?1",
                params![version],
                |row| row.get(0),
            )
            .optional()?;
        if applied.is_none() {
            tx.execute_batch(sql)?;
            tx.execute(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                params![version, now_ts()],
            )?;
        }
        tx.commit()?;
    }
    Ok(())
}

/// Highest applied migration version (0 when none).
pub(crate) fn current_version(conn: &Connection) -> Result<i64, StoreError> {
    let version: Option<i64> =
        conn.query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
            row.get(0)
        })?;
    Ok(version.unwrap_or(0))
}
