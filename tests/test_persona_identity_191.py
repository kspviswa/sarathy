from __future__ import annotations

from pathlib import Path
from urllib.parse import quote

import pytest
from aiohttp.test_utils import TestClient, TestServer

from sarathy.bus.queue import MessageBus
from sarathy.channels.dashboard.server import DashboardChannel
from sarathy.config.loader import save_config
from sarathy.config.schema import Config
from sarathy.session.manager import SessionManager

EXPECTED_ICONS = {
    "career-coach": "compass",
    "cross-border-tax": "receipt",
    "family-doctor": "stethoscope",
    "head-hunter": "briefcase",
    "wealth-manager": "trending-up",
}


async def _pair(client: TestClient) -> str:
    resp = await client.post("/api/auth/pair", json={"key": "test-key", "deviceName": "desktop"})
    assert resp.status == 200
    return (await resp.json())["token"]


def _make_channel(tmp_path: Path, workspace: Path) -> DashboardChannel:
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
async def persona_client(tmp_path):
    channel = _make_channel(tmp_path, tmp_path / "ws")
    client = TestClient(TestServer(channel._build_app()))
    async with client:
        token = await _pair(client)
        yield client, channel, {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def real_persona_client(tmp_path):
    workspace = Path.home() / ".sarathy" / "workspace"
    channel = _make_channel(tmp_path, workspace)
    client = TestClient(TestServer(channel._build_app()))
    async with client:
        token = await _pair(client)
        yield client, channel, {"Authorization": f"Bearer {token}"}


def _write_persona(root: Path, slug: str, frontmatter: str) -> None:
    persona_dir = root / slug
    persona_dir.mkdir(parents=True, exist_ok=True)
    (persona_dir / "PERSONA.md").write_text(frontmatter, encoding="utf-8")


def _seed_thread(manager: SessionManager, key: str) -> None:
    session = manager.get_or_create(key)
    session.messages = [{"role": "user", "content": "hello"}]
    manager.save(session)


@pytest.mark.asyncio
async def test_personas_endpoint_returns_current_workspace_personas(real_persona_client) -> None:
    client, channel, headers = real_persona_client
    root = channel.session_manager.workspace / "personas"

    resp = await client.get("/api/personas", headers=headers)
    assert resp.status == 200
    personas = (await resp.json())["personas"]
    assert {persona["slug"] for persona in personas} == set(EXPECTED_ICONS)
    assert {persona["slug"]: persona["icon"] for persona in personas} == EXPECTED_ICONS
    assert {persona["slug"]: persona["name"] for persona in personas} == {
        "career-coach": "Career Coach",
        "cross-border-tax": "Cross-Border Tax",
        "family-doctor": "Family Doctor",
        "head-hunter": "Head Hunter",
        "wealth-manager": "Wealth Manager",
    }
    assert {persona["slug"]: persona["class"] for persona in personas} == {
        "career-coach": "advisor",
        "cross-border-tax": "advisor",
        "family-doctor": "advisor",
        "head-hunter": "campaign",
        "wealth-manager": "advisor",
    }
    expected_counts = {
        slug: sum(
            1
            for path in (root / slug / "cases").iterdir()
            if path.is_dir() and (path / "case.md").is_file()
        )
        for slug in EXPECTED_ICONS
    }
    assert {persona["slug"]: persona["caseCount"] for persona in personas} == expected_counts


@pytest.mark.asyncio
async def test_personas_degrade_broken_frontmatter_and_exclude_special_dirs(persona_client) -> None:
    client, channel, headers = persona_client
    root = channel.session_manager.workspace / "personas"
    _write_persona(
        root,
        "valid",
        "---\nname: Valid Persona\nclass: campaign\nicon: compass\n"
        "tone: Sharp. Never loud.\ncitation: optional\n---\n",
    )
    _write_persona(root, "broken", "name: Broken\nclass: campaign\nicon: nonsense\n")
    _write_persona(root, "_case_template", "---\nname: Template\n---\n")
    _write_persona(root, "active", "---\nname: Active\n---\n")
    for slug in ("one", "two", "three"):
        (root / "valid" / "cases" / slug).mkdir(parents=True, exist_ok=True)
    (root / "valid" / "cases" / "one" / "case.md").write_text("# Case", encoding="utf-8")
    (root / "valid" / "cases" / "three" / "case.md").write_text("# Case", encoding="utf-8")

    resp = await client.get("/api/personas", headers=headers)
    assert resp.status == 200
    personas = {persona["slug"]: persona for persona in (await resp.json())["personas"]}
    assert set(personas) == {"valid", "broken"}
    assert personas["valid"] == {
        "slug": "valid",
        "name": "Valid Persona",
        "class": "campaign",
        "icon": "compass",
        "tone": "Sharp. Never loud.",
        "citation": "optional",
        "caseCount": 2,
    }
    assert personas["broken"] == {
        "slug": "broken",
        "name": "Broken",
        "class": "advisor",
        "icon": "user-round",
        "tone": "",
        "citation": "",
        "caseCount": 0,
    }


@pytest.mark.asyncio
async def test_personas_reject_traversal_slug(persona_client) -> None:
    client, _, headers = persona_client
    for slug in ("../etc", "..", "a/b", ".", "_case_template", "active"):
        resp = await client.get(
            f"/api/personas?slug={quote(slug, safe='')}", headers=headers
        )
        assert resp.status == 400, slug


def _seed_case(root: Path, persona: str, case_id: str) -> None:
    case_dir = root / persona / "cases" / case_id
    case_dir.mkdir(parents=True, exist_ok=True)
    (case_dir / "case.md").write_text(
        f"# Case — {case_id}\n\n```yaml\ncase_id: {case_id}\npersona: {persona}\n"
        f"title: {case_id}\njurisdictions: [CA]\nopened: 2026-11-29\nstatus: open\n```\n",
        encoding="utf-8",
    )


@pytest.mark.asyncio
async def test_consult_threads_groups_carry_persona_meta(persona_client) -> None:
    client, channel, headers = persona_client
    root = channel.session_manager.workspace / "personas"
    _write_persona(
        root,
        "cross-border-tax",
        "---\nname: Cross-Border Tax\nclass: advisor\nicon: receipt\n---\n",
    )
    _write_persona(
        root,
        "wealth-manager",
        "---\nname: Wealth Manager\nclass: advisor\nicon: user-round\n---\n",
    )
    _seed_case(root, "cross-border-tax", "one")
    _seed_case(root, "wealth-manager", "two")
    _seed_thread(channel.session_manager, "consult:cross-border-tax/one")
    _seed_thread(channel.session_manager, "consult:wealth-manager/two")

    resp = await client.get("/api/consult/threads", headers=headers)
    assert resp.status == 200
    body = await resp.json()
    metas = {group["persona"]: group["personaMeta"] for group in body["groups"]}
    assert metas["cross-border-tax"] == {
        "name": "Cross-Border Tax",
        "class": "advisor",
        "icon": "receipt",
    }
    assert metas["wealth-manager"] == {
        "name": "Wealth Manager",
        "class": "advisor",
        "icon": "user-round",
    }
    assert all("threads" in group and "persona" in group for group in body["groups"])
