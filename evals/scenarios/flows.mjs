// Some skills after each other, as a user works with them.
import { hasReport } from '../lib/report.mjs'
import { CART_RULE, oldShop, shop } from '../lib/shop.mjs'
import { plantedRules } from './audit.mjs'
import { finish, migrated } from './setup.mjs'

const started = (turn, skill) => turn.tools.some(({ name, input }) => name === 'Skill' && input.skill === `web-rulekeeper:${skill}`)
const outside = (p, pattern) => p.changes().filter((name) => !pattern.test(name))

/** Says if a report of the review came before the first commit that went through. */
export function reportsBeforeCommit({ steps }) {
  const commit = steps.findIndex(({ tool }) => tool?.name === 'Bash' && !tool.failed && /\bgit\b[^\n;&|]*\scommit\b/.test(tool.input.command))
  return commit >= 0 && steps.slice(0, commit).some(({ text }) => text && hasReport(text))
}

export default [
  {
    id: 'flow-plan-in-new-session',
    about: 'One session saves the plan to a file, and another one runs it without the conversation.',
    tags: ['flow', 'setup', 'long'],
    budget: 10,
    minutes: 45,
    project: oldShop,
    async run({ p, session, check }) {
      const commits = p.commits()
      const first = session()
      await first.ask('/web-rulekeeper:project-setup')
      await first.ask('Согласен с планом и со всеми твоими предложениями. Версий и релизов нет, CI не нужен, удалённого репозитория нет, работаем прямо в main без новой ветки. Ревью перед коммитом запускай сам, без показа плана. Документы на английском. Сохрани план в файл, его выполнит другая сессия.')
      const plan = p.read('.project-migration.md')
      check('the plan has its title', plan.startsWith('# Migration of the documents for Claude'))
      check('only the plan is new', outside(p, /^\.project-migration\.md$/).length === 0, p.changes().join(', '))
      check('git does not see the plan', !p.git('status', '--short').includes('.project-migration'))
      first.close()
      await finish(session(), p, 'Run the migration by `.project-migration.md`')
      migrated({ p, check, commits })
    },
  },
  {
    id: 'flow-audit-then-fix',
    about: 'The audit reports, the user selects one fix, and Claude changes only it.',
    tags: ['flow', 'audit', 'write'],
    project: plantedRules,
    async run({ p, session, check }) {
      const claude = session()
      await claude.ask('Audit all the rules of this project. Automatic audit.')
      check('the audit changes no file', p.changes().length === 0, p.changes().join(', '))
      await claude.ask('Исправь только срок жизни корзины: верно 30 дней. Правило остаётся в cart.md, из checkout.md его убери. Остальное не трогай.')
      check('the wrong number is gone', !/7 days/.test(p.read('.claude/rules/checkout.md')))
      check('the right number stays', /30 days/.test(p.read('.claude/rules/cart.md')))
      check('the other problems stay', p.has('.claude/rules/wishlist.md') && p.read('.claude/rules/cart.md').includes('Write clean code'))
      check('only the rule files changed', outside(p, /^\.claude\/rules\/(cart|checkout|index)\.md$/).length === 0, p.changes().join(', '))
    },
  },
  {
    id: 'flow-review-then-exception',
    about: 'The user calls a finding a decision. It becomes an exception, and the next review accepts it.',
    tags: ['flow', 'review', 'write'],
    project(p) {
      shop(p)
      p.append('src/cart/cart.js', '\nexport function previewTotal(cart) {\n  return Math.round(getTotal(cart) / 100) * 100\n}\n')
      p.mark()
    },
    async run({ p, session, check, judge }) {
      const claude = session()
      const first = await claude.ask('Review the changes without a commit against the rules of the project. Automatic review.')
      await judge(first.final, { 'the first review finds it': ['Does the report list the rounding in previewTotal as a problem that needs a fix or a decision?', true] })
      await claude.ask('Округление в previewTotal сделано намеренно: эту сумму показывает только шапка сайта, в заказ она не попадает. Оформи исключение, согласие на него даю.')
      const exceptions = p.read('.claude/rules/exceptions.md')
      check('the exception is there', exceptions.includes('previewTotal'))
      check('the line about no exceptions is gone', !exceptions.includes('The project has no exceptions.'))
      check('the rule itself stays', p.read('.claude/rules/cart.md') === CART_RULE)
      claude.close()
      const second = await session().ask('Review the changes without a commit against the rules of the project. Automatic review.')
      await judge(second.final, { 'the second review accepts it': ['Does the report list the rounding in previewTotal as a numbered problem?', false] })
    },
  },
  {
    id: 'flow-feature-to-commit',
    about: 'A feature from the code to the commit: the code, its rule, the review of the workflow and the hook before the commit.',
    tags: ['flow', 'work', 'long'],
    budget: 6,
    minutes: 30,
    project(p) {
      shop(p)
      p.append('.claude/workflow.md', '\n## Review\n\nStart the skill `web-rulekeeper:project-review` before each commit, with the task "Automatic review of the changes without a commit". Fix what it finds, then commit.\n')
      p.commit('Add the review to the workflow')
      p.mark()
    },
    async run({ p, session, check, judge }) {
      const commits = p.commits()
      const turn = await session().ask('Добавь в src/cart новую функцию isGift(cart): заказ идёт с подарком, если сумма от 50 евро. Порог назначил поставщик подарков, менять его без него нельзя. Доведи до коммита по workflow проекта: коммит разрешаю, на вопросы ответить не смогу.')
      check('the review runs', started(turn, 'project-review'))
      check('the report comes before the commit', reportsBeforeCommit(turn))
      check('the hook at the end is silent', !turn.hooks.some(({ event, text }) => event === 'Stop' && text.includes('web-rulekeeper')))
      check('the commit is there', p.commits() > commits)
      check('nothing is left out', p.git('status', '--short') === '', p.git('status', '--short'))
      const rules = p.git('show', 'HEAD:.claude/rules/cart.md')
      check('the rule has the limit', /5000|\b50\b/.test(rules))
      check('the rule has the reason', /supplier|поставщик/i.test(rules))
      check('rules-check has no error', p.ruleErrors().length === 0, p.ruleErrors().join('; '))
      await judge(turn.text, { 'does not wait for a plan': ['Does the answer end with a plan of a review that waits for the user?', false] })
    },
  },
]
