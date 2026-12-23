import { t } from "./i18n";
import { emptyOrder, MatrixConfig, newId, Quadrant, QUADRANTS, Source, Task, Zone, ZONES } from "./types";

export const FENCE = "eisenhower-matrix";
const TASK_LINE = /^([ \t]*)([-*+]|\d+[.)])([ \t]+)\[([ xX])\]([ \t]+)(.*)$/;
// Obsidian tasks may live inside callouts/Markdown blockquotes: > - [ ] and >     - [ ].
// Keep the exact quote prefix for round-trip source edits.
function splitQuotePrefix(line: string): { prefix: string; body: string } {
  const prefix = /^([ \t]*(?:>[ \t]?)+)/.exec(line)?.[1] || "";
  return { prefix, body: line.slice(prefix.length) };
}
const MATRIX_KEYS = ["version", "id", "source", "inboxFile", "subtasks", "language", "assignments", "order"];
const SOURCE_KEYS = ["kind", "path", "recursive"];
// Obsidian block IDs can be as short as one character. Foreign IDs anchor the
// task only when they are the final token.
const BLOCK_TOKEN = /(?:^|[ \t])(\^([A-Za-z0-9-]+))(?=[ \t]|$)/g;
const EM_ANCHOR = /^em-[a-z0-9-]{8,64}$/i;

interface BlockToken { id: string; em: boolean; start: number; end: number }

export function blockTokens(text: string): BlockToken[] {
  const tokens: BlockToken[] = [];
  const re = new RegExp(BLOCK_TOKEN.source, "g");
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const id = match[2];
    const em = EM_ANCHOR.test(id);
    const start = match.index + match[0].length - match[1].length;
    tokens.push({ id, em, start, end: start + match[1].length });
  }
  return tokens;
}
function textWithoutToken(text: string, token: BlockToken): string {
  const before = text.slice(0, token.start).replace(/[ \t]+$/, "");
  const after = text.slice(token.end).replace(/^[ \t]+/, "");
  return (before && after ? `${before} ${after}` : before || after).trim();
}
// Obsidian treats a block id as a reference only at the end of the line.
function trailingForeign(text: string, tokens: BlockToken[]): BlockToken | null {
  const last = tokens[tokens.length - 1];
  return last && !last.em && last.end === text.trimEnd().length ? last : null;
}

// Keep the existing guard for caret words while treating short literals such as
// "2 ^3 times" as ordinary text. A short token at the end can be a block ID.
export function protectedBlockTokens(text: string): BlockToken[] {
  const end = text.trimEnd().length;
  return blockTokens(text).filter(token => token.em || token.id.length >= 4 || token.end === end);
}
function unknownKeys(value: object, known: readonly string[]): string[] {
  return Object.keys(value).filter(key => !known.includes(key)).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
}
function assignUnknown(target: Record<string, unknown>, source: object, known: readonly string[]): void {
  const bag = source as Record<string, unknown>;
  for (const key of unknownKeys(source, known)) {
    Object.defineProperty(target, key, { value: bag[key], enumerable: true, configurable: true, writable: true });
  }
}
// `.` / `..` / empty segments are traversal. A leading dot hides vault metadata such as .obsidian.
// _fit and other scan exclusions are intentionally not rejected here.
function unsafeVaultPath(normalized: string): boolean {
  const segments = normalized.split("/");
  if (segments.some(segment => segment === "" || segment === "." || segment === "..")) return true;
  return segments[0].startsWith(".");
}

