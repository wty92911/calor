# CALOR-02 · SQLite WAL 存储与图片管理契约（`cal-store`）

> 父契约：`CALOR-00`；依赖：`CALOR-01`。`cal-store` 独占 `rusqlite` 与本地图片目录读写。

## 1. 边界与不变量

1. SQLite 打开时强制启用 `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;`；Schema 迁移具备幂等版本号，反复启动安全。
2. **严格用户隔离**：除家庭登录、全局 `ai_settings`（家庭共享一份 OpenAI 配置，避免重复配 Key）与显式只读 `get_family_today_summary` 外，所有业务查询与修改均以 `user_id` 作为必传条件。
3. **幂等与一致性**：
   - `weight_logs` 按 `(user_id, date)` 唯一约束，同一天重复记录自动 `UPSERT` 更新当日体重，避免出现脏重复点。
   - 多设备 Session 仅存储 `token_hash`（SHA-256），支持按设备列举/登出与过期清理。
   - 记录饮食使用常吃菜或套餐时，自动递增对应 `use_count`，让食堂常吃菜自然浮在最前。
4. **本地图片安全**：仅接受白名单扩展名（`jpg`/`jpeg`/`png`/`webp`），单张上限 5 MiB，强制生成 UUID 文件名写入 `<data_dir>/photos/<user_id>/<uuid>.<ext>`，读取时校验文件归属当前 `user_id` 且禁止任何 `..` 或路径分隔符。
5. **在线热备份**：提供 `backup_to(dest_path)`，使用 SQLite Backup API 安全生成一致性快照，不中断运行中服务。

## 2. 验收判据

- 基于临时目录/内存 SQLite 的全量集成测试：迁移幂等、用户数据隔离（A 无法读写删 B 的记录）、同日体重 UPSERT、常吃菜/套餐频次递增、家庭今日摘要隐私开关（体重原值隐藏/开启）、图片安全校验与在线热备全部通过。
