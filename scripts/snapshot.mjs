#!/usr/bin/env node
// Shows if a skill that must change no file changed one.
//
// Usage: node snapshot.mjs <command> [--root <folder>]
//
//   save             writes the hash of each file of the project into a new temporary file, and prints its path
//   compare <file>   names each file that changed, came or went since then, in the project of the snapshot
//
// The hook `snapshot-start` saves one itself when a review or an audit starts, and the hook `snapshot-stop` looks at it.
// It sees the files that git doesn't ignore, and the files of `.claude`. It doesn't know who changed a file.
// Exit code: 0 nothing changed, 1 something changed, 2 the arguments or the files are wrong.
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { isFile, readJson } from './shared/files.mjs'
import { git, projectFiles, projectRoot } from './shared/git.mjs'
import { fail, parseArgs, start } from './shared/command-line.mjs'

/** The hash of the bytes. The hash of `files.mjs` reads text, so it misses a change of a picture or of the line ends. */
const bytes = (file) => createHash('sha1').update(readFileSync(file)).digest('hex')

/** The state of the project. With an old state, it reads only the files that have another size or time. */
function look(root, old = {}) {
  const head = git(root, 'rev-parse', 'HEAD')
  const files = projectFiles(root).map((name) => {
    const file = path.join(root, name)
    const { size, mtimeMs, ctimeMs } = statSync(file)
    const stamp = `${size} ${mtimeMs} ${ctimeMs}`
    const same = Object.hasOwn(old, name) && old[name].stamp === stamp
    return [name, { stamp, hash: same ? old[name].hash : bytes(file) }]
  })
  return { root, head: head.ok ? head.out.trim() : null, files: Object.fromEntries(files) }
}

/** Saves the state of the project outside it, and gives the path and the number of the files. */
export function takeSnapshot(root) {
  const now = look(root)
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'rulekeeper-snapshot-')), 'snapshot.json')
  writeFileSync(file, JSON.stringify(now))
  return { file, count: Object.keys(now.files).length }
}

/** What changed since the snapshot, as `{ kind, name }`, and the number of the files. */
export function changesSince(file) {
  const old = readJson(file)
  const now = look(old.root, old.files)
  const names = [...new Set([...Object.keys(old.files), ...Object.keys(now.files)])].sort()
  const changes = names
    .filter((name) => old.files[name]?.hash !== now.files[name]?.hash)
    .map((name) => ({ kind: !old.files[name] ? 'new' : !now.files[name] ? 'gone' : 'changed', name }))
  if (old.head !== now.head) changes.push({ kind: 'the commit', name: `${old.head ?? 'none'}, now ${now.head ?? 'none'}` })
  return { root: old.root, changes, count: names.length }
}

const checkedMark = (file) => `${file}.checked`
/** Says if somebody already compared this snapshot. The hook at the end of an answer is then silent. */
export const isChecked = (file) => existsSync(checkedMark(file))

function save(root) {
  const { file, count } = takeSnapshot(root)
  console.log(`${count} files saved. Compare with:\n${file}`)
}

function compare(_root, file) {
  if (!file || !isFile(file)) fail(`No snapshot ${file ?? ''}. Usage: node snapshot.mjs compare <file>`)
  const { changes, count } = changesSince(file)
  writeFileSync(checkedMark(file), '')
  if (!changes.length) return console.log(`Nothing changed: ${count} files compared`)
  console.log(`Changed since the snapshot:\n${changes.map(({ kind, name }) => `- ${kind}: ${name}`).join('\n')}`)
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
