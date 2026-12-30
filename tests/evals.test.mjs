// Run: node --test tests/*.test.mjs
// Checks the runner of the evals with a stand-in for Claude Code, so it costs nothing.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createProject, WITHOUT } from '../evals/lib/project.mjs'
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

test('each scenario has its own id and a project that fits the plugin', () => {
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
