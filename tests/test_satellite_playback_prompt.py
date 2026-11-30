"""The voice-satellite system prompt must teach the playback markers.

Regression for 2026-11-30: "play some Tamil radio" on the puck produced no
RADIO marker and the agent refused, because the marker protocol lived only in
a skill the agent did not open. The satellite addendum is always in context, so
the markers belong there too.
"""

from __future__ import annotations

from sarathy.agent.loop import SATELLITE_PROMPT_ADDENDUM


def test_addendum_names_both_markers() -> None:
    assert "MUSICPLAY" in SATELLITE_PROMPT_ADDENDUM
    assert "RADIO" in SATELLITE_PROMPT_ADDENDUM


def test_addendum_forbids_refusing_playback() -> None:
    lowered = SATELLITE_PROMPT_ADDENDUM.lower()
    assert "never" in lowered
    assert "speaker" in lowered


def test_addendum_keeps_screenless_rules() -> None:
    lowered = SATELLITE_PROMPT_ADDENDUM.lower()
    assert "no markdown" in lowered
    assert "screenless" in lowered
