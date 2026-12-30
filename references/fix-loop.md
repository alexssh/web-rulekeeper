# The fix loop

How to fix the problems that the checks show, and when to stop. The skill names the checks.

- **Goal**: the checks show no problem that your change caused.
- **One round**: fix the problems, then run again each check that failed. A fix counts only after a check that ran after it.
- **Fix only your own part**: the files and the lines that you wrote. Name an old problem in the report, or write it in `gaps.md` when the skill says so. Never change a check, its config or an exception only to make it pass.
- **Done**, when all of this is true:
  - `rules-check.mjs` shows no problem that your change caused;
  - each result of `language-check.mjs` in your texts is fixed, or you can say why the script is wrong. Its results are hints, so it can end with an error also when the work is done;
  - the checks of the project have the same result as before your change, or a better one.
- **Stop** after three rounds, or earlier after a round that fixed nothing. Then name each problem that stays, with what you tried, and ask the user what to do.
