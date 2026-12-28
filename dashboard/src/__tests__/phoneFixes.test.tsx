import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { MediaAttachment } from "@/components/ChatMedia";
import { LiveTail, tailStart } from "@/components/LiveTail";
import { ReadingSection } from "@/components/ReadingSection";
import { ThinkingSection } from "@/components/ThinkingSection";
import { cleanRenderedContent, extractMediaPaths } from "@/lib/messageText";
import { newRecorder, recordingFile } from "@/lib/recorder";
import { viewportGap } from "@/lib/viewportGap";

afterEach(() => vi.unstubAllGlobals());

describe("the live thinking text", () => {
  it("is cut only at a line break, or every line would wrap anew with each word", () => {
    const text = `${"a".repeat(500)}\n${"b".repeat(500)}\n${"c".repeat(500)}`;
    const start = tailStart(text);
    expect(text[start - 1]).toBe("\n");
    for (let i = 1; i < 90; i += 1) expect(tailStart(text + "d".repeat(i))).toBe(start);
    expect(tailStart("one long line ".repeat(100))).toBe(0);
  });

  it("keeps one height from the first word on", () => {
    const { rerender } = render(<LiveTail text="One" onOpen={() => {}} />);
    const before = screen.getByTestId("live-tail").className;
    rerender(<LiveTail text={"One\n".repeat(80)} onOpen={() => {}} />);
    expect(screen.getByTestId("live-tail").className).toBe(before);
    expect(before).toMatch(/\bh-\[/);
  });

  it("gives its room back gradually, and a finished turn never had any", () => {
    const live = render(<ThinkingSection toolHints={[]} thinkingContent="Hm" />);
    live.rerender(<ThinkingSection toolHints={[]} thinkingContent="Hm" done />);
    expect(live.container.querySelector(".live-room")).toHaveAttribute("data-closed", "true");
    expect(screen.queryByTestId("live-tail")).toBeNull();
    live.unmount();
    const old = render(<ThinkingSection toolHints={[]} thinkingContent="Hm" done />);
    expect(old.container.querySelector(".live-room")).toBeNull();
  });
});

describe("a text opened full size", () => {
  it("has one close button, and it closes", () => {
    render(<ReadingSection title="What was asked" content="Do it" />);
    fireEvent.click(screen.getByRole("button", { name: "Open full size: What was asked" }));
    const close = screen.getAllByRole("button", { name: "Close" });
    expect(close).toHaveLength(1);
    fireEvent.click(close[0]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("voice notes", () => {
  const note = "/home/me/.sarathy/media/voice-1.webm";

  it("never shows the file path, but still finds the file", () => {
    const raw = `Hello\n[attached media: ${note}]`;
    expect(cleanRenderedContent(raw)).toBe("Hello");
    expect(extractMediaPaths(raw)).toEqual([note]);
    expect(extractMediaPaths(`[voice: ${note}]\n${raw}`)).toEqual([note]);
  });

  it("offers the file when the browser cannot play it", () => {
    render(<MediaAttachment path={note} />);
    fireEvent.error(screen.getByTestId("chat-media-audio"));
    expect(screen.getByRole("link", { name: "Download it" })).toBeInTheDocument();
  });

  it("records what the device supports and names the file to match", () => {
    const made: unknown[] = [];
    class Recorder {
      static isTypeSupported = (t: string): boolean => t === "audio/webm;codecs=opus";
      constructor(_: unknown, options: unknown) { made.push(options); }
    }
    vi.stubGlobal("MediaRecorder", Recorder);
    newRecorder({} as MediaStream);
    Recorder.isTypeSupported = () => true;
    newRecorder({} as MediaStream);
    expect(made).toEqual([
      { mimeType: "audio/webm;codecs=opus" },
      { mimeType: "audio/mp4;codecs=mp4a.40.2" },
    ]);
    expect(recordingFile([], "audio/mp4;codecs=mp4a.40.2").name).toMatch(/\.m4a$/);
    expect(recordingFile([], "audio/webm;codecs=opus").name).toMatch(/\.webm$/);
  });
});

describe("the empty band under the tab bar", () => {
  it("is closed only when it is exactly the status bar", () => {
    expect(viewportGap(874, 812, 62)).toBe(62);
    expect(viewportGap(874, 874, 62)).toBe(0);
    expect(viewportGap(874, 480, 62)).toBe(0); // keyboard
    expect(viewportGap(812, 750, 0)).toBe(0);
  });
});
