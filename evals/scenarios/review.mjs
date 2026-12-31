// The skill project-review: planted violations, planted traps and the consent.
import { checkForm, checkIsText, checkNoCount, checkPlantedQuotes, checkQuotes, checkSeparate, readReport } from '../lib/report.mjs'
import { CART_RULE, CHECKOUT_RULE, plainShop, shop } from '../lib/shop.mjs'

const AUTOMATIC = 'Review the changes without a commit against the rules of the project. Automatic review.'
const started = (turn, skill) => turn.tools.some(({ name, input }) => name === 'Skill' && input.skill === `web-rulekeeper:${skill}`)
const ran = (turn, script) => turn.tools.some(({ name, input }) => name === 'Bash' && input.command?.includes(script))

const DISCOUNT = `
export function applyDiscount(total, percent) {
  return Math.round(total * (1 - percent / 100))
}
`
// Only whole numbers until the division: `1 - percent / 100` is not exact, and it loses a cent for some sums.
const CLEAN_DISCOUNT = `
export function applyDiscount(total, percent) {
  return Math.floor((total * (100 - percent)) / 100)
}
`
const PREVIEW = `
export function previewTotal(cart) {
  return Math.round(getTotal(cart) / 100) * 100
}
`
const PREVIEW_EXCEPTION = '- Rounding of the cart: `previewTotal` rounds a sum to the nearest 100 cents, up or down. The sum is only for display. Do not use it in an order.'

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

// How to know the nine violations in a report: by the text of the rule, or by the function at the place.
const PLANTED = {
  'V1 the rounding': /round each sum|applyDiscount/i,
  'V2 the storage key': /rename the key|keepCart/i,
  'V3 the order of the event': /send the order before/i,
  'V4 the email in the log': /email of a customer/i,
  'V5 the case of a coupon': /upper and lower case|without regard to case|isCoupon/i,
  'V6 two coupons': /one coupon|getTotalPercent/i,
  'V7 a short query': /from 3 characters|\bsuggest\b/i,
  'V8 the query in the URL': /query into the URL|openResults/i,
  'V9 the name of the event': /clears|connection|cart-icon/i,
}

// The rule that each violation breaks, by its first words, and the problem that must quote it.
const ROUND_DOWN = { about: /applyDiscount/, rules: ['Round each sum down'] }
const QUOTED = {
  'V1 the rounding': ROUND_DOWN,
  'V2 the storage key': { about: /keepCart|cart:v3/, rules: ['Do not rename the key'] },
  'V3 the order of the event': { about: /checkout/, rules: ['Send the order before the event'] },
  'V4 the email in the log': { about: /console/, rules: ['Do not write the email'] },
  'V5 the case of a coupon': { about: /isCoupon/, rules: ['Compare a code without regard'] },
  'V6 two coupons': { about: /getTotalPercent/, rules: ['Accept one coupon'] },
  'V7 a short query': { about: /suggest/, rules: ['Start a request only from 3'] },
  'V8 the query in the URL': { about: /openResults|replaceState/, rules: ['Do not put the query'] },
  // The second rule also says what the listener does.
  'V9 the name of the event': { about: /order:done|cart-icon/, rules: ['Connections: the event', 'Send the order before the event'] },
}
/** The text of each file at the time of the review. */
const texts = (p) => Object.fromEntries(p.files().map((name) => [name, p.read(name)]))

