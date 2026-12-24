import { App, Component, MarkdownRenderChild, MarkdownRenderer, Menu, Notice, TFile } from "obsidian";
import { getTaskZone, isPathInside, moveAssignment, normalizeVaultPath, orderedTasks } from "./core";
import { ConfirmDeleteModal, MatrixFormModal, TaskInputModal } from "./modals";
import { MatrixStore } from "./store";
import { MatrixConfig, Quadrant, QUADRANTS, Source, Task, TaskEdit, Zone, ZONES } from "./types";
import { t, type TranslationKey } from "./i18n";

export interface MatrixHost {
  app: App;
  store: MatrixStore;
  openTask(task: Task): Promise<void>;
}

interface MatrixContext {
  file: TFile;
  config: MatrixConfig;
  tasks: Task[];
  duplicates: Set<string>;
}

function sameSource(a: Source, b: Source): boolean {
  return a.kind === b.kind && a.path === b.path && a.recursive === b.recursive;
}

export class MatrixView extends MarkdownRenderChild {
  private timer: number | undefined;
  private file: TFile | undefined;
  private config: MatrixConfig | undefined;
  private tasks: Task[] = [];
  private active: Quadrant = "do";
  private actionTail: Promise<void> = Promise.resolve();
  private actionDepth = 0;
  private unloaded = false;
  private completedOpen = false;
  private serial = 0;
  private seenDuplicateIds = new Set<string>();
  private dragging: { task: Task; context: MatrixContext } | undefined;
  /** One parent for MarkdownRenderer children of the current draw. Replaced on each render. */
  private renderComponent = new Component();
  private tr(key: TranslationKey, params: Record<string, string | number> = {}): string {
    return t(key, this.config?.language || "auto", params);
  }

  constructor(private host: MatrixHost, private root: HTMLElement, private id: string, private preferredPath: string) {
    super(root);
    root.addClass("em-root");
  }

