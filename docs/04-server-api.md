# CALOR-04 · HTTP 服务、多端鉴权与内嵌静态托管（`cal-server`）

> 父契约：`CALOR-00`；依赖：`CALOR-01`, `CALOR-02`, `CALOR-03`。`cal-server` 是最终可运行单二进制入口。

## 1. 边界与不变量

1. **多端极简家庭鉴权**：
   - 密码使用 Argon2id 加盐哈希；登录/初始化后签发 32 字节随机令牌，仅将 SHA-256 哈希写入 `sessions` 表，通过 `Set-Cookie: calor_session=...; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000` 下发（当请求头 `X-Forwarded-Proto: https` 或配置 `CALOR_SECURE_COOKIE=true` 时附加 `Secure`）。
   - 零用户时自动进入「首次家庭初始化」模式，只允许创建首位管理员成员后自动关闭开放注册；后续伴侣加入通过管理员在设置页直接创建账号或生成 24 小时一次性 6 位邀请码注册。
   - 支持同一用户同时在 Mac、iPhone、iPad 保持多设备独立登录态，可在设置页查看设备并撤销单个会话。
2. **严密路由保护与零敏感泄露**：
   - 仅 `/api/v1/healthz`、`/api/v1/auth/status`、`/api/v1/auth/setup`、`/api/v1/auth/login`、`/api/v1/auth/register` 允许匿名访问；其余所有 `/api/v1/*` 必须经鉴权提取器校验有效 Session。
   - 设置页读取 AI 配置时仅返回脱敏后的 `api_key_masked`（如 `sk-proj-...4a9f`）与 `has_api_key: bool`，绝不回传完整密钥；支持环境变量 `CALOR_OPENAI_API_KEY` / `CALOR_OPENAI_BASE_URL` / `CALOR_OPENAI_MODEL` 作为默认回退。
3. **单二进制前端托管与运维**：
   - 生产默认通过 `rust-embed` 内嵌 `web/dist`（无静态目录依赖），支持 `--static-dir` 覆盖调试；非 `/api/*` 路径 SPA 回退到 `index.html`。
   - CLI 提供 `calor serve`（默认 `127.0.0.1:16840`，数据目录默认 `~/.local/share/calor`，支持 `--demo` 预置演示数据）与 `calor backup --output <dest.db>` 子命令。

## 2. 验收判据

- Axum `tower::ServiceExt` 端到端 HTTP 集成测试覆盖：首次初始化、登录 Cookie、未登录 401、双用户数据严格隔离、家庭今日只读摘要、饮食/常吃菜/套餐/运动/体重全链路 CRUD、无 API Key 时 AI 端点返回结构化降级码（不 500）、JSON/CSV 导出。
