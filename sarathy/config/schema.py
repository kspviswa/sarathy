"""Configuration schema using Pydantic."""

from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, RootModel
from pydantic.alias_generators import to_camel
from pydantic_settings import BaseSettings


class Base(BaseModel):
    """Base model that accepts both camelCase and snake_case keys."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class TelegramConfig(Base):
    """Telegram channel configuration."""

    enabled: bool = False
    token: str = ""  # Bot token from @BotFather
    allow_from: list[str] = Field(default_factory=list)  # Allowed user IDs or usernames
    proxy: str | None = (
        None  # HTTP/SOCKS5 proxy URL, e.g. "http://127.0.0.1:7890" or "socks5://127.0.0.1:1080"
    )
    reply_to_message: bool = False  # If true, bot replies quote the original message
    streaming: bool = False  # Stream responses in progress
    react_to_message: bool = False  # Add emoji reaction to user's message while processing
    reaction_emoji: str = "👀"  # Emoji to use for reaction


class DiscordConfig(Base):
    """Discord channel configuration."""

    enabled: bool = False
    token: str = ""  # Bot token from Discord Developer Portal
    allow_from: list[str] = Field(default_factory=list)  # Allowed user IDs
    gateway_url: str = "wss://gateway.discord.gg/?v=10&encoding=json"
    intents: int = 37377  # GUILDS + GUILD_MESSAGES + DIRECT_MESSAGES + MESSAGE_CONTENT
    streaming: bool = False  # Stream responses in progress


class EmailConfig(Base):
    """Email channel configuration (IMAP inbound + SMTP outbound)."""

    enabled: bool = False
    consent_granted: bool = False  # Explicit owner permission to access mailbox data

    # IMAP (receive)
    imap_host: str = ""
    imap_port: int = 993
    imap_username: str = ""
    imap_password: str = ""
    imap_mailbox: str = "INBOX"
    imap_use_ssl: bool = True

    # SMTP (send)
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_use_tls: bool = True
    smtp_use_ssl: bool = False
    from_address: str = ""

    # Behavior
    auto_reply_enabled: bool = (
        True  # If false, inbound email is read but no automatic reply is sent
    )
    poll_interval_seconds: int = 30
    mark_seen: bool = True
    max_body_chars: int = 12000
    subject_prefix: str = "Re: "
    allow_from: list[str] = Field(default_factory=list)  # Allowed sender email addresses


class DashboardConfig(Base):
    """Dashboard channel configuration (web UI / PWA)."""

    enabled: bool = False
    host: str = "0.0.0.0"  # Bind address; 0.0.0.0 to reach from LAN devices (phone)
    port: int = 18790
    streaming: bool = True  # Stream token-level progress into the chat UI
    pairing_keys: list[str] = Field(default_factory=list)  # CLI-managed; never exposed via API
    allow_from: list[str] = Field(default_factory=list)  # Optional IP allowlist (empty = allow all)


def _default_satellites_allowed_tools() -> list[str]:
    return [
        "memory",
        "kb",
        "read_file",
        "list_dir",
        "web_fetch",
        "mcp_uttaram_search",
        "mcp_uttaram_crawl_as_md",
        "mcp_uttaram_crawl_as_html",
        "mcp_uttaram_crawl_batch",
    ]


class SatellitesConfig(Base):
    """LAN-only voice satellites (ESP32 pucks). Auth is CIDR allowlist only — no token."""

    enabled: bool = False
    allow_cidrs: list[str] = Field(default_factory=lambda: ["192.168.0.0/16"])
    max_utterance_s: int = 30
    stt_model: str = "small"
    # Deprecated aliases: folded into voice.tts at load time; ignored when the
    # canonical voice.tts block is present. Kept so old configs still validate.
    tts_voice: str = "bm_lewis"
    tts_lang: str = "en-gb"
    tts_speed: float = 0.95
    filler_phrase: str = "Let me look that up."
    # Optional audio file (mp3/wav/ogg/…) played instead of the spoken filler
    # while the agent is still working. Decoded to mono 16-bit PCM at 24 kHz
    # with ffmpeg, so the device keeps receiving raw PCM only. Empty = speak
    # ``filler_phrase`` as before.
    filler_sound: str = ""
    filler_after_s: float = 1.2
    max_concurrent: int = 2
    rate_limit_per_min: int = 20
    streaming: bool = True  # Stream sentence-level TTS as the reply grows
    # Hard ceiling for a live radio stream, even if the user never stops it.
    max_radio_s: int = 3600
    allowed_tools: list[str] = Field(default_factory=_default_satellites_allowed_tools)


class ClientsConfig(Base):
    """Sarathy Clients: other machines that connect to ``/ws/sc`` on the dashboard's port.

    A client can do nothing until a person accepts it in the dashboard, and what it
    offers is decided on that machine. Turn this off to close ``/ws/sc`` altogether.
    """

    enabled: bool = True


class TTSEngineConfig(Base):
    """A script-backed TTS engine known to ``voice/tts.sh``."""

    type: str = "script"
    command: str = ""  # Path relative to the voice dir, or an absolute path
    sample_rate: int = 24_000
    languages: list[str] = Field(default_factory=list)
    format: str = "wav"


class VoiceTTSConfig(Base):
    """One source of truth for the half-duplex TTS backend.

    ``engine`` is the primary, ``fallback`` the ordered skip chain used by
    ``tts.sh``. Adding an engine needs a script plus one ``engines`` entry —
    never a code change.
    """

    engine: str = "maya2"
    fallback: list[str] = Field(default_factory=lambda: ["kokoro"])
    voice: str = "Vasant"
    lang: str = "ta"
    speed: float = 0.92
    engines: dict[str, TTSEngineConfig] = Field(
        default_factory=lambda: {
            "maya2": TTSEngineConfig(
                command="engines/maya2.sh",
                sample_rate=48_000,
                languages=["ta", "en"],
            ),
            "kokoro": TTSEngineConfig(
                command="engines/kokoro.sh",
                sample_rate=24_000,
                languages=["en-gb", "ta"],
            ),
        }
    )


class VoiceConfig(Base):
    """Voice settings shared by both half-duplex consumers."""

    tts: VoiceTTSConfig = Field(default_factory=VoiceTTSConfig)


class BackendConfig(Base):
    """Backend channel configuration (third trigger path for agents/jobs).

    Disabled by default; Sarathy enables it post-deploy with a generated token.
    """

    enabled: bool = False
    host: str = "127.0.0.1"  # Localhost only — never expose to the network
    port: int = 18791
    token: str = ""  # Bearer token; empty = refuse start
    allow_from: list[str] = Field(default_factory=list)  # optional event-source allowlist
    jobs_db_path: str | None = None  # default ~/.sarathy/workspace/jobs/jobs.db
    tail_event_types: list[str] = Field(
        default_factory=lambda: ["needs_input", "crash", "stalled"]
    )
    # Events older than this are skipped while catching up (never replayed as
    # wakes/pings after downtime). 0 disables the guard.
    tail_max_age_seconds: int = 1800


class AskConfig(Base):
    """Ask mode configuration (the research engine behind the dashboard tab).

    The engine itself lives in the separate ``uttaram-backend`` service; the
    gateway only proxies to it, so the URL is configuration and never a
    literal in the handler.
    """

    enabled: bool = True  # Serve /api/ask (the proxy)
    backend_url: str = "http://127.0.0.1:7777"  # The uttaram-backend service
    timeout_s: int = 300  # Upstream request timeout for one Ask turn

    # The chat model the media endpoints rewrite queries with. They REQUIRE a
    # `chatModel` in the body (uttaram-backend/api/{images,videos}); Uttaram's
    # browser reads it from localStorage, but the dashboard must not — the model
    # a request spends money on is the gateway's decision, not the page's. The
    # proxy injects this pair, and a browser-supplied `chatModel` is ignored.
    # MUST name a chat model configured in uttaram-backend/data/config.json.
    media_model_provider: str = "openrouter"
    media_model_key: str = "deepseek/deepseek-v4.1-flash-1017"

    # Who is asking. Ask answers are PERSONALIZED with this: the research
    # engine puts it in the writer prompt, so "what's the weather like?" means
    # the asker's city and "my commute" means the asker's commute. Uttaram's
    # browser reads these from localStorage; the gateway owns them here, the
    # same way it owns the model choice — a page must not be able to claim to
    # be someone else.
    profile_name: str = ""
    profile_location: str = ""
    profile_about: str = ""
    # The asker's clock. "Today" in an answer must be the asker's today.
    timezone: str = "America/Toronto"


class ChannelsConfig(Base):
    """Configuration for chat channels."""

    send_progress: bool = True  # stream agent's text progress to the channel
    send_tool_hints: bool = False  # stream tool-call hints (e.g. read_file("…"))
    telegram: TelegramConfig = Field(default_factory=TelegramConfig)
    discord: DiscordConfig = Field(default_factory=DiscordConfig)
    email: EmailConfig = Field(default_factory=EmailConfig)
    dashboard: DashboardConfig = Field(default_factory=DashboardConfig)
    satellites: SatellitesConfig = Field(default_factory=SatellitesConfig)
    clients: ClientsConfig = Field(default_factory=ClientsConfig)
    backend: BackendConfig = Field(default_factory=BackendConfig)


class AgentDefaults(Base):
    """Default agent configuration."""

    workspace: str = "~/.sarathy/workspace"
    model: str = "llama3"  # Default to local model (Ollama/LMStudio/vLLM)
    provider: str = ""  # REQUIRED - must match a provider key in providers section
    max_tokens: int = 4096
    temperature: float = 0.1
    max_tool_iterations: int = 40
    memory_window: int = 100
    session_cache_size: int = 50  # Max sessions to keep in memory
    max_session_messages: int = 500  # Max messages per session in memory
    context_length: int = (
        8192  # Max context length for the model (used for context usage calculation)
    )
    reasoning_effort: str | None = (
        None  # "off", "low", "medium", "high", "xhigh" for thinking-enabled models
    )
    max_concurrent_sessions: int = 4  # Max sessions that can run concurrently (1..16)


class MemoryArchivalConfig(Base):
    """Memory archival configuration (legacy, kept for migration)."""

    enabled: bool = True
    interval_seconds: int = 1800
    max_session_size: int = 1000
    auto_create_new_session: bool = True
    extract_facts_for_memory: bool = True


class MemoryConfig(Base):
    """Memory system configuration."""

    enabled: bool = True
    memory_char_limit: int = 2200
    user_char_limit: int = 1375
    max_session_size: int = 1000
    auto_create_new_session: bool = True


class ReviewConfig(Base):
    """Background review configuration for idle-time learning."""

    enabled: bool = True
    cooldown_seconds: int = 5
    max_queue_size: int = 5


class AgentsConfig(Base):
    """Agent configuration."""

    defaults: AgentDefaults = Field(default_factory=AgentDefaults)
    memory_archival: MemoryArchivalConfig = Field(default_factory=MemoryArchivalConfig)
    memory: MemoryConfig = Field(default_factory=MemoryConfig)
    review: ReviewConfig = Field(default_factory=ReviewConfig)


class ProviderConfig(Base):
    """LLM provider configuration.

    ``kind`` selects how the provider is driven:
      - ``custom``  : any OpenAI-compatible endpoint (direct client)
      - ``ollama``  : Ollama (local)
      - ``lmstudio``: LM Studio (local, OpenAI-compatible)
      - ``vllm``    : vLLM (local, OpenAI-compatible)
      - ``litellm`` : a hosted provider driven through LiteLLM
    """

    kind: str = "custom"
    api_key: str = "dummy"
    api_base: str | None = "http://localhost:11434"
    extra_headers: dict[str, str] | None = None
    label: str = ""  # Optional human-readable name shown in UIs
    role: str = ""  # "main" (interactive voice) | "local" (async/cheap) | "" (ad-hoc)
    model: str = ""  # Per-provider model override; "" = use active/agent-default model


class ProvidersConfig(RootModel[dict[str, ProviderConfig]]):
    """Configuration for LLM providers.

    Providers are stored as an arbitrary map so any number of OpenAI-compatible
    endpoints can be added, edited, or removed at runtime. The known local
    providers (ollama, lmstudio, vllm) and the legacy ``custom`` entry are
    seeded automatically for first-time users.

    Serializes as a flat ``{name: config}`` map (backward compatible with the
    previous fixed ``providers`` block in ``config.json``).
    """

    root: dict[str, ProviderConfig] = Field(
        default_factory=lambda: {
            "custom": ProviderConfig(
                kind="custom",
                api_key="dummy",
                api_base="http://localhost:8000/v1",
                label="Custom (OpenAI-compatible)",
            ),
            "ollama": ProviderConfig(
                kind="ollama", api_key="dummy", api_base="http://localhost:11434", label="Ollama"
            ),
            "lmstudio": ProviderConfig(
                kind="lmstudio",
                api_key="dummy",
                api_base="http://localhost:1234/v1",
                label="LM Studio",
            ),
            "vllm": ProviderConfig(kind="vllm", api_key="dummy", api_base="", label="vLLM"),
        }
    )

    def __getitem__(self, name: str) -> ProviderConfig:
        return self.root[name]

    def __setitem__(self, name: str, value: ProviderConfig) -> None:
        self.root[name] = value

    def __delitem__(self, name: str) -> None:
        del self.root[name]

    def pop(self, name: str, default: ProviderConfig | None = None) -> ProviderConfig | None:
        return self.root.pop(name, default)

    def __contains__(self, name: object) -> bool:
        return name in self.root

    def get(self, name: str, default: ProviderConfig | None = None) -> ProviderConfig | None:
        return self.root.get(name, default)

    def items(self):
        return self.root.items()

    def keys(self):
        return self.root.keys()

    def values(self):
        return self.root.values()

    def __iter__(self):
        return iter(self.root)


class HeartbeatConfig(Base):
    """Heartbeat service configuration."""

    enabled: bool = True
    interval_s: int = 30 * 60  # 30 minutes


class GatewayConfig(Base):
    """Gateway/server configuration."""

    host: str = "0.0.0.0"
    port: int = 18790
    heartbeat: HeartbeatConfig = Field(default_factory=HeartbeatConfig)


class WebSearchConfig(Base):
    """Web search tool configuration."""

    enabled: bool = True  # Whether to enable web search tool
    provider: str = "firecrawl"  # Provider: "brave" or "firecrawl"
    api_key: str = ""  # Provider API key (fallback to env var if empty)
    max_results: int = 5  # Maximum results to return


class WebToolsConfig(Base):
    """Web tools configuration."""

    search: WebSearchConfig = Field(default_factory=WebSearchConfig)


class ExecToolConfig(Base):
    """Shell exec tool configuration."""

    timeout: int = 60
    path_append: str = ""


class MCPServerConfig(Base):
    """MCP server connection configuration (stdio or HTTP)."""

    command: str = ""  # Stdio: command to run (e.g. "npx")
    args: list[str] = Field(default_factory=list)  # Stdio: command arguments
    env: dict[str, str] = Field(default_factory=dict)  # Stdio: extra env vars
    url: str = ""  # HTTP: streamable HTTP endpoint URL
    headers: dict[str, str] = Field(default_factory=dict)  # HTTP: Custom HTTP Headers
    tool_timeout: int = 30  # Seconds before a tool call is cancelled
    # Seconds allowed for the initial connect (transport + handshake + list_tools).
    # A server that exceeds this is skipped for the run — the gateway must never
    # hang because an MCP endpoint is down.
    connect_timeout: float = 10.0


class ToolsConfig(Base):
    """Tools configuration."""

    web: WebToolsConfig = Field(default_factory=WebToolsConfig)
    exec: ExecToolConfig = Field(default_factory=ExecToolConfig)
    restrict_to_workspace: bool = False  # If true, restrict all tool access to workspace directory
    mcp_servers: dict[str, MCPServerConfig] = Field(default_factory=dict)


class ModalityBinding(Base):
    """A ``provider`` + ``model`` pairing assigned to one modality (role).

    ``provider`` is a key into :class:`ProvidersConfig`; ``model`` is the model
    to run on it. Either may be empty (unassigned). The same pairing may be
    reused across modalities — a single local endpoint can serve main, local
    and image at once.
    """

    provider: str = ""
    model: str = ""


class ModalitiesConfig(Base):
    """The provider/model pairing for each modality Sarathy speaks through.

    ``main`` is the interactive voice, ``local`` backs ``/local`` and cheap
    async side turns, ``image`` handles vision requests. This supersedes the
    per-provider ``role`` tag (which is still read as a fallback for configs
    written before this block existed).
    """

    main: ModalityBinding = Field(default_factory=ModalityBinding)
    local: ModalityBinding = Field(default_factory=ModalityBinding)
    image: ModalityBinding = Field(default_factory=ModalityBinding)


class Config(BaseSettings):
    """Root configuration for sarathy."""

    agents: AgentsConfig = Field(default_factory=AgentsConfig)
    channels: ChannelsConfig = Field(default_factory=ChannelsConfig)
    providers: ProvidersConfig = Field(default_factory=ProvidersConfig)
    modalities: ModalitiesConfig = Field(default_factory=ModalitiesConfig)
    gateway: GatewayConfig = Field(default_factory=GatewayConfig)
    tools: ToolsConfig = Field(default_factory=ToolsConfig)
    ask: AskConfig = Field(default_factory=AskConfig)
    voice: VoiceConfig = Field(default_factory=VoiceConfig)

    @property
    def workspace_path(self) -> Path:
        """Get expanded workspace path."""
        return Path(self.agents.defaults.workspace).expanduser()

    def provider_items(self) -> list[tuple[str, ProviderConfig]]:
        """Return ``(name, config)`` pairs for every configured provider."""
        return list(self.providers.items())

    def _match_provider(
        self, model: str | None = None
    ) -> tuple["ProviderConfig | None", str | None]:
        """Get provider config and name from explicit provider setting.

        Requires agents.defaults.provider to be set and must match a configured provider.
        """
        provider_name = self.agents.defaults.provider
        if not provider_name:
            raise ValueError(
                f"Missing required 'provider' in agents.defaults. "
                f"Available providers: {', '.join(self.providers.keys())}"
            )

        # Get the provider config directly by name
        p = self.providers.get(provider_name)
        if not p:
            raise ValueError(
                f"Unknown provider '{provider_name}' in agents.defaults.provider. "
                f"Available providers: {', '.join(self.providers.keys())}"
            )

        return p, provider_name

    def get_provider(self) -> ProviderConfig | None:
        """Get provider config from explicit provider setting."""
        p, _ = self._match_provider()
        return p

    def get_provider_name(self) -> str | None:
        """Get the explicit provider name from config (e.g. 'ollama', 'custom')."""
        _, name = self._match_provider()
        return name

    def get_api_key(self) -> str | None:
        """Get API key for the configured provider."""
        p = self.get_provider()
        return p.api_key if p else None

    def get_api_base(self) -> str | None:
        """Get API base URL for the configured provider."""
        from sarathy.providers.registry import find_by_name

        p, name = self._match_provider()
        if p and p.api_base:
            return p.api_base
        if name:
            spec = find_by_name(name) or find_by_name(p.kind if p else "")
            if spec and spec.is_gateway and spec.default_api_base:
                return spec.default_api_base
        return None

    model_config = ConfigDict(env_prefix="SARATHY_", env_nested_delimiter="__")
