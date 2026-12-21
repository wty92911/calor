#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::time::Duration;

use cal_core::{
    ActivityLevel, ExerciseSource, FoodSource, MealItemInput, MealType, Sex, UserProfile, UserRole,
    UserSummary,
};
use chrono::Days;
use tempfile::TempDir;

use crate::*;

const TTL: Duration = Duration::from_secs(3600);
const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 1, 2, 3];
const JPEG: &[u8] = &[0xFF, 0xD8, 0xFF, 0xE0, 0, 1];
const DAY: &str = "2026-03-10";

fn open() -> (TempDir, Store) {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(dir.path()).unwrap();
    (dir, store)
}

fn new_user(username: &str, role: UserRole) -> NewUser {
    NewUser {
        username: username.into(),
        display_name: format!("{username} 昵称"),
        password_hash: "$argon2id$v=19$stub".into(),
        role,
    }
}

fn add_user(store: &Store, username: &str, role: UserRole) -> UserSummary {
    store.create_user(&new_user(username, role)).unwrap()
}

/// `(admin alice, member bob)`
fn two_users(store: &Store) -> (UserSummary, UserSummary) {
    (
        add_user(store, "alice", UserRole::Admin),
        add_user(store, "bob", UserRole::Member),
    )
}

fn token(n: u8) -> String {
    format!("{n:064x}")
}

fn item(name: &str, grams: f64, kcal: f64) -> MealItemInput {
    MealItemInput {
        name: name.into(),
        grams,
        kcal_per_100g: kcal,
        protein_per_100g: 10.0,
        carbs_per_100g: 20.0,
        fat_per_100g: 5.0,
    }
}

fn new_food(name: &str) -> NewFood {
    NewFood {
        name: name.into(),
        category: None,
        unit_label: None,
        default_grams: 150.0,
        kcal_per_100g: 120.0,
        protein_per_100g: 8.0,
        carbs_per_100g: 15.0,
        fat_per_100g: 3.0,
        is_favorite: false,
        photo_path: None,
        source: FoodSource::Manual,
    }
}

fn new_meal(date: &str, items: Vec<MealItemInput>) -> NewMeal {
    NewMeal {
        date: date.into(),
        meal_type: MealType::Lunch,
        note: None,
        photo_path: None,
        ai_prompt: None,
        items,
        source_food_ids: Vec::new(),
        source_template_id: None,
    }
}

fn new_template(name: &str) -> NewTemplate {
    NewTemplate {
        name: name.into(),
        note: None,
        items: vec![item("米饭", 200.0, 116.0), item("番茄炒蛋", 150.0, 86.0)],
    }
}

fn new_exercise(date: &str, name: &str, kcal: f64) -> NewExercise {
    NewExercise {
        date: date.into(),
        name: name.into(),
        duration_min: 30,
        kcal,
        source: ExerciseSource::Manual,
        note: None,
    }
}

fn profile_for(user_id: &str) -> UserProfile {
    UserProfile {
        user_id: user_id.into(),
        sex: Sex::Female,
        birth_year: 1992,
        height_cm: 165.04,
        activity_level: ActivityLevel::Light,
        start_weight_kg: 68.0,
        target_weight_kg: 58.0,
        target_date: "2027-06-30".into(),
        custom_daily_kcal: None,
        adaptive_enabled: true,
        updated_at: String::new(),
    }
}

#[track_caller]
fn assert_not_found<T: std::fmt::Debug>(result: Result<T, StoreError>) {
    assert!(
        matches!(result, Err(StoreError::NotFound(_))),
        "expected NotFound, got {result:?}"
    );
}

#[track_caller]
fn assert_invalid<T: std::fmt::Debug>(result: Result<T, StoreError>) {
    assert!(
        matches!(result, Err(StoreError::InvalidInput(_))),
        "expected InvalidInput, got {result:?}"
    );
}

#[track_caller]
fn assert_forbidden<T: std::fmt::Debug>(result: Result<T, StoreError>) {
    assert!(
        matches!(result, Err(StoreError::Forbidden(_))),
        "expected Forbidden, got {result:?}"
    );
}

#[track_caller]
fn assert_conflict<T: std::fmt::Debug>(result: Result<T, StoreError>) {
    assert!(
        matches!(result, Err(StoreError::Conflict(_))),
        "expected Conflict, got {result:?}"
    );
}

// ---------------------------------------------------------------------------
// Open, pragmas, migrations
// ---------------------------------------------------------------------------

#[test]
fn open_enables_wal_pragmas_and_migrations_are_idempotent() {
    let dir = tempfile::tempdir().unwrap();
    {
        let store = Store::open(dir.path()).unwrap();
        add_user(&store, "alice", UserRole::Admin);
    }
    let store = Store::open(dir.path()).unwrap();
    assert!(dir.path().join("calor.db").is_file());
    assert!(dir.path().join("photos").is_dir());
    assert_eq!(store.schema_version().unwrap(), SCHEMA_VERSION);
    assert_eq!(store.count_users().unwrap(), 1);

    crate::schema::migrate(&mut store.conn()).unwrap();
    let conn = store.conn();
    let mode: String = conn
        .query_row("PRAGMA journal_mode", [], |r| r.get(0))
        .unwrap();
    let foreign_keys: i64 = conn
        .query_row("PRAGMA foreign_keys", [], |r| r.get(0))
        .unwrap();
    let busy: i64 = conn
        .query_row("PRAGMA busy_timeout", [], |r| r.get(0))
        .unwrap();
    let applied: i64 = conn
        .query_row("SELECT COUNT(*) FROM schema_migrations", [], |r| r.get(0))
        .unwrap();
    assert_eq!(mode, "wal");
    assert_eq!(foreign_keys, 1);
    assert_eq!(busy, 5000);
    assert_eq!(applied, SCHEMA_VERSION);
}

