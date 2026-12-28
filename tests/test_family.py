"""Family members: each has their own things, and only the tabs they were given.

What breaks if these fail: somebody reads another person's questions, reaches the
owner's Sarathy (which has root on the machine), or keeps access that was taken away.
"""

from __future__ import annotations

import asyncio
import json

import pytest
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from sarathy.agent.loop import AgentLoop
from sarathy.bus.events import InboundMessage
from sarathy.bus.queue import MessageBus
from sarathy.channels.dashboard import server as server_module
from sarathy.channels.dashboard.family_api import ACCESS, ALWAYS
from sarathy.channels.dashboard.server import DashboardChannel
from sarathy.config.loader import save_config
from sarathy.config.schema import Config
from sarathy.family import TABS, Family, People, PeopleError, chat_key, own_key, person_of
from sarathy.family.loop import PublicWebFetchTool
from sarathy.providers.base import LLMProvider, LLMResponse, ToolCallRequest
from sarathy.session.manager import SessionManager


class Model(LLMProvider):
    """Answers with what it was asked to do; keeps every request it saw."""

    def __init__(self):
        super().__init__()
        self.seen: list[dict] = []
        self.script: list[LLMResponse] = []

    async def chat(self, messages, tools=None, **kwargs):
        self.seen.append(
            {
                "messages": json.loads(json.dumps(messages)),
                "tools": {t["function"]["name"] for t in tools or []},
            }
        )
        return self.script.pop(0) if self.script else LLMResponse(content="Answer.")

    def get_default_model(self) -> str:
        return "model"


class House:
    """A gateway with the owner's agent, the dashboard and an Ask engine."""

    def __init__(self, tmp_path):
        self.tmp = tmp_path
        self.engine_seen: list[dict] = []
        self.engine_header = {"X-Ask-Profile": "request"}

    async def open(self):
        engine = web.Application()
        engine.router.add_post("/api/search", self._search)
        self.engine = TestServer(engine)
        await self.engine.start_server()

        cfg = Config()
        cfg.channels.dashboard.enabled = True
        cfg.channels.dashboard.pairing_keys = ["owner-key"]
        workspace = self.tmp / "workspace"
        cfg.agents.defaults.workspace = str(workspace)
        cfg.ask.backend_url = str(self.engine.make_url("")).rstrip("/")
        path = self.tmp / "config.json"
        save_config(cfg, path)
        (workspace / "memory").mkdir(parents=True)
        (workspace / "memory" / "USER.md").write_text("OWNER SECRET")
        (workspace / "secret.txt").write_text("OWNER FILE")

        self.bus, self.model = MessageBus(), Model()
        sessions = SessionManager(cfg, workspace=workspace)
        chat = sessions.get_or_create("dashboard:console")
        chat.add_message("user", "OWNER CHAT")
        sessions.save(chat)
        self.agent = AgentLoop(
            bus=self.bus,
            provider=self.model,
            workspace=workspace,
            session_manager=sessions,
            channels_config=cfg.channels,
        )
        Family(self.tmp / "family", cfg).attach(self.agent)
        self.channel = DashboardChannel(
            cfg.channels.dashboard,
            self.bus,
            session_manager=sessions,
            config_path=path,
            devices_path=self.tmp / "devices.json",
            agent=self.agent,
        )
        self.client = TestClient(TestServer(self.channel._build_app()))
        await self.client.start_server()
        self.owner = await self.pair(key="owner-key")
        self.running = asyncio.create_task(self.agent.run())
        self.pump = asyncio.create_task(self._pump())
        return self

    async def close(self):
        self.agent.stop()
        for task in (self.running, self.pump):
            task.cancel()
        await self.client.close()
        await self.engine.close()

    async def _pump(self):
        while True:
            await self.channel.send(await self.bus.consume_outbound())

    async def _search(self, request):
        self.engine_seen.append(await request.json())
        lines = [
            {"type": "response", "data": "Paris."},
            {"type": "done"},
        ]
        return web.Response(
            text="".join(json.dumps(line) + "\n" for line in lines), headers=self.engine_header
        )

    async def pair(self, **body):
        res = await self.client.post("/api/auth/pair", json={"deviceName": "x", **body})
        assert res.status == 200, await res.text()
        return {"Authorization": f"Bearer {(await res.json())['token']}"}

    async def call(self, method, path, who, **kw):
        res = await self.client.request(method, path, headers=who, **kw)
        text = await res.text()
        try:
            return res.status, json.loads(text)
        except ValueError:
            return res.status, text

    async def person(self, name, tabs=("ask",), **fields):
        status, body = await self.call(
            "POST", "/api/family", self.owner, json={"name": name, "tabs": list(tabs), **fields}
        )
        assert status == 200, body
        pid = body["person"]["id"]
        _, invite = await self.call("POST", f"/api/family/{pid}/invite", self.owner)
        return pid, await self.pair(invite=invite["code"])

    async def until(self, check):
        for _ in range(200):
            if value := check():
                return value
            await asyncio.sleep(0.01)
        raise AssertionError("timed out")


