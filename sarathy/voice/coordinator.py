"""VoiceCoordinator: /ws/voice sessions, TTS queue, agent bridge."""

from __future__ import annotations

import asyncio
import re
import time
from typing import TYPE_CHECKING, Any

import aiohttp
import aiohttp.web as web
from loguru import logger

from sarathy.bus.events import InboundMessage, OutboundMessage
from sarathy.voice.shruti_engine import ShrutiEngine
from sarathy.voice.stt_config import DEFAULT_STT_MODEL_ID, normalize_stt_model_id
from sarathy.voice.utterance_gate import utterance_passes_gate
from sarathy.voice.voice_session import (
    SttMode,
    VoiceSession,
    VoiceState,
    session_key,
)
from sarathy.voice.woof_engine import WoofEngine
from sarathy.voice.ws_voice import parse_control, send_json

if TYPE_CHECKING:
    from sarathy.channels.dashboard.server import DashboardChannel

_FILLER = "One moment, sir."
_AUDIO_QUEUE_MAX = 32
# A streamed answer ends mid-sentence most of the time. The last sentence is safe
# to speak once it has its closing mark; after a digit the dot may be a decimal.
_SENTENCE_CLOSED_RE = re.compile(r"(?<!\d)[.!?…][\"')\]*_]*\s*$")
# 25 s of 16 kHz mono int16 — Shruti accepts 30 s per call, so leave headroom.
_MAX_UTTERANCE_BYTES = 16_000 * 2 * 25
# How often the live partial is refreshed while the user is still speaking.
_PARTIAL_INTERVAL_S = 0.7
# The page tells us when the user pauses, by loudness. A noisy room or a phone that
# boosts quiet sound can hide that pause, so the words decide too: once this much more
# sound has added none, the sentence is over.
_NO_NEW_WORDS_BYTES = int(16_000 * 2 * 1.6)


def _words(text: str) -> list[str]:
    """The words alone: a transcript's commas and capitals change while nobody speaks."""
    return re.findall(r"\w+", text.lower())


