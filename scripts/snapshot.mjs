#!/usr/bin/env node
// Shows if a skill that must change no file changed one.
//
// Usage: node snapshot.mjs <command> [--root <folder>]
//
//   save             writes the hash of each file of the project into a new temporary file, and prints its path
//   compare <file>   names each file that changed, came or went since then
//
// It sees the files that git doesn't ignore, and the files of `.claude`. It doesn't know who changed a file.
// Exit code: 0 nothing changed, 1 something changed, 2 the arguments or the files are wrong.
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { isFile, readJson } from './shared/files.mjs'
import { git, projectFiles, projectRoot } from './shared/git.mjs'
import { fail, parseArgs, start } from './shared/command-line.mjs'

/** The hash of the bytes. The hash of `files.mjs` reads text, so it misses a change of a picture or of the line ends. */
const bytes = (file) => createHash('sha1').update(readFileSync(file)).digest('hex')

function look(root) {
  const head = git(root, 'rev-parse', 'HEAD')
  return { root, head: head.ok ? head.out.trim() : null, files: Object.fromEntries(projectFiles(root).map((file) => [file, bytes(path.join(root, file))])) }
}

function save(root) {
  const now = look(root)
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'rulekeeper-snapshot-')), 'snapshot.json')
  writeFileSync(file, JSON.stringify(now))
  console.log(`${Object.keys(now.files).length} files saved. Compare with:\n${file}`)
}

function compare(root, file) {
  if (!file || !isFile(file)) fail(`No snapshot ${file ?? ''}. Usage: node snapshot.mjs compare <file>`)
  const old = readJson(file)
  if (old.root !== root) fail(`The snapshot is from ${old.root}, not from ${root}`)
  const now = look(root)
  const names = [...new Set([...Object.keys(old.files), ...Object.keys(now.files)])].sort()
  const lines = names.filter((name) => old.files[name] !== now.files[name]).map((name) => `- ${!old.files[name] ? 'new' : !now.files[name] ? 'gone' : 'changed'}: ${name}`)
  if (old.head !== now.head) lines.push(`- the commit: ${old.head ?? 'none'}, now ${now.head ?? 'none'}`)
  if (!lines.length) return console.log(`Nothing changed: ${names.length} files compared`)
  console.log(`Changed since the snapshot:\n${lines.join('\n')}`)
  process.exitCode = 1
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  const root = options.root ? path.resolve(options.root[0]) : projectRoot(process.cwd())
  const commands = { save, compare }
  const [name, file] = options._
  if (!Object.hasOwn(commands, name ?? '')) fail(`Usage: node snapshot.mjs ${Object.keys(commands).join(' | ')} [--root <folder>]`)
  if (!existsSync(root)) fail(`No folder ${root}`)
  commands[name](root, file)
}

start(import.meta.url, main)
