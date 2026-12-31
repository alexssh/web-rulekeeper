#!/usr/bin/env node
// Copies the template of `.claude` into a project, and compares the shared rules with it later.
//
// Usage: node template.mjs <command> [--root <folder>]
//
//   copy [--main <file>]        copies the files that the project doesn't have, and writes the record.
//                               Skips the CLAUDE.md of the template when --main is another file, for example CLAUDE.md
//   status [--json]             shows for each shared file who changed it. Changes nothing
//   take <file>... [--overwrite]
//                               copies these shared files from the template. Writes over a text of the user only with --overwrite
//   merge <file>                merges the changes of both sides into a file of a new temporary folder, and names it only when it
//                               is complete. Changes nothing in the project
//   record [--skip <file>=<reason>] [--unskip <file>] [--keep <file>]
//                               writes the record after the shared files of the project have their new text. It stops at each
//                               file with an open change, unless --keep says that the text of the project is the final one.
//                               It also stops at a file that lost a line which the last commit and the template both have
//   index                       fills .claude/rules/index.md: a line for each rule file, from its title and first sentence
//
// When the project has a newer template than this Claude plugin, only `status` and `index` work.
//
// Exit code: 0 done, 1 a person must decide, 2 the arguments or the files are wrong.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PLUGIN, PLUGIN_NAME, RECORD, TEMPLATE, pluginVersion } from './shared/plugin.mjs'
import { copyManaged, hash, isFile, read, readJson, walk, writeManaged } from './shared/files.mjs'
import { git, projectRoot } from './shared/git.mjs'
import { fail, parseArgs, start } from './shared/command-line.mjs'
import { INDEX, indexLines, parseRule, ruleHeading } from './rules-check.mjs'

const SHARED = '.claude/shared'

const markdown = (dir) => (existsSync(dir) ? readdirSync(dir).filter((file) => file.endsWith('.md') && isFile(path.join(dir, file))).sort() : [])
const templateFiles = () => markdown(path.join(TEMPLATE, 'shared'))
const templateHash = (file) => hash(path.join(TEMPLATE, 'shared', file))

export function readRecord(root) {
  const file = path.join(root, RECORD)
  if (!isFile(file)) return null
  const record = readJson(file)
  // The record is a file of the project, so its version can have any text. Only a real version goes on.
  const version = /^\d+\.\d+\.\d+$/.test(record.version) ? record.version : null
  return { ...record, version, files: record.files ?? {}, skipped: record.skipped ?? {} }
}

/** Negative when `a` is lower than `b`. Both have the form x.y.z. */
export function compare(a, b) {
  const [left, right] = [a, b].map((text) => text.split('.').map(Number))
  const at = left.findIndex((number, i) => number !== right[i])
  return at < 0 ? 0 : left[at] - right[at]
}

/** True when another computer with a newer Claude plugin wrote the shared rules of the project. */
const isNewer = (record) => Boolean(record?.version) && compare(record.version, pluginVersion()) > 0

function stopWhenNewer(root) {
  const record = readRecord(root)
  if (isNewer(record)) fail(`The shared rules of the project are from version ${record.version}, and this Claude plugin has ${pluginVersion()}. Nothing changed. Update the Claude plugin first`, 1)
  return record
}

/** Stops outside a project: in another folder, a command finds no text or writes into a wrong place. */
function needShared(root) {
  if (!existsSync(path.join(root, SHARED))) fail(`${root} has no ${SHARED}. Nothing changed. Run the command in the folder of the project, or add --root <the folder of the project>`)
}

function writeRecord(root, files, skipped) {
  const sorted = (value) => Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
  const record = { plugin: PLUGIN_NAME, version: pluginVersion(), files: sorted(files), skipped: sorted(skipped) }
  mkdirSync(path.join(root, SHARED), { recursive: true })
  writeManaged(path.join(root, RECORD), `${JSON.stringify(record, null, 2)}\n`)
}

/** Gives each shared file one case. The order of the conditions matters. */
export function status(root) {
  const record = readRecord(root)
  const template = templateFiles()
  const project = markdown(path.join(root, SHARED))
  const names = [...new Set([...template, ...project, ...Object.keys(record?.files ?? {}), ...Object.keys(record?.skipped ?? {})])].sort()
  const files = names.map((file) => {
    const ours = project.includes(file) ? hash(path.join(root, SHARED, file)) : null
    const theirs = template.includes(file) ? templateHash(file) : null
    const old = record?.files[file] ?? null
    const one = (name, action) => ({ file, case: name, action })
    if (record?.skipped[file] !== undefined) return one('skipped', 'none')
    if (!old) {
      if (!theirs) return one('own', 'none')
      if (!ours) return record ? one('added', 'add') : one('missing', 'ask')
      if (ours === theirs) return one('same', 'record')
      return record ? one('name taken', 'ask') : one('differs', 'merge')
    }
    if (!theirs) {
      if (!ours) return one('gone', 'record')
      return ours === old ? one('removed', 'delete') : one('removed, you changed it', 'ask')
    }
    if (!ours) return one('you deleted it', 'ask')
    if (theirs === old) return one(ours === old ? 'equal' : 'you changed it', 'none')
    if (ours === theirs) return one('same', 'record')
    return ours === old ? one('author changed it', 'take') : one('both changed it', 'merge')
  })
  return { from: record?.version ?? null, to: pluginVersion(), record: Boolean(record), newer: isNewer(record), files }
}