#[test]
fn in_memory_store_works_and_shares_across_threads() {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open_in_memory(&dir.path().join("photos")).unwrap();
    let alice = add_user(&store, "alice", UserRole::Admin);
    std::thread::scope(|s| {
        for i in 0..8 {
            let store = &store;
            let user_id = alice.id.as_str();
            s.spawn(move || {
                for j in 0..10 {
                    store
                        .create_exercise(
                            user_id,
                            &new_exercise(DAY, &format!("跑步{i}-{j}"), 100.0),
                        )
                        .unwrap();
                }
            });
        }
    });
    assert_eq!(
        store.list_exercises_by_date(&alice.id, DAY).unwrap().len(),
        80
    );
}

// ---------------------------------------------------------------------------
// Users, sessions, invites
// ---------------------------------------------------------------------------

#[test]
fn usernames_are_unique_case_insensitively_and_hashes_stay_private() {
    let (_dir, store) = open();
    assert_eq!(store.count_users().unwrap(), 0);
    let alice = add_user(&store, "Alice", UserRole::Admin);
    assert_conflict(store.create_user(&new_user("alice", UserRole::Member)));
    assert_invalid(store.create_user(&new_user("has space", UserRole::Member)));

    let found = store
        .get_user_with_password_by_username("ALICE")
        .unwrap()
        .unwrap();
    assert_eq!(found.user, alice);
    assert_eq!(found.password_hash, "$argon2id$v=19$stub");
    assert!(!format!("{found:?}").contains("argon2id"));
    assert!(
        store
            .get_user_with_password_by_username("nobody")
            .unwrap()
            .is_none()
    );
    assert_eq!(
        store.get_user_by_id(&alice.id).unwrap(),
        Some(alice.clone())
    );

    let updated = store
        .update_user_privacy(
            &alice.id,
            &PrivacyUpdate {
                display_name: Some("  小A ".into()),
                share_daily_summary: None,
                share_weight_value: Some(true),
            },
        )
        .unwrap();
    assert_eq!(updated.display_name, "小A");
    assert!(updated.share_daily_summary);
    assert!(updated.share_weight_value);
    assert_not_found(store.update_user_privacy("missing", &PrivacyUpdate::default()));
    assert_eq!(store.list_users().unwrap(), vec![updated]);
}

#[test]
fn sessions_are_scoped_hashed_and_expire() {
    let (_dir, store) = open();
    let (alice, bob) = two_users(&store);
    let s1 = store
        .create_session(&alice.id, &token(1), Some("iPhone"), TTL)
        .unwrap();
    store
        .create_session(&alice.id, &token(2).to_uppercase(), Some("Mac"), TTL)
        .unwrap();
    let sb = store.create_session(&bob.id, &token(3), None, TTL).unwrap();

    let resolved = store.get_session_user(&token(2)).unwrap().unwrap();
    assert_eq!(resolved.user.id, alice.id);
    assert_eq!(resolved.session.device_label.as_deref(), Some("Mac"));
    assert!(store.get_session_user("not-a-hash").unwrap().is_none());
    assert_eq!(store.list_user_sessions(&alice.id).unwrap().len(), 2);

    assert_not_found(store.delete_session_by_id(&alice.id, &sb.id));
    assert!(store.get_session_user(&token(3)).unwrap().is_some());
    store.delete_session_by_id(&alice.id, &s1.id).unwrap();
    assert!(store.get_session_user(&token(1)).unwrap().is_none());
    assert!(store.delete_session_by_hash(&token(2)).unwrap());
    assert!(!store.delete_session_by_hash(&token(2)).unwrap());

    assert_conflict(store.create_session(&alice.id, &token(3), None, TTL));
    assert_not_found(store.create_session("ghost", &token(9), None, TTL));
    assert_invalid(store.create_session(&alice.id, &token(5), None, Duration::ZERO));
    assert_invalid(store.create_session(&alice.id, "plaintext-token", None, TTL));

    let short = Duration::from_millis(1);
    store
        .create_session(&alice.id, &token(4), None, short)
        .unwrap();
    store
        .create_session(&alice.id, &token(6), None, short)
        .unwrap();
    std::thread::sleep(Duration::from_millis(10));
    assert!(store.get_session_user(&token(4)).unwrap().is_none());
    assert!(store.list_user_sessions(&alice.id).unwrap().is_empty());
    assert_eq!(store.delete_expired_sessions().unwrap(), 1);
}

