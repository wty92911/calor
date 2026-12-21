# CALOR-01 · 纯内存领域核契约（`cal-core`）

> 父契约：`CALOR-00`。`cal-core` 承载全部业务领域类型、减脂数学模型、内置中文高频食物库与 METs 运动表。

## 1. 边界与不变量

1. 强制 `#![forbid(unsafe_code)]`，零文件、零网络、零数据库、零异步运行时依赖；全部函数纯确定性、输入时间/日期由调用方传入。
2. **营养汇总权威**：单道菜或食材的热量与宏量营养素一律由 `grams * per_100g / 100.0` 计算，AI 估算结果进入系统后同样按此重算，保证前端调整克重与后端落库零偏差。
3. **BMR 与推荐摄入安全护栏**：
   - Mifflin-St Jeor：`male = 10*w + 6.25*h - 5*age + 5`；`female = 10*w + 6.25*h - 5*age - 161`。
   - 活动系数：`sedentary=1.2, light=1.375, moderate=1.55, active=1.725`。
   - 目标日缺口 = `(current_weight_kg - target_weight_kg) * 7700.0 / remaining_days`，最终推荐每日热量强制不低于 `max(BMR, female: 1200 / male: 1400)`，并标记 `safety_floor_applied` 与合理速率提示（>1.0 kg/周时提示偏激进）。
4. **7 日 EWMA 平滑与 14 天 Adaptive TDEE 反推**：
   - EWMA 考虑真实日期间隔（`alpha_eff = 1 - (1 - 0.25)^delta_days`），断记几天不会扭曲趋势。
   - Adaptive TDEE 仅在满足「跨度 ≥ 14 天、有效称重 ≥ 7 次、饮食记录天数 ≥ 10 天」时激活；采用近 21 天体重数据的 Theil-Sen 中位数斜率防单日水分异常点，求解 `adaptive_tdee = avg_intake - (slope_kg_per_day * 7700.0)`，并与公式 TDEE 相比限制单步变化在 `±300 kcal` 内（合理生理边界 1000–4500 kcal），同时返回透明的进度说明供 UI 展示。
5. **本地兜底知识库**：内置至少 180 条中国日常高频与食堂菜品（含主食、蛋奶、肉禽海鲜、食堂小碗菜、蔬菜、饮品、水果零食，带拼音/关键词模糊搜索）与至少 30 项常见运动 METs 表（`kcal = MET * weight_kg * duration_min / 60.0`）。

## 2. 验收判据

- 覆盖 BMR/TDEE、安全下限、断日 EWMA、Theil-Sen Adaptive TDEE（数据不足/正常减脂/平台期/极端异常点）、内置食物模糊搜索与 METs 计算的单元测试全部通过。
