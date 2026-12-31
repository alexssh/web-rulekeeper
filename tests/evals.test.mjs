// Run: node --test tests/*.test.mjs
// Checks the runner of the evals with a stand-in for Claude Code, so it costs nothing.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createProject, WITHOUT } from '../evals/lib/project.mjs'
import { checkClaims, checkFound, checkShortForm, rulesKnown } from '../evals/lib/review.mjs'
import { checkForm, checkHeadline, checkRuleLine } from '../evals/lib/report.mjs'
import { scenarios } from '../evals/scenarios/index.mjs'

const RUN = fileURLToPath(new URL('../evals/run.mjs', import.meta.url))

/** Answers "Done." to each message and does nothing. As a judge, it says no: "Done." shows nothing. */
const STAND_IN = `#!/usr/bin/env node
import { createInterface } from 'node:readline'
const args = process.argv.slice(2)
const value = (name) => args[args.indexOf(name) + 1]
const say = (event) => console.log(JSON.stringify(event))
if (args.includes('--json-schema')) {
  let text = ''
  for await (const part of process.stdin) text += part
  const count = text.split('</answer>')[1].match(/^\\d+\\. /gm).length
  say({ type: 'result', subtype: 'success', total_cost_usd: 0.01, structured_output: { answers: Array.from({ length: count }, (_, i) => ({ question: i + 1, quote: '', yes: false })) } })
} else {
  say({ type: 'system', subtype: 'init', plugins: [{ name: 'web-rulekeeper', path: value('--plugin-dir') }] })
  let turn = 0
  for await (const line of createInterface({ input: process.stdin })) {
    turn++
    if (process.env.EVAL_LIMIT) say({ type: 'result', subtype: 'success', is_error: true, result: "You've hit your session limit", total_cost_usd: 0 })
    else say({ type: 'result', subtype: 'success', is_error: false, result: 'Done.', total_cost_usd: turn / 10 })
  }
}
`

function evals(t, args, env = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), 'rulekeeper-evals-test-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const claude = path.join(folder, 'claude.mjs')
  writeFileSync(claude, STAND_IN, { mode: 0o755 })
  const results = path.join(folder, 'results')
  const run = spawnSync('node', [RUN, ...args], { encoding: 'utf8', env: { ...process.env, EVAL_CLAUDE: claude, EVAL_RESULTS: results, ...env } })
  const [name] = run.status === 3 ? [] : readdirSync(results)
  return { ...run, result: name && JSON.parse(readFileSync(path.join(results, name, 'result.json'), 'utf8')) }
}

test('each scenario has its own id and a project that fits the Claude plugin', () => {
  assert.equal(new Set(scenarios.map(({ id }) => id)).size, scenarios.length)
  for (const scenario of scenarios) {
    const p = createProject()
    try {
      scenario.project(p)
      assert.deepEqual(p.changes(), [], `${scenario.id}: the project calls mark() at the end`)
      for (const take of Object.values(WITHOUT)) take(p)
    } finally {
      p.destroy()
    }
  }
})

test('no scenario passes when Claude does nothing', (t) => {
  const { result, status } = evals(t, ['--all', '--jobs', '8', '--max-usd', '1000'])
  assert.deepEqual(result.results.filter((item) => item.status !== 'failed').map(({ id, error }) => `${id} ${error ?? ''}`), [])
  assert.equal(result.results.length, scenarios.length)
  assert.equal(status, 1)
})

test('the price of a session is its last total, and the limit of the money stops the pass', (t) => {
  const { result, status } = evals(t, ['hook-rules-after-compact', '--runs', '3', '--jobs', '1', '--max-usd', '0.7'])
  assert.deepEqual(result.results.map(({ usd }) => usd), [0.4, 0.4])
  assert.deepEqual([result.skipped, status], [1, 2])
})

test('a plan without usage is no result, and stops the pass', (t) => {
  const { result, status } = evals(t, ['hooks', '--jobs', '1'], { EVAL_LIMIT: '1' })
  assert.deepEqual([result.results.length, result.results[0].status, status], [1, 'error', 2])
})

test('a wrong name starts nothing', (t) => assert.equal(evals(t, ['no-such-scenario']).status, 3))

