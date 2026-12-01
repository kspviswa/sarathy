from __future__ import annotations

import os
import time
from datetime import datetime
from pathlib import Path
from urllib.parse import quote

import pytest
from aiohttp.test_utils import TestClient, TestServer

from sarathy.bus.queue import MessageBus
from sarathy.channels.dashboard.server import DashboardChannel
from sarathy.config.loader import save_config
from sarathy.config.schema import Config
from sarathy.session.manager import SessionManager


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


def _seed_case(workspace: Path) -> Path:
    case_dir = workspace / "personas" / "cross-border-tax" / "cases" / "2027-departure"
    (case_dir / "advice").mkdir(parents=True, exist_ok=True)
    (case_dir / "case.md").write_text(
        "# Case — 2027 departure\n\n"
        "```yaml\n"
        "case_id: 2027-departure\n"
        "persona: cross-border-tax\n"
        "title: 2027 departure\n"
        "jurisdictions: [CA, IN]\n"
        "opened: 2026-11-29\n"
        "status: open\n"
        "```\n\n"
        "## The question\n\nWhat triggers the exit tax?\n",
        encoding="utf-8",
    )
    (case_dir / "sources.jsonl").write_text(
        '{"src": "https://example.test/a"}\n\n{"src": "https://example.test/b"}\n',
        encoding="utf-8",
    )
    advice_dir = case_dir / "advice"
    (advice_dir / "older.md").write_text("old", encoding="utf-8")
    (advice_dir / "newer.md").write_text("new", encoding="utf-8")
    old = time.time() - 3600
    os.utime(advice_dir / "older.md", (old, old))
    return case_dir


def _seed_thread(manager: SessionManager, key: str, topic: str, updated: datetime) -> None:
    session = manager.get_or_create(key)
    session.metadata["topic"] = topic
    session.updated_at = updated
    session.messages = [
        {"role": "user", "content": "what is the exit tax trigger?"},
        {"role": "assistant", "content": "It depends on the departure event."},
    ]
    manager.save(session)


def _seed_persona(workspace: Path, slug: str) -> None:
    persona = workspace / "personas" / slug
    persona.mkdir(parents=True, exist_ok=True)
    (persona / "PERSONA.md").write_text(
        f"---\nname: {slug}\nclass: advisor\nicon: receipt\n---\n",
        encoding="utf-8",
    )


@pytest.mark.asyncio
async def test_consult_threads_group_by_persona_and_degrade_missing_case(consult_client) -> None:
    """Threads are enumerated from disk case folders (spec 200 §E)."""
    client, channel, headers = consult_client
    workspace = channel.session_manager.workspace
    _seed_persona(workspace, "cross-border-tax")
    _seed_persona(workspace, "wealth-manager")
    _seed_case(workspace)
    # A second on-disk case with no session still appears.
    housing = workspace / "personas" / "wealth-manager" / "cases" / "housing"
    housing.mkdir(parents=True, exist_ok=True)
    (housing / "case.md").write_text(
        "# Case — housing\n\n```yaml\ncase_id: housing\npersona: wealth-manager\n"
        "title: Housing decision\njurisdictions: [CA]\nopened: 2026-11-28\nstatus: open\n```\n",
        encoding="utf-8",
    )
    _seed_thread(
        channel.session_manager,
        "consult:cross-border-tax/2027-departure",
        "Departure timing",
        datetime(2026, 11, 29, 12, 0, 0),
    )

    resp = await client.get("/api/consult/threads", headers=headers)
    assert resp.status == 200
    body = await resp.json()
    assert [group["persona"] for group in body["groups"]] == [
        "cross-border-tax",
        "wealth-manager",
    ]
    tax = body["groups"][0]["threads"][0]
    assert tax["key"] == "consult:cross-border-tax/2027-departure"
    assert tax["case_id"] == "2027-departure"
    assert tax["topic"] == "Departure timing"
    assert tax["messageCount"] == 2
    assert tax["preview"] == "what is the exit tax trigger?"
    assert tax["case"]["status"] == "open"
    assert tax["case"]["jurisdictions"] == ["CA", "IN"]
    assert tax["case"]["title"] == "2027 departure"
    housing_row = body["groups"][1]["threads"][0]
    assert housing_row["key"] == "consult:wealth-manager/housing"
    assert housing_row["messageCount"] == 0
    assert housing_row["case"]["title"] == "Housing decision"


@pytest.mark.asyncio
async def test_consult_case_returns_metadata_sources_and_newest_advice(consult_client) -> None:
    client, channel, headers = consult_client
    _seed_case(channel.session_manager.workspace)
    key = quote("consult:cross-border-tax/2027-departure", safe="")

    resp = await client.get(f"/api/consult/case?key={key}", headers=headers)
    assert resp.status == 200
    body = await resp.json()
    assert body["case"]["case_id"] == "2027-departure"
    assert body["case"]["opened"] == "2026-11-29"
    assert body["advice"] == ["newer.md", "older.md"]
    assert body["sourcesCount"] == 2
    assert body["casePath"] == "personas/cross-border-tax/cases/2027-departure"


@pytest.mark.asyncio
async def test_consult_case_rejects_traversal(consult_client) -> None:
    client, _, headers = consult_client
    for key in ("consult:../etc/passwd", "consult:cross-border-tax/../../etc", "telegram:1"):
        resp = await client.get(
            f"/api/consult/case?key={quote(key, safe='')}", headers=headers
        )
        assert resp.status == 400


@pytest.mark.asyncio
async def test_consult_case_degrades_missing_files(consult_client) -> None:
    client, channel, headers = consult_client
    workspace = channel.session_manager.workspace
    case_dir = workspace / "personas" / "missing" / "cases" / "case"
    case_dir.mkdir(parents=True)
    key = quote("consult:missing/case", safe="")

    resp = await client.get(f"/api/consult/case?key={key}", headers=headers)
    assert resp.status == 200
    body = await resp.json()
    assert body["case"] is None
    assert body["advice"] == []
    assert body["sourcesCount"] == 0