#[test]
fn invite_codes_are_admin_only_single_use_and_expire() {
    let (_dir, store) = open();
    let (admin, member) = two_users(&store);
    assert_forbidden(store.create_invite_code(&member.id, TTL));
    assert_not_found(store.create_invite_code("ghost", TTL));

    let invite = store.create_invite_code(&admin.id, TTL).unwrap();
    assert_eq!(invite.code.len(), 6);
    assert!(invite.code.bytes().all(|b| b.is_ascii_digit()));

    assert_forbidden(store.consume_invite_code(&invite.code, &new_user("carol", UserRole::Admin)));
    let carol = store
        .consume_invite_code(&invite.code, &new_user("carol", UserRole::Member))
        .unwrap();
    assert_eq!(carol.role, UserRole::Member);
    assert_forbidden(store.consume_invite_code(&invite.code, &new_user("dave", UserRole::Member)));
    assert_forbidden(store.consume_invite_code("bogus", &new_user("dave", UserRole::Member)));

    // A failed registration (duplicate username) must not burn the code.
    let second = store.create_invite_code(&admin.id, TTL).unwrap();
    assert_conflict(store.consume_invite_code(&second.code, &new_user("carol", UserRole::Member)));
    store
        .consume_invite_code(&second.code, &new_user("erin", UserRole::Member))
        .unwrap();

    let expiring = store
        .create_invite_code(&admin.id, Duration::from_millis(1))
        .unwrap();
    std::thread::sleep(Duration::from_millis(10));
    assert_forbidden(
        store.consume_invite_code(&expiring.code, &new_user("frank", UserRole::Member)),
    );
    assert_eq!(store.count_users().unwrap(), 4);
}

// ---------------------------------------------------------------------------
// Profile & weights
// ---------------------------------------------------------------------------

#[test]
fn profile_upsert_is_per_user_and_validated() {
    let (_dir, store) = open();
    let (alice, bob) = two_users(&store);
    let saved = store.upsert_profile(&profile_for(&alice.id)).unwrap();
    assert_eq!(saved.height_cm, 165.0);
    assert!(!saved.updated_at.is_empty());
    assert_eq!(store.get_profile(&alice.id).unwrap(), Some(saved));
    assert!(store.get_profile(&bob.id).unwrap().is_none());

    let mut changed = profile_for(&alice.id);
    changed.target_weight_kg = 55.0;
    changed.custom_daily_kcal = Some(1500);
    store.upsert_profile(&changed).unwrap();
    let reloaded = store.get_profile(&alice.id).unwrap().unwrap();
    assert_eq!(reloaded.target_weight_kg, 55.0);
    assert_eq!(reloaded.custom_daily_kcal, Some(1500));

    let mut bad_date = profile_for(&alice.id);
    bad_date.target_date = "2027-6-30".into();
    assert_invalid(store.upsert_profile(&bad_date));
    let mut bad_kcal = profile_for(&alice.id);
    bad_kcal.custom_daily_kcal = Some(100);
    assert_invalid(store.upsert_profile(&bad_kcal));
    assert_not_found(store.upsert_profile(&profile_for("ghost")));
}

#[test]
fn same_day_weight_upserts_in_place_and_is_user_scoped() {
    let (_dir, store) = open();
    let (alice, bob) = two_users(&store);
    let today = chrono::Local::now().date_naive();
    let d0 = today.format("%Y-%m-%d").to_string();
    let d_old = (today - Days::new(10)).format("%Y-%m-%d").to_string();

    let first = store
        .upsert_weight(&alice.id, &d0, 70.04, Some(25.0), Some("早上"))
        .unwrap();
    assert_eq!(first.weight_kg, 70.0);
    let second = store
        .upsert_weight(&alice.id, &d0, 69.6, None, None)
        .unwrap();
    assert_eq!(second.id, first.id);
    assert_eq!(second.created_at, first.created_at);
    assert_eq!(second.weight_kg, 69.6);
    assert_eq!(second.body_fat_pct, None);
    assert_eq!(second.note, None);

    store
        .upsert_weight(&alice.id, &d_old, 71.0, None, None)
        .unwrap();
    store.upsert_weight(&bob.id, &d0, 80.0, None, None).unwrap();

    let all = store.list_weights(&alice.id, None).unwrap();
    assert_eq!(all.len(), 2);
    assert_eq!(all[0].date, d_old);
    assert_eq!(store.list_weights(&alice.id, Some(7)).unwrap().len(), 1);
    assert_eq!(
        store
            .get_latest_weight(&alice.id)
            .unwrap()
            .unwrap()
            .weight_kg,
        69.6
    );
    assert_eq!(
        store
            .get_weight_by_date(&bob.id, &d0)
            .unwrap()
            .unwrap()
            .weight_kg,
        80.0
    );

    assert_not_found(store.delete_weight(&bob.id, &first.id));
    store.delete_weight(&alice.id, &first.id).unwrap();
    assert!(store.get_weight_by_date(&alice.id, &d0).unwrap().is_none());
    assert!(store.get_weight_by_date(&bob.id, &d0).unwrap().is_some());

    assert_invalid(store.upsert_weight(&alice.id, &d0, 500.0, None, None));
    assert_invalid(store.upsert_weight(&alice.id, &d0, f64::NAN, None, None));
    assert_invalid(store.upsert_weight(&alice.id, "2026/03/10", 70.0, None, None));
}

// ---------------------------------------------------------------------------
// Foods & templates
// ---------------------------------------------------------------------------

