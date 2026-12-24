/* Eisenhower Folder Matrix 1.0.1 – generated. Do not edit. */
const __modules = {
"src/anchors.ts": function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.taskAnchorPreview = exports.TaskAnchorPreview = void 0;
exports.hideRenderedTaskAnchors = hideRenderedTaskAnchors;
const view_1 = require("@codemirror/view");
const obsidian_1 = require("obsidian");
const core_1 = require("./core");
const hiddenAnchor = view_1.Decoration.replace({});
function taskAnchorDecorations(view) {
    const source = view.state.doc.toString();
    if (!source.includes("^"))
        return view_1.Decoration.none;
    const ranges = [];
    for (const task of (0, core_1.scanMarkdown)(source, "")) {
        const start = view.state.doc.line(task.line + 1).from;
        for (const anchor of (0, core_1.taskBlockTokens)(task.raw)) {
            ranges.push(hiddenAnchor.range(start + anchor.start, start + anchor.end));
        }
    }
    return view_1.Decoration.set(ranges);
}
class TaskAnchorPreview {
    constructor(view) {
        this.anchors = view_1.Decoration.none;
        this.livePreview = false;
        this.decorations = view_1.Decoration.none;
        this.refresh(view, true);
    }
    update(update) {
        if (update.docChanged || update.selectionSet || update.viewportChanged ||
            this.livePreview !== Boolean(update.state.field(obsidian_1.editorLivePreviewField, false))) {
            this.refresh(update.view, update.docChanged);
        }
    }
    refresh(view, docChanged) {
        const livePreview = Boolean(view.state.field(obsidian_1.editorLivePreviewField, false));
        if (livePreview && (docChanged || !this.livePreview))
            this.anchors = taskAnchorDecorations(view);
        this.livePreview = livePreview;
        if (!livePreview) {
            this.anchors = this.decorations = view_1.Decoration.none;
            return;
        }
        const ranges = [];
        const selections = view.state.selection.ranges;
        for (const { from: start, to: end } of view.visibleRanges) {
            this.anchors.between(start, end, (from, to, decoration) => {
                if (from < start || to > end)
                    return;
                // Reveal the source token as soon as the user reaches it with the cursor or a selection.
                if (selections.some(selection => selection.from <= to && selection.to >= from))
                    return;
                ranges.push(decoration.range(from, to));
            });
        }
        this.decorations = view_1.Decoration.set(ranges);
    }
}
exports.TaskAnchorPreview = TaskAnchorPreview;
exports.taskAnchorPreview = view_1.ViewPlugin.fromClass(TaskAnchorPreview, {
    decorations: preview => preview.decorations
});
const TASK_ITEM = "li.task-list-item";
const SKIP_TEXT_IN = "ul, ol, pre, code, a, script, style, svg, .internal-embed, .em-reading-task-anchor";
function textNodes(parent) {
    const nodes = [];
    parent.childNodes.forEach(node => {
        if (node.nodeType === node.TEXT_NODE)
            nodes.push(node);
        if (node.nodeType !== node.ELEMENT_NODE)
            return;
        const element = node;
        if (!element.matches(SKIP_TEXT_IN))
            nodes.push(...textNodes(element));
    });
    return nodes;
}
function hideRenderedTaskAnchors(root, context) {
    const candidates = [];
    const items = Array.from(root.querySelectorAll(TASK_ITEM));
    if (root.matches(TASK_ITEM))
        items.unshift(root);
    for (const item of items) {
        const tokens = textNodes(item).flatMap(node => (0, core_1.blockTokens)(node.data)
            .filter(token => token.em).map(token => ({ node, ...token })));
        if (tokens.length === 1)
            candidates.push(tokens[0]);
    }
    if (!candidates.length)
        return;
    // Obsidian already handles normal trailing block IDs. Confirm any literal candidate against
    // the Markdown source before hiding it, since escaped caret words can also be visible in HTML.
    const section = context.getSectionInfo(root);
    if (!section)
        return;
    const anchors = new Set((0, core_1.scanMarkdown)(section.text, context.sourcePath).map(task => task.anchor));
    const source = section.text.toLowerCase();
    for (const { node, id, start, end } of candidates) {
        const normalized = id.toLowerCase();
        if (!anchors.has(normalized))
            continue;
        const token = `^${normalized}`;
        if (source.indexOf(token) !== source.lastIndexOf(token))
            continue;
        const span = node.ownerDocument.createElement("span");
        span.className = "em-reading-task-anchor";
        const tail = node.splitText(start);
        tail.splitText(end - start);
        tail.replaceWith(span);
        span.appendChild(tail);
    }
}

},
"src/core.ts": function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FENCE = void 0;
exports.blockTokens = blockTokens;
exports.protectedBlockTokens = protectedBlockTokens;
exports.normalizeVaultPath = normalizeVaultPath;
exports.isPathInside = isPathInside;
exports.validSource = validSource;
exports.createMatrix = createMatrix;
exports.encodeMatrix = encodeMatrix;
exports.makeMatrixNote = makeMatrixNote;
exports.matrixHelpCallout = matrixHelpCallout;
exports.convertLegacyHelp = convertLegacyHelp;
exports.validateMatrix = validateMatrix;
exports.decodeMatrix = decodeMatrix;
exports.hasMergeConflict = hasMergeConflict;
exports.inspectMatrixNote = inspectMatrixNote;
exports.readMatrixBlocks = readMatrixBlocks;
exports.replaceMatrixBlock = replaceMatrixBlock;
exports.hasAmbiguousTaskAnchor = hasAmbiguousTaskAnchor;
exports.taskBlockTokens = taskBlockTokens;
exports.parseTaskLine = parseTaskLine;
exports.ephemeralId = ephemeralId;
exports.scanMarkdown = scanMarkdown;
exports.getTaskZone = getTaskZone;
exports.orderedTasks = orderedTasks;
exports.moveAssignment = moveAssignment;
exports.replaceLine = replaceLine;
exports.rewriteTaskLine = rewriteTaskLine;
const i18n_1 = require("./i18n");
const types_1 = require("./types");
exports.FENCE = "eisenhower-matrix";
const TASK_LINE = /^([ \t]*)([-*+]|\d+[.)])([ \t]+)\[([ xX])\]([ \t]+)(.*)$/;
// Obsidian tasks may live inside callouts/Markdown blockquotes: > - [ ] and >     - [ ].
// Keep the exact quote prefix for round-trip source edits.
function splitQuotePrefix(line) {
    const prefix = /^([ \t]*(?:>[ \t]?)+)/.exec(line)?.[1] || "";
    return { prefix, body: line.slice(prefix.length) };
}
const MATRIX_KEYS = ["version", "id", "source", "inboxFile", "subtasks", "language", "assignments", "order"];
const SOURCE_KEYS = ["kind", "path", "recursive"];
// Obsidian block IDs can be as short as one character. Foreign IDs anchor the
// task only when they are the final token.
const BLOCK_TOKEN = /(?:^|[ \t])(\^([A-Za-z0-9-]+))(?=[ \t]|$)/g;
const EM_ANCHOR = /^em-[a-z0-9-]{8,64}$/i;
function blockTokens(text) {
    const tokens = [];
    const re = new RegExp(BLOCK_TOKEN.source, "g");
    let match;
    while ((match = re.exec(text)) !== null) {
        const id = match[2];
        const em = EM_ANCHOR.test(id);
        const start = match.index + match[0].length - match[1].length;
        tokens.push({ id, em, start, end: start + match[1].length });
    }
    return tokens;
}
function textWithoutToken(text, token) {
    const before = text.slice(0, token.start).replace(/[ \t]+$/, "");
    const after = text.slice(token.end).replace(/^[ \t]+/, "");
    return (before && after ? `${before} ${after}` : before || after).trim();
}
// Obsidian treats a block id as a reference only at the end of the line.
function trailingForeign(text, tokens) {
    const last = tokens[tokens.length - 1];
    return last && !last.em && last.end === text.trimEnd().length ? last : null;
}
// Keep the existing guard for caret words while treating short literals such as
// "2 ^3 times" as ordinary text. A short token at the end can be a block ID.
function protectedBlockTokens(text) {
    const end = text.trimEnd().length;
    return blockTokens(text).filter(token => token.em || token.id.length >= 4 || token.end === end);
}
function unknownKeys(value, known) {
    return Object.keys(value).filter(key => !known.includes(key)).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
}
function assignUnknown(target, source, known) {
    const bag = source;
    for (const key of unknownKeys(source, known)) {
        Object.defineProperty(target, key, { value: bag[key], enumerable: true, configurable: true, writable: true });
    }
}
// `.` / `..` / empty segments are traversal. A leading dot hides vault metadata such as .obsidian.
// _fit and other scan exclusions are intentionally not rejected here.
function unsafeVaultPath(normalized) {
    const segments = normalized.split("/");
    if (segments.some(segment => segment === "" || segment === "." || segment === ".."))
        return true;
    return segments[0].startsWith(".");
}
function normalizeVaultPath(path) {
    return path.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").replace(/\/+/g, "/");
}
function isPathInside(path, folder, recursive) {
    const f = normalizeVaultPath(folder);
    const p = normalizeVaultPath(path);
    return Boolean(f) && p.startsWith(f + "/") && (recursive || !p.slice(f.length + 1).includes("/"));
}
function validSource(source) {
    const path = source?.path ? normalizeVaultPath(source.path) : "";
    if (!path || unsafeVaultPath(path) || (source.recursive !== undefined && typeof source.recursive !== "boolean"))
        return false;
    return source.kind === "folder" || (source.kind === "file" && source.path.toLowerCase().endsWith(".md"));
}
function orderedSource(source, path, recursive) {
    const ordered = { kind: source.kind, path, recursive };
    assignUnknown(ordered, source, SOURCE_KEYS);
    return ordered;
}
function createMatrix(source, subtasks = "nested", inboxFile = "", language = "auto") {
    const normalized = { ...source, path: normalizeVaultPath(source.path) };
    if (!validSource(normalized))
        throw new Error((0, i18n_1.t)("invalidSource"));
    return {
        version: 1, id: (0, types_1.newId)(), source: normalized,
        inboxFile: normalizeVaultPath(inboxFile), subtasks, language, assignments: {}, order: (0, types_1.emptyOrder)()
    };
}
function encodeMatrix(matrix) {
    const ordered = {
        version: matrix.version, id: matrix.id,
        source: orderedSource(matrix.source, matrix.source.path, matrix.source.recursive),
        inboxFile: matrix.inboxFile, subtasks: matrix.subtasks, language: matrix.language,
        assignments: matrix.assignments, order: matrix.order
    };
    assignUnknown(ordered, matrix, MATRIX_KEYS);
    return JSON.stringify(ordered, null, 2);
}
function makeMatrixNote(matrix) {
    return `# ${(0, i18n_1.t)("matrixTitle", matrix.language)}\n\n${matrixHelpCallout(matrix.language)}\n\n\`\`\`${exports.FENCE}\n${encodeMatrix(matrix)}\n\`\`\`\n`;
}
/** A collapsed native Obsidian callout, never inserted inside the matrix JSON fence. */
function matrixHelpCallout(language = "auto") {
    return `> [!info]- ${(0, i18n_1.t)("calloutTitle", language)}\n> ${(0, i18n_1.t)("calloutBody", language)}`;
}
/** Opt-in migration: only replace the exact historic hint in a matrix note. */
function convertLegacyHelp(content) {
    const { blocks, legacyHelp, hasHelp } = writableMatrixNote(content);
    if (!blocks.length)
        return content;
    if (hasHelp)
        return content;
    if (blocks.length !== 1 || legacyHelp.length > 1)
        throw new Error((0, i18n_1.t)("notUniqueMatrix"));
    const { block, eol } = blocks[0];
    const hint = legacyHelp[0];
    const callout = matrixHelpCallout(block.matrix.language).replace(/\n/g, hint?.eol || eol);
    if (hint)
        return content.slice(0, hint.start) + callout + content.slice(hint.start + LEGACY_HELP.length);
    // No hint, e.g. a matrix created in v0.1.3: insert only on explicit command.
    const before = content.slice(0, block.start);
    const gap = before && !/(?:^|\n)[ \t]*\r?\n$/.test(before) ? eol : "";
    return before + gap + callout + eol + eol + content.slice(block.start);
}
function validateMatrix(value) {
    if (!value || typeof value !== "object")
        throw new Error((0, i18n_1.t)("jsonMissing"));
    const obj = value;
    if (obj.version !== 1 || typeof obj.id !== "string" || !/^em-[a-z0-9-]+$/i.test(obj.id))
        throw new Error((0, i18n_1.t)("invalidVersion"));
    if (!obj.source || !validSource(obj.source))
        throw new Error((0, i18n_1.t)("invalidSource"));
    if (!["nested", "separate", "hidden"].includes(String(obj.subtasks)))
        throw new Error((0, i18n_1.t)("invalidSubtasks"));
    if (obj.language !== undefined && !["auto", "ru", "en"].includes(String(obj.language)))
        throw new Error((0, i18n_1.t)("invalidLanguage"));
    if (!obj.assignments || typeof obj.assignments !== "object" || Array.isArray(obj.assignments))
        throw new Error((0, i18n_1.t)("invalidAssignments"));
    for (const v of Object.values(obj.assignments))
        if (!types_1.QUADRANTS.includes(v))
            throw new Error((0, i18n_1.t)("invalidQuadrant"));
    const order = (0, types_1.emptyOrder)();
    for (const zone of types_1.ZONES) {
        const seq = obj.order?.[zone];
        if (seq !== undefined && (!Array.isArray(seq) || seq.some(x => typeof x !== "string")))
            throw new Error((0, i18n_1.t)("invalidOrder"));
        order[zone] = seq ?? [];
    }
    const ordered = {
        version: 1, id: obj.id,
        source: orderedSource(obj.source, normalizeVaultPath(obj.source.path), Boolean(obj.source.recursive)),
        inboxFile: normalizeVaultPath(String(obj.inboxFile || "")),
        subtasks: obj.subtasks, language: obj.language ?? "auto", assignments: { ...obj.assignments }, order
    };
    assignUnknown(ordered, obj, MATRIX_KEYS);
    return ordered;
}
function decodeMatrix(text) {
    try {
        return validateMatrix(JSON.parse(text));
    }
    catch (e) {
        throw new Error((0, i18n_1.t)("configError", "auto", { error: e instanceof Error ? e.message : String(e) }));
    }
}
const LEGACY_HELP = "> Открой заметку в режиме чтения (Reading view). Для изменения настроек нажми ⚙ в самой матрице.";
const HELP_CALLOUT = /^> \[!info\]- (?:Как пользоваться матрицей|How to use the matrix)[ \t]*$/;
function hasMergeConflict(content) {
    // A line of = can be a Setext underline. The other marker lines also catch incomplete conflicts.
    return /^\uFEFF?(?:<{7,}|\|{7,}|>{7,})(?:[ \t].*)?$/m.test(content);
}
function isEscaped(line, index) {
    let start = index;
    while (start > 0 && line[start - 1] === "\\")
        start--;
    return (index - start) % 2 === 1;
}
function matrixCommentAfter(line, current) {
    const tokens = /<!--|%%|`+/g;
    let offset = 0;
    while (offset < line.length) {
        if (current) {
            const closer = current === "<!--" ? "-->" : "%%";
            const close = line.indexOf(closer, offset);
            if (close < 0)
                return current;
            offset = close + closer.length;
            current = null;
            continue;
        }
        tokens.lastIndex = offset;
        const token = tokens.exec(line);
        if (!token)
            break;
        offset = tokens.lastIndex;
        if (isEscaped(line, token.index)) {
            offset = token.index + 1;
            continue;
        }
        if (token[0].startsWith("`")) {
            const close = closingBacktick(line, token.index, token[0].length);
            if (close >= 0)
                offset = close + token[0].length;
        }
        else {
            current = token[0] === "<!--" ? "<!--" : "%%";
        }
    }
    return current;
}
function scanMatrixNote(content) {
    const result = { blocks: [], damaged: false, legacyHelp: [], hasHelp: false };
    if (!content.includes(`\`\`\`${exports.FENCE}`))
        return result;
    const lines = content.split(/\r?\n/);
    let frontmatter = hasClosingFrontmatter(lines);
    let fence = null;
    let comment = null;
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
            if (i !== 0 && /^(---|\.\.\.)\s*$/.test(line))
                frontmatter = false;
            continue;
        }
        const { prefix, body } = /^ {0,3}>/.test(line) ? splitQuotePrefix(line) : { prefix: "", body: line };
        const quoteDepth = prefix.replace(/[^>]/g, "").length;
        const indent = leadingIndent(body);
        const blank = body.trim() === "";
        if (listIndent && (quoteDepth !== listQuoteDepth || (!blank && indent < listIndent)))
            listIndent = 0;
        // A fenced example in a list or quote ends when the Markdown container ends.
        if (fence) {
            const outOfList = quoteDepth === fence.quoteDepth ? !blank && indent < fence.listIndent
                : fence.quoteDepth === 0 && leadingIndent(line) < fence.listIndent;
            if (quoteDepth < fence.quoteDepth || outOfList)
                fence = null;
        }
        if (fence) {
            const marker = indent <= fence.listIndent + 3 ? fenceMarker(body) : null;
            if (quoteDepth !== fence.quoteDepth || !marker || marker.char !== fence.char ||
                marker.size < fence.size || marker.rest.trim())
                continue;
            if (fence.matrix) {
                const { start: blockStart, jsonStart, eol: blockEol } = fence.matrix;
                const jsonEnd = Math.max(jsonStart, start - (content[start - 2] === "\r" ? 2 : 1));
                try {
                    const matrix = decodeMatrix(content.slice(jsonStart, jsonEnd));
                    result.blocks.push({ block: { matrix, start: blockStart, end }, jsonStart, jsonEnd, eol: blockEol });
                }
                catch {
                    result.damaged = true;
                }
            }
            fence = null;
            continue;
        }
        const marker = indent <= listIndent + 3 ? fenceMarker(body) : null;
        if (comment && quoteDepth < commentQuoteDepth)
            comment = null;
        if (!comment && marker && (marker.char === "~" || !marker.rest.includes("`"))) {
            fence = { char: marker.char, size: marker.size, quoteDepth, listIndent };
            if (line.replace(/[ \t]+$/, "") === `\`\`\`${exports.FENCE}`)
                fence.matrix = { start, jsonStart: offset, eol };
            continue;
        }
        if (!comment) {
            if (line.trimEnd() === LEGACY_HELP)
                result.legacyHelp.push({ start, eol });
            if (HELP_CALLOUT.test(line))
                result.hasHelp = true;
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
            if (!comment)
                commentQuoteDepth = quoteDepth;
            comment = matrixCommentAfter(line, comment);
        }
    }
    if (fence?.matrix)
        result.damaged = true;
    return result;
}
function inspectMatrixNote(content) {
    const { blocks, damaged } = scanMatrixNote(content);
    return { blocks: blocks.map(found => found.block), damaged };
}
function readMatrixBlocks(content) {
    return inspectMatrixNote(content).blocks;
}
function writableMatrixNote(content) {
    if (hasMergeConflict(content))
        throw new Error((0, i18n_1.t)("matrixDamaged"));
    const note = scanMatrixNote(content);
    if (note.damaged)
        throw new Error((0, i18n_1.t)("matrixDamaged"));
    return note;
}
function replaceMatrixBlock(content, id, transform) {
    const { blocks } = writableMatrixNote(content);
    const matches = blocks.filter(found => found.block.matrix.id === id);
    if (matches.length !== 1)
        throw new Error((0, i18n_1.t)("notUniqueMatrix"));
    const { block, jsonStart, jsonEnd, eol } = matches[0];
    const next = validateMatrix(transform(block.matrix));
    if (next.id !== id)
        throw new Error((0, i18n_1.t)("immutableId"));
    const json = encodeMatrix(next).replace(/\n/g, eol);
    return content.slice(0, jsonStart) + json + content.slice(jsonEnd);
}
function indentOf(whitespace) { return whitespace.replace(/\t/g, "    ").length; }
function matchTask(line) {
    return TASK_LINE.exec(splitQuotePrefix(line).body);
}
function hasAmbiguousTaskAnchor(line) {
    const match = matchTask(line);
    return Boolean(match && blockTokens(match[6]).filter(token => token.em).length > 1);
}
function taskBlockTokens(line) {
    const match = matchTask(line);
    if (!match)
        return [];
    const text = match[6];
    const tokens = blockTokens(text);
    const ids = tokens.filter(token => token.em);
    if (ids.length > 1)
        return [];
    const foreign = trailingForeign(text, tokens);
    if (foreign)
        ids.push(foreign);
    const offset = line.length - text.length;
    return ids.map(token => ({ ...token, start: offset + token.start, end: offset + token.end }));
}
function parseTaskLine(line) {
    const match = matchTask(line);
    if (!match)
        return null;
    const rawText = match[6];
    const tokens = blockTokens(rawText);
    const em = tokens.filter(token => token.em);
    const foreign = trailingForeign(rawText, tokens);
    // Exactly one ^em- is the anchor even beside a foreign token; only that em token leaves the display text.
    // Two or more ^em- tokens are ambiguous, so the raw text stays intact and there is no anchor.
    let text = rawText.trim();
    let anchor = null;
    if (em.length === 1) {
        anchor = em[0].id.toLowerCase();
        text = textWithoutToken(rawText, em[0]);
    }
    else if (em.length === 0 && foreign) {
        anchor = foreign.id;
        text = textWithoutToken(rawText, foreign);
    }
    return {
        text, done: match[4].toLowerCase() === "x",
        indent: indentOf(match[1]), anchor
    };
}
function stableTaskId(path, anchor, line, raw) {
    if (!anchor)
        return ephemeralId(path, line, raw);
    // ^em- ids are unique across the vault. A foreign block id is unique only inside one file.
    if (EM_ANCHOR.test(anchor))
        return anchor;
    return `${path}#^${anchor}`;
}
function ephemeralId(path, line, raw) {
    // Coordinates only identify unclassified tasks until a stable block ID is assigned.
    let hash = 2166136261;
    for (let i = 0; i < raw.length; i++)
        hash = Math.imul(hash ^ raw.charCodeAt(i), 16777619);
    return `u:${encodeURIComponent(path)}:${line}:${(hash >>> 0).toString(36)}`;
}
function hasClosingFrontmatter(lines) {
    if (lines[0]?.trim() !== "---")
        return false;
    for (let i = 1; i < lines.length; i++)
        if (/^(---|\.\.\.)\s*$/.test(lines[i]))
            return true;
    return false;
}
function fenceMarker(body) {
    // Indent is unlimited: a fence nested in a list is often four or more spaces in.
    const marker = /^(\s*)(`{3,}|~{3,})(.*)$/.exec(body);
    if (!marker)
        return null;
    return { char: marker[2][0], size: marker[2].length, rest: marker[3] };
}
function leadingIndent(line) {
    return indentOf(/^([ \t]*)/.exec(line)?.[1] ?? "");
}
function trimListIndent(indents, indent) {
    while (indents.length && indent < indents[indents.length - 1])
        indents.pop();
    return indents[indents.length - 1] ?? 0;
}
function isQuoteLine(line) {
    return /^\s*>/.test(line);
}
// A real paragraph at column 0 ends the open list. Blank lines do not.
function breaksParentStack(line) {
    return line.trim() !== "" && !isQuoteLine(line) && leadingIndent(line) === 0;
}
function closingBacktick(line, open, size) {
    for (let j = open + size; j < line.length; j++) {
        if (line[j] !== "`")
            continue;
        let n = 0;
        while (j + n < line.length && line[j + n] === "`")
            n++;
        if (n === size)
            return j;
        j += n - 1;
    }
    return -1;
}
function maskPercentComments(line, inComment) {
    let visible = "";
    let i = 0;
    while (i < line.length) {
        // %% inside a matched inline code span is not a comment marker.
        if (!inComment && line[i] === "`") {
            let size = 1;
            while (i + size < line.length && line[i + size] === "`")
                size++;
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
        if (!inComment)
            visible += line[i];
        i++;
    }
    return { visible, inComment };
}
function scanMarkdown(content, path) {
    const lines = content.split(/\r?\n/);
    const tasks = [];
    const parents = [];
    const listIndents = [[]];
    let fence = null;
    // A leading --- is frontmatter only when a closing --- or ... exists. Otherwise it is a rule.
    let frontmatter = hasClosingFrontmatter(lines);
    let htmlComment = false;
    let percentComment = false;
    let calloutGroup;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (frontmatter) {
            if (i !== 0 && /^(---|\.\.\.)\s*$/.test(line))
                frontmatter = false;
            continue;
        }
        // A quote itself can be part of indented code. Resolve the surrounding
        // list first so nested list items and callouts remain valid Markdown.
        const indent = leadingIndent(line);
        const outerList = line.trim() ? trimListIndent(listIndents[0], indent) : 0;
        const { prefix, body } = indent < outerList + 4 ? splitQuotePrefix(line) : { prefix: "", body: line };
        if (fence) {
            const marker = fenceMarker(body);
            if (marker && marker.char === fence.char && marker.size >= fence.size && !marker.rest.trim())
                fence = null;
            continue;
        }
        if (htmlComment) {
            if (line.includes("-->"))
                htmlComment = false;
            continue;
        }
        if (/^\s*<!--/.test(body)) {
            htmlComment = !line.includes("-->");
            continue;
        }
        const quoteDepth = prefix.replace(/[^>]/g, "").length;
        if (listIndents.length > quoteDepth + 1)
            listIndents.length = quoteDepth + 1;
        const indents = listIndents[quoteDepth] ?? (listIndents[quoteDepth] = []);
        const bodyIndent = leadingIndent(body);
        const listIndent = body.trim() ? trimListIndent(indents, bodyIndent) : 0;
        if (bodyIndent >= listIndent + 4)
            continue;
        // %% comments, including multiline ones, are not tasks and must not toggle fences.
        const masked = maskPercentComments(line, percentComment);
        const hidden = (percentComment || line.includes("%%")) && masked.visible.trim() === "";
        percentComment = masked.inComment;
        if (hidden)
            continue;
        const marker = fenceMarker(body);
        if (marker) {
            fence = { char: marker.char, size: marker.size };
            if (!isQuoteLine(line))
                calloutGroup = undefined;
            if (breaksParentStack(line))
                parents.length = 0;
            continue;
        }
        // Callout labels apply only inside that blockquote. A later plain line or heading drops the label.
        const callout = /^\s*\[![^\]]+\][+-]?\s*(.*)$/.exec(body);
        if (callout) {
            parents.length = 0;
            calloutGroup = callout[1].split(" · ")[0].trim() || undefined;
        }
        else if (/^\s*#{1,6}\s/.test(body)) {
            parents.length = 0;
            calloutGroup = undefined;
        }
        else if (!isQuoteLine(line)) {
            calloutGroup = undefined;
        }
        const item = /^[ \t]*([-+*]|\d+[.)])([ \t]+)(?=\S)/.exec(body);
        let padding = 0;
        if (item && !/^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(body.trimStart())) {
            // Tabs advance to the next column divisible by four, including after
            // an ordered list marker. Five or more spaces start list-item code.
            const markerEnd = bodyIndent + item[1].length;
            let column = markerEnd;
            for (const ch of item[2])
                column += ch === "\t" ? 4 - column % 4 : 1;
            padding = column - markerEnd;
            indents.push(markerEnd + (padding <= 4 ? padding : 1));
        }
        const parsed = padding <= 4 ? parseTaskLine(line) : null;
        if (!parsed) {
            if (breaksParentStack(line))
                parents.length = 0;
            continue;
        }
        while (parents.length && parents[parents.length - 1].indent >= parsed.indent)
            parents.pop();
        // Blank checkboxes in templates are placeholders, not actionable tasks.
        if (!parsed.text.trim())
            continue;
        const task = {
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
function getTaskZone(task, config) {
    const q = config.assignments[task.id];
    return q && types_1.QUADRANTS.includes(q) ? q : "inbox";
}
function orderedTasks(items, zone, config) {
    const sequence = config.order[zone] || [];
    const lookup = new Map(sequence.map((id, i) => [id, i]));
    return [...items].sort((a, b) => {
        const i = lookup.get(a.id) ?? Number.MAX_SAFE_INTEGER;
        const j = lookup.get(b.id) ?? Number.MAX_SAFE_INTEGER;
        return i - j || a.path.localeCompare(b.path) || a.line - b.line;
    });
}
function moveAssignment(state, id, to, before, placement) {
    const next = validateMatrix(state);
    for (const zone of types_1.ZONES)
        next.order[zone] = next.order[zone].filter(x => x !== id && x !== placement?.previousId);
    if (to === "inbox")
        delete next.assignments[id];
    else
        next.assignments[id] = to;
    const order = next.order[to];
    if (placement?.visibleIds && (!before || !order.includes(before))) {
        // Implicit positions follow the saved order. Save the visible prefix up
        // to the drop target so the moved task also stays after preceding cards.
        const visible = placement.visibleIds;
        const through = before ? visible.indexOf(before) + 1 : visible.length;
        const known = new Set([...order, id, placement.previousId]);
        for (const peer of visible.slice(0, through)) {
            if (known.has(peer))
                continue;
            known.add(peer);
            order.push(peer);
        }
    }
    const index = before ? order.indexOf(before) : -1;
    if (index < 0)
        order.push(id);
    else
        order.splice(index, 0, id);
    return next;
}
// Replace only the target physical line; preserve other text and original EOL bytes.
function replaceLine(data, line, replacement) {
    const matches = [...data.matchAll(/[^\r\n]*(?:\r?\n|$)/g)].filter(m => m[0].length || m.index < data.length);
    if (line < 0 || line >= matches.length)
        throw new Error((0, i18n_1.t)("lineMissing"));
    const m = matches[line];
    const end = m[0].endsWith("\r\n") ? "\r\n" : m[0].endsWith("\n") ? "\n" : "";
    const next = replacement === null ? "" : replacement + end;
    return data.slice(0, m.index) + next + data.slice(m.index + m[0].length);
}
function rewriteTaskLine(raw, done, text, id) {
    const match = matchTask(raw);
    if (!match)
        throw new Error((0, i18n_1.t)("lineNotTask"));
    const rawText = match[6];
    const tokens = blockTokens(rawText);
    const em = tokens.filter(token => token.em);
    if (em.length > 1)
        throw new Error((0, i18n_1.t)("taskIdChanged"));
    if (em.length === 1 && em[0].id.toLowerCase() !== id.toLowerCase())
        throw new Error((0, i18n_1.t)("taskIdChanged"));
    if (text !== undefined && (!text.trim() || /[\r\n]/.test(text)))
        throw new Error((0, i18n_1.t)("taskMustOneLine"));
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
            if (index < 0)
                throw new Error((0, i18n_1.t)("differentBlockId"));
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
            }
            else
                nextText = `${edited} ^${anchor.id}`;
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

},
"src/i18n.ts": function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RU = exports.EN = void 0;
exports.getLocale = getLocale;
exports.t = t;
/** Offline, bundled RU/EN translations. The chosen Obsidian language is provided by getLanguage(). */
const obsidian_1 = require("obsidian");
exports.EN = {
    matrixTitle: "Eisenhower Matrix",
    createMatrix: "Create Eisenhower matrix",
    matrixCreated: "Matrix created. You can move it like any other Markdown note.",
    matrixLoadError: "Couldn't load the matrix",
    matrixError: "Matrix error: {error}",
    retry: "Retry",
    editSource: "Edit source",
    renamePathError: "Couldn't update matrix path: {error}",
    renamePartial: "Could not check or update {count} matrix entries after the rename. {error}",
    sourceNotFound: "Source note not found.",
    configNotLoaded: "Matrix hasn't loaded yet.",
    actionSourceChanged: "The matrix source changed. Refresh and try again.",
    actionAssignmentChanged: "The task's quadrant changed. Refresh and try again.",
    settingsConflict: "A setting you edited changed in another view or through sync. Reopen settings and try again.",
    taskAnchorQuadrantFailed: "The task ID was saved in the source note. Its quadrant could not be saved. {error}",
    taskAddedQuadrantFailed: "The task was added to the source note. Its quadrant could not be saved. {error}",
    taskDeletedCleanupFailed: "The task was deleted from the source note. Its matrix entry could not be removed. {error}",
    taskOrderSaveFailed: "The task was saved in the source note. Its position in the matrix could not be saved. {error}",
    duplicateId: "Duplicate block ID found. Fix duplicates in the source notes first.",
    duplicatesWarning: "⚠ Duplicate block IDs detected. Editing these cards is disabled until the IDs are fixed.",
    attachTaskError: "Couldn't link task to its source line: {error}",
    writeQuadrantError: "Couldn't save the quadrant to the matrix note: {error}",
    sourceOutOfScope: "The file must be inside the selected source folder.",
    newTask: "New task",
    editTask: "Edit task",
    settings: "Settings",
    addTask: "+ Task",
    addTo: "Add to {zone}",
    dragToZone: "Drag a task here or add a new one",
    moveTo: "Move → {zone}",
    editText: "Edit text",
    openSource: "Open source note",
    deleteTask: "Delete task",
    dragCard: "Drag card",
    markOpen: "Mark as not completed",
    markDone: "Mark as completed",
    actions: "Task actions",
    sourceLine: "{path} · line {line}",
    completed: "Completed ({count})",
    noCompleted: "No completed tasks yet",
    do: "I. Urgent & important",
    schedule: "II. Important, not urgent",
    delegate: "III. Urgent, not important",
    eliminate: "IV. Neither urgent nor important",
    inbox: "Inbox",
    shortDo: "🔴 Urgent & important",
    shortSchedule: "🔵 Important",
    shortDelegate: "🟡 Urgent",
    shortEliminate: "⚪ Other",
    matrixSettings: "Matrix settings",
    newMatrix: "New Eisenhower matrix",
    matrixFile: "Matrix note",
    matrixFileDesc: "Vault-relative path. You can move the matrix later.",
    matrixFilePlaceholder: "Eisenhower Matrix.md",
    sourceType: "Task source",
    folder: "Folder",
    file: "One Markdown file",
    sourcePath: "Source path",
    sourceDesc: "Choose an existing folder or Markdown note, or enter a path.",
    choose: "Choose…",
    findFolder: "Find a folder…",
    findFile: "Find a Markdown note…",
    chooseFolder: "Choose a folder…",
    chooseFile: "Choose a Markdown note…",
    recursive: "Include subfolders",
    recursiveDesc: "Only applies when the source is a folder.",
    subtasks: "Show subtasks",
    nested: "Nested inside their parent",
    separate: "As separate cards",
    hidden: "Hide (except in Completed)",
    language: "Interface language",
    languageDesc: "Auto uses Obsidian's interface language. Changes take effect after saving.",
    auto: "Auto (Obsidian language)",
    english: "English",
    russian: "Русский",
    newTaskFile: "File for new tasks (optional)",
    newTaskFileDesc: "If omitted, choose a file when adding a task. No new note is created automatically.",
    noFile: "Not selected",
    clearFile: "Clear file selection",
    selectFolderFirst: "Choose an existing source folder first.",
    save: "Save",
    cancel: "Cancel",
    noFolders: "No folders found in this vault.",
    noMarkdown: "No matching Markdown notes found.",
    sourceFolderRequired: "Choose an existing folder using Choose…",
    sourceFileRequired: "Choose an existing Markdown file using Choose…",
    targetOutsideSource: "The new-task file must be an existing Markdown note in the selected folder.",
    taskText: "Task text",
    taskZone: "Quadrant",
    taskFile: "Save task in",
    taskFileDesc: "Choose an existing Markdown note in the source folder. No new note is created automatically.",
    emptyTask: "Task text cannot be empty.",
    selectTaskFile: "Choose an existing Markdown file in the source folder.",
    deleteConfirm: "Delete task?",
    deleteDescription: "The line “{text}” will be removed from its source note. Nested lines won't be deleted.",
    deleteLine: "Delete line",
    jsonMissing: "The matrix block must contain a JSON object.",
    invalidVersion: "Invalid matrix version or ID.",
    invalidSource: "Invalid task source.",
    invalidSubtasks: "Unknown subtask display mode.",
    invalidLanguage: "Unknown interface language.",
    invalidAssignments: "Invalid task assignment data.",
    invalidQuadrant: "Invalid task quadrant.",
    invalidOrder: "Invalid task order.",
    configError: "Configuration error: {error}",
    immutableId: "Changing the matrix ID is not allowed.",
    notUniqueMatrix: "Could not uniquely identify the matrix in this note. No changes were made.",
    lineMissing: "The source line no longer exists.",
    lineNotTask: "The source line is no longer a Markdown task.",
    taskMustOneLine: "Task text must be one non-empty line.",
    taskIdChanged: "Task ID changed. Save was cancelled.",
    differentBlockId: "This task already has another Obsidian block ID. It was not changed to protect links.",
    matrixMustMd: "The matrix filename must end with .md.",
    matrixExists: "The matrix note already exists.",
    matrixMissing: "The matrix note was not found. It may have been deleted.",
    matrixDuplicate: "Multiple matrices share the same ID. Rename or create a distinct matrix.",
    matrixCorrupt: "Matrix configuration is missing or corrupted. Check its JSON block.",
    matrixDamaged: "The matrix note is damaged (broken JSON or a sync conflict) and was not changed.",
    sourcePathInvalid: "Enter a valid task source path.",
    fileMissing: "File not found: {path}",
    folderMissing: "Folder not found: {path}",
    taskSourceMissing: "Source file unavailable: {path}",
    taskChanged: "The task has changed or matches multiple lines. Refresh and try again.",
    taskSourceConflict: "The source note has an unresolved Git conflict. Resolve it before changing tasks in this note.",
    renameAssignmentConflict: "The renamed path already has task assignments. The matrix was not changed.",
    taskIdMismatch: "Task ID mismatch.",
    singleLineTask: "Write the task text on one line.",
    blockTokenInText: "The task text contains a block ID ({token}) and was not added.",
    taskNotVisibleAfterAdd: "The new task would be hidden inside an unclosed code block or comment, so it was not added.",
    selectExistingTaskFile: "Choose an existing Markdown note for the new task.",
    taskFileOutside: "The task file must be inside the selected source folder.",
    existingFileMissing: "Choose an existing Markdown note: {path}",
    cantCreateFolder: "Cannot create folder: {path}",
    calloutTitle: "How to use the matrix",
    calloutBody: "Open this note in **Reading view** to interact with tasks. Use the ⚙ **Settings** button inside the matrix to change the source and display preferences.",
    updateHelp: "Add or update the matrix tip callout",
    updatedHelp: "The matrix has a collapsible help callout now.",
    nothingToUpdate: "No legacy matrix tip was found in the active note.",
    openMatrixNoteFirst: "Open a matrix Markdown note first.",
    errorSavingHelp: "Couldn't update matrix tip: {error}"
};
exports.RU = {
    matrixTitle: "Матрица Эйзенхауэра",
    createMatrix: "Создать матрицу Эйзенхауэра",
    matrixCreated: "Матрица создана. Её можно перемещать как обычную Markdown-заметку.",
    matrixLoadError: "Матрица не загрузилась",
    matrixError: "Ошибка матрицы: {error}",
    retry: "Повторить",
    editSource: "Изменить источник",
    renamePathError: "Не удалось обновить путь матрицы: {error}",
    renamePartial: "Не удалось проверить или обновить записи матриц после переименования ({count}). {error}",
    sourceNotFound: "Исходный файл не найден.",
    configNotLoaded: "Матрица пока не загружена.",
    actionSourceChanged: "Источник матрицы изменился. Обнови матрицу и повтори действие.",
    actionAssignmentChanged: "Квадрант задачи изменился. Обнови матрицу и повтори действие.",
    settingsConflict: "Одна из изменённых настроек обновилась в другом окне или через синхронизацию. Открой настройки заново.",
    taskAnchorQuadrantFailed: "Идентификатор задачи сохранён в исходной заметке. Сохранить её квадрант не удалось. {error}",
    taskAddedQuadrantFailed: "Задача добавлена в исходную заметку. Сохранить её квадрант не удалось. {error}",
    taskDeletedCleanupFailed: "Задача удалена из исходной заметки. Убрать её запись из матрицы не удалось. {error}",
    taskOrderSaveFailed: "Задача сохранена в исходной заметке. Сохранить её место в матрице не удалось. {error}",
    duplicateId: "Найден повторяющийся block ID. Сначала исправь дубликаты в исходных заметках.",
    duplicatesWarning: "⚠ Есть повторяющиеся block ID. Редактирование таких карточек отключено до исправления дублей.",
    attachTaskError: "Не удалось привязать задачу к исходной строке: {error}",
    writeQuadrantError: "Не удалось записать квадрант в файл матрицы: {error}",
    sourceOutOfScope: "Файл должен находиться в области сканирования выбранной папки.",
    newTask: "Новая задача",
    editTask: "Изменить задачу",
    settings: "Настройки",
    addTask: "+ Задача",
    addTo: "Добавить в {zone}",
    dragToZone: "Перетащи задачу сюда или добавь новую",
    moveTo: "Переместить → {zone}",
    editText: "Изменить текст",
    openSource: "Открыть исходную заметку",
    deleteTask: "Удалить задачу",
    dragCard: "Перетащить карточку",
    markOpen: "Отметить невыполненной",
    markDone: "Отметить выполненной",
    actions: "Действия с задачей",
    sourceLine: "{path} · строка {line}",
    completed: "Сделанное ({count})",
    noCompleted: "Пока нет выполненных задач",
    do: "I. Срочно и важно",
    schedule: "II. Важно, не срочно",
    delegate: "III. Срочно, не важно",
    eliminate: "IV. Не срочно и не важно",
    inbox: "Входящие",
    shortDo: "🔴 Срочно/важно",
    shortSchedule: "🔵 Важно",
    shortDelegate: "🟡 Срочно",
    shortEliminate: "⚪ Остальное",
    matrixSettings: "Настройки матрицы",
    newMatrix: "Новая матрица Эйзенхауэра",
    matrixFile: "Файл матрицы",
    matrixFileDesc: "Относительный путь внутри vault. Матрицу можно будет перемещать.",
    matrixFilePlaceholder: "Матрица Эйзенхауэра.md",
    sourceType: "Источник задач",
    folder: "Папка",
    file: "Один Markdown-файл",
    sourcePath: "Путь к источнику",
    sourceDesc: "Выберите существующую папку или Markdown-файл. Можно также ввести путь вручную.",
    choose: "Выбрать…",
    findFolder: "Найти папку в хранилище…",
    findFile: "Найти Markdown-файл…",
    chooseFolder: "Выберите папку…",
    chooseFile: "Выберите Markdown-файл…",
    recursive: "Включая подпапки",
    recursiveDesc: "Только для источника «Папка».",
    subtasks: "Отображение подзадач",
    nested: "Внутри родительской задачи",
    separate: "Отдельными карточками",
    hidden: "Не показывать (кроме «Сделанного»)",
    language: "Язык интерфейса",
    languageDesc: "Автоматически — язык Obsidian. Изменения вступят в силу после сохранения.",
    auto: "Автоматически (язык Obsidian)",
    english: "English",
    russian: "Русский",
    newTaskFile: "Файл для новых задач (необязательно)",
    newTaskFileDesc: "Если не выбран, файл будет запрашиваться при добавлении задачи. Новые файлы автоматически не создаются.",
    noFile: "Не выбран",
    clearFile: "Очистить выбор файла",
    selectFolderFirst: "Сначала выберите существующую папку-источник.",
    save: "Сохранить",
    cancel: "Отмена",
    noFolders: "В хранилище пока нет папок.",
    noMarkdown: "Подходящих Markdown-файлов не найдено.",
    sourceFolderRequired: "Выберите существующую папку через кнопку «Выбрать…».",
    sourceFileRequired: "Выберите существующий Markdown-файл через кнопку «Выбрать…».",
    targetOutsideSource: "Файл для новых задач должен существовать внутри выбранной папки.",
    taskText: "Текст задачи",
    taskZone: "Сектор",
    taskFile: "В какой файл записать",
    taskFileDesc: "Выберите существующий Markdown-файл в пределах источника. Новый файл не создаётся автоматически.",
    emptyTask: "Текст задачи пуст.",
    selectTaskFile: "Выберите существующий Markdown-файл внутри выбранной папки.",
    deleteConfirm: "Удалить задачу?",
    deleteDescription: "Будет удалена строка «{text}» из исходной заметки. Вложенные строки не удаляются.",
    deleteLine: "Удалить строку",
    jsonMissing: "В блоке матрицы отсутствует объект JSON.",
    invalidVersion: "Неверная версия или ID матрицы.",
    invalidSource: "Некорректно указан источник задач.",
    invalidSubtasks: "Неизвестный способ показа подзадач.",
    invalidLanguage: "Неизвестный язык интерфейса.",
    invalidAssignments: "Неверный формат распределения задач.",
    invalidQuadrant: "Некорректный сектор задачи.",
    invalidOrder: "Повреждён порядок задач.",
    configError: "Ошибка конфигурации: {error}",
    immutableId: "Запрещено изменять ID матрицы.",
    notUniqueMatrix: "Не удалось однозначно найти матрицу в заметке. Файл не изменён.",
    lineMissing: "Строка больше не существует.",
    lineNotTask: "Строка перестала быть Markdown-задачей.",
    taskMustOneLine: "Текст задачи должен занимать одну непустую строку.",
    taskIdChanged: "ID задачи изменился. Запись отменена.",
    differentBlockId: "У этой задачи уже есть другой Obsidian block ID. Не меняем его автоматически, чтобы не сломать ссылки.",
    matrixMustMd: "Имя матрицы должно заканчиваться на .md.",
    matrixExists: "Файл матрицы уже существует.",
    matrixMissing: "Файл матрицы не найден. Возможно, его удалили.",
    matrixDuplicate: "В vault несколько матриц с одинаковым ID. Переименуй или создай отдельную матрицу.",
    matrixCorrupt: "Конфигурация матрицы отсутствует или повреждена. Проверь JSON в заметке.",
    matrixDamaged: "Заметка матрицы повреждена (битый JSON или конфликт синхронизации) и не была изменена.",
    sourcePathInvalid: "Укажи корректный путь к источнику.",
    fileMissing: "Файл не найден: {path}",
    folderMissing: "Папка не найдена: {path}",
    taskSourceMissing: "Исходный файл недоступен: {path}",
    taskChanged: "Задача изменилась или встречается несколько раз. Обнови матрицу и повтори действие.",
    taskSourceConflict: "В исходной заметке остался конфликт Git. Разреши его перед изменением задач в этой заметке.",
    renameAssignmentConflict: "Для нового пути уже есть назначения задач. Матрица не изменена.",
    taskIdMismatch: "ID задачи не совпадает.",
    singleLineTask: "Напиши текст задачи в одну строку.",
    blockTokenInText: "Текст задачи содержит block ID ({token}), поэтому она не добавлена.",
    taskNotVisibleAfterAdd: "Новая задача оказалась бы внутри незакрытого блока кода или комментария, поэтому она не добавлена.",
    selectExistingTaskFile: "Выберите существующий Markdown-файл для сохранения задачи.",
    taskFileOutside: "Файл для задачи должен находиться внутри выбранной папки.",
    existingFileMissing: "Выберите существующий Markdown-файл: {path}",
    cantCreateFolder: "Невозможно создать папку: {path}",
    calloutTitle: "Как пользоваться матрицей",
    calloutBody: "Открой заметку в **режиме чтения (Reading view)**, чтобы управлять задачами. Для изменения источника и отображения нажми ⚙ **Настройки** внутри матрицы.",
    updateHelp: "Добавить или обновить callout-подсказку матрицы",
    updatedHelp: "Добавлена сворачиваемая подсказка для матрицы.",
    nothingToUpdate: "Старая подсказка матрицы в активной заметке не найдена.",
    openMatrixNoteFirst: "Сначала открой Markdown-заметку с матрицей.",
    errorSavingHelp: "Не удалось обновить подсказку матрицы: {error}"
};
function getLocale(setting = "auto") {
    if (setting === "ru" || setting === "en")
        return setting;
    // Official Obsidian API (available since Obsidian 1.8.7).
    const fromObsidian = typeof obsidian_1.getLanguage === "function" ? (0, obsidian_1.getLanguage)() : "en";
    return (typeof fromObsidian === "string" ? fromObsidian : "en").toLowerCase().split(/[-_]/)[0] === "ru" ? "ru" : "en";
}
function t(key, setting = "auto", params = {}) {
    const template = (getLocale(setting) === "ru" ? exports.RU : exports.EN)[key] || exports.EN[key];
    return template.replace(/\{(\w+)\}/g, (whole, k) => params[k] === undefined ? whole : String(params[k]));
}

},
"src/main.ts": function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const obsidian_1 = require("obsidian");
const anchors_1 = require("./anchors");
const core_1 = require("./core");
const i18n_1 = require("./i18n");
const modals_1 = require("./modals");
const store_1 = require("./store");
const view_1 = require("./view");
class EisenhowerPlugin extends obsidian_1.Plugin {
    onload() {
        this.store = new store_1.MatrixStore(this.app);
        this.registerEditorExtension(anchors_1.taskAnchorPreview);
        this.registerMarkdownPostProcessor(anchors_1.hideRenderedTaskAnchors);
        this.registerMarkdownCodeBlockProcessor("eisenhower-matrix", (source, el, ctx) => {
            try {
                const config = (0, core_1.decodeMatrix)(source);
                const child = new view_1.MatrixView(this, el, config.id, ctx.sourcePath);
                ctx.addChild(child);
            }
            catch (error) {
                el.createDiv({ cls: "em-error", text: (0, i18n_1.t)("matrixError", "auto", { error: error instanceof Error ? error.message : String(error) }) });
            }
        });
        this.addCommand({
            id: "create-matrix-note", name: (0, i18n_1.t)("createMatrix"),
            callback: () => this.openCreateModal()
        });
        this.addRibbonIcon("layout-grid", (0, i18n_1.t)("createMatrix"), () => this.openCreateModal());
        this.addCommand({
            id: "convert-legacy-matrix-help", name: (0, i18n_1.t)("updateHelp"),
            callback: () => void this.updateLegacyHelp()
        });
        // Keep source paths valid after a rename performed *within* Obsidian.
        this.app.workspace.onLayoutReady(() => {
            this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
                void this.store.rewritePathsAfterRename(file, oldPath).catch(error => {
                    new obsidian_1.Notice((0, i18n_1.t)("renamePathError", "auto", { error: String(error) }), 8000);
                });
            }));
        });
    }
    openCreateModal() {
        new modals_1.MatrixFormModal(this.app, null, async (config, path) => {
            // Require a real source before creating a matrix to avoid a broken first-run note.
            await this.store.sourceFiles(config.source);
            const f = await this.store.createMatrix(path, config);
            const leaf = this.app.workspace.getLeaf(true);
            await leaf.openFile(f);
            if (leaf.view instanceof obsidian_1.MarkdownView)
                await leaf.setViewState({ type: "markdown", state: { file: f.path, mode: "preview" } });
            new obsidian_1.Notice((0, i18n_1.t)("matrixCreated", config.language));
        }).open();
    }
    async updateLegacyHelp() {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") {
            new obsidian_1.Notice((0, i18n_1.t)("openMatrixNoteFirst"));
            return;
        }
        try {
            let changed = false;
            await this.app.vault.process(file, current => {
                const updated = (0, core_1.convertLegacyHelp)(current);
                changed = updated !== current;
                return updated;
            });
            new obsidian_1.Notice((0, i18n_1.t)(changed ? "updatedHelp" : "nothingToUpdate"));
        }
        catch (error) {
            new obsidian_1.Notice((0, i18n_1.t)("errorSavingHelp", "auto", { error: String(error) }), 8000);
        }
    }
    async openTask(task) {
        const source = this.app.vault.getAbstractFileByPath(task.path);
        if (!(source instanceof obsidian_1.TFile))
            throw new Error((0, i18n_1.t)("sourceNotFound"));
        const leaf = this.app.workspace.getLeaf(true);
        await leaf.openFile(source);
        if (leaf.view instanceof obsidian_1.MarkdownView) {
            const editor = leaf.view.editor;
            const range = editor.lineCount();
            editor.setCursor(Math.min(task.line, Math.max(range - 1, 0)), 0);
            editor.scrollIntoView({ from: { line: Math.min(task.line, range - 1), ch: 0 }, to: { line: Math.min(task.line, range - 1), ch: 0 } }, true);
        }
    }
}
exports.default = EisenhowerPlugin;

},
"src/modals.ts": function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConfirmDeleteModal = exports.TaskInputModal = exports.MatrixFormModal = void 0;
const obsidian_1 = require("obsidian");
const core_1 = require("./core");
const i18n_1 = require("./i18n");
const types_1 = require("./types");
function showError(error) {
    new obsidian_1.Notice(error instanceof Error ? error.message : String(error), 7000);
}
function addSubmitButtons(modal, tr, submit, warning = false) {
    const error = modal.contentEl.createEl("p", { cls: "em-error", attr: { role: "alert" } });
    error.hidden = true;
    let pending = false;
    new obsidian_1.Setting(modal.contentEl).addButton(button => {
        if (warning) {
            button.setButtonText(tr("deleteLine"));
            if ("setDestructive" in button && typeof button.setDestructive === "function") {
                button.setDestructive();
            }
            else {
                // Older Obsidian versions style destructive buttons with this class.
                button.buttonEl.addClass("mod-warning");
            }
        }
        else {
            button.setButtonText(tr("save")).setCta();
        }
        button.onClick(async () => {
            if (pending)
                return;
            pending = true;
            button.setDisabled(true);
            error.hidden = true;
            try {
                await submit();
                modal.close();
            }
            catch (e) {
                error.textContent = e instanceof Error ? e.message : String(e);
                error.hidden = false;
                button.setDisabled(false);
                pending = false;
            }
        });
    }).addButton(button => button.setButtonText(tr("cancel")).onClick(() => modal.close()));
}
/** A mobile-compatible native Obsidian picker, restricted to existing vault entries. */
class VaultPathPicker extends obsidian_1.FuzzySuggestModal {
    constructor(app, kind, onPick, allowFile, language = "auto") {
        super(app);
        this.kind = kind;
        this.onPick = onPick;
        this.allowFile = allowFile;
        this.language = language;
        this.setPlaceholder((0, i18n_1.t)(kind === "folder" ? "findFolder" : "findFile", this.language));
    }
    getItems() {
        if (this.kind === "folder") {
            return this.app.vault.getAllLoadedFiles()
                .filter((f) => f instanceof obsidian_1.TFolder && Boolean(f.path) && f.path !== "/")
                .sort((a, b) => a.path.localeCompare(b.path));
        }
        return this.app.vault.getMarkdownFiles()
            .filter(f => !this.allowFile || this.allowFile(f))
            .sort((a, b) => a.path.localeCompare(b.path));
    }
    getItemText(item) { return item.path; }
    onChooseItem(item, _evt) { this.onPick(item); }
}
function openPicker(app, kind, onPick, filter, language = "auto") {
    const picker = new VaultPathPicker(app, kind, onPick, filter, language);
    if (!picker.getItems().length) {
        new obsidian_1.Notice((0, i18n_1.t)(kind === "folder" ? "noFolders" : "noMarkdown", language));
        return;
    }
    picker.open();
}
class MatrixFormModal extends obsidian_1.Modal {
    constructor(app, existing, onSubmit) {
        super(app);
        this.existing = existing;
        this.onSubmit = onSubmit;
    }
    onOpen() {
        const { contentEl } = this;
        const originalLang = this.existing?.language || "auto";
        const tr = (key) => (0, i18n_1.t)(key, originalLang);
        contentEl.empty();
        contentEl.createEl("h2", { text: this.existing ? tr("matrixSettings") : tr("newMatrix") });
        let type = this.existing?.source.kind || "folder";
        let path = this.existing?.source.path || "";
        let recursive = this.existing?.source.recursive ?? true;
        let subtasks = this.existing?.subtasks || "nested";
        let lang = originalLang;
        let taskFile = this.existing?.inboxFile || "";
        let filename = tr("matrixFilePlaceholder");
        let sourceInput;
        let taskFileInput;
        if (!this.existing)
            new obsidian_1.Setting(contentEl).setName(tr("matrixFile"))
                .setDesc(tr("matrixFileDesc"))
                .addText(t => t.setPlaceholder(tr("matrixFilePlaceholder"))
                .setValue(filename).onChange(v => { filename = v; }));
        const sourceRow = new obsidian_1.Setting(contentEl).setName(tr("sourceType"));
        sourceRow.addDropdown(d => d
            .addOption("folder", tr("folder"))
            .addOption("file", tr("file"))
            .setValue(type).onChange(v => {
            type = v;
            // A path selected for another source type must never be reused silently.
            path = "";
            sourceInput.setValue("");
            updateSourceRows();
        }));
        new obsidian_1.Setting(contentEl).setName(tr("sourcePath"))
            .setDesc(tr("sourceDesc"))
            .addText(t => {
            sourceInput = t;
            t.setPlaceholder(type === "folder" ? tr("chooseFolder") : tr("chooseFile"))
                .setValue(path).onChange(v => { path = v; });
        })
            .addButton(b => b.setButtonText(tr("choose")).onClick(() => {
            openPicker(this.app, type, selected => {
                path = selected.path;
                sourceInput.setValue(path);
                if (type === "folder" && taskFile && !(0, core_1.isPathInside)(taskFile, path, recursive)) {
                    taskFile = "";
                    taskFileInput.setValue("");
                }
                updateSourceRows();
            }, undefined, originalLang);
        }));
        const recursiveRow = new obsidian_1.Setting(contentEl).setName(tr("recursive"))
            .setDesc(tr("recursiveDesc"))
            .addToggle(t => t.setValue(recursive).onChange(v => { recursive = v; }));
        new obsidian_1.Setting(contentEl).setName(tr("subtasks")).addDropdown(d => d
            .addOption("nested", tr("nested"))
            .addOption("separate", tr("separate"))
            .addOption("hidden", tr("hidden"))
            .setValue(subtasks).onChange(v => { subtasks = v; }));
        new obsidian_1.Setting(contentEl).setName(tr("language")).setDesc(tr("languageDesc"))
            .addDropdown(d => d.addOption("auto", tr("auto"))
            .addOption("ru", tr("russian")).addOption("en", tr("english"))
            .setValue(lang).onChange(value => { lang = value; }));
        const taskFileRow = new obsidian_1.Setting(contentEl).setName(tr("newTaskFile"))
            .setDesc(tr("newTaskFileDesc"))
            .addText(t => {
            taskFileInput = t;
            t.setPlaceholder(tr("noFile")).setValue(taskFile).onChange(v => { taskFile = v; });
        })
            .addButton(b => b.setButtonText(tr("choose")).onClick(() => {
            const folderPath = (0, core_1.normalizeVaultPath)(path);
            const f = this.app.vault.getAbstractFileByPath(folderPath);
            if (!(f instanceof obsidian_1.TFolder)) {
                showError(new Error(tr("selectFolderFirst")));
                return;
            }
            openPicker(this.app, "file", selected => {
                taskFile = selected.path;
                taskFileInput.setValue(taskFile);
            }, candidate => (0, core_1.isPathInside)(candidate.path, folderPath, recursive), originalLang);
        }))
            .addExtraButton(b => b.setIcon("x").setTooltip(tr("clearFile"))
            .onClick(() => { taskFile = ""; taskFileInput.setValue(""); }));
        const updateSourceRows = () => {
            const folderMode = type === "folder";
            recursiveRow.settingEl.toggleClass("em-setting-hidden", !folderMode);
            taskFileRow.settingEl.toggleClass("em-setting-hidden", !folderMode);
            sourceInput.setPlaceholder(folderMode ? tr("chooseFolder") : tr("chooseFile"));
        };
        updateSourceRows();
        addSubmitButtons(this, tr, async () => {
            const cleanPath = (0, core_1.normalizeVaultPath)(path);
            const originalSource = this.existing?.source;
            if (!this.existing) {
                const selected = this.app.vault.getAbstractFileByPath(cleanPath);
                if (!cleanPath || (type === "folder" ? !(selected instanceof obsidian_1.TFolder) : !(selected instanceof obsidian_1.TFile && selected.extension === "md"))) {
                    throw new Error(type === "folder"
                        ? tr("sourceFolderRequired")
                        : tr("sourceFileRequired"));
                }
            }
            const keepFileSettings = type === "file" && originalSource?.kind === "file";
            const source = {
                kind: type, path: cleanPath,
                recursive: type === "folder" ? recursive : keepFileSettings && originalSource.recursive
            };
            const cleanTaskFile = type === "folder" ? (0, core_1.normalizeVaultPath)(taskFile) : keepFileSettings ? taskFile : "";
            if (!this.existing && cleanTaskFile) {
                const target = this.app.vault.getAbstractFileByPath(cleanTaskFile);
                if (!(target instanceof obsidian_1.TFile) || target.extension !== "md" ||
                    !(0, core_1.isPathInside)(target.path, source.path, source.recursive)) {
                    throw new Error(tr("targetOutsideSource"));
                }
            }
            const next = this.existing
                ? { ...this.existing, source, subtasks, language: lang, inboxFile: cleanTaskFile }
                : (0, core_1.createMatrix)(source, subtasks, cleanTaskFile, lang);
            await this.onSubmit(next, (0, core_1.normalizeVaultPath)(filename));
        });
    }
    onClose() { this.contentEl.empty(); }
}
exports.MatrixFormModal = MatrixFormModal;
class TaskInputModal extends obsidian_1.Modal {
    constructor(app, title, initialText, zone, suggestedFile, callback, source, language = "auto") {
        super(app);
        this.title = title;
        this.initialText = initialText;
        this.zone = zone;
        this.suggestedFile = suggestedFile;
        this.callback = callback;
        this.source = source;
        this.language = language;
    }
    onOpen() {
        const el = this.contentEl;
        const tr = (key) => (0, i18n_1.t)(key, this.language);
        el.empty();
        el.createEl("h2", { text: this.title });
        let text = this.initialText;
        let zone = this.zone;
        let path = this.suggestedFile || "";
        let fileInput = null;
        new obsidian_1.Setting(el).setName(tr("taskText"))
            .addText(t => t.setValue(text).onChange(v => { text = v; }).inputEl.focus());
        if (zone !== null)
            new obsidian_1.Setting(el).setName(tr("taskZone")).addDropdown(d => {
                for (const z of types_1.ZONES)
                    d.addOption(z, (0, i18n_1.t)(z, this.language));
                d.setValue(zone).onChange(v => { zone = v; });
            });
        if (this.suggestedFile !== null)
            new obsidian_1.Setting(el).setName(tr("taskFile"))
                .setDesc(tr("taskFileDesc"))
                .addText(t => {
                fileInput = t;
                t.setPlaceholder(tr("chooseFile")).setValue(path)
                    .onChange(v => { path = v; });
            })
                .addButton(b => b.setButtonText(tr("choose")).onClick(() => {
                openPicker(this.app, "file", item => {
                    path = item.path;
                    fileInput?.setValue(path);
                }, file => Boolean(this.source?.kind === "folder" &&
                    (0, core_1.isPathInside)(file.path, this.source.path, this.source.recursive)), this.language);
            })).setClass("em-new-task-file");
        addSubmitButtons(this, tr, async () => {
            if (!text.trim())
                throw new Error(tr("emptyTask"));
            const target = this.suggestedFile === null ? null : (0, core_1.normalizeVaultPath)(path);
            if (target !== null) {
                const file = this.app.vault.getAbstractFileByPath(target);
                if (!(file instanceof obsidian_1.TFile) || file.extension !== "md" ||
                    (this.source?.kind === "folder" && !(0, core_1.isPathInside)(file.path, this.source.path, this.source.recursive))) {
                    throw new Error(tr("selectTaskFile"));
                }
            }
            await this.callback(text, zone, target);
        });
    }
    onClose() { this.contentEl.empty(); }
}
exports.TaskInputModal = TaskInputModal;
class ConfirmDeleteModal extends obsidian_1.Modal {
    constructor(app, taskText, onConfirm, language = "auto", childCount = 0) {
        super(app);
        this.taskText = taskText;
        this.onConfirm = onConfirm;
        this.language = language;
        this.childCount = childCount;
    }
    onOpen() {
        this.contentEl.empty();
        const tr = (key) => (0, i18n_1.t)(key, this.language);
        this.contentEl.createEl("h2", { text: tr("deleteConfirm") });
        const text = this.childCount > 0 ? `${this.taskText} [${this.childCount}]` : this.taskText;
        this.contentEl.createEl("p", { text: (0, i18n_1.t)("deleteDescription", this.language, { text }) });
        if (this.childCount > 0)
            this.contentEl.setAttribute("data-child-count", String(this.childCount));
        addSubmitButtons(this, tr, this.onConfirm, true);
    }
    onClose() { this.contentEl.empty(); }
}
exports.ConfirmDeleteModal = ConfirmDeleteModal;

},
"src/store.ts": function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MatrixStore = void 0;
const obsidian_1 = require("obsidian");
const types_1 = require("./types");
const i18n_1 = require("./i18n");
const core_1 = require("./core");
// True only for segments under the source root. The source folder itself may be _fit or a dotfolder.
function excludedBelowSource(filePath, sourcePath) {
    const file = (0, core_1.normalizeVaultPath)(filePath);
    const root = (0, core_1.normalizeVaultPath)(sourcePath);
    if (root && !file.startsWith(root + "/"))
        return false;
    const relative = root ? file.slice(root.length + 1) : file;
    return relative.split("/").some(segment => segment.toLowerCase() === "_fit" || segment.startsWith("."));
}
class MatrixStore {
    constructor(app) {
        this.app = app;
    }
    async createMatrix(path, matrix) {
        const clean = (0, core_1.normalizeVaultPath)(path);
        if (!clean.endsWith(".md"))
            throw new Error((0, i18n_1.t)("matrixMustMd"));
        if (this.app.vault.getAbstractFileByPath(clean))
            throw new Error((0, i18n_1.t)("matrixExists"));
        await this.ensureFolder(clean);
        return this.app.vault.create(clean, (0, core_1.makeMatrixNote)(matrix));
    }
    async findMatrix(id, preferredPath) {
        const candidate = this.app.vault.getAbstractFileByPath(preferredPath);
        if (candidate instanceof obsidian_1.TFile && candidate.extension === "md") {
            const content = await this.app.vault.cachedRead(candidate);
            const { blocks, damaged } = (0, core_1.inspectMatrixNote)(content);
            // Never fall back to another copy when the preferred note has conflicted.
            if (damaged || (0, core_1.hasMergeConflict)(content))
                throw new Error((0, i18n_1.t)("matrixDamaged"));
            if (blocks.some(b => b.matrix.id === id))
                return candidate;
        }
        const found = [];
        for (const file of this.app.vault.getMarkdownFiles()) {
            if (file.path === preferredPath || excludedBelowSource(file.path, ""))
                continue;
            const body = await this.app.vault.cachedRead(file);
            if (!body.includes("```eisenhower-matrix"))
                continue;
            if ((0, core_1.readMatrixBlocks)(body).some(b => b.matrix.id === id))
                found.push(file);
            if (found.length > 1)
                break;
        }
        if (found.length !== 1)
            throw new Error(found.length === 0
                ? (0, i18n_1.t)("matrixMissing")
                : (0, i18n_1.t)("matrixDuplicate"));
        return found[0];
    }
    async loadMatrix(file, id) {
        return this.matrixFromContent(await this.app.vault.read(file), id);
    }
    matrixFromContent(content, id) {
        const { blocks, damaged } = (0, core_1.inspectMatrixNote)(content);
        if (damaged || (0, core_1.hasMergeConflict)(content))
            throw new Error((0, i18n_1.t)("matrixDamaged"));
        const matches = blocks.filter(block => block.matrix.id === id);
        if (matches.length !== 1)
            throw new Error((0, i18n_1.t)("matrixCorrupt"));
        return matches[0].matrix;
    }
    async updateMatrix(file, id, change, guard) {
        await this.app.vault.process(file, current => {
            guard?.(current);
            return (0, core_1.replaceMatrixBlock)(current, id, change);
        });
    }
    pathInSource(path, source) {
        if (source.kind === "file")
            return path === source.path;
        return (0, core_1.isPathInside)(path, source.path, source.recursive) && !excludedBelowSource(path, source.path);
    }
    validateSource(source) {
        if (!(0, core_1.validSource)(source))
            throw new Error((0, i18n_1.t)("sourcePathInvalid"));
        const file = this.app.vault.getAbstractFileByPath(source.path);
        if (source.kind === "file") {
            if (!(file instanceof obsidian_1.TFile) || file.extension !== "md")
                throw new Error((0, i18n_1.t)("fileMissing", "auto", { path: source.path }));
            return file;
        }
        if (!(file instanceof obsidian_1.TFolder))
            throw new Error((0, i18n_1.t)("folderMissing", "auto", { path: source.path }));
        return file;
    }
    async sourceFiles(source) {
        const file = this.validateSource(source);
        if (file instanceof obsidian_1.TFile)
            return [file];
        return this.app.vault.getMarkdownFiles().filter(f => this.pathInSource(f.path, source));
    }
    async loadTasks(source) {
        const files = await this.sourceFiles(source);
        const batches = await Promise.all(files.map(async (f) => (0, core_1.scanMarkdown)(await this.app.vault.cachedRead(f), f.path)));
        return batches.flat();
    }
    taskFile(path) {
        const file = this.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof obsidian_1.TFile) || file.extension !== "md")
            throw new Error((0, i18n_1.t)("taskSourceMissing", "auto", { path }));
        return file;
    }
    currentTask(current, task) {
        if ((0, core_1.hasMergeConflict)(current))
            throw new Error((0, i18n_1.t)("taskSourceConflict"));
        const matches = (0, core_1.scanMarkdown)(current, task.path).filter(candidate => task.anchor
            ? candidate.anchor === task.anchor
            : candidate.raw === task.raw);
        // Re-resolve against current Markdown context and compare the exact last-seen task.
        // A move up or down the note is harmless if the task is still unique and unchanged.
        const present = matches[0];
        if (matches.length !== 1 || present.raw !== task.raw ||
            (!task.anchor && current.split(/\r?\n/).filter(line => line === task.raw).length !== 1))
            throw new Error((0, i18n_1.t)("taskChanged"));
        if ((0, core_1.hasAmbiguousTaskAnchor)(present.raw))
            throw new Error((0, i18n_1.t)("taskIdChanged"));
        return present;
    }
    async assertTask(task) {
        const file = this.taskFile(task.path);
        const current = await this.app.vault.read(file);
        if (file.path !== task.path)
            throw new Error((0, i18n_1.t)("taskChanged"));
        this.assertTaskInContent(task, current);
    }
    assertTaskInContent(task, current) {
        this.currentTask(current, task);
    }
    async editTask(task, edit, guard) {
        const file = this.taskFile(task.path);
        const id = task.anchor ?? (0, types_1.newId)();
        await this.app.vault.process(file, current => {
            if (file.path !== task.path)
                throw new Error((0, i18n_1.t)("taskChanged"));
            guard?.(current, file.path);
            const present = this.currentTask(current, task);
            if (edit.remove)
                return (0, core_1.replaceLine)(current, present.line, null);
            const nextLine = (0, core_1.rewriteTaskLine)(present.raw, edit.done ?? present.done, edit.text, id);
            return (0, core_1.replaceLine)(current, present.line, nextLine);
        });
        return id;
    }
    async createTask(config, text, filePath, guard) {
        const normalized = text.trim();
        if (!normalized || /[\r\n]/.test(normalized))
            throw new Error((0, i18n_1.t)("singleLineTask"));
        const [blockToken] = (0, core_1.protectedBlockTokens)(normalized);
        if (blockToken)
            throw new Error((0, i18n_1.t)("blockTokenInText", "auto", { token: `^${blockToken.id}` }));
        let path;
        if (config.source.kind === "file")
            path = config.source.path;
        else {
            path = (0, core_1.normalizeVaultPath)(filePath || config.inboxFile);
            if (!path)
                throw new Error((0, i18n_1.t)("selectExistingTaskFile"));
            if (!path.endsWith(".md") || !(0, core_1.isPathInside)(path, config.source.path, config.source.recursive))
                throw new Error((0, i18n_1.t)("taskFileOutside"));
        }
        if (!this.pathInSource(path, config.source))
            throw new Error((0, i18n_1.t)("taskFileOutside"));
        const id = (0, types_1.newId)();
        const file = this.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof obsidian_1.TFile) || file.extension !== "md")
            throw new Error((0, i18n_1.t)("existingFileMissing", "auto", { path }));
        await this.app.vault.process(file, current => {
            if (file.path !== path)
                throw new Error((0, i18n_1.t)("taskFileOutside"));
            guard?.(current, file.path);
            if ((0, core_1.hasMergeConflict)(current))
                throw new Error((0, i18n_1.t)("taskSourceConflict"));
            const eol = current.includes("\r\n") ? "\r\n" : "\n";
            const next = current + (current.length && !current.endsWith("\n") ? eol : "") + `- [ ] ${normalized} ^${id}${eol}`;
            // Throwing here aborts the write, so an invisible task is never appended.
            if (!(0, core_1.scanMarkdown)(next, path).some(task => task.anchor === id))
                throw new Error((0, i18n_1.t)("taskNotVisibleAfterAdd"));
            return next;
        });
        return id;
    }
    async ensureFolder(filePath) {
        const parts = (0, core_1.normalizeVaultPath)(filePath).split("/").slice(0, -1);
        let current = "";
        for (const segment of parts) {
            current = current ? `${current}/${segment}` : segment;
            const found = this.app.vault.getAbstractFileByPath(current);
            if (found && !(found instanceof obsidian_1.TFolder))
                throw new Error((0, i18n_1.t)("cantCreateFolder", "auto", { path: current }));
            if (!found)
                await this.app.vault.createFolder((0, obsidian_1.normalizePath)(current));
        }
    }
    async rewritePathsAfterRename(moved, oldPath) {
        // In-app rename: keep source paths in sync. Remote FIT renames may arrive as delete/create.
        const newPath = moved.path;
        const redirect = (original) => {
            if (original === oldPath)
                return newPath;
            if (moved instanceof obsidian_1.TFolder && original.startsWith(oldPath + "/"))
                return newPath + original.slice(oldPath.length);
            return original;
        };
        const redirectTaskKey = (key) => {
            // Foreign block IDs are keyed by their file path, unlike globally scoped em IDs.
            const separator = key.lastIndexOf("#^");
            return separator < 0 ? key : redirect(key.slice(0, separator)) + key.slice(separator);
        };
        const taskKeys = (matrix) => new Set([
            ...Object.keys(matrix.assignments), ...types_1.ZONES.flatMap(zone => matrix.order[zone])
        ]);
        const affected = (matrix) => redirect(matrix.source.path) !== matrix.source.path || redirect(matrix.inboxFile) !== matrix.inboxFile ||
            [...taskKeys(matrix)].some(key => key !== redirectTaskKey(key));
        const serializedOldPath = JSON.stringify(oldPath).slice(1, -1);
        const reasons = [];
        const recordFailure = (file, error) => {
            reasons.push(`${file.path} — ${error instanceof Error ? error.message : String(error)}`);
        };
        for (const file of this.app.vault.getMarkdownFiles()) {
            if (excludedBelowSource(file.path, ""))
                continue;
            let content;
            try {
                content = await this.app.vault.cachedRead(file);
            }
            catch (error) {
                recordFailure(file, error);
                continue;
            }
            const { blocks, damaged } = (0, core_1.inspectMatrixNote)(content);
            if (damaged) {
                if (blocks.some(block => affected(block.matrix)) || content.includes(serializedOldPath))
                    recordFailure(file, (0, i18n_1.t)("matrixDamaged"));
                continue;
            }
            for (const block of blocks) {
                if (!affected(block.matrix))
                    continue;
                try {
                    await this.updateMatrix(file, block.matrix.id, state => {
                        const keys = taskKeys(state);
                        if (new Set([...keys].map(redirectTaskKey)).size !== keys.size)
                            throw new Error((0, i18n_1.t)("renameAssignmentConflict", state.language));
                        return {
                            ...state,
                            source: { ...state.source, path: redirect(state.source.path) },
                            inboxFile: redirect(state.inboxFile),
                            assignments: Object.fromEntries(Object.entries(state.assignments).map(([key, zone]) => [redirectTaskKey(key), zone])),
                            order: { ...state.order, ...Object.fromEntries(types_1.ZONES.map(zone => [zone, state.order[zone].map(redirectTaskKey)])) }
                        };
                    });
                }
                catch (error) {
                    recordFailure(file, error);
                }
            }
        }
        if (reasons.length)
            throw new Error((0, i18n_1.t)("renamePartial", "auto", { count: reasons.length, error: reasons.join(" · ") }));
    }
}
exports.MatrixStore = MatrixStore;

},
"src/types.ts": function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ZONE_NAMES = exports.ZONES = exports.QUADRANTS = void 0;
exports.emptyOrder = emptyOrder;
exports.newId = newId;
exports.QUADRANTS = ["do", "schedule", "delegate", "eliminate"];
exports.ZONES = ["do", "schedule", "delegate", "eliminate", "inbox"];
exports.ZONE_NAMES = {
    do: "I. Срочно и важно",
    schedule: "II. Важно, не срочно",
    delegate: "III. Срочно, не важно",
    eliminate: "IV. Не срочно и не важно",
    inbox: "Входящие"
};
function emptyOrder() {
    return { do: [], schedule: [], delegate: [], eliminate: [], inbox: [] };
}
function newId() {
    // Browser crypto API is supported on desktop and mobile; no Node dependency.
    const random = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().replace(/-/g, "")
        : Array.from({ length: 6 }, () => Math.random().toString(36).slice(2, 6)).join("");
    return `em-${random.slice(0, 24)}`;
}

},
"src/view.ts": function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MatrixView = void 0;
const obsidian_1 = require("obsidian");
const core_1 = require("./core");
const modals_1 = require("./modals");
const types_1 = require("./types");
const i18n_1 = require("./i18n");
function sameSource(a, b) {
    return a.kind === b.kind && a.path === b.path && a.recursive === b.recursive;
}
class MatrixView extends obsidian_1.MarkdownRenderChild {
    tr(key, params = {}) {
        return (0, i18n_1.t)(key, this.config?.language || "auto", params);
    }
    constructor(host, root, id, preferredPath) {
        super(root);
        this.host = host;
        this.root = root;
        this.id = id;
        this.preferredPath = preferredPath;
        this.tasks = [];
        this.active = "do";
        this.actionTail = Promise.resolve();
        this.actionDepth = 0;
        this.unloaded = false;
        this.completedOpen = false;
        this.serial = 0;
        this.seenDuplicateIds = new Set();
        /** One parent for MarkdownRenderer children of the current draw. Replaced on each render. */
        this.renderComponent = new obsidian_1.Component();
        root.addClass("em-root");
    }
    onload() {
        this.registerEvent(this.host.app.vault.on("modify", file => { this.onVaultFile(file); }));
        this.registerEvent(this.host.app.vault.on("create", file => { this.onVaultFile(file); }));
        this.registerEvent(this.host.app.vault.on("delete", file => { this.onVaultFile(file); }));
        this.registerEvent(this.host.app.vault.on("rename", (file, oldPath) => { this.onVaultFile(file, oldPath); }));
        void this.refresh();
    }
    onunload() {
        this.unloaded = true;
        this.serial++;
        this.dragging = undefined;
        if (this.timer !== undefined)
            window.clearTimeout(this.timer);
        this.timer = undefined;
        this.renderComponent.unload();
    }
    /** Matrix note, configured source, or a still-unloaded config. Rename checks both paths. */
    onVaultFile(file, oldPath) {
        if (this.pathAffectsView(file?.path) || (oldPath !== undefined && this.pathAffectsView(oldPath)))
            this.scheduleRefresh();
    }
    pathAffectsView(path) {
        if (!this.config || path === undefined)
            return true;
        if (path === this.file?.path || path === this.preferredPath)
            return true;
        const source = this.config.source;
        if (source.kind === "file")
            return path === source.path;
        // isPathInside is false for the folder path itself. Creating, deleting, or renaming that folder still refreshes.
        return (0, core_1.normalizeVaultPath)(path) === (0, core_1.normalizeVaultPath)(source.path)
            || (0, core_1.isPathInside)(path, source.path, source.recursive);
    }
    scheduleRefresh(delay = 200) {
        if (this.unloaded)
            return;
        if (this.timer !== undefined)
            window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => {
            this.timer = undefined;
            if (this.unloaded || this.actionDepth > 0)
                return;
            void this.refresh();
        }, delay);
    }
    async refresh() {
        if (this.unloaded)
            return;
        const serial = ++this.serial;
        let loaded;
        try {
            const file = await this.host.store.findMatrix(this.id, this.file?.path || this.preferredPath);
            const config = await this.host.store.loadMatrix(file, this.id);
            if (serial !== this.serial || this.unloaded)
                return;
            loaded = { file, config };
            const tasks = await this.host.store.loadTasks(config.source);
            if (serial !== this.serial || this.unloaded)
                return;
            this.file = file;
            this.config = config;
            this.tasks = tasks;
            const count = new Map();
            for (const task of tasks)
                if (task.anchor)
                    count.set(task.id, (count.get(task.id) || 0) + 1);
            this.seenDuplicateIds = new Set([...count].filter(([, n]) => n > 1).map(([id]) => id));
            this.render();
        }
        catch (e) {
            if (serial !== this.serial || this.unloaded)
                return;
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
    bind(element, event, handler) {
        // Dynamic elements are discarded on redraw; do not retain listeners in Component.
        element.addEventListener(event, handler);
    }
    notify(error) {
        console.error("[Eisenhower Folder Matrix]", error);
        new obsidian_1.Notice(error instanceof Error ? error.message : String(error), 8000);
    }
    action(operation) {
        this.actionDepth++;
        const job = this.actionTail.then(operation).finally(() => {
            this.actionDepth--;
            if (this.actionDepth === 0)
                this.scheduleRefresh(70);
        });
        this.actionTail = job.catch(() => undefined);
        return job;
    }
    requireConfig() {
        if (!this.file || !this.config)
            throw new Error(this.tr("configNotLoaded"));
        return { config: this.config, file: this.file, tasks: this.tasks, duplicates: this.seenDuplicateIds };
    }
    checkId(task, context) {
        if (context.duplicates.has(task.id))
            throw new Error((0, i18n_1.t)("duplicateId", context.config.language));
    }
    async checkSharedId(task, current) {
        if (task.anchor === null || task.id !== task.anchor)
            return;
        const tasks = await this.host.store.loadTasks(current.source);
        if (tasks.filter(candidate => candidate.id === task.id).length > 1)
            throw new Error((0, i18n_1.t)("duplicateId", current.language));
    }
    checkSource(context, current, path) {
        if (!sameSource(context.config.source, current.source))
            throw new Error((0, i18n_1.t)("actionSourceChanged", context.config.language));
        if (!this.host.store.pathInSource(path, current.source))
            throw new Error((0, i18n_1.t)("sourceOutOfScope", context.config.language));
    }
    checkAssignment(context, current, task) {
        if ((0, core_1.getTaskZone)(task, context.config) !== (0, core_1.getTaskZone)(task, current))
            throw new Error((0, i18n_1.t)("actionAssignmentChanged", context.config.language));
    }
    sourceGuard(file, check) {
        return (contents, path) => {
            // A shared note supplies both the matrix and the task snapshot in this transaction.
            if (path === file.path)
                check(this.host.store.matrixFromContent(contents, this.id));
        };
    }
    move(task, destination, before, context = this.requireConfig(), dropContext) {
        return this.action(async () => {
            this.checkId(task, context);
            const check = (current) => {
                this.checkSource(context, current, task.path);
                this.checkAssignment(context, current, task);
                if (before) {
                    this.checkSource(context, current, before.path);
                    if ((0, core_1.getTaskZone)(before, current) !== destination)
                        throw new Error((0, i18n_1.t)("actionAssignmentChanged", context.config.language));
                }
            };
            await this.checkSharedId(task, context.config);
            if (before) {
                this.checkId(before, dropContext ?? context);
                await this.host.store.assertTask(before);
            }
            const current = await this.host.store.loadMatrix(context.file, this.id);
            check(current);
            let id;
            try {
                // Anchored lines keep Task.id as the matrix key (path#^id for a foreign anchor).
                // A quadrant move must not rewrite a line that already has its anchor.
                if (task.anchor) {
                    await this.host.store.assertTask(task);
                    id = task.id;
                }
                else {
                    id = await this.host.store.editTask(task, {}, this.sourceGuard(context.file, check));
                }
            }
            catch (error) {
                throw new Error((0, i18n_1.t)("attachTaskError", context.config.language, { error: error instanceof Error ? error.message : String(error) }));
            }
            try {
                await this.host.store.updateMatrix(context.file, this.id, latest => {
                    check(latest);
                    const visible = before || dropContext ? this.visibleRootTasks(dropContext ?? context, latest)
                        .filter(peer => (0, core_1.getTaskZone)(peer, latest) === destination) : undefined;
                    const visibleIds = visible && (0, core_1.orderedTasks)(visible, destination, latest).map(peer => peer.id);
                    return (0, core_1.moveAssignment)(latest, id, destination, before?.id, { previousId: task.id, visibleIds });
                }, contents => {
                    if (task.anchor && task.path === context.file.path)
                        this.host.store.assertTaskInContent(task, contents);
                    if (before?.path === context.file.path)
                        this.host.store.assertTaskInContent(before, contents);
                });
            }
            catch (error) {
                const key = task.anchor ? "writeQuadrantError" : "taskAnchorQuadrantFailed";
                throw new Error((0, i18n_1.t)(key, context.config.language, { error: error instanceof Error ? error.message : String(error) }));
            }
        });
    }
    changeTask(task, change, context = this.requireConfig()) {
        return this.action(async () => {
            this.checkId(task, context);
            const check = (current) => {
                this.checkSource(context, current, task.path);
                if (change.remove)
                    this.checkAssignment(context, current, task);
            };
            if (change.remove)
                await this.checkSharedId(task, context.config);
            const current = await this.host.store.loadMatrix(context.file, this.id);
            check(current);
            const id = await this.host.store.editTask(task, change, this.sourceGuard(context.file, check));
            const savedPosition = types_1.ZONES.some(zone => current.order[zone].includes(task.id));
            if (change.remove ? Boolean(task.anchor || savedPosition) : !task.anchor && savedPosition) {
                try {
                    await this.host.store.updateMatrix(context.file, this.id, latest => {
                        check(latest);
                        const next = { ...latest, assignments: { ...latest.assignments }, order: { ...latest.order } };
                        if (change.remove)
                            delete next.assignments[task.id];
                        for (const zone of types_1.ZONES) {
                            next.order[zone] = change.remove ? next.order[zone].filter(key => key !== task.id)
                                : next.order[zone].map(key => key === task.id ? id : key);
                        }
                        return next;
                    });
                }
                catch (error) {
                    const key = change.remove ? "taskDeletedCleanupFailed" : "taskOrderSaveFailed";
                    this.notify(new Error((0, i18n_1.t)(key, context.config.language, { error: error instanceof Error ? error.message : String(error) })));
                }
            }
        });
    }
    newTask(zone, context) {
        const { config, file } = context;
        const defaultFile = config.source.kind === "file" ? null : config.inboxFile || "";
        new modals_1.TaskInputModal(this.host.app, (0, i18n_1.t)("newTask", config.language), "", zone, defaultFile, (text, target, selected) => this.action(async () => {
            const path = selected ?? config.source.path;
            const check = (current) => {
                this.checkSource(context, current, path);
                if (defaultFile !== null && selected === defaultFile && current.inboxFile !== defaultFile)
                    throw new Error((0, i18n_1.t)("actionSourceChanged", config.language));
            };
            const current = await this.host.store.loadMatrix(file, this.id);
            check(current);
            const id = await this.host.store.createTask(current, text, selected ?? undefined, this.sourceGuard(file, check));
            if (target && target !== "inbox") {
                try {
                    await this.host.store.updateMatrix(file, this.id, latest => {
                        this.checkSource(context, latest, path);
                        return (0, core_1.moveAssignment)(latest, id, target);
                    });
                }
                catch (error) {
                    this.notify(new Error((0, i18n_1.t)("taskAddedQuadrantFailed", config.language, { error: error instanceof Error ? error.message : String(error) })));
                }
            }
        }), config.source, config.language).open();
    }
    editTask(task, context) {
        const { language } = context.config;
        new modals_1.TaskInputModal(this.host.app, (0, i18n_1.t)("editTask", language), task.text, null, null, (text) => this.changeTask(task, { text }, context), undefined, language).open();
    }
    settings(context) {
        const { config, file } = context;
        new modals_1.MatrixFormModal(this.host.app, config, next => this.action(async () => {
            const sourceChanged = !sameSource(config.source, next.source);
            if (!sourceChanged && next.inboxFile === config.inboxFile && next.subtasks === config.subtasks && next.language === config.language)
                return;
            const conflict = () => { throw new Error((0, i18n_1.t)("settingsConflict", config.language)); };
            const merge = (original, submitted, latest) => {
                if (original === submitted)
                    return latest;
                if (original !== latest && submitted !== latest)
                    conflict();
                return submitted;
            };
            await this.host.store.updateMatrix(file, this.id, current => {
                if (sourceChanged && next.source.kind !== current.source.kind && !sameSource(config.source, current.source))
                    conflict();
                const source = {
                    ...current.source,
                    kind: merge(config.source.kind, next.source.kind, current.source.kind),
                    path: merge(config.source.path, next.source.path, current.source.path),
                    recursive: merge(config.source.recursive, next.source.recursive, current.source.recursive)
                };
                if (source.kind !== next.source.kind && next.inboxFile !== config.inboxFile)
                    conflict();
                const inboxFile = merge(config.inboxFile, next.inboxFile, current.inboxFile);
                const subtasks = merge(config.subtasks, next.subtasks, current.subtasks);
                const language = merge(config.language, next.language, current.language);
                this.host.store.validateSource(source);
                if (source.kind === "folder" && inboxFile) {
                    const target = this.host.app.vault.getAbstractFileByPath(inboxFile);
                    if (!(target instanceof obsidian_1.TFile) || target.extension !== "md" || !this.host.store.pathInSource(inboxFile, source))
                        throw new Error((0, i18n_1.t)("targetOutsideSource", config.language));
                }
                return { ...current, source, inboxFile, subtasks, language };
            });
        })).open();
    }
    render() {
        this.renderComponent.unload();
        this.renderComponent = new obsidian_1.Component();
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
        for (const q of types_1.QUADRANTS) {
            const count = roots.filter(t => (0, core_1.getTaskZone)(t, config) === q).length;
            const tab = tabs.createEl("button", { text: `${this.shortName(q)} · ${count}`, cls: `em-tab ${q === this.active ? "em-tab-active" : ""}` });
            this.bind(tab, "click", () => { this.active = q; this.render(); });
        }
        const grid = root.createDiv({ cls: "em-grid" });
        for (const q of types_1.QUADRANTS)
            this.makeZone(grid, q, roots.filter(t => (0, core_1.getTaskZone)(t, config) === q), context);
        this.makeZone(root, "inbox", roots.filter(t => (0, core_1.getTaskZone)(t, config) === "inbox"), context);
        this.renderCompleted(root, context);
        if (this.seenDuplicateIds.size)
            root.createDiv({ cls: "em-warning", text: this.tr("duplicatesWarning") });
    }
    shortName(q) {
        return this.tr(({ do: "shortDo", schedule: "shortSchedule", delegate: "shortDelegate", eliminate: "shortEliminate" }[q]));
    }
    visibleRootTasks(context, config = context.config) {
        const active = context.tasks.filter(t => !t.done);
        if (config.subtasks === "separate")
            return active;
        const byId = new Map(context.tasks.map(t => [t.id, t]));
        if (config.subtasks === "hidden")
            return active.filter(t => !t.parentId);
        // In nested mode child tasks are rendered inside their nearest unfinished ancestor.
        // A child of a completed parent becomes a visible root, so it won't be lost.
        return active.filter(t => !t.parentId || context.duplicates.has(t.parentId) ||
            !byId.get(t.parentId) || Boolean(byId.get(t.parentId)?.done));
    }
    makeZone(container, zone, items, context) {
        const { config } = context;
        const panel = container.createDiv({ cls: `em-zone em-${zone} ${zone === this.active ? "em-active" : ""}` });
        const heading = panel.createDiv({ cls: "em-zone-heading" });
        heading.createEl("strong", { text: this.tr(zone) });
        const toolbar = heading.createDiv({ cls: "em-zone-toolbar" });
        toolbar.createSpan({ text: String(items.length), cls: "em-count" });
        const plus = toolbar.createEl("button", { cls: "em-plus", text: "+", attr: { "aria-label": this.tr("addTo", { zone: this.tr(zone) }) } });
        this.bind(plus, "click", () => this.newTask(zone, context));
        const list = panel.createDiv({ cls: "em-zone-list" });
        const sorted = (0, core_1.orderedTasks)(items, zone, config);
        if (!sorted.length)
            list.createDiv({ cls: "em-empty", text: this.tr("dragToZone") });
        for (const item of sorted)
            this.makeCard(list, item, 0, context, zone);
        this.bind(panel, "dragover", e => { e.preventDefault(); panel.addClass("em-drag-over"); });
        this.bind(panel, "dragleave", e => {
            const target = e.relatedTarget;
            const ownerNode = panel.ownerDocument.defaultView?.Node;
            if (!ownerNode || !(target instanceof ownerNode) || !panel.contains(target))
                panel.removeClass("em-drag-over");
        });
        this.bind(panel, "drop", e => {
            e.preventDefault();
            panel.removeClass("em-drag-over");
            this.drop(e.dataTransfer?.getData("text/plain"), zone, context);
        });
    }
    drop(id, zone, context, before) {
        if (!id || id === before?.id)
            return;
        const drag = this.dragging;
        if (drag?.task.id === id) {
            void this.move(drag.task, zone, before, drag.context, context).catch(error => this.notify(error));
            return;
        }
        const task = context.tasks.find(t => t.id === id && !t.done);
        if (task)
            void this.move(task, zone, before, context, context).catch(error => this.notify(error));
    }
    openCardMenu(event, task, canMove, context) {
        const menu = new obsidian_1.Menu();
        if (canMove) {
            for (const zone of types_1.ZONES) {
                menu.addItem(item => item.setTitle(this.tr("moveTo", { zone: this.tr(zone) }))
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
            .onClick(() => new modals_1.ConfirmDeleteModal(this.host.app, task.text, () => this.changeTask(task, { remove: true }, context), context.config.language, childCount).open()));
        menu.showAtMouseEvent(event);
    }
    makeCard(holder, task, depth, context, zone) {
        const { config } = context;
        const card = holder.createDiv({ cls: "em-card" });
        if (depth)
            card.addClass("em-subtask");
        if (task.done)
            card.addClass("em-card-done");
        const canMove = depth === 0 && !task.done;
        const row = card.createDiv({ cls: "em-card-row" });
        if (canMove) {
            card.draggable = true;
            row.createSpan({ text: "⠿", cls: "em-grip", attr: { title: this.tr("dragCard") } });
            this.bind(card, "dragstart", e => {
                this.dragging = { task, context };
                e.dataTransfer?.setData("text/plain", task.id);
                if (e.dataTransfer)
                    e.dataTransfer.effectAllowed = "move";
            });
            this.bind(card, "dragend", () => { this.dragging = undefined; });
            this.bind(card, "dragover", e => e.preventDefault());
            this.bind(card, "drop", e => {
                e.preventDefault();
                e.stopPropagation();
                if (zone)
                    this.drop(e.dataTransfer?.getData("text/plain"), zone, context, task);
            });
        }
        else
            row.createSpan({ text: "•", cls: "em-grip-muted" });
        const checkbox = row.createEl("input", {
            type: "checkbox",
            attr: { "aria-label": task.done ? this.tr("markOpen") : this.tr("markDone") }
        });
        checkbox.checked = task.done;
        this.bind(checkbox, "change", () => {
            void this.changeTask(task, { done: checkbox.checked }, context).catch(error => {
                checkbox.checked = task.done;
                this.notify(error);
            });
        });
        const content = row.createDiv({ cls: "em-card-content" });
        const textEl = content.createDiv({ cls: "em-card-text" });
        // Render links, bold text and Obsidian ==highlights== as Markdown, not raw markers.
        void obsidian_1.MarkdownRenderer.render(this.host.app, task.text, textEl, task.path, this.renderComponent)
            .catch(() => { textEl.setText(task.text); });
        const basename = task.path.split("/").pop() || task.path;
        const sourceLabel = task.group ? `${task.group} · ${basename}` : basename;
        content.createDiv({ text: sourceLabel, cls: "em-card-source",
            attr: { title: this.tr("sourceLine", { path: task.path, line: task.line + 1 }) } });
        const more = row.createEl("button", { text: "⋯", cls: "em-card-menu", attr: {
                title: this.tr("actions"), "aria-label": this.tr("actions")
            } });
        this.bind(more, "click", e => {
            e.preventDefault();
            e.stopPropagation();
            this.openCardMenu(e, task, canMove, context);
        });
        this.bind(card, "dblclick", e => { if (e.target === card || e.target === textEl)
            this.editTask(task, context); });
        if (config.subtasks === "nested" && !task.done && !context.duplicates.has(task.id)) {
            const children = context.tasks.filter(t => t.parentId === task.id && !t.done)
                .sort((a, b) => a.line - b.line);
            if (children.length) {
                const childHolder = card.createDiv({ cls: "em-children" });
                for (const child of children)
                    this.makeCard(childHolder, child, depth + 1, context, zone);
            }
        }
    }
    renderCompleted(root, context) {
        const done = context.tasks.filter(t => t.done).sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
        const details = root.createEl("details", { cls: "em-completed" });
        const summary = details.createEl("summary");
        summary.createSpan({ text: "✓ " + this.tr("completed", { count: done.length }) });
        let rendered = false;
        const showDone = () => {
            if (rendered)
                return;
            rendered = true;
            if (!done.length) {
                details.createDiv({ text: this.tr("noCompleted"), cls: "em-empty" });
                return;
            }
            const list = details.createDiv({ cls: "em-completed-list" });
            for (const task of done)
                this.makeCard(list, task, 0, context);
        };
        // Remember the open state, but skip Markdown cards until the section is actually open.
        this.bind(details, "toggle", () => {
            this.completedOpen = details.open;
            if (details.open)
                showDone();
        });
        details.open = this.completedOpen;
        if (details.open)
            showDone();
    }
}
exports.MatrixView = MatrixView;

},
};
const __cache = Object.create(null);
function __load(spec) {
  if (!__modules[spec]) throw Error('Cannot find internal module: '+spec);
  if (__cache[spec]) return __cache[spec].exports;
  const item = {exports:{}}; __cache[spec]=item;
  const localRequire = (part) => {
    if (part === 'obsidian') return require('obsidian');
    if (part === '@codemirror/view') return require('@codemirror/view');
    const from = spec.split('/').slice(0,-1);
    for(const chunk of part.split('/')) {
      if (chunk === '.' || !chunk) continue;
      if (chunk === '..') from.pop(); else from.push(chunk);
    }
    return __load(from.join('/')+'.ts');
  };
  __modules[spec](item, item.exports, localRequire);
  return item.exports;
}
module.exports = __load('src/main.ts').default;
