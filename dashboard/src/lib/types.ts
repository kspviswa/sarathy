import type { Person } from "./family";
export interface OutboundMessage {
  type: "message";
  channel: string;
  chatId: string;
  content: string;
  media: string[];
  replyTo: string | null;
  metadata: Record<string, unknown>;
}

export interface PairResponse {
  token: string;
  deviceId: string;
}

export interface MeResponse {
  deviceId: string;
  deviceName: string;
  version: string;
  /** Set on a family member's device; the owner's has null. */
  person?: Person | null;
}

/** A paired dashboard device (spec 128 §A). Never carries token_hash/key_fingerprint. */
export interface DeviceInfo {
  id: string;
  name: string;
  shortId: string;
  createdAt: number | null;
  lastSeen: number | null;
  notificationsEnabled: boolean | null;
  /** True for the device making the request. */
  current: boolean;
  /** The family member it belongs to, when it is not the owner's. */
  person?: string;
}

export interface DevicesResponse {
  devices: DeviceInfo[];
}

/** What a machine says about itself (Settings, Clients). */
export interface ClientPlatform {
  id: string;
  name: string;
  platform: string;
  arch: string;
  version: string;
}

/** A machine asking to connect. Nothing runs on it until a person accepts. */
export interface PendingClient extends ClientPlatform {
  /** The machine shows the same code; the person compares the two. */
  code: string;
  /** This ID was known before under a different key. */
  keyChanged: boolean;
  askedAt: number;
  connected: boolean;
}

export interface ClientTool {
  name: string;
  title: string;
  /** The machine's owner approves every use, on that machine. */
  asks: boolean;
  workspaces: string[];
}

export interface ClientInfo extends ClientPlatform {
  status: "accepted" | "rejected" | "revoked";
  code: string;
  online: boolean;
  addedAt: number;
  lastSeen: number;
  tools: ClientTool[];
}

export interface ClientWork {
  id: string;
  node: string;
  tool: string;
  workspace: string;
  state: string;
  code: string | null;
  startedAt: number;
  finishedAt: number | null;
}

export interface ClientsResponse {
  enabled: boolean;
  pending: PendingClient[];
  clients: ClientInfo[];
  work: ClientWork[];
}

export interface SessionInfo {
  key: string;
  /** Archive file name (job 132 §C). Present only for ARCHIVED sessions — the
   *  stable per-file identity, needed because one key can have many archives
   *  (one per `/new`). */
  id?: string;
  created_at?: string;
  updated_at?: string;
  path?: string;
  topic?: string | null;
  channel?: string;
  topic_user_set?: boolean;
  /** First user message, trimmed — powers the archive browser's list rows. */
  preview?: string | null;
  /** Number of messages in the session. */
  messageCount?: number;
}

export interface ConsultCaseMeta {
  case_id?: string;
  persona?: string;
  title?: string;
  status?: string | null;
  opened?: string | null;
  /** The question from `case.md`, verbatim (spec 193 §D). */
  question?: string | null;
  jurisdictions?: string[] | null;
  markets?: string[] | null;
}

/** The job row parsed from a consult case's timeline table (spec 193 §D). */
export interface ConsultJobRow {
  id: number;
  status: string;
  title?: string;
  created_at?: string;
  updated_at?: string;
}

/** One entry of the `answer.md` front-matter artifact manifest (spec 193 §F). */
export interface ConsultArtifact {
  kind: "agent" | "synthesized" | "sources" | string;
  label: string;
  path: string;
}

export interface ConsultThread {
  key: string;
  persona: string;
  case_id: string;
  topic?: string | null;
  updated_at?: string | null;
  messageCount?: number;
  preview?: string | null;
  case: ConsultCaseMeta | null;
}

export interface ConsultThreadGroup {
  persona: string;
  threads: ConsultThread[];
  personaMeta?: PersonaIdentity;
}

/** Fields from `intro.md` — the only source of the status card (spec 200 §A/F). */
export interface ConsultIntroFields {
  case_id?: string;
  persona?: string;
  status?: string | null;
  opened?: string | null;
  updated?: string | null;
  job?: number | null;
  job_status?: string | null;
  jurisdictions?: string[] | null;
  /** Verbatim body of the `## Card` section. */
  body?: string | null;
}

