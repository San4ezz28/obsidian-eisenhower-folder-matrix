import { App, TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";
import { MatrixConfig, newId, Source, Task, TaskEdit, ZONES } from "./types";
import { t } from "./i18n";
import {
  hasAmbiguousTaskAnchor, hasMergeConflict, inspectMatrixNote, protectedBlockTokens,
  isPathInside, makeMatrixNote, normalizeVaultPath,
  readMatrixBlocks, replaceLine, replaceMatrixBlock, rewriteTaskLine, scanMarkdown,
  validSource
} from "./core";

type TaskWriteGuard = (current: string, path: string) => void;

// True only for segments under the source root. The source folder itself may be _fit or a dotfolder.
function excludedBelowSource(filePath: string, sourcePath: string): boolean {
  const file = normalizeVaultPath(filePath);
  const root = normalizeVaultPath(sourcePath);
  if (root && !file.startsWith(root + "/")) return false;
  const relative = root ? file.slice(root.length + 1) : file;
  return relative.split("/").some(segment =>
    segment.toLowerCase() === "_fit" || segment.startsWith(".")
  );
}

export class MatrixStore {
  constructor(private app: App) {}

  async createMatrix(path: string, matrix: MatrixConfig): Promise<TFile> {
    const clean = normalizeVaultPath(path);
    if (!clean.endsWith(".md")) throw new Error(t("matrixMustMd"));
    if (this.app.vault.getAbstractFileByPath(clean)) throw new Error(t("matrixExists"));
    await this.ensureFolder(clean);
    return this.app.vault.create(clean, makeMatrixNote(matrix));
  }

  async findMatrix(id: string, preferredPath: string): Promise<TFile> {
    const candidate = this.app.vault.getAbstractFileByPath(preferredPath);
    if (candidate instanceof TFile && candidate.extension === "md") {
      const content = await this.app.vault.cachedRead(candidate);
      const { blocks, damaged } = inspectMatrixNote(content);
      // Never fall back to another copy when the preferred note has conflicted.
      if (damaged || hasMergeConflict(content)) throw new Error(t("matrixDamaged"));
      if (blocks.some(b => b.matrix.id === id)) return candidate;
    }
    const found: TFile[] = [];
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (file.path === preferredPath || excludedBelowSource(file.path, "")) continue;
      const body = await this.app.vault.cachedRead(file);
      if (!body.includes("```eisenhower-matrix")) continue;
      if (readMatrixBlocks(body).some(b => b.matrix.id === id)) found.push(file);
      if (found.length > 1) break;
    }
    if (found.length !== 1) throw new Error(found.length === 0
      ? t("matrixMissing")
      : t("matrixDuplicate"));
    return found[0];
  }

  async loadMatrix(file: TFile, id: string): Promise<MatrixConfig> {
    return this.matrixFromContent(await this.app.vault.read(file), id);
  }

  matrixFromContent(content: string, id: string): MatrixConfig {
    const { blocks, damaged } = inspectMatrixNote(content);
    if (damaged || hasMergeConflict(content)) throw new Error(t("matrixDamaged"));
    const matches = blocks.filter(block => block.matrix.id === id);
    if (matches.length !== 1) throw new Error(t("matrixCorrupt"));
    return matches[0].matrix;
  }

  async updateMatrix(file: TFile, id: string, change: (matrix: MatrixConfig) => MatrixConfig, guard?: (current: string) => void): Promise<void> {
    await this.app.vault.process(file, current => {
      guard?.(current);
      return replaceMatrixBlock(current, id, change);
    });
  }

  pathInSource(path: string, source: Source): boolean {
    if (source.kind === "file") return path === source.path;
    return isPathInside(path, source.path, source.recursive) && !excludedBelowSource(path, source.path);
  }

  validateSource(source: Source): TFile | TFolder {
    if (!validSource(source)) throw new Error(t("sourcePathInvalid"));
    const file = this.app.vault.getAbstractFileByPath(source.path);
    if (source.kind === "file") {
      if (!(file instanceof TFile) || file.extension !== "md") throw new Error(t("fileMissing", "auto", {path: source.path}));
      return file;
    }
    if (!(file instanceof TFolder)) throw new Error(t("folderMissing", "auto", {path: source.path}));
    return file;
  }

  async sourceFiles(source: Source): Promise<TFile[]> {
    const file = this.validateSource(source);
    if (file instanceof TFile) return [file];
    return this.app.vault.getMarkdownFiles().filter(f => this.pathInSource(f.path, source));
  }

  async loadTasks(source: Source): Promise<Task[]> {
    const files = await this.sourceFiles(source);
    const batches = await Promise.all(files.map(async f => scanMarkdown(await this.app.vault.cachedRead(f), f.path)));
    return batches.flat();
  }

  private taskFile(path: string): TFile {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || file.extension !== "md")
      throw new Error(t("taskSourceMissing", "auto", {path}));
    return file;
  }

  private currentTask(current: string, task: Task): Task {
    if (hasMergeConflict(current)) throw new Error(t("taskSourceConflict"));
    const matches = scanMarkdown(current, task.path).filter(candidate => task.anchor
      ? candidate.anchor === task.anchor
      : candidate.raw === task.raw);
    // Re-resolve against current Markdown context and compare the exact last-seen task.
    // A move up or down the note is harmless if the task is still unique and unchanged.
    const present = matches[0];
    if (matches.length !== 1 || present.raw !== task.raw ||
        (!task.anchor && current.split(/\r?\n/).filter(line => line === task.raw).length !== 1))
      throw new Error(t("taskChanged"));
    if (hasAmbiguousTaskAnchor(present.raw)) throw new Error(t("taskIdChanged"));
    return present;
  }

  async assertTask(task: Task): Promise<void> {
    const file = this.taskFile(task.path);
    const current = await this.app.vault.read(file);
    if (file.path !== task.path) throw new Error(t("taskChanged"));
    this.assertTaskInContent(task, current);
  }

  assertTaskInContent(task: Task, current: string): void {
    this.currentTask(current, task);
  }

  async editTask(task: Task, edit: TaskEdit, guard?: TaskWriteGuard): Promise<string> {
    const file = this.taskFile(task.path);
    const id = task.anchor ?? newId();
    await this.app.vault.process(file, current => {
      if (file.path !== task.path) throw new Error(t("taskChanged"));
      guard?.(current, file.path);
      const present = this.currentTask(current, task);
      if (edit.remove) return replaceLine(current, present.line, null);
      const nextLine = rewriteTaskLine(present.raw, edit.done ?? present.done, edit.text, id);
      return replaceLine(current, present.line, nextLine);
    });
    return id;
  }

  async createTask(config: MatrixConfig, text: string, filePath?: string, guard?: TaskWriteGuard): Promise<string> {
    const normalized = text.trim();
    if (!normalized || /[\r\n]/.test(normalized)) throw new Error(t("singleLineTask"));
    const [blockToken] = protectedBlockTokens(normalized);
    if (blockToken) throw new Error(t("blockTokenInText", "auto", {token: `^${blockToken.id}`}));
    let path: string;
    if (config.source.kind === "file") path = config.source.path;
    else {
      path = normalizeVaultPath(filePath || config.inboxFile);
      if (!path) throw new Error(t("selectExistingTaskFile"));
      if (!path.endsWith(".md") || !isPathInside(path, config.source.path, config.source.recursive))
        throw new Error(t("taskFileOutside"));
    }
    if (!this.pathInSource(path, config.source)) throw new Error(t("taskFileOutside"));
    const id = newId();
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || file.extension !== "md")
      throw new Error(t("existingFileMissing", "auto", {path}));
    await this.app.vault.process(file, current => {
      if (file.path !== path) throw new Error(t("taskFileOutside"));
      guard?.(current, file.path);
      if (hasMergeConflict(current)) throw new Error(t("taskSourceConflict"));
      const eol = current.includes("\r\n") ? "\r\n" : "\n";
      const next = current + (current.length && !current.endsWith("\n") ? eol : "") + `- [ ] ${normalized} ^${id}${eol}`;
      // Throwing here aborts the write, so an invisible task is never appended.
      if (!scanMarkdown(next, path).some(task => task.anchor === id)) throw new Error(t("taskNotVisibleAfterAdd"));
      return next;
    });
    return id;
  }

  private async ensureFolder(filePath: string): Promise<void> {
    const parts = normalizeVaultPath(filePath).split("/").slice(0, -1);
    let current = "";
    for (const segment of parts) {
      current = current ? `${current}/${segment}` : segment;
      const found: TAbstractFile | null = this.app.vault.getAbstractFileByPath(current);
      if (found && !(found instanceof TFolder)) throw new Error(t("cantCreateFolder", "auto", {path: current}));
      if (!found) await this.app.vault.createFolder(normalizePath(current));
    }
  }

  async rewritePathsAfterRename(moved: TAbstractFile, oldPath: string): Promise<void> {
    // In-app rename: keep source paths in sync. Remote FIT renames may arrive as delete/create.
    const newPath = moved.path;
    const redirect = (original: string): string => {
      if (original === oldPath) return newPath;
      if (moved instanceof TFolder && original.startsWith(oldPath + "/")) return newPath + original.slice(oldPath.length);
      return original;
    };
    const redirectTaskKey = (key: string): string => {
      // Foreign block IDs are keyed by their file path, unlike globally scoped em IDs.
      const separator = key.lastIndexOf("#^");
      return separator < 0 ? key : redirect(key.slice(0, separator)) + key.slice(separator);
    };
    const taskKeys = (matrix: MatrixConfig): Set<string> => new Set([
      ...Object.keys(matrix.assignments), ...ZONES.flatMap(zone => matrix.order[zone])
    ]);
    const affected = (matrix: MatrixConfig): boolean =>
      redirect(matrix.source.path) !== matrix.source.path || redirect(matrix.inboxFile) !== matrix.inboxFile ||
      [...taskKeys(matrix)].some(key => key !== redirectTaskKey(key));
    const serializedOldPath = JSON.stringify(oldPath).slice(1, -1);
    const reasons: string[] = [];
    const recordFailure = (file: TFile, error: unknown): void => {
      reasons.push(`${file.path} — ${error instanceof Error ? error.message : String(error)}`);
    };
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (excludedBelowSource(file.path, "")) continue;
      let content: string;
      try { content = await this.app.vault.cachedRead(file); }
      catch (error) {
        recordFailure(file, error);
        continue;
      }
      const { blocks, damaged } = inspectMatrixNote(content);
      if (damaged) {
        if (blocks.some(block => affected(block.matrix)) || content.includes(serializedOldPath))
          recordFailure(file, t("matrixDamaged"));
        continue;
      }
      for (const block of blocks) {
        if (!affected(block.matrix)) continue;
        try {
          await this.updateMatrix(file, block.matrix.id, state => {
            const keys = taskKeys(state);
            if (new Set([...keys].map(redirectTaskKey)).size !== keys.size)
              throw new Error(t("renameAssignmentConflict", state.language));
            return {
              ...state,
              source: { ...state.source, path: redirect(state.source.path) },
              inboxFile: redirect(state.inboxFile),
              assignments: Object.fromEntries(Object.entries(state.assignments).map(([key, zone]) => [redirectTaskKey(key), zone])),
              order: { ...state.order, ...Object.fromEntries(ZONES.map(zone => [zone, state.order[zone].map(redirectTaskKey)])) }
            };
          });
        } catch (error) {
          recordFailure(file, error);
        }
      }
    }
    if (reasons.length) throw new Error(t("renamePartial", "auto", {count: reasons.length, error: reasons.join(" · ")}));
  }
}
