use serde_json::{Value, json};

pub(super) const FOOD: &str = "请估算中国日常饮食的实际摄入量，逐道列出主食、菜品和饮料。\
食堂小碗菜按碗分别估算（常规食堂小碗菜默认参考约 150g/小碗，一小碗米饭或紫米饭参考约 200g），用米饭碗大小、餐具和装满程度作参照物，扣除剩余和不可食部分。\
中餐炒菜用油和酱汁计入每百克营养，避免重复计算。recent_foods 仅用于辅助辨认，不要添加未出现的菜。\
如有 prior_dishes，请优先按 refinement_note 修正上一轮结果，保留未改动的菜，返回完整列表。\
重量为克，热量为千卡，蛋白质、碳水和脂肪均为每百克中的克数。confidence 用 high、medium 或 low。\
菜名、备注和整体说明用简体中文，不确定时说明估算依据。只输出 JSON 对象。";

pub(super) const EXERCISE: &str = "根据运动描述和体重（千克），结合运动强度和时长估算消耗的千卡。\
时长为整数分钟，运动名称和简短估算依据用简体中文。只输出 JSON 对象。";

/// Strict structured output requires all properties, including nullable fields.
pub(super) fn object(properties: Value) -> Value {
    let required: Vec<_> = properties
        .as_object()
        .into_iter()
        .flat_map(|map| map.keys())
        .collect();
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": required,
        "properties": properties,
    })
}

pub(super) fn food_schema() -> Value {
    let dish = object(json!({
        "name": {"type": "string"},
        "estimated_grams": {"type": "number"},
        "kcal_per_100g": {"type": "number"},
        "protein_per_100g": {"type": "number"},
        "carbs_per_100g": {"type": "number"},
        "fat_per_100g": {"type": "number"},
        "confidence": {"type": "string", "enum": ["high", "medium", "low"]},
        "notes": {"type": ["string", "null"]},
    }));
    object(json!({
        "dishes": {"type": "array", "items": dish},
        "overall_note": {"type": "string"},
    }))
}

pub(super) fn exercise_schema() -> Value {
    object(json!({
        "name": {"type": "string"},
        "duration_min": {"type": "integer"},
        "estimated_kcal": {"type": "number"},
        "reasoning": {"type": "string"},
    }))
}
