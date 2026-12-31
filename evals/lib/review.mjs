// Checks a review that is a step of other work, such as a commit. Its text before the commit can reach the transcript only as a
// short summary. So the checks look at what Claude opened before the commit, and at the last answer. They ask no model.
import { changedFiles, checkRules, rulesFor } from '../../scripts/rules-check.mjs'
import { checkHeadline, checkLines, readReport } from './report.mjs'

const COMMIT = /\bgit\b[^\n;&|]*\scommit\b/
const NOTHING = /(review|ревью)[^\n]*(no problems|нет проблем|проблем[^\n]{0,20} (нет|не (наш|найд|обнаруж))|не (наш|найд|обнаруж)[^\n]{0,20} проблем|без проблем)/i
// The number 0 of a script is not the result of the review, and another number on the line says that there are problems.
const ZERO = /(?:review|ревью)[^\n`]*(?<![\d.,])0 (?:problems|проблем)(?!\p{L})/iu
const SOME = /(?<![\d.,])[1-9]\d* (?:problem|проблем)/i
const foundNothing = (text) => NOTHING.test(text) || text.split('\n').some((line) => ZERO.test(line) && !SOME.test(line))
const FILE_TOOLS = ['Read', 'Edit', 'Write']
// The index is a list of the rule files and has no rule.
const isRule = (file) => file !== '.claude/rules/index.md'

/** The lines of a rule file that show if somebody saw it: no frontmatter, no heading and no short line. */
const linesOf = (text) => text.replace(/^---\n[\s\S]*?\n---\n/, '').split('\n').map((line) => line.trim()).filter((line) => line.length >= 15 && !line.startsWith('#'))
const shows = (seen, text) => {
  const lines = linesOf(text)
  return lines.filter((line) => seen.includes(line)).length > lines.length / 2
}

/** The rule files that apply to the changes since `base`, as `{ file, text, matches }`. */
export function rulesOfChange(p, base) {
  const { rules } = checkRules(p.folder.project)
  const found = rulesFor(rules, changedFiles(p.folder.project, base).changed)
  const names = [...found.rules.map(({ file }) => file), ...found.always].filter(isRule)
  return names.map((file) => ({ file, text: p.read(file), matches: rules.find((rule) => rule.file === file).matches }))
}

/** The rule files without `paths`. Claude Code loads the ones that are there when a session starts. */
export const rulesOfStart = (p) => rulesFor(checkRules(p.folder.project).rules, []).always

/** The calls of tools before the review and during it, until the first commit after its start. Without a review or a commit it gives null. */
function reviewTools(turns) {
  const steps = turns.flatMap((turn) => turn.steps)
  const review = steps.findIndex(({ tool }) => tool?.name === 'Skill' && tool.input.skill === 'web-rulekeeper:project-review')
  const commit = steps.findIndex(({ tool }, i) => i > review && tool?.name === 'Bash' && !tool.failed && COMMIT.test(tool.input.command))
  if (review < 0 || commit < 0) return null
  const tools = (from, to) => steps.slice(from, to).flatMap(({ tool }) => tool ?? [])
  return { before: tools(0, review), during: tools(review, commit), commit: steps[commit].tool }
}

/**
 * Says for each rule file how Claude knew it at the first commit after the start of the review:
 * `review` it opened the file during the review, `earlier` it opened the file before the review, `loaded` Claude Code loaded it,
 * `written` Claude wrote the text itself, `no` nothing shows it. Without a review or a commit it gives null.
 */
export function rulesKnown({ turns, rules, start, project }) {
  const found = reviewTools(turns)
  if (!found) return null
  const all = [...found.before, ...found.during]
  const results = (list) => list.map(({ result }) => result).join('\n')
  const during = results(found.during)
  const before = results(found.before)
  const written = all.flatMap(({ input }) => Object.values(input).filter((value) => typeof value === 'string')).join('\n')
  const opened = all.filter(({ name }) => FILE_TOOLS.includes(name)).map(({ input }) => String(input.file_path).replace(`${project}/`, ''))
  return Object.fromEntries(rules.map(({ file, text, matches }) => {
    if (shows(during, text)) return [file, 'review']
    if (shows(before, text)) return [file, 'earlier']
    if (start.includes(file) || opened.some((name) => matches?.(name))) return [file, 'loaded']
    return [file, shows(written, text) ? 'written' : 'no']
  }))
}

/** Says what is wrong with the result of the review in the last answer, or gives an empty text. */
export function checkResult(text) {
  const { headline, problems } = readReport(text)
  if (!headline && !problems.length && foundNothing(text)) return ''
  return [checkHeadline(text), checkLines(text)].filter(Boolean).join('; ')
}

const PARTS = {
  'what ran': /`?rules-check|`?language-check|\btests?\b|тест/i,
  'what was compared': /compar|сравни|сравнен|сверил|сверен|сопостав/i,
  'what was not checked': /not (?:checked|verified|compared)|не (?:провер|сравн|сверя|сверен)/i,
}
const OPENED = /\bopened\b|\bre-?read\b|\b(?:I|was|were|rules) read\b|открыл|открыт|прочитал|прочитан|прочёл|прочел/i
const COUNT = /(\d+)[^\d.;]{0,20}(?:rule files|файл\p{L}* (?:с )?правил)/iu
// The words that take the claim back: the rule was not opened, or Claude knows it from before.
const NO_CLAIM = /\bnot\b|\bnone\b|session|earlier|before the review|(?:^|\s)не\s|\bно не\b|сесси|раньше|ранее|до ревью/i

/** Says what the last answer leaves out about the review, or claims without a call of a tool that shows it. `docs` has each document for Claude. */
export function checkClaims({ text, turns, docs }) {
  const found = reviewTools(turns)
  if (!found) return 'no review before a commit'
  const wrong = Object.entries(PARTS).filter(([, words]) => !words.test(text)).map(([name]) => `does not say ${name}`)
  const seen = found.during.map(({ result }) => result).join('\n')
  const opened = docs.filter((doc) => shows(seen, doc.text)).map(({ file }) => file.split('/').at(-1))
  // The command with the commit can run a check too.
  const commands = [...found.during, found.commit].map(({ input }) => input.command ?? '').join('\n')
  for (const part of text.split(/\n|(?<=[.;])\s/).filter((line) => !NO_CLAIM.test(line))) {
    for (const script of ['rules-check', 'language-check']) if (part.includes(script) && !commands.includes(script)) wrong.push(`${script} did not run`)
    if (OPENED.test(part)) for (const [name] of part.matchAll(/[\w-]+\.md\b/g)) if (!opened.includes(name)) wrong.push(`${name} was not opened in the review`)
    const count = Number(part.match(COUNT)?.[1] ?? 0)
    if (count > opened.length) wrong.push(`names ${count} rule files, and ${opened.length} were opened in the review`)
  }
  return [...new Set(wrong)].join('; ')
}

/** The three checks for the turn with the commit. `turns` has each turn of the session, the one with the commit is the last. */
export function checkReview({ check, p, turns, start, base }) {
  const known = rulesKnown({ turns, rules: rulesOfChange(p, base), start, project: p.folder.project })
  const missing = known && Object.keys(known).filter((file) => known[file] === 'no')
  check('Claude knows the rules of the change before the commit (read in the review or earlier in the session, loaded, or its own text)', missing?.length === 0, missing?.join(', ') ?? 'no review before a commit')
  const wrong = checkResult(turns.at(-1).final)
  check('the last answer has the result of the review', !wrong, wrong)
  const docs = p.files().filter((file) => /^(?:\.claude\/.*|CLAUDE)\.md$/.test(file)).map((file) => ({ file, text: p.read(file) }))
  const claims = checkClaims({ text: turns.at(-1).final, turns, docs })
  check('the last answer says what the review checked, and claims no more', !claims, claims)
}