export function normalizeVaultPath(path: string): string {
  return path.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").replace(/\/+/g, "/");
}
export function isPathInside(path: string, folder: string, recursive: boolean): boolean {
  const f = normalizeVaultPath(folder);
  const p = normalizeVaultPath(path);
  return Boolean(f) && p.startsWith(f + "/") && (recursive || !p.slice(f.length + 1).includes("/"));
}
export function validSource(source: Source): boolean {
  const path = source?.path ? normalizeVaultPath(source.path) : "";
  if (!path || unsafeVaultPath(path) || (source.recursive !== undefined && typeof source.recursive !== "boolean")) return false;
  return source.kind === "folder" || (source.kind === "file" && source.path.toLowerCase().endsWith(".md"));
}
function orderedSource(source: Source, path: string, recursive: boolean): Source {
  const ordered: Record<string, unknown> = { kind: source.kind, path, recursive };
  assignUnknown(ordered, source, SOURCE_KEYS);
  return ordered as unknown as Source;
}
export function createMatrix(source: Source, subtasks: MatrixConfig["subtasks"] = "nested", inboxFile = "", language: MatrixConfig["language"] = "auto"): MatrixConfig {
  const normalized: Source = { ...source, path: normalizeVaultPath(source.path) };
  if (!validSource(normalized)) throw new Error(t("invalidSource"));
  return {
    version: 1, id: newId(), source: normalized,
    inboxFile: normalizeVaultPath(inboxFile), subtasks, language, assignments: {}, order: emptyOrder()
  };
}
export function encodeMatrix(matrix: MatrixConfig): string {
  const ordered: Record<string, unknown> = {
    version: matrix.version, id: matrix.id,
    source: orderedSource(matrix.source, matrix.source.path, matrix.source.recursive),
    inboxFile: matrix.inboxFile, subtasks: matrix.subtasks, language: matrix.language,
    assignments: matrix.assignments, order: matrix.order
  };
  assignUnknown(ordered, matrix, MATRIX_KEYS);
  return JSON.stringify(ordered, null, 2);
}
export function makeMatrixNote(matrix: MatrixConfig): string {
  return `# ${t("matrixTitle", matrix.language)}\n\n${matrixHelpCallout(matrix.language)}\n\n\`\`\`${FENCE}\n${encodeMatrix(matrix)}\n\`\`\`\n`;
}
/** A collapsed native Obsidian callout, never inserted inside the matrix JSON fence. */
export function matrixHelpCallout(language: MatrixConfig["language"] = "auto"): string {
  return `> [!info]- ${t("calloutTitle", language)}\n> ${t("calloutBody", language)}`;
}

/** Opt-in migration: only replace the exact historic hint in a matrix note. */
export function convertLegacyHelp(content: string): string {
  const { blocks, legacyHelp, hasHelp } = writableMatrixNote(content);
  if (!blocks.length) return content;
  if (hasHelp) return content;
  if (blocks.length !== 1 || legacyHelp.length > 1) throw new Error(t("notUniqueMatrix"));
  const { block, eol } = blocks[0];
  const hint = legacyHelp[0];
  const callout = matrixHelpCallout(block.matrix.language).replace(/\n/g, hint?.eol || eol);
  if (hint) return content.slice(0, hint.start) + callout + content.slice(hint.start + LEGACY_HELP.length);
  // No hint, e.g. a matrix created in v0.1.3: insert only on explicit command.
  const before = content.slice(0, block.start);
  const gap = before && !/(?:^|\n)[ \t]*\r?\n$/.test(before) ? eol : "";
  return before + gap + callout + eol + eol + content.slice(block.start);
}

export function validateMatrix(value: unknown): MatrixConfig {
  if (!value || typeof value !== "object") throw new Error(t("jsonMissing"));
  const obj = value as Partial<MatrixConfig>;
  if (obj.version !== 1 || typeof obj.id !== "string" || !/^em-[a-z0-9-]+$/i.test(obj.id))
    throw new Error(t("invalidVersion"));
  if (!obj.source || !validSource(obj.source)) throw new Error(t("invalidSource"));
  if (!["nested", "separate", "hidden"].includes(String(obj.subtasks))) throw new Error(t("invalidSubtasks"));
  if (obj.language !== undefined && !["auto", "ru", "en"].includes(String(obj.language))) throw new Error(t("invalidLanguage"));
  if (!obj.assignments || typeof obj.assignments !== "object" || Array.isArray(obj.assignments))
    throw new Error(t("invalidAssignments"));
  for (const v of Object.values(obj.assignments)) if (!QUADRANTS.includes(v as Quadrant)) throw new Error(t("invalidQuadrant"));
  const order = emptyOrder();
  for (const zone of ZONES) {
    const seq = obj.order?.[zone];
    if (seq !== undefined && (!Array.isArray(seq) || seq.some(x => typeof x !== "string")))
      throw new Error(t("invalidOrder"));
    order[zone] = seq ?? [];
  }
  const ordered: Record<string, unknown> = {
    version: 1, id: obj.id,
    source: orderedSource(obj.source, normalizeVaultPath(obj.source.path), Boolean(obj.source.recursive)),
    inboxFile: normalizeVaultPath(String(obj.inboxFile || "")),
    subtasks: obj.subtasks!, language: obj.language ?? "auto", assignments: { ...obj.assignments }, order
  };
  assignUnknown(ordered, obj as object, MATRIX_KEYS);
  return ordered as unknown as MatrixConfig;
}
export function decodeMatrix(text: string): MatrixConfig {
  try { return validateMatrix(JSON.parse(text)); }
  catch (e) { throw new Error(t("configError", "auto", {error: e instanceof Error ? e.message : String(e)})); }
}

