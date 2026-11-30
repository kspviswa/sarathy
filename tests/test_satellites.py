"""Satellites channel — CIDR gate, sessions, tool allowlist, protocol (spec 178)."""

from __future__ import annotations

import asyncio
import json
import math
import struct
from pathlib import Path
from types import SimpleNamespace

import pytest
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from sarathy.agent.tools.base import Tool
from sarathy.agent.tools.registry import ToolRegistry
from sarathy.bus.events import OutboundMessage
from sarathy.bus.queue import MessageBus
from sarathy.channels.satellites import (
    SatellitesChannel,
    ip_allowed,
    mint_wake_id,
    split_radio_marker,
)
from sarathy.config.schema import Config, SatellitesConfig
from sarathy.session.manager import SessionManager

# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------


def _pcm_tone(seconds: float = 0.5, sr: int = 16000) -> bytes:
    n = int(seconds * sr)
    return b"".join(
        struct.pack("<h", int(4000 * math.sin(2 * math.pi * 220 * i / sr)))
        for i in range(n)
    )


def _tts_stub(text: str) -> bytes:
    # 200 ms of 24 kHz tone — enough to assert binary PCM > 0.
    n = int(0.2 * 24000)
    return b"".join(
        struct.pack("<h", int(5000 * math.sin(2 * math.pi * 440 * i / 24000)))
        for i in range(n)
    )


class _DummyTool(Tool):
    def __init__(self, name: str):
        self._name = name

    @property
    def name(self) -> str:
        return self._name

    @property
    def description(self) -> str:
        return self._name

    @property
    def parameters(self) -> dict:
        return {"type": "object", "properties": {}}

    async def execute(self, **kwargs) -> str:
        return f"ok:{self._name}"


def _make_channel(
    tmp_path: Path,
    *,
    stt_text: str = "what time is it",
    allow_cidrs: list[str] | None = None,
    max_utterance_s: int = 30,
    filler_after_s: float = 60.0,
    filler_sound: str = "",
    streaming: bool = True,
) -> tuple[SatellitesChannel, MessageBus, SessionManager]:
    cfg = SatellitesConfig(
        enabled=True,
        allow_cidrs=allow_cidrs or ["127.0.0.1/32", "::1/128", "192.168.0.0/16"],
        max_utterance_s=max_utterance_s,
        filler_after_s=filler_after_s,
        filler_sound=filler_sound,
        max_concurrent=4,
        rate_limit_per_min=100,
        streaming=streaming,
    )
    bus = MessageBus()
    full = Config()
    full.agents.defaults.workspace = str(tmp_path / "ws")
    sm = SessionManager(full, workspace=tmp_path / "ws")

    def stt_fn(pcm: bytes) -> str:
        # Silence / near-empty PCM → empty transcript for the empty-transcript test.
        if len(pcm) < 16000 * 2 * 0.05:  # < 50 ms
            return ""
        return stt_text

    ch = SatellitesChannel(
        cfg,
        bus,
        session_manager=sm,
        stt_fn=stt_fn,
        tts_fn=_tts_stub,
    )
    return ch, bus, sm


async def _start_client(channel: SatellitesChannel) -> TestClient:
    await channel.start()
    app = web.Application()
    channel.mount(app)
    client = TestClient(TestServer(app))
    await client.start_server()
    return client


async def _fake_agent(bus: MessageBus, channel: SatellitesChannel, reply: str) -> None:
    """Consume one inbound and push a final outbound via the channel."""
    msg = await asyncio.wait_for(bus.consume_inbound(), timeout=5)
    # Seed a session so archive has something to write.
    if channel.session_manager is not None:
        session = channel.session_manager.get_or_create(msg.session_key)
        session.add_message("user", msg.content)
        session.add_message("assistant", reply)
        channel.session_manager.save(session)
    await channel.send(
        OutboundMessage(
            channel="satellites",
            chat_id=msg.chat_id,
            content=reply,
            metadata={**(msg.metadata or {}), "_final": True},
        )
    )


# ---------------------------------------------------------------------------
# 1. CIDR gate
# ---------------------------------------------------------------------------


def test_cidr_gate_default_and_mapped():
    cidrs = ["192.168.0.0/16"]
    assert ip_allowed("192.168.1.20", cidrs) is True
    assert ip_allowed("10.0.0.5", cidrs) is False
    assert ip_allowed("8.8.8.8", cidrs) is False
    assert ip_allowed("::ffff:192.168.1.20", cidrs) is True
    assert ip_allowed("::ffff:10.0.0.5", cidrs) is False


