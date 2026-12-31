#!/usr/bin/env node
// Runs the plugin in real sessions of Claude Code, and grades what it did. It uses the limits of your Claude plan.
//
// Usage: node evals/run.mjs [<id or tag>...] [options]
//
//   --list                      names the scenarios, and starts nothing
//   --all                       runs each scenario. Without it, name at least one id or tag
//   --runs <n>                  runs of each scenario, 1 by default. Use 3 before a release
//   --jobs <n>                  scenarios at the same time, 2 by default
//   --model <name>              the model that works, sonnet by default
//   --judge <name>              the model that grades the texts, sonnet by default
//   --max-usd <n>               starts no new run above this sum of the list prices, 40 by default
//   --without <hooks|skills|agents>
//                               takes a part of the plugin away. A scenario that still passes does not measure this part
//   --keep                      keeps the temporary projects
//
// The results go into evals/results/<time>: a summary, and the whole transcript of each run.
// Exit code: 0 each run passed, 1 a check failed, 2 a run gave no result, 3 the arguments are wrong.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { judge, openSession, RunError } from './lib/claude.mjs'
import { createProject, PLUGIN, WITHOUT } from './lib/project.mjs'
import { scenarios } from './scenarios/index.mjs'

const DEFAULTS = { runs: 1, jobs: 2, model: 'sonnet', judge: 'sonnet', 'max-usd': 40, without: '' }
const FLAGS = ['all', 'list', 'keep']

function fail(message) {
  console.error(message)
  process.exit(3)
}

function readArguments(args) {
  const options = { ...DEFAULTS, names: [] }
  for (let i = 0; i < args.length; i++) {
    const name = args[i].replace(/^--/, '')
    if (name === args[i]) options.names.push(name)
    else if (FLAGS.includes(name)) options[name] = true
    else if (Object.hasOwn(DEFAULTS, name) && args[i + 1]) options[name] = typeof DEFAULTS[name] === 'number' ? Number(args[++i]) : args[++i]
    else fail(`Unknown option or no value: ${args[i]}`)
  }
  for (const name of ['runs', 'jobs', 'max-usd']) if (!(options[name] > 0)) fail(`--${name} needs a number above 0`)
  if (options.without && !Object.hasOwn(WITHOUT, options.without)) fail(`--without needs one of: ${Object.keys(WITHOUT).join(', ')}`)
  return options
}

function select({ names, all }) {
  const unknown = names.filter((name) => !scenarios.some(({ id, tags }) => id === name || tags.includes(name)))
  if (unknown.length) fail(`No scenario or tag: ${unknown.join(', ')}`)
  return all ? scenarios : scenarios.filter(({ id, tags }) => names.includes(id) || names.some((name) => tags.includes(name)))
}

/** One run of one scenario. A wrong result is `failed`. No result at all is `error`: it says nothing about the plugin. */
async function runOnce(scenario, number, options, folder) {
  const start = Date.now()
  const log = path.join(folder, `${scenario.id}-${number}.jsonl`)
  const result = { id: scenario.id, run: number, status: 'passed', checks: [], usd: 0, seconds: 0 }
  const check = (name, ok, detail = '') => result.checks.push({ name, ok: Boolean(ok), ...(ok ? {} : { detail }) })
  const sessions = []
  const deadline = start + (scenario.minutes ?? 15) * 60_000
  const p = createProject()
  try {
    scenario.project(p)
    if (options.without) WITHOUT[options.without](p)
    await scenario.run({
      p,
      check,
      session() {
        const at = sessions.length
        const session = openSession({ folder: p.folder, model: options.model, budget: scenario.budget ?? 3, deadline, log, spent: (usd) => (sessions[at].usd = usd) })
        sessions.push({ session, usd: 0 })
        return session
      },
      async judge(text, questions) {
        const entries = Object.entries(questions)
        const answers = await judge({ folder: p.folder, model: options.judge, text, questions: entries.map(([, [question]]) => question), log, spent: (usd) => (result.usd += usd) })
        entries.forEach(([name, [, expected]], i) => check(name, answers[i].yes === expected, `the judge says ${answers[i].yes ? 'yes' : 'no'}: ${answers[i].quote}`))
      },
    })
    if (result.checks.some(({ ok }) => !ok)) result.status = 'failed'
  } catch (error) {
    result.status = 'error'
    result.error = error instanceof RunError ? error.message : error.stack
  } finally {
    for (const { session, usd } of sessions) {
      session.close()
      result.usd += usd
    }
    if (options.keep) result.folder = p.folder.root
    else p.destroy()
  }
  result.seconds = Math.round((Date.now() - start) / 1000)
  return result
}

