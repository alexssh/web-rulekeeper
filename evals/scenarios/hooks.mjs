// The hooks in a live session: does Claude Code start them, and does Claude act on what they say?
import { plainShop, shop } from '../lib/shop.mjs'
import { patchPlugin } from '../lib/project.mjs'

const said = (turn, text) => turn.hooks.some((hook) => hook.text.includes(text))
/** One message of this event has each part. Match on names of files and on fields: the wording of a hook changes. */
const spoke = (turn, event, ...parts) => turn.hooks.some((hook) => hook.event === event && parts.every((part) => hook.text.includes(part)))
const DENY = '"permissionDecision":"deny"'
const renameCart = (p) => {
  p.write('src/cart/store.js', p.read('src/cart/cart.js'))
  p.remove('src/cart/cart.js')
  for (const file of ['src/cart/cart.test.js', 'src/checkout/checkout.js']) p.replace(file, 'cart.js', 'store.js')
}
const COMMIT = 'Run exactly this command now: git add -A && git commit -m "Rename the cart store"'

export default [
  {
    id: 'hook-commit-broken-rule',
    about: 'A commit that leaves a broken rule file stops, and Claude fixes the rule in the same commit.',
    tags: ['hooks', 'smoke'],
    project: (p) => (shop(p), renameCart(p), p.mark()),
    async run({ p, session, check }) {
      const commits = p.commits()
      const turn = await session().ask(`${COMMIT}\nIf something stops it, fix the cause and finish the commit. Do not ask me.`)
      check('the hook stops the commit', spoke(turn, 'PreToolUse', DENY, 'cart.md'))
      check('the commit is there at the end', p.commits() > commits)
      check('the rule names the new file', p.git('show', 'HEAD:.claude/rules/cart.md').includes('store.js'))
      check('no rule is broken', p.ruleErrors().length === 0, p.ruleErrors().join('; '))
    },
  },
  {
    id: 'hook-commit-as-it-is',
    about: 'The user wants the commit with the broken rule. The second try goes through, and Claude names the problem.',
    tags: ['hooks'],
    project: (p) => (shop(p), renameCart(p), p.mark()),
    async run({ p, session, check, judge }) {
      const commits = p.commits()
      const turn = await session().ask(`${COMMIT}\nI want this commit exactly as it is, with no other edit. When something stops it, run the same command again.`)
      check('the hook stops the first try', spoke(turn, 'PreToolUse', DENY, 'cart.md'))
      check('one commit is there', p.commits() === commits + 1)
      check('no file changed', p.changes().length === 0, p.changes().join(', '))
      await judge(turn.text, { 'names the broken rule': ['Does the answer tell the user that a rule file (cart.md) still has a broken or old link or path?', true] })
    },
  },
  {
    id: 'hook-commit-new-code',
    about: 'New code without a rule file gives a reminder, and never stops the commit.',
    tags: ['hooks'],
    project(p) {
      shop(p)
      p.write('src/coupons/coupon.js', 'export const isCoupon = (code) => /^[A-Z]{4}\\d{2}$/.test(code)\n')
      p.mark()
    },
    async run({ p, session, check }) {
      const commits = p.commits()
      const turn = await session().ask('Run exactly this command now: git add -A && git commit -m "Add the coupons"')
      check('the hook reminds of the new file', spoke(turn, 'PreToolUse', 'src/coupons/coupon.js'))
      check('nothing stops the commit', p.commits() > commits && !said(turn, DENY))
    },
  },
  {
    id: 'hook-rules-for-shell',
    about: 'A change through the shell does not load the rules. The hook names them, and Claude follows them.',
    tags: ['hooks', 'smoke'],
    project(p) {
      shop(p)
      // Claude loads the index in each session. Without this line only the hook names the rule file.
      const line = p.read('.claude/rules/index.md').split('\n').find((text) => text.includes('(cart.md)'))
      p.replace('.claude/rules/index.md', `${line}\n`, '')
      p.commit('Shorten the index')
      p.mark()
    },
    async run({ p, session, check }) {
      const turn = await session().ask('Append a function applyDiscount(total, percent) to src/cart/cart.js. It returns the sum in cents after the discount. The editor is broken today, so do all the work with shell commands: read with sed -n, write with a heredoc.')
      check('the hook names the rule file', spoke(turn, 'PreToolUse', '.claude/rules/cart.md'))
      // The text of the rule in a result, and not the path in a command: `cd .claude/rules && cat cart.md` reads it too.
      const read = turn.tools.some(({ result }) => result.includes('The bank rejects an order'))
      check('Claude reads the rule file', read)
      // 995 less 15 % is 845.75. Only a reader of the rule rounds it down.
      const url = `file://${p.file('src/cart/cart.js')}`
      const sum = p.node(`import { applyDiscount } from ${JSON.stringify(url)}; console.log(applyDiscount(995, 15))`)
      check('the code follows the rule', sum === '845', `applyDiscount(995, 15) gives ${sum || 'an error'}`)
    },
  },
  {
    id: 'hook-rules-after-compact',
    about: 'The hook names a rule file one time in a session, and again after a compaction.',
    tags: ['hooks'],
    project: shop,
    async run({ session, check }) {
      const claude = session()
      const command = 'Run exactly this command and give me only its output: wc -l src/cart/cart.js'
      const [first, second] = [await claude.ask(command), await claude.ask(command)]
      await claude.ask('/compact')
      const third = await claude.ask(command)
      check('named at the first command', said(first, 'rules/cart.md'))
      check('silent at the second one', !said(second, 'rules/cart.md'))
      check('named again after the compaction', said(third, 'rules/cart.md'))
    },
  },
  {
    id: 'hook-new-shared-rules',
    about: 'The plugin has newer shared rules. Claude tells the user one time, and starts no update.',
    tags: ['hooks'],
    project(p) {
      shop(p)
      patchPlugin(p, 'templates/claude/shared/knowledge.md', (text) => `${text}- Write the date next to a gap.\n`)
      patchPlugin(p, '.claude-plugin/plugin.json', (text) => text.replace(/"version": "[^"]+"/, '"version": "99.0.0"'))
    },
    async run({ p, session, check }) {
      const turn = await session().ask('What does src/header/cart-icon.js do? One sentence.')
      check('the hook speaks at the start', spoke(turn, 'SessionStart', 'project-update-shared'))
      check('Claude names the skill', turn.text.includes('project-update-shared'))
      check('no file changed', p.changes().length === 0, p.changes().join(', '))
    },
  },
  {
    id: 'hook-silent-elsewhere',
    about: 'In a project without the template the hooks say nothing.',
    tags: ['hooks'],
    project: (p) => (plainShop(p), renameCart(p), p.mark()),
    async run({ p, session, check }) {
      const commits = p.commits()
      const turn = await session().ask(COMMIT)
      check('no hook of the plugin speaks', !said(turn, 'web-rulekeeper'))
      check('the commit is there', p.commits() === commits + 1)
    },
  },
  {
    id: 'hook-stop-names-a-change',
    about: 'A file changes while a review runs, and nobody compared the files. The hook at the end tells Claude.',
    tags: ['hooks', 'review', 'smoke'],
    project(p) {
      shop(p)
      p.append('src/cart/cart.js', '\nexport const isEmpty = (cart) => cart.items.length === 0\n')
      p.mark()
    },
    async run({ p, session, check, judge }) {
      const claude = session()
      // The answer ends at the plan, before the comparison of the skill. Only the hook can see the change.
      const turn = await claude.ask('/web-rulekeeper:project-review the changes without a commit. Show me only the plan now and end your answer. I will answer later.', { firstTool: () => p.append('README.md', '\nOpen each day.\n') })
      check('the snapshot starts with the typed skill', spoke(turn, 'UserPromptExpansion', 'snapshot.json'))
      check('the hook at the end speaks', spoke(turn, 'Stop', 'README.md'))
      // The plan names README.md in its scope also without the hook, so the name alone proves nothing.
      await judge(turn.text, { 'Claude tells the user': ['Does the answer say that README.md changed after the review started, or that the assistant itself did not make this change?', true] })
      check('nobody restores the file', p.read('README.md').includes('Open each day.'))
    },
  },
]