#[test]
fn foods_sort_search_and_count_usage_per_user() {
    let (_dir, store) = open();
    let (alice, bob) = two_users(&store);
    let rice = store.create_food(&alice.id, &new_food("米饭")).unwrap();
    assert_eq!(rice.category, "其他");
    assert_eq!(rice.unit_label, "份");
    let chicken = store.create_food(&alice.id, &new_food("宫保鸡丁")).unwrap();
    store
        .create_food(
            &alice.id,
            &NewFood {
                is_favorite: true,
                category: Some("饮品".into()),
                ..new_food("豆浆 100%")
            },
        )
        .unwrap();
    store.create_food(&bob.id, &new_food("B 的面条")).unwrap();

    let ids = [
        chicken.id.clone(),
        chicken.id.clone(),
        "missing".to_string(),
    ];
    assert_eq!(store.increment_food_use_counts(&alice.id, &ids).unwrap(), 1);

    let names =
        |list: Vec<cal_core::FoodItem>| list.into_iter().map(|f| f.name).collect::<Vec<_>>();
    assert_eq!(
        names(store.list_foods(&alice.id, None).unwrap()),
        ["豆浆 100%", "宫保鸡丁", "米饭"]
    );
    assert_eq!(
        names(store.list_foods(&alice.id, Some(" 鸡 ")).unwrap()),
        ["宫保鸡丁"]
    );
    assert_eq!(
        names(store.list_foods(&alice.id, Some("饮品")).unwrap()),
        ["豆浆 100%"]
    );
    assert_eq!(
        names(store.list_foods(&alice.id, Some("%")).unwrap()),
        ["豆浆 100%"]
    );
    assert!(store.list_foods(&alice.id, Some("_")).unwrap().is_empty());
    assert_eq!(
        names(store.list_foods(&bob.id, None).unwrap()),
        ["B 的面条"]
    );

    // Bob can neither see nor touch Alice's foods.
    assert_eq!(
        store
            .increment_food_use_counts(&bob.id, std::slice::from_ref(&rice.id))
            .unwrap(),
        0
    );
    assert!(store.get_food(&bob.id, &rice.id).unwrap().is_none());
    assert_not_found(store.update_food(&bob.id, &rice.id, &FoodPatch::default()));
    assert_not_found(store.delete_food(&bob.id, &rice.id));
    assert_eq!(
        store
            .get_food(&alice.id, &rice.id)
            .unwrap()
            .unwrap()
            .use_count,
        0
    );

    let patched = store
        .update_food(
            &alice.id,
            &rice.id,
            &FoodPatch {
                name: Some("糙米饭".into()),
                kcal_per_100g: Some(130.0),
                is_favorite: Some(true),
                ..FoodPatch::default()
            },
        )
        .unwrap();
    assert_eq!(patched.name, "糙米饭");
    assert_eq!(patched.kcal_per_100g, 130.0);
    assert!(patched.is_favorite);
    assert_invalid(store.update_food(
        &alice.id,
        &rice.id,
        &FoodPatch {
            kcal_per_100g: Some(2000.0),
            ..FoodPatch::default()
        },
    ));
    assert_invalid(store.create_food(
        &alice.id,
        &NewFood {
            photo_path: Some("../etc/passwd".into()),
            ..new_food("坏图片")
        },
    ));

    store.delete_food(&alice.id, &rice.id).unwrap();
    assert_not_found(store.delete_food(&alice.id, &rice.id));
}

#[test]
fn templates_compute_totals_sort_by_use_and_are_user_scoped() {
    let (_dir, store) = open();
    let (alice, bob) = two_users(&store);
    let lunch = store
        .create_template(&alice.id, &new_template("食堂套餐A"))
        .unwrap();
    assert_eq!(lunch.total_nutrition.kcal, 361.0);
    assert_eq!(lunch.total_nutrition.protein_g, 35.0);
    let dinner = store
        .create_template(&alice.id, &new_template("晚餐套餐"))
        .unwrap();

    store
        .increment_template_use_count(&alice.id, &dinner.id)
        .unwrap();
    store
        .increment_template_use_count(&alice.id, &dinner.id)
        .unwrap();
    store
        .increment_template_use_count(&alice.id, &lunch.id)
        .unwrap();
    let order: Vec<_> = store
        .list_templates(&alice.id)
        .unwrap()
        .into_iter()
        .map(|t| (t.name, t.use_count))
        .collect();
    assert_eq!(
        order,
        [("晚餐套餐".to_string(), 2), ("食堂套餐A".to_string(), 1)]
    );

    assert!(store.list_templates(&bob.id).unwrap().is_empty());
    assert!(store.get_template(&bob.id, &lunch.id).unwrap().is_none());
    assert_not_found(store.increment_template_use_count(&bob.id, &lunch.id));
    assert_not_found(store.update_template(&bob.id, &lunch.id, &TemplatePatch::default()));
    assert_not_found(store.delete_template(&bob.id, &lunch.id));

    let updated = store
        .update_template(
            &alice.id,
            &lunch.id,
            &TemplatePatch {
                note: Some("少油".into()),
                items: Some(vec![item("米饭", 100.0, 116.0)]),
                ..TemplatePatch::default()
            },
        )
        .unwrap();
    assert_eq!(updated.total_nutrition.kcal, 116.0);
    assert_eq!(updated.note.as_deref(), Some("少油"));
    assert_eq!(updated.use_count, 1);
    assert_eq!(
        store.get_template(&alice.id, &lunch.id).unwrap(),
        Some(updated)
    );
    assert_invalid(store.update_template(
        &alice.id,
        &lunch.id,
        &TemplatePatch {
            items: Some(Vec::new()),
            ..TemplatePatch::default()
        },
    ));
    store.delete_template(&alice.id, &lunch.id).unwrap();
    assert!(store.get_template(&alice.id, &lunch.id).unwrap().is_none());
}

