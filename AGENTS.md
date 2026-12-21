# Calor 仓库协作约定

默认中文沟通与中文 UI；代码标识符、协议字段与 CLI 参数使用英文。

## 核心铁律（以 `cantus.toml` 和 `docs/00-architecture.md` 为唯一真值）

1. **严格分层**：`cal-core` 零 IO / 零网络 / 零 DB / `#![forbid(unsafe_code)]`；`rusqlite` 仅限 `cal-store`；`reqwest` 仅限 `cal-ai`。
2. **错误处理**：所有 Rust 生产代码禁止 `unwrap()`、`expect()`、`panic!()`（`#[cfg(test)]` 测试模块可按需豁免）。库层使用 `thiserror`，服务层返回结构化 JSON 错误。
3. **无 API 必可用**：AI 识图与文字估算为增强能力；配置缺失或上游报错必须优雅降级，不影响本地食物库、常吃菜、套餐、运动与体重核心功能。
4. **冷静克制 UI**：低饱和度灰黑白/冷灰基调，禁止高饱和暖红/橙/亮绿，所有计量数字使用 `tabular-nums`。
5. **合并门禁**：
   ```bash
   cargo fmt --all -- --check
   cargo clippy --workspace --all-targets -- -D warnings
   cargo test --workspace
   (cd web && pnpm typecheck && pnpm build)
   cantus check --strict
   ```
6. **洁癖**：不留死代码或未完成占位注释；不添加 AI 归属署名（`Co-Authored-By`）。
