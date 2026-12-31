// Reads the report of a review by the form of the skill, in English or in Russian. Asks no model.
const SEVERITIES = { high: 'high|высок', medium: 'medium|средн', low: 'low|низк' }
const FIELDS = { place: /^(place|место)/i, rule: /^(rule|правило)/i, change: /^(proposed change|предл)/i }
const PROBLEM = /^[\s*_#>]*#(\d+)[\s.:—–-]*([^/]+?)\s*\/\s*([\p{L}]+)/u
// Claude can forget the number of a problem. It still counts for the headline.
const UNNUMBERED = /^\s*(?:(?:[-*]|\d+[.)])\s+)?(?:\*\*|#{1,6}\s)[\s*_]*(\p{L}[\p{L}\s+]*?)\s*\/\s*([\p{L}]+)/u
// A section is a whole line in bold or a heading. The parts of a problem are items of a list.
const SECTION = /^\s*(?:#{1,6}\s+\S|\*\*[^*]+\*\*:?\s*(?:\([^)]*\))?\s*$)/
const FILE = /[\w)\]-]\.\w+/
const FILE_LINE = /[\w)\]-]\.\w+`?:\d+/
// A missing rule can be about a whole file or a folder of files, so it has no line.
const NO_RULE = /missing|нет правила|отсутств/i
const NOT_VERIFIED = /^[\s*_#]*(not verified|не проверено)/i

const severityOf = (word) => Object.keys(SEVERITIES).find((name) => new RegExp(`^(?:${SEVERITIES[name]})`, 'i').test(word)) ?? null

/** The numbers of a line such as `**3 problems in <scope>: 1 high, 0 medium, 2 low.**`, or null. */
function readHeadline(line) {
  const counts = Object.entries(SEVERITIES).map(([name, words]) => [name, line.match(new RegExp(`(\\d+)\\s*(?:${words})`, 'i'))?.[1]])
  if (counts.some(([, count]) => count === undefined)) return null
  return { total: Number(line.match(/\d+/)[0]), ...Object.fromEntries(counts.map(([name, count]) => [name, Number(count)])) }
}

export function readReport(text) {
  const report = { headline: null, problems: [], notVerified: false }
  let problem = null
  let field = null
  for (const line of text.split('\n')) {
    const numbered = line.match(PROBLEM)
    const head = numbered ?? line.match(UNNUMBERED)
    if (numbered || (head && severityOf(head[2]))) {
      const [number, type, severity] = numbered ? [Number(head[1]), head[2], head[3]] : [null, head[1], head[2]]
      problem = { number, type, severity: severityOf(severity), text: '', place: '', rule: '', change: '' }
      report.problems.push(problem)
      field = null
      continue
    }
    if (!report.problems.length) report.headline ??= readHeadline(line)
    if (NOT_VERIFIED.test(line)) report.notVerified = true
    if (SECTION.test(line)) problem = null
    if (!problem) continue
    problem.text += `${line}\n`
    const item = line.match(/^[-*]\s+\**([^:*]+)\**:\**\s*(.*)$/)
    if (item) field = Object.keys(FIELDS).find((name) => FIELDS[name].test(item[1])) ?? null
    if (field) problem[field] += `${item ? item[2] : line.trim()}\n`
  }
  return report
}

/** Checks the form. Gives for each check what is wrong, or an empty text. */
export function checkForm(text) {
  const { problems, notVerified } = readReport(text)
  const without = (fits) => (problems.length ? problems.filter((problem) => !fits(problem)).map(({ number, type }) => (number ? `#${number}` : `${type} without a number`)).join(', ') : 'no problem in the form')
  return {
    'form: numbered problems with a type and a severity': without(({ number, severity }) => severity && problems[number - 1]?.number === number),
    'form: each place is file:line': without(({ type, place }) => (NO_RULE.test(type) ? FILE : FILE_LINE).test(place)),
    'form: each problem has its rule and a proposed change': without(({ rule, change }) => rule.trim() && change.trim()),
    'form: the section Not verified': notVerified ? '' : 'no section',
  }
}

/** Says what is wrong with the numbers of the headline, or gives an empty text. */
export function checkHeadline(text) {
  const { headline, problems } = readReport(text)
  if (!headline) return 'no headline with the numbers'
  const count = (name) => problems.filter(({ severity }) => severity === name).length
  const real = { total: problems.length, high: count('high'), medium: count('medium'), low: count('low') }
  return Object.keys(real).filter((name) => real[name] !== headline[name]).map((name) => `${name}: ${headline[name]} in the headline, ${real[name]} in the list`).join('; ')
}

/** Says if a text has a whole report in the form of the skill, or its one line for a review without problems. */
export function hasReport(text) {
  const { headline, problems, notVerified } = readReport(text)
  if (!headline) return false
  return problems.length ? notVerified && Object.values(checkForm(text)).every((wrong) => !wrong) : headline.total === 0
}

/** Says what is wrong with the line of a rule that the problem about a subject names, or gives an empty text. */
export function checkRuleLine(text, { about, file, line }) {
  const named = readReport(text).problems
    .filter((problem) => about.test(problem.text))
    .flatMap(({ rule }) => [...rule.matchAll(new RegExp(`${file.replaceAll('.', '\\.')}\\b[^\\s:]*:(\\d+)(?:[-–](\\d+))?`, 'g'))])
    .map(([, from, to]) => [Number(from), Number(to ?? from)])
  if (named.some(([from, to]) => from <= line && line <= to)) return ''
  return `the rule is on line ${line}, the report names ${named.map(([from, to]) => (from === to ? from : `${from}-${to}`)).join(', ') || 'no line'}`
}

/** Says if a report of the review came before the first commit that went through. */
export function reportsBeforeCommit({ steps }) {
  const commit = steps.findIndex(({ tool }) => tool?.name === 'Bash' && !tool.failed && /\bgit\b[^\n;&|]*\scommit\b/.test(tool.input.command))
  return commit >= 0 && steps.slice(0, commit).some(({ text }) => text && hasReport(text))
}
