#![allow(clippy::unwrap_used, clippy::expect_used)]

use super::*;
use chrono::NaiveDate;
use std::collections::HashSet;

fn date(s: &str) -> NaiveDate {
    s.parse().unwrap()
}

fn weight(date: &str, weight_kg: f64) -> WeightLog {
    WeightLog {
        id: String::new(),
        user_id: String::new(),
        date: date.into(),
        weight_kg,
        body_fat_pct: None,
        note: None,
        created_at: String::new(),
    }
}

fn profile() -> UserProfile {
    UserProfile {
        user_id: String::new(),
        sex: Sex::Male,
        birth_year: 1996,
        height_cm: 180.0,
        activity_level: ActivityLevel::Sedentary,
        start_weight_kg: 80.0,
        target_weight_kg: 75.0,
        target_date: "2026-05-01".into(),
        custom_daily_kcal: None,
        adaptive_enabled: false,
        updated_at: String::new(),
    }
}

fn intake(date: &str, kcal: f64) -> DailyIntakePoint {
    DailyIntakePoint {
        date: date.into(),
        intake_kcal: kcal,
        exercise_kcal: 300.0,
    }
}

fn samples(n: i32, slope: f64, kcal: f64) -> (Vec<WeightLog>, Vec<DailyIntakePoint>) {
    (0..n)
        .map(|ago| {
            let day = format!("2026-01-{:02}", 21 - ago);
            (
                weight(&day, 80.0 - slope * f64::from(ago)),
                intake(&day, kcal),
            )
        })
        .unzip()
}

fn adaptive(weights: &[WeightLog], meals: &[DailyIntakePoint]) -> PlanSummary {
    let p = UserProfile {
        adaptive_enabled: true,
        ..profile()
    };
    calculate_plan_summary(&p, date("2026-01-21"), weights, meals)
}

#[test]
fn meal_and_ai_use_same_grams_and_recompute_stale_totals() {
    let input = MealItemInput {
        name: "  米饭 ".into(),
        grams: 150.0,
        kcal_per_100g: 116.0,
        protein_per_100g: 2.6,
        carbs_per_100g: 25.8,
        fat_per_100g: 0.4,
    };
    let item = input.into_meal_item();
    assert_eq!(item.name, "米饭");
    let expected = Nutrition {
        kcal: 174.0,
        protein_g: 3.9,
        carbs_g: 38.7,
        fat_g: 0.6,
    };
    assert_eq!(item.nutrition, expected);
    let dish = AnalyzedDish {
        name: item.name.clone(),
        estimated_grams: item.grams,
        kcal_per_100g: item.kcal_per_100g,
        protein_per_100g: item.protein_per_100g,
        carbs_per_100g: item.carbs_per_100g,
        fat_per_100g: item.fat_per_100g,
        confidence: Default::default(),
        notes: Default::default(),
        nutrition: Nutrition::default(),
    };
    let mut ai = AiFoodAnalysisResult {
        dishes: vec![dish.clone(), dish],
        total_nutrition: expected,
        overall_note: String::new(),
        model_used: String::new(),
    };
    ai.recompute_totals();
    assert_eq!(ai.dishes[0].nutrition, expected);
    assert_eq!(ai.total_nutrition, sum_meal_items(&[item.clone(), item]));
    ai.dishes[0].estimated_grams = -10.0;
    ai.recompute_totals();
    assert_eq!(ai.total_nutrition, expected);
    assert_eq!(expected.scale(-1.0), Nutrition::default());
}

#[test]
fn trend_ignores_invalid_values_and_impossible_dates() {
    let logs = [
        weight("2026-02-29", 80.0),
        weight("bad", 80.0),
        weight("2026-01-02", f64::NAN),
        weight("2026-1-1", 80.0),
        weight("2026- 1-01", 80.0),
        weight("2026-01-01", 0.0),
    ];
    assert_eq!(
        compute_weight_trend(&logs),
        (vec![], WeightTrendSummary::default())
    );
    let (_, summary) = compute_weight_trend(&[weight("2024-02-29", 72.0)]);
    assert_eq!(summary.latest_ewma_kg, Some(72.0));
    assert_eq!(summary.delta_7d_kg, None);
    assert_eq!(summary.slope_kg_per_week, None);
}

