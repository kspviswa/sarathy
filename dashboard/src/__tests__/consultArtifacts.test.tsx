import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  api: { readFile: vi.fn() },
}));

import { ConsultArtifacts, artifactReadPath } from "@/components/ConsultArtifacts";
import { api } from "@/lib/api";
import type { ConsultArtifact } from "@/lib/types";

const artifacts: ConsultArtifact[] = [
  { kind: "agent", label: "Research artifact", path: "jobs/consult/4142/out/artifact.md" },
  { kind: "synthesized", label: "Verified brief", path: "advice/4142-verified-brief.md" },
  { kind: "sources", label: "Sources", path: "sources.jsonl" },
];

const CASE_PATH = "personas/cross-border-tax/cases/2027-departure";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.readFile).mockImplementation(async (path: string) => {
    if (path.endsWith("artifact.md")) {
      return { path, content: "# Agent output\n\n**Inline** research." };
    }
    if (path.endsWith("sources.jsonl")) {
      return {
        path,
        content:
          '{"id":"S1","title":"CRA guide","authority":"CRA","url":"https://canada.ca/x"}\n',
      };
    }
    return { path, content: "# Verified\n\nSynthesized." };
  });
});

describe("ConsultArtifacts", () => {
  it("resolves workspace and case-relative manifest paths", () => {
    expect(artifactReadPath(artifacts[0], CASE_PATH)).toBe("jobs/consult/4142/out/artifact.md");
    expect(artifactReadPath(artifacts[1], CASE_PATH)).toBe(
      `${CASE_PATH}/advice/4142-verified-brief.md`,
    );
    expect(artifactReadPath(artifacts[2], CASE_PATH)).toBe(`${CASE_PATH}/sources.jsonl`);
  });

  it("does not render a button without a manifest", () => {
    render(<ConsultArtifacts artifacts={[]} casePath={CASE_PATH} />);
    expect(screen.queryByTestId("consult-artifacts-button")).not.toBeInTheDocument();
  });

  it("opens an inline modal with one tab per present kind", async () => {
    render(<ConsultArtifacts artifacts={artifacts} casePath={CASE_PATH} />);
    fireEvent.click(screen.getByTestId("consult-artifacts-button"));
    const modal = await screen.findByTestId("consult-artifacts-modal");
    expect(within(modal).getByTestId("consult-artifacts-tab-agent")).toBeInTheDocument();
    expect(within(modal).getByTestId("consult-artifacts-tab-synthesized")).toBeInTheDocument();
    expect(within(modal).getByTestId("consult-artifacts-tab-sources")).toBeInTheDocument();

    const agentTab = within(modal).getByTestId("consult-artifacts-tab-agent");
    fireEvent.click(agentTab);
    fireEvent.click(within(modal).getAllByTestId("consult-artifact-item")[0]);
    expect(await within(modal).findByTestId("consult-artifacts-content")).toHaveTextContent(
      "Inline research.",
    );
    expect(api.readFile).toHaveBeenCalledWith("jobs/consult/4142/out/artifact.md");

    const sourcesTab = within(modal).getByTestId("consult-artifacts-tab-sources");
    fireEvent.mouseDown(sourcesTab);
    fireEvent.click(sourcesTab);
    const sourcesPanel = modal.querySelector<HTMLElement>('[id$="-content-sources"]');
    expect(sourcesPanel).not.toBeNull();
    await waitFor(() => expect(sourcesPanel).toHaveAttribute("data-state", "active"));
    fireEvent.click(within(sourcesPanel!).getAllByTestId("consult-artifact-item")[0]);
    expect(
      await within(sourcesPanel!).findByTestId("consult-artifacts-sources"),
    ).toBeInTheDocument();
    expect(within(sourcesPanel!).getAllByTestId("consult-artifacts-source-row")).toHaveLength(1);
    expect(within(sourcesPanel!).getByText("CRA guide")).toBeInTheDocument();
  });

  it("shows a read error explicitly instead of a blank pane", async () => {
    vi.mocked(api.readFile).mockRejectedValueOnce(new Error("file missing"));
    render(<ConsultArtifacts artifacts={[artifacts[0]]} casePath={CASE_PATH} />);
    fireEvent.click(screen.getByTestId("consult-artifacts-button"));
    const modal = await screen.findByTestId("consult-artifacts-modal");
    fireEvent.click(within(modal).getAllByTestId("consult-artifact-item")[0]);
    expect(await within(modal).findByTestId("consult-artifacts-error")).toHaveTextContent(
      "file missing",
    );
  });
});