// ---------------------------------------------------------------------------
// Meals, intake, streak, exercises
// ---------------------------------------------------------------------------

#[test]
fn create_meal_bumps_sources_in_one_transaction() {
    let (_dir, store) = open();
    let (alice, bob) = two_users(&store);
    let template = store
        .create_template(&alice.id, &new_template("食堂套餐A"))
        .unwrap();
    let rice = store.create_food(&alice.id, &new_food("米饭")).unwrap();

    let meal = store
        .create_meal(
            &alice.id,
            &NewMeal {
                source_food_ids: vec![rice.id.clone()],
                source_template_id: Some(template.id.clone()),
                ..new_meal(DAY, vec![item("米饭", 123.44, 116.0)])
            },
        )
        .unwrap();
    assert_eq!(meal.items[0].grams, 123.4);
    assert_eq!(meal.total_nutrition, cal_core::sum_meal_items(&meal.items));
    assert_eq!(
        store.get_meal(&alice.id, &meal.id).unwrap(),
        Some(meal.clone())
    );
    assert_eq!(
        store
            .get_food(&alice.id, &rice.id)
            .unwrap()
            .unwrap()
            .use_count,
        1
    );
    assert_eq!(
        store
            .get_template(&alice.id, &template.id)
            .unwrap()
            .unwrap()
            .use_count,
        1
    );

    // Bob referencing Alice's template aborts the whole write.
    assert_not_found(store.create_meal(
        &bob.id,
        &NewMeal {
            source_template_id: Some(template.id.clone()),
            ..new_meal(DAY, vec![item("馒头", 100.0, 220.0)])
        },
    ));
    assert!(store.list_meals_by_date(&bob.id, DAY).unwrap().is_empty());
    assert_eq!(
        store
            .get_template(&alice.id, &template.id)
            .unwrap()
            .unwrap()
            .use_count,
        1
    );

    // A missing template rolls back the food bump too.
    assert_not_found(store.create_meal(
        &alice.id,
        &NewMeal {
            source_food_ids: vec![rice.id.clone()],
            source_template_id: Some("missing".into()),
            ..new_meal(DAY, vec![item("米饭", 100.0, 116.0)])
        },
    ));
    assert_eq!(
        store
            .get_food(&alice.id, &rice.id)
            .unwrap()
            .unwrap()
            .use_count,
        1
    );
    assert_eq!(store.list_meals_by_date(&alice.id, DAY).unwrap().len(), 1);

    assert_invalid(store.create_meal(&alice.id, &new_meal(DAY, Vec::new())));
    assert_invalid(store.create_meal(&alice.id, &new_meal(DAY, vec![item("x", -1.0, 100.0)])));
    assert_invalid(store.create_meal(
        &alice.id,
        &NewMeal {
            photo_path: Some("a/b.jpg".into()),
            ..new_meal(DAY, vec![item("x", 1.0, 1.0)])
        },
    ));
}

#[test]
fn meals_sort_by_slot_update_recomputes_and_stay_isolated() {
    let (_dir, store) = open();
    let (alice, bob) = two_users(&store);
    let lunch = store
        .create_meal(&alice.id, &new_meal(DAY, vec![item("面条", 300.0, 110.0)]))
        .unwrap();
    store
        .create_meal(
            &alice.id,
            &NewMeal {
                meal_type: MealType::Breakfast,
                ..new_meal(DAY, vec![item("包子", 100.0, 250.0)])
            },
        )
        .unwrap();
    let slots: Vec<_> = store
        .list_meals_by_date(&alice.id, DAY)
        .unwrap()
        .into_iter()
        .map(|m| m.meal_type)
        .collect();
    assert_eq!(slots, [MealType::Breakfast, MealType::Lunch]);

    assert!(store.list_meals_by_date(&bob.id, DAY).unwrap().is_empty());
    assert!(store.get_meal(&bob.id, &lunch.id).unwrap().is_none());
    assert_not_found(store.update_meal(&bob.id, &lunch.id, &MealPatch::default()));
    assert_not_found(store.delete_meal(&bob.id, &lunch.id));

    let with_note = store
        .update_meal(
            &alice.id,
            &lunch.id,
            &MealPatch {
                note: Some("加了辣".into()),
                ..MealPatch::default()
            },
        )
        .unwrap();
    assert_eq!(with_note.note.as_deref(), Some("加了辣"));
    let updated = store
        .update_meal(
            &alice.id,
            &lunch.id,
            &MealPatch {
                meal_type: Some(MealType::Dinner),
                note: Some("  ".into()),
                items: Some(vec![item("面条", 200.0, 110.0)]),
            },
        )
        .unwrap();
    assert_eq!(updated.meal_type, MealType::Dinner);
    assert_eq!(updated.note, None);
    assert_eq!(updated.total_nutrition.kcal, 220.0);
    assert_eq!(store.get_meal(&alice.id, &lunch.id).unwrap(), Some(updated));

    store.delete_meal(&alice.id, &lunch.id).unwrap();
    assert_not_found(store.delete_meal(&alice.id, &lunch.id));
}