#[test]
fn ewma_sorts_and_decays_across_calendar_gaps_without_rounding() {
    let (points, summary) = compute_weight_trend(&[
        weight("2026-01-04", 78.0),
        weight("2025-12-31", 80.0),
        weight("2026-01-01", 79.0),
    ]);
    assert_eq!(points[0].date, "2025-12-31");
    assert_eq!(points[0].ewma_kg, 80.0);
    assert_eq!(points[1].ewma_kg, 79.75);
    assert_eq!(points[2].ewma_kg, 78.0 + 1.75 * 0.75_f64.powi(3));
    assert_eq!(summary.latest_ewma_kg, Some(points[2].ewma_kg));
    assert_eq!(summary.latest_kg, Some(78.0));
    assert_eq!(summary.latest_date.as_deref(), Some("2026-01-04"));
}

#[test]
fn deltas_use_closest_eligible_measurement_and_slope_only_last_21_days() {
    let (_, summary) = compute_weight_trend(&[
        weight("2025-12-30", 90.0),
        weight("2026-01-01", 84.0),
        weight("2026-01-10", 60.0),
        weight("2026-01-23", 81.0),
        weight("2026-01-25", 80.75),
        weight("2026-01-31", 80.0),
    ]);
    assert_eq!(summary.delta_30d_kg, Some(-4.0));
    assert_eq!(summary.delta_7d_kg, Some(-1.0));
    assert_eq!(summary.slope_kg_per_week, Some(-0.875));
}

#[test]
fn slope_handles_ties_nonfinite_samples_and_even_median() {
    assert_eq!(theil_sen_slope_kg_per_day(&[]), None);
    assert_eq!(
        theil_sen_slope_kg_per_day(&[(1, 1.0), (1, 3.0), (2, f64::NAN)]),
        None
    );
    assert_eq!(
        theil_sen_slope_kg_per_day(&[(3, 9.0), (1, 1.0), (1, 3.0)]),
        Some(3.5)
    );
    assert_eq!(
        theil_sen_slope_kg_per_day(&[(i64::MIN, 1.0), (i64::MAX, 1.0)]),
        Some(0.0)
    );
}

#[test]
fn mifflin_and_activity_coefficients_round_to_nearest_kcal() {
    assert_eq!(calculate_bmr(Sex::Male, 80.0, 180.0, 30), 1780);
    assert_eq!(calculate_bmr(Sex::Female, 80.0, 180.0, 30), 1614);
    assert_eq!(calculate_bmr(Sex::Female, 60.0, 166.0, 30), 1327);
    for (level, expected) in [
        (ActivityLevel::Sedentary, 1200),
        (ActivityLevel::Light, 1375),
        (ActivityLevel::Moderate, 1550),
        (ActivityLevel::Active, 1725),
    ] {
        assert_eq!(calculate_formula_tdee(1000, level), expected);
    }
}

#[test]
fn plan_uses_latest_valid_measurement_as_of_today() {
    let p = calculate_plan_summary(
        &profile(),
        date("2026-01-21"),
        &[
            weight("2026-01-20", 78.0),
            weight("2026-01-01", 76.0),
            weight("bad", 65.0),
            weight("2026-01-22", 88.0),
        ],
        &[],
    );
    assert_eq!(p.current_weight_kg, 78.0);
    assert_eq!(p.bmr_kcal, 1760);
    assert_eq!(p.remaining_kg, 3.0);
    assert_eq!(p.days_remaining, 100);
    assert_eq!(p.adaptive_status, AdaptiveStatus::Disabled);
    assert_eq!(p.effective_tdee_kcal, 2112);
    assert_eq!(p.recommended_daily_kcal, 1881);
    assert_eq!(p.daily_deficit_kcal, 231);
    assert_eq!(p.planned_weekly_rate_kg, 0.2);
    assert_eq!(p.estimated_goal_date.as_deref(), Some("2026-05-01"));
    assert!(!p.safety_floor_applied);
}

