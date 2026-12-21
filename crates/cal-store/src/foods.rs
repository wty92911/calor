//! Personal food library (regular canteen dishes, saved AI results).

use cal_core::FoodItem;
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::codec::{
    check_range, clean_label, clean_name, decode_food_source, food_source_str, like_contains,
    new_id, now_ts, per_100g_kcal, per_100g_macro, query_vec,
};
use crate::error::constraint_err;
use crate::photos::clean_photo_ref;
use crate::types::{FoodPatch, NewFood};
use crate::{Store, StoreError};

const DEFAULT_CATEGORY: &str = "其他";
const DEFAULT_UNIT: &str = "份";

macro_rules! food_cols {
    () => {
        "id, user_id, name, category, unit_label, default_grams, kcal_per_100g, \
         protein_per_100g, carbs_per_100g, fat_per_100g, is_favorite, use_count, photo_path, \
         source, created_at, updated_at"
    };
}

macro_rules! food_order {
    () => {
        " ORDER BY is_favorite DESC, use_count DESC, updated_at DESC"
    };
}

fn map_food(row: &Row<'_>) -> rusqlite::Result<FoodItem> {
    Ok(FoodItem {
        id: row.get(0)?,
        user_id: row.get(1)?,
        name: row.get(2)?,
        category: row.get(3)?,
        unit_label: row.get(4)?,
        default_grams: row.get(5)?,
        kcal_per_100g: row.get(6)?,
        protein_per_100g: row.get(7)?,
        carbs_per_100g: row.get(8)?,
        fat_per_100g: row.get(9)?,
        is_favorite: row.get(10)?,
        use_count: row.get(11)?,
        photo_path: row.get(12)?,
        source: decode_food_source(13, &row.get::<_, String>(13)?)?,
        created_at: row.get(14)?,
        updated_at: row.get(15)?,
    })
}

fn find_food(conn: &Connection, user_id: &str, id: &str) -> Result<Option<FoodItem>, StoreError> {
    Ok(conn
        .query_row(
            concat!(
                "SELECT ",
                food_cols!(),
                " FROM food_items WHERE id = ?1 AND user_id = ?2"
            ),
            params![id, user_id],
            map_food,
        )
        .optional()?)
}

pub(crate) fn all_foods(conn: &Connection, user_id: &str) -> Result<Vec<FoodItem>, StoreError> {
    query_vec(
        conn,
        concat!(
            "SELECT ",
            food_cols!(),
            " FROM food_items WHERE user_id = ?1",
            food_order!()
        ),
        params![user_id],
        map_food,
    )
}

/// Increment `use_count` of the given foods owned by `user_id`; unknown or foreign ids are ignored.
pub(crate) fn bump_food_use_counts(
    conn: &Connection,
    user_id: &str,
    ids: &[String],
) -> Result<usize, StoreError> {
    let mut seen: Vec<&str> = Vec::with_capacity(ids.len());
    let mut updated = 0;
    let mut stmt = conn.prepare_cached(
        "UPDATE food_items SET use_count = use_count + 1 WHERE id = ?1 AND user_id = ?2",
    )?;
    for id in ids {
        let id = id.trim();
        if id.is_empty() || seen.contains(&id) {
            continue;
        }
        seen.push(id);
        updated += stmt.execute(params![id, user_id])?;
    }
    Ok(updated)
}

impl Store {
    /// Personal foods, optionally filtered by a case-insensitive name/category substring.
    /// Sorted favorites first, then by use count, then most recently updated.
    pub fn list_foods(
        &self,
        user_id: &str,
        query: Option<&str>,
    ) -> Result<Vec<FoodItem>, StoreError> {
        let conn = self.conn();
        match query.map(str::trim).filter(|q| !q.is_empty()) {
            None => all_foods(&conn, user_id),
            Some(q) => query_vec(
                &conn,
                concat!(
                    "SELECT ",
                    food_cols!(),
                    " FROM food_items WHERE user_id = ?1
                      AND (name LIKE ?2 ESCAPE '\\' OR category LIKE ?2 ESCAPE '\\')",
                    food_order!()
                ),
                params![user_id, like_contains(q)],
                map_food,
            ),
        }
    }

    pub fn get_food(&self, user_id: &str, id: &str) -> Result<Option<FoodItem>, StoreError> {
        find_food(&self.conn(), user_id, id)
    }