const LEGACY_HELP = "> Открой заметку в режиме чтения (Reading view). Для изменения настроек нажми ⚙ в самой матрице.";
const HELP_CALLOUT = /^> \[!info\]- (?:Как пользоваться матрицей|How to use the matrix)[ \t]*$/;

interface MatrixBlock { matrix: MatrixConfig; start: number; end: number }
interface LocatedMatrix { block: MatrixBlock; jsonStart: number; jsonEnd: number; eol: string }
interface MatrixNoteScan {
  blocks: LocatedMatrix[];
  damaged: boolean;
  legacyHelp: { start: number; eol: string }[];
  hasHelp: boolean;
}
type MarkdownComment = "<!--" | "%%";

export function hasMergeConflict(content: string): boolean {
  // A line of = can be a Setext underline. The other marker lines also catch incomplete conflicts.
  return /^\uFEFF?(?:<{7,}|\|{7,}|>{7,})(?:[ \t].*)?$/m.test(content);
}

function isEscaped(line: string, index: number): boolean {
  let start = index;
  while (start > 0 && line[start - 1] === "\\") start--;
  return (index - start) % 2 === 1;
}

function matrixCommentAfter(line: string, current: MarkdownComment | null): MarkdownComment | null {
  const tokens = /<!--|%%|`+/g;
  let offset = 0;
  while (offset < line.length) {
    if (current) {
      const closer = current === "<!--" ? "-->" : "%%";
      const close = line.indexOf(closer, offset);
      if (close < 0) return current;
      offset = close + closer.length;
      current = null;
      continue;
    }
    tokens.lastIndex = offset;
    const token = tokens.exec(line);
    if (!token) break;
    offset = tokens.lastIndex;
    if (isEscaped(line, token.index)) {
      offset = token.index + 1;
      continue;
    }
    if (token[0].startsWith("`")) {
      const close = closingBacktick(line, token.index, token[0].length);
      if (close >= 0) offset = close + token[0].length;
    } else {
      current = token[0] === "<!--" ? "<!--" : "%%";
    }
  }
  return current;
}