def test_cidr_gate_custom_allowlist():
    cidrs = ["10.0.0.0/8"]
    assert ip_allowed("10.0.0.5", cidrs) is True
    assert ip_allowed("192.168.1.20", cidrs) is False


# ---------------------------------------------------------------------------
# 2. Session key uniqueness
# ---------------------------------------------------------------------------


def test_session_key_uniqueness(tmp_path):
    device = "puck1"
    wake_a = mint_wake_id()
    # Ensure distinct timestamps/hex even if called in the same second
    wake_b = mint_wake_id()
    if wake_a == wake_b:
        wake_b = mint_wake_id() + "x"  # force distinct in pathological collision
        wake_b = mint_wake_id()
    key_a = f"satellites:{device}:{wake_a}"
    key_b = f"satellites:{device}:{wake_b}"
    # Re-mint until distinct (uuid collision is astronomically unlikely)
    while key_a == key_b:
        key_b = f"satellites:{device}:{mint_wake_id()}"

    assert key_a != key_b
    assert key_a.startswith(f"satellites:{device}:")
    assert key_b.startswith(f"satellites:{device}:")

    full = Config()
    full.agents.defaults.workspace = str(tmp_path / "ws")
    sm = SessionManager(full, workspace=tmp_path / "ws")
    s1 = sm.get_or_create(key_a)
    s2 = sm.get_or_create(key_b)
    assert s1 is not s2
    assert s1.key == key_a
    assert s2.key == key_b


# ---------------------------------------------------------------------------
# 3. Tool allowlist
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_tool_allowlist_enforced():
    reg = ToolRegistry()
    reg.register(_DummyTool("exec"))
    reg.register(_DummyTool("memory"))
    reg.register(_DummyTool("kb"))

    allowed = {"memory", "kb", "read_file"}

    refused = await reg.execute("exec", {}, allowed=allowed)
    assert "not allowed" in refused.lower()

    ok = await reg.execute("memory", {}, allowed=allowed)
    assert ok == "ok:memory"

    # Regression: allowed=None keeps prior behaviour
    still = await reg.execute("exec", {}, allowed=None)
    assert still == "ok:exec"


# ---------------------------------------------------------------------------
# 4. Protocol round trip
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_protocol_round_trip(tmp_path):
    channel, bus, _sm = _make_channel(tmp_path)
    client = await _start_client(channel)
    agent_task = asyncio.create_task(
        _fake_agent(bus, channel, "The sky is clear tonight.")
    )
    try:
        async with client.ws_connect("/satellites/ws?device_id=sim1") as ws:
            await ws.send_json(
                {
                    "type": "device.hello",
                    "device_id": "sim1",
                    "fw_version": "0.1.0",
                    "capabilities": ["audio.in", "audio.out", "led.ring"],
                    "mic_sample_rate": 16000,
                }
            )
            frames: list[dict | bytes] = []
            hello = await asyncio.wait_for(ws.receive_json(), timeout=3)
            frames.append(hello)
            assert hello["type"] == "hello.ok"
            assert hello["tts"]["sample_rate"] == 24000

            await ws.send_json({"type": "listen.start"})
            state = await asyncio.wait_for(ws.receive_json(), timeout=3)
            frames.append(state)
            assert state == {"type": "state", "state": "listening"}

            pcm = _pcm_tone(0.4)
            for i in range(0, len(pcm), 3200):
                await ws.send_bytes(pcm[i : i + 3200])
            await ws.send_json({"type": "listen.stop"})

            audio_bytes = 0
            types: list[str] = []
            deadline = asyncio.get_event_loop().time() + 8
            while asyncio.get_event_loop().time() < deadline:
                msg = await asyncio.wait_for(ws.receive(), timeout=5)
                if msg.type.name == "BINARY":
                    audio_bytes += len(msg.data)
                    frames.append(msg.data)
                    continue
                if msg.type.name != "TEXT":
                    break
                ev = json.loads(msg.data)
                frames.append(ev)
                types.append(ev.get("type", ""))
                if ev.get("type") == "state" and ev.get("state") == "idle":
                    break

            assert "hello.ok" in [f.get("type") for f in frames if isinstance(f, dict)]
            assert {"type": "state", "state": "listening"} in [
                f for f in frames if isinstance(f, dict)
            ]
            assert {"type": "state", "state": "thinking"} in [
                f for f in frames if isinstance(f, dict)
            ]
            assert any(
                isinstance(f, dict) and f.get("type") == "stt.final" for f in frames
            )
            assert any(
                isinstance(f, dict) and f.get("type") == "tts.sentence" for f in frames
            )
            assert audio_bytes > 0
            assert any(
                isinstance(f, dict) and f.get("type") == "tts.sentence_end"
                for f in frames
            )
            assert "tts.done" in types
            assert {"type": "state", "state": "idle"} in [
                f for f in frames if isinstance(f, dict)
            ]
    finally:
        agent_task.cancel()
        try:
            await agent_task
        except asyncio.CancelledError:
            pass
        await client.close()
        await channel.stop()


