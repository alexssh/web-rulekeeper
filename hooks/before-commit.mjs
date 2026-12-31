// Runs before each shell command, and acts only on `git commit` in a project with the template of this Claude plugin.
//
// - An error in a rule file, such as a broken link, stops the commit, one time for each problem and three times at most in a session. The next try
//   goes through, so the agent can't get into a loop when the user wants the commit as it is.
// - New code that no rule file names gives a reminder, one time in a session. It never stops the commit.
//
// It also ends the snapshot of the review when `commit-check` runs.
import { changedFiles, checkRules, globToRegExp, rulesFor } from '../scripts/rules-check.mjs'
import { gitCommands } from './shared/git-command.mjs'
import { openMemory } from './shared/memory.mjs'
import { answer, ownProject, run } from './shared/run-hook.mjs'

const MAX_STOPS = 3
const CHECK = /\bnode\b[^\n;&|]*\bcommit-check\.mjs\b/
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|s?css|less|html)$/
const TEST = /(^|\/)(__tests__|tests?|e2e)\/|\.(test|spec|stories)\./

run(({ tool_input: { command = '' } = {}, cwd, session_id: session = '', agent_id: agent }) => {
  // The check before a commit starts by the skill of the review, but it is no review and can fix files. So its snapshot ends here.
  if (!agent && CHECK.test(command)) openMemory('snapshot', session, '').save({ known: [] })
  const [commit] = gitCommands(command, 'commit', cwd)
  if (!commit) return
  const root = ownProject(commit.folder)
  if (!root) return

  const { changed, added, deleted, first } = changedFiles(root, 'HEAD')
  const { problems, rules } = checkRules(root)
  const broken = problems.filter(({ level, type, file, target }) => {
    if (level !== 'error') return false
    if (changed.includes(file)) return true
    if (type === 'glob') return deleted.some((name) => globToRegExp(target)?.test(name))
    return type === 'index' ? changed.includes(target) || deleted.includes(target) : deleted.includes(target)
  })

  const memory = openMemory('commit', session, root)
  const list = broken.map((problem) => `- ${problem.file}:${problem.line} ${problem.message}`).join('\n')
  // Without the line: the same problem on another line is not a new one.
  const keys = broken.map(({ file, type, target, message }) => `${type} ${file} ${target ?? message}`)
  if (keys.some((key) => !memory.known.includes(key)) && memory.stops < MAX_STOPS) {
    memory.save({ known: [...new Set([...memory.known, ...keys])], stops: memory.stops + 1 })
    return answer('PreToolUse', {
      permissionDecision: 'deny',
      permissionDecisionReason: `web-rulekeeper: the documents of this project have errors after this change, for example a broken link or a glob without a file:\n${list}\nFix them in the same commit by the skill web-rulekeeper:project-write-rules. When the user wants the commit as it is, run the same command again: it goes through.`,
    })
  }
  if (broken.length) {
    return answer('PreToolUse', { additionalContext: `web-rulekeeper: the commit goes through with errors in the documents. Name them in the report:\n${list}` })
  }

  if (first || changed.some((file) => file.startsWith('.claude/rules/')) || memory.known.includes('reminder')) return
  const bare = rulesFor(rules, added).uncovered.filter((file) => CODE.test(file) && !TEST.test(file) && file.includes('/'))
  if (!bare.length) return
  memory.save({ known: [...memory.known, 'reminder'], stops: memory.stops })
  const names = bare.slice(0, 10).map((file) => `- ${file}`).join('\n')
  answer('PreToolUse', {
    additionalContext: `web-rulekeeper: no rule file names these new files:\n${names}${bare.length > 10 ? `\n- and ${bare.length - 10} more` : ''}\nWhen they belong to a feature with a rule file, add them to its \`paths\`. When the change made a decision that the code does not show, write it by \`Rules during the work\` of knowledge.md. In each other case do nothing.`,
  })
})