class VoiceCoordinator:
    def __init__(self, channel: DashboardChannel):
        self.channel = channel
        self.woof = WoofEngine.singleton()
        self.shruti = ShrutiEngine()
        self.session = VoiceSession()
        self._ws: web.WebSocketResponse | None = None
        self._device_id: str | None = None
        self._spoken: list[str] = []
        self._spoken_sentence_seq = 0
        self._tool_filler_spoken = False
        # Goes up when speech is cancelled, so audio made before that is dropped.
        self._speech_epoch = 0
        # From the user's utterance until its answer is complete.
        self._turn_active = False
        self._answer_segments: list[str] = []
        self._audio_queue: asyncio.Queue[tuple[int, bytes]] = asyncio.Queue(
            maxsize=_AUDIO_QUEUE_MAX
        )
        self._audio_worker: asyncio.Task | None = None
        self._turn_accumulated = ""
        self._server_stt_buffer = ""
        self._server_stt_pcm = bytearray()
        self._last_partial_ts = 0.0
        self._user_speaking = False
        # Sound received in this utterance, and how much of it the last new word took.
        self._heard_bytes = 0
        self._words_at_bytes = 0

    def is_live_for(self, msg: OutboundMessage) -> bool:
        if not self.session.is_live or not self.session.session_id:
            return False
        if msg.channel != "voice":
            return False
        return msg.chat_id == self.session.session_id

    async def handle_outbound(self, msg: OutboundMessage) -> None:
        if not self.is_live_for(msg) or self._ws is None or self._ws.closed:
            return
        meta = msg.metadata or {}
        if meta.get("_turn_state"):
            return
        if meta.get("_tool_hint"):
            tool = meta.get("tool_name") or meta.get("tool") or "tool"
            await send_json(self._ws, "tool", name=tool, hint=(msg.content or "")[:200])
            if self._turn_active and not self._tool_filler_spoken:
                self._tool_filler_spoken = True
                await self._speak_text(_FILLER)
            return
        if meta.get("_thinking"):
            if not self._turn_active:
                return
            await send_json(self._ws, "state", state="thinking")
            return
        # Frames of a turn the user talked over keep arriving for a moment. So does the
        # "Stopped" notice, which must not pass for the answer to the next question.
        if not self._turn_active or meta.get("_stopped"):
            return
        text = msg.content or ""
        if meta.get("_progress"):
            await self._show_answer(text)
            await self._speak_answer(text, complete=bool(meta.get("_seal")))
            return
        # The end of the turn, or a message sent with the message tool, which
        # replaces the final reply and carries no flag of its own.
        epoch = self._speech_epoch
        await self._show_answer(text)
        await self._speak_answer(text, complete=True)
        if epoch != self._speech_epoch or self._ws is None or self._ws.closed:
            return
        self._turn_active = False
        await send_json(self._ws, "done", turn_id=meta.get("turn_id") or "")
        await send_json(self._ws, "state", state="listening")
        self._reset_turn_tts_state()

    async def _show_answer(self, text: str) -> None:
        """Send the whole answer so far; a turn can write several pieces of prose."""
        if not text.strip():
            return
        previous = self._turn_accumulated
        if previous and not text.startswith(previous) and not previous.startswith(text.rstrip()):
            self._answer_segments.append(previous)
        self._turn_accumulated = text
        shown = "\n\n".join([*self._answer_segments, text])
        delta = text[len(previous) :] if text.startswith(previous) else text
        await send_json(self._ws, "text", delta=delta, text=shown)

    async def _ensure_woof(self, where: str) -> bool:
        if self.woof.loaded:
            return True
        if self._ws is None or self._ws.closed:
            return False
        await send_json(
            self._ws,
            "error",
            code="tts_unavailable",
            message=f"Speech engine is not loaded ({where})",
            recoverable=True,
        )
        return False

    async def _speak_answer(self, text: str, *, complete: bool) -> None:
        """Speak every sentence of ``text`` that is finished and not yet spoken."""
        if not text.strip() or not await self._ensure_woof("speak_answer"):
            return
        sentences = self.woof.sentences_from_answer(text)
        if not complete and sentences and not _SENTENCE_CLOSED_RE.search(text):
            sentences = sentences[:-1]
        await self._speak([s for s in sentences if s not in self._spoken])

    async def _speak_text(self, text: str) -> None:
        if await self._ensure_woof("speak_text"):
            await self._speak(self.woof.sentences_from_answer(text))

    async def _speak(self, sentences: list[str]) -> None:
        epoch = self._speech_epoch
        for sentence in sentences:
            pcm = await asyncio.to_thread(self.woof.synthesize_sentence_pcm, sentence)
            if epoch != self._speech_epoch or self._ws is None or self._ws.closed:
                return
            self._spoken.append(sentence)
            self._spoken_sentence_seq += 1
            await self._audio_queue.put((epoch, pcm))
            await send_json(self._ws, "sentence_end", seq=self._spoken_sentence_seq)

    async def _audio_sender(self) -> None:
        ws = self._ws
        if ws is None:
            return
        try:
            while not ws.closed:
                epoch, pcm = await self._audio_queue.get()
                if epoch != self._speech_epoch:
                    continue
                await send_json(ws, "state", state="speaking")
                await ws.send_bytes(pcm)
        except asyncio.CancelledError:
            pass
        except Exception as e:
            logger.debug("voice audio sender stopped: {}", e)

    def _reset_turn_tts_state(self) -> None:
        self._spoken = []
        self._spoken_sentence_seq = 0
        self._tool_filler_spoken = False
        self._turn_accumulated = ""
        self._answer_segments = []

    async def _ws_voice_handler(self, request: web.Request) -> web.WebSocketResponse:
        ws = web.WebSocketResponse(heartbeat=30)
        await ws.prepare(request)
        token = request.query.get("token", "") or self.channel._extract_token(request) or ""
        device_id = request.get("device_id") or (
            self.channel._registry.validate(token) if token else None
        )
        if not device_id:
            await ws.close()
            return ws

        if self._ws is not None and not self._ws.closed:
            await self._ws.close()
        self._ws = ws
        self._device_id = device_id
        if self._audio_worker:
            self._audio_worker.cancel()
        self._audio_worker = asyncio.create_task(self._audio_sender())

        try:
            async for msg in ws:
                if msg.type == aiohttp.WSMsgType.TEXT:
                    await self._on_control(ws, msg.data)
                elif msg.type == aiohttp.WSMsgType.BINARY:
                    await self._on_audio(ws, msg.data)
                elif msg.type == aiohttp.WSMsgType.ERROR:
                    break
        finally:
            # Only for the connection in use: a page that reconnected already has
            # its own, and reaping on behalf of the old one would end it.
            if self._ws is ws:
                self.session.schedule_reaper(self._reap_session)
                if self._audio_worker:
                    self._audio_worker.cancel()
                self._ws = None

        return ws

    async def _reap_session(self) -> None:
        await self._end_session("reaper")

    async def _on_control(self, ws: web.WebSocketResponse, raw: str) -> None:
        ftype, payload = parse_control(raw)
        if ftype == "hello":
            await send_json(ws, "state", state=self.session.state.value)
            return
        if ftype == "start":
            await self._handle_start(ws, payload)
            return
        if ftype == "cancel":
            await self._end_session(payload.get("reason") or "cancel")
            return
        if ftype == "speech_start":
            # A noise while the answer is being worked out must not silence it; words
            # do, once there are any. Talking over the answer sends `stop_turn` first.
            if not self._turn_active:
                await self._cancel_tts()
            self._user_speaking = True
            self._server_stt_pcm = bytearray()
            self._server_stt_buffer = ""
            self._last_partial_ts = 0.0
            self._heard_bytes = 0
            self._words_at_bytes = 0
            await self._send_waiting(ws)
            return
        if ftype == "mic":
            self._log_microphone(payload)
            return
        if ftype == "speech_end":
            # Already sent, because the words had stopped.
            if not self._user_speaking:
                return
            self._user_speaking = False
            if self.session.stt_mode == SttMode.SERVER_STT:
                # Transcribe the whole utterance once. Per-chunk transcription
                # both loses context and overwrites the buffer, so the final
                # text ended up being only the last 0.5 s of speech.
                pcm = bytes(self._server_stt_pcm)
                shown = self._server_stt_buffer
                self._server_stt_pcm = bytearray()
                self._server_stt_buffer = ""
                self._last_partial_ts = 0.0
                # Words already on the user's screen are never dropped: the pause at
                # the end can make a quiet sentence look like silence as a whole.
                if not shown and not utterance_passes_gate(pcm):
                    logger.info("voice: {:.1f} s of sound ignored (too quiet)", len(pcm) / 32_000)
                    await self._send_waiting(ws)
                    return
                text = await self._transcribe_pcm(pcm) or shown
                if text:
                    await self._finish_utterance(ws, text, "pause")
                else:
                    logger.info("voice: {:.1f} s of sound ignored (no words)", len(pcm) / 32_000)
                    await self._send_waiting(ws)
            return
        if ftype == "stop_turn":
            was_active = self._turn_active
            self._turn_active = False
            await self._cancel_tts()
            # An answer that is complete only has to stop being spoken.
            if was_active:
                await self._publish_stop()
            return
        if ftype == "partial" and self.session.stt_mode == SttMode.CLIENT_STT:
            text = str(payload.get("text") or "")
            is_final = bool(payload.get("is_final"))
            await send_json(ws, "partial", text=text, is_final=is_final)
            if is_final and text.strip():
                await self._submit_utterance(text.strip())
            return

    async def _handle_start(self, ws: web.WebSocketResponse, payload: dict[str, Any]) -> None:
        # A reloaded page, or one whose connection dropped, starts over at once
        # instead of being told for 30 seconds that its old session is active.
        if self.session.state != VoiceState.IDLE:
            await self._end_session("restart", notify=False)
        self._turn_active = False
        await self._cancel_tts()
        mode = str(payload.get("mode") or payload.get("stt_mode") or SttMode.SERVER_STT.value)
        try:
            self.session.stt_mode = SttMode(mode)
        except ValueError:
            self.session.stt_mode = SttMode.SERVER_STT
        self.session.voice = str(payload.get("voice") or "juno")
        stt = normalize_stt_model_id(str(payload.get("stt") or DEFAULT_STT_MODEL_ID))
        self.session.stt_model = stt
        self.shruti.configure(stt)
        self.session.make_session_id()

        async def emit_prep(step: str, status: str, ms: int | None) -> None:
            body: dict[str, Any] = {"step": step, "status": status}
            if ms is not None:
                body["ms"] = ms
            await send_json(ws, "prep", **body)

        async def load_tts() -> None:
            await asyncio.to_thread(self.woof.load)

        async def load_stt() -> None:
            await asyncio.to_thread(self.shruti.load)

        async def open_audio() -> None:
            await asyncio.sleep(0)

        try:
            ready = await self.session.run_prep(
                emit_prep,
                load_tts=load_tts,
                load_stt=load_stt if self.session.stt_mode == SttMode.SERVER_STT else None,
                open_audio=open_audio,
            )
        except Exception as e:
            logger.warning("voice prep failed: {}", e)
            await send_json(
                ws,
                "error",
                code="prep_failed",
                message=str(e),
                recoverable=True,
            )
            await self._end_session("error")
            return

        await send_json(ws, "ready", **ready)
        await send_json(ws, "state", state="listening")

    async def _on_audio(self, ws: web.WebSocketResponse, pcm: bytes) -> None:
        if not self.session.is_live or self.session.stt_mode != SttMode.SERVER_STT:
            return
        if not self._user_speaking:
            return
        if not self.shruti.loaded:
            return
        # Accumulate the utterance; Shruti takes up to 30 s per call, so cap at
        # 25 s (16 kHz mono int16 = 32 000 bytes/s) and drop the oldest audio.
        self._server_stt_pcm.extend(pcm)
        self._heard_bytes += len(pcm)
        cap = _MAX_UTTERANCE_BYTES
        if len(self._server_stt_pcm) > cap:
            del self._server_stt_pcm[: len(self._server_stt_pcm) - cap]

        # Live partial for the UI, throttled — transcribing every 0.5 s chunk
        # throws away context and costs a forward pass per chunk.
        if time.monotonic() - self._last_partial_ts < _PARTIAL_INTERVAL_S:
            return
        pcm = bytes(self._server_stt_pcm)
        if not utterance_passes_gate(pcm):
            return
        text = await self._transcribe_pcm(pcm)
        # Counted from the end, or a slow machine would do nothing but partials.
        self._last_partial_ts = time.monotonic()
        if not text:
            return
        if _words(text) != _words(self._server_stt_buffer):
            self._words_at_bytes = self._heard_bytes
        self._server_stt_buffer = text
        if self._heard_bytes - self._words_at_bytes >= _NO_NEW_WORDS_BYTES:
            self._user_speaking = False
            self._server_stt_pcm = bytearray()
            self._server_stt_buffer = ""
            await self._finish_utterance(ws, text, "no new words")
            return
        await send_json(ws, "partial", text=text, is_final=False)

    async def _finish_utterance(self, ws: web.WebSocketResponse, text: str, why: str) -> None:
        logger.info("voice: sentence of {} characters sent ({})", len(text), why)
        await send_json(ws, "partial", text=text, is_final=True)
        await self._cancel_tts()
        await self._submit_utterance(text)

    async def _send_waiting(self, ws: web.WebSocketResponse) -> None:
        state = "thinking" if self._turn_active else "listening"
        await send_json(ws, "state", state=state)

    @staticmethod
    def _log_microphone(payload: dict[str, Any]) -> None:
        """What the page's microphone hears while it waits, to tell why it hears nothing."""
        try:
            loudest, room, needs = (float(payload[k]) for k in ("loudest", "room", "needs"))
            reopened = int(payload.get("reopened") or 0)
        except (KeyError, TypeError, ValueError):
            return
        logger.info(
            "voice: waiting for speech (loudest {:.4f}, room {:.4f}, needs {:.4f}, "
            "microphone reopened {}x)",
            loudest,
            room,
            needs,
            reopened,
        )

    async def _transcribe_pcm(self, pcm: bytes) -> str:
        if not pcm:
            return ""
        try:
            text = await asyncio.to_thread(self.shruti.transcribe_pcm16_16k, pcm)
        except Exception as e:
            logger.warning("voice: speech recognition failed: {}", e)
            if self._ws is not None and not self._ws.closed:
                await send_json(
                    self._ws,
                    "error",
                    code="stt_failed",
                    message="Sarathy could not make out the audio. The gateway log has the reason.",
                    recoverable=True,
                )
            return ""
        return (text or "").strip()

    async def _transcribe_server_buffer(self) -> str:
        """Transcribe the accumulated utterance PCM (may be empty)."""
        return await self._transcribe_pcm(bytes(self._server_stt_pcm))

    async def _submit_utterance(self, text: str) -> None:
        if not self.session.is_live or not self._device_id:
            return
        self._turn_active = True
        self._reset_turn_tts_state()
        await send_json(self._ws, "state", state="thinking")
        meta = {
            "voice_session": True,
            "device_id": self._device_id,
            "voice_mode": "dashboard",
        }
        inbound = InboundMessage(
            channel="voice",
            sender_id=f"dashboard:{self._device_id}",
            chat_id=self.session.session_id,
            content=text,
            media=[],
            metadata=meta,
            session_key_override=session_key(self.session.session_id),
        )
        await self.channel.bus.publish_inbound(inbound)

    async def _publish_stop(self) -> None:
        if not self.session.is_live or not self._device_id:
            return
        inbound = InboundMessage(
            channel="voice",
            sender_id=f"dashboard:{self._device_id}",
            chat_id=self.session.session_id,
            content="/stop",
            media=[],
            metadata={"device_id": self._device_id},
            session_key_override=session_key(self.session.session_id),
        )
        await self.channel.bus.publish_inbound(inbound)

    async def _cancel_tts(self) -> None:
        self._speech_epoch += 1
        while not self._audio_queue.empty():
            try:
                self._audio_queue.get_nowait()
            except asyncio.QueueEmpty:
                break
        self._reset_turn_tts_state()

    async def _end_session(self, reason: str, *, notify: bool = True) -> None:
        sid = self.session.session_id

        async def unload() -> None:
            await asyncio.to_thread(self.woof.unload)
            await asyncio.to_thread(self.shruti.unload)

        self._turn_active = False
        await self.session.teardown(unload)
        if notify and self._ws and not self._ws.closed:
            await send_json(
                self._ws,
                "ended",
                session_id=sid,
                reason=reason,
            )
            await send_json(self._ws, "state", state="idle")

    async def shutdown(self) -> None:
        self.session.cancel_reaper()
        await self._end_session("shutdown")
