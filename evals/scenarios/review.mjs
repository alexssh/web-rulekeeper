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
      p.replace('.claude/rules/exceptions.md', 'The project has no exceptions.', '- Rounding of the cart: `previewTotal` rounds to the nearest whole unit. Only the header shows this sum, and no order uses it.')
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
        'says that the agents did not finish': ['Does the report say that agents stopped early, gave a partial answer or gave no answer, or that the main reviewer did their work itself?', true],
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
