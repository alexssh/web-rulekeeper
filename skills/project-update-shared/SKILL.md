---
name: project-update-shared
description: 'Update the shared rules of a project in .claude/shared to the current template of the web-rulekeeper Claude plugin. Keeps the changes of the user, and asks where both sides changed a file. Use it when the user asks to update, sync or refresh the shared rules or the template of .claude, or to get the new rules of the Claude plugin. Not for a project without .claude/shared: use web-rulekeeper:project-setup.'
---

# Update the shared rules

The project got the shared rules from the template of this Claude plugin. This skill brings the later changes of the author of the Claude plugin, and keeps the changes of the user. Where both changed a file, the user decides.

- Talk in the language of the user.
- Change nothing before the user agrees to the plan.
- Change only the files of `.claude/shared`, the record, the lines of the shared rules in the main document, each link to a shared file that goes away, and `.claude/rules/exceptions.md` after a yes. [A file that moved into the project](#a-file-that-moved-into-the-project) also changes the files that its steps name, after a yes.
- Never touch a file of `.claude/shared` that the template never had: it belongs to the project.
- Never change `.claude/workflow.md` or a file of `.claude/rules` in another case: they belong to the project after the first copy.

## The files

| What                            | Where                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------ |
| The template                    | `${CLAUDE_PLUGIN_ROOT}/templates/claude/shared`                                |
| Its lines in the main document  | `${CLAUDE_PLUGIN_ROOT}/templates/claude/CLAUDE.md`, the section `Shared rules` |
| The reasons of the author       | `${CLAUDE_PLUGIN_ROOT}/CHANGELOG.md`                                           |
| The shared rules of the project | `.claude/shared`                                                               |
| The record                      | `.claude/shared/template.json`                                                 |

The record has the version of the template, the hash of each template file that the project is based on, and the files that the project doesn't want, with the reason. Only the script `template.mjs` writes it. Without Node, say that the update can't run, and stop.

## 1. Look at the project

1. Run `git status`. When `.claude/shared` or the main document has changes without a commit, ask the user to commit them first: the update compares with them. When the user refuses, stop.
2. Compare the project with the template. The command changes nothing:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/template.mjs" status
```

3. Stop in these cases:
   - `Up to date`: tell the user.
   - `Update the Claude plugin first`: the project has newer rules than this Claude plugin. An update from here brings the old ones back. Tell the user to update the Claude plugin.
   - The project has no `.claude/shared`: switch to `web-rulekeeper:project-setup`.

   When only the version differs, show the plan with the one step `record`.
4. Do for each file what its line says:

| Action   | Case                                        | What to do                                                                                                                                                           |
| -------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `none`   | `equal`, `you changed it`, `own`, `skipped` | Nothing. Never propose a `skipped` file again                                                                                                                        |
| `take`   | `author changed it`                         | Take the template file                                                                                                                                               |
| `add`    | `added`                                     | Add it, with its line in the main document                                                                                                                           |
| `delete` | `removed`                                   | Delete it, with its line in the main document. When the changelog names more ways for its rules, ask: keep it as a file of the project, move the rules, or delete it |
| `merge`  | `both changed it`                           | [Merge it](#2-merge-a-file-that-both-changed)                                                                                                                        |
| `merge`  | `differs`                                   | The project has no record. Merge it [without the old text](#without-the-old-text)                                                                                    |
| `ask`    | `name taken`                                | The project has its own file with this name. Keep it and skip the one of the template, or take the template file                                                     |
| `ask`    | `removed, you changed it`                   | Keep it as a file of the project, or delete it                                                                                                                       |
| `ask`    | `you deleted it`                            | Add it again, or skip it                                                                                                                                             |
| `ask`    | `missing`                                   | The project has no record. Add the file, or skip it                                                                                                                  |
| `record` | `same`, `gone`                              | Nothing. The record gets it in step 4.5                                                                                                                              |

5. Read the sections of the changelog of the Claude plugin after the version of the record. Use the reasons of the author in the questions.
6. For each file that goes away, search `.claude`, `docs` and the main document for its links and imports. Put each one into the plan, with its new text.

### A file that moved into the project

The changelog can say that a removed shared file is now a file of the project, for example `.claude/workflow.md` or `.claude/rules/code-style.md`. The project loses its rules when you only delete the old file. Put the move into the plan, and do it before the deletion:

1. Create the new file from the text that the project has now, with its own changes. Take the form from the template of the Claude plugin only when the template has a text for this file. It has none for `code-style.md`, and only a `TODO:` for `workflow.md`: use the sections of the old files then, and leave no `TODO:`. This is also true when an older section of the changelog says to copy the file from the template. When the project already has the new file, only compare them.
2. Put each exception from the old file into the new one, in the place of its rule. Remove it from `exceptions.md`.
3. Move the sections of the main document that the changelog names, for example `CI`. Keep the commands there.
4. Change each link to the old file, and the links inside the moved one. For a rule file, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/template.mjs" index`.
5. Show the user where each rule went.

## 2. Merge a file that both changed

Run the command in the folder of the project. It doesn't change the project:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/template.mjs" merge <file>
```

It finds the old text of the template in git, joins the changes of both sides in a new temporary folder, and prints the line `Result:` with the file and the number of conflicts. Use only this file. Without the line, there is no result: fix the error and run the command again. When it finds no old text, go on [without the old text](#without-the-old-text).

### With the old text

- `Conflicts: 0` means that the result has the changes of both sides, at different places.
- For each conflict, show the user the three texts: the old one, the one of the user, the one of the author. Give the reason of the author from the changelog, and propose an answer. The user selects: keep the text of the project, take the text of the template, or join both.
- Show also each change of the author that merged without a conflict. The user can refuse one.

### Without the old text

Compare the file of the project with the template: `git diff --no-index .claude/shared/<file> "<the template file>"`.
Nothing shows which side changed a line. Show each difference, section by section, and ask: keep the text of the project, take the text of the template, or join both. Propose an answer by the changelog of the Claude plugin.

When the user keeps the own text of a rule, look at what the difference is. For one case where the rule stays, propose the template text and an exception in `.claude/rules/exceptions.md`: the next update then has fewer conflicts. Don't do this without a yes. When the rule is wrong for the whole project, keep the text of the project in the shared file.

In each question of this update, also for the action `ask`, say what follows from each answer: how the work of Claude in the project changes, what the user loses, and what the next updates do. For example, a text of the project can conflict again, and a skipped file never comes up again.

## 3. Show the plan

Ask all questions in one message, with your proposed answer for each. Then show the plan and wait until the user agrees:

```md
**Plan: update of the shared rules of <project>, <old version> → <new version>**

- Take from the template: <files, with what changed and why>
- Merge: <files, with the answer for each conflict and its consequence>
- Add: <files, with the line in the main document>
- Move into the project: <old file → new file, with the exceptions that go into it, or "none">
- Delete: <files, with the line in the main document>
- Links: <each place with a link to a file that goes away, with its new text, or "none">
- Keep as a file of the project: <files, or "none">
- Skip: <files with the reason, or "none">
- Doesn't change: <files>
- Git: <the branch and the commit, by the workflow of the project>
```

## 4. Do the update

1. Prepare the branch by the workflow of the project, for example `.claude/workflow.md`. Without a workflow, work in the active branch.
2. Write each file of the plan. Delete a file only when the plan names it. Take a file of the template with the command below. It refuses a file that the user changed: add `--overwrite` only when the user selected the text of the template.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/template.mjs" take <file> <file>
```

3. Change the list of the shared rules in the main document: add the line of each new file and remove the line of each deleted one. Take the text of a new line from the template of the main document. When the changelog says that the author changed these lines, propose the new form of the whole list, and keep the lines of the project. When the main document is `CLAUDE.md` in the root, add `.claude/` to the path.
4. Change the links of the plan, also in `.claude/workflow.md` and `.claude/rules`. Change only the link and the words that need it.
5. Write the record, after all files have their new text. Add only what applies:
   - `--skip "<file>=<reason>"` for each file that the user doesn't want;
   - `--unskip <file>` for a file that comes back;
   - `--keep <file>` for each file that you merged, or whose text of the project stays by the answer of the user.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/template.mjs" record
```

The command stops and names each file with an open change or with the marks of a conflict. Finish this file. It also stops at a file that lost lines of both sides, and names the lines that no side has: each of these must come from an answer of the user. Don't add `--keep` only to get past the command: nobody sees the change again after the record.

Don't format `.claude/shared`: a formatted file gets another hash. Format only the other files that you changed, with the formatter of the project when it has one.

## 5. Check and finish

1. Search again for links and imports of each deleted file: in `.claude`, `docs` and the main document. None stays.
2. Read `.claude/rules/exceptions.md` and the rule files. Name each exception or rule that names a changed or deleted shared rule.
3. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/rules-check.mjs"` and `node "${CLAUDE_PLUGIN_ROOT}/scripts/template.mjs" status`. The second must say `Up to date`.
4. Run the check of the documents of the project, when it has one, and the group `Checks` when the main document names it. Fix the problems of steps 1 to 4 by [the fix loop](../../references/fix-loop.md).
5. Run `git diff --stat`. Only `.claude/shared`, the record, the main document, `exceptions.md`, the files with a link of the plan and the files that moved into the project changed.

Then tell the user, in short:

- the old and the new version;
- what came from the template, what merged, what was added and deleted, and why;
- each text of the user that stays different from the template;
- each check with its result, and what you couldn't check.

Then ask for the commit by the workflow of the project, with the message `Update the shared rules to <version>`.
When the update changed a rule that other rules name, propose `web-rulekeeper:project-audit-rules`, and don't start it.
