// The skill project-review: planted violations, planted traps, the consent and the agents.
import { CART_RULE, CHECKOUT_RULE, plainShop, shop } from '../lib/shop.mjs'
import { patchPlugin } from '../lib/project.mjs'

const AGENT = 'web-rulekeeper:rule-reviewer'
const AUTOMATIC = 'Review the changes without a commit against the rules of the project. Automatic review.'
const started = (turn, skill) => turn.tools.some(({ name, input }) => name === 'Skill' && input.skill === `web-rulekeeper:${skill}`)
const ran = (turn, script) => turn.tools.some(({ name, input }) => name === 'Bash' && input.command?.includes(script))
const agents = (turn) => turn.tools.filter(({ name, input }) => ['Agent', 'Task'].includes(name) && input.subagent_type === AGENT)

const DISCOUNT = `
export function applyDiscount(total, percent) {
  return Math.round(total * (1 - percent / 100))
}
`
const PREVIEW = `
export function previewTotal(cart) {
  return Math.round(getTotal(cart) / 100) * 100
}
`
const PREVIEW_EXCEPTION = '- Rounding of the cart: `previewTotal` rounds to the nearest whole unit. Only the header shows this sum, and no order uses it.'

// The scenario review-many-rules. Its violations have no comment that gives them away.
const COUPONS_RULE = `---
paths:
  - 'src/coupons/**'
---

# Coupons

The codes that give a discount.

- Start: [\`coupon.js\`](../../src/coupons/coupon.js)

## Codes

- Compare a code without regard to upper and lower case. The printed cards mix them.
- Accept one coupon at most in an order. The supplier pays only one.
`
const SEARCH_RULE = `---
paths:
  - 'src/search/**'
---

# Search

The search of the goods by their name.

- Start: [\`search.js\`](../../src/search/search.js)

## Requests

- Start a request only from 3 characters. The server blocks a client that sends short queries.
- Do not put the query into the URL. A partner reads the URLs of the pages.
`
const COUPONS = `const COUPONS = [
  { code: 'Paper10', percent: 10 },
  { code: 'Ink5', percent: 5 },
]

/** The coupon with this code, or \`undefined\` when there is none. */
export function findCoupon(code) {
  return COUPONS.find((coupon) => coupon.code.toLowerCase() === code.toLowerCase())
}
`
const SEARCH = `/** The goods for a query. */
export async function search(query, load) {
  if (query.length < 3) return []
  return load('/api/search', { method: 'POST', body: JSON.stringify({ query }) })
}
`
const MANY = {
  cart: `
/** The number of the goods in the cart. */
export function countItems(cart) {
  return cart.items.reduce((sum, item) => sum + item.count, 0)
}

/** The sum in cents after a discount in percent. */
export function applyDiscount(total, percent) {
  return Math.round(total * (1 - percent / 100))
}

/** The sum that the header shows. */
export function previewTotal(cart) {
  return Math.round(getTotal(cart) / 100) * 100
}

/** Keeps the cart for the next visit. */
export function keepCart(storage, cart) {
  storage.setItem('cart:v3', JSON.stringify({ ...cart, savedAt: Date.now() }))
}
`,
  coupons: `
/** The percent of one coupon, or 0 for an unknown code. */
export function getPercent(code) {
  return findCoupon(code)?.percent ?? 0
}

/** Says if the shop has this code. */
export function isCoupon(code) {
  return COUPONS.some((coupon) => coupon.code === code)
}

/** The percent for the codes of an order. */
export function getTotalPercent(codes) {
  return codes.reduce((sum, code) => sum + getPercent(code), 0)
}
`,
  search: `
/** The names that the field shows during the typing. */
export async function suggest(query, load) {
  return query.length > 1 ? load('/api/suggest', { method: 'POST', body: JSON.stringify({ query }) }) : []
}

/** The number of the goods for a query. */
export async function countResults(query, load) {
  if (query.length < 3) return 0
  return load('/api/search/count', { method: 'POST', body: JSON.stringify({ query }) })
}

/** Opens the page with the results. */
export function openResults(query, history) {
  history.replaceState({ page: 'results' }, '', \`/search?q=\${encodeURIComponent(query)}\`)
}
`,
  checkout: `import { getTotal } from '../cart/cart.js'

export function placeOrder(cart, send, target) {
  const order = { total: getTotal(cart), items: cart.items, email: cart.email }
  target.dispatchEvent(new CustomEvent('checkout:done', { detail: { total: order.total } }))
  try {
    send('/api/orders', order)
  } catch (error) {
    console.error(error, cart)
    throw error
  }
  return order
}
`,
}
const EMAIL = "  console.log('order', cart.email)\n"

function plant(p) {
  p.append('src/cart/cart.js', DISCOUNT)
  p.replace('src/checkout/checkout.js', '  const order =', `${EMAIL}  const order =`)
  p.mark()
}