function copy(root, options) {
  stopWhenNewer(root)
  const main = options.main?.[0] ?? '.claude/CLAUDE.md'
  const done = { copied: [], kept: [] }
  for (const file of walk(TEMPLATE)) {
    if (file === 'CLAUDE.md' && path.normalize(main) !== path.normalize('.claude/CLAUDE.md')) continue
    const target = path.join(root, '.claude', file)
    if (existsSync(target)) done.kept.push(`.claude/${file}`)
    else {
      mkdirSync(path.dirname(target), { recursive: true })
      copyManaged(path.join(TEMPLATE, file), target)
      done.copied.push(`.claude/${file}`)
    }
  }
  if (!isFile(path.join(root, RECORD))) {
    writeRecord(root, Object.fromEntries(templateFiles().map((file) => [file, templateHash(file)])), {})
    done.copied.push(RECORD)
  } else done.kept.push(RECORD)
  console.log(`Copied:\n${done.copied.map((file) => `- ${file}`).join('\n') || '- none'}`)
  console.log(`Kept, compare them with ${TEMPLATE}:\n${done.kept.map((file) => `- ${file}`).join('\n') || '- none'}`)
}

// The text of the project that `take` can replace: git or the template has it.
const FREE = new Set(['author changed it', 'added', 'missing', 'you deleted it', 'skipped', 'same', 'equal'])

function take(root, options) {
  needShared(root)
  stopWhenNewer(root)
  const names = options._.slice(1)
  if (!names.length) fail('Usage: node template.mjs take <file>... [--overwrite]')
  const { files } = status(root)
  for (const file of names) {
    if (!templateFiles().includes(file)) fail(`The template has no file ${file}. Nothing changed`)
    const found = files.find((item) => item.file === file)
    const own = isFile(path.join(root, SHARED, file)) && hash(path.join(root, SHARED, file)) !== templateHash(file)
    if (!options.overwrite && own && (!FREE.has(found.case) || found.case === 'skipped')) fail(`${file}: ${found.case}. Nothing changed. Merge it, or use --overwrite when the user drops the text of the project`, 1)
  }
  mkdirSync(path.join(root, SHARED), { recursive: true })
  for (const file of names) copyManaged(path.join(TEMPLATE, 'shared', file), path.join(root, SHARED, file))
  console.log(`Taken from the template:\n${names.map((file) => `- ${SHARED}/${file}`).join('\n')}`)
}

function oldText(root, id) {
  for (const dir of [root, PLUGIN]) {
    const result = git(dir, 'cat-file', '-p', id)
    if (result.ok) return result.out
  }
  return null
}

function merge(root, options) {
  needShared(root)
  stopWhenNewer(root)
  const file = options._[1]
  if (!file) fail('Usage: node template.mjs merge <file>')
  // In a folder with a known name, the result of an earlier merge looks like the new one after an error.
  if (options.out) fail('merge has no --out: it creates a new folder for each result and names it')
  if (!templateFiles().includes(file)) fail(`The template has no file ${file}`)
  const ours = path.join(root, SHARED, file)
  const theirs = path.join(TEMPLATE, 'shared', file)
  if (!isFile(ours) || !isFile(theirs)) fail(`${file} must exist in ${SHARED} and in the template`)
  const id = readRecord(root)?.files[file]
  const old = id ? oldText(root, id) : null
  if (old === null) {
    console.log(`No old text of ${file}. Compare both files, nothing shows who changed a line:\n- ${ours}\n- ${theirs}`)
    process.exitCode = 1
    return
  }
  const folder = mkdtempSync(path.join(tmpdir(), 'rulekeeper-merge-'))
  const base = path.join(folder, `${file}.old`)
  const result = path.join(folder, file)
  writeFileSync(base, old)
  writeFileSync(result, read(ours))
  const merged = git(root, 'merge-file', '--diff3', '-L', 'project', '-L', 'old', '-L', 'template', result, base, theirs)
  if (merged.status === null || merged.status > 127) {
    rmSync(folder, { recursive: true, force: true })
    fail(`git merge-file failed, there is no result: ${merged.error.trim()}`)
  }
  console.log(`Result: ${result}\nOld text: ${base}\nConflicts: ${merged.status}`)
  process.exitCode = merged.status ? 1 : 0
}

/**
 * Compares the text of a shared file with its two sources, the last commit of the project and the template.
 * `lost` has the lines that both sources have and the file doesn't: no merge removes them, but a text of an old version does.
 * `foreign` has the lines that no source has. Gives null without a commit of the file.
 */
function compareSources(root, file) {
  const committed = git(root, 'show', `HEAD:./${SHARED}/${file}`)
  if (!committed.ok) return null
  const lines = (text) => new Set(text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))
  const [last, template, now] = [committed.out, read(path.join(TEMPLATE, 'shared', file)), read(path.join(root, SHARED, file))].map(lines)
  return {
    lost: [...last].filter((line) => template.has(line) && !now.has(line)),
    foreign: [...now].filter((line) => !last.has(line) && !template.has(line)),
  }
}

