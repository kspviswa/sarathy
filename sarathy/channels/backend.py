"""Backend channel: the third trigger path for the gateway.

Localhost-only, token-gated HTTP endpoint plus a jobs.db event tailer that
wake Sarathy when backend agents/workers/jobs emit events. Events land in
isolated ``backend:<job_id>`` sessions and are consumed exactly like any
channel message.

Disabled by default; enabled post-deploy with a generated token.
"""

from __future__ import annotations

import asyncio
import hmac
import json
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from aiohttp import web
from loguru import logger

from sarathy.bus.events import InboundMessage, OutboundMessage
from sarathy.bus.queue import MessageBus
from sarathy.channels.base import BaseChannel
from sarathy.config.schema import BackendConfig
from sarathy.core.notify import (
    DASHBOARD_CHANNEL,
    TG_LIVE_CHAT_ID,
    dashboard_target,
    normalize_targets,
    notify_targets_to_json,
)

# `TG_LIVE_CHAT_ID` moved to sarathy.core.notify (the single source of truth) but
# is still bound here, so existing `from sarathy.channels.backend import
# TG_LIVE_CHAT_ID` callers keep working unchanged.

_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}


def resolve_escalate_targets(
    escalate_to: Any, *, fallback_to_live: bool = True
) -> list[tuple[str, str]]:
    """Resolve an ``escalate_to`` value into its target list.

    Accepts the legacy single ``"channel:chat_id"`` string OR a list (of
    strings / ``{channel, chat_id}`` dicts) so one backend wake can fan out to
    several surfaces.

    ``fallback_to_live`` selects the unset behavior: the trigger ack falls back
    to the Telegram live chat (KB #391 — a relay must always reach Viswa), while
    ``send()`` does NOT escalate an unset value (an unsolicited Telegram ping
    per turn is exactly the flood job 116 fixed). A string with no ``":"`` is
    malformed and never a target, in either path.
    """
    if not escalate_to:
        return [("telegram", TG_LIVE_CHAT_ID)] if fallback_to_live else []
    if isinstance(escalate_to, str) and ":" not in escalate_to:
        return [("telegram", TG_LIVE_CHAT_ID)] if fallback_to_live else []
    targets = normalize_targets(escalate_to)
    if targets:
        return targets
    return [("telegram", TG_LIVE_CHAT_ID)] if fallback_to_live else []


def escalation_metadata(
    channel: str, *, title: str | None = None, tab: str = "jobs"
) -> dict[str, Any]:
    """Metadata for one escalated copy of a backend reply.

    Telegram targets get a plain chat message, exactly as before. The dashboard
    surface gets ``notify: True`` so ``DashboardChannel.send()`` renders an
    in-app notification (bell badge + notification center) instead of dumping
    the relay output into the chat transcript — the same escalation the user
    would get on Telegram, in the form their surface understands.

    ``tab`` is the dashboard view the notification deep-links to; it defaults to
    the jobs view, which is where backend escalations belong.
    """
    metadata: dict[str, Any] = {"_progress": False, "_tool_hint": False}
    if channel == DASHBOARD_CHANNEL:
        metadata["notify"] = True
        metadata["tab"] = tab
        if title:
            metadata["notify_title"] = title
    return metadata


def escalate_meta(escalate_to: Any) -> str | list[dict[str, str]]:
    """Canonical metadata value for a resolved escalation target set.

    A single target stays a ``"channel:chat_id"`` string so existing callers and
    stored metadata keep working verbatim; a fan-out is stored as the list form.
    """
    targets = resolve_escalate_targets(escalate_to)
    if len(targets) == 1:
        channel, chat_id = targets[0]
        return f"{channel}:{chat_id}"
    return notify_targets_to_json(targets)


def default_jobs_db_path() -> Path:
    """Default location of the jobs DB (read-only for this channel)."""
    return Path.home() / ".sarathy" / "workspace" / "jobs" / "jobs.db"


def default_watermark_path(jobs_db_path: Path | None = None) -> Path:
    """Default watermark file (workspace sessions dir, next to index.db)."""
    db = Path(jobs_db_path) if jobs_db_path else default_jobs_db_path()
    workspace = db.resolve().parent.parent
    return workspace / "sessions" / "backend_watermark.json"


