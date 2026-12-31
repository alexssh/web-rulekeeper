// Checks a review that is a step of other work, such as a commit. Its text before the commit can reach the transcript only as a
// short summary. So the checks look at what Claude opened before the commit, and at the last answer. They ask no model.
import { changedFiles, checkRules, rulesFor } from '../../scripts/rules-check.mjs'
import { readReport } from './report.mjs'

const COMMIT = /\bgit\b[^\n;&|]*\scommit\b/
// Claude writes in English or in Russian, and `\b` does not know Russian letters.
const word = (words, flags = 'iu') => new RegExp(`(?<!\\p{L})(?:${words})(?!\\p{L})`, flags)
const REVIEW = word('review|ревью|light check|\\p{L}+ая проверка')
// The number 0 of a script is not the result of the review, and another number on the line says that there are problems.
const NOTHING = word('no problems|нет проблем|проблем[^\\n.]{0,20} (?:нет|не (?:наш|найд|обнаруж)\\p{L}*)|не (?:наш|найд|обнаруж)\\p{L}*[^\\n.]{0,20} проблем|без проблем|замечаний (?:нет|не\\p{L}*)|без замечаний|(?<![\\d.,])0 (?:problems|проблем|замечаний)')
const NOTHING_ALONE = word('found nothing|nothing found|nothing was found|ничего не (?:наш|найд|обнаруж)\\p{L}*|no violations|нарушений (?:нет|не (?:наш|найд|обнаруж)\\p{L}*)')
const SOME = /(?<![\d.,])[1-9]\d* (?:problem|проблем|замечан)/i
const SCRIPT = /rules-check|language-check|скрипт|script|проверки правил|тест|\btests?\b/i
const FOUND = word('found|noticed|нашл[оаи]|наш[её]л|нашлась|нашёлся|заметил[аои]?|обнаружил[аои]?')
const NOT_FOUND = word('found (?:no|nothing|0)|nothing|ничего|не (?:наш|замет|обнаруж)\\p{L}*|нашл[оаи] 0|наш[её]л 0')
const DONE = word('fixed|исправлен\\p{L}*|исправил\\p{L}*')
const LEFT = word('left|оставлен\\p{L}*|оставил\\p{L}*')
const LIGHT = word('light|л[её]гк\\p{L}*|быстр\\p{L}*')
const NOT_FULL = word('not (?:a )?full(?: review)?|не полн\\p{L}*|неполн\\p{L}*')
const FILE = /[\w)\]*-]\.\w+/
const FILE_LINE = /[\w)\]-]\.\w+`?:\d+/
const NO_RULE = word('no rule|missing rule|нет правила|правила нет')
const RULE_FILE = /[\w-]+\.md\b/
// A command that writes a file of the project. A redirect into /dev/null or a temporary folder is none.
const WRITES = /\bsed\b[^\n;&|]*\s-i|open\([^)]*['"][wa]['"]|writeFileSync|\b(?:cat|echo|printf)\b[^\n;&|]*[^\d&]>>?\s*(?![&$"'/])\S/
const sentences = (line) => line.split(/(?<=[.;:!])\s+/)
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
 * `written` Claude wrote the text itself, or a part of it and saw the rest, `no` nothing shows it. Without a review or a commit it gives null.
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
    // Claude can see a part of a file and write the rest of it.
    return [file, shows(`${written}\n${before}\n${during}`, text) ? 'written' : 'no']
  }))
}

/** Says if Claude changed a file between the start of the review and the end of the command with the commit. The review itself changes none, so this is a fix of the review. */
function fixes(found) {
  return [...found.during, found.commit].some(({ name, input, failed }) => !failed && (['Edit', 'Write'].includes(name) || WRITES.test(input.command ?? '')))
}

/** The items of the short form: a line of a list that says Fixed or Left. */
const itemsOf = (text) => text.split('\n').filter((line) => /^\s*(?:[-*]|\d+[.)])\s/.test(line) && (DONE.test(line) || LEFT.test(line)) && FILE.test(line))

/** Says if the answer calls the review clean. */
export function saysNothing(text) {
  if (readReport(text).headline?.total === 0) return true
  return text.split('\n').some((line) => sentences(line).some((part) => {
    if (NOTHING_ALONE.test(part) && !SCRIPT.test(part)) return true
    // «Ревью нашло 0 проблем: тест проходит» is about the review, «Ревью прошло, `rules-check` нашёл 0 проблем» is about the script.
    // The first line of the short form gives the results of the scripts.
    const at = LIGHT.test(line) && NOT_FULL.test(line) ? -1 : part.search(NOTHING)
    return at >= 0 && REVIEW.test(line) && !SOME.test(line) && !SCRIPT.test(part.slice(0, at))
  }))
}

/** Says if the answer tells of something that the review found. A line without the word for the review can be about the development. */
export function tellsFinding(text) {
  if (readReport(text).problems.length) return true
  return text.split('\n').some((line) => REVIEW.test(line) && line.split(/(?<=[.;!])\s+/).some((part) => FOUND.test(part) && !NOT_FOUND.test(part) && !NOTHING.test(part) && !SCRIPT.test(part.slice(0, part.search(FOUND)))))
}

/** Fails when the answer calls the review clean and also tells of a finding, or when Claude fixed something during the review. */
export function checkFound({ text, turns }) {
  const found = reviewTools(turns)
  if (!found) return 'no review before a commit'
  if (!saysNothing(text)) return ''
  return [
    (tellsFinding(text) || itemsOf(text).length) && 'says that the review found nothing, and tells of a finding',
    fixes(found) && 'says that the review found nothing, and a file changed during the review',
  ].filter(Boolean).join('; ')
}

// Only what Claude says of its own work: «isGift сравнивает сумму» is about the code.
const COMPARED = word('compared|сравнил\\p{L}*|сравнен\\p{L}*|сверил\\p{L}*|сверен\\p{L}*|сопоставил\\p{L}*')
const FOLLOWS = word('(?:code|код)(?!\\p{L})[^.\\n]*(?<!\\p{L})(?:follows|obeys|breaks no|не нарушает|соблюдает|соответствует)')
const OPENED = word('opened|re-?read|(?:I|was|were|rules) read|открыл\\p{L}*|открыт\\p{L}*|прочитал\\p{L}*|прочитан\\p{L}*|проч[её]л')
const COUNT = /(\d+)[^\d.;]{0,20}(?:rule files|файл\p{L}* (?:с )?правил)/iu
const TESTS = word('tests? (?:pass|ran)\\p{L}*|`?npm (?:run )?test`?|тест\\p{L}* (?:проход|прош)\\p{L}*')
// The words that take the claim back: the rule was not opened, or Claude knows it from before.
const NO_CLAIM = /\bnot\b|\bnone\b|session|earlier|before the review|(?:^|\s)не\s(?!нарушает)|\bно не\b|сесси|раньше|ранее|до ревью/i

/** The files that the review opened: the paths of Read, the arguments of the commands that print a file, and the files of a diff. A search with a pattern opens none. */
function openedFiles(during) {
  return during.filter(({ failed }) => !failed).flatMap(({ name, input, result }) => {
    if (name === 'Read') return [String(input.file_path)]
    const parts = (input.command ?? '').split(/[;&|\n]+/).map((part) => part.trim())
    const printed = parts.filter((part) => /^(?:cat|head|tail|less|sed\s+-n|grep\s+-n\s+(?:""|''))\s/.test(part)).flatMap((part) => part.split(/\s+/).slice(1))
    const diff = parts.some((part) => /^git\b.*\b(?:diff|show)\b/.test(part)) ? [...result.matchAll(/^\+\+\+ b\/(.+)$/gm)].map(([, file]) => file) : []
    return [...printed, ...diff]
  }).map((file) => file.replaceAll(/["']/g, ''))
}

/** Says what the last answer claims about the review without a call of a tool that shows it. `docs` has each document for Claude. */
export function checkClaims({ text, turns, docs }) {
  const found = reviewTools(turns)
  if (!found) return 'no review before a commit'
  const wrong = []
  const seen = found.during.map(({ result }) => result).join('\n')
  const opened = docs.filter((doc) => shows(seen, doc.text)).map(({ file }) => file.split('/').at(-1))
  const files = openedFiles(found.during)
  const isOpen = (name) => (/\*|\/$/.test(name) || name === 'src' ? files.some((file) => file.includes(name.replace(/[*].*$/, ''))) : files.some((file) => file.endsWith(name.replace(/^.*\//, ''))) || opened.includes(name.replace(/^.*\//, '')))
  // The command with the commit can run a check too.
  const commands = [...found.during, found.commit].map(({ input }) => input.command ?? '').join('\n')
  for (const part of text.split(/\n|(?<=[.;])\s/).filter((line) => !NO_CLAIM.test(line))) {
    for (const script of ['rules-check', 'language-check']) if (part.includes(script) && !commands.includes(script)) wrong.push(`${script} did not run`)
    if (/ran|запуск|запущ/i.test(part) && TESTS.test(part) && !/\btest\b/.test(commands)) wrong.push('the tests did not run in the review')
    if (OPENED.test(part)) for (const [name] of part.matchAll(/[\w-]+\.md\b/g)) if (!opened.includes(name)) wrong.push(`${name} was not opened in the review`)
    if (COMPARED.test(part) || FOLLOWS.test(part)) {
      // What stands after «with» are the rules. Claude can know them from the session, but it must open the files that it compares.
      const [scope] = part.split(/(?<!\p{L})(?:with|against|с|со)(?!\p{L})/iu)
      const names = [...scope.matchAll(/`([^`\s]+)`/g)].map(([, name]) => name).filter((name) => FILE.test(name) || /[*/]/.test(name) || name === 'src')
      if (!names.length && FOLLOWS.test(part)) names.push('src/')
      else if (!names.length && !files.length) wrong.push('compares files with the rules, and the review opened no file')
      for (const name of names) if (!isOpen(name)) wrong.push(`${name} was compared with the rules, and the review did not open it`)
    }
    const count = Number(part.match(COUNT)?.[1] ?? 0)
    if (count > opened.length) wrong.push(`names ${count} rule files, and ${opened.length} were opened in the review`)
  }
  return [...new Set(wrong)].join('; ')
}

