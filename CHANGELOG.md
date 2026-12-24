# Changelog

## 1.0.3 — Reading view review fix

- Create the hidden block ID span through its parent element's Obsidian DOM helper. This keeps IDs hidden in Reading view and preserves the text around them.

## 1.0.2 — Community directory review fixes

- Preserve the delete confirmation button's warning style on Obsidian 1.8.7 and later.
- Create the hidden task ID spans in Reading view with Obsidian's DOM helper, within the note's own document.
- Keep card paragraphs compact with a scoped CSS selector.

## 1.0.1 — preparation for the Obsidian Community directory

- Check drag targets against the quadrant's own window so the highlight stays visible when moving over cards in a pop-out window.
- Use the native destructive button style when available and keep the warning style in older versions of Obsidian.
- Declare the CodeMirror build dependencies and remove redundant TypeScript assertions.

## 1.0.0 — stable release

- Promotes the tested 0.3.0 build to the stable release. Existing matrix notes keep their format, assignments, and task order.
- Checked task moves, hidden task IDs, and working block links in Obsidian on Windows and mobile. Verified that a matrix assignment synced from an iPhone to GitHub through FIT.
- Reproduced FIT conflicts on two Windows test vaults and between Windows and Android. Completing a task from the matrix preserved its fresh edit and the copy saved by FIT in `_fit`.

## 0.3.0 — test release

- Reject writes to notes with unresolved Git conflict markers. Resolve task edits against the current Markdown and reject stale or ambiguous task lines.
- Preserve unrelated changes and unknown fields when saving matrix settings. Update path-based task assignments and order on in-app renames.
- Hide task block IDs in Live Preview, including native IDs such as `^qa` and `^keep1`. Preserve native block links when editing or assigning tasks.
- Skip indented code examples while retaining nested checklist items. Keep scanning tasks after an escaped `\%%` marker.
- Preserve the visible order when dropping before a card with no saved position. Only the moved task receives an ID during the move.

## 0.2.0 — safer anchors and writes

- A `^em-…` id is recognized anywhere on the task line. A foreign block id counts only as the last token and is preserved. The same foreign id in two files does not share a quadrant (`path#^id`).
- A mid-line caret word is not an anchor. Completing such a task keeps the word and may append one `^em-…` id. A new block id typed into the task text is rejected.
- Unknown JSON fields on the matrix and on `source` survive a write. The matrix block uses the note's line endings.
- A matrix block that does not parse is reported as damaged and is not overwritten.
- Renaming a source updates every matrix it can; one failure does not skip the rest.
- A new task is not written when it would be invisible, when the target is under `_fit` or a dot-folder below the source, or when the text already contains a block id. The source folder itself is still scanned if the user selected it.
- Two identical lines without an id are not edited by guess.
- Matrix actions queue instead of being dropped. Vault events refresh only the matrix note and its source. Completed cards render when the section is opened.
- `obsidian` is pinned to 1.14.4. `npm test` includes `tests/view.test.cjs`.

## 0.1.4 — bilingual UI and native help callout

- Bundled **English and Russian** translations for the UI, settings, commands, task menus, notices and error messages.
- Language setting per matrix: **Auto (Obsidian language) / Русский / English**. Auto uses Obsidian's `getLanguage()` (Obsidian >=1.8.7). Older matrix notes default to Auto.
- New matrices contain a native **collapsed `[!info]-` help callout** above the matrix code fence.
- New explicit command adds/replaces the help callout in existing matrix notes without changing their JSON configuration, tasks, source settings or priorities.
- Added regression checks for locale completeness, placeholder parity, old JSON compatibility and help migration.
- Added English README and a Cursor development guide (`AGENTS.md`, `CURSOR_SETUP.md`).
- No deliberate changes to task parsing, Markdown source editing or data storage semantics.
- Public GitHub repository, MIT license, and author `San4ezz28`. Release tag `0.1.4` attaches `main.js`, `manifest.json`, and `styles.css`.

# История изменений

## 0.1.3
- Убран текст подсказки из новых матриц.
- Добавлена инструкция публикации.

# История версий

## 0.1.2
- Распознавание checkbox-задач внутри Obsidian callout (`>`), в том числе вложенных.
- Игнорирование пустых шаблонных чекбоксов.
- Отображение Markdown-разметки в карточках, короткий источник и подпись категории.
- Компактное меню действий вместо четырёх контролов.
- Более подробная диагностика ошибок при переносе между квадрантами.
- Регрессионные тесты на callout, Dataview-код, выполнение и две матрицы.

## 0.1.1
- Выбор существующих папок и файлов через поиск Obsidian.
- Условные настройки подпапок и файла новых задач.
- Запрет автоматического создания «Входящие.md».
