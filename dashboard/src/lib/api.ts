import type {
  FamilyChange,
  FamilyMember,
  FamilyTab,
  FamilyThread,
  FamilyThreadDetail,
} from "./family";
import type { Quote } from "./quotes";
import type { SlashCommand } from "./palette";
import type {
  ClientsResponse,
  ConfigResponse,
  ConsultCaseDetail,
  ConsultThread,
  ConsultThreadGroup,
  DevicesResponse,
  JobDetailResponse,
  JobsListResponse,
  MeResponse,
  ModalitiesResponse,
  ModalityRole,
  PairResponse,
  PersonaSummary,
  ProviderModelsResponse,
  ProvidersResponse,
  RoleStatusResponse,
  RuntimeSetResponse,
  SessionDetail,
  SessionDrift,
  SessionArchiveDetail,
  SessionFooter,
  SessionInfo,
  StatusResponse,
  TurnBlock,
  UsageSummary,
  WorkspaceTree,
} from "./types";

const TOKEN_KEY = "sarathy_token";
let token = localStorage.getItem(TOKEN_KEY) || "";

export function getToken(): string {
  return token;
}

export function setToken(value: string): void {
  token = value;
  localStorage.setItem(TOKEN_KEY, value);
}

export function clearToken(): void {
  token = "";
  localStorage.removeItem(TOKEN_KEY);
}