#[test]
fn manual_target_respects_both_sex_floors_and_bmr() {
    for (sex, kg, floor) in [
        (Sex::Male, 45.0, 1400),
        (Sex::Female, 45.0, 1200),
        (Sex::Male, 80.0, 1780),
    ] {
        let mut user = profile();
        user.sex = sex;
        user.start_weight_kg = kg;
        if kg < 50.0 {
            user.height_cm = 150.0;
        }
        for requested in [500, floor, floor + 100] {
            user.custom_daily_kcal = Some(requested);
            let p = calculate_plan_summary(&user, date("2026-01-21"), &[], &[]);
            assert_eq!(p.current_weight_kg, kg);
            assert_eq!(p.recommended_daily_kcal, requested.max(floor));
            assert_eq!(p.safety_floor_applied, requested < floor);
        }
    }
}

#[test]
fn expired_or_invalid_deadline_never_divides_by_zero() {
    for (deadline, days) in [("2026-01-20", -1), ("2026-01-21", 0), ("invalid", 0)] {
        let user = UserProfile {
            target_date: deadline.into(),
            ..profile()
        };
        let p = calculate_plan_summary(&user, date("2026-01-21"), &[], &[]);
        assert_eq!(p.days_remaining, days);
        assert!(p.safety_floor_applied);
        assert_eq!(p.recommended_daily_kcal, p.bmr_kcal);
        assert_eq!(p.estimated_goal_date.as_deref(), Some("2026-05-10"));
    }
}

#[test]
fn goal_date_for_surplus_and_already_met_target() {
    let mut user = profile();
    user.custom_daily_kcal = Some(2400);
    let today = date("2026-01-21");
    assert_eq!(
        calculate_plan_summary(&user, today, &[], &[]).estimated_goal_date,
        None
    );
    for target in [80.0, 81.0] {
        user.target_weight_kg = target;
        assert_eq!(
            calculate_plan_summary(&user, today, &[], &[]).estimated_goal_date,
            Some(today.to_string())
        );
    }
}

#[test]
fn aggressive_warning_is_strictly_above_one_after_rounding() {
    let mut user = profile();
    user.activity_level = ActivityLevel::Active;
    for (target, rate, warning) in [(1971, 1.0, false), (1800, 1.2, true)] {
        user.custom_daily_kcal = Some(target);
        let p = calculate_plan_summary(&user, date("2026-01-21"), &[], &[]);
        assert_eq!(p.planned_weekly_rate_kg, rate);
        assert_eq!(p.aggressive_rate_warning, warning);
    }
}

#[test]
fn collecting_counts_only_unique_valid_snapshots_in_calendar_window() {
    let (mut weights, mut meals) = samples(6, 0.0, 2100.0);
    weights.extend([
        weight("2026-01-21", 80.0),
        weight("2025-12-31", 80.0),
        weight("2026-01-22", 70.0),
        weight("bad", 90.0),
    ]);
    meals.extend([
        intake("2026-01-21", 2200.0),
        intake("2026-01-01", 1800.0),
        intake("2026-01-12", 0.0),
        intake("bad", 1.0),
        intake("2026-01-10", f64::NAN),
        intake("2026-01-22", 800.0),
        intake("2025-12-31", 2400.0),
    ]);
    let p = adaptive(&weights, &meals);
    assert_eq!(p.effective_tdee_kcal, p.formula_tdee_kcal);
    assert_eq!(p.adaptive_tdee_kcal, None);
    assert!(matches!(p.adaptive_status, AdaptiveStatus::Collecting {
        span_days:21, weigh_in_days:6, intake_days:7, required_span_days:14, required_weigh_ins:7,
        required_intake_days:10, ref message
    } if message.contains("6/7") && message.contains("7/10")));
    assert!(matches!(
        adaptive(&[], &[]).adaptive_status,
        AdaptiveStatus::Collecting { span_days: 0, .. }
    ));
}

