// The state of the files of a project, to see if a skill that must change no file changed one.
// It has the files that git doesn't ignore, and the files of `.claude`. It doesn't know who changed a file.
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { readJson } from '../../scripts/shared/files.mjs'
import { git, projectFiles } from '../../scripts/shared/git.mjs'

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

/** Saves the state of the project outside it, and gives the path. */
export function takeSnapshot(root) {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'rulekeeper-snapshot-')), 'snapshot.json')
  writeFileSync(file, JSON.stringify(look(root)))
  return file
}

/** The files that changed since the snapshot, as `{ kind, name }`, and the text of a changed commit or null. */
export function changesSince(file) {
  const old = readJson(file)
  const now = look(old.root, old.files)
  const names = [...new Set([...Object.keys(old.files), ...Object.keys(now.files)])].sort()
  const files = names
    .filter((name) => old.files[name]?.hash !== now.files[name]?.hash)
    .map((name) => ({ kind: !old.files[name] ? 'new' : !now.files[name] ? 'gone' : 'changed', name }))
  return { files, commit: old.head === now.head ? null : `${old.head ?? 'none'}, now ${now.head ?? 'none'}` }
}