export interface ConsultCaseDetail {
  case: ConsultCaseMeta | null;
  advice: string[];
  sourcesCount: number;
  casePath: string;
  /** Most recent job in the case timeline, with its live row from jobs.db. */
  job?: ConsultJobRow | null;
  /** Artifact manifest from `answer.md` front-matter; empty when absent/malformed. */
  artifacts?: ConsultArtifact[];
  /** Parsed `intro.md` when present; absent on legacy cases. */
  intro?: ConsultIntroFields | null;
}

/** One advice file, fetched for inline rendering in the case brief. */
export interface ConsultAdviceFile {
  name: string;
  content: string;
}

/** One row of `sources.jsonl` — the evidence behind a consult brief. */
export interface ConsultSource {
  id?: string;
  title?: string;
  url?: string;
  authority?: string;
  effective?: string;
  retrieved?: string;
}

/**
 * The case brief the Consult tab renders in the thread: the advice documents
 * plus the evidence list, fetched from the case directory. The thread is the
 * consult home — Viswa should never have to hunt the Files tab for these.
 */
export interface ConsultBrief {
  advice: ConsultAdviceFile[];
  sources: ConsultSource[];
  sourcesRaw: string;
  /**
   * The applied answer — `answer.md` in the case directory. This is the
   * "What it means for you" half: the verified brief already applied to the
   * personal facts, written in Sarathy's voice with `[n]` citation markers.
   * Empty when the case has not been applied yet; the UI then falls back to
   * the latest advice brief so the thread still shows the substance.
   */
  answer: string;
}

export interface PersonaIdentity {
  name: string;
  class: string;
  icon: string;
}

export interface PersonaSummary extends PersonaIdentity {
  slug: string;
  tone: string;
  citation: string;
  caseCount: number;
}

export interface FollowUpSeed {
  text: string;
  nonce: number;
  draft?: string;
}

export interface SessionMessage {
  role: string;
  content: string;
  timestamp?: string;
  name?: string;
  /** Attachments persisted with this message (assistant voice replies etc.). */
  media?: string[];
  /** The turn this message belongs to, when known. */
  turn_id?: string;
  quotes?: { text: string; source_message_id?: string; source_role?: string }[];
}

/** Authoritative per-session turn block (spec 127 §A). */
export interface TurnBlock {
  active: boolean;
  state: "idle" | "thinking" | "streaming" | "tool" | string;
  turn_id: string | null;
  started_at: number | null;
}

export interface SessionDetail {
  key: string;
  createdAt: string;
  messages: SessionMessage[];
  /** Additive live turn state (spec 127 §A.5); absent on older gateways. */
  turn?: TurnBlock;
}

/** Comparable summary of one message list, used for cache/disk drift. */
export interface SessionFingerprint {
  count: number;
  lastRole: string | null;
  lastContent: string;
  lastTimestamp: string | null;
}

/**
 * Cache/disk drift report for one session (`GET /api/session/drift`).
 *
 * The dashboard renders transcripts from DISK; the gateway's authoritative
 * copy lives in the LRU cache. A hand-edited jsonl makes the two diverge, and
 * this report lets the operator choose which copy wins.
 */
export interface SessionDrift {
  key: string;
  /** False when the session is not in the gateway's cache — nothing to compare. */
  cached: boolean;
  /** True when the cached copy and the on-disk copy differ. */
  drift: boolean;
  /** True while a turn is running for this session (disk reload is unsafe). */
  turnActive: boolean;
  cache?: SessionFingerprint;
  disk: SessionFingerprint;
}

/**
 * One archived transcript (job 132 §A). Same shape as `SessionDetail` plus the
 * archive's own identity, so the browser can address it by `id`.
 *
 * `messages` is server-filtered to user turns and assistant turns that have
 * text: no tool rows, no empty bubbles.
 */
export interface SessionArchiveDetail {
  /** Archive file name — the addressable identity. */
  id: string;
  key: string;
  channel: string;
  createdAt: string | null;
  updatedAt?: string | null;
  messages: SessionMessage[];
}

export interface FileNode {
  name: string;
  type: "file" | "dir";
  path: string;
  size?: number;
  children?: FileNode[];
}

export interface WorkspaceTree {
  root: string;
  tree: FileNode[];
}

