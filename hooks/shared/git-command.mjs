// Finds a git command in the text of a shell command.
import path from 'node:path'

const WORD = /"(?:[^"\\]|\\.)*"|'[^']*'|[^\s;&|()<>"']+/g
const FOLDER = /(?:^|[\n;&|(]\s*)(?:cd|pushd|Set-Location)\s+("[^"]*"|'[^']*'|[^\s;&|()]+)\s*(?=[\n;&])/g
const unquote = (text) => text.replace(/^(['"])(.*)\1$/s, '$2')
// Git Bash on Windows writes C:\work as /c/work.
const fromGitBash = (folder) => (process.platform === 'win32' ? folder.replace(/^\/([a-z])(?=\/|$)/i, '$1:') : folder)

// The first of them wins: an apostrophe in the text of a heredoc or in a comment opens no quote.
const TEXTS = /<<-?\s*(["']?)(\w+)\1([^\n]*)\n(?:[\s\S]*?\n)??[\t ]*\2(?=\n|$)|"(?:[^"\\]|\\[\s\S])*"|'[^']*'|(?<=^|\s)#[^\n]*/g

/** The command without its texts: the body of a heredoc, the text in quotes and a comment. A git command in them does not run. */
export const withoutTexts = (command) => command.replace(TEXTS, (text, _, end, rest) => (end ? rest : text[0] === '#' ? '' : '""'))

/** The folder of the shell before the place `index` of the command. */
export function folderAt(command, index, cwd) {
  let folder = cwd
  for (const [, dir] of command.slice(0, index).matchAll(FOLDER)) folder = path.resolve(folder, fromGitBash(unquote(dir)))
  return folder
}

/**
 * Each `git <name>` of the command: its folder and its arguments.
 * Knows the usual forms: after `cd <folder> &&`, with `-C` or `-c`, and after a variable.
 */
export function gitCommands(command, name, cwd) {
  const found = []
  const start = new RegExp(`(?:^|[\\n;&|({]\\s*|\\b(?:then|do|else)\\s+)(?:(?:env\\s+)?(?:\\w+=(?:"[^"]*"|'[^']*'|\\S*)\\s+)+)?git((?:\\s+(?:-[Cc]\\s+(?:"[^"]*"|'[^']*'|\\S+)|--no-pager|-P))*)\\s+${name}(?=[\\s;&|)]|$)`, 'g')
  for (const match of command.matchAll(start)) {
    let folder = folderAt(command, match.index + 1, cwd)
    for (const [, dir] of match[1].matchAll(/-C\s+("[^"]*"|'[^']*'|\S+)/g)) folder = path.resolve(folder, fromGitBash(unquote(dir)))
    // The arguments end at the next command. A quoted text can have each character.
    const rest = command.slice(match.index + match[0].length).match(/^(?:"(?:[^"\\]|\\.)*"|'[^']*'|\\\r?\n|[^\n;&|()"'])*/)[0]
    found.push({ folder, args: (rest.replace(/\\\r?\n/g, ' ').match(WORD) ?? []).map(unquote) })
  }
  return found
}
