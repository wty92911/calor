//! Daily calorie targets and feedback from the most recent 21 calendar days.

use std::collections::BTreeMap;

use chrono::{Datelike, Days, NaiveDate};

use crate::weight::{WINDOW_DAYS, parse_date, valid_weights};
use crate::{
    ActivityLevel, AdaptiveStatus, DailyIntakePoint, PlanSummary, Sex, UserProfile, WeightLog,
    round1, theil_sen_slope_kg_per_day,
};

const KCAL_PER_KG: f64 = 7700.0;
const MIN_SPAN: usize = 14;
const MIN_WEIGHTS: usize = 7;
const MIN_INTAKES: usize = 10;

/// Mifflin-St Jeor resting expenditure in kcal/day.
#[must_use]
pub fn calculate_bmr(sex: Sex, weight_kg: f64, height_cm: f64, age_years: i32) -> i32 {
    let offset = match sex {
        Sex::Male => 5.0,
        Sex::Female => -161.0,
    };
    (10.0 * weight_kg + 6.25 * height_cm - 5.0 * f64::from(age_years) + offset).round() as i32
}

#[must_use]
pub fn calculate_formula_tdee(bmr_kcal: i32, activity: ActivityLevel) -> i32 {
    (f64::from(bmr_kcal) * activity.multiplier()).round() as i32
}

fn adaptive_status(
    today: NaiveDate,
    weights: &[WeightLog],
    intakes: &[DailyIntakePoint],
    formula: i32,
) -> AdaptiveStatus {
    // Both inputs represent daily snapshots. A later valid entry for the same
    // day replaces the earlier one, so it cannot bias either estimate.
    let in_window = |date: NaiveDate| {
        let ago = (today - date).num_days();
        (0..WINDOW_DAYS).contains(&ago).then_some(-ago)
    };
    let weigh_ins: BTreeMap<_, _> = valid_weights(weights)
        .filter_map(|(date, kg)| Some((in_window(date)?, kg)))
        .collect();
    let meals: BTreeMap<_, _> = intakes
        .iter()
        .filter(|p| p.intake_kcal.is_finite() && p.intake_kcal > 0.0)
        .filter_map(|p| Some((in_window(parse_date(&p.date)?)?, p.intake_kcal)))
        .collect();
    let days = weigh_ins.keys().chain(meals.keys());
    let span_days = match (days.clone().min(), days.max()) {
        (Some(first), Some(last)) => (last - first + 1) as usize,
        _ => 0,
    };
    let weigh_in_days = weigh_ins.len();
    let intake_days = meals.len();
    let collecting = || AdaptiveStatus::Collecting {
        span_days,
        weigh_in_days,
        intake_days,
        required_span_days: MIN_SPAN,
        required_weigh_ins: MIN_WEIGHTS,
        required_intake_days: MIN_INTAKES,
        message: format!(
            "近 {WINDOW_DAYS} 天记录跨度 {span_days}/{MIN_SPAN} 天，称重 {weigh_in_days}/{MIN_WEIGHTS} 天，饮食 {intake_days}/{MIN_INTAKES} 天。数据收集期间使用公式估算。"
        ),
    };
    if span_days < MIN_SPAN || weigh_in_days < MIN_WEIGHTS || intake_days < MIN_INTAKES {
        return collecting();
    }
    let points: Vec<_> = weigh_ins.into_iter().collect();
    let Some(slope) = theil_sen_slope_kg_per_day(&points) else {
        return collecting();
    };
    let avg = meals.values().sum::<f64>() / intake_days as f64;
    let raw = avg - slope * KCAL_PER_KG;
    let baseline = f64::from(formula);
    let observed = raw
        .clamp(baseline - 300.0, baseline + 300.0)
        .clamp(1000.0, 4500.0)
        .round() as i32;
    let delta = observed.saturating_sub(formula);
    let weekly = slope * 7.0;
    AdaptiveStatus::Active {
        observed_tdee_kcal: observed,
        delta_vs_formula_kcal: delta,
        weight_slope_kg_per_week: weekly,
        avg_daily_intake_kcal: avg.round() as i32,
        sample_days: span_days,
        message: format!(
            "记录跨度 {span_days} 天，称重 {weigh_in_days} 天，饮食 {intake_days} 天。日均摄入 {avg:.0} 千卡，体重每周变化 {weekly:+.2} 公斤，估算日消耗 {observed} 千卡（较公式 {delta:+} 千卡）。"
        ),
    }
}

/// Compute a plan as of `today`. Future logs are excluded. An invalid
/// deadline is treated as today, with at least one day for deficit math.
#[must_use]
pub fn calculate_plan_summary(
    profile: &UserProfile,
    today: NaiveDate,
    weights: &[WeightLog],
    intakes: &[DailyIntakePoint],
) -> PlanSummary {
    let current_weight_kg = valid_weights(weights)
        .filter(|&(date, _)| date <= today)
        .max_by_key(|&(date, _)| date)
        .map_or(profile.start_weight_kg, |(_, kg)| kg);
    let age = today.year().saturating_sub(profile.birth_year);
    let bmr_kcal = calculate_bmr(profile.sex, current_weight_kg, profile.height_cm, age);
    let formula_tdee_kcal = calculate_formula_tdee(bmr_kcal, profile.activity_level);
    let adaptive_status = if profile.adaptive_enabled {
        adaptive_status(today, weights, intakes, formula_tdee_kcal)
    } else {
        AdaptiveStatus::Disabled
    };
    let (adaptive_tdee_kcal, effective_tdee_kcal) = match adaptive_status {
        AdaptiveStatus::Active {
            observed_tdee_kcal, ..
        } => (Some(observed_tdee_kcal), observed_tdee_kcal),
        _ => (None, formula_tdee_kcal),
    };
    let difference = current_weight_kg - profile.target_weight_kg;
    let remaining_kg = round1(difference);
    let days_remaining =
        parse_date(&profile.target_date).map_or(0, |date| (date - today).num_days());
    let raw_target = match profile.custom_daily_kcal {
        Some(target) => target,
        None => {
            let deficit = (difference * KCAL_PER_KG / days_remaining.max(1) as f64).round() as i32;
            effective_tdee_kcal.saturating_sub(deficit)
        }
    };
    let floor = bmr_kcal.max(match profile.sex {
        Sex::Female => 1200,
        Sex::Male => 1400,
    });
    let recommended_daily_kcal = raw_target.max(floor);
    let daily_deficit_kcal = effective_tdee_kcal.saturating_sub(recommended_daily_kcal);
    let planned_weekly_rate_kg = round1(f64::from(daily_deficit_kcal) * 7.0 / KCAL_PER_KG);
    let estimated_goal_date = if remaining_kg <= 0.0 {
        Some(today.to_string())
    } else if daily_deficit_kcal > 0 {
        let days = (remaining_kg * KCAL_PER_KG / f64::from(daily_deficit_kcal)).ceil();
        today
            .checked_add_days(Days::new(days as u64))
            .map(|day| day.to_string())
    } else {
        None
    };
    PlanSummary {
        current_weight_kg,
        target_weight_kg: profile.target_weight_kg,
        remaining_kg,
        days_remaining,
        bmr_kcal,
        formula_tdee_kcal,
        adaptive_tdee_kcal,
        effective_tdee_kcal,
        recommended_daily_kcal,
        daily_deficit_kcal,
        planned_weekly_rate_kg,
        safety_floor_applied: raw_target < floor,
        aggressive_rate_warning: planned_weekly_rate_kg > 1.0,
        estimated_goal_date,
        adaptive_status,
    }
}
