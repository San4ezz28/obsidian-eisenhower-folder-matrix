# Eisenhower Folder Matrix for Obsidian

A lightweight, offline-first Eisenhower matrix (2 × 2) for ordinary Markdown tasks, with an Inbox and a collapsible Completed section. Each matrix lives inside a movable Markdown note.

![Eisenhower Folder Matrix in Obsidian showing four quadrants, Inbox, and Completed](https://raw.githubusercontent.com/San4ezz28/obsidian-eisenhower-folder-matrix/main/docs/images/eisenhower-matrix.png)

The stable release is available on GitHub. [Download the latest release](https://github.com/San4ezz28/obsidian-eisenhower-folder-matrix/releases/latest)

**Languages:** English and Russian. The UI follows Obsidian's interface language by default; each matrix can override it in ⚙ Settings → Interface language. Untranslated Obsidian locales fall back to English. Translation strings are bundled, with no network calls.

## Features

- Four real quadrants, a separate Inbox for unclassified tasks, and a Completed section (collapsed by default).
- Source can be **one existing Markdown file** or **one folder**, optionally including subfolders. It never scans the whole vault unless you explicitly select it as the source.
- Standard `- [ ]` / `- [x]` tasks with **no mandatory tags, dates, or priorities**. Tasks inside Obsidian callouts and nested task lists are supported.
- Drag-and-drop on desktop and a `⋯ → Move` menu suitable for touchscreens.
- Editing, completion, reopening, deleting (with confirmation), opening source notes, and creating tasks directly from the matrix.
- Three modes per matrix: subtasks nested under parents / separate cards / hidden. Completed subtasks still appear in Completed.
- State (assignments, order, language, source) stored in the **matrix Markdown note** for sync through FIT/File gIT or other Markdown sync.
- A matrix can be moved to another folder without affecting its source setting. Multiple matrices can use different priorities for the same task.
- English/Russian interface; creates a collapsed `[!info]-` callout with usage help.

Task IDs and editing safeguards

- A `^em-…` id is recognized anywhere on the task line. Text typed after it keeps the same quadrant.
- A foreign block id such as `^call1` counts only when it is the last token. The plugin keeps it and does not add a second id. The same foreign id in two notes does not share a quadrant.
- A caret word in the middle of a task (`2 ^1000`) stays ordinary text. Completing the task can still append one `^em-…` id.
- Typing a new block id into a task is rejected. Two identical lines without an id are not edited by guess.
- Notes inside `_fit` or a dot-folder below the source are not tasks. If that folder is the source itself, its files are included.
- A matrix block that does not parse is reported and left unchanged. Extra JSON fields on the matrix are kept. Completed cards are drawn when that section is opened.

## Install a downloaded build

1. Back up your vault before updating an existing installation.
2. Download `main.js`, `manifest.json`, and `styles.css`. [Latest release](https://github.com/San4ezz28/obsidian-eisenhower-folder-matrix/releases/latest)
3. Put all three files in `<vault>/.obsidian/plugins/eisenhower-folder-matrix/`.
4. Restart Obsidian, then enable **Eisenhower Folder Matrix** in Settings → Community plugins.
5. Run `Create Eisenhower matrix` (or `Создать матрицу Эйзенхауэра`) from the command palette. Choose an existing task source and a destination for the new matrix note.
6. Switch the matrix note to **Reading view** to use the interactive board.

### Update an existing matrix note

Existing matrix notes keep their assignments and task order when updating the plugin.

To replace the old plain purple quote with a collapsed native callout—or to insert the hint into a matrix note that has none—open the matrix note and run the command `Add or update the matrix tip callout` (or `Добавить или обновить callout-подсказку матрицы`). It only updates that active note if it contains a recognized matrix code block.

Example of the new help callout:

```markdown
> [!info]- How to use the matrix
> Open this note in **Reading view** to interact with tasks. Use the ⚙ **Settings** button inside the matrix to change the source and display preferences.
```

## Data format and compatibility

A matrix note includes a fenced code block:

````markdown
# Eisenhower Matrix

> [!info]- How to use the matrix
> Open this note in **Reading view** to interact with tasks.

```eisenhower-matrix
{
  "version": 1,
  "id": "em-…",
  "source": { "kind": "folder", "path": "Plans", "recursive": true },
  "inboxFile": "",
  "subtasks": "nested",
  "language": "auto",
  "assignments": {},
  "order": { "do": [], "schedule": [], "delegate": [], "eliminate": [], "inbox": [] }
}
```
````

Older notes that lack `language` are interpreted as `auto` and remain valid.

When you first move, edit, or complete a task that has no block ID, the plugin appends `^em-...` to that line. An existing `^em-...` anywhere on the line is reused. A native ID at the end, including a short one like `^qa`, stays as written so links to the block keep working. The scanner supports callouts and nested checkboxes, skips fenced and indented code, and treats `\%%` as literal text.

The plugin hides task block IDs in Live Preview. An ID becomes visible when the cursor or selection touches it. Source mode shows the full Markdown. For a link already broken by an older build that appended `^em-...` after a short native ID, put the native ID last and keep the `^em-...` token on the same line. This restores the native link and preserves the matrix assignment.

When you drag a task ahead of another card, the matrix keeps the intervening order. It records unanchored neighbors by their current source position until they receive a stable ID.

**Important:** FIT syncs the matrix/task `.md` files if they are included in your sync scope; it does **not** necessarily install the plugin's compiled files on another device. Install the plugin separately on desktop/mobile or use a GitHub release and BRAT during beta testing. The plugin does not automatically merge conflicting concurrent edits made on different devices.

If either note involved in an action has unresolved Git conflict markers, resolve the conflict in that note before retrying the action. When a task changes while its dialog is open, the plugin asks you to refresh the matrix and reopen the task. Each note is saved independently. If a source write succeeds and the matrix write fails, the plugin reports what was saved.

## Working in Cursor

See [CURSOR_SETUP.md](CURSOR_SETUP.md) and [AGENTS.md](AGENTS.md) for project setup and development rules.

```bash
npm install
npm test
npm run build
```

`npm run build` generates the bundled `main.js` and performs a TypeScript type check against the installed Obsidian API. The release ZIP must contain `main.js`, `manifest.json`, and `styles.css`.

## Project structure

```text
src/
  main.ts     plugin registration and commands
  core.ts     parser, quadrants, JSON state, exact-line edits
  store.ts    Obsidian vault access and synchronization-safe writes
  view.ts     interactive matrix UI
  modals.ts   Obsidian-native dialogs and file picker
  i18n.ts     English/Russian interface strings
  types.ts    shared types and schema
scripts/build.cjs    build script
styles.css           styling with theme variables
manifest.json        plugin metadata
AGENTS.md            guidance for Cursor/AI agents
tests/               offline tests using a mock Obsidian vault
```

## Publishing

The plugin is distributed under the MIT license on GitHub. Manual checks of the `1.0.0` build covered Windows, Android, and iPhone in test vaults. [Publishing guide](PUBLISHING.md) · [Obsidian submission guide](https://docs.obsidian.md/plugins/releasing/submit-plugin)
