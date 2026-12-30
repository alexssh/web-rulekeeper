// Runs at the end of each answer, and acts only when a review or an audit has a snapshot that nobody compared.
// It says nothing without a change. With one, it gives Claude the list one time, and forgets the snapshot.
import { existsSync } from 'node:fs'
import { changesSince, isChecked } from '../scripts/snapshot.mjs'
import { openMemory } from './shared/memory.mjs'
import { answer, run } from './shared/run-hook.mjs'

const SHOWN = 10
// Claude Code writes this file itself when the user allows a command.
const OWN = '.claude/settings.local.json'

run(({ session_id: session = '' }) => {
  const memory = openMemory('snapshot', session, '')
  const [file] = memory.known
  if (!file) return
  if (!existsSync(file) || isChecked(file)) return memory.save({ known: [] })
  const changes = changesSince(file).changes.filter(({ name }) => name !== OWN)
  if (!changes.length) return
  memory.save({ known: [] })
  // A name of a file is data: without line breaks it can't look like an instruction of the hook.
  const list = changes.slice(0, SHOWN).map(({ kind, name }) => `- ${kind}: ${JSON.stringify(name)}`)
  if (changes.length > SHOWN) list.push(`- and ${changes.length - SHOWN} more`)
  answer('Stop', {
    additionalContext: `web-rulekeeper: the review or the audit promised to change no file, and these changed since its start:\n${list.join('\n')}\nTell the user in one or two sentences, with the command that changed them when you know it. Don't restore them. When the user asked for these changes, or already knows them, only say that the work is done.`,
  })
})
