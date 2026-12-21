//! Exercise / workout logs.

use cal_core::ExerciseLog;
use rusqlite::{Connection, Row, params};

use crate::codec::{
    check_date, check_range, clean_name, clean_text, decode_exercise_source, exercise_source_str,
    new_id, now_ts, query_vec,
};
use crate::error::constraint_err;
use crate::types::NewExercise;
use crate::{Store, StoreError};

macro_rules! exercise_cols {
    () => {
        "id, user_id, date, name, duration_min, kcal, source, note, created_at"
    };
}

fn map_exercise(row: &Row<'_>) -> rusqlite::Result<ExerciseLog> {
    Ok(ExerciseLog {
        id: row.get(0)?,
        user_id: row.get(1)?,
        date: row.get(2)?,
        name: row.get(3)?,
        duration_min: row.get(4)?,
        kcal: row.get(5)?,
        source: decode_exercise_source(6, &row.get::<_, String>(6)?)?,
        note: row.get(7)?,
        created_at: row.get(8)?,
    })
}

/// Exercises on or after `since` (all when `None`), oldest first.
pub(crate) fn exercises_since(
    conn: &Connection,
    user_id: &str,
    since: Option<&str>,
) -> Result<Vec<ExerciseLog>, StoreError> {
    query_vec(
        conn,
        concat!(
            "SELECT ",
            exercise_cols!(),
            " FROM exercise_logs WHERE user_id = ?1 AND (?2 IS NULL OR date >= ?2)
              ORDER BY date, created_at"
        ),
        params![user_id, since],
        map_exercise,
    )
}

impl Store {
    pub fn list_exercises_by_date(
        &self,
        user_id: &str,
        date: &str,
    ) -> Result<Vec<ExerciseLog>, StoreError> {
        check_date(date)?;
        query_vec(
            &self.conn(),
            concat!(
                "SELECT ",
                exercise_cols!(),
                " FROM exercise_logs WHERE user_id = ?1 AND date = ?2 ORDER BY created_at"
            ),
            params![user_id, date],
            map_exercise,
        )
    }

    /// Exercises on or after `since_date`, oldest first.
    pub fn list_exercises_since(
        &self,
        user_id: &str,
        since_date: &str,
    ) -> Result<Vec<ExerciseLog>, StoreError> {
        check_date(since_date)?;
        exercises_since(&self.conn(), user_id, Some(since_date))
    }

    /// Log an exercise; `kcal` must already be resolved by the caller.
    pub fn create_exercise(
        &self,
        user_id: &str,
        exercise: &NewExercise,
    ) -> Result<ExerciseLog, StoreError> {
        check_date(&exercise.date)?;
        if !(1..=1440).contains(&exercise.duration_min) {
            return Err(StoreError::invalid("运动时长应在 1 到 1440 分钟之间"));
        }
        let log = ExerciseLog {
            id: new_id(),
            user_id: user_id.to_string(),
            date: exercise.date.clone(),
            name: clean_name(&exercise.name, "运动名称")?,
            duration_min: exercise.duration_min,
            kcal: check_range(exercise.kcal, 0.0, 5_000.0, "运动消耗")?,
            source: exercise.source,
            note: clean_text(exercise.note.as_deref(), "备注")?,
            created_at: now_ts(),
        };
        self.conn()
            .execute(
                concat!(
                    "INSERT INTO exercise_logs (",
                    exercise_cols!(),
                    ") VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)"
                ),
                params![
                    log.id,
                    log.user_id,
                    log.date,
                    log.name,
                    log.duration_min,
                    log.kcal,
                    exercise_source_str(log.source),
                    log.note,
                    log.created_at
                ],
            )
            .map_err(|e| constraint_err(e, "运动记录已存在", "用户"))?;
        Ok(log)
    }

    pub fn delete_exercise(&self, user_id: &str, id: &str) -> Result<(), StoreError> {
        let removed = self.conn().execute(
            "DELETE FROM exercise_logs WHERE id = ?1 AND user_id = ?2",
            params![id, user_id],
        )?;
        if removed == 0 {
            return Err(StoreError::NotFound("运动记录"));
        }
        Ok(())
    }
}
