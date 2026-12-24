const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const mock = require('./mock-obsidian.cjs');
mock.install();
require.extensions['.ts'] = (mod, name) => {
  const js = ts.transpileModule(fs.readFileSync(name, 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020}
  }).outputText;
  mod._compile(js, name);
};
const {MatrixView} = require('../src/view.ts');
const {ConfirmDeleteModal} = require('../src/modals.ts');
const {MatrixStore} = require('../src/store.ts');
const {t} = require('../src/i18n.ts');

const timers = new Map();
let timerSeq = 1;
global.window = {
  setTimeout(fn) {
    const id = timerSeq++;
    timers.set(id, fn);
    return id;
  },
  clearTimeout(id) { timers.delete(id); }
};
global.document = {
  createElement() { throw new Error('view must not use document.createElement'); }
};
function flushTimers() {
  const fns = [...timers.values()];
  timers.clear();
  for (const fn of fns) fn();
}
async function ticks() {
  for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve));
}

class FakeEl {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.classes = new Set();
    this.attrs = {};
    this.listeners = {};
    this.textContent = '';
    this.open = false;
    this.checked = false;
    this.draggable = false;
    this.type = '';
  }
  addClass(...names) {
    for (const name of names.join(' ').split(/\s+/)) if (name) this.classes.add(name);
  }
  removeClass(...names) {
    for (const name of names.join(' ').split(/\s+/)) this.classes.delete(name);
  }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  empty() { this.children = []; }
  setText(text) { this.textContent = String(text); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  createDiv(opts) { return this.createEl('div', opts); }
  createSpan(opts) { return this.createEl('span', opts); }
  createEl(tag, opts = {}) {
    const child = new FakeEl(tag);
    if (opts.cls) child.addClass(opts.cls);
    if (opts.text != null) child.textContent = String(opts.text);
    if (opts.type) child.type = opts.type;
    if (opts.attr) for (const [key, value] of Object.entries(opts.attr)) child.setAttribute(key, value);
    this.children.push(child);
    return child;
  }
}
function walk(el, visit) {
  visit(el);
  for (const child of el.children || []) walk(child, visit);
}
function findAll(root, cls) {
  const found = [];
  walk(root, el => { if (el.classes && el.classes.has(cls)) found.push(el); });
  return found;
}
function textOf(el) {
  return [el.textContent || '', ...(el.children || []).map(textOf)].join(' ');
}
function clickButton(root, label) {
  let button;
  walk(root, el => { if (el.tag === 'button' && el.textContent === label) button = el; });
  assert.ok(button, `Button ${label} not found`);
  button.listeners.click[0]();
}
function saveButton() {
  return mock.settings.flatMap(setting => setting.buttons ?? []).find(button => button.label === 'Save');
}
function orderMap() {
  return {do: [], schedule: [], delegate: [], eliminate: [], inbox: []};
}

