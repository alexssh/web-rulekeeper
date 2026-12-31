#!/usr/bin/env node
// The scripts of the check before a commit: `rules-check` for the documents, and `language-check` for the changes without a commit.
// It is no review: a script doesn't compare the code with the rules. Changes nothing.
//
// The hook `before-commit` sees this command, and ends the snapshot that the start of the skill `project-review` saved.
//
// Usage: node commit-check.mjs
//
// Exit code: 0 both found nothing, 1 one of them found something, 2 one of them could not run.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { fail, parseArgs, start } from './shared/command-line.mjs'

const SCRIPTS = [['rules-check'], ['language-check', '--changed', 'HEAD']]

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (Object.keys(options).length > 1 || options._.length) fail('commit-check takes no argument')
  for (const [name, ...args] of SCRIPTS) {
    const file = fileURLToPath(new URL(`${name}.mjs`, import.meta.url))
    const { stdout, stderr, status } = spawnSync(process.execPath, [file, ...args], { encoding: 'utf8' })
    console.log(`== ${name}\n${`${stdout}${stderr}`.trim()}\n`)
    process.exitCode = Math.max(process.exitCode ?? 0, status ?? 2)
  }
}

start(import.meta.url, main)