    pub fn create_food(&self, user_id: &str, food: &NewFood) -> Result<FoodItem, StoreError> {
        let now = now_ts();
        let item = FoodItem {
            id: new_id(),
            user_id: user_id.to_string(),
            name: clean_name(&food.name, "食物名称")?,
            category: clean_label(food.category.as_deref(), "分类")?
                .unwrap_or_else(|| DEFAULT_CATEGORY.to_string()),
            unit_label: clean_label(food.unit_label.as_deref(), "单位")?
                .unwrap_or_else(|| DEFAULT_UNIT.to_string()),
            default_grams: check_range(food.default_grams, 0.0, 10_000.0, "默认克数")?,
            kcal_per_100g: per_100g_kcal(food.kcal_per_100g)?,
            protein_per_100g: per_100g_macro(food.protein_per_100g, "每百克蛋白质")?,
            carbs_per_100g: per_100g_macro(food.carbs_per_100g, "每百克碳水")?,
            fat_per_100g: per_100g_macro(food.fat_per_100g, "每百克脂肪")?,
            is_favorite: food.is_favorite,
            use_count: 0,
            photo_path: clean_photo_ref(food.photo_path.as_deref())?,
            source: food.source,
            created_at: now.clone(),
            updated_at: now,
        };
        self.conn()
            .execute(
                concat!(
                    "INSERT INTO food_items (",
                    food_cols!(),
                    ") VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)"
                ),
                params![
                    item.id,
                    item.user_id,
                    item.name,
                    item.category,
                    item.unit_label,
                    item.default_grams,
                    item.kcal_per_100g,
                    item.protein_per_100g,
                    item.carbs_per_100g,
                    item.fat_per_100g,
                    item.is_favorite,
                    item.use_count,
                    item.photo_path,
                    food_source_str(item.source),
                    item.created_at,
                    item.updated_at
                ],
            )
            .map_err(|e| constraint_err(e, "食物已存在", "用户"))?;
        Ok(item)
    }

    /// Apply a partial update to one of `user_id`'s foods. A blank `photo_path` clears it.
    pub fn update_food(
        &self,
        user_id: &str,
        id: &str,
        patch: &FoodPatch,
    ) -> Result<FoodItem, StoreError> {
        let conn = self.conn();
        let mut food = find_food(&conn, user_id, id)?.ok_or(StoreError::NotFound("食物"))?;
        if let Some(name) = &patch.name {
            food.name = clean_name(name, "食物名称")?;
        }
        if let Some(category) = &patch.category {
            food.category =
                clean_label(Some(category), "分类")?.unwrap_or_else(|| DEFAULT_CATEGORY.into());
        }
        if let Some(unit) = &patch.unit_label {
            food.unit_label =
                clean_label(Some(unit), "单位")?.unwrap_or_else(|| DEFAULT_UNIT.into());
        }
        if let Some(v) = patch.default_grams {
            food.default_grams = check_range(v, 0.0, 10_000.0, "默认克数")?;
        }
        if let Some(v) = patch.kcal_per_100g {
            food.kcal_per_100g = per_100g_kcal(v)?;
        }
        if let Some(v) = patch.protein_per_100g {
            food.protein_per_100g = per_100g_macro(v, "每百克蛋白质")?;
        }
        if let Some(v) = patch.carbs_per_100g {
            food.carbs_per_100g = per_100g_macro(v, "每百克碳水")?;
        }
        if let Some(v) = patch.fat_per_100g {
            food.fat_per_100g = per_100g_macro(v, "每百克脂肪")?;
        }
        if let Some(v) = patch.is_favorite {
            food.is_favorite = v;
        }
        if let Some(photo) = &patch.photo_path {
            food.photo_path = clean_photo_ref(Some(photo))?;
        }
        food.updated_at = now_ts();
        conn.execute(
            "UPDATE food_items SET name = ?3, category = ?4, unit_label = ?5, default_grams = ?6,
                 kcal_per_100g = ?7, protein_per_100g = ?8, carbs_per_100g = ?9, fat_per_100g = ?10,
                 is_favorite = ?11, photo_path = ?12, updated_at = ?13
             WHERE id = ?1 AND user_id = ?2",
            params![
                food.id,
                food.user_id,
                food.name,
                food.category,
                food.unit_label,
                food.default_grams,
                food.kcal_per_100g,
                food.protein_per_100g,
                food.carbs_per_100g,
                food.fat_per_100g,
                food.is_favorite,
                food.photo_path,
                food.updated_at
            ],
        )?;
        Ok(food)
    }

    pub fn delete_food(&self, user_id: &str, id: &str) -> Result<(), StoreError> {
        let removed = self.conn().execute(
            "DELETE FROM food_items WHERE id = ?1 AND user_id = ?2",
            params![id, user_id],
        )?;
        if removed == 0 {
            return Err(StoreError::NotFound("食物"));
        }
        Ok(())
    }

    /// Increment `use_count` once per distinct id owned by `user_id`; returns how many were updated.
    pub fn increment_food_use_counts(
        &self,
        user_id: &str,
        ids: &[String],
    ) -> Result<usize, StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let updated = bump_food_use_counts(&tx, user_id, ids)?;
        tx.commit()?;
        Ok(updated)
    }

    /// Distinct food names from the user's most recent meals (newest first), for quick re-entry.
    pub fn list_recent_food_names(
        &self,
        user_id: &str,
        limit: usize,
    ) -> Result<Vec<String>, StoreError> {
        let limit = i64::try_from(limit).unwrap_or(i64::MAX);
        query_vec(
            &self.conn(),
            "SELECT name FROM (
                 SELECT json_extract(j.value, '$.name') AS name,
                        MAX(m.date || ' ' || m.created_at) AS last_used
                 FROM meal_logs m, json_each(m.items_json) j
                 WHERE m.user_id = ?1
                 GROUP BY name
             )
             WHERE name IS NOT NULL AND name <> ''
             ORDER BY last_used DESC, name
             LIMIT ?2",
            params![user_id, limit],
            |row| row.get(0),
        )
    }
}
