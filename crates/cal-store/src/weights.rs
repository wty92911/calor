//! Daily weigh-ins, one per user per day.

use cal_core::WeightLog;
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::codec::{check_date, check_range, clean_text, new_id, now_ts, query_vec, window_start};
use crate::error::constraint_err;
use crate::{Store, StoreError};

macro_rules! weight_cols {
    () => {
        "id, user_id, date, weight_kg, body_fat_pct, note, created_at"
    };
}

fn map_weight(row: &Row<'_>) -> rusqlite::Result<WeightLog> {
    Ok(WeightLog {
        id: row.get(0)?,
        user_id: row.get(1)?,
        date: row.get(2)?,
        weight_kg: row.get(3)?,
        body_fat_pct: row.get(4)?,
        note: row.get(5)?,
        created_at: row.get(6)?,
    })
}

/// Weigh-ins on or after `since` (all when `None`), oldest first.
pub(crate) fn weights_since(
    conn: &Connection,
    user_id: &str,
    since: Option<&str>,
) -> Result<Vec<WeightLog>, StoreError> {
    query_vec(
        conn,
        concat!(
            "SELECT ",
            weight_cols!(),
            " FROM weight_logs WHERE user_id = ?1 AND (?2 IS NULL OR date >= ?2) ORDER BY date"
        ),
        params![user_id, since],
        map_weight,
    )
}

impl Store {
    /// Record the day's weight; a second record on the same date updates it in place.
    pub fn upsert_weight(
        &self,
        user_id: &str,
        date: &str,
        weight_kg: f64,
        body_fat_pct: Option<f64>,
        note: Option<&str>,
    ) -> Result<WeightLog, StoreError> {
        check_date(date)?;
        let weight_kg = check_range(weight_kg, 20.0, 300.0, "体重")?;
        let body_fat_pct = body_fat_pct
            .map(|v| check_range(v, 1.0, 75.0, "体脂率"))
            .transpose()?;
        let note = clean_text(note, "备注")?;
        let now = now_ts();
        self.conn()
            .query_row(
                concat!(
                    "INSERT INTO weight_logs (id, user_id, date, weight_kg, body_fat_pct, note,
                                              created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
                     ON CONFLICT(user_id, date) DO UPDATE SET
                         weight_kg = excluded.weight_kg,
                         body_fat_pct = excluded.body_fat_pct,
                         note = excluded.note,
                         updated_at = excluded.updated_at
                     RETURNING ",
                    weight_cols!()
                ),
                params![new_id(), user_id, date, weight_kg, body_fat_pct, note, now],
                map_weight,
            )
            .map_err(|e| constraint_err(e, "体重记录冲突", "用户"))
    }

    /// Weigh-ins within the last `days` days (ending today, server local time), oldest first.
    /// `None` returns the full history.
    pub fn list_weights(
        &self,
        user_id: &str,
        days: Option<u32>,
    ) -> Result<Vec<WeightLog>, StoreError> {
        let since = days.map(|d| window_start(chrono::Local::now().date_naive(), d));
        weights_since(&self.conn(), user_id, since.as_deref())
    }

    pub fn get_weight_by_date(
        &self,
        user_id: &str,
        date: &str,
    ) -> Result<Option<WeightLog>, StoreError> {
        check_date(date)?;
        Ok(self
            .conn()
            .query_row(
                concat!(
                    "SELECT ",
                    weight_cols!(),
                    " FROM weight_logs WHERE user_id = ?1 AND date = ?2"
                ),
                params![user_id, date],
                map_weight,
            )
            .optional()?)
    }

    /// Most recent weigh-in by date.
    pub fn get_latest_weight(&self, user_id: &str) -> Result<Option<WeightLog>, StoreError> {
        Ok(self
            .conn()
            .query_row(
                concat!(
                    "SELECT ",
                    weight_cols!(),
                    " FROM weight_logs WHERE user_id = ?1 ORDER BY date DESC LIMIT 1"
                ),
                params![user_id],
                map_weight,
            )
            .optional()?)
    }

    pub fn delete_weight(&self, user_id: &str, id: &str) -> Result<(), StoreError> {
        let removed = self.conn().execute(
            "DELETE FROM weight_logs WHERE id = ?1 AND user_id = ?2",
            params![id, user_id],
        )?;
        if removed == 0 {
            return Err(StoreError::NotFound("体重记录"));
        }
        Ok(())
    }
}