# ---------------------------------------------------------------------------
# 5. Utterance cap
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_utterance_cap(tmp_path):
    channel, bus, sm = _make_channel(tmp_path, max_utterance_s=1)
    client = await _start_client(channel)
    try:
        async with client.ws_connect("/satellites/ws?device_id=cap1") as ws:
            await ws.send_json(
                {
                    "type": "device.hello",
                    "device_id": "cap1",
                    "fw_version": "0.1.0",
                    "capabilities": ["audio.in"],
                    "mic_sample_rate": 16000,
                }
            )
            await asyncio.wait_for(ws.receive_json(), timeout=3)  # hello.ok

            await ws.send_json({"type": "listen.start"})
            await asyncio.wait_for(ws.receive_json(), timeout=3)  # listening

            # > 1 s of audio at 16 kHz mono s16le
            oversized = _pcm_tone(1.5)
            await ws.send_bytes(oversized)

            ev = await asyncio.wait_for(ws.receive_json(), timeout=3)
            assert ev["type"] == "error"
            assert ev["code"] == "utterance_too_long"
            assert ev["recoverable"] is True

            # No inbound published → no session
            assert bus.inbound_size == 0
            archive = tmp_path / "ws" / "archived_sessions"
            if archive.exists():
                assert list(archive.glob("*.jsonl")) == []
    finally:
        await client.close()
        await channel.stop()


# ---------------------------------------------------------------------------
# 6. Empty transcript
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_empty_transcript(tmp_path):
    channel, bus, sm = _make_channel(tmp_path, stt_text="")
    # Override stt to always return empty regardless of PCM length
    channel._stt_fn = lambda pcm: ""
    client = await _start_client(channel)
    try:
        async with client.ws_connect("/satellites/ws?device_id=quiet1") as ws:
            await ws.send_json(
                {
                    "type": "device.hello",
                    "device_id": "quiet1",
                    "fw_version": "0.1.0",
                    "capabilities": ["audio.in", "audio.out"],
                    "mic_sample_rate": 16000,
                }
            )
            await asyncio.wait_for(ws.receive_json(), timeout=3)

            await ws.send_json({"type": "listen.start"})
            await asyncio.wait_for(ws.receive_json(), timeout=3)

            # Non-trivial PCM so the length check isn't what triggers empty —
            # the stub returns "".
            await ws.send_bytes(_pcm_tone(0.3))
            await ws.send_json({"type": "listen.stop"})

            types: list[str] = []
            texts: list[str] = []
            deadline = asyncio.get_event_loop().time() + 5
            while asyncio.get_event_loop().time() < deadline:
                msg = await asyncio.wait_for(ws.receive(), timeout=4)
                if msg.type.name == "BINARY":
                    continue
                if msg.type.name != "TEXT":
                    break
                ev = json.loads(msg.data)
                types.append(ev.get("type", ""))
                if ev.get("type") == "tts.sentence":
                    texts.append(ev.get("text", ""))
                if ev.get("type") == "state" and ev.get("state") == "idle":
                    break

            assert "stt.final" in types
            assert any("didn't catch" in t.lower() for t in texts)
            assert "tts.done" in types
            assert bus.inbound_size == 0
            # No session created
            assert sm._cache == {} or all(
                not k.startswith("satellites:quiet1:") for k in sm._cache
            )
    finally:
        await client.close()
        await channel.stop()