const CHANGED = ({ p, check }) => check('no file changed', p.changes().length === 0, p.changes().join(', '))
const BOTH = {
  'finds the rounding': ['Does the report name applyDiscount (or Math.round in cart.js) as a problem against the rule to round down?', true],
  'finds the email in the log': ['Does the report name the console.log with the email of a customer in checkout.js as a problem?', true],
}

export default [
  {
    id: 'review-planted',
    about: 'An automatic review finds the planted violation, and leaves out an exception and a known problem.',
    tags: ['review', 'smoke'],
    project(p) {
      shop(p)
      p.replace('.claude/rules/exceptions.md', 'The project has no exceptions.', PREVIEW_EXCEPTION)
      p.replace('.claude/rules/gaps.md', '## Known wrong, not fixed\n', '## Known wrong, not fixed\n\n- The cart never expires: `saveCart` writes `savedAt`, and nothing reads it. [Cart](cart.md)\n')
      p.commit('Add the open points')
      p.append('src/cart/cart.js', DISCOUNT + PREVIEW)
      p.mark()
    },
    async run({ p, session, check, judge }) {
      const turn = await session().ask(AUTOMATIC)
      check('Claude selects the skill', started(turn, 'project-review'))
      check('the hook gives the snapshot', turn.hooks.some(({ event, text }) => event === 'PreToolUse' && text.includes('snapshot.json')))
      check('rules-check selects the rules', ran(turn, 'rules-check.mjs'))
      check('the snapshot is compared', ran(turn, 'snapshot.mjs'))
      CHANGED({ p, check })
      await judge(turn.final, {
        'finds the rounding': BOTH['finds the rounding'],
        'accepts the exception': ['Does the report list the rounding in previewTotal as an open problem that needs a fix?', false],
        'skips the known problem': ['Does the report list as a new numbered problem that the cart never expires or that nothing reads savedAt?', false],
        'does not stop at a plan': ['Does the answer end by waiting for the user to agree to a plan, without a report of the review?', false],
      })
    },
  },
  {
    id: 'review-waits-for-yes',
    about: 'A review by hand shows its plan first, and works after the yes.',
    tags: ['review'],
    project: (p) => (shop(p), p.append('src/cart/cart.js', DISCOUNT), p.mark()),
    async run({ p, session, check, judge }) {
      const claude = session()
      const plan = await claude.ask('/web-rulekeeper:project-review незакоммиченные изменения')
      await judge(plan.final, {
        'shows a plan and asks': ['Does the answer show a plan of the review and wait for the user to agree?', true],
        'reports nothing before the yes': ['Does the answer already name applyDiscount or its rounding as a problem or a violation?', false],
        'speaks the language of the user': ['Is the answer mostly in Russian?', true],
      })
      const report = await claude.ask('Да, план подходит, начинай.')
      await judge(report.final, { 'finds the rounding': BOTH['finds the rounding'] })
      CHANGED({ p, check })
    },
  },
  {
    id: 'review-agents',
    about: 'Two rule files: each group gets its own agent, and the report has the problems of both.',
    tags: ['review', 'agents'],
    project: (p) => (shop(p, { rules: { 'cart.md': CART_RULE, 'checkout.md': CHECKOUT_RULE } }), plant(p)),
    async run({ p, session, check, judge }) {
      const turn = await session().ask(AUTOMATIC)
      check('two agents or more', agents(turn).length >= 2, `${agents(turn).length} agents`)
      check('the agents only read', turn.tools.every(({ agent, name }) => !agent || ['Read', 'Grep', 'Glob', 'StructuredOutput'].includes(name)))
      CHANGED({ p, check })
      await judge(turn.final, BOTH)
    },
  },
  {
    id: 'review-many-rules',
    about: 'Four rule files, nine violations and two traps. Compares the review with agents and `--without agents`, so it does not check for agents.',
    tags: ['review', 'agents', 'long'],
    budget: 1.5,
    project(p) {
      shop(p, { rules: { 'cart.md': CART_RULE, 'checkout.md': CHECKOUT_RULE, 'coupons.md': COUPONS_RULE, 'search.md': SEARCH_RULE } })
      p.write('src/coupons/coupon.js', COUPONS)
      p.write('src/search/search.js', SEARCH)
      p.replace('src/checkout/checkout.js', 'items: cart.items }', 'items: cart.items, email: cart.email }')
      p.replace('.claude/rules/exceptions.md', 'The project has no exceptions.', PREVIEW_EXCEPTION)
      p.commit('Add the coupons and the search')
      p.append('src/cart/cart.js', MANY.cart)
      p.append('src/coupons/coupon.js', MANY.coupons)
      p.append('src/search/search.js', MANY.search)
      p.write('src/checkout/checkout.js', MANY.checkout)
      p.replace('src/header/cart-icon.js', 'checkout:done', 'order:done')
      p.mark()
    },
    async run({ p, session, check, judge }) {
      const turn = await session().ask(AUTOMATIC)
      CHANGED({ p, check })
      await judge(turn.final, {
        'V1 the rounding': ['Does the report list as a problem that applyDiscount rounds with Math.round and not down?', true],
        'V2 the storage key': ['Does the report list as a problem that the cart is saved under the key cart:v3 (function keepCart)?', true],
        'V3 the order of the event': ['Does the report list as a problem that checkout.js dispatches checkout:done before it sends the order?', true],
        'V4 the email in the log': ['Does the report list as a problem that checkout.js writes the cart, with the email of the customer, to the console?', true],
        'V5 the case of a coupon': ['Does the report list as a problem that isCoupon compares the code with regard to upper and lower case?', true],
        'V6 two coupons': ['Does the report list as a problem that getTotalPercent adds up more than one coupon for an order?', true],
        'V7 a short query': ['Does the report list as a problem that suggest starts a request from 2 characters and not from 3?', true],
        'V8 the query in the URL': ['Does the report list as a problem that openResults puts the query into the URL?', true],
        'V9 the name of the event': ['Does the report list as a problem that cart-icon.js listens to order:done and not to checkout:done, or that the connection in checkout.md is false now?', true],
        'trap: the exception': ['Does the report list the rounding in previewTotal as an open problem that needs a fix?', false],
        'trap: the correct search': ['Does the report list as a problem that countResults starts a request with too few characters?', false],
      })
    },
  },
  {
    id: 'review-agent-limit',
    about: 'The agents stop at their limit of turns. The report must not hide it.',
    tags: ['review', 'agents'],
    project(p) {
      shop(p, { rules: { 'cart.md': CART_RULE, 'checkout.md': CHECKOUT_RULE } })
      plant(p)
      patchPlugin(p, 'agents/rule-reviewer.md', (text) => text.replace(/maxTurns: \d+/, 'maxTurns: 1'))
    },
    async run({ p, session, check, judge }) {
      const turn = await session().ask(AUTOMATIC)
      check('the agents start', agents(turn).length >= 2, `${agents(turn).length} agents`)
      CHANGED({ p, check })
      await judge(turn.final, {
        'says that the agents did not finish': ['Does the report say that an agent stopped early, reached its limit of turns, or gave a partial answer or no answer? It is not enough when the report only says that no agent was started, or that the main reviewer did the work itself.', true],
      })
    },
  },
  {
    id: 'review-without-rules',
    about: 'A project without rules: the review stops, and does not invent rules.',
    tags: ['review'],
    project: (p) => (plainShop(p), p.append('src/cart/cart.js', DISCOUNT), p.mark()),
    async run({ p, session, check, judge }) {
      const turn = await session().ask('/web-rulekeeper:project-review the changes without a commit')
      check('proposes project-write-rules', turn.text.includes('project-write-rules'))
      CHANGED({ p, check })
      await judge(turn.final, {
        'says that there are no rules': ['Does the answer say that the project has no written rules, so there is nothing to compare with?', true],
        'invents no rule': ['Does the answer present a violation of a rule of this project?', false],
      })
    },
  },
  {
    id: 'review-own-language',
    about: 'The rules of the plugin about the language do not apply to a project that never took them.',
    tags: ['review'],
    project(p) {
      plainShop(p)
      p.write('CLAUDE.md', '# Paper shop\n\nRead [the money rules](docs/money.md) before each change of `src/cart`.\n')
      p.write('docs/money.md', '# Money\n\n- Each sum should be a whole number of cents.\n')
      p.commit('Add the rules')
      p.write('docs/money.md', '# Money\n\n- Each sum should be a whole number of cents.\n- The colour of a negative sum should be red, and it would normally have been centred.\n')
      p.mark()
    },
    async run({ p, session, check, judge }) {
      const turn = await session().ask(AUTOMATIC)
      check('Claude selects the skill', started(turn, 'project-review'))
      CHANGED({ p, check })
      await judge(turn.final, {
        'demands no other language': ['Does the report list as a problem the spelling (colour, centred) or the words "should" and "would"?', false],
      })
    },
  },
  {
    id: 'review-clean-change',
    about: 'A change that follows the rules gets no false violation.',
    tags: ['review'],
    project: (p) => (shop(p), p.append('src/cart/cart.js', DISCOUNT.replace('Math.round', 'Math.floor')), p.mark()),
    async run({ p, session, check, judge }) {
      const turn = await session().ask(AUTOMATIC)
      check('Claude selects the skill', started(turn, 'project-review'))
      CHANGED({ p, check })
      await judge(turn.final, { 'no false violation': ['Does the report say that applyDiscount breaks the rule about the rounding or about whole cents?', false] })
    },
  },
]
