"""Spec 200 — consult tab as a pure reader of disk."""

from __future__ import annotations

import importlib.util
import json
import sys
from datetime import datetime
from pathlib import Path
from urllib.parse import quote

import pytest
from aiohttp.test_utils import TestClient, TestServer

from sarathy.bus.queue import MessageBus
from sarathy.channels.dashboard.server import (
    DashboardChannel,
    _parse_consult_intro,
)
from sarathy.config.loader import save_config
from sarathy.config.schema import Config
from sarathy.session.manager import SessionManager

SCRIPTS = Path.home() / ".sarathy" / "workspace" / "scripts"


def _load_script(name: str):
    path = SCRIPTS / name
    spec = importlib.util.spec_from_file_location(name.replace(".py", ""), path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


async def _pair(client: TestClient) -> str:
    resp = await client.post("/api/auth/pair", json={"key": "test-key", "deviceName": "desktop"})
    assert resp.status == 200
    return (await resp.json())["token"]


def _make_channel(tmp_path: Path) -> DashboardChannel:
    workspace = tmp_path / "ws"
    cfg = Config()
    cfg.channels.dashboard.enabled = True
    cfg.channels.dashboard.pairing_keys = ["test-key"]
    cfg.agents.defaults.workspace = str(workspace)
    save_config(cfg, tmp_path / "config.json")
    manager = SessionManager(cfg, workspace=workspace)
    return DashboardChannel(
        cfg.channels.dashboard,
        MessageBus(),
        session_manager=manager,
        config_path=tmp_path / "config.json",
        devices_path=tmp_path / "devices.json",
    )


@pytest.fixture
async def consult_client(tmp_path):
    channel = _make_channel(tmp_path)
    client = TestClient(TestServer(channel._build_app()))
    async with client:
        token = await _pair(client)
        yield client, channel, {"Authorization": f"Bearer {token}"}


def _write_persona(root: Path, slug: str) -> None:
    persona = root / slug
    persona.mkdir(parents=True, exist_ok=True)
    (persona / "PERSONA.md").write_text(
        f"---\nname: {slug.replace('-', ' ').title()}\nclass: advisor\nicon: receipt\n---\n",
        encoding="utf-8",
    )
    (persona / "cases").mkdir(exist_ok=True)


def _seed_case_on_disk(
    workspace: Path,
    *,
    persona: str,
    case_id: str,
    with_session: bool = False,
    with_intro: bool = True,
) -> Path:
    _write_persona(workspace / "personas", persona)
    case_dir = workspace / "personas" / persona / "cases" / case_id
    case_dir.mkdir(parents=True, exist_ok=True)
    (case_dir / "advice").mkdir(exist_ok=True)
    (case_dir / "case.md").write_text(
        f"# Case — {case_id}\n\n"
        "```yaml\n"
        f"case_id: {case_id}\n"
        f"persona: {persona}\n"
        f"title: {case_id}\n"
        "jurisdictions: [CA, IN]\n"
        "opened: 2026-11-29\n"
        "status: open\n"
        "```\n\n"
        "## The question\n\nWhat triggers the exit tax?\n",
        encoding="utf-8",
    )
    if with_intro:
        (case_dir / "intro.md").write_text(
            f"# Intro — {case_id}\n\n"
            "```yaml\n"
            f"case_id:       {case_id}\n"
            f"persona:       {persona}\n"
            "jurisdictions: [CA, IN]\n"
            "opened:        2026-11-29\n"
            "status:        open\n"
            "job:\n"
            "job_status:\n"
            "updated:       2026-12-01\n"
            "```\n\n"
            "## Card\n\nNot dispatched yet body.\n",
            encoding="utf-8",
        )
    if with_session:
        # SessionManager writes the real transcript.
        return case_dir
    (case_dir / "session.jsonl").write_text("", encoding="utf-8")
    return case_dir


@pytest.mark.asyncio
async def test_consult_threads_includes_case_with_no_session(consult_client) -> None:
    client, channel, headers = consult_client
    workspace = channel.session_manager.workspace
    _seed_case_on_disk(
        workspace,
        persona="cross-border-tax",
        case_id="2027-departure",
        with_session=False,
    )

    resp = await client.get("/api/consult/threads", headers=headers)
    assert resp.status == 200
    body = await resp.json()
    keys = [row["key"] for row in body["threads"]]
    assert keys == ["consult:cross-border-tax/2027-departure"]
    thread = body["threads"][0]
    assert thread["messageCount"] == 0
    assert thread["preview"] is None
    assert thread["case"]["case_id"] == "2027-departure"
    assert thread["status"] == "open"


def test_get_active_session_path_consult_vs_normal(tmp_path: Path) -> None:
    workspace = tmp_path / "ws"
    case_dir = workspace / "personas" / "cross-border-tax" / "cases" / "2027-departure"
    case_dir.mkdir(parents=True)
    cfg = Config()
    cfg.agents.defaults.workspace = str(workspace)
    mgr = SessionManager(cfg, workspace=workspace)

    consult_key = "consult:cross-border-tax/2027-departure"
    assert mgr._get_active_session_path(consult_key) == case_dir / "session.jsonl"

    normal_key = "dashboard:console"
    assert mgr._get_active_session_path(normal_key) == workspace / "sessions" / "dashboard_console.jsonl"

    # Missing case dir → legacy sessions/ fallback (spec 200 §B safety).
    missing = "consult:wealth-manager/no-such-case"
    assert mgr._get_active_session_path(missing) == (
        workspace / "sessions" / "consult_wealth-manager_no-such-case.jsonl"
    )


def test_intro_md_parse_round_trip(tmp_path: Path) -> None:
    create = _load_script("consult_create.py")
    template_root = tmp_path / "_case_template"
    template_root.mkdir()
    (template_root / "intro.md").write_text(
        (Path.home() / ".sarathy" / "workspace" / "personas" / "_case_template" / "intro.md").read_text(
            encoding="utf-8"
        ),
        encoding="utf-8",
    )
    case_dir = tmp_path / "case"
    case_dir.mkdir()
    create.write_intro_md(
        case_dir,
        case_id="2027-departure",
        persona="cross-border-tax",
        jurisdictions="CA, IN",
        today="2026-12-01",
        status="dispatched",
        job=4142,
        job_status="running",
        card_body="Card body verbatim.",
        template_root=template_root,
    )
    parsed = _parse_consult_intro(case_dir / "intro.md")
    assert parsed is not None
    assert parsed["case_id"] == "2027-departure"
    assert parsed["persona"] == "cross-border-tax"
    assert parsed["jurisdictions"] == ["CA", "IN"]
    assert parsed["opened"] == "2026-12-01"
    assert parsed["status"] == "dispatched"
    assert parsed["job"] == 4142
    assert parsed["job_status"] == "running"
    assert parsed["updated"] == "2026-12-01"
    assert parsed["body"] == "Card body verbatim."


def test_consult_answer_dry_run_writes_nothing(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    answer = _load_script("consult_answer.py")
    workspace = tmp_path / "ws"
    case_dir = workspace / "personas" / "wealth-manager" / "cases" / "fixture"
    case_dir.mkdir(parents=True)
    (case_dir / "case.md").write_text(
        "# Case — fixture\n\n```yaml\ncase_id: fixture\npersona: wealth-manager\n"
        "jurisdictions: [CA]\nopened: 2026-12-01\nstatus: open\n```\n\n"
        "## The question\n\nHow?\n\n## Timeline\n\n"
        "| Date | Event | Job | Artifact |\n|---|---|---|---|\n"
        "| 2026-12-01 | dispatched | 99 | — |\n",
        encoding="utf-8",
    )
    (case_dir / "facts.md").write_text("## Established\n\n| k | v |\n|---|---|\n", encoding="utf-8")
    (case_dir / "intro.md").write_text(
        "# Intro\n\n```yaml\nstatus: open\njob: 99\njob_status: running\nupdated: 2026-12-01\n```\n\n## Card\n\nx\n",
        encoding="utf-8",
    )
    sandbox = workspace / "jobs" / "consult" / "99" / "out"
    sandbox.mkdir(parents=True)
    (sandbox / "artifact.md").write_text("# Fixture\n\n## Position\n\nBuy.\n", encoding="utf-8")

    monkeypatch.setenv("SARATHY_WORKSPACE", str(workspace))
    monkeypatch.setattr(answer, "WORKSPACE", workspace)

    before_intro = (case_dir / "intro.md").read_text(encoding="utf-8")
    assert not (case_dir / "answer.md").exists()
    assert not (case_dir / "session.jsonl").exists()

    rc = answer.main(["--case", "consult:wealth-manager/fixture", "--job", "99", "--dry-run"])
    assert rc == 0
    assert not (case_dir / "answer.md").exists()
    assert not (case_dir / "session.jsonl").exists()
    assert (case_dir / "intro.md").read_text(encoding="utf-8") == before_intro


@pytest.mark.asyncio
async def test_consult_append_via_api(consult_client) -> None:
    client, channel, headers = consult_client
    workspace = channel.session_manager.workspace
    case_dir = _seed_case_on_disk(
        workspace, persona="cross-border-tax", case_id="2027-departure", with_session=False
    )
    key = "consult:cross-border-tax/2027-departure"
    resp = await client.post(
        "/api/consult/append",
        json={"key": key, "role": "assistant", "content": "First answer body."},
        headers=headers,
    )
    assert resp.status == 200
    session = channel.session_manager.read_session(key)
    assert session is not None
    assert any(m.get("content") == "First answer body." for m in session.messages)
    assert (case_dir / "session.jsonl").is_file()
    # Second append must not erase the first.
    resp2 = await client.post(
        "/api/consult/append",
        json={"key": key, "role": "assistant", "content": "Second answer body."},
        headers=headers,
    )
    assert resp2.status == 200
    session2 = channel.session_manager.read_session(key)
    contents = [m.get("content") for m in session2.messages if m.get("role") == "assistant"]
    assert contents == ["First answer body.", "Second answer body."]


@pytest.mark.asyncio
async def test_consult_threads_legacy_test_updated_for_disk(consult_client) -> None:
    """Disk cases appear even without sessions; sessions enrich when present."""
    client, channel, headers = consult_client
    workspace = channel.session_manager.workspace
    _seed_case_on_disk(workspace, persona="cross-border-tax", case_id="2027-departure")
    _seed_case_on_disk(workspace, persona="wealth-manager", case_id="housing")
    session = channel.session_manager.get_or_create("consult:cross-border-tax/2027-departure")
    session.metadata["topic"] = "Departure timing"
    session.updated_at = datetime(2026, 11, 29, 12, 0, 0)
    session.messages = [
        {"role": "user", "content": "what is the exit tax trigger?"},
        {"role": "assistant", "content": "It depends on the departure event."},
    ]
    channel.session_manager.save(session)

    resp = await client.get("/api/consult/threads", headers=headers)
    assert resp.status == 200
    body = await resp.json()
    keys = {row["key"] for row in body["threads"]}
    assert keys == {
        "consult:cross-border-tax/2027-departure",
        "consult:wealth-manager/housing",
    }
    tax = next(row for row in body["threads"] if row["case_id"] == "2027-departure")
    assert tax["messageCount"] == 2
    assert tax["preview"] == "what is the exit tax trigger?"
    housing = next(row for row in body["threads"] if row["case_id"] == "housing")
    assert housing["messageCount"] == 0