def format_event_text(
    event_type: str, source: str, job_id: str | None, message: str
) -> str:
    """Human-readable one-line summary of a backend event."""
    message = (message or "").strip()
    if job_id:
        headline = f"[job {job_id} {event_type}]"
    else:
        headline = f"[{source} {event_type}]"
    return f"{headline} {message}".strip() if message else headline


def normalize_envelope(data: Any) -> tuple[dict | None, str | None]:
    """Validate a POST /event body. Returns (envelope, error)."""
    if not isinstance(data, dict):
        return None, "body must be a JSON object"
    event_type = data.get("event_type")
    source = data.get("source")
    if not isinstance(event_type, str) or not event_type.strip():
        return None, "missing required field: event_type"
    if not isinstance(source, str) or not source.strip():
        return None, "missing required field: source"
    job_id = data.get("job_id")
    job_id = str(job_id).strip() if job_id is not None else None
    job_id = job_id or None
    payload = data.get("payload")
    if payload is None:
        payload = {}
    if not isinstance(payload, dict):
        return None, "payload must be a JSON object"
    envelope = {
        "event_type": event_type.strip(),
        "source": source.strip(),
        "job_id": job_id,
        "source_session_id": data.get("source_session_id"),
        "payload": payload,
        "ts": data.get("ts")
        or datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "escalate_to": data.get("escalate_to"),
    }
    return envelope, None


def _consult_keys_in_targets(raw: Any) -> list[str]:
    candidates: list[str] = []
    if isinstance(raw, str):
        candidates.append(raw)
        if raw.lstrip().startswith("["):
            try:
                decoded = json.loads(raw)
            except (TypeError, ValueError):
                decoded = None
            if isinstance(decoded, list):
                candidates.extend(item for item in decoded if isinstance(item, str))
    elif isinstance(raw, (list, tuple)):
        for item in raw:
            if isinstance(item, str):
                candidates.append(item)
            elif isinstance(item, dict):
                channel = str(item.get("channel") or "").strip()
                chat_id = str(item.get("chat_id") or item.get("chatId") or "").strip()
                if channel and chat_id:
                    candidates.append(f"{channel}:{chat_id}")
    elif isinstance(raw, dict):
        channel = str(raw.get("channel") or "").strip()
        chat_id = str(raw.get("chat_id") or raw.get("chatId") or "").strip()
        if channel and chat_id:
            candidates.append(f"{channel}:{chat_id}")
    return [item for item in candidates if item.startswith("consult:")]


def resolve_consult_session(envelope: dict) -> str | None:
    payload = envelope.get("payload")
    payload = payload if isinstance(payload, dict) else {}
    extra = payload.get("extra")
    extra = extra if isinstance(extra, dict) else {}

    for source in (
        envelope.get("source_session_id"),
        payload.get("source_session_id"),
        extra.get("source_session_id"),
    ):
        if isinstance(source, str) and source.startswith("consult:"):
            return source

    for targets in (
        envelope.get("escalate_to"),
        payload.get("escalate_to"),
        extra.get("escalate_to"),
    ):
        found = _consult_keys_in_targets(targets)
        if found:
            return found[0]
    return None


def envelope_to_inbound(envelope: dict) -> InboundMessage:
    """Build the isolated-session InboundMessage for a validated envelope."""
    event_type = envelope["event_type"]
    source = envelope["source"]
    job_id = envelope.get("job_id")
    payload = envelope.get("payload") or {}
    message = payload.get("message", "") if isinstance(payload, dict) else ""
    chat_id = job_id or source
    return InboundMessage(
        channel="backend",
        sender_id=source,
        chat_id=chat_id,
        content=format_event_text(event_type, source, job_id, str(message or "")),
        metadata=dict(envelope),
        session_key_override=resolve_consult_session(envelope) or f"backend:{chat_id}",
    )


