//! Lightweight daily "cheers" between household members.

use rusqlite::{Connection, Row, params};

use crate::codec::{check_date, clean_label, new_id, now_ts, query_vec};
use crate::error::constraint_err;
use crate::types::FamilyCheer;
use crate::{Store, StoreError};

macro_rules! cheer_cols {
    () => {
        "id, from_user_id, to_user_id, date, message, created_at"
    };
}

fn map_cheer(row: &Row<'_>) -> rusqlite::Result<FamilyCheer> {
    Ok(FamilyCheer {
        id: row.get(0)?,
        from_user_id: row.get(1)?,
        to_user_id: row.get(2)?,
        date: row.get(3)?,
        message: row.get(4)?,
        created_at: row.get(5)?,
    })
}

/// Cheers `user_id` sent or received, oldest first.
pub(crate) fn cheers_for_user(
    conn: &Connection,
    user_id: &str,
) -> Result<Vec<FamilyCheer>, StoreError> {
    query_vec(
        conn,
        concat!(
            "SELECT ",
            cheer_cols!(),
            " FROM family_cheers WHERE from_user_id = ?1 OR to_user_id = ?1
              ORDER BY date, created_at"
        ),
        params![user_id],
        map_cheer,
    )
}

impl Store {
    /// Send (or re-send with a new message) one cheer per sender, recipient, and day.
    pub fn upsert_cheer(
        &self,
        from_user_id: &str,
        to_user_id: &str,
        date: &str,
        message: Option<&str>,
    ) -> Result<FamilyCheer, StoreError> {
        if from_user_id == to_user_id {
            return Err(StoreError::invalid("不能给自己加油"));
        }
        check_date(date)?;
        let message = clean_label(message, "加油留言")?;
        self.conn()
            .query_row(
                concat!(
                    "INSERT INTO family_cheers (",
                    cheer_cols!(),
                    ") VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                     ON CONFLICT(from_user_id, to_user_id, date) DO UPDATE SET
                         message = excluded.message
                     RETURNING ",
                    cheer_cols!()
                ),
                params![new_id(), from_user_id, to_user_id, date, message, now_ts()],
                map_cheer,
            )
            .map_err(|e| constraint_err(e, "加油记录冲突", "用户"))
    }

    /// Every cheer exchanged in the household on `date` (family read-only view).
    pub fn list_cheers_for_date(&self, date: &str) -> Result<Vec<FamilyCheer>, StoreError> {
        check_date(date)?;
        query_vec(
            &self.conn(),
            concat!(
                "SELECT ",
                cheer_cols!(),
                " FROM family_cheers WHERE date = ?1 ORDER BY created_at"
            ),
            params![date],
            map_cheer,
        )
    }
}
