import type {
  AiExerciseEstimate,
  AiSettingsResponse,
  AiTestResponse,
  AnalyzeFoodResponse,
  AnalyzePhotoResponse,
  ApiErrorBody,
  AuthStatusResponse,
  AuthUserResponse,
  CreateExerciseRequest,
  CreateFamilyMemberRequest,
  CreateFoodRequest,
  CreateMealRequest,
  CreateTemplateRequest,
  ExerciseLog,
  ExercisePreset,
  FamilyCheerRequest,
  FamilyInviteResponse,
  FamilyMemberInfo,
  FamilyTodayResponse,
  FoodItem,
  FoodSearchScope,
  FoodsSearchResponse,
  HealthzResponse,
  LoginRequest,
  LogTemplateRequest,
  MealLog,
  MealTemplate,
  ProfileResponse,
  RefineFoodRequest,
  RegisterRequest,
  SessionInfo,
  SetupRequest,
  TodayDashboardResponse,
  TrendsResponse,
  UpdateAiSettingsRequest,
  UpdateFoodRequest,
  UpdateMealRequest,
  UpdatePrivacyRequest,
  UpdateTemplateRequest,
  UpsertProfileRequest,
  UpsertWeightRequest,
  UserSummary,
  WeightLog,
} from "./types";

export const UNAUTHORIZED_EVENT = "calor:unauthorized";

const PUBLIC_AUTH_PATHS = new Set([
  "/api/v1/healthz",
  "/api/v1/auth/status",
  "/api/v1/auth/setup",
  "/api/v1/auth/login",
  "/api/v1/auth/register",
]);

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function isAiFallbackError(err: unknown): err is ApiError {
  if (!(err instanceof ApiError)) {
    return false;
  }
  return (
    err.status === 503 ||
    err.code === "ai_unavailable" ||
    err.code === "ai_quota_exceeded" ||
    err.code.startsWith("ai_")
  );
}

export function formatApiError(err: unknown, fallback = "请求失败，请稍后重试"): string {
  if (err instanceof ApiError) {
    return err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (typeof init?.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "same-origin",
  });

  if (!response.ok) {
    let code = "http_error";
    let message = `请求失败 (${response.status})`;
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      try {
        const body = (await response.json()) as Partial<ApiErrorBody>;
        if (typeof body.code === "string" && body.code.length > 0) {
          code = body.code;
        }
        if (typeof body.message === "string" && body.message.length > 0) {
          message = body.message;
        }
      } catch {
        // Keep fallback status message if error body is malformed JSON.
      }
    } else {
      try {
        const raw = (await response.text()).trim();
        if (raw.length > 0 && raw.length < 240) {
          message = raw;
        }
      } catch {
        // Ignore read error.
      }
    }

    const basePath = path.split("?")[0] ?? path;
    if (response.status === 401 && !PUBLIC_AUTH_PATHS.has(basePath)) {
      window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
    }

    throw new ApiError(response.status, code, message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

// ---------------------------------------------------------------------------
// Browser-side Canvas JPEG Compression (max edge <= 1024px, JPEG quality 0.8)
// ---------------------------------------------------------------------------

function loadHtmlImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("无法读取所选图片"));
    };
    img.src = objectUrl;
  });
}

export async function compressImageToJpeg(
  file: File,
  maxDimension = 1024,
  quality = 0.8,
): Promise<File> {
  let sourceWidth = 0;
  let sourceHeight = 0;
  let drawSource: CanvasImageSource;
  let cleanup: (() => void) | undefined;

  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      sourceWidth = bitmap.width;
      sourceHeight = bitmap.height;
      drawSource = bitmap;
      cleanup = () => bitmap.close();
    } catch {
      const img = await loadHtmlImage(file);
      sourceWidth = img.naturalWidth || img.width;
      sourceHeight = img.naturalHeight || img.height;
      drawSource = img;
    }
  } else {
    const img = await loadHtmlImage(file);
    sourceWidth = img.naturalWidth || img.width;
    sourceHeight = img.naturalHeight || img.height;
    drawSource = img;
  }

  try {
    if (sourceWidth <= 0 || sourceHeight <= 0) {
      throw new Error("图片尺寸无效");
    }

    const longestEdge = Math.max(sourceWidth, sourceHeight);
    const scale = longestEdge > maxDimension ? maxDimension / longestEdge : 1;
    const targetWidth = Math.max(1, Math.round(sourceWidth * scale));
    const targetHeight = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("浏览器不支持 Canvas 压图");
    }

    // Fill crisp white backing in case source has transparent pixels.
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(drawSource, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (b) {
            resolve(b);
          } else {
            reject(new Error("图片压缩失败"));
          }
        },
        "image/jpeg",
        quality,
      );
    });

    const baseName = file.name.replace(/\.[^.]+$/, "") || "meal";
    return new File([blob], `${baseName}.jpg`, {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
  } finally {
    cleanup?.();
  }
}