export class AuthError extends Error {}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (options.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";

  const res = await fetch(path, { ...options, headers });

  if (res.status === 401) {
    throw new AuthError("unauthorized");
  }
  if (!res.ok) {
    let message = res.statusText || "Request failed";
    try {
      const body = await res.json();
      if (body?.error) message = String(body.error);
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

function clientAction(id: string, action: "accept" | "reject" | "revoke", code?: string) {
  return request<{ ok: boolean }>(`/api/clients/${encodeURIComponent(id)}/${action}`, {
    method: "POST",
    body: JSON.stringify(code ? { code } : {}),
  });
}

export const api = {
  pair: (key: string, deviceName: string) =>
    request<PairResponse>("/api/auth/pair", {
      method: "POST",
      body: JSON.stringify({ key, deviceName }),
    }),

  /** Join with a one-time invite from the owner. */
  join: (invite: string, deviceName: string) =>
    request<PairResponse>("/api/auth/pair", {
      method: "POST",
      body: JSON.stringify({ invite, deviceName }),
    }),

  me: () => request<MeResponse>("/api/auth/me"),

  logout: () =>
    request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }).catch(() => null),

  sendChat: (content: string) =>
    request<{ ok: boolean }>("/api/chat", { method: "POST", body: JSON.stringify({ content }) }),

  /**
   * Send a message, optionally with attachments, a reply target and
   * quote-and-ask selections. Quotes are wrapped server-side into a context
   * block above the user text so they persist in the transcript.
   */
  sendChatFull: (args: {
    content: string;
    media?: string[];
    replyTo?: string | null;
    quotes?: Quote[];
    sessionKey?: string;
  }) =>
    request<{ ok: boolean }>("/api/chat", {
      method: "POST",
      body: JSON.stringify({
        content: args.content,
        ...(args.media?.length ? { media: args.media } : {}),
        reply_to: args.replyTo ?? null,
        ...(args.quotes?.length ? { quotes: args.quotes } : {}),
        ...(args.sessionKey ? { session_key: args.sessionKey } : {}),
      }),
    }),

  sendChatWithMedia: (content: string, media: string[], replyTo?: string | null) =>
    request<{ ok: boolean }>("/api/chat", {
      method: "POST",
      body: JSON.stringify({ content, media, reply_to: replyTo ?? null }),
    }),

  uploadMedia: async (file: File): Promise<{ ok: boolean; path: string; url: string }> => {
    const form = new FormData();
    form.append("file", file, file.name);
    const headers: Record<string, string> = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const res = await fetch("/api/media", { method: "POST", headers, body: form });
    if (res.status === 401) throw new AuthError("unauthorized");
    if (!res.ok) {
      let message = res.statusText || "Upload failed";
      try {
        const body = await res.json();
        if (body?.error) message = String(body.error);
      } catch { /* ignore */ }
      throw new Error(message);
    }
    return res.json();
  },

  stopChat: (sessionKey?: string) =>
    request<{ ok: boolean }>("/api/chat/stop", {
      method: "POST",
      body: JSON.stringify(sessionKey ? { session_key: sessionKey } : {}),
    }),

  getConfig: () => request<ConfigResponse>("/api/config"),
  putConfig: (data: ConfigResponse) =>
    request<{ ok: boolean; restartRequired: boolean }>("/api/config", {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  providers: () => request<ProvidersResponse>("/api/providers"),

  providerModels: (name: string) =>
    request<ProviderModelsResponse>(`/api/providers/${encodeURIComponent(name)}/models`),

  addProvider: (data: Record<string, unknown>) =>
    request<{ ok: boolean }>("/api/providers", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  editProvider: (name: string, data: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/api/providers/${encodeURIComponent(name)}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  removeProvider: (name: string) =>
    request<{ ok: boolean }>(`/api/providers/${encodeURIComponent(name)}`, { method: "DELETE" }),

  setProviderRole: (name: string, role: string, model?: string) =>
    request<RoleStatusResponse>(`/api/providers/${encodeURIComponent(name)}/role`, {
      method: "POST",
      body: JSON.stringify({ role, model }),
    }),

  setProviderModel: (name: string, model: string) =>
    request<{ ok: boolean; model: string }>(`/api/providers/${encodeURIComponent(name)}/model`, {
      method: "POST",
      body: JSON.stringify({ model }),
    }),

  modalities: () => request<ModalitiesResponse>("/api/modalities"),

  setModality: (role: ModalityRole, provider: string, model: string) =>
    request<ModalitiesResponse>(`/api/modalities/${role}`, {
      method: "POST",
      body: JSON.stringify({ provider, model }),
    }),

  setRuntime: (data: { provider?: string; model?: string }) =>
    request<RuntimeSetResponse>("/api/runtime", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  restart: () => request<{ ok: boolean }>("/api/restart", { method: "POST" }),

  sessions: () => request<{ sessions: SessionInfo[] }>("/api/sessions"),

  personas: () => request<{ personas: PersonaSummary[] }>("/api/personas"),

  consultThreads: () =>
    request<{
      threads: ConsultThread[];
      groups: ConsultThreadGroup[];
    }>("/api/consult/threads"),

  consultCase: (key: string) =>
    request<ConsultCaseDetail>(`/api/consult/case?key=${encodeURIComponent(key)}`),

  /**
   * Open a consult case. The dashboard opens the PRIVATE case file and hands
   * authoring to Sarathy — he writes the public spec and dispatches. The
   * response carries the case key; the job appears once he dispatches.
   */
  consultCreate: (data: { persona: string; question: string; jurisdictions: string[] }) =>
    request<{
      key: string;
      caseId: string;
      status?: string;
      jobId?: number;
      casePath?: string;
    }>("/api/consult/create", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  /** Triage a follow-up: Sarathy answers inline or dispatches a new job. */
  consultFollowup: (data: { key: string; question: string }) =>
    request<
      | { mode: "inline"; answer: string; path: string }
      | { mode: "new_job"; jobId: number; key: string }
      | { mode: "drafting"; key: string }
    >("/api/consult/followup", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  /**
   * ARCHIVED sessions, newest first — what the Sessions tab browses (job 132
   * §A). `/api/sessions` stays the LIVE-chat resolution path, so it is not
   * repointed at archives.
   */
  sessionsArchive: () => request<{ sessions: SessionInfo[] }>("/api/sessions/archive"),

  /** One archived transcript, addressed by its archive file name. */
  sessionArchive: (file: string) =>
    request<SessionArchiveDetail>(`/api/session/archive?file=${encodeURIComponent(file)}`),

  sessionNew: (key: string) =>
    request<{ ok: boolean }>("/api/session/new", {
      method: "POST",
      body: JSON.stringify({ key }),
    }),

  session: (key: string) =>
    request<SessionDetail>(`/api/session?key=${encodeURIComponent(key)}`),

  /**
   * Cache/disk drift for one session. The dashboard reads transcripts from
   * disk; the gateway's authoritative copy lives in its LRU cache. A hand
   * edit makes the two diverge — this reports it so the operator can choose.
   */
  sessionDrift: (key: string) =>
    request<SessionDrift>(`/api/session/drift?key=${encodeURIComponent(key)}`),

  /** Resolve a drift explicitly: write the cache to disk, or reload disk into cache. */
  sessionOverride: (
    key: string,
    direction: "cache_to_disk" | "disk_to_cache",
  ) =>
    request<{ ok: boolean; direction: string; count: number }>(
      "/api/session/override",
      {
        method: "POST",
        body: JSON.stringify({ key, direction }),
      },
    ),

  /**
   * Authoritative turn state for a session (spec 127 §A.4). Returns the turn
   * block at the top level.
   */
  turn: (key?: string) =>
    request<TurnBlock>(`/api/turn${key ? `?key=${encodeURIComponent(key)}` : ""}`),

  /** Per-device notification preference (spec 127 §D.2). */
  notificationsPref: () =>
    request<{ enabled: boolean | null }>("/api/notifications/pref"),

  setNotificationsPref: (enabled: boolean) =>
    request<{ ok: boolean; enabled: boolean }>("/api/notifications/pref", {
      method: "POST",
      body: JSON.stringify({ enabled }),
    }),

  /** Paired-device management (spec 128 §A). Shared by both SPAs. */
  /** Machines running the Sarathy client. `code` proves which key was looked at. */
  family: {
    list: () => request<{ people: FamilyMember[]; tabs: FamilyTab[] }>("/api/family"),
    add: (person: FamilyChange) =>
      request<{ person: FamilyMember }>("/api/family", {
        method: "POST",
        body: JSON.stringify(person),
      }),
    update: (id: string, change: FamilyChange) =>
      request<{ person: FamilyMember }>(`/api/family/${id}`, {
        method: "PATCH",
        body: JSON.stringify(change),
      }),
    remove: (id: string) =>
      request<{ ok: boolean; folder: string }>(`/api/family/${id}`, { method: "DELETE" }),
    invite: (id: string) =>
      request<{ code: string; expiresAt: number }>(`/api/family/${id}/invite`, { method: "POST" }),
    removeDevice: (id: string, device: string) =>
      request<{ ok: boolean }>(`/api/family/${id}/devices/${device}`, { method: "DELETE" }),
    threads: (id: string) =>
      request<{ threads: FamilyThread[] }>(`/api/family/${id}/ask/threads`),
    thread: (id: string, thread: string) =>
      request<FamilyThreadDetail>(`/api/family/${id}/ask/threads/${encodeURIComponent(thread)}`),
    chats: (id: string) => request<{ sessions: SessionInfo[] }>(`/api/family/${id}/sessions`),
    chat: (id: string, key: string) =>
      request<SessionDetail>(`/api/family/${id}/session?key=${encodeURIComponent(key)}`),
    pastChats: (id: string) =>
      request<{ sessions: SessionInfo[] }>(`/api/family/${id}/sessions/archive`),
    pastChat: (id: string, file: string) =>
      request<SessionArchiveDetail>(
        `/api/family/${id}/session/archive?file=${encodeURIComponent(file)}`,
      ),
    files: (id: string) => request<WorkspaceTree>(`/api/family/${id}/workspace/tree`),
    file: (id: string, path: string) =>
      request<{ path: string; content: string }>(
        `/api/family/${id}/workspace/file?path=${encodeURIComponent(path)}`,
      ),
  },

  clients: {
    list: () => request<ClientsResponse>("/api/clients"),
    accept: (id: string, code: string) => clientAction(id, "accept", code),
    reject: (id: string, code: string) => clientAction(id, "reject", code),
    revoke: (id: string) => clientAction(id, "revoke"),
    forget: (id: string) =>
      request<{ ok: boolean }>(`/api/clients/${encodeURIComponent(id)}`, { method: "DELETE" }),
  },

  devices: {
    list: () => request<DevicesResponse>("/api/devices"),
    /**
     * Revoke a paired device. Revoking the *current* device needs `force`
     * (the backend 409s otherwise, guarding against locking yourself out).
     */
    remove: (id: string, force = false) =>
      request<{ ok: boolean; removed: string }>(
        `/api/devices/${encodeURIComponent(id)}${force ? "?force=1" : ""}`,
        { method: "DELETE" },
      ),
  },

  workspaceTree: () => request<WorkspaceTree>("/api/workspace/tree"),

  readFile: (path: string) =>
    request<{ path: string; content: string }>(
      `/api/workspace/file?path=${encodeURIComponent(path)}`,
    ),

  writeFile: (path: string, content: string) =>
    request<{ ok: boolean }>("/api/workspace/file", {
      method: "PUT",
      body: JSON.stringify({ path, content }),
    }),

  status: () => request<StatusResponse>("/api/status"),

  usageSummary: (days = 7, model?: string | null) => {
    // String(), not a truthiness check: days=0 is the all-time window.
    const params = new URLSearchParams({ days: String(days) });
    if (model) params.set("model", model);
    return request<UsageSummary>(`/api/usage/summary?${params.toString()}`);
  },

  jobs: () => request<JobsListResponse>("/api/jobs"),

  job: (id: number) => request<JobDetailResponse>(`/api/jobs/${id}`),

  /** Builtin slash commands, sourced from the backend registry. */
  commands: () => request<{ commands: SlashCommand[]; count: number }>("/api/commands"),

  /** Footer parity data (tokens, tps, cost, topic, context, model). */
  sessionFooter: (key?: string) =>
    request<SessionFooter>(
      `/api/session/footer${key ? `?key=${encodeURIComponent(key)}` : ""}`,
    ),

  /** Public VAPID key. Safe to expose; the private key never leaves the server. */
  pushKey: () => request<{ publicKey: string; available: boolean }>("/api/push/key"),

  pushSubscribe: (subscription: unknown) =>
    request<{ ok: boolean; count: number }>("/api/push/subscribe", {
      method: "POST",
      body: JSON.stringify({ subscription }),
    }),

  /** Drop one stored push subscription by endpoint (best-effort). */
  pushUnsubscribe: (endpoint: string) =>
    request<{ ok: boolean; count?: number }>("/api/push/unsubscribe", {
      method: "POST",
      body: JSON.stringify({ endpoint }),
    }),

  pushSend: (title: string, body: string) =>
    request<{ ok: boolean; delivered: number; failed: number; pruned: number }>(
      "/api/push/send",
      { method: "POST", body: JSON.stringify({ title, body }) },
    ),
};