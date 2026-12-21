//! Idempotent demo data seeder for local preview (`calor serve --demo`).

use cal_core::{
    ActivityLevel, ExerciseSource, FoodSource, MealItemInput, MealType, Sex, UserProfile, UserRole,
};
use cal_store::{NewExercise, NewFood, NewMeal, NewTemplate, NewUser, Store};
use chrono::{Duration, Local};

use crate::auth;

/// Populate a fresh (empty) database with 18 days of realistic household telemetry so every
/// chart, the 7-day EWMA curve, 14-day Adaptive TDEE, canteen templates, and household strip
/// can be previewed immediately.
pub async fn seed_demo_if_empty(store: &Store, params: argon2::Params) -> Result<bool, String> {
    let existing = store
        .count_users()
        .map_err(|e| format!("检查用户数失败：{e}"))?;
    if existing > 0 {
        return Ok(false);
    }

    let today = Local::now().date_naive();
    let hash = auth::hash_password("demo1234".to_string(), params)
        .await
        .map_err(|e| format!("生成演示密码哈希失败：{e:?}"))?;

    let alex = store
        .create_user(&NewUser {
            username: "alex".into(),
            display_name: "Alex".into(),
            password_hash: hash.clone(),
            role: UserRole::Admin,
        })
        .map_err(|e| format!("创建演示管理员失败：{e}"))?;

    let lin = store
        .create_user(&NewUser {
            username: "lin".into(),
            display_name: "Lin".into(),
            password_hash: hash,
            role: UserRole::Member,
        })
        .map_err(|e| format!("创建演示伴侣账号失败：{e}"))?;

    let target_date = (today + Duration::days(60)).format("%Y-%m-%d").to_string();

    store
        .upsert_profile(&UserProfile {
            user_id: alex.id.clone(),
            sex: Sex::Male,
            birth_year: 1994,
            height_cm: 176.0,
            activity_level: ActivityLevel::Light,
            start_weight_kg: 75.4,
            target_weight_kg: 70.0,
            target_date: target_date.clone(),
            custom_daily_kcal: None,
            adaptive_enabled: true,
            updated_at: String::new(),
        })
        .map_err(|e| format!("写入 Alex 档案失败：{e}"))?;

    store
        .upsert_profile(&UserProfile {
            user_id: lin.id.clone(),
            sex: Sex::Female,
            birth_year: 1995,
            height_cm: 164.0,
            activity_level: ActivityLevel::Light,
            start_weight_kg: 55.2,
            target_weight_kg: 52.0,
            target_date,
            custom_daily_kcal: None,
            adaptive_enabled: true,
            updated_at: String::new(),
        })
        .map_err(|e| format!("写入 Lin 档案失败：{e}"))?;

    // Personal frequent foods for Alex (canteen + breakfast + fruits)
    let personal_foods = [
        (
            "水煮蛋",
            "蛋奶豆制品",
            "个",
            50.0,
            144.0,
            13.3,
            2.8,
            8.8,
            true,
        ),
        (
            "脱脂牛奶",
            "蛋奶豆制品",
            "盒",
            200.0,
            34.0,
            3.4,
            5.0,
            0.1,
            true,
        ),
        ("全麦面包", "主食", "片", 35.0, 246.0, 9.0, 44.0, 3.5, true),
        ("紫米饭", "主食", "小碗", 200.0, 120.0, 3.0, 25.0, 0.9, true),
        (
            "食堂蒜蓉西兰花",
            "食堂小碗菜",
            "小碗",
            150.0,
            77.0,
            4.0,
            5.2,
            4.5,
            true,
        ),
        (
            "食堂番茄炒蛋",
            "食堂小碗菜",
            "小碗",
            150.0,
            106.0,
            5.8,
            5.5,
            6.8,
            true,
        ),
        (
            "食堂洋葱炒牛肉",
            "食堂小碗菜",
            "小碗",
            150.0,
            158.0,
            14.0,
            6.0,
            8.7,
            false,
        ),
        ("蓝莓", "水果", "盒", 125.0, 57.0, 0.7, 14.5, 0.3, false),
        ("车厘子", "水果", "份", 100.0, 63.0, 1.1, 16.0, 0.2, false),
        ("大橘子", "水果", "个", 160.0, 46.0, 0.8, 10.8, 0.2, false),
    ];

    let mut food_ids = Vec::new();
    for (name, cat, unit, g, kcal, p, c, f, fav) in personal_foods {
        let created = store
            .create_food(
                &alex.id,
                &NewFood {
                    name: name.into(),
                    category: Some(cat.into()),
                    unit_label: Some(unit.into()),
                    default_grams: g,
                    kcal_per_100g: kcal,
                    protein_per_100g: p,
                    carbs_per_100g: c,
                    fat_per_100g: f,
                    is_favorite: fav,
                    photo_path: None,
                    source: FoodSource::Manual,
                },
            )
            .map_err(|e| format!("写入常吃菜失败：{e}"))?;
        food_ids.push(created.id);
    }

    // Starter & canteen templates
    let breakfast_items = vec![
        MealItemInput {
            name: "水煮蛋".into(),
            grams: 100.0,
            kcal_per_100g: 144.0,
            protein_per_100g: 13.3,
            carbs_per_100g: 2.8,
            fat_per_100g: 8.8,
        },
        MealItemInput {
            name: "脱脂牛奶".into(),
            grams: 200.0,
            kcal_per_100g: 34.0,
            protein_per_100g: 3.4,
            carbs_per_100g: 5.0,
            fat_per_100g: 0.1,
        },
        MealItemInput {
            name: "全麦面包".into(),
            grams: 35.0,
            kcal_per_100g: 246.0,
            protein_per_100g: 9.0,
            carbs_per_100g: 44.0,
            fat_per_100g: 3.5,
        },
    ];
    let partner_breakfast_items = breakfast_items[..2].to_vec();

    let lunch_items = vec![
        MealItemInput {
            name: "紫米饭".into(),
            grams: 150.0,
            kcal_per_100g: 120.0,
            protein_per_100g: 3.0,
            carbs_per_100g: 25.0,
            fat_per_100g: 0.9,
        },
        MealItemInput {
            name: "食堂洋葱炒牛肉".into(),
            grams: 150.0,
            kcal_per_100g: 158.0,
            protein_per_100g: 14.0,
            carbs_per_100g: 6.0,
            fat_per_100g: 8.7,
        },
        MealItemInput {
            name: "食堂蒜蓉西兰花".into(),
            grams: 150.0,
            kcal_per_100g: 77.0,
            protein_per_100g: 4.0,
            carbs_per_100g: 5.2,
            fat_per_100g: 4.5,
        },
    ];

    let bf_tpl = store
        .create_template(
            &alex.id,
            &NewTemplate {
                name: "固定早餐（含全麦面包）".into(),
                note: Some("2个水煮蛋 + 200ml脱脂牛奶 + 1片全麦面包".into()),
                items: breakfast_items.clone(),
            },
        )
        .map_err(|e| format!("创建早餐模板失败：{e}"))?;

    let _ = store.create_template(
        &alex.id,
        &NewTemplate {
            name: "固定早餐（无面包）".into(),
            note: Some("2个水煮蛋 + 200ml脱脂牛奶".into()),
            items: partner_breakfast_items.clone(),
        },
    );

    let lunch_tpl = store
        .create_template(
            &alex.id,
            &NewTemplate {
                name: "食堂午餐（紫米饭+2小碗菜）".into(),
                note: Some("紫米饭吃 0.75 碗 + 牛肉 + 西兰花".into()),
                items: lunch_items.clone(),
            },
        )
        .map_err(|e| format!("创建午餐模板失败：{e}"))?;

    let _ = store.create_template(
        &lin.id,
        &NewTemplate {
            name: "固定早餐（无面包）".into(),
            note: Some("2个水煮蛋 + 200ml脱脂牛奶".into()),
            items: partner_breakfast_items.clone(),
        },
    );

    // 18 days of weight + meals + exercises so 7d EWMA and 14d Adaptive TDEE are active
    let weights_kg: [f64; 18] = [
        75.4, 75.2, 75.3, 75.0, 74.9, 75.1, 74.7, 74.6, 74.5, 74.7, 74.3, 74.2, 74.1, 74.0, 74.2,
        73.8, 73.7, 73.6,
    ];

    for (idx, weight) in weights_kg.iter().enumerate() {
        let days_ago = (weights_kg.len() - 1 - idx) as i64;
        let date = (today - Duration::days(days_ago))
            .format("%Y-%m-%d")
            .to_string();

        let _ = store.upsert_weight(
            &alex.id,
            &date,
            *weight,
            Some(21.4 - idx as f64 * 0.08),
            None,
        );

        // Breakfast
        let _ = store.create_meal(
            &alex.id,
            &NewMeal {
                date: date.clone(),
                meal_type: MealType::Breakfast,
                note: Some("固定早餐（含全麦面包）".into()),
                photo_path: None,
                ai_prompt: None,
                items: breakfast_items.clone(),
                source_food_ids: food_ids[..3].to_vec(),
                source_template_id: Some(bf_tpl.id.clone()),
            },
        );

        // Lunch
        let _ = store.create_meal(
            &alex.id,
            &NewMeal {
                date: date.clone(),
                meal_type: MealType::Lunch,
                note: Some("食堂午餐".into()),
                photo_path: None,
                ai_prompt: None,
                items: lunch_items.clone(),
                source_food_ids: vec![],
                source_template_id: Some(lunch_tpl.id.clone()),
            },
        );

        // Past days include dinner + fruit so adaptive TDEE has complete intake (~1620-1740 kcal)
        if days_ago > 0 {
            let dinner_extra = if idx % 3 == 0 { 180.0 } else { 150.0 };
            let _ = store.create_meal(
                &alex.id,
                &NewMeal {
                    date: date.clone(),
                    meal_type: MealType::Dinner,
                    note: Some("晚餐轻食".into()),
                    photo_path: None,
                    ai_prompt: None,
                    items: vec![
                        MealItemInput {
                            name: "清蒸鲈鱼".into(),
                            grams: dinner_extra,
                            kcal_per_100g: 121.0,
                            protein_per_100g: 18.6,
                            carbs_per_100g: 1.4,
                            fat_per_100g: 4.5,
                        },
                        MealItemInput {
                            name: "杂粮饭".into(),
                            grams: 130.0,
                            kcal_per_100g: 118.0,
                            protein_per_100g: 3.1,
                            carbs_per_100g: 24.5,
                            fat_per_100g: 0.7,
                        },
                        MealItemInput {
                            name: "清炒时蔬".into(),
                            grams: 150.0,
                            kcal_per_100g: 65.0,
                            protein_per_100g: 2.0,
                            carbs_per_100g: 4.0,
                            fat_per_100g: 4.6,
                        },
                    ],
                    source_food_ids: vec![],
                    source_template_id: None,
                },
            );
        }

        // Afternoon fruit snack
        let fruit = match idx % 3 {
            0 => MealItemInput {
                name: "蓝莓".into(),
                grams: 125.0,
                kcal_per_100g: 57.0,
                protein_per_100g: 0.7,
                carbs_per_100g: 14.5,
                fat_per_100g: 0.3,
            },
            1 => MealItemInput {
                name: "车厘子".into(),
                grams: 100.0,
                kcal_per_100g: 63.0,
                protein_per_100g: 1.1,
                carbs_per_100g: 16.0,
                fat_per_100g: 0.2,
            },
            _ => MealItemInput {
                name: "大橘子".into(),
                grams: 160.0,
                kcal_per_100g: 46.0,
                protein_per_100g: 0.8,
                carbs_per_100g: 10.8,
                fat_per_100g: 0.2,
            },
        };
        let _ = store.create_meal(
            &alex.id,
            &NewMeal {
                date: date.clone(),
                meal_type: MealType::Snack,
                note: Some("下午水果".into()),
                photo_path: None,
                ai_prompt: None,
                items: vec![fruit],
                source_food_ids: vec![],
                source_template_id: None,
            },
        );

        // Exercises on alternating days + today
        if idx % 3 == 0 || days_ago == 0 {
            let (name, mins, kcal, src) = match idx % 3 {
                0 => ("爬楼梯", 25, 245.0, ExerciseSource::WatchManual),
                1 => ("力量训练", 45, 210.0, ExerciseSource::WatchManual),
                _ => ("椭圆机", 30, 185.0, ExerciseSource::MetFormula),
            };
            let _ = store.create_exercise(
                &alex.id,
                &NewExercise {
                    date: date.clone(),
                    name: name.into(),
                    duration_min: mins,
                    kcal,
                    source: src,
                    note: Some("演示记录".into()),
                },
            );
        }
    }

    // Partner Lin's recent streak & today activity for household strip
    for days_ago in (0..=5_i64).rev() {
        let date = (today - Duration::days(days_ago))
            .format("%Y-%m-%d")
            .to_string();
        let _ = store.upsert_weight(
            &lin.id,
            &date,
            54.8 - (5 - days_ago) as f64 * 0.1,
            None,
            None,
        );
        let _ = store.create_meal(
            &lin.id,
            &NewMeal {
                date: date.clone(),
                meal_type: MealType::Breakfast,
                note: Some("固定早餐（无面包）".into()),
                photo_path: None,
                ai_prompt: None,
                items: partner_breakfast_items.clone(),
                source_food_ids: vec![],
                source_template_id: None,
            },
        );
        let _ = store.create_meal(
            &lin.id,
            &NewMeal {
                date: date.clone(),
                meal_type: MealType::Lunch,
                note: Some("食堂小碗菜".into()),
                photo_path: None,
                ai_prompt: None,
                items: vec![
                    MealItemInput {
                        name: "番茄炒蛋".into(),
                        grams: 150.0,
                        kcal_per_100g: 106.0,
                        protein_per_100g: 5.8,
                        carbs_per_100g: 5.5,
                        fat_per_100g: 6.8,
                    },
                    MealItemInput {
                        name: "清炒时蔬".into(),
                        grams: 150.0,
                        kcal_per_100g: 65.0,
                        protein_per_100g: 2.0,
                        carbs_per_100g: 4.0,
                        fat_per_100g: 4.6,
                    },
                    MealItemInput {
                        name: "紫米饭".into(),
                        grams: 120.0,
                        kcal_per_100g: 120.0,
                        protein_per_100g: 3.0,
                        carbs_per_100g: 25.0,
                        fat_per_100g: 0.9,
                    },
                ],
                source_food_ids: vec![],
                source_template_id: None,
            },
        );
    }
    let today_str = today.format("%Y-%m-%d").to_string();
    let _ = store.create_exercise(
        &lin.id,
        &NewExercise {
            date: today_str.clone(),
            name: "椭圆机".into(),
            duration_min: 30,
            kcal: 145.0,
            source: ExerciseSource::WatchManual,
            note: None,
        },
    );
    let _ = store.upsert_cheer(&lin.id, &alex.id, &today_str, Some("今天状态不错"));

    Ok(true)
}
