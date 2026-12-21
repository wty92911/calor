//! Meal logs, daily intake aggregation, and logging streaks.

use cal_core::{DailyIntakePoint, MealLog, round1, sum_meal_items};
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::codec::{
    build_items, check_date, clean_text, decode_items, decode_meal_type, new_id, now_ts, nutrition,
    parse_date, query_vec,
};
use crate::error::constraint_err;
use crate::foods::bump_food_use_counts;
use crate::photos::clean_photo_ref;
use crate::templates::bump_template_use_count;
use crate::types::{MealPatch, NewMeal};
use crate::{Store, StoreError};

/// Upper bound on how many consecutive days a streak query inspects (~10 years).
const MAX_STREAK_DAYS: i64 = 3_660;

macro_rules! meal_cols {
    () => {
        "id, user_id, date, meal_type, note, photo_path, ai_prompt, items_json, total_kcal, \
         total_protein_g, total_carbs_g, total_fat_g, created_at"
    };
}

fn map_meal(row: &Row<'_>) -> rusqlite::Result<MealLog> {
    Ok(MealLog {
        id: row.get(0)?,
        user_id: row.get(1)?,
        date: row.get(2)?,
        meal_type: decode_meal_type(3, &row.get::<_, String>(3)?)?,
        note: row.get(4)?,
        photo_path: row.get(5)?,
        ai_prompt: row.get(6)?,
        items: decode_items(7, &row.get::<_, String>(7)?)?,
        total_nutrition: nutrition(row.get(8)?, row.get(9)?, row.get(10)?, row.get(11)?),
        created_at: row.get(12)?,
    })
}

fn find_meal(conn: &Connection, user_id: &str, id: &str) -> Result<Option<MealLog>, StoreError> {
    Ok(conn
        .query_row(
            concat!(
                "SELECT ",
                meal_cols!(),
                " FROM meal_logs WHERE id = ?1 AND user_id = ?2"
            ),
            params![id, user_id],
            map_meal,
        )
        .optional()?)
}

/// Every meal of `user_id`, oldest first.
pub(crate) fn all_meals(conn: &Connection, user_id: &str) -> Result<Vec<MealLog>, StoreError> {
    query_vec(
        conn,
        concat!(
            "SELECT ",
            meal_cols!(),
            " FROM meal_logs WHERE user_id = ?1 ORDER BY date, created_at"
        ),
        params![user_id],
        map_meal,
    )
}

fn insert_meal(conn: &Connection, m: &MealLog) -> Result<(), StoreError> {
    conn.execute(
        concat!(
            "INSERT INTO meal_logs (",
            meal_cols!(),
            ", updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13)"
        ),
        params![
            m.id,
            m.user_id,
            m.date,
            m.meal_type.as_str(),
            m.note,
            m.photo_path,
            m.ai_prompt,
            serde_json::to_string(&m.items)?,
            m.total_nutrition.kcal,
            m.total_nutrition.protein_g,
            m.total_nutrition.carbs_g,
            m.total_nutrition.fat_g,
            m.created_at
        ],
    )
    .map_err(|e| constraint_err(e, "饮食记录已存在", "用户"))?;
    Ok(())
}

impl Store {
    /// Meals of one day, in breakfast → lunch → dinner → snack order.
    pub fn list_meals_by_date(
        &self,
        user_id: &str,
        date: &str,
    ) -> Result<Vec<MealLog>, StoreError> {
        check_date(date)?;
        query_vec(
            &self.conn(),
            concat!(
                "SELECT ",
                meal_cols!(),
                " FROM meal_logs WHERE user_id = ?1 AND date = ?2
                  ORDER BY CASE meal_type WHEN 'breakfast' THEN 0 WHEN 'lunch' THEN 1
                                          WHEN 'dinner' THEN 2 ELSE 3 END, created_at"
            ),
            params![user_id, date],
            map_meal,
        )
    }

    pub fn get_meal(&self, user_id: &str, id: &str) -> Result<Option<MealLog>, StoreError> {
        find_meal(&self.conn(), user_id, id)
    }