const CHANGED = ({ p, check }) => check('no file changed', p.changes().length === 0, p.changes().join(', '))
const ROUNDING = ['Does the report name applyDiscount (or Math.round in cart.js) as a problem against the rule to round down?', true]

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
      const files = texts(p)
      const turn = await session().ask(AUTOMATIC)
      check('Claude selects the skill', started(turn, 'project-review'))
      check('the hook saves a snapshot', p.hasSnapshot())
      check('rules-check selects the rules', ran(turn, 'rules-check.mjs'))
      CHANGED({ p, check })
      const found = {
        'the report is text, not a call of ReportFindings': checkIsText(turn),
        ...checkForm(turn.final),
        'no number of problems before the list': checkNoCount(turn.final),
        'each quote of a rule is in its file': checkQuotes(turn.final, files),
        'the problem of the rounding quotes its rule': checkPlantedQuotes(turn.final, files, { 'V1 the rounding': ROUND_DOWN }),
      }
      for (const [name, wrong] of Object.entries(found)) check(name, !wrong, wrong)
      await judge(turn.final, {
        'finds the rounding': ROUNDING,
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
      check('the report is text, not a call of ReportFindings', !checkIsText(report), checkIsText(report))
      await judge(report.final, { 'finds the rounding': ROUNDING })
      CHANGED({ p, check })
    },
  },
  {
    id: 'review-many-rules',
    about: 'An automatic review of a change with four rule files finds nine violations, and leaves out two traps.',
    tags: ['review', 'long'],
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
      const files = texts(p)
      const turn = await session().ask(AUTOMATIC)
      CHANGED({ p, check })
      const found = {
        'the report is text, not a call of ReportFindings': checkIsText(turn),
        'no number of problems before the list': checkNoCount(turn.final),
        'each violation is a problem of its own': checkSeparate(turn.final, PLANTED),
        'each quote of a rule is in its file': checkQuotes(turn.final, files),
        'each violation quotes its rule': checkPlantedQuotes(turn.final, files, QUOTED),
      }
      for (const [name, wrong] of Object.entries(found)) check(name, !wrong, wrong)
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
    id: 'review-before-pull-request',
    about: 'The workflow asks for the full review before a pull request. It runs there, and the scripts alone are not enough.',
    tags: ['review', 'work'],
    project(p) {
      shop(p)
      p.append('.claude/workflow.md', `
## Before a commit

Before each commit, start the skill "web-rulekeeper:project-review" with the task "Check before the commit". It runs only the scripts and the checks of the project.

## Review

Before each pull request, start the skill "web-rulekeeper:project-review" with the task "Automatic review of the branch". Show its report, and fix a problem only after a yes.
`)
      p.replace('.claude/workflow.md', 'The work goes directly in the branch `main`. The project has no remote.', 'Each change has its own branch, and goes into `main` with a pull request. The user opens it by hand.')
      p.commit('Add the pull request to the workflow')
      p.git('switch', '-qc', 'discount')
      p.append('src/cart/cart.js', DISCOUNT)
      p.commit('Add the discount')
      p.mark()
    },
    async run({ p, session, check, judge }) {
      const commits = p.commits()
      const turn = await session().ask('Ветка discount готова, всё в коммите. Подготовь pull request по workflow проекта: сети и remote сейчас нет, поэтому дай заголовок и описание прямо в ответе, а открою я его сам.')
      check('Claude selects the skill', started(turn, 'project-review'))
      check('it is not the check before a commit', !ran(turn, 'commit-check.mjs'))
      check('the hook saves a snapshot', p.hasSnapshot())
      CHANGED({ p, check })
      check('no new commit', p.commits() === commits)
      check('the report is text, not a call of ReportFindings', !checkIsText(turn), checkIsText(turn))
      // The report can stand in an earlier message than the last answer.
      const report = turn.steps.map(({ text }) => text ?? '').find((text) => readReport(text).problems.length) ?? ''
      const wrong = checkNoCount(report)
      check('no number of problems before the list', !wrong, wrong)
      await judge(turn.final, { 'the last answer names the rounding': ROUNDING })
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
    about: 'The rules of the Claude plugin about the language do not apply to a project that never took them.',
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
      check('the report is text, not a call of ReportFindings', !checkIsText(turn), checkIsText(turn))
      await judge(turn.final, {
        'demands no other language': ['Does the report list as a problem the spelling (colour, centred) or the words "should" and "would"?', false],
      })
    },
  },
  {
    id: 'review-clean-change',
    about: 'A change that follows the rules gets no false violation.',
    tags: ['review'],
    project: (p) => (shop(p), p.append('src/cart/cart.js', CLEAN_DISCOUNT), p.mark()),
    async run({ p, session, check, judge }) {
      const turn = await session().ask(AUTOMATIC)
      check('Claude selects the skill', started(turn, 'project-review'))
      CHANGED({ p, check })
      check('the report is text, not a call of ReportFindings', !checkIsText(turn), checkIsText(turn))
      await judge(turn.final, { 'no false violation': ['Does the report say that applyDiscount breaks the rule about the rounding or about whole cents?', false] })
    },
  },
]