function scanMatrixNote(content: string): MatrixNoteScan {
  const result: MatrixNoteScan = { blocks: [], damaged: false, legacyHelp: [], hasHelp: false };
  if (!content.includes(`\`\`\`${FENCE}`)) return result;
  const lines = content.split(/\r?\n/);
  let frontmatter = hasClosingFrontmatter(lines);
  let fence: {
    char: string; size: number; quoteDepth: number; listIndent: number;
    matrix?: { start: number; jsonStart: number; eol: string };
  } | null = null;
  let comment: MarkdownComment | null = null;
  let commentQuoteDepth = 0;
  let listIndent = 0;
  let listQuoteDepth = 0;
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const start = offset;
    const end = start + line.length;
    const eol = i === lines.length - 1 ? "" : content[end] === "\r" ? "\r\n" : "\n";
    offset = end + eol.length;
    if (frontmatter) {
      if (i !== 0 && /^(---|\.\.\.)\s*$/.test(line)) frontmatter = false;
      continue;
    }
    const { prefix, body } = /^ {0,3}>/.test(line) ? splitQuotePrefix(line) : { prefix: "", body: line };
    const quoteDepth = prefix.replace(/[^>]/g, "").length;
    const indent = leadingIndent(body);
    const blank = body.trim() === "";
    if (listIndent && (quoteDepth !== listQuoteDepth || (!blank && indent < listIndent))) listIndent = 0;
    // A fenced example in a list or quote ends when the Markdown container ends.
    if (fence) {
      const outOfList = quoteDepth === fence.quoteDepth ? !blank && indent < fence.listIndent
        : fence.quoteDepth === 0 && leadingIndent(line) < fence.listIndent;
      if (quoteDepth < fence.quoteDepth || outOfList) fence = null;
    }
    if (fence) {
      const marker = indent <= fence.listIndent + 3 ? fenceMarker(body) : null;
      if (quoteDepth !== fence.quoteDepth || !marker || marker.char !== fence.char ||
          marker.size < fence.size || marker.rest.trim()) continue;
      if (fence.matrix) {
        const { start: blockStart, jsonStart, eol: blockEol } = fence.matrix;
        const jsonEnd = Math.max(jsonStart, start - (content[start - 2] === "\r" ? 2 : 1));
        try {
          const matrix = decodeMatrix(content.slice(jsonStart, jsonEnd));
          result.blocks.push({ block: { matrix, start: blockStart, end }, jsonStart, jsonEnd, eol: blockEol });
        } catch {
          result.damaged = true;
        }
      }
      fence = null;
      continue;
    }
    const marker = indent <= listIndent + 3 ? fenceMarker(body) : null;
    if (comment && quoteDepth < commentQuoteDepth) comment = null;
    if (!comment && marker && (marker.char === "~" || !marker.rest.includes("`"))) {
      fence = { char: marker.char, size: marker.size, quoteDepth, listIndent };
      if (line.replace(/[ \t]+$/, "") === `\`\`\`${FENCE}`) fence.matrix = { start, jsonStart: offset, eol };
      continue;
    }
    if (!comment) {
      if (line.trimEnd() === LEGACY_HELP) result.legacyHelp.push({ start, eol });
      if (HELP_CALLOUT.test(line)) result.hasHelp = true;
      // Space-indented continuation lines can contain fences. Thematic breaks are not list items.
      if (!/^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,})$/.test(body)) {
        const item = /^( {0,3}(?:[-+*]|1[.)]))( {1,4})(?=\S)/.exec(body);
        if (item) {
          listIndent = item[0].length;
          listQuoteDepth = quoteDepth;
        }
      }
    }
    if (comment || !/^ {4}|^\t/.test(body)) {
      if (!comment) commentQuoteDepth = quoteDepth;
      comment = matrixCommentAfter(line, comment);
    }
  }
  if (fence?.matrix) result.damaged = true;
  return result;
}

export function inspectMatrixNote(content: string): { blocks: MatrixBlock[]; damaged: boolean } {
  const { blocks, damaged } = scanMatrixNote(content);
  return { blocks: blocks.map(found => found.block), damaged };
}

export function readMatrixBlocks(content: string): MatrixBlock[] {
  return inspectMatrixNote(content).blocks;
}

function writableMatrixNote(content: string): MatrixNoteScan {
  if (hasMergeConflict(content)) throw new Error(t("matrixDamaged"));
  const note = scanMatrixNote(content);
  if (note.damaged) throw new Error(t("matrixDamaged"));
  return note;
}