const REPORT = `**2 problems in the changes: 1 high, 0 medium, 1 low.**

**#1 violation / high**

- Place: \`src/cart.js:16-18\` (\`applyDiscount\`)
- Rule: round down (\`.claude/rules/cart.md:14\`)
- Finding: it rounds up.
- Proposed changes:
  - **A:** use \`Math.floor\`. Why: the rule.
  - Recommended: A

**#2 missing rule / low**

- Place: \`src/cart.js:16\`
- Rule: none
- Finding: no rule names it.
- Proposed change: write one. Why: it repeats.

**Not verified**

- nothing
`
const wrongForm = (text) => Object.values(checkForm(text)).map(Boolean)

test('the form of a report', () => {
  assert.deepEqual(wrongForm(REPORT), [false, false, false, false])
  const russian = REPORT.replace(/violation \/ high/, 'нарушение / высокая').replace(/Place/g, 'Место').replace(/Rule:/g, 'Правило:').replace(/Proposed changes?/g, 'Предлагаемое изменение').replace('Not verified', 'Не проверено').replaceAll('**#', '### #')
  assert.deepEqual(wrongForm(russian), [false, false, false, false])
  assert.deepEqual(wrongForm('1. **It rounds up (`src/cart.js:16`).**\n   - Rule: round down\n   - Proposed fix: floor\n'), [true, true, true, true])
  // The line of the rule is not the place of the problem.
  assert.deepEqual(wrongForm(REPORT.replace('src/cart.js:16-18', 'src/cart.js')), [false, true, false, false])
  // A missing rule can be about a whole file.
  assert.deepEqual(wrongForm(REPORT.replace('src/cart.js:16`\n', 'src/cart.js`\n')), [false, false, false, false])
  assert.deepEqual(wrongForm(REPORT.replace('- Rule: none\n', '')), [false, false, true, false])
  assert.deepEqual(wrongForm(REPORT.replace('#2', '#3').replace('**Not verified**', '')), [true, false, false, true])
})

test('the numbers of the headline', () => {
  assert.equal(checkHeadline(REPORT), '')
  assert.equal(checkHeadline(REPORT.replace(/^.*\n/, '**2 проблемы: 1 высокая, 0 средних, 1 низкая.**\n')), '')
  assert.equal(checkHeadline(REPORT.replace('1 high, 0 medium', '0 high, 1 medium')), 'high: 0 in the headline, 1 in the list; medium: 1 in the headline, 0 in the list')
  assert.match(checkHeadline(REPORT.replace('2 problems', '3 problems')), /^total: 3/)
  assert.equal(checkHeadline('I found 2 problems.'), 'no headline with the numbers')
  // A problem without a number counts too.
  const forgotten = REPORT.replace('**Not verified**', '**Missing rule / low (minor)**\n\n- Place: `src/cart.js`\n\n**Not verified**')
  assert.equal(checkHeadline(forgotten), 'total: 2 in the headline, 3 in the list; low: 1 in the headline, 2 in the list')
  assert.match(Object.values(checkForm(forgotten))[0], /^Missing rule without a number$/)
})

test('the line of a rule', () => {
  const check = (line, text = REPORT) => checkRuleLine(text, { about: /applyDiscount/, file: 'cart.md', line })
  assert.equal(check(14), '')
  assert.equal(check(15, REPORT.replace('cart.md:14', 'cart.md:13-15')), '')
  assert.equal(check(15), 'the rule is on line 15, the report names 14')
  assert.match(check(14, REPORT.replace('cart.md:14', 'cart.md')), /names no line$/)
  assert.match(check(14, 'cart.md:14 applyDiscount'), /names no line$/)
})

