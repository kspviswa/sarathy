import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ReadingSection } from "@/components/ReadingSection";
import { sayLine } from "@/components/VoiceSession";
import { voiceBands } from "@/components/VoiceWaveform";
import { EnergyVad } from "@/lib/voice/vad";
import { VoiceCapture } from "@/lib/voice/capture";
import { VoiceEngine, microphoneError } from "@/lib/voice/voiceEngine";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Feeds `ms` of sound at one loudness, in the 20 ms blocks the microphone sends. */
function feed(vad: EnergyVad, ms: number, rms: number, playing = false) {
  for (let t = 0; t < ms; t += 20) vad.processRms(rms, playing);
}

function listen() {
  const heard: string[] = [];
  const vad = new EnergyVad({ now: () => 0 });
  vad.setHandlers({ onSpeech: (e) => heard.push(e), onBargeIn: () => heard.push("interrupt") });
  return { vad, heard };
}

describe("when you have finished speaking", () => {
  it("a pause between words does not cut the sentence in two", () => {
    const { vad, heard } = listen();
    feed(vad, 600, 0.1);
    feed(vad, 500, 0.001);
    feed(vad, 600, 0.1);
    expect(heard).toEqual(["speech_start"]);
    feed(vad, 900, 0.001);
    expect(heard).toEqual(["speech_start", "speech_end"]);
  });

  it("a steady fan does not count as speech, talking over it does", () => {
    const { vad, heard } = listen();
    feed(vad, 200, 0.008);
    feed(vad, 3000, 0.018);
    expect(heard).toEqual([]);
    feed(vad, 200, 0.12);
    expect(heard).toEqual(["speech_start"]);
  });

  it("the answer leaking into the microphone does not interrupt itself", () => {
    const { vad, heard } = listen();
    feed(vad, 2000, 0.03, true);
    expect(heard).toEqual([]);
    feed(vad, 600, 0.15, true);
    expect(heard).toEqual(["interrupt", "speech_start"]);
  });
});

describe("the waveform", () => {
  it("follows the sound: silence is flat, a voice is not", () => {
    expect(voiceBands(new Uint8Array(512), 47, 20)).toEqual(Array(20).fill(0));
    const voice = new Uint8Array(512).fill(200, 0, 12);
    const bands = voiceBands(voice, 47, 20);
    expect(bands[0]).toBeGreaterThan(0.5);
    expect(bands.at(-1)).toBe(0);
  });
});

describe("the microphone", () => {
  it("says a secure page is needed instead of failing silently", async () => {
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: undefined });
    await expect(new VoiceCapture().start()).rejects.toThrow(/https/);
  });

  it("is asked for within the tap, before anything is awaited", () => {
    const getUserMedia = vi.fn(() => new Promise(() => {}));
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia } });
    vi.stubGlobal("AudioContext", class { resume() { return Promise.resolve(); } close() { return Promise.resolve(); } });
    vi.stubGlobal("WebSocket", class { close() {} });
    const engine = new VoiceEngine();
    void engine.activate();
    expect(getUserMedia).toHaveBeenCalledOnce();
    void engine.teardown();
  });

  it("loads its helper from the root on the phone page too", async () => {
    const addModule = vi.fn(() => Promise.reject(new Error("stop here")));
    window.history.replaceState({}, "", "/dashboard/mobile");
    vi.stubGlobal("navigator", {
      ...navigator,
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) },
    });
    vi.stubGlobal("AudioContext", class {
      audioWorklet = { addModule };
      createMediaStreamSource() { return { connect() {} }; }
      createAnalyser() { return { connect() {} }; }
      resume() { return Promise.resolve(); }
      close() { return Promise.resolve(); }
    });
    await expect(new VoiceCapture().start()).rejects.toThrow(/could not load/);
    expect(addModule).toHaveBeenCalledWith(`${window.location.origin}/dashboard/voice-capture-processor.js`);
    window.history.replaceState({}, "", "/");
  });

  it("explains a refusal in plain words", () => {
    expect(microphoneError(new DOMException("x", "NotAllowedError")).message).toMatch(/Allow it/);
  });
});

describe("the transcript", () => {
  it("grows one line per turn and keeps earlier answers", () => {
    let lines = sayLine([], "you", "What", true);
    lines = sayLine(lines, "you", "What time is it?", false);
    lines = sayLine(lines, "sarathy", "It is", true);
    lines = sayLine(lines, "sarathy", "It is nine.", true);
    lines = sayLine(lines, "you", "Thanks", false);
    lines = sayLine(lines, "sarathy", "Sure.", true);
    expect(lines.map((l) => l.text)).toEqual(["What time is it?", "It is nine.", "Thanks", "Sure."]);
  });
});

describe("a job's long text", () => {
  it("opens over the whole window", async () => {
    render(<ReadingSection title="What was asked" content="The whole task" />);
    expect(screen.queryByText("The whole task")).toBeNull();
    screen.getByRole("button", { name: /full size/ }).click();
    expect(await screen.findByRole("dialog")).toHaveTextContent("The whole task");
  });
});