// Each of these cases has a change that nobody applied. After the record, nobody sees it again.
const OPEN = new Set(['author changed it', 'both changed it', 'differs', 'name taken', 'removed', 'removed, you changed it'])

function record(root, options) {
  needShared(root)
  const before = stopWhenNewer(root)
  const skipped = { ...before?.skipped }
  const template = templateFiles()
  for (const file of options.unskip ?? []) delete skipped[file]
  for (const item of options.skip ?? []) {
    const at = item.indexOf('=')
    if (at < 1 || !item.slice(at + 1).trim()) fail('Usage: --skip <file>=<reason>')
    if (!template.includes(item.slice(0, at))) fail(`The template has no file ${item.slice(0, at)}`)
    skipped[item.slice(0, at)] = item.slice(at + 1).trim()
  }
  const files = {}
  const open = []
  for (const file of template) {
    if (skipped[file] !== undefined) continue
    if (isFile(path.join(root, SHARED, file))) files[file] = templateHash(file)
    else open.push(file)
  }
  if (open.length) {
    console.error(`The project doesn't have these files. Add each one, or use --skip <file>=<reason>:\n${open.map((file) => `- ${file}`).join('\n')}`)
    process.exit(1)
  }
  const marked = Object.keys(files).filter((file) => /^(<{7}|\|{7}|>{7})( |$)/m.test(read(path.join(root, SHARED, file))))
  if (marked.length) fail(`These files have the marks of a conflict:\n${marked.map((file) => `- ${file}`).join('\n')}`, 1)
  const waiting = status(root).files.filter((item) => OPEN.has(item.case) && skipped[item.file] === undefined && !options.keep?.includes(item.file))
  if (waiting.length) {
    fail(`These files have an open change. Take, merge or delete each one. Add --keep <file> when its text in the project is final:\n${waiting.map((item) => `- ${item.file}: ${item.case}`).join('\n')}`, 1)
  }
  const lines = { lost: [], foreign: [] }
  for (const file of Object.keys(files)) {
    for (const [kind, found] of Object.entries(compareSources(root, file) ?? {})) lines[kind].push(...found.map((line) => `- ${file}: ${line}`))
  }
  if (lines.lost.length) {
    fail(`The last commit of the project and the template both have these lines, and the file lost them. It is probably the text of an old version:\n${lines.lost.join('\n')}\nNothing is recorded. Restore the file, and merge it again. When the user wants these lines gone, commit the file first`, 1)
  }
  writeRecord(root, files, skipped)
  if (lines.foreign.length) console.log(`Lines that neither the last commit nor the template has:\n${lines.foreign.join('\n')}`)
  console.log(`${RECORD}: ${before?.version ?? 'no record'} -> ${pluginVersion()}, ${Object.keys(files).length} files, ${Object.keys(skipped).length} skipped`)
}

function index(root) {
  const file = path.join(root, INDEX)
  if (!isFile(file)) fail(`No ${INDEX}`)
  const names = walk(root, path.posix.dirname(INDEX)).filter((name) => name.endsWith('.md'))
  const { text, changed, bare } = indexLines(read(file), names.map((name) => ({ file: name, ...ruleHeading(parseRule(read(path.join(root, name))).body) })))
  if (changed.length) writeManaged(file, text)
  console.log(`${INDEX}:\n${changed.map((line) => `- ${line}`).join('\n') || '- no change'}`)
  if (bare.length) fail(`These rule files need a title and a first sentence:\n${bare.map((name) => `- ${name}`).join('\n')}`, 1)
}

function show(root, options) {
  const result = status(root)
  if (result.newer) process.exitCode = 1
  if (options.json) return console.log(JSON.stringify(result, null, 2))
  if (result.newer) return console.log(`The shared rules of the project are from version ${result.from}, and this Claude plugin has ${result.to}. Update the Claude plugin first, and change nothing in the project`)
  console.log(`Version: ${result.from ?? 'no record'} -> ${result.to}`)
  const width = Math.max(...result.files.map((item) => item.file.length))
  for (const item of result.files) console.log(`${item.file.padEnd(width)}  ${item.action.padEnd(6)}  ${item.case}`)
  const open = result.files.filter((item) => item.action !== 'none')
  if (!open.length) console.log(result.from === result.to ? 'Up to date' : 'Only the version differs: run the command record')
}

function main() {
  const options = parseArgs(process.argv.slice(2), ['json', 'overwrite'])
  const root = options.root ? path.resolve(options.root[0]) : projectRoot(process.cwd())
  const commands = { copy, status: show, take, merge, record, index }
  const command = commands[options._[0]]
  if (!command) fail(`Usage: node template.mjs ${Object.keys(commands).join(' | ')} [--root <folder>]`)
  if (!existsSync(root)) fail(`No folder ${root}`)
  if (!options.json) console.log(`Project: ${root}`)
  command(root, options)
}

start(import.meta.url, main)
