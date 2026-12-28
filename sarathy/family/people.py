"""Who is in the family, which tabs they have, and where their things live.

The owner is not in here: a device with no person is the owner's, and the owner's
workspace is untouched. Everybody else has ``<state dir>/family/<id>/``::

    memory/  sessions/  archived_sessions/   used by their own Sarathy
    ask/     media/     files/               used by the dashboard

A person is part of the chat id (``family:<id>:<chat>``). The gateway writes that
part, from the device that is asking, and never takes it from the browser.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import threading
import time
from datetime import date
from pathlib import Path
from typing import TYPE_CHECKING, Any

from loguru import logger

if TYPE_CHECKING:
    from sarathy.family.loop import FamilyLoop
    from sarathy.session.manager import SessionManager

# The tabs that can be given to a person. Consult is missing because it needs the
# full Sarathy (scripts, jobs); Settings and Family because they would give a
# person the means to give themselves everything else.
TABS = ("ask", "chat", "voice", "sessions", "files", "jobs")
DEFAULT_TABS = ("ask",)
DEFAULT_DAILY_LIMIT = 50
INVITE_TTL_S = 24 * 60 * 60

_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
_MARK = "family:"


class PeopleError(ValueError):
    """A change that cannot be made, in words the owner can act on."""


# ---------------------------------------------------------------- chat ids


def chat_key(person: str, key: str) -> str:
    """The real session key for the key a person's browser uses.

    ``dashboard:console`` becomes ``dashboard:family:priya:console``. Whatever the
    browser sends ends up inside that person's part, another person's key included.
    """
    channel, sep, chat = key.partition(":")
    if not sep:
        channel, chat = "dashboard", key
    return f"{channel}:{_MARK}{person}:{chat}"


def own_key(person: str, key: str) -> str:
    """The reverse of :func:`chat_key`: what the person's browser calls it."""
    return key.replace(f":{_MARK}{person}:", ":", 1)


def person_of(chat_id: str) -> str | None:
    """The person in a chat id, or None when it is the owner's."""
    if not chat_id.startswith(_MARK):
        return None
    return chat_id[len(_MARK) :].partition(":")[0]


# ------------------------------------------------------------------ people


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _text(value: Any, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit]


