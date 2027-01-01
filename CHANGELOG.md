# Changelog

### 4.0.3

- Added:
  - Each version from this one has a release on GitHub, with its changes and a zip of the Claude plugin. Use the zip to go back to an old version
- Changed:
  - The Claude plugin has a new icon

### 4.0.2

- Changed:
  - `project-review`: before a commit, Claude only runs the scripts of the Claude plugin and the checks of the project, fixes what they report, and gives their results. The light review is gone: it relied on the scripts, and still said `Found nothing` or named a comparison that it had not made. **Caution: nobody compares the code with the rules before a commit now.** The full review runs when you ask for it, and before a pull request when `workflow.md` says so. This is also true when your `workflow.md` asks for a review before each commit. Change it by hand, no update does it:
    - in `Commit and push`: `Before each commit, start the skill "web-rulekeeper:project-review" with the task "Check before the commit". It runs only the scripts and the checks of the project.`
    - in `Review`, in the place of the review before a commit: `Before each pull request, start the skill "web-rulekeeper:project-review" with the task "Automatic review of the branch".`
  - `project-setup`: proposes these two lines for a new `workflow.md`
  - `project-review`: each problem of the report refers to exactly one rule. In the test runs, Claude joined violations of different rules into one problem
  - `project-review`: a problem names its rule by the file and a short exact quote, and not by a line number. You find the rule with a search, also after its lines moved
  - `project-review` and `project-audit-rules`: the headline of the report has no number of problems. Claude wrote it before the list, and the two could disagree. The problems are numbered, so the last number shows how many there are
  - `project-review` and `project-audit-rules`: Claude writes the report as text. In some test runs it gave the problems to a tool of Claude Code for the review of code, and the answer had only a summary without the changes to select
- Fixed:
  - `project-update-shared`: **an update could write old rules into a shared file**, and report them as new. This needed a file that you and the Claude plugin both changed, a merge that failed, and the result of an earlier merge in the same temporary folder. It happened in one test run, and 4.0.1 and earlier versions have the fault. Now each merge has a new folder and names its result only when it is complete, and `record` stops at a file that lost lines of both sides. **Check a project that you updated with a merge:** `template.mjs status` shows such a file only as `you changed it`, as each file with your own text. Ask Claude to compare each of these files in `.claude/shared` with the template of the Claude plugin, and look for a difference that is not yours
  - `project-setup` and `project-update-shared`: a file that they copy from the template can always be changed in the project. When the folder of the Claude plugin was read-only, its copies were read-only too, and the next update stopped at them. An update now also replaces such a file in `.claude/shared`. **Caution: your other files keep their rights.** When a file such as `.claude/workflow.md` is read-only from an earlier setup, run `chmod u+w` on it

### 4.0.1

- Changed:
  - `knowledge.md`, `project-setup` and `project-write-rules` do not name `code-style.md` anymore, because the template has no such file since 4.0.0. A project that has its own file for the style of the code names it in its `CLAUDE.md`. Claude still asks before it changes a rule for the whole project
  - The texts say `Claude plugin` and not only `plugin`, because a project can be a plugin itself, for example for Figma. In a project this changes `knowledge.md`. The new `workflow.md` of the template says it too, and a project that has the file keeps its text
  - `project-setup`: the plan ends with the line `Dropped`, so that you see last what gets no new place
  - `project-review`: a review inside other work, for example before a commit, ends with a short form. It says that this was a light check and what ran, and lists each thing that was found, as fixed or left. The headline with the numbers and the list of what was compared are gone there: in the test runs, Claude wrote `0 problems` above a problem that it had fixed, and named files that it had not opened. A review that you ask for keeps its full report. **Caution: `Found nothing` does not mean that there is no problem.** In 5 test runs, `0 problems` above a fixed problem did not come back, but one run missed a duplicate, one left the form out, and one named a comparison that it had not made

### 4.0.0

- Update from 3.0.0. The lines below have the details:
  1. Protect the main branch on the server. **The plugin does not ask before a push to the main branch anymore**, also not before a force push
  2. Finish an open `.project-migration.md` before the update, or make a new plan after it. An old plan uses a command that the plugin does not have now
  3. Update the plugin, start a new session, and run `/web-rulekeeper:project-update-shared`. It asks what to do with the rules of `work-with-user.md`
  4. Look at `.claude/workflow.md`: replace `project-version`, `project-wait-ci` and the links to `work-with-user.md`
  5. Use `project-setup` in the place of `project-migrate`
