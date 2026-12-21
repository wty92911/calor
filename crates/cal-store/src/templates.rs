//! Reusable meal templates (regular canteen combos).

use cal_core::{MealTemplate, sum_meal_items};
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::codec::{
    build_items, clean_name, clean_text, decode_items, new_id, now_ts, nutrition, query_vec,
};
use crate::error::constraint_err;
use crate::types::{NewTemplate, TemplatePatch};
use crate::{Store, StoreError};

macro_rules! template_cols {
    () => {
        "id, user_id, name, note, items_json, total_kcal, total_protein_g, total_carbs_g, \
         total_fat_g, use_count, created_at, updated_at"
    };
}

fn map_template(row: &Row<'_>) -> rusqlite::Result<MealTemplate> {
    Ok(MealTemplate {
        id: row.get(0)?,
        user_id: row.get(1)?,
        name: row.get(2)?,
        note: row.get(3)?,
        items: decode_items(4, &row.get::<_, String>(4)?)?,
        total_nutrition: nutrition(row.get(5)?, row.get(6)?, row.get(7)?, row.get(8)?),
        use_count: row.get(9)?,
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
    })
}

fn find_template(
    conn: &Connection,
    user_id: &str,
    id: &str,
) -> Result<Option<MealTemplate>, StoreError> {
    Ok(conn
        .query_row(
            concat!(
                "SELECT ",
                template_cols!(),
                " FROM meal_templates WHERE id = ?1 AND user_id = ?2"
            ),
            params![id, user_id],
            map_template,
        )
        .optional()?)
}

pub(crate) fn all_templates(
    conn: &Connection,
    user_id: &str,
) -> Result<Vec<MealTemplate>, StoreError> {
    query_vec(
        conn,
        concat!(
            "SELECT ",
            template_cols!(),
            " FROM meal_templates WHERE user_id = ?1 ORDER BY use_count DESC, updated_at DESC"
        ),
        params![user_id],
        map_template,
    )
}

/// Increment one of `user_id`'s template use counts; returns whether a row was updated.
pub(crate) fn bump_template_use_count(
    conn: &Connection,
    user_id: &str,
    id: &str,
) -> Result<bool, StoreError> {
    let updated = conn.execute(
        "UPDATE meal_templates SET use_count = use_count + 1 WHERE id = ?1 AND user_id = ?2",
        params![id, user_id],
    )?;
    Ok(updated > 0)
}

fn write_template(conn: &Connection, t: &MealTemplate, insert: bool) -> Result<(), StoreError> {
    let items_json = serde_json::to_string(&t.items)?;
    let sql = if insert {
        concat!(
            "INSERT INTO meal_templates (",
            template_cols!(),
            ") VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)"
        )
    } else {
        "UPDATE meal_templates SET name = ?3, note = ?4, items_json = ?5, total_kcal = ?6,
             total_protein_g = ?7, total_carbs_g = ?8, total_fat_g = ?9, use_count = ?10,
             created_at = ?11, updated_at = ?12
         WHERE id = ?1 AND user_id = ?2"
    };
    conn.execute(
        sql,
        params![
            t.id,
            t.user_id,
            t.name,
            t.note,
            items_json,
            t.total_nutrition.kcal,
            t.total_nutrition.protein_g,
            t.total_nutrition.carbs_g,
            t.total_nutrition.fat_g,
            t.use_count,
            t.created_at,
            t.updated_at
        ],
    )
    .map_err(|e| constraint_err(e, "套餐已存在", "用户"))?;
    Ok(())
}

impl Store {
    /// Templates sorted by use count, then most recently updated.
    pub fn list_templates(&self, user_id: &str) -> Result<Vec<MealTemplate>, StoreError> {
        all_templates(&self.conn(), user_id)
    }

    pub fn get_template(
        &self,
        user_id: &str,
        id: &str,
    ) -> Result<Option<MealTemplate>, StoreError> {
        find_template(&self.conn(), user_id, id)
    }

    pub fn create_template(
        &self,
        user_id: &str,
        template: &NewTemplate,
    ) -> Result<MealTemplate, StoreError> {
        let items = build_items(&template.items)?;
        let now = now_ts();
        let t = MealTemplate {
            id: new_id(),
            user_id: user_id.to_string(),
            name: clean_name(&template.name, "套餐名称")?,
            note: clean_text(template.note.as_deref(), "备注")?,
            total_nutrition: sum_meal_items(&items),
            items,
            use_count: 0,
            created_at: now.clone(),
            updated_at: now,
        };
        write_template(&self.conn(), &t, true)?;
        Ok(t)
    }

    /// Apply a partial update; totals are recomputed when `items` change. A blank `note` clears it.
    pub fn update_template(
        &self,
        user_id: &str,
        id: &str,
        patch: &TemplatePatch,
    ) -> Result<MealTemplate, StoreError> {
        let conn = self.conn();
        let mut t = find_template(&conn, user_id, id)?.ok_or(StoreError::NotFound("套餐"))?;
        if let Some(name) = &patch.name {
            t.name = clean_name(name, "套餐名称")?;
        }
        if let Some(note) = &patch.note {
            t.note = clean_text(Some(note), "备注")?;
        }
        if let Some(inputs) = &patch.items {
            t.items = build_items(inputs)?;
            t.total_nutrition = sum_meal_items(&t.items);
        }
        t.updated_at = now_ts();
        write_template(&conn, &t, false)?;
        Ok(t)
    }

    pub fn delete_template(&self, user_id: &str, id: &str) -> Result<(), StoreError> {
        let removed = self.conn().execute(
            "DELETE FROM meal_templates WHERE id = ?1 AND user_id = ?2",
            params![id, user_id],
        )?;
        if removed == 0 {
            return Err(StoreError::NotFound("套餐"));
        }
        Ok(())
    }

    /// Increment one of `user_id`'s template use counts; `NotFound` if it is not theirs.
    pub fn increment_template_use_count(&self, user_id: &str, id: &str) -> Result<(), StoreError> {
        if bump_template_use_count(&self.conn(), user_id, id)? {
            Ok(())
        } else {
            Err(StoreError::NotFound("套餐"))
        }
    }
}