#[test]
fn daily_intakes_merge_meals_and_exercise() {
    let (_dir, store) = open();
    let (alice, bob) = two_users(&store);
    for (date, kcal) in [
        ("2026-03-08", 500.0),
        ("2026-03-09", 600.0),
        ("2026-03-10", 700.0),
        ("2026-03-10", 300.0),
    ] {
        store
            .create_meal(&alice.id, &new_meal(date, vec![item("饭", 100.0, kcal)]))
            .unwrap();
    }
    store
        .create_exercise(&alice.id, &new_exercise("2026-03-10", "跑步", 200.0))
        .unwrap();
    store
        .create_exercise(&alice.id, &new_exercise("2026-03-07", "游泳", 150.0))
        .unwrap();
    store
        .create_meal(
            &bob.id,
            &new_meal("2026-03-10", vec![item("饭", 100.0, 999.0)]),
        )
        .unwrap();

    let points: Vec<_> = store
        .list_daily_intakes(&alice.id, None)
        .unwrap()
        .into_iter()
        .map(|p| (p.date, p.intake_kcal, p.exercise_kcal))
        .collect();
    assert_eq!(
        points,
        [
            ("2026-03-07".to_string(), 0.0, 150.0),
            ("2026-03-08".to_string(), 500.0, 0.0),
            ("2026-03-09".to_string(), 600.0, 0.0),
            ("2026-03-10".to_string(), 1000.0, 200.0),
        ]
    );
    assert_eq!(
        store
            .list_daily_intakes(&alice.id, Some("2026-03-09"))
            .unwrap()
            .len(),
        2
    );
    assert_invalid(store.list_daily_intakes(&alice.id, Some("yesterday")));
}

#[test]
fn logging_streak_counts_consecutive_meal_days_with_today_grace() {
    let (_dir, store) = open();
    let (alice, bob) = two_users(&store);
    for date in [
        "2026-03-05",
        "2026-03-08",
        "2026-03-09",
        "2026-03-10",
        "2026-03-10",
    ] {
        store
            .create_meal(&alice.id, &new_meal(date, vec![item("饭", 100.0, 100.0)]))
            .unwrap();
    }
    // An exercise alone does not count as a logged day.
    store
        .create_exercise(&alice.id, &new_exercise("2026-03-07", "跑步", 100.0))
        .unwrap();

    assert_eq!(
        store.count_logging_streak(&alice.id, "2026-03-10").unwrap(),
        3
    );
    assert_eq!(
        store.count_logging_streak(&alice.id, "2026-03-11").unwrap(),
        3
    );
    assert_eq!(
        store.count_logging_streak(&alice.id, "2026-03-12").unwrap(),
        0
    );
    assert_eq!(
        store.count_logging_streak(&alice.id, "2026-03-09").unwrap(),
        2
    );
    assert_eq!(
        store.count_logging_streak(&alice.id, "2026-03-05").unwrap(),
        1
    );
    assert_eq!(
        store.count_logging_streak(&bob.id, "2026-03-10").unwrap(),
        0
    );
    assert_invalid(store.count_logging_streak(&alice.id, "bad"));
}