def _consult_key_from_event(event: dict) -> str | None:
    """Extract the ``consult:<persona>/<case>`` key carried on a job event.

    The verification/closed events a consult job emits stamp the case thread in
    ``escalate_to`` (and a bare ``persona/case`` in ``source_session_id``). The
    backend channel needs the full key to run the answer-assembly step.
    """
    payload = event.get("payload")
    if isinstance(payload, str):
        try:
            payload = json.loads(payload)
        except (TypeError, ValueError):
            payload = {}
    if not isinstance(payload, dict):
        return None

    found = _consult_keys_in_targets(payload.get("escalate_to"))
    if found:
        return found[0]

    source = payload.get("source_session_id")
    if isinstance(source, str) and source.strip():
        raw = source.strip()
        return raw if raw.startswith("consult:") else f"consult:{raw}"
    return None


def _load_watermark(path: Path) -> int:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return int(data.get("last_id", 0))
    except Exception:
        return 0


def _save_watermark(path: Path, last_id: int) -> None:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"last_id": last_id}), encoding="utf-8")
    except Exception as e:
        logger.warning("Failed to persist backend watermark {}: {}", path, e)


class BackendChannel(BaseChannel):
    """Localhost HTTP endpoint + jobs.db tailer firing isolated sessions."""

    name = "backend"

    def __init__(
        self,
        config: BackendConfig,
        bus: MessageBus,
        watermark_path: Path | None = None,
        poll_interval: float = 5.0,
    ):
        super().__init__(config, bus)
        self.config: BackendConfig = config
        self._watermark_path = (
            Path(watermark_path)
            if watermark_path
            else default_watermark_path(
                Path(config.jobs_db_path) if config.jobs_db_path else None
            )
        )
        self._poll_interval = poll_interval
        self._runner: web.AppRunner | None = None
        self._site: web.TCPSite | None = None
        self._tailer_task: asyncio.Task | None = None
        self._watermark: int = 0
        self._watermark_ready: bool = False

    # ------------------------------------------------------------------ app

    def _build_app(self) -> web.Application:
        app = web.Application()
        app.router.add_post("/event", self._handle_event)
        app.router.add_get("/health", self._handle_health)
        return app

    @property
    def bound_port(self) -> int | None:
        """Actual bound port (useful when configured with port 0)."""
        try:
            sockets = self._site._server.sockets if self._site else None  # type: ignore[union-attr]
        except Exception:
            return None
        if not sockets:
            return None
        try:
            return int(sockets[0].getsockname()[1])
        except Exception:
            return None

    # ------------------------------------------------------------------ start/stop

    async def start(self) -> None:
        if not self.config.token:
            logger.error(
                "Backend channel refusing to start: no token configured. "
                "Generate one and set channels.backend.token to enable it."
            )
            return
        host = self.config.host
        if host not in _LOOPBACK_HOSTS:
            logger.warning(
                "Backend channel host '{}' is not loopback; forcing 127.0.0.1.",
                host,
            )
            host = "127.0.0.1"

        app = self._build_app()
        self._runner = web.AppRunner(app, access_log=None)
        try:
            await self._runner.setup()
            self._site = web.TCPSite(self._runner, host, self.config.port)
            await self._site.start()
        except Exception:
            # A failed bind must leave no half-built runner behind: the channel
            # manager retries the start, and a stale runner would leak sockets.
            await self._cleanup_http()
            raise
        self._running = True
        logger.info("Backend channel listening on http://{}:{}", host, self.bound_port)

        self._tailer_task = asyncio.create_task(self._tail_loop())
        while self._running:
            await asyncio.sleep(1)

    async def _cleanup_http(self) -> None:
        """Tear down the HTTP runner/site (idempotent, never raises)."""
        if self._runner:
            try:
                await self._runner.cleanup()
            except Exception:
                pass
            self._runner = None
            self._site = None

    async def stop(self) -> None:
        self._running = False
        if self._tailer_task:
            self._tailer_task.cancel()
            try:
                await self._tailer_task
            except asyncio.CancelledError:
                pass
            self._tailer_task = None
        await self._cleanup_http()

    # ------------------------------------------------------------------ http

    def _authorized(self, request: web.Request) -> bool:
        token = self.config.token
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            candidate = auth[len("Bearer ") :].strip()
        else:
            candidate = request.headers.get("X-Sarathy-Token", "").strip()
        if not candidate:
            return False
        return hmac.compare_digest(candidate, token)

    async def _handle_health(self, request: web.Request) -> web.Response:
        return web.json_response({"ok": True})

    async def _handle_event(self, request: web.Request) -> web.Response:
        if not self._authorized(request):
            return web.json_response({"error": "unauthorized"}, status=401)
        try:
            data = await request.json()
        except Exception:
            return web.json_response({"error": "invalid JSON body"}, status=400)
        envelope, error = normalize_envelope(data)
        if envelope is None:
            return web.json_response({"error": error}, status=400)
        allow_from = getattr(self.config, "allow_from", []) or []
        if allow_from and envelope["source"] not in allow_from:
            return web.json_response({"error": "source not allowed"}, status=403)
        msg = envelope_to_inbound(envelope)
        await self.bus.publish_inbound(msg)
        await self._publish_trigger_ack(msg)
        return web.json_response({"ok": True, "session": msg.session_key_override})

    # ------------------------------------------------------------------ tailer

    def _jobs_db(self) -> Path:
        if self.config.jobs_db_path:
            return Path(self.config.jobs_db_path)
        return default_jobs_db_path()

    def _init_watermark(self) -> None:
        """First-run init: start AFTER existing rows (never replay history)."""
        if self._watermark_path.exists():
            self._watermark = _load_watermark(self._watermark_path)
        else:
            self._watermark = self._current_max_event_id()
            _save_watermark(self._watermark_path, self._watermark)
        self._watermark_ready = True

    def _current_max_event_id(self) -> int:
        path = self._jobs_db()
        if not path.exists():
            return 0
        try:
            conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
            try:
                row = conn.execute("SELECT MAX(id) FROM job_events").fetchone()
            finally:
                conn.close()
            return int(row[0]) if row and row[0] is not None else 0
        except Exception as e:
            logger.warning("Backend tailer could not read jobs.db max id: {}", e)
            return 0

    def _max_event_age(self) -> float:
        """Events older than this (seconds) are skipped, not replayed.

        A gateway that was down (or whose channel was dead) accumulates events.
        Replaying them on recovery is a flood: stale ``completed``/``crash``
        events wake the agent for jobs that are long closed, and every
        ``notify_html`` lights an in-app notification for old news. The job
        history is still visible in the dashboard's jobs view — only the
        wake-ups and pings are dropped. 0 disables the guard.
        """
        try:
            return float(getattr(self.config, "tail_max_age_seconds", 0) or 0)
        except (TypeError, ValueError):
            return 0.0

    @staticmethod
    def _event_age_seconds(ts: Any) -> float | None:
        if not isinstance(ts, str) or not ts.strip():
            return None
        raw = ts.strip().replace("Z", "+00:00")
        try:
            parsed = datetime.fromisoformat(raw)
        except ValueError:
            return None
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return (datetime.now(timezone.utc) - parsed).total_seconds()

    def _poll_new_events(self) -> list[dict]:
        """Read-only poll for events after the high-watermark. Advances it."""
        path = self._jobs_db()
        if not path.exists():
            return []
        try:
            conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
            try:
                rows = conn.execute(
                    "SELECT id, job_id, ts, event_type, level, message, payload"
                    " FROM job_events WHERE id > ? ORDER BY id",
                    (self._watermark,),
                ).fetchall()
            finally:
                conn.close()
        except Exception as e:
            logger.warning("Backend tailer poll failed: {}", e)
            return []
        max_age = self._max_event_age()
        events = []
        stale = 0
        for row in rows:
            event_id, job_id, ts, event_type, level, message, payload = row
            self._watermark = max(self._watermark, int(event_id))
            if max_age > 0:
                age = self._event_age_seconds(ts)
                if age is not None and age > max_age:
                    # Still advance the watermark: a skipped event must never be
                    # replayed on the next poll.
                    stale += 1
                    continue
            parsed_payload: Any = {}
            if payload:
                if isinstance(payload, str):
                    try:
                        parsed_payload = json.loads(payload)
                    except Exception:
                        parsed_payload = {"raw": payload}
                else:
                    parsed_payload = payload
            events.append(
                {
                    "id": int(event_id),
                    "job_id": str(job_id),
                    "ts": ts,
                    "event_type": event_type,
                    "level": level,
                    "message": message or "",
                    "payload": parsed_payload,
                }
            )
        if stale:
            logger.info(
                "Backend tailer skipped {} event(s) older than {}s while catching up",
                stale,
                int(max_age),
            )
        if rows:
            _save_watermark(self._watermark_path, self._watermark)
        return events

    def _tail_event_to_inbound(self, event: dict) -> InboundMessage | None:
        """Convert a jobs.db row to an InboundMessage (None when filtered out)."""
        wanted = set(getattr(self.config, "tail_event_types", []) or [])
        if event["event_type"] not in wanted:
            return None
        job_id = event["job_id"]
        sender_id = f"job-{job_id}"
        # Escalation target: allow the event row to carry a session/chat to
        # escalate into (source_session_id), else fall back to the LIVE session
        # chat id so relays always reach the user. Never None.
        payload = event.get("payload") or {}
        if not isinstance(payload, dict):
            payload = {}
        source_session_id = payload.get("source_session_id")
        # A list escalates to several surfaces; a single/unset value resolves to
        # the live Telegram chat as before (KB #391).
        escalate_to = escalate_meta(payload.get("escalate_to"))
        envelope = {
            "event_type": event["event_type"],
            "source": sender_id,
            "job_id": job_id,
            "source_session_id": source_session_id,
            "payload": {"message": event["message"], "extra": event["payload"]},
            "ts": event["ts"],
            "escalate_to": escalate_to,
            "level": event.get("level"),
        }
        return InboundMessage(
            channel="backend",
            sender_id=sender_id,
            chat_id=job_id,
            content=format_event_text(
                event["event_type"], sender_id, job_id, event["message"]
            ),
            metadata=envelope,
            session_key_override=resolve_consult_session(envelope) or f"backend:job-{job_id}",
        )

    async def _tail_loop(self) -> None:
        try:
            self._init_watermark()
            while self._running:
                try:
                    for event in self._poll_new_events():
                        await self._publish_event_ping(event)
                        await self._apply_consult_answer(event)
                        msg = self._tail_event_to_inbound(event)
                        if msg is not None:
                            await self.bus.publish_inbound(msg)
                            await self._publish_trigger_ack(msg)
                except Exception as e:
                    logger.warning("Backend tailer iteration failed: {}", e)
                await asyncio.sleep(self._poll_interval)
        except asyncio.CancelledError:
            raise

    # ------------------------------------------------------------------ pings

    def _event_ping(self, event: dict) -> tuple[str, str] | None:
        """Extract ``(title, html)`` from an event's ping payload, or None.

        ``jobctl`` writes the monitor's human-facing ping — same bold header,
        message and dashboard deep link it sends to Telegram — into the event
        payload as ``notify_html`` (spec §C). Keeping it on the event row means
        the dashboard gets the same content Telegram already gets, with no new
        transport and no dependency on what the agent decides to say.
        """
        payload = event.get("payload")
        if isinstance(payload, str):
            try:
                payload = json.loads(payload)
            except Exception:
                payload = {}
        if not isinstance(payload, dict):
            return None

        html = payload.get("notify_html")
        if not isinstance(html, str) or not html.strip():
            return None

        job_id = event.get("job_id")
        title = payload.get("notify_title") or f"Job {job_id}"
        return str(title), html

    async def _publish_event_ping(self, event: dict) -> None:
        """Relay one job event's ping to the dashboard as an in-app notification.

        Deliberately DASHBOARD-ONLY: ``jobctl`` already delivers this exact ping
        to Telegram directly via ``send_tg()``, so escalating it again here would
        double-ping Viswa (the flood job 116 removed). The dashboard is the
        surface that had none, so this fills exactly that gap.

        Fired independently of ``tail_event_types`` — that filter decides which
        events WAKE THE AGENT, and ``completed`` is not in the default set. A
        notification must not be gated on whether an LLM turn is worth running.
        """
        ping = self._event_ping(event)
        if ping is None:
            return
        title, html = ping

        payload = event.get("payload")
        if isinstance(payload, str):
            try:
                payload = json.loads(payload)
            except Exception:
                payload = {}
        targets = [
            t
            for t in resolve_escalate_targets(
                (payload or {}).get("escalate_to"), fallback_to_live=False
            )
            if t[0] == DASHBOARD_CHANNEL
        ] or [dashboard_target()]

        for channel, chat_id in targets:
            try:
                await self.bus.publish_outbound(
                    OutboundMessage(
                        channel=channel,
                        chat_id=chat_id,
                        content=html,
                        metadata=escalation_metadata(
                            channel, title=title, tab="jobs"
                        ),
                    )
                )
            except Exception as e:
                logger.warning("Job {} ping to {} failed: {}", event.get("job_id"), channel, e)

    # --------------------------------------------------------- consult answer

    async def _apply_consult_answer(self, event: dict) -> None:
        """Assemble the case's answer.md when a consult job is verified.

        This is the backend channel's role, not the agent's memory: a finished
        consult job must leave a written answer.md in the case directory so the
        Consult tab shows the answer. ``consult_answer.py`` is idempotent — it
        skips an answer.md that already reflects the job, so a contextualized
        answer written by the agent is never clobbered. Runs off-loop.
        """
        if event.get("event_type") not in ("verification", "closed"):
            return
        key = _consult_key_from_event(event)
        if not key:
            return
        job_id = event.get("job_id")
        db_path = (
            Path(self.config.jobs_db_path)
            if getattr(self.config, "jobs_db_path", None)
            else default_jobs_db_path()
        )
        workspace = db_path.resolve().parent.parent
        script = workspace / "scripts" / "consult_answer.py"
        if not script.is_file():
            logger.warning("consult_answer.py missing at {}", script)
            return
        args = [sys.executable, str(script), "--case", key]
        if job_id:
            args += ["--job", str(job_id)]
        try:
            proc = await asyncio.create_subprocess_exec(
                *args,
                cwd=str(workspace),
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            out, err = await proc.communicate()
        except Exception as e:  # noqa: BLE001 - never let the tailer die on this
            logger.warning("consult_answer run failed for {}: {}", key, e)
            return
        text = (out or b"").decode("utf-8", "replace").strip()
        if proc.returncode != 0:
            logger.warning(
                "consult_answer failed for {} (job {}): {}",
                key, job_id, (err or b"").decode("utf-8", "replace").strip()[:400],
            )
        else:
            logger.info("consult answer assembled for {} (job {}): {}", key, job_id, text[:200])

    # ------------------------------------------------------------------ send

    async def _publish_trigger_ack(self, msg: InboundMessage) -> None:
        """Canned 'engaged, investigating' ack, fired in CODE on every trigger.

        The instant a backend event wakes Sarathy (HTTP POST or tailer), send
        a canned notification to the escalation target so Viswa knows the event
        was seen and work has begun — WITHOUT waiting for (or depending on) the
        agent's first reply. (Viswa 2026-10-05: this must never rely on the
        LLM's judgment; encode it in the trigger path itself.)
        """
        targets = resolve_escalate_targets((msg.metadata or {}).get("escalate_to"))
        content = (
            f"🛠️ Backend event: {msg.content} — Sarathy engaged, "
            "investigating. Full report shortly."
        )
        for channel, chat_id in targets:
            await self.bus.publish_outbound(
                OutboundMessage(
                    channel=channel,
                    chat_id=chat_id,
                    content=content,
                    metadata=escalation_metadata(channel, title="Sarathy engaged"),
                )
            )

    async def send(self, msg: OutboundMessage) -> None:
        """Backend has no user-facing surface: log, and escalate if asked.

        Escalation is routed via the bus's outbound dispatch (the channel
        manager routes by channel) — never sent directly from here.

        Only FINAL responses escalate. Progress/thinking chatter stays in the
        session stream — escalating it is how ONE backend wake became ~12
        Telegram pings to Viswa (job 116, 2026-10-05).
        """
        logger.debug("Backend channel reply for {}: {}", msg.chat_id, msg.content[:200])
        if msg.metadata.get("_progress") or msg.metadata.get("_thinking"):
            return
        escalate_to = (msg.metadata or {}).get("escalate_to")
        if not escalate_to:
            return
        targets = resolve_escalate_targets(escalate_to, fallback_to_live=False)
        for channel, chat_id in targets:
            await self.bus.publish_outbound(
                OutboundMessage(
                    channel=channel,
                    chat_id=chat_id,
                    content=msg.content,
                    metadata=escalation_metadata(channel, title="Sarathy update"),
                )
            )
