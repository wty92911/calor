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
  Sun,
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

const AI_SOURCE_LABELS: Record<AiSettingsResponse["source"], string> = {
  db: "数据库配置",
  env: "环境变量",
  none: "未配置",
};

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
  const [shareSummary, setShareSummary] = useState(
    currentUser.share_daily_summary,
  );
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
      if (res.ok) {
        onToast(`AI 连通正常（${res.latency_ms} ms）`);
      } else {
        onToast(res.message || "AI 测试未通过", "error");
      }
    } catch (err) {
      const msg = formatApiError(err, "AI 连通性测试失败");
      setAiTestResult({
        ok: false,
        latency_ms: 0,
        model: model || "",
        message: msg,
      });
      onToast(msg, "error");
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
      onToast(`已生成 24 小时邀请码：${res.code}`);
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
    <div className="space-y-4">
      <header className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] px-4 py-3">
        <h1 className="text-base font-semibold tracking-tight text-[var(--cal-ink)]">
          设置、家庭与数据
        </h1>
        <p className="text-xs text-[var(--cal-ink-secondary)]">
          当前账号：{currentUser.display_name}（@{currentUser.username} ·{" "}
          {isAdmin ? "管理员" : "家庭成员"}）
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Column: AI Config + Data Export & Account */}
        <div className="space-y-4 lg:col-span-6">
          {/* Section 1: Household Shared AI Settings */}
          <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[var(--cal-ink-secondary)]" />
                <h2 className="text-sm font-semibold tracking-tight">
                  AI 配置（家庭共享）
                </h2>
              </div>
              {aiSettings && (
                <span className="rounded border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-2 py-0.5 text-[11px] text-[var(--cal-ink-secondary)]">
                  来源：{AI_SOURCE_LABELS[aiSettings.source]}
                </span>
              )}
            </div>

            <p className="mt-1 text-xs text-[var(--cal-ink-secondary)]">
              支持任意 OpenAI 兼容视觉大模型接口。未配置时本地食物库、套餐与 METs 功能仍 100% 可用。
            </p>

            <form
              onSubmit={(e) => void handleSaveAi(e)}
              className="mt-3.5 space-y-3"
            >
              <div>
                <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                  API Base URL
                </label>
                <input
                  type="text"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="例如 https://api.openai.com/v1"
                  className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                  模型名称 (Model)
                </label>
                <input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="例如 gpt-6.1-terra / gpt-6-luna / gpt-6.2-sol"
                  className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                />
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {[
                    { id: "gpt-6.1-terra", label: "gpt-6.1-terra · 视觉推荐" },
                    { id: "gpt-6-luna", label: "gpt-6-luna · 极致省钱" },
                    { id: "gpt-6.2-sol", label: "gpt-6.2-sol · 均衡" },
                  ].map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setModel(preset.id)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
                        model === preset.id
                          ? "border-[var(--cal-ink)] bg-[var(--cal-ink)] text-[var(--cal-surface)]"
                          : "border-[var(--cal-border)] bg-[var(--cal-surface-muted)] text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <label className="text-[var(--cal-ink-secondary)]">
                    API Key
                  </label>
                  {aiSettings?.has_api_key ? (
                    <span className="text-[11px] text-[var(--cal-ok)] tabular-nums">
                      已配置 {aiSettings.api_key_masked}
                    </span>
                  ) : (
                    <span className="text-[11px] text-[var(--cal-ink-muted)]">
                      尚未设置密钥
                    </span>
                  )}
                </div>
                <input
                  type="password"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder={
                    aiSettings?.has_api_key
                      ? "留空保留现有密钥，输入新值则覆盖"
                      : "输入 API Key (sk-...)"
                  }
                  autoComplete="off"
                  className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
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
                    <span className="font-medium">
                      {aiTestResult.ok ? "连接成功" : "连接失败"}
                    </span>
                    {aiTestResult.latency_ms > 0 && (
                      <span>{aiTestResult.latency_ms} ms</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] opacity-90">
                    {aiTestResult.message}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={testingAi}
                    onClick={() => void handleTestAi()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-3 py-2 text-xs font-medium text-[var(--cal-ink)] hover:opacity-90 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${testingAi ? "animate-spin" : ""}`}
                    />
                    <span>{testingAi ? "测试中…" : "测试连接"}</span>
                  </button>

                  {aiSettings?.has_api_key && aiSettings.source === "db" && (
                    <button
                      type="button"
                      disabled={savingAi}
                      onClick={() => void handleClearAiKey()}
                      className="rounded-lg border border-[var(--cal-border)] px-2.5 py-2 text-xs text-[var(--cal-ink-secondary)] hover:text-[var(--cal-over)]"
                    >
                      清除密钥
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={savingAi}
                  className="rounded-lg bg-[var(--cal-ink)] px-4 py-2 text-xs font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
                >
                  {savingAi ? "保存中…" : "保存配置"}
                </button>
              </div>
            </form>
          </section>

          {/* Section 4: Data Export, Appearance & Logout */}
          <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4 space-y-4">
            <div>
              <div className="flex items-center gap-2">
                <Download className="h-4 w-4 text-[var(--cal-ink-secondary)]" />
                <h2 className="text-sm font-semibold tracking-tight">
                  数据导出与外观
                </h2>
              </div>
              <p className="mt-1 text-xs text-[var(--cal-ink-secondary)]">
                导出当前账号全部体重、饮食、运动与档案历史，数据完全归你所有。
              </p>

              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <a
                  href={exportUrl("json")}
                  download
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-3 py-2 text-xs font-medium text-[var(--cal-ink)] hover:opacity-90"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>导出全量 JSON</span>
                </a>
                <a
                  href={exportUrl("csv")}
                  download
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-3 py-2 text-xs font-medium text-[var(--cal-ink)] hover:opacity-90"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>导出 CSV 表格</span>
                </a>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-[var(--cal-border)] pt-3.5">
              <div>
                <p className="text-xs font-medium text-[var(--cal-ink)]">
                  界面配色模式
                </p>
                <p className="text-[11px] text-[var(--cal-ink-muted)]">
                  {darkMode ? "深色冷曜石模式" : "亮色冷纸模式"}
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleDarkMode}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-3 py-1.5 text-xs font-medium text-[var(--cal-ink)]"
              >
                {darkMode ? (
                  <>
                    <Sun className="h-3.5 w-3.5" />
                    <span>切换亮色</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5" />
                    <span>切换深色</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center justify-between border-t border-[var(--cal-border)] pt-3.5">
              <div>
                <p className="text-xs font-medium text-[var(--cal-ink)]">
                  退出当前设备登录
                </p>
                <p className="text-[11px] text-[var(--cal-ink-muted)]">
                  仅注销本浏览器会话，不影响其他已登录设备
                </p>
              </div>
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => void handleLogout()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cal-border)] px-3 py-1.5 text-xs font-medium text-[var(--cal-over)] hover:bg-[var(--cal-surface-muted)] disabled:opacity-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{loggingOut ? "退出中…" : "退出登录"}</span>
              </button>
            </div>
          </section>
        </div>

        {/* Right Column: Family Members & Privacy + Multi-device Sessions */}
        <div className="space-y-4 lg:col-span-6">
          {/* Section 2: Privacy & Household Members */}
          <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4 space-y-4">
            <div>
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-[var(--cal-ink-secondary)]" />
                <h2 className="text-sm font-semibold tracking-tight">
                  个人隐私与家庭共享
                </h2>
              </div>

              <form
                onSubmit={(e) => void handleSavePrivacy(e)}
                className="mt-3 space-y-3"
              >
                <div>
                  <label className="mb-1 block text-xs text-[var(--cal-ink-secondary)]">
                    家庭显示昵称
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-xs text-[var(--cal-ink)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                  />
                </div>

                <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2.5">
                  <div>
                    <span className="block text-xs font-medium text-[var(--cal-ink)]">
                      向伴侣展示今日热量与运动摘要
                    </span>
                    <span className="block text-[11px] text-[var(--cal-ink-muted)]">
                      在家庭今日进度条显示你的摄入/目标、运动消耗与连续打卡天数
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={shareSummary}
                    onChange={(e) => setShareSummary(e.target.checked)}
                    className="mt-0.5 accent-[var(--cal-ink)]"
                  />
                </label>

                <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2.5">
                  <div>
                    <span className="block text-xs font-medium text-[var(--cal-ink)]">
                      公开具体体重数值（kg）
                    </span>
                    <span className="block text-[11px] text-[var(--cal-ink-muted)]">
                      关闭时伴侣仅可见「已称重 / 未称重」，不暴露具体公斤数
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={shareWeight}
                    onChange={(e) => setShareWeight(e.target.checked)}
                    className="mt-0.5 accent-[var(--cal-ink)]"
                  />
                </label>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingPrivacy}
                    className="rounded-lg bg-[var(--cal-ink)] px-4 py-1.5 text-xs font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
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
                    className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-[var(--cal-ink)]">
                        {m.display_name}
                      </span>
                      <span className="ml-1.5 text-[var(--cal-ink-muted)]">
                        @{m.username}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 text-[10px]">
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
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--cal-ink)] px-3 py-1.5 text-xs font-medium text-[var(--cal-surface)] hover:opacity-90 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>
                        {creatingInvite ? "生成中…" : "生成 24h 家庭邀请码"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowCreateMember((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-3 py-1.5 text-xs font-medium text-[var(--cal-ink)]"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>
                        {showCreateMember ? "收起建号表单" : "直接为伴侣建号"}
                      </span>
                    </button>
                  </div>

                  {invite && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2.5">
                      <div>
                        <span className="block text-[11px] text-[var(--cal-ink-muted)]">
                          一次性家庭邀请码（有效至{" "}
                          {formatDateTimeShort(invite.expires_at)}）
                        </span>
                        <span className="mt-0.5 block font-mono text-lg font-semibold tracking-[0.2em] tabular-nums text-[var(--cal-ink)]">
                          {invite.code}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyInvite()}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--cal-ink)]"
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
                    <form
                      onSubmit={(e) => void handleCreateMember(e)}
                      className="space-y-2.5 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] p-3"
                    >
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          value={newUsername}
                          onChange={(e) => setNewUsername(e.target.value)}
                          placeholder="伴侣用户名（英文/数字）"
                          className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          value={newDisplayName}
                          onChange={(e) => setNewDisplayName(e.target.value)}
                          placeholder="显示昵称"
                          className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="初始登录密码（至少 6 位）"
                          className="min-w-0 flex-1 rounded-md border border-[var(--cal-border)] bg-[var(--cal-surface)] px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="submit"
                          disabled={creatingMember}
                          className="shrink-0 rounded-md bg-[var(--cal-ink)] px-3.5 py-1.5 text-xs font-medium text-[var(--cal-surface)]"
                        >
                          {creatingMember ? "创建中…" : "创建"}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Section 3: Active Multi-device Sessions */}
          <section className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MonitorSmartphone className="h-4 w-4 text-[var(--cal-ink-secondary)]" />
                <h2 className="text-sm font-semibold tracking-tight">
                  多设备登录会话
                </h2>
              </div>
              <span className="text-xs text-[var(--cal-ink-muted)] tabular-nums">
                {sessions.length} 台设备
              </span>
            </div>

            {sessions.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--cal-ink-muted)]">
                暂无活跃会话记录
              </p>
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
                          <span className="rounded border border-[var(--cal-ok)]/40 bg-[var(--cal-surface-muted)] px-1.5 py-0.5 text-[10px] text-[var(--cal-ok)]">
                            当前设备
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--cal-ink-muted)] tabular-nums">
                        最近活跃：{formatDateTimeShort(sess.last_seen_at)} · 登录于{" "}
                        {formatDateTimeShort(sess.created_at)}
                      </p>
                    </div>

                    {!sess.is_current && (
                      <button
                        type="button"
                        disabled={revokingId === sess.id}
                        onClick={() => void handleRevokeSession(sess.id)}
                        className="shrink-0 rounded-md border border-[var(--cal-border)] px-2.5 py-1 text-[11px] text-[var(--cal-ink-secondary)] hover:bg-[var(--cal-surface-muted)] hover:text-[var(--cal-over)] disabled:opacity-50"
                      >
                        {revokingId === sess.id ? "撤销中…" : "撤销"}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