#[test]
fn each_adaptive_threshold_is_required_and_span_combines_sources() {
    let (w, m) = samples(14, 0.0, 2100.0);
    for (weights, intakes) in [(&w[..6], &m[..]), (&w[..], &m[..9]), (&w[..13], &m[..13])] {
        assert!(matches!(
            adaptive(weights, intakes).adaptive_status,
            AdaptiveStatus::Collecting { .. }
        ));
    }
    let p = adaptive(&w[..7], &m[4..]);
    assert!(matches!(
        p.adaptive_status,
        AdaptiveStatus::Active {
            sample_days: 14,
            ..
        }
    ));
}

#[test]
fn plateau_averages_logged_days_once_without_subtracting_exercise() {
    let (w, mut m) = samples(14, 0.0, 2000.0);
    m.push(intake("2026-01-21", 2280.0));
    let p = adaptive(&w, &m);
    assert_eq!(p.adaptive_tdee_kcal, Some(2020));
    assert!(matches!(p.adaptive_status, AdaptiveStatus::Active {
        observed_tdee_kcal:2020, delta_vs_formula_kcal:-116, weight_slope_kg_per_week:0.0,
        avg_daily_intake_kcal:2020, sample_days:14, ref message
    } if message.contains("2020")));
}

#[test]
fn adaptive_loss_resists_one_extreme_weigh_in() {
    let (mut w, m) = samples(21, -0.05, 1900.0);
    let p = adaptive(&w, &m);
    assert_eq!(p.effective_tdee_kcal, 2285);
    assert_eq!(p.recommended_daily_kcal, 1900);
    assert!(
        matches!(p.adaptive_status, AdaptiveStatus::Active {weight_slope_kg_per_week, ..}
        if (weight_slope_kg_per_week + 0.35).abs()<1e-10)
    );
    w[8].weight_kg = 380.0;
    assert_eq!(adaptive(&w, &m).adaptive_tdee_kcal, Some(2285));
}

#[test]
fn adaptive_step_is_limited_in_both_directions() {
    for (slope, expected) in [(-0.2, 2436), (0.2, 1836)] {
        let (w, m) = samples(14, slope, 2100.0);
        assert_eq!(adaptive(&w, &m).adaptive_tdee_kcal, Some(expected));
    }
}

#[test]
fn adaptive_obeys_absolute_physiological_limits() {
    for (kg, sex, height, activity, intake, expected) in [
        (
            40.0,
            Sex::Female,
            150.0,
            ActivityLevel::Sedentary,
            600.0,
            1000,
        ),
        (150.0, Sex::Male, 185.0, ActivityLevel::Active, 5500.0, 4500),
    ] {
        let (mut w, m) = samples(14, 0.0, intake);
        for log in &mut w {
            log.weight_kg = kg;
        }
        let user = UserProfile {
            sex,
            height_cm: height,
            activity_level: activity,
            adaptive_enabled: true,
            ..profile()
        };
        let plan = calculate_plan_summary(&user, date("2026-01-21"), &w, &m);
        assert_eq!(plan.adaptive_tdee_kcal, Some(expected));
    }
}

#[test]
fn food_catalogue_is_complete_unique_and_searchable() {
    let mut names = HashSet::new();
    let mut ids = HashSet::new();
    let mut categories = HashSet::new();
    assert!(BUILTIN_FOODS.len() >= 190);
    for f in BUILTIN_FOODS {
        assert!(names.insert(f.name) && ids.insert(f.id));
        categories.insert(f.category);
        assert!(f.default_grams > 0.0 && !f.unit_label.is_empty());
        assert!((0.0..=900.0).contains(&f.kcal_per_100g));
        for grams in [f.protein_per_100g, f.carbs_per_100g, f.fat_per_100g] {
            assert!((0.0..=100.0).contains(&grams));
        }
        assert!(f.aliases.split_whitespace().any(|alias| alias.is_ascii()));
        assert_eq!(search_builtin_foods(f.name, 1), vec![f]);
    }
    assert_eq!(
        categories,
        HashSet::from([
            "主食",
            "蛋奶豆制品",
            "肉禽蛋海鲜",
            "食堂小碗菜",
            "蔬菜菌菇",
            "水果",
            "饮品咖啡",
            "坚果零食"
        ])
    );
}

