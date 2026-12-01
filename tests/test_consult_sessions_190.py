from __future__ import annotations

import json
import os
import time
from pathlib import Path

from sarathy.config.schema import Config
from sarathy.session.manager import SessionManager


def _manager(tmp_path: Path) -> SessionManager:
    config = Config()
    config.agents.defaults.workspace = str(tmp_path)
    config.agents.memory_archival.max_session_size = 3
    config.agents.memory_archival.auto_create_new_session = True
    return SessionManager(config, workspace=tmp_path)


def test_consult_session_is_never_rotated_archived_or_pruned(tmp_path: Path) -> None:
    mgr = _manager(tmp_path)
    key = "consult:cross-border-tax/2027-departure"
    # Case dir present so the consult transcript lands next to the case (spec 200 §B).
    case_dir = tmp_path / "personas" / "cross-border-tax" / "cases" / "2027-departure"
    case_dir.mkdir(parents=True)

    session = mgr.get_or_create(key)
    assert session.max_size is None
    assert mgr._max_size_for(key) is None
    assert mgr._should_rotate(key, session) is False

    for i in range(12):
        session.add_message("user", f"message {i}")
    mgr.save(session)

    disk = mgr.read_session(key)
    assert disk is not None
    assert len(disk.messages) == 12
    assert mgr.get_or_create(key) is session

    session.archive_session()
    mgr._create_new_session(key)
    after = mgr.read_session(key)
    assert after is not None
    assert len(after.messages) == 12

    archive_dir = tmp_path / "archived_sessions"
    assert not list(archive_dir.glob("session-*.jsonl"))

    archive = archive_dir / "session-2026-01-01T00-00.jsonl"
    archive.parent.mkdir(parents=True, exist_ok=True)
    archive.write_text(
        json.dumps({"_type": "metadata", "key": key, "archived": True})
        + "\n"
        + json.dumps({"role": "user", "content": "old"})
        + "\n",
        encoding="utf-8",
    )
    old = time.time() - 86_400
    os.utime(archive, (old, old))

    stats = mgr.prune_archives(max_age_days=0)
    assert stats["deleted"] == 0
    assert archive.exists()


def test_consult_key_is_a_consult_channel(tmp_path: Path) -> None:
    mgr = _manager(tmp_path)
    key = "consult:cross-border-tax/2027-departure"
    case_dir = tmp_path / "personas" / "cross-border-tax" / "cases" / "2027-departure"
    case_dir.mkdir(parents=True)
    assert mgr._is_consult_session(key) is True
    assert mgr._is_cron_session(key) is False
    assert mgr.get_or_create(key) is mgr.get_or_create("consult:cross-border-tax/2027-departure")
    assert mgr._get_active_session_path(key) == case_dir / "session.jsonl"


def test_delete_session_never_touches_the_dashboard_transcript(tmp_path: Path) -> None:
    """Deleting a key must delete exactly that key.

    Regression: `delete_session` used to also unlink `dashboard:console`
    whenever any other session was deleted (2026-09-04, e2b40f36e). With
    per-session keys that meant deleting a consult thread wiped the live
    dashboard conversation.
    """
    mgr = _manager(tmp_path)
    case_dir = tmp_path / "personas" / "cross-border-tax" / "cases" / "2027-departure"
    case_dir.mkdir(parents=True)

    dash = mgr.get_or_create("dashboard:console")
    dash.add_message("user", "the live conversation")
    mgr.save(dash)

    consult = mgr.get_or_create("consult:cross-border-tax/2027-departure")
    consult.add_message("user", "a consult thread")
    mgr.save(consult)

    dash_path = mgr._get_active_session_path("dashboard:console")
    consult_path = mgr._get_active_session_path("consult:cross-border-tax/2027-departure")
    assert dash_path.exists()
    assert consult_path == case_dir / "session.jsonl"
    assert consult_path.exists()

    mgr.delete_session("consult:cross-border-tax/2027-departure")

    assert not consult_path.exists(), "the consult thread should be gone"
    assert dash_path.exists(), "deleting a consult thread must not delete the dashboard transcript"
    assert "the live conversation" in dash_path.read_text()