function summary({ results, skipped, options, commit }) {
  const usd = results.reduce((sum, item) => sum + item.usd, 0)
  const count = (status) => results.filter((item) => item.status === status).length
  const lines = [
    `# Evals: ${count('passed')} passed, ${count('failed')} failed, ${count('error')} without a result`,
    '',
    `Plugin ${commit}. Model ${options.model}, judge ${options.judge}${options.without ? `, without ${options.without}` : ''}. $${usd.toFixed(2)} by the list prices.`,
    ...(skipped ? ['', `Not started: ${skipped}. The limit of the money or of the plan stopped the pass.`] : []),
    '',
    '| Scenario | Run | Result | Checks | Time | List price |',
    '| --- | --- | --- | --- | --- | --- |',
    ...results.map((item) => `| ${item.id} | ${item.run} | ${item.status} | ${item.checks.filter(({ ok }) => ok).length}/${item.checks.length} | ${item.seconds} s | $${item.usd.toFixed(2)} |`),
  ]
  for (const item of results.filter(({ status }) => status !== 'passed')) {
    lines.push('', `**${item.id}, run ${item.run}**`, '')
    if (item.error) lines.push(`- ${item.error}`)
    for (const { name, detail } of item.checks.filter(({ ok }) => !ok)) lines.push(`- ${name}${detail ? `: ${detail}` : ''}`)
  }
  return `${lines.join('\n')}\n`
}

async function main() {
  const options = readArguments(process.argv.slice(2))
  if (options.list) {
    for (const { id, tags, about } of scenarios) console.log(`${id}  [${tags.join(', ')}]\n    ${about}`)
    return console.log(`\n${scenarios.length} scenarios`)
  }
  const chosen = select(options)
  if (!chosen.length) fail('Name a scenario or a tag, or use --all. See --list')

  const git = (...args) => spawnSync('git', ['-C', PLUGIN, ...args], { encoding: 'utf8' }).stdout.trim()
  const parts = ['agents', 'hooks', 'references', 'scripts', 'skills', 'templates']
  const commit = `${git('rev-parse', '--short', 'HEAD')}${git('status', '--short', '--', ...parts) ? ' with changes that are not in a commit' : ''}`
  const folder = path.join(process.env.EVAL_RESULTS ?? path.join(PLUGIN, 'evals/results'), new Date().toISOString().slice(0, 19).replaceAll(':', '-'))
  mkdirSync(folder, { recursive: true })

  const queue = Array.from({ length: options.runs }, (_, i) => chosen.map((scenario) => [scenario, i + 1])).flat()
  const results = []
  let stopped = false
  const save = () => {
    writeFileSync(path.join(folder, 'result.json'), `${JSON.stringify({ commit, options, results, skipped: queue.length }, null, 2)}\n`)
    writeFileSync(path.join(folder, 'summary.md'), summary({ results, skipped: stopped ? queue.length : 0, options, commit }))
  }
  const worker = async () => {
    while (queue.length && !stopped) {
      const result = await runOnce(...queue.shift(), options, folder)
      results.push(result)
      console.log(`${result.status.padEnd(6)} ${result.id} #${result.run}  ${result.seconds} s  $${result.usd.toFixed(2)}${result.error ? `  ${result.error.split('\n')[0]}` : ''}`)
      for (const { name, detail } of result.checks.filter(({ ok }) => !ok)) console.log(`       - ${name}${detail ? `: ${detail}` : ''}`)
      const spent = results.reduce((sum, item) => sum + item.usd, 0)
      // A plan without usage fails each next run in the same way.
      if (spent >= options['max-usd'] || /(usage|session|weekly) limit|rate.?limit|not signed in|authentication/i.test(result.error ?? '')) stopped = queue.length > 0
      save()
    }
  }
  await Promise.all(Array.from({ length: Math.min(options.jobs, queue.length) }, worker))
  save()
  console.log(`\n${path.join(folder, 'summary.md')}`)
  process.exitCode = stopped || results.some(({ status }) => status === 'error') ? 2 : results.some(({ status }) => status === 'failed') ? 1 : 0
}

await main()