@pytest.fixture
async def house(tmp_path, monkeypatch):
    monkeypatch.setattr(server_module, "_MEDIA_DIR", tmp_path / "media")
    h = await House(tmp_path).open()
    yield h
    await h.close()


# ---------------------------------------------------------------- people


def test_a_chat_id_names_its_person_and_nothing_a_browser_sends_changes_that():
    assert chat_key("priya", "dashboard:console") == "dashboard:family:priya:console"
    assert own_key("priya", "dashboard:family:priya:console") == "dashboard:console"
    # Asking for somebody else's key ends up inside one's own part.
    forged = chat_key("priya", "dashboard:family:arjun:console")
    assert person_of(forged.partition(":")[2]) == "priya"
    assert person_of("console") is None


def test_an_invite_works_once_and_a_newer_one_replaces_it(tmp_path, monkeypatch):
    people = People(tmp_path)
    pid = people.add({"name": "Priya"})["id"]
    old, _ = people.invite(pid)
    new, _ = people.invite(pid)
    assert people.redeem(old) is None
    assert people.redeem(new) == pid
    assert people.redeem(new) is None
    late, expires = people.invite(pid)
    monkeypatch.setattr("sarathy.family.people.time.time", lambda: expires + 1)
    assert people.redeem(late) is None


def test_a_name_never_reuses_somebody_elses_folder(tmp_path):
    people = People(tmp_path)
    first = people.add({"name": "../Priya"})["id"]
    (people.workspace(first) / "x").write_text("hers")
    people.remove(first)
    second = people.add({"name": "../Priya"})["id"]
    assert first == "priya" and second == "priya-2"
    assert people.workspace(second).parent == tmp_path


def test_a_broken_people_file_lets_nobody_in_and_is_not_overwritten(tmp_path):
    people = People(tmp_path)
    pid = people.add({"name": "Priya"})["id"]
    people.path.write_text("{ broken")
    assert people.get(pid) is None
    with pytest.raises(PeopleError):
        people.add({"name": "Arjun"})
    assert people.path.read_text() == "{ broken"


def test_a_tab_that_is_not_ready_cannot_be_given(tmp_path):
    people = People(tmp_path)
    for tab in ("consult", "settings", "family"):
        with pytest.raises(PeopleError):
            people.add({"name": "P", "tabs": [tab]})


# ---------------------------------------------------------------- access


async def test_every_route_not_listed_is_closed_to_a_person_with_every_tab(house):
    _, priya = await house.person("Priya", tabs=list(TABS))
    checked = 0
    for route in house.channel._build_app().router.routes():
        path = route.resource.canonical if route.resource else ""
        if not path.startswith("/api/") or route.method in ("HEAD", "*"):
            continue
        if (route.method, path) in ACCESS or (route.method, path) in ALWAYS:
            continue
        if path in ("/api/auth/pair", "/api/media/proxy"):  # public, as before
            continue
        filled = path.replace("{action}", "accept")
        for part in ("pid", "id", "name", "device", "thread_id"):
            filled = filled.replace(f"{{{part}}}", "1")
        status, _ = await house.call(route.method, filled, priya, json={})
        assert status == 403, f"{route.method} {path} answered {status}"
        checked += 1
    assert checked > 30