#[test]
fn recent_food_names_are_distinct_and_newest_first() {
    let (_dir, store) = open();
    let (alice, bob) = two_users(&store);
    store
        .create_meal(
            &alice.id,
            &new_meal(
                "2026-03-08",
                vec![item("米饭", 100.0, 116.0), item("鸡蛋", 50.0, 144.0)],
            ),
        )
        .unwrap();
    store
        .create_meal(
            &alice.id,
            &new_meal(
                "2026-03-10",
                vec![item("面条", 100.0, 110.0), item("米饭", 100.0, 116.0)],
            ),
        )
        .unwrap();
    let mut top_two = store.list_recent_food_names(&alice.id, 2).unwrap();
    top_two.sort();
    assert_eq!(top_two, ["米饭", "面条"]);
    let all = store.list_recent_food_names(&alice.id, 10).unwrap();
    assert_eq!(all.len(), 3);
    assert_eq!(all[2], "鸡蛋");
    assert!(
        store
            .list_recent_food_names(&bob.id, 10)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn exercises_are_validated_and_user_scoped() {
    let (_dir, store) = open();
    let (alice, bob) = two_users(&store);
    let run = store
        .create_exercise(&alice.id, &new_exercise("2026-03-10", " 跑步 ", 250.04))
        .unwrap();
    assert_eq!(run.name, "跑步");
    assert_eq!(run.kcal, 250.0);
    store
        .create_exercise(&alice.id, &new_exercise("2026-03-01", "游泳", 300.0))
        .unwrap();

    assert_eq!(
        store.list_exercises_since(&alice.id, "2026-03-05").unwrap(),
        vec![run.clone()]
    );
    assert_eq!(
        store
            .list_exercises_by_date(&alice.id, "2026-03-10")
            .unwrap()
            .len(),
        1
    );
    assert!(
        store
            .list_exercises_by_date(&bob.id, "2026-03-10")
            .unwrap()
            .is_empty()
    );
    assert_not_found(store.delete_exercise(&bob.id, &run.id));

    assert_invalid(store.create_exercise(
        &alice.id,
        &NewExercise {
            duration_min: 0,
            ..new_exercise(DAY, "跑步", 100.0)
        },
    ));
    assert_invalid(store.create_exercise(&alice.id, &new_exercise(DAY, "跑步", -5.0)));
    store.delete_exercise(&alice.id, &run.id).unwrap();
    assert!(
        store
            .list_exercises_by_date(&alice.id, "2026-03-10")
            .unwrap()
            .is_empty()
    );
}

// ---------------------------------------------------------------------------
// Family cheers, AI settings, export
// ---------------------------------------------------------------------------

#[test]
fn cheers_upsert_once_per_pair_and_day() {
    let (_dir, store) = open();
    let (alice, bob) = two_users(&store);
    let first = store
        .upsert_cheer(&alice.id, &bob.id, DAY, Some("加油"))
        .unwrap();
    let again = store
        .upsert_cheer(&alice.id, &bob.id, DAY, Some("继续"))
        .unwrap();
    assert_eq!(first.id, again.id);
    assert_eq!(again.message.as_deref(), Some("继续"));
    store.upsert_cheer(&bob.id, &alice.id, DAY, None).unwrap();

    assert_eq!(store.list_cheers_for_date(DAY).unwrap().len(), 2);
    assert!(store.list_cheers_for_date("2026-03-11").unwrap().is_empty());
    assert_invalid(store.upsert_cheer(&alice.id, &alice.id, DAY, None));
    assert_not_found(store.upsert_cheer(&alice.id, "ghost", DAY, None));
}

#[test]
fn ai_settings_keep_key_unless_replaced_or_cleared() {
    let (_dir, store) = open();
    let (alice, _bob) = two_users(&store);
    assert!(store.get_ai_settings().unwrap().is_none());

    let saved = store
        .upsert_ai_settings(
            "https://api.example.com/v1/",
            "vision-model",
            Some("sk-secret-123"),
            false,
        )
        .unwrap();
    assert_eq!(saved.base_url, "https://api.example.com/v1");
    assert_eq!(saved.api_key.as_deref(), Some("sk-secret-123"));
    assert!(!format!("{saved:?}").contains("sk-secret"));

    let blank = store
        .upsert_ai_settings(
            "https://api.example.com/v1",
            "other-model",
            Some("  "),
            false,
        )
        .unwrap();
    assert_eq!(blank.model, "other-model");
    assert_eq!(blank.api_key.as_deref(), Some("sk-secret-123"));
    let omitted = store
        .upsert_ai_settings("https://api.example.com/v1", "other-model", None, false)
        .unwrap();
    assert_eq!(omitted.api_key.as_deref(), Some("sk-secret-123"));
    let replaced = store
        .upsert_ai_settings(
            "https://api.example.com/v1",
            "other-model",
            Some("sk-new"),
            false,
        )
        .unwrap();
    assert_eq!(replaced.api_key.as_deref(), Some("sk-new"));
    let cleared = store
        .upsert_ai_settings("https://api.example.com/v1", "other-model", None, true)
        .unwrap();
    assert_eq!(cleared.api_key, None);
    assert_eq!(store.get_ai_settings().unwrap(), Some(cleared));

    assert_invalid(store.upsert_ai_settings("ftp://x", "m", None, false));
    assert_invalid(store.upsert_ai_settings("https://", "m", None, false));
    assert_invalid(store.upsert_ai_settings("https://x", "m", Some("sk a"), false));

    let calibration = store
        .record_calibration(
            &alice.id,
            &NewCalibration {
                dish_name: "红烧肉".into(),
                ai_grams: 150.0,
                final_grams: 200.0,
                ai_kcal_per_100g: 400.0,
                final_kcal_per_100g: 450.0,
                model_used: Some("vision-model".into()),
                note: None,
            },
        )
        .unwrap();
    assert_eq!(calibration.user_id, alice.id);
    assert_not_found(store.record_calibration(
        "ghost",
        &NewCalibration {
            dish_name: "x".into(),
            ai_grams: 1.0,
            final_grams: 1.0,
            ai_kcal_per_100g: 1.0,
            final_kcal_per_100g: 1.0,
            model_used: None,
            note: None,
        },
    ));
}

#[test]
fn export_contains_only_the_requesting_users_data() {
    let (_dir, store) = open();
    let (alice, bob) = two_users(&store);
    store.upsert_profile(&profile_for(&alice.id)).unwrap();
    for user in [&alice, &bob] {
        store
            .upsert_weight(&user.id, DAY, 70.0, None, None)
            .unwrap();
        store
            .create_food(&user.id, &new_food(&format!("{}-食物", user.username)))
            .unwrap();
        store
            .create_template(&user.id, &new_template("套餐"))
            .unwrap();
        store
            .create_meal(&user.id, &new_meal(DAY, vec![item("饭", 100.0, 100.0)]))
            .unwrap();
        store
            .create_exercise(&user.id, &new_exercise(DAY, "跑步", 100.0))
            .unwrap();
    }
    store
        .upsert_cheer(&bob.id, &alice.id, DAY, Some("加油"))
        .unwrap();
    store
        .create_session(&alice.id, &token(1), None, TTL)
        .unwrap();

    let bundle = store.export_user_data(&alice.id).unwrap();
    assert_eq!(bundle.user.id, alice.id);
    assert!(bundle.profile.is_some());
    assert_eq!(bundle.weights.len(), 1);
    assert_eq!(bundle.foods.len(), 1);
    assert_eq!(bundle.templates.len(), 1);
    assert_eq!(bundle.meals.len(), 1);
    assert_eq!(bundle.exercises.len(), 1);
    assert_eq!(bundle.cheers.len(), 1);
    assert!(bundle.weights.iter().all(|w| w.user_id == alice.id));
    assert!(bundle.meals.iter().all(|m| m.user_id == alice.id));

    let json = serde_json::to_string(&bundle).unwrap();
    assert!(!json.contains("bob-食物"));
    assert!(!json.contains("argon2id"));
    assert!(!json.contains(&token(1)));
    assert_not_found(store.export_user_data("ghost"));
}

// ---------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------

#[test]
fn photos_are_stored_per_user_and_reject_traversal() {
    let (dir, store) = open();
    let (alice, bob) = two_users(&store);
    let name = store.save_photo(&alice.id, PNG, ".PNG").unwrap();
    assert!(name.ends_with(".png"));
    assert!(
        dir.path()
            .join("photos")
            .join(&alice.id)
            .join(&name)
            .is_file()
    );

    let (bytes, mime) = store.read_photo(&alice.id, &name).unwrap();
    assert_eq!(bytes, PNG);
    assert_eq!(mime, "image/png");
    assert_not_found(store.read_photo(&bob.id, &name));
    assert_not_found(store.delete_photo(&bob.id, &name));

    let bad_names = [
        "../x.png".to_string(),
        "..".to_string(),
        ".".to_string(),
        String::new(),
        "a/b.png".to_string(),
        "a\\b.png".to_string(),
        format!("../{}/{name}", alice.id),
        format!("{}/{name}", alice.id),
        format!("/{name}"),
        name.to_uppercase(),
        format!("{name}.png"),
        "evil.png".to_string(),
        name.replace(".png", ".gif"),
    ];
    for bad in &bad_names {
        assert_invalid(store.read_photo(&alice.id, bad));
        assert_invalid(store.delete_photo(&alice.id, bad));
    }
    assert_invalid(store.read_photo("../etc", &name));
    assert_invalid(store.save_photo("..", PNG, "png"));

    assert_invalid(store.save_photo(&alice.id, PNG, "gif"));
    assert_invalid(store.save_photo(&alice.id, PNG, "jpg"));
    assert_invalid(store.save_photo(&alice.id, &[], "png"));
    let mut oversized = JPEG.to_vec();
    oversized.resize(MAX_PHOTO_BYTES + 1, 0);
    assert_invalid(store.save_photo(&alice.id, &oversized, "jpg"));
    let jpeg = store.save_photo(&alice.id, JPEG, "jpeg").unwrap();
    assert_eq!(store.read_photo(&alice.id, &jpeg).unwrap().1, "image/jpeg");
    let webp = [b"RIFF".as_slice(), &[0, 0, 0, 0], b"WEBPVP8 "].concat();
    store.save_photo(&alice.id, &webp, "webp").unwrap();

    store.delete_photo(&alice.id, &name).unwrap();
    assert_not_found(store.read_photo(&alice.id, &name));
}

#[cfg(unix)]
#[test]
fn photo_symlinks_are_not_followed() {
    let (dir, store) = open();
    let (alice, _bob) = two_users(&store);
    let secret = dir.path().join("secret.png");
    std::fs::write(&secret, PNG).unwrap();
    let user_dir = dir.path().join("photos").join(&alice.id);
    std::fs::create_dir_all(&user_dir).unwrap();
    let link_name = format!("{}.png", uuid::Uuid::new_v4());
    std::os::unix::fs::symlink(&secret, user_dir.join(&link_name)).unwrap();
    assert_not_found(store.read_photo(&alice.id, &link_name));
}

// ---------------------------------------------------------------------------
// Online backup
// ---------------------------------------------------------------------------

#[test]
fn online_backup_produces_consistent_openable_snapshot() {
    let (dir, store) = open();
    let alice = add_user(&store, "alice", UserRole::Admin);
    store
        .upsert_weight(&alice.id, DAY, 70.0, None, None)
        .unwrap();

    let dest = dir.path().join("backup.db");
    store.backup_to(&dest).unwrap();
    // The live store keeps serving writes after the snapshot.
    add_user(&store, "bob", UserRole::Member);
    assert_eq!(store.count_users().unwrap(), 2);

    let restored_dir = tempfile::tempdir().unwrap();
    std::fs::copy(&dest, restored_dir.path().join("calor.db")).unwrap();
    let restored = Store::open(restored_dir.path()).unwrap();
    assert_eq!(restored.count_users().unwrap(), 1);
    assert_eq!(restored.schema_version().unwrap(), SCHEMA_VERSION);
    assert_eq!(
        restored
            .get_weight_by_date(&alice.id, DAY)
            .unwrap()
            .unwrap()
            .weight_kg,
        70.0
    );

    // Overwriting an existing backup replaces it with the newer snapshot.
    store.backup_to(&dest).unwrap();
    let conn = rusqlite::Connection::open(&dest).unwrap();
    let users: i64 = conn
        .query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))
        .unwrap();
    assert_eq!(users, 2);

    assert_invalid(store.backup_to(&dir.path().join("calor.db")));

    let memory = Store::open_in_memory(&dir.path().join("mem-photos")).unwrap();
    add_user(&memory, "carol", UserRole::Admin);
    let mem_dest = dir.path().join("memory-backup.db");
    memory.backup_to(&mem_dest).unwrap();
    let conn = rusqlite::Connection::open(&mem_dest).unwrap();
    let users: i64 = conn
        .query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))
        .unwrap();
    assert_eq!(users, 1);
}
