//! Household-shared AI provider settings and per-user AI calibration feedback.

use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::codec::{
    check_range, clean_label, clean_name, clean_text, new_id, now_ts, per_100g_kcal, query_vec,
};
use crate::error::constraint_err;
use crate::types::{AiCalibration, AiSettingsRecord, NewCalibration};
use crate::{Store, StoreError};

const MAX_URL_CHARS: usize = 500;
const MAX_KEY_CHARS: usize = 500;

macro_rules! ai_cols {
    () => {
        "base_url, model, api_key, updated_at"
    };
}

macro_rules! calibration_cols {
    () => {
        "id, user_id, dish_name, ai_grams, final_grams, ai_kcal_per_100g, final_kcal_per_100g, \
         model_used, note, created_at"
    };
}

fn map_ai(row: &Row<'_>) -> rusqlite::Result<AiSettingsRecord> {
    Ok(AiSettingsRecord {
        base_url: row.get(0)?,
        model: row.get(1)?,
        api_key: row.get(2)?,
        updated_at: row.get(3)?,
    })
}

fn map_calibration(row: &Row<'_>) -> rusqlite::Result<AiCalibration> {
    Ok(AiCalibration {
        id: row.get(0)?,
        user_id: row.get(1)?,
        dish_name: row.get(2)?,
        ai_grams: row.get(3)?,
        final_grams: row.get(4)?,
        ai_kcal_per_100g: row.get(5)?,
        final_kcal_per_100g: row.get(6)?,
        model_used: row.get(7)?,
        note: row.get(8)?,
        created_at: row.get(9)?,
    })
}

/// `http(s)://host...` without trailing slashes or whitespace.
fn clean_base_url(raw: &str) -> Result<String, StoreError> {
    let url = raw.trim().trim_end_matches('/');
    let has_host = ["https://", "http://"].iter().any(|scheme| {
        url.strip_prefix(scheme)
            .is_some_and(|rest| !rest.is_empty())
    });
    if !has_host || url.chars().count() > MAX_URL_CHARS || url.chars().any(char::is_whitespace) {
        return Err(StoreError::invalid(
            "接口地址需为 http:// 或 https:// 开头的有效 URL",
        ));
    }
    Ok(url.to_string())
}

/// Blank keys mean "not provided"; otherwise the key must be a single token.
fn clean_api_key(raw: Option<&str>) -> Result<Option<String>, StoreError> {
    let Some(key) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    if key.chars().count() > MAX_KEY_CHARS
        || key.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(StoreError::invalid("API Key 格式无效"));
    }
    Ok(Some(key.to_string()))
}

pub(crate) fn calibrations_for_user(
    conn: &Connection,
    user_id: &str,
) -> Result<Vec<AiCalibration>, StoreError> {
    query_vec(
        conn,
        concat!(
            "SELECT ",
            calibration_cols!(),
            " FROM ai_calibrations WHERE user_id = ?1 ORDER BY created_at"
        ),
        params![user_id],
        map_calibration,
    )
}

impl Store {
    /// The household AI settings, or `None` when never configured in the database.
    pub fn get_ai_settings(&self) -> Result<Option<AiSettingsRecord>, StoreError> {
        Ok(self
            .conn()
            .query_row(
                concat!("SELECT ", ai_cols!(), " FROM ai_settings WHERE id = 1"),
                [],
                map_ai,
            )
            .optional()?)
    }

    /// Save the household AI settings. A blank or missing `api_key` keeps the stored key
    /// unless `clear_api_key` is set; a non-blank key always replaces it.
    pub fn upsert_ai_settings(
        &self,
        base_url: &str,
        model: &str,
        api_key: Option<&str>,
        clear_api_key: bool,
    ) -> Result<AiSettingsRecord, StoreError> {
        let base_url = clean_base_url(base_url)?;
        let model = clean_name(model, "模型名称")?;
        let api_key = clean_api_key(api_key)?;
        let replace_key = api_key.is_some() || clear_api_key;
        Ok(self.conn().query_row(
            concat!(
                "INSERT INTO ai_settings (id, ",
                ai_cols!(),
                ") VALUES (1, ?1, ?2, ?3, ?4)
                 ON CONFLICT(id) DO UPDATE SET
                     base_url = excluded.base_url,
                     model = excluded.model,
                     api_key = CASE WHEN ?5 THEN excluded.api_key ELSE ai_settings.api_key END,
                     updated_at = excluded.updated_at
                 RETURNING ",
                ai_cols!()
            ),
            params![base_url, model, api_key, now_ts(), replace_key],
            map_ai,
        )?)
    }

    /// Store a user's correction of an AI dish estimate.
    pub fn record_calibration(
        &self,
        user_id: &str,
        calibration: &NewCalibration,
    ) -> Result<AiCalibration, StoreError> {
        let record = AiCalibration {
            id: new_id(),
            user_id: user_id.to_string(),
            dish_name: clean_name(&calibration.dish_name, "菜品名称")?,
            ai_grams: check_range(calibration.ai_grams, 0.0, 10_000.0, "AI 估算克数")?,
            final_grams: check_range(calibration.final_grams, 0.0, 10_000.0, "确认克数")?,
            ai_kcal_per_100g: per_100g_kcal(calibration.ai_kcal_per_100g)?,
            final_kcal_per_100g: per_100g_kcal(calibration.final_kcal_per_100g)?,
            model_used: clean_label(calibration.model_used.as_deref(), "模型名称")?,
            note: clean_text(calibration.note.as_deref(), "备注")?,
            created_at: now_ts(),
        };
        self.conn()
            .execute(
                concat!(
                    "INSERT INTO ai_calibrations (",
                    calibration_cols!(),
                    ") VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)"
                ),
                params![
                    record.id,
                    record.user_id,
                    record.dish_name,
                    record.ai_grams,
                    record.final_grams,
                    record.ai_kcal_per_100g,
                    record.final_kcal_per_100g,
                    record.model_used,
                    record.note,
                    record.created_at
                ],
            )
            .map_err(|e| constraint_err(e, "校准记录已存在", "用户"))?;
        Ok(record)
    }
}
