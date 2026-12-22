import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  LineChart,
  Moon,
  Settings,
  Sun,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { getAuthStatus, UNAUTHORIZED_EVENT } from "./api/client";
import type { MealType, UserSummary } from "./api/types";
import { ExerciseLogPage } from "./pages/ExerciseLogPage";
import { AuthPage } from "./pages/AuthPage";
import { FoodLogPage } from "./pages/FoodLogPage";
import { SettingsPage } from "./pages/SettingsPage";
import { TodayPage } from "./pages/TodayPage";
import { TrendsPage } from "./pages/TrendsPage";
import {
  formatDateWithWeekday,
  inferDefaultMealType,
  shiftDateIso,
  todayLocalIso,
} from "./utils/format";

type AppRoute = "today" | "food" | "exercise" | "trends" | "settings";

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
  const [foodMealType, setFoodMealType] = useState<MealType>(() => inferDefaultMealType());
  const [exerciseAiConfigured, setExerciseAiConfigured] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  // Subtle monochrome toast stack
  const toastSeq = useRef(1);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((message: string, tone: "default" | "error" = "default") => {
    const id = toastSeq.current++;
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
  }, []);

  // Sync dark mode class on <html> and persist in localStorage
  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
      meta.content = getComputedStyle(document.documentElement)
        .getPropertyValue("--cal-canvas")
        .trim();
    });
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

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route]);

  const handleLogged = useCallback(() => {
    bumpRefresh();
    setRoute((current) => (current === "food" || current === "exercise" ? "today" : current));
  }, [bumpRefresh]);

  if (bootstrapping) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--cal-canvas)] p-6 text-[var(--cal-ink)]">
        <p className="text-2xl font-semibold tracking-tight">Calor</p>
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

  const navItems = [
    { id: "today", label: "今日", icon: CalendarDays },
    { id: "trends", label: "趋势", icon: LineChart },
    { id: "settings", label: "设置", icon: Settings },
  ] as const;
  const logging = route === "food" || route === "exercise";
  const activeTab = logging ? "today" : route;
  const today = todayLocalIso();
  const title = {
    today: selectedDate === today ? "今日" : "日记",
    food: "记饮食",
    exercise: "记运动",
    trends: "趋势",
    settings: "设置",
  }[route];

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
              <span className="block text-sm font-semibold tracking-tight leading-none">Calor</span>
            </div>
          </div>

          <nav className="mt-6 space-y-1" aria-label="主导航">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => setRoute(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-3 text-sm font-medium transition-colors ${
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
              <p className="truncate text-[11px] text-[var(--cal-ink-muted)]">@{user.username}</p>
            </div>
            <button
              type="button"
              onClick={toggleDarkMode}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--cal-border)] bg-[var(--cal-canvas)] text-[var(--cal-ink-secondary)] hover:text-[var(--cal-ink)]"
              aria-label="切换深浅色主题"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </aside>

      <main
        className={`mx-auto min-w-0 w-full flex-1 px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(5rem+env(safe-area-inset-bottom))] sm:px-6 md:py-8 ${logging || route === "settings" ? "max-w-3xl" : "max-w-6xl"}`}
      >
        {logging && (
          <div className="mx-auto max-w-2xl">
            <button
              type="button"
              onClick={() => setRoute("today")}
              className="-ml-2 inline-flex min-h-11 items-center pr-3 text-base font-medium text-[var(--cal-exercise)]"
            >
              <ChevronLeft size={23} />
              返回
            </button>
          </div>
        )}
        <header
          className={`mb-4 flex items-center justify-between gap-2 ${logging || route === "settings" ? "mx-auto max-w-2xl" : ""}`}
        >
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            {(route === "today" || logging) && (
              <p className="mt-0.5 text-[13px] text-[var(--cal-ink-secondary)]">
                {formatDateWithWeekday(selectedDate).replace("今天 · ", "")}
              </p>
            )}
          </div>
          <div className="-mr-2 flex items-center">
            {route === "today" && (
              <>
                {selectedDate !== today && (
                  <button
                    type="button"
                    className="min-h-11 px-1 text-sm"
                    onClick={() => setSelectedDate(today)}
                  >
                    今天
                  </button>
                )}
                <button
                  type="button"
                  className="icon-button"
                  aria-label="前一天"
                  onClick={() => setSelectedDate(shiftDateIso(selectedDate, -1))}
                >
                  <ChevronLeft size={21} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="后一天"
                  onClick={() => setSelectedDate(shiftDateIso(selectedDate, 1))}
                >
                  <ChevronRight size={21} />
                </button>
              </>
            )}
            {route !== "settings" && (
              <button
                type="button"
                className="icon-button md:hidden"
                aria-label="设置"
                onClick={() => setRoute("settings")}
              >
                <Settings size={21} />
              </button>
            )}
          </div>
        </header>
        {route === "today" && (
          <TodayPage
            key={selectedDate}
            selectedDate={selectedDate}
            onOpenFoodLog={(meal) => {
              setFoodMealType(meal);
              setRoute("food");
            }}
            onOpenExerciseLog={(configured) => {
              setExerciseAiConfigured(configured);
              setRoute("exercise");
            }}
            onToast={pushToast}
            refreshKey={refreshKey}
          />
        )}

        {route === "food" && (
          <FoodLogPage
            selectedDate={selectedDate}
            initialMealType={foodMealType}
            onMealLogged={handleLogged}
            onToast={pushToast}
          />
        )}

        {route === "exercise" && (
          <ExerciseLogPage
            selectedDate={selectedDate}
            aiConfigured={exerciseAiConfigured}
            onLogged={handleLogged}
            onToast={pushToast}
          />
        )}

        {route === "trends" && (
          <TrendsPage onDataChanged={bumpRefresh} onToast={pushToast} refreshKey={refreshKey} />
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

      {/* Mobile Bottom Bar (< 768px) */}
      <nav
        aria-label="底部导航"
        className="fixed inset-x-0 bottom-0 z-30 border-t-[0.5px] border-[var(--cal-border)] bg-[var(--cal-surface)]/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
      >
        <div className="grid grid-cols-2">
          {navItems
            .filter((item) => item.id !== "settings")
            .map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => setRoute(item.id)}
                  className={`flex min-h-14 flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium transition-colors ${
                    active ? "text-[var(--cal-ink)]" : "text-[var(--cal-ink-muted)]"
                  }`}
                >
                  <Icon className={`size-[22px] ${active ? "stroke-[2.2]" : "stroke-[1.75]"}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
        </div>
      </nav>

      {/* Subtle Monochrome Toast Stack */}
      {toasts.length > 0 && (
        <div className="pointer-events-none fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-4 z-50 flex flex-col items-end gap-2 md:bottom-6">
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
