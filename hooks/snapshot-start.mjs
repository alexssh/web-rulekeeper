// Runs when a skill starts, and acts only on the review and the audit: both promise to change no file.
// It saves the hash of each file and gives Claude the path, so this step doesn't depend on the memory of the model.
//
// Two events start it. `UserPromptExpansion` comes when the user types the skill, `PreToolUse` when Claude starts it.
// It works also in a project without the template, because both skills do.
import { takeSnapshot } from '../scripts/snapshot.mjs'
import { projectRoot } from '../scripts/shared/git.mjs'
import { PLUGIN_NAME } from '../scripts/shared/plugin.mjs'
import { openMemory } from './shared/memory.mjs'
import { answer, run } from './shared/run-hook.mjs'

const SKILLS = ['project-review', 'project-audit-rules'].map((name) => `${PLUGIN_NAME}:${name}`)

run(({ hook_event_name: event, command_name: typed, tool_input: input, cwd, session_id: session = '', agent_id: agent }) => {
  if (!SKILLS.includes(typed ?? input?.skill)) return
  const { file } = takeSnapshot(projectRoot(cwd))
  // The end of an answer belongs to the main agent. It can change files while a subagent reviews.
  if (!agent) openMemory('snapshot', session, '').save({ known: [file] })
  answer(event, { additionalContext: `web-rulekeeper: the snapshot of the files for this skill is ${file}` })
})
