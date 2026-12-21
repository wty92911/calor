# Calor REST API Contract (`/api/v1`)

> 单一事实接口契约，供 `cal-server` 与 `web/src/api/` 并行开发对齐。所有日期使用本地日字符串 `YYYY-MM-DD`，数值单位明确（`kcal`、`kg`、`g`、`cm`、`min`）。错误响应统一为 `{ "code": "string", "message": "中文可读说明" }`。

## 1. 认证与家庭管理
- `GET /api/v1/healthz` → `{ "ok": true, "version": "0.1.0" }`
- `GET /api/v1/auth/status` → `{ "needs_setup": bool, "authenticated": bool, "user": UserSummary | null }`
- `POST /api/v1/auth/setup` `{ username, display_name, password, device_label? }` → 仅当 0 用户时允许，创建 admin 并置 Cookie，返回 `{ user }`
- `POST /api/v1/auth/login` `{ username, password, device_label? }` → 置 Cookie，返回 `{ user }`
- `POST /api/v1/auth/logout` → 撤销当前会话并清 Cookie
- `POST /api/v1/auth/register` `{ invite_code, username, display_name, password, device_label? }` → 通过家庭邀请码加入并登录，返回 `{ user }`
- `GET /api/v1/auth/sessions` → `[{ id, device_label, created_at, last_seen_at, is_current }]`
- `DELETE /api/v1/auth/sessions/{id}` → 撤销指定设备会话
- `GET /api/v1/family/members` → `[{ id, username, display_name, role, share_daily_summary, share_weight_value }]`
- `POST /api/v1/family/invites` →（admin）生成 24h 一次性 6 位邀请码 `{ code, expires_at }`
- `POST /api/v1/family/members` `{ username, display_name, password }` →（admin）直接为伴侣创建账号
- `PATCH /api/v1/me/privacy` `{ display_name?, share_daily_summary?, share_weight_value? }` → 更新昵称与家庭共享开关

## 2. 减肥计划与个人档案
- `GET /api/v1/profile` → `{ profile: UserProfile | null, plan: PlanSummary | null }`
- `PUT /api/v1/profile` `{ sex, birth_year, height_cm, activity_level, start_weight_kg, target_weight_kg, target_date, custom_daily_kcal?, adaptive_enabled }` → `{ profile, plan }`

## 3. 今日看板与趋势量化
- `GET /api/v1/dashboard/today?date=YYYY-MM-DD` → `{ date, target_kcal, consumed: Nutrition, exercise_kcal, net_kcal, remaining_kcal, today_weight: WeightLog | null, latest_weight_kg: number | null, streak_days, meals: MealLog[], exercises: ExerciseLog[], plan: PlanSummary | null, ai_configured: bool }`
- `GET /api/v1/trends?days=30` → `{ days, weight_series: [{ date, weight_kg, ewma_kg }], weight_summary: WeightTrendSummary, calorie_series: [{ date, intake_kcal, exercise_kcal, target_kcal, net_kcal }], plan: PlanSummary | null }`
- `GET /api/v1/family/today?date=YYYY-MM-DD` → `{ date, members: [{ user_id, display_name, is_me, target_kcal, consumed_kcal, exercise_kcal, meal_count, weight_logged, weight_kg: number | null, weight_delta_7d: number | null, streak_days, cheered_by_me, cheers_received }] }`
- `POST /api/v1/family/cheer` `{ to_user_id, date, message? }` → 给伴侣发送当日轻加油

## 4. 饮食日志、个人食物库与固定套餐
- `GET /api/v1/meals?date=YYYY-MM-DD` → `MealLog[]`
- `POST /api/v1/meals` `{ date, meal_type, note?, photo_path?, ai_prompt?, items: MealItemInput[], source_food_ids?: string[], source_template_id?: string }` → `MealLog`
- `PATCH /api/v1/meals/{id}` `{ meal_type?, note?, items? }` → `MealLog`
- `DELETE /api/v1/meals/{id}` → `204`
- `GET /api/v1/foods?q=...&scope=all|personal|builtin` → `{ personal: FoodItem[], builtin: BuiltinFood[] }`（个人库按 `is_favorite DESC, use_count DESC` 排序）
- `POST /api/v1/foods` `{ name, category?, unit_label?, default_grams, kcal_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, is_favorite?, photo_path?, source? }` → `FoodItem`
- `PATCH /api/v1/foods/{id}` → `FoodItem`
- `DELETE /api/v1/foods/{id}` → `204`
- `GET /api/v1/templates` → `MealTemplate[]`（按 `use_count DESC` 排序）
- `POST /api/v1/templates` `{ name, note?, items: MealItemInput[] }` → `MealTemplate`
- `PATCH /api/v1/templates/{id}` → `MealTemplate`
- `DELETE /api/v1/templates/{id}` → `204`
- `POST /api/v1/templates/{id}/log` `{ date, meal_type, multiplier?: number, note? }` → 一键记录整个套餐并递增频次，返回 `MealLog`

## 5. AI 拍照识图、文字解析与微调（无 Key 自动降级）
- `POST /api/v1/ai/analyze-photo` `multipart/form-data` (`image`, `hint?`) → `{ photo_path, analysis: AiFoodAnalysisResult }`（无 Key / 额度不足返回 `503` + `{ code: "ai_unavailable" | "ai_quota_exceeded", message }`）
- `POST /api/v1/ai/refine-food` `{ photo_path?, prior_dishes: AnalyzedDish[], refinement_note: string }` → `{ analysis: AiFoodAnalysisResult }`
- `POST /api/v1/ai/analyze-text` `{ description: string }` → `{ analysis: AiFoodAnalysisResult }`
- `POST /api/v1/ai/estimate-exercise` `{ description: string }` → `AiExerciseEstimate`
- `GET /api/v1/photos/{filename}` → 返回当前用户归属的本地压缩饮食图片

## 6. 体重与运动记录
- `GET /api/v1/weights?days=90` → `WeightLog[]`
- `POST /api/v1/weights` `{ date, weight_kg, body_fat_pct?, note? }` → 同日 UPSERT，返回 `WeightLog`
- `DELETE /api/v1/weights/{id}` → `204`
- `GET /api/v1/exercises?date=YYYY-MM-DD` → `ExerciseLog[]`
- `GET /api/v1/exercises/presets` → 内置 METs 常见运动列表 `[{ id, name, category, met }]`
- `POST /api/v1/exercises` `{ date, name, duration_min, kcal?, met?, source, note? }` → 若未传 `kcal` 但传 `met` 则按最新体重自动计算，返回 `ExerciseLog`
- `DELETE /api/v1/exercises/{id}` → `204`

## 7. AI 配置与数据导出
- `GET /api/v1/settings/ai` → `{ base_url, model, has_api_key, api_key_masked, source: "db" | "env" | "none" }`
- `PUT /api/v1/settings/ai` `{ base_url, model, api_key? }` → 保存家庭共享 AI 配置（`api_key` 为空字符串时不清空已有 Key，传 `clear_api_key: true` 才清除）
- `POST /api/v1/settings/ai/test` → 连通性测试 `{ ok, latency_ms, model, message }`
- `GET /api/v1/export?format=json|csv` → 导出当前用户全量历史数据
