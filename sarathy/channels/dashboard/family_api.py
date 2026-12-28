"""The dashboard's side of family: what a person's device may call, and the owner's
routes to manage people and read what they asked.

``ACCESS`` is the whole permission model. A route that is not in it is refused for a
person's device, so a route added to the dashboard later is closed to them until
somebody lists it here.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any

import aiohttp.web as web

from sarathy.family import TABS, PeopleError

if TYPE_CHECKING:
    from pathlib import Path

    from sarathy.channels.dashboard.server import DashboardChannel

_ANY = frozenset(TABS)
_ASK = frozenset({"ask"})
_CHAT = frozenset({"chat"})
_READ_CHATS = frozenset({"chat", "sessions"})
_SESSIONS = frozenset({"sessions"})
_FILES = frozenset({"files"})
_JOBS = frozenset({"jobs"})
_VOICE = frozenset({"voice"})

# (method, route) -> the tabs that open it. Having one of them is enough.
ACCESS: dict[tuple[str, str], frozenset[str]] = {
    ("GET", "/ws"): _ANY,
    ("POST", "/api/ask"): _ASK,
    ("POST", "/api/ask/stop"): _ASK,
    ("POST", "/api/ask/images"): _ASK,
    ("POST", "/api/ask/videos"): _ASK,
    ("GET", "/api/ask/threads"): _ASK,
    ("POST", "/api/ask/threads"): _ASK,
    ("GET", "/api/ask/threads/{thread_id}"): _ASK,
    ("PATCH", "/api/ask/threads/{thread_id}"): _ASK,
    ("DELETE", "/api/ask/threads/{thread_id}"): _ASK,
    ("GET", "/api/ask/groups"): _ASK,
    ("POST", "/api/ask/groups"): _ASK,
    ("GET", "/api/ask/groups/{group_id}"): _ASK,
    ("PATCH", "/api/ask/groups/{group_id}"): _ASK,
    ("DELETE", "/api/ask/groups/{group_id}"): _ASK,
    ("POST", "/api/chat"): _CHAT,
    ("POST", "/api/chat/stop"): _CHAT,
    ("GET", "/api/turn"): _CHAT,
    ("GET", "/api/commands"): _CHAT,
    ("GET", "/api/session/footer"): _CHAT,
    ("POST", "/api/session/new"): _CHAT,
    ("POST", "/api/media"): _CHAT,
    ("GET", "/api/media"): _READ_CHATS,
    ("GET", "/api/session"): _READ_CHATS,
    ("GET", "/api/sessions"): _READ_CHATS,
    ("GET", "/api/sessions/archive"): _SESSIONS,
    ("GET", "/api/session/archive"): _SESSIONS,
    ("GET", "/api/workspace/tree"): _FILES,
    ("GET", "/api/workspace/file"): _FILES,
    ("PUT", "/api/workspace/file"): _FILES,
    ("GET", "/api/jobs"): _JOBS,
    ("GET", "/api/jobs/{id}"): _JOBS,
    ("GET", "/ws/voice"): _VOICE,
    ("GET", "/api/voice/model/{name}"): _VOICE,
}
# Open whatever the tabs are, and while paused: who am I, and sign out.
ALWAYS = {("GET", "/api/auth/me"), ("POST", "/api/auth/logout")}

# The agent reads `[image: <path>]` in a message as a file of the gateway's machine.
_MARKER_RE = re.compile(r"\[\s*(image|video|audio|file)\s*:", re.IGNORECASE)


def refusal(person: dict[str, Any], request: web.Request) -> str | None:
    """Why this person may not make this request, or None when they may."""
    resource = request.match_info.route.resource
    method = "GET" if request.method == "HEAD" else request.method
    route = (method, resource.canonical if resource else "")
    if route in ALWAYS:
        return None
    if person["paused"]:
        return "Your access is paused."
    if ACCESS.get(route, frozenset()).isdisjoint(person["tabs"]):
        return "You don't have access to this."
    return None


def plain(text: str) -> str:
    """Text a person typed, unable to name a file of the gateway's machine."""
    return _MARKER_RE.sub(r"(\1:", text)


def media_inside(paths: list[Any], root: Path) -> bool:
    from pathlib import Path

    folder = root.resolve()
    return all(isinstance(p, str) and folder in Path(p).resolve().parents for p in paths)