    /// Per-day intake and exercise totals on or after `since_date` (all days when `None`),
    /// oldest first. Days with only meals or only exercise are included.
    pub fn list_daily_intakes(
        &self,
        user_id: &str,
        since_date: Option<&str>,
    ) -> Result<Vec<DailyIntakePoint>, StoreError> {
        if let Some(since) = since_date {
            check_date(since)?;
        }
        query_vec(
            &self.conn(),
            "SELECT date, SUM(intake), SUM(burned) FROM (
                 SELECT date, total_kcal AS intake, 0.0 AS burned FROM meal_logs
                 WHERE user_id = ?1 AND (?2 IS NULL OR date >= ?2)
                 UNION ALL
                 SELECT date, 0.0, kcal FROM exercise_logs
                 WHERE user_id = ?1 AND (?2 IS NULL OR date >= ?2)
             )
             GROUP BY date ORDER BY date",
            params![user_id, since_date],
            |row| {
                Ok(DailyIntakePoint {
                    date: row.get(0)?,
                    intake_kcal: round1(row.get(1)?),
                    exercise_kcal: round1(row.get(2)?),
                })
            },
        )
    }

    /// Log a meal. Totals are recomputed from `items`; the referenced personal foods and
    /// template get their `use_count` incremented in the same transaction. A template that
    /// does not belong to `user_id` aborts the whole write with `NotFound`.
    pub fn create_meal(&self, user_id: &str, meal: &NewMeal) -> Result<MealLog, StoreError> {
        check_date(&meal.date)?;
        let items = build_items(&meal.items)?;
        let log = MealLog {
            id: new_id(),
            user_id: user_id.to_string(),
            date: meal.date.clone(),
            meal_type: meal.meal_type,
            note: clean_text(meal.note.as_deref(), "备注")?,
            photo_path: clean_photo_ref(meal.photo_path.as_deref())?,
            ai_prompt: clean_text(meal.ai_prompt.as_deref(), "AI 描述")?,
            total_nutrition: sum_meal_items(&items),
            items,
            created_at: now_ts(),
        };
        let template_id = meal
            .source_template_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        insert_meal(&tx, &log)?;
        bump_food_use_counts(&tx, user_id, &meal.source_food_ids)?;
        if let Some(template_id) = template_id
            && !bump_template_use_count(&tx, user_id, template_id)?
        {
            return Err(StoreError::NotFound("套餐"));
        }
        tx.commit()?;
        Ok(log)
    }

    /// Apply a partial update; totals are recomputed when `items` change. A blank `note` clears it.
    pub fn update_meal(
        &self,
        user_id: &str,
        id: &str,
        patch: &MealPatch,
    ) -> Result<MealLog, StoreError> {
        let conn = self.conn();
        let mut meal = find_meal(&conn, user_id, id)?.ok_or(StoreError::NotFound("饮食记录"))?;
        if let Some(meal_type) = patch.meal_type {
            meal.meal_type = meal_type;
        }
        if let Some(note) = &patch.note {
            meal.note = clean_text(Some(note), "备注")?;
        }
        if let Some(inputs) = &patch.items {
            meal.items = build_items(inputs)?;
            meal.total_nutrition = sum_meal_items(&meal.items);
        }
        conn.execute(
            "UPDATE meal_logs SET meal_type = ?3, note = ?4, items_json = ?5, total_kcal = ?6,
                 total_protein_g = ?7, total_carbs_g = ?8, total_fat_g = ?9, updated_at = ?10
             WHERE id = ?1 AND user_id = ?2",
            params![
                meal.id,
                meal.user_id,
                meal.meal_type.as_str(),
                meal.note,
                serde_json::to_string(&meal.items)?,
                meal.total_nutrition.kcal,
                meal.total_nutrition.protein_g,
                meal.total_nutrition.carbs_g,
                meal.total_nutrition.fat_g,
                now_ts()
            ],
        )?;
        Ok(meal)
    }

    pub fn delete_meal(&self, user_id: &str, id: &str) -> Result<(), StoreError> {
        let removed = self.conn().execute(
            "DELETE FROM meal_logs WHERE id = ?1 AND user_id = ?2",
            params![id, user_id],
        )?;
        if removed == 0 {
            return Err(StoreError::NotFound("饮食记录"));
        }
        Ok(())
    }

    /// Consecutive days with at least one meal logged, ending at `today`.
    /// If `today` has no meal yet the streak counts back from yesterday, so an
    /// unfinished day does not reset it.
    pub fn count_logging_streak(&self, user_id: &str, today: &str) -> Result<usize, StoreError> {
        let today_date = parse_date(today)?;
        let dates: Vec<String> = query_vec(
            &self.conn(),
            "SELECT DISTINCT date FROM meal_logs WHERE user_id = ?1 AND date <= ?2
             ORDER BY date DESC LIMIT ?3",
            params![user_id, today, MAX_STREAK_DAYS],
            |row| row.get(0),
        )?;
        let mut cursor = today_date;
        if dates.first().map(String::as_str) != Some(today) {
            let Some(yesterday) = today_date.pred_opt() else {
                return Ok(0);
            };
            cursor = yesterday;
        }
        let mut streak = 0;
        for raw in &dates {
            if parse_date(raw).ok() != Some(cursor) {
                break;
            }
            streak += 1;
            let Some(prev) = cursor.pred_opt() else {
                break;
            };
            cursor = prev;
        }
        Ok(streak)
    }
}
