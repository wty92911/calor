//! Shared encoding, validation, and row-decoding helpers.

use std::fmt;

use cal_core::{
    ActivityLevel, ExerciseSource, FoodSource, MealItem, MealItemInput, MealType, Nutrition, Sex,
    UserRole,
};
use chrono::{DateTime, Days, NaiveDate, SecondsFormat, Utc};
use rusqlite::types::Type;
use rusqlite::{Connection, Params, Row};

use crate::StoreError;

const MAX_NAME_CHARS: usize = 100;
const MAX_LABEL_CHARS: usize = 100;
const MAX_TEXT_CHARS: usize = 2000;
const DATE_FMT: &str = "%Y-%m-%d";

/// Canonical fixed-width UTC timestamp so lexicographic order equals chronological order.
pub(crate) fn fmt_ts(ts: DateTime<Utc>) -> String {
    ts.to_rfc3339_opts(SecondsFormat::Millis, true)
}

pub(crate) fn now_ts() -> String {
    fmt_ts(Utc::now())
}

pub(crate) fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

/// Validate a strict, zero-padded `YYYY-MM-DD` local date.
pub(crate) fn parse_date(raw: &str) -> Result<NaiveDate, StoreError> {
    NaiveDate::parse_from_str(raw, DATE_FMT)
        .ok()
        .filter(|d| d.format(DATE_FMT).to_string() == raw)
        .ok_or_else(|| StoreError::invalid(format!("日期格式应为 YYYY-MM-DD：{raw}")))
}

pub(crate) fn check_date(raw: &str) -> Result<(), StoreError> {
    parse_date(raw).map(|_| ())
}

/// First date of an inclusive `days`-long window ending at `today`.
pub(crate) fn window_start(today: NaiveDate, days: u32) -> String {
    let back = u64::from(days.saturating_sub(1));
    today
        .checked_sub_days(Days::new(back))
        .unwrap_or(NaiveDate::MIN)
        .format(DATE_FMT)
        .to_string()
}

/// Trimmed, non-empty, length-limited required name.
pub(crate) fn clean_name(raw: &str, field: &str) -> Result<String, StoreError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(StoreError::invalid(format!("{field}不能为空")));
    }
    if trimmed.chars().count() > MAX_NAME_CHARS {
        return Err(StoreError::invalid(format!(
            "{field}不能超过 {MAX_NAME_CHARS} 个字符"
        )));
    }
    Ok(trimmed.to_string())
}

fn clean_optional(
    raw: Option<&str>,
    field: &str,
    max_chars: usize,
) -> Result<Option<String>, StoreError> {
    let Some(trimmed) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    if trimmed.chars().count() > max_chars {
        return Err(StoreError::invalid(format!(
            "{field}不能超过 {max_chars} 个字符"
        )));
    }
    Ok(Some(trimmed.to_string()))
}

/// Optional free text (notes, prompts): trimmed; blank becomes `None`.
pub(crate) fn clean_text(raw: Option<&str>, field: &str) -> Result<Option<String>, StoreError> {
    clean_optional(raw, field, MAX_TEXT_CHARS)
}

/// Optional short label (category, unit, device): trimmed; blank becomes `None`.
pub(crate) fn clean_label(raw: Option<&str>, field: &str) -> Result<Option<String>, StoreError> {
    clean_optional(raw, field, MAX_LABEL_CHARS)
}

/// Finite value within `[min, max]`, rounded to one decimal.
pub(crate) fn check_range(value: f64, min: f64, max: f64, field: &str) -> Result<f64, StoreError> {
    if !value.is_finite() || value < min || value > max {
        return Err(StoreError::invalid(format!(
            "{field}应在 {min} 到 {max} 之间"
        )));
    }
    Ok(cal_core::round1(value))
}

pub(crate) fn per_100g_kcal(value: f64) -> Result<f64, StoreError> {
    check_range(value, 0.0, 1_000.0, "每百克热量")
}

pub(crate) fn per_100g_macro(value: f64, field: &str) -> Result<f64, StoreError> {
    check_range(value, 0.0, 100.0, field)
}

/// Validate inputs and normalize them into deterministic meal items.
pub(crate) fn build_items(inputs: &[MealItemInput]) -> Result<Vec<MealItem>, StoreError> {
    if inputs.is_empty() {
        return Err(StoreError::invalid("至少需要一个食物条目"));
    }
    inputs
        .iter()
        .map(|input| {
            clean_name(&input.name, "食物名称")?;
            check_range(input.grams, 0.0, 10_000.0, "克数")?;
            per_100g_kcal(input.kcal_per_100g)?;
            per_100g_macro(input.protein_per_100g, "每百克蛋白质")?;
            per_100g_macro(input.carbs_per_100g, "每百克碳水")?;
            per_100g_macro(input.fat_per_100g, "每百克脂肪")?;
            Ok(input.clone().into_meal_item())
        })
        .collect()
}

