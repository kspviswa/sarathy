import { Eye, FileText, Folder, FolderOpen, Loader2, Pencil, RefreshCw, Save } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { FilePreview } from "@/components/FilePreview";
import { Button } from "@/components/ui/button";
import { SectionToolbar } from "@/components/SectionToolbar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { api } from "@/lib/api";
import { filePreviewKind } from "@/lib/filePreview";
import type { FileNode } from "@/lib/types";
import { cn } from "@/lib/utils";

export function FilesView({ initialFile }: { initialFile?: string | null }) {
  const [tree, setTree] = useState<FileNode[] | null>(null);
  const [root, setRoot] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [path, setPath] = useState<string | null>(null);
  const [content, setContent] = useState("");
  const [dirty, setDirty] = useState(false);
  // Reading surfaces never show raw markdown (Viswa's rule): markdown and
  // data files open in the rendered preview, with source a click away.
  const [showSource, setShowSource] = useState(false);
  const [loadingTree, setLoadingTree] = useState(true);
  const [loadingFile, setLoadingFile] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadTree = useCallback(async () => {
    setLoadingTree(true);
    try {
      const res = await api.workspaceTree();
      setTree(res.tree);
      setRoot(res.root);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load workspace");
    } finally {
      setLoadingTree(false);
    }
  }, []);

  useEffect(() => {
    void loadTree();
  }, [loadTree]);

  useEffect(() => {
    if (initialFile && !loadingTree) {
      void openFile(initialFile);
    }
  }, [initialFile, loadingTree]);

  async function openFile(p: string) {
    setLoadingFile(true);
    try {
      const res = await api.readFile(p);
      setPath(res.path);
      setContent(res.content);
      setDirty(false);
      setShowSource(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to read file");
    } finally {
      setLoadingFile(false);
    }
  }

  async function save() {
    if (!path) return;
    setSaving(true);
    try {
      await api.writeFile(path, content);
      setDirty(false);
      toast.success("Saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  function toggleDir(p: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  }

  return (
    <div className="flex h-full flex-col">
      <SectionToolbar barClassName="flex items-center justify-between border-b px-4 py-1.5">
        <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
          <FolderOpen className="size-4" />
          <span className="max-w-[16rem] truncate" title={root}>
            {root?.split("/").filter(Boolean).pop() || "workspace"}
          </span>
        </div>
        <Button variant="ghost" size="icon" onClick={() => void loadTree()} title="Refresh">
          <RefreshCw className={cn(loadingTree && "animate-spin")} />
        </Button>
      </SectionToolbar>

      <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(0,260px)_1fr]">
        <div className="min-h-0 overflow-hidden border-b md:border-b-0 md:border-r">
          <ScrollArea className="h-full">
            <div className="p-2">
              {loadingTree ? (
                <div className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  Loading…
                </div>
              ) : tree?.length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground">No files yet</p>
              ) : (
                <ul className="space-y-0.5">
                  {tree?.map((node) => (
                    <TreeNode
                      key={node.path}
                      node={node}
                      expanded={expanded}
                      onToggleDir={toggleDir}
                      onOpen={openFile}
                      selected={path}
                    />
                  ))}
                </ul>
              )}
            </div>
          </ScrollArea>
        </div>

        <div className="flex min-h-0 min-w-0 flex-col">
          {path ? (
            <>
              <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5">
                <span className="truncate text-sm font-medium">{path}</span>
                <div className="flex shrink-0 items-center gap-1">
                  {dirty ? <span className="text-xs text-muted-foreground">Not saved</span> : null}
                  {filePreviewKind(path) !== "plain" && (
                    <Button
                      variant="outline"
                      size="sm"
                      data-testid="file-view-toggle"
                      onClick={() => setShowSource((value) => !value)}
                    >
                      {showSource ? <Eye /> : <Pencil />}
                      {showSource ? "Preview" : "Source"}
                    </Button>
                  )}
                  <Button size="sm" onClick={() => void save()} disabled={saving || !dirty}>
                    <Save />
                    {saving ? "Saving…" : "Save"}
                  </Button>
                </div>
              </div>
              {showSource || filePreviewKind(path) === "plain" ? (
                <textarea
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value);
                    setDirty(true);
                  }}
                  spellCheck={false}
                  className="no-scrollbar flex-1 resize-none bg-transparent p-4 font-mono text-[13px] leading-relaxed focus:outline-none"
                />
              ) : (
                <ScrollArea className="min-h-0 flex-1" data-testid="file-preview-scroll">
                  <div className="p-4">
                    <FilePreview path={path} content={content} />
                  </div>
                </ScrollArea>
              )}
            </>
          ) : loadingFile ? (
            <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading…
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
              Select a file to view or edit it
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TreeNode({
  node,
  expanded,
  onToggleDir,
  onOpen,
  selected,
  depth = 0,
}: {
  node: FileNode;
  expanded: Set<string>;
  onToggleDir: (p: string) => void;
  onOpen: (p: string) => void;
  selected: string | null;
  depth?: number;
}) {
  const isDir = node.type === "dir";
  const isOpen = expanded.has(node.path);
  return (
    <li>
      <button
        onClick={() => (isDir ? onToggleDir(node.path) : onOpen(node.path))}
        className={cn(
          "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors",
          !isDir && selected === node.path
            ? "bg-foreground/10 font-medium"
            : "hover:bg-foreground/5",
        )}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
      >
        {isDir ? (
          isOpen ? (
            <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <Folder className="size-4 shrink-0 text-muted-foreground" />
          )
        ) : (
          <FileText className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="truncate">{node.name}</span>
      </button>
      {isDir && isOpen && node.children ? (
        <ul className="space-y-0.5">
          {node.children.map((child) => (
            <TreeNode
              key={child.path}
              node={child}
              expanded={expanded}
              onToggleDir={onToggleDir}
              onOpen={onOpen}
              selected={selected}
              depth={depth + 1}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
