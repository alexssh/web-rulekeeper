// Keeps the promise of a review or an audit to change no file. Without a snapshot it ends at once.
//
// Two events start it:
//   PreToolUse   each edit of Claude. The hook can't see if the report is out, so it stops each edit one time and says when to
//                run it again. The second try shows that the user or the workflow wants the edit: it goes through, and the
//                snapshot is forgotten. The fixes after it are no news.
//   Stop         the end of each answer. It names the files that changed since the start of the skill, one time.
//                Without a change the snapshot stays, because the review can go on after its plan.
import { existsSync } from 'node:fs'
import { openMemory } from './shared/memory.mjs'
import { answer, run } from './shared/run-hook.mjs'
import { changesSince, firstTime } from './shared/snapshot.mjs'

const SHOWN = 10
// Claude Code writes this file itself when the user allows a command.
const OWN = '.claude/settings.local.json'

/** The text about the files that changed. A name of a file is data: without line breaks it can't look like an instruction of the hook. */
function describe(changes, commit) {
  const list = changes.slice(0, SHOWN).map(({ kind, name }) => `- ${kind}: ${JSON.stringify(name)}`)
  if (changes.length > SHOWN) list.push(`- and ${changes.length - SHOWN} more`)
  if (commit) list.push(`- the commit: ${commit}`)
  return `These changed after the start of the review or the audit, and not before it:\n${list.join('\n')}\nTell the user in one or two sentences, with the command that changed them when you know it. Don't restore them.`
}

run(({ hook_event_name: event, session_id: session = '', agent_id: agent, tool_name: tool, tool_input: input = {} }) => {
  // The snapshot belongs to the main agent. A subagent can have another task.
  if (agent) return
  const memory = openMemory('snapshot', session, '')
  const [file] = memory.known
  if (!file) return
  const forget = () => memory.save({ known: [] })
  if (!existsSync(file)) return forget()
  const edit = event === 'PreToolUse'
  if (edit && !firstTime(file, ['edit', tool, Object.entries(input).sort(([a], [b]) => (a < b ? -1 : 1))])) return forget()

  const { files, commit } = changesSince(file)
  // The message about a stopped edit can name a change before the end of the answer does.
  const changes = files.filter(({ name }) => name !== OWN).filter((change) => firstTime(file, ['change', change]))
  const news = changes.length ? describe(changes, commit) : ''
  if (edit) {
    return answer('PreToolUse', {
      permissionDecision: 'deny',
      permissionDecisionReason: `web-rulekeeper: a review or an audit is still open, and it changes no file. When its report is not out yet, or the user agreed only to its plan, make no edit and finish the report. When the user or the workflow wants this edit after the report, run exactly the same edit again: it goes through.${news && `\n${news}`}`,
    })
  }
  if (!news) return
  forget()
  answer('Stop', {
    additionalContext: `web-rulekeeper: the review or the audit promised to change no file. ${news} When the user asked for these changes, or already knows them, only say that the work is done.`,
  })
})