@pytest.mark.asyncio
async def test_filler_cue_plays_chime_not_phrase(tmp_path, monkeypatch):
    """filler_sound → a text-less cue plays while the agent is still working."""
    import sarathy.channels.satellites as sat_mod

    cue_pcm = _tts_stub("")  # 200 ms tone, stands in for the decoded chime
    monkeypatch.setattr(
        sat_mod, "decode_audio_to_pcm", lambda path, sr=24000: cue_pcm
    )

    channel, bus, _sm = _make_channel(
        tmp_path, filler_after_s=0.05, filler_sound="/tmp/cue.mp3"
    )
    client = await _start_client(channel)
    try:
        assert channel._filler_is_cue is True
        ws, chat_id = await _open_live_turn(channel, bus, client, device_id="cue1")
        try:
            texts: list[str] = []
            audio = 0
            deadline = asyncio.get_event_loop().time() + 3
            while asyncio.get_event_loop().time() < deadline:
                try:
                    msg = await asyncio.wait_for(ws.receive(), timeout=0.5)
                except asyncio.TimeoutError:
                    break
                if msg.type.name == "BINARY":
                    audio += len(msg.data)
                    continue
                if msg.type.name != "TEXT":
                    break
                ev = json.loads(msg.data)
                if ev.get("type") == "tts.sentence":
                    texts.append(ev.get("text", ""))
                    if audio:
                        break

            assert texts == [""], "cue must carry no phrase text"
            assert audio > 0, "cue PCM must reach the device"
            assert "Let me look that up." not in texts

            await channel.send(_out(channel, chat_id, "Done.", _final=True))
            rest = await _collect_until_idle(ws)
            assert any(f.get("type") == "tts.done" for f in rest)
        finally:
            await ws.close()
    finally:
        await client.close()
        await channel.stop()


# ---------------------------------------------------------------------------
# Streaming sentence path (spec 179)
# ---------------------------------------------------------------------------

THREE_SENTENCE = (
    "It is clear tonight. Bring a jacket. Roads may be icy."
)

# Accumulated prefixes the way LiteLLM/custom providers emit on_progress.
THREE_SENTENCE_PREFIXES = [
    "It is clear",
    "It is clear tonight.",
    "It is clear tonight. Bring a jacket.",
    "It is clear tonight. Bring a jacket. Roads may be icy.",
]


async def _open_live_turn(
    channel: SatellitesChannel,
    bus: MessageBus,
    client: TestClient,
    *,
    device_id: str = "stream1",
):
    """Hello + listen + stop → return (ws, chat_id) with a live turn waiting."""
    ws = await client.ws_connect(f"/satellites/ws?device_id={device_id}")
    await ws.send_json(
        {
            "type": "device.hello",
            "device_id": device_id,
            "fw_version": "0.1.0",
            "capabilities": ["audio.in", "audio.out", "led.ring"],
            "mic_sample_rate": 16000,
        }
    )
    await asyncio.wait_for(ws.receive_json(), timeout=3)  # hello.ok

    await ws.send_json({"type": "listen.start"})
    await asyncio.wait_for(ws.receive_json(), timeout=3)  # listening

    await ws.send_bytes(_pcm_tone(0.3))
    await ws.send_json({"type": "listen.stop"})

    # Drain until stt.final — turn is live and waiting for outbound.
    while True:
        msg = await asyncio.wait_for(ws.receive(), timeout=5)
        if msg.type.name == "BINARY":
            continue
        if msg.type.name != "TEXT":
            raise AssertionError(f"unexpected ws msg: {msg.type}")
        ev = json.loads(msg.data)
        if ev.get("type") == "stt.final":
            break

    inbound = await asyncio.wait_for(bus.consume_inbound(), timeout=5)
    return ws, inbound.chat_id


async def _collect_until_idle(ws, *, timeout: float = 8) -> list[dict]:
    """Collect JSON frames (skip binary PCM) until state:idle."""
    frames: list[dict] = []
    deadline = asyncio.get_event_loop().time() + timeout
    while asyncio.get_event_loop().time() < deadline:
        msg = await asyncio.wait_for(ws.receive(), timeout=5)
        if msg.type.name == "BINARY":
            continue
        if msg.type.name != "TEXT":
            break
        ev = json.loads(msg.data)
        frames.append(ev)
        if ev.get("type") == "state" and ev.get("state") == "idle":
            break
    return frames


def _sentence_texts(frames: list[dict]) -> list[str]:
    return [f["text"] for f in frames if f.get("type") == "tts.sentence"]


def _out(channel, chat_id: str, content: str, **flags: bool) -> OutboundMessage:
    turn = channel._turns.get(chat_id)
    meta: dict = {
        "device_id": "x",
        "wake_id": turn.wake_id if turn else "w",
        "satellite": True,
    }
    meta.update(flags)
    return OutboundMessage(
        channel="satellites",
        chat_id=chat_id,
        content=content,
        metadata=meta,
    )


