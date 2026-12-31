# Mode: agents

Each agent compares the scope with one group of rules, and you check the result. The mode costs more than `one model`, but an agent with one subject reads its rules with more care.

## Groups

Make the groups in the plan. `rules-check.mjs` prints them for `--changed` and `--files`, ten at most:

- One group for each rule file with `paths` that applies to the scope, without the list of the known problems. Its files are the files of the scope that the rule file names. Above the limit, the groups with the fewest files are joined.
- One more group, `shared`: the main document, the documents that it imports, and the rule files with no `paths`. Its files are all the files of the scope.

Then change them by these rules:

- Add a rule file that applies by its `Connections` to the group of the same subject. Make ten groups at most.
- Put the rules of a package in the group of the same subject. Use the group `shared` when no group has this subject.
- Give one group to one agent.

## Steps

1. Start all the agents in one message, with the type `web-rulekeeper:rule-reviewer`. The agent knows the task and the format of its answer. Give each agent:
   - the files of its group, or their diff. The agent has no shell, so write the diff into its task;
   - the path of each document: the main document, the rules of the review, the rules of its group, and the glossary and the exceptions when the project has them. For the group `shared`, name also each imported document: the agent starts without them.

2. Read the place and the rule of each candidate. A smaller model makes more mistakes, so do not report a candidate without this check.
3. Make a problem from each true candidate. Put each false one in `Rejected candidates` with the reason. Reject it only for what the rule or the code says. When you wrote the code, your own intention is not a reason: report a doubtful candidate as a problem.
4. Look if each answer is complete: it has the lines `Rules read` and `Not checked`, and no mark that it is partial. An agent that stops at its limit of turns gives a partial answer.
   - Continue or start again an agent that failed, gave no result or gave a partial one, one time at most. Give a new agent only the files that are left.
   - Check the candidates of a partial answer as usual.
   - Put in `Not verified` each file and rule that no complete answer covers, and each one from `Not checked`. When you can't see which files a partial answer covers, put the whole group there. No candidate for a file is not a proof that somebody checked it.

Only when the tool for agents is missing or gives an error, for example because you are a subagent, do the work of each group yourself, one group after another. Write this in the line `Mode` of the report, and also that you wrote the changes when you did.

Then go back to the checks for both modes in the section `Find the problems` of [SKILL.md](../SKILL.md).

When this type of agent is not available, start a usual agent with the model `sonnet`. Give it also the text of [`rule-reviewer.md`](../../../agents/rule-reviewer.md) after its frontmatter, and the limit to change no file.