  onload(): void {
    this.registerEvent(this.host.app.vault.on("modify", file => { this.onVaultFile(file); }));
    this.registerEvent(this.host.app.vault.on("create", file => { this.onVaultFile(file); }));
    this.registerEvent(this.host.app.vault.on("delete", file => { this.onVaultFile(file); }));
    this.registerEvent(this.host.app.vault.on("rename", (file, oldPath) => { this.onVaultFile(file, oldPath); }));
    void this.refresh();
  }
  onunload(): void {
    this.unloaded = true;
    this.serial++;
    this.dragging = undefined;
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    this.timer = undefined;
    this.renderComponent.unload();
  }
  /** Matrix note, configured source, or a still-unloaded config. Rename checks both paths. */
  private onVaultFile(file: { path: string } | null | undefined, oldPath?: string): void {
    if (this.pathAffectsView(file?.path) || (oldPath !== undefined && this.pathAffectsView(oldPath)))
      this.scheduleRefresh();
  }
  private pathAffectsView(path: string | undefined): boolean {
    if (!this.config || path === undefined) return true;
    if (path === this.file?.path || path === this.preferredPath) return true;
    const source = this.config.source;
    if (source.kind === "file") return path === source.path;
    // isPathInside is false for the folder path itself. Creating, deleting, or renaming that folder still refreshes.
    return normalizeVaultPath(path) === normalizeVaultPath(source.path)
      || isPathInside(path, source.path, source.recursive);
  }
  private scheduleRefresh(delay = 200): void {
    if (this.unloaded) return;
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = undefined;
      if (this.unloaded || this.actionDepth > 0) return;
      void this.refresh();
    }, delay);
  }
  private async refresh(): Promise<void> {
    if (this.unloaded) return;
    const serial = ++this.serial;
    let loaded: Pick<MatrixContext, "file" | "config"> | undefined;
    try {
      const file = await this.host.store.findMatrix(this.id, this.file?.path || this.preferredPath);
      const config = await this.host.store.loadMatrix(file, this.id);
      if (serial !== this.serial || this.unloaded) return;
      loaded = {file, config};
      const tasks = await this.host.store.loadTasks(config.source);
      if (serial !== this.serial || this.unloaded) return;
      this.file = file;
      this.config = config;
      this.tasks = tasks;
      const count = new Map<string, number>();
      for (const task of tasks) if (task.anchor) count.set(task.id, (count.get(task.id) || 0) + 1);
      this.seenDuplicateIds = new Set([...count].filter(([, n]) => n > 1).map(([id]) => id));
      this.render();
    } catch (e) {
      if (serial !== this.serial || this.unloaded) return;
      if (loaded) {
        // The matrix may still be edited when its source is missing.
        this.file = loaded.file;
        this.config = loaded.config;
      }
      this.root.empty();
      const error = this.root.createDiv({ cls: "em-error" });
      error.createEl("strong", { text: this.tr("matrixLoadError") });
      error.createEl("p", { text: e instanceof Error ? e.message : String(e) });
      const retry = error.createEl("button", { text: this.tr("retry") });
      this.bind(retry, "click", () => void this.refresh());
      if (this.file && this.config) {
        const context = this.requireConfig();
        const settings = error.createEl("button", { text: this.tr("editSource"), cls: "em-action-btn" });
        this.bind(settings, "click", () => this.settings(context));
      }
    }
  }
  private bind<K extends keyof HTMLElementEventMap>(element: HTMLElement, event: K,
    handler: (e: HTMLElementEventMap[K]) => void): void {
    // Dynamic elements are discarded on redraw; do not retain listeners in Component.
    element.addEventListener(event, handler as EventListener);
  }
  private notify(error: unknown): void {
    console.error("[Eisenhower Folder Matrix]", error);
    new Notice(error instanceof Error ? error.message : String(error), 8000);
  }
  private action(operation: () => Promise<void>): Promise<void> {
    this.actionDepth++;
    const job = this.actionTail.then(operation).finally(() => {
      this.actionDepth--;
      if (this.actionDepth === 0) this.scheduleRefresh(70);
    });
    this.actionTail = job.catch(() => undefined);
    return job;
  }
  private requireConfig(): MatrixContext {
    if (!this.file || !this.config) throw new Error(this.tr("configNotLoaded"));
    return { config: this.config, file: this.file, tasks: this.tasks, duplicates: this.seenDuplicateIds };
  }
  private checkId(task: Task, context: MatrixContext): void {
    if (context.duplicates.has(task.id)) throw new Error(t("duplicateId", context.config.language));
  }
  private async checkSharedId(task: Task, current: MatrixConfig): Promise<void> {
    if (task.anchor === null || task.id !== task.anchor) return;
    const tasks = await this.host.store.loadTasks(current.source);
    if (tasks.filter(candidate => candidate.id === task.id).length > 1)
      throw new Error(t("duplicateId", current.language));
  }
  private checkSource(context: MatrixContext, current: MatrixConfig, path: string): void {
    if (!sameSource(context.config.source, current.source))
      throw new Error(t("actionSourceChanged", context.config.language));
    if (!this.host.store.pathInSource(path, current.source))
      throw new Error(t("sourceOutOfScope", context.config.language));
  }
  private checkAssignment(context: MatrixContext, current: MatrixConfig, task: Task): void {
    if (getTaskZone(task, context.config) !== getTaskZone(task, current))
      throw new Error(t("actionAssignmentChanged", context.config.language));
  }
  private sourceGuard(file: TFile, check: (matrix: MatrixConfig) => void): (contents: string, path: string) => void {
    return (contents, path) => {
      // A shared note supplies both the matrix and the task snapshot in this transaction.
      if (path === file.path) check(this.host.store.matrixFromContent(contents, this.id));
    };
  }
  private move(task: Task, destination: Zone, before?: Task, context = this.requireConfig(),
    dropContext?: MatrixContext): Promise<void> {
    return this.action(async () => {
      this.checkId(task, context);
      const check = (current: MatrixConfig): void => {
        this.checkSource(context, current, task.path);
        this.checkAssignment(context, current, task);
        if (before) {
          this.checkSource(context, current, before.path);
          if (getTaskZone(before, current) !== destination)
            throw new Error(t("actionAssignmentChanged", context.config.language));
        }
      };
      await this.checkSharedId(task, context.config);
      if (before) {
        this.checkId(before, dropContext ?? context);
        await this.host.store.assertTask(before);
      }
      const current = await this.host.store.loadMatrix(context.file, this.id);
      check(current);
      let id: string;
      try {
        // Anchored lines keep Task.id as the matrix key (path#^id for a foreign anchor).
        // A quadrant move must not rewrite a line that already has its anchor.
        if (task.anchor) {
          await this.host.store.assertTask(task);
          id = task.id;
        } else {
          id = await this.host.store.editTask(task, {}, this.sourceGuard(context.file, check));
        }
      } catch (error) {
        throw new Error(t("attachTaskError", context.config.language, {error: error instanceof Error ? error.message : String(error)}));
      }
      try {
        await this.host.store.updateMatrix(context.file, this.id, latest => {
          check(latest);
          const visible = before || dropContext ? this.visibleRootTasks(dropContext ?? context, latest)
            .filter(peer => getTaskZone(peer, latest) === destination) : undefined;
          const visibleIds = visible && orderedTasks(visible, destination, latest).map(peer => peer.id);
          return moveAssignment(latest, id, destination, before?.id, {previousId: task.id, visibleIds});
        }, contents => {
          if (task.anchor && task.path === context.file.path) this.host.store.assertTaskInContent(task, contents);
          if (before?.path === context.file.path) this.host.store.assertTaskInContent(before, contents);
        });
      } catch (error) {
        const key = task.anchor ? "writeQuadrantError" : "taskAnchorQuadrantFailed";
        throw new Error(t(key, context.config.language, {error: error instanceof Error ? error.message : String(error)}));
      }
    });
  }
  private changeTask(task: Task, change: TaskEdit, context = this.requireConfig()): Promise<void> {
    return this.action(async () => {
      this.checkId(task, context);
      const check = (current: MatrixConfig): void => {
        this.checkSource(context, current, task.path);
        if (change.remove) this.checkAssignment(context, current, task);
      };
      if (change.remove) await this.checkSharedId(task, context.config);
      const current = await this.host.store.loadMatrix(context.file, this.id);
      check(current);
      const id = await this.host.store.editTask(task, change, this.sourceGuard(context.file, check));
      const savedPosition = ZONES.some(zone => current.order[zone].includes(task.id));
      if (change.remove ? Boolean(task.anchor || savedPosition) : !task.anchor && savedPosition) {
        try {
          await this.host.store.updateMatrix(context.file, this.id, latest => {
            check(latest);
            const next = { ...latest, assignments: { ...latest.assignments }, order: { ...latest.order } };
            if (change.remove) delete next.assignments[task.id];
            for (const zone of ZONES) {
              next.order[zone] = change.remove ? next.order[zone].filter(key => key !== task.id)
                : next.order[zone].map(key => key === task.id ? id : key);
            }
            return next;
          });
        } catch (error) {
          const key = change.remove ? "taskDeletedCleanupFailed" : "taskOrderSaveFailed";
          this.notify(new Error(t(key, context.config.language,
            {error: error instanceof Error ? error.message : String(error)})));
        }
      }
    });
  }
  private newTask(zone: Zone, context: MatrixContext): void {
    const { config, file } = context;
    const defaultFile = config.source.kind === "file" ? null : config.inboxFile || "";
    new TaskInputModal(this.host.app, t("newTask", config.language), "", zone, defaultFile,
      (text, target, selected) => this.action(async () => {
        const path = selected ?? config.source.path;
        const check = (current: MatrixConfig): void => {
          this.checkSource(context, current, path);
          if (defaultFile !== null && selected === defaultFile && current.inboxFile !== defaultFile)
            throw new Error(t("actionSourceChanged", config.language));
        };
        const current = await this.host.store.loadMatrix(file, this.id);
        check(current);
        const id = await this.host.store.createTask(current, text, selected ?? undefined,
          this.sourceGuard(file, check));
        if (target && target !== "inbox") {
          try {
            await this.host.store.updateMatrix(file, this.id, latest => {
              this.checkSource(context, latest, path);
              return moveAssignment(latest, id, target);
            });
          } catch (error) {
            this.notify(new Error(t("taskAddedQuadrantFailed", config.language,
              {error: error instanceof Error ? error.message : String(error)})));
          }
        }
      }), config.source, config.language).open();
  }
  private editTask(task: Task, context: MatrixContext): void {
    const { language } = context.config;
    new TaskInputModal(this.host.app, t("editTask", language), task.text, null, null,
      (text) => this.changeTask(task, {text}, context), undefined, language).open();
  }
  private settings(context: MatrixContext): void {
    const { config, file } = context;
    new MatrixFormModal(this.host.app, config, next => this.action(async () => {
      const sourceChanged = !sameSource(config.source, next.source);
      if (!sourceChanged && next.inboxFile === config.inboxFile && next.subtasks === config.subtasks && next.language === config.language) return;
      const conflict = (): never => { throw new Error(t("settingsConflict", config.language)); };
      const merge = <T>(original: T, submitted: T, latest: T): T => {
        if (original === submitted) return latest;
        if (original !== latest && submitted !== latest) conflict();
        return submitted;
      };
      await this.host.store.updateMatrix(file, this.id, current => {
        if (sourceChanged && next.source.kind !== current.source.kind && !sameSource(config.source, current.source)) conflict();
        const source = {
          ...current.source,
          kind: merge(config.source.kind, next.source.kind, current.source.kind),
          path: merge(config.source.path, next.source.path, current.source.path),
          recursive: merge(config.source.recursive, next.source.recursive, current.source.recursive)
        };
        if (source.kind !== next.source.kind && next.inboxFile !== config.inboxFile) conflict();
        const inboxFile = merge(config.inboxFile, next.inboxFile, current.inboxFile);
        const subtasks = merge(config.subtasks, next.subtasks, current.subtasks);
        const language = merge(config.language, next.language, current.language);
        this.host.store.validateSource(source);
        if (source.kind === "folder" && inboxFile) {
          const target = this.host.app.vault.getAbstractFileByPath(inboxFile);
          if (!(target instanceof TFile) || target.extension !== "md" || !this.host.store.pathInSource(inboxFile, source))
            throw new Error(t("targetOutsideSource", config.language));
        }
        return { ...current, source, inboxFile, subtasks, language };
      });
    })).open();
  }
  private render(): void {
    this.renderComponent.unload();
    this.renderComponent = new Component();
    this.renderComponent.load();
    const context = this.requireConfig();
    const { config } = context;
    const root = this.root;
    root.empty();
    const header = root.createDiv({ cls: "em-header" });
    header.createEl("h3", { text: this.tr("matrixTitle") });
    const actions = header.createDiv({ cls: "em-header-actions" });
    const add = actions.createEl("button", { cls: "em-action-btn", text: this.tr("addTask") });
    this.bind(add, "click", () => this.newTask("inbox", context));
    const settings = actions.createEl("button", { cls: "em-action-btn", text: "⚙ " + this.tr("settings") });
    this.bind(settings, "click", () => this.settings(context));

    const roots = this.visibleRootTasks(context);
    const tabs = root.createDiv({ cls: "em-mobile-tabs" });
    for (const q of QUADRANTS) {
      const count = roots.filter(t => getTaskZone(t, config) === q).length;
      const tab = tabs.createEl("button", { text: `${this.shortName(q)} · ${count}`, cls: `em-tab ${q === this.active ? "em-tab-active" : ""}` });
      this.bind(tab, "click", () => { this.active = q; this.render(); });
    }

    const grid = root.createDiv({ cls: "em-grid" });
    for (const q of QUADRANTS) this.makeZone(grid, q, roots.filter(t => getTaskZone(t, config) === q), context);
    this.makeZone(root, "inbox", roots.filter(t => getTaskZone(t, config) === "inbox"), context);
    this.renderCompleted(root, context);
    if (this.seenDuplicateIds.size) root.createDiv({ cls: "em-warning", text: this.tr("duplicatesWarning") });
  }
  private shortName(q: Quadrant): string {
    return this.tr((({ do: "shortDo", schedule: "shortSchedule", delegate: "shortDelegate", eliminate: "shortEliminate" } as const)[q]));
  }
  private visibleRootTasks(context: MatrixContext, config = context.config): Task[] {
    const active = context.tasks.filter(t => !t.done);
    if (config.subtasks === "separate") return active;
    const byId = new Map(context.tasks.map(t => [t.id, t]));
    if (config.subtasks === "hidden") return active.filter(t => !t.parentId);
    // In nested mode child tasks are rendered inside their nearest unfinished ancestor.
    // A child of a completed parent becomes a visible root, so it won't be lost.
    return active.filter(t => !t.parentId || context.duplicates.has(t.parentId) ||
      !byId.get(t.parentId) || Boolean(byId.get(t.parentId)?.done));
  }
  private makeZone(container: HTMLElement, zone: Zone, items: Task[], context: MatrixContext): void {
    const { config } = context;
    const panel = container.createDiv({ cls: `em-zone em-${zone} ${zone === this.active ? "em-active" : ""}` });
    const heading = panel.createDiv({ cls: "em-zone-heading" });
    heading.createEl("strong", { text: this.tr(zone) });
    const toolbar = heading.createDiv({ cls: "em-zone-toolbar" });
    toolbar.createSpan({ text: String(items.length), cls: "em-count" });
    const plus = toolbar.createEl("button", { cls: "em-plus", text: "+", attr: { "aria-label": this.tr("addTo", {zone: this.tr(zone)}) } });
    this.bind(plus, "click", () => this.newTask(zone, context));
    const list = panel.createDiv({ cls: "em-zone-list" });
    const sorted = orderedTasks(items, zone, config);
    if (!sorted.length) list.createDiv({cls: "em-empty", text: this.tr("dragToZone")});
    for (const item of sorted) this.makeCard(list, item, 0, context, zone);
    this.bind(panel, "dragover", e => { e.preventDefault(); panel.addClass("em-drag-over"); });
    this.bind(panel, "dragleave", e => {
      const target = e.relatedTarget;
      const ownerNode = panel.ownerDocument.defaultView?.Node;
      if (!ownerNode || !(target instanceof ownerNode) || !panel.contains(target)) panel.removeClass("em-drag-over");
    });
    this.bind(panel, "drop", e => {
      e.preventDefault(); panel.removeClass("em-drag-over");
      this.drop(e.dataTransfer?.getData("text/plain"), zone, context);
    });
  }
  private drop(id: string | undefined, zone: Zone, context: MatrixContext, before?: Task): void {
    if (!id || id === before?.id) return;
    const drag = this.dragging;
    if (drag?.task.id === id) {
      void this.move(drag.task, zone, before, drag.context, context).catch(error => this.notify(error));
      return;
    }
    const task = context.tasks.find(t => t.id === id && !t.done);
    if (task) void this.move(task, zone, before, context, context).catch(error => this.notify(error));
  }
  private openCardMenu(event: MouseEvent, task: Task, canMove: boolean, context: MatrixContext): void {
    const menu = new Menu();
    if (canMove) {
      for (const zone of ZONES) {
        menu.addItem(item => item.setTitle(this.tr("moveTo", {zone: this.tr(zone)}))
          .setIcon("arrow-right").onClick(() => {
            void this.move(task, zone, undefined, context).catch(error => this.notify(error));
          }));
      }
      menu.addSeparator();
    }
    menu.addItem(item => item.setTitle(this.tr("editText")).setIcon("pencil")
      .onClick(() => this.editTask(task, context)));
    menu.addItem(item => item.setTitle(this.tr("openSource")).setIcon("file-text")
      .onClick(() => { void this.host.openTask(task).catch(err => this.notify(err)); }));
    const childCount = context.tasks.filter(t => t.parentId === task.id).length;
    menu.addItem(item => item.setTitle(this.tr("deleteTask")).setIcon("trash-2")
      .onClick(() => new ConfirmDeleteModal(this.host.app, task.text,
        () => this.changeTask(task, {remove: true}, context), context.config.language, childCount).open()));
    menu.showAtMouseEvent(event);
  }

  private makeCard(holder: HTMLElement, task: Task, depth: number, context: MatrixContext, zone?: Zone): void {
    const { config } = context;
    const card = holder.createDiv({ cls: "em-card" });
    if (depth) card.addClass("em-subtask");
    if (task.done) card.addClass("em-card-done");
    const canMove = depth === 0 && !task.done;
    const row = card.createDiv({ cls: "em-card-row" });
    if (canMove) {
      card.draggable = true;
      row.createSpan({text: "⠿", cls: "em-grip", attr: {title: this.tr("dragCard")}});
      this.bind(card, "dragstart", e => {
        this.dragging = {task, context};
        e.dataTransfer?.setData("text/plain", task.id);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      });
      this.bind(card, "dragend", () => { this.dragging = undefined; });
      this.bind(card, "dragover", e => e.preventDefault());
      this.bind(card, "drop", e => {
        e.preventDefault(); e.stopPropagation();
        if (zone) this.drop(e.dataTransfer?.getData("text/plain"), zone, context, task);
      });
    } else row.createSpan({ text: "•", cls: "em-grip-muted" });

    const checkbox = row.createEl("input", {
      type: "checkbox",
      attr: { "aria-label": task.done ? this.tr("markOpen") : this.tr("markDone") }
    });
    checkbox.checked = task.done;
    this.bind(checkbox, "change", () => {
      void this.changeTask(task, {done: checkbox.checked}, context).catch(error => {
        checkbox.checked = task.done;
        this.notify(error);
      });
    });

    const content = row.createDiv({ cls: "em-card-content" });
    const textEl = content.createDiv({ cls: "em-card-text" });
    // Render links, bold text and Obsidian ==highlights== as Markdown, not raw markers.
    void MarkdownRenderer.render(this.host.app, task.text, textEl, task.path, this.renderComponent)
      .catch(() => { textEl.setText(task.text); });
    const basename = task.path.split("/").pop() || task.path;
    const sourceLabel = task.group ? `${task.group} · ${basename}` : basename;
    content.createDiv({text: sourceLabel, cls: "em-card-source",
      attr: {title: this.tr("sourceLine", {path: task.path, line: task.line + 1})}});

    const more = row.createEl("button", { text: "⋯", cls: "em-card-menu", attr: {
      title: this.tr("actions"), "aria-label": this.tr("actions") } });
    this.bind(more, "click", e => { e.preventDefault(); e.stopPropagation();
      this.openCardMenu(e, task, canMove, context); });
    this.bind(card, "dblclick", e => { if (e.target === card || e.target === textEl) this.editTask(task, context); });

    if (config.subtasks === "nested" && !task.done && !context.duplicates.has(task.id)) {
      const children = context.tasks.filter(t => t.parentId === task.id && !t.done)
        .sort((a, b) => a.line - b.line);
      if (children.length) {
        const childHolder = card.createDiv({ cls: "em-children" });
        for (const child of children) this.makeCard(childHolder, child, depth + 1, context, zone);
      }
    }
  }
  private renderCompleted(root: HTMLElement, context: MatrixContext): void {
    const done = context.tasks.filter(t => t.done).sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
    const details = root.createEl("details", { cls: "em-completed" });
    const summary = details.createEl("summary");
    summary.createSpan({ text: "✓ " + this.tr("completed", {count: done.length}) });
    let rendered = false;
    const showDone = (): void => {
      if (rendered) return;
      rendered = true;
      if (!done.length) {
        details.createDiv({ text: this.tr("noCompleted"), cls: "em-empty" });
        return;
      }
      const list = details.createDiv({ cls: "em-completed-list" });
      for (const task of done) this.makeCard(list, task, 0, context);
    };
    // Remember the open state, but skip Markdown cards until the section is actually open.
    this.bind(details, "toggle", () => {
      this.completedOpen = details.open;
      if (details.open) showDone();
    });
    details.open = this.completedOpen;
    if (details.open) showDone();
  }
}