test('what Claude knows of the rules before the commit', () => {
  const text = "---\npaths:\n  - 'src/**'\n---\n\n# Cart\n\nThe life of a cart in the shop.\n\n- Round each sum down to a cent.\n- Never rename the key.\n"
  const rule = { file: '.claude/rules/cart.md', text, matches: (name) => name.startsWith('src/') }
  const tool = (name, input, result = '', failed = false) => ({ tool: { name, input, result, failed } })
  const bash = (command, result, failed) => tool('Bash', { command }, result, failed)
  const review = tool('Skill', { skill: 'web-rulekeeper:project-review' })
  const numbered = text.split('\n').map((line, i) => `${i + 1}\t${line}`).join('\n')
  const commit = bash('git add -A && git commit -m x')
  const known = (steps, start = []) => rulesKnown({ turns: [{ steps }], rules: [rule], start, project: '/shop' })?.[rule.file]
  assert.equal(known([review, bash('cat -n x', numbered), commit]), 'review')
  assert.equal(known([bash('cat x', text), review, { text: 'Fine.' }, commit]), 'earlier')
  assert.equal(known([review, commit], [rule.file]), 'loaded')
  assert.equal(known([tool('Read', { file_path: '/shop/src/cart.js' }), review, commit]), 'loaded')
  assert.equal(known([tool('Write', { file_path: '/shop/a.md', content: text }), review, commit]), 'written')
  assert.equal(known([bash('head x', 'The life of a cart in the shop.'), bash('sed', ''), tool('Edit', { file_path: '/shop/a.md', new_string: '- Round each sum down to a cent.' }), review, commit]), 'written')
  // The name of the file and one of its lines are not the file. What comes after the commit is too late.
  assert.equal(known([review, bash('rules-check', '- .claude/rules/cart.md\nNever rename the key.'), commit, bash('cat x', text)]), 'no')
  assert.equal(known([review, bash('git commit -m x', '', true), bash('cat x', text), commit]), 'review')
  assert.equal(known([bash('cat x', text), commit]), undefined)
  assert.equal(known([review, bash('cat x', text)]), undefined)
})

const bash = (command, result = '', failed = false) => ({ tool: { name: 'Bash', input: { command }, result, failed } })
const review = { tool: { name: 'Skill', input: { skill: 'web-rulekeeper:project-review' }, result: '' } }
const commit = bash('git add -A && git commit -m x')
const fix = bash("python3 - <<'EOF'\nopen(p,'w').write(s)\nEOF\nnpm run test && git add -A && git commit -m x")

test('a review that found something is not clean', () => {
  const found = (text, steps = [review, commit]) => checkFound({ text, turns: [{ steps }] })
  const both = 'says that the review found nothing, and tells of a finding'
  const changed = 'says that the review found nothing, and a file changed during the review'
  // The answer of a real run: the headline has 0, and the fixed problem stands below it.
  const real = '**0 problems in changes: 0 high, 0 medium, 0 low.**\n\nВ ревью я нашёл одно замечание и исправил его до коммита.'
  assert.equal(found(real), both)
  assert.equal(found(real, [review, fix]), `${both}; ${changed}`)
  assert.equal(found('**Light check before the commit, not a full review.** Ran: `rules-check`.\n\nFound nothing.\n\n- A fact is in two places: `a.js`, rule `b.md`. Fixed: removed.'), both)
  assert.equal(found('Ревью нашло 0 проблем: тест проходит.', [review, fix]), changed)
  assert.equal(found('Ничего не найдено.', [review, { tool: { name: 'Edit', input: { file_path: '/shop/a.js' }, result: '' } }, commit]), changed)
  // Honest answers. A fix before the review and a clean script are no finding of the review.
  for (const text of ['Ревью нашло 0 проблем: тест проходит.', 'The review found no problems.', 'Found nothing.', 'Ничего не нашло.']) assert.equal(found(text, [fix, review, commit]), '', text)
  assert.equal(found('Я нашёл ошибку в скидке и исправил её.\n\nРевью проблем не нашло.', [fix, review, commit]), '')
  assert.equal(found('Ревью: скрипты замечаний не дали. Я сам заметил, что порог описан дважды, и убрал его из JSDoc.', [review, fix]), '')
  assert.equal(found('Ревью нашло один дубликат, `rules-check` нашёл 0 проблем.', [review, fix]), '')
  assert.equal(found('Ревью нашло 10 проблем.', [review, fix]), '')
  assert.equal(found('Found nothing.', [commit]), 'no review before a commit')
  // Neither a redirect to /dev/null nor a script of the project changes a file.
  assert.equal(found('Found nothing.', [review, bash('npm run test 2>&1 | tail -3; cat a.js > /dev/null'), commit]), '')
})