- Changed:
  - The plugin only keeps the rules of a project now. The parts that create a project, set a version, wait for CI or protect git are gone, because other tools do this work or each project does it in its own way
  - `project-setup`: one skill for a new and for an existing project. It replaces `project-migrate` and the old `project-setup`. **Caution: use the new name.** `project-migrate` does not start anymore. The skill selects no stack. When the user gives instructions for the installation, it puts them into the plan and follows them, in a new project and in an existing one
  - `project-setup`: asks the open questions at the end, writes what stays open into `gaps.md`, and shows a list of what is left for the user
  - `knowledge.md`: Claude asks when an instruction of the user breaks a rule. The rule was in `work-with-user.md`
  - `workflow.md` of the template has only a `TODO:`. `project-setup` fills it with the process that the project has and with the answers of the user. A project that has the file keeps its text
  - `knowledge.md`: Claude asks when `workflow.md` has no answer for a step
  - `project-setup`, `project-write-rules` and `project-update-shared` fix problems by one loop, `references/fix-loop.md`: it says when the work is done and when Claude stops and asks. A round that fixed nothing also ends it
  - `project-review` and `project-audit-rules`: hooks save the hash of each file at the start, and tell Claude at the end of an answer when a file changed. They find also a second change of a file that was changed before, which `git status` doesn't show. **Caution: each edit after a review or an audit is stopped one time, until Claude repeats one.** Claude runs it again when you want it. This stops a fix that Claude starts before its report. A change that is in a new commit gets no message, because a workflow can want the fixes and the commit after the review
  - `project-audit-rules`: Claude Code blocks the tools for edits until the next message of the user. **Caution: a request to audit and to fix in one message needs a second message for the fix**
  - The texts of the skills, the references and the template are shorter. The rules stay the same. In `knowledge.md` and `documents.md`, the rules that this section does not name changed only in form
  - `knowledge.md`: Claude shows each new or changed rule and gap before the commit. It writes into `gaps.md` without a question, and asks before a change of the glossary. A rule has one or two sentences with its reason, as `language.md` says, and a limit is an item of its own
  - `project-write-rules` and `knowledge.md`: when you ask Claude to describe a feature or to write its rules, it shows the text and waits for your yes. Before, `knowledge.md` let it write at once, and the skill said the opposite. A decision that Claude makes during its own work still goes into the rule file at once, and you see it before the commit
  - `documents.md`: says what to do with a file between 200 and 300 lines
  - `gaps.md` has the section `Not decided`. What Claude does until the answer goes into the document that gets the answer, because Claude does not load `gaps.md`
  - `project-setup`: asks if the review starts at once, and writes the words `Automatic review` into `workflow.md`. **Caution: without these words in `workflow.md`, the review shows its plan and waits**
  - `project-review`: the form of the report is in the skill itself. It was in a file of its own, and Claude did not read this file in 5 of 14 test runs and used another form. Claude also counts the problems after the list is complete, because the headline had wrong numbers in 2 of these runs
  - `project-review`: an automatic review is a full review: Claude reads the rules and compares the scope with them before a fix or a commit. When the review is a step of other work, its result is in the last answer, with each problem and what Claude did with it. This answer also says what ran, what Claude compared with which rules, and what it did not check, because such a review often relies on the scripts and on the rules that Claude already knows from the session. Claude Code can show a report between two calls of tools only as a short summary
  - `project-review`: leaves out a problem that it calls false or not important itself. The line for a review without problems has the same headline with numbers as each other report
  - `project-review` and `project-audit-rules`: Claude takes each line number from the file, and gives each problem a number. The reports often named a wrong line of a rule or none. The audit counts its problems after the list is complete too
  - `project-audit-rules` and `project-write-rules`: Claude can make a small fix without `project-write-rules` when the user already gave its text or result. The index and `rules-check` still belong to the fix. In the test runs, Claude did it this way and the result was right
  - `rules-check.mjs`: prints the numbers of the errors and the warnings in the last line. Claude often reads only the end of the output, and missed them there
  - `project-review`: follows also the section `Review` of `workflow.md` for what to check, skip and run
  - The descriptions of the five skills are shorter. Claude has them in the context of each session, and selects a skill by them