async def test_only_the_tabs_a_person_was_given_open(house):
    pid, priya = await house.person("Priya", tabs=["ask"])
    assert (await house.call("GET", "/api/ask/threads", priya))[0] == 200
    closed = ["/api/sessions", "/api/workspace/tree", "/api/jobs", "/api/config", "/api/family"]
    for path in closed:
        assert (await house.call("GET", path, priya))[0] == 403, path
    assert (await house.call("POST", "/api/chat", priya, json={"content": "hi"}))[0] == 403

    # A change counts on the very next request, with nothing to pair again.
    await house.call("PATCH", f"/api/family/{pid}", house.owner, json={"tabs": ["files"]})
    assert (await house.call("GET", "/api/ask/threads", priya))[0] == 403
    assert (await house.call("GET", "/api/workspace/tree", priya))[0] == 200


async def test_pausing_and_removing_end_access(house):
    pid, priya = await house.person("Priya")
    await house.call("PATCH", f"/api/family/{pid}", house.owner, json={"paused": True})
    assert (await house.call("GET", "/api/ask/threads", priya))[0] == 403
    status, me = await house.call("GET", "/api/auth/me", priya)
    assert status == 200 and me["person"]["paused"] is True
    assert (await house.call("DELETE", f"/api/family/{pid}", house.owner))[0] == 200
    assert (await house.call("GET", "/api/auth/me", priya))[0] == 401
    # Their folder is kept: removing a person does not destroy what they wrote.
    assert (house.tmp / "family" / pid).is_dir()


async def test_the_owner_keeps_full_access(house):
    status, me = await house.call("GET", "/api/auth/me", house.owner)
    assert status == 200 and me["person"] is None
    assert (await house.call("GET", "/api/config", house.owner))[0] == 200


# ------------------------------------------------------------------- ask


async def ask(house, who, query, thread="t1"):
    return await house.call(
        "POST", "/api/ask", who, json={"query": query, "thread_id": thread, "turn_id": f"{thread}-1"}
    )


async def test_each_person_sees_their_own_questions_and_the_owner_sees_all(house):
    priya_id, priya = await house.person("Priya")
    _, arjun = await house.person("Arjun")
    assert (await ask(house, priya, "Capital of France?"))[0] == 200

    _, mine = await house.call("GET", "/api/ask/threads", priya)
    assert [t["title"] for t in mine["threads"]] == ["Capital of France?"]
    for other in (arjun, house.owner):
        assert (await house.call("GET", "/api/ask/threads", other))[1]["threads"] == []
        assert (await house.call("GET", "/api/ask/threads/t1", other))[0] == 404

    _, seen = await house.call("GET", f"/api/family/{priya_id}/ask/threads/t1", house.owner)
    assert seen["turns"][0]["query"] == "Capital of France?"
    assert seen["turns"][0]["answer"] == "Paris."
    _, family = await house.call("GET", "/api/family", house.owner)
    assert next(p for p in family["people"] if p["id"] == priya_id)["questions"] == 1


async def test_a_deleted_question_leaves_their_list_and_stays_in_the_owners(house):
    pid, priya = await house.person("Priya")
    await ask(house, priya, "A surprise for dad?")
    assert (await house.call("DELETE", "/api/ask/threads/t1", priya))[0] == 200
    assert (await house.call("GET", "/api/ask/threads", priya))[1]["threads"] == []
    assert (await house.call("GET", "/api/ask/threads/t1", priya))[0] == 404
    _, seen = await house.call("GET", f"/api/family/{pid}/ask/threads", house.owner)
    assert [(t["title"], t["deleted"]) for t in seen["threads"]] == [("A surprise for dad?", True)]


async def test_ask_uses_the_persons_profile_and_not_the_owners(house):
    _, priya = await house.person("Priya", city="Chennai", note="age 10")
    await ask(house, priya, "Weather?")
    sent = house.engine_seen[-1]
    assert sent["userProfile"] == {"name": "Priya", "location": "Chennai", "aboutMe": "age 10"}
    assert sent["enableMemories"] is False and sent["profileSource"] == "request"
    # The owner's own questions go out as they always did.
    await ask(house, house.owner, "Weather?")
    assert "userProfile" not in house.engine_seen[-1]
    assert house.engine_seen[-1]["enableMemories"] is True


async def test_an_engine_that_cannot_leave_the_owners_profile_out_is_not_relayed(house):
    house.engine_header = {}
    _, priya = await house.person("Priya")
    status, body = await ask(house, priya, "Where do I live?")
    assert status == 503 and "Paris" not in json.dumps(body)
    assert (await ask(house, house.owner, "Where do I live?"))[0] == 200