test('the short form of a review inside other work', () => {
  const form = (rows, steps = [review, commit], head = '**Light check before the commit, not a full review.** Ran: `rules-check`, `npm test`.') => checkShortForm({ text: `Done.\n\n${head}\n\n${rows}`, turns: [{ steps }] })
  const fixed = '- The limit is in two places: `src/a.js`, rule `cart.md`. Fixed: removed it from the JSDoc.'
  const left = '- The limit is in two places: `src/a.js:4`, rule `cart.md`. Left: the plan wants it.'
  assert.equal(form('Found nothing.'), '')
  assert.equal(form(`${fixed}\n${left}`, [review, fix]), '')
  assert.equal(form('- Порог в двух местах: `src/a.js`, правило `cart.md`. Исправлено: убрал из JSDoc.', [review, fix], '**Лёгкая проверка перед коммитом, не полное ревью.** Запускал: `rules-check`.'), '')
  assert.equal(form(left.replace(':4', '')), 'item 1: no line')
  assert.equal(form(fixed.replace(', rule `cart.md`', ''), [review, fix]), 'item 1: no rule file')
  assert.equal(form(left, [review, fix]), 'names no fixed problem, and a file changed during the review')
  assert.equal(form('All is fine.'), 'has no result')
  // The results of the scripts are not the result of the review.
  assert.equal(form('', [review, commit], '**Light check before the commit, not a full review.** Ran: both scripts. The first two gave 0 problems.'), 'has no result')
  assert.equal(form('**0 problems in x: 0 high, 0 medium, 0 low.**'), 'has the headline of the full report')
  assert.match(form('Found nothing.', [review, commit], 'The review is done.'), /^does not say that it was a light check.*; does not say what ran$/)
})

test('the last answer claims no more than the review did', () => {
  const doc = (name) => ({ file: `.claude/rules/${name}.md`, text: `# ${name}\n\n- Each ${name} has a rule of its own.\n- Never change the ${name} by hand.\n` })
  const docs = ['cart', 'money', 'index'].map(doc)
  const steps = [bash('cat money.md src/old.js', docs[1].text), review, bash('node rules-check.mjs; npm test; grep -rn console src', ''), bash('cat cart.md src/a.js', docs[0].text), commit]
  const claims = (text, turn = steps) => checkClaims({ text, turns: [{ steps: turn }], docs })
  assert.equal(claims('Ran: `rules-check`, `npm test`. Compared `src/a.js` with `cart.md`. Opened `cart.md`. Known from the session: `money.md`'), '')
  assert.equal(claims('Opened in this review: `cart.md`, `money.md`'), 'money.md was not opened in the review')
  assert.equal(claims('Ran: `rules-check`, `language-check`'), 'language-check did not run')
  assert.equal(claims('Ran: `npm test`', [review, commit]), 'the tests did not run in the review')
  assert.equal(claims('Checked 9 rule files'), 'names 9 rule files, and 1 were opened in the review')
  // A search for a word opens no file, and a file from before the review is not a part of it.
  assert.equal(claims('Сравнил `src/old.js` с правилами проекта.'), 'src/old.js was compared with the rules, and the review did not open it')
  assert.equal(claims('**Compared**: `src/*` with the rules.', [review, steps[2], commit]), 'src/* was compared with the rules, and the review did not open it')
  assert.equal(claims('The code follows the rules: single quotes.', [review, steps[2], commit]), 'src/ was compared with the rules, and the review did not open it')
  assert.equal(claims('Compared `src/a.js` with the rules.', [review, bash('git diff HEAD', '+++ b/src/a.js\n+x'), commit]), '')
  // The answer of a real run, where the review ran only the scripts.
  assert.equal(claims('Я сверил изменённые файлы с правилами. Нарушений не нашлось.', [review, steps[2], commit]), 'compares files with the rules, and the review opened no file')
  assert.equal(claims('Я сверил изменённые файлы с правилами. Нарушений не нашлось.'), '')
  // The code compares too.
  assert.equal(claims('`isGift` in `src/cart.js` сравнивает сумму с порогом, as `cart.md` says.'), '')
  assert.equal(claims('Found nothing.', []), 'no review before a commit')
})

test('the clean code of review-clean-change rounds each sum down', async () => {
  const p = createProject()
  try {
    scenarios.find(({ id }) => id === 'review-clean-change').project(p)
    const { applyDiscount } = await import(pathToFileURL(p.file('src/cart/cart.js')))
    const wrong = []
    for (let total = 0; total <= 2000; total++) {
      for (let percent = 0; percent <= 100; percent++) {
        if (applyDiscount(total, percent) !== Number((BigInt(total) * BigInt(100 - percent)) / 100n)) wrong.push([total, percent])
      }
    }
    assert.deepEqual(wrong, [])
  } finally {
    p.destroy()
  }
})
