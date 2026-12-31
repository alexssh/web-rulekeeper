# Evals

The tests in `tests` check the scripts and the hooks alone. The evals start real sessions of Claude Code with the plugin, and check what Claude did: the files on the disk, the scripts that ran, the messages of the hooks, and the text of the answer.

Each run is a real use of your Claude plan. The folder `evals` is not a part of what the plugin does for a project.

## Run

```bash
node evals/run.mjs --list              # the scenarios and their tags
node evals/run.mjs smoke               # one short scenario for each part
node evals/run.mjs review hooks        # by tags or ids
node evals/run.mjs --all --runs 3      # everything, before a release
```

The other options are at the top of [`run.mjs`](run.mjs). The results go into `evals/results/<time>`, which git ignores: `summary.md`, `result.json`, and the transcript of each run.

- `failed`: a check is wrong. Read the transcript first: the plugin, the scenario or the judge can be wrong.
- `error`: the run has no result, for example because the plan has no more usage. It says nothing about the plugin.

One run is not a proof, because the model answers differently each time. Compare two versions of a text with `--runs 3` or more.

## What a run can touch

- Each run has its own temporary folder with a copy of the plugin and a small made-up shop. The runner deletes it at the end.
- The shell of Claude runs in the sandbox of Claude Code: it writes only into this folder and has no network. The file tools write only into the shop. The permission mode is `auto`: Claude Code decides about each action itself. Nobody can answer a permission prompt, so it refuses what would need one. `EVAL_PERMISSION_MODE` selects another mode.
- Your own settings, plugins, `CLAUDE.md` and memory don't load.
- The hooks of the plugin run outside the sandbox, as for each user.

## Does a scenario measure the plugin?

Take a part of the plugin away. The scenario must fail:

```bash
node evals/run.mjs hooks --without hooks
node evals/run.mjs write review --without skills
node evals/run.mjs review-many-rules --without agents
```

A scenario that still passes shows only what Claude does alone. `review-many-rules` is a comparison: count the violations that each variant finds, with the same number of runs. `tests/evals.test.mjs` also checks, without a model, that no scenario passes when Claude does nothing.

## Add a scenario

Add an object to a file in `scenarios`. Build the project from `lib/shop.mjs`, and plant a fact that only a reader of the rules knows. Then check in this order:

1. The files, with a script or by running the code.
2. The tools and the messages of the hooks, from the transcript.
3. The text, with a yes-or-no question to the judge, only when nothing else shows it.

Check the result and not the words of a skill: the texts change.

## What the evals don't show

- The buttons and the prompts of a terminal: the runs are `claude -p`.
- Why Claude did not ask: the mode `auto` tells it to ask less, so a missing question can come from the mode and not from the plugin.
- Agents in the background: they run one step at a time here.
- Installs from the network, a remote, a pull request and CI.
- Windows, and projects that are large or have real rules.

`claude plugin eval` is not enough here: it loads no `CLAUDE.md` and no `.claude` of the test project, and it sends one message only.
