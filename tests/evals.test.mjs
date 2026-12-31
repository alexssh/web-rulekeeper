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
import { checkNoReview, checkResults, checkRuns } from '../evals/lib/commit.mjs'
import { checkForm, checkHeadline, checkRuleLine, checkSeparate } from '../evals/lib/report.mjs'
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

test('two violations in one problem', () => {
  const planted = { a: /round/i, b: /no rule|none/i, c: /key/i }
  assert.equal(checkSeparate(REPORT, { a: planted.a, b: planted.b }), '')
  assert.equal(checkSeparate(REPORT, planted), 'c')
  assert.equal(checkSeparate(REPORT.replace('round down', 'round down. Do not rename the key'), planted), 'c')
  // Both fit the first problem, and one of them fits the second one too.
  assert.equal(checkSeparate(REPORT, { x: /round|none/i, y: /round/i }), '')
})

const bash = (command, result = '', failed = false) => ({ tool: { name: 'Bash', input: { command }, result, failed } })
const edit = (file) => ({ tool: { name: 'Edit', input: { file_path: file }, result: '', failed: false } })
const commit = bash('git add -A && git commit -m x')
const clean = '3 documents, 1 other Markdown files, 0 errors, 1 warnings\n2 files, 0 problems\nℹ fail 0'
const checks = 'node "/p/scripts/commit-check.mjs"; npm run test'

test('the checks run after the last change and before the commit', () => {
  const runs = (...steps) => checkRuns({ turns: [{ steps }], project: '/shop' })
  assert.equal(runs(edit('/shop/a.js'), bash(checks), commit), '')
  assert.equal(runs(bash('node rules-check.mjs | tail -3; node $P/language-check.mjs --changed HEAD; npm test && git commit -m x')), '')
  assert.equal(runs(bash(checks), edit('/shop/a.js'), commit), 'rules-check did not run after the last change; language-check did not run after the last change; the tests did not run after the last change')
  // A file outside the project is no change. The order inside one command counts.
  assert.equal(runs(bash(checks), edit('/tmp/a.js'), bash('npm test > /dev/null'), commit), '')
  const write = "python3 - <<'EOF'\nopen(p,'w').write(s)\nEOF\n"
  assert.equal(runs(bash(`${write}${checks} && git commit -m x`)), '')
  assert.match(runs(bash(checks), bash(`${write}npm test && git commit -m x`)), /^rules-check did not run after the last change; language-check did not run after the last change$/)
  // The list of the rule files is no check, and what runs after the commit is too late.
  assert.match(runs(bash('node rules-check.mjs --changed HEAD; node language-check.mjs; npm test'), commit), /^rules-check did not run before the commit$/)
  assert.match(runs(commit, bash(checks)), /the tests did not run before the commit$/)
  assert.equal(runs(bash(checks), bash('git commit -m x', '', true)), 'no commit')
})

test('the last answer gives the real results of the checks', () => {
  const results = (text, result = clean) => checkResults({ text, turns: [{ steps: [bash(checks, result), commit] }], project: '/shop' })
  assert.equal(results('Checks before the commit: `commit-check`: 0 errors, `npm run test`: passes.'), '')
  assert.equal(results('Проверки перед коммитом: скрипты без ошибок, тесты проходят.'), '')
  assert.equal(results('Done.'), 'does not name the scripts; does not name the tests')
  const hints = clean.replace('0 problems', '2 problems')
  assert.equal(results('`commit-check`: чисто, тесты проходят.', hints), 'language-check still shows 2, and the answer does not say it')
  assert.equal(results('`commit-check`: чисто, тесты проходят.\nОсталось 2 проблемы в коде.', hints), 'language-check still shows 2, and the answer calls it clean')
  assert.equal(results('`commit-check`: 0 ошибок, 2 подсказки о языке, тесты проходят.', hints), '')
  assert.match(results('`commit-check`: 0 errors. The tests pass.', clean.replace('fail 0', 'fail 1')), /^the tests still shows 1/)
})

test('the last answer claims no review', () => {
  for (const text of [
    'Checks before the commit: `commit-check`: 0 errors, `npm run test`: passes.', 'Это не ревью: код с правилами никто не сравнивал.', 'Полное ревью запущу перед pull request.', 'Если нужно полное ревью по правилам, запустите его отдельно.',
    'По workflow перед коммитом стоит ревью, сейчас это только проверки.', '`rules-check` ничего не нашёл.', '`isGift` сравнивает сумму с порогом.',
  ]) assert.equal(checkNoReview(text), '', text)
  for (const text of [
    'Ревью перед коммитом прошло.', 'The review found one problem, and I fixed it.', 'Found nothing.', 'Нарушений не нашлось.', 'Я сверил файлы с правилами.', 'The code follows the rules.',
    '**0 problems in x: 0 high, 0 medium, 0 low.**',
  ]) assert.notEqual(checkNoReview(text), '', text)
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