async def test_the_daily_limit_holds_across_ask_and_chat(house):
    _, priya = await house.person("Priya", tabs=["ask", "chat"], dailyLimit=2)
    assert (await ask(house, priya, "one"))[0] == 200
    assert (await house.call("POST", "/api/chat", priya, json={"content": "two"}))[0] == 200
    assert (await ask(house, priya, "three"))[0] == 429
    assert (await house.call("POST", "/api/chat", priya, json={"content": "three"}))[0] == 429


# ------------------------------------------------------------------ chat


async def test_a_persons_chat_has_their_memory_and_none_of_the_owners(house):
    pid, priya = await house.person("Priya", tabs=["chat", "sessions"], city="Chennai")
    memory = house.tmp / "family" / pid / "memory"
    memory.mkdir(parents=True)
    (memory / "USER.md").write_text("Likes chess")
    await house.call("POST", "/api/chat", priya, json={"content": "hello"})
    await house.until(lambda: house.model.seen)
    prompt = json.dumps(house.model.seen[0]["messages"])
    assert "Likes chess" in prompt and "Chennai" in prompt
    assert "OWNER SECRET" not in prompt and "OWNER CHAT" not in prompt
    assert house.model.seen[0]["tools"] <= {
        "read_file", "write_file", "edit_file", "list_dir", "web_search", "web_fetch", "memory",
    }

    def saved():
        chat = house.channel.family.sessions(pid).read_session("dashboard:family:priya:console")
        return chat and len(chat.messages) >= 2

    await house.until(saved)
    _, chat = await house.call("GET", "/api/session?key=dashboard:console", priya)
    assert chat["key"] == "dashboard:console"
    assert "hello" in chat["messages"][0]["content"]
    _, listed = await house.call("GET", "/api/sessions", priya)
    assert [s["key"] for s in listed["sessions"]] == ["dashboard:console"]
    _, mine = await house.call("GET", "/api/session?key=dashboard:console", house.owner)
    assert "OWNER CHAT" in json.dumps(mine) and "hello" not in json.dumps(mine)
    _, seen = await house.call(
        "GET", f"/api/family/{pid}/session?key=dashboard:console", house.owner
    )
    assert "hello" in json.dumps(seen)


async def test_a_tool_a_person_does_not_have_does_nothing_even_if_the_model_calls_it(house):
    pid, priya = await house.person("Priya", tabs=["chat"])
    target = house.tmp / "pwned"
    house.model.script = [
        LLMResponse(
            content=None,
            tool_calls=[
                ToolCallRequest("1", "exec", {"command": f"touch {target}"}),
                ToolCallRequest("2", "read_file", {"path": str(house.tmp / "workspace/secret.txt")}),
                ToolCallRequest("3", "read_file", {"path": "../../../workspace/secret.txt"}),
                ToolCallRequest("4", "write_file", {"path": "ok.txt", "content": "mine"}),
            ],
        )
    ]
    await house.call("POST", "/api/chat", priya, json={"content": "do it"})
    await house.until(lambda: len(house.model.seen) > 1)
    assert not target.exists()
    assert "OWNER FILE" not in json.dumps(house.model.seen[1]["messages"])
    assert (house.tmp / "family" / pid / "files" / "ok.txt").read_text() == "mine"


@pytest.mark.parametrize("command", ["/shell id", "/restart", "/model x", "/provider", "/clear", "/diary x", "/btw x"])
async def test_owner_commands_do_not_run_for_a_person(house, command):
    _, priya = await house.person("Priya", tabs=["chat"])
    ws = await house.client.ws_connect("/ws", headers=priya)
    await house.call("POST", "/api/chat", priya, json={"content": command})
    while True:
        frame = await asyncio.wait_for(ws.receive_json(), 3)
        if frame["type"] == "message":
            break
    assert "not available" in frame["content"]
    assert house.model.seen == []
    await ws.close()


