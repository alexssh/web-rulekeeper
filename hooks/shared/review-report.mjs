// Says if Claude already wrote the report of a review. It reads the transcript of the session.
import { existsSync, readFileSync } from 'node:fs'

// The headline is in each report of `project-review`, and its form is the same in each language: a line in bold or a heading with
// the number of the problems, a colon, and the numbers of the three severities. The words between the numbers are free.
const HEADLINE = /^\s*(?:\*\*|#{1,6}\s)[^\n]*\d[^\n]*:\s*\d+\s+[\p{L}-]+,\s*\d+\s+[\p{L}-]+,\s*\d+\s+[\p{L}-]+/mu
// Claude Code writes the transcript a moment later than it starts the hooks. In a test it took up to half a second.
const WAIT = 3000
const STEP = 100

export const hasHeadline = (text) => HEADLINE.test(text)

/** Each answer of the main agent since a time, as the blocks of its content. The last line can be incomplete. */
function blocksSince(transcript, start) {
  return readFileSync(transcript, 'utf8').split('\n').flatMap((line) => {
    if (!line.includes('"assistant"')) return []
    try {
      const { type, isSidechain, timestamp, message } = JSON.parse(line)
      return type === 'assistant' && !isSidechain && Date.parse(timestamp) >= start && Array.isArray(message?.content) ? message.content : []
    } catch {
      return []
    }
  })
}

/**
 * Looks for a report since the start of the review. Gives null when the transcript can't say it.
 * The call `toolUse` is the last thing that Claude wrote. When the transcript has the call, it also has each text before it.
 */
export function reportSince(transcript, start, toolUse) {
  if (!transcript || !existsSync(transcript)) return null
  for (const end = Date.now() + WAIT; ; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, STEP)) {
    const blocks = blocksSince(transcript, start)
    if (blocks.some(({ type, text }) => type === 'text' && hasHeadline(text))) return true
    if (blocks.some(({ type, id }) => type === 'tool_use' && id === toolUse)) return false
    if (Date.now() > end) return null
  }
}
