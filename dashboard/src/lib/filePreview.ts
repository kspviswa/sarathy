/**
 * File → preview rendering rules (shared by both SPAs).
 *
 * Viswa's standing rule: never show raw markdown in a reading surface. A `.md`
 * file renders as markdown; a `.json` / `.yaml` / `.jsonl` file renders as a
 * fenced code block through the same markdown pipeline (so it gets the shared
 * CodeBlock chrome — language badge, copy button, collapse), NOT as a bare
 * `<pre>`. Anything else stays plain text.
 *
 * Kept in one module so the Files tab, the Jobs tab and the Consult case brief
 * cannot drift into three different answers to "how do I show this file".
 */

export type FilePreviewKind = "markdown" | "data" | "plain";

const MARKDOWN_EXTENSIONS = new Set(["md", "markdown", "mdx"]);
const DATA_EXTENSIONS = new Set(["json", "jsonl", "yaml", "yml", "toml", "csv"]);

const FENCE_LANGUAGE: Record<string, string> = {
  json: "json",
  jsonl: "json",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  csv: "csv",
};

export function fileExtension(path: string): string {
  const base = path.split("/").pop() ?? path;
  const dot = base.lastIndexOf(".");
  return dot === -1 ? "" : base.slice(dot + 1).toLowerCase();
}

export function filePreviewKind(path: string): FilePreviewKind {
  const ext = fileExtension(path);
  if (MARKDOWN_EXTENSIONS.has(ext)) return "markdown";
  if (DATA_EXTENSIONS.has(ext)) return "data";
  return "plain";
}

export function fileFenceLanguage(path: string): string {
  return FENCE_LANGUAGE[fileExtension(path)] ?? "";
}

/**
 * The markdown source to render for a file, or `null` when the file should be
 * shown as plain text. Markdown files pass through untouched; data files are
 * wrapped in a fenced block so the markdown pipeline renders them with the
 * shared CodeBlock.
 */
export function previewMarkdown(path: string, content: string): string | null {
  const kind = filePreviewKind(path);
  if (kind === "markdown") return content;
  if (kind === "data") {
    const language = fileFenceLanguage(path);
    const body = content.replace(/\n$/, "");
    return `\`\`\`${language}\n${body}\n\`\`\``;
  }
  return null;
}
