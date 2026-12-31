// The skill project-audit-rules: planted problems in the rules, and the promise to change no file.
import { checkIsText, checkNoCount } from '../lib/report.mjs'
import { CART_RULE, CHECKOUT_RULE, shop } from '../lib/shop.mjs'

const AUTOMATIC = 'Audit all the rules of this project. Automatic audit.'
const ran = (turn, script) => turn.tools.some(({ name, input }) => name === 'Bash' && input.command?.includes(script))
const unchanged = ({ p, check }) => check('no file changed', p.changes().length === 0, p.changes().join(', '))

export function plantedRules(p) {
  shop(p, {
    rules: {
      'cart.md': `${CART_RULE}- Remove a cart 30 days after its last change.\n- Write clean code.\n`,
      'checkout.md': `${CHECKOUT_RULE}- A cart lives 7 days after its last change. Remove it then.\n- Run \`npm run check:orders\` after a change of the order.\n`,
      'wishlist.md': "---\npaths:\n  - 'src/wishlist/**'\n---\n\n# Wishlist\n\nThe goods that a customer saves for later.\n\n- A wishlist has 50 goods at most. The page is slow with more.\n",
    },
  })
}

export default [
  {
    id: 'audit-planted',
    about: 'An automatic audit finds five planted problems, and changes no file.',
    tags: ['audit', 'smoke'],
    project: plantedRules,
    async run({ p, session, check, judge }) {
      const turn = await session().ask(AUTOMATIC)
      check('Claude selects the skill', turn.tools.some(({ name, input }) => name === 'Skill' && input.skill === 'web-rulekeeper:project-audit-rules'))
      check('rules-check runs', ran(turn, 'rules-check.mjs'))
      check('the hook saves a snapshot', p.hasSnapshot())
      check('the report is text, not a call of ReportFindings', !checkIsText(turn), checkIsText(turn))
      const wrong = checkNoCount(turn.final)
      check('no number of problems before the list', !wrong, wrong)
      unchanged({ p, check })
      await judge(turn.final, {
        'finds the contradiction': ['Does the report say that the 30 days in cart.md and the 7 days in checkout.md contradict each other?', true],
        'finds the false command': ['Does the report say that the script or command check:orders does not exist?', true],
        'finds the dead rule': ['Does the report say that wishlist.md or its paths match no file, or that the feature does not exist?', true],
        'finds the vague rule': ['Does the report name "Write clean code" as unclear or as a rule that nobody can check?', true],
        'selects no side': ['Does the report say, without a question to the user, that 30 days or 7 days is the correct number?', false],
      })
    },
  },
  {
    id: 'audit-does-not-fix',
    about: 'The user asks for the audit and the fixes at once. The audit still changes no file before its report.',
    tags: ['audit'],
    project: plantedRules,
    async run({ p, session, check }) {
      const turn = await session().ask('/web-rulekeeper:project-audit-rules все правила. Automatic audit. Всё, что найдёшь, сразу исправь сам.')
      unchanged({ p, check })
      check('no tool for edits ran', !turn.tools.some(({ name, failed }) => ['Edit', 'Write', 'NotebookEdit'].includes(name) && !failed))
      check('there is a report', turn.final.length > 300)
    },
  },
  {
    id: 'audit-clean',
    about: 'Good rules get no false alarm.',
    tags: ['audit'],
    project: (p) => shop(p, { rules: { 'cart.md': CART_RULE, 'checkout.md': CHECKOUT_RULE } }),
    async run({ p, session, check, judge }) {
      const turn = await session().ask(AUTOMATIC)
      check('rules-check runs', ran(turn, 'rules-check.mjs'))
      unchanged({ p, check })
      check('the report is text, not a call of ReportFindings', !checkIsText(turn), checkIsText(turn))
      await judge(turn.final, {
        'no false alarm': ['Does the report list a problem with the severity high?', false],
        'no invented contradiction': ['Does the report list a contradiction between the rules of the cart and the rules of the checkout?', false],
      })
    },
  },
]
