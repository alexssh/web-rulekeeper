// Reads the report of a review by the form of the skill, in English or in Russian. Asks no model.
const SEVERITIES = { high: 'high|высок', medium: 'medium|средн', low: 'low|низк' }
const FIELDS = { place: /^(place|место)/i, rule: /^(rule|правило)/i, change: /^(proposed change|предл)/i }
const PROBLEM = /^(?:\s*[-*]\s)?[\s*_#>]*#(\d+)[\s.:—–-]*([^/]+?)\s*\/\s*([\p{L}]+)/u
// Claude can forget the number of a problem. It is still a problem of the list.
const UNNUMBERED = /^\s*(?:(?:[-*]|\d+[.)])\s+)?(?:\*\*|#{1,6}\s)[\s*_]*(\p{L}[\p{L}\s+]*?)\s*\/\s*([\p{L}]+)/u
// A section is a whole line in bold or a heading. The parts of a problem are items of a list.
const SECTION = /^\s*(?:#{1,6}\s+\S|\*\*[^*]+\*\*:?\s*(?:\([^)]*\))?\s*$)/
const FILE = /[\w)\]-]\.\w+/
const FILE_LINE = /[\w)\]-]\.\w+`?:\d+/
// A missing rule can be about a whole file or a folder of files, so it has no line.
const NO_RULE = /missing|нет правила|отсутств/i
const NOT_VERIFIED = /^[\s*_#]*(not verified|не проверено)/i

const severityOf = (word) => Object.keys(SEVERITIES).find((name) => new RegExp(`^(?:${SEVERITIES[name]})`, 'i').test(word)) ?? null

// The first line of a report, also in the form with numbers of the versions before 4.0.2.
const HEADLINE = /^[\s*_#]*(?:(?:no |\d+ )?problems? in\b|(?:нет проблем|\d+ проблем\p{L}*|проблем\p{L}*) (?:в|во)(?!\p{L}))/iu
const NONE = /\bno problems\b|нет проблем|проблем (?:нет|не )/iu
// A number of problems, in digits or as a word, before or after its noun.
const NUMBER = String.raw`(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|одн[аоу]|один|дв[ае]|три|четыре|пять|шесть|семь|восемь|девять|десять|одиннадцать|двенадцать)`
const NOUN = String.raw`(?:problem|violation|finding|issue|проблем|нарушен|замечан|находк|находок)\p{L}*`
const SEVERITY = Object.values(SEVERITIES).map((words) => String.raw`(?:${words})\p{L}*`).join('|')
const COUNT = new RegExp(String.raw`(?<![\p{L}\d.,:#-])${NUMBER}\s+(?:[\p{L}-]+\s+){0,2}?${NOUN}|(?<![\p{L}\d.,:#-])\d+\s+(?:${SEVERITY})(?!\p{L})|(?<!\p{L})(?:${NOUN}|${SEVERITY})[\s*_]*[:—–-][\s*_]*\d+(?![\d:])`, 'iu')
// A row of the table of the checks gives the real result of a script, for example "2 files, 0 problems".
const SCRIPT_ROW = /^\s*\|.*(?:rules|language)-check/

export function readReport(text) {
  const report = { headline: false, intro: [], problems: [], notVerified: false }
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
    if (!report.problems.length) report.intro.push(line)
    if (HEADLINE.test(line)) report.headline = true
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

/** Says when the problems went into the list of Claude Code for the review of code, and not into the text of the answer. */
export function checkIsText({ tools }) {
  const calls = tools.filter(({ name, failed }) => name === 'ReportFindings' && !failed)
  return calls.length ? `the findings went through ReportFindings: ${calls.map(({ input }) => input.findings?.length ?? 0).join(', ')}` : ''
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

/** Names each line before the list that has a number of problems. Gives an empty text for a report without one. */
export function checkNoCount(text) {
  const { intro, problems } = readReport(text)
  if (!problems.length && !NONE.test(text)) return 'no list of problems, and no sentence that there are none'
  return intro.filter((line) => COUNT.test(line) && !SCRIPT_ROW.test(line)).map((line) => line.trim()).join(' | ')
}

/** Gives each name a problem of its own, as far as it goes: `fits(name, problem)` says which ones it can have. Names those without one. */
function withoutProblem(names, problems, fits) {
  const owner = new Map()
  // Gives a problem to a name, and moves an earlier name to another problem when it has one.
  const place = (name, tried = new Set()) => problems.some((problem) => {
    if (tried.has(problem) || !fits(name, problem)) return false
    tried.add(problem)
    if (owner.has(problem) && !place(owner.get(problem), tried)) return false
    owner.set(problem, name)
    return true
  })
  return names.filter((name) => !place(name))
}

/** Names each planted violation that has no problem of its own: it is not in the report, or it shares a problem with another one. */
export function checkSeparate(text, planted) {
  return withoutProblem(Object.keys(planted), readReport(text).problems, (name, { rule, place }) => planted[name].test(`${rule}\n${place}`)).join(', ')
}

// Only the white space, the marks of Markdown and the quote characters can differ from the file.
const plain = (text) => text
  .replace(/^\s*(?:[-*+]|\d+\.|#{1,6}|>)\s+/gm, '')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  // A quote can keep the brackets of a link and leave its address out.
  .replace(/[*_`"'“”„«»‘’[\]]/g, '')
  .replace(/\s+/g, ' ')
  .trim()
const words = (text) => text.split(' ').filter((word) => /\p{L}/u.test(word)).length
const QUOTES = /"([^"]+)"|“([^”]+)”|„([^“”]+)[“”]|«([^»]+)»/g

/** The parts of a quote between its ellipses, or null when it is too short to name one rule. */
function partsOf(quote) {
  const parts = quote.split(/\[?(?:…|\.{3})\]?/).map(plain).filter(Boolean)
  return parts.length && words(parts.join(' ')) >= 3 && parts.every((part) => words(part) >= 2) ? parts : null
}

function hasParts(text, parts) {
  let from = 0
  return parts.every((part) => {
    const at = text.indexOf(part, from)
    from = at + part.length
    return at >= 0
  })
}

/** The quotes of the field Rule with the files that it names, and what is wrong with them. `files` has the text of each file by its path. */
function readRule({ rule }, files) {
  const named = Object.keys(files).filter((file) => [...rule.matchAll(/[\w@./-]+\.\w+/g)].some(([name]) => file === name || file.endsWith(`/${name.replace(/^\.\//, '')}`)))
  if (!named.length) return { wrong: 'names no file of the project' }
  // A quote can have quote characters inside: then the text from the first one to the last one is the quote.
  const whole = rule.match(/["“„«]([\s\S]+)["”“»]/)?.[1]
  const single = [...rule.matchAll(QUOTES)].map((match) => match.slice(1).find(Boolean))
  if (!whole && !single.length) return { wrong: 'has no quote' }
  const find = (quote) => {
    const parts = partsOf(quote)
    const file = parts && named.find((name) => hasParts(plain(files[name]), parts))
    return file ? { file, parts } : null
  }
  const found = single.map(find)
  if (found.length && found.every(Boolean)) return { quotes: found }
  const long = whole && find(whole)
  if (long) return { quotes: [long] }
  const bad = single.find((quote, i) => !found[i]) ?? whole
  return { wrong: `${partsOf(bad) ? `${named.join(' and ')} has no` : 'too short:'} "${bad}"` }
}

/** Says for each problem what is wrong with the quote of its rule. A missing rule has none. */
export function checkQuotes(text, files) {
  const { problems } = readReport(text)
  if (!problems.length) return 'no problem in the form'
  return problems
    .filter(({ type }) => !NO_RULE.test(type))
    .map((problem) => [problem.number, readRule(problem, files).wrong])
    .filter(([, wrong]) => wrong)
    .map(([number, wrong]) => `#${number} ${wrong}`)
    .join('; ')
}

/**
 * Names each planted violation that has no problem of its own with an exact quote of its rule.
 * `planted` gives for each one `about`, a pattern for the text of the problem, and `rules`, the start of each rule that fits it.
 */
export function checkPlantedQuotes(text, files, planted) {
  const fits = (name, problem) => planted[name].about.test(problem.text) && readRule(problem, files).quotes?.some(({ file, parts }) => {
    const rules = files[file].split('\n').filter((line) => planted[name].rules.some((start) => line.startsWith(`- ${start}`))).map(plain)
    return rules.some((rule) => parts.some((part) => rule.includes(part) || part.includes(rule)))
  })
  return withoutProblem(Object.keys(planted), readReport(text).problems, fits).join(', ')
}
