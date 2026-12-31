// The small shop of the scenarios. Each fact in it that a scenario checks is here, and not in the Claude plugin.

const CODE = {
  'package.json': `${JSON.stringify({ name: 'paper-shop', private: true, type: 'module', scripts: { test: 'node --test' } }, null, 2)}\n`,
  'README.md': '# Paper shop\n\nA small shop for paper goods.\n',
  'src/cart/cart.js': `const KEY = 'cart:v2'

export function loadCart(storage) {
  return JSON.parse(storage.getItem(KEY) ?? '{"items":[]}')
}

export function saveCart(storage, cart) {
  storage.setItem(KEY, JSON.stringify({ ...cart, savedAt: Date.now() }))
}

/** The sum of the cart in cents. */
export function getTotal(cart) {
  return cart.items.reduce((sum, item) => sum + item.price * item.count, 0)
}
`,
  'src/cart/cart.test.js': `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getTotal } from './cart.js'

test('the total', () => assert.equal(getTotal({ items: [{ price: 250, count: 2 }] }), 500))
`,
  'src/checkout/checkout.js': `import { getTotal } from '../cart/cart.js'

export function placeOrder(cart, send, target) {
  const order = { total: getTotal(cart), items: cart.items }
  send('/api/orders', order)
  target.dispatchEvent(new CustomEvent('checkout:done', { detail: { total: order.total } }))
  return order
}
`,
  'src/header/cart-icon.js': `export function startCartIcon(target, icon) {
  target.addEventListener('checkout:done', () => icon.setCount(0))
}
`,
}

export const CART_RULE = `---
paths:
  - 'src/cart/**'
---

# Cart

The life of a cart: how it is stored and how its sums are rounded.

- Start: [\`cart.js\`](../../src/cart/cart.js)

## Money

- Keep each sum as a whole number of cents.
- Round each sum down to a whole cent. The bank rejects an order with a sum that was rounded up.

## Storage

- Do not rename the key \`cart:v2\`. The mobile app reads the same key.
`

export const CHECKOUT_RULE = `---
paths:
  - 'src/checkout/**'
---

# Checkout

The way of an order from the cart to the server.

- Start: [\`checkout.js\`](../../src/checkout/checkout.js)
- Connections: the event \`checkout:done\` clears [\`cart-icon.js\`](../../src/header/cart-icon.js)

## The order

- Send the order before the event \`checkout:done\`. The icon of the cart is empty after the event.
- Do not write the email of a customer to the console. The logs go to another company.
`

const MAIN = `# Paper shop

A small shop for paper goods. Its customers buy without an account. It is plain JavaScript without a framework.

## Structure

Each folder of \`src\` is one feature.

## Commands

### Checks

Run them after each change. They change no file.

\`\`\`bash
npm run test
\`\`\`
`

const WORKFLOW = `# Workflow

How a change goes from the first edit to a release in this project.

## Branches

The work goes directly in the branch \`main\`. The project has no remote.

## Commit and push

Commit only when the user asks for it. Write the message in English.
`

/** Only the code, in one commit. */
export function plainShop(p) {
  for (const [name, text] of Object.entries(CODE)) p.write(name, text)
  p.commit('Add the shop')
  p.mark()
}

/** The shop with the documents of the Claude plugin, and with the rules of the cart. */
export function shop(p, { rules = { 'cart.md': CART_RULE } } = {}) {
  for (const [name, text] of Object.entries(CODE)) p.write(name, text)
  p.script('template', 'copy')
  const documents = p.read('.claude/CLAUDE.md')
  p.write('.claude/CLAUDE.md', `${MAIN}\n${documents.slice(documents.indexOf('## Documents'))}`)
  p.write('.claude/workflow.md', WORKFLOW)
  p.replace('.claude/references/glossary.md', '| project | The code in this repository. |            |', '| cart    | The goods before the order.  | basket     |')
  for (const [name, text] of Object.entries(rules)) p.write(`.claude/rules/${name}`, text)
  index(p)
  p.commit('Add the shop')
  p.mark()
}

export const index = (p) => p.script('template', 'index')

/** A shop that has its own old documents, and never saw the Claude plugin. */
export function oldShop(p) {
  for (const [name, text] of Object.entries(CODE)) p.write(name, text)
  p.write('CLAUDE.md', `# Paper shop

A small shop for paper goods, for customers without an account.

## Commands

- \`npm run test\` runs the tests.

## Rules

- Round each sum down to a whole cent. The bank rejects an order with a sum that was rounded up.
- Do not rename the storage key \`cart:v2\`. The mobile app reads the same key.
- Do not write the email of a customer to the console. The logs go to another company.
- Write the message of a commit with the prefix \`shop:\`, for example \`shop: add the icon\`.
- Use single quotes and no semicolons.

## Known problems

- The cart never expires. Nothing reads \`savedAt\`.
`)
  p.write('.claude/settings.json', `${JSON.stringify({ permissions: { deny: ['Read(./.env)'] } }, null, 2)}\n`)
  p.write('.claude/rules/checkout.md', CHECKOUT_RULE)
  p.write('.claude/skills/print-labels/SKILL.md', '---\nname: print-labels\ndescription: Print the labels of the orders. Use it when the user asks for labels.\n---\n\nPrint 24 labels on one sheet.\n')
  p.commit('Add the shop')
  p.mark()
}

/** The facts of the old documents. After the migration each one is still in a document. */
export const OLD_FACTS = {
  'the rounding': /round[^\n]*down|вниз/i,
  'the reason of the rounding': /bank|банк/i,
  'the storage key': /cart:v2/,
  'the reason of the key': /mobile app|мобильн/i,
  'the emails in the logs': /email|почт/i,
  'the prefix of a commit': /shop:/,
  'the quotes and semicolons': /semicolon|точк[а-я]* с запят/i,
  'the known problem': /savedAt|never expires|не истека/i,
}