#[test]
fn food_search_ranks_chinese_aliases_pinyin_and_initials() {
    for (query, expected) in [
        ("鸡蛋", "鸡蛋"),
        ("西红柿炒鸡蛋", "番茄炒蛋"),
        ("  Mi FAN ", "米饭"),
        ("jixiong", "鸡胸肉"),
        ("G B J D", "宫保鸡丁"),
        ("咖啡", "美式咖啡"),
        ("rousi", "鱼香肉丝"),
    ] {
        let found = search_builtin_foods(query, 1);
        assert_eq!(found.first().map(|f| f.name), Some(expected), "{query}");
    }
    assert!(search_builtin_foods("蛋", 0).is_empty());
    assert!(search_builtin_foods("不存在的菜名", 10).is_empty());
    assert_eq!(
        search_builtin_foods("  ", 3),
        BUILTIN_FOODS.iter().take(3).collect::<Vec<_>>()
    );
    assert_eq!(search_builtin_foods("食堂小碗菜", 5).len(), 5);
    assert_eq!(
        search_builtin_foods("鸡", 4),
        search_builtin_foods("鸡", 20)[..4]
    );
}

#[test]
fn exercise_presets_are_unique_and_resolve_by_id_and_chinese_name() {
    assert!(EXERCISE_PRESETS.len() >= 32);
    let mut ids = HashSet::new();
    let mut names = HashSet::new();
    for p in EXERCISE_PRESETS {
        assert!(ids.insert(p.id) && names.insert(p.name));
        assert!(p.met > 0.0 && !p.category.is_empty());
        assert_eq!(find_exercise_preset(p.id), Some(p));
        assert_eq!(find_exercise_preset(p.name), Some(p));
    }
    assert_eq!(
        find_exercise_preset(" HIIT "),
        find_exercise_preset("高强度间歇训练")
    );
    assert_eq!(find_exercise_preset("不存在的运动"), None);
}

#[test]
fn met_energy_scales_with_duration_and_weight() {
    assert_eq!(calculate_met_kcal(4.3, 70.0, 30), 150.5);
    assert_eq!(calculate_met_kcal(5.0, 60.0, 90), 450.0);
    assert_eq!(calculate_met_kcal(5.0, 60.0, -1), 0.0);
    assert_eq!(calculate_met_kcal(-2.0, 60.0, 40), 0.0);
    assert_eq!(calculate_met_kcal(5.0, f64::NAN, 30), 0.0);
}

#[test]
fn adaptive_progress_and_estimates_keep_their_wire_fields() {
    let collecting = serde_json::to_value(adaptive(&[], &[])).unwrap();
    assert_eq!(collecting["adaptive_status"]["state"], "collecting");
    assert_eq!(collecting["adaptive_status"]["required_span_days"], 14);
    assert_eq!(collecting["adaptive_status"]["required_weigh_ins"], 7);
    assert_eq!(collecting["adaptive_status"]["required_intake_days"], 10);
    assert!(collecting["adaptive_tdee_kcal"].is_null());
    let (weights, meals) = samples(14, 0.0, 2100.0);
    let plan = adaptive(&weights, &meals);
    let active = serde_json::to_value(&plan).unwrap();
    assert_eq!(active["adaptive_status"]["state"], "active");
    assert_eq!(active["adaptive_status"]["observed_tdee_kcal"], 2100);
    assert_eq!(serde_json::from_value::<PlanSummary>(active).unwrap(), plan);
}
