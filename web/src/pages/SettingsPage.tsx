import {
  Check,
  Copy,
  Download,
  KeyRound,
  LogOut,
  MonitorSmartphone,
  Moon,
  Plus,
  RefreshCw,
  Shield,
  UserPlus,
  Users,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import {
  createFamilyInvite,
  createFamilyMember,
  exportUrl,
  formatApiError,
  getAiSettings,
  listFamilyMembers,
  listSessions,
  logout,
  revokeSession,
  testAiSettings,
  updateAiSettings,
  updateMyPrivacy,
} from "../api/client";
import type {
  AiSettingsResponse,
  AiTestResponse,
  FamilyInviteResponse,
  FamilyMemberInfo,
  SessionInfo,
  UserSummary,
} from "../api/types";
import { formatDateTimeShort } from "../utils/format";

interface SettingsPageProps {
  currentUser: UserSummary;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onUserUpdated: (user: UserSummary) => void;
  onAiSettingsUpdated: () => void;
  onLoggedOut: () => void;
  onToast: (message: string, tone?: "default" | "error") => void;
}

export function SettingsPage({
  currentUser,
  darkMode,
  onToggleDarkMode,
  onUserUpdated,
  onAiSettingsUpdated,
  onLoggedOut,
  onToast,
}: SettingsPageProps) {
  // 1. AI Configuration (Household Shared)
  const [aiSettings, setAiSettings] = useState<AiSettingsResponse | null>(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [savingAi, setSavingAi] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<AiTestResponse | null>(null);

  // 2. My Privacy & Display Name
  const [displayName, setDisplayName] = useState(currentUser.display_name);
  const [shareSummary, setShareSummary] = useState(currentUser.share_daily_summary);
  const [shareWeight, setShareWeight] = useState(currentUser.share_weight_value);
  const [savingPrivacy, setSavingPrivacy] = useState(false);

  // 3. Household Members & Admin Controls
  const [members, setMembers] = useState<FamilyMemberInfo[]>([]);
  const [invite, setInvite] = useState<FamilyInviteResponse | null>(null);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const [showCreateMember, setShowCreateMember] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [creatingMember, setCreatingMember] = useState(false);

  // 4. Multi-device Sessions
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const isAdmin = currentUser.role === "admin";

  useEffect(() => {
    setDisplayName(currentUser.display_name);
    setShareSummary(currentUser.share_daily_summary);
    setShareWeight(currentUser.share_weight_value);
  }, [currentUser]);

  const loadSettingsData = useCallback(async () => {
    try {
      const [aiRes, memRes, sessRes] = await Promise.all([
        getAiSettings(),
        listFamilyMembers(),
        listSessions(),
      ]);
      setAiSettings(aiRes);
      setBaseUrl(aiRes.base_url);
      setModel(aiRes.model);
      setMembers(memRes);
      setSessions(sessRes);
    } catch (err) {
      onToast(formatApiError(err, "加载系统设置失败"), "error");
    }
  }, [onToast]);

  useEffect(() => {
    void loadSettingsData();
  }, [loadSettingsData]);

  // -------------------------------------------------------------------------
  // AI Settings Handlers
  // -------------------------------------------------------------------------
  async function handleSaveAi(e: FormEvent) {
    e.preventDefault();
    setSavingAi(true);
    setAiTestResult(null);
    try {
      const updated = await updateAiSettings({
        base_url: baseUrl.trim(),
        model: model.trim(),
        api_key: apiKeyInput.trim().length > 0 ? apiKeyInput.trim() : undefined,
      });
      setAiSettings(updated);
      setBaseUrl(updated.base_url);
      setModel(updated.model);
      setApiKeyInput("");
      onToast("已保存家庭共享 AI 配置");
      onAiSettingsUpdated();
    } catch (err) {
      onToast(formatApiError(err, "保存 AI 配置失败"), "error");
    } finally {
      setSavingAi(false);
    }
  }

  async function handleClearAiKey() {
    setSavingAi(true);
    setAiTestResult(null);
    try {
      const updated = await updateAiSettings({
        base_url: baseUrl.trim(),
        model: model.trim(),
        clear_api_key: true,
      });
      setAiSettings(updated);
      setApiKeyInput("");
      onToast("已清除已保存的 API Key");
      onAiSettingsUpdated();
    } catch (err) {
      onToast(formatApiError(err, "清除 API Key 失败"), "error");
    } finally {
      setSavingAi(false);
    }
  }

  async function handleTestAi() {
    setTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await testAiSettings();
      setAiTestResult(res);
    } catch (err) {
      const msg = formatApiError(err, "AI 连通性测试失败");
      setAiTestResult({
        ok: false,
        latency_ms: 0,
        model: model || "",
        message: msg,
      });
    } finally {
      setTestingAi(false);
    }
  }

  // -------------------------------------------------------------------------
  // Privacy & Family Handlers
  // -------------------------------------------------------------------------
  async function handleSavePrivacy(e: FormEvent) {
    e.preventDefault();
    const cleanName = displayName.trim();
    if (!cleanName) {
      onToast("显示昵称不能为空", "error");
      return;
    }
    setSavingPrivacy(true);
    try {
      const updated = await updateMyPrivacy({
        display_name: cleanName,
        share_daily_summary: shareSummary,
        share_weight_value: shareWeight,
      });
      if (updated) {
        onUserUpdated(updated);
      } else {
        onUserUpdated({
          ...currentUser,
          display_name: cleanName,
          share_daily_summary: shareSummary,
          share_weight_value: shareWeight,
        });
      }
      onToast("已更新个人昵称与共享设置");
      const memRes = await listFamilyMembers();
      setMembers(memRes);
    } catch (err) {
      onToast(formatApiError(err, "保存隐私设置失败"), "error");
    } finally {
      setSavingPrivacy(false);
    }
  }

  async function handleGenerateInvite() {
    setCreatingInvite(true);
    setCopiedInvite(false);
    try {
      const res = await createFamilyInvite();
      setInvite(res);
    } catch (err) {
      onToast(formatApiError(err, "生成邀请码失败"), "error");
    } finally {
      setCreatingInvite(false);
    }
  }

  async function handleCopyInvite() {
    if (!invite) {
      return;
    }
    try {
      await navigator.clipboard.writeText(invite.code);
      setCopiedInvite(true);
      onToast("邀请码已复制到剪贴板");
      window.setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      onToast("复制失败，请手动选中邀请码复制", "error");
    }
  }

  async function handleCreateMember(e: FormEvent) {
    e.preventDefault();
    const cleanUser = newUsername.trim();
    const cleanDisplay = newDisplayName.trim() || cleanUser;
    if (!cleanUser || !newPassword) {
      onToast("请填写伴侣用户名与登录密码", "error");
      return;
    }
    setCreatingMember(true);
    try {
      await createFamilyMember({
        username: cleanUser,
        display_name: cleanDisplay,
        password: newPassword,
      });
      onToast(`已为「${cleanDisplay}」创建家庭账号`);
      setNewUsername("");
      setNewDisplayName("");
      setNewPassword("");
      setShowCreateMember(false);
      const memRes = await listFamilyMembers();
      setMembers(memRes);
    } catch (err) {
      onToast(formatApiError(err, "创建家庭成员失败"), "error");
    } finally {
      setCreatingMember(false);
    }
  }

  // -------------------------------------------------------------------------
  // Sessions & Logout Handlers
  // -------------------------------------------------------------------------
  async function handleRevokeSession(id: string) {
    setRevokingId(id);
    try {
      await revokeSession(id);
      onToast("已撤销该设备会话");
      const sessRes = await listSessions();
      setSessions(sessRes);
    } catch (err) {
      onToast(formatApiError(err, "撤销会话失败"), "error");
    } finally {
      setRevokingId(null);
    }
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      onLoggedOut();
    } catch (err) {
      onToast(formatApiError(err, "退出登录失败"), "error");
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <p className="quiet break-all">
        {currentUser.display_name} · @{currentUser.username} · {isAdmin ? "管理员" : "家庭成员"}
      </p>
      <section className="surface divide-y divide-[var(--cal-border)] px-4">
        <label className="flex min-h-14 items-center gap-3">
          <Moon size={18} />
          深色模式
          <input
            type="checkbox"
            role="switch"
            className="switch ml-auto"
            checked={darkMode}
            onChange={onToggleDarkMode}
          />
        </label>
        <details className="settings-group">
          <summary>
            <KeyRound size={18} />
            家庭共享 AI
            <span className="quiet ml-auto">{aiSettings?.has_api_key ? "已配置" : "未配置"}</span>
          </summary>
          <form onSubmit={(e) => void handleSaveAi(e)} className="mt-3.5 space-y-3">
            <div>
              <label
                htmlFor="baseUrl"
                className="mb-1 block text-xs text-[var(--cal-ink-secondary)]"
              >
                API Base URL
              </label>
              <input
                id="baseUrl"
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="例如 https://api.openai.com/v1"
                className="w-full rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)]"
              />
            </div>

            <div>
              <label htmlFor="model" className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                模型
              </label>
              <input
                id="model"
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="模型名称"
                className="w-full rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)]"
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {["gpt-6.1-terra", "gpt-6-luna", "gpt-6.2-sol"].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setModel(preset)}
                    aria-pressed={model === preset}
                    className={`rounded-full px-2.5 py-1.5 text-xs transition-colors ${
                      model === preset
                        ? "border-[var(--cal-ink)] bg-[var(--cal-ink)] text-[var(--cal-surface)]"
                        : "border-[var(--cal-border)] bg-[var(--cal-surface-muted)] text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <label className="text-[var(--cal-ink-secondary)]">API Key</label>
                {aiSettings?.has_api_key ? (
                  <span className="text-xs text-[var(--cal-ok)] tabular-nums">
                    已配置 {aiSettings.api_key_masked}
                  </span>
                ) : (
                  <span className="text-xs text-[var(--cal-ink-muted)]">尚未设置密钥</span>
                )}
              </div>
              <input
                type="password"
                aria-label="API Key"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={aiSettings?.has_api_key ? "留空保留原密钥" : "输入密钥"}
                autoComplete="off"
                className="w-full rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)]"
              />
            </div>

            {aiTestResult && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs ${
                  aiTestResult.ok
                    ? "border-[var(--cal-ok)]/40 bg-[var(--cal-surface-muted)]/60 text-[var(--cal-ok)]"
                    : "border-[var(--cal-over)]/40 bg-[var(--cal-surface-muted)]/60 text-[var(--cal-over)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 tabular-nums">
                  <span className="font-medium">{aiTestResult.ok ? "连接成功" : "连接失败"}</span>
                </div>
                {!aiTestResult.ok && <p className="break-all">{aiTestResult.message}</p>}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={testingAi}
                  onClick={() => void handleTestAi()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-sm font-medium text-[var(--cal-ink)] hover:opacity-90 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testingAi ? "animate-spin" : ""}`} />
                  <span>{testingAi ? "测试中…" : "测试连接"}</span>
                </button>

                {aiSettings?.has_api_key && aiSettings.source === "db" && (
                  <button
                    type="button"
                    disabled={savingAi}
                    onClick={() => void handleClearAiKey()}
                    className="rounded-lg px-2 py-2 text-xs text-[var(--cal-ink-secondary)] hover:text-[var(--cal-over)]"
                  >
                    清除密钥
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={savingAi}
                className="rounded-full bg-[var(--cal-ink)] px-4 py-2 text-sm font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
              >
                {savingAi ? "保存中…" : "保存配置"}
              </button>
            </div>
          </form>
        </details>
        <details className="settings-group">
          <summary>
            <Shield size={18} />
            家庭与隐私
            <span className="quiet ml-auto">{members.length} 人</span>
          </summary>
          <div className="mb-4">
            <form onSubmit={(e) => void handleSavePrivacy(e)} className="mt-3 space-y-3">
              <div>
                <label
                  htmlFor="displayName"
                  className="mb-1 block text-xs text-[var(--cal-ink-secondary)]"
                >
                  昵称
                </label>
                <input
                  id="displayName"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-xs text-[var(--cal-ink)]"
                />
              </div>

              <label className="flex cursor-pointer items-start justify-between gap-3 py-2.5">
                <div>
                  <span className="block text-sm font-medium text-[var(--cal-ink)]">
                    共享热量与运动摘要
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={shareSummary}
                  onChange={(e) => setShareSummary(e.target.checked)}
                  className="switch"
                />
              </label>

              <label className="flex cursor-pointer items-start justify-between gap-3 py-2.5">
                <div>
                  <span className="block text-sm font-medium text-[var(--cal-ink)]">
                    共享体重数值
                  </span>
                  <span className="block text-xs text-[var(--cal-ink-muted)]">
                    关闭后仅显示是否称重
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={shareWeight}
                  onChange={(e) => setShareWeight(e.target.checked)}
                  className="switch"
                />
              </label>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingPrivacy}
                  className="rounded-full bg-[var(--cal-ink)] px-4 py-1.5 text-sm font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
                >
                  {savingPrivacy ? "保存中…" : "保存共享设置"}
                </button>
              </div>
            </form>
          </div>

          {/* Household Members List */}
          <div className="border-t border-[var(--cal-border)] pt-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[var(--cal-ink-secondary)]" />
                <h3 className="text-xs font-semibold text-[var(--cal-ink)]">
                  家庭成员（{members.length}）
                </h3>
              </div>
            </div>

            <ul className="mt-2.5 divide-y divide-[var(--cal-border)]">
              {members.map((m) => (
                <li
                  key={m.id}
                  className="flex flex-wrap break-all items-center justify-between gap-2 py-2 first:pt-0 last:pb-0 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-[var(--cal-ink)]">{m.display_name}</span>
                    <span className="ml-1.5 text-[var(--cal-ink-muted)]">@{m.username}</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5 text-xs">
                    <span className="rounded bg-[var(--cal-surface-muted)] px-1.5 py-0.5 text-[var(--cal-ink-secondary)]">
                      {m.role === "admin" ? "管理员" : "成员"}
                    </span>
                    {m.share_daily_summary && (
                      <span className="rounded border border-[var(--cal-border)] px-1.5 py-0.5 text-[var(--cal-ok)]">
                        共享摘要
                      </span>
                    )}
                    {m.share_weight_value && (
                      <span className="rounded border border-[var(--cal-border)] px-1.5 py-0.5 text-[var(--cal-ink-secondary)]">
                        共享体重
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            {/* Admin Controls: Invite Code + Direct Create Partner */}
            {isAdmin && (
              <div className="mt-3.5 space-y-3 border-t border-[var(--cal-border)] pt-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={creatingInvite}
                    onClick={() => void handleGenerateInvite()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cal-ink)] px-3 py-1.5 text-sm font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{creatingInvite ? "生成中…" : "生成邀请码"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowCreateMember((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--cal-surface-muted)] px-3 py-1.5 text-sm font-medium text-[var(--cal-ink)]"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>{showCreateMember ? "收起" : "添加成员"}</span>
                  </button>
                </div>

                {invite && (
                  <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div>
                      <span className="block text-xs text-[var(--cal-ink-muted)]">
                        邀请码（有效至 {formatDateTimeShort(invite.expires_at)}）
                      </span>
                      <span className="mt-0.5 block font-mono text-lg font-semibold tracking-[0.2em] tabular-nums text-[var(--cal-ink)]">
                        {invite.code}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyInvite()}
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--cal-surface-muted)] px-2.5 py-1.5 text-sm font-medium text-[var(--cal-ink)]"
                    >
                      {copiedInvite ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[var(--cal-ok)]" />
                          <span>已复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>复制</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {showCreateMember && (
                  <form onSubmit={(e) => void handleCreateMember(e)} className="space-y-2.5">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={newUsername}
                        onChange={(e) => setNewUsername(e.target.value)}
                        placeholder="伴侣用户名（英文/数字）"
                        className="rounded-lg bg-[var(--cal-surface-muted)] px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={newDisplayName}
                        onChange={(e) => setNewDisplayName(e.target.value)}
                        placeholder="显示昵称"
                        className="rounded-lg bg-[var(--cal-surface-muted)] px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="初始登录密码（至少 6 位）"
                        className="min-w-0 flex-1 rounded-lg bg-[var(--cal-surface-muted)] px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={creatingMember}
                        className="shrink-0 rounded-md bg-[var(--cal-ink)] px-3.5 py-1.5 text-sm font-medium text-[var(--cal-surface)]"
                      >
                        {creatingMember ? "创建中…" : "创建"}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </details>
        <details className="settings-group">
          <summary>
            <MonitorSmartphone size={18} />
            登录设备
            <span className="quiet ml-auto">{sessions.length} 台</span>
          </summary>
          {sessions.length === 0 ? (
            <p className="mt-3 text-xs text-[var(--cal-ink-muted)]">暂无登录设备</p>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--cal-border)]">
              {sessions.map((sess) => (
                <li
                  key={sess.id}
                  className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium text-[var(--cal-ink)]">
                        {sess.device_label || "Web 浏览器"}
                      </span>
                      {sess.is_current && (
                        <span className="rounded border border-[var(--cal-ok)]/40 bg-[var(--cal-surface-muted)] px-1.5 py-0.5 text-xs text-[var(--cal-ok)]">
                          当前设备
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--cal-ink-muted)] tabular-nums">
                      最近使用 {formatDateTimeShort(sess.last_seen_at)} · 登录于{" "}
                      {formatDateTimeShort(sess.created_at)}
                    </p>
                  </div>

                  {!sess.is_current && (
                    <button
                      type="button"
                      disabled={revokingId === sess.id}
                      onClick={() => void handleRevokeSession(sess.id)}
                      className="shrink-0 rounded-md border border-[var(--cal-border)] px-2.5 py-1 text-xs text-[var(--cal-ink-secondary)] hover:bg-[var(--cal-surface-muted)] hover:text-[var(--cal-over)] disabled:opacity-50"
                    >
                      {revokingId === sess.id ? "撤销中…" : "撤销"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </details>
        <details className="settings-group">
          <summary>
            <Download size={18} />
            导出数据
          </summary>
          <div className="flex gap-3">
            {(["json", "csv"] as const).map((format) => (
              <a
                key={format}
                href={exportUrl(format)}
                download
                className="flex min-h-11 flex-1 items-center justify-center rounded-xl bg-[var(--cal-surface-muted)] text-sm font-medium"
              >
                {format.toUpperCase()}
              </a>
            ))}
          </div>
        </details>
      </section>
      <button
        type="button"
        onClick={handleLogout}
        disabled={loggingOut}
        className="surface flex min-h-14 w-full items-center justify-center gap-2 text-[var(--cal-over)]"
      >
        <LogOut size={17} />
        {loggingOut ? "退出中…" : "退出此设备"}
      </button>
    </div>
  );
}