export interface McpServerHealth {
  status: "ok" | "error" | "timeout" | "pending";
  error?: string;
  tools?: number;
  tool_names?: string[];
  duration_ms?: number;
  checked_at?: string;
}

export interface McpStatus {
  checked_at: string | null;
  servers: Record<string, McpServerHealth>;
  failing: string[];
}

export interface DiskStatus {
  path: string;
  level: "ok" | "warn" | "critical" | "unknown";
  total_gb?: number;
  used_gb?: number;
  free_gb?: number;
  pct_used?: number;
  warn_free_gb?: number;
  crit_free_gb?: number;
  checked_at?: string;
  error?: string;
}

export interface StatusResponse {
  version: string;
  gateway: { running: boolean; pid: number | null; log_file?: string | null };
  model: string;
  provider: string;
  workspace: string;
  channels: string[];
  mcp?: McpStatus;
  disk?: DiskStatus;
  dashboard: {
    host: string;
    port: number;
    streaming: boolean;
    pairingKeyCount: number;
  };
}

export interface ConfigResponse {
  [key: string]: unknown;
}

export interface ProviderInfo {
  name: string;
  label: string;
  kind: string;
  apiBase: string | null;
  hasApiKey: boolean;
  isLocal: boolean;
  active: boolean;
  role: string;
  roles: string[];
  model: string;
}

export type ModalityRole = "main" | "local" | "image";

export interface ModalityBinding {
  provider: string | null;
  model: string | null;
}

export interface ModalitiesResponse {
  main: ModalityBinding;
  local: ModalityBinding;
  image: ModalityBinding;
  active: string;
}

export interface ProvidersResponse {
  providers: ProviderInfo[];
  active: string;
}

export interface ProviderModelsResponse {
  provider: string;
  models: string[];
}

export interface RoleStatusResponse {
  main: string;
  main_model: string | null;
  local: string | null;
  local_model: string | null;
  image: string | null;
  image_model: string | null;
  active: string;
}

export interface RuntimeSetResponse {
  ok: boolean;
  applied: boolean;
  error?: string;
}

export interface UsageSummary {
  available: boolean;
  window_days: number;
  /** Optional on older gateways; missing means a finite window with no known span. */
  all_time?: boolean;
  earliest_ts?: string | null;
  span_days?: number;
  /** Active per-model filter (null/absent => all models). */
  model?: string | null;
  totals: {
    requests: number;
    prompt_tokens: number;
    cached_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    cache_hit_pct: number;
  };
  by_model: Array<{
    model: string;
    provider: string;
    requests: number;
    prompt_tokens: number;
    cached_tokens: number;
    completion_tokens: number;
    cache_hit_pct: number;
  }>;
  timeseries: Array<{
    ts: string;
    prompt_tokens: number;
    cached_tokens: number;
    completion_tokens: number;
    cache_hit_pct: number;
  }>;
}

export interface JobMeta {
  [key: string]: unknown;
}

export interface JobEvent {
  id: number;
  ts: string;
  event_type: string;
  level: string;
  message: string;
  payload: Record<string, unknown> | null;
}

export interface Job {
  id: number;
  kind: string;
  title: string;
  status: string;
  repo: string | null;
  model: string | null;
  spec_path: string | null;
  result_path: string | null;
  meta: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  event_count: number;
  /**
   * True when the job claims to be running but has had no heartbeat for
   * JOB_STALE_MINUTES. The UI shows STALLED rather than claiming "running".
   */
  stalled?: boolean;
  last_event: {
    ts: string;
    event_type: string;
    level: string;
    message: string;
  } | null;
}

export interface JobsListResponse {
  jobs: Job[];
}

export interface JobDetailResponse {
  job: Job;
  events: JobEvent[];
  spec_text: string | null;
  result_text: string | null;
}
/**
 * Footer parity data (spec section D).
 *
 * Mirrors what `format_usage_footer` renders for Telegram (tokens, tokens/sec,
 * cost) and adds topic + context usage, which the dashboard shows natively.
 * Every field is nullable: telemetry failures degrade one field, never the strip.
 */
export interface SessionFooter {
  sessionKey: string;
  tokens: number;
  tokensPerSec: number;
  cost: number | null;
  topic: string | null;
  contextUsedTokens: number | null;
  contextLength: number | null;
  contextPct: number | null;
  model: string | null;
  provider: string | null;
  messageCount: number;
}