class People:
    """The list of people, in ``family/people.json``.

    Read again whenever the file changes: the dashboard and the agent each look at
    it, and a tab that was switched off has to be off for both at once.
    """

    def __init__(self, root: Path):
        self.root = Path(root)
        self.path = self.root / "people.json"
        self._lock = threading.RLock()
        self._stamp: tuple[int, int] | None = None
        self._people: dict[str, dict[str, Any]] = {}

    def _read(self) -> dict[str, dict[str, Any]]:
        try:
            stat = self.path.stat()
        except FileNotFoundError:
            self._stamp, self._people = None, {}
            return self._people
        stamp = (stat.st_mtime_ns, stat.st_size)
        if stamp != self._stamp:
            try:
                data = json.loads(self.path.read_text(encoding="utf-8"))
                self._people = {k: v for k, v in data.items() if _ID_RE.match(k)}
            except (OSError, ValueError, AttributeError) as err:
                # Nobody gets in on a file that cannot be read.
                logger.error("Cannot read {}: {}. Family access is off.", self.path, err)
                self._people = {}
            self._stamp = stamp
        return self._people

    def _write(self) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        partial = self.path.with_suffix(".tmp")
        partial.write_text(json.dumps(self._people, indent=2, ensure_ascii=False), encoding="utf-8")
        os.chmod(partial, 0o600)
        os.replace(partial, self.path)
        stat = self.path.stat()
        self._stamp = (stat.st_mtime_ns, stat.st_size)

    def _editable(self) -> dict[str, dict[str, Any]]:
        """The people, for a change. Refuses to save over a file it could not read."""
        people = self._read()
        if not people and self.path.exists() and self.path.read_text(encoding="utf-8").strip() not in ("", "{}"):
            raise PeopleError(f"{self.path} cannot be read. Fix or remove it first.")
        return people

    @staticmethod
    def _public(pid: str, raw: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": pid,
            "name": raw.get("name") or pid,
            "city": raw.get("city") or "",
            "note": raw.get("note") or "",
            "tabs": [t for t in TABS if t in (raw.get("tabs") or [])],
            "dailyLimit": int(raw.get("daily_limit") or 0),
            "paused": bool(raw.get("paused")),
            "createdAt": raw.get("created_at") or 0,
        }

    def list(self) -> list[dict[str, Any]]:
        with self._lock:
            return [self._public(pid, raw) for pid, raw in self._read().items()]

    def get(self, pid: str | None) -> dict[str, Any] | None:
        with self._lock:
            raw = self._read().get(pid or "")
            return self._public(pid, raw) if pid and raw is not None else None

    def workspace(self, pid: str) -> Path:
        if not _ID_RE.match(pid):
            raise PeopleError("No such person.")
        return self.root / pid

    def _fields(self, data: dict[str, Any]) -> dict[str, Any]:
        out: dict[str, Any] = {}
        if "name" in data:
            out["name"] = _text(data["name"], 40)
            if not out["name"]:
                raise PeopleError("Enter a name.")
        if "city" in data:
            out["city"] = _text(data["city"], 80)
        if "note" in data:
            out["note"] = _text(data["note"], 400)
        if "tabs" in data:
            tabs = data["tabs"]
            if not isinstance(tabs, list) or any(t not in TABS for t in tabs):
                raise PeopleError(f"Tabs can be: {', '.join(TABS)}.")
            out["tabs"] = [t for t in TABS if t in tabs]
        if "dailyLimit" in data:
            limit = data["dailyLimit"]
            if isinstance(limit, bool) or not isinstance(limit, int) or not 0 <= limit <= 10_000:
                raise PeopleError("The daily limit is a number from 0 (no limit) to 10000.")
            out["daily_limit"] = limit
        if "paused" in data:
            out["paused"] = bool(data["paused"])
        return out

    def add(self, data: dict[str, Any]) -> dict[str, Any]:
        fields = self._fields({"name": "", **data})
        with self._lock:
            people = self._editable()
            base = re.sub(r"[^a-z0-9]+", "-", fields["name"].lower()).strip("-")[:30] or "person"
            pid, n = base, 1
            # A folder left by somebody who was removed is not handed to a new person.
            while pid in people or (self.root / pid).exists():
                n += 1
                pid = f"{base}-{n}"
            people[pid] = {
                "tabs": list(DEFAULT_TABS),
                "daily_limit": DEFAULT_DAILY_LIMIT,
                "created_at": int(time.time()),
                **fields,
            }
            self._write()
            self.workspace(pid).mkdir(parents=True, exist_ok=True)
            return self._public(pid, people[pid])

    def update(self, pid: str, data: dict[str, Any]) -> dict[str, Any]:
        fields = self._fields(data)
        with self._lock:
            people = self._editable()
            if pid not in people:
                raise PeopleError("No such person.")
            people[pid].update(fields)
            self._write()
            return self._public(pid, people[pid])

    def remove(self, pid: str) -> None:
        """Take a person out. Their folder stays, for the owner to keep or delete."""
        with self._lock:
            if self._editable().pop(pid, None) is None:
                raise PeopleError("No such person.")
            self._write()

    # -------------------------------------------------------------- invites

    def invite(self, pid: str) -> tuple[str, int]:
        """A new one-time code for one device. Replaces the person's previous one."""
        with self._lock:
            people = self._editable()
            if pid not in people:
                raise PeopleError("No such person.")
            code = secrets.token_urlsafe(18)
            expires = int(time.time()) + INVITE_TTL_S
            people[pid]["invite"] = {"hash": _hash(code), "expires": expires}
            self._write()
            return code, expires

    def redeem(self, code: str) -> str | None:
        """The person a code was made for, or None. A code works once."""
        if not code:
            return None
        wanted = _hash(code)
        with self._lock:
            for pid, raw in self._read().items():
                invite = raw.get("invite") or {}
                if not secrets.compare_digest(str(invite.get("hash") or ""), wanted):
                    continue
                raw.pop("invite", None)
                self._write()
                return pid if int(invite.get("expires") or 0) > time.time() else None
        return None

    # ---------------------------------------------------------- daily limit

    def used_today(self, pid: str) -> int:
        try:
            data = json.loads((self.workspace(pid) / "usage.json").read_text(encoding="utf-8"))
            return int(data["count"]) if data.get("day") == date.today().isoformat() else 0
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            return 0

    def spend(self, pid: str) -> bool:
        """Count one question. False, and nothing counted, when today's are used up."""
        with self._lock:
            person = self.get(pid)
            if person is None or person["paused"]:
                return False
            used = self.used_today(pid)
            if person["dailyLimit"] and used >= person["dailyLimit"]:
                return False
            path = self.workspace(pid) / "usage.json"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(
                json.dumps({"day": date.today().isoformat(), "count": used + 1}), encoding="utf-8"
            )
            return True


# ------------------------------------------------------------------ family


class Family:
    """The people, plus the running parts each one has: chats and a Sarathy."""

    def __init__(self, root: Path, config: Any = None):
        self.people = People(root)
        self._config = config
        self._owner_loop: Any = None
        self._sessions: dict[str, SessionManager] = {}
        self._loops: dict[str, FamilyLoop] = {}

    def attach(self, agent: Any) -> None:
        """Let the owner's agent hand messages of family chats over to this."""
        self._owner_loop = agent
        agent.family = self

    def sessions(self, pid: str) -> SessionManager:
        """A person's chats. One object per person: it caches what it has read."""
        if pid not in self._sessions:
            from sarathy.session.manager import SessionManager

            config = self._config
            if config is None:
                from sarathy.config.schema import Config

                config = Config()
            self._sessions[pid] = SessionManager(
                config=config, workspace=self.people.workspace(pid)
            )
        return self._sessions[pid]

    def loop_for(self, chat_id: str) -> FamilyLoop | None:
        """The Sarathy that answers this chat; None when the person may not be here."""
        pid = person_of(chat_id)
        person = self.people.get(pid)
        if person is None or person["paused"] or self._owner_loop is None:
            return None
        if pid not in self._loops:
            from sarathy.family.loop import FamilyLoop

            self._loops[pid] = FamilyLoop(self._owner_loop, self, pid)
        return self._loops[pid]

    def turn_state(self, key: str) -> dict[str, Any] | None:
        """The state of a running answer, for a session key that is a person's."""
        loop = self._loops.get(person_of(key.partition(":")[2]) or "")
        return loop.turn_state(key) if loop else None

    async def forget(self, pid: str) -> None:
        """Stop what a person has running and drop it from memory."""
        loop = self._loops.pop(pid, None)
        self._sessions.pop(pid, None)
        if loop is not None:
            await loop.cancel_everything()