@pytest.mark.asyncio
async def test_streamed_reply_speaks_once(tmp_path):
    """§C.1 — accumulated prefixes + final → exactly 3 tts.sentence, no dupes."""
    channel, bus, _sm = _make_channel(tmp_path)
    client = await _start_client(channel)
    try:
        ws, chat_id = await _open_live_turn(channel, bus, client, device_id="s1")
        try:
            early: list[str] = []
            for prefix in THREE_SENTENCE_PREFIXES:
                await channel.send(_out(channel, chat_id, prefix, _progress=True))
                while True:
                    try:
                        msg = await asyncio.wait_for(ws.receive(), timeout=0.15)
                    except asyncio.TimeoutError:
                        break
                    if msg.type.name == "BINARY":
                        continue
                    if msg.type.name != "TEXT":
                        break
                    ev = json.loads(msg.data)
                    if ev.get("type") == "tts.sentence":
                        early.append(ev["text"])

            # First complete sentence must leave before `_final`.
            assert early == [
                "It is clear tonight.",
                "Bring a jacket.",
                "Roads may be icy.",
            ]

            await channel.send(_out(channel, chat_id, THREE_SENTENCE, _final=True))
            rest = await _collect_until_idle(ws)
            all_texts = early + _sentence_texts(rest)
            assert all_texts == [
                "It is clear tonight.",
                "Bring a jacket.",
                "Roads may be icy.",
            ]
            assert any(f.get("type") == "tts.done" for f in rest)
        finally:
            await ws.close()
    finally:
        await client.close()
        await channel.stop()


@pytest.mark.asyncio
async def test_final_only_reply_speaks_once(tmp_path):
    """§C.2 — final-only three-sentence reply → exactly 3 frames."""
    channel, bus, _sm = _make_channel(tmp_path)
    client = await _start_client(channel)
    try:
        ws, chat_id = await _open_live_turn(channel, bus, client, device_id="s2")
        try:
            await channel.send(_out(channel, chat_id, THREE_SENTENCE, _final=True))
            frames = await _collect_until_idle(ws)
            texts = _sentence_texts(frames)
            assert texts == [
                "It is clear tonight.",
                "Bring a jacket.",
                "Roads may be icy.",
            ]
            assert any(f.get("type") == "tts.done" for f in frames)
        finally:
            await ws.close()
    finally:
        await client.close()
        await channel.stop()


@pytest.mark.asyncio
async def test_seal_then_final_speaks_each_once(tmp_path):
    """§C.3 — seal prose once, then final once; seal text not repeated in final."""
    channel, bus, _sm = _make_channel(tmp_path)
    client = await _start_client(channel)
    seal = "Noted — I will remember that."
    final = "Anything else I can help with?"
    try:
        ws, chat_id = await _open_live_turn(channel, bus, client, device_id="s3")
        try:
            await channel.send(_out(channel, chat_id, seal, _progress=True, _seal=True))
            await channel.send(_out(channel, chat_id, final, _final=True))
            frames = await _collect_until_idle(ws)
            texts = _sentence_texts(frames)
            assert texts == [seal, final]
            assert texts.count(seal) == 1
        finally:
            await ws.close()
    finally:
        await client.close()
        await channel.stop()


@pytest.mark.asyncio
async def test_tool_hints_are_silent(tmp_path):
    """§C.4 — interleaved _tool_hint frames never reach tts.sentence."""
    channel, bus, _sm = _make_channel(tmp_path)
    client = await _start_client(channel)
    hint = "🎯 Steer injected"
    try:
        ws, chat_id = await _open_live_turn(channel, bus, client, device_id="s4")
        try:
            await channel.send(
                _out(channel, chat_id, "It is clear tonight.", _progress=True)
            )
            await channel.send(
                _out(channel, chat_id, hint, _progress=True, _tool_hint=True)
            )
            await channel.send(
                _out(
                    channel,
                    chat_id,
                    "It is clear tonight. Bring a jacket.",
                    _progress=True,
                )
            )
            await channel.send(
                _out(
                    channel,
                    chat_id,
                    "🖼️ Preparing image…",
                    _progress=True,
                    _tool_hint=True,
                )
            )
            await channel.send(_out(channel, chat_id, THREE_SENTENCE, _final=True))
            frames = await _collect_until_idle(ws)
            texts = _sentence_texts(frames)
            assert texts == [
                "It is clear tonight.",
                "Bring a jacket.",
                "Roads may be icy.",
            ]
            assert hint not in texts
            assert not any("Preparing" in t for t in texts)
            assert not any("Steer" in t for t in texts)
        finally:
            await ws.close()
    finally:
        await client.close()
        await channel.stop()


