// Runs when a skill starts, and acts only on the review and the audit: both promise to change no file.
// It saves the hash of each file and says nothing. The hook `snapshot-compare` looks later if a file changed.
// For the review it also saves the time. The hook `before-commit` looks later if the report is out.
//
// Two events start it. `UserPromptExpansion` comes when the user types the skill, `PreToolUse` when Claude starts it.
// It works also in a project without the template, because both skills do.
import { projectRoot } from '../scripts/shared/git.mjs'
import { PLUGIN_NAME } from '../scripts/shared/plugin.mjs'
import { openMemory } from './shared/memory.mjs'
import { run } from './shared/run-hook.mjs'
import { takeSnapshot } from './shared/snapshot.mjs'

const SKILLS = ['project-review', 'project-audit-rules'].map((name) => `${PLUGIN_NAME}:${name}`)

run(({ command_name: typed, tool_input: input, cwd, session_id: session = '', agent_id: agent }) => {
  // The main agent can change files while a subagent reviews, so a review of a subagent is not compared.
  const skill = typed ?? input?.skill
  if (agent || !SKILLS.includes(skill)) return
  if (skill === SKILLS[0]) openMemory('review', session, '').save({ known: [Date.now()] })
  openMemory('snapshot', session, '').save({ known: [takeSnapshot(projectRoot(cwd))] })
})