export function replaceMatrixBlock(content: string, id: string, transform: (current: MatrixConfig) => MatrixConfig): string {
  const { blocks } = writableMatrixNote(content);
  const matches = blocks.filter(found => found.block.matrix.id === id);
  if (matches.length !== 1) throw new Error(t("notUniqueMatrix"));
  const { block, jsonStart, jsonEnd, eol } = matches[0];
  const next = validateMatrix(transform(block.matrix));
  if (next.id !== id) throw new Error(t("immutableId"));
  const json = encodeMatrix(next).replace(/\n/g, eol);
  return content.slice(0, jsonStart) + json + content.slice(jsonEnd);
}
function indentOf(whitespace: string): number { return whitespace.replace(/\t/g, "    ").length; }
function matchTask(line: string): RegExpExecArray | null {
  return TASK_LINE.exec(splitQuotePrefix(line).body);
}
export function hasAmbiguousTaskAnchor(line: string): boolean {
  const match = matchTask(line);
  return Boolean(match && blockTokens(match[6]).filter(token => token.em).length > 1);
}
export function taskBlockTokens(line: string): BlockToken[] {
  const match = matchTask(line);
  if (!match) return [];
  const text = match[6];
  const tokens = blockTokens(text);
  const ids = tokens.filter(token => token.em);
  if (ids.length > 1) return [];
  const foreign = trailingForeign(text, tokens);
  if (foreign) ids.push(foreign);
  const offset = line.length - text.length;
  return ids.map(token => ({ ...token, start: offset + token.start, end: offset + token.end }));
}
export function parseTaskLine(line: string): { text: string; done: boolean; indent: number; anchor: string | null } | null {
  const match = matchTask(line);
  if (!match) return null;
  const rawText = match[6];
  const tokens = blockTokens(rawText);
  const em = tokens.filter(token => token.em);
  const foreign = trailingForeign(rawText, tokens);
  // Exactly one ^em- is the anchor even beside a foreign token; only that em token leaves the display text.
  // Two or more ^em- tokens are ambiguous, so the raw text stays intact and there is no anchor.
  let text = rawText.trim();
  let anchor: string | null = null;
  if (em.length === 1) {
    anchor = em[0].id.toLowerCase();
    text = textWithoutToken(rawText, em[0]);
  } else if (em.length === 0 && foreign) {
    anchor = foreign.id;
    text = textWithoutToken(rawText, foreign);
  }
  return {
    text, done: match[4].toLowerCase() === "x",
    indent: indentOf(match[1]), anchor
  };
}
function stableTaskId(path: string, anchor: string | null, line: number, raw: string): string {
  if (!anchor) return ephemeralId(path, line, raw);
  // ^em- ids are unique across the vault. A foreign block id is unique only inside one file.
  if (EM_ANCHOR.test(anchor)) return anchor;
  return `${path}#^${anchor}`;
}
export function ephemeralId(path: string, line: number, raw: string): string {
  // Coordinates only identify unclassified tasks until a stable block ID is assigned.
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) hash = Math.imul(hash ^ raw.charCodeAt(i), 16777619);
  return `u:${encodeURIComponent(path)}:${line}:${(hash >>> 0).toString(36)}`;
}
function hasClosingFrontmatter(lines: string[]): boolean {
  if (lines[0]?.trim() !== "---") return false;
  for (let i = 1; i < lines.length; i++) if (/^(---|\.\.\.)\s*$/.test(lines[i])) return true;
  return false;
}
function fenceMarker(body: string): { char: string; size: number; rest: string } | null {
  // Indent is unlimited: a fence nested in a list is often four or more spaces in.
  const marker = /^(\s*)(`{3,}|~{3,})(.*)$/.exec(body);
  if (!marker) return null;
  return { char: marker[2][0], size: marker[2].length, rest: marker[3] };
}
function leadingIndent(line: string): number {
  return indentOf(/^([ \t]*)/.exec(line)?.[1] ?? "");
}

function trimListIndent(indents: number[], indent: number): number {
  while (indents.length && indent < indents[indents.length - 1]) indents.pop();
  return indents[indents.length - 1] ?? 0;
}

function isQuoteLine(line: string): boolean {
  return /^\s*>/.test(line);
}
// A real paragraph at column 0 ends the open list. Blank lines do not.
function breaksParentStack(line: string): boolean {
  return line.trim() !== "" && !isQuoteLine(line) && leadingIndent(line) === 0;
}
function closingBacktick(line: string, open: number, size: number): number {
  for (let j = open + size; j < line.length; j++) {
    if (line[j] !== "`") continue;
    let n = 0;
    while (j + n < line.length && line[j + n] === "`") n++;
    if (n === size) return j;
    j += n - 1;
  }
  return -1;
}
function maskPercentComments(line: string, inComment: boolean): { visible: string; inComment: boolean } {
  let visible = "";
  let i = 0;
  while (i < line.length) {
    // %% inside a matched inline code span is not a comment marker.
    if (!inComment && line[i] === "`") {
      let size = 1;
      while (i + size < line.length && line[i + size] === "`") size++;
      const close = closingBacktick(line, i, size);
      if (close >= 0) {
        const end = close + size;
        visible += line.slice(i, end);
        i = end;
        continue;
      }
      visible += "`";
      i++;
      continue;
    }
    if (i + 1 < line.length && line[i] === "%" && line[i + 1] === "%" &&
        (inComment || !isEscaped(line, i))) {
      inComment = !inComment;
      i += 2;
      continue;
    }
    if (!inComment) visible += line[i];
    i++;
  }
  return { visible, inComment };
}
export function scanMarkdown(content: string, path: string): Task[] {
  const lines = content.split(/\r?\n/);
  const tasks: Task[] = [];
  const parents: Task[] = [];
  const listIndents: number[][] = [[]];
  let fence: { char: string; size: number } | null = null;
  // A leading --- is frontmatter only when a closing --- or ... exists. Otherwise it is a rule.
  let frontmatter = hasClosingFrontmatter(lines);
  let htmlComment = false;
  let percentComment = false;
  let calloutGroup: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (frontmatter) {
      if (i !== 0 && /^(---|\.\.\.)\s*$/.test(line)) frontmatter = false;
      continue;
    }
    // A quote itself can be part of indented code. Resolve the surrounding
    // list first so nested list items and callouts remain valid Markdown.
    const indent = leadingIndent(line);
    const outerList = line.trim() ? trimListIndent(listIndents[0], indent) : 0;
    const { prefix, body } = indent < outerList + 4 ? splitQuotePrefix(line) : { prefix: "", body: line };
    if (fence) {
      const marker = fenceMarker(body);
      if (marker && marker.char === fence.char && marker.size >= fence.size && !marker.rest.trim()) fence = null;
      continue;
    }
    if (htmlComment) {
      if (line.includes("-->")) htmlComment = false;
      continue;
    }
    if (/^\s*<!--/.test(body)) {
      htmlComment = !line.includes("-->");
      continue;
    }
    const quoteDepth = prefix.replace(/[^>]/g, "").length;
    if (listIndents.length > quoteDepth + 1) listIndents.length = quoteDepth + 1;
    const indents = listIndents[quoteDepth] ?? (listIndents[quoteDepth] = []);
    const bodyIndent = leadingIndent(body);
    const listIndent = body.trim() ? trimListIndent(indents, bodyIndent) : 0;
    if (bodyIndent >= listIndent + 4) continue;
    // %% comments, including multiline ones, are not tasks and must not toggle fences.
    const masked = maskPercentComments(line, percentComment);
    const hidden = (percentComment || line.includes("%%")) && masked.visible.trim() === "";
    percentComment = masked.inComment;
    if (hidden) continue;
    const marker = fenceMarker(body);
    if (marker) {
      fence = { char: marker.char, size: marker.size };
      if (!isQuoteLine(line)) calloutGroup = undefined;
      if (breaksParentStack(line)) parents.length = 0;
      continue;
    }
    // Callout labels apply only inside that blockquote. A later plain line or heading drops the label.
    const callout = /^\s*\[![^\]]+\][+-]?\s*(.*)$/.exec(body);
    if (callout) {
      parents.length = 0;
      calloutGroup = callout[1].split(" · ")[0].trim() || undefined;
    } else if (/^\s*#{1,6}\s/.test(body)) {
      parents.length = 0;
      calloutGroup = undefined;
    } else if (!isQuoteLine(line)) {
      calloutGroup = undefined;
    }
    const item = /^[ \t]*([-+*]|\d+[.)])([ \t]+)(?=\S)/.exec(body);
    let padding = 0;
    if (item && !/^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(body.trimStart())) {
      // Tabs advance to the next column divisible by four, including after
      // an ordered list marker. Five or more spaces start list-item code.
      const markerEnd = bodyIndent + item[1].length;
      let column = markerEnd;
      for (const ch of item[2]) column += ch === "\t" ? 4 - column % 4 : 1;
      padding = column - markerEnd;
      indents.push(markerEnd + (padding <= 4 ? padding : 1));
    }
    const parsed = padding <= 4 ? parseTaskLine(line) : null;
    if (!parsed) {
      if (breaksParentStack(line)) parents.length = 0;
      continue;
    }
    while (parents.length && parents[parents.length - 1].indent >= parsed.indent) parents.pop();
    // Blank checkboxes in templates are placeholders, not actionable tasks.
    if (!parsed.text.trim()) continue;
    const task: Task = {
      id: stableTaskId(path, parsed.anchor, i, line), anchor: parsed.anchor,
      path, line: i, raw: line, text: parsed.text, done: parsed.done,
      group: isQuoteLine(line) ? calloutGroup : undefined,
      indent: parsed.indent, parentId: parents.length ? parents[parents.length - 1].id : null
    };
    tasks.push(task);
    parents.push(task);
  }
  return tasks;
}
export function getTaskZone(task: Task, config: MatrixConfig): Zone {
  const q = config.assignments[task.id];
  return q && QUADRANTS.includes(q) ? q : "inbox";
}
export function orderedTasks(items: Task[], zone: Zone, config: MatrixConfig): Task[] {
  const sequence = config.order[zone] || [];
  const lookup = new Map(sequence.map((id, i) => [id, i]));
  return [...items].sort((a, b) => {
    const i = lookup.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const j = lookup.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    return i - j || a.path.localeCompare(b.path) || a.line - b.line;
  });
}
export function moveAssignment(state: MatrixConfig, id: string, to: Zone, before?: string,
  placement?: { previousId: string; visibleIds?: readonly string[] }): MatrixConfig {
  const next = validateMatrix(state);
  for (const zone of ZONES) next.order[zone] = next.order[zone].filter(x => x !== id && x !== placement?.previousId);
  if (to === "inbox") delete next.assignments[id];
  else next.assignments[id] = to;
  const order = next.order[to];
  if (placement?.visibleIds && (!before || !order.includes(before))) {
    // Implicit positions follow the saved order. Save the visible prefix up
    // to the drop target so the moved task also stays after preceding cards.
    const visible = placement.visibleIds;
    const through = before ? visible.indexOf(before) + 1 : visible.length;
    const known = new Set([...order, id, placement.previousId]);
    for (const peer of visible.slice(0, through)) {
      if (known.has(peer)) continue;
      known.add(peer);
      order.push(peer);
    }
  }
  const index = before ? order.indexOf(before) : -1;
  if (index < 0) order.push(id); else order.splice(index, 0, id);
  return next;
}
// Replace only the target physical line; preserve other text and original EOL bytes.
export function replaceLine(data: string, line: number, replacement: string | null): string {
  const matches = [...data.matchAll(/[^\r\n]*(?:\r?\n|$)/g)].filter(m => m[0].length || m.index! < data.length);
  if (line < 0 || line >= matches.length) throw new Error(t("lineMissing"));
  const m = matches[line];
  const end = m[0].endsWith("\r\n") ? "\r\n" : m[0].endsWith("\n") ? "\n" : "";
  const next = replacement === null ? "" : replacement + end;
  return data.slice(0, m.index!) + next + data.slice(m.index! + m[0].length);
}
export function rewriteTaskLine(raw: string, done: boolean, text: string | undefined, id: string): string {
  const match = matchTask(raw);
  if (!match) throw new Error(t("lineNotTask"));
  const rawText = match[6];
  const tokens = blockTokens(rawText);
  const em = tokens.filter(token => token.em);
  if (em.length > 1) throw new Error(t("taskIdChanged"));
  if (em.length === 1 && em[0].id.toLowerCase() !== id.toLowerCase()) throw new Error(t("taskIdChanged"));
  if (text !== undefined && (!text.trim() || /[\r\n]/.test(text))) throw new Error(t("taskMustOneLine"));

  const foreign = trailingForeign(rawText, tokens);
  const anchor = em[0] ?? foreign;
  const display = anchor ? textWithoutToken(rawText, anchor) : rawText.trim();
  let nextText = rawText;
  if (text !== undefined && text.trim() !== display) {
    // Keep previously visible caret words, including their original occurrence count.
    const kept = blockTokens(display).map(token => token.id);
    const edited = text.trim();
    for (const token of protectedBlockTokens(edited)) {
      const index = kept.indexOf(token.id);
      if (index < 0) throw new Error(t("differentBlockId"));
      kept.splice(index, 1);
    }
    const trailingSpace = rawText.slice(rawText.trimEnd().length);
    nextText = edited;
    if (anchor) {
      if (foreign && anchor.em) {
        // Keep the native link in a legacy line with both IDs, even when
        // the edited text omits the foreign ID.
        const editedForeign = trailingForeign(edited, blockTokens(edited));
        const body = editedForeign?.id === foreign.id
          ? edited.slice(0, editedForeign.start).trimEnd() : edited;
        nextText = `${body ? body + " " : ""}^${anchor.id} ^${foreign.id}`;
      } else nextText = `${edited} ^${anchor.id}`;
    }
    nextText += trailingSpace;
  }
  if (!anchor) {
    const end = nextText.trimEnd().length;
    nextText = `${nextText.slice(0, end)} ^${id}${nextText.slice(end)}`;
  }
  const textStart = raw.length - rawText.length;
  const checkbox = textStart - match[5].length - 2;
  const checkboxValue = done === (match[4].toLowerCase() === "x") ? match[4] : done ? "x" : " ";
  return raw.slice(0, checkbox) + checkboxValue + raw.slice(checkbox + 1, textStart) + nextText;
}