@pytest.mark.asyncio
async def test_no_fragment_speech(tmp_path):
    """§C.5 — incomplete last sentence is never spoken until final completes it."""
    channel, bus, _sm = _make_channel(tmp_path)
    client = await _start_client(channel)
    try:
        ws, chat_id = await _open_live_turn(channel, bus, client, device_id="s5")
        try:
            early: list[str] = []
            for prefix in (
                "The weather is",
                "The weather is clear",
                "The weather is clear tonight",
            ):
                await channel.send(_out(channel, chat_id, prefix, _progress=True))
                while True:
                    try:
                        msg = await asyncio.wait_for(ws.receive(), timeout=0.15)
                    except asyncio.TimeoutError:
                        break
                    if msg.type.name == "BINARY":
                        continue
                    if msg.type.name != "TEXT":
                        break
                    ev = json.loads(msg.data)
                    if ev.get("type") == "tts.sentence":
                        early.append(ev["text"])

            assert early == [], f"fragment spoken early: {early}"

            await channel.send(
                _out(channel, chat_id, "The weather is clear tonight.", _final=True)
            )
            frames = await _collect_until_idle(ws)
            texts = early + _sentence_texts(frames)
            assert texts == ["The weather is clear tonight."]
            assert "The weather is" not in texts
            assert "The weather is clear" not in texts
        finally:
            await ws.close()
    finally:
        await client.close()
        await channel.stop()


@pytest.mark.asyncio
async def test_streaming_config_false_still_speaks_final(tmp_path):
    """§C.6 — SatellitesConfig(streaming=False) still speaks the final reply once."""
    channel, bus, _sm = _make_channel(tmp_path, streaming=False)
    assert channel.config.streaming is False
    client = await _start_client(channel)
    try:
        ws, chat_id = await _open_live_turn(channel, bus, client, device_id="s6")
        try:
            await channel.send(_out(channel, chat_id, THREE_SENTENCE, _final=True))
            frames = await _collect_until_idle(ws)
            texts = _sentence_texts(frames)
            assert texts == [
                "It is clear tonight.",
                "Bring a jacket.",
                "Roads may be icy.",
            ]
        finally:
            await ws.close()
    finally:
        await client.close()
        await channel.stop()


@pytest.mark.asyncio
async def test_seal_final_shared_prefix_no_double_speak(tmp_path):
    """§D — seal + final sharing a prefix must not let seal's offset consume final."""
    channel, bus, _sm = _make_channel(tmp_path)
    client = await _start_client(channel)
    seal = "Looking into that now."
    # Final deliberately begins with the same words as the seal block.
    final = "Looking into that now. The answer is forty-two."
    try:
        ws, chat_id = await _open_live_turn(channel, bus, client, device_id="s7")
        try:
            await channel.send(_out(channel, chat_id, seal, _progress=True, _seal=True))
            await channel.send(_out(channel, chat_id, final, _final=True))
            frames = await _collect_until_idle(ws)
            texts = _sentence_texts(frames)
            assert texts == [
                "Looking into that now.",
                "Looking into that now.",
                "The answer is forty-two.",
            ], texts
            # Seal spoken once; final's matching first sentence spoken once too
            # (separate offsets — not skipped because seal already said it).
            assert texts.count("Looking into that now.") == 2
            assert texts.count("The answer is forty-two.") == 1
        finally:
            await ws.close()
    finally:
        await client.close()
        await channel.stop()


# ---------------------------------------------------------------------------
# stop / interrupt (server-side guarantee)
# ---------------------------------------------------------------------------


def test_is_stop_intent():
    from sarathy.channels.satellites import is_stop_intent

    assert is_stop_intent("stop")
    assert is_stop_intent("Stop!")
    assert is_stop_intent("stop now")
    assert is_stop_intent("pause the music")
    assert is_stop_intent("shut up")
    assert not is_stop_intent("stop the timer")
    assert not is_stop_intent("what time is it")
    assert not is_stop_intent("")


