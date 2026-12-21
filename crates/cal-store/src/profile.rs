//! Per-user body parameters and weight-loss goal.

use cal_core::UserProfile;
use chrono::{Datelike, Utc};
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::codec::{
    activity_str, check_date, check_range, decode_activity, decode_sex, now_ts, sex_str,
};
use crate::error::constraint_err;
use crate::{Store, StoreError};

const PROFILE_COLS: &str = "user_id, sex, birth_year, height_cm, activity_level, start_weight_kg, \
     target_weight_kg, target_date, custom_daily_kcal, adaptive_enabled, updated_at";

fn map_profile(row: &Row<'_>) -> rusqlite::Result<UserProfile> {
    Ok(UserProfile {
        user_id: row.get(0)?,
        sex: decode_sex(1, &row.get::<_, String>(1)?)?,
        birth_year: row.get(2)?,
        height_cm: row.get(3)?,
        activity_level: decode_activity(4, &row.get::<_, String>(4)?)?,
        start_weight_kg: row.get(5)?,
        target_weight_kg: row.get(6)?,
        target_date: row.get(7)?,
        custom_daily_kcal: row.get(8)?,
        adaptive_enabled: row.get(9)?,
        updated_at: row.get(10)?,
    })
}

pub(crate) fn find_profile(
    conn: &Connection,
    user_id: &str,
) -> Result<Option<UserProfile>, StoreError> {
    Ok(conn
        .query_row(
            &format!("SELECT {PROFILE_COLS} FROM user_profiles WHERE user_id = ?1"),
            params![user_id],
            map_profile,
        )
        .optional()?)
}

fn normalize(profile: &UserProfile) -> Result<UserProfile, StoreError> {
    let current_year = Utc::now().year();
    if !(1900..=current_year).contains(&profile.birth_year) {
        return Err(StoreError::invalid(format!(
            "出生年份应在 1900 到 {current_year} 之间"
        )));
    }
    check_date(&profile.target_date)?;
    if let Some(kcal) = profile.custom_daily_kcal
        && !(800..=6000).contains(&kcal)
    {
        return Err(StoreError::invalid(
            "自定义每日热量应在 800 到 6000 kcal 之间",
        ));
    }
    Ok(UserProfile {
        user_id: profile.user_id.clone(),
        sex: profile.sex,
        birth_year: profile.birth_year,
        height_cm: check_range(profile.height_cm, 80.0, 250.0, "身高")?,
        activity_level: profile.activity_level,
        start_weight_kg: check_range(profile.start_weight_kg, 20.0, 300.0, "起始体重")?,
        target_weight_kg: check_range(profile.target_weight_kg, 20.0, 300.0, "目标体重")?,
        target_date: profile.target_date.clone(),
        custom_daily_kcal: profile.custom_daily_kcal,
        adaptive_enabled: profile.adaptive_enabled,
        updated_at: now_ts(),
    })
}

impl Store {
    pub fn get_profile(&self, user_id: &str) -> Result<Option<UserProfile>, StoreError> {
        find_profile(&self.conn(), user_id)
    }

    /// Insert or replace `profile.user_id`'s profile; `updated_at` is set by the store.
    pub fn upsert_profile(&self, profile: &UserProfile) -> Result<UserProfile, StoreError> {
        let p = normalize(profile)?;
        self.conn()
            .execute(
                "INSERT INTO user_profiles (user_id, sex, birth_year, height_cm, activity_level,
                     start_weight_kg, target_weight_kg, target_date, custom_daily_kcal,
                     adaptive_enabled, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
                 ON CONFLICT(user_id) DO UPDATE SET
                     sex = excluded.sex,
                     birth_year = excluded.birth_year,
                     height_cm = excluded.height_cm,
                     activity_level = excluded.activity_level,
                     start_weight_kg = excluded.start_weight_kg,
                     target_weight_kg = excluded.target_weight_kg,
                     target_date = excluded.target_date,
                     custom_daily_kcal = excluded.custom_daily_kcal,
                     adaptive_enabled = excluded.adaptive_enabled,
                     updated_at = excluded.updated_at",
                params![
                    p.user_id,
                    sex_str(p.sex),
                    p.birth_year,
                    p.height_cm,
                    activity_str(p.activity_level),
                    p.start_weight_kg,
                    p.target_weight_kg,
                    p.target_date,
                    p.custom_daily_kcal,
                    p.adaptive_enabled,
                    p.updated_at
                ],
            )
            .map_err(|e| constraint_err(e, "档案已存在", "用户"))?;
        Ok(p)
    }
}
