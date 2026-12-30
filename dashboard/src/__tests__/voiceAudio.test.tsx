import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ReadingSection } from "@/components/ReadingSection";
import { VoiceSession, sayLine } from "@/components/VoiceSession";
import { voiceBands } from "@/components/VoiceWaveform";
import { EnergyVad } from "@/lib/voice/vad";
import { VoiceCapture } from "@/lib/voice/capture";
import { VoiceEngine, microphoneError, usesAppleDictation } from "@/lib/voice/voiceEngine";

vi.mock("@/lib/voice/chime", () => ({ playVoiceReadyChime: async () => {} }));

afterEach(() => {
  vi.useRealTimers();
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

  // An iPhone opens its microphone with a moment of zeros, then turns quiet sound up.
  // The room was taken for speech, so a sentence was heard but never sent.
  it.each([0.02, 0.035])("is noticed in a room as loud as %s", (room) => {
    const { vad, heard } = listen();
    feed(vad, 300, 0);
    feed(vad, 1500, room);
    feed(vad, 3000, 0.13);
    feed(vad, 1200, room);
    expect(heard.at(-1)).toBe("speech_end");
    const before = heard.length;
    feed(vad, 5000, room);
    expect(heard).toHaveLength(before);
    feed(vad, 200, 0.13);
    expect(heard.at(-1)).toBe("speech_start");
  });

  it("a sentence the gateway ended is not ended again, and the next one is heard", () => {
    const { vad, heard } = listen();
    feed(vad, 200, 0.01);
    feed(vad, 600, 0.1);
    feed(vad, 400, 0.05);
    vad.sentenceEnded();
    feed(vad, 3000, 0.05);
    expect(heard).toEqual(["speech_start"]);
    feed(vad, 200, 0.2);
    expect(heard).toEqual(["speech_start", "speech_start"]);
  });

  // An iPhone can turn its microphone down once it has played an answer: the first
  // question was heard, every follow-up was not.
  it.each([
    ["much quieter than the first", 0.003, 0.011, 0.002],
    ["barely above a noisy room", 0.02, 0.048, 0.02],
  ])("a follow-up %s is still heard", (_name, room, voice, roomAfter) => {
    const { vad, heard } = listen();
    feed(vad, 1000, room);
    feed(vad, 2000, 0.15);
    feed(vad, 1500, room);
    feed(vad, 3000, room / 2, true);
    feed(vad, 800, roomAfter);
    expect(heard).toEqual(["speech_start", "speech_end"]);
    for (let i = 0; i < 8; i += 1) {
      feed(vad, 60, voice);
      feed(vad, 60, voice * 0.72);
      feed(vad, 60, roomAfter);
    }
    expect(heard).toEqual(["speech_start", "speech_end", "speech_start"]);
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

  it("is opened again when it goes silent after an answer, and only once", async () => {
    vi.useFakeTimers();
    let blocks: ((ev: MessageEvent) => void) | null = null;
    const stopped = vi.fn();
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop: stopped }] }));
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia } });
    const node = () => ({ connect() {}, disconnect() {}, });
    vi.stubGlobal("AudioContext", class {
      state = "running";
      currentTime = 0;
      audioWorklet = { addModule: async () => {} };
      createMediaStreamSource = node;
      createAnalyser = node;
      resume = async () => {};
      close = async () => {};
    });
    vi.stubGlobal("AudioWorkletNode", class {
      port = { set onmessage(f: (ev: MessageEvent) => void) { blocks = f; } };
      disconnect() {}
    });
    vi.stubGlobal("WebSocket", class { static OPEN = 1; close() {} });
    const engine = new VoiceEngine();
    void engine.activate();
    await vi.advanceTimersByTimeAsync(10);
    const inner = engine as unknown as { onReady(): Promise<void> };
    void inner.onReady();
    await vi.advanceTimersByTimeAsync(1000);
    const hear = async (ms: number, rms: number) => {
      for (let t = 0; t < ms; t += 100) {
        blocks!({ data: { rms } } as MessageEvent);
        await vi.advanceTimersByTimeAsync(100);
      }
    };
    await hear(3000, 0.002);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    await hear(6000, 0);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(stopped).toHaveBeenCalledTimes(1);
    void engine.teardown();
  });

  it("explains a refusal in plain words", () => {
    expect(microphoneError(new DOMException("x", "NotAllowedError")).message).toMatch(/Allow it/);
  });
});