/// Escape `%`, `_` and `\` for a `LIKE ... ESCAPE '\'` pattern.
pub(crate) fn like_contains(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 2);
    out.push('%');
    for c in raw.chars() {
        if matches!(c, '%' | '_' | '\\') {
            out.push('\\');
        }
        out.push(c);
    }
    out.push('%');
    out
}

/// Run a query and collect every mapped row.
pub(crate) fn query_vec<T, P: Params>(
    conn: &Connection,
    sql: &str,
    params: P,
    map: impl FnMut(&Row<'_>) -> rusqlite::Result<T>,
) -> Result<Vec<T>, StoreError> {
    let mut stmt = conn.prepare_cached(sql)?;
    let rows = stmt
        .query_map(params, map)?
        .collect::<rusqlite::Result<Vec<T>>>()?;
    Ok(rows)
}

#[derive(Debug)]
struct DecodeError(String);

impl fmt::Display for DecodeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for DecodeError {}

fn decode_err(idx: usize, msg: String) -> rusqlite::Error {
    rusqlite::Error::FromSqlConversionFailure(idx, Type::Text, Box::new(DecodeError(msg)))
}

fn decode_enum<T>(idx: usize, raw: &str, parse: fn(&str) -> Option<T>) -> rusqlite::Result<T> {
    parse(raw).ok_or_else(|| decode_err(idx, format!("unknown enum value `{raw}`")))
}

pub(crate) fn decode_items(idx: usize, raw: &str) -> rusqlite::Result<Vec<MealItem>> {
    serde_json::from_str(raw).map_err(|e| decode_err(idx, e.to_string()))
}

pub(crate) fn nutrition(kcal: f64, protein_g: f64, carbs_g: f64, fat_g: f64) -> Nutrition {
    Nutrition {
        kcal,
        protein_g,
        carbs_g,
        fat_g,
    }
}

pub(crate) fn sex_str(v: Sex) -> &'static str {
    match v {
        Sex::Male => "male",
        Sex::Female => "female",
    }
}

pub(crate) fn decode_sex(idx: usize, raw: &str) -> rusqlite::Result<Sex> {
    decode_enum(idx, raw, |s| match s {
        "male" => Some(Sex::Male),
        "female" => Some(Sex::Female),
        _ => None,
    })
}

pub(crate) fn activity_str(v: ActivityLevel) -> &'static str {
    match v {
        ActivityLevel::Sedentary => "sedentary",
        ActivityLevel::Light => "light",
        ActivityLevel::Moderate => "moderate",
        ActivityLevel::Active => "active",
    }
}

pub(crate) fn decode_activity(idx: usize, raw: &str) -> rusqlite::Result<ActivityLevel> {
    decode_enum(idx, raw, |s| match s {
        "sedentary" => Some(ActivityLevel::Sedentary),
        "light" => Some(ActivityLevel::Light),
        "moderate" => Some(ActivityLevel::Moderate),
        "active" => Some(ActivityLevel::Active),
        _ => None,
    })
}

pub(crate) fn role_str(v: UserRole) -> &'static str {
    match v {
        UserRole::Admin => "admin",
        UserRole::Member => "member",
    }
}

pub(crate) fn decode_role(idx: usize, raw: &str) -> rusqlite::Result<UserRole> {
    decode_enum(idx, raw, |s| match s {
        "admin" => Some(UserRole::Admin),
        "member" => Some(UserRole::Member),
        _ => None,
    })
}

pub(crate) fn food_source_str(v: FoodSource) -> &'static str {
    match v {
        FoodSource::Builtin => "builtin",
        FoodSource::Manual => "manual",
        FoodSource::AiSaved => "ai_saved",
    }
}

pub(crate) fn decode_food_source(idx: usize, raw: &str) -> rusqlite::Result<FoodSource> {
    decode_enum(idx, raw, |s| match s {
        "builtin" => Some(FoodSource::Builtin),
        "manual" => Some(FoodSource::Manual),
        "ai_saved" => Some(FoodSource::AiSaved),
        _ => None,
    })
}

pub(crate) fn exercise_source_str(v: ExerciseSource) -> &'static str {
    match v {
        ExerciseSource::Manual => "manual",
        ExerciseSource::WatchManual => "watch_manual",
        ExerciseSource::MetFormula => "met_formula",
        ExerciseSource::AiEstimate => "ai_estimate",
    }
}

pub(crate) fn decode_exercise_source(idx: usize, raw: &str) -> rusqlite::Result<ExerciseSource> {
    decode_enum(idx, raw, |s| match s {
        "manual" => Some(ExerciseSource::Manual),
        "watch_manual" => Some(ExerciseSource::WatchManual),
        "met_formula" => Some(ExerciseSource::MetFormula),
        "ai_estimate" => Some(ExerciseSource::AiEstimate),
        _ => None,
    })
}

pub(crate) fn decode_meal_type(idx: usize, raw: &str) -> rusqlite::Result<MealType> {
    decode_enum(idx, raw, MealType::parse_str)
}
