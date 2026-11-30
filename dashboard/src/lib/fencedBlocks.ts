export type FencedBlockKind = "prose" | "openui" | "mermaid";

export interface FencedBlock {
  kind: FencedBlockKind;
  text: string;
}

const OPEN_FENCE = /^[ \t]*```([A-Za-z0-9_-]*)[ \t]*$/;
const CLOSE_FENCE = /^[ \t]*```[ \t]*$/;

function lineText(line: string): string {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}

function blockKind(tag: string, body: string): FencedBlockKind {
  const lower = tag.toLowerCase();
  if (lower === "openui-lang" || lower === "openui") return "openui";
  if (lower === "mermaid") return "mermaid";
  if (!tag && /^\s*root\s*=/m.test(body)) return "openui";
  return "prose";
}

export function splitFencedBlocks(text: string | null | undefined): FencedBlock[] {
  if (!text) return [];

  const lines = text.split("\n");
  const blocks: FencedBlock[] = [];
  let prose: string[] = [];

  const flushProse = () => {
    const joined = prose.join("\n").trim();
    if (joined) blocks.push({ kind: "prose", text: joined });
    prose = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const open = OPEN_FENCE.exec(lineText(lines[i]));
    if (!open) {
      prose.push(lines[i]);
      continue;
    }

    let close = -1;
    for (let j = i + 1; j < lines.length; j++) {
      if (CLOSE_FENCE.test(lineText(lines[j]))) {
        close = j;
        break;
      }
    }

    if (close === -1) {
      prose.push(...lines.slice(i));
      break;
    }

    const body = lines.slice(i + 1, close).join("\n").trim();
    const kind = blockKind(open[1], body);
    if (kind === "prose") {
      prose.push(...lines.slice(i, close + 1));
    } else {
      flushProse();
      if (body) blocks.push({ kind, text: body });
    }
    i = close;
  }

  flushProse();
  return blocks;
}
