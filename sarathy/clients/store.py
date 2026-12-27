"""What the gateway remembers about clients, and the gateway's own key."""

from __future__ import annotations

import json
import os
from dataclasses import asdict, dataclass, field, fields
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from loguru import logger

from sarathy.clients import protocol


@dataclass
class Client:
    """A client a person has decided about."""

    id: str
    key: str
    status: str  # accepted, rejected or revoked
    name: str = ""
    platform: str = ""
    arch: str = ""
    version: str = ""
    added_at: float = 0.0
    last_seen: float = 0.0
    # Keys that asked to take over this name and were turned down. Without this the
    # same request would come back every two minutes.
    refused_keys: list[str] = field(default_factory=list)


class ClientStore:
    """``clients.json`` and ``gateway_key`` in one private folder."""

    def __init__(self, folder: Path | None = None):
        self.folder = folder or Path.home() / ".sarathy" / "clients"
        self.folder.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.clients: dict[str, Client] = {}
        self.key = self._load_key()
        self.public_key = protocol.public_key(self.key)
        self._load()

    def _load_key(self) -> Ed25519PrivateKey:
        path = self.folder / "gateway_key"
        if path.exists():
            raw = protocol.decode(path.read_text(encoding="ascii").strip(), 32)
            if raw is None:
                # A new key would silently lock out every client, so stop instead.
                raise ValueError(f"{path} is damaged; restore it from a backup")
            return Ed25519PrivateKey.from_private_bytes(raw)
        key = Ed25519PrivateKey.generate()
        self._write(path, protocol.encode(key.private_bytes_raw()))
        return key

    def _load(self) -> None:
        path = self.folder / "clients.json"
        if not path.exists():
            return
        known = {f.name for f in fields(Client)}
        for item in json.loads(path.read_text(encoding="utf-8")):
            client = Client(**{k: v for k, v in item.items() if k in known})
            self.clients[client.id] = client

    def save(self) -> None:
        body = json.dumps([asdict(c) for c in self.clients.values()], indent=2)
        try:
            self._write(self.folder / "clients.json", body)
        except OSError as e:
            logger.error("Could not save the client list: {}", e)
            raise

    @staticmethod
    def _write(path: Path, text: str) -> None:
        """Replace the file in one step, readable by this user only."""
        temporary = path.with_name(path.name + ".new")
        temporary.unlink(missing_ok=True)
        fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        temporary.replace(path)