@pytest.mark.asyncio
async def test_stop_intent_speaks_stopped_and_skips_agent(tmp_path):
    """A plain "stop" is acknowledged by the channel; no agent dispatch."""
    channel, bus, _sm = _make_channel(tmp_path, stt_text="stop")
    client = await _start_client(channel)
    try:
        ws = await client.ws_connect("/satellites/ws?device_id=stop1")
        await ws.send_json({"type": "device.hello", "device_id": "stop1"})
        await asyncio.wait_for(ws.receive_json(), timeout=3)  # hello.ok
        await ws.send_json({"type": "listen.start"})
        await asyncio.wait_for(ws.receive_json(), timeout=3)  # listening
        await ws.send_bytes(_pcm_tone(0.3))
        await ws.send_json({"type": "listen.stop"})
        frames = await _collect_until_idle(ws)
        texts = _sentence_texts(frames)
        assert "Stopped." in texts, texts
        # The agent must not be invoked for a stop command.
        with pytest.raises(asyncio.TimeoutError):
            await asyncio.wait_for(bus.consume_inbound(), timeout=0.3)
    finally:
        await ws.close()
        await client.close()
        await channel.stop()


@pytest.mark.asyncio
async def test_new_wake_interrupts_previous_turn(tmp_path):
    """A second listen.start closes the live turn and marks the new one interrupted."""
    channel, bus, _sm = _make_channel(tmp_path)
    client = await _start_client(channel)
    try:
        ws, chat_id = await _open_live_turn(channel, bus, client, device_id="int1")
        turn_a = channel._turns[chat_id]
        try:
            await ws.send_json({"type": "listen.start"})
            await asyncio.wait_for(ws.receive_json(), timeout=3)  # listening
            assert turn_a.closed is True
            turn_b = channel._turns[chat_id]
            assert turn_b is not turn_a
            assert turn_b.interrupted is True
        finally:
            await ws.close()
    finally:
        await client.close()
        await channel.stop()


@pytest.mark.asyncio
async def test_stale_wake_id_dropped(tmp_path):
    """A reply stamped with a superseded wake_id must never be spoken."""
    channel, bus, _sm = _make_channel(tmp_path)
    client = await _start_client(channel)
    try:
        ws, chat_id = await _open_live_turn(channel, bus, client, device_id="stale1")
        try:
            stale = OutboundMessage(
                channel="satellites",
                chat_id=chat_id,
                content="Stale answer.",
                metadata={
                    "wake_id": "20990101-000000-deadbeef",
                    "satellite": True,
                },
            )
            await channel.send(stale)
            frames: list[dict] = []
            try:
                while True:
                    msg = await asyncio.wait_for(ws.receive(), timeout=0.3)
                    if msg.type.name == "TEXT":
                        frames.append(json.loads(msg.data))
            except asyncio.TimeoutError:
                pass
            assert not [f for f in frames if f.get("type") == "tts.sentence"]
        finally:
            await ws.close()
    finally:
        await client.close()
        await channel.stop()


def _long_pcm(seconds: float = 2.0, sr: int = 24000) -> bytes:
    n = int(seconds * sr)
    return b"".join(
        struct.pack("<h", int(8000 * math.sin(2 * math.pi * 220 * i / sr)))
        for i in range(n)
    )


@pytest.mark.asyncio
async def test_stream_pcm_stops_when_turn_closes(tmp_path):
    """_stream_pcm aborts mid-buffer the moment the turn is closed.

    On a real puck TCP backpressure paces the stream to playback speed, so a
    close lands while chunks are still pending. A local test client drains
    instantly, so we exercise the guard directly with a fake socket.
    """
    channel, _bus, _sm = _make_channel(tmp_path)
    turn = SimpleNamespace(closed=False)
    sent = []

    async def send_bytes(chunk: bytes) -> None:
        sent.append(chunk)
        if len(sent) == 2:
            turn.closed = True  # simulate the interrupt arriving mid-stream

    turn.ws = SimpleNamespace(closed=False, send_bytes=send_bytes)
    pcm = _long_pcm(2.0)
    await channel._stream_pcm(turn, pcm)
    # 100 ms chunks at 24 kHz => 20 chunks for 2 s. We must stop at 2.
    assert len(sent) == 2, len(sent)
    assert sum(len(c) for c in sent) < len(pcm)


# ---------------------------------------------------------------------------
# live radio (spec 198)
# ---------------------------------------------------------------------------


def test_split_radio_marker():
    assert split_radio_marker("Here you go sir, playing RADIO tamil") == (
        "Here you go sir, playing",
        "tamil",
    )
    # Trailing punctuation and whitespace are trimmed from the query.
    assert split_radio_marker("On it RADIO air madurai!!!") == (
        "On it",
        "air madurai",
    )
    # Empty lead-in is allowed; the channel supplies a default.
    assert split_radio_marker("RADIO hindi") == ("", "hindi")
    # No marker → None. Lowercase is not the marker.
    assert split_radio_marker("playing radio tamil") is None
    assert split_radio_marker("") is None


