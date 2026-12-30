// Compares two versions, for example the plugin and the shared rules of a project.
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/

/** Negative when `a` is lower than `b`. Both have the form x.y.z. */
export function compare(a, b) {
  const [left, right] = [a, b].map((text) => VERSION.exec(text).slice(1).map(Number))
  const at = left.findIndex((number, i) => number !== right[i])
  return at < 0 ? 0 : left[at] - right[at]
}
