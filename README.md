# web-rulekeeper

Helps Claude remember how your web project works: it writes down the decisions and the rules, keeps them in order, and checks the code against them.

A new session of Claude doesn't know why the code is the way it is, which parts depend on each other, or which problems are already known. This Claude plugin gives each of these facts a place in the repository. Claude loads the rules of a feature only when it works on the files of that feature, and a review shows where the code and the rules disagree.

It works with any web project, and best with JavaScript and TypeScript.

## Install

Run these commands in Claude Code:

```
/plugin marketplace add alexssh/web-rulekeeper
/plugin install web-rulekeeper@web-rulekeeper
```

Then start a new session.

### Requirements

- Claude Code on macOS, Linux or Windows.
- [Node](https://nodejs.org) 18 or later, for the scripts and the hooks.
- [git](https://git-scm.com).
- [GitHub CLI](https://cli.github.com) (`gh`), only when Claude opens pull requests or looks at CI on GitHub.

## Start

- A new project: open its folder and run `/web-rulekeeper:project-setup`. The Claude plugin selects no stack: give Claude your commands or steps for the installation, or create the project first.
- A project that exists: open its folder and run `/web-rulekeeper:project-setup`.

The skill shows a plan first and changes nothing before your yes.

## Examples

You can also ask in your own words, in any language:

- "Create the site with `npm create vite@latest`, add Vitest, then write the documents for Claude."
- "Add the documents for Claude to this project, and keep my rules."
- "Remove a cart after 30 days." Claude writes the code and the rule of the cart in one change.
- "Write the rules of the checkout."
- "Review this branch against the rules of the project."
- "Find contradictions and old facts in our rules."
- "Open a pull request and merge it when CI passes."

## Skills

- `/web-rulekeeper:project-setup`: adds the documents in `.claude` to a project, new or existing. It keeps your rules, settings, skills and docs. It changes no code, except when you give instructions for an installation: it follows them. It can save the plan to `.project-migration.md` for another session or model. At the end it asks the open questions, writes what stays open into `gaps.md`, and shows a list of what is left for you. It deletes nothing: you delete the backup by hand.
- `/web-rulekeeper:project-write-rules`: writes the rules of a feature or of the project, the exceptions and the open points. Claude also uses it during the work on a feature, so that the rules change together with the code. It works in any web repository.
- `/web-rulekeeper:project-review`: reviews a change or the project against its own rules, with the commands that the project names. It changes no file. The review has limits:
  - The review that Claude starts before its own commit is lighter than a review that you ask for. In the test runs it relied mostly on the scripts, the tests and the rules that Claude already knew from the session. The last answer calls it a light check, and names what ran and what was found. It can miss a problem, so `Found nothing` does not mean that there is none. Claude can also leave this form out, or say that it compared files when only the scripts ran. For a full review, ask for one in a new session.
  - Claude can leave out the line number of a place or a rule, and can join two violations into one problem.
- `/web-rulekeeper:project-update-shared`: brings the new version of the shared rules from the Claude plugin into `.claude/shared`. It keeps your changes, brings the changes of the Claude plugin, and asks about each file where both differ. The plan names each file that the Claude plugin added or removed, and the skill asks when you have a choice about its rules. A shared file that became a file of your project moves there with your changes.
- `/web-rulekeeper:project-audit-rules`: audits the rules themselves: contradictions, duplicates, false facts, rules that no file uses or that the code ignores, and rules that load in each session without a need. It changes no file.

## What the Claude plugin changes

The skills change files only after you agree to a plan or to a change. One case differs: during the work on a feature, Claude also writes into the rule files of `.claude/rules`, and shows you these lines before the commit.

- **Documents**: `CLAUDE.md` and the folder `.claude` with the workflow, the rules, the glossary and the open points. The migration makes a backup first.
- **Permissions**: the Claude plugin adds no permission rules and changes none of yours. It does not stop a push to the main branch, a force push or a commit with a secret. Protect the main branch on the server, and use `permissions` in `.claude/settings.json` when Claude must ask before a command.
- **The project**: the Claude plugin has no scaffold. It installs only what your instructions or the agreed plan name, and adds a tool, a script or a CI workflow only when you want it.
- **Workflow**: `.claude/workflow.md` says how your project works: the branches, what Claude can do without a question, the review, the pull request, CI, the merge and the release. The Claude plugin brings no process of its own: `project-setup` takes yours from the project and from your answers. The file belongs to the project: no update of the Claude plugin changes it.
- **JSDoc**: `.claude/rules/documentation.md` says how to write the JSDoc and the comments. The Claude plugin brings a standard text, and the file belongs to the project too. The Claude plugin has no rules for the style of the code: keep your own in a file of your project, and name it in its `CLAUDE.md`.
- **Git**: `workflow.md` says when Claude asks before a commit, a push, a pull request, a merge and a publish. When it has no answer for a step, the shared rules tell Claude to ask.

## What runs on your computer

- **Scripts**: the skills run the files of the folder `scripts` with Node. They work only with the files of the project and with git.
- **Hook before a commit**: acts only on `git commit`, and checks the rule files of the project. It stops a commit that leaves an error in these files, for example a link that opens nothing, a `paths` that matches no file or a missing line of the index, one time for each problem and three times at most in a session. It also reminds Claude of new code that no rule file names. It keeps a small file in the temporary folder of the system, so that it doesn't repeat itself.
- **Hook before a shell command**: names the rule files that apply to the files of the command, one time for each rule file in a session. Claude Code loads these rules itself only for its file tools and for a simple `cat`. The hook never stops a command. It keeps a small file in the temporary folder too.
- **Hook at the start of a session**: tells Claude when the Claude plugin has newer shared rules than the project, or older ones. After Claude shortens a long session, it lets the other hook name the rules again.
- **Hooks of the review and the audit**: at the start of `project-review` and `project-audit-rules`, one saves the hash of each file in the temporary folder of the system. At the end of each answer, the other tells Claude one time when a file changed since then. It also stops each edit after the start one time, because a review changes no file. When you want the edit after the report, Claude runs it again. It goes through, and the hook is silent until the next review. The hooks have limits:
  - They don't stop a wrong edit that Claude repeats, or a change by a shell command. They only name a change by the shell, and not after a repeated edit.
  - They don't name a change that is in a new commit, because a workflow can want the fixes and the commit after the review.
  - A change that you wanted after the review can give one needless message, when Claude makes it with a shell command and without a commit.
  - They don't look at a review inside a subagent.
  - No message is not a proof: a hook that can't run is silent for Claude too, for example without Node.

The hooks do nothing in a project without `.claude/shared/template.json`, the file that `project-setup` creates. Only the hooks of the review and the audit work in each project, because these skills do. Without Node they don't run, and Claude Code shows an error of the hook.

## Data

The Claude plugin collects no data and sends none: it has no server and no telemetry. Its scripts and hooks don't use the network. Claude Code itself sends your conversation and the files that it reads to Claude, as without the Claude plugin. git, `gh` and your package manager use the network when Claude runs them for you.

## Common problems

- **The skills don't appear**: start a new session, and look at `/plugin` for an error.
- **A skill says that Node is missing**: install Node 18 or later, and open Claude Code again from a new terminal.
- **The hook stops a commit**: it names the error in the rule files or in another document. It does not check the code against the rules. Ask Claude to fix it, or to run the same commit again when you want it as it is.
- **A skill says that the Claude plugin is older than the project**: another person updated the shared rules with a newer Claude plugin. Update the Claude plugin in `/plugin`, then start a new session.
- **The review doesn't see a rule**: the `paths` of the rule file don't match the files. Run `/web-rulekeeper:project-audit-rules`.
- **A rule file is too long**: `rules-check` warns above 300 lines. Ask Claude to split it with `/web-rulekeeper:project-write-rules`.
- **Claude can't open a pull request**: run `gh auth login` in a terminal.
- **The shared rules are behind the Claude plugin**: run `/web-rulekeeper:project-update-shared`. It asks about each place that you changed too.

## Support

Write a question or a problem in [the issues on GitHub](https://github.com/alexssh/web-rulekeeper/issues).

## Author

[Alex Sushkov](https://github.com/alexssh). The license is [MIT](LICENSE.md).