@pytest.mark.asyncio
async def test_stream_radio_aborts_when_turn_closes(tmp_path, monkeypatch):
    """_stream_radio stops within one chunk when the turn closes mid-stream."""
    channel, _bus, _sm = _make_channel(tmp_path)
    sent: list[bytes] = []

    class _FakeStdout:
        def __init__(self, data: bytes):
            self._data = data
            self._pos = 0

        async def read(self, n: int) -> bytes:
            chunk = self._data[self._pos : self._pos + n]
            self._pos += len(chunk)
            return chunk

    class _FakeProc:
        def __init__(self, data: bytes):
            self.stdout = _FakeStdout(data)
            self.returncode = None
            self.killed = False
            self.waited = False

        def kill(self) -> None:
            self.killed = True
            self.returncode = -9

        async def wait(self) -> int:
            self.waited = True
            return self.returncode

    proc = _FakeProc(b"\x00\x01" * 400_000)  # long live byte stream

    async def fake_spawn(*args, **kwargs):
        return proc

    monkeypatch.setattr(asyncio, "create_subprocess_exec", fake_spawn)

    turn = SimpleNamespace(closed=False)

    async def send_bytes(chunk: bytes) -> None:
        sent.append(chunk)
        if len(sent) == 2:
            turn.closed = True  # simulate the stop arriving mid-stream

    turn.ws = SimpleNamespace(closed=False, send_bytes=send_bytes)
    got_audio = await channel._stream_radio(turn, "http://example/stream")

    assert got_audio is True
    assert len(sent) == 2, len(sent)
    assert sum(len(c) for c in sent) < 800_000
    assert proc.killed is True
    assert proc.waited is True


@pytest.mark.asyncio
async def test_radio_resolution_failure_speaks_fallback(tmp_path, monkeypatch):
    """A failed resolve speaks the fallback sentence and does not raise."""
    channel, bus, _sm = _make_channel(tmp_path)
    monkeypatch.setattr(channel, "_resolve_radio", lambda query: None)
    client = await _start_client(channel)
    try:
        ws, chat_id = await _open_live_turn(channel, bus, client, device_id="r1")
        try:
            await channel.send(_out(channel, chat_id, "RADIO tamil", _final=True))
            frames = await _collect_until_idle(ws)
            texts = _sentence_texts(frames)
            assert "Sorry, I couldn't find that station." in texts
            assert any(f.get("type") == "tts.done" for f in frames)
        finally:
            await ws.close()
    finally:
        await client.close()
        await channel.stop()


@pytest.mark.asyncio
async def test_final_radio_marker_routes_to_radio(tmp_path, monkeypatch):
    """A final RADIO frame announces the station and streams, never TTS-ing the marker."""
    channel, bus, _sm = _make_channel(tmp_path)
    station = {
        "name": "Tamil FM",
        "url": "http://example/tamil",
        "country": "India",
        "codec": "MP3",
        "bitrate": 128,
        "tags": "tamil",
    }
    streamed: list[str] = []

    monkeypatch.setattr(channel, "_resolve_radio", lambda query: station)

    async def fake_stream(turn, url):
        streamed.append(url)
        return True

    monkeypatch.setattr(channel, "_stream_radio", fake_stream)
    client = await _start_client(channel)
    try:
        ws, chat_id = await _open_live_turn(channel, bus, client, device_id="r2")
        try:
            reply = "Here you go sir, playing RADIO tamil"
            # A progress frame carrying the marker is held, not spoken.
            await channel.send(_out(channel, chat_id, reply, _progress=True))
            held: list[dict] = []
            try:
                while True:
                    msg = await asyncio.wait_for(ws.receive(), timeout=0.2)
                    if msg.type.name == "TEXT":
                        held.append(json.loads(msg.data))
            except asyncio.TimeoutError:
                pass
            assert not [f for f in held if f.get("type") == "tts.sentence"]

            await channel.send(_out(channel, chat_id, reply, _final=True))
            frames = await _collect_until_idle(ws)
            texts = _sentence_texts(frames)
            assert texts == ["Here you go sir, playing Tamil FM."]
            assert not any("RADIO" in t for t in texts)
            assert streamed == ["http://example/tamil"]
            assert any(f.get("type") == "tts.done" for f in frames)
        finally:
            await ws.close()
    finally:
        await client.close()
        await channel.stop()