function bareTask(fields) {
  return Object.assign({
    id: 'task', anchor: null, path: 'Notes/Tasks.md', line: 1,
    raw: '- [ ] Task', text: 'Task', done: false, indent: 0, parentId: null
  }, fields);
}
function boot(source, tasks = []) {
  const loads = {n: 0};
  const edits = [];
  const creates = [];
  const assertions = [];
  const writes = [];
  const io = {editResult: undefined};
  const handlers = {};
  let loadGate = null;
  const config = {
    version: 1, id: 'em-matrix-1', source, inboxFile: '', subtasks: 'nested', language: 'en',
    assignments: {}, order: orderMap()
  };
  const vault = {
    getAbstractFileByPath(path) {
      return path.endsWith('.md') ? new mock.TFile(path) : new mock.TFolder(path);
    },
    on(name, cb) {
      (handlers[name] ||= []).push(cb);
      return {name};
    },
    emit(name, ...args) {
      for (const cb of handlers[name] || []) cb(...args);
    }
  };
  const store = {
    pathInSource: MatrixStore.prototype.pathInSource,
    async findMatrix() { return new mock.TFile('Matrices/Board.md'); },
    loadMatrix() {
      if (loadGate) return loadGate;
      return Promise.resolve(structuredClone(config));
    },
    matrixFromContent(content) { return JSON.parse(content); },
    async loadTasks() { loads.n++; return tasks; },
    async assertTask(task) {
      assertions.push(task.id);
      if (io.assertError) throw io.assertError;
    },
    assertTaskInContent(task) {
      assertions.push(task.id);
      if (io.assertInContentError) throw io.assertInContentError;
    },
    async editTask(task, change, guard) {
      io.beforeSourceWrite?.();
      guard?.(JSON.stringify(config), task.path);
      if (io.editError) throw io.editError;
      edits.push({id: task.id, anchor: task.anchor, change});
      return io.editResult !== undefined ? io.editResult : 'id';
    },
    async updateMatrix(_file, matrixId, change, guard) {
      io.beforeMatrixWrite?.();
      guard?.(JSON.stringify(config));
      const next = change(structuredClone(config));
      writes.push({matrixId, ...structuredClone(next)});
      Object.assign(config, next);
    },
    async createTask(current, text, filePath, guard) {
      const path = filePath ?? current.source.path;
      io.beforeSourceWrite?.();
      guard?.(JSON.stringify(config), path);
      if (io.createError) throw io.createError;
      creates.push({text, path});
      return 'em-created01';
    },
    validateSource: MatrixStore.prototype.validateSource,
    app: {vault}
  };
  const root = new FakeEl('div');
  const view = new MatrixView(
    {app: {vault}, store, async openTask() {}},
    root, config.id, 'Matrices/Board.md'
  );
  return {
    view, root, vault, loads, config, edits, creates, assertions, writes, io,
    holdLoad() { let release; loadGate = new Promise(resolve => { release = () => resolve(structuredClone(config)); }); return release; }
  };
}

const fileSource = {kind: 'file', path: 'Notes/Tasks.md', recursive: false};
const renders = [];
const originalRender = mock.MarkdownRenderer.render;
mock.MarkdownRenderer.render = async function(...args) {
  renders.push(args);
  return originalRender.apply(this, args);
};

