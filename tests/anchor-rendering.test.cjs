const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { EditorState, StateEffect, StateField } = require('@codemirror/state');
const obsidian = require('./mock-obsidian.cjs');
obsidian.editorLivePreviewField = StateField.define({ create: () => true, update: value => value });
obsidian.install();
require.extensions['.ts'] = (mod, name) => {
  const js = ts.transpileModule(fs.readFileSync(name, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;
  mod._compile(js, name);
};
const { TaskAnchorPreview, hideRenderedTaskAnchors } = require('../src/anchors.ts');
const { hasAmbiguousTaskAnchor, rewriteTaskLine, scanMarkdown } = require('../src/core.ts');

const id = 'em-abcdefgh';
const secondId = 'em-ijklmnop';
const task = '>   - [ ] Task ^EM-ABCDEFGH in a callout\t  ';
assert.equal(rewriteTaskLine(task, true, undefined, id), task.replace('[ ]', '[x]'));
assert.equal(rewriteTaskLine(task, true, '[[Task in a new callout]]', id),
  '>   - [x] [[Task in a new callout]] ^EM-ABCDEFGH\t  ');
assert.equal(rewriteTaskLine(`- [ ] Task ^${id} ^CustomID`, false, 'Updated text ^CustomID', id),
  `- [ ] Updated text ^${id} ^CustomID`);
assert.equal(rewriteTaskLine('  - [X] Keep    ', true, undefined, id), `  - [X] Keep ^${id}    `);
assert.equal(rewriteTaskLine('- [ ] Keep me ^CustomID  ', false, 'New text', 'CustomID'), '- [ ] New text ^CustomID  ');
assert.equal(hasAmbiguousTaskAnchor(`- [ ] Ambiguous ^${id} ^${secondId}`), true);
assert.throws(() => rewriteTaskLine(`- [ ] Existing ^foreign text ^${id}`, false, 'Two ^foreign ^foreign copies', id), /block ID/);

const markdown = [
  '> [!info] Callout', task, `>     - [x] Nested ^${secondId}`, '> <!--',
  '> - [ ] Quoted comment ^em-quotesxx', '> -->', '```dataviewjs', '- [ ] Fenced ^em-somecode', '```',
  '    - [ ] Indented code ^hidden', '- [ ] Foreign ^ForeignID', '- [ ] Short ^qa',
  '- [ ] A mid-line ^qa stays visible', `- [ ] Mixed ^${id} and ^keep1`,
  `- [ ] Ambiguous ^${id} ^${secondId}`, 'Outside a task ^em-outside1'
].join('\n');
assert.equal(scanMarkdown(markdown, 'a.md').some(task => task.text.startsWith('Quoted comment')), false);
const state = EditorState.create({ doc: markdown, extensions: [obsidian.editorLivePreviewField] });
const view = { state, visibleRanges: [{ from: 0, to: markdown.length }] };
const preview = new TaskAnchorPreview(view);
function decoratedText() {
  const tokens = [];
  preview.decorations.between(0, view.state.doc.length, (from, to) => {
    tokens.push(view.state.sliceDoc(from, to));
  });
  return tokens;
}
const allDecorations = ['^EM-ABCDEFGH', `^${secondId}`, '^ForeignID', '^qa', `^${id}`, '^keep1'];
assert.deepEqual(decoratedText(), allDecorations);

const anchorPosition = markdown.indexOf('^EM-ABCDEFGH');
view.state = view.state.update({ selection: { anchor: anchorPosition } }).state;
preview.update({ view, state: view.state, selectionSet: true });
assert.deepEqual(decoratedText(), allDecorations.slice(1));

const foreignPosition = markdown.indexOf('^ForeignID');
view.state = view.state.update({ selection: { anchor: foreignPosition } }).state;
preview.update({ view, state: view.state, selectionSet: true });
assert.deepEqual(decoratedText(), allDecorations.filter(token => token !== '^ForeignID'));

view.state = view.state.update({ selection: { anchor: 0 }, changes: { from: 0, insert: '\n' } }).state;
view.visibleRanges = [{ from: 0, to: view.state.doc.length }];
preview.update({ view, state: view.state, docChanged: true, selectionSet: true });
assert.deepEqual(decoratedText(), allDecorations);
view.visibleRanges = [{ from: 0, to: view.state.doc.line(3).to }];
preview.update({ view, state: view.state, viewportChanged: true });
assert.deepEqual(decoratedText(), ['^EM-ABCDEFGH']);

view.state = view.state.update({ effects: StateEffect.reconfigure.of([]) }).state;
preview.update({ view, state: view.state });
assert.deepEqual(decoratedText(), []);

const readingDocument = {};
function element(selector, ...children) {
  const node = {
    selector, nodeType: 1, ELEMENT_NODE: 1, childNodes: [], ownerDocument: readingDocument,
    matches(selectors) { return selectors.split(/,\s*/).includes(this.selector) || selectors.includes(`.${this.className}`); },
    querySelectorAll(selector) {
      return this.childNodes.flatMap(child => child.nodeType === 1
        ? [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)] : []);
    },
    appendChild(child) { this.childNodes.push(child); child.parent = this; },
    createSpan({ cls }) {
      const span = Object.assign(element('span'), { className: cls, ownerDocument: this.ownerDocument });
      this.appendChild(span);
      return span;
    }
  };
  children.forEach(child => node.appendChild(child));
  return node;
}
function text(data) {
  return {
    data, nodeType: 3, TEXT_NODE: 3, ownerDocument: readingDocument,
    get parentElement() { return this.parent; },
    splitText(offset) {
      const tail = text(this.data.slice(offset));
      this.data = this.data.slice(0, offset);
      tail.parent = this.parent;
      this.parent.childNodes.splice(this.parent.childNodes.indexOf(this) + 1, 0, tail);
      return tail;
    },
    replaceWith(replacement) {
      const siblings = replacement.parent?.childNodes;
      if (siblings?.includes(replacement)) siblings.splice(siblings.indexOf(replacement), 1);
      this.parent.childNodes.splice(this.parent.childNodes.indexOf(this), 1, replacement);
      replacement.parent = this.parent;
      this.parent = null;
    }
  };
}

const visible = element('li.task-list-item', text(`Before ^${id} after`));
const escaped = element('li.task-list-item', text(`Escaped ^${secondId}`));
const code = element('li.task-list-item', element('code', text('Code ^em-example1 token')));
const foreign = element('li.task-list-item', text('Foreign ^CustomID'));
const root = element('ul', visible, escaped, code, foreign);
hideRenderedTaskAnchors(root, {
  sourcePath: 'a.md',
  getSectionInfo: () => ({ text: [
    `- [ ] Before ^${id} after`, `- [ ] Escaped \\^${secondId}`,
    '- [ ] `Code ^em-example1 token`', '- [ ] Foreign ^CustomID'
  ].join('\n') })
});
assert.equal(visible.childNodes[1].className, 'em-reading-task-anchor');
assert.equal(visible.childNodes[1].ownerDocument, readingDocument);
assert.equal(visible.childNodes.length, 3);
assert.equal(visible.childNodes[1].childNodes[0].data, `^${id}`);
assert.equal(visible.childNodes[0].data + visible.childNodes[2].data, 'Before  after');
assert.equal(escaped.childNodes[0].data, `Escaped ^${secondId}`);
assert.equal(code.childNodes[0].childNodes[0].data, 'Code ^em-example1 token');
assert.equal(foreign.childNodes[0].data, 'Foreign ^CustomID');

console.log('PASS task anchor preservation and Reading, Live Preview, and Source-mode rendering.');