- Fixed:
  - `project-review`: writes also the plan in the language of the user. Before, the skill said it only for the report, and the plan was often in English
  - `project-review`: ends its answer after the plan and waits for the yes of the user. Before, a review that the user started by hand often went on without the plan, and a later yes to the plan could start the fixes. An automatic review still asks nothing
  - `project-update-shared`: changes the links to a deleted shared file, also in `workflow.md` and in the rule files. It asks before it deletes a file when the changelog gives a choice for its rules
  - `project-update-shared`: an update from a version before 2.0.0 makes `workflow.md` and `code-style.md` from the old files of the project, because the template has no text for them now
  - `language-check.mjs`: checks nothing in a project without `language.md`, also with `--files`. Before, a review of a list of files used the rules of the plugin there
  - `project-setup`: a project with only `.cursor/rules` or `.github/copilot-instructions.md` counts as an existing one
  - `project-audit-rules`: finds rules with two meanings also in a project without `knowledge.md`
- Removed:
  - The agent `rule-reviewer`, which `project-review` and `project-audit-rules` could start. Claude now does each review and audit itself. In a test with four rule files, the review found 9 of 9 violations with agents and without them, in two runs each. With agents it cost about three times as much. This was not measured for a change of dozens of files. When Claude reviews code that it wrote in the same session, the report says so
  - The search for the old name of the plugin in `project-update-shared`. **Caution: when you update from `frontend-rulekeeper`, change the old name in the documents of the project by hand**
  - The scaffold of a new project in `project-setup`: the questions about the stack, the tools and the tests
  - The skills `project-version` and `project-wait-ci`. **Caution: look at `.claude/workflow.md`.** When it names one of them, write the command of the project there, for example `npm version` or `gh pr checks <number> --watch`
  - `work-with-user.md` from `.claude/shared`. **Caution: it had the rules about permissions, the plan and the report.** Without it, only `workflow.md` and the settings of Claude Code say what needs a question. To keep the rules, keep the file as a file of the project, or move it to `~/.claude/rules`. In the other case, remove its import from `CLAUDE.md` and the links to it from `workflow.md`
  - `code-style.md` from the template. A project that has the file keeps it
  - The hook before a push, the question about a file with secrets before a commit, and the `ask` rules of the template. **Caution: nothing in the plugin asks before a push to the main branch now. Protect this branch on the server.** The `ask` rules that a project has already stay in its `.claude/settings.json`

### 3.0.0

- Changed:
  - The plugin has the name `web-rulekeeper`, before it was `frontend-rulekeeper`. It works with any web project, not only with a frontend. **Caution: install it again.** Remove the old plugin and its marketplace, and add `alexssh/web-rulekeeper`. The skills start with the new name, for example `/web-rulekeeper:project-review`, so change the old name in `.claude/workflow.md` and in the other documents of the project
  - `project-update-shared`: finds the old name of the plugin in the documents of the project and proposes the new one

### 2.0.1

- Fixed:
  - `knowledge.md`: Claude reads `documents.md` also before a change of `workflow.md`. `CLAUDE.md` and `documents.md` said it already, and this rule did not name the file

### 2.0.0

- Changed:
  - The plugin no longer decides how a project works. The workflow is now one file of the project, `.claude/workflow.md`: the branches, the permissions, the commit, the review, the pull request, CI, the merge and the release. The template brings a standard text, and each project changes it. No update of the plugin touches the file. Before, each project with another way had to write exceptions from the shared rules
  - The standard text has no step for a git tag. A project that needs one writes it into its `workflow.md`
  - `code-style.md` and `documentation.md` moved from `.claude/shared` to `.claude/rules`, and belong to the project. The template brings the standard text, and the project changes the rule itself. Before, most projects needed exceptions from them. Claude loads both files without an import, and asks before it changes them
  - `language.md` no longer decides the language of the commits and the pull requests. The standard text of `workflow.md` says English. When an exception of the project gives them another language, write this language into `workflow.md`
  - `knowledge.md` no longer says when the user accepts the rules. `workflow.md` says it
  - `documents.md`: the sections of `workflow.md` are a proposal, and the project decides its form
  - `project-update-shared`: moves a shared file into the project when the changelog says so, together with its exceptions, before it deletes the old file
  - `work-with-user.md`: the new section `Permissions`. It says what a permission is, and keeps the questions before a command that deletes work and the rules about secrets. When `workflow.md` has no answer, Claude asks and proposes to write the answer there
  - `knowledge.md` and `documents.md`: the place and the form of `workflow.md`
  - `CLAUDE.md` of the template: the sections `CI` and `Before a pull request` moved to `workflow.md`. The commands stay
  - `project-setup` and `project-migrate`: they ask about the workflow and write the answers into the file. `project-migrate` proposes the way that the project already has
