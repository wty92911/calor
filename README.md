# Calor

**冷静、克制、零广告的双人/家庭个人减脂与热量量化工具。**  
单二进制 Rust 服务端（Axum + SQLite WAL + 内嵌 React/TS PWA），开箱即用，支持任意家用主机或 VPS 自托管。

## 核心特性

- **极速饮食记录（三级渐进流）**
  - **常吃与固定套餐**：一键记录固定早餐或食堂套餐，支持 `0.5x / 0.75x / 1x / 1.5x` 份量倍率。
  - **拍照一键识图 + 提示词微调**：浏览器端自动压缩图片（长边 ≤ 1024px），通过 OpenAI 兼容视觉接口（默认推荐 `gpt-6.1-terra`，支持自定义任意兼容模型）逐道拆解克重与营养素，支持滑块调克重、一句文字二次重估，并一键存为常吃菜或套餐。
  - **无 API 优雅退化**：内置 220+ 条高频中餐/食堂菜/水果本地库（支持中文与拼音检索），未配 Key 或额度用尽时核心记账与量化分析 100% 正常工作。
- **体重平滑与 14 天 Adaptive TDEE 闭环**
  - 7 日日期间隔加权 EWMA 平滑曲线，屏蔽单日水分波动；
  - 记录满 14 天后结合 Theil-Sen 稳健斜率反推真实代谢消耗（Adaptive TDEE），配合 Mifflin-St Jeor 安全护栏给出客观每日预算与预计达标日期。
- **运动记录**：直接手录（如读取手表运动大卡）、40 项内置 METs 运动按最新体重自动换算、或自然语言 AI 估算。
- **多端家庭极简联动**：Argon2id + 30 天 HttpOnly Cookie 多设备同时在线；数据按 `user_id` 严格隔离，首页提供克制的伴侣今日进度条（默认隐藏体重原值，可自主开关）与轻「加油」。
- **冷静低饱和灰黑白 UI**：去食欲化冷灰石板配色 + `tabular-nums` 等宽数字，支持亮/暗模式切换与移动端 PWA 添加到主屏幕。

---

## 快速体验（含 18 天演示数据）

```bash
# 构建前端并编译 Release 单二进制，使用内置演示数据在 16840 端口启动
make demo
```

浏览器打开 `http://127.0.0.1:16840`，使用演示账号 `alex` / `demo1234`（或伴侣账号 `lin` / `demo1234`）即可立即查看 18 天体重趋势、Adaptive TDEE 反推、常吃食堂套餐与家庭进度联动。

---

## 正式自托管启动

```bash
# 1. 构建前端与单二进制
make release

# 2. 启动服务（默认监听 127.0.0.1:16840，数据存于 ~/.local/share/calor）
./target/release/calor serve

# 在线热备 SQLite（不中断运行中服务）
./target/release/calor backup --output ./calor-backup.db
```

外网访问推荐在前面挂一层反向代理或隧道（如 Cloudflare Tunnel、Tailscale Serve 或 Caddy）提供 HTTPS；当存在 `X-Forwarded-Proto: https` 或设置 `CALOR_SECURE_COOKIE=true` 时，会话 Cookie 会自动启用 `Secure`。

### 配置 AI 视觉 API Key（两种方式任选其一）

1. **网页端配置（推荐）**：登录后进入 **设置 → AI 配置（家庭共享）**，填入 `Base URL`、`Model`（默认 `gpt-6.1-terra`，也可一键切 `gpt-6-luna` 等）与 `API Key`，保存后点击「测试连接」验证即可。密钥仅存本地 SQLite 且接口脱敏，家庭成员共享。
2. **环境变量配置**：启动时传入 `CALOR_OPENAI_API_KEY`（可选 `CALOR_OPENAI_BASE_URL`、`CALOR_OPENAI_MODEL`）；若数据库已保存配置则以数据库为准。

---

## 工程门禁（Cantus）

```bash
make check
```
