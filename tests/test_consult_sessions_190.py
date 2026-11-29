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
    assert mgr._is_consult_session(key) is True
    assert mgr._is_cron_session(key) is False
    assert mgr.get_or_create(key) is mgr.get_or_create("consult:cross-border-tax/2027-departure")
