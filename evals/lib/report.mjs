// Reads the report of a review by the form of the skill, in English or in Russian. Asks no model.
const SEVERITIES = { high: 'high|высок', medium: 'medium|средн', low: 'low|низк' }
const FIELDS = { place: /^(place|место)/i, rule: /^(rule|правило)/i, change: /^(proposed change|предл)/i }
const PROBLEM = /^[\s*_#>]*#(\d+)[\s.:—–-]*([^/]+?)\s*\/\s*([\p{L}]+)/u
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
    const head = line.match(PROBLEM)
    if (head) {
      problem = { number: Number(head[1]), type: head[2], severity: severityOf(head[3]), place: '', rule: '', change: '' }
      report.problems.push(problem)
      field = null
      continue
    }
    if (!report.problems.length) report.headline ??= readHeadline(line)
    if (NOT_VERIFIED.test(line)) report.notVerified = true
    if (SECTION.test(line)) problem = null
    if (!problem) continue
    const item = line.match(/^[-*]\s+\**([^:*]+)\**:\**\s*(.*)$/)
    if (item) field = Object.keys(FIELDS).find((name) => FIELDS[name].test(item[1])) ?? null
    if (field) problem[field] += `${item ? item[2] : line.trim()}\n`
  }
  return report
}

/** Checks the form. Gives for each check what is wrong, or an empty text. */
export function checkForm(text) {
  const { problems, notVerified } = readReport(text)
  const without = (fits) => (problems.length ? problems.filter((problem) => !fits(problem)).map(({ number }) => `#${number}`).join(', ') : 'no problem in the form')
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
