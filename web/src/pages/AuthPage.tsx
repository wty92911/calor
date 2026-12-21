import { Moon, Sun } from "lucide-react";
import { type FormEvent, useState } from "react";
import { formatApiError, login, registerWithInvite, setupHousehold } from "../api/client";
import type { UserSummary } from "../api/types";
import { detectDeviceLabel } from "../utils/format";

interface AuthPageProps {
  needsSetup: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onAuthenticated: (user: UserSummary) => void;
}

type AuthTab = "login" | "register";

export function AuthPage({
  needsSetup,
  darkMode,
  onToggleDarkMode,
  onAuthenticated,
}: AuthPageProps) {
  const [tab, setTab] = useState<AuthTab>("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [deviceLabel, setDeviceLabel] = useState(() => detectDeviceLabel());
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const cleanUsername = username.trim();
    const cleanDevice = deviceLabel.trim() || detectDeviceLabel();

    if (!cleanUsername || !password) {
      setErrorMsg("请填写用户名与密码");
      return;
    }

    setSubmitting(true);
    try {
      if (needsSetup) {
        const cleanDisplay = displayName.trim() || cleanUsername;
        const res = await setupHousehold({
          username: cleanUsername,
          display_name: cleanDisplay,
          password,
          device_label: cleanDevice,
        });
        onAuthenticated(res.user);
        return;
      }

      if (tab === "register") {
        const cleanInvite = inviteCode.trim().toUpperCase();
        if (!cleanInvite) {
          setErrorMsg("请输入 6 位家庭邀请码");
          return;
        }
        const cleanDisplay = displayName.trim() || cleanUsername;
        const res = await registerWithInvite({
          invite_code: cleanInvite,
          username: cleanUsername,
          display_name: cleanDisplay,
          password,
          device_label: cleanDevice,
        });
        onAuthenticated(res.user);
        return;
      }

      const res = await login({
        username: cleanUsername,
        password,
        device_label: cleanDevice,
      });
      onAuthenticated(res.user);
    } catch (err) {
      setErrorMsg(formatApiError(err, "认证失败，请检查输入信息"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-12">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Calor</h1>
        <button
          type="button"
          onClick={onToggleDarkMode}
          className="icon-button"
          aria-label="切换深浅色主题"
        >
          {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      <main>
        <div className="surface p-5">
          {needsSetup ? (
            <h2 className="mb-5 text-lg font-semibold">创建家庭管理员账号</h2>
          ) : (
            <div className="segments mb-5" role="group" aria-label="账号">
              {(["login", "register"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={tab === mode}
                  onClick={() => {
                    setTab(mode);
                    setErrorMsg(null);
                  }}
                >
                  {mode === "login" ? "登录" : "加入家庭"}
                </button>
              ))}
            </div>
          )}

          {errorMsg && (
            <div className="mb-4 rounded-lg border border-[var(--cal-over)]/40 bg-[var(--cal-surface-muted)] px-3 py-2 text-xs text-[var(--cal-over)]">
              {errorMsg}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            {!needsSetup && tab === "register" && (
              <div>
                <label
                  htmlFor="inviteCode"
                  className="mb-1 block text-xs font-medium text-[var(--cal-ink-secondary)]"
                >
                  家庭邀请码（6 位）
                </label>
                <input
                  id="inviteCode"
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="例如 A8K3M9"
                  maxLength={12}
                  autoComplete="off"
                  className="w-full rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-sm tracking-widest uppercase tabular-nums text-[var(--cal-ink)] placeholder:tracking-normal placeholder:normal-case placeholder:text-[var(--cal-ink-muted)]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="username"
                className="mb-1 block text-xs font-medium text-[var(--cal-ink-secondary)]"
              >
                用户名
              </label>
              <input
                id="username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="字母或数字"
                autoComplete="username"
                className="w-full rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-sm text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)]"
              />
            </div>

            {(needsSetup || tab === "register") && (
              <div>
                <label
                  htmlFor="displayName"
                  className="mb-1 block text-xs font-medium text-[var(--cal-ink-secondary)]"
                >
                  家庭显示昵称
                </label>
                <input
                  id="displayName"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="昵称（可选）"
                  autoComplete="nickname"
                  className="w-full rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-sm text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="password"
                className="mb-1 block text-xs font-medium text-[var(--cal-ink-secondary)]"
              >
                登录密码
              </label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={needsSetup || tab === "register" ? "至少 6 位" : "输入密码"}
                autoComplete={
                  needsSetup || tab === "register" ? "new-password" : "current-password"
                }
                className="w-full rounded-xl bg-[var(--cal-surface-muted)] px-3 py-2 text-sm text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)]"
              />
            </div>

            <details>
              <summary className="py-2 text-sm text-[var(--cal-ink-secondary)]">设备名称</summary>
              <input
                aria-label="设备名称"
                className="w-full rounded-lg bg-[var(--cal-surface-muted)] px-3 py-2"
                value={deviceLabel}
                onChange={(e) => setDeviceLabel(e.target.value)}
              />
            </details>

            <button type="submit" disabled={submitting} className="primary mt-2 w-full">
              {submitting
                ? "处理中…"
                : needsSetup
                  ? "创建并登录"
                  : tab === "register"
                    ? "加入家庭"
                    : "登录"}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
