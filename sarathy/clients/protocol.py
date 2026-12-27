"""Wire format and signatures of the client protocol, version 2.

Mirrors ``sc/internal/protocol`` in the sarathyos repository. Every string that
gets signed is contract: ``tests/data/sc_auth_vectors.json`` pins them.
"""

from __future__ import annotations

import base64
import hashlib
import json
import re
import secrets
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)
from jsonschema import Draft202012Validator
from jsonschema.validators import extend
from referencing import Registry, Resource

VERSION = 2
_DOMAIN = "sarathy-sc/2"
_PROTOS = Path(__file__).parent / "protos"
_CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

MAX_LOGIN_FRAME = 8 * 1024
MAX_FRAME_TO_NODE = 256 * 1024
MAX_FRAME_FROM_NODE = 1024 * 1024


class ProtocolError(Exception):
    """The peer broke the protocol. The connection is closed."""


# ------------------------------------------------------------------ keys


def encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def decode(text: str, size: int) -> bytes | None:
    """Decode strictly: one value has one spelling, so comparing text is safe."""
    if not re.fullmatch(r"[A-Za-z0-9_-]+", text or ""):
        return None
    try:
        raw = base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    except ValueError:
        return None
    return raw if len(raw) == size and encode(raw) == text else None


def new_nonce() -> str:
    return encode(secrets.token_bytes(32))


def public_key(key: Ed25519PrivateKey) -> str:
    return encode(key.public_key().public_bytes_raw())


def sign(key: Ed25519PrivateKey, message: bytes) -> str:
    return encode(key.sign(message))


def verify(key: str, message: bytes, signature: str) -> bool:
    raw_key, raw_sig = decode(key, 32), decode(signature, 64)
    if raw_key is None or raw_sig is None:
        return False
    try:
        Ed25519PublicKey.from_public_bytes(raw_key).verify(raw_sig, message)
    except (InvalidSignature, ValueError):
        return False
    return True


def login_transcript(
    role: str, node: str, node_key: str, gateway_key: str, node_nonce: str, gateway_nonce: str
) -> bytes:
    lines = [_DOMAIN, "login", role, node, node_key, gateway_key, node_nonce, gateway_nonce]
    return "\n".join(lines).encode()


def rotation_statement(role: str, node: str, old_key: str, new_key: str) -> bytes:
    return "\n".join([_DOMAIN, "rotate", role, node, old_key, new_key]).encode()


def verify_rotation(
    rotation: dict[str, str] | None, node: str, trusted: str, new_key: str
) -> bool:
    """Whether the key on file signed a handover to ``new_key``."""
    return (
        rotation is not None
        and rotation["key"] == trusted
        and verify(
            trusted, rotation_statement("node", node, trusted, new_key), rotation["signature"]
        )
    )


def pair_code(node: str, node_key: str, gateway_key: str) -> str:
    """The code a person compares on both screens. It covers both keys."""
    digest = hashlib.sha256(
        "\n".join([_DOMAIN, "pair", node, node_key, gateway_key]).encode()
    ).digest()
    bits = int.from_bytes(digest, "big")
    text = "".join(_CROCKFORD[(bits >> (256 - 5 * (i + 1))) & 31] for i in range(20))
    return "-".join(text[i : i + 4] for i in range(0, 20, 4))


# ------------------------------------------------------------------ frames


@lru_cache(maxsize=1)
def _registry() -> tuple[Registry, dict[str, str]]:
    registry: Registry = Registry()
    for path in sorted(_PROTOS.rglob("*.schema.json")):
        schema = json.loads(path.read_text(encoding="utf-8"))
        registry = registry.with_resource(schema["$id"], Resource.from_contents(schema))
    listing = json.loads((_PROTOS / "registry.json").read_text(encoding="utf-8"))
    return registry, {name: m["direction"] for name, m in listing["messages"].items()}


@lru_cache(maxsize=1)
def _frame_validator() -> Draft202012Validator:
    registry, _ = _registry()
    ref = {"$ref": "https://sarathy.local/schemas/messages.schema.json"}
    return Draft202012Validator(ref, registry=registry)


def build_frame(kind: str, node: str, payload: dict[str, Any]) -> str:
    frame = {
        "v": VERSION,
        "type": kind,
        "id": encode(secrets.token_bytes(12)),
        "node": node,
        "ts": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "payload": payload,
    }
    _check(frame, "gateway->sc")
    return json.dumps(frame, ensure_ascii=False)


def parse_frame(raw: str) -> dict[str, Any]:
    """Parse one message from a node, refusing anything a node may not send."""
    try:
        frame = json.loads(raw)
    except (ValueError, RecursionError) as e:
        raise ProtocolError("not JSON") from e
    _check(frame, "sc->gateway")
    return frame


def _check(frame: Any, direction: str) -> None:
    try:
        error = next(_frame_validator().iter_errors(frame), None)
    except RecursionError as e:
        raise ProtocolError("nested too deeply") from e
    if error is not None:
        raise ProtocolError(f"invalid message: {error.message[:200]}")
    if _registry()[1].get(frame["type"]) != direction:
        raise ProtocolError(f"{frame['type']} is not allowed in this direction")


# A tool's input schema comes from the client. Its patterns are skipped because a
# hostile one could stall the gateway, and refs are never fetched. The client
# checks the input in full anyway.
_InputValidator = extend(
    Draft202012Validator, {"pattern": None, "patternProperties": None, "format": None}
)


def input_error(schema: dict[str, Any], value: dict[str, Any]) -> str | None:
    """Check input early for a faster, clearer error. The client still decides."""
    try:
        errors = _InputValidator(schema, registry=Registry()).iter_errors(value)
        error = next(errors, None)
    except Exception:  # a schema this end cannot use is the client's to judge
        return None
    if error is None:
        return None
    where = ".".join(str(p) for p in error.absolute_path)
    return f"{where}: {error.message[:300]}" if where else error.message[:300]
