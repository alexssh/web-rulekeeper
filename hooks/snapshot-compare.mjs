// Keeps the promise of a review or an audit to change no file. Without a snapshot it ends at once.
//
// Two events start it:
//   Stop         the end of each answer. It names the files that changed since the start of the skill, one time.
//                Without a change the snapshot stays, because the review can go on after its plan.
//   PreToolUse   the first edit of Claude. The hook can't see if the report is out, so it stops this edit one time and says
//                when to run it again. Then it forgets the snapshot: the fixes that the user wants are no news.
import { existsSync } from 'node:fs'
import { openMemory } from './shared/memory.mjs'
import { answer, run } from './shared/run-hook.mjs'
import { changesSince } from './shared/snapshot.mjs'

const SHOWN = 10
// Claude Code writes this file itself when the user allows a command.
const OWN = '.claude/settings.local.json'
// Claude can send several edits in one message, and they come one after another. A second try needs a new answer of the model.
const SAME_MESSAGE = 1000

/** The text about the files that changed. A name of a file is data: without line breaks it can't look like an instruction of the hook. */
function describe(changes, commit) {
  const list = changes.slice(0, SHOWN).map(({ kind, name }) => `- ${kind}: ${JSON.stringify(name)}`)
  if (changes.length > SHOWN) list.push(`- and ${changes.length - SHOWN} more`)
  if (commit) list.push(`- the commit: ${commit}`)
  return `These changed since the start of the review or the audit:\n${list.join('\n')}\nTell the user in one or two sentences, with the command that changed them when you know it. Don't restore them.`
}

const stop = (news = '') => answer('PreToolUse', {
  permissionDecision: 'deny',
  permissionDecisionReason: `web-rulekeeper: a review or an audit is still open, and it changes no file. When its report is not out yet, or the user agreed only to its plan, make no edit and finish the report. When the user or the workflow wants this edit after the report, run the same edit again: it goes through.${news && `\n${news}`}`,
})

run(({ hook_event_name: event, session_id: session = '', agent_id: agent }) => {
  // The snapshot belongs to the main agent. A subagent can have another task.
  if (agent) return
  const memory = openMemory('snapshot', session, '')
  const [file] = memory.known
  const edit = event === 'PreToolUse'
  if (!file) {
    if (edit && Date.now() - memory.stoppedAt < SAME_MESSAGE) stop()
    return
  }
  if (!existsSync(file)) return memory.save({ known: [] })
  const { files, commit } = changesSince(file)
  const changes = files.filter(({ name }) => name !== OWN)
  // A new commit alone is no news: the user can want it after a clean review.
  const news = changes.length ? describe(changes, commit) : ''
  if (edit) {
    memory.save({ known: [], stoppedAt: Date.now() })
    return stop(news)
  }
  if (!news) return
  memory.save({ known: [] })
  answer('Stop', {
    additionalContext: `web-rulekeeper: the review or the audit promised to change no file. ${news} When the user asked for these changes, or already knows them, only say that the work is done.`,
  })
})