export function photoUrl(photoPath: string): string {
  if (photoPath.startsWith("/api/") || photoPath.startsWith("http://") || photoPath.startsWith("https://")) {
    return photoPath;
  }
  const filename = photoPath.split("/").filter(Boolean).pop() ?? photoPath;
  return `/api/v1/photos/${encodeURIComponent(filename)}`;
}

export function exportUrl(format: "json" | "csv"): string {
  return `/api/v1/export?format=${format}`;
}

// ---------------------------------------------------------------------------
// 1. Auth & Household Management
// ---------------------------------------------------------------------------

export function getHealthz(): Promise<HealthzResponse> {
  return request<HealthzResponse>("/api/v1/healthz");
}

export function getAuthStatus(): Promise<AuthStatusResponse> {
  return request<AuthStatusResponse>("/api/v1/auth/status");
}

export function setupHousehold(payload: SetupRequest): Promise<AuthUserResponse> {
  return request<AuthUserResponse>("/api/v1/auth/setup", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function login(payload: LoginRequest): Promise<AuthUserResponse> {
  return request<AuthUserResponse>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function logout(): Promise<void> {
  return request<void>("/api/v1/auth/logout", {
    method: "POST",
  });
}

export function registerWithInvite(payload: RegisterRequest): Promise<AuthUserResponse> {
  return request<AuthUserResponse>("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listSessions(): Promise<SessionInfo[]> {
  return request<SessionInfo[]>("/api/v1/auth/sessions");
}

export function revokeSession(id: string): Promise<void> {
  return request<void>(`/api/v1/auth/sessions/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function listFamilyMembers(): Promise<FamilyMemberInfo[]> {
  return request<FamilyMemberInfo[]>("/api/v1/family/members");
}

export function createFamilyInvite(): Promise<FamilyInviteResponse> {
  return request<FamilyInviteResponse>("/api/v1/family/invites", {
    method: "POST",
  });
}

export function createFamilyMember(
  payload: CreateFamilyMemberRequest,
): Promise<FamilyMemberInfo | AuthUserResponse> {
  return request<FamilyMemberInfo | AuthUserResponse>("/api/v1/family/members", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateMyPrivacy(
  payload: UpdatePrivacyRequest,
): Promise<UserSummary | undefined> {
  const res = await request<UserSummary | AuthUserResponse | undefined>(
    "/api/v1/me/privacy",
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
  if (!res) {
    return undefined;
  }
  if ("user" in res) {
    return res.user;
  }
  return res;
}

// ---------------------------------------------------------------------------
// 2. Weight-loss Plan & Profile
// ---------------------------------------------------------------------------

export function getProfile(): Promise<ProfileResponse> {
  return request<ProfileResponse>("/api/v1/profile");
}

export function updateProfile(payload: UpsertProfileRequest): Promise<ProfileResponse> {
  return request<ProfileResponse>("/api/v1/profile", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// 3. Today Dashboard, Trends & Household Accountability
// ---------------------------------------------------------------------------

export function getTodayDashboard(date: string): Promise<TodayDashboardResponse> {
  return request<TodayDashboardResponse>(
    `/api/v1/dashboard/today?date=${encodeURIComponent(date)}`,
  );
}

export function getTrends(days: 7 | 30 | 90 | number): Promise<TrendsResponse> {
  return request<TrendsResponse>(`/api/v1/trends?days=${days}`);
}

export function getFamilyToday(date: string): Promise<FamilyTodayResponse> {
  return request<FamilyTodayResponse>(
    `/api/v1/family/today?date=${encodeURIComponent(date)}`,
  );
}

export function cheerFamilyMember(payload: FamilyCheerRequest): Promise<void> {
  return request<void>("/api/v1/family/cheer", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// 4. Meal Logs, Personal Food Library & Templates
// ---------------------------------------------------------------------------

export function listMeals(date: string): Promise<MealLog[]> {
  return request<MealLog[]>(`/api/v1/meals?date=${encodeURIComponent(date)}`);
}

export function createMeal(payload: CreateMealRequest): Promise<MealLog> {
  return request<MealLog>("/api/v1/meals", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateMeal(id: string, payload: UpdateMealRequest): Promise<MealLog> {
  return request<MealLog>(`/api/v1/meals/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteMeal(id: string): Promise<void> {
  return request<void>(`/api/v1/meals/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function searchFoods(
  query: string,
  scope: FoodSearchScope = "all",
): Promise<FoodsSearchResponse> {
  const params = new URLSearchParams();
  if (query.trim().length > 0) {
    params.set("q", query.trim());
  }
  params.set("scope", scope);
  return request<FoodsSearchResponse>(`/api/v1/foods?${params.toString()}`);
}

export function createFood(payload: CreateFoodRequest): Promise<FoodItem> {
  return request<FoodItem>("/api/v1/foods", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateFood(id: string, payload: UpdateFoodRequest): Promise<FoodItem> {
  return request<FoodItem>(`/api/v1/foods/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteFood(id: string): Promise<void> {
  return request<void>(`/api/v1/foods/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function listTemplates(): Promise<MealTemplate[]> {
  return request<MealTemplate[]>("/api/v1/templates");
}

export function createTemplate(payload: CreateTemplateRequest): Promise<MealTemplate> {
  return request<MealTemplate>("/api/v1/templates", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateTemplate(
  id: string,
  payload: UpdateTemplateRequest,
): Promise<MealTemplate> {
  return request<MealTemplate>(`/api/v1/templates/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteTemplate(id: string): Promise<void> {
  return request<void>(`/api/v1/templates/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function logTemplate(
  id: string,
  payload: LogTemplateRequest,
): Promise<MealLog> {
  return request<MealLog>(`/api/v1/templates/${encodeURIComponent(id)}/log`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// 5. AI Vision, Text Parsing, Refinement & Exercise Estimation
// ---------------------------------------------------------------------------

export function analyzePhoto(
  imageFile: File,
  hint?: string,
): Promise<AnalyzePhotoResponse> {
  const form = new FormData();
  form.append("image", imageFile);
  if (hint && hint.trim().length > 0) {
    form.append("hint", hint.trim());
  }
  return request<AnalyzePhotoResponse>("/api/v1/ai/analyze-photo", {
    method: "POST",
    body: form,
  });
}

export function refineFood(payload: RefineFoodRequest): Promise<AnalyzeFoodResponse> {
  return request<AnalyzeFoodResponse>("/api/v1/ai/refine-food", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function analyzeText(description: string): Promise<AnalyzeFoodResponse> {
  return request<AnalyzeFoodResponse>("/api/v1/ai/analyze-text", {
    method: "POST",
    body: JSON.stringify({ description: description.trim() }),
  });
}

export function estimateExercise(description: string): Promise<AiExerciseEstimate> {
  return request<AiExerciseEstimate>("/api/v1/ai/estimate-exercise", {
    method: "POST",
    body: JSON.stringify({ description: description.trim() }),
  });
}

// ---------------------------------------------------------------------------
// 6. Weight & Exercise Logs
// ---------------------------------------------------------------------------

export function listWeights(days = 90): Promise<WeightLog[]> {
  return request<WeightLog[]>(`/api/v1/weights?days=${days}`);
}

export function upsertWeight(payload: UpsertWeightRequest): Promise<WeightLog> {
  return request<WeightLog>("/api/v1/weights", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteWeight(id: string): Promise<void> {
  return request<void>(`/api/v1/weights/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function listExercises(date: string): Promise<ExerciseLog[]> {
  return request<ExerciseLog[]>(
    `/api/v1/exercises?date=${encodeURIComponent(date)}`,
  );
}

export function listExercisePresets(): Promise<ExercisePreset[]> {
  return request<ExercisePreset[]>("/api/v1/exercises/presets");
}

export function createExercise(payload: CreateExerciseRequest): Promise<ExerciseLog> {
  return request<ExerciseLog>("/api/v1/exercises", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteExercise(id: string): Promise<void> {
  return request<void>(`/api/v1/exercises/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

// ---------------------------------------------------------------------------
// 7. AI Settings & Export
// ---------------------------------------------------------------------------

export function getAiSettings(): Promise<AiSettingsResponse> {
  return request<AiSettingsResponse>("/api/v1/settings/ai");
}

export function updateAiSettings(
  payload: UpdateAiSettingsRequest,
): Promise<AiSettingsResponse> {
  return request<AiSettingsResponse>("/api/v1/settings/ai", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function testAiSettings(): Promise<AiTestResponse> {
  return request<AiTestResponse>("/api/v1/settings/ai/test", {
    method: "POST",
  });
}
