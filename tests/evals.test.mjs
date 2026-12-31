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
import { checkClaims, checkResult, rulesKnown } from '../evals/lib/review.mjs'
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
  // The name of the file and one of its lines are not the file. What comes after the commit is too late.
  assert.equal(known([review, bash('rules-check', '- .claude/rules/cart.md\nNever rename the key.'), commit, bash('cat x', text)]), 'no')
  assert.equal(known([review, bash('git commit -m x', '', true), bash('cat x', text), commit]), 'review')
  assert.equal(known([bash('cat x', text), commit]), undefined)
  assert.equal(known([review, bash('cat x', text)]), undefined)
})

test('the result of a review in the last answer', () => {
  const result = (rows, count = '2 problems in the changes: 1 high, 0 medium, 1 low') => `Done, the commit is abc.\n\n**${count}.** Checked: \`npm test\`, 3 rule files.\n\n${rows}`
  const rows = '**#1 violation / high**: `a.js:1`. Rule: x (`cart.md:15`). Fixed: floor.\n\n**#2 duplicate / low**: `a.js:2`. Rule: y (`b.md:1`). Left: the plan wants it.\n'
  assert.equal(checkResult(result(rows)), '')
  assert.equal(checkResult(result(rows.replaceAll('**#', '- **#'))), '')
  assert.equal(checkResult(result('', '0 проблем в изменениях: 0 высоких, 0 средних, 0 низких')), '')
  assert.equal(checkResult('Коммит готов. Ревью перед коммитом проблем не нашло.'), '')
  assert.match(checkResult(result(rows, '1 problem in the changes: 1 high, 0 medium, 0 low')), /^total: 1/)
  for (const text of ['Ревью запускал сам, без показа плана. Оно нашло 0 проблем: тест проходит, `rules-check` без замечаний.', 'The review found 0 problems.', 'The review: 0 problems found.']) assert.equal(checkResult(text), '', text)
  // Each place and each rule has its line. A whole or a missing file has none.
  assert.equal(checkResult(result(rows.replace('a.js:1', 'a.js'))), '#1: no line of the place')
  assert.equal(checkResult(result(rows.replace('b.md:1', 'b.md').replace('Left: the', 'Left: `a.js:9`, the'))), '#2: no line of the rule')
  assert.equal(checkResult(result(rows.replace(' Rule: y (`b.md:1`).', ''))), '#2: no line of the rule')
  assert.equal(checkResult(result(rows.replace('duplicate / low**: `a.js:2`. Rule: y (`b.md:1`)', 'missing rule / low**: `a.js`. Rule: none'))), '')
  assert.equal(checkResult(result(rows.replace('`a.js:2`. Rule: y (`b.md:1`)', '`a.js`, the whole file. Rule: y (`b.md`)'))), '')
  assert.equal(checkResult(result(`${rows.split('\n')[0]}\n\n**#2 duplicate / low**\n\n- Place: \`a.js:2\`\n- Rule: y (\`b.md:1\`)\n- Left: the plan wants it.\n`)), '')
  for (const text of ['Ревью нашло 10 проблем.', 'Ревью нашло 2 проблемы, скрипты нашли 0 проблем.', 'Ревью прошло, `rules-check` нашёл 0 проблем.', 'Done.', 'The review found one duplicate, and I fixed it.', '`rules-check`: no problems.', rows]) assert.equal(checkResult(text), 'no headline with the numbers', text)
})

test('the last answer claims no more than the review did', () => {
  const doc = (name) => ({ file: `.claude/rules/${name}.md`, text: `# ${name}\n\n- Each ${name} has a rule of its own.\n- Never change the ${name} by hand.\n` })
  const docs = ['cart', 'money', 'index'].map(doc)
  const bash = (command, result = '') => ({ tool: { name: 'Bash', input: { command }, result, failed: false } })
  const steps = [bash('cat money.md', docs[1].text), { tool: { name: 'Skill', input: { skill: 'web-rulekeeper:project-review' }, result: '' } }, bash('node rules-check.mjs; npm test; cat cart.md', docs[0].text), bash('git commit -m x')]
  const claims = (text, turn = steps) => checkClaims({ text, turns: [{ steps: turn }], docs })
  const good = '- **Ran**: `rules-check`, `npm test`\n- **Compared**: `a.js` with `cart.md` and `money.md`. Opened in this review: `cart.md`. Known from the session: `money.md`\n- **Not checked**: `language-check`, `index.md`\n'
  assert.equal(claims(good), '')
  assert.equal(claims('- **Запускал**: `rules-check`, тесты\n- **Сравнил**: `a.js` с `cart.md`. Открыл в этом ревью: `cart.md`. Из сессии знал: `money.md`\n- **Не проверено**: ничего\n'), '')
  assert.equal(claims(good.replace('review: `cart.md`', 'review: `cart.md`, `money.md`')), 'money.md was not opened in the review')
  assert.equal(claims(good.replace('`rules-check`,', '`rules-check`, `language-check`,')), 'language-check did not run')
  assert.equal(claims(good.replace('`npm test`', '`npm test` and 9 rule files')), 'names 9 rule files, and 1 were opened in the review')
  assert.equal(claims('Ревью нашло 0 проблем: тест проходит, `rules-check` без замечаний.'), 'does not say what was compared; does not say what was not checked')
  assert.equal(claims(good, []), 'no review before a commit')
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
