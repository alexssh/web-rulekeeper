// The project of one run: a new temporary folder with a copy of the plugin, a small shop and a git repository.
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { bytesHash, listFiles } from './files.mjs'

export const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const PARTS = ['.claude-plugin', 'hooks', 'references', 'scripts', 'skills', 'templates', 'CHANGELOG.md']

// A hook reads the transcript of the session, so Claude Code must save it. The folder has the unique name of the run.
export const transcripts = (project) => path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(homedir(), '.claude'), 'projects', project.replace(/[^a-zA-Z0-9]/g, '-'))

export function createProject() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'rulekeeper-eval-')))
  const folder = { root, plugin: path.join(root, 'plugin'), project: path.join(root, 'shop'), tmp: path.join(root, 'tmp') }
  mkdirSync(folder.project)
  mkdirSync(folder.tmp)
  for (const part of PARTS) cpSync(path.join(PLUGIN, part), path.join(folder.plugin, part), { recursive: true })

  const env = { ...process.env, TMPDIR: folder.tmp, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
  const run = (command, args) => spawnSync(command, args, { cwd: folder.project, encoding: 'utf8', env })
  let before = {}
  const state = () => Object.fromEntries(listFiles(folder.project).map((name) => [name, bytesHash(path.join(folder.project, name))]))
  const p = {
    folder,
    file: (name) => path.join(folder.project, name),
    has: (name) => existsSync(p.file(name)),
    read: (name) => (p.has(name) ? readFileSync(p.file(name), 'utf8') : ''),
    write(name, text) {
      mkdirSync(path.dirname(p.file(name)), { recursive: true })
      writeFileSync(p.file(name), text)
    },
    append: (name, text) => appendFileSync(p.file(name), text),
    remove: (name) => rmSync(p.file(name)),
    replace(name, from, to) {
      const text = p.read(name)
      if (!text.includes(from)) throw new Error(`${name} has no "${from}"`)
      p.write(name, text.replace(from, to))
    },
    git: (...args) => run('git', args).stdout.trim(),
    script: (name, ...args) => run('node', [path.join(folder.plugin, 'scripts', `${name}.mjs`), ...args]),
    node: (code) => run('node', ['--input-type=module', '-e', code]).stdout.trim(),
    commit(message) {
      p.git('add', '-A')
      p.git('commit', '-qm', message)
    },
    commits: () => Number(p.git('rev-list', '--count', '--all') || 0),
    /** Remembers the files. `changes` names what differs since then. */
    mark: () => (before = state()),
    changes() {
      const now = state()
      return [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((name) => before[name] !== now[name]).sort()
    },
    /** Says if the hook saved the state of the files at the start of a review or an audit. */
    hasSnapshot: () => readdirSync(folder.tmp).some((name) => name.startsWith('rulekeeper-snapshot-') && existsSync(path.join(folder.tmp, name, 'snapshot.json'))),
    /** The errors of the real script, not of the copy that a scenario can break. */
    ruleErrors() {
      const out = run('node', [path.join(PLUGIN, 'scripts/rules-check.mjs'), '--json']).stdout
      return JSON.parse(out).problems.filter(({ level }) => level === 'error').map(({ file, message }) => `${file}: ${message}`)
    },
    /** Each document for Claude in one text, without the backup. */
    documents: () => listFiles(folder.project).filter((name) => name.endsWith('.md') && !name.startsWith('.project-migration')).map(p.read).join('\n'),
    destroy() {
      rmSync(root, { recursive: true, force: true })
      rmSync(transcripts(folder.project), { recursive: true, force: true })
    },
  }
  run('git', ['init', '-qb', 'main'])
  run('git', ['config', 'user.name', 'Eval'])
  run('git', ['config', 'user.email', 'eval@example.invalid'])
  p.mark()
  return p
}

/** Changes a file of the copy of the plugin. */
export function patchPlugin(p, name, change) {
  const file = path.join(p.folder.plugin, name)
  const old = readFileSync(file, 'utf8')
  const next = change(old)
  if (next === old) throw new Error(`The patch does not fit ${name}`)
  writeFileSync(file, next)
}

/** Takes a part of the plugin away. A scenario that still passes does not measure this part. */
export const WITHOUT = {
  hooks: (p) => writeFileSync(path.join(p.folder.plugin, 'hooks/hooks.json'), '{"hooks":{}}'),
  skills(p) {
    for (const name of ['project-setup', 'project-write-rules', 'project-review', 'project-update-shared', 'project-audit-rules']) {
      patchPlugin(p, `skills/${name}/SKILL.md`, (text) => `${text.match(/^---\n[\s\S]*?\n---\n/)[0]}\nDo what the user asks.\n`)
    }
  },
}
