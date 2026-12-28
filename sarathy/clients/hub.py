"""Connections from clients, and the work sent to them."""

from __future__ import annotations

import asyncio
import json
import secrets
import time
from collections import OrderedDict, deque
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

from aiohttp import WSMsgType, web
from loguru import logger

from sarathy.clients import protocol
from sarathy.clients.protocol import ProtocolError
from sarathy.clients.store import Client, ClientStore

LOGIN_TIMEOUT_S = 10
SILENCE_LIMIT_S = 90
MAX_LOGINS_AT_ONCE = 20
MAX_LOGINS_PER_MINUTE = 60
MAX_PENDING = 20
PENDING_KEPT_S = 10 * 60
MAX_WORK_KEPT = 200
LIVE_OUTPUT_KEPT = 16 * 1024
# A tool that asks waits up to 15 minutes for its owner. No answer after this long
# means none is coming.
CALL_LIMIT_S = 30 * 60
# A job may run long, but not on a machine that has been gone for a day.
JOB_LIMIT_S = 24 * 60 * 60

FINAL_STATES = {"completed", "failed", "canceled"}


class ClientError(Exception):
    """Something the caller can act on, in words meant for them."""


@dataclass
class Session:
    ws: web.WebSocketResponse
    node: str
    key: str
    boot_id: str
    active: bool = False
    tools: list[dict[str, Any]] = field(default_factory=list)
    health: dict[str, Any] = field(default_factory=dict)


@dataclass
class Pending:
    """A client nobody has decided about. Kept in memory only."""

    client: Client
    code: str
    key_changed: bool
    seen: float
    asked_at: float


@dataclass
class Work:
    """One tool call or job, from the moment it is sent."""

    id: str
    node: str
    tool: str
    workspace: str | None
    kind: str  # tool or job
    input: dict[str, Any]
    boot_id: str
    created_at: float
    origin: tuple[str, str] | None = None
    state: str = "submitted"
    code: str | None = None
    message: str = ""
    output: Any = None
    live_output: str = ""
    finished_at: float | None = None
    done: asyncio.Event = field(default_factory=asyncio.Event)
    waiting: int = 0

    @property
    def final(self) -> bool:
        return self.state in FINAL_STATES


