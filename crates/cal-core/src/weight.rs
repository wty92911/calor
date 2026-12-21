//! Weight trends use calendar days, independent of input order and time zone.

use chrono::NaiveDate;

use crate::{WeightLog, WeightTrendPoint, WeightTrendSummary, round1};

pub(crate) const WINDOW_DAYS: i64 = 21;

pub(crate) fn parse_date(raw: &str) -> Option<NaiveDate> {
    if raw.len() != 10
        || !raw.bytes().enumerate().all(|(i, byte)| match i {
            4 | 7 => byte == b'-',
            _ => byte.is_ascii_digit(),
        })
    {
        return None;
    }
    NaiveDate::parse_from_str(raw, "%Y-%m-%d").ok()
}

pub(crate) fn valid_weights(weights: &[WeightLog]) -> impl Iterator<Item = (NaiveDate, f64)> {
    weights.iter().filter_map(|log| {
        let kg = log.weight_kg;
        (kg.is_finite() && kg > 0.0).then_some((parse_date(&log.date)?, kg))
    })
}

/// Median of all finite pairwise slopes. Equal timestamps provide no slope.
#[must_use]
pub fn theil_sen_slope_kg_per_day(points: &[(i64, f64)]) -> Option<f64> {
    let mut slopes = Vec::new();
    let mut rest = points;
    while let Some((&(day, kg), tail)) = rest.split_first() {
        for &(other_day, other_kg) in tail {
            if other_day != day {
                let days = i128::from(other_day) - i128::from(day);
                let slope = (other_kg - kg) / days as f64;
                if slope.is_finite() {
                    slopes.push(slope);
                }
            }
        }
        rest = tail;
    }
    if slopes.is_empty() {
        return None;
    }
    let len = slopes.len();
    let (lower, middle, _) = slopes.select_nth_unstable_by(len / 2, f64::total_cmp);
    if len.is_multiple_of(2) {
        let left = lower.iter().copied().max_by(f64::total_cmp)?;
        Some(left.midpoint(*middle))
    } else {
        Some(*middle)
    }
}

/// Smooth valid weigh-ins without rounding intermediate values. Deltas use
/// measured weights at or before the cutoff, never an interpolated weight.
#[must_use]
pub fn compute_weight_trend(weights: &[WeightLog]) -> (Vec<WeightTrendPoint>, WeightTrendSummary) {
    let mut logs: Vec<_> = valid_weights(weights).collect();
    logs.sort_by_key(|&(day, _)| day);
    let Some(&(latest, latest_kg)) = logs.last() else {
        return (Vec::new(), WeightTrendSummary::default());
    };

    let mut points = Vec::with_capacity(logs.len());
    let mut previous: Option<NaiveDate> = None;
    let mut ewma = 0.0;
    for &(date, kg) in &logs {
        if let Some(last) = previous {
            let delta_days = (date - last).num_days();
            let alpha = 1.0 - (1.0 - 0.25_f64).powi(delta_days.max(1) as i32);
            ewma += alpha * (kg - ewma);
        } else {
            ewma = kg;
        }
        previous = Some(date);
        points.push(WeightTrendPoint {
            date: date.to_string(),
            weight_kg: kg,
            ewma_kg: ewma,
        });
    }
    let delta = |days| {
        logs.iter()
            .rev()
            .find(|&&(day, _)| (latest - day).num_days() >= days)
            .map(|&(_, kg)| round1(latest_kg - kg))
    };
    let recent: Vec<_> = logs
        .iter()
        .rev()
        .map(|&(day, kg)| ((day - latest).num_days(), kg))
        .take_while(|&(day, _)| day > -WINDOW_DAYS)
        .collect();
    let summary = WeightTrendSummary {
        latest_date: Some(latest.to_string()),
        latest_kg: Some(latest_kg),
        latest_ewma_kg: Some(ewma),
        delta_7d_kg: delta(7),
        delta_30d_kg: delta(30),
        slope_kg_per_week: theil_sen_slope_kg_per_day(&recent).map(|slope| slope * 7.0),
    };
    (points, summary)
}
