//! Offline activity estimates. MET values are approximate and vary with effort.

use crate::ExercisePreset;

macro_rules! presets {
    ($($id:literal, $name:literal, $category:literal, $met:literal;)*) => {
        &[$(ExercisePreset { id: $id, name: $name, category: $category, met: $met }),*]
    };
}

pub static EXERCISE_PRESETS: &[ExercisePreset] = presets! {
    "walk", "散步", "步行", 2.8;
    "brisk_walk", "快走", "步行", 4.3;
    "stairs", "爬楼梯", "步行", 8.0;
    "hiking", "徒步", "户外", 6.0;
    "climbing", "登山", "户外", 7.0;
    "jogging", "慢跑", "跑步", 7.0;
    "running", "跑步", "跑步", 8.3;
    "fast_run", "快跑", "跑步", 11.0;
    "treadmill", "跑步机慢跑", "跑步", 7.5;
    "cycling", "骑行", "骑行", 6.8;
    "easy_cycling", "休闲骑车", "骑行", 4.0;
    "spinning", "动感单车", "骑行", 8.5;
    "swimming", "游泳", "水上运动", 6.0;
    "breaststroke", "蛙泳", "水上运动", 5.3;
    "freestyle", "自由泳", "水上运动", 8.3;
    "rowing", "划船机", "有氧训练", 7.0;
    "elliptical", "椭圆机", "有氧训练", 5.0;
    "jump_rope", "跳绳", "有氧训练", 11.8;
    "aerobics", "健身操", "有氧训练", 6.5;
    "dance", "跳舞", "有氧训练", 5.5;
    "square_dance", "广场舞", "有氧训练", 4.5;
    "hiit", "高强度间歇训练", "有氧训练", 9.0;
    "strength", "力量训练", "力量训练", 3.5;
    "weights", "大重量举铁", "力量训练", 6.0;
    "squats", "深蹲", "力量训练", 5.0;
    "push_ups", "俯卧撑", "力量训练", 7.5;
    "plank", "平板支撑", "力量训练", 3.0;
    "yoga", "瑜伽", "柔韧平衡", 2.5;
    "pilates", "普拉提", "柔韧平衡", 3.0;
    "stretching", "拉伸", "柔韧平衡", 2.3;
    "tai_chi", "太极拳", "柔韧平衡", 3.0;
    "basketball", "篮球", "球类", 8.0;
    "football", "足球", "球类", 7.0;
    "badminton", "羽毛球", "球类", 5.5;
    "table_tennis", "乒乓球", "球类", 4.0;
    "tennis", "网球", "球类", 7.3;
    "volleyball", "排球", "球类", 4.0;
    "housework", "打扫卫生", "日常活动", 3.3;
    "mopping", "拖地", "日常活动", 3.5;
    "dog_walk", "遛狗", "日常活动", 3.0;
};

#[must_use]
pub fn calculate_met_kcal(met: f64, weight_kg: f64, duration_min: i32) -> f64 {
    if !met.is_finite()
        || !weight_kg.is_finite()
        || met <= 0.0
        || weight_kg <= 0.0
        || duration_min <= 0
    {
        return 0.0;
    }
    met * weight_kg * f64::from(duration_min) / 60.0
}

#[must_use]
pub fn find_exercise_preset(id_or_name: &str) -> Option<&'static ExercisePreset> {
    let query = id_or_name.trim();
    EXERCISE_PRESETS
        .iter()
        .find(|p| p.id.eq_ignore_ascii_case(query) || p.name == query)
}
