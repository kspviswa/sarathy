import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const REPO = join(__dirname, "../../..");
const PROMPT_PATH = join(
  REPO,
  "sarathy/channels/dashboard/openui_prompt.txt",
);
const LOADER_PATH = join(REPO, "sarathy/channels/dashboard/uiblocks.py");

describe("dashboard prompt advertises both primitives", () => {
  it("the generated prompt contains openui-lang and mermaid guidance", () => {
    const prompt = readFileSync(PROMPT_PATH, "utf8");
    expect(prompt).toContain("openui-lang");
    expect(prompt).toContain("mermaid");
    expect(prompt).toContain("Mermaid v12");
  });

  it("documents the per-diagram style directive", () => {
    const prompt = readFileSync(PROMPT_PATH, "utf8");
    expect(prompt).toContain('%%{init: {"look": "classic"}}%%');
    expect(prompt).toContain('%%{init: {"look": "handDrawn"}}%%');
  });

  it("the Python prompt loader serves the generated text", () => {
    const venvPython = join(REPO, ".venv/bin/python");
    const python = existsSync(venvPython) ? venvPython : "python3";
    const script = [
      "import importlib.util, pathlib",
      `path = pathlib.Path(${JSON.stringify(LOADER_PATH)})`,
      'spec = importlib.util.spec_from_file_location("uiblocks_under_test", path)',
      "module = importlib.util.module_from_spec(spec)",
      "spec.loader.exec_module(module)",
      "print(module.ui_block_prompt())",
    ].join("; ");
    const served = execFileSync(python, ["-c", script], {
      cwd: REPO,
      encoding: "utf8",
    });
    expect(served).toContain("Dashboard UI Blocks (dashboard channel only)");
    expect(served).toContain("openui-lang");
    expect(served).toContain("mermaid");
  });
});
