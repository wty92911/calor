# CALOR-03 · OpenAI 兼容视觉识图与估算适配层（`cal-ai`）

> 父契约：`CALOR-00`；依赖：`CALOR-01`。`cal-ai` 独占 `reqwest`，隔离所有上游大模型 HTTP 交互。

## 1. 边界与不变量

1. **零写死模型**：`AiConfig` 必须由外部传入 `base_url`（默认 `https://api.openai.com/v1`）、`api_key`、`model`（如用户自定义的 OpenAI 视觉模型或本地兼容模型）、`timeout_secs`（默认 45s）。未配置 `api_key` 时立即返回 `AiError::NotConfigured`，绝不发起网络请求。
2. **结构化拆解与二次微调**：
   - 识图与文字解析均优先使用 OpenAI `response_format` JSON Schema（`strict: true`），若第三方兼容端点返回不支持 `json_schema` 的 400 错误则自动降级为 `json_object` + 严格 JSON 解析。
   - Prompt 面向中国日常饮食与食堂场景（理解食堂小碗菜、中餐炒菜用油、常见碗盘参照物），要求拆出每道菜的 `name`、`estimated_grams`、`kcal_per_100g`、`protein_per_100g`、`carbs_per_100g`、`fat_per_100g`、`confidence`、`notes`；最终每道菜总热量由 `cal-core` 公式确定性计算。
   - 支持**提示词微调（Refine）**：将上一轮 `prior_dishes` 与用户的一句中文修正（如“米饭只吃了半碗，青菜偏油”）传入，输出更新后的结构化菜品列表。
   - 支持注入用户最近常吃/历史纠偏菜品名称作为轻量上下文提示，提升固定食堂菜的识别一致性。
3. **显式降级与瞬态重试**：`AiError` 必须区分 `NotConfigured`、`InvalidApiKey`（401）、`QuotaExceeded`（402/insufficient_quota）、`RateLimited`（429）、`Timeout`、`UpstreamError`、`InvalidOutput`、`HttpClient`，并记录底层错误链；对瞬态网络传输抖动与上游 `502/503/504` 自动退避重试最多 2 次（300ms / 900ms），其余错误不重试并附带简短中文可读提示。

## 2. 验收判据

- 使用本地 HTTP Mock Server 的离线单元测试覆盖：视觉识图正常解析、二次微调请求体构造、JSON Schema 400 自动回退、401/429/quota 精确分类、未配置短路与超时处理。
