"""Reject silence/noise before STT or agent submission (spec 174 §N1)."""

from __future__ import annotations

# 16 kHz mono int16 — minimum voiced duration before we call STT (~150 ms).
MIN_UTTERANCE_SAMPLES = 2400

# Mean RMS energy floor (0–1 scale on int16 samples).
MIN_UTTERANCE_RMS = 0.008


def pcm16_rms(pcm: bytes) -> float:
    import numpy as np  # as elsewhere in voice, loaded only when voice is used

    samples = np.frombuffer(pcm[: len(pcm) // 2 * 2], dtype="<i2")
    if samples.size == 0:
        return 0.0
    return float(np.sqrt(np.mean((samples / 32768.0) ** 2)))


def utterance_passes_gate(pcm: bytes) -> bool:
    """True when ``pcm`` looks like real speech, not silence/noise."""
    if len(pcm) < MIN_UTTERANCE_SAMPLES * 2:
        return False
    return pcm16_rms(pcm) >= MIN_UTTERANCE_RMS