class ClientHub:
    """The gateway's half of the client protocol."""

    def __init__(
        self,
        store: ClientStore,
        notify: Callable[[str, str], Awaitable[None]] | None = None,
        on_late_result: Callable[[Work], Awaitable[None]] | None = None,
        on_clients_changed: Callable[[], None] | None = None,
    ):
        self.store = store
        self.notify = notify
        self.on_late_result = on_late_result
        self.on_clients_changed = on_clients_changed
        self.pending: dict[str, Pending] = {}
        self.sessions: dict[str, Session] = {}
        self.work: OrderedDict[str, Work] = OrderedDict()
        self._logins = 0
        self._recent_logins: deque[float] = deque()
        self._last_pairing_notice = 0.0
        self._tasks: set[asyncio.Task] = set()

    # -------------------------------------------------------------- connection

    def mount(self, app: web.Application) -> None:
        app.router.add_get("/ws/sc", self.handle)
        app.on_shutdown.append(self._close_all)

    async def _close_all(self, _app: web.Application) -> None:
        for session in list(self.sessions.values()):
            await session.ws.close()

    async def handle(self, request: web.Request) -> web.StreamResponse:
        # Clients are programs. A browser always names the page it acts for, and no
        # page has any business here.
        if "Origin" in request.headers:
            return web.json_response({"error": "not for browsers"}, status=403)
        now = time.monotonic()
        while self._recent_logins and self._recent_logins[0] < now - 60:
            self._recent_logins.popleft()
        if self._logins >= MAX_LOGINS_AT_ONCE or len(self._recent_logins) >= MAX_LOGINS_PER_MINUTE:
            return web.json_response({"error": "too many logins, try later"}, status=429)
        self._recent_logins.append(now)

        ws = web.WebSocketResponse(heartbeat=30, max_msg_size=protocol.MAX_FRAME_FROM_NODE)
        await ws.prepare(request)
        session: Session | None = None
        try:
            self._logins += 1
            try:
                session, status = await asyncio.wait_for(self._login(ws), LOGIN_TIMEOUT_S)
            finally:
                self._logins -= 1
            await self._send(session, "auth.result", {"status": status})
            if status in ("accepted", "pending"):
                if session.active:
                    self._resume(session)
                await self._read(session)
        except (ProtocolError, asyncio.TimeoutError, ConnectionError) as e:
            logger.info("Client connection ended: {}", e or "timed out")
        finally:
            if session is not None and self.sessions.get(session.node) is session:
                del self.sessions[session.node]
                self._saw(session)
            await ws.close()
        return ws

    async def _receive(self, ws: web.WebSocketResponse, limit: int, timeout: float | None) -> dict:
        message = await ws.receive(timeout=timeout)
        if message.type != WSMsgType.TEXT:
            raise ProtocolError("connection closed")
        if len(message.data.encode("utf-8")) > limit:
            raise ProtocolError("message too large")
        return protocol.parse_frame(message.data)

    async def _login(self, ws: web.WebSocketResponse) -> tuple[Session, str]:
        frame = await self._receive(ws, protocol.MAX_LOGIN_FRAME, None)
        if frame["type"] != "auth.hello":
            raise ProtocolError(f"got {frame['type']} before login")
        node, hello = frame["node"], frame["payload"]
        nonce, gateway_key = protocol.new_nonce(), self.store.public_key

        def transcript(role: str) -> bytes:
            return protocol.login_transcript(
                role, node, hello["public_key"], gateway_key, hello["nonce"], nonce
            )

        await ws.send_str(
            protocol.build_frame(
                "auth.challenge",
                node,
                {
                    "public_key": gateway_key,
                    "nonce": nonce,
                    "signature": protocol.sign(self.store.key, transcript("gateway")),
                },
            )
        )
        proof = await self._receive(ws, protocol.MAX_LOGIN_FRAME, None)
        if proof["type"] != "auth.proof" or proof["node"] != node:
            raise ProtocolError("login out of order")
        if not protocol.verify(
            hello["public_key"], transcript("node"), proof["payload"]["signature"]
        ):
            raise ProtocolError(f"{node} did not prove its key")

        # Nothing is recorded or replaced before this point. Otherwise anyone could
        # knock a client out just by using its name.
        status = self._recognise(node, hello)
        old = self.sessions.get(node)
        session = Session(
            ws, node, hello["public_key"], hello["boot_id"], active=status == "accepted"
        )
        self.sessions[node] = session
        if old is not None:
            # In the background: waiting here could time out this login half done.
            self._background(old.ws.close())
        return session, status

    def _recognise(self, node: str, hello: dict[str, Any]) -> str:
        """Decide the status of a client whose signature has been checked."""
        key, now = hello["public_key"], time.time()
        known = self.store.clients.get(node)
        if known is not None and (
            known.key == key
            or protocol.verify_rotation(hello.get("rotated_from"), node, known.key, key)
        ):
            known.key, known.last_seen = key, now
            _describe(known, hello)
            self.store.save()
            return known.status
        if known is not None and key in known.refused_keys:
            return "rejected"
        live = self.sessions.get(node)
        if live is not None and live.key != key:
            raise ProtocolError(f"{node} is connected with another key")

        request = self.pending.get(node)
        if request is None or request.client.key != key:
            self._drop_old_requests()
            if node not in self.pending and len(self.pending) >= MAX_PENDING:
                raise ProtocolError("too many clients are waiting for a decision")
            request = Pending(
                client=Client(id=node, key=key, status="pending"),
                code=protocol.pair_code(node, key, self.store.public_key),
                key_changed=known is not None,
                seen=now,
                asked_at=now,
            )
            self.pending[node] = request
            _describe(request.client, hello)
            if now - self._last_pairing_notice > 60:
                self._last_pairing_notice = now
                name = request.client.name or node
                self._tell("A client wants to connect", f"{name} is waiting for your decision.")
        request.seen = now
        return "pending"

    def _drop_old_requests(self) -> None:
        limit = time.time() - PENDING_KEPT_S
        for node, request in list(self.pending.items()):
            if node not in self.sessions and request.seen < limit:
                del self.pending[node]

    async def _read(self, session: Session) -> None:
        while True:
            # A pending client has nothing to say. Pings notice when it goes away.
            frame = await self._receive(
                session.ws,
                protocol.MAX_FRAME_FROM_NODE,
                SILENCE_LIMIT_S if session.active else None,
            )
            if not session.active:
                raise ProtocolError(f"{session.node} spoke before it was accepted")
            if frame["node"] != session.node:
                raise ProtocolError(f"{session.node} used another client's name")
            self._handle(session, frame["type"], frame["payload"])

    def _handle(self, session: Session, kind: str, p: dict[str, Any]) -> None:
        if kind == "capability.update":
            session.tools = p["capabilities"]
        elif kind == "heartbeat":
            session.health = p
        elif kind == "tool.result":
            work = self._own_work(session, p["call_id"], "tool")
            if work is None:
                return
            if p.get("code") == "needs_approval":
                self._update(work, "input-required")
            elif p["ok"]:
                self._update(work, "completed", output=p.get("data"))
            else:
                self._update(work, "failed", code=p.get("code"), message=p.get("error", ""))
        elif kind == "job.status":
            work = self._own_work(session, p["job_id"], "job")
            if work is not None:
                self._update(
                    work, p["state"], p.get("code"), p.get("message", ""), p.get("output")
                )
        elif kind == "job.events":
            work = self._own_work(session, p["job_id"], "job")
            if work is not None:
                work.live_output = (work.live_output + p["data"])[-LIVE_OUTPUT_KEPT:]
        elif kind == "approval.request":
            place = f" in {p['workspace']}" if p.get("workspace") else ""
            name = self._name(session.node)
            self._tell(f"Waiting for you on {name}", f"Approve {p['capability']}{place} there.")
        elif kind != "approval.update":
            raise ProtocolError(f"{session.node} sent {kind} after login")

    async def _send(self, session: Session, kind: str, payload: dict[str, Any]) -> None:
        text = protocol.build_frame(kind, session.node, payload)
        if len(text.encode("utf-8")) > protocol.MAX_FRAME_TO_NODE:
            raise ClientError("That input is too large to send to a client.")
        await session.ws.send_str(text)

    def _saw(self, session: Session) -> None:
        client = self.store.clients.get(session.node)
        if client is not None and client.key == session.key:
            client.last_seen = time.time()
            self.store.save()

    def _name(self, node: str) -> str:
        client = self.store.clients.get(node)
        return client.name if client and client.name else node

    def _tell(self, title: str, body: str) -> None:
        if self.notify is not None:
            self._background(self.notify(title, body))

    def _background(self, job: Awaitable[None]) -> None:
        async def run() -> None:
            try:
                await job
            except Exception as e:
                logger.warning("Client notice failed: {}", e)

        task = asyncio.ensure_future(run())
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    # --------------------------------------------------------------- decisions
    # Called only by the dashboard's signed-in routes, never by an agent tool.

    async def accept(self, node: str, code: str) -> None:
        """Accept the client whose code the person saw, and no other."""
        request, known = self.pending.get(node), self.store.clients.get(node)
        if request is not None and request.code == code:
            client = request.client
            client.added_at = time.time()
            client.last_seen = request.seen
            if known is not None:
                client.refused_keys = known.refused_keys
        elif known is not None and self.code(known) == code:
            client = known
        else:
            raise ClientError("The code has changed. Compare it again before accepting.")
        client.status = "accepted"
        self.store.clients[node] = client
        self.store.save()
        if request is not None and request.client is client:
            del self.pending[node]
        await self._announce(node, client.key, "accepted")

    async def reject(self, node: str, code: str) -> None:
        request = self.pending.get(node)
        if request is None or request.code != code:
            raise ClientError("That request is no longer waiting.")
        del self.pending[node]
        known = self.store.clients.get(node)
        if known is not None:
            known.refused_keys = [*known.refused_keys, request.client.key][-10:]
        else:
            request.client.status = "rejected"
            request.client.added_at = time.time()
            self.store.clients[node] = request.client
        self.store.save()
        await self._announce(node, request.client.key, "rejected")

    async def revoke(self, node: str) -> None:
        client = self.store.clients.get(node)
        if client is None or client.status != "accepted":
            raise ClientError("That client is not accepted.")
        client.status = "revoked"
        self.store.save()
        for work in self.work.values():
            if work.node == node and not work.final:
                self._update(work, "failed", "disabled", "This client was removed.")
        await self._announce(node, client.key, "revoked")

    def forget(self, node: str) -> None:
        client = self.store.clients.get(node)
        if client is None or client.status == "accepted":
            raise ClientError("Remove the client's access before forgetting it.")
        del self.store.clients[node]
        self.store.save()

    async def _announce(self, node: str, key: str, status: str) -> None:
        if self.on_clients_changed is not None:
            self.on_clients_changed()
        session = self.sessions.get(node)
        if session is None or session.key != key:
            return
        session.active = status == "accepted"
        try:
            await self._send(session, "auth.result", {"status": status})
        except ConnectionError:
            pass
        if status != "accepted":
            await session.ws.close()

    def code(self, client: Client) -> str:
        return protocol.pair_code(client.id, client.key, self.store.public_key)

    # -------------------------------------------------------------------- work

    def online(self, node: str) -> bool:
        session = self.sessions.get(node)
        return session is not None and session.active

    def accepted(self) -> list[Client]:
        return [c for c in self.store.clients.values() if c.status == "accepted"]

    def tools(self, node: str) -> list[dict[str, Any]]:
        session = self.sessions.get(node)
        return session.tools if session is not None and session.active else []

    async def start(
        self,
        node: str,
        tool: str,
        workspace: str | None,
        input: dict[str, Any],
        origin: tuple[str, str] | None = None,
    ) -> Work:
        """Send one request. Never queued: old requests must not run by surprise."""
        client = self.store.clients.get(node)
        if client is None or client.status != "accepted":
            names = ", ".join(c.id for c in self.accepted()) or "none"
            raise ClientError(f"There is no client '{node}'. Accepted clients: {names}.")
        session = self.sessions.get(node)
        if session is None or not session.active:
            raise ClientError(f"{node} is offline. The request was not sent.")
        offer = next((t for t in session.tools if t["name"] == tool), None)
        if offer is None:
            names = ", ".join(t["name"] for t in session.tools) or "none"
            raise ClientError(
                f"{node} does not offer '{tool}'. Its owner has turned on: {names}."
            )
        places = offer.get("workspaces")
        if places and workspace not in places:
            raise ClientError(f"{tool} needs a workspace. Choose one of: {', '.join(places)}.")
        if not places and workspace:
            raise ClientError(f"{tool} does not take a workspace.")
        if problem := protocol.input_error(offer["input"], input):
            raise ClientError(f"Wrong input for {tool}: {problem}")

        work = Work(
            id=("j-" if offer["kind"] == "job" else "c-") + secrets.token_hex(6),
            node=node,
            tool=tool,
            workspace=workspace,
            kind=offer["kind"],
            input=input,
            boot_id=session.boot_id,
            created_at=time.time(),
            origin=origin,
        )
        self._trim_work()
        self.work[work.id] = work
        try:
            await self._submit(session, work)
        except ClientError:
            del self.work[work.id]
            raise
        except ConnectionError as e:
            del self.work[work.id]
            raise ClientError(f"{node} went offline. The request may not have arrived.") from e
        return work

    async def _submit(self, session: Session, work: Work) -> None:
        payload: dict[str, Any] = {"capability": work.tool, "arguments": work.input}
        if work.workspace:
            payload["workspace"] = work.workspace
        if work.kind == "job":
            await self._send(session, "job.submit", {"job_id": work.id, **payload})
        else:
            await self._send(session, "tool.call", {"call_id": work.id, **payload})

    async def wait(self, work: Work, seconds: float) -> None:
        """Wait for the end, or until the owner has to act, whichever is first."""
        work.waiting += 1
        try:
            deadline = time.monotonic() + seconds
            while not work.final and work.state != "input-required":
                left = deadline - time.monotonic()
                if left <= 0:
                    return
                work.done.clear()
                try:
                    await asyncio.wait_for(work.done.wait(), left)
                except asyncio.TimeoutError:
                    return
        finally:
            work.waiting -= 1

    async def cancel(self, work: Work) -> None:
        if work.final:
            return
        if work.kind != "job":
            raise ClientError(f"{work.tool} cannot be stopped once sent. Only jobs can.")
        session = self.sessions.get(work.node)
        if session is None or not session.active:
            raise ClientError(f"{work.node} is offline, so the job could not be stopped.")
        await self._send(session, "job.cancel", {"job_id": work.id})

    def _own_work(self, session: Session, work_id: str, kind: str) -> Work | None:
        work = self.work.get(work_id)
        if work is None or work.node != session.node or work.kind != kind or work.final:
            return None
        return work

    def _update(
        self,
        work: Work,
        state: str,
        code: str | None = None,
        message: str = "",
        output: Any = None,
    ) -> None:
        work.state, work.code, work.message, work.output = state, code, message, output
        work.done.set()
        if not work.final:
            return
        work.finished_at = time.time()
        # Someone still waiting gets the result directly. Otherwise the conversation
        # that asked has moved on and has to be told.
        if work.waiting == 0 and self.on_late_result is not None:
            self._background(self.on_late_result(work))

    def _resume(self, session: Session) -> None:
        """Find out where unfinished work stands after a client returns."""
        for work in list(self.work.values()):
            if work.node != session.node or work.final:
                continue
            if work.boot_id != session.boot_id:
                self._update(work, "failed", "internal", "The client restarted before it finished.")
            elif work.kind == "job":
                # Safe: a client never runs the same job id twice.
                self._background(self._submit(session, work))

    def expire(self) -> None:
        """Give up on work whose answer is not coming."""
        now = time.time()
        for work in list(self.work.values()):
            limit = CALL_LIMIT_S if work.kind == "tool" else JOB_LIMIT_S
            if work.final or now - work.created_at < limit:
                continue
            if work.kind == "tool" or not self.online(work.node):
                self._update(work, "failed", "internal", "The client never answered.")

    def _trim_work(self) -> None:
        self.expire()
        for work_id in [w.id for w in self.work.values() if w.final]:
            if len(self.work) < MAX_WORK_KEPT:
                return
            del self.work[work_id]
        if len(self.work) >= MAX_WORK_KEPT:
            raise ClientError("Too much work is already running on clients. Try later.")

    # ------------------------------------------------------------------- views

    def overview(self) -> dict[str, Any]:
        """Everything the dashboard's Clients screen shows."""
        self._drop_old_requests()
        self.expire()
        return {
            "pending": [
                {
                    **_card(r.client),
                    "code": r.code,
                    "keyChanged": r.key_changed,
                    "askedAt": r.asked_at,
                    "connected": n in self.sessions,
                }
                for n, r in self.pending.items()
            ],
            "clients": [
                {
                    **_card(c),
                    "status": c.status,
                    "code": self.code(c),
                    "online": self.online(c.id),
                    "addedAt": c.added_at,
                    "lastSeen": time.time() if self.online(c.id) else c.last_seen,
                    "tools": [
                        {
                            "name": t["name"],
                            "title": t.get("title", ""),
                            "asks": t["risk"] == "ask",
                            "workspaces": t.get("workspaces", []),
                        }
                        for t in self.tools(c.id)
                    ],
                }
                for c in self.store.clients.values()
            ],
            "work": [
                {
                    "id": w.id,
                    "node": w.node,
                    "tool": w.tool,
                    "workspace": w.workspace,
                    "state": w.state,
                    "code": w.code or None,
                    "startedAt": w.created_at,
                    "finishedAt": w.finished_at,
                }
                for w in list(reversed(self.work.values()))[:20]
            ],
        }


def _describe(client: Client, hello: dict[str, Any]) -> None:
    client.name = hello.get("name", "")
    client.platform = hello.get("platform", "")[:64]
    client.arch = hello.get("arch", "")[:64]
    client.version = hello["version"][:64]


def _card(client: Client) -> dict[str, Any]:
    return {
        "id": client.id,
        "name": client.name or client.id,
        "platform": client.platform,
        "arch": client.arch,
        "version": client.version,
    }


def describe_result(work: Work, limit: int = 20_000) -> str:
    """Render finished work for the model, bounded and clearly marked as data."""
    body = work.output
    if body is None:
        body = work.live_output
    text = body if isinstance(body, str) else json.dumps(body, ensure_ascii=False, indent=1)
    if len(text) > limit:
        half = limit // 2
        text = f"{text[:half]}\n[... {len(text) - limit} characters left out ...]\n{text[-half:]}"
    return text