(async () => {
  // 1. Two actions queue in order. A vault refresh during the first does not run until both finish.
  const queued = boot(fileSource);
  queued.view.onload();
  await ticks();
  assert.equal(findAll(queued.root, 'em-error').length, 0, textOf(queued.root));
  assert.equal(queued.loads.n, 1);
  const order = [];
  let releaseFirst;
  const gate = new Promise(resolve => { releaseFirst = resolve; });
  const first = queued.view.action(async () => {
    order.push('a');
    await gate;
    order.push('a-done');
  });
  const second = queued.view.action(async () => { order.push('b'); });
  await ticks();
  assert.deepEqual(order, ['a']);
  queued.vault.emit('modify', {path: fileSource.path});
  flushTimers();
  await ticks();
  assert.equal(queued.loads.n, 1);
  assert.deepEqual(order, ['a']);
  releaseFirst();
  await first;
  await second;
  assert.deepEqual(order, ['a', 'a-done', 'b']);
  flushTimers();
  await ticks();
  assert.equal(queued.loads.n, 2);
  queued.view.onunload();

  // A failed queued operation reaches its caller, and the next queued operation still runs.
  const broken = boot(fileSource);
  broken.view.onload();
  await ticks();
  assert.equal(broken.loads.n, 1);
  const ran = [];
  const failed = broken.view.action(async () => { throw new Error('queue-broke'); });
  const next = broken.view.action(async () => { ran.push('second'); });
  await assert.rejects(failed, /queue-broke/);
  await next;
  assert.deepEqual(ran, ['second']);
  flushTimers();
  await ticks();
  assert.equal(broken.loads.n, 2);
  broken.view.onunload();

  // 2. Vault events refresh only for the matrix note, the source, or a config that is not loaded yet.
  const events = boot(fileSource);
  const releaseLoad = events.holdLoad();
  events.view.onload();
  await ticks();
  assert.equal(events.loads.n, 0);
  events.vault.emit('modify', {path: 'Diary/Today.md'});
  assert.ok(timers.size >= 1);
  releaseLoad();
  await ticks();
  assert.equal(events.loads.n, 1);
  flushTimers();
  await ticks();
  assert.equal(events.loads.n, 2);

  const idle = boot(fileSource);
  idle.view.onload();
  await ticks();
  assert.equal(idle.loads.n, 1);
  idle.vault.emit('modify', {path: 'Diary/Today.md'});
  idle.vault.emit('create', {path: 'Diary/New.md'});
  idle.vault.emit('delete', {path: 'Diary/Old.md'});
  idle.vault.emit('rename', {path: 'Diary/Tomorrow.md'}, 'Diary/Today.md');
  flushTimers();
  await ticks();
  assert.equal(idle.loads.n, 1);
  idle.vault.emit('modify', {path: 'Notes/Tasks.md'});
  flushTimers();
  await ticks();
  assert.equal(idle.loads.n, 2);
  idle.vault.emit('modify', {path: 'Matrices/Board.md'});
  flushTimers();
  await ticks();
  assert.equal(idle.loads.n, 3);
  idle.vault.emit('rename', {path: 'Archive/Tasks.md'}, 'Notes/Tasks.md');
  flushTimers();
  await ticks();
  assert.equal(idle.loads.n, 4);
  idle.view.onunload();

  const folder = boot({kind: 'folder', path: 'Notes', recursive: true});
  folder.view.onload();
  await ticks();
  assert.equal(folder.loads.n, 1);
  folder.vault.emit('modify', {path: 'Other/A.md'});
  folder.vault.emit('modify', {path: 'NotesExtra/A.md'});
  flushTimers();
  await ticks();
  assert.equal(folder.loads.n, 1);
  folder.vault.emit('modify', {path: 'Notes/Sub/A.md'});
  flushTimers();
  await ticks();
  assert.equal(folder.loads.n, 2);
  folder.vault.emit('create', {path: 'Notes'});
  flushTimers();
  await ticks();
  assert.equal(folder.loads.n, 3);
  folder.vault.emit('delete', {path: 'Notes'});
  flushTimers();
  await ticks();
  assert.equal(folder.loads.n, 4);
  folder.vault.emit('rename', {path: 'Archive'}, 'Notes');
  flushTimers();
  await ticks();
  assert.equal(folder.loads.n, 5);
  folder.vault.emit('create', {path: 'Notes/'});
  flushTimers();
  await ticks();
  assert.equal(folder.loads.n, 6);
  const shallow = boot({kind: 'folder', path: 'Notes', recursive: false});
  shallow.view.onload();
  await ticks();
  shallow.vault.emit('modify', {path: 'Notes/Sub/A.md'});
  flushTimers();
  await ticks();
  assert.equal(shallow.loads.n, 1);
  shallow.vault.emit('modify', {path: 'Notes/A.md'});
  flushTimers();
  await ticks();
  assert.equal(shallow.loads.n, 2);
  shallow.vault.emit('delete', {path: 'Notes'});
  flushTimers();
  await ticks();
  assert.equal(shallow.loads.n, 3);

  // 3. A completed action after onunload must not refresh.
  const stopped = boot(fileSource);
  stopped.view.onload();
  await ticks();
  const baseline = stopped.loads.n;
  let releaseStopped;
  const stoppedGate = new Promise(resolve => { releaseStopped = resolve; });
  const pending = stopped.view.action(async () => { await stoppedGate; });
  await ticks();
  stopped.view.onunload();
  releaseStopped();
  await pending;
  flushTimers();
  await ticks();
  assert.equal(stopped.loads.n, baseline);
  assert.equal(timers.size, 0);

  // Completed cards stay unbuilt until the details element opens. Markdown children use a render component.
  renders.length = 0;
  const doneTask = {
    id: 'done-1', anchor: null, path: 'Notes/Tasks.md', line: 3,
    raw: '- [x] Done thing', text: 'Done thing', done: true, indent: 0, parentId: null
  };
  const completed = boot(fileSource, [doneTask]);
  completed.view.onload();
  await ticks();
  assert.equal(findAll(completed.root, 'em-card').length, 0);
  assert.equal(findAll(completed.root, 'em-completed-list').length, 0);
  assert.equal(renders.length, 0);
  assert.match(textOf(completed.root), /Completed \(1\)/);
  const details = findAll(completed.root, 'em-completed')[0];
  details.open = true;
  for (const fn of details.listeners.toggle) fn();
  assert.equal(completed.view.completedOpen, true);
  assert.equal(findAll(completed.root, 'em-card').length, 1);
  assert.equal(renders.length, 1);
  assert.notEqual(renders[0][4], completed.view);
  const host = renders[0][4];
  const checkbox = [];
  walk(completed.root, el => { if (el.tag === 'input') checkbox.push(el); });
  assert.equal(checkbox.length, 1);
  assert.equal(checkbox[0].type, 'checkbox');
  assert.equal(checkbox[0].checked, true);
  assert.equal(checkbox[0].attrs['aria-label'] != null, true);
  completed.vault.emit('modify', {path: fileSource.path});
  flushTimers();
  await ticks();
  assert.ok(host.unloadCount >= 1);

  const withChildren = new ConfirmDeleteModal({vault: {}}, 'Parent task', async () => {}, 'en', 2);
  withChildren.onOpen();
  assert.equal(withChildren.contentEl.getAttribute('data-child-count'), '2');
  assert.match(withChildren.contentEl.nodes.find(node => node.tag === 'p').textContent, /Parent task \[2\]/);
  const solo = new ConfirmDeleteModal({vault: {}}, 'Solo', async () => {}, 'en', 0);
  solo.onOpen();
  assert.equal(solo.contentEl.getAttribute('data-child-count'), null);
  assert.doesNotMatch(solo.contentEl.nodes.find(node => node.tag === 'p').textContent, /\[0\]/);

  // Anchored moves key the matrix by Task.id and do not rewrite the line.
  const foreignA = bareTask({id: 'Notes/A.md#^abcd', anchor: 'abcd', path: 'Notes/A.md'});
  const foreignB = bareTask({id: 'Notes/B.md#^abcd', anchor: 'abcd', path: 'Notes/B.md'});
  const plain = bareTask({id: 'scratch-line', anchor: null});
  const em = bareTask({id: 'em-sameanchor', anchor: 'em-sameanchor'});
  const duplicateParents = boot({kind: 'folder', path: 'Notes', recursive: true}, [em,
    {...em, parentId: em.id}, bareTask({id: 'child', parentId: em.id})]);
  duplicateParents.view.onload();
  await ticks();
  assert.equal(findAll(duplicateParents.root, 'em-warning').length, 1);
  assert.equal(findAll(duplicateParents.root, 'em-card').length, 3);
  assert.equal(findAll(duplicateParents.root, 'em-error').length, 0);
  await assert.rejects(duplicateParents.view.move(em, 'do'), {message: t('duplicateId', 'en')});
  duplicateParents.view.onunload();

  const ids = boot({kind: 'folder', path: 'Notes', recursive: true}, [foreignA, foreignB, plain, em]);
  ids.config.assignments[foreignB.id] = 'do';
  ids.config.order.do = ['Notes/B.md#^abcd'];
  ids.view.onload();
  await ticks();
  assert.equal(findAll(ids.root, 'em-warning').length, 0);
  await ids.view.move(foreignA, 'do', foreignB);
  assert.equal(ids.edits.length, 0);
  assert.deepEqual(ids.assertions, [foreignB.id, foreignA.id]);
  assert.equal(ids.writes.length, 1);
  assert.equal(ids.writes[0].assignments['Notes/A.md#^abcd'], 'do');
  assert.equal(ids.writes[0].assignments.abcd, undefined);
  assert.deepEqual(ids.writes[0].order.do, ['Notes/A.md#^abcd', 'Notes/B.md#^abcd']);
  await ids.view.move(foreignB, 'schedule');
  assert.equal(ids.edits.length, 0);
  assert.equal(ids.writes[1].assignments['Notes/B.md#^abcd'], 'schedule');
  assert.equal(ids.writes[1].assignments.abcd, undefined);

  ids.io.editResult = 'em-created01';
  await ids.view.move(plain, 'eliminate');
  assert.equal(ids.edits.length, 1);
  assert.equal(ids.edits[0].anchor, null);
  assert.deepEqual(ids.edits[0].change, {});
  assert.equal(ids.writes[2].assignments['em-created01'], 'eliminate');
  assert.equal(ids.writes[2].assignments['scratch-line'], undefined);

  ids.io.editResult = 'abcd';
  ids.config.assignments = {'Notes/A.md#^abcd': 'do', abcd: 'do', keep: 'schedule'};
  ids.config.order.do = ['Notes/A.md#^abcd', 'abcd'];
  ids.config.order.schedule = ['keep'];
  ids.config.order.delegate = [];
  ids.config.order.eliminate = [];
  ids.config.order.inbox = [];
  await ids.view.refresh();
  await ids.view.changeTask(foreignA, {remove: true});
  assert.equal(ids.edits[ids.edits.length - 1].change.remove, true);
  const removed = ids.writes[ids.writes.length - 1];
  assert.equal(removed.assignments['Notes/A.md#^abcd'], undefined);
  assert.equal(removed.assignments.abcd, 'do');
  assert.equal(removed.assignments.keep, 'schedule');
  assert.deepEqual(removed.order.do, ['abcd']);
  assert.deepEqual(removed.order.schedule, ['keep']);

  ids.io.editResult = 'em-sameanchor';
  ids.config.assignments = {'em-sameanchor': 'delegate', other: 'do'};
  ids.config.order.do = ['other'];
  ids.config.order.schedule = [];
  ids.config.order.delegate = ['em-sameanchor'];
  ids.config.order.eliminate = [];
  ids.config.order.inbox = [];
  await ids.view.refresh();
  const writesBeforeDone = ids.writes.length;
  await ids.view.changeTask(em, {done: true});
  assert.equal(ids.edits[ids.edits.length - 1].change.done, true);
  assert.equal(ids.writes.length, writesBeforeDone);
  await ids.view.changeTask(em, {remove: true});
  const emRemoved = ids.writes[ids.writes.length - 1];
  assert.equal(emRemoved.assignments.other, 'do');
  assert.equal(emRemoved.assignments['em-sameanchor'], undefined);
  assert.deepEqual(emRemoved.order.do, ['other']);
  assert.deepEqual(emRemoved.order.delegate, []);
  ids.view.onunload();

  // Drop C on B while all three Inbox positions are still implicit.
  const inboxTasks = ['A', 'B', 'C'].map((text, line) => bareTask({id: `u:${text}`, text, line}));
  const reordered = boot(fileSource, inboxTasks);
  reordered.io.editResult = 'em-reordered-c';
  reordered.view.onload();
  await ticks();
  const [quadrant] = findAll(reordered.root, 'em-do');
  class PopoutNode {}
  const within = new PopoutNode();
  quadrant.ownerDocument = {defaultView: {Node: PopoutNode}};
  quadrant.contains = node => node === within;
  quadrant.listeners.dragover[0]({preventDefault() {}});
  quadrant.listeners.dragleave[0]({relatedTarget: within});
  assert.ok(quadrant.classes.has('em-drag-over'));
  quadrant.listeners.dragleave[0]({relatedTarget: new PopoutNode()});
  assert.ok(!quadrant.classes.has('em-drag-over'));

  const [aCard, bCard, cCard] = findAll(reordered.root, 'em-card');
  assert.ok(aCard && bCard && cCard);
  const transfer = {id: '', setData(_type, id) { this.id = id; }, getData() { return this.id; }};
  cCard.listeners.dragstart[0]({dataTransfer: transfer});
  bCard.listeners.drop[0]({dataTransfer: transfer, preventDefault() {}, stopPropagation() {}});
  await reordered.view.actionTail;
  assert.deepEqual(reordered.writes[0].order.inbox, ['u:A', 'em-reordered-c', 'u:B']);
  assert.deepEqual(reordered.edits.map(edit => edit.id), ['u:C']);
  assert.deepEqual(reordered.writes[0].assignments, {});

  // Editing an unanchored neighbor assigns an anchor and keeps its saved slot.
  reordered.io.editResult = 'em-anchored-a';
  await reordered.view.changeTask(inboxTasks[0], {text: 'A edited'});
  assert.deepEqual(reordered.writes[1].order.inbox, ['em-anchored-a', 'em-reordered-c', 'u:B']);
  await reordered.view.changeTask(inboxTasks[1], {remove: true});
  assert.deepEqual(reordered.writes[2].order.inbox, ['em-anchored-a', 'em-reordered-c']);
  reordered.view.onunload();

  const stale = boot(fileSource, [em]);
  stale.view.onload();
  await ticks();
  // This card waits for a previous action, then reads the source change from disk.
  let releaseEdit;
  const editGate = new Promise(resolve => { releaseEdit = resolve; });
  const blocking = stale.view.action(() => editGate);
  const edit = stale.view.changeTask(em, {text: 'Local draft'});
  stale.config.source = {...fileSource, path: 'Notes/Other.md'};
  releaseEdit();
  await blocking;
  await assert.rejects(edit, {message: t('actionSourceChanged', 'en')});
  assert.deepEqual(stale.edits, []);
  stale.view.onunload();

  const movedRemotely = boot(fileSource, [em]);
  movedRemotely.view.onload();
  await ticks();
  movedRemotely.config.assignments[em.id] = 'delegate';
  await assert.rejects(movedRemotely.view.move(em, 'do'), {message: t('actionAssignmentChanged', 'en')});
  await assert.rejects(movedRemotely.view.changeTask(em, {remove: true}), {message: t('actionAssignmentChanged', 'en')});
  assert.equal(movedRemotely.writes.length, 0);
  assert.equal(movedRemotely.edits.length, 0);
  await movedRemotely.view.changeTask(em, {done: true});
  assert.equal(movedRemotely.edits.length, 1);
  movedRemotely.view.onunload();

  const racedMove = boot(fileSource, [em]);
  racedMove.view.onload();
  await ticks();
  racedMove.io.beforeMatrixWrite = () => { racedMove.config.assignments[em.id] = 'delegate'; };
  await assert.rejects(racedMove.view.move(em, 'do'), /quadrant/);
  assert.equal(racedMove.writes.length, 0);
  assert.equal(racedMove.config.assignments[em.id], 'delegate');
  racedMove.io.beforeMatrixWrite = () => { racedMove.config.assignments.unrelated = 'schedule'; };
  await racedMove.view.refresh();
  await racedMove.view.move(em, 'do');
  assert.equal(racedMove.config.assignments.unrelated, 'schedule');
  assert.equal(racedMove.config.assignments[em.id], 'do');
  racedMove.io.assertError = new Error('remote task edit');
  await racedMove.view.refresh();
  await assert.rejects(racedMove.view.move(em, 'schedule'), /remote task edit/);
  assert.equal(racedMove.writes.length, 1);
  racedMove.view.onunload();

  const sharedPath = 'Matrices/Board.md';
  const sharedTask = {...em, path: sharedPath};
  const sharedNote = boot({...fileSource, path: sharedPath}, [sharedTask]);
  sharedNote.view.onload();
  await ticks();
  sharedNote.io.assertInContentError = new Error('task changed between read and process');
  await assert.rejects(sharedNote.view.move(sharedTask, 'do'), /task changed between read and process/);
  assert.equal(sharedNote.writes.length, 0);
  sharedNote.io.beforeSourceWrite = () => { sharedNote.config.source = fileSource; };
  await assert.rejects(sharedNote.view.changeTask(sharedTask, {text: 'New draft'}),
    {message: t('actionSourceChanged', 'en')});
  assert.equal(sharedNote.edits.length, 0);
  sharedNote.view.onunload();

  const staleAdd = boot(fileSource);
  staleAdd.view.onload();
  await ticks();
  clickButton(staleAdd.root, t('addTask', 'en'));
  const draft = mock.settings.find(setting => setting.name === t('taskText', 'en')).text;
  draft.onChanged('Keep this draft');
  const modal = mock.lastModal;
  staleAdd.config.source = {...fileSource, path: 'Notes/New.md'};
  await staleAdd.view.refresh();
  const save = saveButton();
  await save.click();
  assert.equal(staleAdd.creates.length, 0);
  assert.equal(modal.contentEl.nodes.find(node => node.attrs.role === 'alert').textContent,
    t('actionSourceChanged', 'en'));
  staleAdd.config.source = fileSource;
  await save.click();
  assert.deepEqual(staleAdd.creates, [{text: 'Keep this draft', path: fileSource.path}]);
  assert.deepEqual(modal.contentEl.nodes, []);
  staleAdd.view.onunload();

  const partialAdd = boot(fileSource);
  partialAdd.view.onload();
  await ticks();
  clickButton(partialAdd.root, t('addTask', 'en'));
  mock.settings.find(setting => setting.name === t('taskText', 'en')).text.onChanged('Save once');
  mock.settings.find(setting => setting.name === t('taskZone', 'en')).dropdown.change('do');
  const partialModal = mock.lastModal;
  const partialSave = saveButton();
  partialAdd.io.beforeMatrixWrite = () => { throw new Error('sync conflict'); };
  const logError = console.error;
  console.error = () => {};
  try {
    await partialSave.click();
    await partialSave.click();
  } finally {
    console.error = logError;
  }
  assert.deepEqual(partialAdd.creates, [{text: 'Save once', path: fileSource.path}]);
  assert.deepEqual(partialModal.contentEl.nodes, []);
  assert.equal(mock.notices.at(-1), t('taskAddedQuadrantFailed', 'en', {error: 'sync conflict'}));
  partialAdd.view.onunload();

  const settings = boot({kind: 'folder', path: 'Notes', recursive: true});
  settings.view.onload();
  await ticks();
  clickButton(settings.root, '⚙ ' + t('settings', 'en'));
  mock.settings.find(setting => setting.name === t('sourcePath', 'en')).text.onChanged('Projects');
  settings.io.beforeMatrixWrite = () => {
    settings.config.language = 'ru';
    settings.config.assignments.unrelated = 'delegate';
    settings.config.source.recursive = false;
    settings.config.source.extra = {synced: true};
    settings.config.extra = ['untouched'];
  };
  await saveButton().click();
  assert.equal(settings.config.source.path, 'Projects');
  assert.equal(settings.config.source.recursive, false);
  assert.equal(settings.config.language, 'ru');
  assert.equal(settings.config.assignments.unrelated, 'delegate');
  assert.deepEqual(settings.config.source.extra, {synced: true});
  assert.deepEqual(settings.config.extra, ['untouched']);

  settings.config.language = 'en';
  await settings.view.refresh();
  clickButton(settings.root, '⚙ ' + t('settings', 'en'));
  const draftLanguage = mock.settings.find(setting => setting.name === t('language', 'en')).dropdown;
  draftLanguage.change('ru');
  const settingsModal = mock.lastModal;
  settings.io.beforeMatrixWrite = () => { settings.config.language = 'auto'; };
  await saveButton().click();
  assert.equal(settings.writes.length, 1);
  assert.equal(settings.config.language, 'auto');
  assert.equal(draftLanguage.value, 'ru');
  assert.equal(settingsModal.contentEl.nodes.find(node => node.attrs.role === 'alert').textContent,
    t('settingsConflict', 'en'));
  settings.view.onunload();

  console.log('PASS view: queue recovery, vault refresh, assignment ids, stale controls and settings merges');
})().catch(error => { console.error(error); process.exitCode = 1; });
