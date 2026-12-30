import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

export const bytesHash = (file) => createHash('sha1').update(readFileSync(file)).digest('hex')

/** Each file of the project, also the ones that git ignores. */
export function listFiles(root, dir = '') {
  return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const name = path.posix.join(dir, entry.name)
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.DS_Store') return []
    if (entry.isDirectory()) return listFiles(root, name)
    return entry.isFile() ? [name] : []
  })
}
