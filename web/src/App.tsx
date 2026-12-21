import {
  CalendarDays,
  Dumbbell,
  LineChart,
  Moon,
  Settings,
  Sun,
  UtensilsCrossed,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { getAuthStatus, UNAUTHORIZED_EVENT } from "./api/client";
import type { MealType, UserSummary } from "./api/types";
import { ActivityPage } from "./pages/ActivityPage";
import { AuthPage } from "./pages/AuthPage";
import { FoodLogPage } from "./pages/FoodLogPage";
import { SettingsPage } from "./pages/SettingsPage";
import { type FoodLogMode, TodayPage } from "./pages/TodayPage";
import { TrendsPage } from "./pages/TrendsPage";
import { inferDefaultMealType, todayLocalIso } from "./utils/format";

type AppRoute = "today" | "food" | "activity" | "trends" | "settings";

interface ToastItem {
  id: number;
  message: string;
  tone: "default" | "error";
}

const THEME_STORAGE_KEY = "calor-theme";

function loadInitialDarkMode(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === "dark") {
    return true;
  }
  if (saved === "light") {
    return false;
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

export function App() {
  const [bootstrapping, setBootstrapping] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<UserSummary | null>(null);

  const [darkMode, setDarkMode] = useState<boolean>(loadInitialDarkMode);
  const [route, setRoute] = useState<AppRoute>("today");
  const [selectedDate, setSelectedDate] = useState<string>(() => todayLocalIso());
  const [foodMode, setFoodMode] = useState<FoodLogMode>("ai");
  const [foodMealType, setFoodMealType] = useState<MealType>(() =>
    inferDefaultMealType(),
  );
  const [refreshKey, setRefreshKey] = useState(0);

  // Subtle monochrome toast stack
  const toastSeq = useRef(1);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback(
    (message: string, tone: "default" | "error" = "default") => {
      const id = toastSeq.current++;
      setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 2800);
    },
    [],
  );

  // Sync dark mode class on <html> and persist in localStorage
  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    window.localStorage.setItem(THEME_STORAGE_KEY, darkMode ? "dark" : "light");
  }, [darkMode]);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => !prev);
  }, []);

  // Auth bootstrap on load
  const bootstrapAuth = useCallback(async () => {
    setBootstrapping(true);
    try {
      const status = await getAuthStatus();
      setNeedsSetup(status.needs_setup);
      setUser(status.authenticated ? status.user : null);
    } catch {
      setUser(null);
    } finally {
      setBootstrapping(false);
    }
  }, []);

  useEffect(() => {
    void bootstrapAuth();
  }, [bootstrapAuth]);

  // Listen to 401 unauthorized events from centralized API client
  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null);
      setNeedsSetup(false);
      pushToast("登录会话已过期，请重新登录", "error");
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => {
      window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    };
  }, [pushToast]);

  const bumpRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const handleOpenFoodLog = useCallback(
    (mode: FoodLogMode, mealType?: MealType) => {
      setFoodMode(mode);
      setFoodMealType(mealType ?? inferDefaultMealType());
      setRoute("food");
    },
    [],
  );

  const handleMealLogged = useCallback(() => {
    bumpRefresh();
    setRoute("today");
  }, [bumpRefresh]);

  if (bootstrapping) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--cal-canvas)] p-6 text-[var(--cal-ink)]">
        <div className="rounded-xl border border-[var(--cal-border)] bg-[var(--cal-surface)] px-6 py-4 text-center">
          <p className="text-sm font-semibold tracking-tight">Calor</p>
          <p className="mt-1 text-xs text-[var(--cal-ink-secondary)]">
            正在连接服务…
          </p>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <AuthPage
        needsSetup={needsSetup}
        darkMode={darkMode}
        onToggleDarkMode={toggleDarkMode}
        onAuthenticated={(loggedUser) => {
          setNeedsSetup(false);
          setUser(loggedUser);
          setRoute("today");
          bumpRefresh();
        }}
      />
    );
  }

  const navItems: {
    id: AppRoute;
    label: string;
    mobileLabel: string;
    icon: typeof CalendarDays;
    inMobileBar: boolean;
  }[] = [
    {
      id: "today",
      label: "今日看板",
      mobileLabel: "今日",
      icon: CalendarDays,
      inMobileBar: true,
    },
    {
      id: "food",
      label: "记录饮食",
      mobileLabel: "记饮食",
      icon: UtensilsCrossed,
      inMobileBar: true,
    },
    {
      id: "activity",
      label: "体重与运动",
      mobileLabel: "体重运动",
      icon: Dumbbell,
      inMobileBar: true,
    },
    {
      id: "trends",
      label: "趋势与计划",
      mobileLabel: "趋势",
      icon: LineChart,
      inMobileBar: true,
    },
    {
      id: "settings",
      label: "设置与家庭",
      mobileLabel: "设置",
      icon: Settings,
      inMobileBar: false,
    },
  ];

  return (
    <div className="min-h-screen bg-[var(--cal-canvas)] text-[var(--cal-ink)] md:flex">
      {/* Desktop Left Sidebar (>= 768px) */}
      <aside className="hidden md:sticky md:top-0 md:flex md:h-screen md:w-56 md:shrink-0 md:flex-col md:justify-between md:border-r md:border-[var(--cal-border)] md:bg-[var(--cal-surface)] md:px-3.5 md:py-5">
        <div>
          <div className="flex items-center gap-2.5 px-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--cal-ink)] text-xs font-semibold text-[var(--cal-surface)]">
              C
            </div>
            <div>
              <span className="block text-sm font-semibold tracking-tight leading-none">
                Calor
              </span>
              <span className="mt-0.5 block text-[10px] text-[var(--cal-ink-muted)]">
                个人减脂量化
              </span>
            </div>
          </div>

          <nav className="mt-6 space-y-1" aria-label="主导航">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRoute(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                    active
                      ? "bg-[var(--cal-ink)] text-[var(--cal-surface)]"
                      : "text-[var(--cal-ink-secondary)] hover:bg-[var(--cal-surface-muted)] hover:text-[var(--cal-ink)]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 border-t border-[var(--cal-border)] pt-3.5">
          <div className="flex items-center justify-between px-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-[var(--cal-ink)]">
                {user.display_name}
              </p>
              <p className="truncate text-[11px] text-[var(--cal-ink-muted)]">
                @{user.username}
              </p>
            </div>
            <button
              type="button"
              onClick={toggleDarkMode}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
              aria-label="切换深浅色主题"
            >
              {darkMode ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Compact Top Header (< 768px) */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[var(--cal-border)] bg-[var(--cal-surface)]/95 px-4 py-2.5 backdrop-blur md:hidden">
        <button
          type="button"
          onClick={() => setRoute("today")}
          className="flex items-center gap-2"
        >
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--cal-ink)] text-[11px] font-semibold text-[var(--cal-surface)]">
            C
          </div>
          <span className="text-sm font-semibold tracking-tight">Calor</span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleDarkMode}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] text-[var(--cal-ink-secondary)]"
            aria-label="切换深浅色主题"
          >
            {darkMode ? (
              <Sun className="h-3.5 w-3.5" />
            ) : (
              <Moon className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setRoute("settings")}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
              route === "settings"
                ? "border-[var(--cal-ink)] bg-[var(--cal-ink)] text-[var(--cal-surface)]"
                : "border-[var(--cal-border)] bg-[var(--cal-canvas)] text-[var(--cal-ink-secondary)]"
            }`}
            aria-label="打开设置与家庭"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Main Responsive Content Container */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-3.5 pt-4 pb-24 sm:px-6 md:py-6 md:pb-8">
        {route === "today" && (
          <TodayPage
            selectedDate={selectedDate}
            onChangeDate={setSelectedDate}
            onOpenFoodLog={handleOpenFoodLog}
            onOpenActivity={() => setRoute("activity")}
            onOpenTrends={() => setRoute("trends")}
            onToast={pushToast}
            refreshKey={refreshKey}
          />
        )}

        {route === "food" && (
          <FoodLogPage
            selectedDate={selectedDate}
            initialMode={foodMode}
            initialMealType={foodMealType}
            onMealLogged={handleMealLogged}
            onToast={pushToast}
          />
        )}

        {route === "activity" && (
          <ActivityPage
            selectedDate={selectedDate}
            onChangeDate={setSelectedDate}
            onDataChanged={bumpRefresh}
            onToast={pushToast}
            refreshKey={refreshKey}
          />
        )}

        {route === "trends" && (
          <TrendsPage
            onProfileUpdated={bumpRefresh}
            onToast={pushToast}
            refreshKey={refreshKey}
          />
        )}

        {route === "settings" && (
          <SettingsPage
            currentUser={user}
            darkMode={darkMode}
            onToggleDarkMode={toggleDarkMode}
            onUserUpdated={setUser}
            onAiSettingsUpdated={bumpRefresh}
            onLoggedOut={() => {
              setUser(null);
              setRoute("today");
              pushToast("已安全退出登录");
            }}
            onToast={pushToast}
          />
        )}
      </main>

      {/* Mobile Fixed 4-Tab Bottom Bar (< 768px) */}
      <nav
        aria-label="底部导航"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-[var(--cal-border)] bg-[var(--cal-surface)]/95 backdrop-blur md:hidden"
      >
        <div className="grid grid-cols-4">
          {navItems
            .filter((item) => item.inMobileBar)
            .map((item) => {
              const Icon = item.icon;
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRoute(item.id)}
                  className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition-colors ${
                    active
                      ? "text-[var(--cal-ink)]"
                      : "text-[var(--cal-ink-muted)]"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${active ? "stroke-[2.2]" : "stroke-[1.75]"}`}
                  />
                  <span>{item.mobileLabel}</span>
                </button>
              );
            })}
        </div>
      </nav>

      {/* Subtle Monochrome Toast Stack */}
      {toasts.length > 0 && (
        <div className="pointer-events-none fixed right-4 bottom-20 z-50 flex flex-col items-end gap-2 md:bottom-6">
          {toasts.map((t) => (
            <div
              key={t.id}
              role="status"
              className={`rounded-lg border px-3.5 py-2 text-xs font-medium ${
                t.tone === "error"
                  ? "border-[var(--cal-over)] bg-[var(--cal-surface)] text-[var(--cal-over)]"
                  : "border-[var(--cal-border)] bg-[var(--cal-ink)] text-[var(--cal-surface)]"
              }`}
            >
              {t.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