class FamilyApi:
    """``/api/family`` — the owner's routes. No person's device gets here."""

    def __init__(self, channel: DashboardChannel):
        self.channel = channel

    @property
    def people(self):
        return self.channel.family.people

    def mount(self, app: web.Application) -> None:
        ch, r = self.channel, app.router
        r.add_get("/api/family", self.list)
        r.add_post("/api/family", self.add)
        r.add_patch("/api/family/{pid}", self.update)
        r.add_delete("/api/family/{pid}", self.remove)
        r.add_post("/api/family/{pid}/invite", self.invite)
        r.add_delete("/api/family/{pid}/devices/{device}", self.remove_device)
        # Reading what a person did uses the same handlers they use themselves;
        # `{pid}` is what tells those whose things to show.
        for path, handler in (
            ("ask/threads", ch._api_ask_threads),
            ("ask/threads/{thread_id}", ch._api_ask_thread_detail),
            ("sessions", ch._api_sessions),
            ("session", ch._api_session_messages),
            ("sessions/archive", ch._api_sessions_archive),
            ("session/archive", ch._api_session_archive),
            ("workspace/tree", ch._api_workspace_tree),
            ("workspace/file", ch._api_workspace_get),
        ):
            r.add_get(f"/api/family/{{pid}}/{path}", self._known(handler))

    def _known(self, handler):
        async def checked(request: web.Request) -> web.StreamResponse:
            if self.people.get(request.match_info["pid"]) is None:
                return self._error("No such person.", 404)
            return await handler(request)

        return checked

    @staticmethod
    def _error(message: str, status: int = 400) -> web.Response:
        return web.json_response({"error": message}, status=status)

    def _view(self, person: dict[str, Any], devices: list[dict]) -> dict[str, Any]:
        pid = person["id"]
        path = self.people.workspace(pid) / "ask" / "threads.db"
        # Looking at the list must not create a database for somebody who never asked.
        threads = (
            self.channel._ask_store_for(pid).list_threads(with_hidden=True)
            if path.exists()
            else []
        )
        mine = [d for d in devices if d.get("person") == pid]
        return {
            **person,
            "usedToday": self.people.used_today(pid),
            "questions": sum(t["turnCount"] for t in threads),
            "lastAsked": max((t["updatedAt"] for t in threads), default=None),
            "devices": [
                {"id": d["id"], "name": d["name"], "lastSeen": d["last_seen"]} for d in mine
            ],
        }

    async def list(self, request: web.Request) -> web.Response:
        devices = self.channel._registry.list_devices()
        return web.json_response(
            {"people": [self._view(p, devices) for p in self.people.list()], "tabs": list(TABS)}
        )

    async def _change(self, request: web.Request, change) -> web.Response:
        try:
            data = await request.json()
        except ValueError:
            data = None
        if not isinstance(data, dict):
            return self._error("invalid body")
        try:
            person = change(data)
        except PeopleError as err:
            return self._error(str(err))
        return web.json_response(
            {"person": self._view(person, self.channel._registry.list_devices())}
        )

    async def add(self, request: web.Request) -> web.Response:
        return await self._change(request, self.people.add)

    async def update(self, request: web.Request) -> web.Response:
        pid = request.match_info["pid"]
        response = await self._change(request, lambda data: self.people.update(pid, data))
        if response.status == 200:
            await self.channel._family_changed(pid)
        return response

    async def remove(self, request: web.Request) -> web.Response:
        pid = request.match_info["pid"]
        try:
            self.people.remove(pid)
        except PeopleError as err:
            return self._error(str(err), 404)
        self.channel._registry.remove_person(pid)
        await self.channel._family_changed(pid)
        return web.json_response({"ok": True, "folder": str(self.people.workspace(pid))})

    async def invite(self, request: web.Request) -> web.Response:
        try:
            code, expires = self.people.invite(request.match_info["pid"])
        except PeopleError as err:
            return self._error(str(err), 404)
        return web.json_response({"code": code, "expiresAt": expires})

    async def remove_device(self, request: web.Request) -> web.Response:
        pid, device = request.match_info["pid"], request.match_info["device"]
        if self.channel._registry.person_of(device) != pid:
            return self._error("No such device.", 404)
        self.channel._registry.remove_device(device)
        await self.channel._family_changed(pid)
        return web.json_response({"ok": True})
