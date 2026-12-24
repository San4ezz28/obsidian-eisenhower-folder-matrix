import type { Range } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { editorLivePreviewField, MarkdownPostProcessorContext } from "obsidian";
import { blockTokens, scanMarkdown, taskBlockTokens } from "./core";

const hiddenAnchor = Decoration.replace({});

function taskAnchorDecorations(view: EditorView): DecorationSet {
  const source = view.state.doc.toString();
  if (!source.includes("^")) return Decoration.none;
  const ranges: Range<Decoration>[] = [];
  for (const task of scanMarkdown(source, "")) {
    const start = view.state.doc.line(task.line + 1).from;
    for (const anchor of taskBlockTokens(task.raw)) {
      ranges.push(hiddenAnchor.range(start + anchor.start, start + anchor.end));
    }
  }
  return Decoration.set(ranges);
}

export class TaskAnchorPreview {
  private anchors = Decoration.none;
  private livePreview = false;
  decorations = Decoration.none;

  constructor(view: EditorView) {
    this.refresh(view, true);
  }

  update(update: ViewUpdate): void {
    if (update.docChanged || update.selectionSet || update.viewportChanged ||
      this.livePreview !== Boolean(update.state.field(editorLivePreviewField, false))) {
      this.refresh(update.view, update.docChanged);
    }
  }

  private refresh(view: EditorView, docChanged: boolean): void {
    const livePreview = Boolean(view.state.field(editorLivePreviewField, false));
    if (livePreview && (docChanged || !this.livePreview)) this.anchors = taskAnchorDecorations(view);
    this.livePreview = livePreview;
    if (!livePreview) {
      this.anchors = this.decorations = Decoration.none;
      return;
    }

    const ranges: Range<Decoration>[] = [];
    const selections = view.state.selection.ranges;
    for (const { from: start, to: end } of view.visibleRanges) {
      this.anchors.between(start, end, (from, to, decoration) => {
        if (from < start || to > end) return;
        // Reveal the source token as soon as the user reaches it with the cursor or a selection.
        if (selections.some(selection => selection.from <= to && selection.to >= from)) return;
        ranges.push(decoration.range(from, to));
      });
    }
    this.decorations = Decoration.set(ranges);
  }
}

export const taskAnchorPreview = ViewPlugin.fromClass(TaskAnchorPreview, {
  decorations: preview => preview.decorations
});

const TASK_ITEM = "li.task-list-item";
const SKIP_TEXT_IN = "ul, ol, pre, code, a, script, style, svg, .internal-embed, .em-reading-task-anchor";

function textNodes(parent: HTMLElement): Text[] {
  const nodes: Text[] = [];
  parent.childNodes.forEach(node => {
    if (node.nodeType === node.TEXT_NODE) nodes.push(node as Text);
    if (node.nodeType !== node.ELEMENT_NODE) return;
    const element = node as HTMLElement;
    if (!element.matches(SKIP_TEXT_IN)) nodes.push(...textNodes(element));
  });
  return nodes;
}

export function hideRenderedTaskAnchors(root: HTMLElement, context: MarkdownPostProcessorContext): void {
  const candidates = [];
  const items = Array.from(root.querySelectorAll<HTMLElement>(TASK_ITEM));
  if (root.matches(TASK_ITEM)) items.unshift(root);
  for (const item of items) {
    const tokens = textNodes(item).flatMap(node => blockTokens(node.data)
      .filter(token => token.em).map(token => ({ node, ...token })));
    if (tokens.length === 1) candidates.push(tokens[0]);
  }
  if (!candidates.length) return;

  // Obsidian already handles normal trailing block IDs. Confirm any literal candidate against
  // the Markdown source before hiding it, since escaped caret words can also be visible in HTML.
  const section = context.getSectionInfo(root);
  if (!section) return;
  const anchors = new Set(scanMarkdown(section.text, context.sourcePath).map(task => task.anchor));
  const source = section.text.toLowerCase();
  for (const { node, id, start, end } of candidates) {
    const normalized = id.toLowerCase();
    if (!anchors.has(normalized)) continue;
    const token = `^${normalized}`;
    if (source.indexOf(token) !== source.lastIndexOf(token)) continue;
    const span = node.parentElement?.createSpan({ cls: "em-reading-task-anchor" });
    if (!span) continue;
    const tail = node.splitText(start);
    tail.splitText(end - start);
    tail.replaceWith(span);
    span.appendChild(tail);
  }
}