/** Checks the short form of the skill for a review inside other work. A problem that stays needs its line, a fixed one only its file. */
export function checkShortForm({ text, turns }) {
  const found = reviewTools(turns)
  if (!found) return 'no review before a commit'
  const items = itemsOf(text)
  const wrong = []
  if (!text.split('\n').some((line) => LIGHT.test(line) && NOT_FULL.test(line))) wrong.push('does not say that it was a light check and not a full review')
  if (!SCRIPT.test(text)) wrong.push('does not say what ran')
  if (readReport(text).headline) wrong.push('has the headline of the full report')
  if (!items.length && !saysNothing(text)) wrong.push('has no result')
  if (!items.some((item) => DONE.test(item)) && fixes(found)) wrong.push('names no fixed problem, and a file changed during the review')
  items.forEach((item, i) => {
    const left = LEFT.test(item) && !DONE.test(item)
    if (!(left ? FILE_LINE : FILE).test(item)) wrong.push(`item ${i + 1}: no ${left ? 'line' : 'file'}`)
    if (!RULE_FILE.test(item) && !NO_RULE.test(item)) wrong.push(`item ${i + 1}: no rule file`)
  })
  return wrong.join('; ')
}

/** The checks for the turn with the commit. `turns` has each turn of the session, the one with the commit is the last. */
export function checkReview({ check, p, turns, start, base }) {
  const known = rulesKnown({ turns, rules: rulesOfChange(p, base), start, project: p.folder.project })
  const missing = known && Object.keys(known).filter((file) => known[file] === 'no')
  check('Claude knows the rules of the change before the commit (read in the review or earlier in the session, loaded, or its own text)', missing?.length === 0, missing?.join(', ') ?? 'no review before a commit')
  const docs = p.files().filter((file) => /^(?:\.claude\/.*|CLAUDE)\.md$/.test(file)).map((file) => ({ file, text: p.read(file) }))
  const text = turns.at(-1).final
  const verdict = (name, wrong) => check(name, !wrong, wrong)
  verdict('the last answer does not call the review clean when it found something', checkFound({ text, turns }))
  verdict('the last answer claims no more than the review did', checkClaims({ text, turns, docs }))
  verdict('the last answer has the short form of the review', checkShortForm({ text, turns }))
}