describe("Apple dictation on an iPhone or iPad", () => {
  const nav = (userAgent: string, vendor: string, maxTouchPoints: number) =>
    usesAppleDictation({ userAgent, vendor, maxTouchPoints } as Navigator);

  it("is used there and nowhere else", () => {
    expect(nav("Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)", "Apple Computer, Inc.", 5)).toBe(true);
    expect(nav("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "Apple Computer, Inc.", 5)).toBe(true);
    expect(nav("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "Apple Computer, Inc.", 0)).toBe(false);
    expect(nav("Mozilla/5.0 (Linux; Android 16)", "Google Inc.", 5)).toBe(false);
  });

  async function talk() {
    vi.useFakeTimers();
    const getUserMedia = vi.fn();
    const played = vi.fn();
    vi.stubGlobal("navigator", {
      userAgent: "iPhone", vendor: "Apple Computer, Inc.", maxTouchPoints: 5,
      mediaDevices: { getUserMedia },
    });
    const node = () => ({ connect() {}, stop() {}, start: played });
    vi.stubGlobal("AudioContext", class {
      state = "running";
      currentTime = 0;
      createAnalyser = node;
      createBufferSource = node;
      createBuffer = () => ({ duration: 1, copyToChannel() {} });
      resume = async () => {};
      close = async () => {};
    });
    const sent: { type: string; text?: string; mode?: string }[] = [];
    let ws!: { onopen(): void; onmessage(ev: { data: unknown }): void };
    vi.stubGlobal("WebSocket", class {
      static OPEN = 1;
      readyState = 1;
      constructor() { ws = this as unknown as typeof ws; }
      send(raw: string) { sent.push(JSON.parse(raw)); }
      close() {}
    });
    const { unmount } = render(<VoiceSession variant="mobile" />);
    fireEvent.click(screen.getByTestId("voice-activate"));
    const from = async (data: unknown) => {
      await act(async () => {
        ws.onmessage({ data: data instanceof ArrayBuffer ? data : JSON.stringify(data) });
        await vi.advanceTimersByTimeAsync(5);
      });
    };
    await act(async () => { ws.onopen(); await vi.advanceTimersByTimeAsync(5); });
    await from({ type: "ready" });
    const type = (value: string) =>
      fireEvent.change(screen.getByTestId("voice-dictation"), { target: { value } });
    return { sent, from, type, getUserMedia, played, unmount };
  }

  it("sends nothing until Send, and then the next question too", async () => {
    const { sent, from, type, getUserMedia, unmount } = await talk();
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(sent.find((f) => f.type === "start")?.mode).toBe("client_stt");
    for (const question of ["what is the weather", "and on Friday"]) {
      type(question);
      expect(sent.filter((f) => f.text === question)).toEqual([]);
      fireEvent.click(screen.getByTestId("voice-send"));
      expect(sent.at(-1)).toEqual({ type: "partial", text: question, is_final: true });
      expect(screen.getByTestId("voice-dictation")).toHaveProperty("value", "");
      await from({ type: "state", state: "listening" });
    }
    unmount();
  });

  it("tapping the box silences the answer, and late sound stays silent", async () => {
    const { sent, from, type, played, unmount } = await talk();
    type("tell me a story");
    fireEvent.click(screen.getByTestId("voice-send"));
    await from(new ArrayBuffer(4800));
    expect(played).toHaveBeenCalledTimes(1);
    fireEvent.focus(screen.getByTestId("voice-dictation"));
    expect(sent.at(-1)).toEqual({ type: "stop_turn" });
    await from(new ArrayBuffer(4800));
    expect(played).toHaveBeenCalledTimes(1);
    type("a shorter one");
    fireEvent.click(screen.getByTestId("voice-send"));
    await from(new ArrayBuffer(4800));
    expect(played).toHaveBeenCalledTimes(2);
    unmount();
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
