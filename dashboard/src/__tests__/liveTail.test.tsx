import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { FollowPanel } from "@/components/LiveTail";
import { imageLabel, imagePhase, imageProgress, splitImageHints } from "@/lib/imagePipeline";

/** jsdom has no layout, so the panel's heights are given here. */
const size = { scrollHeight: 1000, clientHeight: 300 };
const saved: Record<string, PropertyDescriptor | undefined> = {};

beforeEach(() => {
  size.scrollHeight = 1000;
  for (const key of ["scrollHeight", "clientHeight"] as const) {
    saved[key] = Object.getOwnPropertyDescriptor(Element.prototype, key);
    Object.defineProperty(Element.prototype, key, { configurable: true, get: () => size[key] });
  }
});
afterEach(() => {
  for (const [key, d] of Object.entries(saved)) if (d) Object.defineProperty(Element.prototype, key, d);
});

const panel = (follow: number, live = true, onCollapse = vi.fn()) => (
  <FollowPanel live={live} follow={follow} onCollapse={onCollapse} testId="panel">
    text
  </FollowPanel>
);

describe("FollowPanel", () => {
  it("opens at the latest line and stays there while text arrives", () => {
    const { rerender } = render(panel(1));
    expect(screen.getByTestId("panel").scrollTop).toBe(1000);
    size.scrollHeight = 1400;
    rerender(panel(2));
    expect(screen.getByTestId("panel").scrollTop).toBe(1400);
  });

  it("leaves a reader who scrolled up where they are", () => {
    const { rerender } = render(panel(1));
    const el = screen.getByTestId("panel");
    el.scrollTop = 120;
    fireEvent.scroll(el);
    size.scrollHeight = 1400;
    rerender(panel(2));
    expect(el.scrollTop).toBe(120);
  });

  it("starts at the top once the text is finished", () => {
    render(panel(1, false));
    expect(screen.getByTestId("panel").scrollTop).toBe(0);
  });

  it("offers the way back only when the text is longer than the panel", () => {
    const onCollapse = vi.fn();
    const { unmount } = render(panel(1, true, onCollapse));
    fireEvent.click(screen.getByTestId("follow-panel-collapse"));
    expect(onCollapse).toHaveBeenCalledTimes(1);
    unmount();
    size.scrollHeight = 200;
    render(panel(1));
    expect(screen.queryByTestId("follow-panel-collapse")).toBeNull();
  });
});

describe("image steps", () => {
  // The exact texts the gateway sends; Telegram prints them unchanged.
  it.each([
    ["🖼️ Preparing image…", "Preparing image", 0.1],
    ["🖼️ Preparing 3 images…", "Preparing 3 images", 0.1],
    ["🔍 Sending image to VLM…", "Looking at the image", 0.5],
    ["🔍 Sending image 2/4 to VLM…", "Looking at image 2 of 4", 0.375],
    ["✅ Image description received 2/4", "Looking at image 3 of 4", 0.5],
    ["✅ Image description received 4/4", "Looked at 4 images", 1],
    ["✅ Image description received", "Looked at the image", 1],
  ])("reads %s", (hint, label, progress) => {
    const phase = imagePhase(hint)!;
    expect(imageLabel(phase)).toBe(label);
    expect(imageProgress(phase)).toBeCloseTo(progress);
  });

  it("leaves every other step alone", () => {
    const { image, rest } = splitImageHints(["🔍 Sending image to VLM…", 'web_search("cedar")']);
    expect(image?.stage).toBe("looking");
    expect(rest).toEqual(['web_search("cedar")']);
  });
});
