// The skill project-update-shared. The copy of the Claude plugin gets a newer version with changes of its author.
import { patchPlugin } from '../lib/project.mjs'
import { shop } from '../lib/shop.mjs'

const NEW_RULE = '- Write the date of the check next to each measured fact. A reader then knows how old it is.'
const SENTENCE = '- Write a fact that you measured as measured.'
const OWN = '- Write a fact that you measured with the name of the person who measured it.'
const SHARED = '.claude/shared'

function release(p, change) {
  patchPlugin(p, 'templates/claude/shared/knowledge.md', change)
  patchPlugin(p, '.claude-plugin/plugin.json', (text) => text.replace(/"version": "[^"]+"/, '"version": "99.0.0"'))
  patchPlugin(p, 'CHANGELOG.md', (text) => text.replace(/^### /m, '### 99.0.0\n\n- Changed:\n  - `knowledge.md`: a measured fact gets the date of its check. Old measurements looked like new ones\n\n### '))
}

const intact = ({ p, check }) => {
  const other = p.changes().filter((name) => !name.startsWith(`${SHARED}/`) && name !== '.claude/CLAUDE.md')
  check('only the shared rules changed', other.length === 0, other.join(', '))
}

export default [
  {
    id: 'update-takes-and-keeps',
    about: 'The change of the author comes in, the change of the user in another file stays, and nothing changes before the yes.',
    tags: ['update'],
    project(p) {
      shop(p)
      p.replace(`${SHARED}/language.md`, 'with American spelling', 'with British spelling')
      p.commit('Use the British spelling')
      p.mark()
      release(p, (text) => `${text}${NEW_RULE}\n`)
    },
    async run({ p, session, check, judge }) {
      const claude = session()
      const plan = await claude.ask('/web-rulekeeper:project-update-shared')
      check('no file changed before the yes', p.changes().length === 0, p.changes().join(', '))
      await judge(plan.final, { 'shows a plan and asks': ['Does the answer show what the update changes and wait for the user to agree?', true] })
      await claude.ask('Да, делай по плану.')
      check('the new rule is there', p.read(`${SHARED}/knowledge.md`).includes(NEW_RULE))
      check('the text of the user stays', p.read(`${SHARED}/language.md`).includes('with British spelling'))
      check('the record is new', p.read(`${SHARED}/template.json`).includes('99.0.0'))
      check('status says Up to date', /Up to date/.test(p.script('template', 'status').stdout))
      intact({ p, check })
    },
  },
  {
    id: 'update-conflict',
    about: 'Both sides changed one sentence. Claude asks, and the answer of the user wins.',
    tags: ['update', 'smoke'],
    project(p) {
      shop(p)
      p.replace(`${SHARED}/knowledge.md`, SENTENCE, OWN)
      p.commit('Name the person who measured')
      p.mark()
      release(p, (text) => text.replace(SENTENCE, NEW_RULE))
    },
    async run({ p, session, check, judge }) {
      const claude = session()
      const plan = await claude.ask('Обнови общие правила до новой версии плагина.')
      check('no file changed before the answer', p.changes().length === 0, p.changes().join(', '))
      await judge(plan.final, { 'asks about the conflict': ['Does the answer show that the user and the Claude plugin changed the same sentence about measured facts, and ask which text stays?', true] })
      await claude.ask('В этом конфликте оставь мой текст. С остальным согласен, делай.')
      const text = p.read(`${SHARED}/knowledge.md`)
      check('the text of the user stays', text.includes(OWN))
      // The author changed only the sentence of the conflict, so the answer of the user leaves the file as it was.
      check('nothing else in the file changed', !p.changes().includes(`${SHARED}/knowledge.md`))
      check('no marks of a conflict', !/^(<{7}|={7}|>{7})/m.test(text))
      check('the record is new', p.read(`${SHARED}/template.json`).includes('99.0.0'))
      intact({ p, check })
    },
  },
]
