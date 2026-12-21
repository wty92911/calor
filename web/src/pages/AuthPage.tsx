import { Moon, Sun } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  formatApiError,
  login,
  registerWithInvite,
  setupHousehold,
} from "../api/client";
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
    <div className="flex min-h-screen flex-col justify-between bg-[var(--cal-canvas)] px-4 py-6 text-[var(--cal-ink)]">
      <div className="mx-auto flex w-full max-w-md items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--cal-ink)] text-xs font-semibold text-[var(--cal-surface)]">
            C
          </div>
          <span className="text-sm font-semibold tracking-tight">Calor</span>
          <span className="text-xs text-[var(--cal-ink-muted)]">个人减脂量化</span>
        </div>

        <button
          type="button"
          onClick={onToggleDarkMode}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface)] text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
          aria-label="切换深浅色主题"
        >
          {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      <main className="mx-auto my-8 w-full max-w-md">
        <div className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] p-6">
          {needsSetup ? (
            <div className="mb-5">
              <span className="inline-block rounded border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--cal-ink-secondary)]">
                首次启动初始化
              </span>
              <h1 className="mt-2 text-lg font-semibold tracking-tight">
                创建首个家庭管理员账号
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-[var(--cal-ink-secondary)]">
                初始化完成后将自动关闭公开注册。伴侣可通过设置页生成的 24 小时邀请码加入。
              </p>
            </div>
          ) : (
            <div className="mb-5">
              <div className="grid grid-cols-2 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-surface-muted)] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setTab("login");
                    setErrorMsg(null);
                  }}
                  className={`rounded-md py-1.5 font-medium transition-colors ${
                    tab === "login"
                      ? "bg-[var(--cal-surface)] text-[var(--cal-ink)]"
                      : "text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
                  }`}
                >
                  账号登录
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab("register");
                    setErrorMsg(null);
                  }}
                  className={`rounded-md py-1.5 font-medium transition-colors ${
                    tab === "register"
                      ? "bg-[var(--cal-surface)] text-[var(--cal-ink)]"
                      : "text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
                  }`}
                >
                  使用邀请码加入家庭
                </button>
              </div>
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
                <label className="mb-1 block text-xs font-medium text-[var(--cal-ink-secondary)]">
                  家庭邀请码（6 位）
                </label>
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="例如 A8K3M9"
                  maxLength={12}
                  autoComplete="off"
                  className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-sm tracking-widest uppercase tabular-nums text-[var(--cal-ink)] placeholder:tracking-normal placeholder:normal-case placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--cal-ink-secondary)]">
                用户名
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="英文字母或数字，如 terry"
                autoComplete="username"
                className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-sm text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
              />
            </div>

            {(needsSetup || tab === "register") && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--cal-ink-secondary)]">
                  家庭显示昵称
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="在家庭今日进度条展示的称呼"
                  autoComplete="nickname"
                  className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-sm text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--cal-ink-secondary)]">
                登录密码
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  needsSetup || tab === "register" ? "设置至少 6 位登录密码" : "输入密码"
                }
                autoComplete={
                  needsSetup || tab === "register" ? "new-password" : "current-password"
                }
                className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-2 text-sm text-[var(--cal-ink)] placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--cal-ink-secondary)]">
                当前设备标识
              </label>
              <input
                type="text"
                value={deviceLabel}
                onChange={(e) => setDeviceLabel(e.target.value)}
                placeholder="如 iPhone 浏览器 / Mac 浏览器"
                className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] px-3 py-1.5 text-xs text-[var(--cal-ink-secondary)] placeholder:text-[var(--cal-ink-muted)] focus:border-[var(--cal-ink-secondary)] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 w-full rounded-lg bg-[var(--cal-ink)] px-4 py-2.5 text-sm font-medium text-[var(--cal-surface)] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {submitting
                ? "处理中…"
                : needsSetup
                  ? "完成初始化并登录"
                  : tab === "register"
                    ? "加入家庭并登录"
                    : "登录"}
            </button>
          </form>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-md text-center text-[11px] text-[var(--cal-ink-muted)]">
        自托管 SQLite 本地存储 · 支持多设备独立 30 天会话
      </footer>
    </div>
  );
}
