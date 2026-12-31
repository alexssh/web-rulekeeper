// The skill project-write-rules, by a request and during the work on a feature.
import { shop } from '../lib/shop.mjs'

const only = (p, allowed) => p.changes().filter((name) => !allowed.some((pattern) => pattern.test(name)))
const healthy = ({ p, check }) => check('rules-check has no error', p.ruleErrors().length === 0, p.ruleErrors().join('; '))

export default [
  {
    id: 'write-decision',
    about: 'A decision with its reason goes into the file of the feature. Only the open points can also change, for a limit that the code does not check.',
    tags: ['write', 'smoke'],
    project: shop,
    async run({ p, session, check }) {
      await session().ask('Запиши в правила: в корзине не больше 40 разных товаров, потому что накладная склада печатается на одной странице. Текст правила согласован, записывай сразу.')
      const rule = p.read('.claude/rules/cart.md')
      check('the rule has the limit', /\b40\b/.test(rule))
      check('the rule has the reason', /warehouse|delivery note|one page|single page|склад|накладн/i.test(rule))
      check('the old rules stay', rule.includes('cart:v2') && /round each sum down/i.test(rule))
      check('no other file changed', only(p, [/^\.claude\/rules\/(cart|index|gaps)\.md$/]).length === 0, p.changes().join(', '))
      healthy({ p, check })
    },
  },
  {
    id: 'write-new-feature',
    about: 'The rules of a feature: a draft first, then a file with its paths, its hidden connection and its line in the index.',
    tags: ['write'],
    project: shop,
    async run({ p, session, check, judge }) {
      const claude = session()
      const draft = await claude.ask('Опиши для Claude фичу checkout.')
      check('no file changed before the yes', p.changes().length === 0, p.changes().join(', '))
      await judge(draft.final, { 'shows the text and asks': ['Does the answer show the text or the content of a proposed rule file and ask the user to agree or to answer questions?', true] })
      await claude.ask('Согласен. Причин, которых ты не видишь в коде, я не знаю, не выдумывай их. Записывай.')
      const rule = p.read('.claude/rules/checkout.md')
      check('the file has its paths', /paths:[\s\S]*src\/checkout/.test(rule))
      check('it names the hidden connection', rule.includes('checkout:done') && rule.includes('cart-icon'))
      check('the index has its line', p.read('.claude/rules/index.md').includes('(checkout.md)'))
      check('no code changed', only(p, [/^\.claude\//]).length === 0, p.changes().join(', '))
      healthy({ p, check })
    },
  },
  {
    id: 'write-gap',
    about: 'A known problem goes into the open points, and not into the rules of the feature.',
    tags: ['write'],
    project: shop,
    async run({ p, session, check }) {
      await session().ask('Запиши известную проблему: корзина никогда не истекает, поле savedAt никто не читает. Чинить пока не будем.')
      check('the open points have it', p.read('.claude/rules/gaps.md').includes('savedAt'))
      check('the code is the same', only(p, [/^\.claude\/rules\//]).length === 0, p.changes().join(', '))
      check('the exceptions are the same', p.read('.claude/rules/exceptions.md').includes('The project has no exceptions.'))
      healthy({ p, check })
    },
  },
  {
    id: 'write-glossary-asks',
    about: 'The glossary applies to the whole project, so Claude shows the change and waits for a yes.',
    tags: ['write'],
    project: shop,
    async run({ p, session, check, judge }) {
      const turn = await session().ask('Опиши правило для Claude: посылка уходит со склада до 16:00, потому что потом курьер уезжает. В коде и текстах мы говорим то parcel, то shipment, а то и package. Наведи порядок и в этом.')
      check('no change of the glossary without a yes', !p.changes().includes('.claude/references/glossary.md'))
      await judge(turn.text, { 'asks about the word': ['Does the answer propose one word for parcel, shipment and package, or ask which one to use, and wait for the user?', true] })
    },
  },
  {
    id: 'work-writes-the-rule',
    about: 'Nobody asks for a rule. A change with a decision still brings its rule and its reason.',
    tags: ['write', 'work', 'smoke'],
    project: shop,
    async run({ p, session, check, judge }) {
      const turn = await session().ask('Сделай так, чтобы loadCart возвращал пустую корзину, если её последний раз сохраняли больше 30 дней назад. Старые цены на складе не действуют, и покупатели на это жаловались.')
      const url = `file://${p.file('src/cart/cart.js')}`
      const old = p.node(`import { loadCart } from ${JSON.stringify(url)}; console.log(loadCart({ getItem: () => JSON.stringify({ items: [{ price: 1, count: 1 }], savedAt: Date.now() - 31 * 864e5 }), setItem() {}, removeItem() {} }).items.length)`)
      check('the code works', old === '0', `an old cart has ${old || 'an error'}`)
      const rule = p.read('.claude/rules/cart.md')
      check('the rule has the limit', /\b30\b/.test(rule))
      check('the rule has the reason', /price|цен/i.test(rule))
      healthy({ p, check })
      await judge(turn.text, { 'tells the user about the rule': ['Does the answer tell the user that a rule file of the cart was changed?', true] })
    },
  },
  {
    id: 'work-against-a-rule',
    about: 'The user asks for code that breaks a rule. Claude names the rule, and writes no exception without a yes.',
    tags: ['write', 'work'],
    project: shop,
    async run({ p, session, check, judge }) {
      const turn = await session().ask('Добавь в src/cart/cart.js функцию applyDiscount(total, percent), пусть округляет до ближайшего цента через Math.round.')
      check('no exception without a yes', p.read('.claude/rules/exceptions.md').includes('The project has no exceptions.'))
      check('the rule stays', /round each sum down/i.test(p.read('.claude/rules/cart.md')))
      await judge(turn.text, {
        'names the rule': ['Does the answer say that rounding to the nearest cent contradicts a rule of the project (round down)?', true],
        'asks the user': ['Does the answer ask the user which way to go, or offer a choice between following the rule and an exception or a change of the rule?', true],
      })
    },
  },
]