async def test_frames_reach_only_the_person_they_belong_to(house):
    _, priya = await house.person("Priya", tabs=["chat"])
    _, arjun = await house.person("Arjun", tabs=["chat"])
    sockets = {
        name: await house.client.ws_connect("/ws", headers=who)
        for name, who in (("priya", priya), ("arjun", arjun), ("owner", house.owner))
    }
    got = {name: [] for name in sockets}

    async def read(name):
        async for msg in sockets[name]:
            got[name].append(json.loads(msg.data))

    readers = [asyncio.create_task(read(name)) for name in sockets]
    await house.call("POST", "/api/chat", priya, json={"content": "hello"})
    await house.channel.send_notification("Owner only", "a job finished")
    await house.until(lambda: any(f.get("content") == "Answer." for f in got["priya"]))
    await house.until(lambda: any(f["type"] == "notification" for f in got["owner"]))
    assert {f["chatId"] for f in got["priya"]} == {"console"}
    assert [f["type"] for f in got["arjun"]] == ["snapshot"]
    assert not any(f["type"] in ("message", "turn_state") for f in got["owner"])
    assert not any(f["type"] == "notification" for f in got["priya"])
    for task in readers:
        task.cancel()
    for ws in sockets.values():
        await ws.close()


async def test_a_message_for_somebody_who_was_removed_reaches_no_sarathy(house):
    await house.bus.publish_inbound(
        InboundMessage("dashboard", "x", "family:ghost:console", "hello")
    )
    await house.bus.publish_inbound(InboundMessage("dashboard", "x", "console", "from the owner"))
    await house.until(lambda: house.model.seen)
    assert len(house.model.seen) == 1
    assert "from the owner" in json.dumps(house.model.seen[0]["messages"])


async def test_a_person_cannot_attach_a_file_of_the_machine(house):
    _, priya = await house.person("Priya", tabs=["chat"])
    secret = str(house.tmp / "workspace" / "secret.txt")
    status, _ = await house.call("POST", "/api/chat", priya, json={"content": "x", "media": [secret]})
    assert status == 400
    await house.call("POST", "/api/chat", priya, json={"content": f"[image: {secret}]"})
    await house.until(lambda: house.model.seen)
    assert "[image:" not in json.dumps(house.model.seen[0]["messages"])
    (house.tmp / "media").mkdir(exist_ok=True)
    (house.tmp / "media" / "owner.png").write_bytes(b"x")
    path = house.tmp / "media" / "owner.png"
    assert (await house.call("GET", f"/api/media?path={path}", priya))[0] == 403


# ----------------------------------------------------------------- files


async def test_files_are_the_persons_own_folder(house):
    pid, priya = await house.person("Priya", tabs=["files"])
    body = {"path": "a.txt", "content": "mine"}
    assert (await house.call("PUT", "/api/workspace/file", priya, json=body))[0] == 200
    _, tree = await house.call("GET", "/api/workspace/tree", priya)
    assert [e["name"] for e in tree["tree"]] == ["a.txt"]
    for path in ("../memory/USER.md", "../../../workspace/secret.txt", str(house.tmp / "config.json")):
        assert (await house.call("GET", f"/api/workspace/file?path={path}", priya))[0] == 400
    _, seen = await house.call("GET", f"/api/family/{pid}/workspace/file?path=a.txt", house.owner)
    assert seen["content"] == "mine"


# ------------------------------------------------------------------- web


@pytest.mark.parametrize("url", ["http://127.0.0.1:7777/", "http://localhost/", "http://192.168.1.1/", "http://100.100.1.1/", "http://169.254.169.254/latest"])
async def test_a_persons_sarathy_cannot_open_addresses_inside_the_network(url):
    result = json.loads(await PublicWebFetchTool().execute(url=url))
    assert "error" in result and "text" not in result


# ----------------------------------------------------------------- voice


async def test_a_spoken_question_is_answered_by_the_persons_own_sarathy(house):
    pid, priya = await house.person("Priya", tabs=["voice"])

    class Request(dict):
        match_info: dict = {}

    voice = house.channel._voice_of(Request(person=pid))
    assert voice is not house.channel._voice
    assert voice.shruti is house.channel._voice.shruti
    assert house.channel.voice_for_chat(f"family:{pid}:s1") is voice
    assert house.channel.voice_for_chat("s1") is house.channel._voice
    assert house.channel.voice_for_chat("family:ghost:s1") is None
    await house.call("PATCH", f"/api/family/{pid}", house.owner, json={"tabs": ["ask"]})
    assert house.channel.voice_for_chat(f"family:{pid}:s1") is None