- Removed:
  - `workflow.md`, `pull-request.md` and `release.md` from `.claude/shared`. **Caution: move the rules first.** The project has no workflow when you only delete these files. Before the deletion, copy `templates/claude/workflow.md` of the plugin to `.claude/workflow.md`. Then move into it the changes of the project in the three files, their exceptions from `exceptions.md`, and the sections `CI`, `Before a pull request` and the steps of `Release` from `CLAUDE.md`. Import it in `CLAUDE.md` with `@workflow.md`
  - `code-style.md` and `documentation.md` from `.claude/shared`. **Caution: move them too.** Move the two files of the project to `.claude/rules`, put their exceptions into them, and correct the links. Remove their imports from `CLAUDE.md`, and add their lines to `rules/index.md`

### 1.2.0

- Changed:
  - `work-with-user.md`: the new section `Choices`. Claude writes the consequences of each option and of each important decision in a plan, not only the reason and the recommendation. The user then sees what an option costs and what is hard to undo before the yes. Small details and questions about a permission stay short
  - `pull-request.md`: the solutions for a failed CI and for a conflict have their consequences
  - `project-setup` and `project-migrate`: the questions explain the consequences of the answers, and the plan has the line `Decisions`
  - `project-review` and `project-audit-rules`: each of two or more proposed changes has its consequences, and so has each answer to a question. The report also recommends one of them with the reason, and the user selects. It recommends none when the files do not show if the rule or the code is wrong
  - `project-update-shared` and `project-write-rules`: the questions about a conflict, a skipped file, an exception and a removed rule say what follows from the answer

### 1.1.0

- Added:
  - A hook before a shell command names the rule files that apply to its files. Claude Code loads a rule with `paths` only for its file tools and a simple `cat`, so a change with `sed` or a script missed the rules
  - `documents.md`: how to write `CLAUDE.md` and a rule file, how to split a rule file, and how to link the parts. Claude reads it only before such a change
  - `rules-check` warns about a rule file or another document in `.claude` above 300 lines
  - `rules-check` warns about an import from outside the repository, for example a package that a workspace links into `node_modules`. Claude skips it without an approval, and the check counted it as loaded
- Changed:
  - `CLAUDE.md` of the template: the imports of the shared rules have no description, because Claude loads their text anyway. The linked files say when to read them
  - `knowledge.md`: the sections about `CLAUDE.md` and a rule file moved to `documents.md`. A rule has two or three sentences and does not describe the code
  - `language.md` and `code-style.md`: shorter, with the same limits. Rules that say the same are joined
  - The agent `rule-reviewer` starts without the main document of the project, and reads only the documents of its task. It needs Claude Code 2.1.271 or later, and an older version loads the document as before
  - `knowledge.md`: the link `Start` and the `Connections` of a rule file are optional. A library of components often has no file that explains the rest, so a review reported a missing link that has no good target. The skill `project-write-rules` already let you leave them out

### 1.0.1

- Changed:
  - `rules-check.mjs` finds the wrong links in each Markdown file of the project, for example in the README and in `docs`. Before, it read only the documents for Claude, so a link in a page for people broke with no error. The hook before a commit names such a link only when the commit changes the page or deletes its target

### 1.0.0

- Added:
  - The Claude plugin `frontend-rulekeeper` with the skills `project-autid-rules`, `project-migrate`, `project-review`, `project-setup`, `project-update-shared`,  `project-version`, `project-wait-ci`, `project-write-rules`
  - A hook before `git commit`: it stops a commit that breaks a rule file, one time for the same problems, and reminds of new code that no rule file names. It works only in a project with the template. It also asks about a new file that usually has secrets
  - A hook before `git push`: it asks before a push to the main branch, a force push and a push that deletes a branch, also when the command does not name the branch
  - A hook at the start of a session: it tells Claude when the shared rules of the project are behind the plugin
