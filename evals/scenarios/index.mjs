import audit from './audit.mjs'
import flows from './flows.mjs'
import hooks from './hooks.mjs'
import review from './review.mjs'
import setup from './setup.mjs'
import updateShared from './update-shared.mjs'
import writeRules from './write-rules.mjs'

/**
 * - `project` builds the files and marks the state that `changes` compares with.
 * - `run` talks to Claude and checks the result: the files first, then the tools, and the text only when nothing else shows it.
 */
export const scenarios = [...hooks, ...writeRules, ...review, ...audit, ...updateShared, ...setup, ...flows]
